'use strict';
/**
 * A question with TWO right answers, one keyed wrong, is pointed out to the blind solve (bd-65z2gk).
 *
 * Two G1-5 lesson quizzes made on the NIETE test site (bd-abandx, 4 Dec 2026) each carried an item a child who
 * is right gets marked wrong, and the blind solve agreed with both keys:
 *   q14 G1 English  "Which letters complete 'b_ _t'?"  oa (key) · ee · oo   — beet and boot are words too.
 *   q08 G3 English  "Which response shares real information in a full sentence?"
 *                   "My mother is a doctor who cares for sick children at the clinic." (key) · "My mother is a doctor."
 *                   — both are full sentences with real information; the question does not ask for the most detail.
 * With quiz_author_gates_v2 on (strictKey), the solver is shown, per item, the words each letter option spells in
 * the blank, and is told when a question asks which option HAS a quality rather than which is best. It still
 * decides; code only points (like the near-duplicate pointer). Off, the prompt is unchanged.
 */

const KV = require('../../bot/shared/services/quiz/transcript-quiz-key-verify.service');
const Second = require('../../bot/shared/services/quiz/transcript-quiz-second-answer');

const Q14 = { question: "Which letters complete 'b_ _t'?", options: ['oa', 'ee', 'oo'], correct_index: 0 };
const Q08 = {
  question: "Someone asks about Fatima's mother's job. Which response shares real information in a full sentence?",
  options: ['Yes, she works!', 'My mother is a doctor who cares for sick children at the clinic.', 'My mother is a doctor.'],
  correct_index: 1,
};

const prompt = (q, strictKey) => KV.buildVerifyPrompt({ items: [KV.itemFor(q, 0)], language: 'en', strictKey });

describe('the letter-blank item: every option is shown as the word it spells', () => {
  test("'b_ _t' with oa / ee / oo spells boat, beet, boot", () => {
    expect(Second.blankFills(Q14.question, Q14.options)).toEqual(['boat', 'beet', 'boot']);
  });

  test('the solve is shown each spelled word against the option it was shown as, and told every real word counts', () => {
    const p = prompt(Q14, true);
    const it = KV.itemFor(Q14, 0);
    const shownAt = (authored) => it.order.indexOf(authored);
    expect(p).toContain(`[${shownAt(0)}] "boat"`);
    expect(p).toContain(`[${shownAt(1)}] "beet"`);
    expect(p).toContain(`[${shownAt(2)}] "boot"`);
    expect(p).toMatch(/every option that spells a real word .* is correct/i);
  });

  test('blanks written without spaces, one blank, and Urdu letters fill the same way', () => {
    expect(Second.blankFills('Fill in: "c__t"', ['oa', 'ar'])).toEqual(['coat', 'cart']);
    expect(Second.blankFills("Which letter completes 'c_t'?", ['a', 'u', 'o'])).toEqual(['cat', 'cut', 'cot']);
    expect(Second.blankFills('خالی جگہ پُر کریں: «ک_ب»', ['ت', 'ھ'])).toEqual(['کتب', 'کھب']);
  });

  test('no blank, or an option that does not fit the blanks, points at nothing', () => {
    expect(Second.blankFills('Which word rhymes with cat?', ['bat', 'dog'])).toBeNull();
    expect(Second.blankFills("Which letters complete 'b_ _t'?", ['oa', 'e'])).toBeNull();
    expect(Second.blankFills("Which word completes: 'I ___ to school.'", ['go', 'went'])).toBeNull();
  });
});

describe('the "which option HAS this quality" item: more than one can have it', () => {
  test('a criterion question over sentence options is pointed out', () => {
    expect(Second.criterionStem(Q08.question, Q08.options)).toBe(true);
    expect(prompt(Q08, true)).toMatch(/every option that has it is correct/i);
  });

  test('a question that asks for the best, the most or the odd one out is not', () => {
    const opts = Q08.options;
    expect(Second.criterionStem('Which response gives the MOST information?', opts)).toBe(false);
    expect(Second.criterionStem('Which is the best answer to the question?', opts)).toBe(false);
    expect(Second.criterionStem('کون سا جواب سب سے زیادہ معلومات دیتا ہے؟', opts)).toBe(false);
    expect(Second.criterionStem('Which sentence is NOT a full sentence?', opts)).toBe(false);
  });

  test('a criterion question over one-word options is left to the solve as it is today', () => {
    expect(Second.criterionStem('Which word is a noun?', ['run', 'cat', 'blue'])).toBe(false);
  });
});

describe('with quiz_author_gates_v2 off, the prompt does not change', () => {
  test('no pointer for either item', () => {
    expect(prompt(Q14, false)).not.toMatch(/spells a real word/i);
    expect(prompt(Q08, false)).not.toMatch(/every option that has it/i);
  });
});
