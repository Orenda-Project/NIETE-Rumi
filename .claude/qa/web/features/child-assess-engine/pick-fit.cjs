// child-assess-engine/pick-fit — the letter-sound picker on a 360×640 phone (and an 800×1280 tablet): nothing scrolls,
// every card / the replay / Next / the fold whole and hit-testable (document.elementFromPoint at the centre), nothing moves
// between states, each letter's ink inside its card and the coach's line whole (the unit tests' ink-row method: pixels
// dark with the text drawn and not dark with it hidden, at DPR 2) — bd-q8wt5e.41.3. Helpers: _pick-lib.cjs. Headless
// Chromium draws Nastaliq with the page's own web font (/wq/fonts); a phone's renderer may differ by a pixel.
'use strict';
const L = require('./lib.cjs');
const P = require('./_pick-lib.cjs');

const UR_LAYOUT = { sa_ur_fit: true, sa_r8_layout: true, sa_r10_urdu_fit: true };
const layoutPred = (b) => b.ui.ur_fit === true && b.ui.r8_layout === true && !b.ui.r9_skip_instructions && !b.ui.back_button;
const skipRows = Object.assign({}, UR_LAYOUT, { sa_r9_skip_instructions: true });
const skipPred = (b) => b.ui.ur_fit === true && b.ui.r9_skip_instructions === true;
const tierPred = (b) => b.ui.back_button === true && b.ui.r28_mcq === true && b.ui.r9_skip_instructions === true && b.ui.ur_fit === true;
async function afterSound(ph, it, since) { const pl = await P.played(ph, it, since); await P.untilT(ph, pl.e + 200); return pl; }
const HEAD = { head: '.sae-pick-head', head_replay: '.sae-pick-head .sae-replay', jugnu: '.sae-pick-head .sae-jugnu, .sae-pick-head [class*="jugnu"]', chip: '.sae-pick-head .sae-chip', skip: '.sae-pick-head .sae-r9-skip', fb: '.sae-pick-head .sae-fb.sa-feedback', next: '.sae-pick-next', fold: 'details.sae-pick-coach > summary', coach_line: '.sae-pick-coach-line', item_next: '.sae-pick-head .sa-next' };
const foldToggle = async (ph) => { await P.openFold(ph); await L.sleep(350); };

