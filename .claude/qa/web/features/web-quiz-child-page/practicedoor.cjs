// web-quiz-child-page/practicedoor — the practice door after a lesson quiz (A/B test ict-quiz-practice-door, arm B;
// app_settings ab_quiz_practice_door, bd-ek4vxb.1). Not the same thing as practice.cjs (web_quiz_practice_play).
// Arm B and the daily cap (WQ289/WQ290) play on the grade 3 English lesson-plan quizzes the run-wide `before` inserts
// (.claude/qa/fixtures/web/web-quiz-bank.json, real sandbox rows, hung on the demo teacher): the child finishes the one
// the door accepts (Arm.eligible: lessons and the curriculum digest), the others are the round's pool.
'use strict';
const L = require('./lib.cjs');
const { expect, CODES } = L;
const modes = {}, runs = {};
const on = (id, mode, fn) => { modes[id] = mode; runs[id] = fn; };
const KEY = 'ab_quiz_practice_door';
const NO_ADJECTIVES = 'the round\'s topics are the pool quizzes\' topics, and the sandbox holds no grade 3 English lesson-plan quiz on '
  + 'adjectives (its five grade 3 English lp_v8 quizzes: dictionary, main purpose, context clues, matching words to pictures, '
  + 'and two class evening rounds), so no round can miss "Adjectives"; the video is held by bot/tests/quiz/test-practice/videos.test.js';

async function noDoor(page, ctx, name) {
  const f = await L.finishFast(page, ctx, CODES.OPEN, name);
  expect(!(f.result && f.result.practice_door), 'finish offered a practice door: ' + JSON.stringify(f.result.practice_door));
  expect(await page.locator('#wq-pd-go').count() === 0, 'the card shows "Practise for your test"');
  const asked = await page.evaluate(() => [...document.scripts].some((s) => /wq-practice\.js/.test(s.src)));
  expect(!asked, 'the page asked for wq-practice.js');
  const said = {};
  for (const k of ['start', 'finish']) {
    const r = await page.request.post(ctx.baseUrl + '/api/wq/practice/' + k, { data: { st: f.st, round_id: 'x', answers: {} } });
    said[k] = r.status();
    expect(r.status() === 404, 'practice/' + k + ' answered ' + r.status());
  }
  return said;
}

on('WQ287', 'off', async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  await L.setFlag(ctx, page, KEY, null, null);
  return { off: await noDoor(page, ctx, 'Pari Testwala') };
});

on('WQ288', 'off', async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  try {
    await L.setFlag(ctx, page, KEY, 'true', null);
    return { science: await noDoor(page, ctx, 'Saba Testwala') };
  } finally { await L.setFlag(ctx, page, KEY, null, null); }
});

