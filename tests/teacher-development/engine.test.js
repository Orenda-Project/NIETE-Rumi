'use strict';
// bd-epxj54.3 — the skill developing engine, one describe per rule of plan v4. Red first.
// Engine = pure: (state, report, config) -> { state, events, standings }.
const engine = require('../../bot/shared/services/teacher-development/engine');
const { cfg, rep, withRules, deepFreeze, types, LOW, MID, HIGH } = require('./helpers');

// Run reports through step in order; returns every step's result.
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

describe('purity and shape', () => {
  test('step never mutates state, report or config, and is repeatable', () => {
    const C = engine.prepareConfig(deepFreeze(JSON.parse(JSON.stringify(cfg))));
    const s0 = deepFreeze(engine.initialState());
    const r = deepFreeze(rep(0, { E: LOW }));
    const a = engine.step(s0, r, C);
    const b = engine.step(s0, r, C);
    expect(a).toEqual(b);
    expect(a.state).not.toBe(s0);
  });

  test('every event is dry run, stamped with the report date, and one of the 8 contract types', () => {
    const { events } = run(cfg, [rep(0, { E: LOW }), rep(2, { E: LOW }), rep(4, { E: LOW }), rep(6, { E: LOW })]);
    const allowed = ['focus_set', 'focus_hold', 'focus_cleared', 'focus_switched', 'regression_queued', 'nudge_training', 'escalate_coach', 'no_focus'];
    expect(events.length).toBeGreaterThan(0);
    for (const e of events) {
      expect(allowed).toContain(e.event_type);
      expect(e.dry_run).toBe(true);
      expect(typeof e.event_at).toBe('string');
      expect(typeof e.payload).toBe('object');
    }
  });

  test('a duplicate report id and an out-of-order report are skipped, state unchanged', () => {
    const r1 = rep(0, { E: LOW }, { id: 'x1' });
    const { state, steps } = run(cfg, [r1, rep(5, { E: LOW }, { id: 'x2' })]);
    const C = engine.prepareConfig(cfg);
    const dup = engine.step(state, r1, C);
    expect(dup).toMatchObject({ skipped: 'duplicate', events: [] });
    expect(dup.state).toEqual(state);
    const old = engine.step(state, rep(1, { E: LOW }, { id: 'x3' }), C);
    expect(old).toMatchObject({ skipped: 'out_of_order', events: [] });
    expect(steps).toHaveLength(2);
  });
});

