/**
 * bd-ehz254.22 — a G1-5 own plan about road signs was refused as a board use (OWN_NEEDS_BOARD) three times on prod,
 * 30 Nov (niete-logs): the plan named the signs in the book's lesson, "ہدایتی بورڈ" (instruction board),
 * "ٹریفک، ہدایتی بورڈ" and "ہدایت دینے والے بورڈ", not her classroom board. bd-snkn32.77 exempted the English
 * "sign board"; the Urdu words for the same thing had no exemption. A real board use on the same line still refuses.
 */
const { checkK5Rewrite } = require('../../bot/shared/services/lp-k5-own');

const script = (say) => ({
  goal: 'Name the road signs.',
  meta: { day: 1 },
  hook: { warmUp: { teacherAsks: 'What signs do you see on the road?' } },
  iDo: { steps: [{ n: 1, say }] },
  weDo: { action: 'Point to each sign on page 4.' },
  youDo: { action: 'Each child draws one sign alone.' },
  wrap: { exitOptions: [{ prompt: 'Name one sign.' }] },
});
const reasons = (say) =>
  checkK5Rewrite(script('Look at page 4.'), script(say), { resources: ['textbook'] }).join('; ');

// The three refused lines from prod (30 Nov 11:27Z, 13:28Z, 13:30Z), then the same idea in other common words.
const SIGNS = [
  'کتاب کے صفحے پر یہ الفاظ دیکھیں: شامل ہونا، پُر اعتماد، ٹریفک، ہدایتی بورڈ۔ میں آہستہ پڑھوں، ساتھ دہرائیں۔',
  'تصویر میں ہدایتی بورڈ دکھائیں اور پوچھیں یہ کیا بتاتا ہے۔',
  'ایسی ہدایت دینے والے بورڈ جن کی پابندی لازمی ہے، کتاب کی تصویر میں دکھائیں۔',
  'سڑک کے بورڈ پر بنی تصویر کا مطلب بتائیں۔',
  'ٹریفک بورڈ کی تصویر صفحہ ۴ پر دیکھیں۔',
  'سائن بورڈ اور نوٹس بورڈ میں فرق پوچھیں۔',
  'انتباہی بورڈ کا رنگ کون سا ہوتا ہے؟',
  'ہدایات دینے والے بورڈز کتاب میں گنیں۔',
];
const REAL = [
  'ہدایتی بورڈ کی تصویر دکھائیں، پھر بورڈ پر لکھیں۔',
  'ٹریفک کے اشارے بورڈ پر بنائیں۔',
  'بورڈ پر لکھیں۔',
];

describe('board gate, no board: an Urdu road or notice sign is not her board', () => {
  it.each(SIGNS)('passes "%s"', (say) => expect(reasons(say)).toBe(''));
});

describe('board gate, no board: a real board use beside a sign still refuses', () => {
  it.each(REAL)('refuses "%s"', (say) => expect(reasons(say)).toMatch(/uses a board she does not have/));
});
