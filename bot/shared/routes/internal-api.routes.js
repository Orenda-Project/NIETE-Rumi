/**
 * Internal service-to-service API.
 *
 * Mounted at /api/internal. Callers are other services in the same deployment
 * (today: the portal/dashboard), authenticated with a shared secret in
 * `x-api-key`. Never exposed to teachers, never called from a browser.
 *
 * bd-2461 — why the LP enqueue lives here rather than in the portal.
 *
 * The portal used to enqueue by requiring the bot's queue service directly:
 *
 *     require('../../bot/shared/services/lesson-plan-queue.service')
 *
 * That throws inside the dashboard process. The queue driver does
 * `require('aws-sdk')` (the v2 SDK, a dependency of bot/) and the dashboard
 * only carries the v3 `@aws-sdk/*` packages — different package names, so the
 * module simply isn't there. The require sat in a bare `catch (_) {}`, so it
 * degraded silently to writing a `pending` row that nothing consumes, while
 * still answering the browser `queued: true`. Twenty-one orphan rows built up
 * over two days before anyone noticed.
 *
 * The fix isn't to give the dashboard queue powers — that means either
 * shipping a deprecated monolithic SDK into it, or writing a second producer
 * that has to keep its job envelope in step with the bot's forever. It's to
 * stop it needing them. The enqueue stays here, in the process where aws-sdk
 * and SQS_QUEUE_URL already exist, and the portal asks over HTTP.
 *
 * This is an existing pattern: password-reset already calls
 * POST /api/internal/send-password-reset the same way, and MAIN_BOT_URL +
 * INTERNAL_API_KEY are already provisioned on the portal service.
 */
const express = require('express');
const { logToFile, logError } = require('../utils/logger');
const { clampLanguage } = require('../config/ux-strings');
const { requireInternalKey } = require('../middleware/require-internal-key');
// Out of the doc comment above, where #913 first put it: inside /* */ this line never ran and
// POST /training/bands/state threw "teacherLevelOf is not defined" for every teacher (15 Sep 2026).
const { teacherLevelOf } = require('../utils/teacher-level');

const router = express.Router();

/**
 * POST /api/internal/queue-lesson-plan
 *
 * Queue a grounded lesson-plan render (a curriculum_lp_ast row laid out via
 * Gamma). Delegates to the SAME createAndQueueGrounded the bot's own handlers
 * use, so there is exactly one definition of the job envelope.
 *
 * Body   { userId, phoneNumber, sourceLpUuid, topic, chapterTitle?, language? }
 * Auth   x-api-key: INTERNAL_API_KEY
 * Errors 400 (missing userId/sourceLpUuid), 401 (bad key), 502 (queue failed)
 * Ok     202 { success: true, requestId }
 */
router.post('/queue-lesson-plan', requireInternalKey, async (req, res) => {
  const { userId, phoneNumber, sourceLpUuid, topic, chapterTitle } = req.body || {};
  const language = clampLanguage(String((req.body && req.body.language) || 'en').toLowerCase());

  if (!userId || !sourceLpUuid) {
    return res.status(400).json({ success: false, error: 'userId and sourceLpUuid are required' });
  }

  try {
    const LessonPlanQueueService = require('../services/lesson-plan-queue.service');
    const requestId = await LessonPlanQueueService.createAndQueueGrounded({
      userId,
      phoneNumber,
      sourceLpUuid,
      topic,
      chapterTitle: chapterTitle || null,
      language,
      // The portal's door: its lifecycle row (when switched on) says where she asked.
      channel: 'portal',
    });
    logToFile('🧾 Grounded LP queued via internal API', { requestId, sourceLpUuid, userId, language });
    return res.status(202).json({ success: true, requestId, language });
  } catch (error) {
    // Loudly. The bug this endpoint replaces was invisible precisely because a
    // failed enqueue still read as success to the caller.
    logToFile('❌ Internal API failed to queue grounded LP', {
      userId, sourceLpUuid, error: error?.message,
    });
    return res.status(502).json({ success: false, error: 'Failed to queue lesson plan' });
  }
});

/* ------------------------------------------------------------------------- *
 * bd-2479 — the training DECISION layer.
 *
 * The portal reimplemented the bot's training rules in its own process and the
 * copies rotted. Found live 2026-08-02, while the portal's own comments still
 * claimed parity ("mirror the WhatsApp endpoint's rule exactly"):
 *
 *   - a capstone pass did not count as a level pass, so the first Beacon House
 *     certificate ever issued was invisible to the portal;
 *   - "ready for exam" still used the pre-bd-2447 ">=1 module per course"
 *     proxy, a fix we had already announced as shipped;
 *   - a missing vendor row defaulted to chain-locked on one surface and
 *     unlocked on the other;
 *   - the module-order gate (bd-2448) did not exist on the portal at all.
 *
 * These routes add NO logic. Each one delegates to the function the bot's own
 * Flow already calls, and passes the answer back untouched. That is the whole
 * point: a rule that exists in one place cannot drift from itself.
 *
 * Every handler requires the domain module lazily, matching the enqueue route
 * above and keeping this router cheap to load.
 * ------------------------------------------------------------------------- */

