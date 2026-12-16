'use strict';
/**
 * Queue #490 (TDE v2 part 2) — the coach app's and the principal app's read side of the TDE visit ledger.
 *
 * The nightly tick (bot/shared/services/teacher-development/tde-tick.service.js) writes one open row per teacher in tde_visit_recommendations:
 * who, why, due. This service shows those rows to the right leader, as a kind of Needs you item, and says in which order her teachers are listed.
 *
 *   DARK BY DEFAULT. app_settings.tde_visits decides, per leader (users.id), whether she sees anything. Off, absent, or not listing her:
 *   { on: false } after ONE read, nothing else is queried, and the app keeps every list, order and count it had. Any failure reads as off too.
 *
 *   ROUTING. A coach's teachers are her schools' (leader_schools), a principal's are her own school's (users.school_id): getPatchTeachers, the
 *   same patch every other coach-app screen uses. A school with both a coach and a principal puts the row in both lists (rule visit.routing 'both',
 *   the default; 'coach' or 'principal' narrows it to that role). Nobody is ever offered a row for herself.
 *
 *   ORDER. Recommended visits first (soonest due), then, for a leader scheduling her own, the oldest last HITL observation first with the never
 *   observed on top (visit-order.js; rule visit.leader_order, default any HITL: a principal sees a coach's visit). The coach app's New visit list,
 *   the principal's Pick the teacher list and the WhatsApp /observe picker use this one order.
 *
 *   A row whose teacher already had a HITL observation after the row was opened is not offered, even before the tick closes it.
 *
 * `query` is injected ((sql, params) => Promise<{rows}>) like every coach-v2 service.
 */
const { getPatchTeachers } = require('./leader-patch.service');
const { parseVisits } = require('../../bot/shared/services/teacher-development/visit-switch');
const { orderForLeader, rowsShownTo } = require('../../bot/shared/services/teacher-development/visit-order');
const { karachiToday } = require('../lib/visit-time');

const SQL = {
  SWITCH: `SELECT value FROM app_settings WHERE key = 'tde_visits' LIMIT 1`,
  LIVE: `SELECT value FROM app_settings WHERE key = 'tde_live' LIMIT 1`,
  RULES: `SELECT rule_key, rule_value FROM tde_engine_rules WHERE config_version = $1 AND rule_key IN ('visit.routing', 'visit.leader_order')`,
  OPEN: `
    SELECT r.id, r.teacher_id, r.primary_reason, r.reasons, r.due_on::text AS due_on, r.opened_on::text AS opened_on
    FROM tde_visit_recommendations r
    WHERE r.config_version = $1 AND r.status = 'open' AND r.teacher_id = ANY($2::uuid[])
      AND NOT EXISTS (
        SELECT 1 FROM coaching_sessions c
        WHERE c.user_id = r.teacher_id AND c.observation_type = 'leader_observation'
          AND c.status NOT IN ('failed', 'cancelled') AND c.created_at >= r.created_at)
  `,
  // Newest HITL observation of each teacher, by ANY coach or principal; failed and cancelled never count (coach-v2's TEACHER_FACTS rule).
  LAST_HITL: `
    SELECT user_id, max(created_at) AS last_at FROM coaching_sessions
    WHERE user_id = ANY($1::uuid[]) AND observation_type = 'leader_observation' AND status NOT IN ('failed', 'cancelled')
    GROUP BY user_id
  `,
  // ... and by this leader alone (rule visit.leader_order 'own').
  LAST_OWN: `
    SELECT user_id, max(created_at) AS last_at FROM coaching_sessions
    WHERE user_id = ANY($1::uuid[]) AND observer_user_id = $2::uuid AND observation_type = 'leader_observation' AND status NOT IN ('failed', 'cancelled')
    GROUP BY user_id
  `,
};

const OFF = Object.freeze({ on: false });
const stamp = (v) => (v ? new Date(v).toISOString() : null);

