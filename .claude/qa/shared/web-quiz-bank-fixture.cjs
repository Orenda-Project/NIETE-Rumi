'use strict';
/**
 * web-quiz-bank-fixture — the video-quiz bank and the Grade 3 English lesson-plan quizzes the web lane's child-quiz
 * scenarios read (web-quiz-child-page WQ143-WQ196, WQ289/WQ290; bd-kbo9h0.31.15).
 *
 * The lane's seed keeps student_videos (the lesson bank's videos) but no quizzes: quizzes is a per-teacher table, so it
 * is never in the seed (supabase/baseline/seed-tables.txt). Without a ready video quiz on a video the bot's library
 * leaves the video out (web-quiz-bank.js loadIndex), so the library, "Next in this chapter" and the recommendations
 * were empty and every lesson-bank scenario was BLOCKED. The rows here are REAL sandbox rows, copied read-only:
 *
 *   node .claude/qa/shared/web-quiz-bank-fixture.cjs capture --env <sandbox env file>   # SUPABASE_URL + service key
 *
 * writes .claude/qa/fixtures/web/web-quiz-bank.json (GET requests only). A run then inserts them before any scenario
 * (seed(ctx), from the driver's run-wide `before`): the bot reads the bank once and keeps it 10 minutes, so the rows
 * must be there before its first read. Lesson-plan quizzes belong to a teacher: the fixture keeps no teacher id, and
 * insertSql() hangs them on the run's demo teacher. lesson_plan_id is dropped (no lesson_plans row on the lane).
 */
const fs = require('fs');
const path = require('path');

const FIXTURE = path.resolve(__dirname, '..', 'fixtures', 'web', 'web-quiz-bank.json');

// The lesson bank's chapters the scenarios walk: grade, subject, chapter (student_videos.clean_chapter).
const CHAPTERS = [
  ['4', 'Science', 'Electricity and Magnetism'],  // the demo quiz AB12CD is grade 4 Science: its own subject's chapters
  ['4', 'Science', 'Food and Health'],
  ['4', 'Science', 'Forces and Machines'],
  ['4', 'Urdu', 'Alfaaz'],                        // an Urdu lesson tapped from an English class (WQ195/WQ196)
  ['3', 'Maths', 'Fractions'],                    // "Try these next" after a grade 3 Fractions video (WQ154)
  ['3', 'Maths', 'Multiplication and Division'],
  ['1', 'English', 'Alphabet Revision'],          // listen items with the bank's own recorded clips (WQ185/WQ186)
];
const QUIZ_COLS = ['id', 'quiz_source', 'topic', 'grade', 'subject', 'status', 'created_at', 'video_id', 'language', 'meta'];
const Q_COLS = ['id', 'quiz_id', 'question_text', 'option_a', 'option_b', 'option_c', 'option_d', 'correct_option', 'explanation',
  'misconception_feedback', 'distractor_misconceptions', 'difficulty_level', 'sort_order', 'created_at', 'media', 'option_feedback',
  'render_pattern', 'external_id'];

function readEnv(file) {
  const out = {};
  for (const l of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = /^([A-Z_][A-Z0-9_]*)=(.*)$/.exec(l.trim());
    if (m) out[m[1]] = m[2].replace(/^"|"$/g, '');
  }
  return out;
}

// What the sandbox's own read-aloud recording job wrote on a quiz (meta.web_one, meta.web.audio*): keys into the
// sandbox's quiz-audio bucket, which this lane's file store does not hold. Left out, so the page reads aloud as it does
// for every demo quiz (web_quiz_audio_enabled is off on the lane); the bank's own clips (quiz_questions.media) stay.
function withoutRecordings(z) {
  const meta = { ...(z.meta || {}) };
  delete meta.web_one;
  if (meta.web && typeof meta.web === 'object') {
    meta.web = Object.fromEntries(Object.entries(meta.web).filter(([k]) => !/^audio/.test(k)));
    if (!Object.keys(meta.web).length) delete meta.web;
  }
  return { ...z, meta };
}

