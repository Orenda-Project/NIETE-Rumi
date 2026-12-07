// web-quiz-child-page/library — the video library and the video quizzes of the lesson bank (bd-kbo9h0.31.15): the scorecard
// of a video quiz, "Next in this chapter", the hub's "Try these next", the library's chapters, subjects and grades, a
// lesson's code (an existing one, a first one), Download, Urdu, the hub's library tile, the bank's own recorded clips,
// "Watch the lesson again", a lesson in another language.
//
// The lane's seed has the lesson bank's videos (student_videos) but no quizzes; the run-wide `before` inserts the real
// sandbox video quizzes of .claude/qa/fixtures/web/web-quiz-bank.json (.claude/qa/shared/web-quiz-bank-fixture.cjs):
// grade 4 Science (Electricity and Magnetism, Food and Health, Forces and Machines), grade 4 Urdu (Alfaaz), grade 3 Maths
// (Fractions, Multiplication and Division) and grade 1 English (Alphabet Revision). The video files themselves are read
// through from the file store (local-r2.js), so lengths, sizes and downloads are the real ones.
// Scenarios of one shard share one database, so each one plays as children and lessons of its own.
'use strict';
const path = require('path');
const L = require('./lib.cjs');
const { expect, WAIT, CODES, text, onScreen, openQuiz, sleep, q } = L;
const M = (m) => onScreen(m);
const modes = {}, runs = {};
const on = (id, mode, fn) => { modes[id] = mode; runs[id] = fn; };

async function api(page, ctx, method, p, body) {
  const url = ctx.baseUrl + '/api/wq/' + p;
  const r = method === 'GET' ? await page.request.get(url) : await page.request.post(url, { data: body });
  let json = null; try { json = await r.json(); } catch (_) { /* not JSON */ }
  return { status: r.status(), json };
}
// A lesson by its title (student_videos.clean_title) in a grade: { vid, quizId }.
async function lesson(ctx, title, grade) {
  const r = await L.rows(ctx, 'select v.id, z.id from student_videos v join quizzes z on z.video_id = v.id and z.quiz_source = \'video\' and z.status = \'ready\' '
    + 'where v.clean_title = ' + q(title) + ' and v.grade = ' + q(grade) + " and v.migration_status = 'done' and v.superseded_by is null limit 1");
  expect(r.length, 'the lesson bank has no ready video quiz for "' + title + '" (grade ' + grade + ')');
  return { vid: r[0][0], quizId: r[0][1], title };
}
// The class code of a lesson under a quiz code's class root (what the library and videos/start read), or ''.
async function lessonCode(ctx, rootCode, quizId) {
  return L.one(ctx, 'select c.code from quiz_share_codes c, quiz_share_codes r where r.code = ' + q(rootCode)
    + ' and c.quiz_id = ' + q(quizId) + ' and c.parent_share_code_id = coalesce(r.parent_share_code_id, r.id) order by c.created_at limit 1');
}
// The class root of a code (a lesson code's parent, or the code itself).
const rootOf = (ctx, code) => L.one(ctx, 'select coalesce(parent_share_code_id, id) from quiz_share_codes where code = ' + q(code));

