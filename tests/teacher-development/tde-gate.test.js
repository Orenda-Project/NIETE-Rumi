'use strict';
/**
 * Queue #382 (bd-epxj54.5) — the Teacher Development Engine (TDE) gate in focusFor().
 *
 * TDE replaces sd_focus as the SOURCE of the focus for an ENROLLED teacher: tde_live on + an active tde_enrolments row →
 * the skill → its fico_v6 indicator(s) in the live config version → exactly ONE of the 11 DC codes → the focus
 * {indicator, since: enrolment day, sinceSource: 'tde'}. Zero or several indicators → NO focus (the normal report) and a
 * `tde_focus_refused` log line. A teacher who is not enrolled, or tde_live off/absent → today's sd_focus path, unchanged.
 * Any TDE read problem → null (fail closed). The live sd_focus key and the sd_focus_*_v1 prompt names do not change.
 */
const mockLog = jest.fn();
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: (...a) => mockLog(...a), logError: jest.fn() }));

const U = '60530046-7ac3-4ea3-a976-b43c37c23213'; // enrolled (the operator's test teacher)
const V = '4ceac397-e3d3-40d4-8339-c2e5a354331d'; // not enrolled
const W = '11111111-2222-4333-8444-555555555555'; // enrolled on a two-indicator skill

let mockDb;
const mockCalls = [];
jest.mock('../../bot/shared/config/supabase', () => ({
  from: jest.fn((table) => {
    mockCalls.push(table);
    const filters = [];
    const b = {
      select: () => b,
      eq: (c, v) => { filters.push([c, v]); return b; },
      in: () => b,
      then: (resolve) => {
        const t = mockDb[table];
        if (t instanceof Error) return resolve({ data: null, error: { message: t.message } });
        resolve({ data: (t || []).filter((r) => filters.every(([c, v]) => r[c] === undefined || r[c] === v)), error: null });
      },
    };
    return b;
  }),
}));

const cfg = () => require('../../bot/shared/services/teacher-development/focus-config');

const LIVE_ON = [{ key: 'tde_live', value: { on: true, config_version: 'live-1' }, created_at: '2026-12-11T10:00:00Z' }];
const SD = { key: 'sd_focus', value: { [`user:${U}`]: { indicator: 'C1', since: '2026-12-09' }, [`user:${V}`]: { indicator: 'C1', since: '2026-12-09' } }, created_at: '2026-12-09T13:30:14Z' };
const ENROL = (o = {}) => ({ teacher_id: U, config_version: 'live-1', skill_code: 'S1', since: '2026-12-11', is_active: true, ...o });
const MAP = (o = {}) => ({ config_version: 'live-1', rubric: 'fico_v6', indicator: 'D5', skill_code: 'S1', ...o });

beforeEach(() => {
  jest.resetModules();
  mockLog.mockReset();
  mockCalls.length = 0;
  mockDb = { app_settings: [SD, ...LIVE_ON], tde_enrolments: [ENROL()], tde_indicator_skill_map: [MAP()] };
});

describe('an enrolled teacher: TDE is the source', () => {
  test('S1 → D5, since the enrolment day, report and debrief v1', async () => {
    expect(await cfg().focusFor(U)).toEqual({ indicator: 'D5', reportVersion: 'v1', debriefVersion: 'v1', since: '2026-12-11', sinceSource: 'tde' });
  });
  test('TDE shadows his old sd_focus entry (C1 since 9 Dec) without deleting it', async () => {
    const f = await cfg().focusFor(U);
    expect(f.indicator).toBe('D5');
    expect(mockDb.app_settings.find((r) => r.key === 'sd_focus')).toBe(SD);
  });
  test('the DC recording and the coach visit both get it (the two wrappers sit on focusFor)', async () => {
    const dc = await cfg().focusForAnalysis(U, { indicator_set: 'dc11' });
    expect(dc).toMatchObject({ indicator: 'D5', since: '2026-12-11', sinceSource: 'tde' });
    const hitl = await cfg().focusForCoachVisit(U, { observe2: { rubric: 'fico17_v6' } });
    expect(hitl).toMatchObject({ indicator: 'D5', since: '2026-12-11', sinceSource: 'tde' });
  });
  test('a V3 recording is still never focused', async () => {
    expect(await cfg().focusForAnalysis(U, { indicator_set: 'v3' })).toBeNull();
  });
  test('an inactive enrolment, or one in another config version, does not count', async () => {
    mockDb.tde_enrolments = [ENROL({ is_active: false })];
    expect((await cfg().focusFor(U))).toMatchObject({ indicator: 'C1', sinceSource: 'entry' }); // not enrolled → sd_focus
    cfg()._cache.reset(); cfg().tde._cache.reset();
    mockDb.tde_enrolments = [ENROL({ config_version: 'v1' })];
    expect((await cfg().focusFor(U))).toMatchObject({ indicator: 'C1', sinceSource: 'entry' });
  });
  test('the config version comes from tde_live, not a constant', async () => {
    mockDb.app_settings = [SD, { key: 'tde_live', value: { on: true, config_version: 'live-2' } }];
    mockDb.tde_enrolments = [ENROL({ config_version: 'live-2' })];
    mockDb.tde_indicator_skill_map = [MAP({ config_version: 'live-2', indicator: 'F1' })];
    expect(await cfg().focusFor(U)).toMatchObject({ indicator: 'F1' });
  });
  test('the tde_live value may be a stored JSON string', async () => {
    mockDb.app_settings = [SD, { key: 'tde_live', value: JSON.stringify({ on: true, config_version: 'live-1' }) }];
    expect(await cfg().focusFor(U)).toMatchObject({ indicator: 'D5' });
  });
});

