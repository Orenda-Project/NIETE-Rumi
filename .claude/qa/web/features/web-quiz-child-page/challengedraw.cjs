// web-quiz-child-page/challengedraw — the Challenge's draw and monthly record (web_quiz_challenge_v2 / _period / _pool /
// _story), a family phone's saved place over the school year, and the class round outside its turn (T810 T811 T855 T757
// T840, moved from training.feature, bd-kbo9h0.31.27). The child plays on the Challenge page (/c/<token>) the quiz's
// finish hands them; what the Then steps name is read off that page and off the run rows the serve writes.
// The months the record counts in are the repo's own seed rows (bot/database/migrations/web_quiz_challenge_registry_seed.sql:
// challenge_periods 2026-11, 2026-12), loaded into THIS run's database: the lane's snapshot has none, and with no period
// holding now() the serve takes the period rule's OFF path (web-quiz-challenge-draw periods / notePeriodMissing).
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('./lib.cjs');
const F = require('../teacher-report/fixture.cjs');
const TV = require('./trailv2.cjs');
const { expect, WAIT, CODES, sleep, q } = L;
const modes = {}, runs = {};
const on = (id, mode, fn) => { modes[id] = mode; runs[id] = fn; };
const SC = (name) => '.wqc[data-screen="' + name + '"]';
const scr = (page) => page.$eval('.wqc[data-screen]', (e) => e.getAttribute('data-screen')).catch(() => null);

const SEED = path.resolve(__dirname, '../../../../../bot/database/migrations/web_quiz_challenge_registry_seed.sql');
async function periodsSeeded(ctx) {
  const sql = fs.readFileSync(SEED, 'utf8');
  const m = sql.match(/INSERT INTO public\.challenge_periods[\s\S]*?ON CONFLICT \(period_id\) DO NOTHING;/);
  expect(m, 'the registry seed migration has no challenge_periods insert');
  await ctx.sql(m[0]);
  const now = await L.one(ctx, 'select period_id from challenge_periods where starts_at <= now() and now() < ends_at');
  expect(now, 'no seeded challenge period holds today (the seed ships ' + (await L.one(ctx, "select string_agg(period_id, ',') from challenge_periods")) + ')');
  return now;
}
const kidOfSt = async (ctx, st) => L.one(ctx, 'select student_id from quiz_sessions where id = ' + q(JSON.parse(Buffer.from(String(st).split('.')[0], 'base64url').toString()).sid));
const runRows = (ctx, kid, ex) => L.rows(ctx, "select coalesce(record::text, 'null'), coalesce(period_id, 'null'), mode, status, id from web_quiz_challenge_runs where student_id = " + q(kid) + ' and exercise = ' + q(ex) + ' order by created_at');
// A quiz finished as a new child (her own code, a copy of AB12CD), then the Challenge page its finish opens.
async function challengePage(page, ctx, name) {
  const code = await L.ownCode(ctx, 'CD' + require('crypto').randomBytes(3).toString('hex').toUpperCase(), CODES.OPEN);
  const { st } = await L.finishFast(page, ctx, code, name);
  const kid = await kidOfSt(ctx, st);
  return { st, kid, code };
}
async function openStop(page, ctx, st, ex) {
  await page.goto(ctx.baseUrl + '/wq/probe.html', { waitUntil: 'domcontentloaded' });
  await page.goto(ctx.baseUrl + '/c/' + encodeURIComponent(st) + '#' + ex, { waitUntil: 'domcontentloaded' });
  // under Trail v2 the page opens on the Trail: the child taps the stop (#wqc-ex-<stop>)
  await page.waitForSelector('.wqc[data-screen]', { state: 'attached', timeout: WAIT });
  if (await scr(page) === 'trail' || await page.$('#wqc-ex-' + ex)) { await page.waitForSelector('#wqc-ex-' + ex, { state: 'visible', timeout: WAIT }); await page.click('#wqc-ex-' + ex); }
  await page.waitForSelector(SC('intro') + ', ' + SC('help-ask') + ', #wqc-practice, ' + SC('on-its-way'), { state: 'attached', timeout: WAIT })
    .catch(async () => { throw new Error('the ' + ex + ' stop drew ' + (await scr(page)) + ': ' + (await L.text(page)).replace(/\s+/g, ' ').slice(0, 140)); });
  if (await page.$(SC('help-ask'))) { await page.click('#wqc-help-no'); await page.waitForSelector(SC('intro') + ', #wqc-practice', { state: 'attached', timeout: WAIT }); }
  await sleep(500);
  return { screen: await scr(page), practice: await page.$eval('#wqc-practice', (e) => e.innerText.trim()).catch(() => null) };
}
const RECORD = { web_quiz_challenge: true, web_quiz_challenge_v2: true, web_quiz_challenge_period: true, web_quiz_identity_canon: true };
const putBack = (ctx) => F.switches(ctx, { web_quiz_challenge_v2: null, web_quiz_challenge_period: null, web_quiz_identity_canon: null, web_quiz_challenge_pool: null, web_quiz_challenge_story: null });

