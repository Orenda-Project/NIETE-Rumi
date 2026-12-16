/**
 * TASK-399 (bd-zf49au): fln-fixed-set, the pure side of serving an FLN round pack. Fixtures only (the shipped
 * data is walked by fln-set-content.test.js). The round is always an explicit parameter.
 */
const Fixed = require('../../bot/shared/services/assessment/fln-fixed-set');
const { clean } = require('../../bot/shared/services/assessment/paper-reuse');
const { litSet, mathsSet, unreviewed } = require('./helpers/fln-fixtures');

const four = (o = {}) => ['A', 'B', 'C', 'D'].map((form) => litSet({ form, ...o }));

describe('FLN_SWITCH', () => {
  test('is the app_settings key, named once', () => { expect(Fixed.FLN_SWITCH).toBe('assessment_fln_fixed_sets'); });
});

describe('setKey', () => {
  test.each([
    [1, 'urdu', 'fln/ur/g1-2'], [2, 'urdu', 'fln/ur/g1-2'], [3, 'urdu', 'fln/ur/g3'], [4, 'urdu', 'fln/ur/g4-5'], [5, 'urdu', 'fln/ur/g4-5'],
    [1, 'english', 'fln/en/g1-2'], [3, 'english', 'fln/en/g3'], [5, 'english', 'fln/en/g4-5'],
  ])('grade %s %s -> %s', (grade, subject, key) => { expect(Fixed.setKey({ grade, subject })).toBe(key); });
  test('maths keeps the digit script, from scope.digits or from the medium', () => {
    expect(Fixed.setKey({ grade: 3, subject: 'maths', digits: 'ur' })).toBe('fln/ma/g3/ur');
    expect(Fixed.setKey({ grade: 3, subject: 'maths', digits: 'en' })).toBe('fln/ma/g3/en');
    expect(Fixed.setKey({ grade: 5, subject: 'maths', medium: 'ur' })).toBe('fln/ma/g5/ur');
    expect(Fixed.setKey({ grade: 5, subject: 'maths', medium: 'en' })).toBe('fln/ma/g5/en');
    expect(Fixed.setKey({ grade: 2, subject: 'maths', digits: 'ur', medium: 'en' })).toBe('fln/ma/g2/ur');
  });
  test('null for grade 6+, grade 0, other subjects, missing or odd digit script', () => {
    for (const a of [{ grade: 6, subject: 'urdu' }, { grade: 0, subject: 'urdu' }, { grade: 12, subject: 'maths', digits: 'ur' }, { grade: 3, subject: 'science' }, { grade: '3', subject: 'urdu' }, { grade: 3, subject: 'maths' }, { grade: 3, subject: 'maths', digits: 'ar' }, {}]) {
      expect(Fixed.setKey(a)).toBeNull();
    }
  });
});

describe('listSets', () => {
  test('reads one file per request through the loader and returns its sets', () => {
    const read = jest.fn(() => ({ sets: [litSet()] }));
    expect(Fixed.listSets('fln/ur/g1-2', { read })).toHaveLength(1);
    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith('ur/g1-2.json');
  });
  test('maths files hold both digit scripts; listSets keeps the key\'s', () => {
    const read = () => ({ sets: [mathsSet({ digits: 'ur' }), mathsSet({ digits: 'en' })] });
    expect(Fixed.listSets('fln/ma/g3/en', { read }).map((s) => s.digits)).toEqual(['en']);
  });
  test('a missing file or a bad key is an empty list, never a throw', () => {
    expect(Fixed.listSets('fln/ur/g3', { read: () => { throw new Error('ENOENT'); } })).toEqual([]);
    expect(Fixed.listSets('../../etc/passwd')).toEqual([]);
    expect(Fixed.listSets(null)).toEqual([]);
  });
  test('the default loader reads the shipped maths file', () => {
    expect(Fixed.listSets('fln/ma/g3/ur').every((s) => s.digits === 'ur' && s.grade === 3)).toBe(true);
  });
});

