'use strict';
// queue #490 — the Supabase side of the dark WhatsApp notice: which rows, which coaches, and the one write (notified_at).
const mockLog = jest.fn();
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: (...a) => mockLog(...a) }));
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
        in(c, v) { q.filters.push(['in', c, v]); return b; },
        is(c, v) { q.filters.push(['is', c, v]); return b; },
        order(c, o) { q.order = [c, o]; return b; },
        limit(n) { q.limit = n; return b; },
        update(p) { q.op = 'update'; q.payload = p; return b; },
        maybeSingle: async () => ({ data: (tables[table] || [])[0] || null, error: null }),
        then(res) { return res({ data: q.op === 'select' ? (tables[table] || []) : null, error: null }); },
      };
      return b;
    },
  };
}
const { supabaseNoticeStore } = require('../../bot/shared/services/teacher-development/tde-visit-notice-store');
const T = '11111111-1111-4111-8111-111111111111';

test('listUnnoticed: open rows of the version never messaged, oldest first, capped', async () => {
  const c = fakeClient({ tde_visit_recommendations: [{ id: 'v1' }] });
  expect(await supabaseNoticeStore(c).listUnnoticed('live-1', 7)).toEqual([{ id: 'v1' }]);
  const q = c.calls[0];
  expect(q.filters).toEqual(expect.arrayContaining([['eq', 'config_version', 'live-1'], ['eq', 'status', 'open'], ['is', 'notified_at', null]]));
  expect(q.order).toEqual(['created_at', { ascending: true }]);
  expect(q.limit).toBe(7);
});

test('coachesOf: the coaches holding the teacher\'s school (leader_schools.school_id), role coach only, no principal', async () => {
  const c = fakeClient({ users: [{ school_id: 's1', id: 'coach-1', name: 'Sana', phone_number: '923001234567', preferred_language: 'ur' }], leader_schools: [{ leader_user_id: 'coach-1' }] });
  const out = await supabaseNoticeStore(c).coachesOf(T);
  expect(out).toEqual([{ id: 'coach-1', name: 'Sana', phone: '923001234567', language: 'ur' }]);
  const tables = c.calls.map((q) => q.table);
  expect(tables).toEqual(['users', 'leader_schools', 'users']);
  expect(c.calls[1].filters).toContainEqual(['eq', 'school_id', 's1']);
  expect(c.calls[2].filters).toEqual(expect.arrayContaining([['in', 'id', ['coach-1']], ['eq', 'role', 'coach']]));
});

test('coachesOf: a teacher with no school has no coach to tell', async () => {
  const c = fakeClient({ users: [{ school_id: null }] });
  expect(await supabaseNoticeStore(c).coachesOf(T)).toEqual([]);
});

test('markNotified: one update, by id', async () => {
  const c = fakeClient({});
  await supabaseNoticeStore(c).markNotified('v1', '2026-12-17T05:00:00.000Z');
  expect(c.calls[0]).toMatchObject({ table: 'tde_visit_recommendations', op: 'update', payload: { notified_at: '2026-12-17T05:00:00.000Z' } });
  expect(c.calls[0].filters).toContainEqual(['eq', 'id', 'v1']);
});
