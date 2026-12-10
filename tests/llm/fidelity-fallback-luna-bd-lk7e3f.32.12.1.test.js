/**
 * bd-lk7e3f.32.12.1 — NIETE's fidelity fallback (coaching.fidelityFallback) leaves gpt-4o-mini, which OpenAI retires on
 * 14 Jan 2027, for gpt-6-luna, with room to think.
 *
 * Checked on 10 Dec 2026 (v100: 30 real production sessions x 2 runs, each request built by production's own code), by
 * the rule fixed before any call: the arm "lunaroom" (gpt-6-luna, the call's limit 1,200 -> 4,000) cleared every gate.
 * F1 no shape failure (gpt-4o-mini 0), F2 evidence complete on 100% (gpt-4o-mini 93.3%), F3 non-English letters in 10 of
 * 60 replies (gpt-4o-mini 17), at $0.00051 a call against $0.00077, and the cheapest arm that cleared.
 *
 * The room. luna reasons before it writes, inside the same max_completion_tokens. At the call's 1,200 it was cut off on
 * 8 of 60 (only the code's JSON repair saved those). At 4,000 it stopped on its own every time: completion tokens median
 * 848, at most 1,787 (reasoning at most 899).
 *
 * Reported by v100, deciding nothing: luna's estimate sits about 33 points below production's stored one. It is shown
 * only when the engine's own measurement is missing, which was the case for none of the 30 sessions drawn.
 *
 * Nothing else changes: v100's arm sent exactly max_completion_tokens, model and temperature 0.3 (no reasoning setting),
 * and so does this call. Everything below the network is real: the call site, the client and the switch. Only
 * OpenRouter's SDK and the settings table are stubbed.
 */

const LUNA = 'gpt-6-luna';
const WAS = 'gpt-4o-mini';
const LIMIT = 4000;
const REGISTRY = '../../bot/shared/config/model-registry';

const mockState = { or: [], rows: [] };

// OpenRouter, behind the OpenAI SDK the client wraps: every call answers with a fidelity estimate.
jest.mock('openai', () => function OpenAI() {
  return {
    chat: { completions: { create: async (params) => {
      mockState.or.push(params);
      const content = JSON.stringify({
        score: 72,
        overall_commentary: 'The plan was mostly followed.',
        evidence: [{ aspect: 'Plant walk', planned: 'Look at a plant', executed: 'Students looked at a plant', timestamp: '00:20-01:00' }],
        strengths: ['The planned activity happened.'],
        gaps: ['The closing was skipped.'],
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

/** A fresh module graph. `retired`: the registry answers gpt-4o-mini for this job, i.e. what the call site sent before. */
async function load({ retired = false } = {}) {
  jest.resetModules();
  for (const k of SCRUBBED) delete process.env[k];
  Object.assign(process.env, {
    OPENROUTER_API_KEY: 'or-test-not-a-key',
    SUPABASE_URL: 'http://127.0.0.1:1/fidelity-fallback-luna-test',
    SUPABASE_SERVICE_ROLE_KEY: 'test-not-a-key',
  });
  mockState.or = [];
  mockState.rows = [];
  jest.doMock('../../bot/shared/config/supabase', () => supabaseDouble());
  if (retired) {
    jest.doMock(REGISTRY, () => {
      const real = jest.requireActual(REGISTRY);
      return { ...real, modelFor: (job, ctx) => (job === 'coaching.fidelityFallback' ? WAS : real.modelFor(job, ctx)) };
    });
  } else {
    jest.dontMock(REGISTRY);
  }
  // eslint-disable-next-line global-require
  await require('../../bot/shared/config/model-settings').refresh();
}

const PLAN = {
  topic: 'Parts of a plant',
  subject: 'Science',
  objectives: ['Students name the root, stem and leaf of a plant.'],
  activities: [{ name: 'Plant walk', description: 'Students look at a real plant and name its parts.' }],
  materials: ['A potted plant'],
};
const TRANSCRIPT = '[00:00] Teacher: Today we will look at a plant. [00:20] Student: This is the leaf. [01:00] Teacher: Good, and this?';

// _generateFidelityAssessment, as the analysis calls it when the main scoring returned no fidelity block.
// eslint-disable-next-line global-require
const drive = () => require('../../bot/shared/services/gpt5-mini.service')._generateFidelityAssessment(TRANSCRIPT, {}, PLAN);
const fidelityCalls = () => mockState.or.filter((p) => JSON.stringify(p.messages).includes('auditing how faithfully'));

describe('bd-lk7e3f.32.12.1: the fidelity fallback on gpt-6-luna, with room to think', () => {
  test('the registry default is gpt-6-luna', async () => {
    await load();
    // eslint-disable-next-line global-require
    const { modelFor, JOBS } = require(REGISTRY);
    expect(JOBS['coaching.fidelityFallback'].default).toBe(LUNA);
    expect(modelFor('coaching.fidelityFallback')).toBe(LUNA);
  });

  test("the call reaches OpenRouter as v100's lunaroom arm: luna, a 4,000 limit, temperature 0.3, nothing else", async () => {
    await load();
    const out = await drive();
    const calls = fidelityCalls();
    expect(calls.length).toBe(1);
    const p = calls[0];
    expect(p.model).toBe(`openai/${LUNA}`);
    expect(p.max_completion_tokens).toBe(LIMIT);
    expect(p.temperature).toBe(0.3);
    for (const k of ['reasoning', 'reasoning_effort', 'max_tokens', 'thinking', 'output_config', 'response_format']) expect(p).not.toHaveProperty(k);
    // v100 recorded these keys at the network gate (messages aside).
    expect(Object.keys(p).filter((k) => k !== 'messages').sort()).toEqual(['max_completion_tokens', 'model', 'temperature']);
    // The reply is still read as before.
    expect(out.score).toBe(72);
    expect(out.max_score).toBe(100);
  });

  test('model id aside, luna is sent the request gpt-4o-mini was sent', async () => {
    await load({ retired: true });
    await drive();
    const before = fidelityCalls();
    await load();
    await drive();
    const after = fidelityCalls();
    expect(before.length).toBe(1);
    expect(after.length).toBe(1);
    const { model: was, ...rest } = before[0];
    const { model: now, ...restNow } = after[0];
    expect(was).toBe(`openai/${WAS}`);
    expect(now).toBe(`openai/${LUNA}`);
    expect(restNow).toEqual(rest);
  });
});
