'use strict';
/**
 * Queue #498 (phase 2 of #423) — the ten-behaviour debrief judge.
 *
 * The PROMPT is Rifat Yasmeen's, verbatim (prompt.txt, pinned by prompt.sha256): this file never edits it. It adds only the
 * glue the evals used: a PREVIOUS_STEP line and the transcript. Everything the model returns is then checked in code:
 *
 *   SHAPE     every behaviour present with a verdict its definition allows (n/a only for the last step; not_shown only for
 *             the four one-way behaviours). A reply that fails this throws, and the caller keeps the eight-behaviour judge.
 *   QUOTES    her rule 5 ("no quote, no pass; your quotes will be checked against the transcript in code"): a pass whose
 *             quote is empty or cannot be found in the transcript becomes a miss, marked `downgraded`. moves_not_teacher
 *             passes with no quote by design, so it is never downgraded. The harm gate is never relaxed by a quote check.
 *   MARKS     computed from the verdicts by observe-coach-rubric-v10, never from model text.
 *
 * The result is a stored feedback object: rubric_version 10 + judge10 (the whole checked judgement), the stored `rubric`
 * booleans the weekly counts read, and the lines the report shows (praise line, the concern on the harm path, the coach's
 * own quotes as the "what you did" lines). A debrief judged here is never re-scored.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const R = require('../observe-coach-rubric-v10');

const PROMPT = fs.readFileSync(path.join(__dirname, 'prompt.txt'), 'utf8');
const PROMPT_SHA256 = crypto.createHash('sha256').update(PROMPT).digest('hex');
const MAX_TOKENS = 8000;

/** The prompt as sent: Rifat's text, then the previous step and the transcript (the evals' glue, unchanged). */
function buildPrompt(transcript, previousStep) {
  const prev = typeof previousStep === 'string' && previousStep.trim() ? previousStep.trim() : 'none';
  return `${PROMPT}\nPREVIOUS_STEP: ${prev}\nTRANSCRIPT (speaker labels as given by the recording system):\n${transcript}\n`;
}

/* ── quote checking ─────────────────────────────────────────────────────────────────────────────────────────── */

