'use strict';
/**
 * bd-mg9c7.11 — the generate step: author → validate → store → PDF → link →
 * three paced teacher messages. Idempotent per step, honest on failure.
 */
// bd-t9mxp.1 — the hand-out here is the open-window one; the 24 h window guard has its own suite.
jest.mock('../../bot/shared/services/quiz/quiz-delivery.service', () => ({ _hasOpenMessageWindow: async () => true }));
jest.mock('../../bot/shared/config/supabase', () => ({ from: jest.fn() }));
jest.mock('../../bot/shared/services/whatsapp.service', () => ({
  sendMessage: jest.fn().mockResolvedValue(true),
  sendDocument: jest.fn().mockResolvedValue(true),
  sendInteractiveButtons: jest.fn().mockResolvedValue(true),
}));
jest.mock('../../bot/shared/services/queue/sqs-queue.service', () => ({ queueJob: jest.fn().mockResolvedValue('mid') }));
jest.mock('../../bot/shared/services/quiz/transcript-quiz-digest.service', () => ({ run: jest.fn() }));
jest.mock('../../bot/shared/services/quiz/transcript-quiz-author.service', () => ({
  author: jest.fn(), excerptsFor: jest.fn().mockReturnValue('…'),
}));
jest.mock('../../bot/shared/services/quiz/video-quiz-share.service', () => ({
  mintCode: jest.fn().mockResolvedValue({ id: 'sc-1', code: 'ABC234', teacherName: 'Rifat Noor', topic: 'کسریں' }),
  botNumber: jest.fn().mockReturnValue('923222482222'),
}));
jest.mock('../../bot/shared/utils/html-to-pdf', () => ({ htmlToPdf: jest.fn().mockResolvedValue(Buffer.from('%PDF-1.4 fake')) }));
jest.mock('../../bot/shared/storage/r2', () => ({
  uploadBuffer: jest.fn().mockResolvedValue('https://r2/x'), downloadFromR2: jest.fn(),
}));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn() }));
jest.mock('../../bot/shared/utils/structured-logger', () => ({ logEvent: jest.fn() }));

const supabase = require('../../bot/shared/config/supabase');
const WhatsAppService = require('../../bot/shared/services/whatsapp.service');
const SQS = require('../../bot/shared/services/queue/sqs-queue.service');
const Author = require('../../bot/shared/services/quiz/transcript-quiz-author.service');
const { installFrom } = require('./helpers/supabase-chain');
const Gen = require('../../bot/shared/services/quiz/transcript-quiz-generate.service');
// The blind solve is not this suite's subject: an agreeing solver on its seam (see the helper).
const { installAgreeingSolver } = require('./helpers/key-verify-agree');
// Nor is the grade 1-5 maths picture repair (see the helper).
const { installNoPictureRepair } = require('./helpers/no-picture-repair');

const QID = '22222222-2222-4222-8222-222222222222';
const SID = '11111111-1111-4111-8111-111111111111';
const DIGEST = {
  topic: 'Fractions', topic_as_taught: 'کسریں', subject: 'maths', grade_band: '3-5', language_of_instruction: 'ur', confidence: 0.9,
  slos: [{ id: 'S1', statement: 'a', taught_level: 'recall' }, { id: 'S2', statement: 'b', taught_level: 'understand' }],
  key_terms: [], examples_used: ['آدھی روٹی'], misconceptions_surfaced: [],
};
const QUIZ = { id: QID, teacher_id: 'u-1', coaching_session_id: SID, topic: 'کسریں', subject: 'maths', language: 'ur', status: 'generating', meta: { digest: DIGEST, grade: '4', step: 'author' } };
const SESSION = {
  id: SID, user_id: 'u-1', transcript_text: 'x'.repeat(3000), transcript_language: 'ur', created_at: '2026-09-05T05:00:00Z',
  analysis_data: { topic: 'Fractions', subject: 'Maths' },
  users: { phone_number: '923001234567', preferred_language: 'ur', name: 'Rifat Noor' },
};

function goodQuestion(i, slo = 'S1', level = 'recall') {
  return {
    slo_id: slo, level, question: `سوال ${i}: آدھی روٹی کا کسر کیا ہے؟`, options: [`½ ${i}`, `⅓ ${i}`, `¼ ${i}`], correct_index: 0,
    explanation: 'آدھی روٹی یعنی ایک بٹا دو۔',
    selected_because: `سوال ${i} روٹی کے ٹکڑوں والے حصے سے لیا گیا`,
    distractor_misconceptions: { 1: 'تین حصے', 2: 'چار حصے' },
    option_feedback: { correct: 'بالکل — آدھی روٹی ایک بٹا دو ہوتی ہے۔', wrong: { 1: 'تین حصے نہیں، روٹی دو حصوں میں کٹی تھی۔', 2: 'چار حصے نہیں، روٹی دو حصوں میں کٹی تھی۔' } },
  };
}
const EIGHT = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => goodQuestion(i, i % 2 ? 'S1' : 'S2', i % 2 ? 'recall' : 'understand'));
const LESSON_SUMMARY = 'استاد نے آدھی روٹی کی مثال سے کسر پڑھایا اور بورڈ پر ٹکڑے بنا کر دکھائے۔';

