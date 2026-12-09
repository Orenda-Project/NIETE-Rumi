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
jest.mock('../../shared/services/observe/debrief-role-pass', () => ({ relabel: jest.fn() }));
const RolePass = require('../../shared/services/observe/debrief-role-pass');
const {
  processDebriefRecording,
} = require('../../shared/services/observe/observe-debrief.service');

const SID = 'sess-42';
const FO = { id: 'fo-uuid-1', preferred_language: 'sw' };
const FROM = '255785150099';
const GUIDE = { intro: 'x', steps: [], outro: 'x' };

const LONG_TRANSCRIPT =
  'FO: Asante kwa kunikaribisha darasani leo, lengo langu ni tusaidiane. Nilipenda ulivyotumia vijiti kufundisha. ' +
  'Mwalimu: Asante sana. FO: Wewe mwenyewe unaonaje somo lilikwendaje leo? Mwalimu: Nadhani wanafunzi walielewa vizuri ' +
  'lakini wachache tu walijibu maswali yangu darasani. FO: Vipi kesho ukiuliza Umejuaje baada ya kila jibu la mwanafunzi? ' +
  'Mwalimu: Nitajaribu kesho asubuhi wakati wa somo la hesabu.';

const goodFeedback = () => ({
  praise_line: 'Ulifungua kwa shukrani ya kweli. 💛',
  wins: [
    { behaviour: 'Sifa yenye ushahidi', evidence: 'Nilipenda ulivyotumia vijiti' },
    { behaviour: 'Ahadi ya mwalimu mwenyewe', evidence: 'Nitajaribu kesho asubuhi' },
  ],
  try: { move: 'Shikilia ukimya', evidence: 'Ulijibu swali lako mwenyewe.', instead: 'Hesabu sekunde tatu.' },
  rubric: {
    opened_with_specific_praise: true, anchored_in_real_moment: true,
    asked_and_waited: false, one_improvement_only: true, moves_not_teacher: true,
    elicited_if_then: true, righting_reflex_held: false, disparaged_teacher: false,
  },
});

const sessionRow = (over = {}) => ({
  id: SID,
  observer_user_id: 'fo-uuid-1',
  observation_type: 'leader_observation',
  status: 'observer_review_complete',
  debrief_status: 'pending',
  users: { phone_number: FROM },
  analysis_data: {
    framework: 'mewaka',
    focus_area_sw: { title_sw: 'Maswali ya kufikirisha' },
    observer_debrief: { audio_id: 'audio-99', guide_snapshot: GUIDE, recorded_at: '2026-07-12T10:00:00Z' },
  },
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  mockDb.row = sessionRow();
  TranscriptionProcessorService.transcribeWithDiarization.mockResolvedValue({
    transcript: LONG_TRANSCRIPT,
    language: 'sw',
    diarization: { speakers: ['spk1', 'spk2'], confidence: 0.9, segments: [] },
    cost: 0.01,
  });
  GPT5MiniService.completeJson.mockResolvedValue({ result: goodFeedback(), usage: {} });
});


const SWAPPED = '[00:03] Coach (UR): Thank you for having me in your class today, what did you like about it, and what will you try next time?\n\n[00:20] Teacher (UR): I liked the counters and I will ask them to talk to a partner first, then I pick someone to share with everybody.';
const FIXED = SWAPPED.replace('Coach (UR)', 'XX').replace('Teacher (UR)', 'Coach (UR)').replace('XX', 'Teacher (UR)');
const ROLE_PASS = { version: 1, model_job: 'coaching.debriefRolePass', used_fallback: false, confidence: 'high', evidence: 'thanks the teacher', changed: true, label_map: { Coach: 'Teacher', Teacher: 'Coach' }, at: '2026-12-09T12:00:00.000Z' };
const run = () => processDebriefRecording(SID, { from: FROM, audioId: 'audio-99' });
const stored = () => mockDb.row.analysis_data.observer_debrief;

describe('bd-k10vyi: the role pass in the debrief worker', () => {
  beforeEach(() => {
    TranscriptionProcessorService.transcribeWithDiarization.mockResolvedValue({
      transcript: SWAPPED, language: 'ur', diarization: { speakers: ['spk1', 'spk2'], confidence: 0.9, segments: [] }, cost: 0.01,
    });
  });

  test('a relabelled transcript is what is stored and what the judge reads; the answer is stored beside it', async () => {
    RolePass.relabel.mockResolvedValue({ transcript: FIXED, role_pass: ROLE_PASS });
    await run();
    expect(RolePass.relabel).toHaveBeenCalledWith(expect.objectContaining({ transcript: SWAPPED, sessionId: SID }));
    expect(stored().transcript).toBe(FIXED);
    expect(stored().role_pass).toEqual(ROLE_PASS);
    expect(GPT5MiniService.completeJson.mock.calls[0][0]).toContain('[00:03] Teacher (UR): Thank you for having me');
  });

  test('null (switch off, one voice, both models failed): the word-count transcript is stored as it was, no role_pass', async () => {
    RolePass.relabel.mockResolvedValue(null);
    await run();
    expect(stored().transcript).toBe(SWAPPED);
    expect(stored().role_pass).toBeUndefined();
  });

  test('the role pass throwing never stops the debrief', async () => {
    RolePass.relabel.mockRejectedValue(new Error('boom'));
    await run();
    expect(stored().transcript).toBe(SWAPPED);
    expect(stored().feedback).toBeTruthy();
  });

  test('a redelivery that already has a transcript does not run the pass again', async () => {
    mockDb.row = sessionRow({ analysis_data: { framework: 'mewaka', observer_debrief: { audio_id: 'audio-99', guide_snapshot: GUIDE, transcript: SWAPPED } } });
    await run();
    expect(RolePass.relabel).not.toHaveBeenCalled();
  });
});
