// lessons-seed — the reference rows the Lesson Plans scenarios need and the web lane's demo database lacks
// (bd-kbo9h0.31.14). Not a feature: web-runner only loads features/<name>.cjs.
//
// Two committed fixtures, each the SANDBOX's own rows, copied read-only (`node lessons-seed.cjs pull`):
//   · assessment-topics.json — the grades 1–5 curriculum matrix (assessment_topics, ICT, current) for the grade+subjects
//     the goal scenarios name. "Make my own" reads its official learning outcomes from it (bot lp612-own-goal.store
//     k5Rows); the demo seed has no rows, so GET /lp612/own/goals answered 0 outcomes for every grades 1–5 subject.
//   · lp612-segments.json — three whole grades 6–12 chapters (niete_lp612_segments): Grade 7 and Grade 8 General
//     Science chapter 1 and Grade 10 Chemistry chapter 5 (two lessons whose FBISE SLOs mix Summative and Formative,
//     the rest not). The demo catalogue carried one lesson per grade, so no chapter had a next lesson and those
//     subjects did not exist.
// ensure(ctx) inserts both into THIS run's own database (insert … on conflict do nothing) and keeps them for the rest
// of the run: own plans, renders and deliveries reference segments, and the run's database is dropped at the end.
// Guard: tests/setup/web-lane-lessons-seed.test.js (every row fits the baseline schema; the scenarios' picks are there).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const DIR = path.join(__dirname, '..', '..', 'fixtures', 'web', 'niete', 'teacher-lessons');
const FIXTURES = [
  { table: 'assessment_topics', file: path.join(DIR, 'assessment-topics.json'), key: 'topic_id' },
  { table: 'niete_lp612_segments', file: path.join(DIR, 'lp612-segments.json'), key: 'segment_id' },
];
// What `pull` copies: the grade+subject pairs the goal scenarios open (OWN05/GOAL06-14/OWN10-11/MKO04: Grade 3 Maths;
// GOAL04: Grade 4 Maths; GOAL17: Grade 5 English; GOAL18: Grade 3 English; GOAL20: Grade 4 Urdu), and the chapters.
const TOPICS = [[3, 'maths'], [4, 'maths'], [3, 'english'], [5, 'english'], [4, 'urdu']];
const CHAPTERS = [[7, 'General Science', 'c01'], [8, 'General Science', 'c01'], [10, 'Chemistry', 'c05']];

const rowsOf = (f) => JSON.parse(fs.readFileSync(f.file, 'utf8')).rows;
const dollar = (s) => { let t = 'q'; while (s.includes('$' + t + '$')) t += 'q'; return '$' + t + '$' + s + '$' + t + '$'; };

/** The SQL that puts a fixture's rows in place (rows already there are left as they are). */
function insertSql(f, rows = rowsOf(f)) {
  return 'insert into public.' + f.table + ' select * from json_populate_recordset(null::public.' + f.table + ', '
    + dollar(JSON.stringify(rows)) + '::json) on conflict (' + f.key + ') do nothing;\n';
}