// The child finishes `code` (default AB12CD) through the API and lands on its card; then "Watch another video".
async function libFromCard(page, ctx, name, code) {
  const f = await L.finishFast(page, ctx, code || CODES.OPEN, name);
  await page.click('#wq-more');
  await page.waitForSelector(M('M15') + ', ' + M('M15-ch') + ', ' + M('M15-error'), { state: 'attached', timeout: WAIT });
  return f;
}
// Tap a lesson in the open library (chapters screen) and wait for its own quiz page.
async function pickLesson(page, vid) {
  const from = page.url();
  await page.click('[data-v="' + vid + '"]');
  // a lesson page loads its video's poster and the quiz: on a loaded machine (four shards at once) that took over 15 s
  await page.waitForURL((u) => /\/q\/[A-Z0-9]+$/.test(u.pathname) && u.href !== from, { timeout: 2 * WAIT });
  // Every phone of this lane is 127.0.0.1, so the edge's per-address limits (web-quiz.routes.js limiters, 300 reads a
  // minute) are shared by all of a shard's scenarios; a page refused with 429 slow_down is opened again once the minute
  // is over — a real child's phone has its own address
  for (let tries = 0; ; tries++) {
    const ok = await page.waitForSelector('#wq[data-m]', { state: 'attached', timeout: 2 * WAIT }).then(() => true, () => false);
    if (ok) break;
    const seen = await L.showing(page);
    if (tries === 0 && /slow_down/.test(seen.body || '')) { await sleep(61000); await page.reload({ waitUntil: 'domcontentloaded' }); continue; }
    // "The quiz is not open right now" is the edge's answer when its call to the bot timed out (10 s, web_quiz.bot_call
    // outcome timeout): on a loaded lane the bot was still drawing the finish's share pictures (run 20261207-215700, the
    // lesson's own quiz read took 185 ms once served). Opened again once; a second refusal fails the scenario.
    if (tries === 0 && /not open right now/.test(seen.body || '')) { await sleep(3000); await page.reload({ waitUntil: 'domcontentloaded' }); continue; }
    throw new Error('the lesson ' + vid + ' did not draw: ' + JSON.stringify(seen));
  }
  await sleep(800);
  return new URL(page.url()).pathname.split('/q/')[1];
}
// The child already on a lesson's page (the session the hand-over started) answers it through the API and the page
// reopens on the card — as finishFast does, but as the SAME child (the stored session), never a new one.
async function finishStored(page, ctx, code, { wrongAt = -1, open = true } = {}) {
  const s = await L.stored(page, 'wq_s_' + code);
  expect(s && s.st, 'no session of ' + code + ' kept on this phone (the lesson did not start as the child)');
  const quiz = (await api(page, ctx, 'GET', 'quiz/' + code)).json.quiz;
  const slotFor = (x, i) => (i === wrongAt ? L.wrongSlot(x) : String(x.correct_slot));
  const a = await api(page, ctx, 'POST', 'answers', { st: s.st, a: quiz.questions.map((x, i) => ({ qid: x.qid, slot: slotFor(x, i), ms: 1200 })) });
  expect(a.status === 200, 'answers -> ' + a.status);
  const f = await api(page, ctx, 'POST', 'finish', { st: s.st });
  expect(f.status === 200, 'finish -> ' + f.status + ' ' + JSON.stringify(f.json).slice(0, 120));
  await page.evaluate(([c, res]) => { const k = 'wq_s_' + c; const v = JSON.parse(localStorage.getItem(k)); v.result = res; v.counted = true; localStorage.setItem(k, JSON.stringify(v)); }, [code, f.json]);
  if (open) { await openQuiz(page, ctx, code); await page.waitForSelector('.wq-scorecard', { state: 'visible', timeout: WAIT }); }
  return { result: f.json, st: s.st, child: s.child, quiz };
}
// A lesson played start to finish through the API as the child of `st` (the library's tap: videos/start, then the
// lesson's session from that child's pass, as the page's hand-over does), all right. Returns {code, st, result}.
async function apiLesson(page, ctx, fromCode, st, vid) {
  const r = await api(page, ctx, 'POST', 'videos/start', { code: fromCode, st, vid });
  expect(r.status === 200 && r.json && r.json.code, 'videos/start -> ' + r.status + ' ' + JSON.stringify(r.json).slice(0, 100));
  const s = await api(page, ctx, 'POST', 'session', { code: r.json.code, from_st: st });
  expect(s.status === 200 && s.json.st, 'the lesson session from the child\'s pass -> ' + s.status);
  const quiz = (await api(page, ctx, 'GET', 'quiz/' + r.json.code)).json.quiz;
  await api(page, ctx, 'POST', 'answers', { st: s.json.st, a: quiz.questions.map((x) => ({ qid: x.qid, slot: String(x.correct_slot), ms: 1200 })) });
  const f = await api(page, ctx, 'POST', 'finish', { st: s.json.st });
  expect(f.status === 200, 'finish -> ' + f.status);
  return { code: r.json.code, st: s.json.st, result: f.json, child: s.json.child };
}
// The bank's order of a grade's subject, as the library sorts it (the run's own bot tree: video-bank-order.js).
async function bankOrder(ctx, grade, subject) {
  const Order = require(path.join(ctx.runDir, 'src', 'bot', 'shared', 'services', 'quiz', 'video-bank-order.js'));
  const r = await L.rows(ctx, "select v.id, v.grade, v.subject, coalesce(v.clean_chapter, ''), coalesce(v.clean_title, '') from student_videos v "
    + "where v.migration_status = 'done' and v.superseded_by is null and v.r2_url is not null and v.grade = " + q(grade) + ' and v.subject = ' + q(subject)
    + " and exists (select 1 from quizzes z where z.video_id = v.id and z.quiz_source = 'video' and z.status = 'ready')");
  return r.map(([id, g, s, ch, t]) => ({ id, grade: g, subject: s, clean_chapter: ch, clean_title: t })).sort(Order.compareVideos);
}
// The library's chapters screen as drawn: [{name, lessons:[{vid, title, meta, done, poster, dl}]}].
const chaptersShown = (page) => page.$$eval('.wql-chap', (secs) => secs.map((s) => ({
  name: (s.querySelector('.wql-ch') || {}).innerText || '',
  lessons: [...s.querySelectorAll('.wql-card')].map((c) => ({
    vid: c.querySelector('[data-v]').getAttribute('data-v'), title: c.querySelector('.wql-txt b').innerText.trim(),
    meta: (c.querySelector('.wql-txt small') || {}).innerText || '', done: (c.querySelector('.wql-done') || {}).innerText || '',
    poster: Boolean(c.querySelector('.wql-thumb img')) || /url\(/.test((c.querySelector('.wql-thumb') || { style: {} }).style.backgroundImage || ''),
    dl: (c.querySelector('[data-dl]') || {}).innerText || '',
  })),
})));
// Every audio/video src the page asks to play (HTMLMediaElement.play), in order, from page load on.
async function recordPlays(page) {
  await page.addInitScript(() => {
    window.__plays = [];
    const orig = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { try { window.__plays.push(this.currentSrc || this.src || ''); } catch (_) { /* */ } return orig.apply(this, arguments); };
  });
}
const plays = (page) => page.evaluate(() => (window.__plays || []).slice());
const keyOf = (u) => { try { return decodeURIComponent(new URL(u).pathname).split('/').pop(); } catch (_) { return String(u).split('?')[0].split('/').pop(); } };

// ── the scorecard of a video quiz ─────────────────────────────────────────────────────────────────────────────────
on('WQ143', 'off', async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  const name = 'Vq143';
  await libFromCard(page, ctx, name);
  // the lesson card of a quiz with no video: no chip, the shares before "Watch another video"
  await openQuiz(page, ctx, CODES.OPEN); await page.waitForSelector('.wq-scorecard', { state: 'visible', timeout: WAIT });
  const plain = await page.$$eval('.wq-scorecard ~ button, .wq-scorecard ~ * button', (bs) => bs.map((b) => b.id).filter(Boolean));
  expect(!(await page.$('.wq-vchip')), 'a quiz with no video carries the "Video quiz" chip');
  expect(plain.indexOf('wq-share') >= 0 && plain.indexOf('wq-more') > plain.indexOf('wq-share'), 'the lesson card is not as before (shares, then Watch another video): ' + plain.join(','));
  await page.click('#wq-more'); await page.waitForSelector(M('M15-ch'), { state: 'attached', timeout: WAIT });
  const l = await lesson(ctx, 'Magnets Attract and Repel'.replace(/^/, 'How '), '4');
  const code = await pickLesson(page, l.vid);
  await finishStored(page, ctx, code);
  const chip = await L.inner(page, '.wq-vchip').catch(() => '');
  expect(chip === 'Video quiz', 'the video card says "' + chip + '" above the name, not "Video quiz"');
  const chipAbove = await page.evaluate(() => { const c = document.querySelector('.wq-vchip'), n = document.querySelector('.wq-scorecard .wq-name'); return Boolean(c && n && (c.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING)); });
  expect(chipAbove, 'the "Video quiz" chip is not above the child\'s name');
  const order = await page.$$eval('#wq-more, #wq-share, #wq-chal, #wq-class', (bs) => bs.map((b) => b.id));
  expect(order.join(',') === 'wq-more,wq-share,wq-chal,wq-class', 'the video card\'s buttons are ' + order.join(', ') + ', not Watch another video, Share, Challenge, the class');
  const more = await L.inner(page, '#wq-more');
  expect(/Watch another video/.test(more), 'the first button reads "' + more + '"');
  // an Urdu lesson's card says «ویڈیو کوئز»
  await page.click('#wq-more'); await page.waitForSelector(M('M15-ch'), { state: 'attached', timeout: WAIT });
  await page.click('#wql-up'); await page.waitForSelector('.wql-subs', { state: 'visible', timeout: WAIT });
  await page.click('.wql-sub[data-s="Urdu"]'); await page.waitForSelector(M('M15-ch'), { state: 'attached', timeout: WAIT });
  const url = await lesson(ctx, 'Keh Aur Kay Mein Farq', '4');
  const codeUr = await pickLesson(page, url.vid);
  await finishStored(page, ctx, codeUr);
  const ur = await L.inner(page, '.wq-vchip').catch(() => '');
  expect(ur === 'ویڈیو کوئز', 'the Urdu video card says "' + ur + '", not «ویڈیو کوئز»');
  return { chip, order, lessonCard: 'no chip, shares first', urdu: ur };
});

