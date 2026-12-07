// child-assess-engine/mcq-fold — the spoken story questions (sa_r28_mcq; bd-kbo9h0.31.17): the coach's modal fold and the
// practice story's own step. CT255 CT274 CT275. Helpers: _mcq-lib.cjs; mcq.cjs (answer waits).
'use strict';
const L = require('./lib.cjs');
const P = require('./_pick-lib.cjs');
const M = require('./_mcq-lib.cjs');
const X = require('./mcq.cjs');

// an event's facets sit beside its type (sa-core.js ev: { type, task_id, item_id, by, card, ms, audio, … }); value too
const ofType = async (ph, types) => (await ph.events()).filter((e) => types.includes(e.type)).map((e) => { const o = Object.assign({}, e.value && typeof e.value === 'object' ? e.value : {}, e); delete o.session_id; delete o.seq; delete o.at; return o; });
const val = (e) => e;

/** The practice passage step, to its end: what played, what the screen showed (sampled), what a tap on the story did. */
async function passageStep(ph, o) {
  o = o || {};
  const v = await M.to(ph, M.atPassage, 'the practice story');
  const it = v.practice;
  const key = it.passage.audio;
  const p1 = await P.heard(ph, 'playing', P.tail(key), (await M.now(ph)) - 4000, 15000, 'the practice story');
  const look = await M.dom(ph);
  const g = await M.geo(ph);
  await L.sleep(600);
  await M.tap(ph, '.sae-mcq-passage'); // a tap on the story: nothing moves on
  await L.sleep(400);
  const afterTap = await M.dom(ph);
  const e1 = await P.heard(ph, 'ended', P.tail(key), p1, 20000, 'the practice story end');
  const out = { item: it.id, passage_text: it.passage.text, passage_clip: P.tail(key), step_screen: look, step_geo: { passage: g.passage, cards: g.cards.length }, after_story_tap: afterTap, story: { s: p1, e: e1 } };
  if (o.replay) {
    // the child's replay inside the 600 ms after the story's end: the story again, nothing else
    const tr = await M.tap(ph, '.sae-mcq-replay');
    const p2 = await P.heard(ph, 'playing', P.tail(key), tr, 8000, 'the story again').catch(() => null);
    out.replay = { at_ms_after_end: tr - e1, story_again: p2 };
    if (o.coachNext && p2) {
      await L.sleep(500);
      out.next_drawn = (await M.dom(ph)).next;
      out.next_tap = await M.tap(ph, '.sae-mcq-next').catch((e) => 'no Next: ' + e.message);
    }
    if (p2 && !o.coachNext) out.replay.e = await P.heard(ph, 'ended', P.tail(key), p2, 20000, 'the story again, end');
  }
  const qs = await P.heard(ph, 'playing', P.tail(it.prompt.audio), e1, 20000, 'the practice question');
  const clips = await X.optionClips(ph, it, qs);
  const between = (await M.au(ph)).filter((x) => x[1] === 'playing' && x[0] > e1 && x[0] < qs).map((x) => P.tail(x[2]));
  const g2 = await M.geo(ph);
  out.question = { start: qs, ms_after_story_end: qs - ((out.replay && out.replay.e) || e1), between, answers: clips.length, screen: await M.dom(ph), fold_kids: g2.fold && g2.fold.body_kids,
    fold_text: await P.T(ph).evaluate(() => { const d = document.querySelector('.sae-mcq-coach-body'); return d ? d.textContent : null; }), passage_on_screen: !!g2.passage };
  return out;
}

