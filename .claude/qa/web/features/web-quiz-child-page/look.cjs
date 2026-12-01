// web-quiz-child-page/look — how the page draws: the card with no class label, the Urdu animal badges, the Urdu face,
// and a mascot picture that does not load (bd-q8wt5e.42; moved from training.feature @T162 @T160 @T991 @T206).
'use strict';
const L = require('./lib.cjs');
const { expect, CODES, WAIT } = L;
const modes = {}, runs = {};
const on = (id, mode, fn) => { modes[id] = mode; runs[id] = fn; };

// A brand-new code of the plant quiz that no other scenario touches, bound to no class (so its class has no label yet).
const NOLABEL = 'NL62AB';
async function freshCode(ctx, code) {
  await ctx.sql("insert into quiz_share_codes (code, quiz_id, teacher_user_id, teacher_name, topic, language, active, uses_count, expires_at, created_at) "
    + "select " + L.q(code) + ", quiz_id, teacher_user_id, teacher_name, topic, language, true, 0, null, now() from quiz_share_codes where code = " + L.q(CODES.OPEN)
    + " on conflict (code) do nothing");
}
// the joining dot (" · ", Urdu "، ") at either end of a line; a sentence's own full stop is not one
const DOT = /^\s*[·.،]|[·،]\s*$/;

// @T162 — a class with no label never leaves a dangling dot on the card or the league table.
on('T162', 'off', async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  await freshCode(ctx, NOLABEL);
  const before = await (await page.request.get(ctx.baseUrl + '/api/wq/quiz/' + NOLABEL)).json();
  expect(before.cls && !before.cls.label, 'the fresh code already has a class label: ' + JSON.stringify(before.cls));
  // a child who gives no class: the code's class stays without a label after the finish
  await L.finishFast(page, ctx, NOLABEL, 'Nolabel' + Math.floor(Math.random() * 1e5), { cls: '' });
  const header = await page.$eval('.wq-scorecard header', (e) => e.innerText.trim());
  // the brand's name alone, nothing after it (the deployment's brand: NIETE unless web_quiz_brand names another)
  const brandName = ((await L.boot(page)) || {}).brand ? (await L.boot(page)).brand.name : 'NIETE';
  expect(header === brandName, 'the card\'s header reads "' + header + '", not "' + brandName + '" alone');
  const cardLines = await page.$eval('.wq-scorecard', (e) => e.innerText.split('\n').map((x) => x.trim()).filter(Boolean));
  const badCard = cardLines.filter((x) => DOT.test(x));
  expect(!badCard.length, 'a card line starts or ends with a dot: ' + JSON.stringify(badCard));
  // the class league table of the same code
  await page.goto(ctx.baseUrl + '/q/' + NOLABEL + '/class', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.wq-board, table, ' + L.onScreen('M10') + ', .wq-tablepage', { state: 'visible', timeout: WAIT }).catch(() => null);
  await L.sleep(1500);
  const boardLines = (await L.text(page)).split('\n').map((x) => x.trim()).filter(Boolean);
  const badBoard = boardLines.filter((x) => DOT.test(x));
  expect(boardLines.length > 2, 'the league table did not draw: ' + JSON.stringify(await L.showing(page)));
  expect(!badBoard.length, 'a league table line starts or ends with a dot: ' + JSON.stringify(badBoard));
  const after = await (await page.request.get(ctx.baseUrl + '/api/wq/quiz/' + NOLABEL)).json();
  return { header, cardLines: cardLines.slice(0, 6), board: boardLines.slice(0, 8), labelAfter: after.cls && after.cls.label };
});

