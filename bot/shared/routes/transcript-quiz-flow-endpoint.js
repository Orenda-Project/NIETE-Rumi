'use strict';
/**
 * Transcript Quiz Flow endpoint — `/quiz` as ONE coherent WhatsApp Flow.
 *
 * Screens: LESSONS → LESSON → DONE (`docs/flows/transcript-quiz-flow.json`).
 * Every step is a `data_exchange`, so the teacher never drops back into the
 * chat mid-task: paging answers with the SAME `LESSONS` screen and the next
 * slice, a lesson tap answers with that lesson's live results and the actions
 * that apply to it, and the only way out is the terminal DONE screen or the
 * Flow's own back arrow.
 *
 * META'S CAPS, MEASURED NOT GUESSED (Flow JSON reference, NavigationList; the
 * numbers this module's layout depends on, written down so nobody re-derives
 * them from a rendered screen):
 *   NavigationList        max 20 list-items · at most 2 per screen · may NOT
 *                         share a screen with any other component type, and may
 *                         not sit on a terminal screen.
 *   list item main-content  title 30 · description 20 · metadata 80 code points
 *   TextHeading 80 · TextBody 4096 · Footer label 35
 *   RadioButtonsGroup option  title 30 · description 300
 *
 * The item description is 20 — a quarter of a WhatsApp list row's 72 — so the
 * lesson's FULL topic lives in the 80-code-point `metadata` slot and the short
 * status lives in `description`. That is the one place this module departs from
 * the round-6 plan's wording ("description = the full topic"): the plan assumed
 * the NavigationList description was larger than a list row's, and it is not.
 *
 * NOTHING IS FORKED FROM THE LIST MESSAGE. Eligibility, the counts (self-test
 * excluded, R5 D8), the state taxonomy and the claim/enqueue write all come
 * from `transcript-quiz-list.service.js`; only the field layout is this file's.
 * The list-message path stays live and stays tested — the Flow is additive and
 * TRANSCRIPT_QUIZ_FLOW_ID is its on/off switch.
 */

const supabase = require('../config/supabase');
const { logToFile } = require('../utils/logger');
const { logEvent } = require('../utils/structured-logger');
const { resolveUx, clampLanguage } = require('../config/ux-strings');
const { LANGUAGE_OFFER, getLanguage } = require('../config/languages');
const List = require('../services/quiz/transcript-quiz-list.service');
const { normaliseTopic, truncateWords, isolateIfMixed, composeTitle } = require('../services/quiz/transcript-quiz-rows');
const {
  teacherLanguageFor, formatLessonDate, subjectLabel, quizLanguageFor, needsLanguageAsk,
} = require('../services/quiz/transcript-quiz-language');
const { excludeSelfTests } = require('../services/quiz/teacher-self-test');
const { classLabel, classHeading, normaliseClasses, markLines } = require('../utils/text-format');
const { oneAttemptPerChildPerCode } = require('../services/quiz/one-attempt-per-child');
const {
  TRANSCRIPT, PLAN_SOURCES, isPlanQuiz, lessonSessionFor, failureReasonOf, lpRemakeableQuiz,
} = require('../services/quiz/quiz-sources');
const Providers = require('../services/quiz/quiz-lesson-providers');
const QuizMenuFlags = require('../services/quiz/quiz-menu-flags');
const { withSourceCheck } = require('../services/quiz/lp-source-check');

/** An lp_v8 quiz's key in the Flow: it has no session id to carry. */
const LP_KEY_PREFIX = 'lp_';

// Meta's NavigationList caps.
const NAV_MAX_ITEMS = 20;
const TITLE_MAX = 30;
const DESC_MAX = 20;
const META_MAX = 80;
// Two slots are reserved for "Newer lessons…" / "Older lessons…" so a page
// never has to drop a lesson to make room for its own paging row.
const PER_PAGE = NAV_MAX_ITEMS - 2;
// A class bigger than this is summarised — a TextBody holds 4,096 code points
// and forty lines is already more than anyone reads on a phone.
const MAX_STUDENT_LINES = 40;
const HEADING_MAX = 80;

const NEWER_ID = '__newer__';
const OLDER_ID = '__older__';
const EMPTY_ID = '__empty__';

// LEFT-TO-RIGHT ISOLATE / POP DIRECTIONAL ISOLATE — for an atom whose content
// is unambiguously Latin-ordered (a score, a fraction, a per-cent) sitting
// inside prose that may be right-to-left.
const LRI = '\u2066';
const PDI = '\u2069';

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

const cp = (s) => [...String(s || '')].length;

/** Fit `text` to `max` code points, keeping room for the bidi isolates the
 *  other script needs (the cost is 0 or 2 — see transcript-quiz-rows.js). */
function fitIsolated(text, max, language) {
  const raw = String(text || '');
  const isolated = isolateIfMixed(raw, language);
  const cost = cp(isolated) - cp(raw);
  return isolateIfMixed(truncateWords(raw, max - cost), language);
}

/** The lesson's state in the 20-code-point description slot. */
function flowStatus(quiz, language, counts) {
  const c = counts || { started: 0, finished: 0 };
  switch (List.quizState(quiz)) {
    // Nothing made yet, whatever was offered: the words of a lesson with no quiz.
    case 'offered': return resolveUx('tqFlowStatusNone', { language });
    case 'making': return resolveUx('tqFlowStatusMaking', { language });
    case 'held': return resolveUx('tqFlowStatusHeld', { language });
    case 'sent': return resolveUx('tqFlowStatusSent', { language, params: { started: c.started } });
    case 'report_sent': return resolveUx('tqFlowStatusReport', { language, params: { finished: c.finished } });
    case 'failed': return resolveUx('tqFlowStatusFailed', { language });
    default: return resolveUx('tqFlowStatusNone', { language });
  }
}

function topicOf(quiz, session, language) {
  return normaliseTopic(
    quiz?.topic || session?.analysis_data?.topic || resolveUx('tqLessonWord', { language }),
  );
}