beforeEach(() => {
  jest.clearAllMocks();
  process.env.TRANSCRIPT_QUIZ_ENABLED = 'true';
  jest.spyOn(Gen, 'sleep').mockResolvedValue(undefined);
  installAgreeingSolver(Gen);
  installNoPictureRepair(Gen);
});

function wire({ quiz = QUIZ, insertError = null } = {}) {
  installFrom(supabase.from, ({
    quizzes: (calls) => (calls.some((c) => c[0] === 'update') ? { data: [{ id: QID }] } : { data: [quiz] }),
    coaching_sessions: { data: [SESSION] },
    quiz_questions: (calls) => (calls.some((c) => c[0] === 'insert') ? { data: null, error: insertError } : { data: [] }),
    users: { data: [SESSION.users] },
  }));
}

describe('process — happy path', () => {
  test('authors, validates, stores 8 rows, renders the PDF, mints a code, sends two paced messages, marks sent', async () => {
    Author.author.mockResolvedValue({ questions: EIGHT, model: 'm', costUsd: 0.01, latencyMs: 100, lessonSummary: LESSON_SUMMARY,
      extras: { lesson_summary_short: 'آپ نے آدھی روٹی سے کسر پڑھائی۔', checks_summary: 'یہ quiz جانچتا ہے کہ بچے کسر پہچان سکتے ہیں۔' } });
    wire();
    const r = await Gen.process(QID, {});
    expect(r.ok).toBe(true);

    const qInserts = supabase.from.callsFor('quiz_questions').flat().filter((c) => c[0] === 'insert');
    expect(qInserts).toHaveLength(1);
    const rows = qInserts[0][1];
    expect(rows).toHaveLength(8);
    expect(rows[0]).toEqual(expect.objectContaining({ quiz_id: QID, render_pattern: 'P1', sort_order: 0 }));
    // quiz_questions.external_id is GLOBALLY unique (idx_quiz_questions_external_id):
    // the second live quiz on staging died on "tq:S1:1" already taken by the first.
    expect(rows[0].external_id).toMatch(new RegExp(`^tq:${QID}:S1:1$`));
    const other = Gen.toRows("33333333-3333-4333-8333-333333333333", EIGHT, { rng: () => 0 });
    expect(new Set([...rows, ...other].map((r) => r.external_id)).size).toBe(rows.length + other.length);
    // Stored feedback keys follow the SHUFFLED layout: the wrong keys are the non-correct indices.
    rows.forEach((row) => {
      const correctIdx = 'ABC'.indexOf(row.correct_option);
      expect(Object.keys(row.option_feedback.wrong).sort()).toEqual([0, 1, 2].filter((i) => i !== correctIdx).map(String));
    });

    expect(WhatsAppService.sendDocument).toHaveBeenCalledTimes(1);
    // The PDF (its caption closing with the report promise) and the forwardable
    // link — two messages; the promise was a third until bd-w2daa.7.
    expect(WhatsAppService.sendMessage).toHaveBeenCalledTimes(1);
    const forwardable = WhatsAppService.sendMessage.mock.calls[0][1];
    expect(forwardable).toMatch(/Rifat Noor/);
    expect(forwardable).toMatch(/کسریں/);
    expect(forwardable).toMatch(/https:\/\/wa\.me\/923222482222\?text=QUIZ-ABC234/);
    expect(forwardable.replace(/wa\.me\/\d+/, '')).not.toMatch(/\d{9,}/);

    const updates = supabase.from.callsFor('quizzes').flat().filter((c) => c[0] === 'update').map((u) => u[1]);
    expect(updates.some((u) => u.status === 'ready')).toBe(true);
    // bd-2yyry.7 — the sheet's two authored one-liners land next to the summary.
    const ready = updates.find((u) => u.status === 'ready');
    expect(ready.meta.lesson_summary_short).toBe('آپ نے آدھی روٹی سے کسر پڑھائی۔');
    expect(ready.meta.digest.checks_summary).toBe('یہ quiz جانچتا ہے کہ بچے کسر پہچان سکتے ہیں۔');
    expect(ready.meta.digest.slos).toBeTruthy();       // the digest is extended, never replaced
    expect(updates[updates.length - 1].status).toBe('sent');
    expect(updates[updates.length - 1].meta.share_code).toBe('ABC234');
    // A nudge is scheduled for +3h.
    expect(SQS.queueJob).toHaveBeenCalledWith(QID, 'quiz_nudge_teacher', expect.any(Object), expect.any(Object));
  });

  test('the PDF caption names the subject and the topic as it was taught', async () => {
    Author.author.mockResolvedValue({ questions: EIGHT, model: 'm', costUsd: 0.01, latencyMs: 100, lessonSummary: LESSON_SUMMARY });
    wire();
    await Gen.process(QID, {});
    const caption = WhatsAppService.sendDocument.mock.calls[0][3];
    expect(caption).toMatch(/ریاضی/);   // the subject, in the teacher's language
    expect(caption).toMatch(/کسریں/);   // the topic as the class heard it
  });

  test('the language SHE chose outranks the subject rule', async () => {
    // A social-studies lesson: the rule says 'ur'. She asked for English on the
    // language ask, and that is what the row carries. (Urdu and Islamiyat are
    // never asked, so their row's language is only a door's default and the
    // rule wins: transcript-quiz-home-urdu-language.test.js, bd-6sob7g.)
    const Digest = require('../../bot/shared/services/quiz/transcript-quiz-digest.service');
    Digest.run.mockResolvedValue({
      digest: { ...DIGEST, subject: 'sst' }, grade: '4', gradeSource: 'profile', lpHint: null, model: 'm', costUsd: 0.001,
    });
    Author.author.mockResolvedValue({ questions: EIGHT, model: 'm', costUsd: 0.01, latencyMs: 100, lessonSummary: LESSON_SUMMARY });
    wire({ quiz: { ...QUIZ, subject: 'sst', language: 'en', meta: { grade: '4', step: 'digest' } } });

    await Gen.process(QID, {});
    expect(Author.author).toHaveBeenCalledWith(expect.objectContaining({ language: 'en' }));
    const updates = supabase.from.callsFor('quizzes').flat().filter((c) => c[0] === 'update').map((u) => u[1]);
    expect(updates.find((u) => 'language' in u).language).toBe('en');
  });

  test('is idempotent: a quiz already sent does nothing', async () => {
    wire({ quiz: { ...QUIZ, status: 'sent' } });
    const r = await Gen.process(QID, {});
    expect(r.skipped).toBe('already_sent');
    expect(Author.author).not.toHaveBeenCalled();
    expect(WhatsAppService.sendMessage).not.toHaveBeenCalled();
  });
});