/** Coerce a body value to a finite number, or null. Rejects '' and undefined. */
function num(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * A K-5 chapter key: a number, or a GB English review chapter 'R1'..'R999' (bd-97daxo.5). Anything else is null,
 * so the route answers 400 exactly as it did for a non-number.
 */
function chapterKey(value) {
  const n = num(value);
  if (n !== null) return n;
  const s = String(value == null ? '' : value).trim();
  return /^R\d{1,3}$/i.test(s) ? s.toUpperCase() : null;
}

/**
 * The books the portal SESSION's teacher (body.userId) has — her region's list (bd-97daxo.4) — as trailing
 * arguments for a K-5 browse call. None for an ICT teacher or a call with no userId, so that call is the one
 * it always was.
 */
async function shelfArgs(body) {
  const userId = typeof (body && body.userId) === 'string' ? body.userId.trim() : '';
  if (!userId) return [];
  const keys = await require('../services/teacher-books.service').bookKeysForUser(userId);
  return Array.isArray(keys) ? [keys] : [];
}

/**
 * The curriculum of the teacher a portal call is for (bd-97daxo.4/.5): her registry region's
 * books, else ICT's. `body.userId` is the portal SESSION's teacher, as on every route here. No
 * userId (an older portal build) or any failure is ICT — exactly the book the route served before.
 */
async function teacherCurriculum(body) {
  const userId = String((body && body.userId) || '').trim();
  if (!userId) return 'ict';
  return require('../services/book-curriculum.service').curriculumForUser(userId);
}

/** A browse service's trailing options for that curriculum: none for ICT, so its call is unchanged. */
const curriculumArgs = (curriculum) => (curriculum && curriculum !== 'ict' ? [{ curriculum }] : []);

/**
 * Wrap a training handler with the two things every one of them needs:
 * lazy module resolution, and fail-CLOSED error handling.
 *
 * Failing closed matters more here than in most places. These endpoints answer
 * "is this locked?", and an error that reads as `ok: true` turns a gate into a
 * doorway — the exact bug class bd-2452 fixed on the bot, where a level
 * rendered "🔒 Locked" and started anyway when tapped. On a throw we send 5xx
 * with no `ok` field at all, so a caller cannot mistake failure for permission.
 */
const TRAINING_SLOW_MS = 2_000;

function trainingRoute(name, handler) {
  return async (req, res) => {
    // q586 — the portal gives up at 10 s; a slow handler here must say so, or a slow bot
    // cannot be told apart from a request that never arrived.
    const started = Date.now();
    try {
      const Training = require('./teacher-training-endpoint');
      return await handler(Training, req, res);
    } catch (error) {
      // Answer the failure first: a logger fault must never turn it into a 200.
      res.status(500).json({ success: false, error: 'Training lookup failed' });
      logError('Internal training API failed', { route: name, error: error?.message });
      return undefined;
    } finally {
      const ms = Date.now() - started;
      if (ms >= TRAINING_SLOW_MS) {
        try { logToFile('Internal training API slow', { route: name, ms }); } catch (_) { /* never breaks a reply */ }
      }
    }
  };
}

/**
 * POST /api/internal/training/level-states
 * Body { userId } → { success, levels: [...] }
 *
 * The whole level catalogue with per-level state, exactly as the WhatsApp Flow
 * renders it: locked / certified / ready_for_quiz / in_progress / not_started.
 */
router.post('/training/level-states', requireInternalKey, trainingRoute('level-states', async (Training, req, res) => {
  const { userId } = req.body || {};
  if (!userId) return res.status(400).json({ success: false, error: 'userId is required' });

  const levels = await Training.loadVisibleLevelsWithProgress(userId);
  return res.json({ success: true, levels: levels || [] });
}));

/**
 * POST /api/internal/training/level-unlocked
 * Body { userId, levelId } → { success, ok, status?, message?, previous_level_order? }
 */
router.post('/training/level-unlocked', requireInternalKey, trainingRoute('level-unlocked', async (Training, req, res) => {
  const { userId } = req.body || {};
  const levelId = num((req.body || {}).levelId);
  if (!userId) return res.status(400).json({ success: false, error: 'userId is required' });
  if (levelId === null) return res.status(400).json({ success: false, error: 'levelId is required' });

  const gate = await Training.checkLevelUnlocked(userId, levelId);
  return res.json({ success: true, ...gate });
}));

/**
 * POST /api/internal/training/module-unlocked
 * Body { userId, moduleId } → { success, ok, message? }
 *
 * bd-2448's sequencing rule — exactly one unpassed module is open at a time.
 * The portal has never had this gate.
 */
router.post('/training/module-unlocked', requireInternalKey, trainingRoute('module-unlocked', async (Training, req, res) => {
  const { userId } = req.body || {};
  const moduleId = num((req.body || {}).moduleId);
  if (!userId) return res.status(400).json({ success: false, error: 'userId is required' });
  if (moduleId === null) return res.status(400).json({ success: false, error: 'moduleId is required' });

  const gate = await Training.checkModuleUnlocked(userId, moduleId);
  return res.json({ success: true, ...gate });
}));

/**
 * POST /api/internal/training/exam-gate
 * Body { userId, levelOrder, vendorKey? } → { success, ok, reason?, message?, level? }
 *
 * The single precondition check for sitting a level exam — grand quiz or
 * capstone. `vendorKey` is passed through as null when absent rather than
 * defaulted here; what a missing scope means is the domain's call, not the
 * wire's.
 */
router.post('/training/exam-gate', requireInternalKey, trainingRoute('exam-gate', async (Training, req, res) => {
  const { userId, vendorKey } = req.body || {};
  const levelOrder = num((req.body || {}).levelOrder);
  if (!userId) return res.status(400).json({ success: false, error: 'userId is required' });
  if (levelOrder === null) return res.status(400).json({ success: false, error: 'levelOrder is required' });

  const gate = await Training.assertCanStartGrandQuiz(userId, levelOrder, vendorKey || null);
  return res.json({ success: true, ...gate });
}));

/**
 * POST /api/internal/training/exam-gate-by-level
 * Body { userId, levelId } -> { success, ok, reason?, message?, level? }
 *
 * bd-2483 — the same gate, keyed the way the portal addresses levels. The Flow
 * holds a level order; the portal holds an id. One rule, two ways in.
 */
router.post('/training/exam-gate-by-level', requireInternalKey, trainingRoute('exam-gate-by-level', async (Training, req, res) => {
  const { userId } = req.body || {};
  const levelId = num((req.body || {}).levelId);
  if (!userId) return res.status(400).json({ success: false, error: 'userId is required' });
  if (levelId === null) return res.status(400).json({ success: false, error: 'levelId is required' });

  const gate = await Training.assertCanStartExamForLevel(userId, levelId);
  // bd-2393 — the portal hardcoded pass_mark_pct: 100 in what it showed
  // teachers. The real bar is per vendor (NIETE 80, Beacon House 70), and that
  // fix shipped on WhatsApp only. Send the real number so the portal cannot
  // invent one.
  const QuizDelivery = require('../services/training/quiz-delivery.service');
  const passPct = await QuizDelivery.getVendorPassingPctByLevel(levelId, 'exam');
  return res.json({ success: true, pass_pct: passPct, ...gate });
}));

/**
 * POST /api/internal/training/grand-quiz-state
 * Body { userId, levelId } → { success, ...state }
 *
 * The exam's presentation state (badge, body, caption, CTA) alongside its
 * availability, resolved by LEVEL so Beacon House capstones resolve too.
 */
router.post('/training/grand-quiz-state', requireInternalKey, trainingRoute('grand-quiz-state', async (Training, req, res) => {
  const { userId } = req.body || {};
  const levelId = num((req.body || {}).levelId);
  if (!userId) return res.status(400).json({ success: false, error: 'userId is required' });
  if (levelId === null) return res.status(400).json({ success: false, error: 'levelId is required' });

  const state = await Training.loadGrandQuizState(userId, levelId);
  return res.json({ success: true, ...(state || {}) });
}));

/**
 * POST /api/internal/training/module-quiz-verdict
 * Body { moduleId, score, totalQuestions } -> { success, is_passed, status, pass_pct, achieved_pct }
 *
 * bd-2483 — the portal graded module quizzes with `score === total` and wrote
 * status 'passed' whatever happened. The bar is per vendor
 * (module_passing_pct), and a failure must record as one.
 */
router.post('/training/module-quiz-verdict', requireInternalKey, async (req, res) => {
  const moduleId = num((req.body || {}).moduleId);
  const score = num((req.body || {}).score);
  const totalQuestions = num((req.body || {}).totalQuestions);
  if (moduleId === null) return res.status(400).json({ success: false, error: 'moduleId is required' });
  if (score === null) return res.status(400).json({ success: false, error: 'score is required' });
  if (totalQuestions === null) return res.status(400).json({ success: false, error: 'totalQuestions is required' });

  try {
    const QuizDelivery = require('../services/training/quiz-delivery.service');
    const verdict = await QuizDelivery.decideModuleQuizPass(moduleId, score, totalQuestions);
    return res.json({ success: true, ...verdict });
  } catch (error) {
    // Fail CLOSED: never let a lookup failure read as a pass.
    // Answer the failure first: a logger fault must never turn it into a 200.
    res.status(500).json({ success: false, error: 'Grading lookup failed' });
    logError('Internal training API failed', { route: 'module-quiz-verdict', error: error?.message });
    return undefined;
  }
});

/**
 * POST /api/internal/training/exam-verdict
 * Body { levelId, score, totalQuestions } -> { success, is_passed, status, pass_pct, achieved_pct }
 *
 * bd-2673 — the level-exam twin of module-quiz-verdict. The portal used to read
 * training_vendors.passing_pct itself and do the percentage comparison inline,
 * defaulting to a hardcoded 100. bd-2393 had already fixed that same line once.
 */
router.post('/training/exam-verdict', requireInternalKey, async (req, res) => {
  const levelId = num((req.body || {}).levelId);
  const score = num((req.body || {}).score);
  const totalQuestions = num((req.body || {}).totalQuestions);
  if (levelId === null) return res.status(400).json({ success: false, error: 'levelId is required' });
  if (score === null) return res.status(400).json({ success: false, error: 'score is required' });
  if (totalQuestions === null) return res.status(400).json({ success: false, error: 'totalQuestions is required' });

  try {
    const QuizDelivery = require('../services/training/quiz-delivery.service');
    const verdict = await QuizDelivery.decideExamPass(levelId, score, totalQuestions);
    return res.json({ success: true, ...verdict });
  } catch (error) {
    // Fail CLOSED: never let a lookup failure read as a pass.
    // Answer the failure first: a logger fault must never turn it into a 200.
    res.status(500).json({ success: false, error: 'Grading lookup failed' });
    logError('Internal training API failed', { route: 'exam-verdict', error: error?.message });
    return undefined;
  }
});

/**
 * POST /api/internal/training/capstone-score
 * Body { question: { id, question_text }, answerText, maxPoints? } -> { success, score, feedback }
 * The rubric is read from training_questions by id (bd-rxwtrd); a sent one is ignored.
 *
 * bd-te5lae — marks ONE written capstone answer with the bot's own grader, the same
 * scoreAnswer WhatsApp uses. The portal called scoreAnswer in-process, and its deps()
 * loads the bot's Supabase and LLM clients, which need dotenv and pino: the portal
 * service cannot resolve either, so every portal capstone submit answered 500.
 */
router.post('/training/capstone-score', requireInternalKey, async (req, res) => {
  const { question, answerText, maxPoints } = req.body || {};
  const text = question && typeof question.question_text === 'string' ? question.question_text.trim() : '';
  if (!text) return res.status(400).json({ success: false, error: 'question.question_text is required' });
  if (typeof answerText !== 'string' || !answerText.trim()) {
    return res.status(400).json({ success: false, error: 'answerText is required' });
  }

  try {
    const Capstone = require('../services/training/capstone-delivery.service');
    // bd-rxwtrd — the rubric comes from the question's own row, read here at marking
    // time: the portal never selects it (bd-bos0ki keeps it out of every client path),
    // and a caller-sent rubric is never trusted.
    const { rubric: _ignored, ...asked } = question;
    const { loadQuestionForGrading } = require('../services/training/quiz-delivery.service');
    const graded = await loadQuestionForGrading(asked);
    const { score, feedback } = await Capstone.scoreAnswer(graded, answerText, maxPoints);
    return res.json({ success: true, score, feedback });
  } catch (error) {
    // Fail CLOSED: no score at all, never a made-up one.
    // Answer the failure first: a logger fault must never turn it into a 200.
    res.status(500).json({ success: false, error: 'Marking failed' });
    logError('Internal training API failed', { route: 'capstone-score', error: error?.message });
    return undefined;
  }
});

/**
 * POST /api/internal/training/certify-level
 * Body { userId, levelId, attemptId?, programId?, moduleId? }
 *   -> { success, issued, certificate_code?, level_name?, teacher_name?, pdf_r2_key? }
 *
 * The portal's only way to certify a level.
 *
 * Before this, `dashboard/routes/portal.routes.js` called `issueCertificate`
 * DIRECTLY the moment an attempt passed, from the capstone and grand-quiz
 * routes. That skips every completeness check: it is the portal's copy of
 * the WhatsApp bug where a single pass minted a certificate without asking whether
 * the units were finished or the per-module exams passed. And no portal route
 * certified a per-module-assessed level at all, so an I-SAPS teacher who
 * finished everything was certified by nothing (WhatsApp had the same gap).
 *
 * The guard is `maybeIssueQuizScoreCertificate`, unchanged and shared — the
 * portal gets the SAME decision WhatsApp gets, which is the whole point of
 * this internal API. `levelId` is accepted because a module-exam attempt
 * carries training_module_id = NULL; passing that null is what made
 * the guard bail on its first lookup.
 *
 * Idempotent: the guard refuses a second certificate for a (user, level), so a
 * retry or a double submit cannot mint two.
 */
/**
 * POST /api/internal/training/level-grade
 * Body { userId, levelId } -> { success, grade }
 *
 * The I-SAPS weighted composite: formative 25 / MCQ 50 / CRQ 25, each with its
 * own bar (50 / 60 / 50) that must be cleared independently. Returns the
 * per-component detail so the portal can TELL A TEACHER WHAT IS MISSING rather
 * than only that she is short.
 *
 * `grade: null` means the level is not assessed this way (no per-module
 * exams). Beacon House and Oxbridge must fall through to their own rule, not
 * be graded 0 by a model that does not describe them.
 *
 * Lives here, not in the portal, for a reason already learned once: the portal's previous
 * local copies of training rules all drifted while their comments claimed
 * parity. One implementation, two callers.
 */
router.post('/training/level-grade', requireInternalKey, async (req, res) => {
  const body = req.body || {};
  const { userId } = body;
  const levelId = num(body.levelId);
  if (!userId) return res.status(400).json({ success: false, error: 'userId is required' });
  if (levelId === null) return res.status(400).json({ success: false, error: 'levelId is required' });

  try {
    const supabase = require('../config/supabase');
    const { gradeLevelForUser } = require('../services/training/isaps-level-grade.service');
    const grade = await gradeLevelForUser(supabase, { userId, levelId });
    return res.json({ success: true, grade });
  } catch (error) {
    // Fail CLOSED, like certify-level: a lookup failure must never read as a
    // pass. The caller renders "we could not check just now".
    logError('Internal training API failed', { route: 'level-grade', error: error?.message });
    return res.status(500).json({ success: false, error: 'Grading failed' });
  }
});

router.post('/training/certify-level', requireInternalKey, async (req, res) => {
  const body = req.body || {};
  const { userId } = body;
  const levelId = num(body.levelId);
  if (!userId) return res.status(400).json({ success: false, error: 'userId is required' });
  if (levelId === null) return res.status(400).json({ success: false, error: 'levelId is required' });

  try {
    const supabase = require('../config/supabase');
    const { maybeIssueQuizScoreCertificate } = require('../services/training/certificate.service');
    const result = await maybeIssueQuizScoreCertificate(supabase, {
      userId,
      levelId,
      // Optional: the quick-check path still has a module, and passing it
      // changes nothing when levelId is supplied.
      moduleId: body.moduleId === undefined ? null : body.moduleId,
      attemptId: body.attemptId || null,
      programId: body.programId || null,
    });
    return res.json({ success: true, ...result });
  } catch (error) {
    // Fail CLOSED: a lookup failure must read as "not certified", never as a
    // certificate. The caller's own write (the graded attempt) is already
    // committed by this point and is not affected.
    logError('Internal training API failed', { route: 'certify-level', error: error?.message });
    return res.status(500).json({ success: false, error: 'Certification failed' });
  }
});

/**
 * POST /api/internal/training/module-exam-gate
 * Body { userId, courseId } -> { success, ok, body, caption, cta, module_no }
 *
 * May this teacher sit this module's exam, and what should the
 * screen say about it?
 *
 * The portal had no concept of a module exam at all: `source_quiz_id` appears
 * nowhere in its routes, so an I-SAPS teacher could finish all 54 units there
 * and never reach a summative assessment. This is the gate WhatsApp already
 * asks (`loadModuleExamSlot`), exposed so both surfaces answer identically —
 * re-deriving it portal-side is precisely the drift that was removed once already.
 */
/**
 * POST /api/internal/training/unit-locks
 * Body { userId, courseId } -> { success, locks: { [unitId]: 'passed'|'next'|'locked' } }
 *
 * bd-vej4h — the portal lists one course's units and must show which are
 * locked without re-deriving the rule (one implementation, the bot's). This is the same
 * loadModulesWithProgress → annotateModuleLocks the bot's own gate uses.
 */
router.post('/training/unit-locks', requireInternalKey, async (req, res) => {
  const { userId } = req.body || {};
  const courseId = num((req.body || {}).courseId);
  if (!userId) return res.status(400).json({ success: false, error: 'userId is required' });
  if (courseId === null) return res.status(400).json({ success: false, error: 'courseId is required' });
  try {
    const supabase = require('../config/supabase');
    const { data: course } = await supabase
      .from('training_courses').select('id, level_id').eq('id', courseId).maybeSingle();
    if (!course || !course.level_id) return res.json({ success: true, locks: {} });
    const { loadModulesWithProgress, unitLocksForCourse } = require('./teacher-training-endpoint');
    const mods = await loadModulesWithProgress(userId, course.level_id);
    return res.json({ success: true, locks: unitLocksForCourse(mods, courseId) });
  } catch (error) {
    logError('Internal training API failed', { route: 'unit-locks', error: error?.message });
    return res.status(500).json({ success: false, error: 'Unit lock lookup failed' });
  }
});

router.post('/training/module-exam-gate', requireInternalKey, async (req, res) => {
  const { userId } = req.body || {};
  const courseId = num((req.body || {}).courseId);
  if (!userId) return res.status(400).json({ success: false, error: 'userId is required' });
  if (courseId === null) return res.status(400).json({ success: false, error: 'courseId is required' });

  try {
    const supabase = require('../config/supabase');
    const { data: course } = await supabase
      .from('training_courses').select('id, title, level_id').eq('id', courseId).maybeSingle();
    if (!course || !course.level_id) {
      return res.json({ success: true, ok: false, body: 'That module is not available.', cta: '', caption: '' });
    }
    const {
      loadModulesWithProgress, loadModuleExamSlot,
    } = require('./teacher-training-endpoint');
    const mods = await loadModulesWithProgress(userId, course.level_id);
    const slot = await loadModuleExamSlot(userId, course.level_id, courseId, mods);
    const m = /Module (\d+)/.exec(course.title || '');
    return res.json({
      success: true,
      ok: !!(slot && slot.ok),
      body: (slot && slot.body) || '',
      caption: (slot && slot.caption) || '',
      cta: (slot && slot.cta) || '',
      module_no: m ? parseInt(m[1], 10) : null,
      level_id: course.level_id,
    });
  } catch (error) {
    // Fail CLOSED: a gate that cannot be read is a gate that stays shut.
    logError('Internal training API failed', { route: 'module-exam-gate', error: error?.message });
    return res.status(500).json({ success: false, error: 'Exam gate lookup failed' });
  }
});

/**
 * POST /api/internal/training/module-exam-start
 * Body { userId, courseId, programId } -> { success, attempt_id, total_questions, questions[] }
 *
 * Opens (or RESUMES) the attempt and returns the served paper.
 *
 * The paper is 2 MCQs + 1 CRQ sampled from the module's bank and seeded on the
 * attempt id, so a teacher who reloads the page gets the same paper
 * rather than a fresh draw. Resuming rather than starting a second attempt is
 * the same rule WhatsApp follows.
 */
router.post('/training/module-exam-start', requireInternalKey, async (req, res) => {
  const { userId } = req.body || {};
  const courseId = num((req.body || {}).courseId);
  if (!userId) return res.status(400).json({ success: false, error: 'userId is required' });
  if (courseId === null) return res.status(400).json({ success: false, error: 'courseId is required' });

  try {
    const supabase = require('../config/supabase');
    const QuizDelivery = require('../services/training/quiz-delivery.service');
    const out = await QuizDelivery.openModuleExamAttempt({
      userId, courseId, programId: (req.body || {}).programId || null,
    });
    if (!out || !out.ok) {
      return res.json({ success: true, ok: false, reason: (out && out.reason) || 'unavailable' });
    }
    return res.json({ success: true, ok: true, ...out });
  } catch (error) {
    logError('Internal training API failed', { route: 'module-exam-start', error: error?.message });
    return res.status(500).json({ success: false, error: 'Could not start the module exam' });
  }
});

/**
 * POST /api/internal/training/module-exam-submit
 * Body { userId, attemptId, answers:[{question_id, chosen_option?, answer_text?}] }
 *   -> { success, attempt:{...}, certificate?:{...}, crq_pending:boolean }
 *
 * Marks the paper and decides the level.
 *
 * MCQs are marked against the stored key. The CRQ is marked by the SAME grader
 * WhatsApp uses (capstone-delivery.scoreAnswer, an LLM call against the
 * vendor's points scale), because a teacher must not get a different score for
 * the same words depending on which surface she used.
 *
 * THE CRQ IS MARKED IN THE BACKGROUND (operator decision). The attempt and
 * every answer row are committed first and the response returns immediately
 * with `crq_pending: true`; the rubric score lands when the model replies. A
 * ~10s LLM call — or a failing one — must never be the reason a teacher's
 * written answer is lost.
 *
 * Certification runs afterwards through the shared guard, so finishing the
 * last module on the portal certifies the level exactly as it does on WhatsApp.
 */
/**
 * POST /api/internal/training/module-exam-draft
 * Body { userId, attemptId, questionId, questionIndex, chosenOption?, answerText? }
 *   -> { success, ok, reason? }
 *
 * Save one answer mid-paper. Never grades, never marks.
 *
 * Called on every answer change, so it must be cheap and must never throw at
 * the caller: a failed autosave degrades to "unsaved", it does not interrupt
 * a teacher mid-exam.
 */
router.post('/training/module-exam-draft', requireInternalKey, async (req, res) => {
  const b = req.body || {};
  if (!b.userId) return res.status(400).json({ success: false, error: 'userId is required' });
  if (!b.attemptId) return res.status(400).json({ success: false, error: 'attemptId is required' });
  if (num(b.questionId) === null) return res.status(400).json({ success: false, error: 'questionId is required' });
  if (num(b.questionIndex) === null) return res.status(400).json({ success: false, error: 'questionIndex is required' });

  try {
    const QuizDelivery = require('../services/training/quiz-delivery.service');
    const out = await QuizDelivery.saveModuleExamDraft({
      userId: b.userId,
      attemptId: b.attemptId,
      questionId: num(b.questionId),
      questionIndex: num(b.questionIndex),
      chosenOption: b.chosenOption ?? null,
      answerText: b.answerText ?? null,
    });
    return res.json({ success: true, ...out });
  } catch (error) {
    logError('Internal training API failed', { route: 'module-exam-draft', error: error?.message });
    return res.status(500).json({ success: false, error: 'Draft save failed' });
  }
});

/**
 * POST /api/internal/training/module-exam-draft-load
 * Body { userId, attemptId } -> { success, ok, answers[] }
 *
 * What the teacher has already answered, so resuming shows their own work.
 */
router.post('/training/module-exam-draft-load', requireInternalKey, async (req, res) => {
  const b = req.body || {};
  if (!b.userId) return res.status(400).json({ success: false, error: 'userId is required' });
  if (!b.attemptId) return res.status(400).json({ success: false, error: 'attemptId is required' });
  try {
    const QuizDelivery = require('../services/training/quiz-delivery.service');
    const out = await QuizDelivery.loadModuleExamDraft({ userId: b.userId, attemptId: b.attemptId });
    return res.json({ success: true, ...out });
  } catch (error) {
    logError('Internal training API failed', { route: 'module-exam-draft-load', error: error?.message });
    return res.status(500).json({ success: false, error: 'Draft load failed' });
  }
});

/**
 * POST /api/internal/training/module-exam-attempts
 * Body { userId, courseId } -> { success, ok, attempts[] }
 *
 * bd-2exhl — her submitted sittings of one module exam, newest first, with
 * what she answered. While written-answer results are held this carries no
 * answer key, no per-question right/wrong and no written mark.
 */
router.post('/training/module-exam-attempts', requireInternalKey, async (req, res) => {
  const b = req.body || {};
  if (!b.userId) return res.status(400).json({ success: false, error: 'userId is required' });
  if (num(b.courseId) === null) return res.status(400).json({ success: false, error: 'courseId is required' });
  try {
    const QuizDelivery = require('../services/training/quiz-delivery.service');
    const out = await QuizDelivery.moduleExamAttempts({ userId: b.userId, courseId: num(b.courseId) });
    return res.json({ success: true, ...out });
  } catch (error) {
    logError('Internal training API failed', { route: 'module-exam-attempts', error: error?.message });
    return res.status(500).json({ success: false, error: 'Could not load exam attempts' });
  }
});

router.post('/training/module-exam-submit', requireInternalKey, async (req, res) => {
  const { userId, attemptId } = req.body || {};
  const answers = Array.isArray((req.body || {}).answers) ? req.body.answers : null;
  if (!userId) return res.status(400).json({ success: false, error: 'userId is required' });
  if (!attemptId) return res.status(400).json({ success: false, error: 'attemptId is required' });
  if (!answers) return res.status(400).json({ success: false, error: 'answers[] is required' });

  try {
    const QuizDelivery = require('../services/training/quiz-delivery.service');
    const out = await QuizDelivery.submitModuleExamPaper({ userId, attemptId, answers });
    return res.json({ success: true, ...out });
  } catch (error) {
    // THROWS rather than denying: a marking result has no safe default in
    // either direction, and the caller must abandon the write instead of
    // recording a pass or a fail it cannot justify.
    logError('Internal training API failed', { route: 'module-exam-submit', error: error?.message });
    return res.status(500).json({ success: false, error: 'Could not mark the paper' });
  }
});

/**
 * POST /api/internal/training/mark-paper
 * Body { questions:[{id, correct_option, order_index}], answers:[{question_id, chosen_option}] }
 *   → { success, graded, score, total_questions, has_unknown_question, has_duplicate_answer }
 *
 * bd-2673 — "which answer is correct" used to exist three times: inline in
 * quiz-delivery.service.js and twice in the portal's route file (once for the
 * module quiz, once for the level exam). All three agreed by coincidence, and
 * the portal's comment claimed "identical comparator to the WhatsApp writer" —
 * the same claim the four rules listed at the top of this section were making
 * while they drifted.
 *
 * Pure arithmetic over the body: no DB read, no session, no identity. The PASS
 * decision is deliberately NOT here — that needs the vendor's bar and lives in
 * module-quiz-verdict / the exam gate. Marking is arithmetic, passing is policy.
 */
router.post('/training/mark-paper', requireInternalKey, async (req, res) => {
  const { questions, answers } = req.body || {};
  if (!Array.isArray(questions)) return res.status(400).json({ success: false, error: 'questions[] is required' });
  if (!Array.isArray(answers)) return res.status(400).json({ success: false, error: 'answers[] is required' });

  try {
    const { markPaper } = require('../services/training/paper-marking.service');
    return res.json({ success: true, ...markPaper({ questions, answers }) });
  } catch (error) {
    // Fail CLOSED: an unmarked paper must never read as a scored one.
    // Answer the failure first: a logger fault must never turn it into a 200.
    res.status(500).json({ success: false, error: 'Marking failed' });
    logError('Internal training API failed', { route: 'mark-paper', error: error?.message });
    return undefined;
  }
});

/**
 * POST /api/internal/training/serve-paper
 * Body { questions:[...], attemptId, isModuleQuiz, vendor:{module_quiz_strategy,
 *        exam_question_cap, shuffle_options} }
 *   → { success, questions: [{ id, display_order }], total_served }
 *
 * Which questions this attempt gets, and in which option order. Both surfaces
 * must serve the SAME paper: the caption has to quote the served count rather
 * than the bank size, and a shuffled option order has to be stable for the
 * attempt or a teacher's stored canonical index stops meaning what they tapped.
 *
 * Deterministic — seeded on attemptId — so asking twice for the same attempt
 * returns the same paper. That is what makes it safe to call from a stateless
 * portal request.
 */
router.post('/training/serve-paper', requireInternalKey, async (req, res) => {
  const { questions, attemptId, isModuleQuiz, vendor } = req.body || {};
  if (!Array.isArray(questions)) return res.status(400).json({ success: false, error: 'questions[] is required' });
  if (!attemptId) return res.status(400).json({ success: false, error: 'attemptId is required' });

  try {
    const Serving = require('../services/training/quiz-serving.service');
    // bd-arghnv.3 — a blank-stem question is never served. The selector drops it too; this is the
    // line that says which, for the portal's level exams and quick checks.
    const { servableQuestions } = require('../services/training/question-stem.rules');
    const servable = servableQuestions(questions, {
      log: (msg, d) => logToFile(msg, d, 'warn'),
      where: { route: 'serve-paper', attemptId, isModuleQuiz: isModuleQuiz === true },
    });
    const config = Serving.normalizeServingConfig(vendor || null);
    const served = Serving.selectServedQuestions(servable, {
      attemptId,
      isModuleQuiz: isModuleQuiz === true,
      config,
    });
    const out = served.map((q) => ({
      id: q.id,
      display_order: Serving.buildOptionDisplayOrder({
        optionCount: Array.isArray(q.options) ? q.options.length : 0,
        correctOption: q.correct_option,
        attemptId,
        questionId: q.id,
        shuffle: config.shuffle_options,
      }),
    }));
    return res.json({ success: true, questions: out, total_served: out.length });
  } catch (error) {
    // Answer the failure first: a logger fault must never turn it into a 200.
    res.status(500).json({ success: false, error: 'Serving failed' });
    logError('Internal training API failed', { route: 'serve-paper', error: error?.message });
    return undefined;
  }
});

/* ------------------------------------------------------------------------- *
 * Certificates — the bot owns them, the portal asks.
 *
 * WHY THIS IS FORCED RATHER THAN PREFERRED
 * ----------------------------------------
 * certificate-pdf.service.js lives under bot/shared/, so its
 * `require('pdfkit')` resolves from bot/node_modules and then the repo root —
 * it never reaches dashboard/node_modules. The dashboard listing pdfkit in its
 * own package.json changes nothing, because Node resolves from the requiring
 * FILE's directory upward. A portal-side render therefore succeeds in a dev
 * tree where both installs happen to exist and fails in production: the worst
 * failure shape there is. Exactly the conclusion the LP enqueue reached above.
 *
 * TWO ROUTES, DELIBERATELY SPLIT
 *   /training/certificates     list only — never mints, never presigns
 *   /training/certificate-pdf  fetch-or-mint ONE, on a real request
 *
 * All 12,954 certificates in production have pdf_r2_key null (12,952 of them
 * from the migration import). They are minted the first time someone actually
 * asks for one, never in bulk and never while drawing a list — a teacher with
 * 40 certificates must not trigger 40 renders to see their names.
 *
 * IDENTITY stays with the caller: the portal knows who the session belongs to,
 * passes that userId, and every lookup filters on it. The bot never accepts a
 * bare certificate code, so a leaked code is not a download link.
 * ------------------------------------------------------------------------- */

/** Lazy-require the certificate service, matching every other route here. */
function certificateService() {
  return require('../services/training/certificate-pdf.service');
}

/**
 * POST /api/internal/training/certificates
 * Body { userId } → { success, certificates: [{ id, certificate_code, level_name,
 *                     teacher_name, issued_at, has_pdf }] }
 *
 * A pure read. On failure it 500s rather than answering `certificates: []` —
 * an empty list is a legitimate answer ("none yet"), so returning it on error
 * would tell a teacher their certificates do not exist.
 */
router.post('/training/certificates', requireInternalKey, async (req, res) => {
  const { userId } = req.body || {};
  if (!userId) return res.status(400).json({ success: false, error: 'userId is required' });

  try {
    const supabase = require('../config/supabase');
    const all = await certificateService().listCertificates(supabase, userId);
    // A provider her region does not see (GB: Oxbridge, Beaconhouse) is left off her list. Hidden, never deleted:
    // the certificate rows stay, and a failed region read keeps the full list.
    const hidden = await require('../services/training/region-vendor-gate.service').hiddenVendorKeysForUser(supabase, userId);
    const certificates = hidden.size
      ? all.filter((c) => !hidden.has(String(c.vendor_key || '').trim().toUpperCase()))
      : all;
    return res.json({ success: true, certificates });
  } catch (error) {
    logToFile('❌ Internal certificates list failed', { userId, error: error?.message });
    return res.status(500).json({ success: false, error: 'Certificate lookup failed' });
  }
});

/**
 * POST /api/internal/training/certificate-pdf
 * Body { userId, certificateCode, disposition? }
 *   → 200 { success, certificate_code, level_name, teacher_name, issued_at,
 *           pdf_r2_key, download_url, minted }
 *   → 400 missing userId/certificateCode, or an unknown disposition
 *   → 401 bad key
 *   → 404 no such certificate FOR THIS USER
 *   → 502 render/upload/presign failed
 *
 * `disposition` (bd-2676) is 'attachment' (default, saves the file) or 'inline'
 * (renders it). The portal asks for inline behind its View button and attachment
 * behind Download; omitting it preserves the original save-the-file behaviour.
 *
 * Fetch-or-mint. `minted` tells the caller whether this request paid for a
 * render, which is worth having in the logs while the legacy backlog drains.
 *
 * A failure is reported as a failure. There is deliberately no 200-with-a-null
 * download_url: the caller cannot then tell "no such certificate" from "we
 * could not render it", and a silent success is how a comparable bug hid for
 * two days elsewhere in this codebase. Degrading is the CALLER's decision —
 * the portal turns a failure here into a certificate that still lists.
 */
router.post('/training/certificate-pdf', requireInternalKey, async (req, res) => {
  const { userId, certificateCode, disposition } = req.body || {};
  if (!userId) return res.status(400).json({ success: false, error: 'userId is required' });
  if (!certificateCode) return res.status(400).json({ success: false, error: 'certificateCode is required' });

  try {
    const supabase = require('../config/supabase');
    const result = await certificateService().fetchOrMintCertificatePdf(supabase, {
      userId,
      certificateCode,
      // Omitted → the service's 'attachment' default. Passing undefined through
      // rather than defaulting here keeps ONE definition of the default.
      ...(disposition ? { disposition } : {}),
    });
    if (result.minted) {
      logToFile('🏆 Certificate PDF minted via internal API', { userId, certificateCode });
    }
    return res.json({ success: true, ...result });
  } catch (error) {
    const code = error && error.code;
    if (code === 'bad_request') {
      return res.status(400).json({ success: false, error: 'userId and certificateCode are required' });
    }
    if (code === 'not_found') {
      return res.status(404).json({ success: false, error: 'Certificate not found' });
    }
    if (code === 'mint_failed') {
      logToFile('❌ Certificate PDF mint failed via internal API', { userId, certificateCode, error: error.message });
      return res.status(502).json({ success: false, error: 'Certificate PDF could not be generated' });
    }
    logToFile('❌ Internal certificate-pdf failed', { userId, certificateCode, error: error?.message });
    return res.status(500).json({ success: false, error: 'Certificate lookup failed' });
  }
});

/* ------------------------------------------------------------------------- *
 * Classes — the portal's read and write path for the classes model.
 *
 * Both go through the bot rather than being reimplemented in the portal process,
 * for two reasons that have each already cost this deployment:
 *
 *   1. ONE WRITER. The portal once reimplemented the bot's training rules in its
 *      own process and the copies rotted silently while its comments still
 *      claimed parity. createClass() also writes the legacy student_lists mirror
 *      and adopts a colliding roster; a second implementation of that would
 *      diverge on the day someone changed one of them.
 *   2. ONE COPY CATALOG. Grade and subject labels live in ux-strings, in this
 *      process. Resolving them here means the portal renders the same words as
 *      WhatsApp instead of growing a third vocabulary.
 *
 * Requiring the bot's ClassService from the dashboard process was the other
 * option and is the trap: that require throws when a bot module reaches a
 * bot-only dependency, and the throw gets swallowed.
 * ------------------------------------------------------------------------- */

/**
 * Shape one class for the portal: codes for logic, labels for display.
 *
 * `display` comes from the class-manager endpoint's classDisplay, NOT a second
 * copy here. The first version of this function built its own string and was
 * therefore never taught about shifts — so a morning and an evening class of the
 * same grade and section rendered identically in the portal, indistinguishable.
 * Two display builders is the same mistake as two writers.
 */
function presentClass(row, who) {
  const { gradeLabelFor, subjectLabelFor } = require('../config/ux-strings');
  const { classDisplay } = require('./class-manager-endpoint');

  return {
    classId: row.classId,
    gradeCode: row.gradeCode,
    gradeLabel: gradeLabelFor(row.gradeCode, who) || row.gradeCode,
    section: row.section,
    shiftCode: row.shiftCode || 'morning',
    sessionCode: row.sessionCode,
    isClassTeacher: row.isClassTeacher,
    display: classDisplay(row.gradeCode, row.section, who, row.shiftCode),
    subjects: (row.subjectCodes || []).map((code) => ({
      code,
      label: subjectLabelFor(code, who) || code,
    })),
  };
}

/** The teacher row the labels and the school check both need. */
async function loadPortalTeacher(userId) {
  const supabase = require('../config/supabase');
  const { data, error } = await supabase
    .from('users')
    .select('id, school_id, preferred_language')
    .eq('id', userId)
    .maybeSingle();
  if (error) {
    logToFile('⚠️ internal/classes: user load failed', { userId, error: error.message });
    return null;
  }
  return data || null;
}

/**
 * POST /api/internal/classes/list
 *
 * The classes a teacher is assigned to, with display labels already resolved for
 * that teacher's language.
 *
 * Body   { userId }
 * Auth   x-api-key: INTERNAL_API_KEY
 * Errors 400 (missing userId), 401 (bad key)
 * Ok     200 { success: true, classes: [...], canAdd, currentSession }
 */
router.post('/classes/list', requireInternalKey, async (req, res) => {
  const { userId } = req.body || {};
  if (!userId) return res.status(400).json({ success: false, error: 'userId is required' });

  try {
    const ClassService = require('../services/classes/class.service');
    const { currentSessionCode } = require('./class-manager-endpoint');

    const teacher = await loadPortalTeacher(userId);
    const rows = await ClassService.listClassesForTeacher(userId);
    const currentSession = await currentSessionCode();

    return res.json({
      success: true,
      classes: rows.map((r) => presentClass(r, teacher || {})),
      // The portal must know NOT to offer the add form when we cannot satisfy it —
      // classes.school_id is NOT NULL and roughly one teacher in eight has none.
      canAdd: Boolean(teacher && teacher.school_id && currentSession),
      currentSession: currentSession || null,
    });
  } catch (error) {
    logToFile('❌ Internal classes/list failed', { userId, error: error?.message }, 'error');
    return res.status(500).json({ success: false, error: 'Failed to load classes' });
  }
});

/**
 * POST /api/internal/classes/options
 *
 * The grade and subject pickers, ordered and labelled for this teacher. Served
 * from the reference tables so the portal cannot drift from the seeded vocabulary.
 *
 * Body   { userId }
 * Ok     200 { success: true, grades: [{code,label}], subjects: [{code,label}] }
 */
router.post('/classes/options', requireInternalKey, async (req, res) => {
  const { userId } = req.body || {};
  if (!userId) return res.status(400).json({ success: false, error: 'userId is required' });

  try {
    const supabase = require('../config/supabase');
    const {
      gradeLabelFor, subjectLabelFor, shiftLabelFor, SUBJECT_LABELS,
    } = require('../config/ux-strings');
    const teacher = await loadPortalTeacher(userId);
    const who = teacher || {};

    const { data: gradeRows, error } = await supabase
      .from('grade_levels')
      .select('code, ordinal')
      .eq('is_active', true);

    if (error || !gradeRows) {
      logToFile('❌ Internal classes/options: grade_levels load failed', { error: error && error.message }, 'error');
      return res.status(500).json({ success: false, error: 'Failed to load options' });
    }

    const grades = [...gradeRows]
      .sort((a, b) => a.ordinal - b.ordinal)
      .map((r) => ({ code: r.code, label: gradeLabelFor(r.code, who) }))
      .filter((g) => Boolean(g.label));

    const subjects = Object.keys(SUBJECT_LABELS)
      .map((code) => ({ code, label: subjectLabelFor(code, who) }))
      .filter((s) => Boolean(s.label));

    // Closed vocabularies, read from their tables so a section support adds shows
    // up in the portal without a deploy.
    const readCodes = async (table) => {
      const { data } = await supabase.from(table).select('code, sort_order').eq('is_active', true);
      return [...(data || [])].sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0)).map((r) => r.code);
    };
    const sections = (await readCodes('sections')).map((code) => ({ code, label: code }));
    const shifts = (await readCodes('shifts')).map((code) => ({ code, label: shiftLabelFor(code, who) || code }));

    return res.json({ success: true, grades, subjects, sections, shifts });
  } catch (err) {
    logToFile('❌ Internal classes/options failed', { userId, error: err?.message }, 'error');
    return res.status(500).json({ success: false, error: 'Failed to load options' });
  }
});

