// page-r7b-moveon — round 7b, the completion rule in RDF auto (sa_incomplete_move_on) (bd-kbo9h0.31.25; moved here from
// child-test.feature, ids unchanged): CT113 (a part the child does not finish: the rest of its subject skipped, the next
// subject starts) and CT114 (a finished part, a coach's stop, the switch off, RDF manual: no move-on).
//
// THE WORLD. The rule as round 7b wrote it. Later rounds changed when it fires, and their switches are set OFF here so
// each row means what it says: sa_r8_timeup_continue (a part's own clock running out goes on), sa_r13_oral_rule (one
// unanswered spoken question no longer ends the subject), sa_r20_silence_stop (silent parts counted in a row),
// sa_r8_reading_position (the story's time-up never skips its questions), sa_auto_no_last_word (no last-word step in RDF
// auto). sa_silence_repeat is OFF too: its reminder is CT112's; here a silent story ends on its first silence.
// Each row runs its own standalone page, cut to the part under test, the next part of its subject and the first part of
// the next subject; the probe's microphone (a tone at a level the driver sets) is the child speaking or silent.
'use strict';
const L = require('./lib.cjs');
const P = require('./_probe412.cjs');

const VOICE = 0.3;
const WORLD = { sa_rdf_w3_forms: true, sa_one_at_a_time: true, sa_cell_next_only: true, sa_incomplete_move_on: true,
  sa_r8_timeup_continue: false, sa_r13_oral_rule: null, sa_r20_silence_stop: null, sa_r8_reading_position: false,
  sa_auto_no_last_word: false, sa_auto_child_last_word: true, sa_silence_repeat: false, sa_r28_ceiling: false, sa_r8_counts: false };
const inWorld = (on) => (b) => { const u = b.ui || {}; return (on ? u.incomplete_move_on === true : !u.incomplete_move_on) && !u.r8_timeup_continue && !('r13_oral_rule' in u)
  && !('r20_silence_stop' in u) && !u.r8_reading_position && !u.auto_no_last_word && !u.silence_repeat && !b.tasks.some((t) => 'base_n' in t); };

// one page: `only` the parts, policy(v, ph, seen) drives the part under test; runs until the next subject starts or the battery ends
async function run(page, ctx, { only, block = 'rdf_auto', policy, until, ms = 240000 }) {
  return L.phone(page, ctx, { mic: 'speech', init: P.probeInit({ synthMic: true, micRms: 0.1 }) }, async (ph) => {
    await ph.open({ lang: 'ur', block, only });
    const seen = {};
    const first = only[0].split('.')[0];
    const done = until || ((v) => v.phase === 'battery_end' || (v.task && v.task.id.split('.')[0] !== first && v.phase !== 'battery_intro'));
    await P.drive(ph, done, { what: 'the next subject', ms, policy: async (v) => {
      // the story's last-word step is the policy's too (the default steps never tap a word)
      if ((v.phase !== 'running' && v.phase !== 'last_word') || !v.task) { await P.setMic(ph.page, 0); return false; }
      const s = seen[v.task.id] = seen[v.task.id] || { at: Date.now(), n: 0 };
      return policy ? policy(v, ph, s) : false;
    } });
    const ev = await ph.events();
    const v = await ph.view();
    return { at: v.phase === 'battery_end' ? 'battery_end' : (v.task ? v.task.id : v.phase), served: ph.served,
      results: (await ph.results()).map((r) => ({ task: r.task_id, stop: r.stop_reason })),
      moves: ev.filter((e) => e.type === 'incomplete_move_on').map((e) => ({ task: e.task_id, at: e.at, ...(e.value || {}) })) };
  });
}
// speak and press Next on `cards` cards, then hold (no Next) with the voice on, until the part's own clock ends it
const cardsThenHold = (cards) => async (v, ph, s) => {
  if (v.cell == null) return false;
  await P.setMic(ph.page, VOICE);
  if (s.n >= cards) return 'hold';
  if (s.last === v.cell_index && Date.now() - s.cellAt < 900) return 'speak';
  if (s.last !== v.cell_index) { s.last = v.cell_index; s.cellAt = Date.now(); return 'speak'; }
  await ph.page.locator('.sae-run-cell .sa-next').first().click({ timeout: 2000 }).catch(() => {});
  s.n++;
  return 'next';
};
// every card: speak and Next, fast, to the last one
const allCards = async (v, ph, s) => {
  if (v.cell == null) return false;
  await P.setMic(ph.page, VOICE);
  if (s.last === v.cell_index && Date.now() - s.cellAt < 250) return 'speak';
  s.last = v.cell_index; s.cellAt = Date.now();
  await ph.page.locator('.sae-run-cell .sa-next').first().click({ timeout: 2000 }).catch(() => {});
  return 'next';
};
// the story: read aloud (the voice on) for `readMs`, then "I'm done" (star) unless timeUp; on the last-word step tap word `pick(n)`
const story = ({ readMs = 3000, timeUp = false, silent = false, pick }) => async (v, ph, s) => {
  if (v.task.passage && v.task.mode === 'record') {
    await P.setMic(ph.page, silent ? 0 : VOICE);
    if (timeUp || silent || Date.now() - s.at < readMs) return 'read';
    const star = ph.page.locator('.sae-star').first();
    if (await star.isVisible().catch(() => false)) { await star.click().catch(() => {}); return 'im-done'; }
    return 'read';
  }
  return false;
};
const lastWord = (pick) => async (ph) => {
  const w = ph.page.locator('.sae-lastword .sa-word');
  const n = await w.count();
  if (!n) return false;
  await w.nth(pick(n)).click().catch(() => {});
  return 'last-word';
};
const stopOf = (r, id) => (r.results.find((x) => x.task === id) || {}).stop;
const brief = (r) => ({ at: r.at, results: r.results, moves: r.moves.map(({ at, ...m }) => m) });

