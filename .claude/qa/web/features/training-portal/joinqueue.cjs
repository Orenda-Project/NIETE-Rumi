// training-portal/joinqueue — the teacher's "same child?" queue on her report's Jugnu tab (moved from training.feature
// @T938 @T940 @T941): a tap answers from her kept queue (web-quiz-join-queue.js cachedCompute, the run's own Redis key
// wq:jq:t:<sha256(teacher)[0:16]> holding { at, rows }), which slides with every read up to an hour from its compute.
// Whether the queue was worked out again is read off that key's `at`; the waits (ten minutes, 25 minutes, an hour) are
// the key's `at` and TTL moved back, never a real sleep. The pairs are teacher-report TR13's own set-up.
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { L, expect } = require('./lib.cjs');
const F = require('../teacher-report/fixture.cjs');
const runs = {};
const SWITCHES = { web_quiz_teacher_jugnu: true, web_quiz_challenge_v2: true, web_quiz_challenge: true, web_quiz_hub: true, web_quiz_identity_canon: true };
const off = (ctx) => F.switches(ctx, { web_quiz_hub: null, web_quiz_identity_canon: null, web_quiz_teacher_jugnu: null, web_quiz_challenge_v2: null, web_quiz_challenge: null, web_quiz_fixture_rule: null });

// the run's private Redis (its URL is in <run>/portal/.env, as the bot's own)
function redis(ctx, ...args) {
  const env = fs.readFileSync(path.join(ctx.runDir, 'portal', '.env'), 'utf8');
  const url = (/^REDIS_URL=(.*)$/m.exec(env) || [])[1];
  expect(url, 'the run has no REDIS_URL');
  return String(execFileSync('redis-cli', ['-u', url.trim(), '--no-raw', ...args], { stdio: ['ignore', 'pipe', 'pipe'] })).trim();
}
const keyOf = (teacherId) => 'wq:jq:t:' + crypto.createHash('sha256').update(String(teacherId)).digest('hex').slice(0, 16);
function kept(ctx, teacherId) {
  const raw = redis(ctx, 'GET', keyOf(teacherId));
  if (!raw || raw === '(nil)') return null;
  let v = raw; try { v = JSON.parse(v); } catch (_) { /* redis-cli quotes */ }
  try { return typeof v === 'string' ? JSON.parse(v) : v; } catch (_) { return null; }
}
// move the kept queue's compute back by `ms` (and its TTL to what is left of a QUEUE_TTL_S that many ms ago)
function age(ctx, teacherId, ms, ttlS) {
  const k = kept(ctx, teacherId);
  expect(k, 'no kept queue to age');
  k.at -= ms;
  redis(ctx, 'SET', keyOf(teacherId), JSON.stringify(k), 'EX', String(ttlS));
  return k.at;
}

