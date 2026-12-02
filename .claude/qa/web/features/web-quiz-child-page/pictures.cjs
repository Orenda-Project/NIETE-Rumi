// web-quiz-child-page/pictures — which question pictures the page shows, and which questions it leaves out for want of one
// (bd-q8wt5e.42; moved from training.feature @T200 @T245). Each scenario seeds its OWN quiz and code: the bot caches a
// quiz's questions for 5 minutes (web-quiz.service QUIZ_MEDIA_CACHE_MS), so a shared code would be read stale.
'use strict';
const L = require('./lib.cjs');
const { expect, WAIT } = L;
const modes = {}, runs = {};
const on = (id, mode, fn) => { modes[id] = mode; runs[id] = fn; };

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
const PLAIN = [
  ['Which part of a plant makes food using sunlight?', ['Root', 'Leaf', 'Seed', 'Fruit'], 'B'],
  ['Which part carries water from the roots to the leaves?', ['Flower', 'Fruit', 'Stem', 'Seed'], 'C'],
  ['A new plant grows from which part?', ['Seed', 'Leaf', 'Stem', 'Flower'], 'A'],
];
// A quiz of the demo science teacher (the plant quiz's teacher), with its own open code. qs: [text, options, key, media].
async function seedQuiz(ctx, code, topic, qs) {
  const have = await L.one(ctx, 'select quiz_id from quiz_share_codes where code = ' + L.q(code));
  if (have) return have;
  const quizId = await L.one(ctx, "insert into quizzes (teacher_id, quiz_source, topic, grade, subject, status, language, total_students_sent) "
    + "select teacher_id, 'lesson_plan', " + L.q(topic) + ", grade, subject, 'sent', 'en', 0 from quizzes where id = (select quiz_id from quiz_share_codes where code = 'AB12CD') returning id");
  let k = 0;
  for (const [text, opts, key, media] of qs) {
    k += 1;
    await ctx.sql('insert into quiz_questions (quiz_id, question_text, option_a, option_b, option_c, option_d, correct_option, explanation, difficulty_level, sort_order, media) values ('
      + [L.q(quizId), L.q(text), ...[0, 1, 2, 3].map((i) => (opts[i] == null ? 'null' : L.q(opts[i]))), L.q(key), L.q('Because.'), 3, k,
        media ? L.q(JSON.stringify(media)) + '::jsonb' : 'null'].join(', ') + ')');
  }
  await ctx.sql("insert into quiz_share_codes (code, quiz_id, teacher_user_id, teacher_name, topic, language, active, uses_count, created_at) "
    + "select " + L.q(code) + ", " + L.q(quizId) + ", teacher_user_id, teacher_name, " + L.q(topic) + ", 'en', true, 0, now() from quiz_share_codes where code = 'AB12CD'");
  return quizId;
}
async function payload(page, ctx, code) {
  const r = await page.request.get(ctx.baseUrl + '/api/wq/quiz/' + code);
  expect(r.status() === 200, 'GET quiz/' + code + ' -> ' + r.status());
  return (await r.json()).quiz;
}
const find = (quiz, start) => quiz.questions.find((x) => x.text.startsWith(start));

// Land on one question of the page and say whether a question picture is drawn above it.
async function shownPicture(page, ctx, code, q) {
  const r = await L.reachFast(page, ctx, code, (x) => x.qid === q.qid, 'Pic' + Math.floor(Math.random() * 1e5));
  await page.waitForSelector(L.onScreen('M6') + ' .wq-item', { state: 'visible', timeout: WAIT });
  await L.sleep(800);
  return page.evaluate(() => {
    const item = document.querySelector('.wq-item');
    const imgs = [...item.querySelectorAll('img')].filter((i) => !i.closest('.wq-opt') && getComputedStyle(i).display !== 'none');
    return { pictures: imgs.map((i) => i.getAttribute('src')), stem: (item.querySelector('.wq-q, h2, p') || item).innerText.split('\n')[0] };
  }).then((x) => ({ ...x, qid: r.q.qid }));
}

// Play every served question to the results screen, as a new child.
async function playsThrough(page, ctx, code) {
  const fin = await L.finishFast(page, ctx, code, 'Rest' + Math.floor(Math.random() * 1e5));
  const header = await page.$eval('.wq-scorecard', (e) => e.innerText.trim().split('\n').slice(0, 4).join(' | '));
  return { correct: fin.result && fin.result.score && fin.result.score.correct, total: fin.result && fin.result.score && fin.result.score.total, header };
}

