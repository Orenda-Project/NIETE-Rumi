/**
 * E2E cassette — record/replay for the vendor calls that make a coaching E2E run cost 20+ minutes.
 *
 * WHY. On staging the classroom-coaching pipeline spends ~10 min inside Soniox (transcription),
 * the LLM (FICO analysis, reflective question, narrative, commitment card) and ElevenLabs (voice
 * debrief), and the E2E suite re-buys all of it on every run of the SAME 16-minute fixture. None of
 * that time tests our code. This module sits at the three seams and, on staging only, replays the
 * vendor's previous answer for an identical request:
 *
 *   AudioService._transcribeOnce   → key: sha256(audio bytes) + diarization + language + roles
 *   llm-client chat.completions    → key: the full request params (model + messages + …)
 *   tts.synthesize (voice gateway) → key: provider + voice + text + language (with ElevenLabs
 *                                    as the provider, the older {fn, text, languageCode} key)
 *
 * The key is the REQUEST, so a changed prompt, fixture or voice is a miss and goes live (then gets
 * recorded) — cassettes make the run fast, never blind. Errors are never recorded. Streaming LLM
 * calls bypass the cassette.
 *
 * Modes (env E2E_CASSETTE): off (default) · record (live, then store) · replay (stored if present,
 * else live-then-store). Whatever the env says, mode is FORCED off when SUPABASE_URL is not a test database
 * (config/known-test-databases.js: this computer, sandbox, staging) — no recording is ever made of real people's data.
 *
 * Storage: a JSON file per key under E2E_CASSETTE_DIR (default <bot>/temp/e2e-cassettes). When R2 is
 * configured the same object is also mirrored to R2 under e2e-cassettes/<key>.json, so a Railway
 * redeploy (ephemeral disk) does not lose the library; a local miss is checked against R2 first.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { testDatabase } = require('../config/known-test-databases');

const R2_PREFIX = 'e2e-cassettes/';

function _log(msg, data, level) {
  try { require('../utils/logger').logToFile(msg, data, level); } catch (_) { /* logger optional in tests */ }
}

function mode() {
  const m = String(process.env.E2E_CASSETTE || 'off').toLowerCase();
  if (m !== 'record' && m !== 'replay' && m !== 'replay-strict') return 'off';
  const address = process.env.SUPABASE_URL;   // none at all: a unit test, or a script with no database to protect
  if (address && !testDatabase(address)) return 'off';
  return m === 'replay-strict' ? 'replay' : m;
}

/** `replay-strict`: a hit replays exactly like `replay`; a MISS throws instead of going live.
 *  The local mock E2E lane runs under it so a scenario can never quietly bill a vendor or
 *  depend on a live answer. The miss is appended to E2E_CASSETTE_MISS_LOG (one JSON line) when
 *  that is set, so the runner can name what is missing from the library. */
function strict() {
  return mode() === 'replay' && String(process.env.E2E_CASSETTE || '').toLowerCase() === 'replay-strict';
}
/** Profiling (bd-5zzbvq): one JSON line per mediated vendor call when E2E_CASSETTE_TRACE_LOG is set —
 *  {ts, kind, outcome: hit|miss|live|fault, ms, liveMs, key}. `ms` is what THIS run paid (a replay is
 *  milliseconds); `liveMs` is what the vendor took when the answer was recorded — the cost the lane
 *  saves and production still pays. Best effort, never throws, free when unset. */
