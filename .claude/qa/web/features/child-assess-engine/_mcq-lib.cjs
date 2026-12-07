// child-assess-engine/_mcq-lib — helpers for the spoken story questions (sa_r28_mcq; bd-kbo9h0.31.17). No runs here.
//
// The phone is _pick-lib's (every clip the page plays logged on the page clock, a clip made unplayable with window.__fail)
// plus this file's init: every change of the four answer cards' states is logged (window.__mo: [t, item, 'WSRC…', fold]),
// so "lit only while its own recording plays" is read from the page's own class changes against the audio log; a clip can
// be made slow to start (window.__slow = { '<clip key part>': ms }: its play() waits that long, as a phone fetching it
// would); and every answer and skip the screen hands the runner is logged with its time (window.__ans).
// Card state letters: W waiting (dimmed), S speaking (lit), R ready, C chosen, X chosen and lit, P pressed, - none of these.
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('./lib.cjs');
const P = require('./_pick-lib.cjs');

const ROOT = path.join(__dirname, '..', '..', '..', '..', '..');
const MCQ = { ur: 'ur.story_mcq_w3', en: 'en.story_mcq_w3' };
const STORY = { ur: 'ur.story_w3', en: 'en.story_w3' };
const COMP = { ur: 'ur.story_comp_w3', en: 'en.story_comp_w3' };
const FORM = { ur: 'sa.coach.G3.A.ur', en: 'sa.coach.G3.A.en' };
const LINE = {
  en: 'Jugnu reads the question and all four answers. Do not read, translate or give the answer. Let the child tap the answer.',
  ur: 'جگنو سوال اور چاروں جواب خود پڑھے گا۔ آپ نہ پڑھیں، نہ ترجمہ کریں، نہ جواب بتائیں۔ بچے کو خود جواب دبانے دیں۔',
};
const FOLD_TITLE_UR = 'جگنو پوچھے گا — یہ آپ نہ پڑھیں:';

const MCQ_INIT = () => {
  window.__mo = []; window.__ans = []; window.__slow = window.__slow || {};
  const code = (c) => (c.contains('is-pressed') ? 'P' : c.contains('is-chosen') ? (c.contains('is-speaking') ? 'X' : 'C') : c.contains('is-speaking') ? 'S' : c.contains('is-waiting') ? 'W' : c.contains('is-ready') ? 'R' : '-');
  let last = '';
  const snap = () => {
    const box = document.querySelector('.sae-mcq');
    const cards = Array.from(document.querySelectorAll('.sae-mcq-opt'));
    const fd = document.querySelector('details.sae-mcq-coach');
    const s = (box ? box.getAttribute('data-item') : '') + '|' + cards.map((c) => code(c.classList)).join('') + '|' + (fd ? (fd.open ? 'F' : 'f') : '');
    if (s !== last) { last = s; const [item, st, f] = s.split('|'); window.__mo.push([Date.now(), item, st, f]); }
  };
  const start = () => { new MutationObserver(snap).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'open'] }); snap(); };
  if (document.documentElement) start(); else document.addEventListener('DOMContentLoaded', start);
  const P0 = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    // the page reuses its audio elements: src is the clip just given, currentSrc can still be the last one played
    const k = Object.keys(window.__slow).find((x) => (this.src || this.currentSrc || '').indexOf(x) >= 0);
    if (k && !this.__slowed) { const me = this, a = arguments, ms = window.__slow[k]; me.__slowed = 1; return new Promise((r) => setTimeout(r, ms)).then(() => { me.__slowed = 0; return P0.apply(me, a); }); }
    return P0.apply(this, arguments);
  };
};
// the slow-start wrapper sits under _pick-lib's play logger (that one logs 'play' at once, 'playing' when sound starts)
const INIT = '(' + MCQ_INIT + ')();(' + P.INIT + ')();(' + P.MIC_OK + ')();';

const T = P.T;
const tail = P.tail;
const now = P.now;
const au = P.au;
const mo = (ph) => T(ph).evaluate(() => window.__mo.slice());
const ans = (ph) => T(ph).evaluate(() => window.__ans.slice());
const evs = P.evsOf;

