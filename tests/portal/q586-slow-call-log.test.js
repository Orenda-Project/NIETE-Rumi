/**
 * q586 — the portal must say WHICH step was slow when a training page times out.
 *
 * Evidence (niete-logs, 7–14 Dec 2026): /training/levels answered 500 and
 * /training/module/:id answered 503 at ~10.1–11.2 s, 15 times, in bursts. At the
 * same seconds, pages that never call the bot (/config, /me, /me/notices) also
 * took 9–28 s. The portal's catch paths only console.error, and console output
 * never reaches Axiom, so none of those failures says what it was waiting on.
 *
 * dashboard/lib/slow-call-log.js adds three records, all through the dashboard's
 * own telemetry sink:
 *   - db.call.slow / db.call.failed  — one Supabase REST call, by table only
 *   - portal.event_loop_stall         — the portal process itself froze
 * Instrumentation must never change an answer: errors are rethrown unchanged.
 */

const { timedFetch, tableOf, startEventLoopMonitor } = require('../../dashboard/lib/slow-call-log');

function clock(...times) {
  const seq = [...times];
  return () => (seq.length > 1 ? seq.shift() : seq[0]);
}

describe('tableOf — names the table, never the filters', () => {
  test('a PostgREST table read keeps only the table name', () => {
    expect(tableOf('https://x.supabase.co/rest/v1/training_levels?select=id&user_id=eq.abc')).toBe('training_levels');
  });
  test('an rpc keeps its function name', () => {
    expect(tableOf('https://x.supabase.co/rest/v1/rpc/get_things?x=1')).toBe('rpc/get_things');
  });
  test('a Request-like object and a non-REST URL are handled', () => {
    expect(tableOf({ url: 'https://x.supabase.co/rest/v1/users?id=eq.1' })).toBe('users');
    expect(tableOf('https://x.supabase.co/storage/v1/object/a')).toBe('other');
  });
});

describe('timedFetch — a slow or failed database call leaves a record', () => {
  test('a fast call emits nothing and returns the response untouched', async () => {
    const emit = jest.fn();
    const response = { status: 200 };
    const f = timedFetch(jest.fn().mockResolvedValue(response), { emit, thresholdMs: 2000, now: clock(0, 150) });
    await expect(f('https://x/rest/v1/users?id=eq.1', { method: 'GET' })).resolves.toBe(response);
    expect(emit).not.toHaveBeenCalled();
  });

  test('a call over the threshold emits db.call.slow with table, method, status and ms', async () => {
    const emit = jest.fn();
    const f = timedFetch(jest.fn().mockResolvedValue({ status: 200 }), { emit, thresholdMs: 2000, now: clock(1000, 9500) });
    await f('https://x/rest/v1/teacher_training_progress?user_id=eq.u1', { method: 'GET' });
    expect(emit).toHaveBeenCalledWith('db.call.slow', { table: 'teacher_training_progress', method: 'GET', status: 200, ms: 8500 });
  });

  test('a thrown call emits db.call.failed and rethrows the same error', async () => {
    const emit = jest.fn();
    const boom = Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
    const f = timedFetch(jest.fn().mockRejectedValue(boom), { emit, now: clock(0, 10300) });
    await expect(f('https://x/rest/v1/training_modules?id=eq.3', { method: 'POST' })).rejects.toBe(boom);
    expect(emit).toHaveBeenCalledWith('db.call.failed', {
      table: 'training_modules', method: 'POST', ms: 10300, error: 'socket hang up', code: 'ECONNRESET',
    });
  });

  test('a logging fault never breaks the call', async () => {
    const emit = jest.fn(() => { throw new Error('sink down'); });
    const f = timedFetch(jest.fn().mockResolvedValue({ status: 200 }), { emit, thresholdMs: 1, now: clock(0, 50) });
    await expect(f('https://x/rest/v1/users')).resolves.toEqual({ status: 200 });
  });
});

describe('startEventLoopMonitor — a frozen portal process leaves a record', () => {
  function fakeHistogram(maxMs, p99Ms) {
    return {
      enable: jest.fn(), disable: jest.fn(), reset: jest.fn(),
      get max() { return maxMs * 1e6; },
      percentile: jest.fn(() => p99Ms * 1e6),
    };
  }

  function run(hist, thresholdMs = 1000) {
    const emit = jest.fn();
    let tick;
    const setIntervalFn = jest.fn((fn) => { tick = fn; return { unref: jest.fn() }; });
    const stop = startEventLoopMonitor({ emit, thresholdMs, intervalMs: 10_000, histogram: hist, setIntervalFn, clearIntervalFn: jest.fn() });
    return { emit, tick: () => tick(), stop, setIntervalFn };
  }

  test('a stall over the threshold emits portal.event_loop_stall with max and p99 in ms', () => {
    const hist = fakeHistogram(4200, 900);
    const { emit, tick } = run(hist);
    tick();
    expect(emit).toHaveBeenCalledWith('portal.event_loop_stall', { maxMs: 4200, p99Ms: 900, windowMs: 10_000 });
    expect(hist.reset).toHaveBeenCalled();
  });

  test('a healthy window emits nothing but still resets', () => {
    const hist = fakeHistogram(40, 20);
    const { emit, tick } = run(hist);
    tick();
    expect(emit).not.toHaveBeenCalled();
    expect(hist.reset).toHaveBeenCalled();
  });

  test('the timer never holds the process open, and stop disables the histogram', () => {
    const hist = fakeHistogram(0, 0);
    const { stop, setIntervalFn } = run(hist);
    expect(setIntervalFn.mock.results[0].value.unref).toHaveBeenCalled();
    stop();
    expect(hist.disable).toHaveBeenCalled();
  });
});
