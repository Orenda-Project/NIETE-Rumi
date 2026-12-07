// child-assess-engine/mcq-read — the spoken story questions (sa_r28_mcq; bd-kbo9h0.31.17): the replay, the scores, the
// skipped item's wait, the story's version, the probe's option 0 and the time since the coach's fold closed.
// CT196 CT197 CT198 CT252 CT254 CT259 CT280. Helpers: _mcq-lib.cjs, mcq.cjs (the shared OFF leg).
'use strict';
const L = require('./lib.cjs');
const P = require('./_pick-lib.cjs');
const M = require('./_mcq-lib.cjs');
const X = require('./mcq.cjs');

/** Read the story coach-led: Done after a moment, then the coach taps word n (0-based) as the last word read, confirms. */
async function readStory(ph, lastWord) {
  await M.to(ph, (v) => v.phase === 'running' && v.task && v.task.id === M.STORY.ur, 'the story');
  // the passage on the screen (its words joined), to tell which version the phone showed
  const shownText = await P.T(ph).evaluate(() => Array.from(document.querySelectorAll('.sae-passage .sae-w, .sae-passage [data-w], .sae-word')).map((e) => e.textContent.trim()).join(' ') || (document.querySelector('.sae-passage') || {}).textContent || '');
  await L.sleep(2500);
  await P.T(ph).locator('.sae-star').click();
  await ph.until((x) => x.phase === 'last_word', 'the last-word step', 20000);
  await P.T(ph).locator('.sae-word').nth(lastWord).click();
  await P.T(ph).locator('.sa-lw-confirm').click();
  return shownText;
}
/** which served version's passage the phone showed: the version whose passage holds the most of the shown words */
function versionOf(task, shownText) {
  const words = String(shownText).split(/\s+/).filter(Boolean);
  let best = null, n = -1;
  (task.variants || []).forEach((v) => { const t = (v.passage && v.passage.text) || ''; const k = words.filter((w) => t.indexOf(w) >= 0).length; if (k > n) { n = k; best = v.id; } });
  return words.length ? best : null;
}
const resultOf = async (ph, id) => (await ph.results()).find((r) => r.task_id === id) || null;

