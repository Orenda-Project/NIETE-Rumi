'use strict';
/**
 * Grades 1-2 quiz language (bd-ek4vxb.6). A six-year-old reads no grammar jargon, and an English word inside Urdu is a
 * quoted atom the child is learning, never loose English prose. Every English run in an Urdu question is set in a
 * left-to-right isolate (language-protocol §9.2). Fixtures are the lp_v8 items the practice door had to filter out.
 */
const Y = require('../../shared/services/quiz/transcript-quiz-young-class');

const LRI = '⁦';
const PDI = '⁩';
const q = (o = {}) => ({ question: 'بلی کون سا جانور ہے؟', options: ['پالتو', 'جنگلی', 'پرندہ'], correct_index: 0,
  explanation: 'بلی گھر میں رہتی ہے۔', option_feedback: { correct: 'بلی گھر میں رہتی ہے۔', wrong: { 1: 'نہیں', 2: 'نہیں' } }, ...o });

describe('isYoungClass', () => {
  test.each([['1', true], ['2', true], ['1-2', true], ['Grade 1', true], ['KG', true], ['prep', true],
    ['3', false], ['1-5', false], ['3-5', false], ['', false], [null, false], [undefined, false]])('%s → %s', (g, want) => {
    expect(Y.isYoungClass(g)).toBe(want);
  });
});

describe('looseEnglish: English set loose inside Urdu', () => {
  test('an English phrase inside an Urdu sentence is loose, quoted or not', () => {
    expect(Y.looseEnglish('اگر پنکی پوچھے «کیا do you like doing?» تو کیا جواب دیا جائے گا؟')).toBe('do you like doing?');
    expect(Y.looseEnglish('بچہ کہتا ہے what is your name اور مسکراتا ہے۔')).toBe('what is your name');
    expect(Y.looseEnglish('بچہ پوچھتا ہے Ready? پھر بیٹھ جاتا ہے۔')).toBe('Ready?');
  });
  test('a term of record (one or two English words) stays in line and is not loose (§9.5)', () => {
    expect(Y.looseEnglish('یہ cat ہے۔')).toBeNull();
    expect(Y.looseEnglish('ایک proper fraction میں numerator چھوٹا ہوتا ہے۔')).toBeNull();
  });
  test('a quoted English atom with no Urdu inside its quotes is not loose', () => {
    expect(Y.looseEnglish('کون سا لفظ «cat» کے ساتھ آتا ہے؟')).toBeNull();
    expect(Y.looseEnglish('پنکی پوچھتی ہے: "What do you like doing?" تم کیا کہو گے؟')).toBeNull();
    expect(Y.looseEnglish('‏«I like to ___۔»')).toBeNull();
  });
  test('maths, an isolated run and a line with no Urdu are not loose', () => {
    expect(Y.looseEnglish('$x + 2$ کتنا ہے؟')).toBeNull();
    expect(Y.looseEnglish(`یہ ${LRI}cat${PDI} ہے۔`)).toBeNull();
    expect(Y.looseEnglish('What do you like doing?')).toBeNull();
    expect(Y.looseEnglish('')).toBeNull();
    expect(Y.looseEnglish(null)).toBeNull();
  });
});

describe('youngClassErrors', () => {
  test('G1 Urdu: loose English is named on its question', () => {
    const errs = Y.youngClassErrors(q({ question: 'اگر پنکی پوچھے «کیا do you like doing?» تو کیا جواب دیا جائے گا؟' }), 2, { language: 'ur', gradeBand: '1' });
    expect(errs).toHaveLength(1);
    expect(errs[0]).toMatch(/^q2: URDU_LOOSE_ENGLISH\b/);
    expect(errs[0]).toContain('do you like doing?');
  });
  test('G1-2, any language: grammar jargon in any child field is named', () => {
    expect(Y.youngClassErrors(q({ options: ['پڑھنے سے پہلے ایک معقول خیال', 'x', 'y'] }), 0, { language: 'ur', gradeBand: '2' })[0]).toMatch(/^q0: YOUNG_JARGON\b.*معقول/);
    expect(Y.youngClassErrors({ question: 'Which is a linking verb?', options: ['is', 'run', 'cat'], explanation: 'x', option_feedback: { correct: 'x', wrong: {} } }, 1, { language: 'en', gradeBand: '1' })[0]).toMatch(/^q1: YOUNG_JARGON\b.*linking verb/i);
    expect(Y.youngClassErrors(q({ option_feedback: { correct: 'Big has one syllable.', wrong: {} } }), 0, { language: 'en', gradeBand: '1' })[0]).toMatch(/YOUNG_JARGON.*syllable/i);
  });
  test('G3-5 and clean G1 questions raise nothing', () => {
    expect(Y.youngClassErrors(q({ question: 'یہ cat ہے؟ superlative' }), 0, { language: 'ur', gradeBand: '4' })).toEqual([]);
    expect(Y.youngClassErrors(q(), 0, { language: 'ur', gradeBand: '1' })).toEqual([]);
    expect(Y.youngClassErrors(q({ question: 'کون سا لفظ «cat» کے ساتھ آتا ہے؟' }), 0, { language: 'ur', gradeBand: '1' })).toEqual([]);
  });
  test('English quizzes are never checked for loose English', () => {
    expect(Y.youngClassErrors(q({ question: 'بچہ کہتا ہے what is your name اور مسکراتا ہے۔' }), 0, { language: 'en', gradeBand: '1' })).toEqual([]);
  });
});

