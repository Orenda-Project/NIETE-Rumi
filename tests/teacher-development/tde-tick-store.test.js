'use strict';
// queue #489 — the Supabase adapter behind the tick: which table, which filter, which upsert key. A recording fake stands in for the client.
const { cfg } = require('./helpers');

function fakeClient(tables = {}) {
  const calls = [];
  const client = {
    calls,
    from(table) {
      const q = { table, filters: [], op: 'select', order: null, limit: null, range: null, rows: null, onConflict: null };
      calls.push(q);
      const b = {
        select() { return b; },
        eq(c, v) { q.filters.push(['eq', c, v]); return b; },
        neq(c, v) { q.filters.push(['neq', c, v]); return b; },
        lt(c, v) { q.filters.push(['lt', c, v]); return b; },
        gte(c, v) { q.filters.push(['gte', c, v]); return b; },
        in(c, v) { q.filters.push(['in', c, v]); return b; },
        is(c, v) { q.filters.push(['is', c, v]); return b; },
        not(c, o, v) { q.filters.push(['not', c, o, v]); return b; },
        order(c, o) { q.order = [c, o]; return b; },
        limit(n) { q.limit = n; return b; },
        range(a, z) { q.range = [a, z]; return b; },
        upsert(rows, opts) { q.op = 'upsert'; q.rows = rows; q.onConflict = opts && opts.onConflict; return b; },
        maybeSingle: async () => ({ data: (tables[table] || [])[0] || null, error: null }),
        then(res) {
          if (q.op === 'upsert') return res({ data: null, error: tables.__error === table ? { message: 'denied' } : null });
          let rows = tables[table] || [];
          if (q.range) rows = rows.slice(q.range[0], q.range[1] + 1);
          return res({ data: rows, error: tables.__error === table ? { message: 'denied' } : null });
        },
      };
      return b;
    },
  };
  return client;
}

const { supabaseStore } = require('../../bot/shared/services/teacher-development/tde-tick-store');
const T = '11111111-1111-4111-8111-111111111111';

test('getSetting / getRule read one row and unwrap the value', async () => {
  const c = fakeClient({ app_settings: [{ value: { on: true } }], tde_engine_rules: [{ rule_value: '03:00' }] });
  const s = supabaseStore(c);
  expect(await s.getSetting('tde_live')).toEqual({ on: true });
  expect(await s.getRule('live-1', 'tick.time_pkt')).toBe('03:00');
  expect(c.calls[0].filters).toContainEqual(['eq', 'key', 'tde_live']);
  expect(c.calls[1].filters).toEqual(expect.arrayContaining([['eq', 'config_version', 'live-1'], ['eq', 'rule_key', 'tick.time_pkt']]));
});

test('loadConfig assembles the engine config from the six config tables of ONE version', async () => {
  const c = fakeClient({
    tde_skills: cfg.skills.map((x) => ({ code: x.code, name_en: x.name_en, rank: x.rank })),
    tde_indicator_skill_map: cfg.indicator_skill_map,
    tde_training_skill_map: cfg.training_skill_map,
    tde_level_bands: cfg.level_bands,
    tde_source_weights: cfg.source_weights,
    tde_engine_rules: cfg.engine_rules.map((r) => ({ rule_key: r.rule_key, rule_value: r.value })),
  });
  const config = await supabaseStore(c).loadConfig('live-1');
  expect(config.version).toBe('live-1');
  expect(config.skills).toHaveLength(cfg.skills.length);
  expect(config.engine_rules.find((r) => r.rule_key === 'hold.min_days_on_focus').value).toBe(7);
  for (const q of c.calls) expect(q.filters).toContainEqual(['eq', 'config_version', 'live-1']);
  expect(new Set(c.calls.map((q) => q.table))).toEqual(new Set(['tde_skills', 'tde_indicator_skill_map', 'tde_training_skill_map', 'tde_level_bands', 'tde_source_weights', 'tde_engine_rules']));
});

test('loadConfig: a version with no skills is null (nothing to tick)', async () => {
  expect(await supabaseStore(fakeClient({})).loadConfig('nope')).toBeNull();
});

test('listEnrolled: the active enrolments of the version', async () => {
  const c = fakeClient({ tde_enrolments: [{ teacher_id: T, since: '2026-12-11' }] });
  expect(await supabaseStore(c).listEnrolled('live-1')).toEqual([{ teacher_id: T, since: '2026-12-11' }]);
  expect(c.calls[0].filters).toEqual(expect.arrayContaining([['eq', 'config_version', 'live-1'], ['eq', 'is_active', true]]));
});

