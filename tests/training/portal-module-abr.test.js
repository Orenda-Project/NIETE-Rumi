/**
 * bd-lbqlym (queue #425) — the portal routes for adaptive-bitrate training videos.
 *
 *   GET /training/module/:id   adds video_hls + video_360p ONLY when app_settings.training_video_abr names the module
 *   GET /training/abr/:token/:file   needs no login (the token is the gate) and is mounted on the real router
 *
 * Same mock harness as tests/training/portal-module-media.test.js.
 */
// Not a suite about the sign-in account check: every session user reads as live (tests/fixtures/portal-auth-live.js).
require('../fixtures/portal-auth-live').installLivePortalAccounts();

let supabaseFrom;
let tableStates;

const R2_HOST = 'https://mock-account-id.r2.cloudflarestorage.com';

function makeChain(tableName) {
  const state = tableStates[tableName] || {};
  const record = { table: tableName, filters: {}, orderCol: null, orderDir: null, selectOpts: null };
  const chain = {};

  const computeRows = () => {
    let rows = typeof state.rows === 'function' ? state.rows(record.filters) : (state.rows || []);
    if (Array.isArray(state.filterCols)) {
      for (const col of state.filterCols) {
        if (col in record.filters && typeof record.filters[col] !== 'object') {
          // String-coerced equality — Postgres coerces a text param against a
          // bigint column, so the mock must too (:id params arrive as strings).
          rows = rows.filter((r) => String(r[col]) === String(record.filters[col]));
        }
      }
    }
    return rows;
  };

  const finalize = () => {
    if (state.error) return { data: null, error: state.error };
    const rows = computeRows();
    return { data: rows[0] || null, error: null };
  };
  const finalizeMany = () => {
    if (state.error) return { data: null, count: null, error: state.error };
    let rows = computeRows();
    if (record.orderCol) {
      const dir = record.orderDir === 'asc' ? 1 : -1;
      rows = [...rows].sort((a, b) => {
        const av = a[record.orderCol], bv = b[record.orderCol];
        if (av === bv) return 0;
        if (av == null) return 1;
        if (bv == null) return -1;
        return av < bv ? -1 * dir : 1 * dir;
      });
    }
    if (record.selectOpts && record.selectOpts.head) {
      return { data: null, count: rows.length, error: null };
    }
    return { data: rows, count: rows.length, error: null };
  };

  chain.select = jest.fn((_cols, opts) => { record.selectOpts = opts || null; return chain; });
  ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'like', 'ilike', 'is', 'not'].forEach((m) => {
    chain[m] = jest.fn((col, val) => { record.filters[col] = val; return chain; });
  });
  chain.in = jest.fn((col, vals) => { record.filters[col] = { in: vals }; return chain; });
  chain.order = jest.fn((col, opts) => {
    record.orderCol = col;
    record.orderDir = opts && opts.ascending ? 'asc' : 'desc';
    return chain;
  });
  chain.limit = jest.fn(() => chain);
  chain.maybeSingle = jest.fn(async () => finalize());
  chain.single = jest.fn(async () => finalize());
  chain.insert = jest.fn(() => ({
    select: jest.fn().mockReturnThis(),
    single: jest.fn(async () => ({ data: { id: 'x' }, error: null })),
    then: (resolve, reject) => Promise.resolve({ data: null, error: null }).then(resolve, reject),
  }));
  chain.upsert = jest.fn(() => ({
    then: (resolve, reject) => Promise.resolve({ data: null, error: null }).then(resolve, reject),
  }));
  chain.then = (resolve, reject) => Promise.resolve(finalizeMany()).then(resolve, reject);
  return chain;
}

function findRoute(router, method, path) {
  for (const layer of router.stack) {
    if (!layer.route) continue;
    const p = layer.route.path;
    const methods = layer.route.methods || {};
    if (methods[method] && p === path) return layer.route.stack.map(s => s.handle);
  }
  return null;
}