/**
 * POST /api/internal/classes/create
 *
 * Create a class and assign the requesting teacher to it. Delegates to the SAME
 * ClassService the WhatsApp Flow uses, so the legacy mirror and the
 * at-most-one-class-teacher rule behave identically on both surfaces.
 *
 * Body   { userId, gradeCode, section?, subjectCodes?, isClassTeacher? }
 * Errors 400 (missing/unknown input), 401 (bad key), 409 (class teacher taken),
 *        422 (no school on file), 503 (no current session)
 * Ok     201 { success: true, class, created, mirrored }
 */
router.post('/classes/create', requireInternalKey, async (req, res) => {
  const {
    userId, gradeCode, section, shiftCode, subjectCodes, isClassTeacher,
  } = req.body || {};

  if (!userId || !gradeCode) {
    return res.status(400).json({ success: false, error: 'userId and gradeCode are required' });
  }

  try {
    const ClassService = require('../services/classes/class.service');
    const { currentSessionCode } = require('./class-manager-endpoint');

    const teacher = await loadPortalTeacher(userId);
    if (!teacher || !teacher.school_id) {
      // 422, not 400: the request is well formed, the account is not ready. The
      // portal turns this into the same sentence WhatsApp sends.
      return res.status(422).json({ success: false, error: 'no_school' });
    }

    const sessionCode = await currentSessionCode();
    if (!sessionCode) {
      logToFile('❌ Internal classes/create: no current academic session', { userId }, 'error');
      return res.status(503).json({ success: false, error: 'no_current_session' });
    }

    const result = await ClassService.createClass({
      schoolId: teacher.school_id,
      gradeCode,
      section,
      shiftCode: shiftCode || 'morning',
      sessionCode,
      teacherUserId: userId,
    });

    if (result.error || !result.class) {
      const BAD_INPUT = ['unknown_grade', 'unknown_session', 'unknown_section', 'unknown_shift', 'section_required'];
      const status = BAD_INPUT.includes(result.error) ? 400 : 500;
      const body = { success: false, error: result.error || 'create_failed' };
      if (result.sections) body.sections = result.sections; // bd-3hvng.7: which sections to pick from
      return res.status(status).json(body);
    }

    const assigned = await ClassService.assignTeacher({
      classId: result.class.id,
      teacherUserId: userId,
      isClassTeacher: Boolean(isClassTeacher),
      subjectCodes: Array.isArray(subjectCodes) ? subjectCodes : [],
    });

    if (assigned.error) {
      logToFile('⚠️ Internal classes/create: assignTeacher failed after createClass', {
        userId, classId: result.class.id, error: assigned.error,
      });
    }

    logToFile('🏫 Class created via internal API', {
      userId, classId: result.class.id, created: result.created, mirrored: result.mirrored,
    });

    // A declined claim is NOT a failure: the class exists and she is on it. It used
    // to 409, which lost the work and read as "nothing happened". Reported additively
    // so the caller can confirm the save AND name what was declined.
    return res.status(201).json({
      success: true,
      class: {
        classId: result.class.id,
        gradeCode: result.class.grade_code,
        section: result.class.section,
        shiftCode: result.class.shift_code,
        sessionCode: result.class.session_code,
      },
      created: result.created,
      mirrored: result.mirrored,
      classTeacherTaken: Boolean(assigned.classTeacherTaken),
      subjectsTaken: (assigned.subjectsTaken || []).map((t) => t.code),
      assignmentError: assigned.error || null,
    });
  } catch (error) {
    logToFile('❌ Internal classes/create failed', { userId, error: error?.message }, 'error');
    return res.status(500).json({ success: false, error: 'Failed to create class' });
  }
});

/**
 * POST /api/internal/classes/students/list
 *
 * The children on a class roster. Gated on the caller being assigned to the class —
 * a roster is not public. Answers an empty list rather than 403 for anyone else,
 * because the portal renders a list either way.
 *
 * Body   { userId, classId }
 * Ok     200 { success: true, students: [...] }
 */
router.post('/classes/students/list', requireInternalKey, async (req, res) => {
  const { userId, classId } = req.body || {};
  if (!userId || !classId) {
    return res.status(400).json({ success: false, error: 'userId and classId are required' });
  }
  try {
    const ClassService = require('../services/classes/class.service');
    const students = await ClassService.listStudents({ classId, teacherUserId: userId });
    return res.json({ success: true, students });
  } catch (error) {
    logToFile('❌ Internal classes/students/list failed', { userId, classId, error: error?.message }, 'error');
    return res.status(500).json({ success: false, error: 'Failed to load the roster' });
  }
});

/**
 * POST /api/internal/classes/students/add
 *
 * Add a whole register from one pasted block. Reports duplicates and anything the
 * paste cap dropped, so the caller can tell the teacher rather than leave her
 * wondering where her students went.
 *
 * Body   { userId, classId, rawText } or { userId, classId, names: [...] } (the portal's rows,
 *        one child each, taken as typed)
 * Errors 400 (missing input / no_names / name_too_long), 403 (not_assigned)
 * Ok     201 { success: true, added, duplicates, dropped }
 */
router.post('/classes/students/add', requireInternalKey, async (req, res) => {
  const { userId, classId, rawText, names } = req.body || {};
  if (!userId || !classId) {
    return res.status(400).json({ success: false, error: 'userId and classId are required' });
  }
  try {
    const ClassService = require('../services/classes/class.service');
    const result = await ClassService.addStudents({ classId, teacherUserId: userId, rawText, names });

    if (result.error === 'not_assigned') {
      return res.status(403).json({ success: false, error: 'not_assigned' });
    }
    if (result.error === 'no_names') {
      return res.status(400).json({ success: false, error: 'no_names' });
    }
    if (result.error === 'name_too_long') {
      return res.status(400).json({ success: false, error: 'name_too_long', tooLong: result.tooLong });
    }
    if (result.error) {
      // Part-way failures carry what DID land; saying "failed" would make her
      // re-paste children who are already on the roster.
      logToFile('❌ Internal classes/students/add partially failed', {
        userId, classId, added: result.added, error: result.error,
      }, 'error');
      return res.status(502).json({
        success: false, error: result.error, added: result.added || 0,
      });
    }

    logToFile('🏫 Roster updated via internal API', {
      userId, classId, added: result.added, duplicates: result.duplicates, dropped: result.dropped,
    });
    return res.status(201).json({
      success: true,
      added: result.added,
      duplicates: result.duplicates,
      dropped: result.dropped,
    });
  } catch (error) {
    logToFile('❌ Internal classes/students/add failed', { userId, classId, error: error?.message }, 'error');
    return res.status(500).json({ success: false, error: 'Failed to add students' });
  }
});

/**
 * POST /api/internal/classes/students/remove
 *
 * Take a child off the roster. SOFT — the enrollment is closed, the child and the
 * attendance history that references her both survive. Any teacher on the class may
 * do it, because the roster is the class's rather than hers.
 *
 * Body   { userId, classId, studentId }
 * Errors 400, 403 (not_assigned)
 * Ok     200 { success: true, removed }
 */
router.post('/classes/students/remove', requireInternalKey, async (req, res) => {
  const { userId, classId, studentId } = req.body || {};
  if (!userId || !classId || !studentId) {
    return res.status(400).json({ success: false, error: 'userId, classId and studentId are required' });
  }
  try {
    const ClassService = require('../services/classes/class.service');
    const result = await ClassService.removeStudent({ classId, teacherUserId: userId, studentId });

    if (result.error === 'not_assigned') {
      return res.status(403).json({ success: false, error: 'not_assigned' });
    }
    if (result.error) {
      logToFile('❌ Internal classes/students/remove failed', { userId, classId, error: result.error }, 'error');
      return res.status(502).json({ success: false, error: result.error });
    }
    return res.json({ success: true, removed: Boolean(result.removed) });
  } catch (error) {
    logToFile('❌ Internal classes/students/remove failed', { userId, classId, error: error?.message }, 'error');
    return res.status(500).json({ success: false, error: 'Failed to remove the student' });
  }
});

/**
 * POST /api/internal/classes/students/rename   (bd-mx822w)
 *
 * Fix a child's name from the portal's class page. Only the name changes; the child, her enrolment
 * and roll number stay. Any teacher on the class may do it, for a child actively on it.
 *
 * Body   { userId, classId, studentId, name }
 * Errors 400 (missing input, missing_name, name_too_long), 401, 403 (not_assigned),
 *        404 (not_enrolled), 502 (write failed)
 * Ok     200 { success: true, studentName }
 */
router.post('/classes/students/rename', requireInternalKey, async (req, res) => {
  const { userId, classId, studentId, name } = req.body || {};
  if (!userId || !classId || !studentId) {
    return res.status(400).json({ success: false, error: 'userId, classId and studentId are required' });
  }
  try {
    const ClassService = require('../services/classes/class.service');
    const result = await ClassService.renameStudent({ classId, teacherUserId: userId, studentId, name });

    if (result.error === 'not_assigned') return res.status(403).json({ success: false, error: 'not_assigned' });
    if (result.error === 'not_enrolled') return res.status(404).json({ success: false, error: 'not_enrolled' });
    if (result.error === 'missing_name' || result.error === 'name_too_long') {
      return res.status(400).json({ success: false, error: result.error });
    }
    if (result.error) {
      logToFile('❌ Internal classes/students/rename failed', { classId, studentId, error: result.error }, 'error');
      return res.status(502).json({ success: false, error: result.error });
    }
    return res.json({ success: true, studentName: result.studentName });
  } catch (error) {
    logToFile('❌ Internal classes/students/rename failed', { classId, studentId, error: error?.message }, 'error');
    return res.status(500).json({ success: false, error: 'Failed to rename the student' });
  }
});

/**
 * POST /api/internal/classes/remove
 *
 * Take a class off the teacher's list. The service decides what that means — retire a
 * class that is hers alone and empty, otherwise take her off it — so the class, its
 * roster and any colleague on it are never removed from under anyone else.
 *
 * Body   { userId, classId }
 * Errors 400 (missing input), 401 (bad key), 502 (write failed)
 * Ok     200 { success: true, removed, how? }   removed:false = she was not on it
 */
router.post('/classes/remove', requireInternalKey, async (req, res) => {
  const { userId, classId } = req.body || {};
  if (!userId || !classId) {
    return res.status(400).json({ success: false, error: 'userId and classId are required' });
  }
  const { tk } = require('../services/quiz/web-quiz-kid');
  try {
    const ClassService = require('../services/classes/class.service');
    const result = await ClassService.removeClassForTeacher({ classId, teacherUserId: userId });

    if (result.error) {
      logToFile('❌ Internal classes/remove failed', { tk: tk(userId), classId, error: result.error }, 'error');
      return res.status(502).json({ success: false, error: result.error });
    }
    if (!result.removed) return res.json({ success: true, removed: false });

    logToFile('🏫 Class removed from a teacher\'s list via internal API', { tk: tk(userId), classId, how: result.how });
    return res.json({ success: true, removed: true, how: result.how });
  } catch (error) {
    logToFile('❌ Internal classes/remove failed', { tk: tk(userId), classId, error: error?.message }, 'error');
    return res.status(500).json({ success: false, error: 'Failed to remove the class' });
  }
});

// ─── v8 lesson-plan catalogue ───────────────────────────────────────────────
//
// The portal used to answer "which lesson plans exist?" from its own Supabase
// reads against curriculum_lp_ast + pre_generated_lps, while the K-5 Flow
// answered it from data/lp_catalog.json ∩ niete_lp_assets. Unrelated corpora:
// on prod, grade 5 maths was 0 chapters in the portal and 8 chapters / 87
// lessons on WhatsApp. These four routes make the bot the single answer, the
// way training rules and certificates already are.
//
// They return SURFACE-NEUTRAL data — full untruncated titles, no pagination,
// no on-click payloads. The Flow keeps building its own capped NavigationList
// rows from the same catalogue; the portal renders these. One source for what
// exists, each surface responsible for how it looks.

// KNOWN DESIGN DEBT (Nov 2026): this branch exists because GB is gated by LP_GB_K5_ENABLED, a temporary launch
// gate retired after the GB switch. Route by the region's books; do NOT add another per-region or
// per-generation LP flag or catalogue here without asking the operator (Hataf).
// Why, target model, follow-up (audit planned): docs/lesson-plan-data-model-debt.md
/**
 * Which catalogue a portal browse reads (bd-rj6w0n.14): a GB teacher's, with LP_GB_K5_ENABLED on, is the GB K-5
 * lane (gb-k5-browse — the v10 plans WhatsApp serves); everyone else's is lp-v8-browse, unchanged. A pdf call goes
 * by its lesson id, so an old v8 id still opens. Flag off: no lookup at all.
 */
async function lpBrowseFor(body) {
  const V8 = require('../services/lp-v8-browse.service');
  if (!require('../config/lp612-flags').isGbK5Enabled()) return V8;
  const Gb = require('../services/gb-k5-browse.service');
  if (body.lessonId !== undefined) return Gb.isGbLessonId(String(body.lessonId).trim()) ? Gb : V8;
  return (await teacherCurriculum(body)) === 'nbf_snc' ? Gb : V8;
}

/** Shared wrapper: one require, one catch, one shape. Mirrors trainingRoute. */
function lpBrowseRoute(name, handler) {
  return async (req, res) => {
    try {
      const Browse = await lpBrowseFor(req.body || {});
      return await handler(Browse, req, res);
    } catch (error) {
      logToFile('❌ Internal LP catalogue API failed', { route: name, error: error?.message }, 'error');
      return res.status(500).json({ success: false, error: 'Lesson-plan catalogue lookup failed' });
    }
  };
}

/**
 * POST /api/internal/lp/v8/grades
 * Body {} → { success, grades: [{ grade, subject_count }] }
 */
router.post('/lp/v8/grades', requireInternalKey, lpBrowseRoute('grades', async (Browse, req, res) => {
  const grades = await Browse.listGrades(...(await shelfArgs(req.body)));
  return res.json({ success: true, grades });
}));

/**
 * POST /api/internal/lp/v8/subjects
 * Body { grade } → { success, subjects: [{ subject_key, subject, rtl, lesson_count }] }
 */
router.post('/lp/v8/subjects', requireInternalKey, lpBrowseRoute('subjects', async (Browse, req, res) => {
  const grade = num((req.body || {}).grade);
  if (grade === null) return res.status(400).json({ success: false, error: 'grade is required' });

  const subjects = await Browse.listSubjects(grade, ...(await shelfArgs(req.body)));
  return res.json({ success: true, subjects });
}));

/**
 * POST /api/internal/lp/v8/chapters
 * Body { grade, subjectKey } → { success, chapters: [...] }
 */
router.post('/lp/v8/chapters', requireInternalKey, lpBrowseRoute('chapters', async (Browse, req, res) => {
  const grade = num((req.body || {}).grade);
  const subjectKey = String((req.body || {}).subjectKey || '').trim();
  if (grade === null) return res.status(400).json({ success: false, error: 'grade is required' });
  if (!subjectKey) return res.status(400).json({ success: false, error: 'subjectKey is required' });

  const chapters = await Browse.listChapters(grade, subjectKey, ...(await shelfArgs(req.body)));
  return res.json({ success: true, chapters });
}));

/**
 * POST /api/internal/lp/v8/lessons
 * Body { grade, subjectKey, chapterNumber, userId? } → { success, lessons: [...] }
 *
 * `userId` is optional and only drives the per-teacher `downloaded` tick. The
 * caller reads it from its SESSION — never from a request body — the same rule
 * the certificates client follows.
 */
router.post('/lp/v8/lessons', requireInternalKey, lpBrowseRoute('lessons', async (Browse, req, res) => {
  const body = req.body || {};
  const grade = num(body.grade);
  const subjectKey = String(body.subjectKey || '').trim();
  const chapterNumber = chapterKey(body.chapterNumber);
  if (grade === null) return res.status(400).json({ success: false, error: 'grade is required' });
  if (!subjectKey) return res.status(400).json({ success: false, error: 'subjectKey is required' });
  if (chapterNumber === null) return res.status(400).json({ success: false, error: 'chapterNumber is required' });

  const lessons = await Browse.listLessons(grade, subjectKey, chapterNumber, body.userId || null, ...(await shelfArgs(body)));
  return res.json({ success: true, lessons });
}));

/**
 * POST /api/internal/lp/v8/pdf
 * Body { lessonId, assetKind?, userId? } → { success, available, url?, version_stamp? }
 * `userId` (from the portal session) picks the teacher's A/B group for ch3-10.
 *
 * `available: false` (with HTTP 200) is a real answer — the lesson exists in
 * the catalogue but has no current asset yet. Only a genuine failure is a 5xx,
 * so the portal can tell "not rendered" apart from "we are broken".
 *
 * A lesson (not an answer key) handed out for a named teacher is her ask on the portal channel:
 * lp-v8-lifecycle records it after the answer has gone (LP_LIFECYCLE_PATHS).
 */