/** the practice screens coach-led: P1 modelled with Next (fold closed/open), P2 wrong/try again, retry, right (fold closed/open) */
async function practiceStates(ph, { skip } = {}) {
  const st = {};
  const extra = () => P.T(ph).evaluate(() => {
    const e = document.querySelector('.sae-fb.sa-feedback');
    const fb = !e ? null : (() => { const b = e.getBoundingClientRect(); return { inside: b.left >= -0.5 && b.right <= innerWidth + 0.5 && b.top >= -0.5 && b.bottom <= innerHeight + 0.5, clip_x: e.scrollWidth - e.clientWidth, clip_y: e.scrollHeight - e.clientHeight, in_head: !!e.closest('.sae-pick-head') }; })();
    const k = document.querySelector('.sae-pick-head .sae-r9-skip');
    let skip = null;
    if (k) {
      const r = document.createRange(); r.selectNodeContents(k);
      const tops = new Set(Array.from(r.getClientRects()).filter((x) => x.width > 0).map((x) => Math.round(x.top)));
      const cs = getComputedStyle(k);
      skip = { lines: tops.size, font: cs.fontSize, clip: k.scrollWidth > k.clientWidth + 1 || k.scrollHeight > k.clientHeight + 1 };
    }
    return { fb, skip };
  });
  const take = async (name, foldToo) => {
    st[name] = await P.geo(ph, HEAD);
    st[name].fold_text = (await P.foldOf(ph) || {}).text || null;
    const x = await extra(); st[name].fb_whole = x.fb; st[name].skip_info = x.skip;
    if (foldToo) {
      await P.openFold(ph); await L.sleep(120);
      st[name + '+fold'] = await P.geo(ph, HEAD);
      st[name + '+fold'].fold_text = (await P.foldOf(ph) || {}).text || null;
      const y = await extra(); st[name + '+fold'].fb_whole = y.fb; st[name + '+fold'].skip_info = y.skip;
      await foldToggle(ph);
    }
  };
  const v1 = await P.advance(ph, P.atPractice('example'), 'P1');
  await P.T(ph).locator('.sae-pick-next').first().waitFor({ state: 'visible', timeout: 20000 });
  await L.sleep(200);
  await take('P1 modelled, Next', true);
  await P.T(ph).locator('.sae-pick-next').first().click();
  await ph.until((x) => x.practice && x.practice.role === 'practice', 'P2');
  const p2 = (await ph.view()).practice;
  await afterSound(ph, p2);
  await take('P2 heard', true);
  await P.tapCard(ph, P.wrongOf(p2, 0));
  await L.sleep(120);
  await take('P2 try again', true);
  await P.T(ph).waitForFunction(() => !document.querySelector('.sae-fb.sa-feedback') && Array.from(document.querySelectorAll('.sae-pick-cards .sae-opt')).every((b) => !b.disabled), null, { timeout: 15000 });
  await L.sleep(500);
  await take('P2 retry', true);
  await P.tapCard(ph, p2.target);
  await L.sleep(120);
  await take('P2 right', false);
  return { st, p1: v1.practice, p2 };
}
function checkStates(st, { cardsMoveOk } = {}) {
  const bad = [];
  for (const [k, g] of Object.entries(st)) {
    const f = P.fits(g, k, !/^P1/.test(k));
    if (f) bad.push(f);
    if (g.cue.length) bad.push(k + ': a scroll cue is drawn');
  }
  const ks = Object.keys(st);
  const ref = st[ks[0]];
  // the cards never move within a screen's states (the modelled example P1 and the try P2 are two screens); the head
  // replay never moves at all
  for (const k of ks.slice(1)) {
    const same = ks.find((x) => x.split(' ')[0] === k.split(' ')[0]);
    const r0 = st[same];
    if (same !== k) st[k].cards.forEach((c, i) => { if (!P.sameR(c.lr, r0.cards[i] && r0.cards[i].lr)) bad.push(k + ': card ' + (i + 1) + ' moved ' + JSON.stringify([r0.cards[i] && r0.cards[i].lr, c.lr])); });
    if (ref.head_replay && st[k].head_replay && !P.sameR(ref.head_replay.r, st[k].head_replay.r)) bad.push(k + ': the head replay moved');
  }
  const p2 = ks.filter((k) => /^P2/.test(k));
  for (const k of p2.slice(1)) if (st[p2[0]].replay && st[k].replay && !P.sameR(st[p2[0]].replay.r, st[k].replay.r)) bad.push(k + ': the replay pill moved');
  return bad;
}
const brief = (st) => Object.fromEntries(Object.entries(st).map(([k, g]) => [k, { scroll: g.page_scroll, scrollers: g.scrollers.length, cards_hit: g.cards.filter((c) => c.hit && c.whole).length, replay: g.replay && g.replay.hit, fb: g.fb ? g.fb.whole : null }]));

let practiceBase = null; // CT270's measurements without the Skip (CT271 compares against them)

