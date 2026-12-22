// web-quiz-child-page/clipwarm — the Challenge clip warm job (app_settings web_quiz_challenge_clip_warm; T850-T854,
// moved from training.feature, bd-kbo9h0.31.27). The job runs on the queue service's sweep tick, an hour apart, so a
// scenario cannot wait for it: .claude/qa/shared/niete_clipwarm_tick.cjs makes the tick's own call (switchOn, then daily) in a
// child process on THIS run's bot tree, database and file store — one process is one boot, so `ticks: 2` is the first
// tick after boot and then the next on the same Pakistan day. A fresh process reads app_settings fresh (no 30 s wait).
// The voice is a stand-in at the TTS seam that records each text it is asked for: the lane holds no recording of these
// clips (replay-strict cassettes) and no voice key. What is checked is the job's: which passages, which keys, what
// lands in the store the page presigns from, what is counted and logged, and what it never asks for.
// The passages are the sandbox's registry rows (fixtures/web/challenge-passages.json, trailv2 passages()); a scenario
// that moves a release puts the fixture back in its finally.
'use strict';
const path = require('path');
const { execFile } = require('child_process');
const L = require('./lib.cjs');
const F = require('../teacher-report/fixture.cjs');
const TV = require('./trailv2.cjs');
const { expect, q } = L;
const modes = {}, runs = {};
const on = (id, mode, fn) => { modes[id] = mode; runs[id] = fn; };
const LEVER = path.resolve(__dirname, '../../../shared/niete_clipwarm_tick.cjs');

