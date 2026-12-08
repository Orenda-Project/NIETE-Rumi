/**
 * TASK-399 (bd-zf49au): fln-practice-pack turns a practice file (8 pieces, 2 per rung) into one oral-shaped
 * examJson, one task per piece, labelled by group colour only. Fixtures only.
 */
const Practice = require('../../bot/shared/services/assessment/fln-practice-pack');
const { reviewed, unreviewed } = require('./helpers/fln-fixtures');

const GROUP = { R1: 'Green', R2: 'Blue', R3: 'Yellow', R4: 'Orange' };
const piece = (rung, n, extra = {}) => ({
  id: `ur-g1-2-p-${rung}-${n}`, rung, group: GROUP[rung], title: `عنوان ${n}`, teacher_note: `Read piece ${n} with the child`,
  child_text: 'علی کتاب پڑھتا ہے\nوہ خوش ہے', questions: [{ ask: 'علی کیا پڑھتا ہے', answer: 'کتاب' }, { ask: 'وہ کیسا ہے', answer: 'خوش' }], review: reviewed, ...extra,
});
const file = (over = {}) => ({ version: 'fln-v1', lang: 'ur', band: 'g1-2', pieces: ['R4', 'R2', 'R1', 'R3'].flatMap((r) => [piece(r, 1), piece(r, 2)]), ...over });

describe('buildPracticePack', () => {
  test('one task and one content entry per reviewed piece, in rung order', () => {
    const e = Practice.buildPracticePack({ file: file() });
    const o = e._oral;
    expect(o.tasks).toHaveLength(8);
    expect(o.tasks.map((t) => t.id)).toEqual(o.content.map((c) => c.id));
    expect(o.tasks.map((t) => t.id.split('-p-')[1].slice(0, 2))).toEqual(['R1', 'R1', 'R2', 'R2', 'R3', 'R3', 'R4', 'R4']);
  });
  test('a task is labelled by group, and the rung name never appears on it', () => {
    const o = Practice.buildPracticePack({ file: file() })._oral;
    expect(o.tasks[0].label_en).toMatch(/^Green/);
    expect(o.tasks[2].label_ur).toMatch(/^Blue/);
    expect(o.tasks[4].label_en).toMatch(/^Yellow/);
    expect(o.tasks[6].label_en).toMatch(/^Orange/);
    expect(JSON.stringify(o.tasks.map((t) => [t.label_en, t.label_ur, t.instruction_en]))).not.toMatch(/R[1-4]\b|rung/i);
  });
  test('the content carries the child text and the questions; the teacher note is the instruction', () => {
    const o = Practice.buildPracticePack({ file: file() })._oral;
    expect(o.content[0].script).toBe('علی کتاب پڑھتا ہے\nوہ خوش ہے');
    expect(o.content[0].items).toEqual([{ ask: 'علی کیا پڑھتا ہے', answer: 'کتاب' }, { ask: 'وہ کیسا ہے', answer: 'خوش' }]);
    expect(o.tasks[0].instruction_en).toBe('Read piece 1 with the child');
    expect(o.tasks[0].kind).toBe('read_aloud');
    expect(o.tasks[0].marks).toBe(2);
  });
  test('shape: seen/unseen empty, marks add up, card class and size follow the language and band', () => {
    const e = Practice.buildPracticePack({ file: file() });
    expect(e.seen).toEqual({}); expect(e.unseen).toEqual({});
    expect(e._oral.marks).toBe(16);
    expect(e._oral.cardClass).toBe('fln-ur'); expect(e._oral.cardSize).toBe('lg');
    expect(Practice.buildPracticePack({ file: file({ lang: 'en', band: 'g3' }) })._oral).toMatchObject({ cardClass: 'fln-en', cardSize: 'md' });
    expect(Practice.buildPracticePack({ file: file({ band: 'g4-5' }) })._oral.cardSize).toBe('md');
  });
  test('an unreviewed piece is left out, the rest still serve', () => {
    const f = file(); f.pieces[0].review = unreviewed;
    const o = Practice.buildPracticePack({ file: f })._oral;
    expect(o.tasks).toHaveLength(7);
    expect(o.tasks.map((t) => t.id)).not.toContain(f.pieces[0].id);
  });
  test('a piece with no review of its own falls back to the file review', () => {
    const f = file({ review: reviewed }); f.pieces.forEach((p) => delete p.review);
    expect(Practice.buildPracticePack({ file: f })._oral.tasks).toHaveLength(8);
    const g = file({ review: unreviewed }); g.pieces.forEach((p) => delete p.review);
    expect(Practice.buildPracticePack({ file: g })).toBeNull();
  });
  test('null when no piece is reviewed, or the file is missing or malformed', () => {
    const f = file(); f.pieces.forEach((p) => { p.review = unreviewed; });
    expect(Practice.buildPracticePack({ file: f })).toBeNull();
    for (const bad of [undefined, null, {}, { pieces: [] }, { pieces: 'x' }]) expect(Practice.buildPracticePack({ file: bad })).toBeNull();
    expect(Practice.buildPracticePack()).toBeNull();
  });
  test('the source file is not changed', () => {
    const f = file(); const before = JSON.stringify(f);
    Practice.buildPracticePack({ file: f });
    expect(JSON.stringify(f)).toBe(before);
  });
});

describe('practiceKey and loadPractice', () => {
  test('key from language and grade band; null outside G1-5', () => {
    expect(Practice.practiceKey({ grade: 2, subject: 'urdu' })).toBe('fln/ur/g1-2.practice');
    expect(Practice.practiceKey({ grade: 3, subject: 'english' })).toBe('fln/en/g3.practice');
    expect(Practice.practiceKey({ grade: 5, subject: 'urdu' })).toBe('fln/ur/g4-5.practice');
    for (const a of [{ grade: 6, subject: 'urdu' }, { grade: 2, subject: 'maths' }, {}]) expect(Practice.practiceKey(a)).toBeNull();
  });
  test('loadPractice reads one practice file through the loader; a missing file is null', () => {
    const read = jest.fn(() => file());
    expect(Practice.loadPractice('fln/ur/g1-2.practice', { read })).toEqual(file());
    expect(read).toHaveBeenCalledWith('ur/g1-2.practice.json');
    expect(Practice.loadPractice('fln/ur/g3.practice', { read: () => { throw new Error('ENOENT'); } })).toBeNull();
    expect(Practice.loadPractice('../x', { read })).toBeNull();
    expect(Practice.loadPractice(null)).toBeNull();
  });
});
