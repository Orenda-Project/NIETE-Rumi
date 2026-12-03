'use strict';
/**
 * Grades 1-2 quiz language, wired through the pipeline (bd-ek4vxb.6). The rule lives in
 * transcript-quiz-young-class.js; this suite pins where it is used:
 *   1. the shared question contract (author + rewrite) states the Grade 1-2 rule, only for Grades 1-2;
 *   2. the validator names jargon (any language) and loose English inside Urdu (Urdu only) on its question;
 *   3. the validator reads and returns text as authored (isolates stripped on entry); every English run in an
 *      Urdu quiz's stored child columns is set in an LRI…PDI isolate once, at the insert;
 *   4. both faults are repaired in place and never cost a question or the quiz.
 * Lesson-plan fixtures: the lp_v8 G1-2 items the practice door had to filter out.
 */
jest.mock('../../bot/shared/config/supabase', () => ({ from: jest.fn() }));
jest.mock('../../bot/shared/services/whatsapp.service', () => ({
  sendMessage: jest.fn().mockResolvedValue(true), sendDocument: jest.fn().mockResolvedValue(true),
  sendInteractiveButtons: jest.fn().mockResolvedValue(true), sendInteractiveMessage: jest.fn().mockResolvedValue(true),
  sendImageWithButtons: jest.fn().mockResolvedValue(true), sendTextReturningId: jest.fn().mockResolvedValue('m1'),
}));
jest.mock('../../bot/shared/services/queue/sqs-queue.service', () => ({ queueJob: jest.fn().mockResolvedValue('mid') }));
jest.mock('../../bot/shared/services/quiz/video-quiz-share.service', () => ({
  mintCode: jest.fn().mockResolvedValue({ id: 'sc-1', code: 'ABC234', teacherName: 'A B', topic: 'x' }),
  botNumber: jest.fn().mockReturnValue('920000000000'),
}));
jest.mock('../../bot/shared/utils/html-to-pdf', () => ({ htmlToPdf: jest.fn().mockResolvedValue(Buffer.from('%PDF-1.4 fake')) }));
jest.mock('../../bot/shared/storage/r2', () => ({
  uploadBuffer: jest.fn().mockResolvedValue('https://r2/x'), downloadFromR2: jest.fn(),
}));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn() }));
jest.mock('../../bot/shared/utils/structured-logger', () => ({ logEvent: jest.fn() }));
const mockCreate = jest.fn();
jest.mock('../../bot/shared/services/llm-client', () => ({
  getClientForModel: (model) => ({ client: { chat: { completions: { create: (...a) => mockCreate(...a) } } }, model }),
}));

const Gen = require('../../bot/shared/services/quiz/transcript-quiz-generate.service');
const Rewrite = require('../../bot/shared/services/quiz/transcript-quiz-rewrite');
const { validate } = require('../../bot/shared/services/quiz/transcript-quiz-validator');
const { questionContract } = require('../../bot/shared/services/quiz/transcript-quiz-contract');
const { buildAuthorPrompt } = require('../../bot/shared/services/quiz/transcript-quiz-author.service');
const YoungClass = require('../../bot/shared/services/quiz/transcript-quiz-young-class');

const LRI = '⁦';
const PDI = '⁩';
const QID = '66666666-6666-4666-8666-666666666666';

