// KNOWN DESIGN DEBT (Nov 2026): lesson plans are spread over ~20 tables, one set per product generation
// (K-5 v8/v9, 6-12, GB, legacy). Do NOT add another per-region or per-generation LP table, cache or env
// flag: extend the existing table with the book as the separator, say so in the PR, and ask the operator
// (Hataf) before any new LP table.
// Why, target model, follow-up (audit planned): docs/lesson-plan-data-model-debt.md
'use strict';
/**
 * Transcript quiz — pass 1, the DIGEST.
 *
 * Reads the coaching transcript (never the coaching analysis, scores or
 * framework — that is the whole point of the feature) and writes a faithful
 * record of what was actually taught: the topic as the teacher named it, the
 * subject, the SLOs the teacher actually covered with a verbatim evidence quote
 * and the level each was pitched at, the examples used, the confusions that
 * surfaced. The author pass writes the quiz from THIS, so anything invented
 * here would be tested on children who never heard it.
 *
 * GRADE. Never stored on a coaching session, so it is resolved in code, in
 * this order (measured on prod, 2026-09-05): the teacher's profile
 * (users.grades_taught, JSON text; 7% hold a grade_N on 18 Nov 2026, the old
 * "88%" was never true because the text was skipped), then the grade on the same- or
 * previous-day lesson-plan download whose subject matches (+15%), then the
 * digest's own inference from the transcript. The grade pitches difficulty
 * only — nothing a teacher or child reads ever names it, so the quiz can be
 * forwarded to whichever group was taught.
 */

const supabase = require('../../config/supabase');
const { logToFile } = require('../../utils/logger');
const { logEvent } = require('../../utils/structured-logger');
const { completeJson } = require('./transcript-quiz-llm');
const { canonicalSubject, fixTransliterations, isTransliteratedEnglishPhrase } = require('./transcript-quiz-language');
const { normalisePeople, peopleDigestRule } = require('./transcript-quiz-people');
const { pupilTokens, scrubPupils, PUPILS_DIGEST_RULE } = require('./transcript-quiz-pupils');
const { summaryTruthEnabled } = require('./transcript-quiz-contract');
const AppOpens = require('./lp-app-opens.store');
const { taughtOf } = require('./web-quiz-grade-pick');
const { flnLessonFor } = require('./fln-lesson-hint');

/** The lesson hint reads at most this many rows per surface (downloads; app opens). */
const LP_HINT_ROWS = 10;
const MAX_TRANSCRIPT_CHARS = 60000;   // p90 is 26k; a runaway transcript is cut, not refused
/**
 * The objective half of "a line to the teacher is true by the subject" (the
 * rest is transcript-quiz-contract SUMMARY_TRUTH_RULE): the SLO statements are
 * printed on the teacher's sheet and the class report. Behind the same switch.
 */
const DIGEST_TRUTH_RULE = '- WHAT IS TRUE BY THE SUBJECT. A lesson can state something that is wrong by the subject (a wrong formula, spelling, count, meaning or fact — calling 4/8 not a proper fraction, say). Record what the lesson taught, never the mistake as a fact: an SLO statement is the correct objective the lesson was working toward ("Identify proper fractions", never "Learn that 4/8 is not a proper fraction"), and an example is recorded as the example itself — its numbers, words or objects — without a verdict that is wrong by the subject. Never say the teacher was wrong.';

