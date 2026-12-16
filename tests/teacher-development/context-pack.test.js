'use strict';
/**
 * Queue #491 (TDE v2 part 3) — the debrief context pack: what the engine knows about one teacher, built from her reports.
 * Pure: reports in, pack out. Band numbers live in the pack and never in the coach view (operator: "band numbers never shown to
 * coach/teacher"). The prompt text that uses the pack is the operator's; this only proves what data exists.
 */
const { buildPack, coachView, TREND_DELTA } = require('../../bot/shared/services/teacher-development/context-pack');
const { cfg, rep, withRules, deepFreeze, LOW, MID, HIGH } = require('./helpers');

const ASOF = '2026-10-20T00:00:00.000Z';
const T = '60530046-7ac3-4ea3-a976-b43c37c23213';
const base = (o = {}) => buildPack({ config: cfg, teacherId: T, reports: [], asOf: ASOF, ...o });

describe('latest reading and trend per skill', () => {
  test('a skill with three readings that climb is up, with the newest reading and its source', () => {
    const p = base({ reports: [rep(1, { C: LOW }), rep(3, { C: MID }, { source: 'hitl' }), rep(5, { C: HIGH })] });
    const c = p.skills.find((s) => s.skill_code === 'C');
    expect(c.trend).toBe('up');
    expect(c.latest).toMatchObject({ mean_level: HIGH, source: 'dc' });
    expect(c.readings.map((r) => r.mean_level)).toEqual([LOW, MID, HIGH]);
  });
  test('a falling skill is down; an unmoved one is flat; one reading is new; none is none', () => {
    const p = base({ reports: [rep(1, { C: HIGH, D: MID }), rep(3, { C: MID, D: MID }), rep(5, { C: LOW, D: MID })] });
    expect(p.skills.find((s) => s.skill_code === 'C').trend).toBe('down');
    expect(p.skills.find((s) => s.skill_code === 'D').trend).toBe('flat');
    const one = base({ reports: [rep(1, { C: LOW })] });
    expect(one.skills.find((s) => s.skill_code === 'C').trend).toBe('new');
    expect(one.skills.find((s) => s.skill_code === 'G').trend).toBe('none');
  });
  test('HITL readings count as readings, the same as DC', () => {
    const p = base({ reports: [rep(1, { C: LOW }, { source: 'hitl' }), rep(3, { C: LOW }, { source: 'hitl' }), rep(5, { C: HIGH }, { source: 'hitl' })] });
    expect(p.skills.find((s) => s.skill_code === 'C').readings).toHaveLength(3);
  });
  test('the trend threshold is a config row (context.trend_delta), not a constant', () => {
    expect(TREND_DELTA).toBeGreaterThan(0);
    const reports = [rep(1, { C: LOW }), rep(3, { C: LOW }), rep(5, { C: HIGH })];
    expect(base({ reports }).skills.find((s) => s.skill_code === 'C').trend).toBe('up');
    const wide = buildPack({ config: withRulesAdd({ 'context.trend_delta': 5 }), teacherId: T, reports, asOf: ASOF });
    expect(wide.skills.find((s) => s.skill_code === 'C').trend).toBe('flat');
  });
  test('history depth is a config row (context.history_readings, default 5)', () => {
    const many = [1, 2, 3, 4, 5, 6].map((d) => rep(d, { C: MID }));
    expect(base({ reports: many }).skills.find((s) => s.skill_code === 'C').readings).toHaveLength(5);
    const two = buildPack({ config: withRulesAdd({ 'context.history_readings': 2 }), teacherId: T, reports: many, asOf: ASOF });
    expect(two.skills.find((s) => s.skill_code === 'C').readings).toHaveLength(2);
  });
});

function withRulesAdd(extra) {
  const c = JSON.parse(JSON.stringify(cfg));
  for (const [k, v] of Object.entries(extra)) c.engine_rules.push({ rule_key: k, value: v });
  return c;
}

describe('last HITL and DC dates', () => {
  test('newest of each source, as a day', () => {
    const p = base({ reports: [rep(1, {}, { source: 'dc' }), rep(2, {}, { source: 'hitl' }), rep(4, {}, { source: 'dc' }), rep(6, {}, { source: 'hitl' })] });
    expect(p.last_dc_at).toBe('2026-10-05');
    expect(p.last_hitl_at).toBe('2026-10-07');
  });
  test('no HITL yet is null, not today', () => {
    const p = base({ reports: [rep(1, {})] });
    expect(p.last_hitl_at).toBeNull();
    expect(p.last_dc_at).toBe('2026-10-02');
  });
});