// ── 1. the staging item, in a fractions quiz ────────────────────────────────
const FR_DIGEST = {
  topic: 'Proper and improper fractions', topic_as_taught: 'Proper fraction', subject: 'maths', grade_band: '3-5',
  slos: [
    { id: 'S1', statement: 'name the numerator and the denominator of a fraction', statement_en: 'name the numerator and the denominator of a fraction', taught_level: 'recall' },
    { id: 'S2', statement: 'tell a proper fraction from an improper fraction', statement_en: 'tell a proper fraction from an improper fraction', taught_level: 'understand' },
  ],
  key_terms: [{ term: 'numerator' }, { term: 'denominator' }, { term: 'proper fraction' }, { term: 'improper fraction' }, { term: 'mixed fraction' }],
};
const FR_CTX = {
  language: 'ur', subject: 'maths', digest: FR_DIGEST, nExpected: 8, gradeBand: '3-5',
  lessonSummary: 'آج کے سبق میں numerator، denominator اور proper اور improper fractions کا فرق سکھایا گیا۔',
};
const F = (a, b) => `$\\frac{${a}}{${b}}$`;
const fq = (o) => ({
  slo_id: 'S1', level: 'recall', correct_index: 0,
  selected_because: 'سبق میں numerator اور denominator کے نام دہرائے گئے',
  distractor_misconceptions: { 1: 'اوپر اور نیچے کے عدد کو الٹ سمجھنا', 2: 'پوری چیز کو fraction سمجھنا' },
  ...o,
});
const STAGING_ITEM = fq({
  slo_id: 'S2', level: 'understand', question: 'ایک fraction کب proper fraction کہلاتی ہے؟',
  options: ['جب numerator denominator سے چھوٹا ہو', 'جب numerator اور denominator برابر ہوں', 'جب numerator denominator سے بڑا ہو'],
  explanation: 'proper fraction میں اوپر والا عدد نیچے والے سے چھوٹا ہوتا ہے۔',
  option_feedback: { correct: 'بالکل ٹھیک! اوپر والا عدد چھوٹا ہو تو fraction proper ہوتی ہے۔', wrong: { 1: 'برابر ہوں تو fraction ایک کے برابر ہوتی ہے۔', 2: 'اوپر والا عدد بڑا ہو تو وہ improper fraction ہے۔' } },
});
const REPAIRED_ITEM = {
  ...STAGING_ITEM,
  options: ['جب numerator کی قیمت denominator سے کم ہو', 'جب numerator اور denominator برابر ہوں', 'جب numerator کی قیمت denominator سے زیادہ ہو'],
};
function fractions() {
  return [
    fq({ question: `${F(3, 4)} میں لکیر کے اوپر والے عدد کو کیا کہتے ہیں؟`, options: ['numerator', 'denominator', 'mixed fraction'],
      explanation: 'لکیر کے اوپر والا عدد numerator ہے۔',
      option_feedback: { correct: 'بالکل درست! اوپر والا عدد numerator ہے۔', wrong: { 1: 'denominator لکیر کے نیچے ہوتا ہے۔', 2: 'mixed fraction میں پورا عدد بھی ہوتا ہے۔' } } }),
    fq({ question: `${F(3, 4)} میں لکیر کے نیچے والے عدد کو کیا کہتے ہیں؟`, options: ['denominator', 'numerator', 'mixed fraction'],
      explanation: 'لکیر کے نیچے والا عدد denominator ہے۔',
      option_feedback: { correct: 'شاباش! نیچے والا عدد denominator ہے۔', wrong: { 1: 'numerator لکیر کے اوپر ہوتا ہے۔', 2: 'یہاں کوئی پورا عدد نہیں ہے۔' } } }),
    fq({ slo_id: 'S2', level: 'understand', question: 'ان میں سے کون سی proper fraction ہے؟', options: [F(2, 5), F(7, 4), F(5, 5)],
      explanation: 'proper fraction میں اوپر والا عدد نیچے والے سے چھوٹا ہوتا ہے۔',
      option_feedback: { correct: 'بہت خوب! 2 چھوٹا ہے 5 سے۔', wrong: { 1: 'یہ improper fraction ہے کیونکہ 7 بڑا ہے 4 سے۔', 2: 'یہاں دونوں عدد برابر ہیں۔' } } }),
    fq({ slo_id: 'S2', level: 'understand', question: `${F(9, 4)} کس قسم کی fraction ہے؟`, options: ['improper fraction', 'proper fraction', 'دونوں میں سے کوئی نہیں'],
      explanation: 'اوپر والا عدد 9 نیچے والے عدد 4 سے بڑا ہے، اس لیے یہ improper fraction ہے۔',
      option_feedback: { correct: 'درست! 9 بڑا ہے 4 سے۔', wrong: { 1: 'proper fraction میں اوپر والا عدد چھوٹا ہوتا ہے۔', 2: 'ہر fraction کی ایک قسم ہوتی ہے۔' } } }),
    STAGING_ITEM,
    fq({ slo_id: 'S2', level: 'understand', question: `${F(5, 3)} کو کس قسم کی fraction کہا جاتا ہے؟`, options: ['improper fraction', 'proper fraction', 'mixed fraction'],
      explanation: '5 بڑا ہے 3 سے، اس لیے یہ improper fraction ہے۔',
      option_feedback: { correct: 'شاباش! یہ improper fraction ہے۔', wrong: { 1: 'proper fraction میں اوپر والا عدد چھوٹا ہوتا ہے۔', 2: 'mixed fraction میں ایک پورا عدد بھی لکھا ہوتا ہے۔' } } }),
    fq({ question: `${F(2, 7)} کا denominator کون سا عدد ہے؟`, options: ['7', '2', '9'],
      explanation: 'نیچے والا عدد 7 ہے، یہی denominator ہے۔',
      option_feedback: { correct: 'درست! نیچے والا عدد 7 ہے۔', wrong: { 1: '2 تو اوپر ہے۔', 2: 'دونوں عدد جمع نہیں کرتے۔' } } }),
    fq({ slo_id: 'S2', level: 'understand', question: 'کس fraction میں اوپر والا عدد نیچے والے سے بڑا ہوتا ہے؟', options: ['improper fraction', 'proper fraction', 'ہر fraction میں'],
      explanation: 'improper fraction میں اوپر والا عدد بڑا یا برابر ہوتا ہے۔',
      option_feedback: { correct: 'بہت اچھے! یہ improper fraction ہے۔', wrong: { 1: 'proper fraction میں اوپر والا عدد چھوٹا ہوتا ہے۔', 2: 'ہر fraction ایسی نہیں ہوتی۔' } } }),
  ];
}
const G1 = { ...FR_CTX, gradeBand: '1', digest: { ...FR_DIGEST, grade_band: '1' } };
const young = (errs) => errs.filter((e) => /YOUNG_JARGON|URDU_LOOSE_ENGLISH/.test(e));
// The repaired fractions quiz: no two English terms side by side, so only our codes can show.
const clean = () => { const qs = fractions(); qs[4] = REPAIRED_ITEM; return qs; };
const LOOSE = 'اگر پنکی پوچھے «کیا do you like doing?» تو کیا جواب دیا جائے گا؟';