async function ruleRows(query, version) {
  const { rows } = await query(SQL.RULES, [version]);
  const out = {};
  for (const r of rows || []) out[r.rule_key] = typeof r.rule_value === 'string' && /^".*"$/.test(r.rule_value) ? JSON.parse(r.rule_value) : r.rule_value;
  return out;
}

/**
 * @param {(sql: string, params?: any[]) => Promise<{rows: object[]}>} query
 * @param {string} leaderUserId
 * @param {{role?: string, today?: string}} [opts]
 * @returns {Promise<{on: false} | {on: true, rows: object[], order: string[], mode: string}>}
 */
async function getVisitRecs(query, leaderUserId, opts = {}) {
  try {
    const { rows: sw } = await query(SQL.SWITCH, []);
    const visits = parseVisits(sw && sw[0] ? sw[0].value : null);
    if (!visits.showsTo(leaderUserId)) return OFF;

    const { rows: live } = await query(SQL.LIVE, []);
    const lv = live && live[0] ? live[0].value : null;
    const liveOn = !!lv && typeof lv === 'object' && lv.on === true;
    if (!liveOn) return OFF;
    const version = (typeof lv.config_version === 'string' && lv.config_version.trim()) || 'live-1';

    const today = opts.today || karachiToday();
    const role = opts.role === 'principal' ? 'principal' : 'coach';
    const [rules, patch] = await Promise.all([ruleRows(query, version), getPatchTeachers(query, leaderUserId, { role })]);
    const mode = rules['visit.leader_order'] === 'own' ? 'own' : 'any_hitl';

    const mine = patch.filter((t) => t.rumiUserId && t.teacherExtId && String(t.rumiUserId) !== String(leaderUserId));
    const ids = [...new Set(mine.map((t) => t.rumiUserId))];
    const byUser = new Map(mine.map((t) => [t.rumiUserId, t]));

    const showRows = rowsShownTo(role, rules['visit.routing']);
    const [openRes, hitlRes, ownRes] = await Promise.all([
      showRows && ids.length ? query(SQL.OPEN, [version, ids]) : { rows: [] },
      ids.length ? query(SQL.LAST_HITL, [ids]) : { rows: [] },
      mode === 'own' && ids.length ? query(SQL.LAST_OWN, [ids, leaderUserId]) : { rows: [] },
    ]);

    const rows = (openRes.rows || []).filter((r) => byUser.has(r.teacher_id)).map((r) => {
      const t = byUser.get(r.teacher_id);
      return {
        id: r.id,
        teacherExtId: t.teacherExtId,
        name: t.name,
        schoolName: t.schoolName,
        schoolExtId: t.emis ? `niete:${t.emis}` : null,
        reason: r.primary_reason,
        reasons: (Array.isArray(r.reasons) ? r.reasons : []).map((x) => x && x.code).filter(Boolean),
        dueOn: r.due_on,
        openedOn: r.opened_on,
        overdue: r.due_on < today,
      };
    });

    const lastHitl = new Map((hitlRes.rows || []).map((r) => [r.user_id, stamp(r.last_at)]));
    const lastOwn = new Map((ownRes.rows || []).map((r) => [r.user_id, stamp(r.last_at)]));
    const recs = new Map(rows.map((r) => [r.teacherExtId, { dueOn: r.dueOn, primary: r.reason }]));
    const ordered = orderForLeader({
      teachers: mine.map((t) => ({ key: t.teacherExtId, name: t.name, lastHitlAt: lastHitl.get(t.rumiUserId) || null, lastOwnVisitAt: lastOwn.get(t.rumiUserId) || null })),
      recs,
      mode,
    });
    const rank = new Map(ordered.map((o, i) => [o.key, i]));
    rows.sort((a, b) => rank.get(a.teacherExtId) - rank.get(b.teacherExtId));
    return { on: true, rows, order: ordered.map((o) => o.key), mode };
  } catch (err) {
    try { require('../../bot/shared/utils/logger').logToFile('⚠️ tde visit recs: read failed — the app keeps its old lists', { error: err && err.message }, 'warn'); } catch (_) { /* a log must never break the read */ }
    return OFF;
  }
}

module.exports = { getVisitRecs, SQL };
