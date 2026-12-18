/**
 * Queue #498: the weekly report for version-10 debriefs. One version per week: a week with version-10 debriefs is counted
 * on them alone (the ten behaviours, the three "New" ones shown but not counted, no Coach Training module), with the older
 * debriefs of the week named in one grey line; a week with only older debriefs is exactly today's.
 */
const SVC = require('../../dashboard/services/coach-week.service');
const Week = require('../../bot/shared/services/observe/coach-week');
const R = require('../../bot/shared/services/observe/observe-coach-rubric-v10');

const ME = '11111111-1111-4111-8111-111111111111';
const at = (date, hourPkt = 10) => new Date(Date.parse(`${date}T00:00:00Z`) + (hourPkt - 5) * 3600 * 1000).toISOString();
const FRIDAY_5PM = new Date(at('2026-12-18', 17));
const OLD = ['opened_with_specific_praise', 'anchored_in_real_moment', 'asked_and_waited', 'one_improvement_only',
  'moves_not_teacher', 'elicited_if_then', 'righting_reflex_held', 'rehearsed_the_step'];
const rubOld = (done) => Object.fromEntries([['disparaged_teacher', false], ...OLD.map((k) => [k, done.includes(k)])]);
const rubNew = (done) => Object.fromEntries([['disparaged_teacher', false], ...R.KEYS.map((k) => [k, done.includes(k)])]);
const v10 = (id, iso, done) => ({ id, created_at: iso, feedback_at: iso, rubric: rubNew(done), rubric_version: 10 });
const v8 = (id, iso, done) => ({ id, created_at: iso, feedback_at: iso, rubric: rubOld(done), rubric_version: null });
const fakeQuery = (rows) => jest.fn(async (sql) => (sql === SVC.SQL.DEBRIEFS ? { rows, rowCount: rows.length } : { rows: [], rowCount: 0 }));
const ALL_COUNTED = R.KEYS.filter((k) => !R.NEW_UNCOUNTED.includes(k));

describe('the weekly report, version 10', () => {
  test('the debrief read carries the version stamp as a narrow slice', () => {
    expect(SVC.SQL.DEBRIEFS).toMatch(/'observer_debrief'->'feedback'->'rubric_version' AS rubric_version/);
  });

  test('a week with version-10 debriefs: counted on them alone, ten rows in the table, New flagged, no module', async () => {
    const rows = [
      v10('a', at('2026-12-14'), ['specific_praise', 'moves_not_teacher']),
      v10('b', at('2026-12-15'), ['specific_praise', 'moves_not_teacher', 'teacher_own_reflection']),
      v8('c', at('2026-12-16'), OLD), // older version, same week: not counted
    ];
    const { week } = await SVC.getCoachWeek(fakeQuery(rows), ME, '2026-12-14', FRIDAY_5PM);
    expect(week.version).toBe(10);
    expect(week.debriefs).toBe(2);
    expect(week.olderVersionCount).toBe(1);
    expect(week.table.map((t) => t.key)).toEqual(R.KEYS);
    const reflection = week.table.find((t) => t.key === 'teacher_own_reflection');
    expect(reflection).toMatchObject({ isNew: true, week: { done: 1, of: 2 } });
    expect(reflection.name.en).toBe('Teacher’s reflection');
    expect(week.table.find((t) => t.key === 'specific_praise')).toMatchObject({ isNew: false, week: { done: 2, of: 2 } });
    expect(week.training).toBeNull();
  });

  test('the focus is the first counted behaviour not steady; never a New one; named in both languages', async () => {
    const rows = [v10('a', at('2026-12-14'), [])];
    const { week } = await SVC.getCoachWeek(fakeQuery(rows), ME, '2026-12-14', FRIDAY_5PM);
    expect(week.focus.key).toBe('specific_praise'); // teacher_own_reflection and reviewed_last_step come first but are New
    expect(week.focus.name.ur).toBeTruthy();
    for (const k of week.keepInMind.map((x) => x.key).concat(week.strengths.map((x) => x.key))) expect(R.NEW_UNCOUNTED).not.toContain(k);
    expect(week.focus.steps).toBeNull();
  });

  test('last week and earlier debriefs count only when they are version 10', async () => {
    const rows = [
      v10('a', at('2026-12-14'), ['specific_praise']),
      v8('old1', at('2026-12-07'), OLD),
      v10('b', at('2026-12-08'), ['specific_praise']),
    ];
    const { week } = await SVC.getCoachWeek(fakeQuery(rows), ME, '2026-12-14', FRIDAY_5PM);
    expect(week.table.find((t) => t.key === 'specific_praise').last).toEqual({ done: 1, of: 1 });
    expect(week.firstWeek).toBe(false);
  });

  test('only older debriefs: exactly today’s eight-behaviour week', async () => {
    const rows = [v8('a', at('2026-12-14'), ['opened_with_specific_praise']), v10('z', at('2026-12-01'), ['specific_praise'])];
    const { week } = await SVC.getCoachWeek(fakeQuery(rows), ME, '2026-12-14', FRIDAY_5PM);
    expect(week.version).toBe(8);
    expect(week.table.map((t) => t.key)).toEqual(OLD);
    expect(week.olderVersionCount).toBe(0);
    expect(week.debriefs).toBe(1);
  });

  test('summariseWeek defaults are untouched (keys, module) and can be given', () => {
    const base = Week.summariseWeek({ monday: '2026-12-14', thisWeek: [], lastWeek: [], before: [] });
    expect(base.table.map((t) => t.key)).toEqual(OLD);
    const s = Week.summariseWeek({ monday: '2026-12-14', thisWeek: [{ at: at('2026-12-14'), rubric: rubNew([]) }], lastWeek: [], before: [],
      keys: ALL_COUNTED, tableKeys: R.KEYS, moduleOf: () => null });
    expect(s.focus.key).toBe('specific_praise');
    expect(s.training).toBeNull();
    expect(s.table).toHaveLength(10);
  });
});
