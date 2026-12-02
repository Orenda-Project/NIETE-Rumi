'use strict';
// bd-epxj54.3 — replay: every teacher's history in date order -> final focus row + the event log.
const replay = require('../../bot/shared/services/teacher-development/replay');
const engine = require('../../bot/shared/services/teacher-development/engine');
const { cfg, rep, LOW, HIGH, iso } = require('./helpers');

const history = [LOW, LOW, LOW, HIGH, HIGH, HIGH, HIGH].map((v, i) => rep(i * 3, { E: v }, { id: `h${i}` }));

describe('replayTeacher', () => {
  test('sorts by date, so shuffled input gives the same result', () => {
    const a = replay.replayTeacher(cfg, 'T01', history);
    const b = replay.replayTeacher(cfg, 'T01', [...history].reverse());
    expect(b.events).toEqual(a.events);
    expect(b.state).toEqual(a.state);
  });

  test('events carry the teacher id and the run id; all dry run', () => {
    const r = replay.replayTeacher(cfg, 'T01', history, { runId: 'run-1' });
    expect(r.events.length).toBeGreaterThan(0);
    for (const e of r.events) expect(e).toMatchObject({ teacher_id: 'T01', run_id: 'run-1', dry_run: true });
  });

  test('the final state equals driving step by step', () => {
    const C = engine.prepareConfig(cfg);
    let s = engine.initialState();
    for (const r of history) s = engine.step(s, r, C).state;
    expect(replay.replayTeacher(cfg, 'T01', history).state).toEqual(s);
  });

  test('asOf runs a closing tick, so a stuck teacher with no new report is escalated', () => {
    const lows = [0, 2, 4].map((d) => rep(d, { E: LOW }));
    const r = replay.replayTeacher(cfg, 'T02', lows, { asOf: iso(60) });
    expect(r.events.map((e) => e.event_type)).toContain('escalate_coach');
    const none = replay.replayTeacher(cfg, 'T02', lows);
    expect(none.events.map((e) => e.event_type)).not.toContain('escalate_coach');
  });
});

describe('rows for the tde_ tables', () => {
  const r = replay.replayTeacher(cfg, 'T01', [0, 2, 4, 6].map((d) => rep(d, { E: LOW })), { runId: 'run-1' });

  test('focusRow: one row per teacher, shaped like tde_focus', () => {
    const row = replay.focusRow(cfg, 'T01', r.state, 'run-1');
    expect(row).toMatchObject({ config_version: 'v1', teacher_id: 'T01', skill_code: 'E', level_at_start: 1, sessions_since: 1, run_id: 'run-1' });
    expect(JSON.parse(row.return_queue)).toEqual([]);
    expect(typeof JSON.parse(row.state)).toBe('object');
  });

  test('focusRow with no focus: skill_code null', () => {
    const none = replay.replayTeacher(cfg, 'T03', [0, 2, 4].map((d) => rep(d)));
    expect(replay.focusRow(cfg, 'T03', none.state, 'x').skill_code).toBeNull();
  });

  test('eventRows: shaped like tde_engine_events, dry_run always 1, payload JSON text', () => {
    const rows = replay.eventRows(cfg, r.events);
    expect(rows[0]).toMatchObject({ config_version: 'v1', teacher_id: 'T01', dry_run: 1 });
    expect(typeof JSON.parse(rows[0].payload)).toBe('object');
    expect(rows.every((x) => ['focus_set', 'focus_hold', 'focus_cleared', 'focus_switched', 'regression_queued', 'nudge_training', 'escalate_coach', 'no_focus'].includes(x.event_type))).toBe(true);
  });
});

describe('configFromRows', () => {
  test('builds the engine config from tde_ table rows (rule_value is JSON text)', () => {
    const rows = {
      version: 'v1',
      skills: cfg.skills,
      indicator_skill_map: cfg.indicator_skill_map,
      training_skill_map: cfg.training_skill_map,
      level_bands: cfg.level_bands,
      source_weights: cfg.source_weights,
      engine_rules: cfg.engine_rules.map((x) => ({ rule_key: x.rule_key, rule_value: JSON.stringify(x.value) })),
    };
    const c = replay.configFromRows(rows);
    expect(c.engine_rules.find((x) => x.rule_key === 'hold.min_days_on_focus').value).toBe(7);
    expect(c.engine_rules.find((x) => x.rule_key === 'events.dry_run').value).toBe(true);
  });
});
