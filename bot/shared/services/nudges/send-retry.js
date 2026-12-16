'use strict';
/**
 * A scheduled ask whose send never reached Meta gets another try (bd-6jaq0i).
 *
 * 24 Nov 2026, 10:08–10:10Z: 102 of the day's 308 15:00 LP quiz offers failed with `connect ENETUNREACH` to
 * Meta's address. No request left the worker, so no teacher got anything, and each row was marked failed for good.
 * A send that never connected is safe to repeat: it goes back to `pending`, due RETRY_MIN later, at most
 * MAX_RETRIES times.
 *
 * 14 Dec 2026 (bd-ehz254.41): Meta itself was down. 310 sends came back 131000 "Something went wrong" (HTTP 500),
 * then #2 "Service temporarily unavailable" (is_transient: true), and every scheduled ask among them failed for good.
 * An answer that says "try later" (HTTP 5xx, or Meta's own is_transient flag) gets the same bounded retry. Any other
 * answer Meta gave (a 400 refusal, a closed window) is NOT retried: a 400 stays a 400.
 * Duplicate risk: a 5xx can in rare cases follow a message Meta did deliver; at most MAX_RETRIES extra copies, and
 * the buttons carry the row id, so a tap on any copy lands on the same row.
 *
 * Kill switches: NUDGE_NET_RETRY=off|false|0|no is the behaviour before bd-6jaq0i (fail at once);
 * NUDGE_META_RETRY=off stops only the outage retry (network misses still retry).
 * Pure: no I/O. The sweeper does the deferring; the handler decides whether to ask for it.
 */
const { onUnlessOff } = require('./flags');

const MAX_RETRIES = 2;
const RETRY_MIN = 10;
// Connection-level failures: the request never got an answer from Meta.
const UNREACHED = new Set(['ENETUNREACH', 'EHOSTUNREACH', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT',
  'ECONNABORTED', 'EAI_AGAIN', 'ENOTFOUND', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET']);

/** True only for an error with no HTTP answer and a connection-level code (axios `code`, or fetch's `cause.code`). */
function isUnreached(error) {
  if (!error || error.response) return false;
  const code = error.code || (error.cause && error.cause.code);
  return UNREACHED.has(String(code || ''));
}

/** True for an answer from Meta that means "try later": HTTP 5xx, or `error.is_transient` in its body. */
function isMetaOutage(error) {
  const res = error && error.response;
  if (!res) return false;
  const body = (res.data && res.data.error) || {};
  return Number(res.status) >= 500 || body.is_transient === true;
}

/** The code stamped on the row: the connection code, or `meta_<status>_<Meta code>` for an outage answer. */
function codeOf(error) {
  if (!error.response) return String(error.code || (error.cause && error.cause.code));
  const body = (error.response.data && error.response.data.error) || {};
  return `meta_${error.response.status}${body.code !== undefined ? `_${body.code}` : ''}`;
}

/** Worth another try, switches honoured: a send that never connected, or an answer that says "try later". */
function isRetryable(error) {
  if (!onUnlessOff('NUDGE_NET_RETRY')) return false;
  return isUnreached(error) || (onUnlessOff('NUDGE_META_RETRY') && isMetaOutage(error));
}

/**
 * The next try for this row, or null (switch off, not a network miss or outage answer, or out of tries).
 * @returns {{at: Date, tries: number, code: string}|null}
 */
function nextTry(row, error, now = new Date()) {
  if (!isRetryable(error)) return null;
  const done = Number((row && row.context && row.context.net_retries) || 0);
  if (done >= MAX_RETRIES) return null;
  return {
    at: new Date(new Date(now).getTime() + RETRY_MIN * 60 * 1000),
    tries: done + 1,
    code: codeOf(error),
  };
}

/*
 * Sends outside the sweeper (bd-ehz254.42): the visit notice and the coach report link. 14 Dec's block lasted
 * hours, and both are safe to repeat later, so they wait longer: 10, 30 and 90 minutes on (about two hours in all).
 */
const LATER_MIN = [10, 30, 90];

/**
 * The next later try after `done` earlier ones, or null (not retryable, switch off, or out of tries).
 * @returns {{at: Date, tries: number, code: string}|null}
 */
function laterTry(done, error, now = new Date()) {
  if (!isRetryable(error)) return null;
  const n = Number(done || 0);
  if (n >= LATER_MIN.length) return null;
  return { at: new Date(new Date(now).getTime() + LATER_MIN[n] * 60 * 1000), tries: n + 1, code: codeOf(error) };
}

/** The error a handler throws to ask the sweeper for that try: it carries `retryAt` and the context to stamp. */
function retryError(message, next) {
  return Object.assign(new Error(message), {
    retryAt: next.at,
    retryContext: { net_retries: next.tries, net_error: next.code },
  });
}

module.exports = {
  isUnreached, isMetaOutage, isRetryable, nextTry, laterTry, retryError, MAX_RETRIES, RETRY_MIN, LATER_MIN,
};
