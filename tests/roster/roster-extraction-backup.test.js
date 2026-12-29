/**
 * The register reader on a model that is still served, with a different one standing behind it.
 *
 * OpenRouter ends google/gemini-3.1-flash-lite-preview on 28 Dec 2026. The registry named it as BOTH the reader's
 * default and its backup, and the reader never handed the backup to the client, so once the model is gone every
 * photo comes back as "That photo could not be read. Try a closer, straighter photo of the name column": the coach
 * is sent to retake a photo that was fine.
 *
 * Everything below the network is real: the reader, the client, the switch and the registry. Only OpenRouter's SDK
 * and the settings table are stubbed.
 */
const ENDED = 'google/gemini-3.1-flash-lite-preview';
const READER = 'google/gemini-3.1-flash-lite';
const BACKUP = 'google/gemini-3.5-flash-lite';
const REGISTRY = '../../bot/shared/config/model-registry';

const mockState = { sent: [], failures: {}, rows: [], logs: [] };

// OpenRouter, behind the OpenAI SDK the client wraps. A model named in `failures` throws; any other reads the page.
jest.mock('openai', () => function OpenAI() {
  return {
    chat: { completions: { create: async (params) => {
      mockState.sent.push(params);
      if (mockState.failures[params.model]) throw mockState.failures[params.model];
      const content = JSON.stringify({
        is_register: true, is_blank: false, headcount: 2, problems: [],
        students: [
          { roll_number: '1', student_name: 'Minahil d/o Asif', father_name: null },
          { roll_number: '2', student_name: 'Ahmed s/o Kamran', father_name: null },
        ],
      });
      return {
        id: 'chatcmpl-test', object: 'chat.completion', created: 0, model: params.model,
        choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12, cost: 0.0001 },
      };
    } } },
  };
});
jest.mock('../../bot/shared/utils/logger', () => ({
  logToFile: (message, data) => mockState.logs.push({ message, data }), logError: () => {}, logWarn: () => {}, LOGS_DIR: '',
}));
jest.mock('../../bot/shared/services/e2e-cassette', () => ({ mode: () => 'off', wrapChatCompletions: () => {} }));

/** The settings table, read by model-settings. */
function supabaseDouble() {
  const q = {
    from: () => q, select: () => q, eq: () => q, update: () => q, order: () => q, limit: () => q,
    in: async () => ({ data: mockState.rows, error: null }),
    single: async () => ({ data: null, error: null }),
    maybeSingle: async () => ({ data: null, error: null }),
  };
  return q;
}

const SCRUBBED = ['OPENROUTER_API_KEY', 'OPENROUTER_API_KEY_FALLBACK', 'OPENAI_API_KEY', 'OPENAI_BASE_URL',
  'LLM_PROVIDER', 'LLM_MODEL', 'LLM_JOB_MODELS', 'LLM_FALLBACK_OFF', 'E2E_CASSETTE', 'ROSTER_VISION_MODEL'];
const OLD_ENV = { ...process.env };
afterEach(() => { process.env = { ...OLD_ENV }; });

/** One page, read by the real reader. `row`: the model production's settings row names for this job. */
async function readPage({ failures = {}, row = null, env = {} } = {}) {
  jest.resetModules();
  for (const k of SCRUBBED) delete process.env[k];
  Object.assign(process.env, {
    OPENROUTER_API_KEY: 'or-test-not-a-key',
    SUPABASE_URL: 'http://127.0.0.1:1/roster-backup-test',
    SUPABASE_SERVICE_ROLE_KEY: 'test-not-a-key',
    ...env,
  });
  Object.assign(mockState, {
    sent: [], failures, logs: [], rows: row ? [{ key: 'llm_per_job', value: { 'roster.extract': row } }] : [],
  });
  jest.doMock('../../bot/shared/config/supabase', () => supabaseDouble());
  /* eslint-disable global-require */
  await require('../../bot/shared/config/model-settings').refresh();
  const { extractPages } = require('../../bot/shared/services/roster/roster-extraction.service');
  /* eslint-enable global-require */
  return extractPages([{ data: Buffer.from('a register page'), mimeType: 'image/jpeg' }]);
}

const asked = () => mockState.sent.map((p) => p.model);
const err = (status, message) => Object.assign(new Error(message), { status });
// The message production received for a withdrawn model on 1 Dec, word for word.
const gone = (model) => err(404, `404 ${model} is no longer available on OpenRouter: no provider serves this model anymore. See available models at https://openrouter.ai/models`);
const NAMES = ['Minahil', 'Ahmed'];