const runs = {
  // the replay reads it all again, keeps the choice, never greys the cards; Next and the auto replay wait again
  async CT196(page, ctx) {
    return M.run(page, ctx, { manual: true }, async (ph) => {
      const v = await M.to(ph, M.atScored(0), 'the first story question');
      const it = v.item; const task = v.task;
      await M.readEnd(ph, 40000, it.id);
      const tc = await M.tapCard(ph, 1);
      const tr = await M.tap(ph, '.sae-mcq-replay');
      const q = await M.clip(ph, it.prompt.audio, tr, 10000, 'the replayed question');
      // during the replayed question: a tap is a choice (the cards are not grey)
      const tq = await M.tapCard(ph, 2);
      const samples = [];
      for (let k = 0; k < 200; k++) { const d = await M.dom(ph); samples.push(d); if (d.replay === 'on' || d.cards.indexOf('P') >= 0) break; await L.sleep(60); }
      const clips = await X.optionClips(ph, it, q.s);
      const a = await X.waitAns(ph, it.id);
      const moLog = await M.mo(ph);
      const greyAfterReplay = moLog.filter((m) => m[1] === it.id && m[0] > tr && /W/.test(m[2])).map((m) => m[2]);
      const lit = X.litCheck(moLog, clips, it, q.e);
      const ex = { item: it.id, tap_before_replay: tc, replay_at: tr, question_again: q, answers_again: clips, replay_states: samples.map((d) => d.replay + ':' + d.cards), grey_after_replay: greyAfterReplay,
        answer: a[3], stood_ms_after_replay_end: a[0] - clips[3].e, tap_in_replayed_question_ms: tq - q.s };
      L.expect(samples.filter((d) => /[SX]/.test(d.cards) || d.listening).every((d) => d.replay === 'off'), 'the replay button could be pressed while the replay read: ' + ex.replay_states.join(' '), ex);
      L.expect(!lit.length, 'the replay did not light each card with its own clip: ' + lit.join('; '), ex);
      L.expect(!greyAfterReplay.length, 'cards were greyed during the replay: ' + greyAfterReplay.join(' '), ex);
      L.expect(a[3][0] === 2 && a[3][1].replays >= 1, 'the choice made during the replayed question did not stand with the replay counted: ' + JSON.stringify(a[3]), ex);
      L.expect(ex.stood_ms_after_replay_end >= 550 && ex.stood_ms_after_replay_end <= 1100, 'the choice stood ' + ex.stood_ms_after_replay_end + ' ms after the replay ended', ex);
      // the card chosen before the replay stayed chosen until the next tap moved it
      const ofIt = moLog.filter((m) => m[1] === it.id);
      // the state carried into the replay (the last change before it) and every change until the next tap
      const keptBefore = ofIt.filter((m) => m[0] <= tr).slice(-1).concat(ofIt.filter((m) => m[0] > tr && m[0] < tq)).map((m) => m[2]);
      ex.cards_between_replay_and_retap = keptBefore;
      L.expect(keptBefore.length && keptBefore.every((s) => /[CX]/.test(s[1]) && !/[CX]/.test(s[0] + s[2] + s[3])), 'the card chosen before the replay did not stay chosen: ' + keptBefore.join(' '), ex);
      // question 2: no choice; the child replays 3 s after the read-out; Next and the auto replay count from its end
      const v2 = await ph.until((x) => x.phase === 'running' && x.item && x.item.id !== it.id, 'question 2', 15000);
      const it2 = v2.item;
      await M.readEnd(ph, 40000, it2.id);
      await L.sleep(3000);
      const tr2 = await M.tap(ph, '.sae-mcq-replay');
      const q2 = await M.clip(ph, it2.prompt.audio, tr2, 10000, 'question 2 replayed');
      let nextDuring = false;
      for (let k = 0; k < 200; k++) { const d = await M.dom(ph); if (d.next) nextDuring = true; if (d.replay === 'on') break; await L.sleep(80); }
      const c2 = await X.optionClips(ph, it2, q2.s);
      const end2 = c2[3].e;
      const tNext = await X.waitNext(ph, 40000);
      const auto = (await M.au(ph)).find((x) => x[1] === 'playing' && x[0] > end2 && P.tail(x[2]) === P.tail(it2.prompt.audio));
      ex.q2 = { item: it2.id, replay_end: end2, next_during_replay: nextDuring, next_after_replay_end_ms: tNext == null ? null : tNext - end2, auto_replay_after_replay_end_ms: auto ? auto[0] - end2 : null, next_at_s: task.next_at_s, replay_at_s: task.replay_at_s };
      L.expect(!nextDuring, 'Next was offered during the replay', ex);
      L.expect(tNext != null && tNext - end2 >= 15000 - 300, 'Next came ' + ex.q2.next_after_replay_end_ms + ' ms after the replay ended, not its full 15 s', ex);
      L.expect(!auto || auto[0] - end2 >= task.replay_at_s * 1000 - 300, 'the auto replay came ' + ex.q2.auto_replay_after_replay_end_ms + ' ms after the replay ended', ex);
      return ex;
    });
  },

  // the phone scores each answer; the questions are the spoken ones; Next counts as wrong; the gate; lost clips
  async CT197(page, ctx) {
    const ex = {};
    // the questions asked are the spoken ones: the served MCQ's questions (every version) are the built spoken task's
    const b = await L.battery(ctx);
    const mcqT = b.tasks.find((t) => t.id === M.MCQ.ur);
    const raw = M.built(M.FORM.ur);
    const comp = raw.tasks.find((t) => t.id === M.COMP.ur);
    const ids = (t) => [].concat(t.items || [], ...(t.variants || []).map((v) => v.items || [])).map((i) => i.id + '|' + ((i.prompt && i.prompt.text) || i.prompt));
    const servedQ = Array.from(new Set(ids(mcqT))).sort(), spokenQ = Array.from(new Set(ids(comp))).sort();
    ex.same_questions = { served: servedQ.length, spoken: spokenQ.length, missing_from_mcq: spokenQ.filter((x) => !servedQ.includes(x)), extra_in_mcq: servedQ.filter((x) => !spokenQ.includes(x)) };
    L.expect(!ex.same_questions.missing_from_mcq.length && !ex.same_questions.extra_in_mcq.length, 'the MCQ does not ask the spoken questions: ' + JSON.stringify(ex.same_questions), ex);
    // scoring, coach-led: right after the read-out; wrong during answer 3; replay then right; no answer then Next
    ex.scores = await M.run(page, ctx, { manual: true }, async (ph) => {
      const o = {};
      let v = await M.to(ph, M.atScored(0), 'question 1');
      await M.readEnd(ph); await M.tapCard(ph, v.item.target_index);
      const a1 = await X.waitAns(ph, v.item.id);
      v = await ph.until((x) => x.phase === 'running' && x.item.id !== a1[2], 'question 2', 15000);
      const wrong = [0, 1, 2, 3].find((k) => k !== v.item.target_index);
      const q2 = await M.clip(ph, v.item.prompt.audio, (await X.firstOf(ph, v.item.id)) - 500, 20000, 'question 2');
      await P.heard(ph, 'playing', P.tail(v.item.option_audio[2]), q2.e, 15000, 'answer 3');
      await M.tapCard(ph, wrong);
      const a2 = await X.waitAns(ph, v.item.id);
      v = await ph.until((x) => x.phase === 'running' && x.item.id !== a2[2], 'question 3', 15000);
      await M.readEnd(ph); await M.tap(ph, '.sae-mcq-replay'); await L.sleep(300); await M.readEnd(ph);
      await M.tapCard(ph, v.item.target_index);
      const a3 = await X.waitAns(ph, v.item.id);
      v = await ph.until((x) => x.phase === 'running' && x.item.id !== a3[2], 'question 4', 15000);
      await M.readEnd(ph);
      const tn = await X.waitNext(ph, 40000);
      L.expect(tn, 'no Next on an unanswered question', o);
      await M.tap(ph, '.sae-mcq-next');
      await L.sleep(800);
      const snap = await P.answers(ph);
      o.answers = snap;
      const byId = (id) => snap.find((x) => x.item_id === id) || {};
      o.right = byId(a1[2]); o.wrong = byId(a2[2]); o.replayed = byId(a3[2]); o.next = byId(v.item.id);
      return o;
    });
    const s = ex.scores;
    L.expect(s.right.ok === true && s.wrong.ok === false && s.replayed.ok === true, 'the answers are not scored right / wrong on the phone: ' + JSON.stringify([s.right, s.wrong, s.replayed]), ex);
    L.expect(s.wrong.chosen_at_option === 3 && s.right.chosen_at_option == null && s.replayed.replays >= 1 && 'changes' in s.right, 'the answer\'s first-tap option / changes / replays are not recorded: ' + JSON.stringify([s.right, s.wrong, s.replayed]), ex);
    L.expect(s.next.ok === false, 'Next on an unanswered question does not count as wrong: ' + JSON.stringify(s.next), ex);
    // the gate, coach-led: a child who read 6 words is asked no question
    ex.gate = await M.run(page, ctx, { manual: true, only: [M.STORY.ur, M.MCQ.ur] }, async (ph) => {
      await readStory(ph, 5);
      const v = await P.advance(ph, (x) => (x.phase === 'running' && x.task && x.task.kind === 'mcq') || /^(task_end|battery_end)$/.test(x.phase) || (x.task && x.task.kind === 'mcq' && x.phase === 'practice'), 'past the story', 90000);
      await L.sleep(1500);
      const r = await resultOf(ph, M.MCQ.ur);
      return { reached: v.phase + ' ' + (v.task && v.task.id), mcq_result: r && { stop_reason: r.stop_reason, attempted: r.attempted }, questions_shown: (await M.mo(ph)).filter((m) => m[1] && /story\d?\.q|\.q\d/.test(m[1])).length };
    });
    L.expect(ex.gate.mcq_result && /no_line|skipped/.test(ex.gate.mcq_result.stop_reason) && !ex.gate.questions_shown, 'a child who read 6 words was asked questions: ' + JSON.stringify(ex.gate), ex);
    // lost clips, RDF auto: questions 4, 5 and 6's recordings unplayable → left out, the next one shows, the part not rated
    ex.lost = await M.run(page, ctx, {}, async (ph) => {
      const t = await P.T(ph).evaluate(() => JSON.parse(JSON.stringify(window.__sae.runner.view().task)));
      const lostIds = t.items.slice(3).map((i) => i.id);
      await P.T(ph).evaluate((keys) => { keys.forEach((k) => { window.__fail[k] = { okFirst: 0 }; }); }, t.items.slice(3).map((i) => P.tail(i.prompt.audio)));
      for (let n = 0; n < 3; n++) { await M.to(ph, M.atScored(n), 'question ' + (n + 1)); await M.answerOn(ph); }
      await P.advance(ph, (x) => /^(task_end|battery_end)$/.test(x.phase), 'the end of the questions', 120000);
      const r = await resultOf(ph, M.MCQ.ur);
      const snap = await P.answers(ph).catch(() => []);
      const shown = Array.from(new Set((await M.mo(ph)).map((m) => m[1]).filter(Boolean)));
      return { lost: lostIds, result: r && { presented: r.presented, unavailable: r.unavailable, of_all: r.of_all, unrated: r.unrated, correct: r.correct, attempted: r.attempted, incorrect: r.incorrect }, answers: snap, shown };
    });
    const r = ex.lost.result || {};
    L.expect(r.presented === 3 && r.unavailable === ex.lost.lost.length && r.unrated === true, 'with three questions\' recordings lost the part is not kept unrated: ' + JSON.stringify(r), ex);
    L.expect(r.attempted === 3 && (r.incorrect || 0) === 0, 'a lost question counted as asked or wrong: ' + JSON.stringify(r), ex);
    return { blocked: 'checked: ' + JSON.stringify(ex).slice(0, 2500) + '. Not driven: "or stopped on the story\'s first line" — on the W3 story the coach taps the last word read and marks no word, so the passage never ends early_stop_first_line (sa-core.js: first_line_correct counts marked items); the < 10 words leg is driven above' };
  },

  // coach-led: Jugnu reads from the phone; the coach sees the words folded, the right one not marked
  async CT198(page, ctx) {
    return M.run(page, ctx, { manual: true }, async (ph) => {
      const v = await M.to(ph, M.atScored(0), 'the first story question');
      const it = v.item; const t0 = (await X.firstOf(ph, it.id)) - 500;
      const q = await M.clip(ph, it.prompt.audio, t0, 20000, 'the question');
      const clips = await X.optionClips(ph, it, q.e);
      const fold = await P.T(ph).evaluate(() => { const d = document.querySelector('details.sae-mcq-coach'); if (!d) return null;
        return { open: d.open, text: d.innerText || d.textContent, html: d.innerHTML, q: (d.querySelector('.sae-coach-line') || {}).textContent, lis: Array.from(d.querySelectorAll('li')).map((li) => ({ text: li.textContent, cls: li.className, attrs: Array.from(li.attributes).map((a) => a.name) })) }; });
      const ex = { item: it.id, question_clip: q, answer_clips: clips, fold: fold && { open: fold.open, q: fold.q, lis: fold.lis } };
      L.expect(fold && !fold.open, 'the coach\'s fold is not there, folded: ' + JSON.stringify(ex.fold), ex);
      L.expect(fold.q === it.prompt.text && fold.lis.length === 4 && fold.lis.every((li, k) => li.text === String(it.options[k])), 'the fold does not hold the question and the four answers: ' + JSON.stringify(ex.fold), ex);
      L.expect(fold.lis.every((li) => li.cls === fold.lis[0].cls && li.attrs.join() === fold.lis[0].attrs.join()) && !/is-right|is-key|target|✓|✔/.test(fold.html), 'the fold marks an answer: ' + JSON.stringify(fold.lis), ex);
      return ex;
    });
  },

  // a skipped item carries wait_ms (the child's own run: 30 s or more; the coach's quick Next: a few seconds)
  async CT252(page, ctx) {
    const one = (manual) => M.run(page, ctx, { manual }, async (ph) => {
      const v = await M.to(ph, M.atScored(0), 'the first story question');
      const it = v.item;
      await M.readEnd(ph, 40000, it.id);
      const tn = await X.waitNext(ph, 60000);
      L.expect(tn, 'no Next on an unanswered question', {});
      await M.tap(ph, '.sae-mcq-next');
      await L.sleep(800);
      const a = (await P.answers(ph)).find((x) => x.item_id === it.id) || null;
      const lastEnd = (await M.au(ph)).filter((x) => x[1] === 'ended' && it.option_audio.concat([it.prompt.audio]).some((k) => P.tail(k) === P.tail(x[2]))).map((x) => x[0]).pop();
      return { item: it.id, answer: a, next_offered_ms_after_last_play: tn - lastEnd };
    });
    const auto = await one(false);
    const coach = await one(true);
    // another tapped task (maths, today's): its skipped item has no wait_ms
    const maths = await M.run(page, ctx, { manual: true, only: ['ma.discrimination2'] }, async (ph) => {
      await P.advance(ph, (x) => x.phase === 'running', 'the maths tap items', 120000);
      const v = await ph.view();
      for (const end = Date.now() + 40000; Date.now() < end; await L.sleep(200)) if ((await ph.view()).offer_next) break;
      await P.T(ph).locator('.sa-next:visible').first().click({ timeout: 5000 });
      await L.sleep(800);
      return { item: v.item.id, answer: (await P.answers(ph)).find((x) => x.item_id === v.item.id) || null };
    });
    const ex = { rdf_auto: auto, coach_led: coach, maths };
    for (const [k, r] of [['RDF auto', auto], ['coach-led', coach]]) {
      L.expect(r.answer && r.answer.ok === false && r.answer.value === 'skipped', k + ': the skipped question is not recorded as skipped: ' + JSON.stringify(r.answer), ex);
      L.expect(typeof r.answer.wait_ms === 'number', k + ': the skip carries no wait_ms: ' + JSON.stringify(r.answer), ex);
    }
    L.expect(auto.answer.wait_ms >= 30000, 'the child\'s own run skipped after ' + auto.answer.wait_ms + ' ms, not 30 s or more', ex);
    L.expect(maths.answer && maths.answer.value === 'skipped' && !('wait_ms' in maths.answer), 'the maths tap task\'s skip changed: ' + JSON.stringify(maths.answer), ex);
    L.expect(coach.next_offered_ms_after_last_play >= 14500 && Math.abs(coach.answer.wait_ms - coach.next_offered_ms_after_last_play) < 1500, 'the coach\'s skip reads ' + coach.answer.wait_ms + ' ms, not the time since the last play (' + coach.next_offered_ms_after_last_play + ')', ex);
    return { blocked: 'checked: ' + JSON.stringify(ex).slice(0, 1800) + '. Not driven: "a coach\'s quick Next a few seconds" — on the page the coach\'s Next is first offered 15 s after the last play (CT248), so the quickest coach skip this lane can make reads ' + coach.answer.wait_ms + ' ms; a skip a few seconds after the read-out exists only as runner.skip() in dashboard/tests/sa-r28-skip-wait.service.test.js' };
  },

  // the story's result and the questions' result name the same version; with no rotation both say null
  async CT254(page, ctx) {
    const drive = () => M.run(page, ctx, { manual: true, only: [M.STORY.ur, M.MCQ.ur] }, async (ph) => {
      const story = (await L.battery(ctx)).tasks.find((t) => t.id === M.STORY.ur);
      const shown = versionOf(story, await readStory(ph, 40)) || null;
      for (;;) {
        const v = await P.advance(ph, (x) => (x.phase === 'running' && x.task && x.task.kind === 'mcq') || x.phase === 'battery_end', 'the questions', 150000);
        if (v.phase !== 'running') break;
        await M.answerOn(ph);
      }
      const rs = await ph.results();
      const st = rs.find((r) => r.task_id === M.STORY.ur) || {}, mq = rs.find((r) => r.task_id === M.MCQ.ur) || {};
      return { shown, story: { has: 'variant' in st, variant: st.variant }, questions: { has: 'variant' in mq, variant: mq.variant, attempted: mq.attempted } };
    });
    const rot = await drive();
    const ex = { rotation: rot };
    L.expect(rot.story.has && rot.questions.has && rot.story.variant === rot.shown && rot.questions.variant === rot.shown && rot.shown, 'the results do not both name the version shown: ' + JSON.stringify(rot), ex);
    // rotation off: the battery route drops the versions (sa-battery-switches.js: no variants[]), after its hold
    ex.no_rotation = await L.withSwitches(ctx, { sa_passage_rotation: null }, (b) => !(b.tasks.find((t) => t.id === M.STORY.ur) || {}).variants && !(b.tasks.find((t) => t.id === M.MCQ.ur) || {}).variants, () => drive(), { ms: 200000 });
    const nr = ex.no_rotation;
    L.expect(nr.story.has && nr.questions.has && nr.story.variant === null && nr.questions.variant === null, 'with no rotation the results do not both say null: ' + JSON.stringify(nr), ex);
    return ex;
  },

  // ?probe=1: the question is option 0 (hl 0 at its clip's start and end, no card lit); a choice then is chosen_at_option 0
  async CT259(page, ctx) {
    return M.run(page, ctx, { qs: { probe: '1' } }, async (ph) => {
      await ph.page.evaluate(() => { const d = console.debug; window.__dbg = []; console.debug = function () { window.__dbg.push([Date.now(), Array.from(arguments).join(' ')]); return d.apply(console, arguments); }; });
      const v = await M.to(ph, M.atScored(0), 'the first story question');
      const it = v.item;
      const q = await M.clip(ph, it.prompt.audio, (await X.firstOf(ph, it.id)) - 500, 20000, 'the question');
      const tq = await M.tapCard(ph, 1); // the first reading of the question: ignored
      await L.sleep(250);
      const ignored = await M.dom(ph);
      await M.readEnd(ph, 40000, it.id);
      const dbg = await P.T(ph).evaluate(() => window.__dbg.slice());
      const hl0 = dbg.filter((d) => /^hl 0\b/.test(d[1]) && d[0] >= q.s - 300 && d[0] <= q.e + 600);
      const moLog = await M.mo(ph);
      const litInQ = moLog.filter((m) => m[1] === it.id && m[0] >= q.s && m[0] <= q.e && /[SX]/.test(m[2])).map((m) => m[2]);
      // a replay, and a tap while its question is read: chosen_at_option 0
      const tr = await M.tap(ph, '.sae-mcq-replay');
      const rq = await P.heard(ph, 'playing', P.tail(it.prompt.audio), tr, 8000, 'the replayed question');
      await L.sleep(400);
      await M.tapCard(ph, 2);
      const a1 = await X.waitAns(ph, it.id, 30000);
      // question 2: answer 1's clip slow to start (1.5 s, as a phone fetching it); a tap after the question's swallow and
      // before answer 1 lights is chosen_at_option 0
      const v2 = await ph.until((x) => x.phase === 'running' && x.item.id !== it.id, 'question 2', 15000);
      await P.T(ph).evaluate((k) => { window.__slow[k] = 1500; }, P.tail(v2.item.option_audio[0]));
      // (set while question 2's own clip is still to be read: answer 1 is played after it and the 600 ms swallow)
      const q2 = await M.clip(ph, v2.item.prompt.audio, (await X.firstOf(ph, v2.item.id)) - 500, 20000, 'question 2');
      const aud = await M.au(ph);
      const opt1Play = aud.find((x) => x[1] === 'play' && x[0] >= q2.e && x[0] <= q2.e + 1400);
      await P.T(ph).waitForFunction((t) => Date.now() >= t, q2.e + 1000, { timeout: 5000 }).catch(() => {});
      const tt = await M.tapCard(ph, 3);
      const litAtTap = (await M.dom(ph)).cards;
      const a2 = await X.waitAns(ph, v2.item.id, 30000);
      const ex = { item: it.id, hl0, probe_lines: dbg.slice(0, 12), question: q, lit_while_question: litInQ, first_reading_tap_ignored: ignored.cards, replay_question_at: rq,
        replay_choice: a1[3], q2: { item: v2.item.id, question_end: q2.e, tap_ms_after_question_end: tt - q2.e, answer1_play_logged: !!opt1Play, cards_at_tap: litAtTap, answer: a2[3] } };
      L.expect(hl0.length >= 2 && Math.abs(hl0[0][0] - q.s) < 300 && Math.abs(hl0[hl0.length - 1][0] - q.e) < 300, 'the probe did not log hl 0 at the question clip\'s start and end: ' + JSON.stringify(hl0) + ' vs ' + JSON.stringify(q), ex);
      L.expect(!litInQ.length, 'a card lit while the question was read: ' + litInQ.join(' '), ex);
      L.expect(!/C/.test(ignored.cards), 'a tap during the question\'s first reading was taken: ' + ignored.cards, ex);
      L.expect(a1[3][1].chosen_at_option === 0, 'a choice while the replayed question was read is not chosen_at_option 0: ' + JSON.stringify(a1[3]), ex);
      L.expect(!/[SX]/.test(litAtTap) && a2[3][1].chosen_at_option === 0, 'a choice before the first answer lit is not chosen_at_option 0: ' + JSON.stringify(ex.q2), ex);
      return ex;
    });
  },

  // since_fold_ms: ~400 after the coach's fold closed, null where no fold closed, absent with the switch off
  async CT280(page, ctx) {
    const on = await M.run(page, ctx, { manual: true }, async (ph) => {
      const v = await M.to(ph, M.atScored(0), 'the first story question');
      const it = v.item;
      await M.readEnd(ph, 40000, it.id);
      await M.openFold(ph);
      await L.sleep(500);
      const tc = await M.openFold(ph); // the summary again: closes it
      await P.T(ph).waitForFunction((t) => Date.now() >= t, tc + 400, { timeout: 3000 });
      const tt = await M.tapCard(ph, it.target_index);
      const a1 = await X.waitAns(ph, it.id);
      const v2 = await ph.until((x) => x.phase === 'running' && x.item.id !== it.id, 'question 2', 15000);
      await M.readEnd(ph, 40000, v2.item.id);
      await M.tapCard(ph, 0);
      const a2 = await X.waitAns(ph, v2.item.id);
      const snap = await P.answers(ph);
      return { closed_at: tc, tap_ms_after_close: tt - tc, after_fold: a1[3][1], no_fold: a2[3][1], kept: snap.map((x) => ({ item: x.item_id, since_fold_ms: x.since_fold_ms })) };
    });
    const off = await X.offMcq(page, ctx);
    const ex = { on, off: off.page || off };
    const s = on.after_fold.since_fold_ms;
    L.expect(typeof s === 'number' && Math.abs(s - on.tap_ms_after_close) < 120 && s >= 300 && s <= 600, 'the answer after the fold closed keeps since_fold_ms ' + s + ' (tapped ' + on.tap_ms_after_close + ' ms after the close)', ex);
    L.expect(on.no_fold.since_fold_ms === null, 'an answer with no fold closed keeps since_fold_ms ' + on.no_fold.since_fold_ms, ex);
    L.expect(!off.error && off.page && off.page.answer, 'the switch-OFF answer could not be made: ' + JSON.stringify(off).slice(0, 600), ex);
    L.expect(off.page.no_since_fold, 'with sa_r28_mcq off the answer has since_fold_ms: ' + JSON.stringify(off.page.answer), ex);
    return ex;
  },
};

const order = { CT196: 22, CT197: 23, CT198: 24, CT252: 25, CT259: 26, CT280: 96, CT254: 97 };
module.exports = { runs, order, readStory, versionOf };
