const WhatsAppService = require('../services/whatsapp.service');
const { firstNameOf } = require('../utils/person-name');
const { verifyOutputLanguage } = require('../utils/output-language-check');
const { decideChildReplyLanguage } = require('../utils/child-reply-language');
const { resolveResponseLanguage } = require('../utils/resolve-response-language');
const { firstReplyLanguage } = require('../utils/first-reply-english-evidence');
const { canonicalizeSlashCommand } = require('../utils/slash-command');
const MenuRequest = require('../services/menu-request');
const OpenAIService = require('../services/openai.service');
const ContentService = require('../services/content.service');
const LanguageDetectorService = require('../services/language-detector.service');
const FeatureRegistrationService = require('../services/feature-registration.service');
const ContextService = require('../services/context.service'); // Phase 2: Conditional Feature Context
const { injectLpContext } = require('../services/lp-context.service'); // bd-njn7u: LP Q&A awareness
const redisService = require('../services/cache/railway-redis.service');
const redis = redisService.redis; // Get Redis instance
const CoachingService = require('../services/coaching-orchestrator.service');
const { planReflectiveTextRouting, ACTIONS: REFLECTIVE_ACTIONS } =
  require('../services/coaching/reflective-answer-routing');
const ConversationState = require('../services/conversation-state.service');
const MenuService = require('../services/menu.service');
const { liveMenuChoices } = require('../services/menu-match.service');
// bd-xw56ed — a teacher's keyed reference for a log line, never the raw id (tests/setup/log-raw-ids).
const teacherRef = (id) => { try { return id ? require('../services/quiz/web-quiz-kid').tk(id) : null; } catch (_) { return null; } };
// MediaLibraryService removed - Issue #28: AI Video Generation replaces Media Library
const HelperAgentService = require('../services/helper-agent.service');
const { handlePortalCommand } = require('./portal-command.handler');
const PortalRequest = require('../services/portal-request'); // "portal" without the slash is the /portal command
// bd-eqkr0n — a principal's bare "observe" asks the observe door (the principal app's button).
const { isPrincipalRole } = require('../config/role-features');
const { isBareObserveWord } = require('../services/observe/observe-gate');
const ReadingAssessmentService = require('../services/reading-assessment.service');
const FeatureLinkerService = require('../services/feature-linker.service');
const FeatureIntroService = require('../services/feature-intro.service');
const LessonPlanQueueService = require('../services/lesson-plan-queue.service');
const LpFeedbackService = require('../services/lp-feedback.service');
const InboundTyping = require('../services/inbound-typing');
const handleCurriculumLessonPlan = require('./lesson-plan-v2.handler');
const RegionFeaturesService = require('../services/region-features.service');
const { getUserRegion } = require('../utils/region');
const VideoOrchestrator = require('../services/video/video-orchestrator.service');
const ChildFlowToken = require('../services/quiz/child-flow-token'); // bd-2475 (ported from PK)
// tryChildVideoMenu reads the module-level constant (matches PK's
// pattern); the existing /video block below still keeps its own local
// process.env read (pre-existing NIETE code, untouched by this port).
const { STUDENT_VIDEOS_FLOW_ID } = require('../utils/constants');
const { logToFile, logError } = require('../utils/logger');
const LogPrivacy = require('../utils/log-privacy');
const { isRegistered, needsRegistrationForm, needsSchoolForFeature } = require('../utils/registration-status');
const { isRegistrationIntent } = require('../utils/registration-intent');
const { isGreetingOnly } = require('../utils/greeting');
const RegistrationInvite = require('../services/registration-invite.service');
const { matchDetail: matchLessonPlanIntent } = require('../utils/lp-intent');
const { openLpBrowseFlow } = require('../services/lp-browse-entry.service'); // bd-hgwfo: the one door to the catalogue
const { promptAction } = require('../config/conversational-components'); // bd-oak77.13: the one ice-breaker map
const { isLp612RouteAll, lp612ServesGrade } = require('../config/lp612-flags'); // bd-oak77.4: the cutover switch
const Lp612EditRouter = require('../services/lp612-edit-router.service'); // bd-33oc2: 6-12 lesson follow-ups
// The three attendance/class Flow ids this file used to send are gone: their
// doors own them now, and they read process.env at CALL time rather than at
// module load, so clearing one in Railway degrades honestly on the next message
// instead of on the next restart (the training-entry doctrine).
const { TEMP_DIR, LOADING_STICKER_PATH, LOADING_STICKER_MEDIA_ID, OPENAI_API_KEY,
  ATTENDANCE_SETUP_FLOW_ID } = require('../utils/constants');
const AttendanceRouter = require('../services/attendance-router.service');
// PLAN_R5 D8 — who is holding this handset. Consulted at exactly one call
// site, in handleGeneralConversation, and nowhere else in this file.
const StudentMode = require('../services/student-mode.service');
const { getClient } = require('../services/llm-client');

const openai = getClient();
// Import REAL language detection utilities for command detection
const { detectLanguageOverride, isMarketLanguage } = require('../utils/language-detector');
const { getUserLanguage, setUserLanguage } = require('../utils/language-cache');
// Import language detection for content generation
const { detectRequestedLanguage, parseSubjectAndGrade } = require('../utils/language-detection');
const path = require('path');
const {
  getOrCreateUser,
  getOrCreateSession,
  updateSessionType,
  storeConversation,
  storeLessonPlan
} = require('../database/bot-helpers');
const supabase = require('../config/supabase');
const LevelLabels = require('../services/training/level-label.rules');
// The one copy catalog + the one language clamp (see the language-protocol skill).
const { resolveUx } = require('../config/ux-strings');
const { isFeatureRunnable } = require('../config/feature-availability');
const { isClassesCommand } = require('../services/classes/class-command');
const fs = require('fs');

// Subject aliases: parseSubjectAndGrade returns coarse buckets like 'math' / 'social_studies',
// but textbook_toc.subject uses the concrete subject slugs. Map on the way in.
const PARSED_SUBJECT_TO_TOC = {
  math: 'maths',
  english: 'english',
  urdu: 'urdu',
  science: 'science',
  social_studies: 'social_studies',
  islamiat: 'islamiat',
};

