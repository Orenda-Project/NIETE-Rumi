'use strict';
/**
 * bd-lk7e3f.35.1 — a cost event says how much of a call came from the cache and how much of its
 * output was thinking.
 *
 * The 18 Dec cost sweep could not read either from the logs. `tokensIn` on the direct lane is fresh
 * input + cache reads + cache writes in one number (the facade's mapping), and `tokensOut` includes
 * any thinking, so a job that pays half price for its input and a job that pays full price looked
 * the same, and nobody could say how much of a Sonnet job's output was hidden thinking: the one
 * number that sizes a lower-effort setting before anyone spends on a check. The usage already
 * carries all three counts; the recorder dropped them.
 *
 * Read in both shapes a caller hands in: the OpenAI-shaped usage every client returns
 * (`prompt_tokens_details.cached_tokens` / `.cache_write_tokens`,
 * `completion_tokens_details.reasoning_tokens`), and Anthropic's own (`cache_read_input_tokens`,
 * `cache_creation_input_tokens`, `output_tokens_details.thinking_tokens`), which the data analyst
 * passes. A count the usage does not report is left out, never written as 0: an empty field means
 * "not reported", a 0 means "reported none".
 *
 * Nothing under change is mocked: events are read where they leave the process, at the log sink
 * (pino, which the root suite maps to tests/__mocks__/pino.js).
 */
const { fromNativeResponse } = require('../../bot/shared/services/anthropic-native-facade');

const sl = () => require('../../bot/shared/utils/structured-logger');
const sunk = () => sl().logger.info.mock.calls.map(([o]) => o).filter((o) => o && typeof o === 'object');
const costEvents = () => sunk().filter((o) => o.event === 'api.cost.incurred');
const record = (response, extra = { job: 'chat.respond' }) => require('../../bot/shared/utils/model-cost')
  .recordModelCost('claude-sonnet-5', response, Date.now(), extra);

beforeEach(() => { sl().logger.info.mockClear(); });

describe('a cost event carries the cache split and the thinking count (bd-lk7e3f.35.1)', () => {
  test('a direct-lane reply: cache reads, cache writes and thinking, as the facade mapped them', () => {
    const mapped = fromNativeResponse({
      model: 'claude-sonnet-5',
      stop_reason: 'end_turn',
      content: [{ type: 'text', text: 'ok' }],
      usage: {
        input_tokens: 1000,
        cache_creation_input_tokens: 2000,
        cache_read_input_tokens: 30000,
        output_tokens: 500,
        output_tokens_details: { thinking_tokens: 300 },
      },
    });
    record(mapped, { lane: 'anthropic-direct', job: 'lp.author' });
    expect(costEvents()).toHaveLength(1);
    const e = costEvents()[0];
    expect(e.tokensIn).toBe(33000); // unchanged: fresh + reads + writes, as before
    expect(e.tokensOut).toBe(500); // unchanged: thinking included, as billed
    expect(e.cachedTokensIn).toBe(30000);
    expect(e.cacheWriteTokensIn).toBe(2000);
    expect(e.thinkingTokensOut).toBe(300);
    expect(e.estimatedCostUsd).toBeCloseTo(mapped.usage.cost, 12); // unchanged
  });

  test('a reported zero is written as 0 (the facade always reports all three)', () => {
    const mapped = fromNativeResponse({
      model: 'claude-sonnet-5', stop_reason: 'end_turn', content: [{ type: 'text', text: 'ok' }],
      usage: { input_tokens: 4220, output_tokens: 197 },
    });
    record(mapped);
    const e = costEvents()[0];
    expect(e.cachedTokensIn).toBe(0);
    expect(e.cacheWriteTokensIn).toBe(0);
    expect(e.thinkingTokensOut).toBe(0);
  });

  test('an OpenRouter or OpenAI reply: the same fields from the OpenAI-shaped usage', () => {
    record({
      model: 'openai/gpt-5.4-mini',
      usage: {
        cost: 0.002, prompt_tokens: 11225, completion_tokens: 4229,
        prompt_tokens_details: { cached_tokens: 5400 },
        completion_tokens_details: { reasoning_tokens: 3100 },
      },
    }, { job: 'coaching.pedagogy' });
    const e = costEvents()[0];
    expect(e.cachedTokensIn).toBe(5400);
    expect(e.thinkingTokensOut).toBe(3100);
    expect(e).not.toHaveProperty('cacheWriteTokensIn'); // not reported, so not written
  });

  test("Anthropic's own usage shape (the data analyst's): read under its own names", () => {
    record({
      model: 'claude-sonnet-5',
      usage: {
        cost: 0.01, input_tokens: 800, output_tokens: 900,
        cache_read_input_tokens: 12000, cache_creation_input_tokens: 3000,
        output_tokens_details: { thinking_tokens: 450 },
      },
    }, { job: 'data_analyst', lane: 'anthropic-direct' });
    const e = costEvents()[0];
    expect(e.tokensIn).toBe(800); // unchanged: this shape's input_tokens, as before
    expect(e.cachedTokensIn).toBe(12000);
    expect(e.cacheWriteTokensIn).toBe(3000);
    expect(e.thinkingTokensOut).toBe(450);
  });

  test('a usage that reports none of them: none are written, nothing is invented', () => {
    record({ model: 'deepseek/deepseek-v3.2', usage: { prompt_tokens: 7, completion_tokens: 3 } });
    const e = costEvents()[0];
    expect(e.tokensIn).toBe(7);
    expect(e).not.toHaveProperty('cachedTokensIn');
    expect(e).not.toHaveProperty('cacheWriteTokensIn');
    expect(e).not.toHaveProperty('thinkingTokensOut');
  });

  test('odd values (a string, a negative, NaN, a details field that is not an object) are left out, and nothing throws', () => {
    expect(() => record({
      model: 'x',
      usage: {
        prompt_tokens: 10, completion_tokens: 2,
        prompt_tokens_details: { cached_tokens: '5', cache_write_tokens: -1 },
        completion_tokens_details: 'none',
        output_tokens_details: { thinking_tokens: NaN },
      },
    })).not.toThrow();
    const e = costEvents()[0];
    expect(e.tokensIn).toBe(10);
    expect(e).not.toHaveProperty('cachedTokensIn');
    expect(e).not.toHaveProperty('cacheWriteTokensIn');
    expect(e).not.toHaveProperty('thinkingTokensOut');
  });

  test('a response with no usage at all still records, as before', () => {
    expect(() => record(null)).not.toThrow();
    expect(() => record({ model: 'x' })).not.toThrow();
    expect(costEvents()).toHaveLength(2);
    expect(costEvents()[1]).not.toHaveProperty('cachedTokensIn');
  });
});