router.post('/lp/v8/pdf', requireInternalKey, lpBrowseRoute('pdf', async (Browse, req, res) => {
  const body = req.body || {};
  const lessonId = String(body.lessonId || '').trim();
  const assetKind = body.assetKind === 'answer_key' ? 'answer_key' : 'lesson';
  if (!lessonId) return res.status(400).json({ success: false, error: 'lessonId is required' });
  // bd-4joiqz — `reader: 'leader'`: a coach, principal (off the teacher app), AEO, supervisor or school leader READING
  // the plan; the portal decided it from users. They get the plan of their SCHOOL (lessonPdfUrl's `reader`), and their
  // read is not a teacher's ask: no lifecycle row. Anything else is a teacher's fetch, exactly as before.
  const reader = body.reader === 'leader' ? 'leader' : null;

  const askedAt = new Date().toISOString();
  const LpV8Lifecycle = require('../services/lp-v8-lifecycle.service');
  let hit;
  try {
    // bd-zrdvmi.70 — `download: true`: the app's Download PDF, a link that saves the plan on her phone.
    // bd-m8zwt1.23.2 — `paper: true`: the app's Print, the plan's A4 copy.
    hit = await Browse.lessonPdfUrl(lessonId, assetKind, body.userId || null, {
      reader, ...(body.download === true ? { download: true } : {}), ...(body.paper === true ? { paper: true } : {}),
    });
  } catch (error) {
    // Her ask ended in a failure we caused: recorded (switch on only), then the 500 she always got.
    if (!reader) await LpV8Lifecycle.recordPortalLesson({ userId: body.userId || null, lessonId, assetKind, available: false, askedAt, error });
    throw error;
  }
  if (!hit) res.json({ success: true, available: false });
  else res.json({ success: true, available: true, ...hit });
  // Her ask's lifecycle row — AFTER the answer, so the portal's open never waits on it (switch on
  // only; never throws). The portal and the teacher app are where most grade 1-5 plans are read.
  if (!reader) {
    await LpV8Lifecycle.recordPortalLesson({
      userId: body.userId || null, lessonId, assetKind, available: Boolean(hit), askedAt,
    });
  }
  return undefined;
}));

/**
 * GET /api/internal/lp/health → the lesson-plan health numbers on demand: the last hour per path and
 * channel from the lifecycle rows (monitoring/lesson-plan-health.service — the same summary the hourly
 * check emits). { success, status: 'off' } until LP_LIFECYCLE_PATHS switches a path on; 503 when the
 * read fails, so a monitor can tell broken from quiet. Read-only, bounded; behind the internal key
 * because per-path counts are not for the open internet.
 */
router.get('/lp/health', requireInternalKey, async (req, res) => {
  const Health = require('../services/monitoring/lesson-plan-health.service');
  const out = await Health.onDemand();
  if (out.status === 'read_failed') return res.status(503).json({ success: false, ...out });
  return res.json({ success: true, ...out });
});

/**
 * POST /api/internal/lp/describe
 * Body { plans: [{ kind: 'k5'|'g612', ref, lang? }] } (at most 200)
 *   → { success, plans: [{ kind, ref, lang, found, title, grade, subject, chapterNumber,
 *                          chapterTitle, dayLabel, pagesLabel }] }  in the order asked
 *
 * bd-5rz1v.15 — names the plans in the portal's activity lists (her recent lesson plans, the
 * Home's "Lesson plans used"), which hold only a plan key. Same catalogue and segments WhatsApp
 * names them from; the portal holds no catalogue. Names only — no identity, no links.
 */
router.post('/lp/describe', requireInternalKey, async (req, res) => {
  const Describe = require('../services/lp-describe.service');
  let plans;
  try {
    plans = Describe.parsePlans((req.body || {}).plans);
  } catch (error) {
    return res.status(400).json({ success: false, error: error.message });
  }
  try {
    return res.json({ success: true, plans: await Describe.describePlans(plans) });
  } catch (error) {
    logToFile('❌ Internal LP describe failed', { count: plans.length, error: error?.message }, 'error');
    return res.status(500).json({ success: false, error: 'Lesson-plan lookup failed' });
  }
});

/**
 * POST /api/internal/lp/open-survey
 * Body { openId } → { success, outcome: 'scheduled' | 'skipped', reason? }
 *
 * bd-qvevax.2 — the portal's own viewer served a lesson plan whole and recorded a niete_lp_opens
 * row; this asks the bot to give her the SAME "was this plan useful?" survey a WhatsApp-delivered
 * plan gets (lp-app-open-survey.service: the guards, then the existing survey services). The body
 * is only the row's id — the bot reads who and which plan from the row, never from the request.
 * The portal calls it fire-and-forget, so a skip is a 200 with its reason, not an error.
 *
 * The same open also books the coaching ask ("record this lesson?") a WhatsApp-delivered K-5 plan
 * books (lp-coaching-ask.service onAppOpen); its decision is returned as `coachingAsk`. It also books the
 * topic-end nudge (topic-end-nudge.service onAppOpen), returned as `topicNudge`.
 */
router.post('/lp/open-survey', requireInternalKey, async (req, res) => {
  const openId = String((req.body || {}).openId || '').trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(openId)) {
    return res.status(400).json({ success: false, error: 'openId is required' });
  }
  const AppSurvey = require('../services/lp-app-open-survey.service');
  // `inApp`: the survey bar is on for her in the app, so the app asks there and WhatsApp does not (one survey).
  const result = await AppSurvey.onViewerOpen({ openId, inApp: (req.body || {}).inApp === true });
  // The same open books the coaching ask a WhatsApp-delivered K-5 plan books (its own guards,
  // its own once-a-day row). Never throws; its answer rides along for the logs.
  const LpCoachingAsk = require('../services/nudges/lp-coaching-ask.service');
  const coachingAsk = await LpCoachingAsk.onAppOpen({ openId });
  // The same open books the topic-end nudge (bd-pw1ccr.4) if the plan ends a topic.
  let topicNudge;
  try {
    topicNudge = await require('../services/nudges/topic-end-nudge.service').onAppOpen({ openId });
  } catch (_) {
    topicNudge = { scheduled: false, reason: 'guard_unavailable' };
  }
  return res.json({ success: true, ...result, coachingAsk, topicNudge });
});

/**
 * POST /api/internal/lp/feedback
 * Body { userId, kind: 'k5'|'g612', ref, lang?, useful?, usedInClass?, reasonText? }
 *   → 200 { success, outcome: 'saved'|'already_answered', feedback } · 404 unknown_plan · 409 no_answer · 400 · 500
 *
 * The survey bar at the end of the teacher app's plan viewer (lp-in-app-feedback.service): one lp_feedback row per
 * teacher per plan, trigger_mode 'in_app', in the column the band rule picks. `userId` is the portal SESSION's.
 */
router.post('/lp/feedback', requireInternalKey, async (req, res) => {
  const InApp = require('../services/lp-in-app-feedback.service');
  const p = InApp.parse(req.body);
  if (!p) return res.status(400).json({ success: false, error: 'userId, kind, ref and an answer are required' });
  try {
    const out = await InApp.save(p);
    if (out.outcome === 'unknown_plan') return res.status(404).json({ success: false, outcome: out.outcome });
    if (out.outcome === 'no_answer') return res.status(409).json({ success: false, outcome: out.outcome });
    return res.json({ success: true, ...out });
  } catch (error) {
    logToFile('❌ Internal LP in-app feedback failed', { tk: require('../services/quiz/web-quiz-kid').tk(p.userId), kind: p.kind, ref: p.ref, error: error?.message }, 'error');
    return res.status(500).json({ success: false, error: 'Could not save' });
  }
});

/** POST /api/internal/lp/feedback/state  Body { userId, kind, ref } → { success, feedback: null | { useful, usedInClass } } */
router.post('/lp/feedback/state', requireInternalKey, async (req, res) => {
  const InApp = require('../services/lp-in-app-feedback.service');
  const p = InApp.parse({ ...(req.body || {}), useful: false });
  if (!p) return res.status(400).json({ success: false, error: 'userId, kind and ref are required' });
  try {
    return res.json({ success: true, feedback: await InApp.state(p) });
  } catch (error) {
    logToFile('❌ Internal LP in-app feedback state failed', { tk: require('../services/quiz/web-quiz-kid').tk(p.userId), kind: p.kind, ref: p.ref, error: error?.message }, 'error');
    return res.status(500).json({ success: false, error: 'Could not read' });
  }
});

// ─── assessment generator ───────────────────────────────────────────────────
//
// The portal's Assessment Generator tab has been rendering a real form against
// a route that does not exist: POST /api/portal/assessment/generate answered
// 404 on production while GET /api/portal/config reported
// assessmentGenerator: true. The routes were razed with the old UG_EG
// generator and the September rebuild went WhatsApp-Flow-only, but the flag
// that lights the tab is shared between both surfaces and stayed on.
//
// These six endpoints give the portal the BOT's pipeline. Nothing here
// generates anything itself: the model call, the renderer, the storage and the
// question rules are the same modules the WhatsApp Flow uses, reached the same
// way training rules, certificates and the LP catalogue already are.
//
// The portal holds no assessment logic and reads no assessment table — asserted
// by a test, the same way the LP catalogue is.

/**
 * G6-12 grade gate (contract 1 §3). The settings are read only when a grade >= 6 is in play, so a
 * G1-5 request reads nothing more than it did before (A/grade-gate.js never looks at G1-5).
 */
const GradeGate = require('../services/assessment/grade-gate');
const PageFit = require('../services/assessment/page-fit');
const GRADE_NOT_OFFERED = { success: false, error: 'That class is not available yet.', errorCode: 'NOT_ELIGIBLE' };
async function gradeGateFor(grades) {
  if (grades.every((g) => Number(g) < 6)) return { flag: false };
  return require('../config/feature-flags').GradeGateSettings.load();
}
async function cellOffered(grade, subject, userId, { pattern = false } = {}) {
  const g = await gradeGateFor([grade]);
  if (!GradeGate.cellAllowed(grade, subject, g.flag, g.kill, g.killCells, userId)) return false;
  const shelf = await assessmentShelf(grade, userId);
  // A pattern paper (FDE/board) is built from ICT's book under its board's header: her own region's book
  // (bd-6nskfq.1) never opens one — no GB pattern is designed yet, so it stays "design pending".
  if (pattern) return TeacherBooks.assessmentOffered(grade, subject, shelf);
  return TeacherBooks.assessmentOfferedFor(grade, subject, shelf, Array.isArray(shelf) ? await userCurriculum(userId) : null);
}
/** Her curriculum for the own-book rule (bd-6nskfq.1); no user is ICT, as teacherCurriculum. */
const userCurriculum = (userId) => teacherCurriculum({ userId });
/**
 * Assessments are keyed by book (bd-97daxo.4): a G1-5 subject is offered only where the ICT book the generator
 * reads, or her own loaded book (bd-6nskfq.1), is on her region's list. Her list is read for any grade by a known teacher (a list that stops at Grade 5 offers nothing at 6+); anyone else gets
 * null, which offers everything exactly as before.
 */
const TeacherBooks = require('../services/teacher-books.service');
async function assessmentShelf(grade, userId) {
  if (!userId) return null;
  return TeacherBooks.bookKeysForUser(userId); // every grade: a list that stops at 5 offers nothing at 6+ (6 Nov)
}
/**
 * Board-pattern papers (FDE G1-5, FBISE G9-12) are ICT's. A teacher whose region names its own books (GB: her shelf
 * is a list) is offered none and may make none (operator, 9 Nov: "Those should not be the subjects for GB"). The
 * same shelf read as her subjects; an ICT teacher, or no user, is offered them exactly as before.
 */
async function patternsOfferedTo(userId) {
  return !Array.isArray(await assessmentShelf(null, userId));
}
/** Browse's grade list as this user is offered it (the gate lives here, not in the browse service). */
async function offeredGrades(grades, userId) {
  const n = (x) => Number(x && typeof x === 'object' ? x.grade : x);
  // bd-97daxo.4 — only the grades her region's books cover (GB: 1-10, bd-qchgya). No list: every grade, as before.
  const shelf = userId ? await TeacherBooks.bookKeysForUser(userId) : null;
  const covered = Array.isArray(shelf) ? grades.filter((x) => TeacherBooks.gradeCovered(n(x), shelf)) : grades;
  if (!covered.some((x) => n(x) >= 6)) return covered; // G1-5 only: untouched, byte for byte
  const g = await gradeGateFor(covered.map(n));
  return GradeGate.offeredGrades(covered, g.flag, g.kill, g.killCells, userId);
}
/** Browse's subject rows for one grade, minus the cells this user is not offered. */
async function offeredSubjects(grade, subjects, userId) {
  const g = await gradeGateFor([grade]);
  const shelf = await assessmentShelf(grade, userId);
  const curriculum = Array.isArray(shelf) ? await userCurriculum(userId) : null; // no list: no extra read
  const allowed = subjects.filter((s) => GradeGate.cellAllowed(grade, s.subject_key, g.flag, g.kill, g.killCells, userId));
  const offered = await Promise.all(allowed.map((s) => TeacherBooks.assessmentOfferedFor(grade, s.subject_key, shelf, curriculum)));
  return allowed.filter((_, i) => offered[i]);
}
/** The session user the portal forwards (server-to-server field); absent = G6-12 hidden. */
const bodyUserId = (body) => (typeof body.userId === 'string' && body.userId.trim()) || null;

/** Shared wrapper: one require, one catch, one shape. Mirrors lpBrowseRoute. */
function assessmentRoute(name, handler) {
  return async (req, res) => {
    try {
      const Browse = require('../services/assessment/assessment-browse.service');
      return await handler(Browse, req, res);
    } catch (error) {
      logToFile('❌ Internal assessment API failed', { route: name, error: error?.message }, 'error');
      return res.status(500).json({ success: false, error: 'Assessment lookup failed' });
    }
  };
}

/**
 * POST /api/internal/assessment/options
 * Body { grade?, subject? } → { success, grades, subjects?, types?, maxQuestions, ... }
 *
 * One call for everything the form needs to draw itself. `maxQuestions` ships
 * from here on purpose (S6): the dead portal panel hardcoded MAX_COUNT = 20
 * against the bot's MAX_QUESTIONS = 25, so a teacher on the portal was silently
 * capped five questions lower than the same teacher on WhatsApp. A form that
 * reads the cap cannot disagree with the validator that enforces it.
 */
router.post('/assessment/options', requireInternalKey, assessmentRoute('options', async (Browse, req, res) => {
  const body = req.body || {};
  const grade = num(body.grade);
  const subject = String(body.subject || '').trim();

  const userId = bodyUserId(body);
  const own = curriculumArgs(await teacherCurriculum(body));
  const grades = await offeredGrades(await Browse.listGrades(...own), userId);
  const out = { success: true, grades };

  if (grade !== null) out.subjects = await offeredSubjects(grade, await Browse.listSubjects(grade, ...own), userId);
  if (grade !== null && subject) {
    Object.assign(out, Browse.questionOptions(subject, grade));
    // bd-6clakk.12 — the stems a teacher may tick on a topic paper, ADDED only while topic papers
    // are on, so with them off this JSON is exactly what the form read before.
    const { isAssessmentTopicCtaEnabled } = require('../config/feature-flags');
    if (Array.isArray(out.types) && await isAssessmentTopicCtaEnabled().catch(() => false)) {
      out.types = require('../services/assessment/topics/stems').withStems(out.types, subject, grade);
    }
    // AG row 21 — Select from the book, ADDED only while the picker is on, so off this JSON is unchanged.
    if (await require('../services/assessment/seen-picked').isPickerOn()) out.bookPicker = true;
  } else {
    // The cap is not conditional on having picked a subject — the form needs it
    // to validate the count field before anything else is chosen.
    const QuestionTypes = require('../services/assessment/question-types');
    out.maxQuestions = QuestionTypes.MAX_QUESTIONS;
    out.defaultQuestions = QuestionTypes.DEFAULT_QUESTIONS;
    // AG row 12: a group under one heading counts as one toward maxQuestions; maxItems bounds what prints.
    out.groupedTypes = QuestionTypes.GROUPED_TYPES;
    out.maxItems = QuestionTypes.MAX_ITEMS;
  }

  // Board-pattern papers. Both keys are ADDED only when the flag is on, so with
  // it off this JSON is exactly what the form read before patterns existed. A
  // flag read that throws is off: offering a pattern create would then refuse
  // is worse than not offering it.
  const Flags = require('../config/feature-flags');
  // A GB teacher (her region names its own books) is offered no board pattern at all: neither key is added for her.
  let forHer = null;
  const patternsForHer = () => (forHer = forHer || patternsOfferedTo(userId));
  let patternsOn = false;
  try { patternsOn = await Flags.isAssessmentFdePatternEnabled(); } catch (_) { patternsOn = false; }
  if (patternsOn && !(await patternsForHer())) patternsOn = false;
  if (patternsOn) {
    const Patterns = require('../services/assessment/patterns');
    // null = every subject the pattern holds; a list narrows it.
    const allowed = await Flags.fdePatternSubjects();
    const listed = (s) => allowed === null || allowed.includes(Patterns.normalise(s));
    if (grade !== null && subject && listed(subject)) {
      const offered = await cellOffered(grade, subject, userId, { pattern: true });
      const ids = Patterns.list().filter((id) => offered && Patterns.isOffered(id) && Patterns.isEligible(id, grade, subject));
      if (ids.length) out.patterns = ids.map((id) => ({ id, ...Patterns.summaryFor(id, subject) }));
    }
    // The grades any pattern exists for, from the registry rather than typed
    // here, on EVERY call — the hub shows the door before a grade is picked.
    // An empty subject list offers no pattern anywhere, so no door either.
    if (allowed === null || allowed.length) {
      const pg = Patterns.offeredGrades();
      const g = await gradeGateFor(pg);
      out.patternGrades = pg.filter((x) => GradeGate.gradeAllowed(x, g.flag, g.kill, userId));
    }
  }

  // The G9-12 board patterns, behind their own flag (bd-5jmnfj.38.25.1); off adds nothing. The
  // 6-12 grade gate decides who sees them, so with it shut no key appears for a board grade.
  let boardOn = false;
  try { boardOn = await Flags.isAssessmentBoardPatternEnabled(); } catch (_) { /* a failed read is off */ }
  if (boardOn && !(await patternsForHer())) boardOn = false;
  if (boardOn) {
    const Board = require('../services/assessment/patterns/board');
    // isEligible holds the grade and subject checks: a pattern sets one grade and only its subjects.
    const ids = Board.list().filter((id) => Board.isEligible(id, grade, subject));
    if (ids.length && await cellOffered(grade, subject, userId, { pattern: true })) {
      out.patterns = (out.patterns || []).concat(ids.map((id) => ({ id, ...Board.summaryFor(id, subject) })));
    }
    // Board grades (9-12) sit after any FDE grades (1-5), so the joined list stays ascending.
    const g = await gradeGateFor(Board.grades());
    const bg = Board.grades().filter((x) => GradeGate.gradeAllowed(x, g.flag, g.kill, userId));
    if (bg.length) out.patternGrades = (out.patternGrades || []).concat(bg);
  }

  return res.json(out);
}));

/**
 * POST /api/internal/assessment/chapters
 * Body { grade, subject } → { success, chapters: [...] }
 */
router.post('/assessment/chapters', requireInternalKey, assessmentRoute('chapters', async (Browse, req, res) => {
  const body = req.body || {};
  const grade = num(body.grade);
  const subject = String(body.subject || '').trim();
  if (grade === null) return res.status(400).json({ success: false, error: 'grade is required' });
  if (!subject) return res.status(400).json({ success: false, error: 'subject is required' });
  if (!(await cellOffered(grade, subject, bodyUserId(body)))) return res.status(400).json(GRADE_NOT_OFFERED);

  const chapters = await Browse.listChapters(grade, subject, ...curriculumArgs(await teacherCurriculum(body)));
  return res.json({ success: true, chapters });
}));

/**
 * POST /api/internal/assessment/exercises
 * Body { grade, subject, chapterNumbers } → { success, enabled, chapters: [{ chapterNumber, title, exercises }] }
 *
 * AG row 21: her chapters' own exercise questions, for the "Pick from the book" tick-list. Off (app_settings
 * assessment_book_picker_enabled) → enabled false and nothing read, so the portal draws no picker.
 */
router.post('/assessment/exercises', requireInternalKey, assessmentRoute('exercises', async (_Browse, req, res) => {
  const body = req.body || {};
  const grade = num(body.grade);
  const subject = String(body.subject || '').trim();
  const chapters = Array.isArray(body.chapterNumbers) ? body.chapterNumbers.map(num).filter(Number.isInteger) : [];
  if (!Number.isInteger(grade)) return res.status(400).json({ success: false, error: 'grade is required' });
  if (!subject) return res.status(400).json({ success: false, error: 'subject is required' });
  if (!chapters.length) return res.status(400).json({ success: false, error: 'chapterNumbers is required' });
  if (!(await require('../services/assessment/seen-picked').isPickerOn())) return res.json({ success: true, enabled: false, chapters: [] });
  if (!(await cellOffered(grade, subject, bodyUserId(body)))) return res.status(400).json(GRADE_NOT_OFFERED);
  const curriculum = await teacherCurriculum(body);
  const { listExercises } = require('../services/assessment/book-exercises.service');
  const out = await listExercises({ grade, subject, chapterNumbers: chapters, curriculum: curriculumArgs(curriculum).length ? curriculum : null });
  return res.json({ success: true, enabled: true, chapters: out.chapters });
}));

/**
 * AG row 21 — the create request's ticked book questions: { picks: null } when none (or the picker is off, or
 * the paper takes nothing from the book), { picks, types } when good, { error } otherwise.
 */
async function bookPicks(body, { contentSource, subject, grade, chapters, QuestionTypes }) {
  if (!(contentSource === 'seen' || contentSource === 'both') || !Array.isArray(body.seenPicked) || !body.seenPicked.length) {
    return { picks: null };
  }
  const SeenPicked = require('../services/assessment/seen-picked');
  if (!(await SeenPicked.isPickerOn())) return { picks: null };
  const allowed = QuestionTypes.forSubject(subject, grade).filter((t) => t.category !== 'board').map((t) => t.id);
  const out = SeenPicked.clean(body.seenPicked, { allowed, chapters });
  if (out.error || !out.picks) return out;
  return { picks: out.picks, types: SeenPicked.toTypes(out.picks, (id) => QuestionTypes.categoryOf(id, subject, grade)) };
}