async function capture(envFile) {
  const env = readEnv(envFile);
  const get = async (p) => {
    const r = await fetch(env.SUPABASE_URL + '/rest/v1/' + p, { headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: 'Bearer ' + env.SUPABASE_SERVICE_ROLE_KEY } });
    if (!r.ok) throw new Error('GET ' + p.split('?')[0] + ' -> ' + r.status);
    return r.json();
  };
  const ref = (/^https?:\/\/([a-z0-9]+)\./.exec(env.SUPABASE_URL) || [])[1];
  const videos = [];
  for (const [g, s, ch] of CHAPTERS) {
    const rows = await get('student_videos?select=id&migration_status=eq.done&superseded_by=is.null&grade=eq.' + g + '&subject=eq.' + encodeURIComponent(s) + '&clean_chapter=eq.' + encodeURIComponent(ch));
    videos.push(...rows.map((r) => r.id));
  }
  const vq = await get('quizzes?select=' + QUIZ_COLS.join(',') + '&quiz_source=eq.video&status=eq.ready&video_id=in.(' + videos.join(',') + ')&order=id');
  // Grades 1-5 English lesson-plan quizzes of grade 3 (the practice door's source quiz and its pool, pool.repo.js)
  // (a class's evening round is an lp_v8 row too: the class-link driver seeds those; they are left out here)
  const lp = (await get('quizzes?select=' + QUIZ_COLS.join(',') + '&quiz_source=eq.lp_v8&grade=eq.3&subject=ilike.*english*&status=in.(ready,sent,report_sent)&order=id'))
    .filter((z) => !(z.meta && z.meta.source === 'evening_round'));
  const quizzes = [...vq, ...lp].map(withoutRecordings);
  const questions = await get('quiz_questions?select=' + Q_COLS.join(',') + '&quiz_id=in.(' + quizzes.map((z) => z.id).join(',') + ')&order=quiz_id,sort_order,id');
  const out = {
    _comment: 'Real sandbox rows, copied read-only by .claude/qa/shared/web-quiz-bank-fixture.cjs capture (bd-kbo9h0.31.15). No teacher id: insertSql() hangs lesson-plan quizzes on the run\'s demo teacher.',
    source: 'sandbox:' + ref, pulled_at: new Date().toISOString(), chapters: CHAPTERS,
    quizzes, questions,
  };
  fs.mkdirSync(path.dirname(FIXTURE), { recursive: true });
  fs.writeFileSync(FIXTURE, JSON.stringify(out, null, 1) + '\n');
  return { quizzes: quizzes.length, video: vq.length, lp: lp.length, questions: questions.length };
}

const lit = (v) => (v == null ? 'null' : typeof v === 'object' ? "'" + JSON.stringify(v).replace(/'/g, "''") + "'::jsonb" : "'" + String(v).replace(/'/g, "''") + "'");

/** The INSERTs for a fixture. Idempotent (on conflict do nothing). A video quiz is inserted only when the run's seed
 * has its student_videos row (the foreign key); a lesson-plan quiz is the demo teacher's (teacherIdSql). */
function insertSql(fx, teacherIdSql) {
  const out = ['begin;'];
  for (const z of fx.quizzes) {
    const cols = [...QUIZ_COLS, 'teacher_id'];
    const vals = QUIZ_COLS.map((c) => lit(z[c])).concat(z.quiz_source === 'video' ? 'null' : '(' + teacherIdSql + ')');
    const guard = z.video_id ? ' where exists (select 1 from student_videos where id = ' + lit(z.video_id) + ')' : '';
    out.push('insert into quizzes (' + cols.join(', ') + ') select ' + vals.join(', ') + guard + ' on conflict (id) do nothing;');
  }
  for (const q of fx.questions) {
    out.push('insert into quiz_questions (' + Q_COLS.join(', ') + ') select ' + Q_COLS.map((c) => lit(q[c])).join(', ')
      + ' where exists (select 1 from quizzes where id = ' + lit(q.quiz_id) + ') on conflict (id) do nothing;');
  }
  out.push('commit;');
  return out.join('\n');
}

function load() { return JSON.parse(fs.readFileSync(FIXTURE, 'utf8')); }

// The demo teacher (bot/scripts/e2e/portal-demo-seed.js): the teacher of the demo quiz AB12CD.
const DEMO_TEACHER_SQL = "select teacher_user_id from quiz_share_codes where code = 'AB12CD'";

/** Insert the fixture into this run's database (ctx.sql from web-runner). Returns the counts the database holds. */
async function seed(ctx) {
  await ctx.sql(insertSql(load(), DEMO_TEACHER_SQL));
  const n = String(await ctx.sql("select (select count(*) from quizzes where quiz_source = 'video' and status = 'ready') || '|' || (select count(*) from quizzes where quiz_source = 'lp_v8')")).split('|');
  return { video: Number(n[0]), lp: Number(n[1]) };
}

module.exports = { FIXTURE, CHAPTERS, QUIZ_COLS, Q_COLS, insertSql, load, seed, DEMO_TEACHER_SQL };

if (require.main === module) {
  const [cmd, flag, file] = process.argv.slice(2);
  if (cmd !== 'capture' || flag !== '--env' || !file) { console.error('usage: web-quiz-bank-fixture.cjs capture --env <sandbox env file>'); process.exit(2); }
  capture(file).then((n) => console.log(JSON.stringify(n)), (e) => { console.error(e.message); process.exit(1); });
}
