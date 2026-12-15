/**
 * Training rules client — the portal's only source of training decisions.
 *
 * bd-2480 / bd-2481 / bd-2469.
 *
 * WHY THIS FILE HAS NO LOGIC IN IT
 * --------------------------------
 * The portal used to answer "is this locked?", "is this level passed?" and
 * "is this level ready for its exam?" with its own copy of the bot's rules.
 * Every copy drifted, and the comments above them still claimed parity:
 *
 *   | Rule                   | Bot                    | Portal (before)           |
 *   |------------------------|------------------------|---------------------------|
 *   | counts as a level pass | ['grand','capstone']   | 'grand' only              |
 *   | "ready for exam"       | every module (bd-2447) | >=1 module per course     |
 *   | missing vendor row     | not chain-locked       | chain-locked              |
 *   | module order gate      | checkModuleUnlocked    | ABSENT ENTIRELY (bd-2448) |
 *
 * Two of those contradicted fixes already announced as shipped. The capstone
 * one meant the first Beacon House certificate ever issued was invisible here.
 *
 * So this module deliberately contains NO rules. It asks the bot and returns
 * the answer. There is no local fallback, because a fallback is a second
 * implementation and that is precisely the bug being removed — a test asserts
 * this file contains no decision logic.
 *
 * WHY HTTP RATHER THAN REQUIRING THE BOT'S CODE
 * ---------------------------------------------
 * Settled by bd-2461: requiring bot code into the dashboard process throws
 * (the queue driver needs aws-sdk v2, the dashboard carries only v3), the
 * throw was swallowed, and the failure reported success for two days. Same
 * pattern as password-reset.service.js, already in production.
 *
 * FAIL CLOSED
 * -----------
 * This makes the bot an availability floor for portal training — an accepted
 * trade (operator, 2026-08-02). It is safe only because every failure DENIES.
 * Unreachable, timed out, 401, 500, malformed body, missing config: all answer
 * `ok: false`. A gate that opens when it cannot reach the authority is not a
 * gate — that is bd-2452's bug class, and bd-2461's.
 *
 * Reads are the exception: getLevelStates THROWS rather than returning [],
 * because an empty catalogue is a legitimate answer ("no training assigned")
 * and returning it on error would render a plausible lie.
 */

const axios = require('axios');

const TIMEOUT_MS = 10_000;
/** A hop at or over this is recorded as slow (q586). */
const SLOW_MS = 2_000;

/** Telemetry is instrumentation: it must never change an answer. */
function record(event, data) {
  try {
    require('./telemetry.service').logEvent(event, data);
  } catch (_) { /* swallowed by design */ }
}

/** Shown when the decision authority could not be reached. Deliberately vague
 *  about the cause — the teacher can only retry either way — and never
 *  phrased as though the content itself is locked. */
const UNAVAILABLE = 'Training is temporarily unavailable. Please try again in a moment.';

function config() {
  return {
    baseUrl: (process.env.MAIN_BOT_URL || '').replace(/\/$/, ''),
    apiKey: process.env.INTERNAL_API_KEY || '',
  };
}

/**
 * POST to the bot's training API.
 *
 * @returns {Promise<object>} the bot's response body
 * @throws when the bot is unreachable, unhappy, or not configured. Callers
 *         that are GATES must catch and deny; callers that are READS may let
 *         it propagate.
 */
async function ask(path, body, opts = {}) {
  const { baseUrl, apiKey } = config();
  if (!baseUrl || !apiKey) {
    // Never silently degrade to "allowed" because a variable is missing.
    throw new Error('training rules API is not configured (MAIN_BOT_URL / INTERNAL_API_KEY)');
  }

  // q586 — every failed or slow hop leaves a record in Axiom (console never reaches it).
  const started = Date.now();
  let res;
  try {
    res = await axios.post(`${baseUrl}/api/internal/training/${path}`, body, {
      headers: { 'x-api-key': apiKey, 'Content-Type': 'application/json' },
      timeout: opts.timeout || TIMEOUT_MS,
    });
  } catch (error) {
    record('training_rules.call_failed', {
      path, ms: Date.now() - started, code: error?.code || null,
      status: error?.response?.status ?? null, error: error?.message,
    });
    throw error;
  }
  const ms = Date.now() - started;
  if (ms >= SLOW_MS) record('training_rules.call_slow', { path, ms });

  const data = res && res.data;
  if (!data || data.success !== true) {
    throw new Error(`training rules API returned failure for ${path}`);
  }
  return data;
}

/**
 * Run a GATE. Any failure denies, with a message the caller can render.
 *
 * @param {string} label   for the log line
 * @param {Function} call  the ask() invocation
 */
