'use strict';
/**
 * bd-zjj69d (queue #465) — operator, 11 Dec: "never send v3. only v6. no fallback to v3."
 *
 * (1) The DC rubric switch can no longer put a self-recording on V3: a failed read, no row, an unknown value and a
 *     grade the v6 gate used to hold back all give v6. Only what is not a DC self-recording on the V3 key stays out.
 * (2) A stored V3 report no longer shows C10 / B7 / B8 (the Taleemabad technology / lesson plan / resources rows):
 *     the portal breakdown and the report data leave them out; the stored overall and section totals are untouched.
 */
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logEvent: jest.fn() }));

describe('fico_dc_rubric: every failure is v6, never V3', () => {
  function load(read) {
    jest.resetModules();
    jest.doMock('../../bot/shared/config/supabase', () => ({
      from: () => ({ select: () => ({ in: () => Promise.resolve(read()) }) }),
    }));
    return require('../../bot/shared/services/coaching/fico-rubric-switch');
  }

  test('the settings read fails', async () => {
    const sw = load(() => ({ data: null, error: { message: 'timeout' } }));
    expect(await sw.dcRubric({ userId: 'u1' })).toBe('v6');
  });
  test('the read throws', async () => {
    const sw = load(() => { throw new Error('boom'); });
    expect(await sw.dcRubric({ userId: 'u1' })).toBe('v6');
  });
  test('no row', async () => {
    const sw = load(() => ({ data: [], error: null }));
    expect(await sw.dcRubric({ userId: 'u1' })).toBe('v6');
  });
  test('an unknown value', async () => {
    const sw = load(() => ({ data: [{ key: 'fico_dc_rubric', value: { '*': 'banana' } }], error: null }));
    expect(await sw.dcRubric({ userId: 'u1' })).toBe('v6');
  });
  test('the default is v6', () => {
    const sw = load(() => ({ data: [], error: null }));
    expect(sw.DC_OFF).toBe('v6');
  });
});

describe('shadow.modeFor: a DC self-recording is v6 whatever the switch and the grade say', () => {
  function modeWith(sw) {
    jest.resetModules();
    jest.doMock('../../bot/shared/services/coaching/fico-rubric-switch', () => sw);
    jest.doMock('../../bot/shared/config/supabase', () => ({
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { id: 'u1', teacher_level: ['MIDDLE', 'HIGH'] }, error: null }) }) }) }),
    }));
    return require('../../bot/shared/services/coaching/frameworks/fico17-v6/shadow').modeFor;
  }
  const self = { id: 's1', user_id: 'u1', observation_type: null };

  test.each([
    ['no row (isAnySet false)', { isAnySet: async () => false, dcRubric: async () => 'v3', regionOfUser: async () => null }],
    ['switch says v3', { isAnySet: async () => true, dcRubric: async () => 'v3', regionOfUser: async () => null }],
    ['switch says shadow', { isAnySet: async () => true, dcRubric: async () => 'shadow', regionOfUser: async () => null }],
    ['switch throws', { isAnySet: async () => { throw new Error('x'); }, dcRubric: async () => { throw new Error('x'); }, regionOfUser: async () => null }],
    ['grades 6-12 not opened', { isAnySet: async () => true, dcRubric: async () => 'v6', dcGrades: async () => 'primary', regionOfUser: async () => null }],
  ])('%s', async (_n, sw) => {
    const modeFor = modeWith(sw);
    expect(await modeFor(self, 'fico', { grade: '8' })).toBe('v6');
    expect(await modeFor(self, 'fico', {})).toBe('v6');
  });

  test('a coach visit is not a DC recording, and another rubric key is not this module\'s: unchanged', async () => {
    const modeFor = modeWith({ isAnySet: async () => false, dcRubric: async () => 'v3', regionOfUser: async () => null });
    expect(await modeFor({ ...self, observation_type: 'leader_observation' }, 'fico', {})).toBe('v3');
    expect(await modeFor(self, 'fico17_v6', {})).toBe('v3');
  });
});

describe('a stored V3 report hides C10, B7 and B8', () => {
  const V3 = () => ({
    framework: 'fico',
    scores: { overall_marks: 61, overall_max_marks: 100, overall_percentage: 61 },
    domains: {
      lesson_plan_fidelity: { domain_score: 20, domain_max: 40, indicators: [
        { id: 'B1', name: 'Instructional Clarity & Learning Objectives', score: 2, evidence: 'e' },
        { id: 'B7', name: 'Use of Taleemabad Lesson Plan', score: 1, evidence: 'e' },
        { id: 'B8', name: 'Use of Prescribed Resources', score: 1, evidence: 'e' }] },
      high_leverage_practices: { domain_score: 30, domain_max: 48, indicators: [
        { id: 'C9', name: 'Collaborative Learning', score: 2, evidence: 'e' },
        { id: 'C10', name: 'Integration of Taleemabad Technology', score: 1, evidence: 'e' },
        { id: 'C11', name: 'Self & Peer Assessment Facilitation', score: 1, evidence: 'e' }] },
    },
  });
  const idsOf = (g) => g.indicators.map((i) => i.id);

  test('the portal breakdown leaves the three out and keeps the stored numbers', () => {
    const { buildBreakdown } = require('../../bot/shared/services/coaching/coaching-breakdown.service');
    const out = buildBreakdown(V3(), 'en');
    const all = out.groups.flatMap(idsOf);
    expect(all).toEqual(expect.arrayContaining(['B1', 'C9', 'C11']));
    for (const gone of ['B7', 'B8', 'C10']) expect(all).not.toContain(gone);
    expect(out.overall).toBe(61);
    const hlp = out.groups.find((g) => g.domainKey === 'high_leverage_practices');
    expect(hlp.score).toBe(30);
  });

  test('the report data (PDF / hero) leaves the three out and keeps the stored totals', () => {
    const { transformFICOToReportData } = require('../../bot/shared/services/coaching/report-transformers/fico-report-transformer');
    const data = transformFICOToReportData({ created_at: '2026-12-09T04:39:00Z', users: {} }, 'T', V3());
    const names = data.goals.flatMap((g) => g.criteria.map((c) => c.name)).join('|');
    expect(names).toMatch(/Collaborative Learning/);
    expect(names).not.toMatch(/Taleemabad Technology|Taleemabad Lesson Plan|Prescribed Resources/);
    expect(data.goals.find((g) => /Section C/.test(g.title)).score).toBe(30);
  });

  test('a v6 report and a FICO-S visit are not touched', () => {
    const { buildBreakdown } = require('../../bot/shared/services/coaching/coaching-breakdown.service');
    const a = V3();
    a.framework = 'fico_s_v1_2';
    const ids = buildBreakdown(a, 'en').groups.flatMap(idsOf);
    expect(ids).toEqual(expect.arrayContaining(['B7', 'B8', 'C10']));
  });
});
