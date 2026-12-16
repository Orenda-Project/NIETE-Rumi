'use strict';
/**
 * visit-ledger.js — what the nightly tick does to one teacher's visit ledger row (queue #490). Pure: the stores (Supabase, memory) apply the plan.
 *
 * The ledger (tde_visit_recommendations) holds ONE open row per teacher and config version: who, why (every current reason, the most urgent
 * first), due date, status. The rules:
 *   - a HITL observation of that teacher (by any coach or principal) created AFTER the row was opened closes it: status done, with the session;
 *   - a night that needs a visit and has no open row opens one;
 *   - a night that needs a visit and has an open row adds any new reasons to it (first_seen_on kept) and keeps the EARLIEST due date;
 *   - a quiet night changes nothing: a row closes on a visit, never on silence.
 * Running the same night twice gives the same plan (idempotent): merged reasons are keyed by code, dates by tick date.
 */
const min = (a, b) => (a && b ? (a < b ? a : b) : a || b);

function closePlan(open, lastHitl) {
  if (!open || !lastHitl || !lastHitl.at) return null;
  if (Date.parse(lastHitl.at) < Date.parse(open.created_at)) return null;
  return { id: open.id, status: 'done', closed_at: new Date(lastHitl.at).toISOString(), closed_by_session_id: lastHitl.session_id || null };
}

/**
 * @param {{open: object|null, decision: object, lastHitl: {at: string, session_id: string|null}|null, tickDate: string, runId: string, now: string}} input
 * @returns {{close: {id, status, closed_at, closed_by_session_id}|null, write: null | {op: 'insert', row: object} | {op: 'update', id: string, row: object}}}
 */
function planLedger({ open, decision, lastHitl, tickDate, runId, now }) {
  const close = closePlan(open, lastHitl);
  const stillOpen = close ? null : open;
  if (!decision || !decision.needs_visit) return { close, write: null };

  const seen = new Map((stillOpen && stillOpen.reasons ? stillOpen.reasons : []).map((r) => [r.code, r]));
  const reasons = decision.reasons.map((r) => ({ code: r.code, skill_code: r.skill_code || null, detail: r.detail || {}, first_seen_on: seen.has(r.code) ? seen.get(r.code).first_seen_on : tickDate }));
  // reasons already on the row that tonight no longer repeats stay (an event fires once; the visit it asked for is still due)
  const keep = [...seen.values()].filter((r) => !reasons.some((x) => x.code === r.code));
  const all = [...reasons, ...keep].sort((a, b) => rank(decision, a.code) - rank(decision, b.code));
  const row = {
    status: 'open',
    primary_reason: all[0].code,
    reasons: all,
    due_on: min(stillOpen && stillOpen.due_on, decision.due_on),
    last_seen_on: tickDate,
    run_id: runId,
  };
  if (stillOpen) return { close, write: { op: 'update', id: stillOpen.id, row } };
  return { close, write: { op: 'insert', row: { ...row, opened_on: tickDate, created_at: new Date(now || `${tickDate}T00:00:00Z`).toISOString() } } };
}

const ORDER = ['escalate_coach', 'severe_slip', 'inactive', 'new_focus', 'no_hitl', 'low_confidence'];
function rank(decision, code) {
  const i = decision.reasons.findIndex((r) => r.code === code);
  return i >= 0 ? i : 100 + (ORDER.indexOf(code) >= 0 ? ORDER.indexOf(code) : ORDER.length);
}

module.exports = { planLedger };
