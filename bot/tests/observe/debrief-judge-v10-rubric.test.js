'use strict';
/**
 * Queue #498: the 10-behaviour rubric, as pure code. Marks come from the judge's VERDICTS, never from model prose.
 *  - 4 parts in the mockup's order; a "not applicable" / "not shown" box is neither done nor missed and is not counted.
 *  - the behaviours coaches are not trained on yet (the three "New" ones) show, but do not count and are never the next focus.
 *  - an old (8-behaviour) debrief is never read as v10, and a v10 one is never read as the old 8.
 */
const R = require('../../shared/services/observe/observe-coach-rubric-v10');

const judge = (over = {}) => ({
  behaviours: {
    teacher_own_reflection: { verdict: 'pass' }, reviewed_last_step: { verdict: 'not_applicable' },
    specific_praise: { verdict: 'pass' }, anchored_in_real_moment: { verdict: 'pass' },
    one_improvement_only: { verdict: 'pass' }, reached_the_cause: { verdict: 'miss' },
    teacher_own_step: { verdict: 'miss' }, prepared_next_step: { verdict: 'miss' },
    question_before_advice: { verdict: 'pass' }, moves_not_teacher: { verdict: 'pass' },
    ...over,
  },
  disparaged_teacher: { value: false },
});
const fb = (j = judge()) => ({ rubric_version: 10, judge10: j });

describe('observe-coach-rubric-v10', () => {
  test('ten behaviours in four parts, in the mockup order', () => {
    expect(R.GROUPS.map((g) => g.key)).toEqual(['connect', 'strength', 'improvement', 'next_step', 'all_through']);
    expect(R.KEYS).toEqual([
      'teacher_own_reflection', 'reviewed_last_step', 'specific_praise', 'anchored_in_real_moment',
      'one_improvement_only', 'reached_the_cause', 'teacher_own_step', 'prepared_next_step',
      'question_before_advice', 'moves_not_teacher',
    ]);
  });

  test('isV10 needs the stamp AND the judge block', () => {
    expect(R.isV10(fb())).toBe(true);
    expect(R.isV10({ rubric: { specific_praise: true } })).toBe(false);
    expect(R.isV10({ rubric_version: 10 })).toBe(false);
    expect(R.isV10(null)).toBe(false);
  });

  test('marks: pass=done, miss=missed, n/a and not-shown are null; new ones show but do not count', () => {
    const m = R.marks(fb());
    const by = Object.fromEntries(m.marks.map((x) => [x.key, x]));
    expect(by.specific_praise).toMatchObject({ done: true, counted: true, isNew: false, group: 'strength' });
    expect(by.teacher_own_step).toMatchObject({ done: false, counted: true });
    expect(by.reviewed_last_step).toMatchObject({ done: null, counted: false, isNew: true, na: 'not_applicable' });
    expect(by.teacher_own_reflection).toMatchObject({ done: true, isNew: true, counted: false });
    expect(by.reached_the_cause).toMatchObject({ done: false, isNew: true, counted: false });
    // counted: praise, moment, one improvement, own step, prepared, question, moves = 7; done = 5
    expect(m.total).toBe(7);
    expect(m.done).toBe(5);
    expect(m.respectHeld).toBe(true);
  });

  test('a one-way recording: not_shown boxes are not counted', () => {
    const m = R.marks(fb(judge({ teacher_own_step: { verdict: 'not_shown' }, prepared_next_step: { verdict: 'not_shown' }, question_before_advice: { verdict: 'not_shown' } })));
    expect(m.total).toBe(4);
    expect(m.marks.find((x) => x.key === 'teacher_own_step').na).toBe('not_shown');
  });

  test('next focus: the first missed COUNTED behaviour, never a New one; null when none', () => {
    expect(R.nextFocusKey(fb())).toBe('teacher_own_step'); // reached_the_cause is missed but New
    expect(R.nextFocusKey(fb(judge({ teacher_own_step: { verdict: 'pass' }, prepared_next_step: { verdict: 'pass' } })))).toBeNull();
  });

  test('harm: disparaged, or moves_not_teacher missed', () => {
    expect(R.isHarmful(fb())).toBe(false);
    expect(R.isHarmful(fb(judge({ moves_not_teacher: { verdict: 'miss' } })))).toBe(true);
    expect(R.isHarmful(fb({ ...judge(), disparaged_teacher: { value: true } }))).toBe(true);
    expect(R.marks(fb({ ...judge(), disparaged_teacher: { value: true } })).respectHeld).toBe(false);
  });

  test('booleans for the stored rubric: pass/miss only, plus the gate', () => {
    const b = R.rubricBooleans(judge());
    expect(b.specific_praise).toBe(true);
    expect(b.teacher_own_step).toBe(false);
    expect('reviewed_last_step' in b).toBe(false);
    expect(b.disparaged_teacher).toBe(false);
  });

  test('every key has English and Urdu words (names, why, try) and Urdu prose has no ASCII digits', () => {
    const { observeStrings } = require('../../shared/services/observe/observe-strings');
    for (const lang of ['en', 'ur']) {
      const S = observeStrings(lang);
      for (const k of R.KEYS) {
        expect(typeof S.coach_v10_names[k]).toBe('string');
        expect(typeof S.coach_v10_why[k]).toBe('string');
        expect(S.coach_v10_try).toBeTruthy();
      }
      for (const g of R.GROUPS) expect(typeof S.coach_v10_groups[g.key]).toBe('string');
    }
    const ur = observeStrings('ur');
    const all = [...Object.values(ur.coach_v10_names), ...Object.values(ur.coach_v10_why), ...Object.values(ur.coach_v10_groups), ...Object.values(ur.coach_v10_try), ...Object.values(ur.coach_v10_labels)].join(' ');
    expect(all).not.toMatch(/[0-9]/);
  });
});
