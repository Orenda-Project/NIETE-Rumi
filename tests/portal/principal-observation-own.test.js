/**
 * One observation opened by its id (GET /coach/observation/:id) follows the rule of the list it opens from.
 *
 * A principal's list (GET /coach/reports) holds the observations they made, and the portal's own route for the page says
 * the same ("one observation she made"). The page now reads that rule too: for a principal the observer must be the
 * person signed in. A coach is unchanged: a teacher's History offers a report another observer has sent, and it opens.
 *
 * The service and the route are the real ones. Only the database, the link signer and the settings rows are faked.
 */
const PRINCIPAL = 'aaaaaaaa-0000-4000-8000-000000000001';
const COACH = 'aaaaaaaa-0000-4000-8000-000000000002';
const OTHER_PRINCIPAL = 'aaaaaaaa-0000-4000-8000-000000000003';
const TEACHER = 'bbbbbbbb-0000-4000-8000-000000000001';
const TODAY = '2026-10-06';

const MADE_BY_ME = 'cccccccc-0000-4000-8000-000000000001';
const MADE_BY_COACH = 'cccccccc-0000-4000-8000-000000000002';
const MADE_BY_PRINCIPAL = 'cccccccc-0000-4000-8000-000000000003';
const NO_OBSERVER = 'cccccccc-0000-4000-8000-000000000004';
const OF_ME = 'cccccccc-0000-4000-8000-000000000005';

const sent = (id, observer, teacher = TEACHER) => ({
  id, created_at: '2026-09-14T09:00:00Z', status: 'completed', debrief_status: 'done',
  observation_type: 'leader_observation', user_id: teacher, observer_user_id: observer,
  audio_url: `https://r2.test/media/classroom_audio/${id}.ogg`,
  scores: { percentage: 61 }, summary: 'Clear modelling.',
  delivery: { status: 'sent', report_key: `observe_reports/${id}.png`, sent_at: '2026-09-14T12:00:00Z', caption: 'Your report' },
});
const SESSIONS = Object.fromEntries([
  sent(MADE_BY_ME, PRINCIPAL), sent(MADE_BY_COACH, COACH), sent(MADE_BY_PRINCIPAL, OTHER_PRINCIPAL),
  sent(NO_OBSERVER, null), sent(OF_ME, COACH, PRINCIPAL),
].map((s) => [s.id, s]));

const person = (userId, ext, name, role) => ({
  teacher_ext_id: ext, name, phone: ext, school_ext_id: 'niete:110', role, rumi_user_id: userId,
  coaching_sessions: 0, observations: 1, training_modules: 0, last_analysis_data: null, school_name: 'Test School',
});
const SCHOOL = [
  person(TEACHER, '920000000001', 'Teacher Testwala', 'teacher'),
  person(PRINCIPAL, '920000000002', 'Principal Testwala', 'principal'),
];

/** The database at its edge: the school's people and the observations above, nothing else. */
function fakeDb(SVC, patch) {
  const asked = [];
  const query = async (sql, params) => {
    asked.push(sql);
    const S = SVC.SQL;
    if (sql === patch.PATCH_TEACHERS_SQL || sql === patch.PRINCIPAL_PATCH_SQL) return { rows: SCHOOL };
    if (sql === S.OBSERVATION_BY_ID) return { rows: SESSIONS[params[0]] ? [SESSIONS[params[0]]] : [] };
    if (sql === S.USER_NAME) return { rows: [{ name: 'Observer Testwala' }] };
    if (sql === S.TEACHER_FACTS || sql === S.TEACHER_TRAINING) return { rows: [] };
    throw new Error(`unexpected SQL: ${sql.slice(0, 60)}`);
  };
  return { query, asked };
}

describe('the service', () => {
  const SVC = require('../../dashboard/services/coach-v2.service');
  const patch = require('../../dashboard/services/leader-patch.service');
  const open = (who, id, role) => SVC.getCoachObservation(fakeDb(SVC, patch).query, who, id, { today: TODAY, ...(role ? { role } : {}) });

  test('a principal opens an observation they made', async () => {
    expect(await open(PRINCIPAL, MADE_BY_ME, 'principal')).toMatchObject({
      id: MADE_BY_ME, mine: true, score: 61, reportKey: `observe_reports/${MADE_BY_ME}.png`,
    });
  });

  test.each([
    ['a coach made', MADE_BY_COACH],
    ['another principal made', MADE_BY_PRINCIPAL],
    ['with no observer on it', NO_OBSERVER],
    ['a coach made of the principal (their own report has its own page)', OF_ME],
  ])('a principal is refused one %s, and nothing more is read', async (_, id) => {
    const db = fakeDb(SVC, patch);
    expect(await SVC.getCoachObservation(db.query, PRINCIPAL, id, { today: TODAY, role: 'principal' })).toBeNull();
    expect(db.asked).toEqual([SVC.SQL.OBSERVATION_BY_ID]);
  });

  test.each([['role coach', 'coach'], ['no role given', undefined]])('a coach still opens a report another observer sent (%s)', async (_, role) => {
    expect(await open(COACH, MADE_BY_PRINCIPAL, role)).toMatchObject({ id: MADE_BY_PRINCIPAL, mine: false, step: 'sent' });
  });
});

