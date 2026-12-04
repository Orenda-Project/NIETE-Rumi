/**
 * Coaching Feedback Service — post-session "Was this useful?" micro-survey.
 *
 * WHY THIS EXISTS. Roughly 2,800 coaching reports have been delivered and we hold zero
 * satisfaction ratings and zero written feedback. Every scoring change we make is judged on
 * internal arithmetic; nothing tells us whether the teacher found the thing useful. This is the
 * cheapest instrument that answers that, and it is deliberately two taps and one optional line.
 *
 * SHAPE. Mirrors the lesson-plan survey on purpose — same 2-button prompt, same
 * ask-a-reason-only-on-👎 rule, same Redis window that intercepts the teacher's next text
 * message. A teacher who has used one recognises the other.
 *
 * THREE THINGS ARE SPECIFIC TO COACHING:
 *   1. It fires once the report AND voice debrief have both been delivered — straight after
 *      the audio, before the session-complete line and the commitment question (report-
 *      generator sends it inline; DC feedback, 2026-09-23). Asking earlier would rate a
 *      half-finished thing.
 *   2. It writes onto the `coaching_quality_metrics` row that already exists for the session
 *      (`user_satisfaction_rating`, `user_feedback`), so the answer is traceable straight back
 *      to the coaching session and its transcript, scores and report. No new table.
 *   3. A session with no metrics row still gets asked, and the answer is still stored — the row
 *      is created on demand rather than the feedback being dropped.
 *
 * RATING CONVENTION. `user_satisfaction_rating` is an INTEGER column. This survey is a binary
 * thumb, not a Likert scale: 1 = 👍, 0 = 👎. It is written down here because the column name
 * invites the wrong assumption, and any later analysis must not average these as if they were
 * points out of five.
 */

const supabase = require('../../config/supabase');
const redisService = require('../cache/railway-redis.service');
const WhatsAppService = require('../whatsapp.service');
const { logToFile } = require('../../utils/logger');
const { clampLanguage, resolveUx } = require('../../config/ux-strings');
const { logEvent } = require('../../utils/structured-logger');
const { groupFor } = require('./ab-v10-arms');

// Default delay for scheduleFeedbackPrompt. The coaching report no longer uses it — the
// survey is sent inline right after the voice debrief — but the scheduler stays available.
const FEEDBACK_DELAY_MS = 90 * 1000;
const REASON_WINDOW_SECS = 600; // 10 minutes to answer "what could we do better?"
const REDIS_REASON_KEY = (userId) => `coaching_feedback_pending:${userId}`;

// coaching_fb_yes_<uuid> / coaching_fb_no_<uuid>
const BUTTON_RX = /^coaching_fb_(yes|no)_([0-9a-fA-F-]{36})$/;

const RATING_UP = 1;
const RATING_DOWN = 0;

// Every teacher-facing string in this file comes from the ONE catalog. No inline per-language
// map, no ternary, and no English floor of its own — those are how the two-language set diverges
// between surfaces, and the cap audit measures the catalog, not scattered literals.
const ux = (key, language) => resolveUx(key, { language });

// Meta bill cut FX4 (bd-w2daa.26) — the thank-yous are a free 🙏 on her own message, as the
// lesson-plan survey's are (FX1): "Thanks — glad it was useful." and the reason thank-you carried
// nothing she had not just said, and each was a billed message. No wamid, or the reaction not sent
// → the original text in her language, never silence. The 👎 "What could we do better?" ASKS
// something, so it stays a text.
const THANKS_REACTION = '🙏';

async function _thank(phone, messageId, key, language, what) {
  const { reactOrSay } = require('./ack-reaction');
  return reactOrSay({
    to: phone, messageId, emoji: THANKS_REACTION, what,
    text: async () => ux(key, typeof language === 'function' ? await language() : language),
  });
}

/**
 * The teacher's own language, preferred over anything the caller guessed.
 * Never throws: a survey is not worth failing a session over.
 */
async function _resolveLanguage(userId, contextLanguage) {
  // No English floor here: clampLanguage owns the fallback, and a second floor in a caller is
  // how a surface quietly stops honouring a teacher's stored preference.
  let lang = contextLanguage;
  try {
    const { data } = await supabase
      .from('users')
      .select('preferred_language')
      .eq('id', userId)
      .maybeSingle();
    if (data && data.preferred_language) lang = data.preferred_language;
  } catch (_) { /* fall through to the caller's language, then English */ }
  // One clamp for the whole bot — never an inline en/ur ternary. A second clamp is how the
  // two-language set silently diverges between surfaces.
  return clampLanguage(lang);
}

/**
 * Write onto the session's existing metrics row; create one if the session never got a row
 * (a failed metrics insert must not cost us the teacher's answer).
 */
