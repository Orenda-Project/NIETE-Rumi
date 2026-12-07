'use strict';
/**
 * bd-bkz5cu — expireStuck must not act on a row another replica touched after it looked.
 *
 * 4 Dec 2026, 10:16Z (NIETE prod): ~10 sqs-worker replicas ticked together after a deploy. Each ran expireStuck on
 * the same stale select of rows left in `sending`. Its write was guarded only on status = 'sending', so a late
 * replica flipped rows ANOTHER replica had just re-claimed (status 'sending' again) back to pending — 83 "could not
 * mark the row started" — and where that replica had already stamped send_started_at, the row was sent again:
 * three teachers got the 15:00 LP quiz offer twice.
 *
 * The stub runs a hook right after expireStuck's select resolves, standing in for the other replica.
 */
const NOW_ISO = '2026-12-04T10:16:20.000Z';
const STALE = '2026-12-04T10:05:00.000Z';

const db = { rows: [], afterSelect: null };

function mockChain() {
  const ctx = { op: 'select', filters: [], patch: null, limit: null };
  const matches = (r) => ctx.filters.every(([op, col, val]) => {
    if (op === 'eq') return r[col] === val;
    if (op === 'lt') return String(r[col]) < String(val);
    if (op === 'in') return val.includes(r[col]);
    throw new Error(`stub: unsupported filter ${op}`);
  });
  const resolve = async () => {
    if (ctx.op === 'update') {
      const hit = db.rows.filter(matches);
      for (const r of hit) Object.assign(r, ctx.patch);
      return { data: hit.map((r) => ({ ...r })), error: null };
    }
    let out = db.rows.filter(matches).map((r) => ({ ...r }));
    if (ctx.limit != null) out = out.slice(0, ctx.limit);
    if (ctx.limit != null && db.afterSelect) { const f = db.afterSelect; db.afterSelect = null; await f(); }
    return { data: out, error: null };
  };
  const c = {
    select: () => c,
    update: (patch) => { ctx.op = 'update'; ctx.patch = patch; return c; },
    order: () => c,
    limit: (n) => { ctx.limit = n; return c; },
    maybeSingle: async () => { const r = await resolve(); return { data: r.data[0] || null, error: r.error }; },
    then: (res, rej) => resolve().then(res, rej),
  };
  for (const op of ['eq', 'lt', 'in']) c[op] = (col, val) => { ctx.filters.push([op, col, val]); return c; };
  return c;
}

jest.mock('../../shared/config/supabase', () => ({ from: () => mockChain() }));
jest.mock('../../shared/utils/logger', () => ({
  logToFile: jest.fn(), generateCorrelationId: () => 't', runWithCorrelation: (_i, fn) => fn(),
}));

const store = require('../../shared/services/nudges/teacher-nudges.store');

const KIND = 'lp_quiz_offer';
const seedStuck = (id, context = {}) => {
  const row = { id, user_id: 'u-1', kind: KIND, status: 'sending', context, updated_at: STALE };
  db.rows.push(row);
  return row;
};

beforeEach(() => { db.rows = []; db.afterSelect = null; });

describe('expireStuck leaves a row alone that another replica touched after the select (bd-bkz5cu)', () => {
  test('a row re-claimed and started by another replica is not sent back to pending', async () => {
    const row = seedStuck('n-1');
    db.afterSelect = async () => {
      // the other replica: its own expireStuck requeued it, its claim took it, its markStarted stamped it
      Object.assign(row, { status: 'sending', updated_at: '2026-12-04T10:16:21.000Z',
        context: { requeued_at: NOW_ISO, send_started_at: '2026-12-04T10:16:21.000Z' } });
    };
    await store.expireStuck({ olderThanMinutes: 10, now: new Date(NOW_ISO), requeueKinds: [KIND] });
    expect(row.status).toBe('sending');                 // still the other replica's send, not pending again
  });

  test('a row re-claimed by another replica is not failed either', async () => {
    const row = seedStuck('n-2', { requeued_at: '2026-12-04T09:00:00.000Z' });   // would take the fail branch
    db.afterSelect = async () => { Object.assign(row, { updated_at: '2026-12-04T10:16:21.000Z' }); };
    const expired = await store.expireStuck({ olderThanMinutes: 10, now: new Date(NOW_ISO), requeueKinds: [KIND] });
    expect(expired).toBe(0);
    expect(row.status).toBe('sending');
  });

  test('an untouched stuck row is still requeued', async () => {
    const row = seedStuck('n-3');
    await store.expireStuck({ olderThanMinutes: 10, now: new Date(NOW_ISO), requeueKinds: [KIND] });
    expect(row.status).toBe('pending');
  });
});
