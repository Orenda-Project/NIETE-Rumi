'use strict';
// queue #489 (TDE v2 tick core) — the time rules and the phase 2 rules of the engine. Red first.
// engine.tick(state, asOfIso, config) is the nightly evaluation: time alone moves a teacher (hold 7 days, stuck 30 days,
// coach window 21 days, nudge, inactivity). Phase 2 rules (maintenance, coach window, spacing, recalibration) are
// tde_engine_rules rows: absent = today's v1 behaviour, so every v1 test stays green.
const engine = require('../../bot/shared/services/teacher-development/engine');
const { cfg, rep, withRules, deepFreeze, types, iso, LOW, HIGH } = require('./helpers');

// Add (or replace) rule rows on top of a config, as the migration does for live-1.
function withRows(base, rows) {
  const c = JSON.parse(JSON.stringify(base));
  for (const [k, v] of Object.entries(rows)) {
    const row = c.engine_rules.find((r) => r.rule_key === k);
    if (row) row.value = v; else c.engine_rules.push({ rule_key: k, value: v });
  }
  return c;
}
function run(config, reports, state0) {
  const C = engine.prepareConfig(deepFreeze(JSON.parse(JSON.stringify(config))));
  let state = state0 || engine.initialState();
  const steps = [];
  for (const r of reports) {
    const out = engine.step(state, r, C);
    steps.push(out);
    state = out.state;
  }
  return { C, state, steps, events: steps.flatMap((s) => s.events) };
}
const only = (events, ...t) => events.filter((e) => t.includes(e.event_type));

// A small, fast config: standings over the last 2 reports, a skill is picked from 2, a clear needs one confirming report.
const FAST = { 'standing.window_reports': 2, 'standing.min_reports_to_act': 2, 'hold.sessions_after_rise': 1, 'hold.min_days_on_focus': 0, 'nudge.max_per_skill': 0, 'stuck.days_without_rise': 9999, 'stuck.ai_coachings_without_rise': 9999 };

describe('events name the rule that made them (the upsert key of tde_engine_events)', () => {
  test('every engine event carries `rule`', () => {
    const { events } = run(cfg, [0, 2, 4, 6, 8].map((d) => rep(d, { E: LOW })));
    expect(events.length).toBeGreaterThan(0);
    for (const e of events) expect(typeof e.rule).toBe('string');
    expect(only(events, 'focus_set')[0].rule).toBe('focus.pick');
    expect(only(events, 'nudge_training')[0].rule).toBe('nudge');
  });
});

describe('time rule: hold 7 days fires with no new report', () => {
  const rs = [LOW, LOW, LOW, HIGH, HIGH, HIGH, HIGH].map((v, i) => rep(i * 1, { E: v })); // a report a day

  test('the rise is confirmed by reports, but the 7 days on focus are not up: a tick before them holds, a tick after clears', () => {
    const { state, C } = run(cfg, rs);
    expect(state.focus).toMatchObject({ skill: 'E' });
    expect(engine.tick(state, iso(6), C).events).toEqual([]); // 4 days on focus
    const t = engine.tick(state, iso(12), C);
    expect(types(t.events)).toContain('focus_cleared');
    const cleared = only(t.events, 'focus_cleared')[0];
    expect(cleared).toMatchObject({ skill_code: 'E', event_at: iso(12), rule: 'hold' });
    expect(t.state.focus).toBeNull();
    expect(t.state.cleared.E).toBeDefined();
  });

  test('a rise that is NOT confirmed by enough reports never clears on time alone', () => {
    const { state, C } = run(cfg, [LOW, LOW, LOW, HIGH].map((v, i) => rep(i, { E: v })));
    expect(only(engine.tick(state, iso(60), C).events, 'focus_cleared')).toHaveLength(0);
  });

  test('tick is pure and repeatable', () => {
    const { state, C } = run(cfg, rs);
    const frozen = deepFreeze(JSON.parse(JSON.stringify(state)));
    expect(engine.tick(frozen, iso(12), C)).toEqual(engine.tick(frozen, iso(12), C));
  });
});

