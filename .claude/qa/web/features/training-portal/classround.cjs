// training-portal/classround — the teacher's class round on her phone (moved from training.feature @T839 @T856 @T870 @T962):
// the class tab's card while paused, the Urdu round list, a child's round games and their end card. The class, its draw and
// the long-press are web-quiz-child-page/trailv2.cjs's own (WQ253-WQ255), so a round here is set up exactly as there.
'use strict';
const { L, expect } = require('./lib.cjs');
const F = require('../teacher-report/fixture.cjs');
const TV = require('../web-quiz-child-page/trailv2.cjs');
const CD = require('../web-quiz-child-page/challengedraw.cjs');
const runs = {};
const WAIT = 30000;
const ROUND = { ...TV.V2, web_quiz_class_round: true, web_quiz_identity_canon: true };
const off = (ctx) => F.switches(ctx, { web_quiz_class_round: null, web_quiz_challenge_v2: null, web_quiz_challenge: null, web_quiz_challenge_period: null, web_quiz_identity_canon: null });
// a run's stored record fields: mode, meta.counted, status
const lastRun = async (ctx, studentId) => { const [r] = await L.rows(ctx, "select coalesce(mode,''), coalesce(meta->>'counted',''), status from web_quiz_challenge_runs where student_id = " + L.q(studentId) + " and exercise = 'bigger' order by created_at desc limit 1"); return r ? { mode: r[0], counted: r[1], status: r[2] } : null; };
const biggerTaps = (sj) => ({ ct: sj.ct, taps: sj.items.map((it, i) => ({ i, pick: Math.max(it.a, it.b), ms: 900 })), ms: 900 * sj.items.length });
const text = async (page) => (await L.text(page)).replace(/\s+/g, ' ').trim();
const stateOf = async (ctx, classId) => { const s = await L.one(ctx, 'select state::text from class_round_draws where class_id = ' + L.q(classId)); return s ? JSON.parse(s) : null; };
const setState = (ctx, classId, st) => ctx.sql('update class_round_draws set state = ' + L.q(JSON.stringify(st)) + '::jsonb where class_id = ' + L.q(classId));
// The long-press: pointer down for `ms`, then up (the page's script submits after 650 ms held).
async function press(page, label, ms = 900) {
  const b = await page.$('button:has-text("' + label + '")');
  expect(b, 'no "' + label + '" on the round page: ' + (await text(page)).slice(0, 160));
  await b.scrollIntoViewIfNeeded();
  const box = await b.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down(); await L.sleep(ms); await page.mouse.up();
  await L.sleep(1500);
  await page.waitForLoadState('domcontentloaded');
}
async function started(page, ctx, kids) {
  const { T, rep } = await TV.roundTeacher(ctx, kids);
  await page.goto(rep.url + '/round', { waitUntil: 'domcontentloaded' });
  await Promise.all([page.waitForLoadState('domcontentloaded'), page.click('button:has-text("Start the round")')]);
  await page.waitForSelector('ol.kids li', { timeout: WAIT });
  return { T, rep, classId: T.lists[0].classId };
}
const turnLink = async (page) => decodeURIComponent(((await page.$eval('.turn', (e) => e.getAttribute('href'))).match(/\/c\/([^?#]+)/) || [])[1] || '');
const card = (page) => page.$$eval('section.card', (els) => {
  const c = els.find((e) => /class round/i.test(e.innerText) || e.classList.contains('cr-card'));
  return c ? { text: c.innerText.replace(/\s+/g, ' ').trim(), buttons: [...c.querySelectorAll('button')].map((b) => b.innerText.trim()) } : null;
});
const S = (n) => '.wqc[data-screen="' + n + '"]';
const screen = (page) => page.$eval('.wqc[data-screen]', (e) => e.getAttribute('data-screen')).catch(() => null);
// "Which is bigger?" in the browser from its tile, every answer right, to its result screen; the texts seen under each item
async function playBiggerUi(page, { stopAfter = null } = {}) {
  await page.waitForSelector('#wqc-ex-bigger', { state: 'visible', timeout: WAIT });
  await page.click('#wqc-ex-bigger');
  await page.waitForSelector(S('help-ask') + ', ' + S('intro'), { state: 'attached', timeout: WAIT });
  if (await page.$(S('help-ask'))) { await page.click('#wqc-help-no'); await page.waitForSelector(S('intro'), { state: 'attached', timeout: WAIT }); }
  const seen = { practiceBanner: !!(await page.$('#wqc-practice')), items: [] };
  await page.click('#wqc-go');
  for (let i = 0; i < 40; i++) {
    const el = await page.waitForSelector(S('bigger-practice') + ', ' + S('bigger-go') + ', ' + S('bigger-play') + ', ' + S('bigger-wait') + ', ' + S('bigger-result'), { state: 'attached', timeout: 20000 });
    const name = await el.getAttribute('data-screen');
    if (name === 'bigger-result') break;
    if (name === 'bigger-wait') { await page.waitForSelector(S('bigger-result'), { state: 'attached', timeout: 20000 }); break; }
    if (name === 'bigger-go') { await L.sleep(1200); continue; }
    if (name === 'bigger-play') {
      seen.items.push(await page.$eval('.wqc[data-screen]', (e) => e.innerText.replace(/\s+/g, ' ').trim()).catch(() => ''));
      seen.practiceBanner = seen.practiceBanner || !!(await page.$('#wqc-practice'));
      if (stopAfter && seen.items.length >= stopAfter && (await page.$('#wqc-stop'))) { await page.click('#wqc-stop', { force: true }).catch(() => {}); await L.sleep(1500); break; }
    }
    const a = Number(await page.$eval('#wqc-a', (e) => e.innerText).catch(() => NaN)), b = Number(await page.$eval('#wqc-b', (e) => e.innerText).catch(() => NaN));
    if (Number.isFinite(a) && Number.isFinite(b)) await page.click(a > b ? '#wqc-a' : '#wqc-b', { force: true, timeout: 3000 }).catch(() => {});
    await L.sleep(name === 'bigger-practice' ? 1900 : 300);
  }
  await L.sleep(1500);
  seen.end = await page.$eval('.wqc[data-screen]', (e) => ({ screen: e.getAttribute('data-screen'), text: e.innerText.replace(/\s+/g, ' ').trim(),
    buttons: [...e.querySelectorAll('button, a.wq-btn, a[role=button]')].map((b) => b.innerText.trim()).filter(Boolean),
    sticker: !!document.getElementById('wqc-sticker'), home: !!document.getElementById('wqc-home') || [...e.querySelectorAll('button, a')].some((b) => b.innerText.trim() === 'Home') }));
  return seen;
}

// @T856 — a paused round's card on the class tab: "3 of 9 played. Continue another day.", how to carry on and what the
// children see, no child's name, one button "Continue" that carries the round on in one tap; other states as before.
const NINE = ['Ayesha Noor', 'Bilal Ahmed', 'Sana Mir', 'Hamza Riaz', 'Omar Butt', 'Zara Khan', 'Usman Ali', 'Hina Shah', 'Fahad Iqbal'];
runs.T856 = async (page, ctx) => {
  await TV.schema(ctx);
  await F.switches(ctx, ROUND);
  try {
    const { rep, classId } = await started(page, ctx, NINE);
    const st = await stateOf(ctx, classId);
    expect(st && st.order && st.order.length === 9, 'the round did not fix an order of 9: ' + JSON.stringify(st).slice(0, 120));
    const running = (await (async () => { await page.goto(rep.url + '?tab=class', { waitUntil: 'domcontentloaded' }); return card(page); })());
    st.order.forEach((p, i) => { if (i < 3) p.s = 'done'; });
    st.paused = true; st.cur = 2; st.turn = null;
    await setState(ctx, classId, st);
    await page.goto(rep.url + '?tab=class', { waitUntil: 'domcontentloaded' });
    const c = await card(page);
    expect(c, 'no class round card on the class tab');
    expect(c.text.includes('3 of 9 played. Continue another day.'), 'the card does not say where it stopped: ' + c.text);
    expect(c.text.includes('To carry on, tap "Continue". The list stays as it is.') && c.text.includes('Until then, the children see nothing about the round.'), 'the card lacks how to carry on / what the children see: ' + c.text);
    const named = NINE.map((n) => n.split(' ')[0]).filter((n) => c.text.includes(n));
    expect(!named.length, 'the paused card names a child: ' + named.join(', '));
    expect(c.buttons.length && c.buttons[0] === 'Continue' && !c.buttons.includes('Start the round'), 'the card\'s button is not "Continue": ' + JSON.stringify(c.buttons));
    const pausedLine = c.text.indexOf('3 of 9 played'), buttonAt = c.text.lastIndexOf('Continue');
    expect(pausedLine >= 0 && pausedLine < buttonAt, 'the paused line is not above the button');
    await Promise.all([page.waitForLoadState('domcontentloaded'), page.click('section.card button:has-text("Continue")')]);
    await L.sleep(1500);
    const after = await stateOf(ctx, classId);
    expect(after.paused === false && after.order.filter((p) => p.s === 'done').length === 3, 'one tap on "Continue" did not carry the round on: ' + JSON.stringify({ paused: after.paused }));
    const onRound = !!(await page.$('ol.kids li'));
    // resumed, and closed: no paused line, no "Continue"
    await page.goto(rep.url + '?tab=class', { waitUntil: 'domcontentloaded' });
    const resumed = await card(page);
    await ctx.sql('update class_round_draws set finished_at = now() where class_id = ' + L.q(classId));
    await page.goto(rep.url + '?tab=class', { waitUntil: 'domcontentloaded' });
    const closed = await card(page);
    for (const [label, k] of [['running', running], ['resumed', resumed], ['closed', closed]]) {
      expect(!k || (!/played\. Continue another day\./.test(k.text) && !/To carry on, tap/.test(k.text) && !k.buttons.includes('Continue')), 'the ' + label + ' round\'s card shows the paused lines: ' + JSON.stringify(k));
    }
    return { paused: c.text.slice(0, 200), button: c.buttons, oneTap: { paused: after.paused, roundPage: onRound }, running: running && running.buttons, resumed: resumed && resumed.buttons, closed: closed ? closed.buttons : 'no card' };
  } finally { await off(ctx); }
};

// @T962 — the Urdu round list keeps "Bilal T." and "Bilal A." whole (each name a first-strong isolate, its initial's full
// stop on its own side), the count in Urdu digits; a round turn served before the bot restarted and finished after it is
// stored as not counted, and a child's own check that straddled the same restart is still its record.
runs.T962 = async (page, ctx) => {
  await TV.schema(ctx);
  await F.switches(ctx, ROUND);
  try {
    const { T, rep, classId } = await started(page, ctx, ['Bilal Tariq', 'Bilal Ahmed', 'Sana Mir']);
    await page.goto(rep.url + '/round?lang=ur', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('ol.kids li', { timeout: WAIT });
    // each name a first-strong isolate: FSI (U+2068) … PDI (U+2069) around the whole name, its initial's full stop inside
    const names = await page.$$eval('ol.kids li .nm', (els) => els.map((e) => e.textContent.trim()));
    const whole = (n) => n.startsWith('\u2068') && n.endsWith('\u2069');
    const bare = (n) => n.replace(/[\u2066-\u2069]/g, '');
    const bilals = names.filter((n) => /^Bilal [TA]\.$/.test(bare(n)));
    expect(bilals.length === 2, 'the two Bilals are not "Bilal T." and "Bilal A.": ' + JSON.stringify(names.map(bare)));
    expect(bilals.every((n) => whole(n) && /\.\u2069$/.test(n)), 'a name on the Urdu list is not one isolate with its full stop inside: ' + JSON.stringify(bilals.map((n) => [...n].map((c) => c.charCodeAt(0).toString(16)).join(' '))));
    const count = await page.$eval('.count', (e) => e.innerText.trim()).catch(() => '');
    expect(/[۰-۹]/.test(count) && !/[0-9]/.test(count), 'the Urdu count is not in Urdu digits: ' + count);
    // a round turn served, the bot restarted, then finished: not counted
    await page.goto(rep.url + '/round', { waitUntil: 'domcontentloaded' });
    await press(page, 'Hold to call the next child');
    const tt = await turnLink(page);
    expect(tt, 'the hold called no child');
    const sid = JSON.parse(Buffer.from(String(tt).split('.')[0], 'base64url').toString()).sid;
    // and a child's own check (their first play this month, the record), served before the same restart
    await CD.periodsSeeded(ctx);
    await F.switches(ctx, CD.RECORD);
    const Ph = await L.newPhone(page);
    const own = await CD.challengePage(Ph.page, ctx, 'Own' + Math.floor(Math.random() * 1e5)).finally(() => Ph.close());
    const serve = async (token) => { const r = await page.request.get(ctx.baseUrl + '/api/wq/ch/' + encodeURIComponent(token) + '/bigger?lang=en'); const j = await r.json().catch(() => ({})); expect(r.status() === 200 && j.ct, 'the bigger game was not served: ' + r.status()); return j; };
    const sj = await serve(tt);
    const oj = await serve(own.st);
    await restartBot(ctx);
    for (const [label, j] of [['the round game', sj], ['the own check', oj]]) {
      const done = await page.request.post(ctx.baseUrl + '/api/wq/ch/result', { data: biggerTaps(j) });
      expect(done.status() === 200, label + '\'s result after the restart answered ' + done.status());
    }
    const round = await lastRun(ctx, sid), mine = await lastRun(ctx, own.kid);
    expect(round && round.status === 'scored' && round.counted === 'false', 'the round turn across the restart was stored ' + JSON.stringify(round));
    expect(mine && mine.status === 'scored' && mine.counted === 'true' && mine.mode === 'check', 'the child\'s own check across the restart is not its record: ' + JSON.stringify(mine));
    return { list: names.map(bare), isolates: 'FSI…PDI', count, roundTurnAcrossRestart: round, ownCheckAcrossRestart: mine };
  } finally { await off(ctx); }
};

// @T870 — the child's first round game ends with no sticker line and one button, "Thanks for playing! Hand the phone to your
// teacher.", which opens the round page again (never the report link), no Home; the same child again: the first game shown
// done and the second next; a child's own check outside the round still ends with the sticker and Home.
runs.T870 = async (page, ctx) => {
  await TV.schema(ctx);
  await F.switches(ctx, ROUND);
  try {
    const { rep } = await started(page, ctx);
    await press(page, 'Hold to call the next child');
    const turnHref = await page.$eval('.turn', (e) => e.getAttribute('href'));
    const tt = await turnLink(page);
    await page.goto(new URL(turnHref, ctx.baseUrl).toString(), { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.wqc[data-screen]', { state: 'attached', timeout: WAIT });
    if (await page.$(S('help-ask'))) await page.click('#wqc-help-no');
    const g = await playBiggerUi(page);
    expect(!g.end.sticker, 'the round game\'s end card has a sticker line: ' + g.end.text.slice(0, 160));
    expect(g.end.buttons.length === 1 && g.end.buttons[0] === 'Thanks for playing! Hand the phone to your teacher.', 'the end card\'s buttons: ' + JSON.stringify(g.end.buttons));
    expect(!g.end.home, 'the round game\'s end card has a Home button');
    await Promise.all([page.waitForLoadState('domcontentloaded'), page.click('#wqc-handback')]);
    await L.sleep(1500);
    const at = page.url();
    expect(/\/round(\?|$|#)/.test(new URL(at).pathname + new URL(at).search) || /\/round/.test(new URL(at).pathname), 'the hand-back button opened ' + at.replace(/\/r\/[^/]+/, '/r/<token>'));
    expect(!/tab=|\/report/.test(at), 'the hand-back opened the report link: ' + at.replace(/\/r\/[^/]+/, '/r/<token>'));
    // the same child, before their second game: the first shown done, a tap on it starts nothing, the second next
    await page.goto(new URL(turnHref, ctx.baseUrl).toString(), { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#wqc-ex-bigger, .wqc[data-screen]', { state: 'attached', timeout: WAIT });
    if (await page.$(S('help-ask'))) await page.click('#wqc-help-no');
    await L.sleep(1500);
    const trail = await page.$$eval('.wqc-stop, .wqc-tile', (els) => els.map((e) => ({ id: e.id.replace('wqc-ex-', ''), badge: e.getAttribute('data-badge'), cls: e.className, text: e.innerText.replace(/\s+/g, ' ').trim() })));
    const big = trail.find((s) => s.id === 'bigger');
    expect(big && /done|played|✓/i.test([big.badge, big.cls, big.text].join(' ')), 'the first game is not shown done: ' + JSON.stringify(trail));
    const before = await screen(page);
    await page.click('#wqc-ex-bigger', { force: true }).catch(() => {}); await L.sleep(1500);
    expect(await screen(page) === before, 'a tap on the done game started it again (' + before + ' -> ' + (await screen(page)) + ')');
    const next = trail.find((s) => s.id !== 'bigger');
    expect(next, 'no second game is next on the trail: ' + JSON.stringify(trail));
    // a child's own check outside the round: the sticker line and Home, as before
    await CD.periodsSeeded(ctx);
    await F.switches(ctx, CD.RECORD);
    const Ph = await L.newPhone(page);
    let o;
    try {
      const own = await CD.challengePage(Ph.page, ctx, 'Own' + Math.floor(Math.random() * 1e5));
      await Ph.page.goto(ctx.baseUrl + '/c/' + encodeURIComponent(own.st), { waitUntil: 'domcontentloaded' });
      await Ph.page.waitForSelector('.wqc[data-screen]', { state: 'attached', timeout: WAIT });
      if (await Ph.page.$(S('help-ask'))) await Ph.page.click('#wqc-help-no');
      o = await playBiggerUi(Ph.page);
    } finally { await Ph.close(); }
    expect(o.end.sticker && /A sticker went into your Book\./.test(o.end.text), 'the own check\'s end card has no sticker line: ' + o.end.text.slice(0, 160));
    expect(o.end.home, 'the own check\'s end card has no Home: ' + JSON.stringify(o.end.buttons));
    return { end: g.end.buttons, sticker: g.end.sticker, home: g.end.home, handbackOpens: new URL(at).pathname.replace(/\/r\/[^/]+/, '/r/<token>'), trail: trail.map((s) => s.id + ':' + (s.badge || '')), tt: !!tt,
      ownCheck: { sticker: o.end.sticker, home: o.end.home, buttons: o.end.buttons } };
  } finally { await off(ctx); }
};

// @T839 — the child called plays the tap games as themself: "Which is bigger?" (and "Missing number" when on), never the
// read-aloud; each run stored as theirs, via class_round, the class, mode class_round in the first ten positions; no practice
// banner and "Not sure? That's fine. Tap the arrow." under every item; once stored, ticked "Done ✓".
runs.T839 = async (page, ctx) => {
  await TV.schema(ctx);
  await F.switches(ctx, ROUND);
  try {
    const { rep, classId } = await started(page, ctx);
    await press(page, 'Hold to call the next child');
    const turnHref = await page.$eval('.turn', (e) => e.getAttribute('href'));
    const tt = await turnLink(page);
    const sid = JSON.parse(Buffer.from(String(tt).split('.')[0], 'base64url').toString()).sid;
    await page.goto(new URL(turnHref, ctx.baseUrl).toString(), { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.wqc[data-screen]', { state: 'attached', timeout: WAIT });
    if (await page.$(S('help-ask'))) await page.click('#wqc-help-no');
    await page.waitForSelector('#wqc-ex-bigger', { state: 'visible', timeout: WAIT });
    const offered = await page.$$eval('.wqc-stop, .wqc-tile', (els) => els.map((e) => e.id.replace('wqc-ex-', '')));
    expect(offered.includes('bigger') && !offered.includes('read') && !offered.includes('listen'), 'the round offers ' + JSON.stringify(offered));
    const g = await playBiggerUi(page);
    expect(!g.practiceBanner, 'a round game screen carries the practice banner');
    expect(g.items.length && g.items.every((t) => t.includes('Not sure? That\'s fine. Tap the arrow.')), 'an item lacks "Not sure? That\'s fine. Tap the arrow.": ' + JSON.stringify(g.items.slice(0, 2)));
    const rows = await L.rows(ctx, "select exercise, coalesce(via,''), coalesce(class_id::text,''), coalesce(mode,'') from web_quiz_challenge_runs where student_id = " + L.q(sid) + ' order by created_at');
    expect(rows.length && rows.every((r) => r[1] === 'class_round' && r[2] === classId && r[3] === 'class_round'), 'the runs stored for the child: ' + JSON.stringify(rows));
    // the round's other game ("Missing number", when it is on) through the Challenge's API, every answer right
    const m = await page.request.get(ctx.baseUrl + '/api/wq/ch/' + encodeURIComponent(tt) + '/missing?lang=en');
    const mj = await m.json().catch(() => ({}));
    let missing = 'not served (' + m.status() + ')';
    if (m.status() === 200 && mj.ct) {
      missing = (await page.request.post(ctx.baseUrl + '/api/wq/ch/result', { data: { ct: mj.ct, answers: mj.items.map((x, i) => ({ i, value: x.answer, ms: 2000, first_key_ms: 800, keys: String(x.answer).length })), ms: 2000 * mj.items.length } })).status();
    }
    await L.sleep(1500);
    const st = await stateOf(ctx, classId);
    const pos = st.order.find((p) => p.id === sid);
    expect(pos && pos.s === 'done', 'the child is not done once their round games are stored: ' + JSON.stringify(pos));
    // the teacher's list, once the phone is handed back: the child ticked "Done ✓"
    await page.goto(rep.url + '/round', { waitUntil: 'domcontentloaded' });
    await press(page, 'Give the phone back');
    const ticks = await page.$$eval('ol.kids li.done', (els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()));
    expect(ticks.length === 1 && /Done ✓/.test(ticks[0]), 'the teacher\'s list does not tick the child "Done ✓": ' + JSON.stringify(ticks));
    const [ident] = await L.rows(ctx, "select coalesce(confirmed_by,''), (confirmed_at is not null)::text from child_identity where canonical_id::text in (" + L.q(sid) + ", (select canonical_id::text from web_quiz_challenge_runs where student_id = " + L.q(sid) + " and canonical_id is not null limit 1))");
    expect(ident && ident[0] === 'class_round' && ident[1] === 'true', 'the child\'s identity is not confirmed by the class round: ' + JSON.stringify(ident || 'no child_identity row'));
    return { offered, practiceBanner: g.practiceBanner, itemsSeen: g.items.length, runs: rows, position: pos.s, missing, tick: ticks[0], identity: ident };
  } finally { await off(ctx); }
};

// Restart the run's bot (local-stack.sh restart): what a redeploy does to the served runs it held in memory.
async function restartBot(ctx) {
  const path = require('path'); const { execFile } = require('child_process');
  const port = new URL(ctx.baseUrl).port;
  const env = ['INTERNAL_API_KEY=' + ctx.internalKey, 'PORTAL_URL=http://localhost:' + port, 'WEB_QUIZ_BASE_URL=https://localhost:' + port];
  const r = await new Promise((res) => execFile('bash', [path.join(ctx.runDir, 'src', 'bot/scripts/e2e/local-stack.sh'), 'restart', 'bot', ctx.runDir, ...env],
    { timeout: 180000 }, (err, so, se) => res({ ok: !err, out: String(so || '') + String(se || '') })));
  if (!r.ok) throw new Error('could not restart the run\'s bot: ' + r.out.split(ctx.internalKey).join('<key>').slice(-200));
  await L.sleep(1500);
}

module.exports = { runs };
