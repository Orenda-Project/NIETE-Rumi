/**
 * TASK-399 (bd-zf49au): Urdu maths bidi (SPEC-numeracy F5a), fixtures only. The validator accepts text whose digit
 * runs sit inside an LTR isolate. The plain paper renderer does NOT add isolates or stack typed fractions, so
 * isolation has to be in the shipped question text; this test pins that fact so nobody assumes otherwise.
 */
const Renderer = require('../../bot/shared/services/assessment/assessment-paper.renderer');
const U = require('../../bot/shared/services/assessment/fln-set-check.urdu');

const LRI = '⁦'; const PDI = '⁩';
const paper = (question) => Renderer.renderPaper({
  examJson: { seen: {}, unseen: { a: { t1: [{ question, marks: 1, answer: '۱', item_no: 1 }] } } },
  grade: 3, subject: 'maths', schoolName: null,
});
const body = (h) => h.split('<div class="q">')[1];

describe('plain renderer and Urdu maths', () => {
  test('an isolated expression survives rendering byte for byte', () => {
    const q = `جمع کریں: ${LRI}۳۴۵ + ۲۷ = ____${PDI}`;
    expect(body(paper(q))).toContain(q);
    expect(U.mathsBidiProblems(q)).toEqual([]);
  });
  test('a bare digit run is rendered bare: the renderer adds no isolate', () => {
    const h = body(paper('جمع کریں: ۳۴۵ + ۲۷'));
    expect(h).toContain('۳۴۵ + ۲۷');
    expect(h).not.toMatch(/dir="ltr"|⁦/);
    expect(U.mathsBidiProblems('جمع کریں: ۳۴۵ + ۲۷')).toContain('unisolated-digits');
  });
  test('a typed fraction is printed as typed, not stacked, and the validator flags it', () => {
    expect(body(paper(`${LRI}۷/۴${PDI}`))).toContain('۷/۴');
    expect(U.mathsBidiProblems(`${LRI}۷/۴${PDI}`)).toContain('typed-fraction');
  });
});
