'use strict';
// queue #490 — the Supabase side of the visit ledger: which table, which filter, which write. A recording fake stands in for the client. Red first.
function fakeClient(tables = {}) {
  const calls = [];
  return {
    calls,
    from(table) {
      const q = { table, op: 'select', filters: [], order: null, limit: null, payload: null };
      calls.push(q);
      const b = {
        select() { return b; },
        eq(c, v) { q.filters.push(['eq', c, v]); return b; },
        lte(c, v) { q.filters.push(['lte', c, v]); return b; },
        not(c, o, v) { q.filters.push(['not', c, o, v]); return b; },
        order(c, o) { q.order = [c, o]; return b; },
        limit(n) { q.limit = n; return b; },
        insert(p) { q.op = 'insert'; q.payload = p; return b; },
        update(p) { q.op = 'update'; q.payload = p; return b; },
        then(res) { return res({ data: q.op === 'select' ? (tables[table] || []) : null, error: tables.__error === table ? { message: 'denied' } : null }); },
      };
      return b;
    },
  };
}
const { supabaseStore } = require('../../bot/shared/services/teacher-development/tde-tick-store');
const T = '11111111-1111-4111-8111-111111111111';

test('lastHitl: her newest HITL observation (by any leader) up to the tick time; failed and cancelled never count', async () => {
  const c = fakeClient({ coaching_sessions: [{ id: 'sess-1', created_at: '2026-10-10T06:00:00Z' }] });
  expect(await supabaseStore(c).lastHitl(T, '2026-10-12T00:00:00Z')).toEqual({ at: '2026-10-10T06:00:00.000Z', session_id: 'sess-1' });
  const q = c.calls[0];
  expect(q.table).toBe('coaching_sessions');
  expect(q.filters).toEqual(expect.arrayContaining([['eq', 'user_id', T], ['eq', 'observation_type', 'leader_observation'], ['lte', 'created_at', '2026-10-12T00:00:00Z'], ['not', 'status', 'in', '(failed,cancelled)']]));
  expect(q.order).toEqual(['created_at', { ascending: false }]);
  expect(q.limit).toBe(1);
});

test('lastHitl: never observed is null', async () => {
  expect(await supabaseStore(fakeClient({})).lastHitl(T, '2026-10-12T00:00:00Z')).toBeNull();
});

test('getOpenVisit: the one open row of this teacher and version', async () => {
  const c = fakeClient({ tde_visit_recommendations: [{ id: 'row-1', status: 'open' }] });
  expect(await supabaseStore(c).getOpenVisit('live-1', T)).toEqual({ id: 'row-1', status: 'open' });
  expect(c.calls[0].filters).toEqual(expect.arrayContaining([['eq', 'config_version', 'live-1'], ['eq', 'teacher_id', T], ['eq', 'status', 'open']]));
});

test('applyVisitPlan: an insert carries the version and the teacher; a close and an update go by id; an empty plan writes nothing', async () => {
  const c = fakeClient({});
  const s = supabaseStore(c);
  await s.applyVisitPlan('live-1', T, { close: { id: 'row-1', status: 'done', closed_at: 'x', closed_by_session_id: 's' }, write: { op: 'insert', row: { status: 'open', primary_reason: 'no_hitl' } } });
  expect(c.calls.map((q) => [q.table, q.op])).toEqual([['tde_visit_recommendations', 'update'], ['tde_visit_recommendations', 'insert']]);
  expect(c.calls[0].filters).toContainEqual(['eq', 'id', 'row-1']);
  expect(c.calls[0].payload).toEqual({ status: 'done', closed_at: 'x', closed_by_session_id: 's' });
  expect(c.calls[1].payload).toMatchObject({ config_version: 'live-1', teacher_id: T, primary_reason: 'no_hitl' });
  const c2 = fakeClient({});
  await supabaseStore(c2).applyVisitPlan('live-1', T, { close: null, write: { op: 'update', id: 'row-2', row: { due_on: 'd' } } });
  expect(c2.calls[0].filters).toContainEqual(['eq', 'id', 'row-2']);
  const c3 = fakeClient({});
  await supabaseStore(c3).applyVisitPlan('live-1', T, { close: null, write: null });
  expect(c3.calls).toHaveLength(0);
});

test('a failed ledger write throws (the teacher is counted as failed and the next tick retries)', async () => {
  const c = fakeClient({ __error: 'tde_visit_recommendations' });
  await expect(supabaseStore(c).applyVisitPlan('live-1', T, { close: null, write: { op: 'insert', row: {} } })).rejects.toThrow(/tde_visit_recommendations/);
});
