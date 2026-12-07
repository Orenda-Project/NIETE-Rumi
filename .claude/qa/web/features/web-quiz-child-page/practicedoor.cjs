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
// lang: the code's own language (quiz_share_codes.language, what the page speaks) — 'ur' for a class taught in Urdu.
async function lessonQuizCode(ctx, code, lang) {
  const quizId = await L.one(ctx, "select id from quizzes where quiz_source = 'lp_v8' and grade = '3' and meta ? 'digest' and meta ? 'lessons' order by id limit 1");
  expect(quizId, 'the run has no grade 3 English lesson-plan quiz the door accepts (web-quiz-bank fixture)');
  const cols = (await ctx.sql("select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns where table_name = 'quiz_share_codes' "
    + "and column_name not in ('id', 'code', 'quiz_id', 'topic', 'language', 'uses_count', 'created_at', 'report_sent_at', 'invited_by_student_id', 'parent_share_code_id')")).trim();
  await ctx.sql('insert into quiz_share_codes (code, quiz_id, topic, language, uses_count, created_at, ' + cols + ') select ' + q(code) + ', z.id, z.topic, ' + q(lang || 'en') + ', 0, now(), ' + cols.split(',').map((c) => 'c.' + c).join(', ')
    + ' from quiz_share_codes c, quizzes z where c.code = \'GR3ABC\' and z.id = ' + q(quizId) + ' on conflict (code) do nothing');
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

module.exports = { runs, modes };
