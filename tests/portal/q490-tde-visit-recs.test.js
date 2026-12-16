'use strict';
/**
 * queue #490 (TDE v2 part 2) — the coach app's read side of the visit ledger. Red first.
 *   - dark by default: a leader the tde_visits switch does not show gets { on: false } after ONE read, and nothing else is queried (her Home,
 *     Needs you, lists and order are exactly what they were);
 *   - a leader it shows gets the ledger rows of the teachers in HER patch (a coach by leader_schools, a principal by her school; a school with
 *     both: both see the row), with the reason and due date, and the list order (recommended first, else oldest last HITL, never on top);
 *   - a visit that already happened (a HITL after the row was opened) is not offered, even before the tick closes the row.
 */
const R = require('../../dashboard/services/tde-visit-recs.service');

const COACH = '33333333-3333-4333-8333-333333333333';
const PRINCIPAL = '44444444-4444-4444-8444-444444444444';
const T1 = '11111111-1111-4111-8111-111111111111';
const T2 = '22222222-2222-4222-8222-222222222222';
const T3 = '55555555-5555-4555-8555-555555555555';
const patchRow = (id, ext, name, over = {}) => ({ teacher_ext_id: ext, name, phone: ext, school_ext_id: 'niete:285', role: 'teacher', rumi_user_id: id, school_name: 'IMS Colony', coaching_sessions: 0, observations: 0, training_modules: 0, last_analysis_data: null, ...over });
const PATCH = [patchRow(T1, '920000000001', 'Amna'), patchRow(T2, '920000000002', 'Bilal'), patchRow(T3, '920000000003', 'Chand')];

function db(over = {}) {
  const seen = [];
  const state = {
    visits: { on: true, coaches: [COACH, PRINCIPAL] },
    live: { on: true, config_version: 'live-1' },
    rules: [{ rule_key: 'visit.routing', rule_value: 'both' }, { rule_key: 'visit.leader_order', rule_value: 'any_hitl' }],
    open: [
      { id: 'v1', teacher_id: T2, primary_reason: 'escalate_coach', reasons: [{ code: 'escalate_coach' }, { code: 'no_hitl' }], due_on: '2026-12-20', opened_on: '2026-12-16' },
      { id: 'v2', teacher_id: T1, primary_reason: 'no_hitl', reasons: [{ code: 'no_hitl' }], due_on: '2026-12-23', opened_on: '2026-12-16' },
    ],
    hitl: [{ user_id: T1, last_at: '2026-10-01T00:00:00Z' }, { user_id: T3, last_at: '2026-11-20T00:00:00Z' }],
    patch: PATCH,
    ...over,
  };
  const query = jest.fn(async (sql, params) => {
    seen.push(sql);
    if (/FROM app_settings/.test(sql) && /tde_visits/.test(sql)) return { rows: state.visits === null ? [] : [{ value: state.visits }] };
    if (/FROM app_settings/.test(sql) && /tde_live/.test(sql)) return { rows: [{ value: state.live }] };
    if (/FROM tde_engine_rules/.test(sql)) return { rows: state.rules };
    if (/FROM tde_visit_recommendations/.test(sql)) return { rows: state.open.filter((r) => params[1].includes(r.teacher_id)) };
    if (/max\(created_at\)/.test(sql)) return { rows: state.hitl.filter((r) => params[0].includes(r.user_id)) };
    if (/FROM leader_schools lsch|FROM users me/.test(sql)) return { rows: state.patch };
    return { rows: [] };
  });
  return { query, seen };
}

describe('dark by default', () => {
  test.each([[null], [{ on: false }], [{ on: true, coaches: [] }], [{ on: true, coaches: ['someone-else'] }]])('switch %j: { on: false }, and only the switch was read', async (visits) => {
    const { query, seen } = db({ visits });
    const out = await R.getVisitRecs(query, COACH, { role: 'coach', today: '2026-12-17' });
    expect(out).toEqual({ on: false });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatch(/tde_visits/);
  });

  test('any failure reads as off, never as an error page: the app falls back to what it showed before', async () => {
    const query = jest.fn(async () => { throw new Error('db down'); });
    expect(await R.getVisitRecs(query, COACH, { role: 'coach' })).toEqual({ on: false });
  });
});

