// training-portal/training-link — Training on the web, opened from WhatsApp (moved from training.feature @T248 @T250).
// The WhatsApp half goes through this run's mock WhatsApp (POST /inject "/training" from the demo teacher, GET /outbox
// for the training_open_v1 template); the portal half opens <portal>/t/<token> in the browser. Tokens for the negative
// cases are signed by the run's own bot module (portal-link-token.js), whose key the portal shares (INTERNAL_API_KEY).
'use strict';
const base = require('../../lib.cjs');
const { L, expect, botModule } = require('./lib.cjs');
const runs = {};
const e164 = (p) => '92' + p.slice(1);
const KEYS = ['web_training_enabled', 'web_training_teachers'];

async function withKeys(ctx, set, body) {
  const prev = {};
  for (const k of KEYS) prev[k] = await L.one(ctx, 'select value::text from app_settings where key = ' + L.q(k));
  try {
    for (const [k, v] of Object.entries(set)) await base.setSetting(ctx, k, JSON.stringify(v));
    return await body();
  } finally {
    for (const k of KEYS) { if (prev[k]) await base.setSetting(ctx, k, prev[k]); else await ctx.sql('delete from app_settings where key = ' + L.q(k)); }
  }
}
function tokens(ctx) {
  delete process.env.WEB_TRAINING_TOKEN_SECRET;
  process.env.INTERNAL_API_KEY = ctx.internalKey;
  return botModule(ctx, 'shared/services/portal-link-token.js');
}
const payloadOf = (tok) => { try { return JSON.parse(Buffer.from(String(tok).split('.')[0], 'base64url').toString()); } catch (_) { return null; } };
async function me(page, ctx) { const r = await page.request.get(ctx.baseUrl + '/api/portal/me'); return r.status(); }
const expiredPage = (page) => page.evaluate(() => ({ path: location.pathname, en: (document.querySelector('section[lang="en"]') || {}).innerText || '', ur: (document.querySelector('section[lang="ur"]') || {}).innerText || '' }));

