'use strict';
/**
 * bd-6sob7g — a recorded Islamiyat or Urdu lesson quizzed from Teacher Home came
 * out in English.
 *
 * Teacher Home's "Quiz this" passes the PAGE's language to every door, and
 * makeTranscriptQuizIn stores it on the row. Urdu and Islamiyat are never asked
 * (needsLanguageAsk false): the subject rule says Urdu. But the generator let
 * the row's language outrank the rule, so an English page made an English quiz.
 *
 * Production, niete-logs 16 Nov – 1 Dec: 6 Urdu/Islamiyat recording quizzes made
 * in English, every one source=home. 4 went to teachers in English; 37984adf
 * failed validator_failed on 1 Dec (digest subject islamiat, lesson language ur,
 * every attempt rejected for "Muhammad" in Latin letters), 737d9933 failed
 * key_disagreement. Lesson-plan quizzes had the same bug (bd-ilfwxy).
 *
 * A subject that IS asked keeps the row's language: that is the teacher's choice.
 */
jest.mock('../../bot/shared/config/supabase', () => ({ from: jest.fn() }));
jest.mock('../../bot/shared/services/whatsapp.service', () => ({
  sendMessage: jest.fn().mockResolvedValue(true),
  sendDocument: jest.fn().mockResolvedValue(true),
  sendInteractiveButtons: jest.fn().mockResolvedValue(true),
}));
jest.mock('../../bot/shared/services/queue/sqs-queue.service', () => ({ queueJob: jest.fn().mockResolvedValue('mid') }));
jest.mock('../../bot/shared/services/quiz/transcript-quiz-digest.service', () => ({ run: jest.fn(), normaliseDigest: jest.fn() }));
jest.mock('../../bot/shared/services/quiz/transcript-quiz-author.service', () => ({
  author: jest.fn(), excerptsFor: jest.fn().mockReturnValue('…'),
}));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn() }));
jest.mock('../../bot/shared/utils/structured-logger', () => ({ logEvent: jest.fn() }));

const supabase = require('../../bot/shared/config/supabase');
const Digest = require('../../bot/shared/services/quiz/transcript-quiz-digest.service');
const Author = require('../../bot/shared/services/quiz/transcript-quiz-author.service');
const { installFrom } = require('./helpers/supabase-chain');
const Gen = require('../../bot/shared/services/quiz/transcript-quiz-generate.service');

const QID = '66666666-6666-4666-8666-666666666666';
const USER = { id: 'u-1', name: 'Rifat Noor', phone_number: '923001234567', preferred_language: 'en' };
const SESSION = { id: 'cs-1', user_id: 'u-1', transcript_text: "سبق ".repeat(400), transcript_language: 'ur', analysis_data: {}, users: USER };
const digestFor = (subject) => ({
  topic: 'The third caliph', topic_as_taught: 'تیسرے خلیفہ', subject, grade_band: '3-5', confidence: 1, taught_level: 'recall',
  slos: [{ id: 'S1', statement: 'a', statement_en: 'a', statement_ur: 'ا', taught_level: 'recall' }],
  key_terms: [], examples_used: [], misconceptions_surfaced: [],
});
const row = (over = {}) => ({
  id: QID, teacher_id: 'u-1', coaching_session_id: 'cs-1', quiz_source: 'transcript', topic: 'Lesson', subject: null,
  language: 'en', status: 'generating', grade: null, meta: { step: 'digest', source: 'home' }, ...over,
});

function wire(quiz) {
  installFrom(supabase.from, {
    quizzes: (calls) => (calls.some((c) => c[0] === 'update') ? { data: [{ id: QID }] } : { data: [quiz] }),
    coaching_sessions: { data: [SESSION] },
    users: { data: [USER] },
  });
}
const authoredIn = () => Author.author.mock.calls[0][0].language;

beforeEach(() => {
  jest.clearAllMocks();
  // Stop at the author: the language it is handed is the whole question.
  Author.author.mockRejectedValue(new Error('stop at the author'));
});

test('an Islamiyat recording from an English home page is authored in Urdu', async () => {
  wire(row());
  Digest.run.mockResolvedValue({ digest: digestFor('islamiat'), grade: '4', gradeSource: 'digest' });
  await Gen.process(QID, {});
  expect(authoredIn()).toBe('ur');
  const written = supabase.from.callsFor('quizzes').flat().filter((c) => c[0] === 'update').map((c) => c[1].language).filter(Boolean);
  expect(written).toContain('ur');
  expect(written).not.toContain('en');
});

test('an Urdu recording retried from an English home page (digest already held) is authored in Urdu', async () => {
  wire(row({ subject: 'urdu', meta: { step: 'author', source: 'home', digest: digestFor('urdu') } }));
  await Gen.process(QID, {});
  expect(Digest.run).not.toHaveBeenCalled();
  expect(authoredIn()).toBe('ur');
  const upd = supabase.from.callsFor('quizzes').flat().filter((c) => c[0] === 'update').map((c) => c[1]);
  expect(upd).toContainEqual(expect.objectContaining({ language: 'ur', topic: 'تیسرے خلیفہ' }));
});

test('CONTROL — an asked subject keeps the language on the row (the teacher chose it)', async () => {
  wire(row());
  Digest.run.mockResolvedValue({ digest: digestFor('maths'), grade: '4', gradeSource: 'digest' });
  await Gen.process(QID, {});
  expect(authoredIn()).toBe('en');
});