on('WQ144', 'off', async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  await libFromCard(page, ctx, 'Nx144');
  const first = await lesson(ctx, 'Food Sources: Plant Foods and Animal Foods', '4');
  const code = await pickLesson(page, first.vid);
  const done = await finishStored(page, ctx, code);
  expect(done.result.next && done.result.next.title, 'finish named no next video: ' + JSON.stringify(done.result.next));
  const order = await bankOrder(ctx, '4', 'Science');
  const at = order.findIndex((v) => v.id === first.vid);
  expect(done.result.next.vid === order[at + 1].id, 'the next video is "' + done.result.next.title + '", the chapter\'s next is "' + order[at + 1].clean_title + '"');
  const card = await page.evaluate(() => {
    const n = document.querySelector('#wq-next-v'), big = document.querySelector('.wq-scorecard .wq-big'), share = document.querySelector('#wq-share');
    return n && { label: n.querySelector('small').innerText, title: n.querySelector('b').innerText,
      afterScore: Boolean(big && (big.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING)),
      beforeShare: Boolean(share && (n.compareDocumentPosition(share) & Node.DOCUMENT_POSITION_FOLLOWING)) };
  });
  expect(card && card.label === 'Next in this chapter' && card.title === done.result.next.title, 'the card shows no "Next in this chapter" for it: ' + JSON.stringify(card));
  expect(card.afterScore && card.beforeShare, 'the next video is not between the score and the share buttons: ' + JSON.stringify(card));
  // tapping it opens that video and its quiz, the child still remembered
  await page.click('#wq-next-v');
  await page.waitForURL((u) => /\/q\/[A-Z0-9]+$/.test(u.pathname) && !u.pathname.endsWith(code), { timeout: WAIT });
  await page.waitForSelector('#wq[data-m]', { state: 'attached', timeout: WAIT }); await sleep(800);
  const code2 = new URL(page.url()).pathname.split('/q/')[1];
  const b = await L.boot(page);
  const s2 = await L.stored(page, 'wq_s_' + code2);
  expect(b && b.quiz && b.quiz.topic === done.result.next.title, 'the tap opened "' + (b && b.quiz && b.quiz.topic) + '"');
  expect(b.video && b.video.url, 'the next lesson opened with no video');
  expect(s2 && s2.child && s2.child.first === done.child.first, 'the next lesson did not start as the same child: ' + JSON.stringify(s2 && s2.child));
  // the chapter and the subject with nothing left: the last lesson of grade 1 English (the bank's only chapter there)
  const g1 = await bankOrder(ctx, '1', 'English');
  const kid = 'Nx144b';
  await L.finishFast(page, ctx, CODES.G1, kid);
  let last = null;
  const st0 = (await L.stored(page, 'wq_s_' + CODES.G1)).st;
  for (const v of g1) {
    last = await apiLesson(page, ctx, CODES.G1, st0, v.id);
  }
  expect(!last.result.next, 'with every lesson of grade 1 English finished, finish still names "' + JSON.stringify(last.result.next) + '"');
  await page.evaluate(([c, st, res]) => localStorage.setItem('wq_s_' + c, JSON.stringify({ st, child: null, answers: {}, queue: [], seq: 0, wrong: [], result: res, vt: 0, vdone: 1, counted: true, reason: null, fixed: 0 })), [last.code, last.st, last.result]);
  await openQuiz(page, ctx, last.code); await page.waitForSelector('.wq-scorecard', { state: 'visible', timeout: WAIT });
  expect(!(await page.$('#wq-next-v')), 'a card with nothing left still shows "Next in this chapter"');
  return { next: done.result.next.title, opened: code2, nothingLeft: 'no card after the last of grade 1 English' };
});

on('WQ169', 'off', async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  const order = await bankOrder(ctx, '4', 'Science');
  const ch = (v) => v.clean_chapter;
  // the last lesson of a chapter names the next chapter's first; a lesson mid-chapter names the rest of its chapter first
  const lastOfChapter = order.find((v, i) => order[i + 1] && ch(order[i + 1]) !== ch(v) && order.filter((x) => ch(x) === ch(v)).length > 1);
  const mid = order.find((v, i) => order[i + 1] && ch(order[i + 1]) === ch(v));
  await libFromCard(page, ctx, 'Nx169');
  const codeMid = await pickLesson(page, mid.id);
  const a = await finishStored(page, ctx, codeMid);
  const wantMid = order[order.indexOf(mid) + 1];
  expect(a.result.next && a.result.next.vid === wantMid.id, 'after "' + mid.clean_title + '" finish names ' + JSON.stringify(a.result.next) + ', not "' + wantMid.clean_title + '" of the same chapter');
  await page.click('#wq-more'); await page.waitForSelector(M('M15-ch'), { state: 'attached', timeout: WAIT });
  const codeLast = await pickLesson(page, lastOfChapter.id);
  const b = await finishStored(page, ctx, codeLast);
  const wantNext = order.slice(order.indexOf(lastOfChapter) + 1).find((v) => v.id !== mid.id);
  expect(b.result.next && b.result.next.vid === wantNext.id, 'after the chapter\'s last lesson "' + lastOfChapter.clean_title + '" finish names ' + JSON.stringify(b.result.next) + ', not "' + wantNext.clean_title + '" of the next chapter');
  // a lesson quiz names nothing
  const lp = await L.finishFast(page, ctx, CODES.OPEN, 'Nx169b', { open: false });
  expect(!lp.result.next, 'a lesson quiz\'s finish names a next lesson: ' + JSON.stringify(lp.result.next));
  return { mid: [mid.clean_title, a.result.next.title], chapterEnd: [lastOfChapter.clean_title, b.result.next.title], lessonQuiz: 'none',
    note: 'nothing named once every lesson of a subject is finished: WQ144 finishes all of grade 1 English' };
});

// ── the library ───────────────────────────────────────────────────────────────────────────────────────────────────
on('WQ161', 'off', async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  const lib = await L.one(ctx, "select value::text from app_settings where key = 'web_quiz_library'");
  expect(lib === 'true', 'web_quiz_library is ' + (lib || 'absent') + ' on this run');
  await libFromCard(page, ctx, 'Lib161');
  const m = await L.screen(page);
  expect(m === 'M15-ch', 'Watch another video opened ' + m + ', not the quiz\'s own subject as chapters');
  const head = await L.inner(page, '.wql-head h2');
  expect(head === 'Science · Grade 4', 'the chapters are of "' + head + '", not the quiz\'s own Science · Grade 4');
  const order = await bankOrder(ctx, '4', 'Science');
  let shown = await chaptersShown(page);
  const flat = shown.flatMap((c) => c.lessons.map((v) => v.vid));
  expect(JSON.stringify(flat) === JSON.stringify(order.map((v) => v.id)), 'the lessons are not in the Flow\'s order: ' + shown.flatMap((c) => c.lessons.map((v) => v.title)).join(' | '));
  const chNames = [...new Set(order.map((v) => v.clean_chapter))];
  expect(JSON.stringify(shown.map((c) => c.name).filter(Boolean)) === JSON.stringify(chNames.filter((n) => order.filter((v) => v.clean_chapter === n).length > 1 || true).filter((n) => shown.some((c) => c.name === n))), 'chapter headings: ' + shown.map((c) => c.name).join(' | '));
  // finish one lesson; its card says Done. Lengths and sizes are read after the first answer: the second open has them.
  const l = await lesson(ctx, 'How an Electric Circuit Works', '4');
  const code = await pickLesson(page, l.vid);
  await finishStored(page, ctx, code);
  // "Watch another video" from the lesson's own card: the same subject, with the lesson just finished
  await page.click('#wq-more'); await page.waitForSelector(M('M15-ch'), { state: 'attached', timeout: WAIT });
  await sleep(2500);
  // lengths and sizes are read after the library has answered (web-quiz-videos warmMeta reads each video's header from
  // the file store): the library opened again shows them once read — reopened every 5 s, for up to a minute
  const deadline = Date.now() + 60000;
  for (;;) {
    await page.click('#wql-back'); await page.waitForSelector('.wq-scorecard', { state: 'visible', timeout: WAIT });
    await page.click('#wq-more'); await page.waitForSelector(M('M15-ch'), { state: 'attached', timeout: WAIT });
    shown = await chaptersShown(page);
    const all0 = shown.flatMap((c) => c.lessons);
    if (all0.every((v) => /\d+ min/.test(v.meta) && /MB/.test(v.meta)) || Date.now() > deadline) break;
    await sleep(5000);
  }
  const all = shown.flatMap((c) => c.lessons);
  const mine = all.find((v) => v.vid === l.vid);
  expect(mine && /^Done ✓$/.test(mine.done), 'the finished lesson does not say "Done ✓": ' + JSON.stringify(mine));
  expect(all.filter((v) => v.done).length === 1, 'lessons not finished say Done: ' + all.filter((v) => v.done).map((v) => v.title).join(', '));
  const noPic = all.filter((v) => !v.poster);
  const subjArt = await page.$$eval('.wql-thumb', (ts) => ts.filter((t) => /url\(/.test(t.style.backgroundImage || '')).length);
  expect(!noPic.length || subjArt === all.length, 'lessons with neither a poster nor the subject picture: ' + noPic.map((v) => v.title).join(', '));
  const timed = all.filter((v) => /\d+ min/.test(v.meta) && /\d+(\.\d)? MB/.test(v.meta));
  expect(timed.length === all.length, 'lessons without minutes and MB on the second open: ' + all.filter((v) => !timed.includes(v)).map((v) => v.title + ' [' + v.meta + ']').join(', '));
  return { chapters: shown.map((c) => c.name || '(one lesson)'), lessons: all.length, done: mine.title, meta: all[0].meta };
});

