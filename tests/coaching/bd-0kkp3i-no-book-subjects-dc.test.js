/**
 * bd-0kkp3i (queue #338, operator 1 Dec) — Education and Tarjuma-tul-Quran, Grades 11-12, in Digital Coaching.
 *
 * A teacher picks the class in the app (grade + subject name) when she sends the recording. The two subjects have no
 * book, so no catalogue entry and no lesson plan: the pick carries a name only. This holds the DC path to what the
 * operator asked: the recording reaches analysis and persists without error, the subject is read as the teacher's own
 * pick (high confidence), and nothing about the rubric or the prompt changes (no subject group: the three
 * subject-tagged FICO rows stay out, as for Islamiat). Same seam as bd-fmf24g.9-teacher-class-reaches-analyser.test.js.
 */
jest.mock('../../bot/shared/services/coaching/frameworks/fico17-v6/shadow', () => require('./_helpers/no-v6-shadow')); // bd-zjj69d: not about the rubric; see _helpers/no-v6-shadow.js
const persisted = [];
let mockDownloadRows = [];
const tablesQueried = [];

jest.mock('../../bot/shared/config/supabase', () => {
  const makeBuilder = (table) => {
    const builder = {
      select: jest.fn(() => builder),
      update: jest.fn((patch) => { persisted.push(patch); return builder; }),
      eq: jest.fn(() => builder), not: jest.fn(() => builder), // .not: the terminal guard's predicate (bd-n9832)
      
      gte: jest.fn(() => builder),
      in: jest.fn(() => builder),
      order: jest.fn(() => builder),
      limit: jest.fn(() => builder),
      single: jest.fn(() => Promise.resolve({ data: global.__SUBJ_SESSION, error: null })),
      maybeSingle: jest.fn(() => Promise.resolve({ data: { users: { preferred_language: 'en' } }, error: null })),
      then: (resolve) => resolve(
        table === 'niete_lp_downloads'
          ? { data: mockDownloadRows, error: null }
          : { data: null, error: null },
      ),
    };
    return builder;
  };
  return { from: jest.fn((table) => { tablesQueried.push(table); return makeBuilder(table); }) };
});
const mockLog = jest.fn();
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: (...a) => mockLog(...a) }));
jest.mock('../../bot/shared/utils/constants', () => ({ PEDAGOGICAL_ANALYSIS_MEDIA_ID: null }));
jest.mock('jsonrepair', () => ({ jsonrepair: (s) => s }), { virtual: true });
jest.mock('dotenv', () => ({ config: () => ({}) }), { virtual: true });
jest.mock('../../bot/shared/services/whatsapp.service', () => ({
  sendMessage: jest.fn(() => Promise.resolve()), sendSticker: jest.fn(() => Promise.resolve()),
}));
const mockAnalyze = jest.fn(() => Promise.resolve({
  analysis: { framework: 'fico', executive_summary: 'ok', domains: {} },
  usage: { input_tokens: 1, output_tokens: 1, cached_tokens: 0, cost: 0 },
}));
jest.mock('../../bot/shared/services/gpt5-mini.service', () => ({
  analyzePedagogy: (...args) => mockAnalyze(...args),
  extractReflectiveCorpus: jest.fn(() => Promise.resolve(null)),
}));
jest.mock('../../bot/shared/services/coaching/coaching-session.service', () => ({
  updateStatus: jest.fn(() => Promise.resolve()), markAsFailed: jest.fn(() => Promise.resolve()),
}));
jest.mock('../../bot/shared/services/coaching/report-generator.service', () => ({
  fetchAndCompressPriorFeedback: jest.fn(() => Promise.resolve({ exists: false })),
}));
jest.mock('../../bot/shared/services/coaching/frameworks/framework-selector', () => ({
  selectFrameworkWithReason: jest.fn(() => Promise.resolve({
    framework: { name: 'fico', applyLpFidelity: jest.fn() }, frameworkKey: 'fico', reason: 'default',
  })),
}));
jest.mock('../../bot/shared/config/coaching-messages', () => ({ getCoachingMessage: jest.fn(() => 'msg') }));
jest.mock('../../bot/shared/services/coaching/reflective-conversation.service', () => ({
  conductReflectiveConversation: jest.fn(() => Promise.resolve()),
}));
jest.mock('../../bot/shared/services/coaching/coaching-job-queue.service', () => ({
  queueReport: jest.fn(() => Promise.resolve()),
}));

const AnalysisProcessor = require('../../bot/shared/services/coaching/analysis-processor.service');

const SID = 'sess-no-book';
function session(teacherClass) {
  return {
    id: SID, user_id: 'u-1', observation_type: 'self_observation', transcript_text: 'transcript',
    transcript_language: 'ur', audio_duration_seconds: 960, classroom_photos: [],
    users: { name: 'Ayesha', phone_number: '92300' },
    conversation_state: { teacher_class: { ...teacherClass, picked_at: '2026-12-01T08:00:00.000Z' } },
  };
}
const metaHandedToModel = () => mockAnalyze.mock.calls[0][1];
const lastAnalysisData = () => [...persisted].reverse().find((p) => p && p.analysis_data)?.analysis_data;
const warns = () => mockLog.mock.calls.filter((c) => c[2] === 'warn' && !/REDIS_URL not configured/.test(String(c[0])));
const errors = () => mockLog.mock.calls.filter((c) => c[2] === 'error');

beforeEach(() => {
  jest.clearAllMocks();
  persisted.length = 0;
  tablesQueried.length = 0;
  mockDownloadRows = [];
});

describe('a Grade 11-12 pick of a subject with no book reaches analysis without error', () => {
  test.each([
    ['G11 Education, picked by name (no key, no plan)', { grade: 11, subject: 'Education' }, 'education', '11'],
    ['G12 Tarjuma-tul-Quran, picked by name', { grade: 12, subject: 'Tarjuma-tul-Quran' }, 'tarjuma_tul_quran', '12'],
    ['G12 Tarjuma-tul-Quran, its own key', { grade: 12, subject: 'Tarjuma-tul-Quran', subject_key: 'tarjuma_tul_quran' }, 'tarjuma_tul_quran', '12'],
    ['G11 Education, Urdu name (an Urdu page)', { grade: 11, subject: 'تعلیم' }, 'education', '11'],
    ['G12 Tarjuma-tul-Quran, Urdu name', { grade: 12, subject: 'ترجمۃ القرآن' }, 'tarjuma_tul_quran', '12'],
  ])('%s', async (_n, pick, code, grade) => {
    global.__SUBJ_SESSION = session(pick);
    await AnalysisProcessor.processAnalysis(SID, { from: '92300' });
    expect(mockAnalyze).toHaveBeenCalledTimes(1);
    expect(metaHandedToModel()).toMatchObject({ subject: code, grade, subjectConfidence: 'high' });
    expect(lastAnalysisData().subject_resolution).toEqual({
      code, grade, confidence: 'high', source: 'teacher', group: null, subject_unconfirmed: false,
    });
    expect(tablesQueried).not.toContain('niete_lp_downloads');
    expect(errors()).toHaveLength(0);
    expect(warns()).toHaveLength(0);
  });
});
