'use strict';
/**
 * bd-t9mxp.1 — the quiz hand-out goes through the 24-hour window guard.
 *
 * Before: the PDF went free-form, then (when it "failed") a text, then the class link,
 * all free-form. Outside the window Meta accepts each and refuses it later (131047):
 * 417 quiz sheets in the week to 30 Nov (queue #457), every one filed as sent.
 * Closed now means: the share code is still minted and saved, nothing free-form is
 * sent, the guard sends the tap-to-get template, and the tap resends (firstSend false).
 */
process.env.INTERNAL_API_KEY = 'unit-internal-key-not-a-secret';
process.env.PORTAL_URL = 'https://portal.example';
process.env.WHATSAPP_BOT_NUMBER = '15550001111';
jest.mock('../../shared/config/supabase', () => ({ from: jest.fn() }));
jest.mock('../../shared/services/cache/railway-redis.service', () => ({ get: jest.fn(), set: jest.fn(), delete: jest.fn(), setNX: jest.fn() }));
jest.mock('../../shared/services/whatsapp.service', () => ({
  sendMessage: jest.fn().mockResolvedValue(true),
  sendDocument: jest.fn().mockResolvedValue(true),
  sendInteractiveButtons: jest.fn().mockResolvedValue(true),
  sendInteractiveMessage: jest.fn().mockResolvedValue(true),
}));
jest.mock('../../shared/storage/r2', () => ({ downloadFromR2: jest.fn(async () => Buffer.from('%PDF-1.4 fake')), uploadBuffer: jest.fn() }));
jest.mock('openchemlib', () => require('../../../tests/__mocks__/openchemlib.js'));
jest.mock('../../shared/utils/logger', () => ({ logToFile: jest.fn() }));
jest.mock('../../shared/utils/structured-logger', () => ({ logEvent: jest.fn() }));
const mockDeliverDocument = jest.fn();
jest.mock('../../shared/services/document-window-guard', () => ({
  ...jest.requireActual('../../shared/services/document-window-guard'),
  deliverDocument: (...a) => mockDeliverDocument(...a),
}));

const supabase = require('../../shared/config/supabase');
const WhatsAppService = require('../../shared/services/whatsapp.service');
const Handoff = require('../../shared/services/quiz/transcript-quiz-handoff.service');

const PHONE = '+92300FIXTURE1';
const TEACHER = '00000000-0000-4000-8000-0000000000aa';
const QUIZ = '00000000-0000-4000-8000-0000000000bb';
const CODE_ID = '00000000-0000-4000-8000-0000000000cc';

let settings;
let db;
function fakeFrom(table) {
  const q = { table, filters: [], op: 'select', payload: null };
  const one = () => {
    if (q.op === 'insert') { db.inserts.push({ table, payload: q.payload }); return { data: { id: CODE_ID, code: q.payload && q.payload.code }, error: null }; }
    if (table === 'quizzes') return { data: db.quiz, error: null };
    if (table === 'users') return { data: db.user, error: null };
    return { data: null, error: null };
  };
  const api = {
    select() { return api; }, insert(p) { q.op = 'insert'; q.payload = p; return api; }, update(p) { q.op = 'update'; q.payload = p; return api; },
    eq(c, v) { q.filters.push([c, v]); return api; }, in(c, v) { q.filters.push([c, v]); return api; },
    gte() { return api; }, lte() { return api; }, lt() { return api; }, gt() { return api; }, is() { return api; }, not() { return api; },
    order() { return api; }, limit() { return api; },
    maybeSingle: async () => one(), single: async () => one(),
    then(res, rej) {
      if (table === 'app_settings') {
        const keys = q.filters.flatMap(([, v]) => (Array.isArray(v) ? v : [v]));
        return Promise.resolve({ data: settings.filter((r) => keys.includes(r.key)), error: null }).then(res, rej);
      }
      if (q.op !== 'select') { db.updates.push({ table, payload: q.payload }); return Promise.resolve({ data: null, error: null }).then(res, rej); }
      return Promise.resolve({ data: [], error: null }).then(res, rej);
    },
  };
  return api;
}

