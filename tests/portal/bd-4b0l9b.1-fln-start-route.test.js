/**
 * bd-4b0l9b.1 — POST /coaching-upload/start with an FLN plan picked ({ flnId }).
 *
 * The bot does not hold the FLN corpus, so the portal resolves the pick to its text on the server and sends the bot
 * { flnId, text }. Anything the browser sends as `text` is dropped: the text always comes from the corpus.
 */
require('../fixtures/portal-auth-live').installLivePortalAccounts();

let client;
let resolveFlnPick;

function makeChain(table) {
  const rows = table === 'app_settings' ? [{ key: 'portal_self_observation', value: true }] : [];
  const tests = [];
  const run = () => rows.filter((r) => tests.every((t) => t(r)));
  const chain = {
    select: () => chain, in: () => chain, order: () => chain, limit: () => chain, gte: () => chain, not: () => chain,
    eq: (c, v) => { tests.push((r) => r[c] === v); return chain; },
    maybeSingle: async () => ({ data: run()[0] || null, error: null }),
    then: (res, rej) => Promise.resolve({ data: run(), error: null }).then(res, rej),
  };
  chain.single = chain.maybeSingle;
  return chain;
}

async function invoke(body) {
  const routes = require('../../dashboard/routes/portal.routes');
  const layer = routes.stack.find((l) => l.route && l.route.path === '/coaching-upload/start' && l.route.methods.post);
  const req = { session: { portalUserId: 'teacher-1', id: 's' }, body, params: {}, query: {}, method: 'POST', headers: {}, get: () => undefined, ip: '127.0.0.1' };
  let statusCode = 200;
  let payload = null;
  const res = { status(c) { statusCode = c; return this; }, json(b) { payload = b; return this; } };
  for (const h of layer.route.stack.map((s) => s.handle)) {
    let next = false;
    // eslint-disable-next-line no-await-in-loop
    await h(req, res, () => { next = true; });
    if (!next) break;
  }
  return { statusCode, payload };
}

beforeEach(() => {
  jest.resetModules();
  client = { startSession: jest.fn().mockResolvedValue({ httpStatus: 200, body: { success: true, coachingSessionId: 'cs-1' } }) };
  resolveFlnPick = jest.fn().mockResolvedValue({ text: '# Counting to 10' });
  jest.doMock('../../dashboard/services/portal-coaching.client', () => client);
  jest.doMock('../../dashboard/services/fln-coaching-plan', () => ({ resolveFlnPick }));
  jest.doMock('../../dashboard/config/supabase', () => ({ from: (t) => makeChain(t), rpc: jest.fn() }));
  jest.doMock('bcryptjs', () => ({ hash: jest.fn(), compare: jest.fn(), genSalt: jest.fn() }), { virtual: true });
  jest.doMock('express-rate-limit', () => jest.fn(() => (_q, _s, n) => n()), { virtual: true });
  jest.doMock('@aws-sdk/client-s3', () => ({ S3Client: jest.fn(), GetObjectCommand: jest.fn() }), { virtual: true });
});
afterEach(() => jest.resetModules());

test('an FLN pick is resolved for the SESSION user and sent to the bot as { flnId, text }', async () => {
  const { statusCode } = await invoke({ key: 'k', lessonPlan: { flnId: '10208', text: 'forged', userId: 'x' } });
  expect(statusCode).toBe(200);
  expect(resolveFlnPick).toHaveBeenCalledWith({ userId: 'teacher-1', flnId: '10208' });
  expect(client.startSession.mock.calls[0][0].lessonPlan).toEqual({ flnId: '10208', text: '# Counting to 10' });
});

test('a pick the server refuses is a 400 with its reason, and the bot is never called', async () => {
  resolveFlnPick.mockResolvedValue({ reason: 'plan_not_found' });
  const { statusCode, payload } = await invoke({ key: 'k', lessonPlan: { flnId: '10208' } });
  expect(statusCode).toBe(400);
  expect(payload).toMatchObject({ success: false, reason: 'plan_not_found' });
  expect(client.startSession).not.toHaveBeenCalled();
});

test('a library pick still passes through untouched, without an FLN lookup', async () => {
  await invoke({ key: 'k', lessonPlan: { lessonId: 'g4-sst-ch3-seg2', text: 'x' } });
  expect(resolveFlnPick).not.toHaveBeenCalled();
  expect(client.startSession.mock.calls[0][0].lessonPlan).toEqual({ lessonId: 'g4-sst-ch3-seg2' });
});
