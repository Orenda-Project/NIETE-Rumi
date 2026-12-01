/**
 * Portal-coaching client — the portal's only route to starting a classroom
 * analysis from an upload, and to answering its reflective question (bd-lfzoz).
 *
 * WHY THIS FILE HAS NO LOGIC IN IT
 * --------------------------------
 * Mirrors certificates.service.js. The portal knows one thing: who is logged
 * in. Which keys a teacher may upload to, what a coaching_sessions row must
 * look like, how the job is queued and how a reflective answer is processed all
 * belong to the bot (bot/shared/services/coaching/portal-coaching.service.js).
 *
 * WHY HTTP RATHER THAN REQUIRING THE BOT'S CODE
 * ---------------------------------------------
 * Module resolution forces it. The queue driver requires aws-sdk v2 and the
 * reflection engine requires supabase-js, axios and openai from bot/; on the
 * portal service those resolve against bot/node_modules and the repo root,
 * never dashboard/node_modules, so the require works in a dev tree and throws
 * on the deployed service (tests/portal/portal-reaches-bot-modules.test.js).
 *
 * IDENTITY STAYS HERE
 * -------------------
 * Callers pass the userId read from the SESSION. The bot checks every key and
 * row against it. Never hand this client a user id that came off a request.
 *
 * FAILURE POLICY
 * --------------
 * A 4xx from the bot is an ANSWER (not hers, not ready, already analysing…)
 * and is returned as { httpStatus, body } for the route to relay. Anything else
 * — unconfigured, unreachable, a 5xx — THROWS, so the route answers 502 and the
 * browser can never read a failed start as "analysing".
 */

const axios = require('axios');

// The reflection call runs the acknowledgement model before it answers.
const TIMEOUT_MS = 45_000;
// bd-eygg2f — a spoken answer is transcribed first (Soniox, with its fallbacks), then acknowledged.
const REFLECTION_TIMEOUT_MS = 90_000;

function config() {
  return {
    baseUrl: (process.env.MAIN_BOT_URL || '').replace(/\/$/, ''),
    apiKey: process.env.INTERNAL_API_KEY || '',
  };
}

/**
 * bd-tfya0m (queue #205) — the bot could not be reached (its connection reset or refused, as while it restarts for a
 * deploy) or its proxy answered 502/503/504. Production 19 Nov: a coach's debrief guide came back 502 at 10 s while the
 * bot restarted (server started 13:48:58 UTC; the 502 at 13:49:15). A timeout is NOT one of these: the request may
 * still be running on the bot.
 */
const UNREACHED_CODES = new Set(['ECONNRESET', 'ECONNREFUSED', 'EPIPE', 'ENOTFOUND', 'EAI_AGAIN']);
function unreached(err) {
  if (!err) return false;
  if (err.code && UNREACHED_CODES.has(err.code)) return true;
  const status = err.response && err.response.status;
  return status === 502 || status === 503 || status === 504;
}

let RETRY_WAIT_MS = 3_000;
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });

/**
 * One more ask after RETRY_WAIT_MS when the bot was not reached. ONLY for asks that are safe to repeat (the bot keeps
 * the answer, or a repeat returns the same one) — never a send.
 */
async function postAgainIfUnreached(path, body, timeoutMs) {
  try {
    return await post(path, body, timeoutMs);
  } catch (err) {
    if (!unreached(err)) throw err;
    await pause(RETRY_WAIT_MS);
    return post(path, body, timeoutMs);
  }
}

async function post(path, body, timeoutMs = TIMEOUT_MS) {
  const { baseUrl, apiKey } = config();
  if (!baseUrl || !apiKey) {
    throw new Error('portal coaching API is not configured (MAIN_BOT_URL / INTERNAL_API_KEY)');
  }
  const res = await axios.post(`${baseUrl}/api/internal/coaching/${path}`, body, {
    headers: { 'x-api-key': apiKey, 'Content-Type': 'application/json' },
    timeout: timeoutMs,
    // 4xx are answers; let them through instead of throwing.
    validateStatus: (s) => s >= 200 && s < 500,
  });
  return { httpStatus: res.status, body: res.data || {} };
}