describe('1 — the shared contract', () => {
  test('Grades 1-2 get the rule; Grade 4 and no band do not', () => {
    expect(questionContract({ gradeBand: '1' })).toContain('GRADES 1-2');
    expect(questionContract({ gradeBand: '2' })).toContain('«cat»');
    expect(questionContract({ gradeBand: '4' })).not.toContain('GRADES 1-2');
    expect(questionContract({})).not.toContain('GRADES 1-2');
  });
  test('the author prompt carries it for a Grade 1 quiz', () => {
    expect(buildAuthorPrompt({ digest: G1.digest, excerpts: 'x', language: 'ur', n: 8, gradeBand: '1' })).toContain('GRADES 1-2');
    expect(buildAuthorPrompt({ digest: FR_DIGEST, excerpts: 'x', language: 'ur', n: 8, gradeBand: '3-5' })).not.toContain('GRADES 1-2');
  });
});

describe('2 — the validator names the fault on its question', () => {
  test('a clean Grade 1 quiz with terms of record raises nothing of ours', () => {
    expect(young(validate(clean(), G1).errors)).toEqual([]);
  });
  test('loose English inside an Urdu question, Grade 1', () => {
    const qs = clean(); qs[2] = { ...qs[2], question: LOOSE };
    expect(young(validate(qs, G1).errors)).toEqual([expect.stringMatching(/^q2: URDU_LOOSE_ENGLISH\b.*do you like doing\?/)]);
  });
  test('jargon in feedback, Grade 1', () => {
    const qs = clean();
    qs[3] = { ...qs[3], option_feedback: { ...qs[3].option_feedback, correct: 'یہ ایک معقول جواب ہے۔' } };
    expect(young(validate(qs, G1).errors)).toEqual([expect.stringMatching(/^q3: YOUNG_JARGON\b.*معقول/)]);
  });
  test('the same questions at Grade 4 raise nothing of ours', () => {
    const qs = clean(); qs[2] = { ...qs[2], question: LOOSE };
    qs[3] = { ...qs[3], option_feedback: { ...qs[3].option_feedback, correct: 'یہ ایک معقول جواب ہے۔' } };
    expect(young(validate(qs, FR_CTX).errors)).toEqual([]);
  });
});

