// KNOWN DESIGN DEBT (Nov 2026): lesson plans are spread over ~20 tables, one set per product generation
// (K-5 v8/v9, 6-12, GB, legacy). Do NOT add another per-region or per-generation LP table, cache or env
// flag: extend the existing table with the book as the separator, say so in the PR, and ask the operator
// (Hataf) before any new LP table.
// Why, target model, follow-up (audit planned): docs/lesson-plan-data-model-debt.md
/**
 * lp612-author.service — segment -> lp_doc (schema 3.0), through the v9 revision ladder.
 *
 * A PORT, not an invention. The control flow below is `lp_author/author_lp.py::author()` from
 * the lesson-plan pipeline, rewritten in Node against this repo's LLM client. The vendored
 * pieces it drives — the author brief, the two schemas, the canon lint — live in
 * `bot/vendor/lp-v9/`; `bot/vendor/lp-v9/SYNC.md` is the record of what came from where and
 * every deliberate divergence.
 *
 * THE SHAPE OF THE LADDER, and why each turn of it is here:
 *
 *   author -> gates -> clean? done : revise -> gates -> better? keep : reject, CONTINUE
 *
 *   • THE GATES RUN IN PROCESS. Schema first, and a schema failure SHORT-CIRCUITS: pedagogy
 *     findings on a broken shape are not trustworthy, so the lint is not even asked. Then the
 *     vendored `lint()` — the deterministic gate of record, no LLM, no judgement.
 *   • THE JUDGE IS NOT HERE AT ALL. Upstream calls an advisory LLM judge; it is out of scope
 *     for this lane and deliberately unported (SYNC.md §3.5). The consequence to know: upstream
 *     can reject a revision round for a judge-score drop as well as a defect-count rise; this
 *     ladder can only see the defect count.
 *   • A BAD ROUND COSTS THE ROUND, NEVER THE LADDER. A candidate that comes back worse is
 *     rejected and the climb CONTINUES from the document we kept. So does a round that fails to
 *     parse after both attempts, and so does one that blows up in transport. One pilot exited
 *     with four fixable defects and two unused rounds because a single unparseable reply ended
 *     the whole climb.
 *   • ONE CALL, ONE RETRY — on the revision call as well as the author call. That asymmetry is
 *     exactly what cost that pilot its rounds.
 */

const { repairNearMissKeys } = require('./lp612-key-repair');
const { repairEditCandidate } = require('./lp612-edit-repair'); // bd-ehz254.45
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const { logToFile } = require('../utils/logger');
// Additive semantic-event channel (feature.action.result). The prose lines stay; this is the
// name a query can count without a regex over a sentence somebody will improve one day.
const { logEvent } = require('../utils/structured-logger');
// bd-oak77.14 — the shared delivery bar. See `isDeliverableDefectsOnly` below for why this is
// imported rather than restated.
const { isDeliverableRenderDefect } = require('./lp612-render-policy.service');
// bd-oak77.29 — `getClientForModel` resolves the PROVIDER from the model id, so the
// `anthropic-direct/` lane (native /v1/messages, where `cache_control` actually caches) is a
// config change and not a code change. `getClient` stays imported for nothing else in this
// file — it is gone, deliberately: a call that bypassed the resolver would silently spend the
// wrong budget with the right model id in the log line.
const { getClientForModel } = require('./llm-client');
// bd-oak77.30 — MAX_SEGMENT_PAGES is the threshold above which a range gets the revision span
// card. Imported from the module that OWNS it rather than restated, so the card and the loader
// can never disagree about what "wide" means.
const { fetchPages, MAX_SEGMENT_PAGES } = require('./lp612-pagetruth.service');
const { clampLanguage } = require('../config/ux-strings');
const { familyForBook } = require('../config/lp612-families');

// Static, literal requires on purpose: the repo's unresolved-require audit reads the source
// text, and a `require(path.join(...))` is invisible to it — which is how a vendored file that
// stopped existing would reach production as a runtime crash instead of a red gate.
const { lint, overlayDefects, OVERLAY_MIN_COVERAGE } = require('../../vendor/lp-v9/lint_lp.js');
const { readingStepDefects } = require('./lp612-reading-step');
const { poemParaphraseDefects } = require('./lp612-poem-paraphrase');
const { normalizeLatinHonorific } = require('./lp612-latin-honorific');
const { meetsSubjectMinimum } = require('../../vendor/lp-v9/visual_check.js');
const { validateDoc } = require('../../vendor/lp-v9/lib/validate.js');
// The renderer's OWN pointer resolver and frozen-slot list, so `sanitizeOverlay` cannot
// disagree with `applyOverlay` about what is applicable — one implementation, not two.
const { pointerParent, pointerGet, frozenReason, glossSource } = require('../../vendor/lp-v9/lib/overlay.js');
// The page caps the RENDERER will actually gate on, so the budget card in the prompt and the
// gate can never state different numbers (bd-vjk68). This module's top-level cost is `fs`,
// `path` and its own libs — `playwright-core` is required lazily inside the launch path — so
// pulling it in here does not drag a browser into the author process.
const { pageCapsFor } = require('../../vendor/lp-v9/render_lp.js');
// The schema itself, for the ONE repair that needs to know which top-level keys exist. Read from
// the schema rather than copied into a list here, so a field added upstream is never silently
// deleted by this file.
const docSchema = require('../../vendor/lp-v9/schema/lp_doc.schema.json');

const VENDOR_DIR = path.join(__dirname, '..', '..', 'vendor', 'lp-v9');
const BRIEF_PATH = path.join(VENDOR_DIR, 'brief_author_v3.md');

// The model is the CALLER's choice, defaulted from the environment so the worker and any
// operator script agree without passing it around. Every call goes through llm-client
// (OpenRouter) — never the pipeline's Python backend picker, never a direct vendor API.
const DEFAULT_ROUNDS = 3;
const MAX_TOKENS = 24000;
const TEMPERATURE = 0.2;
const PAGE_TRUTH_MAX_CHARS = 90000;

/**
 * ONE resolver, in `lp612-flags.js`.
 *
 * This file used to carry its own private copy reading `LP_AUTHOR_MODEL`
 * directly. Because the worker calls authorLessonPlan() WITHOUT a model, that
 * private copy was the one that actually decided the production model — so a
 * family-aware resolver added to lp612-flags.js would have been dead code while
 * every unit test on it passed. Re-exported below so existing callers and tests
 * are unaffected.
 */
const {
  resolveAuthorModel, authorTierFor, isLp612TargetedRevisionEnabled, isLp612PromptCacheEnabled,
  isLp612WideSegmentsEnabled,
} = require('../config/lp612-flags');

function resolveRounds(explicit) {
  if (Number.isInteger(explicit) && explicit >= 0) return explicit;
  const env = parseInt(process.env.LP612_AUTHOR_ROUNDS, 10);
  if (Number.isInteger(env) && env >= 0) return env;
  return DEFAULT_ROUNDS;
}

/**
 * The system brief, by tier and subject family.
 *
 * `standard` is the v3 brief and is the path that serves teachers today — it
 * ignores the family entirely, so the current production prompt is byte-identical
 * to what it was before the pilot.
 *
 * `flash` resolves a per-family brief. Each family file carries the whole v3
 * brief VERBATIM plus its own preamble (upstream `build_flash_brief.py` asserts
 * that and fails on drift), so the flash tier is a superset of the canon rather
 * than a fork of it.
 *
 * Cached per resolved file, not globally: a worker authors many segments across
 * families in one process, and re-reading ~100 KB per lesson is pure waste.
 */
const _briefs = new Map();
function authorBrief(tier = 'standard', family = null) {
  const file = tier === 'flash' && family
    ? `brief_author_v3_flash_${family}.md`
    : 'brief_author_v3.md';
  if (!_briefs.has(file)) {
    _briefs.set(file, fs.readFileSync(path.join(VENDOR_DIR, file), 'utf8'));
  }
  return _briefs.get(file);
}

function fail(code, message, extra = {}) {
  const err = new Error(message);
  err.code = code;
  Object.assign(err, extra);
  return err;
}

// ── JSON extraction ─────────────────────────────────────────────────────────
//
// Ported from `extract_json` / `repair_backslashes`, plus `_literal_eval_object` — see
// pythonDictToJson below for how that one is done without an `ast.literal_eval` equivalent.

// The backslash repair now lives in utils/json-tex-backslashes.js (moved unchanged) so the
// class-quiz JSON passes share it; required here and still exported below.
const { repairBackslashes } = require('../utils/json-tex-backslashes');

/**
 * Rescue a reply that came back as a PYTHON dict rather than JSON.
 *
 * Upstream (`_literal_eval_object`) does this with `ast.literal_eval` behind a
 * round-trip guard, because the failure it prevents is expensive and real: a
 * model that answers with single-quoted strings and `True`/`False`/`None` fails
 * every round of the ladder, and the run burns its budget producing nothing.
 *
 * Node has no `literal_eval`, and the obvious substitutes — `eval`, `new
 * Function`, `vm` — all execute a string a model wrote, which is not a trade
 * worth making for a formatting slip. So this is a strict scanner instead. It
 * rewrites only what is unambiguous OUTSIDE a string body:
 *
 *   - a `'` delimiter becomes `"` (and any `"` inside that string is escaped,
 *     any `\'` unescaped);
 *   - the bare words True / False / None become true / false / null, matched on
 *     word boundaries and only outside strings.
 *
 * Nothing inside a string body is ever altered. That clause is the whole point:
 * a repair that corrupts string contents turns a loud parse failure into a
 * lesson plan with silently mangled text, which is strictly worse. `None of the
 * above` stays `None of the above`.
 *
 * Guarded like upstream: the result must parse AND be a plain object. Anything
 * else returns null rather than throwing, so the caller keeps its own error.
 *
 * @returns {string|null} a JSON string, or null if it cannot be safely rescued
 */
function pythonDictToJson(text) {
  const src = String(text == null ? '' : text);
  if (!src.trim()) return null;

  const isWordChar = (c) => c !== undefined && /[A-Za-z0-9_]/.test(c);
  const LITERALS = [['True', 'true'], ['False', 'false'], ['None', 'null']];

  let out = '';
  let i = 0;

  while (i < src.length) {
    const ch = src[i];

    // ── double-quoted string: copied verbatim, delimiters included ──────────
    if (ch === '"') {
      out += ch;
      i += 1;
      while (i < src.length) {
        if (src[i] === '\\') { out += src[i] + (src[i + 1] ?? ''); i += 2; continue; }
        if (src[i] === '"') { out += '"'; i += 1; break; }
        out += src[i];
        i += 1;
      }
      continue;
    }

    // ── single-quoted string: re-delimited, body preserved ─────────────────
    if (ch === "'") {
      out += '"';
      i += 1;
      while (i < src.length) {
        if (src[i] === '\\') {
          // \' is a Python escape that JSON does not allow — unescape it.
          // Everything else (\n, \\, \uXXXX, and the doubled LaTeX backslashes
          // repairBackslashes has already produced) passes through untouched.
          if (src[i + 1] === "'") { out += "'"; i += 2; continue; }
          out += src[i] + (src[i + 1] ?? '');
          i += 2;
          continue;
        }
        // A bare " inside a single-quoted string is legal in Python and must be
        // escaped once it is living inside double quotes.
        if (src[i] === '"') { out += '\\"'; i += 1; continue; }
        if (src[i] === "'") { out += '"'; i += 1; break; }
        out += src[i];
        i += 1;
      }
      continue;
    }

    // ── outside any string: the only place literals are rewritten ──────────
    let matched = false;
    for (const [py, js] of LITERALS) {
      if (src.startsWith(py, i) && !isWordChar(src[i - 1]) && !isWordChar(src[i + py.length])) {
        out += js;
        i += py.length;
        matched = true;
        break;
      }
    }
    if (matched) continue;

    out += ch;
    i += 1;
  }

  // The round-trip guard, same as upstream's dict check: it must parse, and it
  // must be an object. A list that parses is still not an lp_doc.
  try {
    const parsed = JSON.parse(out);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return out;
  } catch (_) {
    return null;
  }
}

/** @throws Error with .code 'UNPARSEABLE' */
function extractJson(text) {
  let t = String(text || '').trim();
  if (t.startsWith('```')) {
    t = t.replace(/^```[a-zA-Z]*\s*/, '').replace(/\s*```\s*$/, '');
  }
  // Repair BEFORE parsing — see repairBackslashes: a "successful" parse is the bad outcome.
  t = repairBackslashes(t);
  try {
    return JSON.parse(t);
  } catch (_) { /* fall through to the brace scan */ }

  let start = t.indexOf('{');
  if (start < 0) throw fail('UNPARSEABLE', 'no JSON object in model output');
  // bd-ehz254.55: a reply can open with prose that has braces of its own (LaTeX `\overparen{XAY}`).
  // A balanced group that does not parse is skipped WHOLE and the scan goes on to the next '{'
  // after it — never into it, so a broken lesson never yields one of its inner objects instead.
  let firstErr = null;
  while (start >= 0) {
    let depth = 0;
    let inStr = false;
    let esc = false;
    let end = -1;
    for (let i = start; i < t.length; i++) {
      const ch = t[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') inStr = true;
      else if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) { end = i; break; }
      }
    }
    if (end < 0) break;
    const slice = t.slice(start, end + 1);
    try {
      return JSON.parse(slice);
    } catch (e) {
      // Last resort before skipping this group: the reply may be a Python
      // dict rather than JSON. Costs one scan; saves the whole ladder.
      const rescued = pythonDictToJson(slice);
      if (rescued) return JSON.parse(rescued);
      if (!firstErr) firstErr = e;
    }
    start = t.indexOf('{', end + 1);
  }
  if (firstErr) throw fail('UNPARSEABLE', `JSON object in model output does not parse: ${firstErr.message}`);
  throw fail('UNPARSEABLE', 'unbalanced JSON in model output');
}

// ── the LLM call ────────────────────────────────────────────────────────────

/**
 * One completion. Returns { text, usage }.
 *
 * REASONING IS OFF, and the spelling is per ENDPOINT, not per vendor. This client speaks to
 * OpenRouter, whose spelling is `reasoning: {enabled:false}`. Reasoning bills as completion
 * tokens and, at max_tokens, truncates the JSON before it is closed — a judge call once burned
 * all 5,999 of its budget on reasoning and returned `content: ""`.
 *
 * @throws Error with .code 'LLM_FAILED'
 */
/**
 * A prompt fingerprint, cheap enough to put on every LLM-call log line — bd-5w13w.
 *
 * `buildRevisionPrompt` is a pure function of `(doc, gates, originalUser, notes)`
 * (BREAKDOWN.md §3B): when a candidate is rejected as "worse", none of the four change, so the
 * next round sends a BYTE-IDENTICAL prompt — a full live call for nothing. Twelve hex chars of
 * sha256(system + ' ' + user) is enough to say so without shipping the ~40k-token prompt itself
 * into the log line: two consecutive `lp612 author LLM call` rows in one correlationId carrying
 * the same `promptSha` IS a byte-identical re-issue, queryable with a self-join instead of a
 * diff-the-payload exercise.
 */
function promptSha12(system, user) {
  return crypto.createHash('sha256').update(`${system} ${user}`).digest('hex').slice(0, 12);
}

/**
 * bd-w65g9 — the cache breakpoint marker. One object, reused: `{type:'ephemeral'}` is the
 * 5-minute TTL, and 5 minutes is the right choice here rather than `ttl:'1h'`. Calls inside one
 * lesson start ~60-70s apart and a read refreshes the entry's timer for free, so a 5-minute entry
 * stays warm for the whole ladder — while the 1-hour TTL would charge a 2.0x write premium
 * instead of 1.25x and buy nothing at this cadence.
 */
const CACHE_EPHEMERAL = { type: 'ephemeral' };

/**
 * Wrap a role's text so it can carry a breakpoint.
 *
 * Returns the PLAIN STRING whenever caching is off, so every existing caller — and every
 * existing test that asserts on `messages[n].content` — is byte-identical to before.
 */
function systemContent(system) {
  if (!isLp612PromptCacheEnabled()) return system;
  return [{ type: 'text', text: String(system), cache_control: CACHE_EPHEMERAL }];
}

/**
 * Split the user turn at the end of its stable prefix and mark the first half.
 *
 * `cachePrefix` is the bytes we claim repeat across calls (the round-0 task). The
 * `startsWith` guard is not defensive noise: if a caller ever passes a prefix the prompt does
 * not actually begin with, splitting on it would send DIFFERENT bytes to the model. Falling
 * back to the unsplit string there loses a cache hit and changes nothing the model sees, which
 * is the correct way to be wrong.
 */
function userContent(user, cachePrefix) {
  const text = String(user);
  if (!isLp612PromptCacheEnabled() || !cachePrefix) return text;
  const prefix = String(cachePrefix);
  if (!prefix || !text.startsWith(prefix)) return text;
  const tail = text.slice(prefix.length);
  const head = { type: 'text', text: prefix, cache_control: CACHE_EPHEMERAL };
  return tail ? [head, { type: 'text', text: tail }] : [head];
}

async function callLlm({ system, user, model, correlationId, stage, maxTokens, userCachePrefix, requestOptions }) {
  /**
   * bd-oak77.29 — WHICH PROVIDER, decided by the model id, once per call.
   *
   * `wireModel` is what goes on the wire: identical to `model` for every OpenRouter id, and the
   * `anthropic-direct/` prefix stripped for the direct lane (Anthropic 404s on our routing
   * token). `model` is kept for the log lines because it names the LANE, which is the thing a
   * cost query needs and the thing `wireModel` alone cannot tell you.
   *
   * The correlationId and stage are handed to the resolver so that a credit-exhaustion fallback
   * inside it emits a NAMED, traceable event rather than an anonymous one.
   */
  // bd-b8k7h: the job is named so the ladder can look up its fallback. lp.author has none
  // recorded on purpose: it already runs Anthropic and has no OpenAI predecessor anybody
  // validated, so it fails rather than answering a teacher with an unchecked model. Naming it
  // here is what makes that a decision the registry states, rather than an accident of wiring.
  const { client, model: wireModel } = getClientForModel(model, { correlationId, stage, job: 'lp.author' });
  const payload = {
    model: wireModel,
    temperature: TEMPERATURE,
    // The overlay pass asks for a smaller ceiling than an lp_doc needs (bd-zle0u). Defaulted,
    // never required, so every existing caller is byte-identical.
    max_tokens: maxTokens || MAX_TOKENS,
    reasoning: { enabled: false },
    messages: [
      { role: 'system', content: systemContent(system) },
      { role: 'user', content: userContent(user, userCachePrefix) },
    ],
  };

  let res;
  try {
    try {
      // bd-ehz254.20: options only when the ladder has a deadline, so every other call is unchanged.
      res = requestOptions
        ? await client.chat.completions.create(payload, requestOptions)
        : await client.chat.completions.create(payload);
    } catch (e) {
      // Some reasoning-native models REFUSE to have it turned off and answer HTTP
      // 400 "Reasoning is mandatory for this endpoint and cannot be disabled".
      // Dropping a model over a payload flag would silently shrink the pilot to
      // whichever models happen to share our defaults, so retry once WITHOUT the
      // flag and let it think. The post-call check below then reports what that
      // cost, so an expensive model cannot hide inside the fallback.
      if (!/reasoning is mandatory/i.test(String(e && e.message))) throw e;
      logToFile('lp612 author: model mandates reasoning — retrying with it enabled', {
        correlationId, stage, model,
      }, 'warn');
      const { reasoning, ...withoutReasoning } = payload;
      res = requestOptions
        ? await client.chat.completions.create(withoutReasoning, requestOptions)
        : await client.chat.completions.create(withoutReasoning);
    }
  } catch (e) {
    throw fail('LLM_FAILED', `${stage}: LLM call failed — ${e.message}`, { cause: e });
  }

  // ASSERT THE CONTRACT, DO NOT TRUST THE FLAG.
  //
  // Measured 2026-09-03, provider-pinned on OpenRouter for deepseek-v4-flash:
  // with no flag, StreamLake spent 2,680 reasoning tokens and Baidu 6,320, while
  // Azure and DeepInfra spent none. `reasoning:{enabled:false}` took all four to
  // zero; `thinking:{type:"disabled"}` — the DIRECT api.deepseek.com spelling — was
  // silently IGNORED by OpenRouter and left StreamLake at 2,788.
  //
  // OpenRouter load-balances, so which upstream serves a request is not ours to
  // choose. Reasoning bills as completion tokens and truncates the JSON at
  // max_tokens, so a provider that ignored the flag would cost ~60 s and a broken
  // document, silently. This turns that into a named, queryable signal.
  const reasoningTokens =
    (res && res.usage && res.usage.completion_tokens_details
      && res.usage.completion_tokens_details.reasoning_tokens) || 0;
  if (reasoningTokens > 0) {
    logToFile('lp612 author: reasoning was NOT disabled by the provider', {
      correlationId, stage, model, reasoningTokens,
      completionTokens: (res.usage && res.usage.completion_tokens) || 0,
    }, 'warn');
  }

  const message = (res && res.choices && res.choices[0] && res.choices[0].message) || {};
  const text = message.content || '';
  if (!String(text).trim()) {
    // An empty `content` beside `reasoning_content` is a NAMED failure, not a "no JSON" death
    // four layers later beside a 0-byte artefact. The message says which it was and how much
    // of the budget went on reasoning.
    const reasoning = message.reasoning_content || message.reasoning;
    const spent = (res && res.usage && res.usage.completion_tokens) || 0;
    if (reasoning) {
      throw fail('LLM_FAILED',
        `${stage}: the model returned empty content with reasoning_content present — ` +
        `${spent} completion tokens went on reasoning. Reasoning must be disabled for this endpoint.`);
    }
    throw fail('LLM_FAILED', `${stage}: the model returned empty content`);
  }

  logToFile('lp612 author LLM call', {
    correlationId, stage, model,
    // bd-oak77.29: the id that went on the wire and whether this call was billed to the prepaid
    // Anthropic credit or to OpenRouter. `model` alone cannot say — the direct lane strips its
    // own routing prefix — and "which budget paid for this" is the question this lane exists for.
    wireModel,
    providerFallback: !!(res && res.usage && res.usage.provider_fallback),
    chars: String(text).length,
    // bd-5w13w: the fingerprint + the split usage counters, so the byte-identical-reissue rate
    // can be measured directly against real (cassette-off) traffic instead of assumed from a
    // replay-contaminated sample. `usage` (the full blob) already carried prompt_tokens/
    // completion_tokens nested — these are additive top-level copies for a query that should
    // not have to reach into a sub-object.
    promptSha: promptSha12(system, user),
    promptChars: String(system).length + String(user).length,
    completion_tokens: (res.usage && res.usage.completion_tokens != null) ? res.usage.completion_tokens : null,
    prompt_tokens: (res.usage && res.usage.prompt_tokens != null) ? res.usage.prompt_tokens : null,
    usage: res.usage || null,
  });

  return {
    text: String(text),
    usage: (res && res.usage) || {},
    // bd-oak77.19: 'length' here is the difference between "the model wrote the wrong shape" and
    // "the model was cut off mid-shape" — a rejected patch cannot be diagnosed without it.
    finishReason: (res && res.choices && res.choices[0] && res.choices[0].finish_reason) || null,
  };
}

