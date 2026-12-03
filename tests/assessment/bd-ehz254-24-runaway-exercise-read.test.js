/**
 * bd-ehz254.24 — a chapter's exercise read can run away: the model repeats one question string until the
 * output cap (prod 30 Nov–1 Dec, grade 4 Islamiat chapters 9, 12, 13: "Unterminated string in JSON at
 * position ~127,000", 39 failed reads). The whole chapter then showed empty on her tick-list, and because a
 * failed read is not cached every later ask paid for the same runaway again.
 *
 * The questions written BEFORE the runaway are complete and printed on the pages. Keep those; drop only the
 * one that never finished.
 */
const PAGES = `=== Page 30 ===
Plants need water, light and air.
Exercise 3.1
1. What do plants need to grow?
2. Fill in the blank: Leaves make ______ for the plant.
=== Page 31 ===
3. Choose the correct answer: Roots take in (a) light (b) water (c) air
4. Plants can walk. True or false?`;

const DONE = [
  { heading: 'Exercise 3.1', number: '1', text: 'What do plants need to grow?', type: 'Brief Answers', page: 30 },
  { heading: 'Exercise {3.1}', number: '2', text: 'Fill in the blank: Leaves make ______ for the plant.', type: 'Fill in the Blanks', page: 30 },
  { heading: 'Exercise 3.1', number: '3', text: 'Choose the correct answer: Roots take in (a) light (b) water (c) air', type: 'MCQs', page: 31 },
];
// A reply cut off at the output cap, inside the 4th question's text.
const CUT_OFF = `{"exercises":[\n${DONE.map((e) => JSON.stringify(e)).join(',\n')},\n`
  + '{"heading":"Exercise 3.1","number":"4","text":"Plants can walk. ' + 'True or false? '.repeat(500);
const CUT_BEFORE_ANY = '{"exercises":[{"heading":"Exercise 3.1","number":"1","text":"What do ' + 'plants '.repeat(500);

const TYPES = [
  { id: 'MCQs', category: 'objective' },
  { id: 'Fill in the Blanks', category: 'objective' },
  { id: 'Brief Answers', category: 'subjective' },
];

let mockCreate;
let mockCache;
let mockLog;

function load(content) {
  jest.resetModules();
  mockCache = new Map();
  mockLog = jest.fn();
  mockCreate = jest.fn(async () => ({ choices: [{ message: { content }, finish_reason: 'length' }] }));
  jest.doMock('../../bot/shared/utils/logger', () => ({ logToFile: mockLog }));
  jest.doMock('../../bot/shared/services/llm-client', () => ({ getClient: () => ({ chat: { completions: { create: mockCreate } } }) }));
  jest.doMock('../../bot/shared/config/model-registry', () => ({ resolveModelForJob: () => ({ model: 'test/model' }) }));
  jest.doMock('../../bot/shared/services/cache/railway-redis.service', () => ({
    get: jest.fn(async (k) => (mockCache.has(k) ? mockCache.get(k) : null)),
    set: jest.fn(async (k, v) => { mockCache.set(k, v); return true; }),
  }));
  jest.doMock('../../bot/shared/services/assessment/book-content.service', () => ({
    loadChapterContent: async ({ chapterNumber }) => ({ content: PAGES, chapterNumber, chapterTitle: 'Plants' }),
  }));
  jest.doMock('../../bot/shared/services/assessment/question-types', () => ({ forSubject: () => TYPES }));
  return require('../../bot/shared/services/assessment/book-exercises.service');
}

describe('bd-ehz254.24 — a runaway exercise read keeps the questions it finished', () => {
  test('a reply cut off mid-question shows the questions before it, not an empty chapter', async () => {
    const svc = load(CUT_OFF);
    const { chapters } = await svc.listExercises({ grade: 4, subject: 'science', chapterNumbers: [3] });
    expect(chapters[0].failed).toBeUndefined();
    expect(chapters[0].exercises.map((e) => e.text)).toEqual(DONE.map((e) => e.text));
    expect(mockLog).toHaveBeenCalledWith('[assessment] exercises read cut off — kept the finished questions',
      expect.objectContaining({ kept: 3 }), 'warn');
  });

  test('the kept list is cached, so the next ask does not pay for the same runaway', async () => {
    const svc = load(CUT_OFF);
    await svc.listExercises({ grade: 4, subject: 'science', chapterNumbers: [3] });
    await svc.listExercises({ grade: 4, subject: 'science', chapterNumbers: [3] });
    expect(mockCreate).toHaveBeenCalledTimes(1);
  });

  test('a reply cut off before any question finished still fails as before', async () => {
    const svc = load(CUT_BEFORE_ANY);
    await expect(svc.listExercises({ grade: 4, subject: 'science', chapterNumbers: [3] })).rejects.toThrow();
  });
});

describe('salvageExercises (pure)', () => {
  const { salvageExercises } = jest.requireActual('../../bot/shared/services/assessment/book-exercises.service');

  test('braces and quotes inside a string do not end a question early', () => {
    const out = salvageExercises(CUT_OFF);
    expect(out.exercises).toHaveLength(3);
    expect(out.exercises[1].heading).toBe('Exercise {3.1}');
  });

  test('nothing finished, or no exercises array, gives null', () => {
    expect(salvageExercises(CUT_BEFORE_ANY)).toBeNull();
    expect(salvageExercises('not json at all')).toBeNull();
    expect(salvageExercises('')).toBeNull();
  });
});
