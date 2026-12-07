// child-assess-engine/mcq-fit — the spoken story questions (sa_r28_mcq; bd-kbo9h0.31.17) on a phone: what is on the screen,
// whole, where, in every state. CT253 CT256 CT257 CT258 CT266 CT267 CT273 CT276 CT277 CT278 CT284 CT291 CT295 CT296 CT299.
// Coach-led runs open the page as the coach page's frame does (embed=1), with the tier's switches as served (the local
// database is a sandbox copy: the production screen settings, sa_ur_fit / sa_r8_layout / sa_r10_urdu_fit, Skip
// instructions, are on), unless a scenario names a switch. Geometry and ink: _mcq-lib.cjs (geo, fitBad, lineInk).
// Two sweeps are shared (memoised, one phone each): every served Urdu question coach-led (CT256 CT257 CT266 CT295) and in
// RDF auto (CT291 CT295 CT296 CT299).
'use strict';
const L = require('./lib.cjs');
const P = require('./_pick-lib.cjs');
const M = require('./_mcq-lib.cjs');
const X = require('./mcq.cjs');

const PHONE = { width: 360, height: 640 };
const TABLET = { width: 800, height: 1280 };
const r1 = (x) => (x == null ? x : Math.round(x * 10) / 10);
const nowrapCheck = (ph, scope) => P.T(ph).evaluate((scope) => Array.from(document.querySelectorAll(scope + ' .sae-nowrap')).map((s) => {
  const rg = document.createRange(); rg.selectNodeContents(s); const tops = {}; Array.from(rg.getClientRects()).forEach((r) => { if (r.width > 1) tops[Math.round(r.top)] = 1; });
  return { text: s.textContent, lines: Object.keys(tops).length, where: s.closest('.sae-mcq-coach-body') ? 'fold' : s.closest('.sae-mcq-opt') ? 'card' : 'question' };
}), scope);
const RUNS = ['دریائے جہلم', 'مٹھو میاں', 'ٹَیں ٹَیں', 'دانہ پانی', 'رنگ برنگے', 'جانور /پرندوں'];
const visIdx = (ph, sel) => P.T(ph).evaluate((s) => Array.from(document.querySelectorAll(s)).findIndex((e) => e.getClientRects().length && (!e.checkVisibility || e.checkVisibility({ visibilityProperty: true }))), sel);

/** The practice question (after its story step) or a scored question, each in turn: fn(ph, item, 'practice' | n) at its
 *  read-out's end; then the practice is answered right, a scored question by its right card. */
async function sweep(ph, fn) {
  await M.to(ph, M.atPracticeQ, 'the practice');
  for (const end = Date.now() + 40000; Date.now() < end && (await M.dom(ph)).passage; await L.sleep(200));
  const pv = await ph.view();
  await M.readEnd(ph, 40000, 'practice');
  await fn(ph, pv.practice, 'practice');
  await M.tapCard(ph, pv.practice.target_index);
  await M.to(ph, M.atScored(), 'the first scored question');
  for (;;) {
    const v = await ph.view();
    if (!M.atScored()(v)) break;
    await M.readEnd(ph, 40000, v.item.id);
    await fn(ph, v.item, M.itemIndex(v));
    await M.answerOn(ph);
  }
}

let coachMemo = null;
/** every served Urdu question, coach-led on a 360x640 phone in the coach page's frame: the question card's ink, the fold
 *  open (its answer list's ink, the listed runs), closed by its own label */
function coachSweep(page, ctx) {
  if (!coachMemo) coachMemo = M.run(page, ctx, { manual: true, embed: true, viewport: PHONE }, async (ph) => {
    const rows = [];
    await sweep(ph, async (ph, it, n) => {
      const r = { item: it.id, n, q: it.prompt.text };
      r.closed = await M.geo(ph);
      r.q_ink = await M.lineInk(ph, '.sae-mcq-q');
      await M.openFold(ph); await L.sleep(450);
      r.open = await M.geo(ph);
      r.list_ink = await M.lineInk(ph, 'ol.sae-mcq-coach-opts');
      r.list_lh = await P.T(ph).evaluate(() => getComputedStyle(document.querySelector('ol.sae-mcq-coach-opts li')).lineHeight);
      r.nowrap = await nowrapCheck(ph, '.sae-mcq');
      r.has_runs = RUNS.filter((x) => [it.prompt.text].concat(it.options).some((t) => String(t).indexOf(x) >= 0));
      await M.openFold(ph); await L.sleep(450); // the summary again: closed by its own label
      rows.push(r);
    });
    const closes = (await ph.events()).filter((e) => e.type === 'fold_close').map((e) => ({ by: e.by, card: e.card }));
    return { rows, closes };
  }).catch((e) => ({ error: String(e.message || e) }));
  return coachMemo;
}
let autoMemo = null;
/** every served Urdu question in RDF auto on a 360x640 phone: read-out over, and on the first two-line question also while
 *  Jugnu reads it and once Next is offered */
function autoSweep(page, ctx) {
  if (!autoMemo) autoMemo = M.run(page, ctx, { viewport: PHONE }, async (ph) => {
    const rows = []; let nextDone = false;
    // the practice question while it is read, then the sweep
    await M.to(ph, M.atPracticeQ, 'the practice');
    for (const end = Date.now() + 40000; Date.now() < end && (await M.dom(ph)).passage; await L.sleep(150));
    await L.sleep(300);
    const practiceReading = { g: await M.geo(ph), ink: await M.lineInk(ph, '.sae-mcq-q') };
    await sweep(ph, async (ph, it, n) => {
      const r = { item: it.id, n, q: it.prompt.text, open: await M.geo(ph) };
      r.ink = await M.lineInk(ph, '.sae-mcq-q');
      r.nowrap = await nowrapCheck(ph, '.sae-mcq');
      r.has_runs = RUNS.filter((x) => [it.prompt.text].concat(it.options).some((t) => String(t).indexOf(x) >= 0));
      if (n === 'practice') {
        r.reading = practiceReading;
        // a wrong tap: the feedback line under the cards
        await M.tapCard(ph, [0, 1, 2, 3].find((k) => k !== it.target_index));
        for (const end = Date.now() + 3000; Date.now() < end; await L.sleep(100)) { const d = await M.dom(ph); if (d.fb && d.fb.trim()) break; }
        r.feedback = await M.geo(ph);
        await M.readEnd(ph, 40000, 'practice retry').catch(() => null);
      }
      if (n !== 'practice' && r.open.q && r.open.q.lines === 2 && !nextDone) {
        nextDone = true;
        await X.waitNext(ph, 100000);
        await L.sleep(300);
        r.next = { g: await M.geo(ph), ink: await M.lineInk(ph, '.sae-mcq-q') };
        // the next two-line question is read while it is read out (the replay): the ink during a read-out
        await M.tap(ph, '.sae-mcq-replay');
        await L.sleep(1200);
        r.reading = { g: await M.geo(ph), ink: await M.lineInk(ph, '.sae-mcq-q') };
        await M.readEnd(ph, 40000, it.id);
      }
      rows.push(r);
    });
    return { rows };
  }).catch((e) => ({ error: String(e.message || e) }));
  return autoMemo;
}