let done = null; // one run = one database: seeded once
/** Insert both fixtures into the run's own database (the runner's WEB_PSQL / WEB_PG_PORT / WEB_DB_NAME). */
function ensure(env = process.env) {
  if (done && done.db === env.WEB_DB_NAME) return done;
  if (!env.WEB_DB_NAME) throw new Error('no run database (WEB_DB_NAME): the lessons seed is written only to the run\'s own database');
  const file = path.join(os.tmpdir(), 'lessons-seed-' + process.pid + '.sql');
  fs.writeFileSync(file, FIXTURES.map((f) => insertSql(f)).join(''));
  try {
    execFileSync(env.WEB_PSQL || 'psql', ['-h', '127.0.0.1', '-p', env.WEB_PG_PORT || '54329', '-U', 'postgres', '-d', env.WEB_DB_NAME,
      '-v', 'ON_ERROR_STOP=1', '-q', '-f', file], { stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    throw new Error('the lessons seed failed on the run database: ' + String((e.stderr && e.stderr.toString()) || e.message).trim().split('\n').slice(-2).join(' | '));
  } finally { fs.rmSync(file, { force: true }); }
  done = { db: env.WEB_DB_NAME, rows: Object.fromEntries(FIXTURES.map((f) => [f.table, rowsOf(f).length])) };
  return done;
}

// --- pull: refresh the fixtures from the sandbox, read-only (a maintainer's step; needs `railway login`) ----------
function sandboxUrl() {
  const kv = execFileSync('railway', ['variables', '-p', 'NIETE-Rumi Staging', '-s', 'bot', '--environment', 'sandbox', '--kv'], { encoding: 'utf8' });
  const url = ((kv.match(/^DATABASE_URL=(.*)$/m) || [])[1] || '').replace(/["']/g, '');
  // the sandbox project ref (the same assertion bot/scripts/e2e/local-db.sh sandbox_source makes)
  if (!/olvritwoqujtjvwfulbh/.test(url)) throw new Error('REFUSED: the DATABASE_URL railway gave is not the sandbox\'s');
  return url.replace(/(pooler\.supabase\.com):6543/, '$1:5432');
}
function pull() {
  const url = sandboxUrl();
  const q = (s) => "'" + s.replace(/'/g, "''") + "'";
  const read = (sql) => JSON.parse(execFileSync('psql', [url, '-X', '-Atc', sql], { encoding: 'utf8', maxBuffer: 64 << 20,
    env: { ...process.env, PGOPTIONS: '-c default_transaction_read_only=on' } }).trim() || '[]');
  const topics = read('select coalesce(json_agg(t order by grade, subject, sort_order, topic_id), \'[]\') from public.assessment_topics t '
    + "where is_current and curriculum = 'ict' and (" + TOPICS.map(([g, s]) => '(grade = ' + g + ' and subject = ' + q(s) + ')').join(' or ') + ')');
  const segs = read('select coalesce(json_agg(s order by grade, subject, chapter_key, order_index), \'[]\') from public.niete_lp612_segments s '
    + "where is_current and curriculum = 'ict' and (" + CHAPTERS.map(([g, s, c]) => '(grade = ' + g + ' and subject = ' + q(s) + ' and chapter_key = ' + q(c) + ')').join(' or ') + ')');
  const at = new Date().toISOString().slice(0, 10);
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(FIXTURES[0].file, JSON.stringify({ _comment: 'The sandbox\'s assessment_topics rows (ICT, current) for ' + TOPICS.map(([g, s]) => 'Grade ' + g + ' ' + s).join(', ')
    + ', read ' + at + ' by .claude/qa/web/flows/lessons-seed.cjs pull. Inserted into the web lane\'s run database by ensure(). Guard: tests/setup/web-lane-lessons-seed.test.js.', rows: topics }, null, 1) + '\n');
  fs.writeFileSync(FIXTURES[1].file, JSON.stringify({ _comment: 'The sandbox\'s niete_lp612_segments rows (ICT, current) of ' + CHAPTERS.map(([g, s, c]) => 'Grade ' + g + ' ' + s + ' ' + c).join(', ')
    + ', read ' + at + ' by .claude/qa/web/flows/lessons-seed.cjs pull. Inserted into the web lane\'s run database by ensure(). Guard: tests/setup/web-lane-lessons-seed.test.js.', rows: segs }, null, 1) + '\n');
  console.log('assessment_topics ' + topics.length + ' rows, niete_lp612_segments ' + segs.length + ' rows → ' + path.relative(process.cwd(), DIR));
}

module.exports = { ensure, insertSql, sandboxUrl, FIXTURES, TOPICS, CHAPTERS };
if (require.main === module) {
  if (process.argv[2] === 'pull') pull();
  else { console.error('usage: node .claude/qa/web/flows/lessons-seed.cjs pull   (refresh the fixtures from the sandbox, read-only)'); process.exit(2); }
}
