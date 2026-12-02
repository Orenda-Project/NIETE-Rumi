// web-quiz-child-page/keep — keeping every try (app_settings web_quiz_keep_attempts, table quiz_attempts;
// bot/shared/services/quiz/quiz-attempt-log.js). Moved from training.feature @T948 @T949 (bd-q8wt5e.42).
// A finish writes its row in the background (never awaited), so the rows are polled for.
'use strict';
const L = require('./lib.cjs');
const { expect, CODES, sleep } = L;
const modes = {}, runs = {};
const on = (id, mode, fn) => { modes[id] = mode; runs[id] = fn; };
const KEY = 'web_quiz_keep_attempts';

// Two tries of one new child through the page's own API (the same calls the page makes): the first all right, the
// second with question 1 wrong. Returns both finish replies, the session ids and the child.
async function twoTries(page, ctx, name, code) {
  const call = async (method, p, body) => {
    const r = method === 'GET' ? await page.request.get(ctx.baseUrl + '/api/wq/' + p) : await page.request.post(ctx.baseUrl + '/api/wq/' + p, { data: body });
    let json = null; try { json = await r.json(); } catch (_) { /* not JSON */ }
    expect(r.status() === 200, method + ' ' + p.split('?')[0] + ' -> ' + r.status() + ' ' + JSON.stringify(json).slice(0, 140));
    return json;
  };
  const quiz = (await call('GET', 'quiz/' + code)).quiz;
  const s1 = await call('POST', 'session', { code, new: { name, cls: String(quiz.grade || ''), force: true } });
  await call('POST', 'answers', { st: s1.st, a: quiz.questions.map((x) => ({ qid: x.qid, slot: String(x.correct_slot), ms: 1200 })) });
  const f1 = await call('POST', 'finish', { st: s1.st });
  const sid1 = JSON.parse(Buffer.from(s1.st.split('.')[0], 'base64url').toString()).sid;
  const student = await L.one(ctx, 'select student_id from quiz_sessions where id = ' + L.q(sid1));
  const s2 = await call('POST', 'session', { code, chip: s1.child.chip, device_ref: s1.device_ref });
  await call('POST', 'answers', { st: s2.st, a: quiz.questions.map((x, i) => ({ qid: x.qid, slot: i === 0 ? L.wrongSlot(x) : String(x.correct_slot), ms: 1200 })) });
  const f2 = await call('POST', 'finish', { st: s2.st });
  const sid2 = JSON.parse(Buffer.from(s2.st.split('.')[0], 'base64url').toString()).sid;
  return { f1, f2, sid1, sid2, student, n: quiz.questions.length };
}
// The reply's shape and the values a child sees (score, counted, reason, the card's words), minus the ids that differ per child.
function seen(f, name) {
  const shape = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? Object.keys(o).sort().map((k) => k + (o[k] && typeof o[k] === 'object' && !Array.isArray(o[k]) ? '{' + shape(o[k]) + '}' : '')).join(',') : '');
  return { shape: shape(f), score: f.score, counted: f.counted, reason: f.reason || null,
    // the card's own numbers; its name, animal and place among today's finishers belong to the child, not the switch
    card: f.card ? { correct: f.card.correct, total: f.card.total, stars: f.card.stars } : null };
}
const attempts = (ctx, sids) => L.rows(ctx, 'select session_id, correct, total, answers::text, key_version from quiz_attempts where session_id in (' + sids.map(L.q).join(',') + ') order by created_at');
async function waitRows(ctx, sids, n, ms) {
  const t0 = Date.now(); let r = [];
  while (Date.now() - t0 < ms) { r = await attempts(ctx, sids); if (r.length >= n) return r; await sleep(500); }
  return r;
}
async function keepSwitch(ctx, page, value) {
  const now = await L.one(ctx, "select value::text from app_settings where key = " + L.q(KEY));
  if (now === (value === null ? '' : value)) return;
  await L.setFlag(ctx, page, KEY, value, null);   // the hub switches are cached 30 s; setFlag waits it out
}

