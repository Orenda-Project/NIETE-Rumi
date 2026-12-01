'use strict';
/**
 * bd-lrxl1m (queue #431) — what a grades 1–5 own plan keeps from the plan it was written over, put back in code after
 * the rewrite (the writer is told to keep these; this makes it so). Pure: returns a new script, never changes either.
 *
 *  - THE TITLE (bd-snkn32.58.11). `meta.topic`, `meta.day` and `meta.total` are the given plan's. For a goal start the
 *    given plan already carries HER goal as its topic (lp-k5-own-goal.goalLabelsK5), so the page's title is her goal,
 *    never the book day's topic ("Survival Haiku" on a formal-letter goal). `meta.minutes` is left as fitted (her period).
 *  - THE EXIT TICKET (bd-snkn32.71). #171: own plans failed the reviewer's 5D (exit ticket) on 22 of 60 scorings vs 8 of
 *    60 for ready plans. With `keepExit` (a plan made from one plain book day) the ready plan's `wrap.exitOptions` and
 *    `exitSuccessCriteria` come back, unless that ticket needs a board she does not have or slates (the gate's rules).
 */
const { usesBoard } = require('./lp-k5-own');
const { SLATE } = require('./lp-own-period');

const has = (v) => (Array.isArray(v) ? v.length > 0 : v !== undefined && v !== null && String(v).trim() !== '');
const clone = (o) => JSON.parse(JSON.stringify(o));

function strings(v, out = []) {
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => strings(x, out));
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => strings(x, out));
  return out;
}

/** Can she run this exit ticket with what she has? */
function runnable(exit, resources) {
  const text = strings(exit);
  if (text.some((s) => SLATE.test(s))) return false;
  if (Array.isArray(resources) && !resources.includes('board') && text.some(usesBoard)) return false;
  return true;
}

function keepFromDay(given, next, { keepExit = false, resources } = {}) {
  if (!next || typeof next !== 'object' || !given || typeof given !== 'object') return next;
  const out = clone(next);
  const gm = given.meta || {};
  const meta = { ...(out.meta || {}) };
  for (const k of ['topic', 'day', 'total']) if (has(gm[k])) meta[k] = gm[k];
  out.meta = meta;
  const exit = given.wrap && given.wrap.exitOptions;
  if (keepExit && has(exit) && runnable(exit, resources)) {
    out.wrap = { ...(out.wrap || {}), exitOptions: clone(exit) };
    if (has(given.exitSuccessCriteria)) out.exitSuccessCriteria = given.exitSuccessCriteria;
  }
  return out;
}

/** A unit day that is exactly one book day, whole (no unit at all counts): its ready exit ticket fits it. */
function plainBookDay(answers) {
  const u = answers && answers.unit;
  if (!u) return true;
  return u.kind === 'lesson' && Array.isArray(u.lessons) && u.lessons.length === 1 && u.part == null;
}

module.exports = { keepFromDay, plainBookDay };