describe('focus pick', () => {
  test('too few reports: no focus, one no_focus event (not_enough_reports), not repeated', () => {
    const { steps, state } = run(cfg, [rep(0, { E: LOW }), rep(2, { E: LOW })]);
    expect(types(steps[0].events)).toEqual(['no_focus']);
    expect(steps[0].events[0].payload.reason).toBe('not_enough_reports');
    expect(steps[1].events).toEqual([]);
    expect(state.focus).toBeNull();
  });

  test('at 3 reports the lowest band is picked: focus_set with level, since, why', () => {
    const { steps, state } = run(cfg, [rep(0, { E: LOW }), rep(2, { E: LOW }), rep(4, { E: LOW })]);
    expect(types(steps[2].events)).toEqual(['focus_set']);
    expect(steps[2].events[0]).toMatchObject({ skill_code: 'E', payload: { level: 1, reason: 'lowest_level_then_rank' } });
    expect(state.focus).toMatchObject({ skill: 'E', level_at_start: 1, sessions: 0 });
  });

  test('rank breaks a tie: E (rank 1) before A (rank 2) when both are band 1', () => {
    const { state } = run(cfg, [0, 2, 4].map((d) => rep(d, { E: LOW, A: LOW })));
    expect(state.focus.skill).toBe('E');
  });

  test('rank breaks a tie: A before B', () => {
    const { state } = run(cfg, [0, 2, 4].map((d) => rep(d, { A: LOW, B: LOW })));
    expect(state.focus.skill).toBe('A');
  });

  test('a lower band beats a better rank: D at band 1 before A at band 2', () => {
    const { state } = run(cfg, [0, 2, 4].map((d) => rep(d, { A: MID, D: LOW })));
    expect(state.focus.skill).toBe('D');
  });

  test('every skill strong: no focus, no_focus (nothing_needs_work)', () => {
    const { state, steps } = run(cfg, [0, 2, 4].map((d) => rep(d)));
    expect(state.focus).toBeNull();
    expect(steps[0].events[0]).toMatchObject({ event_type: 'no_focus', payload: { reason: 'nothing_needs_work' } });
    expect(steps[2].events).toEqual([]); // the reason did not change: not logged again
  });

  test('a skill needs 3 readings of its own before it is picked (D from one report is not enough)', () => {
    const noD = { levels: { C7: null } };
    const rs = [rep(0, { D: LOW }), rep(2, {}, noD), rep(4, {}, noD)];
    const { state } = run(cfg, rs);
    expect(state.focus).toBeNull();
  });

  test('no-data skills are never picked: G has no reading anywhere', () => {
    const { state, steps } = run(cfg, [0, 2, 4].map((d) => rep(d)));
    expect(engine.standingsFromState(state, engine.prepareConfig(cfg)).find((s) => s.skill_code === 'G').level).toBeNull();
    expect(state.focus).toBeNull();
    expect(steps[2].events.some((e) => e.skill_code === 'G')).toBe(false);
  });

  test('but a skill with data from another rubric is picked: legacy F at band 1', () => {
    const f = (d) => rep(d, {}, { rubric: 'fico_legacy', levels: { B6: LOW, D7: LOW } });
    const { state } = run(cfg, [0, 2, 4].map(f));
    expect(state.focus.skill).toBe('F');
  });

  test('focus.candidate_max_level is read from config: 1 means a band 2 skill is not picked', () => {
    const { state } = run(withRules({ 'focus.candidate_max_level': 1 }), [0, 2, 4].map((d) => rep(d, { B: MID })));
    expect(state.focus).toBeNull();
    const again = run(cfg, [0, 2, 4].map((d) => rep(d, { B: MID })));
    expect(again.state.focus.skill).toBe('B');
  });
});

