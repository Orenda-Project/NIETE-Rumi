/**
 * TASK-399 (bd-zf49au), spec 9.8: three more checks in the FLN set validator. Fixtures only (the shipped data
 * runs through them in fln-set-content.test.js).
 *   U2   adjacent letters in an Urdu R4 row, in reading order, must not spell a real word (spec 10.1);
 *   R4   a practice R4 piece shares at most one letter with any form R4 row of its band;
 *   bidi an operator or a blank run next to Urdu digits, outside a U+2066..U+2069 isolate, fails.
 */
const R = require('../../bot/shared/services/assessment/fln-set-check.rules');
const C = require('../../bot/shared/services/assessment/fln-set-check');
const { litSet, mathsSet } = require('./helpers/fln-fixtures');

const has = (probs, code) => probs.some((p) => p.includes(code));
const LRI = '⁦'; const PDI = '⁩';

describe('U2: adjacent letters in an Urdu R4 row', () => {
  test('the word list carries at least the ruling words', () => {
    for (const w of 'تم من کس سن تر رش کش کی جپ نم سب اب تب جب کب دم ہم دن رس بس گم نر پر سر در کر مت تک نک لب رب اس ان پل دل مل چل کل گل'.split(' ')) {
      expect(R.U2_WORDS.has(w)).toBe(true);
    }
  });
  test('the panel words رن and سم are on the list, so a row reading ر then ن fails (bd-zf49au.9)', () => {
    expect(R.U2_WORDS.has('رن')).toBe(true);
    expect(R.U2_WORDS.has('سم')).toBe(true);
    expect(R.r4PairProblems(['ر', 'ن'])).toEqual(['r4-pair-spells-word:رن']);
    expect(R.r4PairProblems(['س', 'م'])).toEqual(['r4-pair-spells-word:سم']);
  });
  test('a pair that spells a word in reading order fails; the reverse order does not (spec 10.1)', () => {
    expect(R.r4PairProblems(['ک', 'ش', 'د'])).toEqual(['r4-pair-spells-word:کش']);
    expect(R.r4PairProblems(['ش', 'ک'])).toEqual(['r4-pair-spells-word:شک']);
    expect(R.r4PairProblems(['ت', 'ک'])).toEqual(['r4-pair-spells-word:تک']);
    expect(R.r4PairProblems(['ک', 'ت'])).toEqual([]);
    expect(R.r4PairProblems(['د', 'ل'])).toEqual(['r4-pair-spells-word:دل']);
    expect(R.r4PairProblems(['ل', 'د'])).toEqual([]);
  });
  test('a row with no word in it passes; non-adjacent letters do not count', () => {
    expect(R.r4PairProblems(['ط', 'ز', 'ی'])).toEqual([]);
    expect(R.r4PairProblems(['ک', 'ط', 'ش'])).toEqual([]);
  });
  test('an aspirate joins as written: بھ then ی spells بھی', () => {
    expect(R.r4PairProblems(['بھ', 'ی'])).toEqual(['r4-pair-spells-word:بھی']);
  });
  test('wired into a placement form (Urdu only) and a practice R4 piece', () => {
    const s = litSet({ lang: 'ur' });
    s.examJson._oral.content[3].items[1].ask = 'د'; s.examJson._oral.content[3].items[2].ask = 'ل';
    const probs = C.literacySetProblems(s, { lang: 'ur', band: 'G1-2' });
    expect(probs).toContain(`set ${s.id} t4 r4-pair-spells-word:دل`);
    const e = litSet({ lang: 'en' });
    e.examJson._oral.content[3].items.forEach((it, i) => { it.ask = i % 2 ? 'n' : 'o'; });
    expect(has(C.literacySetProblems(e, { lang: 'en', band: 'G1-2' }), 'r4-pair')).toBe(false);
    expect(R.practiceR4Problems({ rung: 'R4', child_text: 'ط ز\nت ک' }, { lang: 'ur' })).toEqual(['r4-pair-spells-word:تک']);
    expect(R.practiceR4Problems({ rung: 'R4', child_text: 'ز   ت ک' }, { lang: 'ur' })).toEqual(['r4-pair-spells-word:تک']);
    expect(R.practiceR4Problems({ rung: 'R3', child_text: 'ک ت' }, { lang: 'ur' })).toEqual([]);
  });
});