function normalizeGrade(raw) {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const n = parseInt(raw, 10);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * Curriculum pre-gen intercept. If the teacher's region enables curriculum LPs
 * (region_features.curriculum_lp_enabled) and the topic maps to a pre-generated
 * chapter LP, serve it and return true. Returns false (no-op) if the region
 * gate is off OR grade/subject cannot be resolved — the caller then falls
 * through to the standard Gamma flow.
 *
 * Grade/subject resolution order:
 *   1. Extracted from the current message via parseSubjectAndGrade
 *      ("grade 1 english time to recall" → {grade:1, subject:'english'})
 *   2. Bridge columns on the users row (`user.grade` / `user.subject`)
 * TODO(Track-01a): replace the user.grade/user.subject bridge with a join
 *   against the `user_classes` table when that lands. See
 *   docs/migration/01a-teacher-class-profile.md.
 */
async function tryCurriculumLessonPlanServe(from, topic, user, language) {
  try {
    // ── bd-oak77.4 — LP_612_ROUTE_ALL: the 6-12 menu is the answer, so the OLD
    // picker is not consulted. ──────────────────────────────────────────────
    //
    // This is the FIRST thing the function does, ahead of the region_features
    // lookup, deliberately: `curriculum_lp_enabled` is a DB row, and a routing
    // promise the operator made must not depend on one. With the flag on, a
    // grade-6-to-12 request never reaches Path 0 of lesson-plan-v2.handler,
    // which is where `oxbridge_picker` is sent and where the caller is told the
    // message is handled.
    //
    // Returning FALSE is the whole mechanism — every one of the three call
    // sites (the pre-classifier early intercept, the lesson_plan intent, and
    // the awaiting_topic reply) reads false as "not served here" and falls
    // through to handleLessonPlanRequest, which opens the menu.
    //
    // The grade is read the same way the serve path reads it, so the two cannot
    // disagree: the grade IN THE MESSAGE wins over users.grade. An unknown
    // grade is not claimed — it falls through on its own merits and lands on
    // the menu, whose first screen is the grade picker.
    if (isLp612RouteAll()) {
      const routeGrade =
        normalizeGrade(parseSubjectAndGrade(topic || '').grade) ??
        normalizeGrade(user && user.grade);
      if (lp612ServesGrade(routeGrade)) {
        logToFile('LP route-all: 6-12 request diverted to the menu, old picker not consulted', {
          userId: user?.id, grade: routeGrade, topicHint: (topic || '').substring(0, 60),
        });
        return false;
      }
    }

    const features = await RegionFeaturesService.getRegionFeatures(getUserRegion(user));
    if (!features.curriculum_lp_enabled || !features.curriculum_key) return false;

    const parsed = parseSubjectAndGrade(topic || '');
    const grade =
      normalizeGrade(parsed.grade) ??
      normalizeGrade(user && user.grade);
    const parsedSubject = parsed.subject ? (PARSED_SUBJECT_TO_TOC[parsed.subject] || parsed.subject) : null;
    const subject =
      parsedSubject ||
      ((user && user.subject) ? String(user.subject).toLowerCase() : null);

    if (grade === undefined || !subject) {
      logToFile('Curriculum LP intercept skipped — no grade/subject', { grade, subject, topic });
      return false;
    }

    // Fix C: LP content language follows the MESSAGE, not the user's UI language.
    // A teacher who prefers Urdu UI but asks in English for a math LP should get
    // the English-medium LP (or whatever the corpus has cached). If the caller
    // didn't pass an explicit language, detect it from the message itself.
    let contentLanguage = language;
    if (!contentLanguage) {
      try { contentLanguage = detectRequestedLanguage(topic || '') || 'en'; }
      catch (_) { contentLanguage = 'en'; }
    }

    // lp_whatsapp_pdf_off: her programme gets the plan in the app. This path runs before every app-redirect door
    // (the early intercept), so it sends the app link itself; a link that could not go falls through to the doors.
    const pdfOff = await require('../services/lp-pdf-off').pdfOffLink({
      userId: user?.id, phone: from, language: (user && user.preferred_language) || contentLanguage, reason: 'curriculum_topic',
    });
    if (pdfOff.off) return pdfOff.linked;

    const result = await handleCurriculumLessonPlan({
      userId: from,
      userDbId: user?.id, // UUID for lesson_plan_requests.user_id (required by ast_queued path)
      topic,
      grade,
      subject,
      curriculum: features.curriculum_key,
      language: contentLanguage,
    });
    // Any of these mean "handled — stop the message flow here, don't fall
    // through to freeform Gamma."
    //   ast_cached      — Taleemabad JSON corpus, PDF was in R2 cache (delivered synchronously)
    //   ast_queued      — Taleemabad JSON corpus, ack sent + background worker
    //                     will deliver the freshly rendered PDF in ~2 min
    //   pre_generated   — legacy Rumi PK Punjab PDF corpus (delivered synchronously)
    //   oxbridge_picker — FEAT-080 grade 6-12 Oxbridge match, picker sent;
    //                     the button reply resolves the pick.
    return !!(result && ['pre_generated', 'ast_cached', 'ast_queued', 'oxbridge_picker'].includes(result.source));
  } catch (e) {
    logToFile('Curriculum LP intercept failed, falling through to Gamma', { error: e.message });
    return false;
  }
}

/**
 * Handle text message processing
 * @param {Object} message - WhatsApp message object
 * @param {string} from - Sender phone number
 * @param {string} messageBody - Message text
 * @param {Object|null} user - User object from database (optional for backwards compatibility)
 * @returns {Promise<void>}
 */

const { evaluateHomeworkTrigger } = require('./homework-trigger');
const { evaluateCoachingTrigger } = require('./coaching-trigger');
const {
  parseCertificateCommand,
  deliverCertificateByCode,
} = require('../services/training/certificate-pdf.service');

// bd-2482 (NIETE port of PK bd-1598): the "Select Video" QUICK_REPLY tap on
// the video-library broadcast template. Matches the template button title,
// an explicit `select_video` payload, or the Urdu equivalent — pure /
// side-effect-free so it's unit-testable.
const SELECT_VIDEO_BUTTON_RX = /^(select[_\s]?video|ویڈیو\s*منتخب\s*کریں)$/i;
function isSelectVideoButton({ buttonId, buttonPayload, buttonText } = {}) {
  return [buttonId, buttonPayload, buttonText].some(
    (v) => v && SELECT_VIDEO_BUTTON_RX.test(String(v).trim())
  );
}

// The /video command matcher lives in handlers/video-command.js — extracted so
// it can be tested without this module's dependency graph, and widened there to
// match the plural (`/videos`), which used to fall through to the chat LLM.
const { isVideoCommand } = require('./video-command');
const { redirectIfFlagged, openSchoolCard } = require('../services/app-redirect.service');
const { parseSchoolCardCommand } = require('../services/schools/school-card-door');
// A bare request for the quiz menu, in any spelling. The /quiz door and the
// reason windows below both read it, so a quiz request is never a 👎 reason.
const { isQuizMenuRequest } = require('../services/quiz/quiz-menu-request');
const QuizMenuFlags = require('../services/quiz/quiz-menu-flags');


/**
 * bd-2475 (ported from PK) — /video's promise to a binge-declining child
 * ("send /video anytime") only holds if it actually works with no `users`
 * row. Named by a SINGLE match on the phone (StudentIdentity.findByPhone —
 * siblings on one handset are ambiguous, so they fall through unchanged)
 * with at least one prior share_link quiz session (so we have a
 * shareCodeId to attribute the next round to). Returns false — never
 * throws — on any miss, so the caller can fall straight into the existing
 * noAccount message.
 */
async function tryChildVideoMenu(from, language) {
  try {
    const StudentIdentity = require('../services/quiz/student-identity.service');
    const known = await StudentIdentity.findByPhone(from);
    if (known.length !== 1) return false;

    const { data: lastSession } = await supabase
      .from('quiz_sessions')
      .select('share_code_id')
      .eq('student_id', known[0].id)
      .not('share_code_id', 'is', null)
      .order('completed_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!lastSession?.share_code_id || !STUDENT_VIDEOS_FLOW_ID) return false;

    const flowToken = ChildFlowToken.build({
      phone: from, shareCodeId: lastSession.share_code_id,
      studentId: known[0].id, language: language || 'en',
    });
    const { resolveUx } = require('../config/ux-strings');
    await WhatsAppService.sendFlow(from, {
      flowId: STUDENT_VIDEOS_FLOW_ID,
      header: resolveUx('vqMoreFlowHeader', { language: language || 'en' }),
      body: resolveUx('vqMoreFlowBody', { language: language || 'en' }),
      buttonText: resolveUx('vqMoreFlowButton', { language: language || 'en' }),
      flowToken,
    });
    return true;
  } catch (err) {
    logToFile('⚠️ /video: child fallback failed', { error: err.message });
    return false;
  }
}

/**
 * bd-mg9c7.97 — hoisted above the quiz-state intercepts below so a
 * `QUIZ-<code>` text always reaches the join, even when the sender already
 * has a post-quiz chat state or an active/invited session from an earlier
 * quiz (a child tapping a SECOND teacher's forwarded link). Only the
 * code-parse branch moves up here; `consumeJoinReply` (which claims the next
 * two free-text messages as a child's name and class) stays below the
 * intercepts so it never eats a quiz answer. Returns true when it
 * short-circuited the message.
 */
async function tryShareCodeJoin(from, messageBody, typingController) {
  try {
    const VideoQuizShare = require('../services/quiz/video-quiz-share.service');
    const code = VideoQuizShare.parseShareCode(messageBody);
    if (!code) return false;

    // ACK FIRST. Thirty children tapping a forwarded link within the
    // same minute used to run thirty joins (identity lookup, share-code
    // resolution, a Flow send) inline before this webhook answered
    // 200; Meta retried the slow ones and the retries collided. The
    // join now runs after the handler returns, under a per-phone+code
    // lock so a retry cannot start a second session.
    typingController.stop();
    // The join answers with a message, after this handler has returned: keep the inbound's
    // deferred "typing…" alive past the end of the webhook's dispatch (bd-0wrn4).
    InboundTyping.handOff();
    setImmediate(() => VideoQuizShare.beginFromCodeLocked(from, code)
      .catch((err) => logToFile('❌ video-quiz join failed', { from, code, error: err.message }, 'error')));
    return true;
  } catch (vqErr) {
    logToFile('Video Quiz share: routing error', { error: vqErr.message });
    return false;
  }
}

/**
 * One step of the quiz-state intercept, failing on its own: a throw is logged at
 * error and the message goes on to the next step, instead of skipping every
 * step after it. Returns what the step returned (true = the message was
 * handled), or false when it threw.
 */
async function quizInterceptStep(name, fn) {
  try {
    return Boolean(await fn());
  } catch (err) {
    logToFile(`❌ quiz intercept: the ${name} threw — going on to the next step`, { error: err.message }, 'error');
    return false;
  }
}

/**
 * bd-0wrn4 — an open lesson-plan 👎-reason window (K-5 or 6-12) means this text is most likely the
 * reason, and a reason is receipted by the webhook's 👍 alone: no message follows. Those checks sit
 * behind the quiz intercepts and the session lookup — on production they decide 2.4-3.4 s after the
 * point "typing…" used to appear, past the inbound-typing deadline — so "typing…" is held back until
 * they have run. Checked off the critical path (two Redis reads); with no window open nothing is
 * held. Returns an idempotent release.
 */
function holdTypingWhileReasonPending(user) {
  if (!user || !user.id || !InboundTyping.isPending()) return () => {};
  let release = null;
  let done = false;
  (async () => {
    try {
      const redisService = require('../services/cache/railway-redis.service');
      const Lp612FeedbackService = require('../services/lp612-feedback.service');
      // FX6 (bd-w2daa.28): the coaching-report survey's window too — its reason is answered by 🙏 alone.
      const CoachingFeedbackService = require('../services/coaching/coaching-feedback.service');
      const AssessmentFeedbackService = require('../services/assessment/assessment-feedback.service');
      const keys = [
        LpFeedbackService.REDIS_REASON_KEY(user.id), Lp612FeedbackService.REDIS_REASON_KEY(user.id),
        CoachingFeedbackService.REDIS_REASON_KEY(user.id), AssessmentFeedbackService.REDIS_REASON_KEY(user.id),
      ];
      const open = await Promise.all(keys.map((k) => Promise.resolve(redisService.get(k)).catch(() => null)));
      if (!done && open.some(Boolean)) release = InboundTyping.hold();
    } catch (_) { /* no hold: typing behaves as for any other text */ }
  })();
  // release() — not a reason: a reply is coming. release(false) — on the way out: drop the hold
  // without showing typing (a captured reason ends the request silently).
  return (showIfDue = true) => {
    done = true;
    if (release) { release(showIfDue); release = null; }
  };
}

async function routeTextMessage(message, from, messageBody, user = null, turn = {}) {
  logToFile(`Processing TEXT message: ${LogPrivacy.said(messageBody)}`);

  // bd-5ls6qy.7 — "Menu/" (a command typed back as RTL text displayed it), "/ menu", or a copied
  // isolated command is the command. Rewritten once, here, so every door below sees `/menu`.
  const canonicalCommand = canonicalizeSlashCommand(messageBody);
  if (canonicalCommand.form) {
    logToFile('inbound.slash_command_canonicalized', { raw: messageBody, command: canonicalCommand.text, form: canonicalCommand.form, userId: user?.id });
    messageBody = canonicalCommand.text;
  } else if (MenuRequest.keywordRoutingOn() && MenuRequest.isMenuRequest(messageBody)
    && String(messageBody).trim().toLowerCase() !== '/menu') {
    // bd-2ym4ve — "menu", "Menu please", "show menu", "menue", «مینو»: one or two words with the menu word in them,
    // that no other door reads, are /menu (operator, 11 Nov 2026). Same event as the slash repairs, form 'menu_word'.
    logToFile('inbound.slash_command_canonicalized', { raw: messageBody, command: '/menu', form: 'menu_word', userId: user?.id });
    messageBody = '/menu';
  }

  // Start continuous typing indicator immediately
  const typingController = WhatsAppService.startContinuousTypingIndicator(from, message.id);
  // Meta bill cut FX6 (bd-w2daa.28): in the app-redirect quiet hour every text turn ends at a door
  // that says replyComing() / nothingComing() (the intent door below), or with a send. Declare it
  // NOW: on sandbox the handler reached the intent door > 5 s in (2 Oct 15:37:55Z), after the 3 s
  // hold had shown "typing…" over silence. Outside a quiet hour this changes nothing.
  InboundTyping.doorDeciding('text_handler');
  const releaseReasonHold = holdTypingWhileReasonPending(user);

  try {
    // bd-mg9c7.97 — the share-code JOIN itself runs before anything else,
    // including the quiz-state intercept below, so a second teacher's link
    // is never swallowed by a stale post-quiz/active-session state.
    if (messageBody && await tryShareCodeJoin(from, messageBody, typingController)) {
      return;
    }

    // ============================================================
    // QUIZ STATE INTERCEPT — runs BEFORE user creation so parents (who may
    // not have a Rumi account) can answer quizzes. Post-quiz AI chat is checked
    // FIRST (it is the most-recent state; running getActiveState first could
    // recover a stale 'invited' session and send the wrong nudge), then a
    // letter typed during a video / transcript / lesson-plan quiz, the two
    // training answer routers, and the adaptive quiz's active session.
    //
    // Each step fails ON ITS OWN (quizInterceptStep): one try/catch used to
    // span them all, so a throw in a training router skipped the quiz answer
    // entirely and was logged at info, where no error monitor looks.
    // ============================================================
    if (messageBody) {
      const QuizSessionService = require('../services/quiz/quiz-session.service');

      const postQuizHandled = await quizInterceptStep('post-quiz chat', async () => {
        const postQuizState = await QuizSessionService.getPostQuizState(from);
        if (!postQuizState) return false;
        const lowerQ = (messageBody || '').trim().toLowerCase();
        if (lowerQ === 'stop' || lowerQ === 'done') {
          await QuizSessionService.endPostQuizChat(from);
        } else {
          await QuizSessionService.handlePostQuizChat(from, messageBody, postQuizState);
        }
        return true;
      });
      if (postQuizHandled) { typingController.stop(); return; }

      // A letter TYPED during a video / transcript / lesson-plan quiz answers
      // the question it is waiting on, as the option the child saw under that
      // letter. Those quizzes run on the video engine and its own state; the
      // adaptive quiz below never sees them.
      const typedAnswer = await quizInterceptStep('typed quiz answer', () => {
        const VideoQuizService = require('../services/quiz/video-quiz.service');
        // The child's own message id: a free ✅/❌ lands on it.
        return VideoQuizService.answerTypedLetter(from, messageBody, { messageId: message && message.id });
      });
      if (typedAnswer) { typingController.stop(); return; }

      // STOP typed during one of those quizzes ends it, unfinished, and says so
      // in the quiz's language — the same words the adaptive quiz takes below.
      const quizStopped = await quizInterceptStep('class quiz stop', () => {
        const VideoQuizService = require('../services/quiz/video-quiz.service');
        return VideoQuizService.stopTyped(from, messageBody);
      });
      if (quizStopped) { typingController.stop(); return; }

      // BH open-ended capstone  — an in-progress capstone attempt
      // claims the teacher's next text messages as answers. Slash commands
      // pass through (the service refuses them), so /training etc. still work.
      const capstoneHandled = await quizInterceptStep('capstone router', () => {
        const CapstoneDelivery = require('../services/training/capstone-delivery.service');
        return CapstoneDelivery.routeTextAnswer(from, messageBody);
      });
      if (capstoneHandled) { typingController.stop(); return; }

      // The I-SAPS CRQ is the LAST question of a module exam, not
      // a separate capstone, so its answer arrives during a `grand` attempt
      // and the capstone router above does not see it. Claimed only when the
      // question the teacher is on really is open-ended; slash commands pass
      // through either way.
      const openEndedHandled = await quizInterceptStep('open-ended answer router', () => {
        const QuizDeliveryText = require('../services/training/quiz-delivery.service');
        return QuizDeliveryText.routeOpenEndedAnswer(from, messageBody);
      });
      if (openEndedHandled) { typingController.stop(); return; }

      const activeQuizHandled = await quizInterceptStep('adaptive quiz answer', async () => {
        const quizState = await QuizSessionService.getActiveState(from);
        if (!quizState) return false;
        const trimmedQ = messageBody.trim();
        const lowerQ = trimmedQ.toLowerCase();
        if (/^(start quiz|start_quiz|کوئز شروع کریں)$/i.test(trimmedQ)) {
          await QuizSessionService.startQuizFromInvite(from);
        } else if (lowerQ === 'stop' || trimmedQ === 'روکیں') {
          await QuizSessionService.endSession(from, quizState, 'incomplete');
        } else if (/^[abc]$/i.test(trimmedQ) && quizState.currentQuestionId) {
          await QuizSessionService.handleAnswer(from, trimmedQ, quizState);
        } else {
          await WhatsAppService.sendMessage(from,
            '❓ Tap one of the answer buttons above, or type A, B, or C.\n\nType STOP to exit the quiz.'
          );
        }
        return true;
      });
      if (activeQuizHandled) { typingController.stop(); return; }
    }

    // ============================================================
    // bd-2482 (NIETE port of PK bd-2314/2315): Video-quiz share links.
    //
    // Deliberately BEFORE user lookup: a child arriving from a forwarded
    // wa.me link may have no users row at all. The code-parse branch itself
    // is now hoisted above the quiz-state intercept (tryShareCodeJoin,
    // bd-mg9c7.97) — this block only claims the next two free-text messages
    // as their name, then their class.
    // ============================================================
    if (messageBody) {
      try {
        const VideoQuizShare = require('../services/quiz/video-quiz-share.service');
        if (await VideoQuizShare.consumeJoinReply(from, messageBody)) {
          logToFile('Text consumed as video-quiz join detail — short-circuit', { from });
          typingController.stop();
          return;
        }
      } catch (vqErr) {
        logToFile('Video Quiz share: routing error', { error: vqErr.message });
      }

      // A child who got the old link's 'Start quiz' button in the last ten minutes and TYPED instead
      // (a name, a greeting) gets the same button once, not the AI chat (web-quiz-old-link.js tryReoffer).
      // After the quiz intercepts, so a quiz answer is never taken for it; a /command is a request of its own.
      const reoffered = !/^\s*\//.test(messageBody) && await require('../services/quiz/web-quiz-old-link').tryReoffer(from, {
        isChatQuizRunning: () => require('../services/quiz/video-quiz.service').getActiveState(from),
      });
      if (reoffered) { typingController.stop(); return; }
    }

    // ============================================================
    // DATABASE INTEGRATION: Use provided user or get/create
    // ============================================================
  //
  // Two states share the `!user` branches below, and they are NOT the same
  // thing. `getOrCreateUser` returns a row or throws — it never resolves to
  // nothing for someone who merely has no account, because it creates one. So
  // a null user here means the LOOKUP FAILED, and telling her she is not
  // registered is both false and blaming. A coach reported exactly that: during
  // a Cloudflare 522 a registered teacher typing /video was told to register.
  //
  // The swallow itself stays — a child on a forwarded quiz link has no row and
  // must still be served. What stops is discarding WHY the row is missing.
  let userLookupFailed = false;
  const { accountMissingReply } = require('./account-state-reply');
  /** The caller's registration line, but only when it is actually true. */
  const noAccountCopy = (registrationCopy) => accountMissingReply(userLookupFailed, registrationCopy);
  if (!user) {
    try {
      user = await getOrCreateUser(from);
      // `user?.id`, not `user.id`: a resolved-but-empty result is the ONE case
      // that genuinely means "no account", and dereferencing it here threw into
      // the catch below and mislabelled it as an outage.
      logToFile('User retrieved/created', { userId: user?.id, phoneNumber: from });
    } catch (error) {
      // Level `error`, not `info`: this is an outage, and 3,593 degraded
      // operations in 20 days were invisible because nothing here logged.
      userLookupFailed = true;
      logError(`❌ User lookup failed — ${require('../services/phoneless-inbound').describeLookupFailure(error)}`, {
        phoneNumber: from, error: error.message, code: error.code || null,
      });
    }
  } else {
    logToFile('Using provided user object', { userId: user.id, phoneNumber: from });
  }
  // The account this turn is about, for the after-reply registration offer (handleTextMessage).
  // Set HERE, after the quiz and share-link intercepts above: a parent answering a child's quiz
  // has been answered before this line and is never offered the teachers' form.
  turn.user = user;
  turn.lookupFailed = userLookupFailed;

  // bd-d2bdah: "JOIN <code>" (a colleague's invite to her school) and /invite. Behind school_create_in_flow: switch off, or
  // any other text, returns false and routing carries on exactly as before. After turn.user so the join has an account.
  if (user?.id && messageBody && /^\s*(join\b|\/invite\s*$)/i.test(messageBody)) {
    const SchoolInviteChat = require('../services/schools/school-invite.chat');
    const language = user.preferred_language;
    if (/^\s*\/invite\s*$/i.test(messageBody)
      ? await SchoolInviteChat.handleInviteCommand({ user, phone: from, language })
      : await SchoolInviteChat.tryJoinText({ user, phone: from, text: messageBody, language })) {
      typingController.stop();
      return;
    }
  }

  // STOP to the quiz reminder template (nudges/reminder-stop.js): after the quiz intercepts above, so a quiz's own
  // STOP wins. Only an exact STOP/«روکیں» does any I/O; switch absent or no template this week ⇒ false, as before.
  if (user?.id && messageBody && await require('../services/nudges/reminder-stop').handleReminderStop({ user, text: messageBody, to: from })) {
    typingController.stop();
    return;
  }

  // /feedback and /bug (feedback/whatsapp-feedback-intake.service.js): the command, then her next message is the
  // report. Before the 👎-reason windows below: a report she just asked to send is never taken as a survey reason,
  // and "/feedback" typed inside an open window still opens it. Any slash command while waiting ends the wait and
  // goes on to its own door. Switch WHATSAPP_FEEDBACK; off, both calls return false and nothing changes.
  if (messageBody) {
    try {
      const WaFeedback = require('../services/feedback/whatsapp-feedback-intake.service');
      const feedbackArgs = { user, from, messageBody, messageId: message && message.id, lookupFailed: userLookupFailed };
      if (await WaFeedback.tryHandleTrigger(feedbackArgs) || await WaFeedback.tryHandleText(feedbackArgs)) {
        releaseReasonHold(false);
        typingController.stop();
        return;
      }
    } catch (feedbackErr) {
      logToFile('⚠️ WhatsApp feedback intake failed — routing on', { error: feedbackErr.message }, 'error');
    }
  }

  // NOTE: Funnel tracking (chat start) is handled centrally in whatsapp-bot.js
  // before routing to this handler

  // Get or create session for this user
  let sessionId = null;
  if (user) {
    try {
      sessionId = await getOrCreateSession(user.id);
      logToFile('✅ Session retrieved/created', { sessionId });
    } catch (error) {
      logToFile('⚠️ Error with session management', { error: error.message });
    }
  }

  // A bare quiz request ("quiz", "quiz/", "mera quiz", «کویز») is a COMMAND,
  // exactly as a slash command is: the reason windows below let it pass (their
  // window stays open for the real reason) and the /quiz door further down
  // takes it. In production two teachers' "quiz" was stored as a lesson plan's
  // 👎 reason (14 days to 24 Sep).
  // QUIZ_BARE_TEXT_TO_MENU off: false — the windows take whatever comes, as before.
  // THE ONE DOOR (quiz_one_door; read only for a quiz-shaped text): ON → the topic / follow-up windows let a quiz
  // request pass, the /quiz door does not depend on TRANSCRIPT_QUIZ_ENABLED, and the registration Flow is never the
  // second message of a quiz turn. Which words are a quiz request is unchanged. OFF → as before.
  // A shared card's words with its ref ("quiz please jb1a2b3c4d", web_quiz_share_v4 on) are a quiz request too; a
  // message with no ref reads nothing here, and with the switch off the words are today's.
  const shareRefMenu = await require('../services/quiz/web-quiz-share-open').refMenu(messageBody);
  const oneDoorOn = (isQuizMenuRequest(messageBody) || shareRefMenu) ? await require('../services/first-touch/one-door.flags').on() : false;
  const quizMenuRequest = QuizMenuFlags.bareTextToMenu() && (isQuizMenuRequest(messageBody) || shareRefMenu);
  // "portal" typed without the slash ("Portal", «پورٹل», "open portal", "mera portal") is the /portal command, and like a
  // bare quiz request it is a COMMAND: the reason windows below let it pass and the /portal door takes it. A sentence
  // that says more ("portal pe lesson nahi khul raha") is not (portal-request.js). PORTAL_KEYWORD_ROUTING off: false.
  const portalRequest = PortalRequest.keywordRoutingOn() && !String(messageBody || '').trim().startsWith('/') && PortalRequest.isPortalRequest(messageBody);
  // a command word the 👎-reason / topic windows must never take as their answer
  const commandWord = quizMenuRequest || portalRequest;

  // ============================================================
  // COACHING FEEDBACK — REASON CAPTURE (bd-v0toag.49)
  // After a 👎 on "Was this coaching report useful?", her next text within 10 minutes
  // answers "what could we do better?" and must not reach intent detection.
  // ============================================================
  if (user?.id && !commandWord) {
    try {
      const CoachingFeedbackService = require('../services/coaching/coaching-feedback.service');
      const tookIt = await CoachingFeedbackService.handlePendingReason(user.id, from, messageBody, { messageId: message && message.id });
      if (tookIt) {
        logToFile('Coaching Feedback: reason captured, short-circuiting text handler', {
          userId: user.id, from,
        });
        return;
      }
    } catch (coachingFbErr) {
      logToFile('Coaching Feedback: handlePendingReason error (non-fatal)', {
        error: coachingFbErr.message, userId: user.id,
      });
    }
  }

  // ============================================================
  // LP FEEDBACK — REASON CAPTURE
  // If the teacher tapped 👎 on a recent LP within the last 10 minutes,
  // treat their next free-text message as the reason (Redis flag set by
  // lp-feedback.service.js handleFeedbackButton). Short-circuit here so
  // intent detection / AI chat doesn't eat the reason.
  // ============================================================
  // Coaching survey — same shape, checked first because its window is opened by a button
  // tap that is unambiguous; an open coaching window means she is answering "what could we
  // do better?" and that must not reach intent detection.
  if (user?.id && !commandWord) {
    try {
      const CoachingFeedbackService = require('../services/coaching/coaching-feedback.service');
      const tookIt = await CoachingFeedbackService.handlePendingReason(user.id, from, messageBody, { messageId: message && message.id });
      if (tookIt) {
        logToFile('Coaching Feedback: reason captured, short-circuiting text handler', {
          userId: user.id, from,
        });
        return;
      }
    } catch (coachingFbErr) {
      logToFile('Coaching Feedback: handlePendingReason error (non-fatal)', {
        error: coachingFbErr.message, userId: user.id,
      });
    }
  }

  if (user?.id && !commandWord) {
    try {
      const consumed = await LpFeedbackService.consumeReasonIfPending(user.id, from, messageBody, { messageId: message && message.id });
      if (consumed) {
        logToFile('LP Feedback: reason captured, short-circuiting text handler', {
          userId: user.id, from,
        });
        return;
      }
    } catch (feedbackErr) {
      // Non-fatal — if the feedback middleware errors, fall through to normal routing
      logToFile('LP Feedback: consumeReasonIfPending error (non-fatal)', {
        error: feedbackErr.message, userId: user.id,
      });
    }
  }

  // The 6-12 survey's reason window (bd-86ivw). Beside the K-5 one, and for the same reason it
  // sits this early: an open window was opened by HER OWN 👎 tap thirty seconds ago, so the next
  // message is an answer to "which part did not work?" and must not reach intent detection.
  //
  // It also has to beat the 6-12 EDIT router further down this function, which would otherwise
  // read "the activity was too long" as an instruction to rewrite the lesson — spending a model
  // call and changing her document when she was answering a question we asked her.
  if (user?.id && messageBody && !commandWord) {
    try {
      const Lp612FeedbackService = require('../services/lp612-feedback.service');
      const consumed = await Lp612FeedbackService.consumeReasonIfPending(user.id, from, messageBody, { messageId: message && message.id });
      if (consumed) {
        logToFile('LP 6-12 feedback: reason captured, short-circuiting text handler', {
          userId: user.id, from,
        });
        return;
      }
    } catch (lp612FbErr) {
      logToFile('LP 6-12 feedback: consumeReasonIfPending error (non-fatal)', {
        error: lp612FbErr.message, userId: user.id,
      });
    }
    // The assessment survey's "how can we make it better?" — same reason: her own tap opened it.
    try {
      const AssessmentFeedbackService = require('../services/assessment/assessment-feedback.service');
      const consumed = await AssessmentFeedbackService.consumeReasonIfPending(user.id, from, messageBody, { messageId: message && message.id });
      if (consumed) {
        logToFile('Assessment feedback: idea captured, short-circuiting text handler');
        return;
      }
    } catch (asmtFbErr) {
      logToFile('Assessment feedback: consumeReasonIfPending error (non-fatal)', { error: asmtFbErr.message });
    }
  }
  // Not a 👎 reason: a reply is coming — let "typing…" go up (at once if its deadline passed).
  releaseReasonHold();

  // ============================================================
  // FEATURE-BASED REGISTRATION: Check if waiting for name
  // ============================================================
  // bd-2447: `/register` is exempt from the pending-name intercept below —
  // otherwise the literal text "/register" gets swallowed as a name answer.
  // It falls through to the /register command branch, which always opens the
  // registration Flow. Every way of asking ("Register me", "/registered", رجسٹر …) is.
  const isRegisterCommand = isRegistrationIntent(messageBody);

  // the one door (quiz_one_door): a quiz request is never a name answer (a name would make the phone read as a
  // teacher's); the name question stays open for its real answer
  if (user && !isRegisterCommand && !(oneDoorOn && (isQuizMenuRequest(messageBody) || shareRefMenu))) {
    try {
      const isPendingName = await FeatureRegistrationService.isPendingName(user.id);
      if (isPendingName) {
        logToFile('📝 User is pending name registration, handling name response', { userId: user.id });

        // Get user's current language
        const userLanguage = user.preferred_language || 'en';

        // Handle the name response
        const result = await FeatureRegistrationService.handleNameResponse(
          user.id,
          messageBody,
          from,
          userLanguage,
          'text'
        );

        if (result.success) {
          logToFile('✅ Name registration completed via text', { userId: user.id, firstName: result.firstName });
        } else {
          logToFile('⚠️ Name extraction failed, asking again', { userId: user.id });
          // Ask again if extraction failed
          const retryMessages = {
            en: "I didn't quite catch that. What name should I call you by?",
            ur: "میں سمجھ نہیں سکی۔ آپ کو کس نام سے بلاؤں؟",
            ar: "لم أفهم ذلك. ما اسمك؟",
            es: "No entendí bien. ¿Cómo te llamo?"
          };
          await WhatsAppService.sendMessage(from, retryMessages[userLanguage] || retryMessages.en);
        }

        // Stop typing and return early
        if (typingController) typingController.stop();
        return;
      }
    } catch (error) {
      logToFile('⚠️ Error checking pending name status', { error: error.message });
      // Continue with normal flow if check fails
    }
  }

  // Get user's current language preference using user ID
  const currentLanguage = user ? await getUserLanguage(user.id) : 'en';
  logToFile('Current user language preference', { language: currentLanguage, userId: user?.id });

  // Check for explicit language switch command FIRST.
  // bd-2413 (row 11): only honour a switch to a MARKET language (en/ur). A
  // request for Punjabi (or any off-market language) is ignored — Rumi stays on
  // the teacher's current en/ur, rather than locking the whole conversation to
  // an unsupported language.
  const rawOverride = detectLanguageOverride(messageBody);
  const overrideLanguage = isMarketLanguage(rawOverride) ? rawOverride : null;
  if (rawOverride && !overrideLanguage) {
    logToFile('🌐 Off-market language override ignored (keeping en/ur)', {
      requested: rawOverride, userId: user?.id,
    });
  }
  // A brand-new row's first message, plainly English (positive evidence, switch
  // FIRST_REPLY_ENGLISH_EVIDENCE): answer THIS turn in English. Nothing is stored — the row keeps
  // its language and its lock; only the teacher's own choice (setUserLanguage) changes those. Switch off, an
  // existing row, or no evidence → null, and every line below is today's.
  const firstReply = firstReplyLanguage({ user, text: messageBody });
  if (firstReply.language) {
    logToFile('🈯 first reply in English on positive evidence (this turn only)', {
      using: firstReply.language, storedPreference: currentLanguage, reason: firstReply.reason, userId: user?.id,
    });
  }
  let responseLanguage = firstReply.language || currentLanguage;
  let languageSwitched = false;
  // Read at the END of the turn, by when the language resolver below has had its say.
  turn.languageOf = () => responseLanguage;

  // Every door that sends the registration Flow comes through here: the one sender
  // (services/registration-invite.service.js) owns the token, the copy and the fallbacks, and
  // the turn is marked so the after-reply offer does not send it a second time.
  const inviteToRegister = async (reason) => {
    turn.invited = true;
    typingController.stop();
    return RegistrationInvite.sendRegistrationInvite({ user, phone: from, language: responseLanguage, reason });
  };

  if (overrideLanguage && overrideLanguage !== currentLanguage) {
    // Update user's language preference in database and cache using user ID
    if (user) {
      await setUserLanguage(user.id, overrideLanguage);
    }
    responseLanguage = overrideLanguage;
    languageSwitched = true;

    logToFile('🌐 Language switched by user command', {
      from: currentLanguage,
      to: overrideLanguage,
      command: messageBody,
      phoneNumber: from
    });

    // Send confirmation in the NEW language
    const confirmations = {
      en: "✅ I've switched to English. How can I help you today?",
      ur: "✅ میں نے اردو میں تبدیل کر دیا ہے۔ آج میں آپ کی کیسے مدد کر سکتی ہوں؟",
      ar: "✅ لقد تحولت إلى اللغة العربية. كيف يمكنني مساعدتك اليوم؟",
      es: "✅ He cambiado al español. ¿Cómo puedo ayudarte hoy?"
    };

    await WhatsAppService.sendMessage(from, confirmations[overrideLanguage]);

    // Return early if this was just a language switch command
    return;
  }

  // ============================================================
  // ICE BREAKER DETECTION: Handle tapped ice breakers (fix)
  // ============================================================
  const trimmedMessage = messageBody.trim().toLowerCase();

  // bd-onxyu — the app-redirect switches. Each feature door below asks first;
  // true means handled (the Play Store notice went, or the quiet hour silenced
  // it) and the door returns without running the feature. Off — the default —
  // is false and changes nothing. Unregistered senders are never redirected.
  const redirectToApp = async (feature, reason) => {
    if (!user?.id) return false;
    const handled = await redirectIfFlagged(feature, { userId: user.id, from, language: responseLanguage, reason });
    if (handled) typingController.stop();
    return handled;
  };

  // bd-9652yj (queue #166) — the coach app nudge's way back to WhatsApp, asked before every door below: "1" (or
  // "whatsapp") right after the nudge or the report-ready line runs today's WhatsApp flow, and the app's typed line
  // "Continue my visit on WhatsApp (code …)" resumes that visit here. A coach's message only; anyone else's, and any
  // message that is neither, goes on exactly as before (coach-app-nudge.service).
  if (user?.id) {
    const CoachAppNudge = require('../services/coach-app-nudge.service');
    if (await CoachAppNudge.handleInbound(user, from, messageBody, { language: responseLanguage, sessionId })) {
      typingController.stop();
      return;
    }
  }

  // Student Video feedback reason capture — if the teacher tapped "Not really"
  // on a recent video survey and is within the 10-min reason window, capture
  // this text as the reason and short-circuit. Slash commands bypass this
  // (handled inside consumeReasonIfPending).
  if (user?.id && messageBody && !commandWord) {
    try {
      const StudentVideoFeedbackService = require('../services/student-video-feedback.service');
      const consumed = await StudentVideoFeedbackService.consumeReasonIfPending(user.id, from, messageBody);
      if (consumed) {
        logToFile('Text consumed as Student Video feedback reason — short-circuit', { userId: user.id });
        return;
      }
    } catch (svFbErr) {
      logToFile('Student Video Feedback: consumeReasonIfPending error', { error: svFbErr.message });
    }
  }

  // When user taps ice breaker, WhatsApp sends the ice breaker text as message.
  //
  // bd-oak77.13: the strings used to live here AND in
  // scripts/deployment/register-commands-meta.js, and nothing tied the two
  // together — editing the manifest without editing this map silently turned
  // every chip into ordinary text for the LLM router. Both now read
  // shared/config/conversational-components.js, which also holds the superseded
  // English-only chips (handsets cache the list, so an old chip can still arrive
  // days after the manifest changes).
  const action = promptAction(messageBody);

  if (action) {
    logToFile('🧊 Ice breaker detected', { action, userId: user?.id, phoneNumber: from });

    if (!user) {
      await WhatsAppService.sendMessage(
        from,
        noAccountCopy('Sorry, I could not find your account. Please send me a message first.\n\nمعذرت، میں آپ کا اکاؤنٹ نہیں مل سکا۔')
      );
      typingController.stop();
      return;
    }

    const chipFeature = {
      lesson_plan: 'lesson_plan', video: 'video', ai_coaching: 'ai_coaching', training: 'teacher_training',
    }[action];
    if (chipFeature && await redirectToApp(chipFeature, 'chip')) return;

    try {
      switch (action) {
        case 'menu':
          await MenuService.sendMenu(from, user.id, sessionId, responseLanguage, user);
          break;
        case 'lesson_plan':
          // The SAME door free text and /menu use — openLpBrowseFlow, which under
          // LP_612_ROUTE_ALL is the 6-12 menu Flow. `ice_breaker` only labels the log.
          await MenuService._handleLessonPlanningChoice(user.id, sessionId, from, responseLanguage, 'ice_breaker');
          break;
        case 'video':
          await MenuService._handleMediaLibraryChoice(user.id, sessionId, from, responseLanguage);
          break;
        case 'ai_coaching':
          // bd-oak77.13, the operator's ask: the film FIRST (the DC intro the ICT
          // cohort was broadcast on 26-Aug — FDE notification + the Palestine
          // montage), then the coaching entry the bot already has. No second
          // coaching door is built here: _handleClassroomCoachingChoice sends the
          // "upload your classroom recording" prompt and sets AWAITING_CLASSROOM_AUDIO,
          // exactly as the /menu row does. The film is once per teacher
          // (user_feature_first_use), so a second tap is not 5.8 MB again.
          await FeatureIntroService.sendFirstUseIntroIfNeeded(user.id, from, 'ai_coaching', responseLanguage);
          await MenuService._handleClassroomCoachingChoice(user.id, sessionId, from, responseLanguage);
          break;
        case 'training': {
          // One entry point, shared with /training and the menu's Training row.
          const TrainingEntry = require('../services/training/training-entry.service');
          await TrainingEntry.openTrainingFlow(user, from, responseLanguage);
          break;
        }
      }
      logToFile('✅ Ice breaker action completed', { action, userId: user.id });
    } catch (error) {
      logToFile('❌ Error handling ice breaker', { action, error: error.message });
      await WhatsAppService.sendMessage(from, 'Something went wrong. Please try again or type /menu.');
    }

    typingController.stop();
    return; // Stop further processing
  }

  // ============================================================
  // PASTED LESSON PLAN (bd-we73k)
  //
  // A teacher (or a coach mid-/observe) who types her plan into the chat
  // instead of attaching it. Every other LP door needs a WhatsApp media id, so
  // this text used to reach generic AI chat — which answered it with its own
  // invented "coaching feedback" while the session sat at awaiting_lesson_plan
  // with has_lesson_plan=false and Section B scored on nothing.
  //
  // Placed HERE deliberately:
  //  - ungated by _isLeader: a plain teacher on self-serve DC pastes plans too,
  //    and the leader-only re-prompt (bd-5azz0) sits further down;
  //  - ahead of the exam checker, so a plan is never claimed as an exam.
  // The pre-filter inside is pure and DB-free, so ordinary chat pays nothing.
  // ============================================================
  if (user) {
    try {
      const { tryAttachPastedLessonPlan } = require('../services/coaching/lp-coaching/lp-text-paste.service');
      if (await tryAttachPastedLessonPlan({ user, from, text: messageBody })) {
        typingController.stop();
        return;
      }
    } catch (pasteErr) {
      logToFile('⚠️ pasted-LP check failed (falling through to normal routing)', {
        userId: user && user.id, error: pasteErr.message,
      });
    }
  }

  // ============================================================
  // EXAM CHECKER DETECTION: Check for exam check trigger
  //
  // Skip for slash commands — they're explicit user intent and take
  // priority over keyword-based detection. Without this guard, `/exam`
  // (exam GENERATOR — a different feature) is greedily interpreted as
  // "start exam CHECKER" (OCR answer-sheet grading), and any future
  // `/exam*` variant would collide too.
  // ============================================================
  if (user && !trimmedMessage.startsWith('/') && !portalRequest) {
    try {
      const ExamCheckerHandler = require('./exam-checker.handler');
      if (ExamCheckerHandler.shouldTriggerExamChecker(messageBody)
          && !(await ExamCheckerHandler.hasActiveExamSession(user.id))
          && await redirectToApp('exam_checker', 'keyword')) return;
      const result = await ExamCheckerHandler.handleExamText(message, from, user);
      if (result && result.handled) {
        logToFile('✅ Message handled by Exam Checker', { userId: user.id });
        typingController.stop();
        return;
      }
    } catch (error) {
      logToFile('⚠️ Error in exam checker detection', { error: error.message });
      // Continue with regular message handling
    }
  }

  // ============================================================
  // CHILD TEST (bd-s1oo0.4): /egra, /childtest, «بچوں کا ٹیسٹ» — the coach's five-minute
  // EGRA/EGMA test. While one is open, /cancel stops it and /menu stops it before the normal
  // menu below runs. Gated in child-test/conversation/gate.js (CHILD_TEST_ENABLED + coach role +
  // ICT); off, or not its text → false and the message carries on exactly as before.
  // ============================================================
  // The pure gate is checked first, so a teacher's turn never loads the child-test machine.
  const ChildTestGate = require('../services/child-test/conversation/gate');
  if (trimmedMessage && (ChildTestGate.isChildTestAvailable(user) || ChildTestGate.CHILD_TEST_TRIGGER_RX.test(trimmedMessage))) {
    const ChildTest = require('./child-test.handler');
    if (await ChildTest.handleText(from, trimmedMessage, user)) {
      typingController.stop();
      return;
    }
  }

  // ============================================================
  // PORTAL COMMAND DETECTION: Check for /portal command
  // ============================================================
  if (trimmedMessage === '/portal' || trimmedMessage.startsWith('/portal ') || portalRequest) {
    // `form`: 'word' when the teacher typed the word without the slash (PORTAL_KEYWORD_ROUTING), else 'slash'
    logToFile('📱 /portal command detected', { userId: user?.id, phoneNumber: from, form: portalRequest ? 'word' : 'slash' });

    if (!user) {
      // Edge case: user not found in database
      await WhatsAppService.sendMessage(
        from,
        noAccountCopy('Sorry, I could not find your account. Please send me a message first to register.\n\nمعذرت، میں آپ کا اکاؤنٹ نہیں مل سکا۔')
      );
      return;
    }

    // Not registered: the form first. /portal used to hand her a portal setup link for an
    // account with no name, role or school behind it.
    if (!isRegistered(user)) {
      await inviteToRegister('portal');
      return;
    }

    try {
      const response = await handlePortalCommand(user, from);

      // Only send message if handler returned non-empty response
      // (PortalInviteService sends its own message for new invitations)
      if (response && response.trim().length > 0) {
        await WhatsAppService.sendMessage(from, response);
      }

      logToFile('✅ /portal command processed successfully', { userId: user.id });
    } catch (error) {
      logToFile('❌ Error processing /portal command', {
        userId: user.id,
        error: error.message,
        stack: error.stack
      });

      await WhatsAppService.sendMessage(
        from,
        'Sorry, something went wrong with the portal command. Please try again later.\n\nمعذرت، پورٹل کمانڈ میں کچھ غلط ہو گیا۔'
      );
    }

    return; // Stop further processing
  }

  // ============================================================
  // OBSERVE COMMAND (FEAT-102): /observe — ICT/NIETE school-leader (Coach /
  // Principal / AEO) classroom-observation capture on FICO. All gating
  // (capability via OBSERVE_MEWAKA_FLOW_ID, leader-role family, one-time
  // onboarding) lives in observe-gate.js + observe-command.handler.js. When
  // observe is OFF the handler returns false and the message falls through to
  // normal processing — teacher behaviour provably unchanged.
  // ============================================================
  // /observe2 — the FICO field-form pilot (live form during the lesson, then "What Rumi heard").
  // Gated in observe2/gate.js; off (false) → falls through like any text. /^\/observe\b/ below
  // does not match "/observe2", so the two commands never shadow each other.
  // Retired (app_settings.observe2_retired, default off; observe2/retire.js): the one-line notice, then the /observe
  // door below runs with "/observe", so the coach gets exactly what /observe opens. Visits already started are untouched.
  // bd-eqkr0n (queue #203 follow-up) — a principal's bare "observe" (no slash) asks the same door as /observe, so a
  // principal on the principal app gets the app's button (app-redirect 2g). Off the app, or anyone else: not handled,
  // and the message goes on to the classifier exactly as before.
  if (user?.id && isPrincipalRole(user.role) && isBareObserveWord(trimmedMessage)) {
    if (await redirectToApp('observe', 'bare_command')) return;
  }

  let observeCommand = trimmedMessage;
  if (/^\/observe2\b/i.test(trimmedMessage)) {
    const { announceIfRetired } = require('../services/observe/observe2/retire');
    if (await announceIfRetired(user, from)) {
      observeCommand = '/observe';
    } else {
      if (await redirectToApp('observe', 'command')) return;
      const { handleObserve2Command } = require('../services/observe/observe2/start');
      const observe2Handled = await handleObserve2Command(user, from, trimmedMessage);
      if (observe2Handled) return;
    }
  }

  if (/^\/observe\b/i.test(observeCommand)) {
    if (await redirectToApp('observe', 'command')) return;
    const { handleObserveCommand } = require('./observe-command.handler');
    const observeHandled = await handleObserveCommand(user, from, observeCommand);
    if (observeHandled) return;
  }

  // ============================================================
  // REMARK COMMAND : /remark — STEPS "S" Supervisor Remark, the
  // principal's quarterly evaluation of each teacher in her school. All gating
  // (capability `remark.author` via feature_permissions, plus an OPEN
  // evaluation cycle) lives in remark-gate.js + remark-command.handler.js.
  // Returns false on a non-match so normal chat is untouched.
  // ============================================================
  if (/^\/remark\b/i.test(trimmedMessage)) {
    if (await redirectToApp('remark', 'command')) return;
    const { handleRemarkCommand } = require('./remark-command.handler');
    const remarkHandled = await handleRemarkCommand(user, from, trimmedMessage);
    if (remarkHandled) return;
  }

  // FEAT-102: a school leader mid send-flow — the next text is the observed
  // teacher's name + phone (state-gated; teachers and normal chat untouched).
  {
    const { isSchoolLeader: _isLeader } = require('../services/observe/observe-gate');
    if (_isLeader(user)) {
      try {
        const ObserveState = require('../services/observe/observe-state.service');
        const sendState = await ObserveState.getState(user.id);
        const { DETAILS_TEXT_STATES } = require('../services/observe/observe-send.service');
        // "Someone else" on "Which teacher did you observe?": the next text is the teacher's name,
        // matched to the coach's schools, unless the send flow asked for a name and number since.
        // A slash command or anything that is not a name is never taken (observe-who).
        try {
          const ObserveWho = require('../services/observe/observe-who.service');
          const detailsAt = sendState && DETAILS_TEXT_STATES.includes(sendState.state) ? sendState.updatedAt : null;
          if (await ObserveWho.handleTypedTeacherName(user, from, messageBody.trim(), { otherPromptAt: detailsAt })) return;
        } catch (whoErr) {
          logToFile('❌ observe-who: typed teacher name check failed (falling through)', {
            userId: user && user.id, error: whoErr.message,
          }, 'error');
        }
        if (sendState && DETAILS_TEXT_STATES.includes(sendState.state)) {
          const ObserveSend = require('../services/observe/observe-send.service');
          const consumed = await ObserveSend.handleTeacherDetailsText(user, from, trimmedMessage, sendState);
          if (consumed) return;
        }
      } catch (sendErr) {
        logToFile('⚠️ observe send-state check failed (falling through to chat)', {
          userId: user && user.id, error: sendErr.message,
        });
      }
      // bd-5azz0: a leader typing while a session waits at awaiting_lesson_plan
      // ("No", "wait", the teacher's name…) used to fall into generic AI chat
      // and the session wedged until the 60-min sweep advanced it LP-less.
      // Re-send the LP prompt instead (recency-guarded inside the service so a
      // days-old wedged row can never hijack normal conversation). Slash
      // commands pass through untouched — /menu and /reading are matched
      // FURTHER DOWN this handler, so consuming them here would swallow them.
      try {
        const { resendLpPromptIfWaiting } = require('../services/coaching/lp-coaching/lp-step.service');
        if (!trimmedMessage.startsWith('/') && await resendLpPromptIfWaiting(user, from)) return;
      } catch (lpErr) {
        logToFile('⚠️ observe LP-step text check failed (falling through to chat)', {
          userId: user && user.id, error: lpErr.message,
        });
      }
    }
  }

  // ============================================================
  // ROSTER COMMAND: photograph a school's attendance register
  // ============================================================
  // The command body lives in handlers/roster-command.js so it can be executed
  // by a test; this branch only dispatches.
  if (trimmedMessage === '/roster') {
    if (await redirectToApp('classes', 'command')) return;
    // A register belongs to a school: an adult with no school picks it on the form first.
    if (needsSchoolForFeature(user)) {
      await inviteToRegister('school_feature');
      return;
    }
    const { handleRosterCommand } = require('./roster-command');
    await handleRosterCommand({ user, from, typingController, noAccountCopy });
    return;
  }

  // ============================================================
  // READING TEST COMMAND DETECTION: Check for /reading test command
  // ============================================================
  if (trimmedMessage === '/reading test' || trimmedMessage === '/readingtest') {
    logToFile('📖 /reading test command detected', { userId: user?.id, phoneNumber: from });
    if (await redirectToApp('reading_test', 'command')) return;

    if (!user) {
      // Edge case: user not found in database
      await WhatsAppService.sendMessage(
        from,
        noAccountCopy('Sorry, I could not find your account. Please send me a message first to register.\n\nمعذرت، میں آپ کا اکاؤنٹ نہیں مل سکا۔')
      );
      return;
    }

    // ------------------------------------------------------------------
    // AVAILABILITY GATE — bd-twhcj.
    //
    // Reading assessment has code and tables here but NO published Flow on this
    // WhatsApp account, so READING_ASSESSMENT_FLOW_ID is unset and the send
    // below was being called with `flowId: undefined`. It failed 57 times out of
    // 57 across 43 teachers in 20 days, and every one of them was told
    // "something went wrong… please try again later" — a transient-fault story
    // about a permanent absence, which is why they kept trying.
    //
    // Refuse BEFORE the send. Two things follow from that, both deliberate:
    //   * the teacher gets a message that names the real state, in their own
    //     language;
    //   * this is logged at WARN, not info. The boot validator already warned
    //     about this exact variable 116 times — at level:info, where nobody
    //     filtering a dashboard on level>=warn could ever see it.
    //
    // This is NOT the same outcome as a send that was attempted and failed;
    // that path is below and keeps its own distinct message and an error-level
    // log, so a teacher and an on-caller each learn the true state.
    // ------------------------------------------------------------------
    if (!isFeatureRunnable('reading')) {
      typingController.stop();
      logToFile('🚫 /reading test refused — reading assessment is not available on this deployment', {
        userId: user.id,
        phoneNumber: from,
        missingEnv: 'READING_ASSESSMENT_FLOW_ID',
      }, 'warn');
      const refusalLanguage = await getUserLanguage(user.id) || user.preferred_language || null;
      await WhatsAppService.sendMessage(
        from,
        resolveUx('readingNotAvailable', { language: refusalLanguage })
      );
      return;
    }

    try {
      // Stop typing indicator before sending video
      typingController.stop();

      // Get user's language for intro message
      const userLanguage = await getUserLanguage(user.id) || 'en';

      // Integration Point 2: First-time slash command - send intro video if first use
      // This is implicit consent since user initiated the command
      const videoSent = await FeatureIntroService.sendFirstUseIntroIfNeeded(
        user.id,
        from,
        'reading',
        userLanguage
      );

      if (videoSent) {
        logToFile('📹 First-use intro video sent for reading assessment', { userId: user.id });
      }

      // Send WhatsApp Flow for reading assessment setup
      const flowSent = await WhatsAppService.sendFlow(from, {
        flowId: process.env.READING_ASSESSMENT_FLOW_ID,
        header: '📚 Reading Assessment',
        body: 'Let\'s set up a reading assessment for your student. This will help measure their reading fluency and comprehension.',
        footer: 'Takes about 5-10 minutes',
        buttonText: 'Start Assessment',
        screen: 'BASIC_INFO'  // Multi-screen flow v3: first screen
      });

      if (flowSent) {
        logToFile('✅ Reading assessment flow sent successfully', { userId: user.id });
        // Mark feature as used (after video was shown)
        await FeatureIntroService.markFeatureUsed(user.id, 'reading');
      } else {
        // The flow id IS configured and the send still failed — a genuinely
        // different state from the availability refusal above, and the only one
        // of the two that is worth waking someone for.
        throw new Error('Failed to send WhatsApp Flow');
      }
    } catch (error) {
      logToFile('❌ Error sending reading assessment flow', {
        userId: user?.id,
        flowId: process.env.READING_ASSESSMENT_FLOW_ID,
        error: error.message,
        stack: error.stack
      }, 'error');

      await WhatsAppService.sendMessage(
        from,
        'Sorry, something went wrong starting the reading test. Please try again later.\n\nمعذرت، ریڈنگ ٹیسٹ شروع کرنے میں کچھ غلط ہو گیا۔'
      );
    }

    return; // Stop further processing
  }

  // ============================================================
  // QUIZ FOLLOW-UP: teacher tapped a follow-up button earlier ("Revise +
  // next topic" / "Extension" / "Bridge") and we asked for the next topic.
  // This reply is that topic — route it to the follow-up service.
  // ============================================================
  if (user?.id && messageBody && !(oneDoorOn && (isQuizMenuRequest(messageBody) || shareRefMenu))) {
    try {
      const QuizFollowUpService = require('../services/quiz/quiz-follow-up.service');
      const awaiting = await QuizFollowUpService.getAwaitingState(user.id);
      if (awaiting) {
        typingController.stop();
        await QuizFollowUpService.handleNextTopicReply(user.id, from, await getUserLanguage(user.id) || 'en', messageBody);
        return;
      }
    } catch (e) {
      logToFile('⚠️ Quiz follow-up topic check error (non-fatal)', { error: e.message });
    }
  }

  // ============================================================
  // QUIZ TOPIC RESPONSE: user is replying with a quiz topic after /quiz
  // ============================================================
  if (user?.id && !(oneDoorOn && (isQuizMenuRequest(messageBody) || shareRefMenu))) {
    try {
      const active = await ConversationState.getState(user.id);
      if (active && active.flow === 'quiz' && active.step === 'awaiting_topic') {
        const state = active.payload || {};
        await ConversationState.clearState(user.id, { flow: 'quiz' });
        typingController.stop();
        const QuizOrchestrator = require('../services/quiz/quiz-orchestrator.service');
        await QuizOrchestrator.handleTopicReply(user, from, messageBody.trim(), state);
        return;
      }
    } catch (error) {
      logToFile('⚠️ Error checking quiz topic state', { userId: user?.id, error: error.message });
    }
  }

  // ============================================================
  // SCHOOL CARD: "/school card [EMIS or school name]" (or "school card …") — a coach on the School card switch and the
  // coach app gets ONE message with an Open button: one of her schools' page when the rest names exactly one, else My
  // schools (app-redirect.service openSchoolCard). The query is read from the message as she typed it, not the
  // lower-cased copy. Anyone else (switch off, not a coach, off the coach app) is not handled and goes on exactly as
  // before. Reading and picking live in services/schools/school-card-door.js.
  // ============================================================
  const schoolCardAsk = user?.id ? parseSchoolCardCommand(messageBody) : null;
  if (schoolCardAsk) {
    logToFile('🏫 /school card command detected', { tk: teacherRef(user.id), hasQuery: Boolean(schoolCardAsk.query) });
    if (await openSchoolCard({ userId: user.id, from, language: responseLanguage, query: schoolCardAsk.query })) {
      typingController.stop();
      return;
    }
  }

  // ============================================================
  // TRAINING COMMAND: /training — open the Teacher Training Flow.
  // Renders 4 level cards with per-teacher progress + PNG badges (from R2).
  // Flow ID from env; if empty, we send a plain-text fallback so the command
  // never disappears (the Flow must be published to Meta separately).
  // ============================================================
  const lowerTrimmed = trimmedMessage.toLowerCase();
  if (
    trimmedMessage === '/training' ||
    trimmedMessage === '/trainings' ||
    lowerTrimmed === 'training' ||
    lowerTrimmed === 'trainings' ||
    lowerTrimmed === 'show me training' ||
    lowerTrimmed === 'show me trainings' ||
    lowerTrimmed === 'open training' ||
    lowerTrimmed === 'open trainings'
  ) {
    logToFile('🎓 /training command detected', { userId: user?.id, phoneNumber: from });
    if (await redirectToApp('teacher_training', 'command')) return;
    if (!user) {
      typingController.stop();
      await WhatsAppService.sendMessage(
        from,
        noAccountCopy('Sorry, I could not find your account. Please send me a message first to register.\n\nمعذرت، میں آپ کا اکاؤنٹ نہیں مل سکا۔')
      );
      return;
    }
    // one entry point, shared with the menu's Training row. A second
    // copy here is how the two would drift.
    typingController.stop();
    const trainingLanguage = await getUserLanguage(user.id) || 'en';
    const TrainingEntry = require('../services/training/training-entry.service');
    await TrainingEntry.openTrainingFlow(user, from, trainingLanguage);
    return;
  }

  // ============================================================
  // CERTIFICATES COMMAND
  //   /certificates            → list the teacher's earned certifications
  //   /certificate <CODE>      → send THAT certificate as a PDF document
  //
  // The PDF is fetched-or-minted through the same shared service the portal
  // reaches over the internal API, so a certificate a teacher can download in
  // the browser is exactly the one they get in chat — legacy certificates
  // included, which render on first request either way.
  //
  // Parsing and delivery live in the service, not here: this handler pulls in
  // ~40 services and cannot be booted in a test, so logic inlined in it is
  // untestable by construction.
  // ============================================================
  const certCommand = parseCertificateCommand(trimmedMessage);
  if (certCommand) {
    logToFile('🏆 /certificates command detected', { userId: user?.id, phoneNumber: from, code: certCommand.code });
    if (await redirectToApp('teacher_training', 'certificates_command')) return;
    if (!user) {
      typingController.stop();
      await WhatsAppService.sendMessage(
        from,
        noAccountCopy('Sorry, I could not find your account. Please send me a message first to register.')
      );
      return;
    }
    // A named certificate: fetch-or-mint it and send the file itself.
    if (certCommand.code) {
      const result = await deliverCertificateByCode(supabase, {
        userId: user.id,
        phoneNumber: from,
        certificateCode: certCommand.code,
      });
      typingController.stop();
      if (result.ok) return;
      await WhatsAppService.sendMessage(
        from,
        result.reason === 'not_found'
          ? `I could not find a certificate with the code \`${certCommand.code}\` in your records.\n\nSend /certificates to see the ones you have earned.`
          : "I could not prepare that certificate just now. Please try again in a moment — it is safe in your records either way."
      );
      return;
    }

    const { data: certs } = await supabase
      .from('training_certificates')
      .select('certificate_code, teacher_name_snapshot, level_name_snapshot, issued_at, level_id, ' + LevelLabels.CERTIFICATE_LEVEL_EMBED)
      .eq('user_id', user.id)
      .order('level_id', { ascending: true });
    typingController.stop();
    if (!certs || certs.length === 0) {
      await WhatsAppService.sendMessage(
        from,
        "You don't have any NIETE certifications yet.\n\nComplete a level's courses and pass the grand quiz to earn one. Type /training to get started."
      );
      return;
    }
    // One level number: the one the certificate PDF prints (level-label.rules.js).
    await WhatsAppService.sendMessage(from, LevelLabels.certificatesListText(certs));
    logToFile('🏆 Sent certificates list', { userId: user.id, count: certs.length });
    return;
  }

  // ============================================================
  // ASSESSMENT COMMAND — five names for one thing, because a teacher reaching
  // for this thinks "exam" as often as she thinks "assessment", and guessing
  // wrong costs her a round trip.
  //
  // These are slash commands, which matters: the exam CHECKER matches on
  // keywords but is skipped for anything starting with '/', so /exam here
  // cannot collide with it.
  // ============================================================
  if (['/assessment', '/assess', '/assessments', '/exam', '/exams'].includes(trimmedMessage)) {
    logToFile('📝 assessment command', { userId: user?.id, command: trimmedMessage });
    if (await redirectToApp('assessment_generator', 'command')) return;
    if (!user) {
      typingController.stop();
      await WhatsAppService.sendMessage(from,
        'Send me a message first so I know who you are.\n\nپہلے مجھے پیغام بھیجیں تاکہ میں آپ کو پہچان سکوں۔');
      return;
    }

    // One door, in assessment-entry.service: both gates (the presence of
    // ASSESSMENT_GEN_FLOW_ID and the shared fail-closed DB switch), the copy and
    // the honest fallback live there, so a menu row opens exactly what this
    // command opens.
    typingController.stop();
    const { openAssessmentFlow } = require('../services/assessment-entry.service');
    await openAssessmentFlow({
      from,
      userId: user.id,
      language: await getUserLanguage(user.id),
      reason: 'command',
    });
    return;
  }

  // ============================================================
  // QUIZ COMMAND: /quiz [topic] — generate + send a quiz to the class.
  // Direct path (QuizOrchestrator). A Quiz Manager Flow can be layered later
  // via QUIZ_FLOW_ID, but the direct path needs no Meta-flow registration.
  // ============================================================
  const TranscriptQuizList = require('../services/quiz/transcript-quiz-list.service');
  const TranscriptQuizOffer = require('../services/quiz/transcript-quiz-offer.service');
  if ((TranscriptQuizList.isQuizCommand(messageBody) || (oneDoorOn && (isQuizMenuRequest(messageBody) || shareRefMenu)))
      && (oneDoorOn || !(TranscriptQuizOffer.enabled() === false && !/^\/quiz(\s|$)/i.test(trimmedMessage)))) {
    logToFile('📝 /quiz command detected', { userId: user?.id, phoneNumber: from });
    if (await redirectToApp('quiz', 'command')) return;
    if (!user) {
      typingController.stop();
      await WhatsAppService.sendMessage(
        from,
        noAccountCopy('Sorry, I could not find your account. Please send me a message first to register.\n\nمعذرت، میں آپ کا اکاؤنٹ نہیں مل سکا۔')
      );
      return;
    }
    // Transcript quiz (flag-gated): /quiz — and every bare spelling of it
    // (quiz-menu-request.js) — opens the teacher's quiz menu: their recorded
    // lessons and lesson plans, and the quizzes made from them. WHICH menu, for
    // whoever holds this phone (a question waiting, a child, a coach, a
    // teacher), is decided in one place: quiz-menu-entry.service.
    if (oneDoorOn) turn.oneDoor = true;   // the one door: no registration Flow after this turn's ONE reply
    if (TranscriptQuizOffer.enabled() || oneDoorOn) {
      typingController.stop();
      try {
        const responseLanguage = await getUserLanguage(user.id) || null;
        const QuizMenuEntry = require('../services/quiz/quiz-menu-entry.service');
        await QuizMenuEntry.openQuizMenu({
          user, from, language: responseLanguage, sessionId, trigger: 'text', ...(oneDoorOn ? { body: messageBody } : {}),
        });
      } catch (error) {
        logToFile('❌ transcript quiz: /quiz list failed', { userId: user.id, error: error.message }, 'error');
      }
      return;
    }
    try {
      const QuizOrchestrator = require('../services/quiz/quiz-orchestrator.service');
      const responseLanguage = await getUserLanguage(user.id) || 'en';
      const topic = trimmedMessage.replace(/^\/quiz[\s,:;\-]*/i, '').trim() || null;
      await QuizOrchestrator.initiateQuizRequest(user, from, sessionId, responseLanguage, topic);
      logToFile('✅ Quiz orchestration started', { userId: user.id, topic });
    } catch (error) {
      logToFile('❌ Error initiating quiz', { userId: user?.id, error: error.message });
      typingController.stop();
      await WhatsAppService.sendMessage(
        from,
        'Sorry, something went wrong starting the quiz. Please try again.\n\nمعذرت، کوئز شروع کرنے میں کچھ غلط ہو گیا۔'
      );
    }
    return;
  }

  // ============================================================
  // LP BARE COMMAND (bd-hgwfo, was FEAT-059 / bd-hvhhu): a message that is
  // JUST "lp" / "lesson plan" / "/lesson plans" / "لیسن پلان" opens the
  // catalogue Flow — the isVideoCommand shape (bd-2486).
  //
  // It used to fire on ANY mention, because a message that reached the LLM
  // "often produced a GENERATED plan instead of the ready-made corpus". bd-2540
  // retired generation, which removed the reason and left the cost: 748
  // intercepts in 14 days of production, 47% of them messages the picker could
  // not answer — "shorten this lp" 30s after a delivery, dictated observations,
  // a teacher saying the plans she got were useless. Anything with content now
  // reaches the LLM classifier, which knows what was just delivered (bd-wpupy):
  // a NEW request still lands on this same Flow via the lesson_plan intent; a
  // follow-up about the lesson she has gets the lesson rewritten.
  // ============================================================
  {
    const lpMatch = matchLessonPlanIntent(trimmedMessage);
    if (lpMatch.matched && await redirectToApp('lesson_plan', 'bare_command')) return;
    if (lpMatch.matched && process.env.PAKISTAN_LP_FLOW_ID) {
      logToFile('📘 LP bare command → opening catalogue Flow', {
        userId: user?.id, phoneNumber: from, message: trimmedMessage,
        token: lpMatch.token, tier: lpMatch.tier,
      });
      if (!user) {
        typingController.stop();
        await WhatsAppService.sendMessage(
          from,
          noAccountCopy('Sorry, I could not find your account. Please send me a message first to register.\n\nمعذرت، میں آپ کا اکاؤنٹ نہیں مل سکا۔')
        );
        return;
      }
      typingController.stop();
      turn.planTurn = true; // SPEC_FTUE §12: the registration Flow comes after the plan, not with it (REGISTRATION_AFTER_PLAN)
      const responseLanguage = await getUserLanguage(user.id) || 'en';
      await openLpBrowseFlow({ from, userId: user.id, language: responseLanguage, reason: 'bare_command' });
      return;
    }
  }

  // ============================================================
  // VIDEO GENERATION COMMAND: Check for /video command
  // bd-2482/bd-2486 (ported from PK): a bare "video" (no slash) also opens
  // the library — teachers type the plain word more often than the slash
  // form. Exact-match only (not startsWith/substring) so a real sentence
  // like "make me a video on photosynthesis" still falls through to AI
  // video generation below. isVideoCommand() is shared with PK's identical
  // fix, extracted into a named/testable matcher (mirrors isSelectVideoButton).
  // ============================================================
  if (isVideoCommand(trimmedMessage)) {
    logToFile('🎬 /video command detected', { userId: user?.id, phoneNumber: from });
    if (await redirectToApp('video', 'command')) return;

    if (!user) {
      // bd-2475 (ported from PK) — a binge-declining child was told
      // "/video always works". Honour that before falling to the
      // teacher-only noAccount message.
      if (await tryChildVideoMenu(from, user?.preferred_language)) return;
      await WhatsAppService.sendMessage(
        from,
        noAccountCopy('Sorry, I could not find your account. Please send me a message first to register.\n\nمعذرت، میں آپ کا اکاؤنٹ نہیں مل سکا۔')
      );
      return;
    }

    // One door, in student-videos-entry.service. It returns false when no
    // library is provisioned for this deployment, and says nothing — /video then
    // falls through to runtime generation below, which is the existing contract.
    const { openStudentVideosFlow } = require('../services/student-videos-entry.service');
    const libraryOpened = await openStudentVideosFlow({
      from,
      userId: user?.id,
      language: responseLanguage,
      reason: 'command',
    });
    if (libraryOpened) {
      typingController.stop();
      return;
    }

    try {
      typingController.stop();

      // Extract topic from command if provided (e.g., "/video gravity")
      const topic = trimmedMessage.replace(/^\/video\s*/i, '').trim() || null;

      await VideoOrchestrator.initiateVideoRequest(user, from, sessionId, responseLanguage, topic);
      logToFile('✅ Video generation initiated', { userId: user.id, topic });
    } catch (error) {
      logToFile('❌ Error initiating video generation', {
        userId: user?.id,
        error: error.message,
        stack: error.stack
      });

      await WhatsAppService.sendMessage(
        from,
        'Sorry, something went wrong starting video generation. Please try again later.\n\nمعذرت، ویڈیو بنانے میں کچھ غلط ہو گیا۔'
      );
    }

    return; // Stop further processing
  }

  // ============================================================
  // VIDEO TOPIC RESPONSE: Check if user is replying with video topic
  // CRITICAL: Must check BEFORE other processing to capture topic reply
  // ============================================================
  if (user) {
    try {
      const awaitingTopicState = await VideoOrchestrator.checkAwaitingTopic(user.id);

      if (awaitingTopicState) {
        logToFile('📹 User responding to video topic prompt', {
          userId: user.id,
          topic: messageBody.substring(0, 100)
        });

        typingController.stop();

        // Clear the awaiting state
        await VideoOrchestrator.clearAwaitingTopic(user.id);

        // Use the message as the topic and initiate video generation
        await VideoOrchestrator.initiateVideoRequest(
          user,
          from,
          awaitingTopicState.sessionId,
          awaitingTopicState.language,
          messageBody.trim()  // User's reply IS the topic
        );

        return; // Stop further processing
      }
    } catch (error) {
      logToFile('⚠️ Error checking video topic state', {
        userId: user?.id,
        error: error.message
      });
      // Continue with normal flow if state check fails
    }
  }

  // ============================================================
  // VIDEO CUSTOMIZATION RESPONSE: Check if user is providing customization
  // CRITICAL: Must check BEFORE other processing to capture customization reply
  // Issue #35: After customization → Style selection (not direct generation)
  // ============================================================
  if (user) {
    try {
      const awaitingCustomizationState = await VideoOrchestrator.checkAwaitingCustomization(user.id);

      if (awaitingCustomizationState) {
        logToFile('📹 User responding to video customization prompt', {
          userId: user.id,
          response: messageBody.substring(0, 100)
        });

        typingController.stop();

        // Clear the awaiting state
        await VideoOrchestrator.clearAwaitingCustomization(user.id);

        // Check if user wants to skip
        const skipKeywords = ['skip', 'no', 'نہیں', 'لا', 'تخطي', 'saltar'];
        const isSkip = skipKeywords.some(kw =>
          messageBody.toLowerCase().trim() === kw.toLowerCase()
        );

        const customization = isSkip ? null : messageBody.trim();

        // Issue #35: Proceed to style selection (not direct generation)
        await VideoOrchestrator.askForStyle(
          from,
          user.id,
          awaitingCustomizationState.sessionId,
          awaitingCustomizationState.language,
          awaitingCustomizationState.topic,
          customization
        );

        return; // Stop further processing
      }
    } catch (error) {
      logToFile('⚠️ Error checking video customization state', {
        userId: user?.id,
        error: error.message
      });
      // Continue with normal flow if state check fails
    }
  }

  // ============================================================
  // COMPREHENSION TEXT ANSWER HANDLING
  // CRITICAL: Must check BEFORE normal conversation to route comprehension answers
  // ============================================================
  if (user) {
    try {
      const RedisComprehensionService = require('../services/redis-comprehension.service');
      const activeFlow = await RedisComprehensionService.findActiveFlowByUser(user.id);

      logToFile('🔍 Text routing check - comprehension', {
        hasActiveFlow: !!activeFlow,
        assessmentId: activeFlow?.assessment_id || 'none',
        currentQuestion: activeFlow?.current_question_index,
        totalQuestions: activeFlow?.questions?.length,
        answersCollected: activeFlow?.answers?.length || 0
      });

      if (activeFlow) {
        logToFile('📝 Comprehension TEXT answer detected', {
          assessmentId: activeFlow.assessment_id,
          currentQuestion: activeFlow.current_question_index,
          answerText: messageBody.substring(0, 50) + '...'
        });

        // Stop typing indicator
        typingController.stop();

        // Import ComprehensionService
        const ComprehensionService = require('../services/reading/comprehension.service');

        // Get question data from Redis flow state
        const questions = activeFlow.questions;
        const currentQuestionIndex = activeFlow.current_question_index;
        const questionData = questions[currentQuestionIndex];
        const assessmentId = activeFlow.assessment_id;

        // Get language from assessment record
        const { data: assessment } = await supabase
          .from('reading_assessments')
          .select('language, grade_level')
          .eq('id', assessmentId)
          .single();
        const language = assessment?.language || 'en';

        // Evaluate TEXT answer directly (no transcription needed)
        const answerEvaluation = await ComprehensionService.evaluateTextAnswer(
          questionData,
          messageBody,
          language
        );

        logToFile('Comprehension text answer evaluated', {
          questionId: questionData.id,
          correct: answerEvaluation.correct,
          confidence: answerEvaluation.confidence
        });

        // Record answer in Redis and get updated state
        const updatedFlow = await RedisComprehensionService.recordAnswer(
          assessmentId,
          answerEvaluation
        );

        // Check if more questions remain
        const nextQuestionIndex = updatedFlow.current_question_index;

        logToFile('🔄 Comprehension progress check (text)', {
          currentQuestionIndex,
          nextQuestionIndex,
          totalQuestions: questions.length,
          answersCollected: updatedFlow.answers.length,
          hasMoreQuestions: nextQuestionIndex < questions.length
        });

        if (nextQuestionIndex < questions.length) {
          // Send next question immediately
          const nextQuestion = questions[nextQuestionIndex];

          logToFile('📤 Sending next comprehension question', {
            questionNumber: nextQuestionIndex + 1,
            totalQuestions: questions.length,
            questionType: nextQuestion.type,
            hasImage: !!nextQuestion.imageUrl
          });

          // Handle image questions (word-level comprehension)
          if (nextQuestion.imageUrl && nextQuestion.buttons) {
            await WhatsAppService.sendImageWithButtons(
              from,
              nextQuestion.imageUrl,
              `Question ${nextQuestionIndex + 1}/${questions.length}: ${nextQuestion.question}`,
              nextQuestion.buttons
            );
          } else {
            await WhatsAppService.sendMessage(
              from,
              `Question ${nextQuestionIndex + 1}/${questions.length}: ${nextQuestion.question}`
            );
          }

          logToFile('✅ Next comprehension question sent (text flow)', {
            questionIndex: nextQuestionIndex,
            totalQuestions: questions.length,
            answersStored: updatedFlow.answers.length
          });
        } else {
          // All questions answered - finalize comprehension assessment
          const answers = updatedFlow.answers;
          logToFile('🎉 All comprehension questions answered (text) - finalizing assessment', {
            assessmentId,
            totalAnswers: answers.length,
            correctAnswers: answers.filter(a => a.correct).length,
            score: Math.round((answers.filter(a => a.correct).length / answers.length) * 100) + '%'
          });

          // Analyze comprehension results
          const comprehensionAnalysis = await ComprehensionService.analyzeComprehension(
            questions,
            answers,
            assessment.grade_level,
            language
          );

          // Save to reading_assessments table
          await supabase
            .from('reading_assessments')
            .update({
              comprehension_questions: questions,
              comprehension_answers: answers,
              comprehension_analysis: comprehensionAnalysis,
              comprehension_score: comprehensionAnalysis.score,
              status: 'comprehension_completed'
            })
            .eq('id', assessmentId);

          // Clean up Redis flow state
          await RedisComprehensionService.clearComprehensionState(assessmentId);

          // Generate combined fluency + comprehension report
          const ReadingAnalysisService = require('../services/reading/analysis.service');
          try {
            await ReadingAnalysisService.generateCombinedReport(assessmentId, from);
          } catch (reportError) {
            logToFile('❌ CRITICAL: Failed to generate combined report after comprehension completion', {
              assessmentId,
              error: reportError.message,
              stack: reportError.stack
            });
            await WhatsAppService.sendMessage(
              from,
              'Sorry, there was an error generating the final report. Please contact support.\n\nمعذرت، رپورٹ بنانے میں خرابی آ گئی۔'
            );
          }
        }

        return; // Exit early - comprehension flow handled
      }
    } catch (error) {
      logToFile('⚠️ Error checking comprehension state (text)', {
        userId: user?.id,
        error: error.message,
        stack: error.stack
      });
      // Don't return - let the message continue to normal processing if comprehension check fails
    }
  }

  // If no explicit switch, detect language from content and use it for response
  const detectedLanguage = LanguageDetectorService.detectLanguage(messageBody);

  // One resolver for text AND voice, so the two cannot diverge again. It only
  // overrides a stored preference on UNAMBIGUOUS script evidence: Perso-Arabic
  // means Urdu, but Latin script does NOT mean English here — Roman Urdu is
  // Latin-script Urdu. The old `detectedLanguage !== currentLanguage` branch
  // treated it as English and overrode the stored 'ur' on every Roman-Urdu
  // message, which is what produced 94% of prod `language_drift`
  // (expected en -> detected ur) after the en->ur default migration.
  const resolved = resolveResponseLanguage({
    user,
    stored: currentLanguage,
    detected: detectedLanguage,
  });
  // The first-reply evidence above outranks only a STORED/floor answer: a locked row or an
  // Urdu-script message never reaches it (the evidence rule refuses both), so the resolver's own
  // order — locked > Perso-Arabic > stored — is untouched.
  responseLanguage = (firstReply.language && (resolved.source === 'stored' || resolved.source === 'floor'))
    ? firstReply.language
    : resolved.language;
  logToFile('🈯 response language resolved', {
    using: responseLanguage,
    source: responseLanguage === resolved.language ? resolved.source : 'first_reply_evidence',
    autoAdapted: resolved.autoAdapted,
    storedPreference: currentLanguage,
    detectedLanguage,
    locked: user?.language_locked === true,
    reason: resolved.reason,
    userId: user?.id,
  });


  // Store user message in database with session
  if (user && sessionId) {
    try {
      await storeConversation(
        user.id,
        'user',
        messageBody,
        'text',
        sessionId,
        'text', // inputFormat
        responseLanguage, // Use the actual response language
        null, // outputFormat (not applicable for user messages)
        null  // outputLanguage (not applicable for user messages)
      );
      logToFile('✅ User message stored in database with session and language');
    } catch (error) {
      logToFile('⚠️ Failed to store user message', { error: error.message });
    }
  }

  // CHECK FOR ACTIVE COACHING SESSION (Reflective Question Response)
  if (user) {
    try {
      const { data: activeCoaching } = await supabase
        .from('coaching_sessions')
        .select('*')
        .eq('user_id', user.id)
        .eq('status', 'conducting_conversation')
        .order('created_at', { ascending: false })
        .limit(1)
        .single();

      // bd-lfzoz: a PORTAL session's reflective question was never shown on
      // WhatsApp — she answers it in the portal — so it must not capture her
      // chat (a stray message would be filed as her answer; a slash command
      // would abandon it). Rows with no source, i.e. every WhatsApp session,
      // pass exactly as before.
      const { isWhatsAppReflectiveSession } = require('../services/coaching/portal-coaching.service');
      if (isWhatsAppReflectiveSession(activeCoaching)) {
        // ONE call decides what this message is, and it deliberately has no
        // clock. The branch that used to live here asked whether `updated_at`
        // was more than an hour old and, if so, threw the teacher's answer away
        // and sent her a stuck-session notice offering a numbered
        // "try again / start fresh" choice instead.
        //
        // A BEFORE-UPDATE trigger bumps `updated_at` on every write to the row,
        // and the last write before her answer is the one that ASKED her the
        // question — so that condition read "she took more than an hour to
        // reflect", which is the behaviour a debrief is meant to produce. It
        // also wrote no state, so the next message hit the same branch again,
        // forever, and the numbered choice it offered was read by a handler
        // gated on a Redis key this branch never set, sitting after this
        // branch's own `return`.
        // Found live: a teacher answered 94 minutes late, then typed 1, 1, 1, 2
        // and got the same message five times; her answer was never recorded.
        // 507 answers from 343 teachers went the same way in six weeks.
        //
        // Genuinely abandoned sessions are owned elsewhere and always were: the
        // 2h reminder + 12h auto-complete in workers/stale-session.worker.js,
        // plus coaching-stale-recovery and photo-gate-sweep for the states
        // before this one.
        const plan = planReflectiveTextRouting(activeCoaching, trimmedMessage);

        if (plan.action === REFLECTIVE_ACTIONS.END_SESSION_AND_FALL_THROUGH) {
          // conducting_conversation was the only waiting state with no way
          // out. The bot's own escape-path map tells teachers to "type
          // /menu" to leave AWAITING_MENU_CHOICE / VIDEO_TOPIC / LESSON_PLAN /
          // CLASSROOM_AUDIO, but CONDUCTING_CONVERSATION was never added to it
          // and this block swallowed the very command that map recommends. One
          // teacher was held for 269 hours.
          //
          // Exempting the command is NOT enough on its own: the session would
          // stay open and recapture the next free-text message, so the teacher
          // escapes and is immediately caught again. The session has to end.
          //
          // Answers already given are preserved — they live in
          // conversation_state.questions and are written as each one arrives,
          // so ending the session discards nothing the teacher said.
          logToFile('🎓 Slash command during coaching — ending the session and continuing', {
            coachingSessionId: activeCoaching.id,
            command: trimmedMessage.split(/\s+/)[0],
          });
          await supabase
            .from('coaching_sessions')
            .update({ status: 'abandoned', updated_at: new Date().toISOString() })
            .eq('id', activeCoaching.id);
          // Deliberately no extra chat message: the command's own reply lands
          // immediately after this and a preamble in front of it is noise.
          // Fall through — do NOT return — so the command runs normally.
        } else if (plan.action === REFLECTIVE_ACTIONS.RECORD_ANSWER) {
          // Log how long she took. The swallowed answers were invisible
          // precisely because nothing measured this, so a six-week regression
          // across 343 teachers left no signal to alert on.
          const askedQuestion = (activeCoaching.conversation_state?.questions || [])
            .filter((q) => !q.answer && q.asked_at)
            .pop();
          const askedAtMs = Date.parse(askedQuestion?.asked_at || '');
          logToFile('🎓 Active coaching session detected - routing as reflective response', {
            coachingSessionId: activeCoaching.id,
            reason: plan.reason,
            questionNumber: askedQuestion?.question_number ?? null,
            minutesToAnswer: Number.isNaN(askedAtMs)
              ? null
              : Math.round((Date.now() - askedAtMs) / 60000),
          });

          // Stop typing indicator
          typingController.stop();

          // Route to coaching service
          await CoachingService.handleReflectiveResponse(
            activeCoaching.id,
            from,
            messageBody,
            'text',
            responseLanguage
          );

          return; // Exit early - coaching flow handled
        }
      }
    } catch (error) {
      // If no active coaching or error, continue with normal flow
      logToFile('No active coaching session or error checking', {
        error: error.code === 'PGRST116' ? 'No rows found' : error.message
      });
    }
  }

  // ============================================================
  // PAUSE-AND-RESUME: Stuck Session Detection (Non-Blocking)
  // ============================================================

  // Detect stuck sessions but DON'T block user - store reminder for later
  if (user) {
    try {
      const { data: stuckSession } = await supabase
        .from('coaching_sessions')
        .select('id, status, updated_at, conversation_state')
        .eq('user_id', user.id)
        .in('status', ['conducting_conversation', 'analyzing'])
        .order('updated_at', { ascending: false })
        .limit(1)
        .single();

      if (stuckSession) {
        const lastUpdate = new Date(stuckSession.updated_at);
        const minutesSinceUpdate = (new Date() - lastUpdate) / (1000 * 60);

        if (minutesSinceUpdate > 60) {
          // Store context in Redis for later reminder (don't block user NOW)
          const reminderKey = `user:${user.id}:stuck:reminder`;
          const reminderData = JSON.stringify({
            sessionId: stuckSession.id,
            status: stuckSession.status,
            state: stuckSession.conversation_state?.current_state,
            detectedAt: new Date().toISOString()
          });

          // was a raw `setex` at 604800s (7 days), reaching straight past
          // the 24h ceiling that setexWithCeiling exists to enforce. A reminder that
          // can outlive the session it describes by a week is a stale-prompt
          // generator; the reminder itself is only shown if under 24h old anyway
          // (showStuckSessionReminder), so the extra six days were dead weight.
          await redisService.setexWithCeiling(reminderKey, 86400, reminderData);

          logToFile('📌 Stuck session detected but user not blocked', {
            sessionId: stuckSession.id,
            status: stuckSession.status,
            minutesSinceUpdate: minutesSinceUpdate.toFixed(1)
          });

          // DON'T RETURN - let user continue with current request
        }
      }
    } catch (error) {
      if (error.code !== 'PGRST116') { // Ignore "no rows found"
        logToFile('Error checking for stuck sessions', { error: error.message });
      }
    }
  }

  // Check if user is responding to a stuck session recovery prompt
  if (user) {
    try {
      const expectingRecoveryKey = `user:${user.id}:expecting:recovery`;
      const stuckSessionId = await redis.get(expectingRecoveryKey);

      if (stuckSessionId) {
        // User is responding to recovery prompt
        logToFile('🔍 User responding to stuck session recovery', {
          sessionId: stuckSessionId,
          response: messageBody
        });

        // Fetch the stuck session
        const { data: stuckSession } = await supabase
          .from('coaching_sessions')
          .select('*')
          .eq('id', stuckSessionId)
          .single();

        if (stuckSession) {
          const choice = messageBody.trim();

          if (choice === '1') {
            // Retry analysis
            typingController.stop();
            await redis.del(expectingRecoveryKey);

            logToFile('♻️ User chose to retry stuck session', { sessionId: stuckSessionId });
            await WhatsAppService.sendMessage(from, "⏳ Retrying your lesson analysis...");

            try {
              await CoachingService.retryAnalysis(stuckSessionId, from);
            } catch (error) {
              logToFile('❌ Failed to retry analysis', { error: error.message });
              await WhatsAppService.sendMessage(
                from,
                "❌ Sorry, I couldn't retry the analysis. Please try starting a new session."
              );
            }
            return;
          } else if (choice === '2') {
            // Start fresh
            typingController.stop();
            await redis.del(expectingRecoveryKey);

            logToFile('🆕 User chose to start fresh', { oldSessionId: stuckSessionId });

            await supabase
              .from('coaching_sessions')
              .update({ status: 'failed', updated_at: new Date().toISOString() })
              .eq('id', stuckSessionId);

            const freshMessages = {
              en: "✅ Okay! Starting fresh.\n\nTo begin a new coaching session, please send me:\n1️⃣ Your classroom audio or video\n2️⃣ Your lesson plan (PDF or text)",
              ur: "✅ ٹھیک ہے! نیا آغاز کرتے ہیں۔\n\nنیا کوچنگ سیشن شروع کرنے کے لیے، براہ کرم بھیجیں:\n1️⃣ اپنی کلاس روم آڈیو یا ویڈیو\n2️⃣ اپنا لیسن پلان (PDF یا ٹیکسٹ)",
              ar: "✅ حسناً! نبدأ من جديد.\n\nلبدء جلسة تدريب جديدة، يرجى إرسال:\n1️⃣ صوت أو فيديو الفصل الدراسي\n2️⃣ خطة الدرس (PDF أو نص)",
              es: "✅ ¡De acuerdo! Empecemos de nuevo.\n\nPara comenzar una nueva sesión de coaching, envíame:\n1️⃣ Tu audio o video del aula\n2️⃣ Tu plan de lección (PDF o texto)"
            };

            await WhatsAppService.sendMessage(from, freshMessages[responseLanguage] || freshMessages.en);
            return;
          } else if (choice === '3') {
            // Ignore/archive
            typingController.stop();
            await redis.del(expectingRecoveryKey);

            logToFile('📦 User chose to ignore/archive stuck session', { sessionId: stuckSessionId });

            await supabase
              .from('coaching_sessions')
              .update({ status: 'failed', updated_at: new Date().toISOString() })
              .eq('id', stuckSessionId);

            const ignoreMessages = {
              en: "✅ Got it! I've archived that session. What would you like to do now?",
              ur: "✅ سمجھ گئی! میں نے اس سیشن کو آرکائیو کر دیا۔ اب آپ کیا کرنا چاہتے ہیں؟",
              ar: "✅ فهمت! لقد أرشفت تلك الجلسة. ماذا تريد أن تفعل الآن؟",
              es: "✅ ¡Entendido! He archivado esa sesión. ¿Qué te gustaría hacer ahora?"
            };

            await WhatsAppService.sendMessage(from, ignoreMessages[responseLanguage] || ignoreMessages.en);
            return;
          } else {
            // Invalid choice - ask again
            typingController.stop();
            const clarificationMessages = {
              en: "I didn't quite understand. Please reply with *1*, *2*, or *3*:",
              ur: "میں سمجھ نہیں پائی۔ براہ کرم *1*، *2*، یا *3* سے جواب دیں:",
              ar: "لم أفهم تماماً. يرجى الرد بـ *1* أو *2* أو *3*:",
              es: "No entendí bien. Por favor responde con *1*, *2* o *3*:"
            };

            await WhatsAppService.sendMessage(from, clarificationMessages[responseLanguage] || clarificationMessages.en);
            return;
          }
        }
      }
    } catch (error) {
      logToFile('Error checking recovery prompt response', { error: error.message });
    }
  }

  // ============================================================
  // GREETING-ONLY FIRST CONTACT — one message, not two
  // ============================================================
  // Sandbox, 2026-10-19: a brand-new person who said "hi" got the general AI reply ("Aoa, I can
  // make your lesson plan…") and then the registration invite ("Welcome to NIETE") — two
  // greetings. When the whole message is a greeting and she still needs the form and has never
  // been offered it, the invite IS the reply: it welcomes her, says what the bot does, and asks
  // her to set up (the "welcome" copy). Here, after every state intercept above (a teacher in the
  // middle of something is answered by that), before the command doors and the AI.
  //
  // The once-only claim is the same atomic one as the after-reply offer. A parallel turn that
  // claimed it first, or a fresh read that finds her complete, means she is answered as usual.
  // A refused send already got her the retry line, so nothing more is said.
  if (user?.id && !userLookupFailed && !turn.invited && !user.registration_started_at
    && needsRegistrationForm(user) && isGreetingOnly(messageBody)) {
    turn.invited = true; // whatever happens below, the after-reply offer must not send a second invite
    const outcome = await RegistrationInvite.offerRegistrationOnceDetailed({
      user, phone: from, language: responseLanguage, reason: 'first_greeting',
    });
    // A teacher's keyed reference on the log line, never her raw id (tests/setup/log-raw-ids).
    let tkRef = null;
    try { tkRef = require('../services/quiz/web-quiz-kid').tk(user.id); } catch (_) { /* no key → no reference */ }
    logToFile('👋 greeting-only first contact', { tk: tkRef, outcome });
    if (outcome === 'sent' || outcome === 'failed') {
      typingController.stop();
      return;
    }
  }

  // ============================================================
  // MENU SYSTEM INTEGRATION
  // ============================================================

  // The /menu door. bd-xw56ed: also what a message gets when it asks for a feature and the
  // classifier cannot tell which one — one door, so both open exactly the same menu.
  const openMenu = async (reason) => {
    // bd-fmf24g.35 — a pilot teacher on the teacher app gets the app Home as a one-tap link instead of the menu.
    if (user?.id && await redirectToApp('menu', reason)) return;

    if (user && sessionId) {
      // no second store. The generic path above already stored this
      // message; storing it again put every `/menu` into history twice. In
      // production 2,302 of 3,253 consecutive `/menu` pairs landed under 2s apart
      // (~460ms), which also duplicated the turn in the AI's context window.
      await MenuService.sendMenu(from, user.id, sessionId, responseLanguage, user);
    } else {
      const fallbackMsg = "Please complete registration first. Type /register to get started.";
      await WhatsAppService.sendMessage(from, fallbackMsg);
    }
  };

  // Check for /menu command
  if (messageBody === '/menu' || messageBody.toLowerCase() === '/menu') {
    logToFile('📋 Menu command detected');
    typingController.stop();
    await openMenu('menu_command');
    return; // Exit early
  }

  // ============================================================
  // REGISTRATION: /register, and every other way of asking
  // ============================================================
  // /register ALWAYS opens the registration Flow — regardless of feature count,
  // registration_pending_name or any onboarding gate, and regardless of
  // registration_completed: a registered teacher re-opening it is how she CORRECTS her details
  // (the invite sends her the "update your details" copy).
  //
  // And not only the exact text. In production (16 Sep – 16 Oct 2026) 25 teachers sent a bare
  // "Register", 3 "Register me", and 16 a slash form one character off ("/registered",
  // "/ register", "Type/register"); none got a form. utils/registration-intent.js says which
  // messages are a request — a whitelist, so "attendance register" and "registration number"
  // are not. The old substring keyword branch further down, with its "I'll ask for your name
  // after you try one of my features!", is gone: the form is the only way to register.
  if (isRegistrationIntent(messageBody)) {
    const exact = messageBody.trim().toLowerCase() === '/register';
    logToFile('📝 Registration requested', { userId: user?.id, phoneNumber: from, exact });
    await inviteToRegister(exact ? 'register_command' : 'register_intent');
    return;
  }

  // Check for /language command (December 2025 - Language Expansion)
  if (messageBody === '/language' || messageBody.toLowerCase() === '/language') {
    logToFile('🌐 Language command detected');
    typingController.stop();

    // Check if user is in an active coaching session
    if (sessionId && user?.id) {
      const sessionType = await redisService.get(`session:${sessionId}:type`);
      if (sessionType === 'coaching' || sessionType === 'coaching_active') {
        // Block language change during coaching session
        const blockMessage = responseLanguage === 'ur'
          ? '⚠️ آپ ابھی کوچنگ سیشن میں ہیں۔ سیشن ختم ہونے کے بعد زبان تبدیل کر سکتے ہیں۔'
          : 'You can change language after the coaching session completes.';
        await WhatsAppService.sendMessage(from, blockMessage);
        return;
      }
    }

    // Send language selection interactive list
    await WhatsAppService.sendLanguageSelectionList(from, responseLanguage);
    return; // Exit early
  }

  // ============================================================
  // /settings COMMAND: Open the settings flow (language + observation framework)
  // ============================================================
  if (messageBody === '/settings' || messageBody.toLowerCase() === '/settings') {
    logToFile('⚙️ Settings command detected', { userId: user?.id, phoneNumber: from });
    typingController.stop();

    // Block settings change during an active coaching session
    if (sessionId && user?.id) {
      const sessionType = await redisService.get(`session:${sessionId}:type`);
      if (sessionType === 'coaching' || sessionType === 'coaching_active') {
        const blockMessage = ({
          ur: '⚠️ آپ ابھی کوچنگ سیشن میں ہیں۔ سیشن ختم ہونے کے بعد سیٹنگز تبدیل کر سکتے ہیں۔',
          sw: '⚠️ Uko katika kipindi cha kufundisha sasa. Unaweza kubadilisha mipangilio baada ya kipindi kukamilika.',
        })[responseLanguage] || 'You can change settings after the coaching session completes.';
        await WhatsAppService.sendMessage(from, blockMessage);
        return;
      }
    }

    const SETTINGS_FLOW_ID = process.env.SETTINGS_FLOW_ID || '';
    if (!SETTINGS_FLOW_ID) {
      await WhatsAppService.sendMessage(from, ({
        ur: 'سیٹنگز ابھی دستیاب نہیں ہیں۔ بعد میں دوبارہ کوشش کریں۔',
        sw: 'Mipangilio bado haijapatikana. Tafadhali jaribu tena baadaye.',
      })[responseLanguage] || 'Settings are not available yet. Please try again later.');
      return;
    }

    const flowToken = `${user?.id}:settings:${Date.now()}`;
    await WhatsAppService.sendFlow(from, {
      flowId: SETTINGS_FLOW_ID,
      header: 'NIETE Settings',
      body: ({
        ur: 'اپنی زبان اور آبزرویشن ٹول کی ترجیحات اپ ڈیٹ کریں۔',
        sw: 'Sasisha mapendeleo yako ya lugha na zana ya uchunguzi.',
      })[responseLanguage] || 'Update your language and observation tool preferences.',
      buttonText: ({
        ur: 'سیٹنگز کھولیں',
        sw: 'Fungua Mipangilio',
      })[responseLanguage] || 'Open Settings',
      flowToken
    });
    return;
  }

  // ============================================================
  // /classes COMMAND: view the classes you teach, and add a new one
  // ============================================================
  // The rule and its near misses live in class-command.js, with tests. Reported
  // from staging: `/classes` opened it and `/class` did not, which is the kind of
  // gap an inline regex accretes one alternative at a time.
  if (isClassesCommand(trimmedMessage)) {
    logToFile('🏫 /classes command detected', { userId: user?.id, phoneNumber: from });
    if (await redirectToApp('classes', 'command')) return;

    if (!user) {
      await WhatsAppService.sendMessage(from,
        noAccountCopy('Sorry, I could not find your account. Please send me a message first.'));
      typingController.stop();
      return;
    }

    // A class needs a school: an adult with no school picks it on the form first — registered or
    // not. (classes/class-entry.service.js would otherwise answer "ask your coach".)
    if (needsSchoolForFeature(user)) {
      await inviteToRegister('school_feature');
      return;
    }

    // One door, in classes/class-entry.service — including the rule that made it
    // worth extracting: a class needs a school, roughly one teacher in eight has
    // none on file, and opening a Flow that cannot succeed is the dead-end this
    // deployment has already paid for once.
    const { openClassManagerFlow } = require('../services/classes/class-entry.service');
    await openClassManagerFlow({ from, user, language: responseLanguage, reason: 'command' });
    typingController.stop();
    return;
  }

  // ============================================================
  // /status COMMAND: cross-feature snapshot of what's running + cancel
  // ============================================================
  if (/^\/status\b/i.test(trimmedMessage)) {
    logToFile('📋 /status command detected', { userId: user?.id, phoneNumber: from });
    if (!user) {
      await WhatsAppService.sendMessage(from,
        noAccountCopy('Sorry, I could not find your account. Please send me a message first.'));
      typingController.stop();
      return;
    }
    try {
      typingController.stop();
      const STATUS_FLOW_ID = process.env.STATUS_FLOW_ID || '';
      const { decideStatusReply } = require('../services/status/status-command');

      // ASK FIRST, SEND SECOND. The CTA used to go out the moment the
      // Flow id was present, so an empty store bought the teacher a tap, a Flow
      // that flashed open and shut on its terminal INIT screen, and no message
      // at all. `null` on failure, never [] — see status-command.js: a failed
      // probe must open the Flow, not claim nothing is running.
      const TeacherStateService = require('../services/teacher-state.service');
      let items = null;
      try {
        items = await TeacherStateService.listActiveResources(user.id);
      } catch (probeError) {
        logToFile('⚠️ /status: could not read what is running; opening the Flow instead', {
          userId: user.id, error: probeError.message,
        });
      }

      const decision = decideStatusReply({ statusFlowId: STATUS_FLOW_ID, items });

      if (decision.mode === 'flow') {
        await WhatsAppService.sendFlow(from, {
          flowId: STATUS_FLOW_ID,
          flowToken: user.id,
          header: "What's running",
          body: "See everything you have in flight — and stop any of it.",
          footer: 'Powered by NIETE',
          buttonText: 'Open status'
        });
        logToFile('✅ Status flow sent', {
          userId: user.id,
          // null when the probe failed — that is the whole reason this branch is
          // reachable with no list, so it must not be dereferenced.
          taskCount: Array.isArray(items) ? items.length : null,
        });
      } else if (decision.kind === 'empty') {
        await WhatsAppService.sendMessage(from, resolveUx('statusNothingRunning', { user }));
        logToFile('📋 /status answered in chat — nothing running', { userId: user.id });
      } else if (decision.kind === 'unknown') {
        await WhatsAppService.sendMessage(from, resolveUx('statusCheckFailed', { user }));
      } else {
        // The plain-text list. TWO ways to land here, and the second is now the
        // common one: no Flow published, OR a Flow IS published but nothing
        // running can be stopped — decideStatusReply routes an all-`summaryOnly`
        // list here rather than open a Flow whose only button is "Done — close".
        await WhatsAppService.sendMessage(from,
          `Running for you:\n${items.map(it => `• ${it.title}`).join('\n')}`);
        logToFile('📋 /status answered in chat — listed what is running', {
          userId: user.id,
          taskCount: items.length,
          // Distinguishes the two ways in: no Flow at all, versus a Flow
          // deliberately not opened because nothing listed can be stopped.
          flowPublished: Boolean(STATUS_FLOW_ID),
        });
      }
    } catch (error) {
      logToFile('❌ Error starting /status', { userId: user?.id, error: error.message }, 'error');
    }
    return;
  }

  // ============================================================
  // HOMEWORK hot trigger — "homework" / "home work" / "hw" / "/homework".
  // Anchored so it never collides with the LP trigger. Presence-gated on
  // HOMEWORK_FLOW_ID; offers the homework request flow.
  // ============================================================
  {
    const HOMEWORK_FLOW_ID = process.env.HOMEWORK_FLOW_ID || '';
    const hwDecision = evaluateHomeworkTrigger({ messageBody, user, homeworkFlowId: HOMEWORK_FLOW_ID });
    if (hwDecision.match) {
      if (await redirectToApp('homework', 'keyword')) return;
      typingController.stop();
      if (hwDecision.action === 'send_flow' && user) {
        const flowToken = `${user.id}:homework:${Date.now()}`;
        await WhatsAppService.sendFlow(from, {
          flowId: HOMEWORK_FLOW_ID,
          header: 'Homework',
          body: ({
            ur: 'اپنی جماعت، مضمون اور وہ ابواب منتخب کریں جو آپ پڑھا چکے ہیں۔',
          })[responseLanguage] || 'Pick your class, subject and the chapters you have already taught.',
          buttonText: ({
            ur: 'ہوم ورک حاصل کریں',
          })[responseLanguage] || 'Get Homework',
          flowToken,
        });
        logToFile('📚 Homework flow offered (hot trigger)', { userId: user.id });
        return;
      }
      // Guard: unregistered user or flow id not configured.
      await WhatsAppService.sendMessage(from, ({
        ur: 'ہوم ورک فی الحال دستیاب نہیں ہے۔ براہ کرم بعد میں دوبارہ کوشش کریں۔',
      })[responseLanguage] || 'Homework is not available right now. Please try again later.');
      return;
    }
  }

  // ============================================================
  // COACHING hot trigger — "coaching" / "/coaching" (any case, stray
  // whitespace tolerated).
  //
  // There was no interceptor here at all —
  // only the tapped ice-breaker chip and the numeric menu choice reached
  // _handleClassroomCoachingChoice. A typed /coaching fell through every
  // check above to general chat, which always includes the teacher's own
  // conversation history (getResponseWithFormat pulls it unconditionally).
  // Her FIRST /coaching in a clean chat got a plausible-looking reply; every
  // /coaching AFTER that had her own earlier classroom-audio transcript still
  // in context, so the model answered as if continuing that recording —
  // feedback, no ask for a new one — until she typed "I didn't send a
  // recording". Routing the command here, before intent detection can ever
  // see that history, closes the gap regardless of what came before it in
  // the chat. Same door as the ice-breaker chip and the /menu row — no
  // second coaching entry point, no new session state.
  // ============================================================
  {
    const coachDecision = evaluateCoachingTrigger({ messageBody });
    if (coachDecision.match) {
      if (await redirectToApp('ai_coaching', 'keyword')) return;
      typingController.stop();
      if (user) {
        await FeatureIntroService.sendFirstUseIntroIfNeeded(user.id, from, 'ai_coaching', responseLanguage);
        await MenuService._handleClassroomCoachingChoice(user.id, sessionId, from, responseLanguage);
        logToFile('🎓 Coaching hot trigger matched', { userId: user.id });
        return;
      }
      await WhatsAppService.sendMessage(from, ({
        ur: 'براہ کرم پہلے رجسٹریشن مکمل کریں۔ \u2066/register\u2069 ٹائپ کریں۔',
      })[responseLanguage] || 'Please complete registration first. Type /register to get started.');
      return;
    }
  }

  // ============================================================
  // ATTENDANCE — a TYPED answer to the tap-or-voice question.
  //
  // Checked before the keyword block and before anything else can claim the message.
  // WhatsApp delivers an answer through four webhook shapes and free text is one of
  // them; people type "voice" instead of tapping. Without this the answer falls
  // through to general chat and the principal gets an LLM reply to a question they
  // did not ask, with the roll call quietly lost.
  //
  // NARROW on purpose: it fires only while the question is open AND the message reads
  // as an answer to it. A principal who says "attendance", thinks again and asks for a
  // lesson plan gets a lesson plan — the question is closed and the message falls
  // through untouched.
  // ============================================================
  if (user?.id && await AttendanceRouter.methodQuestionOpen(user.id)) {
    const typed = AttendanceRouter.readTypedMethod(messageBody);
    await AttendanceRouter.closeMethodQuestion(user.id);

    if (typed) {
      typingController.stop();
      const decision = await AttendanceRouter.resolveMethodChoice(user.id, typed);
      logToFile('📋 Attendance method answered by typing', {
        userId: user.id, typed, action: decision.action,
      });

      // The SAME switch the keyword path uses (attendance-entry.respondToDecision).
      // These two used to be separate copies and had already drifted: this one
      // handled five of the planner's ten actions and sent a different body for
      // OPEN_REGISTER, so a typed answer that produced EMPTY_CLASS or
      // SEND_CLASS_MANAGER got "something went wrong" while the tapped answer
      // opened the right Flow.
      const { respondToDecision } = require('../services/attendance-entry.service');
      await respondToDecision(decision, { user, from, language: responseLanguage });
      return;
    }
    // Not an answer. The question is now closed; carry on to whatever they DID ask.
  }

  // ============================================================
  // ATTENDANCE — one keyword, routed by role.
  //
  // A principal marks TEACHERS, always: their /attendance is staff attendance and
  // they are asked how (tap or voice), never whose. A teacher marks
  // students and the Flow picks the class. Everything either of them sees is a Flow
  // screen or a reply button; there is no typed-number step anywhere in this path.
  // ============================================================
  if (user?.id && AttendanceRouter.detect(messageBody).detected) {
    if (await redirectToApp('attendance', 'keyword')) return;
    // Attendance is a school's: an adult with no school picks it on the form first.
    if (needsSchoolForFeature(user)) {
      await inviteToRegister('school_feature');
      return;
    }
    typingController.stop();
    // One door, in attendance-entry.service: it plans through the router and
    // then runs the ONE decision switch, the same one the typed-answer path
    // above now uses. Any other surface — a menu row, for instance — reaches
    // attendance by calling this rather than rebuilding ten Flow sends.
    const { openAttendance } = require('../services/attendance-entry.service');
    await openAttendance({ user, from, language: responseLanguage, reason: 'keyword' });
    return;
  }


  // ============================================================
  // CAPABILITY INQUIRY DETECTION
  // ⚠️ ADDING A NEW FEATURE? Update shared/config/capabilities.config.js
  // ============================================================
  try {
    const capabilityCheck = await HelperAgentService.detectCapabilityInquiry(
      messageBody,
      responseLanguage
    );

    if (capabilityCheck.detected) {
      typingController.stop();

      // Send capability guidance
      logToFile('💬 Capability inquiry detected, sending guidance', {
        userMessage: messageBody,
        language: responseLanguage
      });

      // store only the REPLY here. The inbound message was already stored
      // by the generic path above; storing it again is what put messages into
      // history (and the AI's context) twice.
      if (user && sessionId) {
        await WhatsAppService.sendMessage(from, capabilityCheck.guidanceMessage);
        await storeConversation(user.id, 'assistant', capabilityCheck.guidanceMessage, 'text', sessionId);
      } else {
        await WhatsAppService.sendMessage(from, capabilityCheck.guidanceMessage);
      }
      return; // Exit early
    }
  } catch (error) {
    logToFile('⚠️ Error in capability detection', {
      error: error.message,
      userMessage: messageBody
    });
    // Continue to normal flow if capability detection fails
  }

  // where is this teacher in a flow? ONE reader, shared with the voice
  // handler and the interactive-list router, so the three can no longer disagree.
  //
  // What this replaces: a read of `conversations.current_state` — the newest row of
  // the append-only MESSAGE LOG for this session. That read could never work, because
  // the incoming message is inserted into `conversations` further up this same
  // function, so "newest row" was always that message, whose current_state is null.
  // Production over 30 days: this read ran 10,127 times and every branch below it
  // fired exactly 0 times. It was dead code from the day it was written.
  //
  // It was also scoped by session_id, and chat_sessions rotate after 30 minutes
  // idle — so even with the ordering fixed it would have lost any teacher who
  // stepped away. The store is keyed on the teacher alone.
  let activeState = null;
  if (user) {
    activeState = await ConversationState.getState(user.id);
    logToFile('Conversation state retrieved', {
      flow: activeState?.flow || null,
      step: activeState?.step || null,
    });
  }
  const conversationState = activeState?.step || null;

  // The menu wait. A digit 1-4 still picks from the NUMBERED text menu, which is
  // sent when the list menu cannot be.
  //
  // Anything else used to be answered "📋 Please choose an option (1-4) from the
  // menu above" and dropped — but the menu a teacher sees is a WhatsApp LIST of
  // named rows, with no 1-4 in it, and the wait lasts an hour. Production, one
  // week: 712 such replies; 562 were followed by the teacher writing again within
  // five minutes, and 478 of the 712 were real requests ("Lesson for class 10th
  // urdu"). Free text now ENDS the menu wait (flow-scoped, so nothing else is
  // touched) and goes on to be answered like any other message.
  if (conversationState === 'AWAITING_MENU_CHOICE' && user && sessionId) {
    const choice = messageBody.trim();
    if (['1', '2', '3', '4'].includes(choice)) {
      logToFile('📋 Menu choice detected', { choice });
      typingController.stop();

      await MenuService.handleMenuChoice(
        choice,
        user.id,
        sessionId,
        from,
        'text', // messageFormat
        responseLanguage
      );
      return; // Exit early
    }
    logToFile('📋 Free text during the menu wait — ending the wait and answering it', { length: choice.length });
    try {
      await ConversationState.clearState(user.id, { flow: 'menu' });
    } catch (err) {
      logToFile('⚠️ could not end the menu wait (non-fatal)', { error: err.message }, 'warn');
    }
  }

  // Handle AWAITING_CLASSROOM_AUDIO state (user sent text instead of audio)
  if (conversationState === 'AWAITING_CLASSROOM_AUDIO' && user && sessionId) {
    // Check for /menu escape command
    if (messageBody.toLowerCase() === '/menu') {
      logToFile('📋 User requesting menu from classroom audio state');
      typingController.stop();
      await MenuService.sendMenu(from, user.id, sessionId, responseLanguage, user);
      return;
    }

    // User sent text when we're expecting audio - provide helpful guidance
    logToFile('⚠️  User sent text while awaiting classroom audio');
    typingController.stop();

    const escapeMessage = HelperAgentService.getEscapePathMessage('AWAITING_CLASSROOM_AUDIO', responseLanguage);
    await WhatsAppService.sendMessage(from, escapeMessage);
    return; // Don't process text as general conversation
  }

  // Handle video topic request (Issue #28: Route to AI Video Generation)
  // Support both old state name (AWAITING_MEDIA_LIBRARY_QUERY) and new (AWAITING_VIDEO_TOPIC) for transition
  if ((conversationState === 'AWAITING_VIDEO_TOPIC' || conversationState === 'AWAITING_MEDIA_LIBRARY_QUERY') && user && sessionId) {
    // Check for /menu escape command
    if (messageBody.toLowerCase() === '/menu') {
      logToFile('📋 User requesting menu from video topic state');
      typingController.stop();
      await MenuService.sendMenu(from, user.id, sessionId, responseLanguage, user);
      return;
    }

    logToFile('🎬 Video topic received - routing to AI video generation');
    typingController.stop();

    // Route to AI video generation with user's topic
    await VideoOrchestrator.initiateVideoRequest(user, from, sessionId, responseLanguage, messageBody.trim());

    // clear the state we actually read.
    // This used to write `chat_sessions.conversation_state`, while the read above
    // came from `conversations.current_state` — a different table entirely. The
    // clear was therefore a no-op, and state was never really cleared: it only
    // stopped being visible once the next row landed in the message log.
    // Flow-scoped, so finishing video cannot wipe a coaching session.
    await ConversationState.clearState(user.id, { flow: 'video' });

    return; // Exit early
  }

  // ============================================================
  // INTEGRATION POINT 3: KEYWORD DETECTION FOR FEATURE VIDEOS
  // Check if message contains feature keywords and offer intro video
  // This happens BEFORE intent detection to catch general questions
  // ============================================================
  if (user) {
    try {
      const FeatureKeywordDetectorService = require('../services/feature-keyword-detector.service');
      const keywordHandled = await FeatureKeywordDetectorService.detectAndOfferVideo(
        messageBody,
        user.id,
        from,
        responseLanguage
      );

      if (keywordHandled) {
        logToFile('🎯 Keyword detection handled - stopping normal flow', { userId: user.id });
        return; // Stop processing - consent buttons were sent
      }
    } catch (error) {
      logToFile('⚠️ Error in keyword detection (non-blocking)', { error: error.message });
      // Continue with normal flow on error
    }
  }

  // ============================================================
  // VIDEO GENERATION NATURAL LANGUAGE DETECTION (All 9 Languages)
  // Detects "make me a video", "create video", etc. in supported languages
  // MUST come BEFORE intent detection to differentiate from video search
  // ============================================================
  if (user) {
    const videoGenerationKeywords = [
      // English
      'make me a video', 'create a video', 'generate video', 'generate a video',
      'make video about', 'make a video about', 'create video about',
      // Urdu
      'ویڈیو بناؤ', 'ویڈیو بنا دو', 'mujhe video', 'ویڈیو چاہیے', 'video bana do',
      'video banao', 'mujhe video bana do', 'meri video bana do',
      // Arabic
      'أنشئ فيديو', 'اصنع فيديو', 'اعمل فيديو', 'فيديو عن',
      // Spanish
      'hacer un video', 'crear video', 'generar video', 'hazme un video',
      'crea un video', 'haz un video sobre',
      // Punjabi
      'ویڈیو بنا', 'ویڈیو بناؤ جی', 'video bana ji',
      // Sindhi
      'وڊيو ٺاھيو', 'وڊيو بڻايو',
      // Pashto
      'ویډیو جوړه کړه', 'ویډیو جوړ کړه',
      // Balochi
      'ویڈیو بناء',
      // Tamil
      'வீடியோ உருவாக்கு', 'வீடியோ செய்'
    ];

    const messageBodyLower = messageBody.toLowerCase();
    const videoGenerationRequested = videoGenerationKeywords.some(kw =>
      messageBodyLower.includes(kw.toLowerCase())
    );

    if (videoGenerationRequested) {
      logToFile('🎬 Video GENERATION request detected via natural language', {
        userId: user.id,
        message: messageBody.substring(0, 100)
      });

      typingController.stop();

      // Extract topic from message using GPT
      const topic = await VideoOrchestrator.extractTopicFromMessage(messageBody, responseLanguage);

      await VideoOrchestrator.initiateVideoRequest(user, from, sessionId, responseLanguage, topic);
      return; // Stop further processing
    }
  }

  // ============================================================
  // Issue #57 FIX: CHECK LESSON PLAN STATE FROM MENU
  // If user clicked "Lesson Planning" from menu, their next message
  // is the topic - route directly to lesson plan, skip intent detection
  // ============================================================
  if (user) {
    const MenuService = require('../services/menu.service');
    const lessonPlanState = await MenuService.checkAwaitingLessonPlanTopic(user.id);

    if (lessonPlanState) {
      logToFile('📚 User provided lesson plan topic from menu', {
        userId: user.id,
        topic: messageBody,
        sessionId: lessonPlanState.sessionId
      });

      typingController.stop();

      // Clear the state
      await MenuService.clearAwaitingLessonPlanTopic(user.id);

      turn.planTurn = true;
      // Curriculum pre-gen intercept (no-op unless the region enables it)
      if (await tryCurriculumLessonPlanServe(from, messageBody, user, lessonPlanState.language)) {
        return; // curriculum pre-generated LP served instantly
      }

      // Route directly to lesson plan handler (skip intent detection)
      await handleLessonPlanRequest(from, messageBody, user, lessonPlanState.sessionId, lessonPlanState.language, typingController);
      return; // Stop further processing
    }
  }

  // ============================================================
  // JUGNU: a LEADER's "jugnu" / "reading game" (the whole message, en + ur) is the children's reading game, the coach
  // app's Learning Assessment: a leader it opens for gets its link; a Gilgit-Baltistan leader it is not on for, one line
  // saying so. Never the chat for those (it wrote a lesson plan about fireflies). Everyone else, an ICT leader it is not
  // on for included, goes on exactly as before. HERE, after every open conversation above (a quiz or video waiting for
  // its topic, comprehension, a coaching reflection, a lesson-plan topic) has declined the message, so a waiting flow
  // still takes the word as its answer. A teacher's Jugnu is NIETE's own children's games: today's path.
  // ============================================================
  {
    const JugnuCommand = require('./jugnu-command');
    if (JugnuCommand.isJugnuWord(messageBody)
      && await JugnuCommand.handleJugnuCommand({ user, from, text: messageBody, language: responseLanguage, typingController })) return;
  }

  // ============================================================
  // CURRICULUM LP EARLY INTERCEPT
  // If the message parses as a curriculum-LP request (grade + subject + topic
  // that resolves to an AST row) we serve it BEFORE the intent classifier.
  // Rationale: the classifier is a semantic-meaning LLM that sometimes tags
  // "grade 1 math number buddies" (a bare topic string with no verb) as
  // `general` — bypassing the LP handler and letting the generic AI helper
  // hallucinate an inline plaintext LP. High-confidence keyword-based
  // intercept + AST match is much more reliable than the LLM's judgment on
  // short topic strings. False-positive risk is bounded — tryCurriculumLessonPlanServe
  // returns false unless grade AND subject AND findByTopic all resolve.
  // Language: passed as null so the intercept picks up the message's actual
  // language (via detectRequestedLanguage), not user.preferred_language.
  // ============================================================
  if (user) {
    try {
      typingController.stop();
      if (await tryCurriculumLessonPlanServe(from, messageBody, user, null)) {
        return; // AST-based LP served (or queued); handled.
      }
    } catch (interceptErr) {
      logToFile('Curriculum LP early intercept threw (non-fatal)', { error: interceptErr.message });
    }
  }

  // ============================================================
  // 6-12 LESSON FOLLOW-UP (bd-33oc2)
  //
  // She received a 6-12 lesson and is replying to it. Until this existed, that reply fell
  // through every branch above and was answered by the general path — by a model that had never
  // seen her lesson, because this lane wrote nothing the LP context could read. It read like an
  // answer, which is why it was never reported.
  //
  // The router only claims a message when she has a 6-12 lesson on the shelf AND the reply is an
  // edit request or an out-of-scope ask. A QUESTION about the lesson deliberately falls through
  // to the conversation path below — which is grounded now that the delivery is recorded.
  //
  // Placed immediately before intent detection, which is exactly where the message used to land.
  // Wrapped like the curriculum intercept above it: a fault here must cost her nothing.
  // ============================================================
  if (user) {
    try {
      typingController.stop();
      if (await Lp612EditRouter.maybeHandleLp612Reply({
        from, messageBody, user, language: responseLanguage,
      })) {
        return;
      }
    } catch (lp612Err) {
      logToFile('LP 6-12 follow-up router threw (non-fatal)', { error: lp612Err.message });
    }
  }

  // Detect intent: a new lesson plan, one of her live menu rows, unsure, or general (bd-xw56ed)
  // bd-wpupy: the classifier used to judge the message in a vacuum, so a deictic
  // "give me this in text form" 35s after a delivery was genuinely ambiguous to
  // it and never got lp_ref. Tell it what just landed and it resolves correctly.
  let intentHint = '';
  let lpCtx;
  try {
    if (user?.id && process.env.LP_CONTEXT_V2_ENABLED === 'true') {
      const { buildLpContext, deliveryHint } = require('../services/lp-context.service');
      lpCtx = await buildLpContext(user.id);
      intentHint = deliveryHint((lpCtx && lpCtx.entries) || []);
    }
  } catch (_) { /* the hint is an optimisation; classification must never break on it */ }
  // Meta bill cut FX4: the intent door below decides whether this turn is redirected (silent in the
  // quiet hour) or answered; a held quiet-hour "typing…" waits for it, however long the classifier takes.
  InboundTyping.doorDeciding('intent');
  // bd-xw56ed — the choices are the rows /menu would draw for her, so the classifier can open a
  // feature exactly when her menu offers it.
  const menuChoices = user ? await liveMenuChoices(user) : [];
  const intent = await OpenAIService.detectIntent(messageBody, intentHint, menuChoices);
  logToFile('Intent detected', { intent: intent.type, ...(intent.rowId ? { rowId: intent.rowId } : {}) });

  // Update session type based on intent — only ever with the value it has always held.
  if (sessionId && intent.type === 'lesson_plan') {
    try {
      await updateSessionType(sessionId, intent.type);
      logToFile('✅ Session type updated', { sessionType: intent.type });
    } catch (error) {
      logToFile('⚠️ Failed to update session type', { error: error.message });
    }
  }

  // bd-xw56ed — one of her menu rows: the door a tap on that row opens. That is the feature's
  // in-app button when she is on the app, and the feature on WhatsApp otherwise.
  if (intent.type === 'feature' && user?.id) {
    typingController.stop();
    logToFile('menu_match.row', { event: 'menu_match.row', tk: teacherRef(user.id), rowId: intent.rowId, door: 'intent' });
    await MenuService.handleMenuButtonResponse(user, from, intent.rowId, responseLanguage, { door: 'intent' });
    return;
  }

  // bd-xw56ed — she asked for the menu itself: open it, as /menu does.
  if (intent.type === 'menu') {
    typingController.stop();
    logToFile('menu_match.menu', { event: 'menu_match.menu', tk: teacherRef(user?.id), door: 'intent' });
    await openMenu('intent_menu');
    return;
  }

  // bd-xw56ed — she asked for a feature, but not one we can tell: say so, then open the menu.
  if (intent.type === 'unsure' || intent.type === 'feature') {
    typingController.stop();
    logToFile('menu_match.unsure', { event: 'menu_match.unsure', tk: teacherRef(user?.id), door: 'intent' });
    await WhatsAppService.sendMessage(from, resolveUx('menuMatchUnsure', { language: responseLanguage }));
    await openMenu('intent_unsure');
    return;
  }

  // bd-onxyu — open messages. Whatever the classifier makes of it, the matching
  // switch is asked; anything it does not name is general chat.
  const intentFeature = intent.type === 'lesson_plan' ? 'lesson_plan' : 'general_chat';
  if (await redirectToApp(intentFeature, 'intent')) return;

  if (intent.type === 'lesson_plan') {
    turn.planTurn = true;
    // Curriculum pre-gen intercept (no-op unless the region enables it)
    if (await tryCurriculumLessonPlanServe(from, messageBody, user, responseLanguage)) {
      return; // curriculum pre-generated LP served instantly
    }
    await handleLessonPlanRequest(from, messageBody, user, sessionId, responseLanguage, typingController, TYPED_TOPIC_ENTRY);
  } else {
    // intent rides along so the LP-context tier gate can reuse the classifier's
    // lp_reference output instead of paying for a second LLM call (bd-njn7u).
    await handleGeneralConversation(from, messageBody, user, sessionId, responseLanguage, typingController, intent, lpCtx);
  }
  } finally {
    // CRITICAL: Always stop typing indicator, even if function exits early or throws
    typingController.stop();
    releaseReasonHold(false);
  }
}

