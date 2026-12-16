'use strict';
/**
 * Transcript quiz — the one LLM call shape both passes use.
 *
 * Model comes from TRANSCRIPT_QUIZ_MODEL (an OpenRouter id, or an
 * `anthropic-direct/` id for the grant lane), read at CALL time so an env
 * flip on Railway takes effect without a code change. The default is the
 * winner of the offline eval (40 real transcripts × 9 flash-tier models).
 *
 * Two findings from that eval are encoded here rather than left to luck:
 *   - reasoning models (gpt-5*, gemini-3.5-flash, claude, deepseek) spend
 *     the completion budget on thinking; at 6k tokens they truncated the
 *     JSON on most Urdu transcripts. Everyone gets a large budget and the
 *     reasoning ones are asked for low effort.
 *   - a truncated reply (finish_reason 'length', empty content) is a
 *     different failure from bad JSON and is reported as such.
 */

const { getClientForModel } = require('../llm-client');
const { logToFile } = require('../../utils/logger');
const { repairBackslashes } = require('../../utils/json-tex-backslashes');

const { JOBS, modelFor } = require('../../config/model-registry');

// bd-gr4fy.8: the registry holds this job's model; the export stays for its readers.
const DEFAULT_MODEL = JOBS['quiz.transcript'].default;
// bd-ehz254.27: every gemini-3.x flash (not -lite); 3.7-flash was missed and cut off 78 times on 2 Dec.
const REASONING_RE = /(^|\/)(gpt-5|o[1-9]|gemini-3(\.\d+)?-flash(-preview)?$|claude|deepseek)/i;

function modelId() {
  return modelFor('quiz.transcript');
}

/**
 * THE PREPAID ANTHROPIC KEY. A quiz pass on an OpenRouter Claude id
 * (`anthropic/claude-sonnet-5` — the blind solve and the summary truth check)
 * is sent to the direct lane (`anthropic-direct/…`, llm-client) instead: the
 * same model at the same list price, paid from ANTHROPIC_API_KEY's credit rather
 * than the OpenRouter balance. The lane's credit-exhaustion fallback re-issues
 * the call on OpenRouter, so a dry balance costs seconds, never a quiz.
 *
 * Only when that fallback can actually run (an OpenRouter key and provider) —
 * the lane refuses to start otherwise, and a refused blind solve would ship a
 * quiz unverified. QUIZ_ANTHROPIC_DIRECT=off sends every call to OpenRouter as
 * before. Read per call, so an env flip needs no deploy of code.
 *
 * @returns {string|null} the direct-lane id, or null to keep the call as it is
 */
function directModelFor(requested) {
  if (['off', 'false', '0', 'no'].includes(String(process.env.QUIZ_ANTHROPIC_DIRECT || '').trim().toLowerCase())) return null;
  const id = String(requested || '').trim();
  if (!id.startsWith('anthropic/')) return null;
  if (!(process.env.ANTHROPIC_API_KEY || '').trim()) return null;
  if (!(process.env.OPENROUTER_API_KEY || '').trim()) return null;
  if ((process.env.LLM_PROVIDER || 'openrouter').trim().toLowerCase() !== 'openrouter') return null;
  return `anthropic-direct/${id.slice('anthropic/'.length)}`;
}

/**
 * A reply that carries maths (a `$` anywhere) has its TeX backslashes repaired
 * BEFORE parsing, as the 6-12 LP lane does: `"$\frac{2}{9}$"` with one
 * backslash is VALID JSON — `\f` is a form feed — so it parses silently into
 * "rac{2}{9}" and the fraction is gone (bd-mg9c7.159.19: the author now writes
 * stems and options as TeX). A reply with no `$` parses exactly as before.
 */
function extractJson(text) {
  let t = String(text || '').trim();
  t = t.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('no JSON object in reply');
  const body = t.slice(start, end + 1);
  return JSON.parse(body.includes('$') ? repairBackslashes(body) : body);
}

/**
 * A reply the model can simply be asked for again: nothing came back, it was cut
 * off, or it was not a JSON object. A thrown transport/API error is NOT in this
 * set — the client and the fallback ladder own those.
 */
const RETRYABLE = new Set(['EMPTY', 'TRUNCATED', 'BAD_JSON', 'PROVIDER_REGION']);

