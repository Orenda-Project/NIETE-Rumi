'use strict';
/**
 * bd-zrdvmi.77.3.4 — the plan a teacher was served, as plain text for the chat's lesson block (lp-context.service).
 *
 * Why: the block's only lesson sources were the fidelity move list and the voice-note transcript. On staging (29 Nov)
 * 1,124 of 4,655 current lesson versions had neither, so the block carried a heading and nothing else; asked "what is
 * the opening question about?" for G5 Maths ch3 day 1, the bot answered "recalling multiplication facts" (the plan:
 * Bunty's 10,000 balloons at Rs. 4, p.43). The plan itself was there all along: niete_lp_asset_sources holds the slide
 * script of the EXACT served version, and for a v9/v10 day its authored HTML on R2 (source_url).
 *
 * Same reading rule as Make my own (lp-k5-own-source): exact version only, never "latest"; a v9/v10 day is read from its
 * own HTML in full (lp-k5-own-html.toK5Script), because the stored v9 script is only the quiz digest; a v8 day's stored
 * script is already the full plan. Corpus-authored content only (the RT-4 trust boundary in lp-context.service).
 *
 * Soft-fail: any error → null, and the block falls back to the move list as before. Dependencies injectable for tests.
 */
const { toK5Script } = require('./lp-k5-own-html');

const STEP_CHARS = 170;
const PART_LINES = 5;                  // per part, so a long Opening never pushes You Do and the wrap-up out
const isV9 = (src) => src.verified === 'v9_html' || !!(src.slideScript && src.slideScript.meta && src.slideScript.meta.source === 'v9_html');
const clean = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const cut = (s, n = STEP_CHARS) => { const t = clean(s); return t.length > n ? `${t.slice(0, n - 1).trim()}…` : t; };
const mins = (part) => (part && part.minutes ? ` (${part.minutes} min)` : '');

function stepLine(s, i) {
  if (!s) return null;
  if (typeof s === 'string') return clean(s) ? `${i + 1}. ${cut(s)}` : null;
  const action = clean(s.action);
  const say = /^\S{1,12}$/.test(clean(s.say)) ? '' : clean(s.say); // a lone role label ("Teacher") is not a line
  const t = [action, say ? `Say: “${say}”` : ''].filter(Boolean).join(' — ');
  return t ? `${s.n || i + 1}. ${cut(t)}` : null;
}

const steps = (part) => ((part && part.steps) || []).map(stepLine).filter(Boolean);
const qa = (q, a) => (a ? `${cut(q)} (answer: ${cut(a, 60)})` : cut(q));

/** One part of the plan → its lines, heading first; [] when the part holds nothing. */
function partLines(label, part, extra = []) {
  const all = [...steps(part), ...extra.filter(Boolean)];
  const body = all.length > PART_LINES ? [...all.slice(0, PART_LINES), `(+${all.length - PART_LINES} more)`] : all;
  return body.length ? [`${label}${mins(part)}:`, ...body] : [];
}

/**
 * A slide script (v8 stored, v9 read in full, or the v9 quiz digest) → plain lines, in teaching order.
 * Pure. Unknown or empty fields are skipped, so every script shape renders what it has.
 */
