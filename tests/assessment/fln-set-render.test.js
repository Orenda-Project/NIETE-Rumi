/**
 * TASK-399 (bd-zf49au): FLN packs render with no unfilled placeholder and no answer on the child card.
 * HTML strings only, no browser. Reading packs go through buildRoundPack, the plain answer key and the card;
 * the maths packs go through the plain paper renderer.
 */
const Oral = require('../../bot/shared/services/assessment/fln-oral-sheet');
const Renderer = require('../../bot/shared/services/assessment/assessment-paper.renderer');
const Fixed = require('../../bot/shared/services/assessment/fln-fixed-set');
const Practice = require('../../bot/shared/services/assessment/fln-practice-pack');
const { litSet, mathsSet, reviewed } = require('./helpers/fln-fixtures');

const key = (lang) => `fln/${lang}/g1-2`;
const pack = (lang, round, forms) => Fixed.buildRoundPack({ sets: forms.map((f) => litSet({ lang, form: f })), round, setKey: key(lang) });
const key_ = (examJson, subject, grade = 2) => Renderer.renderAnswerKey({ examJson, grade, subject, schoolName: null });
const stripStyle = (h) => h.replace(/<style[\s\S]*?<\/style>/g, '');

describe.each([['ur', 'urdu', [1, ['A', 'B']]], ['ur', 'urdu', [2, ['C', 'D']]], ['en', 'english', [1, ['A', 'B']]], ['en', 'english', [2, ['C', 'D']]]])(
  'reading round pack %s round %s', (lang, subject, [round, forms]) => {
    const html = () => key_(pack(lang, round, forms).examJson, subject);
    test('no unfilled placeholder anywhere in the body', () => {
      expect(stripStyle(html())).not.toMatch(/\{R\d_[A-Z]+\}/);
      expect(stripStyle(html())).not.toMatch(/\{[A-Z_0-9]+\}/);
    });
    test('both forms are on the teacher sheet and the card carries the FLN classes', () => {
      const h = html();
      for (const f of forms) expect(h).toContain(`(${f})`);
      expect(h).toContain(`oral-card fln-${lang}`);
      expect(h).toContain(`lang="${lang}"`);
    });
    test('the card shows the passage and never the answer markup', () => {
      const card = html().split('<section class="oral-card')[1];
      expect(card).toContain(lang === 'en' ? 'Sam has a red ball' : 'علی کے پاس ایک بڑی گیند ہے');
      expect(card).not.toMatch(/class="ans"/);
    });
  });

describe('practice pack', () => {
  test('renders one card with group labels and no rung name', () => {
    const file = { lang: 'ur', band: 'g1-2', review: reviewed, pieces: ['R1', 'R2'].map((r) => ({ id: `p-${r}`, rung: r, group: r === 'R1' ? 'Green' : 'Blue', title: 'T', teacher_note: 'n', child_text: 'علی کتاب پڑھتا ہے', questions: [] })) };
    const ex = Practice.buildPracticePack({ file });
    const h = key_(ex, 'urdu');
    expect(stripStyle(h)).not.toMatch(/\{[^}]*\}/);
    expect(h).toContain('Green');
    expect(h).toContain('oral-card fln-ur lg');
  });
});

describe('maths pack through the plain paper renderer', () => {
  test.each(['ur', 'en'])('digits %s: every question is printed, nothing unfilled', (d) => {
    const set = mathsSet({ digits: d });
    const h = Renderer.renderPaper({ examJson: Fixed.buildRoundPack({ sets: [set], round: 1, setKey: `fln/ma/g3/${d}` }).examJson, grade: 3, subject: 'maths', schoolName: null });
    expect(stripStyle(h)).not.toMatch(/\{[^}]*\}/);
    expect((h.match(/<div class="q">/g) || []).length).toBe(10);
  });
});
