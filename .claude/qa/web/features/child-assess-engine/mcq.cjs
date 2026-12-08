// child-assess-engine/mcq — the spoken story questions (sa_r28_mcq; bd-kbo9h0.31.17), how they behave: the read-out, the
// held choice, the replay, the scores, the coach's fold, the practice story, the version and the switch-OFF legs.
// CT194 CT195 CT196 CT197 CT198 CT252 CT254 CT255 CT259 CT274 CT275 CT280. The fit on a phone is mcq-fit.cjs.
// The page is the served battery cut to the story questions (lib.cjs open: only), or with the story before them where a
// scenario needs the child's reading (coach-led: the coach taps Done and the last word read; no speech is scored on the
// phone). Every time is the phone's own clock: the audio log, the cards' class changes and the runner's answers.
'use strict';
const L = require('./lib.cjs');
const P = require('./_pick-lib.cjs');
const M = require('./_mcq-lib.cjs');

const SLACK = 200; // ms: a class change and the audio event it follows are separate tasks on the page

/** Each answer card lit only while its own clip plays, in order, never two at once: from the class log vs the audio log. */
function litCheck(moLog, clips, it, t0) {
  const bad = [];
  const rows = moLog.filter((m) => m[0] >= t0 && m[1] === it.id);
  rows.forEach((m, i) => {
    const s = m[2]; const end = rows[i + 1] ? rows[i + 1][0] : Infinity;
    const lit = [...s].map((c, k) => (c === 'S' || c === 'X' ? k : -1)).filter((k) => k >= 0);
    if (lit.length > 1) bad.push('cards ' + lit.map((k) => k + 1).join('+') + ' lit at once');
    lit.forEach((k) => { const c = clips[k]; if (!c) { bad.push('card ' + (k + 1) + ' lit with no clip of its own'); return; }
      if (m[0] < c.s - SLACK || end > c.e + SLACK) bad.push('card ' + (k + 1) + ' lit ' + (m[0] - c.s) + '..' + (end === Infinity ? '∞' : end - c.e) + ' ms against its clip'); });
  });
  clips.forEach((c, k) => { if (!rows.some((m) => (m[2][k] === 'S' || m[2][k] === 'X') && m[0] >= c.s - SLACK && m[0] <= c.e + SLACK)) bad.push('card ' + (k + 1) + ' never lit while its clip played'); });
  return bad;
}
/** the four option clips' plays after t0, in order */
async function optionClips(ph, it, t0) {
  const out = []; let from = t0;
  for (let k = 0; k < it.option_audio.length; k++) { const c = await M.clip(ph, it.option_audio[k], from, 20000, 'answer ' + (k + 1) + ' of ' + it.id); out.push(c); from = c.e; }
  return out;
}
const answersOf = (ph) => P.answers(ph);
const lastAns = async (ph, id) => (await M.ans(ph)).filter((a) => a[1] === 'answer' && a[2] === id).pop() || null;
async function waitAns(ph, id, ms = 15000) { for (const end = Date.now() + ms; Date.now() < end; await L.sleep(50)) { const a = await lastAns(ph, id); if (a) return a; } throw new Error('no answer recorded for ' + id + ' within ' + ms / 1000 + ' s'); }
async function waitNext(ph, ms) { for (const end = Date.now() + ms; Date.now() < end; await L.sleep(100)) { if ((await M.dom(ph)).next) return M.now(ph); } return null; }
const firstOf = async (ph, id) => { const m = (await M.mo(ph)).find((x) => x[1] === id); return m ? m[0] : null; };