/**
 * The item's third line: WHERE it came from, then the topic —
 * "From lesson plan · Place value…". The label is a catalog string in the
 * teacher's language and always survives; the topic takes the rest of the 80
 * code points (and only it is isolated, being the one part whose script is not
 * the teacher's). This is the published Flow's own `metadata` field, so the
 * label needs no Flow JSON change.
 */
function labelledMeta(label, topic, language) {
  // QUIZ_MENU_SOURCE_LABELS off: the topic alone, exactly as before.
  if (!QuizMenuFlags.sourceLabels()) return fitIsolated(topic, META_MAX, language);
  const head = `${label} · `;
  return `${head}${fitIsolated(topic, META_MAX - cp(head), language)}`;
}

/** The teacher behind a `<userId>:transcript-quiz:<ts>` token. */
async function resolveTeacher(flowToken) {
  const userId = String(flowToken || '').split(':')[0];
  if (!userId) return { teacher: null, error: null };
  const { data, error } = await supabase.from('users')
    .select('id, phone_number, preferred_language').eq('id', userId).maybeSingle();
  // A lookup that FAILED is not a teacher that does not exist. Seen live on
  // staging 2026-09-06: the deployed endpoint answered "could not be found"
  // for valid teachers while the same query succeeded everywhere else, and
  // the swallowed error was the only evidence — so it is logged, counted and
  // answered with retry copy, never with the not-found line.
  return { teacher: data || null, error: error ? String(error.message || error) : null };
}

/** The LESSONS screen with the retry line, after the lookup itself failed. */
function lookupFailedScreen(error, extra = {}) {
  const language = clampLanguage(null);
  logToFile('❌ transcript quiz flow: teacher lookup failed', { error, ...extra }, 'error');
  logEvent('transcript_quiz.flow_lookup_failed', { error, ...extra });
  return lessonsScreen(null, 1, { error_message: resolveUx('tqFlowErrLookup', { language }) });
}

// ---------------------------------------------------------------------------
// LESSONS
// ---------------------------------------------------------------------------

function emptyItem(language) {
  return {
    id: EMPTY_ID,
    'main-content': {
      title: resolveUx('tqFlowEmptyTitle', { language }),
      description: resolveUx(QuizMenuFlags.lessonRows() ? 'tqFlowEmptyDescPlans' : 'tqFlowEmptyDesc', { language }),
      metadata: resolveUx(QuizMenuFlags.lessonRows() ? 'tqFlowEmptyMetaPlans' : 'tqFlowEmptyMeta', { language }),
    },
    // Tapping it just asks for page 1 again — a lesson recorded since the Flow
    // opened shows up, and nothing is a dead end.
    'on-click-action': { name: 'data_exchange', payload: { step: 'page', page: 1 } },
  };
}

/**
 * One page of the teacher's lessons as NavigationList items.
 * Returns the full LESSONS screen response.
 */
async function lessonsScreen(teacher, page, extra = {}) {
  const language = teacherLanguageFor({ preferredLanguage: teacher?.preferred_language });
  const base = {
    screen: 'LESSONS',
    data: { screen_title: resolveUx('tqFlowLessonsTitle', { language }), items: [emptyItem(language)], ...extra },
  };
  if (!teacher?.id) return base;

  const p = Number.isFinite(Number(page)) && Number(page) > 0 ? Math.floor(Number(page)) : 1;
  // ONE list (PLAN_R8 D11): the recorded lessons and the lp_v8 quizzes, in the
  // one order the list message uses too — see List.lessonItems.
  const { sessions, quizzes, counts, lessons } = await List.loadLessonPage(teacher.id, p * PER_PAGE + 1);
  const sorted = List.lessonItems(sessions, quizzes, lessons);
  const total = sorted.length;
  let start = (p - 1) * PER_PAGE;
  let pageNo = p;
  // A Flow left open while lessons were deleted can ask for a page that no
  // longer exists. The teacher meant "show me more lessons", so they get the
  // list — never "no lessons yet".
  if (start >= total && total > 0) { start = 0; pageNo = 1; }
  const slice = sorted.slice(start, start + PER_PAGE);
  if (!slice.length) return base;

  const items = slice.map((entry) => {
    const { key, session: s, quiz, date: when } = entry;
    const subject = subjectLabel(quiz?.subject || s.analysis_data?.subject, language);
    const date = formatLessonDate(when, language);
    return {
      id: key,
      'main-content': {
        title: composeTitle({ date, subject }, TITLE_MAX),
        description: truncateWords(flowStatus(quiz, language, quiz && counts.get(quiz.id)), DESC_MAX),
        metadata: labelledMeta(List.rowLabel(entry, language), topicOf(quiz, s, language), language),
      },
      'on-click-action': { name: 'data_exchange', payload: { step: 'lesson', session_id: key } },
    };
  });

  if (pageNo > 1) {
    items.unshift({
      id: NEWER_ID,
      'main-content': {
        title: resolveUx('tqFlowNewer', { language }),
        description: resolveUx('tqFlowPageNum', { language, params: { page: pageNo - 1 } }),
        metadata: truncateWords(resolveUx('tqFlowNewerMeta', { language, params: { n: PER_PAGE } }), META_MAX),
      },
      'on-click-action': { name: 'data_exchange', payload: { step: 'page', page: pageNo - 1 } },
    });
  }
  if (total > start + PER_PAGE) {
    items.push({
      id: OLDER_ID,
      'main-content': {
        title: resolveUx('tqFlowOlder', { language }),
        description: resolveUx('tqFlowPageNum', { language, params: { page: pageNo + 1 } }),
        metadata: truncateWords(resolveUx('tqFlowOlderMeta', { language, params: { n: PER_PAGE } }), META_MAX),
      },
      'on-click-action': { name: 'data_exchange', payload: { step: 'page', page: pageNo + 1 } },
    });
  }

  return {
    screen: 'LESSONS',
    data: { screen_title: resolveUx('tqFlowLessonsTitle', { language }), items, ...extra },
  };
}

