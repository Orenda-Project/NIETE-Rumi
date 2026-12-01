'use strict';
/**
 * A WRONG KEY AT THE FLOOR TAKES A QUESTION THE SOURCE CHECK SET ASIDE, NOT THE WHOLE QUIZ.
 *
 * Production, 30 Nov 2026 17:17 PKT: two recording quizzes (efe7eeee, 8873e0b3) failed as
 * `key_disagreement`. In each, the source check had refused most questions, dropped two of
 * eight and shipped the other six refused anyway (`kept_unfixed`). The blind solve then found
 * ONE wrong key among the six; its rewrite and its replacement from the lesson were refused,
 * and with six left there was no room to drop it, so the teacher got nothing. niete-logs,
 * 16-30 Nov: 30 of the 36 failed blind solves sat at exactly six after the source check had
 * dropped two; with room left, a wrong key is dropped and the quiz ships.
 *
 * A question the source check dropped is no weaker than the refused ones it shipped beside
 * it. So, at the floor and only after the rewrite and the replacement have failed, the blind
 * solve swaps the wrong-key question for one the source check set aside, solved like any
 * other: it ships only if the solver agrees with its key. No reserve, or a reserve the solver
 * also rejects, and the quiz fails exactly as before.
 *
 * Mocked at the boundary (the LLM client, supabase, WhatsApp, the queue, R2, the PDF); the
 * solver at the generate step's verifyKeys seam. Author, rewrite, validator, source check and
 * key verify run for real. Wiring copied from quiz-author-gates-fail-soft.test.js.
 */
jest.mock('../../bot/shared/services/llm-client', () => ({ getClientForModel: jest.fn() }));
jest.mock('../../bot/shared/config/supabase', () => ({ from: jest.fn() }));
jest.mock('../../bot/shared/services/whatsapp.service', () => ({
  sendMessage: jest.fn().mockResolvedValue(true),
  sendDocument: jest.fn().mockResolvedValue(true),
  sendInteractiveButtons: jest.fn().mockResolvedValue(true),
}));
jest.mock('../../bot/shared/services/queue/sqs-queue.service', () => ({ queueJob: jest.fn().mockResolvedValue('mid') }));
jest.mock('../../bot/shared/services/quiz/transcript-quiz-digest.service', () => ({ run: jest.fn(), normaliseDigest: jest.fn() }));
jest.mock('../../bot/shared/services/quiz/video-quiz-share.service', () => ({
  mintCode: jest.fn().mockResolvedValue({ id: 'sc-1', code: 'ABC234', teacherName: 'T', topic: 'Carrying' }),
  botNumber: jest.fn().mockReturnValue('923000000000'),
}));
jest.mock('../../bot/shared/utils/html-to-pdf', () => ({ htmlToPdf: jest.fn().mockResolvedValue(Buffer.from('%PDF-1.4 fake')) }));
jest.mock('../../bot/shared/storage/r2', () => ({
  uploadBuffer: jest.fn().mockResolvedValue('https://r2/x'), downloadFromR2: jest.fn(),
}));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn() }));
jest.mock('../../bot/shared/utils/structured-logger', () => ({ logEvent: jest.fn() }));

const supabase = require('../../bot/shared/config/supabase');
const LLM = require('../../bot/shared/services/llm-client');
const Digest = require('../../bot/shared/services/quiz/transcript-quiz-digest.service');
const Share = require('../../bot/shared/services/quiz/video-quiz-share.service');
const WhatsAppService = require('../../bot/shared/services/whatsapp.service');
const { installFrom } = require('./helpers/supabase-chain');
const Gen = require('../../bot/shared/services/quiz/transcript-quiz-generate.service');
const Handoff = require('../../bot/shared/services/quiz/transcript-quiz-handoff.service');
const WebItems = require('../../bot/shared/services/quiz/web-quiz-items');
const KV = require('../../bot/shared/services/quiz/transcript-quiz-key-verify.service');
const { installAgreeingSolver } = require('./helpers/key-verify-agree');
const { installNoPictureRepair } = require('./helpers/no-picture-repair');