describe('a practice R4 piece and the form R4 rows of its band', () => {
  const rows = [['ک', 'ش', 'د'], ['ط', 'ز', 'کھ']];
  test('one shared letter is allowed', () => {
    expect(R.practiceR4Problems({ rung: 'R4', child_text: 'ک و گ' }, { formR4Rows: rows })).toEqual([]);
  });
  test('two shared letters with one form row fail, naming the letters', () => {
    expect(R.practiceR4Problems({ rung: 'R4', child_text: 'و ک   ط کھ' }, { formR4Rows: rows }))
      .toEqual(['r4-shares-letters-with-form-row-2:ط کھ']);
  });
  test('wired through checkFile with ctx.formR4Rows; no rows given, no check', () => {
    const pieces = ['R1', 'R2', 'R3', 'R4'].flatMap((r, i) => [1, 2].map((k) => ({
      id: `ur-g3-p-${r}-${k}`, rung: r, group: ['Green', 'Blue', 'Yellow', 'Orange'][i], title: 'کہانی', teacher_note: 'note',
      child_text: r === 'R4' ? 'ط کھ و' : `بچہ ${k} کتاب پڑھتا ہے`, questions: [], review: { checked_by: '', date: '', open: [] },
    })));
    const file = { version: 'fln-v1', lang: 'ur', band: 'G3', pieces };
    expect(has(C.checkFile(file, { lang: 'ur', band: 'G3', formR4Rows: rows }), 'piece ur-g3-p-R4-1 r4-shares-letters-with-form-row-2')).toBe(true);
    expect(has(C.checkFile(file, { lang: 'ur', band: 'G3' }), 'r4-shares')).toBe(false);
  });
});

describe('an operator or blank next to Urdu digits must sit inside an isolate', () => {
  test.each([
    [`${LRI}۵۰۰ + ۶۰ = ____${PDI}`, []],
    [`${LRI}۳۲۴${PDI}\n${LRI}+ ۵۵${PDI}\n____`, []],
    ['خالی جگہ ____ میں لکھیں', []],
    [`${LRI}۵۰۰${PDI} + ${LRI}۶۰${PDI}`, ['operator-outside-isolate:+']],
    [`${LRI}۷${PDI} = ____`, ['operator-outside-isolate:=', 'blank-outside-isolate']],
    ['۸ × ۲', ['operator-outside-isolate:×']],
    [`${LRI}۹${PDI} ÷ ${LRI}۳${PDI}`, ['operator-outside-isolate:÷']],
    [`${LRI}۹${PDI} - ${LRI}۳${PDI}`, ['operator-outside-isolate:-']],
    [`${LRI}۲۰${PDI} ____`, ['blank-outside-isolate']],
    // bd-zf49au.9: only spaces between two bare numbers still flips them in a right-to-left line.
    ['۸ ۲', ['digits-split-outside-isolate']],
    ['سوال ۳: ۴۵ ۶۷ کو جمع کریں', ['digits-split-outside-isolate']],
    [`${LRI}۸ ۲${PDI}`, []],
    ['۸ سیب', []],
    [`${LRI}۵${PDI} < ${LRI}۷${PDI}`, ['operator-outside-isolate:<']],
    ['۹ > ۳', ['operator-outside-isolate:>']],
  ])('%j -> %j', (text, want) => { expect(R.mathsIsolateProblems(text)).toEqual(want); });
  test('wired into an Urdu-digit maths set, not an English one', () => {
    const s = mathsSet({ digits: 'ur' });
    s.examJson.unseen.a.t1[0].question = `${LRI}۱${PDI} + ${LRI}۱${PDI} = ____`;
    const probs = C.mathsSetProblems(s, { grade: 3 });
    expect(probs).toContain(`set ${s.id} item 1 operator-outside-isolate:+`);
    expect(probs).toContain(`set ${s.id} item 1 blank-outside-isolate`);
    expect(has(C.mathsSetProblems(mathsSet({ digits: 'en' }), { grade: 3 }), 'outside-isolate')).toBe(false);
  });
});