// ---------------------------------------------------------------------------
// LESSON
// ---------------------------------------------------------------------------

/** The teacher's lesson + its quiz + the children who took it. Never another
 *  teacher's: both reads are filtered on the owner, not checked afterwards. */
async function loadLesson(teacher, sessionId) {
  if (!teacher?.id || !sessionId) return null;
  const planned = Providers.parseLessonKey(sessionId);
  // QUIZ_MENU_LESSON_ROWS off: a lesson key from an older screen is "not found".
  if (planned && !QuizMenuFlags.lessonRows()) return null;
  if (planned) {
    // A lesson with no quiz when the list was drawn. Read afresh: it may have
    // stopped being makeable (null → "not found"), or a quiz may have been made
    // for it since — then the lesson IS that quiz, and every screen below reads
    // it as one.
    const { provider, lessonRef } = planned;
    const lesson = provider.get ? await provider.get(teacher.id, lessonRef) : null;
    if (!lesson) return null;
    const quiz = provider.existingQuiz ? await withSourceCheck(await provider.existingQuiz(teacher.id, lesson)) : null;
    const session = {
      id: sessionId,
      created_at: lesson.date,
      analysis_data: { topic: lesson.topic, subject: lesson.subject },
      ...(quiz ? lessonSessionFor(quiz) : {}),
    };
    return { session, quiz: quiz || null, lesson };
  }
  if (String(sessionId).startsWith(LP_KEY_PREFIX)) {
    // An lp_v8 quiz: the quiz IS the lesson. Its "session" is the lesson date
    // and the key it travelled with, so every screen below reads it unchanged.
    const { data: lpQuiz } = await supabase.from('quizzes')
      .select('id, teacher_id, coaching_session_id, quiz_source, status, topic, subject, language, meta')
      .eq('id', String(sessionId).slice(LP_KEY_PREFIX.length)).eq('teacher_id', teacher.id)
      .in('quiz_source', PLAN_SOURCES).maybeSingle();
    if (!lpQuiz) return null;
    // A quiz that failed because its lesson plan could not be read is offered
    // "Make it again" only if it can be read now (lp-source-check) — the screen
    // and the action step both load through here.
    await withSourceCheck(lpQuiz);
    return { session: { id: sessionId, ...lessonSessionFor(lpQuiz) }, quiz: lpQuiz };
  }
  const { data: session } = await supabase.from('coaching_sessions')
    .select('id, user_id, created_at, transcript_text, transcript_language, analysis_data')
    .eq('id', sessionId).eq('user_id', teacher.id).maybeSingle();
  if (!session) return null;
  const { data: quiz } = await supabase.from('quizzes')
    .select('id, teacher_id, coaching_session_id, quiz_source, status, topic, subject, language, meta')
    .eq('coaching_session_id', sessionId).eq('teacher_id', teacher.id)
    .eq('quiz_source', TRANSCRIPT).maybeSingle();
  return { session, quiz: quiz || null };
}

/**
 * Every child who took this quiz, once each (the attempt the class report
 * counts, per class code: a web code's first finish, else the latest completed), the teacher's own test run
 * removed. The started/finished counts, the average, the per-child lines and
 * the still-going list are all read from this.
 */
async function loadStudents(quizId, teacherUserId) {
  if (!quizId) return [];
  const { data } = await supabase.from('quiz_sessions')
    .select('id, user_id, student_id, student_name, student_class, status, total_questions_answered, '
            + 'correct_answers, mastery_percentage, completed_at, created_at, share_code_id, device_ref')
    .eq('quiz_id', quizId)
    .is('invited_by_student_id', null);
  // Per class code, the report's rule: a web code keeps each child's first
  // finish, so a replay never moves this screen's average away from the report's.
  return oneAttemptPerChildPerCode(excludeSelfTests(data || [], teacherUserId));
}

/**
 * `• Ayesha (Class 5) — 7/8 (88%)`, or `• Ayesha — 7/8 (88%)` when the whole
 * list is one class (named once above it — see resultsText).
 *
 * The class is written the way the class report writes it (classLabel): the
 * grade read out of what the child typed, one form in the teacher's language —
 * never "(4)", "(grade 4)", "(۴)" line after line for one class.
 *
 * A child's name is the one thing on this screen whose script is not knowable:
 * an Urdu name sits in an English teacher's results and vice versa. Name and
 * class are isolated, so the bullet, the brackets and the score stay on the
 * side of the line they belong to (language-protocol §9.2). The brackets are
 * punctuation, not copy, so they live here rather than in the catalog.
 */
function studentLine(s, language, withClass = false) {
  const name = isolateIfMixed(s.student_name || resolveUx('tqFlowUnnamed', { language }), language);
  const label = withClass ? classLabel(s.student_class, language) : '';
  const klass = label ? ` (${isolateIfMixed(label, language)})` : '';
  // `8/8 (100%)` is one LEFT-TO-RIGHT atom. Un-isolated, after an Urdu name it
  // renders as `(%100) 8/8` — the per-cent sign and the brackets migrate,
  // because UAX#9 gives digits following an Arabic-class letter the Arabic
  // Number class and then orders the run right-to-left. A Latin name on the
  // very next line renders correctly, so half the class reads wrong and half
  // reads right. LRI…PDI settles it (language-protocol §9.2/§9.3).
  const score = `${LRI}${s.correct_answers || 0}/${s.total_questions_answered || 0}`
    + ` (${s.mastery_percentage || 0}%)${PDI}`;
  return resolveUx('tqFlowStudentLine', { language, params: { name, klass, score } });
}

/** Session statuses that ended without finishing — terminal, and not `completed`. */
const ENDED_UNFINISHED = new Set(['incomplete', 'expired', 'cancelled']);

/**
 * The live results block, in the teacher's language, every line opened with
 * that language's paragraph mark (text-format markLines). The block is one
 * Flow TextBody, laid out line by line by first strong character: a child's
 * line has none outside its isolates, so without the mark a Latin name's line
 * sat flush left in an Urdu list while the rest sat flush right.
 */