/**
 * One call, ONE retry when the reply carries no JSON. The raw text of each attempt is logged
 * (upstream keeps `<stem>.raw.txt` beside the doc; a worker has no such directory) so a failure
 * explains itself without paying for the call again.
 *
 * @throws Error with .code 'UNPARSEABLE' | 'LLM_FAILED' — the CALLER decides what that costs,
 *         and for a revision round the answer is: that round, never the ladder.
 */
/**
 * bd-w65g9 — the usage accumulator, shared by the author, overlay and edit ladders.
 *
 * The three counters this used to sum (prompt/completion/total) cannot show what caching does:
 * a cached call reports the SAME `prompt_tokens` as an uncached one — the tokens were still
 * processed, they were just billed at 0.1x. Cost lives in `usage.cost` and the split lives in
 * `usage.prompt_tokens_details`, and both are already on every OpenRouter response without
 * `usage:{include:true}` (verified against the live API, 11_cost/evidence/usage_flag.json).
 * Summing them here is what makes "did caching actually work, and what did it save" answerable
 * from telemetry instead of from a harness.
 *
 * Additive only — no existing field changes meaning, so nothing downstream needs to know.
 */
function newUsage() {
  return {
    prompt_tokens: 0, completion_tokens: 0, total_tokens: 0, calls: 0,
    cached_tokens: 0, cache_write_tokens: 0, cost_usd: 0,
    // bd-oak77.29 — how many calls of this lesson were re-issued on OpenRouter because the
    // prepaid Anthropic balance could not pay. Zero on every OpenRouter-only run, which is every
    // run today, so nothing downstream changes meaning.
    provider_fallback_calls: 0,
  };
}

function accumulateUsage(acc, u) {
  acc.calls += 1;
  acc.prompt_tokens += (u && u.prompt_tokens) || 0;
  acc.completion_tokens += (u && u.completion_tokens) || 0;
  acc.total_tokens += (u && u.total_tokens) || 0;
  const details = (u && u.prompt_tokens_details) || {};
  acc.cached_tokens += details.cached_tokens || 0;
  acc.cache_write_tokens += details.cache_write_tokens || 0;
  acc.cost_usd += (u && typeof u.cost === 'number') ? u.cost : 0;
  if (u && u.provider_fallback === true) acc.provider_fallback_calls += 1;
  // A model we hold no list price for reports NO cost rather than a $0 one; count those so a
  // `costUsd` that is quietly missing calls can never read as a cheap lesson.
  if (u && u.cost_unpriced === true) acc.unpriced_calls = (acc.unpriced_calls || 0) + 1;
}

/**
 * bd-oak77.29 — the model label the RENDER ROW records, when a provider fallback happened.
 *
 * `model_used` on `niete_lp612_renders` already carries non-model markers by design — the reuse
 * lane writes `reused:v9.1` there, because the column's job is to say WHERE THE DOCUMENT CAME
 * FROM rather than to name a model (worker, bd-oak77.12). A lesson that started on the prepaid
 * Anthropic credit and finished on OpenRouter came from somewhere else than its configured id
 * claims, and a row that says otherwise would tell the operator his balance was draining when it
 * was not, and would make this lane's whole cost question unanswerable from the table.
 *
 * The configured id is kept as a PREFIX so `LIKE 'anthropic-direct/%'` still finds the lesson;
 * only an exact-match query changes, and changing for exactly these lessons is the point.
 */
function modelLabel(chosenModel, usage) {
  return (usage && usage.provider_fallback_calls > 0) ? `${chosenModel}+fallback` : chosenModel;
}

/**
 * bd-ehz254.20 — THE CLOCK THE LADDER WORKS INSIDE.
 *
 * The worker kills authoring at LP612_AUTHOR_TIMEOUT_MS (420 s on prod) and then renders the final
 * PDF. On 28 Nov 2026 a grade 9 biology lesson started a full rewrite 110 s in; one model call may
 * wait 180 s per SDK attempt, retried, then asked again, so nothing came back before the clock
 * fired and the document the ladder was holding was lost. Given a deadline the ladder:
 *   • keeps DEADLINE_RENDER_RESERVE_MS for the final render (gate renders take ~6-30 s);
 *   • starts no call with less than DEADLINE_MIN_CALL_MS left (a revision call's p50 is ~56 s);
 *   • cuts every call at the time left, never above DEADLINE_CALL_CAP_MS (llm-client's own 180 s).
 */
const DEADLINE_RENDER_RESERVE_MS = 60000;
const DEADLINE_MIN_CALL_MS = 60000;
const DEADLINE_CALL_CAP_MS = 180000;

async function callWithRetry({ system, user, model, correlationId, stage, usageSink, maxTokens, userCachePrefix, replySink, callBudget }) {
  let lastErr = null;
  for (const attempt of [1, 2]) {
    // bd-ehz254.20: with a deadline, an attempt that cannot finish is not made, and the one that is
    // made is cut at the time left, with no SDK retry hiding inside it.
    let requestOptions;
    if (typeof callBudget === 'function') {
      const left = callBudget();
      if (left < DEADLINE_MIN_CALL_MS) {
        if (lastErr) break;
        throw Object.assign(new Error(`no time left for ${stage} (${Math.max(0, left)}ms)`), { code: 'LP612_DEADLINE', stage });
      }
      requestOptions = { timeout: Math.min(left, DEADLINE_CALL_CAP_MS), maxRetries: 0 };
    }
    try {
      const { text, usage, finishReason } = await callLlm({ system, user, model, correlationId, stage: `${stage}.a${attempt}`, maxTokens, userCachePrefix, requestOptions });
      usageSink(usage);
      // bd-oak77.19: the raw reply of the attempt whose JSON is returned, for a caller that has
      // to explain a reply it then rejects. Telemetry only — never read by a decision.
      if (replySink) replySink({ text, finishReason });
      try {
        return extractJson(text);
      } catch (e) {
        lastErr = e;
        logToFile('lp612 author: reply carried no JSON', {
          correlationId, stage, attempt, error: e.message,
          raw: String(text).slice(0, 4000),
        }, 'warn');
      }
    } catch (e) {
      lastErr = e;
      logToFile('lp612 author: LLM call failed', { correlationId, stage, attempt, error: e.message }, 'warn');
    }
  }
  throw lastErr;
}

// ── the prompt ──────────────────────────────────────────────────────────────

/** Page-truth as compact, ordered, readable text — cheaper and clearer than raw JSON. */
/**
 * @param {object[]} pages
 * @param {number}   [maxChars]
 * @param {object}   [report]  OPTIONAL out-param, filled with `{ droppedPages: number[] }`.
 *   An out-param and not a property on the function, because a worker process authors several
 *   lessons at once (10 replicas x SQS_WORKER_CONCURRENCY 6) and a value parked on the module
 *   would be read by whichever lesson asked last, not by the one that produced it.
 */
function compactPageTruth(pages, maxChars = PAGE_TRUTH_MAX_CHARS, report = null) {
  // Rendered PER PAGE, then joined, so that when the payload has to be shortened the unit that
  // gets dropped is a whole printed page — never a string bitten in half. `pageChunks` is the
  // only reason this loop pushes into a per-page array instead of one flat list.
  const pageChunks = [];
  const j = (o) => JSON.stringify(o);
  for (const pg of pages) {
    const lines = [];
    lines.push(`\n===== PRINTED PAGE ${pg.printed_page_number} (pdf ${pg.pdf_page_index}, ${pg.page_type}) =====`);
    for (const b of pg.blocks || []) {
      switch (b.t) {
        case 'heading': lines.push(`[HEADING] ${b.text}`); break;
        case 'prose': lines.push(`[PROSE] ${b.text}`); break;
        case 'list':
          lines.push(`[LIST] ${b.title || ''}`);
          for (const it of b.items || []) lines.push(`  - ${it}`);
          break;
        case 'note': lines.push(`[NOTE] ${b.text}`); break;
        case 'worked': lines.push(`[WORKED EXAMPLE] ${j(b)}`); break;
        case 'table':
          lines.push(`[TABLE] ${b.caption || ''}`);
          if ((b.columns || []).length) lines.push('  cols: ' + b.columns.join(' | '));
          for (const row of (b.rows || []).slice(0, 25)) lines.push('  ' + row.join(' | '));
          break;
        case 'illus':
          // `decoration` is the page-truth's own marker for a border, a mascot, a rule — a
          // figure with nothing to teach. Upstream drops those; so do we.
          if (b.role === 'decoration' || b.decoration) break;
          lines.push(`[FIGURE] ${b.desc}`);
          if (b.text_in_image) lines.push(`  labels in figure: ${b.text_in_image}`);
          if (b.role) lines.push(`  role: ${b.role}`);
          break;
        case 'formula': lines.push(`[FORMULA] ${j(b)}`); break;
        case 'mcq': lines.push(`[MCQ IN BOOK] ${j(b)}`); break;
        case 'cols2': lines.push(`[TWO-COLUMN] ${j(b)}`); break;
        case 'dua': lines.push(`[DUA — reproduce exactly, never alter] ${b.text}`); break;
        default: lines.push(`[${String(b.t).toUpperCase()}] ${j(b)}`);
      }
    }
    pageChunks.push({ printed: pg.printed_page_number, text: lines.join('\n') });
  }
  const out = pageChunks.map((c) => c.text).join('\n');

  // NEVER A SILENT BITE — and, since bd-oak77.30, never a refusal either.
  //
  // This used to return `out.slice(0, maxChars) + '…[truncated]'` — no throw, no log, no message.
  // A long chapter lost its tail and the lesson was authored from a book that stopped
  // mid-sentence, at roughly 44 pages in English and 29 in Urdu, and nothing at any layer said
  // so. That is a textbook regression mask: the defect is invisible exactly where it would be
  // reported. From 2026-09-04 it threw instead, which made the loss visible — and made the
  // lesson impossible.
  //
  // Both properties are now kept at once. The payload is shortened by DROPPING WHOLE TRAILING
  // PAGES, which is a loss that can be named ("this lesson covers printed pages 6-58 of 6-68")
  // rather than a byte offset that cannot. It is a backstop, not the primary guard: `fetchPages`
  // has already bounded the page COUNT, and this catches the other shape — a range inside the
  // page bound whose pages are unusually dense.
  //
  // Flag OFF is byte for byte what it was: over the bound, refuse. Note that a payload at or
  // under `maxChars` never enters this branch under either setting, which is every ordinary
  // segment in the corpus (measured mean 2,677 chars per printed page; a 5-page segment is
  // ~13k characters against a 90,000 bound).
  if (out.length > maxChars) {
    if (!isLp612WideSegmentsEnabled()) {
      logToFile('lp612 page-truth exceeds the character bound, refusing', {
        chars: out.length, cap: maxChars, pages: (pages || []).length,
      }, 'error');
      const err = new Error(
        `page-truth is ${out.length} characters against a bound of ${maxChars}. `
        + 'Truncating it would author the lesson from an incomplete book.',
      );
      err.code = 'PAGE_TRUTH_TOO_LARGE';
      err.chars = out.length;
      err.cap = maxChars;
      throw err;
    }
    const kept = [];
    let used = 0;
    for (const c of pageChunks) {
      const cost = used === 0 ? c.text.length : c.text.length + 1;
      if (used + cost > maxChars) break;
      kept.push(c);
      used += cost;
    }
    // At least one page, always. A single page denser than the whole bound is not a thing this
    // corpus contains (the densest measured page is ~3.1k characters), but a zero-page prompt
    // would be an un-authorable lesson dressed up as a successful one.
    if (!kept.length) kept.push(pageChunks[0]);
    const droppedPages = pageChunks.slice(kept.length).map((c) => c.printed);
    logToFile('lp612 page-truth over the character bound: serving whole leading pages', {
      chars: out.length, cap: maxChars, pages: pageChunks.length,
      served: kept.length, droppedPages: droppedPages.length,
      droppedFrom: droppedPages[0], droppedTo: droppedPages[droppedPages.length - 1],
    }, 'warn');
    if (report) report.droppedPages = droppedPages;
    return kept.map((c) => c.text).join('\n');
  }
  if (report) report.droppedPages = [];
  return out;
}

/**
 * `--lang` states the language of instruction, BUT THE BOOK'S OWN MEDIUM ALWAYS WINS. An
 * Urdu-medium book is authored in Urdu whatever the caller asks for — self-translation is
 * banned — and a request for Urdu against an English-medium book is authored in English and
 * carries its Urdu toggle as an `ur_overlay` on the same document.
 *
 * THE OVERLAY IS DEFERRED, AND THIS TIME THE SENTENCE THAT SAYS SO IS TRUE (bd-zle0u).
 *
 * The full arc, because both halves of it shipped and both hurt:
 *
 * 1. For the lane's whole life this directive read *"the Urdu toggle is built by a separate pass
 *    over the finished document. Do NOT emit ur_overlay yourself."* **That pass did not exist.**
 *    `git grep ur_overlay` found only readers. So `doc.ur_overlay` was always absent and every
 *    English-medium book requested in Urdu shipped in ENGLISH — all six that ever reached
 *    `ready`, `overlay_dropped = true`, with no error at any layer (bd-vnyuw).
 * 2. bd-vnyuw removed the directive, so the model wrote the overlay INLINE, in the same response
 *    as the lesson, on every round of the revision ladder. It works — 89 pointers, 89 applied, a
 *    68.4 % Urdu PDF — and it costs **~+7,000 completion tokens per round** (measured: 9–14k for
 *    the non-overlay cells against 18–21k for the three overlay cells). Five rounds of that does
 *    not fit the author timeout, and all three cells came back `AUTHOR_TIMEOUT`. She waited 14
 *    minutes for nothing, where the bug had at least been giving her an English lesson.
 *
 * The answer to both is the architecture the original sentence only claimed: translate ONCE, at
 * the end, on the accepted document — one ~7k call instead of five. So the directive says "no
 * overlay here" again, and the three things that make it honest this time are all in code, not in
 * a prompt: `overlayPass()` below actually writes the overlay, `authorLessonPlan` STRIPS any
 * overlay the model emits anyway (so a half-overlaid document can never reach a renderer), and
 * `lint_lp.js`'s `OVERLAY_MISSING` — passed `overlayExpected: false` by the ladder — is the gate
 * the pass answers to. Rule 24(c): the contract is asserted in code, never trusted to compliance.
 */
function languageDirective(want, medium) {
  if (want === 'ur' && medium !== 'ur') {
    return 'The teacher asked for URDU. This is an English-medium book, so author the lp_doc in ' +
      'ENGLISH exactly as §7 requires, and emit NO `ur_overlay` in this response. The Urdu layer ' +
      'is not part of this call: it is added by a separate pass that runs AFTER this document is ' +
      'accepted and is given the finished document to translate (§7b describes what that pass ' +
      'produces). An overlay written here is discarded before the gates run, so it buys nothing ' +
      'and costs you output you should be spending on the lesson. Write the best English lesson ' +
      'you can; the Urdu is handled.';
  }
  if (want === 'en' && medium === 'ur') {
    return 'The teacher asked for ENGLISH, but this is an URDU-MEDIUM book: author the whole ' +
      'lp_doc in Urdu (§7). The book\'s language of instruction wins; a self-translated Urdu ' +
      'lesson in English is law L1d\'s exact failure.';
  }
  // An Urdu-MEDIUM book asked for in Urdu is authored in Urdu ONCE and carries no toggle. Said
  // out loud, because the branch above now demands an overlay in as many words and a model that
  // generalises the wrong way would translate an Urdu lesson into an Urdu lesson (brief §7b, and
  // visual_check V12 fails an Urdu-medium document that carries an ur_overlay at all).
  if (medium === 'ur') {
    return 'Author the whole lp_doc in Urdu — the book\'s own medium (§7b) — and emit NO '
      + 'ur_overlay: an Urdu-medium document has nothing to toggle.';
  }
  return `Author in the book's own medium: ${medium}.`;
}

// ── the budget card ─────────────────────────────────────────────────────────
//
// bd-vjk68. THE AUTHOR IS TOLD ITS BUDGET UP FRONT, WHERE IT WILL BE READ.
//
// The operator's complaint, verbatim: *"please make sure author is also aware of page/word
// budget etc, its weird that it only finds out later"*. It was half right and the half that was
// wrong matters. §8 of `brief_author_v3.md` DOES carry the caps on the first pass, in pages —
// but it sits at line ~890 of a 70KB system prompt, and the one sentence that says HOW to spend
// a page ("pages are spent on CARD COUNT… REMOVE WHOLE ITEMS") appears only in the revision
// prompt. So the first draft is written by a model that has been told a number it cannot
// measure and not told the quantity it can.
//
// This card is the fix, and it is deliberately three things and no more:
//
//   1. THE CAPS FOR THIS RENDER'S LANGUAGE, read from the renderer's own `pageCapsFor` — never
//      retyped here. A cap the prompt states and the gate does not enforce (or vice versa) is
//      the contradiction bd-owx8t was: two orders in one prompt, and the wrong one first.
//   2. AIMS IN UNITS THE MODEL CAN COUNT, derived from the corpus rather than invented:
//      `cap_policy_2026-09-04/derive_budget_card.py` over the 62 re-rendered documents (39
//      delivered off staging + the n=24 study's cells). Exam answerables median 6 (p25 6, p75 7);
//      model_answers median 4 (p25 2, p75 5); homework 3-4 with 5 the lint's existing hard stop;
//      whole document median 16,550 minified chars = the measured p50 of 7,690 completion tokens,
//      p90 ~8,300.
//   3. THE HONEST TERMS. Pages are measured after rendering, the model cannot see them, and a
//      long lesson is DELIVERED. Without that last sentence a length note reads as a gate and
//      the model cuts real pedagogy to clear it — which is the exact own-goal PR #597 removed.
//
// WHAT IT IS NOT: a ceiling. FINDING.md swept every candidate card-count ceiling over the whole
// corpus and the best trade anywhere catches 2 over-cap parts and blocks 33 good ones; the
// over-cap documents sit at or BELOW the median on every countable. So nothing here is linted,
// nothing here fails a document, and the numbers are stated as aims from lessons that fit.
//
// EXPECTED EFFECT, STATED HONESTLY SO NOBODY LATER READS MORE INTO IT: small. The one previous
// brief-side volume experiment on this pipeline (bake-off round 4) tightened every aim in §8 and
// measured no reduction at all. This is a change of POSITION and CONTENT, not just wording — it
// moves the budget from line 890 of the system prompt to line 1 of the user turn, and adds the
// countable the model was never given — but the honest prior is that it moves page counts a
// little, and the delivery policy above is what actually removes the failure class.
// bd-a8veu.22 — THE CARD AIMS AT THE SOFT TARGET, NOT AT THE CAP.
//
// Until 2026-09-12 this read `pageCapsFor(lang).max` and stated the HARD caps as the aim, then
// told the author "completeness beats page count". Both halves pointed the same way: write to the
// cap. The renderer has carried a soft target one page under each cap since the caps existed
// (`WARN_PAGES`), and nothing had ever shown it to the author — so the only length pressure in the
// system fired AT the cap and pushed documents back TO the cap. Four sandbox renders on
// 2026-09-12, four subjects across two grades, all came out at exactly 4 teach + 3 support = 7
// pages. The operator: *"all of them are 7 pages long"*.
//
// The cap is still stated, because it is a real boundary and an author aiming blind at a number it
// cannot see needs to know where the edge is — but it is stated AS the edge. The honest-terms
// paragraph stays untouched: it is what stops the model cutting real pedagogy to clear a number,
// and the own-goal PR #597 removed is still an own-goal.
function budgetCard(lang) {
  const { max: caps, warn: aim } = pageCapsFor(lang);
  return [
    '## YOUR PAGE BUDGET FOR THIS LESSON — read this before you write anything',
    '',
    `This lesson is laid out on A4 and MEASURED after you write it. AIM FOR `
      + `**TEACH ${aim.teach} pages, SUPPORT ${aim.support} pages**. The hard cap, where the render `
      + `fails, is one sheet further out: TEACH ≤ ${caps.teach} pages, SUPPORT ≤ ${caps.support} pages. `
      + `A lesson that lands between the aim and the cap is delivered — and it costs a revision round, `
      + `so aim at the aim.`,
    '',
    'You cannot count pages — you never see the layout. These you CAN count, and they are what',
    'the paper is actually spent on. Measured over 62 rendered lessons, the ones that FIT carry:',
    '',
    '  · exam_bank — about 6 answerables in total (MCQs + short response + each extended-response',
    '    part counted separately); 7 is the high end.',
    '  · model_answers — about 4 entries; 2 is common and perfectly acceptable.',
    '  · homework — 3 to 4 items (5 is the lint\'s hard stop).',
    '  · the whole lp_doc — a lesson that fits is roughly 7,700 tokens of JSON, and about 8,300',
    '    at the long end. Past that you are writing paper this lesson does not have.',
    '',
    'Those are AIMS taken from lessons that fit THE CAP, not gates: nothing above is checked, and',
    'no count of items has ever been the difference between a lesson that fits and one that does',
    'not. You are aiming one sheet tighter than that, so spend every countable at its low end —',
    '2 model answers, 3 homework items, 6 answerables — and write the COMPLETE lesson at that',
    'size. Cutting a required property to save space fails the whole document; a page is saved by',
    'dropping a WHOLE block, or moving it to the other part, never by shortening the words inside',
    'one.',
    '',
    'And the honest terms, so you aim rather than fear: the pages are measured after rendering,',
    'a lesson over the cap is STILL DELIVERED to the teacher, and if it runs long it costs one',
    'revision round — never the lesson. Do not compress by writing denser prose, and never drop',
    'the body size.',
    '',
  ].join('\n');
}