describe('last action item: the debrief commitment AND the DC commitment card, both by default', () => {
  const lastActions = { debrief: { action: 'I will wait five seconds', at: '2026-10-08', session_id: 's-h' }, dc: { action: 'Ask one open question', at: '2026-10-09', session_id: 's-d', indicator: 'C1' } };
  test('both are carried', () => {
    expect(base({ lastActions }).last_actions).toEqual(lastActions);
  });
  test('context.last_action_sources narrows it to one source', () => {
    const only = (v) => buildPack({ config: withRulesAdd({ 'context.last_action_sources': v }), teacherId: T, reports: [], lastActions, asOf: ASOF }).last_actions;
    expect(only('debrief')).toEqual({ debrief: lastActions.debrief, dc: null });
    expect(only('dc')).toEqual({ debrief: null, dc: lastActions.dc });
  });
  test('none given is null for both', () => {
    expect(base().last_actions).toEqual({ debrief: null, dc: null });
  });
});

describe('visit reason (part 2) is optional', () => {
  test('absent is null; present is carried as given', () => {
    expect(base().visit_reason).toBeNull();
    expect(base({ visitReason: { code: 'no_dc_in_x_days', due: '2026-10-22' } }).visit_reason).toEqual({ code: 'no_dc_in_x_days', due: '2026-10-22' });
  });
});

describe('the focus line', () => {
  test('carries the skill, its name and the day it began', () => {
    const p = base({ focus: { skill_code: 'C', since: '2026-10-03T00:00:00Z' } });
    expect(p.focus).toEqual({ skill_code: 'C', name: 'Ask, listen and respond', since: '2026-10-03' });
  });
  test('no focus is null', () => { expect(base().focus).toBeNull(); });
});

describe('purity', () => {
  test('does not mutate its inputs and gives the same pack twice', () => {
    const reports = deepFreeze([rep(1, { C: LOW }), rep(3, { C: HIGH })]);
    const config = deepFreeze(JSON.parse(JSON.stringify(cfg)));
    const a = buildPack({ config, teacherId: T, reports, asOf: ASOF });
    const b = buildPack({ config, teacherId: T, reports, asOf: ASOF });
    expect(a).toEqual(b);
  });
});

describe('the coach view never carries a band number', () => {
  const pack = () => base({
    reports: [rep(1, { C: LOW }), rep(3, { C: MID }, { source: 'hitl' }), rep(5, { C: HIGH })],
    focus: { skill_code: 'C', since: '2026-10-03' },
    lastActions: { debrief: { action: 'wait', at: '2026-10-08', session_id: 'a' }, dc: { action: 'ask', at: '2026-10-09', session_id: 'b', indicator: 'C1' } },
  });
  test('no level, mean, band, score or confidence key anywhere in it', () => {
    const v = coachView(pack(), 'en');
    const keys = [];
    (function walk(o) { if (o && typeof o === 'object') for (const [k, x] of Object.entries(o)) { keys.push(k); walk(x); } })(v);
    for (const k of keys) expect(k).not.toMatch(/level|mean|band|score|confidence|avg|standing|rank/i);
  });
  test('trend is a word, and skill names stay', () => {
    const v = coachView(pack(), 'en');
    const c = v.skills.find((s) => s.name === 'Ask, listen and respond');
    expect(c.trend).toBe('up');
    expect(typeof c.trend).toBe('string');
    expect(v.focus).toEqual({ name: 'Ask, listen and respond', since: '2026-10-03' });
    expect(v.last_actions.debrief.action).toBe('wait');
  });
  test('the raw pack does hold them (the judge and tests can read it); only the view is clean', () => {
    expect(JSON.stringify(pack())).toMatch(/mean_level/);
    expect(JSON.stringify(coachView(pack(), 'en'))).not.toMatch(/mean_level/);
  });
});

describe('the focus may arrive as focusFor() gives it: by indicator', () => {
  test('an indicator names its skill through the config map', () => {
    const ind = cfg.indicator_skill_map.find((m) => m.rubric === 'fico_v6' && m.skill_code === 'C').indicator;
    expect(base({ focus: { indicator: ind, since: '2026-10-03' } }).focus).toEqual({ skill_code: 'C', name: 'Ask, listen and respond', since: '2026-10-03' });
  });
  test('an indicator the map does not know is no focus', () => {
    expect(base({ focus: { indicator: 'ZZ9' } }).focus).toBeNull();
  });
});
