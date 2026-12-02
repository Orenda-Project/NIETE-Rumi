/**
 * A model OpenRouter has withdrawn is answered by the job's fallback.
 *
 * On 1 Dec 2026 OpenRouter withdrew google/gemini-2.5-flash. Every call to it came back as a 404, and
 * the frozen fallback starts only on 401, 402, 429, 502, 503 and 504, so nothing stood behind it.
 *
 * The rule is kept as narrow as that failure. An ordinary 404 (a wrong model id, an account setting)
 * is something to fix, not to hide behind another model, and so is a 400.
 */
describe('a model withdrawn by OpenRouter', () => {
  // The message production received, word for word (the OpenAI SDK puts the status in front).
  const withdrawnText = (model) => `404 ${model} is no longer available on OpenRouter: no provider serves this model anymore. See available models at https://openrouter.ai/models`;
  const PRIMARY = 'google/withdrawn-model';
  const FALLBACK = 'openai/gpt-4o';
  const err = (status, message) => Object.assign(new Error(message), { status });

  let attempts;
  let logged;
  let failures; // one entry per attempt, in order; null means that attempt answers

  const load = (env = {}) => {
    jest.resetModules();
    attempts = [];
    logged = [];
    failures = [];
    Object.assign(process.env, {
      OPENROUTER_API_KEY: 'k', LLM_PROVIDER: 'openrouter', LLM_FALLBACK_OFF: '', ...env,
    });
    jest.doMock('openai', () => class FakeOpenAI {
      constructor() {
        this.chat = { completions: { create: async (params) => {
          const failure = failures[attempts.length];
          attempts.push(params.model);
          if (failure) throw failure;
          return {
            model: params.model,
            usage: { prompt_tokens: 1, completion_tokens: 1 },
            choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }],
          };
        } } };
      }
    });
    jest.doMock('@anthropic-ai/sdk', () => class FakeAnthropic {});
    jest.doMock('../shared/utils/structured-logger', () => ({
      logEvent: (event, payload) => logged.push({ event, payload }),
      logToFile: () => {},
      logger: { info() {}, warn() {}, error() {} },
      getCurrentCorrelationId: () => 'test-correlation',
      runWithCorrelation: (id, fn) => fn(),
      generateCorrelationId: () => 'test-correlation',
    }));
    return require('../shared/services/llm-client');
  };

  const call = (client, extra = { fallbackModel: FALLBACK }) => client.getClient().chat.completions
    .create({ model: PRIMARY, messages: [], ...extra });

  const savedEnv = {};
  beforeEach(() => {
    ['OPENROUTER_API_KEY', 'LLM_PROVIDER', 'LLM_FALLBACK_OFF'].forEach((k) => { savedEnv[k] = process.env[k]; });
  });
  afterEach(() => {
    jest.resetModules();
    Object.entries(savedEnv).forEach(([k, v]) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; });
  });

  it('is answered by the fallback, and the log says why', async () => {
    const client = load();
    failures = [err(404, withdrawnText(PRIMARY))];
    const res = await call(client);
    expect(attempts).toEqual([PRIMARY, FALLBACK]);
    expect(res.usage).toMatchObject({ provider_fallback: true, provider_fallback_to: FALLBACK });
    const event = logged.find((l) => l.event === 'llm.vendor_fallback');
    expect(event.payload).toMatchObject({ from: PRIMARY, to: FALLBACK, status: 404 });
    expect(event.payload.reason).toContain('is no longer available on OpenRouter');
  });

  it('is recognised when the error carries statusCode instead of status', async () => {
    const client = load();
    failures = [Object.assign(new Error(withdrawnText(PRIMARY)), { statusCode: 404 })];
    await call(client);
    expect(attempts).toEqual([PRIMARY, FALLBACK]);
  });

  it.each([
    ['a plain 404', 404, '404 Not Found'],
    ['a 404 for a wrong model id', 404, `404 ${PRIMARY} is not a valid model ID`],
    ['a 404 for an account setting', 404, '404 No endpoints found matching your data policy.'],
    ['a 404 with only part of the message', 404, `404 ${PRIMARY} is no longer available`],
    ['a 404 with no message', 404, ''],
    ['a 400 with the same words', 400, withdrawnText(PRIMARY)],
    ['a 403 with the same words', 403, withdrawnText(PRIMARY)],
  ])('%s is not sent to the fallback', async (_name, status, message) => {
    const client = load();
    const failure = err(status, message);
    failures = [failure];
    await expect(call(client)).rejects.toBe(failure);
    expect(attempts).toEqual([PRIMARY]);
    expect(logged.filter((l) => l.event === 'llm.vendor_fallback')).toEqual([]);
  });

  it('still fails when LLM_FALLBACK_OFF=1', async () => {
    const client = load({ LLM_FALLBACK_OFF: '1' });
    const failure = err(404, withdrawnText(PRIMARY));
    failures = [failure];
    await expect(call(client)).rejects.toBe(failure);
    expect(attempts).toEqual([PRIMARY]);
  });

  it('still fails when the job has no fallback', async () => {
    const client = load();
    const failure = err(404, withdrawnText(PRIMARY));
    failures = [failure];
    await expect(call(client, { fallbackModel: null })).rejects.toBe(failure);
    expect(attempts).toEqual([PRIMARY]);
  });

  it('does not call the same withdrawn model a second time', async () => {
    const client = load();
    const failure = err(404, withdrawnText(PRIMARY));
    failures = [failure];
    await expect(call(client, { fallbackModel: PRIMARY })).rejects.toBe(failure);
    expect(attempts).toEqual([PRIMARY]);
  });

  it('shows both errors when the fallback fails too', async () => {
    const client = load();
    const first = err(404, withdrawnText(PRIMARY));
    failures = [first, err(503, 'fallback is down')];
    const thrown = await call(client).catch((e) => e);
    expect(attempts).toEqual([PRIMARY, FALLBACK]);
    expect(thrown.message).toContain('fallback is down');
    expect(thrown.message).toContain(`after ${PRIMARY} was unusable`);
    expect(thrown.message).toContain('is no longer available on OpenRouter');
    expect(thrown.cause).toBe(first);
  });

  it('sends a call once when the model answers', async () => {
    const client = load();
    const res = await call(client);
    expect(attempts).toEqual([PRIMARY]);
    expect(res.usage.provider_fallback).toBeUndefined();
  });
});
