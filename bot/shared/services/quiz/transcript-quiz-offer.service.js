'use strict';
/**
 * Transcript quiz — THE OFFER.
 *
 * After a self-coaching report lands, the teacher is asked once whether they
 * want a quiz written from what they just taught. Once per TEACHER, not per
 * report (operator, 2026-09-05): the offer introduces the feature; after
 * that the path is /quiz. TRANSCRIPT_QUIZ_OFFER_MODE=every keeps the
 * alternative one env flip away.
 *
 * TIMING. The survey buttons go out straight after the voice debrief, before
 * the commitment question. The offer is queued for +240 s so it never competes
 * with them, and the survey answer itself brings it forward (triggerEarly) —
 * whichever job runs first wins the per-session claim, the other is a no-op. A
 * tap that lands before the session is 'completed' is refused by processOffer
 * without claiming, so the offer can never arrive ahead of the commit prompt.
 *
 * STATE lives in `quizzes` (quiz_source='transcript', one row per coaching
 * session, enforced by a unique partial index). The offer job claims the row
 * with status 'generating', digests, flips it to 'offered' and sends the
 * buttons; the buttons flip it to 'generating' (yes) or 'declined' (no)
 * exactly once, however many times they are tapped.
 *
 * FLAG-GATED, read at call time: TRANSCRIPT_QUIZ_ENABLED. With it unset a
 * develop merge changes nothing for teachers.
 */

const supabase = require('../../config/supabase');
const WhatsAppService = require('../whatsapp.service');
const { logToFile } = require('../../utils/logger');
const { logEvent } = require('../../utils/structured-logger');
const { resolveUx } = require('../../config/ux-strings');
const FeatureIntro = require('../feature-intro.service');
const Digest = require('./transcript-quiz-digest.service');
const BuildSwitch = require('../../config/quiz-build-switch');
const Funnel = require('./quiz-funnel');
const { quizLanguageFor, teacherLanguageFor, canonicalSubject, formatLessonDate, topicFor, lessonLabel,
  needsLanguageAsk, languageAskButtons, languageAskBody } = require('./transcript-quiz-language');
const {
  LP_V8, isPlanQuiz, lpRemakeableQuiz, failureReasonOf, digestFailureReason, failureCopyKey, heldForReview,
} = require('./quiz-sources');
const { digestFailureDetail } = require('./digest-failure-detail');
const { HELD_REASON } = require('./lp-religious-hold');
const ClosedWindow = require('./closed-window-offer');

const OFFER_YES = 'tq_yes_';
const OFFER_NO = 'tq_no_';
const BUTTON_RX = /^tq_(yes|no)_([0-9a-fA-F-]{36})$/;
const LANGUAGE_RX = /^tq_lang_(ur|en)_([0-9a-fA-F-]{36})$/;
const MIN_TRANSCRIPT_CHARS = 1500;
// 240 s in production. TRANSCRIPT_QUIZ_OFFER_DELAY_SECS shortens it for a test lane (the mock lane sets 5: its
// coaching walker waits for the offer and gave up at 240 s on every run, bd-aqi0ay) — same shape as
// VIDEO_QUIZ_JOIN_LOCK_SECS. A whole number of seconds 0..900 (the SQS cap); anything else → 240.
const OFFER_DELAY_SECONDS = (() => {
  const raw = String(process.env.TRANSCRIPT_QUIZ_OFFER_DELAY_SECS || '').trim();
  if (!raw) return 240;
  const n = /^\d+$/.test(raw) ? parseInt(raw, 10) : NaN;
  if (Number.isInteger(n) && n >= 0 && n <= 900) return n;
  logToFile('⚠️ TRANSCRIPT_QUIZ_OFFER_DELAY_SECS is not a whole number of seconds up to 900 — using 240', { raw }, 'warn');
  return 240;
})();
const MIN_CONFIDENCE = 0.6;
const MIN_SLOS = 2;
/** The user_feature_first_use row that marks "this teacher has had the offer". */
const FEATURE_KEY = 'transcript_quiz';

// Only columns the users table still has. `grade` was dropped by migration V1.4.5
// (15 Sep 2026) while this join still asked for it: PostgREST refused the whole
// read and every quiz offer failed as "session not found" for seven hours. The
// digest reads grades_taught / subjects_taught; nothing read grade or subject.
const SESSION_SELECT = 'id, user_id, status, observation_type, transcript_text, transcript_language, '
  + 'analysis_data, lesson_plan_excerpt, created_at, '
  + 'users!inner(name, id, phone_number, preferred_language, grades_taught, subjects_taught)';

function enabled() {
  return process.env.TRANSCRIPT_QUIZ_ENABLED === 'true';
}

function offerMode() {
  return (process.env.TRANSCRIPT_QUIZ_OFFER_MODE || 'once').trim().toLowerCase() === 'every' ? 'every' : 'once';
}

function subjectAllowed(subject) {
  const raw = (process.env.TRANSCRIPT_QUIZ_SUBJECTS || '').trim();
  if (!raw) return true;
  const allow = new Set(raw.split(',').map((s) => canonicalSubject(s.trim())));
  return allow.has(canonicalSubject(subject));
}

/**
 * Explicit map (not a computed `process.env[...]`) so
 * tests/setup/env-template-completeness.test.js and a plain grep can both see
 * the two per-language names.
 */
const INTRO_VIDEO_BY_LANGUAGE = {
  ur: () => process.env.TRANSCRIPT_QUIZ_INTRO_VIDEO_UR,
  en: () => process.env.TRANSCRIPT_QUIZ_INTRO_VIDEO_EN,
};