describe('hold and clear', () => {
  // E at band 1 from day 0; reports every 3 days. Window 5: after the focus is set (3rd report) the
  // average of E goes 1.75 (r4) -> 2.2 (r5, band 2 = a rise) -> 2.8 (r6) -> 3.4 (r7, band 3).
  const spaced = (gap) => [LOW, LOW, LOW, HIGH, HIGH, HIGH, HIGH].map((v, i) => rep(i * gap, { E: v }));

  test('a rise is not enough: focus_hold while the rise is confirmed (0/2, 1/2); focus stays', () => {
    const { steps, state } = run(cfg, spaced(3).slice(0, 6));
    expect(types(steps[4].events)).toEqual(['focus_hold']);
    expect(steps[4].events[0].payload).toMatchObject({ reason: 'confirming_rise', confirmed: 0, needed: 2 });
    expect(only(steps[5].events, 'focus_hold')[0].payload).toMatchObject({ confirmed: 1, needed: 2 });
    expect(state.focus.skill).toBe('E');
  });

  test('rise held for 2 more reports and 7+ days on focus: focus_cleared, then the next pick', () => {
    const { steps, state } = run(cfg, spaced(3));
    expect(types(steps[6].events)).toEqual(['focus_cleared', 'no_focus']);
    expect(steps[6].events[0]).toMatchObject({ skill_code: 'E', payload: { level_at_start: 1, level_now: 3 } });
    expect(state.focus).toBeNull();
    expect(state.cleared.E.level).toBe(3);
  });

  test('stickiness by days: reports a day apart hold (min_days) until 7 days on focus', () => {
    const { steps } = run(cfg, spaced(1).concat([rep(7, { E: HIGH }), rep(9, { E: HIGH })]));
    // focus set on day 2; third confirmation report on day 6 is only 4 days on focus.
    expect(only(steps[6].events, 'focus_hold')[0].payload).toMatchObject({ reason: 'min_days', days_on_focus: 4, days_needed: 7 });
    expect(only(steps[6].events, 'focus_cleared')).toHaveLength(0);
    expect(only(steps[8].events, 'focus_cleared')).toHaveLength(1); // day 9 = 7 days on focus
  });

  test('hold.sessions_after_rise is read from config (0: no extra confirmation, only the 7 days remain)', () => {
    const { steps } = run(withRules({ 'hold.sessions_after_rise': 0 }), spaced(3));
    expect(only(steps[4].events, 'focus_hold')[0].payload.reason).toBe('min_days'); // rise on day 12, 6 days on focus
    expect(only(steps[5].events, 'focus_cleared')).toHaveLength(1); // day 15, 9 days on focus
  });

  test('a rise that falls back resets the confirmation count', () => {
    const c = withRules({ 'standing.window_reports': 2, 'standing.min_reports_to_act': 2, 'nudge.max_per_skill': 0 });
    const vals = [LOW, LOW, HIGH, LOW, LOW, HIGH];
    const { steps } = run(c, vals.map((v, i) => rep(i * 3, { E: v })));
    const holds = steps.flatMap((s) => only(s.events, 'focus_hold')).map((e) => e.payload.confirmed);
    expect(holds).toEqual([0, 1, 0]); // rise, held once, lost (1,1), rise again from 0
  });

  test('the focus never switches while held, even when another skill gets worse', () => {
    const rs = [rep(0, { E: LOW }), rep(2, { E: LOW }), rep(4, { E: LOW }), rep(6, { E: LOW, A: LOW }), rep(8, { E: LOW, A: LOW }), rep(10, { E: LOW, A: LOW })];
    const { state, events } = run(cfg, rs);
    expect(state.focus.skill).toBe('E');
    expect(only(events, 'focus_switched')).toHaveLength(0);
  });
});

describe('regression queue (the operator scenario: A cleared, on C, A slips, finish C, return to A)', () => {
  const c = withRules({ 'standing.window_reports': 2, 'standing.min_reports_to_act': 2, 'hold.sessions_after_rise': 1, 'hold.min_days_on_focus': 0, 'nudge.max_per_skill': 0, 'stuck.ai_coachings_without_rise': 99, 'stuck.days_without_rise': 999 });
  const rs = [
    rep(0, { A: LOW, C: LOW }), rep(3, { A: LOW, C: LOW }), // focus A (rank 2 before C rank 4)
    rep(6, { A: HIGH, C: LOW }), rep(9, { A: HIGH, C: LOW }), // A rises, then clears; C next
    rep(12, { A: LOW, C: LOW }), // A slips: queued, C stays
    rep(15, { A: LOW, C: HIGH }), rep(18, { A: LOW, C: HIGH }), // C rises, clears; back to A
  ];
  const { steps, state } = run(c, rs);
  const seq = steps.map((s) => types(s.events));

  test('the whole sequence of decisions', () => {
    expect(seq).toEqual([
      ['no_focus'], ['focus_set'], ['focus_hold'], ['focus_cleared', 'focus_switched'], ['regression_queued'], ['focus_hold'], ['focus_cleared', 'focus_switched'],
    ]);
  });
  test('a switch after a clear says where it came from', () => {
    expect(steps[3].events[1]).toMatchObject({ skill_code: 'C', payload: { from: 'A', reason: 'new_pick' } });
    expect(steps[6].events[1]).toMatchObject({ skill_code: 'A', payload: { from: 'C', reason: 'return_queue' } });
  });
  test('the regression is queued, not acted on, while C is the focus', () => {
    expect(steps[4].events[0]).toMatchObject({ skill_code: 'A', payload: { cleared_level: 3, level_now: 2 } });
    expect(steps[4].state.focus.skill).toBe('C');
    expect(steps[4].state.queue).toEqual(['A']);
  });
  test('a skill that was cleared is not re-picked just because it is still band 2', () => {
    // after r4 A has band 3; after clearing C (band 3) only the queue could bring A back
    expect(state.focus.skill).toBe('A');
    expect(state.queue).toEqual([]);
  });
  test('a cleared skill that stays put is never queued', () => {
    expect(steps[5].events.some((e) => e.event_type === 'regression_queued')).toBe(false);
  });
  test('regression.min_drop_bands is read from config (2 bands: a drop of one is ignored)', () => {
    const c2 = withRules({ 'standing.window_reports': 2, 'standing.min_reports_to_act': 2, 'hold.sessions_after_rise': 1, 'hold.min_days_on_focus': 0, 'nudge.max_per_skill': 0, 'regression.min_drop_bands': 2 });
    const out = run(c2, rs.slice(0, 5));
    expect(out.events.some((e) => e.event_type === 'regression_queued')).toBe(false);
  });
});

