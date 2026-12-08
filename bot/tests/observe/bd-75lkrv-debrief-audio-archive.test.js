/**
 * bd-75lkrv (q437) — a coach's WhatsApp voice debrief is KEPT, not just transcribed.
 *
 * The bug: processDebriefRecording downloaded the WhatsApp media, transcribed it and unlinked the
 * temp file. Only the media id survived, and Meta drops a media id in about three weeks, so the audio
 * of every WhatsApp debrief was lost (9 of 14 gold-eval debriefs, found 8 Dec 2026). Portal
 * debriefs were fine: they carry audio_r2_key.
 *
 * Contract:
 *   1. right after the download (and the duplicate check), the bytes go to R2 under
 *      observe_debrief_audio/<sessionId>/<mediaId>.<ext> and the key is saved on the row as
 *      observer_debrief.audio_r2_key. audio_id stays (this is still a WhatsApp recording).
 *   2. it happens BEFORE transcription, so a transcription failure cannot lose the audio.
 *   3. best-effort: an R2 failure never blocks the coach's feedback.
 *   4. never overwrites: a key that already exists is reused, not re-uploaded.
 *   5. a retry reads the audio from R2 (Meta may have dropped the id by then).
 *   6. a re-recording clears the previous key; a portal debrief is untouched.
 */