// one CT113 row's check: the part left unfinished, the rest of its subject skipped, the next subject (or the end) next,
// one incomplete_move_on with the reason, how far and the part's length
function moved(r, { part, rest, next, reason }) {
  const m = r.moves;
  L.expect(m.length === 1 && m[0].task === part && m[0].reason === reason, part + ': incomplete_move_on events ' + JSON.stringify(m) + ', want one with reason ' + reason);
  L.expect(typeof m[0].of === 'number' && m[0].of > 0 && (m[0].reached == null || (m[0].reached >= 0 && m[0].reached < m[0].of)) && m[0].at, part + ': the event does not say how far and the part\'s length: ' + JSON.stringify(m[0]));
  for (const id of rest) L.expect(stopOf(r, id) === 'skipped_incomplete', part + ': ' + id + ' ended as ' + stopOf(r, id) + ', not skipped (not taken): ' + JSON.stringify(brief(r)));
  L.expect(next === 'battery_end' ? r.at === 'battery_end' : r.at === next, part + ': after the subject the run is at ' + r.at + ', not ' + next);
  return { reason: m[0].reason, reached: m[0].reached, of: m[0].of, skipped: rest, next: r.at };
}

const runs = {
  async CT113(page, ctx) {
    return P.withSwitches(ctx, WORLD, inWorld(true), async () => {
      const rows = {};
      // | letter names (one at a time) | the time ran out before Next past the last letter | time_up |
      {
        const r = await run(page, ctx, { only: ['ur.letter_names5', 'ur.words4', 'en.letter_names5'], policy: cardsThenHold(3) });
        rows.letter_names_time_up = moved(r, { part: 'ur.letter_names5', rest: ['ur.words4'], next: 'en.letter_names5', reason: 'time_up' });
        L.expect(rows.letter_names_time_up.reached === 3, 'letter names: reached ' + rows.letter_names_time_up.reached + ', the child passed 3 letters');
      }
      // | the story | the time ran out | time_up |  (no "I'm done"; the last-word step then names a word before the end)
      {
        const r = await run(page, ctx, { only: ['ur.story_w3', 'ur.story_mcq_w3', 'en.letter_names5'], policy: async (v, ph, s) => (v.phase === 'last_word' ? lastWord((n) => Math.floor(n / 3))(ph) : story({ timeUp: true })(v, ph, s)) });
        rows.story_time_up = moved(r, { part: 'ur.story_w3', rest: ['ur.story_mcq_w3'], next: 'en.letter_names5', reason: 'time_up' });
      }
      // | the story | the last word tapped is before the end | last_word_early |
      {
        const r = await run(page, ctx, { only: ['ur.story_w3', 'ur.story_mcq_w3', 'en.letter_names5'], policy: async (v, ph, s) => (v.phase === 'last_word' ? lastWord((n) => Math.floor(n / 3))(ph) : story({ readMs: 4000 })(v, ph, s)) });
        rows.story_last_word_early = moved(r, { part: 'ur.story_w3', rest: ['ur.story_mcq_w3'], next: 'en.letter_names5', reason: 'last_word_early' });
      }
      // | the story | no voice was heard for 20 seconds | silence |
      {
        const r = await run(page, ctx, { only: ['ur.story_w3', 'ur.story_mcq_w3', 'en.letter_names5'], policy: story({ silent: true }) });
        rows.story_silence = moved(r, { part: 'ur.story_w3', rest: ['ur.story_mcq_w3'], next: 'en.letter_names5', reason: 'silence' });
      }
      // the Then's "after maths the test ends": a maths part left unfinished (number identification, its minute runs out
      // with the child past 2 numbers) skips the rest of maths, and the battery ends
      {
        const r = await run(page, ctx, { only: ['ma.number_id8', 'ma.add2i', 'ma.sub2i'], policy: cardsThenHold(2) });
        rows.maths_then_end = moved(r, { part: 'ma.number_id8', rest: ['ma.add2i', 'ma.sub2i'], next: 'battery_end', reason: 'time_up' });
      }
      // The rows the served RDF auto battery has no way to take, read from the battery itself (never assumed):
      const b = await L.battery(ctx, 'sa.coach.G3.A.ur');
      const T = (id) => b.tasks.find((t) => t.id === id) || {};
      const cannot = [];
      const words = T('ur.words4');
      if (words.present === 'one_at_a_time') cannot.push('familiar words / "I\'m done" pressed before the last word / stopped_early: the served RDF auto familiar words (ur.words4) are one card at a time, and a card screen has only Next (and Back) — no "I\'m done" (dashboard/sa/sa-ui.js sRunCell)');
      const add = T('ma.add2i');
      if (!add.time_limit_s) cannot.push('addition / the time ran out before the last sum / time_up: the served RDF auto addition (ma.add2i) has no time limit (time_limit_s ' + add.time_limit_s + '): it is a recorded part of cards held for Next (' + add.response + ', ' + add.present + '), so no clock can run out on it');
      const nid = T('ma.number_id8');
      if (nid.response === 'record' && !Object.keys(nid.stop || {}).length) cannot.push('number identification / EGMA\'s stop rule ended it / stop_rule: the served RDF auto number identification (ma.number_id8) is spoken (response record) with no stop rule (stop {}) — the phone never judges a spoken answer, so no stop rule can end it');
      const spokenQ = b.tasks.filter((t) => (b.rdf_auto || []).includes(t.id) && /^ma\./.test(t.id) && (t.response === 'oral' || t.question_timeout_s || t.item_timeout_s));
      if (!spokenQ.length) cannot.push('maths spoken questions / a question ran out of time with no answer / time_up: every served RDF auto maths part (' + b.tasks.filter((t) => (b.rdf_auto || []).includes(t.id) && /^ma\./.test(t.id)).map((t) => t.id + ' ' + t.response + (t.present ? ' ' + t.present : '')).join(', ') + '): none is a spoken question with a wait of its own (the spoken ones are recorded cards held for Next, the others are tapped), so no question can run out of time');
      if (cannot.length) {
        const e = new Error(cannot.length + ' of the 8 Examples rows describe a path the served RDF auto battery does not have (the other ' + (8 - cannot.length) + ' were driven and hold): ' + cannot.join(' · '));
        e.evidence = rows;
        throw e;
      }
      return rows;
    });
  },

  async CT114(page, ctx) {
    const out = {};
    await P.withSwitches(ctx, WORLD, inWorld(true), async () => {
      // a finished part (every card reached): the next part of the same subject follows, no event
      {
        const r = await run(page, ctx, { only: ['ur.letter_names5', 'ur.words4', 'en.letter_names5'], policy: allCards, until: (v) => v.phase === 'running' && v.task.id === 'ur.words4' });
        L.expect(!r.moves.length && r.at === 'ur.words4', 'a finished letter-names part: ' + JSON.stringify(brief(r)));
        out.finished_part = brief(r);
      }
      // the last part of a subject left unfinished (the cut's last Urdu part): moves on as usual, no event, nothing skipped
      {
        const r = await run(page, ctx, { only: ['ur.words4', 'en.letter_names5'], policy: cardsThenHold(2) });
        L.expect(!r.moves.length && r.at === 'en.letter_names5' && !r.results.some((x) => /^skipped/.test(x.stop)), 'the last Urdu part left unfinished: ' + JSON.stringify(brief(r)));
        out.last_part_unfinished = brief(r);
      }
      // RDF manual (coach-led), the switch on: a part left unfinished, the runner moves on as before
      {
        const r = await run(page, ctx, { block: 'rdf_manual', only: ['ur.letter_names5', 'ur.words4', 'en.letter_names5'], policy: cardsThenHold(2), until: (v) => (v.phase === 'running' || v.phase === 'instruction' || v.phase === 'practice') && v.task.id === 'ur.words4' || (v.task && /^en\./.test(v.task.id)) });
        L.expect(!r.moves.length && stopOf(r, 'ur.words4') !== 'skipped_incomplete', 'RDF manual: ' + JSON.stringify(brief(r)));
        out.rdf_manual = brief(r);
      }
    });
    // the story's "I'm done" with no last-word step (sa_auto_no_last_word on): finished, no event
    await P.withSwitches(ctx, { ...WORLD, sa_auto_no_last_word: true }, (b) => (b.ui || {}).auto_no_last_word === true && (b.ui || {}).incomplete_move_on === true, async () => {
      const r = await run(page, ctx, { only: ['ur.story_w3', 'ur.story_mcq_w3', 'en.letter_names5'], policy: story({ readMs: 4000 }), until: (v) => v.task && v.task.id !== 'ur.story_w3' && v.phase !== 'battery_intro' });
      L.expect(!r.moves.length && r.at === 'ur.story_mcq_w3', '"I\'m done" on the story with no last-word step: ' + JSON.stringify(brief(r)));
      out.story_done_no_last_word = brief(r);
    });
    // the switch off, RDF auto: a part left unfinished, the runner moves on as before
    await P.withSwitches(ctx, { ...WORLD, sa_incomplete_move_on: false }, inWorld(false), async () => {
      const r = await run(page, ctx, { only: ['ur.letter_names5', 'ur.words4', 'en.letter_names5'], policy: cardsThenHold(2), until: (v) => (v.task && v.task.id === 'ur.words4' && v.phase !== 'battery_intro') || (v.task && /^en\./.test(v.task.id)) });
      L.expect(!r.moves.length && r.at === 'ur.words4', 'the switch off: ' + JSON.stringify(brief(r)));
      out.switch_off = brief(r);
    });
    // the coach's End test (RDF auto, through the coach page) is never this rule
    {
      const C = require('./page-r7b-coach.cjs');
      const COACH = { ...require('../../flows/lessons-lib.cjs').modeSettings('coachV2'), ...require('../../flows/leader-assess.cjs').BASE };
      out.coach_end_test = await P.withSwitches(ctx, { ...COACH, ...WORLD, sa_end_test_restart: true }, (b) => inWorld(true)(b) && (b.ui || {}).end_test_restart === true, () => L.phone(page, ctx, { mic: 'speech' }, async (ph) => {
        const drawId = await C.start(ph, ctx, 'RDF auto', 'rdf_auto');
        await P.drive(ph, (v) => v.phase === 'running' && /^ur\./.test(v.task.id), { what: 'the first Urdu part', ms: 150000 });
        await ph.page.getByTestId('assess-end-test').click();
        await ph.page.getByTestId('assess-ask-end').getByRole('button', { name: 'End test', exact: true }).click();
        const id = await ctx.sql('select id from child_test_sessions where draw_id = ' + L.q(drawId));
        let ev = [];
        for (const end = Date.now() + 60000; Date.now() < end; await L.sleep(2000)) { ev = JSON.parse((await ctx.sql('select coalesce(device->\'events\', \'[]\'::jsonb)::text from child_test_sessions where id = ' + L.q(id))) || '[]'); if (ev.some((e) => e.type === 'end_test')) break; }
        L.expect(ev.some((e) => e.type === 'end_test'), 'End test was not kept');
        L.expect(!ev.some((e) => e.type === 'incomplete_move_on'), 'the coach\'s End test kept an incomplete_move_on: ' + JSON.stringify(ev.filter((e) => e.type === 'incomplete_move_on')));
        return { end_test: true, incomplete_move_on: 0, note: 'End this section is never this rule either: CT111 (coach-led) and CT181 (RDF auto) end the part as end_section and its section as skipped_end_section' };
      }));
    }
    return out;
  },
};

const order = { CT113: 40, CT114: 41 };
module.exports = { runs, order };