/**
 * A text message, answered — and then, for an adult who has never been offered it, the
 * registration form.
 *
 * Until this a brand-new number got no welcome and no form: her message was answered and
 * nothing else happened (6,376 adults on production had messaged and never registered,
 * 2026-10-16). The operator's rule: answer what she asked FIRST, then offer the form once;
 * again only when she reaches a feature that needs her school (those doors invite her
 * themselves). Once-only lives in the invite service (users.registration_started_at,
 * claimed atomically), so this and the after-feature trigger cannot both send it.
 *
 * Offered to an adult who still needs the form (utils/registration-status.js
 * needsRegistrationForm): nothing on file, or a name with no school or no form role. Not
 * offered: to a complete account; to a child's handset (student-ingress lets a child's /video
 * and quiz traffic through to this handler); to an admin-set coach/AEO; when the account lookup
 * failed (an outage is not a new person); in a turn that already sent the Flow; or when the
 * routing threw.
 * The offer itself never breaks the turn.
 */
async function handleTextMessage(message, from, messageBody, user = null) {
  const turn = { user: null, lookupFailed: false, invited: false, languageOf: null };
  await routeTextMessage(message, from, messageBody, user, turn);
  await offerRegistrationAfterReply(turn, from);
}

async function offerRegistrationAfterReply(turn, from) {
  try {
    const account = turn.user;
    if (!account || !account.id || turn.lookupFailed || turn.invited || turn.oneDoor) return;
    // SPEC_FTUE §12, NIETE row: «registration Flow after, not with, the plan». A plan turn (the catalogue Flow, the
    // curriculum serve, the free-form seam) sends no Flow beside it. The offer stays once-only and moves to the teacher's
    // next non-plan turn; a grounded plan's worker also offers it after delivery (checkAndTriggerRegistration), the v8
    // catalogue delivery does not. Exactly "true" only.
    if (turn.planTurn && process.env.REGISTRATION_AFTER_PLAN === 'true') return;
    // Not "is she registered" (a name is enough for that) but "does she still need the form": a
    // name with no school or role counts. Children and admin-set coaches/AEOs never do.
    if (!needsRegistrationForm(account)) return;
    const language = (typeof turn.languageOf === 'function' && turn.languageOf()) || account.preferred_language;
    await RegistrationInvite.offerRegistrationOnce({ user: account, phone: from, language, reason: 'first_reply' });
  } catch (err) {
    logToFile('⚠️ after-reply registration offer failed (non-fatal)', { error: err.message }, 'warn');
  }
}

