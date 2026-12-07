/**
 * bd-mkrqoe — a Both paper whose book (Seen) part came back short printed fewer questions than she asked
 * for, and nobody told her. Staging, 4 Dec: G3 Maths ch 5, 20 Seen + 30 Unseen asked, the model wrote
 * 10 Seen, the paper had 40 of 50. Live, 7 days: 130 of 679 Both papers short of their count.
 * The prompt already says "if the pages hold fewer usable exercise questions, add unseen questions
 * instead so the total below is still met"; the writer now asks once more for exactly that gap, in her
 * Unseen types, and appends it. A failed ask keeps the paper as it was.
 */
const mockCreate = jest.fn();
jest.mock('../../bot/shared/services/llm-client', () => ({
  getClient: () => ({ chat: { completions: { create: mockCreate } } }),
}));
const mockLog = jest.fn();
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: (...a) => mockLog(...a) }));

const Gen = require('../../bot/shared/services/assessment/assessment-generation.service');
const Gap = require('../../bot/shared/services/assessment/seen-gap-fill');

const reply = (obj) => ({
  choices: [{ message: { content: JSON.stringify(obj) }, finish_reason: 'stop' }],
  usage: { prompt_tokens: 900, completion_tokens: 400, total_tokens: 1300 },
});
let n = 0;
const mcq = () => ({ question: `What is ${(n += 1)} + 1?`, options: ['a) 1', `b) ${n + 1}`, 'c) 0', 'd) 9'], answer: `b) ${n + 1}`, marks: 1 });
const tf = () => ({ question: `${(n += 1)} is more than 0.`, answer: 'True', marks: 1 });
const fib = () => ({ question: `${(n += 1)} + 0 = ____`, answer: String(n), marks: 1 });
const many = (f, k) => Array.from({ length: k }, f);
const TYPES = [
  { id: 'MCQs', count: 10, category: 'objective' },
  { id: 'True/False', count: 10, category: 'objective' },
  { id: 'Fill in the Blanks', count: 10, category: 'objective' },
];
const args = { grade: 3, subject: 'maths', pageContent: '=== Page 85 ===\nWord problems', pageReference: '85-99',
  contentSource: 'both', questionCount: 50, seenCount: 20, questionTypes: TYPES };
const first = () => reply({
  seen: { objective: { MCQs: many(mcq, 5), 'Fill in the blanks': many(fib, 5) } },
  unseen: { objective: { MCQs: many(mcq, 10), 'True/False': many(tf, 10), 'Fill in the Blanks': many(fib, 10) } },
});

beforeEach(() => { mockCreate.mockReset(); mockLog.mockReset(); n = 0; });

test('a Both paper 10 short of its book questions asks once for 10 new ones and prints all 50', async () => {
  mockCreate.mockResolvedValueOnce(first()).mockResolvedValueOnce(reply({ unseen: { objective: {
    MCQs: many(mcq, 4), 'True/False': many(tf, 3), 'Fill in the Blanks': many(fib, 3) } } }));
  const out = await Gen.generateExam(args);
  expect(mockCreate).toHaveBeenCalledTimes(2);
  const second = mockCreate.mock.calls[1][0].messages[1].content;
  expect(second).toContain('Unseen Objective questions — 4 MCQs, 3 True/False, 3 Fill in the Blanks');
  expect(second).toContain('What is 1 + 1?'); // told what the paper already asks
  expect(Gen.countQuestions(out.examJson)).toBe(50);
  expect(out.examJson.unseen.objective.MCQs).toHaveLength(14);
  expect(Object.keys(out.examJson.unseen.objective)).toEqual(['MCQs', 'True/False', 'Fill in the Blanks']);
});

test('a failed second ask keeps the 40-question paper and logs it', async () => {
  mockCreate.mockResolvedValueOnce(first()).mockRejectedValueOnce(new Error('provider down'));
  const out = await Gen.generateExam(args);
  expect(Gen.countQuestions(out.examJson)).toBe(40);
  expect(mockLog).toHaveBeenCalledWith(expect.stringContaining('book gap not filled'), expect.anything());
});

test('a Both paper with its book share met makes one call only', async () => {
  const full = JSON.parse(first().choices[0].message.content);
  full.seen.objective['True/False'] = many(tf, 10);
  mockCreate.mockResolvedValueOnce(reply(full));
  await Gen.generateExam(args);
  expect(mockCreate).toHaveBeenCalledTimes(1);
});

describe('gapTypes', () => {
  const plan = { seenTarget: 20, questionTypes: TYPES };
  const tree = (k) => ({ seen: { objective: { MCQs: many(mcq, k) } } });
  it('spreads the gap over her Unseen types', () => {
    expect(Gap.gapTypes({ plan, contentSource: 'both', examJson: tree(13), count: Gen.countQuestions })
      .map((t) => t.count)).toEqual([3, 2, 2]);
  });
  it('is empty for a Seen-only, an Unseen-only or a typed-Seen paper, and when nothing is short', () => {
    expect(Gap.gapTypes({ plan, contentSource: 'seen', examJson: tree(3), count: Gen.countQuestions })).toEqual([]);
    expect(Gap.gapTypes({ plan, contentSource: 'unseen', examJson: tree(3), count: Gen.countQuestions })).toEqual([]);
    expect(Gap.gapTypes({ plan: { ...plan, seenTypes: [{ id: 'MCQs', count: 20 }] }, contentSource: 'both', examJson: tree(3), count: Gen.countQuestions })).toEqual([]);
    expect(Gap.gapTypes({ plan, contentSource: 'both', examJson: tree(20), count: Gen.countQuestions })).toEqual([]);
  });
});