on('WQ162', 'off', async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  await libFromCard(page, ctx, 'Lib162');
  await page.click('#wql-up');
  await page.waitForSelector(M('M15') + ' .wql-subs', { state: 'visible', timeout: WAIT });
  const subs = await page.$$eval('.wql-sub', (bs) => bs.map((b) => { const r = b.getBoundingClientRect(); return { s: b.getAttribute('data-s'), img: Boolean(b.querySelector('img')), n: b.querySelector('small').innerText, top: Math.round(r.top), left: Math.round(r.left) }; }));
  const want = await L.rows(ctx, "select v.subject, count(*) from student_videos v where v.grade = '4' and v.migration_status = 'done' and v.superseded_by is null and v.r2_url is not null and exists (select 1 from quizzes z where z.video_id = v.id and z.quiz_source = 'video' and z.status = 'ready') group by 1");
  for (const [s, n] of want) {
    const t = subs.find((x) => x.s === s);
    expect(t && t.img && t.n === (Number(n) === 1 ? '1 video' : n + ' videos'), 'the ' + s + ' tile: ' + JSON.stringify(t) + ' (the bank has ' + n + ')');
  }
  expect(subs.length === want.length, 'subject tiles ' + subs.map((x) => x.s).join(', ') + ' for grade 4\'s ' + want.map((x) => x[0]).join(', '));
  if (subs.length >= 2) expect(subs[0].top === subs[1].top && subs[0].left !== subs[1].left, 'the first two subject tiles are not side by side: ' + JSON.stringify(subs.slice(0, 2)));
  const strip = await page.$$eval('.wql-g', (gs) => gs.map((g) => { const r = g.getBoundingClientRect(); return { g: g.getAttribute('data-g'), on: g.classList.contains('wql-on'), img: Boolean(g.querySelector('img')), inView: r.left >= 0 && r.right <= window.innerWidth + 1 }; }));
  const sel = strip.filter((x) => x.on);
  expect(sel.length === 1 && sel[0].g === '4' && sel[0].inView, 'the grade strip\'s selected grade: ' + JSON.stringify(sel));
  expect(strip.every((x) => x.img), 'a grade without a picture in the strip: ' + strip.filter((x) => !x.img).map((x) => x.g).join(','));
  const stripAbove = await page.evaluate(() => document.querySelector('.wql-grades').getBoundingClientRect().bottom <= document.querySelector('.wql-subs').getBoundingClientRect().top);
  expect(stripAbove, 'the grade strip is not above the subjects');
  await page.click('.wql-g[data-g="3"]');
  await page.waitForFunction(() => { const on = document.querySelector('.wql-g.wql-on'); return on && on.getAttribute('data-g') === '3'; }, null, { timeout: WAIT });
  const subs3 = await page.$$eval('.wql-sub', (bs) => bs.map((b) => b.getAttribute('data-s')));
  expect(subs3.length === 1 && subs3[0] === 'Maths', 'grade 3 shows ' + subs3.join(', ') + ', the bank has grade 3 Maths only');
  return { grade4: subs.map((x) => x.s + ' ' + x.n), strip: strip.map((x) => x.g), grade3: subs3 };
});

on('WQ163', 'off', async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  const l = await lesson(ctx, 'Forces: Push and Pull', '4');
  // a classmate played the lesson first: the class has its code
  await libFromCard(page, ctx, 'Lib163a');
  const code = await pickLesson(page, l.vid);
  expect(code && (await lessonCode(ctx, CODES.OPEN, l.quizId)) === code, 'the first play made no class code for the lesson');
  // another child, another phone: the library says the class has it, and the tap goes straight to it
  const ph = await L.newPhone(page);
  try {
    const p2 = ph.page;
    await libFromCard(p2, ctx, 'Lib163b');
    const starts = [];
    p2.on('request', (r) => { if (/\/api\/wq\/videos\/start/.test(r.url())) starts.push(r.url()); });
    const t0 = Date.now();
    const code2 = await pickLesson(p2, l.vid);
    const ms = Date.now() - t0;
    expect(code2 === code, 'the tap opened ' + code2 + ', not the class\'s code ' + code);
    expect(!starts.length, 'the tap asked for a code (videos/start) although the class has one');
    const s = await L.stored(p2, 'wq_s_' + code2);
    expect(s && s.child && s.child.first === 'Lib163b', 'the lesson did not start as the same child: ' + JSON.stringify(s && s.child));
    const m = await L.screen(p2);
    expect(!/^M3|^M4/.test(m || '') && !(await p2.$('#wq-name, #wq-play, .wq-kid-big')), 'the lesson asks for a name: ' + m);
    return { code, tapToPage_ms: ms, screen: m };
  } finally { await ph.close(); }
});

on('WQ164', 'off', async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  // a lesson no child of the class has played yet
  const order = await bankOrder(ctx, '4', 'Science');
  let target = null;
  for (const v of order.slice().reverse()) {
    const z = await lesson(ctx, v.clean_title, '4');
    if (!(await lessonCode(ctx, CODES.OPEN, z.quizId))) { target = z; break; }
  }
  expect(target, 'every grade 4 Science lesson already has a class code on this run');
  await libFromCard(page, ctx, 'Lib164');
  const starts = [];
  page.on('request', (r) => { if (/\/api\/wq\/videos\/start/.test(r.url())) starts.push(r.method()); });
  const code = await pickLesson(page, target.vid);
  expect(starts.length === 1, 'the first play asked videos/start ' + starts.length + ' times');
  const n = await L.one(ctx, 'select count(*) from quiz_share_codes c, quiz_share_codes r where r.code = ' + q(CODES.OPEN) + ' and c.quiz_id = ' + q(target.quizId) + ' and c.parent_share_code_id = coalesce(r.parent_share_code_id, r.id)');
  expect(n === '1', n + ' codes for the class and the lesson, not one');
  expect((await lessonCode(ctx, CODES.OPEN, target.quizId)) === code, 'the page opened ' + code + ', not the class\'s new code');
  const s = await L.stored(page, 'wq_s_' + code);
  expect(s && s.child && s.child.first === 'Lib164', 'the lesson did not start as the same child: ' + JSON.stringify(s && s.child));
  return { lesson: target.title, code, codes: Number(n) };
});