// ── the switch-OFF legs (one OFF costs the server's hold: read once, last) ────────────────────────────────────────────
let offMemo = null;
function offMcq(page, ctx) { if (!offMemo) offMemo = offOnce(page, ctx).catch((e) => ({ error: String(e.message || e) })); return offMemo; }
async function offOnce(page, ctx) {
  return L.withSwitches(ctx, { sa_r28_mcq: null, sa_rdf_manual: true, sa_rdf_w3_forms: true }, (b) => !(b.ui || {}).r28_mcq && !b.tasks.some((t) => t.kind === 'mcq') && b.tasks.some((t) => t.id === M.COMP.ur), async () => {
    const b = await L.battery(ctx);
    const out = { battery: { no_mcq_task: !b.tasks.some((t) => t.kind === 'mcq'), rdf_auto_has_spoken: (b.rdf_auto || []).includes(M.COMP.ur), comp_mode: (b.tasks.find((t) => t.id === M.COMP.ur) || {}).mode } };
    // coach-led, the spoken story questions alone: asked aloud by Jugnu, answered aloud (the phone records), no MCQ screen
    const spoken = (block) => P.phone(page, ctx, { init: M.INIT }, async (ph) => {
      await ph.open({ only: [M.COMP.ur], block });
      await M.wrapRunner(ph);
      // the spoken questions' own practice ("say one, two, three": the fake microphone is heard) goes on with its Next
      let v = null;
      for (const end = Date.now() + 150000; Date.now() < end;) {
        v = await ph.view();
        if (/^(running|task_end|battery_end)$/.test(v.phase)) break;
        if (v.phase === 'oral_practice') { await P.T(ph).locator('.sae-screen button.sae-primary:enabled').first().click({ timeout: 2000 }).catch(() => {}); await L.sleep(1500); continue; }
        await P.advance(ph, (x) => x.phase !== v.phase, 'the spoken story question', 15000).catch(() => {});
      }
      const o = { phase: v.phase, kind: v.task && v.task.kind, mode: v.task && v.task.mode };
      if (v.phase !== 'running') return o;
      const it = v.item;
      o.question_said = !!(await P.heard(ph, 'playing', P.tail((it.prompt && it.prompt.audio) || it.prompt_audio || ''), 0, 15000).catch(() => null));
      await L.sleep(2500);
      o.screen = await P.T(ph).evaluate((lines) => ({ mcq_cards: document.querySelectorAll('.sae-mcq-opt').length, mcq_line: document.querySelectorAll('.sae-mcq-coach-line').length,
        line_text: Object.values(lines).some((l) => document.body.innerText.indexOf(l) >= 0), recording: !!document.querySelector('.sae-run-rec, .sae-mic.is-on, .sa-mic.is-on'),
        buttons: Array.from(document.querySelectorAll('.sae-screen button:not([disabled])')).map((b) => b.className.split(' ').filter((c) => /^sae-|^sa-/.test(c)).join('.') + ':' + b.textContent.trim().slice(0, 16)) }), M.LINE);
      // the child answers aloud (the fake microphone), then the screen's own button ends the answer; the answer kept for
      // that question has no since_fold_ms
      await L.sleep(3000);
      await P.T(ph).locator('.sae-screen button.sae-primary:enabled, .sae-screen button.sa-next:enabled').first().click({ timeout: 5000 }).catch(() => {});
      let a = [];
      for (const end = Date.now() + 20000; Date.now() < end && !a.length; await L.sleep(500)) {
        const snap = await P.T(ph).evaluate(() => { const s = window.__sae.runner.snapshot(); return JSON.parse(JSON.stringify((s.current && s.current.answers) || [])); }).catch(() => []);
        const done = (await ph.results()).flatMap((r) => r.answers || []);
        a = snap.concat(done).filter((x) => x && x.item_id === it.id);
      }
      o.answer = a[0] || null;
      o.no_since_fold = !!a[0] && !('since_fold_ms' in a[0]);
      return o;
    });
    out.page = await spoken('rdf_manual'); // coach-led: the coach reads the question (no clip), the child answers aloud
    out.auto = await spoken('rdf_auto'); // the child alone: Jugnu asks it aloud
    return out;
  }, { ms: 200000 });
}