// @T200 — a picture judged to contradict or ignore its question is not shown; a question that sends the child to it is left out.
on('T200', 'off', async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  const code = 'PC20AB';
  const pic = (verdict) => ({ language: 'en', question_image: { b64: PNG }, ...(verdict ? { picture_check: { verdict } } : {}) });
  await seedQuiz(ctx, code, 'Picture checks', [
    ['Which part of a plant takes in water from the soil?', ['Root', 'Leaf', 'Flower', 'Stem'], 'A', pic('contradicts')],
    ['Which part of a plant holds the seeds?', ['Root', 'Fruit', 'Leaf', 'Stem'], 'B', pic('ignores')],
    ['Look at the picture. Which part makes the seeds?', ['Root', 'Stem', 'Leaf', 'Flower'], 'D', pic('contradicts')],
    ['Which part of a plant is green and flat?', ['Leaf', 'Root', 'Seed', 'Stem'], 'A', pic('ok')],
    ['Which part of a plant grows under the ground?', ['Leaf', 'Root', 'Flower', 'Fruit'], 'B', pic(null)],
    ...PLAIN,
  ]);
  const quiz = await payload(page, ctx, code);
  const contra = find(quiz, 'Which part of a plant takes in water'), ignores = find(quiz, 'Which part of a plant holds'),
    pointing = find(quiz, 'Look at the picture'), fine = find(quiz, 'Which part of a plant is green'), never = find(quiz, 'Which part of a plant grows under');
  expect(contra && ignores, 'a question with a hidden picture is not served at all: ' + quiz.questions.map((x) => x.text.slice(0, 30)).join(' | '));
  expect(!contra.img && !contra.figure && !ignores.img && !ignores.figure, 'a judged picture is still in the payload: ' + JSON.stringify({ contra: contra.img, ignores: ignores.img }));
  expect(!pointing, 'the "look at the picture" question is served with its picture hidden');
  expect(fine && fine.img && never && never.img, 'a picture judged fine, or never judged, is not shown: ' + JSON.stringify({ fine: fine && fine.img, never: never && never.img }));
  const seenContra = await shownPicture(page, ctx, code, contra);
  expect(!seenContra.pictures.length, 'the page draws a picture over the contradicted question: ' + JSON.stringify(seenContra));
  const seenFine = await shownPicture(page, ctx, code, fine);
  expect(seenFine.pictures.length === 1, 'the page draws no picture over the question judged fine: ' + JSON.stringify(seenFine));
  const end = await playsThrough(page, ctx, code);
  expect(end.total === quiz.questions.length, 'the quiz did not play through: ' + JSON.stringify(end));
  return { served: quiz.questions.length, contradicts: 'text only', ignores: 'text only', pointing: 'left out', fine: fine.img, never: never.img, end,
    whatsapp: 'the WhatsApp quiz reads quiz_questions directly and never questionImageOf/playable (unit: bot/tests/quiz/web-quiz/web-quiz-picture-check.test.js); not on this lane' };
});

// @T245 — an old question that supposes a missing picture is left out; with its picture, or naming none, it is asked.
on('T245', 'off', async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  const code = 'PS24AB';
  const MANTLE = 'If a diagram shows four concentric circles for the layers of the Earth, which circle is the mantle?';
  await seedQuiz(ctx, code, 'Layers of the Earth', [
    [MANTLE, ['The outer one', 'The second one', 'The third one', 'The inner one'], 'B', null],
    [MANTLE.replace('the Earth', 'our planet'), ['The outer one', 'The second one', 'The third one', 'The inner one'], 'B', { language: 'en', question_image: { b64: PNG } }],
    ['Which layer of the Earth do we live on?', ['The crust', 'The core', 'The mantle', 'The sky'], 'A', null],
    ...PLAIN,
  ]);
  const quiz = await payload(page, ctx, code);
  const texts = quiz.questions.map((x) => x.text);
  expect(!texts.includes(MANTLE), 'the question that supposes a missing diagram is served');
  expect(texts.some((t) => t.includes('our planet')), 'the same question WITH its picture is left out');
  expect(texts.includes('Which layer of the Earth do we live on?'), 'a question that names no picture is left out');
  expect(texts.length === 2 + PLAIN.length, texts.length + ' questions served, not ' + (2 + PLAIN.length) + ': ' + texts.join(' | '));
  const end = await playsThrough(page, ctx, code);
  expect(end.total === texts.length, 'the rest of the quiz did not play through: ' + JSON.stringify(end));
  return { served: texts, end, whatsapp: 'the WhatsApp quiz never calls playable() (unit: bot/tests/quiz/web-quiz/web-quiz-picture-supposed.test.js); not on this lane' };
});

module.exports = { runs, modes };
