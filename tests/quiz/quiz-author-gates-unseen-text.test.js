'use strict';
/**
 * A QUESTION ABOUT A SENTENCE THE CHILD NEVER SEES — behind quiz_author_gates_v2.
 *
 * Found by making 20 G1-5 lesson quizzes on the test site and playing them as a child (4-5 Dec 2026):
 * «اس جملے میں وجہ کون سی ہے؟» ("which is the reason in THIS sentence?"), «بریانی کے جملے میں دوسرا حصہ کیا ہے؟»
 * ("the second part of the biryani sentence") and "Complete the sentence:" all reached the child page with no
 * sentence on it. A child at home cannot answer them. PICTURE_MISSING already catches a stem that points at a
 * missing PICTURE; this is the same fault for a missing sentence, word, story or poem.
 *
 * Flag on: the question is named (qN: TEXT_MISSING) and repaired IN PLACE (the text is put into the stem), soft
 * like META_STEM: never a reason to send a class no quiz. Flag off: nothing changes.
 */
jest.mock('../../bot/shared/config/supabase', () => ({ from: jest.fn() }));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn() }));
jest.mock('../../bot/shared/utils/structured-logger', () => ({ logEvent: jest.fn() }));

const { unseenTextError } = require('../../bot/shared/services/quiz/transcript-quiz-unseen-text');
const { validate } = require('../../bot/shared/services/quiz/transcript-quiz-validator');
const Rewrite = require('../../bot/shared/services/quiz/transcript-quiz-rewrite');
const Gen = require('../../bot/shared/services/quiz/transcript-quiz-generate.service');

describe('the detector', () => {
  test.each([
    ['اس جملے میں وجہ کون سی ہے؟'],
    ['بریانی کے جملے میں دوسرا حصہ کیا ہے؟'],
    ['Complete the sentence:'],
    ['Complete the sentence.'],
    ['In this sentence, which word is a noun?'],
    ['Which word in the sentence is a verb?'],
    ['اس لفظ میں کتنے حروف ہیں؟'],
    ['اس نظم کا مرکزی خیال کیا ہے؟'],
    ['جملہ مکمل کریں:'],
  ])('named: %s', (stem) => {
    expect(unseenTextError({ question: stem }, 3)).toMatch(/^q3: TEXT_MISSING — /);
  });

  test.each([
    // the text is in the stem itself
    ["Complete the sentence: I like spring ___"],
    ["In the sentence 'Fatima went to the market', which word is a proper noun?"],
    ['«گھنگھور ہوا تُلی کھڑی تھی» — ان مصرعوں میں ردیف کون سا لفظ ہے؟'],
    ['Which letter is silent in \'knee\'?'],
    ['A friend says: "My brother is a driver." Which question asks for more detail?'],
    // asks for a sentence among the options, points at none
    ['ناپسند بتانے کا مکمل جملہ کون سا ہے؟'],
    ['Which sentence uses a capital letter correctly?'],
    ['What does a clarifying question ask for?'],
    ['لفظ «غُصّیلا» کا کیا مطلب ہے؟'],
  ])('left alone: %s', (stem) => {
    expect(unseenTextError({ question: stem }, 3)).toBeNull();
  });

  test('a picture that carries the text (word_blank) is the text', () => {
    expect(unseenTextError({ question: 'اس لفظ میں کون سا حرف چھپا ہے؟', figure: { type: 'word_blank', word: 'کتاب', blanks: [0] } }, 1)).toBeNull();
  });
});

const q = (question, options) => ({
  slo_id: 'S1', level: 'recall', question, options, correct_index: 0,
  explanation: 'وجہ کیونکہ کے بعد آتی ہے۔', selected_because: 'سبق میں مثال دی گئی',
  distractor_misconceptions: { 1: 'نام کو وجہ سمجھنا', 2: 'پسند کو وجہ سمجھنا' },
  option_feedback: { correct: 'شاباش!', wrong: { 1: 'یہ وجہ نہیں ہے۔', 2: 'یہ بھی وجہ نہیں ہے۔' } },
  source_quote: 'کیونکہ کے بعد وجہ آتی ہے', teaching_error: null,
});

describe('the validator and the repair', () => {
  const qs = [q('اس جملے میں وجہ کون سی ہے؟', ['کیونکہ یہ خوشبودار ہے', 'مجھے بریانی پسند ہے', 'بریانی'])];
  const CTX = { language: 'ur', subject: 'urdu' };

  test('flag on: named on its question; flag off: nothing', () => {
    expect(validate(qs, { ...CTX, authorGates: true }).errors.filter((e) => /TEXT_MISSING/.test(e)))
      .toEqual([expect.stringMatching(/^q0: TEXT_MISSING — /)]);
    expect(validate(qs, { ...CTX, authorGates: false }).errors.filter((e) => /TEXT_MISSING/.test(e))).toEqual([]);
  });

  test('repaired in place, with its own repair rule in the prompt', () => {
    const errs = validate(qs, { ...CTX, authorGates: true }).errors.filter((e) => /TEXT_MISSING/.test(e));
    const t = Rewrite.rewriteTargets(errs, { partial: 'in_place' });
    expect(t.indices).toEqual([0]);
    const p = Rewrite.buildRewritePrompt({ digest: { slos: [] }, language: 'ur', questions: qs, targets: t });
    expect(p).toContain('PUT THE TEXT IN THE QUESTION — REPAIR IN PLACE');
  });

  test('soft: never a reason to send a class no quiz', () => {
    expect(Gen.SOFT_FAULT.test('q2: TEXT_MISSING — the stem points at "اس جملے"')).toBe(true);
  });
});
