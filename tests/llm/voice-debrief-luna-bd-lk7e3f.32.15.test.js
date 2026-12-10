/**
 * bd-lk7e3f.32.15 — NIETE's voice debrief (coaching.voiceDebrief) leaves gpt-4o, which OpenAI retires on 14 Jan 2027,
 * for gpt-6-luna, with more room to think.
 *
 * Checked on 9 Dec 2026 (v97: 32 real production debriefs x 2 runs, each request built by production's own code):
 * gpt-6-luna delivered 64 of 64, none cut off, no confirmed invented classroom moment (gpt-4o 1), every plan figure
 * right, every note in the 45-105 s band, at about $1.38 a week against gpt-4o's $24.20. It missed one gate by one
 * script: 4 of its Urdu scripts in one run carried a digit (gpt-4o 3), and every one was the lesson-plan figure, which
 * this prompt's own fidelity rule asks for exactly ("42.9%"). The user's decision, 10 Dec 2026, with that bar missed:
 * move to luna, with more token room.
 *
 * The room. luna reasons before it writes, inside the same max_completion_tokens. Under the call's 1,500 it used up to
 * 1,343 (1,020 of them reasoning; median 700), so about 160 tokens were left on the longest call. The call now asks for
 * 8,000: the script's own 1,500, as before, plus 6,500 for reasoning, the budget the main bot's writer gives a reasoning
 * model (bd-421yz: a model that spent its whole allowance thinking once sent a teacher 11 seconds of audio). That is
 * 6.4 times the most reasoning v97 saw, and 3.8 times the longest script (393 tokens).
 *
 * Nothing else changes: v97's luna arm sent exactly max_completion_tokens, model and temperature 0.7 (no reasoning
 * setting), and so does this call; only the limit is raised. (Sandbox also carries bd-r2uzg1.18.10's JSON voice note,
 * which adds response_format to this request; v97 did not test that. It travels with its own change.)
 *
 * Everything below the network is real: the call site, the client and the switch. Only OpenRouter's SDK and the
 * settings table are stubbed.
 */

const LUNA = 'gpt-6-luna';
const WAS = 'gpt-4o';
const LIMIT = 1500 + 6500;
const REGISTRY = '../../bot/shared/config/model-registry';

const mockState = { or: [], rows: [] };

// OpenRouter, behind the OpenAI SDK the client wraps: every call answers with a four-part voice note.
jest.mock('openai', () => function OpenAI() {
  return {
    chat: { completions: { create: async (params) => {
      mockState.or.push(params);
      const content = JSON.stringify({
        greeting: 'السلام علیکم۔',
        strength: 'آپ نے بچوں سے سوال پوچھے۔',
        growth: 'اگلی بار جواب کے بعد تھوڑا انتظار کریں۔',
        closing: 'شکریہ۔',
      });
      return {
        id: 'chatcmpl-test', object: 'chat.completion', created: 0, model: params.model,
        choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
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
    in: async () => ({ data: mockState.rows, error: null }),
    single: async () => ({ data: null, error: null }),
    maybeSingle: async () => ({ data: null, error: null }),
  };
  return q;
}

const SCRUBBED = ['OPENROUTER_API_KEY', 'OPENROUTER_API_KEY_FALLBACK', 'OPENAI_API_KEY', 'OPENAI_BASE_URL',
  'LLM_PROVIDER', 'LLM_MODEL', 'LLM_JOB_MODELS', 'LLM_FALLBACK_OFF', 'E2E_CASSETTE'];
const OLD_ENV = { ...process.env };
afterEach(() => { process.env = { ...OLD_ENV }; });

/** A fresh module graph. `retired`: the registry answers gpt-4o for this job, i.e. what the call site sent before. */
async function load({ retired = false } = {}) {
  jest.resetModules();
  for (const k of SCRUBBED) delete process.env[k];
  Object.assign(process.env, {
    OPENROUTER_API_KEY: 'or-test-not-a-key',
    SUPABASE_URL: 'http://127.0.0.1:1/voice-debrief-luna-test',
    SUPABASE_SERVICE_ROLE_KEY: 'test-not-a-key',
  });
  mockState.or = [];
  mockState.rows = [];
  jest.doMock('../../bot/shared/config/supabase', () => supabaseDouble());
  if (retired) {
    jest.doMock(REGISTRY, () => {
      const real = jest.requireActual(REGISTRY);
      return { ...real, modelFor: (job, ctx) => (job === 'coaching.voiceDebrief' ? WAS : real.modelFor(job, ctx)) };
    });
  } else {
    jest.dontMock(REGISTRY);
  }
  // eslint-disable-next-line global-require
  await require('../../bot/shared/config/model-settings').refresh();
}

const DATA = {
  analysis: { framework: 'fico', scores: { overall_percentage: 60 }, strengths: ['Asked the class questions'] },
  conversation: null,
  hasLessonPlan: false,
};
const TRANSCRIPT = '[00:00] Teacher: آج ہم پودوں کے بارے میں پڑھیں گے۔ [00:20] Student: پودے پانی پیتے ہیں۔';

// summarizeForVoiceDebrief, as the report generator calls it for an Urdu observation.
// eslint-disable-next-line global-require
const drive = () => require('../../bot/shared/services/gpt5-mini.service').summarizeForVoiceDebrief(DATA, 'ur', { transcript: TRANSCRIPT });
const voiceCalls = () => mockState.or.filter((p) => JSON.stringify(p.messages).includes('90-second voice message script'));

describe('bd-lk7e3f.32.15: the voice debrief on gpt-6-luna, with room to think', () => {
  test('the registry default is gpt-6-luna', async () => {
    await load();
    // eslint-disable-next-line global-require
    const { modelFor, JOBS } = require(REGISTRY);
    expect(JOBS['coaching.voiceDebrief'].default).toBe(LUNA);
    expect(modelFor('coaching.voiceDebrief')).toBe(LUNA);
  });

  test("the call reaches OpenRouter as v97's luna arm with the limit raised to 8,000", async () => {
    await load();
    await drive();
    const calls = voiceCalls();
    expect(calls.length).toBeGreaterThan(0);
    for (const p of calls) {
      expect(p.model).toBe(`openai/${LUNA}`);
      expect(p.max_completion_tokens).toBe(LIMIT);
      expect(p.temperature).toBe(0.7);
      for (const k of ['reasoning', 'reasoning_effort', 'max_tokens', 'thinking', 'output_config']) expect(p).not.toHaveProperty(k);
      // v97 recorded these keys at the network gate (messages aside; response_format is sandbox's JSON voice note).
      expect(Object.keys(p).filter((k) => k !== 'messages' && k !== 'response_format').sort())
        .toEqual(['max_completion_tokens', 'model', 'temperature']);
    }
  });

  test('model id aside, luna is sent the request gpt-4o was sent', async () => {
    await load({ retired: true });
    await drive();
    const before = voiceCalls();
    await load();
    await drive();
    const after = voiceCalls();
    expect(before.length).toBeGreaterThan(0);
    expect(after.length).toBe(before.length);
    after.forEach((p, i) => {
      const { model: was, ...rest } = before[i];
      const { model: now, ...restNow } = p;
      expect(was).toBe(`openai/${WAS}`);
      expect(now).toBe(`openai/${LUNA}`);
      expect(restNow).toEqual(rest);
    });
  });
});