describe('time rule: nudge without a new report', () => {
  const lows = [0, 2, 4].map((d) => rep(d, { E: LOW }));
  const conf = withRows(cfg, { 'nudge.after_sessions_without_rise': 99, 'nudge.after_days_without_rise': 14, 'stuck.days_without_rise': 999 });

  test('off unless nudge.after_days_without_rise is a row', () => {
    const { state, C } = run(cfg, lows);
    expect(engine.tick(state, iso(30), C).events.filter((e) => e.event_type === 'nudge_training')).toEqual([]);
  });

  test('with the row: a nudge once the focus has gone 14 days without a rise, the next one 14 days later, then the cap', () => {
    const { state, C } = run(conf, lows);
    expect(engine.tick(state, iso(10), C).events).toEqual([]);
    const a = engine.tick(state, iso(20), C);
    expect(types(a.events)).toEqual(['nudge_training']);
    expect(a.events[0]).toMatchObject({ skill_code: 'E', rule: 'nudge', payload: { nudge_no: 1, sent: false } });
    expect(a.events[0].payload.courses.length).toBeGreaterThan(0);
    expect(engine.tick(a.state, iso(25), C).events).toEqual([]); // not again within 14 days
    const b = engine.tick(a.state, iso(35), C);
    expect(types(b.events)).toEqual(['nudge_training']);
    expect(b.events[0].payload.nudge_no).toBe(2);
    expect(engine.tick(b.state, iso(60), C).events).toEqual([]); // nudge.max_per_skill = 2
  });
});

describe('inactivity rule: no AI coaching (DC) in X days -> an inactive event', () => {
  const conf = withRows(cfg, { 'inactivity.days_without_dc': 7, 'inactivity.repeat_after_days': 7 });
  const dc = (d) => rep(d, {}, { source: 'dc' });

  test('absent row: the rule is off', () => {
    const { state, C } = run(cfg, [dc(0)]);
    expect(only(engine.tick(state, iso(60), C).events, 'inactive')).toEqual([]);
  });

  test('fires after X days since the last DC, then again only after the repeat window', () => {
    const { state, C } = run(conf, [dc(0)]);
    expect(engine.tick(state, iso(5), C).events).toEqual([]);
    const a = engine.tick(state, iso(8), C);
    expect(types(a.events)).toEqual(['inactive']);
    expect(a.events[0]).toMatchObject({ skill_code: null, rule: 'inactivity', event_at: iso(8), payload: { days_since_dc: 8, last_dc_at: iso(0), sent: false } });
    expect(engine.tick(a.state, iso(10), C).events).toEqual([]);
    expect(types(engine.tick(a.state, iso(16), C).events)).toEqual(['inactive']);
  });

  test('a coach (HITL) report is not an AI coaching: it does not reset the clock', () => {
    const { state, C } = run(conf, [dc(0), rep(6, {}, { source: 'hitl' })]);
    expect(types(engine.tick(state, iso(9), C).events)).toEqual(['inactive']);
  });

  test('a new DC report resets the clock', () => {
    const { state, C } = run(conf, [dc(0), dc(6)]);
    expect(engine.tick(state, iso(9), C).events).toEqual([]);
    expect(types(engine.tick(state, iso(14), C).events)).toEqual(['inactive']);
  });

  test('a teacher the engine has never seen a report from is counted from the first tick', () => {
    const C = engine.prepareConfig(conf);
    const first = engine.tick(engine.initialState(), iso(0), C);
    expect(first.events).toEqual([]);
    expect(types(engine.tick(first.state, iso(8), C).events)).toEqual(['inactive']);
  });
});