test('loadSnapshot: the newest snapshot of an EARLIER date; loadAnySnapshot: the newest of another version', async () => {
  const c = fakeClient({ tde_tick_snapshots: [{ config_version: 'v1', tick_date: '2026-10-05', state: { n_reports: 3 } }] });
  const s = supabaseStore(c);
  expect(await s.loadSnapshot('live-1', T, '2026-10-06')).toEqual({ tick_date: '2026-10-05', state: { n_reports: 3 } });
  expect(c.calls[0].filters).toEqual(expect.arrayContaining([['eq', 'config_version', 'live-1'], ['eq', 'teacher_id', T], ['lt', 'tick_date', '2026-10-06']]));
  expect(c.calls[0].order).toEqual(['tick_date', { ascending: false }]);
  expect(await s.loadAnySnapshot(T, 'live-1')).toMatchObject({ config_version: 'v1', tick_date: '2026-10-05' });
  expect(c.calls[1].filters).toContainEqual(['neq', 'config_version', 'live-1']);
});

test('fetchReports: the T2 filter, paged, mapped to engine reports, cut at asOf', async () => {
  const row = (i, at) => ({ id: `s${i}`, user_id: T, framework: 'fico17_v6', observer_user_id: null, analysis_completed_at: at, completed_at: at, created_at: at, analysis_data: { domains: { a: { indicators: [{ id: 'D5', result: '3' }] } } } });
  const c = fakeClient({ coaching_sessions: [row(1, '2026-11-01T10:00:00Z'), row(2, '2026-11-02T10:00:00Z'), row(3, '2026-11-09T10:00:00Z')] });
  const out = await supabaseStore(c, { pageSize: 2 }).fetchReports(T, { afterIso: '2026-10-06T00:00:00Z', uptoIso: '2026-11-05T00:00:00Z', createdSinceIso: null });
  expect(out.map((r) => r.report_id)).toEqual(['s1', 's2']); // s3 is after asOf
  expect(out[0]).toMatchObject({ source: 'dc', rubric: 'fico_v6', levels: { D5: 3 } });
  const f = c.calls[0].filters;
  expect(f).toEqual(expect.arrayContaining([['eq', 'user_id', T], ['in', 'status', ['completed', 'observer_review_complete']], ['in', 'framework', ['fico', 'fico17_v6', 'fico_s_v1_2']]]));
  expect(f).toContainEqual(['is', 'duplicate_of_session_id', null]);
  expect(f).toContainEqual(['not', 'analysis_data', 'is', null]);
  expect(c.calls.length).toBeGreaterThan(1); // paged
});

test('saveTeacher: one upsert per table, each on its own key; events carry the key columns; dry runs write no focus', async () => {
  const c = fakeClient({});
  const s = supabaseStore(c);
  const base = { snapshot: { tick_date: '2026-10-12', skill_code: 'S1', state: {}, standings: [], is_dry_run: true, run_id: 'r' }, events: [{ event_type: 'focus_set', rule_key: 'focus.pick', skill_code: 'S1', event_at: '2026-10-12T00:00:00Z', dry_run: true, payload: {}, run_id: 'r', tick_date: '2026-10-12' }], focus: null, readings: [], standings: [] };
  await s.saveTeacher('live-1', T, base);
  expect(c.calls.map((q) => q.table)).toEqual(['tde_tick_snapshots', 'tde_engine_events']);
  expect(c.calls[0].onConflict).toBe('config_version,teacher_id,tick_date');
  expect(c.calls[1].onConflict).toBe('config_version,teacher_id,tick_date,rule_key,skill_key');
  expect(c.calls[1].rows[0]).toMatchObject({ config_version: 'live-1', teacher_id: T, skill_key: 'S1', dry_run: true });

  const c2 = fakeClient({});
  await supabaseStore(c2).saveTeacher('live-1', T, { ...base, snapshot: { ...base.snapshot, is_dry_run: false }, focus: { skill_code: 'S1', level_at_start: 1, since: null, sessions_since: 0, return_queue: [], state: {}, run_id: 'r' }, readings: [{ session_id: 's1', skill_code: 'S1', source: 'dc', rubric: 'fico_v6', mean_level: 3, n_indicators: 1, read_at: 'x', run_id: 'r' }], standings: [{ skill_code: 'S1', avg_level: 3, level: 3, n_reports: 3, n_v6: 3, confidence: 0.6, computed_at: 'x', run_id: 'r' }] });
  const byTable = Object.fromEntries(c2.calls.map((q) => [q.table, q.onConflict]));
  expect(byTable).toEqual({
    tde_tick_snapshots: 'config_version,teacher_id,tick_date',
    tde_engine_events: 'config_version,teacher_id,tick_date,rule_key,skill_key',
    tde_focus: 'config_version,teacher_id',
    tde_skill_readings: 'config_version,session_id,skill_code',
    tde_skill_standing: 'config_version,teacher_id,skill_code',
  });
});

test('a failed write throws (the teacher is counted as failed and retried)', async () => {
  const c = fakeClient({ __error: 'tde_engine_events' });
  await expect(supabaseStore(c).saveTeacher('live-1', T, { snapshot: { tick_date: 'd', state: {} }, events: [{ rule_key: 'a', skill_code: null }], focus: null })).rejects.toThrow(/tde_engine_events/);
});