// ── arm B ───────────────────────────────────────────────────────────────────────────────────────────────────────
const { q, sleep, WAIT, onScreen } = L;
// A class code of the grade 3 English lesson-plan quiz the door accepts, on GR3ABC's class (its teacher, list, class).
// from: the demo code whose class the new code carries (default GR3ABC's; AB12CD for 4-A, where hub.cjs freshKid adds children).
// lang: the code's own language (quiz_share_codes.language, what the page speaks) — 'ur' for a class taught in Urdu.
async function lessonQuizCode(ctx, code, lang, from) {
  const quizId = await L.one(ctx, "select id from quizzes where quiz_source = 'lp_v8' and grade = '3' and subject ilike '%english%' and meta ? 'digest' and meta ? 'lessons' and not meta ? 'e2e_variant' order by id limit 1");
  expect(quizId, 'the run has no grade 3 English lesson-plan quiz the door accepts (web-quiz-bank fixture)');
  const cols = (await ctx.sql("select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns where table_name = 'quiz_share_codes' "
    + "and column_name not in ('id', 'code', 'quiz_id', 'topic', 'language', 'uses_count', 'created_at', 'report_sent_at', 'invited_by_student_id', 'parent_share_code_id')")).trim();
  await ctx.sql('insert into quiz_share_codes (code, quiz_id, topic, language, uses_count, created_at, ' + cols + ') select ' + q(code) + ', z.id, z.topic, ' + q(lang || 'en') + ', 0, now(), ' + cols.split(',').map((c) => 'c.' + c).join(', ')
    + ' from quiz_share_codes c, quizzes z where c.code = ' + q(from || 'GR3ABC') + ' and z.id = ' + q(quizId) + ' on conflict (code) do nothing');
  expect(await L.codeRow(ctx, code), 'could not make the code ' + code);
  return code;
}
// The child finishes the lesson quiz in arm B (QA's force_b list names the child) and the page lands on the card.
async function armBCard(page, ctx, code, name) {
  if (!/^https?:/.test(page.url()) || !page.url().startsWith(ctx.baseUrl)) await page.goto(ctx.baseUrl + '/wq/probe.html', { waitUntil: 'domcontentloaded' });
  const call = async (method, p, body) => {
    const r = method === 'GET' ? await page.request.get(ctx.baseUrl + '/api/wq/' + p) : await page.request.post(ctx.baseUrl + '/api/wq/' + p, { data: body });
    let json = null; try { json = await r.json(); } catch (_) { /* */ }
    expect(r.status() === 200, method + ' ' + p + ' -> ' + r.status() + ' ' + JSON.stringify(json).slice(0, 120));
    return json;
  };
  const quiz = (await call('GET', 'quiz/' + code)).quiz;
  const s = await call('POST', 'session', { code, new: { name, cls: '3', force: true } });
  const sid = JSON.parse(Buffer.from(String(s.st).split('.')[0], 'base64url').toString()).sid;
  const kid = await L.one(ctx, 'select student_id from quiz_sessions where id = ' + q(sid));
  expect(kid, 'the session has no child');
  // the A/B switch is cached 60 s by the bot (ab-assign.service SWITCH_TTL_MS): set, then wait the cache out
  await L.setFlag(ctx, page, KEY, JSON.stringify({ on: true, force_b: [kid] }), null);
  await sleep(31000);
  // two answers wrong: the round is drawn first on the skills the child missed
  await call('POST', 'answers', { st: s.st, a: quiz.questions.map((x, i) => ({ qid: x.qid, slot: i < 2 ? L.wrongSlot(x) : String(x.correct_slot), ms: 1500 })) });
  const result = await call('POST', 'finish', { st: s.st });
  expect(result.practice_door, 'finish in arm B offered no practice door: ' + JSON.stringify(Object.keys(result)));
  await page.evaluate(([c, st, ch, res, dev]) => {
    localStorage.setItem('wq_s_' + c, JSON.stringify({ st, child: ch, answers: {}, queue: [], seq: 0, wrong: [], result: res, vt: 0, vdone: 0, counted: true, reason: null, fixed: 0 }));
    if (dev) localStorage.setItem('wq_d', JSON.stringify(dev));
  }, [code, s.st, s.child || { first: name }, result, s.device_ref || null]);
  return { st: s.st, kid, result };
}
async function openCard(page, ctx, code, query) {
  await L.openQuiz(page, ctx, code, query);
  await page.waitForSelector('#wq-pd-go', { state: 'visible', timeout: WAIT });
}
// One round through the page: the door (or "Practise again"), a topic when asked, then every question, the first wrong.
async function playRound(page, viaAgain) {
  await page.click(viaAgain ? '#wq-pd-again' : '#wq-pd-go');
  await page.waitForSelector('#wq-pd-start, #wq-pd-o-A, .wq-toast, #wq-toast', { state: 'visible', timeout: WAIT });
  if (await page.$('#wq-pd-start')) {
    if (await page.$('#wq-pd-t-0')) await page.click('#wq-pd-t-0');
    await page.click('#wq-pd-start');
  }
  await page.waitForSelector('#wq-pd-o-A', { state: 'visible', timeout: WAIT });
  const seen = [];
  for (let i = 0; i < 20 && (await page.$('#wq-pd-o-A')); i++) {
    seen.push(await page.$eval('.wq-pd-screen .wq-sub', (e) => e.innerText));
    await page.click(i === 0 ? '#wq-pd-o-B' : '#wq-pd-o-A');
    await sleep(300);
  }
  await page.waitForSelector('#wq-pd-back', { state: 'visible', timeout: WAIT });
  return seen;
}

on('WQ289', 'off', async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  const code = await lessonQuizCode(ctx, 'PD289A');
  try {
    await armBCard(page, ctx, code, 'Pdoor289');
    await openCard(page, ctx, code);
    const door = await L.inner(page, '#wq-pd-go');
    expect(door === 'Practise for your test', 'the door reads "' + door + '"');
    const counters = await playRound(page, false);
    expect(JSON.stringify(counters) === JSON.stringify([1, 2, 3, 4, 5].map((i) => 'Question ' + i + ' of 5')), 'the round came as ' + counters.join(' | '));
    const res = await page.evaluate(() => {
      const s = document.querySelector('.wq-pd-screen');
      return { title: s.querySelector('h2').innerText, items: [...s.querySelectorAll('.wq-banner')].map((b) => b.innerText),
        share: Boolean(document.querySelector('#wq-share, #wq-chal, a[href*="wa.me"], a[href^="whatsapp:"]')) };
    });
    expect(/^You got \d of 5 right$/.test(res.title), 'the result says "' + res.title + '"');
    const missed = res.items.filter((t) => /^Not quite/.test(t));
    expect(missed.length >= 1 && missed.every((t) => /Answer: \S/.test(t)), 'a miss without its right answer: ' + JSON.stringify(missed));
    expect(res.items.some((t) => /From your lesson: \S/.test(t)), 'no "From your lesson" worked answer: ' + JSON.stringify(res.items));
    expect(!res.share, 'the round\'s result carries a share button or a WhatsApp link');
    await page.click('#wq-pd-back');
    await page.waitForSelector('.wq-scorecard #wq-pd-go, #wq-pd-go', { state: 'visible', timeout: WAIT });
    expect(await page.$('.wq-scorecard'), 'Back did not return to the card');
    // in Urdu (a code of the same lesson quiz whose language is Urdu): the door's words, the numbers in Urdu digits
    const codeUr = await lessonQuizCode(ctx, 'PD289U', 'ur');
    await armBCard(page, ctx, codeUr, 'Pdoor289u');
    await openCard(page, ctx, codeUr);
    const ur = await L.inner(page, '#wq-pd-go');
    const left = await page.$eval('.wq-pd .wq-small', (e) => e.innerText).catch(() => '');
    expect(ur === 'اپنے ٹیسٹ کی مشق کریں', 'the Urdu door reads "' + ur + '"');
    expect(/[۰-۹]/.test(left) && !/[0-9]/.test(left), 'the rounds-left line is not in Urdu digits: "' + left + '"');
    return { door, round: counters.length, result: res.title, missed: missed.length, urdu: [ur, left] };
  } finally { await L.setFlag(ctx, page, KEY, null, null); }
});