/** wrap the runner's answer and skip so their time is logged (page clock) */
function wrapRunner(ph) {
  return T(ph).evaluate(() => {
    const r = window.__sae.runner;
    if (r.__w) return;
    r.__w = 1;
    ['answer', 'skip'].forEach((k) => {
      const f = r[k];
      if (typeof f !== 'function') return;
      r[k] = function () { const v = r.view(); window.__ans.push([Date.now(), k, v.item ? v.item.id : (v.practice ? v.practice.id : null), JSON.parse(JSON.stringify(Array.from(arguments)))]); return f.apply(this, arguments); };
    });
  });
}

const mcqPred = (lang) => (b) => b.ui && b.ui.r28_mcq === true && b.tasks.some((t) => t.id === MCQ[lang || 'ur']);

/** Open the story questions on a phone. o: manual, lang, only (default: the MCQ alone), viewport, rows (extra switch
 *  rows), pred (extra served-battery check), fail / slow (clips), qs (extra page query), reshape, embed, form, session (the page's session id, which seeds its story version). */
function run(page, ctx, o, fn) {
  o = o || {};
  const lang = o.lang || 'ur';
  const rows = Object.assign({ sa_r28_mcq: true }, o.rows || {});
  const pred = (b) => mcqPred(lang)(b) && (!o.pred || o.pred(b));
  return P.onPick(ctx, rows, pred, () => P.phone(page, ctx, { init: INIT, viewport: o.viewport }, async (ph) => {
    if (o.fail) await ph.context.addInitScript((r) => { window.__fail = r; }, o.fail);
    // the other language's battery not reachable (not on the phone): the page draws no language toggle
    if (o.blockOther) await ph.page.route('**/sa/batteries/' + FORM[o.blockOther] + '.json', (route) => route.abort());
    if (o.slow) await ph.context.addInitScript((r) => { window.__slow = r; }, o.slow);
    await ph.open({ only: o.only || [MCQ[lang]], block: o.manual ? 'rdf_manual' : 'rdf_auto', lang, form: o.form || FORM[lang], embed: o.embed, qs: o.qs, reshape: o.reshape, session: o.session });
    await wrapRunner(ph);
    const t = await T(ph).evaluate((id) => JSON.parse(JSON.stringify(window.__sae.runner.snapshot ? (window.__sae.runner.view().task || {}) : {})), MCQ[lang]);
    return fn(ph, t);
  }), FORM[lang]);
}

/** The same through the coach page (viaCoach: the coach signs in on this phone and starts a child; the engine runs in
 *  the page's frame with a real, syncing session), the battery cut to o.only like run() does. */
function viaCoach(page, ctx, o, fn) {
  o = o || {};
  const lang = o.lang || 'ur';
  const rows = Object.assign({ sa_r28_mcq: true }, o.rows || {});
  return P.onPick(ctx, rows, (b) => mcqPred(lang)(b) && (!o.pred || o.pred(b)), () => P.phone(page, ctx, { init: INIT, viewport: o.viewport }, async (ph) => {
    const only = o.only || [MCQ.ur, MCQ.en];
    await ph.page.route('**/sa/batteries/*.json', async (route) => {
      if (o.blockOther && route.request().url().indexOf(FORM[o.blockOther]) >= 0) return route.abort();
      const res = await route.fetch();
      const b = await res.json().catch(() => null);
      if (!b || !Array.isArray(b.tasks)) return route.fulfill({ response: res });
      const keep = new Set(only);
      const out = { ...b, tasks: b.tasks.filter((t) => keep.has(t.id)) };
      for (const k of ['full', 'rdf', 'rdf_auto', 'rdf_manual', 'tower']) if (Array.isArray(b[k])) out[k] = b[k].filter((id) => keep.has(id));
      if (b.blocks) out.blocks = Object.fromEntries(Object.entries(b.blocks).map(([k, v]) => [k, v.filter((id) => keep.has(id))]));
      await route.fulfill({ response: res, body: JSON.stringify(out), headers: { ...res.headers(), 'content-type': 'application/json' } });
    });
    await ph.viaCoach({ rows: o.coachRows });
    await wrapRunner(ph);
    return fn(ph);
  }), FORM[lang]);
}

/** Move the run on to the MCQ: stop(view) decides where. advance() answers a practice by its right card. */
const atPassage = (v) => v.phase === 'practice' && v.practice && !!v.practice.options && !!v.practice.passage;
const atPracticeQ = (v) => v.phase === 'practice' && v.practice && !!v.practice.options;
const atScored = (n) => (v) => v.phase === 'running' && v.task && v.task.kind === 'mcq' && v.item && (n == null || itemIndex(v) === n);
const itemIndex = (v) => (v.task && v.task.items ? v.task.items.findIndex((x) => x.id === v.item.id) : -1);
async function to(ph, stop, what, ms) { return P.advance(ph, (v) => stop(v) || /^(task_end|battery_end)$/.test(v.phase), what, ms || 150000).then((v) => { if (!stop(v)) throw new Error('the run reached ' + v.phase + ' before ' + what); return v; }); }

