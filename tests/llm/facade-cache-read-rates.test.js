'use strict';
/**
 * bd-lk7e3f.35.1 — the direct lane prices a cache read at each model's own rate.
 *
 * The facade read every model's cache hits at a tenth of its input price. Anthropic's pricing page
 * (read 18 Dec 2026) lists two of the table's models at a lower rate: Claude Sonnet 5.5 at 0.05x
 * ($0.10 per MTok) and Claude Fable 5.1 at 0.025x ($0.25 per MTok). The board-pattern papers run on
 * Sonnet 5.5 with caching, so their logged cost booked every cache read at twice its price. This
 * is bookkeeping (the bill is Anthropic's), but the logged cost is what every cost decision reads.
 *
 * Every other row keeps a tenth, as the page lists it. Each expectation below is the page's own
 * "Cache hits and refreshes" figure for that model, per million tokens.
 */
const { priceUsd } = require('../../bot/shared/services/anthropic-native-facade');

const readOnly = (n) => ({ input_tokens: 0, cache_read_input_tokens: n, output_tokens: 0 });
// Priced on 50,000 read tokens and scaled to a million: a million-token prompt would cross Haiku 5.5's
// 100,000-token line and be priced on its other card.
const perMillionRead = (model, n = 50000) => (priceUsd(model, readOnly(n)) * 1e6) / n;

describe("cache reads at each model's listed rate (pricing page, 18 Dec 2026)", () => {
  test.each([
    ['claude-sonnet-5-5', 0.10],
    ['claude-fable-5-1', 0.25],
    ['claude-sonnet-5', 0.20],
    ['claude-fable-5', 1.00],
    ['claude-opus-5', 0.50],
    ['claude-opus-4-8', 0.50],
    ['claude-sonnet-4-6', 0.30],
    ['claude-haiku-4-5', 0.10],
    ['claude-haiku-5-5', 0.01],
  ])('%s: a million cache-read tokens cost $%s', (model, dollars) => {
    expect(perMillionRead(model)).toBeCloseTo(dollars, 10);
  });

  test('a dated snapshot id is priced like its alias', () => {
    expect(perMillionRead('claude-haiku-4-5-20251001')).toBeCloseTo(0.10, 10);
  });

  test("Haiku 5.5 over 100,000 prompt tokens reads at a tenth of that band's input ($0.05)", () => {
    // 200,000 read tokens put the prompt over the line, so the whole call is priced on the higher card.
    expect(priceUsd('claude-haiku-5-5', readOnly(200000))).toBeCloseTo(200000 * 0.05 / 1e6, 12);
  });

  test('writes and output are untouched by the read rate: Sonnet 5.5 write $2.50, output $10', () => {
    const usage = { input_tokens: 0, cache_creation_input_tokens: 1e6, cache_read_input_tokens: 0, output_tokens: 1e6 };
    expect(priceUsd('claude-sonnet-5-5', usage)).toBeCloseTo(2.5 + 10, 10);
  });
});