on('WQ165', 'off', async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  const l = await lesson(ctx, 'The Food Pyramid', '4');
  await libFromCard(page, ctx, 'Dl165');
  const clean = (f) => /^[A-Za-z0-9][A-Za-z0-9 ,'()._-]*\.mp4$/.test(f) && !/[0-9a-f]{8}-[0-9a-f]{4}|X-Amz|\?/.test(f);
  // the Download on a lesson in the library
  const [d1] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.click('[data-dl="' + l.vid + '"]')]);
  const f1 = d1.suggestedFilename();
  expect(clean(f1), 'the library\'s download is saved as "' + f1 + '"');
  // the video screen: "⬇ Download (12.4 MB)"
  const code = await pickLesson(page, l.vid);
  await page.waitForSelector('.wql-dlbig', { state: 'visible', timeout: WAIT });
  const label = await L.inner(page, '.wql-dlbig');
  expect(/^⬇ Download \(\d+(\.\d)? MB\)$/.test(label), 'the video screen\'s button reads "' + label + '"');
  const [d2] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.click('.wql-dlbig')]);
  const f2 = d2.suggestedFilename();
  expect(clean(f2), 'the video screen\'s download is saved as "' + f2 + '"');
  const p2 = await d2.path().catch(() => null);
  const size = p2 ? require('fs').statSync(p2).size : 0;
  expect(size > 100000, 'the saved video is ' + size + ' bytes');
  // in WhatsApp's browser "Open in Chrome" is offered after the tap
  const ctx2 = await page.context().browser().newContext({ viewport: { width: 412, height: 915 }, userAgent: 'Mozilla/5.0 (Linux; Android 13; Pixel 6 Build/TQ3A.230901.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.82 Mobile Safari/537.36 [WA4A/2.24.10.74;]' });
  try {
    const w = await ctx2.newPage();
    await L.finishFast(w, ctx, CODES.OPEN, 'Dl165w');
    await w.click('#wq-more'); await w.waitForSelector(M('M15-ch'), { state: 'attached', timeout: WAIT });
    const hiddenBefore = await w.$eval('#wql-dlhelp', (e) => e.hidden).catch(() => null);
    expect(hiddenBefore === true, 'WhatsApp\'s browser has no hidden "Download not starting?" line before the tap: ' + hiddenBefore);
    await Promise.all([w.waitForEvent('download', { timeout: 30000 }).catch(() => null), w.click('[data-dl="' + l.vid + '"]')]);
    await w.waitForSelector('#wql-dlhelp:not([hidden])', { state: 'visible', timeout: WAIT });
    const help = await w.$eval('#wql-dlhelp', (e) => ({ t: e.innerText, href: e.querySelector('#wql-chrome').getAttribute('href') }));
    expect(/Open in Chrome/.test(help.t) && /^intent:\/\/.*package=com\.android\.chrome/.test(help.href), 'the Chrome way out: ' + JSON.stringify(help));
    return { library: f1, videoScreen: [label, f2, size], whatsapp: help.t };
  } finally { await ctx2.close(); void code; }
});

on('WQ167', 'off', async (page0, ctx) => {
  let page = page0;
  await L.setMode(ctx, page, 'off');
  await libFromCard(page, ctx, 'Ur167', CODES.UR);
  expect((await L.screen(page)) === 'M15-ch', 'the Urdu library opened ' + (await L.screen(page)));
  const head = await L.inner(page, '.wql-head h2');
  expect(/^سائنس · جماعت/.test(head), 'the chapters\' heading is "' + head + '", not the subject and grade in Urdu');
  // a lesson finished, then the library again (sizes are known on the second open)
  const l = await lesson(ctx, 'Nutrients in Our Food', '4');
  const code = await pickLesson(page, l.vid);
  await finishStored(page, ctx, code, { open: false });
  // the child comes back to the Urdu quiz later (a new tab of the same phone: the library lists are kept per tab for
  // 10 minutes, wq-lib.js TTL) and opens the library again
  const later = await page.context().newPage();
  await openQuiz(later, ctx, CODES.UR); await later.waitForSelector('.wq-scorecard', { state: 'visible', timeout: WAIT });
  await page.close(); page = later;
  await page.click('#wq-more'); await page.waitForSelector(M('M15-ch'), { state: 'attached', timeout: WAIT });
  await sleep(2500);
  const all = (await chaptersShown(page)).flatMap((c) => c.lessons);
  const mine = all.find((v) => v.vid === l.vid);
  expect(mine && mine.done === 'مکمل ✓', 'the finished lesson says "' + (mine && mine.done) + '", not «مکمل ✓»');
  expect(all.every((v) => /ڈاؤن لوڈ/.test(v.dl) && !/Download/.test(v.dl)), 'Download is not in Urdu: ' + all.map((v) => v.dl).join(' | '));
  const sizes = await page.$$eval('.wql-txt small bdi', (bs) => bs.map((b) => ({ t: b.innerText, dir: b.getAttribute('dir') })));
  expect(sizes.some((s) => /MB/.test(s.t)) && sizes.filter((s) => /MB/.test(s.t)).every((s) => s.dir === 'ltr'), 'sizes do not read left to right: ' + JSON.stringify(sizes.slice(0, 3)));
  const mins = await page.$$eval('.wql-txt small', (ss) => ss.map((s) => s.innerText));
  expect(mins.every((m) => !m || /منٹ/.test(m)), 'minutes are not in Urdu: ' + mins.slice(0, 2).join(' | '));
  await page.click('#wql-up'); await page.waitForSelector('.wql-subs', { state: 'visible', timeout: WAIT });
  const tiles = await page.$$eval('.wql-sub', (bs) => bs.map((b) => b.querySelector('b').innerText + ' ' + b.querySelector('small').innerText));
  const grades = await page.$$eval('.wql-g span', (ss) => ss.map((s) => s.innerText));
  expect(tiles.length && tiles.every((t) => /ویڈیوز/.test(t) && !/[A-Za-z]/.test(t)), 'subject tiles are not in Urdu: ' + tiles.join(' | '));
  expect(grades.every((g) => /جماعت|کے جی|نرسری/.test(g)), 'grade names are not in Urdu: ' + grades.join(' | '));
  const nums = await page.$$eval('.wql-sub small bdi, .wql-g span bdi', (bs) => bs.every((b) => b.getAttribute('dir') === 'ltr'));
  expect(nums, 'counts and grade numbers are not isolated left to right');
  return { heading: head, done: mine.done, download: all[0].dl, subjects: tiles, grades };
});

// The hub's library page (/lib/<hub token>) draws into its own section, not the quiz page's #wq.
const LIBM = (m) => '[data-m="' + m + '"]';
const libScreen = (page) => page.$eval('[data-m]', (e) => e.getAttribute('data-m')).catch(() => null);

// ── the hub: its library tile and "Try these next" ─────────────────────────────────────────────────────────────────
// The hub this phone's child reaches from the card: "My quizzes, videos and challenges" (finish's hub_door).
async function hubFromCard(page) {
  await page.waitForSelector('#wq-hubdoor', { state: 'visible', timeout: WAIT });
  await page.click('#wq-hubdoor');
  await page.waitForURL(/\/h\//, { timeout: WAIT });
  await page.waitForSelector(M('H2') + ', ' + M('H1') + ', ' + M('H-lock'), { state: 'attached', timeout: WAIT });
  return L.screen(page);
}

on('WQ154', 'off', async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  const order = await bankOrder(ctx, '3', 'Maths');
  const fr = order.filter((v) => v.clean_chapter === 'Fractions');
  expect(fr.length >= 2, 'the bank has ' + fr.length + ' grade 3 Fractions videos');
  // a grade 3 child finishes a Fractions video (from the library of a grade 3 quiz) and opens the hub
  await libFromCard(page, ctx, 'Rec154', CODES.G3);
  // the grade 3 quiz is Science, which the bank has no grade 3 video of: the library opens on the subjects
  if (!(await page.$('[data-v="' + fr[1].id + '"]'))) {
    if ((await L.screen(page)) === 'M15-ch') { await page.click('#wql-up'); await page.waitForSelector('.wql-subs', { state: 'visible', timeout: WAIT }); }
    await page.click('.wql-sub[data-s="Maths"]'); await page.waitForSelector(M('M15-ch'), { state: 'attached', timeout: WAIT });
  }
  const code = await pickLesson(page, fr[1].id);
  await finishStored(page, ctx, code);
  const m = await hubFromCard(page);
  expect(m === 'H2', 'the hub opened on ' + m);
  const b = await L.boot(page);
  const recs = await page.$$eval('[data-rec]', (bs) => bs.map((x) => ({ title: x.querySelector('b').innerText, meta: x.querySelector('small').innerText, pic: Boolean(x.querySelector('.wq-vtile')) })));
  const label = await page.$$eval('.wq-hlabel', (ls) => ls.map((l) => l.textContent.trim()));
  expect(label.includes('Try these next'), 'the hub has no "Try these next": ' + label.join(' | '));
  expect(recs.length === 3, recs.length + ' recommended videos, not 3: ' + recs.map((r) => r.title).join(' | '));
  const rest = order.filter((v) => v.id !== fr[1].id);
  const want = [...rest.filter((v) => v.clean_chapter === 'Fractions'), ...rest.slice(order.indexOf(fr[fr.length - 1])).filter((v) => v.clean_chapter !== 'Fractions'), ...rest].filter((v, i, a) => a.indexOf(v) === i).slice(0, 3);
  expect(JSON.stringify(recs.map((r) => r.title)) === JSON.stringify(want.map((v) => v.clean_title)), 'the three are ' + recs.map((r) => r.title).join(' | ') + ', not ' + want.map((v) => v.clean_title).join(' | '));
  for (const r of recs) expect(r.pic && /Maths/.test(r.meta) && want.some((v) => r.meta.includes(v.clean_chapter)), 'a card without its picture, subject or chapter: ' + JSON.stringify(r));
  return { finished: fr[1].clean_title, recs: recs.map((r) => r.title + ' — ' + r.meta), boot: Boolean(b),
    note: 'the fill from grade 3\'s other subjects and the no-finish first videos need more grade 3 subjects than the bank fixture carries' };
});