jest.mock('../../shared/services/observe/observe-coach-card', () => ({
  ...jest.requireActual('../../shared/services/observe/observe-coach-card'),
  renderCoachCard: jest.fn().mockResolvedValue(null),
}));
jest.mock('../../shared/services/whatsapp.service', () => ({
  sendMessage: jest.fn().mockResolvedValue(true),
  downloadMedia: jest.fn().mockResolvedValue(Buffer.from('fake-audio-bytes')),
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
jest.mock('../../shared/storage/r2', () => ({
  headObject: jest.fn().mockResolvedValue({ exists: false }),
  uploadBuffer: jest.fn().mockResolvedValue('https://r2.example/key'),
  downloadFromR2: jest.fn().mockResolvedValue(Buffer.from('audio-from-r2')),
}));

process.env.OBSERVE_FRAMEWORK = 'fico';

const mockCoach = { row: { id: 'fo-uuid-1', preferred_language: 'en' } };
const mockDb = { row: null };
const mockSingle = jest.fn(() => Promise.resolve(
  mockDb.row ? { data: mockDb.row, error: null } : { data: null, error: { message: 'not found' } }));
const mockUpdateEq = jest.fn().mockResolvedValue({ data: null, error: null });
const mockUpdate = jest.fn((patch) => {
  if (mockDb.row) mockDb.row = { ...mockDb.row, ...patch };
  return { eq: mockUpdateEq };
});
function mockMakeChain(table) {
  const chain = {};
  for (const m of ['select', 'eq', 'neq', 'order']) chain[m] = jest.fn(() => chain);
  chain.single = mockSingle;
  chain.maybeSingle = () => Promise.resolve(table === 'users'
    ? { data: mockCoach.row, error: null }
    : { data: mockDb.row, error: null });
  chain.limit = jest.fn().mockResolvedValue({ data: [], error: null });
  chain.update = mockUpdate;
  return chain;
}
jest.mock('../../shared/config/supabase', () => ({
  from: jest.fn((table) => mockMakeChain(table)),
}));

const WhatsAppService = require('../../shared/services/whatsapp.service');
const TranscriptionProcessorService = require('../../shared/services/coaching/transcription-processor.service');
const R2 = require('../../shared/storage/r2');
const {
  processDebriefRecording,
  freshRecordingPatch,
} = require('../../shared/services/observe/observe-debrief.service');
const { debriefAudioKey } = require('../../shared/services/observe/observe-debrief-audio-archive');

const SID = 'sess-archive-1';
const FROM = '923001234567';
const KEY = 'observe_debrief_audio/sess-archive-1/wamid.AUDIO-1.ogg';
const sessionRow = (debriefOver = {}) => ({
  id: SID,
  observer_user_id: 'fo-uuid-1',
  observation_type: 'leader_observation',
  status: 'observer_review_complete',
  debrief_status: 'pending',
  users: { phone_number: FROM, preferred_language: 'en' },
  analysis_data: {
    framework: 'fico',
    observer_debrief: {
      audio_id: 'wamid.AUDIO-1', audio_mime: 'audio/ogg; codecs=opus',
      recorded_at: '2026-12-08T10:00:00Z', transcript: null, feedback: null,
      ...debriefOver,
    },
  },
});
const debrief = () => mockDb.row.analysis_data.observer_debrief;
const run = () => processDebriefRecording(SID, { from: FROM, audioId: 'wamid.AUDIO-1' });

beforeEach(() => {
  jest.clearAllMocks();
  mockDb.row = sessionRow();
  R2.headObject.mockResolvedValue({ exists: false });
  R2.uploadBuffer.mockResolvedValue('https://r2.example/key');
  R2.downloadFromR2.mockResolvedValue(Buffer.from('audio-from-r2'));
  // transcription fails on purpose: the archive must already have happened by then.
  TranscriptionProcessorService.transcribeWithDiarization.mockRejectedValue(new Error('asr down'));
});

describe('the key', () => {
  test('observe_debrief_audio/<session>/<mediaId>.<ext>, extension from the MIME (the tree bd-2822 already uses)', () => {
    expect(debriefAudioKey('s1', 'm1', 'audio/ogg; codecs=opus')).toBe('observe_debrief_audio/s1/m1.ogg');
    expect(debriefAudioKey('s1', 'm1', 'audio/mp4')).toBe('observe_debrief_audio/s1/m1.m4a');
    expect(debriefAudioKey('s1', 'm1', null)).toBe('observe_debrief_audio/s1/m1.ogg');
  });
});

describe('archive at receipt', () => {
  test('uploads the downloaded bytes, saves audio_r2_key, keeps audio_id, all BEFORE transcription', async () => {
    await run();
    expect(R2.uploadBuffer).toHaveBeenCalledTimes(1);
    const [buf, k, type] = R2.uploadBuffer.mock.calls[0];
    expect(Buffer.isBuffer(buf) && buf.toString()).toBe('fake-audio-bytes');
    expect(k).toBe(KEY);
    expect(type).toMatch(/^audio\//);
    expect(debrief().audio_r2_key).toBe(KEY);
    expect(debrief().audio_id).toBe('wamid.AUDIO-1');
    expect(R2.uploadBuffer.mock.invocationCallOrder[0])
      .toBeLessThan(TranscriptionProcessorService.transcribeWithDiarization.mock.invocationCallOrder[0]);
  });

  test('an R2 failure never blocks the coach: transcription still runs, no key saved', async () => {
    R2.uploadBuffer.mockRejectedValue(new Error('R2 503'));
    await expect(run()).resolves.toBeUndefined();
    expect(TranscriptionProcessorService.transcribeWithDiarization).toHaveBeenCalledTimes(1);
    expect(debrief().audio_r2_key).toBeUndefined();
  });

  test('never overwrites: an existing object is reused, nothing is uploaded', async () => {
    R2.headObject.mockResolvedValue({ exists: true });
    await run();
    expect(R2.uploadBuffer).not.toHaveBeenCalled();
    expect(debrief().audio_r2_key).toBe(KEY);
  });

  test('a retry with a saved key reads R2, not Meta (the media id may be gone)', async () => {
    mockDb.row = sessionRow({ audio_r2_key: KEY });
    await run();
    expect(R2.downloadFromR2).toHaveBeenCalledWith(KEY);
    expect(WhatsAppService.downloadMedia).not.toHaveBeenCalled();
    expect(R2.uploadBuffer).not.toHaveBeenCalled();
  });

  test('a saved key that R2 cannot serve falls back to Meta', async () => {
    mockDb.row = sessionRow({ audio_r2_key: KEY });
    R2.downloadFromR2.mockRejectedValueOnce(new Error('NoSuchKey'));
    await run();
    expect(WhatsAppService.downloadMedia).toHaveBeenCalledTimes(1);
  });

  test('a portal debrief (no audio_id) is untouched: nothing is uploaded', async () => {
    mockDb.row = sessionRow({ audio_id: null, audio_r2_key: 'classroom_audio/u/2026-12/portal_x.m4a' });
    await processDebriefRecording(SID, { from: FROM, trigger: 'portal' }).catch(() => {});
    expect(R2.uploadBuffer).not.toHaveBeenCalled();
  });
});

describe('re-recording', () => {
  test('freshRecordingPatch clears a previous key (the portal sets its own after the spread)', () => {
    const p = freshRecordingPatch({ audioId: 'm2', audioMime: 'audio/ogg', recordedAt: 'x' });
    expect(p).toHaveProperty('audio_r2_key', null);
  });
});