/**
 * POST /api/internal/assessment/topics
 * Body { grade, subject, chapterNumber } → { success, topics: [{ topicId, name, heading, headingOrder, sortOrder }] }
 *
 * The topic picker's list (assessment_topics, V1.6.18). Names and headings only: SLO codes never reach a
 * teacher's screen, and pages are resolved on the bot when the paper is made. A chapter not loaded → [].
 */
router.post('/assessment/topics', requireInternalKey, assessmentRoute('topics', async (_Browse, req, res) => {
  const body = req.body || {};
  const grade = num(body.grade);
  const subject = String(body.subject || '').trim();
  const chapterNumber = num(body.chapterNumber);
  if (!Number.isInteger(grade)) return res.status(400).json({ success: false, error: 'grade is required' });
  if (!subject) return res.status(400).json({ success: false, error: 'subject is required' });
  if (!Number.isInteger(chapterNumber)) return res.status(400).json({ success: false, error: 'chapterNumber is required' });
  if (!(await cellOffered(grade, subject, bodyUserId(body)))) return res.status(400).json(GRADE_NOT_OFFERED);

  // bd-6clakk.9 — off (or unreadable) → no topics, so the portal's Topics step steps aside until the A/B test.
  const { isAssessmentTopicCtaEnabled } = require('../config/feature-flags');
  if (!(await isAssessmentTopicCtaEnabled().catch(() => false))) return res.json({ success: true, topics: [] });

  const topics = (await chapterTopics(grade, subject, chapterNumber, await teacherCurriculum(body))).map((t) => ({
    topicId: t.topicId, name: t.name, heading: t.heading, headingOrder: t.headingOrder, sortOrder: t.sortOrder,
  }));
  return res.json({ success: true, topics });
}));

/**
 * One chapter's topics, from the book she gets (bd-97daxo.4): topics are keyed by the BOOK's
 * curriculum, which is hers where she has that book and ICT's otherwise. ICT asks nothing extra.
 */
async function chapterTopics(grade, subject, chapterNumber, curriculum) {
  const { listChapterTopics } = require('../services/assessment/topics/topics.repo');
  if (!curriculum || curriculum === 'ict') return listChapterTopics(grade, subject, chapterNumber);
  const book = await require('../services/book-curriculum.service').textbookCurriculum(curriculum, grade, subject);
  return book === 'ict'
    ? listChapterTopics(grade, subject, chapterNumber)
    : listChapterTopics(grade, subject, chapterNumber, { curriculum: book });
}

/**
 * Her chapters as one tidy list: numbers only, each once, in book order.
 * `chapterNumbers` wins over the scalar `chapterNumber` older portal builds send.
 */
function pickedChapters(body) {
  const raw = Array.isArray(body.chapterNumbers) ? body.chapterNumbers : [body.chapterNumber];
  const nums = raw.map(num).filter((n) => n !== null);
  return [...new Set(nums)].sort((a, b) => a - b);
}

/**
 * The pages several chapters cover, the way the WhatsApp Flow writes them
 * (assessment-gen-endpoint chapterPageRange): neighbouring chapters merged into
 * one span, so "11-20" + "21-30" reads "11-30". A chapter the contents page
 * never paginated contributes nothing rather than sinking the rest.
 */
function chapterPages(chapters, picked) {
  const spans = picked
    .map((n) => chapters.find((c) => c.chapter_number === n))
    .filter((c) => c && c.page_start != null && c.page_end != null)
    .map((c) => [Number(c.page_start), Number(c.page_end)])
    .sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const [lo, hi] of spans) {
    const last = merged[merged.length - 1];
    if (last && lo <= last[1] + 1) last[1] = Math.max(last[1], hi);
    else merged.push([lo, hi]);
  }
  return merged.length ? merged.map(([lo, hi]) => `${lo}-${hi}`).join(', ') : null;
}

/**
 * The refusals a board-pattern request can get, in one place. The app reads `errorCode` and holds
 * the Urdu; these are the assessment generator's own codes, not the lesson-plan lifecycle's.
 */
/** Which door a create came through; mirrors ORIGINS in assessment-request.service and the CHECK on assessment_requests.origin. */
const ORIGINS = ['report'];

const PATTERN_CODE = Object.freeze({
  OFF: 'PATTERN_OFF', INELIGIBLE: 'PATTERN_INELIGIBLE', SCOPE_CONFLICT: 'SCOPE_CONFLICT',
  NO_BUDGET: 'PATTERN_NO_BUDGET', ALREADY_GENERATING: 'ALREADY_GENERATING',
});

/**
 * The request for a board-pattern paper, once /assessment/create has accepted it.
 *
 * What the teacher chose is only WHERE the questions come from: the FDE
 * syllabus (scope 'fde' — the server resolves the pattern's own pages and
 * chapters), or chapters / pages exactly as an ordinary paper takes them. The
 * rest is the pattern's: one slot-tagged type entry per slot (the generator
 * fills slots, so these are not checked against the subject's own type list),
 * the count is the slots' sum, the marks are fixed (no budget), every question
 * is new, and the marking scheme always comes with it.
 */
async function createPatternRequest({ Browse, res, userId, grade, subject, pattern, scope, picked, pageRanges, answerLines, origin = null, onQueued = null, types = null }) {
  const Patterns = require('../services/assessment/patterns');
  const chapterNumber = picked.length === 1 ? picked[0] : null;

  const book = await Browse.bookFor(grade, subject);
  if (!book) {
    return res.status(400).json({ success: false, error: 'We do not have that book yet.' });
  }

  let pages;
  let chapters;
  let kind;
  if (scope === 'fde') {
    const fde = Patterns.scopeFor(pattern, subject);
    kind = 'fde';
    pages = fde.page_ranges;
    chapters = fde.chapters;
  } else if (pageRanges) {
    // Pages the teacher typed win over chapters, as on an ordinary paper.
    kind = 'pages';
    pages = pageRanges;
    chapters = picked.length ? picked : null;
  } else {
    // The same chapter checks an ordinary paper gets.
    kind = 'chapters';
    chapters = picked;
    const listed = await Browse.listChapters(grade, subject);
    if (picked.some((n) => !listed.some((c) => c.chapter_number === n))) {
      return res.status(400).json({ success: false, error: 'That chapter is not in this book.' });
    }
    pages = chapterPages(listed, picked);
    if (chapterNumber === null && !pages) {
      return res.status(400).json({ success: false, error: 'We do not have the pages for those chapters yet.' });
    }
  }

  // A G9-12 board pattern brings its own slot list (bd-5jmnfj.38.25.2); FDE ones come from the registry.
  const questionTypes = types || Patterns.expandTypes(pattern, subject);
  const questionCount = questionTypes.reduce((sum, t) => sum + t.count, 0);

  const AssessmentRequest = require('../services/assessment/assessment-request.service');
  const { requestId } = await AssessmentRequest.createAndQueue({
    userId,
    surface: 'portal',
    grade,
    subject,
    textbookId: book.id,
    // The FDE syllabus spans many chapters: no single chapter names the paper.
    chapterNumber: kind === 'fde' ? null : chapterNumber,
    chapterNumbers: chapters && chapters.length ? chapters : null,
    pageRanges: pages,
    contentSource: 'unseen',
    questionCount,
    seenCount: null,
    totalMarks: null,
    questionTypes,
    includeAnswerKey: true,
    answerLines: answerLines !== false,
    outputFormat: 'pdf',
    pattern,
    scope: { kind, chapters: chapters && chapters.length ? chapters : null, pages },
    ...(origin ? { origin } : {}),
  });

  if (onQueued) onQueued(requestId);
  return res.status(202).json({ success: true, requestId });
}

/** An FDE pattern: on the FDE subject list (none set = every subject) and eligible for this class. */
async function fdeEligible(Flags, Patterns, pattern, grade, subject) {
  const allowed = await Flags.fdePatternSubjects();
  const listed = allowed === null || allowed.includes(Patterns.normalise(subject));
  return listed && Patterns.isOffered(pattern) && Patterns.isEligible(pattern, grade, subject);
}

/**
 * One board-pattern create per class at a time, in this process. Each class key holds the tail of
 * a promise chain; a create waits for the one before it to answer, then reads. The bot runs as one
 * container per tier, so this closes the window without a database lock (no DDL for one guard).
 */
const classQueue = new Map();
function onePerClass(key, fn) {
  const before = classQueue.get(key) || Promise.resolve();
  const run = before.then(fn, fn);
  const tail = run.catch(() => {});
  classQueue.set(key, tail);
  tail.then(() => {
    if (classQueue.get(key) !== tail) return;
    classQueue.delete(key);
    justQueued.delete(key);
  });
  return run;
}

/**
 * The request a class was just given, kept only while other creates for that class are still
 * waiting behind it (and never past a few seconds): those taps arrived while it was being made,
 * so they are the same paper even if the database read behind the 409 has not caught up. A create
 * that arrives after the queue has drained is answered by the database alone, as before.
 */
const JUST_QUEUED_MS = 2000;
const justQueued = new Map();
function rememberQueued(key, id) {
  justQueued.set(key, { id, at: Date.now() });
}

/**
 * The topic scope of a plain create. { partial: false } when `topicIds` is absent, empty or covers the
 * chapter's whole topic set (the request is today's chapter request); { error } for a refusal; otherwise
 * { partial: true, pageRanges, scope: {kind:'topics', topicIds, slos} }. Exactly one chapter is needed,
 * and an id that is not that chapter's (unknown, or another chapter's) is refused.
 */
async function resolveTopicScope(body, { grade, subject, picked, curriculum = 'ict' }) {
  const ids = Array.isArray(body.topicIds) ? body.topicIds.map((t) => String(t)).filter(Boolean) : [];
  if (!ids.length) return { partial: false };
  if (picked.length !== 1) return { error: 'Topics belong to one chapter. Pick one chapter.' };
  const { resolveTopics, TopicNotFound } = require('../services/assessment/topics/resolve');
  const all = await chapterTopics(grade, subject, picked[0], curriculum);
  let resolved;
  try { resolved = resolveTopics(all, ids); } catch (err) {
    if (err instanceof TopicNotFound) return { error: 'One of those topics is not in this chapter.' };
    throw err;
  }
  if (resolved.isAll) return { partial: false };
  if (!resolved.pageRanges) return { error: 'We do not have the pages for those topics yet.' };
  return {
    partial: true,
    pageRanges: resolved.pageRanges,
    scope: {
      kind: 'topics',
      topicIds: resolved.topics.map((t) => t.topicId),
      // Ticked topics by name, so a topic whose skills another ticked topic already lists still shows on the key.
      topics: resolved.topics.map((t) => ({ topicId: t.topicId, name: t.name })),
      slos: resolved.slos,
    },
  };
}

/**
 * POST /api/internal/assessment/create
 * Body { userId, grade, subject, chapterNumbers|chapterNumber|pageRanges, ... } → 202 { success, requestId }
 *
 * Several chapters are stored the way the WhatsApp Flow stores them (submit()):
 * `chapter_number` stays null — the orchestrator would load only that one
 * chapter — and the union of their pages goes in `page_ranges`, which it loads
 * range by range. One chapter still names itself.
 *
 * 202, not 200: the paper does not exist yet. Generation is a queued job that
 * runs about a minute, and the caller polls /status.
 *
 * `userId` comes from the PORTAL'S SESSION, never from a browser. It is a body
 * field here because this is a server-to-server call behind a shared secret —
 * the same rule the certificates and LP clients follow.
 */
router.post('/assessment/create', requireInternalKey, assessmentRoute('create', async (Browse, req, res) => {
  const body = req.body || {};
  const userId = String(body.userId || '').trim();
  const grade = num(body.grade);
  const subject = String(body.subject || '').trim();
  const picked = pickedChapters(body);
  const chapterNumber = picked.length === 1 ? picked[0] : null;
  const pageRanges = body.pageRanges ? String(body.pageRanges).trim() : null;
  const questionCount = num(body.questionCount);

  if (!userId) return res.status(400).json({ success: false, error: 'userId is required' });
  if (grade === null) return res.status(400).json({ success: false, error: 'grade is required' });
  if (!subject) return res.status(400).json({ success: false, error: 'subject is required' });
  // The grade gate runs before the pattern branch and before bookFor: a hidden grade is refused
  // whatever else the request asks for (contract 1 §3 E3a, E4c).
  if (!(await cellOffered(grade, subject, userId, { pattern: Boolean(body.pattern) }))) return res.status(400).json(GRADE_NOT_OFFERED);
  // Which door the paper came through (bd-pw1ccr.1): 'report' from the Class Quiz Traffic Light report's button.
  const origin = body.origin == null || body.origin === '' ? null : String(body.origin);
  if (origin !== null && !ORIGINS.includes(origin)) {
    return res.status(400).json({ success: false, error: 'Unknown origin.' });
  }

  // A board-pattern paper takes its own path: the pattern fixes the types, the
  // count and the marks, so none of the checks below apply to it. The refusals
  // run in a fixed order — flag first, so a switched-off pattern never reveals
  // whether this class would have been eligible.
  const pattern = body.pattern ? String(body.pattern).trim() : null;
  if (pattern) {
    const Flags = require('../config/feature-flags');
    // A G9-12 board pattern (bd-5jmnfj.38.25.2) has its own flag and its own eligibility; the FDE subject list is not its.
    const Board = require('../services/assessment/patterns/board');
    const board = Board.isBoard(pattern);
    let on = false;
    try { on = await (board ? Flags.isAssessmentBoardPatternEnabled() : Flags.isAssessmentFdePatternEnabled()); } catch (_) { on = false; }
    if (!on) {
      return res.status(400).json({
        success: false,
        error: 'Board-pattern papers are off right now. Make your own paper or try later.',
        errorCode: PATTERN_CODE.OFF,
      });
    }
    const Patterns = require('../services/assessment/patterns');
    // A GB teacher is refused like any pattern her class does not have (patternsOfferedTo): a hand-built request too.
    const eligible = (await patternsOfferedTo(userId)) && (board
      ? Board.isEligible(pattern, grade, subject)
      : await fdeEligible(Flags, Patterns, pattern, grade, subject));
    if (!eligible) {
      return res.status(400).json({
        success: false,
        error: 'That board pattern is not available for this grade and subject.',
        errorCode: PATTERN_CODE.INELIGIBLE,
      });
    }
    const fdeScope = body.scope === 'fde';
    if (fdeScope && board) {
      return res.status(400).json({
        success: false, error: 'A board paper takes chapters or pages.', errorCode: PATTERN_CODE.SCOPE_CONFLICT,
      });
    }
    if (fdeScope && (picked.length || pageRanges)) {
      return res.status(400).json({
        success: false, error: 'Send either the FDE syllabus or chapters, not both.', errorCode: PATTERN_CODE.SCOPE_CONFLICT,
      });
    }
    if (!fdeScope && picked.length === 0 && !pageRanges) {
      return res.status(400).json({ success: false, error: 'chapterNumbers or pageRanges is required' });
    }
    // Any budget at all, even one that matches: the pattern's marks are the
    // board's, and a number from the form could only ever disagree with them.
    if (body.totalMarks != null && body.totalMarks !== '') {
      return res.status(400).json({
        success: false, error: 'Board-pattern papers fix their marks.', errorCode: PATTERN_CODE.NO_BUDGET,
      });
    }
    // The read and the insert are one step per class: three taps at once (a retry after a
    // timed-out POST, Check open in two tabs) would otherwise all read "nothing in flight" before
    // any of them wrote, and make three papers.
    const classKey = [userId, grade, Patterns.normalise(subject), pattern].join('|');
    return onePerClass(classKey, async () => {
      const AssessmentRequest = require('../services/assessment/assessment-request.service');
      const recent = justQueued.get(classKey);
      const busy = (recent && Date.now() - recent.at < JUST_QUEUED_MS ? { id: recent.id } : null)
        || await AssessmentRequest.findGenerating({ userId, grade, subject, pattern, withinMinutes: 10 });
      if (busy) {
        return res.status(409).json({
          success: false, error: 'A paper for this class is being made.', errorCode: PATTERN_CODE.ALREADY_GENERATING, requestId: busy.id,
        });
      }
      return createPatternRequest({
        Browse, res, userId, grade, subject, pattern, scope: fdeScope ? 'fde' : null,
        picked, pageRanges, answerLines: body.answerLines, origin,
        onQueued: (id) => rememberQueued(classKey, id),
        types: board ? Board.expandTypes(pattern, subject) : null,
      });
    });
  }

  if (picked.length === 0 && !pageRanges) {
    return res.status(400).json({ success: false, error: 'chapterNumbers or pageRanges is required' });
  }

  // A paper on some of one chapter's topics. None, or every one ticked, is the whole chapter: that
  // request goes on below exactly as it always has.
  // Her curriculum (bd-97daxo.4) — a plain paper only: a board pattern is written against ICT's
  // books (its own page ranges), so createPatternRequest above never asks.
  const curriculum = await teacherCurriculum(body);
  const own = curriculumArgs(curriculum);

  const topicScope = await resolveTopicScope(body, { grade, subject, picked, curriculum });
  if (topicScope.error) return res.status(400).json({ success: false, error: topicScope.error });
  const byTopics = topicScope.partial;
  // She came by the topics door (some or every topic ticked): her stems ride along either way.
  const viaTopics = byTopics || (Array.isArray(body.topicIds) && body.topicIds.some(Boolean));

  // The cap is enforced HERE as well as offered by /options. A form that reads
  // the cap is a convenience; a server that enforces it is the actual rule, and
  // the request row's own CHECK allows up to 60.
  const QuestionTypes = require('../services/assessment/question-types');
  // AG row 12: the count is the printed items (up to MAX_ITEMS); the 50-question rule is checked on the types below,
  // where a group of MCQs, blanks or true/false under one heading counts as one.
  const parsed = QuestionTypes.parsePaperSize(
    questionCount === null ? QuestionTypes.DEFAULT_QUESTIONS : questionCount);
  if (!parsed.ok) return res.status(400).json({ success: false, error: parsed.message });

  const book = await Browse.bookFor(grade, subject, ...own);
  if (!book) {
    return res.status(400).json({ success: false, error: 'We do not have that book yet.' });
  }

  // bd-fmf24g.6 — the three choices the WhatsApp Flow offers and this route used to drop, held to
  // the Flow's own rules (question-types.js parsers; planCounts() in the generation service).
  const contentSource = body.contentSource || 'unseen';

  // The marks budget (the Flow's QUESTIONS screen): optional, but a number she gave is held to its range.
  const budget = QuestionTypes.parseTotalMarks(body.totalMarks == null ? '' : body.totalMarks);
  if (!budget.ok) return res.status(400).json({ success: false, error: budget.message });

  // Mix: how many from the book (SEEN_COUNT). Seen may not take the whole paper — the Unseen part
  // needs at least one question. Carried only on Mix, as submit() does.
  let seenCount = null;
  if (contentSource === 'both' && body.seenCount != null && body.seenCount !== '') {
    const seen = QuestionTypes.parseQuestionCount(body.seenCount);
    if (!seen.ok) return res.status(400).json({ success: false, error: seen.message });
    if (seen.count >= parsed.count) {
      return res.status(400).json({ success: false, error: 'Leave room for new questions.' });
    }
    seenCount = seen.count;
  }
  // bd-e5n2jf — Seen per-type counts (Mubashar Zia, 20 Nov): on Seen and Mix she may say how many of
  // each type come from the book, from the same list as Unseen. Seen: the paper is their sum. Mix:
  // their sum is the Seen part. Absent, the single Seen number above is used, as before.
  // AG row 21 — the book questions she ticked (Pick from the book). They ARE her Seen part: counted per type
  // into seenTypes below, so every rule after this holds unchanged. Ignored with the picker off.
  const book21 = await bookPicks(body, { contentSource, subject, grade, chapters: picked, QuestionTypes });
  if (book21.error) return res.status(400).json({ success: false, error: book21.error });
  const seenPicked = book21.picks;
  const askedSeenTypes = seenPicked ? book21.types : body.seenTypes;
  let seenTypes = null;
  let paperCount = parsed.count;
  if ((contentSource === 'seen' || contentSource === 'both')
      && Array.isArray(askedSeenTypes) && askedSeenTypes.length) {
    const allowed = QuestionTypes.forSubject(subject, grade).filter((t) => t.category !== 'board').map((t) => t.id);
    seenTypes = [];
    for (const t of askedSeenTypes) {
      const id = String((t && t.id) || '').trim();
      const n = Number(t && t.count);
      if (!allowed.includes(id)) {
        return res.status(400).json({ success: false, error: `${id || 'That type'} is not a question type for this subject.` });
      }
      if (!Number.isInteger(n) || n < 1) {
        return res.status(400).json({ success: false, error: `How many ${id}? Type a number of 1 or more.` });
      }
      seenTypes.push({ id, count: n, category: QuestionTypes.categoryOf(id, subject, grade) });
    }
    const seenSum = QuestionTypes.parsePaperSize(seenTypes.reduce((s, t) => s + t.count, 0));
    if (!seenSum.ok) return res.status(400).json({ success: false, error: seenSum.message });
    if (contentSource === 'seen') {
      paperCount = seenSum.count;
    } else {
      if (seenSum.count >= parsed.count) {
        return res.status(400).json({ success: false, error: 'Leave room for new questions.' });
      }
      seenCount = seenSum.count;
    }
  }
  // The questions the types are for: the whole paper, less the ones lifted from the book on Mix.
  const unseenTarget = parsed.count - (seenCount || 0);

  // How many of each type (COUNTS): hers, used as given — never re-spread — and they must add up
  // to the Unseen part. Type names alone keep today's even spread; nothing keeps the default mix.
  const asked = Array.isArray(body.questionTypes) ? body.questionTypes.filter(Boolean) : [];
  let types;
  if (asked.length && asked.every((t) => typeof t === 'object')) {
    const allowed = QuestionTypes.forSubject(subject, grade).map((t) => t.id);
    types = [];
    for (const t of asked) {
      const id = String(t.id || '').trim();
      const n = Number(t.count);
      if (!allowed.includes(id)) {
        return res.status(400).json({ success: false, error: `${id || 'That type'} is not a question type for this subject.` });
      }
      if (!Number.isInteger(n) || n < 1) {
        return res.status(400).json({ success: false, error: `How many ${id}? Type a number of 1 or more.` });
      }
      const type = { id, count: n, category: QuestionTypes.categoryOf(id, subject, grade) };
      // bd-6clakk.12 — her ticked stems, kept as text on a paper from the topics door; none ticked = Rumi chooses.
      if (viaTopics) {
        const picked = require('../services/assessment/topics/stems').resolveStems(subject, grade, id, t.stems);
        if (picked.error) return res.status(400).json({ success: false, error: picked.error });
        if (picked.stems.length) type.stems = picked.stems;
      }
      types.push(type);
    }
    const total = types.reduce((s, t) => s + t.count, 0);
    if (total !== unseenTarget) {
      return res.status(400).json({
        success: false,
        error: `The types add up to ${total}, but the paper has ${unseenTarget} new questions.`,
      });
    }
  } else if (asked.length) {
    types = QuestionTypes.withCounts(asked, unseenTarget, subject, grade);
  } else {
    types = QuestionTypes.defaultMix(subject, grade, unseenTarget);
  }
  // The 50-question rule (AG row 12): each group under one heading is one, each written question one.
  const seenPart = seenTypes ? QuestionTypes.limitCount(seenTypes) : (contentSource === 'seen' ? paperCount : (seenCount || 0));
  const counted = seenPart + (contentSource === 'seen' ? 0 : QuestionTypes.limitCount(types));
  if (counted > QuestionTypes.MAX_QUESTIONS) {
    return res.status(400).json({
      success: false,
      error: `That is ${counted} questions. A paper can hold up to ${QuestionTypes.MAX_QUESTIONS} — a group of MCQs, blanks or true/false counts as one.`,
    });
  }

  // She picked a chapter, not pages — but the row should still say which pages
  // it covers, so a request is readable later without re-reading a contents
  // page that a re-import can change underneath it.
  let pages = byTopics ? topicScope.pageRanges : pageRanges;
  if (!pages && picked.length) {
    const chapters = await Browse.listChapters(grade, subject, ...own);
    if (picked.some((n) => !chapters.some((c) => c.chapter_number === n))) {
      return res.status(400).json({ success: false, error: 'That chapter is not in this book.' });
    }
    pages = chapterPages(chapters, picked);
    // With no single chapter to load by number, the pages ARE the paper.
    if (chapterNumber === null && !pages) {
      return res.status(400).json({ success: false, error: 'We do not have the pages for those chapters yet.' });
    }
  }

  const AssessmentRequest = require('../services/assessment/assessment-request.service');
  const { requestId } = await AssessmentRequest.createAndQueue({
    userId,
    surface: 'portal',
    grade,
    subject,
    textbookId: book.id,
    // A topic paper names no chapter: its pages are the resolved ranges (spec §6), loaded range by range.
    chapterNumber: byTopics ? null : chapterNumber,
    chapterNumbers: picked.length ? picked : null,
    pageRanges: pages,
    contentSource,
    questionCount: paperCount,
    seenCount,
    totalMarks: budget.marks,
    questionTypes: types,
    ...(seenTypes ? { seenTypes } : {}),
    ...(seenPicked ? { seenPicked } : {}),
    // Every paper gets a key; the portal no longer offers the choice (bd-bfnsk).
    includeAnswerKey: true,
    answerLines: body.answerLines !== false,
    // bd-ipoxhx.5 — Save paper; only a tick sends it, so every other request is unchanged.
    ...(body.compact === true ? { compact: true } : {}),
    // bd-nr8mrm.3: the pages she wants it to fit; only a real 1-5 is sent.
    ...(PageFit.pageTarget(body.pageCount) ? { pages: PageFit.pageTarget(body.pageCount) } : {}),
    outputFormat: body.outputFormat || 'pdf',
    ...(byTopics ? { paperKind: 'topic', scope: topicScope.scope } : {}),
    ...(origin ? { origin } : {}),
    // The worker reads her book's pages (bd-97daxo.4); absent for ICT, so the call is unchanged.
    ...(own.length ? { curriculum } : {}),
  });

  return res.status(202).json({ success: true, requestId });
}));

