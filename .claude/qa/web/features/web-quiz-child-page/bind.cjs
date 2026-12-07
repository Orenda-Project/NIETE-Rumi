// web-quiz-child-page/bind — "Keep your place on WhatsApp" (web_quiz_phone_bind under web_quiz_identity_canon,
// dashboard/public/wq/wq-bind.js): the card on a chosen child's hub, the confirm sheet, the JUGNU- code, and "Saved ✓ /
// Undo" when the page comes back from WhatsApp (bd-kbo9h0.31.15).
//
// The family's phone and its /quiz reply are hub.cjs's (family, whatsapp: this run's mock Graph API). A code is minted
// only when the bot knows this deployment's WhatsApp number (web-quiz-bind-page botNumber: WHATSAPP_BOT_NUMBER); the
// lane's bot has none, so WQ221/WQ222 restart the run's bot with the same fictional 555-01xx number the test portal
// already carries (e2e-web.sh PORTAL_ENV_OVERRIDES), and restart it without it after — the leader-assess restart
// pattern. "Sent from the family's phone" is the mock's POST /inject: that phone texting the prefilled line.
'use strict';
const path = require('path');
const { execFile } = require('child_process');
const L = require('./lib.cjs');
const H = require('./hub.cjs');
const { expect, WAIT, CODES, onScreen, sleep, q } = L;
const M = (m) => onScreen(m);
const modes = {}, runs = {};
let PHONE = '';
const on = (id, mode, fn) => { modes[id] = mode; runs[id] = (page, ctx) => { [PHONE] = H.phonesFor(id); return fn(page, ctx); }; };
const BOT_NUMBER = '15550100000';   // = e2e-web.sh's portal WHATSAPP_BOT_NUMBER: fictional, opens nothing real
const WEEK = 7 * 86400000;

function sh(file, args) {
  return new Promise((resolve) => execFile(file, args, { timeout: 180000 }, (err, stdout, stderr) => resolve({ ok: !err, out: String(stdout || '') + String(stderr || '') })));
}
// The run's bot, restarted with (or without) the bot number. Every other override is the one dev-portal.sh starts it with.
async function botWithNumber(ctx, on) {
  const port = new URL(ctx.baseUrl).port;
  const env = ['INTERNAL_API_KEY=' + ctx.internalKey, 'PORTAL_URL=http://localhost:' + port, 'WEB_QUIZ_BASE_URL=https://localhost:' + port];
  if (on) env.push('WHATSAPP_BOT_NUMBER=' + BOT_NUMBER);
  const r = await sh('bash', [path.join(ctx.runDir, 'src', 'bot/scripts/e2e/local-stack.sh'), 'restart', 'bot', ctx.runDir, ...env]);
  if (!r.ok) throw new Error('could not restart the run\'s bot ' + (on ? 'with' : 'without') + ' the bot number: ' + r.out.replace(ctx.internalKey, '<key>').slice(-200));
  await sleep(1500);
}

