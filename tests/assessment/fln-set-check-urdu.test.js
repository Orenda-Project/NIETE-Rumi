/**
 * TASK-399 (bd-zf49au): the Urdu text rules of fln-set-check (SPEC-urdu-text U1-U6, SPEC-numeracy F5a).
 * Small fixtures only: the shipped data is walked by fln-set-content.test.js.
 */
const U = require('../../bot/shared/services/assessment/fln-set-check.urdu');

const codes = (s, o) => U.urduProblems(s, o).map((p) => p.split(':')[0]);

describe('urduProblems: shipped text must already be clean (U6)', () => {
  test('clean Urdu passes', () => {
    expect(U.urduProblems('بچہ کتاب پڑھتا ہے')).toEqual([]);
  });
  test.each([
    ['Arabic kaf', 'ك', 'banned-codepoint'],
    ['Arabic yeh', 'ي', 'banned-codepoint'],
    ['alef maksura', 'ى', 'banned-codepoint'],
    ['Arabic heh', 'ه', 'banned-codepoint'],
    ['heh goal with hamza', 'ۀ', 'banned-codepoint'],
    ['teh marbuta', 'ة', 'banned-codepoint'],
  ])('rejects %s', (_n, ch, code) => {
    expect(codes(`با${ch}ر`)).toContain(code);
  });
  test('rejects Arabic-Indic digits, allows Urdu digits', () => {
    expect(codes('٣٤')).toContain('arabic-indic-digit');
    expect(U.urduProblems('۳۴')).toEqual([]);
  });
  test('rejects every diacritic', () => {
    for (const d of ['ً', 'ِ', 'ُ', 'ّ', 'ٰ', 'ٟ']) expect(codes(`ک${d}تاب`)).toContain('diacritic');
  });
  test('rejects ZWNJ and ZWJ, decomposed alef madda and decomposed hamza', () => {
    expect(codes('کتا‌ب')).toContain('joiner');
    expect(codes('کتا‍ب')).toContain('joiner');
    expect(codes('آم')).toContain('decomposed-madda');
    expect(codes('یٔ')).toContain('decomposed-hamza');
  });
  test('izafat hamza is banned in R1-R3 and lists but can be allowed', () => {
    expect(codes('خانۂ')).toContain('izafat-hamza');
    expect(codes('خانۂ', { izafat: false })).not.toContain('izafat-hamza');
  });
  test('ں only at the end of a word', () => {
    expect(U.urduProblems('ماں میں کہاں')).toEqual([]);
    expect(codes('انگںور')).toContain('medial-noon-ghunna');
    expect(U.urduProblems('انگور')).toEqual([]);
  });
  test('run-on tokens longer than 10 letters, aspirates counting as one', () => {
    expect(codes('کتابکتابکتابک')).toContain('run-on');
    expect(U.letterCount('بھائی')).toBe(4);
    expect(U.urduProblems('پھپھپھپھپھپھ')).toEqual([]); // six aspirates = six letters
  });
  test('a joined compound verb is a run-on', () => {
    expect(codes('اس نے کھالیا')).toContain('run-on-pair');
  });
  test('rejected spelling variants of the U3 table', () => {
    for (const bad of ['کیونکہ', 'کیلئے', 'کے لئے', 'اسلئے', 'انہیں', 'تمہیں', 'تمہارا']) expect(codes(`وہ ${bad} آیا`)).toContain('rejected-spelling');
    for (const ok of ['کیوں کہ', 'کے لیے', 'اس لیے', 'انھیں', 'تمھیں', 'تمھارا']) expect(codes(`وہ ${ok} آیا`)).not.toContain('rejected-spelling');
  });
  test('homograph blocklist, with اس and ان allowed when asked (R1/R2)', () => {
    for (const w of ['ملک', 'علم', 'کل', 'پل', 'دکھ', 'کھلا']) expect(codes(`یہ ${w} ہے`)).toContain('homograph');
    expect(codes('اس کا بھائی')).toContain('homograph');
    expect(codes('اس کا بھائی', { functionWords: true })).not.toContain('homograph');
    expect(U.urduProblems('دل')).toEqual([]);
  });
});

