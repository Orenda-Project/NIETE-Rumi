// web-quiz-child-page/brand — the page's brand as configuration (bd-q8wt5e.42; moved from training.feature @T185–@T187).
// bot/shared/config/web-quiz-brand.js picks the brand (app_settings web_quiz_brand, then ORG_NAME/BOT_NAME, then NIETE),
// the bot names its key in the quiz payload and the portal edge dresses the page with it. The bot caches the setting
// row for 5 minutes, so a scenario that changes it polls the page's boot until the bot serves the new key.
'use strict';
const L = require('./lib.cjs');
const { expect, CODES, sleep } = L;
const modes = {}, runs = {};
const on = (id, mode, fn) => { modes[id] = mode; runs[id] = fn; };

const BRAND_WAIT = 6.5 * 60 * 1000;   // the bot's brand cache is 5 minutes (web-quiz-brand.js CACHE_MS)
const bootOf = (html) => { const m = html.match(/<script id="boot" type="application\/json">([\s\S]*?)<\/script>/); return m ? JSON.parse(m[1]) : null; };
const meta = (html, prop) => L.unesc((html.match(new RegExp('<meta (?:property|name)="' + prop.replace(':', '\\:') + '" content="([^"]*)"')) || [])[1] || '');

// Store `value` as web_quiz_brand (null removes the row), then wait until the quiz page's boot names `want`.
// The brand row is cached 5 minutes by EACH service that reads it: the bot (the payload's key) and the portal edge (the
// fast first paint names it before the bot answers). A scenario that changed the row puts it back and then waits until
// every cache read before that has expired, so no scenario after it in the same database sees the other brand.
let lastChange = 0;
async function brandBack(ctx, page) {
  await brandAs(ctx, page, null, 'niete');
  const until = lastChange + BRAND_WAIT - 60000;   // 5.5 minutes after the last change
  if (Date.now() < until) await sleep(until - Date.now());
}
async function brandAs(ctx, page, value, want) {
  const now = await (await page.request.get(ctx.baseUrl + '/q/' + CODES.OPEN)).text();
  const stored = await L.one(ctx, "select value::text from app_settings where key = 'web_quiz_brand'");
  const wantStored = value === null ? '' : value;
  if (stored !== wantStored) {
    if (value === null) await ctx.sql("delete from app_settings where key = 'web_quiz_brand'");
    else await L.base.setSetting(ctx, 'web_quiz_brand', value);
    lastChange = Date.now();
  } else if ((bootOf(now) || {}).brand && bootOf(now).brand.key === want) return 0;
  const t0 = Date.now();
  let seen = null;
  while (Date.now() - t0 < BRAND_WAIT) {
    const b = bootOf(await (await page.request.get(ctx.baseUrl + '/q/' + CODES.OPEN)).text());
    seen = b && b.brand && b.brand.key;
    if (seen === want) return Date.now() - t0;
    await sleep(5000);
  }
  throw new Error('web_quiz_brand = ' + value + ': the page still wears "' + seen + '" after ' + BRAND_WAIT / 1000 + ' s (want "' + want + '")');
}