// A chosen child's hub on the family's phone: a class-list child of 4-A of this scenario's own (hub.cjs freshKid: a
// child no other scenario binds, so the three-phones cap is never someone else's), bound to PHONE, one finish, the
// /quiz reply's link opened in this (fresh) browser, the child picked when the hub asks. The hub speaks the child's
// language from their plays: an Urdu finish (CODES.UR) gives an Urdu hub. The copied row's Urdu name is Tooba's, so it
// is cleared: the child is named by their own first name in both languages.
async function hubFor(page, ctx, first, roll, lang) {
  await L.setMode(ctx, page, 'roster');
  const kid = await H.freshKid(ctx, first, roll);
  await ctx.sql('update students set student_name_urdu = null where id = ' + q(kid));
  const full = first + ' Testwala';
  await H.family(ctx, PHONE, [full], page);
  await H.chipFinish(page, ctx, lang === 'ur' ? CODES.UR : CODES.OPEN, full, -1);
  const url = H.hubUrlOf(await H.whatsapp(ctx, PHONE, '/quiz'));
  expect(url, 'the /quiz reply carries no hub link');
  const run = String(url).replace(/^https?:\/\/[^/]+/, ctx.baseUrl);
  return { url: run, kid, open: () => openHub(page, run, first) };
}
async function openHub(page, url, first) {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector(M('H1') + ', ' + M('H2') + ', ' + M('H0') + ', ' + M('H-lock') + ', .wq-closed', { state: 'attached', timeout: WAIT });
  if (await page.$(M('H1'))) { await page.click('.wq-kid:has-text("' + first + '")'); }
  await page.waitForSelector(M('H2'), { state: 'attached', timeout: WAIT });
}
const card = (page) => page.waitForSelector('#wq-bind-slot .wqb-card', { state: 'visible', timeout: WAIT });
const later = (page) => page.evaluate(() => Number(localStorage.getItem('wq_bind_later')) || 0);
const codesOf = async (ctx, kid) => Number(await L.one(ctx, 'select count(*) from child_bind_codes where canonical_id = ' + q(kid)));
// The page comes back into view (back from WhatsApp): the visibility and focus events wq-bind.js listens for.
// The page's own events as it sends them (POST /api/wq/e, by sendBeacon or fetch): a beacon's Blob body is not readable
// from the request event, so the page's two senders are wrapped before it loads and each body is kept on window.__wqe.
async function pageEvents(page) {
  await page.addInitScript(() => {
    window.__wqe = [];
    const keep = (body) => { try { const t = typeof body === 'string' ? body : null; if (t) (JSON.parse(t).events || []).forEach((e) => window.__wqe.push(e)); } catch (_) { /* not JSON */ } };
    const beacon = navigator.sendBeacon && navigator.sendBeacon.bind(navigator);
    if (beacon) navigator.sendBeacon = (url, data) => { if (/\/api\/wq\/e$/.test(String(url)) && data && data.text) data.text().then(keep); return beacon(url, data); };
    const f = window.fetch.bind(window);
    window.fetch = (url, init) => { if (/\/api\/wq\/e$/.test(String(url)) && init && init.body) keep(init.body); return f(url, init); };
  });
  return { of: async (n) => (await page.evaluate(() => window.__wqe || [])).filter((e) => e.n === n) };
}
const backInView = (page) => page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')); });