/** Printed learning outcomes the page-truth found, for the verbatim SLO quote. */
function printedOutcomes(pages) {
  const hits = [];
  const RE = /(learning outcomes?|students will be able to|by the end of this|سیکھنے کے نتائج|طلبہ اس قابل)/i;
  for (const pg of pages) {
    for (const b of pg.blocks || []) {
      const text = b.text || b.title || '';
      const items = (b.items || []).join(' ');
      if (RE.test(`${text} ${items}`)) {
        hits.push({ printed_page: pg.printed_page_number, text: `${text} ${items}`.trim().slice(0, 1400) });
      }
    }
  }
  return hits;
}

/**
 * THE BOOK'S MEDIUM, AS A LANGUAGE CODE — bd-xrv72.
 *
 * `_book.json` and `niete_lp612_segments.medium` both store the human LABEL: `"Urdu"` /
 * `"English"`, never `ur` / `en`. (Measured on staging: 1,000 segments, 694 `medium:"English"`
 * and 306 `medium:"Urdu"`, and not one ISO code among them.) `clampLanguage` is a CODE clamp
 * over `LANGUAGE_OFFER` and returns the `en` FLOOR for anything it does not recognise — so
 * `clampLanguage("Urdu") === "en"`, and every Urdu-medium book in the corpus was handed a
 * prompt opening with, verbatim:
 *
 *     "The teacher asked for URDU. This is an English-medium book, so author the lp_doc in
 *      ENGLISH…"
 *
 * under an identity line that contradicted itself in place: `medium: ur (en)`.
 *
 * The model usually overrode it, because the page-truth in front of it is visibly Urdu — d01
 * came back 77% Urdu and d02 73% — which is exactly why this survived: it looked like
 * "run-to-run variance" rather than a directive. It is a coin flip on a teacher's language, and
 * on d03 (`grade_7_zari_taleem`, a PCTB Urdu book) the coin came up English: an English lesson
 * under Urdu headings, `provenance.medium: "en"`, and `overlay_dropped = FALSE` — because the
 * worker reads the segment's own `language` column and THAT column was right. A clean-looking
 * row on a wrong-language lesson (rule 24(a): a status field is a claim).
 *
 * The fix is a translation at the boundary, not a widening of `clampLanguage`: that function is
 * the shared code clamp for the whole bot and must keep rejecting non-codes. The ISO `language`
 * column is preferred where it exists, because it is already a code; the label is mapped only as
 * the fallback. An unrecognised label still floors to English rather than throwing — this sits
 * on the authoring path and must not fail closed.
 */
const MEDIUM_LABELS = { urdu: 'ur', english: 'en' };
function mediumCode(...candidates) {
  for (const raw of candidates) {
    if (typeof raw !== 'string') continue;
    const v = raw.trim();
    if (!v) continue;
    const mapped = MEDIUM_LABELS[v.toLowerCase()] || v;
    // clampLanguage still owns the decision — this only speaks its language.
    const code = clampLanguage(mapped);
    // A recognised value wins outright; an unrecognised one falls through to the next
    // candidate rather than silently claiming the floor on the first junk field it meets.
    if (code === mapped) return code;
  }
  return clampLanguage(null); // the floor, from the one function that owns it
}

// ── the revision lane (bd-oak77.30) ─────────────────────────────────────────
//
// A 40-page chapter revision is NOT a normal lesson, and the brief has no vocabulary for one.
// Two things measured on 2026-09-07 say so:
//
//   • Every one of the 109 over-threshold production segments is `lp_type='revision'`, and NONE
//     of the 718 revision rows carries an `slo_text` (only 132 of their 1,197 source segments do)
//     — so the page-truth is the only place a revision objective can come from.
//   • The user turn hands the model `suggested lp_type: revision`, a value that is NOT in the
//     brief's closed list (STEM-1..3, LL-1..3, SS-1..3, RECALL, GEN-6-8). Read on a real delivered
//     15-page revision (`grade_7_english.c04.r990`), the model silently resolved it to LL-1 and
//     wrote a good but NARROW single-skill content day. At 40-63 pages that shape is a lesson we
//     technically delivered and a teacher would rightly ignore.
//
// SCOPE, DELIBERATELY NARROW. This block is emitted ONLY for a range wider than
// `MAX_SEGMENT_PAGES` — i.e. only for segments that fail 100% of the time today. The 609 revision
// segments at 25 pages or fewer are authored today and must not move: changing a lesson that
// works to chase one that does not is the wrong trade on a launch night. It lives in the USER
// turn rather than the brief so the system message stays byte-identical for every lesson and the
// shared prompt cache is not split.
function revisionSpanCard(segment, bundle) {
  const n = bundle.pages.length;
  const first = bundle.pages[0] && bundle.pages[0].printed_page_number;
  const last = bundle.pages[n - 1] && bundle.pages[n - 1].printed_page_number;
  return `## THIS IS A REVISION LESSON OVER A WHOLE CHAPTER — READ THIS BEFORE THE BRIEF'S lp_type LIST

You are given ${n} printed pages (${first}-${last}). That is the WHOLE span this lesson revises.
It is not a new-content day and it is not one sub-topic pulled out of the span.

- Choose \`RECALL\` unless another type genuinely fits better, and say why in \`lp_type\`. Do NOT
  write a concept-introduction or close-reading day over a chapter review; a single-skill lesson
  built from one corner of ${n} pages is the failure this instruction exists to prevent.
- SPREAD, then SECURE. Identify the small number of things across the WHOLE span a pupil must be
  able to do, and build an active retrieval drill on them — recall and use, never passive re-reading.
  Your objectives, your worked example, your practice and your exam bank must between them touch
  the span, not cluster on two pages of it.
- Do NOT try to re-teach ${n} pages in one period. Name the securable floor, drill it, and use
  \`page2.not_going\` to say honestly what this period does not cover.
- Cite real printed pages from across the range, not only the first few. Every fact still traces
  to the page-truth below.
- The exam bank is the revision's payload: make its items sample the span and carry the range's
  command words.
`;
}

/**
 * Said out loud when the lesson does NOT cover the whole range it was asked for.
 *
 * Unreachable in today's corpus — the widest segment is 63 printed pages against an 80-page
 * ceiling — and present anyway, because the defect this whole change descends from was a partial
 * lesson that no layer named. If it ever fires, the teacher's own copy says which pages she got.
 */
function partialCoverageCard(coverage, servedPages) {
  const first = servedPages[0] && servedPages[0].printed_page_number;
  const last = servedPages[servedPages.length - 1] && servedPages[servedPages.length - 1].printed_page_number;
  return `## THIS LESSON COVERS PART OF ITS RANGE — SAY SO ON THE PAGE

The segment asks for ${coverage.requested} printed pages; you are given ${servedPages.length}
(printed pages ${first}-${last}). The rest is not below and you must not invent it.

Write the lesson for the pages you HAVE, and state the covered range in the teacher's own language
in \`page2.not_going\` — she must be able to see, without comparing anything, that this period
covers printed pages ${first}-${last} and that the remainder of the range is not in it.
`;
}

function buildUserPrompt({ segment, bundle, lang, video }) {
  const book = bundle.book || {};
  // The book's medium is a language decision like any other, so it goes through the one
  // function that owns them — via `mediumCode`, which speaks the corpus's labels as well as
  // its codes (bd-xrv72). Order: the book record's own code, then its label, then the
  // segment's.
  const medium = mediumCode(book.language, book.medium, segment.language, segment.medium);
  const outcomes = printedOutcomes(bundle.pages);
  const ocTxt = outcomes.length
    ? outcomes.map((o) => `- (p.${o.printed_page}) ${o.text}`).join('\n')
    : '(none printed on these pages — author the objective from the SLO below and say so)';

  const videoTxt = video
    ? `A curated video has ALREADY been chosen for this lesson and is inserted mechanically after ` +
      `you answer. Put NO "video" key in your output — whatever you write there is discarded.\n` +
      `  url: ${video.url}\n  title: ${video.title}`
    : 'No video is available for this lesson. Emit NO "video" key — an unvalidated link must ' +
      'never reach a teacher, so anything you write there is discarded.';

  // THE BUDGET CARD IS THE FIRST THING IN THE TURN, above even the lesson's identity. It is
  // here rather than appended to the brief because §8 of the brief is line ~890 of a 70KB
  // system prompt, and "it only finds out later" is the operator's whole complaint.
  // Coverage is computed BEFORE the cards so the partial statement and the page-truth block can
  // never disagree about how many pages the lesson actually got.
  const ptReport = {};
  const pageTruth = compactPageTruth(bundle.pages, undefined, ptReport);
  const charDropped = (ptReport.droppedPages || []).length;
  const servedPages = charDropped
    ? bundle.pages.slice(0, bundle.pages.length - charDropped)
    : bundle.pages;
  const coverage = bundle.coverage || { requested: bundle.pages.length, complete: true };
  const partial = coverage.complete === false || charDropped > 0;
  const wide = bundle.pages.length > MAX_SEGMENT_PAGES;

  return `${budgetCard(lang)}
${wide ? revisionSpanCard(segment, { pages: servedPages }) : ''}${partial
  ? partialCoverageCard({ requested: coverage.requested || bundle.pages.length }, servedPages)
  : ''}# LESSON TO AUTHOR

## LANGUAGE
${languageDirective(lang, medium)}

lesson_id: ${segment.segment_id}
book_stem: ${segment.book_stem}  ·  ${book.title || ''}
grade: ${book.grade != null ? book.grade : segment.grade}  ·  subject: ${book.subject || segment.subject}  ·  medium: ${book.medium || segment.medium || medium} (${medium})
chapter: ${segment.chapter_number != null ? `${segment.chapter_number} — ${segment.chapter_title || ''}` : '(none)'}
section: ${segment.section_ref || '(none)'}
topic: ${segment.subtopic_title || segment.menu_title || segment.chapter_title || ''}
printed pages: ${bundle.pages.map((p) => p.printed_page_number).join(', ')}   (pdf offset ${book.offset})
period: ${segment.period_minutes || 40} minutes
suggested lp_type: ${segment.lp_type || '(unset)'}  — confirm or override, and say why
skill type: ${segment.skill_type || '(unset)'}  ·  day ${segment.day_number != null ? segment.day_number : '(unset)'} of the chapter
position in the chapter (INTERNAL corpus ids — ordering context only; these are NOT
titles and must NEVER appear in your output, least of all in \`sequence\`, which a
teacher reads on page 1): comes after [${segment.prev_segment_id || 'nothing'}], comes
before [${segment.next_segment_id || 'nothing'}]. In \`sequence.previous\` and
\`sequence.next\` write the TOPIC NAME of those lessons in the teacher's language, or
null if you do not know it.${segment.prev_segment_id ? '' : '\nThis is the FIRST lesson — nothing comes before it, so `sequence.previous` MUST be null.'}${segment.next_segment_id ? '' : '\nThis is the LAST lesson — nothing comes after it, so `sequence.next` MUST be null.'}

## THE SLO THIS SEGMENT CARRIES (quote it verbatim into slo.text_verbatim)
${segment.slo_text || '(none recorded on the segment — take one verbatim from the page-truth below)'}

## SEGMENT NOTES (operator/reviewer instructions — obey these over your own instincts)
${segment.notes || '(none)'}

## VIDEO
${videoTxt}

## PRINTED LEARNING OUTCOMES found in the page-truth
${ocTxt}

## PAGE-TRUTH — the printed pages, block by block. Everything you write must trace to this.
${pageTruth}

---
Return ONE JSON object conforming to lp_doc schema_version 3.0. No prose, no markdown fence.
`;
}

// bd-owx8t: THE PREAMBLE NO LONGER ORDERS A WORD CUT.
//
// It used to read "Fix EVERY listed defect, including every word-budget line: when a budget says
// CUT N words, actually delete that much text from that section rather than rewording it, and
// OVERSHOOT the cut by about 10%". That was written when BUDGET was a gate. It has not been one
// since 2026-09-03 (bd-wbvtb, `ADVISORY_CODES`), and leaving the sentence behind left the model
// under two contradictory orders in one prompt — this one, first and amplified, and the
// page-count block below saying in as many words that shortening sentences will NOT remove a page.
//
// Measured over 62 real lp_docs on 2026-09-04 (39 delivered off staging since the Urdu caps went
// live, plus the n=24 study's cells) replayed through the shipped lint: BUDGET fires on 59 of the
// 62 — on the documents teachers actually received — 119 lines against 8 from every other lint
// code combined, with whole-document counts of 1,290-1,830 words against a 1,200 ceiling. A rule
// that fires on 95% of a corpus carries no information about the 5%. And it is not even aimed at
// the right quantity: word count scores r = 0.375 against the renderer's own measured content
// height and r = 0.18 against printed pages.
//
// So every round spent real text — 10% more than asked — on a ceiling nothing has ever met, for a
// number that does not decide the page count being revised for. The defect is still computed,
// returned and stored on the row; it is drafting feedback, not an order.
const REVISION_PREAMBLE =
  'Your previous lp_doc is below, followed by every defect found by the schema validator and ' +
  'the deterministic lint.\n\n' +
  'Return the COMPLETE corrected lp_doc JSON — the whole document, not a patch, not a diff. ' +
  'Fix EVERY listed defect. Change nothing else. Keep every fact traceable to the same ' +
  'page-truth.\n\n';

/**
 * THE VISUAL CONTRACT IS LISTED FIRST, AND IT IS LISTED AS A THING TO FIX.
 *
 * Measured across the n=24 study's 118 revision rounds, the defect lines the model was handed
 * were: `PAGE COUNT` **158 times**, `OVERFLOW` 7, `FIGURE TOO SMALL` 4 — and `VISUALS` once, in
 * 24 runs. Every sustained instruction in the ladder said DELETE, and the page-count block below
 * says it in as many words ("REMOVE WHOLE ITEMS", "Shortening sentences will NOT remove a page").
 * A diagram costs page height. Under five rounds of that, with nothing pulling the other way, the
 * cheapest surviving figure wins — which is how the corpus arrived at 1.77 diagrams a lesson
 * against its own stated floor of 2, and 83.5% of them the three types that cost the least space.
 *
 * So ordering here is not cosmetic. Two things fix it, and both are needed:
 *
 *   • the page cap is SOFT (see the cap policy) — length yields, the visual floor does not;
 *   • and the list the model reads puts the visual defects at the top, under a heading that says
 *     to ADD the missing figure, so it cannot be read as one more thing to cut.
 *
 * `VISUAL:` lines are hoisted out of the lint block rather than reordered inside it, because a
 * heading is the part the model actually acts on — the same reason the page-count block exists at
 * all instead of a bare "it is too long".
 */
const isVisual = (d) => String(d).startsWith('VISUAL:');

// ── targeted revision (bd-ga7xz) ─────────────────────────────────────────────
//
// BREAKDOWN.md §4 lever 2: every revision round re-emits the ENTIRE ~7,900-token lp_doc, at
// ~6.3s per 1k output tokens (R² 0.911) — a round that exists to fix one page re-writes the
// whole lesson. Behind LP612_TARGETED_REVISION (default false), a revision round instead asks
// for a REPLACEMENT MAP of pointer -> complete replacement subtree, so the model spends its
// output on the parts that changed.
//
// THE SHAPE IS POINTER -> WHOLE-SUBTREE REPLACEMENT, NOT RFC-6902 OPS, ON MEASURED EVIDENCE.
// `sanitizeOverlay`'s own comment block records the failure this is built to avoid: of 55
// `ur_overlay` JSON Pointers this same model emitted for one real document, EIGHT addressed
// blocks it had not written (bd-vnyuw). A fine-grained op ("insert this element inside that
// array") is exactly the shape that failure hits. Asking for coarse, NAMED subtree
// replacements — "here is the new `/page2/exam_bank`" — removes the failure mode by
// construction: the model cannot mis-point *inside* a subtree it is handing back whole.
//
// THE ADDRESS SPACE IS BOUNDED AND DERIVED FROM THE DOCUMENT ITSELF, never a hardcoded
// schema guess — a pointer list typed once here would drift from the doc's real shape the
// day a section or a page2 key is added upstream.

/**
 * The pointers a targeted-revision reply is allowed to use — one per top-level section
 * (`/sections/0`, `/sections/1`, …), one per key actually present under `page2`
 * (`/page2/exam_bank`, `/page2/model_answers`, …), and one for every other top-level key of
 * the document (`/objectives`, `/materials`, `/sequence`, …). Computed fresh from THIS doc, so
 * it can never name a pointer the document does not have.
 */
function deriveAllowedPointers(doc) {
  const allowed = [];
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return allowed;
  if (Array.isArray(doc.sections)) {
    doc.sections.forEach((_, i) => allowed.push(`/sections/${i}`));
  }
  if (doc.page2 && typeof doc.page2 === 'object' && !Array.isArray(doc.page2)) {
    for (const k of Object.keys(doc.page2)) allowed.push(`/page2/${k}`);
  }
  for (const k of Object.keys(doc)) {
    if (k === 'sections' || k === 'page2') continue;
    allowed.push(`/${k}`);
  }
  return allowed;
}

/**
 * Merge a `{ "<pointer>": <replacement subtree> }` map onto a DEEP CLONE of `doc`.
 *
 * ALL-OR-NOTHING. Every pointer must be (a) well-formed, (b) in `deriveAllowedPointers(doc)`,
 * (c) resolvable to a location that already exists on the document, and (d) a same-KIND
 * replacement (object for object, array for array, primitive for primitive — never an array
 * replacing an object, etc). One failing pointer rejects the WHOLE patch rather than applying
 * the rest: a half-merged document is worse than no merge, because the caller's fallback is a
 * full rewrite, not a partial-patch repair.
 *
 * Never mutates the document the caller is still holding — `doc` is deep-cloned before any
 * write, and the clone is only handed back on success.
 *
 * @returns {{ok: boolean, doc: object, errors: string[]}} `doc` is the merged clone on
 *   success, or the ORIGINAL `doc` (untouched) on failure.
 */
function applyReplacements(doc, replace) {
  if (!replace || typeof replace !== 'object' || Array.isArray(replace)) {
    return { ok: false, doc, errors: ['replace must be an object of pointer -> value'] };
  }
  const allowed = new Set(deriveAllowedPointers(doc));
  const clone = JSON.parse(JSON.stringify(doc));
  const kindOf = (v) => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v);
  const errors = [];
  const planned = [];

  const seen = new Set();
  for (const [raw, value] of Object.entries(replace)) {
    // bd-9mc3nz.1: the model often writes `sections/0` for `/sections/0`. Rejecting it threw away a
    // valid patch and forced a full rewrite (19 of 31 rejections in 7 days on prod; one pushed a G10
    // Islamiat lesson past AUTHOR_TIMEOUT). A bare pointer is read with its "/" ONLY when that names
    // an allowed location; every rule below still applies to it.
    const pointer = typeof raw === 'string' && !raw.startsWith('/') && allowed.has(`/${raw}`) ? `/${raw}` : raw;
    if (typeof pointer !== 'string' || !pointer.startsWith('/')) {
      errors.push(`malformed pointer: ${pointer}`);
      continue;
    }
    if (seen.has(pointer)) {
      errors.push(`pointer named twice: ${pointer}`);
      continue;
    }
    seen.add(pointer);
    if (!allowed.has(pointer)) {
      errors.push(`pointer not in the allowed list: ${pointer}`);
      continue;
    }
    let loc;
    try {
      loc = pointerParent(clone, pointer);
    } catch (e) {
      errors.push(`malformed pointer: ${pointer}`);
      continue;
    }
    if (!loc) {
      errors.push(`pointer does not resolve: ${pointer}`);
      continue;
    }
    const key = Array.isArray(loc.parent) ? Number(loc.key) : loc.key;
    const existing = loc.parent[key];
    if (existing === undefined) {
      errors.push(`pointer does not resolve: ${pointer}`);
      continue;
    }
    if (kindOf(existing) !== kindOf(value)) {
      errors.push(`type mismatch at ${pointer}: was ${kindOf(existing)}, replacement is ${kindOf(value)}`);
      continue;
    }
    planned.push({ parent: loc.parent, key, value });
  }

  if (errors.length) return { ok: false, doc, errors };
  for (const { parent, key, value } of planned) parent[key] = value;
  return { ok: true, doc: clone, errors: [] };
}

/**
 * What shape did a targeted-revision reply actually take?
 *
 * `{"replace": {...}}` -> mode 'replace'. `{"full": {...}}` -> mode 'full' (the escape hatch
 * the prompt names for a structural fix). Anything else — prose, an object with neither key, a
 * bare lp_doc with no wrapper — is 'invalid': the caller treats it exactly like a rejected
 * patch and falls back to a full rewrite, never assumes it happens to BE the doc.
 */
function parseTargetedReply(parsed) {
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    if (parsed.full && typeof parsed.full === 'object' && !Array.isArray(parsed.full)) {
      return { mode: 'full', doc: parsed.full };
    }
    if (parsed.replace && typeof parsed.replace === 'object' && !Array.isArray(parsed.replace)) {
      return { mode: 'replace', replace: parsed.replace };
    }
  }
  return { mode: 'invalid' };
}

/**
 * bd-oak77.19: WHY `parseTargetedReply` said 'invalid', as the same `{pointers, errors}` pair a
 * rejected merge carries — so `patch_rejected` never arrives as `pointers:[] errors:[]`. The
 * pointers are the reply's own top-level keys (what the model DID send), escaped as JSON Pointer
 * tokens. Telemetry only: nothing decides on this.
 */
function describeInvalidReply(parsed) {
  const kind = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);
  if (kind(parsed) !== 'object') {
    return { pointers: [], errors: [`reply must be an object with "replace" or "full", got ${kind(parsed)}`] };
  }
  const keys = Object.keys(parsed);
  const pointers = keys.slice(0, 10).map((k) => `/${k.replace(/~/g, '~0').replace(/\//g, '~1')}`);
  const errors = [];
  for (const k of ['replace', 'full']) {
    if (k in parsed && kind(parsed[k]) !== 'object') {
      errors.push(`"${k}" must be an object, got ${kind(parsed[k])}`);
    }
  }
  if (!errors.length) {
    errors.push(`reply has neither "replace" nor "full" (top-level keys: ${keys.slice(0, 10).join(', ') || 'none'})`);
  }
  return { pointers, errors };
}