/** Per-language film first, the shared one second, null when neither is set. */
function introVideo(language) {
  const shared = (process.env.TRANSCRIPT_QUIZ_INTRO_VIDEO || '').trim() || null;
  const perLanguage = INTRO_VIDEO_BY_LANGUAGE[language];
  if (!perLanguage) return shared;
  return (perLanguage() || '').trim() || shared;
}

/** How many offers carry the film, per teacher. 0 is legitimate ("never"); anything else unreadable defaults to 2. */
function introVideoShows() {
  const raw = (process.env.TRANSCRIPT_QUIZ_INTRO_VIDEO_SHOWS || '').trim();
  if (raw === '') return 2;
  const n = parseInt(raw, 10);
  return Number.isNaN(n) || n < 0 ? 2 : n;
}

async function alreadyOffered(userId) {
  if (!userId) return false;
  return FeatureIntro.hasSeenIntroVideo(userId, FEATURE_KEY);
}

// ─── 1. Schedule (called from the report generator, on the worker) ──────────

async function scheduleOffer({ coachingSessionId, userId, phone, language, transcriptChars = 0,
                               delaySeconds = OFFER_DELAY_SECONDS, source = 'self' }) {
  if (!enabled()) return false;
  if (!coachingSessionId || !userId || !phone) {
    logToFile('transcript quiz: schedule skipped, missing field', { coachingSessionId, userId, hasPhone: Boolean(phone) });
    return false;
  }
  if (transcriptChars < MIN_TRANSCRIPT_CHARS) {
    logEvent('transcript_quiz.skipped', { coachingSessionId, userId, reason: 'transcript_too_short', transcriptChars });
    return false;
  }
  if (offerMode() === 'once' && await alreadyOffered(userId)) {
    logEvent('transcript_quiz.skipped', { coachingSessionId, userId, reason: 'already_offered_once' });
    return false;
  }
  const SQSQueueService = require('../queue');
  await SQSQueueService.queueJob(coachingSessionId, 'quiz_offer', {
    coachingSessionId, userId, phone, language, source,
  }, { delaySeconds });
  logEvent('transcript_quiz.offer_scheduled', { coachingSessionId, userId, delaySeconds, source });
  return true;
}

/**
 * The report template's "Make a quiz" button for this session, or null. Asked by coaching/report-window-send.js
 * only when the window is closed. The same gates the offer job applies before its window check (the flag,
 * self-coaching, transcript length, once-per-teacher) plus the switch's report_template.
 * @returns {Promise<{template: string, payload: string, session: object, dryRun: boolean}|null>}
 */
async function reportQuizButtonFor({ coachingSessionId, userId }) {
  if (!enabled() || !coachingSessionId || !userId) return null;
  const closed = await ClosedWindow.settings();
  if (!closed.reportTemplate) return null;
  const session = await module.exports.quizEligibleSession({ coachingSessionId, userId });
  if (!session) return null;
  return { template: closed.reportTemplate, payload: ClosedWindow.tapPayload(coachingSessionId), session, dryRun: closed.dryRun };
}

/**
 * The session when the offer job would offer it a quiz, else null: the flag, the teacher's own session, not self-coaching, a
 * long enough transcript, once-per-teacher. The report template's button above and the report page's "Make a quiz"
 * (report-page-quiz.js) ask the same question, so the two never disagree.
 */
async function quizEligibleSession({ coachingSessionId, userId }) {
  if (!enabled() || !coachingSessionId || !userId) return null;
  const { data: session, error } = await supabase.from('coaching_sessions')
    .select('id, user_id, observation_type, transcript_text, analysis_data')
    .eq('id', coachingSessionId).maybeSingle();
  if (error || !session || session.user_id !== userId || session.observation_type) return null;
  if (String(session.transcript_text || '').length < MIN_TRANSCRIPT_CHARS) return null;
  if (offerMode() === 'once' && await alreadyOffered(userId)) return null;
  return session;
}

/** The survey answer brings the offer forward. Idempotent with the delayed job. */
async function triggerEarly(coachingSessionId) {
  if (!enabled() || !coachingSessionId) return false;
  try {
    const SQSQueueService = require('../queue');
    await SQSQueueService.queueJob(coachingSessionId, 'quiz_offer', { coachingSessionId, early: true }, { delaySeconds: 0 });
    logEvent('transcript_quiz.offer_triggered_early', { coachingSessionId });
    return true;
  } catch (err) {
    logToFile('⚠️ transcript quiz: early trigger failed (non-fatal)', { coachingSessionId, error: err.message });
    return false;
  }
}

// ─── 2. Process (the worker) ─────────────────────────────────────────────────

/** INSERT is the claim. 23505 means another job got here first. */
async function claimRow({ session, source }) {
  const { data, error } = await supabase
    .from('quizzes')
    .insert({
      teacher_id: session.user_id,
      quiz_source: 'transcript',
      coaching_session_id: session.id,
      topic: session.analysis_data?.topic || 'Lesson',
      subject: session.analysis_data?.subject || null,
      status: 'generating',
      meta: {
        step: 'digest', source: source || 'offer', claimed_at: new Date().toISOString(),
        lesson_links: await require('./quiz-lesson-link').forRecording(session.id),
      },
    })
    .select('id')
    .single();
  if (error) {
    if (error.code === '23505') return { claimed: false };
    throw new Error(`transcript quiz: claim failed: ${error.message}`);
  }
  return { claimed: true, quizId: data.id };
}

async function markSkipped(quizId, reason, extra = {}) {
  await supabase.from('quizzes')
    .update({ status: 'skipped', meta: { step: 'skipped', skip_reason: reason, ...extra } })
    .eq('id', quizId);
}