// A hub link's ?k= plays as that child on the name-first landing (identity v2, wq-identity.js), as hub.cjs's taps do.
on('WQ168', 'v2', async (page, ctx) => {
  await L.setMode(ctx, page, 'v2');
  const has = await lesson(ctx, 'Simple Machines: Levers, Wheels and Pulleys', '4');
  // the class already has a code for this lesson (a classmate played it)
  if (!(await lessonCode(ctx, CODES.OPEN, has.quizId))) {
    const ph = await L.newPhone(page);
    try { await libFromCard(ph.page, ctx, 'Hub168a'); await pickLesson(ph.page, has.vid); } finally { await ph.close(); }
  }
  const code = await lessonCode(ctx, CODES.OPEN, has.quizId);
  expect(code, 'the class has no code for "' + has.title + '"');
  await L.finishFast(page, ctx, CODES.OPEN, 'Hub168');
  expect((await hubFromCard(page)) === 'H2', 'the hub did not open on the child');
  await page.waitForSelector('#wq-h-lib', { state: 'visible', timeout: WAIT });
  await page.click('#wq-h-lib');
  await page.waitForURL(/\/lib\//, { timeout: WAIT });
  await page.waitForSelector(LIBM('M15') + ', ' + LIBM('M15-ch'), { state: 'attached', timeout: WAIT });
  const libUrl = page.url();
  const others = await L.rows(ctx, "select distinct split_part(student_name, ' ', 1) from students where student_name is not null and student_name <> '' and student_name not like 'Hub168%' limit 400");
  const body = await text(page);
  const named = others.map((r) => r[0]).filter((n) => n.length > 3 && new RegExp('\\b' + n + '\\b').test(body));
  expect(!named.length, 'other children are named in the library: ' + named.join(', '));
  if ((await libScreen(page)) === 'M15') {
    const subs = await page.$$eval('.wql-sub', (bs) => bs.map((b) => b.getAttribute('data-s')));
    expect(subs.includes('Science'), 'the hub library shows ' + subs.join(', ') + ' for a grade 4 child');
    await page.click('.wql-sub[data-s="Science"]'); await page.waitForSelector(LIBM('M15-ch'), { state: 'attached', timeout: WAIT });
  }
  const starts = [];
  page.on('request', (r) => { if (/\/api\/wq\/videos\/start/.test(r.url())) starts.push(r.url()); });
  await page.click('[data-v="' + has.vid + '"]');
  await page.waitForURL((u) => u.pathname === '/q/' + code, { timeout: WAIT });
  await page.waitForSelector('#wq[data-m]', { state: 'attached', timeout: WAIT }); await sleep(1500);
  expect(!starts.length, 'a lesson the class has a code for asked videos/start');
  const s = await L.stored(page, 'wq_s_' + code);
  expect(s && s.child && s.child.first === 'Hub168', 'the lesson did not start as the hub\'s child: ' + JSON.stringify(s && s.child));
  // a lesson the class has never played: its code first, under the newest quiz the child played from the teacher
  let fresh = null;
  for (const subj of ['Science', 'Urdu']) {
    for (const v of (await bankOrder(ctx, '4', subj)).reverse()) {
      const z = await lesson(ctx, v.clean_title, '4');
      if (!(await lessonCode(ctx, CODES.OPEN, z.quizId))) { fresh = { ...z, subj }; break; }
    }
    if (fresh) break;
  }
  expect(fresh, 'every grade 4 lesson already has a class code on this run: no lesson the class has never played');
  await page.goto(libUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector(LIBM('M15') + ', ' + LIBM('M15-ch'), { state: 'attached', timeout: WAIT });
  if ((await libScreen(page)) === 'M15-ch' && !(await page.$('[data-v="' + fresh.vid + '"]'))) { await page.click('#wql-up'); await page.waitForSelector(LIBM('M15'), { state: 'attached', timeout: WAIT }); }
  if ((await libScreen(page)) === 'M15') { await page.click('.wql-sub[data-s="' + fresh.subj + '"]'); await page.waitForSelector(LIBM('M15-ch'), { state: 'attached', timeout: WAIT }); }
  await page.click('[data-v="' + fresh.vid + '"]');
  await page.waitForURL((u) => /\/q\/[A-Z0-9]+$/.test(u.pathname) && u.pathname !== '/q/' + code, { timeout: WAIT });
  const freshCode = new URL(page.url()).pathname.split('/q/')[1];
  expect((await lessonCode(ctx, CODES.OPEN, fresh.quizId)) === freshCode, 'the new lesson\'s code ' + freshCode + ' is not under the class of the quiz the child played (AB12CD)');
  // a child who has played no quiz from a teacher: told to play one first, and stays in the library
  // (a class-list child of 4-A whom no quiz has seen: Tooba's row copied, as a teacher adds a child — hub.cjs freshKid)
  const kid = await require('./hub.cjs').freshKid(ctx, 'Nopl' + (Date.now() % 100000), 900 + (Date.now() % 90));
  let none = null;
  const T = L.tokens(ctx);
  const ph = await L.newPhone(page);
  try {
    const p3 = ph.page;
    await p3.goto(ctx.baseUrl + '/h/' + T.signHub([kid]), { waitUntil: 'domcontentloaded' });
    await p3.waitForSelector('#wq[data-m]', { state: 'attached', timeout: WAIT });
    if (await p3.$(M('H1'))) { await p3.click('.wq-kid'); await p3.waitForSelector(M('H2'), { state: 'attached', timeout: WAIT }); }
    // the first open's server render is locked (no wq_dv cookie yet); the page then draws the hub: wait for its tile
    await p3.waitForSelector('#wq-h-lib, #wq-h-lib2', { state: 'visible', timeout: WAIT }).catch(() => null);
    const libHref = await p3.$eval('#wq-h-lib, #wq-h-lib2', (a) => a.getAttribute('href')).catch(() => null);
    expect(libHref, 'the hub of a child with no teacher quiz offers no library at all');
    await p3.goto(ctx.baseUrl + libHref, { waitUntil: 'domcontentloaded' });
    await p3.waitForSelector(LIBM('M15') + ', ' + LIBM('M15-ch'), { state: 'attached', timeout: WAIT });
    if ((await libScreen(p3)) === 'M15') { await p3.click('.wql-sub[data-s="Science"]'); await p3.waitForSelector(LIBM('M15-ch'), { state: 'attached', timeout: WAIT }); }
    const before = p3.url();
    await p3.click('[data-v="' + has.vid + '"]');
    await sleep(3000);
    const t = await text(p3);
    expect(p3.url() === before && /Play a quiz from your teacher first/.test(t), 'a child with no teacher quiz was not told to play one first: ' + new URL(p3.url()).pathname.replace(/\/(h|lib)\/[^/?]+/, '/$1/<token>') + ' ' + t.slice(0, 120));
    none = 'told to play one first, still in the library';
  } finally { await ph.close(); }
  return { existing: code, fresh: freshCode, noTeacherQuiz: none };
});

// ── a library question: the bank's own clips, a listen item, the lesson again ─────────────────────────────────────
// A lesson code for a quiz of the bank, under the class of AB12CD, made as the library makes it (videos/start).
async function lessonOn(page, ctx, title, grade, name, from) {
  const l = await lesson(ctx, title, grade);
  await L.finishFast(page, ctx, from || CODES.OPEN, name, { open: false });
  const st = (await L.stored(page, 'wq_s_' + (from || CODES.OPEN))).st;
  const r = await api(page, ctx, 'POST', 'videos/start', { code: from || CODES.OPEN, st, vid: l.vid });
  expect(r.status === 200 && r.json && r.json.code, 'videos/start ' + title + ' -> ' + r.status + ' ' + JSON.stringify(r.json).slice(0, 100));
  return { ...l, code: r.json.code };
}

// L.reachGo starts a first-question target as a new child from the landing; a lesson's page opens on its video, so
// here every target, the first included, is reached the way reachGo reaches a later one (Continue, video done).
async function reachLessonQ(page, ctx, plan, target) {
  const qs = plan.quiz.questions; const at = qs.findIndex((x) => x.qid === target.qid);
  if (at > 0) return L.reachGo(page, ctx, plan, target);
  if (!/^https?:/.test(page.url()) || !page.url().startsWith(ctx.baseUrl)) await page.goto(ctx.baseUrl + '/wq/probe.html', { waitUntil: 'domcontentloaded' });
  const dref = await L.stored(page, 'wq_d');
  const s = await api(page, ctx, 'POST', 'session', { code: plan.code, new: { name: plan.name, cls: String(plan.quiz.grade || ''), force: true }, ...(dref ? { device_ref: dref } : {}) });
  expect(s.status === 200, 'session -> ' + s.status);
  await page.evaluate(([c, st, ch, dev]) => {
    localStorage.setItem('wq_s_' + c, JSON.stringify({ st, child: ch, answers: {}, queue: [], seq: 0, wrong: [], result: null, vt: 0, vdone: 1, counted: true, reason: null, fixed: 0 }));
    if (dev) localStorage.setItem('wq_d', JSON.stringify(dev));
  }, [plan.code, s.json.st, s.json.child || { first: plan.name }, s.json.device_ref || dref || null]);
  await openQuiz(page, ctx, plan.code);
  // nothing answered yet: the landing is "Play as <name>" (or Continue), then the lesson's video, "Go to the questions"
  for (let i = 0; i < 4 && !(await page.$(M('M6') + ' .wq-item')); i++) {
    await page.waitForSelector('#wq-cont, #wq-play-as, #wq-skip, ' + M('M6') + ' .wq-item', { state: 'visible', timeout: WAIT });
    const b = (await page.$('#wq-cont')) || (await page.$('#wq-play-as')) || (await page.$('#wq-skip'));
    if (b) { await b.click(); await sleep(800); }
  }
  await page.waitForSelector(M('M6') + ' .wq-item', { state: 'visible', timeout: WAIT });
  const b = await L.boot(page);
  const q0 = await L.current(page, b.quiz.questions);
  expect(q0.qid === target.qid, 'the page opened on "' + q0.text.slice(0, 40) + '", not the target');
  return { q: q0, qs: b.quiz.questions, boot: b, st: s.json.st };
}

on('WQ185', 'off', async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  await recordPlays(page);
  await page.setViewportSize({ width: 360, height: 740 });
  const l = await lessonOn(page, ctx, 'Forces: Push and Pull', '4', 'Clip185');
  const plan = await L.reachPlan(page, ctx, l.code, 'Clip185b');
  const target = plan.quiz.questions.find((x) => x.audio && x.audio.q && Array.isArray(x.audio.opts) && x.audio.opts.filter(Boolean).length === x.options.length && x.options.length >= 3);
  expect(target, 'the lesson serves no question with the bank\'s own question clip and a clip for every option');
  await reachLessonQ(page, ctx, plan, target);
  await sleep(2500);
  const heard = (await plays(page)).map(keyOf);
  const want = Object.fromEntries(target.options.map((o, i) => [o.slot, keyOf(target.audio.opts[i])]));
  expect(heard.includes(keyOf(target.audio.q)), 'the question was not read in its recorded clip: heard ' + heard.join(', '));
  const speakers = await page.$$eval('.wq-opt, .wq-stile', (bs) => bs.map((b) => ({ slot: b.getAttribute('data-slot') || (b.querySelector('[data-slot]') || {}).getAttribute && b.querySelector('[data-slot]').getAttribute('data-slot'), hear: Boolean(b.querySelector('.wq-ohear, .wq-shear, [data-hear]')) })));
  expect(speakers.length === target.options.length && speakers.every((s) => s.hear), 'not every option shows its own speaker: ' + JSON.stringify(speakers));
  const sel = await page.evaluate(() => { const b = document.querySelector('.wq-ohear, .wq-shear, [data-hear]'); return b ? (b.classList.contains('wq-ohear') ? '.wq-ohear' : b.classList.contains('wq-shear') ? '.wq-shear' : '[data-hear]') : null; });
  const out = [];
  const n = await page.$$eval(sel, (bs) => bs.length);
  for (let i = 0; i < n; i++) {
    const before = (await plays(page)).length;
    const slot = await page.$$eval(sel, (bs, k) => { const b = bs[k]; const o = b.closest('[data-slot]') || b.parentElement.querySelector('[data-slot]'); return o ? o.getAttribute('data-slot') : b.getAttribute('data-slot'); }, i);
    await page.$$eval(sel, (bs, k) => bs[k].click(), i);
    await sleep(700);
    const got = (await plays(page)).slice(before).map(keyOf);
    expect(got.length >= 1 && got.every((k) => k === want[slot]), 'the speaker of option ' + slot + ' played ' + got.join(', ') + ', not its own clip ' + want[slot]);
    expect(!(await page.$('#wq-next')), 'tapping option ' + slot + '\'s speaker answered the question');
    out.push(slot + ':' + got[0]);
  }
  return { question: target.text.slice(0, 50), speakers: out, note: 'English lesson at 360x740; the bank\'s clips are the sandbox rows\' own (public bucket)' };
});

on('WQ186', 'off', async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  await recordPlays(page);
  const l = await lessonOn(page, ctx, 'Alphabet Revision Group Three: G, A, Sh, L, B', '1', 'Lst186', CODES.G1);
  const plan = await L.reachPlan(page, ctx, l.code, 'Lst186');
  const target = plan.quiz.questions.find((x) => /^Listen and tap\.?$/.test(x.text) && x.audio && x.audio.stim);
  expect(target, 'the lesson serves no "Listen and tap." item with its sound');
  await reachLessonQ(page, ctx, plan, target);
  await sleep(4000);
  const heard = (await plays(page)).map(keyOf);
  const optKeys = (target.audio.opts || []).filter(Boolean).map(keyOf);
  expect(heard.some((k) => k === keyOf(target.audio.stim) || k === keyOf(target.audio.q || '')), 'neither the instruction nor the sound was read: ' + heard.join(', '));
  const optsRead = heard.filter((k) => optKeys.includes(k));
  expect(!optsRead.length, 'the options were read before the answer: ' + optsRead.join(', '));
  const tiles = await page.$$eval('.wq-stile', (bs) => bs.length ? bs.map((b) => Boolean(b.querySelector('.wq-shear'))) : [...document.querySelectorAll('.wq-opt')].map((b) => Boolean(b.querySelector('.wq-ohear'))));
  expect(optKeys.length ? tiles.length && tiles.every(Boolean) : true, 'an option has no speaker of its own: ' + JSON.stringify(tiles));
  const before = (await plays(page)).length;
  await page.click('.wq-shear, .wq-ohear'); await sleep(700);
  const one = (await plays(page)).slice(before).map(keyOf);
  expect(one.length && one.every((k) => optKeys.includes(k)), 'an option\'s speaker played ' + one.join(', '));
  expect(!(await page.$('#wq-next')), 'the speaker answered the item');
  return { read: heard, option: one[0] };
});