describe('aspirates (U6)', () => {
  test('an R4 aspirate item is exactly one letter plus U+06BE', () => {
    expect(U.isAspirate('بھ')).toBe(true);
    expect(U.isAspirate('بہ')).toBe(false); // gol-he, not do-chashmi
    expect(U.isAspirate('بھھ')).toBe(false);
    expect(U.isAspirate('ھ')).toBe(false);
  });
  test('a gol-he word list carries no U+06BE; an aspirate word list carries one', () => {
    expect(U.golHeListProblems(['کہا', 'یہ', 'شہر'])).toEqual([]);
    expect(U.golHeListProblems(['کہا', 'شھر'])).toHaveLength(1);
    expect(U.aspirateListProblems(['بھائی', 'پھول'])).toEqual([]);
    expect(U.aspirateListProblems(['بہائی'])).toHaveLength(1);
  });
  test('a text token that is a gol-he word spelled with ھ is flagged unless it is a known aspirate word', () => {
    expect(codes('وہ شھر گیا')).toContain('gol-he-as-aspirate');
    expect(codes('وہ کھا لیا')).not.toContain('gol-he-as-aspirate');
  });
});

describe('normalise follows the U6 order', () => {
  test('alef madda folds before diacritics are stripped', () => {
    expect(U.normalise('آم')).toBe(U.normalise('آم'));
  });
  test('Arabic variants, do-chashmi, joiners, digits, spaces', () => {
    expect(U.normalise('كتاب')).toBe(U.normalise('کتاب'));
    expect(U.normalise('بھائی')).toBe(U.normalise('بہائی'));
    expect(U.normalise('ک‌تاب')).toBe(U.normalise('کتاب'));
    expect(U.normalise('٣۴')).toBe('34');
    expect(U.normalise('ا   ب')).toBe('ا ب');
  });
});

describe('exposure', () => {
  test('flags a 4-gram shared with a blocklist after normalisation, and a listed word', () => {
    const block = U.buildBlocklist(['ایک بڑا سا درخت تھا'], ['چاند']);
    expect(U.exposureProblems('وہاں ایک بڑا سا درخت کھڑا', block)).toHaveLength(1);
    expect(U.exposureProblems('آج چاند نکلا', block)).toHaveLength(1);
    expect(U.exposureProblems('بچہ سکول گیا', block)).toEqual([]);
  });
});

describe('Urdu maths paper (SPEC-numeracy F5a)', () => {
  const LRI = '⁦'; const PDI = '⁩';
  test('an isolated expression passes; a bare digit run does not', () => {
    expect(U.mathsBidiProblems(`جمع کریں: ${LRI}۳۴۵ + ۲۷ = ____${PDI}`)).toEqual([]);
    expect(U.mathsBidiProblems('جمع کریں: ۳۴۵ + ۲۷')).toContain('unisolated-digits');
  });
  test('an HTML ltr span counts as an isolate', () => {
    expect(U.mathsBidiProblems('جمع <span dir="ltr">۳۴۵ + ۲۷</span>')).toEqual([]);
  });
  test('Arabic-Indic digits, thousands separators and typed fractions are flagged', () => {
    expect(U.mathsBidiProblems(`${LRI}٣٤${PDI}`)).toContain('arabic-indic-digit');
    expect(U.mathsBidiProblems(`${LRI}۱٬۲۳۴${PDI}`)).toContain('thousands-separator');
    expect(U.mathsBidiProblems(`${LRI}۱,۲۳۴${PDI}`)).toContain('thousands-separator');
    expect(U.mathsBidiProblems(`${LRI}۳/۴${PDI}`)).toContain('typed-fraction');
  });
  test('glossary: textbook terms pass, loan terms are flagged', () => {
    expect(U.mathsTermProblems('اکائی دہائی سینکڑہ ہزار جمع تفریق ضرب تقسیم باقی کسر')).toEqual([]);
    expect(U.mathsTermProblems('پلس کریں')).toEqual(['non-glossary-term:پلس']);
    expect(U.mathsTermProblems('فریکشن لکھیں')).toEqual(['non-glossary-term:فریکشن']);
  });
});