function targetedRevisionPreamble(allowedPointers) {
  return (
    'Your previous lp_doc is below, followed by every defect found by the schema validator and '
    + 'the deterministic lint.\n\n'
    + 'Return ONLY the parts that need to change, as a REPLACEMENT MAP:\n'
    + '  {"replace": {"<json-pointer>": <the COMPLETE replacement value for that subtree>, ...}}\n'
    + 'Each pointer must be EXACTLY one of the ALLOWED POINTERS listed below, and each value must '
    + 'be the COMPLETE corrected subtree at that pointer — not a further patch or diff on it. Fix '
    + 'every listed defect this way, touching only the parts that need it. Change nothing else, '
    + 'and do not repeat an unaffected section in your reply.\n\n'
    + 'ALLOWED POINTERS — use ONLY these; any other pointer is rejected and costs the round:\n'
    + allowedPointers.map((p) => `  ${p}`).join('\n') + '\n\n'
    + 'Use the escape hatch instead when the fix is STRUCTURAL — a schema error that changes the '
    + 'shape of the document, or a change that touches more than about a third of it:\n'
    + '  {"full": {...the complete corrected lp_doc JSON...}}\n'
    + 'Use "full" only when "replace" genuinely cannot express the fix. Keep every fact traceable '
    + 'to the same page-truth either way.\n\n'
  );
}

/** Any page defect at all — the trigger for the repair block. */
const PAGE_DEFECT = /PAGE (COUNT|TARGET)/;
/**
 * The part the renderer NAMED. It always writes the part as the token right after the code
 * (`render_lp.js:609`, `:617`, `:652`), and the cap loop iterates `Object.entries(CAPS.max)`, so
 * the only two values that can appear here are `teach` and `support`. The two whole-PDF guards
 * (`:1009`, `:1014`) name no part — they match PAGE_DEFECT and not this.
 */
const PAGE_DEFECT_PART = /PAGE (?:COUNT|TARGET):\s*(teach|support)\b/i;

/**
 * The repair instruction for a page defect — ADDRESSED TO THE PART THAT IS ACTUALLY OVER.
 *
 * bd-a8veu.13. Until now this block was one paragraph, written for the support page, and it went
 * out whatever the renderer had refused: card count, and "drop exam_bank questions and
 * model_answers entries". Every object it named lives on the SUPPORT page. A TEACH over-cap
 * therefore got five rounds of advice it could not act on — sandbox 2026-09-12, correlationId
 * lp612:grade_6_geography.c04.p063-064:2598108b carried `teach needs 7 pages, cap is 4` through
 * every round and shipped at 10 PDF pages. The instruction was not ignored; it was unactionable.
 *
 * It was stale a second way: bd-a8veu.10 moved `page2.mistakes` into the end of Development and
 * `page2.differentiation` into the end of the section that carries the practice, so both now cost
 * TEACH pages — while this block went on listing them as support-page cuts.
 *
 * A defect that names no part gets BOTH clauses. An unattributable number may narrow nothing.
 */
function pageCountRepair(render) {
  const defects = render || [];
  if (!defects.some((d) => PAGE_DEFECT.test(d))) return '';

  const parts = new Set();
  for (const d of defects) {
    const m = PAGE_DEFECT_PART.exec(d);
    if (m) parts.add(m[1].toLowerCase());
  }
  const teach = parts.size === 0 || parts.has('teach');
  const support = parts.size === 0 || parts.has('support');

  // MEASURED, not guessed: page2 held 658 words across 6 A4 pages — about 110 words a page. Both
  // parts are built from BOXES with fixed chrome at the body floor the renderer enforces, so
  // pages are spent on box count and barely at all on prose length. The first render-gated run
  // proved it: told only "it is too long", the model shortened sentences and moved 6 pages to 5.
  // bd-a8veu.22: a `PAGE TARGET` needs this theory too, or it is the same "make it shorter".
  let out = '\n\nHOW TO FIX A PAGE-COUNT ERROR: a page comes back only when a WHOLE BLOCK or a '
    + 'WHOLE CARD leaves the document — shortening the prose inside one reflows the text and '
    + 'removes nothing. And cut in the part the defect NAMES above: the two parts print '
    + 'separately, so a cut in the other one leaves this number exactly where it was. ';

  if (teach) {
    out += 'TEACH IS OVER (the teaching flow). Its pages are built from sections[] — every block '
      + 'inside every section prints there, in order — so the cut is whole blocks out of the '
      + 'tallest sections the defect lists above, keeping at least one block in every section. '
      // The lever the model reached for for five rounds. Naming it is the counter-pressure.
      + 'Nothing on the support page costs a teach page: deleting exam_bank items or '
      + 'model_answers entries will NOT move this number, so do not spend the round there. '
      // bd-a8veu.10 moved both of these into the flow. They are teach-page cuts now.
      + 'Two page2 groups now print INSIDE the flow and cost teach pages — page2.mistakes at the '
      + 'end of Development and page2.differentiation at the end of the section that carries the '
      + 'practice; moving either back to the reference page is a real cut. A practice block of 3 '
      + 'or more items breaks item by item, so it is the one place a partial cut is possible; '
      + 'every other block is all-or-nothing. ';
  }

  if (support) {
    out += 'SUPPORT IS OVER (the reference page), and its pages are spent on CARD COUNT, not on '
      + 'word count — each exam_bank item and model_answers entry is a box with its own heading '
      + 'and padding. Shortening sentences will NOT remove a page. REMOVE WHOLE ITEMS instead, '
      + 'fewest-value first — drop exam_bank questions and model_answers entries until the part '
      + 'fits, and keep the ones that carry the lesson. ';
  }

  // The first valid end-to-end run obeyed the instruction above and then deleted a REQUIRED key
  // out of page2.differentiation, so the document died on schema instead of page count. Lists are
  // where dropping an entry is free; an OBJECT with required keys is a broken document. Saying
  // what to cut without saying what is structural is what cost that run.
  out += 'NEVER REMOVE A REQUIRED PROPERTY to save space: cut only from LISTS — an array of '
    + 'blocks, items or rows, where dropping an entry leaves the document valid. '
    + 'page2.differentiation must keep stuck, barrier and early; every other required field '
    + 'stays. Shorten those in place if you must, but a missing required property fails the whole '
    + 'document and wastes the round. '
    // The diagram is the FIRST thing a length instruction reaches for — it is the biggest single
    // object on the page and the easiest to justify dropping. It is also the thing §4b makes
    // mandatory, and the thing the corpus proves does not survive five rounds of "make it
    // shorter". Naming it is the counter-pressure.
    + 'AND DO NOT REMOVE A DIAGRAM: the visual contract in §4b is a floor, the page count is '
    + 'not — a lesson that comes in one page over with its figures intact is served, and a '
    + 'lesson that fits by dropping its figures is not. If a figure is genuinely too tall, '
    + 'make it smaller (a `flow` with direction "lr" instead of "tb", fewer branches, shorter '
    + 'labels) rather than deleting it.';

  return out;
}

/**
 * bd-5w13w — the retry after a rejected "worse" candidate. doc/gates/notes are unchanged by a
 * rejection, so without this the retry is byte-identical to the round that just failed. The
 * running count makes every consecutive rejection's prompt distinct; the rejected attempt's own
 * defects tell the model which route not to take again. Empty when nothing was rejected, so the
 * prompt is byte-identical to before for every caller that does not pass `rejected`.
 */
function rejectedAttemptBlock(rejected) {
  if (!rejected || !rejected.count) return '';
  const fails = (rejected.fails || []).join('\n') || '(none recorded)';
  return `=== YOUR LAST ${rejected.count} REVISION ATTEMPT(S) WERE REJECTED — TRY A DIFFERENT APPROACH ===\n`
    + 'Each came back WORSE than the document below and was discarded, so the document below is '
    + 'still the one to revise. Do not repeat the same edit: fix the defects by a different route. '
    + 'The most recent rejected attempt had these defects:\n' + fails + '\n\n';
}

function buildRevisionPrompt({ doc, gates, originalUser, notes, lang, targeted = false, stableFirst = false, rejected = null }) {
  // ADVISORY defects are recorded, not chased (see ADVISORY_CODES). A defect the ladder will not
  // spend a round on must not spend the model's attention either: showing it under "Fix EVERY
  // listed defect" is an order to act on something we have decided does not matter.
  const kept = gates.lint.filter((d) => !isAdvisory(d));
  const visual = kept.filter(isVisual);
  const lint = kept.filter((d) => !isVisual(d));
  const warns = gates.warns.filter((d) => !isAdvisory(d));
  // The SAME card the first pass opened with, first again — above the defect lists, not buried
  // under them. `originalUser` carries a copy too, but it is appended LAST, ~40k tokens down,
  // which is exactly the position the operator objected to. Restating it costs ~250 tokens
  // against a 40,211-token revision prompt whose duration is explained (R² 0.91) by OUTPUT
  // volume alone, with a NEGATIVE input coefficient — so this is free in latency terms.
  // Flag OFF (default): REVISION_PREAMBLE, byte-identical to before bd-ga7xz — this function's
  // output must not move at all for the untargeted caller (the edit lane, and every existing
  // test). Flag ON: the targeted preamble, with the allowed-pointer list computed fresh from
  // THIS doc.
  const preamble = targeted ? targetedRevisionPreamble(deriveAllowedPointers(doc)) : REVISION_PREAMBLE;
  // bd-w65g9 (BP2). `originalUser` is the ~40k-token task — page-truth and all — and it is
  // byte-identical on every round, while everything else here changes every round. Caching is a
  // prefix match, so a stable block appended LAST can never be cached: the volatile defect list
  // ahead of it invalidates the entry on every call. `stableFirst` hoists it to the FRONT so a
  // breakpoint can sit at its end, and the caller passes exactly these bytes as the cache prefix.
  //
  // Ordering is the only thing that changes, and it changes in the direction the revision ask
  // wants anyway: the task is stated first, then "you already attempted this, here is what is
  // wrong with it" — the defects land LAST, nearest the model's answer, instead of in the middle.
  // The relative order of everything inside the volatile block is untouched.
  const volatile_ = budgetCard(clampLanguage(lang)) + '\n' + preamble +
    (notes ? `=== THE OPERATOR'S NAMED DEFECTS — THESE OUTRANK EVERYTHING BELOW ===\n${notes}\n\n` : '') +
    rejectedAttemptBlock(rejected) +
    (visual.length
      ? '=== THE VISUAL CONTRACT (§4b) — FIX THESE FIRST, BY ADDING A FIGURE ===\n'
        + 'These are missing PICTURES, and the fix is always to put one in — never to delete '
        + 'something else to make room, and never to satisfy a later page-count note by dropping '
        + 'a diagram. Page length is soft here; this floor is not. Emit the exact spec shape from '
        + 'brief §4b.4 for the type named, and put it beside the beat it explains.\n'
        + visual.join('\n') + '\n\n'
      : '') +
    '=== PREVIOUS lp_doc ===\n' + JSON.stringify(doc, null, 1) +
    '\n\n=== SCHEMA ERRORS ===\n' + (gates.schema.join('\n') || '(none)') +
    '\n\n=== LINT ERRORS ===\n' + (lint.join('\n') || '(none)') +
    // The renderer's own words, verbatim. "Make it shorter" and "support needs 6 pages; the cap
    // is 4" are different instructions, and only the second one tells the model how much to cut
    // and from WHICH part of the document.
    '\n\n=== PAGE / LAYOUT ERRORS (the rendered page refused these) ===\n'
      + ((gates.render || []).join('\n') || '(none)') +
    // Addressed to the part the renderer named — see pageCountRepair, and bd-a8veu.13 for the
    // five rounds of support-page advice a teach over-cap used to get.
    pageCountRepair(gates.render) +
    '\n\n=== LINT WARNINGS ===\n' + (warns.join('\n') || '(none)');
  // Flag OFF: byte-for-byte the prompt this function has always returned.
  if (!stableFirst) {
    return volatile_ + '\n\n=== THE ORIGINAL TASK (same page-truth, unchanged) ===\n' + originalUser;
  }
  // Flag ON: the SAME two halves, swapped. `originalUser` leads with nothing before it, so the
  // cached prefix is exactly the round-0 user turn — see `userContent`'s startsWith guard.
  return originalUser
    + '\n\n=== YOU HAVE ALREADY ATTEMPTED THE TASK ABOVE. REVISE YOUR PREVIOUS ANSWER. ===\n\n'
    + volatile_;
}

// ── the video slot ──────────────────────────────────────────────────────────

/**
 * The segment's `yt` is the authority for the development section's video slot, and the ONLY
 * one. The brief asks the model for a video because upstream had an agent picking and
 * live-validating one; here the link is curated data on the segment, so it is written in
 * mechanically and anything the model invented is DELETED.
 *
 * Why delete rather than leave: a model-authored YouTube URL is unvalidated by construction, and
 * an unvalidated link on a lesson plan is a teacher standing in front of a class with a dead
 * video or someone else's content. This is the routing rule the pipeline states for itself —
 * anything mechanically decidable is repaired mechanically, and nothing judgement-shaped ever
 * is. A key is mechanical.
 */
function parseYt(yt) {
  if (!yt) return null;
  let v = yt;
  if (typeof v === 'string') {
    try { v = JSON.parse(v); } catch (_) { return null; }
  }
  if (!v || typeof v !== 'object') return null;
  const url = typeof v.url === 'string' ? v.url.trim() : '';
  const title = typeof v.title === 'string' ? v.title.trim() : '';
  if (!/^https?:\/\//.test(url) || title.length < 3) return null;
  const out = { url, title };
  for (const k of ['channel', 'duration', 'why', 'checked_at']) {
    if (typeof v[k] === 'string' && v[k].trim()) out[k] = v[k].trim();
  }
  return out;
}

/**
 * Repair `ur_overlay` before the schema wall, or drop it.
 *
 * The field is optional, and for an English-medium book asked for in Urdu the brief tells the
 * model in as many words: "Do NOT emit ur_overlay yourself." It emitted one anyway, and not as
 * an object — so the renderer refused the whole document with
 * `SCHEMA INVALID … /ur_overlay must be object`, on staging, AFTER a full authoring run. The
 * lesson was written and it was fine; it died at the last gate on a field nothing needed.
 *
 * This is the "assert the prompt's contract in code" rule: the model complies almost always and
 * freestyles the rest, and a schema is a wall rather than a repair. So the repair happens first.
 *
 * Deliberately narrow — DROP what cannot be valid, never invent. The schema says an overlay is a
 * map of JSON-Pointer (`^/`) to replacement STRING; anything else is not a lossy overlay, it is
 * not an overlay, and every document renders correctly without one. An overlay left with nothing
 * valid is removed rather than left as `{}`, so that "did the model write one?" stays answerable.
 *
 * ── AND A POINTER THAT CANNOT BE APPLIED IS DROPPED TOO (bd-vnyuw, 2026-09-05) ──────────────
 *
 * Found by running the fix rather than by reading it. Once `languageDirective` stopped
 * forbidding the overlay, the very first authoring call for `grade_8_mathematics.c01.p006-009`
 * came back with 55 pointers — and EIGHT of them addressed blocks the model had not written:
 *
 *   ur_overlay: pointer targets nothing: /sections/1/blocks/2/legend
 *   ur_overlay: pointer does not resolve: /sections/1/blocks/3/steps/0
 *
 * `applyOverlay` collects those as `errors`, and `render_lp.js` **throws `OVERLAY_INVALID` and
 * refuses the whole document** the moment `errors` is non-empty. So the fix for "she receives an
 * English lesson" had, on its own, manufactured "she receives NO lesson" — the exact failure
 * class this lane exists to remove, and the same shape as the `SCHEMA INVALID … /ur_overlay must
 * be object` incident this function was written for in the first place.
 *
 * A pointer that resolves to nothing replaces nothing: dropping it cannot lose one character,
 * and keeping it loses the lesson. A FROZEN pointer is dropped for the same reason — it is an
 * error in the same list and equally fatal. Both are mechanically decidable, which is the whole
 * test for whether a repair belongs here.
 *
 * The signal is NOT lost, which is what makes this a repair rather than a cover-up: every
 * dropped pointer lowers the overlay's coverage, and `lint_lp.js`'s `OVERLAY_MISSING` blocks
 * below half and names the pointers still missing. The ladder is told to write them properly;
 * the teacher is not told nothing.
 *
 * The resolver and the frozen list are imported from `lib/overlay.js` — the renderer's own —
 * so this function and `applyOverlay` cannot drift apart about what "applicable" means.
 */
function sanitizeOverlay(doc) {
  if (!doc || !Object.prototype.hasOwnProperty.call(doc, 'ur_overlay')) return doc;

  const ov = doc.ur_overlay;
  const isPlainObject = ov && typeof ov === 'object' && !Array.isArray(ov);
  if (!isPlainObject) {
    delete doc.ur_overlay;
    return doc;
  }

  /** Exactly `pointerSet`'s precondition, and `frozenReason`'s veto, asked without mutating. */
  const applicable = (pointer) => {
    if (frozenReason(doc, pointer)) return false;
    let loc;
    try {
      loc = pointerParent(doc, pointer);
    } catch (_) {
      return false; // not a well-formed pointer at all
    }
    if (!loc) return false;
    const k = Array.isArray(loc.parent) ? Number(loc.key) : loc.key;
    // bd-oak77.42: a board block's derived `/gloss` exists only in the overlay (SYNC §3.27).
    return loc.parent[k] !== undefined || glossSource(doc, pointer) !== undefined;
  };

  const kept = {};
  for (const [pointer, value] of Object.entries(ov)) {
    if (!pointer.startsWith('/') || typeof value !== 'string') continue;
    if (!applicable(pointer)) continue;
    kept[pointer] = value;
  }
  if (Object.keys(kept).length) doc.ur_overlay = kept;
  else delete doc.ur_overlay;
  return doc;
}

/**
 * THE LADDER'S DOCUMENT CARRIES NO OVERLAY — bd-zle0u.
 *
 * `languageDirective` tells the model not to write one, and this is the code that makes the
 * sentence true rather than hopeful. It matters for a reason that is not cost: a model that
 * writes a PARTIAL overlay while being told not to bother produces a document the renderer will
 * happily apply, and the teacher gets a page of half-Urdu prose under an Urdu label — the exact
 * shape of bd-vnyuw's second half, arrived at from the other direction. The overlay pass writes
 * the overlay, checks its coverage against `OVERLAY_MISSING`, and only then may one exist.
 *
 * Deliberately silent about frozen pointers and validity: nothing here is being repaired, the
 * whole key is being removed, and `sanitizeOverlay` (which runs first) still owns the repair
 * semantics for every caller that legitimately has an overlay.
 *
 * @returns {number} how many pointers were discarded — 0 on the compliant path, which is what
 *   the caller logs. A non-zero count is the measure of how often the directive is ignored, and
 *   it is worth knowing before anyone trusts a prompt sentence again.
 */
function stripOverlay(doc) {
  if (!doc || typeof doc !== 'object') return 0;
  if (!Object.prototype.hasOwnProperty.call(doc, 'ur_overlay')) return 0;
  const ov = doc.ur_overlay;
  const n = ov && typeof ov === 'object' ? Object.keys(ov).length : 0;
  delete doc.ur_overlay;
  return n;
}

/**
 * Drop top-level keys `lp_doc` does not define.
 *
 * Measured on staging twice in one morning, on two different segments:
 *
 *   SCHEMA INVALID — / must NOT have additional properties ('provenance_note')
 *   SCHEMA INVALID — /ur_overlay must be object
 *
 * Both are the same failure. The model adds something the schema forbids and a lesson that is
 * otherwise finished — 265 s and three revision rounds in — is discarded at the last gate. The
 * teacher waits four minutes and gets an apology for a document that was fine.
 *
 * The root schema is `additionalProperties: false`, so an unknown key is BY DEFINITION one the
 * renderer can never read: dropping it cannot lose anything, while keeping it loses the whole
 * lesson. That makes this a mechanical repair of a mechanically-decidable defect, not a
 * judgement call being automated — the same routing rule `parseYt` follows.
 *
 * ONLY the top level. A nested additionalProperties failure is a real shape defect that the
 * revision ladder should be told about and fix, not something to paper over.
 *
 * The allowed set is read FROM THE SCHEMA. A hardcoded list would silently start deleting real
 * fields the day someone adds one.
 */
/**
 * Internal corpus ids must never reach the sequence strip (bd-w56zx).
 *
 * The strip is rendered verbatim under the masthead on page 1, so a leaked id is
 * printed on a lesson a teacher carries into a classroom. It happened on the first
 * native-Urdu render: `sequence.previous = "grade_10_urdu.p1c01.r990"`.
 *
 * The prompt has been fixed to stop labelling internal ids with the output field's
 * own names, which is what invited the copy-through. This is the half that does not
 * depend on the model obeying: a prompt instruction is not an input contract (root
 * CLAUDE.md rule 24c), so the check runs in CODE, before the gates, on the first
 * parse and on every revision round — exactly where sanitizeOverlay runs.
 *
 * It never invents. The three NULLABLE fields are dropped. `this` is required with
 * minLength 3, so nulling it would make the document schema-invalid and cost the
 * whole round — a worse outcome than the leak — and it is instead replaced with the
 * segment's own human title, which we already hold on the row.
 *
 * @returns {string[]} notes, empty when the document was already clean
 */
function sanitizeSequence(doc, segment = {}) {
  const notes = [];
  const seq = doc && doc.sequence;
  if (!seq || typeof seq !== 'object') return notes;

  // The ids we actually handed the model. Exact matches need no heuristic.
  const known = [segment.segment_id, segment.prev_segment_id, segment.next_segment_id]
    .filter((v) => typeof v === 'string' && v.length > 0);

  // Backstop for an id the model INVENTED, which a teacher cannot tell from a real
  // one. Deliberately tight: <book_stem>.<chapter_key>.<locator>, all lowercase,
  // no spaces. A human title has spaces or capitals or non-Latin script, so
  // "Section 1.2 — Physical quantities" and "Ch. 3 assessment (day 12)" do not match.
  const ID_SHAPE = /\b[a-z][a-z0-9_]*\.[a-z0-9_]+\.[a-z0-9_-]+\b/;

  const looksLikeId = (v) =>
    typeof v === 'string' && (known.some((id) => v.includes(id)) || ID_SHAPE.test(v));

  for (const field of ['previous', 'next', 'checkpoint']) {
    if (looksLikeId(seq[field])) {
      notes.push(`sequence.${field}: dropped an internal segment id (${seq[field]})`);
      seq[field] = null;
    }
  }

  // bd-oak77.33: a FIRST lesson has no predecessor — the corpus row says so with an explicit
  // null/empty prev_segment_id. Anything in `previous` then is a topic the model made up, so it
  // is dropped to null. A row that never carried the field is no evidence either way: left alone.
  if ('prev_segment_id' in segment && !segment.prev_segment_id && seq.previous != null) {
    notes.push(`sequence.previous: dropped a predecessor on a first lesson (${seq.previous})`);
    seq.previous = null;
  }

  // bd-oak77.38: the mirror at the other end — a LAST lesson has no successor.
  if ('next_segment_id' in segment && !segment.next_segment_id && seq.next != null) {
    notes.push(`sequence.next: dropped a successor on a last lesson (${seq.next})`);
    seq.next = null;
  }

  if (looksLikeId(seq.this)) {
    const title = segment.subtopic_title || segment.menu_title || segment.chapter_title;
    if (title) {
      notes.push(`sequence.this: replaced an internal segment id with the segment title`);
      seq.this = title;
    }
    // With no title on the row there is nothing truthful to substitute, so the id
    // stays and the schema gate reports it. Inventing a lesson name would be worse.
  }

  return notes;
}

/**
 * bd-znzjqi — a misspelled field name (live: `page2.coaching_lookfer`, three rounds running) is renamed to the
 * one schema key it is near, before the gate reads the document. See lp612-key-repair.js for the narrow rule.
 */
function repairKeys(doc) {
  const renamed = repairNearMissKeys(doc);
  if (renamed.length) logEvent('lp612.author.keys_repaired', { renamed });
  return doc;
}

function sanitizeUnknownTopLevel(doc) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return doc;
  const allowed = (docSchema && docSchema.properties) ? Object.keys(docSchema.properties) : null;
  // No schema, no opinion — never guess at what is allowed.
  if (!allowed || !allowed.length) return doc;
  for (const k of Object.keys(doc)) {
    if (!allowed.includes(k)) delete doc[k];
  }
  return doc;
}

