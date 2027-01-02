'use strict';
/**
 * The three places that save what was said in a lesson or in the coach's talk, run for real with the switch on and off:
 * the transcription step, the job that transcribes a lesson again, and the coach's talk. Only the edges are faked.
 * Made-up names only.
 */
process.env.NODE_ENV = 'test';
const mockDb = { rows: {}, saved: [] };
jest.mock('../../../bot/shared/config/supabase', () => ({
  from(table) {
    let patch = null;
    const where = {};
    let only = null; // the columns asked for, when they are a plain list
    const cut = (r) => (only ? Object.fromEntries(only.filter((k) => k in r).map((k) => [k, r[k]])) : r);
    const found = () => (mockDb.rows[table] || []).filter((r) => Object.entries(where).every(([c, v]) => !(c in r) || (Array.isArray(v) ? v.includes(r[c]) : r[c] === v)));
    const rows = () => found().map(cut);
    const c = {
      select(cols) { if (cols && !/[*(]/.test(cols)) only = cols.split(',').map((x) => x.trim()); return c; }, limit() { return c; }, order() { return c; }, is() { return c; }, gte() { return c; }, neq() { return c; }, not() { return c; }, or() { return c; }, lt() { return c; },
      eq(col, v) { where[col] = v; return c; }, in(col, v) { where[col] = v; return c; },
      update(p) { patch = p; return c; },
      single: async () => (rows()[0] ? { data: rows()[0], error: null } : { data: null, error: { message: 'none' } }),
      maybeSingle: async () => ({ data: table === 'coaching_sessions' && !where.id ? null : rows()[0] || null, error: null }),
      then(ok, no) {
        if (patch) { mockDb.saved.push(patch); found().forEach((r) => Object.assign(r, patch)); }
        return Promise.resolve({ data: rows(), error: null }).then(ok, no);
      },
    };
    return c;
  },
}));
jest.mock('../../../bot/shared/services/whatsapp.service', () => new Proxy({}, { get: (_t, k) => (k === 'downloadMedia' ? async () => Buffer.from('sound') : async () => true) }));
jest.mock('../../../bot/shared/storage/r2', () => ({ uploadClassroomAudio: async () => 'https://files.example/a.ogg', downloadFromR2: async () => Buffer.from('sound') }));
jest.mock('../../../bot/shared/utils/language-cache', () => ({ getUserLanguage: async () => 'ur', setUserLanguage: async () => true }));
jest.mock('../../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logWarn: jest.fn(), logError: jest.fn(), generateCorrelationId: () => 't', runWithCorrelation: (_i, f) => f() }));
jest.mock('../../../bot/shared/utils/language-detector', () => ({ ...jest.requireActual('../../../bot/shared/utils/language-detector'), analyzeLanguage: jest.fn(() => ({ shouldUpdate: false, reason: 'same', details: {} })) }));
jest.mock('../../../bot/shared/services/coaching/coaching-session.service', () => ({ updateStatus: async () => ({}), updateConversationState: async () => ({}) }));
const mockSaveLesson = jest.fn(async () => ({ applied: true }));
jest.mock('../../../bot/shared/services/coaching/session-terminal', () => ({ updateIfNotTerminal: (...a) => mockSaveLesson(...a), TERMINAL_STATUSES: [], TERMINAL_IN_FILTER: '()', isTerminalStatus: () => false, refuseTapIfTerminal: async () => false }));
jest.mock('../../../bot/shared/services/gpt5-mini.service', () => ({ completeJson: jest.fn(async () => { throw new Error('stop here'); }) }));
jest.mock('../../../bot/shared/services/observe/observe-debrief-audio-archive', () => ({ archiveDebriefAudio: async () => null }));
const mockRelabel = jest.fn(async () => null);
jest.mock('../../../bot/shared/services/observe/debrief-role-pass', () => ({ relabel: (...a) => mockRelabel(...a) }));

const Transcriber = require('../../../bot/shared/services/coaching/transcription-processor.service');
const { analyzeLanguage } = require('../../../bot/shared/utils/language-detector');
const { completeJson } = require('../../../bot/shared/services/gpt5-mini.service');
const { backfillSession } = require('../../../bot/shared/services/coaching/fidelity/section-b-backfill.service');
const { processDebriefRecording } = require('../../../bot/shared/services/observe/observe-debrief.service');
const { KEY, _resetCache } = require('../../../bot/shared/services/coaching/lesson-names/service');

const CALLED = 'وریشہ، آپ بتائیں۔';
const heard = (head) => ({
  transcript: `[00:05] ${head}: ${CALLED}\n\n[00:09] ${head}: آج ہم اسم پڑھیں گے، یعنی کسی چیز کا نام۔ یہ کتاب ہے، یہ قلم ہے، اور یہ ہمارا سکول ہے۔ سب بچے اپنی کاپی کھولیں اور پہلا سوال لکھیں۔ پھر ہم مل کر جواب دیکھیں گے اور بات کریں گے کہ کل کیا پڑھنا ہے۔`,
  language: 'ur', cost: 0.01,
  tokens: [{ text: 'وریشہ', start_ms: 5000, end_ms: 5400, speaker: '1', language: 'ur' }, { text: '، آپ بتائیں۔', start_ms: 5400, end_ms: 6000, speaker: '1', language: 'ur' }],
  silences: [{ start_ms: 5400, end_ms: 9000, prevText: 'وریشہ', nextText: '' }],
  diarization: { confidence: 0.9, speakers: [{ id: '1', segments: [{ text: CALLED }] }], segments: [{ text: CALLED }] },
});
const set = (value) => { mockDb.rows.app_settings = [{ key: KEY, value }]; _resetCache(); };

beforeEach(() => {
  jest.clearAllMocks();
  mockDb.saved = [];
  mockDb.rows = {
    coaching_sessions: [{ id: 's-1', user_id: 't-1', observer_user_id: 'c-1', observation_type: 'leader_observation', status: 'completed', audio_url: null, audio_duration_seconds: 1900, debrief_status: 'pending', users: { phone_number: '92300FIXTURE', name: 'Zarneen Testwala', preferred_language: 'ur' }, analysis_data: { framework: 'fico', lp_fidelity: { status: 'ok', fidelity_pct: null }, observer_debrief: { audio_id: 'a-1' } } }],
    users: [{ id: 't-1', name: 'Zarneen Testwala' }, { id: 'c-1', name: 'Mehrosh Testwala', phone_number: '92300FIXTURE2', preferred_language: 'ur' }],
    class_teachers: [{ class_id: 'cl-1', teacher_user_id: 't-1', is_active: true }],
    class_enrollments: [{ class_id: 'cl-1', students: { student_name: 'Warisha' } }],
  };
});

describe.each([['on', true], ['off', false]])('switch %s', (_n, on) => {
  beforeEach(() => set(on));
  const expectNames = (text) => (on ? expect(text).not.toContain('وریشہ') : expect(text).toContain('وریشہ'));

  test('a lesson: transcript, speakers, word pieces and silences', async () => {
    jest.spyOn(Transcriber, 'transcribeWithDiarization').mockResolvedValue(heard('Teacher (UR)'));
    await Transcriber.processTranscription('s-1', { from: '92300FIXTURE', audioId: 'a-1' });
    const row = mockSaveLesson.mock.calls.map((c) => c[1]).find((p) => p.transcript_text);
    for (const column of ['transcript_text', 'diarization_data', 'tokens_raw', 'silence_markers']) expectNames(JSON.stringify(row[column]));
    expect(row).toMatchObject({ transcript_language: 'ur', diarization_confidence: 0.9, status: 'transcription_complete', transcription_cost: 0.01 });
    expect(row.tokens_raw.map((t) => [t.start_ms, t.end_ms])).toEqual([[5000, 5400], [5400, 6000]]);
    expect(analyzeLanguage.mock.calls[0][0].transcript).toContain('وریشہ'); // which language was spoken is read from what was said
  });

  test('a lesson transcribed again', async () => {
    const graded = jest.fn(async () => ({ status: 'ok', fidelity_pct: 55, moves: [], meta: {} }));
    const persist = jest.fn(async () => ({ ok: true }));
    Object.assign(mockDb.rows.coaching_sessions[0], { audio_url: 'https://files.example/a.ogg', lesson_plan_text: 'plan' });
    await backfillSession('s-1', {
      downloadAudio: async () => ({ path: '/none/a.ogg', cleanup() {} }),
      transcribe: async () => heard('Teacher (UR)'), computeLpFidelity: graded, applyLpFidelity: (a) => a, persist, probeDuration: async () => 1900, log: () => {}, now: () => new Date('2027-01-01T00:00:00Z'),
    });
    const patch = persist.mock.calls[0][1];
    for (const column of ['transcript_text', 'diarization_data', 'tokens_raw', 'silence_markers']) expectNames(JSON.stringify(patch[column]));
    expectNames(graded.mock.calls[0][0].transcript);
  });

  test('the coach and the teacher talking about it', async () => {
    jest.spyOn(Transcriber, 'transcribeWithDiarization').mockResolvedValue(heard('Coach (UR)'));
    await processDebriefRecording('s-1', { from: '92300FIXTURE2', audioId: 'a-1' }).catch(() => {});
    const talk = mockDb.saved.map((p) => p.analysis_data && p.analysis_data.observer_debrief).find((d) => d && d.transcript);
    expectNames(talk.transcript);
    expectNames(mockRelabel.mock.calls[0][0].transcript);
    expectNames(completeJson.mock.calls.map(([prompt]) => prompt).join('\n')); // what the model that writes the feedback is sent
    expect(Boolean(talk.names_out)).toBe(on);
  });
});

test('a talk recorded again after the switch went off does not keep the counts of the first recording', async () => {
  set(false);
  mockDb.rows.coaching_sessions[0].analysis_data = { observer_debrief: { audio_id: 'a-2', names_out: { v: 1, names: 3, words: 5, kept: 0 } } };
  jest.spyOn(Transcriber, 'transcribeWithDiarization').mockResolvedValue(heard('Coach (UR)'));
  await processDebriefRecording('s-1', { from: '92300FIXTURE2', audioId: 'a-2' }).catch(() => {});
  const talk = mockDb.saved.map((p) => p.analysis_data && p.analysis_data.observer_debrief).find((d) => d && d.transcript);
  expect(talk.transcript).toContain('وریشہ');
  expect(JSON.parse(JSON.stringify(talk))).not.toHaveProperty('names_out');
});
