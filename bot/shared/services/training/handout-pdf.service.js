'use strict';
/**
 * The reads behind handout-pdf.rules: the switch row and the reader's region, once per request.
 *
 * FAILS CLOSED: a failed switch read, an unknown reader or a region that cannot be told is "not allowed" for a video
 * module's handout (a PDF-only module is never affected). Turning a handout on is a deliberate act.
 */
const Rules = require('./handout-pdf.rules');
const { regionForUser } = require('../region.service');
// The portal and the bot share one Supabase; the flag reader is the dashboard's (cached, fails closed).
const { readFlagRow } = require('../../../../dashboard/lib/feature-flags');

/**
 * @returns {Promise<(module) => boolean>} may THIS reader see this module's PDF?
 */
async function handoutAccess(supabase, userId) {
  let mode = 'off';
  try {
    const { data, error } = await readFlagRow(supabase, Rules.HANDOUT_SWITCH_KEY);
    mode = error || !data ? 'off' : Rules.parseMode(data.value);
  } catch (_) {
    mode = 'off';
  }
  let region = 'unknown';
  if (mode === 'gb' && userId) {
    try {
      const { data: user, error } = await supabase
        .from('users').select('id, region, source').eq('id', userId).maybeSingle();
      if (!error && user) region = await regionForUser(supabase, user);
    } catch (_) {
      region = 'unknown';
    }
  }
  return (m) => Rules.handoutVisible({ module: m, mode, region });
}

module.exports = { handoutAccess };