function renderScript(script) {
  if (!script || typeof script !== 'object') return [];
  const s = script;
  const meta = s.meta || {};
  const hook = s.hook || {};
  const iDo = s.iDo || {};
  const weDo = s.weDo || {};
  const youDo = s.youDo || {};
  const wrap = s.wrap || {};
  const lines = [];
  if (meta.topic) lines.push(`Topic: ${cut(meta.topic)}`);
  const goal = s.sloFull || s.goal;
  if (goal) lines.push(`Learning goal: ${cut(goal, 300)}`);
  const words = (hook.keyWords || []).map((k) => (typeof k === 'string' ? k : k.term)).filter(Boolean);
  if (words.length) lines.push(`Key words: ${cut(words.join(', '), 200)}`);

  // The longest question first: it is the opening's scene (the book page, the story), the short ones are warm-up sums.
  const asks = (hook.conversation || []).map((c) => c && clean(c.teacherAsks)).filter((q) => q && /[a-z\u0600-\u06ff]{2}/i.test(q));
  asks.sort((a, b) => b.length - a.length);
  lines.push(...partLines('Opening', hook, [
    ...asks.slice(0, 1).map((q) => `Ask: ${cut(q, 500)}`),
    hook.warmUp && `Warm-up: ${qa(hook.warmUp.teacherAsks, hook.warmUp.expectedAnswer)}`,
    ...asks.slice(1).map((q) => `Ask: ${cut(q)}`),
  ]));
  lines.push(...partLines('I Do', iDo, [
    iDo.keyFact && !steps(iDo).length && `Key idea: ${cut(iDo.keyFact, 400)}`,
    iDo.worked && iDo.worked.problem && !steps(iDo).some((l) => l.includes(cut(iDo.worked.problem, 60).replace(/…$/, ''))) && `Worked example: ${qa(iDo.worked.problem, iDo.worked.answer)}`,
    iDo.cfu && `Check: ${cut(iDo.cfu)}`,
    iDo.misconception && (iDo.misconception.slip || iDo.misconception.fix)
      && `Common mistake: ${cut([iDo.misconception.slip, iDo.misconception.fix].filter(Boolean).join(' → '))}`,
  ]));
  lines.push(...partLines('We Do', weDo, [weDo.cfu && `Check: ${cut(weDo.cfu)}`]));
  lines.push(...partLines('You Do', youDo, [
    ...(youDo.problems || []).map((p, i) => p && p.prompt && `Practice ${p.n || i + 1}: ${qa(p.prompt, p.answer)}`),
    youDo.behind && youDo.behind.prompt && `If stuck: ${cut(youDo.behind.prompt, 120)}`,
  ]));
  lines.push(...partLines('Wrap-up', { minutes: wrap.minutes }, [
    ...(wrap.exitOptions || []).map((o) => o && o.prompt && `Exit question: ${qa(o.prompt, o.answer)}`),
    ...(wrap.keyFacts || []).map((k) => k && `Remember: ${cut(k)}`),
    wrap.reteach && `Reteach: ${cut(wrap.reteach)}`,
    ...(wrap.homework || []).map((h) => h && `Homework: ${cut(typeof h === 'string' ? h : h.prompt || h.action || '')}`),
  ]));
  return lines;
}

/** Whole lines until the next would pass maxChars; a first line longer than that is cut. */
function clipLines(lines, maxChars) {
  const out = [];
  let used = 0;
  for (const line of lines) {
    const add = line.length + (out.length ? 1 : 0);
    if (used + add > maxChars) {
      if (!out.length) out.push(`${line.slice(0, maxChars - 1)}…`);
      else out.push('…');
      break;
    }
    out.push(line);
    used += add;
  }
  return out.join('\n');
}

function createPlanText(deps) {
  const d = deps;
  // A log call must never turn the soft-fail into a thrown error (that would cost the whole lesson block).
  const warn = (msg, data) => { try { d.log(msg, data); } catch (_) { /* logging only */ } };
  /**
   * @param {{lesson_id:string, version_stamp?:string, content_hash?:string}} entry a context entry (the version she had)
   * @param {{maxChars:number}} opts
   * @returns {Promise<string|null>} the plan as plain text, or null (no stored plan for that version, or any error)
   */
  async function planTextFor(entry, { maxChars }) {
    try {
      if (!entry || !entry.lesson_id || (!entry.version_stamp && !entry.content_hash)) return null;
      const src = await d.resolveSlideScript({
        lessonId: entry.lesson_id, versionStamp: entry.version_stamp, contentHash: entry.content_hash,
      });
      if (!src || !src.slideScript) return null;
      let script = src.slideScript;
      if (isV9(src) && src.sourceUrl) {
        try {
          script = toK5Script(String(await d.readHtml(src.sourceUrl)), { lessonId: entry.lesson_id });
        } catch (err) {
          warn('LP context: served plan HTML unreadable — using the stored digest', { lessonId: entry.lesson_id, error: err.message });
        }
      }
      const lines = renderScript(script);
      if (lines.length < 2) return null; // a topic alone says nothing the heading does not
      return clipLines(lines, maxChars);
    } catch (err) {
      warn('LP context: served plan text failed (soft-fail → move list)', { lessonId: entry && entry.lesson_id, error: err.message });
      return null;
    }
  }
  return { planTextFor };
}

let live = null;
function planTextFor(entry, opts) {
  live = live || createPlanText({
    resolveSlideScript: (key) => require('./quiz/lp-asset-source.store').resolveSlideScript(key),
    readHtml: async (key) => (await require('../storage/r2').downloadFromR2(key)).toString('utf8'),
    log: (msg, data) => require('../utils/logger').logWarn(msg, data), // degraded, recovered: the move list answers
  });
  return live.planTextFor(entry, opts);
}

module.exports = { createPlanText, renderScript, clipLines, planTextFor };