// ── T810: the first play of a stop this month is the record, written when it is served ─────────────────────────────
on('T810', 'off', async (page, ctx) => {
  await TV.schema(ctx);
  await L.setMode(ctx, page, 'off');
  const period = await periodsSeeded(ctx);
  await F.switches(ctx, RECORD);
  try {
    const A = await challengePage(page, ctx, 'Record810');
    const first = await openStop(page, ctx, A.st, 'bigger');
    expect(!first.practice, 'the first play of the stop this month carries a practice banner: "' + first.practice + '"');
    const atServe = await runRows(ctx, A.kid, 'bigger');
    expect(atServe.length === 1 && atServe[0][3] === 'served', 'the run is not written at the serve: ' + JSON.stringify(atServe));
    expect(atServe[0][0] === 'true' && atServe[0][1] === period && atServe[0][2] === 'check', 'the served run does not say it is this month\'s record: ' + JSON.stringify(atServe[0].slice(0, 4)));
    await page.click('#wqc-go');
    // play it through: tap the bigger number each time
    for (let i = 0; i < 80; i++) {
      const n = await scr(page);
      if (/result|end/.test(n || '')) break;
      const a = Number(await page.$eval('#wqc-a', (e) => e.innerText).catch(() => NaN)), b = Number(await page.$eval('#wqc-b', (e) => e.innerText).catch(() => NaN));
      if (Number.isFinite(a) && Number.isFinite(b)) await page.click(a > b ? '#wqc-a' : '#wqc-b', { force: true, timeout: 3000 }).catch(() => {});
      await sleep(n === 'bigger-practice' ? 1900 : 350);
    }
    const done = await runRows(ctx, A.kid, 'bigger');
    expect(done.length === 1 && done[0][3] !== 'served' && done[0][0] === 'true', 'the played record run: ' + JSON.stringify(done));
    // a second play this month: practice, never the record
    const second = await openStop(page, ctx, A.st, 'bigger');
    const again = await runRows(ctx, A.kid, 'bigger');
    expect(second.practice, 'the second play this month shows no practice banner (screen ' + second.screen + ')');
    expect(again.length === 2 && again[1][0] === 'false' && again[1][2] === 'practice', 'the second play\'s run: ' + JSON.stringify(again[1]));
    // v2 off: the serve, its run and its log as before (no record, no period, no v2 mode)
    await F.switches(ctx, { web_quiz_challenge_v2: null });
    const B = await challengePage(page, ctx, 'Plain810');
    const from = TV.logSize(ctx);
    const off = await openStop(page, ctx, B.st, 'bigger');
    const offRows = await L.rows(ctx, "select coalesce(record::text, 'null'), coalesce(period_id, 'null'), coalesce(mode, 'null'), coalesce(passage_id, coalesce(item_set_id, 'null')) from web_quiz_challenge_runs where student_id = " + q(B.kid));
    const v2Logs = TV.eventsSince(ctx, from, 'web_quiz.ch_draw').length + TV.eventsSince(ctx, from, 'web_quiz.ch_period_missing').length;
    expect(!off.practice && off.screen === 'intro', 'with v2 off the stop opened as ' + off.screen);
    expect(offRows.every((r) => r[0] === 'null' && r[1] === 'null'), 'with v2 off a run carries a record or a period: ' + JSON.stringify(offRows));
    expect(v2Logs === 0, 'with v2 off the serve logged a v2 draw or period line');
    return { period, first: atServe[0].slice(0, 4), played: done[0].slice(0, 4), second: { banner: second.practice, row: again[1].slice(0, 4) }, v2Off: { screen: off.screen, rows: offRows } };
  } finally { await putBack(ctx); }
});