const QID = '44444444-4444-4444-8444-444444444444';
const TID = '55555555-5555-4555-8555-555555555555';
const SID = '66666666-6666-4666-8666-666666666666';
const PHONE = '923001234567';
const QUIZ = {
  id: QID, teacher_id: TID, coaching_session_id: SID, quiz_source: 'transcript', topic: 'Carrying', subject: 'maths',
  language: 'en', status: 'generating', grade: '2', meta: { step: 'digest', source: 'list' },
};
const USER = { id: TID, name: 'T', phone_number: PHONE, preferred_language: 'en' };
const DIGEST = {
  topic: 'Adding with carrying', topic_as_taught: 'Adding with carrying', subject: 'maths', grade_band: '1-2', confidence: 0.9,
  slos: [{ id: 'S1', statement: 'a', statement_en: 'a', statement_ur: 'ا', taught_level: 'apply' },
    { id: 'S2', statement: 'b', statement_en: 'b', statement_ur: 'ب', taught_level: 'understand' }],
  key_terms: [], examples_used: ['146 + 27'], misconceptions_surfaced: ['carries out of every column'],
};
const said = (i) => `${100 + i} plus ${20 + i} makes ${120 + 2 * i}, ones first, then tens`;
function goodQuestion(i, slo, level) {
  return {
    slo_id: slo, level, question: `Question ${i}: what is ${100 + i} + ${20 + i}?`,
    options: [`${120 + 2 * i}`, `${130 + 2 * i}`, `${110 + 2 * i}`], correct_index: 0,
    explanation: `Add the ones, then the tens: ${120 + 2 * i}.`,
    selected_because: `Question ${i} checks adding two numbers in columns.`,
    distractor_misconceptions: { 1: 'carried when no column reached ten', 2: 'dropped a ten' },
    option_feedback: { correct: 'Yes — ones first, then tens.', wrong: { 1: 'No column reached ten, so nothing carries.', 2: 'A ten was lost from the tens column.' } },
    source_quote: said(i), teaching_error: null,
  };
}
const EIGHT = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => goodQuestion(i, i % 2 ? 'S1' : 'S2', i % 2 ? 'apply' : 'understand'));
// Two questions quote the teacher's QUESTION, not the moment that answers it: the source
// check refuses them, nothing fixes them, and it drops both (8 → 6, the floor).
const SET_ASIDE = [2, 6];
const AUTHORED = EIGHT.map((q, i) => (SET_ASIDE.includes(i) ? { ...q, source_quote: 'Which column do we add first?' } : q));
const TRANSCRIPT = [
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => `[0${i}:00] Teacher: ${said(i)}.`),
  '[09:00] Teacher: Which column do we add first?',
].join('\n').repeat(3);
const SESSION = {
  id: SID, user_id: TID, status: 'completed', observation_type: null, transcript_text: TRANSCRIPT, transcript_language: 'en',
  analysis_data: { topic: 'Carrying', subject: 'maths' }, created_at: '2026-09-22T05:00:00Z', users: USER,
};

function reply(json) {
  return { choices: [{ message: { content: JSON.stringify(json) }, finish_reason: 'stop' }], usage: { cost: 0.002 } };
}
function wire() {
  const settings = [{ key: 'quiz_author_gates_v2', value: true }];
  installFrom(supabase.from, ({
    quizzes: (calls) => (calls.some((c) => c[0] === 'update') ? { data: [{ id: QID }] } : { data: [QUIZ] }),
    coaching_sessions: { data: [SESSION] },
    niete_lp_downloads: { data: [] },
    quiz_questions: (calls) => (calls.some((c) => c[0] === 'insert') ? { data: null, error: null } : { data: [] }),
    users: { data: [USER] },
    app_settings: (calls) => {
      const eq = calls.find((c) => c[0] === 'eq' && c[1] === 'key');
      const inn = calls.find((c) => c[0] === 'in' && c[1] === 'key');
      const keys = eq ? [eq[2]] : (inn ? inn[2] : []);
      return { data: settings.filter((r) => keys.includes(r.key)) };
    },
  }));
}
const inserted = () => supabase.from.callsFor('quiz_questions').flat().filter((c) => c[0] === 'insert').map((c) => c[1]).pop();
const metaWith = (status) => supabase.from.callsFor('quizzes').flat()
  .filter((c) => c[0] === 'update' && c[1] && c[1].status === status).map((c) => c[1].meta).pop();

