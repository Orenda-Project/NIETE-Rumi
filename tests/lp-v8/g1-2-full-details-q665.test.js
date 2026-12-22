/**
 * bd-98tz8t — the hosted "Full details" pages behind nine G1-2 days carry the queue #665 (round 5) corrected plans,
 * not the old plan text. Red first: on origin/sandbox every page below failed.
 * Quotes are #665's fault markers (its workbench/expect/<lesson_id>.json), a few per day.
 */

const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', '..', 'portal', 'public', 'v9h-b17a6a909a0664e9');
const page = (stem) => fs.readFileSync(path.join(DIR, stem.split('_').slice(0, 2).join('_'), `${stem}.v9.html`), 'utf8');

const DAYS = [
  ['g1_ch10_English_seg5', ['Listen and write: tube.', 'encode pipe and tube'], ['Listen and write: kite.', 'write a new word: cape']],
  ['g1_ch6_English_seg3', ['Minutes 6-9:'], ['Minutes 6-11:']],
  ['g1_ch4_Maths_seg7', ['biscuit packet for Rs. 15', '50 - 35 = 15'], ['biscuit packet for Rs. 10', '10 + 20 = 30 and 50 - 30 = 20']],
  ['g1_ch9_Maths_seg9', ['Bilal writes 2025', 'Weekday circled = Tuesday'], ['Year = this year, from the classroom calendar']],
  ['g1_ch14_Urdu_seg2', ['اِم + کان', '= امکان'], ['مَ + کان = ......', 'حَ + را + رَت = حرات۔']],
  ['g2_ch5_English_seg3', ['poem (p.58)', 'Children write one line each'], ['poem (p.57)', 'Children think of one line each']],
  ['g2_ch8_English_seg6', ['She gave her pencil to him.', 'BONUS (Activity 2'], ['Share ends in e, so add only -d: shared.']],
  ['g2_ch12_Maths_seg4', [], ['Our book prints 31 at the end of June by mistake; June has 30 days.']],
  ['g2_ch15_Maths_seg3', ['one symbol is one item', '4 of 5 correct'], ['Mastery: all 4 correct']],
];

describe('Full details pages carry the #665 G1-2 round-5 corrections (bd-98tz8t)', () => {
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
