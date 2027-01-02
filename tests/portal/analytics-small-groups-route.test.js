/**
 * The switch for the small-groups rule (app_settings portal_analytics_hide_small_groups), through the two real routes
 * that send score averages to FDE's view: GET /analytics/schools and GET /analytics/observations. On: an average that
 * rests on fewer than five different teachers is not in the answer, nor is one that would give it away, and the answer
 * says which minimum it used. Off: the answer is exactly what it was.
 *
 * Unlike the portal's other switches, a value nobody can read and a read that fails are ON here: the safe side is to
 * leave a number out. What the rule leaves out is pinned in analytics-small-groups.test.js.
 *
 * The routes, both services, the region registry and the switch are the real ones. Only the database is faked.
 */
const { createFakePostgrest } = require('./helpers/fake-postgrest');
const { REGION_REGISTRY_ROWS } = require('./helpers/region-registry-rows');
const { installLivePortalAccounts } = require('../fixtures/portal-auth-live');

const KEY = 'portal_analytics_hide_small_groups';
const VIEWER = 'aaaaaaaa-0000-4000-8000-000000000001';
const SECOND_VIEWER = 'aaaaaaaa-0000-4000-8000-000000000002';
const GB_VIEWER = 'dddddddd-0000-4000-8000-000000000004';
const GB = 'Gilgit-Baltistan';
const PATHS = ['/analytics/schools', '/analytics/observations'];

// One teacher at s1, so s1's average is that teacher's score: 41.3.
const PLAN = [
  { id: 's1', region: 'B.K', teachers: 1, score: 41.3 },
  { id: 's2', region: 'B.K', teachers: 6, score: 70 },
  { id: 's3', region: 'B.K', teachers: 9, score: 80 },
  { id: 'g1', region: GB, district: 'Gilgit', teachers: 1, score: 41.3 },
  { id: 'g2', region: GB, district: 'Gilgit', teachers: 6, score: 70 },
];
const SCHOOLS = PLAN.map((p, i) => ({
  id: p.id, name: `School ${p.id}`, emis: String(100 + i), region: p.region, district: p.district || null,
  is_active: true, is_probable_test: false, teachers: p.teachers,
}));
const VISITS = PLAN.flatMap((p) => Array.from({ length: p.teachers }, (_, i) => ({
  id: `${p.id}-visit-${i}`, user_id: `${p.id}-teacher-${i}`, school_id: p.id, score: p.score,
  updated_at: '2026-10-02T00:00:00Z', is_test: false, observation_type: 'leader_observation',
})));

/** The reads these two routes make. A view of another organization names its regions, and gets only theirs. */
async function query(sql, params = []) {
  const schools = params.some((p) => Array.isArray(p) && p.includes(GB)) ? SCHOOLS.filter((s) => s.region === GB) : SCHOOLS;
  if (/'scores'/.test(sql)) {
    return { rows: VISITS.filter((v) => params[0].includes(v.id)).map((v) => ({
      id: v.id, updated_at: v.updated_at, scores: { overall_marks: v.score, overall_max_marks: 100 },
      b_score: String(v.score), b_max: '100', c_score: String(v.score), c_max: '100', d_score: String(v.score), d_max: '100',
    })) };
  }
  if (/FROM coaching_sessions c\s+JOIN users u/.test(sql)) return { rows: VISITS.filter((v) => schools.some((s) => s.id === v.school_id)) };
  if (/FROM schools/.test(sql)) return { rows: schools };
  throw new Error(`unexpected SQL: ${sql.slice(0, 80)}`);
}

let sb;
let router;
let readFails;

beforeAll(() => {
  process.env.FLAG_CACHE_TTL_MS = '0';
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  sb = createFakePostgrest({
    tables: { region_features: REGION_REGISTRY_ROWS, app_settings: [] },
    onQuery: (q) => { if (readFails && q.filters.some((f) => f.val === KEY)) throw new Error('read failed'); },
  });
  installLivePortalAccounts();
  jest.doMock('../../dashboard/config/supabase', () => ({ from: sb.from, rpc: jest.fn() }));
  jest.doMock('../../dashboard/config/database', () => ({ query }));
  jest.doMock('../../dashboard/services/r2.service', () => ({
    generatePresignedUrl: jest.fn(), generatePresignedUrls: jest.fn(async () => []), isValidR2Url: () => true,
  }));
  jest.doMock('bcryptjs', () => ({ hash: jest.fn(), compare: jest.fn(), genSalt: jest.fn() }), { virtual: true });
  jest.doMock('express-rate-limit', () => jest.fn(() => (_req, _res, next) => next()), { virtual: true });
  router = require('../../dashboard/routes/portal.routes');
});
afterAll(() => {
  delete process.env.FLAG_CACHE_TTL_MS;
  jest.restoreAllMocks();
  jest.resetModules();
});

const NO_ROW = Symbol('no row');

/** The settings as they stand for the next request: both FDE accounts, the other organization's, and the switch's row. */
function setSwitch(value) {
  sb.db.app_settings = [
    { key: 'portal_analytics_only', value: [VIEWER, SECOND_VIEWER, GB_VIEWER] },
    { key: 'portal_analytics_organizations', value: { [GB_VIEWER]: 'moawin' } },
    ...(value === NO_ROW ? [] : [{ key: KEY, value }]),
  ];
}
beforeEach(() => { readFails = false; setSwitch(NO_ROW); });