/** A blind solver that finds no right option on the questions `bad` picks, and agrees with every other key. */
function solverRejecting(bad) {
  return jest.spyOn(Gen, 'verifyKeys').mockImplementation(async ({ questions, indices = null }) => {
    const idx = Array.isArray(indices) ? indices : questions.map((_, i) => i);
    return {
      verdicts: idx.map((index) => {
        const keyed = KV.keyedIndices(questions[index]);
        return bad(questions[index])
          ? { index, verdict: 'none_correct', keyed, blind: [], note: 'no option is right' }
          : { index, verdict: 'agree', keyed, blind: keyed, note: '' };
      }),
      model: 'stub-solver', costUsd: 0.001, latencyMs: 1,
    };
  });
}
const stemIs = (n) => (q) => new RegExp(`^Question ${n}:`).test(String(q && q.question));

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Gen, 'sleep').mockResolvedValue(undefined);
  jest.spyOn(Handoff, 'sleep').mockResolvedValue(undefined);
  installAgreeingSolver(Gen);
  installNoPictureRepair(Gen);
  WebItems.__resetCache();
  WhatsAppService.sendMessage.mockResolvedValue(true);
  Share.mintCode.mockResolvedValue({ id: 'sc-1', code: 'ABC234', teacherName: 'T', topic: 'Carrying' });
  Digest.run.mockResolvedValue({ digest: DIGEST, grade: '2', gradeSource: 'profile', lpHint: null, model: 'dm', costUsd: 0.002 });
  // Every rewrite and every replacement from the lesson comes back empty, as on 30 Nov.
  const create = jest.fn(async (params) => {
    const prompt = params.messages[0].content;
    if (/You are writing a short WhatsApp quiz/.test(prompt)) return reply({ lesson_summary: 'You taught adding with carrying, ones first.', questions: AUTHORED });
    if (/You are FIXING a short WhatsApp quiz/.test(prompt)) return reply({ questions: [] });
    throw new Error(`unexpected model call: ${prompt.slice(0, 80)}`);
  });
  LLM.getClientForModel.mockReturnValue({ client: { chat: { completions: { create } } }, model: 'fake' });
  wire();
});

test('the source check sets two aside and ships six; one wrong key there → a set-aside question takes its place and the quiz ships', async () => {
  solverRejecting(stemIs(5));
  const r = await Gen.process(QID, { phone: PHONE });
  expect(r).toEqual(expect.objectContaining({ ok: true }));
  const stems = inserted().map((x) => x.question_text);
  expect(stems).toHaveLength(6);
  expect(stems.some((s) => /^Question 5:/.test(s))).toBe(false);          // the wrong key never ships
  expect(stems.filter((s) => /^Question [37]:/.test(s))).toHaveLength(1);  // one set-aside question came back
  const meta = metaWith('ready');
  expect(meta.source_fidelity).toMatchObject({ dropped: 2 });
  expect(meta.key_verify).toMatchObject({ status: 'reserved', reserved: 1 });
  expect(meta.key_verify.disagreements.map((d) => d.outcome)).toEqual(['reserved']);
});

test('a set-aside question the solver also rejects is not used: the quiz fails as key_disagreement, as before', async () => {
  solverRejecting((q) => stemIs(5)(q) || stemIs(3)(q) || stemIs(7)(q));
  const r = await Gen.process(QID, { phone: PHONE });
  expect(r).toEqual(expect.objectContaining({ failed: true, reason: 'key_disagreement' }));
  expect(inserted()).toBeUndefined();
  expect(metaWith('failed').key_verify.refused).toMatch(/set aside/);
});