/**
 * bd-oak77.32, Defect B — a placeholder objective code (`O1`, `O2`, …) that repeats silently
 * shrinks `taughtSlos(doc)` (`lint_lp.js` ~L346): the chip numbering the model painted is wrong,
 * and a homework item correctly tagged to the objective the duplicate shadowed fails `HW_TAGS`
 * (~L1537) as untaught. Subjects with no real curriculum SLO are told to invent an `O#`-style
 * code per objective (confirmed in the flash briefs); the model sometimes repeats one instead of
 * counting up.
 *
 * A REAL curriculum code (anything not matching `/^O\d+$/`) is left alone even when it
 * legitimately repeats — two objectives teaching the same SLO in one lesson is normal, and this
 * function has no business rewriting curriculum.
 *
 * For a placeholder code, only a REPEAT is renumbered. The FIRST occurrence keeps its code: a
 * homework item that already points at it is still naming the right objective, so renumbering
 * the first occurrence too would invalidate a reference for no gain — guessing it meant the
 * second would be invention. Each 2nd-or-later occurrence gets the next unused `O`-number, in
 * the order the duplicates appear.
 *
 * `homework.items[].slo_code` is never rewritten here. Under this rule a homework reference can
 * only dangle if it pointed at a *second* occurrence of a duplicate — and nothing upstream does
 * that, since a duplicate is the model repeating a code by mistake, not something anyone
 * deliberately cross-referenced.
 *
 * Idempotent: the "next unused" scan is recomputed fresh from the document's own codes on every
 * call, never tracked across calls, so a document with no repeats — including one this function
 * already fixed — comes back unchanged.
 */
function sanitizeObjectiveCodes(doc) {
  const items = doc && doc.objectives && Array.isArray(doc.objectives.items)
    ? doc.objectives.items
    : null;
  if (!items || !items.length) return doc;

  const PLACEHOLDER = /^O(\d+)$/;
  const used = new Set();
  for (const item of items) {
    const code = item && item.slo_code;
    const m = typeof code === 'string' ? code.match(PLACEHOLDER) : null;
    if (m) used.add(Number(m[1]));
  }

  const nextUnused = () => {
    let n = 1;
    while (used.has(n)) n += 1;
    used.add(n);
    return n;
  };

  const seen = new Set();
  for (const item of items) {
    const code = item && item.slo_code;
    if (typeof code !== 'string' || !PLACEHOLDER.test(code)) continue;
    if (!seen.has(code)) {
      seen.add(code); // first occurrence: keep it
      continue;
    }
    item.slo_code = `O${nextUnused()}`;
  }

  return doc;
}

function applyVideo(doc, video) {
  if (!doc || !Array.isArray(doc.sections)) return doc;
  for (const s of doc.sections) {
    if (s && s.id === 'development') {
      if (video) s.video = { ...video };
      else delete s.video;
    } else if (s && s.video) {
      // The schema says DEVELOPMENT ONLY. A video parked on the activity section would be a
      // schema failure the author then burns a round on; drop it here instead.
      delete s.video;
    }
  }
  return doc;
}

// ── the gates ───────────────────────────────────────────────────────────────

/**
 * Schema, then the vendored canon lint — both IN PROCESS, neither writing a file.
 *
 * A schema failure SHORT-CIRCUITS, exactly as `lint()` does internally: findings about pedagogy
 * on a document with a broken shape are not trustworthy, and half of them would be crashes.
 */
/**
 * Schema, then the vendored canon lint, then — if the caller supplied one — THE RENDERER.
 *
 * The render gate is here because leaving it downstream is what made every English lesson fail
 * on staging. `PAGE COUNT: support needs 6 pages; the cap is 4` is decided by the packer, which
 * ran only after the ladder had finished; the ladder saw a lint-clean document, stopped, and
 * handed back something that could not be turned into a PDF. Three rounds were spent polishing
 * prose that was never going to fit.
 *
 * Rendering is attempted only once the SHAPE is valid — the renderer throws on a schema-invalid
 * document, and a crash is not a defect list.
 *
 * A renderer that BLOWS UP is not the document's fault (a browser that would not launch), so it
 * is swallowed: the run falls back to exactly the old behaviour rather than losing the lesson.
 *
 * `meta` is optional context (correlationId/segmentId/round) for the telemetry line below — it
 * changes nothing about the gate decision, only what a schema failure can be traced back to.
 */
/** How many schema messages `lp612.author.schema_invalid` carries (was 5, bd-oak77.19). */
const SCHEMA_INVALID_ERRORS_LOGGED = 20;

async function runGates(doc, renderCheck, meta = {}) {
  const v = validateDoc(doc);
  // The `SCHEMA:` prefix is the lint's own vocabulary for the same finding — worth matching so
  // a caller (and the revision prompt) reads one consistent list of coded defects.
  if (!v.ok) {
    // Visibility on how often the model hands back a document that cannot even be lint-checked,
    // let alone rendered — bd-jddcu was found only because a human read one render-service log
    // line by hand. This is the counter that answers "how often" without that.
    logEvent('lp612.author.schema_invalid', {
      correlationId: meta.correlationId || null,
      segmentId: meta.segmentId || null,
      round: typeof meta.round === 'number' ? meta.round : null,
      errorCount: v.errors.length,
      errors: v.errors.slice(0, SCHEMA_INVALID_ERRORS_LOGGED),
      // bd-oak77.19: the truncation, stated — `errors.length < errorCount` must never read as
      // "these are all of them".
      errorsOmitted: Math.max(0, v.errors.length - SCHEMA_INVALID_ERRORS_LOGGED),
    });
    return { schema: v.errors.map((e) => `SCHEMA: ${e}`), lint: [], render: [], warns: [] };
  }
  // `docPath` is unused by lint() — it takes it for its CLI's sake. Nothing here writes.
  //
  // `lang` is the language THE TEACHER ASKED FOR, and it has to be passed because the document
  // cannot state it: an English-medium book authored in English looks identical whether it was
  // requested in English or in Urdu. That is precisely why a missing `ur_overlay` was invisible
  // to every gate for the whole life of this lane (bd-vnyuw).
  // `overlayExpected` (bd-zle0u): the ladder does NOT author the Urdu overlay, so it is not held
  // to OVERLAY_MISSING. The overlay pass sets it back to true when it checks its own output —
  // which is the only caller that was ever able to satisfy the defect in one step. Defaulting to
  // true keeps every other caller (scripts, the edit lane, tests) exactly as it was.
  const r = lint(doc, null, {
    lang: meta.lang || null,
    overlayExpected: meta.overlayExpected !== false,
  });

  let render = [];
  // bd-xkkw9.5: true only when the render gate ran to an answer, so `fitsPageCap` never reads an
  // unchecked document's empty list as "fits".
  let renderChecked = false;
  if (typeof renderCheck === 'function') {
    try {
      render = (await renderCheck(doc)) || [];
      renderChecked = true;
    } catch (e) {
      logToFile('lp612 author: render gate threw, continuing on lint alone', { error: e.message }, 'warn');
      render = [];
    }
  }

  return {
    schema: [],
    // bd-zrdvmi.39: a reading lesson must time its reading before the questions (sheet row 528).
    // bd-zrdvmi.44.1: a poem reading lesson must paraphrase the poem in class (sheet row 728).
    lint: [...r.fails, ...readingStepDefects(doc, meta.skillType), ...poemParaphraseDefects(doc, meta.skillType, meta.subtopic)],
    render,
    renderChecked,
    warns: r.warns.slice(),
  };
}

const gateCost = (g) => g.schema.length + g.lint.length + (g.render ? g.render.length : 0);
const gateFails = (g) => [...g.schema, ...g.lint, ...(g.render || [])];

/**
 * ADVISORY defect codes — real findings, recorded and returned, but they do not gate DELIVERY
 * and therefore may not buy a revision round on their own.
 *
 * `BUDGET` is here on measured evidence (bd-wbvtb, n=24, 2026-09-03):
 *
 *   • It does not gate delivery. The worker marks the row `ready` and sends the PDF whenever
 *     the final render is inside both page caps; `lint_clean` is RECORDED on that row and is
 *     never consulted. A lesson with a BUDGET defect reaches the teacher either way.
 *   • It is not satisfiable in this lane. Across the study's 23 saved documents the whole
 *     document ran 1,352-1,725 words against a 1,200 ceiling — the MINIMUM was 152 words over
 *     — and the pipeline's own v9 golden fixture measures 1,380 and fails it too. The ceiling
 *     was calibrated before `docWords` was widened to count section-level extras and the whole
 *     support page (~250 words a plan); the count moved and the number did not follow.
 *   • It points the wrong way. BUDGET says CUT WORDS; pages are spent on CARD COUNT, which is
 *     what the render defect says. The two instructions pulled against each other in one prompt.
 *
 * The cost of treating it as blocking: 23 of 24 lessons burned all five rounds, ~2 extra
 * minutes and ~$0.35 each, ~$3,900 across the corpus, for zero measured improvement — every
 * gate trajectory in the study was flat from round 2 or 3 onward.
 *
 * THE CEILING ITSELF IS NOT CHANGED HERE. The word budgets belong to the operator; this only
 * stops an unsatisfiable advisory defect from buying revision rounds. If the budget is ever
 * re-derived against today's word count, delete `BUDGET` from this set and the ladder chases it
 * again with no other change.
 *
 * Matching is on the lint's own `CODE: message` shape (lint_lp.js builds every fail as
 * `${code}: ${msg}`), so this is exact rather than a substring search that could catch the word
 * "budget" inside someone's prose.
 */
const ADVISORY_CODES = ['BUDGET'];
const isAdvisory = (d) => ADVISORY_CODES.some((c) => String(d).startsWith(`${c}:`));

/** The defects that actually decide whether the teacher gets a lesson. */
const blockingFails = (g) => gateFails(g).filter((d) => !isAdvisory(d));
const blockingCost = (g) => blockingFails(g).length;

/**
 * THE ONE CLASS OF DEFECT THAT IS NEVER DELIVERED, HOWEVER LONG THE TEACHER HAS WAITED.
 *
 * Everything else this lane ships when the rounds run out makes a lesson WORSE — a page over
 * cap, a diagram under a legibility floor, a missing worked example. `RELIGIOUS_MARKS` makes it
 * OFFENSIVE, and it reached a teacher on production: the 2026-09-14 survey of the 70 live `v9.6`
 * rows found one lesson carrying five of them, delivered, including
 *
 *   RELIGIOUS_MARKS: /page2/board_final/diagram/steps/1/lines/0 names the Prophet ("محمد") with
 *   no honorific after it: "سیّد ولی محمد". Write "محمد ﷺ" …
 *
 * It shipped because `lint_clean` is RECORDED on the render row and never CONSULTED — there is
 * no lint gate anywhere between `authorLessonPlan` and the send. The ladder simply ran out of
 * patience (`STALE_ROUNDS`, four unchanging rounds) and handed the document back, and the worker
 * rendered, uploaded and sent what it was given.
 *
 * `lint_lp.js`'s own rule already says this must not happen, in the message it emits: *"no
 * Islamiat or سیرت lesson is served on demand, and --auto-send must be able to refuse it"*
 * (brief §4c.1), and every one of its findings ends with the standing hold — *"Automated checks
 * do NOT clear religious content: the native-speaker review remains a hard hold before any
 * teacher delivery"* (gate G5c). Nothing in this lane could refuse. Now it can.
 *
 * TWO CONSEQUENCES, and they are the operator's instruction in her own words — a lesson failing
 * this *"gets re-authored rather than delivered"*:
 *
 *   • RE-AUTHORED. Neither early exit may abandon the climb while this code is present. The
 *     stale guard is the one that actually fired on prod, and "four rounds have not shifted it"
 *     is a reason to keep trying here, not to stop. The page-count budget is guarded for the
 *     same reason even though `isPageCountOnly` already excludes it — a predicate that is only
 *     correct as long as nobody edits the other one is not a guarantee.
 *   • RATHER THAN DELIVERED. If it is still there when the budget is genuinely spent, the run
 *     FAILS. The worker's existing error path then refuses the lesson exactly as it already does
 *     for `TRUNCATION`, and an operator sees a named failure instead of a teacher seeing the
 *     document.
 *
 * SCOPED TO ONE CODE, DELIBERATELY. This is not a re-opening of the never-fail policy (bd-vjk68,
 * bd-oak77.14): PAGE COUNT, FIGURE, OVERFLOW and every other finding keep today's behaviour to
 * the letter. Matching is on the lint's own `CODE: message` shape, like `isAdvisory`, so it
 * cannot catch the word "religious" inside someone's prose.
 */
const NEVER_DELIVER_CODES = ['RELIGIOUS_MARKS'];
const isNeverDeliverable = (d) => NEVER_DELIVER_CODES.some((c) => String(d).startsWith(`${c}:`));
const hasNeverDeliverable = (g) => gateFails(g).some(isNeverDeliverable);

/**
 * Did this candidate even reach lint/render? See `runGates`: a schema failure short-circuits,
 * so `g.schema` is non-empty ONLY on that path — a schema-valid document always has `schema: []`
 * (its findings, if any, live in `lint`/`render` instead).
 */
const schemaOk = (g) => g.schema.length === 0;

/**
 * Is `a` an acceptable replacement for `b`?
 *
 * SCHEMA VALIDITY IS A HARD TIER, ABOVE THE DEFECT COUNT — bd-jddcu. `runGates` short-circuits
 * on a schema failure, so a schema-invalid gate result carries ONLY schema errors: lint and the
 * render probe never ran on it, and never got the chance to add their own defects to its count.
 * A schema-valid candidate, by contrast, has been scored on the FULL gate set. Comparing the two
 * on raw defect count is therefore comparing an undercount to a real count, and it can only ever
 * favour the broken document — which is exactly what happened: a candidate that failed schema
 * with one error read as "cheaper" than a valid candidate carrying three lint/render defects, so
 * `notWorse` preferred it, and a document the renderer cannot even open reached the renderer.
 *
 * A schema-invalid document is not "a bit worse" than a valid one — it cannot be turned into a
 * PDF at all, regardless of how few nominal defects it lists. So this is not a matter of
 * reweighting the count (there is no number of lint/render defects that should make a broken
 * document win); it is a categorical ordering. Hence a tier check ahead of the existing
 * lexicographic comparison, rather than folding schema into `gateCost`/`blockingCost` — doing the
 * latter would let a valid document with enough accumulated lint noise still lose to a
 * schema-invalid one on the numbers, which is the same bug with extra steps.
 *
 * Only once both sides are on the same side of that line does the existing rule decide: fewer
 * BLOCKING defects wins, and only on a tie there does total defect count decide (`<=`, so an
 * equal-cost candidate is still taken — long-standing behaviour, unchanged).
 */
const notWorse = (a, b) => {
  const aOk = schemaOk(a);
  const bOk = schemaOk(b);
  if (aOk !== bOk) return aOk; // valid beats invalid outright; invalid never beats valid
  return (blockingCost(a) !== blockingCost(b) ? blockingCost(a) < blockingCost(b) : gateCost(a) <= gateCost(b));
};

/**
 * THE REWARD SIDE OF THE VISUAL CONTRACT.
 *
 * `lint_lp.js` has FOUR ways to fail because a diagram is present — `FIGURE` (a label under the
 * 13.5px floor), `DIAGRAM_OVERLAP`, `DIAGRAM_DEGENERATE`, `DUPLICATE_DIAGRAM` — and, before
 * §4b was wired in, exactly zero ways to be rewarded for one. All four can only fire ON a
 * figure, and the ones they fire on are the dense subject-specific types: a `circuit`, a
 * `ray_diagram`, a `punnett`, a `labelled_figure` is what trips label size and collisions.
 * `flow`, `mindmap` and `panels` have short labels by construction. The gradient ran one way,
 * and `notWorse` — which decides on defect COUNT alone — pointed the same way: a candidate that
 * dropped its dense figure lost every defect that figure could have caused, and won.
 *
 * So the count is no longer the only thing compared. Meeting the subject's §4b.2 minimum is a
 * TIER above it, in the same shape as the schema tier above: a candidate that satisfies its
 * subject's minimum is not "a bit better" than one that dodged it — a Chemistry lesson with no
 * molecule in it is not a Chemistry lesson, however few defects it lists.
 *
 * Deliberately narrower than it could be, in two ways:
 *
 *   • It only ever protects a candidate that MEETS the minimum. When neither side meets it (the
 *     common case mid-ladder) or both do, the existing comparison decides exactly as before, so
 *     this cannot slow the climb on any document where the contract is not the live question.
 *   • It is a tier, not a weight. Folding "+1 for a subject figure" into `blockingCost` would
 *     let a document with enough other defects still lose its figures to the numbers — the same
 *     bug with extra steps, which is the reasoning `schemaOk` records above.
 *
 * Ordering: schema validity outranks it. A schema-invalid document cannot be rendered at all, so
 * a beautiful figure inside one buys nothing.
 */
const notWorseVisual = (a, b, aDoc, bDoc) => {
  const aOk = schemaOk(a);
  const bOk = schemaOk(b);
  if (aOk !== bOk) return aOk;
  if (aOk && bOk) {
    const aMeets = meetsSubjectMinimum(aDoc);
    const bMeets = meetsSubjectMinimum(bDoc);
    // Never take a candidate that gave up a minimum the document we already hold was meeting.
    if (aMeets !== bMeets) return aMeets;
    // bd-xkkw9.5 — nor one that gave up a page-cap fit the held document has. Below the figure
    // tier (a figure is never traded for a page) and above the count: 4 of the 24 over-cap
    // lessons of 19-28 Nov held a draft at 4 TEACH pages and swapped it for one at 5 on a tied
    // or lower lint count, though the held draft's lint findings would have shipped either way.
    if (fitsPageCap(b) && overPageCap(a)) return false;
  }
  return notWorse(a, b);
};

/** The renderer's hard cap breach (`PAGE TARGET:`, the soft target, is not a breach). */
const isPageCapBreach = (d) => /^PAGE COUNT:/.test(String(d));
const overPageCap = (g) => gateFails(g).some(isPageCapBreach);
/** A fit the render gate VERIFIED: it ran to an answer, and that answer was not an infra failure. */
const fitsPageCap = (g) => g.renderChecked === true && !overPageCap(g)
  && !gateFails(g).some((d) => String(d).startsWith('RENDER_INFRA:'));

/**
 * How many consecutive rounds may reduce no blocking defect before the ladder gives up.
 *
 * FOUR, and the number is measured rather than chosen. Replaying the new stop rule over the
 * n=24 study's own recorded per-round render gates:
 *
 *   threshold | revision rounds | lessons delivered | median wall
 *   ----------|-----------------|-------------------|------------
 *   none      |   118 -> 90     |     11 / 24       | 376s -> 356s
 *   >= 4      |   118 -> 85     |     11 / 24       | 376s -> 313s
 *   >= 3      |   118 -> 76     |     10 / 24  LOSES ONE
 *   >= 2      |   118 -> 59     |     10 / 24  LOSES ONE
 *
 * Cell c09 is what sets it, and it is worth knowing before anyone tunes this down. Its defect
 * list read "support needs 5 pages; the cap is 4" for FOUR consecutive rounds — one defect,
 * never fewer — while the document really was shrinking underneath (teach went 5 pages to 4 at
 * round 4), and the support part finally came inside the cap at round 5. Progress was real and
 * completely invisible to the defect list; it is invisible to page-overage and to total page
 * count too, both of which were also flat across those rounds. A threshold of 3 stops that
 * lesson one round before it succeeds and the teacher gets nothing.
 *
 * So: this guard is a bound on the pathological case, not the main saving. The main saving is
 * ADVISORY_CODES above — that is what takes 118 rounds to 90 without risking a single lesson.
 * If the round cap is ever raised above 5 this number matters much more; re-derive it against a
 * fresh sample rather than tightening it on intuition.
 */
const STALE_ROUNDS = 4;

/**
 * PAGE-COUNT OVERFLOW BUYS AT MOST ONE REVISION ROUND (bd-vjk68).
 *
 * Operator, 2026-09-04: *"we will stop cancelling or delaying lesson plans now because of the
 * length issue"*. This is the "delaying" half; the worker owns the "cancelling" half.
 *
 * THE ARITHMETIC. A round costs ~60s and that is essentially all of it —
 * `latency_breakdown_2026-09-04/BREAKDOWN.md` measures authoring as (1 + rounds) × ~60s + 15s,
 * with 99.0% of the wall clock inside LLM calls, because every revision re-emits the WHOLE
 * ~7,900-token document ("the COMPLETE corrected lp_doc JSON — not a patch"), and duration is
 * 6.3s per 1k OUTPUT tokens at R² 0.91. Against that, a page-count-only round succeeds 92% of
 * the time on the first attempt, 50% on the second and 18% on the third. Rounds 3-5 therefore
 * spend three minutes of a teacher's wait buying a coin-flip that is already losing — and,
 * since bd-vjk68, buying it for a document that will be DELIVERED either way.
 *
 * WHAT THIS COSTS, NAMED RATHER THAN HIDDEN: the study's cell c09 (see STALE_ROUNDS above) came
 * inside its cap only at round 5, after four rounds whose defect list never moved. Under this
 * rule c09 stops at round 1 and prints one page over. That is not a lost lesson any more — it
 * is a delivered lesson with `over_cap` on its row. Trading a 6-page lesson she gets in two
 * minutes against a 5-page lesson she gets in six is the trade the operator made.
 *
 * SCOPED TO LENGTH, DELIBERATELY. Every other blocking defect — schema, lint, OVERFLOW,
 * TRUNCATION, RENDER_INFRA — keeps today's behaviour exactly, bounded by `STALE_ROUNDS` and the
 * round cap. Those are broken documents; this one is only a long one.
 */
