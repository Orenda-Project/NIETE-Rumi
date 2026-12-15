// bd-b5da2a: Quratulain's TASK-399 review of the FLN packs.
// (a) No chapter name or page range on an FLN paper or key.
// (b) Sums are one line, "324 + 55 = ____", never stacked.
// (c) The Urdu maths key says نمبر, like the paper, never "mark".
// (d) The Urdu option is Urdu text with English numerals, still right to left.
const fs = require('fs');
const path = require('path');
const Renderer = require('../../bot/shared/services/assessment/assessment-paper.renderer');
const Fixed = require('../../bot/shared/services/assessment/fln-fixed-set');

const ROOT = path.join(__dirname, '../../bot/shared/data/fln-placement');
const read = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const SIGNED = { checked_by: 'test-only', date: '2026-12-15', open: [] };
const signAll = (list) => list.map((s) => ({ ...JSON.parse(JSON.stringify(s)), review: SIGNED }));
const body = (h) => h.replace(/<style[\s\S]*?<\/style>/g, '');
const text = (h) => body(h).replace(/<[^>]*>/g, ' ');
const CHAPTER = { chapterTitle: 'XCHAPTERX', pageReference: '1-9' };

const mathsPack = (g, d) => Fixed.buildRoundPack({
  sets: signAll(read(`ma/g${g}.json`).sets.filter((s) => s.digits === d)), round: 1, setKey: `fln/ma/g${g}/${d}`,
});
const mathsPaper = (g, d) => Renderer.renderPaper({ examJson: mathsPack(g, d).examJson, grade: g, subject: 'maths', schoolName: null, ...CHAPTER });
const mathsKey = (g, d) => Renderer.renderAnswerKey({ examJson: mathsPack(g, d).examJson, grade: g, subject: 'maths', schoolName: null, ...CHAPTER });
const readingKey = () => {
  const p = Fixed.buildRoundPack({ sets: signAll(read('ur/g1-2.json').sets), round: 1, setKey: 'fln/ur/g1-2' });
  return Renderer.renderAnswerKey({ examJson: p.examJson, grade: 1, subject: 'urdu', schoolName: null, ...CHAPTER });
};
const items = (set) => Object.values(set.examJson.unseen).flatMap((t) => Object.values(t).flat());

describe('FLN chapter line, sum layout, marks word, numerals (bd-b5da2a)', () => {
  test('(a) reading key prints no chapter name or page range', () => {
    const h = body(readingKey());
    expect(h).not.toContain('XCHAPTERX');
    expect(h).not.toMatch(/1-9/);
  });

  test.each(['en', 'ur'])('(a) %s maths paper and key print no chapter name or page range', (d) => {
    for (const h of [body(mathsPaper(1, d)), body(mathsKey(1, d))]) {
      expect(h).not.toContain('XCHAPTERX');
      expect(h).not.toMatch(/1-9/);
    }
  });

  test.each([1, 2, 3, 4, 5])('(b) g%i: no sum is stacked', (g) => {
    for (const s of read(`ma/g${g}.json`).sets) {
      // Stacked = the blank sits alone on its own line under the sum.
      for (const it of items(s)) expect(/\n[\u2066\u2069]*_+[\u2066\u2069]*$/.test(it.question)).toBe(false);
    }
  });

  test('(b) g3 Q3 reads "324 + 55 = ____" on one line, in both packs', () => {
    for (const s of read('ma/g3.json').sets) {
      const q = items(s).find((it) => it.item_no === 3).question.replace(/[⁦⁩]/g, '');
      expect(q).toBe('324 + 55 = ____');
    }
  });

  test('(c) Urdu maths key uses نمبر, never "mark"', () => {
    // Every [n …] marks label on the key, the same labels the paper prints.
    const labels = text(mathsKey(3, 'ur')).match(/\[\d+ [^\]]+\]/g) || [];
    expect(labels.length).toBe(10);
    for (const l of labels) expect(l).toBe('[1 نمبر]');
  });

  test.each([1, 2, 3, 4, 5])('(d) g%i Urdu pack uses English numerals', (g) => {
    for (const s of read(`ma/g${g}.json`).sets.filter((x) => x.digits === 'ur')) {
      expect(JSON.stringify(s.examJson)).not.toMatch(/[۰-۹]/);
    }
  });

  test('(d) Urdu pack paper and key still read right to left', () => {
    expect(mathsPaper(3, 'ur')).toContain('dir="rtl"');
    expect(mathsKey(3, 'ur')).toContain('dir="rtl"');
  });
});
