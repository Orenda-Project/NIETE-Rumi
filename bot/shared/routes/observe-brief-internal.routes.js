'use strict';
/**
 * bd-jphyet (queue #474) — /api/internal/observe/* , called only by the portal (x-api-key).
 *
 *   POST /brief {leaderUserId, teacherExtId, schoolExtId?}
 *        The pre-visit brief for the coach app's visit page: the SAME builder as the WhatsApp Flow's BRIEF screen
 *        (LeaderSource.buildBrief → buildBriefViewModel), as JSON. Served from the bot because the portal cannot load
 *        the bot's supabase config (training-bands.service.js). WHO is asking is the portal's session user, passed as
 *        leaderUserId; buildBrief resolves the teacher only inside that leader's own patch, so another leader's teacher
 *        comes back as the honest no-data opening tips, never her data.
 *
 *        For a teacher on the Skills Development focus the brief carries `focus_text` ("Working on <Skill> since <Date>",
 *        first line). Everyone else: '' and the brief is exactly the Flow's. Never a number: bands only.
 */
const express = require('express');
const { requireInternalKey } = require('../middleware/require-internal-key');
const supabase = require('../config/supabase');
const { logToFile } = require('../utils/logger');
const LeaderSource = require('../services/observe/assignment/leader-source');
const { buildBriefViewModel } = require('../services/observe/observe-brief-card');
const { readBriefFocus } = require('../services/observe/observe-brief-focus');

const router = express.Router();
router.use(requireInternalKey);
router.use(express.json({ limit: '4kb' }));

const UUID_RX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const str = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '');

router.post('/brief', async (req, res) => {
  const body = req.body || {};
  const leaderUserId = str(body.leaderUserId);
  const teacherExtId = str(body.teacherExtId);
  const schoolExtId = str(body.schoolExtId);
  if (!UUID_RX.test(leaderUserId) || !teacherExtId) return res.status(400).json({ success: false, error: 'leaderUserId and teacherExtId are required' });
  res.set('Cache-Control', 'private, no-store');
  try {
    const brief = await LeaderSource.buildBrief(leaderUserId, teacherExtId, schoolExtId || null);
    const focus = await readBriefFocus(supabase, brief.teacher && brief.teacher.user_id);
    const vm = buildBriefViewModel({
      teacher: brief.teacher, trend: brief.trend, strength: brief.strengthLabel, growth: brief.growthLabel,
      moves: brief.moves, noData: brief.noData, loop: brief.loop || null, focus,
    });
    return res.json({
      success: true,
      brief: {
        lang: vm.lang,
        rtl: vm.rtl,
        teacher_name: vm.teacher_name,
        subtitle: vm.subtitle,
        focus_text: vm.focus_text,
        strength_text: vm.strength_text,
        growth_text: vm.growth_text,
        moves_intro: vm.moves_intro,
        moves: (brief.moves || []).map((m) => String(m.text)),
        trend_text: vm.trend_text,
        debrief_reminder: vm.debrief_reminder,
        guidance_text: vm.guidance_text,
        firstVisit: vm.firstVisit,
        noData: vm.noData,
        // The #472 hook: which focus this teacher is on (the moves are NOT pinned to it yet).
        focus: focus ? { indicator: focus.indicator, source: focus.source } : null,
      },
    });
  } catch (err) {
    logToFile('observe-brief-internal: brief failed', { error: err.message }, 'error');
    return res.status(500).json({ success: false, error: 'brief failed' });
  }
});

module.exports = router;