on('WQ193', 'off', async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  const l = await lessonOn(page, ctx, 'Friction: The Force That Slows Things Down', '4', 'Again193');
  const plan = await L.reachPlan(page, ctx, l.code, 'Again193b');
  const target = plan.quiz.questions[2] || plan.quiz.questions[1];
  const at = await L.reachGo(page, ctx, plan, target);
  await page.waitForSelector('#wq-again', { state: 'visible', timeout: WAIT });
  const label = await L.inner(page, '#wq-again');
  expect(/Watch the lesson again/.test(label), 'the button reads "' + label + '"');
  await page.click('#wq-again');
  await page.waitForSelector('.wq-vagain video', { state: 'attached', timeout: WAIT });
  const v = await page.$eval('.wq-vagain video', (e) => e.getAttribute('src'));
  expect(v && /student-videos\//.test(v), 'the overlay plays ' + v);
  expect(await page.$('.wq-item'), 'the question is gone under the lesson');
  await page.click('.wq-vagain .wq-zclose');
  await page.waitForSelector('.wq-vagain', { state: 'detached', timeout: WAIT });
  const now = await L.current(page, at.qs);
  expect(now.qid === target.qid, 'Close returned to "' + now.text.slice(0, 40) + '", not the same question');
  expect(!(await page.$('#wq-next')) && !(await page.$('.wq-opt.wq-picked, .wq-opt.wq-right')), 'the question is answered after Close');
  // a quiz with no video: no such button
  await page.evaluate(() => localStorage.clear());
  const p2 = await L.reachPlan(page, ctx, CODES.OPEN, 'Again193c');
  await L.reachGo(page, ctx, p2, p2.quiz.questions[1]);
  expect(!(await page.$('#wq-again')), 'a quiz with no video shows "Watch the lesson again"');
  return { lesson: l.title, question: target.text.slice(0, 40), noVideo: 'no button' };
});

