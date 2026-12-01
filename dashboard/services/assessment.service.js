/**
 * Assessment generator client — the portal's only route to making a paper.
 *
 * WHY THIS FILE HAS NO LOGIC IN IT
 * --------------------------------
 * Mirrors lp-catalogue.service.js, certificates.service.js and
 * training-rules.service.js. The portal's Assessment Generator tab has been
 * rendering a real form — grade, subject, page ranges, question types — against
 * a route that does not exist. Measured on production 2026-09-08:
 *
 *   GET  /api/portal/config              assessmentGenerator: true   ← tab ON
 *   POST /api/portal/assessment/generate 404                         ← no route
 *   GET  /api/portal/lesson-plans        401                         ← control
 *
 * The 404-against-401 is the proof: the routes are ABSENT, not merely
 * unauthenticated. They were razed with the old UG_EG generator and the
 * September rebuild went WhatsApp-Flow-only, while the flag that lights the tab
 * is shared between both surfaces and stayed on.
 *
 * The dead panel it replaces had already drifted from the bot in three ways —
 * MAX_COUNT = 20 against MAX_QUESTIONS = 25, its own hardcoded subject lists,
 * and UG_EG-era subject ids ('Eng', 'GenK') that no longer resolve. That is
 * what a second implementation costs, and it is why this module contains no
 * assessment rules at all: not the question cap, not the subject catalogue, not
 * which types a subject supports. It asks the bot and returns the answer.
 *
 * There is deliberately NO local fallback. A fallback is a second
 * implementation, which is the bug being removed. A test asserts this file
 * touches no assessment table.
 *
 * WHY HTTP RATHER THAN REQUIRING THE BOT'S CODE
 * ---------------------------------------------
 * bot/shared code resolves its dependencies from bot/node_modules, never from
 * dashboard/node_modules, so an in-process require works in a dev tree where
 * both installs exist and fails on the deployed service.
 *
 * IDENTITY STAYS HERE
 * -------------------
 * Every call takes `userId`, and the caller MUST read it from the session,
 * never from a request body. It is what makes a paper hers: the bot checks
 * ownership inside its query, so a paper belonging to someone else is
 * indistinguishable from one that does not exist.
 *
 * FAILURE POLICY
 * --------------
 * Reads THROW on a transport error, so the route can answer 5xx and the page
 * can say "we are broken" rather than "you have no papers". The two answers
 * that are NOT errors — a job still running, and an artifact that is not
 * available — come back as ordinary values, because the page has to draw
 * something different for each.
 */

const axios = require('axios');

/**
 * `userId` (the SESSION's teacher, never a request's) lets the bot give her her region's books
 * (bd-97daxo.4). Sent only when known, so a call without one is the body it always was.
 */
const who = (userId) => (userId ? { userId } : {});

// Generation itself is queued and polled, so no call here waits on a model.
const TIMEOUT_MS = 15_000;

function config() {
  return {
    baseUrl: (process.env.MAIN_BOT_URL || '').replace(/\/$/, ''),
    apiKey: process.env.INTERNAL_API_KEY || '',
  };
}

/**
 * `coded` is for create only. Its 400s and 409s carry an errorCode (and a 409 the
 * request already being made) that the app draws a specific screen for. Every
 * other path keeps the old contract: a 400 is a two-key message, and a 409 —
 * which no other bot route sends — is ours to answer as a 502.
 */
async function ask(path, body, { coded = false, timeout = TIMEOUT_MS } = {}) {
  const { baseUrl, apiKey } = config();
  if (!baseUrl || !apiKey) {
    throw new Error('Assessment API is not configured (MAIN_BOT_URL / INTERNAL_API_KEY)');
  }

  const res = await axios.post(`${baseUrl}/api/internal/assessment/${path}`, body, {
    headers: { 'x-api-key': apiKey, 'Content-Type': 'application/json' },
    timeout,
    // 400s carry a per-field message the teacher should see (an out-of-range
    // question count says which range). Letting axios throw on them would turn
    // a correctable mistake into "something went wrong". A 409 is the bot saying
    // a paper for this class is already being made.
    validateStatus: (s) => (s >= 200 && s < 300) || s === 400 || (coded && s === 409),
  });

  const data = res && res.data;
  // A 409 passes through only when it says what it is; an uncoded one stays ours (502).
  if (res.status === 400 || (coded && res.status === 409 && typeof data?.errorCode === 'string')) {
    const err = new Error(data?.error || 'That request was not valid.');
    err.userFacing = true;
    err.status = res.status;
    // The code lets the app say which real thing went wrong (PATTERN_OFF, ALREADY_GENERATING, …).
    if (coded && typeof data?.errorCode === 'string') err.errorCode = data.errorCode;
    if (coded && typeof data?.requestId === 'string') err.requestId = data.requestId;
    throw err;
  }
  if (!data || data.success !== true) {
    throw new Error(`Assessment API returned failure for ${path}`);
  }
  return data;
}

/**
 * Everything the form needs to draw itself: grades, and — once she has picked —
 * the subjects for that grade and the question types for that subject.
 *
 * `maxQuestions` comes from here rather than being known locally. That is the
 * whole point: the form cannot offer a number the validator will refuse.
 */
async function options({ grade = null, subject = null, userId = null } = {}) {
  return ask('options', { grade, subject, ...who(userId) });
}

/** The chapters of one book — full titles and the pages each covers. */
async function listChapters(grade, subject, userId = null) {
  const data = await ask('chapters', { grade, subject, ...who(userId) });
  return data.chapters || [];
}