describe('the register reader is off the ended model', () => {
  test('neither its default nor its backup is the ended model, and they are two different models', () => {
    jest.resetModules();
    for (const k of SCRUBBED) delete process.env[k];
    const { JOBS, modelFor, fallbackForJob } = require(REGISTRY); // eslint-disable-line global-require
    expect(JOBS['roster.extract'].default).toBe(READER);
    expect(modelFor('roster.extract')).toBe(READER);
    expect(fallbackForJob('roster.extract')).toBe(BACKUP);
  });

  test('a page is read by the new default, in one call', async () => {
    const out = await readPage();
    expect(asked()).toEqual([READER]);
    expect(out.students.map((s) => s.student_name)).toEqual(NAMES);
    expect(out.problems).toEqual([]);
  });

  test('ROSTER_VISION_MODEL still moves it', async () => {
    await readPage({ env: { ROSTER_VISION_MODEL: 'google/gemini-3.5-flash' } });
    expect(asked()).toEqual(['google/gemini-3.5-flash']);
  });
});

describe('the backup reads the page when the supplier cannot serve the default', () => {
  test.each([
    ['withdrawn', gone(READER)],
    ['out of money on this account', err(402, '402 This request requires more credits, or fewer max_tokens.')],
    ['rate limited', err(429, '429 Too Many Requests')],
    ['down', err(503, '503 Service Unavailable')],
  ])('%s: the coach gets the names, not an error', async (_why, failure) => {
    const out = await readPage({ failures: { [READER]: failure } });
    expect(asked()).toEqual([READER, BACKUP]);
    expect(out.students.map((s) => s.student_name)).toEqual(NAMES);
    expect(out.problems).toEqual([]);
  });

  test('the backup is asked for the same page, and nothing of ours reaches the supplier', async () => {
    await readPage({ failures: { [READER]: err(503, '503 Service Unavailable') } });
    const [first, second] = mockState.sent;
    expect({ ...second, model: null }).toEqual({ ...first, model: null });
    for (const p of mockState.sent) {
      expect(Object.keys(p).sort()).toEqual(['max_tokens', 'messages', 'model', 'temperature']);
    }
  });

  test("production's settings row names the same model as the default: the backup still stands behind it", async () => {
    const out = await readPage({ row: READER, failures: { [READER]: gone(READER) } });
    expect(asked()).toEqual([READER, BACKUP]);
    expect(out.students.map((s) => s.student_name)).toEqual(NAMES);
  });

  test('a row that moves the job keeps the default and then the backup behind the moved model', async () => {
    const MOVED = 'google/gemini-3.8-flash';
    const down = err(503, '503 Service Unavailable');
    const out = await readPage({ row: MOVED, failures: { [MOVED]: down, [READER]: down } });
    expect(asked()).toEqual([MOVED, READER, BACKUP]);
    expect(out.students.map((s) => s.student_name)).toEqual(NAMES);
  });

  test('LLM_FALLBACK_OFF=1 still switches the backup off', async () => {
    const out = await readPage({ env: { LLM_FALLBACK_OFF: '1' }, failures: { [READER]: err(503, '503 Service Unavailable') } });
    expect(asked()).toEqual([READER]);
    expect(out.students).toEqual([]);
  });

  test('both down: the coach is told to try again, and the log names both failures', async () => {
    const out = await readPage({ failures: { [READER]: err(503, '503 first'), [BACKUP]: err(503, '503 second') } });
    expect(asked()).toEqual([READER, BACKUP]);
    expect(out.students).toEqual([]);
    expect(out.problems).toEqual(['The register reader is busy. Give it a moment and try again.']);
    const line = mockState.logs.find((l) => l.message === '[roster] page extraction failed');
    expect(line.data.error).toMatch(/503 second/);
    expect(line.data.error).toMatch(/after google\/gemini-3\.1-flash-lite was unusable: 503 first/);
  });
});

test('no job in the registry defaults to, or falls back to, the ended model', () => {
  jest.resetModules();
  const { JOBS, fallbackForJob } = require(REGISTRY); // eslint-disable-line global-require
  const named = Object.keys(JOBS).filter((job) => [JOBS[job].default, fallbackForJob(job)].includes(ENDED));
  expect(named).toEqual([]);
});