describe('process — validator failure', () => {
  // Three full attempts since 2026-09-07 (TRANSCRIPT_QUIZ_MAX_ATTEMPTS); the
  // complaints ride into every retry.
  test('regenerates twice, then marks failed and tells the teacher honestly', async () => {
    const bad = EIGHT.map((q) => ({ ...q, slo_id: 'S1' }));   // S2 never covered
    Author.author.mockResolvedValue({ questions: bad, model: 'm', costUsd: 0.01, lessonSummary: LESSON_SUMMARY });
    wire();
    const r = await Gen.process(QID, {});
    expect(r.failed).toBe(true);
    expect(Author.author).toHaveBeenCalledTimes(3);
    // Every retry carries the validator's complaints back to the model.
    expect(Author.author.mock.calls[1][0].previousErrors).toEqual(expect.arrayContaining([expect.stringMatching(/SLOs uncovered/)]));
    expect(Author.author.mock.calls[2][0].previousErrors).toEqual(expect.arrayContaining([expect.stringMatching(/SLOs uncovered/)]));
    const updates = supabase.from.callsFor('quizzes').flat().filter((c) => c[0] === 'update').map((u) => u[1]);
    expect(updates[updates.length - 1].status).toBe('failed');
    expect(WhatsAppService.sendMessage).toHaveBeenCalledTimes(1);
    expect(WhatsAppService.sendMessage.mock.calls[0][1]).toMatch(/[؀-ۿ]/);   // teacher language ur
    expect(WhatsAppService.sendDocument).not.toHaveBeenCalled();
  });
});

/**
 * PLAN_R4 D1 — the teacher's PDF speaks ONE language, and it is the QUIZ's.
 *
 * Round 2 gave it two: her stored preference for the labels, the quiz's
 * language for the questions. The operator opened an English PDF and asked
 * why it had Urdu in it. Her preference still owns every WhatsApp message
 * around the document; the document follows the quiz she chose the language
 * for, and which her class will read.
 *
 * Driven through the real process() -> renderPdf -> template chain (only the
 * network boundary, htmlToPdf, is mocked) so each parameter is proved to
 * reach its use site, not merely to be passed one hop.
 */