/**
 * POST /api/internal/assessment/status
 * Body { requestId, userId } → { success, status, paperId?, errorCode? }
 *
 * "Not ready" is a 200, not a 404 — the same rule the LP endpoints follow, so
 * the page can tell STILL WORKING from WE ARE BROKEN. A failed paper returns
 * its error code, so she can be told which real thing went wrong (no content on
 * those pages, the model returned nothing usable, the render died) rather than
 * a generic apology.
 */
router.post('/assessment/status', requireInternalKey, assessmentRoute('status', async (Browse, req, res) => {
  const body = req.body || {};
  const requestId = String(body.requestId || '').trim();
  const userId = String(body.userId || '').trim();
  if (!requestId) return res.status(400).json({ success: false, error: 'requestId is required' });
  if (!userId) return res.status(400).json({ success: false, error: 'userId is required' });

  const state = await Browse.requestStatus(requestId, userId);
  return res.json({ success: true, ...state });
}));

/**
 * POST /api/internal/assessment/download
 * Body { paperId, userId, artifact? } → { success, available, url?, filename? }
 *
 * `available: false` with a 200 covers four situations a caller should treat
 * identically: not hers, does not exist, not finished, or an answer key whose
 * location was never recorded (every paper before V1.4.2). None of them says
 * which — ownership is checked in the query, so someone else's paper is
 * indistinguishable from a missing one.
 */
router.post('/assessment/download', requireInternalKey, assessmentRoute('download', async (Browse, req, res) => {
  const body = req.body || {};
  const paperId = String(body.paperId || '').trim();
  const userId = String(body.userId || '').trim();
  const artifact = body.artifact === 'answer_key' ? 'answer_key' : 'paper';
  if (!paperId) return res.status(400).json({ success: false, error: 'paperId is required' });
  if (!userId) return res.status(400).json({ success: false, error: 'userId is required' });

  const hit = await Browse.paperDownloadUrl(paperId, userId, artifact);
  return res.json({ success: true, ...hit });
}));

/**
 * POST /api/internal/assessment/papers
 * Body { userId, page?, pageSize?, grade?, subject? } → { success, papers, total, page }
 *
 * Her papers, newest first, filterable on the same two axes she chose when
 * making one. A teacher accumulates papers across a term, so this is browsing
 * rather than a recent-items strip.
 */
router.post('/assessment/papers', requireInternalKey, assessmentRoute('papers', async (Browse, req, res) => {
  const body = req.body || {};
  const userId = String(body.userId || '').trim();
  if (!userId) return res.status(400).json({ success: false, error: 'userId is required' });

  const out = await Browse.listPapers(userId, {
    page: num(body.page) || 1,
    pageSize: num(body.pageSize) || 10,
    grade: num(body.grade),
    subject: body.subject ? String(body.subject).trim() : null,
  });
  return res.json({ success: true, ...out });
}));

// Editing a paper from the portal (bd-hb8qs) — its own file; see its header.
router.use(require('./internal-assessment-edit.routes'));
// A paper's own questions for the portal's paper page (bd-fmf24g.31) — its own file; see its header.
router.use(require('./internal-assessment-view.routes'));
// Class attendance for the teacher portal v2 (bd-fmf24g.7) — its own file; see its header.
router.use(require('./internal-attendance.routes'));
// bd-fmf24g.30 — Send on WhatsApp from a portal screen (template only, the real result).
router.use(require('./internal-share.routes'));
router.use(require('./internal-lp612-own.routes')); // bd-snkn32 Make my own — its own file; see its header.
router.use(require('./internal-lp612-own-rating.routes')); // bd-snkn32.11 her rating of her own plan
router.use(require('./internal-lp612-shelf.routes')); // bd-snkn32.42 shelf + human check — see its header.
router.use(require('./internal-fln-send.routes')); // FLN Send to teacher (PR-E) — its own file; see its header.

// ─── coaching ───────────────────────────────────────────────────────────────
//
// The portal's coaching screens built their own score breakdown from six
// hardcoded OECD goal names reading scores.goal1_total…goal5_total. Every
// NIETE region is configured for FICO and a FICO session contains none of
// those keys, so five bars rendered zero under labels her framework has never
// used — silently, because each read carried a `|| 0`.
//
// The bot already dispatches five frameworks through one adapter to render her
// report image. This exposes the same thing, one level deeper (indicators and
// their evidence quotes, which a browser has room for and a 1080px image does
// not). The portal holds NO framework logic and never names a domain.

/** Shared wrapper: one require, one catch, one shape. Mirrors lpBrowseRoute. */
function coachingRoute(name, handler) {
  return async (req, res) => {
    try {
      const Breakdown = require('../services/coaching/coaching-breakdown.service');
      return await handler(Breakdown, req, res);
    } catch (error) {
      logToFile('❌ Internal coaching API failed', { route: name, error: error?.message }, 'error');
      return res.status(500).json({ success: false, error: 'Coaching breakdown failed' });
    }
  };
}

/**
 * POST /api/internal/coaching/breakdown
 * Body { analysisData, language? } → { success, breakdown }
 *
 * `breakdown: null` is a real answer with a 200 — the session exists but has
 * not been scored yet. A caller must be able to tell that from "scored zero",
 * which is exactly the distinction the portal's `|| 0` destroyed.
 *
 * The ANALYSIS is passed in rather than the session id being looked up here:
 * the portal has already fetched the row (and checked that it is hers) before
 * it calls, so a second read would be a second chance to get ownership wrong.
 */
router.post('/coaching/breakdown', requireInternalKey, coachingRoute('breakdown', async (Breakdown, req, res) => {
  const body = req.body || {};
  const analysisData = body.analysisData;
  if (!analysisData || typeof analysisData !== 'object') {
    return res.status(400).json({ success: false, error: 'analysisData is required' });
  }
  const language = typeof body.language === 'string' ? body.language : 'en';
  return res.json({ success: true, breakdown: Breakdown.buildBreakdown(analysisData, language) });
}));

// ─── lesson plans, grades 6-12 ──────────────────────────────────────────────
//
// The portal's catalogue stops at grade 5. On WhatsApp a teacher reaches 5,466
// segments across grades 6-12, and where no lesson has been written yet the
// bot writes one on the spot.
//
// TWO THINGS MAKE THIS LANE DIFFERENT FROM /lp/v8/* ABOVE.
//
// 1. K-5 lessons are pre-rendered: a lesson exists iff its PDF is uploaded. A
//    6-12 SEGMENT always exists; only ~8% have a render on today's template.
//    So `ready` is a per-lesson fact the browse endpoints report, and a tap on
//    a lesson that is not ready starts real work.
// 2. That work takes a MEDIAN OF 172 SECONDS (p90 314s, measured over all 473
//    completed renders on production). The portal therefore cannot use the
//    request/response shape the AG uses for a ~25s job. `/request` answers 202
//    with a state, and the browser polls `/status`.
//
// As with the LP catalogue and the AG, the portal holds no lp612 logic and
// reads no lp612 table — everything here goes through the same services the
// WhatsApp Flow uses.

/** Shared wrapper: one require, one catch, one shape. Mirrors lpBrowseRoute. */
function lp612Route(name, handler) {
  return async (req, res) => {
    try {
      const Browse = require('../services/lp612-browse.service');
      return await handler(Browse, req, res);
    } catch (error) {
      logToFile('❌ Internal LP 6-12 API failed', { route: name, error: error?.message }, 'error');
      return res.status(500).json({ success: false, error: 'Lesson-plan lookup failed' });
    }
  };
}

/**
 * POST /api/internal/lp612/grades
 * Body {} → { success, grades: [{ grade }] }
 */
// Queue #71 (operator, 9 Nov: "GB should follow the currently ict 6-12 one"): the Grades 6-12 lists are every
// teacher's. On 6 Nov they were refused to a region whose books stop at Grade 5 (GB); now, where her
// region has no 6-12 book, she gets ICT's, as an ICT teacher does — #4091's fallback, which lp612-browse applies
// through her curriculum and the serving guard (lp612-gb-delivery refusesCurriculum) already allows. The WhatsApp
// Flow's polite Grade 6+ refusal (pakistan-lp-endpoint) is unchanged: prod redirects lesson asks to the app.
router.post('/lp612/grades', requireInternalKey, lp612Route('grades', async (Browse, req, res) => {
  const all = await Browse.listGrades(...curriculumArgs(await teacherCurriculum(req.body)));
  // bd-qchgya — only the grades her region's book list covers (GB: up to 10, never 11-12). No list: every grade.
  const [shelf] = await shelfArgs(req.body);
  const grades = shelf ? all.filter((g) => TeacherBooks.gradeCovered(Number(g && typeof g === 'object' ? g.grade : g), shelf)) : all;
  return res.json({ success: true, grades });
}));


/**
 * POST /api/internal/lp612/subjects
 * Body { grade } → { success, subjects: [{ subject, lesson_count }] }
 */
router.post('/lp612/subjects', requireInternalKey, lp612Route('subjects', async (Browse, req, res) => {
  const grade = num((req.body || {}).grade);
  if (grade === null) return res.status(400).json({ success: false, error: 'grade is required' });

  const opts = curriculumArgs(await teacherCurriculum(req.body))[0] || {};
  // bd-la9f5e — with a region list, only the ICT 6-12 books on it (GB: no Zarai Taleem). ICT: unchanged call.
  const [bookKeys] = await shelfArgs(req.body);
  const args = bookKeys ? [{ ...opts, bookKeys }] : curriculumArgs(opts.curriculum);
  const subjects = await Browse.listSubjects(grade, ...args);
  return res.json({ success: true, subjects });
}));

/**
 * POST /api/internal/lp612/chapters
 * Body { grade, subject } → { success, chapters: [...] }
 */
router.post('/lp612/chapters', requireInternalKey, lp612Route('chapters', async (Browse, req, res) => {
  const body = req.body || {};
  const grade = num(body.grade);
  const subject = String(body.subject || '').trim();
  if (grade === null) return res.status(400).json({ success: false, error: 'grade is required' });
  if (!subject) return res.status(400).json({ success: false, error: 'subject is required' });

  const chapters = await Browse.listChapters(grade, subject, ...curriculumArgs(await teacherCurriculum(body)));
  return res.json({ success: true, chapters });
}));

/**
 * POST /api/internal/lp612/lessons
 * Body { grade, subject, chapterKey, lang?, userId? } → { success, lessons: [{ …, ready, sent }] }
 * (`sent`: reached `userId` on WhatsApp — bd-5rz1v.14; false for all without a userId)
 *
 * `ready` is the field the UI must not drop. ~92% of taps are a cold miss, and
 * a teacher is entitled to know she is starting a three-minute job BEFORE she
 * starts it.
 */
router.post('/lp612/lessons', requireInternalKey, lp612Route('lessons', async (Browse, req, res) => {
  const body = req.body || {};
  const grade = num(body.grade);
  const subject = String(body.subject || '').trim();
  const chapterKey = String(body.chapterKey || '').trim();
  if (grade === null) return res.status(400).json({ success: false, error: 'grade is required' });
  if (!subject) return res.status(400).json({ success: false, error: 'subject is required' });
  if (!chapterKey) return res.status(400).json({ success: false, error: 'chapterKey is required' });

  const lang = clampLanguage(body.lang);
  // bd-5rz1v.14 — the teacher whose ✓✓ Sent marks the list (the portal passes its session's).
  const userId = String(body.userId || '').trim() || null;
  const lessons = await Browse.listLessons(grade, subject, chapterKey, lang, userId,
    ...curriculumArgs(await teacherCurriculum(body)));
  return res.json({ success: true, lessons });
}));

/**
 * POST /api/internal/lp612/request
 * Body { segmentId, userId, lang? } → 202 { success, state, renderId?, url? }
 *
 * ALWAYS 202, NEVER 200-with-a-file, even on a cache hit. The four states the
 * serving path can answer with (`cache_hit`, `joined`, `retry`, `queued`) are
 * the same four whatever the surface, and a caller that has to handle "your
 * lesson is being written" anyway is not helped by a second, faster-looking
 * shape for the ~8% of taps that hit. One code path in the browser.
 *
 * `surface: 'portal'` is set HERE and is not read from the body — the same
 * rule the AG's `deliveryFor(surface)` follows. A body-supplied surface is one
 * forged request away from WhatsApping a lesson to a number the caller chose.
 */
router.post('/lp612/request', requireInternalKey, async (req, res) => {
  try {
    const body = req.body || {};
    const segmentId = String(body.segmentId || '').trim();
    const userId = String(body.userId || '').trim();
    if (!segmentId) return res.status(400).json({ success: false, error: 'segmentId is required' });
    if (!userId) return res.status(400).json({ success: false, error: 'userId is required' });

    const Serving = require('../services/lp612-serving.service');
    const out = await Serving.requestLesson({
      segmentId,
      userId,
      lang: clampLanguage(body.lang),
      surface: 'portal',
      correlationId: body.correlationId || null,
      // bd-4joiqz — a leader READING the plan (the portal decided it from users): their claim on the render is kept
      // (status/file need it), but their ask writes no lifecycle row (lp612-lifecycle.service isLeaderReader).
      ...(body.reader === 'leader' ? { reader: 'leader' } : {}),
    });

    // `held` and `not_found` are real answers about a real request, not server
    // faults — 404/403 rather than a 5xx, so the browser can say something true.
    if (out.outcome === 'not_found') {
      return res.status(404).json({ success: false, error: 'That lesson is not in the catalogue' });
    }
    // Queue #71 — the GB lane's "not on request" answers (writing off, a book never written on request, a curriculum
    // that is not hers) are a refusal too: without this they fell through to a 202 with no render to poll.
    if (out.outcome === 'held' || out.outcome === 'wrong_curriculum' || String(out.outcome || '').startsWith('gb_')) {
      return res.status(403).json({ success: false, error: 'That lesson is not available yet' });
    }
    if (out.outcome === 'error' || out.outcome === 'deliver_failed') {
      return res.status(500).json({ success: false, error: 'Could not start that lesson' });
    }

    return res.status(202).json({
      success: true,
      state: out.outcome === 'cache_hit' ? 'ready' : 'authoring',
      renderId: out.renderId || null,
      r2Key: out.r2Key || null,
      oneScreen: out.oneScreen || null,
    });
  } catch (error) {
    logToFile('❌ Internal LP 6-12 request failed', { error: error?.message }, 'error');
    return res.status(500).json({ success: false, error: 'Could not start that lesson' });
  }
});

/**
 * POST /api/internal/lp612/status
 * Body { renderId, userId } → { success, state, url?, oneScreen?, errorCode? }
 *
 * The poll. `state` is one of ready | authoring | failed, and a `ready` answer
 * carries a freshly presigned URL — never a raw R2 key, and never a URL minted
 * earlier and cached, because a presigned link expires.
 *
 * A render this teacher has no claim on answers 404, identically to one that
 * does not exist. Distinguishing them would let a caller enumerate other
 * teachers' renders by id.
 */
router.post('/lp612/status', requireInternalKey, lp612Route('status', async (Browse, req, res) => {
  const body = req.body || {};
  const renderId = String(body.renderId || '').trim();
  const userId = String(body.userId || '').trim();
  if (!renderId) return res.status(400).json({ success: false, error: 'renderId is required' });
  if (!userId) return res.status(400).json({ success: false, error: 'userId is required' });

  const row = await Browse.renderStatus(renderId, userId);
  if (!row) return res.status(404).json({ success: false, error: 'No such lesson request' });

  if (row.status === 'ready' && row.r2_key) {
    const { buildR2PublicUrl, getPresignedUrl } = require('../storage/r2');
    return res.json({
      success: true,
      state: 'ready',
      // bd-zrdvmi.70 — `download: true` (the app's Download PDF): an attachment the phone saves, named for the plan.
      url: body.download === true
        ? await getPresignedUrl(buildR2PublicUrl(row.r2_key), 3600,
          { disposition: 'attachment', filename: `${row.segment_id || 'lesson-plan'}.pdf` })
        : await getPresignedUrl(buildR2PublicUrl(row.r2_key)),
      oneScreen: row.one_screen || null,
      segmentId: row.segment_id,
      // bd-5rz1v.15 — the document's language: with segmentId, the plan the portal records an
      // open against (a render id is not stable across template versions).
      lang: row.lang || null,
      // bd-snkn32.15 — an own plan: how many of her two changes are left, and its band (grades 1–5 or 6–12).
      ...require('../services/lp-own-edit-guard').statusFields(row),
    });
  }

  return res.json({
    success: true,
    // A `ready` row with no key is NOT ready — presigning `undefined` fails far
    // from here with nothing useful logged. The serving path makes the same
    // judgement for the same reason.
    state: row.status === 'failed' ? 'failed' : 'authoring',
    errorCode: row.error_code || null,
    segmentId: row.segment_id,
    startedAt: row.started_at || null,
  });
}));

