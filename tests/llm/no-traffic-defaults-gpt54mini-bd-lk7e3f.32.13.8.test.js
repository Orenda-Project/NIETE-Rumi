/**
 * bd-lk7e3f.32.13.8 — three NIETE jobs with no traffic leave the models OpenAI retires on 14 Jan 2027 for gpt-5.4-mini:
 *   helper.guidance             gpt-4o      (helper-agent.service.js generateGuidance; max_tokens 200, temperature 0.7)
 *   helper.stuckRecovery        gpt-4o-mini (helper-agent.service.js handleStuckSessionRecovery; max_tokens 10, temperature 0)
 *   coaching.reflectiveQuestion gpt-4o      (gpt5-mini.service.js generateReflectiveQuestion; max_completion_tokens 1500, temperature 0.7)
 *
 * None ran in the 60 days to 10 Dec 2026, so none could be checked on its own inputs (v101): they move by analogy with
 * the main bot's helpers, with that bar written down as missed. gpt-5.4-mini, not gpt-6-luna: luna reasons before it
 * writes inside the same limit and was empty at limits this small (v101's language detection, 40 of 40 at 15 tokens),
 * while gpt-5.4-mini spent no reasoning by default through OpenRouter in v101 and takes a temperature. It is already the
 * registry default behind chat.respond, chat.intent, chat.topic and lang.detect.
 *
 * Only the registry changes. Each call site's request is the golden recorded on sandbox before the change (model id
 * aside). WRITE_GOLDEN=1 records the goldens (run once, on the unchanged code). Everything below the network is real:
 * the call sites, the client and the switch. Only OpenRouter's SDK, the settings table, the logger and the cassette are
 * stubbed.
 */
const fs = require('fs');
const path = require('path');

const NEW = 'gpt-5.4-mini';
const WAS = {
  'helper.guidance': 'gpt-4o',
  'helper.stuckRecovery': 'gpt-4o-mini',
  'coaching.reflectiveQuestion': 'gpt-4o',
};
const REGISTRY = '../../bot/shared/config/model-registry';
const GOLDEN = path.join(__dirname, '__golden__', 'no-traffic-defaults-request-bd-lk7e3f.32.13.8.json');
const RECORD = process.env.WRITE_GOLDEN === '1';

const mockState = { or: [], reply: '' };

// OpenRouter, behind the OpenAI SDK the client wraps: every call answers with the reply the test sets.
jest.mock('openai', () => function OpenAI() {
  return {
    chat: { completions: { create: async (params) => {
      mockState.or.push(params);
      return {
        id: 'chatcmpl-test', object: 'chat.completion', created: 0, model: params.model,
        choices: [{ index: 0, message: { role: 'assistant', content: mockState.reply }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12, cost: 0.0001 },
      };
    } } },
  };
});
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: () => {}, logError: () => {}, logWarn: () => {}, LOGS_DIR: '' }));
jest.mock('../../bot/shared/services/e2e-cassette', () => ({ mode: () => 'off', wrapChatCompletions: () => {} }));

/** The settings table, read by model-settings: no row names these jobs. */
function supabaseDouble() {
  const q = {
    from: () => q, select: () => q, eq: () => q, update: () => q, order: () => q, limit: () => q,
    insert: async () => ({ data: null, error: null }),
    in: async () => ({ data: [], error: null }),
    single: async () => ({ data: null, error: null }),
    maybeSingle: async () => ({ data: null, error: null }),
  };
  return q;
}

const SCRUBBED = ['OPENROUTER_API_KEY', 'OPENROUTER_API_KEY_FALLBACK', 'OPENAI_API_KEY', 'OPENAI_BASE_URL',
  'LLM_PROVIDER', 'LLM_MODEL', 'LLM_JOB_MODELS', 'LLM_FALLBACK_OFF', 'E2E_CASSETTE'];
const OLD_ENV = { ...process.env };
afterEach(() => { process.env = { ...OLD_ENV }; });