const PAGE_COUNT_ROUND_BUDGET = 1;

/**
 * Is this defect the renderer's page-cap finding?
 *
 * Matched on the renderer's own emitted prefix (`render_lp.js`: `PAGE COUNT: ${part} needs ...`),
 * the same way `isAdvisory` matches the lint's `CODE: message` shape — not on a substring search
 * that could catch the words "page count" inside someone's prose, and not on a paraphrase this
 * file would have to keep in sync by hand.
 *
 * NOTE what this deliberately does NOT match: `TRUNCATION:` (the PDF is SHORTER than the layout
 * — pages of the lesson are missing from the file, the most expensive defect the renderer can
 * ship) and `OVERFLOW on ...` (content clipped off the bottom of a page). Both are broken
 * documents, not long ones, and neither may ever be delivered under this policy.
 */
/**
 * `PAGE TARGET:` is the SOFT target — bd-a8veu.22 — and it is priced here, deliberately, as the
 * same kind of thing as the hard cap: one revision round, then deliver. It is a weaker finding
 * (the render SUCCEEDED; the document is whole and would have shipped untouched), so it can never
 * warrant more patience than the cap breach does, and the budget above is already 1.
 *
 * Being matched by `isPageCountDefect` is what gives it all four of the behaviours it needs, none
 * of which had to be written twice: it is page-count-only, so `PAGE_COUNT_ROUND_BUDGET` caps it
 * at one round; the "HOW TO FIX A PAGE-COUNT ERROR" theory rides into the revision prompt with
 * it; `isDeliverableRenderDefect` lets a candidate carrying only this one be sent to a teacher;
 * and `TRUNCATION`/`OVERFLOW` stay exactly as excluded as they were.
 */
const isPageCountDefect = (d) => /^PAGE (COUNT|TARGET):/.test(String(d));

/** True when the ONLY things standing between this document and a teacher are page counts. */
/**
 * COULD THIS CANDIDATE BE SENT TO A TEACHER, RIGHT NOW, IF THE CLOCK RAN OUT? — bd-0cdug.
 *
 * The bar is the DELIVERY bar, not the ladder's. The ladder keeps climbing while any blocking
 * defect remains; delivery has always been allowed to ship one class of defect and no other —
 * LENGTH. `PAGE COUNT` means the lesson is complete and longer than we wanted (bd-vjk68, and the
 * worker already delivers those with `over_cap` on the row). `OVERFLOW` means content is clipped
 * off the bottom of a page. `TRUNCATION` means pages of the lesson are missing from the file.
 * Those are broken documents, not long ones, and however long she has waited a teacher must
 * never be sent one.
 *
 * Schema validity is a hard tier above the count, for the same reason `notWorse` treats it that
 * way (bd-jddcu): a document that cannot be validated was never lint-checked or rendered, so the
 * empty defect list on it means "unexamined", not "clean".
 */
const isDeliverable = (g) => schemaOk(g) && (blockingCost(g) === 0 || isDeliverableDefectsOnly(g));

const isPageCountOnly = (g) => {
  const blocking = blockingFails(g);
  return blocking.length > 0 && blocking.every(isPageCountDefect);
};

/**
 * The DELIVERY bar, widened from "length only" to "length, or a render finding that leaves the
 * document whole" — bd-oak77.14, and it is the same widening the worker's final render just got.
 *
 * It has to move in step with the worker's, and that is the whole reason `isDeliverableRenderDefect`
 * lives in `lp612-render-policy.service` rather than being spelled out twice: on 2026-09-06 a
 * production lesson was lost to a `FIGURE TOO SMALL` 0.25px under a legibility floor, and if the
 * final render now ships that document while THIS predicate still refuses it, a timed-out run
 * holding the identical document fails for a defect the very next code path would have delivered.
 *
 * A LINT code is unaffected. `isDeliverableRenderDefect` recognises the renderer's own prefixes
 * only, so `EXAM: …`, `UNWORDED_Q: …` and every other canon finding keep blocking exactly as they
 * do today — the ladder is entitled to keep working on document QUALITY; it is only LAYOUT that
 * has stopped being a reason to send an apology.
 */
const isDeliverableDefectsOnly = (g) => {
  const blocking = blockingFails(g);
  return blocking.length > 0 && blocking.every(isDeliverableRenderDefect);
};

// ── the ladder ──────────────────────────────────────────────────────────────

/**
 * @param {object} args
 * @param {object} args.segment  a niete_lp612_segments row (snake_case, as in the segmentation contract)
 * @param {'en'|'ur'} [args.lang]
 * @param {string} [args.model]  OpenRouter model id; defaults to resolveAuthorModel()
 * @param {number} [args.rounds] max revision rounds; defaults to LP612_AUTHOR_ROUNDS or 3
 * @param {string} [args.correlationId]
 * @returns {Promise<{lpDoc:object, lintClean:boolean, fails:string[], warns:string[],
 *                    rounds:number, model:string, usage:object}>}
 * @throws Error with .code in {'AUTHOR_LLM_FAILED','AUTHOR_UNPARSEABLE','PAGE_TRUTH_MISSING'}
 */
/**
 * @param {function} [args.renderCheck] async (doc) -> string[] of RENDER defects. Optional, and
 *   optional on purpose: the pure-authoring callers (scripts, tests) have no browser. When it is
 *   supplied the ladder gates on it too, which is the only way a page-count defect can ever be
 *   fixed — see runGates.
 * @param {function} [args.onCandidate] called with the BEST DOCUMENT SO FAR each time the ladder
 *   accepts one — at round 0 and on every round that keeps a new candidate (bd-0cdug).
 *
 *   IT EXISTS BECAUSE A TIMEOUT USED TO DESTROY A FINISHED LESSON. `withTimeout` in the worker
 *   RACES this function; it cannot cancel it. So when the clock won, the document the ladder was
 *   holding stayed inside this closure, unreachable, and the teacher got an apology for a lesson
 *   that existed — measured on 2026-09-05, when d05's round-3 render had already logged
 *   `lp612 render ok`, 11 pages. Publishing it costs one function call per round and makes the
 *   race survivable.
 *
 *   The payload carries `deliverable` — see `isDeliverable` — so the caller never has to
 *   re-derive the delivery bar and the two cannot drift.
 */
async function authorLessonPlan({
  segment, lang, model, rounds, correlationId, renderCheck, onCandidate, targetedRevision,
  resumeFrom, deadlineAt,
} = {}) {
  if (!segment || !segment.book_stem) {
    throw fail('AUTHOR_LLM_FAILED', 'authorLessonPlan needs a segment with a book_stem');
  }
  // bd-ehz254.20: the time a model call may still use, render reserve kept back. Undefined when
  // the caller set no deadline, so every call is sent exactly as before.
  const callBudget = Number.isFinite(deadlineAt)
    ? () => deadlineAt - DEADLINE_RENDER_RESERVE_MS - Date.now()
    : undefined;

  // The subject family drives BOTH the model (the maths/physics pilot) and, on the
  // flash tier, which preamble the model is given. Derived from book_stem, which
  // niete_lp612_segments carries NOT NULL, so it never needs a second lookup.
  const startedAt = Date.now();
  const family = familyForBook(segment.book_stem);
  const chosenModel = model || resolveAuthorModel(family);
  const tier = authorTierFor(chosenModel);
  const maxRounds = resolveRounds(rounds);
  // bd-ga7xz. The option lets the A/B harness set this per run without an env dance; the env
  // var (LP612_TARGETED_REVISION, default false) is the default source. Only the AUTHORING
  // ladder below reads this — reviseLessonPlan (the teacher-edit lane) is untouched and always
  // asks for a full rewrite, deliberately (see isLp612TargetedRevisionEnabled's doc comment).
  const useTargetedRevision = typeof targetedRevision === 'boolean'
    ? targetedRevision
    : isLp612TargetedRevisionEnabled();
  // clampLanguage, not an inline `=== 'ur' ? 'ur' : 'en'`. That inline form was
  // written 23 separate times in this codebase before it was collapsed into one
  // function, and a conformance guard now fails the build on the 24th. It also
  // does the right thing here for free: an unoffered `lang` falls to the floor
  // rather than being keyed into an R2 cache path as junk.
  const language = clampLanguage(lang || segment.medium);

  // PAGE_TRUTH_MISSING propagates untouched — a lesson we cannot ground is not a lesson we
  // spend a model call on.
  const bundle = await fetchPages({
    bookStem: segment.book_stem,
    pages: segment.pages_covered && segment.pages_covered.length
      ? segment.pages_covered
      : rangeOf(segment.printed_page_start, segment.printed_page_end),
    correlationId,
  });

  const video = parseYt(segment.yt);
  const system = authorBrief(tier, family);
  const user = buildUserPrompt({ segment, bundle, lang: language, video });
  /**
   * bd-w65g9 — prompt caching, resolved ONCE for the whole ladder.
   *
   * Read here rather than at each call site so a mid-run env change cannot make round 3's
   * prompt shape disagree with round 0's: the cached prefix has to be the same bytes every
   * round, and a flag that flips underneath the ladder is exactly the silent invalidator that
   * turns a cache into a pure write-premium surcharge.
   *
   * `cachePrefix` is the round-0 user turn verbatim — the bytes `buildRevisionPrompt`
   * (stableFirst) puts at the front of every later round.
   */
  const promptCacheOn = isLp612PromptCacheEnabled();
  const cachePrefix = promptCacheOn ? user : null;

  const usage = newUsage();
  const addUsage = (u) => accumulateUsage(usage, u);

  /**
   * THE ROUNDS A PREVIOUS ATTEMPT ALREADY PAID FOR — bd-oak77.11.
   *
   * A checkpoint is only a checkpoint if resuming from it is CHEAPER than starting again. The
   * expensive step is right below: the round-0 authoring call, ~60-90s and the bulk of the tokens
   * in a job whose whole budget is 2.5-7 minutes. Handed a document, we skip it.
   *
   * `0` for every first attempt, which is the overwhelming majority of runs — their behaviour is
   * byte-for-byte what it was.
   */
  const resumedDoc = resumeFrom && resumeFrom.lpDoc && typeof resumeFrom.lpDoc === 'object'
    ? resumeFrom.lpDoc
    : null;
  const resumedRounds = resumedDoc && Number.isFinite(resumeFrom.rounds)
    ? Math.max(0, resumeFrom.rounds)
    : 0;

  let doc;
  if (resumedDoc) {
    // A COPY. The caller's object came off a database row and may be handed to something else
    // (the worker's `bestSoFar`, a log payload); the ladder mutates its document in place.
    doc = JSON.parse(JSON.stringify(resumedDoc));
    logToFile('lp612 author: resuming from a checkpointed document — round 0 not re-authored', {
      correlationId, segmentId: segment.segment_id, resumedRounds, of: maxRounds,
    });
    logEvent('lp612.author.resumed', {
      correlationId: correlationId || null,
      segmentId: segment.segment_id || null,
      lang: language,
      resumedRounds,
      of: maxRounds,
    });
  } else {
    try {
      doc = await callWithRetry({
        system, user, model: chosenModel, correlationId, stage: 'author', usageSink: addUsage, callBudget,
        // bd-w65g9: round 0's user turn IS the stable task, so the breakpoint sits at its end.
        // This is the call that WRITES the entry every revision round then reads.
        userCachePrefix: user,
      });
    } catch (e) {
      throw fail(
        e.code === 'UNPARSEABLE' ? 'AUTHOR_UNPARSEABLE' : 'AUTHOR_LLM_FAILED',
        `authoring ${segment.segment_id || segment.book_stem} failed: ${e.message}`,
        { cause: e }
      );
    }
  }
  /**
   * How often does the model write an overlay it was told not to write? Measured, not assumed —
   * a prompt sentence is a request, and the last time one was trusted this lane spent its whole
   * life delivering the wrong language (bd-vnyuw). If this fires often, the directive needs work;
   * if it never fires, the strip is cheap insurance. Either way it is answerable from data.
   */
  const noteStrippedOverlay = (n, round) => {
    if (!n) return;
    logToFile('lp612 author: model emitted an ur_overlay it was told to omit — stripped', {
      correlationId, segmentId: segment.segment_id, round, pointers: n, lang: language,
    }, 'warn');
    logEvent('lp612.author.overlay_stripped', {
      correlationId: correlationId || null,
      segmentId: segment.segment_id || null,
      round,
      pointers: n,
      lang: language,
    });
  };

  applyVideo(doc, video);
  // bd-b7txa — a Latin "(PBUH)"/"(SAW)" against the Prophet's name becomes the stamp BEFORE the
  // gate reads the document. The gate is unchanged and still refuses anything this misses, so the
  // rule stays fail-closed; see `lp612-latin-honorific.js` for the ruling and the adjacency guard.
  normalizeLatinHonorific(doc);
  sanitizeUnknownTopLevel(doc);
  repairKeys(doc);
  sanitizeOverlay(doc);
  // bd-zle0u: the ladder's document is overlay-free BY CONTRACT. See `stripOverlay`.
  noteStrippedOverlay(stripOverlay(doc), 0);
  sanitizeSequence(doc, segment);
  sanitizeObjectiveCodes(doc); // bd-oak77.32: dedupe placeholder O#-style objective codes.

  // `overlayExpected: false` — bd-zle0u. The ladder is not writing the Urdu overlay, so it is
  // not held to OVERLAY_MISSING. See `languageDirective` and `overlayPass`.
  const ladderGateMeta = {
    correlationId, segmentId: segment.segment_id, lang: language, overlayExpected: false,
    skillType: segment.skill_type, subtopic: segment.subtopic_title,
  };
  /**
   * Hand the caller the document we are holding. Its failure is swallowed on purpose: a
   * telemetry-shaped side channel must never be able to kill the authoring run it observes.
   */
  const publish = (d, g, roundsSoFar) => {
    if (typeof onCandidate !== 'function') return;
    try {
      onCandidate({
        lpDoc: d,
        gates: g,
        rounds: roundsSoFar,
        deliverable: isDeliverable(g),
        fails: gateFails(g),
        lintClean: gateFails(g).length === 0,
        model: chosenModel,
        family,
        tier,
      });
    } catch (e) {
      logToFile('lp612 author: onCandidate threw — ignored', {
        correlationId, segmentId: segment.segment_id, error: e.message,
      }, 'warn');
    }
  };

  // GATED EVEN WHEN RESUMED. A checkpointed document is a document the previous attempt had not
  // finished judging — the render check is where a page-cap defect is found, and skipping it here
  // to save 30 seconds would deliver a document nobody ever gated.
  let gates = await runGates(doc, renderCheck, { ...ladderGateMeta, round: resumedRounds });
  publish(doc, gates, resumedRounds);
  let spent = resumedRounds;
  // Consecutive rounds that have reduced no BLOCKING defect. See STALE_ROUNDS.
  let stale = 0;
  // Rounds ENTERED with nothing blocking but page counts. See PAGE_COUNT_ROUND_BUDGET.
  let pageOnlyRounds = 0;
  // bd-5w13w: the previous round's revision-prompt fingerprint, so a byte-identical re-issue
  // (buildRevisionPrompt is pure in doc/gates/notes — a rejected "worse" candidate leaves all
  // three unchanged, so the NEXT round's prompt is identical to this one's) is a named,
  // queryable event instead of something only visible by diffing two ~40k-token log payloads.
  let lastRevisionPromptSha = null;
  // bd-5w13w FIX: consecutive "worse" rejections since the last kept candidate, and the latest
  // rejected attempt's defects — fed into buildRevisionPrompt so the retry is NOT a re-issue.
  let rejected = { count: 0, fails: [] };

  /**
   * What is LEFT of the budget — bd-oak77.11.
   *
   * The round budget is a latency and cost ceiling for the LESSON, not per attempt: granting a
   * resumed run a fresh `maxRounds` would let a lesson that has already been killed once cost twice
   * the budget the operator set, on a teacher who has already waited through both. `Math.max(1, …)`
   * because a resumed document with a blocking defect and no rounds left would otherwise be
   * delivered without anyone ever trying to fix it.
   */
  const roundBudget = resumedRounds ? Math.max(1, maxRounds - resumedRounds) : maxRounds;

  const noteDeadlineStop = (at, stage) => {
    const leftMs = callBudget ? Math.max(0, callBudget()) : null;
    logToFile('lp612 author ladder stopped — no time left for another model call', {
      correlationId, segmentId: segment.segment_id, at, stage, roundsUsed: spent, leftMs,
    }, 'warn');
    logEvent('lp612.author.deadline_stop', {
      correlationId: correlationId || null,
      segmentId: segment.segment_id || null,
      lang: language,
      at,
      stage,
      roundsUsed: spent,
      leftMs,
      blocking: blockingCost(gates),
    });
  };

  for (let rnd = 0; rnd < roundBudget; rnd++) {
    // The climb ends when nothing that gates delivery is left — NOT when the defect list is
    // empty. An advisory defect (today: BUDGET) is reported and served, never chased.
    if (blockingCost(gates) === 0) break;
    // ▶ THE DECISION POINT: page-count-only defect set → ≤1 revision round, then deliver.
    //   (Length is the ONLY soft defect. Everything else — schema, lint, the visual contract,
    //   OVERFLOW, TRUNCATION — is hard and unchanged; see PAGE_COUNT_ROUND_BUDGET.)
    //
    // LENGTH IS NOT WORTH A SECOND ROUND (bd-vjk68). The document is delivered over cap by the
    // worker, so every round past the first is pure wait for a diminishing chance — and this
    // exit is what makes "we will stop DELAYING lesson plans because of the length issue" true
    // rather than aspirational. Note it is checked BEFORE the stale guard on purpose: a
    // page-count-only ladder is the exact shape that used to reach `stale >= 4`, four rounds
    // and ~four minutes later.
    // NEVER_DELIVER_CODES: neither exit below may abandon the climb while one is present. See the
    // block above — a defect that will not be delivered is a defect worth spending the whole
    // budget on, and stopping early only buys an earlier refusal.
    const neverDeliver = hasNeverDeliverable(gates);
    if (!neverDeliver && isPageCountOnly(gates) && pageOnlyRounds >= PAGE_COUNT_ROUND_BUDGET) {
      logToFile('lp612 author ladder stopped — page count only, budget spent', {
        correlationId, segmentId: segment.segment_id, roundsUsed: spent, of: maxRounds,
        pageOnlyRounds, blockingFails: blockingFails(gates).slice(0, 5),
      });
      logEvent('lp612.author.page_budget_spent', {
        correlationId: correlationId || null,
        segmentId: segment.segment_id || null,
        lang: language,
        roundsUsed: spent,
        of: maxRounds,
        fails: blockingFails(gates).slice(0, 4),
      });
      break;
    }
    if (isPageCountOnly(gates)) pageOnlyRounds += 1;
    if (!neverDeliver && stale >= STALE_ROUNDS) {
      logToFile('lp612 author ladder stopped — no blocking progress', {
        correlationId, segmentId: segment.segment_id, roundsUsed: spent, of: maxRounds,
        staleRounds: stale, blocking: blockingCost(gates),
        blockingFails: blockingFails(gates).slice(0, 5),
      });
      break;
    }
    // bd-ehz254.20: a round that cannot finish before the worker's clock is not started; the
    // document we hold is returned, exactly as when the rounds run out.
    if (callBudget && callBudget() < DEADLINE_MIN_CALL_MS) {
      noteDeadlineStop('round', null);
      break;
    }
    // bd-oak77.11: `resumedRounds` is 0 on every first attempt, so this is `rnd + 1` exactly as it
    // has always been; on a resumed run it makes `rounds_used` on the row the TOTAL cost of the
    // lesson across attempts, which is the number "how much did this lesson cost" needs.
    spent = resumedRounds + rnd + 1;
    const blockingBefore = blockingCost(gates);
    logToFile('lp612 author revision round', {
      correlationId, segmentId: segment.segment_id, round: spent, of: maxRounds,
      defects: gateCost(gates), blocking: blockingBefore,
    });

    const fixUser = buildRevisionPrompt({
      doc, gates, originalUser: user, notes: segment.notes, lang: language, targeted: useTargetedRevision,
      stableFirst: promptCacheOn, rejected,
    });

    // bd-5w13w: fires the moment THIS round's prompt hashes identically to the last one sent —
    // i.e. the previous round's candidate was rejected and doc/gates/notes did not move.
    const fixUserSha = promptSha12(system, fixUser);
    if (lastRevisionPromptSha && fixUserSha === lastRevisionPromptSha) {
      logEvent('lp612.author.prompt_reissued', {
        correlationId: correlationId || null,
        segmentId: segment.segment_id || null,
        round: spent,
        promptSha: fixUserSha,
      });
    }
    lastRevisionPromptSha = fixUserSha;

    // bd-ga7xz telemetry: which shape this round actually took, and how much output it cost.
    // 'full' when the flag is off (today's only path) or the model used the escape hatch;
    // 'replace' when a patch was merged; 'fallback' when a patch was rejected or unparseable and
    // the SAME round paid for one extra full-rewrite ask rather than losing the lesson.
    let patchMode = 'full';
    let pointersReplaced = 0;
    const completionTokensBefore = usage.completion_tokens;

    // bd-oak77.19: the reply the targeted call actually got, so a rejection can say what it was.
    let lastReply = null;
    const noteReply = (r) => { lastReply = r; };
    const notePatchRejected = (reason, pointers, errors) => {
      const replyText = lastReply ? String(lastReply.text) : '';
      const detail = {
        pointers: pointers.slice(0, 10),
        errors: (errors || []).slice(0, 10),
        replyChars: replyText.length,
        replyPreview: replyText.slice(0, 500),
        finishReason: (lastReply && lastReply.finishReason) || null,
      };
      logToFile('lp612 author: targeted patch rejected — falling back to a full rewrite this round', {
        correlationId, segmentId: segment.segment_id, round: spent, reason, ...detail,
      }, 'warn');
      logEvent('lp612.author.patch_rejected', {
        correlationId: correlationId || null,
        segmentId: segment.segment_id || null,
        round: spent,
        reason,
        ...detail,
      });
    };

    let candidate;
    try {
      if (!useTargetedRevision) {
        candidate = await callWithRetry({
          system, user: fixUser, model: chosenModel, correlationId,
          stage: `revision${spent}`, usageSink: addUsage, userCachePrefix: cachePrefix, callBudget,
        });
      } else {
        const parsed = await callWithRetry({
          system, user: fixUser, model: chosenModel, correlationId,
          stage: `revision${spent}`, usageSink: addUsage, userCachePrefix: cachePrefix, callBudget,
          replySink: noteReply,
        });
        const shape = parseTargetedReply(parsed);
        if (shape.mode === 'full') {
          candidate = shape.doc;
        } else if (shape.mode === 'replace') {
          const merged = applyReplacements(doc, shape.replace);
          if (merged.ok) {
            candidate = merged.doc;
            patchMode = 'replace';
            pointersReplaced = Object.keys(shape.replace).length;
          } else {
            notePatchRejected('unresolvable_or_invalid_pointer', Object.keys(shape.replace), merged.errors);
            // A REJECTED PATCH MUST NEVER COST A LESSON: fall back within the SAME round to the
            // existing full-rewrite prompt, once. Worst case this round costs one extra call.
            const fallbackUser = buildRevisionPrompt({
              doc, gates, originalUser: user, notes: segment.notes, lang: language,
              stableFirst: promptCacheOn, rejected,
            });
            candidate = await callWithRetry({
              system, user: fallbackUser, model: chosenModel, correlationId,
              stage: `revision${spent}.fallback`, usageSink: addUsage, userCachePrefix: cachePrefix, callBudget,
            });
            patchMode = 'fallback';
          }
        } else {
          const why = describeInvalidReply(parsed);
          notePatchRejected('unparseable_shape', why.pointers, why.errors);
          const fallbackUser = buildRevisionPrompt({
            doc, gates, originalUser: user, notes: segment.notes, lang: language,
            stableFirst: promptCacheOn, rejected,
          });
          candidate = await callWithRetry({
            system, user: fallbackUser, model: chosenModel, correlationId,
            stage: `revision${spent}.fallback`, usageSink: addUsage, userCachePrefix: cachePrefix, callBudget,
          });
          patchMode = 'fallback';
        }
      }
    } catch (e) {
      // bd-ehz254.20: no time to make (or finish) this call. Keep the document we hold.
      if (e && e.code === 'LP612_DEADLINE') {
        noteDeadlineStop(/\.fallback$/.test(e.stage || '') ? 'fallback' : 'revision', e.stage || null);
        break;
      }
      // BOTH attempts unusable, or the transport blew up. That costs THIS ROUND, never the
      // ladder: the next round starts from the document we kept, with the same defect list.
      // It counts as a stale round — it improved nothing, and a transport that failed twice in
      // one round is not evidence the next one will land.
      stale += 1;
      logToFile('lp612 author revision unusable — kept previous, continuing', {
        correlationId, segmentId: segment.segment_id, round: spent, error: e.message,
      }, 'warn');
      continue;
    }

    // bd-ga7xz: patchMode / pointersReplaced / this round's completion_tokens, queryable without
    // reaching into the per-call LLM lines and summing them by hand.
    const roundCompletionTokens = usage.completion_tokens - completionTokensBefore;
    logToFile('lp612 author revision round', {
      correlationId, segmentId: segment.segment_id, round: spent, of: maxRounds, phase: 'result',
      patchMode, pointersReplaced, completionTokens: roundCompletionTokens,
    });
    logEvent('lp612.author.revision_round', {
      correlationId: correlationId || null,
      segmentId: segment.segment_id || null,
      round: spent,
      patchMode,
      pointersReplaced,
      completionTokens: roundCompletionTokens,
    });

    applyVideo(candidate, video);
    normalizeLatinHonorific(candidate);   // bd-b7txa — the stamp, before the gate reads it.
    sanitizeUnknownTopLevel(candidate);
    repairKeys(candidate);
    sanitizeOverlay(candidate);
    noteStrippedOverlay(stripOverlay(candidate), spent);
    sanitizeSequence(candidate, segment);
    sanitizeObjectiveCodes(candidate); // bd-oak77.32: dedupe placeholder O#-style objective codes.
    const g2 = await runGates(candidate, renderCheck, { ...ladderGateMeta, round: spent });
    if (notWorseVisual(g2, gates, candidate, doc)) {
      doc = candidate;
      gates = g2;
      rejected = { count: 0, fails: [] };
      // Published the moment it is KEPT, not at the end — the end may never come (bd-0cdug).
      publish(doc, gates, spent);
    } else {
      rejected = { count: rejected.count + 1, fails: gateFails(g2).slice(0, 10) };
      // Upstream keeps the rejected candidate on disk — "was worse" with no numbers and no
      // artefact is unreviewable. A worker has nowhere to put it, so the numbers go to the log
      // and the document itself is dropped. Then CONTINUE, not break.
      const schemaTiered = !schemaOk(g2) && schemaOk(gates);
      logToFile('lp612 author revision was worse — kept previous, continuing', {
        correlationId, segmentId: segment.segment_id, round: spent,
        defectsCandidate: gateCost(g2), defectsKept: gateCost(gates),
        blockingCandidate: blockingCost(g2), blockingKept: blockingCost(gates),
        candidateFails: gateFails(g2).slice(0, 10),
        // Distinguishes "lost on the numbers" from "discarded outright for being unrenderable" —
        // the latter would otherwise look like an ordinary defect-count loss in this log line.
        reason: schemaTiered ? 'schema_invalid' : 'higher_cost',
      }, 'warn');
      if (schemaTiered) {
        // bd-jddcu's specific case: the candidate that came back could not even be lint-checked,
        // while the document we already had could. Counted separately from the generic
        // schema_invalid line above (which fires on every schema failure, kept or not) so this
        // one answers "how often did that failure actually cost a round", not just "how often did
        // it happen".
        logEvent('lp612.author.schema_candidate_rejected', {
          correlationId: correlationId || null,
          segmentId: segment.segment_id || null,
          round: spent,
          errorCount: g2.schema.length,
          lane: 'author',
        });
      }
    }

    // Progress is measured on the BLOCKING list only. A round that shaved a word off an
    // advisory defect has not moved the lesson any closer to a teacher.
    if (blockingCost(gates) < blockingBefore) stale = 0;
    else stale += 1;
  }

  const fails = gateFails(gates);

  // ▶ THE REFUSAL. The budget is spent and the document still names the Prophet without an
  //   honorific (or carries religious content it never flagged for review). See
  //   NEVER_DELIVER_CODES: this is the one defect the never-fail policy does not cover, and the
  //   worker's existing error path refuses it exactly as it already refuses `TRUNCATION`.
  //   Thrown rather than returned BECAUSE the return value is not gated anywhere downstream —
  //   `lint_clean` is written to the render row and never read, so a flag on the result would
  //   change nothing and the lesson would send.
  if (fails.some(isNeverDeliverable)) {
    const refused = fails.filter(isNeverDeliverable);
    logToFile('lp612 author refused — religious content not cleared', {
      correlationId, segmentId: segment.segment_id, model: chosenModel,
      rounds: spent, of: maxRounds, fails: refused.slice(0, 5),
    });
    logEvent('lp612.author.refused', {
      correlationId: correlationId || null,
      segmentId: segment.segment_id || null,
      lang: language,
      model: chosenModel,
      family,
      tier,
      rounds: spent,
      outcome: 'refused',
      reason: 'religious_marks',
      elapsedMs: Date.now() - startedAt,
      failCount: fails.length,
      fails: refused.slice(0, 4),
      tokens: usage.total_tokens,
      calls: usage.calls,
      costUsd: usage.cost_usd,
    });
    throw fail(
      'LP612_RELIGIOUS_MARKS',
      `lesson not delivered: religious content still uncleared after ${spent} round(s) — ${refused[0]}`,
      { fails, rounds: spent, lpDoc: doc },
    );
  }

  logToFile('lp612 author finished', {
    correlationId, segmentId: segment.segment_id, model: chosenModel,
    family, tier,
    rounds: spent, lintClean: fails.length === 0, fails: fails.slice(0, 10), usage,
  });
  logEvent('lp612.author.completed', {
    correlationId: correlationId || null,
    segmentId: segment.segment_id || null,
    lang: language,
    model: chosenModel,
    family,
    tier,
    rounds: spent,
    lintClean: fails.length === 0,
    outcome: 'authored',
    elapsedMs: Date.now() - startedAt,
    // bd-oak77.30. `pagesRequested` is what the segment asked for and `pagesServed` what the
    // lesson was built from; they differ only past the 80-page ceiling, which nothing in the
    // corpus reaches. On Axiom this is how "did a wide segment deliver, and did it deliver
    // WHOLE" becomes a query rather than a guess — the question the old silent truncation made
    // unanswerable. Emitted on every lesson so the wide ones are not a separate, absent shape.
    pagesRequested: bundle.coverage ? bundle.coverage.requested : bundle.pages.length,
    pagesServed: bundle.coverage ? bundle.coverage.served : bundle.pages.length,
    pageTruthComplete: bundle.coverage ? bundle.coverage.complete : true,
    wideSegment: bundle.pages.length > MAX_SEGMENT_PAGES,
    // The count, not the strings: the strings are already in the prose line above, and a defect
    // list on an event is a cardinality problem, not a metric.
    failCount: fails.length,
    tokens: usage.total_tokens,
    calls: usage.calls,
    // bd-w65g9: what the lesson actually cost, and how much of the prompt was served from cache.
    costUsd: usage.cost_usd,
    cachedTokens: usage.cached_tokens,
    cacheWriteTokens: usage.cache_write_tokens,
    promptCache: promptCacheOn,
    // bd-oak77.29 — how many of this lesson's calls the prepaid Anthropic balance could not pay
    // for and OpenRouter served instead. `0` on every OpenRouter-configured run.
    providerFallbackCalls: usage.provider_fallback_calls || 0,
  });

  return {
    lpDoc: doc,
    lintClean: fails.length === 0,
    fails,
    warns: gates.warns,
    rounds: spent,
    model: modelLabel(chosenModel, usage),
    // Reported so the render row records WHICH harness produced the document. A
    // bake-off row that does not know its own tier is a mislabelled cell, which is
    // what made the first bake-off run unreadable.
    family,
    tier,
    usage,
    // bd-oak77.30 — what the lesson was actually built from. `complete: true` on every ordinary
    // segment and every wide one inside the ceiling, i.e. the whole production corpus; returned
    // unconditionally so a reader never has to tell "nothing was dropped" from "this predates the
    // field", which is the shape the old silent truncation hid in.
    coverage: bundle.coverage || null,
  };
}