/** Does this lesson have a recording quiz that is more than a held offer? A failed read is "no" (logged). */
async function hasQuizOfItsOwn(coachingSessionId) {
  const { data, error } = await supabase.from('quizzes').select('status, meta')
    .eq('coaching_session_id', coachingSessionId).eq('quiz_source', 'transcript').maybeSingle();
  if (error) logToFile('⚠️ transcript quiz: existing quiz unreadable while builds are off', { coachingSessionId, error: error.message });
  return Boolean(data) && !(data.status === 'skipped' && (data.meta || {}).skip_reason === ClosedWindow.HELD_REASON);
}

async function processOffer(coachingSessionId, payload = {}) {
  if (!enabled()) return { skipped: 'disabled' };

  const { data: session, error } = await supabase
    .from('coaching_sessions')
    .select(SESSION_SELECT)
    .eq('id', coachingSessionId)
    .maybeSingle();
  if (error || !session) {
    logToFile('⚠️ transcript quiz: session not found for offer', { coachingSessionId, error: error?.message });
    return { skipped: 'session_not_found' };
  }
  if (session.observation_type) return { skipped: 'not_self_coaching' };
  if (session.status && session.status !== 'completed') return { skipped: `status_${session.status}` };
  const transcript = String(session.transcript_text || '');
  if (transcript.length < MIN_TRANSCRIPT_CHARS) {
    logEvent('transcript_quiz.skipped', { coachingSessionId, reason: 'transcript_too_short' });
    return { skipped: 'transcript_too_short' };
  }
  const user = session.users || {};
  // `accepted`: the teacher tapped "Make a quiz" on the report template (handleReportQuizTap). That tap is the
  // yes, and it is the teacher writing to us, so neither the once-per-teacher rule nor the window applies.
  const accepted = payload.accepted === true;
  // `page`: the tap was in the page the report opens (report-page-quiz.js). The teacher reads every step there, so
  // nothing below sends them a message; a skip is logged for the page to name, and the row carries made_via 'page'.
  const page = accepted && payload.page === true;
  const pageMark = page ? {
    made_via: 'page', page_make_at: payload.tapAt || null, page_surface: payload.surface || null,
    // a "Try again" on the page (report-page-quiz.js): its count rides onto the revived row, so the cap holds
    ...(Number.isInteger(payload.remakes) && payload.remakes > 0 ? { page_remakes: payload.remakes } : {}),
  } : {};
  if (!accepted && !payload.force && offerMode() === 'once' && await alreadyOffered(session.user_id)) {
    return { skipped: 'already_offered_once' };
  }
  // Her 24 h window closed (the report went as a template): Meta refuses free-form buttons with 131047
  // (bd-v0toag.126). Skip before the claim, so she stays eligible on a later report and /quiz.
  const QuizDelivery = require('./quiz-delivery.service');
  if (!accepted && !(await QuizDelivery._hasOpenMessageWindow(payload.phone || user.phone_number))) {
    // With quiz_offer_closed_window on, the skip leaves the session's row (skipped, window_closed): the funnel
    // can count it, and a "Make a quiz" tap or a later in-window job revives it. Off = exactly as before.
    const closed = await ClosedWindow.settings();
    if (!closed.trace) {
      logEvent('transcript_quiz.skipped', { coachingSessionId, reason: 'window_closed' });
      return { skipped: 'window_closed' };
    }
    await ClosedWindow.recordHeld({ session, heldPath: ClosedWindow.HELD_PATHS.NONE });
    const heldPath = (await ClosedWindow.heldPathOf(coachingSessionId)) || ClosedWindow.HELD_PATHS.NONE;
    logEvent('transcript_quiz.skipped', { coachingSessionId, reason: 'window_closed', held_path: heldPath });
    return { skipped: 'window_closed', heldPath };
  }

  // quiz_new_builds (config/quiz-build-switch): off, the model call below is not made. Not tapped, it stops before
  // the claim, so the lesson can still get a quiz later. Tapped in WhatsApp, a quiz that already exists answers as
  // before (below); with none, or only a held row, the teacher is told and nothing is written. Tapped on the
  // report page, the stop is saved on the claimed row, which is what the page reads.
  const buildsOff = await BuildSwitch.newBuildsOff();
  if (buildsOff && !page && !(accepted && await hasQuizOfItsOwn(coachingSessionId))) {
    BuildSwitch.logStopped('offer', 'transcript');
    if (accepted) {
      await WhatsAppService.sendMessage(payload.phone || user.phone_number, resolveUx(
        failureCopyKey(BuildSwitch.BUILDS_OFF, 'transcript'),
        { language: teacherLanguageFor({ preferredLanguage: user.preferred_language }) },
      ));
    }
    return { skipped: BuildSwitch.BUILDS_OFF };
  }

  // quiz_offer_auto (bd-8267ps): the window is open, so the quiz is written and handed off with its children's
  // link on the same yes path as the report tap, without the Yes / Not now ask. Off = the offer, as before.
  const auto = !accepted && await require('./transcript-quiz-auto').on();

  const source = payload.source || 'offer';
  let quizId = null;
  const claim = await claimRow({ session, source });
  if (claim.claimed) quizId = claim.quizId;
  else {
    // The row may be one a closed window held: take it back rather than refuse the offer.
    const revived = await ClosedWindow.reviveHeld({ coachingSessionId, source, extra: page ? pageMark : undefined });
    if (revived) {
      quizId = revived.quizId;
      logEvent('transcript_quiz.held_revived', { coachingSessionId, quizId, held_path: revived.heldPath, accepted });
    }
  }
  if (!quizId) {
    logEvent('transcript_quiz.offer_skipped', { coachingSessionId, reason: 'already_claimed' });
    if (accepted) return module.exports.answerTapOnExisting({ coachingSessionId, phone: payload.phone || user.phone_number, page });
    return { skipped: 'already_claimed' };
  }
  // A tapped teacher is never left in silence: each skip below tells them why, in the words /quiz uses.
  const tellSkip = async (reason) => {
    if (!accepted) return;
    if (page) {
      logEvent('transcript_quiz.page_make_failed', {
        coachingSessionId, quizId, reason: reason === 'subject_not_allowed' ? reason : 'generate_failed', cause: reason, surface: payload.surface || null,
      });
      return;
    }
    const lang = teacherLanguageFor({ preferredLanguage: user.preferred_language });
    await WhatsAppService.sendMessage(payload.phone || user.phone_number,
      resolveUx(failureCopyKey(reason, 'transcript'), { language: lang }));
  };

  // Off, and the row was claimed or taken back: save the stop there and give the page's retry back. Tapped in
  // WhatsApp, this is only reached when the quiz it had was removed between the two reads.
  if (buildsOff) {
    await markSkipped(quizId, BuildSwitch.BUILDS_OFF, BuildSwitch.giveBackTry(pageMark, { page }));
    BuildSwitch.logStopped('offer', 'transcript');
    await tellSkip(BuildSwitch.BUILDS_OFF);
    return { skipped: BuildSwitch.BUILDS_OFF, quizId };
  }

  let result;
  try {
    result = await Digest.run({ session, user });
  } catch (err) {
    // Named for what happened, like the generate step's digest failure: a
    // transcript digest has no source-side throw (the length was checked above),
    // so this is the model or the provider — `digest_failed` said neither. The
    // teacher was never offered this quiz, so nothing is sent to them; /quiz can
    // still make it from the same session.
    const reason = digestFailureReason(err);
    logToFile('❌ transcript quiz: digest failed', { coachingSessionId, quizId, reason, code: err.code || null, error: err.message, ...digestFailureDetail(err) }, 'error');
    await markSkipped(quizId, reason, { error: err.message, ...pageMark });
    logEvent('transcript_quiz.skipped', { coachingSessionId, quizId, reason, step: 'digest' });
    await tellSkip(reason);
    return { skipped: reason, quizId };
  }
  const { digest, grade, gradeSource, lpHint, flnLesson, model, costUsd } = result;

  if (digest.confidence < MIN_CONFIDENCE || digest.slos.length < MIN_SLOS || digest.language_of_instruction === 'unknown') {
    const reason = digest.confidence < MIN_CONFIDENCE ? 'low_confidence'
      : digest.slos.length < MIN_SLOS ? 'too_few_slos' : 'language_unknown';
    await markSkipped(quizId, reason, { digest, model, cost_usd: costUsd, ...pageMark });
    logEvent('transcript_quiz.skipped', { coachingSessionId, quizId, reason, confidence: digest.confidence, slos: digest.slos.length });
    await tellSkip(reason);
    return { skipped: reason, quizId };
  }
  if (!subjectAllowed(digest.subject)) {
    await markSkipped(quizId, 'subject_not_allowed', { digest, subject: digest.subject, ...pageMark });
    logEvent('transcript_quiz.skipped', { coachingSessionId, quizId, reason: 'subject_not_allowed', subject: digest.subject });
    await tellSkip('subject_not_allowed');
    return { skipped: 'subject_not_allowed', quizId };
  }

  const language = quizLanguageFor(digest.subject, session.transcript_language);
  const teacherLang = teacherLanguageFor({ preferredLanguage: user.preferred_language });
  const topic = topicFor(digest, language);

  await supabase.from('quizzes').update({
    status: 'offered',
    topic: topic || 'Lesson',
    subject: digest.subject,
    language,
    grade: grade || null,
    meta: {
      step: 'offered', source: payload.source || 'offer',
      ...(page ? { via: 'report_page', ...pageMark } : accepted ? { via: 'report_button' } : {}),
      ...(auto ? { via: 'auto' } : {}),
      digest, grade, grade_source: gradeSource, lp_hint: lpHint,
      ...(flnLesson ? { fln_lesson: flnLesson } : {}),
      digest_model: model, cost_usd: costUsd || 0,
      teacher_language: teacherLang, offered_at: new Date().toISOString(),
    },
  }).eq('id', quizId);

  const phone = payload.phone || user.phone_number;
  // Tapped on the report: no second ask. The offer is made and answered yes in one step, through the same yes
  // the buttons take (language ask, or straight to generating).
  // `auto`: the same one step, with no tap at all (quiz_offer_auto).
  if (accepted || auto) {
    Funnel.emit('offer_made', {
      quiz_id: quizId, teacher_id: session.user_id, source: 'transcript',
      channel: Funnel.channelOf(payload.source || 'offer'), delivered: true,
    });
    logEvent('transcript_quiz.offered', {
      coachingSessionId, quizId, subject: digest.subject, language, teacherLang,
      withVideo: false, sent: !page, via: auto ? 'auto' : page ? 'report_page' : 'report_button',
    });
    await module.exports.handleOfferButton(`${OFFER_YES}${quizId}`, phone, { auto, page });
    return auto ? { ok: true, quizId, auto: true } : { ok: true, quizId, accepted: true };
  }

  // The offer itself. Video header while the teacher's showing count is under
  // TRANSCRIPT_QUIZ_INTRO_VIDEO_SHOWS (default 2), plain buttons after.
  const params = {
    lesson: lessonLabel({ digest, quizLanguage: language, teacherLanguage: teacherLang }),
    date: formatLessonDate(session.created_at, teacherLang),
  };
  const body = resolveUx('tqOffer', { language: teacherLang, params });
  const buttons = [
    { id: `${OFFER_YES}${quizId}`, title: resolveUx('tqOfferYes', { language: teacherLang }) },
    { id: `${OFFER_NO}${quizId}`, title: resolveUx('tqOfferNo', { language: teacherLang }) },
  ];
  const video = introVideo(teacherLang);
  // The gate is the showing COUNT now, not `alreadyOffered` — `seen` is true
  // for any prior offer row, which made a second showing impossible even
  // under TRANSCRIPT_QUIZ_OFFER_MODE=every. This is the D7 fix.
  const shownCount = video ? await FeatureIntro.introShownCount(session.user_id, FEATURE_KEY) : 0;
  const wantVideo = Boolean(video) && shownCount < introVideoShows();
  let videoSent = false;
  let sent = false;
  if (wantVideo) {
    videoSent = await WhatsAppService.sendVideoWithButtons(phone, video, body, buttons);
    if (!videoSent) logToFile('⚠️ transcript quiz: video offer failed, sending plain buttons', { quizId });
    sent = videoSent;
  }
  if (!sent) sent = await WhatsAppService.sendInteractiveButtons(phone, { body, buttons });
  await FeatureIntro.markVideoShown(session.user_id, FEATURE_KEY, { incrementIntroCount: Boolean(videoSent) });

  logEvent('transcript_quiz.offered', {
    coachingSessionId, quizId, userId: session.user_id, subject: digest.subject, language, teacherLang,
    withVideo: Boolean(videoSent), shownCount, sent: Boolean(sent), early: Boolean(payload.early),
  });
  // Counted whether or not WhatsApp took it: an offer that never arrived is a
  // failure to see, not an offer that never happened.
  Funnel.emit('offer_made', {
    quiz_id: quizId, teacher_id: session.user_id, source: 'transcript',
    channel: Funnel.channelOf(payload.source || 'offer'), delivered: Boolean(sent),
  });
  return { ok: true, quizId };
}

