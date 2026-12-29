/**
 * bd-lk7e3f.32.13.4 (v101) — NIETE's text lesson-plan parser (lp.extractText,
 * LessonPlanExtractionWorker.parseWithGPT4oMini) leaves gpt-4o-mini, which OpenAI retires on 14 Jan 2027, for
 * gpt-6-luna with room to finish.
 *
 * The request v101 checked (Amendment 1, arm "luna4k"; 24 real uploaded plans, each request built by production's own
 * code and sent through OpenRouter, as NIETE's production path is): the call site's own request with only the model id
 * and the output limit changed, {model: openai/gpt-6-luna, max_tokens: 4000, temperature: 0.3}. luna reasons before it
 * writes, inside the same max_tokens: at the old 1,200 it was cut off on 20 of 24; at 4,000 on none of the 21 compared
 * (1 of the 3 others).
 *
 * bd-lk7e3f.32.22 (29 Dec 2026): 4,000 was still too few for some long plans in use, and a reply cut off there loses the
 * end of the plan. The limit is 12,000 now; the model, the prompt and the temperature stay. The last test holds it.
 *
 * Moved with its missed bars written down (the user, 11 Dec 2026: "all nine"): T5, word overlap with production's own
 * gpt-4o-mini parse, 0.41 against a bar of 0.67 (T1-T4 and T6 pass); the pre-registered blind read was inconclusive
 * (void: about a third of the reader's citations held; R2 passes, 8.8 against 7.9). Reported only: after unblinding,
 * the cited omissions that held were 1 for luna against 27 for gpt-4o-mini, confirmed misstatements 1 against 4. About
 * twice as slow and twice the cost a call ($0.0016 against $0.0008).
 *
 * The prompt must not change: the request is compared with a golden recorded on sandbox 3071c8cafd before the change.
 * WRITE_GOLDEN=1 records it (run once, on the unchanged code). Everything below the network is real: the call site, the
 * client and its routing. Only OpenRouter's SDK, the settings table, storage and WhatsApp are stubbed.
 */

const fs = require('fs');
const path = require('path');

const LUNA = 'gpt-6-luna';
const WAS = 'gpt-4o-mini';
const LIMIT = 12000;
const WAS_LIMIT = 1200;
const REGISTRY = '../../bot/shared/config/model-registry';
const WORKER = '../../bot/workers/lesson-plan-extraction.worker';
const GOLDEN = path.join(__dirname, '__golden__', 'lp-extract-text-request-bd-lk7e3f.32.13.4.json');
const RECORD = process.env.WRITE_GOLDEN === '1';

// What the parser is asked to return, as the model would write it (one sentence before the object, as replies do).
const PARSED = {
  objectives: ['Students name the root, stem and leaf of a plant and say what each part does.'],
  prior_knowledge: ['Students have seen plants in the school garden.'],
  materials: ['A potted plant', 'Chart paper', 'Markers'],
  resources_detail: [],
  assessment_methods: ['Three students point to a part and say what it does.'],
  assessment_protocols: [],
  activities: [{ title: 'Warm-up', time: '5 min', description: 'Ask where plants get water from.' }],
  smart_analysis: { specific: true, measurable: true, achievable: true, relevant: true, time_bound: true },
  language: 'en',
  grade_level: '4',
  subject: 'Science',
  topic: 'Parts of a plant',
  is_lesson_plan: true,
  objectives_found: true,
  prior_knowledge_found: true,
  materials_found: true,
  assessment_found: true,
};

// What the stand-in model spends of its output limit: on thinking first, then on the answer.
const QUICK = { thinking: 0, answer: 2 };
const mockState = { or: [], rows: [], tokens: QUICK };

