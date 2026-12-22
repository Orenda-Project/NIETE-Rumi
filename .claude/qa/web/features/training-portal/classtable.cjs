// training-portal/classtable — the class table opened from "See my class" (moved from training.feature @T988): with
// web_quiz_class_doors the table is asked for once on idle and kept 60 s (wq.js warmBoard/boardGet), the tap opens it from
// that answer; a failed or older answer is asked again; the child's place is kept on the phone as a number per code and
// child (wq_cp_<code>_<chip>), and with the adventure look the next visit says how they moved (moveLine). The set-up is
// web-quiz-child-page classdoors (T984)'s: two classmates, then the child finishes on the page.
'use strict';
const crypto = require('crypto');
const { L, expect } = require('./lib.cjs');
const F = require('../teacher-report/fixture.cjs');
const { CODES } = L;
const runs = {};
const WAIT = 30000;
const DOORS = { web_quiz_home_v3: true, web_quiz_class_doors: true, web_quiz_adventure_look: true };
const off = (ctx) => F.switches(ctx, { web_quiz_home_v3: null, web_quiz_class_doors: null, web_quiz_adventure_look: null });
const nm = (p) => p + String(crypto.randomInt(1000, 9999));
const isBoard = (u) => /\/api\/wq\/board\//.test(new URL(u).pathname);
const screen = (page) => page.$eval('#wq', (e) => e.getAttribute('data-m')).catch(() => null);
async function toScreen(page, m) { await page.waitForSelector('#wq[data-m="' + m + '"]', { state: 'attached', timeout: WAIT }); await L.sleep(800); }
const kept = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('wq_cp_')).map((k) => [k, localStorage.getItem(k)]));

async function classmates(page, ctx, code) {
  const P0 = await L.newPhone(page);
  try {
    for (const n of ['Areeba', 'Daniyal']) {
      await P0.page.context().clearCookies(); await P0.page.goto(ctx.baseUrl + '/wq/probe.html'); await P0.page.evaluate(() => localStorage.clear());
      await L.finishFast(P0.page, ctx, code, nm(n), { open: false });
    }
  } finally { await P0.close(); }
}