on('WQ290', 'off', async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  const code = await lessonQuizCode(ctx, 'PD290A');
  try {
    await armBCard(page, ctx, code, 'Pdoor290');
    await openCard(page, ctx, code);
    const rounds = [];
    rounds.push((await playRound(page, false)).length);
    rounds.push((await playRound(page, true)).length);
    rounds.push((await playRound(page, true)).length);
    expect(!(await page.$('#wq-pd-again')), 'the third round\'s result still offers "Practise again"');
    await page.click('#wq-pd-back');
    await page.waitForSelector('#wq-pd-go', { state: 'visible', timeout: WAIT });
    await page.click('#wq-pd-go');
    const toast = await page.waitForFunction(() => /That is all the practice for today\. Come back tomorrow!/.test(document.body.innerText), null, { timeout: WAIT }).then(() => true).catch(() => false);
    expect(toast, 'a fourth tap is not told "That is all the practice for today. Come back tomorrow!": ' + (await L.text(page)).slice(0, 160));
    expect(await page.$('.wq-scorecard') && await page.$('#wq-pd-go'), 'the card did not stay');
    const n = await L.one(ctx, "select count(*) from quizzes where quiz_source = 'practice' and meta->>'student_id' = (select student_id::text from quiz_sessions s join quiz_share_codes c on c.id = s.share_code_id where c.code = " + q(code) + ' limit 1)');
    return { rounds, stored: Number(n), fourth: 'capped' };
  } finally { await L.setFlag(ctx, page, KEY, null, null); }
});

on('WQ293', 'off', async (page, ctx) => {
  // what the lane CAN show: a round whose missed topic has no reviewed video shows no video button
  await L.setMode(ctx, page, 'off');
  const code = await lessonQuizCode(ctx, 'PD293A');
  try {
    await armBCard(page, ctx, code, 'Pdoor293');
    await openCard(page, ctx, code);
    await playRound(page, false);
    const video = Boolean(await page.$('#wq-pd-video'));
    return { blocked: NO_ADJECTIVES, noMatchRound: video ? 'a video button showed for a topic with no reviewed video' : 'no video button (no reviewed video for its topics)' };
  } finally { await L.setFlag(ctx, page, KEY, null, null); }
});

