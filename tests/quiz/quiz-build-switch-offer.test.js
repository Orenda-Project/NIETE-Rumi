'use strict';
/**
 * app_settings `quiz_new_builds` = "off", at the recording offer. The offer reads the lesson with the quiz model (the
 * digest) before any quiz job exists, so the generate step's check (quiz-build-switch.test.js) cannot stop that call.
 *
 *   - not tapped: stopped before the session's row is claimed, so the lesson can still get a quiz later;
 *   - tapped in WhatsApp: a quiz that already exists answers as before; otherwise the teacher is told, nothing written;
 *   - tapped on the report page: the page reads the row, so the stop is saved there, and a retry is given back.
 *
 * Real modules: transcript-quiz-offer, closed-window-offer, report-page-quiz. Mocked: the database (an in-memory
 * fake), WhatsApp, the queue, the digest model call, logging. Invented fixtures.
 */
process.env.TRANSCRIPT_QUIZ_ENABLED = 'true';

jest.mock('../../bot/shared/config/supabase', () => ({ from: jest.fn() }));
jest.mock('../../bot/shared/services/whatsapp.service', () => ({
  sendVideoWithButtons: jest.fn().mockResolvedValue(true),
  sendInteractiveButtons: jest.fn().mockResolvedValue(true),
  sendMessage: jest.fn().mockResolvedValue(true),
  sendReaction: jest.fn().mockResolvedValue(true),
}));
jest.mock('../../bot/shared/services/quiz/quiz-delivery.service', () => ({ _hasOpenMessageWindow: jest.fn().mockResolvedValue(true) }));
jest.mock('../../bot/shared/services/feature-intro.service', () => ({
  hasSeenIntroVideo: jest.fn().mockResolvedValue(false), introShownCount: jest.fn().mockResolvedValue(5), markVideoShown: jest.fn().mockResolvedValue(true),
}));
jest.mock('../../bot/shared/services/quiz/transcript-quiz-digest.service', () => ({ run: jest.fn() }));
jest.mock('../../bot/shared/services/queue', () => ({ queueJob: jest.fn().mockResolvedValue(true) }));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn() }));
jest.mock('../../bot/shared/utils/structured-logger', () => ({ logEvent: jest.fn() }));

const supabase = require('../../bot/shared/config/supabase');
const WhatsAppService = require('../../bot/shared/services/whatsapp.service');
const Digest = require('../../bot/shared/services/quiz/transcript-quiz-digest.service');
const { logEvent } = require('../../bot/shared/utils/structured-logger');
const Offer = require('../../bot/shared/services/quiz/transcript-quiz-offer.service');
const { HELD_REASON } = require('../../bot/shared/services/quiz/closed-window-offer');
const { UX_STRINGS } = require('../../bot/shared/config/ux-strings');

const KEY = 'quiz_new_builds';
const SID = '0c0ac0ac-1111-4111-8111-000000000001';
const UID = 'u0000000-2222-4222-8222-000000000002';
const PHONE = '920000000001';
const QID = '9a000000-0000-4000-8000-0000000000aa';
const USER = { id: UID, name: 'T', phone_number: PHONE, preferred_language: 'en' };
const SESSION = {
  id: SID, user_id: UID, status: 'completed', observation_type: null, transcript_text: 'x'.repeat(5000),
  transcript_language: 'en', analysis_data: {}, created_at: '2026-11-20T08:00:00Z', users: USER,
};
const rowOf = (status, meta = {}) => ({
  id: QID, teacher_id: UID, coaching_session_id: SID, quiz_source: 'transcript', status, language: 'en', subject: 'science', topic: 'Plants', meta,
});
const held = (extra = {}) => rowOf('skipped', { step: 'skipped', skip_reason: HELD_REASON, held_path: 'template', ...extra });

/** eq/in filters really filter; an insert honours the one-recording-quiz-per-session index. */
let db;
let settingError;
function fakeFrom(table) {
  const filters = [];
  let op = 'select';
  let payload = null;
  const rows = () => (db[table] || []).filter((r) => filters.every(([k, v, kind]) => {
    const val = k.includes('->>') ? (r[k.split('->>')[0]] || {})[k.split('->>')[1]] : r[k];
    return kind === 'in' ? v.includes(val) : val === v;
  }));
  const run = () => {
    if (table === 'app_settings' && settingError && filters.some((f) => f[1] === KEY)) return { data: null, error: settingError };
    if (op === 'insert') {
      if (table === 'quizzes' && db.quizzes.some((r) => r.coaching_session_id === payload.coaching_session_id)) {
        return { data: null, error: { code: '23505', message: 'duplicate' } };
      }
      const row = { id: QID, ...payload };
      db[table].push(row);
      return { data: [row], error: null };
    }
    if (op === 'update') {
      const hit = rows();
      hit.forEach((r) => Object.assign(r, payload));
      return { data: hit.map((r) => ({ id: r.id })), error: null };
    }
    return { data: rows(), error: null };
  };
  const one = async () => { const r = run(); return { data: (r.data || [])[0] || null, error: r.error }; };
  const chain = {
    select: () => chain, order: () => chain, limit: () => chain, not: () => chain, gte: () => chain,
    insert: (row) => { op = 'insert'; payload = row; return chain; },
    update: (patch) => { op = 'update'; payload = patch; return chain; },
    eq: (k, v) => { filters.push([k, v, 'eq']); return chain; },
    in: (k, v) => { filters.push([k, v, 'in']); return chain; },
    maybeSingle: one, single: one,
    then: (res, rej) => Promise.resolve(run()).then(res, rej),
  };
  return chain;
}