// ── a lesson in another language ──────────────────────────────────────────────────────────────────────────────────
on('WQ195', 'off', async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  const ur = await lesson(ctx, 'Murakab Alfaaz (Compound Words)', '4');
  await libFromCard(page, ctx, 'Lang195');
  await page.click('#wql-up'); await page.waitForSelector('.wql-subs', { state: 'visible', timeout: WAIT });
  await page.click('.wql-sub[data-s="Urdu"]'); await page.waitForSelector(M('M15-ch'), { state: 'attached', timeout: WAIT });
  const code = await pickLesson(page, ur.vid);
  const look = await page.evaluate(() => ({ lang: document.documentElement.lang, dir: document.documentElement.dir || getComputedStyle(document.body).direction, root: getComputedStyle(document.getElementById('wq')).direction }));
  expect(look.lang === 'ur' && (look.dir === 'rtl' || look.root === 'rtl'), 'the Urdu lesson\'s page from an English class is ' + JSON.stringify(look) + ', not Urdu right to left');
  const s = await L.stored(page, 'wq_s_' + code);
  expect(s && s.child && s.child.first === 'Lang195', 'the Urdu lesson did not start as the same child: ' + JSON.stringify(s && s.child));
  expect((await rootOf(ctx, code)) === (await rootOf(ctx, CODES.OPEN)), 'the Urdu lesson does not count for the same class');
  // an English lesson tapped from an Urdu class opens in English, left to right
  const ph = await L.newPhone(page);
  try {
    const p2 = ph.page;
    await libFromCard(p2, ctx, 'Lang195u', CODES.UR);
    const en = await lesson(ctx, 'How Magnets Attract and Repel', '4');
    await pickLesson(p2, en.vid);
    const look2 = await p2.evaluate(() => ({ lang: document.documentElement.lang, root: getComputedStyle(document.getElementById('wq')).direction }));
    expect(look2.lang === 'en' && look2.root === 'ltr', 'the English lesson from an Urdu class is ' + JSON.stringify(look2));
    return { urduLesson: look, englishLesson: look2, code };
  } finally { await ph.close(); }
});

// The /quiz reply goes to a family phone bound to a class-list child (hub.cjs family: phone binding, the identity
// switches it needs), so this scenario runs in the roster group with the hub scenarios.
on('WQ196', 'roster', async (page, ctx) => {
  await L.setMode(ctx, page, 'roster');
  const H = require('./hub.cjs');
  const [phone] = H.phonesFor('WQ196');
  const first = 'Lng' + (Date.now() % 100000);
  await H.freshKid(ctx, first, 700 + (Date.now() % 90));
  const name = first + ' Testwala';
  await H.family(ctx, phone, [name], page);
  // the child of the English class plays the teacher's quiz, then an Urdu lesson from the library, to the end
  const done = await H.chipFinish(page, ctx, CODES.OPEN, name, -1);
  const ur = await lesson(ctx, 'Sabqey Aur Lahqey (Prefixes And Suffixes)', '4');
  const played = await apiLesson(page, ctx, CODES.OPEN, done.st, ur.vid);
  expect(played.result && played.result.score, 'the Urdu lesson did not finish: ' + JSON.stringify(played.result).slice(0, 120));
  const lessonLang = (await L.boot(await (async () => { await page.goto(ctx.baseUrl + '/q/' + played.code, { waitUntil: 'domcontentloaded' }); return page; })())).quiz.lang;
  expect(lessonLang === 'ur', 'the lesson played was not an Urdu page (' + lessonLang + ')');
  // /quiz again from the family phone: the reply and its hub stay in English
  const items = await H.whatsapp(ctx, phone, '/quiz');
  expect(items.length >= 1, 'no reply to /quiz');
  const words = items.map((x) => x.txt + ' ' + (x.btns || []).join(' ')).join(' | ');
  expect(!/[\u0600-\u06FF]/.test(words), 'the /quiz reply is not English: ' + words);
  const url = H.hubUrlOf(items);
  expect(url, 'the /quiz reply carries no hub link: ' + words);
  await page.goto(L.local(ctx, url), { waitUntil: 'domcontentloaded' });
  await page.waitForSelector(M('H1') + ', ' + M('H2'), { state: 'attached', timeout: WAIT });
  if (await page.$(M('H1'))) { await page.click('.wq-kid:has-text("' + first + '")'); await page.waitForSelector(M('H2'), { state: 'attached', timeout: WAIT }); }
  await sleep(1500);
  const hubLang = await page.evaluate(() => document.documentElement.lang);
  const hi = await page.evaluate(() => (document.querySelector('.wq-say, .wq-bubble') || document.body).innerText.slice(0, 80));
  expect(hubLang === 'en' && /Hi /.test(await text(page)), 'the hub after an Urdu lesson is ' + hubLang + ': ' + hi);
  return { lesson: [ur.title, lessonLang], quizReply: words.slice(0, 80), hub: hubLang };
});

module.exports = { runs, modes };
