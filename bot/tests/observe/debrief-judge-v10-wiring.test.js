/**
 * FEAT-053 bd-28 — debrief recording capture (web side) + processing (worker
 * side). D26: zero new columns — everything merge-writes into
 * analysis_data.observer_debrief; the job type is observe_debrief and must
 * NEVER route through queueTranscription (its processor overwrites the
 * LESSON transcript on the same row).
 */

// bd-44: unit tests exercise the TEXT fallback path (renderCoachCard → null);
// the card render itself is covered in observe-coach-card.test.js.
jest.mock('../../shared/services/observe/observe-coach-card', () => ({
  ...jest.requireActual('../../shared/services/observe/observe-coach-card'),
  renderCoachCard: jest.fn().mockResolvedValue(null),
}));
jest.mock('../../shared/services/whatsapp.service', () => ({
  sendMessage: jest.fn().mockResolvedValue(true),
  downloadMedia: jest.fn().mockResolvedValue(Buffer.from('fake-ogg-bytes')),
}));
jest.mock('../../shared/services/observe/observe-state.service', () => ({
  setState: jest.fn().mockResolvedValue(true),
  getState: jest.fn().mockResolvedValue(null),
  clearState: jest.fn().mockResolvedValue(true),
}));
jest.mock('../../shared/services/coaching/coaching-job-queue.service', () => ({
  queueObserveDebrief: jest.fn().mockResolvedValue('msg-id-1'),
  queueJob: jest.fn().mockResolvedValue('msg-id-1'),
}));
jest.mock('../../shared/services/gpt5-mini.service', () => ({
  completeJson: jest.fn(),
}));
jest.mock('../../shared/services/coaching/transcription-processor.service', () => ({
  transcribeWithDiarization: jest.fn(),
}));

// Stateful row mock — models the REAL PostgREST contract: an update()'s
// analysis_data is what the next select() reads back (read-merge-write
// chains depend on this; a static fixture would hide lost-merge bugs).
const mockDb = { row: null };
const mockSingle = jest.fn(() => Promise.resolve(
  mockDb.row ? { data: mockDb.row, error: null } : { data: null, error: { message: 'not found' } }));
const mockUpdateEq = jest.fn().mockResolvedValue({ data: null, error: null });
const mockUpdate = jest.fn((patch) => {
  if (mockDb.row) mockDb.row = { ...mockDb.row, ...patch };
  return { eq: mockUpdateEq };
});
function mockMakeChain() {
  const chain = {};
  for (const m of ['select', 'eq', 'neq', 'order']) chain[m] = jest.fn(() => chain);
  chain.single = mockSingle;
  chain.limit = jest.fn().mockResolvedValue({ data: [], error: null });
  chain.update = mockUpdate;
  return chain;
}
jest.mock('../../shared/config/supabase', () => ({
  from: jest.fn(() => mockMakeChain()),
}));

const WhatsAppService = require('../../shared/services/whatsapp.service');
const ObserveState = require('../../shared/services/observe/observe-state.service');
const CoachingJobQueueService = require('../../shared/services/coaching/coaching-job-queue.service');
const GPT5MiniService = require('../../shared/services/gpt5-mini.service');
const TranscriptionProcessorService = require('../../shared/services/coaching/transcription-processor.service');
jest.mock('../../shared/services/observe/debrief-role-pass', () => ({ relabel: jest.fn().mockResolvedValue(null) }));
jest.mock('../../shared/services/observe/debrief-judge-v10/switch', () => ({ on: jest.fn() }));
jest.mock('../../shared/services/observe/debrief-judge-v10/judge', () => ({ judge: jest.fn() }));
jest.mock('../../shared/services/observe/debrief-judge-v10/previous-step', () => ({ previousStepFor: jest.fn() }));
const mockLang = { v: 'ur' };
jest.mock('../../shared/services/observe/observe-language', () => ({ ...jest.requireActual('../../shared/services/observe/observe-language'), languageFor: jest.fn(async () => mockLang.v) }));
const Switch = require('../../shared/services/observe/debrief-judge-v10/switch');
const Judge = require('../../shared/services/observe/debrief-judge-v10/judge');
const Prev = require('../../shared/services/observe/debrief-judge-v10/previous-step');
const {
  processDebriefRecording,
} = require('../../shared/services/observe/observe-debrief.service');