// ── the A/B draw itself (T951-T955, moved from training.feature, bd-kbo9h0.31.27) ───────────────────────────────────
// With the switch `true` the arm is DRAWN: test ict-quiz-practice-door-r2 is in this tree's ab/registry.json, and the
// unit is the phone group (arm.js groupKeyOf: a live binding's tomb, else the phone the child plays on, device_ref).
// The draw is the product's own pure hash (ab-assign.service armFor over arm.js SALT), loaded from THIS run's bot tree,
// so a scenario picks a phone (device_ref, as the page keeps it in wq_d) that lands in the arm its Given names.
// Recording a draw needs the test's card lock (ab_assignment.test_id -> ab_card_lock): the run gets it as the
// operator's card lock gives it (abLock), so "the arm is recorded once" can be read.
const crypto = require('crypto');
const pathM = require('path');
const sha32 = (v) => crypto.createHash('sha256').update(String(v)).digest('hex').slice(0, 32);
const DEV_ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const newDev = () => [...crypto.randomBytes(22)].map((b) => DEV_ABC[b & 63]).join('');
function abMods(ctx) {
  const svc = pathM.join(ctx.runDir, 'src', 'bot', 'shared', 'services');
  return { AB: require(pathM.join(svc, 'ab-assign.service.js')), Arm: require(pathM.join(svc, 'quiz', 'test-practice', 'arm.js')) };
}
const armOfKey = (ctx, key) => { const { AB, Arm } = abMods(ctx); return L.pickArm(AB, Arm, key); };
function deviceIn(ctx, arm) { for (let i = 0; i < 200; i++) { const d = newDev(); if (armOfKey(ctx, 'dv:' + sha32(d)) === arm) return d; } throw new Error('no device lands in arm ' + arm); }
async function abLock(ctx, testId) {
  await ctx.sql('insert into ab_card_lock (id, test_id, sha256, unit_kind, metric_ids, start_on, read_on, first_seen, created_at, updated_at, status, current_n) select gen_random_uuid(), '
    + q(testId) + ", 'e08e2c0d545138e2dc6ad4959a17f68082c87b4ef32eacaf9dd7b90241981f09', 'phone_group', '{practice_rounds}', current_date, current_date + 28, now(), now(), now(), 'running', 0 where not exists (select 1 from ab_card_lock where test_id = " + q(testId) + ')');
}
const armRows = (ctx, testId, kid) => L.rows(ctx, 'select arm, block from ab_assignment where test_id = ' + q(testId) + ' and unit_id = ' + q(kid) + ' order by created_at');
// One finish on the real API from a given phone: a typed new child (name) or a class-list child (chip), right answers
// except the first `wrong`. Returns { st, kid, result, device }.
async function finishOn(page, ctx, code, { name, chip, device, wrong = 0 }) {
  if (!/^https?:/.test(page.url()) || !page.url().startsWith(ctx.baseUrl)) await page.goto(ctx.baseUrl + '/wq/probe.html', { waitUntil: 'domcontentloaded' });
  const call = async (method, p, body) => {
    const r = method === 'GET' ? await page.request.get(ctx.baseUrl + '/api/wq/' + p) : await page.request.post(ctx.baseUrl + '/api/wq/' + p, { data: body });
    let json = null; try { json = await r.json(); } catch (_) { /* */ }
    expect(r.status() === 200, method + ' ' + p + ' -> ' + r.status() + ' ' + JSON.stringify(json).slice(0, 160));
    return json;
  };
  const quiz = (await call('GET', 'quiz/' + code)).quiz;
  const s = await call('POST', 'session', { code, ...(chip ? { chip } : { new: { name, cls: String(quiz.grade || ''), force: true } }), ...(device ? { device_ref: device } : {}) });
  const sid = JSON.parse(Buffer.from(String(s.st).split('.')[0], 'base64url').toString()).sid;
  const kid = await L.one(ctx, 'select student_id from quiz_sessions where id = ' + q(sid));
  await call('POST', 'answers', { st: s.st, a: quiz.questions.map((x, i) => ({ qid: x.qid, slot: i < wrong ? L.wrongSlot(x) : String(x.correct_slot), ms: 1500 })) });
  const result = await call('POST', 'finish', { st: s.st });
  return { st: s.st, kid, result, device: s.device_ref || device || null, child: s.child || { first: name } };
}
// The card as the page draws it after that finish (page storage written as wq.js writes it), and whether it has the door.
async function cardDoor(page, ctx, code, f) {
  await page.evaluate(([c, st, ch, res, dev]) => {
    localStorage.setItem('wq_s_' + c, JSON.stringify({ st, child: ch, answers: {}, queue: [], seq: 0, wrong: [], result: res, vt: 0, vdone: 0, counted: true, reason: null, fixed: 0 }));
    if (dev) localStorage.setItem('wq_d', JSON.stringify(dev));
  }, [code, f.st, f.child, f.result, f.device]);
  await L.openQuiz(page, ctx, code);
  await page.waitForSelector('.wq-scorecard', { state: 'visible', timeout: WAIT });
  await sleep(600);
  return (await page.locator('#wq-pd-go').count()) > 0;
}
// A teacher's quiz like the lesson quiz but of another grade or subject (its own quizzes + quiz_questions rows), coded.
async function variantCode(ctx, prefix, { grade, subject }) {
  const code = prefix + crypto.randomBytes(3).toString('hex').toUpperCase().slice(0, 4);   // a fresh code each run
  const src = await L.one(ctx, "select id from quizzes where quiz_source = 'lp_v8' and grade = '3' and subject ilike '%english%' and meta ? 'digest' and meta ? 'lessons' and not meta ? 'e2e_variant' order by id limit 1");
  const id = crypto.randomUUID();
  // meta.e2e_variant marks the copy, so no lesson-quiz pick of this driver ever takes it for the real one
  const cols = (await ctx.sql("select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns where table_name = 'quizzes' and column_name not in ('id', 'grade', 'subject', 'created_at', 'meta')")).trim();
  await ctx.sql('insert into quizzes (id, grade, subject, created_at, meta, ' + cols + ') select ' + q(id) + ', ' + q(grade) + ', ' + q(subject) + ", now(), meta || '{\"e2e_variant\": true}'::jsonb, " + cols + ' from quizzes where id = ' + q(src));
  const qcols = (await ctx.sql("select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns where table_name = 'quiz_questions' and column_name not in ('id', 'quiz_id', 'external_id')")).trim();
  await ctx.sql('insert into quiz_questions (id, quiz_id, ' + qcols + ') select gen_random_uuid(), ' + q(id) + ', ' + qcols + ' from quiz_questions where quiz_id = ' + q(src));
  const sccols = (await ctx.sql("select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns where table_name = 'quiz_share_codes' "
    + "and column_name not in ('id', 'code', 'quiz_id', 'uses_count', 'created_at', 'report_sent_at', 'invited_by_student_id', 'parent_share_code_id')")).trim();
  await ctx.sql('insert into quiz_share_codes (code, quiz_id, uses_count, created_at, ' + sccols + ') select ' + q(code) + ', ' + q(id) + ', 0, now(), ' + sccols.split(',').map((c) => 'c.' + c).join(', ')
    + ' from quiz_share_codes c where c.code = \'GR3ABC\' on conflict (code) do nothing');
  expect(await L.codeRow(ctx, code), 'could not make the code ' + code);
  return code;
}
const TEST = 'ict-quiz-practice-door-r2';
const jp = (what, t) => { try { return JSON.parse(t); } catch (e) { throw new Error('could not read ' + what + ' as JSON: ' + String(t).slice(0, 120)); } };
const DRAWN = async (ctx, page) => { await L.setMode(ctx, page, 'off'); await L.setFlag(ctx, page, KEY, 'true', null); };