/** the states of one coach-led scored question: listening, each answer lit, over, Next offered, fold open, held */
async function scoredStates(ph, it, o) {
  o = o || {};
  const st = [];
  const q = await M.clip(ph, it.prompt.audio, (await X.firstOf(ph, it.id)) - 500, 20000, 'the question');
  st.push({ name: 'listening', g: await M.geo(ph), ink: o.ink ? await o.ink(ph) : undefined });
  let from = q.e;
  for (let k = 0; k < 4; k++) {
    const s = await P.heard(ph, 'playing', P.tail(it.option_audio[k]), from, 15000, 'answer ' + (k + 1));
    await L.sleep(150);
    st.push({ name: 'answer ' + (k + 1) + ' read', g: await M.geo(ph), ink: o.ink && k === 1 ? await o.ink(ph) : undefined });
    from = s;
  }
  await M.readEnd(ph, 30000, it.id);
  st.push({ name: 'answers over', g: await M.geo(ph) });
  if (o.next !== false) {
    await X.waitNext(ph, 40000);
    await L.sleep(200);
    st.push({ name: 'Next offered', g: await M.geo(ph), ink: o.ink ? await o.ink(ph) : undefined });
  }
  await M.openFold(ph); await L.sleep(450);
  st.push({ name: 'fold open', g: await M.geo(ph), ink: o.ink ? await o.ink(ph) : undefined });
  await M.openFold(ph); await L.sleep(450);
  await M.tapCard(ph, 0); await L.sleep(150);
  st.push({ name: 'answer chosen', g: await M.geo(ph), ink: o.ink ? await o.ink(ph) : undefined });
  return st;
}
const slim = (st) => st.map((s) => ({ name: s.name, bad: s.bad, cards: s.g.cards.map((c) => r1(c.r.y)), next: s.g.next && s.g.next.r, fold: s.g.fold && s.g.fold.open, ink: s.ink }));

/** practice states: the story step, the question read, an answer lit, over, chosen, feedback, the right answer shown, fold */
async function practiceStates(ph, o) {
  o = o || {};
  const st = [];
  await M.to(ph, M.atPassage, 'the practice story');
  await L.sleep(800);
  st.push({ name: 'story', g: await M.geo(ph) });
  for (const end = Date.now() + 40000; Date.now() < end && (await M.dom(ph)).passage; await L.sleep(100));
  const it = (await ph.view()).practice;
  await L.sleep(400);
  st.push({ name: 'question read', g: await M.geo(ph) });
  await P.heard(ph, 'playing', P.tail(it.option_audio[1]), (await M.now(ph)) - 8000, 20000, 'practice answer 2');
  await L.sleep(150);
  st.push({ name: 'answer lit', g: await M.geo(ph) });
  await M.readEnd(ph, 30000, 'practice');
  st.push({ name: 'answers over', g: await M.geo(ph) });
  if (o.manual) { await M.openFold(ph); await L.sleep(450); st.push({ name: 'fold open', g: await M.geo(ph) }); await M.openFold(ph); await L.sleep(450); st.push({ name: 'fold closed', g: await M.geo(ph) }); }
  if (o.stop) return { st, it };
  const wrong = [0, 1, 2, 3].filter((k) => k !== it.target_index);
  await M.tapCard(ph, wrong[0]); await L.sleep(120);
  st.push({ name: 'answer chosen', g: await M.geo(ph) });
  for (const end = Date.now() + 4000; Date.now() < end; await L.sleep(100)) { const d = await M.dom(ph); if (d.fb && d.fb.trim()) break; }
  st.push({ name: 'feedback shown', g: await M.geo(ph) });
  await M.readEnd(ph, 40000, 'practice retry').catch(() => null);
  await M.tapCard(ph, wrong[1]);
  for (const end = Date.now() + 4000; Date.now() < end; await L.sleep(100)) { if (await P.T(ph).locator('.sae-mcq-opt.is-right.is-shown').count()) break; }
  await L.sleep(150);
  st.push({ name: 'right answer shown', g: await M.geo(ph) });
  return { st, it };
}
/** the frame's tappables vs the coach page's own buttons (its hold row, the hold Next) and the frame's sync dot */
async function underCoach(ph) {
  const holds = await ph.page.evaluate(() => Array.from(document.querySelectorAll('[data-testid=assess-hold-end] button, [data-testid=assess-hold-next] button')).filter((b) => b.getClientRects().length).map((b) => { const r = b.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, name: b.getAttribute('data-testid') || b.textContent.trim().slice(0, 16) }; }));
  const mine = await P.T(ph).evaluate(() => {
    const vis = (e) => e.getClientRects().length && (!e.checkVisibility || e.checkVisibility({ visibilityProperty: true }));
    const R = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; };
    const name = (e) => String(e.className).split(' ').filter((c) => /^sae-/.test(c)).pop() || e.tagName.toLowerCase();
    const taps = Array.from(document.querySelectorAll('.sae-mcq-opt, .sae-mcq-replay, .sae-mcq-jugnu, .sae-mcq-next, .sae-r9-skip, details.sae-mcq-coach > summary, .sae-r8-lang')).filter(vis).map((e) => Object.assign(R(e), { name: name(e) }));
    const dot = document.querySelector('.sae-sync');
    return { taps, dot: dot && vis(dot) ? R(dot) : null };
  });
  const ov = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
  return { holds: holds.map((h) => h.name), under_hold: mine.taps.filter((t) => holds.some((h) => ov(t, h))).map((t) => t.name), under_dot: mine.dot ? mine.taps.filter((t) => ov(t, mine.dot)).map((t) => t.name) : [], sync_dot: !!mine.dot };
}