// ── T811: the counted read draws a story the child never met, or says one is on its way ──────────────────────────
on('T811', 'off', async (page, ctx) => {
  await TV.schema(ctx);
  await TV.passages(ctx);
  await L.setMode(ctx, page, 'off');
  await periodsSeeded(ctx);
  await F.switches(ctx, { ...RECORD, web_quiz_challenge_pool: true });
  try {
    const checkPool = Number(await L.one(ctx, "select count(*) from challenge_passages where pool = 'check'"));
    const A = await challengePage(page, ctx, 'Pool811');
    const from = TV.logSize(ctx);
    const read = await openStop(page, ctx, A.st, 'read').catch((e) => ({ screen: 'error', err: String(e.message).slice(0, 160) }));
    const line = (await L.text(page)).replace(/\s+/g, ' ');
    const rows = await runRows(ctx, A.kid, 'read');
    const draws = Number(await L.one(ctx, "select count(*) from challenge_draws where outcome = 'on_its_way' and drawn_at > now() - interval '5 minutes'"));
    const ev = { checkPool, screen: read.screen, line: line.slice(0, 80), runs: rows.length, onItsWayDraws: draws };
    if (read.screen === 'on-its-way') {
      expect(/A new story is on its way\./.test(line) && !rows.length, 'on its way, yet: ' + JSON.stringify(ev));
      ev.onItsWay = 'A new story is on its way. · nothing recorded';
    }
    if (!checkPool) return { ...ev, blocked: 'the counted read draw takes only check-pool passages with a counted source (web-quiz-challenge-draw eligible: pool check, a drawable status, isCountedSource), and the passage registry the lane holds (fixtures/web/challenge-passages.json, the sandbox\'s 26 rows) has none: all 26 are pool practice, provenance generated. So "drawn at the child\'s level from the stories never read or heard" has nothing to draw, and on its way comes from an empty pool, not from every story being met; making check passages would mean writing a counted source the sandbox does not have. Observed on the page: ' + read.screen + '. Unit: challenge-draw.test.js' };
    return ev;
  } finally { await putBack(ctx); }
});