describe('buildRoundPack, reading', () => {
  const build = (round, sets = four()) => Fixed.buildRoundPack({ sets, round, setKey: 'fln/ur/g1-2' });
  test('round 1 holds form A then form B, ids prefixed A- and B-', () => {
    const p = build(1);
    expect(p.examJson._oral.tasks.map((t) => t.id)).toEqual(['A-t1', 'A-t2', 'A-t3', 'A-t4', 'B-t1', 'B-t2', 'B-t3', 'B-t4']);
    expect(p.examJson._oral.content.map((c) => c.id)).toEqual(p.examJson._oral.tasks.map((t) => t.id));
  });
  test('round 2 holds C then D', () => {
    expect(build(2).examJson._oral.tasks.map((t) => t.id).filter((x) => x.endsWith('t1'))).toEqual(['C-t1', 'D-t1']);
  });
  test('a task is labelled by its form so a teacher can tell them apart, keeping the neutral name', () => {
    const t = build(1).examJson._oral.tasks;
    expect(t[0].label_en).toContain('Story');
    expect(t[0].label_en).toContain('A');
    expect(t[4].label_en).toContain('B');
  });
  test('the pack carries marks, question count, card class and size, and the rotation rule', () => {
    const p = build(1);
    expect(p.examJson._oral.marks).toBe(8);
    expect(p.questionCount).toBe(8);
    expect(p.examJson._oral.cardClass).toBe('fln-ur');
    expect(p.examJson._oral.cardSize).toBe('lg');
    expect(p.examJson._oral.note_en).toMatch(/odd roll numbers.*form A.*even.*form B/i);
    expect(build(2).examJson._oral.note_en).toMatch(/odd roll numbers.*form C.*even.*form D/i);
    expect(p.examJson._oral.note_ur).toMatch(/A/);
  });
  test('seen and unseen stay empty', () => { expect(build(1).examJson.seen).toEqual({}); expect(build(1).examJson.unseen).toEqual({}); });
  test('script placeholders are filled from each form\'s own data; Urdu copy uses Urdu numerals', () => {
    const o = build(1).examJson._oral;
    expect(o.note_en).not.toMatch(/[{}]/);
    expect(o.note_en).toContain('passage of 12 words, stop at 3, early stop 5');
    expect(o.note_ur).toContain('۱۲');
    expect(o.note_ur).not.toMatch(/[{}0-9]/);
  });
  test('an English pack fills with Western digits', () => {
    const o = Fixed.buildRoundPack({ sets: four({ lang: 'en', band: 'G3' }), round: 1, setKey: 'fln/en/g3' }).examJson._oral;
    expect(o.note_ur).not.toMatch(/\{/);
    expect(o.cardClass).toBe('fln-en');
    expect(o.cardSize).toBe('md');
  });
  test('an unfilled or unknown placeholder throws, never prints', () => {
    const sets = four(); sets[0].examJson._oral.note_en = 'stop at {R9_STOP}';
    expect(() => build(1, sets)).toThrow(/placeholder/i);
  });
  test('the round must be 1 or 2; anything else is null, never guessed', () => {
    for (const r of [undefined, null, 0, 3, '1', 1.5, NaN]) expect(build(r)).toBeNull();
  });
  test('a round without two reviewed forms is null: no wrap-around, a mock-2 form is never a mock-1 form', () => {
    expect(build(1, [litSet({ form: 'A' })])).toBeNull();
    expect(build(2, [litSet({ form: 'A' }), litSet({ form: 'B' })])).toBeNull();
    expect(build(1, [litSet({ form: 'A' }), litSet({ form: 'B', review: unreviewed })])).toBeNull();
    expect(build(1, [litSet({ form: 'C' }), litSet({ form: 'D' })])).toBeNull();
  });
  test('an unreviewed form is skipped, not served and not replaced', () => {
    const sets = [litSet({ form: 'A', review: unreviewed }), litSet({ form: 'B' }), litSet({ form: 'C' }), litSet({ form: 'D' })];
    expect(build(1, sets)).toBeNull();
    expect(build(2, sets)).not.toBeNull();
  });
  test('open review notes do not block serving; a blank checked_by does', () => {
    const open = four({ review: { checked_by: 'panel: x', date: 'd', open: ['a person must check the Nastaliq print'] } });
    expect(build(1, open)).not.toBeNull();
    expect(build(1, four({ review: { checked_by: '   ', date: '', open: [] } }))).toBeNull();
  });
  test('the source sets are never changed', () => {
    const sets = four(); const before = JSON.stringify(sets);
    build(1, sets);
    expect(JSON.stringify(sets)).toBe(before);
  });
  test('no sets or a non-array is null', () => { expect(build(1, [])).toBeNull(); expect(build(1, null)).toBeNull(); });
});

describe('buildRoundPack, maths (single-form rule)', () => {
  const build = (round, sets) => Fixed.buildRoundPack({ sets, round, setKey: 'fln/ma/g3/ur' });
  test('returns the one reviewed set for the round, with no A- or B- prefix', () => {
    const p = build(1, [mathsSet({ digits: 'ur' })]);
    expect(p.questionCount).toBe(10);
    expect(Object.keys(p.examJson.unseen)).toEqual(['a', 'b']);
    expect(p.examJson._oral).toBeUndefined();
    expect(JSON.stringify(p.examJson)).not.toMatch(/"A-/);
  });
  test('round 2 is null until a second mock exists', () => {
    expect(build(2, [mathsSet({ digits: 'ur' })])).toBeNull();
    expect(build(2, [mathsSet({ digits: 'ur' }), mathsSet({ digits: 'ur', round: 2 })])).not.toBeNull();
  });
  test('an unreviewed paper is not served', () => { expect(build(1, [mathsSet({ review: unreviewed })])).toBeNull(); });
  test('the source set is not shared with the pack', () => {
    const s = mathsSet(); const p = build(1, [s]);
    p.examJson.unseen.a.t1[0].question = 'changed';
    expect(s.examJson.unseen.a.t1[0].question).not.toBe('changed');
  });
});

describe('toDonor', () => {
  test('has the donor shape and a cleaned examJson', () => {
    const pack = Fixed.buildRoundPack({ sets: four(), round: 2, setKey: 'fln/ur/g3' });
    pack.examJson._layout = { pages: 3 }; pack.examJson._reuse = { x: 1 };
    const d = Fixed.toDonor(pack);
    expect(d).toEqual({ id: 'fln:fln/ur/g3:r2', examJson: clean(pack.examJson), questionCount: 8, model: 'fixed-fln', pageReference: null });
    expect((d.examJson._layout || {}).pages).toBeUndefined();
    expect(d.examJson._reuse).toBeUndefined();
    expect(d.examJson._oral).toBeDefined();
  });
  test('null in, null out', () => { expect(Fixed.toDonor(null)).toBeNull(); });
});
