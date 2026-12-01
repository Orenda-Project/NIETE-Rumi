// child-assess-engine/pick-fold — the letter-sound picker coach-led (sa_r28_letter_pick, RDF manual): the coach's line,
// the coach's fold (what it shows, modal, logged, the ghost-tap guard, since_fold_ms) — bd-q8wt5e.41.3. Helpers:
// _pick-lib.cjs. Taps are real pointer clicks at the element's centre unless a scenario needs an exact interval, which is
// then made inside the page (setTimeout after the fold's own toggle event) and said so in the evidence.
'use strict';
const L = require('./lib.cjs');
const P = require('./_pick-lib.cjs');

const COACH_LINE_UR = 'آواز جگنو بولے گا۔ آپ آواز نہ بولیں۔ بچہ نہ سنے تو آواز والا بٹن دبائیں۔';
async function afterSound(ph, it, since) { const pl = await P.played(ph, it, since); await P.untilT(ph, pl.e + 200); return pl; }
const coachLine = (ph) => P.T(ph).evaluate(() => { const e = document.querySelector('.sae-pick-coach-line'); if (!e || e.offsetParent === null) return null; const b = e.getBoundingClientRect(); return { text: e.textContent, top: b.top, bottom: b.bottom }; });
/** wait until the screen shows the item's own five cards and no pressed card (the screen redrawn for it) */
const screenOf = (ph, it) => P.T(ph).waitForFunction((opts) => { const c = Array.from(document.querySelectorAll('.sae-pick-cards .sae-opt')); return c.length === opts.length && c.every((b, i) => b.getAttribute('data-value') === opts[i]) && !document.querySelector('.sae-pick-cards .sae-opt.is-pressed'); }, it.options.map(String), { timeout: 5000 });
const foldEvents = async (ph) => (await P.evsOf(ph, ['fold_open', 'fold_close', 'ghost_tap', 'replay'])).map((e) => ({ type: e.type, item: e.item_id, by: e.by, card: e.card, value: e.value, ms_after_close: e.ms_after_close, seq: e.seq }));

