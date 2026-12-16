/**
 * bd-lk7e3f.18 — Claude Sonnet 5.5 thinks by default, and its thinking is switched off with `between_tools`.
 *
 * The switch treats a Claude model that thinks by default in two ways: under a small output limit it switches thinking
 * off (or holds it to low effort where it cannot be switched off), and a job with an effort of its own (JOB_EFFORT) asks
 * for that effort. Sonnet 5.5 was missing from the list, so neither reached it: moved under a small limit it kept
 * thinking (7 of 8 voice-debrief calls thought under a 3,000-token limit), and with nothing sent about effort it thought
 * 7,697 to 13,540 tokens on the coaching report and was cut off on all 8 lessons, where low effort thought 0.
 *
 * Adding it to the list alone would break it: Sonnet 5.5 refuses `thinking: {type: 'disabled'}` with a 400
 * ("thinking.type.disabled is not supported for this model"). Its off switch is `{type: 'between_tools'}`, accepted at
 * effort high or below, with no other field beside it (Anthropic's Sonnet 5.5 migration guide). So the facade sends
 * that for Sonnet 5.5, and nothing above high, where the request runs the model's own default rather than failing.
 *
 * Unchanged, and held here: the board-pattern papers, which run on Sonnet 5.5 today and ask low effort themselves; a
 * call that says what it wants about thinking; and Sonnet 5, Haiku 5.5 and Opus 5.5 exactly as before.
 *
 * Everything below the network is real: the client, the switch and the facade. Only the vendors, the settings table
 * and the log sink are stubbed, at the boundary (as job-effort.test.js).
 */
const mockState = { or: [], an: [], events: [], rows: [] };

jest.mock('openai', () => function OpenAI() {
  return {
    chat: { completions: { create: async (params) => {
      mockState.or.push(params);
      return { choices: [{ index: 0, message: { role: 'assistant', content: '{"from":"openrouter"}' }, finish_reason: 'stop' }], usage: { cost: 0.001 } };
    } } },
  };
});

jest.mock('@anthropic-ai/sdk', () => function Anthropic() {
  return {
    messages: { create: async (req) => {
      mockState.an.push(req);
      return {
        id: 'msg_1', model: req.model, stop_reason: 'end_turn',
        content: [{ type: 'text', text: '{"lesson_throughline_en":"x","significant_moments":[]}' }], usage: { input_tokens: 400, output_tokens: 30 },
      };
    } },
  };
});

jest.mock('../../bot/shared/config/supabase', () => ({
  from: () => ({ select: () => ({ in: async () => ({ data: mockState.rows, error: null }) }) }),
}));
jest.mock('../../bot/shared/utils/structured-logger', () => ({
  logEvent: (name, data) => mockState.events.push({ name, data }),
  getCurrentCorrelationId: () => 'corr-1',
}));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: () => {} }));
jest.mock('../../bot/shared/services/e2e-cassette', () => ({
  mode: () => 'off', wrapChatCompletions: () => {},
}));

const OLD_ENV = { ...process.env };

function load(env = {}) {
  jest.resetModules();
  for (const k of ['ANTHROPIC_API_KEY', 'OPENROUTER_API_KEY', 'OPENAI_API_KEY', 'LLM_PROVIDER', 'LLM_JOB_MODELS',
    'LLM_FALLBACK_OFF', 'LLM_DIRECT_FALLBACK_MODEL']) delete process.env[k];
  Object.assign(process.env, {
    OPENROUTER_API_KEY: 'or-key', SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'test',
    ...env,
  });
  // eslint-disable-next-line global-require
  return require('../../bot/shared/services/llm-client');
}

async function loadWithSettings(env, rows = []) {
  mockState.rows = rows;
  const mod = load(env);
  // eslint-disable-next-line global-require
  await require('../../bot/shared/config/model-settings').refresh();
  return mod;
}

// eslint-disable-next-line global-require
const facade = () => require('../../bot/shared/services/anthropic-native-facade');

const JOB = 'coaching.reflectiveCorpus';  // the one job with an effort of its own (JOB_EFFORT: low)
const SONNET55 = 'anthropic-direct/claude-sonnet-5-5';
const msgs = [{ role: 'system', content: 'Extract the moments.' }, { role: 'user', content: 'LESSON TRANSCRIPT:\n...' }];
const ask = (extra = {}) => ({
  model: 'deepseek/deepseek-v3.2', job: JOB, messages: msgs, response_format: { type: 'json_object' },
  max_tokens: 3000, temperature: 0.7, ...extra,
});
const moveTo = (job, model) => ({ ANTHROPIC_API_KEY: 'grant-key', LLM_JOB_MODELS: JSON.stringify({ [job]: model }) });
const one = [{ role: 'user', content: 'x' }];

beforeEach(() => {
  mockState.or = []; mockState.an = []; mockState.events = []; mockState.rows = [];
});
afterEach(() => { process.env = { ...OLD_ENV }; });

