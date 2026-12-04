/**
 * bd-upejat.211: a paper handed back at a deploy must not run out of deliveries.
 *
 * What happened (2 Dec 06:07Z, prod, G5 English board paper, req 4015b855): the worker making it got
 * SIGTERM and handed it back (row to `queued`, message visibility 0). A replica that was itself
 * shutting down claimed it from a long poll and handed it back again. Every hand-back by visibility
 * counts as a receive, and the main queue moves a message to the DLQ after 3 receives
 * (maxReceiveCount 3), so a rolling deploy can push a paper's only message into the DLQ. No worker
 * ever took the row over: it is still `queued` today, and 78 more papers sit `queued` the same way.
 *
 * Now a paper (`assessment_generate`) is handed back as a FRESH copy of the same message — receive
 * count back to 0 — and the old one is deleted. If the copy cannot be sent, the old hand-back
 * (visibility 0) runs, so it is never worse than before. Other job types are unchanged.
 */

const FreshHandback = require('../../bot/shared/services/queue/fresh-handback');

function fakeQueue({ sendFails = false, deleteFails = false, url = 'https://sqs/q-niete.fifo' } = {}) {
  const calls = [];
  return {
    calls,
    queueUrl: url,
    sqs: {
      sendMessage: (p) => ({ promise: async () => { calls.push(['send', p]); if (sendFails) throw new Error('send down'); return { MessageId: 'm-new' }; } }),
      deleteMessage: (p) => ({ promise: async () => { calls.push(['delete', p]); if (deleteFails) throw new Error('ReceiptHandleIsInvalid'); return {}; } }),
    },
  };
}

const BODY = { groupId: 'teacher-1', jobType: 'assessment_generate', payload: { requestId: 'req-1', grade: 5 }, version: '2.0' };

describe('handBackAsFresh', () => {
  test('sends the same body as a new message in the same group, then deletes the old one', async () => {
    const q = fakeQueue();
    const out = await FreshHandback.handBackAsFresh(q, 'rh-old', BODY, 1700000000000);
    expect(out).toEqual({ messageId: 'm-new' });
    expect(q.calls.map((c) => c[0])).toEqual(['send', 'delete']);
    const sent = q.calls[0][1];
    expect(JSON.parse(sent.MessageBody)).toEqual(BODY);
    expect(sent.QueueUrl).toBe('https://sqs/q-niete.fifo');
    expect(sent.MessageGroupId).toBe('teacher-1');
    expect(sent.MessageDeduplicationId).toBe('req-1-handback-1700000000000');
    expect(sent.MessageAttributes.jobType).toEqual({ DataType: 'String', StringValue: 'assessment_generate' });
    expect(q.calls[1][1]).toEqual({ QueueUrl: 'https://sqs/q-niete.fifo', ReceiptHandle: 'rh-old' });
  });

  test('a v1 envelope groups by sessionId', async () => {
    const q = fakeQueue();
    await FreshHandback.handBackAsFresh(q, 'rh-old', { sessionId: 'req-9', jobType: 'assessment_generate', payload: { requestId: 'req-9' } }, 1);
    expect(q.calls[0][1].MessageGroupId).toBe('req-9');
  });

  test('a standard queue gets no FIFO fields', async () => {
    const q = fakeQueue({ url: 'https://sqs/plain' });
    await FreshHandback.handBackAsFresh(q, 'rh-old', BODY, 1);
    expect(q.calls[0][1].MessageGroupId).toBeUndefined();
    expect(q.calls[0][1].MessageDeduplicationId).toBeUndefined();
  });

  test('a copy that cannot be sent throws and leaves the old message alone', async () => {
    const q = fakeQueue({ sendFails: true });
    await expect(FreshHandback.handBackAsFresh(q, 'rh-old', BODY, 1)).rejects.toThrow('send down');
    expect(q.calls.map((c) => c[0])).toEqual(['send']);
  });

  test('an old message that cannot be deleted does not fail the hand-back (the copy is out)', async () => {
    const q = fakeQueue({ deleteFails: true });
    await expect(FreshHandback.handBackAsFresh(q, 'rh-old', BODY, 1)).resolves.toEqual({ messageId: 'm-new' });
  });

  test('no queue url or no body throws before sending anything', async () => {
    await expect(FreshHandback.handBackAsFresh(fakeQueue({ url: '' }), 'rh', BODY)).rejects.toThrow();
    const q = fakeQueue();
    await expect(FreshHandback.handBackAsFresh(q, 'rh', null)).rejects.toThrow();
    expect(q.calls).toEqual([]);
  });

  test('only a paper from the main queue with its body is handed back fresh', () => {
    expect(FreshHandback.wantsFresh({ jobType: 'assessment_generate', sourceQueue: 'main', body: BODY })).toBe(true);
    expect(FreshHandback.wantsFresh({ jobType: 'assessment_generate', body: BODY })).toBe(true);
    expect(FreshHandback.wantsFresh({ jobType: 'assessment_generate', sourceQueue: 'main' })).toBe(false);
    expect(FreshHandback.wantsFresh({ jobType: 'transcription', sourceQueue: 'main', body: BODY })).toBe(false);
    expect(FreshHandback.wantsFresh({ jobType: 'assessment_generate', sourceQueue: 'quiz', body: BODY })).toBe(false);
    expect(FreshHandback.wantsFresh(null)).toBe(false);
  });
});