const runs = {
  // coach-led: Jugnu plays the sound from the phone; the coach's screen keeps the sound (and, on the practice, its letter)
  // folded away
  async CT193(page, ctx) {
    return P.pickRun(page, ctx, { manual: true }, async (ph) => {
      const v1 = await P.advance(ph, P.atPractice('example'), 'the modelled practice');
      const pf = await P.foldOf(ph);
      L.expect(pf && !pf.open, 'practice: the coach\'s fold is not there folded: ' + JSON.stringify(pf));
      const pText = await P.T(ph).evaluate(() => { const p = document.querySelector('details.sae-pick-coach .sae-coach-line'); return p ? p.textContent : null; });
      L.expect(pText === v1.practice.prompt_text + ' → ' + v1.practice.target, 'practice: the fold does not hold the sound and its letter: ' + pText);
      await P.advance(ph, P.isRunning(), 'the first scored item');
      const it = (await ph.view()).item;
      const pl = await P.played(ph, it, 0, 'item 1 (coach-led)');
      const f = await P.foldOf(ph);
      L.expect(f && !f.open && f.has_replay, 'item: the fold is not there folded with the sound: ' + JSON.stringify(f));
      const line = await coachLine(ph);
      L.expect(line && line.text === COACH_LINE_UR, 'item: the coach is not told Jugnu says the sound: ' + JSON.stringify(line));
      const tts = (await P.au(ph)).filter((x) => x[1] === 'tts');
      L.expect(!tts.length, 'the phone\'s voice spoke: ' + JSON.stringify(tts));
      return { practice_fold: pText, item: it.id, sound_played_ms: pl.e - pl.s, item_fold: { open: f.open, sound_button: f.has_replay }, coach_line: line.text,
        note: 'on a scored item the fold holds the sound (its replay) and no letter: the later lead ruling A.5 (CT260); the letter folded with the sound is the practice fold\'s' };
    });
  },

  // coach-led: the line above the fold on P1, P2 and items (not to say the sound; press the sound button); the fold opens
  // only on the coach's tap and is folded again on the next item; RDF auto: no line
  async CT250(page, ctx) {
    const coach = await P.pickRun(page, ctx, { manual: true }, async (ph) => {
      const out = {};
      const check = async (name) => {
        const line = await coachLine(ph); const f = await P.foldOf(ph);
        L.expect(line && line.text === COACH_LINE_UR, name + ': no coach\'s line: ' + JSON.stringify(line));
        L.expect(f && !f.open && line.bottom <= f.top + 0.5, name + ': the line is not above a closed fold: ' + JSON.stringify({ line, fold: f }));
        out[name] = { line_bottom: line.bottom, fold_top: f.top };
      };
      await P.advance(ph, P.atPractice('example'), 'P1'); await L.sleep(800); await check('P1');
      await P.advance(ph, P.atPractice('practice'), 'P2'); await L.sleep(800); await check('P2');
      await P.advance(ph, P.isRunning(), 'item 1');
      const it = (await ph.view()).item;
      await afterSound(ph, it);
      await check('item 1');
      await P.tapSel(ph, '.sae-pick-replay');
      await P.played(ph, it, await P.now(ph) - 200, 'the replay');
      L.expect(!(await P.foldOf(ph)).open, 'the fold opened without the coach\'s tap');
      await P.openFold(ph);
      await L.sleep(300);
      L.expect((await P.foldOf(ph)).open, 'the coach\'s tap did not open the fold');
      await P.openFold(ph); // the coach folds it again
      await L.sleep(450);
      // answer, and open the fold in the press window: the next item starts folded
      await P.tapCard(ph, it.target);
      await L.sleep(60);
      await P.openFold(ph);
      await P.nextItem(ph, it.id);
      await screenOf(ph, (await ph.view()).item); // the runner moves on at the tap; the screen 400 ms later
      const f2 = await P.foldOf(ph);
      L.expect(f2 && !f2.open, 'the fold is not folded again on the next item: ' + JSON.stringify(f2));
      await check('item 2');
      return out;
    });
    const auto = await P.pickRun(page, ctx, {}, async (ph) => {
      const o = {};
      await P.advance(ph, P.atPractice('example'), 'P1'); await L.sleep(600); o.P1 = await coachLine(ph);
      await P.advance(ph, P.atPractice('practice'), 'P2'); await L.sleep(600); o.P2 = await coachLine(ph);
      await P.advance(ph, P.isRunning(), 'item 1'); await L.sleep(600); o.item = await coachLine(ph);
      o.fold = await P.foldOf(ph);
      return o;
    });
    L.expect(!auto.P1 && !auto.P2 && !auto.item && !auto.fold, 'RDF auto: a coach\'s line or fold on the child\'s own run: ' + JSON.stringify(auto));
    return { coach_led: coach, rdf_auto: 'no line, no fold on P1, P2, item 1', line: COACH_LINE_UR };
  },

  // coach-led: the open fold on a scored item shows the sound button and no letter; on the practice the sound and its letter
  async CT260(page, ctx) {
    return P.pickRun(page, ctx, { manual: true }, async (ph) => {
      const out = { practice: {}, items: [] };
      for (const role of ['example', 'practice']) {
        const v = await P.advance(ph, P.atPractice(role), 'practice ' + role);
        await L.sleep(500);
        await P.openFold(ph); await L.sleep(250);
        const f = await P.foldOf(ph);
        L.expect(f.open && f.text.indexOf(v.practice.prompt_text + ' → ' + v.practice.target) >= 0, 'practice ' + role + ': the open fold does not show the sound and its letter: ' + JSON.stringify(f));
        out.practice[role] = f.text;
        await P.openFold(ph); await L.sleep(400);
      }
      await P.advance(ph, P.isRunning(), 'item 1');
      for (let k = 0; k < 3; k++) {
        const it = (await ph.view()).item;
        await afterSound(ph, it);
        await P.openFold(ph); await L.sleep(250);
        const f = await P.foldOf(ph);
        // the fold's body (all but its «کوچ» label): no text carrying the letter asked for (the sound button is 🔊 only)
        const has = await P.T(ph).evaluate((tg) => { const d = document.querySelector('details.sae-pick-coach'); return Array.from(d.children).filter((e) => e.tagName !== 'SUMMARY').some((e) => (e.innerText || '').indexOf(tg) >= 0); }, String(it.target));
        L.expect(f.open && f.has_replay && !has, 'item ' + (k + 1) + ': the open fold shows the letter asked for, or no sound button: ' + JSON.stringify({ fold: f, target: it.target, has_letter: has }));
        out.items.push({ item: it.id, target: it.target, fold_text: f.text, sound_button: f.has_replay });
        await P.openFold(ph); await L.sleep(400);
        await P.tapCard(ph, it.target);
        await P.nextItem(ph, it.id);
      }
      return out;
    });
  },

  // coach-led, fold open: a tap on a card, the big sound button or the coach's Next only closes it; the next tap acts; the
  // sound never starts under the open fold; one fold_open and one fold_close per opening (by, card); RDF auto: no fold
  async CT261(page, ctx) {
    const coach = await P.pickRun(page, ctx, { manual: true }, async (ph) => {
      const out = {};
      await P.advance(ph, P.isRunning(), 'item 1');
      const it = (await ph.view()).item;
      const pl = await afterSound(ph, it);
      // a card under the open fold
      await P.openFold(ph); await L.sleep(250);
      const t0 = await P.now(ph);
      await P.tapCard(ph, 3);
      await L.sleep(400);
      const a0 = await P.answers(ph);
      L.expect(!(await P.foldOf(ph)).open && !a0.length && !(await P.T(ph).locator('.sae-pick-cards .sae-opt.is-pressed').count()) && (await ph.view()).item.id === it.id, 'a card tap under the open fold did more than close it: ' + JSON.stringify(a0));
      // the big sound button under the open fold
      await P.openFold(ph); await L.sleep(250);
      const t1 = await P.now(ph);
      await P.tapSel(ph, '.sae-pick-replay');
      await L.sleep(1200);
      const played1 = (await P.au(ph)).filter((x) => x[0] >= t1 && x[1] === 'play');
      const rep1 = (await P.evsOf(ph, ['replay'])).filter((e) => e.item_id === it.id);
      L.expect(!(await P.foldOf(ph)).open && !played1.length && !rep1.length, 'the sound button under the open fold did more than close it: ' + JSON.stringify({ played1, rep1 }));
      const t2 = await P.now(ph);
      await P.tapSel(ph, '.sae-pick-replay');
      const rp = await P.played(ph, it, t2, 'the replay after the close');
      // the coach's Next under the open fold (Next 15 s after the last play)
      await ph.until((x) => x.offer_next, 'Next offered', 40000);
      await P.openFold(ph); await L.sleep(250);
      await P.tapSel(ph, '.sae-pick-head .sa-next');
      await L.sleep(400);
      L.expect(!(await P.foldOf(ph)).open && (await ph.view()).item.id === it.id && !(await P.answers(ph)).length, 'Next under the open fold did more than close it');
      await P.tapSel(ph, '.sae-pick-head .sa-next');
      await P.nextItem(ph, it.id, 'item 2 after Next');
      // item 2: the fold opened before its sound starts: no sound until it is closed
      const it2 = (await ph.view()).item;
      const tOpen = await P.now(ph);
      await P.openFold(ph);
      await L.sleep(2000);
      const early = (await P.au(ph)).filter((x) => x[0] >= tOpen && x[1] === 'play' && P.tail(x[2]) === P.tail(it2.prompt_audio));
      const opened = (await P.foldOf(ph)).open;
      const tClose = await P.now(ph);
      await P.openFold(ph);
      const after = await P.played(ph, it2, tClose - 50, 'item 2 sound after the fold closed');
      L.expect(opened && !early.length && after.s >= tClose - 50, 'item 2\'s sound started while the fold was open: ' + JSON.stringify({ opened, early, after, tClose }));
      const fe = await foldEvents(ph);
      const f1 = fe.filter((e) => e.item === it.id && /^fold_/.test(e.type));
      const opens = f1.filter((e) => e.type === 'fold_open').length, closes = f1.filter((e) => e.type === 'fold_close');
      L.expect(opens === 3 && closes.length === 3 && f1.every((e, i) => e.type === (i % 2 ? 'fold_close' : 'fold_open')), 'item 1: not one fold_open and one fold_close per opening: ' + JSON.stringify(f1));
      L.expect(closes[0].by === 'tap' && closes[0].card === 3 && closes[1].by === 'tap' && closes[1].card === null && closes[2].by === 'tap', 'the closes do not say a tap closed them and which card: ' + JSON.stringify(closes));
      const f2 = fe.filter((e) => e.item === it2.id && /^fold_/.test(e.type));
      L.expect(f2.length === 2 && f2[0].type === 'fold_open' && f2[1].type === 'fold_close' && f2[1].by === 'summary', 'item 2: not one fold_open and one fold_close (by the coach): ' + JSON.stringify(f2));
      out.item1 = { fold_events: f1, replay_after_close: rp, answer: (await P.answers(ph))[0] };
      out.item2 = { fold_events: f2, sound_after_close_ms: after.s - tClose };
      return out;
    });
    const auto = await P.pickRun(page, ctx, {}, async (ph) => {
      await P.advance(ph, P.isRunning(), 'item 1');
      const it = (await ph.view()).item;
      await afterSound(ph, it);
      await P.tapCard(ph, it.target);
      await L.sleep(150);
      return { fold: await P.foldOf(ph), answers: await P.answers(ph), fold_events: (await foldEvents(ph)).filter((e) => /^fold_/.test(e.type)) };
    });
    L.expect(!auto.fold && auto.answers.length === 1 && !auto.fold_events.length, 'RDF auto: a fold, fold events, or a card tap that did not answer at once: ' + JSON.stringify(auto));
    return { coach_led: coach, rdf_auto: { answers: auto.answers.length, fold: null, fold_events: 0 } };
  },

  // coach-led: a second tap within 300 ms of the tap that closed the fold is a ghost (no answer, not pressed, one ghost_tap
  // with its card); after 300 ms a tap answers; scored and practice; RDF auto: never a ghost_tap
  async CT263(page, ctx) {
    const coach = await P.pickRun(page, ctx, { manual: true }, async (ph) => {
      const out = {};
      const dbl = async (name, it, cardA, cardB, isPractice) => {
        await P.openFold(ph); await L.sleep(250);
        await P.tapCard(ph, cardA);   // closes the fold
        await P.tapCard(ph, cardB);   // the double tap's second half
        await L.sleep(60);
        const pressed = await P.T(ph).locator('.sae-pick-cards .sae-opt.is-pressed, .sae-pick-cards .sae-opt.is-tried, .sae-pick-cards .sae-opt.is-right').count();
        const g = (await P.evsOf(ph, ['ghost_tap'])).filter((e) => e.item_id === it.id);
        const ans = isPractice ? await P.evsOf(ph, ['practice_answer']) : (await P.answers(ph)).filter((x) => x.item_id === it.id);
        L.expect(g.length === 1 && g[0].ms_after_close < 300 && g[0].card === cardB && !pressed && !ans.length, name + ': the second tap within 300 ms was not one ghost tap with its card and no answer: ' + JSON.stringify({ ghost: g, pressed, answers: ans }));
        await L.sleep(350);
        await P.tapCard(ph, it.target);
        await L.sleep(150);
        const ans2 = isPractice ? await P.evsOf(ph, ['practice_answer']) : (await P.answers(ph)).filter((x) => x.item_id === it.id);
        L.expect(ans2.length === 1, name + ': a tap after 300 ms did not answer: ' + JSON.stringify(ans2));
        out[name] = { ghost: g[0], answer: ans2[0] };
      };
      await P.advance(ph, P.atPractice('practice'), 'P2');
      const p2 = (await ph.view()).practice;
      await afterSound(ph, p2);
      const iP = p2.options.findIndex((o) => String(o) !== String(p2.target));
      const jP = p2.options.findIndex((o, i) => i !== iP && String(o) !== String(p2.target));
      await dbl('practice', p2, iP, jP, true);
      await P.advance(ph, P.isRunning(), 'item 1');
      const it = (await ph.view()).item;
      await afterSound(ph, it);
      const i = it.options.findIndex((o) => String(o) !== String(it.target));
      const j = it.options.findIndex((o, k) => k !== i && String(o) !== String(it.target));
      await dbl('scored', it, i, j, false);
      return out;
    });
    const auto = await P.pickRun(page, ctx, {}, async (ph) => {
      await P.advance(ph, P.isRunning(), 'item 1');
      const it = (await ph.view()).item;
      await afterSound(ph, it);
      await P.tapCard(ph, 0); await P.tapCard(ph, 1);
      await L.sleep(800);
      const it2 = (await ph.view()).item;
      await afterSound(ph, it2);
      await P.tapCard(ph, 2); await P.tapCard(ph, 3);
      await L.sleep(500);
      return { ghosts: (await P.evsOf(ph, ['ghost_tap'])).length, answers: (await P.answers(ph)).length };
    });
    L.expect(auto.ghosts === 0 && auto.answers === 2, 'RDF auto: a fast double tap logged a ghost tap, or did not answer once: ' + JSON.stringify(auto));
    return { coach_led: coach, rdf_auto: auto };
  },

  // coach-led: the fold's own sound button closes it (by replay) then the replay; a fold opened in the press window after an
  // answer is closed by the item change (by item) and the next item starts folded; a card tapped in the same instant as the
  // fold is opened only closes it
  async CT264(page, ctx) {
    return P.pickRun(page, ctx, { manual: true }, async (ph) => {
      await P.advance(ph, P.isRunning(), 'item 1');
      const it = (await ph.view()).item;
      await afterSound(ph, it);
      await P.openFold(ph); await L.sleep(250);
      const t0 = await P.now(ph);
      await P.tapSel(ph, '.sae-pick-coach-replay');
      const rp = await P.played(ph, it, t0, 'the fold\'s replay');
      let fe = (await foldEvents(ph)).filter((e) => e.item === it.id);
      const iClose = fe.findIndex((e) => e.type === 'fold_close'), iRep = fe.findIndex((e) => e.type === 'replay');
      L.expect(iClose >= 0 && fe[iClose].by === 'replay' && fe[iClose].card === null && iRep > iClose && fe[iRep].value === 'coach', 'the fold\'s own sound button: not fold_close by replay, then the replay: ' + JSON.stringify(fe));
      // answer, then the coach opens the fold inside the 400 ms press window
      await L.sleep(400);
      await P.tapCard(ph, it.target);
      await L.sleep(80);
      await P.openFold(ph);
      await P.nextItem(ph, it.id);
      const it2 = (await ph.view()).item;
      await screenOf(ph, it2); // the runner moves on at the tap; the screen is drawn after the 400 ms press
      fe = await foldEvents(ph);
      const old = fe.filter((e) => e.item === it.id && /^fold_/.test(e.type));
      const lastOld = old[old.length - 1];
      const f2 = await P.foldOf(ph);
      L.expect(lastOld && lastOld.type === 'fold_close' && lastOld.by === 'item' && lastOld.card === null && f2 && !f2.open && !fe.some((e) => e.item === it2.id && e.type === 'fold_open'), 'a fold opened in the press window: no fold_close by item for the old item, or the next item did not start folded: ' + JSON.stringify({ old, fold: f2 }));
      L.expect(old.filter((e) => e.type === 'fold_open').length === old.filter((e) => e.type === 'fold_close').length, 'item 1: an opening without its closing: ' + JSON.stringify(old));
      // item 2: the fold's label and a card clicked in the same instant (one task of the page)
      await afterSound(ph, it2);
      await P.T(ph).evaluate((v) => { const s = document.querySelector('details.sae-pick-coach > summary'); const c = Array.from(document.querySelectorAll('.sae-pick-cards .sae-opt')).find((b) => b.getAttribute('data-value') === v); s.click(); c.click(); }, String(it2.target));
      await L.sleep(500);
      const fe2 = (await foldEvents(ph)).filter((e) => e.item === it2.id && /^fold_/.test(e.type));
      const a2 = (await P.answers(ph)).filter((x) => x.item_id === it2.id);
      L.expect(!a2.length && fe2.filter((e) => e.type === 'fold_close').length === 1 && fe2.find((e) => e.type === 'fold_close').by === 'tap', 'a card tapped in the instant the fold opened did more than close it: ' + JSON.stringify({ fold_events: fe2, answers: a2 }));
      L.expect(fe2.filter((e) => e.type === 'fold_open').length === fe2.filter((e) => e.type === 'fold_close').length, 'item 2: an opening without its closing: ' + JSON.stringify(fe2));
      return { fold_replay: fe.filter((e) => e.item === it.id), replay_played: rp, press_window: { old_item: old, next_item_folded: !f2.open }, same_instant: { fold_events: fe2, answers: a2.length }, note: 'the same-instant pair is clicked inside the page in one task (summary.click(); card.click())' };
    });
  },

  // since_fold_ms: a scored answer 400 ms after the coach's fold closed keeps 400; a tap in the ghost window writes no answer;
  // no fold closed → null; RDF auto → null; practice answers carry none; the switch OFF: no since_fold_ms on an answer
  async CT279(page, ctx) {
    const coach = await P.pickRun(page, ctx, { manual: true }, async (ph) => {
      const out = {};
      await P.advance(ph, P.atPractice('practice'), 'P2');
      const p2 = (await ph.view()).practice;
      await afterSound(ph, p2);
      await P.openFold(ph); await L.sleep(250); await P.openFold(ph); await L.sleep(450);
      await P.tapCard(ph, p2.target);
      await L.sleep(300);
      out.practice_answer = (await P.evsOf(ph, ['practice_answer']))[0] || null;
      await P.advance(ph, P.isRunning(), 'item 1');
      // the coach opens and closes the fold; the child taps 400 ms after the close (made in the page, after the toggle event)
      const inPage = (target, gaps) => P.T(ph).evaluate(([v, gaps]) => new Promise((ok) => {
        const d = document.querySelector('details.sae-pick-coach');
        const card = () => Array.from(document.querySelectorAll('.sae-pick-cards .sae-opt')).find((b) => b.getAttribute('data-value') === v);
        let opened = false;
        d.addEventListener('toggle', function on() {
          if (d.open) { opened = true; setTimeout(() => d.querySelector('summary').click(), 150); return; }
          if (!opened) return;
          d.removeEventListener('toggle', on);
          gaps.forEach((g) => setTimeout(() => { const c = card(); if (c) c.click(); }, g));
          setTimeout(ok, Math.max.apply(null, gaps) + 100);
        });
        d.querySelector('summary').click();
      }), [String(target), gaps]);
      const it1 = (await ph.view()).item;
      await afterSound(ph, it1);
      await inPage(it1.target, [400]);
      await P.nextItem(ph, it1.id);
      const it2 = (await ph.view()).item;
      await afterSound(ph, it2);
      await inPage(it2.target, [200, 400]); // the first inside the ghost window
      await P.nextItem(ph, it2.id);
      const it3 = (await ph.view()).item;
      await afterSound(ph, it3);
      await P.tapCard(ph, it3.target);
      await P.nextItem(ph, it3.id);
      const a = await P.answers(ph);
      const g2 = (await P.evsOf(ph, ['ghost_tap'])).filter((e) => e.item_id === it2.id);
      out.answers = a.map((x) => ({ item: x.item_id, ok: x.ok, since_fold_ms: x.since_fold_ms }));
      out.ghost = g2;
      const A = (id) => a.filter((x) => x.item_id === id);
      L.expect(A(it1.id).length === 1 && A(it1.id)[0].since_fold_ms >= 395 && A(it1.id)[0].since_fold_ms <= 470, 'the answer 400 ms after the fold closed does not keep since_fold_ms 400: ' + JSON.stringify(A(it1.id)));
      L.expect(A(it2.id).length === 1 && g2.length === 1 && A(it2.id)[0].since_fold_ms >= 395 && A(it2.id)[0].since_fold_ms <= 470, 'the tap in the ghost window wrote an answer, or the one after it is not 400: ' + JSON.stringify({ answers: A(it2.id), ghost: g2 }));
      L.expect(A(it3.id).length === 1 && A(it3.id)[0].since_fold_ms === null, 'an answer with no fold closed on its item does not keep since_fold_ms null: ' + JSON.stringify(A(it3.id)));
      L.expect(out.practice_answer && !('since_fold_ms' in out.practice_answer) && !('since_fold_ms' in (out.practice_answer.value || {})), 'a practice answer carries since_fold_ms: ' + JSON.stringify(out.practice_answer));
      return out;
    });
    const auto = await P.pickRun(page, ctx, {}, async (ph) => {
      await P.advance(ph, P.isRunning(), 'item 1');
      for (let k = 0; k < 2; k++) {
        const it = (await ph.view()).item;
        await afterSound(ph, it);
        await P.tapCard(ph, it.target);
        await P.nextItem(ph, it.id);
      }
      return (await P.answers(ph)).map((x) => ({ item: x.item_id, since_fold_ms: x.since_fold_ms }));
    });
    L.expect(auto.length === 2 && auto.every((x) => x.since_fold_ms === null), 'RDF auto: an answer whose since_fold_ms is not null: ' + JSON.stringify(auto));
    const off = await P.offCheck(page, ctx);
    L.expect(!off.error && off.tap && off.tap.no_since_fold, 'with sa_r28_letter_pick off an answer carries since_fold_ms: ' + JSON.stringify(off.tap || off.error));
    return { coach_led: coach, rdf_auto: auto, off_answer: off.tap.answer, note: 'the 400 ms (and the 200 ms ghost) taps are timed inside the page from the fold\'s own toggle event (setTimeout), so the interval is the page\'s, not the driver\'s round trip' };
  },
};
const order = { CT279: 50 };

module.exports = { runs, order };