/** The DOM's read-out state now: the cards' letters, the replay's state, the fold. */
const dom = (ph) => T(ph).evaluate(() => {
  const code = (c) => (c.contains('is-pressed') ? 'P' : c.contains('is-chosen') ? (c.contains('is-speaking') ? 'X' : 'C') : c.contains('is-speaking') ? 'S' : c.contains('is-waiting') ? 'W' : c.contains('is-ready') ? 'R' : '-');
  const box = document.querySelector('.sae-mcq');
  const rb = document.querySelector('.sae-mcq-replay');
  const fd = document.querySelector('details.sae-mcq-coach');
  return { item: box ? box.getAttribute('data-item') : null, passage: !!document.querySelector('.sae-mcq-passage-step'), cards: Array.from(document.querySelectorAll('.sae-mcq-opt')).map((c) => code(c.classList)).join(''),
    replay: rb ? (rb.disabled ? 'off' : 'on') : null, fold: fd ? (fd.open ? 'open' : 'closed') : null, listening: !!(box && box.classList.contains('sae-mcq-listening')),
    next: !!document.querySelector('.sae-mcq-next'), fb: (document.querySelector('.sae-mcq .sae-fb') || {}).textContent || null };
});
/** wait until the item's read-out is over (the replay enabled, no card lit) */
async function readEnd(ph, ms = 40000, what) {
  const end = Date.now() + ms; let d = null;
  while (Date.now() < end) { d = await dom(ph); if (d.replay === 'on' && !/[SX]/.test(d.cards) && d.cards.length === 4) return d; await L.sleep(100); }
  throw new Error('the read-out did not end within ' + Math.round(ms / 1000) + ' s' + (what ? ' (' + what + ')' : '') + '; screen ' + JSON.stringify(d));
}
/** the clip's playing and ended times after t0 (the audio log) */
async function clip(ph, key, t0, ms = 20000, what) {
  const s = await P.heard(ph, 'playing', tail(key), t0, ms, what);
  const e = await P.heard(ph, 'ended', tail(key), s, ms, what);
  return { s, e };
}
/** a centre-point tap (page coordinates: the coach page's frame fills the page, so the frame's own are the same) */
async function tap(ph, sel, i = 0) {
  const r = await T(ph).evaluate(([s, i]) => { const e = document.querySelectorAll(s)[i]; if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; }, [sel, i]);
  if (!r) throw new Error('nothing on the screen matches ' + sel + ' #' + i);
  // the time just before the click (page clock): the screen's reaction can land before a clock read after it
  const t = await now(ph);
  await ph.page.mouse.click(r.x, r.y);
  return t;
}
const tapCard = (ph, i) => tap(ph, '.sae-mcq-opt', i);
const openFold = (ph) => tap(ph, 'details.sae-mcq-coach > summary');

/** answer the item on show by its right card once the read-out is over, and wait for the next item (or the end) */
async function answerOn(ph, which) {
  const v = await ph.view();
  const id = v.item.id;
  await readEnd(ph, 40000, id);
  await tapCard(ph, which == null ? v.item.target_index : which);
  await ph.until((x) => x.phase !== 'running' || !x.item || x.item.id !== id, 'the question after ' + id, 15000);
}
/** answer scored questions until question n (0-based) is on show */
async function toQuestion(ph, n) {
  await to(ph, atScored(), 'the first story question');
  for (;;) { const v = await ph.view(); if (!atScored()(v)) throw new Error('the questions ended before question ' + (n + 1)); if (itemIndex(v) >= n) return v; await answerOn(ph); }
}

