// training-portal/video — the lesson video on the child's web quiz (moved from training.feature @T161 @T192 @T193): the
// cover a tap starts, a reload that carries on, and "Watch another video". The lessons are the video bank's real quizzes the
// run-wide `before` seeds (.claude/qa/shared/web-quiz-bank-fixture.cjs: grade 4 Science, among others); a lesson's class
// code comes from the bot's own videos/start, as the page's tap gets it.
'use strict';
const { L, expect, phone } = require('./lib.cjs');
const { WAIT, onScreen, CODES } = L;
const runs = {};
const M = (m) => onScreen(m);

async function api(page, ctx, method, p, body) {
  const url = ctx.baseUrl + '/api/wq/' + p;
  const r = method === 'GET' ? await page.request.get(url) : await page.request.post(url, { data: body });
  let json = null; try { json = await r.json(); } catch (_) { /* not JSON */ }
  return { status: r.status(), json };
}
// A grade-4 Science lesson of the bank (a video quiz ready to play): { vid, title }.
async function bankLesson(ctx, skip) {
  const r = await L.rows(ctx, "select v.id, v.clean_title from student_videos v join quizzes z on z.video_id = v.id and z.quiz_source = 'video' and z.status = 'ready' "
    + "where v.grade = '4' and v.migration_status = 'done' and v.superseded_by is null and v.r2_url is not null " + (skip ? 'and v.id <> ' + L.q(skip) + ' ' : '') + 'order by v.clean_title limit 1');
  expect(r.length, 'the run has no grade-4 bank lesson with a ready video quiz (the bank fixture did not seed)');
  return { vid: r[0][0], title: r[0][1] };
}
// The class code of a bank lesson under AB12CD's class, made the way the page's tap makes it.
async function lessonCode(page, ctx, vid) {
  const f = await L.finishFast(page, ctx, CODES.OPEN, 'Vid' + Math.floor(Math.random() * 1e5), { open: false });
  const r = await api(page, ctx, 'POST', 'videos/start', { code: CODES.OPEN, st: f.st, vid });
  expect(r.status === 200 && r.json && r.json.code, 'videos/start -> ' + r.status + ' ' + JSON.stringify(r.json).slice(0, 120));
  return r.json.code;
}
// A new child on a lesson's page: Play → I'm new → a name → Start → the video screen (M5).
async function toVideo(page, ctx, code, name) {
  await page.goto(ctx.baseUrl + '/wq/probe.html'); await page.evaluate(() => localStorage.clear());
  await L.openQuiz(page, ctx, code);
  await page.waitForSelector('#wq-play', { state: 'visible', timeout: WAIT });
  await page.click('#wq-play');
  await page.waitForSelector('#wq-new, #wq-name', { state: 'visible', timeout: WAIT });
  if (await page.$('#wq-new')) await page.click('#wq-new');
  await page.fill('#wq-name', name); await page.click('#wq-start');
  await page.waitForSelector(M('M5') + ', ' + M('M6'), { state: 'attached', timeout: WAIT });
  expect(await L.screen(page) === 'M5', 'the lesson opened on ' + await L.screen(page) + ', not its video');
  // the video screen is drawn before the session's answer lands: wait until the phone keeps the sitting
  await page.waitForFunction((c) => { try { const s = JSON.parse(localStorage.getItem('wq_s_' + c)); return Boolean(s && s.st && s.child); } catch (_) { return false; } }, code, { timeout: WAIT });
}
const coverState = (page) => page.evaluate(() => {
  const v = document.querySelector('.wq-video'), c = document.querySelector('.wq-vcover');
  const r = c ? c.getBoundingClientRect() : null, vr = v ? v.getBoundingClientRect() : null;
  return { poster: v && v.getAttribute('poster'), cover: c ? { hidden: c.hidden, posterCls: c.classList.contains('wq-vposter'), jug: Boolean(c.querySelector('img.wq-vjug')), play: Boolean(c.querySelector('.wq-vplay')), w: r.width, h: r.height } : null,
    video: v ? { paused: v.paused, controls: v.hasAttribute('controls'), w: vr.width, h: vr.height, src: v.getAttribute('src') } : null };
});