function _trace(kind, key, outcome, t0, liveMs) {
  const log = process.env.E2E_CASSETTE_TRACE_LOG;
  if (!log) return;
  try { fs.appendFileSync(log, JSON.stringify({ ts: t0, ms: Date.now() - t0, kind, outcome, liveMs: liveMs == null ? null : liveMs, key }) + '\n'); } catch (_) { /* best effort */ }
}
function _miss(kind, key) {
  const line = { ts: new Date().toISOString(), kind, key };
  const log = process.env.E2E_CASSETTE_MISS_LOG;
  if (log) { try { fs.mkdirSync(path.dirname(log), { recursive: true }); fs.appendFileSync(log, JSON.stringify(line) + '\n'); } catch (_) { /* best effort */ } }
  _log('📼 e2e-cassette: replay-strict MISS — refusing to go live', line);
  const err = new Error(`E2E_CASSETTE_MISS ${kind} ${key}: no recorded answer and E2E_CASSETTE=replay-strict forbids a live call. Record once with E2E_CASSETTE=record.`);
  err.code = 'E2E_CASSETTE_MISS'; err.kind = kind; err.key = key;
  return err;
}

/** Deterministic JSON: object keys sorted at every depth, so {a,b} and {b,a} hash the same. */
function stable(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Buffer.isBuffer(v)) return JSON.stringify({ __buffer_sha256: sha256(v) });
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
}
function sha256(x) { return crypto.createHash('sha256').update(x).digest('hex'); }
function keyFor(kind, keyParts) { return `${kind}-${sha256(stable(keyParts))}`; }

/** Blank per-run tokens inside string leaves so the key follows the request's SUBSTANCE.
 *  The 2026-09-02 record run stored the same reflective-question call twice: the prompt carried a
 *  session UUID and timestamps. UUIDs, ISO timestamps, bare dates and clock times are replaced with
 *  fixed placeholders; everything else (model, roles, transcript, instructions) is untouched. */