// The one caller of handleLessonPlanRequest that may reach the free-form engine: a topic the teacher
// typed and the intent classifier sent here. The /menu topic fallback and the picker's "Generate LP"
// tap pass no entry and always get today's catalogue answer.
const TYPED_TOPIC_ENTRY = 'typed_topic';

/**
 * The free-form lesson plan's door from a typed topic. TRUE only when the request was queued for the
 * free-form engine and she was told; FALSE means "give today's answer", and in that case nothing has
 * been sent or written (a row whose job could not be queued is marked failed before FALSE).
 *
 * Order: the entry (only the typed-topic door), the switch (one cached app_settings read; with it off
 * nothing else runs), the row's schema_ready (strictly true) and the engine on this deployment, then
 * the catalogue lookup (a HIT is never changed), then the queue. Any failure is FALSE.
 */
async function routeCatalogueMissToFreeform({ from, messageBody, user, sessionId, responseLanguage, entry }) {
  if (entry !== TYPED_TOPIC_ENTRY) return false;
  const ENTRY = 'niete_catalogue_miss';
  // The deployment's own clamp (flat en/ur offer): one rule for every surface, never a local copy.
  const language = require('../config/ux-strings').clampLanguage(responseLanguage);
  try {
    const fflp = require('../services/fflp');
    const decided = await fflp.switch.decide({
      source: 'gamma_standard', contentType: 'lesson_plan', entry: ENTRY,
      user: { id: user.id, phone: user.phone_number || from },
    });
    if (decided.track !== 'freeform_v1') return false;
    // The switch alone is not enough: the request table must accept the row (V1.7.8 applied: its
    // textbook_metadata column) and the engine must be deployed, or the teacher would be told "writing"
    // and then get an apology.
    if ((await fflp.switch.get('schema_ready', false)) !== true) return false;
    if (!fflp.engineReady()) {
      logToFile('fflp: switch on but the engine is not on this deployment, giving today\'s answer', { userId: user.id }, 'warn');
      return false;
    }
    const found = await fflp.catalogueMatch.matchTopic(messageBody);
    if (found.hit) {
      logToFile('fflp: typed topic is in the catalogue, opening it', { userId: user.id, reason: found.reason, source: found.source });
      return false;
    }
    const requestId = await LessonPlanQueueService.createAndQueueFreeform({
      userId: user.id, phoneNumber: from, topic: messageBody, fullMessage: messageBody, language, entry: ENTRY,
    });
    logToFile('fflp: catalogue miss queued for the free-form engine', { userId: user.id, requestId, reason: decided.reason, score: found.score });
  } catch (err) {
    logToFile('⚠️ fflp: free-form door failed, giving today\'s catalogue answer', { userId: user.id, error: err.message }, 'warn');
    return false;
  }
  const line = resolveUx('fflpWriting', { language });
  try {
    await WhatsAppService.sendMessage(from, line);
  } catch (err) {
    logToFile('⚠️ fflp: the writing line failed to send (the job is queued)', { userId: user.id, error: err.message }, 'warn');
  }
  try {
    await storeConversation(user.id, 'assistant', line, 'text', sessionId);
  } catch (err) {
    logToFile('⚠️ fflp: failed to store the writing line', { error: err.message }, 'warn');
  }
  return true;
}