describe('phase 2: maintenance (every skill Strong: no focus, still watching)', () => {
  const conf = withRows(withRules(FAST), { 'maintenance.enabled': true, 'maintenance.slip_hold_reports': 2 });
  // E low twice -> focus; E recovers and clears; nothing needs work. Then E slips.
  const up = [LOW, LOW, HIGH, HIGH].map((v, i) => rep(i * 2, { E: v }));

  test('off (row absent): nothing needs work stays a quiet no_focus, and a slip is picked at once', () => {
    const { events, state } = run(withRules(FAST), up.concat([rep(8, { E: LOW })]));
    expect(only(events, 'maintenance_entered')).toHaveLength(0);
    expect(state.mode).toBeFalsy();
    expect(state.focus).toMatchObject({ skill: 'E' });
  });

  test('on: clearing the last skill that needed work enters maintenance (one event), no focus', () => {
    const { events, state } = run(conf, up);
    const m = only(events, 'maintenance_entered');
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ skill_code: null, rule: 'maintenance' });
    expect(state.mode).toBe('maintenance');
    expect(state.focus).toBeNull();
  });

  test('a slip must hold for 2 reports before it becomes the focus', () => {
    const slip1 = run(conf, up.concat([rep(8, { E: LOW })]));
    expect(slip1.state.focus).toBeNull();
    expect(only(slip1.events, 'focus_set')).toHaveLength(1); // only the original pick
    const slip2 = run(conf, up.concat([rep(8, { E: LOW }), rep(10, { E: LOW })]));
    expect(slip2.state.focus).toMatchObject({ skill: 'E' });
    expect(slip2.state.mode).toBeFalsy();
  });

  test('a slip that recovers before it has held long enough is forgotten', () => {
    const slow = withRows(conf, { 'maintenance.slip_hold_reports': 3 });
    const { state } = run(slow, up.concat([rep(8, { E: LOW }), rep(10, { E: HIGH }), rep(12, { E: HIGH })]));
    expect(state.focus).toBeNull();
    expect(state.mode).toBe('maintenance');
    expect(state.slips || {}).toEqual({});
  });
});

describe('phase 2: spacing — a slipped skill waits for X other skills (severe slips skip the wait)', () => {
  // Three weak skills E (rank 1), A (2), B (3). Each report names every skill's value.
  const r = (d, v) => rep(d, v);
  const L = LOW;
  const H = HIGH;
  const history = [
    r(0, { E: L, A: L, B: L }), r(2, { E: L, A: L, B: L }), // E is picked (rank breaks the tie)
    r(4, { E: H, A: L, B: L }), r(6, { E: H, A: L, B: L }), // E clears -> A is picked
    r(8, { E: L, A: L, B: L }), // E slips while A is the focus (avg 2.5 -> a 1-band drop)
    r(10, { E: H, A: H, B: L }), r(12, { E: L, A: H, B: L }), // A rises and clears; E hovers one band down (never two: not severe)
  ];

  test('X = 1 (today): the slipped skill returns the moment the current focus clears', () => {
    const { state, events } = run(withRows(withRules(FAST), { 'regression.min_skills_between': 1 }), history);
    expect(only(events, 'regression_queued')).toHaveLength(1);
    expect(state.focus).toMatchObject({ skill: 'E' });
  });

  test('X = 2: the slipped skill waits one more focus; B goes first, then E returns', () => {
    const conf = withRows(withRules(FAST), { 'regression.min_skills_between': 2 });
    const a = run(conf, history);
    expect(only(a.events, 'regression_queued')).toHaveLength(1);
    expect(a.state.focus).toMatchObject({ skill: 'B' });
    expect(a.state.queue).toEqual(['E']);
    const b = run(conf, history.concat([rep(14, { E: H, A: H, B: H }), rep(16, { E: L, A: H, B: H })])); // B clears
    expect(b.state.focus).toMatchObject({ skill: 'E' });
    expect(b.state.queue).toEqual([]);
  });

  test('X shrinks to what is available: if the slipped skill is the only one that needs work it returns at once', () => {
    const conf = withRows(withRules(FAST), { 'regression.min_skills_between': 2 });
    const rs = [
      r(0, { E: L }), r(2, { E: L }), r(4, { E: H }), r(6, { E: H }), // E clears; nothing else needs work
      r(8, { E: L }), r(10, { E: L }), // E slips back down
    ];
    expect(run(conf, rs).state.focus).toMatchObject({ skill: 'E' });
  });

  test('a severe slip (2 bands, to Focus area) skips the spacing but still waits for the current focus to clear', () => {
    const conf = withRows(withRules(FAST), { 'regression.min_skills_between': 3, 'regression.severe_drop_bands': 2 });
    const severe = [
      r(0, { E: L, A: L, B: L }), r(2, { E: L, A: L, B: L }),
      r(4, { E: H, A: L, B: L }), r(6, { E: H, A: L, B: L }), // E clears, A picked
      r(8, { E: L, A: L, B: L }), r(10, { E: L, A: L, B: L }), // E falls from Strong (3) to Focus area (1)
    ];
    const mid = run(conf, severe);
    expect(mid.state.focus).toMatchObject({ skill: 'A' }); // waits for A
    const after = run(conf, severe.concat([r(12, { E: L, A: H, B: L }), r(14, { E: L, A: H, B: L })]));
    expect(after.state.focus).toMatchObject({ skill: 'E' }); // spacing 3 skipped
  });
});

