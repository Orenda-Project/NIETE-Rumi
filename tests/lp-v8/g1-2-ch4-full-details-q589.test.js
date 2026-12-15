/**
 * bd-fd7nwl — the hosted "Full details" pages behind six G1-2 ch4 phone cards carry the #589 rewrites
 * (bd-g91fy8), not the old plan text. Red first: on origin/sandbox every page below failed.
 * Quotes are #589's fault markers (its workbench/expect589.json), a few per day.
 */

const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', '..', 'portal', 'public', 'v9h-b17a6a909a0664e9');
const page = (stem) => fs.readFileSync(path.join(DIR, stem.split('_').slice(0, 2).join('_'), `${stem}.v9.html`), 'utf8');

const DAYS = [
  ['g2_ch4_English_seg2', ['-ook', '_ook'], ['sunny', 'pink']],
  ['g2_ch4_Urdu_seg6', ['بسنت', 'پتنگ', 'کِرکٹ'], ['لیپ ٹاپ', 'عید الفطر']],
  ['g1_ch4_Urdu_seg4', ['ایک لکیر', 'روانی شمار'], ['تین تک رکیں', 'بے ترتیب']],
  ['g1_ch4_English_seg2', ['Before you write', 'Partner A reads'], ['Before you clap']],
  ['g1_ch4_Islamiat_seg3', ['سوال ۲ کے دونوں جواب کاپی میں لکھو'], ['الحمدللہ', 'زبانی']],
  ['g2_ch4_Islamiat_seg7', ['بڑوں کا ادب کرنے کا ایک فائدہ لکھو'], ['دو فائدے بتائیں']],
];

describe('Full details pages carry the #589 G1-2 ch4 rewrites (bd-fd7nwl)', () => {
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
