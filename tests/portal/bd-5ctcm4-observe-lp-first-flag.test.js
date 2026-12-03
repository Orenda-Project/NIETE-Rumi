/**
 * bd-5ctcm4 (queue #375; the operator 3 Dec: "behind a new switch, fail-closed") — GET /api/portal/config carries
 * `features.observeLpFirst`: the Observe flow asks the class and lesson plan first (Schedule / Start Observing Now, the
 * plan card under the recording). app_settings.portal_observe_lp_first (true / a users.id list, as every portal switch),
 * AND portal_lesson_plan_open — the card opens #318's viewer, so it never shows without it. A real boolean; false on any
 * failure and in the error fallback.
 */

/* ── GET /config ────────────────────────────────────────────────────────── */

/** app_settings rows by key; any other table answers nothing. */
let settings;

function makeChain(table) {
  let key = null;
  const chain = {
    select: () => chain,
    eq: (_col, val) => { key = val; return chain; },
    order: () => chain,
    limit: () => chain,
    maybeSingle: async () => {
      if (table === 'app_settings') {
        return { data: Object.prototype.hasOwnProperty.call(settings, key) ? { value: settings[key] } : null, error: null };
      }
      return { data: null, error: null };
    },
  };
  chain.single = chain.maybeSingle;
  return chain;
}

function findRoute(router, method, path) {
  for (const layer of router.stack) {
    if (layer.route && layer.route.path === path && layer.route.methods[method]) return layer.route.stack.map((s) => s.handle);
  }
  throw new Error(`no ${method} ${path}`);
}

async function getConfig({ userId = 'teacher-1', sessionThrows = false } = {}) {
  const routes = require('../../dashboard/routes/portal.routes');
  const stack = findRoute(routes, 'get', '/config');
  const req = {
    params: {}, body: {}, query: {}, method: 'GET', path: '/config', ip: '127.0.0.1', headers: {}, get: () => undefined,
  };
  if (sessionThrows) {
    // A session store that fails mid-request — the route's catch must still answer.
    Object.defineProperty(req, 'session', { get() { throw new Error('session store down'); } });
  } else {
    req.session = userId ? { portalUserId: userId, id: 's' } : {};
  }
  let statusCode = 200;
  let payload = null;
  const res = { status(c) { statusCode = c; return this; }, json(b) { payload = b; return this; } };
  const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    for (const h of stack) {
      let next = false;
      // eslint-disable-next-line no-await-in-loop
      await h(req, res, () => { next = true; });
      if (!next) break;
    }
  } finally {
    errors.mockRestore();
  }
  return { statusCode, payload };
}

beforeEach(() => {
  jest.resetModules();
  settings = {};
  jest.doMock('../../dashboard/config/supabase', () => ({ from: (t) => makeChain(t), rpc: jest.fn() }));
  jest.doMock('../../dashboard/services/portal-coaching.client', () => ({}));
  jest.doMock('../../dashboard/services/r2.service', () => ({
    generatePresignedUrl: jest.fn(), generatePresignedUrls: jest.fn(), isValidR2Url: jest.fn(),
  }));
  jest.doMock('bcryptjs', () => ({ hash: jest.fn(), compare: jest.fn(), genSalt: jest.fn() }), { virtual: true });
  jest.doMock('express-rate-limit', () => jest.fn(() => (_q, _s, n) => n()), { virtual: true });
  jest.doMock('@aws-sdk/client-s3', () => ({ S3Client: jest.fn(), GetObjectCommand: jest.fn() }), { virtual: true });
});
afterEach(() => jest.resetModules());

describe('GET /config — features.observeLpFirst', () => {
  test('absent: a real false, not a missing field', async () => {
    const { payload } = await getConfig();
    expect(payload.features).toHaveProperty('observeLpFirst', false);
  });

  test('on for everyone, with the plan viewer on: true', async () => {
    settings.portal_observe_lp_first = true;
    settings.portal_lesson_plan_open = true;
    expect((await getConfig()).payload.features.observeLpFirst).toBe(true);
  });

  test('a pilot list: true for a user it names, false for everyone else', async () => {
    settings.portal_observe_lp_first = ['teacher-1'];
    settings.portal_lesson_plan_open = true;
    expect((await getConfig()).payload.features.observeLpFirst).toBe(true);
    expect((await getConfig({ userId: 'teacher-2' })).payload.features.observeLpFirst).toBe(false);
  });

  test('without the plan viewer (portal_lesson_plan_open off), it is false', async () => {
    settings.portal_observe_lp_first = true;
    expect((await getConfig()).payload.features.observeLpFirst).toBe(false);
    settings.portal_lesson_plan_open = false;
    expect((await getConfig()).payload.features.observeLpFirst).toBe(false);
  });

  test('the viewer on alone does not turn it on', async () => {
    settings.portal_lesson_plan_open = true;
    const { payload } = await getConfig();
    expect(payload.features.lessonPlanOpen).toBe(true);
    expect(payload.features.observeLpFirst).toBe(false);
  });

  test('false, "yes" or a number: off', async () => {
    settings.portal_lesson_plan_open = true;
    for (const v of [false, 'yes', 1, {}]) {
      settings.portal_observe_lp_first = v;
      expect((await getConfig()).payload.features.observeLpFirst).toBe(false);
    }
  });

  test('logged out: false', async () => {
    settings.portal_observe_lp_first = true;
    settings.portal_lesson_plan_open = true;
    expect((await getConfig({ userId: null })).payload.features.observeLpFirst).toBe(false);
  });

  test('the error fallback says observeLpFirst: false', async () => {
    settings.portal_observe_lp_first = true;
    settings.portal_lesson_plan_open = true;
    const { statusCode, payload } = await getConfig({ sessionThrows: true });
    expect(statusCode).toBe(200);
    expect(payload.features).toHaveProperty('observeLpFirst', false);
  });
});