on('WQ220', 'roster', async (page, ctx) => {
  const ev = await pageEvents(page);
  const h = await hubFor(page, ctx, 'Hira', 61);
  // the first open in this browser: no device cookie yet, so the hub renders locked and unlocks on the page itself
  await h.open();
  const c = await card(page);
  const shown = await c.evaluate((el) => ({ text: el.innerText, chip: [...el.querySelectorAll('bdi.wqb-chip')].map((b) => ({ t: b.textContent, dir: b.getAttribute('dir') })) }));
  expect(/Keep your place on WhatsApp/.test(shown.text), 'the card has no title: ' + shown.text);
  expect(shown.chip.some((b) => b.t === '/quiz' && b.dir === 'ltr'), 'the /quiz line has no left-to-right /quiz chip: ' + JSON.stringify(shown.chip));
  expect(/Keep my place/.test(shown.text) && /Not now/.test(shown.text), 'the card lacks "Keep my place" / "Not now": ' + shown.text);
  const reloaded = await page.evaluate(() => performance.getEntriesByType('navigation').length);
  await sleep(6000);   // the page-session queue flushes every 5 s
  const offered = await ev.of('bind_offered');
  expect(offered.length === 1 && offered[0].surface === 'hub' && offered[0].w === 'p', 'bind_offered for this page view: ' + JSON.stringify(offered));
  // "Not now": hidden on this device for 7 days
  await page.click('#wq-bind-slot [data-b="later"]');
  const until = await later(page);
  expect(Math.abs(until - (Date.now() + WEEK)) < 120000, '"Not now" hides the card until ' + new Date(until).toISOString() + ', not 7 days from now');
  await openHub(page, h.url, 'Hira');
  await sleep(1500);
  expect(!(await page.$('#wq-bind-slot .wqb-card')), 'the card is back on the next view after "Not now"');
  // the switch off: no wq-bind script or style on the hub page, no bind key in the hub's answer
  try {
    await L.setFlag(ctx, page, 'web_quiz_phone_bind', null, null);
    const tok = (h.url.match(/\/h\/([^?#]+)/) || [])[1];
    const html = await (await page.request.get(h.url)).text();
    expect(!/wq-bind\.(js|css)/.test(html), 'the hub page still links wq-bind with the switch off');
    const hub = await L.bot(ctx, 'GET', '/api/internal/wq/hub/' + encodeURIComponent(tok));
    expect(hub.status === 200 && hub.json && !('bind' in hub.json), 'the hub JSON carries a bind key with the switch off: ' + hub.status);
  } finally { await L.setFlag(ctx, page, 'web_quiz_phone_bind', 'true', null); }
  return { card: 'shown on the first, locked open', navigations: reloaded, offered: offered.length, notNow: '7 days', off: 'no wq-bind, no bind key' };
});

on('WQ221', 'roster', async (page, ctx) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await botWithNumber(ctx, true);
  try {
    const h = await hubFor(page, ctx, 'Zara', 62, 'ur');
    await h.open();
    await card(page);
    await page.click('#wq-bind-slot [data-b="keep"]');
    await page.waitForSelector('#wq-bind-slot [data-b="yes"]', { state: 'visible', timeout: WAIT });
    const s = await page.evaluate(() => {
      const root = document.querySelector('#wq-bind-slot .wqb-card');
      const box = (el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; };
      const inView = (el) => { const r = box(el); return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth; };
      const notice = [...root.querySelectorAll('.wqb-notice p')];
      const stop = notice.find((p) => /STOP/.test(p.textContent));
      const btns = ['yes', 'no'].map((b) => root.querySelector('[data-b="' + b + '"]'));
      return {
        title: root.querySelector('.wqb-title').textContent, notice: notice.map((p) => p.textContent),
        px: notice.map((p) => parseFloat(getComputedStyle(p).fontSize)),
        stopInView: Boolean(stop && inView(stop)), btnsInView: btns.every((b) => b && inView(b)),
        pressed: btns.map((b) => [b.getAttribute('aria-pressed'), b.getAttribute('aria-checked'), document.activeElement === b, /selected|active/.test(b.className)]),
      };
    });
    const name = 'Zara';
    expect(s.title.includes('⁨' + name + '⁩') && /کیا یہ آپ ہیں؟/.test(s.title), 'the sheet does not ask "<name>, is this you?" with the name isolated: ' + s.title);
    const all = s.notice.join(' ');
    expect(all.includes(name) && /۳۱ مارچ|31 مارچ|31 March/.test(all), 'the notice does not say the number is kept with ' + name + '\'s name until 31 March: ' + all);
    expect(/STOP/.test(all), 'the notice does not say a grown-up can remove it by sending STOP: ' + all);
    expect(s.px.every((x) => x >= 20), 'notice text under 20 px: ' + s.px.join(', '));
    expect(s.stopInView && s.btnsInView, 'the STOP sentence or a button is not fully visible at 360x740 (stop ' + s.stopInView + ', buttons ' + s.btnsInView + ')');
    expect(s.pressed.every((p) => !p[0] && !p[1] && !p[2] && !p[3]), 'an answer is preselected: ' + JSON.stringify(s.pressed));
    const readings = s.notice.find((p) => /پڑھائی|ریکارڈنگ|Reading/i.test(p));   // asserted last, so the rest is still proved
    // "Yes, it's me": a JUGNU- code for this child, kept for this session only, and wa.me with the code last
    const before = await codesOf(ctx, h.kid);
    await page.click('#wq-bind-slot [data-b="yes"]');
    await page.waitForSelector('#wq-bind-slot [data-b="send"]', { state: 'visible', timeout: WAIT });
    const kept = await page.evaluate(() => ({ s: sessionStorage.getItem('wq_bind'), l: Object.keys(localStorage).filter((k) => /JUGNU/.test(localStorage.getItem(k) || '')) }));
    const code = (JSON.parse(kept.s || '{}') || {}).code || '';
    expect(/^JUGNU-/.test(code), 'no JUGNU- code kept for the session: ' + kept.s);
    expect(!kept.l.length, 'the code is kept beyond the session (localStorage ' + kept.l.join(',') + ')');
    expect(await codesOf(ctx, h.kid) === before + 1, 'no code row was minted for the child');
    const href = await page.$eval('#wq-bind-slot [data-b="send"]', (a) => a.getAttribute('href'));
    const msg = decodeURIComponent((href.match(/[?&]text=([^&]*)/) || [])[1] || '');
    expect(/^https:\/\/wa\.me\/\d+\?text=/.test(href) && msg.trim().endsWith(code), '"Send on WhatsApp" is not wa.me with the code last: ' + href.replace(code, '<code>'));
    // a child already on 3 phones: the page's message, no code minted
    const kid = h.kid;
    const others = H.phonesFor('WQ921');   // three other family phones, made the way hub.cjs makes each scenario's
    for (const ph of others) await ctx.sql("insert into child_phone_bindings (canonical_id, phone_norm, phone_tomb, via, confirmed_at, expires_at) values (" + q(kid) + ', ' + q(ph) + ', ' + q('t' + ph) + ", 'teacher', now(), now() + interval '300 days')");
    try {
      await page.evaluate(() => sessionStorage.removeItem('wq_bind'));
      await openHub(page, h.url, 'Zara'); await card(page);
      await page.click('#wq-bind-slot [data-b="keep"]'); await page.click('#wq-bind-slot [data-b="yes"]');
      await page.waitForSelector('#wq-bind-slot .wqb-msg', { state: 'visible', timeout: WAIT });
      const said = await page.$eval('#wq-bind-slot .wqb-msg', (e) => e.textContent);
      expect(/تین فونوں/.test(said), 'a child on three phones is not told so: ' + said);
      expect(await codesOf(ctx, h.kid) === before + 1, 'a code was minted for a child on three phones');
    } finally { await ctx.sql('delete from child_phone_bindings where phone_norm in (' + others.map(q).join(', ') + ')'); }
    expect(!readings, 'the notice makes a claim about readings: "' + readings + '" (wq-bind.js noticeReadings; everything else in the scenario held)');
    return { title: s.title, notice: s.notice.length, code: 'JUGNU-…', refused: 'three phones', teacherDevice: 'the hub token never carries a teacher claim today (web-quiz-bind-page mint: refused only if tok.t / practice appears); not reachable from a family hub link' };
  } finally { await botWithNumber(ctx, false); }
});

on('WQ222', 'roster', async (page, ctx) => {
  await botWithNumber(ctx, true);
  try {
    const h = await hubFor(page, ctx, 'Sana', 63);
    await h.open(); await card(page);
    // a pending code: back in view, nothing changes
    await page.click('#wq-bind-slot [data-b="keep"]'); await page.click('#wq-bind-slot [data-b="yes"]');
    await page.waitForSelector('#wq-bind-slot [data-b="send"]', { state: 'visible', timeout: WAIT });
    await backInView(page); await sleep(2000);
    expect(!(await page.$('#wq-bind-slot .wqb-saved')) && await page.$('#wq-bind-slot [data-b="send"]'), 'a pending code changed the card');
    // the family's phone sends the prefilled line
    const code = JSON.parse(await page.evaluate(() => sessionStorage.getItem('wq_bind'))).code;
    const href = await page.$eval('#wq-bind-slot [data-b="send"]', (a) => a.getAttribute('href'));
    const line = decodeURIComponent((href.match(/[?&]text=([^&]*)/) || [])[1] || '');
    await H.whatsapp(ctx, PHONE, line);
    let st = null;
    for (let i = 0; i < 20 && st !== 'bound'; i++) { await sleep(700); st = (await L.bot(ctx, 'GET', '/api/internal/wq/bind/status?code=' + encodeURIComponent(code))).json; st = st && st.state; }
    expect(st === 'bound', 'the code sent from the family\'s phone is ' + st + ', not bound');
    await backInView(page);
    await page.waitForSelector('#wq-bind-slot .wqb-saved', { state: 'visible', timeout: WAIT });
    const banner = await page.$eval('#wq-bind-slot .wqb-card', (e) => e.innerText);
    expect(/Saved ✓/.test(banner) && /Not your family's phone\?/.test(banner) && /Undo/.test(banner), 'the banner reads: ' + banner);
    // Undo: that one binding erased, bind_undo via page n 1, no WhatsApp message, card hidden 7 days
    const kid = h.kid;
    const activeBefore = Number(await L.one(ctx, 'select count(*) from child_phone_bindings where canonical_id = ' + q(kid) + ' and revoked_at is null'));
    const { last } = await L.base.mock(ctx, 'GET', '/outbox?to=' + PHONE);
    const logAt = L.botLog(ctx).length;
    await page.click('#wq-bind-slot [data-b="undo"]');
    await page.waitForSelector('#wq-bind-slot .wqb-msg', { state: 'visible', timeout: WAIT });
    await sleep(1500);
    const activeAfter = Number(await L.one(ctx, 'select count(*) from child_phone_bindings where canonical_id = ' + q(kid) + ' and revoked_at is null'));
    expect(activeAfter === activeBefore - 1, 'Undo erased ' + (activeBefore - activeAfter) + ' bindings, not one');
    const undoLines = L.botLog(ctx).slice(logAt).split('\n').filter((l) => /web_quiz\.bind_undo/.test(l));
    expect(undoLines.length === 1 && /"via":"page"/.test(undoLines[0]) && /"n":1\b/.test(undoLines[0]), 'bind_undo: ' + undoLines.map((l) => l.slice(0, 200)).join(' | '));
    const { items } = await L.base.mock(ctx, 'GET', '/outbox?to=' + PHONE + '&after=' + last);
    expect(!(items || []).length, 'Undo sent ' + (items || []).length + ' WhatsApp message(s)');
    const until = await later(page);
    expect(Math.abs(until - (Date.now() + WEEK)) < 120000, 'after Undo the card is hidden until ' + new Date(until).toISOString());
    // an expired code: "Tap Keep my place again"
    await page.evaluate(() => localStorage.removeItem('wq_bind_later'));
    await openHub(page, h.url, 'Sana'); await card(page);
    await page.click('#wq-bind-slot [data-b="keep"]'); await page.click('#wq-bind-slot [data-b="yes"]');
    await page.waitForSelector('#wq-bind-slot [data-b="send"]', { state: 'visible', timeout: WAIT });
    const code2 = JSON.parse(await page.evaluate(() => sessionStorage.getItem('wq_bind'))).code;
    await ctx.sql("update child_bind_codes set expires_at = now() - interval '1 minute' where code = " + q(code2));
    await backInView(page);
    await page.waitForSelector('#wq-bind-slot .wqb-msg', { state: 'visible', timeout: WAIT });
    const exp = await page.$eval('#wq-bind-slot .wqb-msg', (e) => e.textContent);
    expect(/Tap Keep my place again/.test(exp), 'an expired code says: ' + exp);
    return { pending: 'nothing shown', saved: 'Saved ✓ · Undo', undo: { erased: 1, log: 'via page n 1', whatsapp: 0, hidden: '7 days' }, expired: exp };
  } finally { await botWithNumber(ctx, false); }
});

module.exports = { runs, modes };