describe('phase 2: coach window (a stuck focus gets a coach cycle, then rests)', () => {
  const conf = withRows(withRules({ 'nudge.max_per_skill': 0, 'stuck.ai_coachings_without_rise': 3 }), {
    'coach_window.enabled': true, 'coach_window.reports': 2, 'coach_window.days': 21, 'coach_window.rest_skills_between': 2,
  });
  const lows = (days) => days.map((d) => rep(d, { E: LOW }));
  const stuck = lows([0, 2, 4, 6, 8, 10]); // 3 AI coachings on the focus -> escalation at day 10

  test('off (row absent): an escalation opens nothing', () => {
    const { state } = run(withRules({ 'nudge.max_per_skill': 0 }), stuck);
    expect(state.coach_window).toBeFalsy();
  });

  test('escalation opens a coach window: its own event, the stuck clocks restart', () => {
    const { events, state } = run(conf, stuck);
    expect(only(events, 'escalate_coach')).toHaveLength(1);
    const w = only(events, 'coach_window_opened');
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ skill_code: 'E', rule: 'coach_window', payload: { window_reports: 2, window_days: 21 } });
    expect(state.coach_window).toMatchObject({ skill: 'E', opened_at: iso(10), reports: 0 });
    expect(state.focus.no_rise_dc).toBe(0);
  });

  test('flat after 2 reports: the skill rests and the focus moves on', () => {
    const { events, state } = run(conf, stuck.concat(lows([12, 14])));
    const rested = only(events, 'skill_rested');
    expect(rested).toHaveLength(1);
    expect(rested[0]).toMatchObject({ skill_code: 'E', rule: 'coach_window', payload: { reason: 'reports', reports: 2 } });
    expect(state.coach_window).toBeFalsy();
    // E is the only skill that needs work, so its rest shrinks to nothing: it is picked again at once, with fresh clocks
    const back = only(events, 'focus_switched');
    expect(back).toHaveLength(1);
    expect(back[0].payload).toMatchObject({ from: 'E', reason: 'rested_return' });
    expect(state.focus).toMatchObject({ skill: 'E', since: stuck.concat(lows([12, 14]))[7].report_at, no_rise_dc: 0 });
  });

  test('flat after 21 days with no report: the tick rests the skill', () => {
    const { state, C } = run(conf, stuck);
    expect(engine.tick(state, iso(25), C).events.filter((e) => e.event_type === 'skill_rested')).toEqual([]);
    const t = engine.tick(state, iso(32), C);
    const rested = only(t.events, 'skill_rested');
    expect(rested).toHaveLength(1);
    expect(rested[0].payload).toMatchObject({ reason: 'days' });
  });

  test('a rise inside the window closes it and the usual confirming applies', () => {
    const { state, events } = run(conf, stuck.concat([rep(12, { E: HIGH }), rep(14, { E: HIGH })]));
    expect(state.coach_window).toBeFalsy();
    expect(only(events, 'skill_rested')).toHaveLength(0);
  });

  test('while a window is open the skill is not escalated again', () => {
    const { events } = run(conf, stuck.concat(lows([11, 12])));
    expect(only(events, 'escalate_coach')).toHaveLength(1);
  });
});