function buildDigestPrompt({ transcript, transcriptLanguage, storedTopic, storedSubject, hints = {}, lpHint = null }) {
  const hintLine = lpHint
    ? `- lesson plan the teacher downloaded that day (a HINT of what was planned, not proof of what was taught): grade ${lpHint.grade || '?'}, ${lpHint.subject || '?'}, chapter "${lpHint.chapter_title || '?'}"`
    : '- no lesson plan download that day';
  return `You are reading the transcript of ONE real classroom lesson taught in a Pakistani government school. Your job is to write a faithful DIGEST of what was actually taught — nothing more, nothing less. This digest will be used to write a short quiz for the children who sat in this lesson, so anything you invent will be tested on children who never heard it.

STORED HINTS (from an earlier pass; confirm or correct them, never contradict the subject silently — set "subject_conflict": true if you disagree):
- stored_topic: ${storedTopic || 'unknown'}
- stored_subject: ${storedSubject || 'unknown'}
- transcript_language (detected): ${transcriptLanguage || 'unknown'}
- teacher profile hints (may be stale): grade ${hints.grade || '?'}, subject ${hints.subject || '?'}, grades_taught ${JSON.stringify(hints.grades_taught || [])}, subjects_taught ${JSON.stringify(hints.subjects_taught || [])}
${hintLine}

RULES
- Use ONLY the transcript. If the transcript is too thin or garbled to identify what was taught, say so via confidence < 0.5.
- "slos" = the specific learning objectives the teacher ACTUALLY taught, 2–6 of them, each with a short verbatim evidence quote from the transcript (in its original language) and the level the teacher pitched it at: "recall" (name/repeat/identify), "understand" (explain/compare/give own example), "apply" (solve/use in a new case). Write each SLO statement in the lesson's own language (Urdu in Urdu script for an Urdu lesson). In an Urdu statement, English technical terms stay in English letters (the same rule as topic_as_taught). Every SLO ALSO carries "statement_en" (the same objective in English) and "statement_ur" (the same objective in Urdu script, English technical terms in English letters) — the teacher may ask for the quiz in either language and the document must read in one language only.
- "topic_as_taught" = the topic label the way the teacher named it in class, in the lesson's own language (Urdu in Urdu script, never Roman Urdu). ENGLISH TECHNICAL TERMS ARE WRITTEN IN ENGLISH LETTERS, never transliterated into Urdu script: write "Proper Fraction", "numerator", "photosynthesis" — not "پروپر فیکشن", "نیومریٹر". A transcript that spells such a term in Urdu letters is the speech-to-text's doing; you write the term itself. For Urdu, Islamiyat, Social Studies and General Knowledge lessons the label is Urdu (with any English term in English letters). "topic" = a clean short label in English.
- "subject" must be one of: urdu | english | maths | science | sst | genk | islamiat | other.
- "grade_band" from content difficulty and any grade mentioned: "1-2" | "3-5" | "6-8" | "9-10".
- "language_of_instruction": "ur" | "en" | "mixed".
- "key_terms": up to 8 terms; "term" is the canonical form (English technical terms in English letters), "as_spoken" is how the teacher said it.
- "examples_used": the concrete examples, objects, numbers, sentences or stories the teacher used (these are gold for quiz questions and feedback).
- "misconceptions_surfaced": student errors or confusions that actually appeared in the lesson, if any.
${summaryTruthEnabled() ? `${DIGEST_TRUTH_RULE}\n` : ''}${peopleDigestRule('the lesson')} On a recording, a name the teacher uses in an example sentence about the class is a child in the room, never one of "people".
${PUPILS_DIGEST_RULE}
- Religious content (Islamiyat / سیرت): write sacred names and honorifics exactly as spoken and in Urdu/Arabic script (اللہ، نبی کریم ﷺ، رضی اللہ عنہ) — never transliterated, never dropped.
- THE TEACHER HAS NO GENDER. Never write "she", "he", "her", "his" or "him" about the teacher in any field — say "the teacher". In Urdu use no gendered word for the teacher (never استانی، معلمہ، استاد صاحبہ، میڈم) and no gendered verb form about the teacher (never «پڑھاتی ہیں» / «پڑھاتے ہیں»); a verb that agrees with the object («استاد نے سبق پڑھایا») says nothing about the teacher and is what to write. Never guess a child's gender either.

Return ONLY this JSON object:
{
  "topic": "", "topic_as_taught": "", "subject": "urdu|english|maths|science|sst|genk|islamiat|other", "subject_conflict": false,
  "grade_band": "", "language_of_instruction": "", "confidence": 0.0,
  "slos": [ { "id": "S1", "statement": "", "statement_en": "", "statement_ur": "", "evidence_quote": "", "taught_level": "recall|understand|apply" } ],
  "key_terms": [ { "term": "", "as_spoken": "" } ],
  "examples_used": [ "" ],
  "misconceptions_surfaced": [ "" ],
  "people": [ { "latin": "", "ur": "" } ],
  "pupils_named": [ { "latin": "", "ur": "" } ]
}

TRANSCRIPT:
${String(transcript || '').slice(0, MAX_TRANSCRIPT_CHARS)}`;
}