runs.T988 = async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  await F.switches(ctx, DOORS);
  try {
    const code = await L.ownCode(ctx, 'CT' + crypto.randomBytes(3).toString('hex').toUpperCase().slice(0, 5), CODES.OPEN);
    await classmates(page, ctx, code);
    const asks = [];
    page.on('request', (r) => { if (isBoard(r.url())) asks.push(Date.now()); });
    const name = nm('Zoya');
    const fin = await L.finishAsNew(page, ctx, code, name);
    expect(await screen(page) === 'M9' && await page.$('#wq-class'), 'the finish did not land on results with "See my class"');
    // idle on the results: asked for once
    await L.sleep(3500);
    const warmed = asks.length;
    expect(warmed === 1, 'idle on "See my class" the table was asked for ' + warmed + ' times, not once');
    await page.click('#wq-class');
    await toScreen(page, 'M11');
    expect(asks.length === 1, 'the tap asked for the table again (' + asks.length + ' asks)');
    const rows = await page.$$eval('#wq tr:not(.wq-skrow), #wq li', (els) => els.length);
    expect(rows >= 3, 'the table opened with ' + rows + ' rows');
    // the child's place kept on the phone: a number per code and child, never a name
    const k1 = await kept(page);
    const mine = k1.find(([k]) => k.startsWith('wq_cp_' + code + '_'));
    expect(mine && /^\d+$/.test(String(mine[1])), 'the place is not kept as a number for this code: ' + JSON.stringify(k1));
    expect(!k1.some(([k, v]) => (k + v).includes(name)), 'the kept place carries the child\'s name');
    // the next visit, with the adventure look: one line over the table
    await page.goBack().catch(() => {}); await L.sleep(1000);
    if (!(await page.$('#wq-class'))) { await page.reload(); await page.waitForSelector('#wq-class', { state: 'visible', timeout: WAIT }); }
    await L.sleep(3500);
    const asks2 = asks.length;
    await page.click('#wq-class');
    await toScreen(page, 'M11');
    const move = await page.$eval('.wq-move', (e) => ({ move: e.getAttribute('data-move'), text: e.innerText.trim() })).catch(() => null);
    const adv = await page.evaluate(() => document.documentElement.classList.contains('wq-adv'));
    expect(adv, 'the adventure look is not on');
    expect(move && ['up', 'same', 'down'].includes(move.move), 'the next visit shows no "moved" line: ' + JSON.stringify(move));
    expect(asks.length === asks2, 'the second tap asked again although the warm answer was fresh');
    // an older answer: idle past 60 s, the tap asks again
    await page.goBack().catch(() => {}); await L.sleep(1000);
    if (!(await page.$('#wq-class'))) { await page.reload(); await page.waitForSelector('#wq-class', { state: 'visible', timeout: WAIT }); }
    await L.sleep(62000);
    const asks3 = asks.length;
    await page.click('#wq-class');
    await toScreen(page, 'M11');
    expect(asks.length === asks3 + 1, 'an answer older than 60 s was used (' + (asks.length - asks3) + ' asks at the tap)');
    // a failed warm answer: the tap asks again and the table opens with rows
    await page.goBack().catch(() => {}); await L.sleep(500);
    let failOnce = true;
    await page.route(/\/api\/wq\/board\//, (route) => { if (failOnce) { failOnce = false; return route.abort(); } return route.continue(); });
    await page.reload(); await page.waitForSelector('#wq-class', { state: 'visible', timeout: WAIT }); await L.sleep(3500);
    const asks4 = asks.length;
    await page.click('#wq-class');
    await toScreen(page, 'M11');
    await page.unroute(/\/api\/wq\/board\//);
    expect(asks.length === asks4 + 1, 'a failed warm answer was not asked again at the tap');
    expect(await page.$$eval('#wq tr:not(.wq-skrow), #wq li', (els) => els.length) >= 3, 'after a failed warm answer the table did not open');
    // a table that is not there: a friend's challenge code — said so, with one way on, never "no internet"
    const chal = fin.result && fin.result.challenge_code;
    let none = null;
    if (chal) {
      const P = await L.newPhone(page);
      try {
        await P.page.goto(ctx.baseUrl + '/q/' + chal + '/class', { waitUntil: 'domcontentloaded' });
        await P.page.waitForSelector('#wq[data-m="M11-none"], #wq[data-m="M11"]', { state: 'attached', timeout: WAIT });
        none = await P.page.evaluate(() => ({ m: document.getElementById('wq').getAttribute('data-m'), text: document.getElementById('wq').innerText.replace(/\s+/g, ' ').trim(),
          btns: [...document.querySelectorAll('#wq button')].map((b) => b.innerText.trim()) }));
      } finally { await P.close(); }
      expect(none.m === 'M11-none' && none.text.includes('This table opens for a class quiz.') && !/internet|try again/i.test(none.text), 'a friend\'s challenge table reads: ' + JSON.stringify(none));
      expect(none.btns.length === 1 && /Play|Home/.test(none.btns[0]), 'the missing table offers ' + JSON.stringify(none.btns));
    }
    // the switch off: nothing asked early, nothing kept
    await F.switches(ctx, { web_quiz_class_doors: null });
    await L.sleep(31000);   // the bot's 30 s settings cache
    const P2 = await L.newPhone(page);
    let offSeen;
    try {
      const offAsks = [];
      P2.page.on('request', (r) => { if (isBoard(r.url())) offAsks.push(1); });
      await L.finishAsNew(P2.page, ctx, code, nm('Offy'));
      await L.sleep(3500);
      offSeen = { asks: offAsks.length, kept: (await kept(P2.page)).length };
    } finally { await P2.close(); }
    expect(offSeen.asks === 0 && offSeen.kept === 0, 'with the switch off: ' + JSON.stringify(offSeen));
    return { blocked: 'proved: one ask on idle, the tap from it, kept 60 s, older and failed answers asked again, the place kept as a number, the adventure "moved" line ('
      + (move && move.move) + '), the missing table line' + (chal ? '' : ' (no challenge code minted: not checked)') + ', and nothing asked or kept with the switch off. Not driven: the Urdu lines (Urdu digits) and an English quiz\'s table or league shown in Urdu (class label, Play on screen, 48 px chips) — the page takes its language from the quiz, and this driver has no Urdu view of an English quiz yet' };
  } finally { await off(ctx); }
};

module.exports = { runs };
