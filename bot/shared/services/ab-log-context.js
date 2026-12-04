'use strict';
/**
 * A/B log context, shared by every A/B test (bd-ie63nx).
 *
 * A log line from a feature under test carries the test id, the arm and the unit's uuid as structured fields
 * (`ab_test`, `ab_arm`, `ab_unit_id`), so a board check can split any log count by arm. The unit id is kept only
 * when it is a uuid: a phone, a name or a group hash is dropped, never logged.
 *
 *   AbLog.run({ testId, arm, unitId }, fn)  — every log inside fn (across awaits) can be tagged
 *   logToFile(msg, AbLog.tag(data))          — merges the scope's fields under data (data's own keys win)
 *   AbLog.tag(data, ctx)                     — an explicit context, for a line outside any scope
 */
const { AsyncLocalStorage } = require('async_hooks');

const store = new AsyncLocalStorage();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHORT = /^[a-z0-9_.:-]{1,32}$/i;

function fields(ctx) {
  if (!ctx || typeof ctx.testId !== 'string' || !ctx.testId) return {};
  const out = { ab_test: ctx.testId };
  if (typeof ctx.arm === 'string' && SHORT.test(ctx.arm)) out.ab_arm = ctx.arm;
  if (typeof ctx.unitId === 'string' && UUID.test(ctx.unitId)) out.ab_unit_id = ctx.unitId;
  return out;
}

function run(ctx, fn) {
  const f = fields(ctx);
  if (!f.ab_test) return fn();
  return store.run(f, fn);
}

function current() {
  return store.getStore() || null;
}

function tag(data = null, ctx = null) {
  const f = ctx ? fields(ctx) : current();
  if (!f || !f.ab_test) return data;
  return { ...f, ...(data || {}) };
}

module.exports = { fields, run, current, tag };