const SID = 'sess-98';
const FROM = '+92300FIXTURE1';
const GUIDE = { intro: 'x', steps: [], outro: 'x' };
const TR = '[00:03] Coach (UR): Thank you for having me in your class today, what did you like about it, and what will you try next time?\n\n[00:20] Teacher (UR): I liked the counters and I will ask them to talk to a partner first, then I pick someone to share with everybody.';
const legacy = () => ({
  praise_line: 'Thank you for the warm start.',
  wins: [{ behaviour: 'opened_with_specific_praise', evidence: 'x' }, { behaviour: 'anchored_in_real_moment', evidence: 'y' }],
  try: { move: 'Hold the silence', evidence: 'e', instead: 'i' },
  rubric: { opened_with_specific_praise: true, anchored_in_real_moment: true, asked_and_waited: false, one_improvement_only: true, moves_not_teacher: true, elicited_if_then: true, righting_reflex_held: false, rehearsed_the_step: false, disparaged_teacher: false },
});
const V10_FB = { rubric_version: 10, judge10: { behaviours: {}, disparaged_teacher: { value: false } }, rubric: { specific_praise: true, disparaged_teacher: false }, praise_line: 'You praised the pair work.', wins: [], concern: null, try: null, did: {}, missed: {} };
const row = (over = {}, guide = GUIDE, pref = 'ur') => ({
  id: SID, observer_user_id: 'coach-1', user_id: 'teacher-1', created_at: '2026-12-18T05:00:00Z', observation_type: 'leader_observation',
  status: 'observer_review_complete', debrief_status: 'pending', users: { phone_number: FROM, preferred_language: pref },
  analysis_data: { framework: 'fico', observer_debrief: { audio_id: 'audio-1', guide_snapshot: guide, recorded_at: '2026-12-18T05:10:00Z' } }, ...over,
});
const run = () => processDebriefRecording(SID, { from: FROM, audioId: 'audio-1' });
const stored = () => mockDb.row.analysis_data.observer_debrief;

beforeEach(() => {
  jest.clearAllMocks();
  mockDb.row = row();
  TranscriptionProcessorService.transcribeWithDiarization.mockResolvedValue({ transcript: TR, language: 'ur', diarization: { speakers: ['a', 'b'], confidence: 0.9, segments: [] }, cost: 0.01 });
  GPT5MiniService.completeJson.mockResolvedValue({ result: legacy(), usage: {} });
  mockLang.v = 'ur';
  Switch.on.mockResolvedValue(false);
  Judge.judge.mockResolvedValue(V10_FB);
  Prev.previousStepFor.mockResolvedValue(null);
});

describe('queue #498: the ten-behaviour judge in the debrief worker', () => {
  test('switch on, ur, a normal debrief: judged on the ten behaviours, stamped, the eight-behaviour judge not called', async () => {
    Switch.on.mockResolvedValue(true);
    Prev.previousStepFor.mockResolvedValue('Pair talk before sharing');
    await run();
    expect(Switch.on).toHaveBeenCalledWith('coach-1');
    expect(Judge.judge).toHaveBeenCalledWith(expect.objectContaining({ transcript: TR, previousStep: 'Pair talk before sharing', sessionId: SID }));
    expect(stored().feedback.rubric_version).toBe(10);
    expect(GPT5MiniService.completeJson).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ label: 'observeCoachFeedback' }));
  });

  test('switch off: the eight-behaviour judge, no stamp, the ten-behaviour judge never called', async () => {
    await run();
    expect(Judge.judge).not.toHaveBeenCalled();
    expect(stored().feedback.rubric_version).toBeUndefined();
    expect(stored().feedback.rubric.asked_and_waited).toBe(false);
  });

  test('switch on but the judge throws: the eight-behaviour judge answers, the coach still gets a report', async () => {
    Switch.on.mockResolvedValue(true);
    Judge.judge.mockRejectedValue(new Error('truncated'));
    await run();
    expect(stored().feedback.rubric_version).toBeUndefined();
    expect(stored().feedback.rubric).toBeTruthy();
  });

  test('a targeted debrief (the guide carries a focus) stays on the eight-behaviour judge', async () => {
    Switch.on.mockResolvedValue(true);
    mockDb.row = row({}, { ...GUIDE, focus: 'question_before_advice' });
    await run();
    expect(Judge.judge).not.toHaveBeenCalled();
  });

  test('the switch is not even read for a Swahili debrief', async () => {
    Switch.on.mockResolvedValue(true);
    mockLang.v = 'sw';
    mockDb.row = row({}, GUIDE, 'sw');
    TranscriptionProcessorService.transcribeWithDiarization.mockResolvedValue({ transcript: TR, language: 'sw', diarization: { speakers: ['a', 'b'], confidence: 0.9, segments: [] }, cost: 0.01 });
    await run();
    expect(Judge.judge).not.toHaveBeenCalled();
    expect(Switch.on).not.toHaveBeenCalled();
  });
});
