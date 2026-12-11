'use strict';

/**
 * RDF auto only (app_settings sa_rdf_auto_only, default OFF): the row lists programmes (["ict"]); the coach's school
 * list for the Learning assessment marks each school `rdfAutoOnly`, true when the school's programme is listed, so the
 * hand-over card there offers no part to pick and the child takes RDF auto. Marked only while sa_rdf_w3_forms is ON
 * (RDF auto exists only then). A school's programme is the one its child-test draws carry (draw/region.js): an ICT
 * sector, or a region the registry does not list (the practice schools' 'ICT'), is 'ict'; Gilgit-Baltistan is 'gb'.
 * OFF (no row, any other value, a failed read) or a registry that cannot be read: no school is marked, the answer is
 * exactly as before.
 */

jest.mock('../../shared/services/settings/settings-snapshot', () => ({ rows: jest.fn() }));

const Snap = require('../../shared/services/settings/settings-snapshot');
const Registry = require('../../shared/services/region-registry');
const autoOnly = require('../../shared/services/child-test/app/rdf-auto-only-switch');
const sa = require('../../shared/services/child-test/app/sa-api.service');

const COACH = 'aaaaaaaa-0000-4000-8000-000000000001';
const URBAN = 'bbbbbbbb-0000-4000-8000-000000000001';
const GB = 'bbbbbbbb-0000-4000-8000-000000000002';
const SIM = 'bbbbbbbb-0000-4000-8000-000000000003';
const BLANK = 'bbbbbbbb-0000-4000-8000-000000000004';
const NOW = new Date('2026-12-09T05:00:00Z');

const SCHOOLS = [
  { id: URBAN, name: 'IMS Urban One', emis: '101', region: 'Urban-I', is_active: true, is_probable_test: false },
  { id: GB, name: 'GBPS Gilgit', emis: '202', region: 'Gilgit-Baltistan', is_active: true, is_probable_test: false },
  { id: SIM, name: 'SIM Practice School', emis: 'SIM-1', region: 'ICT', is_active: true, is_probable_test: true },
  { id: BLANK, name: 'No Region School', emis: '303', region: null, is_active: true, is_probable_test: false },
];
const REGIONS = [
  { region: 'urban-i', organization: 'niete', display_name: 'Urban-I', sort_order: 1, is_active: true },
  { region: 'gilgit-baltistan', organization: 'moawin', display_name: 'Gilgit-Baltistan', sort_order: 7, is_active: true },
  { region: 'niete', organization: null, display_name: null, is_active: true },
];

function chain(result) {
  const q = {
    select: () => q, eq: () => q, in: () => q, gte: () => q, order: () => q, limit: () => q,
    then: (res, rej) => Promise.resolve(result).then(res, rej),
  };
  return q;
}

function world({ only, w3 = true, registryDown = false } = {}) {
  const tables = {
    leader_schools: SCHOOLS.map((s) => ({ school_id: s.id, school_name: s.name })),
    schools: SCHOOLS,
    observation_field_forms: [],
    region_features: REGIONS,
  };
  return {
    enabled: async () => true,
    practice: async () => null,
    supabase: {
      from: (t) => chain(t === 'region_features' && registryDown
        ? { data: null, error: { message: 'registry down' } }
        : { data: tables[t] || [], error: null }),
    },
    draw: { resolveVisitSchool: async () => ({ ok: false }) },
    now: () => NOW,
    log: () => {}, logError: () => {},
    anySchool: false,
    practiceFirst: false,
    rdfW3Forms: w3,
    ...(only === undefined ? {} : { rdfAutoOnly: only }),
  };
}

const marks = (out) => Object.fromEntries(out.schools.map((s) => [s.schoolId, s.rdfAutoOnly]));

describe('the switch', () => {
  afterEach(() => { Snap.rows.mockReset(); autoOnly.__reset(); });
  const row = (value) => Snap.rows.mockResolvedValue({ data: [{ key: 'sa_rdf_auto_only', value }], error: null });

  test('a list of programmes: those programmes', async () => {
    row(['ict']);
    expect(await autoOnly.programmes()).toEqual(['ict']);
    autoOnly.__reset(); row(['GB', 'ict']);
    expect(await autoOnly.programmes()).toEqual(['gb', 'ict']);
  });

  test('no row, true, a list of user ids, an unknown name, a bare string or a failed read: off ([])', async () => {
    Snap.rows.mockResolvedValue({ data: [], error: null });
    expect(await autoOnly.programmes()).toEqual([]);
    for (const value of [true, 'true', [COACH], ['ict', 'punjab'], 'ict', { ict: true }]) {
      autoOnly.__reset(); row(value);
      expect(await autoOnly.programmes()).toEqual([]);
    }
    autoOnly.__reset(); Snap.rows.mockRejectedValue(new Error('down'));
    expect(await autoOnly.programmes()).toEqual([]);
  });

  test('read once per 30 s', async () => {
    row(['ict']);
    expect(await autoOnly.programmes(1000)).toEqual(['ict']);
    row([]);
    expect(await autoOnly.programmes(20000)).toEqual(['ict']);
    expect(await autoOnly.programmes(32000)).toEqual([]);
  });

  test('a test\'s deps answer first, through the same parser', async () => {
    expect(await autoOnly.listed({ rdfAutoOnly: ['ict'] })).toEqual(['ict']);
    expect(await autoOnly.listed({ rdfAutoOnly: true })).toEqual([]);
    expect(await autoOnly.listed({ rdfAutoOnly: async () => ['gb'] })).toEqual(['gb']);
    expect(Snap.rows).not.toHaveBeenCalled();
  });
});

describe('the Learning assessment school list', () => {
  beforeEach(() => Registry._clearCache());

  test('OFF (no row): no school carries rdfAutoOnly, the answer is as before', async () => {
    const off = await sa.listSchools({ userId: COACH }, world());
    expect(off.status).toBe('ok');
    expect(off.schools).toHaveLength(4);
    expect(off.schools.every((s) => !('rdfAutoOnly' in s))).toBe(true);
    for (const value of [[], true, [COACH]]) {
      Registry._clearCache();
      // eslint-disable-next-line no-await-in-loop
      expect(await sa.listSchools({ userId: COACH }, world({ only: value }))).toEqual(off);
    }
  });

  test('ON for ICT: an ICT sector, the practice school (a region the registry does not list) and a blank region are marked; a GB school is not', async () => {
    const out = await sa.listSchools({ userId: COACH }, world({ only: ['ict'] }));
    expect(marks(out)).toEqual({ [URBAN]: true, [SIM]: true, [BLANK]: true, [GB]: false });
  });

  test('ON for GB only: the GB school alone', async () => {
    const out = await sa.listSchools({ userId: COACH }, world({ only: ['gb'] }));
    expect(marks(out)).toEqual({ [URBAN]: false, [SIM]: false, [BLANK]: false, [GB]: true });
  });

  test('ON but RDF auto is off (sa_rdf_w3_forms): no school is marked', async () => {
    const out = await sa.listSchools({ userId: COACH }, world({ only: ['ict'], w3: false }));
    expect(out.schools.every((s) => !('rdfAutoOnly' in s))).toBe(true);
  });

  test('ON but the region registry cannot be read: no school is marked (never every school)', async () => {
    const out = await sa.listSchools({ userId: COACH }, world({ only: ['ict'], registryDown: true }));
    expect(out.status).toBe('ok');
    expect(out.schools.every((s) => !('rdfAutoOnly' in s))).toBe(true);
  });
});