// ── the Urdu overlay pass (bd-zle0u) ────────────────────────────────────────
//
// THE SEPARATE PASS OVER THE FINISHED DOCUMENT. It is written down here because for the whole
// life of this lane a per-request prompt line claimed this function existed, and it did not: a
// grep for `ur_overlay` found only readers, so every English-medium book asked for in Urdu was
// delivered in English, six times out of six, with no error at any layer (bd-vnyuw).
//
// The two numbers that decide its shape. The overlay is ~7,000 output tokens. Inside the
// revision ladder that is paid on EVERY round — measured 18-21k completion tokens against 9-14k
// without it — and five rounds of that blew the 840s author timeout on all three Urdu cells,
// replacing a wrong-language lesson with no lesson at all. Once, at the end, on the document the
// ladder has already accepted, is ONE call: ~45-60s at the measured 142 tok/s.
//
// THREE DESIGN CHOICES, each one a bug that has already happened here:
//
//   1. IT IS NOT SENT THE DOCUMENT. It is sent the exact pointer -> English map, and only keys
//      from that map are kept. The first real overlay this lane ever produced wrote eight
//      pointers into blocks the model had not written, and `render_lp.js` refuses the WHOLE
//      document on any `OVERLAY_INVALID` — so the fix for "she gets an English lesson"
//      manufactured "she gets NO lesson". `sanitizeOverlay` repairs that afterwards; not
//      offering the model the opportunity is better than repairing it.
//   2. IT GATES ITS OWN OUTPUT, IN CODE, BEFORE ANYONE TRUSTS IT (rule 24(c)). Coverage against
//      `overlayDefects` at `expected: true` — the same computation the linter runs, never a
//      second one that can drift — AND that the values are actually Urdu script. Every
//      structural gate in this repo passes on an overlay written in English: the pointers
//      resolve, the coverage clears, the render succeeds, and the row records
//      `overlay_dropped = false` on the same English page she has always received. That row
//      would be worse than the bug, because it asserts the bug is fixed.
//   3. IT THROWS RATHER THAN DEGRADES. The caller (the worker) holds a rendered English PDF and
//      falls back to it. A pass that returned a thin overlay "to be helpful" would put half-Urdu
//      prose in front of a teacher; a pass that returned `{}` would be indistinguishable from
//      the bug. Failure here is loud and its cost is bounded and known.

/** Output cap for the overlay call. Measured need is ~7k; this is headroom, not an expectation. */
const OVERLAY_MAX_TOKENS = 16000;

/**
 * How much of the overlay's own text must be Urdu script before we believe it is a translation.
 *
 * Not 100%, and not by accident: a correct Urdu instruction keeps its terms of record in English
 * («صحیح (integer)»), keeps `\ce{}` and maths as Latin atoms, and keeps codes and URLs verbatim
 * (§7b, language-protocol §9.5). A threshold of 1.0 would reject the best output this pass can
 * produce. Half is the same line `OVERLAY_MIN_COVERAGE` draws for a different axis: below it the
 * page is not an Urdu lesson, it is an English one with Urdu decoration.
 */
const OVERLAY_MIN_URDU = 0.5;

/** Urdu/Arabic script, the block the renderer sets in Nastaliq. */
const URDU_RE = /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/g;

/** The share of a string's LETTERS that are Urdu script. Punctuation and digits are ignored. */
function urduShare(text) {
  const s = String(text || '');
  const urdu = (s.match(URDU_RE) || []).length;
  const latin = (s.match(/[A-Za-z]/g) || []).length;
  const total = urdu + latin;
  return total ? urdu / total : 0;
}

/**
 * The same text with its ALL-LATIN parentheticals removed — for SCORING only, never for output.
 *
 * bd-y478d: `OVERLAY_MIN_URDU` was set for a whole document, where ninety-odd strings of Urdu
 * prose drown the handful of English terms of record the language protocol asks for. bd-idneu
 * then pointed the same gate at a THREE-STRING delta — a chapter, a chapter title and a topic
 * line — which is precisely the set a science lesson glosses, because that is how a Pakistani
 * science textbook writes an examinable term: Urdu first, the English beside it in brackets.
 * Measured on the real model output for `grade_10_biology.c07`, correct teacher-ready Urdu scored
 * 0.452 and was refused with an error saying it was English.
 *
 * Lowering the threshold would have admitted a genuinely English overlay of four Urdu words and
 * left no number a reviewer could defend. Discounting the glosses instead separates the two cases
 * outright: the biology delta scores 1.000, a wholly English delta still scores 0.000.
 *
 * A parenthetical containing ANY Urdu is left in place and still counted. Urdu inside brackets is
 * the lesson, not a term of record, and discarding it would re-open the hole this gate exists to
 * close. Wrapping an English "translation" entirely in brackets strips to nothing, and nothing
 * scores 0 — so this is a discount, not a bypass.
 */
function stripLatinGlosses(text) {
  return String(text || '').replace(
    /[(（][^()（）]*[)）]/g,
    (m) => (new RegExp(URDU_RE.source).test(m) ? m : ' '),
  );
}

/**
 * The same text with EVERY parenthetical removed, Urdu ones included — for the categorical check
 * in GATE 1 (b) and nowhere else.
 *
 * bd-htw51: a wholly English delta with an Urdu gloss («Chapter 7 (وراثت)») and a correct Urdu
 * delta with a bare Latin term of record («باب 10 · Chemical Equilibrium») both score about 38%,
 * so no threshold can tell them apart. Their difference is positional: a translation puts Urdu in
 * the line and the gloss in brackets, the impostor puts English in the line and Urdu in brackets.
 * Strip both kinds of bracket and only the translation still carries Urdu.
 *
 * This discards Urdu, so it can only make a check stricter. It must never feed the floor.
 */
function stripAllGlosses(text) {
  return String(text || '').replace(/[(（][^()（）]*[)）]/g, ' ');
}

/**
 * The pass's system prompt. Deliberately SHORT — this is a translation job on strings that have
 * already passed every pedagogical gate, so none of the ~95KB author brief applies, and paying
 * for it again on every Urdu lesson would be most of the cost this bead exists to remove.
 *
 * What it must carry is only what the renderer cannot repair afterwards: the script, the digits,
 * the terms of record, and the atoms that must survive byte-for-byte. Those come straight from
 * brief §7b/§7c.7 and the language-protocol skill §9, and each line below is a defect that was
 * found on a rendered page rather than a rule invented at a desk.
 */
function overlayBrief() {
  return [
    'You translate the INSTRUCTION STRINGS of a finished lesson plan into Urdu. The lesson itself',
    'is complete and correct; you are not rewriting it, reordering it, shortening it, or improving',
    'it. You are producing the Urdu the teacher reads in place of each English string.',
    '',
    'INPUT: a JSON object mapping RFC-6901 JSON Pointers to the English string at that pointer.',
    'OUTPUT: ONE JSON object with EXACTLY THE SAME KEYS, each mapped to its Urdu replacement.',
    'No prose, no markdown fence, no commentary, no extra keys, no omitted keys.',
    '',
    'RULES, in the order they get broken:',
    '',
    '1. URDU SCRIPT, always. Never Roman Urdu, never a transliteration.',
    '2. DIGITS ARE URDU DIGITS ۰۱۲۳۴۵۶۷۸۹ in prose — never the Arabic set ٠١٢٣, never ASCII.',
    '   ASCII digits stay ONLY inside an atom that must remain machine-Latin: a code, a phone',
    '   number as dialled, a URL, or mathematics.',
    '3. TERMS OF RECORD STAY ENGLISH, IN PLACE. A technical term the textbook prints in English',
    '   keeps its English form, sitting exactly where the word belongs in the Urdu sentence, with',
    '   an Urdu gloss on first mention: «نباتاتی افزائش (Vegetative Propagation)». Do not',
    '   translate it away and do not move it to the end of the sentence.',
    '4. MATHEMATICS, CHEMISTRY AND CODE ARE COPIED BYTE FOR BYTE. Anything in $...$, any',
    '   \\ce{...}, any formula, any URL, any SLO code, any file or figure reference. Translating',
    '   the words around them is the job; touching them is not.',
    '5. A TEXTBOOK QUOTATION STAYS IN THE BOOK\'S LANGUAGE. Translate the instruction around the',
    '   quote, never the quote.',
    '6. THE STRING KEEPS ITS KIND. A question stays a question, an imperative stays an imperative,',
    '   a label stays a label of the same length class. These strings are laid out in fixed boxes',
    '   on a printed page, so a two-word English label that becomes a twelve-word Urdu sentence',
    '   breaks the page it sits on.',
    '7. ADDRESS THE TEACHER GENDER-NEUTRALLY. Urdu second-person verb forms are gendered; use',
    '   imperatives («کریں», «پوچھیں») or let the verb agree with a NOUN. A mixed-gender cohort',
    '   reads every one of these lines.',
    '8. URDU PUNCTUATION FOR URDU SENTENCES: ۔ ، ؟ — not . , ?',
    '9. A KEY ENDING IN /gloss IS NOT A TRANSLATION. Its value is English board text that stays',
    '   printed as it is; write ONE short Urdu line that explains it to the teacher.',
  ].join('\n');
}

/**
 * The user message: the pointer -> English map, plus the little context that decides register.
 *
 * The document is NOT included. It would cost ~8k input tokens to say nothing this map does not
 * already say, and — the reason that matters — a model that can see the document's shape can
 * address a pointer that is not in the map. That is precisely how the first overlay this lane
 * produced took the whole lesson down.
 */
function buildOverlayPrompt({ lpDoc, segment, targets }) {
  const prov = (lpDoc && lpDoc.provenance) || {};
  const seg = segment || {};
  const map = {};
  for (const ptr of targets) map[ptr] = glossSource(lpDoc, ptr) ?? pointerGet(lpDoc, ptr);
  return [
    `SUBJECT: ${seg.subject || prov.subject || 'unknown'}`,
    `GRADE: ${seg.grade || prov.grade || 'unknown'}`,
    `TOPIC: ${seg.subtopic_title || seg.menu_title || prov.topic || ''}`,
    '',
    `Translate all ${targets.length} strings below into Urdu. Return ONE JSON object with these`,
    'exact keys and no others.',
    '',
    JSON.stringify(map, null, 1),
  ].join('\n');
}

/**
 * Translate an accepted lesson plan's instruction strings into Urdu. ONE model call.
 *
 * @param {object}  args.lpDoc    the ACCEPTED document — already lint-clean and renderable
 * @param {object}  args.segment  for subject/grade/topic context and telemetry only
 * @param {string} [args.model]
 * @param {string} [args.correlationId]
 * @param {string[]} [args.targets]      a SUBSET of the offered pointers to translate. Defaults to
 *          all of them, which is the authoring case. bd-idneu passes a delta here: the three
 *          pointers bd-x3dn6 newly offered, on a document whose other 89 were translated months
 *          ago. Asking for all 92 again is most of the cost that bead exists to avoid, and it
 *          would re-roll strings a teacher has already read.
 * @param {object} [args.baseOverlay]    the overlay ALREADY on the document, which the new keys
 *          merge onto before GATE 2 measures coverage. Without it a three-pointer top-up reads as
 *          3/92 coverage and is refused as too thin — the gate would be measuring this CALL when
 *          the thing it exists to protect is the DELIVERED DOCUMENT.
 * @returns {Promise<{overlay:object, usage:object, model:string, coverage:number,
 *                    targets:number, elapsedMs:number}>}
 *          `overlay` is what THIS call produced — the caller merges. Returning the merge would
 *          hide which strings are new, and the top-up's whole audit trail is that list.
 * @throws  Error with .code in {'OVERLAY_NO_TARGETS','OVERLAY_LLM_FAILED','OVERLAY_UNPARSEABLE',
 *          'OVERLAY_NOT_URDU','OVERLAY_TOO_THIN'} — the CALLER decides what that costs, and the
 *          answer is always "this lesson is delivered in English", never "this lesson is lost".
 *
 *          `OVERLAY_RELIGIOUS_MARKS` is the one the caller may NOT soften that way. It
 *          carries `.fails`, the RELIGIOUS_MARKS findings on the MERGED document, and it means the
 *          native-speaker hold of brief §4c gate G5c has not been cleared: the page is not
 *          delivered, nothing is written, and the stored document keeps serving as it was.
 */
