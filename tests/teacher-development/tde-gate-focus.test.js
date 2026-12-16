'use strict';
/**
 * Queue #491 (TDE v2 part 3) — focusFor() reads tde_focus, for a teacher the tick ACTS for (app_settings tde_act), and for nobody else.
 *   tde_act off / teacher not listed → the enrolment answers, exactly as before (a tde_focus row is ignored: a dry run never serves).
 *   acting + a tde_focus row with a skill → that skill's one indicator, since = the row's day, sinceSource 'tde'
 *   acting + a tde_focus row with no skill → NO focus (the engine decided there is none)
 *   acting + no row yet → the enrolment (the tick has not written for her yet)
 */
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn() }));

const U = '60530046-7ac3-4ea3-a976-b43c37c23213';
const V = '4ceac397-e3d3-40d4-8339-c2e5a354331d';

let mockDb;
jest.mock('../../bot/shared/config/supabase', () => ({
  from: jest.fn((table) => {
    const filters = [];
    const b = {
      select: () => b,
      eq: (c, v) => { filters.push([c, v]); return b; },
      in: () => b,
      then: (resolve) => resolve({ data: (mockDb[table] || []).filter((r) => filters.every(([c, v]) => r[c] === undefined || r[c] === v)), error: null }),
    };
    return b;
  }),
}));

const cfg = () => require('../../bot/shared/services/teacher-development/focus-config');
const LIVE = { key: 'tde_live', value: { on: true, config_version: 'live-1' } };
const ACT = (v) => ({ key: 'tde_act', value: v });
const ENROL = (id, skill = 'S1') => ({ teacher_id: id, config_version: 'live-1', skill_code: skill, since: '2026-12-11', is_active: true });
const MAP = [
  { config_version: 'live-1', rubric: 'fico_v6', indicator: 'D5', skill_code: 'S1' },
  { config_version: 'live-1', rubric: 'fico_v6', indicator: 'C1', skill_code: 'S2' },
];
const FOCUS = (id, skill, since = '2026-12-14T03:00:00Z') => ({ teacher_id: id, config_version: 'live-1', skill_code: skill, since });

beforeEach(() => {
  jest.resetModules();
  mockDb = { app_settings: [LIVE], tde_enrolments: [ENROL(U), ENROL(V)], tde_indicator_skill_map: MAP, tde_focus: [FOCUS(U, 'S2'), FOCUS(V, 'S2')] };
});

test('tde_act absent: the enrolment answers and the tde_focus row is ignored', async () => {
  expect(await cfg().focusFor(U)).toMatchObject({ indicator: 'D5', since: '2026-12-11', sinceSource: 'tde' });
});
test('tde_act off: still the enrolment', async () => {
  mockDb.app_settings.push(ACT({ on: false, teachers: [U] }));
  expect((await cfg().focusFor(U)).indicator).toBe('D5');
});
test('acting teacher: the tde_focus skill and its day', async () => {
  mockDb.app_settings.push(ACT({ on: true, teachers: [U] }));
  expect(await cfg().focusFor(U)).toEqual({ indicator: 'C1', reportVersion: 'v1', debriefVersion: 'v1', since: '2026-12-14', sinceSource: 'tde' });
});
test('a teacher not on the acting list keeps the enrolment, whatever her tde_focus row says', async () => {
  mockDb.app_settings.push(ACT({ on: true, teachers: [U] }));
  expect((await cfg().focusFor(V)).indicator).toBe('D5');
});
test('acting with no teachers key acts for every enrolled teacher (the tick\'s own reading)', async () => {
  mockDb.app_settings.push(ACT({ on: true }));
  expect((await cfg().focusFor(V)).indicator).toBe('C1');
});
test('acting + a row with no skill is NO focus', async () => {
  mockDb.app_settings.push(ACT({ on: true, teachers: [U] }));
  mockDb.tde_focus = [FOCUS(U, null)];
  expect(await cfg().focusFor(U)).toBeNull();
});
test('acting + no row yet: the enrolment', async () => {
  mockDb.app_settings.push(ACT({ on: true, teachers: [U] }));
  mockDb.tde_focus = [];
  expect((await cfg().focusFor(U)).indicator).toBe('D5');
});
test('a tde_focus skill that maps to two indicators is refused (no focus), like an enrolment', async () => {
  mockDb.app_settings.push(ACT({ on: true, teachers: [U] }));
  mockDb.tde_indicator_skill_map = [...MAP, { config_version: 'live-1', rubric: 'fico_v6', indicator: 'C2', skill_code: 'S2' }];
  expect(await cfg().focusFor(U)).toBeNull();
});
test('tde_live off: nothing of TDE is read, tde_act included', async () => {
  mockDb.app_settings = [ACT({ on: true })];
  expect(await cfg().focusFor(U)).toBeNull(); // not TDE's, no sd_focus row
});
test('skillFor names the skill behind the focus (the pack needs the skill, not the indicator)', async () => {
  const gate = require('../../bot/shared/services/teacher-development/tde-gate');
  mockDb.app_settings.push(ACT({ on: true, teachers: [U] }));
  expect(await gate.skillFor(U)).toMatchObject({ skill: 'S2', since: '2026-12-14', source: 'tde_focus' });
  expect(await gate.skillFor(V)).toMatchObject({ skill: 'S1', source: 'enrolment' });
  expect(await gate.skillFor('99999999-0000-4000-8000-000000000000')).toBeUndefined();
});
