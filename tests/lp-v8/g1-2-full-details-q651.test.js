/**
 * bd-ff99ix — the hosted "Full details" pages behind ten G1-2 days carry the queue #651 (round 4) corrected plans,
 * not the old plan text. Red first: on origin/sandbox every page below failed.
 * Quotes are #651's fault markers (its workbench/expect/<lesson_id>.json), a few per day.
 */

const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', '..', 'portal', 'public', 'v9h-b17a6a909a0664e9');
const page = (stem) => fs.readFileSync(path.join(DIR, stem.split('_').slice(0, 2).join('_'), `${stem}.v9.html`), 'utf8');

const DAYS = [
  ['g1_ch12_English_seg1', ['we do not count beats', 'recurs a fourth time'], ['one slash goes between two beats']],
  ['g1_ch6_Maths_seg4', ['most friends get NOTHING', '3 of the 3 You-Do items'], ['each gets less than one shell']],
  ['g1_ch7_Maths_seg3', ['colour 3/4 of them. (Answers'], ['(4) draw a rectangle and colour 1/2 of it.']],
  ['g1_ch5_Urdu_seg2', ['کیا آپ صحیح لکھ لیں گے؟', 'جمع کرنے سے پہلے کامیابی کا معیار'], ['ننھی چڑیا کے نئے الفاظ']],
  ['g2_ch11_English_seg6', ['strongly suggest'], ['Write one last sentence about what they learned.']],
  ['g2_ch5_English_seg1', ['After finishing Puzzle Time'], ['Each child practises naming-and-asking']],
  ['g2_ch15_Maths_seg1', ['count the table pictures with me', 'one symbol is one item'], ['If a pupil says 4, say']],
  ['g2_ch5_Maths_seg7', ['17 x 3 = 51', '24 x 5 = 120'], ['3 x 17 = 51', '5 x 24 = 120']],
  ['g2_ch14_Urdu_seg5', ['دکان دار بھی یوں گنتا ہے۔ ذہنی وقفہ'], ['کارڈ گیم (صفحہ ۱۱۲)']],
  ['g2_ch5_Urdu_seg6', ['تینوں ہر جملے میں ہوں۔', 'موضوع پر پانچ سے سات جملے۔'], ['ہر جملے میں کون اور کیا کیا ہو۔']],
];

describe('Full details pages carry the #651 G1-2 round-4 corrections (bd-ff99ix)', () => {
  test.each(DAYS)('%s: old text gone, fixed text there', (stem, gone, there) => {
    const html = page(stem);
    for (const s of gone) expect(html).not.toContain(s);
    for (const s of there) expect(html).toContain(s);
  });

  test.each(DAYS.map((d) => d[0]))('%s: every card section link lands', (stem) => {
    const html = page(stem);
    for (const id of ['open', 'explain', 'we', 'you', 'check', 'hw']) expect(html).toContain(`id="v9-${id}"`);
  });
});