// ─── 3. The buttons (on the web service) ─────────────────────────────────────

/**
 * The teacher's language when the quiz row is gone: there is nothing to join
 * on, so the teacher is looked up by the number they just tapped from.
 * Without this the one surface a teacher meets when an offer has expired
 * answers in the floor language rather than theirs.
 */
async function languageByPhone(phone) {
  const { data } = await supabase.from('users')
    .select('preferred_language').eq('phone_number', phone).maybeSingle();
  return teacherLanguageFor({ preferredLanguage: data?.preferred_language });
}

async function teacherFor(quiz) {
  const { data } = await supabase.from('users')
    .select('id, phone_number, preferred_language')
    .eq('id', quiz.teacher_id).maybeSingle();
  return data || {};
}

/**
 * @param {string} buttonId  tq_yes_<quizId> | tq_no_<quizId>
 * @param {string} phone
 * @param {{messageId?: string, auto?: boolean, page?: boolean}} [opts]  the wamid of the teacher's tap — a
 *   'Not now' is answered with a free reaction on it rather than a billed text; `auto` (quiz_offer_auto, no tap)
 *   skips the language ask and writes the rule language; `page` (report-page-quiz.js) marks the ask on the row for
 *   the page to show as two buttons, and sends nothing.
 */
async function handleOfferButton(buttonId, phone, opts = {}) {
  const api = module.exports;
  const m = BUTTON_RX.exec(buttonId || '');
  if (!m) return false;
  const yes = m[1] === 'yes';
  const quizId = m[2];
  const page = opts.page === true;

  const { data: quiz } = await supabase.from('quizzes')
    .select('id, teacher_id, status, language, subject, topic, meta, coaching_session_id')
    .eq('id', quizId).maybeSingle();
  if (!quiz) {
    if (page) return true;
    await WhatsAppService.sendMessage(phone, resolveUx('tqOfferExpired', { language: await api.languageByPhone(phone) }));
    return true;
  }
  // FX7 (bd-w2daa.31): a 'Not now' on a live offer is answered by 👌 alone (tqDeclined only if the
  // reaction cannot go) — settle the turn before the teacher read and the decline write.
  if (!yes) require('../inbound-typing').nothingComing({ reason: 'tq_offer_declined' });
  const teacher = await teacherFor(quiz);
  const lang = teacherLanguageFor({ preferredLanguage: teacher.preferred_language });
  // These buttons only ever ride the coaching offer, so the stream is transcript.
  Funnel.emit('offer_answered', {
    quiz_id: quizId, teacher_id: quiz.teacher_id, source: 'transcript',
    channel: Funnel.channelOf(quiz.meta && quiz.meta.source), choice: yes ? 'yes' : 'no',
  });

  if (!yes) {
    const { data: flipped } = await supabase.from('quizzes')
      .update({ status: 'declined', meta: { ...(quiz.meta || {}), step: 'declined', declined_at: new Date().toISOString() } })
      .eq('id', quizId).eq('status', 'offered').select('id');
    logEvent('transcript_quiz.declined', { quizId, userId: quiz.teacher_id, flipped: Boolean(flipped && flipped.length) });
    // The offer she declined already ends with "you can make one for any lesson
    // anytime by sending /quiz" — tqDeclined said it a second time, as a billed
    // message. A free 👌 ("noted, fine") on her own tap acknowledges it — not 👍,
    // which the webhook puts on every message and so answers nothing (FX1,
    // bd-w2daa.22); ours replaces it. With no message id to react to, or the
    // reaction refused, the text still goes: the decline is never met with silence.
    const reacted = opts.messageId
      ? await WhatsAppService.sendReaction(phone, opts.messageId, '👌', { soleAck: true }).catch(() => false)
      : false;
    if (!reacted) {
      await WhatsAppService.sendMessage(phone, resolveUx('tqDeclined', { language: lang }));
    }
    return true;
  }

  // The rule language is what the teacher would have been handed silently in
  // round 1. It is now the first button, not the decision.
  const ruleLanguage = quiz.language || quizLanguageFor(quiz.subject, null);

  // quiz_offer_auto: no ask at all, so the rule language is written (the language ask would be a tap gating the link).
  if (!opts.auto && needsLanguageAsk(quiz.subject)) {
    // The row stays 'offered' until they answer, so an unanswered ask expires
    // exactly as an unanswered offer does.
    const { data: marked } = await supabase.from('quizzes')
      .update({
        meta: {
          ...(quiz.meta || {}), step: 'awaiting_language', awaiting_language: true,
          accepted_at: new Date().toISOString(), asked_language_at: new Date().toISOString(),
        },
      })
      .eq('id', quizId).eq('status', 'offered').select('id');
    if (!marked || !marked.length) return page ? true : api.tellAlready(phone, quiz, lang);
    if (page) {
      logEvent('transcript_quiz.language_asked', { quizId, userId: quiz.teacher_id, ruleLanguage, from: 'page' });
      return true;
    }
    await api.sendLanguageAsk(quizId, phone, lang, ruleLanguage, {
      digest: quiz.meta && quiz.meta.digest, subject: quiz.subject,
    });
    logEvent('transcript_quiz.language_asked', { quizId, userId: quiz.teacher_id, ruleLanguage, from: 'offer' });
    return true;
  }

  return api.startGenerating({ quizId, quiz, phone, teacherLang: lang, language: ruleLanguage, source: page ? 'page' : 'offer', page });
}

