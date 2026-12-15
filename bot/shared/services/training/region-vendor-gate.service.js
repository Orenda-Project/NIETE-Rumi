'use strict';
/**
 * The reads behind region-vendor-gate.rules for a surface that is not a scope list: which providers does this
 * user's REGION not see? (The certificates list uses it; gateTeacherScopes does the same inline for scope rows.)
 *
 * FAILS OPEN: a read that errors returns an empty set, i.e. nothing is hidden, the list she had before this rule.
 */
const Rules = require('./region-vendor-gate.rules');
const { regionForUser } = require('../region.service');

/** @returns {Promise<Set<string>>} upper-case training_vendors.key values hidden for this user's region */
async function hiddenVendorKeysForUser(supabase, userId) {
  if (!userId) return new Set();
  try {
    const { data: user, error } = await supabase
      .from('users').select('id, region, source').eq('id', userId).maybeSingle();
    if (error || !user) return new Set();
    return Rules.hiddenVendorKeys(await regionForUser(supabase, user));
  } catch (_) {
    return new Set();
  }
}

module.exports = { hiddenVendorKeysForUser };
