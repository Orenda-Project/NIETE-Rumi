// child-assess-engine/_pick-lib — helpers for the letter-sound picker parts (pick.cjs; bd-q8wt5e.41.3). No runs here.
//
// The phone: lib.cjs's phone() with an init script that keeps a log of every clip the page plays (HTMLMediaElement
// play / playing / ended / error / pause, with Date.now()) and of every phone-voice line (speechSynthesis.speak), and
// that can make a named clip unplayable: window.__fail = { '<substring of the clip URL>': { okFirst: n } } swaps the
// element's src for a URL that does not exist from the (n+1)th play on, so the clip errors exactly as a 404 would (the
// page's service worker serves cached clips, which page.route cannot reach, so the swap is made in the page).
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('./lib.cjs');

const PICK = { ur: 'ur.letter_pick10', en: 'en.letter_pick10' };
const ON = { sa_r28_letter_pick: true, sa_rdf_manual: true, sa_rdf_w3_forms: true };
const SANDBOX_UI = require(path.join(__dirname, '..', '..', '..', '..', '..', 'dashboard', 'tests', 'fixtures', 'sa-served-ui.sandbox.json'));
// every switch the sandbox tier serves (dashboard/tests/fixtures/sa-served-ui.sandbox.json, ui key k ⇐ app_settings sa_k)
const TIER = Object.assign({ sa_rdf_w3_forms: true }, Object.fromEntries(Object.entries(SANDBOX_UI).map(([k, v]) => ['sa_' + k, v])));

const INIT = () => {
  window.__au = [];
  window.__fail = window.__fail || {};
  const log = (k, s) => window.__au.push([Date.now(), k, String(s || '')]);
  const P = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    // src first: the page reuses its audio elements, and currentSrc still names the LAST clip until the new one loads, so
    // a failed clip's rule also failed the next clip played on the same element (bd-kbo9h0.31.17)
    const src = this.src || this.currentSrc || '';
    const rule = Object.keys(window.__fail).find((k) => src.indexOf(k) >= 0);
    if (rule) {
      const f = window.__fail[rule]; f.seen = (f.seen || 0) + 1;
      if (f.seen > (f.okFirst || 0)) { log('fail', src); this.src = location.origin + '/sa/e2e-missing/' + Date.now() + '-' + Math.random().toString(36).slice(2) + '.mp3'; }
    }
    if (!this.__q83) {
      this.__q83 = 1;
      const me = this;
      ['playing', 'ended', 'error', 'pause'].forEach((ev) => me.addEventListener(ev, () => log(ev, me.currentSrc || me.src)));
    }
    log('play', src);
    return P.apply(this, arguments);
  };
  try {
    const ss = window.speechSynthesis;
    if (ss) { const S = ss.speak.bind(ss); ss.speak = (u) => { log('tts', u && u.text); return S(u); }; }
  } catch (e) { /* none */ }
};