const runs = {
  // coach-led, 360×640, Urdu layout switches: playing, played, chosen, Next offered, fold open — five cards and the big
  // sound button whole without scrolling and never moving; every letter's ink inside its card
  async CT262(page, ctx) {
    return P.pickRun(page, ctx, { manual: true, rows: UR_LAYOUT, pred: layoutPred }, async (ph) => {
      const st = {};
      await P.advance(ph, P.isRunning(), 'item 1');
      const it = (await ph.view()).item;
      await P.heard(ph, 'playing', P.tail(it.prompt_audio), 0, 10000);
      st.playing = await P.geo(ph, HEAD);
      const pl = await afterSound(ph, it);
      st.played = await P.geo(ph, HEAD);
      const ink1 = await P.inkOf(ph);
      await P.tapCard(ph, it.target);
      st.chosen = await P.geo(ph, HEAD);
      st.chosen.pressed = await P.T(ph).locator('.sae-pick-cards .sae-opt.is-pressed').count();
      await P.nextItem(ph, it.id);
      const it2 = (await ph.view()).item;
      await afterSound(ph, it2);
      const ink2 = await P.inkOf(ph);
      await ph.until((x) => x.offer_next, 'Next offered', 40000);
      st['Next offered'] = await P.geo(ph, HEAD);
      await P.openFold(ph); await L.sleep(150);
      st['fold open'] = await P.geo(ph, HEAD);
      const bad = checkStates(st);
      if (!st.chosen.pressed) bad.push('chosen: no card pressed when measured');
      if (!st['Next offered'].item_next || !st['Next offered'].item_next.hit) bad.push('Next offered: Next not hit-testable');
      const inkBad = ink1.concat(ink2).filter((x) => !x.inside);
      if (inkBad.length) bad.push('ink outside its card: ' + JSON.stringify(inkBad));
      L.expect(!bad.length, bad.join(' | '));
      return { states: brief(st), ink: { item1: ink1.map((x) => [x.letter, x.room]), item2: ink2.map((x) => [x.letter, x.room]) }, sound_ms: pl.e - pl.s, screenshot: await P.shot(ph, 'CT262-fold-open') };
    }).then((r) => r, (e) => { throw e; });
  },

  // coach-led, 360×640: the coach's line — lines do not run into each other (≥ 2 px of ink between), the last line whole
  // inside its box and never under the fold
  async CT265(page, ctx) {
    return P.pickRun(page, ctx, { manual: true, rows: UR_LAYOUT, pred: layoutPred }, async (ph) => {
      const out = {};
      await P.advance(ph, P.atPractice('practice'), 'P2');
      await L.sleep(600);
      out.P2 = await P.coachLineInk(ph);
      await P.advance(ph, P.isRunning(), 'item 1');
      const it = (await ph.view()).item;
      await afterSound(ph, it);
      out.item = await P.coachLineInk(ph);
      const bad = [];
      for (const [k, c] of Object.entries(out)) {
        if (!c) { bad.push(k + ': no coach\'s line'); continue; }
        if (!c.same_layout) bad.push(k + ': measuring changed the line\'s layout');
        if (c.lines > 1 && !(c.min_gap >= 2)) bad.push(k + ': lines run into each other (gaps ' + JSON.stringify(c.gaps) + ')');
        if (c.below_clip_px !== 0) bad.push(k + ': the last line runs ' + c.below_clip_px + ' px out of its box');
        if (c.below_fold_top_px !== 0) bad.push(k + ': the last line runs ' + c.below_fold_top_px + ' px under the fold');
      }
      L.expect(!bad.length, bad.join(' | ') + ' ' + JSON.stringify(out));
      return Object.fromEntries(Object.entries(out).map(([k, c]) => [k, { lines: c.lines, gaps: c.gaps, below_clip_px: c.below_clip_px, below_fold_top_px: c.below_fold_top_px }]));
    });
  },

  // coach-led, 360×640: every practice screen (P1 modelled with Next; P2 wrong / try again / retry / answered; fold open
  // and closed): no scroll, five cards tappable, the replay still; the feedback line whole; the fold shows sound → letter
  async CT270(page, ctx) {
    return P.pickRun(page, ctx, { manual: true, rows: UR_LAYOUT, pred: layoutPred }, async (ph) => {
      const { st, p1, p2 } = await practiceStates(ph);
      const bad = checkStates(st);
      for (const k of ['P2 try again', 'P2 try again+fold', 'P2 right']) {
        const f = st[k].fb_whole;
        if (!f || !f.inside || f.clip_x > 0 || f.clip_y > 0 || !f.in_head) bad.push(k + ': the feedback line is not whole in the head row: ' + JSON.stringify(f));
      }
      for (const [k, g] of Object.entries(st)) if (/\+fold/.test(k)) {
        const p = /^P1/.test(k) ? p1 : p2;
        if (!g.fold_text || g.fold_text.indexOf(p.prompt_text + ' → ' + p.target) < 0) bad.push(k + ': the open fold does not show the sound and its letter: ' + g.fold_text);
      }
      L.expect(!bad.length, bad.join(' | '));
      practiceBase = st;
      return { states: brief(st), screenshot: await P.shot(ph, 'CT270-try-again') };
    });
  },

  // + the coach's Skip instructions: the Skip on one line at its usual size, in one place in the head row on every practice
  // screen without feedback; Jugnu, the label and the Skip whole and tappable; the cards, replay, Next and fold where they
  // are without the Skip
  async CT271(page, ctx) {
    if (!practiceBase) {
      practiceBase = await P.pickRun(page, ctx, { manual: true, rows: UR_LAYOUT, pred: layoutPred }, async (ph) => (await practiceStates(ph)).st);
    }
    return P.pickRun(page, ctx, { manual: true, rows: skipRows, pred: skipPred }, async (ph) => {
      // the Skip's usual size: as drawn on the instruction screen
      await P.advance(ph, (x) => x.phase === 'instruction', 'the coach screen');
      await L.sleep(500);
      const usual = await P.T(ph).evaluate(() => { const e = document.querySelector('.sae-r9-skip'); if (!e) return null; const b = e.getBoundingClientRect(); const cs = getComputedStyle(e); return { h: b.height, font: cs.fontSize, minH: cs.minHeight }; });
      const { st } = await practiceStates(ph, { skip: true });
      const bad = checkStates(st);
      const noFb = Object.keys(st).filter((k) => !/try again|right/.test(k));
      const skip0 = st[noFb[0]].skip;
      const lines = await P.T(ph).evaluate(() => null);
      for (const k of noFb) {
        const g = st[k];
        if (!g.skip || !g.skip.whole || !g.skip.hit) bad.push(k + ': the Skip is not whole and tappable: ' + JSON.stringify(g.skip));
        // its place in the head row (left, size, offset from the row's top): one on every screen; the row itself moves only
        // with the body's re-centring between the example and the try, as the cards do (unit test A8's rule)
        else if (Math.abs(g.skip.r.x - skip0.r.x) > 1 || Math.abs(g.skip.r.w - skip0.r.w) > 1 || Math.abs(g.skip.r.h - skip0.r.h) > 1 || Math.abs((g.skip.r.y - g.head.r.y) - (skip0.r.y - st[noFb[0]].head.r.y)) > 1) bad.push(k + ': the Skip is not in the same place in the head row ' + JSON.stringify([skip0.r, g.skip.r]));
        if (!g.skip_info || g.skip_info.lines !== 1 || g.skip_info.clip || (usual && g.skip_info.font !== usual.font)) bad.push(k + ': the Skip is not on one line at its usual size: ' + JSON.stringify({ info: g.skip_info, usual }));
        if (!g.jugnu || !g.jugnu.whole || !g.jugnu.hit) bad.push(k + ': Jugnu not whole/tappable');
        if (!g.chip || !g.chip.whole || !g.chip.hit) bad.push(k + ': the practice label not whole/tappable');
        const base = practiceBase[k];
        if (base) {
          base.cards.forEach((c, i) => { if (!P.sameR(c.lr, g.cards[i] && g.cards[i].lr)) bad.push(k + ': card ' + (i + 1) + ' is not where it is without the Skip'); });
          for (const x of ['replay', 'next', 'fold']) if ((base[x] || g[x]) && !(base[x] && g[x] && P.sameR(base[x].r, g[x].r))) bad.push(k + ': the ' + x + ' is not where it is without the Skip ' + JSON.stringify([base[x] && base[x].r, g[x] && g[x].r]));
        }
      }
      // one line, the usual size
      const one = await P.T(ph).evaluate(() => { const e = document.querySelector('.sae-r9-skip'); return null; });
      if (usual && skip0 && Math.abs(usual.h - skip0.r.h) > 1) bad.push('the Skip is not its usual size: ' + usual.h + ' vs ' + skip0.r.h);
      L.expect(!bad.length, bad.join(' | '));
      return { usual_skip: usual, skip_rect: skip0.r, states: brief(st), screenshot: await P.shot(ph, 'CT271') };
    });
  },

  // + Skip: a wrong tap on the practice: the try-again line whole beside Jugnu in the label's place, no Skip; the item again:
  // the label and the Skip back in the same place; the tablet at the same moment: five cards on screen, nothing scrolls
  async CT272(page, ctx) {
    const phone = await P.pickRun(page, ctx, { manual: true, rows: skipRows, pred: skipPred }, async (ph) => {
      await P.advance(ph, P.atPractice('practice'), 'P2');
      const p2 = (await ph.view()).practice;
      await afterSound(ph, p2);
      const before = await P.geo(ph, HEAD);
      await P.tapCard(ph, P.wrongOf(p2));
      await L.sleep(150);
      const during = await P.geo(ph, HEAD);
      const fbW = await P.T(ph).evaluate(() => { const e = document.querySelector('.sae-pick-head .sae-fb.sa-feedback'); if (!e) return null; const b = e.getBoundingClientRect(); return { inside: b.left >= -0.5 && b.right <= innerWidth + 0.5, clip_x: e.scrollWidth - e.clientWidth, clip_y: e.scrollHeight - e.clientHeight }; });
      await P.T(ph).waitForFunction(() => !document.querySelector('.sae-fb.sa-feedback') && Array.from(document.querySelectorAll('.sae-pick-cards .sae-opt')).every((b) => !b.disabled), null, { timeout: 15000 });
      await L.sleep(300);
      const again = await P.geo(ph, HEAD);
      const bad = [];
      if (!during.fb || !during.fb.whole || !fbW || fbW.clip_x > 0 || fbW.clip_y > 0) bad.push('the try-again line is not whole in the head row: ' + JSON.stringify({ fb: during.fb, fbW }));
      if (during.chip || during.skip) bad.push('the label or the Skip still drawn beside the try-again line');
      if (!before.skip || !again.skip || !P.sameR(before.skip.r, again.skip.r) || !before.chip || !again.chip || !P.sameR(before.chip.r, again.chip.r)) bad.push('the label and the Skip did not come back in the same place: ' + JSON.stringify({ before: [before.chip, before.skip], again: [again.chip, again.skip] }));
      const f = P.fits(during, 'try again'); if (f) bad.push(f);
      L.expect(!bad.length, bad.join(' | '));
      return { before: { chip: before.chip.r, skip: before.skip.r }, during: { fb: during.fb.r }, again: { chip: again.chip.r, skip: again.skip.r } };
    });
    const tablet = await P.pickRun(page, ctx, { manual: true, rows: skipRows, pred: skipPred, phone: { viewport: { width: 800, height: 1280 } } }, async (ph) => {
      await P.advance(ph, P.atPractice('practice'), 'P2');
      const p2 = (await ph.view()).practice;
      await afterSound(ph, p2);
      await P.tapCard(ph, P.wrongOf(p2));
      await L.sleep(150);
      const g = await P.geo(ph, HEAD);
      const fbShown = await P.T(ph).locator('.sae-fb.sa-feedback').count();
      const f = P.fits(g, 'tablet, try again');
      L.expect(!f && fbShown, (f || 'no try-again line on the tablet'));
      return { cards_hit: g.cards.filter((c) => c.hit).length, scroll: g.page_scroll };
    });
    return { phone, tablet };
  },

  // the tier's whole switch set + both r28 switches: the second letter item and the second story question have no Back;
  // all five cards and the replay tappable without scrolling on items 1-10, coach-led and RDF auto; other tasks keep Back
  async CT281(page, ctx) {
    const rows = Object.assign({}, P.TIER);
    const items = async (manual) => P.pickRun(page, ctx, { manual, rows, pred: tierPred, embed: true }, async (ph, t) => {
      await P.advance(ph, P.isRunning(), 'item 1');
      const out = [];
      for (let k = 0; k < t.items.length; k++) {
        const v = await ph.view();
        if (v.phase !== 'running') break;
        const it = v.item;
        await afterSound(ph, it);
        const g = await P.geo(ph);
        const back = await P.T(ph).locator('.sae-back-item').count();
        const f = P.fits(g, (manual ? 'coach-led' : 'RDF auto') + ' item ' + (k + 1));
        out.push({ item: k + 1, back, fit: f });
        await P.tapCard(ph, it.target);
        await P.nextItem(ph, it.id);
      }
      return out;
    });
    const coach = await items(true);
    const auto = await items(false);
    const bad = coach.concat(auto).filter((x) => x.back || x.fit).map((x) => x.fit || ('item ' + x.item + ': a Back is drawn'));
    L.expect(coach.length === 10 && auto.length === 10, 'not ten items reached: ' + coach.length + ' / ' + auto.length);
    L.expect(!bad.length, bad.join(' | '));
    // another task keeps its Back (the maths tap's second item)
    const other = await P.pickRun(page, ctx, { manual: true, rows, pred: tierPred, embed: true, only: ['ma.discrimination2'] }, async (ph) => {
      await P.advance(ph, (x) => x.phase === 'running', 'the maths items');
      const it = (await ph.view()).item;
      await L.sleep(800);
      await P.T(ph).locator('.sae-opt:visible').first().click();
      await P.nextItem(ph, it.id);
      await L.sleep(500);
      return { back_on_second: await P.T(ph).locator('.sae-back-item:visible').count() };
    });
    L.expect(other.back_on_second === 1, 'the maths tap task lost its Back on its second item: ' + JSON.stringify(other));
    // the spoken MCQ alone: its second question (if the engine asks it with no story read before it)
    const mcq = await P.pickRun(page, ctx, { manual: true, rows, pred: tierPred, embed: true, only: ['ur.story_mcq_w3'] }, async (ph) => {
      const v = await P.advance(ph, (x) => /^(running|task_end|battery_end)$/.test(x.phase), 'the story questions', 180000);
      if (v.phase !== 'running') return { reached: v.phase, result: (await ph.results()).map((r) => ({ task: r.task_id, stop: r.stop_reason })) };
      const q1 = v.item;
      for (let end = Date.now() + 90000; Date.now() < end; await L.sleep(700)) {
        const x = await ph.view();
        if (x.phase !== 'running' || x.item.id !== q1.id) break;
        await P.T(ph).evaluate(() => { const c = document.querySelectorAll('.sae-mcq-opt'); if (c.length && !document.querySelector('.sae-mcq-opt.is-pressed, .sae-mcq-opt.is-chosen')) c[0].click(); });
        await P.T(ph).locator('.sae-mcq-next:visible, .sa-next:visible').first().click({ timeout: 300 }).catch(() => {});
      }
      const x = await ph.view();
      if (x.phase !== 'running') return { reached: x.phase };
      await L.sleep(1500);
      return { reached: 'question 2', item: x.item.id, back: await P.T(ph).locator('.sae-back-item').count() };
    });
    L.expect(!(mcq.reached === 'question 2' && mcq.back), 'a Back is drawn on the second story question: ' + JSON.stringify(mcq));
    // both switches off: the task in the picker's place is the read-aloud letter sounds; its second cell keeps the Back.
    // The child's voice is the phone's fake microphone (lib.cjs speech.wav, a voiced tone at speaking level): the page
    // only has to hear a voice to move on (nothing is scored on the phone).
    const offRows = Object.assign({}, rows, { sa_r28_letter_pick: null, sa_r28_mcq: null });
    const offPred = (b) => b.ui.back_button === true && !b.ui.r28_letter_pick && !b.ui.r28_mcq && b.tasks.some((t) => t.id === 'ur.letter_sounds5');
    const off = await L.withSwitches(ctx, offRows, offPred, async () => {
      const one = (manual) => P.phone(page, ctx, { micOk: true }, async (ph) => {
        await ph.open({ only: ['ur.letter_sounds5'], block: manual ? 'rdf_manual' : 'rdf_auto', embed: true });
        // its practice (the example, then the child's try, heard through the fake microphone) goes on with the screen's Next
        for (const end = Date.now() + 150000; ;) {
          const v0 = await ph.view();
          if (v0.phase === 'running') break;
          if (Date.now() > end) throw new Error('the read-aloud letter sounds did not start: phase ' + v0.phase + (v0.practice ? ' ' + v0.practice.id : ''));
          if (v0.phase === 'practice') { await P.T(ph).locator('.sae-screen button.sa-next:enabled').first().click({ timeout: 1000 }).catch(() => {}); await L.sleep(800); continue; }
          await P.advance(ph, (x) => x.phase !== v0.phase, 'the read-aloud letter sounds', 20000).catch(() => {});
        }
        const first = { cell: (await ph.view()).cell_index, back: await P.T(ph).locator('.sae-back-item:visible').count() };
        let v = null;
        for (const end = Date.now() + 90000; Date.now() < end; await L.sleep(700)) {
          v = await ph.view();
          if (v.phase !== 'running' || v.cell_index > 0) break;
          await P.T(ph).locator('.sae-screen .sae-foot button:enabled, .sae-screen button.sa-next:enabled').last().click({ timeout: 500 }).catch(() => {});
        }
        await L.sleep(800);
        return { first, second: { phase: v.phase, cell: v.cell_index, back: await P.T(ph).locator('.sae-back-item:visible').count() } };
      });
      return { coach_led: await one(true), rdf_auto: await one(false) };
    }, { ms: 200000 });
    L.expect(['coach_led', 'rdf_auto'].every((k) => off[k].second.cell > 0), 'with both switches off the read-aloud letter sounds did not reach a second cell: ' + JSON.stringify(off));
    L.expect(['coach_led', 'rdf_auto'].every((k) => off[k].second.back === 1 && off[k].first.back === 0), 'with both switches off the Back is not drawn as before (none on the first cell, one from the second): ' + JSON.stringify(off));
    if (mcq.reached === 'question 2' && !mcq.back) return { coach_led: coach, rdf_auto: auto, maths: other, mcq, switches_off: off };
    return { blocked: 'checked: under the tier\'s served switch set (dashboard/tests/fixtures/sa-served-ui.sandbox.json, sa_back_button and both r28 switches on), embed, 360×640: no Back on any of the 10 letter-sound items, coach-led and RDF auto; all five cards and the replay pill whole and hit-testable at their centre with no scroll on every item; the maths tap task keeps its Back on its second item. ' + (mcq.reached === 'question 2' && !mcq.back ? 'The second story question (the spoken MCQ alone) has no Back. ' : '') + 'Not driven: ' + (mcq.reached === 'question 2' && !mcq.back ? '' : 'the second story question (reached: ' + JSON.stringify(mcq) + '; the MCQ follows the read-aloud story, which needs a voice reading the passage) and ') + ' (with both switches off the Back is drawn as before on the read-aloud letter sounds\' second cell, coach-led and RDF auto: driven)', evidence: { coach_led: coach, rdf_auto: auto, maths: other, mcq, switches_off: off } };
  },

  // the tier's whole switch set + sa_r28_check_fit: the Urdu sound check in the coach page's frame on a 360×640 phone — both
  // pictures, the replay and "I can't hear" whole and tappable, no scroll cue; OFF as today; English and tablet unchanged
  async CT282(page, ctx) {
    const measure = (ph) => P.T(ph).evaluate(() => {
      const rect = (e) => { const b = e.getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) }; };
      const ok = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); const a = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return { r: rect(e), whole: b.top >= -0.5 && b.bottom <= innerHeight + 0.5 && b.left >= -0.5 && b.right <= innerWidth + 0.5, hit: !!a && (a === e || e.contains(a)) }; };
      const se = document.scrollingElement;
      const scrollers = Array.from(document.querySelectorAll('body *')).filter((e) => { const cs = getComputedStyle(e); return /(auto|scroll)/.test(cs.overflowY) && e.scrollHeight > e.clientHeight + 1; }).map((e) => e.className);
      const pics = Array.from(document.querySelectorAll('.sae-check .sae-pic')).map(ok);
      return { vw: innerWidth, vh: innerHeight, page_scroll: se.scrollHeight - se.clientHeight, scrollers, pics, replay: ok(document.querySelector('.sae-check .sae-replay')), cant_hear: ok(document.querySelector('.sae-check .sae-foot button, .sae-check button.sae-secondary')), cue: Array.from(document.querySelectorAll('.sae-r9-scroll')).filter((e) => !e.hidden && e.offsetParent !== null).length,
        fit_class: !!document.querySelector('.sae.is-r28-check-fit') };
    });
    const at = (opt) => P.phone(page, ctx, opt.phone || {}, async (ph) => {
      if (opt.coach) await ph.viaCoach({ rows: opt.rows });
      else await ph.open({ block: opt.block || 'rdf_auto', embed: true, lang: opt.lang, form: opt.form, only: [opt.lang === 'en' ? P.PICK.en : P.PICK.ur] });
      await P.advance(ph, (x) => x.phase === 'audio_check', 'the sound check', 60000);
      await L.sleep(1200);
      const m = await measure(ph);
      m.frame = opt.coach ? await ph.page.evaluate(() => { const f = document.querySelector('iframe[src*="/sa/play.html"]'); if (!f) return null; const b = f.getBoundingClientRect(); return { w: b.width, h: b.height }; }) : null;
      return m;
    });
    const okFit = (m, name) => {
      const bad = [];
      if (m.page_scroll > 0 || m.scrollers.length) bad.push(name + ': scrolls ' + JSON.stringify({ page: m.page_scroll, scrollers: m.scrollers }));
      if (m.pics.length !== 2 || m.pics.some((p) => !p.whole || !p.hit)) bad.push(name + ': a picture is not whole and tappable ' + JSON.stringify(m.pics));
      for (const k of ['replay', 'cant_hear']) if (!m[k] || !m[k].whole || !m[k].hit) bad.push(name + ': ' + k + ' not whole and tappable ' + JSON.stringify(m[k]));
      if (m.cue) bad.push(name + ': a scroll cue is drawn');
      return bad;
    };
    const rowsOn = Object.assign({}, P.TIER, { sa_r28_check_fit: true });
    const on = await L.withSwitches(ctx, rowsOn, (b) => b.ui && b.ui.r28_check_fit === true && b.ui.ur_fit === true && b.ui.r8_layout === true, async () => ({
      coach_frame: await at({ coach: true, rows: rowsOn }),
      auto: await at({}),
      en: await at({ lang: 'en', form: 'sa.coach.G3.A.en' }),
      tablet: await at({ phone: { viewport: { width: 800, height: 1280 } } }),
    }));
    const bad = okFit(on.coach_frame, 'coach page frame (on)').concat(okFit(on.auto, 'RDF auto (on)'));
    L.expect(!bad.length, bad.join(' | '));
    const rowsOff = Object.assign({}, P.TIER, { sa_r28_check_fit: null });
    const off = await L.withSwitches(ctx, rowsOff, (b) => b.ui && !b.ui.r28_check_fit && b.ui.ur_fit === true, async () => ({
      auto: await at({}),
      en: await at({ lang: 'en', form: 'sa.coach.G3.A.en' }),
      tablet: await at({ phone: { viewport: { width: 800, height: 1280 } } }),
    }));
    const same = (a, b) => JSON.stringify([a.pics.map((p) => p.r), a.replay && a.replay.r, a.cant_hear && a.cant_hear.r, a.page_scroll]) === JSON.stringify([b.pics.map((p) => p.r), b.replay && b.replay.r, b.cant_hear && b.cant_hear.r, b.page_scroll]);
    L.expect(same(on.en, off.en) && same(on.tablet, off.tablet), 'the English phone or the tablet changes with sa_r28_check_fit: ' + JSON.stringify({ en: [on.en, off.en], tablet: [on.tablet, off.tablet] }));
    L.expect(on.coach_frame.fit_class && on.auto.fit_class && !off.auto.fit_class && !off.en.fit_class && !off.tablet.fit_class, 'the check fit\'s hook (.sae.is-r28-check-fit, which every sa.css check-fit rule is keyed to) does not follow the switch: ' + JSON.stringify({ on: [on.coach_frame.fit_class, on.auto.fit_class], off: [off.auto.fit_class, off.en.fit_class, off.tablet.fit_class] }));
    return { on, off, note: 'OFF "as today": the page carries no .is-r28-check-fit, the class every round-28 check-fit rule in sa.css is keyed to, so the screen is drawn by the pre-round-28 rules; the English phone and the tablet measure the same ON and OFF. The coach-led case is the real coach page\'s frame (the coach signed in, Start)' };
  },

  // RDF auto, the tier set, 360×640: the practice example (modelled with the pointing hand) and the child's try — nothing
  // scrolls, all five cards whole and tappable, the replay and Next in reach, no scroll cue; the tablet the same
  async CT283(page, ctx) {
    const rows = Object.assign({}, P.TIER);
    const run = (viewport) => P.pickRun(page, ctx, { rows, pred: tierPred, embed: true, phone: viewport ? { viewport } : undefined }, async (ph) => {
      const st = {};
      const v1 = await P.advance(ph, P.atPractice('example'), 'P1');
      await L.sleep(500);
      st.P1 = await P.geo(ph, { cue_hand: '.sae-r8-cue', head_replay: '.sae-pick-head .sae-replay' });
      st.P1.model = await P.T(ph).locator('.sae-pick-cards .sae-opt.is-model').count();
      st.P1.hand = await P.T(ph).evaluate(() => { const c = document.querySelector('.sae-pick-cards .sae-opt.is-model'); return c ? getComputedStyle(c, '::after').content : null; });
      await P.T(ph).locator('.sae-pick-next').first().waitFor({ state: 'visible', timeout: 20000 });
      st['P1 Next'] = await P.geo(ph, { next: '.sae-pick-next', head_replay: '.sae-pick-head .sae-replay' });
      await ph.until((x) => x.practice && x.practice.role === 'practice', 'P2 by itself', 8000);
      const p2 = (await ph.view()).practice;
      await afterSound(ph, p2);
      st.P2 = await P.geo(ph, { head_replay: '.sae-pick-head .sae-replay' });
      await P.tapCard(ph, P.wrongOf(p2));
      await L.sleep(150);
      st['P2 try again'] = await P.geo(ph, { head_replay: '.sae-pick-head .sae-replay', fb: '.sae-fb.sa-feedback' });
      const bad = [];
      for (const [k, g] of Object.entries(st)) {
        const f = P.fits(g, k, !/^P1/.test(k)); if (f) bad.push(f);
        if (g.cue.length) bad.push(k + ': a scroll cue is drawn');
        if (g.head_replay && !g.head_replay.hit) bad.push(k + ': the replay not tappable');
      }
      if (!st['P1 Next'].next || !st['P1 Next'].next.whole || !st['P1 Next'].next.hit) bad.push('P1: Next not in reach ' + JSON.stringify(st['P1 Next'].next));
      if (st.P1.model !== 1 || !/👆/.test(st.P1.hand || '')) bad.push('P1 is not modelled with the pointing hand: ' + JSON.stringify({ lit: st.P1.model, hand: st.P1.hand }));
      return { bad, states: brief(st), hand: st.P1.hand, p1: v1.practice.id };
    });
    const phone = await run(null);
    const tablet = await run({ width: 800, height: 1280 });
    L.expect(!phone.bad.length && !tablet.bad.length, phone.bad.concat(tablet.bad.map((x) => 'tablet ' + x)).join(' | '));
    return { phone, tablet, note: 'the pointing hand is the modelled card\'s ::after (sa.css .is-model::after 👆)' };
  },
};
// switch groups: the plain layout ones with the rest, the Skip ones after, the tier ones last but before the OFF reads
const order = { CT271: 30, CT272: 30, CT281: 40, CT283: 40, CT282: 45 };

module.exports = { runs, order };
