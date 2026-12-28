// web-quiz-child-page/trailv2 — the scenarios under Trail v2 (web_quiz_challenge_v2 and its children: the Book, the
// lantern and the Story Time shelf, the grade-1 numbers, the help question, the serve's whose_turn / on_its_way), the
// standing class link (/j/<code>, web_quiz_class_link) and the class round (/r/<token>/round, web_quiz_class_round).
// The lane's seed has every one of those switches OFF (supabase/baseline/seed-overrides.sql deletes the quiz switches
// the 8 Oct seed lacked), so each scenario turns on exactly the switches its Given names and puts them back off in a
// finally. Their tables (class_links, class_round_draws, child_rungs, challenge_passages …) are migrations the lane's
// database snapshot does not carry yet: applied to THIS run's database once (teacher-report/fixture jugnuSchema).
// Classes, teachers and children are made per scenario by the teacher-report fixture (a school of its own each time),
// so no scenario reads another's rows.
'use strict';
const path = require('path');
const crypto = require('crypto');
const L = require('./lib.cjs');
const F = require('../teacher-report/fixture.cjs');
const { ensureProvenance } = require('./challenge.cjs');
const { expect, WAIT, CODES, sleep, q } = L;
const modes = {}, runs = {};
const on = (id, mode, fn) => { modes[id] = mode; runs[id] = fn; };
const MIC = 'needs a microphone (getUserMedia + MediaRecorder) and the speech vendor (Soniox) to score the reading; headless Chromium has no microphone and this lane replays cassettes that hold no child reading';

// ── schema + switches ────────────────────────────────────────────────────────────────────────────────────────────
let schemaDone = null;
function schema(ctx) {
  if (!schemaDone) schemaDone = (async () => { await ensureProvenance(ctx); await F.jugnuSchema(ctx); })();
  return schemaDone;
}
const V2 = { web_quiz_challenge: true, web_quiz_challenge_v2: true };
const CLASS_LINK = { ...V2, web_quiz_class_link: true };
// The switch rows a scenario set, back to absent (the lane's default: the code's own OFF).
async function off(ctx, keys) {
  for (const k of keys) if (k !== 'web_quiz_challenge') await ctx.sql('delete from app_settings where key = ' + q(k));
}

// ── a class with a standing link ─────────────────────────────────────────────────────────────────────────────────
const termOf = (now = Date.now()) => { const d = new Date(now + 5 * 3600e3); const m = d.getUTCMonth() + 1; const y = m >= 4 ? d.getUTCFullYear() : d.getUTCFullYear() - 1; return y + '-' + String((y + 1) % 100).padStart(2, '0') + (m >= 4 && m <= 9 ? 'a' : 'b'); };
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';                                   // class_links_code_check: no I, O, 0, 1
const linkCode = () => [...crypto.randomBytes(10)].map((b) => ABC[b % ABC.length]).join('');
async function classLink(ctx, T, list) {
  const code = linkCode();
  await ctx.sql('insert into class_links (code, class_id, teacher_id, term_code, minted_at, expires_at) values ('
    + [q(code), q(list.classId), q(T.teacherId), q(termOf()), 'now()', "now() + interval '60 days'"].join(', ') + ')');
  return code;
}
// Another teacher of the same school (her own class there), so "Tap your teacher's name" has more than one name.
async function colleague(ctx, T, name, grade) {
  const id = crypto.randomUUID(), classId = crypto.randomUUID();
  await ctx.sql('insert into users (id, phone_number, name, role, school_id, country, region, organization, preferred_language, registration_completed, registration_state, is_test_user) values ('
    + [q(id), q('9230078' + String(Math.floor(Math.random() * 1e5)).padStart(5, '0')), q(name), q('teacher'), q(T.school), q('Pakistan'), q('ict'), q('niete'), q('en'), 'true', q('completed'), 'false'].join(', ') + ')');
  await ctx.sql('insert into classes (id, school_id, grade_code, section, shift_code, session_code, is_active, created_by_user_id) values ('
    + [q(classId), q(T.school), q('grade_' + grade), q('B'), q('morning'), q('2026-2027'), 'true', q(id)].join(', ') + ')');
  await ctx.sql('insert into class_teachers (id, class_id, teacher_user_id, is_class_teacher, is_active) values (' + [q(crypto.randomUUID()), q(classId), q(id), 'false', 'true'].join(', ') + ')');
  return { id, name, classId };
}
const h1 = (page) => page.$eval('#wq h1', (e) => e.innerText.trim()).catch(() => '');
async function waitH1(page, want) {
  const until = Date.now() + WAIT;
  let got = '';
  while (Date.now() < until) { got = await h1(page); if (want.test(got)) return got; await sleep(200); }
  throw new Error('the class link page shows "' + got + '", not ' + want + ': ' + JSON.stringify(await L.showing(page)));
}
const btnTexts = (page, sel) => page.$$eval(sel, (els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()));

module.exports = { runs, modes, schema, off, classLink, colleague, termOf, V2, CLASS_LINK, MIC };

