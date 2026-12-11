'use strict';
/**
 * GET /api/portal/lp/new-tags → { success, fln: { used }, own: { used } }: has the SESSION teacher used each new kind of
 * lesson plan yet? The portal draws a kind loud (green edge + "New") until she has used it, then plain, as an FYI.
 *   fln used  = any niete_lp_opens row of hers with plan_kind 'fln' (written when she opens an FLN plan)
 *   own used  = any niete_lp612_own_plans row of hers that did not fail
 * Switch portal_lp_new_tags (true / "teachers" / a list of users.id) off, or its read failing → 404. A failed read → 500;
 * either way the portal draws today's plain cards. No new table, no new write.
 */
const express = require('express');
const supabase = require('../config/supabase');
const { PORTAL_LP_NEW_TAGS_KEY, isFlagEnabledForUser } = require('../lib/feature-flags');
const { requirePortalAuth } = require('../lib/portal-auth');

const router = express.Router();

async function hasRow(query) {
  const { data, error } = await query.limit(1);
  if (error) throw new Error(error.message);
  return Array.isArray(data) && data.length > 0;
}

router.get('/lp/new-tags', requirePortalAuth, async (req, res) => {
  const userId = req.session.portalUserId;
  let on = false;
  try { on = await isFlagEnabledForUser(supabase, PORTAL_LP_NEW_TAGS_KEY, userId); } catch { on = false; }
  if (!on) return res.status(404).json({ success: false, error: 'not_found' });
  try {
    const [fln, own] = await Promise.all([
      hasRow(supabase.from('niete_lp_opens').select('user_id').eq('user_id', userId).eq('plan_kind', 'fln')),
      hasRow(supabase.from('niete_lp612_own_plans').select('id').eq('user_id', userId).neq('status', 'failed')),
    ]);
    return res.json({ success: true, fln: { used: fln }, own: { used: own } });
  } catch (error) {
    console.error('❌ Portal lp/new-tags failed', { error: error && error.message });
    return res.status(500).json({ success: false, error: 'Could not read' });
  }
});

module.exports = router;