describe('refused: no focus, and a tde_focus_refused log line', () => {
  const refused = () => mockLog.mock.calls.filter((c) => /tde_focus_refused/.test(String(c[0])));
  test('a skill with two indicators → null (prompts are single-indicator)', async () => {
    mockDb.tde_enrolments = [ENROL({ teacher_id: W })];
    mockDb.tde_indicator_skill_map = [MAP(), MAP({ indicator: 'D3' })];
    expect(await cfg().focusFor(W)).toBeNull();
    expect(refused()).toHaveLength(1);
    expect(refused()[0][1]).toMatchObject({ teacher_id: W, skill_code: 'S1', reason: 'multi_indicator' });
  });
  test('a skill with no indicator → null, not a fall back to sd_focus', async () => {
    mockDb.tde_enrolments = [ENROL()];
    mockDb.tde_indicator_skill_map = [];
    expect(await cfg().focusFor(U)).toBeNull();
    expect(refused()[0][1]).toMatchObject({ reason: 'no_indicator' });
  });
  test('an indicator the Digital Coach does not score (C3) → null', async () => {
    mockDb.tde_indicator_skill_map = [MAP({ indicator: 'C3' })];
    expect(await cfg().focusFor(U)).toBeNull();
    expect(refused()[0][1]).toMatchObject({ reason: 'not_a_dc_indicator' });
  });
  test('only fico_v6 rows count: a legacy or fico_s_mh row for the skill is ignored', async () => {
    mockDb.tde_indicator_skill_map = [MAP(), MAP({ rubric: 'fico_legacy', indicator: 'X9' }), MAP({ rubric: 'fico_s_mh', indicator: 'C1' })];
    expect(await cfg().focusFor(U)).toMatchObject({ indicator: 'D5' });
  });
  test('the same indicator listed twice for the skill is still one indicator', async () => {
    mockDb.tde_indicator_skill_map = [MAP(), MAP()];
    expect(await cfg().focusFor(U)).toMatchObject({ indicator: 'D5' });
  });
});

describe('not TDE\'s: today\'s sd_focus path, unchanged', () => {
  test('a teacher who is not enrolled gets exactly what sd_focus gives (and no extra keys)', async () => {
    expect(await cfg().focusFor(V)).toEqual({ indicator: 'C1', reportVersion: 'v1', debriefVersion: 'v1', since: '2026-12-09', sinceSource: 'entry' });
  });
  test('tde_live off → the enrolled teacher is back on sd_focus, and TDE tables are not read', async () => {
    mockDb.app_settings = [SD, { key: 'tde_live', value: { on: false, config_version: 'live-1' } }];
    expect(await cfg().focusFor(U)).toEqual({ indicator: 'C1', reportVersion: 'v1', debriefVersion: 'v1', since: '2026-12-09', sinceSource: 'entry' });
    expect(mockCalls).not.toContain('tde_enrolments');
    expect(mockCalls).not.toContain('tde_indicator_skill_map');
  });
  test('no tde_live row at all (every environment before the migration) → off, same as above', async () => {
    mockDb.app_settings = [SD];
    expect(await cfg().focusFor(U)).toMatchObject({ indicator: 'C1', sinceSource: 'entry' });
    expect(mockCalls).not.toContain('tde_enrolments');
  });
  test('tde_live with an unusable value is off', async () => {
    for (const value of ['nope', 5, null, [], { on: 'yes' }, { on: false }, {}]) {
      jest.resetModules(); mockCalls.length = 0;
      mockDb.app_settings = [SD, { key: 'tde_live', value }];
      expect(await cfg().focusFor(U)).toMatchObject({ indicator: 'C1', sinceSource: 'entry' });
      expect(mockCalls).not.toContain('tde_enrolments');
    }
  });
  test('the kill switch is a data change: flipping it off is seen after the 30 s cache, not before', async () => {
    const c = cfg();
    expect(await c.focusFor(U)).toMatchObject({ indicator: 'D5' });
    mockDb.app_settings = [SD, { key: 'tde_live', value: { on: false, config_version: 'live-1' } }];
    expect(await c.focusFor(U)).toMatchObject({ indicator: 'D5' }); // cached
    c.tde._cache.reset();
    expect(await c.focusFor(U)).toMatchObject({ indicator: 'C1' });
  });
  test('no user id → null, and nothing is read', async () => {
    expect(await cfg().focusFor(null)).toBeNull();
    expect(mockCalls).toEqual([]);
  });
});

describe('fail closed', () => {
  test('tde_live on but the enrolment read fails → null (not sd_focus, not a throw)', async () => {
    mockDb.tde_enrolments = new Error('relation "tde_enrolments" does not exist');
    expect(await cfg().focusFor(U)).toBeNull();
    expect(await cfg().focusFor(V)).toBeNull();
  });
  test('tde_live on but the map read fails → null', async () => {
    mockDb.tde_indicator_skill_map = new Error('boom');
    expect(await cfg().focusFor(U)).toBeNull();
  });
  test('the tde_live read failing is the same as off for sd_focus (it shares the settings outage)', async () => {
    mockDb.app_settings = new Error('down');
    expect(await cfg().focusFor(U)).toBeNull();
  });
});