const HARAKAT = /[\u064B-\u065F\u0670\u0640\u200C\u200D\u200E\u200F]/g;
function norm(s) {
  return String(s == null ? '' : s)
    .normalize('NFKC')
    .replace(HARAKAT, '')
    .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/[ھة]/g, 'ہ').replace(/[أإآ]/g, 'ا')
    .toLowerCase()
    .replace(/[\p{P}\p{S}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Is this quote in the transcript? Each fragment (a quote may be elided with …) as a substring, else 85% of its words present. */
function quoteInTranscript(quote, transcript) {
  const t = norm(transcript);
  const fragments = String(quote == null ? '' : quote).split(/…|\.{3}/).map(norm).filter((f) => f.length > 0);
  if (!fragments.length || !t) return false;
  const tokens = new Set(t.split(' '));
  return fragments.every((f) => {
    if (t.includes(f)) return true;
    const w = f.split(' ');
    if (w.length < 3) return false;
    return w.filter((x) => tokens.has(x)).length / w.length >= 0.85;
  });
}

/** Every quote string a behaviour carries (quote, praises[], moments[].quote). */
function quotesOf(b) {
  const out = [];
  if (typeof b.quote === 'string' && b.quote.trim()) out.push(b.quote);
  if (Array.isArray(b.praises)) for (const p of b.praises) if (typeof p === 'string' && p.trim()) out.push(p);
  if (Array.isArray(b.moments)) for (const m of b.moments) if (m && typeof m.quote === 'string' && m.quote.trim()) out.push(m.quote);
  return out;
}

/* ── the check ──────────────────────────────────────────────────────────────────────────────────────────────── */

/**
 * @param {object} out the model's JSON
 * @param {{transcript: string}} ctx
 * @returns {object} judge10: the model's judgement, verdicts checked and (where a quote fails) downgraded
 * @throws on a reply that is not the shape the prompt asks for
 */
function check(out, { transcript }) {
  if (!out || typeof out !== 'object' || Array.isArray(out)) throw new Error('judge v10: reply is not an object');
  const raw = out.behaviours;
  if (!raw || typeof raw !== 'object') throw new Error('judge v10: behaviours missing');
  const behaviours = {};
  for (const key of R.KEYS) {
    const b = raw[key];
    if (!b || typeof b !== 'object') throw new Error(`judge v10: ${key} missing`);
    const verdict = typeof b.verdict === 'string' ? b.verdict.trim().toLowerCase() : '';
    if (!R.allowedVerdicts(key).includes(verdict)) throw new Error(`judge v10: ${key} verdict "${b.verdict}" is not allowed`);
    const entry = { ...b, verdict };
    if (verdict === 'pass' && key !== 'moves_not_teacher') {
      const quotes = quotesOf(b);
      if (!quotes.length) { entry.verdict = 'miss'; entry.downgraded = 'no_quote'; entry.downgraded_from = 'pass'; }
      else if (!quotes.some((q) => quoteInTranscript(q, transcript))) { entry.verdict = 'miss'; entry.downgraded = 'quote_not_found'; entry.downgraded_from = 'pass'; }
    }
    behaviours[key] = entry;
  }
  const dt = out.disparaged_teacher;
  const gate = { value: !!(dt && (dt.value === true || dt === true)), quote: (dt && typeof dt.quote === 'string') ? dt.quote : null };
  const crm = out.crm_block && typeof out.crm_block === 'object' ? out.crm_block : null;
  return {
    speakers: out.speakers && typeof out.speakers === 'object' ? out.speakers : null,
    behaviours,
    disparaged_teacher: gate,
    lp_check: out.lp_check && typeof out.lp_check === 'object' ? out.lp_check : null,
    crm_block: crm ? { discussed: typeof crm.discussed === 'boolean' ? crm.discussed : null, respect_kept: typeof crm.respect_kept === 'boolean' ? crm.respect_kept : null, quote: typeof crm.quote === 'string' ? crm.quote : null } : null,
    wins: Array.isArray(out.wins) ? out.wins.filter((w) => typeof w === 'string') : [],
    praise_line: typeof out.praise_line === 'string' && out.praise_line.trim() ? out.praise_line.trim() : null,
    concern: out.concern == null ? null : out.concern,
    one_question: typeof out.one_question === 'string' ? out.one_question : null,
  };
}

/* ── the stored feedback ────────────────────────────────────────────────────────────────────────────────────── */

const SCORE_LIKE = /\d\s*%|\b\d+\s*\/\s*\d+\b|\bscore\b|\bgrade\b/i;
const clip = (s, n) => { const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const cleanPraise = (s, transcript) => (s && !(SCORE_LIKE.test(s) && !SCORE_LIKE.test(transcript || '')) ? s : null);

function concernOf(c, judge10) {
  if (c && typeof c === 'object') {
    return { what_happened: clip(c.what_happened, 600), why_it_matters: clip(c.why_it_matters, 600), instead: clip(c.instead, 600) };
  }
  if (typeof c === 'string' && c.trim()) return { what_happened: clip(c, 900), why_it_matters: '', instead: '' };
  // The judge tripped the gate but wrote no concern: say what it quoted, never nothing.
  const q = (judge10.disparaged_teacher && judge10.disparaged_teacher.quote) || (judge10.behaviours.moves_not_teacher || {}).reason || '';
  return { what_happened: clip(q, 600), why_it_matters: '', instead: '' };
}

/**
 * @param {object} judge10 check()'s result
 * @param {{transcript: string, model?: string, previousStep?: string|null}} ctx
 * @returns {object} the feedback to store beside the eight-behaviour fields the rest of the code reads
 */
function toFeedback(judge10, { transcript, model = null, previousStep = null } = {}) {
  const fb = { rubric_version: R.VERSION, judge10: { ...judge10, prompt_sha256: PROMPT_SHA256, model, previous_step: previousStep || null } };
  const harmful = R.isHarmful(fb);
  const did = {};
  const missed = {};
  for (const key of R.KEYS) {
    const b = judge10.behaviours[key];
    if (b.verdict === 'pass') {
      const q = key === 'specific_praise' && Array.isArray(b.praises) && b.praises[0] ? b.praises[0] : (quotesOf(b)[0] || '');
      if (q) did[key] = `“${clip(q, 220)}”`;
    }
  }
  const out = {
    ...fb,
    rubric: R.rubricBooleans(judge10),
    praise_line: harmful ? null : cleanPraise(judge10.praise_line, transcript),
    wins: [],
    concern: harmful ? concernOf(judge10.concern, judge10) : null,
    try: null,
    reflection_question: null,
    value: null,
    did,
    missed,
  };
  out.focus = harmful ? null : R.nextFocusKey(out);
  out.focus_why = null;
  return out;
}

/**
 * Judge one debrief transcript on the ten behaviours.
 * @param {{transcript: string, previousStep?: string|null, sessionId?: string, completeJson?: Function}} args
 * @returns {Promise<object>} the feedback to store
 * @throws when the model call fails or its reply is not the asked-for shape (the caller keeps the eight-behaviour judge)
 */
async function judge({ transcript, previousStep = null, sessionId = null, completeJson = null }) {
  const GPT5MiniService = completeJson ? null : require('../../gpt5-mini.service');
  const call = completeJson || ((p, o) => GPT5MiniService.completeJson(p, o));
  // keepScript: her rule 5 copies quotes in the original script exactly; the Urdu-script pass must not rewrite them.
  const { result, finishReason, usage } = await call(buildPrompt(transcript, previousStep), {
    maxTokens: MAX_TOKENS, label: 'observeDebriefJudgeV10', job: 'coaching.observeDebrief', keepScript: true,
  });
  if (finishReason === 'length') throw new Error(`judge v10: reply truncated at ${MAX_TOKENS} tokens`);
  const judge10 = check(result, { transcript });
  let model = (usage && usage.model) || null;
  if (!model) { try { model = require('../../../config/model-registry').modelFor('coaching.observeDebrief'); } catch (_) { model = null; } }
  void sessionId;
  return toFeedback(judge10, { transcript, model, previousStep });
}

module.exports = { PROMPT, PROMPT_SHA256, MAX_TOKENS, buildPrompt, norm, quoteInTranscript, check, toFeedback, judge };
