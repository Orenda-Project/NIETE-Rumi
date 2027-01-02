/**
 * q586 — when GET /training/levels or GET /training/module/:id fails, the
 * failure must reach Axiom.
 *
 * Both catch blocks only console.error, which never leaves the container, so
 * ~15 timeouts in a week (niete-logs, 7–14 Dec 2026) left no cause behind. Each
 * catch now also emits portal.training.failed { route, ms, error, code } through
 * the dashboard telemetry sink. The answer to the teacher is unchanged.
 */

require('../fixtures/portal-auth-live').installLivePortalAccounts();

let logEvent;
let rules;
let tables;

function chainFor(table) {
  const state = tables[table] || {};
  const chain = {};
  const pass = () => chain;
  ['select', 'eq', 'neq', 'in', 'is', 'not', 'order', 'limit', 'range', 'gt', 'gte', 'lt', 'lte'].forEach((m) => { chain[m] = jest.fn(pass); });
  const result = () => (state.error ? { data: null, error: state.error } : { data: state.rows || [], error: null });
  chain.maybeSingle = jest.fn(async () => (state.error ? { data: null, error: state.error } : { data: (state.rows || [])[0] || null, error: null }));
  chain.single = chain.maybeSingle;
  chain.then = (resolve, reject) => Promise.resolve(result()).then(resolve, reject);
  return chain;
}

function findRoute(router, method, path) {
  for (const layer of router.stack) {
    if (layer.route && layer.route.methods[method] && layer.route.path === path) return layer.route.stack.map(s => s.handle);
  }
  return null;
}

async function invoke(path, params = {}) {
  const router = require('../../dashboard/routes/portal.routes');
  const stack = findRoute(router, 'get', path);
  const req = { session: { portalUserId: 'u1', id: 's1' }, params, query: {}, method: 'GET', path, ip: '127.0.0.1', headers: {}, get: () => undefined };
  let statusCode = 200; let payload = null;
  const res = { status(c) { statusCode = c; return this; }, json(b) { payload = b; return this; } };
  let advanced = true;
  for (const handler of stack) {
    if (!advanced) break;
    advanced = false;
    // eslint-disable-next-line no-await-in-loop
    await new Promise((resolve) => {
      const maybe = handler(req, res, () => { advanced = true; resolve(); });
      if (maybe && typeof maybe.then === 'function') maybe.then(() => resolve(), () => resolve());
      else if (!advanced) resolve();
    });
  }
  return { statusCode, payload };
}

beforeEach(() => {
  jest.resetModules();
  tables = {};
  logEvent = jest.fn();
  rules = {
    getLevelStates: jest.fn(),
    checkLevelUnlocked: jest.fn().mockResolvedValue({ ok: true }),
    checkModuleUnlocked: jest.fn().mockResolvedValue({ ok: true }),
  };
  jest.doMock('../../dashboard/config/supabase', () => ({ from: jest.fn(t => chainFor(t)), rpc: jest.fn().mockResolvedValue({ error: null }) }));
  jest.doMock('../../dashboard/services/telemetry.service', () => ({ logEvent, flush: jest.fn() }));
  jest.doMock('../../dashboard/services/training-rules.service', () => rules);
  jest.doMock('../../dashboard/services/r2.service', () => ({
    generatePresignedUrl: jest.fn().mockResolvedValue(null),
    generatePresignedUrls: jest.fn().mockResolvedValue([]),
    isValidR2Url: jest.fn().mockReturnValue(true),
  }));
  jest.doMock('bcryptjs', () => ({ hash: jest.fn(), compare: jest.fn(), genSalt: jest.fn() }), { virtual: true });
  jest.doMock('express-rate-limit', () => jest.fn(() => (_req, _res, next) => next()), { virtual: true });
  jest.doMock('@aws-sdk/client-s3', () => ({ S3Client: jest.fn(), GetObjectCommand: jest.fn() }), { virtual: true });
});

afterEach(() => jest.resetModules());

function failures() {
  return logEvent.mock.calls.filter(([e]) => e === 'portal.training.failed').map(([, d]) => d);
}

test('levels: a bot timeout answers 500 as before AND emits portal.training.failed', async () => {
  rules.getLevelStates.mockRejectedValue(Object.assign(new Error('timeout of 10000ms exceeded'), { code: 'ECONNABORTED' }));
  const { statusCode, payload } = await invoke('/training/levels');
  expect(statusCode).toBe(500);
  expect(payload).toEqual({ success: false, error: 'Failed to load levels' });
  const [f] = failures();
  expect(f).toMatchObject({ route: '/training/levels', error: 'timeout of 10000ms exceeded', code: 'ECONNABORTED' });
  expect(Number.isFinite(f.ms)).toBe(true);
});

test('levels: a database error carries the Postgres code', async () => {
  tables.training_levels = { error: { message: 'canceling statement due to statement timeout', code: '57014' } };
  const { statusCode } = await invoke('/training/levels');
  expect(statusCode).toBe(500);
  expect(failures()[0]).toMatchObject({ route: '/training/levels', code: '57014' });
});

test('module: a thrown lookup answers 500 as before AND emits portal.training.failed', async () => {
  tables.training_modules = { error: { message: 'fetch failed', code: null } };
  const { statusCode } = await invoke('/training/module/:id', { id: '171' });
  expect(statusCode).toBe(500);
  expect(failures()[0]).toMatchObject({ route: '/training/module/:id', error: 'fetch failed' });
});

test('levels: a healthy request emits no failure', async () => {
  rules.getLevelStates.mockResolvedValue([]);
  const { statusCode } = await invoke('/training/levels');
  expect(statusCode).toBe(200);
  expect(failures()).toEqual([]);
});