// @T248 — with web training on for me: the training_open_v1 template in my language with its link (no Flow); the link opens
// the portal's training page signed in as me, link-only; any other page sends me back; 24 h, training-only.
runs.T248 = async (page, ctx) => withKeys(ctx, { web_training_enabled: true, web_training_teachers: 'all' }, async () => {
  const phone = e164(base.DEMO.teacher);
  const uid = await L.one(ctx, 'select id from users where phone_number = ' + L.q(phone));
  const lang = (await L.one(ctx, 'select coalesce(preferred_language, \'en\') from users where id = ' + L.q(uid)).catch(() => 'en')) || 'en';
  // the WhatsApp half: /training, until the bot's switch cache shows the template (30 s cache)
  const deadline = Date.now() + 75000;
  let tpl = null, seen = [], flow = false;
  while (Date.now() < deadline && !tpl) {
    const { last } = await base.mock(ctx, 'GET', '/outbox?to=' + phone);
    await base.mock(ctx, 'POST', '/inject', { kind: 'text', from: phone, text: '/training' });
    const until = Date.now() + 9000;
    while (Date.now() < until && !tpl) {
      const { items } = await base.mock(ctx, 'GET', '/outbox?to=' + phone + '&after=' + last);
      seen = items || [];
      tpl = seen.find((x) => x.type === 'template' && x.template && x.template.name === 'training_open_v1') || null;
      flow = seen.some((x) => /flow/i.test(String(x.type)) || (x.flow || x.flow_id));
      if (!tpl) await L.sleep(500);
    }
    if (!tpl) await L.sleep(4000);
  }
  expect(tpl, 'no training_open_v1 template after /training: ' + JSON.stringify(seen.map((x) => x.type + ':' + String(x.txt || '').slice(0, 40))));
  const tplCount = seen.filter((x) => x.type === 'template' && x.template && x.template.name === 'training_open_v1').length;
  expect(tplCount === 1 && !flow, 'the reply is not the one template without a Flow: ' + JSON.stringify(seen.map((x) => x.type)));
  expect(String(tpl.template.language || '').startsWith(lang === 'ur' ? 'ur' : 'en'), 'the template is in ' + tpl.template.language + ', not ' + lang);
  const tok = (tpl.template.params || []).find((p) => typeof p === 'string' && /^[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{10,}$/.test(p));
  expect(tok, 'the template\'s button carries no link token: ' + JSON.stringify(tpl.template.params));
  const pl = payloadOf(tok);
  expect(pl && pl.u === uid, 'the link is not for me');
  const hours = (pl.exp - Date.now() / 1000) / 3600;
  expect(hours > 23.5 && hours <= 24.01, 'the link lasts ' + hours.toFixed(2) + ' h, not 24');
  // the tap: a fresh phone (no portal session) opens the link
  await page.goto(ctx.baseUrl + '/t/' + tok, { waitUntil: 'domcontentloaded' });
  await base.bootIdle(page);
  const landed = new URL(page.url()).pathname;
  expect(landed === '/portal/training', 'the link landed on ' + landed + ', not the training page');
  const meR = await page.request.get(ctx.baseUrl + '/api/portal/me');
  const meJ = await meR.json().catch(() => ({}));
  const meName = await L.one(ctx, 'select name from users where id = ' + L.q(uid));
  expect(meR.status() === 200 && JSON.stringify(meJ).includes(meName) && (meJ.user || {}).sessionScope === 'training', 'the session is not me in training scope: ' + meR.status() + ' ' + JSON.stringify(meJ).slice(0, 160));
  // no way to any other part of the portal: no app navigation links outside training
  const links = await page.$$eval('a[href^="/portal"], nav a, [role="navigation"] a', (as) => [...new Set(as.map((a) => a.getAttribute('href')))]);
  const outside = links.filter((h) => h && h.startsWith('/portal') && !h.startsWith('/portal/training'));
  expect(!outside.length, 'the training page links to other parts of the portal: ' + outside.join(', '));
  // any other portal page sends me back to training
  for (const other of ['/portal/coaching', '/portal/classes', '/portal/teacher/lessons']) {
    await page.goto(ctx.baseUrl + other, { waitUntil: 'domcontentloaded' });
    await base.bootIdle(page);
    let at = '';
    for (const until = Date.now() + 15000; Date.now() < until; await L.sleep(400)) {
      at = await page.evaluate(() => location.pathname).catch(() => at);
      if (at.startsWith('/portal/training')) break;
    }
    expect(at.startsWith('/portal/training'), other + ' did not send me back to training (it settled on ' + at + ')');
  }
  // the session reaches training only: coaching, lesson plans, classes and school answer 403
  const api = {};
  for (const p of ['/api/portal/coaching-sessions', '/api/portal/lesson-plans', '/api/portal/classes', '/api/portal/attendance/school']) {
    api[p] = (await page.request.get(ctx.baseUrl + p)).status();
  }
  expect(Object.values(api).every((s) => s === 403), 'the link session reaches more than training: ' + JSON.stringify(api));
  const tr = (await page.request.get(ctx.baseUrl + '/api/portal/training/vendors')).status();
  expect(tr !== 403 && tr !== 401, 'the link session cannot read training: ' + tr);
  return { whatsapp: { template: tpl.template.name, language: tpl.template.language, flow: false, hours: +hours.toFixed(2) }, landed, nav: links.length + ' links, none outside training', backToTraining: true, api, training: tr };
});

// @T250 — an expired or altered link starts no session and says, in English and Urdu, that it has expired; a link session
// that runs out mid-way lands on the same page, never the password login.
runs.T250 = async (page, ctx) => {
  const T = tokens(ctx);
  const uid = await L.one(ctx, 'select id from users where phone_number = ' + L.q(e164(base.DEMO.teacher)));
  const real = Date.now;
  let old;
  try { Date.now = () => real() - 25 * 3600 * 1000; old = T.signPortalLink(uid, 'training'); } finally { Date.now = real; }
  const good = T.signPortalLink(uid, 'training');
  expect(old && good, 'could not sign links with the run\'s key');
  const altered = good.slice(0, -3) + (good.slice(-3) === 'AAA' ? 'BBB' : 'AAA');
  const out = {};
  for (const [label, tok] of [['expired (25 h)', old], ['altered', altered]]) {
    const c = await page.context().browser().newContext({ viewport: { width: 412, height: 915 } });
    try {
      const p = await c.newPage();
      await p.goto(ctx.baseUrl + '/t/' + tok, { waitUntil: 'domcontentloaded' });
      const seen = await expiredPage(p);
      const s = await me(p, ctx);
      expect(s === 401 || s === 403, label + ': a portal session was started (/api/portal/me -> ' + s + ')');
      expect(/This link has expired/.test(seen.en) && /open it again/i.test(seen.en), label + ': the English line is "' + seen.en + '"');
      expect(/یہ لنک ختم ہو چکا ہے/.test(seen.ur) && /واٹس ایپ/.test(seen.ur), label + ': the Urdu line is "' + seen.ur + '"');
      out[label] = { me: s, page: seen.path };
    } finally { await c.close(); }
  }
  // a link session that runs out mid-way: open a good link, the session ends (its cookie gone), the next page
  await page.goto(ctx.baseUrl + '/t/' + good, { waitUntil: 'domcontentloaded' });
  await base.bootIdle(page);
  expect(new URL(page.url()).pathname === '/portal/training', 'the good link did not open training');
  // the app remembers, for this tab, that its session came from a link (linkSession.ts) once it has read who she is
  await page.waitForFunction(() => sessionStorage.getItem('niete_training_link') === '1', null, { timeout: 20000 });
  await L.sleep(3000);   // the training page's own reads settle first
  await page.context().clearCookies();
  const afterClear = 'not asked';
  const cookiesLeft = (await page.context().cookies()).map((c) => c.name + '@' + c.domain);
  await page.goto(ctx.baseUrl + '/portal/training', { waitUntil: 'domcontentloaded' });
  // the app's next API read answers 401: a link session goes to /t, a password session to the login
  const until = Date.now() + 25000;
  while (Date.now() < until) {
    const at = await page.evaluate(() => location.pathname).catch(() => '');
    if (at === '/t' || at.startsWith('/portal/login')) break;
    await L.sleep(500);
  }
  await page.waitForLoadState('domcontentloaded').catch(() => {});
  const ran = await expiredPage(page);
  if (ran.path !== '/t') await page.screenshot({ path: require('path').join(process.env.WEB_EVIDENCE || '.', 'T250-ranout.png') }).catch(() => {});
  expect(ran.path === '/t' && /This link has expired/.test(ran.en), 'a link session that ran out landed on ' + ran.path + ', not the link page (me after clearing: ' + afterClear + ', cookies left: ' + cookiesLeft.join(',') + ')');
  out.ranOut = ran.path;
  return out;
};

module.exports = { runs };
