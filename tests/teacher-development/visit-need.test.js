'use strict';
// queue #490 (TDE v2 part 2) — does this teacher need a HITL visit tonight, and why? Pure: the tick's events + state + standings + the
// last HITL date in, { needs_visit, reasons[], primary, due_on } out. Red first. The six reasons are the doc's candidate list; every number
// and which reasons are on is a tde_engine_rules row (visit.*), never a constant.
const need = require('../../bot/shared/services/teacher-development/visit-need');
const engine = require('../../bot/shared/services/teacher-development/engine');
const { cfg } = require('./helpers');

const NOW = '2026-10-20T03:00:00+05:00';
const ev = (event_type, skill_code = null, payload = {}) => ({ event_type, skill_code, payload });
const base = (over = {}) => ({ events: [], state: engine.initialState(), standings: [], lastHitlAt: '2026-10-15T09:00:00Z', now: NOW, ...over });
const codes = (d) => d.reasons.map((r) => r.code);
const C = engine.prepareConfig(cfg);

describe('visit-need: the six candidate reasons', () => {
  test('nothing to flag: no visit needed, no reason', () => {
    const d = need.decideVisit(C, base());
    expect(d).toMatchObject({ needs_visit: false, reasons: [], primary: null, due_on: null });
  });

  test('escalate_coach (stuck) -> reason escalate_coach for that skill', () => {
    const d = need.decideVisit(C, base({ events: [ev('escalate_coach', 'E', { days: 31 })] }));
    expect(d.needs_visit).toBe(true);
    expect(d.reasons[0]).toMatchObject({ code: 'escalate_coach', skill_code: 'E' });
    expect(d.primary).toBe('escalate_coach');
  });

  test('no DC observation in X days (the inactive event) -> inactive', () => {
    const d = need.decideVisit(C, base({ events: [ev('inactive', null, { days_since_dc: 9 })] }));
    expect(codes(d)).toEqual(['inactive']);
    expect(d.reasons[0].detail).toMatchObject({ days_since_dc: 9 });
  });

  test('a new focus starting (focus_set, or a switch) -> new_focus', () => {
    expect(codes(need.decideVisit(C, base({ events: [ev('focus_set', 'E')] })))).toEqual(['new_focus']);
    expect(codes(need.decideVisit(C, base({ events: [ev('focus_switched', 'B')] })))).toEqual(['new_focus']);
  });

  test('a severe slip (regression_queued with severe) -> severe_slip; an ordinary slip is not a reason', () => {
    expect(codes(need.decideVisit(C, base({ events: [ev('regression_queued', 'C', { severe: true, drop_bands: 2 })] })))).toEqual(['severe_slip']);
    expect(need.decideVisit(C, base({ events: [ev('regression_queued', 'C', { severe: false, drop_bands: 1 })] })).needs_visit).toBe(false);
  });

  test('no HITL visit in Y days (default 21): 20 days is fine, 21 flags, never observed flags', () => {
    const at = (days) => new Date(Date.parse(NOW) - days * 86400000).toISOString();
    expect(need.decideVisit(C, base({ lastHitlAt: at(20) })).needs_visit).toBe(false);
    const d21 = need.decideVisit(C, base({ lastHitlAt: at(21) }));
    expect(codes(d21)).toEqual(['no_hitl']);
    expect(d21.reasons[0].detail).toMatchObject({ days_since_hitl: 21 });
    const never = need.decideVisit(C, base({ lastHitlAt: null }));
    expect(codes(never)).toEqual(['no_hitl']);
    expect(never.reasons[0].detail).toMatchObject({ days_since_hitl: null });
  });

  test('Y is a rule row: visit.no_hitl_days 10 flags a 12-day gap', () => {
    const C2 = engine.prepareConfig({ ...cfg, engine_rules: cfg.engine_rules.concat([{ rule_key: 'visit.no_hitl_days', value: 10 }]) });
    const at = new Date(Date.parse(NOW) - 12 * 86400000).toISOString();
    expect(codes(need.decideVisit(C2, base({ lastHitlAt: at })))).toEqual(['no_hitl']);
  });

  test('low confidence in the standing of the focus skill -> low_confidence; a confident focus is not', () => {
    const state = { ...engine.initialState(), focus: { skill: 'E' } };
    const low = [{ skill_code: 'E', level: 1, confidence: 0.6 }];
    const high = [{ skill_code: 'E', level: 1, confidence: 1 }];
    expect(codes(need.decideVisit(C, base({ state, standings: low })))).toEqual(['low_confidence']);
    expect(need.decideVisit(C, base({ state, standings: high })).needs_visit).toBe(false);
  });

  test('no focus: the most confident skill stands for low confidence; no readings at all is not low confidence (no_hitl / inactive speak for her)', () => {
    const some = [{ skill_code: 'E', level: 2, confidence: 0.2 }, { skill_code: 'B', level: 2, confidence: 0.4 }];
    expect(codes(need.decideVisit(C, base({ standings: some })))).toEqual(['low_confidence']);
    const none = [{ skill_code: 'E', level: null, confidence: 0 }];
    expect(need.decideVisit(C, base({ standings: none })).needs_visit).toBe(false);
  });
});

