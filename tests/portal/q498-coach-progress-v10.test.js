/**
 * Queue #498: "My progress" never mixes versions. When her newest debrief is version 10 the behaviours, focus and counts
 * are the ten (the New three shown but not counted) over version-10 debriefs alone; otherwise the eight over older ones alone.
 */
const SVC = require('../../dashboard/services/coach-progress.service');
const WEEK_SQL = require('../../dashboard/services/coach-week.service').SQL;
const R = require('../../bot/shared/services/observe/observe-coach-rubric-v10');

const ME = '11111111-1111-4111-8111-111111111111';
const at = (date, hourPkt = 10) => new Date(Date.parse(`${date}T00:00:00Z`) + (hourPkt - 5) * 3600 * 1000).toISOString();
const NOW = new Date(at('2026-12-18', 12));
const OLD = ['opened_with_specific_praise', 'anchored_in_real_moment', 'asked_and_waited', 'one_improvement_only',
  'moves_not_teacher', 'elicited_if_then', 'righting_reflex_held', 'rehearsed_the_step'];
const rub = (keys, done) => Object.fromEntries([['disparaged_teacher', false], ...keys.map((k) => [k, done.includes(k)])]);
const v10 = (id, iso, done) => ({ id, created_at: iso, feedback_at: iso, rubric: rub(R.KEYS, done), rubric_version: 10 });
const v8 = (id, iso, done) => ({ id, created_at: iso, feedback_at: iso, rubric: rub(OLD, done), rubric_version: null });
const fakeQuery = (debriefs, recent = []) => jest.fn(async (sql) => {
  if (sql === WEEK_SQL.DEBRIEFS) return { rows: debriefs, rowCount: debriefs.length };
  if (sql === SVC.SQL.RECENT) return { rows: recent, rowCount: recent.length };
  return { rows: [], rowCount: 0 };
});

describe('my progress, versions never mixed', () => {
  test('newest debrief is version 10: ten behaviours over version-10 debriefs only', async () => {
    const rows = [
      v10('a', at('2026-12-17'), ['specific_praise', 'moves_not_teacher', 'teacher_own_reflection']),
      v10('b', at('2026-12-16'), ['specific_praise']),
      v8('c', at('2026-12-10'), OLD),
    ];
    const p = await SVC.getCoachProgress(fakeQuery(rows), ME, { now: NOW });
    expect(p.version).toBe(10);
    expect(p.window).toBe(2);
    const by = Object.fromEntries(p.behaviours.map((b) => [b.key, b]));
    expect(by.specific_praise).toMatchObject({ done: 2, of: 2 });
    expect(by.teacher_own_reflection).toMatchObject({ done: 1, of: 2, isNew: true });
    expect(by.anchored_in_real_moment.of).toBe(2); // counted on the two version-10 rows, not the older one
    expect(p.behaviours.find((b) => b.key === 'specific_praise').name.en).toBe('Specific praise');
    expect(p.focus.key).not.toBe('teacher_own_reflection');
  });

  test('newest debrief is older: today’s eight over older debriefs only', async () => {
    const rows = [v8('c', at('2026-12-17'), OLD), v10('a', at('2026-12-10'), ['specific_praise'])];
    const p = await SVC.getCoachProgress(fakeQuery(rows), ME, { now: NOW });
    expect(p.version).toBe(8);
    expect(p.behaviours.map((b) => b.key).sort()).toEqual([...OLD].sort());
    expect(p.window).toBe(1);
  });

  test('a recent observation scored on version 10 shows its counted marks (7 at most), an old one its eight', async () => {
    const recent = [
      { id: 'x', created_at: at('2026-12-17'), status: 'observer_review_complete', debrief_status: 'done', delivery_status: null,
        rubric: rub(R.KEYS, ['specific_praise', 'anchored_in_real_moment', 'moves_not_teacher', 'teacher_own_reflection']), rubric_version: 10, sched_teacher_name: 'A' },
      { id: 'y', created_at: at('2026-12-01'), status: 'observer_review_complete', debrief_status: 'done', delivery_status: null,
        rubric: rub(OLD, ['opened_with_specific_praise', 'moves_not_teacher']), rubric_version: null, sched_teacher_name: 'B' },
    ];
    expect(SVC.SQL.RECENT).toMatch(/'rubric_version' AS rubric_version/);
    const p = await SVC.getCoachProgress(fakeQuery([v10('a', at('2026-12-17'), [])], recent), ME, { now: NOW });
    expect(p.observations[0].debrief).toEqual({ done: 3, total: 7 });
    expect(p.observations[1].debrief).toEqual({ done: 2, total: 8 });
  });
});
