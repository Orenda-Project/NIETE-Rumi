'use strict';
/**
 * Asks the seven-day clean-up (shared/services/seven-day-cleanup) every hour whether it is time. Main-queue replicas only;
 * the first time FIRST_MS after boot (the pattern of tde-tick-schedule.js). It runs once a night, between 1 and 5 in
 * Pakistan, and only when app_settings `seven_day_cleanup` says so. At shutdown it stops after the row it is on.
 */
const { logToFile } = require('../shared/utils/logger');

const FIRST_MS = 4 * 60 * 1000;
const TICK_MS = 60 * 60 * 1000;

function withCorrelation(job) {
  const { runWithCorrelation, generateCorrelationId } = require('../shared/utils/structured-logger');
  return runWithCorrelation(generateCorrelationId(), job);
}

function scheduleSevenDayCleanup({
  worker: w = null, hasMainQueue = false, setIntervalFn = setInterval, setTimeoutFn = setTimeout,
  tick: ask = (o) => withCorrelation(() => require('../shared/services/seven-day-cleanup').tick(o)),
} = {}) {
  if (!hasMainQueue) return null;
  const stop = () => !!(w && w.isShuttingDown);
  let busy = false;
  const tick = async () => {
    if (busy || stop()) return null;
    busy = true;
    try {
      return await ask({ stop });
    } catch (error) {
      logToFile('Error in the seven-day clean-up (non-fatal)', { error: error && error.message }, 'error');
      return null;
    } finally { busy = false; }
  };
  const first = setTimeoutFn(() => {
    const timer = setIntervalFn(tick, TICK_MS);
    if (timer && typeof timer.unref === 'function') timer.unref();
    return tick();
  }, FIRST_MS);
  if (first && typeof first.unref === 'function') first.unref();
  logToFile('Seven-day clean-up scheduled (asks every hour; does nothing until app_settings seven_day_cleanup is set)');
  return { tick };
}

module.exports = { scheduleSevenDayCleanup, FIRST_MS, TICK_MS };