/**
 * Handle lesson plan request
 * @param {string} from - Sender phone number
 * @param {string} messageBody - Message text
 * @param {Object|null} user - User object from database
 * @param {string|null} sessionId - Session ID
 * @param {string} responseLanguage - User's preferred language ('en', 'ur', 'ar', 'es')
 * @param {Object} typingController - Typing indicator controller
 * @param {string} [entry] - which door called; only TYPED_TOPIC_ENTRY may reach the free-form engine
 * @returns {Promise<void>}
 */
async function handleLessonPlanRequest(from, messageBody, user, sessionId, responseLanguage, typingController, entry) {
  // bd-2540 retired freeform generation here and replaced it with a "not in
  // catalog" reply. bd-hgwfo / bd-jnfbd: that reply would have landed on the
  // ~200 teachers a day who reach this handler on production asking for a plan
  // (2,793 requests in 14 days). Once generation is gone the catalogue IS the
  // answer — open the browse Flow. The not-in-catalog copy survives only for a
  // deployment with no Flow provisioned.
  // Reached by: the lesson_plan intent (text), the /menu topic fallback, and
  // the Oxbridge picker's "Generate NIETE LP" tap.
  typingController.stop();
  // The free-form seam: a typed topic that is in NEITHER catalogue, for a teacher the free-form switch
  // (app_settings.freeform_lp, off by default) sends there, is queued for the free-form engine instead
  // of the catalogue. Everything else — the switch off, a catalogue hit, a lookup or queue failure —
  // falls through to exactly today's answer below.
  if (user && await routeCatalogueMissToFreeform({ from, messageBody, user, sessionId, responseLanguage, entry })) {
    return;
  }
  // bd-oak77.4 — she typed a TOPIC and is about to be shown a grade picker. One short line first,
  // saying where lessons come from now. Only on this door: the bare "lp" command and the /menu tap
  // open the Flow with no preamble because nothing needs explaining there.
  // Meta bill cut NL3 (bd-w2daa.9): the line is the opening paragraph of the Flow message's body,
  // not its own billed text a second earlier — same words, one message. It rides only on the Flow,
  // so a deployment with no Flow still gets the not-in-catalog reply on its own rather than an
  // explanation followed by a contradiction.
  const bodyPrefix = (user && isLp612RouteAll())
    ? resolveUx('lp612RouteRedirect', { language: responseLanguage })
    : null;
  if (user && await openLpBrowseFlow({ from, userId: user.id, language: responseLanguage, reason: 'lesson_plan_intent', bodyPrefix })) {
    return;
  }
  const notInCatalogMessages = {
    en: "We don't have that lesson plan in the catalog yet. Send \"menu\" to see what's available.",
    ur: '\u06CC\u06C1 \u0633\u0628\u0642 \u0627\u0628\u06BE\u06CC \u06C1\u0645\u0627\u0631\u06D2 \u0646\u0635\u0627\u0628\u06CC \u0645\u062C\u0645\u0648\u0639\u06D2 \u0645\u06CC\u06BA \u062F\u0633\u062A\u06CC\u0627\u0628 \u0646\u06C1\u06CC\u06BA\u06D4 \u062F\u0633\u062A\u06CC\u0627\u0628 \u0633\u0628\u0642 \u062F\u06CC\u06A9\u06BE\u0646\u06D2 \u06A9\u06D2 \u0644\u06CC\u06D2 "menu" \u0644\u06A9\u06BE\u06CC\u06BA\u06D4',
    ar: "\u0644\u064A\u0633 \u0644\u062F\u064A\u0646\u0627 \u0647\u0630\u0647 \u0627\u0644\u062E\u0637\u0629 \u0641\u064A \u0627\u0644\u0641\u0647\u0631\u0633 \u0628\u0639\u062F. \u0623\u0631\u0633\u0644 \"menu\" \u0644\u0631\u0624\u064A\u0629 \u0645\u0627 \u0647\u0648 \u0645\u062A\u0627\u062D.",
    es: 'No tenemos ese plan de lecci\u00F3n en el cat\u00E1logo todav\u00EDa. Env\u00EDa "menu" para ver lo que est\u00E1 disponible.',
  };
  const msg = notInCatalogMessages[responseLanguage] || notInCatalogMessages.en;
  await WhatsAppService.sendMessage(from, msg);
  if (user) {
    try {
      await storeConversation(user.id, 'assistant', msg, 'text', sessionId);
    } catch (error) {
      logToFile('\u26A0\uFE0F Failed to store not-in-catalog reply', { error: error.message });
    }
  }
  logToFile('\ud83d\udcd6 Freeform LP request \u2192 replied not-in-catalog (bd-2540)', {
    from, userId: user?.id, topicHint: (messageBody || '').substring(0, 60),
  });
}