const T = (ph) => ph.target || ph.page;
const au = (ph) => T(ph).evaluate(() => window.__au.slice());
const ev = (ph) => ph.events();
const answers = (ph) => T(ph).evaluate(() => JSON.parse(JSON.stringify(window.__sae.runner.snapshot().current.answers || [])));
const short = (u) => String(u || '').replace(/^https?:\/\/[^/]+\//, '');
const tail = (x) => String(x || '').split('/').pop();

/** Turn the picker on (plus extra rows) until the served battery shows it and pred(b) holds. */
function onPick(ctx, extra, pred, fn, form) {
  const rows = Object.assign({}, ON, extra || {});
  return L.withSwitches(ctx, rows, (b) => b.tasks.some((t) => t.kind === 'pick') && b.ui && b.ui.r28_letter_pick === true && b.ui.rdf_manual === true && (!pred || pred(b)), fn, form ? { form } : undefined);
}
// micOk: the phone carries the coach's mic pre-flight pass (sa-mic.js: localStorage sa:mic_ok '1'), as a coach's phone does
const MIC_OK = () => { try { localStorage.setItem('sa:mic_ok', '1'); localStorage.setItem('sa:mic_rms', '0.05'); } catch (e) { /* none */ } };
function phone(page, ctx, o, fn) {
  o = Object.assign({}, o || {});
  const init = o.micOk ? '(' + INIT + ')();(' + MIC_OK + ')();' : INIT;
  delete o.micOk;
  // The phone's audio OUTPUT on a fake sink (--disable-audio-output): clips play at their real length on a timer clock,
  // not on the machine's sound device. On this Mac the CoreAudio output wedged mid-run (bd-q8wt5e.41.3, 2026-11-30: a
  // bare headless <audio> reached 'playing' and its currentTime stayed at 0.023 s for 8 s; with the flag it ended at
  // its 2.0 s length), and every clip then never ended. lib.cjs launches the phone with fixed args, so the flag is added
  // here by wrapping the browser type's launch for this one call (lib.cjs untouched).
  const type = page.context().browser().browserType();
  const launch = type.launch;
  type.launch = function (opts) {
    const args = (opts && opts.args ? opts.args.slice() : []);
    if (!args.includes('--disable-audio-output')) args.push('--disable-audio-output');
    return launch.call(type, Object.assign({}, opts, { args }));
  };
  let restored = false;
  const restore = () => { if (!restored) { restored = true; type.launch = launch; } };
  try {
    // restored when the phone closes (a run drives one phone at a time)
    return L.phone(page, ctx, Object.assign({ init }, o), fn).finally(restore);
  } catch (e) { restore(); throw e; }
}

/** Move a run on (intro, sound check, warm-up, brief, instruction, practice, ready) until stop(view) holds. */
async function advance(ph, stop, what, ms = 120000) {
  const end = Date.now() + ms;
  let v = null;
  while (Date.now() < end) {
    v = await ph.view();
    if (stop(v)) return v;
    const t = T(ph);
    const click = (sel) => t.locator(sel).first().click({ timeout: 1500 }).catch(() => {});
    if (v.phase === 'battery_intro') await click('button.sae-primary:visible');
    else if (v.phase === 'audio_check') {
      const bad = await t.locator('.sae-check.is-bad').count();
      await click(bad ? 'button.sae-primary:visible' : 'button.sae-pic:visible');
    } else if (v.phase === 'warmup') {
      await t.evaluate(() => document.querySelectorAll('.sae-bubble:not(.is-popped)').forEach((b) => b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }))));
    } else if (v.phase === 'instruction') await click('button.sae-primary:visible:enabled');
    else if (v.phase === 'practice' && v.practice) {
      if (v.practice.role === 'example') await click('.sae-pick-next:visible');
      else {
        const done = await t.evaluate(([tg, ti]) => {
          const m = document.querySelectorAll('.sae-mcq-opt');
          if (m.length && ti != null) { const b = m[ti]; if (b && !b.disabled && !document.querySelector('.sae-mcq-opt.is-chosen, .sae-mcq-opt.is-right')) b.click(); return true; }
          const c = Array.from(document.querySelectorAll('.sae-opt')).find((b) => b.getAttribute('data-value') === tg && !b.disabled); if (c) c.click(); return !!c || document.querySelectorAll('.sae-opt').length > 0;
        }, [String(v.practice.target), v.practice.target_index == null ? null : v.practice.target_index]);
        if (!done) await click('button.sae-primary:visible:enabled, button.sa-next:visible:enabled');
      }
    } else if (v.phase === 'ready') await click('button.sae-go:visible:enabled');
    await L.sleep(300);
  }
  const evs = await ph.events().catch(() => []);
  const clips = await au(ph).catch(() => []);
  throw new Error('timed out (' + Math.round(ms / 1000) + ' s) moving the run on to ' + what + '; phase ' + (v && v.phase) + (v && v.task ? ' task ' + v.task.id : '') + (v && v.practice ? ' practice ' + v.practice.id : '') + '; events: ' + evs.slice(-14).map((e) => e.type + (e.value != null ? '=' + JSON.stringify(e.value).slice(0, 80) : '')).join(' | ') + '; clips: ' + clips.slice(-16).map((x) => (x[0] % 100000) + ':' + x[1] + ':' + tail(x[2])).join(' '));
}
const isRunning = (id) => (v) => v.phase === 'running' && v.task && v.task.kind === 'pick' && (!id || (v.item && v.item.id === id));
const atPractice = (role) => (v) => v.phase === 'practice' && v.practice && v.practice.role === role;