function bundle(teacherLang = 'en') {
  return {
    quiz: { id: QUIZ, teacher_id: TEACHER, topic: 'Fractions', quiz_source: 'lp_v8', grade: 4, meta: {} },
    session: { created_at: '2026-11-20T08:00:00Z' }, questions: null, qRows: [{ external_id: 'q1' }, { external_id: 'q2' }],
    digest: { topic: 'Fractions' }, language: 'en', teacherLang, teacherName: 'Teacher Testwala',
    meta: { share_code: 'ABCDEF', share_code_id: CODE_ID, link: 'https://portal.example/q/ABCDEF', student_message: 'Class, play: https://portal.example/q/ABCDEF', pdf_key: 'k.pdf' },
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  settings = [];
  db = { quiz: null, user: null, inserts: [], updates: [] };
  supabase.from.mockImplementation(fakeFrom);
  try { require('../../shared/services/first-touch/quiz-forward')._resetCache(); } catch (_) { /* red run: not there yet */ }
  Handoff.sleep = async () => {};
});

beforeEach(() => {
  jest.clearAllMocks();
  settings = [];
  db = { quiz: null, user: null, inserts: [], updates: [] };
  supabase.from.mockImplementation(fakeFrom);
  Handoff.sleep = async () => {};
});

const open = () => mockDeliverDocument.mockImplementation(async ({ sendFree }) => ({ route: 'free', sent: await sendFree() }));

test('window open → the PDF goes through the guard, then the class link, as before', async () => {
  open();
  const out = await Handoff.sendHandoff(QUIZ, PHONE, { prepared: bundle('ur') });
  expect(out).toMatchObject({ ok: true, pdfSent: true });
  expect(WhatsAppService.sendDocument).toHaveBeenCalledTimes(1);
  const last = WhatsAppService.sendMessage.mock.calls[WhatsAppService.sendMessage.mock.calls.length - 1];
  expect(last[1]).toBe('Class, play: https://portal.example/q/ABCDEF');
  const args = mockDeliverDocument.mock.calls[0][0];
  expect(args).toMatchObject({ phone: PHONE, kind: 'quiz', ref: QUIZ, language: 'ur' });
  expect(args.label).toContain('Fractions');
});

test('window closed, template sent → nothing free-form at all: no PDF, no stand-in text, no link', async () => {
  mockDeliverDocument.mockResolvedValue({ route: 'template', sent: true });
  const out = await Handoff.sendHandoff(QUIZ, PHONE, { prepared: bundle('en') });
  expect(out).toMatchObject({ ok: true, pdfSent: false, windowClosed: true });
  expect(WhatsAppService.sendDocument).not.toHaveBeenCalled();
  expect(WhatsAppService.sendMessage).not.toHaveBeenCalled();
});

test('window closed, no template → nothing free-form either, and the result says why', async () => {
  mockDeliverDocument.mockResolvedValue({ route: 'skipped', sent: false, reason: 'window_closed' });
  const out = await Handoff.sendHandoff(QUIZ, PHONE, { prepared: bundle('en') });
  expect(out).toMatchObject({ ok: true, pdfSent: false, windowClosed: true });
  expect(WhatsAppService.sendMessage).not.toHaveBeenCalled();
});

test('window closed on the FIRST send → the code is still saved (so the tap can resend it) and the row says the window was closed', async () => {
  mockDeliverDocument.mockResolvedValue({ route: 'template', sent: true });
  await Handoff.sendHandoff(QUIZ, PHONE, { prepared: bundle('en'), firstSend: true });
  const upd = db.updates.find((u) => u.table === 'quizzes' && u.payload && u.payload.meta);
  expect(upd.payload.meta).toMatchObject({ share_code_id: CODE_ID, pdf_sent: false, link_sent: false, window_closed: 'template' });
});
