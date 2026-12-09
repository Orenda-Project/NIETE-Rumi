// training-portal/jugnu — Jugnu comes alive only where it matters (moved from training.feature @T178). The page shows the
// still pose at once and, a second after the page has loaded, loads one short loop (a WebM on Android, an animated WebP only
// for the celebration on an iPhone) on the landing hello, the first right answer and the results celebration. Read off the
// phone's own requests for /wq/jugnu/<pose>_<v>.webm|webp and the mascot's DOM.
'use strict';
const { L, expect, PLAIN, quiz } = require('./lib.cjs');
const { WAIT, onScreen } = L;
const runs = {};
const M = (m) => onScreen(m);
const LOOP = /\/wq\/jugnu\/([a-z]+_[a-z])\.(webm|webp)/;

function loops(page) {
  const got = [];
  page.on('request', (r) => { const m = LOOP.exec(r.url()); if (m) got.push({ name: m[1], ext: m[2], at: Date.now() }); });
  return got;
}
const mascot = (page) => page.evaluate(() => [...document.querySelectorAll('#wq .wq-jimg')].map((e) => ({
  pose: e.getAttribute('data-jpose'), loop: e.getAttribute('data-jloop') === '1', still: Boolean(e.querySelector('img:not(.wq-anim)')),
  anim: e.querySelector('.wq-anim') ? e.querySelector('.wq-anim').tagName : null, live: /wq-live/.test(e.className) })));