/**
 * POST /api/internal/lp612/mine
 * Body { userId } → { success, lessons: [...] }
 *
 * "My lesson plans". Authoring takes a median of 172 seconds, so a teacher
 * WILL navigate away — without this list the lesson we already paid for is
 * lost to her.
 *
 * Deliberately does NOT presign every row: a list of fifty would mint fifty
 * URLs, most never clicked, all expiring. The list says which are ready; the
 * download endpoint mints one when she asks for it.
 */
router.post('/lp612/mine', requireInternalKey, lp612Route('mine', async (Browse, req, res) => {
  const userId = String((req.body || {}).userId || '').trim();
  if (!userId) return res.status(400).json({ success: false, error: 'userId is required' });

  const rows = await Browse.myRenders(userId);
  const segments = await Promise.all(rows.map((r) => Browse.segmentById(r.segment_id)));

  return res.json({
    success: true,
    lessons: rows.map((r, i) => ({
      renderId: r.id,
      segmentId: r.segment_id,
      state: r.status === 'ready' && r.r2_key
        ? 'ready'
        : (r.status === 'failed' ? 'failed' : 'authoring'),
      lang: r.lang,
      startedAt: r.started_at || null,
      completedAt: r.completed_at || null,
      errorCode: r.error_code || null,
      // Null when the segment has since been superseded or withheld — the render
      // still happened, and hiding the row would be stranger than naming it thinly.
      title: segments[i] ? (segments[i].subtopic_title || segments[i].menu_title) : null,
      grade: segments[i] ? segments[i].grade : null,
      subject: segments[i] ? segments[i].subject : null,
    })),
  });
}));

// ─── training bands, language, capstone ─────────────────────────────────────
//
// THE BUG THESE CLOSE. Saving your grades in Teacher Training answered 500:
//
//   POST /training/bands
//   Error: Cannot find module 'dotenv'
//   Require stack:
//     /app/bot/shared/config/supabase.js
//     /app/bot/shared/services/training/band-selection.service.js
//     /app/dashboard/routes/portal.routes.js
//
// Not a missing dependency — `dashboard/package.json` declares dotenv and
// @supabase/supabase-js and both are installed. Node resolves from the
// REQUIRING FILE'S directory, so a file under /app/bot/ searches
// /app/bot/node_modules then /app/node_modules, and never
// /app/dashboard/node_modules where they live. The portal service builds with
// `npm install` at the repo ROOT, whose package.json declares four packages
// and not these; bot/ is never installed on that service at all.
//
// This is the same trap `dashboard/services/certificates.service.js` documents
// in its own docblock — "not a style choice; module resolution forces it" —
// and the same one the lesson-plan enqueue fell into, where a swallowed
// require degraded silently for two days.
//
// THREE routes were affected, not the one reported: the bands save, the
// language change, and the capstone (staging-only today, so it would have
// broken on promotion). All three do a DATABASE WRITE through the bot, which
// is what drags the Supabase client — and dotenv — into the portal's process.

/** Shared wrapper: one require, one catch, one shape. Mirrors lpBrowseRoute. */
function bandsRoute(name, handler) {
  return async (req, res) => {
    try {
      const Bands = require('../services/training/band-selection.service');
      return await handler(Bands, req, res);
    } catch (error) {
      logToFile('❌ Internal bands API failed', { route: name, error: error?.message }, 'error');
      return res.status(500).json({ success: false, error: 'Band lookup failed' });
    }
  };
}

/**
 * POST /api/internal/training/bands/state
 * Body { userId } → { success, options, selected, can_change, ... }
 *
 * The read half. Pure logic plus one users row — but it is served from here
 * anyway, so the portal has ONE way to reach bands rather than a read it does
 * itself and a write it delegates. Two paths to one feature is how they drift.
 */
router.post('/training/bands/state', requireInternalKey, bandsRoute('state', async (Bands, req, res) => {
  const userId = String((req.body || {}).userId || '').trim();
  if (!userId) return res.status(400).json({ success: false, error: 'userId is required' });

  const supabase = require('../config/supabase');
  const { data: user, error } = await supabase
    .from('users')
    .select('teacher_level, teacher_level_updated_at')
    .eq('id', userId)
    .single();
  if (error) throw error;

  const gate = Bands.canChangeBands(user || {});
  return res.json({
    success: true,
    options: Bands.BANDS.map((b) => ({ id: b.key, title: b.label })),
    selected: teacherLevelOf(user),
    can_change: gate.allowed,
    is_first_selection: gate.isFirstSelection,
    hours_remaining: gate.hoursRemaining,
    notice: gate.allowed
      ? (gate.isFirstSelection ? null : Bands.changeWarning())
      : gate.message,
  });
}));

/**
 * POST /api/internal/training/bands/apply
 * Body { userId, bands } → { success, unchanged, programs } | { ok:false, reason }
 *
 * The write. `applyBandSelection` already returns a structured verdict rather
 * than throwing, so the reason travels intact and the portal can keep mapping
 * cooldown → 429 exactly as it did.
 */
router.post('/training/bands/apply', requireInternalKey, bandsRoute('apply', async (Bands, req, res) => {
  const body = req.body || {};
  const userId = String(body.userId || '').trim();
  if (!userId) return res.status(400).json({ success: false, error: 'userId is required' });

  const raw = body.bands;
  const selection = Array.isArray(raw) ? raw : (raw ? [raw] : []);
  const result = await Bands.applyBandSelection(userId, selection);

  // 200 with ok:false — the refusal is an ANSWER about her request (a cooldown,
  // an empty selection), not a server fault. The portal turns it into the right
  // status; a 4xx here would be indistinguishable from a broken internal call.
  return res.json({ success: true, result });
}));

/**
 * POST /api/internal/me/language
 * Body { userId, language } → { success, applied }
 *
 * ONE WRITER, and it is `setUserLanguage`. A direct `users.preferred_language`
 * update from the portal would be a SECOND writer: it sets no lock and
 * invalidates neither Redis key, so the 24-hour cache keeps serving the old
 * language and a later classroom recording overwrites her choice. The portal
 * route says as much in its own comment; this endpoint is what lets it keep
 * that promise without loading the bot's Supabase client into its process.
 */
router.post('/me/language', requireInternalKey, async (req, res) => {
  try {
    const body = req.body || {};
    const userId = String(body.userId || '').trim();
    const language = String(body.language || '').trim();
    if (!userId) return res.status(400).json({ success: false, error: 'userId is required' });

    const { isOffered, LANGUAGE_OFFER } = require('../config/languages');
    // Rejected, not clamped. A clamp would silently store English when she
    // asked for something else; on an explicit choice she deserves to be told.
    if (!isOffered(language)) {
      return res.status(400).json({
        success: false,
        error: 'not_offered',
        offered: LANGUAGE_OFFER,
      });
    }

    const { setUserLanguage } = require('../utils/language-cache');
    const applied = await setUserLanguage(userId, language, true);
    return res.json({ success: true, applied: applied === true });
  } catch (error) {
    logToFile('❌ Internal language API failed', { error: error?.message }, 'error');
    return res.status(500).json({ success: false, error: 'Could not save that language' });
  }
});

/**
 * POST /api/internal/observe/notify-teacher — bd-xorfy, bd-o15qnr.17
 *
 * A visit booked, moved or cancelled on the portal is announced by the bot
 * through the SAME function the WhatsApp flow uses (observe-schedule.service
 * `announce`): the coach's calendar invite and the teacher's WhatsApp notice.
 * The portal cannot send either itself (it cannot require bot modules; see
 * dashboard/services/training-bands.service.js).
 *
 * The row is re-read by id AND leader: the body carries only ids and a kind, so
 * a hand-posted teacher, phone or date can never reach anybody's WhatsApp.
 *
 * Body   { scheduleId, leaderUserId, kind: 'scheduled'|'rescheduled'|'cancelled', moved? }
 *        moved:false = the same day and time saved again (invite re-timed, teacher not told)
 * Errors 400 (bad kind / missing id), 401 (bad key), 404 (not her schedule)
 * Ok     200 { success: true, sent }  — sent:false is a skip (flag off, no phone), not an error
 */
router.post('/observe/notify-teacher', requireInternalKey, async (req, res) => {
  try {
    const body = req.body || {};
    const scheduleId = String(body.scheduleId || '').trim();
    const leaderUserId = String(body.leaderUserId || '').trim();
    const kind = String(body.kind || '').trim();
    const ObserveSchedule = require('../services/observe/observe-schedule.service');
    if (!scheduleId || !leaderUserId || !['scheduled', 'rescheduled', 'cancelled'].includes(kind)) {
      return res.status(400).json({ success: false, error: 'scheduleId, leaderUserId and a valid kind are required' });
    }

    const supabase = require('../config/supabase');
    const { data: row, error } = await supabase
      .from('observation_schedules')
      .select('id, leader_user_id, school_ext_id, teacher_ext_id, teacher_name, school_name, scheduled_for, scheduled_slot, status, calendar_event_id')
      .eq('id', scheduleId)
      .eq('leader_user_id', leaderUserId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) return res.status(404).json({ success: false, error: 'Schedule not found' });

    const sent = await ObserveSchedule.announce(kind, row, { moved: body.moved !== false });
    return res.json({ success: true, sent: sent === true });
  } catch (error) {
    logToFile('❌ Internal observe notify-teacher failed', { error: error?.message }, 'error');
    return res.status(500).json({ success: false, error: 'Could not notify the teacher' });
  }
});

/* ------------------------------------------------------------------------- *
 * bd-o15qnr.11 — the coach app's Edit teacher, saved through the WhatsApp
 * /observe teacher admin and nothing else (operator: "The backend of these are
 * already present if you follow what /observe does, so check the moving
 * operation from there"). No logic here: the same commitAdd / commitRemovals the
 * observe Flow calls (observe-visit-flow.handler.js teacher_add_commit /
 * teacher_remove_commit), with their own `myschool` authorisation and their own
 * leader_roster_audit rows. The portal re-checks the patch before it asks, and
 * sends only what its patch says about her.
 * ------------------------------------------------------------------------- */

const TEACHER_ADMIN_HTTP = { not_my_school: 403, invalid_phone: 400, is_coach: 400, not_found: 404, failed: 500 };

/**
 * POST /api/internal/observe/teacher-move
 * Body   { leaderUserId, teacherPhone, schoolExtId }
 * A teacher already on record is MOVED to `schoolExtId` (commitAdd's 'move').
 * Ok     200 { success: true, outcome: 'move'|'already_here' }
 * Errors 400 (missing field / invalid phone / a coach), 401 (bad key),
 *        403 not_my_school, 404 (number not on record — this screen never creates a teacher)
 */
router.post('/observe/teacher-move', requireInternalKey, async (req, res) => {
  try {
    const body = req.body || {};
    const leaderUserId = String(body.leaderUserId || '').trim();
    const teacherPhone = String(body.teacherPhone || '').trim();
    const schoolExtId = String(body.schoolExtId || '').trim();
    if (!leaderUserId || !teacherPhone || !schoolExtId) {
      return res.status(400).json({ success: false, reason: 'missing_field' });
    }
    const T = require('../services/observe/observe-teacher-admin.service');
    const plan = await T.planAdd({ actorLeaderUserId: leaderUserId, schoolExtId, rawPhone: teacherPhone });
    if (plan.outcome === 'new') return res.status(404).json({ success: false, reason: 'not_found' });
    if (TEACHER_ADMIN_HTTP[plan.outcome]) {
      return res.status(TEACHER_ADMIN_HTTP[plan.outcome]).json({ success: false, reason: plan.outcome });
    }
    const out = await T.commitAdd({ actorLeaderUserId: leaderUserId, schoolExtId, rawPhone: teacherPhone });
    if (TEACHER_ADMIN_HTTP[out.outcome]) {
      return res.status(TEACHER_ADMIN_HTTP[out.outcome]).json({ success: false, reason: out.outcome });
    }
    return res.json({ success: true, outcome: out.outcome, toSchoolName: out.toSchoolName || null });
  } catch (error) {
    logToFile('❌ Internal observe teacher-move failed', { error: error?.message }, 'error');
    return res.status(500).json({ success: false, reason: 'failed' });
  }
});

/**
 * POST /api/internal/observe/teacher-remove
 * Body   { leaderUserId, userId, schoolExtId }
 * commitRemovals for one person: her school is cleared, her upcoming visits at
 * that school are cancelled, one 'remove' audit row.
 * Ok     200 { success: true, schoolName, visitsCancelled }
 * Errors 400 (missing field), 401 (bad key), 403 not_my_school, 404 not_found (not at that school)
 */
router.post('/observe/teacher-remove', requireInternalKey, async (req, res) => {
  try {
    const body = req.body || {};
    const leaderUserId = String(body.leaderUserId || '').trim();
    const userId = String(body.userId || '').trim();
    const schoolExtId = String(body.schoolExtId || '').trim();
    if (!leaderUserId || !userId || !schoolExtId) {
      return res.status(400).json({ success: false, reason: 'missing_field' });
    }
    const T = require('../services/observe/observe-teacher-admin.service');
    const out = await T.commitRemovals({
      actorLeaderUserId: leaderUserId, schoolExtId, userIds: [userId], reason: 'portal_edit_teacher',
    });
    if (!out.ok) {
      return res.status(TEACHER_ADMIN_HTTP[out.reason] || 500).json({ success: false, reason: out.reason || 'failed' });
    }
    return res.json({ success: true, schoolName: out.schoolName || null, visitsCancelled: out.visitsCancelled || 0 });
  } catch (error) {
    logToFile('❌ Internal observe teacher-remove failed', { error: error?.message }, 'error');
    return res.status(500).json({ success: false, reason: 'failed' });
  }
});

/**
 * POST /api/internal/observe/teacher-edit — bd-o15qnr.13
 * Body   { leaderUserId, schoolExtId, userId, edit, value }
 *        edit: 'name' | 'level' (value = bands[]) | 'role' | 'phone_check' | 'phone'
 *
 * main's WhatsApp /observe "Edit a teacher" writes, ported as
 * teacher-edit-commit.service (same _editPerson authorisation, same planners,
 * same audit actions). Run as the coach, as main's handler is, so the history
 * trigger names a person rather than the connection role.
 *
 * Ok     200 { success: true, outcome, ... }
 * Errors 400 (unknown edit / missing field / name_required / invalid_role /
 *        empty_selection / invalid_phone), 401 (bad key), 404 not_found (not in
 *        her roster at that school), 409 cooldown | taken (with main's message)
 */
const TEACHER_EDIT_HTTP = {
  not_found: 404, name_required: 400, invalid_role: 400, empty_selection: 400,
  invalid_phone: 400, cooldown: 409, taken: 409, failed: 500,
};
router.post('/observe/teacher-edit', requireInternalKey, async (req, res) => {
  try {
    const body = req.body || {};
    const leaderUserId = String(body.leaderUserId || '').trim();
    const schoolExtId = String(body.schoolExtId || '').trim();
    const userId = String(body.userId || '').trim();
    const edit = String(body.edit || '').trim();
    if (!leaderUserId || !schoolExtId || !userId) return res.status(400).json({ success: false, reason: 'missing_field' });

    const C = require('../services/observe/teacher-edit-commit.service');
    const base = { actorLeaderUserId: leaderUserId, schoolExtId, userId };
    const run = {
      name: () => C.editName({ ...base, name: body.value }),
      level: () => C.editLevel({ ...base, bands: body.value }),
      role: () => C.editRole({ ...base, role: body.value }),
      phone_check: () => C.checkPhone({ ...base, phone: body.value }),
      phone: () => C.commitPhone({ ...base, phone: body.value }),
    }[edit];
    if (!run) return res.status(400).json({ success: false, reason: 'unknown_edit' });

    const { runAsActor } = require('../utils/actor-context');
    const out = await runAsActor(leaderUserId, run);
    if (!out || !out.ok) {
      const { ok, ...rest } = out || { reason: 'failed' };
      return res.status(TEACHER_EDIT_HTTP[rest.reason] || 500).json({ success: false, ...rest });
    }
    const { ok, ...rest } = out;
    return res.json({ success: true, ...rest });
  } catch (error) {
    logToFile('❌ Internal observe teacher-edit failed', { error: error?.message }, 'error');
    return res.status(500).json({ success: false, reason: 'failed' });
  }
});

/* ------------------------------------------------------------------------- *
 * The coach app's "own your school list" and "manage teachers": the same
 * writers the WhatsApp /observe Flow calls (observe-visit-flow.handler.js
 * add_search / add_school / remove_school / teacher_add_lookup /
 * teacher_add_commit / teacher_remove_commit), so a coach gets one behaviour
 * whichever door she uses. No logic here beyond shaping the answer: each
 * service keeps its own `myschool` authorisation and its own audit rows. The
 * portal checks the school is hers before it asks, and sends only what its own
 * records say about the school and the people.
 *
 * Writes run as the coach (runAsActor), as Edit teacher's do, so the history
 * trigger names a person rather than the connection role.
 * ------------------------------------------------------------------------- */

const SCHOOL_ADMIN_HTTP = { ...TEACHER_ADMIN_HTTP, not_mine: 404, name_required: 400, missing_field: 400 };

function adminRefusal(res, reason) {
  const key = reason || 'failed';
  return res.status(SCHOOL_ADMIN_HTTP[key] || 500).json({ success: false, reason: key });
}

/** Every search is bounded by the whole universe of schools; the portal ranks and trims. */
const SCHOOL_SEARCH_CAP = 1000;

/**
 * POST /api/internal/observe/school-search
 * Body   { leaderUserId, term }
 * Ok     200 { success: true, schools: [{ schoolExtId, name, emis, alreadyMine }] }
 */
router.post('/observe/school-search', requireInternalKey, async (req, res) => {
  try {
    const body = req.body || {};
    const leaderUserId = String(body.leaderUserId || '').trim();
    if (!leaderUserId) return adminRefusal(res, 'missing_field');
    const A = require('../services/observe/observe-school-admin.service');
    const hits = await A.searchUniverse(leaderUserId, String(body.term || ''), SCHOOL_SEARCH_CAP);
    return res.json({
      success: true,
      schools: hits.map((s) => ({
        schoolExtId: s.school_ext_id, name: s.school_name || null, emis: s.emis == null ? null : String(s.emis),
        alreadyMine: !!s.alreadyMine,
      })),
    });
  } catch (error) {
    logToFile('❌ Internal observe school-search failed', { error: error?.message }, 'error');
    return adminRefusal(res, 'failed');
  }
});

/**
 * POST /api/internal/observe/school-add
 * Body   { leaderUserId, schoolExtId }
 * addSchoolForCoach: idempotent; her teachers there come with it.
 * Ok     200 { success: true, schoolName, emis, alreadyMine, teacherCount }
 * Errors 400 missing_field, 401, 404 not_found (no such school anywhere)
 */
router.post('/observe/school-add', requireInternalKey, async (req, res) => {
  try {
    const body = req.body || {};
    const leaderUserId = String(body.leaderUserId || '').trim();
    const schoolExtId = String(body.schoolExtId || '').trim();
    if (!leaderUserId || !schoolExtId) return adminRefusal(res, 'missing_field');
    const A = require('../services/observe/observe-school-admin.service');
    const { runAsActor } = require('../utils/actor-context');
    const out = await runAsActor(leaderUserId, () => A.addSchoolForCoach(leaderUserId, schoolExtId));
    if (!out || !out.ok) return adminRefusal(res, (out && out.reason) || 'failed');
    return res.json({
      success: true, schoolName: out.schoolName || null, emis: schoolExtId.split(':').pop(),
      alreadyMine: !!out.alreadyMine, teacherCount: Number(out.teacherCount) || 0,
    });
  } catch (error) {
    logToFile('❌ Internal observe school-add failed', { error: error?.message }, 'error');
    return adminRefusal(res, 'failed');
  }
});

/**
 * POST /api/internal/observe/school-remove
 * Body   { leaderUserId, schoolExtId }
 * removeSchoolForCoach: only HER link goes; the teachers stay at the school.
 * Ok     200 { success: true, schoolName }
 * Errors 400 missing_field, 401, 404 not_mine
 */
router.post('/observe/school-remove', requireInternalKey, async (req, res) => {
  try {
    const body = req.body || {};
    const leaderUserId = String(body.leaderUserId || '').trim();
    const schoolExtId = String(body.schoolExtId || '').trim();
    if (!leaderUserId || !schoolExtId) return adminRefusal(res, 'missing_field');
    const A = require('../services/observe/observe-school-admin.service');
    const { runAsActor } = require('../utils/actor-context');
    const out = await runAsActor(leaderUserId, () => A.removeSchoolForCoach(leaderUserId, schoolExtId));
    if (!out || !out.ok) return adminRefusal(res, (out && out.reason) || 'failed');
    return res.json({ success: true, schoolName: out.schoolName || null });
  } catch (error) {
    logToFile('❌ Internal observe school-remove failed', { error: error?.message }, 'error');
    return adminRefusal(res, 'failed');
  }
});

/** What a teacher plan or result may say about the person: never ids or the school row. */
function teacherPlanOut(plan) {
  const person = plan.person || {};
  return {
    success: true,
    outcome: plan.outcome,
    phone: plan.phone || null,
    name: person.name || plan.name || null,
    isPrincipal: !!person.isPrincipal,
    fromSchoolName: plan.fromSchoolName || null,
    toSchoolName: plan.toSchoolName || null,
  };
}

/**
 * POST /api/internal/observe/teacher-add-check
 * Body   { leaderUserId, schoolExtId, phone }
 * planAdd — READS ONLY: 'new' (ask a name), 'move' (from where, to here) or 'already_here'.
 * Errors 400 invalid_phone | is_coach | missing_field, 401, 403 not_my_school
 */