/** Coerce the model's JSON into the shape the rest of the pipeline trusts. */
/**
 * "الیکٹرک سرکٹ" → the fixer's "electric circuit" → this is the PDF hero, the
 * offer and the /quiz row. A label that is entirely Latin gets each word
 * capitalised; anything with Urdu in it is left exactly as written.
 */
function titleCaseLatin(label) {
  const s = String(label || '');
  if (!s || /\p{Script=Arabic}/u.test(s) || !/[a-z]/.test(s)) return s;
  if (/[A-Z]/.test(s)) return s;   // the author already cased it
  return s.replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

function normaliseDigest(raw, { storedSubject } = {}) {
  const d = raw && typeof raw === 'object' ? raw : {};
  const slos = Array.isArray(d.slos) ? d.slos : [];
  const topic = String(d.topic || '').trim();
  const rawAsTaught = String(d.topic_as_taught || d.topic || '').trim();
  // A whole English phrase in Urdu letters ("اسٹرکچر آف این ایٹم") is not a term
  // the fixer's table can ever hold, and rewriting half of it is worse than not
  // rewriting it at all. The clean English label is sitting right there in
  // `topic`, so use it and record that we did.
  const transliteratedPhrase = Boolean(topic) && isTransliteratedEnglishPhrase(rawAsTaught);
  const out = {
    topic,
    // The goal lines and the as-taught topic are printed on the teacher's PDF
    // and the report; a transliterated term there ('فیکشن') contradicts every
    // question under it. What was SPOKEN (key_terms.as_spoken) stays as spoken.
    topic_as_taught: titleCaseLatin(transliteratedPhrase ? topic : fixTransliterations(rawAsTaught)),
    topic_transliteration_fixed: transliteratedPhrase || undefined,
    subject: canonicalSubject(d.subject) !== 'other' ? canonicalSubject(d.subject) : canonicalSubject(storedSubject),
    subject_conflict: Boolean(d.subject_conflict),
    grade_band: String(d.grade_band || '').trim() || null,
    language_of_instruction: ['ur', 'en', 'mixed'].includes(d.language_of_instruction) ? d.language_of_instruction : 'unknown',
    confidence: Number.isFinite(Number(d.confidence)) ? Number(d.confidence) : 0,
    slos: slos.filter((s) => s && (s.statement || s.id)).slice(0, 6).map((s, i) => ({
      id: String(s.id || `S${i + 1}`).trim(),
      statement: fixTransliterations(String(s.statement || '').trim()),
      // One document, one language (PLAN_R4 D1): the PDF and the report pick
      // the statement in THEIR language, whatever language the lesson was in.
      statement_en: fixTransliterations(String(s.statement_en || s.statement || '').trim()),
      statement_ur: fixTransliterations(String(s.statement_ur || s.statement || '').trim()),
      evidence_quote: String(s.evidence_quote || '').trim(),
      taught_level: ['recall', 'understand', 'apply'].includes(s.taught_level) ? s.taught_level : 'understand',
    })),
    key_terms: (Array.isArray(d.key_terms) ? d.key_terms : []).slice(0, 8).map((k) => (
      typeof k === 'string' ? { term: k, as_spoken: k } : { term: String(k?.term || ''), as_spoken: String(k?.as_spoken || k?.term || '') }
    )),
    examples_used: (Array.isArray(d.examples_used) ? d.examples_used : []).map(String).filter(Boolean).slice(0, 12),
    misconceptions_surfaced: (Array.isArray(d.misconceptions_surfaced) ? d.misconceptions_surfaced : []).map(String).filter(Boolean).slice(0, 8),
    // Each person in the lesson's material, once, with the Urdu spelling every
    // Urdu writer and the validator use (transcript-quiz-people).
    people: normalisePeople(d.people),
  };
  // Re-number SLO ids so the author's slo_id tags are unambiguous.
  out.slos = out.slos.map((s, i) => ({ ...s, id: `S${i + 1}` }));
  // THE CHILDREN IN THE ROOM (transcript-quiz-pupils): kept only as one-way
  // hashes, never as names; a child listed as one of the lesson's "people" is
  // taken out of it; and every name is scrubbed from the digest's own text, so
  // the author never reads it here.
  const pupils = pupilTokens(d.pupils_named);
  if (pupils.length) {
    const set = new Set(pupils);
    const scrub = (t) => scrubPupils(t, set);
    // a public figure («حکیم محمد سعید») keeps its place even when a child shares a name word (bd-b5auce)
    const isPupil = (name) => scrub(String(name || '')) !== String(name || '');
    out.people = out.people.filter((p) => !isPupil(p.latin) && !isPupil(p.ur));
    out.topic_as_taught = scrub(out.topic_as_taught);
    out.examples_used = out.examples_used.map(scrub);
    out.misconceptions_surfaced = out.misconceptions_surfaced.map(scrub);
    out.slos = out.slos.map((s) => ({
      ...s, statement: scrub(s.statement), statement_en: scrub(s.statement_en), statement_ur: scrub(s.statement_ur), evidence_quote: scrub(s.evidence_quote),
    }));
  }
  out.pupil_tokens = pupils;
  return out;
}

/**
 * The lesson plan the teacher downloaded the same or previous day for this subject,
 * if any: a HINT of what was planned. The quiz tests what was taught.
 *
 * A K-5 plan taken in the teacher app counts as one she had (lp-app-opens.store, the one
 * app-open source): her app opens, viewer or hand-off, in the same window join her downloads,
 * one entry per lesson, newest first, the WhatsApp row kept when a lesson is on both surfaces.
 * No switch (bd-2wgr3d.22.1). A failed opens read costs only the app lessons.
 */
async function lpHintFor({ userId, sessionCreatedAt, subject }) {
  if (!userId || !sessionCreatedAt) return null;
  try {
    const at = new Date(sessionCreatedAt);
    const from = new Date(at.getTime() - 36 * 60 * 60 * 1000).toISOString();
    const to = new Date(at.getTime() + 6 * 60 * 60 * 1000).toISOString();
    const { data: downloads, error } = await supabase
      .from('niete_lp_downloads')
      .select('lesson_id, grade, subject, chapter_number, segment_index, created_at')
      .eq('user_id', userId)
      .gte('created_at', from)
      .lte('created_at', to)
      .order('created_at', { ascending: false })
      .limit(LP_HINT_ROWS);
    let data = error ? null : downloads;
    let opened = [];
    try {
      opened = await AppOpens.teacherViewerOpensBetween(userId, from, to, LP_HINT_ROWS);
    } catch (err) {
      logToFile('transcript quiz: lp hint app-open lookup failed — downloads only', { userId, error: err.message }, 'error');
    }
    if (opened.length) data = AppOpens.mergeByLesson(data || [], opened).slice(0, LP_HINT_ROWS);
    if (!data || !data.length) return null;
    const canon = canonicalSubject(subject);
    const match = data.find((r) => canonicalSubject(r.subject) === canon) || (canon === 'other' ? data[0] : null);
    if (!match) return null;
    let chapterTitle = null;
    if (match.lesson_id) {
      const { data: cat } = await supabase
        .from('lesson_plan_catalog')
        .select('chapter_title, grade, subject')
        .eq('id', match.lesson_id)
        .maybeSingle();
      chapterTitle = cat?.chapter_title || null;
    }
    return {
      grade: match.grade ? String(match.grade) : null,
      subject: match.subject || null,
      chapter_title: chapterTitle,
      lesson_id: match.lesson_id || null,
      chapter_number: match.chapter_number ?? null,
      segment_index: match.segment_index ?? null,
    };
  } catch (err) {
    logToFile('⚠️ transcript quiz: lp hint lookup failed (non-fatal)', { userId, error: err.message });
    return null;
  }
}

/** Profile → LP download → digest band. Returns { grade, source }. */
/**
 * Parse "6-8", "6 - 8" or "9" into [lo, hi]; null when the band is not numeric.
 */
function gradeBandRange(band) {
  const m = String(band || '').match(/(\d+)\s*(?:[-–]\s*(\d+))?/);
  if (!m) return null;
  const lo = Number(m[1]); const hi = m[2] ? Number(m[2]) : lo;
  return [Math.min(lo, hi), Math.max(lo, hi)];
}

function insideBand(grade, range) {
  const n = Number(String(grade).match(/\d+/)?.[0]);
  return Number.isFinite(n) && range && n >= range[0] && n <= range[1];
}

/**
 * A grade hint is a HINT. The profile and the lesson-plan download say what the
 * teacher usually does; the digest says what THIS lesson was. When the digest
 * carries a grade band, a hint is used only if it sits inside that band — a
 * grade-4 plan downloaded the same morning as a grade 6–8 atom lesson must not
 * turn it into a grade-4 quiz (round 4, first seeded real lesson). With no
 * band, the old precedence stands: profile, then the download, then nothing.
 */
function resolveGrade({ user, lpHint, digest }) {
  const range = gradeBandRange(digest?.grade_band);
  // grades_taught is VARCHAR: the DB returns '["grade_5"]' as TEXT, not an array (bd-e1qvrf).
  // taughtOf reads text, arrays and lists alike, and drops level words like 'PRIMARY'.
  const profile = taughtOf(user?.grades_taught);   // users.grade no longer exists (V1.4.5, 15 Sep 2026)
  if (profile.length) {
    if (!range) return { grade: String(profile[0]), source: 'profile' };
    const hit = profile.find((g) => insideBand(g, range));
    if (hit) return { grade: String(hit), source: 'profile' };
    return { grade: String(digest.grade_band), source: 'digest_over_profile' };
  }
  if (lpHint?.grade) {
    if (!range || insideBand(lpHint.grade, range)) return { grade: String(lpHint.grade), source: 'lp_download' };
    return { grade: String(digest.grade_band), source: 'digest_over_lp_download' };
  }
  if (digest?.grade_band) return { grade: String(digest.grade_band), source: 'digest' };
  return { grade: null, source: 'none' };
}

/**
 * Run the digest for one coaching session.
 * @param {object} args
 * @param {object} args.session   coaching_sessions row (transcript_text, transcript_language, analysis_data, created_at, user_id)
 * @param {object} [args.user]    users row (grades_taught, subjects_taught, grade, subject)
 */
async function run({ session, user = null }) {
  const storedTopic = session?.analysis_data?.topic || null;
  const storedSubject = session?.analysis_data?.subject || user?.subject || null;
  const lpHint = await lpHintFor({ userId: session.user_id, sessionCreatedAt: session.created_at, subject: storedSubject });

  const prompt = buildDigestPrompt({
    transcript: session.transcript_text,
    transcriptLanguage: session.transcript_language,
    storedTopic, storedSubject,
    hints: {
      grade: user?.grade, subject: user?.subject,
      grades_taught: user?.grades_taught, subjects_taught: user?.subjects_taught,
    },
    lpHint,
  });
  const { json, model, costUsd, latencyMs } = await completeJson({ prompt, label: 'transcript_quiz.digest', waitOnOutage: true });
  const digest = normaliseDigest(json, { storedSubject });
  const { grade, source } = resolveGrade({ user, lpHint, digest });
  // bd-chz35n.26: the FLN plan behind a Grades 1-2 lesson, for the evals only — after the prompt, never in it.
  const flnLesson = await flnLessonFor({ userId: session.user_id, sessionCreatedAt: session.created_at, subject: digest.subject });

  logEvent('transcript_quiz.digest_done', {
    coachingSessionId: session.id, model, costUsd, latencyMs,
    subject: digest.subject, slos: digest.slos.length, confidence: digest.confidence,
    language: digest.language_of_instruction, grade, gradeSource: source, hadLpHint: Boolean(lpHint),
  });
  return { digest, grade, gradeSource: source, lpHint, flnLesson, model, costUsd, latencyMs };
}

module.exports = { run, buildDigestPrompt, normaliseDigest, resolveGrade, lpHintFor, MAX_TRANSCRIPT_CHARS };
