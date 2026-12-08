/**
 * bd-o15qnr.55 (queue #363) — a Feedback Form leaves Needs you 7 days after the visit.
 *
 * The operator, 2 Dec: "the Needs you section is getting bigger and biigger"; 3 Dec: Forms stay "1 week", then History only.
 * Production had 145 Forms by 61 observers, 121 older than 4 days (his own: 5, aged 8–51 days), because staleRules had no
 * rule for step `draft`. Behind the same switch as #214/#245/#246 (portal_coach_flow_v2, `v7`): a `draft` Form leaves
 * Needs you, the pending banner and the Home count when today > visit day + 7 calendar days. History keeps it, and it
 * still opens (the page is not touched). It is logged as withheld `form_past_due`.
 */
const SVC = require('../../dashboard/services/coach-v2.service');
const { PATCH_TEACHERS_SQL, PRINCIPAL_PATCH_SQL } = require('../../dashboard/services/leader-patch.service');

const ME = 'leader-me';
const patchRow = (rumiUserId, ext) => ({
  teacher_ext_id: ext, name: 'T', phone: ext, school_ext_id: 'niete:110', role: 'teacher',
  rumi_user_id: rumiUserId, coaching_sessions: 1, observations: 1, training_modules: 0, school_name: 'GB Test High',
});
const PATCH = [patchRow('u-a', '923990108106')];
const form = (id, at, status = 'awaiting_observer_review') => ({
  id, user_id: 'u-a', created_at: at, status, debrief_status: 'pending', audio_url: null, analysis_data: null,
  teacher_name: 'T', teacher_phone: null, sched_teacher_name: null, sched_school_name: null, sched_school_ext_id: null, sched_teacher_ext_id: null,
});
function fake(rows) {
  const q = async (sql) => {
    if (sql === SVC.SQL.COACH_SESSIONS) return { rows };
    if (sql === PATCH_TEACHERS_SQL || sql === PRINCIPAL_PATCH_SQL) return { rows: PATCH };
    return { rows: [] };
  };
  return q;
}
const ids = (list) => list.map((r) => r.id);

// visit Mon 16 Nov (Pakistan day); +7 calendar days = Mon 23 Nov
const VISIT = '2026-11-16T05:00:00Z';

describe('switch ON: a Form leaves Needs you 7 calendar days after the visit', () => {
  test('on day 7 it still waits; on day 8 it is gone from Needs you and kept in History', async () => {
    const rows = [form('f', VISIT)];
    const d7 = await SVC.getCoachReports(fake(rows), ME, { v7: true, today: '2026-11-23' });
    expect(ids(d7.waiting)).toEqual(['f']);
    const d8 = await SVC.getCoachReports(fake(rows), ME, { v7: true, today: '2026-11-24' });
    expect(ids(d8.waiting)).toEqual([]);
    expect(ids(d8.all.items)).toEqual(['f']);
    expect(d8.all.items[0]).toMatchObject({ step: 'draft' });
  });
  test('calendar days, not school days: a Sunday in the week still counts', async () => {
    const rows = [form('f', '2026-11-19T05:00:00Z')]; // Thu 19 → due Thu 26
    expect(ids((await SVC.getCoachReports(fake(rows), ME, { v7: true, today: '2026-11-26' })).waiting)).toEqual(['f']);
    expect(ids((await SVC.getCoachReports(fake(rows), ME, { v7: true, today: '2026-11-27' })).waiting)).toEqual([]);
  });
  test('the visit day is the Pakistan day: 20:00Z on Sun 15 Nov is Mon 16 there', async () => {
    const rows = [form('f', '2026-11-15T20:00:00Z')];
    expect(ids((await SVC.getCoachReports(fake(rows), ME, { v7: true, today: '2026-11-23' })).waiting)).toEqual(['f']);
    expect(ids((await SVC.getCoachReports(fake(rows), ME, { v7: true, today: '2026-11-24' })).waiting)).toEqual([]);
  });
  test('an FDE visit form (obs612_form) and observe2_checked are Forms too', async () => {
    const rows = [form('a', VISIT, 'obs612_form'), form('b', VISIT, 'observe2_checked')];
    expect(ids((await SVC.getCoachReports(fake(rows), ME, { v7: true, today: '2026-12-04' })).waiting)).toEqual([]);
  });
  test('named for the route to log: form_past_due', async () => {
    const out = await SVC.getCoachReports(fake([form('f', VISIT)]), ME, { v7: true, today: '2026-12-04' });
    expect(out.withheld).toEqual([{ id: 'f', reason: 'form_past_due' }]);
  });
  test('the pending banner and the Home count agree with Needs you', async () => {
    const rows = [form('old', VISIT), form('fresh', '2026-12-02T05:00:00Z')];
    const pending = await SVC.getCoachPending(fake(rows), ME, { v7: true, today: '2026-12-04' });
    expect(pending.ids).toEqual(['fresh']);
    const home = await SVC.getCoachHome(fake(rows), ME, { v7: true, today: '2026-12-04' });
    expect(home.counts.waiting).toBe(1);
  });
  test('a stopped analysis and a debrief keep their own rules (3 school days)', async () => {
    const talk = { ...form('talk', '2026-12-02T05:00:00Z', 'observer_review_complete') };
    expect(ids((await SVC.getCoachReports(fake([talk]), ME, { v7: true, today: '2026-12-04' })).waiting)).toEqual(['talk']);
  });
});

describe('switch OFF: a Form waits forever, as today (byte for byte)', () => {
  test('an old Form is still in waiting', async () => {
    const out = await SVC.getCoachReports(fake([form('f', '2026-10-01T05:00:00Z')]), ME, { today: '2026-12-04' });
    expect(ids(out.waiting)).toEqual(['f']);
    expect(out.withheld).toBeUndefined();
  });
});

describe('the helper is exported and is one rule', () => {
  test('FORM_DAYS is 7 and formDueDay adds calendar days', () => {
    expect(SVC.FORM_DAYS).toBe(7);
    expect(SVC.formDueDay('2026-11-16')).toBe('2026-11-23');
    expect(SVC.formDueDay('2026-12-28')).toBe('2027-01-04');
  });
});
