/**
 * bd-e6gbqj (queue #383) — coach_card_principals_teach_regions: which regions' principals count as teachers on the
 * coach School card. One app_settings row, LIST-ONLY: a JSON array of region names (schools.region). No row, true,
 * "true", a string, an object, bad JSON or a failed read is no region at all (today's rule), so the switch can never
 * flip every region by accident. The route reads it and hands the list to the service as opts.principalRegions.
 */
const {
  COACH_CARD_PRINCIPALS_TEACH_REGIONS_KEY, readPrincipalRegions, PRINCIPALS_VISIBLE_REGIONS_KEY, readVisiblePrincipalRegions,
} = require('../../dashboard/lib/coach-card-principals');

const clientOf = (rows, { fail = false } = {}) => ({
  from: () => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      maybeSingle: async () => (fail ? { data: null, error: { message: 'down' } } : { data: rows, error: null }),
    };
    chain.single = chain.maybeSingle;
    return chain;
  },
});
// readFlagRow caches per client, so each case gets its own client.

describe('readPrincipalRegions', () => {
  test('the key is the agreed name', () => {
    expect(COACH_CARD_PRINCIPALS_TEACH_REGIONS_KEY).toBe('coach_card_principals_teach_regions');
  });

  test('a list of names is that list, trimmed, blanks and non-strings dropped', async () => {
    expect(await readPrincipalRegions(clientOf({ value: ['Gilgit-Baltistan', ' Other ', '', 7, null] }))).toEqual(['Gilgit-Baltistan', 'Other']);
    expect(await readPrincipalRegions(clientOf({ value: '["Gilgit-Baltistan"]' }))).toEqual(['Gilgit-Baltistan']);
  });

  test.each([
    ['no row', null],
    ['true', { value: true }],
    ['"true"', { value: 'true' }],
    ['a bare name', { value: 'Gilgit-Baltistan' }],
    ['an object', { value: { 0: 'Gilgit-Baltistan' } }],
    ['bad JSON', { value: '[not json' }],
    ['an empty list', { value: [] }],
  ])('%s is no region', async (_label, row) => {
    expect(await readPrincipalRegions(clientOf(row))).toEqual([]);
  });

  test('a failed read is no region, and never throws', async () => {
    expect(await readPrincipalRegions(clientOf(null, { fail: true }))).toEqual([]);
    expect(await readPrincipalRegions({ from: () => { throw new Error('boom'); } })).toEqual([]);
  });
});

describe('readVisiblePrincipalRegions: principals_visible_regions, principals shown apart from the teachers', () => {
  const keyed = (rows) => ({
    from: () => {
      let key;
      const chain = { select: () => chain, eq: (_c, k) => { key = k; return chain; }, maybeSingle: async () => ({ data: rows[key] === undefined ? null : { value: rows[key] }, error: null }) };
      chain.single = chain.maybeSingle;
      return chain;
    },
  });

  test('its own key: neither switch turns the other on', async () => {
    expect(PRINCIPALS_VISIBLE_REGIONS_KEY).toBe('principals_visible_regions');
    const visible = keyed({ principals_visible_regions: ['Gilgit-Baltistan'] });
    expect(await readVisiblePrincipalRegions(visible)).toEqual(['Gilgit-Baltistan']);
    expect(await readPrincipalRegions(visible)).toEqual([]);
    const teach = keyed({ coach_card_principals_teach_regions: ['Gilgit-Baltistan'] });
    expect(await readVisiblePrincipalRegions(teach)).toEqual([]);
  });

  test.each([[true], ['true'], ['Gilgit-Baltistan'], [{ 0: 'Gilgit-Baltistan' }], ['[not json'], [[]], [undefined]])('%p is no region', async (value) => {
    expect(await readVisiblePrincipalRegions(keyed({ principals_visible_regions: value }))).toEqual([]);
  });

  test('a failed read is no region, and never throws', async () => {
    expect(await readVisiblePrincipalRegions(clientOf(null, { fail: true }))).toEqual([]);
  });
});

