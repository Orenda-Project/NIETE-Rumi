'use strict';
/**
 * training T958 — the nightly answer-key check on a server with one database, on the mock lane.
 *
 * The check (bot quiz-key-review.service.js) reads a read copy of the database and is off where there is none.
 * app_settings "jobs_read_main_database" lists the jobs that may read the server's own database instead. The lane IS
 * that server: one database, no read copy. quiz-job.js runs the check at 02:10 Pakistan time of a night still to come,
 * never today's: the stack's own hourly check works on today's date, so the two cannot meet. What happened is read off
 * the check's own answer and the review queue (quiz_item_reviews).
 *
 * Seeds: a class quiz 25 children finished (seed-class-quiz --plays) and their answers to its first question, as the
 * bot stores them. Everything is put back in `finally`.
 */
const path = require('path');

const ID = 'T958';
const NAME = 'On a server with one database, the nightly answer-key check runs only when the list names it';
const JOB = 'quiz_key_review_job';          // the check's own settings key, and its name in the list
const LIST = 'jobs_read_main_database';
const TICK = 'quiz_key_review:v1:tick';     // the hourly claim; the once-a-night marker is MARKER + the Pakistan date
const MARKER = 'quiz_key_review:v1:run:';
const CHILDREN = 25;
const ON_ONE_WRONG = 16;

/** 02:10 Pakistan time (21:10 UTC the evening before), `nights` days on: always a Pakistan date after today's. Pure. */
const nightAt = (nights, from = new Date()) =>
  new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate() + nights, 21, 10)).toISOString();
const pakistanDate = (iso) => new Date(Date.parse(iso) + 5 * 3600 * 1000).toISOString().slice(0, 10);
const wrongFor = (key) => (key === 'D' ? 'A' : String.fromCharCode(key.charCodeAt(0) + 1));
/** The children's answers to a question whose key is `key`: 16 on one wrong option, 6 right, 3 elsewhere. Pure. */
function picksFor(key) {
  const wrong = wrongFor(key);
  const [x, y] = ['A', 'B', 'C', 'D'].filter((o) => o !== key && o !== wrong);
  return [...Array(ON_ONE_WRONG).fill(wrong), ...Array(6).fill(key), x, x, y];
}

async function run({ api, rec, want, dbJson, seenIds }) {
  if (!want(ID) || seenIds.has(ID)) return;
  const t0 = Date.now();
  const R = (verdict, ev) => { if (!seenIds.has(ID)) rec(ID, NAME, verdict, ev, Date.now() - t0); };
  const ENGINE = path.join(__dirname, '..', 'engine', 'bin');
  const DBT = require(path.join(ENGINE, 'db-target.cjs'));
  const SC = require(path.join(ENGINE, 'stack-control.cjs'));
  if (!DBT.canFlipGlobal() || !SC.runDir()) return R('BLOCKED', { reason: 'GLOBAL_SWITCH: the list of jobs is one setting for the whole server, flipped only on the run\'s own local database and stack (E2E_LOCAL_DB=1, RUN_DIR)' });

  const { url, key } = DBT.dbCreds();
  const rest = async (method, q, body, prefer) => {
    const r = await fetch(`${url}/rest/v1/${q}`, { method, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}) } });
    const txt = await r.text();
    if (!r.ok) throw new Error(`${method} ${q.split('?')[0]} ${r.status}: ${txt.slice(0, 160)}`);
    return txt ? JSON.parse(txt) : null;
  };
  const night = nightAt(1), next = nightAt(2);
  const redisKeys = [TICK, MARKER + pakistanDate(night), MARKER + pakistanDate(next)];
  try {
    const quiz = dbJson('seed-class-quiz', ['--language', 'en', '--plays', String(CHILDREN)]);
    if (!quiz || !quiz.quizId) return R('BLOCKED', { reason: 'seed-class-quiz wrote no quiz: ' + JSON.stringify(quiz).slice(0, 160) });
    const [q1] = await rest('GET', `quiz_questions?quiz_id=eq.${quiz.quizId}&sort_order=eq.1&select=id,correct_option`);
    const kids = await rest('GET', `quiz_sessions?quiz_id=eq.${quiz.quizId}&select=id&order=parent_phone`);
    const answers = picksFor(q1.correct_option);
    await rest('POST', 'quiz_answers', kids.map((k, i) => ({ session_id: k.id, question_id: q1.id, selected_option: answers[i], is_correct: answers[i] === q1.correct_option })), 'return=minimal');

    const queue = () => rest('GET', `quiz_item_reviews?question_id=eq.${q1.id}&select=reason,status,key_at_flag,top_wrong_option,answers_n,top_wrong_n,right_n,first_flagged_on,last_seen_on`);
    const check = async (now) => {
      const r = await SC.job('run', 'quiz_key_review', quiz.quizId, { now });
      if (!r || !r.ok || !r.result) throw new Error('quiz-job.js did not run the check: ' + JSON.stringify(r).slice(0, 200));
      return r.result;
    };
    const set = async (k, v) => { const r = await api.setAppSetting(k, v, { settleMs: 0 }); if (!r.ok) throw new Error(`could not set ${k}: ${r.err || r.status}`); };
    const isOff = (r) => r.outcome === 'off' && r.reason === 'no_replica';

    await SC.redis(['DEL', ...redisKeys]);
    await set(JOB, true);
    const listAtStart = await rest('GET', `app_settings?key=eq.${LIST}&select=value`);   // no row: a server as it ships

    const unlisted = await check(night), queue1 = await queue();
    await set(LIST, [JOB]);
    const listed = await check(night), queue2 = await queue();
    await set(LIST, []);
    const takenOff = await check(next), queue3 = await queue();

    const row = queue2[0] || {};
    const checks = {
      children: kids.length === CHILDREN && listAtStart.length === 0,
      offUnlisted: isOff(unlisted) && queue1.length === 0,
      ranWhenListed: listed.outcome === 'ran',
      inQueueOnce: queue2.length === 1 && row.status === 'open' && row.key_at_flag === q1.correct_option && row.top_wrong_option === wrongFor(q1.correct_option)
        && row.answers_n === CHILDREN && row.top_wrong_n === ON_ONE_WRONG,
      offWhenTakenOff: isOff(takenOff) && JSON.stringify(queue3) === JSON.stringify(queue2),
    };
    R(Object.values(checks).every(Boolean) ? 'PASS' : 'FAIL', { checks, unlisted, listed, takenOff, queue: queue2 });
  } catch (e) {
    R('BLOCKED', { reason: 'the answer-key block threw: ' + String((e && e.message) || e).slice(0, 260) });
  } finally {
    await SC.redis(['DEL', ...redisKeys]);
    // whatever else the check found on that night to come; my question's own row goes with its quiz
    try { await rest('DELETE', `quiz_item_reviews?first_flagged_on=eq.${pakistanDate(night)}`, undefined, 'return=minimal'); } catch (_) { /* the run's database is dropped with the run */ }
    try { api.db('seed-class-quiz', ['--restore']); } catch (_) { /* same */ }
    await api.restoreAppSettings({ settleMs: 0 });
  }
}

module.exports = { run, OWNED: [ID], NAMES: { [ID]: NAME }, JOB, LIST, TICK, nightAt, picksFor, wrongFor };
