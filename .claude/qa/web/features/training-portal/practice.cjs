// training-portal/practice — a child's second finish of the same quiz is a practice round (moved from training.feature @T211):
// the card says so and shows the FIRST score, the share carries the first score, and the class league keeps the first score.
'use strict';
const { L, expect, PLAIN, quiz } = require('./lib.cjs');
const { WAIT, onScreen } = L;
const runs = {};
const M = (m) => onScreen(m);

runs.T211 = async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  const { code } = await quiz(ctx, { topic: 'Practice rounds', qs: [...PLAIN, ['A new plant grows from which part?', ['Seed', 'Leaf', 'Stem', 'Flower'], 'A']] });
  const name = 'Pra' + Math.floor(Math.random() * 1e5);
  // first finish: 3/3 (through the bot API, the phone keeps the child as the page does)
  const first = await L.finishFast(page, ctx, code, name);
  expect(first.result && first.result.card && first.result.card.correct === 3, 'the first finish scored ' + JSON.stringify(first.result && first.result.card));
  // the same child plays it again on this phone ("Play again"), one answer wrong: 2/3
  await page.goto(ctx.baseUrl + '/q/' + code + '?again=1', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector(M('M6') + ' .wq-opt, ' + M('M5') + ', #wq-play-as, #wq-cont', { state: 'visible', timeout: WAIT });
  if (await page.$('#wq-play-as')) await page.click('#wq-play-as');
  else if (await page.$('#wq-cont')) await page.click('#wq-cont');
  await page.waitForSelector(M('M6') + ' .wq-opt', { state: 'visible', timeout: WAIT });
  const b = await L.boot(page);
  await L.play(page, b.quiz.questions, b.quiz.questions.length, 0);
  await L.toResults(page);
  await page.click('#wq-card').catch(() => {});
  await page.waitForSelector('.wq-scorecard', { state: 'visible', timeout: WAIT });
  const s = await L.stored(page, 'wq_s_' + code);
  expect(s && s.child && s.child.first === name, 'the second round did not play as the same child: ' + JSON.stringify(s && s.child));
  const banner = await page.$eval('.wq-banner', (e) => e.innerText.trim()).catch(() => '');
  expect(/practice/i.test(banner) && /3\/3/.test(banner), 'the card does not say it is a practice round with the first score: "' + banner + '"');
  const card = s.result && s.result.card;
  expect(card && card.practice && card.kept && card.kept.correct === 3, 'the finish is not a practice round keeping 3/3: ' + JSON.stringify(card));
  // the share carries the first score (no share menu: the page's own share screen shows the message)
  await page.evaluate(() => Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }));
  await page.click('#wq-share');
  await page.waitForSelector(M('M12-fallback'), { state: 'attached', timeout: WAIT });
  const msg = await L.inner(page, M('M12-fallback') + ' .wq-card');
  expect(/3\/3|3 out of 3/.test(msg) && !/2\/3|2 out of 3/.test(msg), 'the share does not carry the first score: "' + msg + '"');
  await page.click('#wq-back');
  await page.waitForSelector('.wq-scorecard', { state: 'visible', timeout: WAIT });
  // the class league keeps the first score: the child's own row
  await page.click('#wq-class');
  await page.waitForSelector(M('M11'), { state: 'attached', timeout: 2 * WAIT });
  await L.sleep(1200);
  const row = await page.evaluate((n) => { const r = [...document.querySelectorAll('#wq .wq-row, #wq li, #wq tr, #wq .wq-brow')].find((e) => e.innerText.includes(n)); return r ? r.innerText.replace(/\s+/g, ' ').trim() : document.body.innerText.replace(/\s+/g, ' ').slice(0, 300); }, name);
  // the bot's own record: the report and the league read the first counted finish
  const counted = await L.rows(ctx, "select q.correct_answers, q.status from quiz_sessions q where q.share_code_id = (select id from quiz_share_codes where code = " + L.q(code) + ") and q.status = 'completed' order by q.created_at");
  expect(/3\/3|100\s*%/.test(row) && !/2\/3|67\s*%/.test(row), 'the league row is not the first score: "' + row.slice(0, 160) + '"');
  return { banner, card: { practice: card.practice, kept: card.kept, now: { correct: card.correct } }, shared: msg.split('\n')[0], league: row.slice(0, 120), sessions: counted };
};

module.exports = { runs };