describe('stuck: escalate to the coach (dry run only)', () => {
  const noNudge = { 'nudge.max_per_skill': 0 };

  test('3 AI coachings on the focus with no rise: escalate_coach, once, not before', () => {
    const rs = [0, 2, 4, 6, 8, 10].map((d) => rep(d, { E: LOW }));
    const { steps } = run(withRules(noNudge), rs);
    expect(steps.slice(0, 5).flatMap((s) => only(s.events, 'escalate_coach'))).toHaveLength(0);
    const e = only(steps[5].events, 'escalate_coach');
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({ skill_code: 'E', dry_run: true });
    expect(e[0].payload).toMatchObject({ reason: 'ai_coachings', ai_coachings: 3, level_at_start: 1, level_now: 1, sent: false });
  });

  test('coach (hitl) reports do not count as AI coachings', () => {
    const rs = [0, 2, 4].map((d) => rep(d, { E: LOW })).concat([6, 8, 10].map((d) => rep(d, { E: LOW }, { source: 'hitl' })));
    const { events } = run(withRules(noNudge), rs);
    expect(only(events, 'escalate_coach')).toHaveLength(0);
  });

  test('30 days on the focus with no rise: escalate_coach (reason days), even with one AI coaching', () => {
    const rs = [0, 2, 4, 40].map((d) => rep(d, { E: LOW }));
    const { events } = run(withRules(noNudge), rs);
    const e = only(events, 'escalate_coach');
    expect(e).toHaveLength(1);
    expect(e[0].payload).toMatchObject({ reason: 'days', days_without_rise: 36 });
  });

  test('both triggers at once are reported as both, not as one of them', () => {
    const rs = [0, 2, 4, 6, 8, 40].map((d) => rep(d, { E: LOW }));
    const { events } = run(withRules(noNudge), rs);
    const e = only(events, 'escalate_coach');
    expect(e).toHaveLength(1);
    expect(e[0].payload).toMatchObject({ reason: 'both', ai_coachings: 3, days_without_rise: 36 });
  });

  test('tick: time alone can escalate (no new report); a tick before 30 days does not', () => {
    const { state, C } = run(withRules(noNudge), [0, 2, 4].map((d) => rep(d, { E: LOW })));
    const { iso } = require('./helpers');
    expect(engine.tick(state, iso(20), C).events).toEqual([]);
    const t = engine.tick(state, iso(35), C);
    expect(types(t.events)).toEqual(['escalate_coach']);
    expect(t.events[0].event_at).toBe(iso(35));
  });

  test('one escalation per 30 days for the same skill; another after that', () => {
    const rs = [0, 2, 4, 6, 8, 10, 12, 14, 16].map((d) => rep(d, { E: LOW })).concat([rep(47, { E: LOW })]);
    const { events } = run(withRules(noNudge), rs);
    const at = only(events, 'escalate_coach').map((e) => e.event_at);
    expect(at).toHaveLength(2);
    expect(at[0]).toBe(rs[5].report_at); // day 10, the third AI coaching
    expect(at[1]).toBe(rs[9].report_at); // day 47 >= 10 + 30
  });

  test('a rise stops the stuck clock: no escalation while the focus is rising', () => {
    const rs = [LOW, LOW, LOW, HIGH, HIGH].map((v, i) => rep(i * 3, { E: v }));
    const { state, C, events } = run(withRules(noNudge), rs);
    expect(only(events, 'escalate_coach')).toHaveLength(0);
    expect(engine.tick(state, require('./helpers').iso(200), C).events).toEqual([]);
  });

  test('stuck.days_without_rise is read from config', () => {
    const rs = [0, 2, 4, 20].map((d) => rep(d, { E: LOW }));
    const { events } = run(withRules({ ...noNudge, 'stuck.days_without_rise': 14 }), rs);
    expect(only(events, 'escalate_coach')).toHaveLength(1);
  });
});