/** Wait until the audio log holds an entry (kind, src containing key) after t0; → its time. */
async function heard(ph, kind, key, t0, ms = 15000, what) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const a = await au(ph);
    const hit = a.find((x) => x[0] >= (t0 || 0) && x[1] === kind && x[2].indexOf(key) >= 0);
    if (hit) return hit[0];
    await L.sleep(100);
  }
  throw new Error('no ' + kind + ' of ' + key + ' within ' + Math.round(ms / 1000) + ' s' + (what ? ' (' + what + ')' : '') + '; clips: ' + (await au(ph)).filter((x) => x[0] >= (t0 || 0)).map((x) => x[1] + ':' + tail(x[2])).join(' '));
}
/** The page's clock (Date.now in the phone) — the audio log's times are on it. */
const now = (ph) => T(ph).evaluate(() => Date.now());

/** Tap a card by value (or index) with a real pointer at its centre. */
async function tapCard(ph, which) {
  const t = T(ph);
  const r = await t.evaluate((w) => {
    const cs = Array.from(document.querySelectorAll('.sae-pick-cards .sae-opt'));
    const c = typeof w === 'number' ? cs[w] : cs.find((b) => b.getAttribute('data-value') === String(w));
    if (!c) return null;
    const b = c.getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  }, which);
  if (!r) throw new Error('no letter card ' + which + ' on the screen');
  await ph.page.mouse.click(r.x, r.y);
}
async function tapSel(ph, sel) {
  const r = await T(ph).evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; }, sel);
  if (!r) throw new Error('nothing on the screen matches ' + sel);
  await ph.page.mouse.click(r.x, r.y);
}
const wrongOf = (it, n = 0) => it.options.filter((o) => String(o) !== String(it.target))[n];

/** The geometry of the picker screen: the page's scroll, inner scrollers, each card / the replay pill hit-tested. */
function geo(ph, extra) {
  return T(ph).evaluate((more) => {
    const vw = innerWidth, vh = innerHeight;
    const rect = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { x: Math.round(b.left * 10) / 10, y: Math.round(b.top * 10) / 10, w: Math.round(b.width * 10) / 10, h: Math.round(b.height * 10) / 10 }; };
    const whole = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.left >= -0.5 && b.top >= -0.5 && b.right <= vw + 0.5 && b.bottom <= vh + 0.5; };
    const hit = (e) => { const b = e.getBoundingClientRect(); const a = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return !!a && (a === e || e.contains(a)); };
    const se = document.scrollingElement;
    const scrollers = Array.from(document.querySelectorAll('body *')).filter((e) => { const cs = getComputedStyle(e); return /(auto|scroll)/.test(cs.overflowY) && e.scrollHeight > e.clientHeight + 1; }).map((e) => e.className || e.tagName);
    const cards = Array.from(document.querySelectorAll('.sae-pick-cards .sae-opt'));
    const rep = document.querySelector('.sae-pick-replay');
    const out = {
      vw, vh, page_scroll: Math.max(0, se.scrollHeight - se.clientHeight), scrollers,
      // r: as drawn; lr: its layout box (the pressed card's own 3 px press sink, a CSS transform, taken out)
      cards: cards.map((c) => { const r = rect(c); const m = new DOMMatrix(getComputedStyle(c).transform === 'none' ? undefined : getComputedStyle(c).transform); return { v: c.getAttribute('data-value'), r, lr: { x: Math.round((r.x - m.m41) * 10) / 10, y: Math.round((r.y - m.m42) * 10) / 10, w: r.w, h: r.h }, whole: whole(c), hit: hit(c) }; }),
      replay: rep ? { r: rect(rep), whole: whole(rep), hit: hit(rep) } : null,
      cue: Array.from(document.querySelectorAll('.sae-r9-scroll')).filter((e) => !e.hidden && e.offsetParent !== null).map((e) => e.className),
    };
    for (const [k, s] of Object.entries(more || {})) { const e = document.querySelector(s); out[k] = e && e.offsetParent !== null ? { r: rect(e), whole: whole(e), hit: hit(e) } : null; }
    return out;
  }, extra || {});
}
/** fails unless the screen does not scroll, all cards and the replay pill are whole and hit-testable */
function fits(g, what, needReplay = true) {
  const bad = [];
  if (g.page_scroll > 0) bad.push('the page scrolls ' + g.page_scroll + ' px');
  if (g.scrollers.length) bad.push('inner scrollers: ' + g.scrollers.join(', '));
  if (g.cards.length !== 5) bad.push(g.cards.length + ' cards');
  g.cards.forEach((c, i) => { if (!c.whole || !c.hit) bad.push('card ' + (i + 1) + ' (' + c.v + ') ' + (!c.whole ? 'not whole ' : '') + (!c.hit ? 'not hit-testable' : '')); });
  if (needReplay && (!g.replay || !g.replay.whole || !g.replay.hit)) bad.push('the replay pill ' + JSON.stringify(g.replay));
  return bad.length ? what + ': ' + bad.join('; ') : null;
}
const sameR = (a, b) => a && b && Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1 && Math.abs(a.w - b.w) < 1 && Math.abs(a.h - b.h) < 1;