async function phoneWith(page, opts, init) {
  const c = await page.context().browser().newContext({ viewport: { width: 412, height: 915 }, ...opts });
  if (init) await c.addInitScript(init);
  const p = await c.newPage();
  return { page: p, close: () => c.close() };
}
// open the quiz; the landing hello. Returns the requests seen and the mascot once things settled.
async function landing(p, ctx, code) {
  const got = loops(p);
  const t0 = Date.now();
  await p.goto(ctx.baseUrl + '/q/' + code, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#wq-play, #wq-play-as', { state: 'visible', timeout: WAIT });
  const firstPaint = await mascot(p);
  await p.waitForLoadState('load');
  const loadedAt = Date.now();
  await L.sleep(2500);
  return { got, t0, loadedAt, firstPaint, settled: await mascot(p) };
}
// play to the first right answer and to the results, reading the mascot at each.
async function playOn(p, ctx, code) {
  await p.click('#wq-play'); await p.waitForSelector('#wq-new, #wq-name', { state: 'visible', timeout: WAIT });
  const who = await mascot(p);
  if (await p.$('#wq-new')) await p.click('#wq-new');
  await p.fill('#wq-name', 'Jug' + Math.floor(Math.random() * 1e5)); await p.click('#wq-start');
  await p.waitForSelector(M('M6') + ' .wq-opt', { state: 'visible', timeout: WAIT });
  const b = await L.boot(p);
  const q0 = b.quiz.questions[0];
  await L.tap(p, '.wq-opt[data-slot="' + String(q0.correct_slot).split(',')[0] + '"]');
  await p.waitForSelector('#wq-next', { state: 'visible', timeout: WAIT });
  await L.sleep(2200);
  const right = await mascot(p);
  await L.nextQ(p);
  await L.play(p, b.quiz.questions.slice(1), b.quiz.questions.length - 1, -1);
  await L.toResults(p);
  await L.sleep(2200);
  const results = await mascot(p);
  return { who, right, results };
}

runs.T178 = async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  const { code } = await quiz(ctx, { topic: 'Jugnu', qs: [...PLAIN, ['A new plant grows from which part?', ['Seed', 'Leaf', 'Stem', 'Flower'], 'A']] });
  const out = {};
  // ── an Android phone on 4G ──
  const a = await phoneWith(page, {});
  try {
    const l = await landing(a.page, ctx, code);
    const hello = l.firstPaint.find((m) => m.pose === 'hello');
    expect(hello && hello.still && hello.loop && !hello.anim, 'the landing does not show the still hello at once: ' + JSON.stringify(l.firstPaint));
    const firstLoop = l.got[0];
    expect(firstLoop && firstLoop.ext === 'webm' && /^hello_/.test(firstLoop.name), 'no hello loop was loaded on the landing: ' + JSON.stringify(l.got));
    expect(firstLoop.at >= l.loadedAt, 'a loop was asked for before the page had loaded');
    expect(l.settled.some((m) => m.pose === 'hello' && m.anim === 'VIDEO'), 'the hello loop did not take over: ' + JSON.stringify(l.settled));
    const before = l.got.length;
    const s = await playOn(a.page, ctx, code);
    expect(s.who.every((m) => !m.loop && !m.anim), '"who is playing" animates Jugnu: ' + JSON.stringify(s.who));
    expect(s.right.some((m) => m.pose === 'correct' && m.anim === 'VIDEO'), 'the first right answer does not animate: ' + JSON.stringify(s.right));
    expect(s.results.some((m) => m.pose === 'celebrate' && m.anim === 'VIDEO'), 'the results celebration does not animate: ' + JSON.stringify(s.results));
    const names = l.got.map((g) => g.name);
    // a second quiz on the same phone: the same loop file for the same pose (one variant a day)
    const second = await quiz(ctx, { topic: 'Jugnu again', qs: PLAIN });
    const l2 = await landing(a.page, ctx, second.code);
    const h2 = l2.got.find((g) => /^hello_/.test(g.name));
    expect(!h2 || h2.name === firstLoop.name, 'a second visit picked another hello loop (' + (h2 && h2.name) + ' vs ' + firstLoop.name + ')');
    // the page hidden: the loop stops; visible again: it comes back
    await a.page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); });
    await L.sleep(400);
    const hidden = await mascot(a.page);
    await a.page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); document.dispatchEvent(new Event('visibilitychange')); });
    await L.sleep(1500);
    const back = await mascot(a.page);
    expect(hidden.every((m) => !m.anim), 'the loop keeps playing on a hidden page: ' + JSON.stringify(hidden));
    expect(back.some((m) => m.anim), 'the loop did not come back when the page was shown again: ' + JSON.stringify(back));
    out.android = { landing: firstLoop.name + '.webm', loads: names, afterPlay: before + ' -> ' + l.got.length, secondVisit: h2 ? h2.name + ' (same, from cache)' : 'no new request (cached)', hidden: 'stopped', shown: 'started again' };
  } finally { await a.close(); }
  // ── reduced motion, Save-Data, 3G: the still only, nothing downloaded ──
  for (const [label, opts, init] of [
    ['reduced motion', { reducedMotion: 'reduce' }, null],
    ['save data', {}, () => Object.defineProperty(navigator, 'connection', { configurable: true, get: () => ({ saveData: true, effectiveType: '4g' }) })],
    ['3g', {}, () => Object.defineProperty(navigator, 'connection', { configurable: true, get: () => ({ saveData: false, effectiveType: '3g' }) })],
  ]) {
    const p = await phoneWith(page, opts, init);
    try {
      const l = await landing(p.page, ctx, code);
      expect(!l.got.length && l.settled.every((m) => !m.anim && m.still), label + ': a loop was loaded: ' + JSON.stringify(l.got));
      out[label] = 'still only';
    } finally { await p.close(); }
  }
  // ── an iPhone: no light video format, only the celebration loops (as an animated WebP) ──
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
  const i = await phoneWith(page, { userAgent: IPHONE, isMobile: true, hasTouch: true });
  try {
    const l = await landing(i.page, ctx, code);
    expect(!l.got.length, 'an iPhone loads a landing loop: ' + JSON.stringify(l.got));
    const s = await playOn(i.page, ctx, code);
    const anims = l.got.map((g) => g.name + '.' + g.ext);
    expect(l.got.length && l.got.every((g) => /^celebrate_/.test(g.name) && g.ext === 'webp'), 'an iPhone animates more than the celebration: ' + anims.join(', '));
    expect(s.results.some((m) => m.pose === 'celebrate' && m.anim === 'IMG'), 'the iPhone results do not loop the celebration: ' + JSON.stringify(s.results));
    out.iphone = anims;
  } finally { await i.close(); }
  return out;
};

module.exports = { runs };