describe('the route', () => {
  let signer;
  let events;
  let settings;
  const USERS = [
    { id: PRINCIPAL, role: 'principal', school_id: 's-1' }, { id: COACH, role: 'coach' },
  ];

  function table(name) {
    const tests = [];
    const rows = () => (name === 'users' ? USERS : name === 'app_settings' ? settings : []).filter((r) => tests.every((t) => t(r)));
    const chain = {
      select: () => chain, in: () => chain, order: () => chain, limit: () => chain,
      eq: (c, v) => { tests.push((r) => r[c] === v); return chain; },
      maybeSingle: async () => ({ data: rows()[0] || null, error: null }),
      single: async () => ({ data: rows()[0] || null, error: rows()[0] ? null : { code: 'PGRST116', message: 'no rows' } }),
      then: (res, rej) => Promise.resolve({ data: rows(), error: null }).then(res, rej),
    };
    return chain;
  }

  async function get(userId, id) {
    const router = require('../../dashboard/routes/portal.routes');
    const layer = router.stack.find((l) => l.route && l.route.path === '/coach/observation/:id' && l.route.methods.get);
    const req = {
      session: { portalUserId: userId, id: 'sess-1' }, params: { id }, body: {}, query: { today: TODAY },
      method: 'GET', path: '/coach/observation/:id', ip: '127.0.0.1', headers: {}, get: () => undefined,
    };
    const out = { status: 200, body: null };
    const res = { status(c) { out.status = c; return this; }, json(b) { out.body = b; return this; }, set() { return this; } };
    for (const { handle } of layer.route.stack) {
      let next = false;
      // eslint-disable-next-line no-await-in-loop
      await handle(req, res, () => { next = true; });
      if (!next) break;
    }
    return out;
  }

  beforeEach(() => {
    jest.resetModules();
    process.env.FLAG_CACHE_TTL_MS = '0';
    process.env.R2_ENDPOINT = 'https://r2.test';
    process.env.R2_BUCKET_NAME = 'media';
    settings = [{ key: 'portal_principal_app', value: [PRINCIPAL] }, { key: 'portal_coach_v2', value: [COACH] }];
    signer = jest.fn(async () => 'https://signed.test/link');
    events = [];
    jest.doMock('../../dashboard/config/supabase', () => ({ from: table, rpc: jest.fn() }));
    jest.doMock('../../dashboard/services/r2.service', () => ({
      generatePresignedUrl: signer, generatePresignedUrls: jest.fn(async () => []), isValidR2Url: () => true,
    }));
    jest.doMock('../../dashboard/services/telemetry.service', () => ({ logEvent: (name, data) => { events.push({ name, ...data }); } }));
    jest.doMock('bcryptjs', () => ({ hash: jest.fn(), compare: jest.fn(), genSalt: jest.fn() }), { virtual: true });
    jest.doMock('express-rate-limit', () => jest.fn(() => (_req, _res, next) => next()), { virtual: true });
    jest.doMock('../../dashboard/config/database', () => ({
      query: (sql, params) => fakeDb(
        require('../../dashboard/services/coach-v2.service'), require('../../dashboard/services/leader-patch.service'),
      ).query(sql, params),
    }));
  });
  afterEach(() => {
    jest.resetModules();
    for (const k of ['R2_ENDPOINT', 'R2_BUCKET_NAME', 'FLAG_CACHE_TTL_MS']) delete process.env[k];
  });

  test('a principal, one they did not make: the same 404 as an unknown id, no link signed, and the refusal is logged', async () => {
    const refused = await get(PRINCIPAL, MADE_BY_COACH);
    const unknown = await get(PRINCIPAL, 'dddddddd-0000-4000-8000-000000000009');
    expect(refused).toEqual({ status: 404, body: { success: false, error: 'Not found' } });
    expect(refused).toEqual(unknown);
    expect(signer).not.toHaveBeenCalled();
    expect(events[0]).toMatchObject({ name: 'coach_observation_not_openable', role: 'principal', session_uuid: MADE_BY_COACH });
  });

  test('a principal, one they made: served, with its report picture and lesson audio', async () => {
    const out = await get(PRINCIPAL, MADE_BY_ME);
    expect(out.status).toBe(200);
    expect(out.body).toMatchObject({
      success: true, id: MADE_BY_ME, mine: true, imageUrl: 'https://signed.test/link', audioUrl: 'https://signed.test/link',
    });
  });

  test('a coach, a report another observer sent: served as before', async () => {
    const out = await get(COACH, MADE_BY_PRINCIPAL);
    expect(out.status).toBe(200);
    expect(out.body).toMatchObject({ success: true, id: MADE_BY_PRINCIPAL, mine: false });
  });
});