function resultsText(state, students, language, quiz = null) {
  return markLines(resultsBody(state, students, language, quiz), resolveUx('lineDirMark', { language }));
}

function resultsBody(state, students, language, quiz = null) {
  if (state === 'making') return resolveUx('tqFlowResultsMaking', { language });
  if (state === 'failed') {
    // The transcript copy names "this lesson's recording"; an lp_v8 quiz had none.
    if (isPlanQuiz(quiz?.quiz_source)) return lpFailedResults(quiz, language);
    // A recording's quiz says why, the way the chat said it (quiz-sources
    // TRANSCRIPT_FAILURE_COPY): the recording line only when the recording was
    // the problem; our model, our questions or our held-back answers otherwise.
    // The Make choices follow either way.
    return resolveUx(TRANSCRIPT_FLOW_FAILURE_RESULT[failureReasonOf(quiz?.meta)] || 'tqFlowResultsFailedModel', { language });
  }
  if (state !== 'sent' && state !== 'report_sent') {
    // An lp_v8 quiz that is not waiting for its language was never made
    // (declined, skipped, cancelled): /quiz cannot make one from here.
    if (isPlanQuiz(quiz?.quiz_source) && !List.isAwaitingLanguage(quiz)) {
      return resolveUx('tqFlowResultsNoQuizLp', { language });
    }
    return resolveUx('tqFlowResultsNoQuiz', { language });
  }
  if (!students.length) return resolveUx('tqFlowResultsNobody', { language });

  const done = students.filter((s) => s.status === 'completed');
  // Not finished splits in two: a child still taking the quiz, and one whose
  // session ended without finishing (typed STOP, stopped on our side, or ran
  // out of time) — "still going" would be false for the second.
  const stopped = students.filter((s) => ENDED_UNFINISHED.has(s.status));
  const going = students.filter((s) => s.status !== 'completed' && !ENDED_UNFINISHED.has(s.status));
  const lines = [];
  if (done.length) {
    const avg = Math.round(done.reduce((a, s) => a + (s.mastery_percentage || 0), 0) / done.length);
    lines.push(resolveUx('tqFlowResultsHead', {
      language, params: { started: students.length, finished: done.length, avg },
    }));
    // The class report's rule, from the same helpers: the class(es) the
    // children entered are named once, under the counts; each child's line
    // carries a class only when there is more than one.
    const classes = normaliseClasses(done.map((s) => s.student_class));
    if (classes.length) lines.push(classHeading(classes, language));
    lines.push('');
    lines.push(resolveUx('tqFlowEachStudent', { language }));
    const sorted = [...done].sort((a, b) => (b.mastery_percentage || 0) - (a.mastery_percentage || 0));
    sorted.slice(0, MAX_STUDENT_LINES).forEach((s) => lines.push(studentLine(s, language, classes.length > 1)));
    if (sorted.length > MAX_STUDENT_LINES) {
      lines.push(resolveUx('tqFlowMoreStudents', { language, params: { n: sorted.length - MAX_STUDENT_LINES } }));
    }
  } else {
    lines.push(resolveUx('tqFlowResultsStartedOnly', { language, params: { started: students.length } }));
  }
  const nameList = (group) => group
    .slice(0, MAX_STUDENT_LINES)
    .map((s) => isolateIfMixed(s.student_name || resolveUx('tqFlowUnnamed', { language }), language))
    .join(language === 'ur' ? '، ' : ', ');
  if (going.length || stopped.length) lines.push('');
  if (going.length) lines.push(resolveUx('tqFlowStillGoing', { language, params: { names: nameList(going) } }));
  if (stopped.length) lines.push(resolveUx('tqFlowStopped', { language, params: { names: nameList(stopped) } }));
  return lines.join('\n');
}

/**
 * WHY a recording's quiz failed, on its lesson screen. A reason with no line of
 * its own is ours (the general "on my side" line), never the recording's.
 */
const TRANSCRIPT_FLOW_FAILURE_RESULT = {
  source_unusable: 'tqFlowResultsFailed',
  model_failed: 'tqFlowResultsFailedModel',
  validator_failed: 'tqFlowResultsFailedAuthor',
  key_conflict: 'tqFlowResultsFailedAuthor',
  key_disagreement: 'tqFlowResultsFailedKeys',
  // New builds were switched off: never started, ours.
  builds_off: 'tqFlowResultsFailedStart',
};

/**
 * WHY an lp_v8 quiz failed, said the way the chat said it (the reason split in
 * quiz-sources), without the chat's "send /quiz" tail — the teacher is in /quiz.
 * A reason with no sentence of its own reads the general lesson-plan line.
 */
const LP_FLOW_FAILURE_RESULT = {
  model_failed: 'tqFlowResultsFailedLpModel',
  source_unusable: 'tqFlowResultsFailedLpUnusable',
  source_missing: 'tqFlowResultsFailedLpSource',
  validator_failed: 'tqFlowResultsFailedLpChecks',
  key_conflict: 'tqFlowResultsFailedLpChecks',
  key_disagreement: 'tqFlowResultsFailedLpChecks',
  queue_failed: 'tqFlowResultsFailedLpStart',
  // The 6-12 source was off where the quiz is written: never started, ours.
  source_off: 'tqFlowResultsFailedLpStart',
  // New builds were switched off (every source): never started, ours.
  builds_off: 'tqFlowResultsFailedLpStart',
};
function lpFailedResults(quiz, language) {
  const reason = failureReasonOf(quiz.meta);
  const key = LP_FLOW_FAILURE_RESULT[reason];
  if (!key) return resolveUx('tqFlowResultsFailedLp', { language });
  // What can happen next: made again here; for a source that is switched off,
  // come back (it becomes "Make it again" once it is on); else the next lesson.
  const next = lpRemakeableQuiz(quiz) ? 'tqFlowResultsRemakeHint'
    : reason === 'source_off' ? 'tqFlowResultsLater' : 'tqFlowResultsNextLesson';
  return `${resolveUx(key, { language })}\n\n${resolveUx(next, { language })}`;
}

