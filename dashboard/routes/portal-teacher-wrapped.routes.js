'use strict';
/**
 * The teacher's Wrapped — her own year in Rumi, in counts (queue #499). Mounted at /api/portal by dashboard/index.js
 * beside the other teacher modules.
 *
 *   GET /api/portal/me/wrapped → { success, year, firstName, empty, busiestMonth, cards:[{ kind, n, ... }], peer, share,
 *                                  shareUrl }
 *
 * `shareUrl` is the public /w/<token> link for her card, and only while the separate public-page switch is on
 * (portal_wrapped_public, routes/wrapped-public.routes.js); otherwise null and the page shares plain text with no link
 * to a page. The numbers are read live for the signed-in teacher only (services/teacher-wrapped.service.js).
 *
 * Guards: no session 401 → portal_teacher_wrapped off for her 404 (nothing is read). The user is ALWAYS the session's:
 * no id is taken from the query, the params or the body, so a teacher can never read another's Wrapped.
 */
const express = require('express');
const supabase = require('../config/supabase');
const { requirePortalAuth } = require('../lib/portal-auth');
const { isTeacherWrappedOn } = require('../lib/lp-app-switches');
const { buildWrapped } = require('../services/teacher-wrapped.service');
const { wrappedShareUrl } = require('../services/wrapped-share-token');

const router = express.Router();

async function publicPageOn() {
  try {
    const { isFlagEnabled } = require('../lib/feature-flags');
    return (await isFlagEnabled(supabase, require('./wrapped-public.routes').PUBLIC_KEY)) === true;
  } catch (_) {
    return false;
  }
}

router.get('/me/wrapped', requirePortalAuth, async (req, res) => {
  const userId = req.session.portalUserId;
  let on = false;
  try { on = await isTeacherWrappedOn(supabase, userId); } catch (_) { on = false; }
  if (!on) return res.status(404).json({ success: false, error: 'Not found' });
  try {
    const w = await buildWrapped(supabase, userId);
    const shareUrl = w.share && (await publicPageOn()) ? wrappedShareUrl(w.share, w.year) : null;
    res.set('Cache-Control', 'private, no-store');
    return res.json({ success: true, ...w, shareUrl });
  } catch (_) {
    return res.status(500).json({ success: false, error: 'Could not load' });
  }
});

module.exports = router;