/** U2 (the unit test's ink-row method): each card's letter ink (dark with its ink shown, not dark hidden) vs its clip box. */
async function inkOf(ph) {
  const p = ph.page;
  const n = await p.evaluate(() => document.querySelectorAll('.sae-pick-cards .sae-opt').length);
  const vp = p.viewportSize();
  const out = [];
  for (let i = 0; i < n; i++) {
    const box = await p.evaluate((k) => {
      const c = document.querySelectorAll('.sae-pick-cards .sae-opt')[k]; const b = c.getBoundingClientRect(); const cs = getComputedStyle(c);
      return { top: b.top + parseFloat(cs.borderTopWidth), bottom: b.bottom - parseFloat(cs.borderBottomWidth), left: b.left + parseFloat(cs.borderLeftWidth), right: b.right - parseFloat(cs.borderRightWidth), text: c.textContent };
    }, i);
    const clip = { x: Math.max(0, Math.floor(box.left) - 24), y: Math.max(0, Math.floor(box.top) - 24), width: 0, height: 0 };
    clip.width = Math.min(vp.width, Math.ceil(box.right) + 24) - clip.x; clip.height = Math.min(vp.height, Math.ceil(box.bottom) + 24) - clip.y;
    const hide = (k, on) => p.evaluate(([k, on]) => { const c = document.querySelectorAll('.sae-pick-cards .sae-opt')[k]; const s = c.querySelector('.sae-ink') || c; s.style.color = on ? 'transparent' : ''; }, [k, on]);
    const shown = await p.screenshot({ clip });
    await hide(i, true);
    const hidden = await p.screenshot({ clip });
    await hide(i, false);
    const ink = await p.evaluate(async ([a, b, x0, y0]) => {
      const px = async (b64) => { const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode(); const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0); return { w: c.width, h: c.height, d: g.getImageData(0, 0, c.width, c.height).data }; };
      const A = await px(a), B = await px(b);
      const Lu = (d, i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      const s = A.w / (b.length ? 1 : 1);
      const dpr = window.devicePixelRatio || 1;
      let top = null, bottom = null, left = null, right = null;
      for (let y = 0; y < A.h; y++) for (let x = 0; x < A.w; x++) {
        const i = (y * A.w + x) * 4;
        if (Lu(A.d, i) < 120 && Lu(B.d, i) >= 120) { const cx = x0 + x / dpr, cy = y0 + y / dpr; top = top == null ? cy : Math.min(top, cy); bottom = bottom == null ? cy : Math.max(bottom, cy); left = left == null ? cx : Math.min(left, cx); right = right == null ? cx : Math.max(right, cx); }
      }
      return { top, bottom, left, right, s };
    }, [shown.toString('base64'), hidden.toString('base64'), clip.x, clip.y]);
    out.push({ card: i, letter: box.text, inside: ink.top != null && ink.top >= box.top && ink.bottom <= box.bottom && ink.left >= box.left && ink.right <= box.right,
      room: ink.top == null ? null : +Math.min(ink.top - box.top, box.bottom - ink.bottom - 0.5, ink.left - box.left, box.right - ink.right - 0.5).toFixed(1) });
  }
  return out;
}