/**
 * A failed lp_v8 quiz: "Make it again" where trying again can come out
 * differently (lpRemakeableQuiz), and always "Done". Done is here so the lesson
 * screen can say WHY the quiz failed — a screen with nothing to choose cannot be
 * served at all (see lessonScreenFrom).
 */
function lpFailedActions(quiz, language) {
  const out = [];
  if (lpRemakeableQuiz(quiz)) {
    out.push({
      id: 'remake',
      title: resolveUx('tqFlowActionRemake', { language }),
      description: resolveUx('tqFlowActionRemakeDesc', { language }),
    });
  }
  out.push(doneAction(language));
  return out;
}

function doneAction(language) {
  return {
    id: 'done',
    title: resolveUx('tqFlowActionDone', { language }),
    description: resolveUx('tqFlowActionDoneDesc', { language }),
  };
}

/**
 * The actions this lesson can actually offer, newest-decision-first.
 *
 * NEVER an empty list outside `making`: the LESSON screen's chooser is
 * required, and an empty one cannot be drawn. A lesson with nothing to do but
 * read (a sent quiz that was never handed off, an lp_v8 quiz that was never
 * made) gets Done, so its results can still be shown. Only a quiz still being
 * made has nothing to read yet, and it goes to the terminal "still being made"
 * screen instead (lessonScreenFrom).
 */
function actionsFor({ state, quiz, session, language, finished = 0, lesson = null }) {
  if (state === 'making' || state === 'held') return [];
  const list = baseActions({ state, quiz, session, language, finished, lesson });
  return list.length ? list : [doneAction(language)];
}

function baseActions({ state, quiz, session, language, finished = 0, lesson = null }) {
  if (state === 'sent' || state === 'report_sent') {
    const out = [];
    // A report needs a class link to count sessions against; a resend needs the
    // student message that link was published with. A quiz that has never been
    // handed off has neither, and must not mint a new code here.
    //
    // A report is offered only once a child has FINISHED (the teacher's own test
    // run excluded, as the report service excludes it). Before that the service
    // declines ("nothing_completed_yet") after the screen has already promised
    // the report is on its way — so with nobody finished, the lesson leads with
    // Resend link, the thing that actually gets children to finish, then Done.
    const canReport = Boolean(quiz?.meta?.share_code_id) && finished > 0;
    if (canReport) {
      out.push({
        id: 'report',
        title: resolveUx('tqFlowActionReport', { language }),
        description: resolveUx('tqFlowActionReportDesc', { language }),
      });
    }
    if (quiz?.meta?.share_code_id && quiz?.meta?.student_message) {
      out.push({
        id: 'link',
        title: resolveUx('tqFlowActionLink', { language }),
        description: resolveUx('tqFlowActionLinkDesc', { language }),
      });
    }
    if (!canReport && out.length) out.push(doneAction(language));
    return out;
  }
  // A lesson plan with no quiz yet (a provider lesson): made here, on request,
  // in the language the teacher picks — the recording's behaviour.
  if (!quiz && lesson && lesson.source !== TRANSCRIPT) {
    return makeActions({
      subject: lesson.subject,
      rule: quizLanguageFor(lesson.subject, null),
      description: resolveUx('tqFlowActionMakeDescLp', { language }),
      language,
    });
  }
  // An lp_v8 quiz exists because the teacher said yes to the afternoon offer;
  // there is no coaching session to make one FROM here (PLAN_R8 §3.4). The one
  // choice still open on it is its LANGUAGE, when the teacher never answered
  // the ask: without these actions the lesson went to the "still being made"
  // wait screen while nothing was being made. stepAction hands the choice to
  // the ask's own handler (startGenerating), never the transcript claim.
  if (isPlanQuiz(quiz?.quiz_source)) {
    if (state === 'failed') return lpFailedActions(quiz, language);
    if (!List.isAwaitingLanguage(quiz)) return [];
    return makeActions({
      subject: quiz.subject,
      rule: quiz.language || quizLanguageFor(quiz.subject, null),
      description: resolveUx('tqFlowActionMakeDescLp', { language }),
      language,
    });
  }

  // none / offered / failed → make it.
  const subject = quiz?.subject || session?.analysis_data?.subject || null;
  return makeActions({
    subject,
    rule: quiz?.language || quizLanguageFor(subject, session?.transcript_language),
    description: resolveUx('tqFlowActionMakeDesc', { language }),
    language,
  });
}

/**
 * The make_<language> choices. The subject rule seeds the order; only Urdu and
 * Islamiyat leave no real choice and so get a single option.
 */
function makeActions({ subject, rule, description, language }) {
  if (!needsLanguageAsk(subject)) {
    return [{ id: `make_${rule}`, title: resolveUx('tqFlowActionMake', { language }), description }];
  }
  const first = LANGUAGE_OFFER.includes(rule) ? rule : LANGUAGE_OFFER[0];
  return [first, ...LANGUAGE_OFFER.filter((c) => c !== first)].map((code) => ({
    id: `make_${code}`,
    title: resolveUx('tqFlowActionMakeIn', {
      language, params: { language: getLanguage(code).languageTitle },
    }),
    description,
  }));
}