async function gate(label, call) {
  try {
    const data = await call();
    // Trust the bot's answer, including its message and any reason/status it
    // attached. `ok` is normalised to a strict boolean so a missing field can
    // never read as permission.
    return { ...data, ok: data.ok === true };
  } catch (error) {
    console.error(`❌ Training gate "${label}" could not reach the bot — denying`, {
      error: error?.message,
      status: error?.response?.status,
    });
    return { ok: false, status: 503, message: UNAVAILABLE, unavailable: true };
  }
}

/**
 * Every level this teacher can see, with the bot's state for each:
 * locked / certified / ready_for_quiz / in_progress / not_started.
 *
 * Throws on failure — see the module note on why this does not return [].
 */
async function getLevelStates(userId) {
  const data = await ask('level-states', { userId });
  return data.levels || [];
}

/** May this teacher open this level's contents? Denies on any failure. */
async function checkLevelUnlocked(userId, levelId) {
  return gate('level-unlocked', () => ask('level-unlocked', { userId, levelId }));
}

/** May this teacher open this module right now? (bd-2448 sequencing.) */
async function checkModuleUnlocked(userId, moduleId) {
  return gate('module-unlocked', () => ask('module-unlocked', { userId, moduleId }));
}

/** May this teacher sit this level's exam — grand quiz or capstone? */
async function checkExamGate(userId, levelOrder, vendorKey = null) {
  return gate('exam-gate', () => ask('exam-gate', { userId, levelOrder, vendorKey }));
}

/**
 * May this teacher sit this level's exam, addressed by level ID?
 *
 * bd-2483 — the portal holds ids, the Flow holds orders. Same rule either way.
 * The bot's `reason` maps 1:1 onto the states the portal renders:
 *   no_exam -> no_quiz | already_passed -> passed | cooldown -> cooldown
 *   incomplete -> courses_incomplete | ok -> ready
 */
async function checkExamGateByLevel(userId, levelId) {
  return gate('exam-gate-by-level', () => ask('exam-gate-by-level', { userId, levelId }));
}

/**
 * The module-quiz verdict, decided by the bot's vendor pass bar.
 *
 * bd-2483 — THROWS on failure rather than denying. A gate can safely default to
 * "no"; a grading verdict cannot default to either answer. Recording a pass we
 * are unsure of hands out unearned progress; recording a fail we are unsure of
 * destroys a teacher's real work. The caller must abort the write instead.
 */
async function getModuleQuizVerdict(moduleId, score, totalQuestions) {
  const data = await ask('module-quiz-verdict', { moduleId, score, totalQuestions });
  return { is_passed: data.is_passed === true, status: data.status, pass_pct: data.pass_pct, achieved_pct: data.achieved_pct };
}

/**
 * The I-SAPS weighted composite for a level: 25/50/25 with per-component bars.
 *
 * Returns `null` when the level is not assessed this way, which is the signal
 * to fall through to the vendor's own rule rather than treat 0 as a fail.
 *
 * DENIES on failure (returns null), because the only consumer is a certificate
 * gate: a lookup failure must read as "cannot confirm", never as a pass.
 */
async function getIsapsLevelGrade(userId, levelId) {
  try {
    const data = await ask('level-grade', { userId, levelId });
    return data && data.grade ? data.grade : null;
  } catch (_) {
    return null;
  }
}

/** The exam's presentation state for a level. Denies on any failure. */
async function getGrandQuizState(userId, levelId) {
  return gate('grand-quiz-state', () => ask('grand-quiz-state', { userId, levelId }));
}

/**
 * The LEVEL-EXAM verdict, decided by the bot's vendor pass bar. bd-2673.
 *
 * THROWS on failure, exactly like getModuleQuizVerdict — see the note there on
 * why a grading verdict has no safe default in either direction.
 */
async function getExamVerdict(levelId, score, totalQuestions) {
  const data = await ask('exam-verdict', { levelId, score, totalQuestions });
  return {
    is_passed: data.is_passed === true,
    status: data.status,
    pass_pct: data.pass_pct,
    achieved_pct: data.achieved_pct,
  };
}

/** One capstone answer is one LLM call; 10 s is a lookup's budget, not a marker's. */
const MARKING_TIMEOUT_MS = 60_000;