describe('the school card routes hand the switch to the service', () => {
  const GB = ['Gilgit-Baltistan'];
  const seen = {};
  let router;

  function build(principalRegions, visiblePrincipalRegions) {
    jest.resetModules();
    const spy = (name) => jest.fn(async (...a) => { seen[name] = a[a.length - 1]; return { ok: name }; });
    jest.doMock('../../dashboard/services/coach-school-card.service', () => ({
      FEATURES: ['lp', 'dc', 'training', 'papers'], SCORE_KINDS: ['dc', 'coach'], ITEM_FEATURES: ['lp', 'papers', 'training'],
      getSchoolCard: spy('card'), getSchoolFeature: spy('feature'), getSchoolScores: spy('scores'),
      getTeacherCard: spy('teacher'), getTeacherItems: spy('items'), getTeacherScores: spy('tscores'), getSession: spy('session'),
    }));
    jest.doMock('../../dashboard/services/where-to-coach.service', () => ({ getCoachFirst: spy('first'), getWhereToCoach: spy('where') }));
    const { createCoachSchoolCardRouter } = require('../../dashboard/routes/coach-school-card.routes');
    router = createCoachSchoolCardRouter({ guards: [], query: jest.fn(), ...(principalRegions ? { principalRegions } : {}), ...(visiblePrincipalRegions ? { visiblePrincipalRegions } : {}) });
  }

  async function get(path, query = {}) {
    const layer = router.stack.find((l) => l.route && l.route.path === path);
    const req = { query, params: {}, session: { portalUserId: 'coach-1' } };
    for (const m of path.match(/:[a-z]+/g) || []) req.params[m.slice(1)] = { emis: '901', feature: 'lp', kind: 'dc', ext: '920000000001' }[m.slice(1)];
    const out = { status: 200, body: null };
    const res = { status(c) { out.status = c; return this; }, json(b) { out.body = b; return this; }, set() { return this; } };
    for (const h of layer.route.stack) await h.handle(req, res, () => {}); // eslint-disable-line no-await-in-loop
    return out;
  }

  const SCHOOL_ROUTES = [
    ['/coach/school/:emis/card', 'card'],
    ['/coach/school/:emis/feature/:feature', 'feature'],
    ['/coach/school/:emis/scores/:kind', 'scores'],
    ['/coach/school/:emis/first', 'first'],
    ['/coach/teacher/:ext/where', 'where'],
  ];

  test.each(SCHOOL_ROUTES)('%s reads the list and passes it as opts.principalRegions', async (path, name) => {
    build(async () => GB);
    const out = await get(path);
    expect(out.status).toBe(200);
    expect(seen[name].principalRegions).toEqual(GB);
  });

  const COACH_OBSERVATION_ROUTES = [
    ['/coach/school/:emis/card', 'card'],
    ['/coach/school/:emis/scores/:kind', 'scores'],
    ['/coach/school/:emis/first', 'first'],
    ['/coach/teacher/:ext/card', 'teacher'],
    ['/coach/teacher/:ext/scores/:kind', 'tscores'],
    ['/coach/teacher/:ext/where', 'where'],
  ];

  test.each(COACH_OBSERVATION_ROUTES)('%s takes the regions whose principals are shown apart; a bad or failed read passes nothing', async (path, name) => {
    build(undefined, async () => GB);
    expect((await get(path)).status).toBe(200);
    expect(seen[name].visiblePrincipalRegions).toEqual(GB);
    expect(seen[name].principalRegions).toBeUndefined();
    for (const reader of [async () => [], async () => { throw new Error('down'); }, async () => 'Gilgit-Baltistan']) {
      build(undefined, reader);
      await get(path); // eslint-disable-line no-await-in-loop
      expect(seen[name]).not.toHaveProperty('visiblePrincipalRegions');
    }
  });

  test.each(SCHOOL_ROUTES)('%s with no reader, an empty list or a reader that throws passes nothing new', async (path, name) => {
    for (const reader of [undefined, async () => [], async () => { throw new Error('down'); }, async () => 'Gilgit-Baltistan']) {
      build(reader);
      const out = await get(path);
      expect(out.status).toBe(200);
      expect(seen[name].principalRegions).toBeUndefined();
    }
  });
});
