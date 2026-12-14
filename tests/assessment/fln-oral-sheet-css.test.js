/**
 * TASK-399 (bd-zf49au): the FLN child card has its own stylesheet, FLN_CSS (SPEC-urdu-text U7).
 * ORAL_CSS stays byte for byte as it was, so every existing golden holds; a card gets the FLN classes and a
 * lang attribute only when the oral part carries a cardClass. The plain answer-key renderer adds FLN_CSS and
 * the card only for such a part.
 */
const crypto = require('crypto');
const Oral = require('../../bot/shared/services/assessment/fln-oral-sheet');
const Renderer = require('../../bot/shared/services/assessment/assessment-paper.renderer');

const text = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

const oral = (extra = {}) => ({
  title_en: 'Oral', title_ur: 'زبانی', note_en: 'n', note_ur: 'ن', marks: 5,
  tasks: [{ id: 't1', kind: 'read_aloud', label_en: 'Story', label_ur: 'کہانی', marks: 5, instruction_en: 'Read', instruction_ur: 'پڑھیں', scoring: 'each', rubric: [{ marks: 1, en: 'word', ur: 'لفظ' }] }],
  content: [{ id: 't1', script: 'ایک دو\nتین چار', items: [{ ask: 'ایک', answer: 'ایک' }] }],
  ...extra,
});

describe('ORAL_CSS is untouched', () => {
  test('same bytes as before TASK-399', () => {
    expect(Oral.ORAL_CSS).toHaveLength(1310);
    expect(crypto.createHash('sha256').update(Oral.ORAL_CSS).digest('hex'))
      .toBe('35dc9339f0f4ea484b05a72dc5d939e6abe1df4df61eab6e99e08189a8744b71');
  });
});

describe('FLN_CSS golden (SPEC-urdu-text U7)', () => {
  const css = () => Oral.FLN_CSS.replace(/\s+/g, ' ').trim();
  test('Urdu card: Nastaliq stack, wide word spacing, kept line breaks, right to left', () => {
    expect(css()).toContain(".oral-card.fln-ur { font-family: 'PaperUrdu', 'Noto Nastaliq Urdu', 'Jameel Noori Nastaleeq', serif; line-height: 2.4; word-spacing: 0.4em; white-space: pre-line; direction: rtl; }");
    expect(css()).toContain('.oral-card.fln-ur.lg { font-size: 28pt; }');
    expect(css()).toContain('.oral-card.fln-ur.md { font-size: 26pt; }');
  });
  test('English card sizes', () => {
    expect(css()).toContain('.oral-card.fln-en { line-height: 1.8; word-spacing: 0.3em; white-space: pre-line; }');
    expect(css()).toContain('.oral-card.fln-en.lg { font-size: 24pt; }');
    expect(css()).toContain('.oral-card.fln-en.md { font-size: 22pt; }');
  });
  test('says nothing about the teacher sheet', () => {
    expect(Oral.FLN_CSS).not.toMatch(/section\.oral\b|\.oral-grid|\.oral-task/);
  });
});

describe('childCard', () => {
  test('without a cardClass the section is exactly what it was', () => {
    const html = Oral.childCard(oral(), { medium: 'ur', text });
    expect(html).toMatch(/^<section class="oral-card">/);
    expect(html).not.toMatch(/lang=|fln-/);
  });
  test('cardClass fln-ur and cardSize lg: classes and lang="ur" on the section', () => {
    const html = Oral.childCard(oral({ cardClass: 'fln-ur', cardSize: 'lg' }), { medium: 'ur', text });
    expect(html).toMatch(/^<section class="oral-card fln-ur lg" lang="ur">/);
  });
  test('cardClass fln-en with no cardSize: class and lang="en" only', () => {
    const html = Oral.childCard(oral({ cardClass: 'fln-en' }), { medium: 'en', text });
    expect(html).toMatch(/^<section class="oral-card fln-en" lang="en">/);
  });
  test('an unknown cardClass is ignored, never printed into the page', () => {
    const html = Oral.childCard(oral({ cardClass: 'x"><script>', cardSize: 'lg' }), { medium: 'en', text });
    expect(html).toMatch(/^<section class="oral-card">/);
  });
  test('the card keeps the passage line breaks and shows no answer', () => {
    const html = Oral.childCard(oral({ cardClass: 'fln-ur', cardSize: 'md' }), { medium: 'ur', text });
    expect(html).toContain('ایک دو\nتین چار');
    expect(html).not.toMatch(/class="ans"/);
  });
});

describe('the plain answer key', () => {
  const render = (o) => Renderer.renderAnswerKey({ examJson: { seen: {}, unseen: {}, _oral: o }, grade: 2, subject: 'urdu', schoolName: null });
  test('a part with a cardClass gets FLN_CSS and the child card after the teacher sheet', () => {
    const html = render(oral({ cardClass: 'fln-ur', cardSize: 'lg' }));
    expect(html).toContain(Oral.FLN_CSS);
    expect(html).toContain(Oral.ORAL_CSS);
    expect(html.indexOf('<section class="oral">')).toBeLessThan(html.indexOf('<section class="oral-card fln-ur lg"'));
  });
  test('a part without one gets neither FLN_CSS nor a child card (existing papers unchanged)', () => {
    const html = render(oral());
    expect(html).not.toContain('.oral-card.fln-ur');
    expect(html).not.toContain('<section class="oral-card');
    expect(html).toContain(Oral.ORAL_CSS);
  });
});

describe('the engine oral sheet is not edited for FLN', () => {
  const Base = require('../../bot/shared/services/assessment/fde-oral-sheet');
  test('fde-oral-sheet knows nothing about FLN; the FLN module wraps it', () => {
    expect(Base.FLN_CSS).toBeUndefined();
    expect(Base.childCard(oral({ cardClass: 'fln-ur', cardSize: 'lg' }), { medium: 'ur', text })).toMatch(/^<section class="oral-card">/);
    expect(Oral.ORAL_CSS).toBe(Base.ORAL_CSS);
  });
  test('a teacher sheet with no note to anchor on is an error, never a silently missing script', () => {
    jest.isolateModules(() => {
      jest.doMock('../../bot/shared/services/assessment/fde-oral-sheet', () => ({ oralSheet: () => '<section class="oral"></section>', childCard: () => '', ORAL_CSS: '' }));
      const Fln = require('../../bot/shared/services/assessment/fln-oral-sheet');
      expect(() => Fln.oralSheet(oral({ cardClass: 'fln-en', teacher_script: 'Say this' }), { medium: 'en', text })).toThrow(/teacher script/);
    });
    jest.dontMock('../../bot/shared/services/assessment/fde-oral-sheet');
  });
});
