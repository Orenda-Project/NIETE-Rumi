/**
 * bd-ft93ll — a chapter's exercise read that comes back unusable is asked once more before the chapter
 * shows empty on her tick-list.
 *
 * Prod 2 Dec (niete-logs, '[assessment] exercises read failed'): grade 4 Social Studies ch 5 ("Unexpected
 * end of JSON input"), grade 6 Urdu ch 17 ("Unterminated string" at 1,698 chars) and grade 2 Islamiat ch 8.
 * Grade 4 SST and grade 6 Urdu read fine on the very next ask (5 min and 20 s later): the reply was a one-off.
 * Until then her list showed the chapter empty, and with one chapter picked the whole list failed.
 */
const PAGES = `=== Page 30 ===
Plants need water, light and air.
Exercise 3.1
1. What do plants need to grow?
2. Fill in the blank: Leaves make ______ for the plant.`;

const GOOD = JSON.stringify({ exercises: [
  { heading: 'Exercise 3.1', number: '1', text: 'What do plants need to grow?', type: 'Brief Answers', page: 30 },
  { heading: 'Exercise 3.1', number: '2', text: 'Fill in the blank: Leaves make ______ for the plant.', type: 'Fill in the Blanks', page: 30 },
] });
const EMPTY = '';
const CUT_BEFORE_ANY = '{"exercises":[{"heading":"Exercise 3.1","number":"1","text":"What do ';
// Cut at the cap after two whole questions: bd-ehz254.24 keeps them, no second ask.
const RUNAWAY = `{"exercises":[${JSON.parse(GOOD).exercises.map((e) => JSON.stringify(e)).join(',')},{"heading":"x","text":"${'again '.repeat(200)}`;

const TYPES = [
  { id: 'MCQs', category: 'objective' },
  { id: 'Fill in the Blanks', category: 'objective' },
  { id: 'Brief Answers', category: 'subjective' },
];

let mockCreate;
let mockLog;

function load(...replies) {
  jest.resetModules();
  const cache = new Map();
  mockLog = jest.fn();
  let call = 0;
  mockCreate = jest.fn(async () => {
    const content = replies[Math.min(call, replies.length - 1)];
    call += 1;
    return { choices: [{ message: { content } }] };
  });
  jest.doMock('../../bot/shared/utils/logger', () => ({ logToFile: mockLog }));
  jest.doMock('../../bot/shared/services/llm-client', () => ({ getClient: () => ({ chat: { completions: { create: mockCreate } } }) }));
  jest.doMock('../../bot/shared/config/model-registry', () => ({ resolveModelForJob: () => ({ model: 'test/model' }) }));
  jest.doMock('../../bot/shared/services/cache/railway-redis.service', () => ({
    get: jest.fn(async (k) => (cache.has(k) ? cache.get(k) : null)),
    set: jest.fn(async (k, v) => { cache.set(k, v); return true; }),
  }));
  jest.doMock('../../bot/shared/services/assessment/book-content.service', () => ({
    loadChapterContent: async ({ chapterNumber }) => ({ content: PAGES, chapterNumber, chapterTitle: 'Plants' }),
  }));
  jest.doMock('../../bot/shared/services/assessment/question-types', () => ({ forSubject: () => TYPES }));
  return require('../../bot/shared/services/assessment/book-exercises.service');
}

const ask = (svc) => svc.listExercises({ grade: 4, subject: 'social_studies', chapterNumbers: [5] });

describe('bd-ft93ll — an unusable chapter read is asked once more', () => {
  test('an empty reply, then a good one: the chapter shows its questions', async () => {
    const svc = load(EMPTY, GOOD);
    const { chapters } = await ask(svc);
    expect(chapters[0].failed).toBeUndefined();
    expect(chapters[0].exercises).toHaveLength(2);
    expect(mockCreate).toHaveBeenCalledTimes(2);
    expect(mockLog).toHaveBeenCalledWith('[assessment] exercises read retried',
      expect.objectContaining({ key: expect.stringContaining(':4:social_studies:5') }), 'warn');
  });

  test('a reply cut off before any question finished, then a good one: the chapter shows its questions', async () => {
    const svc = load(CUT_BEFORE_ANY, GOOD);
    const { chapters } = await ask(svc);
    expect(chapters[0].exercises).toHaveLength(2);
    expect(mockCreate).toHaveBeenCalledTimes(2);
  });

  test('two unusable replies: it fails as before, after exactly two asks', async () => {
    const svc = load(EMPTY, CUT_BEFORE_ANY);
    await expect(ask(svc)).rejects.toThrow();
    expect(mockCreate).toHaveBeenCalledTimes(2);
  });

  test('a good first reply is asked once', async () => {
    const svc = load(GOOD);
    await ask(svc);
    expect(mockCreate).toHaveBeenCalledTimes(1);
  });

  test('a runaway reply with finished questions keeps them without asking again', async () => {
    const svc = load(RUNAWAY, GOOD);
    const { chapters } = await ask(svc);
    expect(chapters[0].exercises).toHaveLength(2);
    expect(mockCreate).toHaveBeenCalledTimes(1);
  });
});