function lessonScreenFrom({ teacher, session, quiz, students, language, extra = {}, lesson = null }) {
  const state = List.quizState(quiz);
  const counts = {
    started: students.length,
    finished: students.filter((s) => s.status === 'completed').length,
  };
  const subject = subjectLabel(quiz?.subject || session.analysis_data?.subject, language);
  const date = formatLessonDate(session.created_at, language);
  // The SHORT status, not the list message's long one: the results block
  // directly below already carries started/finished/average, and the caption
  // repeating it in longer words was the same sentence twice.
  const status = flowStatus(quiz, language, counts);
  const actions = actionsFor({ state, quiz, session, language, finished: counts.finished, lesson });
  // The published LESSON screen draws a RadioButtonsGroup that is
  // `required: true` over ${data.actions} (literals since the chooser's
  // visible/required bindings made its value arrive empty). An empty list
  // cannot be drawn: the teacher gets WhatsApp's generic "Something went
  // wrong" while this endpoint logs a clean response. A lesson with nothing to
  // choose therefore never gets this screen — the terminal one instead.
  if (!actions.length) {
    return doneScreen(state === 'held' ? 'held' : 'wait', language, { userId: teacher?.id || null, quizId: quiz?.id || null, state });
  }

  return {
    screen: 'LESSON',
    data: {
      screen_title: resolveUx('tqFlowLessonTitle', { language }),
      heading: fitIsolated(topicOf(quiz, session, language), HEADING_MAX, language),
      subline: subject
        ? resolveUx('tqFlowLessonSub', { language, params: { date, subject, status } })
        : resolveUx('tqFlowLessonSubNoSubject', { language, params: { date, status } }),
      results: resultsText(state, students, language, quiz),
      actions_label: resolveUx('tqFlowActionsLabel', { language }),
      actions,
      actions_visible: actions.length > 0,
      action_required: actions.length > 0,
      cta: actions.length
        ? resolveUx('tqFlowContinue', { language })
        : resolveUx('tqFlowClose', { language }),
      session_id: session.id,
      quiz_id: quiz?.id || '',
      ...extra,
    },
  };
}

// ---------------------------------------------------------------------------
// DONE
// ---------------------------------------------------------------------------

const DONE_COPY = {
  report: ['tqFlowDoneReportHead', 'tqFlowDoneReportBody'],
  link: ['tqFlowDoneLinkHead', 'tqFlowDoneLinkBody'],
  make: ['tqFlowDoneMakeHead', 'tqFlowDoneMakeBody'],
  wait: ['tqFlowDoneWaitHead', 'tqFlowDoneWaitBody'],
  held: ['tqFlowDoneHeldHead', 'tqFlowDoneHeldBody'],
};

function doneScreen(kind, language, meta = {}) {
  const [head, body] = DONE_COPY[kind] || DONE_COPY.wait;
  logEvent('transcript_quiz.flow_closed', { kind, ...meta });
  return {
    screen: 'DONE',
    data: {
      screen_title: resolveUx('tqFlowDoneTitle', { language }),
      heading: resolveUx(head, { language }),
      body: resolveUx(body, { language }),
      close: resolveUx('tqFlowClose', { language }),
      // Shipped back as tq_action when the Footer completes: an empty completion
      // is claimed by the attendance rule in flow-type-detector.
      kind,
    },
  };
}

/**
 * The work happens AFTER the screen is on the teacher's phone.
 *
 * Meta's data_exchange budget is ten seconds; a report generation is a model
 * call and a PDF render, and a resend is two WhatsApp uploads. Both would blow
 * it, and a Flow that times out shows "Something went wrong" over work that
 * actually succeeded. Same discipline as student-videos' deliverVideoAsync.
 */
function runAfterResponse(action, quizId, fn) {
  setImmediate(() => {
    Promise.resolve()
      .then(fn)
      .then((ok) => logEvent('transcript_quiz.flow_action_done', { action, quizId, ok: Boolean(ok) }))
      .catch((err) => {
        logToFile('❌ transcript quiz flow: action failed after response', { action, quizId, error: err.message }, 'error');
        logEvent('transcript_quiz.flow_action_done', { action, quizId, ok: false, error: err.message });
      });
  });
}

// ---------------------------------------------------------------------------
// steps
// ---------------------------------------------------------------------------

/** An id as it arrived, safe to log: server-minted ids are short and plain, so
 *  anything else is reported by shape rather than echoed into the log. */
function safeId(v) {
  if (v === undefined) return '(absent)';
  if (typeof v !== 'string') return `(${typeof v})`;
  if (v === '') return '(empty)';
  return /^[A-Za-z0-9_:.-]{1,40}$/.test(v) ? v : `(unexpected:${v.length}ch)`;
}

async function stepLesson(teacher, screenData) {
  const language = teacherLanguageFor({ preferredLanguage: teacher?.preferred_language });
  const loaded = await loadLesson(teacher, screenData && screenData.session_id);
  if (!loaded) {
    return lessonsScreen(teacher, 1, { error_message: resolveUx('tqFlowErrNotYours', { language }) });
  }
  const { session, quiz, lesson } = loaded;
  const state = List.quizState(quiz);
  const students = (state === 'sent' || state === 'report_sent')
    ? await loadStudents(quiz.id, teacher.id) : [];
  logEvent('transcript_quiz.flow_lesson', {
    userId: teacher.id,
    quizId: quiz?.id || null,
    status: state,
    started: students.length,
    finished: students.filter((s) => s.status === 'completed').length,
  });
  // A quiz still being written has nothing to tap. Sending it to the terminal
  // screen says so plainly instead of serving a lesson whose only control is an
  // empty chooser (lessonScreenFrom holds the same line for every caller).
  // A failed lp_v8 quiz is not "still being made": it gets its LESSON screen,
  // whose results say why, with Make it again (where it can help) and Done.
  return lessonScreenFrom({ teacher, session, quiz, students, language, lesson });
}

