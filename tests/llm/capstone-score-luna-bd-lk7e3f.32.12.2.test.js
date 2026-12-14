/**
 * bd-lk7e3f.32.12.2 — NIETE's capstone marking (training.capstoneScore) leaves gpt-4o, which OpenAI retires on
 * 14 Jan 2027, for gpt-6-luna with room to think. Until now the job had no model of its own and rode the platform
 * default (LLM_MODEL, openai/gpt-4o in production).
 *
 * Checked on 10 and 11 Dec 2026 (v100: 200 real marked answers x 2 runs, each request built by production's own code).
 * No candidate cleared every gate fixed before the calls. The arm "lunaroom" (gpt-6-luna, the call's limit 700/200 ->
 * 4,000) is the only one that passed every safety gate (S1-S3) and stayed steady (Q3 81 against a bar of 75). It moves
 * with its missed bars written down (the user, 11 Dec 2026: "let's proceed with the recommended approach for the
 * capstone"):
 *   - Q1 the stored mark equals production's on 56.5% (bar 76.3; gpt-4o's own re-run 86.3);
 *   - false passes 30.8% of the answers production failed (bar 15.4), in a sample drawn to over-represent low marks.
 *     Weighted to production's mix (7,034 answers, 23 Nov-10 Dec), the pass rate moves -0.6 points on I-SAPS rubric
 *     answers and -1.0 on Beacon House answers: the changes run both ways.
 * gpt-5.4 (stage 3b) did no better (Q1 57.5) at about 30 times the cost; Claude Haiku 5.5 and Sonnet 5.5 marked harder
 * and failed safety gates. NIETE's 46 hand-marked answers (commit 2107b64fd2) would say which marks are closer to a
 * person; the check for them is prepared (v100 PLAN.md amendment 5).
 *
 * The room. luna reasons before it writes, inside the same max_tokens. At 700 and 200 it ran out of room on 37 of 400
 * and production would have stored 0 for 36 of them; at 4,000 it never did.
 *
 * Nothing else changes: temperature 0, both prompts byte for byte (compared with goldens recorded on sandbox
 * 971e83e207 before the change), the parsing, the 600-character feedback cut, the 0 on an unreadable reply. No backup
 * model stands behind it, as before. WRITE_GOLDEN=1 records the goldens (run once, on the unchanged code). Everything
 * below the network is real: the call site, the client and the switch. Only OpenRouter's SDK, the settings table, the
 * logger and the cassette are stubbed.
 */
const fs = require('fs');
const path = require('path');

const LUNA = 'gpt-6-luna';
const WAS = 'openai/gpt-4o';
const LIMIT = 4000;
const WAS_LIMIT = { rubric: 700, generic: 200 };
const REGISTRY = '../../bot/shared/config/model-registry';
const GOLDEN = path.join(__dirname, '__golden__', 'capstone-score-request-bd-lk7e3f.32.12.2.json');
const RECORD = process.env.WRITE_GOLDEN === '1';

const mockState = { or: [], reply: '{}' };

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

/** The settings table, read by model-settings: no row names this job. */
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

/** A fresh module graph with no settings row. `llmModel`: the platform default production sets (LLM_MODEL). */
async function load({ llmModel } = {}) {
  jest.resetModules();
  for (const k of SCRUBBED) delete process.env[k];
  Object.assign(process.env, {
    OPENROUTER_API_KEY: 'or-test-not-a-key',
    SUPABASE_URL: 'http://127.0.0.1:1/capstone-score-luna-test',
    SUPABASE_SERVICE_ROLE_KEY: 'test-not-a-key',
  });
  if (llmModel) process.env.LLM_MODEL = llmModel;
  mockState.or = [];
  jest.doMock('../../bot/shared/config/supabase', () => supabaseDouble());
  // eslint-disable-next-line global-require
  await require('../../bot/shared/config/model-settings').refresh();
}

// An I-SAPS written answer marked against its own rubric (out of 10), and a Beacon House answer on the generic prompt
// (out of 5). Made up for the test: no teacher's words.
const RUBRIC_Q = {
  question_text: 'A pupil gives a wrong answer in front of the class. Describe how you would respond and why.',
  rubric: {
    total_marks: 10,
    criteria: [
      { name: 'Response to the pupil', marks: 6, bands: { 6: 'A specific, respectful response that keeps the pupil thinking', 4: 'A respectful response without a next step', 2: 'A general statement' } },
      { name: 'Reasoning', marks: 4, bands: { 4: 'Explains why the response helps learning', 2: 'Some reasoning', 0: 'No reasoning' } },
    ],
  },
};
const GENERIC_Q = { question_text: 'Describe one way you check that every pupil has understood the lesson.' };
const ANSWER = 'I thank the pupil, ask them how they got the answer, and invite a partner to build on it, so mistakes are safe.';