const runs = {
  // coach-led: the open fold is modal; a double tap's second half is a ghost; every open has its close; RDF auto: no fold
  async CT255(page, ctx) {
    // on a tablet: on a 360x640 phone the open fold lies over all four cards (the element under each card's centre is the
    // fold's own list), so a tap there is a tap on the fold, and its close rightly names no card (read below, phone)
    const coach = await M.run(page, ctx, { manual: true, viewport: { width: 800, height: 1280 } }, async (ph) => {
      const o = {};
      let v = await M.to(ph, M.atScored(0), 'the first story question');
      const it = v.item;
      const q = await M.clip(ph, it.prompt.audio, (await X.firstOf(ph, it.id)) - 500, 20000, 'the question');
      await P.heard(ph, 'playing', P.tail(it.option_audio[1]), q.e, 15000, 'answer 2');
      await M.openFold(ph);
      await L.sleep(200);
      o.open = await M.dom(ph);
      o.under_card_centres = await P.T(ph).evaluate(() => Array.from(document.querySelectorAll('.sae-mcq-opt')).map((c) => { const b = c.getBoundingClientRect(); const a = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return a === c || c.contains(a) ? 'card' : (a && a.closest('details') ? 'fold' : 'other'); }));
      const tc = await M.tapCard(ph, 2); // closes only
      await L.sleep(120);
      o.after_close_tap = await M.dom(ph);
      await M.tapCard(ph, 3); // within 300 ms of the close: a ghost
      await L.sleep(500);
      o.after_ghost = await M.dom(ph);
      o.ghost_ms = null;
      await M.tapCard(ph, 1); // the next tap answers as usual
      await L.sleep(150);
      o.after_answer_tap = await M.dom(ph);
      const clips = await X.optionClips(ph, it, q.e);
      o.read_out = clips.map((c, k) => ({ k: k + 1, s: c.s, e: c.e }));
      o.read_on = clips.every((c, k) => k === 0 || c.s >= clips[k - 1].e);
      const a1 = await X.waitAns(ph, it.id);
      o.answer1 = a1[3];
      // question 2: the fold closes on the replay, on Jugnu, on blank space, on the summary; Next while it is open
      v = await ph.until((x) => x.phase === 'running' && x.item.id !== it.id, 'question 2', 15000);
      const it2 = v.item;
      await M.readEnd(ph, 40000, it2.id);
      const t2 = await M.now(ph);
      o.closers = {};
      for (const [name, sel] of [['replay', '.sae-mcq-replay'], ['jugnu', '.sae-mcq-jugnu'], ['blank', '.sae-mcq-q'], ['summary', 'details.sae-mcq-coach > summary']]) {
        await M.openFold(ph); await L.sleep(400);
        const before = await M.dom(ph);
        await M.tap(ph, sel); await L.sleep(500);
        const after = await M.dom(ph);
        o.closers[name] = { open_before: before.fold, after: after.fold, replay_state: after.replay, cards: after.cards };
      }
      o.replays_logged_q2 = (await ofType(ph, ['replay'])).filter((e) => val(e).item_id === it2.id).length;
      o.question_replayed = (await M.au(ph)).filter((x) => x[1] === 'playing' && x[0] > t2 && P.tail(x[2]) === P.tail(it2.prompt.audio)).length;
      const tn = await X.waitNext(ph, 40000);
      await M.openFold(ph); await L.sleep(400);
      await M.tap(ph, '.sae-mcq-next'); await L.sleep(500);
      o.next_with_fold = { offered: !!tn, after: await M.dom(ph), item: (await ph.view()).item.id === it2.id };
      // the question changing closes it: a choice, the fold opened inside the 600 ms before it stands
      await M.tapCard(ph, 0); await L.sleep(150);
      await M.openFold(ph);
      await X.waitAns(ph, it2.id);
      await L.sleep(800);
      o.events = (await ofType(ph, ['fold_open', 'fold_close', 'ghost_tap'])).map((e) => Object.assign({ type: e.type }, val(e)));
      return o;
    });
    const phone = await M.run(page, ctx, { manual: true }, async (ph) => {
      const v = await M.to(ph, M.atScored(0), 'the first story question');
      await M.readEnd(ph, 40000, v.item.id);
      await M.openFold(ph); await L.sleep(400);
      const under = await P.T(ph).evaluate(() => Array.from(document.querySelectorAll('.sae-mcq-opt')).map((c) => { const b = c.getBoundingClientRect(); const a = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return a === c || c.contains(a) ? 'card' : (a && a.closest('details') ? 'fold' : 'other'); }));
      await M.tapCard(ph, 2); await L.sleep(400);
      const close = (await ofType(ph, ['fold_close'])).pop();
      return { under_card_centres_360x640: under, close: close && { by: close.by, card: close.card }, after: await M.dom(ph) };
    });
    const auto = await M.run(page, ctx, {}, async (ph) => {
      const v = await M.to(ph, M.atScored(0), 'the first story question');
      await M.readEnd(ph, 40000, v.item.id);
      const t = await M.tapCard(ph, 2);
      const a = await X.waitAns(ph, v.item.id);
      return { fold: await P.T(ph).locator('details.sae-mcq-coach').count(), answered_ms_after_tap: a[0] - t, answer: a[3] };
    });
    const c = coach;
    const ex = { coach_tablet: coach, phone_360x640: phone, auto };
    L.expect(c.under_card_centres.every((x) => x === 'card'), 'on the tablet the open fold covers a card: ' + c.under_card_centres.join(' '), ex);
    L.expect(phone.close && phone.close.by === 'tap' && phone.after.fold === 'closed' && !/[CX]/.test(phone.after.cards), 'on the phone a tap with the fold open did more than close it: ' + JSON.stringify(phone), ex);
    L.expect(c.open.fold === 'open', 'the fold did not open: ' + JSON.stringify(c.open), ex);
    L.expect(c.after_close_tap.fold === 'closed' && !/[CX]/.test(c.after_close_tap.cards) && c.after_close_tap.cards.length === 4, 'a card tap with the fold open did more than close it: ' + JSON.stringify(c.after_close_tap), ex);
    L.expect(!/[CX]/.test(c.after_ghost.cards), 'the second tap within 300 ms of the close chose a card: ' + c.after_ghost.cards, ex);
    L.expect(/[CX]/.test(c.after_answer_tap.cards[1]) && c.answer1[0] === 1, 'the tap after the ghost window did not answer: ' + JSON.stringify([c.after_answer_tap, c.answer1]), ex);
    L.expect(c.read_on, 'the read-out was interrupted by the fold: ' + JSON.stringify(c.read_out), ex);
    for (const [k, r] of Object.entries(c.closers)) L.expect(r.open_before === 'open' && r.after === 'closed' && !/[CX]/.test(r.cards), 'a tap on the ' + k + ' with the fold open did more than close it: ' + JSON.stringify(r), ex);
    L.expect(c.replays_logged_q2 === 0 && c.question_replayed === 0, 'a tap on the replay or Jugnu with the fold open replayed the question', ex);
    L.expect(c.next_with_fold.offered && c.next_with_fold.after.fold === 'closed' && c.next_with_fold.item, 'Next with the fold open did more than close it: ' + JSON.stringify(c.next_with_fold), ex);
    const ev = c.events;
    const opens = ev.filter((e) => e.type === 'fold_open'), closes = ev.filter((e) => e.type === 'fold_close'), ghosts = ev.filter((e) => e.type === 'ghost_tap');
    L.expect(opens.length === closes.length && opens.every((e) => e.task_id && e.item_id), 'fold_open / fold_close do not pair, with task and question: ' + JSON.stringify(ev), ex);
    L.expect(closes.some((e) => e.by === 'tap' && e.card === 2) && closes.some((e) => e.by === 'summary' && e.card === null) && closes.some((e) => e.by === 'item'), 'the closes do not say summary / tap on card / question change: ' + JSON.stringify(closes), ex);
    L.expect(ghosts.length >= 1, 'no ghost_tap logged for the double tap: ' + JSON.stringify(ev), ex);
    L.expect(auto.fold === 0 && auto.answer[0] === 2 && auto.answered_ms_after_tap < 1100, 'RDF auto: a fold is drawn, or the card tap did not answer: ' + JSON.stringify(auto), ex);
    return ex;
  },

  // the practice story is its own step: no cards, a tap on it does nothing, the replay plays it again, the question after
  async CT274(page, ctx) {
    const coach = await M.run(page, ctx, { manual: true }, async (ph) => {
      const o = await passageStep(ph, { replay: true });
      // a second try at the practice question (a wrong answer first): the story is not read again
      const v = await ph.view();
      const it = v.practice;
      await M.readEnd(ph, 40000, it.id);
      const tw = await M.tapCard(ph, [0, 1, 2, 3].find((k) => k !== it.target_index));
      await L.sleep(6000);
      o.second_try_story_again = (await M.au(ph)).some((x) => x[1] === 'playing' && x[0] > tw && P.tail(x[2]) === P.tail(it.passage.audio));
      o.passage_events = (await ofType(ph, ['practice_passage'])).map(val);
      return o;
    });
    const auto = await M.run(page, ctx, {}, async (ph) => {
      const o = await passageStep(ph, {});
      o.passage_events = (await ofType(ph, ['practice_passage'])).map(val);
      return o;
    });
    // coach-led with no Skip drawn: the coach's Next ends the story step (during the story's replay)
    const next = await M.run(page, ctx, { manual: true, rows: { sa_r9_skip_instructions: null }, pred: (b) => !b.ui.r9_skip_instructions }, async (ph) => {
      const o = await passageStep(ph, { replay: true, coachNext: true });
      o.passage_events = (await ofType(ph, ['practice_passage'])).map(val);
      return o;
    });
    const ex = { coach, auto, coach_next: next };
    for (const [k, r] of [['coach-led', coach], ['RDF auto', auto], ['coach Next', next]]) {
      L.expect(r.step_screen.passage && r.step_screen.cards === '' && r.step_geo.passage && r.step_geo.passage.whole, k + ': the story step is not the story alone, whole: ' + JSON.stringify([r.step_screen, r.step_geo]), ex);
      L.expect(r.after_story_tap.passage, k + ': a tap on the story moved on', ex);
      L.expect(!r.question.passage_on_screen && r.question.answers === 4, k + ': the question screen shows the story, or Jugnu did not read the four answers', ex);
      L.expect(r.passage_events.length === 1 && typeof r.passage_events[0].ms === 'number', k + ': the story step was not logged once with its time: ' + JSON.stringify(r.passage_events), ex);
    }
    L.expect(coach.replay && coach.replay.story_again, 'the child\'s replay did not play the story again: ' + JSON.stringify(coach.replay), ex);
    L.expect(coach.question.between.every((x) => x === coach.passage_clip), 'the replay played more than the story: ' + JSON.stringify(coach.question.between), ex);
    L.expect(coach.question.ms_after_story_end >= 550, 'coach-led: the question began ' + coach.question.ms_after_story_end + ' ms after the story ended, before its moment', ex);
    L.expect(auto.question.ms_after_story_end >= 550, 'RDF auto: the question began ' + auto.question.ms_after_story_end + ' ms after the story ended', ex);
    L.expect(JSON.stringify(coach.question.fold_kids) === JSON.stringify(['p', 'ol:4']) && coach.question.fold_text.indexOf(coach.passage_text) < 0, 'the coach\'s fold holds more than the question and four answers: ' + JSON.stringify(coach.question.fold_kids), ex);
    L.expect(!coach.second_try_story_again, 'a second try at the practice question read the story again', ex);
    L.expect(typeof next.next_tap === 'number' && next.passage_events[0].by === 'coach_next', 'the coach\'s Next did not end the story step: ' + JSON.stringify([next.next_tap, next.passage_events]), ex);
    return ex;
  },

  // a practice story with no recording (or one that will not play) has no step of its own
  async CT275(page, ctx) {
    const watch = async (ph) => {
      const seen = [];
      for (const end = Date.now() + 45000; Date.now() < end; await L.sleep(100)) {
        const v = await ph.view();
        const d = await P.T(ph).evaluate(() => ({ passage: !!document.querySelector('.sae-mcq-passage'), cards: document.querySelectorAll('.sae-mcq-opt').length }));
        if (v.phase === 'practice' && v.practice && v.practice.options) seen.push(Object.assign(d, { t: Date.now() }));
        if (seen.length && d.cards === 4) break;
      }
      return seen;
    };
    const noClip = await M.run(page, ctx, { manual: true, reshape: (b) => { const t = b.tasks.find((x) => x.id === M.MCQ.ur); t.practice.forEach((p) => { if (p.passage) p.passage = { text: p.passage.text }; }); return b; } }, async (ph) => {
      await P.advance(ph, M.atPracticeQ, 'the practice', 150000);
      const t0 = await M.now(ph);
      const seen = await watch(ph);
      const it = (await ph.view()).practice;
      const q = await M.clip(ph, it.prompt.audio, t0 - 3000, 20000, 'the practice question');
      const clips = await X.optionClips(ph, it, q.e);
      return { seen_screens: seen, question_read: !!q, answers_read: clips.length, events: (await ofType(ph, ['practice_passage'])).map(val) };
    });
    const lost = await M.run(page, ctx, {}, async (ph) => {
      const t = await P.T(ph).evaluate(() => JSON.parse(JSON.stringify(window.__sae.runner.view().task)));
      await P.T(ph).evaluate((k) => { window.__fail[k] = { okFirst: 0 }; }, P.tail(t.practice[0].passage.audio));
      await P.advance(ph, M.atPracticeQ, 'the practice', 150000);
      const t0 = await M.now(ph);
      const seen = await watch(ph);
      const it = (await ph.view()).practice;
      const q = await M.clip(ph, it.prompt.audio, t0 - 3000, 20000, 'the practice question');
      const clips = await X.optionClips(ph, it, q.e);
      const moLog = await M.mo(ph);
      return { seen_screens: seen, fails: (await M.au(ph)).filter((x) => x[1] === 'fail').length, question_read: !!q, answers_read: clips.length, events: (await ofType(ph, ['practice_passage'])).map(val), screens_logged: moLog.filter((m) => m[1] === it.id).map((m) => m[2]).slice(0, 6) };
    });
    const ex = { no_recording: noClip, recording_lost: lost };
    for (const [k, r] of [['no recording (coach-led)', noClip], ['recording lost (RDF auto)', lost]]) {
      L.expect(!r.seen_screens.some((d) => d.passage && d.cards), k + ': the story showed with the answer cards', ex);
      L.expect(r.question_read && r.answers_read === 4, k + ': Jugnu did not read the question and its answers', ex);
      L.expect(r.events.length === 1 && r.events[0].audio === false, k + ': the story step was not logged once as having no recording: ' + JSON.stringify(r.events), ex);
    }
    for (const r of [noClip, lost]) { const alone = r.seen_screens.filter((d) => d.passage); r.story_alone_ms = alone.length ? alone[alone.length - 1].t - alone[0].t + 100 : 0; r.seen_screens = r.seen_screens.length + ' samples'; }
    for (const [k, r] of [['no recording', noClip], ['recording lost', lost]]) L.expect(!r.story_alone_ms, k + ': the story showed on its own for about ' + r.story_alone_ms + ' ms before the question', ex);
    return ex;
  },
};

const order = { CT255: 30, CT274: 31, CT275: 32 };
module.exports = { runs, order };
