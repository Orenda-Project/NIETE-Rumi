/**
 * What a model call cost, recorded in one place. bd-8t362.
 *
 * NO RATE TABLE HERE, DELIBERATELY. This deployment calls OpenRouter, which resells four
 * vendors and takes a margin, so a table of vendor list prices would be confidently wrong.
 * OpenRouter reports what it actually charged when the request asks for it, and the direct
 * Anthropic lane already computes a real price in anthropic-native-facade, cache multipliers
 * and all. Both put it in the same place: `usage.cost`.
 *
 * So the rule is: record what the vendor says, and record NOTHING rather than a guess. An
 * invented number is worse than an admitted gap, because nobody re-checks a figure that looks
 * plausible. The main bot learned that the expensive way: a rate table there matched on first
 * prefix, billed gpt-5.4-mini as gpt-5.4, and overstated recorded spend 3.4x for months.
 *
 * Tokens are always recorded even when cost is not, so a price added later can be applied
 * retrospectively to calls already made.
 */
// getCurrentUserId and getCurrentLesson are read defensively: many suites stub this module with only logEvent.
const { logEvent, getCurrentUserId, getCurrentLesson } = require('./structured-logger');

/** A count the usage reported: a finite number, zero or more. Anything else was not reported. */
const reported = (v) => (Number.isFinite(v) && v >= 0 ? v : undefined);
const fieldsOf = (o) => (o && typeof o === 'object' ? o : {});

/**
 * bd-lk7e3f.35.1: how much of the call came from the cache and how much of its output was thinking.
 * `tokensIn` on the direct lane is fresh + cache reads + cache writes in one number, and `tokensOut`
 * includes thinking, so without these a half-price job and a full-price one log the same, and a
 * lower-effort setting cannot be sized from the logs. Read in both shapes callers hand in: the
 * OpenAI-shaped usage every client returns, and Anthropic's own (the data analyst's). A count the
 * usage does not report is left out, never written as 0.
 */
function cacheAndThinking(u) {
  const promptDetails = fieldsOf(u.prompt_tokens_details);
  const completionDetails = fieldsOf(u.completion_tokens_details);
  const outputDetails = fieldsOf(u.output_tokens_details);
  const cachedTokensIn = reported(promptDetails.cached_tokens) ?? reported(u.cache_read_input_tokens);
  const cacheWriteTokensIn = reported(promptDetails.cache_write_tokens) ?? reported(u.cache_creation_input_tokens);
  const thinkingTokensOut = reported(completionDetails.reasoning_tokens) ?? reported(outputDetails.thinking_tokens);
  return {
    ...(cachedTokensIn !== undefined ? { cachedTokensIn } : {}),
    ...(cacheWriteTokensIn !== undefined ? { cacheWriteTokensIn } : {}),
    ...(thinkingTokensOut !== undefined ? { thinkingTokensOut } : {}),
  };
}

/**
 * @param {string} model     the model id as sent, provider prefix included
 * @param {object} response  whatever came back
 * @param {number} startedAt Date.now() from just before the call
 * @param {object} [extra]   anything else worth keeping on the event, e.g. a job name
 */
function recordModelCost(model, response, startedAt, extra = {}) {
  try {
    const u = (response && response.usage) || {};
    const cost = Number.isFinite(u.cost) ? u.cost : null;
    // bd-b0qwk: whom the spend was for, so a day's cost can be divided by teacher and by child. A
    // users.id only, and only when the request or job named one (structured-logger keeps nothing else).
    const userId = typeof getCurrentUserId === 'function' ? getCurrentUserId() : undefined;
    // bd-b0qwk.6: the lesson the spend was for, when a job is writing one (renderId, segmentId). A
    // 6-12 lesson is written once and served to every teacher who asks for it, so its spend is
    // joined to the lesson and spread over the teachers it reaches, never charged to the first.
    const lesson = typeof getCurrentLesson === 'function' ? getCurrentLesson() : undefined;
    logEvent('api.cost.incurred', {
      ...(userId ? { userId } : {}),
      ...(lesson || {}),
      service: 'llm',
      model: (response && response.model) || model || 'unknown',
      tokensIn: u.prompt_tokens ?? u.input_tokens ?? 0,
      tokensOut: u.completion_tokens ?? u.output_tokens ?? 0,
      ...cacheAndThinking(u),
      estimatedCostUsd: cost,
      // Says WHY there is no number, so an empty column is answerable without re-running
      // anything. The facade already sets this flag on the direct lane.
      costUnpriced: cost === null ? true : undefined,
      durationMs: Number.isFinite(startedAt) ? Date.now() - startedAt : null,
      ...extra,
    });
  } catch (_) {
    // Never throw. A teacher waiting on a reply does not care what we spent.
  }
}

module.exports = { recordModelCost };
