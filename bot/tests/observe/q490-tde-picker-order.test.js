'use strict';
/**
 * queue #490 (TDE v2 part 2) — the WhatsApp /observe picker follows the TDE visit list, but ONLY for a leader the tde_visits switch shows.
 *   - off / absent / not listing her: the rows come back EXACTLY as prioritise.js ordered them (same array, nothing else read);
 *   - on for her: the visits TDE recommended first (soonest due), then never observed, then the oldest last HITL observation by anybody.
 * A failure of any read leaves the prioritise.js order.
 */
const mockLog = jest.fn();
jest.mock('../../shared/utils/logger', () => ({ logToFile: (...a) => mockLog(...a) }));
jest.mock('../../shared/config/supabase', () => ({ from: () => { throw new Error('the module-level client must not be used in these tests'); } }));

const { reorderForLeader } = require('../../shared/services/observe/assignment/tde-visit-order');

const LEADER = 'coach-uuid-1';
const row = (ext, id, name, extra = {}) => ({ teacher_ext_id: ext, teacher_name: name, user_id: id, priority: 'due', ...extra });
const ROWS = [row('9201', 'u1', 'Amna'), row('9202', 'u2', 'Bilal'), row('9203', 'u3', 'Chand'), row('9204', null, 'Off Rumi')];

function client(tables = {}) {
  const reads = [];
  return {
    reads,
    from(table) {
      const q = { table, filters: [] };
      reads.push(q);
      const b = {
        select() { return b; },
        eq(c, v) { q.filters.push(['eq', c, v]); return b; },
        in(c, v) { q.filters.push(['in', c, v]); return b; },
        not(c, o, v) { q.filters.push(['not', c, o, v]); return b; },
        maybeSingle: async () => ({ data: (tables[table] || [])[0] || null, error: null }),
        then(res) { return res({ data: tables[table] || [], error: tables.__error === table ? { message: 'x' } : null }); },
      };
      return b;
    },
  };
}
const ON = { app_settings: [{ value: { on: true, coaches: [LEADER] } }] };

describe('dark by default', () => {
  test.each([[{}], [{ app_settings: [{ value: { on: false } }] }], [{ app_settings: [{ value: { on: true, coaches: ['someone-else'] } }] }]])('switch %j: the same array comes back, one read only', async (tables) => {
    const c = client(tables);
    const out = await reorderForLeader({ client: c, leaderUserId: LEADER, rows: ROWS });
    expect(out).toBe(ROWS);
    expect(c.reads).toHaveLength(1);
  });

  test('a failed read leaves the prioritise.js order', async () => {
    const c = { from() { throw new Error('db'); } };
    expect(await reorderForLeader({ client: c, leaderUserId: LEADER, rows: ROWS })).toBe(ROWS);
  });
});

describe('on for this leader', () => {
  const tables = () => ({
    ...ON,
    tde_visit_recommendations: [{ teacher_id: 'u3', primary_reason: 'escalate_coach', due_on: '2026-12-20', created_at: '2026-12-16T00:00:00Z' }],
    coaching_sessions: [{ user_id: 'u1', created_at: '2026-10-01T00:00:00Z' }, { user_id: 'u2', created_at: '2026-11-15T00:00:00Z' }],
  });
  // app_settings is read three times (tde_visits, tde_live, rules lives in tde_engine_rules): the fake returns the first row for any key
  const live = (t) => ({ ...t, app_settings: [{ value: { on: true, config_version: 'live-1', coaches: [LEADER] } }] });

  test('recommended first, then never observed (off-Rumi too), then oldest last HITL (anybody\'s)', async () => {
    const out = await reorderForLeader({ client: client(live(tables())), leaderUserId: LEADER, rows: ROWS });
    expect(out.map((r) => r.teacher_ext_id)).toEqual(['9203', '9204', '9201', '9202']);
    expect(out[0]).toMatchObject({ tdeRecommended: true, tdeReason: 'escalate_coach', tdeDueOn: '2026-12-20' });
    expect(out[3].tdeRecommended).toBeUndefined();
  });

  test('a recommendation a HITL observation has already answered is not offered', async () => {
    const t = tables();
    t.coaching_sessions.push({ user_id: 'u3', created_at: '2026-12-17T00:00:00Z' });
    const out = await reorderForLeader({ client: client(live(t)), leaderUserId: LEADER, rows: ROWS });
    expect(out.find((r) => r.teacher_ext_id === '9203').tdeRecommended).toBeUndefined();
  });

  test('every teacher stays exactly once, none added or dropped', async () => {
    const out = await reorderForLeader({ client: client(live(tables())), leaderUserId: LEADER, rows: ROWS });
    expect(out.map((r) => r.teacher_ext_id).sort()).toEqual(ROWS.map((r) => r.teacher_ext_id).sort());
  });
});

describe('the picker is wired to it', () => {
  const fs = require('fs');
  const path = require('path');
  const src = fs.readFileSync(path.join(__dirname, '../../shared/services/observe/assignment/leader-source.js'), 'utf8');
  test('listTeachers hands the prioritised rows to reorderForLeader and returns what it gives back; prioritise.js itself is untouched', () => {
    expect(src).toMatch(/require\('\.\/tde-visit-order'\)/);
    expect(src).toMatch(/return reorderForLeader\(\{ leaderUserId, rows: orderTeachers\(rows, \{ today \}\) \}\);/);
    const prioritise = fs.readFileSync(path.join(__dirname, '../../shared/services/observe/assignment/prioritise.js'), 'utf8');
    expect(prioritise).not.toMatch(/tde/i);
  });
});