/**
 * Handle general conversation
 * @param {string} from - Sender phone number
 * @param {string} messageBody - Message text
 * @param {Object|null} user - User object from database
 * @param {string|null} sessionId - Session ID
 * @param {string} responseLanguage - User's preferred language ('en', 'ur', 'ar', 'es')
 * @param {Object} typingController - Typing indicator controller
 * @returns {Promise<void>}
 */
async function handleGeneralConversation(from, messageBody, user, sessionId, responseLanguage, typingController, intent = null, prebuiltLpCtx = undefined) {
  // The first word of users.name — the prompt says "use their name naturally",
  // and a whole name there is how a teacher gets called "Muhammad Asif Khan".
  const firstName = firstNameOf(user);

  // ============================================================
  // STUDENT MODE — THE ONE GATE (PLAN_R5 D8)
  //
  // A child who joined a quiz from a forwarded link and then steps outside it
  // is answered here, by the persona this function builds. Until this line
  // existed there was only one persona: the NIETE Teaching Assistant, which
  // offers a ten-year-old lesson plans, classroom-observation feedback and a
  // reading assessment, and addresses them as a colleague.
  //
  // This is the ONLY place student-mode is consulted, deliberately. Commands,
  // registration keywords, share-code joins, quiz answers, Flow replies,
  // /video, the coaching and lesson-plan paths all short-circuit above this
  // function and are byte-for-byte unchanged — proven by execution in
  // tests/quiz/student-mode-gate.test.js, not by reading.
  //
  // personaFor() never throws and answers `persona: null` for every outcome
  // except a proven child, so the else-branch below is today's behaviour and
  // stays that way if the module fails, the flag is off, or the DB is down.
  // ============================================================
  // bd-2yyry.1 — the verdict is decided once at the door (student-ingress.js)
  // and attached to the users row; personaFor() remains only for a caller
  // that arrives without it.
  const studentVerdict = user && user.persona !== undefined
    ? { persona: user.persona === 'student' ? 'student' : null, language: user.personaLanguage || null, studentClass: user.personaClass || null }
    : await StudentMode.personaFor({ from, user, messageBody });
  const isStudent = studentVerdict.persona === 'student';
  // Her quiz was written in one language and she answered fifteen questions in
  // it; that is the language she reads, whatever the users row created by her
  // first inbound message happens to say.
  const quizLanguage = isStudent ? (studentVerdict.language || responseLanguage) : null;
  let replyLanguage = isStudent ? quizLanguage : responseLanguage;

  // A child's reply language is decided here, per turn, from what the child
  // wrote — and, when the message carries no language (a letter, a number, a
  // name), from the language the chat's last reply is actually in. The quiz
  // language is only the starting point. The model is then told the answer
  // (getResponseWithFormat puts it right before the child's message); asking
  // the model to work it out lost to its own earlier replies.
  let childLanguage = null;
  if (isStudent) {
    try {
      childLanguage = decideChildReplyLanguage({
        message: messageBody,
        history: await OpenAIService.getConversationHistory(user.id),
        quizLanguage,
      });
      replyLanguage = childLanguage.language;
    } catch (err) {
      logToFile('⚠️ child reply language: decision failed, using the quiz language', { error: err.message }, 'warn');
    }
  }

  // Phase 2: Conditional Feature Context Injection
  let featureContext = null;
  // bd-zrdvmi.77.3.3: set by injectLpContext when she clearly means the plan just sent.
  const lpOut = {};
  // A child has no lesson plans, no coaching sessions and no past work of the
  // kind this context describes — and the block below would hand a teacher's
  // material to a pupil. Skipped, not filtered.
  if (user && !isStudent) {
    const contextCheck = ContextService.shouldInjectContext(messageBody);
    if (contextCheck.shouldInject) {
      logToFile('Phase 2: Context injection triggered', { featureType: contextCheck.featureType, mode: contextCheck.mode });
      featureContext = await ContextService.getUserFeatureContext(user.id, messageBody, contextCheck.mode);
      if (featureContext) {
        logToFile('Phase 2: Feature context retrieved', { contextLength: featureContext.length });
      }
    }

    // bd-njn7u: LP Q&A awareness — composes onto any context above, never
    // clobbers it. The AI stays the one who answers; it just knows what she
    // was recently given. Soft-fail inside: featureContext survives untouched.
    featureContext = await injectLpContext({
      userId: user.id,
      message: messageBody,
      intent,
      existingContext: featureContext,
      // Built once above for the classifier hint (bd-wpupy) — reuse it.
      prebuiltCtx: prebuiltLpCtx,
      out: lpOut,
    });
  }

  // Get AI response with format-aware prompting (text format, detected language)
  const aiResponse = await OpenAIService.getResponseWithFormat(
    messageBody,
    user.id, // Use UUID, not phone number - for DB conversation history
    'text', // outputFormat: always text for text messages
    replyLanguage, // outputLanguage: her language, or the child's quiz language
    // A child's name is not sent to the model. The tutor is warm without it,
    // and a name in a prompt is personal data crossing a boundary it need not.
    isStudent ? null : firstName,
    featureContext, // Phase 2: Feature context for past work references
    isStudent
      ? { persona: 'student', studentClass: studentVerdict.studentClass || null }
      : { historySince: lpOut.historySince }
  );
  logToFile('AI response generated (format-aware)', {
    response: aiResponse, language: replyLanguage, firstName: isStudent ? null : firstName,
    persona: isStudent ? 'student' : 'teacher',
  });

  // Did the model answer in the language we asked for? Checked BEFORE the send, so
  // drift is a counted event rather than a teacher's screenshot. Advisory only —
  // we still deliver, because a checker that suppresses a reply is worse than the
  // drift it was added to catch.
  const langCheck = verifyOutputLanguage(aiResponse, replyLanguage);
  // Logged at warn: the check is advisory and the reply is always delivered.
  // For a child, `expected` is the language decided for THIS message, so an
  // Urdu reply to a child who wrote Urdu (in either script) is not drift; the
  // message script and the decision's source ride along so the rate can be
  // read per kind of message.
  if (!langCheck.ok) {
    logToFile('🈯 language_drift: chat reply', {
      surface: 'chat_text',
      expected: langCheck.expected,
      detected: langCheck.detected,
      reason: langCheck.reason,
      userId: user?.id,
      persona: isStudent ? 'student' : 'teacher',
      ...(childLanguage ? {
        messageScript: childLanguage.messageScript,
        decidedLanguage: childLanguage.language,
        languageSource: childLanguage.source,
        quizLanguage,
      } : {}),
    }, 'warn');
  }

  // Stop typing indicator before sending reply
  typingController.stop();

  // Send reply
  await WhatsAppService.sendMessage(from, aiResponse);
  logToFile('Text response sent successfully');

  // Store bot response in database with session
  if (user && sessionId) {
    try {
      await storeConversation(
        user.id,
        'assistant',
        aiResponse,
        'text',
        sessionId,
        null, // inputFormat (not applicable for assistant messages)
        null, // inputLanguage (not applicable for assistant messages)
        'text', // outputFormat
        replyLanguage // outputLanguage
      );
      logToFile('✅ Bot response stored in database with session and language');
    } catch (error) {
      logToFile('⚠️ Failed to store bot response', { error: error.message });
    }

    // Show stuck session reminder (non-blocking) if applicable. It is about an
    // unfinished COACHING session — a teacher's thing — so a child is not
    // offered it.
    if (!isStudent) await showStuckSessionReminder(from, user.id, replyLanguage);
  }
}