/** A6 (the unit test's method): the coach line's lines, ink per line, gaps, last ink vs its clip box and the fold's top. */
async function coachLineInk(ph) {
  const p = ph.page;
  const vp = p.viewportSize();
  const g = await p.evaluate(() => {
    const el = document.querySelector('.sae-pick-coach-line'); if (!el) return null;
    const tn = el.firstChild; const s = tn.textContent;
    const h0 = el.getBoundingClientRect().height;
    const r = document.createRange(); const tops = []; const starts = [];
    for (let i = 0; i < s.length; i++) {
      r.setStart(tn, i); r.setEnd(tn, i + 1);
      const rc = r.getClientRects()[0];
      if (!rc || !rc.width) continue;
      const t = Math.round(rc.top);
      if (!tops.length || Math.abs(t - tops[tops.length - 1]) > 4) { tops.push(t); starts.push(i); }
    }
    el.setAttribute('data-q83', s);
    el.textContent = '';
    starts.forEach((st, k) => { const sp = document.createElement('span'); sp.className = 'q83-line'; sp.textContent = s.slice(st, k + 1 < starts.length ? starts[k + 1] : s.length); el.appendChild(sp); });
    const b = el.getBoundingClientRect(); const cs = getComputedStyle(el);
    const fold = document.querySelector('details.sae-pick-coach').getBoundingClientRect();
    return { text: s, lines: starts.length, same_layout: Math.abs(b.height - h0) < 0.5, top: b.top, bottom: b.bottom,
      clip_bottom: b.bottom - parseFloat(cs.borderBottomWidth), fold_top: fold.top };
  });
  if (!g) return null;
  const clip = { x: 0, y: Math.max(0, Math.floor(g.top) - 30), width: vp.width, height: 0 };
  clip.height = Math.min(vp.height, Math.ceil(g.bottom) + 40) - clip.y;
  const draw = (k) => p.evaluate((k) => document.querySelectorAll('.q83-line').forEach((sp, i) => { sp.style.color = k === i ? '' : 'transparent'; }), k);
  // only the line itself: everything else hidden for the shots (put back after)
  await p.evaluate(() => { const el = document.querySelector('.sae-pick-coach-line'); const keep = new Set(); let n = el; while (n) { keep.add(n); n = n.parentElement; } document.querySelectorAll('body *').forEach((x) => { if (!keep.has(x) && !el.contains(x)) { x.setAttribute('data-q83-vis', x.style.visibility); x.style.visibility = 'hidden'; } }); });
  await draw(-1);
  const none = (await p.screenshot({ clip })).toString('base64');
  const ink = [];
  for (let k = 0; k < g.lines; k++) {
    await draw(k);
    const one = (await p.screenshot({ clip })).toString('base64');
    ink.push(await p.evaluate(async ([a, b, y0]) => {
      const px = async (b64) => { const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode(); const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0); return { w: c.width, h: c.height, d: g.getImageData(0, 0, c.width, c.height).data }; };
      const A = await px(a), B = await px(b);
      const dpr = window.devicePixelRatio || 1;
      const Lu = (d, i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      let top = null, bottom = null;
      for (let y = 0; y < A.h; y++) for (let x = 0; x < A.w; x++) { const i = (y * A.w + x) * 4; if (Lu(A.d, i) < 120 && Lu(B.d, i) >= 120) { const cy = y0 + y / dpr; if (top == null) top = cy; bottom = cy; } }
      return { top, bottom };
    }, [one, none, clip.y]));
  }
  await p.evaluate(() => { document.querySelectorAll('[data-q83-vis]').forEach((x) => { x.style.visibility = x.getAttribute('data-q83-vis'); x.removeAttribute('data-q83-vis'); }); const el = document.querySelector('.sae-pick-coach-line'); if (el) { el.textContent = el.getAttribute('data-q83'); el.removeAttribute('data-q83'); } });
  const last = ink[ink.length - 1] || {};
  const gaps = ink.slice(1).map((x, i) => +(x.top - ink[i].bottom).toFixed(1));
  return Object.assign(g, { ink, gaps, min_gap: gaps.length ? Math.min.apply(null, gaps) : null,
    below_clip_px: last.bottom == null ? null : +Math.max(0, last.bottom + 0.5 - g.clip_bottom).toFixed(1),
    below_fold_top_px: last.bottom == null ? null : +Math.max(0, last.bottom + 0.5 - g.fold_top).toFixed(1) });
}

function shot(ph, name) {
  const dir = process.env.WEB_EVIDENCE;
  if (!dir) return Promise.resolve(null);
  const p = path.join(dir, 'pick-' + name + '.png');
  return ph.page.screenshot({ path: p }).then(() => path.basename(p), () => null);
}