router.post('/observe/teacher-add-check', requireInternalKey, async (req, res) => {
  try {
    const body = req.body || {};
    const leaderUserId = String(body.leaderUserId || '').trim();
    const schoolExtId = String(body.schoolExtId || '').trim();
    if (!leaderUserId || !schoolExtId || !String(body.phone || '').trim()) return adminRefusal(res, 'missing_field');
    const T = require('../services/observe/observe-teacher-admin.service');
    const plan = await T.planAdd({ actorLeaderUserId: leaderUserId, schoolExtId, rawPhone: body.phone });
    if (!['new', 'move', 'already_here'].includes(plan.outcome)) return adminRefusal(res, plan.outcome);
    return res.json(teacherPlanOut(plan));
  } catch (error) {
    logToFile('❌ Internal observe teacher-add-check failed', { error: error?.message }, 'error');
    return adminRefusal(res, 'failed');
  }
});

/**
 * POST /api/internal/observe/teacher-add
 * Body   { leaderUserId, schoolExtId, phone, name? }
 * commitAdd: a new number becomes a teacher here (name required); someone on
 * record elsewhere is MOVED here; already here writes nothing.
 * Ok     200 { success: true, outcome: 'new'|'move'|'already_here', name, toSchoolName, ... }
 * Errors 400 invalid_phone | is_coach | name_required | missing_field, 401, 403 not_my_school
 */
router.post('/observe/teacher-add', requireInternalKey, async (req, res) => {
  try {
    const body = req.body || {};
    const leaderUserId = String(body.leaderUserId || '').trim();
    const schoolExtId = String(body.schoolExtId || '').trim();
    if (!leaderUserId || !schoolExtId || !String(body.phone || '').trim()) return adminRefusal(res, 'missing_field');
    const T = require('../services/observe/observe-teacher-admin.service');
    const { runAsActor } = require('../utils/actor-context');
    const out = await runAsActor(leaderUserId, () => T.commitAdd({
      actorLeaderUserId: leaderUserId, schoolExtId, rawPhone: body.phone, name: body.name,
    }));
    if (!['new', 'move', 'already_here'].includes(out.outcome)) return adminRefusal(res, out.outcome);
    return res.json(teacherPlanOut(out));
  } catch (error) {
    logToFile('❌ Internal observe teacher-add failed', { error: error?.message }, 'error');
    return adminRefusal(res, 'failed');
  }
});

/**
 * POST /api/internal/observe/teacher-remove-many
 * Body   { leaderUserId, schoolExtId, userIds: [..1-30], reason? }
 * commitRemovals: everyone ticked who is AT that school comes off it (account
 * and history kept), their upcoming visits there are cancelled, one audit row
 * each carrying the reason. Anyone not at that school is skipped.
 * Ok     200 { success: true, schoolName, removed: [{ name }], skipped, visitsCancelled }
 * Errors 400 missing_field, 401, 403 not_my_school, 404 not_found (nobody ticked is there)
 */
router.post('/observe/teacher-remove-many', requireInternalKey, async (req, res) => {
  try {
    const body = req.body || {};
    const leaderUserId = String(body.leaderUserId || '').trim();
    const schoolExtId = String(body.schoolExtId || '').trim();
    const userIds = Array.isArray(body.userIds) ? body.userIds.map((x) => String(x || '').trim()).filter(Boolean) : [];
    if (!leaderUserId || !schoolExtId || !userIds.length) return adminRefusal(res, 'missing_field');
    const reason = String(body.reason || '').trim().slice(0, 200) || null;
    const T = require('../services/observe/observe-teacher-admin.service');
    const { runAsActor } = require('../utils/actor-context');
    const out = await runAsActor(leaderUserId, () => T.commitRemovals({
      actorLeaderUserId: leaderUserId, schoolExtId, userIds, reason,
    }));
    if (!out || !out.ok) return adminRefusal(res, (out && out.reason) || 'failed');
    return res.json({
      success: true,
      schoolName: out.schoolName || null,
      removed: (out.removed || []).map((p) => ({ name: p.name || null })),
      skipped: (out.skipped || []).length,
      visitsCancelled: Number(out.visitsCancelled) || 0,
    });
  } catch (error) {
    logToFile('❌ Internal observe teacher-remove-many failed', { error: error?.message }, 'error');
    return adminRefusal(res, 'failed');
  }
});

/* ------------------------------------------------------------------------- *
 * bd-lfzoz — a teacher's classroom recording, uploaded from the PORTAL.
 *
 * Same reason as the LP enqueue above: the portal cannot run the coaching
 * pipeline in-process (aws-sdk v2 for the queue; supabase-js, axios and openai
 * for the reflection engine — all bot/ dependencies). These routes add NO logic;
 * each delegates to portal-coaching.service, which uses the bot's own queue
 * service and the same reflection engine as the WhatsApp debrief.
 *
 * IDENTITY. `userId` is the id the portal read from ITS session; every function
 * behind these routes checks the key or the row belongs to that user.
 *
 * FAIL CLOSED. A throw is a 5xx with no `status` field, so the portal can never
 * read a failure as "accepted".
 * ------------------------------------------------------------------------- */

// The service's result statuses → HTTP. Anything unmapped is a 500.
const PORTAL_COACHING_HTTP = {
  ok: 200,
  invalid: 400,
  not_found: 404,
  not_ready: 409,
  in_progress: 409,
  already_sent: 409, // bd-c5reix — that recording is already a session of hers
  queue_failed: 502,
};

function portalCoachingRoute(name, run, load = () => require('../services/coaching/portal-coaching.service')) {
  return async (req, res) => {
    const body = req.body || {};
    if (!body.userId) return res.status(400).json({ success: false, error: 'userId is required' });
    try {
      const result = await run(load(), body);
      const http = PORTAL_COACHING_HTTP[result && result.status] || 500;
      if (http >= 500) {
        logToFile('❌ Portal coaching request failed', { route: name, userId: body.userId, result }, 'error');
      }
      return res.status(http).json({ success: http < 400, ...result });
    } catch (error) {
      logToFile('❌ Portal coaching request threw', { route: name, userId: body.userId, error: error?.message }, 'error');
      return res.status(500).json({ success: false, error: 'Portal coaching request failed' });
    }
  };
}

/**
 * POST /api/internal/coaching/presign-upload
 * Body { userId, filename, sizeBytes, kind? }   kind: 'audio' (default) | 'lesson_plan' | 'photo'
 * Ok   200 { status:'ok', uploadUrl, key, contentType, expiresIn, maxBytes }
 */
router.post('/coaching/presign-upload', requireInternalKey, portalCoachingRoute('presign-upload',
  (Svc, b) => Svc.presignUpload({ userId: b.userId, filename: b.filename, sizeBytes: b.sizeBytes, kind: b.kind })));

/**
 * bd-q261rec (queue #261) — a recording sent in PIECES, so a slow or broken line resumes instead of starting over
 * (portal-upload-pieces.service). Teacher, coach and principal alike: the portal signs under the session user.
 *   POST /api/internal/coaching/pieces-begin  { userId, filename, sizeBytes, pieceBytes, key? }
 *        → { status:'ok', key, contentType, pieceBytes, pieces, have:[n…], joined }
 *   POST /api/internal/coaching/pieces-sign   { userId, key, pieces:[n…], attempt? } → { status:'ok', urls:[{ n, url }] }
 *   POST /api/internal/coaching/pieces-join   { userId, key, sizeBytes, pieceBytes, digests? }
 *        → { status:'ok', key, sizeBytes, sha256 } | 400 { reason:'pieces_missing', missing } | 400 { reason:'pieces_mismatch', bad }
 */
const loadPieces = () => require('../services/coaching/portal-upload-pieces.service');
router.post('/coaching/pieces-begin', requireInternalKey, portalCoachingRoute('pieces-begin',
  (Svc, b) => Svc.beginPieces({
    userId: b.userId, filename: b.filename, sizeBytes: b.sizeBytes, pieceBytes: b.pieceBytes, key: b.key,
  }), loadPieces));
router.post('/coaching/pieces-sign', requireInternalKey, portalCoachingRoute('pieces-sign',
  (Svc, b) => Svc.signPieces({ userId: b.userId, key: b.key, pieces: b.pieces, attempt: b.attempt }), loadPieces));
router.post('/coaching/pieces-join', requireInternalKey, portalCoachingRoute('pieces-join',
  (Svc, b) => Svc.joinPieces({
    userId: b.userId, key: b.key, sizeBytes: b.sizeBytes, pieceBytes: b.pieceBytes, digests: b.digests,
  }), loadPieces));

/**
 * POST /api/internal/coaching/start
 * Body { userId, key, lessonPlanKey?, lessonPlan?, photoKeys?, teacherClass?, liveMoves? }
 *   teacherClass (bd-fmf24g.9): { grade 1-12, subject, subjectKey? } — the class she picked; stored on the row
 *   lessonPlan (bd-5rz1v): a library pick — { assetId } | { lessonId } | { segmentId, lang }
 * Ok   200 { status:'ok', coachingSessionId }   409 in_progress
 *      400 invalid (incl. plan_not_found / plan_not_ready)
 */
router.post('/coaching/start', requireInternalKey, portalCoachingRoute('start',
  (Svc, b) => Svc.startPortalSession({
    userId: b.userId, key: b.key, lessonPlanKey: b.lessonPlanKey, photoKeys: b.photoKeys, lessonPlan: b.lessonPlan,
    teacherClass: b.teacherClass,
    liveMoves: b.liveMoves,
    // bd-bmc9a0.2 — "Save recording" (ICT IAB row 31): only a real true, and no key at all for a plain Submit.
    ...(b.saveForLater === true ? { saveForLater: true } : {}),
  })));

/**
 * POST /api/internal/coaching/live/*  (bd-v0toag.31) — live moves while a group D teacher records.
 * eligible {} → {on} · card {lessonId} → {on, card?} · key {liveId} → mintLessonKey's answer, or reason 'off'
 * detect {liveId, lessonId, window, unticked} → {ticked} · end {liveId, drops, bytesSent} → {ok}
 * taps {coachingSessionId, taps} → {ok}, or 404 not_owner / 409 graded
 */
const loadLiveMoves = () => require('../services/coaching/live-moves/live-moves.service');
const LIVE_FIELDS = {
  eligible: [], card: ['lessonId'], key: ['liveId'], detect: ['liveId', 'lessonId', 'window', 'unticked'],
  end: ['liveId', 'drops', 'bytesSent'], taps: ['coachingSessionId', 'taps'],
};
for (const [name, fields] of Object.entries(LIVE_FIELDS)) {
  router.post(`/coaching/live/${name}`, requireInternalKey, portalCoachingRoute(`live-${name}`,
    (Svc, b) => Svc[name](Object.fromEntries(['userId', ...fields].map((f) => [f, b[f]]))), loadLiveMoves));
}

/**
 * POST /api/internal/coaching/recent-plans  (bd-5rz1v)
 * Body { userId }
 * Ok   200 { status:'ok', plans: [{ assetId, lessonId, topic, grade, subject, chapterNumber, dayLabel, pagesLabel, downloadedAt }] }
 */
router.post('/coaching/recent-plans', requireInternalKey, portalCoachingRoute('recent-plans',
  (Svc, b) => Svc.recentLessonPlans({ userId: b.userId })));

/**
 * bd-c5reix — her classroom recordings sent on WhatsApp, kept for the app (whatsapp-recording.service).
 * POST /api/internal/coaching/pending           Body { userId }          → 200 { status:'ok', recordings }
 * POST /api/internal/coaching/check-duplicate   Body { userId, sha256 }  → 200 { status:'ok', duplicateOf }
 */
const loadWhatsAppRecording = () => require('../services/coaching/whatsapp-recording.service');
router.post('/coaching/pending', requireInternalKey, portalCoachingRoute('pending',
  (Svc, b) => Svc.pendingRecordings({ userId: b.userId }), loadWhatsAppRecording));
router.post('/coaching/check-duplicate', requireInternalKey, portalCoachingRoute('check-duplicate',
  (Svc, b) => Svc.checkDuplicate({ userId: b.userId, sha256: b.sha256 }), loadWhatsAppRecording));

/**
 * POST /api/internal/coaching/reflection
 * Body { userId, coachingSessionId, answer }
 * Ok   200 { status:'ok', done, acknowledgement, reportStatus }
 *
 * Synchronous: the reflection engine stores the answer, writes the closing
 * acknowledgement and queues the report before this returns.
 */
router.post('/coaching/reflection', requireInternalKey, portalCoachingRoute('reflection',
  // bd-eygg2f: or audioKey — her spoken answer, uploaded to R2 (kind reflection_audio), transcribed by the service.
  (Svc, b) => Svc.submitReflection({
    userId: b.userId, coachingSessionId: b.coachingSessionId, answer: b.answer, audioKey: b.audioKey,
  })));

/**
 * POST /api/internal/coaching/class-check  (bd-aqotzx)
 * Body { userId, coachingSessionId, answer: 'yes' | 'no' }
 * Ok   200 { status:'ok', next: 'analysis' | 'record_again' }   404 not_found   409 not_ready   400 invalid
 *
 * Her answer when the recording did not sound like a class: yes queues the analysis, no closes it.
 */
// portal-class-check is required here, not through portal-coaching.service: it reads that service, so the
// service requiring it back would be a cycle.
router.post('/coaching/class-check', requireInternalKey, portalCoachingRoute('class-check',
  (_Svc, b) => require('../services/coaching/portal-class-check').answerClassCheck({
    userId: b.userId, coachingSessionId: b.coachingSessionId, answer: b.answer,
  })));

/**
 * bd-x1tl95 — "Send feedback" from the app's More page (feedback/app-feedback.service), relayed by the portal's
 * /api/portal/feedback* with the session's user. No logic here.
 * POST /api/internal/app-feedback/presign-upload  Body { userId, filename, sizeBytes, kind: 'feedback_audio'|'feedback_photo' }
 * POST /api/internal/app-feedback/submit          Body { userId, topic, text?, audioKey?, photoKeys?, page?, context? }
 *   Ok 200 { status:'ok', feedbackId } — answered before the transcript and the Slack post, which follow.
 */
const loadAppFeedback = () => require('../services/feedback/app-feedback.service');
router.post('/app-feedback/presign-upload', requireInternalKey, portalCoachingRoute('feedback-presign',
  (Svc, b) => Svc.presignUpload({ userId: b.userId, filename: b.filename, sizeBytes: b.sizeBytes, kind: b.kind }),
  loadAppFeedback));
router.post('/app-feedback/submit', requireInternalKey, portalCoachingRoute('feedback-submit',
  (Svc, b) => Svc.submitFeedback({
    userId: b.userId, topic: b.topic, text: b.text, audioKey: b.audioKey, photoKeys: b.photoKeys, page: b.page, context: b.context,
  }), loadAppFeedback));

// bd-s1oo0.7 — the coach app's child test (portal → bot). Its own file; the
// router checks the internal key itself.
router.use('/child-test', require('./child-test-app.routes').router);
/* ------------------------------------------------------------------------- *
 * bd-5rz1v.6 — a COACH's /observe observation, run from the portal.
 *
 * Same contract as the routes above: no logic here, `userId` is the coach the
 * portal read from its session, the named fields and no others are passed on,
 * and portal-observe.service answers with the same statuses (→ the same HTTP).
 * Uploads use /coaching/presign-upload above, signed under the coach's own id.
 * ------------------------------------------------------------------------- */

function portalObserveRoute(name, run) {
  return async (req, res) => {
    const body = req.body || {};
    if (!body.userId) return res.status(400).json({ success: false, error: 'userId is required' });
    try {
      const PortalObserve = require('../services/observe/portal-observe.service');
      const result = await run(PortalObserve, body);
      const http = PORTAL_COACHING_HTTP[result && result.status] || 500;
      if (http >= 500) {
        logToFile('❌ Portal observe request failed', { route: name, userId: body.userId, result }, 'error');
      }
      return res.status(http).json({ success: http < 400, ...result });
    } catch (error) {
      logToFile('❌ Portal observe request threw', { route: name, userId: body.userId, error: error?.message }, 'error');
      return res.status(500).json({ success: false, error: 'Portal observe request failed' });
    }
  };
}

/**
 * POST /api/internal/coaching/observe/start
 * Body { userId, teacherExtId, schoolExtId?, key, lessonPlanKey?, lessonPlan?, photoKeys?, lesson?, notes? }
 * Ok   200 { status:'ok', coachingSessionId }   400 invalid (not_your_teacher, plan_not_found, …)
 * notes (bd-ra8xu.60): her Observation Notes [{ text, rec_time | recTime, source, typed_at }]; the service checks them.
 */
router.post('/coaching/observe/start', requireInternalKey, portalObserveRoute('observe-start',
  (Svc, b) => Svc.startPortalObservation({
    userId: b.userId, teacherExtId: b.teacherExtId, schoolExtId: b.schoolExtId, key: b.key,
    lessonPlanKey: b.lessonPlanKey, photoKeys: b.photoKeys, lessonPlan: b.lessonPlan, lesson: b.lesson, notes: b.notes,
  })));

/** POST /api/internal/coaching/observe/lesson-question  Body { userId } — does Check and send ask the class? (bd-ra8xu.40) */
router.post('/coaching/observe/lesson-question', requireInternalKey, portalObserveRoute('observe-lesson-question',
  (Svc, b) => Svc.lessonQuestion({ userId: b.userId })));

/** POST /api/internal/coaching/observe/recent-plans  Body { userId, teacherExtId, schoolExtId? } — HER recent plans. */
router.post('/coaching/observe/recent-plans', requireInternalKey, portalObserveRoute('observe-recent-plans',
  (Svc, b) => Svc.teacherRecentPlans({ userId: b.userId, teacherExtId: b.teacherExtId, schoolExtId: b.schoolExtId })));

/** POST /api/internal/coaching/observe/list  Body { userId } — her portal observations, each with its step. */
router.post('/coaching/observe/list', requireInternalKey, portalObserveRoute('observe-list',
  (Svc, b) => Svc.listPortalObservations({ userId: b.userId })));

/** POST /api/internal/coaching/observe/view  Body { userId, coachingSessionId } — one observation's page. */
router.post('/coaching/observe/view', requireInternalKey, portalObserveRoute('observe-view',
  (Svc, b) => Svc.observationView({ userId: b.userId, coachingSessionId: b.coachingSessionId })));

/** POST /api/internal/coaching/observe/draft  — the review form's sections, as the MEWAKA Flow pre-fills them. */
router.post('/coaching/observe/draft', requireInternalKey, portalObserveRoute('observe-draft',
  (Svc, b) => Svc.getDraft({ userId: b.userId, coachingSessionId: b.coachingSessionId })));

/**
 * POST /api/internal/coaching/observe/draft/save  Body { userId, coachingSessionId, edits, submit? } — the Flow's edit
 * keys. bd-ra8xu.40: `submit: true` (only that) submits an FDE (obs612) visit's form; refused while anything is missing
 * (400 invalid, reason obs612_incomplete, with missing and errors). A FICO save is passed on as before, with no submit.
 * bd-o15qnr.32: `evidence_review` (the v7 form's evidence option B, per indicator) rides as evidenceReview when sent;
 * the service checks its shape. Without it the call is today's.
 */
router.post('/coaching/observe/draft/save', requireInternalKey, portalObserveRoute('observe-draft-save',
  (Svc, b) => Svc.saveDraft({
    userId: b.userId, coachingSessionId: b.coachingSessionId, edits: b.edits, ...(b.submit === true ? { submit: true } : {}),
    ...(b.evidence_review !== undefined ? { evidenceReview: b.evidence_review } : {}),
  })));

/** POST /api/internal/coaching/observe/talk/guide — the debrief guide (built once; can take a model call). */
router.post('/coaching/observe/talk/guide', requireInternalKey, portalObserveRoute('observe-talk-guide',
  (Svc, b) => Svc.talkGuide({ userId: b.userId, coachingSessionId: b.coachingSessionId })));

/** POST /api/internal/coaching/observe/talk/start  Body { userId, coachingSessionId, key } — her talk with the teacher. */
router.post('/coaching/observe/talk/start', requireInternalKey, portalObserveRoute('observe-talk-start',
  (Svc, b) => Svc.startTalk({ userId: b.userId, coachingSessionId: b.coachingSessionId, key: b.key })));

/** POST /api/internal/coaching/observe/talk/retry — the same talk again, after a failure. */
router.post('/coaching/observe/talk/retry', requireInternalKey, portalObserveRoute('observe-talk-retry',
  (Svc, b) => Svc.retryTalk({ userId: b.userId, coachingSessionId: b.coachingSessionId })));

/** POST /api/internal/coaching/observe/report/preview — render the teacher's report for her to check. */
router.post('/coaching/observe/report/preview', requireInternalKey, portalObserveRoute('observe-report-preview',
  (Svc, b) => Svc.previewReport({ userId: b.userId, coachingSessionId: b.coachingSessionId })));

/** POST /api/internal/coaching/observe/report/send — deliver it to the teacher (on her WhatsApp). */
router.post('/coaching/observe/report/send', requireInternalKey, portalObserveRoute('observe-report-send',
  // bd-r2uzg1.23.12 (call 28): her note under the report as she left it, and why she changed it (both optional).
  (Svc, b) => Svc.sendReport({
    userId: b.userId, coachingSessionId: b.coachingSessionId,
    ...(typeof b.note === 'string' ? { note: b.note } : {}), ...(typeof b.noteReason === 'string' ? { noteReason: b.noteReason } : {}),
  })));

// bd-d2bdah: the review queue for schools teachers add (its own file; every route inside carries requireInternalKey).
router.use('/schools', require('./school-review.routes'));

module.exports = router;
