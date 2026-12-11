'use strict';
/**
 * Queue #444 (bd-edo026) — the per-teacher skill focus is CONFIG: one app_settings row, `sd_focus`, a map of
 * "user:<users.id>" to the focus. Never code, never a region or "*" key: the operator's own accounts only, so nobody
 * else can be put on a focused report by accident. Fail closed (null = the normal report), 30 s cache.
 *
 *   {"user:<uuid>": {"indicator":"C1","report":"v1","debrief":"v1"}}      an entry; "indicator" is a Digital Coach v6 code
 *   {"user:<uuid>": true}                                                 shorthand: the default focus (C1, Quality Questioning)
 */
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn() }));

const mockRead = jest.fn();
jest.mock('../../bot/shared/config/supabase', () => ({
  from: jest.fn(() => {
    const b = { select: () => b, eq: () => b, in: () => b, maybeSingle: () => mockRead(), then: (r) => r(mockRead()) };
    return b;
  }),
}));

const U = '60530046-7ac3-4ea3-a976-b43c37c23213';
const V = '4ceac397-e3d3-40d4-8339-c2e5a354331d';
const cfg = () => require('../../bot/shared/services/teacher-development/focus-config');

beforeEach(() => { jest.resetModules(); mockRead.mockReset(); });

describe('parseFocusMap: since when the teacher has been on the focus (operator 11 Dec)', () => {
  test('the entry\'s own "since" date wins, and says so', () => {
    const m = cfg().parseFocusMap({ [`user:${U}`]: { indicator: 'C1', since: '2026-12-01' } }, { rowDate: '2026-12-09T13:30:14.498382+00:00' });
    expect(m.get(U)).toMatchObject({ since: '2026-12-01', sinceSource: 'entry' });
  });
  test('without one, the date the sd_focus row was created, and says so', () => {
    const m = cfg().parseFocusMap({ [`user:${U}`]: true }, { rowDate: '2026-12-09T13:30:14.498382+00:00' });
    expect(m.get(U)).toMatchObject({ since: '2026-12-09', sinceSource: 'row_created' });
  });
  test('an unusable "since" is ignored; with no date anywhere there is none', () => {
    expect(cfg().parseFocusMap({ [`user:${U}`]: { since: 'yesterday' } }, { rowDate: '2026-12-09T13:30:14+00:00' }).get(U)).toMatchObject({ since: '2026-12-09', sinceSource: 'row_created' });
    expect(cfg().parseFocusMap({ [`user:${U}`]: true }).get(U)).not.toHaveProperty('since');
  });
  test('the entries without a date are exactly as before (no extra keys)', () => {
    expect(cfg().parseFocusMap({ [`user:${U}`]: { indicator: 'C1' } }).get(U)).toEqual({ indicator: 'C1', reportVersion: 'v1', debriefVersion: 'v1' });
  });
});

describe('parseFocusMap (pure)', () => {
  test('an entry with an indicator, report and debrief version', () => {
    const m = cfg().parseFocusMap({ [`user:${U}`]: { indicator: 'C1', report: 'v1', debrief: 'v1' } });
    expect(m.get(U)).toEqual({ indicator: 'C1', reportVersion: 'v1', debriefVersion: 'v1' });
  });

  test('true is the default focus: Quality Questioning (C1) on the v1 report and debrief', () => {
    const m = cfg().parseFocusMap(JSON.stringify({ [`user:${U}`]: true }));
    expect(m.get(U)).toEqual({ indicator: 'C1', reportVersion: 'v1', debriefVersion: 'v1' });
    expect(cfg().DEFAULT_INDICATOR).toBe('C1');
  });

  test('keys are lowercased and trimmed; a stored JSON string parses', () => {
    const m = cfg().parseFocusMap(JSON.stringify({ [` USER:${U.toUpperCase()} `]: { indicator: 'D5' } }));
    expect(m.get(U)).toMatchObject({ indicator: 'D5', reportVersion: 'v1', debriefVersion: 'v1' });
  });

  test('"*", a region, a role and an organisation key never put anyone on a focus', () => {
    const m = cfg().parseFocusMap({ '*': true, ict: true, niete: true, 'role:teacher': true, [`user:${U}`]: true });
    expect([...m.keys()]).toEqual([U]);
  });

  test('an indicator the Digital Coach does not score is dropped, never defaulted', () => {
    const m = cfg().parseFocusMap({ [`user:${U}`]: { indicator: 'C3' }, [`user:${V}`]: { indicator: 'ZZ' } });
    expect(m.size).toBe(0);
  });

  test('an unknown report or debrief version falls back to v1', () => {
    const m = cfg().parseFocusMap({ [`user:${U}`]: { indicator: 'C1', report: 'v99', debrief: 'nope' } });
    expect(m.get(U)).toMatchObject({ reportVersion: 'v1', debriefVersion: 'v1' });
  });

  test('garbage in, empty map out', () => {
    for (const bad of [null, undefined, 5, 'x', [], '[', { [`user:${U}`]: 0 }, { [`user:${U}`]: 'off' }]) expect(cfg().parseFocusMap(bad).size).toBe(0);
  });
});

describe('focusFor (reads the row)', () => {
  test('a teacher on the row gets the focus; everyone else gets null', async () => {
    mockRead.mockReturnValue({ data: [{ key: 'sd_focus', value: { [`user:${U}`]: true } }], error: null });
    expect(await cfg().focusFor(U)).toEqual({ indicator: 'C1', reportVersion: 'v1', debriefVersion: 'v1' });
    expect(await cfg().focusFor(V)).toBeNull();
    expect(await cfg().focusFor(null)).toBeNull();
  });

  test('no row, a read error and a thrown read are all null (fail closed)', async () => {
    mockRead.mockReturnValue({ data: [], error: null });
    expect(await cfg().focusFor(U)).toBeNull();
    jest.resetModules();
    mockRead.mockReturnValue({ data: null, error: { message: 'boom' } });
    expect(await cfg().focusFor(U)).toBeNull();
    jest.resetModules();
    mockRead.mockImplementation(() => { throw new Error('down'); });
    expect(await cfg().focusFor(U)).toBeNull();
  });

  test('a good read is cached: one read for many calls (queue #382: plus one cached read of the tde_live switch, off here)', async () => {
    mockRead.mockReturnValue({ data: [{ key: 'sd_focus', value: { [`user:${U}`]: true } }], error: null });
    const c = cfg();
    await c.focusFor(U); await c.focusFor(U); await c.focusFor(V);
    expect(mockRead).toHaveBeenCalledTimes(2); // tde_live once + sd_focus once, however many calls
  });
});

describe('focusForAnalysis (only a Digital Coach v6 recording of 11 indicators can be focused)', () => {
  const dc11 = { indicator_set: 'dc11', framework: 'fico17_v6' };
  test('a dc11 analysis of a focused teacher: the focus', async () => {
    mockRead.mockReturnValue({ data: [{ key: 'sd_focus', value: { [`user:${U}`]: true } }], error: null });
    expect(await cfg().focusForAnalysis(U, dc11)).toMatchObject({ indicator: 'C1' });
  });
  test('V3, an /observe2 visit and a coach visit are never focused, even for a focused teacher', async () => {
    mockRead.mockReturnValue({ data: [{ key: 'sd_focus', value: { [`user:${U}`]: true } }], error: null });
    expect(await cfg().focusForAnalysis(U, { framework: 'fico' })).toBeNull();
    expect(await cfg().focusForAnalysis(U, { ...dc11, observe2: { rubric: 'fico17_v6' } })).toBeNull();
    expect(await cfg().focusForAnalysis(U, null)).toBeNull();
  });
});
