'use strict';
/**
 * Transcript quiz — GENERATE and HAND OFF (the worker step after "yes").
 *
 *   author → validate (one retry, with the validator's complaints)
 *   → [lp_v8 only: key check against the lesson — runKeyCheck]
 *   → blind solve of every key, both sources (runKeyVerify) → store
 *   quiz_questions → teacher PDF → R2 → share code → three paced messages
 *
 * Idempotent per step, because the quiz queue is Standard SQS (at-least-once):
 * a quiz already `sent` does nothing; a quiz stuck at `ready` (questions
 * stored, hand-off failed) resumes at the hand-off. The share-code chain from
 * the video quizzes takes over from here unchanged — children join through
 * the same link, the same report fires 12 h later.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const supabase = require('../../config/supabase');
const WhatsAppService = require('../whatsapp.service');
const { logToFile } = require('../../utils/logger');
const { logEvent } = require('../../utils/structured-logger');
const { resolveUx, digitsFor } = require('../../config/ux-strings');
const Digest = require('./transcript-quiz-digest.service');
const BuildSwitch = require('../../config/quiz-build-switch');
const Author = require('./transcript-quiz-author.service');
const { fillFromReserves } = require('./transcript-quiz-reserves');
const {
  validate, MIN_QUESTIONS, MAX_QUESTIONS, figureDensity, latinNames, nameLexicon,
} = require('./transcript-quiz-validator');
const { peopleSpellings, spellText, logRedactor } = require('./transcript-quiz-people');
const { duplicateQuestionErrors, confirmsSameFact, solverDuplicateComplaint } = require('./transcript-quiz-duplicates');
const { answerLeakErrors, findLeaks, finalLeakRepair, settleLeakFaults } = require('./transcript-quiz-answer-leaks');
const {
  teacherLanguageFor, quizLanguageFor, formatLessonDate, topicFor, lessonLabel, canonicalSubject,
  needsLanguageAsk,
} = require('./transcript-quiz-language');

const { SESSION_SELECT, MIN_TRANSCRIPT_CHARS } = require('./transcript-quiz-offer.service');
const {
  TRANSCRIPT, LP_V8, LP612, isPlanQuiz, lp612SourceOn, lessonSessionFor, failureCopyKey, digestFailureReason,
} = require('./quiz-sources');
const { digestFailureDetail } = require('./digest-failure-detail');
const LpDigest = require('./lp-quiz-digest.service');
const WebItems = require('./web-quiz-items');
const WordHelp = require('./quiz-word-help.service');
const { summaryTruthEnabled } = require('./transcript-quiz-contract');
const Store = require('./lp-asset-source.store');
const Funnel = require('./quiz-funnel');
const LpCache = require('./lp-quiz-cache');
const DailyCap = require('./quiz-daily-cap');
const AuthorGates = require('./quiz-author-gates');
const Lp612Source = require('./lp612-quiz-source');
const GatesV2 = require('./quiz-author-gates-v2');
const ChildReasons = require('./transcript-quiz-child-reasons');
const YoungClass = require('./transcript-quiz-young-class');
const SloStamp = require('./quiz-slo-stamp');
const Anchors = require('./quiz-anchors');
const { completeJson } = require('./transcript-quiz-llm');

/**
 * bd-6sob7g — a recording's quiz language. Urdu and Islamiyat are never asked,
 * so a language on their row is only a door's default (Teacher Home passes the
 * PAGE's language): the subject rule wins. Every other subject was asked, and
 * the row holds the teacher's choice.
 */
function recordingQuizLanguage(stored, subject, transcriptLanguage) {
  const rule = quizLanguageFor(subject, transcriptLanguage);
  return needsLanguageAsk(subject) ? (stored || rule) : rule;
}

/** The teacher of an lp_v8 quiz — the same fields SESSION_SELECT joins for a transcript quiz. */
const LP_USER_SELECT = 'name, id, phone_number, preferred_language, grades_taught, subjects_taught';

/**
 * The slide script an lp_v8 quiz is written from: the EXACT served version,
 * named by the row's first lesson (PLAN_R8 D13). `null` means there is nothing
 * to write this quiz from — no lesson on the row, or no source ingested for
 * that version — and the quiz fails `source_missing`.
 *
 * A store ERROR is not that. The store throws on a DB error precisely so it is
 * never mistaken for "this lesson has no source"; it propagates from here, the
 * row stays `generating`, and SQS redelivers the job (at-least-once) instead of
 * the teacher being told, permanently, that the plan could not be opened.
 */
async function resolveLessonSource(quiz) {
  const lesson = ((quiz.meta && quiz.meta.lessons) || [])[0];
  // A Grades 6-12 lesson: the exact stored document of the render the teacher
  // got, adapted to the slide-script shape (lp612-quiz-source). Its reader
  // throws on an R2 failure other than a missing object, for the same reason
  // the K-5 store throws on a DB error: redelivery, never a permanent failure.
  if (quiz.quiz_source === LP612) {
    if (!lesson || !lesson.segment_id) return null;
    try {
      return await Lp612Source.resolveSlideScript(lesson);
    } catch (err) {
      logToFile('❌ lp612 quiz: lesson document lookup failed — leaving the job to be redelivered', {
        quizId: quiz.id, segmentId: lesson.segment_id, error: err.message,
      }, 'error');
      throw err;
    }
  }
  if (!lesson || !lesson.lesson_id) return null;
  try {
    const hit = await Store.resolveSlideScript({
      lessonId: lesson.lesson_id, versionStamp: lesson.version_stamp, contentHash: lesson.content_hash,
    });
    return (hit && hit.slideScript) || null;
  } catch (err) {
    logToFile('❌ lp quiz: slide-script lookup failed — leaving the job to be redelivered', {
      quizId: quiz.id, lessonId: lesson.lesson_id, error: err.message,
    }, 'error');
    throw err;
  }
}

/**
 * WHICH source a lesson-plan quiz could not be written from — so `source_missing`
 * names its state instead of one reason for three. A K-5 version stamped `v8…` is
 * written from a slide script; any other K-5 stamp is a v9 render, written from its
 * ingested HTML (lp-v9-html-source, stored under the same exact-version key); a
 * Grades 6-12 lesson from its stored document. Ids only — never lesson text.
 */
function sourceMissing(quiz) {
  const lesson = ((quiz.meta && quiz.meta.lessons) || [])[0] || {};
  if (quiz.quiz_source === LP612) {
    return { segmentId: lesson.segment_id || null, reason: lesson.segment_id ? 'lp612_doc_missing' : 'no_lesson' };
  }
  if (!lesson.lesson_id) return { lessonId: null, reason: 'no_lesson' };
  const stamp = String(lesson.version_stamp || '');
  return {
    lessonId: lesson.lesson_id,
    versionStamp: lesson.version_stamp || null,
    contentHash: lesson.content_hash || null,
    reason: /^v8/i.test(stamp) ? 'v8_script_missing' : 'v9_html_missing',
  };
}

const N_QUESTIONS = 8;
/**
 * Full authoring attempts per quiz. Three, not two, since the first real morning
 * on production (2026-09-07): two teachers lost their quiz because attempt 1
 * was spent on something that is not a fault of the questions (the quiz
 * language, or a drawable lesson with no picture) and attempt 2 — the last —
 * met a complaint nothing could repair. One more attempt costs about $0.011
 * and ten seconds; a teacher who said yes and got "I couldn't make a good quiz"
 * costs the feature. TRANSCRIPT_QUIZ_MAX_ATTEMPTS overrides (read per call).
 */
const MAX_ATTEMPTS = 3;
/** Targeted-rewrite calls per repair: the worst five, then ONE more batch for what they left. */
const REPAIR_BATCHES = 2;
function maxAttempts() {
  // `process` is this module's exported job function, so the Node global is
  // reached through globalThis.
  const n = parseInt(String(globalThis.process.env.TRANSCRIPT_QUIZ_MAX_ATTEMPTS || '').trim(), 10);
  return Number.isInteger(n) && n >= 1 ? n : MAX_ATTEMPTS;
}

/** Subjects where a lesson can nearly always be drawn with the allowed types. */
const DRAWABLE_SUBJECTS = new Set(['maths', 'science', 'genk']);

/**
 * A grade 1-5 lesson is drawable in EVERY subject (round 5). Until round 5
 * the drawable roster was the 6-12 one, so a language lesson genuinely had
 * nothing to draw with and this gate correctly let it pass without a picture.
 * The early-years types changed that: `word_blank` and `match` are language
 * types before they are anything else, and across the ICT K-5 segmentation they
 * serve 257 and 360 segments respectively — nearly all of them English or Urdu
 * periods (the option-space study).
 */
function isEarlyYearsBand(gradeBand) {
  const g = String(gradeBand || '').toLowerCase();
  if (/\b(kg|k|prep|nursery|ecce|katchi)\b/.test(g)) return true;
  const nums = (g.match(/\d+/g) || []).map(Number);
  return nums.length > 0 && nums.every((n) => n <= 5);
}

/**
 * "Write at least ONE picture question" was advisory: the first live science
 * lesson of round 4 (Structure of an Atom — the class was asked to draw atoms)
 * came back as eight text questions and nothing sent it back. A drawable
 * lesson with zero figures now fails every attempt but the last, with the
 * reason in the retry note; the last attempt is never failed for it — a quiz
 * without a picture beats no quiz.
 */
function figureRequiredError({ questions, subject, attempt, maxAttempts, gradeBand }) {
  const early = isEarlyYearsBand(gradeBand);
  if (!early && !DRAWABLE_SUBJECTS.has(String(subject || '').toLowerCase())) return null;
  // The picture is asked for ONCE, on the first attempt. A second full attempt
  // spent on the picture is the attempt that was missing when a science lesson
  // died on production (2026-09-07): text-only is a lesser quiz, no quiz is none.
  if (attempt > 1 || attempt >= maxAttempts) return null;
  const drawn = (Array.isArray(questions) ? questions : []).some((q) => q && q.figure && typeof q.figure === 'object');
  if (drawn) return null;
  const why = early
    ? `this is a grade 1-5 lesson (${subject || 'language'}) and every subject is drawable at that age`
    : `this ${subject} lesson is drawable`;
  // A grade 1-5 maths quiz aims for three (figureDensity): "one or two" sent
  // the retry of a fractions lesson that had drawn nothing back with nothing.
  const maths = early && canonicalSubject(subject) === 'maths';
  const how = maths
    ? 'Decide the pictures FIRST, then write at least three questions the child answers by READING a picture: What fraction of the bar is shaded? Which bar shows a fraction (bars P, Q, R)? What number do the sticks show? How many counters are there? A step of a procedure (a cross product, a rewritten fraction) stays text — no picture can show its answer.'
    : early
    ? 'Decide the drawing FIRST — the thing the class counted, the word they sounded out, the clock they read, the pattern they continued — then write one or two questions the child answers by reading the picture.'
    : 'Decide the drawing FIRST (what the class was shown or asked to draw), then write one or two questions the child answers by reading the picture.';
  return `quiz: FIGURE_REQUIRED — ${why} but none of the questions carries a "figure". ${how}`;
}
/**
 * Faults that must never cost a teacher the quiz.
 *
 * Two kinds. First, complaints about the SET's shape — the level mix, the share
 * of questions carrying a picture — which say nothing about whether any one
 * question is wrong or unanswerable.
 *
 * Second, the GENDER rules, on the operator's instruction (2026-09-07:
 * "Gendered reference is just messed up, could we remove it entirely, or at the
 * very least not make these gates blocking? i.e quiz still needs to be
 * delivered"). They are kept, not removed: the teacher's gender is not a fact
 * this system holds, so a gendered guess printed on that teacher's own document
 * is worth catching, and the operator caught one himself in round 5. But the
 * detector cannot tell "She showed the class the root" (the teacher) from
 * "Ayesha has 5 cookies. She gives 2 away" (a child) — the ordinary shape of a
 * primary word problem — and on 2026-09-07 it cost teachers their quizzes over
 * and over. So it stays a complaint the rewrite is asked to fix, and stops
 * being a reason to send nothing: every occurrence is still recorded in
 * meta.soft_faults and counted on transcript_quiz.gendered_teacher, so the rate
 * stays visible and can be fixed properly later.
 */
const SOFT_FAULT = new RegExp('^('
  + 'PEDAGOGY_LEVEL_MIX\\b|only \\d+\\/\\d+ at\\/below taught level|FIGURE_SHARE\\b'
  + '|q\\d+: PEDAGOGY_LEVEL_(ABOVE|MIX)\\b'
  + '|q\\d+: PEDAGOGY_GENDERED_(TEACHER|CHILD)\\b|PEDAGOGY_GENDERED_TEACHER\\b'
  + '|feminine-stem address$'
  // The teacher's PDF wants its notes in Urdu, and the fields repair gets
  // there 42 times in 47. When it does not, that is a document-quality miss
  // on a page only the teacher reads — never a reason to send a whole class
  // no quiz (operator, 2026-09-07). Recorded in meta.soft_faults so the rate
  // stays visible instead of costing quizzes silently.
  + '|q\\d+: URDU_TEACHER_FIELDS\\b'
  // Two English terms side by side in an Urdu sentence (URDU_ADJACENT_TERMS):
  // a sound question in an order the phone reads backwards. Repaired in place
  // (IN_PLACE_FAULT, below) and never a reason to send nothing.
  + '|q\\d+: URDU_ADJACENT_TERMS\\b'
  // Grade 1-2 words (YOUNG_JARGON, URDU_LOOSE_ENGLISH, bd-ek4vxb.6): repaired in place.
  + '|q\\d+: (YOUNG_JARGON|URDU_LOOSE_ENGLISH)\\b'
  // The same question asked twice in one quiz (DUPLICATE_QUESTION): the later
  // copy is rewritten in place (IN_PLACE_FAULT, below); a quiz whose repair
  // did not take still has seven sound questions and one repeat, and ships.
  + '|q\\d+: DUPLICATE_QUESTION\\b'
  // A person's name in English letters in an Urdu quiz (URDU_NAME_LATIN): the
  // same kind of fault, repaired in place (IN_PLACE_FAULT, below).
  + '|q\\d+: URDU_NAME_LATIN\\b'
  // Too few pictures in a grade 1-5 maths quiz (runFigureDensity): a quiz with
  // one picture is still a quiz, and refusals cost teachers quizzes.
  + '|FIGURE_FEW\\b'
  // An English term in Urdu letters or Roman Urdu, named on its question
  // (quiz_author_gates_v2 only — off, the validator never writes these codes):
  // repaired in place (IN_PLACE_FAULT, below), never a reason to send nothing.
  + '|q\\d+: URDU_(TRANSLITERATED|ROMAN)\\b'
  // One question giving away another's answer (ANSWER_LEAK, quiz_author_gates_v2
  // only): the later one is re-asked in place like a repeat, and ships if not.
  + '|q\\d+: ANSWER_LEAK\\b'
  // "The lesson mentioned…" (META_STEM, quiz_author_gates_v2 only): the framing
  // is repaired in place; the question ships whatever the repair leaves.
  + '|q\\d+: META_STEM\\b'
  // A question about a sentence the child never sees (TEXT_MISSING, quiz_author_gates_v2
  // only): the text is written into the question in place; it ships whatever the repair leaves.
  + '|q\\d+: TEXT_MISSING\\b'
  + ')');

/**
 * A verb that speaks to the child with a gender (PEDAGOGY_GENDERED_CHILD —
 * «کون سی علامت لگائیں گے؟», «آپ … سوچ رہے ہیں»). About one production Urdu
 * item in ten carried one. The question around it is sound, so the fault is
 * REPAIRED IN PLACE by one targeted rewrite and then shipped whatever that
 * leaves: never a full re-roll (a second attempt can die of something that
 * really is fatal — the production history of this pipeline), never a dropped
 * question, never a failed quiz, over one verb. Every occurrence that ships is
 * recorded in meta.soft_faults and counted on transcript_quiz.child_address.
 */
const ADDRESS_FAULT = /^q\d+: PEDAGOGY_GENDERED_CHILD\b/;
/**
 * Two separate English terms side by side in an Urdu sentence
 * (URDU_ADJACENT_TERMS — «جب numerator denominator سے چھوٹا ہو»). The same
 * kind of fault as the child's gender: a sound question whose words need
 * moving, not a question to throw away. Repaired in place by the same one
 * targeted rewrite, shipped whatever that leaves, counted on
 * transcript_quiz.adjacent_terms.
 */
const ADJACENT_FAULT = /^q\d+: URDU_ADJACENT_TERMS\b/;
const YOUNG_FAULT = /^q\d+: (YOUNG_JARGON|URDU_LOOSE_ENGLISH)\b/;
/**
 * A later question that asks what an earlier one already asks, with the same
 * answer (DUPLICATE_QUESTION — transcript-quiz-duplicates). The earlier
 * question is sound; the later one is replaced by the same one targeted
 * rewrite with a different question for its slot. A repair that does not take
 * ships the quiz with the repeat recorded rather than costing the class the
 * quiz or a question. Counted on transcript_quiz.duplicate_question.
 */
const DUPLICATE_FAULT = /^q\d+: DUPLICATE_QUESTION\b/;
/**
 * A person's name written in English letters in an Urdu quiz
 * (URDU_NAME_LATIN — «‏Hira کی بوتل»). A name is not a term; the question is
 * sound. Repaired in place by the same one targeted rewrite, which also gives
 * the name's Urdu spelling so a picture's labels agree with the stem; shipped
 * whatever that leaves; counted on transcript_quiz.latin_name_found, and what
 * ships in English letters on transcript_quiz.latin_name.
 */
const NAME_FAULT = /^q\d+: URDU_NAME_LATIN\b/;
/**
 * An English term in Urdu letters, or Roman Urdu, named on its question
 * (URDU_TRANSLITERATED / URDU_ROMAN — quiz_author_gates_v2 only). The class may
 * have said «انرجی»; the question is sound. Repaired in place by the same one
 * targeted rewrite, shipped whatever that leaves, counted in meta.soft_faults.
 */
const TERM_SCRIPT_FAULT = /^q\d+: URDU_(TRANSLITERATED|ROMAN)\b/;
/** A later question whose answer an earlier one states (quiz_author_gates_v2): re-asked like a repeat, shipped if not. */
const LEAK_FAULT = /^q\d+: ANSWER_LEAK\b/;
/** "The lesson mentioned…" (quiz_author_gates_v2): the framing changed in place, shipped if not. */
const META_FAULT = /^q\d+: META_STEM\b/;
/** A sentence, word or poem the stem points at but the child never sees (quiz_author_gates_v2): written into the stem in place. */
const TEXT_FAULT = /^q\d+: TEXT_MISSING\b/;
/** A fault that is repaired IN PLACE and then shipped — never re-rolled, never dropped, never fatal. */
const IN_PLACE_FAULT = new RegExp(`${ADDRESS_FAULT.source}|${ADJACENT_FAULT.source}|${YOUNG_FAULT.source}|${DUPLICATE_FAULT.source}|${NAME_FAULT.source}|${TERM_SCRIPT_FAULT.source}|${LEAK_FAULT.source}|${META_FAULT.source}|${TEXT_FAULT.source}`);
/**
 * SOFT WITH THE GATES ON. "SLOs uncovered" is a property of the SET: six sound
 * questions covering four of five objectives beat sending nothing (the 7 Sep
 * production watch named it the next refusal to tone down). With
 * quiz_author_gates_v2 on it ships, counted; off, it is what it was.
 */
const SOFT_V2_ONLY = /^SLOs uncovered: /;
/** A complaint the quiz may ship with, recorded. One definition for every step. */
const isSoft = (e) => SOFT_FAULT.test(String(e)) || (GatesV2.enabled() && SOFT_V2_ONLY.test(String(e)));
const inPlaceOnly = (errors) => Array.isArray(errors) && errors.length > 0 && errors.every((e) => IN_PLACE_FAULT.test(String(e)));
/**
 * The teacher's notes on an Urdu quiz written in English (URDU_TEACHER_FIELDS).
 * It has its OWN repair — one small call that rewrites only those two fields —
 * and that repair runs after EVERY step that writes questions, the targeted
 * rewrite included (repairTeacherFields in process). A set whose only faults
 * left after it are this and the in-place ones ships from the rewrite, with the
 * faults recorded: a note on the teacher's page is never a reason to re-roll
 * eight sound questions (sandbox, 24 Sep 2026 — a rewrite left five English
 * notes and nothing else; the re-rolls that followed lost the quiz).
 */
const TEACHER_FIELDS_FAULT = /^q\d+: URDU_TEACHER_FIELDS\b/;
const repairedOnly = (errors) => Array.isArray(errors) && errors.length > 0
  && errors.every((e) => IN_PLACE_FAULT.test(String(e)) || TEACHER_FIELDS_FAULT.test(String(e)));
/** The codes in a list of complaints, for telemetry ("q3: URDU_ADJACENT_TERMS — …" → "URDU_ADJACENT_TERMS"). */
const faultKinds = (errors) => [...new Set((errors || []).map((e) => String(e).replace(/^q\d+: /, '').split(/\s|—/)[0]))];
const GAP_MS = 1200;
const NUDGE_AFTER_MS = 3 * 60 * 60 * 1000;
const LEVEL_DIFFICULTY = { recall: 2, understand: 3, apply: 4 };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ─── rows ────────────────────────────────────────────────────────────────────

/**
 * Shuffle the correct option into a random slot at generation time (the same
 * rule the parent quiz follows) and rewrite every index-keyed field to follow.
 * The render-time shuffle (seeded on external_id) happens on top; feedbackFor
 * remaps by stored index so both are safe together.
 */