describe('a leader the switch shows', () => {
  test('the ledger rows of the teachers in her patch, the soonest due first, with reason and due date', async () => {
    const { query } = db();
    const out = await R.getVisitRecs(query, COACH, { role: 'coach', today: '2026-12-17' });
    expect(out.on).toBe(true);
    expect(out.rows.map((r) => r.teacherExtId)).toEqual(['920000000002', '920000000001']);
    expect(out.rows[0]).toMatchObject({ id: 'v1', name: 'Bilal', reason: 'escalate_coach', reasons: ['escalate_coach', 'no_hitl'], dueOn: '2026-12-20', overdue: false, schoolName: 'IMS Colony' });
  });

  test('overdue = due before today (Pakistan)', async () => {
    const { query } = db();
    const out = await R.getVisitRecs(query, COACH, { role: 'coach', today: '2026-12-21' });
    expect(out.rows.map((r) => [r.id, r.overdue])).toEqual([['v1', true], ['v2', false]]);
  });

  test('the list order: recommended first, then never observed on top, then the oldest last HITL (anyone\'s)', async () => {
    const { query } = db();
    const out = await R.getVisitRecs(query, COACH, { role: 'coach', today: '2026-12-17' });
    expect(out.order).toEqual(['920000000002', '920000000001', '920000000003']);
    const none = await R.getVisitRecs(db({ open: [] }).query, COACH, { role: 'coach', today: '2026-12-17' });
    expect(none.order).toEqual(['920000000002', '920000000001', '920000000003']); // Bilal never observed, Amna (Oct), Chand (Nov)
    expect(none.rows).toEqual([]);
  });

  test('a principal reads the same list through her own school patch', async () => {
    const { query, seen } = db();
    const out = await R.getVisitRecs(query, PRINCIPAL, { role: 'principal', today: '2026-12-17' });
    expect(out.rows).toHaveLength(2);
    expect(seen.some((s) => /FROM users me/.test(s))).toBe(true);
  });

  test('her own row is never offered to her (a principal in her own patch is not visited by herself)', async () => {
    const { query } = db({ patch: [...PATCH, patchRow(PRINCIPAL, '920000000009', 'Principal', { role: 'principal' })], open: [{ id: 'v9', teacher_id: PRINCIPAL, primary_reason: 'no_hitl', reasons: [{ code: 'no_hitl' }], due_on: '2026-12-20', opened_on: '2026-12-16' }] });
    const out = await R.getVisitRecs(query, PRINCIPAL, { role: 'principal', today: '2026-12-17' });
    expect(out.rows).toEqual([]);
    expect(out.order).not.toContain('920000000009');
  });

  test('visit.routing "coach": a principal sees no ledger rows (the list order is still hers)', async () => {
    const { query } = db({ rules: [{ rule_key: 'visit.routing', rule_value: 'coach' }] });
    expect((await R.getVisitRecs(query, PRINCIPAL, { role: 'principal', today: '2026-12-17' })).rows).toEqual([]);
    expect((await R.getVisitRecs(query, COACH, { role: 'coach', today: '2026-12-17' })).rows).toHaveLength(2);
  });

  test('the query that offers rows skips a row a HITL observation has already answered', async () => {
    const { query, seen } = db();
    await R.getVisitRecs(query, COACH, { role: 'coach', today: '2026-12-17' });
    const sql = seen.find((s) => /FROM tde_visit_recommendations/.test(s));
    expect(sql).toMatch(/status = 'open'/);
    expect(sql).toMatch(/NOT EXISTS/);
    expect(sql).toMatch(/observation_type = 'leader_observation'/);
    expect(sql).toMatch(/c\.created_at >= r\.created_at/);
  });

  test('only the version TDE is live on is read', async () => {
    const { query } = db({ live: { on: true, config_version: 'live-7' } });
    await R.getVisitRecs(query, COACH, { role: 'coach', today: '2026-12-17' });
    const params = query.mock.calls.filter(([sql]) => /FROM tde_visit_recommendations|FROM tde_engine_rules/.test(sql)).map(([, p]) => p[0]);
    expect(params).toEqual(['live-7', 'live-7']);
  });

  test('tde_live off: nothing to show', async () => {
    const { query } = db({ live: { on: false } });
    expect(await R.getVisitRecs(query, COACH, { role: 'coach', today: '2026-12-17' })).toEqual({ on: false });
  });
});

describe('the route', () => {
  const fs = require('fs');
  const path = require('path');
  const src = fs.readFileSync(path.join(__dirname, '../../dashboard/routes/portal.routes.js'), 'utf8');

  test('GET /coach/visit-recs rides observerReads (coach v2, or a principal on the principal app) and passes her role and the Pakistan day', () => {
    expect(src).toMatch(/router\.get\('\/coach\/visit-recs', \.\.\.observerReads,/);
    expect(src).toMatch(/TdeVisitRecs\.getVisitRecs\(pgQuery, req\.session\.portalUserId, \{ today: coachToday\(req\), role: req\.observerRole \}\)/);
  });

  test('the existing coach reads are untouched: reports, pending, schedule, people still ride the chains they did', () => {
    expect(src).toMatch(/router\.get\('\/coach\/reports', \.\.\.observerReads,/);
    expect(src).toMatch(/router\.get\('\/coach\/pending', \.\.\.coachV2,/);
    expect(src).toMatch(/router\.get\('\/coach\/schedule', \.\.\.observerReads,/);
    expect(src).toMatch(/router\.get\('\/coach\/people', \.\.\.coachV2,/);
  });
});