describe('spec 9.5: hf_share is not required', () => {
  test('a set with metrics but no hf_share, and a set with no metrics, both pass', () => {
    const a = litSet({ lang: 'ur' }); a.metrics = { words: 9 };
    const b = litSet({ lang: 'ur' }); delete b.metrics;
    expect(C.literacySetProblems(a, { lang: 'ur', band: 'G1-2' })).toEqual([]);
    expect(C.literacySetProblems(b, { lang: 'ur', band: 'G1-2' })).toEqual([]);
  });
});

describe('U2 grid rules on an Urdu R4 row (spec 10.6)', () => {
  test('a row may not open with ا or ب', () => {
    expect(R.r4GridProblems(['ب', 'ک', 'ط'])).toEqual(['r4-starts-with:ب']);
    expect(R.r4GridProblems(['ا', 'ک'])).toEqual(['r4-starts-with:ا']);
    expect(R.r4GridProblems(['ک', 'ب'])).toEqual([]);
  });
  test('two letters of one dot family may not sit side by side, in either order', () => {
    expect(R.r4GridProblems(['ک', 'س', 'ش'])).toEqual(['r4-same-family-adjacent:س ش']);
    expect(R.r4GridProblems(['ش', 'س'])).toEqual(['r4-same-family-adjacent:ش س']);
    expect(R.r4GridProblems(['ج', 'ک', 'چ'])).toEqual([]);
    expect(R.r4GridProblems(['ر', 'ز'])).toEqual(['r4-same-family-adjacent:ر ز']);
  });
  test('an aspirate may not sit next to its own plain letter', () => {
    expect(R.r4GridProblems(['ک', 'کھ'])).toEqual(['r4-aspirate-next-to-own-letter:ک کھ']);
    expect(R.r4GridProblems(['بھ', 'ب'])).toEqual(['r4-aspirate-next-to-own-letter:بھ ب']);
    expect(R.r4GridProblems(['ن', 'کھ', 'بھ'])).toEqual([]);
  });
  test('wired into a placement form, Urdu only', () => {
    const s = litSet({ lang: 'ur' });
    s.examJson._oral.content[3].items[1].ask = 'س'; s.examJson._oral.content[3].items[2].ask = 'ش';
    expect(C.literacySetProblems(s, { lang: 'ur', band: 'G1-2' })).toContain(`set ${s.id} t4 r4-same-family-adjacent:س ش`);
  });
});

describe('Urdu word lists: bare words that need a sentence to read (bd-zf49au.8)', () => {
  const U = require('../../bot/shared/services/assessment/fln-set-check.urdu');
  test('ہنس on a word list is a homograph (laugh / swan); in a passage it is fine', () => {
    const probs = C.wordlistProblems({ test: [], practice: ['ہنس'] }, { lang: 'ur' });
    expect(probs).toContain('word ہنس homograph:ہنس');
    expect(U.urduProblems('وہ ہنس دی۔').filter((p) => p.startsWith('homograph'))).toEqual([]);
  });
  test('توتا is a rejected spelling; طوطا is the standard one', () => {
    expect(U.urduProblems('توتا')).toContain('rejected-spelling:توتا');
    expect(U.urduProblems('طوطا')).toEqual([]);
  });
});