async function stepAction(teacher, screenData) {
  const language = teacherLanguageFor({ preferredLanguage: teacher?.preferred_language });
  // The choice ships as `tq_action`, never `action`: `action` is the request's
  // own top-level field and the client drops a payload key that collides with
  // it — on 10 Sep the submit arrived as {step, session_id, quiz_id} with the
  // choice absent, not empty. quiz-flow and status-flow carry theirs as
  // `_action` for the same reason.
  const submitted = String((screenData && screenData.tq_action) || '').trim();
  const loaded = await loadLesson(teacher, screenData && screenData.session_id);
  if (!loaded) {
    logEvent('transcript_quiz.flow_action_refused', {
      userId: teacher.id, reason: 'lesson_not_found', action: submitted,
    });
    return lessonsScreen(teacher, 1, { error_message: resolveUx('tqFlowErrNotYours', { language }) });
  }
  const { session, quiz, lesson } = loaded;
  const state = List.quizState(quiz);
  const students = (state === 'sent' || state === 'report_sent')
    ? await loadStudents(quiz.id, teacher.id) : [];
  const finished = students.filter((s) => s.status === 'completed').length;
  const available = actionsFor({ state, quiz, session, language, finished, lesson }).map((a) => a.id);

  const refuse = (key) => lessonScreenFrom({
    teacher, session, quiz, students, language, lesson,
    extra: { error_message: resolveUx(key, { language }) },
  });

  if (!submitted && !available.length) {
    return doneScreen(state === 'held' ? 'held' : 'wait', language, { userId: teacher.id });
  }

  // A submit carrying no choice is not a teacher changing their mind — in
  // production it was every submit there has ever been, 187 of them, 183 inside
  // a retry burst. Where the lesson offers exactly one thing, do that thing: a
  // tap on Continue under a single option cannot mean anything else.
  const action = submitted || (available.length === 1 ? available[0] : '');
  if (!action) {
    logEvent('transcript_quiz.flow_action_refused', {
      userId: teacher.id, reason: 'no_action_picked', available: available.length,
    });
    return refuse('tqFlowErrPickAction');
  }
  // Generate report on a screen drawn before anyone finished (or opened
  // again from an old Flow): nothing to report. Say exactly that — the old
  // path answered "on its way" and the report service then declined.
  if (action === 'report' && (state === 'sent' || state === 'report_sent')
      && quiz?.meta?.share_code_id && !finished) {
    logEvent('transcript_quiz.flow_action_refused', {
      userId: teacher.id, reason: 'nothing_to_report', quizId: quiz.id, started: students.length,
    });
    return lessonScreenFrom({
      teacher, session, quiz, students, language, lesson,
      extra: {
        results: markLines(resolveUx('tqFlowResultsNothingToReport', { language }), resolveUx('lineDirMark', { language })),
      },
    });
  }
  if (!available.includes(action)) {
    logEvent('transcript_quiz.flow_action_refused', {
      userId: teacher.id, reason: 'action_unavailable', action, available: available.length,
    });
    return refuse('tqFlowErrPickAction');
  }
  if (!submitted) {
    logEvent('transcript_quiz.flow_action_defaulted', { userId: teacher.id, action });
  }

  logEvent('transcript_quiz.flow_action', { userId: teacher.id, action, quizId: quiz?.id || null });

  if (action === 'report') {
    const shareCodeId = quiz.meta.share_code_id;
    const phone = teacher.phone_number;
    runAfterResponse('report', quiz.id, async () => {
      const Report = require('../services/quiz/video-quiz-report.service');
      const sent = await Report.generate(shareCodeId, { reason: 'requested', force: true });
      // quiz_report_send_checked on: a false may also be WhatsApp refusing the
      // report — children did finish, so never "no one has finished" then.
      // lastRefusal() tells it apart (a stub with generate alone has none).
      const refused = !sent && typeof Report.lastRefusal === 'function' ? Report.lastRefusal(shareCodeId) : null;
      if (refused) {
        const WhatsAppService = require('../services/whatsapp.service');
        await WhatsAppService.sendMessage(phone, refused.link
          ? resolveUx('tqReportNotThrough', { language, params: { link: refused.link } })
          : resolveUx('tqReportNotThroughNoLink', { language }));
      } else if (!sent) {
        // The screen already said the report is coming. For a teacher-asked
        // report the service declines only when it counts no finished child
        // (share code and teacher phone are both known here), so the chat says
        // exactly that rather than leaving the promise unanswered.
        const WhatsAppService = require('../services/whatsapp.service');
        await WhatsAppService.sendMessage(phone, resolveUx('tqNoReportYet', { language }));
      }
      return sent;
    });
    return doneScreen('report', language, { userId: teacher.id, quizId: quiz.id });
  }

  if (action === 'link') {
    const quizId = quiz.id;
    const phone = teacher.phone_number;
    runAfterResponse('link', quizId, async () => {
      const Handoff = require('../services/quiz/transcript-quiz-handoff.service');
      const out = await Handoff.sendHandoff(quizId, phone, { firstSend: false });
      logEvent('transcript_quiz.link_resent', {
        quizId, reused: Boolean(out && out.reused), pdfSent: Boolean(out && out.pdfSent), from: 'flow',
      });
      return Boolean(out && out.ok);
    });
    return doneScreen('link', language, { userId: teacher.id, quizId });
  }

  if (action === 'done') {
    // Nothing to do on this lesson (a failed lp_v8 quiz): close from the
    // endpoint. `tq_action` is what the chat side routes the completion on.
    logEvent('transcript_quiz.flow_closed', { kind: 'done', userId: teacher.id, quizId: quiz?.id || null });
    return { screen: 'SUCCESS', data: { extension_message_response: { params: { tq_action: 'done' } } } };
  }

  if (action === 'remake') {
    // A failed lp_v8 quiz, made again on the lesson-plan path: the atomic
    // failed → generating flip and the same queue step as the afternoon offer.
    const quizId = quiz.id;
    const phone = teacher.phone_number;
    runAfterResponse('remake', quizId, async () => {
      const Offer = require('../services/quiz/transcript-quiz-offer.service');
      return Offer.remakeLpQuiz({ quiz, phone, teacherLang: language, source: 'flow' });
    });
    logEvent('transcript_quiz.flow_closed', { kind: 'remake', userId: teacher.id, quizId });
    return { screen: 'SUCCESS', data: { extension_message_response: { params: { tq_action: 'remake' } } } };
  }

  // make_<language>.
  //
  // The separator is an underscore because a colon does not survive the trip.
  // These ids are the `id` of a RadioButtonsGroup data-source item, and the one
  // the teacher picks comes back as ${form.tq_action}. With `make:en` that value
  // arrived EMPTY every time — 187 times in production, and once more on sandbox
  // with the radio visibly selected, logged as flow_action_refused
  // reason=no_action_picked. Every RadioButtonsGroup in this repo that works uses
  // plain ids (`pdf`, `english`); the two flows shipping colon ids feed a
  // Dropdown, not a radio.
  const chosen = clampLanguage(action.slice('make_'.length));
  const teacherId = teacher.id;
  const sessionId = session.id;
  const phone = teacher.phone_number;
  if (isPlanQuiz(quiz?.quiz_source)) {
    // An lp_v8 quiz waiting for its language: the chat ask's own path — the
    // atomic offered → generating flip and the LP quiz job. The transcript
    // claim below would queue it as a coaching-session quiz it is not.
    const quizId = quiz.id;
    runAfterResponse('make', quizId, async () => {
      const Offer = require('../services/quiz/transcript-quiz-offer.service');
      return Offer.startGenerating({
        quizId, quiz, phone, teacherLang: language, language: chosen, source: 'flow',
      });
    });
  } else {
    // A lesson with no quiz yet — a lesson plan (`lsn_…`) or a recording (its
    // session id): its provider claims it and makes the quiz, once, in the
    // chosen language. The claim is what makes a second submit a no-op.
    const planned = Providers.parseLessonKey(sessionId);
    const provider = planned ? planned.provider : Providers.providerFor(TRANSCRIPT);
    const lessonRef = planned ? planned.lessonRef : sessionId;
    runAfterResponse('make', quiz?.id || null, async () => {
      const who = { ...teacher, id: teacherId };
      const out = await provider.start(who, lessonRef, { phone, quizLanguage: chosen, via: 'flow' });
      // Made already (a second submit, the other door): the chat answers with that quiz.
      await List.answerTakenLesson(out, phone, who);
      return Boolean(out && (out === true || ['queued', 'asked'].includes(out.outcome)));
    });
  }
  // The chat already says "making it now" (enqueueGenerate sends tqMaking), so
  // a screen saying it again is the same sentence twice. Close the Flow from
  // the endpoint instead: SUCCESS is Meta's reserved endpoint-close, not a
  // declared screen, and its params are the flat discriminator the chat side
  // routes on (see handleTranscriptQuizFlowCompletion).
  logEvent('transcript_quiz.flow_closed', { kind: 'make', userId: teacher.id, language: chosen });
  return {
    screen: 'SUCCESS',
    data: { extension_message_response: { params: { tq_action: 'make', language: chosen } } },
  };
}