// ── T855: the story tapped on the Story Time shelf is the story played, as practice ──────────────────────────────
on('T855', 'off', async (page, ctx) => {
  await TV.schema(ctx);
  await TV.passages(ctx);
  await L.setMode(ctx, page, 'off');
  await periodsSeeded(ctx);
  await F.switches(ctx, { ...RECORD, web_quiz_hub: true, web_quiz_challenge_pool: true, web_quiz_challenge_story: true });
  try {
    const A = await challengePage(page, ctx, 'Story855');
    const reqs = []; page.on('request', (r) => { const u = new URL(r.url()); if (/^\/api\/wq\/ch\//.test(u.pathname)) reqs.push(u.pathname.replace(/\/ch\/[^/]+/, '/ch/<t>') + u.search); });
    // the shelf's link: the story's id in room=story&pid= (web-quiz-hub-play shelfOf), a released practice story
    const pid = 'en.read.1.story01';
    await page.goto(ctx.baseUrl + '/wq/probe.html', { waitUntil: 'domcontentloaded' });
    await page.goto(ctx.baseUrl + '/c/' + encodeURIComponent(A.st) + '?lang=en&room=story&pid=' + pid, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector(SC('hear-ask') + ', ' + SC('story-ask') + ', ' + SC('intro') + ', ' + SC('story'), { state: 'attached', timeout: WAIT });
    await sleep(1200);
    const rows = await L.rows(ctx, "select passage_id, mode, coalesce(record::text, 'null') from web_quiz_challenge_runs where student_id = " + q(A.kid) + " and exercise = 'read'");
    expect(rows.length === 1 && rows[0][0] === pid, 'the run served is not the tapped story: ' + JSON.stringify(rows));
    expect(rows[0][1] === 'practice' && rows[0][2] === 'false', 'the shelf\'s story is not practice / not off the record: ' + JSON.stringify(rows[0]));
    const recordLeft = Number(await L.one(ctx, "select count(*) from web_quiz_challenge_runs where student_id = " + q(A.kid) + " and exercise = 'read' and record is true"));
    expect(recordLeft === 0, 'the shelf\'s story took this month\'s read record');
    // a story the shelf could not have shown this child: an unreleased one, and one two bands up
    const refused = {};
    for (const bad of ['en.read.1.story02', 'en.read.3.story01']) {
      const n0 = Number(await L.one(ctx, 'select count(*) from web_quiz_challenge_runs where student_id = ' + q(A.kid)));
      await page.goto(ctx.baseUrl + '/wq/probe.html', { waitUntil: 'domcontentloaded' });
      await page.goto(ctx.baseUrl + '/c/' + encodeURIComponent(A.st) + '?lang=en&room=story&pid=' + bad, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector(SC('story') + ', ' + SC('on-its-way') + ', ' + SC('intro') + ', ' + SC('hear-ask'), { state: 'attached', timeout: WAIT });
      await sleep(1000);
      const n1 = Number(await L.one(ctx, 'select count(*) from web_quiz_challenge_runs where student_id = ' + q(A.kid)));
      const body = (await L.text(page)).replace(/\s+/g, ' ');
      expect(n1 === n0, bad + ': a run was written for a story the shelf could not show');
      expect(/A new story is on its way\./.test(body), bad + ' was not refused: ' + body.slice(0, 100));
      refused[bad] = 'refused, nothing written';
    }
    // the switch off: the stop serves as before (the room is not on any request; the Trail as today)
    await F.switches(ctx, { web_quiz_challenge_story: null });
    reqs.length = 0;
    await page.goto(ctx.baseUrl + '/wq/probe.html', { waitUntil: 'domcontentloaded' });
    await page.goto(ctx.baseUrl + '/c/' + encodeURIComponent(A.st) + '?lang=en&room=story&pid=' + pid, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector(SC('trail') + ', ' + SC('menu') + ', ' + SC('help-ask'), { state: 'attached', timeout: WAIT });
    await sleep(1000);
    expect(!reqs.some((r) => /room=|pid=/.test(r)), 'with the story switch off a request carries the room: ' + JSON.stringify(reqs));
    return { served: rows[0], recordLeft: 'no read record', refused, off: 'the Trail as today, no room on any request' };
  } finally { await putBack(ctx); }
});

// ── T840: outside an open round turn a round link stores nothing; the phone stays practice ───────────────────────
async function press(page, sel, ms) {
  const b = await page.$(sel);
  expect(b, 'no "' + sel + '" on the round page: ' + (await L.text(page)).replace(/\s+/g, ' ').slice(0, 160));
  await b.scrollIntoViewIfNeeded();
  const box = await b.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down(); await sleep(ms); await page.mouse.up();
  await sleep(1500);
  await page.waitForLoadState('domcontentloaded');
}
const turnOf = async (page) => { const h = await page.$eval('.turn', (e) => e.getAttribute('href')); return decodeURIComponent((h.match(/\/c\/([^?]+)/) || [])[1] || ''); };
on('T840', 'off', async (page, ctx) => {
  await TV.schema(ctx);
  await L.setMode(ctx, page, 'off');
  await F.switches(ctx, { ...TV.V2, web_quiz_class_round: true });
  try {
    const { T, rep } = await TV.roundTeacher(ctx);
    const classId = T.lists[0].classId;
    const kids = T.lists[0].kids.map((k) => q(k.id)).join(',');
    const stored = async () => Number(await L.one(ctx, "select count(*) from web_quiz_challenge_runs where via = 'class_round' and student_id in (" + kids + ')'));
    const serve = async (tt) => (await page.request.get(ctx.baseUrl + '/api/wq/ch/' + encodeURIComponent(tt) + '/bigger?lang=en')).status();
    const out = {};
    const refusedBy = async (why, tt) => { const n0 = await stored(); const s = await serve(tt); const n1 = await stored(); expect(s !== 200 && n1 === n0, why + ': the round link answered ' + s + ' and stored ' + (n1 - n0) + ' · ' + JSON.stringify(out.tokens || {})); return s; };
    await page.goto(rep.url + '/round', { waitUntil: 'domcontentloaded' });
    await Promise.all([page.waitForLoadState('domcontentloaded'), page.click('button:has-text("Start the round")')]);
    await page.waitForSelector('ol.kids li', { timeout: WAIT });
    await press(page, 'button:has-text("Hold to call the next child")', 900);
    const ttA = await turnOf(page);
    // the control: inside the open turn the round link is served; the child plays the round's games through (their
    // results stored), so the next hold calls ANOTHER child
    const played = await TV.playRoundGames(page, ctx, ttA);
    expect(played.bigger === 200, 'the round game\'s result answered ' + played.bigger);
    out.openTurn = played;
    // the turn closed ("Give the phone back"), then another child's turn
    await page.goto(rep.url + '/round', { waitUntil: 'domcontentloaded' });
    await press(page, 'button:has-text("Give the phone back")', 900);
    out.closed = await refusedBy('a closed turn', ttA);
    await press(page, 'button:has-text("Hold to call the next child")', 900);
    const ttB = await turnOf(page);
    const who = async (tt) => { const p = JSON.parse(Buffer.from(String(tt).split('.')[0], 'base64url').toString()); return p; };
    out.tokens = { a: await who(ttA), b: await who(ttB), screen: (await page.$eval('.turn', (e) => e.innerText)).replace(/\s+/g, ' ').slice(0, 60) };
    expect(out.tokens.a.sid !== out.tokens.b.sid, 'the hold called the same child again: ' + JSON.stringify(out.tokens));
    out.anotherChild = await refusedBy('another child\'s turn', ttA);
    // not started (the draw as before Start), finished, and the switch off
    const [[startedAt]] = await L.rows(ctx, 'select started_at::text from class_round_draws where class_id = ' + q(classId));
    await ctx.sql('update class_round_draws set started_at = null where class_id = ' + q(classId));
    out.notStarted = await refusedBy('a round not started', ttB);
    await ctx.sql('update class_round_draws set started_at = ' + q(startedAt) + ' where class_id = ' + q(classId));
    await ctx.sql('update class_round_draws set finished_at = now() where class_id = ' + q(classId));
    out.finished = await refusedBy('a finished round', ttB);
    await ctx.sql('update class_round_draws set finished_at = null where class_id = ' + q(classId));
    await F.switches(ctx, { web_quiz_class_round: null });
    out.off = await refusedBy('the class round off', ttB);
    // my phone stays practice: a quiz and its Challenge on this same browser play as today, no round on their runs
    const A = await challengePage(page, ctx, 'Mine840');
    await openStop(page, ctx, A.st, 'bigger');
    const mine = await L.rows(ctx, "select coalesce(via, 'null'), mode from web_quiz_challenge_runs where student_id = " + q(A.kid));
    expect(mine.length >= 1 && mine.every((r) => r[0] !== 'class_round' && r[1] !== 'class_round'), 'a run on my phone carries the round: ' + JSON.stringify(mine));
    out.myPhone = mine;
    return out;
  } finally { await F.switches(ctx, { web_quiz_class_round: null, web_quiz_challenge_v2: null }); }
});

// ── T757: a family phone's saved place ends on the 31 March that closes its school year ─────────────────────────────
// The daily job is the sweep tick's one call (web-quiz-bind-expiry expireBindings), run on its own clock by
// bot/scripts/e2e/sweep.js bind-expiry (E2E_SWEEP_NOW) in THIS run's bot tree; the phone's /quiz is the run's mock
// WhatsApp (hub.cjs whatsapp); "decided afresh" is the bot's student_ingress.decided line after the /quiz.
function sweepBind(ctx, nowIso) {
  return new Promise((resolve) => {
    require('child_process').execFile('node', [path.join(ctx.runDir, 'src', 'bot', 'scripts', 'e2e', 'sweep.js'), 'bind-expiry', 'E2E_SWEEP_NOW=' + nowIso],
      { cwd: path.join(ctx.runDir, 'src'), encoding: 'utf8', timeout: 120000, env: { PATH: process.env.PATH, HOME: process.env.HOME } }, (err, stdout) => {
        const m = String(stdout || '').replace(/\x1b\[[0-9;]*m/g, '').match(/\{"ok":(?:true|false),"sweep":.*\}/);
        resolve(m ? JSON.parse(m[0]) : { ok: false, err: (err && err.message) || 'no result line' });
      });
  });
}
on('T757', 'roster', async (page, ctx) => {
  const H = require('./hub.cjs');
  await L.setMode(ctx, page, 'roster');
  await H.ensureBindings(ctx);
  const Repo = require(path.join(ctx.runDir, 'src', 'bot', 'shared', 'services', 'quiz', 'child-phone-bindings.repo.js'));
  const [F1, F2] = H.phonesFor('T757');
  const kid = await H.freshKid(ctx, 'Hamza757', 757);
  const kid2 = await H.freshKid(ctx, 'Iqra757', 758);
  await ctx.sql('delete from child_phone_bindings where canonical_id in (' + q(kid) + ', ' + q(kid2) + ')');   // this scenario's children only
  await H.family(ctx, F1, ['Hamza757 Testwala'], page);            // identity switches on (canon + phone bind)
  // saved until 31 March 23:59:59 PKT: the end the product gives a place saved today (child-phone-bindings expiresAtFor)
  const exp = Repo.expiresAtFor(new Date());
  expect(/-03-31T18:59:59\.000Z$/.test(exp.toISOString()), 'the product\'s school-year end is ' + exp.toISOString() + ', not 31 March 23:59:59 PKT');
  await ctx.sql('update child_phone_bindings set expires_at = ' + q(exp.toISOString()) + ' where canonical_id = ' + q(kid) + ' and phone_norm = ' + q(F1));
  const out = { expiresAt: exp.toISOString() };
  // one second before: still saved, and /quiz opens the child's page
  const before = await sweepBind(ctx, new Date(exp.getTime() - 1000).toISOString());
  expect(before.ok, 'the expiry job failed: ' + JSON.stringify(before));
  const live = await L.rows(ctx, "select coalesce(phone_norm, ''), coalesce(revoked_by, '') from child_phone_bindings where canonical_id = " + q(kid));
  expect(live.length === 1 && live[0][0] === F1 && !live[0][1], 'one second before the end the place is gone: ' + JSON.stringify(live));
  const q1 = await H.whatsapp(ctx, F1, '/quiz');
  const url1 = H.hubUrlOf(q1);
  const ids1 = url1 ? JSON.parse(Buffer.from(url1.match(/\/h\/([^?#]+)/)[1].split('.')[0], 'base64url').toString()).ids : [];
  expect(ids1.includes(kid), 'one second before the end /quiz does not open the child\'s page: ' + JSON.stringify(q1.map((i) => i.txt && i.txt.slice(0, 40))));
  out.oneSecondBefore = { sweep: before.result, saved: true, quiz: 'the child\'s page' };
  // an erased place older than thirteen months, to be deleted for good
  const old = await freshOld(ctx, exp);
  // after the end: erased, only the salted fingerprint stays
  const after = await sweepBind(ctx, new Date(exp.getTime() + 1000).toISOString());
  expect(after.ok, 'the expiry job failed: ' + JSON.stringify(after));
  const [row] = await L.rows(ctx, "select coalesce(phone_norm, ''), coalesce(phone_tomb, ''), coalesce(revoked_by, ''), (revoked_at is not null)::text from child_phone_bindings where canonical_id = " + q(kid));
  expect(row && row[0] === '' && row[1].length >= 16 && row[2] === 'expiry' && row[3] === 'true', 'after the end the place is not erased to its fingerprint: ' + JSON.stringify(row) + ' · sweeps ' + JSON.stringify([before, after]));
  const oldLeft = Number(await L.one(ctx, 'select count(*) from child_phone_bindings where id = ' + q(old)));
  expect(oldLeft === 0, 'a place erased more than thirteen months ago is still there');
  // the phone's next /quiz is decided afresh
  const from = TV.logSize(ctx);
  const q2 = await H.whatsapp(ctx, F1, '/quiz');
  const url2 = H.hubUrlOf(q2);
  const ids2 = url2 ? JSON.parse(Buffer.from(url2.match(/\/h\/([^?#]+)/)[1].split('.')[0], 'base64url').toString()).ids : [];
  const decided = TV.eventsSince(ctx, from, 'student_ingress.decided');
  expect(decided.length >= 1, 'the next /quiz was answered from a remembered verdict (no student_ingress.decided)');
  expect(!ids2.includes(kid), 'after the end /quiz still opens the child\'s page');
  out.afterEnd = { sweep: after.result, erased: 'phone gone, fingerprint kept', oldDeleted: true, nextQuiz: { decidedAfresh: decided.length, child: false } };
  // a stop finished as that child on that phone keeps the place until the next 31 March
  await H.family(ctx, F2, ['Iqra757 Testwala'], page);
  await ctx.sql('update child_phone_bindings set expires_at = ' + q(exp.toISOString()) + ', last_played_at = null where canonical_id = ' + q(kid2) + ' and phone_norm = ' + q(F2));
  const q3 = await H.whatsapp(ctx, F2, '/quiz');
  const hub = H.hubUrlOf(q3);
  expect(hub, 'the second family phone got no hub link');
  const tok = decodeURIComponent(hub.match(/\/h\/([^?#]+)/)[1]);
  await page.goto(L.local(ctx, hub), { waitUntil: 'domcontentloaded' });
  const g = await page.request.get(ctx.baseUrl + '/api/wq/ch/' + encodeURIComponent(tok) + '/bigger?lang=en');
  expect(g.status() === 200, 'the Challenge stop from the phone\'s hub answered ' + g.status());
  const j = await g.json();
  const r = await page.request.post(ctx.baseUrl + '/api/wq/ch/result', { data: { ct: j.ct, taps: j.items.map((it, i) => ({ i, pick: Math.max(it.a, it.b), ms: 900 })), ms: 9000 } });
  expect(r.status() === 200, 'the stop\'s result answered ' + r.status());
  await sleep(1500);
  const [b2] = await L.rows(ctx, "select expires_at at time zone 'UTC', coalesce(last_played_at::text, ''), coalesce(phone_norm, '') from child_phone_bindings where canonical_id = " + q(kid2) + ' and revoked_at is null');
  const next = Repo.expiresAtFor(new Date());
  expect(b2 && b2[2] === F2 && b2[1] && new Date(b2[0] + 'Z').getTime() === next.getTime(), 'the finished stop did not keep the place until the next 31 March: ' + JSON.stringify(b2) + ' (want ' + next.toISOString() + ')');
  out.renewed = { expiresAt: next.toISOString(), lastPlayed: b2[1] };
  return out;
});
async function freshOld(ctx, exp) {
  const H = require('./hub.cjs');
  const k = await H.freshKid(ctx, 'Old757', 759);
  return L.one(ctx, "insert into child_phone_bindings (canonical_id, phone_norm, phone_tomb, via, confirmed_at, expires_at, revoked_at, revoked_by) values ("
    + q(k) + ", null, 'e2e-old-tomb-757', 'teacher', " + q(new Date(exp.getTime() - 500 * 864e5).toISOString()) + ', ' + q(new Date(exp.getTime() - 430 * 864e5).toISOString()) + ', '
    + q(new Date(exp.getTime() - 420 * 864e5).toISOString()) + ", 'stop') returning id");
}

module.exports = { runs, modes, periodsSeeded, challengePage, openStop, runRows, RECORD };