const ON = { web_quiz_challenge: true, web_quiz_challenge_v2: true, web_quiz_challenge_clip_warm: true, web_quiz_challenge_option_audio: true };
const OFF_KEYS = ['web_quiz_challenge_v2', 'web_quiz_challenge_clip_warm', 'web_quiz_challenge_option_audio'];
async function set(ctx, want) {
  for (const [k, v] of Object.entries(want)) {
    if (v === null) await ctx.sql('delete from app_settings where key = ' + q(k));
    else await ctx.sql('insert into app_settings (key, value) values (' + q(k) + ', ' + q(JSON.stringify(v)) + "::jsonb) on conflict (key) do update set value = excluded.value, updated_at = now()");
  }
}
// The lever's one JSON line, and every web_quiz.ch_clip_warm the job logged (the structured logger's INFO record).
function tick(ctx, args) {
  return new Promise((resolve) => {
    execFile('node', [LEVER, ...args], { cwd: path.join(ctx.runDir, 'src'), encoding: 'utf8', timeout: 240000, maxBuffer: 64 * 1024 * 1024, env: { PATH: process.env.PATH, HOME: process.env.HOME } }, (err, stdout) => {
      const plain = String(stdout || '').replace(/\x1b\[[0-9;]*m/g, '');
      const m = plain.match(/CLIPWARM (\{.*\})/);
      let out = null; try { out = m ? JSON.parse(m[1]) : null; } catch (_) { out = null; }
      const events = plain.split(/\n(?=\[\d{4}-)/).filter((r) => /INFO: web_quiz\.ch_clip_warm\b/.test(r.split('\n')[0]));
      resolve({ out: out || { ok: false, err: (err && err.message) || 'no CLIPWARM line', tail: plain.slice(-400) }, events });
    });
  });
}
async function lever(ctx, args) {
  const r = await tick(ctx, args);
  expect(r.out.ok, 'the clip warm lever failed: ' + (r.out.err || '') + ' ' + (r.out.tail || ''));
  return r;
}
// Only these passages released (the rest unreleased), each `days` from now (negative: already out).
async function releaseOnly(ctx, plan) {
  await TV.passages(ctx);
  await ctx.sql('update challenge_passages set released_at = null');
  for (const [pid, days] of Object.entries(plan)) await ctx.sql("update challenge_passages set released_at = now() + interval '" + days + " days' where passage_id = " + q(pid));
}
const putBack = async (ctx) => { await TV.passages(ctx).catch(() => {}); await set(ctx, Object.fromEntries(OFF_KEYS.map((k) => [k, null]))); };
const schema = (ctx) => TV.schema(ctx);
const keysStored = (o, pid) => (o.keysOf[pid] || []).filter((k) => o.stored[k]);

// ── T850: the switch off: the tick reads the one switch and does nothing more ─────────────────────────────────────
on('T850', 'off', async (page, ctx) => {
  await schema(ctx);
  try {
    await releaseOnly(ctx, { 'en.listen.2.story01': -2 });
    await set(ctx, { web_quiz_challenge: true, web_quiz_challenge_v2: true, web_quiz_challenge_clip_warm: null });
    const { out, events } = await lever(ctx, ['--ticks', '1', '--keys', 'en.listen.2.story01']);
    const t = out.ticks[0];
    expect(t.on === false && t.out === null, 'the tick ran the warm with the switch off: ' + JSON.stringify(t));
    expect(!out.asked.length, 'a clip was sent to the voice: ' + out.asked.length);
    expect(JSON.stringify(t.readsThisTick) === JSON.stringify({ app_settings: 1 }), 'the tick read more than the one switch: ' + JSON.stringify(t.readsThisTick));
    expect(!keysStored(out, 'en.listen.2.story01').length, 'a clip of a released passage is in the store');
    expect(!events.length, 'a clip warm count was logged with the switch off');
    // the queue service's own sweep tick on this run (worker.log): it ran, and logged no clip warm
    const wl = L.workerLog(ctx);
    const realTick = /Challenge voice orphan sweep/.test(wl.replace(/Periodic Challenge voice orphan sweep enabled[^\n]*/g, ''));
    expect(!/Challenge clip warm|ch_clip_warm/.test(wl), 'the run\'s queue service logged a clip warm');
    return { tick: t, asked: 0, stored: 0, workerTickSeen: realTick };
  } finally { await putBack(ctx); }
});

// ── T851: v2 off: the clip warm switch alone does nothing ─────────────────────────────────────────────────────────
on('T851', 'off', async (page, ctx) => {
  await schema(ctx);
  try {
    await releaseOnly(ctx, { 'en.listen.2.story01': -2 });
    await set(ctx, { web_quiz_challenge: true, web_quiz_challenge_v2: null, web_quiz_challenge_clip_warm: true });
    const { out, events } = await lever(ctx, ['--ticks', '1', '--keys', 'en.listen.2.story01']);
    const t = out.ticks[0];
    expect(t.on === false && t.out === null, 'the warm ran with v2 off: ' + JSON.stringify(t));
    expect(!out.asked.length && !t.readsThisTick.challenge_passages, 'a passage was read or a clip recorded: ' + JSON.stringify({ asked: out.asked.length, reads: t.readsThisTick }));
    expect(!keysStored(out, 'en.listen.2.story01').length && !events.length, 'a clip was stored or a count logged');
    return { tick: t, passagesRead: 0, asked: 0 };
  } finally { await putBack(ctx); }
});

// ── T852: on: released passages and next week's are ready; thirty days out is left ─────────────────────────────────
on('T852', 'off', async (page, ctx) => {
  await schema(ctx);
  const plan = { 'en.listen.1.story01': -2, 'ur.listen.1.story01': -1, 'en.listen.3.story01': 3, 'ur.listen.3.story01': 30 };
  try {
    await releaseOnly(ctx, plan);
    await set(ctx, ON);
    const { out, events } = await lever(ctx, ['--ticks', '1', '--keys', Object.keys(plan).join(',')]);
    const t = out.ticks[0];
    expect(t.on && t.out && t.out.passages === 3, 'the first tick after boot did not warm three passages: ' + JSON.stringify(t.out));
    const ready = {};
    for (const pid of Object.keys(plan).slice(0, 3)) {
      const ks = out.keysOf[pid];
      expect(ks && ks.length > 2, pid + ': no keys (passage file missing?)');
      expect(/\/listen\/story-/.test(ks[0]), pid + ': its first key is not the story clip');
      expect(ks.some((k) => /-opt-/.test(k)), pid + ': no option clip key (option audio on)');
      const missing = ks.filter((k) => !out.stored[k]);
      expect(!missing.length, pid + ': ' + missing.length + ' of ' + ks.length + ' clips the page asks for are not in the store: ' + missing.slice(0, 2).join(', '));
      ready[pid] = ks.length;
    }
    expect(!keysStored(out, 'ur.listen.3.story01').length, 'the passage released in thirty days was warmed');
    expect(events.length === 1, events.length + ' clip warm counts logged, not one');
    expect(/\bn: \d+/.test(events[0]) && /\bmissing: \d+/.test(events[0]), 'the count does not carry the clips asked for and still missing: ' + events[0].slice(0, 200));
    return { ready, thirtyDays: 'left for later', count: events[0].replace(/\s+/g, ' ').slice(0, 220), out: t.out };
  } finally { await putBack(ctx); }
});

// ── T853: a clip already in the store is never made again; a second tick that day does nothing ───────────────────
on('T853', 'off', async (page, ctx) => {
  await schema(ctx);
  const pid = 'en.listen.2.story01';
  try {
    await releaseOnly(ctx, { [pid]: -2 });
    await set(ctx, ON);
    const probe = await lever(ctx, ['--ticks', '0', '--keys', pid]);       // the story key, as the page asks for it
    const storyKey = probe.out.keysOf[pid][0];
    const story = probe.out.storyOf[pid];
    expect(story, pid + ' has no story text');
    const { out } = await lever(ctx, ['--ticks', '2', '--seed-key', storyKey, '--keys', pid]);
    const [t1, t2] = out.ticks;
    expect(t1.on && t1.out && t1.out.had >= 1, 'the first run did not find the stored story clip: ' + JSON.stringify(t1.out));
    expect(!out.asked.some((a) => a.text === story), 'the stored story was sent to the voice again');
    expect(out.asked.length === t1.out.recorded, 'the voice was asked ' + out.asked.length + ' times for ' + t1.out.recorded + ' recordings');
    expect(t2.on && t2.out === null && t2.askedThisTick === 0 && !t2.readsThisTick.challenge_passages, 'the second tick that Pakistan day did something: ' + JSON.stringify(t2));
    return { storyKey, first: t1.out, second: { out: t2.out, asked: t2.askedThisTick, reads: t2.readsThisTick }, storyAsked: false };
  } finally { await putBack(ctx); }
});

// ── T854: the job stops at the recording limit a child's first tap shares, and counts the rest missing ────────────
on('T854', 'off', async (page, ctx) => {
  await schema(ctx);
  try {
    await TV.passages(ctx);
    await ctx.sql("update challenge_passages set released_at = now() - interval '1 day'");   // every registry passage coming
    await set(ctx, ON);
    const { out, events } = await lever(ctx, ['--ticks', '1']);
    const o = out.ticks[0].out;
    expect(o && o.n - o.had > out.max.perRun, 'the Given needs more clips than one run may record: n ' + (o && o.n) + ', already stored ' + (o && o.had));
    expect(o.capped === true, 'the run did not stop at its limit: ' + JSON.stringify(o));
    expect(out.asked.length === out.max.perRun && o.recorded === out.max.perRun, 'the voice was asked ' + out.asked.length + ' times (recorded ' + o.recorded + '), the limit is ' + out.max.perRun);
    expect(out.max.left >= out.max.headroom, 'the run left ' + out.max.left + ' of the process\'s ' + out.max.process + ' recordings, fewer than the ' + out.max.headroom + ' kept for children\'s first taps');
    expect(o.missing === o.n - o.had - o.recorded, 'the clips not recorded are not all counted missing: ' + JSON.stringify(o));
    expect(events.length === 1 && new RegExp('missing: ' + o.missing + '\\b').test(events[0]), 'the count logged does not say ' + o.missing + ' missing');
    return { n: o.n, had: o.had, recorded: o.recorded, missing: o.missing, capped: o.capped, limit: out.max };
  } finally { await putBack(ctx); }
});

module.exports = { runs, modes };
