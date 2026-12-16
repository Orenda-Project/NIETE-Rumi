'use strict';
/**
 * Queue #444 (bd-edo026) — the portal's report page for a teacher on the Skills Development FOCUS.
 *
 * The WhatsApp report for such a teacher is about one skill (bot/…/report-v2/focus-report). The app page behind
 * GET /api/portal/coaching-session/:id used to draw everything the recording scored: all eleven indicators, an overall
 * percentage, strengths and growth areas that name other skills. For a teacher on the switch the page now says the
 * same one thing the image says. Everyone else's response is byte-for-byte what it was: forSession() returns null for
 * anyone not named in the `sd_focus` row, and the route only branches on a non-null focus.
 *
 * Pure shaping + one cached, fail-closed read of the same app_settings row the bot reads (focus-parse is the one reader).
 */

const { readFlagRow } = require('../lib/feature-flags');
const { KEY, parseFocusMap, norm, isCoachVisit, isDcRecording } = require('../../bot/shared/services/teacher-development/focus-parse');

/** A teacher's own FICO17 v6 recording of the 11, or a coach visit (HITL) scored on FICO17 v6; never V3/v5 or FDE visits. */
function eligible(analysis) {
  return isDcRecording(analysis) || isCoachVisit(analysis);
}

/** The focus ({indicator, reportVersion, debriefVersion}) for this teacher and this session, or null. Fails closed. */
async function forSession(supabase, userId, session) {
  try {
    if (!userId || !session || !eligible(session.analysis_data)) return null;
    // Queue #472: a report the bot wrote as the FULL focused report (TDE lock) is shown as that, not as the one-skill card.
    if (session.analysis_data && session.analysis_data.tde_report) return null;
    const { data, error } = await readFlagRow(supabase, KEY);
    if (error || !data) return null;
    return parseFocusMap(data.value).get(norm(String(userId))) || null;
  } catch (_) {
    return null;
  }
}

/**
 * The page's data for one focus indicator: the same shapes the page already reads, holding one skill.
 *   breakdown  one group with one indicator (scored out of 4), or the indicator marked not applicable if the lesson
 *              never covered it (a question never asked, not a zero)
 *   overall    {points, max, percentage}: that one skill's level out of 4, never the eleven-skill total
 *   focus      {indicator, name, status, level, levelName} so the page can say "your focus skill"
 */
function focusView(analysis, focus, language) {
  const { buildFocusView } = require('../../bot/shared/services/coaching/report-v2/focus-report/view');
  const lang = language === 'ur' ? 'ur' : 'en';
  const view = buildFocusView(analysis, focus.indicator, lang);
  const levelled = view.status === 'levelled';
  const quote = view.evidence[0];
  const pct = levelled ? Math.round((view.level / 4) * 100) : null;
  const group = {
    key: '',
    domainKey: 'sd_focus',
    name: view.name,
    score: levelled ? view.level : 0,
    max: levelled ? 4 : 0,
    pct: pct === null ? 0 : pct,
    indicators: [{
      id: view.code,
      name: view.name,
      score: levelled ? view.level : null,
      evidence: view.evidence.length ? view.evidence.map((e) => (e.time ? `[${e.time}] ${e.quote}` : e.quote)).join('\n') : null,
      evidence_summary: view.because || (quote ? quote.quote : null),
      applicable: levelled,
    }],
  };
  return {
    view,
    breakdown: {
      framework: 'fico17_v6',
      scaleMax: 4,
      language: lang,
      overall: pct,
      marks: levelled ? view.level : null,
      max: levelled ? 4 : null,
      groups: [group],
    },
    overall: { points: levelled ? view.level : 0, max: levelled ? 4 : 0, percentage: pct === null ? 0 : pct },
    focus: { indicator: view.code, name: view.name, status: view.status, level: view.level, levelName: view.levelName },
  };
}

module.exports = { forSession, focusView, eligible };
