'use strict';
/**
 * visit-order.js — the leader list (coach and principal alike), queue #490. Pure.
 *
 *   1. The visits the TDE recommended, each with its reason and due date (the ledger rows): the soonest due first, then the more urgent reason.
 *   2. Everyone else, for a leader scheduling her own: the oldest last HITL observation first, teachers never observed on top. By default the
 *      date is the newest HITL observation by ANYBODY ('any_hitl', so a principal sees a coach's visit); rule visit.leader_order = 'own' uses
 *      this leader's own last visit instead.
 * The same function orders the coach app's New visit list, the principal's Pick the teacher list and the WhatsApp /observe picker, so the three
 * cannot disagree. Ties go to the name, then the key, so the order is stable.
 */
const REASON_RANK = Object.freeze({ escalate_coach: 0, severe_slip: 1, inactive: 2, new_focus: 3, no_hitl: 4, low_confidence: 5 });
const ts = (iso) => (iso ? Date.parse(iso) : null);
const byText = (a, b) => String(a.name || '').localeCompare(String(b.name || '')) || String(a.key).localeCompare(String(b.key));

/**
 * @param {{teachers: {key: string, name?: string, lastHitlAt?: string|null, lastOwnVisitAt?: string|null}[], recs: Map<string, {dueOn: string, primary: string}>, mode?: string}} input
 * @returns {Array<{key, name, recommended: boolean, primary: string|null, dueOn: string|null}>} every teacher once, in list order
 */
function orderForLeader({ teachers, recs, mode }) {
  const own = mode === 'own';
  const rows = (teachers || []).map((t) => {
    const r = recs && recs.get(t.key);
    return { ...t, recommended: !!r, primary: r ? r.primary : null, dueOn: r ? r.dueOn : null };
  });
  const when = (t) => ts(own ? t.lastOwnVisitAt : t.lastHitlAt);
  rows.sort((a, b) => {
    if (a.recommended !== b.recommended) return a.recommended ? -1 : 1;
    if (a.recommended) {
      if (a.dueOn !== b.dueOn) return a.dueOn < b.dueOn ? -1 : 1;
      const rank = (REASON_RANK[a.primary] ?? 9) - (REASON_RANK[b.primary] ?? 9);
      return rank || byText(a, b);
    }
    const wa = when(a);
    const wb = when(b);
    if (wa === null && wb === null) return byText(a, b);
    if (wa === null) return -1;
    if (wb === null) return 1;
    return wa - wb || byText(a, b);
  });
  return rows;
}

/** Does a leader of this role see the ledger rows under visit.routing ('both' | 'coach' | 'principal')? Unknown = both. */
function rowsShownTo(role, routing) {
  if (routing === 'coach') return role === 'coach';
  if (routing === 'principal') return role === 'principal';
  return true;
}

module.exports = { orderForLeader, rowsShownTo, REASON_RANK };
