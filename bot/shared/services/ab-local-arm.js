'use strict';
/**
 * A unit's arm from the bot's LOCAL copy of the draw (this database's ab_assignment), for any A/B test (bd-b32z56.3).
 * The global A/B store (ab_card_locks, ab_assignments in the main Rumi bot Supabase) is never read from here: the
 * port job copies rows there. When the local copy cannot answer (the read errors, the client throws, or the unit has
 * no row) the answer is the test's default_arm from ab/registry.json (the card's arm that stays if nothing wins).
 * Never throws, never draws, never random: the same failure always gives the same arm.
 *
 * Returns {arm, source:'local'} or {arm, source:'default', why:'no_row'|'read_failed'}. A caller that draws new units
 * (the practice door) draws only on no_row; on read_failed it serves the default and writes nothing.
 */
const path = require('path');
const supabase = require('../config/supabase');
const AB = require('./ab-assign.service');
const { logWarn } = require('../utils/logger');

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');

/** The test's default_arm from the registry entry; else `fallback` (the caller's control arm), else null. */
function defaultArmOf(testId, { registry = AB.readRegistry(REPO_ROOT), fallback = null } = {}) {
  if (!registry || !registry.ok || !Array.isArray(registry.entries)) return fallback;
  const e = registry.entries.find((x) => x && x.test_id === testId);
  return e && typeof e.default_arm === 'string' && e.default_arm ? e.default_arm : fallback;
}

async function localArm({ testId, unitId, registry, fallback = null, log = logWarn }) {
  const dflt = (why) => ({ arm: defaultArmOf(testId, { registry, fallback }), source: 'default', why });
  try {
    const { data, error } = await supabase.from('ab_assignment').select('arm')
      .eq('test_id', testId).eq('unit_id', unitId).maybeSingle();
    if (error) { log('ab.local_copy.read_failed', { testId, code: error.code || null }); return dflt('read_failed'); }
    return data && typeof data.arm === 'string' ? { arm: data.arm, source: 'local' } : dflt('no_row');
  } catch (e) {
    log('ab.local_copy.unreachable', { testId, error: String(e.message || e).slice(0, 200) });
    return dflt('read_failed');
  }
}

module.exports = { defaultArmOf, localArm };
