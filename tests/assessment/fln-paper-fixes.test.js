// bd-f5rbdn: Quratulain's 14 Dec review of the FLN maths packs.
// English-digit pack: no section headings on the paper or the key, and the
// skip note prints once on its own, not inside question 1.
// Urdu-digit pack: the page reads right to left in the Urdu font.
const fs = require('fs');
const path = require('path');
const Renderer = require('../../bot/shared/services/assessment/assessment-paper.renderer');
const Fixed = require('../../bot/shared/services/assessment/fln-fixed-set');
const Fln = require('../../bot/shared/services/assessment/fln-paper');

const ROOT = path.join(__dirname, '../../bot/shared/data/fln-placement');
const read = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const SIGNED = { checked_by: 'test-only', date: '2026-12-08', open: [] };
const signAll = (list) => list.map((s) => ({ ...JSON.parse(JSON.stringify(s)), review: SIGNED }));
const pack = (digits) => Fixed.buildRoundPack({
  sets: signAll(read('ma/g1.json').sets.filter((s) => s.digits === digits)), round: 1, setKey: `fln/ma/g1/${digits}`,
});
const paper = (digits) => Renderer.renderPaper({ examJson: pack(digits).examJson, grade: 1, subject: 'maths', schoolName: null });
const key = (digits) => Renderer.renderAnswerKey({ examJson: pack(digits).examJson, grade: 1, subject: 'maths', schoolName: null });
const count = (s, needle) => s.split(needle).length - 1;
const EN_NOTE = 'If a question is hard, skip it. That is okay.';
const UR_NOTE = 'جو سوال نہ آئے، اسے چھوڑ دیں، کوئی بات نہیں۔';

describe('FLN maths paper fixes (bd-f5rbdn)', () => {
  test.each(['en', 'ur'])('%s paper prints no section headings', (d) => {
    expect(paper(d)).not.toContain('<h3 class="type">');
  });

  test.each(['en', 'ur'])('%s key prints no section rows', (d) => {
    expect(key(d)).not.toContain('<tr class="type">');
  });

  test.each([['en', EN_NOTE], ['ur', UR_NOTE]])('%s skip note prints once, in its own block', (d, note) => {
    const html = paper(d);
    expect(count(html, note)).toBe(1);
    expect(html).toContain(`<p class="fln-note">${note}</p>`);
  });

  test.each([['en', EN_NOTE], ['ur', UR_NOTE]])('%s key leaves the skip note out of question 1', (d, note) => {
    expect(key(d)).not.toContain(note);
  });

  test('Urdu-digit paper and key read right to left in the Urdu font', () => {
    for (const html of [paper('ur'), key('ur')]) {
      expect(html).toContain('dir="rtl"');
      expect(html).toMatch(/font-family: 'PaperUrdu'/);
    }
  });

  test('English-digit paper stays left to right', () => {
    expect(paper('en')).not.toContain('dir="rtl"');
  });

  test('usesUrduDigits reads the digits off the paper', () => {
    expect(Fln.usesUrduDigits({ unseen: { q: [{ question: '۳ + ۴' }] } })).toBe(true);
    expect(Fln.usesUrduDigits({ unseen: { q: [{ question: '3 + 4' }] } })).toBe(false);
    expect(Fln.usesUrduDigits(null)).toBe(false);
  });

  test('splitSkipNote lifts the note off the first line only', () => {
    expect(Fln.splitSkipNote(`${EN_NOTE}\nHow many?`)).toEqual({ note: EN_NOTE, rest: 'How many?' });
    expect(Fln.splitSkipNote('How many?')).toEqual({ note: null, rest: 'How many?' });
    expect(Fln.splitSkipNote(null)).toEqual({ note: null, rest: null });
  });
});
