// child-assess-engine/pick — the letter-sound picker (sa_r28_letter_pick; bd-q8wt5e.41.3): the listen-and-tap task that
// takes the read-aloud letter sounds' place, on the child's page (/sa/play.html) in a 360×640 Chromium. lib.cjs opens the
// page; _pick-lib.cjs logs every clip the page plays and every phone-voice line, makes a clip unplayable, measures the
// screen. Coach-led = block rdf_manual with sa_rdf_manual on (battery.ui.rdf_manual; sa-page.js manualOf); RDF auto =
// block rdf_auto. Timings are real waits on the page's own Date.now() (the audio log is on the same clock).
'use strict';
const L = require('./lib.cjs');
const P = require('./_pick-lib.cjs');

const ID = P.PICK.ur;
const pickRun = P.pickRun;


const CLIP = { try_again: '2ed0dc34cb95.mp3', right: 'fa3763d2b0ad.mp3', coach_will_instruct: '017ff4964563.mp3', sound_is_ur: '6cab8c180e6c.mp3' };

/** Next on the item: the time from the end of the last play of its sound to Next offered (page clock). */
async function nextWait(ph, it, capMs) {
  const t0 = await P.now(ph);
  let at = null;
  for (const end = t0 + capMs; !at && await P.now(ph) < end; await L.sleep(150)) if ((await ph.view()).offer_next) at = await P.now(ph);
  L.expect(at, 'no Next within ' + Math.round(capMs / 1000) + ' s on ' + it.id);
  const a = await P.au(ph);
  const ends = a.filter((x) => x[1] === 'ended' && P.tail(x[2]) === P.tail(it.prompt_audio) && x[0] <= at).map((x) => x[0]);
  const plays = a.filter((x) => x[1] === 'playing' && P.tail(x[2]) === P.tail(it.prompt_audio) && x[0] <= at).map((x) => x[0]);
  return { at, last_end: ends[ends.length - 1], wait_ms: at - ends[ends.length - 1], plays: plays.length, playing_at_offer: plays.length > ends.length };
}
/** A coach-led maths tap task (today's, not a picker) with the picker ON: what Jugnu says at its instruction and its practice. */
async function mathsCoachLed(page, ctx) {
  return P.pickRun(page, ctx, { manual: true, only: ['ma.discrimination2'] }, async (ph, t) => {
    const o = {};
    await P.advance(ph, (x) => x.phase === 'instruction', 'the maths instruction');
    const t0 = await P.now(ph);
    await L.sleep(4000);
    o.instruction_clips = (await P.au(ph)).filter((x) => x[0] >= t0 - 1500 && x[1] === 'playing').map((x) => P.tail(x[2]));
    o.coach_text = await P.T(ph).locator('.sae-coach-text').count();
    await P.advance(ph, (x) => x.phase === 'practice', 'the maths practice');
    const p = (await ph.view()).practice;
    await L.sleep(1500);
    const a0 = await P.now(ph);
    const wrong = p.options.find((x) => String(x) !== String(p.target));
    await P.T(ph).evaluate((w) => { const c = Array.from(document.querySelectorAll('.sae-opt')).find((b) => b.getAttribute('data-value') === String(w)); if (c) c.click(); }, wrong);
    await L.sleep(2500);
    o.feedback_clips = (await P.au(ph)).filter((x) => x[0] >= a0 && x[1] === 'playing').map((x) => P.tail(x[2]));
    o.feedback_events = (await P.evsOf(ph, ['practice_answer'])).map((e) => e.value);
    o.instruction_audio = P.tail(t.instruction && t.instruction.audio);
    return o;
  });
}
/** The P2 practice: wrong, wrong, then (on a second run of the item) right — what Jugnu says and what the screen shows. */
async function practiceFeedback(ph, o) {
  o = o || {};
  const out = {};
  await P.advance(ph, P.atPractice('practice'), 'the practice try');
  const p2 = (await ph.view()).practice;
  const s = await P.played(ph, p2, 0, 'P2 sound');
  await P.untilT(ph, s.e + 200);
  const feed = async (val, name) => {
    const t0 = await P.now(ph);
    await P.tapCard(ph, val);
    let shownAt = null, text = null, goneAt = null;
    for (const end = t0 + 12000; await P.now(ph) < end; await L.sleep(50)) {
      const f = await P.T(ph).evaluate(() => { const e = document.querySelector('.sae-fb.sa-feedback'); return e ? e.textContent : null; });
      if (f && !shownAt) { shownAt = await P.now(ph); text = f; }
      if (!f && shownAt) { goneAt = await P.now(ph); break; }
    }
    const a = (await P.au(ph)).filter((x) => x[0] >= t0);
    const clips = a.filter((x) => x[1] === 'playing').map((x) => P.tail(x[2]));
    const ends = a.filter((x) => x[1] === 'ended' && x[0] <= (goneAt || Infinity) + 100).map((x) => x[0]);
    const lastLineEnd = ends.length ? Math.max.apply(null, ends) : null;
    return { name, clips, text, shown_ms: shownAt && goneAt ? goneAt - shownAt : null, after_line_end_ms: goneAt && lastLineEnd ? goneAt - lastLineEnd : null, right_shown: null, t0 };
  };
  out.wrong1 = await feed(P.wrongOf(p2, 0), 'wrong 1');
  await P.T(ph).waitForFunction(() => Array.from(document.querySelectorAll('.sae-pick-cards .sae-opt')).every((b) => !b.disabled), null, { timeout: 15000 });
  const s2 = await P.played(ph, p2, out.wrong1.t0 + 100, 'P2 sound again').catch(() => null);
  if (s2) await P.untilT(ph, s2.e + 200); else await L.sleep(1500);
  const t1 = await P.now(ph);
  await P.tapCard(ph, P.wrongOf(p2, 1));
  await L.sleep(150);
  out.right_shown = await P.T(ph).evaluate((tg) => { const c = Array.from(document.querySelectorAll('.sae-pick-cards .sae-opt')).find((b) => b.getAttribute('data-value') === tg); return !!c && c.classList.contains('is-right') && c.classList.contains('is-shown'); }, String(p2.target));
  let goneAt = null; let text2 = null; let shownAt2 = await P.now(ph);
  for (const end = t1 + 15000; await P.now(ph) < end; await L.sleep(50)) {
    const f = await P.T(ph).evaluate(() => { const e = document.querySelector('.sae-fb.sa-feedback'); return e ? e.textContent : null; });
    if (f) text2 = f;
    if (!f) { goneAt = await P.now(ph); break; }
  }
  const a2 = (await P.au(ph)).filter((x) => x[0] >= t1);
  out.wrong2 = { clips: a2.filter((x) => x[1] === 'playing').map((x) => P.tail(x[2])), text: text2, shown_ms: goneAt ? goneAt - shownAt2 : null,
    after_line_end_ms: goneAt ? goneAt - Math.max.apply(null, a2.filter((x) => x[1] === 'ended' && x[0] <= goneAt + 100).map((x) => x[0]).concat([0])) : null };
  out.p2 = p2;
  return out;
}