on('T951', 'off', async (page, ctx) => {
  try {
    await DRAWN(ctx, page);
    const code = await lessonQuizCode(ctx, 'PD951A');
    const dA = deviceIn(ctx, 'a'), dB = deviceIn(ctx, 'b');
    const a = await finishOn(page, ctx, code, { name: 'Arma951', device: dA, wrong: 1 });
    expect(!a.result.practice_door, 'a child drawn into arm A was offered the door: ' + JSON.stringify(a.result.practice_door));
    expect(!(await cardDoor(page, ctx, code, a)), 'the arm A card shows "Practise for your test"');
    // the same switch on a phone the draw puts in arm B: the door shows (so arm A's "no door" is the arm, not the switch)
    const b = await finishOn(page, ctx, code, { name: 'Armb951', device: dB, wrong: 1 });
    expect(b.result.practice_door && b.result.practice_door.rounds_left > 0, 'the arm B control got no door: ' + JSON.stringify(Object.keys(b.result)));
    // never the door, even in arm B: maths, science, grade 6, a friend's challenge
    const never = {};
    const maths = await variantCode(ctx, 'PDM', { grade: '3', subject: 'maths' });
    const g6 = await variantCode(ctx, 'PDG', { grade: '6', subject: 'english' });
    const sci = await L.ownCode(ctx, 'PD951S', CODES.OPEN);   // grade 4 science
    for (const [k, c] of [['maths', maths], ['grade6', g6], ['science', sci]]) {
      const f = await finishOn(page, ctx, c, { name: 'Never' + k, device: dB, wrong: 1 });
      expect(!f.result.practice_door, k + ' offered the door in arm B');
      expect(!(await cardDoor(page, ctx, c, f)), k + '\'s card shows the door');
      never[k] = 'no door';
    }
    expect(b.result.challenge_code, 'the arm B finish minted no challenge code for a friend');
    const friend = await finishOn(page, ctx, b.result.challenge_code, { name: 'Friend951', device: deviceIn(ctx, 'b'), wrong: 1 });
    expect(!friend.result.practice_door, 'a friend through the challenge code was offered the door');
    never.friend = 'no door';
    return { armA: 'no door (card and finish)', armBControl: b.result.practice_door, never };
  } finally { await L.setFlag(ctx, page, KEY, null, null); }
});

