/**
 * bd-l658yz (TASK-399, Quratulain 14 Dec): the FLN answer key's class grid was the engine's marks sheet
 * (task marks + "Total (0)"), while the script says "one tick on the grid" for a level. An FLN part now gets a
 * level grid: Beginner / Intermediate / Advance / Graduate, no Total. A non-FLN oral part keeps the marks grid.
 * Also: the English child sheet's "فارم" header printed as boxes, because the English font stack had no Urdu face.
 */
const Renderer = require('../../bot/shared/services/assessment/assessment-paper.renderer');
const Fln = require('../../bot/shared/services/assessment/fln-oral-sheet');
const Base = require('../../bot/shared/services/assessment/fde-oral-sheet');

const task = (f, n) => ({ id: `${f}-t${n}`, kind: 'read_aloud', label_en: `Story ${n}`, label_ur: `کہانی ${n}`, marks: 1,
  instruction_en: 'Read', instruction_ur: 'پڑھیں', scoring: 'each', rubric: [{ marks: 1, en: 'w', ur: 'ل' }] });
const oral = (cardClass) => ({
  title_en: 'Reading check, Form A', title_ur: 'پڑھنے کی جانچ، فارم ⁦A⁩', note_en: 'n', note_ur: 'ن', marks: 0,
  teacher_script: 'T', tasks: [task('A', 1), task('A', 2)],
  content: [{ id: 'A-t1', script: 'one two', items: [] }, { id: 'A-t2', script: 'three', items: [] }],
  ...(cardClass ? { cardClass, cardSize: 'lg' } : {}),
});
// A round pack: two forms merged into one oral, so the child paper prints "Form A · فارم A" heads.
const merged = (cardClass) => ({ ...oral(cardClass), tasks: [task('A', 1), task('B', 1)],
  content: [{ id: 'A-t1', script: 'one', items: [] }, { id: 'B-t1', script: 'two', items: [] }] });
const key = (subject, o) => Renderer.renderAnswerKey({ examJson: { seen: {}, unseen: {}, _oral: o }, grade: 1, subject });
const gridOf = (html) => html.slice(html.indexOf('<div class="oral-grid">'), html.indexOf('</table>', html.indexOf('<div class="oral-grid">')));

describe('FLN level grid on the answer key (bd-l658yz)', () => {
  test('English FLN key: four level columns, no Total', () => {
    const grid = gridOf(key('english', oral('fln-en')));
    for (const lvl of ['Beginner', 'Intermediate', 'Advance', 'Graduate']) expect(grid).toContain(`<th>${lvl}</th>`);
    expect(grid).not.toContain('Total (');
    expect(grid).not.toContain('Story 1');
  });
  test('Urdu FLN key: four level columns in Urdu, no Total', () => {
    const grid = gridOf(key('urdu', oral('fln-ur')));
    for (const lvl of ['بیگنر', 'انٹرمیڈیٹ', 'ایڈوانس', 'گریجویٹ']) expect(grid).toContain(`<th>${lvl}</th>`);
    expect(grid).not.toMatch(/کل \(|Total \(/);
    expect(grid).toContain('بچے کا نام');
  });
  test('the level grid keeps the engine row count', () => {
    const fln = gridOf(key('english', oral('fln-en')));
    const base = gridOf(Base.oralSheet(oral(null), { medium: 'en', text: (s) => s }));
    expect(fln.match(/<tr class="child">/g)).toHaveLength(base.match(/<tr class="child">/g).length);
  });
  test('a non-FLN oral part is untouched', () => {
    const ctx = { medium: 'en', text: (s) => s };
    expect(Fln.oralSheet(oral(null), ctx)).toBe(Base.oralSheet(oral(null), ctx));
  });
});

describe('Urdu glyphs on the English FLN sheets (bd-l658yz)', () => {
  test('English child paper body font stack carries PaperUrdu for the فارم header', () => {
    const html = Renderer.renderPaper({ examJson: { seen: {}, unseen: {}, _oral: merged('fln-en') }, grade: 1, subject: 'english' });
    expect(html).toContain('Form A · فارم A');
    expect(html).toMatch(/body \{ font-family: 'PaperLatin','PaperUrdu'/);
  });
  test('the Urdu child card puts PaperUrdu first', () => {
    expect(Fln.FLN_CSS).toMatch(/\.oral-card\.fln-ur \{ font-family: 'PaperUrdu'/);
  });
});