describe('isolateLatin: each English run inside Urdu sits in an LRI…PDI isolate', () => {
  test('wraps a run, its own punctuation inside', () => {
    expect(Y.isolateLatin('پنکی پوچھتی ہے: "What do you like doing?" تم کیا کہو گے؟'))
      .toBe(`پنکی پوچھتی ہے: "${LRI}What do you like doing?${PDI}" تم کیا کہو گے؟`);
    expect(Y.isolateLatin('ایک proper fraction میں')).toBe(`ایک ${LRI}proper fraction${PDI} میں`);
  });
  test('leaves maths and already-isolated runs alone, and is idempotent', () => {
    expect(Y.isolateLatin('$x + 2$ کتنا ہے؟')).toBe('$x + 2$ کتنا ہے؟');
    expect(Y.isolateLatin('\\(x\\) کتنا ہے؟')).toBe('\\(x\\) کتنا ہے؟');
    const once = Y.isolateLatin('یہ cat ہے اور dog بھی، $y$ بھی۔');
    expect(once).toBe(`یہ ${LRI}cat${PDI} ہے اور ${LRI}dog${PDI} بھی، $y$ بھی۔`);
    expect(Y.isolateLatin(once)).toBe(once);
  });
  test('a line with no Urdu, and non-strings, pass through', () => {
    expect(Y.isolateLatin('What do you like?')).toBe('What do you like?');
    expect(Y.isolateLatin(null)).toBeNull();
    expect(Y.isolateLatin(5)).toBe(5);
  });
  test('isolateQuestion covers every child field and nothing else', () => {
    const out = Y.isolateQuestion(q({ question: 'یہ cat ہے؟', options: ['cat', 'یہ dog', 'بلی'], explanation: 'یہ cat ہے۔',
      option_feedback: { correct: 'ہاں cat', wrong: { 1: 'یہ dog ہے', 2: 'نہیں' } }, selected_because: 'یہ cat ہے' }));
    expect(out.question).toBe(`یہ ${LRI}cat${PDI} ہے؟`);
    expect(out.options).toEqual(['cat', `یہ ${LRI}dog${PDI}`, 'بلی']);
    expect(out.explanation).toBe(`یہ ${LRI}cat${PDI} ہے۔`);
    expect(out.option_feedback).toEqual({ correct: `ہاں ${LRI}cat${PDI}`, wrong: { 1: `یہ ${LRI}dog${PDI} ہے`, 2: 'نہیں' } });
    expect(out.selected_because).toBe('یہ cat ہے');
  });
  test('isolateRows isolates the child columns of stored Urdu rows and returns any other language untouched', () => {
    const row = { quiz_id: 'x', question_text: 'یہ cat ہے؟', option_a: 'cat', option_b: 'یہ dog', option_c: 'بلی', option_d: 'یہ fish',
      correct_option: 'A', explanation: 'یہ cat ہے۔', misconception_feedback: 'یہ dog ہے', external_id: 'tq:x:S1:1',
      option_feedback: { correct: 'ہاں cat', wrong: { 1: 'یہ dog ہے' } }, media: { selected_because: 'یہ cat ہے' } };
    const [out] = Y.isolateRows([row], 'ur');
    expect(out.question_text).toBe(`یہ ${LRI}cat${PDI} ہے؟`);
    expect([out.option_a, out.option_b, out.option_c, out.option_d]).toEqual(['cat', `یہ ${LRI}dog${PDI}`, 'بلی', `یہ ${LRI}fish${PDI}`]);
    expect(out.explanation).toBe(`یہ ${LRI}cat${PDI} ہے۔`);
    expect(out.misconception_feedback).toBe(`یہ ${LRI}dog${PDI} ہے`);
    expect(out.option_feedback).toEqual({ correct: `ہاں ${LRI}cat${PDI}`, wrong: { 1: `یہ ${LRI}dog${PDI} ہے` } });
    expect(out.media).toBe(row.media);
    expect(out.external_id).toBe(row.external_id);
    expect(out).not.toHaveProperty('option_e');
    const three = { ...row }; delete three.option_d;
    expect(Y.isolateRows([three], 'ur')[0]).not.toHaveProperty('option_d');
    const rows = [row];
    expect(Y.isolateRows(rows, 'en')).toBe(rows);
    expect(Y.isolateRows(rows, undefined)).toBe(rows);
  });
  test('stripIsolates undoes it on the child fields', () => {
    const src = q({ question: 'یہ cat ہے؟', options: ['یہ dog', 'a', 'b'] });
    expect(Y.stripIsolates(Y.isolateQuestion(src))).toEqual(src);
  });
});

describe('youngClassRule', () => {
  test('names the jargon ban and the quoted-atom rule', () => {
    const r = Y.youngClassRule();
    expect(r).toMatch(/GRADES 1-2/);
    expect(r).toMatch(/linking verb/);
    expect(r).toMatch(/«cat»/);
  });
});
