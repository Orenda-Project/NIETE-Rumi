'use strict';
// queue #490 — the ledger plan: given the teacher's open row (or none), tonight's decision and her last HITL, what changes? Pure. Red first.
const ledger = require('../../bot/shared/services/teacher-development/visit-ledger');

const decision = (codes, due = '2026-10-27') => ({
  needs_visit: codes.length > 0,
  reasons: codes.map((code) => ({ code, skill_code: null, detail: {} })),
  primary: codes[0] || null,
  due_on: codes.length ? due : null,
});
const plan = (over = {}) => ledger.planLedger({ open: null, decision: decision([]), lastHitl: null, tickDate: '2026-10-20', runId: 'run-1', now: '2026-10-20T03:00:00+05:00', ...over });
const OPEN = { id: 'row-1', status: 'open', created_at: '2026-10-18T00:00:00Z', opened_on: '2026-10-18', due_on: '2026-10-25', primary_reason: 'new_focus', reasons: [{ code: 'new_focus', skill_code: 'E', detail: {}, first_seen_on: '2026-10-18' }] };

describe('planLedger', () => {
  test('nothing open, nothing needed: nothing to do', () => {
    expect(plan()).toEqual({ close: null, write: null });
  });

  test('nothing open, a visit needed: insert one open row (who, why, due)', () => {
    const p = plan({ decision: decision(['escalate_coach', 'no_hitl'], '2026-10-23') });
    expect(p.close).toBeNull();
    expect(p.write).toMatchObject({ op: 'insert', row: { status: 'open', primary_reason: 'escalate_coach', due_on: '2026-10-23', opened_on: '2026-10-20', last_seen_on: '2026-10-20', run_id: 'run-1' } });
    expect(p.write.row.reasons.map((r) => r.code)).toEqual(['escalate_coach', 'no_hitl']);
    expect(p.write.row.reasons[0].first_seen_on).toBe('2026-10-20');
  });

  test('an open row and the same need tonight: update, reasons merged, first_seen kept, the earliest due date kept', () => {
    const p = plan({ open: OPEN, decision: decision(['escalate_coach', 'new_focus'], '2026-10-23') });
    expect(p.write.op).toBe('update');
    expect(p.write.id).toBe('row-1');
    expect(p.write.row.reasons.map((r) => r.code)).toEqual(['escalate_coach', 'new_focus']);
    expect(p.write.row.reasons.find((r) => r.code === 'new_focus').first_seen_on).toBe('2026-10-18');
    expect(p.write.row.reasons.find((r) => r.code === 'escalate_coach').first_seen_on).toBe('2026-10-20');
    expect(p.write.row.due_on).toBe('2026-10-23');
    expect(p.write.row.primary_reason).toBe('escalate_coach');
  });

  test('a later due date never pushes the earlier one out', () => {
    const p = plan({ open: OPEN, decision: decision(['new_focus'], '2026-11-30') });
    expect(p.write.row.due_on).toBe('2026-10-25');
  });

  test('an open row stays open when tonight has no new reason (it closes on a visit, not on silence)', () => {
    expect(plan({ open: OPEN })).toEqual({ close: null, write: null });
  });

  test('a HITL observation after the row was opened closes it: done, with the session', () => {
    const p = plan({ open: OPEN, lastHitl: { at: '2026-10-19T08:00:00Z', session_id: 'sess-9' } });
    expect(p.close).toMatchObject({ id: 'row-1', status: 'done', closed_by_session_id: 'sess-9', closed_at: '2026-10-19T08:00:00.000Z' });
    expect(p.write).toBeNull();
  });

  test('a HITL observation from BEFORE the row was opened does not close it', () => {
    const p = plan({ open: OPEN, lastHitl: { at: '2026-10-10T08:00:00Z', session_id: 'sess-1' } });
    expect(p.close).toBeNull();
  });

  test('closed tonight and a fresh need tonight: close the old row and open a new one', () => {
    const p = plan({ open: OPEN, lastHitl: { at: '2026-10-19T08:00:00Z', session_id: 'sess-9' }, decision: decision(['inactive'], '2026-10-27') });
    expect(p.close.id).toBe('row-1');
    expect(p.write).toMatchObject({ op: 'insert', row: { primary_reason: 'inactive', opened_on: '2026-10-20' } });
  });
});