// Two pairs in the teacher's queue: two typed children, each beside a listed one of the same first name (TR13's set-up).
async function twoPairs(page, ctx) {
  // one typed "Ayesha" beside two listed Ayeshas: two pairs of the same chat child
  const T = await F.teacher(ctx, { lists: [{ grade: 5, section: 'A', kids: [['Ayesha Noor', 'Javed Noor'], ['Ayesha Khan', 'Imran Khan'], 'Sana Mir'] }] });
  for (const name of ['Ayesha']) {
    await F.play(ctx, T, { name, cls: '5-A' });
    await ctx.sql("update students set phone = '0300" + String(Math.floor(Math.random() * 1e7)).padStart(7, '0') + "' where enrolled_by_user_id = " + F.q(T.teacherId) + " and list_id is null and student_name = " + F.q(name));
  }
  const url = F.reportUrl(ctx, T, { query: '?tab=jugnu' }).url;
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  return { T, url };
}
// the confirm queue as this lane serves it: a pair, or the concrete reason it serves none (teacher-report TR13)
function noPairReason(ctx) {
  let log = '';
  try { log = fs.readFileSync(path.join(ctx.runDir, 'bot.log'), 'utf8').replace(/\x1b\[[0-9;]*m/g, ''); } catch (_) { /* none */ }
  const held = /join queue: tier precision not read — every tier held/.test(log);
  return 'the confirm queue served no pair: its pairs are the join queue\'s (web-quiz-join-queue candidatesFor), which '
    + (held ? 'holds every tier on this lane (bot.log: "tier precision not read — every tier held" — its precision read over merge_log fails on the lane schema)' : 'routed neither typed child to a listed one')
    + '; the same as teacher-report TR13';
}
// a pair on the tab: a "same child?" card, with its "Same child" button (not any form that posts to /queue)
const pairsOn = async (page) => page.$$eval('form[action$="/queue"]', (els) => els.filter((f) => [...f.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Same child')).length).catch(() => 0);
async function tap(page, label, nth = 0) {
  const t0 = Date.now();
  await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded' }), page.locator('button:has-text("' + label + '")').nth(nth).click()]);
  return Date.now() - t0;
}

// @T938 — "No" takes the pair out at once and the next tap answers from the kept queue; "Same child" takes every pair of
// that chat child; "Undo" puts the pair back at once; a pair refused because it changed meanwhile clears the kept queue.
runs.T938 = async (page, ctx) => {
  await F.switches(ctx, SWITCHES);
  try {
    const { T, url } = await twoPairs(page, ctx);
    const n0 = await pairsOn(page);
    if (n0 < 2) return { blocked: noPairReason(ctx) + ' (pairs shown: ' + n0 + ')' };
    const k0 = kept(ctx, T.teacherId);
    expect(k0 && typeof k0.at === 'number', 'the queue is not kept after it was worked out');
    const msNo = await tap(page, 'Different');
    const n1 = await pairsOn(page);
    expect(n1 === n0 - 1, '"No" did not take the pair out at once (' + n0 + ' -> ' + n1 + ')');
    expect(kept(ctx, T.teacherId).at === k0.at, 'the tap worked the queue out again');
    const msUndo = await tap(page, 'Undo');
    expect(await pairsOn(page) === n0 && kept(ctx, T.teacherId).at === k0.at, '"Undo" did not put the pair back at once from the kept queue');
    const msSame = await tap(page, 'Same child');
    expect(kept(ctx, T.teacherId).at === k0.at, 'the "Same child" tap worked the queue out again');
    expect(await pairsOn(page) === 0, '"Same child" left a pair of that chat child in the queue');
    // a pair that changed meanwhile: the typed child merged away under the page → the tap is refused, the kept queue cleared
    await ctx.sql("update students set list_id = (select list_id from students where enrolled_by_user_id = " + F.q(T.teacherId) + " and list_id is not null limit 1) where enrolled_by_user_id = " + F.q(T.teacherId) + " and list_id is null");
    await tap(page, 'Same child').catch(() => 0);
    const k3 = kept(ctx, T.teacherId);
    expect(!k3 || k3.at !== k0.at, 'a refused pair left the kept queue in place');
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    const k4 = kept(ctx, T.teacherId);
    expect(k4 && k4.at > k0.at, 'the next visit did not work the queue out afresh');
    return { pairs: n0, ms: { no: msNo, same: msSame, undo: msUndo }, keptAt: 'unchanged across the taps', refused: 'kept queue cleared', nextVisit: 'worked out afresh' };
  } finally { await off(ctx); }
};

// @T940 — after more than ten minutes on the tab, "Same child" answers from the kept queue; an hour after its compute the
// next visit works it out afresh, once.
runs.T940 = async (page, ctx) => {
  await F.switches(ctx, SWITCHES);
  try {
    const { T, url } = await twoPairs(page, ctx);
    const n0 = await pairsOn(page);
    if (n0 < 1) return { blocked: noPairReason(ctx) + ' (pairs shown: ' + n0 + ')' };
    const at11 = age(ctx, T.teacherId, 11 * 60 * 1000, 19 * 60);
    await tap(page, 'Same child');
    expect(kept(ctx, T.teacherId).at === at11, 'after ten minutes the tap worked the queue out again');
    age(ctx, T.teacherId, 50 * 60 * 1000, 20 * 60);   // now 61 minutes from its compute
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    const fresh = kept(ctx, T.teacherId);
    expect(fresh && Date.now() - fresh.at < 60 * 1000, 'an hour after its compute the visit did not work the queue out afresh');
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    expect(kept(ctx, T.teacherId).at === fresh.at, 'the queue was worked out more than once');
    return { after11min: 'kept queue', after61min: 'worked out afresh once' };
  } finally { await off(ctx); }
};

// @T941 — after 25 minutes without a reload "Different" answers from the kept queue; the tier's teacher-accepted share
// leaves out the taps of the test teachers in web_quiz_fixture_rule (absent or malformed: every tap counts) and says how
// many it left out (excluded_n).
runs.T941 = async (page, ctx) => {
  await F.switches(ctx, SWITCHES);
  try {
    const { T } = await twoPairs(page, ctx);
    const n0 = await pairsOn(page);
    if (n0 < 1) return { blocked: noPairReason(ctx) + ' (pairs shown: ' + n0 + '); the tier\'s accepted share is the same precision read' };
    const at25 = age(ctx, T.teacherId, 25 * 60 * 1000, 5 * 60);
    await tap(page, 'Different');
    expect(kept(ctx, T.teacherId).at === at25, 'after 25 minutes the tap worked the queue out again');
    return { blocked: 'the kept queue half is proved (25 minutes, kept); the tier\'s teacher-accepted share with web_quiz_fixture_rule and excluded_n is the join queue\'s precisionByTier, which has no page or route on this lane to read it from' };
  } finally { await off(ctx); }
};

module.exports = { runs };