// handleVideoRequest() REMOVED - Issue #28: AI Video Generation replaces Media Library
// bd-xw56ed: an open message asking for videos now opens her live Videos row (menu-match), not generation

// checkAndTriggerRegistration() REMOVED - Feature-based registration replaces turn-based
// Registration now triggers after first feature completion via FeatureRegistrationService

/**
 * Show non-blocking stuck session reminder AFTER user's current request completes
 * Part of pause-and-resume architecture
 *
 * @param {string} from - Sender phone number
 * @param {string} userId - User ID
 * @param {string} language - User's language preference
 * @returns {Promise<void>}
 */
async function showStuckSessionReminder(from, userId, language) {
  try {
    const reminderKey = `user:${userId}:stuck:reminder`;
    const reminderData = await redis.get(reminderKey);

    if (reminderData) {
      const reminder = JSON.parse(reminderData);
      const reminderAge = (new Date() - new Date(reminder.detectedAt)) / (1000 * 60);

      // Only show reminder once, and only if detected within last 24 hours
      if (reminderAge < 1440) { // 24 hours
        await redis.del(reminderKey); // Show once only

        const reminderMessages = {
          en: "📝 By the way, you have an unfinished coaching session from earlier. Would you like to:\n" +
              "1️⃣ Complete it\n" +
              "2️⃣ Start fresh\n" +
              "3️⃣ Ignore (I'll archive it)\n\n" +
              "Reply with 1, 2, or 3",
          ur: "📝 ویسے، آپ کا ایک نامکمل کوچنگ سیشن ہے۔ کیا آپ:\n" +
              "1️⃣ اسے مکمل کرنا چاہتے ہیں\n" +
              "2️⃣ نیا شروع کرنا چاہتے ہیں\n" +
              "3️⃣ نظر انداز کریں (میں اسے آرکائیو کر دوں گی)\n\n" +
              "1، 2، یا 3 سے جواب دیں",
          ar: "📝 بالمناسبة، لديك جلسة تدريب غير مكتملة من وقت سابق. هل تريد:\n" +
              "1️⃣ إكمالها\n" +
              "2️⃣ البدء من جديد\n" +
              "3️⃣ تجاهلها (سأقوم بأرشفتها)\n\n" +
              "رد بـ 1 أو 2 أو 3",
          es: "📝 Por cierto, tienes una sesión de coaching sin terminar. ¿Te gustaría:\n" +
              "1️⃣ Completarla\n" +
              "2️⃣ Empezar de nuevo\n" +
              "3️⃣ Ignorarla (la archivaré)\n\n" +
              "Responde con 1, 2 o 3"
        };

        await WhatsAppService.sendMessage(from, reminderMessages[language] || reminderMessages.en);

        // Set a flag to expect recovery response on NEXT message
        await redis.setex(`user:${userId}:expecting:recovery`, 300, reminder.sessionId); // 5 min expiry

        logToFile('📬 Stuck session reminder sent', {
          userId,
          sessionId: reminder.sessionId,
          language
        });
      }
    }
  } catch (error) {
    logToFile('⚠️ Error showing stuck session reminder', {
      userId,
      error: error.message
    });
  }
}

