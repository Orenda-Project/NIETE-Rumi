'use strict';
/**
 * app_settings `seven_day_cleanup`, the switch of the seven-day clean-up:
 *
 *   no row, false, "off" or {"mode":"off"}   OFF, nothing is read or deleted
 *   {"mode":"dry_run"}                       counts what would go, deletes nothing
 *   {"mode":"on","from":"2027-02-01"}        deletes; only what was made on or after `from`
 *   anything else                            OFF, with the reason (the job logs it as an error)
 *
 * Optional: "days" (7 or more, default 7), "per_run" (1 to 5000 lessons a night, default 1000), and `from` for a dry run.
 * `from` is required to delete: what was there before the clean-up started is removed by hand, with its own approval.
 * Fail closed: deleting cannot be undone, so a typing mistake never deletes more than was meant.
 */
const KEY = 'seven_day_cleanup';
const MIN_DAYS = 7;
const MAX_DAYS = 365;
const MAX_PER_RUN = 5000;
// How long a dispute, or a visit a teacher asked for, keeps its lesson. Nobody has to close either, so the wait ends by
// itself, when the teacher's voice note to her coach goes too (coach-voice-note-retention.service.js).
const WAIT_DAYS = 30;
const OFF = Object.freeze({ mode: 'off' });

const whole = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

/** @returns {{mode:'off', wrong?:string} | {mode:'dry_run'|'on', days:number, perRun:number, from:string|null}} */
function parse(raw) {
  let v = raw;
  if (typeof v === 'string' && v !== 'off') { try { v = JSON.parse(v); } catch (_) { return { ...OFF, wrong: 'not JSON' }; } }
  if (v == null || v === false || v === 'off') return OFF;
  if (typeof v !== 'object' || Array.isArray(v)) return { ...OFF, wrong: 'not an object' };
  const { mode, days = MIN_DAYS, per_run: perRun = 1000, from = null, ...rest } = v;
  if (Object.keys(rest).length) return { ...OFF, wrong: `unknown ${Object.keys(rest).sort().join(', ')}` };
  if (mode === 'off') return OFF;
  if (mode !== 'dry_run' && mode !== 'on') return { ...OFF, wrong: 'unknown mode' };
  if (!whole(days, MIN_DAYS, MAX_DAYS)) return { ...OFF, wrong: `days must be ${MIN_DAYS} to ${MAX_DAYS}` };
  if (!whole(perRun, 1, MAX_PER_RUN)) return { ...OFF, wrong: `per_run must be 1 to ${MAX_PER_RUN}` };
  if (from !== null && !isDate(from)) return { ...OFF, wrong: 'from is not a date (YYYY-MM-DD)' };
  if (mode === 'on' && !from) return { ...OFF, wrong: 'from is required to delete' };
  return { mode, days, perRun, from };
}

module.exports = { KEY, WAIT_DAYS, parse };