/** @param {{userId, filename, sizeBytes, kind}} args */
function presignUpload({ userId, filename, sizeBytes, kind }) {
  return post('presign-upload', { userId, filename, sizeBytes, kind });
}

/**
 * bd-q261rec (queue #261) — a recording sent in pieces (bot portal-upload-pieces.service): begin (or pick up again with
 * `key`), sign the pieces still to send, join them into the one key the start reads.
 */
// All three are safe to ask again (a repeat returns the same answer; a second join answers `already`).
function piecesBegin({ userId, filename, sizeBytes, pieceBytes, key }) {
  return postAgainIfUnreached('pieces-begin', { userId, filename, sizeBytes, pieceBytes, key });
}
function piecesSign({ userId, key, pieces, attempt }) {
  return postAgainIfUnreached('pieces-sign', { userId, key, pieces, attempt });
}
/** A join reads every piece back from R2 and writes the whole file: a 40 MB recording can take a while. */
const PIECES_JOIN_TIMEOUT_MS = 120_000;
function piecesJoin({ userId, key, sizeBytes, pieceBytes, digests }) {
  return postAgainIfUnreached('pieces-join', { userId, key, sizeBytes, pieceBytes, digests }, PIECES_JOIN_TIMEOUT_MS);
}

/**
 * @param {{userId, key, lessonPlanKey, photoKeys, lessonPlan, teacherClass, liveMoves}} args
 *   teacherClass (bd-fmf24g.9): { grade, subject, subjectKey? } — the class she picked in the app
 *   liveMoves (bd-v0toag.31): what the live screen saw; the bot validates it
 *   saveForLater (bd-bmc9a0.2): she tapped "Save recording" (ICT IAB row 31)
 *   lessonPlan (bd-5rz1v): a library pick — { assetId } | { lessonId } | { segmentId, lang }
 */
function startSession({ userId, key, lessonPlanKey, photoKeys, lessonPlan, teacherClass, liveMoves, saveForLater }) {
  return post('start', {
    userId, key, lessonPlanKey, photoKeys, lessonPlan, teacherClass, liveMoves,
    // bd-bmc9a0.2 — "Save recording" (ICT IAB row 31); only ever true.
    ...(saveForLater === true ? { saveForLater: true } : {}),
  });
}

/** @param {{userId, coachingSessionId, answer?, audioKey?}} args — audioKey: her spoken answer (bd-eygg2f) */
function submitReflection({ userId, coachingSessionId, answer, audioKey }) {
  return post('reflection', { userId, coachingSessionId, answer, audioKey }, REFLECTION_TIMEOUT_MS);
}

/** bd-aqotzx — her answer when the recording did not sound like a class. @param {{userId, coachingSessionId, answer}} args */
function answerClassCheck({ userId, coachingSessionId, answer }) {
  return post('class-check', { userId, coachingSessionId, answer });
}

/** bd-c5reix — her classroom recordings sent on WhatsApp, kept for the app and not sent yet. @param {{userId}} args */
function pendingRecordings({ userId }) {
  return post('pending', { userId });
}
/** bd-c5reix — has she sent these bytes before? @param {{userId, sha256}} args */
function checkDuplicate({ userId, sha256 }) {
  return post('check-duplicate', { userId, sha256 });
}
/** bd-5rz1v — her recent plans, from the WhatsApp list's source. @param {{userId}} args */
function recentPlans({ userId }) {
  return post('recent-plans', { userId });
}

// ── bd-5rz1v.6: a COACH's /observe observation, run from the portal ─────────
// Same rules: `userId` is the coach from the SESSION; the bot checks the rest.

// The debrief guide is one model call on its first open (the WhatsApp path's).
const GUIDE_TIMEOUT_MS = 100_000;