/**
 * Parse style from carousel button ID
 * Issue #35: Video Style Selection
 * @param {string} buttonId - Button ID like "style_photorealistic"
 * @returns {string} Style name (photorealistic, infographic, cartoon, sketch)
 */
function parseStyleFromButtonId(buttonId) {
  if (!buttonId || typeof buttonId !== 'string') {
    return 'infographic'; // Default
  }

  const validStyles = ['photorealistic', 'infographic', 'cartoon', 'sketch'];
  const stylePart = buttonId.replace('style_', '').toLowerCase();

  if (validStyles.includes(stylePart)) {
    return stylePart;
  }

  return 'infographic'; // Default for invalid IDs
}

module.exports = {
  handleTextMessage,
  parseStyleFromButtonId,
  evaluateHomeworkTrigger, // exported for trigger unit tests
  evaluateCoachingTrigger, // exported for trigger unit tests
  tryCurriculumLessonPlanServe, // exported for intercept unit tests
  handleLessonPlanRequest, // exported for the Oxbridge-picker "Generate NIETE LP" tap
  isSelectVideoButton, // video-library broadcast "Select Video" button
  isVideoCommand, // exported for unit tests
  tryChildVideoMenu, // exported for unit tests
  handleGeneralConversation, // the child tutor path, called directly by student-ingress.js
};