// @T949 — off (missing, false, or anything but JSON true): nothing is kept and the reply is the same.
on('T949', 'off', async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  const out = {};
  const code = await L.ownCode(ctx, 'KP49AB');
  for (const v of [null, 'false', '"true"']) {
    await keepSwitch(ctx, page, v);
    const name = 'Keepoff' + Math.floor(Math.random() * 1e5);
    const t = await twoTries(page, ctx, name, code);
    const kept = await waitRows(ctx, [t.sid1, t.sid2], 1, 4000);
    expect(!kept.length, 'web_quiz_keep_attempts = ' + v + ': ' + kept.length + ' tries were kept');
    expect(t.f1.score && t.f1.score.correct === t.n && t.f1.counted === true, 'the first finish replied ' + JSON.stringify(t.f1.score));
    out[String(v)] = { kept: 0, first: seen(t.f1, name).score, second: seen(t.f2, name).reason };
  }
  // the result screen of a finish with the switch off
  await L.finishFast(page, ctx, code, 'Keepoffpage' + Math.floor(Math.random() * 1e5));
  out.card = (await page.$eval('.wq-scorecard', (e) => e.innerText.trim())).split('\n').length;
  return out;
});

// @T948 — on: the second try is kept beside the first, the first's row is unchanged, and the reply is what off replies.
on('T948', 'off', async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  await keepSwitch(ctx, page, null);
  const offName = 'Keepref' + Math.floor(Math.random() * 1e5);
  const code = await L.ownCode(ctx, 'KP48AB');
  const ref = await twoTries(page, ctx, offName, code);
  await keepSwitch(ctx, page, 'true');
  try {
    const name = 'Keepon' + Math.floor(Math.random() * 1e5);
    const t = await twoTries(page, ctx, name, code);
    for (const [a, b, which] of [[seen(ref.f1, offName), seen(t.f1, name), 'first'], [seen(ref.f2, offName), seen(t.f2, name), 'second']]) {
      expect(JSON.stringify(a) === JSON.stringify(b), 'the ' + which + ' finish replies differently with the switch on: off ' + JSON.stringify(a).slice(0, 300) + ' · on ' + JSON.stringify(b).slice(0, 300));
    }
    const kept = await waitRows(ctx, [t.sid1, t.sid2], 2, 10000);
    expect(kept.length === 2, kept.length + ' tries kept for the child, not 2');
    const [r1, r2] = kept;
    expect(r1[0] === t.sid1 && r2[0] === t.sid2, 'the tries are not one per sitting: ' + JSON.stringify(kept.map((r) => r[0])));
    expect(Number(r1[1]) === t.n && Number(r1[2]) === t.n, 'the first try is kept as ' + r1[1] + '/' + r1[2]);
    expect(Number(r2[1]) === t.n - 1 && Number(r2[2]) === t.n, 'the second try is kept as ' + r2[1] + '/' + r2[2]);
    const all = await L.rows(ctx, 'select count(*) from quiz_attempts a join quiz_sessions s on s.id = a.session_id where s.student_id = ' + L.q(t.student) + ' and a.quiz_id = s.quiz_id');
    expect(Number(all[0][0]) === 2, 'the child has ' + all[0][0] + ' tries of this quiz kept, not 2');
    // the first try's row after the second finished: answers and score as they were written
    const again = await attempts(ctx, [t.sid1]);
    expect(again.length === 1 && again[0][1] === r1[1] && again[0][3] === r1[3], 'the first try changed after the second');
    const refKept = await attempts(ctx, [ref.sid1, ref.sid2]);
    expect(!refKept.length, 'a try finished with the switch off was kept');
    // the result screen with the switch on: the same card a finish with it off shows
    await L.finishFast(page, ctx, code, 'Keeponpage' + Math.floor(Math.random() * 1e5));
    const card = (await page.$eval('.wq-scorecard', (e) => e.innerText.trim())).split('\n').length;
    return { replies: 'identical to the switch-off replies (shape, score, counted, reason, card)', kept: kept.map((r) => ({ correct: Number(r[1]), total: Number(r[2]), key: r[4] })), cardLines: card };
  } finally { await keepSwitch(ctx, page, null); }
});

module.exports = { runs, modes };