/**
 * "Make a quiz" on the coaching report template (closed-window-offer.js): payload `tqr_<coachingSessionId>`.
 * The tap is the yes. Only the teacher the session belongs to is answered; any other number is logged and left.
 * @returns {Promise<boolean>} true when the payload was ours (handled, whatever the outcome)
 */
async function handleReportQuizTap(payload, phone) {
  const coachingSessionId = ClosedWindow.matchReportQuizTap({ payload });
  if (!coachingSessionId) return false;
  const { data: session } = await supabase.from('coaching_sessions')
    .select('id, user_id, users!inner(phone_number)').eq('id', coachingSessionId).maybeSingle();
  const owner = session && session.users && String(session.users.phone_number || '').replace(/\D/g, '');
  if (!owner || owner !== String(phone || '').replace(/\D/g, '')) {
    logEvent('transcript_quiz.report_tap', { coachingSessionId, outcome: 'not_owner' });
    return true;
  }
  logEvent('transcript_quiz.report_tap', { coachingSessionId, outcome: 'accepted' });
  const out = await module.exports.processOffer(coachingSessionId, { phone, accepted: true, source: 'offer' });
  if (out && out.skipped && !out.quizId && !out.answered) {
    // Refused before any row (not finished, too short): the teacher still hears something true.
    await WhatsAppService.sendMessage(phone, resolveUx('tqOfferExpired', { language: await module.exports.languageByPhone(phone) }));
  }
  return true;
}