async function get(path, { userId = VIEWER, query: q = {} } = {}) {
  const layer = router.stack.find((l) => l.route && l.route.path === path && l.route.methods.get);
  const req = {
    session: { portalUserId: userId, id: 'sess-1' }, params: {}, query: q, body: {}, method: 'GET', path, ip: '127.0.0.1',
    headers: {}, get: () => undefined,
  };
  const out = { status: 200, body: null };
  const res = { status(c) { out.status = c; return this; }, json(b) { out.body = b; return this; } };
  for (const { handle } of layer.route.stack) {
    let next = false;
    // eslint-disable-next-line no-await-in-loop
    await handle(req, res, () => { next = true; });
    if (!next) break;
  }
  expect([path, out.status]).toEqual([path, 200]);
  return out.body;
}

/** One answer's human scores, as a viewer reads them. */
function scores(path, body) {
  const [part, avg] = path === '/analytics/schools' ? [body, 'avgHitl'] : [body.human, 'sectionC'];
  return {
    headline: part.overview[avg],
    card: part.regions[0][avg],
    rows: Object.fromEntries(part.schools.map((s) => [s.schoolId, s[avg]])),
  };
}
const OFF = {
  '/analytics/schools': { headline: 73.8, card: 73.8, rows: { s1: 41.3, s2: 70, s3: 80 } },
  '/analytics/observations': { headline: 73.8, card: 63.8, rows: { s1: 41.3, s2: 70, s3: 80 } },
};
const ON = {
  '/analytics/schools': { headline: 73.8, card: 73.8, rows: { s1: null, s2: null, s3: 80 } },
  // The card is the mean of the schools' averages and the headline pools every visit: two figures, so a third school goes.
  '/analytics/observations': { headline: 73.8, card: 63.8, rows: { s1: null, s2: null, s3: null } },
};

describe.each(PATHS)('GET %s', (path) => {
  it('on: one teacher\'s score is nowhere in the answer, every count is, and the answer names its minimum', async () => {
    const before = await get(path);
    setSwitch(true);
    const after = await get(path);
    expect(JSON.stringify(before)).toContain('41.3');
    expect(JSON.stringify(after)).not.toContain('41.3');
    expect(scores(path, after)).toEqual(ON[path]);
    expect(after.minTeachers).toBe(5);
    const counts = (b) => JSON.parse(JSON.stringify(b, (k, v) => (/^(avg|section[BCD]$|minTeachers)/.test(k) ? undefined : v)));
    expect(counts(after)).toEqual(counts(before));
  });

  it.each([
    ['no row', NO_ROW], ['false', false], ['"false"', 'false'], ['an empty list', []], ['a list of someone else', [SECOND_VIEWER]],
  ])('off (%s): the answer is exactly what it was', async (_, value) => {
    setSwitch(value);
    const body = await get(path);
    expect(scores(path, body)).toEqual(OFF[path]);
    expect(body).not.toHaveProperty('minTeachers');
  });

  it.each([
    ['true', true], ['"true"', 'true'], ['a list naming the viewer', [SECOND_VIEWER, VIEWER]],
    ['that list as a JSON string', JSON.stringify([VIEWER])],
  ])('on (%s)', async (_, value) => {
    setSwitch(value);
    expect(scores(path, await get(path))).toEqual(ON[path]);
  });

  it.each([
    ['a number', 1], ['0', 0], ['null', null], ['an object', { [VIEWER]: true }], ['a word', 'yes'], ['"teachers"', 'teachers'],
    ['broken JSON', '["'], ['a list with something that is not an id', [SECOND_VIEWER, 7]],
  ])('a value nobody can read (%s) hides: the safe side', async (_, value) => {
    setSwitch(value);
    expect(scores(path, await get(path))).toEqual(ON[path]);
  });

  it('a read that fails hides too, and the page still answers', async () => {
    readFails = true;
    expect(scores(path, await get(path))).toEqual(ON[path]);
  });

  it('two FDE accounts, one with the rule: neither is ever served the other\'s answer', async () => {
    setSwitch([VIEWER]);
    for (const [first, second, from] of [[VIEWER, SECOND_VIEWER, '2026-09-01'], [SECOND_VIEWER, VIEWER, '2026-09-02']]) {
      for (const userId of [first, second, first]) {
        // eslint-disable-next-line no-await-in-loop
        const body = await get(path, { userId, query: { from } });
        expect([userId, scores(path, body)]).toEqual([userId, userId === VIEWER ? ON[path] : OFF[path]]);
      }
    }
  });

  it('another organization\'s view is not changed by it, and never reads it', async () => {
    const before = await get(path, { userId: GB_VIEWER });
    setSwitch(true);
    const asked = () => sb.queries.filter((q) => q.filters.some((f) => f.val === KEY)).length;
    const already = asked();
    const after = await get(path, { userId: GB_VIEWER, query: { from: '2026-09-03' } });
    expect(asked()).toBe(already);
    expect(scores(path, after).rows).toEqual({ g1: 41.3, g2: 70 });
    expect({ ...after, range: null }).toEqual({ ...before, range: null });
    await get(path);
    expect(asked()).toBe(already + 1);
  });
});
