#!/usr/bin/env node
/* test_niete_more_videos.js — the lesson-bank seed behind training T194 (bd-kbo9h0.31.28).
 *
 * Run: node .claude/qa/shared/test_niete_more_videos.js
 *
 * The mock lane's seed keeps student_videos but no quizzes, so "Watch another video" listed nothing. The web lane's
 * fixture (.claude/qa/fixtures/web/web-quiz-bank.json, real sandbox rows) is what the mock lane seeds too: only its
 * READY video quizzes of grade 4 Science (the class quiz's grade and subject) and their questions, as PostgREST rows.
 * Red-first: fails before niete_more_videos.cjs exists.
 */
const assert = require('assert');
const path = require('path');
const M = require(path.join(__dirname, 'niete_more_videos.cjs'));
const Bank = require(path.join(__dirname, 'web-quiz-bank-fixture.cjs'));

let n = 0;
const t = (name, fn) => { fn(); n++; console.log('  ok  ' + name); };
const fx = Bank.load();
const r = M.bankRows(fx, { grade: '4', subject: 'Science' });

t('only ready video quizzes, each on a video, none hung on a teacher', () => {
  assert.ok(r.quizzes.length >= 2, 'the fixture has fewer than two grade 4 Science video quizzes');
  assert.ok(r.quizzes.every((z) => z.quiz_source === 'video' && z.status === 'ready' && z.video_id && !('teacher_id' in z && z.teacher_id)));
});
t('every quiz keeps its questions, and no question is left without its quiz', () => {
  const q = new Set(r.quizzes.map((z) => z.id));
  assert.ok(r.questions.length >= r.quizzes.length && r.questions.every((x) => q.has(x.quiz_id)));
  for (const z of r.quizzes) assert.ok(r.questions.some((x) => x.quiz_id === z.id), 'quiz ' + z.id + ' has no questions');
});
t('the rows carry only the fixture\'s columns (PostgREST rejects an unknown one)', () => {
  assert.ok(r.quizzes.every((z) => Object.keys(z).every((k) => Bank.QUIZ_COLS.includes(k))));
  assert.ok(r.questions.every((x) => Object.keys(x).every((k) => Bank.Q_COLS.includes(k))));
});
t('another grade or subject is left out', () => {
  const g3 = M.bankRows(fx, { grade: '3', subject: 'Maths' });
  assert.ok(!g3.quizzes.some((z) => r.quizzes.find((y) => y.id === z.id)));
});
t('reportScheduled: a report_scheduled log line naming the code', () => {
  const line = '[2026-12-09 10:00:00] INFO: video_quiz.report_scheduled\n    shareCodeId: "abc-1"\n';
  assert.strictEqual(M.reportScheduled(line, 'abc-1'), true);
  assert.strictEqual(M.reportScheduled(line, 'abc-2'), false);
  assert.strictEqual(M.reportScheduled('[2026-12-09 10:00:00] INFO: video_quiz.report_schedule_skipped\n    shareCodeId: "abc-1"\n', 'abc-1'), false);
});

console.log(n + ' passed');