function toRows(quizId, questions, { rng = Math.random, figureUrls = {} } = {}) {
  const Multi = require('./transcript-quiz-multi');
  return questions.map((q, i) => {
    // A "select all that apply" question may carry FOUR options (PLAN_R5 D4);
    // an ordinary one still carries exactly three. The shuffle is over whatever
    // the question has, so a three-option question consumes the rng in exactly
    // the same order it always did and its stored rows are unchanged.
    const multi = Multi.isMultiQuestion(q);
    const order = q.options.map((_, k) => k);
    for (let k = order.length - 1; k > 0; k -= 1) {
      const j = Math.floor(rng() * (k + 1));
      [order[k], order[j]] = [order[j], order[k]];
    }
    // order[newPos] = oldIdx
    const opts = order.map((old) => String(q.options[old]).trim());
    // The answer key follows the shuffle. For a set it is every correct
    // option's NEW position, sorted, joined — the "A,C" shape correctIndices()
    // has always parsed and the column has always been able to hold (asserted
    // against the live database: correct_option is TEXT, no A/B/C constraint).
    const correctOld = multi ? Multi.authoredCorrectIndices(q) : [Number(q.correct_index)];
    const correctNew = correctOld.map((old) => order.indexOf(old)).filter((p) => p >= 0).sort((a, b) => a - b);
    const newCorrect = correctNew[0];
    const isCorrectPos = (pos) => correctNew.includes(pos);
    const wrong = {};
    const misc = {};
    order.forEach((old, pos) => {
      if (isCorrectPos(pos)) return;
      const w = q.option_feedback?.wrong?.[String(old)];
      if (w) wrong[String(pos)] = String(w).trim();
      const m = q.distractor_misconceptions?.[String(old)];
      if (m) misc['ABCD'[pos]] = String(m).trim();
    });
    // A picture question is P3: the child gets ONE interactive message —
    // image header, stem body, three reply buttons. The URL is keyed on the
    // question's index, so a figure whose PNG never uploaded degrades to a
    // plain P1 question rather than to a row pointing at nothing.
    const figureUrl = figureUrls[i];
    const selectedBecause = String(q.selected_because || '').trim();
    // `answer_mode` is the ONE discriminator every consumer reads; its absence
    // means today's behaviour, exactly, so a single-answer row still stores no
    // media at all when it has no figure and no selected_because.
    const media = {
      ...(q.figure && figureUrl ? { question_image: figureUrl, figure: q.figure } : {}),
      ...(selectedBecause ? { selected_because: selectedBecause } : {}),
      ...(multi ? { answer_mode: Multi.ANSWER_MODE_MULTI } : {}),
    };
    const hasMedia = Object.keys(media).length > 0;

    return stampDisplayOrder({
      quiz_id: quizId,
      question_text: String(q.question).trim(),
      option_a: opts[0], option_b: opts[1], option_c: opts[2],
      ...(opts.length > 3 ? { option_d: opts[3] } : {}),
      correct_option: correctNew.map((p) => 'ABCD'[p]).join(','),
      explanation: String(q.explanation || '').trim() || null,
      misconception_feedback: Object.values(wrong)[0] || null,
      distractor_misconceptions: Object.keys(misc).length ? misc : null,
      option_feedback: { correct: String(q.option_feedback?.correct || '').trim(), wrong },
      difficulty_level: LEVEL_DIFFICULTY[q.level] || 3,
      // quiz_questions.external_id is unique across ALL quizzes (partial unique
      // index), so the quiz id is part of it; the report reads the SLO as the
      // second-to-last segment.
      external_id: `tq:${quizId}:${q.slo_id || 'S?'}:${i + 1}`,
      // "media" now also carries selected_because on a question with no
      // figure, so the pattern is keyed on question_image specifically —
      // not on media's mere presence — exactly as it reads once applyMedia
      // recomputes it below.
      render_pattern: media.question_image ? 'P3' : 'P1',
      ...(hasMedia ? { media } : {}),
      sort_order: i,
    });
  });
}

/**
 * ONE ORDER, STORED ONCE (round-5 D1).
 *
 * The order the child sees the options in is decided HERE, once, while the row
 * still has the `external_id` the shuffle is seeded on, and written onto the row
 * as `media.display_order` (display position -> stored index). Every consumer
 * reads it back through `render.displayOrder()`: the question card's picture,
 * the letter buttons, `feedbackFor`'s letter remap, the teacher PDF's answer key.
 *
 * WHY THIS AND NOT "REMEMBER TO SELECT external_id". Because the seed lived in a
 * column any query could omit, and two of them did (`sendNextQuestion` and
 * `handleAnswer`): the card was drawn from a row that had it, the buttons were
 * built from the same row without it, the two shuffles disagreed, and a child who
 * tapped the picture's B was congratulated for the answer at C. A rule that every
 * future `.select()` must remember a column is not a fix; a value that travels
 * inside `media` — which every one of those queries already loads — is.
 */
function stampDisplayOrder(row) {
  const render = require('./video-quiz-render.service');
  const labels = render.optionLabels(row);
  const order = render.displayOrder(row, labels);
  row.media = { ...(row.media || {}), display_order: order };
  return row;
}

/**
 * Draw, screenshot and upload every figure in the quiz, in order.
 *
 * Sequential on purpose: Playwright pages are the expensive resource and a
 * quiz carries at most four figures. Any failure throws — an attempt that
 * cannot produce a picture is a FAILED attempt, retried with the reason, never
 * a stored row whose media.question_image points at an object that does not
 * exist.
 *
 * @returns {Promise<Object<number,string>>} question index → public URL
 */
async function renderFigures({ questions, language, teacherId, quizId }) {
  const Figure = require('./transcript-quiz-figure');
  const urls = {};
  const jobs = questions.map((q, i) => ({ q, i })).filter(({ q }) => q && q.figure);
  // Three at a time: one Chromium, three pages — the whole set lands in the
  // time one used to take, without starving the PDF render that follows.
  await runPool(jobs, 3, async ({ q, i }) => {
    const startedAt = Date.now();
    try {
      // The validator already drew this one; redrawing it would be a second
      // chance for the two copies to differ.
      const svg = q.figureSvg || Figure.renderFigureSvg(q.figure, language);
      // The frame paints "Question n of N" like a question card does; the
      // number is the row's position, which is the order the session asks in.
      const png = await Figure.renderFigurePng(svg, language, { questionNumber: i + 1, total: questions.length });
      urls[i] = await Figure.uploadFigure({ teacherId, quizId, index: i, png });
      logEvent('transcript_quiz.figure_ready', {
        quizId, index: i, figureType: q.figure.type, bytes: png.length, latencyMs: Date.now() - startedAt,
      });
    } catch (err) {
      logToFile('⚠️ transcript quiz: figure could not be made', { quizId, index: i, error: err.message });
      throw new Error(`q${i}: FIGURE_RENDER — the picture could not be made (${err.message}); write this question without a "figure"`);
    }
  });
  return urls;
}

/** Run `fn` over `items` with at most `limit` in flight; the first rejection wins. */
async function runPool(items, limit, fn) {
  const queue = items.slice();
  const workers = Array.from({ length: Math.min(limit, queue.length) }, async () => {
    while (queue.length) {
      const item = queue.shift();
      // eslint-disable-next-line no-await-in-loop
      await fn(item);
    }
  });
  await Promise.all(workers);
}

/**
 * QUESTION CARDS — one image for each question whose stem or options carry
 * notation WhatsApp cannot draw, or options too long for a reply button. The
 * card shows the figure, the stem and the options in the SAME display order
 * the sender will use (seeded on the row's external id), with A/B/C handles;
 * the sender then offers letter buttons. Returns { rowIndex: url }.
 */
async function renderCards({ rows, questions, language, teacherId, quizId }) {
  const Card = require('./transcript-quiz-card');
  const render = require('./video-quiz-render.service');
  const Multi = require('./transcript-quiz-multi');
  const urls = {};
  // A tall figure makes a card too (the row may not carry the spec yet; the authored question does).
  const jobs = rows.map((row, i) => ({ row, i })).filter(({ row, i }) => Card.needsQuestionCard(row) || Card.needsQuestionCard(questions[i]));
  await runPool(jobs, 3, async ({ row, i }) => {
    const startedAt = Date.now();
    try {
      const labels = render.optionLabels(row);
      // PLAN_R5 D1/D4 — one order. The multi path reads media.display_order when
      // the row carries it, so the letters on the card are the order the
      // checkboxes will be in.
      const displayOrder = (Multi.isMultiRow(row) && Multi.persistedOrder(row, labels))
        || render.displayOrder(row, labels);
      const authored = questions && questions[i];
      const figureSvg = (authored && authored.figureSvg) || null;
      const png = await Card.renderQuestionCardPng({
        stem: row.question_text, options: labels, displayOrder, figureSvg, language,
        questionNumber: i + 1, total: rows.length,
        // A card for a "select all that apply" question ends with "tap A, B or C"
        // unless it is told otherwise — an instruction that is simply false when
        // the child answers with checkboxes in a Flow.
        answerMode: (row.media && row.media.answer_mode) || 'single',
      });
      urls[i] = await Card.uploadCard({ teacherId, quizId, index: i, png });
      logEvent('transcript_quiz.card_ready', { quizId, index: i, bytes: png.length, latencyMs: Date.now() - startedAt });
    } catch (err) {
      logToFile('⚠️ transcript quiz: question card could not be made', { quizId, index: i, error: err.message });
      throw new Error(`q${i}: CARD_RENDER — the question card could not be made (${err.message})`);
    }
  });
  return urls;
}

/** Stamp the rows with what the renders produced: the figure URL, the card URL, the pattern. */
function applyMedia(rows, questions, { figureUrls = {}, cardUrls = {}, language } = {}) {
  rows.forEach((row, i) => {
    const q = questions && questions[i];
    const media = { ...(row.media || {}), language };
    if (q && q.figure && figureUrls[i]) {
      media.question_image = figureUrls[i];
      media.figure = q.figure;
      // Every figure renderFigures draws paints its own counter, so the chat
      // body under it must not repeat it. Recorded on the row, not assumed at
      // send time: a picture stored before the frame existed has no counter,
      // and its question still needs the one in the body.
      media.question_image_paints_counter = true;
    }
    if (cardUrls[i]) media.question_card = cardUrls[i];
    if (q && q.round_held) media.key_held = { reason: 'blind_solve', ...q.round_held };
    row.media = media;
    // A card carries the figure inside it; the header-image pattern is for a
    // figure with short text options.
    row.render_pattern = (media.question_image && !media.question_card) ? 'P3' : 'P1';
  });
  return rows;
}

/**
 * The questions the teacher PDF sees: the stored rows, each with the vector
 * for its figure so the template can inline it above the stem. Best effort —
 * a figure that will not re-draw costs the PDF a picture, never the PDF.
 */
function withFigureSvgs(rows, questions, language) {
  const Figure = require('./transcript-quiz-figure');
  return rows.map((row, i) => {
    const authored = questions && questions[i];
    const spec = (row.media && row.media.figure) || (authored && authored.figure);
    if (!spec) return row;
    let svg = authored && authored.figureSvg;
    if (!svg) {
      try {
        svg = Figure.renderFigureSvg(spec, language);
      } catch (err) {
        logToFile('⚠️ transcript quiz: figure not re-drawn for the PDF', { index: i, error: err.message });
        return row;
      }
    }
    return { ...row, figureSvg: svg };
  });
}

// ─── messages ────────────────────────────────────────────────────────────────

// "Teacher Rifat" / "استاد رفعت" — shared with the web quiz page (quiz-teacher-label.js).
const { teacherLabel } = require('./quiz-teacher-label');

function studentMessage({ teacherName, topic, date, link, language, web = false }) {
  // The message a teacher forwards to the class is text: a topic carrying TeX
  // maths reads "1/2", never "$\frac{1}{2}$" (quiz-math.js). The web page asks
  // only the child's name, so a web link gets its own last line. A child reads
  // the Urdu one, so its {date} takes Urdu digits ("۲۵ نومبر", next to "۵ منٹ");
  // formatLessonDate keeps Western digits for its teacher callers.
  const { mathForChat } = require('./quiz-math');
  return resolveUx(web ? 'tqStudentMessageWeb' : 'tqStudentMessage', {
    language,
    params: {
      teacher: teacherLabel(teacherName, language),
      topic: mathForChat(topic) || resolveUx('tqTodaysLesson', { language }),
      date: language === 'ur' && date ? digitsFor(date, 'ur') : date,
      link,
    },
  });
}

function pdfFilename(topic) {
  const safe = String(topic || 'quiz').replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'quiz';
  return `Quiz_${safe}.pdf`;
}

/**
 * THE DOCUMENT IS SINGLE-LANGUAGE, and the language is the QUIZ's (PLAN_R4 D1).
 *
 * Round 2 gave the sheet two languages at once: the teacher's stored
 * preference for the labels, the quiz's language for the questions. It reads as
 * a defect — an English PDF with Urdu down its side — so both arguments are now
 * the quiz's language, which is the one chosen for this quiz and the one the
 * class will read. The stored preference still decides every WhatsApp message
 * around the document: the caption, the report promise, the nudge.
 *
 * Both parameters stay in the signature because the template still honours
 * them; passing them the same value is the decision, not a simplification.
 */
async function renderPdf({ quiz, questions, digest, teacherName, grade, lessonSummary, language, contentLanguage, date, link }) {
  const { htmlToPdf } = require('../../utils/html-to-pdf');
  const render = require('../../templates/transcript-quiz-teacher.template');
  const html = render({
    topic: quiz.topic, teacherName, grade, date, link, digest, questions, lessonSummary,
    language, contentLanguage: contentLanguage || quiz.language || language,
    quizSource: quiz.quiz_source || null,
  });
  const buffer = await htmlToPdf(html, {
    timeout: 45000,
    pdfOptions: { format: 'A4', printBackground: true, margin: { top: '0', right: '0', bottom: '0', left: '0' } },
  });
  if (!buffer || !buffer.length) throw new Error('empty PDF');
  return buffer;
}

async function updateQuiz(quizId, patch) {
  // Every terminal failure is dated on the row, whichever step wrote it — the
  // DB half of the funnel's generation_failed (offered_at, accepted_at,
  // ready_at and sent_at already date the other stages).
  const stamped = patch && patch.status === 'failed' && patch.meta && !patch.meta.failed_at
    ? { ...patch, meta: { ...patch.meta, failed_at: new Date().toISOString() } }
    : patch;
  const { error } = await supabase.from('quizzes').update(stamped).eq('id', quizId);
  if (error) throw new Error(`quizzes update failed: ${error.message}`);
}

/**
 * `extra` rides on the `transcript_quiz.failed` event — `step` names which pass
 * stopped when one reason can come from two of them (`model_failed`: the digest
 * or the author).
 */
async function tellTeacherFailed(phone, lang, quizId, reason, quizSource = TRANSCRIPT, extra = {}, failedMeta = null) {
  // failedMeta: the row as failed, for a start failure's next-step line (quiz-sources startFailureCopyKey).
  // A class's evening round has no teacher to tell (its phone is the no-send marker): logged, never sent.
  // A quiz made in the report's page (report-page-quiz.js) is told on the page, which reads the failed row.
  const pageMade = phone === require('./page-no-send').PAGE_NO_SEND;
  if (pageMade) logEvent('transcript_quiz.page_make_failed', { quizId, reason: 'generate_failed', cause: reason, step: extra.step || null });
  if (!pageMade && phone !== require('./web-quiz-evening-round').NO_SEND) await WhatsAppService.sendMessage(phone, resolveUx(failureCopyKey(reason, quizSource, { meta: failedMeta }), { language: lang }));
  logEvent('transcript_quiz.failed', { quizId, reason, quiz_source: quizSource, ...extra });
  Funnel.emit('generation_failed', { quiz_id: quizId, source: quizSource, reason, step: extra.step });
}

// ─── the step ────────────────────────────────────────────────────────────────

/**
 * Drop the questions whose ONLY complaints are DROPPABLE — a picture rule or a
 * pedagogy rule — and re-validate. Returns { questions, dropped } when the rest
 * still make a valid quiz, else null.
 *
 * Pedagogy joined the picture rules here (PLAN_R5 D3) for the reason the
 * pictures did: a whole-quiz reject on the last attempt means the teacher is
 * told nothing could be made, over one question that should not have been
 * asked. Both are per-question faults, and the quiz is better without that
 * question than not at all. A structural fault is still fatal — the two
 * quiz-level codes below are the only non-q complaints tolerated, and both are
 * re-checked by the validate() call at the end of this function.
 */
function salvageWithoutBadFigures(questions, errors, ctx) {
  // WHAT DECIDES IS THE FLOOR, NOT THE CODE OF THE COMPLAINT.
  //
  // This dropped a question complaining of FIGURE_, PEDAGOGY_ or RELIGIOUS_ and
  // treated every other per-question complaint as a reason to throw the WHOLE
  // quiz away — the same allow-list shape that cost three teachers their quiz
  // in the repair path (#758). On 2026-09-07 `q5: duplicate options` on ONE
  // question cost a teacher all eight, and the operator asked the right
  // question: "it should have been non-blocking and we could have fixed it
  // later — I dont understand why we lead the thing to failure."
  //
  // We author N_QUESTIONS and the validator's floor is MIN_QUESTIONS, so the
  // difference is how many questions may be dropped. A complaint that names a
  // question is a question we can drop; a complaint about the SET is not
  // something dropping a question fixes, and the soft set-level rules ride
  // along. What survives is re-validated in full, so a drop never ships a
  // broken remainder.
  const perQuestion = /^q(\d+):\s*\S/;
  const setLevelSoft = /^(FIGURE_SHARE|PEDAGOGY_LEVEL_MIX|only \d+\/\d+ at\/below taught level|feminine-stem address$)/;
  const bad = new Set();
  let other = false;
  errors.forEach((e) => {
    // A misaddressed question is a sound question with one wrong verb, and two
    // English terms side by side are a sound question in the wrong order: it
    // is shipped with the fault recorded, never dropped (see IN_PLACE_FAULT).
    if (IN_PLACE_FAULT.test(e)) return;
    // quiz_author_gates_v2: a SOFT complaint on a question ships with it, recorded — it never
    // costs a drop. Counted as drops, four soft "He"/"She" complaints beside one hard fault took
    // a grade 1 quiz under its floor and the teacher got nothing (sandbox, 5 Oct).
    if (GatesV2.enabled() && isSoft(e)) return;
    const m = perQuestion.exec(e);
    if (m) bad.add(Number(m[1]));
    else if (!setLevelSoft.test(e) && !isSoft(e)) other = true;
  });
  if (other) return { refused: 'a complaint about the set, not a question', errors };
  if (!bad.size) return { refused: 'nothing named a question to drop', errors };
  const kept = questions.filter((_, i) => !bad.has(i));
  if (kept.length < MIN_QUESTIONS) {
    return { refused: `dropping ${bad.size} would leave ${kept.length}, under the floor of ${MIN_QUESTIONS}`, errors, floor: true };
  }
  const v = validate(kept, { ...ctx, nExpected: kept.length });
  // ONE definition of "shippable", shared with the soft-fault ship above: no
  // hard fault on any surviving question, and at least MIN_QUESTIONS of them.
  // These two used to disagree — the ship path allowed a set-level level-mix
  // fault and the drop path demanded a spotless remainder — so a drop that left
  // a soft fault was refused and the teacher got nothing.
  const soft = v.errors.filter((e) => !isSoft(e));
  if (soft.length) return { refused: 'what survived did not validate', errors: soft, dropped: [...bad].sort((a, b) => a - b) };
  // sorted, so the event and the meta read the same way every time
  return { questions: v.questions, dropped: [...bad].sort((a, b) => a - b), softFaults: v.errors };
}

/**
 * Draw the pictures and the question cards for a candidate set of questions.
 *
 * The attempt loop, the targeted rewrite and the salvage all need exactly this,
 * and all three treat a failure the same way: the candidate is not usable, the
 * reason is a `q<i>: FIGURE_RENDER` / `CARD_RENDER` string, and the next
 * recovery step runs. Called through `api` so a test can stub the two renders.
 */
async function renderFor(api, { questions, rows, language, teacherId, quizId }) {
  const [figureUrls, cardUrls] = await Promise.all([
    api.renderFigures({ questions, language, teacherId, quizId }),
    api.renderCards({ rows, questions, language, teacherId, quizId }),
  ]);
  return { figureUrls, cardUrls };
}

/**
 * REPLACE, DON'T REFUSE (quiz_author_gates_v2 only).
 *
 * The checks after the author — the source check, the key check, the blind
 * solve — each rewrite what they reject and DROP what the rewrite could not
 * fix, as far as the quiz's floor allows. Stacked, they ran out of floor: on a
 * real grade 2 lesson the source check spent the two-question margin, the key
 * check then found one contradiction it could not drop, and the teacher got no
 * quiz (sandbox re-score, 5 Oct 2026). With the gates on, a hard fault the floor
 * cannot spare gets ONE targeted call that writes a NEW question for each such
 * slot from another moment of the lesson (REPLACE_FROM_SOURCE). A replacement
 * is kept only when it passes the whole validator, carries its answer in the
 * lesson (the source check, when the lesson text is known) and passes the
 * caller's own re-check; anything else keeps the original in its slot and
 * stays in `left`, for the caller to drop or refuse — with that reason.
 *
 * @returns {Promise<{questions:object[], replaced:number[], left:number[], costUsd:number, softFaults:string[]|null, error?:string}>}
 */
async function replaceFromSource(api, {
  questions, indices, why, after, digest, language, gradeBand, quizId, lessonSummary, planned = false, knownNames = null,
  sourceText = '', recheck, attempts, ask = null,
}) {
  const out = {
    questions, replaced: [], left: [...indices], costUsd: 0, softFaults: null, rejected: {},
  };
  const ctx = { language, subject: digest.subject, digest, nExpected: questions.length, lessonSummary, quizId };
  // The lesson's own statements no staying question already uses, a few per slot: the rewrite
  // is shown the digest, not the lesson, and a quote it cannot see it cannot copy.
  const SFm = require('./transcript-quiz-source-fidelity');
  // every quote the quiz already uses, the slots being replaced included: a new question asks about another moment
  const used = questions.map((q) => q && q.source_quote).filter(Boolean);
  const moments = sourceText ? SFm.freshMoments(sourceText, used, indices.length * 3) : [];
  const errors = indices.map((i, k) => {
    const mine = moments.filter((_, j) => j % indices.length === k);
    if (ask) return ask(i, mine);
    return `q${i}: REPLACE_FROM_SOURCE — ${why}; write a different question for this slot from another moment of the lesson`
      + (mine.length ? `, and copy that moment word for word as its "source_quote" — these moments are not used yet: ${mine.map((m) => `«${m}»`).join(' / ')}` : '');
  });
  let rw;
  try {
    rw = await api.rewriteRejected({
      questions, errors, digest, language, gradeBand, quizId, lessonSummary, planned, knownNames, partial: true, authorGates: true,
    });
  } catch (err) {
    out.error = String((err && err.message) || err).slice(0, 200);
    rw = { attempted: false };
  }
  out.costUsd = Number(rw.costUsd) || 0;
  const got = (rw.replaced || []).filter((i) => indices.includes(i));
  if (got.length < indices.length) out.rejected.NOT_RETURNED = indices.length - got.length;
  if (rw.attempted && rw.merged && got.length) {
    const SF = require('./transcript-quiz-source-fidelity');
    const carried = new Set(validate(questions, ctx).errors.map(String));
    const v = validate(rw.merged, ctx);
    const fresh = v.errors.filter((e) => !isSoft(e) && !carried.has(String(e)));
    const named = new Set(fresh.map((e) => (/^q(\d+):/.exec(String(e)) || [])[1]).filter(Boolean).map(Number));
    // a new fault on the SET, or on a question the call did not touch, is the call's: nothing is taken
    const setFault = fresh.some((e) => { const m = /^q(\d+):/.exec(String(e)); return !m || !got.includes(Number(m[1])); });
    // Why each slot's replacement was not taken: codes only (no lesson text, no names), for meta and the event.
    const codeOf = (e) => String(e).replace(/^q\d+:\s*/, '').split(/\s|—/)[0];
    if (setFault) fresh.forEach((e) => { out.rejected[codeOf(e)] = (out.rejected[codeOf(e)] || 0) + 1; });
    let ok = setFault ? [] : got.filter((i) => {
      if (!named.has(i)) return true;
      fresh.filter((e) => new RegExp(`^q${i}:`).test(String(e))).forEach((e) => { out.rejected[codeOf(e)] = (out.rejected[codeOf(e)] || 0) + 1; });
      return false;
    });
    if (sourceText) {
      ok = ok.filter((i) => {
        const hard = SF.questionFaults(v.questions[i] || {}, sourceText, { gradeBand }).filter((f) => f.code !== SF.CODES.STEM_LONG);
        hard.forEach((f) => { out.rejected[f.code] = (out.rejected[f.code] || 0) + 1; });
        return !hard.length;
      });
    }
    const stillBad = ok.length ? await recheck(v.questions, ok) : new Set();
    if (stillBad.size) out.rejected.RECHECK = stillBad.size;
    ok = ok.filter((i) => !stillBad.has(i));
    if (ok.length) {
      const merged = v.questions.map((q, i) => (indices.includes(i) && !ok.includes(i) ? questions[i] : q));
      const vf = validate(merged, ctx);
      out.questions = vf.questions;
      out.softFaults = vf.errors.length ? vf.errors : null;
      out.replaced = ok;
      out.left = indices.filter((i) => !ok.includes(i));
    }
  }
  if (attempts) {
    attempts.push({
      attempt: 'replacement', after, indices, replaced: out.replaced, model: rw.model || null, cost_usd: rw.costUsd || null,
      latency_ms: rw.latencyMs || null, rejected: out.rejected,
      errors: out.left.length ? [rw.error || out.error || 'a replacement did not pass its checks'] : [],
    });
  }
  logEvent('transcript_quiz.replacement', {
    quizId, after, asked: indices.length, replaced: out.replaced.length, left: out.left.length, costUsd: out.costUsd, rejected: out.rejected,
  });
  return out;
}

