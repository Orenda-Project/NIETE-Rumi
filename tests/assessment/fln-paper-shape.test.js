/**
 * bd-luork8 (TASK-399 re-walk): the FLN maths paper printed ruled answer lines and raw keys like
 * "picture_count" as headings; the Urdu reading paper ran to 8 pages with "(A)"/"(B)" on every card label.
 * Maths: no ruled lines, and (bd-f5rbdn, Quratulain 14 Dec) no section headings at all. Urdu: one heading per form, page breaks only between forms.
 */
const Renderer = require('../../bot/shared/services/assessment/assessment-paper.renderer');

const mathsJson = () => ({
  seen: [],
  unseen: { place_value: { picture_count: [{ question: 'How many apples?', marks: 1, answer: '1', item_no: 1, scoring: 'each' }] } },
  _bands: [[0, 4], [5, 6], [7, 8], [9, 10]], _bandNames: ['Beginner', 'Intermediate', 'Advance', 'Graduate'],
});

const task = (f) => ({ id: `${f}-t1`, kind: 'read_aloud', label_en: `Story (${f})`, label_ur: `کہانی (${f})`, marks: 5,
  instruction_en: 'Read', instruction_ur: 'پڑھیں', scoring: 'each', rubric: [{ marks: 1, en: 'w', ur: 'ل' }] });
const urduOral = () => ({
  title_en: 'Reading check, Form A / Reading check, Form B',
  title_ur: 'پڑھنے کی جانچ، فارم \u2066A\u2069 / پڑھنے کی جانچ، فارم \u2066B\u2069', note_en: 'n', note_ur: 'ن', marks: 10,
  teacher_script: 'T', tasks: [task('A'), task('B')],
  content: [{ id: 'A-t1', script: 'ایک دو', items: [] }, { id: 'B-t1', script: 'تین چار', items: [] }],
  cardClass: 'fln-ur', cardSize: 'lg',
});

describe('FLN paper shape (bd-luork8)', () => {
  test('maths: no ruled answer lines, no section headings', () => {
    const html = Renderer.renderPaper({ examJson: mathsJson(), grade: 1, subject: 'maths', chapterTitle: 'X' });
    expect(html).toContain('How many apples?');
    expect(html).not.toMatch(/class="answer-line"|class="rule"/);
    expect(html).not.toContain('picture_count');
    expect(html).not.toContain('Picture count');
  });
  test('urdu: no (A)/(B) labels, one heading per form, break between forms', () => {
    const html = Renderer.renderPaper({ examJson: { seen: {}, unseen: {}, _oral: urduOral() }, grade: 1, subject: 'urdu' });
    expect(html).toContain('ایک دو');
    expect(html).toContain('تین چار');
    expect(html).not.toMatch(/\((A|B)\)/);
    expect(html.match(/Form A/g)).toHaveLength(1);
    expect(html.match(/Form B/g)).toHaveLength(1);
    expect(html).toContain('.fln-form + .fln-form { break-before: page; }');
    expect(html).toContain('<div class="class-line">Grade 1 · پڑھنے کی جانچ</div>');
    expect(html).toContain('<title>Grade 1 · پڑھنے کی جانچ</title>');
  });
});