// ── geometry ─────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Everything the fit scenarios read, from the screen as drawn (frame coordinates = page coordinates). */
const geo = (ph) => T(ph).evaluate(() => {
  const vw = innerWidth, vh = innerHeight;
  const R = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { x: +b.left.toFixed(1), y: +b.top.toFixed(1), w: +b.width.toFixed(1), h: +b.height.toFixed(1), b: +b.bottom.toFixed(1), r: +b.right.toFixed(1) }; };
  const vis = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden' && (!e.checkVisibility || e.checkVisibility({ visibilityProperty: true }));
  const whole = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.left >= -0.5 && b.top >= -0.5 && b.right <= vw + 0.5 && b.bottom <= vh + 0.5; };
  const hit = (e) => { const b = e.getBoundingClientRect(); const a = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return !!a && (a === e || e.contains(a)); };
  // the ring: the card's outline and outer box-shadows past its border box
  const ring = (e) => {
    const cs = getComputedStyle(e); const b = e.getBoundingClientRect(); let ext = 0;
    if (cs.outlineStyle !== 'none') ext = Math.max(ext, parseFloat(cs.outlineWidth) + parseFloat(cs.outlineOffset));
    (cs.boxShadow === 'none' ? [] : cs.boxShadow.split(/,(?![^(]*\))/)).forEach((s) => {
      if (/inset/.test(s)) return; const n = (s.replace(/rgba?\([^)]*\)/, '').match(/-?[\d.]+px/g) || []).map(parseFloat); ext = Math.max(ext, (n[1] || 0) + (n[2] || 0) + (n[3] || 0));
    });
    return +(b.bottom + Math.max(0, ext)).toFixed(1);
  };
  const se = document.scrollingElement;
  const scrollers = Array.from(document.querySelectorAll('body *')).filter((e) => { const cs = getComputedStyle(e); return /(auto|scroll)/.test(cs.overflowY) && e.scrollHeight > e.clientHeight + 1 && !e.closest('details:not([open])'); }).map((e) => String(e.className) || e.tagName);
  const one = (s) => { const e = Array.from(document.querySelectorAll(s)).find(vis); return e ? { r: R(e), whole: whole(e), hit: hit(e), disabled: !!e.disabled } : null; };
  const cards = Array.from(document.querySelectorAll('.sae-mcq-opt')).map((c) => ({ r: R(c), whole: whole(c), hit: hit(c), ring_b: ring(c), h: +c.getBoundingClientRect().height.toFixed(1) }));
  const fd = document.querySelector('details.sae-mcq-coach'); const body = fd && fd.querySelector('.sae-mcq-coach-body');
  const line = Array.from(document.querySelectorAll('.sae-mcq-coach-line')).find(vis);
  const q = document.querySelector('.sae-mcq-q');
  const qLines = (() => { if (!q) return null; const rg = document.createRange(); rg.selectNodeContents(q); const tops = {}; Array.from(rg.getClientRects()).forEach((r) => { if (r.width > 1) tops[Math.round(r.top)] = 1; }); return Object.keys(tops).length; })();
  const title = Array.from(document.querySelectorAll('.sae-task-tag')).find(vis);
  return {
    vw, vh, page_scroll: Math.max(0, se.scrollHeight - se.clientHeight), scrollers,
    cue: Array.from(document.querySelectorAll('.sae-r9-scroll')).filter((e) => !e.hidden && vis(e) && getComputedStyle(e).display !== 'none').length,
    cards, replay: one('.sae-mcq-replay'), next: one('.sae-mcq-next'), skip: one('.sae-r9-skip'), jugnu: one('.sae-mcq-jugnu'),
    chip: one('.sae-mcq-head > .sae-chip'), head: one('.sae-mcq-head'), q: q ? { r: R(q), lines: qLines, font: getComputedStyle(q).fontSize + '/' + getComputedStyle(q).lineHeight, scroll_over: Math.max(0, q.scrollHeight - q.clientHeight) } : null,
    passage: one('.sae-mcq-passage'), fb: one('.sae-mcq .sae-fb'), title: title ? { r: R(title), text: title.textContent } : null,
    fold: fd ? { open: fd.open, r: R(fd), summary: R(fd.querySelector('summary')), summary_text: fd.querySelector('summary').textContent, body: body && fd.open ? { r: R(body), scroll_h: body.scrollHeight, client_h: body.clientHeight } : null,
      body_kids: body ? Array.from(body.children).map((k) => k.tagName.toLowerCase() + (k.tagName === 'OL' ? ':' + k.children.length : '')) : [] } : null,
    line: line ? { r: R(line), in_fold: !!line.closest('.sae-mcq-coach-body'), font: getComputedStyle(line).fontSize, text: line.textContent } : null,
  };
});
/** fails unless nothing scrolls, the four cards are whole and hit at their centres (o.hit false: whole only, as under the
 *  coach's open fold, which lies over them), the lowest ring ≥ 8 px above the bottom */
