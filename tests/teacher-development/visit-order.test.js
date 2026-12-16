'use strict';
// queue #490 — the leader list order (coach and principal alike): the visits TDE recommended first, each with its reason and due date; otherwise
// self-schedule, the oldest last HITL observation first, teachers never observed on top. "Any HITL" by default (the doc's open call): the date is
// the newest HITL observation by anybody, so a principal sees a coach's visit. Pure. Red first.
const order = require('../../bot/shared/services/teacher-development/visit-order');

const t = (key, lastHitlAt = null, extra = {}) => ({ key, name: key, lastHitlAt, ...extra });
const rec = (dueOn, primary = 'no_hitl') => ({ dueOn, primary });

test('recommended visits come first, the soonest due first; ties go to the more urgent reason', () => {
  const out = order.orderForLeader({
    teachers: [t('a', '2026-10-01T00:00:00Z'), t('b'), t('c', '2026-09-01T00:00:00Z'), t('d')],
    recs: new Map([['a', rec('2026-10-25', 'no_hitl')], ['c', rec('2026-10-23', 'escalate_coach')], ['d', rec('2026-10-25', 'escalate_coach')]]),
  });
  expect(out.map((x) => x.key)).toEqual(['c', 'd', 'a', 'b']);
  expect(out[0]).toMatchObject({ recommended: true, primary: 'escalate_coach', dueOn: '2026-10-23' });
  expect(out[3]).toMatchObject({ recommended: false });
});

test('no recommendation: never observed on top, then the oldest last HITL observation first', () => {
  const out = order.orderForLeader({
    teachers: [t('new', '2026-10-15T00:00:00Z'), t('old', '2026-08-01T00:00:00Z'), t('never2'), t('mid', '2026-09-15T00:00:00Z'), t('never1')],
    recs: new Map(),
  });
  expect(out.map((x) => x.key)).toEqual(['never1', 'never2', 'old', 'mid', 'new']); // ties (never) by name
});

test('mode own: the date is this leader\'s own last visit, not anybody\'s', () => {
  const rows = [t('a', '2026-10-15T00:00:00Z', { lastOwnVisitAt: '2026-08-01T00:00:00Z' }), t('b', '2026-08-01T00:00:00Z', { lastOwnVisitAt: '2026-10-15T00:00:00Z' })];
  expect(order.orderForLeader({ teachers: rows, recs: new Map(), mode: 'any_hitl' }).map((x) => x.key)).toEqual(['b', 'a']);
  expect(order.orderForLeader({ teachers: rows, recs: new Map(), mode: 'own' }).map((x) => x.key)).toEqual(['a', 'b']);
});

test('an unknown mode falls back to any_hitl; nothing is dropped or invented; the input is not changed', () => {
  const rows = [t('a', '2026-10-15T00:00:00Z'), t('b')];
  const before = JSON.stringify(rows);
  const out = order.orderForLeader({ teachers: rows, recs: new Map([['zzz', rec('2026-10-23')]]), mode: 'bogus' });
  expect(out.map((x) => x.key)).toEqual(['b', 'a']);
  expect(JSON.stringify(rows)).toBe(before);
});

test('routing: visit.routing decides which role sees the row; both is the default', () => {
  expect(order.rowsShownTo('coach', 'both')).toBe(true);
  expect(order.rowsShownTo('principal', 'both')).toBe(true);
  expect(order.rowsShownTo('coach', 'coach')).toBe(true);
  expect(order.rowsShownTo('principal', 'coach')).toBe(false);
  expect(order.rowsShownTo('coach', 'principal')).toBe(false);
  expect(order.rowsShownTo('principal', 'principal')).toBe(true);
  expect(order.rowsShownTo('coach', undefined)).toBe(true);
  expect(order.rowsShownTo('coach', 'nonsense')).toBe(true);
});