beforeEach(() => {
  jest.clearAllMocks();
  settingError = null;
  db = { coaching_sessions: [{ ...SESSION }], users: [{ ...USER }], quizzes: [], app_settings: [{ key: KEY, value: 'off' }], lp_deliveries: [] };
  supabase.from.mockImplementation(fakeFrom);
  Digest.run.mockRejectedValue(new Error('the offer reached its model call'));
});
const stopped = () => logEvent.mock.calls.filter((c) => c[0] === 'quiz_builds.stopped');
const STOPPED = [['quiz_builds.stopped', { step: 'offer', quiz_source: 'transcript', round: false }]];

describe('not tapped', () => {
  test('stopped before the model call and before a row is made; nothing is sent', async () => {
    expect(await Offer.processOffer(SID, { phone: PHONE })).toEqual({ skipped: 'builds_off' });
    expect(Digest.run).not.toHaveBeenCalled();
    expect(db.quizzes).toEqual([]);
    expect(WhatsAppService.sendMessage).not.toHaveBeenCalled();
    expect(WhatsAppService.sendInteractiveButtons).not.toHaveBeenCalled();
    expect(stopped()).toEqual(STOPPED);
  });

  test('a held offer stays held', async () => {
    db.quizzes = [held()];
    await Offer.processOffer(SID, { phone: PHONE });
    expect(db.quizzes).toEqual([held()]);
    expect(stopped()).toEqual(STOPPED);
  });

  test('no row for the switch: the offer runs as before', async () => {
    db.app_settings = [];
    await Offer.processOffer(SID, { phone: PHONE });
    expect(Digest.run).toHaveBeenCalledTimes(1);
    expect(stopped()).toEqual([]);
  });

  test('a failed read of the switch: the offer runs, and the failed read is logged', async () => {
    settingError = { message: 'db down' };
    await Offer.processOffer(SID, { phone: PHONE });
    expect(Digest.run).toHaveBeenCalledTimes(1);
    expect(logEvent).toHaveBeenCalledWith('quiz_builds.switch_unreadable', { error: 'db down' });
  });
});

describe('tapped in WhatsApp ("Make a quiz" on the report)', () => {
  test.each([['no row yet', []], ['a held row', [held()]]])('%s: the teacher is told to try later, and nothing is written', async (_name, quizzes) => {
    db.quizzes = quizzes;
    const before = JSON.parse(JSON.stringify(db.quizzes));
    expect(await Offer.processOffer(SID, { phone: PHONE, accepted: true })).toEqual({ skipped: 'builds_off' });
    expect(Digest.run).not.toHaveBeenCalled();
    expect(db.quizzes).toEqual(before);
    expect(WhatsAppService.sendMessage.mock.calls).toEqual([[PHONE, UX_STRINGS.tqCouldNotStartLater.en]]);
    expect(stopped()).toEqual(STOPPED);
  });

  test('a quiz that is already made answers exactly as before', async () => {
    db.quizzes = [rowOf('sent', { step: 'sent' })];
    expect(await Offer.processOffer(SID, { phone: PHONE, accepted: true })).toEqual({ answered: 'sent', quizId: QID });
    expect(WhatsAppService.sendMessage.mock.calls).toEqual([[PHONE, UX_STRINGS.tqAlreadySent.en]]);
    expect(stopped()).toEqual([]);
  });
});

describe('tapped on the report page', () => {
  const tap = (extra = {}) => Offer.processOffer(SID, { phone: PHONE, accepted: true, page: true, tapAt: '2026-11-20T09:00:00Z', surface: 'cr', ...extra });

  test('the stop is saved for the page to show; no model call and no message', async () => {
    db.quizzes = [held({ made_via: 'page', page_make_at: '2026-11-20T09:00:00Z' })];
    expect(await tap()).toEqual({ skipped: 'builds_off', quizId: QID });
    expect(Digest.run).not.toHaveBeenCalled();
    expect(db.quizzes[0]).toMatchObject({ status: 'skipped', meta: { skip_reason: 'builds_off', made_via: 'page' } });
    expect(WhatsAppService.sendMessage).not.toHaveBeenCalled();
    expect(stopped()).toEqual(STOPPED);
  });

  test.each([[1, 0], [2, 1]])('retry %i is given back (%i used)', async (remakes, used) => {
    db.quizzes = [held({ made_via: 'page', page_remakes: remakes })];
    await tap({ remakes });
    expect(Number(db.quizzes[0].meta.page_remakes) || 0).toBe(used);
  });

  test('a quiz that is already made is left alone', async () => {
    db.quizzes = [rowOf('sent', { step: 'sent', made_via: 'page' })];
    expect(await tap()).toEqual({ answered: 'sent', quizId: QID });
    expect(db.quizzes[0].status).toBe('sent');
    expect(stopped()).toEqual([]);
  });
});