/**
 * A tap for a session whose quiz row already exists and is not held: answer for the row's real state. `page`: the
 * page shows that state itself, so nothing is sent (a live offer is still taken, silently).
 */
async function answerTapOnExisting({ coachingSessionId, phone, page = false }) {
  const { data: quiz } = await supabase.from('quizzes')
    .select('id, teacher_id, status, language, subject, topic, meta, coaching_session_id')
    .eq('coaching_session_id', coachingSessionId).eq('quiz_source', 'transcript').maybeSingle();
  if (quiz && quiz.status === 'offered') {
    await module.exports.handleOfferButton(`${OFFER_YES}${quiz.id}`, phone, page ? { page: true } : {});
    return { answered: 'offered', quizId: quiz.id };
  }
  if (page) return { answered: (quiz && quiz.status) || 'none', quizId: quiz ? quiz.id : null };
  if (quiz && ['generating', 'ready', 'sent', 'report_sent'].includes(quiz.status)) {
    const lang = teacherLanguageFor({ preferredLanguage: (await teacherFor(quiz)).preferred_language });
    await module.exports.tellAlready(phone, quiz, lang);
    return { answered: quiz.status, quizId: quiz.id };
  }
  // declined / skipped for another reason / failed: /quiz can make it from this lesson; say so in its words.
  await WhatsAppService.sendMessage(phone, resolveUx('tqOfferExpired', { language: await module.exports.languageByPhone(phone) }));
  return { answered: (quiz && quiz.status) || 'none', quizId: quiz ? quiz.id : null };
}

/** Tapped twice, or already sent. Never a second generation. */
async function tellAlready(phone, quiz, lang) {
  const done = ['sent', 'report_sent', 'ready'].includes(quiz.status);
  await WhatsAppService.sendMessage(phone, resolveUx(done ? 'tqAlreadySent' : 'tqAlreadyMaking', { language: lang }));
  return true;
}

/**
 * The ask itself — shared with /quiz and the lesson-plan offer, which reach the
 * same decision. `lesson` ({digest, subject}) is what its examples of English
 * terms are taken from; a caller that knows neither gets an ask naming none,
 * never another subject's.
 */
async function sendLanguageAsk(quizId, phone, teacherLang, ruleLanguage, lesson = {}) {
  await WhatsAppService.sendInteractiveButtons(phone, {
    body: languageAskBody(lesson, teacherLang),
    buttons: languageAskButtons(quizId, ruleLanguage),
  });
}

