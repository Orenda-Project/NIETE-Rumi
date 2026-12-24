// teacher-training-weak-signal — TT06 and TT07: a part's quick check on a connection that drops. Joined to the generated
// teacher-training driver by .claude/qa/web/gen_page_features.py (EXTRA).
//
// The page, the routes, the paper and the marking are the real ones; only the connection is played with, in the browser.
//   TT06  answers checked by the server. The first send reaches the server but its reply never comes back, the hard case:
//         after 20 s the page sends the answer again and shows the mark the server already saved, once. Then every send is
//         cut: after the third the screen says "Not sent", and Check works again when the signal is back.
//   TT07  training_quiz_phone_marking on for the demo teacher only. The browser goes offline once the paper is open: every
//         answer is marked on the phone, Submit waits, and with the signal back the answers are saved in order and marked
//         by the server.
// Each run deletes the attempts it opened and puts the switch back.
'use strict';
const { DEMO, expect, asRole, setSetting, watch } = require('../lib.cjs');

const KEY = 'training_quiz_phone_marking';
const PART = '2';
const at = (id) => '[data-testid="' + id + '"]';
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const lines = (out) => String(out || '').split('\n').filter(Boolean);
const TEACHER = '(select id from users where phone_number = ' + q('92' + DEMO.teacher.slice(1)) + ')';
const ATTEMPTS = 'training_assessment_attempts where user_id = ' + TEACHER + " and quiz_kind = 'training_module' and training_module_id = " + PART;

// what the server has saved for this attempt, in the order it was saved: index|question|answer|right
const saved = async (ctx, attempt) => lines(await ctx.sql('select question_index, question_id, chosen_option, is_correct '
  + 'from training_assessment_answers where attempt_id = ' + q(attempt) + ' order by answered_at, question_index'));
const onQuestion = (page, n, total) => page.waitForFunction(([a, b]) => new RegExp('(^|\\D)' + a + '\\s*/\\s*' + b + '(\\D|$)')
  .test(document.body.innerText), [n, total], { timeout: 10000 });
const choice = (question, value) => at('choice-' + question.options.findIndex((o) => o.value === value));

