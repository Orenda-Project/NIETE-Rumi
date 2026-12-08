/**
 * bd-kbo9h0.31.20 — training T966/T967/T998 (niete_quiz_held_reuse.cjs) and the join queue T754/T755/T756/T939
 * (niete_join_queue.cjs) sat hard-recorded BLOCKED. The held recording is one quizzes row the offer writes; the "minute"
 * of T998 is the join lock's Redis TTL; the queue is the bot's own route the portal forwards. The lane runs are the proof;
 * these pin what they depend on.
 */
const fs = require('fs');
const path = require('path');
const REPO = path.resolve(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(REPO, p), 'utf8');
const HELD = require('../../.claude/qa/shared/niete_quiz_held_reuse.cjs');
const JQ = require('../../.claude/qa/shared/niete_join_queue.cjs');
const src = read('.claude/qa/shared/features/training.cjs');

describe('training.cjs hands these ids to their helpers and records none of them itself', () => {
  test.each([...HELD.OWNED, ...JQ.OWNED])('%s: no b6 stub, no rec in training.cjs', (id) => {
    expect(src).not.toMatch(new RegExp(`b6\\('${id}'`));
    expect(src).not.toMatch(new RegExp(`rec\\('${id}'`));
  });
  test('both helpers are called', () => {
    expect(src).toMatch(/require\('\.\.\/niete_quiz_held_reuse\.cjs'\)\.run\(/);
    expect(src).toMatch(/require\('\.\.\/niete_join_queue\.cjs'\)\.run\(/);
  });
});

describe('the held recording is the row the offer leaves', () => {
  const row = HELD.heldQuizRow({ teacherId: 't1', coachingSessionId: 'c1' });
  test('the list and the Flow read it as held (transcript-lesson-provider subjectHeld, quizState)', () => {
    const { subjectHeld } = require('../../bot/shared/services/quiz/transcript-lesson-provider');
    const { quizState } = require('../../bot/shared/services/quiz/transcript-quiz-list.service');
    expect(subjectHeld(row)).toBe(true);
    expect(quizState(row)).toBe('held');
  });
  test('it is the offer\'s own write: status skipped, skip_reason subject_not_allowed, a transcript quiz', () => {
    expect(row).toMatchObject({ status: 'skipped', quiz_source: 'transcript', coaching_session_id: 'c1', teacher_id: 't1' });
    expect(row.meta.skip_reason).toBe('subject_not_allowed');
    expect(read('bot/shared/services/quiz/transcript-quiz-offer.service.js')).toMatch(/markSkipped\(quizId, 'subject_not_allowed'/);
  });
});

describe('T998: the minute is the join lock', () => {
  test('the driver deletes the very key the bot holds for a minute', () => {
    expect(read('bot/shared/services/quiz/video-quiz-share.service.js')).toMatch(/const JOIN_LOCK_KEY = \(phone, code\) => `videoquiz:\$\{stripPlus\(phone\)\}:joinlock:\$\{code\}`/);
    expect(read('.claude/qa/shared/niete_quiz_held_reuse.cjs')).toMatch(/`videoquiz:\$\{phone\}:joinlock:\$\{q\.code\}`/);
  });
  test('questionOf reads a child quiz message: the greeting or feedback above "*Question n of N*" is not the question', () => {
    expect(HELD.questionOf('👋 Assalam o Alaikum!\n\nGood to see you again, Saad — let’s begin!\n\n*Question 2 of 4*\n\nWhich number has 5 in the tens place?'))
      .toEqual({ num: '2/4', q: 'Which number has 5 in the tens place?' });
  });
  test('questionOf reads the number and the question of a quiz message', () => {
    expect(HELD.questionOf('✅ Correct · Q2/4\nWhich number has 5 in the tens place?\nA. 15')).toEqual({ num: '2/4', q: 'Which number has 5 in the tens place?' });
  });
});

describe('the join queue: the bot routes the portal forwards', () => {
  const routes = read('bot/shared/routes/web-quiz-internal.routes.js');
  test.each(["router.get('/teacher/queue'", "router.post('/teacher/queue/decide'", "router.post('/teacher/queue/link-codes'"])('%s is served by the bot', (r) => {
    expect(routes).toContain(r);
  });
  test('the bot mounts them where the lane reaches them', () => {
    expect(read('bot/whatsapp-bot.js')).toMatch(/app\.use\('\/api\/internal\/wq', require\('\.\/shared\/routes\/web-quiz-internal\.routes'\)\)/);
  });
  test('a queue row that names a phone, a surname or a device is caught', () => {
    expect(JQ.rowLeaks({ first: 'Ayesha', grade: 4 }, { phones: ['923471234567'], surnames: ['Khan'] })).toEqual([]);
    expect(JQ.rowLeaks({ first: 'Ayesha Khan' }, { surnames: ['Khan'] })).toEqual(['surname:Khan']);
    expect(JQ.rowLeaks({ first: 'A', p: '0347 1234567' }, { phones: ['923471234567'] })).toEqual(['phone']);
    expect(JQ.rowLeaks({ first: 'A', device_ref: 'x' })).toEqual(['device']);
  });
  test('the kept-queue key the driver drops is the service\'s own', () => {
    expect(read('bot/shared/services/quiz/web-quiz-join-queue.js')).toMatch(/const queueKey = \(t\) => QUEUE_PREFIX \+ crypto\.createHash\('sha256'\)\.update\(String\(t\)\)\.digest\('hex'\)\.slice\(0, 16\)/);
    expect(read('.claude/qa/shared/niete_join_queue.cjs')).toMatch(/'wq:jq:t:' \+ require\('crypto'\)\.createHash\('sha256'\)\.update\(String\(me\.id\)\)\.digest\('hex'\)\.slice\(0, 16\)/);
  });
  test('sweep.js backward-join is the job\'s dry run unless told to write', () => {
    expect(read('bot/scripts/e2e/sweep.js')).toMatch(/name === 'backward-join'[\s\S]{0,300}runBackwardJoin\(\{ dryRun: process\.env\.E2E_JOIN_APPLY !== '1' \}\)/);
  });
});

describe('driver fixes found on the way (bd-kbo9h0.31.20)', () => {
  const { questionLineOf } = require('../../.claude/qa/shared/features/training.cjs');
  test('T23 matches a served module question by its own line, not by the "Module check · Q1/2" header', () => {
    const body = 'Module check · Q1/2\n📝 *Module check — "What is AI"*\n\n2 questions. You need *70%* to unlock the next module — if you miss it you can retry straight away.\n\nAccording to the infographic, which of the following best describes what AI does?\n\nA. It only performs tasks';
    expect(questionLineOf(body)).toBe('According to the infographic, which of the following best describes what AI does?');
    expect(src).toMatch(/const findEntry = \(q\) => \{ const w = norm\(questionLineOf\(q\.body\) \|\| firstLine\(q\.body\)\);/);
  });
  test('T23 also checks the written-out option can still be chosen (its letter is a row)', () => {
    expect(src).toMatch(/x\.writtenOutInBody && !x\.anyRowTruncated && x\.choosable/);
  });
  test('the assessment generator opens from its Flow card, which is no longer the last reply', () => {
    expect(src).toMatch(/const card = \(await api\.fresh\(\)\)\.find\(\(x\) => x\.flow && \(x\.btns \|\| \[\]\)\.some\(\(b\) => \/Start\|شروع\/\.test\(b\)\)\);\n\s+const op = await api\.openFlow\('Start\|شروع', card \? \{ from: card \} : undefined\);/);
  });
  test('T59/T60 seed the quiz of the very video the /videos Flow sends (Grade 4 Science, live row)', () => {
    expect(read('.claude/qa/shared/training-quiz-gen.cjs')).toMatch(/'--video-quiz', '--video-like', 'Renewable and Non-Renewable Energy', '--video-grade', '4', '--video-subject', 'Science'/);
    const db = read('.claude/qa/shared/niete_training_db.py');
    expect(db).toMatch(/&superseded_by=is\.null/);
    expect(db).toMatch(/"--video-grade"/);
  });
  test('T59 reads the class message as the copy now writes it: «کوئز کا وقت», and the quiz\'s own topic', () => {
    const qg = read('.claude/qa/shared/training-quiz-gen.cjs');
    expect(qg).toMatch(/classMessageInUrdu: !!fwdMsg && \/کوئز کا وقت\/\.test\(fwdMsg\.txt\)/);
    expect(qg).toMatch(/namesTopic: !!fwdMsg && !!\(vq && vq\.topic\) && fwdMsg\.txt\.includes\(vq\.topic\)/);
    const { resolveUx } = require('../../bot/shared/config/ux-strings');
    expect(resolveUx('vqClassMessage', { language: 'ur', params: { teacher: 'T', topic: 'X', link: 'L', code: 'C' } })).toMatch(/کوئز کا وقت/);
  });
  test('T23 still taps "Take quiz" when its follow-up landed before the wait began', () => {
    expect(src).toMatch(/: \(want\('T23'\) \? '📝 Take quiz' : null\);/);
  });
  test('the join-queue classes use the seed\'s own codes (grade_levels, sections, academic_sessions FKs)', () => {
    expect(read('.claude/qa/shared/niete_join_queue.cjs')).toMatch(/grade_code: grade, section: 'A', session_code: '2026-2027'/);
    expect(read('.claude/qa/shared/niete_join_queue.cjs')).toMatch(/mkClass\('grade_4'\)/);
  });
});