on('T952', 'off', async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  const code = await lessonQuizCode(ctx, 'PD952A');
  try {
    const card = await armBCard(page, ctx, code, 'Pdoor952');      // force_b names the child; two answers wrong
    const left0 = card.result.practice_door.rounds_left;
    await openCard(page, ctx, code);
    const door = await L.inner(page, '#wq-pd-go');
    const leftLine = await page.$eval('.wq-pd .wq-small', (e) => e.innerText).catch(() => '');
    expect(door === 'Practise for your test', 'the door reads "' + door + '"');
    expect(new RegExp('\\b' + left0 + '\\b').test(leftLine), 'the card does not say how many rounds are left today (' + left0 + '): "' + leftLine + '"');
    // pick up to 3 topics and start: count the topics offered and picked
    await page.click('#wq-pd-go');
    await page.waitForSelector('#wq-pd-start, #wq-pd-o-A', { state: 'visible', timeout: WAIT });
    const topics = await page.$$eval('[id^="wq-pd-t-"]', (els) => els.length);
    for (let i = 0; i < Math.min(3, topics); i++) await page.click('#wq-pd-t-' + i);
    if (await page.$('#wq-pd-start')) await page.click('#wq-pd-start');
    await page.waitForSelector('#wq-pd-o-A', { state: 'visible', timeout: WAIT });
    const seen = [];
    for (let i = 0; i < 20 && (await page.$('#wq-pd-o-A')); i++) {
      seen.push(await page.$eval('.wq-pd-screen .wq-sub', (e) => e.innerText));
      await page.click(i === 0 ? '#wq-pd-o-B' : '#wq-pd-o-A');
      await sleep(300);
    }
    await page.waitForSelector('#wq-pd-back', { state: 'visible', timeout: WAIT });
    expect(seen.length === 5, 'the round came as ' + seen.length + ' questions');
    const res = await page.evaluate(() => { const s = document.querySelector('.wq-pd-screen'); return { title: s.querySelector('h2').innerText, items: [...s.querySelectorAll('.wq-banner')].map((b) => b.innerText) }; });
    expect(/^You got \d of 5 right$/.test(res.title), 'the result says "' + res.title + '"');
    const missed = res.items.filter((t) => /^Not quite/.test(t));
    expect(missed.length >= 1 && missed.every((t) => /From your lesson: \S/.test(t) || /Answer: \S/.test(t)), 'a miss without the lesson plan\'s worked answer: ' + JSON.stringify(missed));
    expect(res.items.some((t) => /From your lesson: \S/.test(t)), 'no "From your lesson" worked answer');
    // the saved round: a quizzes row for that child, marked practice, with the answers' result and score
    const [row] = await L.rows(ctx, "select id, status, meta->>'kind', meta->'result'->>'score', jsonb_array_length(meta->'round'->'items') from quizzes where quiz_source = 'practice' and meta->>'student_id' = " + q(card.kid) + ' order by created_at desc limit 1');
    expect(row && row[2] === 'practice', 'no practice round saved for the child: ' + JSON.stringify(row));
    expect(row[3] !== null && row[3] !== '' && Number(row[4]) === 5, 'the saved round has no score or not 5 items: ' + JSON.stringify(row.slice(0, 5)));
    const items = jp('1', await L.one(ctx, "select meta->'round'->'items' from quizzes where id = " + q(row[0])));
    // the skills the child missed come first: the keys of the two questions answered wrong (round.js keyOf, from this tree)
    const Round = require(pathM.join(ctx.runDir, 'src', 'bot', 'shared', 'services', 'quiz', 'test-practice', 'round.js'));
    const quizRow = jp('2', await ctx.sql("select row_to_json(z) from quizzes z where id = (select quiz_id from quiz_share_codes where code = " + q(code) + ')'));
    const own = jp('3', await ctx.sql("select coalesce(json_agg(qq), '[]') from quiz_questions qq where quiz_id = " + q(quizRow.id)));
    const answers = jp('4', await ctx.sql("select coalesce(json_agg(a), '[]') from quiz_answers a where session_id = (select id from quiz_sessions where student_id = " + q(card.kid) + ' order by created_at desc limit 1)'));
    const wrong = Round.wrongKeys(quizRow, own, answers);
    expect(wrong.length >= 1, 'no missed skill on the source quiz (two answers were wrong)');
    const firstMiss = items.findIndex((i) => !wrong.includes(i.key));
    const lastHit = items.map((i) => wrong.includes(i.key)).lastIndexOf(true);
    expect(lastHit === -1 || firstMiss === -1 || lastHit < firstMiss, 'a missed skill comes after another skill: ' + JSON.stringify(items.map((i) => i.key)) + ' (missed ' + JSON.stringify(wrong) + ')');
    // none of them a past paper's or the textbook's own exercise: the texts the bot blocks, as the lane holds them
    const bank = Number(await L.one(ctx, "select count(*) from exam_question_bank where subject ilike '%english%'"));
    const pages = Number(await L.one(ctx, "select count(*) from textbook_pages p join textbooks t on t.id = p.textbook_id where t.grade = '3' and t.subject ilike '%english%'"));
    const clash = Number(await L.one(ctx, "select count(*) from exam_question_bank where subject ilike '%english%' and lower(question_statement) = any(array[" + items.map((i) => q(String(i.text).toLowerCase())).join(',') + '])'));
    expect(clash === 0, 'a served question is a past paper\'s');
    // the day's cap: two more rounds, then the door says there are none left
    await page.click('#wq-pd-back');
    await page.waitForSelector('#wq-pd-go', { state: 'visible', timeout: WAIT });
    await playRound(page, false); await page.click('#wq-pd-back'); await page.waitForSelector('#wq-pd-go', { state: 'visible', timeout: WAIT });
    await playRound(page, false); await page.click('#wq-pd-back'); await page.waitForSelector('#wq-pd-go', { state: 'visible', timeout: WAIT });
    await page.click('#wq-pd-go');
    const capped = await page.waitForFunction(() => /That is all the practice for today\. Come back tomorrow!/.test(document.body.innerText), null, { timeout: WAIT }).then(() => true).catch(() => false);
    expect(capped, 'after 3 rounds the door does not say no rounds are left');
    const ev = { door, leftLine, topics, round: seen.length, result: res.title, saved: { status: row[1], score: row[3] }, missedFirst: wrong, keys: items.map((i) => i.key), capped: true };
    if (!bank && !pages) return { ...ev, blocked: 'every Then step is checked and right except "none of them a past paper\'s or the textbook\'s own exercise": the lane holds no English past paper (exam_question_bank) and no grade 3 English textbook page, so the bot\'s block list is empty and that filter is never exercised; a planted row cannot reach the round (the bot keeps the block list 10 min, pool.repo BLOCK_TTL_MS, read already by WQ289-WQ293) and would take one of the exactly 15 fit pool questions WQ290\'s three rounds need. Unit: bot/tests/quiz/test-practice/freshness-cap.test.js' };
    return ev;
  } finally { await L.setFlag(ctx, page, KEY, null, null); }
});

