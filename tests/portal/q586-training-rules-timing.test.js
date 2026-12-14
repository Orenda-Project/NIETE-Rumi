/**
 * q586 — a failed or slow call to the bot's training API must leave a record.
 *
 * The 10 s timeouts on /training/levels (500) and /training/module/:id (503) are
 * the client's TIMEOUT_MS. The gate's console.error never reaches Axiom, so the
 * failures carried no path, no duration and no error code. The client now emits
 * through the dashboard telemetry sink:
 *   - training_rules.call_failed { path, ms, code, status }
 *   - training_rules.call_slow   { path, ms }   (success over 2 s)
 * Fail-closed behaviour is unchanged: the gate still denies, reads still throw.
 */

let axiosPost;
let logEvent;
let client;
let nowSpy;

beforeEach(() => {
  jest.resetModules();
  process.env.MAIN_BOT_URL = 'https://bot.example.test';
  process.env.INTERNAL_API_KEY = 'k';
  axiosPost = jest.fn();
  logEvent = jest.fn();
  jest.doMock('axios', () => ({ post: axiosPost, get: jest.fn() }), { virtual: true });
  jest.doMock('../../dashboard/services/telemetry.service', () => ({ logEvent }));
  client = require('../../dashboard/services/training-rules.service');
});

afterEach(() => {
  if (nowSpy) nowSpy.mockRestore();
  nowSpy = null;
  delete process.env.MAIN_BOT_URL;
  delete process.env.INTERNAL_API_KEY;
  jest.resetModules();
});

function times(...seq) {
  nowSpy = jest.spyOn(Date, 'now');
  for (const t of seq) nowSpy.mockReturnValueOnce(t);
}

test('a timed-out read emits call_failed with path, ms and the axios code, then still throws', async () => {
  const timeout = Object.assign(new Error('timeout of 10000ms exceeded'), { code: 'ECONNABORTED' });
  axiosPost.mockRejectedValueOnce(timeout);
  times(0, 10_050);
  await expect(client.getLevelStates('u1')).rejects.toBe(timeout);
  expect(logEvent).toHaveBeenCalledWith('training_rules.call_failed', {
    path: 'level-states', ms: 10_050, code: 'ECONNABORTED', status: null, error: 'timeout of 10000ms exceeded',
  });
});

test('a timed-out gate emits call_failed and still denies with 503', async () => {
  axiosPost.mockRejectedValueOnce(Object.assign(new Error('timeout'), { code: 'ECONNABORTED' }));
  times(0, 10_010);
  const gate = await client.checkModuleUnlocked('u1', 171);
  expect(gate).toMatchObject({ ok: false, status: 503 });
  expect(logEvent).toHaveBeenCalledWith('training_rules.call_failed', expect.objectContaining({ path: 'module-unlocked', ms: 10_010, code: 'ECONNABORTED' }));
});

test('a bot 500 carries its HTTP status', async () => {
  axiosPost.mockRejectedValueOnce(Object.assign(new Error('Request failed with status code 500'), { response: { status: 500 } }));
  times(0, 300);
  await expect(client.getLevelStates('u1')).rejects.toThrow();
  expect(logEvent).toHaveBeenCalledWith('training_rules.call_failed', expect.objectContaining({ path: 'level-states', status: 500, code: null }));
});

test('a slow success emits call_slow', async () => {
  axiosPost.mockResolvedValueOnce({ data: { success: true, levels: [] } });
  times(0, 4_200);
  await client.getLevelStates('u1');
  expect(logEvent).toHaveBeenCalledWith('training_rules.call_slow', { path: 'level-states', ms: 4_200 });
});

test('a fast success emits nothing', async () => {
  axiosPost.mockResolvedValueOnce({ data: { success: true, levels: [] } });
  times(0, 400);
  await client.getLevelStates('u1');
  expect(logEvent).not.toHaveBeenCalled();
});

test('a telemetry fault never changes the answer', async () => {
  logEvent.mockImplementation(() => { throw new Error('sink down'); });
  axiosPost.mockResolvedValueOnce({ data: { success: true, levels: [{ id: 1 }] } });
  times(0, 5_000);
  await expect(client.getLevelStates('u1')).resolves.toEqual([{ id: 1 }]);
});
