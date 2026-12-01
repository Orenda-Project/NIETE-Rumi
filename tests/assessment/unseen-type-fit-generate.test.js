/**
 * bd-gwk7wf.1 / bd-dl0c2y — generateExam fits the Unseen half to her types: an asked type the model
 * dropped is asked for once more (that type only), extras are cut, synonyms are filed under her name.
 * The first reply is the stored Urdu G1 paper from the 18 Nov sandbox run that came back without MCQs.
 */

const mockCreate = jest.fn();
jest.mock('../../bot/shared/services/llm-client', () => ({
  getClient: () => ({ chat: { completions: { create: mockCreate } } }),
}));
const mockLog = jest.fn();
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: (...a) => mockLog(...a) }));

const FIXTURE = require('./fixtures/type-fit/sandbox-2026-11-18.json');
const Gen = require('../../bot/shared/services/assessment/assessment-generation.service');

const urduObjective = FIXTURE.papers.find((p) => p.grade === 1 && p.subject === 'urdu' && p.asked[0].id === 'MCQs');
const urduSubjective = FIXTURE.papers.find((p) => p.grade === 1 && p.subject === 'urdu' && p.asked[0].id === 'Brief Answers');
const reply = (obj) => ({
  choices: [{ message: { content: JSON.stringify(obj) }, finish_reason: 'stop' }],
  usage: { prompt_tokens: 900, completion_tokens: 400, total_tokens: 1300 },
});
const args = (paper) => ({
  grade: 1, subject: 'urdu', pageContent: '=== Page 3 ===\nحروف', pageReference: '3',
  contentSource: 'unseen', questionCount: paper.question_count, questionTypes: paper.asked,
});
const MCQ = {
  main_question: 'صحیح جواب کا انتخاب کریں', question: 'بلی کیا کہتی ہے؟',
  options: ['الف) میاؤں', 'ب) بھوں', 'ج) کائیں', 'د) ممیں'], answer: 'الف) میاؤں', marks: 1, lines: 0,
};

beforeEach(() => { mockCreate.mockReset(); mockLog.mockReset(); });

test('a dropped MCQs is asked for once more, alone, and lands in the paper', async () => {
  mockCreate
    .mockResolvedValueOnce(reply({ unseen: urduObjective.unseen }))
    .mockResolvedValueOnce(reply({ unseen: { objective: { MCQs: [MCQ, MCQ] } } }));
  const out = await Gen.generateExam(args(urduObjective));
  expect(mockCreate).toHaveBeenCalledTimes(2);
  const second = mockCreate.mock.calls[1][0].messages[1].content;
  expect(second).toContain('Unseen Objective questions — 1 MCQs');
  expect(second).toContain('exactly 1 questions');
  expect(out.examJson.unseen.objective.MCQs).toHaveLength(1);
  expect(Gen.countQuestions(out.examJson)).toBe(8);
});

test('a second call that fails leaves the first paper as it was, not a failed paper', async () => {
  mockCreate
    .mockResolvedValueOnce(reply({ unseen: urduObjective.unseen }))
    .mockRejectedValueOnce(new Error('provider down'));
  const out = await Gen.generateExam(args(urduObjective));
  expect(Gen.countQuestions(out.examJson)).toBe(7);
  expect(mockLog).toHaveBeenCalledWith(expect.stringContaining('missing types'), expect.anything());
});

test('Listening, Speaking, Reading x2 are cut to one each; the dropped Brief Answers is asked for', async () => {
  mockCreate
    .mockResolvedValueOnce(reply({ unseen: urduSubjective.unseen }))
    .mockResolvedValueOnce(reply({ unseen: { objective: { 'Brief Answers': [{ question: 'آپ کا نام کیا ہے؟', marks: 2, lines: 2, answer: 'علی' }] } } }));
  const out = await Gen.generateExam(args(urduSubjective));
  const obj = out.examJson.unseen.objective;
  expect([obj.Listening.length, obj.Speaking.length, obj.Reading.length]).toEqual([1, 1, 1]);
  expect(obj['Brief Answers']).toHaveLength(1);
  expect(Gen.countQuestions(out.examJson)).toBe(8);
});

test('a paper with every type at its count makes one call only', async () => {
  const full = JSON.parse(JSON.stringify(urduObjective.unseen));
  full.objective.MCQs = [MCQ];
  mockCreate.mockResolvedValueOnce(reply({ unseen: full }));
  await Gen.generateExam(args(urduObjective));
  expect(mockCreate).toHaveBeenCalledTimes(1);
});

test('the prompt names the exact JSON keys to use for her types', () => {
  const p = Gen.buildUserPrompt({ ...args(urduSubjective) });
  expect(p).toContain('use exactly these type names as the JSON keys: "Brief Answers", "Listening", "Speaking", "Reading", "Word Meanings", "Word Sentences", "Comprehension Passage", "Rewriting"');
});