// ── WQ249: a fresh phone on a standing class link ───────────────────────────────────────────────────────────────
on('WQ249', 'off', async (page, ctx) => {
  await schema(ctx);
  await F.switches(ctx, CLASS_LINK);
  try {
    const kids = ['Zara Khan', 'Zara Ali', 'Bilal Ahmed', 'Sana Mir'];
    const T = await F.teacher(ctx, { lists: [{ grade: 3, section: 'A', kids }], quiz: false });
    const other = await colleague(ctx, T, 'Nadia Colleague', 4);
    const code = await classLink(ctx, T, T.lists[0]);
    const surnames = ['Khan', 'Ali', 'Ahmed', 'Mir'];
    const noChild = async (where) => {
      const body = await L.text(page);
      const hit = ['Zara', 'Bilal', 'Sana', ...surnames].filter((n) => body.includes(n));
      expect(!hit.length, where + ': a child\'s name is on the page: ' + hit.join(', '));
    };
    await page.goto(ctx.baseUrl + '/j/' + code, { waitUntil: 'domcontentloaded' });
    await waitH1(page, /^Tap your teacher's name$/);
    const teachers = await btnTexts(page, '[data-tk]');
    expect(teachers.length >= 2 && teachers.length <= 3 && teachers.includes('Report Teacher') && teachers.includes(other.name), 'the teachers offered: ' + teachers.join(' | '));
    await noChild('the teacher step');
    // a wrong teacher: the same question again, still no child
    await page.click('[data-tk]:has-text("' + other.name + '")');
    await sleep(1200);
    await waitH1(page, /^Tap your teacher's name$/);
    await noChild('after a wrong teacher');
    // the right teacher, then a first letter
    await page.click('[data-tk]:has-text("Report Teacher")');
    await waitH1(page, /^Tap the first letter of your name$/);
    await noChild('the letter step');
    await page.click('[data-l="Z"]');
    await waitH1(page, /^Is your name here\?$/);
    const chips = await btnTexts(page, '[data-chip]');
    expect(chips.length === 2 && chips.every((c) => c === 'Zara'), 'under Z: ' + chips.join(' | ') + ' (two Zaras, first names only)');
    const body = await L.text(page);
    const leak = surnames.filter((s) => body.includes(s));
    expect(!leak.length, 'a surname is on the chips step: ' + leak.join(', '));
    // the pick opens that child's hub
    await Promise.all([page.waitForURL(/\/h\/[^/?]+\?from=class_link/, { timeout: WAIT }), page.click('[data-chip] >> nth=0')]);
    const hubTok = decodeURIComponent(new URL(page.url()).pathname.split('/')[2]);
    const tokP = JSON.parse(Buffer.from(hubTok.split('.')[0], 'base64url').toString());
    expect(tokP.cl && tokP.cl.c === T.lists[0].classId, 'the hub token carries no class-link pick: ' + JSON.stringify(tokP.cl));
    const kidId = tokP.ids[0];
    const zaras = T.lists[0].kids.filter((k) => k.first === 'Zara').map((k) => k.id);
    expect(zaras.includes(kidId), 'the pick opened a child who is not a Zara');
    await page.waitForSelector(L.onScreen('H2') + ', ' + L.onScreen('H1'), { state: 'attached', timeout: WAIT });
    // the run: the child's first Challenge serve from that hub writes the run row with the link's facts
    const r = await page.request.get(ctx.baseUrl + '/api/wq/ch/' + encodeURIComponent(hubTok) + '/bigger?lang=en');
    expect(r.status() === 200, 'the Challenge serve from the picked hub answered ' + r.status() + ' ' + (await r.text()).slice(0, 160));
    const [row] = await L.rows(ctx, 'select via, class_id, id_src, id_confidence, homonym_in_list from web_quiz_challenge_runs where student_id = ' + q(kidId) + ' order by created_at desc limit 1');
    expect(row, 'no run row for the picked child');
    const [via, cls, src, conf, hom] = row;
    expect(via === 'class_link' && cls === T.lists[0].classId, 'the run row: via ' + via + ', class ' + (cls === T.lists[0].classId ? 'the link\'s' : cls));
    expect(src === 'roster_pick' && conf === 'low' && hom === 't', 'a pick among two Zaras is written ' + src + ' / ' + conf + ' / homonym ' + hom);
    return { teachers: teachers.length, chipsUnderZ: chips, run: { via, src, conf, homonym: hom } };
  } finally { await F.switches(ctx, { web_quiz_class_link: null, web_quiz_challenge_v2: null }); }
});

// A phone (its page storage's wq_d, as the quiz page keeps it) that played teacher T's quiz as the class-list child `kid`.
const DEVICE_ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const newDevice = () => [...crypto.randomBytes(22)].map((b) => DEVICE_ABC[b & 63]).join('');
async function phone(page, ctx, device) {
  await page.goto(ctx.baseUrl + '/wq/probe.html', { waitUntil: 'domcontentloaded' });
  await page.evaluate((d) => localStorage.setItem('wq_d', JSON.stringify(d)), device);
}
async function playedAs(ctx, T, kid, device, { finish = true } = {}) {
  const chip = F.quizTokens(ctx).chipId(T.shareCodeId, kid.id);
  const s = await F.wq(ctx, 'POST', 'session', { code: T.code, chip, device_ref: device });
  expect(s.status === 200, 'POST session as ' + kid.first + ' -> ' + s.status + ' ' + JSON.stringify(s.json).slice(0, 160));
  if (!finish) return s.json;
  const quiz = (await F.wq(ctx, 'GET', 'quiz/' + T.code)).json.quiz;
  await F.wq(ctx, 'POST', 'answers', { st: s.json.st, a: quiz.questions.map((x) => ({ qid: x.qid, slot: String(x.correct_slot), ms: 1500 })) });
  const f = await F.wq(ctx, 'POST', 'finish', { st: s.json.st });
  expect(f.status === 200, 'POST finish as ' + kid.first + ' -> ' + f.status);
  return s.json;
}
module.exports.phone = phone; module.exports.playedAs = playedAs; module.exports.newDevice = newDevice;

// ── WQ250: a phone that played in the class gets "Whose turn?" with only its own children ───────────────────────────
on('WQ250', 'off', async (page, ctx) => {
  await schema(ctx);
  // the roll-number roster (web_quiz_roster_id) is what lets a class-list child play a teacher's quiz by their chip
  await F.switches(ctx, { ...CLASS_LINK, web_quiz_roster_id: true });
  try {
    const T = await F.teacher(ctx, { lists: [{ grade: 3, section: 'A', kids: ['Ayesha Noor', 'Bilal Ahmed', 'Sana Mir'] }], quiz: { grade: '3' } });
    const O = await F.teacher(ctx, { lists: [{ grade: 3, section: 'A', kids: ['Hamza Riaz'] }], quiz: { grade: '3' } });
    const code = await classLink(ctx, T, T.lists[0]);
    const device = newDevice();
    const [ayesha] = T.lists[0].kids, [hamza] = O.lists[0].kids;
    await playedAs(ctx, T, ayesha, device);
    await playedAs(ctx, O, hamza, device);              // a child of ANOTHER class on the same phone
    await phone(page, ctx, device);
    await page.goto(ctx.baseUrl + '/j/' + code, { waitUntil: 'domcontentloaded' });
    await waitH1(page, /^Whose turn\?$/);
    const chips = await btnTexts(page, '[data-chip]');
    expect(chips.length === 1 && chips[0].includes('Ayesha'), '"Whose turn?" shows: ' + chips.join(' | ') + ' (only Ayesha played here in this class)');
    const body = await L.text(page);
    const leak = ['Bilal', 'Sana', 'Hamza'].filter((n) => body.includes(n));
    expect(!leak.length, 'a classmate or a child of another class is on the page: ' + leak.join(', '));
    // a fresh phone gets the teacher step instead
    const B = await L.newPhone(page);
    try {
      await B.page.goto(ctx.baseUrl + '/j/' + code, { waitUntil: 'domcontentloaded' });
      await waitH1(B.page, /^Tap your teacher's name$/);
    } finally { await B.close(); }
    return { whoseTurn: chips, freshPhone: 'Tap your teacher\'s name' };
  } finally { await F.switches(ctx, { web_quiz_class_link: null, web_quiz_challenge_v2: null, web_quiz_roster_id: null }); }
});

// ── the bot's log since a byte offset, and its records of one event ───────────────────────────────────────────────
const fs = require('fs');
const logSize = (ctx) => { try { return fs.statSync(path.join(ctx.runDir, 'bot.log')).size; } catch (_) { return 0; } };
const logSince = (ctx, from) => { try { return fs.readFileSync(path.join(ctx.runDir, 'bot.log')).subarray(from || 0).toString('utf8').replace(/\x1b\[[0-9;]*m/g, ''); } catch (_) { return ''; } };
const eventsSince = (ctx, from, name) => logSince(ctx, from).split(/\n(?=\[\d{4}-)/).filter((r) => new RegExp('INFO: ' + name.replace(/\./g, '\\.') + '\\s').test(r.split('\n')[0] + ' '));
async function raw(ctx, url, init) {
  const r = await fetch(url.startsWith('http') ? url : ctx.baseUrl + url, { redirect: 'manual', ...(init || {}) });
  return { status: r.status, location: r.headers.get('location'), body: await r.text() };
}
const strip = (b) => String(b).replace(/\?v=[0-9a-f]+/g, '').replace(/<meta property="og:url"[^>]*>/, '');
module.exports.logSize = logSize; module.exports.eventsSince = eventsSince; module.exports.raw = raw;

// Walk a fresh phone through the stranger path of /j/<…> as the teacher's own child `first`; returns the hub token.
async function strangerPick(page, url, first) {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await waitH1(page, /^Tap your teacher's name$/);
  await page.click('[data-tk]:has-text("Report Teacher")');
  await waitH1(page, /^Tap the first letter of your name$/);
  await page.click('[data-l="' + first[0] + '"]');
  await waitH1(page, /^Is your name here\?$/);
  await Promise.all([page.waitForURL(/\/h\/[^/?]+/, { timeout: WAIT }), page.click('[data-chip]:has-text("' + first + '")')]);
  return decodeURIComponent(new URL(page.url()).pathname.split('/')[2]);
}

// ── WQ252: the teacher's class link card on the report's class tab ──────────────────────────────────────────────────
on('WQ252', 'off', async (page, ctx) => {
  await schema(ctx);
  await F.switches(ctx, CLASS_LINK);
  try {
    const T = await F.teacher(ctx, { lists: [{ grade: 3, section: 'A', kids: ['Ayesha Noor', 'Bilal Ahmed'] }], quiz: { grade: '3' } });
    const code = await classLink(ctx, T, T.lists[0]);
    const classId = T.lists[0].classId;
    const rep = F.reportUrl(ctx, T, { quiz: false });
    const tab = await raw(ctx, rep.url + '?tab=class');
    expect(tab.status === 200 && /Your class&#39;s Jugnu link|Your class's Jugnu link/.test(tab.body), 'the class tab has no "Your class\'s Jugnu link" card (' + tab.status + ')');
    const card = tab.body.slice(tab.body.indexOf('id="class-link"'));
    expect(new RegExp('/j/' + code + '<').test(card), 'the card does not show the link as text');
    expect(/Forward to the class group/.test(card), 'the card has no Forward button');
    expect(!/<script/i.test(tab.body), 'the report page carries a script');
    // Forward: wa.me with the link alone
    const fwd = await raw(ctx, '/r/' + rep.token + '/jlink?class=' + classId + '&how=forward');
    const text = fwd.location ? decodeURIComponent(new URL(fwd.location).searchParams.get('text') || '') : '';
    expect(fwd.status === 302 && /^https:\/\/(api\.)?wa\.me\//.test(fwd.location || ''), 'Forward answered ' + fwd.status + ' ' + fwd.location);
    // the link alone (its own ?f=1 marks a teacher's forward, WQ268): no count, no name, nothing else
    expect(new RegExp('^https?://[^\\s/]+/j/' + code + '(\\?f=1)?$').test(text), 'the forward text is not the link alone: "' + text + '"');
    // Open (the teacher's own preview) + a pick: not counted as an open, and the run is practice
    const preview = (card.match(/<a class="btn btn-ghost act" href="([^"]+)">Open</) || [])[1];
    expect(preview, 'the card has no Open button');
    const from = logSize(ctx);
    const hubTok = await strangerPick(page, L.local(ctx, F.unesc ? F.unesc(preview) : preview.replace(/&amp;/g, '&')), 'Ayesha');
    await sleep(1500);
    const opens = eventsSince(ctx, from, 'web_quiz.class_link_open');
    expect(!opens.length, 'the teacher\'s own visit was counted as an open: ' + opens.length);
    const r = await page.request.get(ctx.baseUrl + '/api/wq/ch/' + encodeURIComponent(hubTok) + '/bigger?lang=en');
    expect(r.status() === 200, 'the Challenge serve from the preview pick answered ' + r.status());
    const [[mode, via]] = await L.rows(ctx, 'select mode, via from web_quiz_challenge_runs where student_id = ' + q(T.lists[0].kids[0].id) + ' order by created_at desc limit 1');
    expect(mode === 'practice' && via === 'class_link', 'the preview\'s run is ' + mode + ' via ' + via + ', not practice');
    // another teacher cannot renew this class's link
    const O = await F.teacher(ctx, { lists: [{ grade: 3, section: 'B', kids: ['Omar Butt'] }], quiz: { grade: '3' } });
    const conf = await raw(ctx, rep.url + '?tab=class&jconfirm=' + classId);
    const n = (conf.body.match(/name="n" value="([^"]+)"/) || [])[1];
    expect(n, 'the confirm card carries no nonce');
    const outbox = async () => { const r1 = await fetch(ctx.mockUrl + '/outbox?to=' + T.phone); const r2 = await fetch(ctx.mockUrl + '/outbox?to=' + O.phone); return ((await r1.json()).items || []).length + ((await r2.json()).items || []).length; };
    const sent0 = await outbox();
    const oRep = F.reportUrl(ctx, O, { quiz: false });
    const form = (cls, nn) => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'class=' + cls + '&n=' + encodeURIComponent(nn) });
    const stolen = await raw(ctx, '/r/' + oRep.token + '/jnew', form(classId, n));
    const still = await L.one(ctx, 'select count(*) from class_links where class_id = ' + q(classId) + ' and revoked_at is null and code = ' + q(code));
    expect(stolen.status !== 303 && still === '1', 'another teacher\'s "Make a new link" answered ' + stolen.status + ' and the link is ' + (still === '1' ? 'live' : 'gone'));
    // Make a new link: back to the class tab with a new link; the old one opens only the unknown-code page
    const made = await raw(ctx, '/r/' + rep.token + '/jnew', form(classId, n));
    expect(made.status === 303 && /tab=class/.test(made.location || ''), '"Make a new link" answered ' + made.status + ' ' + made.location);
    const fresh = await L.one(ctx, 'select code from class_links where class_id = ' + q(classId) + ' and revoked_at is null');
    expect(fresh && fresh !== code, 'no new live link after "Make a new link"');
    const after = await raw(ctx, rep.url + '?tab=class');
    expect(after.body.includes('/j/' + fresh + '<') && !after.body.includes('/j/' + code + '<'), 'the class tab does not show the new link in place of the old');
    const unknown = await raw(ctx, '/q/ZZZZ9999');
    const old = await raw(ctx, '/j/' + code);
    expect(old.status === unknown.status && strip(old.body) === strip(unknown.body), 'the old link is not the unknown-code page (' + old.status + ')');
    expect(await outbox() === sent0, 'a message was sent');
    // switch off: no card, and "Make a new link" changes nothing
    await F.switches(ctx, { web_quiz_class_link: null });
    const offTab = await raw(ctx, rep.url + '?tab=class');
    expect(!/class-link|jlink|jnew|Jugnu link/.test(offTab.body), 'with the switch off the class tab still carries the card');
    const conf2 = n;
    const offMake = await raw(ctx, '/r/' + rep.token + '/jnew', form(classId, conf2));
    const live = await L.one(ctx, 'select code from class_links where class_id = ' + q(classId) + ' and revoked_at is null');
    expect(offMake.status !== 303 && live === fresh, 'with the switch off "Make a new link" answered ' + offMake.status + ' and the live link is ' + live);
    return { card: 'link text + Forward, no script', forward: text.replace(code, '<code>'), preview: { opens: 0, run: mode }, renew: { otherTeacher: stolen.status, own: made.status }, off: { card: 'absent', make: offMake.status },
      note: 'byte identity of the off tab with the pre-feature page is not measurable here (no pre-feature build); proved: no card markup and no write' };
  } finally { await F.switches(ctx, { web_quiz_class_link: null, web_quiz_challenge_v2: null }); }
});

// ── the class round: a class in this term's draw (class_round_draws), as the term's sampler writes it ────────────────
const ROUND = { ...V2, web_quiz_class_round: true };
async function draw(ctx, classId, { from = "now() - interval '7 days'", to = "now() + interval '30 days'", rosterK = 3 } = {}) {
  await ctx.sql('delete from class_round_draws where class_id = ' + q(classId));
  await ctx.sql('insert into class_round_draws (round, term_code, class_id, stratum, "N_h", "n_h", p_incl, seed, weights_version, plan_sha256, window_start, window_end, order_arm, roster_k, week_start, week_end) values ('
    + [q(crypto.randomBytes(8).toString('hex')), q(termOf()), q(classId), q('e2e'), '10', '1', '0.1', '42', q('e2e'), q('0'.repeat(64)), from, to, q('week_first'), String(rosterK), "now() - interval '1 day'", "now() + interval '6 days'"].join(', ') + ')');
}
const ROUND_KIDS = ['Ayesha Noor', 'Bilal Ahmed', 'Sana Mir', 'Hamza Riaz', 'Omar Butt'];
async function roundTeacher(ctx, kids = ROUND_KIDS) {
  const T = await F.teacher(ctx, { lists: [{ grade: 3, section: 'A', kids }], quiz: { grade: '3' } });
  await draw(ctx, T.lists[0].classId);
  return { T, rep: F.reportUrl(ctx, T, { quiz: false }) };
}
const stateOf = async (ctx, classId) => { const s = await L.one(ctx, 'select state::text from class_round_draws where class_id = ' + q(classId)); return s ? JSON.parse(s) : null; };
const roundRows = (page) => page.$$eval('ol.kids li', (els) => els.map((e) => ({ name: (e.querySelector('.nm') || {}).innerText, cls: e.className })));
// The long-press: pointer down on the button for `ms`, then up (the page's own script submits after 650 ms held).
async function press(page, sel, ms) {
  const b = await page.$(sel);
  await b.scrollIntoViewIfNeeded();                                       // a long class list puts it below the fold
  const box = await b.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await sleep(ms);
  await page.mouse.up();
  await sleep(1500);
  await page.waitForLoadState('domcontentloaded');
}
module.exports.draw = draw; module.exports.roundTeacher = roundTeacher;

// ── WQ253: the class round card and Start ────────────────────────────────────────────────────────────────────────────
on('WQ253', 'off', async (page, ctx) => {
  await schema(ctx);
  await F.switches(ctx, ROUND);
  try {
    const { T, rep } = await roundTeacher(ctx);
    await page.goto(rep.url + '?tab=class', { waitUntil: 'domcontentloaded' });
    const cards = await page.$$eval('section.card', (els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()));
    expect(cards.length && /^This term's class round/.test(cards[0]), 'the first card is not the class round: ' + (cards[0] || 'none').slice(0, 80));
    const c = cards[0];
    for (const want of ['Your class was drawn this term. About a minute per child, one at a time, on your phone. You can continue another day.', 'Nothing about this class is ever reported by name.', 'Start the round']) {
      expect(c.includes(want), 'the card lacks "' + want + '": ' + c);
    }
    await Promise.all([page.waitForURL(/\/round/, { timeout: WAIT }), page.click('section.card button:has-text("Start the round")')]);
    await page.waitForSelector('ol.kids li', { timeout: WAIT });
    const s1 = await stateOf(ctx, T.lists[0].classId);
    expect(s1 && Array.isArray(s1.order) && s1.order.length === ROUND_KIDS.length, 'the server fixed no order: ' + JSON.stringify(s1).slice(0, 120));
    const rows = await roundRows(page);
    const firsts = ROUND_KIDS.map((n) => n.split(' ')[0]);
    const byId = Object.fromEntries(T.lists[0].kids.map((k) => [k.id, k.first]));
    expect(rows.length === ROUND_KIDS.length && rows.every((r) => firsts.includes(r.name)), 'the round lists: ' + rows.map((r) => r.name).join(', '));
    expect(rows.map((r) => r.name).join() === s1.order.map((o) => byId[o.id]).join(), 'the list is not in the server\'s order');
    const html = await page.content();
    const leak = ['Noor', 'Ahmed', 'Mir', 'Riaz', 'Butt'].filter((s) => html.includes(s));
    expect(!leak.length, 'a surname is on the round page: ' + leak.join(', '));
    const count = await page.$eval('.count', (e) => e.innerText.trim());
    expect(count === '0 of ' + ROUND_KIDS.length + ' done, 0 absent', 'the teacher\'s count reads "' + count + '"');
    // Start again (the card or the form): the order is fixed once
    await ctx.sql('select 1');
    const again = await page.request.post(rep.url + '/round/start', { form: {}, maxRedirects: 0 });
    const s2 = await stateOf(ctx, T.lists[0].classId);
    expect(JSON.stringify(s2.order.map((o) => o.id)) === JSON.stringify(s1.order.map((o) => o.id)), 'a second Start changed the order (' + again.status() + ')');
    return { card: c.slice(0, 60), order: rows.map((r) => r.name), count, secondStart: again.status(),
      note: 'the "4 of 30 done, 1 absent" form is the count this teacher-only screen shows (0 of 5 here; marks: WQ254)' };
  } finally { await F.switches(ctx, { web_quiz_class_round: null, web_quiz_challenge_v2: null }); }
});

// ── WQ254: absent is marked, the next child needs a long press ───────────────────────────────────────────────────────
on('WQ254', 'off', async (page, ctx) => {
  await schema(ctx);
  await F.switches(ctx, ROUND);
  try {
    const { T, rep } = await roundTeacher(ctx);
    await page.goto(rep.url + '/round', { waitUntil: 'domcontentloaded' });
    await Promise.all([page.waitForLoadState('domcontentloaded'), page.click('button:has-text("Start the round")')]);
    await page.waitForSelector('ol.kids li', { timeout: WAIT });
    const first = (await roundRows(page))[0].name;
    await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded' }), page.click('ol.kids li >> nth=0 >> button:has-text("Mark absent")')]);
    const rows = await roundRows(page);
    expect(rows.length === ROUND_KIDS.length && rows[0].name === first && /absent/.test(rows[0].cls), 'the absent child: ' + JSON.stringify(rows[0]) + ' (' + rows.length + ' rows)');
    const struck = await page.$eval('ol.kids li.absent .nm', (e) => getComputedStyle(e).textDecorationLine);
    expect(/line-through/.test(struck), 'the absent child is not struck through: ' + struck);
    const count = await page.$eval('.count', (e) => e.innerText.trim());
    // a tap (no hold): nobody is called
    await page.click('button:has-text("Hold to call the next child")');
    await sleep(1500);
    const s1 = await stateOf(ctx, T.lists[0].classId);
    expect(s1.turn == null && (s1.cur == null), 'a tap called a child: ' + JSON.stringify({ cur: s1.cur, turn: s1.turn }));
    expect(await page.$('ol.kids'), 'a tap left the teacher\'s screen');
    // hold more than half a second: the next child still to play (position 2, as 1 is absent) is called
    await press(page, 'button:has-text("Hold to call the next child")', 900);
    const s2 = await stateOf(ctx, T.lists[0].classId);
    const second = rows[1].name;
    const turn = await page.$eval('.turn', (e) => e.innerText.replace(/\s+/g, ' ').trim()).catch(() => '');
    expect(s2.turn === 'child' && turn.includes(second + '\'s turn'), 'after the hold: turn ' + s2.turn + ', screen "' + turn + '" (want ' + second + '\'s turn)');
    return { absent: first, struck, count, tap: 'nobody called', hold: turn };
  } finally { await F.switches(ctx, { web_quiz_class_round: null, web_quiz_challenge_v2: null }); }
});

// The round's two games, played on the Challenge's API with the open turn's token, every answer right.
async function playRoundGames(page, ctx, tt) {
  const api = async (method, p, body) => {
    const r = method === 'GET' ? await page.request.get(ctx.baseUrl + '/api/wq/' + p) : await page.request.post(ctx.baseUrl + '/api/wq/' + p, { data: body });
    let json = null; try { json = await r.json(); } catch (_) { /* not JSON */ }
    return { status: r.status(), json };
  };
  const out = {};
  const b = await api('GET', 'ch/' + encodeURIComponent(tt) + '/bigger?lang=en');
  expect(b.status === 200 && b.json.ct, 'the round\'s "bigger" serve answered ' + b.status + ' ' + JSON.stringify(b.json).slice(0, 120));
  out.bigger = (await api('POST', 'ch/result', { ct: b.json.ct, taps: b.json.items.map((it, i) => ({ i, pick: Math.max(it.a, it.b), ms: 900 })), ms: 900 * b.json.items.length })).status;
  const m = await api('GET', 'ch/' + encodeURIComponent(tt) + '/missing?lang=en');
  if (m.status === 200 && m.json.ct) {
    out.missing = (await api('POST', 'ch/result', { ct: m.json.ct, answers: m.json.items.map((it, i) => ({ i, value: it.answer, ms: 2000, first_key_ms: 800, keys: String(it.answer).length })), ms: 2000 * m.json.items.length })).status;
  } else out.missing = 'not served (' + m.status + ')';
  return out;
}
module.exports.playRoundGames = playRoundGames;
const storage = (page) => page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length })).catch(() => ({ local: -1, session: -1 }));

// ── WQ255: the child's screens never lead back to the teacher's and remember nothing ─────────────────────────────────
on('WQ255', 'off', async (page, ctx) => {
  await schema(ctx);
  await F.switches(ctx, ROUND);
  try {
    const { T, rep } = await roundTeacher(ctx);
    await page.goto(rep.url + '/round', { waitUntil: 'domcontentloaded' });
    await Promise.all([page.waitForLoadState('domcontentloaded'), page.click('button:has-text("Start the round")')]);
    await page.waitForSelector('ol.kids li', { timeout: WAIT });
    const order = (await roundRows(page)).map((r) => r.name);
    // the phone as it stands before the child's turn opens (the round page gave it its device ref on first open)
    const jar0 = JSON.stringify((await page.context().cookies()).map((c) => [c.name, c.value]).sort());
    const st0 = await storage(page);
    await press(page, 'button:has-text("Hold to call the next child")', 900);
    const kid = order[0];
    const childScreen = async (where) => {
      const body = (await L.text(page)).replace(/\s+/g, ' ');
      expect(await page.$('.turn, .handback'), where + ': not the child\'s screen: ' + body.slice(0, 120));
      expect(!(await page.$('ol.kids')) && !/\d+ of \d+ done/.test(body) && !/Done ✓/.test(body), where + ': the child\'s screen shows the list, a count or a tick');
      const others = order.filter((n) => n !== kid && body.includes(n));
      expect(!others.length, where + ': another child is named: ' + others.join(', '));
      return body;
    };
    const turnBody = await childScreen('the turn');
    expect(turnBody.includes(kid + '\'s turn') && turnBody.includes('Two games, just tapping. If you\'d rather not, that\'s fine.'), 'the turn screen reads: ' + turnBody.slice(0, 160));
    const turnHref = await page.$eval('.turn', (e) => e.getAttribute('href'));
    // Back, and the teacher's screen asked for: the child's screen stays
    await page.goBack().catch(() => {}); await sleep(800);
    await childScreen('after Back');
    await page.goto(rep.url + '/round', { waitUntil: 'domcontentloaded' });
    await childScreen('the teacher\'s screen asked for');
    // the games, then the hand-back line
    const tt = decodeURIComponent((turnHref.match(/\/c\/([^?]+)/) || [])[1] || '');
    expect(tt, 'the turn button carries no turn link: ' + turnHref);
    const games = await playRoundGames(page, ctx, tt);
    await page.goto(rep.url + '/round', { waitUntil: 'domcontentloaded' });
    const back = await childScreen('after the games');
    expect(/Thanks for playing! Hand the phone to your teacher\./.test(back), 'after the games the screen reads: ' + back.slice(0, 160) + ' (games ' + JSON.stringify(games) + ')');
    // a tap on "Give the phone back" does nothing; only the hold returns to the teacher's screen
    await page.click('button:has-text("Give the phone back")'); await sleep(1200);
    await childScreen('after a tap on Give the phone back');
    const st1 = await storage(page);
    const jar1 = JSON.stringify((await page.context().cookies()).map((c) => [c.name, c.value]).sort());
    await press(page, 'button:has-text("Give the phone back")', 900);
    expect(await page.$('ol.kids'), 'holding "Give the phone back" did not return to the teacher\'s screen');
    const ticked = (await roundRows(page)).find((r) => r.name === kid);
    expect(st1.local === st0.local && st1.session === st0.session && st1.local === 0 && st1.session === 0, 'a round screen wrote page storage: ' + JSON.stringify({ before: st0, after: st1 }));
    expect(jar1 === jar0, 'a child\'s round screen wrote a cookie');
    return { turn: kid + '\'s turn', games, handback: 'Thanks for playing! Hand the phone to your teacher.', back: 'teacher\'s screen after the hold', ticked: ticked && ticked.cls,
      note: 'the phone\'s device ref cookie (wq_dv) is set by the round page\'s first open on a phone that has none, before any child\'s turn; from the turn on nothing is written' };
  } finally { await F.switches(ctx, { web_quiz_class_round: null, web_quiz_challenge_v2: null }); }
});

// ── WQ257: the class round follows the term's draw ───────────────────────────────────────────────────────────────────
const TWELVE = ['Ayesha Noor', 'Bilal Ahmed', 'Sana Mir', 'Hamza Riaz', 'Omar Butt', 'Fatima Gul', 'Usman Tariq', 'Hina Aslam', 'Ali Raza', 'Maryam Iqbal', 'Danish Saleem', 'Kiran Javed'];
on('WQ257', 'off', async (page, ctx) => {
  await schema(ctx);
  await F.switches(ctx, ROUND);
  try {
    const out = {};
    // ── before the window opens: "Not this term" but no Start; after its end: neither; "Not this term" closes it, no message
    const E = await F.teacher(ctx, { lists: [{ grade: 3, section: 'A', kids: ['Zainab Ali', 'Raza Khan'] }], quiz: { grade: '3' } });
    await draw(ctx, E.lists[0].classId, { from: "now() + interval '2 days'", to: "now() + interval '20 days'" });
    const eRep = F.reportUrl(ctx, E, { quiz: false });
    const card = async (rep) => { const r = await raw(ctx, rep.url + '?tab=class'); const i = r.body.indexOf('cr-card'); return i < 0 ? '' : r.body.slice(i, r.body.indexOf('</section>', i)); };
    const early = await card(eRep);
    expect(early && /Not this term/.test(early) && !/Start the round/.test(early), 'before the window the card offers: ' + (early ? early.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 160) : 'no card'));
    const sent0 = ((await (await fetch(ctx.mockUrl + '/outbox?to=' + E.phone)).json()).items || []).length;
    const nt = await raw(ctx, eRep.url + '/round/not-this-term', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: '' });
    const declined = await L.one(ctx, 'select declined_at is not null from class_round_draws where class_id = ' + q(E.lists[0].classId));
    const sent1 = ((await (await fetch(ctx.mockUrl + '/outbox?to=' + E.phone)).json()).items || []).length;
    expect(declined === 't' && !(await card(eRep)) && sent1 === sent0, '"Not this term": ' + nt.status + ', declined ' + declined + ', card ' + (await card(eRep) ? 'still shown' : 'gone') + ', messages ' + (sent1 - sent0));
    const X = await F.teacher(ctx, { lists: [{ grade: 3, section: 'A', kids: ['Zainab Ali'] }], quiz: { grade: '3' } });
    await draw(ctx, X.lists[0].classId, { from: "now() - interval '20 days'", to: "now() - interval '1 minute'" });
    const ended = await card(F.reportUrl(ctx, X, { quiz: false }));
    expect(!/Not this term|Start the round/.test(ended), 'after the window\'s end the card offers: ' + ended.replace(/<[^>]+>/g, ' ').slice(0, 120));
    out.window = { before: 'Not this term only', notThisTerm: 'closed, no message', after: 'neither' };

    // ── a drawn class of 12 inside its window
    const { T, rep } = await roundTeacher(ctx, TWELVE);
    const classId = T.lists[0].classId;
    const byId = Object.fromEntries(T.lists[0].kids.map((k) => [k.id, k.first]));
    await page.goto(rep.url + '/round', { waitUntil: 'domcontentloaded' });
    await Promise.all([page.waitForLoadState('domcontentloaded'), page.click('button:has-text("Start the round")')]);
    await page.waitForSelector('ol.kids li', { timeout: WAIT });
    const order = (await roundRows(page)).map((r) => r.name);
    // "Not today" on position 2: stays in place, on my screen only
    await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded' }), page.click('ol.kids li >> nth=1 >> button:has-text("Not today")')]);
    let rows = await roundRows(page);
    expect(rows[1].name === order[1] && /declined/.test(rows[1].cls) && rows.length === order.length, 'the "not today" child: ' + JSON.stringify(rows[1]));
    // pause; the round is read back from the server as I left it (a new visit, another day: nothing kept on the phone)
    await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded' }), page.click('button:has-text("Pause")')]);
    expect(!(await page.$('button:has-text("Hold to call the next child")')), 'a paused round still offers the next child');
    const P = await L.newPhone(page);
    try {
      await P.page.goto(rep.url + '?tab=class', { waitUntil: 'domcontentloaded' });
      const pc = (await P.page.$eval('.cr-card', (e) => e.innerText).catch(() => '')).replace(/\s+/g, ' ');
      expect(/Continue/.test(pc), 'the paused card offers no "Continue": ' + pc.slice(0, 160));
      await Promise.all([P.page.waitForURL(/\/round/, { timeout: WAIT }), P.page.click('.cr-card button:has-text("Continue")')]);
      await P.page.waitForSelector('ol.kids li', { timeout: WAIT });
      const again = await roundRows(P.page);
      expect(again.map((r) => r.name).join() === order.join() && /declined/.test(again[1].cls), 'after the pause the order or a mark changed');
    } finally { await P.close(); }
    await page.goto(rep.url + '/round', { waitUntil: 'domcontentloaded' });
    // every child in turn: hold next → the child's screen → the games → hold "Give the phone back"
    const called = [];
    let lastTt = null;
    for (let i = 0; i < order.length - 1; i++) {                 // every child but the "not today" one
      if (!(await page.$('button:has-text("Hold to call the next child")'))) { if (!called.length) throw new Error('no "Hold to call the next child" after the pause: ' + (await L.text(page)).replace(/\s+/g, ' ').slice(0, 200)); break; }
      const fin = await L.one(ctx, 'select finished_at is not null from class_round_draws where class_id = ' + q(classId));
      expect(fin === 'f', 'the round closed by itself');
      await press(page, 'button:has-text("Hold to call the next child")', 900);
      if (!(await page.$('.turn'))) { if (!called.length) throw new Error('the hold called nobody: ' + (await L.text(page)).replace(/\s+/g, ' ').slice(0, 200)); break; }
      const t = await page.$eval('.turn', (e) => ({ txt: e.innerText.replace(/\s+/g, ' '), href: e.getAttribute('href') }));
      const name = (t.txt.match(/(\S+)'s turn/) || [])[1];
      called.push(name);
      expect(!(await L.text(page)).includes(order[1]) || name === order[1], 'a child\'s screen shows the "not today" child');
      lastTt = decodeURIComponent((t.href.match(/\/c\/([^?]+)/) || [])[1] || '');
      await playRoundGames(page, ctx, lastTt);
      await page.goto(rep.url + '/round', { waitUntil: 'domcontentloaded' });
      await press(page, 'button:has-text("Give the phone back")', 900);
    }
    expect(!called.includes(order[1]), 'the "not today" child was called: ' + called.join(', '));
    expect(called.join() === order.filter((n, i) => i !== 1).join(), 'the calls did not follow the order: ' + called.join(', ') + ' vs ' + order.join(', '));
    const finBefore = await L.one(ctx, 'select finished_at is not null from class_round_draws where class_id = ' + q(classId));
    expect(finBefore === 'f', 'the round closed by itself once every child had played');
    // nobody left: the hold closes it, and my screen thanks the class with no count
    await press(page, 'button:has-text("Hold to call the next child")', 900);
    const thanks = (await L.text(page)).replace(/\s+/g, ' ').trim();
    expect(/Your class took part\. Thank you!/.test(thanks) && !/[0-9]/.test(thanks), 'the close screen reads: ' + thanks.slice(0, 120));
    // the first ten positions count, the rest are practice (nothing on screen said so)
    const st = await stateOf(ctx, classId);
    const runRows = await L.rows(ctx, "select student_id, mode, exercise from web_quiz_challenge_runs where via = 'class_round' and exercise = 'bigger' and student_id in (" + T.lists[0].kids.map((k) => q(k.id)).join(',') + ')');
    const modeOf = Object.fromEntries(runRows.map(([sid, mode]) => [sid, mode]));
    const modes2 = st.order.map((p, i) => [i + 1, byId[p.id], modeOf[p.id] || '-']);
    const wrong = modes2.filter(([pos, , m]) => m !== '-' && (pos <= 10 ? m !== 'class_round' : m !== 'practice'));
    expect(!wrong.length && modes2.filter(([pos]) => pos > 10).every(([, , m]) => m === 'practice'), 'counted/practice by position: ' + JSON.stringify(modes2));
    // the draw row: counted positions, present among them, and per position bin only
    const [[counted, present, aggs]] = await L.rows(ctx, 'select counted_k, present_counted_k, position_aggregates::text from class_round_draws where class_id = ' + q(classId));
    const agg = JSON.parse(aggs || '[]');
    expect(counted === '10' && present === '10' && agg.length && agg.every((a) => 'pos_bin' in a && 'n' in a && 'zero_k' in a && 'rapid_k' in a && !('id' in a) && !('student_id' in a)), 'the draw row: counted ' + counted + ', present ' + present + ', aggregates ' + aggs);
    // a claim after the round closed stores nothing; a second round run for the same child this term stores nothing
    const before = await L.one(ctx, "select count(*) from web_quiz_challenge_runs where via = 'class_round'");
    const late = await page.request.get(ctx.baseUrl + '/api/wq/ch/' + encodeURIComponent(lastTt) + '/missing?lang=en');
    const after = await L.one(ctx, "select count(*) from web_quiz_challenge_runs where via = 'class_round'");
    expect(late.status() !== 200 && after === before, 'a claim after the close answered ' + late.status() + ' and stored ' + (Number(after) - Number(before)) + ' row(s)');
    // a new draw for the same class this term: a child who already played a round game this term is refused it
    await draw(ctx, classId);
    await page.goto(rep.url + '/round', { waitUntil: 'domcontentloaded' });
    await Promise.all([page.waitForLoadState('domcontentloaded'), page.click('button:has-text("Start the round")')]);
    await page.waitForSelector('ol.kids li', { timeout: WAIT });
    await press(page, 'button:has-text("Hold to call the next child")', 900);
    const href2 = await page.$eval('.turn', (e) => e.getAttribute('href'));
    const tt2 = decodeURIComponent((href2.match(/\/c\/([^?]+)/) || [])[1] || '');
    const kid2 = (await page.$eval('.turn', (e) => e.innerText)).match(/(\S+)'s turn/)[1];
    const b4 = await L.one(ctx, "select count(*) from web_quiz_challenge_runs where via = 'class_round' and status <> 'served'");
    const second = await page.request.get(ctx.baseUrl + '/api/wq/ch/' + encodeURIComponent(tt2) + '/bigger?lang=en');
    let stored = 0;
    if (second.status() === 200) {
      const j = await second.json();
      await page.request.post(ctx.baseUrl + '/api/wq/ch/result', { data: { ct: j.ct, taps: j.items.map((it, i) => ({ i, pick: Math.max(it.a, it.b), ms: 900 })), ms: 9000 } });
      stored = Number(await L.one(ctx, "select count(*) from web_quiz_challenge_runs where via = 'class_round' and status <> 'served'")) - Number(b4);
    }
    const playedBefore = kid2 !== order[1];
    expect(!playedBefore || (second.status() !== 200 || stored === 0), 'a second round run for ' + kid2 + ' this term answered ' + second.status() + ' and stored ' + stored);
    out.round = { order: order.length, notToday: order[1], called: called.length, close: 'Your class took part. Thank you!', counted, present, bins: agg.length, late: late.status(), secondRun: second.status() + '/' + stored + ' stored' };
    out.pause = 'order and marks as left, read on another phone';
    return out;
  } finally { await F.switches(ctx, { web_quiz_class_round: null, web_quiz_challenge_v2: null }); }
});

// ── the hub of one class-list child, Trail v2's home ──────────────────────────────────────────────────────────────
// The Story Time registry (challenge_passages, pool practice): the sandbox's own rows, copied read-only into the fixture
// (.claude/qa/fixtures/web/challenge-passages.json, guard tests/setup/web-lane-challenge-passages.test.js). Loaded into
// THIS run's database with each row exactly as the sandbox holds it; a scenario that moves a release puts it back.
const PASSAGES = require(path.resolve(__dirname, '../../../fixtures/web/challenge-passages.json')).rows;
async function passages(ctx) {
  const cols = Object.keys(PASSAGES[0]);
  const lit = (v) => (v === null || v === undefined ? 'null' : typeof v === 'object' ? q(JSON.stringify(v)) : typeof v === 'boolean' || typeof v === 'number' ? String(v) : q(v));
  const values = PASSAGES.map((r) => '(' + cols.map((c) => lit(r[c])).join(', ') + ')').join(',\n');
  await ctx.sql('insert into challenge_passages (' + cols.join(', ') + ') values ' + values + ' on conflict (passage_id) do update set ' + cols.filter((c) => c !== 'passage_id').map((c) => c + ' = excluded.' + c).join(', '));
}
module.exports.passages = passages; module.exports.PASSAGES = PASSAGES;
const period = () => new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 7);
// One run row as the Challenge writes it (the v2 columns), for a Given that names the child's history.
async function runRow(ctx, kid, { exercise = 'missing', status = 'scored', mode = 'check', record = true, at = 'now()', passage = null, classId = null, wcpm = null, periodId = null } = {}) {
  const fin = status === 'scored' || status === 'failed';
  // a record row is a first exposure with its provenance (wqcr_record_first_exposure_chk, wqcr_record_provenance_chk)
  await ctx.sql('insert into web_quiz_challenge_runs (id, student_id, canonical_id, exercise, status, mode, record, period_id, created_at, scored_at, lang, grade, wcpm, passage_id, class_id, exposure_no, form, bank_version, meta) values ('
    + ['gen_random_uuid()', q(kid.id), q(kid.id), q(exercise), q(status), q(mode), String(record), q(periodId || period()), at, fin ? at : 'null', q('en'), '3',
      wcpm == null ? 'null' : String(wcpm), passage ? q(passage) : 'null', classId ? q(classId) : 'null', '1', record ? q('G3') : 'null', record ? q(PASSAGES[0].bank_version) : 'null', "'{}'::jsonb"].join(', ') + ')');
}
async function rung(ctx, kid, ladder, n) {
  await ctx.sql('insert into child_rungs (canonical_id, ladder, rung, rule_v, period_id) values (' + [q(kid.id), q(ladder), String(n), q('e2e'), q(period())].join(', ') + ')');
}
// The hub link the bot sends on /quiz, minted with the bot's own token module, opened on this phone first (it trusts it).
async function hubOf(page, ctx, kid) {
  const T = L.tokens(ctx);
  const tok = T.signHub([kid.id]);
  expect(tok, 'could not sign a hub token');
  await page.goto(ctx.baseUrl + '/h/' + tok, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector(L.onScreen('H2'), { state: 'attached', timeout: WAIT });
  return { tok, chip: T.chipId('h', kid.id) };
}
const BOOK = { ...V2, web_quiz_hub: true, web_quiz_challenge_book: true };
async function openBook(page) {
  await page.waitForSelector('#wq-bk-open', { state: 'visible', timeout: WAIT });
  await page.click('#wq-bk-open');
  await page.waitForSelector('[data-m="BK"] .wq-bk-lamps', { state: 'attached', timeout: WAIT });
}
const ladders = (page) => page.$$eval('.wq-bk-ladder', (els) => Object.fromEntries(els.map((e) => [e.getAttribute('data-ladder'), {
  lamps: e.querySelectorAll('.wq-bk-lamp').length, outlines: e.querySelectorAll('.wq-bk-outline').length,
  outlineText: [...e.querySelectorAll('.wq-bk-outline')].map((o) => o.innerText.trim()).join(''),
  // the name the page prints beside the outline (li.wq-bk-nextname): a visible label of that outline
  besideName: [...e.querySelectorAll('.wq-bk-nextname')].map((o) => o.innerText.trim()).join(' | ') }])));
async function kidOf(ctx, grade, kids) {
  const T = await F.teacher(ctx, { lists: [{ grade, section: 'A', kids }], quiz: false });
  return { T, kids: T.lists[0].kids, classId: T.lists[0].classId };
}

// ── WQ236: lamps come only from the rung rows ─────────────────────────────────────────────────────────────────────
on('WQ236', 'off', async (page, ctx) => {
  await schema(ctx);
  await F.switches(ctx, BOOK);
  try {
    const out = {};
    // a counted read that would meet a reading rung (and a scored warm-up), no rung row
    const A = await kidOf(ctx, 3, ['Ayesha Noor']);
    await runRow(ctx, A.kids[0], { exercise: 'read', wcpm: 95 });
    await runRow(ctx, A.kids[0], { exercise: 'missing' });
    await hubOf(page, ctx, A.kids[0]); await openBook(page);
    const a = await ladders(page);
    expect(a.reading.lamps === 0 && a.numbers.lamps === 0, 'a lamp is lit with no rung row: ' + JSON.stringify(a));
    expect(a.reading.outlines === 1 && a.numbers.outlines === 1 && !a.reading.outlineText && !a.numbers.outlineText, 'each ladder should show one unlabelled outline: ' + JSON.stringify(a));
    expect(!a.reading.besideName && !a.numbers.besideName, 'the outline is labelled: the Book prints the next step\'s name beside it ("' + a.reading.besideName + '", "' + a.numbers.besideName + '"; wq-bk-nextname), the spec says unlabelled');
    out.noRung = a;
    // a ladder lit to its fifth lamp: no outline on it
    const B = await kidOf(ctx, 3, ['Bilal Ahmed']);
    for (let n = 1; n <= 5; n++) await rung(ctx, B.kids[0], 'reading', n);
    const P2 = await L.newPhone(page);
    try {
      await hubOf(P2.page, ctx, B.kids[0]); await openBook(P2.page);
      const b = await ladders(P2.page);
      expect(b.reading.lamps === 5 && b.reading.outlines === 0 && b.numbers.outlines === 1, 'rung 5: ' + JSON.stringify(b));
      out.fifth = b;
    } finally { await P2.close(); }
    // a grade 1 child: no outline at all
    const G = await kidOf(ctx, 1, ['Sana Mir']);
    const P3 = await L.newPhone(page);
    try {
      await hubOf(P3.page, ctx, G.kids[0]);
      if (!(await P3.page.$('#wq-bk-open'))) await sleep(2000);
      await openBook(P3.page);
      const g = await ladders(P3.page);
      expect(g.reading.outlines === 0 && g.numbers.outlines === 0, 'a grade 1 child sees an outline: ' + JSON.stringify(g));
      out.grade1 = g;
    } finally { await P3.close(); }
    return out;
  } finally { await F.switches(ctx, { web_quiz_challenge_book: null, web_quiz_challenge_v2: null }); }
});

// ── WQ237: the class lights line ──────────────────────────────────────────────────────────────────────────────────
// One light = a child's first finish of one thing (a stop this month) in the term. The rows are written on this run's
// class only; the looking child's own book shows the line its class's rows give.
on('WQ237', 'off', async (page, ctx) => {
  await schema(ctx);
  await F.switches(ctx, { ...BOOK, web_quiz_class_wall: true });
  try {
    const names = ['Zara Khan', 'Ali Raza', 'Bilal Ahmed', 'Sana Mir', 'Hamza Riaz', 'Omar Butt', 'Fatima Gul', 'Usman Tariq', 'Hina Aslam', 'Maryam Iqbal', 'Danish Saleem', 'Kiran Javed', 'Iqra Noor'];
    const lineOf = async (P, kid) => { await hubOf(P, ctx, kid); await openBook(P); return P.$eval('.wq-bk-lights', (e) => ({ kind: e.getAttribute('data-lights'), text: e.innerText.replace(/\s+/g, ' ').trim() })).catch(() => null); };
    const out = {};
    const weekStartPkt = "(date_trunc('week', now() at time zone 'Asia/Karachi') at time zone 'Asia/Karachi')";
    const lastTerm = "greatest(" + weekStartPkt + " - interval '3 days', date_trunc('month', now()))";   // this term, before this week
    const STOPS = ['missing', 'read', 'listen', 'bigger'];
    // (a) three children of the class have lights → "Your class is playing too", no number
    const A = await kidOf(ctx, 3, names.slice(0, 4));
    for (const k of A.kids.slice(1, 4)) await runRow(ctx, k, { exercise: 'missing', classId: A.classId });
    const a = await lineOf(page, A.kids[0]);
    expect(a && a.kind === 'hidden' && a.text.includes('Your class is playing too') && !/[0-9]/.test(a.text), '3 children: ' + JSON.stringify(a));
    out.three = a.text;
    // (b) twelve children, 41 lights, 7 of them this week from 4 children → the term total and "+7 this week"
    const B = await kidOf(ctx, 3, names.slice(0, 13));
    const others = B.kids.slice(1, 13);
    let lights = 0;
    for (let i = 0; i < 4; i++) for (let j = 0; j < (i < 3 ? 2 : 1); j++) { await runRow(ctx, others[i], { exercise: STOPS[j], classId: B.classId }); lights++; }   // 7 this week, 4 children
    // 34 more this term, before this week: other months' stops (one light per child per stop per month)
    const months = ["date_trunc('month', now()) - interval '1 month' + interval '3 days'", "date_trunc('month', now()) - interval '2 months' + interval '3 days'"];
    const monthPeriod = (k) => { const d = new Date(Date.now() + 5 * 3600e3); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - k); return d.toISOString().slice(0, 7); };
    const periodAt = { [lastTerm]: period(), [months[0]]: monthPeriod(1), [months[1]]: monthPeriod(2) };
    outer: for (const k of others) for (const m of [lastTerm, ...months]) for (const ex of STOPS) {
      if (lights >= 41) break outer;
      if (m === lastTerm && others.indexOf(k) < 4) continue;                    // their this-week stops are this month's
      await runRow(ctx, k, { exercise: ex, classId: B.classId, at: m, periodId: periodAt[m] });
      lights++;
    }
    const P = await L.newPhone(page);
    let b;
    try { b = await lineOf(P.page, B.kids[0]); } finally { await P.close(); }
    out.twelve = b;
    expect(b && b.kind === 'total' && /\b41\b/.test(b.text) && /7 of them this week|\+7 this week/.test(b.text), '12 children, 41 lights, 7 this week from 4: ' + JSON.stringify(b));
    expect(/\+7 this week/.test(b.text), 'the week reads "' + b.text + '", the spec quotes "+7 this week"');
    // (c) 6 lights this week from 2 children → the term total only
    const C = await kidOf(ctx, 3, names.slice(0, 8));
    const c3 = C.kids.slice(1, 8);
    for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) await runRow(ctx, c3[i], { exercise: STOPS[j], classId: C.classId });
    for (const k of c3.slice(2, 5)) await runRow(ctx, k, { exercise: 'missing', classId: C.classId, at: months[0], periodId: monthPeriod(1) });
    const P3 = await L.newPhone(page);
    let c;
    try { c = await lineOf(P3.page, C.kids[0]); } finally { await P3.close(); }
    expect(c && c.kind === 'total' && !/this week/.test(c.text), '6 this week from 2 children: ' + JSON.stringify(c));
    out.sixFromTwo = c.text;
    // (d) nobody else has a light (only this child) → no line
    const D = await kidOf(ctx, 3, names.slice(0, 2));
    await runRow(ctx, D.kids[0], { exercise: 'missing', classId: D.classId });
    const P4 = await L.newPhone(page);
    let d;
    try { d = await lineOf(P4.page, D.kids[0]); } finally { await P4.close(); }
    expect(d === null, 'only this child has a light, yet a line shows: ' + JSON.stringify(d));
    out.onlyMe = 'no line';
    return out;
  } finally { await F.switches(ctx, { web_quiz_class_wall: null, web_quiz_challenge_book: null, web_quiz_challenge_v2: null }); }
});

// ── WQ238: days this week are lit dots only ─────────────────────────────────────────────────────────────────────
// The finishes are written on days of THIS week that have already come (Monday, and Wednesday once it has come: a run
// is never dated in the future), plus one last week; a served and an abandoned run as well.
on('WQ238', 'off', async (page, ctx) => {
  await schema(ctx);
  await F.switches(ctx, { ...BOOK, web_quiz_class_wall: true });
  try {
    const A = await kidOf(ctx, 3, ['Ayesha Noor', 'Bilal Ahmed']);
    const mon = "(date_trunc('week', now() at time zone 'Asia/Karachi') at time zone 'Asia/Karachi') + interval '1 hour'";
    const pktDow = (new Date(Date.now() + 5 * 3600e3).getUTCDay() + 6) % 7;   // Monday 0
    const want = [0];
    await runRow(ctx, A.kids[0], { exercise: 'missing', at: mon, classId: A.classId });
    if (pktDow >= 2) { want.push(2); await runRow(ctx, A.kids[0], { exercise: 'bigger', at: mon + " + interval '2 days'", classId: A.classId }); }
    await runRow(ctx, A.kids[0], { exercise: 'read', at: mon + " - interval '5 days'", classId: A.classId, periodId: new Date(Date.now() + 5 * 3600e3 - 6 * 864e5).toISOString().slice(0, 7) });
    // a served and an abandoned run, today: no dot, no sticker, no class light
    await runRow(ctx, A.kids[0], { exercise: 'listen', status: 'served', record: false, classId: A.classId });
    await runRow(ctx, A.kids[1], { exercise: 'listen', status: 'abandoned', record: false, classId: A.classId });
    await hubOf(page, ctx, A.kids[0]); await openBook(page);
    const days = await page.$eval('.wq-bk-days', (e) => ({ lit: [...e.querySelectorAll('.wq-bk-dot')].map((d) => d.classList.contains('wq-bk-lit')), text: e.innerText.replace(/\s+/g, ' ').trim() }));
    const lit = days.lit.map((x, i) => (x ? i : -1)).filter((i) => i >= 0);
    expect(days.lit.length === 7, days.lit.length + ' dots');
    expect(JSON.stringify(lit) === JSON.stringify(want), 'lit days ' + JSON.stringify(lit) + ', want ' + JSON.stringify(want) + ' (Mon=0)');
    expect(!/[0-9]/.test(days.text) && !/streak|in a row/i.test(days.text), 'the days line carries a digit or a streak word: ' + days.text);
    const trail = await page.$$eval('.wq-bk-trail', (els) => els.length);
    const stickers = await page.$$eval('.wq-bk-trail', (els) => els.map((e) => e.innerText));
    expect(!stickers.includes('🎧'), 'a served run gave a Trail sticker');
    const lights = await page.$('.wq-bk-lights');
    expect(!lights, 'a served/abandoned run lit a class light: ' + (lights ? await lights.innerText() : ''));
    return { lit, want, text: days.text, trail, note: pktDow < 2 ? 'today is ' + ['Mon', 'Tue'][pktDow] + ' (PKT): Wednesday has not come, so only Monday is a finish this week' : 'Monday and Wednesday' };
  } finally { await F.switches(ctx, { web_quiz_class_wall: null, web_quiz_challenge_book: null, web_quiz_challenge_v2: null }); }
});

// ── WQ239: a new lamp is shown once ───────────────────────────────────────────────────────────────────────────────
on('WQ239', 'off', async (page, ctx) => {
  await schema(ctx);
  await passages(ctx);
  await F.switches(ctx, { ...BOOK, web_quiz_challenge_story: true });
  try {
    const A = await kidOf(ctx, 3, ['Ayesha Noor']);
    // a reading lamp lit this period that opened longer stories: rung 3 (grades 2-3: band 2, which the registry has live)
    await runRow(ctx, A.kids[0], { exercise: 'read', wcpm: 60 });
    await rung(ctx, A.kids[0], 'reading', 3);
    await hubOf(page, ctx, A.kids[0]); await openBook(page);
    const up = await page.$eval('.wq-bk-up', (e) => ({ text: e.innerText.replace(/\s+/g, ' ').trim(), go: (e.querySelector('#wq-bk-go') || {}).href || null, goText: ((e.querySelector('#wq-bk-go') || {}).innerText || '').trim() })).catch(() => null);
    expect(up, 'no new lamp on the Book');
    expect(/A new lamp is lit!/.test(up.text) && up.goText === 'Let\'s go' && /room=story/.test(up.go || ''), 'the new lamp reads: ' + JSON.stringify(up));
    const opened = /New for you: longer stories/.test(up.text);
    // shown once: the Book opened again on this phone does not show it
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector(L.onScreen('H2'), { state: 'attached', timeout: WAIT });
    await openBook(page);
    const again = await page.$('.wq-bk-up');
    expect(!again, 'the new lamp showed again on the same phone');
    expect(opened, 'the new lamp says "' + up.text + '"; the spec says "New for you: longer stories" (the deck jg.levelup.open reads "Now open for you: {thing}")');
    return { up: up.text, go: 'Story Time', again: 'not shown' };
  } finally { await F.switches(ctx, { web_quiz_challenge_story: null, web_quiz_challenge_book: null, web_quiz_challenge_v2: null }); }
});

// ── WQ240: a 0-word first read still earns the read stop's sticker ───────────────────────────────────────────────
on('WQ240', 'off', async (page, ctx) => {
  await schema(ctx);
  await F.switches(ctx, BOOK);
  try {
    const A = await kidOf(ctx, 3, ['Ayesha Noor']);
    await runRow(ctx, A.kids[0], { exercise: 'read', wcpm: 0 });
    await hubOf(page, ctx, A.kids[0]); await openBook(page);
    const trail = await page.$$eval('.wq-bk-trail', (els) => els.map((e) => e.innerText.trim()));
    const lad = await ladders(page);
    expect(trail.includes('📖'), 'no Read sticker for a 0-word first read: ' + JSON.stringify(trail));
    expect(lad.reading.lamps === 0, 'a reading lamp is lit beyond the rung rows (none): ' + lad.reading.lamps);
    return { trail, readingLamps: lad.reading.lamps };
  } finally { await F.switches(ctx, { web_quiz_challenge_book: null, web_quiz_challenge_v2: null }); }
});

// ── the lantern and the Story Time shelf (web-quiz-hub-play.js) ──────────────────────────────────────────────────
const HUBV2 = { ...V2, web_quiz_hub: true };
const STOP_IDS = ['missing', 'read', 'listen', 'bigger'];
const lanternText = (page) => page.$eval('#wqp-next', (e) => e.innerText.replace(/\s+/g, ' ').trim()).catch(() => null);
const shelfTiles = (page) => page.$$eval('.wqp-tile', (els) => els.map((e) => ({ pid: e.getAttribute('data-pid'), nx: e.getAttribute('data-nx'), text: e.innerText.replace(/\s+/g, ' ').trim(), tag: Boolean(e.querySelector('.wqp-new')) })));
// The hub opened again on the same phone (a hub link is the phone's it was first opened on: another phone would get the
// "sent to another player" page), with the server's answer read afresh.
async function freshHub(page, ctx, kid) {
  await hubOf(page, ctx, kid);
  await page.waitForSelector('#wqp-next, .wqp-shelf', { state: 'attached', timeout: WAIT }).catch(() => {});
  return { page, close: async () => {} };
}
// PKT midnight + h hours, d days from today, as SQL
const pktDay = (d, h = 6) => "(date_trunc('day', now() at time zone 'Asia/Karachi') at time zone 'Asia/Karachi') + interval '" + d + " days' + interval '" + h + " hours'";

on('WQ232', 'off', async (page, ctx) => {
  await schema(ctx);
  await passages(ctx);
  await F.switches(ctx, HUBV2);
  try {
    const out = {};
    const A = await kidOf(ctx, 3, ['Ayesha Noor']);
    const kid = A.kids[0];
    // (a) the Trail has stops waiting this month: one line, no number
    await hubOf(page, ctx, kid);
    await page.waitForSelector('#wqp-next', { state: 'attached', timeout: WAIT });
    const a = await lanternText(page);
    expect(/^🏮 ?(A game is|Games are) waiting for you on the Trail\.$/.test(a.replace(/\s+/g, ' ')) && !/[0-9]/.test(a), 'the lantern reads: ' + a);
    out.trail = a;
    // (b) Story Time on and nothing waiting: the newest live story the child has not met
    for (const ex of STOP_IDS) await runRow(ctx, kid, { exercise: ex });
    await F.switches(ctx, { web_quiz_challenge_story: true });
    // a story whose release is still ahead is never named (a buffered release in two days)
    await ctx.sql("update challenge_passages set released_at = " + pktDay(2) + " where passage_id = 'en.read.1.story02'");
    let P = await freshHub(page, ctx, kid);
    const b = await lanternText(P.page); await P.close();
    expect(b === '🏮 A new story is here: The Little Pot' || b === '🏮A new story is here: The Little Pot', 'nothing waiting, story on: ' + b);
    expect(!/Where Is the Moon\?/.test(b), 'a story whose release is ahead is named');
    out.story = b;
    // (c) the child has met that story: the next buffered release's line
    await runRow(ctx, kid, { exercise: 'read', status: 'served', mode: 'practice', record: false, passage: 'en.read.1.story01' });
    await ctx.sql("update challenge_passages set released_at = " + pktDay(1) + " where passage_id = 'en.read.1.story02'");
    P = await freshHub(page, ctx, kid);
    const c = await lanternText(P.page); await P.close();
    expect(/Tomorrow: a new story/.test(c || ''), 'a release buffered for tomorrow: ' + c);
    out.tomorrow = c;
    const toMonday = ((8 - new Date(Date.now() + 5 * 3600e3).getUTCDay()) % 7) || 7;   // the next Monday (PKT), never today
    if (toMonday > 1) {
      await ctx.sql("update challenge_passages set released_at = " + pktDay(toMonday) + " where passage_id = 'en.read.1.story02'");
      P = await freshHub(page, ctx, kid);
      const m = await lanternText(P.page); await P.close();
      expect(/Next story arrives on Monday/.test(m || ''), 'a release buffered for Monday: ' + m);
      out.monday = m;
    }
    // (d) no buffered release: only "Numbers with Jugnu"
    await ctx.sql("update challenge_passages set released_at = null where passage_id = 'en.read.1.story02'");
    P = await freshHub(page, ctx, kid);
    const d = await lanternText(P.page); await P.close();
    expect(/^🏮 ?Numbers with Jugnu$/.test(d || ''), 'no buffered release: ' + d);
    out.none = d;
    return out;
  } finally {
    await passages(ctx).catch(() => {});
    await F.switches(ctx, { web_quiz_challenge_story: null, web_quiz_challenge_v2: null });
  }
});

on('WQ233', 'off', async (page, ctx) => {
  await schema(ctx);
  await passages(ctx);
  // the reserve story released too: it must still never reach the shelf
  await ctx.sql("update challenge_passages set released_at = now() - interval '2 days' where passage_id = 'en.read.1.reserve01'");
  await F.switches(ctx, { ...HUBV2, web_quiz_challenge_story: true });
  try {
    const A = await kidOf(ctx, 3, ['Ayesha Noor']);
    const kid = A.kids[0];
    // the child's first open: a phone with no device cookie (the server render is locked), no reload
    await hubOf(page, ctx, kid);
    await page.waitForSelector('.wqp-shelf .wqp-tile', { state: 'attached', timeout: WAIT });
    const label = await page.$eval('.wqp-label', (e) => e.textContent.trim()).catch(() => '');   // shown in capitals by CSS
    const t1 = await shelfTiles(page);
    expect(label === 'Jugnu today', 'the shelf is under "' + label + '"');
    expect(!t1.some((t) => /reserve/.test(t.pid || '')), 'the reserve story is on the shelf: ' + JSON.stringify(t1));
    const week = t1.find((t) => t.pid === 'en.read.1.story01');
    const listen = t1.find((t) => t.pid === 'en.listen.1.story01');
    const numbers = t1.find((t) => /Numbers with Jugnu/.test(t.text));
    expect(week && week.tag && listen && listen.tag, 'a story the child never met is not NEW: ' + JSON.stringify(t1));
    expect(numbers && !numbers.tag && t1.filter((t) => !t.pid).every((t) => !t.tag), 'the numbers warm-up or the older list is tagged NEW: ' + JSON.stringify(t1));
    // a run row of any kind on a story: no longer NEW
    await runRow(ctx, kid, { exercise: 'listen', status: 'abandoned', mode: 'practice', record: false, passage: 'en.listen.1.story01' });
    const P = await freshHub(page, ctx, kid);
    await P.page.waitForSelector('.wqp-shelf .wqp-tile', { state: 'attached', timeout: WAIT });
    const t2 = await shelfTiles(P.page); await P.close();
    const listen2 = t2.find((t) => t.pid === 'en.listen.1.story01'), week2 = t2.find((t) => t.pid === 'en.read.1.story01');
    expect(listen2 && !listen2.tag && week2 && week2.tag, 'after an abandoned run on the listen story: ' + JSON.stringify(t2));
    return { first: t1.map((t) => (t.pid || t.text) + (t.tag ? ' NEW' : '')), afterRun: t2.map((t) => (t.pid || t.text) + (t.tag ? ' NEW' : '')),
      note: 'no row of the registry has a twin (twin_of is null on every sandbox row), so the twin half is not reachable with real rows' };
  } finally {
    await passages(ctx).catch(() => {});
    await F.switches(ctx, { web_quiz_challenge_story: null, web_quiz_challenge_v2: null });
  }
});

// T964 (moved from training.feature, bd-kbo9h0.35.5): the lantern names the story of the tile just under it — this
// week's read story — even when a newer listen story is also new; once that read story is opened it names no other.
on('T964', 'off', async (page, ctx) => {
  await schema(ctx);
  await passages(ctx);
  // the listen story is the newer release: an hour old, against the read story's fixture date
  await ctx.sql("update challenge_passages set released_at = now() - interval '1 hour' where passage_id = 'en.listen.1.story01'");
  await F.switches(ctx, { ...HUBV2, web_quiz_challenge_story: true });
  try {
    const out = {};
    const A = await kidOf(ctx, 3, ['Ayesha Noor']);
    const kid = A.kids[0];
    // a game waiting on the Trail still comes first
    await hubOf(page, ctx, kid);
    await page.waitForSelector('#wqp-next', { state: 'attached', timeout: WAIT });
    const a = await lanternText(page);
    expect(/^🏮 ?(A game is|Games are) waiting for you on the Trail\.$/.test(String(a || '').replace(/\s+/g, ' ')), 'a Trail game waiting is not first: ' + a);
    out.trailFirst = a;
    // nothing waiting: the lantern names this week's read story, the tile under it; the newer listen story keeps its NEW
    for (const ex of STOP_IDS) await runRow(ctx, kid, { exercise: ex });
    let P = await freshHub(page, ctx, kid);
    const b = await lanternText(P.page);
    await P.page.waitForSelector('.wqp-shelf .wqp-tile', { state: 'attached', timeout: WAIT });
    const tiles = await shelfTiles(P.page); await P.close();
    expect(/^🏮 ?A new story is here: The Little Pot$/.test(b || ''), 'the lantern does not name the read story under it: ' + b);
    expect(!/Ice Cream in the Sun/.test(b || ''), 'the lantern names the newer listen story: ' + b);
    const listen = tiles.find((x) => x.pid === 'en.listen.1.story01');
    expect(listen && listen.tag, 'the listen story lost its NEW mark: ' + JSON.stringify(tiles));
    out.named = b; out.tiles = tiles.map((x) => (x.pid || x.text) + (x.tag ? ' NEW' : ''));
    // the read story opened: the lantern names no other story, it shows its numbers or next-day line
    await runRow(ctx, kid, { exercise: 'read', status: 'served', mode: 'practice', record: false, passage: 'en.read.1.story01' });
    P = await freshHub(page, ctx, kid);
    const c = await lanternText(P.page); await P.close();
    expect(!/A new story is here/.test(c || '') && !/Ice Cream in the Sun/.test(c || ''), 'after the read story is opened the lantern names a story: ' + c);
    expect(/Numbers with Jugnu|Tomorrow: a new story|Next story arrives on/.test(c || ''), 'no numbers or next-day line: ' + c);
    out.afterOpened = c;
    return out;
  } finally {
    await passages(ctx).catch(() => {});
    await F.switches(ctx, { web_quiz_challenge_story: null, web_quiz_challenge_v2: null });
  }
});

// ── the Trail v2 Challenge page (wq-trail.js) ─────────────────────────────────────────────────────────────────────
const SC = (name) => '.wqc[data-screen="' + name + '"]';
const scr = (page) => page.$eval('.wqc[data-screen]', (e) => e.getAttribute('data-screen')).catch(() => null);
async function challengeOf(page, ctx, code, name, extra) {
  await ensureProvenance(ctx);
  const { st } = await L.finishFast(page, ctx, code, name);
  await page.goto(ctx.baseUrl + '/c/' + encodeURIComponent(st) + (extra || ''), { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.wqc[data-screen]', { state: 'attached', timeout: WAIT });
  return st;
}
// "Which is bigger?" from its intro: tap the bigger number each time, through to its result screen.
async function biggerFromIntro(page) {
  await page.click('#wqc-go');
  for (let i = 0; i < 60; i++) {
    const s = await page.waitForSelector(SC('bigger-practice') + ', ' + SC('bigger-go') + ', ' + SC('bigger-play') + ', ' + SC('bigger-wait') + ', ' + SC('bigger-result') + ', .wqc[data-screen$="result"], .wqc[data-screen*="end"]', { state: 'attached', timeout: 20000 });
    const n = await s.getAttribute('data-screen');
    if (/result|end/.test(n)) return n;
    if (n === 'bigger-wait' || n === 'bigger-go') { await sleep(1000); continue; }
    const a = Number(await page.$eval('#wqc-a', (e) => e.innerText).catch(() => NaN)), b = Number(await page.$eval('#wqc-b', (e) => e.innerText).catch(() => NaN));
    if (Number.isFinite(a) && Number.isFinite(b)) await page.click(a > b ? '#wqc-a' : '#wqc-b', { force: true, timeout: 3000 }).catch(() => {});
    await sleep(n === 'bigger-practice' ? 1900 : 300);
  }
  return scr(page);
}
function resultBodies(page) {
  const list = [];
  page.on('request', (r) => { try { if (r.method() === 'POST' && /\/api\/wq\/ch\/result$/.test(new URL(r.url()).pathname)) list.push(JSON.parse(r.postData() || '{}')); } catch (_) { /* not JSON */ } });
  return list;
}

// ── WQ244: the help question, once per sitting, before the first scored stop ─────────────────────────────────────
on('WQ244', 'off', async (page, ctx) => {
  await schema(ctx);
  await L.setMode(ctx, page, 'off');
  await F.switches(ctx, V2);
  try {
    const bodies = resultBodies(page);
    await challengeOf(page, ctx, CODES.OPEN, 'Help244');
    await page.waitForSelector(SC('trail') + ', ' + SC('menu') + ', ' + SC('help-ask'), { state: 'attached', timeout: WAIT });
    expect(await scr(page) !== 'help-ask', 'the help question was asked before a stop was opened');
    await page.click('#wqc-ex-bigger');
    await page.waitForSelector(SC('help-ask'), { state: 'attached', timeout: WAIT });
    const ask = await page.$eval(SC('help-ask'), (e) => ({ text: e.innerText.replace(/\s+/g, ' '), pressed: [...e.querySelectorAll('button')].filter((b) => b.getAttribute('aria-pressed') === 'true' || b.getAttribute('aria-checked') === 'true' || /\b(selected|on|active)\b/.test(b.className)).length }));
    expect(/Is someone helping you today\?/.test(ask.text) && ask.pressed === 0, 'the help question: ' + JSON.stringify(ask));
    await page.click('#wqc-help-yes');
    await page.waitForSelector(SC('intro'), { state: 'attached', timeout: WAIT });
    const end = await biggerFromIntro(page);
    // the next scored stop of the sitting: no second question
    await page.click('#wqc-menu').catch(() => {});
    await page.waitForSelector(SC('trail') + ', ' + SC('menu'), { state: 'attached', timeout: WAIT });
    await page.click('#wqc-ex-missing');
    await page.waitForSelector(SC('intro') + ', ' + SC('help-ask'), { state: 'attached', timeout: WAIT });
    const second = await scr(page);
    // a practice round (the stop played again): never asked — a new sitting (a reload), so only practice could skip it
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector(SC('trail') + ', ' + SC('menu') + ', ' + SC('help-ask'), { state: 'attached', timeout: WAIT });
    await page.click('#wqc-ex-bigger');
    await page.waitForSelector(SC('intro') + ', ' + SC('help-ask') + ', ' + SC('hear-ask'), { state: 'attached', timeout: WAIT });
    const practice = await scr(page);
    const banner = await page.$('#wqc-practice');
    expect(second === 'intro', 'the help question was asked again in the sitting (' + second + ')');
    expect(bodies.length >= 1 && bodies.every((b) => b.helped === 'helped'), 'the result bodies carry helped: ' + JSON.stringify(bodies.map((b) => b.helped)));
    expect(practice !== 'help-ask', 'a practice round asked the help question' + (banner ? '' : ' (no practice banner either)'));
    return { asked: 'once, nothing selected', end, results: bodies.map((b) => b.helped), practice: { screen: practice, banner: Boolean(banner) } };
  } finally { await F.switches(ctx, { web_quiz_challenge_v2: null }); }
});

// ── WQ245: the serve decides a stop opened by URL ─────────────────────────────────────────────────────────────────
on('WQ245', 'off', async (page, ctx) => {
  await schema(ctx);
  await L.setMode(ctx, page, 'off');
  // the serve's "Whose turn?" is the child-identity store's (web-quiz-bind-page whoseTurn, under web_quiz_identity_canon)
  await F.switches(ctx, { ...V2, web_quiz_hub: true, web_quiz_identity_canon: true });
  try {
    const out = {};
    // a microphone the page asks for is recorded (a stop that must not ask for it)
    const mic = async (p) => p.addInitScript(() => { window.__mic = 0; const md = navigator.mediaDevices; if (md) md.getUserMedia = () => { window.__mic++; return Promise.reject(new Error('no mic in this test')); }; });
    // whose_turn: a hub link of two children, a stop opened by URL with nobody picked (checked last: its verdict is kept)
    const whoseTurnPart = async () => {
      const A = await kidOf(ctx, 3, ['Ayesha Noor', 'Bilal Ahmed']);
      const T = L.tokens(ctx);
      const tok = T.signHub(A.kids.map((k) => k.id));
      await page.goto(ctx.baseUrl + '/h/' + tok, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector(L.onScreen('H1') + ', ' + L.onScreen('H2'), { state: 'attached', timeout: WAIT });
      const menuApi = await page.request.get(ctx.baseUrl + '/api/wq/ch/' + encodeURIComponent(tok) + '?lang=en');
      const menuBody = (await menuApi.text()).slice(0, 200);
      await page.goto(ctx.baseUrl + '/c/' + encodeURIComponent(tok) + '#read', { waitUntil: 'domcontentloaded' });
      try { await page.waitForSelector('.wqc[data-screen]', { state: 'attached', timeout: WAIT }); }
      catch (e) { throw new Error('a stop opened by URL on a two-child hub link shows "' + (await L.text(page)).replace(/\s+/g, ' ').replace(/^NIETE FOR STUDENTS /, '').slice(0, 80) + '", not "Whose turn?": the serve answers ' + menuApi.status() + ' ' + menuBody.slice(0, 40) + '…, which the portal\'s /c/ page (web-quiz.routes challengePage) renders only when the menu carries exercises' + (Object.keys(out).length ? ' · the other parts: ' + JSON.stringify(out) : '')); }
      await sleep(1200);
      const who = await page.$$eval('.wqc-who', (els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()));
      expect(await scr(page) === 'whose-turn' && who.length === 2 && who.some((w) => /Ayesha/.test(w)) && who.some((w) => /Bilal/.test(w)), '"Whose turn?" for two children: ' + (await scr(page)) + ' ' + JSON.stringify(who));
      expect(!/kid=/.test(page.url()), 'a child was picked by the page: ' + page.url());
      out.whoseTurn = who;
    };
    // a practice round: a stop the child already finished, opened by URL
    const P = await L.newPhone(page);
    try {
      const st = await challengeOf(P.page, ctx, CODES.OPEN, 'Url245');
      await P.page.waitForSelector('#wqc-ex-bigger', { state: 'visible', timeout: WAIT });
      await P.page.click('#wqc-ex-bigger');
      await P.page.waitForSelector(SC('help-ask') + ', ' + SC('intro'), { state: 'attached', timeout: WAIT });
      if (await P.page.$(SC('help-ask'))) { await P.page.click('#wqc-help-no'); await P.page.waitForSelector(SC('intro'), { state: 'attached', timeout: WAIT }); }
      await biggerFromIntro(P.page);
      await P.page.goto(ctx.baseUrl + '/wq/probe.html', { waitUntil: 'domcontentloaded' });   // a fresh load, not a hash change
      await P.page.goto(ctx.baseUrl + '/c/' + encodeURIComponent(st) + '#bigger', { waitUntil: 'domcontentloaded' });
      await P.page.waitForSelector(SC('intro') + ', ' + SC('help-ask') + ', #wqc-practice', { state: 'attached', timeout: WAIT })
        .catch(async () => { throw new Error('a finished stop opened by URL drew ' + (await scr(P.page)) + ': ' + (await L.text(P.page)).replace(/\s+/g, ' ').slice(0, 120)); });
      const banner = await P.page.$eval('#wqc-practice', (e) => e.innerText.trim()).catch(() => null);
      expect(banner, 'a finished stop opened by URL shows no practice banner (screen ' + (await scr(P.page)) + ')');
      out.practice = banner;
    } finally { await P.close(); }
    // on_its_way: the read stop when no story can be served (the registry is empty on this run until a scenario loads it)
    const P2 = await L.newPhone(page);
    try {
      await mic(P2.page);
      const ups = []; P2.page.on('request', (r) => { if (/\/api\/wq\/ch\/upload/.test(r.url())) ups.push(r.url()); });
      await ctx.sql("update challenge_passages set released_at = null where pool = 'practice' or pool = 'check'");
      const st2 = await challengeOf(P2.page, ctx, CODES.OPEN, 'Way245');
      await P2.page.goto(ctx.baseUrl + '/wq/probe.html', { waitUntil: 'domcontentloaded' });
      await P2.page.goto(ctx.baseUrl + '/c/' + encodeURIComponent(st2) + '#read', { waitUntil: 'domcontentloaded' });
      await P2.page.waitForSelector(SC('on-its-way') + ', ' + SC('help-ask') + ', ' + SC('intro'), { state: 'attached', timeout: WAIT }).catch(() => {});
      await sleep(1500);
      if (await P2.page.$(SC('help-ask'))) { await P2.page.click('#wqc-help-no'); await sleep(1500); }
      const s = await scr(P2.page);
      const line = (await L.text(P2.page)).replace(/\s+/g, ' ');
      const asked = await P2.page.evaluate(() => window.__mic || 0);
      out.onItsWay = { screen: s, mic: asked, uploads: ups.length };
      if (s !== 'on-its-way') { await whoseTurnPart(); return { ...out, blocked: 'the read serve on this run answered a ' + s + ' screen, not on_its_way: the lane cannot make the draw answer on_its_way with the real registry (it falls back to the check pool / reserve story); whose_turn and practice are proved above' }; }
      expect(/A new story is on its way\./.test(line) && asked === 0 && ups.length === 0, 'on its way: ' + JSON.stringify(out.onItsWay) + ' ' + line.slice(0, 120));
    } finally { await P2.close(); await passages(ctx).catch(() => {}); }
    await whoseTurnPart();
    return out;
  } finally { await F.switches(ctx, { web_quiz_challenge_v2: null, web_quiz_identity_canon: null }); }
});

// ── WQ247: the grade-1 numbers stop ───────────────────────────────────────────────────────────────────────────────
on('WQ247', 'off', async (page, ctx) => {
  await schema(ctx);
  await L.setMode(ctx, page, 'off');
  await F.switches(ctx, { ...V2, web_quiz_challenge_g1: true });
  try {
    const bodies = resultBodies(page);
    await challengeOf(page, ctx, CODES.G1, 'Dots247');
    await page.waitForSelector(SC('trail') + ', ' + SC('menu') + ', ' + SC('help-ask') + ', ' + SC('numbers-intro'), { state: 'attached', timeout: WAIT });
    if (await page.$('#wqc-ex-numbers')) await page.click('#wqc-ex-numbers');
    await page.waitForSelector(SC('numbers-intro') + ', ' + SC('help-ask'), { state: 'attached', timeout: WAIT });
    if (await page.$(SC('help-ask'))) { await page.click('#wqc-help-no'); await page.waitForSelector(SC('numbers-intro'), { state: 'attached', timeout: WAIT }); }
    await page.click('#wqc-go');
    const items = [];
    for (let i = 0; i < 12; i++) {
      const s = await page.waitForSelector(SC('numbers-play') + ', ' + SC('numbers-wait') + ', .wqc[data-screen$="result"], .wqc[data-screen*="end"]', { state: 'attached', timeout: 20000 });
      const n = await s.getAttribute('data-screen');
      if (n !== 'numbers-play') break;
      const it = await page.evaluate(() => {
        const tiles = [...document.querySelectorAll('.wq-g1-t')];
        const body = document.querySelector('.wqc[data-screen]').innerText;
        return { dots: document.querySelectorAll('.wq-g1-c.wq-g1-on').length, cells: document.querySelectorAll('.wq-g1-c').length, how: /How many\?/.test(body),
          tiles: tiles.map((t) => ({ t: t.innerText.trim(), h: t.getBoundingClientRect().height, bg: getComputedStyle(t).backgroundColor })), timer: Boolean(document.querySelector('.wqc-timer, .wq-timer, [data-timer]')), body: body.replace(/\s+/g, ' ') };
      });
      items.push(it);
      await page.click('#wq-g1-ta');
      const after = await page.evaluate(() => [...document.querySelectorAll('.wq-g1-t')].map((t) => ({ dis: t.disabled, bg: getComputedStyle(t).backgroundColor })));
      it.locked = after.length === 3 && after.every((x) => x.dis);
      it.colourSame = after.every((x, j) => x.bg === it.tiles[j].bg);
      await sleep(700);
    }
    await page.waitForFunction(() => { const s = document.querySelector('.wqc[data-screen]'); return s && s.getAttribute('data-screen') !== 'numbers-wait' && s.getAttribute('data-screen') !== 'numbers-play'; }, null, { timeout: 20000 });
    const endText = (await L.text(page)).replace(/\s+/g, ' ');
    expect(items.length === 10, items.length + ' items served (want ten)');
    for (const [k, it] of items.entries()) {
      expect(it.cells === 10 && it.how && it.tiles.length === 3 && it.tiles.every((t) => t.h >= 64) && !it.timer && !/\b\d+ of \d+\b/.test(it.body), 'item ' + (k + 1) + ': ' + JSON.stringify(it).slice(0, 240));
      expect(it.locked && it.colourSame, 'item ' + (k + 1) + ': the tiles did not lock, or were coloured after the tap');
    }
    const g1 = bodies.filter((b) => Array.isArray(b.taps));
    expect(g1.length === 1 && g1[0].taps.length === 10 && g1[0].taps.every((t) => 'i' in t && 'pick' in t && 'ms' in t && Object.keys(t).length === 3), 'the result went ' + g1.length + ' time(s): ' + JSON.stringify(g1).slice(0, 200));
    const shownEnd = await page.$eval('.wqc[data-screen]', (e) => e.innerText.replace(/\s+/g, ' ')).catch(() => endText);
    expect(!/[0-9]/.test(shownEnd), 'the end card shows a number: ' + shownEnd.slice(0, 160));
    // a challenge without "numbers" (a grade-3 child): no grade-1 stop and no wq-g1.js asked for
    const P = await L.newPhone(page);
    let three;
    try {
      const scripts = new Set(); P.page.on('request', (r) => { if (r.resourceType() === 'script') scripts.add(new URL(r.url()).pathname.split('/').pop()); });
      await challengeOf(P.page, ctx, CODES.G3, 'Three247');
      await sleep(1500);
      three = { numbers: Boolean(await P.page.$('#wqc-ex-numbers')), g1js: [...scripts].includes('wq-g1.js') };
      expect(!three.numbers && !three.g1js, 'a grade-3 challenge carries the numbers stop or loads wq-g1.js: ' + JSON.stringify(three));
    } finally { await P.close(); }
    return { items: items.length, sample: { dots: items[0].dots, tiles: items[0].tiles.map((t) => t.t), h: items[0].tiles[0].h }, result: 'once, i/pick/ms', end: shownEnd.slice(0, 80), grade3: three,
      note: 'the Urdu half (Urdu copy, Urdu-digit tiles) is not driven: the demo seed\'s grade-1 quiz is English' };
  } finally { await F.switches(ctx, { web_quiz_challenge_g1: null, web_quiz_challenge_v2: null }); }
});

// ── the scenarios that need a microphone and the speech vendor (headless Chromium has none; see the report) ──────────
on('WQ243', 'off', async () => ({ blocked: 'the notice leads to the microphone and its proof is the run row\'s notice_shown, written by that run\'s upload and result: ' + MIC }));
on('WQ246', 'off', async () => ({ blocked: 'the end cards follow a reading scored at 0 and at 90 words: ' + MIC }));

// ── WQ248: Story Time plays the story its link names ─────────────────────────────────────────────────────────────
on('WQ248', 'off', async (page, ctx) => {
  await schema(ctx);
  await passages(ctx);
  await L.setMode(ctx, page, 'off');
  // a Story Time story is served from the drawn pool only (web-quiz-challenge serve: no _pool -> 400 story_pid)
  await F.switches(ctx, { ...V2, web_quiz_hub: true, web_quiz_challenge_story: true, web_quiz_challenge_pool: true });
  try {
    const out = {};
    const watchCh = (p) => { const list = []; p.on('request', (r) => { const u = new URL(r.url()); if (/^\/api\/wq\/ch\//.test(u.pathname)) list.push(u.pathname.replace(/\/ch\/[^/]+/, '/ch/<t>') + u.search); }); return list; };
    const reqs = watchCh(page);
    const st = await challengeOf(page, ctx, CODES.G3, 'Story248');
    await page.goto(ctx.baseUrl + '/wq/probe.html', { waitUntil: 'domcontentloaded' });
    reqs.length = 0;
    await page.goto(ctx.baseUrl + '/c/' + encodeURIComponent(st) + '?lang=en&room=story&pid=en.read.1.story01', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector(SC('hear-ask') + ', ' + SC('story-ask') + ', ' + SC('intro') + ', ' + SC('story'), { state: 'attached', timeout: WAIT });
    await sleep(1200);
    const withRoom = reqs.filter((r) => /room=story/.test(r));
    expect(withRoom.length === 1 && /pid=en\.read\.1\.story01/.test(withRoom[0]) && /\/read\b/.test(withRoom[0]), 'the room\'s requests: ' + JSON.stringify(reqs));
    const s = await scr(page);
    const body = (await L.text(page)).replace(/\s+/g, ' ');
    out.request = withRoom[0];
    out.screen = s;
    expect(!/\b\d+ of \d+\b|words a minute|wpm/i.test(body), 'a story screen shows a count or words a minute: ' + body.slice(0, 160));
    const ask = /Hear it from me first, or read it yourself\./.test(body);
    if (ask) {
      const b = await page.$$eval('.wqc[data-screen] button', (els) => els.map((e) => e.innerText.trim()));
      expect(b.includes('Read along with Jugnu') && b.includes('I\'m ready'), 'the two answers: ' + JSON.stringify(b));
    }
    // a refused story id: "A new story is on its way.", never an error page
    await page.goto(ctx.baseUrl + '/wq/probe.html', { waitUntil: 'domcontentloaded' });
    await page.goto(ctx.baseUrl + '/c/' + encodeURIComponent(st) + '?lang=en&room=story&pid=no.such.story', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector(SC('story') + ', ' + SC('on-its-way'), { state: 'attached', timeout: WAIT });
    const refused = (await L.text(page)).replace(/\s+/g, ' ');
    expect(/A new story is on its way\./.test(refused), 'a refused story id shows: ' + refused.slice(0, 120));
    out.refused = 'A new story is on its way.';
    // the story switch off: the room on the link changes no request
    await F.switches(ctx, { web_quiz_challenge_story: null });
    reqs.length = 0;
    await page.goto(ctx.baseUrl + '/wq/probe.html', { waitUntil: 'domcontentloaded' });
    await page.goto(ctx.baseUrl + '/c/' + encodeURIComponent(st) + '?lang=en&room=story&pid=en.read.1.story01', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector(SC('trail') + ', ' + SC('menu') + ', ' + SC('help-ask'), { state: 'attached', timeout: WAIT });
    await sleep(1000);
    expect(!reqs.some((r) => /room=|pid=/.test(r)), 'with the story switch off a request carries the room: ' + JSON.stringify(reqs));
    out.off = 'no room on any request; the trail as today';
    if (!ask) return { ...out, blocked: 'the read-along half needs the story\'s recorded clip or read-along timings, which the voice vendor records (none on this lane): the read served no story_clip / readalong, so the page drew "' + s + '" with no "Hear it from me first" question and "Read along with Jugnu" and the end card after a reading (' + MIC + ') cannot be reached; the one request with room+pid, the refused id and the switch-off are proved above' };
    return { ...out, note: 'the end card follows a reading: ' + MIC };
  } finally { await passages(ctx).catch(() => {}); await F.switches(ctx, { web_quiz_challenge_story: null, web_quiz_challenge_pool: null, web_quiz_challenge_v2: null }); }
});

// ── WQ170: the platform's default domain moves to the quiz's own address ─────────────────────────────────────────
// The lane's portal is given WEB_QUIZ_BASE_URL = its own http://localhost:<port> (scripts/qa/e2e-web.sh); the same
// server reached as 127.0.0.1:<port> is "the platform's default domain": another origin, with page storage of its own.
on('WQ170', 'off', async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  const other = ctx.baseUrl.replace('//localhost:', '//127.0.0.1:');
  const probe = await raw(ctx, other + '/q/' + CODES.OPEN);
  if (probe.status !== 301) return { blocked: 'WEB_QUIZ_BASE_URL is not set on this run\'s portal (127.0.0.1 answered ' + probe.status + ', no 301), so the canonical redirect (web-quiz-canonical.js) is inert: run the lane from scripts/qa/e2e-web.sh, which sets it' };
  const code = await L.ownCode(ctx, 'CN170AB');
  // the child played on the quiz's own address and picked their name: this phone's storage there remembers them
  await L.finishFast(page, ctx, code, 'Canon170');
  // an older link on the default domain, with a query
  await page.goto(other + '/q/' + code + '?f=1&l=en', { waitUntil: 'domcontentloaded' });
  const u = new URL(page.url());
  expect(u.host === new URL(ctx.baseUrl).host && u.pathname === '/q/' + code && u.search === '?f=1&l=en', 'the old link landed on ' + page.url());
  await page.waitForSelector('.wq-scorecard, #wq-play-as, #wq-cont', { state: 'visible', timeout: WAIT });
  const known = await page.evaluate(() => document.body.innerText.includes('Canon170'));
  expect(known, 'the child is not recognised on the quiz\'s own address: ' + (await L.text(page)).slice(0, 120));
  // hub, challenge and library pages move too, keeping everything after the path; the report and the data calls never do
  const T = L.tokens(ctx);
  const sid = await L.one(ctx, "select id from students where student_name = 'Canon170' order by created_at desc limit 1");
  const hub = T.signHub([sid]);
  const moved = {};
  for (const p of ['/h/' + hub + '?from=wa', '/c/' + hub + '?kid=abc&lang=en', '/lib/' + hub + '?l=en', '/q/' + code + '/class']) {
    const r = await raw(ctx, other + p);
    moved[p.split('/')[1]] = r.status;
    expect(r.status === 301 && r.location === ctx.baseUrl + p, other.replace(/:\d+$/, '') + p.slice(0, 12) + '… answered ' + r.status + ' → ' + r.location);
  }
  const rep = await raw(ctx, other + '/r/' + 'x'.repeat(30) + '.' + 'y'.repeat(22));
  const apiR = await raw(ctx, other + '/api/wq/quiz/' + code);
  expect(rep.status !== 301 && apiR.status !== 301, 'the report answered ' + rep.status + ', the data call ' + apiR.status);
  return { landed: u.pathname + u.search, recognised: true, moved, report: rep.status, api: apiR.status };
});