/** One chapter's topics for the picker: [{ topicId, name, heading, headingOrder, sortOrder }]; [] when none loaded. */
async function listTopics(grade, subject, chapterNumber, userId = null) {
  const data = await ask('topics', { grade, subject, chapterNumber, ...who(userId) });
  return data.topics || [];
}

// A chapter read for the first time asks the model (cached after), so this one read may take a while.
const EXERCISES_TIMEOUT_MS = 120_000;

/** AG row 21: her chapters' own exercise questions; { enabled: false, chapters: [] } while the picker is off. */
async function listExercises(grade, subject, chapterNumbers, userId = null) {
  const data = await ask('exercises', { grade, subject, chapterNumbers, ...who(userId) }, { timeout: EXERCISES_TIMEOUT_MS });
  return { enabled: data.enabled === true, chapters: data.chapters || [] };
}

/**
 * Ask for a paper. Returns a requestId to poll on; the paper does not exist yet.
 *
 * `surface: 'portal'` is set bot-side, which is what makes the job build the
 * paper and message nobody. A portal request deliberately does NOT also arrive
 * on WhatsApp: we are usually outside the 24-hour window and would need a
 * template, so it would land sometimes and not others.
 */
async function create(spec) {
  const data = await ask('create', spec, { coded: true });
  return { requestId: data.requestId };
}

/**
 * Where a request has got to: queued | generating | ready | failed | not_found.
 *
 * "Not ready" is an ordinary value, not an error, so the page can tell STILL
 * WORKING from WE ARE BROKEN. A failure carries its code, so she can be told
 * which real thing went wrong rather than a generic apology.
 */
async function status(requestId, userId) {
  const data = await ask('status', { requestId, userId });
  return {
    status: data.status,
    paperId: data.paperId || null,
    errorCode: data.errorCode || null,
    // A board-pattern request also says which pattern and when it was asked for, so a reopened
    // request can show its chip and class card. A plain request carries neither, and neither key
    // is added: its body stays exactly as it was.
    ...(data.pattern ? { pattern: data.pattern } : {}),
    ...(data.created_at ? { created_at: data.created_at } : {}),
  };
}

/**
 * A time-limited link to a paper she owns, or null.
 *
 * null covers four situations the page treats identically: not hers, does not
 * exist, not finished, or an answer key whose location was never recorded
 * (every paper generated before V1.4.2 — the key may be in R2, but we never
 * wrote down where).
 */
async function download(paperId, userId, artifact = 'paper') {
  const data = await ask('download', { paperId, userId, artifact });
  if (!data.available) return null;
  return { url: data.url, filename: data.filename };
}

/** Her finished papers, newest first, filterable by grade and subject. */
async function listPapers(userId, { page = 1, pageSize = 10, grade = null, subject = null } = {}) {
  const data = await ask('papers', { userId, page, pageSize, grade, subject });
  return {
    papers: data.papers || [],
    total: data.total || 0,
    page: data.page || page,
    pageSize: data.pageSize || pageSize,
  };
}

async function askEdit(path, body, { timeout = TIMEOUT_MS, contentType = 'application/json' } = {}) {
  const { baseUrl, apiKey } = config();
  if (!baseUrl || !apiKey) {
    throw new Error('Assessment API is not configured (MAIN_BOT_URL / INTERNAL_API_KEY)');
  }
  const res = await axios.post(`${baseUrl}/api/internal/assessment/${path}`, body, {
    headers: { 'x-api-key': apiKey, 'Content-Type': contentType },
    timeout,
    validateStatus: () => true, // every bot answer is passed through; transport errors still throw
  });
  if (res.status >= 200 && res.status < 300 && res.data && res.data.success === true) return res.data;
  // Only a bot refusal that says what it is passes through. A 401 here is OUR key being wrong:
  // forwarding it would make the portal's 401 handler log the teacher out on every click.
  const coded = [400, 403, 404, 409, 502].includes(res.status) && res.data && typeof res.data === 'object' && typeof res.data.code === 'string';
  if (coded) {
    const err = new Error(res.data.error || res.data.code);
    err.status = res.status;
    err.body = res.data;
    throw err;
  }
  const err = new Error(`Assessment edit ${path} failed (${res.status})`);
  err.status = 502;
  err.body = { success: false, code: 'UNREACHABLE', error: 'We could not reach the paper service.' };
  throw err;
}

/** Rendering a version takes two PDFs; measured in Task 0 of bd-hb8qs. */
const SAVE_TIMEOUT_MS = 45_000;

const viewPaper = (paperId, userId) => askEdit('paper/view', { paperId, userId });
const editVersions = (paperId, userId) => askEdit('edit/versions', { paperId, userId });
const editQuestions = (paperId, userId) => askEdit('edit/questions', { paperId, userId });
const editAddKinds = (paperId, userId) => askEdit('edit/add-kinds', { paperId, userId });
const editValidate = ({ paperId, userId, id = null, kind = null, edit = {} }) => askEdit('edit/validate', { paperId, userId, id, kind, edit });
const editSave = ({ parentId, userId, changes }) => askEdit('edit/save', { parentId, userId, changes }, { timeout: SAVE_TIMEOUT_MS });
// bd-ylyr8f: her photo goes as its own bytes, never JSON (the bot's JSON parser stops at 100 KB).
const editPicture = ({ paperId, userId, buffer, contentType }) => askEdit(
  `edit/picture?userId=${encodeURIComponent(userId)}&paperId=${encodeURIComponent(paperId)}`,
  buffer, { contentType },
);

module.exports = { options, listChapters, listTopics, listExercises, create, status, download, listPapers, viewPaper, editVersions, editQuestions, editAddKinds, editValidate, editSave, editPicture };
