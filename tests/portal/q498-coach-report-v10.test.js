/**
 * Queue #498: the coach's debrief report for a version-10 debrief (Rifat's ten behaviours, four parts).
 * Marks come from the judge's verdicts; an old row is still the eight, labelled version 8, never read as v10.
 */
const SVC = require('../../dashboard/services/coach-report.service');
const R = require('../../bot/shared/services/observe/observe-coach-rubric-v10');

const J = (over = {}, extra = {}) => ({
  behaviours: {
    teacher_own_reflection: { verdict: 'pass', quote: 'a' }, reviewed_last_step: { verdict: 'not_applicable' },
    specific_praise: { verdict: 'pass', quote: 'b' }, anchored_in_real_moment: { verdict: 'pass', quote: 'c' },
    one_improvement_only: { verdict: 'pass', quote: 'd' }, reached_the_cause: { verdict: 'miss' },
    teacher_own_step: { verdict: 'miss' }, prepared_next_step: { verdict: 'miss' },
    question_before_advice: { verdict: 'pass', quote: 'e' }, moves_not_teacher: { verdict: 'pass' },
    ...over,
  },
  disparaged_teacher: { value: false, quote: null },
  crm_block: { discussed: true, respect_kept: true },
  ...extra,
});
const FB = (j = J(), over = {}) => ({
  rubric_version: 10, judge10: j, rubric: R.rubricBooleans(j), wins: [], praise_line: 'x', concern: null,
  did: { specific_praise: '"آپ نے"' }, missed: {}, focus: 'teacher_own_step', try: null, ...over,
});
const ROW = (fb, over = {}) => ({
  id: 'id1', observer_user_id: 'me', user_id: 't', created_at: '2026-12-20T06:00:00Z', status: 'completed', debrief_status: 'done',
  feedback: fb, feedback_at: '2026-12-20T06:42:00Z', topic: 'x', subject: 'Maths', grade: '3', teacher_name: 'Ms. A', ...over,
});

describe('v10 report', () => {
  const r = SVC.shapeCoachReport(ROW(FB()));

  test('version 10, ten marks in the four parts, grouped', () => {
    expect(r.version).toBe(10);
    expect(r.marks.map((m) => m.key)).toEqual(R.KEYS.filter((k) => true));
    expect(r.groups.map((g) => g.key)).toEqual(['connect', 'strength', 'improvement', 'next_step', 'all_through']);
    expect(r.groups[0].name).toEqual({ en: 'Connect', ur: 'بات کا آغاز' });
    expect(r.marks[0]).toMatchObject({ key: 'teacher_own_reflection', group: 'connect', isNew: true, counted: false, done: true });
    expect(r.marks[0].name.en).toBe('Teacher’s reflection');
    expect(r.marks[0].groupName.en).toBe('Connect');
  });

  test('count is counted behaviours only; n/a is a grey box, not a miss', () => {
    expect(r.total).toBe(7);
    expect(r.done).toBe(5);
    const last = r.marks.find((m) => m.key === 'reviewed_last_step');
    expect(last).toMatchObject({ done: null, na: 'not_applicable', counted: false });
    expect(r.respectHeld).toBe(true);
  });

  test('did carries the coach’s own words; missed are counted misses with a why in both languages; focus is never a New one', () => {
    expect(r.did.find((d) => d.key === 'specific_praise').line).toBe('"آپ نے"');
    expect(r.missed.map((m) => m.key)).toEqual(['teacher_own_step', 'prepared_next_step']);
    expect(r.missed[0].why.ur).toMatch(/استاد/);
    expect(r.focus.key).toBe('teacher_own_step');
    expect(r.focus.tryLine.en).toMatch(/Next time/);
    expect(r.focus.tryLine.ur).toBeTruthy();
  });

  test('focus with no ready Try line has tryLine null (the page marks the gap)', () => {
    const x = SVC.shapeCoachReport(ROW(FB(J({ teacher_own_step: { verdict: 'pass' } }))));
    expect(x.focus.key).toBe('prepared_next_step');
    expect(x.focus.tryLine).toBeNull();
  });

  test('Not scored: lesson plan stays, classroom management is discussed / not / unknown', () => {
    expect(r.notScored.classroomManagement).toBe(true);
    expect(SVC.shapeCoachReport(ROW(FB(J({}, { crm_block: { discussed: false } })))).notScored.classroomManagement).toBe(false);
    expect(SVC.shapeCoachReport(ROW(FB(J({}, { crm_block: undefined })))).notScored.classroomManagement).toBeNull();
    expect('lessonPlan' in r.notScored).toBe(true);
  });

  test('harm path: concern only, no marks to celebrate', () => {
    const h = SVC.shapeCoachReport(ROW(FB(J({ moves_not_teacher: { verdict: 'miss' } }), { concern: { what_happened: 'w', why_it_matters: 'y', instead: 'i' } })));
    expect(h).toMatchObject({ version: 10, harmful: true, marks: [], total: 0 });
    expect(h.concern.what_happened).toBe('w');
  });

  test('an old row is version 8 and unchanged, even if it shares a key name', () => {
    const old = SVC.shapeCoachReport(ROW({ rubric: { opened_with_specific_praise: true, moves_not_teacher: true, one_improvement_only: false, disparaged_teacher: false } }));
    expect(old.version).toBe(8);
    expect(old.marks.map((m) => m.key)).toEqual(['opened_with_specific_praise', 'one_improvement_only', 'moves_not_teacher']);
    expect(old.groups).toBeUndefined();
  });
});
