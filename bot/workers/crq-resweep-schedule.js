'use strict';
/**
 * bd-hrurui — schedules the module-exam written-answer re-sweep
 * (shared/services/training/module-exam-crq-resweep.service) on the worker. Main-queue replicas only; a boot
 * run FIRST_MS after boot (each redeploy resets the timer), then every TICK_MS. Two replicas may pick the same
 * attempt: markModuleExamCrq writes the mark only while it is still empty, so one wins.
 */
const { logToFile } = require('../shared/utils/logger');

const FIRST_MS = 3 * 60 * 1000;
const TICK_MS = 15 * 60 * 1000;

function scheduleCrqResweep({
  worker: w = null, hasMainQueue = false, setIntervalFn = setInterval, setTimeoutFn = setTimeout,
  sweep = (...a) => require('../shared/services/training/module-exam-crq-resweep.service').resweepUnmarkedModuleExamCrqs(...a),
} = {}) {
  if (!hasMainQueue) {
    logToFile('CRQ re-sweep not scheduled on this replica', { reason: 'no main queue' });
    return null;
  }
  const tick = async () => {
    if (w && w.isShuttingDown) return null;
    try {
      return await sweep();
    } catch (error) {
      logToFile('Error in CRQ re-sweep (non-fatal)', { error: error && error.message }, 'error');
      return null;
    }
  };
  let timer = null;
  const first = setTimeoutFn(() => {
    timer = setIntervalFn(tick, TICK_MS);
    if (timer && typeof timer.unref === 'function') timer.unref();
    return tick();
  }, FIRST_MS);
  if (first && typeof first.unref === 'function') first.unref();
  logToFile('CRQ re-sweep scheduled (every 15 min + boot, main-queue replicas)');
  return { tick, get timer() { return timer; } };
}

module.exports = { scheduleCrqResweep, FIRST_MS, TICK_MS };