describe('3 — the validator reads and returns the text as authored; the stored rows are isolated', () => {
  test('the validator returns no isolate, even when handed isolated text, so every check and every prompt reads clean text', () => {
    const isolated = clean().map((x) => ({ ...x, explanation: x.explanation.replace('numerator', `${LRI}numerator${PDI}`) }));
    const out = validate(isolated, G1).questions;
    expect(out[0].explanation).toBe('لکیر کے اوپر والا عدد numerator ہے۔');
    expect(JSON.stringify(out)).not.toMatch(/[\u2066-\u2069]/);
    expect(validate(isolated, G1).errors).toEqual(validate(clean(), G1).errors);
  });
  test('the rows of an Urdu quiz are isolated in every child column; maths, teacher fields and English quizzes are not', () => {
    const rows = Gen.toRows(QID, validate(clean(), G1).questions, { rng: () => 0 });
    const [r0] = YoungClass.isolateRows(rows, 'ur');
    expect(r0.explanation).toBe(`لکیر کے اوپر والا عدد ${LRI}numerator${PDI} ہے۔`);
    expect(r0.question_text).toBe(rows[0].question_text);
    expect(r0.media).toBe(rows[0].media);
    expect(YoungClass.isolateRows(rows, 'en')).toBe(rows);
  });
});

describe('4 — repaired in place, never a reason to drop', () => {
  const faulted = () => { const qs = clean(); qs[2] = { ...qs[2], question: LOOSE }; return qs; };
  test('both codes are soft faults', () => {
    expect(Gen.SOFT_FAULT.test('q2: URDU_LOOSE_ENGLISH — x')).toBe(true);
    expect(Gen.SOFT_FAULT.test('q2: YOUNG_JARGON — x')).toBe(true);
  });
  test('the last-attempt salvage drops only the hard fault, and ships the Grade 1-2 one recorded', () => {
    const qs = faulted(); qs[1] = { ...qs[1], options: ['denominator', 'denominator', 'mixed fraction'] };
    const out = Gen.salvageWithoutBadFigures(qs, validate(qs, G1).errors, { language: 'ur', subject: 'maths', digest: G1.digest, quizId: QID, lessonSummary: FR_CTX.lessonSummary, gradeBand: '1' });
    expect(out.refused).toBeUndefined();
    expect(out.dropped).toEqual([1]);
    expect(out.softFaults.some((e) => /^q\d: URDU_LOOSE_ENGLISH/.test(e))).toBe(true);
  });
  test('the targeted rewrite repairs the SAME question in place, with its rule', () => {
    const errs = young(validate(faulted(), G1).errors);
    const p = Rewrite.buildRewritePrompt({ digest: G1.digest, language: 'ur', gradeBand: '1', questions: faulted(), targets: Rewrite.rewriteTargets(errs) });
    expect(p).toContain('GRADE 1-2 WORDS — REPAIR IN PLACE');
    expect(p).toMatch(/q2: URDU_LOOSE_ENGLISH/);
    expect(p).toMatch(/ONLY for Grade 1-2 words/);
  });
});