// ── the worker uses it on every paper hand-back ────────────────────────────────────────────────
const mockRelease = jest.fn(() => Promise.resolve());
const mockFresh = jest.fn(() => Promise.resolve({ messageId: 'm-new' }));
const mockReleasePaper = jest.fn(() => Promise.resolve(true));

jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn() }));
jest.mock('../../bot/shared/services/queue/sqs-queue.service', () => ({
  releaseInFlightMessage: (...a) => mockRelease(...a),
  handBackAsFresh: (...a) => mockFresh(...a),
  receiveJobs: jest.fn(() => Promise.resolve([])),
  completeJob: jest.fn(() => Promise.resolve()),
  extendJobTimeout: jest.fn(() => Promise.resolve()),
}));
jest.mock('../../bot/shared/services/assessment/assessment-orchestrator.service', () => ({
  releasePaperForTakeover: (...a) => mockReleasePaper(...a),
  touchGeneratingPaper: jest.fn(() => Promise.resolve()),
}));

describe('worker: paper hand-backs go out fresh', () => {
  let SQSCoachingWorker;
  const never = () => new Promise(() => {});

  beforeEach(() => {
    jest.useFakeTimers();
    mockRelease.mockClear();
    mockFresh.mockReset();
    mockFresh.mockResolvedValue({ messageId: 'm-new' });
    mockReleasePaper.mockClear();
    process.env.SQS_QUEUE_URL = 'https://sqs/main';
    ({ SQSCoachingWorker } = require('../../bot/workers/sqs-worker'));
  });
  afterEach(() => jest.useRealTimers());

  test('an in-flight paper at SIGTERM: row handed back, then a fresh copy, no visibility release', async () => {
    const w = new SQSCoachingWorker('w-fresh-1');
    w.activeJobs.set('rh-paper', { promise: never(), sourceQueue: 'main', jobType: 'assessment_generate', requestId: 'req-1', body: BODY });
    const done = w.shutdown();
    await jest.advanceTimersByTimeAsync(1000);
    expect(mockReleasePaper).toHaveBeenCalledWith('req-1');
    expect(mockFresh).toHaveBeenCalledWith('rh-paper', BODY);
    expect(mockRelease).not.toHaveBeenCalled();
    await done;
  });

  test('a paper claimed after SIGTERM goes back fresh; a transcription is still released', async () => {
    const w = new SQSCoachingWorker('w-fresh-2');
    const done = w.shutdown();
    w.processJob({ receiptHandle: 'rh-late', sourceQueue: 'main', body: BODY });
    w.processJob({ receiptHandle: 'rh-tx', sourceQueue: 'main', body: { sessionId: 's-1', jobType: 'transcription', payload: {} } });
    await jest.advanceTimersByTimeAsync(1000);
    expect(mockFresh).toHaveBeenCalledWith('rh-late', BODY);
    expect(mockRelease).toHaveBeenCalledWith('rh-tx', 'main');
    expect(mockRelease).not.toHaveBeenCalledWith('rh-late', 'main');
    await done;
  });

  test('papers a long poll returned after SIGTERM go back fresh', async () => {
    const w = new SQSCoachingWorker('w-fresh-3');
    await w._handBackUnstarted([{ receiptHandle: 'rh-u', sourceQueue: 'main', body: BODY }]);
    expect(mockFresh).toHaveBeenCalledWith('rh-u', BODY);
    expect(mockRelease).not.toHaveBeenCalled();
  });

  test('a fresh copy that fails falls back to the old visibility release', async () => {
    mockFresh.mockRejectedValue(new Error('send down'));
    const w = new SQSCoachingWorker('w-fresh-4');
    await w._handBackUnstarted([{ receiptHandle: 'rh-u', sourceQueue: 'main', body: BODY }]);
    expect(mockFresh).toHaveBeenCalled();
    expect(mockRelease).toHaveBeenCalledWith('rh-u', 'main');
  });

  test('a paper received normally keeps its body for shutdown', () => {
    const w = new SQSCoachingWorker('w-fresh-5');
    w.executeJob = jest.fn(() => never());
    w.processJob({ receiptHandle: 'rh-live', sourceQueue: 'main', body: BODY });
    expect(w.activeJobs.get('rh-live')).toMatchObject({ jobType: 'assessment_generate', requestId: 'req-1', body: BODY });
  });
});