describe('visit-need: ranking, due date, and the rows that switch it', () => {
  test('several reasons: all listed, the most urgent first (escalate, severe slip, inactive, new focus, no HITL, low confidence)', () => {
    const d = need.decideVisit(C, base({ lastHitlAt: null, events: [ev('focus_set', 'E'), ev('inactive'), ev('escalate_coach', 'E'), ev('regression_queued', 'C', { severe: true })] }));
    expect(codes(d)).toEqual(['escalate_coach', 'severe_slip', 'inactive', 'new_focus', 'no_hitl']);
    expect(d.primary).toBe('escalate_coach');
  });

  test('due date = tonight (Pakistan) + the soonest due_days of the reasons; escalation 3 days, new focus 7 (defaults)', () => {
    expect(need.decideVisit(C, base({ events: [ev('escalate_coach', 'E')] })).due_on).toBe('2026-10-23');
    expect(need.decideVisit(C, base({ events: [ev('focus_set', 'E')] })).due_on).toBe('2026-10-27');
    expect(need.decideVisit(C, base({ events: [ev('focus_set', 'E'), ev('escalate_coach', 'E')] })).due_on).toBe('2026-10-23');
  });

  test('visit.reasons turns reasons on and off: only the listed ones can flag', () => {
    const C2 = engine.prepareConfig({ ...cfg, engine_rules: cfg.engine_rules.concat([{ rule_key: 'visit.reasons', value: ['escalate_coach'] }]) });
    const d = need.decideVisit(C2, base({ lastHitlAt: null, events: [ev('inactive'), ev('escalate_coach', 'E')] }));
    expect(codes(d)).toEqual(['escalate_coach']);
  });

  test('visit.enabled false: nobody needs a visit', () => {
    const C2 = engine.prepareConfig({ ...cfg, engine_rules: cfg.engine_rules.concat([{ rule_key: 'visit.enabled', value: false }]) });
    expect(need.decideVisit(C2, base({ lastHitlAt: null, events: [ev('escalate_coach', 'E')] })).needs_visit).toBe(false);
  });

  test('a config with none of the visit rows still works: the defaults hold', () => {
    expect(need.visitRules(C)).toMatchObject({ enabled: true, no_hitl_days: 21 });
    expect(need.DEFAULTS.reasons).toEqual(['escalate_coach', 'severe_slip', 'inactive', 'new_focus', 'no_hitl', 'low_confidence']);
  });

  test('pure: the same input gives the same answer and the input is not changed', () => {
    const input = base({ events: [ev('escalate_coach', 'E')] });
    const before = JSON.stringify(input);
    expect(need.decideVisit(C, input)).toEqual(need.decideVisit(C, input));
    expect(JSON.stringify(input)).toBe(before);
  });
});