async function overlayLessonPlan({
  lpDoc, segment, model, correlationId, targets: targetsIn, baseOverlay,
} = {}) {
  const startedAt = Date.now();
  const seg = segment || {};
  const base = (baseOverlay && typeof baseOverlay === 'object') ? baseOverlay : {};
  const targets = Array.isArray(targetsIn) ? targetsIn : overlayDefects.targets(lpDoc);
  if (!targets.length) {
    throw fail('OVERLAY_NO_TARGETS',
      'this document carries no overlayable instruction string — nothing to translate');
  }

  const chosenModel = model || resolveAuthorModel(familyForBook(seg.book_stem || ''));
  const usage = newUsage();
  const addUsage = (u) => accumulateUsage(usage, u);

  let raw;
  try {
    raw = await callWithRetry({
      system: overlayBrief(),
      user: buildOverlayPrompt({ lpDoc, segment: seg, targets }),
      model: chosenModel,
      correlationId,
      stage: 'overlay',
      usageSink: addUsage,
      maxTokens: OVERLAY_MAX_TOKENS,
    });
  } catch (e) {
    throw fail(
      e.code === 'UNPARSEABLE' ? 'OVERLAY_UNPARSEABLE' : 'OVERLAY_LLM_FAILED',
      `overlay for ${seg.segment_id || 'this lesson'} failed: ${e.message}`,
      { cause: e },
    );
  }

  // ONLY the keys we asked for, only non-empty strings. An invented pointer is not repaired
  // downstream — it is never accepted here.
  const wanted = new Set(targets);
  const overlay = {};
  let invented = 0;
  for (const [ptr, value] of Object.entries(raw || {})) {
    if (!wanted.has(ptr)) { invented += 1; continue; }
    if (typeof value !== 'string' || !value.trim()) continue;
    overlay[ptr] = value;
  }

  // Then the renderer's own applicability rules, so nothing that survives here can ever produce
  // an OVERLAY_INVALID and cost the whole lesson.
  const probe = JSON.parse(JSON.stringify(lpDoc));
  probe.ur_overlay = overlay;
  sanitizeOverlay(probe);
  const kept = probe.ur_overlay || {};

  // GATE 1 — is it Urdu at all? TWO questions, because one number cannot answer both, and the
  // two bugs this gate has produced were each the other question going unasked.
  //
  // (a) THE FLOOR, measured on the MERGE — like GATE 2 below and for the same reason (bd-htw51).
  //     `base` is empty in the authoring case, so merged === kept there and this is the decision
  //     that has always been made. On a top-up `base` is the ninety strings already on the
  //     document, and the thing a floor exists to protect is the page the teacher receives, which
  //     is the merge. bd-idneu's two provenance strings are chapter numbers, book names and the
  //     terms of record the brief itself orders kept in Latin; judged alone they measured
  //     30.9%-47.9% and eight production rows were refused for translating correctly.
  //
  //     All-Latin parentheticals are discounted (bd-y478d): the English terms of record the
  //     language protocol REQUIRES must not count as evidence that the translation is English. An
  //     Urdu parenthetical is left in place and still counted — that is prose, not a term of
  //     record, and discarding it here would lower a score this check reads as a floor.
  const merged = { ...kept, ...base };
  const share = urduShare(stripLatinGlosses(Object.values(merged).join(' ')));
  if (share < OVERLAY_MIN_URDU) {
    throw fail('OVERLAY_NOT_URDU',
      `the overlay is not Urdu — ${(share * 100).toFixed(1)}% of its letters are Urdu script `
      + `once English terms of record in brackets are discounted, and at least `
      + `${OVERLAY_MIN_URDU * 100}% is required. An English "translation" renders as the same `
      + `English page with the row claiming it worked.`,
      { urduShare: share });
  }

  // (b) ...and THIS CALL must not have answered in English. Measuring only the merge would make
  //     the floor unfalsifiable on a top-up — three English strings among ninety Urdu ones clear
  //     50% comfortably — and an English delta is the same defect as an English overlay, just
  //     smaller.
  //
  //     The test is CATEGORICAL, not calibrated: no Urdu script at all in the BODY of the delta.
  //     A share cannot separate these two real cases, because both land near 38%:
  //
  //       «باب 10 · Chemical Equilibrium»          Urdu sentence, bare Latin term   ACCEPT
  //       «Chapter 7 (وراثت)»                       English sentence, Urdu gloss     REJECT
  //
  //     What separates them is WHERE the Urdu is. A translation carries Urdu in the line itself
  //     and glosses in brackets; an English answer dressed up carries English in the line and the
  //     Urdu in brackets. So every parenthetical is stripped for this check — Latin AND Urdu —
  //     and what is left must contain Urdu script. Stripping Urdu makes this check STRICTER, never
  //     laxer, which is why it is safe here and wrong in the floor above.
  //
  //     The direction it fails in is safe: the row is recorded and skipped, and the stored
  //     document is left exactly as it was.
  const patchShare = urduShare(stripAllGlosses(Object.values(kept).join(' ')));
  if (!patchShare) {
    throw fail('OVERLAY_NOT_URDU',
      `this call returned no Urdu script at all — ${Object.keys(kept).length} string(s) came back `
      + 'with not one Urdu letter outside brackets between them. That is an English answer, and '
      + 'applying it would leave those lines English on a page that claims to be Urdu.',
      { urduShare: share, patchUrduShare: patchShare });
  }

  // GATE 2 — coverage, from the linter's own function at expected:true. One computation, so the
  // gate the pass answers to and the gate that measures the delivered document cannot disagree.
  //
  // MEASURED ON THE MERGE, NOT ON THIS CALL. `base` is empty in the authoring case, so this is
  // unchanged there. On a top-up (bd-idneu) it is the 89 strings already on the document, and
  // without them the gate would read 3/92 and refuse a document that is about to render fully
  // Urdu. What this gate protects is the page the teacher receives, which is the merge.
  //
  // The merge is sanitized again because a BASE pointer can have gone stale — the document it was
  // written against is months old — and the renderer refuses the whole lesson on one bad pointer.
  // Base wins a collision, matching the caller's own merge rule: a translation already in front of
  // teachers is not re-rolled by a pass that was asked for something else.
  probe.ur_overlay = { ...kept, ...base };
  sanitizeOverlay(probe);
  const defects = overlayDefects(probe, 'ur', { expected: true });
  const coverage = targets.length ? Object.keys(kept).length / targets.length : 0;
  if (defects.length) {
    throw fail('OVERLAY_TOO_THIN',
      `the overlay covers ${Object.keys(kept).length} of ${targets.length} strings `
      + `(${(coverage * 100).toFixed(1)}%); the floor is ${OVERLAY_MIN_COVERAGE * 100}%. `
      + defects.map((d) => d.msg).join(' '),   // bd-oak77.40: an objectives gap can ride with it
      { coverage });
  }

  // GATE 3 — THE NATIVE-SPEAKER HOLD.
  //
  // Brief §4c, gate G5c: "Automated checks do NOT clear religious content: the native-speaker
  // review remains a hard hold before any teacher delivery." The authoring climb enforces it —
  // see NEVER_DELIVER_CODES and THE REFUSAL — and this path did not. `overlayDefects()` above
  // emits exactly ONE code, `OVERLAY_MISSING`, so there was no religious code on this lane to
  // trip, and the repair chain that drives it (`lp612-overlay-backfill` -> `lp612-overlay-repair`
  // -> `lp612-overlay-topup`) mentions religious content nowhere. An LLM could therefore name the
  // Prophet without the honorific in `/provenance/topic` — the lesson's own TITLE, and on an
  // Islamiyat, Urdu or Pak Studies lesson exactly where a prophet or a companion gets named — and
  // the caller would write it over the R2 object every future cache hit for that lesson reads.
  //
  // MEASURED ON THE MERGED DOCUMENT, for the reason GATE 2 states above in its own words: what
  // this gate protects is the page the teacher receives, which is the merge. `probe` already IS
  // that merge, sanitized — judging this call's slice alone would clear a clean two-string top-up
  // onto a base that still names the Prophet, and the defect would stay on the page.
  //
  // IT THROWS, and does not return a flag, for the reason THE REFUSAL records: `lint_clean` is
  // written to the render row and never read, so nothing downstream gates on a flag and the
  // lesson would send anyway. A throw leaves the stored document exactly as it was — the status
  // quo, which is the overlay-lane rule already (`lp612-overlay-topup.service` rule 4).
  //
  // `lint()` DIRECTLY, NOT `runGates()`. Two reasons, and the first is the one that decides it:
  //   • `runGates` SHORT-CIRCUITS ON SCHEMA. A schema-invalid document returns `{lint: []}` and
  //     the religious rule never runs at all. That is fail-OPEN, and this is the one gate that
  //     may never fail open. (It is also the right call for `runGates`' own caller, where the
  //     ladder is about to revise the shape anyway — it is simply not the semantics for a hold.)
  //   • `runGates` is the AUTHORING ladder's verdict: it takes a render check, and emits
  //     `lp612.author.schema_invalid` telemetry under a lane that has no renderer and is not the
  //     author. GATE 2 above already sets the precedent of calling the vendored linter's own
  //     function here rather than routing through the ladder.
  // A throw out of `lint()` itself is the safe direction too: the row is refused and nothing is
  // written.
  const religiousFails = lint(probe, null, { lang: 'ur', overlayExpected: true })
    .fails.filter(isNeverDeliverable);
  if (religiousFails.length) {
    logToFile('lp612 overlay refused — religious content not cleared', {
      correlationId, segmentId: seg.segment_id, model: chosenModel,
      targets: targets.length, applied: Object.keys(kept).length,
      fails: religiousFails.slice(0, 5),
    });
    logEvent('lp612.overlay.refused', {
      correlationId: correlationId || null,
      segmentId: seg.segment_id || null,
      model: chosenModel,
      reason: 'religious_marks',
      outcome: 'refused',
      targets: targets.length,
      applied: Object.keys(kept).length,
      failCount: religiousFails.length,
      fails: religiousFails.slice(0, 4),
      elapsedMs: Date.now() - startedAt,
    });
    throw fail(
      'OVERLAY_RELIGIOUS_MARKS',
      'this Urdu page is not delivered: religious content on it has not been cleared — '
      + religiousFails[0],
      { fails: religiousFails },
    );
  }

  const elapsedMs = Date.now() - startedAt;
  logToFile('lp612 overlay pass complete', {
    correlationId, segmentId: seg.segment_id, model: chosenModel,
    targets: targets.length, applied: Object.keys(kept).length,
    coverage: Number(coverage.toFixed(3)), urduShare: Number(share.toFixed(3)),
    invented, elapsedMs, usage,
  });

  return {
    overlay: kept,
    usage,
    model: modelLabel(chosenModel, usage),
    coverage,
    urduShare: share,
    targets: targets.length,
    invented,
    elapsedMs,
  };
}

// ── the edit lane ───────────────────────────────────────────────────────────

/**
 * Her sentence, framed so the model treats it as an instruction to obey rather than prose to
 * fold in — and bounded, because the preamble it lands inside says "change nothing else" about
 * DEFECTS, not about how far her authority extends.
 */
function teacherInstructionNote(instruction) {
  return [
    'A TEACHER HAS ASKED FOR ONE CHANGE TO THIS LESSON. Apply it exactly and change nothing else.',
    '',
    `HER REQUEST: "${String(instruction).trim()}"`,
    '',
    'Rules for applying it:',
    '  - Apply ONLY this change. Every other section, item and sentence stays as it is.',
    '  - Keep every fact traceable to the same page-truth. Do not introduce content the printed',
    '    pages do not support.',
    '  - Keep the document valid: never remove a required property to satisfy her, and keep each',
    '    part inside its page cap.',
    '  - If her request cannot be satisfied without breaking one of those rules, apply the closest',
    '    version that does not, and leave the rest untouched.',
  ].join('\n');
}

/**
 * The repair round's note.
 *
 * It must NOT repeat her instruction. Re-asking for "shorter homework" against an already-
 * shortened document is how a lesson gets cut twice — and repair rounds are the common path, not
 * the corner case: 7 of the 12 measured cells needed one.
 */
const REPAIR_NOTE =
  "A teacher's edit has ALREADY been applied to the document below and must be PRESERVED. "
  + 'Fix ONLY the listed defects that edit introduced. Do not undo the edit, and do not apply it '
  + 'a second time.';

/**
 * Apply ONE teacher instruction to a lesson she already has.
 *
 * WHAT MAKES THIS CHEAP: there is no authoring call. The document we already paid for is the
 * starting point, and her sentence enters through the same `notes` channel `buildRevisionPrompt`
 * already renders above every gate finding. Measured across 12 cells: ~$0.27 an attempt against
 * ~$0.97 to author, and ~122s against ~376s.
 *
 * WHAT MAKES IT SAFE — and this is the part that must never be softened:
 *
 *   **A REJECTED EDIT RETURNS HER ORIGINAL.** To let a second round repair what the first one
 *   broke, the loop keeps climbing from the candidate — so on a final rejected round the working
 *   document is the broken one. Returning that with `accepted: false` beside it (which the
 *   prototype did) hands a caller the exact document the gates just refused, one careless
 *   `if (out.lpDoc)` away from sending it. So the original is captured up front and returned
 *   unchanged on every failure path: rejection, transport, unparseable, schema.
 *
 * ACCEPTANCE IS ABSOLUTE, NOT RELATIVE. `notWorse()` on the authoring ladder compares two
 * candidates chasing the same target. Here the incumbent is a document she ALREADY HAS and which
 * already renders, so the bar is "introduces no NEW blocking defect" — an edit is not entitled to
 * cost her a working lesson just by being an improvement on its own last attempt.
 *
 * `rounds` is a REPAIR budget, not an edit budget: round 1 applies her instruction, and any
 * further round exists only to fix what that broke.
 *
 * @param {object} args
 * @param {object} args.doc          the persisted lp_doc she was sent
 * @param {string} args.instruction  her words, verbatim
 * @param {object} args.segment      the segment row, for page-truth and the original task
 * @param {'en'|'ur'} [args.lang]
 * @param {string} [args.model]
 * @param {number} [args.rounds=2]   total rounds: 1 edit + (rounds-1) repair
 * @param {function} [args.renderCheck] async (doc) -> string[] of RENDER defects
 * @returns {Promise<{lpDoc:object, accepted:boolean, gatesBefore:object, gatesAfter:object,
 *                    rejectedFails:string[], rounds:number, usage:object, model:string}>}
 */
async function reviseLessonPlan({
  doc, instruction, segment, lang, model, rounds = 2, correlationId, renderCheck,
} = {}) {
  if (!doc || typeof doc !== 'object') {
    throw fail('REVISE_INPUT', 'reviseLessonPlan needs the document to edit');
  }
  if (!instruction || !String(instruction).trim()) {
    throw fail('REVISE_INPUT', 'reviseLessonPlan needs a teacher instruction');
  }
  if (!segment || !segment.book_stem) {
    throw fail('REVISE_INPUT', 'reviseLessonPlan needs a segment with a book_stem');
  }

  // HERS. Captured before anything can mutate it, deep-copied because the sanitisers below
  // mutate in place and would otherwise reach into the document we promised to hand back.
  const original = JSON.parse(JSON.stringify(doc));

  const chosenModel = model || resolveAuthorModel();
  const language = clampLanguage(lang || segment.medium);

  const bundle = await fetchPages({
    bookStem: segment.book_stem,
    pages: segment.pages_covered && segment.pages_covered.length
      ? segment.pages_covered
      : rangeOf(segment.printed_page_start, segment.printed_page_end),
    correlationId,
  });

  const video = parseYt(segment.yt);
  const system = authorBrief();
  const originalUser = buildUserPrompt({ segment, bundle, lang: language, video });

  const usage = newUsage();
  const addUsage = (u) => accumulateUsage(usage, u);

  // The bar. Her document's own defect count — an edit may not raise it.
  const gatesBefore = await runGates(original, renderCheck, { correlationId, segmentId: segment.segment_id, round: 0, lang: language, skillType: segment.skill_type, subtopic: segment.subtopic_title });
  const bar = blockingCost(gatesBefore);
  // bd-jddcu applies here too: her document already renders (schemaOk is true in the only case
  // this lane is called for), so a defect-count comparison ALONE could accept an edit that comes
  // back schema-invalid — undercounted for the same reason `notWorse` was, because a schema
  // failure short-circuits lint/render (see `runGates`). An edit is never allowed to trade a
  // working lesson for one the renderer would refuse, no matter how low its nominal count reads.
  const beforeSchemaOk = schemaOk(gatesBefore);

  let current = original;
  let gates = gatesBefore;
  let accepted = false;
  let spent = 0;
  // bd-ehz254.45: her edit counts as applied only once a reply was READ. A round whose reply did not parse
  // applied nothing, so the next round must carry her request again, not "your edit is already applied".
  let applied = false;

  for (let rnd = 0; rnd < Math.max(1, rounds); rnd++) {
    spent = rnd + 1;
    const notes = applied ? REPAIR_NOTE : teacherInstructionNote(instruction);
    const fixUser = buildRevisionPrompt({ doc: current, gates, originalUser, notes, lang: language });

    let candidate;
    try {
      candidate = await callWithRetry({
        system, user: fixUser, model: chosenModel, correlationId,
        stage: `edit${spent}`, usageSink: addUsage,
      });
    } catch (e) {
      // Both attempts unusable, or the transport died. That costs the round, and — if it was the
      // last one — the edit. Never her lesson.
      logToFile('lp612 edit: round unusable, keeping the previous document', {
        correlationId, segmentId: segment.segment_id, round: spent, error: e.message,
      }, 'warn');
      continue;
    }
    applied = true;

    // bd-ehz254.45: a partial or mis-typed reply is repaired from her lesson before the gates read it.
    const repaired = repairEditCandidate(candidate, original);
    if (repaired.length) logEvent('lp612.author.edit_repaired', { correlationId: correlationId || null, segmentId: segment.segment_id || null, round: spent, repaired });

    applyVideo(candidate, video);
    normalizeLatinHonorific(candidate);   // bd-b7txa — the stamp, before the gate reads it.
    sanitizeUnknownTopLevel(candidate);
    repairKeys(candidate);
    sanitizeOverlay(candidate);
    sanitizeSequence(candidate, segment);
    sanitizeObjectiveCodes(candidate); // bd-oak77.32: dedupe placeholder O#-style objective codes.

    const g2 = await runGates(candidate, renderCheck, { correlationId, segmentId: segment.segment_id, round: spent, lang: language, skillType: segment.skill_type, subtopic: segment.subtopic_title });
    const schemaTiered = beforeSchemaOk && !schemaOk(g2);

    if (!schemaTiered && blockingCost(g2) <= bar) {
      current = candidate;
      gates = g2;
      accepted = true;
      break;                       // clean enough to ship; further rounds buy nothing
    }

    // Not acceptable YET. Climb from it anyway so the next round can repair what it broke —
    // but `accepted` stays false, and the return below is what guarantees that a run which ends
    // here hands back the original rather than this.
    logToFile('lp612 edit: candidate introduced blocking defects', {
      correlationId, segmentId: segment.segment_id, round: spent,
      bar, candidate: blockingCost(g2), fails: blockingFails(g2).slice(0, 5),
      reason: schemaTiered ? 'schema_invalid' : 'higher_cost',
    }, 'warn');
    if (schemaTiered) {
      logEvent('lp612.author.schema_candidate_rejected', {
        correlationId: correlationId || null,
        segmentId: segment.segment_id || null,
        round: spent,
        errorCount: g2.schema.length,
        lane: 'edit',
      });
    }
    current = candidate;
    gates = g2;
    accepted = false;
  }

  // THE CONTRACT. Accepted → the edit. Anything else → hers, untouched.
  const lpDoc = accepted ? current : original;
  const rejectedFails = accepted ? [] : blockingFails(gates);

  logToFile('lp612 edit finished', {
    correlationId, segmentId: segment.segment_id, model: chosenModel,
    accepted, rounds: spent, bar, rejectedFails: rejectedFails.slice(0, 5), usage,
  });

  return {
    lpDoc,
    accepted,
    gatesBefore,
    gatesAfter: gates,
    rejectedFails,
    rounds: spent,
    usage,
    model: chosenModel,
    // bd-oak77.30 — what the lesson was actually built from. `complete: true` on every ordinary
    // segment and every wide one inside the ceiling, i.e. the whole production corpus; returned
    // unconditionally so a reader never has to tell "nothing was dropped" from "this predates
    // the field", which is the shape the old silent truncation hid in.
    coverage: bundle.coverage || null,
  };
}

/** printed_page_start..printed_page_end, inclusive — the fallback when pages_covered is empty. */
function rangeOf(start, end) {
  if (!Number.isInteger(start)) return [];
  const last = Number.isInteger(end) ? end : start;
  const out = [];
  for (let n = start; n <= last; n++) out.push(n);
  return out;
}

module.exports = {
  compactPageTruth,
  PAGE_TRUTH_MAX_CHARS,
  sanitizeOverlay,
  sanitizeSequence,
  sanitizeUnknownTopLevel,
  sanitizeObjectiveCodes,
  buildUserPrompt,
  // Exported for the suite: the budget card's POSITION is the whole point of bd-vjk68, and a
  // test that cannot see the assembled revision prompt cannot assert it is above the defects.
  // Same reason the visual block's position is asserted (bd-q2jr1).
  buildRevisionPrompt,
  budgetCard,
  // bd-ga7xz: the targeted-revision merge primitives, exported for their own unit coverage.
  deriveAllowedPointers,
  applyReplacements,
  parseTargetedReply,
  describeInvalidReply,
  __notWorseVisualForTests: (a, b, ad, bd) => notWorseVisual(a, b, ad, bd),
  pythonDictToJson,
  __extractJsonForTests: extractJson,
  authorLessonPlan,
  DEADLINE_RENDER_RESERVE_MS,
  DEADLINE_MIN_CALL_MS,
  overlayLessonPlan,
  reviseLessonPlan,
  resolveAuthorModel,
  // exported for the suite and for anyone porting a fix back upstream
  extractJson,
  repairBackslashes,
  parseYt,
};