// @T161 — no poster: Jugnu and a big play button; a poster: the poster. A tap anywhere on the box starts the video, the cover
// goes and the video's own controls take over.
runs.T161 = async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  await phone(page, 360, 740);
  const lesson = await bankLesson(ctx);
  const code = await lessonCode(page, ctx, lesson.vid);
  const html = await (await page.request.get(ctx.baseUrl + '/q/' + code)).text();
  const boot = JSON.parse((html.match(/<script id="boot" type="application\/json">([\s\S]*?)<\/script>/) || [, 'null'])[1]);
  expect(boot && boot.video && boot.video.url, 'the lesson page carries no video: ' + JSON.stringify(boot && boot.video));
  await page.addInitScript(() => { window.__plays = 0; const o = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { window.__plays++; return o.apply(this, arguments); }; });
  await toVideo(page, ctx, code, 'Cov' + Math.floor(Math.random() * 1e5));
  const before = await coverState(page);
  const hasPoster = Boolean(boot.video.poster);
  expect(before.cover && !before.cover.hidden, 'no cover over the video box');
  if (hasPoster) expect(before.poster && before.cover.posterCls && !before.cover.jug, 'a video with a poster does not show it: ' + JSON.stringify(before));
  else expect(before.cover.jug && before.cover.play && !before.poster, 'a video with no poster is not Jugnu and a play button: ' + JSON.stringify(before));
  expect(Math.abs(before.cover.w - before.video.w) < 2 && Math.abs(before.cover.h - before.video.h) < 2, 'the cover does not cover the whole box: ' + JSON.stringify(before));
  // a tap near a corner of the box, away from the play button
  const box = await page.$eval('.wq-vcover', (c) => { const r = c.getBoundingClientRect(); return { x: r.x + 12, y: r.y + 12 }; });
  await page.mouse.click(box.x, box.y);
  await page.waitForFunction(() => window.__plays > 0, null, { timeout: WAIT });
  await page.waitForFunction(() => { const c = document.querySelector('.wq-vcover'); return c && c.hidden; }, null, { timeout: WAIT });
  const after = await coverState(page);
  expect(after.video.controls, 'the video\'s own controls are not there after the tap');
  // no poster: show it too, from a second lesson state — the bank's lessons decide which; the other branch is the edge's rule
  return { lesson: lesson.title, poster: hasPoster ? 'poster shown' : 'Jugnu + play button', tap: 'corner of the box', after: { coverHidden: after.cover.hidden, controls: after.video.controls, playCalls: await page.evaluate(() => window.__plays) } };
};

// Reload, then the one way on the landing ("Continue" while a sitting has answers or a video place, else "Play as <name>"):
// the screen it leads to. Never a name to type.
async function reopen(page) {
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#wq-cont, #wq-play-as, #wq-play', { state: 'visible', timeout: WAIT });
  expect(!(await page.$('#wq-play')), 'the reloaded page does not know the child (a plain "Play")');
  await page.click((await page.$('#wq-cont')) ? '#wq-cont' : '#wq-play-as');
  await page.waitForSelector(M('M5') + ', ' + M('M6'), { state: 'attached', timeout: WAIT });
  return L.screen(page);
}