const noExtra = (b) => !(b.ui && (b.ui.r9_skip_instructions || b.ui.back_button || b.ui.r9_question_time));
// The switches noExtra wants OFF. The local database is a sandbox copy (supabase/baseline), where the tier serves all
// three ON; a run that waited for noExtra without turning them off waited for a state nothing makes ("the served battery
// … did not follow the switches … within 100 s", run 20261204-062952-dfc52bc-mock-web). A run with no pred of its own
// turns them off (rows it names win); withSwitches puts them back after.
const NO_EXTRA_ROWS = { sa_r9_skip_instructions: null, sa_back_button: null, sa_r9_question_time: null };
/** The rows a run sets: its own, plus NO_EXTRA_ROWS when it waits on the default noExtra predicate. */
function runRows(o) { return o.pred ? Object.assign({}, o.rows || {}) : Object.assign({}, NO_EXTRA_ROWS, o.rows || {}); }
/** Open the picker (alone unless o.only) coach-led (o.manual) or RDF auto on a phone; fn(ph, task as served). */
function pickRun(page, ctx, o, fn) {
  o = o || {};
  return onPick(ctx, runRows(o), o.pred || noExtra, () => phone(page, ctx, o.phone, async (ph) => {
    await ph.open({ only: o.only || [o.id || PICK.ur], block: o.manual ? 'rdf_manual' : 'rdf_auto', lang: o.lang, form: o.form, embed: o.embed });
    const t = await T(ph).evaluate(() => JSON.parse(JSON.stringify(window.__sae.runner.view().task)));
    if (o.fail) await T(ph).evaluate((r) => { window.__fail = r; }, o.fail);
    return fn(ph, t);
  }), o.form);
}
/** wait until the item on show changes from id */
const nextItem = (ph, id, what) => ph.until((x) => x.phase !== 'running' || (x.item && x.item.id !== id), what || 'the next item');
/** the item's first play: started (playing) and ended → { s, e } on the page clock */
async function played(ph, it, since, what) {
  const s = await heard(ph, 'playing', tail(it.prompt_audio), since || 0, 15000, (what || it.id) + ' sound start');
  const e = await heard(ph, 'ended', tail(it.prompt_audio), s, 15000, (what || it.id) + ' sound end');
  return { s, e };
}
/** wait (page clock) until t */
async function untilT(ph, t) { const d = t - await now(ph); if (d > 0) await L.sleep(d); }
/** the fold's state on the screen */
const foldOf = (ph) => T(ph).evaluate(() => { const d = document.querySelector('details.sae-pick-coach'); if (!d) return null; const b = d.getBoundingClientRect(); return { open: d.open, text: d.innerText, has_replay: !!d.querySelector('.sae-pick-coach-replay'), top: b.top, bottom: b.bottom }; });
const openFold = (ph) => tapSel(ph, 'details.sae-pick-coach > summary');
const evsOf = async (ph, types) => (await ph.events()).filter((e) => !types || types.includes(e.type));

// ── the switch-OFF legs (shared: one OFF costs the server's 60 s hold, so it is read once per run, last) ─────────────
let offMemo = null;
function offCheck(page, ctx) {
  if (!offMemo) offMemo = offCheckOnce(page, ctx).catch((e) => ({ error: String(e.message || e) }));
  return offMemo;
}
/** The OFF leg's rows: every switch the battery route reads (dashboard/routes/sa-battery-switches.js SWITCHES) and every
 *  tier switch off, coach-led and the W3 forms on. The tier fixture alone missed switches the seed serves ON
 *  (r20_silence_stop, r28_check_fit, the voice versions …), so the served ui never came down to rdf_manual alone. */