const VOLATILE = [
  [/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>'],
  [/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?/g, '<iso>'],
  [/\b\d{4}-\d{2}-\d{2}\b/g, '<date>'],
  [/\b\d{1,2}\/\d{1,2}\/\d{4}\b/g, '<date>'],   // M/D/YYYY — toLocaleDateString('en-US', numeric); the coaching prior-feedback date
  // The mock lane's synthetic driver is PER MACHINE (92300 + 7 digits, .claude/qa/engine/bin/mock_driver.py,
  // 2026-09-18). If a prompt carries it, a cassette recorded on one machine must still replay on another —
  // fold the synthetic range to one token. Real subscribers are never in this range and are left alone.
  [/\b92300\d{7}\b/g, '<driver>'],
  [/\b\d{1,2}:\d{2}(?::\d{2})?\s?(?:AM|PM|am|pm)?\b/g, '<time>'],
  // Relative-time labels the bot builds FROM THE CLOCK and writes into prompts: lp-context.agoLabel
  // ("13h ago" / "45m ago" / "3d ago"), context.service._getTimeAgo ("2 hours ago" / "yesterday" /
  // "just now"), call-context.agoLabel ("in 3 days" / "today" / "tomorrow"). Unlike the absolute
  // formats above, these carry no fixed date VOLATILE could pin — they drift between the record run
  // and the replay seconds/hours later (13h→14h, just now→5m ago, today→yesterday), so a fixture
  // recorded moments earlier misses. They are context metadata, not the substance of the answer being
  // replayed, so fold them to one token. (Longest unit alternatives first so "minutes" beats "min".)
  [/\b\d+\s*(?:minutes|minute|mins|min|hours|hour|hrs|hr|days|day|weeks|week|months|month|years|year|m|h|d|w)\s+ago\b/gi, '<reltime>'],
  [/\bin\s+\d+\s*(?:minutes|minute|hours|hour|days|day|weeks|week|months|month|years|year|m|h|d|w)\b/gi, '<reltime>'],
  [/\b(?:just now|yesterday|tomorrow|today)\b/gi, '<reltime>'],
  // ── account-scoped DB state (bd-oo8ka) ────────────────────────────────────────────────────────
  // Two values are read live from the driver's own rows and pasted into the free-chat prompt, so
  // the key followed whatever that shared account happened to hold. The suite mutates both itself:
  // lesson-plan runs BEFORE menu against the SAME driver and delivers a lesson plan, which rewrites
  // the context every later feature is prompted with. Measured 2026-09-22: 18 of 61 recorded llm
  // cassettes had the lesson baked in, and all 8 misses in the full-suite run traced to one call —
  // "Error getting format-aware AI response", the path this context is injected into. Re-recording
  // cannot fix that; the next lesson-plan run moves the value again.
  //
  // Folded here and NOWHERE ELSE: the question the teacher asked, the model, the instructions and
  // the reference material all still decide the key. Only who she is and what she was last sent are
  // blanked, because those are facts about the account rather than about the request.
  //
  // lp-context.service.js:261 — `Recently delivered to this teacher: Grade 1 English — Ch 1 “…” (…). `
  [/(Recently delivered to this teacher: ).*?\.\s/gs, '$1<lesson>. '],
  // openai.service.js:324,396 — `The teacher's name is Mahnoor. Use their name naturally…`
  [/(The teacher's name is )[^.\n]{1,80}\./g, '$1<teacher>.'],
];
function normaliseForKey(v) {
  if (typeof v === 'string') return VOLATILE.reduce((acc, [re, rep]) => acc.replace(re, rep), v);
  if (Array.isArray(v)) return v.map(normaliseForKey);
  if (v && typeof v === 'object' && !Buffer.isBuffer(v)) {
    const out = {}; for (const k of Object.keys(v)) out[k] = normaliseForKey(v[k]); return out;
  }
  return v;
}

function dir() {
  return process.env.E2E_CASSETTE_DIR || path.join(__dirname, '..', '..', 'temp', 'e2e-cassettes');
}
function filePath(key) { return path.join(dir(), key + '.json'); }

// ── local store ──────────────────────────────────────────────────────────────
function readLocal(key) {
  try { return JSON.parse(fs.readFileSync(filePath(key), 'utf8')); } catch (_) { return null; }
}
function writeLocal(key, record) {
  fs.mkdirSync(dir(), { recursive: true });
  const tmp = filePath(key) + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(record));
  fs.renameSync(tmp, filePath(key));
}

// ── R2 mirror (optional) ─────────────────────────────────────────────────────
function r2Configured() {
  return !!(process.env.R2_ENDPOINT && process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY && process.env.R2_BUCKET_NAME);
}
let _s3 = null;
function s3() {
  if (_s3) return _s3;
  const { S3Client } = require('@aws-sdk/client-s3');
  _s3 = new S3Client({ region: 'auto', endpoint: process.env.R2_ENDPOINT,
    credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY } });
  return _s3;
}
async function readR2(key) {
  if (!r2Configured()) return null;
  try {
    const { GetObjectCommand } = require('@aws-sdk/client-s3');
    const res = await s3().send(new GetObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: R2_PREFIX + key + '.json' }));
    const body = await res.Body.transformToString();
    return JSON.parse(body);
  } catch (_) { return null; }
}
async function writeR2(key, record) {
  if (!r2Configured()) return;
  try {
    const { PutObjectCommand } = require('@aws-sdk/client-s3');
    await s3().send(new PutObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: R2_PREFIX + key + '.json',
      Body: JSON.stringify(record), ContentType: 'application/json' }));
  } catch (e) { _log('⚠️ e2e-cassette: R2 mirror write failed (local copy kept)', { key, error: e.message }); }
}

/** What of the request is kept in the record so a MISS can be diagnosed (why did the key change?).
 *  Long strings are truncated; nothing secret lives in these params (keys are headers, not body). */
function requestForRecord(keyParts) {
  const trim = v => typeof v === 'string' && v.length > 4000 ? v.slice(0, 4000) + `…(+${v.length - 4000})` : v;
  const walk = v => Array.isArray(v) ? v.map(walk) : (v && typeof v === 'object' && !Buffer.isBuffer(v)) ? Object.fromEntries(Object.keys(v).map(k => [k, walk(v[k])])) : trim(v);
  try { return walk(keyParts); } catch (_) { return null; }
}