async function invoke({ userId, params = {}, routePath = '/training/module/:id', method = 'get' }) {
  const routes = require('../../dashboard/routes/portal.routes');
  const stack = findRoute(routes, method, routePath);
  if (!stack) throw new Error(`Route ${method.toUpperCase()} ${routePath} not found`);

  const req = {
    session: userId ? { portalUserId: userId, id: 'sess-1' } : null,
    params, body: {}, query: params.query || {},
    method: method.toUpperCase(),
    path: routePath,
    ip: '127.0.0.1',
    headers: {},
    get: () => undefined,
  };

  let statusCode = 200;
  let payload = null;
  const res = {
    status(code) { statusCode = code; return this; },
    json(b) { payload = b; return this; },
    set() { return this; },
    send(b) { payload = b; return this; },
    redirect(c, u) { statusCode = c; payload = u; return this; },
  };

  let advanced = true;
  for (const handler of stack) {
    if (!advanced) break;
    advanced = false;
    // eslint-disable-next-line no-await-in-loop
    await new Promise((resolve) => {
      const maybe = handler(req, res, () => { advanced = true; resolve(); });
      if (maybe && typeof maybe.then === 'function') {
        maybe.then(() => resolve(), () => resolve());
      } else if (advanced === false) {
        resolve();
      }
    });
  }
  return { statusCode, payload };
}

function seedModule(moduleRow, { questions = [] } = {}) {
  tableStates.training_modules = {
    rows: [{ id: 42, course_id: 7, title: 'M', is_active: true, ...moduleRow }],
  };
  tableStates.training_courses = {
    rows: [{ id: 7, level_id: 1, title: 'C' }],
  };
  tableStates.training_levels = {
    rows: [{ id: 1, name: 'L1', order_index: 0, is_active: true }],
  };
  tableStates.training_questions = { rows: questions, filterCols: ['training_module_id'] };
  tableStates.teacher_training_progress = { rows: [] };
  tableStates.training_assessment_attempts = { rows: [] };
  tableStates.training_grand_quizzes = { rows: [] };
  require('../fixtures/delegate-training-to-bot').seedProgramScope(tableStates);
}

beforeEach(() => {
  jest.resetModules();
  tableStates = {};

  supabaseFrom = jest.fn((tbl) => makeChain(tbl));
  jest.doMock('../../dashboard/config/supabase', () => ({
    from: supabaseFrom,
    rpc: jest.fn().mockResolvedValue({ error: null }),
  }));
  const { installTrainingDelegation } = require('../fixtures/delegate-training-to-bot');
  installTrainingDelegation(() => supabaseFrom);
  // Realistic R2 mock: only R2-hosted URLs validate + presign. Mirrors the
  // real isValidR2Url host check so pass-through behaviour is actually
  // exercised (a blanket `true` mock would hide the bug this guards).
  jest.doMock('../../dashboard/services/r2.service', () => ({
    isValidR2Url: jest.fn((url) => !!url && url.includes('r2.cloudflarestorage.com')),
    generatePresignedUrl: jest.fn(async (url) =>
      url && url.includes('r2.cloudflarestorage.com') ? `presigned:${url}` : null
    ),
    generatePresignedUrls: jest.fn().mockResolvedValue([]),
    extractKeyFromUrl: jest.fn((url) => url.split('/mock-bucket/')[1]),
    presignKey: jest.fn(async (key, ttl) => `signed:${key}:${ttl}`),
    getObjectText: jest.fn(async () => '#EXTM3U\n'),
    objectExists: jest.fn(async () => true),
    openRange: jest.fn(),
  }));
  jest.doMock('bcryptjs', () => ({ hash: jest.fn(), compare: jest.fn(), genSalt: jest.fn() }), { virtual: true });
  jest.doMock('express-rate-limit', () => jest.fn(() => (_req, _res, next) => next()), { virtual: true });
  jest.doMock('@aws-sdk/client-s3', () => ({ S3Client: jest.fn(), GetObjectCommand: jest.fn() }), { virtual: true });
});

afterEach(() => {
  jest.resetModules();
  delete process.env.SESSION_SECRET;
  delete process.env.TRAINING_ABR_SECRET;
  delete process.env.TRAINING_ABR_PROXY;
});

const VIDEO = `${R2_HOST}/mock-bucket/training/TALEEMABAD/42/abc.mp4`;