/**
 * bd-ehz254.23 — ONE upstream provider refusing this server's location (OpenRouter wraps it as
 * `400 Provider returned error`, provider_name + raw on err.error.metadata). The same model is served by
 * other providers, and this job's fallback is the same model, so the client never falls back: the retry
 * asks OpenRouter to skip that provider. Prod: 4 quizzes failed this way, 23 and 30 Nov.
 * @returns {string|null} the provider to skip, or null when the error is anything else
 */
function regionRefusedBy(err) {
  const meta = (err && err.error && err.error.metadata) || {};
  const status = err && (err.status != null ? err.status : err.statusCode);
  if (status !== 400 || !meta.provider_name) return null;
  const raw = typeof meta.raw === 'string' ? meta.raw : JSON.stringify(meta.raw || '');
  return /location is not supported/i.test(raw) ? String(meta.provider_name) : null;
}
/** One retry. The call is idempotent; it costs a second call only when the first was unusable. */
const MAX_ATTEMPTS = 2;

/**
 * bd-ehz254.44 — THE SUPPLIER ITSELF IS DOWN: a 5xx, or the connection dropped. The client's fallback
 * model cannot help here when it sits on the same supplier (quiz.transcript's does, by design), so on
 * 15 Dec a 502 lasting under a minute failed four quizzes in the same second. A 4xx is ours, a timeout
 * already spent the SDK's retry budget, and an empty/cut-off/bad-JSON reply has its own retry above.
 */
function isSupplierOutage(err) {
  if (!err) return false;
  const status = err.status != null ? err.status : err.statusCode;
  if (status === 500 || status === 502 || status === 503 || status === 504) return true;
  return status == null && err.name === 'APIConnectionError';
}

/** The wait before the one retry; QUIZ_OUTAGE_WAIT_MS (0 = off), read per call. Default 30 s. */
function outageWaitMs() {
  const raw = String(process.env.QUIZ_OUTAGE_WAIT_MS == null ? '' : process.env.QUIZ_OUTAGE_WAIT_MS).trim();
  if (raw === '') return 30000;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.min(n, 120000) : 30000;
}

/** Separate so a test can skip the real wait. */
function outageWait(ms) {
  return new Promise((resolve) => { setTimeout(resolve, ms); });
}

async function completeJsonOnce({
  prompt, maxTokens, label, model: modelOverride = null, job = null, avoidProvider = null,
}) {
  // A pass that must NOT run on the author's model (the blind solve, which checks
  // the author's keys) names its own model and its own registry job; every other
  // pass runs on TRANSCRIPT_QUIZ_MODEL exactly as before.
  const requested = (modelOverride && String(modelOverride).trim()) || modelId();
  // bd-b8k7h: naming the job arms the fallback ladder with THIS job's frozen fallback, the
  // model it already works with. A no-op while TRANSCRIPT_QUIZ_MODEL still names that same
  // model; live protection the moment the job is moved to another supplier. A pass that
  // names its own registry job is billed and failed over as that job instead.
  const direct = directModelFor(requested);
  const { client, model } = job
    ? getClientForModel(direct || requested, { job: String(job) })
    : getClientForModel(direct || requested, { job: 'quiz.transcript' });
  const reasoning = REASONING_RE.test(requested);
  const params = direct
    // The native /v1/messages surface: no JSON mode without a schema (extractJson
    // and the BAD_JSON retry below hold the reply to JSON, as they always have for
    // a fenced reply), no temperature on this model, and the low effort OpenRouter
    // was asked for spelled the native way.
    ? {
      model, messages: [{ role: 'user', content: prompt }], max_tokens: maxTokens, output_config: { effort: 'low' },
    }
    : {
      model,
      messages: [{ role: 'user', content: prompt }],
      response_format: { type: 'json_object' },
      max_tokens: maxTokens,
      // OpenRouter: returns the priced cost on the usage object.
      usage: { include: true },
    };
  if (!direct) {
    if (reasoning) params.reasoning = { effort: 'low' };
    else params.temperature = 0.4;
  }

  if (!direct && avoidProvider) params.provider = { ignore: [avoidProvider] };

  const t0 = Date.now();
  let res;
  try {
    res = await client.chat.completions.create(params);
  } catch (err) {
    const refusedBy = direct ? null : regionRefusedBy(err);
    if (refusedBy) {
      logToFile(`⚠️ ${label}: ${refusedBy} refused this server's location`, { model: requested });
      err.code = 'PROVIDER_REGION';
      err.refusedBy = refusedBy;
    }
    throw err;
  }
  const latencyMs = Date.now() - t0;
  const choice = res?.choices?.[0] || {};
  const raw = choice.message?.content || '';
  const usage = res?.usage || {};
  const costUsd = typeof usage.cost === 'number' ? usage.cost : null;

  if (!raw.trim()) {
    const why = choice.finish_reason === 'length' ? 'truncated' : 'empty';
    logToFile(`⚠️ ${label}: model returned ${why} reply`, { model: requested, finish: choice.finish_reason, usage });
    const err = new Error(`${label}: ${why} reply from ${requested}`);
    err.code = why.toUpperCase();
    err.costUsd = costUsd;
    throw err;
  }
  let json;
  try {
    json = extractJson(raw);
  } catch (e) {
    logToFile(`⚠️ ${label}: unusable JSON`, { model: requested, error: e.message, preview: raw.slice(0, 200) });
    const err = new Error(`${label}: bad JSON from ${requested}: ${e.message}`);
    err.code = 'BAD_JSON';
    err.costUsd = costUsd;
    throw err;
  }
  return { json, model: requested, costUsd, latencyMs, usage };
}

