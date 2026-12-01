'use strict';
/**
 * bd-m8zwt1.18 (queue #431) — the server's guard against the same "Make my own" request twice.
 *
 * WHY. Sceptic #164: three identical staging requests within 100 ms made three rows (699d72df, 1da675e3, 748719a0), and
 * a teacher at a limit of 5 reached 6: each request read the day's count before any of them had written its row. The app
 * guards a real double tap; a network retry or two open tabs still doubled up.
 *
 * WHAT. One key per teacher + day (or segment, or goal-unit day) + answers (key order ignored). While a request with that
 * key is running, or for WINDOW_MS after it was queued, a repeat gets the SAME answer (the same plan id): nothing new is
 * written, queued or counted. A request that ends any other way (refused, not found, an error, a throw) frees its key
 * at once, so a real retry goes through.
 *
 * LIMIT. Held in this process's memory: it covers repeats that reach the same running server (the double tap, a retry,
 * two tabs). A plan made on a second server copy at the same moment is not seen; no database column or index is added.
 */
const crypto = require('crypto');

const WINDOW_MS = 60 * 1000;

/** JSON with every object's keys sorted, so the same answers in another order are the same text. */
function stable(v) {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`;
  return JSON.stringify(v === undefined ? null : v);
}

function requestKey({ userId, segmentId, lessonId, answers }) {
  const target = lessonId ? `l:${lessonId}` : segmentId ? `s:${segmentId}` : 'u:';
  return crypto.createHash('sha256').update(`${userId}|${target}|${stable(answers || null)}`).digest('hex');
}

/** once(key, fn): runs fn for the first request with this key; repeats share its answer while it is held. */
function createDedupe({ now = () => Date.now(), windowMs = WINDOW_MS } = {}) {
  const held = new Map(); // key -> { at, promise }
  return async function once(key, fn) {
    const t = now();
    for (const [k, v] of held) if (v.at !== null && t - v.at >= windowMs) held.delete(k);
    const hit = held.get(key);
    if (hit) return hit.promise;
    const entry = { at: null, promise: null };
    entry.promise = (async () => fn())();
    held.set(key, entry);
    try {
      const out = await entry.promise;
      if (out && out.outcome === 'queued') entry.at = now();
      else held.delete(key);
      return out;
    } catch (e) {
      held.delete(key);
      throw e;
    }
  };
}

module.exports = { requestKey, createDedupe, stable, WINDOW_MS };
