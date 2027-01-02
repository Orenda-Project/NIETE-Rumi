/**
 * Slow-call records for the portal process (q586).
 *
 * NIETE training pages timed out at ~10 s in bursts, and at the same seconds
 * pages that never call the bot (/config, /me) took 9–28 s. Nothing said which
 * step was slow: the catch paths only console.error, which never reaches Axiom.
 * These two hooks name the step, through the dashboard's own telemetry sink:
 *
 *   timedFetch            — wraps the Supabase client's fetch. A REST call that
 *                           takes thresholdMs or more emits db.call.slow; one that
 *                           throws emits db.call.failed. Table name only: the
 *                           query string carries filter values and is dropped.
 *   startEventLoopMonitor — emits portal.event_loop_stall when the process froze
 *                           for thresholdMs or more inside one window. A frozen
 *                           process makes every in-flight call look slow.
 *
 * Instrumentation never changes an answer: errors are rethrown as they came,
 * and a fault in the sink is swallowed.
 */

const DEFAULT_DB_THRESHOLD_MS = 2000;
const DEFAULT_STALL_THRESHOLD_MS = 1000;
const DEFAULT_WINDOW_MS = 10_000;

function safeEmit(emit, event, data) {
  try {
    emit(event, data);
  } catch (_) {
    // instrumentation must never break a request
  }
}

/** The table (or rpc/<fn>) a PostgREST URL names; 'other' for anything else. */
function tableOf(input) {
  const url = String((input && typeof input === 'object' && input.url) || input || '');
  const m = url.match(/\/rest\/v1\/((?:rpc\/)?[^/?#]+)/);
  return m ? m[1] : 'other';
}

function timedFetch(fetchImpl, { emit, thresholdMs = DEFAULT_DB_THRESHOLD_MS, now = Date.now } = {}) {
  return async function fetchWithTiming(input, init) {
    const started = now();
    const method = (init && init.method) || (input && input.method) || 'GET';
    try {
      const response = await fetchImpl(input, init);
      const ms = now() - started;
      if (ms >= thresholdMs) {
        safeEmit(emit, 'db.call.slow', { table: tableOf(input), method, status: response && response.status, ms });
      }
      return response;
    } catch (error) {
      safeEmit(emit, 'db.call.failed', {
        table: tableOf(input), method, ms: now() - started,
        error: error && error.message, code: (error && error.code) || null,
      });
      throw error;
    }
  };
}

function startEventLoopMonitor({
  emit,
  thresholdMs = DEFAULT_STALL_THRESHOLD_MS,
  intervalMs = DEFAULT_WINDOW_MS,
  histogram,
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval,
} = {}) {
  const hist = histogram || require('perf_hooks').monitorEventLoopDelay({ resolution: 20 });
  hist.enable();
  const timer = setIntervalFn(() => {
    const maxMs = Math.round(hist.max / 1e6);
    if (maxMs >= thresholdMs) {
      safeEmit(emit, 'portal.event_loop_stall', { maxMs, p99Ms: Math.round(hist.percentile(99) / 1e6), windowMs: intervalMs });
    }
    hist.reset();
  }, intervalMs);
  if (timer && timer.unref) timer.unref();
  return function stop() {
    clearIntervalFn(timer);
    hist.disable();
  };
}

module.exports = { timedFetch, tableOf, startEventLoopMonitor };
