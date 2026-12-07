'use strict';
/**
 * The web lane can seed the video-quiz bank and the Grade 3 English lesson-plan quizzes (bd-kbo9h0.31.15).
 *
 * The lane's seed keeps student_videos but no quizzes (a per-teacher table), so the bot's library left every lesson
 * out (web-quiz-bank.js loadIndex keeps a video only with a ready video quiz) and the web-quiz-child-page lesson-bank
 * scenarios (WQ143-WQ196) and the practice door's arm B (WQ289/WQ290) were BLOCKED. The driver now inserts the rows in
 * .claude/qa/fixtures/web/web-quiz-bank.json (real sandbox rows, .claude/qa/shared/web-quiz-bank-fixture.cjs capture)
 * before any scenario. Pinned here, statically (no database, so CI runs it):
 *   1. every row fits quizzes / quiz_questions as the baseline dump creates them (columns, NOT NULL, CHECKs);
 *   2. each chapter the scenarios walk has its ready video quizzes, an Urdu lesson is among them, and a listen item
 *      carries the bank's own clip for its question and every option (what WQ185/WQ186 play);
 *   3. no teacher id rides in the fixture, and the lesson-plan quizzes hold one the practice door accepts (arm.eligible)
 *      and a pool of others of the same grade;
 *   4. insertSql() writes one guarded insert per row, lesson-plan quizzes on the demo teacher.
 */
const fs = require('fs');
const path = require('path');

const REPO = path.resolve(__dirname, '../..');
const read = (p) => fs.readFileSync(path.join(REPO, p), 'utf8');
const FIXTURE = '.claude/qa/fixtures/web/web-quiz-bank.json';
const HELPER = path.join(REPO, '.claude/qa/shared/web-quiz-bank-fixture.cjs');

function table(name) {
  const m = new RegExp('CREATE TABLE public\\.' + name + ' \\(\\n([\\s\\S]*?)\\n\\);').exec(read('supabase/baseline/schema.sql'));
  if (!m) throw new Error('no CREATE TABLE public.' + name);
  const cols = {};
  for (const line of m[1].split('\n')) {
    const c = /^\s+(\w+) (.+?),?$/.exec(line);
    if (!c || c[1] === 'CONSTRAINT') continue;
    cols[c[1]] = { notNull: / NOT NULL/.test(c[2]), hasDefault: / DEFAULT /.test(c[2]) };
  }
  return cols;
}
const fx = () => JSON.parse(read(FIXTURE));
const STATUSES = ['generating', 'ready', 'sent', 'report_sent', 'failed', 'cancelled', 'offered', 'declined', 'skipped'];

describe('the web lane can seed the video-quiz bank and the grade 3 lesson-plan quizzes', () => {
  test('every row fits quizzes and quiz_questions as the baseline dump creates them', () => {
    const { quizzes, questions, source } = fx();
    expect(source).toBe('sandbox:olvritwoqujtjvwfulbh');
    for (const [rowsOf, name, extra] of [[quizzes, 'quizzes', ['teacher_id']], [questions, 'quiz_questions', []]]) {
      const cols = table(name);
      const required = Object.entries(cols).filter(([, c]) => c.notNull && !c.hasDefault).map(([n]) => n).filter((n) => !extra.includes(n));
      for (const r of rowsOf) {
        expect([r.id, Object.keys(r).filter((k) => !cols[k])]).toEqual([r.id, []]);
        expect([r.id, required.filter((k) => r[k] == null)]).toEqual([r.id, []]);
      }
    }
    for (const z of quizzes) expect([z.id, STATUSES.includes(z.status)]).toEqual([z.id, true]);
    for (const q of questions) expect([q.id, /^[A-D](,[A-D])*$/.test(q.correct_option)]).toEqual([q.id, true]);
    const ids = new Set(quizzes.map((z) => z.id));
    for (const q of questions) expect([q.id, ids.has(q.quiz_id)]).toEqual([q.id, true]);
  });

  test('the bank holds the chapters the scenarios walk, an Urdu lesson and a listen item with its own clips', () => {
    const { quizzes, questions, chapters } = fx();
    const video = quizzes.filter((z) => z.quiz_source === 'video' && z.status === 'ready' && z.video_id);
    for (const [g, s] of chapters) expect([g, s, video.filter((z) => String(z.grade) === g && z.subject === s).length > 0]).toEqual([g, s, true]);
    expect(video.filter((z) => String(z.grade) === '4' && z.subject === 'Science').length).toBeGreaterThanOrEqual(5);
    expect(video.some((z) => z.subject === 'Urdu')).toBe(true);
    const listen = questions.filter((q) => q.media && Array.isArray(q.media.question_audio) && Array.isArray(q.media.option_audio)
      && ['option_a', 'option_b', 'option_c', 'option_d'].filter((k) => q[k]).length === q.media.option_audio.length);
    expect(listen.length).toBeGreaterThan(0);
    expect(listen.some((q) => /^Listen and tap\.?$/.test(q.question_text) && q.media.stimulus_audio)).toBe(true);
    for (const z of video) expect([z.id, questions.filter((q) => q.quiz_id === z.id).length > 0]).toEqual([z.id, true]);
  });

  test('no teacher rides in the fixture; one lesson-plan quiz is a practice-door source and the others its pool', () => {
    const { quizzes } = fx();
    expect(JSON.stringify(fx())).not.toMatch(/"teacher_id"|"teacher_user_id"|"phone(_number)?"\s*:/);
    const Arm = require('../../bot/shared/services/quiz/test-practice/arm');
    const lp = quizzes.filter((z) => z.quiz_source === 'lp_v8');
    const session = { student_id: 'kid', user_id: null };
    const eligible = lp.filter((z) => Arm.eligible(session, { ...z, teacher_id: 'teacher' }));
    expect(eligible.length).toBeGreaterThanOrEqual(1);
    expect(lp.filter((z) => z.id !== eligible[0].id && String(z.grade) === String(eligible[0].grade)).length).toBeGreaterThanOrEqual(2);
  });

  test('no quiz carries the sandbox recording job\'s read-aloud slots (keys into a bucket this lane does not hold)', () => {
    for (const z of fx().quizzes) {
      expect([z.id, z.meta.web_one]).toEqual([z.id, undefined]);
      expect([z.id, Object.keys((z.meta && z.meta.web) || {}).filter((k) => /^audio/.test(k))]).toEqual([z.id, []]);
      expect([z.id, z.meta.source === 'evening_round']).toEqual([z.id, false]);
    }
  });

  test('insertSql writes one guarded insert per row, lesson-plan quizzes on the demo teacher', () => {
    const H = require(HELPER);
    const f = fx();
    const sql = H.insertSql(f, H.DEMO_TEACHER_SQL);
    const lines = sql.split('\n');
    expect(lines.filter((l) => /^insert into quizzes /.test(l)).length).toBe(f.quizzes.length);
    expect(lines.filter((l) => /^insert into quiz_questions /.test(l)).length).toBe(f.questions.length);
    expect(lines.every((l) => !/^insert/.test(l) || /on conflict \(id\) do nothing;$/.test(l))).toBe(true);
    const lpLine = lines.find((l) => /^insert into quizzes /.test(l) && /'lp_v8'/.test(l));
    expect(lpLine).toContain('(' + H.DEMO_TEACHER_SQL + ')');
  });
});