// ---------------------------------------------------------------------------------------------
describe('the facade knows Sonnet 5.5 thinks by default', () => {
  test('it thinks by default, and it is not a model whose thinking cannot be switched off', () => {
    const { thinksByDefault, alwaysThinks } = facade();
    expect(thinksByDefault('claude-sonnet-5-5')).toBe(true);
    expect(thinksByDefault(SONNET55)).toBe(true);
    expect(alwaysThinks('claude-sonnet-5-5')).toBe(false);
  });

  test('the neighbours are unchanged: Sonnet 5, Haiku 5.5, Opus 5.5, Haiku 4.5', () => {
    const { thinksByDefault, alwaysThinks } = facade();
    expect(thinksByDefault('claude-sonnet-5')).toBe(true);
    expect(thinksByDefault('claude-haiku-5-5')).toBe(true);
    expect(thinksByDefault('claude-opus-5-5')).toBe(true);
    expect(alwaysThinks('claude-opus-5-5')).toBe(true);
    expect(thinksByDefault('claude-haiku-4-5')).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------
describe("thinking off on Sonnet 5.5 is sent as its own off switch, never `disabled`", () => {
  test('reasoning off becomes thinking between_tools, alone', () => {
    const out = facade().toNativeRequest({ model: 'claude-sonnet-5-5', max_tokens: 1000, reasoning: { enabled: false }, messages: one });
    expect(out.thinking).toEqual({ type: 'between_tools' });
    expect(out.output_config).toBeUndefined();
  });

  test('above high effort it cannot be switched off: no thinking field, the effort as asked', () => {
    const out = facade().toNativeRequest({ model: 'claude-sonnet-5-5', max_tokens: 1000, reasoning: { enabled: false, effort: 'xhigh' }, messages: one });
    expect(out.thinking).toBeUndefined();
    expect(out.output_config).toEqual({ effort: 'xhigh' });
  });

  test('at high effort or below it is switched off, and the effort goes with it', () => {
    const out = facade().toNativeRequest({ model: 'claude-sonnet-5-5', max_tokens: 1000, reasoning: { enabled: false, effort: 'high' }, messages: one });
    expect(out.thinking).toEqual({ type: 'between_tools' });
    expect(out.output_config).toEqual({ effort: 'high' });
  });

  test('a thinking setting of the caller\'s own is sent as given', () => {
    const out = facade().toNativeRequest({ model: 'claude-sonnet-5-5', max_tokens: 1000, thinking: { type: 'adaptive' }, messages: one });
    expect(out.thinking).toEqual({ type: 'adaptive' });
  });

  test('unchanged: Sonnet 5 and Haiku 5.5 get `disabled`, Opus 5.5 nothing', () => {
    const t = (model) => facade().toNativeRequest({ model, max_tokens: 1000, reasoning: { enabled: false }, messages: one }).thinking;
    expect(t('claude-sonnet-5')).toEqual({ type: 'disabled' });
    expect(t('claude-haiku-5-5')).toEqual({ type: 'disabled' });
    expect(t('claude-opus-5-5')).toBeUndefined();
  });

  test("unchanged: the board-pattern papers' own request on Sonnet 5.5 (low effort, temperature dropped, no thinking field)", () => {
    const out = facade().toNativeRequest({
      model: 'claude-sonnet-5-5', max_tokens: 32000, temperature: 0.7, response_format: { type: 'json_object' },
      reasoning: { effort: 'low' }, messages: one,
    });
    expect(out.output_config).toEqual({ effort: 'low' });
    expect(out.thinking).toBeUndefined();
    expect(out.temperature).toBeUndefined();
    expect(out.max_tokens).toBe(32000);
  });
});

// ---------------------------------------------------------------------------------------------
describe('a job the switch moves to Sonnet 5.5', () => {
  test('under the small limit: thinking switched off with between_tools', async () => {
    const { getClient } = await loadWithSettings(moveTo(JOB, SONNET55));
    await getClient().chat.completions.create(ask({ max_tokens: 500 }));
    expect(mockState.an).toHaveLength(1);
    expect(mockState.an[0].model).toBe('claude-sonnet-5-5');
    expect(mockState.an[0].thinking).toEqual({ type: 'between_tools' });
    expect(mockState.an[0].output_config).toBeUndefined();
  });

  test("over the small limit: the job's own effort reaches it (lesson moments: low), thinking left to the model", async () => {
    const { getClient } = await loadWithSettings(moveTo(JOB, SONNET55));
    await getClient().chat.completions.create(ask());
    expect(mockState.an).toHaveLength(1);
    expect(mockState.an[0].output_config).toEqual({ effort: 'low' });
    expect(mockState.an[0].thinking).toBeUndefined();
    expect(mockState.an[0].max_tokens).toBe(6000);
  });

  test('moved by the settings row, the same', async () => {
    const { getClient } = await loadWithSettings({ ANTHROPIC_API_KEY: 'grant-key' },
      [{ key: 'llm_per_job', value: { [JOB]: SONNET55 } }]);
    await getClient().chat.completions.create(ask({ max_tokens: 500 }));
    expect(mockState.an[0].thinking).toEqual({ type: 'between_tools' });
  });

  test('a call that says what it wants about thinking keeps it', async () => {
    const { getClient } = await loadWithSettings(moveTo(JOB, SONNET55));
    await getClient().chat.completions.create(ask({ max_tokens: 500, reasoning: { effort: 'medium' } }));
    expect(mockState.an[0].output_config).toEqual({ effort: 'medium' });
    expect(mockState.an[0].thinking).toBeUndefined();
  });

  test('unchanged: moved to Sonnet 5 under the small limit, thinking `disabled` as before', async () => {
    const { getClient } = await loadWithSettings(moveTo(JOB, 'anthropic-direct/claude-sonnet-5'));
    await getClient().chat.completions.create(ask({ max_tokens: 500 }));
    expect(mockState.an[0].thinking).toEqual({ type: 'disabled' });
  });
});