async function load() {
  jest.resetModules();
  for (const k of SCRUBBED) delete process.env[k];
  Object.assign(process.env, {
    OPENROUTER_API_KEY: 'or-test-not-a-key',
    SUPABASE_URL: 'http://127.0.0.1:1/no-traffic-defaults-test',
    SUPABASE_SERVICE_ROLE_KEY: 'test-not-a-key',
  });
  mockState.or = [];
  jest.doMock('../../bot/shared/config/supabase', () => supabaseDouble());
  // eslint-disable-next-line global-require
  await require('../../bot/shared/config/model-settings').refresh();
}

// Each job's own call site, with made-up inputs (no teacher's words), and what it returns from the reply.
/* eslint-disable global-require */
const SITES = {
  'helper.guidance': {
    reply: 'Send /menu to see everything I can help with.',
    drive: () => require('../../bot/shared/services/helper-agent.service')
      .generateGuidance('How do I get a lesson plan?', 'awaiting_grade', { firstName: 'Sana', isRegistered: true, grade: '3', subject: 'Maths' }, 'en'),
    want: 'Send /menu to see everything I can help with.',
  },
  'helper.stuckRecovery': {
    reply: 'retry',
    drive: () => require('../../bot/shared/services/helper-agent.service')
      .handleStuckSessionRecovery('hmm, the first one please', { id: 'session-test' }, 'en'),
    want: { action: 'retry' },
  },
  'coaching.reflectiveQuestion': {
    reply: 'What did you notice when the pupils explained their answers to each other?',
    drive: () => require('../../bot/shared/services/gpt5-mini.service')
      .generateReflectiveQuestion({ summary: 'Pupils worked in pairs on fractions.' }, [], 1, '[00:00] Teacher: Let us begin.', 'en'),
    want: 'What did you notice when the pupils explained their answers to each other?',
  },
};
/* eslint-enable global-require */
const JOBS3 = Object.keys(SITES);

async function requestOf(job) {
  await load();
  mockState.reply = SITES[job].reply;
  const out = await SITES[job].drive();
  return { out, calls: mockState.or.slice() };
}

describe('bd-lk7e3f.32.13.8: three no-traffic NIETE jobs on gpt-5.4-mini', () => {
  test('the three registry defaults are gpt-5.4-mini', async () => {
    await load();
    // eslint-disable-next-line global-require
    const { modelFor, JOBS } = require(REGISTRY);
    for (const job of JOBS3) {
      expect(JOBS[job].default).toBe(NEW);
      expect(modelFor(job)).toBe(NEW);
    }
  });

  test.each(JOBS3)('%s reaches OpenRouter on gpt-5.4-mini and still reads its reply as before', async (job) => {
    const { out, calls } = await requestOf(job);
    expect(calls.length).toBe(1);
    expect(calls[0].model).toBe(`openai/${NEW}`);
    expect(calls[0]).not.toHaveProperty('job');
    expect(out).toEqual(SITES[job].want);
  });

  test('model id aside, each request is the golden recorded before the change', async () => {
    const got = {};
    for (const job of JOBS3) {
      // eslint-disable-next-line no-await-in-loop
      const { calls } = await requestOf(job);
      expect(calls.length).toBe(1);
      [got[job]] = calls;
    }
    if (RECORD) {
      fs.mkdirSync(path.dirname(GOLDEN), { recursive: true });
      fs.writeFileSync(GOLDEN, `${JSON.stringify(got, null, 2)}\n`);
    }
    const golden = JSON.parse(fs.readFileSync(GOLDEN, 'utf8'));
    for (const job of JOBS3) {
      expect(golden[job].model).toBe(`openai/${WAS[job]}`);
      expect(got[job].model).toBe(`openai/${NEW}`);
      expect({ ...got[job], model: golden[job].model }).toEqual(golden[job]);
    }
  });
});