// @T192 — a reload mid-video: "Continue" goes back to the video where it was, no name to pick; a skipped or finished video
// does not come back, the questions do.
runs.T192 = async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  const lesson = await bankLesson(ctx);
  const code = await lessonCode(page, ctx, lesson.vid);
  const name = 'Rel' + Math.floor(Math.random() * 1e5);
  await toVideo(page, ctx, code, name);
  // the child watched to 0:37: the page keeps the place as it plays (keepVideoAt on timeupdate/pause)
  await page.evaluate(() => { const v = document.querySelector('.wq-video'); Object.defineProperty(v, 'currentTime', { configurable: true, get: () => 37.4 }); v.dispatchEvent(new Event('pause')); });
  await L.sleep(500);
  const kept = (await L.stored(page, 'wq_s_' + code)) || {};
  expect(kept.vt >= 37 && !kept.vdone, 'the page did not keep the video\'s place: ' + JSON.stringify({ vt: kept.vt, vdone: kept.vdone }));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#wq-cont', { state: 'visible', timeout: WAIT });
  const askedName = Boolean(await page.$('#wq-name, #wq-new'));
  await page.click('#wq-cont');
  await page.waitForSelector(M('M5') + ', ' + M('M6'), { state: 'attached', timeout: WAIT });
  const back = await coverState(page);
  expect(await L.screen(page) === 'M5', '"Continue" went to ' + await L.screen(page) + ', not the video');
  expect(/#t=37$/.test(back.video.src || ''), 'the video does not start where it was: ' + back.video.src);
  expect(!askedName, 'the reload asked for the name again');
  // skip it: after another reload "Continue" goes to the questions
  await page.click('#wq-skip');
  await page.waitForSelector(M('M6') + ' .wq-item', { state: 'visible', timeout: WAIT });
  const skipped = await reopen(page);
  expect(skipped === 'M6', 'after skipping, the way back went to ' + skipped + ', not the questions');
  // finished: a second child watches to the end
  await toVideo(page, ctx, code, name + 'b');
  await page.evaluate(() => document.querySelector('.wq-video').dispatchEvent(new Event('ended')));
  await L.sleep(400);
  const ended = await reopen(page);
  expect(ended === 'M6', 'after the video ended, the way back went to ' + ended + ', not the questions');
  return { kept: kept.vt, resumedAt: back.video.src.split('#')[1], skipped: skipped, ended: ended };
};