// What the page shows a person, and what its head tells a link preview, on the landing, the scorecard and the closed page.
async function surfaces(page, ctx, name, code) {
  const out = {};
  const html = await (await page.request.get(ctx.baseUrl + '/q/' + code)).text();
  out.head = { site: meta(html, 'og:site_name'), image: meta(html, 'og:image'), theme: meta(html, 'theme-color'),
    icon: (html.match(/<link rel="icon" href="([^"]*)"/) || [])[1] || '', vars: (html.match(/<style id="wq-brand">([^<]*)<\/style>/) || [])[1] || '',
    title: (html.match(/<title>([^<]*)<\/title>/) || [])[1] || '' };
  await L.openQuiz(page, ctx, code);
  out.landing = { bar: await page.$eval('.wq-brand', (e) => ({ label: e.getAttribute('aria-label'), name: (e.querySelector('.wq-lock b') || {}).innerText, sub: (e.querySelector('.wq-lock small') || {}).innerText, mark: Boolean(e.querySelector('.wq-mark svg')) })),
    proof: await page.$eval('.wq-proof', (e) => e.innerText.trim()).catch(() => ''), text: await L.text(page) };
  const fin = await L.finishFast(page, ctx, code, name);
  out.card = { header: await page.$eval('.wq-scorecard header', (e) => ({ text: e.innerText.trim(), mark: Boolean(e.querySelector('.wq-mark svg')) })), text: await L.text(page) };
  // the landing again, now that a child has finished a share-link quiz today: the ICT-wide count shows
  await page.evaluate((c) => localStorage.removeItem('wq_s_' + c), code);
  await L.openQuiz(page, ctx, code);
  out.proofAfter = await page.$eval('.wq-proof', (e) => e.innerText.trim()).catch(() => '');
  const closed = await page.request.get(ctx.baseUrl + '/q/' + CODES.CLOSED);
  const chtml = await closed.text();
  await page.goto(ctx.baseUrl + '/q/' + CODES.CLOSED, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.wq-closed', { state: 'visible', timeout: L.WAIT });
  out.closed = { site: meta(chtml, 'og:site_name'), image: meta(chtml, 'og:image'), icon: (chtml.match(/<link rel="icon" href="([^"]*)"/) || [])[1] || '',
    bar: await page.$eval('.wq-brand', (e) => ({ name: (e.querySelector('.wq-lock b') || {}).innerText, sub: (e.querySelector('.wq-lock small') || {}).innerText, mark: Boolean(e.querySelector('.wq-mark svg')) })).catch(() => null),
    text: await L.text(page) };
  out.finished = fin.result && fin.result.correct;
  return out;
}

// @T185 — nothing names a brand: the NIETE mark and colours everywhere, "FOR STUDENTS", the Islamabad count.
on('T185', 'off', async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  const waited = await brandAs(ctx, page, null, 'niete');
  const s = await surfaces(page, ctx, 'Brandn' + Math.floor(Math.random() * 1e5), await L.ownCode(ctx, 'BR85AB'));
  expect(s.head.site === 'NIETE', 'og:site_name is "' + s.head.site + '"');
  expect(/\/wq\/og\.jpg/.test(s.head.image), 'the link preview image is ' + s.head.image);
  expect(s.head.theme === '#333748', 'theme-color is ' + s.head.theme);
  expect(/--brand:#47BA7D/.test(s.head.vars) && /--brand-ink:#333748/.test(s.head.vars), 'the page colours are not NIETE\'s: ' + s.head.vars.slice(0, 120));
  const icon = decodeURIComponent(s.head.icon);
  expect(/^data:image\/svg\+xml,/.test(s.head.icon) && /#333748/.test(icon) && /#47BA7D/.test(icon), 'the tab icon is not the NIETE tile');
  expect(s.landing.bar.label === 'NIETE' && s.landing.bar.name === 'NIETE' && s.landing.bar.mark, 'the bar is ' + JSON.stringify(s.landing.bar));
  expect(s.landing.bar.sub === 'FOR STUDENTS', 'the bar\'s line under the name is "' + s.landing.bar.sub + '"');
  expect(/^NIETE\b/.test(s.card.header.text) && s.card.header.mark, 'the scorecard header is ' + JSON.stringify(s.card.header));
  expect(/\b\d[\d,]* (child|children) in Islamabad played today\b/.test(s.proofAfter), 'the count line reads "' + s.proofAfter + '"');
  expect(s.closed.site === 'NIETE' && /\/wq\/og\.jpg/.test(s.closed.image) && s.closed.bar && s.closed.bar.name === 'NIETE' && s.closed.bar.mark,
    'the closed page is not NIETE\'s: ' + JSON.stringify({ site: s.closed.site, image: s.closed.image, bar: s.closed.bar }));
  return { head: { site: s.head.site, image: s.head.image, theme: s.head.theme }, bar: s.landing.bar, card: s.card.header.text, count: s.proofAfter, closed: s.closed.bar, brandWaitMs: waited };
});

// @T187 — right, not yet and the stars keep their own colours, under the default brand and under Rumi.
async function answerColours(page, ctx, code) {
  const plan = await L.reachPlan(page, ctx, code, 'Colour' + Math.floor(Math.random() * 1e5));
  // land on question 2 through the API (question 1 answered right), so no identity screen comes first
  const r = await L.reachGo(page, ctx, plan, plan.quiz.questions[1]);
  await L.tap(page, '.wq-opt[data-slot="' + L.wrongSlot(r.q) + '"]');
  await page.waitForSelector('.wq-opt.wq-picked', { state: 'visible', timeout: L.WAIT });
  const notyet = await page.evaluate(() => {
    const cs = (s, p) => { const e = document.querySelector(s); return e ? getComputedStyle(e)[p] : null; };
    return { picked: cs('.wq-opt.wq-picked', 'borderTopColor'), right: cs('.wq-opt.wq-right', 'borderTopColor'), fb: cs('.wq-fb.wq-no', 'color'),
      brand: getComputedStyle(document.documentElement).getPropertyValue('--brand').trim() };
  });
  await L.nextQ(page);
  // the second question, answered right
  await page.waitForSelector(L.onScreen('M6') + ' .wq-opt', { state: 'visible', timeout: L.WAIT });
  const q2 = await L.current(page, r.qs);
  await L.answerRight(page, q2);
  const right = await page.evaluate(() => {
    const cs = (s, p) => { const e = document.querySelector(s); return e ? getComputedStyle(e)[p] : null; };
    return { right: cs('.wq-opt.wq-right', 'borderTopColor'), fb: cs('.wq-fb.wq-ok', 'color') };
  });
  // the stars of a finished quiz
  await L.finishFast(page, ctx, code, 'Star' + Math.floor(Math.random() * 1e5), { wrongAt: 0 });
  const star = await page.evaluate(() => { const p = document.querySelector('.wq-star.wq-on path'); return p ? getComputedStyle(p).fill : null; });
  return { notyet, right, star };
}
const GREEN = 'rgb(35, 121, 77)', AMBER = 'rgb(138, 94, 6)', GOLD = 'rgb(246, 183, 60)';
function sameColours(c, where) {
  expect(c.notyet.picked === AMBER, where + ': a wrong pick is ' + c.notyet.picked + ', not the amber of "not yet"');
  expect(c.notyet.right === GREEN, where + ': the right option shown after a wrong pick is ' + c.notyet.right);
  expect(c.notyet.fb === AMBER, where + ': the "not yet" line is ' + c.notyet.fb);
  expect(c.right.right === GREEN && c.right.fb === GREEN, where + ': a right answer is ' + JSON.stringify(c.right));
  expect(c.star === GOLD, where + ': a won star is ' + c.star + ', not gold');
}
on('T187', 'off', async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  await brandAs(ctx, page, null, 'niete');
  const code = await L.ownCode(ctx, 'BR87AB');
  const niete = await answerColours(page, ctx, code);
  sameColours(niete, 'NIETE');
  await brandAs(ctx, page, '"rumi"', 'rumi');
  let rumi;
  try {
    rumi = await answerColours(page, ctx, code);
    expect(/^#F06E42$/i.test(rumi.notyet.brand), 'the Rumi page\'s --brand is ' + rumi.notyet.brand);
    sameColours(rumi, 'Rumi');
  } finally { await brandBack(ctx, page); }
  return { niete, rumi };
});

// @T186 — a deployment that names another brand: Rumi on every screen, no NIETE or Islamabad; an unknown brand is ignored.
const COLOUR_WORDS = /\b(green|blue|navy|coral|orange|red|yellow) (button|one|tile)\b|\btap the (green|blue|navy|coral|orange)\b/i;
on('T186', 'off', async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  const waited = await brandAs(ctx, page, '"rumi"', 'rumi');
  let s, unknownMs;
  try {
    s = await surfaces(page, ctx, 'Brandr' + Math.floor(Math.random() * 1e5), await L.ownCode(ctx, 'BR86AB'));
    expect(s.head.site === 'Rumi' && /\/wq\/og-rumi\.jpg/.test(s.head.image), 'the link preview is ' + JSON.stringify({ site: s.head.site, image: s.head.image }));
    expect(s.head.theme === '#0E2058' && /--brand:#F06E42/.test(s.head.vars) && /--brand-ink:#0E2058/.test(s.head.vars), 'the colours are not Rumi\'s navy and coral: ' + s.head.vars.slice(0, 120));
    expect(s.landing.bar.name === 'Rumi' && s.landing.bar.mark, 'the bar is ' + JSON.stringify(s.landing.bar));
    expect(/^Rumi\b/.test(s.card.header.text), 'the scorecard header is "' + s.card.header.text + '"');
    expect(s.closed.site === 'Rumi' && s.closed.bar && s.closed.bar.name === 'Rumi', 'the closed page is ' + JSON.stringify({ site: s.closed.site, bar: s.closed.bar }));
    const said = [s.head.title, s.head.site, s.landing.text, s.card.text, s.proofAfter, s.closed.text, s.closed.site, decodeURIComponent(s.head.icon)].join('\n');
    expect(!/NIETE|Islamabad|اسلام آباد/.test(said), 'a Rumi screen still says ' + (said.match(/NIETE|Islamabad|اسلام آباد/) || [])[0]);
    expect(!s.proofAfter || /children? played today/.test(s.proofAfter), 'the count line reads "' + s.proofAfter + '"');
    const colourWord = [s.landing.text, s.card.text, s.closed.text].join('\n').match(COLOUR_WORDS);
    expect(!colourWord, 'a help line names a button by its colour: "' + (colourWord || [])[0] + '"');
    // a brand the configuration does not know: the default brand
    unknownMs = await brandAs(ctx, page, '"acme"', 'niete');
  } finally { await brandBack(ctx, page); }
  return { head: { site: s.head.site, image: s.head.image, theme: s.head.theme }, bar: s.landing.bar, card: s.card.header.text, count: s.proofAfter, brandWaitMs: waited, unknownFallsBackMs: unknownMs,
    note: 'ORG_NAME / BOT_NAME naming Rumi is the same brandKey() path with no setting stored; this lane cannot restart the bot with another ORG_NAME, so the setting carries it' };
});

module.exports = { runs, modes };