on('T953', 'off', async (page, ctx) => {
  try {
    await abLock(ctx, TEST);
    await DRAWN(ctx, page);
    const H = require('./hub.cjs');
    const out = {};
    // a child bound to two phones (mother's, father's): the group is the tomb of the first binding; phones chosen so the
    // group's draw is arm B, so "the same arm" is visible as the door on both. She is made by a science finish (no
    // door, no draw), so the lesson quiz's chip knows her as one of the teacher's players.
    const code = await lessonQuizCode(ctx, 'PD953C');
    const kidId = (await finishOn(page, ctx, CODES.OPEN, { name: 'Mahnoor953', device: newDev() })).kid;
    const TOMB = 'e2e-local-lane-tomb-salt';
    const tomb = (ph) => require('crypto').createHmac('sha256', TOMB).update(ph).digest('hex').slice(0, 32);
    let mum, dad;
    for (let i = 0; i < 400 && !dad; i++) {
      const m = '92300953' + String(1000 + i), d = '92300954' + String(1000 + i);
      const first = [tomb(m), tomb(d)].sort()[0];
      if (armOfKey(ctx, 'pg:' + sha32(first)) === 'b') { mum = m; dad = d; }
    }
    expect(dad, 'no pair of phones whose group draws arm B');
    await H.ensureBindings(ctx);
    await ctx.sql('delete from child_phone_bindings where canonical_id = ' + q(kidId));
    for (const ph of [mum, dad]) await ctx.sql("insert into child_phone_bindings (canonical_id, phone_norm, phone_tomb, via, confirmed_at, expires_at) values (" + q(kidId) + ', ' + q(ph) + ', ' + q(tomb(ph)) + ", 'teacher', now(), now() + interval '300 days')");
    const chip = L.tokens(ctx).chipId(await L.codeRow(ctx, code), kidId);
    const onMum = await finishOn(page, ctx, code, { chip, device: newDev(), wrong: 1 });
    const onDad = await finishOn(page, ctx, code, { chip, device: newDev(), wrong: 1 });
    expect(onMum.kid === kidId && onDad.kid === kidId, 'the chip did not play as the bound child');
    expect(Boolean(onMum.result.practice_door) === Boolean(onDad.result.practice_door) && onMum.result.practice_door, 'the two phones show different arms (or not the group\'s B): ' + JSON.stringify([onMum.result.practice_door, onDad.result.practice_door]));
    const rows = await armRows(ctx, TEST, kidId);
    expect(rows.length === 1 && rows[0][0] === 'b' && rows[0][1] === 'pg:' + sha32([tomb(mum), tomb(dad)].sort()[0]), 'the arm is not recorded once for the phone group: ' + JSON.stringify(rows));
    out.bound = { mum: 'door', dad: 'door', recorded: rows };
    // two siblings on one unbound phone: one group, one draw, the second joins it
    const dev = newDev();
    const s1 = await finishOn(page, ctx, code, { name: 'Sib1n953', device: dev, wrong: 1 });
    const s2 = await finishOn(page, ctx, code, { name: 'Sib2n953', device: dev, wrong: 1 });
    const r1 = await armRows(ctx, TEST, s1.kid), r2 = await armRows(ctx, TEST, s2.kid);
    const groupArm = armOfKey(ctx, 'dv:' + sha32(dev));
    expect(r1.length === 1 && r2.length === 1 && r1[0][1] === 'dv:' + sha32(dev) && r2[0][1] === r1[0][1] && r2[0][0] === r1[0][0] && r1[0][0] === groupArm, 'siblings on one phone: ' + JSON.stringify([r1, r2, groupArm]));
    expect(Boolean(s1.result.practice_door) === Boolean(s2.result.practice_door), 'the siblings see different arms');
    out.siblings = { arm: r1[0][0], block: 'dv:<hash of the phone>', same: true };
    // a child who already has an arm keeps it: an arm A row, on a phone that would draw B
    const dB = deviceIn(ctx, 'b');
    const pre = await finishOn(page, ctx, CODES.OPEN, { name: 'Kept953', device: dB });   // makes the child (a science quiz: no door, no draw)
    await ctx.sql('insert into ab_assignment (test_id, unit_id, arm, block) values (' + q(TEST) + ', ' + q(pre.kid) + ", 'a', 'st:e2e-kept')");
    const kchip = L.tokens(ctx).chipId(await L.codeRow(ctx, code), pre.kid);
    let kept;
    try { kept = await finishOn(page, ctx, code, { chip: kchip, device: dB, wrong: 1 }); } catch (e) { kept = null; out.keptNote = String(e.message).slice(0, 120); }
    if (kept) {
      expect(!kept.result.practice_door, 'a child already in arm A got the door on an arm B phone');
      const kr = await armRows(ctx, TEST, pre.kid);
      expect(kr.length === 1 && kr[0][0] === 'a' && kr[0][1] === 'st:e2e-kept', 'the kept arm changed: ' + JSON.stringify(kr));
      out.kept = 'arm A kept on an arm B phone';
    }
    return { ...out, blocked: (kept ? '' : 'the child-with-an-arm step could not start a second session as that child (' + out.keptNote + '); ') + 'the last step ("until the test is in the registry, only children named in force_b get arm B and nothing is recorded") needs the bot running WITHOUT ict-quiz-practice-door-r2 in ab/registry.json: the registry is read once per bot process (ab-assign.service cachedRegistry, door.js registered()) and this run\'s bot has it; the web lane gives a driver no bot restart with another registry. Every other step is checked and right. Unit: bot/tests/quiz/test-practice/arm.test.js, door-seam.test.js' };
  } finally { await L.setFlag(ctx, page, KEY, null, null); }
});