/**
 * Mark ONE written capstone answer with the bot's grader. bd-te5lae.
 *
 * The portal called capstone-delivery's scoreAnswer in-process. Its deps() loads the
 * bot's Supabase and LLM clients, which need dotenv and pino, and the portal service
 * cannot resolve either: every portal capstone submit answered 500 on production.
 *
 * THROWS on failure, like getExamVerdict: this is not a gate, and a teacher must never
 * be given a made-up score. The route turns a throw into "nothing recorded, try again".
 *
 * opts.deadline (epoch ms) is the whole paper's marking deadline. Each call's timeout is
 * capped at what is left of it, and once it has passed nothing more is asked: the submit
 * route must answer inside its own budget (dashboard/middleware/timeout.js). axios reads a
 * timeout of 0 as "no timeout", so a spent deadline throws instead of being passed on.
 *
 * A dropped connection (no HTTP answer at all) is retried once inside the deadline.
 * Marking writes nothing on the bot, so asking again is safe. An HTTP failure is the bot's
 * answer and a timeout means the grader is slow: neither is retried.
 */
async function scoreCapstoneAnswer(question, answerText, maxPoints, opts = {}) {
  const body = { question, answerText };
  if (maxPoints !== undefined) body.maxPoints = maxPoints;
  const deadline = Number.isFinite(opts.deadline) ? opts.deadline : null;
  const mark = () => ask('capstone-score', body, { timeout: markingTimeout(deadline) });

  let data;
  try {
    data = await mark();
  } catch (err) {
    if (!isDroppedConnection(err)) throw err;
    data = await mark();
  }
  if (!Number.isFinite(data.score)) {
    throw new Error('training rules API returned no score for capstone-score');
  }
  return { score: data.score, feedback: data.feedback };
}

/** One call's timeout: the marker's own budget, capped by the paper's deadline. */
function markingTimeout(deadline) {
  if (deadline === null) return MARKING_TIMEOUT_MS;
  const left = deadline - Date.now();
  if (left <= 0) {
    throw Object.assign(new Error('capstone marking deadline passed'), { code: 'MARKING_DEADLINE' });
  }
  return Math.min(MARKING_TIMEOUT_MS, left);
}

/** No HTTP answer came back: the connection was reset or dropped under the request. */
function isDroppedConnection(err) {
  if (!err || err.response) return false;
  const message = String(err.message || '');
  return err.code === 'ECONNRESET' || /socket hang up/i.test(message) || /fetch failed/i.test(message);
}

/**
 * Issue the level certificate, if the bot's guard says the level is finished.
 *
 * The portal used to call `issueCertificate` directly the moment an
 * attempt passed, which skipped every completeness check, and no portal route
 * certified a per-module-assessed level at all. Both are decisions, so both
 * belong to the bot. This asks; it does not judge.
 *
 * DENIES on failure rather than throwing, unlike the grading verdicts above,
 * and the asymmetry is deliberate: a marking result has no safe default, but
 * "no certificate yet" is always safe. The teacher's graded attempt is already
 * written by the time this runs, so a failure here costs a certificate that the
 * next pass — or the WhatsApp path — will issue anyway. Losing their paper to a
 * certificate-service hiccup would be the worse trade.
 */
async function certifyLevel({ userId, levelId, attemptId = null, programId = null, moduleId = null }) {
  try {
    const data = await ask('certify-level', { userId, levelId, attemptId, programId, moduleId });
    return {
      issued: data.issued === true,
      certificate_code: data.certificate_code || null,
      level_name: data.level_name || null,
      teacher_name: data.teacher_name || null,
      issued_at: data.issued_at || null,
    };
  } catch (err) {
    return { issued: false, certificate_code: null, level_name: null, teacher_name: null, issued_at: null };
  }
}

/**
 * The module exam, which the portal previously had no concept of.
 *
 * Three asks, all decided by the bot: may she sit it, what is on the paper,
 * and what did it score. No gate, no sampler and no marking live here — the
 * portal had NONE of this before, and adding a local copy would recreate the
 * exact drift this module was built to remove.
 */
/**
 * bd-vej4h — each unit's lock in one course, for the portal list. Display
 * only: on any failure the list renders as before (no locks shown) and the
 * server-side open gate still refuses a locked unit.
 */
async function unitLocks(userId, courseId) {
  try {
    const data = await ask('unit-locks', { userId, courseId });
    return (data && data.locks) || {};
  } catch (_) {
    return {};
  }
}

async function moduleExamGate(userId, courseId) {
  return gate('module-exam-gate', () => ask('module-exam-gate', { userId, courseId }));
}

/** Open or resume the attempt, and get the served paper. Denies on failure. */
async function startModuleExam(userId, courseId, programId = null) {
  try {
    const data = await ask('module-exam-start', { userId, courseId, programId });
    return {
      ok: data.ok === true,
      reason: data.reason || null,
      attempt_id: data.attempt_id || null,
      module_title: data.module_title || null,
      total_questions: data.total_questions || 0,
      questions: Array.isArray(data.questions) ? data.questions : [],
    };
  } catch (err) {
    return { ok: false, reason: 'unavailable', questions: [], total_questions: 0 };
  }
}

