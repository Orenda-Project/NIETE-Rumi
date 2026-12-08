'use strict';
/**
 * The class report's reteach box (generateGuidance) calls OpenAI on its own client, not through
 * llm-client's, so the E2E lane's cassette never saw it: the sealed lane could not replay it and
 * --record-missing could not record it (the live call went out and was thrown away). Every class report
 * on the lane therefore printed no guidance, and the web lane's RP07 ("the reteach guidance in the PDF
 * is the guidance the web report shows") could never run. The client is now wrapped by the cassette,
 * as the reflective-question router's own client already is, whenever the cassette is on; with it off
 * (production: mode() is forced off there) nothing changes.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

jest.mock('../../bot/shared/config/supabase', () => ({ from: jest.fn() }));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn() }));
jest.mock('../../bot/shared/utils/structured-logger', () => ({ logEvent: jest.fn() }));

// The network boundary: the OpenAI SDK's create.
const mockCreate = jest.fn(async () => ({
  id: 'x', object: 'chat.completion', model: 'm',
  choices: [{ index: 0, message: { role: 'assistant', content: JSON.stringify({
    muddled: 'They think the root makes food.', board: 'Draw a plant on the board. Label the leaf as the food maker.', check: 'Which part makes food?',
  }) }, finish_reason: 'stop' }],
}));
// Like the real SDK, the constructor refuses a client with no key: the sealed lane has none.
jest.mock('openai', () => jest.fn().mockImplementation((opts) => {
  if (!opts || !opts.apiKey) throw new Error('Missing credentials. Please pass an `apiKey`');
  return { chat: { completions: { create: (...args) => mockCreate(...args) } } };
}));

const HARDEST = [{ question_text: 'Which part makes food?', wrong: 2, total: 3, top_wrong_text: 'root', correct_text: 'leaf' }];
const ENV = ['E2E_CASSETTE', 'E2E_CASSETTE_DIR', 'SUPABASE_URL', 'OPENAI_API_KEY'];
let saved;
let dir;

beforeEach(() => {
  jest.clearAllMocks();
  saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'guidance-cassette-'));
  process.env.SUPABASE_URL = 'http://127.0.0.1:1';
  process.env.E2E_CASSETTE_DIR = dir;
  process.env.OPENAI_API_KEY = 'sk-test';
});
afterEach(() => {
  for (const k of ENV) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  fs.rmSync(dir, { recursive: true, force: true });
});

const report = () => require('../../bot/shared/services/quiz/video-quiz-report.service');
const llmFiles = () => fs.readdirSync(dir).filter((f) => f.startsWith('llm-'));

test('with the cassette recording, the reteach call is recorded as an LLM cassette', async () => {
  process.env.E2E_CASSETTE = 'record';
  const out = await report().generateGuidance({ topic: 'Parts of a plant', hardest: HARDEST, language: 'en', mode: 'reteach' });
  expect(out && out.board).toMatch(/food maker/);
  expect(mockCreate).toHaveBeenCalledTimes(1);
  expect(llmFiles()).toHaveLength(1);
});

test('replayed from that cassette, the reteach box is the same and no vendor is called', async () => {
  process.env.E2E_CASSETTE = 'record';
  const first = await report().generateGuidance({ topic: 'Parts of a plant', hardest: HARDEST, language: 'en', mode: 'reteach' });
  mockCreate.mockClear();
  process.env.E2E_CASSETTE = 'replay-strict';
  const again = await report().generateGuidance({ topic: 'Parts of a plant', hardest: HARDEST, language: 'en', mode: 'reteach' });
  expect(mockCreate).not.toHaveBeenCalled();
  expect(again).toEqual(first);
});

test('on the sealed lane (no OpenAI key), a recorded reteach box still replays', async () => {
  process.env.E2E_CASSETTE = 'record';
  const first = await report().generateGuidance({ topic: 'Parts of a plant', hardest: HARDEST, language: 'en', mode: 'reteach' });
  mockCreate.mockClear();
  delete process.env.OPENAI_API_KEY;
  process.env.E2E_CASSETTE = 'replay-strict';
  const again = await report().generateGuidance({ topic: 'Parts of a plant', hardest: HARDEST, language: 'en', mode: 'reteach' });
  expect(mockCreate).not.toHaveBeenCalled();
  expect(again).toEqual(first);
});

test('with the cassette off, the call goes straight to the vendor and nothing is written', async () => {
  delete process.env.E2E_CASSETTE;
  await report().generateGuidance({ topic: 'Parts of a plant', hardest: HARDEST, language: 'en', mode: 'reteach' });
  expect(mockCreate).toHaveBeenCalledTimes(1);
  expect(llmFiles()).toHaveLength(0);
});