// @T160 — in Urdu every animal sits inside its round badge, and in line with the name.
// Every .wq-ani inside `sel`: is its glyph inside the badge box, is the badge round, and does it sit on the same line as
// the name written beside it (the text of its own parent, the badge left out)?
async function badges(page, sel) {
  return page.$$eval(sel + ' .wq-ani', (els) => els.map((a) => {
    const r = a.getBoundingClientRect();
    const g = document.createRange(); g.selectNodeContents(a);
    const kid = a.firstElementChild;
    const inner = kid ? kid.getBoundingClientRect() : g.getBoundingClientRect();
    const host = a.parentElement;
    const texts = [...host.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim());
    let nr = null;
    if (texts.length) { const t = document.createRange(); t.selectNodeContents(texts[0]); nr = t.getBoundingClientRect(); }
    return { name: texts.map((n) => n.textContent.trim()).join(' ').slice(0, 30), round: getComputedStyle(a).borderRadius,
      box: [r.left, r.top, r.width, r.height].map(Math.round), glyph: [inner.left, inner.top, inner.width, inner.height].map(Math.round),
      inside: inner.left >= r.left - 1 && inner.right <= r.right + 1 && inner.top >= r.top - 1 && inner.bottom <= r.bottom + 1,
      midGap: nr ? Math.round(Math.abs((r.top + r.bottom) / 2 - (nr.top + nr.bottom) / 2)) : null };
  }));
}
on('T160', 'v2', async (page, ctx) => {
  await L.setMode(ctx, page, 'v2');
  const ur = await L.ownCode(ctx, 'UR60AB', CODES.UR);
  const kids = await Promise.all(['Hina Testwala', 'Omar Testwala'].map((n) => L.chipFor(ctx, ur, n)));
  await L.remember(page, ctx, kids.map(({ chip, first, animal }) => ({ chip, first, animal })));
  await L.openQuiz(page, ctx, ur);
  expect((await page.$eval('html', (e) => e.lang)) === 'ur', 'not an Urdu page');
  await page.waitForSelector('.wq-kid-big, .wq-kid', { state: 'visible', timeout: WAIT });
  const who = await badges(page, '#wq');
  expect(who.length >= 2, 'the phone\'s children are not listed with animals: ' + JSON.stringify(who));
  for (const b of who) {
    expect(b.inside, 'the animal spills out of its badge on "' + b.name + '": ' + JSON.stringify(b));
    expect(/50%|\d{2,}px/.test(b.round), 'the badge on "' + b.name + '" is not round: ' + b.round);
    expect(b.midGap == null || b.midGap <= 8, 'the animal on "' + b.name + '" is out of line with the name: ' + JSON.stringify(b));
  }
  // the scorecard and the class table of an Urdu finish: the animal in line with the name
  await L.finishFast(page, ctx, ur, 'Hina Testwala');
  const card = await badges(page, '.wq-scorecard');
  expect(card.length === 1 && card[0].midGap != null && card[0].midGap <= 8, 'the scorecard\'s animal is out of line with the name: ' + JSON.stringify(card));
  await page.goto(ctx.baseUrl + '/q/' + ur + '/class', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('tr .wq-ani', { state: 'visible', timeout: WAIT });
  const rows = await badges(page, 'tr');
  expect(rows.length, 'no league row carries an animal');
  for (const r of rows) expect(r.midGap != null && r.midGap <= 8, 'a league row\'s animal is out of line with its name: ' + JSON.stringify(r));
  const withAni = rows;
  return { who, card, rows: withAni.slice(0, 4),
    note: '"Is this you?" is the name-first confirm of an unknown typed name; its badge is the same .wq-ani (wq.js ani()) the chips above use' };
});

// @T991 — an Urdu quiz opens in its Nastaliq face from the first screen; an English quiz never downloads it.
async function fontsOf(page, ctx, code) {
  const reqs = [];
  const onReq = (r) => reqs.push({ url: r.url(), t: Date.now() });
  page.on('request', onReq);
  const fontSizes = {};
  const onResp = async (r) => { if (/\/wq\/fonts\//.test(r.url())) { try { fontSizes[new URL(r.url()).pathname] = (await r.body()).length; } catch (_) { /* gone */ } } };
  page.on('response', onResp);
  const html = await (await page.request.get(ctx.baseUrl + '/q/' + code)).text();
  await L.openQuiz(page, ctx, code);
  const firstScreen = await page.evaluate(() => {
    const h = document.querySelector('#wq h1, #wq h2, #wq .wq-title, #wq p');
    return { family: h ? getComputedStyle(h).fontFamily : '', loaded: document.fonts.check('20px "WQ Nastaliq"', 'پودے'), text: h ? h.innerText.slice(0, 40) : '' };
  });
  await L.sleep(1500);
  page.off('request', onReq); page.off('response', onResp);
  return { html, reqs, fontSizes, firstScreen };
}
on('T991', 'off', async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  const ur = await fontsOf(page, ctx, CODES.UR);
  const preload = (ur.html.match(/<link rel="preload" href="([^"]+)" as="font"[^>]*>/) || [])[1];
  expect(preload && /^\/wq\/fonts\/wq-nastaliq-\d+\.woff2$/.test(preload), 'the Urdu page preloads no Nastaliq face from the portal: ' + preload);
  const iPre = ur.html.indexOf('rel="preload" href="' + preload), iCss = ur.html.indexOf('rel="stylesheet"');
  expect(iCss < 0 || iPre < iCss, 'the face is asked for after the stylesheet that uses it');
  const fonts = ur.reqs.filter((r) => /\/wq\/fonts\/wq-nastaliq/.test(r.url));
  expect(fonts.length >= 1 && fonts.every((r) => r.url.startsWith(ctx.baseUrl)), 'the face is not fetched from the portal itself: ' + JSON.stringify(fonts.map((r) => r.url)));
  const distinct = [...new Set(fonts.map((r) => new URL(r.url).pathname))];
  expect(distinct.length === 1 && distinct[0] === preload, 'more than one Nastaliq file, or not the preloaded one: ' + JSON.stringify(distinct));
  const bytes = ur.fontSizes[preload];
  expect(!bytes || bytes < 120 * 1024, 'the face is ' + bytes + ' bytes, not one small file');
  expect(ur.firstScreen.loaded, 'the first screen showed before its Nastaliq face had loaded (it would jump): ' + JSON.stringify(ur.firstScreen));
  expect(/WQ Nastaliq/.test(ur.firstScreen.family), 'the first screen\'s Urdu is set in ' + ur.firstScreen.family);
  // a phone that has never opened an Urdu quiz (a fresh browser: nothing cached, no request of the Urdu page in flight)
  const fresh = await L.newPhone(page);
  let en;
  try { en = await fontsOf(fresh.page, ctx, CODES.OPEN); } finally { await fresh.close(); }
  const enFonts = en.reqs.filter((r) => /\/wq\/fonts\/wq-nastaliq/.test(r.url));
  expect(!enFonts.length && !/as="font"[^>]*nastaliq|nastaliq[^>]*as="font"/i.test(en.html), 'the English quiz downloads the Urdu face: ' + JSON.stringify(enFonts.map((r) => r.url)));
  return { preload, bytes, firstScreen: ur.firstScreen, englishFontRequests: enFonts.length };
});

// @T206 — a mascot picture that does not load is the older still, then nothing; never a broken-image box.
async function jugnuWith(page, ctx, failOld) {
  const phone = await L.newPhone(page);
  const p = phone.page;
  try {
    await p.route(/\/wq\/jugnu\/[a-z_]+\.(webp|webm)(\?.*)?$/, (r) => r.fulfill({ status: 404, body: 'gone' }));
    if (failOld) await p.route(/\/wq\/jugnu_[a-z]+\.webp(\?.*)?$/, (r) => r.fulfill({ status: 500, body: 'oops' }));
    L.watch(p);
    await L.openQuiz(p, ctx, CODES.OPEN);
    await L.sleep(2500);
    const seen = await p.$$eval('.wq-jimg', (els) => els.map((s) => {
      const im = s.querySelector('img:not(.wq-anim)');
      const vis = (e) => { if (!e) return false; const cs = getComputedStyle(e); const r = e.getBoundingClientRect(); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0 && getComputedStyle(s).display !== 'none'; };
      return { gone: /(^| )wq-jgone( |$)/.test(s.className), src: im ? im.getAttribute('src') : null, ok: im ? im.complete && im.naturalWidth > 0 : false, visible: vis(im) };
    }));
    const broken = await p.$$eval('img', (els) => els.filter((e) => {
      const cs = getComputedStyle(e); const r = e.getBoundingClientRect();
      let n = e; let hidden = false; while (n) { if (getComputedStyle(n).display === 'none') { hidden = true; break; } n = n.parentElement; }
      return !hidden && cs.visibility !== 'hidden' && r.width > 0 && e.complete && e.naturalWidth === 0;
    }).map((e) => e.getAttribute('src')));
    const play = await p.$('#wq-play, #wq-play-as');
    return { seen, broken, play: Boolean(play) };
  } finally { await phone.close(); }
}
on('T206', 'off', async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  const a = await jugnuWith(page, ctx, false);
  expect(a.seen.length, 'the landing has no Jugnu to test');
  for (const s of a.seen) expect(s.visible && s.ok && /\/wq\/jugnu_[a-z]+\.webp/.test(s.src), 'with the new picture failing, Jugnu is not the older still: ' + JSON.stringify(s));
  expect(!a.broken.length, 'a broken picture shows: ' + JSON.stringify(a.broken));
  const b = await jugnuWith(page, ctx, true);
  for (const s of b.seen) expect(s.gone || !s.visible, 'with both pictures failing, Jugnu\'s place is still drawn: ' + JSON.stringify(s));
  expect(!b.broken.length, 'a broken picture shows: ' + JSON.stringify(b.broken));
  expect(b.play, 'the landing lost its Play button');
  return { olderStill: a.seen, bothFail: b.seen };
});

module.exports = { runs, modes };