/**
 * Autosave one answer mid-paper.
 *
 * DOES NOT THROW, unlike every marking call here — and that difference is the
 * point. A marking verdict has no safe default, so those must throw. A draft
 * save that fails is an inconvenience: the answer is still on her screen. If
 * this threw, a flaky network would interrupt a teacher mid-exam over work
 * that is not actually lost.
 */
async function saveModuleExamDraft(userId, attemptId, draft) {
  try {
    const data = await ask('module-exam-draft', { userId, attemptId, ...draft });
    return data && data.ok === true;
  } catch (_) {
    return false;
  }
}

/** The answers already saved, so resuming shows the teacher's own work. */
async function loadModuleExamDraft(userId, attemptId) {
  try {
    const data = await ask('module-exam-draft-load', { userId, attemptId });
    return Array.isArray(data?.answers) ? data.answers : [];
  } catch (_) {
    return [];
  }
}

/**
 * Submit the paper. THROWS on failure, like the other marking calls and for
 * the same reason: a marking result has no safe default in either direction,
 * so the caller must abandon the write rather than record a pass or a fail it
 * cannot justify.
 */
async function submitModuleExam(userId, attemptId, answers) {
  const data = await ask('module-exam-submit', { userId, attemptId, answers });
  return {
    attempt: data.attempt || null,
    crq_pending: data.crq_pending === true,
    certificate: data.certificate || null,
    // bd-2exhl — the verdict the teacher can be told at submit: 'failed' (MCQs
    // short) or 'pending_review' (MCQs cleared, written answer being graded).
    outcome: data.outcome || null,
    mcq_correct: Number.isFinite(data.mcq_correct) ? data.mcq_correct : null,
    mcq_served: Number.isFinite(data.mcq_served) ? data.mcq_served : null,
    already_submitted: data.already_submitted === true,
  };
}

/**
 * bd-2exhl — her submitted sittings of one module exam, newest first, for
 * review. Best-effort: an empty list only hides the review, it never blocks.
 */
async function moduleExamAttempts(userId, courseId) {
  try {
    const data = await ask('module-exam-attempts', { userId, courseId });
    return Array.isArray(data?.attempts) ? data.attempts : [];
  } catch (_) {
    return [];
  }
}

/**
 * Mark a submitted paper. bd-2673.
 *
 * The portal used to do this itself, twice — once for module quizzes and once
 * for level exams — with its own copy of the multi-answer set rule. Both copies
 * agreed with the bot by coincidence. Now there is one implementation and the
 * portal is a renderer.
 *
 * THROWS on failure, like getModuleQuizVerdict and for the same reason: a
 * marking result has no safe default in either direction. Handing out an
 * unmarked pass invents progress; recording an unmarked fail destroys real
 * work. The caller must abandon the write and let the teacher retry.
 */
async function markPaper(questions, answers) {
  const data = await ask('mark-paper', { questions, answers });
  return {
    graded: Array.isArray(data.graded) ? data.graded : [],
    score: Number(data.score) || 0,
    total_questions: Number(data.total_questions) || 0,
    has_unknown_question: data.has_unknown_question === true,
    has_duplicate_answer: data.has_duplicate_answer === true,
  };
}

/**
 * Which questions this attempt is served, and in which option order.
 *
 * THROWS on failure. Serving fewer questions than the bot would, or a different
 * option order, means the two surfaces are running different exams — and the
 * caption quotes the served count, so a silent fallback would also misreport
 * the paper's length to the teacher.
 */
async function servePaper(questions, { attemptId, isModuleQuiz, vendor } = {}) {
  const data = await ask('serve-paper', { questions, attemptId, isModuleQuiz, vendor });
  return {
    questions: Array.isArray(data.questions) ? data.questions : [],
    total_served: Number(data.total_served) || 0,
  };
}

module.exports = {
  unitLocks,
  getLevelStates,
  markPaper,
  servePaper,
  getExamVerdict,
  scoreCapstoneAnswer,
  checkLevelUnlocked,
  checkModuleUnlocked,
  checkExamGate,
  checkExamGateByLevel,
  certifyLevel,
  moduleExamGate,
  startModuleExam,
  submitModuleExam,
  moduleExamAttempts,
  saveModuleExamDraft,
  loadModuleExamDraft,
  getModuleQuizVerdict,
  getGrandQuizState,
  getIsapsLevelGrade,
  UNAVAILABLE,
};