function setSwitch(value) {
  tableStates.app_settings = { rows: [{ key: 'training_video_abr', value }], filterCols: ['key'] };
}

describe('GET /training/module/:id — the HLS switch', () => {
  beforeEach(() => { process.env.SESSION_SECRET = 'route-test-secret'; });

  it('with no switch row, the response is exactly what it was (no HLS fields)', async () => {
    seedModule({ video_url: VIDEO, audio_url: null, source_media_url: null });
    const { statusCode, payload } = await invoke({ userId: 'user-1', params: { id: '42' } });
    expect(statusCode).toBe(200);
    expect(payload.module.video_url).toBe(`presigned:${VIDEO}`);
    expect(payload.module).not.toHaveProperty('video_hls');
    expect(payload.module).not.toHaveProperty('video_360p');
  });

  it('switched on for another module: still nothing', async () => {
    seedModule({ video_url: VIDEO, audio_url: null, source_media_url: null });
    setSwitch({ modules: [7] });
    const { payload } = await invoke({ userId: 'user-1', params: { id: '42' } });
    expect(payload.module).not.toHaveProperty('video_hls');
  });

  it('switched on for everyone but THIS video is not encoded yet: nothing added, the page is exactly as before', async () => {
    const r2 = require('../../dashboard/services/r2.service');
    r2.objectExists.mockResolvedValue(false);
    seedModule({ video_url: VIDEO, audio_url: null, source_media_url: null });
    setSwitch('all');
    const { payload } = await invoke({ userId: 'user-1', params: { id: '42' } });
    expect(payload.module.video_url).toBe(`presigned:${VIDEO}`);
    expect(payload.module).not.toHaveProperty('video_hls');
    expect(payload.module).not.toHaveProperty('video_360p');
    expect(r2.objectExists).toHaveBeenCalledWith('training/abr/TALEEMABAD/42/abc/master.m3u8');
  });

  it('switched on for this module: adds video_hls and video_360p and KEEPS the original video_url', async () => {
    seedModule({ video_url: VIDEO, audio_url: null, source_media_url: null });
    setSwitch({ modules: [42] });
    const { payload } = await invoke({ userId: 'user-1', params: { id: '42' } });
    expect(payload.module.video_url).toBe(`presigned:${VIDEO}`);
    expect(payload.module.video_hls).toMatch(/^\/api\/portal\/training\/abr\/[\w-]+\.[\w-]+\/master\.m3u8$/);
    expect(payload.module.video_360p).toBe('signed:training/abr/TALEEMABAD/42/abc/360p.mp4:21600');
  });

  it('switched on but no secret in the environment: nothing added, page still works', async () => {
    delete process.env.SESSION_SECRET;
    seedModule({ video_url: VIDEO, audio_url: null, source_media_url: null });
    setSwitch('all');
    const { statusCode, payload } = await invoke({ userId: 'user-1', params: { id: '42' } });
    expect(statusCode).toBe(200);
    expect(payload.module).not.toHaveProperty('video_hls');
  });
});

describe('GET /training/abr/:token/:file', () => {
  it('is on the router and has NO auth middleware in front of it', () => {
    const routes = require('../../dashboard/routes/portal.routes');
    const stack = findRoute(routes, 'get', '/training/abr/:token/:file');
    expect(stack).not.toBeNull();
    expect(stack).toHaveLength(1);
  });

  it('serves a master playlist for a good token and refuses a bad one — with no session at all', async () => {
    process.env.SESSION_SECRET = 'route-test-secret';
    const abr = require('../../dashboard/lib/training-abr');
    const token = abr.signToken({ prefix: 'training/abr/TALEEMABAD/42/abc/', secret: 'route-test-secret' });
    const ok = await invoke({ userId: null, routePath: '/training/abr/:token/:file', params: { token, file: 'master.m3u8' } });
    expect(ok.statusCode).toBe(200);
    const bad = await invoke({ userId: null, routePath: '/training/abr/:token/:file', params: { token: 'x.y', file: 'master.m3u8' } });
    expect(bad.statusCode).toBe(403);
  });
});
