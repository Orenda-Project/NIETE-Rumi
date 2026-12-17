/**
 * bd-az5zk3 — the hosted "Full details" pages for nine G3-5 days carry the q615 fixes (bd-6iuq4z, live on the
 * full plans since 17 Dec), not the old plan text. Red first: on origin/sandbox every page below failed.
 * Quotes come from q615's fix list (its workbench/fix_lines.json), two per side per day.
 */

const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', '..', 'portal', 'public', 'v9h-b17a6a909a0664e9');
const page = (stem) => fs.readFileSync(path.join(DIR, stem.split('_').slice(0, 2).join('_'), `${stem}.v9.html`), 'utf8');

const DAYS = [
  ['g3_ch6_English_seg9', ['First ask the class:', '(Expected answers:'],
    ['First play the p.74 Who, What, Where Gam', 'one field at a time. WHO is invited? Our']],
  ['g3_ch14_Urdu_seg1', ['ایک ایک جملہ کاپی میں لکھیں؛ ہر جملے میں', 'سب سے پہلے چھپ جاتا ہے'],
    ['ایک ایک جملہ کاپی میں لکھیں۔', 'چھپنے کی ایسی جگہ ڈھونڈتا ہے جہاں کوئی ن']],
  ['g3_ch14_Maths_seg1', ['The book says: all these shapes with mor'],
    ['All these shapes are polygons: closed sh', 'Left to right: pentagon, hexagon, octago']],
  ['g4_ch8_Urdu_seg2', ['صفحہ ۶۵ کا پورا متن خود تنہا بلند آواز س', 'اب باری باری خود صفحہ ۶۵ کا پورا متن بلن'],
    ['اگلا، نیا متن (صفحہ ۶۵ کے آخری پیراگراف', 'اس کے بعد استاد صفحہ ۶۶ کے پاز-باکس کا س']],
  ['g4_ch7_Maths_seg3', ['Babloo wants to share s stickers equally', 'Ahmed writes a full EQUATION'],
    ['Ayesha shares t toffees equally among he', 'Write a full EQUATION']],
  ['g5_ch7_English_seg2', ['Draw how you think the blade might have', 'Draw the pencil-shaped blade, thin near'],
    ['Draw what you think the blade might have', 'Draw the pencil-shaped instrument, thin']],
  ['g5_ch9_Urdu_seg1', ['وہ راہ گیر گاڑی کے اندر بیٹھ کر تیزی سے', 'کاپی میں گھر پر مشق ۱ کے کسی بھی دو الفا'],
    ['راہ گیر نے گھر کے اندر بیٹھ کر کھانا پکا', 'کاپی میں گھر پر مشق ۱ کے باقی چار الفاظ']],
  ['g5_ch6_Maths_seg2', ['Pupils may multiply only the denominator', 'worth ten times less than the one before'],
    ['We cannot just look at 7/20 and 0.4, so', '0.4 and 8/20 (simplified: 2/5),']],
  ['g5_ch5_Science_seg3', ['Before class, set out the two boxes.', 'Halfway check · minute 11.'],
    ['Before class, set out the two boxes, and', 's p.118 caption says']],
];

describe('Full details pages carry the q615 G3-5 fixes (bd-az5zk3)', () => {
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