/**
 * THE TOP-UP (quiz_author_gates_v2 only).
 *
 * Every stage after the author that may drop a question takes a few, and
 * nothing refilled the quiz: on ten real lessons the mean slid from 7.8
 * questions (gates off) to about 6.5, most quizzes at the floor of six. After
 * every gates-on stage, a quiz under TOP_UP_TARGET gets ONE call that writes the
 * missing questions (replaceFromSource, on placeholder slots appended to the
 * set) from lesson lines no question uses yet — freshMoments, which also leaves
 * out lines that are themselves questions — and names the questions already in
 * the quiz. The call writes TWO candidates per missing question (as many as
 * MAX_QUESTIONS allows); they are tried in order and at most the missing count
 * is kept, so one that fails leaves room for the next (one in three single
 * candidates was added on ten real lessons). A new question is kept only when it passes everything a replacement
 * passes (the validator, the source check, the blind solve, and for a lesson
 * plan the key check) and then neither repeats nor gives away, nor is given
 * away by, any question in the quiz. One that fails is simply not added: never
 * a second call, never fewer questions than there were, never a question that
 * was there changed. Never throws.
 *
 * @returns {Promise<{record:object|null, questions:object[], changed:boolean, figureUrls?:object, cardUrls?:object, draftedRows?:object[]}>}
 */
const TOP_UP_TARGET = 7;