function fitBad(g, o) {
  o = o || {};
  const bad = [];
  if (g.page_scroll > 0) bad.push('the page scrolls ' + g.page_scroll + ' px');
  if (g.scrollers.length) bad.push('inner scrollers: ' + g.scrollers.join(', '));
  if (o.cue !== false && g.cue) bad.push('a scroll cue is drawn');
  if (g.cards.length !== 4) bad.push(g.cards.length + ' answer cards');
  g.cards.forEach((c, i) => { const nohit = o.hit !== false && !c.hit; if (!c.whole || nohit) bad.push('card ' + (i + 1) + (!c.whole ? ' not whole' : '') + (nohit ? ' not hit-testable' : '')); });
  if (o.ring !== false && g.cards.length) { const low = Math.max.apply(null, g.cards.map((c) => c.ring_b)); if (g.vh - low < 8) bad.push('the lowest card\'s ring ends ' + (g.vh - low).toFixed(1) + ' px above the bottom'); }
  if (o.replay && (!g.replay || !g.replay.whole)) bad.push('the replay ' + JSON.stringify(g.replay));
  return bad;
}
const same = (a, b, tol = 1) => !!a && !!b && Math.abs(a.x - b.x) < tol && Math.abs(a.y - b.y) < tol && Math.abs(a.w - b.w) < tol && Math.abs(a.h - b.h) < tol;
const moved = (a, b) => a.cards.map((c, i) => (b.cards[i] && same(c.r, b.cards[i].r) ? null : 'card ' + (i + 1))).filter(Boolean)
  .concat(a.replay && b.replay && !same(a.replay.r, b.replay.r) ? ['the replay'] : []).concat(a.q && b.q && !same(a.q.r, b.q.r) ? ['the question'] : []);

/** The ink of an element's text, line by line (A6's method, the unit tests' too): its text split at its line breaks into
 *  spans laid out as before; one line drawn at a time, every other element hidden; a pixel is ink when its luminance is
 *  < 120 with the line drawn and >= 120 with none (dpr 2). sel/i name the element (i-th match); box = its padding box. */