const MCQ = 'ur.story_mcq_w3';
const mcqRows = { sa_r28_mcq: true };
const mcqPred = (b) => b.ui.r28_mcq === true && b.tasks.some((t) => t.id === MCQ);
/** coach-led spoken MCQ alone: Jugnu's instruction and ready lines (clips heard), not "the coach will instruct" */
async function mcqInstructionCoachLed(page, ctx) {
  return P.pickRun(page, ctx, { manual: true, only: [MCQ], rows: mcqRows, pred: mcqPred }, async (ph, t) => {
    const o = { instruction_said: false, ready_said: false };
    await P.advance(ph, (x) => x.phase === 'instruction' || x.phase === 'task_end' || x.phase === 'battery_end', 'the MCQ coach screen');
    const t0 = await P.now(ph) - 1500;
    const ia = P.tail(t.instruction.audio);
    o.instruction_said = !!(await P.heard(ph, 'playing', ia, t0, 10000, 'the MCQ instruction').catch(() => null));
    o.clips = (await P.au(ph)).filter((x) => x[0] >= t0 && x[1] === 'playing').map((x) => P.tail(x[2]));
    const v = await P.advance(ph, (x) => /^(ready|running|task_end|battery_end)$/.test(x.phase), 'the MCQ ready screen', 150000).catch((e) => ({ phase: 'stuck: ' + e.message.slice(0, 200) }));
    o.reached = v.phase;
    if (v.phase === 'ready') {
      const r0 = await P.now(ph) - 1500;
      const ready = [t.script.test_intro, t.script.begin].filter((x) => x && x.audio).map((x) => P.tail(x.audio));
      o.ready_lines = ready;
      o.ready_said = (await Promise.all(ready.map((k) => P.heard(ph, 'playing', k, r0, 15000).then(() => true, () => false)))).every(Boolean);
    }
    o.clips = (await P.au(ph)).filter((x) => x[0] >= t0 && x[1] === 'playing').map((x) => P.tail(x[2]));
    return o;
  });
}
/** coach-led spoken MCQ practice: a wrong (or any) answer's feedback said by Jugnu */
async function mcqPracticeCoachLed(page, ctx) {
  return P.pickRun(page, ctx, { manual: true, only: [MCQ], rows: mcqRows, pred: mcqPred }, async (ph) => {
    const o = {};
    const v = await P.advance(ph, (x) => (x.phase === 'practice' && x.practice && x.practice.options) || /^(running|task_end|battery_end)$/.test(x.phase), 'the MCQ practice question', 150000);
    o.reached = v.phase;
    if (v.phase !== 'practice') return o;
    const p = v.practice;
    // the read-out must end before a tap counts: wait until the options take a tap (their reading over)
    await L.sleep(1000);
    for (let end = Date.now() + 60000; Date.now() < end; await L.sleep(400)) {
      const done = await P.T(ph).evaluate(() => { const r = window.__sae.runner.view(); return r.phase !== 'practice' || !document.querySelector('.sae-mcq-opt.is-reading, .sae-mcq.is-reading'); });
      const pa = await P.evsOf(ph, ['practice_answer']);
      if (pa.length) break;
      if (done) {
        const t0 = await P.now(ph);
        const wrong = Array.isArray(p.options) ? p.options.findIndex((x) => String(x && (x.text || x)) !== String(p.target) && (p.target_index == null || true)) : 0;
        await P.T(ph).evaluate(() => { const c = document.querySelectorAll('.sae-mcq-opt'); if (c.length) c[c.length - 1].click(); });
        await L.sleep(3000);
        o.feedback_clips = (await P.au(ph)).filter((x) => x[0] >= t0 && x[1] === 'playing').map((x) => P.tail(x[2]));
        o.feedback_events = (await P.evsOf(ph, ['practice_answer'])).map((e) => e.value);
        if (o.feedback_events.length) break;
      }
    }
    return o;
  });
}