async function runTopUp(api, {
  questions, digest, language, gradeBand, grade, quizId, teacherId, lessonSummary, planned = false, knownNames = null,
  sourceText = '', slideScript = null, attempts,
}) {
  const n = questions.length;
  if (!sourceText || !n || n >= TOP_UP_TARGET) return { record: null, questions, changed: false };
  const startedAt = Date.now();
  const wanted = TOP_UP_TARGET - n;
  const candidates = Math.max(wanted, Math.min(2 * wanted, MAX_QUESTIONS - n));
  const record = {
    wanted, candidates, added: 0, failed_reasons: {}, cost_usd: 0,
  };
  const fail = (code, k = 1) => { record.failed_reasons[code] = (record.failed_reasons[code] || 0) + k; };
  const finish = (out) => {
    record.cost_usd = Math.round(record.cost_usd * 1e6) / 1e6;
    record.latency_ms = Date.now() - startedAt;
    logEvent('transcript_quiz.top_up', { quizId, ...record });
    return { record, questions, changed: false, ...out };
  };
  const SFm = require('./transcript-quiz-source-fidelity');
  const used = questions.map((q) => q && q.source_quote).filter(Boolean);
  if (!SFm.freshMoments(sourceText, used, candidates * 3).length) {
    fail('NO_UNUSED_LINES', wanted);
    return finish({});
  }
  const slots = Array.from({ length: candidates }, (_, k) => n + k);
  // each new slot starts as a copy of a question in the quiz, for the call to replace
  const padded = [...questions, ...slots.map((_, k) => questions[(n - 1 - (k % n))])];
  const stemOf = (q) => String((q && (q.question || q.question_text)) || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const inQuiz = questions.map((q, i) => `q${i} «${stemOf(q)}»`).join(' / ');
  const ask = (i, mine) => `q${i}: TOP_UP — the quiz needs ${wanted} more question${wanted > 1 ? 's' : ''} (${candidates} candidates are asked for, each on a different line), and q${i} is only a placeholder copy: write a NEW question for this slot`
    + (mine.length ? `; quote one of THESE lines verbatim as its "source_quote" and ask about what that line says: ${mine.map((m) => `«${m}»`).join(' / ')}` : '')
    + '. Ask the child about what the lesson teaches, never about the teacher, the class or what someone said, and with no picture or diagram'
    + `. It must not repeat, give away the answer of, or be answered by any question already in the quiz: ${inQuiz}`;
  const KeyVerify = require('./transcript-quiz-key-verify.service');
  const recheck = async (qs, idx) => {
    try {
      const bad = new Set();
      if (planned && slideScript) {
        const kc = await api.checkKeys({ questions: qs, slideScript, language, quizId, indices: idx });
        record.cost_usd += Number(kc.costUsd) || 0;
        kc.verdicts.filter((x) => x.verdict === 'contradicts').forEach((x) => bad.add(x.index));
      }
      const ask2 = idx.filter((i) => !bad.has(i));
      for (const withLesson of [true, false]) {
        if (!ask2.length) break;
        // eslint-disable-next-line no-await-in-loop
        const kv = await api.verifyKeys({
          questions: qs, indices: ask2, language, grade, subject: digest.subject, digest, lessonSummary, withLesson,
        });
        record.cost_usd += Number(kv.costUsd) || 0;
        kv.verdicts.filter((v) => KeyVerify.FLAGGED.has(v.verdict)).forEach((v) => bad.add(v.index));
      }
      return bad;
    } catch (err) {
      // nothing is lost by not adding: a check that cannot run keeps the quiz as it was
      fail('RECHECK_ERROR', idx.length);
      return new Set(idx);
    }
  };
  const r = await replaceFromSource(api, {
    questions: padded, indices: slots, why: 'top-up', after: 'top_up', digest, language, gradeBand, quizId, lessonSummary,
    planned, knownNames, sourceText, recheck, attempts, ask,
  });
  record.cost_usd += r.costUsd;
  Object.entries(r.rejected || {}).forEach(([code, k]) => { if (code !== 'RECHECK' || !record.failed_reasons.RECHECK_ERROR) fail(code, k); });
  if (r.error) fail('CALL_FAILED', candidates - r.replaced.length);
  // what ships: every question that was there, untouched, then candidates in slot order while
  // each one neither repeats nor gives away, nor is given away by, anything already in the set
  const setOf = (ids) => [...questions, ...ids.map((s) => r.questions[s])];
  const added = [];
  for (const s of [...r.replaced].sort((a, b) => a - b)) {
    if (added.length >= wanted) break;
    const set = setOf([...added, s]);
    const j = set.length - 1;
    const leak = findLeaks(set).some((l) => l.to === j || l.from === j);
    const repeat = duplicateQuestionErrors(set).some((e) => {
      const m = String(e).match(/q(\d+)/g) || [];
      return m.map((x) => Number(x.slice(1))).includes(j);
    });
    if (leak) fail('ANSWER_LEAK');
    else if (repeat) fail('DUPLICATE_QUESTION');
    else added.push(s);
  }
  if (!added.length) return finish({});
  const ctx = { language, subject: digest.subject, digest, lessonSummary, quizId };
  const v = validate(setOf(added), { ...ctx, nExpected: n + added.length });
  const before = new Set(validate(questions, { ...ctx, nExpected: n }).errors.filter((e) => !isSoft(e)).map(String));
  const hardNew = v.errors.filter((e) => !isSoft(e) && !before.has(String(e)));
  if (hardNew.length) {
    fail('SET_FAULT', added.length);
    return finish({});
  }
  const final = v.questions;
  try {
    const rows = toRows(quizId, final);
    const { figureUrls, cardUrls } = await renderFor(api, {
      questions: final, rows, language, teacherId, quizId,
    });
    record.added = added.length;
    return finish({
      questions: final, changed: true, figureUrls, cardUrls, draftedRows: rows,
    });
  } catch (err) {
    fail('RENDER_FAILED', added.length);
    return finish({});
  }
}

/**
 * PICTURE DENSITY — a grade 1-5 maths quiz aims for FIGURE_TARGET pictures.
 *
 * Production drew a picture on 5.5% of maths items: the author was asked for
 * "two or three" and nothing held it to more than one. Too few is a SOFT
 * complaint (FIGURE_FEW) — refusals cost teachers quizzes — so it is answered
 * with a targeted "add a picture" call on the questions a picture helps most
 * (transcript-quiz-rewrite addPictures, the one rewrite allowed to add a
 * figure). The merged set is validated IN FULL like any rewrite; a picture
 * fault on an added question reverts that question alone. Whatever happens,
 * the quiz ships: repaired, partly repaired, or as it was, with FIGURE_FEW in
 * meta.soft_faults. `transcript_quiz.figure_density` records before/after on
 * every grade 1-5 maths quiz, so the rate is measurable.
 *
 * The call may also REPLACE a question no picture can answer (a step of a
 * procedure) with a new read-off question on the same objective; `replaced`
 * names those, and a replacement the validator refuses is reverted to the
 * original question like any other added picture. It asks for one picture more
 * than the shortfall (inside the half cap), and when pictures were refused and
 * the quiz is still short it is called ONCE more with what was refused and why
 * (`rounds` records how many calls ran; `reverted` the questions that still
 * have no picture after a refusal).
 *
 * Runs after every authoring repair and BEFORE the key check and the blind
 * solve, so a stem rewritten to point at its new picture — and a replaced
 * question's new key — is checked like any other. Never throws.
 */
/** The add-pictures repair runs at most this many times; the second only after refusals. */
const DENSITY_ROUNDS = 2;

async function runFigureDensity(api, {
  questions, digest, language, quizId, teacherId, lessonSummary, gradeBand, lessonDrew, attempts,
}) {
  const measure = (qs) => figureDensity(qs, { subject: digest.subject, gradeBand });
  const before = measure(questions);
  if (!before.applies) return { record: null };
  const record = {
    before: before.figured, after: before.figured, target: before.target, n: before.n, need: before.need,
    asked: 0, added: [], replaced: [], repaired: false, reason: null, cost_usd: 0,
  };
  const finish = (out = {}) => {
    const now = measure(out.questions || questions);
    record.after = now.figured;
    record.complaint = now.complaint;
    logEvent('transcript_quiz.figure_density', {
      quizId, before: record.before, after: record.after, target: record.target, n: record.n, asked: record.asked, rounds: record.rounds || 0,
      added: record.added, replaced: record.replaced, reverted: record.reverted || [], repaired: record.repaired, reason: record.reason,
    });
    return { record, ...out };
  };
  if (!before.need) { record.reason = 'enough'; return finish(); }

  const ctx = {
    language, subject: digest.subject, digest, nExpected: questions.length, lessonSummary, quizId,
  };
  const hard = (errs) => errs.filter((e) => !isSoft(e));
  const qIndex = (e) => { const m = /^q(\d+):/.exec(String(e)); return m ? Number(m[1]) : null; };
  let current = questions;
  let currentV = null;
  const added = [];
  const replaced = [];
  const refusedEver = new Set();
  let refused = [];
  let failure = null;
  record.rounds = 0;
  // At most TWO calls, and the second only when the first had pictures refused
  // and the quiz is still short. Live (grade 4 English) the repair bolted bars
  // onto three method questions, all refused by FIGURE_MISMATCH, and the quiz
  // shipped with two; told what was refused and why, a second call replaces them.
  for (let round = 1; round <= DENSITY_ROUNDS; round += 1) {
    const now = measure(current);
    if (!now.need) break;
    // ONE picture more than the shortfall, inside the half cap. Asked for exactly
    // the shortfall, the repair left two of three live fractions quizzes one
    // short: one of its pictures was refused and there was nothing behind it.
    const asked = Math.max(now.need, Math.min(now.need + 1, now.room ?? now.need));
    if (round === 1) record.asked = asked;
    let rw;
    try {
      // eslint-disable-next-line no-await-in-loop
      rw = await api.addPictures({
        questions: current, digest, language, gradeBand, lessonDrew, need: asked, quizId, refused,
      });
    } catch (err) {
      rw = { attempted: true, indices: [], merged: null, added: [], replaced: [], error: err.message };
    }
    if (rw.error) {
      logToFile('❌ transcript quiz: the add-pictures call failed — the quiz ships with what it has', { quizId, round, error: rw.error }, 'error');
    }
    record.cost_usd = Math.round(((record.cost_usd || 0) + (rw.costUsd || 0)) * 1e6) / 1e6;
    if (!rw.attempted) { failure = failure || 'no_candidates'; break; }
    record.rounds = round;
    attempts.push({
      attempt: 'add_pictures', round, indices: rw.indices, added: rw.added, replaced: rw.replaced || [], model: rw.model || null,
      cost_usd: rw.costUsd || null, latency_ms: rw.latencyMs || null, error: rw.error || null,
    });
    if (!rw.merged) { failure = failure || (rw.error ? 'call_failed' : 'nothing_usable'); break; }

    // Validated in full. A hard fault on a question the repair did NOT touch
    // cannot come from it (the set arrived shippable), so it refuses the round;
    // a fault on an ADDED question reverts that one question to what it was.
    let roundAdded = [...rw.added];
    let merged = rw.merged;
    let v = validate(merged, ctx);
    refused = [];
    if (hard(v.errors).length) {
      const errs = hard(v.errors);
      const stray = errs.some((e) => { const i = qIndex(e); return i === null || !roundAdded.includes(i); });
      record.errors = errs.slice(0, 4).map((e) => String(e).slice(0, 160));
      if (stray) { failure = failure || 'merged_set_invalid'; break; }
      const named = new Set(errs.map(qIndex));
      const revert = roundAdded.filter((i) => named.has(i));
      refused = revert.map((i) => ({ index: i, error: String(errs.find((e) => qIndex(e) === i)).slice(0, 220) }));
      revert.forEach((i) => refusedEver.add(i));
      roundAdded = roundAdded.filter((i) => !revert.includes(i));
      if (!roundAdded.length) { failure = failure || 'every_picture_failed'; continue; }
      const entering = current;
      merged = merged.map((q, i) => (revert.includes(i) ? entering[i] : q));
      v = validate(merged, ctx);
      if (hard(v.errors).length) { failure = failure || 'merged_set_invalid'; break; }
    }
    current = v.questions;
    currentV = v;
    added.push(...roundAdded);
    // a replaced question that was reverted is the original again, not new
    replaced.push(...(rw.replaced || []).filter((i) => roundAdded.includes(i)));
    if (!refused.length) break;
  }
  record.reverted = [...refusedEver].filter((i) => !added.includes(i)).sort((a, b) => a - b);
  if (!added.length) { record.reason = failure || 'nothing_usable'; return finish(); }
  try {
    const drafted = toRows(quizId, currentV.questions);
    const { figureUrls, cardUrls } = await renderFor(api, {
      questions: currentV.questions, rows: drafted, language, teacherId, quizId,
    });
    record.added = [...added].sort((a, b) => a - b);
    record.replaced = [...replaced].sort((a, b) => a - b);
    record.repaired = true;
    record.reason = refusedEver.size ? 'added_some' : 'added';
    return finish({
      changed: true, questions: currentV.questions, figureUrls, cardUrls, draftedRows: drafted,
      softFaults: currentV.errors.length ? currentV.errors : null,
    });
  } catch (figErr) {
    logToFile('❌ transcript quiz: the pictures added for density could not be drawn — the quiz ships as it was', { quizId, error: figErr.message }, 'error');
    record.reason = 'render_failed';
    return finish();
  }
}

/**
 * SOURCE FIDELITY (app_settings quiz_author_gates_v2; off by default) — every
 * question's `source_quote` held against the source it was written from, after
 * the author's loop and the picture step and before the key checks, on every
 * source (a recording's transcript, an lp_v8 slide script, a 6-12 plan).
 *
 * WHY. A key the lesson never gave (an answer invented for a question the plan
 * only asked), a word problem with numbers the lesson never used, a quote of the
 * class's slip instead of the fact: each passed every check that existed, and
 * the same row goes to the web and to WhatsApp (transcript-quiz-source-fidelity).
 *
 * WHAT. A refused question is re-authored through the same targeted rewrite
 * every other rejected question goes through (five per call, a second call for
 * the rest), its complaint naming the lesson's own nearest moments; the merged
 * set is validated in full and the replacements gated again. What is still
 * refused is DROPPED, worst first, as far as the quiz's floor allows (the
 * salvage's own rule) — never shipped as the invented row it was. Only what the
 * floor cannot spare ships, counted as `kept_unfixed`.
 * Every count lands in quizzes.meta.source_fidelity, so the weekly numbers show
 * how often authoring invents content. A teaching error the author recorded is
 * kept there for the teacher's report to read later.
 */
async function runSourceFidelity(api, {
  questions, sourceText, digest, language, quizId, teacherId, lessonSummary, gradeBand, attempts, knownNames = null,
  planned = false, quizSource = TRANSCRIPT,
}) {
  const SF = require('./transcript-quiz-source-fidelity');
  const startedAt = Date.now();
  const record = {
    status: 'clean', checked: questions.length, refused: 0, rewritten: 0, dropped: 0, kept_unfixed: 0,
    by_reason: {}, items: [], teaching_errors: [], cost_usd: 0,
  };
  const finish = (out) => {
    const final = (out && out.questions) || questions;
    record.teaching_errors = SF.teachingErrors(final);
    record.latency_ms = Date.now() - startedAt;
    record.cost_usd = Math.round(record.cost_usd * 1e6) / 1e6;
    logEvent('transcript_quiz.source_fidelity', {
      quizId, quiz_source: quizSource, status: record.status, checked: record.checked, refused: record.refused,
      rewritten: record.rewritten, dropped: record.dropped, keptUnfixed: record.kept_unfixed, byReason: record.by_reason,
      teachingErrors: record.teaching_errors.length, costUsd: record.cost_usd, latencyMs: record.latency_ms,
    });
    return { record, ...out };
  };

  const first = SF.sourceFaults(questions, sourceText, { gradeBand });
  const bad = Object.keys(first.byIndex).map(Number);
  record.refused = bad.length;
  bad.forEach((i) => {
    const codes = first.byIndex[i].map((f) => f.code);
    codes.forEach((c) => { record.by_reason[c] = (record.by_reason[c] || 0) + 1; });
    record.items.push({ index: i, reasons: codes, quote: String(questions[i].source_quote || '').slice(0, 200) });
  });
  if (!bad.length) return finish({ changed: false });
  attempts.push({ attempt: 'source_fidelity', errors: first.errors });

  // ── the targeted rewrite, the lesson's own moments in the complaint ────────
  const stillBad = new Set(bad);
  let current = questions;
  let softFaults = null;
  // Five per call (rewriteTargets); what the first call left is the second batch.
  let prefer = [];
  // quiz_author_gates_v2: a grade 1-2 stem is never sent to be CUT. Measured 5 Oct: the shortening
  // rewrite turned "Bunty lifts 7 onto the shelf. How many stay on the floor?" into "Bunty has 20
  // toys. Picks 7 up. How many?" — two defensible answers. The web reads a stem aloud, so a long
  // stem ships whole (kept_soft, below); the rewrite only fixes what is actually wrong.
  const v2Gates = GatesV2.enabled();
  const notToCut = (e) => v2Gates && String(e).includes(`: ${SF.CODES.STEM_LONG}`);
  for (let batch = 0; batch < 2; batch += 1) {
    const errors = SF.sourceFaults(current, sourceText, { gradeBand }).errors.filter((e) => !notToCut(e));
    if (!errors.length) break;
    // eslint-disable-next-line no-await-in-loop
    // What the set already carried before this call (accepted by the loop) is not the replacement's fault.
    const carried = new Set(validate(current, {
      language, subject: digest.subject, digest, nExpected: questions.length, lessonSummary, quizId,
    }).errors.map(String));
    const rw = await api.rewriteRejected({
      questions: current, errors, digest, language, gradeBand, quizId, lessonSummary, planned, knownNames, partial: true,
      authorGates: true, prefer,
    });
    if (!rw.attempted) break;
    record.cost_usd += Number(rw.costUsd) || 0;
    let verrs = null;
    const replacedBad = (rw.replaced || []).filter((i) => stillBad.has(i));
    if (rw.merged && replacedBad.length) {
      const v = validate(rw.merged, {
        language, subject: digest.subject, digest, nExpected: questions.length, lessonSummary, quizId,
      });
      verrs = v.errors;
      // Judged on what the rewrite CHANGED: a soft fault, one the set already
      // carried, or one on a question it did not touch is not the replacement's.
      const own = (e) => {
        const m = /^q(\d+):/.exec(String(e));
        return m ? replacedBad.includes(Number(m[1])) : !carried.has(String(e));
      };
      if (v.errors.every((e) => isSoft(e) || !own(e))) {
        current = v.questions;
        softFaults = v.errors.length ? v.errors : null;
        replacedBad.forEach((i) => {
          if (SF.questionFaults(current[i] || {}, sourceText, { gradeBand }).length) return;
          stillBad.delete(i);
          record.rewritten += 1;
        });
      }
    }
    attempts.push({
      attempt: 'rewrite', after: 'source_fidelity', indices: rw.indices, replaced: rw.replaced,
      model: rw.model || null, cost_usd: rw.costUsd || null, latency_ms: rw.latencyMs || null,
      errors: verrs || [rw.error || 'the rewrite returned no usable replacement'],
    });
    logEvent('transcript_quiz.rewrite_attempted', {
      quizId, after: 'source_fidelity', indices: rw.indices, replaced: rw.replaced, ok: stillBad.size === 0, errors: verrs ? verrs.length : null,
    });
    if (!rw.deferred || !rw.deferred.length) break;
    prefer = rw.deferred;
  }

  // ── drop what is still refused; ship it only when the quiz would break ─────
  // Worst first: a quote that does not carry the answer before a stem that is only long.
  const onlyLong = (i) => SF.questionFaults(current[i] || {}, sourceText, { gradeBand }).every((f) => f.code === SF.CODES.STEM_LONG);
  // quiz_author_gates_v2 — A SOFT FAULT NEVER SPENDS THE MARGIN. A stem the
  // rewrite could not bring under eight words is a sound question a grade 1-2
  // child hears read aloud on the web: it ships, counted as `kept_soft`, and the
  // floor's room is kept for the hard faults the checks after this one find.
  const v2 = GatesV2.enabled();
  const softLeft = v2 ? [...stillBad].filter(onlyLong) : [];
  let gone = [...stillBad].filter((i) => !softLeft.includes(i)).sort((a, b) => (onlyLong(a) - onlyLong(b)) || (a - b));
  let replacedIdx = [];
  const outcome = (i) => {
    if (replacedIdx.includes(i)) return 'replaced';
    if (softLeft.includes(i)) return 'kept_soft';
    return stillBad.has(i) ? null : 'rewritten';
  };
  if (softLeft.length) record.kept_soft = softLeft.length;
  // A hard fault the floor cannot spare: new questions from the lesson first.
  if (v2 && gone.length > Math.max(0, current.length - MIN_QUESTIONS)) {
    const r = await replaceFromSource(api, {
      questions: current, indices: gone, why: 'its answer is still not carried by the lesson', after: 'source_fidelity',
      digest, language, gradeBand, quizId, lessonSummary, planned, knownNames, sourceText, attempts,
      recheck: async () => new Set(),
    });
    record.cost_usd += r.costUsd;
    record.replaced = r.replaced.length;
    if (r.replaced.length) {
      current = r.questions;
      softFaults = r.softFaults;
      replacedIdx = r.replaced;
      r.replaced.forEach((i) => stillBad.delete(i));
      gone = gone.filter((i) => !r.replaced.includes(i));
    }
  }
  let cand = { questions: current, dropped: [], softFaults };
  if (gone.length) {
    const ctx = { language, subject: digest.subject, digest, quizId, lessonSummary };
    // As many as the quiz's floor allows; what is left over ships, counted.
    const room = Math.max(0, current.length - MIN_QUESTIONS);
    const s = room ? salvageWithoutBadFigures(current, gone.slice(0, room).map((i) => `q${i}: SOURCE_UNFIXED — still not carried by the lesson`), ctx) : null;
    if (s && !s.refused) {
      cand = { questions: s.questions, dropped: s.dropped, softFaults: (s.softFaults && s.softFaults.length) ? s.softFaults : softFaults };
    } else {
      record.refused_drop = (s && s.refused) || `no room under the floor of ${MIN_QUESTIONS}`;
    }
  }
  if (current === questions && !cand.dropped.length) {
    record.kept_unfixed = gone.length + softLeft.length;
    record.status = (gone.length || !softLeft.length) ? 'kept_unfixed' : 'kept_soft';
    record.items.forEach((it) => { it.outcome = outcome(it.index) || 'kept_unfixed'; });
    return finish({ changed: false });
  }
  try {
    const drafted = toRows(quizId, cand.questions);
    const { figureUrls, cardUrls } = await renderFor(api, {
      questions: cand.questions, rows: drafted, language, teacherId, quizId,
    });
    record.dropped = cand.dropped.length;
    record.kept_unfixed = gone.length - cand.dropped.length + softLeft.length;
    record.status = (gone.length - cand.dropped.length) ? 'kept_unfixed'
      : (record.dropped ? 'dropped' : (replacedIdx.length ? 'replaced' : (softLeft.length ? 'kept_soft' : 'rewritten')));
    record.items.forEach((it) => {
      it.outcome = outcome(it.index) || (cand.dropped.includes(it.index) ? 'dropped' : 'kept_unfixed');
    });
    attempts.push({ attempt: 'source_fidelity_result', status: record.status, dropped: cand.dropped, errors: cand.softFaults || [] });
    // What it dropped is kept for the blind solve, which may need one back at the floor (bd-ilfwxy.2).
    return finish({
      changed: true, questions: cand.questions, figureUrls, cardUrls, draftedRows: drafted, softFaults: cand.softFaults,
      reserves: cand.dropped.map((i) => current[i]),
    });
  } catch (figErr) {
    // The repaired set cannot be drawn: the authored set ships as it was, counted.
    record.render_error = String(figErr.message || figErr).slice(0, 200);
    record.rewritten = 0;
    record.kept_unfixed = bad.length;
    record.status = 'kept_unfixed';
    record.items.forEach((it) => { it.outcome = 'kept_unfixed'; });
    logToFile('❌ transcript quiz: the source-checked set could not be drawn', { quizId, error: record.render_error }, 'error');
    return finish({ changed: false });
  }
}

/**
 * THE KEY CHECK — an lp_v8 quiz's keys, held against the lesson it was written
 * from, after every authoring and repair step and before a single row is stored.
 *
 * WHY. On sandbox an Urdu quiz keyed the lesson's own planted misconception as
 * the correct answer (Grade 3 واحد اور جمع: "بہار keeps its form" — the lesson
 * teaches بہار → بہاریں three times). The author is given that misconception to
 * build wrong options from; once in 24 items it built the key from it. Nothing
 * downstream compared a key with the lesson, so the quiz went out.
 *
 * WHAT. One LLM call (`lp-quiz-key-check.service`) returns a verdict per item.
 * A `contradicts` item is re-authored ONCE through the same targeted rewrite
 * every other rejected question goes through, with the lesson's quote as its
 * complaint; the merged set goes through the whole validator and only the
 * rewritten items are checked again. What still contradicts is dropped when the
 * quiz keeps its floor (the salvage's own rule and re-validation); otherwise the
 * quiz fails as `key_conflict`, persisted and told — never a silent send.
 * `unclear` never blocks.
 *
 * FAIL-OPEN, deliberately. A checker that throws, times out or returns no
 * verdicts costs the teacher nothing: the quiz ships exactly as authored — as
 * every lp_v8 quiz did before this check existed — the failure is logged at
 * ERROR and recorded as `meta.key_check.status = 'error'`, so the rate is
 * visible. The same holds for the re-check of a rewritten item. Blocking a
 * teacher's quiz on the checker's own outage would trade a rare wrong key for a
 * certain lost quiz on every provider blip.
 *
 * @returns {Promise<{record:object, changed?:boolean, failed?:boolean,
 *   questions?:object[], figureUrls?:object, cardUrls?:object, draftedRows?:object[],
 *   softFaults?:string[]|null}>}
 */
async function runKeyCheck(api, {
  questions, slideScript, digest, language, quizId, teacherId, lessonSummary, gradeBand, attempts, knownNames = null,
  quizSource = LP_V8, sourceText = '',
}) {
  const KeyCheck = require('./lp-quiz-key-check.service');
  const startedAt = Date.now();
  const record = {
    status: 'clean', model: null, checked: questions.length, contradicted: 0, fixed: 0, dropped: 0,
    unclear: 0, missing: 0, ungrounded: 0, cost_usd: 0, conflicts: [],
  };
  const finish = (out) => {
    record.latency_ms = Date.now() - startedAt;
    record.cost_usd = Math.round(record.cost_usd * 1e6) / 1e6;
    logEvent('transcript_quiz.key_check', {
      quizId, quiz_source: quizSource, status: record.status, model: record.model,
      checked: record.checked, contradicted: record.contradicted, fixed: record.fixed, dropped: record.dropped,
      unclear: record.unclear, missing: record.missing, ungrounded: record.ungrounded,
      costUsd: record.cost_usd, latencyMs: record.latency_ms,
    });
    return { record, ...out };
  };
  const failOpen = (what, err) => {
    const message = String((err && err.message) || err || 'unknown').slice(0, 200);
    logToFile(`❌ lp quiz: key check ${what} failed — shipping without it (fail-open)`, { quizId, error: message }, 'error');
    return message;
  };

  // ── 1. the check ──────────────────────────────────────────────────────────
  let first;
  try {
    first = await api.checkKeys({ questions, slideScript, language, quizId });
  } catch (err) {
    record.status = 'error';
    record.error = failOpen('call', err);
    return finish({ changed: false });
  }
  if (first.skipped) {
    record.status = first.skipped;
    record.checked = 0;
    return finish({ changed: false });
  }
  record.model = first.model || null;
  record.cost_usd += Number(first.costUsd) || 0;
  first.verdicts.forEach((v) => {
    if (v.verdict === 'unclear') record.unclear += 1;
    if (v.missing) record.missing += 1;
    if (v.verdict === 'contradicts' && !v.grounded) record.ungrounded += 1;
  });
  const bad = first.verdicts.filter((v) => v.verdict === 'contradicts');
  record.contradicted = bad.length;
  if (!bad.length) return finish({ changed: false });

  const complaints = bad.map((v) => KeyCheck.conflictComplaint(v, questions[v.index]));
  record.conflicts = bad.map((v) => ({
    index: v.index,
    keyed: KeyCheck.keyedText(questions[v.index]).slice(0, 120),
    quote: String(v.quote || '').slice(0, 200),
    grounded: Boolean(v.grounded),
  }));
  attempts.push({ attempt: 'key_check', model: record.model, cost_usd: first.costUsd || null, latency_ms: first.latencyMs || null, errors: complaints });
  logToFile('⚠️ lp quiz: the key check found answers the lesson contradicts', { quizId, indices: bad.map((v) => v.index) });

  // ── 2. ONE targeted rewrite, with the lesson's quote as the complaint ──────
  const stillBad = new Set(bad.map((v) => v.index));
  let current = questions;
  let softFaults = null;
  const rw = await api.rewriteRejected({
    // More than five conflicting keys: the worst five are rewritten, the rest dropped below.
    questions, errors: complaints, digest, language, gradeBand, quizId, lessonSummary, planned: true, knownNames, partial: true,
  });
  if (rw.attempted) {
    record.cost_usd += Number(rw.costUsd) || 0;
    let verrs = null;
    const replacedBad = (rw.replaced || []).filter((i) => stillBad.has(i));
    if (rw.merged && replacedBad.length) {
      const v = validate(rw.merged, {
        language, subject: digest.subject, digest, nExpected: questions.length, lessonSummary, quizId,
      });
      verrs = v.errors;
      // The same bar every other shipped set meets: no hard fault left.
      if (v.errors.every((e) => isSoft(e))) {
        let again = new Set();
        try {
          const re = await api.checkKeys({ questions: v.questions, slideScript, language, quizId, indices: replacedBad });
          record.cost_usd += Number(re.costUsd) || 0;
          again = new Set(re.verdicts.filter((x) => x.verdict === 'contradicts').map((x) => x.index));
        } catch (err) {
          record.recheck_error = failOpen('re-check', err);
        }
        current = v.questions;
        softFaults = v.errors.length ? v.errors : null;
        replacedBad.forEach((i) => {
          if (again.has(i)) return;
          stillBad.delete(i);
          record.fixed += 1;
        });
      }
    }
    attempts.push({
      attempt: 'rewrite', after: 'key_check', indices: rw.indices, replaced: rw.replaced,
      model: rw.model || null, cost_usd: rw.costUsd || null, latency_ms: rw.latencyMs || null,
      errors: verrs || [rw.error || 'the rewrite returned no usable replacement'],
    });
    logEvent('transcript_quiz.rewrite_attempted', {
      quizId, after: 'key_check', indices: rw.indices, replaced: rw.replaced, ok: stillBad.size === 0, errors: verrs ? verrs.length : null,
    });
  }

  // ── 3. drop what still contradicts — or, under the floor, replace it ──────
  const ctx = { language, subject: digest.subject, digest, quizId, lessonSummary };
  let replacedOnce = false;
  const dropFrom = async (set, indices) => {
    if (!indices.length) return { questions: set, dropped: [], softFaults };
    const errs = indices.map((i) => `q${i}: KEY_CONFLICT — still contradicts the lesson`);
    const s = salvageWithoutBadFigures(set, errs, ctx);
    if (s && !s.refused) {
      return { questions: s.questions, dropped: s.dropped, softFaults: (s.softFaults && s.softFaults.length) ? s.softFaults : null };
    }
    // quiz_author_gates_v2: under the floor, ONE call writes new questions from the lesson (replaceFromSource).
    if (s && s.floor && GatesV2.enabled() && !replacedOnce) {
      replacedOnce = true;
      const r = await replaceFromSource(api, {
        questions: set, indices, why: 'the lesson contradicts its key, and a repair did not fix it', after: 'key_check',
        digest, language, gradeBand, quizId, lessonSummary, planned: true, knownNames, sourceText, attempts,
        recheck: async (qs, idx) => {
          try {
            const re = await api.checkKeys({ questions: qs, slideScript, language, quizId, indices: idx });
            record.cost_usd += Number(re.costUsd) || 0;
            return new Set(re.verdicts.filter((x) => x.verdict === 'contradicts').map((x) => x.index));
          } catch (err) {
            record.recheck_error = failOpen('re-check', err);
            return new Set();
          }
        },
      });
      record.cost_usd += r.costUsd;
      record.replaced = r.replaced.length;
      if (!r.left.length) return { questions: r.questions, dropped: [], softFaults: r.softFaults, replaced: r.replaced };
      const s2 = r.replaced.length ? salvageWithoutBadFigures(r.questions, r.left.map((i) => `q${i}: KEY_CONFLICT — still contradicts the lesson`), ctx) : null;
      if (s2 && !s2.refused) {
        return {
          questions: s2.questions, dropped: s2.dropped, softFaults: (s2.softFaults && s2.softFaults.length) ? s2.softFaults : null, replaced: r.replaced,
        };
      }
      record.refused = `a replacement from the lesson was tried and ${r.left.length} of ${indices.length} still contradict it: ${(s2 && s2.refused) || s.refused}`;
      return null;
    }
    record.refused = (s && s.refused) || 'nothing could be dropped';
    return null;
  };
  const allBad = bad.map((v) => v.index);
  const candidates = [{ gone: [...stillBad].sort((a, b) => a - b), make: () => dropFrom(current, [...stillBad].sort((a, b) => a - b)) }];
  // Only if the repaired set cannot be DRAWN: the authored set minus every
  // flagged item. (When nothing was repaired it is the same set — not retried.)
  if (current !== questions) candidates.push({ gone: allBad, repairsLost: true, make: () => dropFrom(questions, allBad) });
  for (const { gone, repairsLost, make } of candidates) {
    // eslint-disable-next-line no-await-in-loop
    const cand = await make();
    if (!cand) continue;
    try {
      const drafted = toRows(quizId, cand.questions);
      // eslint-disable-next-line no-await-in-loop
      const { figureUrls, cardUrls } = await renderFor(api, {
        questions: cand.questions, rows: drafted, language, teacherId, quizId,
      });
      if (repairsLost) record.fixed = 0;
      const replaced = cand.replaced || [];
      record.dropped = cand.dropped.length;
      record.status = replaced.length ? 'replaced' : (cand.dropped.length ? 'dropped' : 'fixed');
      record.conflicts.forEach((c) => {
        if (replaced.includes(c.index)) c.outcome = 'replaced';
        else c.outcome = gone.includes(c.index) ? 'dropped' : 'fixed';
      });
      attempts.push({ attempt: 'key_check_result', status: record.status, dropped: cand.dropped, errors: cand.softFaults || [] });
      return finish({
        changed: true, questions: cand.questions, figureUrls, cardUrls, draftedRows: drafted, softFaults: cand.softFaults,
      });
    } catch (figErr) {
      record.render_error = String(figErr.message || figErr).slice(0, 200);
      logToFile('❌ lp quiz: the key-checked set could not be drawn', { quizId, error: record.render_error }, 'error');
    }
  }
  record.status = 'failed';
  record.conflicts.forEach((c) => { c.outcome = stillBad.has(c.index) ? 'failed' : 'fixed'; });
  return finish({ failed: true });
}

/**
 * THE LAST REPAIR — for a question written AFTER the author's loop.
 *
 * The loop validates every set it writes and repairs its in-place faults (a
 * verb that guesses the child's gender, two English terms side by side). The
 * steps after it — the picture step that REPLACES a question, the key check's
 * and the blind solve's rewrites — accept any set whose faults are soft, and no
 * repair runs after them. On staging (24 Sep 2026) the picture step replaced q5
 * with a picture question whose explanation read "Quotient whole", "Remainder
 * Numerator", and it shipped that way.
 *
 * So, before the rows are stored: the in-place faults (the child's gender,
 * English terms side by side, a name in English letters) of every question
 * whose text is not one the loop settled get ONE rewrite call — the worst five
 * (rewriteTargets `partial`). The repair may change only the text its complaint
 * names; the picture, the key, the options' order, the objective and the level
 * stay exactly as they were, and a change to the options is kept only if the
 * key stays where it was. The merged set must validate with no hard fault and
 * with fewer in-place faults, and must draw; otherwise the set is kept as it
 * was. This pass never costs the teacher the quiz.
 *
 * @returns {Promise<{record:object|null, changed?:boolean, questions?:object[],
 *   figureUrls?:object, cardUrls?:object, draftedRows?:object[], faults?:string[]}>}
 */
const FINAL_REPAIRABLE = new RegExp(`${ADDRESS_FAULT.source}|${ADJACENT_FAULT.source}|${NAME_FAULT.source}`);
/** What a question SAYS — the text a repair would change. */
const textSignature = (q) => JSON.stringify([q && q.question, q && q.options, q && q.explanation, q && q.option_feedback]);
/** The fields a complaint names: «q5: URDU_ADJACENT_TERMS — explanation + option 0 put …». */
function namedFields(complaint) {
  const m = /—\s*(.+?)\s+(?:speaks?|puts?)\b/.exec(String(complaint));
  return m ? m[1].split(/\s*\+\s*/).map((f) => f.trim()) : [];
}
/** The original question with only the named text taken from its repair — or null when the repair moved the key. */
function textOnlyRepair(orig, repl, fields, { namesOnly = false } = {}) {
  if (!repl || typeof repl !== 'object') return null;
  const sameShape = Array.isArray(repl.options) && Array.isArray(orig.options) && repl.options.length === orig.options.length
    && Number(repl.correct_index) === Number(orig.correct_index)
    && JSON.stringify(repl.correct_indices || null) === JSON.stringify(orig.correct_indices || null);
  // A name in English letters is not rewritten by the model: the code writes
  // the name's Urdu spelling into the question as it was, picture labels
  // included (spellNames) — so that question is taken whole, key unmoved.
  if (namesOnly) return sameShape ? { ...repl, slo_id: orig.slo_id, level: orig.level } : null;
  const out = { ...orig };
  const has = (rx) => fields.some((f) => rx.test(f));
  if (has(/^question$/) && String(repl.question || '').trim()) out.question = repl.question;
  if (has(/^option \d/)) {
    if (!sameShape) return null;
    out.options = repl.options;
  }
  if (has(/^explanation$/) && String(repl.explanation || '').trim()) out.explanation = repl.explanation;
  if (has(/^option_feedback/) && repl.option_feedback && typeof repl.option_feedback === 'object') {
    const keys = (fb) => Object.keys((fb && fb.wrong) || {}).sort().join(',');
    if (keys(repl.option_feedback) !== keys(orig.option_feedback)) return null;
    out.option_feedback = repl.option_feedback;
  }
  return out;
}


/**
 * A leak rewrite is shown the lesson (quiz_author_gates_v2). An ANSWER_LEAK
 * complaint names the two questions and the words that give the answer away,
 * but no line of the lesson; the rewrite wrote "a different fact" from the
 * digest and quoted a summary ("Transport means moving people or goods…"),
 * which the source check then dropped — 5 of 14 of its drops on one 10-source
 * run. Each such complaint now carries a few of the lesson's own lines no
 * question quotes yet, as REPLACE_FROM_SOURCE already does. Once per complaint.
 */
function withLessonMoments(errors, questions, sourceText) {
  if (!Array.isArray(errors) || !sourceText) return errors;
  const leaks = errors.filter((e) => /^q\d+: ANSWER_LEAK\b/.test(String(e)) && !/not used yet:/.test(String(e)));
  if (!leaks.length) return errors;
  const SFm = require('./transcript-quiz-source-fidelity');
  const used = (questions || []).map((q) => q && q.source_quote).filter(Boolean);
  const moments = SFm.freshMoments(sourceText, used, leaks.length * 3);
  if (!moments.length) return errors;
  let k = -1;
  return errors.map((e) => {
    if (!leaks.includes(e)) return e;
    k += 1;
    const mine = moments.filter((_, j) => j % leaks.length === k);
    return mine.length
      ? `${e}; write the new question from a moment of the lesson and copy it word for word as its "source_quote" — these moments are not used yet: ${mine.map((m) => `«${m}»`).join(' / ')}`
      : e;
  });
}

async function runFinalSoftRepair(api, {
  questions, settled, digest, language, quizId, teacherId, lessonSummary, gradeBand, planned, attempts, knownNames = null,
}) {
  const ctx = { language, subject: digest.subject, digest, quizId, lessonSummary };
  const qIndex = (e) => Number(/^q(\d+)/.exec(String(e))[1]);
  const before = validate(questions, { ...ctx, nExpected: questions.length });
  const late = new Set(questions.map((q, i) => (settled.has(textSignature(q)) ? -1 : i)).filter((i) => i >= 0));
  const faults = before.errors.filter((e) => FINAL_REPAIRABLE.test(e) && late.has(qIndex(e)));
  if (!faults.length) return { record: null };
  const record = {
    status: 'unchanged', eligible: [...new Set(faults.map(qIndex))].sort((a, b) => a - b), asked: [], fixed: 0, cost_usd: 0,
  };
  const keep = (why) => {
    record.reason = why;
    record.remaining = faults.length;
    logEvent('transcript_quiz.final_repair', { quizId, ...record });
    return { record, faults: before.errors.filter((e) => FINAL_REPAIRABLE.test(e)) };
  };
  let rw;
  try {
    rw = await api.rewriteRejected({
      questions, errors: faults, digest, language, gradeBand, quizId, lessonSummary, planned, partial: true, knownNames,
    });
  } catch (err) {
    record.status = 'error';
    return keep(String((err && err.message) || err).slice(0, 160));
  }
  record.asked = rw.indices || [];
  record.cost_usd = Number(rw.costUsd) || 0;
  if (!rw.attempted || !rw.merged) return keep(rw.error ? 'rewrite_failed' : 'nothing_usable');
  const fieldsFor = (i) => [...new Set(faults.filter((e) => qIndex(e) === i).flatMap(namedFields))];
  const namesOnly = (i) => faults.filter((e) => qIndex(e) === i).every((e) => NAME_FAULT.test(e));
  const candidate = questions.map((q, i) => ((rw.replaced || []).includes(i)
    ? (textOnlyRepair(q, rw.merged[i], fieldsFor(i), { namesOnly: namesOnly(i) }) || q) : q));
  const after = validate(candidate, { ...ctx, nExpected: candidate.length });
  const hard = after.errors.filter((e) => !isSoft(e));
  const inPlaceBefore = before.errors.filter((e) => FINAL_REPAIRABLE.test(e)).length;
  const inPlaceAfter = after.errors.filter((e) => FINAL_REPAIRABLE.test(e));
  if (hard.length) return keep('merged_set_invalid');
  if (inPlaceAfter.length >= inPlaceBefore) return keep('nothing_fixed');
  let figureUrls;
  let cardUrls;
  let drafted;
  try {
    drafted = toRows(quizId, after.questions);
    ({ figureUrls, cardUrls } = await renderFor(api, {
      questions: after.questions, rows: drafted, language, teacherId, quizId,
    }));
  } catch (err) {
    return keep('render_failed');
  }
  record.status = 'fixed';
  record.fixed = inPlaceBefore - inPlaceAfter.length;
  record.remaining = inPlaceAfter.length;
  attempts.push({ attempt: 'final_repair', indices: record.asked, replaced: rw.replaced, errors: inPlaceAfter });
  logEvent('transcript_quiz.final_repair', { quizId, ...record });
  return {
    record, changed: true, questions: after.questions, figureUrls, cardUrls, draftedRows: drafted, faults: inPlaceAfter, names: rw.names,
  };
}

/**
 * THE SUMMARY IS TRUE BY THE SUBJECT — a quiz written from a RECORDING.
 *
 * WHY. The teacher's sheet prints what the lesson covered — the one-liner, the
 * summary, the "what this quiz checks" line, and each card's objective — all
 * written from the recording, which can hold a mistake. On the 136 production
 * quizzes that carried a wrong key, 27 printed the class's wrong fact on the
 * sheet as what was taught, while the quiz under it said the opposite. The
 * operator's decision (option B): the sheet stops asserting it; it does not
 * correct the teacher and nothing is sent to anyone.
 *
 * WHAT. One call on the verify model with NOTHING about the lesson
 * (transcript-quiz-summary-truth): a false line comes back rewritten if code
 * accepts the rewrite, else it is dropped. Runs after the blind solve, whose
 * notes on the keys it disagreed with (the fact by the subject — "the first
 * step of long division is divide") ride along as hints: on the 136 production
 * quizzes with a wrong key, the solve had already named the fact in most of the
 * lines a context-free check alone let through. A summary left with no
 * sentence falls back to the checked one-liner, then to a line naming only the
 * topic — never empty (the validator requires one, and the last repair
 * re-validates).
 *
 * FAIL-OPEN. A throw or an unusable reply ships the texts as authored,
 * recorded as `meta.summary_truth.status = 'error'` and logged at error.
 *
 * @returns {Promise<{record:object, lessonSummary:string|null, extras:object, slos?:object[]}>}
 */
/**
 * The facts the blind solve noted where it disagreed with a key — its note on
 * every flagged item (another answer, two answers, or none right), which names
 * the fact by the subject. Only notes: never the item, the key or a child.
 */
function answerCheckFindings(kvRecord) {
  const flagged = new Set(['disagree', 'ambiguous', 'none_correct']);
  return [...new Set(((kvRecord && kvRecord.disagreements) || [])
    .filter((d) => d && flagged.has(d.verdict) && String(d.note || '').trim())
    .map((d) => String(d.note).trim()))];
}

async function runSummaryTruth(api, {
  lessonSummary, extras, digest, language, quizId, quizSource, grade = null, topic = null, hints = [],
}) {
  const startedAt = Date.now();
  const record = {
    status: 'clean', model: null, checked: 0, flagged: 0, rewritten: 0, dropped: 0, missing: 0, cost_usd: 0, lines: [],
  };
  const finish = (out) => {
    record.latency_ms = Date.now() - startedAt;
    record.cost_usd = Math.round((Number(record.cost_usd) || 0) * 1e6) / 1e6;
    // Counts only — never a line of the summary (it can quote the lesson).
    logEvent('transcript_quiz.summary_truth', {
      quizId, quiz_source: quizSource, status: record.status, model: record.model, checked: record.checked,
      flagged: record.flagged, rewritten: record.rewritten, dropped: record.dropped, missing: record.missing,
      fallback: record.fallback || null, costUsd: record.cost_usd, latencyMs: record.latency_ms,
    });
    return { record, ...out };
  };
  let out;
  try {
    out = await api.checkSummaryTruth({
      lessonSummary: lessonSummary || '', extras: extras || {}, slos: (digest && digest.slos) || [],
      subject: digest && digest.subject, grade, hints,
    });
  } catch (err) {
    record.status = 'error';
    record.error = String((err && err.message) || err || 'unknown').slice(0, 200);
    logToFile('❌ transcript quiz: summary truth check failed — shipping the summary as authored (fail-open)', {
      quizId, quiz_source: quizSource, error: record.error,
    }, 'error');
    return finish({ lessonSummary, extras });
  }
  Object.assign(record, {
    hints: Array.isArray(hints) ? hints.length : 0,
    model: out.model || null, checked: out.checked || 0, flagged: out.flagged || 0, rewritten: out.rewritten || 0,
    dropped: out.dropped || 0, missing: out.missing || 0, cost_usd: Number(out.costUsd) || 0, lines: out.lines || [],
  });
  if (out.skipped) record.status = 'skipped';
  else if (record.flagged) record.status = 'fixed';
  let summary = out.lessonSummary;
  if (String(lessonSummary || '').trim() && !String(summary || '').trim()) {
    const short = out.extras && out.extras.lesson_summary_short;
    record.fallback = short ? 'short' : 'topic';
    summary = short || resolveUx('tqSummaryTopicOnly', { language, params: { topic: topic || (digest && digest.topic) || '' } });
  }
  return finish({ lessonSummary: summary, extras: out.extras, slos: out.slos });
}

/**
 * THE BLIND SOLVE — every lesson quiz's keys, transcript and lp_v8 alike, held
 * against an independent solver's answers, after every authoring and repair step
 * (and after the lp_v8 key check) and before a single row is stored.
 *
 * WHY. On sandbox a transcript quiz keyed «لفظ حال کے جوڑ توڑ میں کون سے حروف…»
 * to «ہ، ا، ل» (حال is spelled ح ا ل) and offered two options for «سلام» that
 * hold the same four letters — two right answers. The class report trusts the
 * key, so it told the teacher the misspelling was right and planned tomorrow's
 * drill on it. The key check cannot see this: a spelling is in no lesson source,
 * and a transcript quiz has no source to check at all.
 *
 * WHAT. One LLM call (`transcript-quiz-key-verify.service`, its own stronger
 * model) answers every item without its key; code compares. Then every item it
 * did not flag is solved AGAIN with nothing about the lesson (`withLesson:
 * false`): the summary is written from the recording and repeats a mistake made
 * in class, and on staging it talked the solver into agreeing that 4/8 is not a
 * proper fraction. An item the subject alone decides differently is flagged
 * like any other (`pass: 'bare'`); `unsure` there never blocks. An item it answers
 * differently (`disagree`), finds a second correct option in (`ambiguous`) or no
 * correct option in (`none_correct`) is re-authored ONCE through the same
 * targeted rewrite every other rejected question goes through, with the
 * disagreement as its complaint; the merged set goes through the whole validator
 * and only the rewritten items are solved again. What still disagrees is dropped
 * when the quiz keeps its floor (the salvage's own rule and re-validation);
 * otherwise the quiz fails as `key_disagreement`, persisted and told — never a
 * silent send. `unclear` never blocks.
 *
 * FAIL-OPEN, for the reason the key check is: a solver that throws, times out or
 * returns no answers ships the quiz exactly as authored — as every quiz shipped
 * before this step existed — logged at ERROR and recorded as
 * `meta.key_verify.status = 'error'`. A failed re-solve of a rewritten item
 * keeps the rewrite (it already passed the validator), recorded as
 * `recheck_error`.
 *
 * @returns {Promise<{record:object, changed?:boolean, failed?:boolean,
 *   questions?:object[], figureUrls?:object, cardUrls?:object, draftedRows?:object[],
 *   softFaults?:string[]|null}>}
 */
async function runKeyVerify(api, {
  questions, digest, language, quizId, teacherId, lessonSummary, gradeBand, grade, quizSource, attempts, knownNames = null,
  sourceText = '', round = false, reserves = [],
}) {
  const KeyVerify = require('./transcript-quiz-key-verify.service');
  const startedAt = Date.now();
  const record = {
    status: 'clean', model: null, checked: questions.length, agreed: 0, disagreed: 0, ambiguous: 0, none_correct: 0,
    unclear: 0, missing: 0, fixed: 0, dropped: 0, cost_usd: 0, disagreements: [],
    // The second solve, without the lesson: how many it checked, and what it found.
    bare: {
      status: 'skipped', checked: 0, agreed: 0, flagged: 0, unclear: 0,
    },
    // The questions the full solve says ask the same fact: what it named, what
    // passed the contract in code, what the rewrite replaced, what shipped.
    same_fact: {
      returned: 0, confirmed: [], unconfirmed: [], fixed: [], shipped: [],
    },
  };
  const finish = (out) => {
    record.latency_ms = Date.now() - startedAt;
    record.cost_usd = Math.round(record.cost_usd * 1e6) / 1e6;
    logEvent('transcript_quiz.key_verify', {
      quizId, quiz_source: quizSource, status: record.status, model: record.model,
      checked: record.checked, agreed: record.agreed, disagreed: record.disagreed, ambiguous: record.ambiguous,
      none_correct: record.none_correct, unclear: record.unclear, missing: record.missing,
      fixed: record.fixed, dropped: record.dropped, costUsd: record.cost_usd, latencyMs: record.latency_ms,
      bareStatus: record.bare.status, bareChecked: record.bare.checked, bareFlagged: record.bare.flagged,
      sameFactReturned: record.same_fact.returned, sameFactConfirmed: record.same_fact.confirmed.length,
      sameFactFixed: record.same_fact.fixed.length,
    });
    return { record, ...out };
  };
  const failOpen = (what, err) => {
    const message = String((err && err.message) || err || 'unknown').slice(0, 200);
    logToFile(`❌ transcript quiz: key verify ${what} failed — shipping without it (fail-open)`, {
      quizId, quiz_source: quizSource, error: message,
    }, 'error');
    return message;
  };
  const solve = (qs, indices = null, withLesson = true, again = false) => api.verifyKeys({
    questions: qs, indices, language, grade, subject: digest.subject, digest, lessonSummary, withLesson, again,
  });
  const flagged = (v) => KeyVerify.FLAGGED.has(v.verdict);
  /**
   * The same items solved again WITHOUT the lesson — every one the first solve
   * did not flag. Returns the verdicts with the second solve's flags merged in
   * (a flag there replaces the first solve's agree/unsure), or the first
   * solve's verdicts untouched when the second one fails (fail-open, at error).
   *
   * "No option is right" and "two options are right" count at once: they are
   * what a mistake made in class leaves behind (the 4/8 item had no right
   * answer). "Another option is right" counts only if a second look — the same
   * items, the options in a different order — says so too: most first answers
   * of that kind were a slip between an option's position and its text (the
   * note said "'t' is silent" beside the position of "s").
   *
   * Replayed on production (read-only, 24 Sep 2026): on 631 random items from
   * 80 quizzes it flags 7 (3 real, 2 debatable, 2 wrong; the second look
   * removed 9 of 13 first answers of "another option"); on 162 items whose key
   * the class had defended against the subject (1 – 24 Sep, screened from
   * 18,664) it flags 101. The solve WITH the lesson had let such items through.
   */
  const withoutLesson = async (qs, verdicts, stats) => {
    const idx = verdicts.filter((v) => !flagged(v)).map((v) => v.index);
    if (!idx.length) return { verdicts, costUsd: 0 };
    try {
      const bare = await solve(qs, idx, false);
      let costUsd = Number(bare.costUsd) || 0;
      const byIndex = new Map(bare.verdicts.map((v) => [v.index, v]));
      const toConfirm = bare.verdicts.filter((v) => v.verdict === 'disagree').map((v) => v.index);
      let confirmed = new Set();
      if (toConfirm.length) {
        const again = await solve(qs, toConfirm, false, true);
        costUsd += Number(again.costUsd) || 0;
        confirmed = new Set(again.verdicts.filter(flagged).map((v) => v.index));
        if (stats) { stats.second_look = toConfirm.length; stats.confirmed = confirmed.size; }
      }
      const counts = (b) => b && flagged(b) && (b.verdict !== 'disagree' || confirmed.has(b.index));
      if (stats) {
        stats.status = 'ok';
        stats.checked += idx.length;
        // What the bare solve listed per item (authored indices; null = not solved here, or unsure).
        stats.solved = qs.map((_, i) => { const b = byIndex.get(i); return b && b.blind ? b.blind : null; });
        bare.verdicts.forEach((v) => {
          if (counts(v)) stats.flagged += 1;
          else if (v.verdict === 'agree') stats.agreed += 1;
          else stats.unclear += 1;
        });
      }
      return {
        verdicts: verdicts.map((v) => {
          const b = byIndex.get(v.index);
          return counts(b) ? b : v;
        }),
        costUsd,
      };
    } catch (err) {
      const message = String((err && err.message) || err || 'unknown').slice(0, 200);
      logToFile('❌ transcript quiz: key verify without the lesson failed — keeping the solve with it (fail-open)', {
        quizId, quiz_source: quizSource, error: message,
      }, 'error');
      if (stats) { stats.status = 'error'; stats.error = message; }
      return { verdicts, costUsd: 0 };
    }
  };

  // ── 1. the solve ──────────────────────────────────────────────────────────
  let first;
  try {
    first = await solve(questions);
  } catch (err) {
    record.status = 'error';
    record.error = failOpen('call', err);
    return finish({ changed: false });
  }
  if (first.skipped) {
    record.status = first.skipped;
    record.checked = 0;
    return finish({ changed: false });
  }
  record.model = first.model || null;
  record.cost_usd += Number(first.costUsd) || 0;
  first.verdicts.forEach((v) => { if (v.missing) record.missing += 1; });
  // What the solver listed for EVERY item, not only a flagged one (authored indices; null = unsure):
  // an agreed item that later proves to have two true options can then be told from a mapping fault.
  record.solved = { lesson: questions.map((_, i) => { const v = first.verdicts.find((x) => x.index === i); return v && v.blind ? v.blind : null; }) };
  // ── 1b. the same items, without the lesson ────────────────────────────────
  const second = await withoutLesson(questions, first.verdicts, record.bare);
  record.cost_usd += second.costUsd;
  const verdicts = second.verdicts;
  const COUNT = {
    agree: 'agreed', disagree: 'disagreed', ambiguous: 'ambiguous', none_correct: 'none_correct', unclear: 'unclear',
  };
  verdicts.forEach((v) => {
    if (COUNT[v.verdict]) record[COUNT[v.verdict]] += 1;
  });
  const bad = verdicts.filter(flagged);

  // ── 1c. the same fact asked twice ─────────────────────────────────────────
  // The full solve names the questions it reads as asking the same fact with
  // the same answer. On its own that is right about three times in five (it
  // pairs one template on another item, or two questions on one topic with
  // different answers), so only a pair that ALSO passes the contract in code —
  // the same answer, the same numbers and quoted items — is acted on: the later
  // question joins the rewrite below with the repeat's own complaint. The rest
  // are only logged. Never a reason to drop a question or fail the quiz.
  const named = Array.isArray(first.sameFact) ? first.sameFact : [];
  record.same_fact.returned = named.length;
  named.forEach(([i, j]) => {
    (confirmsSameFact(questions[i], questions[j]) ? record.same_fact.confirmed : record.same_fact.unconfirmed).push([i, j]);
  });
  const repeatAt = new Map();          // later question → the earlier one it repeats
  record.same_fact.confirmed.forEach(([i, j]) => { if (!repeatAt.has(j)) repeatAt.set(j, i); });
  const repeatComplaints = [...repeatAt].map(([j, i]) => solverDuplicateComplaint(questions, i, j));
  if (named.length) {
    logEvent('transcript_quiz.duplicate_question', {
      quizId, stage: 'solver', quiz_source: quizSource, questions: repeatAt.size, indices: [...repeatAt.keys()],
      confirmed: record.same_fact.confirmed, unconfirmed: record.same_fact.unconfirmed,
    });
  }
  const repeatLeft = () => repeatComplaints.filter((e) => repeatAt.has(Number(/^q(\d+)/.exec(e)[1])));
  if (!bad.length && !repeatAt.size) return finish({ changed: false });

  const complaints = bad.map((v) => KeyVerify.disagreementComplaint(v, questions[v.index]));
  record.disagreements = bad.map((v) => ({
    index: v.index,
    verdict: v.verdict,
    pass: v.pass === 'bare' ? 'bare' : 'lesson',
    keyed: KeyVerify.optionText(questions[v.index], v.keyed).slice(0, 120),
    blind: KeyVerify.optionText(questions[v.index], v.blind || []).slice(0, 120),
    note: String(v.note || '').slice(0, 200),
  }));
  attempts.push({
    attempt: 'key_verify', model: record.model, cost_usd: first.costUsd || null, latency_ms: first.latencyMs || null, errors: [...complaints, ...repeatComplaints],
  });
  if (bad.length) {
    logToFile('⚠️ transcript quiz: a blind solver disagrees with answer keys', {
      quizId, quiz_source: quizSource, indices: bad.map((v) => v.index), verdicts: bad.map((v) => v.verdict),
    });
  }

  // A class's evening round never rewrites (nobody reviews a round before a child plays it): a flagged item ships as
  // authored with the solver's pick, and the round holds it out and queues it for a person (web-quiz-evening-round).
  if (round) {
    if (bad.length) record.status = 'held';
    record.disagreements.forEach((d) => { d.outcome = 'held'; });
    record.same_fact.shipped = [...repeatAt.keys()].sort((a, b) => a - b);
    const held = bad.map((v) => ({
      index: v.index, verdict: v.verdict, picks: (v.blind || []).filter((k) => !(v.keyed || []).includes(k)).map((k) => String(questions[v.index].options[k])),
    }));
    return finish({ changed: false, held, repeatFaults: repeatLeft() });
  }

  // ── 2. ONE targeted rewrite, with the disagreement as the complaint ────────
  // A key that is not true outranks a repeat for the five places (rewriteTargets
  // tiers KEY_* first); a repeat left out ships, recorded.
  const stillBad = new Set(bad.map((v) => v.index));
  let current = questions;
  let softFaults = null;
  const rw = await api.rewriteRejected({
    // More than five flagged keys: the worst five are rewritten, the rest dropped below.
    questions, errors: [...complaints, ...repeatComplaints], digest, language, gradeBand, quizId, lessonSummary, planned: isPlanQuiz(quizSource), knownNames, partial: true,
  });
  if (rw.attempted) {
    record.cost_usd += Number(rw.costUsd) || 0;
    let verrs = null;
    const replacedBad = (rw.replaced || []).filter((i) => stillBad.has(i));
    const replacedRepeat = (rw.replaced || []).filter((i) => repeatAt.has(i));
    if (rw.merged && (replacedBad.length || replacedRepeat.length)) {
      const v = validate(rw.merged, {
        language, subject: digest.subject, digest, nExpected: questions.length, lessonSummary, quizId,
      });
      verrs = v.errors;
      // The same bar every other shipped set meets: no hard fault left.
      if (v.errors.every((e) => isSoft(e))) {
        let again = new Set();
        if (replacedBad.length) {
          try {
            const re = await solve(v.questions, replacedBad);
            record.cost_usd += Number(re.costUsd) || 0;
            // A rewrite is held to both solves, as the item it replaces was.
            const reBare = await withoutLesson(v.questions, re.verdicts, null);
            record.cost_usd += reBare.costUsd;
            again = new Set(reBare.verdicts.filter(flagged).map((x) => x.index));
          } catch (err) {
            record.recheck_error = failOpen('re-solve', err);
          }
        }
        current = v.questions;
        softFaults = v.errors.length ? v.errors : null;
        replacedBad.forEach((i) => {
          if (again.has(i)) return;
          stillBad.delete(i);
          record.fixed += 1;
        });
        replacedRepeat.forEach((i) => {
          repeatAt.delete(i);
          record.same_fact.fixed.push(i);
        });
      }
    }
    attempts.push({
      attempt: 'rewrite', after: 'key_verify', indices: rw.indices, replaced: rw.replaced,
      model: rw.model || null, cost_usd: rw.costUsd || null, latency_ms: rw.latencyMs || null,
      errors: verrs || [rw.error || 'the rewrite returned no usable replacement'],
    });
    logEvent('transcript_quiz.rewrite_attempted', {
      quizId, after: 'key_verify', indices: rw.indices, replaced: rw.replaced, ok: stillBad.size === 0 && repeatAt.size === 0, errors: verrs ? verrs.length : null,
    });
  }
  // A repeat the rewrite did not replace ships, recorded (never dropped).
  record.same_fact.shipped = [...repeatAt.keys()].sort((a, b) => a - b);
  // Only repeats, and the rewrite changed nothing: the quiz ships as it is.
  if (!bad.length && current === questions) {
    return finish({ changed: false, repeatFaults: repeatLeft() });
  }

  // ── 3. drop what still disagrees — or, under the floor, replace it ────────
  const ctx = { language, subject: digest.subject, digest, quizId, lessonSummary };
  let replacedOnce = false;
  let reservesTried = false;
  // At the floor, a question the source check set aside takes a wrong key's place, held to both
  // solves and the validator; null when any slot stays unfilled (bd-ilfwxy.2).
  const fromReserves = async (set, left, replaced = []) => {
    if (reservesTried || !reserves.length) return null;
    reservesTried = true;
    const filled = await fillFromReserves(set, left, reserves, async (qs, index) => {
      try {
        const re = await solve(qs, [index]);
        record.cost_usd += Number(re.costUsd) || 0;
        const reBare = await withoutLesson(qs, re.verdicts, null);
        record.cost_usd += reBare.costUsd;
        if (reBare.verdicts.some(flagged)) return false;
      } catch (err) {
        record.recheck_error = failOpen('re-solve', err);
        return false;
      }
      return validate(qs, { ...ctx, nExpected: qs.length }).errors.every((e) => isSoft(e));
    });
    if (!filled) return null;
    const v = validate(filled.questions, { ...ctx, nExpected: filled.questions.length });
    record.reserved = filled.used.length;
    filled.used.forEach((i) => repeatAt.delete(i));
    return {
      questions: v.questions, dropped: [], softFaults: v.errors.length ? v.errors : null, replaced, reserved: filled.used,
    };
  };
  const setAside = () => (reserves.length
    ? `; none of the ${reserves.length} the source check set aside passed the blind solve`
    : '; the source check set none aside');
  const dropFrom = async (set, indices) => {
    if (!indices.length) return { questions: set, dropped: [], softFaults };
    const errs = indices.map((i) => `q${i}: KEY_DISAGREEMENT — a blind solver still disagrees with the key`);
    const s = salvageWithoutBadFigures(set, errs, ctx);
    if (s && !s.refused) {
      return { questions: s.questions, dropped: s.dropped, softFaults: (s.softFaults && s.softFaults.length) ? s.softFaults : null };
    }
    // quiz_author_gates_v2: under the floor, ONE call writes new questions from the lesson (replaceFromSource).
    if (s && s.floor && GatesV2.enabled() && !replacedOnce) {
      replacedOnce = true;
      const r = await replaceFromSource(api, {
        questions: set, indices, why: 'a blind solver still finds its key wrong after a repair', after: 'key_verify',
        digest, language, gradeBand, quizId, lessonSummary, planned: isPlanQuiz(quizSource), knownNames, sourceText, attempts,
        recheck: async (qs, idx) => {
          try {
            const re = await solve(qs, idx);
            record.cost_usd += Number(re.costUsd) || 0;
            // held to both solves, as the item it replaces was
            const reBare = await withoutLesson(qs, re.verdicts, null);
            record.cost_usd += reBare.costUsd;
            return new Set(reBare.verdicts.filter(flagged).map((x) => x.index));
          } catch (err) {
            record.recheck_error = failOpen('re-solve', err);
            return new Set();
          }
        },
      });
      record.cost_usd += r.costUsd;
      record.replaced = r.replaced.length;
      r.replaced.forEach((i) => repeatAt.delete(i));
      if (!r.left.length) return { questions: r.questions, dropped: [], softFaults: r.softFaults, replaced: r.replaced };
      const s2 = r.replaced.length ? salvageWithoutBadFigures(r.questions, r.left.map((i) => `q${i}: KEY_DISAGREEMENT — a blind solver still disagrees with the key`), ctx) : null;
      if (s2 && !s2.refused) {
        return {
          questions: s2.questions, dropped: s2.dropped, softFaults: (s2.softFaults && s2.softFaults.length) ? s2.softFaults : null, replaced: r.replaced,
        };
      }
      const res = await fromReserves(r.questions, r.left, r.replaced);
      if (res) return res;
      record.refused = `a replacement from the lesson was tried and ${r.left.length} of ${indices.length} still fail the blind solve: ${(s2 && s2.refused) || s.refused}${setAside()}`;
      return null;
    }
    if (s && s.floor) {
      const res = await fromReserves(set, indices);
      if (res) return res;
      record.refused = `${s.refused}${setAside()}`;
      return null;
    }
    record.refused = (s && s.refused) || 'nothing could be dropped';
    return null;
  };
  const allBad = bad.map((v) => v.index);
  const remaining = () => [...stillBad].sort((a, b) => a - b);
  const candidates = [{ gone: remaining(), make: () => dropFrom(current, remaining()) }];
  // Only if the repaired set cannot be DRAWN: the solved set minus every
  // flagged item. (When nothing was repaired it is the same set — not retried.)
  if (current !== questions) candidates.push({ gone: allBad, repairsLost: true, make: () => dropFrom(questions, allBad) });
  for (const { gone, repairsLost, make } of candidates) {
    // eslint-disable-next-line no-await-in-loop
    const cand = await make();
    if (!cand) continue;
    try {
      const drafted = toRows(quizId, cand.questions);
      // eslint-disable-next-line no-await-in-loop
      const { figureUrls, cardUrls } = await renderFor(api, {
        questions: cand.questions, rows: drafted, language, teacherId, quizId,
      });
      if (repairsLost) {
        record.fixed = 0;
        record.same_fact.fixed = [];
        record.same_fact.shipped = [...new Set(record.same_fact.confirmed.map(([, j]) => j))].sort((a, b) => a - b);
      }
      const replaced = cand.replaced || [];
      const reserved = cand.reserved || [];
      record.dropped = cand.dropped.length;
      // keys that were all true stay 'clean'; the repeats have their own record
      record.status = !bad.length ? 'clean'
        : (reserved.length ? 'reserved' : (replaced.length ? 'replaced' : (cand.dropped.length ? 'dropped' : 'fixed')));
      record.disagreements.forEach((d) => {
        if (reserved.includes(d.index)) d.outcome = 'reserved';
        else if (replaced.includes(d.index)) d.outcome = 'replaced';
        else d.outcome = gone.includes(d.index) ? 'dropped' : 'fixed';
      });
      attempts.push({ attempt: 'key_verify_result', status: record.status, dropped: cand.dropped, errors: cand.softFaults || [] });
      return finish({
        changed: true, questions: cand.questions, figureUrls, cardUrls, draftedRows: drafted, softFaults: cand.softFaults,
        repeatFaults: repairsLost ? repeatComplaints : repeatLeft(),
      });
    } catch (figErr) {
      record.render_error = String(figErr.message || figErr).slice(0, 200);
      logToFile('❌ transcript quiz: the blind-solved set could not be drawn', { quizId, error: record.render_error }, 'error');
    }
  }
  record.status = 'failed';
  record.disagreements.forEach((d) => { d.outcome = stillBad.has(d.index) ? 'failed' : 'fixed'; });
  return finish({ failed: true });
}

/**
 * The generate step. A wrapper only so the lesson-plan cache's author lock
 * (lp-quiz-cache single-flight) is given back on EVERY exit — ready, failed,
 * thrown — once the quiz it was held for has gone out or stopped.
 */
async function process(quizId, payload = {}) {
  const flight = { key: null };
  try {
    // quiz_author_gates_v2 is read ONCE per quiz and held for the whole run.
    const gates = await AuthorGates.isQuizAuthorGatesV2();
    return await AuthorGates.runWithAuthorGates(gates, () => processQuiz(quizId, payload, flight));
  } finally {
    if (flight.key) await LpCache.release(flight.key, quizId);
  }
}

/**
 * THE LESSON-PLAN CACHE, looked up once the served lesson has been read and
 * before any model call (lp-quiz-cache). Returns
 *   { hit: {donor, rows, key} }   copy the donor's quiz
 *   { deferred: true }            another teacher is writing this lesson now:
 *                                 the job was re-queued to look again
 *   {}                            author it (holding the lock when one was free)
 */
async function lookUpCache(api, { quiz, quizId, language, payload, flight, quizSource }) {
  const hit = await LpCache.findDonor(quiz, language, { log: logToFile });
  if (hit) return { hit };
  const key = LpCache.cacheKey(quiz, language);
  if (!key) return {};
  const lock = await LpCache.acquire(key, quizId);
  if (lock === 'acquired') {
    flight.key = key;
    return {};
  }
  const waits = Number(payload && payload.cache_waits) || 0;
  if (lock !== 'held' || waits >= LpCache.maxCacheWaits()) return {};
  try {
    const SQSQueueService = require('../queue');
    // Re-queued, not waited for: a quiz-queue slot is one per replica, and the
    // author it would wait on takes minutes.
    await SQSQueueService.queueJob(quizId, 'quiz_generate', { ...(payload || {}), quizId, cache_waits: waits + 1 },
      { delaySeconds: LpCache.cacheWaitDelaySeconds() });
  } catch (err) {
    logToFile('⚠️ lp quiz cache: could not re-queue to wait for the other author — authoring now', { quizId, error: err.message });
    return {};
  }
  logEvent('lp_quiz.cache_wait', { quizId, waits: waits + 1, quiz_source: quizSource });
  return { deferred: true };
}

async function processQuiz(quizId, payload, flight) {
  let api = module.exports;
  const { data: quiz, error } = await supabase.from('quizzes')
    .select('id, teacher_id, coaching_session_id, quiz_source, topic, subject, language, status, meta, grade')
    .eq('id', quizId).maybeSingle();
  if (error || !quiz) {
    logToFile('⚠️ transcript quiz: generate — quiz not found', { quizId, error: error?.message });
    return { skipped: 'quiz_not_found' };
  }
  if (quiz.status === 'sent' || quiz.status === 'report_sent') return { skipped: 'already_sent' };
  if (!['generating', 'ready', 'offered'].includes(quiz.status)) return { skipped: `status_${quiz.status}` };

  // ── WHAT THE QUIZ IS WRITTEN FROM ─────────────────────────────────────────
  // A transcript quiz has a coaching session. An lp_v8 quiz has none — it is
  // written from the lesson PLAN the teacher was served — so its teacher comes
  // from quizzes.teacher_id and its "session" is only the lesson date, which is
  // all the hand-off ever reads from one (PLAN_R8 §3.2/§3.3).
  const quizSource = quiz.quiz_source || TRANSCRIPT;
  // Written from a lesson PLAN (K-5 lp_v8 or Grades 6-12 lp612): no recording,
  // no coaching session — the plan is the source and nobody heard the lesson.
  const isLp = isPlanQuiz(quizSource);
  let session;
  let user;
  if (isLp) {
    const { data: teacher } = await supabase.from('users')
      .select(LP_USER_SELECT).eq('id', quiz.teacher_id).maybeSingle();
    if (!teacher) {
      await updateQuiz(quizId, { status: 'failed', meta: { ...(quiz.meta || {}), step: 'failed', error: 'teacher_missing' } });
      logEvent('transcript_quiz.failed', { quizId, reason: 'teacher_missing', quiz_source: quizSource });
      // No number to tell: the teacher's row is gone.
      Funnel.emit('generation_failed', { quiz_id: quizId, source: quizSource, reason: 'teacher_missing' });
      return { failed: true, reason: 'teacher_missing' };
    }
    user = teacher;
    session = lessonSessionFor(quiz);
  } else {
    const { data: found, error: sessionErr } = await supabase.from('coaching_sessions')
      .select(SESSION_SELECT).eq('id', quiz.coaching_session_id).maybeSingle();
    // A read that ERRORED is not a missing session. On 15 Sep 2026 this select
    // still joined a column V1.4.5 had dropped: PostgREST answered with an error,
    // `data` was null, and 22 quizzes whose sessions all existed were written
    // `session_missing` — no event, and nothing said to a teacher already told
    // "making it now". The error now throws, so the queue redelivers the job, as
    // for every other database error in this step.
    if (sessionErr) {
      logToFile('❌ transcript quiz: coaching session read failed in generate', {
        quizId, code: sessionErr.code || null, error: sessionErr.message,
      }, 'error');
      throw new Error(`transcript quiz: coaching session read failed: ${sessionErr.message}`);
    }
    if (!found) {
      // Really gone. A failure like every other: persisted, an event, and the
      // teacher — who was told the quiz is being made — is told it is not.
      await updateQuiz(quizId, { status: 'failed', meta: { ...(quiz.meta || {}), step: 'failed', error: 'session_missing' } });
      const { data: owner, error: ownerErr } = await supabase.from('users')
        .select('phone_number, preferred_language').eq('id', quiz.teacher_id).maybeSingle();
      // Unreadable teacher: the job's own phone still reaches them, in the floor language.
      if (ownerErr) logToFile('⚠️ transcript quiz: teacher unreadable while failing session_missing', { quizId, error: ownerErr.message });
      const to = payload.phone || (owner && owner.phone_number);
      const lang = teacherLanguageFor({ preferredLanguage: owner && owner.preferred_language });
      if (to) {
        await tellTeacherFailed(to, lang, quizId, 'session_missing', quizSource, { step: 'session' });
      } else {
        logEvent('transcript_quiz.failed', { quizId, reason: 'session_missing', quiz_source: quizSource, step: 'session' });
        Funnel.emit('generation_failed', { quiz_id: quizId, source: quizSource, reason: 'session_missing', step: 'session' });
      }
      return { failed: true, reason: 'session_missing' };
    }
    session = found;
    user = session.users || {};
  }
  // A class's evening round (web-quiz-evening-round) sends nothing: no phone, no cap, its own hand-off below.
  const isRound = require('./web-quiz-evening-round').isEveningRound(quiz);
  const phone = isRound ? require('./web-quiz-evening-round').NO_SEND : (payload.phone || user.phone_number);
  const teacherLang = teacherLanguageFor({ preferredLanguage: user.preferred_language });
  const teacherName = user.name || null;
  let meta = { ...(quiz.meta || {}) };
  // Where the quiz was born — rides on every funnel stage this step writes.
  const funnel = { quiz_id: quizId, teacher_id: quiz.teacher_id, source: quizSource, channel: Funnel.channelOf(meta.source) };
  // A quiz resuming at the hand-off has already been generated; only real work
  // counts as a start. A redelivered job starts again — count distinct quiz_id.
  if (!(quiz.status === 'ready' && meta.step === 'ready')) Funnel.emit('generation_started', funnel);

  // THE SWITCH FOR EVERY NEW BUILD (app_settings quiz_new_builds, config/quiz-build-switch): off, no quiz is
  // written from any source. Before the daily cap, the lesson-plan cache and every model call, and the try this
  // build used is given back. A written quiz resuming at its hand-off is not stopped.
  if (!(quiz.status === 'ready' && meta.step === 'ready') && await BuildSwitch.newBuildsOff()) {
    const page = phone === require('./page-no-send').PAGE_NO_SEND;
    const failedMeta = { ...BuildSwitch.giveBackTry(meta, { round: isRound, page }), step: 'failed', error: BuildSwitch.BUILDS_OFF };
    await updateQuiz(quizId, { status: 'failed', meta: failedMeta });
    BuildSwitch.logStopped('generate', quizSource, isRound);
    await tellTeacherFailed(phone, teacherLang, quizId, BuildSwitch.BUILDS_OFF, quizSource, { step: 'switch' }, failedMeta);
    return { failed: true, reason: BuildSwitch.BUILDS_OFF };
  }

  // THE KILL SWITCH (QUIZ_LP612_SOURCE): off, no 6-12 quiz is WRITTEN. One queued
  // before it was switched off fails honestly ("couldn't start it"); one already
  // written (`ready`/`ready`, resuming at the hand-off) is not stopped.
  if (quizSource === LP612 && !lp612SourceOn() && !(quiz.status === 'ready' && meta.step === 'ready')) {
    const failedMeta = { ...meta, step: 'failed', error: 'source_off' };
    await updateQuiz(quizId, { status: 'failed', meta: failedMeta });
    await tellTeacherFailed(phone, teacherLang, quizId, 'source_off', quizSource, {}, failedMeta);
    return { failed: true, reason: 'source_off' };
  }

  // THE RUNAWAY GUARD (quiz-daily-cap): at most QUIZ_DAILY_CAP quizzes made per
  // teacher per day, both streams, counted here where every path meets and before
  // any model call. A quiz resuming at the hand-off was already counted.
  if (!isRound && !(quiz.status === 'ready' && meta.step === 'ready')) {
    const capped = await DailyCap.claim(quiz.teacher_id, quizId);
    if (!capped.allowed) {
      const failedMeta = { ...meta, step: 'failed', error: 'daily_cap' };
      await updateQuiz(quizId, { status: 'failed', meta: failedMeta });
      await tellTeacherFailed(phone, teacherLang, quizId, 'daily_cap', quizSource, { step: 'cap', count: capped.count, limit: capped.limit }, failedMeta);
      return { failed: true, reason: 'daily_cap' };
    }
  }

  // The slide script is needed wherever the author still has to run; a quiz
  // resuming at the hand-off (`ready`/`ready`) has its questions and does not.
  let slideScript = null;
  if (isLp && !(quiz.status === 'ready' && meta.step === 'ready')) {
    slideScript = await resolveLessonSource(quiz);
    if (!slideScript) {
      const missing = sourceMissing(quiz);
      logEvent('lp_quiz.source_missing', { quizId, ...missing });
      await updateQuiz(quizId, {
        status: 'failed', meta: { ...meta, step: 'failed', error: 'source_missing', source_reason: missing.reason },
      });
      await tellTeacherFailed(phone, teacherLang, quizId, 'source_missing', quizSource);
      return { failed: true, reason: 'source_missing' };
    }
  }

  // ── THE LESSON-PLAN CACHE ────────────────────────────────────────────────
  // The same lesson version was already made into a quiz that shipped with every
  // check passed: reuse its questions (lp-quiz-cache). Nothing teacher-specific
  // comes with them — the share code, the PDF and the student message are made
  // below by the hand-off, for THIS teacher. "Make it again" (meta.remakes)
  // always authors. QUIZ_LP_CACHE=off authors every time.
  let cachedRows = null;
  // A remake after today's limit (daily_cap) wrote nothing to be unhappy with,
  // so it may still be served from the cache.
  const freshAuthor = Number(meta.remakes) > 0 && meta.previous_error !== 'daily_cap';
  if (isLp && slideScript && LpCache.enabled() && !freshAuthor) {
    const cacheLanguage = quiz.language || quizLanguageFor(quiz.subject, slideScript.meta && slideScript.meta.language);
    const looked = await lookUpCache(api, {
      quiz, quizId, language: cacheLanguage, payload, flight, quizSource,
    });
    if (looked.deferred) return { deferred: 'cache_wait' };
    let rows = null;
    if (looked.hit) {
      try {
        rows = await LpCache.rehostMedia(LpCache.rowsFor(quizId, looked.hit.rows), { teacherId: quiz.teacher_id, quizId });
      } catch (err) {
        // A picture that cannot be copied is no reason to ship a question without
        // it, nor to fail: the quiz is authored as it would have been.
        logToFile('⚠️ lp quiz cache: the donor pictures could not be copied — authoring instead', {
          quizId, donorId: looked.hit.donor.id, error: err.message,
        });
      }
    }
    if (rows) {
      const { donor, key } = looked.hit;
      await supabase.from('quiz_questions').delete().eq('quiz_id', quizId);
      const { error: insErr } = await supabase.from('quiz_questions').insert(rows);
      if (insErr) throw new Error(`quiz_questions insert failed: ${insErr.message}`);
      meta = {
        ...meta, ...LpCache.contentMetaFrom(donor, key), step: 'ready', question_count: rows.length, ready_at: new Date().toISOString(),
      };
      // bd-v0toag.9 — this quiz's own SLO codes (off unless quiz_slo_retest_enabled).
      meta = await SloStamp.stamp(meta, { slideScript, quizId, quizSource });
      quiz.topic = donor.topic || quiz.topic;
      quiz.subject = donor.subject || quiz.subject;
      quiz.grade = donor.grade || quiz.grade;
      quiz.language = cacheLanguage;
      quiz.status = 'ready';
      await updateQuiz(quizId, {
        status: 'ready', topic: quiz.topic || 'Lesson', subject: quiz.subject, grade: quiz.grade || null, language: cacheLanguage, meta,
      });
      cachedRows = rows;
      logEvent('transcript_quiz.ready', {
        quizId, questions: rows.length, language: cacheLanguage, attempts: 0, costUsd: 0, quiz_source: quizSource, cached: true, donor_quiz_id: donor.id,
      });
      Funnel.emit('generated', { ...funnel, n: rows.length, cached: true, donor_quiz_id: donor.id });
    }
  }

  // A quiz born of a RECORDING is written from its transcript, and the offer
  // and /quiz (list and Flow) never reach here with one shorter than
  // MIN_TRANSCRIPT_CHARS. The contract is asserted here as well, BEFORE any
  // model call (root rule 24c), so a transcript that cannot carry a quiz is
  // named for what it is — source_unusable, the one failure where "the
  // transcript didn't carry enough" is true — and never spends a digest and
  // three authoring attempts to be reported as the model's failure.
  if (!isLp && !(quiz.status === 'ready' && meta.step === 'ready')) {
    const chars = String(session.transcript_text || '').length;
    if (chars < MIN_TRANSCRIPT_CHARS) {
      await updateQuiz(quizId, {
        status: 'failed',
        meta: { ...meta, step: 'failed', error: 'source_unusable', error_detail: `transcript: ${chars} chars, below ${MIN_TRANSCRIPT_CHARS}` },
      });
      await tellTeacherFailed(phone, teacherLang, quizId, 'source_unusable', quizSource, { step: 'source', transcriptChars: chars });
      return { failed: true, reason: 'source_unusable' };
    }
  }

  // app_settings quiz_author_gates_v2, read ONCE per quiz (fail-closed) — here,
  // before the digest, so a lesson plan's named characters keep their pronouns
  // in the digest's examples too (lp-quiz-digest carry). Off, nothing changes.
  const authorGates = await api.authorGatesOn();

  // ── digest (already there when the offer path claimed the row; /quiz path lands here without one)
  if (!meta.digest) {
    // The lp_v8 quiz's language is settled from the catalog subject BEFORE
    // the digest (the digest writes its SLO statements for it), with the
    // slide script's own language as the tie-break a transcript would give.
    const lpLanguage = isLp
      ? (quiz.language || quizLanguageFor(quiz.subject, slideScript && slideScript.meta && slideScript.meta.language))
      : null;
    // ONLY the digest call is caught here. What it throws is either the plan
    // having no lesson in it (source_unusable) or the model/provider giving
    // nothing usable (model_failed) — and the teacher is told which. A database
    // error writing the result below is neither: it throws, so the queue
    // redelivers the job, exactly as a slide-script store error does.
    let r;
    try {
      // The served lesson's id names the quiz from the catalog: the Urdu label
      // (topic_as_taught → quizzes.topic, the forward message, the PDF) is the
      // name on the lesson's own PDF, never the model's reading of the script.
      const served = ((quiz.meta && quiz.meta.lessons) || [])[0] || {};
      r = isLp
        ? await LpDigest.run({
          slideScript, language: lpLanguage, grade: quiz.grade, subject: quiz.subject,
          lessonId: served.lesson_id || null,
          // A 6-12 lesson is named by its own heading (the K-5 catalog cannot know it).
          lessonName: quizSource === LP612 ? (served.title || quiz.topic || null) : null,
          quizSource,
          ...(authorGates ? { authorGates: true } : {}),
        })
        : await Digest.run({ session, user });
    } catch (err) {
      const reason = digestFailureReason(err);
      logToFile('❌ transcript quiz: digest failed in generate', { quizId, reason, code: err.code || null, error: err.message, ...digestFailureDetail(err) }, 'error');
      await updateQuiz(quizId, {
        status: 'failed',
        meta: { ...meta, step: 'failed', error: reason, error_detail: `digest: ${err.message}` },
      });
      await tellTeacherFailed(phone, teacherLang, quizId, reason, quizSource, { step: 'digest' });
      return { failed: true, reason };
    }
    meta = { ...meta, digest: r.digest, grade: r.grade, grade_source: r.gradeSource, lp_hint: r.lpHint,
      ...(r.flnLesson ? { fln_lesson: r.flnLesson } : {}),
      digest_model: r.model, cost_usd: (meta.cost_usd || 0) + (r.costUsd || 0) };
    // The teacher's own choice, stored on the row when the language ask was
    // answered, outranks the subject rule. The rule is what a legacy row (or
    // a skipped ask) falls back to.
    const language = lpLanguage || recordingQuizLanguage(quiz.language, r.digest.subject, session.transcript_language);
    quiz.language = language;
    quiz.subject = r.digest.subject;
    quiz.topic = topicFor(r.digest, language) || quiz.topic;
    quiz.grade = r.grade || quiz.grade;
    await updateQuiz(quizId, { topic: quiz.topic || 'Lesson', subject: quiz.subject, language, grade: r.grade || null, meta: { ...meta, step: 'author' } });
  }
  // `let`: the summary truth check replaces its SLO statements (a new object,
  // never an edit of the row that was read).
  let digest = meta.digest;
  // bd-v0toag.9 — the curriculum SLO code per digest SLO, from the slide script; rides the
  // ready write below. Off unless app_settings quiz_slo_retest_enabled.
  if (quiz.status !== 'ready' || meta.step !== 'ready') {
    meta = await SloStamp.stamp(meta, { slideScript, quizId, quizSource });
  }
  const language = isLp
    ? (quiz.language || quizLanguageFor(digest.subject, session.transcript_language))
    : recordingQuizLanguage(quiz.language, digest.subject, session.transcript_language);
  // A retry holding its digest (the home page's English on an Islamiyat lesson):
  // the row and everything after it follow the subject rule too.
  if (quiz.language && language !== quiz.language) {
    quiz.language = language;
    quiz.topic = topicFor(digest, language) || quiz.topic;
    await updateQuiz(quizId, { language, topic: quiz.topic || 'Lesson' });
  }
  // A complaint logged by the authoring loop can quote a person's name (a
  // URDU_NAME_LATIN line, a rejected teacher note): each is logged hashed (D4).
  const redactLog = logRedactor(digest, nameLexicon(digest).lessonWords);

  // ── author + validate + store
  let questions = null;
  let figureUrls = {};
  let cardUrls = {};
  let draftedRows = null;
  if (quiz.status !== 'ready' || meta.step !== 'ready') {
    let previousErrors = null;
    let lastRejected = null;
    let lastErrors = null;
    let lastRewriteErrors = null;   // the complaint list the loop already rewrote
    let rewritten = null;           // the best failed-rewrite candidate for the salvage
    let lastLessonSummary = null;
    let lastExtras = {};
    let readyLessonSummary = null;
    // The Urdu spelling of each person's name the repair has given for this
    // quiz ({ "Hira": "حرا" }). Every later rewrite writes the name that way
    // too: replayed, the blind solve's rewrite put "Hira" back into a teacher
    // note of a quiz that had already learned «حرا».
    const nameSpellings = {};
    const attempts = [];
    const attemptsAllowed = maxAttempts();
    // How many author attempts came back with ANY questions to judge. Zero means
    // the model never gave a usable reply (empty, cut off or unparseable after
    // completeJson's retry, or a refused call) — that is model_failed, not
    // "the questions didn't come out clear enough".
    let authorReplies = 0;
    // WHAT THE LESSON DREW — an lp_v8 lesson's own manipulatives (the slide
    // script's counters, bundles and tiles), so a picture draws what the class saw.
    // quiz_author_gates_v2 (read above, before the digest). On, the author and
    // every targeted rewrite return each question's source_quote, and
    // runSourceFidelity holds the set to its source below. Off, nothing changes.
    // The same one read drives the code gates in validate(), the blind solve and the web items.
    GatesV2.setEnabled(authorGates);
    if (authorGates) {
      const base = module.exports;
      // A leak rewrite is shown the lesson: the ANSWER_LEAK complaint names two questions
      // and no lesson text, so its replacement quoted a summary that source fidelity then
      // dropped (withLessonMoments). Every rewrite call goes through here.
      const leakSource = isLp ? (slideScript ? LpDigest.lessonExcerpts(slideScript, { authorGates: true }) : '') : ((session && session.transcript_text) || '');
      api = {
        ...base,
        rewriteRejected: (args) => base.rewriteRejected({
          ...args, errors: withLessonMoments(args.errors, args.questions, leakSource), authorGates: true,
        }),
      };
    }
    // quiz_author_gates_v2 adds a 6-12 lesson's own diagram specs (lessonDrewFor).
    const lessonDrew = !isLp ? ''
      : authorGates ? LpDigest.lessonDrewFor(slideScript, { authorGates: true })
        : LpDigest.lessonDrewBlock(slideScript);
    for (let attempt = 1; attempt <= attemptsAllowed; attempt += 1) {
      let out;
      try {
        out = await Author.author({
          digest, transcript: isLp ? null : session.transcript_text, language, n: N_QUESTIONS,
          gradeBand: digest.grade_band || meta.grade, previousErrors, quizId,
          // An lp_v8 quiz has no transcript: the author reads the planned
          // lesson — the same picker the digest used, so the exit MCQ and the
          // plan's gendered prose are absent here too.
          ...(isLp ? { lessonPlan: LpDigest.lessonExcerpts(slideScript, { authorGates }), lessonDrew } : {}),
          ...(authorGates ? { authorGates: true } : {}),
          // bd-v0toag.10 — a day-3 retest (quiz-retest-sweep) names the questions not to reuse.
          ...(Array.isArray(meta.retest_avoid) && meta.retest_avoid.length ? { avoidQuestions: meta.retest_avoid } : {}),
        });
      } catch (err) {
        attempts.push({ attempt, error: err.message });
        previousErrors = [`the previous reply was not valid JSON (${err.code || err.message})`];
        continue;
      }
      authorReplies += 1;
      lastLessonSummary = out.lessonSummary;
      lastExtras = out.extras || lastExtras;
      let v = validate(out.questions, {
        language, subject: digest.subject, digest, nExpected: N_QUESTIONS, lessonSummary: out.lessonSummary, quizId,
      });
      attempts.push({ attempt, model: out.model, cost_usd: out.costUsd, latency_ms: out.latencyMs, errors: v.errors });
      meta.cost_usd = (meta.cost_usd || 0) + (out.costUsd || 0);
      // ── TEACHER FIELDS ARE REPAIRED IN PLACE, NEVER RE-ROLLED ─────────────
      // "selected_because" and the distractor meanings are printed on the
      // teacher's Urdu page and never reach a child; a fault in them is not a
      // fault in the question. One small call rewrites exactly those fields
      // (any count), and the attempt continues with whatever complaints remain.
      // eslint-disable-next-line no-await-in-loop
      const tfAuthor = await repairTeacherFields({ questions: out.questions, v, lessonSummary: out.lessonSummary, after: attempt });
      if (tfAuthor) {
        out.questions = tfAuthor.questions;
        v = tfAuthor.v;
      }
      // The same question asked twice is counted on every attempt it appears
      // in, whatever else is wrong with the attempt: the author prompt is what
      // should stop it, and this is its rate (stage "author"; what finally
      // ships is counted again, below, as stage "shipped").
      const repeated = v.ok ? [] : v.errors.filter((e) => DUPLICATE_FAULT.test(String(e)));
      if (repeated.length) {
        logEvent('transcript_quiz.duplicate_question', {
          quizId, stage: 'author', after: attempt, questions: repeated.length, indices: repeated.map((e) => Number(/^q(\d+)/.exec(e)[1])),
        });
      }
      // ── IN-PLACE FAULTS: REPAIRED IN PLACE, THEN SHIPPED ─────────────────
      // When the only complaints left are verbs that speak to the child with a
      // gender, two English terms side by side, or a question the quiz already
      // asked, one targeted rewrite is asked to change exactly those words (or,
      // for the repeat, that one question). Whatever it leaves, the quiz is
      // not re-rolled for it: a clean repair ships from runRewrite, and
      // otherwise THIS attempt ships as it stands, through the same picture and
      // render checks as a clean attempt, with the faults recorded. Tried on
      // every attempt, the last included.
      let addressFaults = null;
      if (!v.ok && inPlaceOnly(v.errors)) {
        const indicesOf = (errs) => errs.map((e) => Number(/^q(\d+)/.exec(e)[1]));
        const address = v.errors.filter((e) => ADDRESS_FAULT.test(e));
        const adjacent = v.errors.filter((e) => ADJACENT_FAULT.test(e));
        if (address.length) {
          logEvent('transcript_quiz.child_address', { quizId, after: attempt, questions: address.length, indices: indicesOf(address) });
        }
        if (adjacent.length) {
          logEvent('transcript_quiz.adjacent_terms', { quizId, after: attempt, questions: adjacent.length, indices: indicesOf(adjacent) });
        }
        const latin = v.errors.filter((e) => NAME_FAULT.test(e));
        if (latin.length) {
          logEvent('transcript_quiz.latin_name_found', {
            quizId, after: attempt, questions: [...new Set(indicesOf(latin))].length, indices: [...new Set(indicesOf(latin))],
            // how many names, never the names (data standard D4: no names in logs)
            names: new Set(latin.map((e) => /"([^"]+)"/.exec(e)[1])).size,
          });
        }
        // The picture is asked for on the first attempt of a drawable lesson
        // whatever the text faults are: that retry is the picture path, and a
        // text repair that shipped this attempt used to skip it (the quiz went
        // out with no picture). The attempt is re-authored for its picture, so
        // repairing its words first would be thrown away: they are repaired on
        // the attempt that comes back.
        const needsPicture = Boolean(figureRequiredError({
          questions: v.questions, subject: digest.subject, attempt, maxAttempts: attemptsAllowed,
          gradeBand: digest.grade_band || meta.grade,
        }));
        if (!needsPicture) {
          // eslint-disable-next-line no-await-in-loop
          const fixed = await runRewrite({ rejected: out.questions, errors: v.errors, summary: out.lessonSummary, when: attempt, partial: 'in_place' });
          if (fixed.ok) break;
        }
        addressFaults = v.errors;
        v = { ...v, ok: true };
      }
      if (v.ok) {
        const needFig = figureRequiredError({
          questions: v.questions, subject: digest.subject, attempt, maxAttempts: attemptsAllowed,
          gradeBand: digest.grade_band || meta.grade,
        });
        if (needFig) {
          attempts[attempts.length - 1].errors = [needFig, ...(addressFaults || [])];
          logToFile('⚠️ transcript quiz: drawable lesson came back without a picture', { quizId, attempt });
          previousErrors = [needFig, ...(addressFaults || [])];
          lastRejected = out.questions;
          lastErrors = [needFig];
          continue;
        }
        // The pictures are made BEFORE any row is stored: a figure that cannot
        // be drawn, screenshotted or uploaded fails this attempt exactly as a
        // validator complaint does, and the model is told which question and why.
        try {
          const drafted = toRows(quizId, v.questions);
          [figureUrls, cardUrls] = await Promise.all([
            api.renderFigures({ questions: v.questions, language, teacherId: quiz.teacher_id, quizId }),
            api.renderCards({ rows: drafted, questions: v.questions, language, teacherId: quiz.teacher_id, quizId }),
          ]);
          draftedRows = drafted;
        } catch (figErr) {
          attempts[attempts.length - 1].errors = [figErr.message];
          logToFile('⚠️ transcript quiz: attempt failed on a figure', { quizId, attempt, error: figErr.message });
          previousErrors = [figErr.message];
          continue;
        }
        questions = v.questions;
        readyLessonSummary = out.lessonSummary;
        if (addressFaults) {
          meta.soft_faults = addressFaults;
          attempts.push({ attempt: 'soft_ship', after: attempt, errors: addressFaults });
          logEvent('transcript_quiz.shipped_with_soft_faults', { quizId, faults: addressFaults.length, kinds: faultKinds(addressFaults) });
        }
        break;
      }
      // the complaints can quote a person's name: logged with it hashed (D4)
      logToFile('⚠️ transcript quiz: validator rejected attempt', { quizId, attempt, errors: redactLog(v.errors.slice(0, 8)) });
      previousErrors = v.errors;
      lastRejected = out.questions;
      lastErrors = v.errors;
      // ── REPAIR BEFORE RE-ROLL ───────────────────────────────────────────
      // When every complaint of THIS attempt belongs to one question (a long
      // option, a missing "why", one pedagogy or figure fault), one small
      // rewrite is cheaper and surer than a second full author call — and a
      // second full call can come back with a complaint nothing can repair
      // (seen live 2026-09-06: attempt 1 = one long option, attempt 2 = a
      // level-mix fault on the whole set; the quiz died although attempt 1
      // was one shortened option away from shipping). The rewrite is tried
      // on every attempt but the last; the last one is handled below.
      if (attempt < attemptsAllowed) {
        // eslint-disable-next-line no-await-in-loop
        const early = await runRewrite({ rejected: out.questions, errors: v.errors, summary: out.lessonSummary, when: attempt, partial: 'in_place' });
        if (early.ok) break;
        if (early.tried) {
          lastRewriteErrors = lastErrors;
          previousErrors = early.errors && early.errors.length ? early.errors : v.errors;
        }
      }
    }
    // ── A TARGETED REWRITE BEFORE THE SALVAGE ───────────────────────────────
    // The last full attempt failed. When every remaining complaint belongs to
    // one question and at most three questions are involved, a full re-roll is
    // the wrong move — it has already been tried once and the model wrote the
    // same rejected question again (two live quizzes shipped 7 and 6 of 8 on
    // the same afternoon that way). ONE small call rewrites exactly those
    // questions; the merged set goes through the whole validator again.
    // (Skipped when the loop already rewrote exactly these complaints.)
    if (!questions && lastRejected && lastErrors && lastRewriteErrors !== lastErrors) {
      // The last chance: the worst five even when more need re-asking, then the salvage.
      await runRewrite({ rejected: lastRejected, errors: lastErrors, summary: lastLessonSummary, when: 'last', partial: true });
    }
    // ── the teacher-fields repair, shared by the author loop and every rewrite ─
    // Runs on a set whose complaints include URDU_TEACHER_FIELDS, AFTER whatever
    // wrote that set: the author (after = the attempt number) or a targeted
    // rewrite (after = 'rewrite', rewrite_after = that rewrite's own `after`).
    // It used to run after the author only, so a rewrite that wrote its
    // replacements' notes in English — which the recorded rewrites did, five of
    // five — left the set failing on the teacher's page alone and the attempt
    // was thrown away. Returns the repaired set and its validation, or null
    // when there was nothing to repair or the call gave nothing usable.
    async function repairTeacherFields({
      questions: qs, v: before, lessonSummary, after, rewriteAfter,
    }) {
      const Rw = require('./transcript-quiz-rewrite');
      if (!before || before.ok || !Rw.teacherFieldTargets(before.errors).length) return null;
      const tf = await api.rewriteTeacherFields({ questions: qs, errors: before.errors, digest, language, quizId });
      if (!tf.attempted) return null;
      meta.cost_usd = (meta.cost_usd || 0) + (tf.costUsd || 0);
      const v = tf.merged
        ? validate(tf.merged, {
          language, subject: digest.subject, digest, nExpected: N_QUESTIONS, lessonSummary, quizId,
        })
        : before;
      attempts.push({
        attempt: 'teacher_fields', after, ...(rewriteAfter !== undefined ? { rewrite_after: rewriteAfter } : {}),
        indices: tf.indices, replaced: tf.replaced, model: tf.model || null, cost_usd: tf.costUsd || null, latency_ms: tf.latencyMs || null,
        errors: tf.merged ? v.errors : [tf.error || 'the repair returned nothing usable'],
      });
      logEvent('transcript_quiz.teacher_fields_repaired', {
        quizId, after, ...(rewriteAfter !== undefined ? { rewrite_after: rewriteAfter } : {}),
        indices: tf.indices, ok: Boolean(tf.merged) && !Rw.teacherFieldTargets(v.errors).length, remaining: v.errors.length,
      });
      return tf.merged ? { questions: tf.merged, v } : null;
    }

    // ── the rewrite, shared by the loop and the post-loop fallback ───────────
    async function runRewrite({
      rejected, errors, summary, when, partial = false,
    }) {
      // ONE call repairs at most five questions. When more were faulted, the
      // worst five go first (rewriteTargets), the merged set is validated
      // again, and whatever it still names gets ONE second batch — never a
      // third (REPAIR_BATCHES). The second batch runs only when the first left
      // questions out and produced a set to build on.
      let rw = null;
      let v = null;
      let merged = null;              // the rewritten set, after its teacher notes are repaired
      let rwSummary = summary;
      let base = rejected;
      let baseErrors = errors;
      let prefer = [];
      for (let batch = 1; batch <= REPAIR_BATCHES; batch += 1) {
        // eslint-disable-next-line no-await-in-loop
        const next = await api.rewriteRejected({
          questions: base, errors: baseErrors, digest, language,
          gradeBand: digest.grade_band || meta.grade, quizId, lessonSummary: rwSummary,
          // A rejected lp_v8 summary is rewritten in the plan's voice, never "you taught".
          planned: isLp,
          knownNames: nameSpellings,
          partial,
          prefer,
        });
        if (!next.attempted) {
          if (batch === 1) return { tried: false, ok: false, errors: null };
          break;
        }
        rw = next;
        Object.assign(nameSpellings, rw.names || {});
        meta.cost_usd = (meta.cost_usd || 0) + (rw.costUsd || 0);
        // PLAN_R6 D5 — the rewrite may also return a repaired `lesson_summary`
        // (a gendered reference to the teacher is the one quiz-level complaint
        // it is asked to fix). It is the summary the merged set is VALIDATED
        // with and the one that is stored, so the two cannot disagree.
        rwSummary = rw.lessonSummary || rwSummary;
        merged = rw.merged;
        v = merged
          ? validate(merged, {
            language, subject: digest.subject, digest, nExpected: N_QUESTIONS, lessonSummary: rwSummary, quizId,
          })
          : null;
        attempts.push({
          attempt: 'rewrite',
          after: when,
          batch,
          indices: rw.indices,
          deferred: rw.deferred && rw.deferred.length ? rw.deferred : undefined,
          replaced: rw.replaced,
          model: rw.model || null,
          cost_usd: rw.costUsd || null,
          latency_ms: rw.latencyMs || null,
          errors: v ? v.errors : [rw.error || 'the rewrite returned no usable replacement'],
        });
        // The teacher-fields repair runs LAST — after the rewrite, on what the
        // rewrite wrote — so a replacement's English note never decides the set.
        // eslint-disable-next-line no-await-in-loop
        const tf = merged ? await repairTeacherFields({
          questions: merged, v, lessonSummary: rwSummary, after: 'rewrite', rewriteAfter: when,
        }) : null;
        if (tf) {
          merged = tf.questions;
          v = tf.v;
        }
        const more = batch < REPAIR_BATCHES && v && !v.ok && merged && Array.isArray(rw.deferred) && rw.deferred.length > 0;
        if (!more) break;
        logEvent('transcript_quiz.rewrite_second_batch', {
          quizId, after: when, first: rw.indices, deferred: rw.deferred, remaining: v.errors.length,
        });
        base = merged;
        baseErrors = v.errors;
        prefer = rw.deferred;
      }
      {
        // A repaired set whose only remaining complaints are in-place faults
        // (a verb that speaks to the child with a gender, two English terms
        // side by side) or teacher notes its own repair could not put in Urdu
        // is shipped, the faults recorded: the repair was the one attempt at
        // them, and the rest of the set is sound.
        let ok = Boolean(v && (v.ok || repairedOnly(v.errors)));
        if (ok) {
          try {
            const drafted = toRows(quizId, v.questions);
            ({ figureUrls, cardUrls } = await renderFor(api, {
              questions: v.questions, rows: drafted, language, teacherId: quiz.teacher_id, quizId,
            }));
            draftedRows = drafted;
            questions = v.questions;
            readyLessonSummary = rwSummary;
            if (!v.ok) {
              meta.soft_faults = v.errors;
              logEvent('transcript_quiz.shipped_with_soft_faults', { quizId, faults: v.errors.length, kinds: faultKinds(v.errors) });
            }
          } catch (figErr) {
            logToFile('⚠️ transcript quiz: the rewritten set could not be drawn', { quizId, error: figErr.message });
            ok = false;
          }
        }
        // A rewrite that did not fully pass is still the better SALVAGE
        // candidate: it may have repaired one of two rejections, and the
        // salvage then drops one question instead of two.
        if (!ok && merged && v) rewritten = { questions: merged, errors: v.errors, lessonSummary: rwSummary };
        logEvent('transcript_quiz.rewrite_attempted', {
          quizId, after: when, indices: rw.indices, replaced: rw.replaced, ok, errors: v ? v.errors.length : null,
        });
        return { tried: true, ok, errors: v ? v.errors : null };
      }
    }

    // The last attempt failed. If every remaining complaint is about a PICTURE
    // or a pedagogy rule on a few questions, the quiz is good without those
    // questions: drop them and re-validate, rather than telling the teacher
    // nothing could be made over one drawing (corpus round 3 rejected 9 of 13
    // first-attempt figures). The rewritten set is tried FIRST — dropping a
    // question it already repaired would throw the repair away.
    if (!questions && lastRejected && lastErrors) {
      const base = { language, subject: digest.subject, digest, quizId };
      const candidates = [rewritten, { questions: lastRejected, errors: lastErrors }].filter(Boolean);
      for (const cand of candidates) {
        // The rewritten candidate carries its own (repaired) summary; the raw
        // last attempt carries the one it was authored with.
        const ctx = { ...base, lessonSummary: cand.lessonSummary || lastLessonSummary };
        const salvaged = salvageWithoutBadFigures(cand.questions, cand.errors, ctx);
        // A refusal now says WHY. Every salvage decision today had to be
        // reconstructed by inference from the attempt record, which is a day
        // of guessing this one event would have removed.
        if (!salvaged || salvaged.refused) {
          if (salvaged && salvaged.refused) {
            logEvent('transcript_quiz.salvage_refused', {
              quizId, why: salvaged.refused,
              dropped: salvaged.dropped || null,
              errors: redactLog((salvaged.errors || []).slice(0, 6).map(String)).map((e) => e.slice(0, 120)),
            });
          }
          continue;
        }
        try {
          const drafted = toRows(quizId, salvaged.questions);
          // eslint-disable-next-line no-await-in-loop
          ({ figureUrls, cardUrls } = await renderFor(api, {
            questions: salvaged.questions, rows: drafted, language, teacherId: quiz.teacher_id, quizId,
          }));
          draftedRows = drafted;
          questions = salvaged.questions;
          readyLessonSummary = ctx.lessonSummary;
          if (salvaged.softFaults && salvaged.softFaults.length) meta.soft_faults = salvaged.softFaults;
          attempts.push({ attempt: 'salvage', dropped: salvaged.dropped, errors: salvaged.softFaults || [] });
          logEvent('transcript_quiz.figure_salvage', {
            quizId, dropped: salvaged.dropped, kept: questions.length,
            softFaults: (salvaged.softFaults || []).length,
          });
          break;
        } catch (figErr) {
          logToFile('⚠️ transcript quiz: salvage could not render the remaining figures', { quizId, error: figErr.message });
        }
      }
    }
    // ── SOFT FAULTS NEVER COST A TEACHER THE QUIZ ────────────────────────────
    // Every attempt and every repair has run. If what remains is ONLY the two
    // level-mix rules (too many above the taught level / too few at
    // understand-or-above) or the picture share — properties of the SET, with
    // every question individually well formed and answerable — the quiz ships
    // and the faults are recorded, rather than the teacher who said yes being
    // told nothing could be made (production, 2026-09-07: a science lesson
    // died on its third attempt with "only 3 of 8 at understand or apply").
    if (!questions && lastRejected && lastErrors) {
      const cand = rewritten || { questions: lastRejected, errors: lastErrors, lessonSummary: lastLessonSummary };
      if (cand.errors.length && cand.errors.every((e) => isSoft(e))) {
        const v = validate(cand.questions, {
          language, subject: digest.subject, digest, nExpected: N_QUESTIONS, lessonSummary: cand.lessonSummary || lastLessonSummary, quizId,
        });
        if (v.errors.every((e) => isSoft(e))) {
          try {
            const drafted = toRows(quizId, v.questions);
            ({ figureUrls, cardUrls } = await renderFor(api, {
              questions: v.questions, rows: drafted, language, teacherId: quiz.teacher_id, quizId,
            }));
            draftedRows = drafted;
            questions = v.questions;
            readyLessonSummary = cand.lessonSummary || lastLessonSummary;
            meta.soft_faults = v.errors;
            attempts.push({ attempt: 'soft_ship', errors: v.errors });
            logEvent('transcript_quiz.shipped_with_soft_faults', { quizId, faults: v.errors.length, kinds: v.errors.map((e) => String(e).replace(/^q\d+: /, '').split(/\s|—/)[0]) });
          } catch (figErr) {
            logToFile('⚠️ transcript quiz: the soft-fault set could not be drawn', { quizId, error: figErr.message });
          }
        }
      }
    }
    meta.author_attempts = attempts;
    if (!questions) {
      // The reason is persisted on the row (it was not, for validator_failed),
      // so /quiz repeats the same sentence later instead of inferring one.
      const reason = authorReplies === 0 ? 'model_failed' : 'validator_failed';
      await updateQuiz(quizId, { status: 'failed', meta: { ...meta, step: 'failed', error: reason } });
      await tellTeacherFailed(phone, teacherLang, quizId, reason, quizSource, { step: 'author' });
      return { failed: true, reason, attempts };
    }
    // What the loop settled: its questions have been validated and offered a
    // repair. A question whose text is not in here was written later (the
    // picture step, a key rewrite) and gets the last repair below.
    const settled = new Set(questions.map(textSignature));
    // ── PICTURE DENSITY (grade 1-5 maths) ────────────────────────────────────
    // Before the key checks, so a stem rewritten for its picture is checked too.
    const dens = await runFigureDensity(api, {
      questions, digest, language, quizId, teacherId: quiz.teacher_id, lessonSummary: readyLessonSummary,
      gradeBand: digest.grade_band || meta.grade, lessonDrew, attempts,
    });
    if (dens.record) {
      meta.figure_density = dens.record;
      meta.cost_usd = (meta.cost_usd || 0) + (dens.record.cost_usd || 0);
      if (dens.changed) {
        questions = dens.questions;
        figureUrls = dens.figureUrls;
        cardUrls = dens.cardUrls;
        draftedRows = dens.draftedRows;
        if (dens.softFaults) meta.soft_faults = dens.softFaults;
      }
      if (dens.record.complaint) meta.soft_faults = [...(meta.soft_faults || []), dens.record.complaint];
    }
    // ── SOURCE FIDELITY (quiz_author_gates_v2 only, every source) ────────────
    // The lesson's text, for the source check and — gates on — the replacement
    // questions the key checks may ask for (replaceFromSource). Off: unused.
    const lessonSourceText = !authorGates ? ''
      : (isLp ? (slideScript ? LpDigest.lessonExcerpts(slideScript, { authorGates }) : '') : (session && session.transcript_text) || '');
    let reserves = [];
    if (authorGates) {
      const sf = await runSourceFidelity(api, {
        questions, digest, language, quizId, teacherId: quiz.teacher_id, lessonSummary: readyLessonSummary,
        gradeBand: digest.grade_band || meta.grade, attempts, knownNames: nameSpellings, planned: isLp, quizSource,
        sourceText: lessonSourceText,
      });
      meta.source_fidelity = sf.record;
      meta.cost_usd = (meta.cost_usd || 0) + (sf.record.cost_usd || 0);
      reserves = sf.reserves || [];
      if (sf.changed) {
        questions = sf.questions;
        figureUrls = sf.figureUrls;
        cardUrls = sf.cardUrls;
        draftedRows = sf.draftedRows;
        if (sf.softFaults) meta.soft_faults = sf.softFaults;
      }
    }
    // ── THE KEY CHECK (lp_v8 only) ───────────────────────────────────────────
    // Every key held against the lesson it was written from, after every repair
    // and before anything is stored (see runKeyCheck). A transcript quiz has no
    // written source to check against and never comes here.
    if (isLp) {
      const kc = await runKeyCheck(api, {
        questions, slideScript, digest, language, quizId, teacherId: quiz.teacher_id,
        lessonSummary: readyLessonSummary, gradeBand: digest.grade_band || meta.grade, attempts, knownNames: nameSpellings,
        quizSource, sourceText: lessonSourceText,
      });
      meta.key_check = kc.record;
      meta.cost_usd = (meta.cost_usd || 0) + (kc.record.cost_usd || 0);
      if (kc.failed) {
        await updateQuiz(quizId, { status: 'failed', meta: { ...meta, step: 'failed', error: 'key_conflict' } });
        await tellTeacherFailed(phone, teacherLang, quizId, 'key_conflict', quizSource);
        return { failed: true, reason: 'key_conflict', attempts };
      }
      if (kc.changed) {
        questions = kc.questions;
        figureUrls = kc.figureUrls;
        cardUrls = kc.cardUrls;
        draftedRows = kc.draftedRows;
        if (kc.softFaults) meta.soft_faults = kc.softFaults;
      }
    }
    // ── THE BLIND SOLVE (both sources) ──────────────────────────────────────
    // Every key answered by an independent solver that is not shown it, after
    // the key check and before anything is stored (see runKeyVerify). This is the
    // only check that can see a key which is simply WRONG — a misspelling, a bad
    // sum — or an item with two right answers.
    const kv = await runKeyVerify(api, {
      questions, digest, language, quizId, teacherId: quiz.teacher_id,
      lessonSummary: readyLessonSummary, gradeBand: digest.grade_band || meta.grade,
      grade: quiz.grade || meta.grade || digest.grade_band || null, quizSource, attempts, knownNames: nameSpellings,
      sourceText: lessonSourceText, round: isRound, reserves,
    });
    meta.key_verify = kv.record;
    // A round's flagged item rides on as authored, marked (applyMedia -> media.key_held): the round never serves it.
    if (kv.held && kv.held.length) questions = questions.map((q, i) => { const h = kv.held.find((x) => x.index === i); return h ? { ...q, round_held: { verdict: h.verdict, picks: h.picks } } : q; });
    meta.cost_usd = (meta.cost_usd || 0) + (kv.record.cost_usd || 0);
    if (kv.failed) {
      await updateQuiz(quizId, { status: 'failed', meta: { ...meta, step: 'failed', error: 'key_disagreement' } });
      await tellTeacherFailed(phone, teacherLang, quizId, 'key_disagreement', quizSource);
      return { failed: true, reason: 'key_disagreement', attempts };
    }
    if (kv.changed) {
      questions = kv.questions;
      figureUrls = kv.figureUrls;
      cardUrls = kv.cardUrls;
      draftedRows = kv.draftedRows;
      if (kv.softFaults) meta.soft_faults = kv.softFaults;
    }
    // A question the blind solve named as a repeat that no rewrite replaced.
    if (kv.repeatFaults && kv.repeatFaults.length) meta.soft_faults = [...(meta.soft_faults || []), ...kv.repeatFaults];
    // ── THE SUMMARY IS TRUE BY THE SUBJECT (a recording's quiz) ──────────────
    // After the blind solve, so the check can read what it found (see
    // runSummaryTruth); before the last repair, which re-validates with the
    // summary that will ship.
    if (!isLp && summaryTruthEnabled()) {
      const st = await runSummaryTruth(api, {
        lessonSummary: readyLessonSummary, extras: lastExtras, digest, language, quizId, quizSource,
        grade: quiz.grade || meta.grade || digest.grade_band || null, topic: quiz.topic,
        hints: answerCheckFindings(kv.record),
      });
      meta.summary_truth = st.record;
      meta.cost_usd = (meta.cost_usd || 0) + (st.record.cost_usd || 0);
      readyLessonSummary = st.lessonSummary;
      lastExtras = st.extras || lastExtras;
      if (Array.isArray(st.slos)) {
        digest = { ...digest, slos: st.slos };
        meta.digest = digest;
      }
    }
    // ── THE LAST REPAIR (a question written after the loop) ──────────────────
    // After every step that can write a question, before anything is stored.
    const fr = await runFinalSoftRepair(api, {
      questions, settled, digest, language, quizId, teacherId: quiz.teacher_id,
      lessonSummary: readyLessonSummary, gradeBand: digest.grade_band || meta.grade, planned: isLp, attempts,
      knownNames: nameSpellings,
    });
    if (fr.record) {
      meta.final_repair = fr.record;
      meta.cost_usd = (meta.cost_usd || 0) + (fr.record.cost_usd || 0);
      if (fr.changed) {
        Object.assign(nameSpellings, fr.names || {});
        questions = fr.questions;
        figureUrls = fr.figureUrls;
        cardUrls = fr.cardUrls;
        draftedRows = fr.draftedRows;
      }
      // The recorded in-place faults are the ones in what ships, at the indices it ships with.
      meta.soft_faults = [...(meta.soft_faults || []).filter((e) => !FINAL_REPAIRABLE.test(String(e))), ...(fr.faults || [])];
      if (!meta.soft_faults.length) delete meta.soft_faults;
    }
    // ── ONE QUESTION GIVING AWAY ANOTHER'S ANSWER, IN WHAT SHIPS (gates v2) ──
    // After every step that can write a question, on the set about to ship
    // (transcript-quiz-answer-leaks): one more targeted rewrite of each leaking
    // LATER question, else it is dropped while the quiz keeps MIN_QUESTIONS,
    // else it ships counted. Never fails a quiz; off, nothing runs.
    if (authorGates) {
      const lk = await finalLeakRepair({
        questions,
        rewrite: (qs, errors) => api.rewriteRejected({
          questions: qs, errors, digest, language, gradeBand: digest.grade_band || meta.grade, quizId,
          lessonSummary: readyLessonSummary, planned: isLp, partial: true, knownNames: nameSpellings,
        }),
        check: (qs) => validate(qs, {
          language, subject: digest.subject, digest, quizId, lessonSummary: readyLessonSummary, nExpected: qs.length,
        }),
        isSoft,
        floor: MIN_QUESTIONS,
      });
      if (lk.record) {
        let { dropped, faults } = lk;
        if (lk.changed) {
          try {
            const rows = toRows(quizId, lk.questions);
            ({ figureUrls, cardUrls } = await renderFor(api, {
              questions: lk.questions, rows, language, teacherId: quiz.teacher_id, quizId,
            }));
            draftedRows = rows;
            questions = lk.questions;
          } catch (err) {
            // the set as it was ships, its leaks counted
            lk.record.render = 'failed';
            dropped = [];
            faults = answerLeakErrors(questions);
            lk.record.remaining = faults.length;
          }
        }
        meta.answer_leaks = lk.record;
        meta.cost_usd = (meta.cost_usd || 0) + (lk.record.cost_usd || 0);
        meta.soft_faults = settleLeakFaults(meta.soft_faults, dropped, faults);
        if (!meta.soft_faults.length) delete meta.soft_faults;
        logEvent('transcript_quiz.answer_leaks', { quizId, quiz_source: quizSource, ...lk.record });
      } else if (meta.soft_faults) {
        // a leak an earlier step recorded that is not in what ships is not recorded as shipped
        meta.soft_faults = settleLeakFaults(meta.soft_faults, [], []);
        if (!meta.soft_faults.length) delete meta.soft_faults;
      }
    }
    // ── THE TOP-UP (gates v2) ────────────────────────────────────────────────
    // After every stage that can drop a question: a quiz under seven gets ONE
    // call for the missing questions from unused lesson lines, each checked like
    // any other; one that fails is not added (runTopUp). Off, nothing runs.
    if (authorGates) {
      const tu = await runTopUp(api, {
        questions, digest, language, gradeBand: digest.grade_band || meta.grade,
        grade: quiz.grade || meta.grade || digest.grade_band || null, quizId, teacherId: quiz.teacher_id,
        lessonSummary: readyLessonSummary, planned: isLp, knownNames: nameSpellings, sourceText: lessonSourceText,
        slideScript: isLp ? slideScript : null, attempts,
      });
      if (tu.record) {
        meta.top_up = tu.record;
        meta.cost_usd = (meta.cost_usd || 0) + (tu.record.cost_usd || 0);
      }
      if (tu.changed) {
        questions = tu.questions;
        figureUrls = tu.figureUrls;
        cardUrls = tu.cardUrls;
        draftedRows = tu.draftedRows;
      }
    }
    // ── A NAME STILL IN ENGLISH LETTERS WHEN THE QUIZ SHIPS (recorded) ──────
    // Repaired in place while authoring (NAME_FAULT); this records whatever the
    // repair left, or a later step brought, once per question and name — read
    // on the questions that ship. An earlier stage's record is replaced, not
    // added to: a later step can replace the question it named (replayed, the
    // picture repair did, and the record still named a question with no name).
    const names = latinNames(questions, { language, digest });
    const stale = (meta.soft_faults || []).filter((e) => NAME_FAULT.test(String(e)));
    if (stale.length || names.length) {
      const rest = (meta.soft_faults || []).filter((e) => !NAME_FAULT.test(String(e)));
      if (rest.length || names.length) meta.soft_faults = [...new Set([...rest, ...names])];
      else delete meta.soft_faults;
    }
    if (names.length) {
      logEvent('transcript_quiz.latin_name', {
        quizId, quiz_source: quizSource,
        // how many names, never the names (data standard D4: no names in logs)
        names: new Set(names.map((e) => /"([^"]+)"/.exec(e)[1])).size,
        questions: [...new Set(names.map((e) => Number(/^q(\d+)/.exec(e)[1])))],
      });
    }
    // ── THE SAME QUESTION TWICE, IN WHAT SHIPS ───────────────────────────────
    // Counted on the set that is about to be stored, whichever step left the
    // repeat: the author, a targeted rewrite that replaced one question with a
    // copy of another, or a later repair. The count on author attempts alone
    // read 0 on a quiz that shipped the same rounding question twice, written
    // by the rewrite.
    const shippedRepeats = duplicateQuestionErrors(questions);
    if (shippedRepeats.length) {
      logEvent('transcript_quiz.duplicate_question', {
        quizId, stage: 'shipped', quiz_source: quizSource, questions: shippedRepeats.length,
        indices: shippedRepeats.map((e) => Number(/^q(\d+)/.exec(e)[1])),
      });
    }
    // ── REASONS A CHILD CAN FOLLOW (gates v2, grades 1-5) ────────────────────
    // On the set that ships: an explanation or feedback line over its grade's
    // cap gets ONE small call that rewrites only those texts
    // (transcript-quiz-child-reasons); the stem, options and key never move.
    // Never costs a question; a failed call ships the reasons as authored.
    if (authorGates) {
      // A grade 1-2 stem over eight words is rewritten to fit (never cut); a changed
      // stem redraws its card. Shipped whole, counted, when it cannot fit.
      const sf = await ChildReasons.fitStems({
        questions, gradeBand: digest.grade_band || meta.grade, language, complete: completeJson,
      });
      if (sf.record) {
        if (sf.changed) {
          try {
            const rows = toRows(quizId, sf.questions);
            ({ figureUrls, cardUrls } = await renderFor(api, {
              questions: sf.questions, rows, language, teacherId: quiz.teacher_id, quizId,
            }));
            draftedRows = rows;
            questions = sf.questions;
          } catch (err) {
            sf.record.status = 'render_failed';
            sf.record.kept_long = sf.record.targets;
          }
        }
        meta.stem_fit = sf.record;
        meta.cost_usd = (meta.cost_usd || 0) + (sf.record.cost_usd || 0);
        logEvent('transcript_quiz.stem_fit', { quizId, quiz_source: quizSource, ...sf.record });
      }
      const cr = await ChildReasons.shortenReasons({
        questions, gradeBand: digest.grade_band || meta.grade, language, complete: completeJson,
      });
      if (cr.record) {
        meta.child_reasons = cr.record;
        meta.cost_usd = (meta.cost_usd || 0) + (cr.record.cost_usd || 0);
        logEvent('transcript_quiz.child_reasons', { quizId, quiz_source: quizSource, ...cr.record });
      }
      if (cr.changed) {
        questions = cr.questions;
        if (draftedRows) draftedRows = toRows(quizId, questions);
      }
    }
    const drafted = applyMedia(draftedRows || toRows(quizId, questions), questions, { figureUrls, cardUrls, language });
    // bd-0q8b4x — Urdu word help under hard English words (lp_v8 English only; off unless
    // app_settings quiz_word_help): book glossary first, every meaning key-checked. Never fails a quiz.
    const wh = isLp ? await WordHelp.maybeAttach(drafted, { language, slideScript, quizId }) : { rows: drafted, record: null };
    if (wh.record) {
      meta.word_help = wh.record;
      meta.cost_usd = (meta.cost_usd || 0) + (wh.record.cost_usd || 0);
    }
    // SCHEMA_v2 — the web arm's items ride BESIDE the rows (media.web), written by one
    // call after the quiz is final; the row's own columns are untouched. Off unless the
    // teacher is on the web arm and app_settings web_quiz_items_v2 is on. Never fails a quiz.
    const web = await WebItems.maybeAttach(wh.rows, {
      teacherId: quiz.teacher_id, quizId, language, gradeBand: digest.grade_band || meta.grade, subject: digest.subject,
      source: isLp
        ? { kind: 'lesson_plan', text: slideScript ? LpDigest.lessonExcerpts(slideScript) : '' }
        : { kind: 'transcript', text: session && session.transcript_text },
    });
    // bd-chz35n.10.3 — a retest naming anchor questions (meta.anchor_from) asks them again word for word in
    // its last slots, so a class's change on a skill is measured on the same item. Off unless app_settings
    // quiz_anchor_items; `questions` follows the rows so the PDF pairs each row with its own figure.
    const carried = await Anchors.carry(quizId, web.rows, meta);
    const rows = carried.rows;
    if (carried.anchors) {
      questions = carried.keep.map((i) => questions[i]);
      meta.anchor_items = carried.anchors;
      logEvent('quiz.anchors_carried', { quizId, quiz_source: quizSource, asked: carried.asked, carried: carried.anchors.length });
    }
    if (web.stats) meta.cost_usd = (meta.cost_usd || 0) + (web.stats.cost_usd || 0);
    await supabase.from('quiz_questions').delete().eq('quiz_id', quizId);
    const { error: insErr } = await supabase.from('quiz_questions').insert(YoungClass.isolateRows(rows, language));
    if (insErr) throw new Error(`quiz_questions insert failed: ${insErr.message}`);
    // The teacher's summaries are the teacher's Urdu page too: each person the
    // digest recorded is written in the Urdu spelling there as well.
    const spellSummary = (t) => (language === 'ur' && typeof t === 'string' && /\p{Script=Arabic}/u.test(t)
      ? spellText(t, peopleSpellings(digest)) : t);
    meta = {
      ...meta,
      step: 'ready',
      question_count: rows.length,
      ready_at: new Date().toISOString(),
      ...(web.stats ? { web_items: web.stats } : {}),
      ...(readyLessonSummary ? { lesson_summary: spellSummary(readyLessonSummary) } : {}),
      // bd-2yyry.7 — the sheet's two one-liners, authored alongside the summary.
      ...(lastExtras.lesson_summary_short ? { lesson_summary_short: spellSummary(lastExtras.lesson_summary_short) } : {}),
      ...(lastExtras.checks_summary
        ? { digest: { ...(meta.digest || {}), checks_summary: spellSummary(lastExtras.checks_summary) } } : {}),
    };
    await updateQuiz(quizId, { status: 'ready', meta });
    logEvent('transcript_quiz.ready', {
      quizId, questions: rows.length, language, attempts: attempts.length, costUsd: meta.cost_usd, quiz_source: quizSource,
    });
    Funnel.emit('generated', { ...funnel, n: rows.length });
  }

  // ── hand-off (mint or reuse the share code, PDF, the three paced messages —
  // owned by transcript-quiz-handoff.service so /quiz "resend the link" can
  // run the exact same thing on a quiz that already went out).
  const { data: storedQs } = await supabase.from('quiz_questions')
    .select('external_id, question_text, option_a, option_b, option_c, option_d, correct_option, explanation, distractor_misconceptions, option_feedback, media, render_pattern, sort_order')
    .eq('quiz_id', quizId).order('sort_order', { ascending: true });
  const qRows = storedQs && storedQs.length ? storedQs
    : (cachedRows || applyMedia(toRows(quizId, questions || []), questions || [], { figureUrls, cardUrls, language }));

  // The round's recall items are blind-solved through the same verifyKeys seam as the lesson items above.
  if (isRound) return require('./web-quiz-evening-round').afterGenerate({ quiz, quizId, meta }, { verify: (args) => module.exports.verifyKeys(args) });
  const Handoff = require('./transcript-quiz-handoff.service');
  const result = await Handoff.sendHandoff(quizId, phone, {
    firstSend: true,
    prepared: { quiz, session, questions, qRows, digest, teacherName, meta, language, teacherLang },
  });
  if (!result.ok) return { failed: true, reason: result.reason };
  return { ok: true, quizId, code: result.code };
}

module.exports = {
  withLessonMoments,
  runTopUp,
  TOP_UP_TARGET,
  salvageWithoutBadFigures,
  failureCopyKey, tellTeacherFailed,
  rewriteRejected: (args) => require('./transcript-quiz-rewrite').rewriteRejected(args),
  // the source-fidelity step, exported for the offline measurement of its gates
  runSourceFidelity,
  // the key check and the blind solve, exported for their floor-replacement tests and offline measurement
  runKeyCheck, runKeyVerify,
  // app_settings quiz_author_gates_v2 (fail-closed), read once per quiz.
  // The flag is read ONCE per quiz, at process() entry (runWithAuthorGates); this returns that value, no second read.
  authorGatesOn: async () => require('./quiz-author-gates').authorGatesOn({}),
  rewriteTeacherFields: (args) => require('./transcript-quiz-rewrite').rewriteTeacherFields(args),
  // Grade 1-5 maths only — the one rewrite that may add a picture (runFigureDensity).
  addPictures: (args) => require('./transcript-quiz-rewrite').addPictures(args),
  // lp_v8 only — the answer-key check against the lesson (lp-quiz-key-check.service).
  checkKeys: (args) => require('./lp-quiz-key-check.service').checkKeys(args),
  // Both sources — the blind solve of every key (transcript-quiz-key-verify.service).
  verifyKeys: (args) => require('./transcript-quiz-key-verify.service').verifyKeys(args),
  // A recording's quiz — every line the teacher's sheet prints, checked without the lesson.
  checkSummaryTruth: (args) => require('./transcript-quiz-summary-truth').checkSummaryTruth(args),
  figureRequiredError,
  SOFT_FAULT,
  isEarlyYearsBand,
  process, toRows, stampDisplayOrder, renderFigures, renderCards, applyMedia, withFigureSvgs, studentMessage, teacherLabel, renderPdf, pdfFilename,
  sleep, N_QUESTIONS, MAX_ATTEMPTS, maxAttempts, NUDGE_AFTER_MS,
};