async function _writeMetrics(coachingSessionId, patch) {
  try {
    // limit(1), not maybeSingle(): on a session with two rows maybeSingle errors with no data, which used to
    // insert a third (bd-v0toag.80). Supabase returns failures as { error }, so each one is checked.
    const { data: existing, error: readError } = await supabase.from('coaching_quality_metrics')
      .select('id').eq('coaching_session_id', coachingSessionId).limit(1);
    if (readError) throw new Error(readError.message);
    const { error } = existing && existing.length
      ? await supabase.from('coaching_quality_metrics').update(patch).eq('coaching_session_id', coachingSessionId)
      : await supabase.from('coaching_quality_metrics')
        .insert({ coaching_session_id: coachingSessionId, created_at: new Date().toISOString(), ...patch });
    if (error) throw new Error(error.message);
    return true;
  } catch (err) {
    logToFile('Coaching Feedback: metrics write failed', { coachingSessionId, error: err.message });
    return false;
  }
}

// ─── 1. Scheduler ─────────────────────────────────────────────────────────

/**
 * Schedule the survey to go out `delayMs` after the session settles.
 * Non-blocking, and never throws into the coaching pipeline.
 *
 * @param {object}  opts
 * @param {string}  opts.coachingSessionId
 * @param {string}  opts.userId
 * @param {string}  opts.phone
 * @param {string} [opts.language]
 * @param {number} [opts.delayMs]
 */
function scheduleFeedbackPrompt(opts) {
  const { coachingSessionId, userId, phone, language, delayMs = FEEDBACK_DELAY_MS } = opts || {};

  if (!coachingSessionId || !userId || !phone) {
    logToFile('Coaching Feedback: schedule skipped, missing field', {
      coachingSessionId, userId, phone,
    });
    return;
  }

  logToFile('Coaching Feedback: scheduled', { coachingSessionId, userId, delayMs });

  setTimeout(() => {
    sendFeedbackPrompt({ coachingSessionId, userId, phone, language }).catch((err) => {
      logToFile('Coaching Feedback: sendFeedbackPrompt threw', {
        coachingSessionId, error: err.message,
      });
    });
  }, delayMs);
}

// ─── 2. Send the prompt ───────────────────────────────────────────────────

async function sendFeedbackPrompt({ coachingSessionId, userId, phone, language }) {
  const lang = await _resolveLanguage(userId, language);
  const sent = await WhatsAppService.sendInteractiveButtons(phone, {
    body: ux('coachingSurveyAsk', lang),
    buttons: [
      { id: `coaching_fb_yes_${coachingSessionId}`, title: ux('coachingSurveyYesButton', lang) },
      { id: `coaching_fb_no_${coachingSessionId}`, title: ux('coachingSurveyNoButton', lang) },
    ],
  });
  logToFile("Coaching Feedback: prompt sent", { coachingSessionId, userId, lang, sent });
  return sent;
}

/**
 * v10 coaching test (bd-v0toag.49): ask only a teacher in group A or B (today's WhatsApp report);
 * C and D answer on the report page. Switch off or school not drawn → nothing is sent.
 * Returns true when the question went out. Never throws into the report pipeline.
 */
async function askIfInTest({ coachingSessionId, userId, phone, language }) {
  try {
    if (!coachingSessionId || !userId || !phone) return false;
    const g = await groupFor(userId);
    if (!g || g.report !== 'today') return false;
    await sendFeedbackPrompt({ coachingSessionId, userId, phone, language });
    logEvent('coaching.useful.asked', { coachingSessionId, userId, group: g.group });
    return true;
  } catch (err) {
    logToFile('Coaching Feedback: ask failed (the report is unaffected)', { coachingSessionId, error: err.message });
    return false;
  }
}

/**
 * q377 / bd-vsel51: the link button to her dispute page (/cr/<token>/dispute), when report_dispute covers her.
 * True only when the button went out. Never throws.
 */
async function _sendDisputeLink({ phone, userId, coachingSessionId, language }) {
  try {
    if (!(await require('./report-dispute-switch').onFor(userId))) return false;
    const base = require('./report-link-token').reportLinkUrl({ sessionId: coachingSessionId, userId });
    if (!base) return false;
    const sent = await WhatsAppService.sendCtaUrl(phone, {
      body: ux('coachingDisputeAsk', language),
      buttonText: ux('coachingDisputeButton', language),
      url: `${base}/dispute`,
    });
    if (sent) logEvent('report_dispute.link_sent', { coachingSessionId, userId });
    return sent === true;
  } catch (err) {
    logToFile('Coaching Feedback: dispute link not sent (the one-line question follows)', { coachingSessionId, error: err.message });
    return false;
  }
}

// ─── 3. Button router entry ───────────────────────────────────────────────