async function lineInk(ph, sel, i = 0) {
  const p = ph.page;
  if (ph.target) throw new Error('lineInk reads the page, not the coach page\'s frame');
  const g = await p.evaluate(([sel, i]) => {
    const el = document.querySelectorAll(sel)[i]; if (!el) return null;
    const before = el.getBoundingClientRect();
    window.__ink = { el, html: el.innerHTML, hidden: [] };
    // every text node under el, char by char: the line each char sits on
    const texts = []; const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) texts.push(n);
    const rg = document.createRange(); const tops = []; const cuts = [];
    texts.forEach((tn) => { for (let k = 0; k < tn.length; k++) { rg.setStart(tn, k); rg.setEnd(tn, k + 1); const rc = rg.getClientRects()[0]; if (!rc || !rc.width) continue; const t = Math.round(rc.top);
      let li = tops.findIndex((x) => Math.abs(x - t) <= 4); if (li < 0) { tops.push(t); li = tops.length - 1; } cuts.push([tn, k, li]); } });
    // wrap each char's run of the same line in a span .ink-ln-<line>
    const byNode = new Map(); cuts.forEach(([tn, k, li]) => { if (!byNode.has(tn)) byNode.set(tn, []); byNode.get(tn).push([k, li]); });
    byNode.forEach((arr, tn) => {
      const s = tn.textContent; const frag = document.createDocumentFragment(); let st = 0;
      const lineAt = (k) => { const f = arr.find((x) => x[0] === k); return f ? f[1] : null; };
      let cur = lineAt(0) == null ? (arr[0] ? arr[0][1] : 0) : lineAt(0);
      for (let k = 1; k <= s.length; k++) { const l = k < s.length ? lineAt(k) : null; if (k === s.length || (l != null && l !== cur)) { const sp = document.createElement('span'); sp.className = 'ink-ln ink-ln-' + cur; sp.textContent = s.slice(st, k); frag.appendChild(sp); st = k; if (l != null) cur = l; } }
      tn.parentNode.replaceChild(frag, tn);
    });
    const after = el.getBoundingClientRect(); const cs = getComputedStyle(el);
    const keep = new Set(); let x = el; while (x) { keep.add(x); x = x.parentElement; }
    document.querySelectorAll('body *').forEach((e) => { if (!keep.has(e) && !el.contains(e) && e.style.visibility !== 'hidden') { e.style.visibility = 'hidden'; window.__ink.hidden.push(e); } });
    // the element's own background and border hidden too (only text ink is read), overflow shown
    el.setAttribute('data-ink-style', el.getAttribute('style') || '');
    el.style.background = 'transparent'; el.style.borderColor = 'transparent'; el.style.boxShadow = 'none'; el.style.outline = 'none'; el.style.overflow = 'visible';
    return { lines: tops.length, same_layout: Math.abs(before.height - after.height) < 0.5 && Math.abs(before.top - after.top) < 0.5,
      top: after.top, bottom: after.bottom, left: after.left, right: after.right,
      inner_top: after.top + parseFloat(cs.borderTopWidth), inner_bottom: after.bottom - parseFloat(cs.borderBottomWidth),
      font: cs.fontSize + '/' + cs.lineHeight };
  }, [sel, i]);
  if (!g) return null;
  const vp = p.viewportSize();
  const clip = { x: 0, y: Math.max(0, Math.floor(g.top) - 40), width: vp.width };
  clip.height = Math.min(vp.height, Math.ceil(g.bottom) + 40) - clip.y;
  const show = (k) => p.evaluate((k) => document.querySelectorAll('.ink-ln').forEach((sp) => { sp.style.color = k === -2 || sp.classList.contains('ink-ln-' + k) ? '' : 'transparent'; }), k);
  const shotPx = async () => (await p.screenshot({ clip })).toString('base64');
  const inkOf = (a, b) => p.evaluate(async ([a, b, y0]) => {
    const px = async (b64) => { const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode(); const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0); return { w: c.width, h: c.height, d: g.getImageData(0, 0, c.width, c.height).data }; };
    const A = await px(a), B = await px(b); const dpr = window.devicePixelRatio || 1;
    const Lu = (d, i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    let top = null, bottom = null;
    for (let y = 0; y < A.h; y++) for (let x = 0; x < A.w; x++) { const i = (y * A.w + x) * 4; if (Lu(A.d, i) < 120 && Lu(B.d, i) >= 120) { const cy = y0 + y / dpr; if (top == null) top = cy; bottom = cy + 1 / dpr; } }
    return { top: top == null ? null : +top.toFixed(1), bottom: bottom == null ? null : +bottom.toFixed(1) };
  }, [a, b, clip.y]);
  try {
    await show(-1); const none = await shotPx();
    const ink = [];
    for (let k = 0; k < g.lines; k++) { await show(k); ink.push(await inkOf(await shotPx(), none)); }
    await show(-2); const all = await inkOf(await shotPx(), none);
    const gaps = ink.slice(1).map((x, k) => (x.top == null || ink[k].bottom == null ? null : +(x.top - ink[k].bottom).toFixed(1)));
    return Object.assign(g, { ink, all, gaps, min_gap: gaps.length ? Math.min.apply(null, gaps.filter((x) => x != null)) : null,
      ink_above_box: all.top == null ? null : +(g.inner_top - all.top).toFixed(1), ink_below_box: all.bottom == null ? null : +(all.bottom - g.inner_bottom).toFixed(1) });
  } finally {
    await p.evaluate(() => { const b = window.__ink; if (!b) return; b.hidden.forEach((x) => { x.style.visibility = ''; }); b.el.innerHTML = b.html; b.el.setAttribute('style', b.el.getAttribute('data-ink-style')); b.el.removeAttribute('data-ink-style'); if (!b.el.getAttribute('style')) b.el.removeAttribute('style'); delete window.__ink; });
  }
}

function shot(ph, name) { return P.shot(ph, 'mcq-' + name); }

/** the built (committed) battery file of a form, before the route's switches */
function built(form) { return JSON.parse(fs.readFileSync(path.join(ROOT, 'bot', 'shared', 'data', 'child-test', 'sa', form + '.json'), 'utf8')); }

module.exports = { MCQ, STORY, COMP, FORM, LINE, FOLD_TITLE_UR, INIT, run, viaCoach, to, atPassage, atPracticeQ, atScored, itemIndex, dom, readEnd, clip, tap, tapCard, openFold,
  answerOn, toQuestion, geo, fitBad, same, moved, lineInk, shot, built, mo, ans, au, now, tail, evs, wrapRunner, mcqPred };