const runs = {
  // Jugnu reads the question (cards dimmed, taps do nothing), then each answer with its own card lit; then all ready
  async CT194(page, ctx) {
    const on = await M.run(page, ctx, {}, async (ph) => {
      const v = await M.to(ph, M.atScored(0), 'the first story question');
      const it = v.item; const t0 = (await firstOf(ph, it.id)) || (await M.now(ph)) - 3000;
      const q = await M.clip(ph, it.prompt.audio, t0, 20000, 'the question');
      // a tap while the question is read: nothing is chosen
      const tq = await M.tapCard(ph, 2);
      await L.sleep(250);
      const afterTap = await M.dom(ph);
      const clips = await optionClips(ph, it, q.e);
      const done = await M.readEnd(ph);
      const moLog = await M.mo(ph);
      const ofIt = moLog.filter((m) => m[1] === it.id);
      // the state the cards carried into the question's clip, and every change while it played
      const duringQ = ofIt.filter((m) => m[0] < q.s).slice(-1).concat(ofIt.filter((m) => m[0] >= q.s && m[0] <= q.e)).map((m) => m[2]);
      const ex = { item: it.id, question: q, answers: clips, cards_while_question_read: duringQ, tap_in_question_at: tq - q.s, cards_after_that_tap: afterTap.cards, after_read: done };
      L.expect(duringQ.length && duringQ.every((s) => s === 'WWWW'), 'the cards were not all dimmed while the question was read: ' + JSON.stringify(duringQ), ex);
      L.expect(!/C/.test(afterTap.cards), 'a tap while the question was read chose a card: ' + afterTap.cards, ex);
      const lit = litCheck(moLog, clips, it, q.e);
      L.expect(!lit.length, 'the answers were not lit one by one with their own clips: ' + lit.join('; '), ex);
      L.expect(done.cards === 'RRRR' && done.replay === 'on', 'after the last answer: cards ' + done.cards + ', replay ' + done.replay, ex);
      const tr = await M.tap(ph, '.sae-mcq-replay');
      ex.replay_plays_question = !!(await P.heard(ph, 'playing', P.tail(it.prompt.audio), tr, 8000).catch(() => null));
      L.expect(ex.replay_plays_question, 'the replay button did not read the question again', ex);
      return ex;
    });
    const off = await offMcq(page, ctx);
    L.expect(!off.error, 'the switch-OFF leg could not run: ' + off.error, { on, off });
    L.expect(off.battery.no_mcq_task && off.battery.rdf_auto_has_spoken, 'with sa_r28_mcq off the battery still carries the MCQ: ' + JSON.stringify(off.battery), { on, off });
    const ok = (p) => p && p.phase === 'running' && p.mode === 'oral' && p.screen.mcq_cards === 0 && p.answer && p.answer.value === 'spoken';
    L.expect(ok(off.page) && ok(off.auto) && off.auto.question_said, 'with sa_r28_mcq off the story question is not asked aloud and answered aloud as before: ' + JSON.stringify({ coach_led: off.page, rdf_auto: off.auto }), { on, off });
    return { on, off: { battery: off.battery, coach_led: off.page, rdf_auto: off.auto } };
  },

  // a tap while the answers are read is held, the reading goes on; it stands 600 ms after the last answer
  async CT195(page, ctx) {
    return M.run(page, ctx, {}, async (ph) => {
      const v = await M.to(ph, M.atScored(0), 'the first story question');
      const it = v.item; const t0 = (await firstOf(ph, it.id)) || (await M.now(ph)) - 3000;
      const q = await M.clip(ph, it.prompt.audio, t0, 20000, 'the question');
      const c1 = await P.heard(ph, 'playing', P.tail(it.option_audio[1]), q.e, 15000, 'answer 2');
      const tTap = await M.tapCard(ph, 2);
      await L.sleep(150);
      const held = await M.dom(ph);
      const c3 = await P.heard(ph, 'playing', P.tail(it.option_audio[3]), c1, 15000, 'answer 4');
      await L.sleep(200);
      // while answer 4 is read: the chosen card 3 vs the lit card 4 vs the others
      const look = await P.T(ph).evaluate(() => Array.from(document.querySelectorAll('.sae-mcq-opt')).map((c) => { const cs = getComputedStyle(c); return { cls: c.className, bg: cs.backgroundColor, shadow: cs.boxShadow, outline: cs.outlineStyle + ' ' + cs.outlineWidth }; }));
      const tChange = await M.tapCard(ph, 0);
      const e3 = await P.heard(ph, 'ended', P.tail(it.option_audio[3]), c3, 15000, 'answer 4 end');
      const a = await waitAns(ph, it.id);
      const audio = await M.au(ph);
      const readOn = [2, 3].every((k) => audio.some((x) => x[1] === 'playing' && x[0] > tTap && P.tail(x[2]) === P.tail(it.option_audio[k])));
      const rgb = (s) => (s.match(/[\d.]+/g) || []).map(Number);
      const chroma = (s) => { const [r, g, b, al] = rgb(s); return al === 0 ? 0 : Math.max(r, g, b) - Math.min(r, g, b); };
      const ex = { item: it.id, held_after_tap: held.cards, tap_during_answer: 2, reading_went_on: readOn, styles: look, answer: a[3], stood_ms_after_last_answer: a[0] - e3, change_tap_at: tChange - e3 };
      L.expect(/[CX]/.test(held.cards[2]), 'the tapped card is not held chosen: ' + held.cards, ex);
      L.expect(readOn, 'Jugnu did not read the remaining answers after the tap', ex);
      L.expect(/is-chosen/.test(look[2].cls) && /is-speaking/.test(look[3].cls), 'the chosen / lit cards are not as expected while answer 4 is read: ' + look.map((x) => x.cls).join(' | '), ex);
      L.expect(chroma(look[2].bg) > Math.max(chroma(look[0].bg), chroma(look[1].bg), chroma(look[3].bg)), 'the chosen card is not filled brighter than every other card: ' + look.map((x) => x.bg).join(' | '), ex);
      L.expect(look[3].bg === look[0].bg && ((look[3].shadow !== 'none' && look[3].shadow !== look[0].shadow) || (!/^none/.test(look[3].outline) && look[3].outline !== look[0].outline)), 'the card being read is not only ringed: ' + JSON.stringify(look[3]) + ' vs ' + JSON.stringify(look[0]), ex);
      L.expect(a[3][0] === 0 && a[3][1] && a[3][1].changes === 1, 'the moved choice was not the one scored with one change: ' + JSON.stringify(a[3]), ex);
      L.expect(ex.stood_ms_after_last_answer >= 550 && ex.stood_ms_after_last_answer <= 1100, 'the choice stood ' + ex.stood_ms_after_last_answer + ' ms after the last answer ended, not 600', ex);
      // question 2: nothing tapped during the read-out; a later tap stands 600 ms on
      const v2 = await ph.until((x) => x.phase === 'running' && x.item && x.item.id !== it.id, 'question 2', 15000);
      await M.readEnd(ph, 40000, v2.item.id);
      await L.sleep(1500);
      const t2 = await M.tapCard(ph, 1);
      const a2 = await waitAns(ph, v2.item.id);
      ex.q2 = { item: v2.item.id, tapped_after_read: true, stood_ms_after_tap: a2[0] - t2, answer: a2[3] };
      L.expect(ex.q2.stood_ms_after_tap >= 550 && ex.q2.stood_ms_after_tap <= 1100, 'a tap after the read-out stood ' + ex.q2.stood_ms_after_tap + ' ms later, not 600', ex);
      return ex;
    });
  },
};

module.exports = { runs, order: {}, offMcq, litCheck, optionClips, waitAns, waitNext, lastAns, firstOf };