describe('training nudge (dry run only)', () => {
  const lows = (n) => Array.from({ length: n }, (_, i) => rep(i * 3, { E: LOW }));

  test('after the 1st session on the focus with no rise: nudge_training with the mapped courses (home first)', () => {
    const { steps } = run(cfg, lows(4));
    expect(steps[2].events.map((e) => e.event_type)).toEqual(['focus_set']);
    expect(types(steps[3].events)).toEqual(['nudge_training']);
    expect(steps[3].events[0]).toMatchObject({ skill_code: 'E', dry_run: true });
    expect(steps[3].events[0].payload).toMatchObject({ courses: [1, 10, 19], nudge_no: 1, sent: false });
  });

  test('a second nudge offers different courses; then at most nudge.max_per_skill (2)', () => {
    const { events } = run(cfg, lows(6));
    const n = only(events, 'nudge_training');
    expect(n).toHaveLength(2);
    expect(n[1].payload.courses).toEqual([84, 92, 35]);
    expect(n[1].payload.nudge_no).toBe(2);
  });

  test('no nudge once the focus skill is rising', () => {
    const rs = [LOW, LOW, LOW, HIGH, HIGH].map((v, i) => rep(i * 3, { E: v }));
    const { steps } = run(cfg, rs);
    expect(types(steps[4].events)).toEqual(['focus_hold']); // r5 is the rise: hold, no nudge
  });

  test('nudge.after_sessions_without_rise is read from config (2: the 1st session is quiet)', () => {
    const { steps } = run(withRules({ 'nudge.after_sessions_without_rise': 2 }), lows(5));
    expect(only(steps[3].events, 'nudge_training')).toHaveLength(0);
    expect(only(steps[4].events, 'nudge_training')).toHaveLength(1);
  });

  test('a report that does not speak to the focus skill is not a session on it', () => {
    const rs = lows(3).concat([rep(9, { E: LOW }, { levels: { C4: null, C5: null, C6: null, D4: null } })]);
    expect(only(run(cfg, rs).events, 'nudge_training')).toHaveLength(0);
  });

  test('payload records that re-view tracking reads training progress later (not loaded here)', () => {
    const { steps } = run(cfg, lows(4));
    expect(steps[3].events[0].payload.track_review).toBe(true);
  });
});

describe('standings from state', () => {
  test('step returns the standing for every skill, matching standing.computeStandings', () => {
    const rs = [LOW, LOW, HIGH].map((v, i) => rep(i * 2, { E: v }));
    const { steps } = run(cfg, rs);
    const st = steps[2].standings.find((s) => s.skill_code === 'E');
    expect(st).toMatchObject({ avg_level: 2, level: 2, n_reports: 3, confidence: 0.6 });
    expect(steps[2].standings).toHaveLength(7);
  });
});