const runs = {
  // CT253: the bank's longest served question, coach-led on a 360x640 phone, in every coach state
  async CT253(page, ctx) {
    const on = await M.run(page, ctx, { manual: true, embed: true, viewport: PHONE }, async (ph) => {
      // the coach's line on the practice story's step (the screen where it is drawn: see CT277), then the longest question
      await M.to(ph, M.atPassage, 'the practice story'); await L.sleep(600);
      const lineAt = (await M.geo(ph)).line;
      const v0 = await ph.view();
      const items = v0.task.items;
      const cp = (s) => Array.from(String(s)).length;
      const n = items.map((x, i) => [cp(x.prompt.text), i]).sort((a, b) => b[0] - a[0])[0][1];
      for (const end = Date.now() + 40000; Date.now() < end && (await M.dom(ph)).passage; await L.sleep(150));
      await M.readEnd(ph, 40000, 'practice'); await M.tapCard(ph, v0.practice.target_index);
      const v = await M.toQuestion(ph, n);
      const st = await scoredStates(ph, v.item);
      return { line: lineAt, longest: { n: n + 1, of: items.length, item: v.item.id, chars: cp(v.item.prompt.text) }, st };
    });
    const en = await M.run(page, ctx, { manual: true, embed: true, viewport: PHONE, lang: 'en' }, async (ph) => {
      await M.to(ph, M.atPassage, 'the practice story'); await L.sleep(600);
      const a = (await M.geo(ph)).line;
      for (const end = Date.now() + 40000; Date.now() < end && (await M.dom(ph)).passage; await L.sleep(150));
      await L.sleep(500);
      return { story_step: a, question: (await M.geo(ph)).line };
    });
    const base = on.st[0].g;
    on.st.forEach((s) => { s.bad = M.fitBad(s.g, { replay: true, hit: s.name !== 'fold open' }).concat(M.moved(base, s.g).map((m) => m + ' moved')); });
    const nx = on.st.find((s) => s.name === 'Next offered').g;
    const fd = on.st.find((s) => s.name === 'fold open').g;
    const ex = { longest: on.longest, states: slim(on.st), next: nx.next, replay: nx.replay, ur_line: on.line && on.line.text, en_line: en };
    L.expect(on.st.every((s) => !s.bad.length), 'not every coach state fits with the cards and the replay in place: ' + on.st.filter((s) => s.bad.length).map((s) => s.name + ': ' + s.bad.join(', ')).join(' | '), ex);
    L.expect(nx.next && nx.next.whole && nx.next.r.b <= nx.cards[0].r.y && Math.abs(nx.next.r.y - nx.replay.r.y) < nx.replay.r.h, 'the coach\'s Next is not in the row with the replay: ' + JSON.stringify([nx.next, nx.replay]), ex);
    L.expect(fd.fold.open && fd.fold.body && fd.fold.body.r.y < fd.cards[3].r.b, 'the open fold does not lie over the screen: ' + JSON.stringify(fd.fold), ex);
    L.expect(on.line && on.line.text === M.LINE.ur, 'the Urdu coach\'s line reads ' + JSON.stringify(on.line && on.line.text), ex);
    L.expect(en.story_step && en.story_step.text === M.LINE.en, 'the English coach\'s line reads ' + JSON.stringify(en.story_step && en.story_step.text), ex);
    const off = await X.offMcq(page, ctx);
    ex.off = off.page || off;
    L.expect(!off.error && off.page && off.page.screen && !off.page.screen.line_text && !off.page.screen.mcq_line, 'with sa_r28_mcq off a coach\'s MCQ line shows: ' + JSON.stringify(off).slice(0, 400), ex);
    return ex;
  },

  // CT256: the coach's Urdu answer list, every served set, open fold: ≥ 2 px of clear ink between lines; on screen
  async CT256(page, ctx) {
    const s = await coachSweep(page, ctx);
    L.expect(!s.error, 'the coach-led sweep could not run: ' + s.error);
    const rows = s.rows.map((r) => ({ item: r.item, lines: r.list_ink.lines, min_gap: r.list_ink.min_gap, gaps: r.list_ink.gaps, fold_body: r.open.fold.body, lh: r.list_lh }));
    const en = await M.run(page, ctx, { manual: true, embed: true, viewport: PHONE, lang: 'en' }, async (ph) => {
      const v = await M.to(ph, M.atScored(0), 'the first English question');
      await M.readEnd(ph, 40000, v.item.id);
      await M.openFold(ph); await L.sleep(450);
      return { lh: await P.T(ph).evaluate(() => getComputedStyle(document.querySelector('ol.sae-mcq-coach-opts li')).lineHeight), ink: await M.lineInk(ph, 'ol.sae-mcq-coach-opts') };
    });
    const ex = { sets: rows, en: { lh: en.lh, gaps: en.ink.gaps } };
    const bad = rows.filter((r) => r.min_gap == null || r.min_gap < 2);
    L.expect(!bad.length, 'answer-list lines closer than 2 px of ink: ' + bad.map((r) => r.item + ' ' + JSON.stringify(r.gaps)).join(' | '), ex);
    const off = rows.filter((r) => !r.fold_body || r.fold_body.r.b > 640 + 0.5 || r.fold_body.r.y < 0);
    L.expect(!off.length, 'the open fold leaves the screen: ' + off.map((r) => r.item).join(' '), ex);
    L.expect(en.lh !== rows[0].lh, 'the English list takes the Urdu list\'s line height (' + en.lh + ')', ex);
    return ex;
  },

  // CT257: every served question: descenders inside the card, ≤ 2 Urdu lines, ascenders of a one-line question inside,
  // the coach's line above the fold's box, four 56 px cards on screen, nothing scrolls
  async CT257(page, ctx) {
    const s = await coachSweep(page, ctx);
    L.expect(!s.error, 'the coach-led sweep could not run: ' + s.error);
    const rows = s.rows.map((r) => ({ item: r.item, lines: r.closed.q.lines, ink_below: r.q_ink.ink_below_box, ink_above: r.q_ink.ink_above_box, cards_h: r.closed.cards.map((c) => c.h), fit: M.fitBad(r.closed, { ring: false }), line: r.closed.line, fold_top: r.closed.fold && r.closed.fold.r.y }));
    const ex = { questions: rows };
    const bad = [];
    rows.forEach((r) => {
      if (r.ink_below > 0.5) bad.push(r.item + ': the last line\'s ink runs ' + r.ink_below + ' px below the card');
      if (r.lines > 2) bad.push(r.item + ': ' + r.lines + ' lines');
      if (r.lines === 1 && r.ink_above > 0.5) bad.push(r.item + ': a one-line question\'s ink runs ' + r.ink_above + ' px above the card');
      if (r.cards_h.some((h) => h < 55.5)) bad.push(r.item + ': cards ' + r.cards_h.join('/') + ' px tall');
      if (r.fit.length) bad.push(r.item + ': ' + r.fit.join(', '));
      if (!r.line) bad.push(r.item + ': no coach\'s line is drawn on the question screen (sa.css hides .sae-mcq-coach-line on an Urdu coach-led question screen; CT277: the folded title is the coach\'s visible line)');
      else if (r.line.r.b > r.fold_top + 0.5) bad.push(r.item + ': the coach\'s line ends ' + (r.line.r.b - r.fold_top) + ' px into the fold\'s box');
    });
    L.expect(!bad.length, bad.join(' | '), ex);
    return ex;
  },

  // CT258: the coach's Next is a dashed box with no fill, ≥ 48 px from the replay on a 360 px phone
  async CT258(page, ctx) {
    return M.run(page, ctx, { manual: true, embed: true, viewport: PHONE }, async (ph) => {
      const v = await M.to(ph, M.atScored(0), 'the first story question');
      await M.readEnd(ph, 40000, v.item.id);
      L.expect(await X.waitNext(ph, 40000), 'no Next offered', {});
      await L.sleep(200);
      const s = await P.T(ph).evaluate(() => {
        const st = (e) => { const cs = getComputedStyle(e); const r = e.getBoundingClientRect(); return { border: cs.borderTopStyle + ' ' + cs.borderTopWidth, bg: cs.backgroundColor, bgimg: cs.backgroundImage, radius: parseFloat(cs.borderTopLeftRadius), h: r.height, l: r.left, r: r.right, t: r.top }; };
        return { next: st(document.querySelector('.sae-mcq-next')), replay: st(document.querySelector('.sae-mcq-replay')) };
      });
      const alpha = (c) => { const m = c.match(/rgba?\(([^)]*)\)/); if (!m) return 1; const p = m[1].split(',').map(Number); return p.length > 3 ? p[3] : 1; };
      const gap = Math.max(s.next.l - s.replay.r, s.replay.l - s.next.r);
      const ex = { next: s.next, replay: s.replay, gap_px: r1(gap) };
      L.expect(/^dashed/.test(s.next.border) && alpha(s.next.bg) === 0 && s.next.bgimg === 'none', 'the coach\'s Next is not a dashed box with no fill: ' + JSON.stringify(s.next), ex);
      L.expect(s.replay.radius >= s.replay.h / 2 - 1 && s.next.radius < s.next.h / 2 - 1, 'the Next is drawn as a pill like the replay: ' + JSON.stringify(ex), ex);
      L.expect(gap >= 48, 'the Next stands ' + r1(gap) + ' px from the replay', ex);
      return ex;
    });
  },

  // CT266: no task title on the coach-led phone; every Urdu question whole; lowest ring ≥ 8 px up in every coach state;
  // the title in RDF auto and on a tablet; closing the fold by its label logs card null
  async CT266(page, ctx) {
    const s = await coachSweep(page, ctx);
    L.expect(!s.error, 'the coach-led sweep could not run: ' + s.error);
    const states = await M.run(page, ctx, { manual: true, embed: true, viewport: PHONE }, async (ph) => { const v = await M.toQuestion(ph, 0); return scoredStates(ph, v.item); });
    const auto = await autoSweep(page, ctx);
    const tablet = await M.run(page, ctx, { manual: true, embed: true, viewport: TABLET }, async (ph) => { const v = await M.to(ph, M.atScored(0), 'q1'); await M.readEnd(ph, 40000, v.item.id); return (await M.geo(ph)).title; });
    const ex = {
      titles_coach_phone: s.rows.map((r) => r.closed.title && r.closed.title.text).filter(Boolean),
      cut: s.rows.map((r) => ({ item: r.item, above: r.q_ink.ink_above_box, below: r.q_ink.ink_below_box })).filter((r) => r.above > 0.5 || r.below > 0.5),
      rings: states.map((x) => ({ name: x.name, room: r1(x.g.vh - Math.max.apply(null, x.g.cards.map((c) => c.ring_b))) })),
      auto_title: auto.rows && auto.rows[1] && auto.rows[1].open.title, tablet_title: tablet,
      summary_closes: s.closes.filter((c) => c.by === 'summary'),
    };
    L.expect(!ex.titles_coach_phone.length, 'the task title shows on the coach-led phone: ' + ex.titles_coach_phone.join(' | '), ex);
    L.expect(!ex.cut.length, 'an Urdu question is cut at its card\'s top or bottom: ' + JSON.stringify(ex.cut), ex);
    L.expect(ex.rings.every((x) => x.room >= 8), 'the lowest card\'s ring is under 8 px from the bottom: ' + JSON.stringify(ex.rings), ex);
    L.expect(!auto.error && ex.auto_title && ex.tablet_title, 'the task title is not shown in RDF auto / on a tablet: ' + JSON.stringify([ex.auto_title, ex.tablet_title, auto.error]), ex);
    L.expect(ex.summary_closes.length && ex.summary_closes.every((c) => c.card === null), 'closing the fold by its label does not log card null: ' + JSON.stringify(s.closes), ex);
    return ex;
  },

  // CT267: the coach's Urdu line on the coach-led phone question screen, every coach state: ≥ 2 px of ink between lines,
  // inside its box, 13 px, the lowest ring ≥ 8 px up; the English line likewise apart
  async CT267(page, ctx) {
    const lineInk = async (ph) => { const i = await visIdx(ph, '.sae-mcq-coach-line'); return i < 0 ? null : M.lineInk(ph, '.sae-mcq-coach-line', i); };
    const ur = await M.run(page, ctx, { manual: true, embed: true, viewport: PHONE }, async (ph) => { const v = await M.toQuestion(ph, 0); return scoredStates(ph, v.item, { ink: lineInk }); });
    const en = await M.run(page, ctx, { manual: true, embed: true, viewport: PHONE, lang: 'en' }, async (ph) => { const v = await M.toQuestion(ph, 0); return scoredStates(ph, v.item, { ink: lineInk, next: false }); });
    const rd = (st) => st.map((s) => ({ name: s.name, drawn: !!s.g.line, font: s.g.line && s.g.line.font, ink: s.ink && { lines: s.ink.lines, min_gap: s.ink.min_gap, below_box: s.ink.ink_below_box }, room: r1(s.g.vh - Math.max.apply(null, s.g.cards.map((c) => c.ring_b))) }));
    const ex = { ur: rd(ur), en: rd(en) };
    const bad = [];
    ex.ur.forEach((s) => {
      if (!s.drawn) { bad.push('ur ' + s.name + ': the coach\'s line is not drawn (sa.css hides it on an Urdu coach-led question screen; CT277: the folded title is the visible line)'); return; }
      if (s.font !== '13px') bad.push('ur ' + s.name + ': ' + s.font);
      if (s.ink && (s.ink.min_gap < 2 || s.ink.below_box > 0.5)) bad.push('ur ' + s.name + ': ' + JSON.stringify(s.ink));
      if (s.room < 8) bad.push('ur ' + s.name + ': ring ' + s.room + ' px from the bottom');
    });
    ex.en.forEach((s) => { if (s.ink && s.ink.lines > 1 && s.ink.min_gap < 2) bad.push('en ' + s.name + ': ' + JSON.stringify(s.ink)); });
    L.expect(!bad.length, bad.join(' | '), ex);
    return ex;
  },

  // CT273: the coach's Skip instructions in the practice question's top row on a phone, in every practice state
  async CT273(page, ctx) {
    return M.run(page, ctx, { manual: true, embed: true, viewport: PHONE, pred: (b) => b.ui.r9_skip_instructions === true }, async (ph) => {
      const { st, it } = await practiceStates(ph, { manual: true, stop: true });
      const q = st.filter((s) => s.name !== 'story');
      const usual = await P.T(ph).evaluate(() => { const b = document.createElement('button'); b.className = 'sae-btn sae-secondary is-coach sae-r9-skip'; b.style.position = 'absolute'; b.style.left = '-999px'; document.querySelector('.sae-screen').appendChild(b); const f = getComputedStyle(b).fontSize; b.remove(); return f; });
      const look = await P.T(ph).evaluate(() => { const s = document.querySelector('.sae-r9-skip'); const rg = document.createRange(); rg.selectNodeContents(s); const tops = {}; Array.from(rg.getClientRects()).forEach((r) => { if (r.width > 1) tops[Math.round(r.top)] = 1; }); return { lines: Object.keys(tops).length, font: getComputedStyle(s).fontSize, text: s.textContent }; });
      const bad = [];
      q.forEach((s) => {
        const g = s.g; const head = [g.jugnu, g.replay, g.skip];
        if (head.some((x) => !x || !x.whole || !x.hit)) bad.push(s.name + ': Jugnu / replay / Skip not whole and tappable: ' + JSON.stringify(head.map((x) => x && [x.whole, x.hit])));
        else {
          const mid = (x) => x.r.y + x.r.h / 2;
          if (Math.max(...head.map(mid)) - Math.min(...head.map(mid)) > 8) bad.push(s.name + ': not one row: ' + head.map((x) => r1(mid(x))).join('/'));
          if (Math.max(g.replay.r.x - g.skip.r.r, g.skip.r.x - g.replay.r.r) < 24) bad.push(s.name + ': the replay and the Skip ' + r1(Math.max(g.replay.r.x - g.skip.r.r, g.skip.r.x - g.replay.r.r)) + ' px apart');
          if (!M.same(g.skip.r, q[0].g.skip.r)) bad.push(s.name + ': the Skip moved');
          if (!(g.q.r.y > g.head.r.b) || !M.same(g.q.r, q[0].g.q.r) || M.moved(q[0].g, g).length) bad.push(s.name + ': the question / cards moved or touch the top row: ' + M.moved(q[0].g, g).join(', '));
        }
        if (g.chip) bad.push(s.name + ': the Practice label is still drawn');
      });
      if (look.lines !== 1 || look.font !== usual) bad.push('the Skip label: ' + JSON.stringify(look) + ' (usual ' + usual + ')');
      // fold open: a tap on the Skip only closes it; fold closed: it goes to the Ready screen and nothing more is read or lit
      await M.openFold(ph); await L.sleep(450);
      await M.tap(ph, '.sae-r9-skip'); await L.sleep(600);
      const afterOpen = { phase: (await ph.view()).phase, dom: await M.dom(ph) };
      const t = await M.tap(ph, '.sae-r9-skip');
      await ph.until((x) => x.phase !== 'practice', 'past the practice', 10000).catch(() => null);
      await L.sleep(2500);
      const after = { phase: (await ph.view()).phase, clips: (await M.au(ph)).filter((x) => x[1] === 'playing' && x[0] > t).map((x) => P.tail(x[2])), lit: (await M.mo(ph)).filter((m) => m[0] > t && /[SX]/.test(m[2])).length };
      const pk = [it.prompt.audio].concat(it.option_audio, it.passage && it.passage.audio ? [it.passage.audio] : []).map(P.tail);
      if (!(afterOpen.phase === 'practice' && afterOpen.dom.fold === 'closed')) bad.push('Skip with the fold open did more than close it: ' + JSON.stringify(afterOpen));
      if (after.phase !== 'ready' || after.clips.some((c) => pk.includes(c)) || after.lit) bad.push('Skip with the fold closed: ' + JSON.stringify(after));
      const ex = { states: q.map((s) => ({ name: s.name, skip: s.g.skip && s.g.skip.r, replay: s.g.replay && s.g.replay.r, chip: !!s.g.chip })), skip_label: look, usual_font: usual, fold_open_skip: afterOpen, skip: after };
      L.expect(!bad.length, bad.join(' | '), ex);
      return ex;
    });
  },

  // CT276: the practice fits a coach's phone in Urdu and English, with and without Skip instructions
  async CT276(page, ctx) {
    const one = (lang, rows, pred) => M.run(page, ctx, { manual: true, embed: true, viewport: PHONE, lang, rows, pred }, async (ph) => (await practiceStates(ph, { manual: true })).st);
    const check = (name, st) => {
      const bad = [];
      const story = st.find((s) => s.name === 'story');
      if (!story.g.passage || !story.g.passage.whole || story.g.page_scroll || story.g.scrollers.length) bad.push(name + ' story: not whole on its step / scrolls');
      const q = st.filter((s) => s.name !== 'story');
      const base = q[0].g;
      q.forEach((s) => {
        M.fitBad(s.g).forEach((b) => bad.push(name + ' ' + s.name + ': ' + b));
        if (!M.same(s.g.head.r, base.head.r)) bad.push(name + ' ' + s.name + ': the top row changed height ' + base.head.r.h + ' → ' + s.g.head.r.h);
        M.moved(base, s.g).filter((m) => m !== 'the replay').forEach((m) => bad.push(name + ' ' + s.name + ': ' + m + ' moved'));
        if (s.name === 'feedback shown' && (!s.g.fb || s.g.fb.r.y < Math.max(...s.g.cards.map((c) => c.r.b)) - 0.5 || s.g.fb.r.b > s.g.vh + 0.5)) bad.push(name + ' feedback: not on the screen under the cards: ' + JSON.stringify(s.g.fb));
        if (s.name === 'fold open' && (!s.g.fold.body || s.g.fold.body.r.b > s.g.vh + 0.5)) bad.push(name + ' fold open: leaves the screen');
      });
      return bad;
    };
    const urSkip = await one('ur', {}, (b) => b.ui.r9_skip_instructions === true);
    const enSkip = await one('en', {}, (b) => b.ui.r9_skip_instructions === true);
    const noSkip = { sa_r9_skip_instructions: null };
    const urNo = await one('ur', noSkip, (b) => !b.ui.r9_skip_instructions);
    const enNo = await one('en', noSkip, (b) => !b.ui.r9_skip_instructions);
    const bad = check('ur+Skip', urSkip).concat(check('en+Skip', enSkip), check('ur', urNo), check('en', enNo));
    const ex = { ur_skip: slim(urSkip), en_skip: slim(enSkip), ur: slim(urNo), en: slim(enNo) };
    L.expect(!bad.length, bad.join(' | '), ex);
    return ex;
  },

  // CT277: inside the coach page with a session syncing, Urdu, 360x640: the fold, its title, its body; the line above it
  async CT277(page, ctx) {
    // the page exactly as the coach page's frame opens it (embed=1), its session syncing (the page's own sync)
    const coach = await M.run(page, ctx, { manual: true, embed: true, viewport: PHONE }, async (ph) => {
      const o = { frames: [] };
      await M.to(ph, M.atPassage, 'the practice story'); await L.sleep(700);
      o.story = await M.geo(ph);
      o.sync = await P.T(ph).locator('.sae-sync').count();
      const look = async (name, it) => {
        const closed = await M.geo(ph);
        await M.openFold(ph); await L.sleep(450);
        const open = await M.geo(ph);
        const body = await P.T(ph).evaluate(() => { const b = document.querySelector('.sae-mcq-coach-body'); return { first: b.children[0].textContent, kids: Array.from(b.children).map((k) => k.tagName.toLowerCase() + (k.tagName === 'OL' ? ':' + k.children.length : '')) }; });
        const sum = await P.T(ph).evaluate(() => { const s = document.querySelector('details.sae-mcq-coach > summary'); const rg = document.createRange(); rg.selectNodeContents(s); const tops = {}; Array.from(rg.getClientRects()).forEach((r) => { if (r.width > 1) tops[Math.round(r.top)] = 1; }); return { lines: Object.keys(tops).length, over: s.scrollWidth - s.clientWidth }; });
        await M.openFold(ph); await L.sleep(450);
        o.frames.push({ name, q: it.prompt.text, closed: { summary: closed.fold.summary_text, sr: closed.fold.summary, line: closed.line }, open: { summary: open.fold.summary_text, sr: open.fold.summary, body: open.fold.body }, body, sum, vh: open.vh });
      };
      for (const end = Date.now() + 40000; Date.now() < end && (await M.dom(ph)).passage; await L.sleep(150));
      const pv = await ph.view();
      await M.readEnd(ph, 40000, 'practice');
      await look('practice', pv.practice);
      await M.tapCard(ph, pv.practice.target_index);
      const v = await M.to(ph, M.atScored(0), 'the first question');
      await M.readEnd(ph, 40000, v.item.id);
      await look('question 1', v.item);
      return o;
    });
    const aside = async (o) => M.run(page, ctx, Object.assign({ manual: true, embed: true }, o), async (ph) => { const v = await M.to(ph, M.atScored(0), 'q1'); await M.readEnd(ph, 40000, v.item.id); const g = await M.geo(ph); return { line: g.line, fold_top: g.fold && g.fold.r.y }; });
    const tablet = await aside({ viewport: TABLET });
    const en = await aside({ viewport: PHONE, lang: 'en' });
    const bad = [];
    const sl = coach.story.line;
    // above = drawn outside the fold, starting above its top with its middle above it (the line and the fold are drawn as
    // one joined card: sa.css gives the line a negative bottom margin and no bottom border, so the boxes meet by 1-6 px)
    const above = (l, top) => !!l && !l.in_fold && l.r.y < top && l.r.y + l.r.h / 2 < top;
    if (!sl || sl.text !== M.LINE.ur || !above(sl, coach.story.fold.r.y)) bad.push('the practice story\'s step: the coach\'s line is not above the fold: ' + JSON.stringify(sl));
    coach.frames.forEach((f) => {
      if (f.closed.summary !== M.FOLD_TITLE_UR || f.open.summary !== M.FOLD_TITLE_UR) bad.push(f.name + ': the folded title reads ' + JSON.stringify(f.closed.summary));
      if (f.sum.lines !== 1 || f.sum.over > 0 || f.closed.sr.y < 0 || f.closed.sr.b > f.vh) bad.push(f.name + ': the title is not whole: ' + JSON.stringify(f.sum));
      if (f.closed.line) bad.push(f.name + ': another coach\'s line shows beside the title');
      if (f.body.first !== f.q || JSON.stringify(f.body.kids) !== JSON.stringify(['p', 'ol:4'])) bad.push(f.name + ': the fold does not hold the question first, then the four answers: ' + JSON.stringify(f.body));
      if (!f.open.body || Math.abs(f.open.body.scroll_h - f.open.body.client_h) > 1 || f.open.body.r.b > f.vh + 0.5) bad.push(f.name + ': the open fold scrolls or leaves the screen: ' + JSON.stringify(f.open.body));
    });
    for (const [k, r] of [['tablet', tablet], ['English', en]]) if (!above(r.line, r.fold_top)) bad.push(k + ': the coach\'s line is not above the fold: ' + JSON.stringify(r));
    const ex = { story_line: sl, frames: coach.frames, sync_dot: coach.sync, tablet, en };
    L.expect(!bad.length, bad.join(' | '), ex);
    return { blocked: 'checked on the page as the coach page\'s frame opens it (embed=1, 360x640, Urdu): ' + JSON.stringify({ frames: coach.frames.map((f) => ({ name: f.name, title: f.closed.summary, title_lines: f.sum.lines, body: f.body.kids, scroll: f.open.body && f.open.body.scroll_h - f.open.body.client_h })), story_line_above_fold: true, tablet_en_line_above: true }) + '. Not driven: "inside the coach page, with a session syncing" — the coach page cannot be brought to the story questions on this lane: its offline prep fetches the battery through the service worker (past the lane\'s battery cut), so the whole RDF part before the questions (letter names, letter sounds, words, the story) must be driven first; its RDF parts need the visit\'s microphone check; and under load the portal crashes on its slow routes (bd-jlmzlt)', evidence: ex };
  },

  // CT278: inside the coach page with a session syncing, with or without the other language ready, and on the bare page
  async CT278(page, ctx) {
    const sweepIn = async (ph, name) => {
      const out = [];
      const add = async (s) => { const g = await M.geo(ph); out.push({ name: name + ' ' + s, bad: M.fitBad(g, { cue: true, hit: s !== 'fold open' }).concat(g.fb && s === 'feedback' && g.fb.r.b > g.vh + 0.5 ? ['the feedback leaves the screen'] : []), under: ph.target ? await underCoach(ph) : null, toggle: !!(await P.T(ph).locator('.sae-r8-lang').count()) }); };
      await M.to(ph, M.atPracticeQ, 'the practice');
      for (const end = Date.now() + 40000; Date.now() < end && (await M.dom(ph)).passage; await L.sleep(150));
      const pv = await ph.view();
      await L.sleep(400); await add('practice read');
      await M.readEnd(ph, 40000, 'practice'); await add('practice over');
      await M.tapCard(ph, [0, 1, 2, 3].find((k) => k !== pv.practice.target_index));
      for (const end = Date.now() + 4000; Date.now() < end; await L.sleep(100)) { const d = await M.dom(ph); if (d.fb && d.fb.trim()) break; }
      await add('feedback');
      await M.readEnd(ph, 40000, 'practice retry').catch(() => null);
      await M.tapCard(ph, pv.practice.target_index);
      const v = await M.to(ph, M.atScored(0), 'question 1');
      await L.sleep(400); await add('question read');
      await M.readEnd(ph, 40000, v.item.id); await add('answers over');
      await X.waitNext(ph, 40000); await add('Next offered');
      await M.openFold(ph); await L.sleep(450); await add('fold open');
      return out;
    };
    // the page as the coach page frames it (embed=1), with and without the other language ready (its battery not
    // reachable: the language toggle is then not drawn), and the bare page
    const withLang = await M.run(page, ctx, { manual: true, embed: true, viewport: PHONE }, (ph) => sweepIn(ph, 'embed, ur, other language ready'));
    const noLang = await M.run(page, ctx, { manual: true, embed: true, viewport: PHONE, blockOther: 'en' }, (ph) => sweepIn(ph, 'embed, ur, no other language'));
    const bareUr = await M.run(page, ctx, { manual: true, viewport: PHONE }, (ph) => sweepIn(ph, 'bare page, ur'));
    const bareEn = await M.run(page, ctx, { manual: true, viewport: PHONE, lang: 'en' }, (ph) => sweepIn(ph, 'bare page, en'));
    const all = withLang.concat(noLang, bareUr, bareEn);
    const bad = [];
    all.forEach((s) => { s.bad.forEach((b) => bad.push(s.name + ': ' + b)); if (s.under && (s.under.under_hold.length || s.under.under_dot.length)) bad.push(s.name + ': under the coach page\'s buttons ' + s.under.under_hold.join(',') + ' / the sync dot ' + s.under.under_dot.join(',')); });
    const ex = { states: all.map((s) => ({ name: s.name, bad: s.bad, toggle: s.toggle, holds: s.under && s.under.holds, sync_dot: s.under && s.under.sync_dot })) };
    L.expect(!bad.length, bad.join(' | '), ex);
    return { blocked: 'checked: ' + JSON.stringify(ex).slice(0, 2200) + '. Not driven: inside the coach page itself — "nothing the child or the coach taps lies under the coach page\'s own buttons or the sync dot" needs the coach page\'s hold row over its frame and a syncing session, and the coach page cannot be brought to the story questions on this lane (its offline prep fetches the battery through the service worker, past the lane\'s battery cut, so the whole RDF part before the questions must be driven; its RDF parts need the visit\'s microphone check; under load the portal crashes on its slow routes, bd-jlmzlt)' };
  },

  // CT284: RDF auto, a child alone: Next in the head row in a place held since the item opened; nothing moves; Urdu and English
  async CT284(page, ctx) {
    const pick = (lang) => M.run(page, ctx, { lang, viewport: PHONE, only: [P.PICK[lang]] }, async (ph) => {
      await P.advance(ph, P.isRunning(), 'the first letter-sound item', 150000);
      await L.sleep(800);
      const shape = () => P.T(ph).evaluate(() => {
        const R = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { x: +b.left.toFixed(1), y: +b.top.toFixed(1), w: +b.width.toFixed(1), h: +b.height.toFixed(1) }; };
        const head = document.querySelector('.sae-pick-head'); const nx = document.querySelector('.sae-pick-head .sa-next'); const slot = document.querySelector('.sae-pick-next-slot');
        return { head: R(head), next: R(nx), slot: R(slot), in_head: !!nx, foot_next: !!document.querySelector('.sae-foot .sa-next'), cards: Array.from(document.querySelectorAll('.sae-pick-cards .sae-opt')).map(R), replay: R(document.querySelector('.sae-pick-replay')), jugnu: R(document.querySelector('.sae-pick-head .sae-jugnu, .sae-pick-head [class*=jugnu]')) };
      });
      const before = await shape(); const g0 = await P.geo(ph);
      for (const end = Date.now() + 100000; Date.now() < end; await L.sleep(250)) if ((await ph.view()).offer_next) break;
      await L.sleep(300);
      const after = await shape(); const g1 = await P.geo(ph, { next: '.sae-pick-head .sa-next' });
      return { before, after, fit_before: P.fits(g0, 'open', true), fit_after: P.fits(g1, 'Next offered', true), next_hit: g1.next, cue: g1.cue };
    });
    const mcq = (lang) => M.run(page, ctx, { lang, viewport: PHONE }, async (ph) => {
      const v = await M.to(ph, M.atScored(0), 'the first story question');
      await M.readEnd(ph, 40000, v.item.id);
      const before = await M.geo(ph);
      await X.waitNext(ph, 100000); await L.sleep(300);
      const after = await M.geo(ph);
      const inHead = await P.T(ph).locator('.sae-mcq-head .sae-mcq-next').count();
      return { before, after, in_head: inHead };
    });
    const out = { pick_ur: await pick('ur'), pick_en: await pick('en'), mcq_ur: await mcq('ur'), mcq_en: await mcq('en') };
    const bad = [];
    for (const k of ['pick_ur', 'pick_en']) {
      const r = out[k];
      if (!r.after.in_head || r.after.foot_next) bad.push(k + ': Next is not in the head row');
      const ctr = (b) => b && [b.x + b.w / 2, b.y + b.h / 2];
      if (!r.before.slot || !r.after.next || Math.abs(ctr(r.before.slot)[0] - ctr(r.after.next)[0]) > 1.5 || Math.abs(ctr(r.before.slot)[1] - ctr(r.after.next)[1]) > 1.5) bad.push(k + ': Next is not where the place held for it was: ' + JSON.stringify([r.before.slot, r.after.next]));
      const mv = r.before.cards.map((c, i) => (M.same(c, r.after.cards[i]) ? null : 'card ' + (i + 1))).filter(Boolean).concat(M.same(r.before.replay, r.after.replay) ? [] : ['the replay'], M.same(r.before.head, r.after.head) ? [] : ['the head row'], r.before.jugnu && !M.same(r.before.jugnu, r.after.jugnu) ? ['Jugnu'] : []);
      if (mv.length) bad.push(k + ': moved when Next came: ' + mv.join(', '));
      if (r.fit_before || r.fit_after) bad.push(k + ': ' + [r.fit_before, r.fit_after].filter(Boolean).join('; '));
      if (!r.next_hit || !r.next_hit.whole || !r.next_hit.hit) bad.push(k + ': Next not tappable without scrolling');
    }
    for (const k of ['mcq_ur', 'mcq_en']) {
      const r = out[k];
      if (!r.in_head || !r.after.next || r.after.next.r.b > r.after.cards[0].r.y) bad.push(k + ': Next is not in the head row');
      if (!r.after.next || !r.after.next.whole || !r.after.next.hit) bad.push(k + ': Next not tappable');
      const mv = M.moved(r.before, r.after).concat(M.same(r.before.head.r, r.after.head.r) ? [] : ['the head row'], M.same(r.before.jugnu.r, r.after.jugnu.r) ? [] : ['Jugnu']);
      if (mv.length) bad.push(k + ': moved when Next came: ' + mv.join(', '));
      M.fitBad(r.after, { replay: true }).forEach((b) => bad.push(k + ': ' + b));
    }
    const ex = { pick_ur: { before: out.pick_ur.before.slot, next: out.pick_ur.after.next }, pick_en: { before: out.pick_en.before.slot, next: out.pick_en.after.next }, mcq_ur: { next: out.mcq_ur.after.next && out.mcq_ur.after.next.r, cards: out.mcq_ur.after.cards.map((c) => c.r.y) }, mcq_en: { next: out.mcq_en.after.next && out.mcq_en.after.next.r } };
    L.expect(!bad.length, bad.join(' | '), ex);
    return ex;
  },

  // CT291: RDF auto, Urdu, 360x640: a two-line question's ink inside its card while read, after, with Next; cards in reach
  async CT291(page, ctx) {
    const s = await autoSweep(page, ctx);
    L.expect(!s.error, 'the RDF auto sweep could not run: ' + s.error);
    const two = s.rows.filter((r) => r.n !== 'practice' && r.open.q.lines === 2);
    L.expect(two.length, 'no served Urdu question runs to two lines on the phone', { rows: s.rows.map((r) => [r.item, r.open.q.lines]) });
    const cases = [];
    two.forEach((r) => {
      cases.push({ item: r.item, state: 'answers over', g: r.open, ink: r.ink });
      if (r.next) cases.push({ item: r.item, state: 'Next offered', g: r.next.g, ink: r.next.ink });
      if (r.reading) cases.push({ item: r.item, state: 'being read', g: r.reading.g, ink: r.reading.ink });
    });
    const bad = [];
    cases.forEach((c) => {
      if (c.ink.ink_above_box > 0.5 || c.ink.ink_below_box > 0.5) bad.push(c.item + ' ' + c.state + ': ink outside its card (' + c.ink.ink_above_box + ' above, ' + c.ink.ink_below_box + ' below)');
      if (c.ink.all.bottom > c.g.cards[0].r.y) bad.push(c.item + ' ' + c.state + ': ink runs into the gap above answer 1');
      M.fitBad(c.g, { ring: false }).forEach((b) => bad.push(c.item + ' ' + c.state + ': ' + b));
    });
    // the rule is RDF auto, Urdu, phone only: coach-led, English and the tablet keep their own question size
    const coach = await coachSweep(page, ctx);
    const en = await M.run(page, ctx, { viewport: PHONE, lang: 'en' }, async (ph) => { const v = await M.to(ph, M.atScored(0), 'q1'); await M.readEnd(ph, 40000, v.item.id); return (await M.geo(ph)).q.font; });
    const tab = await M.run(page, ctx, { viewport: TABLET }, async (ph) => { const v = await M.to(ph, M.atScored(0), 'q1'); await M.readEnd(ph, 40000, v.item.id); return (await M.geo(ph)).q.font; });
    const autoFont = two[0].open.q.font;
    const others = { coach_led: coach.rows && coach.rows[1] && coach.rows[1].closed.q.font, english: en, tablet: tab };
    Object.entries(others).forEach(([k, f]) => { if (!f || f === autoFont) bad.push(k + ': the question takes the RDF auto phone rule (' + f + ')'); });
    const off = await X.offMcq(page, ctx);
    if (off.error || !off.page || off.page.screen.mcq_cards) bad.push('with sa_r28_mcq off the screen is not today\'s spoken question: ' + JSON.stringify(off).slice(0, 300));
    const ex = { cases: cases.map((c) => ({ item: c.item, state: c.state, ink: { above: c.ink.ink_above_box, below: c.ink.ink_below_box, bottom: c.ink.all.bottom }, card1_top: c.g.cards[0].r.y })), auto_font: autoFont, others };
    L.expect(!bad.length, bad.join(' | '), ex);
    return ex;
  },

  // CT295: a listed name or paired phrase never splits across two lines, coach-led (cards and fold) and RDF auto
  async CT295(page, ctx) {
    const c = await coachSweep(page, ctx); const a = await autoSweep(page, ctx);
    L.expect(!c.error && !a.error, 'a sweep could not run: ' + (c.error || a.error));
    const bad = [];
    const rows = [];
    for (const [mode, s] of [['coach-led', c], ['RDF auto', a]]) s.rows.forEach((r) => {
      if (!r.has_runs.length) return;
      rows.push({ mode, item: r.item, runs: r.has_runs, spans: r.nowrap.map((x) => x.where + ':' + x.text + ':' + x.lines) });
      r.has_runs.forEach((run) => { if (!r.nowrap.some((x) => x.text === run)) bad.push(mode + ' ' + r.item + ': «' + run + '» is not kept together'); });
      r.nowrap.filter((x) => x.lines > 1).forEach((x) => bad.push(mode + ' ' + r.item + ': «' + x.text + '» splits across ' + x.lines + ' lines (' + x.where + ')'));
    });
    L.expect(rows.length, 'no served Urdu question or answer holds a listed run', {});
    L.expect(!bad.length, bad.join(' | '), { rows });
    return { rows };
  },

  // CT296: a two-line Urdu question in RDF auto keeps its two lines apart, the answers, Next and the replay in reach
  async CT296(page, ctx) {
    const s = await autoSweep(page, ctx);
    L.expect(!s.error, 'the RDF auto sweep could not run: ' + s.error);
    const two = s.rows.filter((r) => r.n !== 'practice' && r.open.q.lines === 2);
    L.expect(two.length, 'no served Urdu question runs to two lines', {});
    const bad = []; const rows = [];
    two.forEach((r) => {
      [['answers over', r.open, r.ink], r.next ? ['Next offered', r.next.g, r.next.ink] : null, r.reading ? ['being read', r.reading.g, r.reading.ink] : null].filter(Boolean).forEach(([st, g, ink]) => {
        rows.push({ item: r.item, state: st, gap: ink.gaps[0], next: !!g.next });
        if (!(ink.gaps[0] > 0)) bad.push(r.item + ' ' + st + ': line 2\'s ink starts ' + ink.gaps[0] + ' px from line 1\'s');
        M.fitBad(g, { ring: false, replay: true }).forEach((b) => bad.push(r.item + ' ' + st + ': ' + b));
        if (st === 'Next offered' && (!g.next || !g.next.whole || !g.next.hit)) bad.push(r.item + ': the offered Next is not in reach');
      });
    });
    L.expect(!bad.length, bad.join(' | '), { rows });
    return { rows };
  },

  // CT299: the practice question in RDF auto on an Urdu phone fits like the scored ones
  async CT299(page, ctx) {
    const s = await autoSweep(page, ctx);
    L.expect(!s.error, 'the RDF auto sweep could not run: ' + s.error);
    const p = s.rows.find((r) => r.n === 'practice');
    const bad = [];
    const cases = [['being read', p.reading.g, p.reading.ink], ['answers over', p.open, p.ink], ['feedback shown', p.feedback, null]];
    cases.forEach(([st, g, ink]) => {
      M.fitBad(g, { replay: true }).forEach((b) => bad.push(st + ': ' + b));
      for (let i = 1; i < g.cards.length; i++) if (g.cards[i].r.y < g.cards[i - 1].r.b) bad.push(st + ': cards ' + i + ' and ' + (i + 1) + ' overlap');
      if (ink && (ink.ink_above_box > 0.5 || ink.ink_below_box > 0.5 || ink.all.bottom > g.cards[0].r.y)) bad.push(st + ': the question\'s ink leaves its card');
      if (ink && ink.lines === 2 && !(ink.gaps[0] > 0)) bad.push(st + ': the two lines draw into each other (' + ink.gaps[0] + ')');
    });
    if (!p.feedback.fb || p.feedback.fb.r.b > p.feedback.vh + 0.5) bad.push('the feedback line is not on the screen');
    const ex = { item: p.item, lines: p.open.q.lines, states: cases.map(([st, g, ink]) => ({ st, cards: g.cards.map((c) => c.r.y), ink: ink && { above: ink.ink_above_box, below: ink.ink_below_box, gaps: ink.gaps } })) };
    L.expect(!bad.length, bad.join(' | '), ex);
    return ex;
  },
};

const order = { CT256: 40, CT257: 41, CT266: 42, CT295: 43, CT291: 44, CT296: 45, CT299: 46, CT253: 47, CT258: 48, CT267: 49, CT273: 50, CT277: 52, CT278: 53, CT284: 54, CT276: 80 };
module.exports = { runs, order };