// ── scripted faults (the mock lane only) ─────────────────────────────────────
/**
 * E2E_CASSETTE_FAULTS names a JSON file of rules: [{ kind, match, times, content | throw }].
 * A request whose normalised text contains `match` (a substring, or /re/ for a regex) is answered
 * by the rule instead of the cassette or the vendor — `content` as an OpenAI-shaped completion,
 * `throw` as an error — `times` times; a spent rule is removed from the file. This is how a
 * scenario forces "the model gave no usable reply" or "the author never passed the checks" on
 * demand. Ignored whenever the cassette is off (so never on prod, where mode() forces off), and a
 * scripted answer is never recorded.
 */
let _faultsSeen = null;   // the file path + mtime last validated, so a rule is rejected once, loudly, not on every call
function _faultRules() {
  const f = process.env.E2E_CASSETTE_FAULTS;
  if (!f) return null;
  let raw, mtime;
  try { mtime = fs.statSync(f).mtimeMs; raw = fs.readFileSync(f, 'utf8'); }
  catch (e) { if (e && e.code === 'ENOENT') return null; _log('⚠️ e2e-cassette: faults file unreadable — no scripted answers', { file: f, error: e.message }, 'warn'); return null; }
  let rules;
  try { rules = JSON.parse(raw); } catch (e) { _log('⚠️ e2e-cassette: faults file is not JSON — no scripted answers', { file: f, error: e.message }, 'warn'); return null; }
  if (!Array.isArray(rules)) { _log('⚠️ e2e-cassette: faults file must hold an array of rules — ignored', { file: f }, 'warn'); return null; }
  const key = f + '@' + mtime;
  const valid = [];
  for (const r of rules) {
    const why = !r || typeof r !== 'object' ? 'not an object'
      : !r.kind ? 'no kind (asr | llm | tts)'
      : !r.match ? 'no match'
      : !(Number(r.times) > 0) ? 'times must be a positive number'
      : (r.value === undefined && r.throw === undefined && r.kind !== 'llm') ? 'only an llm rule can default to a chat completion; give value or throw'
      : null;
    if (!why) { try { _faultRegex(r.match); } catch (e) { valid.push(null); if (_faultsSeen !== key) _log('⚠️ e2e-cassette: fault rule has an invalid /regex/ — rule ignored', { match: r.match, error: e.message }, 'warn'); continue; } }
    if (why) { if (_faultsSeen !== key) _log('⚠️ e2e-cassette: fault rule ignored', { rule: r, why }, 'warn'); valid.push(null); continue; }
    valid.push(r);
  }
  if (_faultsSeen !== key) { _log('📼 e2e-cassette: scripted fault rules loaded', { file: f, rules: valid.filter(Boolean).length, ignored: valid.filter((x) => !x).length }, 'warn'); _faultsSeen = key; }
  return { file: f, rules, valid };
}
function _faultRegex(m) {
  const re = /^\/(.+)\/([a-z]*)$/.exec(String(m));
  return re ? new RegExp(re[1], re[2]) : null;
}
function _faultMatches(rule, kind, keyParts) {
  if (!rule || rule.kind !== kind) return false;
  const hay = stable(requestForRecord(keyParts) || {});
  const re = _faultRegex(rule.match);
  return re ? re.test(hay) : hay.includes(JSON.stringify(String(rule.match)).slice(1, -1));
}
function _takeFault(kind, keyParts) {
  const found = _faultRules();
  if (!found) return null;
  const i = found.valid.findIndex((r) => _faultMatches(r, kind, keyParts));
  if (i < 0) return null;
  const rule = found.rules[i];
  rule.times = Number(rule.times) - 1;
  try { fs.writeFileSync(found.file, JSON.stringify(found.rules.filter((r) => !(r && Number(r.times) <= 0 && r === rule)))); }
  catch (e) { _log('⚠️ e2e-cassette: could not write the spent fault back — it may fire again', { file: found.file, error: e.message }, 'warn'); }
  _log('📼 e2e-cassette: scripted FAULT answered instead of the vendor', { kind, match: rule.match, left: rule.times }, 'warn');
  if (rule.throw !== undefined) { const err = new Error(String(rule.throw)); err.code = 'E2E_CASSETTE_FAULT'; throw err; }
  if (rule.value !== undefined) return { value: rule.value };
  return { value: { id: 'e2e-fault', object: 'chat.completion', created: Math.floor(Date.now() / 1000), model: 'e2e-fault',
    choices: [{ index: 0, message: { role: 'assistant', content: String(rule.content == null ? '' : rule.content) }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 } } };
}

// ── the one primitive ────────────────────────────────────────────────────────
/**
 * Run `fn` through the cassette.
 * @param {string} kind        'asr' | 'llm' | 'tts' — namespaces the key
 * @param {object} keyParts    everything that determines the vendor's answer
 * @param {Function} fn        async () => value  — the live call
 * @param {object} [opts]      serialize(value)→JSON-safe · deserialize(stored)→value (Buffers etc.)
 */
async function wrap(kind, keyParts, fn, opts = {}) {
  const m = mode();
  if (m === 'off') return fn();
  const tStart = Date.now();
  const scripted = _takeFault(kind, keyParts);
  if (scripted) { _trace(kind, 'fault', 'fault', tStart, null); return (opts.deserialize || (x => x))(scripted.value); }
  const key = keyFor(kind, keyParts);
  const deser = opts.deserialize || (x => x);
  const ser = opts.serialize || (x => x);

  if (m === 'replay') {
    let rec = readLocal(key);
    if (!rec) { rec = await readR2(key); if (rec) { try { writeLocal(key, rec); } catch (_) {} } }
    if (rec && rec.value !== undefined) {
      _log('📼 e2e-cassette: replay hit', { kind, key: key.slice(0, 20), recordedAt: rec.recordedAt });
      _trace(kind, key, 'hit', tStart, rec.liveMs);
      return deser(rec.value);
    }
    if (strict()) {
      // Diagnostic (opt-in): dump the EXACT normalised request that missed, so it can be diffed
      // against the recorded cassette to see which token drifted. Off unless E2E_CASSETTE_MISS_DUMP.
      const dd = process.env.E2E_CASSETTE_MISS_DUMP;
      if (dd) { try { fs.mkdirSync(dd, { recursive: true }); fs.writeFileSync(path.join(dd, key + '.json'), JSON.stringify(requestForRecord(keyParts))); } catch (_) {} }
      _trace(kind, key, 'miss', tStart, null);
      throw _miss(kind, key);
    }
    _log('📼 e2e-cassette: replay MISS — going live and recording', { kind, key: key.slice(0, 20) });
  }

  const t0 = Date.now();
  let value;
  try { value = await fn(); }                      // a throw propagates; nothing is stored
  catch (e) { _trace(kind, key, 'error', t0, null); throw e; }
  const liveMs = Date.now() - t0;
  const record = { kind, key, recordedAt: new Date().toISOString(), liveMs, request: requestForRecord(keyParts), value: ser(value) };
  try { writeLocal(key, record); } catch (e) { _log('⚠️ e2e-cassette: local write failed', { key, error: e.message }); }
  await writeR2(key, record);
  _trace(kind, key, 'live', t0, liveMs);
  return value;
}

/** Wrap an OpenAI-SDK-shaped client so every non-streaming chat completion goes through the cassette. */
function wrapChatCompletions(client) {
  const original = client.chat.completions.create.bind(client.chat.completions);
  client.chat.completions.create = (params, options) => {
    if (!params || params.stream) return original(params, options);
    // bd-t3u9t. `job` and `fallbackModel` are telemetry, not part of what was asked: llm-client strips
    // both before a request reaches any vendor. This wrapper sits OUTSIDE llm-client, though, so it
    // saw them -- and because the key hashes every field, labelling a call site changed the key of
    // every request it made. 61 of the 63 sealed LLM cassettes were recorded before the labels, so
    // each of those calls started missing in replay-strict the moment its site was labelled.
    // Only the KEY drops them. The vendor path still receives the full params, because the inner
    // wrapper needs the job to attribute spend.
    // `skipJobOverride` likewise (bd-gr4fy.6): llm-client marks a call it has already routed.
    const { job, fallbackModel, skipJobOverride, ...asked } = params; // eslint-disable-line no-unused-vars
    return wrap('llm', normaliseForKey(asked), () => original(params, options));
  };
  return client;
}

/** wrap() for a function that returns a Buffer (or null): audio survives JSON as base64, and a
 *  null/undefined result is passed through without being recorded (a provider that returned
 *  nothing is not an answer worth replaying). */
async function wrapBuffer(kind, keyParts, fn) {
  const m = mode();
  if (m === 'off') return fn();
  // a scripted answer (E2E_CASSETTE_FAULTS) applies here exactly as in wrap(): the rule file names 'tts' as a kind
  const tStart = Date.now();
  const fault = _takeFault(kind, keyParts);
  if (fault) { _trace(kind, 'fault', 'fault', tStart, null); return fault.value; }
  const key = keyFor(kind, keyParts);
  if (m === 'replay') {
    let rec = readLocal(key);
    if (!rec) { rec = await readR2(key); if (rec) { try { writeLocal(key, rec); } catch (_) {} } }
    if (rec && typeof rec.b64 === 'string') {
      _log('📼 e2e-cassette: replay hit', { kind, key: key.slice(0, 20), recordedAt: rec.recordedAt });
      _trace(kind, key, 'hit', tStart, rec.liveMs);
      return Buffer.from(rec.b64, 'base64');
    }
    if (strict()) {
      // Diagnostic (opt-in): dump the EXACT normalised request that missed, so it can be diffed
      // against the recorded cassette to see which token drifted. Off unless E2E_CASSETTE_MISS_DUMP.
      const dd = process.env.E2E_CASSETTE_MISS_DUMP;
      if (dd) { try { fs.mkdirSync(dd, { recursive: true }); fs.writeFileSync(path.join(dd, key + '.json'), JSON.stringify(requestForRecord(keyParts))); } catch (_) {} }
      _trace(kind, key, 'miss', tStart, null);
      throw _miss(kind, key);
    }
    _log('📼 e2e-cassette: replay MISS — going live and recording', { kind, key: key.slice(0, 20) });
  }
  const t0 = Date.now();
  let buf;
  try { buf = await fn(); }
  catch (e) { _trace(kind, key, 'error', t0, null); throw e; }
  const liveMs = Date.now() - t0;
  _trace(kind, key, 'live', t0, liveMs);
  if (buf == null || !Buffer.isBuffer(buf) || buf.length === 0) return buf;
  const record = { kind, key, recordedAt: new Date().toISOString(), liveMs, request: requestForRecord(keyParts), b64: buf.toString('base64') };
  try { writeLocal(key, record); } catch (e) { _log('⚠️ e2e-cassette: local write failed', { key, error: e.message }); }
  await writeR2(key, record);
  return buf;
}

/** Key parts for an audio file: its bytes, not its path (temp paths change every run). */
function audioKey(audioPath, extra) {
  let fileSha = null;
  try { fileSha = sha256(fs.readFileSync(audioPath)); } catch (_) { fileSha = 'unreadable:' + path.basename(audioPath); }
  return { fileSha, ...extra };
}

module.exports = { mode, strict, keyFor, wrap, wrapBuffer, wrapChatCompletions, audioKey, normaliseForKey, requestForRecord, stable, sha256, dir };