describe('process — the PDF is written in the quiz language, whole', () => {
  const { htmlToPdf } = require('../../bot/shared/utils/html-to-pdf');

  async function runWithUrduQuizForEnglishTeacher() {
    Author.author.mockResolvedValue({ questions: EIGHT, model: 'm', costUsd: 0.01, latencyMs: 100, lessonSummary: LESSON_SUMMARY });
    wire({ quiz: { ...QUIZ, language: 'ur' } });
    installFrom(supabase.from, {
      quizzes: (calls) => (calls.some((c) => c[0] === 'update') ? { data: [{ id: QID }] } : { data: [{ ...QUIZ, language: 'ur' }] }),
      coaching_sessions: { data: [{ ...SESSION, users: { ...SESSION.users, preferred_language: 'en' } }] },
      quiz_questions: (calls) => (calls.some((c) => c[0] === 'insert') ? { data: null, error: null } : { data: [] }),
      users: { data: [{ ...SESSION.users, preferred_language: 'en' }] },
    });
    const r = await Gen.process(QID, {});
    expect(r.ok).toBe(true);
    return htmlToPdf.mock.calls[0][0];
  }

  test('an English-preferring teacher with an Urdu quiz gets an ENTIRELY Urdu document', async () => {
    const html = await runWithUrduQuizForEnglishTeacher();
    expect(html).toMatch(/<html dir="rtl" lang="ur">/);
    expect(html).toMatch(/یہ <span class="ltr">quiz<\/span> کیا جانچتا ہے/);  // the quiz's chrome ('quiz' stays Latin — root rule 20)
    expect(html).not.toMatch(/How to send it/);              // not hers
    expect(html).not.toMatch(/What you taught/);
    expect(html).toMatch(/<div class="stem content" dir="rtl">/);
  });

  test('but her WhatsApp messages around it stay in HER language', async () => {
    await runWithUrduQuizForEnglishTeacher();
    const caption = WhatsAppService.sendDocument.mock.calls[0][3];
    expect(caption).toMatch(/Your quiz/);                     // English, hers
    expect(caption).toMatch(/forward it to the class group/);
    expect(caption.split('\n\n').pop()).toMatch(/^You will get a report/);   // the report promise closes it
  });

  test('and the caption describes the sheet she actually gets, not the round-2 one', async () => {
    await runWithUrduQuizForEnglishTeacher();
    const caption = WhatsAppService.sendDocument.mock.calls[0][3];
    // The PDF no longer carries the child-facing feedback prose (D5); a
    // caption that still promises it sends her looking for a section that is
    // not there.
    expect(caption).not.toMatch(/what students are told/i);
    expect(caption).toMatch(/what you taught/i);
  });

  test('the lesson summary reaches the page, from the quiz row (no grade band — operator item 6)', async () => {
    const html = await runWithUrduQuizForEnglishTeacher();
    expect(html).toMatch(/آپ نے کیا پڑھایا/);                                  // the panel label
    expect(html).toMatch(/استاد نے آدھی روٹی کی مثال سے کسر پڑھایا/);          // meta.lesson_summary
    expect(html).not.toMatch(/جماعت/);                                         // the grade band is gone from the pre-send PDF
  });

  test('every question carries its one-line "from your lesson" out of media.selected_because', async () => {
    const html = await runWithUrduQuizForEnglishTeacher();
    // Round 7: the per-question line is gone; the summary closes with the idea once.
    expect(html).not.toMatch(/آپ کے سبق سے/);
    expect(html).not.toMatch(/روٹی کے ٹکڑوں والے حصے سے لیا گیا/);
    expect(html).toMatch(/نیچے دیا گیا ہر سوال اسی سبق سے لیا گیا ہے/);
  });
});

describe('studentMessage', () => {
  test('is written in the QUIZ language and names teacher, topic, date, link', () => {
    const ur = Gen.studentMessage({ teacherName: 'Rifat', topic: 'کسریں', date: '5 ستمبر', link: 'https://wa.me/1?text=QUIZ-X', language: 'ur' });
    expect(ur).toMatch(/Rifat/); expect(ur).toMatch(/کسریں/); expect(ur).toMatch(/QUIZ-X/); expect(ur).toMatch(/[؀-ۿ]/);
    const en = Gen.studentMessage({ teacherName: 'Rifat', topic: 'Fractions', date: '5 Sep', link: 'https://wa.me/1?text=QUIZ-X', language: 'en' });
    expect(en).toMatch(/Fractions/); expect(en).not.toMatch(/[؀-ۿ]/);
  });
});