function offRows() {
  const { SWITCHES } = require(path.join(__dirname, '..', '..', '..', '..', '..', 'dashboard', 'routes', 'sa-battery-switches.js'));
  // plus the voice versions, which re-point every clip path (sa/v4/… for sa/v1/…) and are read outside SWITCHES
  const keys = new Set(Object.keys(TIER).concat(Object.values(SWITCHES), ['sa_voice_v2', 'sa_voice_v4', 'sa_voice_tashdeed']));
  return Object.assign(Object.fromEntries(Array.from(keys).map((k) => [k, null])), { sa_rdf_manual: true, sa_rdf_w3_forms: true });
}
async function offCheckOnce(page, ctx) {
  const rows = offRows();
  const raw = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', '..', '..', '..', 'bot', 'shared', 'data', 'child-test', 'sa', 'sa.coach.G3.A.ur.json'), 'utf8'));
  // the voice switches are read through their own cached flag (sa-engine.routes.js), not the battery switches' hold: wait
  // until no clip is served from a later voice set either (over 100 s on the local stack: 200 s, as CT204's wait)
  const offServed = (b) => !b.tasks.some((t) => t.r28) && b.ui && Object.keys(b.ui).join() === 'rdf_manual' && !/"sa\/v[234]\//.test(JSON.stringify(b));
  return L.withSwitches(ctx, rows, offServed, async () => {
    const b = await L.battery(ctx);
    const out = { battery: {} };
    out.battery.no_r28_task = !b.tasks.some((t) => t.r28 || t.kind === 'pick' || t.kind === 'mcq');
    out.battery.no_r28_ui = !Object.keys(b.ui || {}).some((k) => /^r28_(letter_pick|mcq)$/.test(k));
    out.battery.lists = ['rdf_auto', 'rdf_manual'].map((k) => ({ k, has_old: (b[k] || []).includes('ur.letter_sounds5'), has_pick: (b[k] || []).includes('ur.letter_pick10') }));
    const served = b.tasks.find((t) => t.id === 'ur.letter_sounds5');
    const committed = raw.tasks.find((t) => t.id === 'ur.letter_sounds5');
    const strip = (t) => { if (!t) return t; const c = JSON.parse(JSON.stringify(t)); delete c.practice_r28; delete c.r28_accept; return c; };
    out.battery.old_task_as_committed = !!served && JSON.stringify(strip(served)) === JSON.stringify(strip(committed));
    out.battery.lines_r28_out = !('lines_r28' in b) && !('r28_tasks' in b);
    // the page: the read-aloud letter sounds as before (the phone carries the coach's mic pre-flight pass, so the task
    // runs): its practice and items are the read-aloud screens, no picker screen is ever drawn
    out.page = await phone(page, ctx, { micOk: true }, async (ph) => {
      await ph.open({ only: ['ur.letter_sounds5'], block: 'rdf_manual' });
      const v = await advance(ph, (x) => /^(practice|running|task_end|battery_end)$/.test(x.phase), 'the letter sounds');
      await L.sleep(1500);
      return { first: { phase: v.phase, kind: v.task && v.task.kind, mode: v.task && v.task.mode, id: v.task && v.task.id },
        picker_seen: await T(ph).locator('.sae-pick, .sae-pick-cards, .sae-pick-replay').count(),
        screen: await T(ph).evaluate(() => (document.querySelector('.sae-screen') || {}).className) };
    });
    // a tap task (no picker) answered under the switch OFF: its answer carries no since_fold_ms; coach-led practice silent
    out.tap = await phone(page, ctx, {}, async (ph) => {
      await ph.open({ only: ['ma.discrimination2'], block: 'rdf_manual' });
      const o = {};
      const t0 = Date.now() - 60000;
      await advance(ph, (x) => x.phase === 'instruction', 'the maths tap instruction');
      await L.sleep(2500);
      o.instruction_clips = (await au(ph)).filter((x) => x[1] === 'play').map((x) => short(x[2]));
      await advance(ph, (x) => x.phase === 'practice' || x.phase === 'running', 'the maths tap practice');
      let v = await ph.view();
      if (v.phase === 'practice') {
        const p = v.practice;
        const a0 = await now(ph);
        const wrong = p.options.find((x) => String(x) !== String(p.target));
        await T(ph).evaluate((w) => { const c = Array.from(document.querySelectorAll('.sae-opt')).find((b) => b.getAttribute('data-value') === String(w)); if (c) c.click(); }, wrong);
        await L.sleep(250);
        o.practice_feedback_text = await T(ph).evaluate(() => { const f = document.querySelector('.sae-fb.sa-feedback'); return f ? f.textContent : null; });
        await L.sleep(2300);
        o.practice_feedback_clips = (await au(ph)).filter((x) => x[0] >= a0 && x[1] === 'play').map((x) => short(x[2]));
      }
      await advance(ph, (x) => x.phase === 'running', 'the maths tap items');
      v = await ph.view();
      await T(ph).locator('.sae-opt:visible').first().click({ timeout: 5000 });
      await L.sleep(800);
      const a = await answers(ph);
      o.answer = a[0] || null;
      o.no_since_fold = !!a[0] && !('since_fold_ms' in a[0]);
      return o;
    });
    return out;
  }, { ms: 200000 });
}

module.exports = { offRows, noExtra, NO_EXTRA_ROWS, runRows, pickRun, nextItem, played, untilT, foldOf, openFold, evsOf, MIC_OK, PICK, ON, TIER, INIT, T, au, ev, answers, short, tail, onPick, phone, advance, isRunning, atPractice, heard, now, tapCard, tapSel, wrongOf, geo, fits, sameR, inkOf, coachLineInk, shot, offCheck };
