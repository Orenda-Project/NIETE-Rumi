'use strict';
/**
 * bd-jphyet (queue #474) — the pre-visit brief for the coach app's visit page.
 *
 *   GET /coach/brief?teacher=<teacherExtId>&school=<schoolExtId>
 *       → { success, brief } : strength, growth area from her past Digital Coach sessions, 2-3 moves to watch, the band
 *         trend (bands, never a number) and, for a teacher on the Skills Development focus, a first line
 *         "Working on <Skill> since <Date>". Built by the bot (services/visit-brief.client.js).
 *
 * Behind the guards it is given (the coach app v2 chain). WHO is asking is the session's user, never the request: the bot
 * resolves the teacher inside that coach's own patch only, so a teacher who is not hers comes back as the honest no-data
 * opening tips. Failure → 502 and no brief: the page shows no card rather than a guessed one.
 */
const express = require('express');

function createCoachBriefRouter(deps) {
  const { guards = [], brief } = deps;
  const router = express.Router();

  router.get('/coach/brief', ...guards, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const leaderUserId = req.session && req.session.portalUserId;
    if (!leaderUserId) return res.status(401).json({ success: false, error: 'Unauthorized' });
    const teacherExtId = typeof req.query.teacher === 'string' ? req.query.teacher.trim() : '';
    const schoolExtId = typeof req.query.school === 'string' ? req.query.school.trim() : '';
    if (!teacherExtId) return res.status(400).json({ success: false, error: 'teacher is required' });
    try {
      return res.json({ success: true, brief: await brief({ leaderUserId, teacherExtId, schoolExtId }) });
    } catch (err) {
      console.error('[coach-brief] failed:', err.message);
      return res.status(502).json({ success: false, error: 'Could not load the brief' });
    }
  });

  return router;
}

module.exports = { createCoachBriefRouter };
