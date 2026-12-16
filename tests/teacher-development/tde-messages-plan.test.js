'use strict';
// queue #492 — which engine events become which message. Pure. Red first.
const { planFromEvents, KINDS } = require('../../bot/shared/services/teacher-development/messages/plan');

const ev = (teacher, type, skill, date = '2026-12-17', payload = {}, dry = false) => ({ teacher_id: teacher, event_type: type, skill_code: skill, tick_date: date, payload, dry_run: dry });

test('focus_set -> focus_start, keyed on the tick date', () => {
  expect(planFromEvents([ev('a', 'focus_set', 'S1')])).toEqual([{ teacher_id: 'a', kind: 'focus_start', key: '2026-12-17', skill_code: 'S1', context: {} }]);
});
test('focus_cleared -> focus_close(cleared) with days and sessions from the event', () => {
  const [m] = planFromEvents([ev('a', 'focus_cleared', 'S1', '2026-12-17', { days_on_focus: 23, sessions: 4 })]);
  expect(m).toMatchObject({ kind: 'focus_close', skill_code: 'S1', context: { outcome: 'cleared', days: 23, reports: 4, next_skill: null } });
});
test('skill_rested (focus_rest) -> focus_close(rested)', () => {
  const [m] = planFromEvents([ev('a', 'skill_rested', 'S1', '2026-12-17', { days: 21, reports: 2 })]);
  expect(m).toMatchObject({ kind: 'focus_close', context: { outcome: 'rested', days: 21, reports: 2 } });
});
test('a close and the next focus on the same night = ONE message: the close names the next skill', () => {
  const out = planFromEvents([ev('a', 'focus_cleared', 'S1', '2026-12-17', { days_on_focus: 9, sessions: 3 }), ev('a', 'focus_switched', 'S2', '2026-12-17', { from: 'S1' })]);
  expect(out).toHaveLength(1);
  expect(out[0]).toMatchObject({ kind: 'focus_close', context: { next_skill: 'S2' } });
});
test('a switch with no close the same night is a start', () => {
  expect(planFromEvents([ev('a', 'focus_switched', 'S2', '2026-12-17', { from: 'S1' })])[0]).toMatchObject({ kind: 'focus_start', skill_code: 'S2' });
});
test('other events send nothing', () => {
  const none = ['no_focus', 'inactive', 'nudge_training', 'escalate_coach', 'regression_queued', 'focus_hold', 'recalibrated'].map((t) => ev('a', t, 'S1'));
  expect(planFromEvents(none)).toEqual([]);
});
test('teachers and nights stay apart', () => {
  const out = planFromEvents([ev('a', 'focus_set', 'S1', '2026-12-16'), ev('b', 'focus_set', 'S1', '2026-12-16'), ev('a', 'focus_cleared', 'S1', '2026-12-17')]);
  expect(out.map((m) => `${m.teacher_id}|${m.kind}|${m.key}`).sort()).toEqual(['a|focus_close|2026-12-17', 'a|focus_start|2026-12-16', 'b|focus_start|2026-12-16']);
});
test('KINDS', () => expect(KINDS).toEqual(['focus_start', 'week_end', 'focus_close']));
