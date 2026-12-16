'use strict';
// Test fakes for the TDE tick (queue #489). Not a test file. fakeStore = the in-memory store the backfill also uses.
const { memoryStore } = require('../../bot/shared/services/teacher-development/tde-tick-memory-store');
const { cfg } = require('./helpers');

const fakeStore = (opts = {}) => memoryStore({ config: cfg, ...opts });

function fakeRedis() {
  const m = new Map();
  return {
    m,
    isAvailable: () => true,
    async get(k) { return m.has(k) ? m.get(k) : null; },
    async set(k, v) { m.set(k, v); return true; },
    async setNX(k, v) { if (!m.has(k)) m.set(k, v); return true; },
  };
}

module.exports = { fakeStore, fakeRedis };
