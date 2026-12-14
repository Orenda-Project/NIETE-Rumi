/**
 * q586 — the slow-call hooks must actually be attached in the running portal,
 * not just exist. The dashboard's latency logger once looked instrumented and
 * shipped nothing for months (middleware/latency-logger.js), so the wiring is pinned.
 */
const fs = require('fs');
const path = require('path');

afterEach(() => {
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  jest.resetModules();
});

test('the portal Supabase client times every REST call through timedFetch', async () => {
  jest.resetModules();
  process.env.SUPABASE_URL = 'https://x.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'k';
  const createClient = jest.fn(() => ({}));
  const logEvent = jest.fn();
  jest.doMock('@supabase/supabase-js', () => ({ createClient }));
  jest.doMock('../../dashboard/services/telemetry.service', () => ({ logEvent }));
  const realFetch = global.fetch;
  global.fetch = jest.fn().mockRejectedValue(Object.assign(new Error('fetch failed'), { code: 'UND_ERR_SOCKET' }));
  try {
    require('../../dashboard/config/supabase');
    const opts = createClient.mock.calls[0][2];
    expect(typeof opts.global.fetch).toBe('function');
    await expect(opts.global.fetch('https://x.supabase.co/rest/v1/training_levels?select=id')).rejects.toThrow('fetch failed');
    expect(logEvent).toHaveBeenCalledWith('db.call.failed', expect.objectContaining({ table: 'training_levels', code: 'UND_ERR_SOCKET' }));
  } finally {
    global.fetch = realFetch;
  }
});

test('the portal server starts the event-loop stall monitor on the telemetry sink', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../dashboard/index.js'), 'utf8');
  expect(src).toMatch(/startEventLoopMonitor\(\{\s*emit:/);
  expect(src).toMatch(/require\('\.\/lib\/slow-call-log'\)/);
});
