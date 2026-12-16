'use strict';
/**
 * Queue #490 (TDE v2 part 2) — the WhatsApp /observe picker follows the TDE visit list for a leader the tde_visits switch shows.
 *
 * leader-source.listTeachers orders a leader's teachers with prioritise.js (support need + her own last visit). For a leader that app_settings
 * tde_visits names, the order becomes the TDE visit list instead (teacher-development/visit-order.js, the same function the coach and principal
 * apps use): the visits TDE recommended first (soonest due), then teachers never observed, then the oldest last HITL observation by anybody.
 *
 * DARK BY DEFAULT: for every other leader this returns the very array it was given after ONE settings read; any failure does too. prioritise.js
 * is not changed. Nothing here writes or sends.
 */
const { parseVisits } = require('../../teacher-development/visit-switch');
const { orderForLeader } = require('../../teacher-development/visit-order');

async function one(q) {
  const { data, error } = await q;
  if (error) throw new Error(error.message || 'read failed');
  return data;
}

/**
 * @param {{client?: object, leaderUserId: string, rows: Array<{teacher_ext_id: string, teacher_name?: string, user_id?: string|null}>}} input rows already ordered by prioritise.js
 * @returns {Promise<Array>} `rows` itself when the switch is off for her or anything fails; else the same rows in the TDE order, recommended ones tagged
 *   tdeRecommended / tdeReason / tdeDueOn.
 */
async function reorderForLeader({ client = require('../../../config/supabase'), leaderUserId, rows }) {
  try {
    const sw = await one(client.from('app_settings').select('value').eq('key', 'tde_visits').maybeSingle());
    const visits = parseVisits(sw ? sw.value : null);
    if (!visits.showsTo(leaderUserId)) return rows;

    const lv = await one(client.from('app_settings').select('value').eq('key', 'tde_live').maybeSingle());
    const live = lv && lv.value;
    if (!live || typeof live !== 'object' || live.on !== true) return rows;
    const version = (typeof live.config_version === 'string' && live.config_version.trim()) || 'live-1';

    const ids = [...new Set(rows.map((r) => r.user_id).filter(Boolean))];
    const ruleRows = (await one(client.from('tde_engine_rules').select('rule_key, rule_value').eq('config_version', version).in('rule_key', ['visit.leader_order']))) || [];
    const mode = (ruleRows.find((r) => r.rule_key === 'visit.leader_order') || {}).rule_value === 'own' ? 'own' : 'any_hitl';
    if (!ids.length) return rows;

    const [recRows, hitlRows] = await Promise.all([
      one(client.from('tde_visit_recommendations').select('teacher_id, primary_reason, due_on, created_at').eq('config_version', version).eq('status', 'open').in('teacher_id', ids)),
      one(client.from('coaching_sessions').select('user_id, created_at, observer_user_id').in('user_id', ids).eq('observation_type', 'leader_observation').not('status', 'in', '(failed,cancelled)')),
    ]);
    const newest = new Map();
    const newestOwn = new Map();
    for (const r of hitlRows || []) {
      const t = Date.parse(r.created_at);
      if (!newest.has(r.user_id) || t > newest.get(r.user_id)) newest.set(r.user_id, t);
      if (r.observer_user_id === leaderUserId && (!newestOwn.has(r.user_id) || t > newestOwn.get(r.user_id))) newestOwn.set(r.user_id, t);
    }
    const iso = (ms) => (ms === undefined ? null : new Date(ms).toISOString());

    const recByUser = new Map();
    for (const r of recRows || []) {
      const answered = newest.has(r.teacher_id) && newest.get(r.teacher_id) >= Date.parse(r.created_at); // a HITL after the row opened: already visited
      if (!answered) recByUser.set(r.teacher_id, r);
    }
    const recs = new Map();
    for (const r of rows) {
      const rec = r.user_id && recByUser.get(r.user_id);
      if (rec) recs.set(r.teacher_ext_id, { dueOn: String(rec.due_on).slice(0, 10), primary: rec.primary_reason });
    }
    const ordered = orderForLeader({
      teachers: rows.map((r) => ({ key: r.teacher_ext_id, name: r.teacher_name, lastHitlAt: iso(newest.get(r.user_id)), lastOwnVisitAt: iso(newestOwn.get(r.user_id)) })),
      recs,
      mode,
    });
    const byKey = new Map(rows.map((r) => [r.teacher_ext_id, r]));
    return ordered.map((o) => {
      const r = byKey.get(o.key);
      return o.recommended ? { ...r, tdeRecommended: true, tdeReason: o.primary, tdeDueOn: o.dueOn } : r;
    });
  } catch (_) {
    return rows; // never let the list order break the picker
  }
}

module.exports = { reorderForLeader };