/**
 * The call every quiz pass makes. A reply that came back empty, cut off or
 * unparseable is asked for once more before anything fails: bd-mg9c7.159.17 — a
 * single `{ "topic":` reply from a model that had answered the same lesson an
 * hour earlier failed a teacher's quiz for good, and told them their lesson
 * plan could not be read. The cost of every attempt is reported.
 *
 * @param {object} args
 * @param {string} args.prompt      the whole prompt (user turn)
 * @param {number} [args.maxTokens]
 * @param {string} [args.label]     for logs
 * @param {string} [args.model]     a model id for THIS call instead of TRANSCRIPT_QUIZ_MODEL
 * @param {string} [args.job]       the model-registry job the call is billed and failed over as
 *                                  (default `quiz.transcript`)
 * @param {boolean} [args.waitOnOutage] wait once and ask again when the supplier is down
 *                                  (bd-ehz254.44). Only for calls made inside a queue job: the
 *                                  wait is QUIZ_OUTAGE_WAIT_MS, and a page or Flow cannot hold that.
 * @returns {Promise<{json:object, model:string, costUsd:number|null, latencyMs:number, usage:object}>}
 */
async function completeJson(args) {
  try {
    return await completeJsonRetrying(args);
  } catch (err) {
    const ms = outageWaitMs();
    if (!(args && args.waitOnOutage) || ms <= 0 || !isSupplierOutage(err)) throw err;
    const label = args.label || 'transcript_quiz';
    logToFile(`⏳ ${label}: the AI supplier is down — waiting ${Math.round(ms / 1000)}s, then asking once more`, {
      status: err.status != null ? err.status : null, error: String(err.message || '').slice(0, 300),
    }, 'warn');
    await module.exports.outageWait(ms);
    const out = await completeJsonRetrying(args);
    logToFile(`✅ ${label}: usable reply after waiting out the supplier outage`, { model: out.model });
    return out;
  }
}

async function completeJsonRetrying({
  prompt, maxTokens = 16000, label = 'transcript_quiz', model = null, job = null,
}) {
  let spent = null;
  let lastErr = null;
  let avoidProvider = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      // eslint-disable-next-line no-await-in-loop
      const out = await completeJsonOnce({
        prompt, maxTokens, label, model, job, avoidProvider,
      });
      if (spent != null && out.costUsd != null) out.costUsd += spent;
      else if (spent != null) out.costUsd = spent;
      if (attempt > 1) logToFile(`✅ ${label}: usable reply on attempt ${attempt}`, { model: out.model });
      return out;
    } catch (err) {
      if (!RETRYABLE.has(err && err.code)) throw err;
      if (typeof err.costUsd === 'number') spent = (spent || 0) + err.costUsd;
      if (err.code === 'PROVIDER_REGION') avoidProvider = err.refusedBy;
      lastErr = err;
      if (attempt < MAX_ATTEMPTS) {
        logToFile(`↻ ${label}: retrying after ${err.code}`, { attempt, error: err.message });
      }
    }
  }
  throw lastErr;
}

module.exports = {
  completeJson, modelId, directModelFor, extractJson, DEFAULT_MODEL, REASONING_RE, MAX_ATTEMPTS,
  isSupplierOutage, outageWait,
};