describe('phase 2: recalibration — the skill set or a map changes: keep the teacher steady', () => {
  const conf = withRows(withRules(FAST), { 'recalibration.grace_reports': 2 });
  const C = engine.prepareConfig(conf);
  const rising = run(conf, [LOW, LOW, HIGH].map((v, i) => rep(i * 2, { E: v }))); // E focus, risen once

  test('carryState maps the old skill to the new one and keeps focus, clocks, cleared marks, queue', () => {
    const out = engine.carryState(rising.state, C, { from: 'v1', to: 'v2', skillMap: { E: 'S9' } });
    expect(out.state.focus).toMatchObject({ skill: 'S9', level_at_start: rising.state.focus.level_at_start, since: rising.state.focus.since });
    expect(out.state.readings.S9).toEqual(rising.state.readings.E);
    expect(out.state.readings.E).toBeUndefined();
    expect(out.state.carried_from).toBe('v1');
    expect(out.state.grace).toBe(2);
    const ev = only(out.events, 'recalibrated');
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ rule: 'recalibration', payload: { from: 'v1', to: 'v2', grace_reports: 2, focus_before: 'E', focus_after: 'S9' } });
  });

  test('skills without a mapping keep their code (identity by default)', () => {
    const out = engine.carryState(rising.state, C, { from: 'v1', to: 'v2' });
    expect(out.state.focus.skill).toBe('E');
  });

  test('cleared marks, queue and rested follow the map too', () => {
    const s = { ...rising.state, cleared: { A: { level: 3, at: iso(1) } }, queue: ['B'], rested: { D: { seq: 1 } } };
    const out = engine.carryState(s, C, { from: 'v1', to: 'v2', skillMap: { A: 'X1', B: 'X2', D: 'X3' } });
    expect(Object.keys(out.state.cleared)).toEqual(['X1']);
    expect(out.state.queue).toEqual(['X2']);
    expect(Object.keys(out.state.rested)).toEqual(['X3']);
  });

  test('the 2-report grace: the focus may not clear or switch until two reports have passed', () => {
    const carried = engine.carryState(rising.state, C, { from: 'v1', to: 'v1' });
    const more = [rep(6, { E: HIGH }), rep(8, { E: HIGH }), rep(10, { E: HIGH })];
    const noGrace = run(conf, more, rising.state);
    expect(only(noGrace.events, 'focus_cleared')).toHaveLength(1);
    const withGrace = run(conf, more, carried.state);
    expect(only(withGrace.steps[0].events, 'focus_cleared')).toHaveLength(0);
    expect(only(withGrace.steps[1].events, 'focus_cleared')).toHaveLength(0);
    expect(withGrace.state.grace).toBe(0);
    expect(only(withGrace.steps[2].events, 'focus_cleared')).toHaveLength(1);
  });

  test('grace_reports 0 (or absent) carries without a grace', () => {
    const c0 = engine.prepareConfig(withRules(FAST));
    expect(engine.carryState(rising.state, c0, { from: 'v1', to: 'v2' }).state.grace || 0).toBe(0);
  });
});

// The spec (doc 488, "What a tick enables"): a teacher who was simply not observed is not counted as stuck.
describe('time rules: not observed is not stuck', () => {
  const base = { 'stuck.days_without_rise': 30, 'stuck.ai_coachings_without_rise': 999, 'nudge.after_sessions_without_rise': 99, 'nudge.after_days_without_rise': 14 };
  const lows = [0, 2, 4].map((d) => rep(d, { E: LOW }));

  test('v1 (no inactivity row): 30 flat days still escalate, observed or not', () => {
    const { state, C } = run(withRows(cfg, base), lows);
    expect(types(engine.tick(state, iso(40), C).events)).toContain('escalate_coach');
  });

  test('with the inactivity row: no DC for X days means inactive, neither stuck nor nudged by days', () => {
    const { state, C } = run(withRows(cfg, { ...base, 'inactivity.days_without_dc': 7 }), lows);
    const t = types(engine.tick(state, iso(40), C).events);
    expect(t).toContain('inactive');
    expect(t).not.toContain('escalate_coach');
    expect(t).not.toContain('nudge_training');
  });

  test('observed inside the last X days and still flat: stuck by days fires', () => {
    const conf = withRows(cfg, { ...base, 'inactivity.days_without_dc': 7 });
    const reports = [0, 2, 4, 12, 20, 28].map((d) => rep(d, { E: LOW }));
    const { state, C } = run(conf, reports);
    expect(types(engine.tick(state, iso(34), C).events)).toContain('escalate_coach'); // 6 days after her last DC: observed
  });
});