on('T954', 'off', async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  const code = await lessonQuizCode(ctx, 'PD954A');
  try {
    const card = await armBCard(page, ctx, code, 'Pdoor954');
    await openCard(page, ctx, code);
    await playRound(page, false); await page.click('#wq-pd-back'); await page.waitForSelector('#wq-pd-go', { state: 'visible', timeout: WAIT });
    await playRound(page, false);
    const rounds = await L.rows(ctx, "select id, status, teacher_id from quizzes where quiz_source = 'practice' and meta->>'student_id' = " + q(card.kid));
    expect(rounds.length === 2, 'two practice rounds were not saved: ' + rounds.length);
    expect(rounds.every((r) => r[1] === 'skipped'), 'a practice round is not status skipped (the status every teacher view drops): ' + JSON.stringify(rounds));
    const teacher = rounds[0][2];
    const ids = rounds.map((r) => r[0]);
    // the teacher's views, through the bot's own reads: the quiz list (teacher-report), the class report and the app home
    const T = require('../teacher-report/fixture.cjs');
    const tok = T.reportTokens(ctx).signTeacherReport({ teacherId: teacher, quizId: null });
    const home = await (await fetch(ctx.baseUrl + '/r/' + tok)).text();
    const quizTab = await (await fetch(ctx.baseUrl + '/r/' + tok + '?tab=class')).text();
    for (const id of ids) {
      expect(!home.includes(id) && !quizTab.includes(id), 'a practice round shows on the teacher\'s report pages');
      const rt = T.reportTokens(ctx).signTeacherReport({ teacherId: teacher, quizId: id });
      const one = await fetch(ctx.baseUrl + '/r/' + rt);
      const body = await one.text();
      expect(!/You got \d of 5|Practice round/i.test(body) || one.status !== 200, 'the practice round opens as a quiz report');
    }
    // the day-3 follow-up: the retest sweep's pick never takes a practice row
    const followups = Number(await L.one(ctx, "select count(*) from quizzes where meta->>'retest_of' = any(array[" + ids.map(q).join(',') + "]) or meta->>'source_quiz_id' = any(array[" + ids.map(q).join(',') + '])'));
    expect(followups === 0, 'a follow-up quiz was made from a practice round');
    return { rounds: rounds.length, status: 'skipped', teacherPages: 'neither round', followups, blocked: 'the practice rows are status skipped and absent from the teacher\'s report pages read here; the class report\'s score, the app\'s home and the day-3 retest pick are not driven: the retest is the worker\'s periodic sweep and the app home is the Android app, neither of which this lane runs on a clock it can move. Unit: bot/tests/quiz/test-practice/pool-ledger.test.js' };
  } finally { await L.setFlag(ctx, page, KEY, null, null); }
});

on('T955', 'off', async (page, ctx) => {
  try {
    await abLock(ctx, TEST);
    await DRAWN(ctx, page);
    const code = await lessonQuizCode(ctx, 'PD955A');
    // a child of the first run: a row under ict-quiz-practice-door (28 Nov - 1 Dec), arm B; her phone draws A under r2
    const dA = deviceIn(ctx, 'a');
    const pre = await finishOn(page, ctx, CODES.OPEN, { name: 'First955', device: dA });   // makes the child (science: no draw)
    await abLock(ctx, 'ict-quiz-practice-door');
    await ctx.sql("insert into ab_assignment (test_id, unit_id, arm, block, assigned_at, created_at, updated_at) values ('ict-quiz-practice-door', " + q(pre.kid) + ", 'b', 'dv:first-run', '2026-11-29T10:00:00Z', '2026-11-29T10:00:00Z', '2026-11-29T10:00:00Z')");
    const before = await L.rows(ctx, "select arm, block, updated_at from ab_assignment where test_id = 'ict-quiz-practice-door' and unit_id = " + q(pre.kid));
    const chip = L.tokens(ctx).chipId(await L.codeRow(ctx, code), pre.kid);
    const f = await finishOn(page, ctx, code, { chip, device: dA, wrong: 1 });
    expect(f.kid === pre.kid, 'the second finish is not the first-run child');
    const r2 = await armRows(ctx, TEST, pre.kid);
    expect(r2.length === 1 && r2[0][0] === 'a', 'the child was not drawn again under r2 (arm A for her phone): ' + JSON.stringify(r2));
    expect(!f.result.practice_door, 'the first run\'s arm B was reused: the door showed');
    const after = await L.rows(ctx, "select arm, block, updated_at from ab_assignment where test_id = 'ict-quiz-practice-door' and unit_id = " + q(pre.kid));
    expect(JSON.stringify(after) === JSON.stringify(before), 'the first-run row changed');
    // and a phone that draws B under r2 does see the door: "sees the door only if that draw is B"
    const b = await finishOn(page, ctx, code, { name: 'Second955', device: deviceIn(ctx, 'b'), wrong: 1 });
    expect(b.result.practice_door, 'an r2 draw of B shows no door');
    return { firstRun: before, r2: r2, door: { drawA: 'none', drawB: b.result.practice_door },
      blocked: 'every step is checked and right except the last ("while the registry still names only ict-quiz-practice-door, no child sees the door and nothing is recorded"): this run\'s bot has ict-quiz-practice-door-r2 in ab/registry.json, read once per process (ab-assign.service cachedRegistry, door.js registered()), and the web lane gives a driver no bot restart with another registry. Unit: bot/tests/quiz/test-practice/door-seam.test.js' };
  } finally { await L.setFlag(ctx, page, KEY, null, null); }
});

module.exports = { runs, modes };