/**
 * Handle a `coaching_fb_(yes|no)_<uuid>` tap.
 * @returns {Promise<boolean>} true if this handler owned the button.
 */
async function handleFeedbackButton(buttonId, phone, opts = {}) {
  const match = BUTTON_RX.exec(buttonId || '');
  if (!match) return false;

  const useful = match[1] === 'yes';
  const coachingSessionId = match[2];

  let userId = null;
  try {
    const { data: session } = await supabase
      .from('coaching_sessions')
      .select('id, user_id')
      .eq('id', coachingSessionId)
      .maybeSingle();
    if (session) userId = session.user_id;
  } catch (_) { /* fall through — we can still store the thumb */ }

  const language = await _resolveLanguage(userId, null);

  await _writeMetrics(coachingSessionId, {
    user_satisfaction_rating: useful ? RATING_UP : RATING_DOWN,
  });

  logToFile('Coaching Feedback: button tapped', { coachingSessionId, userId, useful });
  let group = null;
  try { const g = userId ? await groupFor(userId) : null; group = g ? g.group : null; } catch (_) { /* logged as null */ }
  logEvent('coaching.useful.answered', { coachingSessionId, userId, useful, group });

  // Transcript quiz: the survey is answered, so the quiz offer no longer has
  // to wait out its window — bring it forward. Idempotent with the delayed
  // job (one claim per session); best-effort, never blocks the survey.
  try {
    const TranscriptQuizOffer = require('../quiz/transcript-quiz-offer.service');
    await TranscriptQuizOffer.triggerEarly(coachingSessionId);
  } catch (tqErr) {
    logToFile('Coaching Feedback: transcript quiz early trigger failed (non-fatal)', {
      coachingSessionId, error: tqErr.message,
    });
  }

  if (useful) {
    await _thank(phone, opts && opts.messageId, 'coachingSurveyThanks', language, 'coaching_feedback_yes');
    return true;
  }

  // q377: behind report_dispute, "Not accurate" opens the detailed dispute page instead of the one-line question.
  // Any failure (switch read, no link, a refused send) falls through to today's question below.
  if (userId && await _sendDisputeLink({ phone, userId, coachingSessionId, language })) return true;

  // 👎 — open a short window so her next plain text is read as the answer to
  // "what could we do better?" rather than routed to the bot's normal intent handling.
  // A window that cannot be opened is logged, and the question still goes.
  if (userId) {
    try {
      await redisService.set(
        REDIS_REASON_KEY(userId),
        { coachingSessionId, promptedAt: Date.now() },
        REASON_WINDOW_SECS,
      );
    } catch (err) {
      logToFile('Coaching Feedback: reason window not opened', { coachingSessionId, error: err.message });
    }
  }
  await WhatsAppService.sendMessage(phone, ux('coachingSurveyAskReason', language));
  return true;
}

// ─── 4. The written reason ────────────────────────────────────────────────

/**
 * Called from the text-message handler BEFORE normal routing. If this teacher has an open
 * reason window, her message is the answer — store it and consume the message.
 *
 * @returns {Promise<boolean>} true if the message was consumed as feedback.
 */
async function handlePendingReason(userId, phone, text, opts = {}) {
  if (!userId || !text || !text.trim()) return false;

  let pending = null;
  try {
    pending = await redisService.get(REDIS_REASON_KEY(userId));
  } catch (_) { return false; }
  if (!pending || !pending.coachingSessionId) return false;

  // FX6 (bd-w2daa.28): this turn's answer is the 🙏 below (its text only if the reaction cannot go),
  // never a reply worth "typing…" — settle it now, before the writes.
  require('../inbound-typing').nothingComing({ reason: 'coaching_survey_reason' });

  await _writeMetrics(pending.coachingSessionId, { user_feedback: text.trim() });

  // delete(), not del(): railway-redis has no del(), and the swallowed TypeError left the window
  // open for 10 minutes — every text, a pasted lesson plan included, became a reason (bd-foiys).
  try { await redisService.delete(REDIS_REASON_KEY(userId)); } catch (_) { /* best effort */ }

  await _thank(phone, opts && opts.messageId, 'coachingSurveyReasonThanks',
    () => _resolveLanguage(userId, null), 'coaching_feedback_reason');
  logToFile('Coaching Feedback: reason recorded', {
    coachingSessionId: pending.coachingSessionId, userId, length: text.trim().length,
  });
  return true;
}

module.exports = {
  askIfInTest,
  scheduleFeedbackPrompt,
  sendFeedbackPrompt,
  handleFeedbackButton,
  handlePendingReason,
  FEEDBACK_DELAY_MS,
  REASON_WINDOW_SECS,
  REDIS_REASON_KEY,
};