// OpenRouter, behind the OpenAI SDK the client wraps.
jest.mock('openai', () => function OpenAI() {
  return {
    chat: { completions: { create: async (params) => {
      mockState.or.push(params);
      const whole = `Here is the lesson plan as JSON:\n${JSON.stringify(mockState.parsed)}`;
      // gpt-6-luna thinks inside the same max_tokens: the answer gets what the thinking leaves, and is cut off there.
      const { thinking, answer } = mockState.tokens;
      const room = Math.max(0, params.max_tokens - thinking);
      const cut = room < answer;
      const content = cut ? whole.slice(0, Math.floor((whole.length * room) / answer)) : whole;
      const written = thinking + Math.min(room, answer);
      return {
        id: 'chatcmpl-test', object: 'chat.completion', created: 0, model: params.model,
        choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: cut ? 'length' : 'stop' }],
        usage: { prompt_tokens: 10, completion_tokens: written, total_tokens: 10 + written, cost: 0.0001 },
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

/** A fresh module graph: the real registry, client and worker; no settings row. */
async function load() {
  jest.resetModules();
  for (const k of SCRUBBED) delete process.env[k];
  Object.assign(process.env, {
    OPENROUTER_API_KEY: 'or-test-not-a-key',
    SUPABASE_URL: 'http://127.0.0.1:1/lp-extract-text-luna-test',
    SUPABASE_SERVICE_ROLE_KEY: 'test-not-a-key',
  });
  mockState.or = [];
  mockState.rows = [];
  mockState.parsed = PARSED;
  mockState.tokens = QUICK;
  jest.doMock('../../bot/shared/config/supabase', () => supabaseDouble());
  jest.doMock('../../bot/shared/storage/r2', () => ({
    downloadFromR2: async () => Buffer.from(''), uploadLessonPlanBuffer: async () => 'k', buildR2PublicUrl: () => 'u',
  }));
  jest.doMock('../../bot/shared/services/whatsapp.service', () => ({ sendMessage: async () => true }));
  // eslint-disable-next-line global-require
  await require('../../bot/shared/config/model-settings').refresh();
}

// A pasted plan in the shape teachers send (made up for this test; no teacher's text).
const PLAN_TEXT = [
  'Class 4 Science: Parts of a plant',
  'Duration: 40 minutes',
  'Objectives: Students will name the root, stem and leaf of a plant and say what each part does.',
  'Prior knowledge: Students have seen plants in the school garden.',
  'Materials: a potted plant, chart paper, markers.',
  'Activities:',
  '1. Warm-up (5 min): ask students where plants get water from.',
  '2. I do (10 min): show the potted plant and name each part.',
  '3. We do (15 min): in pairs, students label a drawing of a plant.',
  '4. You do (10 min): each student writes one sentence about each part.',
  'Assessment: ask three students to point to a part and say what it does.',
].join('\n');

// parseWithGPT4oMini, as the extraction worker calls it once it has the plan's text.
// eslint-disable-next-line global-require
const drive = () => require(WORKER).parseWithGPT4oMini(PLAN_TEXT);
const parseCalls = () => mockState.or.filter((p) => JSON.stringify(p.messages).includes('Extract structured lesson plan information'));

describe('bd-lk7e3f.32.13.4: the text lesson-plan parser on gpt-6-luna, with room to finish', () => {
  test('the registry default is gpt-6-luna', async () => {
    await load();
    // eslint-disable-next-line global-require
    const { modelFor, JOBS } = require(REGISTRY);
    expect(JOBS['lp.extractText'].default).toBe(LUNA);
    expect(modelFor('lp.extractText')).toBe(LUNA);
  });

  test("the call reaches OpenRouter as v101's luna arm with a 12,000 limit: luna, temperature 0.3, nothing else", async () => {
    await load();
    const out = await drive();
    const calls = parseCalls();
    expect(calls.length).toBe(1);
    const p = calls[0];
    expect(p.model).toBe(`openai/${LUNA}`);
    expect(p.max_tokens).toBe(LIMIT);
    expect(p.temperature).toBe(0.3);
    for (const k of ['reasoning', 'reasoning_effort', 'max_completion_tokens', 'thinking', 'output_config', 'response_format', 'job']) {
      expect(p).not.toHaveProperty(k);
    }
    // v101 recorded these keys at the network gate (messages aside).
    expect(Object.keys(p).filter((k) => k !== 'messages').sort()).toEqual(['max_tokens', 'model', 'temperature']);
    // The reply is still read as before: the {..} span after the leading sentence.
    expect(out).toEqual(PARSED);
  });

  test('model id and limit aside, the request is the golden recorded before the change', async () => {
    await load();
    await drive();
    const calls = parseCalls();
    expect(calls.length).toBe(1);
    if (RECORD) {
      fs.mkdirSync(path.dirname(GOLDEN), { recursive: true });
      fs.writeFileSync(GOLDEN, `${JSON.stringify(calls[0], null, 2)}\n`);
    }
    const golden = JSON.parse(fs.readFileSync(GOLDEN, 'utf8'));
    // The golden is gpt-4o-mini's request, as sandbox 3071c8cafd sent it.
    expect(golden.model).toBe(`openai/${WAS}`);
    expect(golden.max_tokens).toBe(WAS_LIMIT);
    expect(calls[0].model).toBe(`openai/${LUNA}`);
    expect(calls[0].max_tokens).toBe(LIMIT);
    expect({ ...calls[0], model: golden.model, max_tokens: golden.max_tokens }).toEqual(golden);
  });

  test('a long plan comes back whole: thinking and answer together need more than 4,000 (bd-lk7e3f.32.22)', async () => {
    await load();
    mockState.tokens = { thinking: 2500, answer: 3000 };
    const out = await drive();
    expect(parseCalls().length).toBe(1);
    expect(out).toEqual(PARSED);
  });
});