// Open the part's quick check as the demo teacher and drive it with the paper the server served.
async function quickCheck(page, ctx, phoneMarking, drive) {
  const had = lines(await ctx.sql('select id from ' + ATTEMPTS));
  const before = lines(await ctx.sql('select value from app_settings where key = ' + q(KEY)))[0];
  try {
    await setSetting(ctx, KEY, phoneMarking ? JSON.stringify([await ctx.sql('select ' + TEACHER)]) : 'false');
    const seen = watch(page);
    await asRole(page, ctx, 'teacher', 'teacherV2');
    const [start] = await Promise.all([
      page.waitForResponse((r) => /\/quiz-attempts\/start$/.test(new URL(r.url()).pathname), { timeout: 45000 }),
      page.goto(ctx.baseUrl + '/portal/teacher/training/unit/' + PART + '/quiz', { waitUntil: 'domcontentloaded' }),
    ]);
    const paper = await start.json();
    expect(paper.success && paper.questions.length > 2, 'the quick check of part ' + PART + ' did not open: ' + start.status() + ' ' + (paper.error || ''));
    await page.waitForSelector(at('training-quiz-check'), { timeout: 15000 });
    await onQuestion(page, 1, paper.questions.length);
    const out = await drive(paper);
    expect(!seen.errors.length, 'uncaught page error: ' + seen.errors[0]);
    return out;
  } finally {
    await page.context().setOffline(false).catch(() => {});
    await (before ? setSetting(ctx, KEY, before.replace(/'/g, "''")) : ctx.sql('delete from app_settings where key = ' + q(KEY))).catch(() => {});
    await ctx.sql('delete from ' + ATTEMPTS + (had.length ? ' and id not in (' + had.map(q).join(', ') + ')' : '')).catch(() => {});
  }
}

module.exports = [{
  id: 'TT06',
  title: 'Teacher app v2: on a weak signal a quick-check answer is sent again, and "Not sent" comes within a minute',
  run: (page, ctx) => quickCheck(page, ctx, false, async (paper) => {
    const total = paper.questions.length;
    expect(paper.questions.every((x) => !('key' in x)), 'an answer key was sent with phone marking off');
    let line = 'reply lost'; // 'reply lost' | 'cut' | 'up'
    let sends = [];
    await page.route((url) => /\/quiz-attempts\/[^/]+\/answer$/.test(url.pathname), async (route) => {
      sends.push(Date.now());
      if (line === 'cut') await route.abort('internetdisconnected');
      else if (line === 'reply lost' && sends.length === 1) await route.fetch(); // the server saves it; the page never hears
      else await route.continue();
    });

    // question 1: the first send gets no reply, the second is marked
    await page.click(at('choice-0'));
    await page.click(at('training-quiz-check'));
    await page.waitForSelector(at('training-quiz-verdict'), { timeout: 45000 });
    const waited = sends[1] - sends[0];
    expect(sends.length === 2 && waited >= 20000 && waited < 30000, 'sent ' + sends.length + ' time(s), the second after ' + waited + ' ms, not once more after about 20 s');
    const mark = (await page.locator(at('training-quiz-verdict')).innerText()).trim();
    const first = await saved(ctx, paper.attempt.id);
    expect(first.length === 1, 'an answer sent twice is saved ' + first.length + ' times');
    expect(mark === (first[0].endsWith('|t') ? 'Correct' : 'Not correct'), 'the screen says "' + mark + '" and the server saved ' + first[0]);
    await page.click(at('training-quiz-next'));
    await onQuestion(page, 2, total);

    // question 2: no send gets through
    line = 'cut'; sends = [];
    const tapped = Date.now();
    await page.click(at('choice-0'));
    await page.click(at('training-quiz-check'));
    await page.getByText('Not sent', { exact: true }).waitFor({ timeout: 60000 });
    const gaveUp = Date.now() - tapped;
    expect(sends.length === 3, '"Not sent" came after ' + sends.length + ' tries, not three');
    expect(await page.locator(at('training-quiz-verdict')).count() === 0, 'an answer that was never sent is marked');
    expect((await saved(ctx, paper.attempt.id)).length === 1, 'an answer that was never sent is saved');

    // the signal is back: the same answer, one more tap
    line = 'up';
    expect(await page.locator(at('training-quiz-check')).isEnabled(), 'Check cannot be tapped again');
    await page.click(at('training-quiz-check'));
    await page.waitForSelector(at('training-quiz-verdict'), { timeout: 20000 });
    expect(await page.getByText('Not sent', { exact: true }).count() === 0, '"Not sent" stays after the answer went through');
    expect((await saved(ctx, paper.attempt.id)).length === 2, 'the answer sent after "Not sent" is not saved');
    return { questions: total, sentAgainAfterMs: waited, notSentAfterMs: gaveUp };
  }),
}, {
  id: 'TT07',
  title: 'Teacher app v2: with phone marking on, a quick check is marked at once and finishes when the signal returns',
  run: (page, ctx) => quickCheck(page, ctx, true, async ({ attempt, questions }) => {
    const total = questions.length;
    expect(questions.every((x) => typeof x.key === 'string' && x.key), 'a question came without its key with phone marking on');
    // question 1 wrong, the rest right: both marks are seen, and the part is not passed
    const picks = questions.map((x, i) => (i ? x.key.split(',') : [x.options.map((o) => o.value).find((v) => !x.key.split(',').includes(v))]));
    expect(picks[0][0], 'question 1 has no wrong answer to pick');

    await page.context().setOffline(true);
    const marks = [];
    for (let i = 0; i < total; i++) {
      await onQuestion(page, i + 1, total);
      for (const v of picks[i]) await page.click(choice(questions[i], v));
      await page.click(at('training-quiz-check'));
      marks.push((await page.locator(at('training-quiz-verdict')).innerText({ timeout: 2000 })).trim());
      if (i < total - 1) await page.click(at('training-quiz-next'));
    }
    expect(marks[0] === 'Not correct' && marks.slice(1).every((m) => m === 'Correct'), 'the phone marked ' + marks.join(', '));

    // Submit with no signal: said so, kept on the phone in order, nothing on the server
    await page.click(at('training-quiz-submit'));
    await page.getByText('Saved · sends when online', { exact: true }).waitFor({ timeout: 45000 });
    const kept = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]').map((a) => a.question_id).join(), 'quick-check-outbox:' + attempt.id);
    expect(await kept() === questions.map((x) => x.id).join(), 'the phone keeps answers ' + await kept());
    expect((await saved(ctx, attempt.id)).length === 0, 'an answer reached the server with no signal');

    // the signal returns: saved in question order, marked by the server, and the result
    await page.context().setOffline(false);
    await page.waitForSelector(at('training-quiz-result'), { timeout: 60000 });
    const got = await saved(ctx, attempt.id);
    const want = questions.map((x, i) => [i, x.id, picks[i].join(), i ? 't' : 'f'].join('|'));
    expect(got.join(' ') === want.join(' '), 'the server saved ' + got.join(' ') + ', not ' + want.join(' '));
    expect(await kept() === '', 'answers are still waiting on the phone after the result');
    const result = (await page.locator(at('training-quiz-result')).textContent()).replace(/\s+/g, ' ');
    expect(new RegExp('(^|\\D)' + (total - 1) + '\\s*/\\s*' + total).test(result) && /Not passed/.test(result), 'the result reads "' + result + '"');
    const rows = await page.locator('[data-testid^="training-quiz-result-q-"]').allInnerTexts();
    expect(rows.length === total && rows.every((t, i) => /Not correct/.test(t) === (i === 0)), 'the result rows read ' + rows.join(' / ').replace(/\s+/g, ' '));
    return { questions: total, marks, result };
  }),
}];