// ---------------------------------------------------------------------------
// the three entry points the route dispatches to
// ---------------------------------------------------------------------------

async function handleTranscriptQuizInit(flowToken) {
  const { teacher, error } = await resolveTeacher(flowToken);
  if (error) return lookupFailedScreen(error, { action: 'INIT' });
  if (!teacher) {
    logToFile('⚠️ transcript quiz flow: unknown token', { hasToken: Boolean(flowToken) });
    return lessonsScreen(null, 1, { error_message: resolveUx('tqFlowErrNotYours', { language: clampLanguage(null) }) });
  }
  logEvent('transcript_quiz.flow_opened', { userId: teacher.id });
  return lessonsScreen(teacher, 1);
}

async function handleTranscriptQuizDataExchange(flowToken, screen, screenData) {
  const { teacher, error } = await resolveTeacher(flowToken);
  if (error) return lookupFailedScreen(error, { action: 'data_exchange', step: String((screenData && screenData.step) || '') });
  const language = teacherLanguageFor({ preferredLanguage: teacher?.preferred_language });
  if (!teacher) {
    return lessonsScreen(null, 1, { error_message: resolveUx('tqFlowErrNotYours', { language }) });
  }
  const step = String((screenData && screenData.step) || '');
  // Three separate theories about the dead /quiz action have now been wrong,
  // each argued from what the client OUGHT to send. Nothing here has ever
  // recorded what it DID send, so the question that settles it — does `action`
  // arrive absent, empty, or under another key? — was unanswerable from the
  // logs. Keys and lengths only: every value in this payload is a server-minted
  // id, and none of it is the teacher's own text.
  logEvent('transcript_quiz.flow_payload', {
    userId: teacher.id,
    step,
    screen: String(screen || ''),
    keys: Object.keys(screenData || {}).sort().join(','),
    action: safeId(screenData && screenData.tq_action),
    actionLen: String((screenData && screenData.tq_action) || '').length,
    actionType: typeof (screenData && screenData.tq_action),
  });
  try {
    if (step === 'page') {
      const page = Number(screenData.page) || 1;
      logEvent('transcript_quiz.flow_page', { userId: teacher.id, page });
      return await lessonsScreen(teacher, page);
    }
    if (step === 'lesson') return await stepLesson(teacher, screenData);
    if (step === 'action') return await stepAction(teacher, screenData);
  } catch (err) {
    logToFile('❌ transcript quiz flow: step threw', { step, screen, error: err.message }, 'error');
    return lessonsScreen(teacher, 1, { error_message: resolveUx('tqFlowErrGeneric', { language }) });
  }
  logToFile('⚠️ transcript quiz flow: unknown step', { step, screen });
  return lessonsScreen(teacher, 1, { error_message: resolveUx('tqFlowErrGeneric', { language }) });
}

/** The Flow's own back arrow re-enters LESSONS; the endpoint re-serves page 1
 *  so a lesson whose quiz finished while the teacher was inside is current. */
async function handleTranscriptQuizBack(flowToken) {
  const { teacher, error } = await resolveTeacher(flowToken);
  if (error) return lookupFailedScreen(error, { action: 'BACK' });
  return lessonsScreen(teacher, 1);
}

module.exports = {
  handleTranscriptQuizInit,
  handleTranscriptQuizDataExchange,
  handleTranscriptQuizBack,
  // exported for tests and for the publish/structural guards
  flowStatus,
  actionsFor,
  resultsText,
  lessonsScreen,
  loadStudents,
  PER_PAGE,
  NAV_MAX_ITEMS,
  TITLE_MAX,
  DESC_MAX,
  META_MAX,
};
