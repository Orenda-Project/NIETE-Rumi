/**
 * bd-zrdvmi.108 (ICT sheet, Lesson Plan row 1009: a Grade 9 English teacher asked for the plan in Urdu) —
 * GET /api/portal/config carries `features.lp612UrduOpen`: the app's Grade 6-12 lesson page shows a second button,
 * "In Urdu", that asks the same plan in Urdu (the bot already makes Urdu Grade 6-12 plans; the app only ever asked
 * English). app_settings.portal_lp612_urdu_open (true / a users.id list / "teachers"), fail-closed: a real false on
 * any other value, signed out, and in the error fallback.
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

describe('GET /config — features.lp612UrduOpen', () => {
  test('absent: a real false, not a missing field', async () => {
    const { payload } = await getConfig();
    expect(payload.features).toHaveProperty('lp612UrduOpen', false);
  });

  test('on for everyone: true', async () => {
    settings.portal_lp612_urdu_open = true;
    expect((await getConfig()).payload.features.lp612UrduOpen).toBe(true);
  });

  test('a pilot list: true for a user it names, false for everyone else', async () => {
    settings.portal_lp612_urdu_open = ['teacher-1'];
    expect((await getConfig()).payload.features.lp612UrduOpen).toBe(true);
    expect((await getConfig({ userId: 'teacher-2' })).payload.features.lp612UrduOpen).toBe(false);
  });

  test('false, "yes" or a number: off', async () => {
    for (const v of [false, 'yes', 1, {}]) {
      settings.portal_lp612_urdu_open = v;
      expect((await getConfig()).payload.features.lp612UrduOpen).toBe(false);
    }
  });

  test('logged out: false', async () => {
    settings.portal_lp612_urdu_open = true;
    expect((await getConfig({ userId: null })).payload.features.lp612UrduOpen).toBe(false);
  });

  test('the error fallback says lp612UrduOpen: false', async () => {
    settings.portal_lp612_urdu_open = true;
    const { statusCode, payload } = await getConfig({ sessionThrows: true });
    expect(statusCode).toBe(200);
    expect(payload.features).toHaveProperty('lp612UrduOpen', false);
  });
});
