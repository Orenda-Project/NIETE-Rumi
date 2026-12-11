// bd-zf49au.7: pedagogy pass on the Urdu G3 A/B and G4-5 fixed sets.
// Pins the panel's teacher-script wording, the comprehension questions that
// test the passage (not opinion), and the R3 word swaps, with the passage
// numbers still consistent with the script.
const fs = require('fs');
const path = require('path');
const { r3ReuseProblems } = require('../../bot/shared/services/assessment/fln-set-check.rules');

const ROOT = path.join(__dirname, '../../bot/shared/data/fln-placement');
const load = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'ur', f), 'utf8'));
const files = { g3: load('g3.json'), g45: load('g4-5.json') };
const all = [...files.g3.sets, ...files.g45.sets];
const byId = (id) => all.find((s) => s.id === id);
const content = (id) => byId(id).examJson._oral.content;
const r3 = (id) => content(id)[2].items.map((i) => i.ask);
const tokens = (s) => s.trim().split(/\s+/).filter(Boolean);

describe('teacher script (all Urdu sets)', () => {
  test.each(all.map((s) => [s.id, s]))('%s carries the panel wording', (_id, s) => {
    const t = s.examJson._oral.teacher_script;
    expect(t).toContain('(جماعت ۱ اور ۲ میں ایک، جماعت ۳ سے ۵ میں دو)');
    expect(t).not.toContain('چھوٹے جملے میں ایک');
    expect(t).toContain('یہ ایک چھوٹی سی تحریر ہے۔');
    expect(t).not.toContain('چھوٹی کہانی');
    expect(t).not.toContain('"ب" لکھیں');
    expect(t).not.toContain('"ب" والے');
    expect(t).toContain('"دوبارہ" لکھیں');
    expect(t).not.toMatch(/تقریبا(?!ً)/);
    expect(t).toContain('بورڈ پر جانچ کی شیٹ کا کوئی لفظ کبھی نہ لکھیں۔');
  });
});

describe('comprehension tests the passage, not opinion', () => {
  test.each(['ur-g3-m1-A', 'ur-g3-m1-B'])('%s has no "اگر آپ" question', (id) => {
    for (const it of content(id)[0].items) expect(it.ask.startsWith('اگر آپ')).toBe(false);
  });
  test('g3-A Q5 asks why the aunt came', () => {
    const q = content('ur-g3-m1-A')[0].items[4];
    expect(q.ask).toBe('خالہ رابعہ کے گھر کیوں آئیں؟');
    expect(q.accept).toContain('اپنا گمشدہ چوزہ لینے');
    expect(q.rule).toBeUndefined();
  });
  test('g3-A Q4 accepts the shivering answer', () => {
    expect(content('ur-g3-m1-A')[0].items[3].accept).toContain('سردی سے کانپ رہا تھا');
  });
  test('g3-B Q5 asks what the friend did next', () => {
    const q = content('ur-g3-m1-B')[0].items[4];
    expect(q.ask).toBe('اگلے دن دوست نے عمران کے لیے کیا کیا؟');
    expect(q.rule).toBeUndefined();
  });
  test('g45-B Q2 is answerable from the passage', () => {
    const q = content('ur-g4-5-m1-B')[0].items[1];
    expect(q.ask).toBe('بہنے والا پانی کہاں چلا جاتا ہے؟');
    expect(q.accept).toContain('نالی میں');
  });
});

describe('passage and R2 sentence fixes', () => {
  test('g3-B passage drops گرم روٹی and the practice line is new', () => {
    expect(content('ur-g3-m1-B')[0].script).not.toContain('گرم روٹی');
    expect(content('ur-g3-m1-B')[1].practice).toBe('نانا جان نے صحن میں ایک نیا پودا لگایا۔');
  });
  test('g45-A passage uses کوڑے دان and R2[0] is the cricket line', () => {
    expect(content('ur-g4-5-m1-A')[0].script).toContain('کوڑے دان میں ڈالے');
    const it = content('ur-g4-5-m1-A')[1].items[0];
    expect(it.ask).toBe('ہمارے گاؤں کے سب بچے ہر شام اکٹھے کرکٹ کھیلتے ہیں۔');
    expect(it.answer).toBe(it.ask);
  });
  test('g45-D R2 drops the fever line for the well line', () => {
    const asks = content('ur-g4-5-m2-D')[1].items.map((i) => i.ask);
    expect(asks.join(' ')).not.toContain('تیز بخار');
    expect(asks).toContain('ہمارے محلے کی مسجد کے پاس ایک پرانا کنواں ہے۔');
  });
});

describe('R3 word swaps', () => {
  test('g3-A swaps آلودگی for پرندہ', () => {
    expect(r3('ur-g3-m1-A')).toContain('پرندہ');
    expect(r3('ur-g3-m1-A')).not.toContain('آلودگی');
  });
  test('g3-B swaps قانون for بازار', () => {
    expect(r3('ur-g3-m1-B')).toContain('بازار');
    expect(r3('ur-g3-m1-B')).not.toContain('قانون');
  });
  test('g45 A and B trade the abstract words', () => {
    expect(r3('ur-g4-5-m1-A')).toEqual(expect.arrayContaining(['میدان', 'جہاز']));
    expect(r3('ur-g4-5-m1-B')).toEqual(expect.arrayContaining(['نصیحت', 'حفاظت']));
  });
  test.each(all.map((s) => [s.id]))('%s R3 items read ask === answer', (id) => {
    for (const it of content(id)[2].items) expect(it.answer).toBe(it.ask);
  });
});

describe('cross-set consistency', () => {
  test.each(all.map((s) => [s.id]))('%s has no R3 word reused in R1/R2', (id) => {
    expect(r3ReuseProblems(content(id))).toEqual([]);
  });
  test.each(all.map((s) => [s.id]))('%s passage numbers match its script', (id) => {
    const p = content(id)[0];
    const n = tokens(p.script).length;
    expect(p.n).toBe(n);
    expect(p.pass).toBe(Math.ceil(0.8 * n));
    expect(p.stop).toBe(n - p.pass + 1);
    expect(p.first_n).toBe(tokens(p.script.split('\n')[0]).length);
  });
  test.each(['ur-g3-m1-B', 'ur-g3-m2-D', 'ur-g4-5-m1-B', 'ur-g4-5-m2-D'])(
    '%s flags the letters as pending the FDE image check', (id) => {
      expect(byId(id).review.open.join(' ')).toMatch(/FDE/);
    });
});