/**
 * offered → generating, once, with the language that will be written. The
 * atomic status filter is what makes a double tap a no-op. `page`: made in the
 * report's page (report-page-quiz.js), so the generate job's phone is
 * PAGE_NO_SEND and the teacher is sent nothing; the page shows each step.
 */
async function startGenerating({ quizId, quiz, phone, teacherLang, language, source, page = false }) {
  const api = module.exports;
  // The label follows the language the teacher CHOSE, not the rule language the
  // offer was written under: an Urdu-taught maths lesson quizzed in English is
  // labelled "Least Common Multiple (LCM)", not "ایل سی ایم", on the row, in the
  // student message and in every later /quiz listing. A row without a digest
  // (legacy) keeps the label it has.
  const topic = topicFor(quiz.meta && quiz.meta.digest, language) || quiz.topic || 'Lesson';
  // An LP-born quiz reaches here with no digest yet (the author digests the
  // planned lesson first), so its next step is the digest, not the author.
  const next = quiz.meta && quiz.meta.digest ? 'author' : 'digest';
  const { data: flipped } = await supabase.from('quizzes')
    .update({
      status: 'generating', language, topic,
      meta: { ...(quiz.meta || {}), step: next, awaiting_language: false, language_choice: language, accepted_at: new Date().toISOString() },
    })
    .eq('id', quizId).eq('status', 'offered').select('id');
  if (!flipped || !flipped.length) return page ? true : api.tellAlready(phone, quiz, teacherLang);

  // Committed: the ONE accepted for a quiz whose yes had to wait for its
  // language (the coaching offer, /quiz, the lesson-plan offer all land here).
  Funnel.emit('accepted', {
    quiz_id: quizId, teacher_id: quiz.teacher_id, nudge_id: quiz.meta && quiz.meta.nudge_id,
    source: quiz.quiz_source || 'transcript', channel: Funnel.channelOf(quiz.meta && quiz.meta.source),
  });

  if (isPlanQuiz(quiz.quiz_source)) {
    // The ask on the 15:00 LP offer (lp-quiz-offer): queued and announced by
    // the same step a yes with no ask goes through.
    await api.queueLpQuiz({ quizId, nudgeId: quiz.meta && quiz.meta.nudge_id, phone, language: teacherLang });
    logEvent('transcript_quiz.accepted', { quizId, userId: quiz.teacher_id, language, source, quiz_source: quiz.quiz_source });
    return true;
  }

  const SQSQueueService = require('../queue');
  const jobPhone = page ? require('./page-no-send').PAGE_NO_SEND : phone;
  await SQSQueueService.queueJob(quizId, 'quiz_generate', { quizId, phone: jobPhone, language: teacherLang }, { delaySeconds: 0 });
  if (!page) await WhatsAppService.sendMessage(phone, resolveUx('tqMaking', { language: teacherLang }));
  logEvent('transcript_quiz.accepted', { quizId, userId: quiz.teacher_id, language, source });
  return true;
}

/**
 * Queue the author for an LP-born (lp_v8) quiz and tell the teacher it is
 * coming — or, when the queue refuses, fail the quiz and say so. The ONE place
 * an lp_v8 quiz is queued: lp-quiz-offer's yes on an Urdu or Islamiyat lesson
 * calls it, and so does startGenerating when the teacher answers the language
 * ask on any other lesson, so the two can never queue a different job.
 *
 * @returns {Promise<boolean>} true when the job was queued
 */
async function queueLpQuiz({ quizId, nudgeId, phone, language }) {
  const say = async (key) => {
    const ok = await WhatsAppService.sendMessage(phone, resolveUx(key, { language }));
    if (!ok) logToFile('❌ lp quiz offer: reply not delivered', { key }, 'error');
  };
  try {
    const SQSQueueService = require('../queue');
    await SQSQueueService.queueJob(quizId, 'quiz_generate', { quizId, phone, source: 'lp_offer' }, { delaySeconds: 0 });
  } catch (err) {
    logToFile('❌ lp quiz offer: quiz_generate could not be queued', { quizId, nudgeId, error: err.message }, 'error');
    // MERGED into the row's meta, never a fresh object: the lessons, the class
    // and the lesson date are what the quiz is written from and dated by. A
    // failure that replaced them left a row /quiz could not date and nobody
    // could ever make again.
    const { data: current, error: readErr } = await supabase.from('quizzes')
      .select('meta, quiz_source').eq('id', quizId).maybeSingle();
    if (readErr) {
      logToFile('❌ lp quiz offer: could not read the quiz before marking it failed', { quizId, error: readErr.message }, 'error');
    }
    const meta = (current && current.meta) || {};
    const failedMeta = {
      ...meta,
      step: 'failed',
      error: 'queue_failed',
      error_detail: `queue: ${err.message}`,
      source: meta.source || 'lp_offer',
      nudge_id: meta.nudge_id || nudgeId || null,
      failed_at: new Date().toISOString(),
    };
    const { error } = await supabase.from('quizzes')
      .update({ status: 'failed', meta: failedMeta })
      .eq('id', quizId);
    if (error) logToFile('❌ lp quiz offer: could not mark the quiz failed', { quizId, error: error.message }, 'error');
    Funnel.emit('generation_failed', {
      // lp_v8 or lp612 — both are queued here; the row says which.
      quiz_id: quizId, nudge_id: meta.nudge_id || nudgeId, source: (current && current.quiz_source) || LP_V8,
      channel: Funnel.channelOf(meta.source || 'lp_offer'), reason: 'queue_failed',
    });
    // What can happen next, for whichever door this came in by: made again
    // from /quiz, or — when it cannot be — the offer's or the menu's own line
    // (quiz-sources startFailureCopyKey). A /quiz tap was once told "the next
    // lessons you plan will get a new offer".
    await say(failureCopyKey('queue_failed', (current && current.quiz_source) || LP_V8, { meta: failedMeta }));
    return false;
  }
  await say('lpQuizMaking');
  return true;
}

