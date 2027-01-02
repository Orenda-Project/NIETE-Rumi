/**
 * q586 — the bot side of the portal's 10 s training timeouts.
 *
 * The bot's /api/internal/training/* handlers log nothing on success, so when
 * the portal gave up at 10 s there was no way to tell a slow bot handler from a
 * request that never reached the bot. trainingRoute now logs any handler that
 * takes 2 s or more: logToFile('Internal training API slow', { route, ms }).
 */

let router;
let training;
let logger;
let nowSpy;

function findRoute(r, path) {
  for (const layer of r.stack) {
    if (layer.route && layer.route.methods.post && layer.route.path === path) return layer.route.stack.map(s => s.handle);
  }
  return null;
}

async function invoke(path, body) {
  const stack = findRoute(router, path);
  const req = { headers: { 'x-api-key': 'k' }, body, ip: '127.0.0.1', method: 'POST', path };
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
  process.env.INTERNAL_API_KEY = 'k';
  logger = { logToFile: jest.fn(), logError: jest.fn() };
  jest.doMock('../../bot/shared/utils/logger', () => logger);
  jest.doMock('../../bot/shared/services/lesson-plan-queue.service', () => ({ createAndQueueGrounded: jest.fn() }));
  training = {
    loadVisibleLevelsWithProgress: jest.fn().mockResolvedValue([]),
    checkModuleUnlocked: jest.fn().mockResolvedValue({ ok: true }),
  };
  jest.doMock('../../bot/shared/routes/teacher-training-endpoint', () => training);
  router = require('../../bot/shared/routes/internal-api.routes');
});

afterEach(() => {
  if (nowSpy) nowSpy.mockRestore();
  nowSpy = null;
  delete process.env.INTERNAL_API_KEY;
  jest.resetModules();
});

function times(...seq) {
  nowSpy = jest.spyOn(Date, 'now');
  for (const t of seq) nowSpy.mockReturnValueOnce(t);
}

function slowLines() {
  return logger.logToFile.mock.calls.filter(([m]) => m === 'Internal training API slow').map(([, d]) => d);
}

test('a level-states handler taking 8.5 s logs route and ms, and still answers', async () => {
  times(1_000, 9_500);
  const { statusCode, payload } = await invoke('/training/level-states', { userId: 'u1' });
  expect(statusCode).toBe(200);
  expect(payload).toEqual({ success: true, levels: [] });
  expect(slowLines()).toEqual([{ route: 'level-states', ms: 8_500 }]);
});

test('a module-unlocked handler under 2 s logs nothing', async () => {
  times(0, 1_200);
  await invoke('/training/module-unlocked', { userId: 'u1', moduleId: 171 });
  expect(slowLines()).toEqual([]);
});

test('a slow handler that throws is logged as slow as well as failed', async () => {
  training.loadVisibleLevelsWithProgress.mockRejectedValue(new Error('statement timeout'));
  times(0, 12_000);
  const { statusCode } = await invoke('/training/level-states', { userId: 'u1' });
  expect(statusCode).toBe(500);
  expect(slowLines()).toEqual([{ route: 'level-states', ms: 12_000 }]);
  expect(logger.logError).toHaveBeenCalledWith('Internal training API failed', expect.objectContaining({ route: 'level-states' }));
});