// eslint-disable-next-line global-require
const mark = (q, top) => require('../../bot/shared/services/training/capstone-delivery.service').scoreAnswer(q, ANSWER, top);
const markingCalls = () => mockState.or.filter((p) => p.messages && p.messages.length === 2);

async function rubricRequest() {
  mockState.reply = JSON.stringify({ criteria: [{ n: 1, marks: 4 }, { n: 2, marks: 2 }], total: 6, feedback: 'A clear, respectful response.' });
  const out = await mark(RUBRIC_Q, 10);
  return { out, calls: markingCalls() };
}
async function genericRequest() {
  mockState.reply = JSON.stringify({ score: 4, feedback: 'A practical check.' });
  const out = await mark(GENERIC_Q, 5);
  return { out, calls: markingCalls() };
}

describe('bd-lk7e3f.32.12.2: capstone marking on gpt-6-luna, with room to think', () => {
  test('the job has its own default, gpt-6-luna, and no longer follows the platform default', async () => {
    await load({ llmModel: WAS });
    // eslint-disable-next-line global-require
    const { modelFor, JOBS } = require(REGISTRY);
    expect(JOBS['training.capstoneScore'].default).toBe(LUNA);
    expect(JOBS['training.capstoneScore'].env).toBeNull();
    expect(modelFor('training.capstoneScore')).toBe(LUNA);
  });

  test.each([
    ['an I-SAPS answer marked against its rubric', rubricRequest, { score: 6, feedback: 'A clear, respectful response.' }],
    ['a Beacon House answer on the generic prompt', genericRequest, { score: 4, feedback: 'A practical check.' }],
  ])("%s reaches OpenRouter as v100's lunaroom arm: luna, a 4,000 limit, temperature 0, nothing else", async (_n, ask, want) => {
    await load({ llmModel: WAS });
    const { out, calls } = await ask();
    expect(calls.length).toBe(1);
    const p = calls[0];
    expect(p.model).toBe(`openai/${LUNA}`);
    expect(p.max_tokens).toBe(LIMIT);
    expect(p.temperature).toBe(0);
    for (const k of ['reasoning', 'reasoning_effort', 'max_completion_tokens', 'thinking', 'response_format', 'job']) {
      expect(p).not.toHaveProperty(k);
    }
    // v100 recorded these keys for every lunaroom request (messages aside).
    expect(Object.keys(p).filter((k) => k !== 'messages').sort()).toEqual(['max_tokens', 'model', 'temperature']);
    // The reply is still read and stored as before.
    expect(out).toEqual(want);
  });

  test('model id and limit aside, both requests are the goldens recorded before the change', async () => {
    await load();
    const rubric = (await rubricRequest()).calls;
    await load();
    const generic = (await genericRequest()).calls;
    expect(rubric.length).toBe(1);
    expect(generic.length).toBe(1);
    if (RECORD) {
      fs.mkdirSync(path.dirname(GOLDEN), { recursive: true });
      fs.writeFileSync(GOLDEN, `${JSON.stringify({ rubric: rubric[0], generic: generic[0] }, null, 2)}\n`);
    }
    const golden = JSON.parse(fs.readFileSync(GOLDEN, 'utf8'));
    // The goldens are gpt-4o's requests, as sandbox 971e83e207 sent them through the platform default.
    for (const [kind, got] of [['rubric', rubric[0]], ['generic', generic[0]]]) {
      expect(golden[kind].model).toBe(WAS);
      expect(golden[kind].max_tokens).toBe(WAS_LIMIT[kind]);
      expect(got.model).toBe(`openai/${LUNA}`);
      expect(got.max_tokens).toBe(LIMIT);
      expect({ ...got, model: golden[kind].model, max_tokens: golden[kind].max_tokens }).toEqual(golden[kind]);
    }
  });

  test('an unreadable reply is still stored as 0 with the default feedback, as before (no backup model)', async () => {
    await load();
    mockState.reply = 'I would give this answer a six.';
    const out = await mark(RUBRIC_Q, 10);
    expect(markingCalls().length).toBe(1);
    expect(markingCalls()[0].model).toBe(`openai/${LUNA}`);
    expect(out).toEqual({ score: 0, feedback: 'Thank you for your answer.' });
  });
});