describe('R4: parallel forms in one round share no reading-order pair (bd-zf49au.8)', () => {
  const withRow = (form, row) => { const s = litSet({ form }); s.examJson._oral.content[3].items = row.map((ask) => ({ ask })); return s; };
  test('A and B in round 1 sharing ن ج flag', () => {
    expect(R.r4CrossFormPairProblems([withRow('A', ['ت', 'ن', 'ج']), withRow('B', ['ن', 'ج', 'م'])])).toEqual(['r4-forms-share-pair:A,B:ن ج']);
  });
  test('a reversed pair counts too', () => {
    expect(R.r4CrossFormPairProblems([withRow('A', ['ک', 'د']), withRow('B', ['د', 'ک'])])).toEqual(['r4-forms-share-pair:A,B:ک د']);
  });
  test('forms in different rounds may share', () => {
    expect(R.r4CrossFormPairProblems([withRow('A', ['ک', 'د']), withRow('C', ['ک', 'د'])])).toEqual([]);
  });
  test('no shared pair is clean', () => {
    expect(R.r4CrossFormPairProblems([withRow('A', ['ک', 'د', 'ش']), withRow('B', ['د', 'ش'.replace('ش', 'ن'), 'ک'])])).toEqual([]);
  });
  test('wired into checkFile for Urdu', () => {
    const probs = C.checkFile({ version: 'fln-v1', lang: 'ur', band: 'G1-2', sets: [litSet({ form: 'A' }), litSet({ form: 'B' })] });
    expect(probs.some((p) => p.startsWith('file r4-forms-share-pair:A,B:'))).toBe(true);
  });
});

describe('R4: no two forms of a band share a 4-letter run, any round (bd-zf49au.8)', () => {
  const withRow = (form, row) => { const s = litSet({ form }); s.examJson._oral.content[3].items = row.map((ask) => ({ ask })); return s; };
  test('B and C sharing a 4-letter run across rounds flag', () => {
    expect(R.r4CrossFormRunProblems([withRow('B', ['د', 'چھ', 'ڑھ', 'بھ', 'کھ']), withRow('C', ['م', 'چھ', 'ڑھ', 'بھ', 'کھ'])])).toEqual(['r4-forms-share-run:B,C:چھ ڑھ بھ کھ']);
  });
  test('a 3-letter overlap is clean', () => {
    expect(R.r4CrossFormRunProblems([withRow('A', ['د', 'چھ', 'ڑھ', 'بھ']), withRow('C', ['م', 'چھ', 'ڑھ', 'بھ'])])).toEqual([]);
  });
  test('wired into checkFile for Urdu', () => {
    const sets = [withRow('B', ['د', 'چھ', 'ڑھ', 'بھ', 'کھ']), withRow('C', ['م', 'چھ', 'ڑھ', 'بھ', 'کھ'])];
    const probs = C.checkFile({ version: 'fln-v1', lang: 'ur', band: 'G1-2', sets });
    expect(probs).toContain('file r4-forms-share-run:B,C:چھ ڑھ بھ کھ');
  });
});

describe('R3: an Urdu word-reading item is not already in the same form (bd-zf49au.8)', () => {
  const setWith = (r3) => { const s = litSet({ form: 'A' }); s.examJson._oral.content[2].items = r3.map((ask) => ({ ask })); return s.examJson._oral.content; };
  test('a word from the R1 passage is flagged', () => {
    expect(R.r3ReuseProblems(setWith(['گیند', 'دل']))).toEqual(['r3-word-in-form:گیند']);
  });
  test('a word from an R2 sentence is flagged', () => {
    expect(R.r3ReuseProblems(setWith(['پڑھتا']))).toEqual(['r3-word-in-form:پڑھتا']);
  });
  test('fresh words are clean', () => {
    expect(R.r3ReuseProblems(setWith(['دل', 'آم']))).toEqual([]);
  });
  test('wired into checkFile for Urdu', () => {
    const s = litSet({ form: 'A' }); s.examJson._oral.content[2].items = [{ ask: 'گیند' }];
    const probs = C.checkFile({ version: 'fln-v1', lang: 'ur', band: 'G1-2', sets: [s] });
    expect(probs.some((p) => p.includes('r3-word-in-form:گیند'))).toBe(true);
  });
});
