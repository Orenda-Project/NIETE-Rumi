/**
 * bd-w1kopc (TASK-399): an FLN reading pack keeps everything in examJson._oral and has no written questions.
 * The paper used to come out empty with "Total marks 0" under a book-chapter header, while the caption said
 * "8 questions". The paper is now the child's card: the tasks, no teacher script, no marks, no chapter line.
 */
const Renderer = require('../../bot/shared/services/assessment/assessment-paper.renderer');

const oral = (extra = {}) => ({
  title_en: 'Reading check', title_ur: 'پڑھنے کی جانچ', note_en: 'n', note_ur: 'ن', marks: 5,
  teacher_script: 'TEACHER-ONLY-SCRIPT',
  tasks: [{ id: 't1', kind: 'read_aloud', label_en: 'Story', label_ur: 'کہانی', marks: 5, instruction_en: 'Read', instruction_ur: 'پڑھیں', scoring: 'each', rubric: [{ marks: 1, en: 'word', ur: 'لفظ' }] }],
  content: [{ id: 't1', script: 'ایک دو\nتین چار', items: [{ ask: 'ایک', answer: 'ایک' }] }],
  cardClass: 'fln-ur', cardSize: 'lg',
  ...extra,
});

const render = (o, subject = 'urdu') => Renderer.renderPaper({
  examJson: { seen: {}, unseen: {}, _oral: o }, grade: 1, subject,
  chapterTitle: 'Hello World!', pageReference: '1-11',
});

describe('FLN reading paper (bd-w1kopc)', () => {
  test('Urdu pack prints the child card with its reading text', () => {
    const html = render(oral());
    expect(html).toContain('oral-card fln-ur lg');
    expect(html).toContain('ایک دو');
  });
  test('no teacher script, no chapter line, no marks row', () => {
    const html = render(oral());
    expect(html).not.toContain('TEACHER-ONLY-SCRIPT');
    expect(html).not.toContain('Hello World!');
    expect(html).not.toContain('Pages 1-11');
    expect(html).not.toMatch(/marks-header/);
  });
  test('English pack prints an English card', () => {
    const html = render(oral({ cardClass: 'fln-en', cardSize: 'md', content: [{ id: 't1', script: 'The cat sat', items: [] }] }), 'english');
    expect(html).toContain('oral-card fln-en md');
    expect(html).toContain('The cat sat');
  });
  test('a paper with written questions is unchanged by an _oral part without a cardClass', () => {
    const examJson = { seen: { mcqs: [{ question: 'Q?', options: ['a', 'b'], marks: 1 }] }, unseen: {} };
    const a = Renderer.renderPaper({ examJson, grade: 3, subject: 'english', chapterTitle: 'C', pageReference: '2' });
    expect(a).toContain('Pages 2');
    expect(a).not.toContain('oral-card');
  });
});