const runs = {

  // Next: 15 s after the sound coach-led, 30 s on the child's own (sa_r9_question_time on, "longer question time"); the maths
  // tap part keeps its own wait
  async CT248(page, ctx) {
    const rows = { sa_r9_question_time: true };
    const pred = (b) => b.ui.r9_question_time === true;
    const coach = await P.pickRun(page, ctx, { manual: true, rows, pred }, async (ph) => {
      await P.advance(ph, P.isRunning(), 'the first scored item');
      const it = (await ph.view()).item;
      return nextWait(ph, it, 45000);
    });
    L.expect(!coach.playing_at_offer && coach.wait_ms >= 14500 && coach.wait_ms <= 16000, 'coach-led: Next came ' + coach.wait_ms + ' ms after the sound ended, not 15 s: ' + JSON.stringify(coach));
    const auto = await P.pickRun(page, ctx, { rows, pred }, async (ph) => {
      await P.advance(ph, P.isRunning(), 'the first scored item');
      const it = (await ph.view()).item;
      return nextWait(ph, it, 60000);
    });
    L.expect(!auto.playing_at_offer && auto.wait_ms >= 29500 && auto.wait_ms <= 31000, 'RDF auto: Next came ' + auto.wait_ms + ' ms after the sound ended, not 30 s: ' + JSON.stringify(auto));
    const maths = await P.pickRun(page, ctx, { rows, pred, only: ['ma.discrimination2'] }, async (ph, t) => {
      await P.advance(ph, (x) => x.phase === 'running', 'the maths items');
      const t0 = await P.now(ph);
      let at = null;
      for (const end = t0 + 40000; !at && await P.now(ph) < end; await L.sleep(150)) if ((await ph.view()).offer_next) at = await P.now(ph);
      return { next_at_s: t.next_at_s, offered_after_ms: at ? at - t0 : null };
    });
    L.expect(maths.offered_after_ms != null && Math.abs(maths.offered_after_ms - maths.next_at_s * 1000) <= 1500, 'the maths tap part does not keep its own wait (' + maths.next_at_s + ' s): Next after ' + maths.offered_after_ms + ' ms');
    return { coach_led: coach, rdf_auto: auto, maths_tap_rdf_auto: maths, note: 'real waits; the clock is the page\'s Date.now (the engine reads it per tick); sa_r28_mcq not driven here (its Next is the same rule, owned by the MCQ scenarios)' };
  },

  // coach-led: a replay 8 s after the sound ended: nothing comes while it plays; the auto replay 10 s and Next 15 s count
  // from the end of the last play
  async CT249(page, ctx) {
    return P.pickRun(page, ctx, { manual: true }, async (ph) => {
      await P.advance(ph, P.isRunning(), 'the first scored item');
      const it = (await ph.view()).item;
      const first = await P.played(ph, it, 0, 'item 1');
      await P.untilT(ph, first.e + 8000);
      const tR = await P.now(ph);
      await P.tapSel(ph, '.sae-pick-replay');
      const rp = await P.played(ph, it, tR, 'the child\'s replay');
      // while it played: no auto replay, no Next (the old clock's 10 s fell inside it or just after)
      const evAuto = (await P.evsOf(ph, ['replay'])).filter((e) => e.value === 'auto');
      L.expect(!evAuto.length, 'an auto replay came while the replay played or before its end + 10 s: ' + JSON.stringify(evAuto));
      let autoAt = null, nextBefore = false;
      for (const end = rp.e + 13000; !autoAt && await P.now(ph) < end; await L.sleep(120)) {
        if ((await ph.view()).offer_next) nextBefore = true;
        const a = (await P.au(ph)).find((x) => x[0] > rp.e + 300 && x[1] === 'playing' && P.tail(x[2]) === P.tail(it.prompt_audio));
        if (a) autoAt = a[0];
      }
      L.expect(autoAt, 'no auto replay within 13 s of the replay\'s end');
      L.expect(!nextBefore, 'Next was offered before the auto replay (within 10 s of the replay\'s end)');
      const autoGap = autoAt - rp.e;
      L.expect(autoGap >= 9500 && autoGap <= 11500, 'the auto replay came ' + autoGap + ' ms after the replay ended, not 10 s');
      const n = await nextWait(ph, it, 25000);
      L.expect(n.wait_ms >= 14500 && n.wait_ms <= 16000 && n.last_end >= rp.e, 'Next came ' + n.wait_ms + ' ms after the last play, not 15 s: ' + JSON.stringify(n));
      return { first_end_to_replay_ms: tR - first.e, replay: rp, auto_replay_after_replay_end_ms: autoGap, next: n, next_after_replay_end_ms: n.at - rp.e };
    });
  },

  // coach-led: Jugnu says the practice feedback (try again; the sound named; right), shown on screen until his line ends and
  // never less than 1.2 s; the MCQ's practice too; today's tap practice coach-led silent; switches OFF: as before
  async CT287(page, ctx) {
    const pf = await P.pickRun(page, ctx, { manual: true }, async (ph) => {
      const out = await practiceFeedback(ph);
      // the right tap: a fresh run of P2 is needed (the second wrong ends the practice): use the next run below
      return out;
    });
    const w1 = pf.wrong1, w2 = pf.wrong2, p2 = pf.p2;
    L.expect(w1.clips.includes(CLIP.try_again) && w1.text, 'coach-led: Jugnu did not say "try again" with the line on screen: ' + JSON.stringify(w1));
    L.expect(w1.shown_ms >= 1150 && w1.after_line_end_ms != null && w1.after_line_end_ms >= -60, 'the try-again line left before Jugnu\'s line ended or under 1.2 s: ' + JSON.stringify(w1));
    L.expect(w2.clips.includes(CLIP.sound_is_ur) && w2.clips.includes(P.tail(p2.prompt_audio)) && pf.right_shown, 'after the second wrong tap Jugnu did not say the line naming the sound with the right card shown: ' + JSON.stringify({ w2, right_shown: pf.right_shown }));
    L.expect(w2.shown_ms >= 1150 && w2.after_line_end_ms >= -60, 'the second-wrong feedback left before Jugnu\'s line ended or under 1.2 s: ' + JSON.stringify(w2));
    const right = await P.pickRun(page, ctx, { manual: true }, async (ph) => {
      await P.advance(ph, P.atPractice('practice'), 'the practice try');
      const p = (await ph.view()).practice;
      const s = await P.played(ph, p, 0, 'P2 sound');
      await P.untilT(ph, s.e + 200);
      const t0 = await P.now(ph);
      await P.tapCard(ph, p.target);
      let shownAt = null, goneAt = null;
      for (const end = t0 + 12000; await P.now(ph) < end; await L.sleep(50)) {
        const f = await P.T(ph).evaluate(() => !!document.querySelector('.sae-fb.sa-feedback'));
        if (f && !shownAt) shownAt = await P.now(ph);
        if (!f && shownAt) { goneAt = await P.now(ph); break; }
      }
      const a = (await P.au(ph)).filter((x) => x[0] >= t0);
      const ends = a.filter((x) => x[1] === 'ended' && x[0] <= (goneAt || Infinity) + 100).map((x) => x[0]);
      return { clips: a.filter((x) => x[1] === 'playing').map((x) => P.tail(x[2])), shown_ms: shownAt && goneAt ? goneAt - shownAt : null, after_line_end_ms: goneAt && ends.length ? goneAt - Math.max.apply(null, ends) : null };
    });
    L.expect(right.clips.includes(CLIP.right) && right.shown_ms >= 1150 && right.after_line_end_ms >= -60, 'after a right tap Jugnu did not say the right line, or it left early: ' + JSON.stringify(right));
    const mcq = await mcqPracticeCoachLed(page, ctx);
    L.expect((mcq.feedback_clips || []).includes(CLIP.try_again) || (mcq.feedback_clips || []).includes(CLIP.right), 'with sa_r28_mcq on, the spoken MCQ\'s practice feedback is not said by Jugnu coach-led: ' + JSON.stringify(mcq));
    const maths = await mathsCoachLed(page, ctx);
    L.expect(maths.feedback_events.length >= 1 && !maths.feedback_clips.some((c) => c === CLIP.try_again || c === CLIP.right || /^e3233aafd177/.test(c)), 'today\'s tap practice coach-led said its feedback: ' + JSON.stringify(maths));
    const off = await P.offCheck(page, ctx);
    L.expect(!off.error && off.battery.no_r28_task && off.battery.no_r28_ui && off.battery.old_task_as_committed, 'with both switches off the battery is not as before: ' + JSON.stringify(off).slice(0, 400));
    L.expect(off.tap && off.tap.practice_feedback_text != null && !off.tap.practice_feedback_clips.some((c) => /2ed0dc34cb95|fa3763d2b0ad|e3233aafd177/.test(c)), 'switches off: today\'s coach-led tap practice is not silent as before: ' + JSON.stringify(off.tap));
    return { wrong1: w1, wrong2: w2, right_shown: pf.right_shown, right, mcq, maths_tap: maths, off: { battery: off.battery, tap: off.tap } };
  },

  // coach-led: Jugnu says the picker's instruction (its example sound) and the ready lines; the coach's line still drawn;
  // the MCQ the same; every other task coach-led: only "the coach will instruct"; switches OFF: as before
  async CT289(page, ctx) {
    const pk = await P.pickRun(page, ctx, { manual: true }, async (ph, t) => {
      await P.advance(ph, (x) => x.phase === 'instruction', 'the picker\'s coach screen');
      const t0 = await P.now(ph) - 1500;
      const ia = P.tail(t.instruction.audio);
      await P.heard(ph, 'playing', ia, t0, 10000, 'the picker\'s instruction');
      const coachText = await P.T(ph).evaluate(() => Array.from(document.querySelectorAll('.sae-coach-text')).map((e) => e.textContent));
      const clipsI = (await P.au(ph)).filter((x) => x[0] >= t0 && x[1] === 'playing').map((x) => P.tail(x[2]));
      await P.advance(ph, (x) => x.phase === 'ready', 'the ready screen', 120000);
      const r0 = await P.now(ph);
      const ready = [t.script.test_intro, t.script.begin].filter((x) => x && x.audio).map((x) => P.tail(x.audio));
      for (const k of ready) await P.heard(ph, 'playing', k, r0 - 1500, 15000, 'the ready line ' + k);
      return { instruction_audio: ia, instruction_clips: clipsI, coach_text: coachText, ready_lines: ready, coach_line_expected: t.coach_text && t.coach_text.text };
    });
    L.expect(!pk.instruction_clips.includes(CLIP.coach_will_instruct), 'coach-led picker: Jugnu said the coach will instruct: ' + JSON.stringify(pk.instruction_clips));
    L.expect(pk.coach_text.some((x) => x.indexOf(pk.coach_line_expected) >= 0), 'the coach\'s own line is not drawn on the coach\'s screen: ' + JSON.stringify(pk.coach_text));
    const mcq = await mcqInstructionCoachLed(page, ctx);
    L.expect(mcq.instruction_said && mcq.ready_said && !mcq.clips.includes(CLIP.coach_will_instruct), 'with sa_r28_mcq on, coach-led, Jugnu does not say the MCQ\'s instruction and ready lines: ' + JSON.stringify(mcq));
    const maths = await mathsCoachLed(page, ctx);
    L.expect(maths.instruction_clips.includes(CLIP.coach_will_instruct) && !maths.instruction_clips.includes(maths.instruction_audio), 'another task coach-led: Jugnu said its instruction, or not that the coach will instruct: ' + JSON.stringify(maths));
    const off = await P.offCheck(page, ctx);
    L.expect(!off.error && off.battery.no_r28_task && off.battery.no_r28_ui && off.battery.old_task_as_committed && off.page.picker_seen === 0, 'with both switches off the battery is not as before: ' + JSON.stringify(off).slice(0, 400));
    L.expect(off.tap.instruction_clips.some((c) => /017ff4964563/.test(c)), 'switches off: a coach-led tap task\'s instruction is not "the coach will instruct" as before: ' + JSON.stringify(off.tap.instruction_clips));
    return { picker: pk, mcq, maths_tap: maths, off: { battery: off.battery, page: off.page, tap_instruction: off.tap.instruction_clips } };
  },

  // the practice names the sound after a second wrong tap («اس حرف کی آواز ہے:» + the item's own sound, the right card
  // shown); a right tap: the right line once, no sound repeated; English "The sound of this letter is:"; OFF as before
  async CT290(page, ctx) {
    const ur = await P.pickRun(page, ctx, {}, async (ph) => practiceFeedback(ph));
    const w2 = ur.wrong2, p2 = ur.p2;
    const iCarrier = w2.clips.indexOf(CLIP.sound_is_ur), iSound = w2.clips.lastIndexOf(P.tail(p2.prompt_audio));
    L.expect(iCarrier >= 0 && iSound > iCarrier && ur.right_shown, 'Urdu: after the second wrong tap Jugnu did not say «اس حرف کی آواز ہے:» then the same sound, the right card shown: ' + JSON.stringify({ clips: w2.clips, prompt: P.tail(p2.prompt_audio), right_shown: ur.right_shown }));
    L.expect(/اس حرف کی آواز ہے:/.test(w2.text || ''), 'Urdu: the line on screen does not carry «اس حرف کی آواز ہے:»: ' + w2.text);
    const fb = p2.feedback && p2.feedback.wrong;
    L.expect(Array.isArray(fb) && fb[1] && fb[1].audio === p2.prompt_audio && fb[1].text === p2.prompt_text, 'the named sound is not the item\'s own sound clip (never a letter\'s name): ' + JSON.stringify(fb));
    const right = await P.pickRun(page, ctx, {}, async (ph) => {
      await P.advance(ph, P.atPractice('practice'), 'the practice try');
      const p = (await ph.view()).practice;
      const s = await P.played(ph, p, 0, 'P2 sound');
      await P.untilT(ph, s.e + 200);
      const t0 = await P.now(ph);
      await P.tapCard(ph, p.target);
      await L.sleep(3500);
      return { clips: (await P.au(ph)).filter((x) => x[0] >= t0 && x[1] === 'playing').map((x) => P.tail(x[2])), prompt: P.tail(p.prompt_audio) };
    });
    L.expect(right.clips.filter((c) => c === CLIP.right).length === 1 && !right.clips.includes(right.prompt), 'a right tap: not the right line once without the sound: ' + JSON.stringify(right));
    const en = await P.pickRun(page, ctx, { lang: 'en', form: 'sa.coach.G3.A.en', id: P.PICK.en }, async (ph) => practiceFeedback(ph));
    const enFb = en.p2.feedback && en.p2.feedback.wrong;
    const enCarrier = enFb && enFb[0];
    L.expect(enCarrier && /The sound of this letter is:/.test(enCarrier.text) && en.wrong2.clips.includes(P.tail(enCarrier.audio)) && en.wrong2.clips.lastIndexOf(P.tail(en.p2.prompt_audio)) > en.wrong2.clips.indexOf(P.tail(enCarrier.audio)) && en.right_shown, 'English: after the second wrong tap Jugnu did not say "The sound of this letter is:" then the sound: ' + JSON.stringify({ clips: en.wrong2.clips, carrier: enCarrier, prompt: P.tail(en.p2.prompt_audio) }));
    const off = await P.offCheck(page, ctx);
    L.expect(!off.error && off.battery.no_r28_task && off.battery.no_r28_ui && off.battery.old_task_as_committed && off.page.picker_seen === 0, 'with sa_r28_letter_pick off the battery is not as before: ' + JSON.stringify(off).slice(0, 400));
    return { ur: { wrong2: w2, right_shown: ur.right_shown }, right, en: { wrong2: en.wrong2, carrier: enCarrier }, off: off.battery };
  },

  // coach-led: the big speaker plays only the item's sound again (recorded); 10 s after the sound with no tap Jugnu plays it
  // once more; Next 15 s after the last play; an item passed with Next is scored wrong
  async CT190(page, ctx) {
    return pickRun(page, ctx, { manual: true }, async (ph, t) => {
      await P.advance(ph, P.isRunning(), 'the first scored item');
      const it = (await ph.view()).item;
      const first = await P.played(ph, it, 0, 'item 1');
      const tR = await P.now(ph);
      await P.tapSel(ph, '.sae-pick-replay');
      const rp = await P.played(ph, it, tR, 'item 1 replay');
      const plays = (await P.au(ph)).filter((x) => x[0] >= tR && x[0] <= rp.e && x[1] === 'play').map((x) => P.tail(x[2]));
      L.expect(plays.length && plays.every((x) => x === P.tail(it.prompt_audio)), 'the big speaker played more than the item\'s sound: ' + plays.join(' '));
      L.expect(!plays.includes(P.tail(t.instruction && t.instruction.audio)), 'the big speaker played the instruction');
      const rev = (await P.evsOf(ph, ['replay'])).filter((e) => e.item_id === it.id);
      L.expect(rev.length === 1 && rev[0].value === 'child', 'the replay is not recorded once as the child\'s: ' + JSON.stringify(rev));
      // no tap: the auto replay 10 s after the (re)play ended
      let autoAt = null;
      for (const end = rp.e + 14000; !autoAt && await P.now(ph) < end; await L.sleep(150)) {
        const a = (await P.au(ph)).find((x) => x[0] > rp.e + 1000 && x[1] === 'play' && P.tail(x[2]) === P.tail(it.prompt_audio));
        if (a) autoAt = a[0];
      }
      L.expect(autoAt, 'Jugnu did not play the sound again by itself within 14 s of its end');
      const autoEv = (await P.evsOf(ph, ['replay'])).filter((e) => e.item_id === it.id && e.value === 'auto');
      L.expect(autoEv.length === 1, 'the auto replay is not logged once: ' + JSON.stringify(autoEv));
      const autoGap = autoAt - rp.e;
      L.expect(autoGap >= 9500 && autoGap <= 11500, 'the auto replay came ' + autoGap + ' ms after the sound ended, not 10 s');
      const ae = await P.heard(ph, 'ended', P.tail(it.prompt_audio), autoAt, 15000, 'the auto replay end');
      // Next: offered 15 s after the end of the last play, not before
      let nextAt = null;
      for (const end = ae + 20000; !nextAt && await P.now(ph) < end; await L.sleep(150)) {
        const v = await ph.view();
        if (v.offer_next) nextAt = await P.now(ph);
      }
      L.expect(nextAt, 'no Next 20 s after the last play');
      const nextGap = nextAt - ae;
      L.expect(nextGap >= 14500 && nextGap <= 16000, 'Next came ' + nextGap + ' ms after the last play ended, not 15 s');
      const third = (await P.au(ph)).filter((x) => x[0] > ae + 500 && x[1] === 'play' && P.tail(x[2]) === P.tail(it.prompt_audio));
      L.expect(!third.length, 'Jugnu played the sound by himself more than once');
      await P.tapSel(ph, '.sae-pick-head .sa-next');
      await P.nextItem(ph, it.id, 'the item after Next');
      const a = (await P.answers(ph)).filter((x) => x.item_id === it.id);
      L.expect(a.length === 1 && a[0].ok === false && a[0].value === 'skipped', 'the item passed with Next is not one wrong answer: ' + JSON.stringify(a));
      return { first_end_to_replay_ms: tR - first.e, auto_replay_after_ms: autoGap, next_after_last_play_ms: nextGap, answer: a[0], replay_events: (await P.evsOf(ph, ['replay'])).map((e) => e.value) };
    });
  },

  // RDF auto: P1 modelled (right card lit, none tappable, the sound then the model line once the clips are loaded or
  // after 5 s), Next, on by itself 2 s later; P2 wrong twice: try again once, then the right card shown
  async CT191(page, ctx) {
    return pickRun(page, ctx, {}, async (ph, t) => {
      const v1 = await P.advance(ph, P.atPractice('example'), 'the modelled practice');
      const tShown = await P.now(ph);
      const p1 = v1.practice;
      const cards = await P.T(ph).evaluate(() => Array.from(document.querySelectorAll('.sae-pick-cards .sae-opt')).map((b) => ({ v: b.getAttribute('data-value'), dis: b.disabled, model: b.classList.contains('is-model') })));
      L.expect(cards.length === 5 && cards.every((c) => c.dis), 'P1: not five cards all untappable: ' + JSON.stringify(cards));
      L.expect(cards.filter((c) => c.model).map((c) => c.v).join() === String(p1.target), 'P1: the lit card is not the right one only: ' + JSON.stringify(cards));
      await P.tapCard(ph, P.wrongOf(p1)); // a tap on a card does nothing
      const pa = await P.evsOf(ph, ['practice_answer']);
      L.expect(!pa.length, 'P1 took a tap as an answer: ' + JSON.stringify(pa));
      const pl = await P.played(ph, p1, tShown, 'P1 sound');
      L.expect(pl.s - tShown <= 5800, 'P1\'s sound started ' + (pl.s - tShown) + ' ms after the screen, past the 5 s cap');
      const m0 = await P.heard(ph, 'playing', P.tail(p1.model[0].audio), pl.e - 50, 10000, 'P1 model line');
      const mLast = p1.model[p1.model.length - 1].audio;
      const mEnd = await P.heard(ph, 'ended', P.tail(mLast), m0, 10000, 'P1 model line end');
      await P.T(ph).locator('.sae-pick-next').first().waitFor({ state: 'visible', timeout: 3000 });
      await ph.until((x) => x.practice && x.practice.id !== p1.id, 'P2 by itself', 6000);
      const tP2 = await P.now(ph);
      const autoGap = tP2 - mEnd;
      L.expect(autoGap >= 1700 && autoGap <= 3200, 'RDF auto: P1 moved on ' + autoGap + ' ms after the model line, not 2 s');
      const p2 = (await ph.view()).practice;
      const s2 = await P.played(ph, p2, mEnd, 'P2 sound');
      await P.untilT(ph, s2.e + 200);
      await P.tapCard(ph, P.wrongOf(p2, 0));
      await L.sleep(300);
      const fb1 = await P.T(ph).evaluate(() => { const f = document.querySelector('.sae-fb.sa-feedback'); return f ? { cls: f.className, text: f.textContent } : null; });
      L.expect(fb1 && /is-again/.test(fb1.cls), 'P2: no try-again line after the first wrong tap: ' + JSON.stringify(fb1));
      await ph.until((x) => x.practice && x.practice.id === p2.id, 'P2 again');
      await P.T(ph).waitForFunction(() => !document.querySelector('.sae-fb.sa-feedback') && Array.from(document.querySelectorAll('.sae-pick-cards .sae-opt')).every((b) => !b.disabled), null, { timeout: 15000 });
      await L.sleep(600);
      await P.tapCard(ph, P.wrongOf(p2, 1));
      await L.sleep(250);
      const shown = await P.T(ph).evaluate((tg) => { const c = Array.from(document.querySelectorAll('.sae-pick-cards .sae-opt')).find((b) => b.getAttribute('data-value') === tg); return c ? { right: c.classList.contains('is-right'), shown: c.classList.contains('is-shown') } : null; }, String(p2.target));
      L.expect(shown && shown.right && shown.shown, 'P2: the right card is not shown after the second wrong tap: ' + JSON.stringify(shown));
      await ph.until((x) => x.phase === 'ready', 'the ready screen after P2', 15000);
      const answers = (await P.evsOf(ph, ['practice_answer'])).map((e) => e.value);
      L.expect(answers.length === 2 && answers[0].ok === false && answers[0].try === 1 && answers[1].try === 2, 'P2 is not one try again then the right card: ' + JSON.stringify(answers));
      return { p1_sound_after_ms: pl.s - tShown, p1_auto_next_after_model_ms: autoGap, p2_answers: answers, p2_sound: s2, practice_model: (await P.evsOf(ph, ['practice_model'])).length };
    });
  },

  // a clip that cannot play (made to fail in the page: every play of it gets a URL that does not exist): its item is left
  // out, the next shows, earlier answers kept; a replay that cannot play leaves the item open; 5 lost of 10 → unrated;
  // the phone's voice never speaks
  async CT192(page, ctx) {
    const b = await L.battery(ctx).catch(() => null);
    return pickRun(page, ctx, {}, async (ph, t) => {
      const it = t.items;
      const fail = {};
      for (const k of [2, 3, 4, 5, 6]) fail[P.tail(it[k].prompt_audio)] = { okFirst: 0 };
      fail[P.tail(it[7].prompt_audio)] = { okFirst: 1 };
      await P.T(ph).evaluate((r) => { window.__fail = r; }, fail);
      await P.advance(ph, P.isRunning(), 'the first scored item');
      const seen = [];
      for (const k of [0, 1]) {
        await ph.until((x) => x.item && x.item.id === it[k].id, 'item ' + (k + 1));
        seen.push(it[k].id);
        const pl = await P.played(ph, it[k]);
        await P.untilT(ph, pl.e + 200);
        await P.tapCard(ph, it[k].target);
      }
      // items 3-7 lost: the run goes on to item 8 by itself
      const v8 = await ph.until((x) => x.phase !== 'running' || (x.item && x.item.id === it[7].id), 'item 8 after five lost items', 90000);
      L.expect(v8.item && v8.item.id === it[7].id, 'the run did not reach item 8: ' + v8.phase);
      const a8 = await P.answers(ph);
      const lost = a8.filter((x) => x.unavailable === 'clip').map((x) => x.item_id);
      L.expect(lost.join() === it.slice(2, 7).map((x) => x.id).join(), 'the lost items are not 3-7 left out: ' + JSON.stringify(a8));
      L.expect(a8.filter((x) => x.unavailable).every((x) => x.value === null && !('ok' in x && x.ok === false)), 'a lost item was scored: ' + JSON.stringify(a8));
      L.expect(a8[0].item_id === it[0].id && a8[0].ok === true && a8[1].item_id === it[1].id && a8[1].ok === true, 'the answers before the lost items were not kept: ' + JSON.stringify(a8.slice(0, 2)));
      // item 8: its first play is fine; its replay cannot play: the item stays and its cards still answer
      const pl8 = await P.played(ph, it[7]);
      await P.untilT(ph, pl8.e + 200);
      await P.tapSel(ph, '.sae-pick-replay');
      let lostRep = null;
      for (const end = Date.now() + 15000; !lostRep && Date.now() < end; await L.sleep(300)) lostRep = (await P.evsOf(ph, ['replay'])).find((e) => e.item_id === it[7].id && e.value === 'lost');
      L.expect(lostRep, 'the replay that could not play is not logged lost');
      const v = await ph.view();
      L.expect(v.item && v.item.id === it[7].id, 'the item left the screen after its replay could not play');
      await P.tapCard(ph, it[7].target);
      for (const k of [8, 9]) {
        await ph.until((x) => x.phase !== 'running' || (x.item && x.item.id === it[k].id), 'item ' + (k + 1));
        const pl = await P.played(ph, it[k]);
        await P.untilT(ph, pl.e + 200);
        await P.tapCard(ph, it[k].target);
      }
      await ph.until((x) => x.phase !== 'running', 'the part\'s end', 20000);
      const r = (await ph.results()).find((x) => x.task_id === t.id);
      const a = r && (await P.answers(ph).catch(() => null));
      const a8b = (r && r.answers ? r.answers : []).find((x) => x.item_id === it[7].id);
      L.expect(r && r.stop_reason === 'complete' && r.unavailable === 5 && r.presented === 5 && r.unrated === true, 'with five items unplayable the part is not run to its end unrated: ' + JSON.stringify(r && { stop: r.stop_reason, unavailable: r.unavailable, presented: r.presented, of_all: r.of_all, unrated: r.unrated, correct: r.correct }));
      const tts = (await P.au(ph)).filter((x) => x[1] === 'tts');
      L.expect(!tts.length, 'the phone\'s own voice spoke: ' + JSON.stringify(tts));
      const fails = (await P.au(ph)).filter((x) => x[1] === 'fail').length;
      return { result: { stop: r.stop_reason, unavailable: r.unavailable, presented: r.presented, of_all: r.of_all, unrated: r.unrated, correct: r.correct, attempted: r.attempted }, lost, item8_answer: a8b || null, failed_plays: fails, tts: 0, note: 'the unplayable clips are made to fail inside the page (their src swapped for a URL that does not exist): the service worker serves cached clips, which a network route cannot reach' };
    });
  },

  // a tap before the sound starts is logged (tap_before_sound), never scored; the item stays and the sound plays on; the
  // next tap after the start answers with pre_taps; in practice no feedback
  async CT247(page, ctx) {
    return pickRun(page, ctx, {}, async (ph, t) => {
      const out = {};
      // practice P2: an early tap gives no feedback
      await P.advance(ph, P.atPractice('practice'), 'the practice try');
      const p2 = (await ph.view()).practice;
      await P.tapCard(ph, P.wrongOf(p2));
      await L.sleep(250);
      const pfb = await P.T(ph).evaluate(() => !!document.querySelector('.sae-fb.sa-feedback'));
      const ppa = await P.evsOf(ph, ['practice_answer']);
      const ptb = (await P.evsOf(ph, ['tap_before_sound'])).filter((e) => e.item_id === p2.id);
      L.expect(!pfb && !ppa.length && ptb.length === 1, 'practice: the early tap got feedback or was not logged: ' + JSON.stringify({ feedback: pfb, practice_answers: ppa, logged: ptb }));
      out.practice = { early_logged: ptb[0], feedback: pfb };
      await P.advance(ph, P.isRunning(), 'the first scored item');
      const it = (await ph.view()).item;
      await P.tapCard(ph, P.wrongOf(it)); // before the sound has started (the item's sound starts 300 ms in, its speech later)
      await L.sleep(150);
      const tb = (await P.evsOf(ph, ['tap_before_sound'])).filter((e) => e.item_id === it.id);
      const a0 = (await P.answers(ph)).filter((x) => x.item_id === it.id);
      const pressed = await P.T(ph).locator('.sae-pick-cards .sae-opt.is-pressed').count();
      L.expect(tb.length === 1 && !a0.length && !pressed, 'the tap before the sound was scored or not logged: ' + JSON.stringify({ logged: tb, answers: a0, pressed }));
      L.expect((await ph.view()).item.id === it.id, 'the item left the screen after the early tap');
      const pl = await P.played(ph, it, 0, 'the item sound after the early tap');
      const paused = (await P.au(ph)).filter((x) => x[1] === 'pause' && x[0] > pl.s && x[0] < pl.e - 50 && P.tail(x[2]) === P.tail(it.prompt_audio));
      L.expect(!paused.length, 'the sound was stopped by the early tap');
      await P.tapCard(ph, it.target);
      await P.nextItem(ph, it.id);
      const a = (await P.answers(ph)).filter((x) => x.item_id === it.id);
      L.expect(a.length === 1 && a[0].ok === true && a[0].pre_taps === 1 && !a[0].tap_before_sound, 'the tap after the sound is not the answer with the early tap counted beside it: ' + JSON.stringify(a));
      out.item = { early_logged: tb[0], answer: a[0], sound: { start: pl.s, end: pl.e } };
      return { blocked: 'checked: practice P2 early tap logged (tap_before_sound) with no feedback and no practice answer; scored item early tap logged, never scored, item kept, its sound played on unpaused; the next tap answered with pre_taps 1 (tap_ms_src ' + a[0].tap_ms_src + '). Not driven: "without the sound\'s timing every tap answers as before" because (1) the timing map v5/prompt_timings.json is fetched through the page\'s service worker, which a Playwright route cannot reach, and (2) the leg as written contradicts the coded lead ruling (sa-ui.js pickMeta, SPEC A.4; unit test "no timing map (offline, tap_ms_src file): … + 200 ms is logged, never scored"): without the map the 300 ms lead-in still counts as before the sound — the spec line needs the parent\'s fix', evidence: out };
    });
  },
  // a tap during the sound, a tap after it, a replay then a tap: each item scored once by the letter tapped, with its
  // replays and tap time kept, no right/wrong shown; the switch OFF: the battery as before (offCheck, read once, last)
  async CT189(page, ctx) {
    const on = await pickRun(page, ctx, {}, async (ph, t) => {
      await P.advance(ph, P.isRunning(), 'the first scored item');
      const out = { items: [] };
      const fb = () => P.T(ph).evaluate(() => ({ right: document.querySelectorAll('.sae-pick .is-right, .sae-pick .is-tried, .sae-pick .is-shown').length, fb: Array.from(document.querySelectorAll('.sae-fb')).map((e) => e.textContent.trim()).filter(Boolean) }));
      // item 1: right card during its sound (past the pre-sound window)
      let v = await ph.view(); const it1 = v.item;
      const s1 = await P.heard(ph, 'playing', P.tail(it1.prompt_audio), 0, 10000, 'item 1 sound');
      await L.sleep(Math.max(0, s1 + 650 - await P.now(ph)));
      const playingAt = (await P.au(ph)).filter((x) => P.tail(x[2]) === P.tail(it1.prompt_audio) && x[1] === 'ended').length === 0;
      await P.tapCard(ph, it1.target);
      await P.tapCard(ph, P.wrongOf(it1)); // a second fast tap: not counted
      out.fb1 = await fb();
      // item 2: a wrong card after its sound ended
      await ph.until((x) => x.item && x.item.id !== it1.id, 'item 2');
      v = await ph.view(); const it2 = v.item;
      const e2 = await P.heard(ph, 'ended', P.tail(it2.prompt_audio), s1 + 1, 15000, 'item 2 sound end');
      await L.sleep(Math.max(0, e2 + 700 - await P.now(ph)));
      await P.tapCard(ph, P.wrongOf(it2, 1));
      out.fb2 = await fb();
      // item 3: the replay, then the right card after the replay ended
      await ph.until((x) => x.item && x.item.id !== it2.id, 'item 3');
      v = await ph.view(); const it3 = v.item;
      const e3 = await P.heard(ph, 'ended', P.tail(it3.prompt_audio), e2 + 1, 15000, 'item 3 sound end');
      await P.tapSel(ph, '.sae-pick-replay');
      await P.heard(ph, 'ended', P.tail(it3.prompt_audio), e3 + 1, 15000, 'item 3 replay end');
      await P.tapCard(ph, it3.target);
      await ph.until((x) => x.item && x.item.id !== it3.id, 'item 4');
      const a = await P.answers(ph);
      out.answers = a;
      const a1 = a.filter((x) => x.item_id === it1.id), a2 = a.filter((x) => x.item_id === it2.id), a3 = a.filter((x) => x.item_id === it3.id);
      L.expect(playingAt, 'item 1\'s sound had already ended when the tap was made: ' + JSON.stringify(await P.au(ph)));
      L.expect(a1.length === 1 && a1[0].ok === true && a1[0].value === it1.target, 'item 1 (right card during the sound, then a second fast tap) is not one right answer: ' + JSON.stringify(a1));
      L.expect(a2.length === 1 && a2[0].ok === false, 'item 2 (a wrong card after the sound) is not one wrong answer: ' + JSON.stringify(a2));
      L.expect(a3.length === 1 && a3[0].ok === true && a3[0].replays === 1, 'item 3 (one replay, then the right card) is not one right answer with replays 1: ' + JSON.stringify(a3));
      for (const x of [a1[0], a2[0], a3[0]]) L.expect(typeof x.replays === 'number' && typeof x.tap_ms === 'number', 'an answer without replays / tap_ms: ' + JSON.stringify(x));
      L.expect(a1[0].tap_ms <= 0 && a2[0].tap_ms >= 500, 'tap_ms does not say how long after the sound the tap came (during: ' + a1[0].tap_ms + ', after: ' + a2[0].tap_ms + ')');
      L.expect(!out.fb1.right && !out.fb1.fb.length && !out.fb2.right && !out.fb2.fb.length, 'right or wrong shown on a scored item: ' + JSON.stringify([out.fb1, out.fb2]));
      out.task = t.id;
      return out;
    });
    const off = await P.offCheck(page, ctx);
    L.expect(!off.error, 'the switch-OFF battery could not be read: ' + off.error);
    const b = off.battery;
    L.expect(b.no_r28_task && b.no_r28_ui && b.old_task_as_committed && b.lines_r28_out && b.lists.every((x) => x.has_old && !x.has_pick), 'with sa_r28_letter_pick off the served battery is not as before: ' + JSON.stringify(b));
    L.expect(off.page.picker_seen === 0 && off.page.first.id === 'ur.letter_sounds5' && off.page.first.mode === 'record' && /^(practice|running)$/.test(off.page.first.phase), 'with the switch off the letter sounds are not today\'s read-aloud screen: ' + JSON.stringify(off.page));
    return { on: { task: on.task, answers: on.answers.map((x) => ({ item: x.item_id, value: x.value, ok: x.ok, replays: x.replays, tap_ms: x.tap_ms, src: x.tap_ms_src })) }, off: { battery: b, page: off.page } };
  },
};
const order = { CT189: 50, CT287: 50, CT289: 50, CT290: 50, CT248: 20 };

module.exports = { runs, order };