/** @param {{userId, teacherExtId, schoolExtId, key, lessonPlanKey, photoKeys, lessonPlan, lesson, notes}} args */
function startObservation({ userId, teacherExtId, schoolExtId, key, lessonPlanKey, photoKeys, lessonPlan, lesson, notes }) {
  return post('observe/start', { userId, teacherExtId, schoolExtId, key, lessonPlanKey, photoKeys, lessonPlan, lesson, notes });
}
/** bd-ra8xu.40 — whether Check and send asks the lesson's class (and subject): FDE's switch for this coach. */
function observeLessonQuestion({ userId }) { return post('observe/lesson-question', { userId }); }
/** HER recent plans — for the teacher being observed. */
function observeRecentPlans({ userId, teacherExtId, schoolExtId }) {
  return post('observe/recent-plans', { userId, teacherExtId, schoolExtId });
}
function listObservations({ userId }) { return post('observe/list', { userId }); }
function observationView({ userId, coachingSessionId }) { return post('observe/view', { userId, coachingSessionId }); }
function getObservationDraft({ userId, coachingSessionId }) { return post('observe/draft', { userId, coachingSessionId }); }
// bd-ra8xu.40 — `submit` (true only) submits an FDE (obs612) visit's form; a FICO save posts what it always posted.
// bd-o15qnr.32 — `evidenceReview` (the v7 form's evidence option B) posts as evidence_review only when given.
function saveObservationDraft({ userId, coachingSessionId, edits, submit, evidenceReview }) {
  return post('observe/draft/save', {
    userId, coachingSessionId, edits, ...(submit === true ? { submit: true } : {}),
    ...(evidenceReview ? { evidence_review: evidenceReview } : {}),
  });
}
// bd-tfya0m: the guide is built once and kept on the observation (an ask while it is written shares that write), so
// a guide ask that never reached the bot is asked once more.
function observationTalkGuide({ userId, coachingSessionId }) {
  return postAgainIfUnreached('observe/talk/guide', { userId, coachingSessionId }, GUIDE_TIMEOUT_MS);
}
function startObservationTalk({ userId, coachingSessionId, key }) {
  return post('observe/talk/start', { userId, coachingSessionId, key });
}
function retryObservationTalk({ userId, coachingSessionId }) { return post('observe/talk/retry', { userId, coachingSessionId }); }
function previewObservationReport({ userId, coachingSessionId }) {
  return post('observe/report/preview', { userId, coachingSessionId });
}
// bd-r2uzg1.23.12 (call 28): note / noteReason only when she sent them (an older app sends neither).
function sendObservationReport({ userId, coachingSessionId, note, noteReason }) {
  return post('observe/report/send', {
    userId, coachingSessionId,
    ...(typeof note === 'string' ? { note } : {}), ...(typeof noteReason === 'string' ? { noteReason } : {}),
  });
}

// ── bd-v0toag.31: live moves while she records. Same rules: `userId` from the SESSION. ──
function liveEligible({ userId }) { return post('live/eligible', { userId }); }
function liveCard({ userId, lessonId }) { return post('live/card', { userId, lessonId }); }
function liveKey({ userId, liveId }) { return post('live/key', { userId, liveId }); }
function liveDetect({ userId, liveId, lessonId, window, unticked }) {
  return post('live/detect', { userId, liveId, lessonId, window, unticked });
}
function liveEnd({ userId, liveId, drops, bytesSent }) { return post('live/end', { userId, liveId, drops, bytesSent }); }
function liveTaps({ userId, coachingSessionId, taps }) { return post('live/taps', { userId, coachingSessionId, taps }); }

module.exports = {
  PIECES_JOIN_TIMEOUT_MS, presignUpload, piecesBegin, piecesSign, piecesJoin, startSession, submitReflection, answerClassCheck, recentPlans,
  pendingRecordings, checkDuplicate, // bd-c5reix
  startObservation, observeLessonQuestion, observeRecentPlans, listObservations, observationView, getObservationDraft,
  saveObservationDraft, observationTalkGuide, startObservationTalk, retryObservationTalk,
  previewObservationReport, sendObservationReport,
  liveEligible, liveCard, liveKey, liveDetect, liveEnd, liveTaps,
  // Tests: the wait before the one more ask (bd-tfya0m).
  _setRetryWaitMs: (ms) => { RETRY_WAIT_MS = ms; },
};