/**
 * "Make it again" on a FAILED lp_v8 quiz (the /quiz Flow). failed → generating,
 * once, then the same queue step every lp_v8 quiz goes through.
 *
 * Safe to re-queue: the generate step only runs a row in generating / ready /
 * offered, and every failure write it makes keeps `meta` (the lessons, the
 * class, the lesson date), so the remake reads what the first attempt read.
 * The atomic `status = failed` filter is what makes a double submit a no-op —
 * nothing below de-duplicates a quiz_generate job (its FIFO id is per call).
 * A digest the first attempt already wrote is kept, so a quiz that failed at
 * authoring goes straight back to authoring. The failure it replaces is kept as
 * `previous_error`; `error` is cleared so no surface reads a stale reason off a
 * row that is being made.
 *
 * @returns {Promise<boolean>} true when the remake was queued
 */
async function remakeLpQuiz({ quiz, phone, teacherLang, source = 'flow' }) {
  const api = module.exports;
  const meta = quiz.meta || {};
  // lpRemakeableQuiz: a source_missing row carries the surface's fresh source
  // check (`_sourceBack`, lp-source-check); a source_off row needs the 6-12
  // source on here.
  if (!isPlanQuiz(quiz.quiz_source) || !lpRemakeableQuiz(quiz)) {
    // A held subject is refused under its own reason, not the failure it first had.
    const reason = isPlanQuiz(quiz.quiz_source) && heldForReview(meta) ? HELD_REASON : failureReasonOf(meta);
    logEvent('transcript_quiz.remake_refused', { quizId: quiz.id, reason, remakes: meta.remakes || 0 });
    return false;
  }
  const { error: _error, error_detail: _detail, ...kept } = meta;
  const { data: flipped, error } = await supabase.from('quizzes')
    .update({
      status: 'generating',
      meta: {
        ...kept,
        step: kept.digest ? 'author' : 'digest',
        remakes: (Number(meta.remakes) || 0) + 1,
        previous_error: meta.error || null,
        remade_at: new Date().toISOString(),
        accepted_at: new Date().toISOString(),
        remake_source: source,
      },
    })
    .eq('id', quiz.id).eq('status', 'failed').select('id');
  if (error) {
    logToFile('❌ lp quiz remake: the failed row could not be claimed', { quizId: quiz.id, error: error.message }, 'error');
    return false;
  }
  if (!flipped || !flipped.length) {
    await api.tellAlready(phone, quiz, teacherLang);
    return false;
  }
  logEvent('transcript_quiz.remade', {
    quizId: quiz.id, userId: quiz.teacher_id, previousError: meta.error || null,
    remakes: (Number(meta.remakes) || 0) + 1, source, quiz_source: quiz.quiz_source,
  });
  Funnel.emit('accepted', {
    quiz_id: quiz.id, teacher_id: quiz.teacher_id, nudge_id: meta.nudge_id, source: quiz.quiz_source || LP_V8, channel: 'remake',
  });
  return api.queueLpQuiz({ quizId: quiz.id, nudgeId: meta.nudge_id, phone, language: teacherLang });
}

/**
 * The teacher's answer to the ask. The language they chose is written to
 * `quizzes.language` — the generate step reads that ahead of the subject
 * rule — and the same atomic flip guards a double tap. `opts.page`: picked on
 * the report's page (report-page-quiz.js), so nothing is sent.
 */
async function handleLanguageButton(buttonId, phone, user, opts = {}) {
  const page = opts.page === true;
  const api = module.exports;
  const m = LANGUAGE_RX.exec(buttonId || '');
  if (!m) return false;
  const language = m[1];
  const quizId = m[2];

  // quiz_source: the same ask answers an LP-born quiz, which startGenerating
  // hands back to the LP offer to queue.
  const { data: quiz } = await supabase.from('quizzes')
    .select('id, teacher_id, status, language, subject, topic, meta, coaching_session_id, quiz_source')
    .eq('id', quizId).maybeSingle();
  if (!quiz) {
    if (page) return true;
    await WhatsAppService.sendMessage(phone, resolveUx('tqOfferExpired', {
      language: user?.preferred_language ? teacherLanguageFor({ preferredLanguage: user.preferred_language }) : await api.languageByPhone(phone),
    }));
    return true;
  }
  const teacher = await teacherFor(quiz);
  const lang = teacherLanguageFor({ preferredLanguage: teacher.preferred_language || user?.preferred_language });
  logEvent('transcript_quiz.language_chosen', { quizId, userId: quiz.teacher_id, language });
  return api.startGenerating({ quizId, quiz, phone, teacherLang: lang, language, source: page ? 'page' : 'ask', page });
}

module.exports = {
  enabled, offerMode, subjectAllowed, alreadyOffered, introVideo, introVideoShows,
  scheduleOffer, triggerEarly, processOffer, handleOfferButton, handleLanguageButton, claimRow, languageByPhone,
  handleReportQuizTap, answerTapOnExisting, reportQuizButtonFor, quizEligibleSession,
  sendLanguageAsk, startGenerating, tellAlready, queueLpQuiz, remakeLpQuiz,
  OFFER_YES, OFFER_NO, MIN_TRANSCRIPT_CHARS, OFFER_DELAY_SECONDS, MIN_CONFIDENCE, MIN_SLOS, FEATURE_KEY, SESSION_SELECT,
};