// @T193 — after the quiz "Watch another video" lists up to 8 lessons of the class's grade (the quiz's subject first), each with
// title, minutes and size, a poster or a subject picture, "Done" on finished ones; a pick plays that lesson's video and then
// its questions, as the same child; the score joins the child's history; Back on the list returns to the scorecard.
// This is the list with the video library off (web_quiz_library false); with it on, wq-lib.js draws chapters instead.
runs.T193 = async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  const prev = await L.one(ctx, "select value::text from app_settings where key = 'web_quiz_library'");
  await L.setFlag(ctx, page, 'web_quiz_library', 'false');
  try {
    const name = 'Mor' + Math.floor(Math.random() * 1e5);
    const f = await L.finishFast(page, ctx, CODES.OPEN, name);
    const scoreBefore = await L.inner(page, '.wq-scorecard .wq-big');
    await page.click('#wq-more');
    await page.waitForSelector(M('M15') + ', ' + M('M15-error'), { state: 'attached', timeout: WAIT });
    expect(await L.screen(page) === 'M15', '"Watch another video" opened ' + await L.screen(page));
    const list = await page.$$eval('.wq-vlist .wq-vitem', (bs) => bs.map((b) => ({ vid: b.getAttribute('data-vid'), title: (b.querySelector('.wq-vtext b') || {}).innerText || '',
      meta: (b.querySelector('.wq-vtext small') || {}).innerText || '', pic: Boolean(b.querySelector('.wq-vtile')), done: Boolean(b.querySelector('.wq-vdone')) })));
    expect(list.length >= 1 && list.length <= 8, list.length + ' lessons listed (1 to 8)');
    expect(list.every((x) => x.title && x.pic), 'a lesson without its title or picture: ' + JSON.stringify(list.slice(0, 3)));
    expect(list.every((x) => /min/i.test(x.meta) && /MB/.test(x.meta)), 'a lesson without its minutes and size: ' + JSON.stringify(list.map((x) => x.meta)));
    // the class's grade (4), the quiz's subject first
    const meta = await L.rows(ctx, 'select id, grade, subject from student_videos where id in (' + list.map((x) => L.q(x.vid)).join(',') + ')');
    const by = Object.fromEntries(meta.map(([id, g, s]) => [id, { g, s }]));
    const subj = await L.one(ctx, "select subject from quizzes where id = (select quiz_id from quiz_share_codes where code = 'AB12CD')");
    expect(list.every((x) => by[x.vid] && by[x.vid].g === '4'), 'a lesson not of grade 4: ' + JSON.stringify(meta));
    const subjects = list.map((x) => String(by[x.vid].s).toLowerCase());
    const firstOther = subjects.findIndex((s) => s !== String(subj).toLowerCase());
    expect(firstOther === -1 || subjects.slice(firstOther).every((s) => s !== String(subj).toLowerCase()), 'the quiz\'s subject (' + subj + ') is not first: ' + subjects.join(','));
    // Back on the list returns to the scorecard
    await page.goBack({ waitUntil: 'commit' }).catch(() => {}); await L.sleep(800);
    const afterBack = await L.screen(page);
    if (afterBack !== 'M10') { await page.click('#wq-back'); }
    await page.waitForSelector('.wq-scorecard', { state: 'visible', timeout: WAIT });
    // pick the first lesson: the same view opens its page, video first, then its questions, as the same child
    await page.click('#wq-more');
    await page.waitForSelector('.wq-vlist .wq-vitem', { state: 'visible', timeout: WAIT });
    const pick = list.find((x) => !x.done) || list[0];
    await page.click('[data-vid="' + pick.vid + '"]');
    await page.waitForURL((u) => /\/q\/[A-Z0-9]+$/.test(u.pathname) && !u.pathname.endsWith('/' + CODES.OPEN), { timeout: 2 * WAIT });
    const lcode = new URL(page.url()).pathname.split('/q/')[1];
    await page.waitForSelector(M('M5') + ', ' + M('M6') + ', #wq-play, #wq-play-as', { state: 'attached', timeout: 2 * WAIT });
    const first = await L.screen(page);
    const askedName = Boolean(await page.$('#wq-name, #wq-new, #wq-play'));
    expect(first === 'M5' && !askedName, 'the picked lesson opened on ' + first + (askedName ? ' and asked who is playing' : '') + ', not its video as the same child');
    await page.click('#wq-skip');
    await page.waitForSelector(M('M6') + ' .wq-item', { state: 'visible', timeout: WAIT });
    const s = await L.stored(page, 'wq_s_' + lcode);
    expect(s && s.child && s.child.first === name, 'the lesson plays as ' + JSON.stringify(s && s.child) + ', not ' + name);
    // finish the lesson as that child, then its history lists both quizzes
    const qz = (await api(page, ctx, 'GET', 'quiz/' + lcode)).json.quiz;
    await api(page, ctx, 'POST', 'answers', { st: s.st, a: qz.questions.map((x) => ({ qid: x.qid, slot: String(x.correct_slot), ms: 1200 })) });
    const fin = await api(page, ctx, 'POST', 'finish', { st: s.st });
    expect(fin.status === 200, 'the lesson\'s finish -> ' + fin.status);
    const hist = await L.rows(ctx, "select count(distinct q.share_code_id) from quiz_sessions q where q.status = 'completed' and q.student_id = (select student_id from quiz_sessions where id = (select session_id from quiz_answers where question_id = " + L.q(qz.questions[0].qid) + ' order by created_at desc limit 1))');
    expect(Number(hist[0][0]) >= 2, 'the child\'s history holds ' + hist[0][0] + ' finished quiz(zes), not the first quiz and the lesson');
    return { listed: list.length, first: list.slice(0, 3).map((x) => x.title + ' · ' + x.meta), subjects, back: afterBack === 'M10' ? 'Back -> scorecard' : '"Back" button -> scorecard', picked: pick.title, lesson: lcode, sameChild: name, history: Number(hist[0][0]), scoreBefore };
  } finally {
    if (prev) await L.base.setSetting(ctx, 'web_quiz_library', prev); else await ctx.sql("delete from app_settings where key = 'web_quiz_library'");
  }
};

module.exports = { runs };
