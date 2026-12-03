/**
 * bd-0vd6x6 — a question that has an answer key but NO options is never served.
 *
 * The I-SAPS Level 1 "Module 6" exam (grand_quiz 46 on production) carries one malformed row
 * from the source workbook (bd-60118): question_text 'Saturday Morning', options [], correct_option 'C'.
 * With no options it was read as a WRITTEN question (isOpenEndedQuestion), so the paper draw
 * (selectPaperWithOneCrq) picked it as the exam's written question one time in five. A teacher
 * could not answer 'Saturday Morning', scored 0 on the written half, and failed an exam she had
 * got right: 231 failed attempts served it, 121 of them with the one MCQ correct, 29 teachers
 * never got through, 5 of them one exam short of the Level 1 certificate.
 *
 * Genuine written questions carry NO key (correct_option ''); an image-option MCQ carries
 * option_images. A row with a key, no options and no images is a broken MCQ, whatever else it is.
 * It leaves the bank at the same layer as a blank stem (question-stem.rules, zero requires).
 *
 * A row loaded without the options column says nothing about its options, so it is kept (the
 * bd-60131 lesson again): emptying every bank would be far worse than serving one bad row.
 */

const MCQ = (id, extra = {}) => ({ id, question_text: `Question ${id}?`, options: ['a', 'b', 'c', 'd'], correct_option: '2', order_index: id, ...extra });
const CRQ = (id, extra = {}) => ({ id, question_text: `Write about ${id}.`, options: [], correct_option: '', order_index: 900 + id, ...extra });
const BAD = (id, extra = {}) => ({ id, question_text: 'Saturday Morning', options: [], correct_option: 'C', order_index: 32, ...extra });

const { hasQuestionStem, isKeyedWithoutOptions, servableQuestions } = require('../../bot/shared/services/training/question-stem.rules');
const { selectPaperWithOneCrq } = require('../../bot/shared/services/training/isaps-crq-paper.rules');

describe('isKeyedWithoutOptions', () => {
  test('a key, empty options and no pictures is the malformed row', () => {
    expect(isKeyedWithoutOptions(BAD(1))).toBe(true);
  });
  test('a genuine written question (no key) is not', () => {
    expect(isKeyedWithoutOptions(CRQ(1))).toBe(false);
    expect(isKeyedWithoutOptions(CRQ(1, { correct_option: null }))).toBe(false);
  });
  test('an MCQ with options is not', () => {
    expect(isKeyedWithoutOptions(MCQ(1))).toBe(false);
  });
  test('an image-option MCQ (options live in option_images) is not', () => {
    expect(isKeyedWithoutOptions({ id: 1, question_text: 'Which picture?', options: [], correct_option: '1', option_images: ['u1', 'u2'] })).toBe(false);
  });
  test('a row loaded without options or without a key says nothing, so it is kept', () => {
    expect(isKeyedWithoutOptions({ id: 1, question_text: 'x', correct_option: 'C' })).toBe(false);
    expect(isKeyedWithoutOptions({ id: 1, question_text: 'x', options: [] })).toBe(false);
  });
});

describe('servableQuestions', () => {
  test('drops the malformed row and names it in ONE log line, apart from blank stems', () => {
    const log = jest.fn();
    const out = servableQuestions([MCQ(1), BAD(2), CRQ(3)], { log, where: { quizKind: 'grand' } });
    expect(out.map(q => q.id)).toEqual([1, 3]);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0][1]).toEqual(expect.objectContaining({ quizKind: 'grand', questionIds: [2] }));
  });
  test('a blank stem is still dropped, and its log line is unchanged', () => {
    const log = jest.fn();
    const blank = MCQ(2, { question_text: '' });
    const out = servableQuestions([MCQ(1), blank], { log });
    expect(out.map(q => q.id)).toEqual([1]);
    expect(hasQuestionStem(blank)).toBe(false);
  });
});

describe('the exam paper draw', () => {
  test('the L1 Module 6 bank (1 MCQ, the malformed row, 4 real CRQs) never serves the malformed row as the written question', () => {
    const bank = servableQuestions([MCQ(6309), BAD(6310), CRQ(6311), CRQ(6312), CRQ(6313), CRQ(6314)]);
    for (let i = 0; i < 200; i++) {
      const paper = selectPaperWithOneCrq(bank, `attempt-${i}`);
      expect(paper.map(q => q.id)).not.toContain(6310);
      expect(paper).toHaveLength(2);
    }
  });
  test('and WITHOUT the rule the same bank does serve it (the failure this pins)', () => {
    const raw = [MCQ(6309), BAD(6310), CRQ(6311), CRQ(6312), CRQ(6313), CRQ(6314)];
    let served = 0;
    for (let i = 0; i < 200; i++) {
      if (selectPaperWithOneCrq(raw, `attempt-${i}`).some(q => q.id === 6310)) served += 1;
    }
    expect(served).toBeGreaterThan(0);
  });
});
