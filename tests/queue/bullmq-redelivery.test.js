'use strict';
/**
 * The Redis queue driver on a real Redis: a job that fails, or whose worker goes away, is delivered again and, after
 * its last delivery, kept on a failed list. That is what the Amazon queues do, and what the worker relies on: it
 * leaves a failed job alone and expects the queue to bring it back.
 *
 * Nothing of the driver or of BullMQ is mocked here. bullmq-queue.test.js pins the same rules with mocks and runs
 * everywhere; this suite needs a redis-server binary on PATH and the bot's own packages, and is skipped without them.
 * It starts its own server on a free local port, keeps nothing on disk, and stops it.
 */
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');

jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn() }));
jest.mock('../../bot/shared/utils/structured-logger', () => ({
  getCurrentCorrelationId: () => 'c1', getCurrentUserId: () => undefined, logEvent: jest.fn(),
}));
jest.mock('../../bot/shared/services/cache/railway-redis.service', () => ({ set: jest.fn() }));

const { startVisibilityHeartbeat } = require('../../bot/shared/utils/sqs-visibility-heartbeat');

const DRIVER = '../../bot/shared/services/queue/bullmq-queue.service';
const which = spawnSync('which', ['redis-server'], { encoding: 'utf8' });
const REDIS_BIN = which.status === 0 ? which.stdout.trim() : '';
const HAVE_BULLMQ = fs.existsSync(path.join(__dirname, '..', '..', 'bot', 'node_modules', 'bullmq'));
const maybe = REDIS_BIN && HAVE_BULLMQ ? describe : describe.skip;

const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer();
  s.once('error', reject);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

const answers = (port) => new Promise((resolve) => {
  const s = net.connect(port, '127.0.0.1');
  s.once('connect', () => { s.destroy(); resolve(true); });
  s.once('error', () => resolve(false));
});

/** The next message, polling as the worker does, or null when none came in time. */
async function next(q, { within = 6000, from = 'receiveJobs' } = {}) {
  const end = Date.now() + within;
  while (Date.now() < end) {
    const [msg] = await q[from](1);
    if (msg) return msg;
  }
  return null;
}

/** Deliver a message its last time and hand it back once more: the next poll gives it up. */
async function useUpDeliveries(q, times = 3) {
  for (let n = 1; n <= times; n += 1) {
    const m = await next(q);
    await q.releaseInFlightMessage(m.receiptHandle, 'main');
  }
  return q.receiveJobs(1);
}

maybe('BullMQ driver on a real Redis (skipped without redis-server or the bot packages)', () => {
  let redis;
  let port;
  let dir;
  let open = [];
  let seq = 0;

  beforeAll(async () => {
    port = await freePort();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'queue-redis-'));
    redis = spawn(REDIS_BIN, ['--port', String(port), '--bind', '127.0.0.1', '--save', '', '--appendonly', 'no', '--dir', dir], { stdio: 'ignore' });
    for (let i = 0; i < 100 && !(await answers(port)); i += 1) await sleep(50);
  });

  afterAll(() => {
    if (redis) redis.kill('SIGKILL');
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  // Every test has its own queues, so none sees another's jobs.
  beforeEach(() => {
    seq += 1;
    process.env.REDIS_URL = `redis://127.0.0.1:${port}`;
    for (const k of ['MAIN', 'VIDEO', 'QUIZ']) process.env[`BULLMQ_${k}_QUEUE`] = `t${seq}-${k.toLowerCase()}`;
  });

  afterEach(async () => {
    await Promise.all(open.map(close));
    open = [];
    for (const k of ['MAIN', 'VIDEO', 'QUIZ']) delete process.env[`BULLMQ_${k}_QUEUE`];
  });

  /** One worker process's driver, with its own connections. `window`: the seconds a worker has before its job goes back. */
  function replica({ window, recheckMs = 50 } = {}) {
    let q;
    jest.isolateModules(() => { q = require(DRIVER); });
    if (window) q.windowSeconds = { main: window, video: window, quiz: window };
    q.recheckMs = recheckMs;
    open.push(q);
    return q;
  }

  /** The process is gone: no ack, no hand-back, its connections dropped. */
  async function close(q) {
    await Promise.all([...Object.values(q._workers), ...Object.values(q._queues)].map((x) => x.close(true).catch(() => {})));
    if (q._connection) q._connection.disconnect();
  }

  it('a job whose worker goes away is delivered again once its window ends, and the count goes up', async () => {
    const a = replica({ window: 1 });
    await a.queueCoachingJob('s1', 'analysis', { from: 'x' });
    const first = await next(a);
    expect(first).toMatchObject({ receiveCount: 1, body: { sessionId: 's1', jobType: 'analysis', payload: { from: 'x' } } });
    const taken = Date.now();
    await close(a);

    const again = await next(replica({ window: 1 }));
    expect(again).toMatchObject({ messageId: first.messageId, receiveCount: 2, body: first.body });
    expect(Date.now() - taken).toBeGreaterThanOrEqual(900);
  });

  it('after three deliveries it goes to the failed list and is not delivered again', async () => {
    const q = replica({ window: 1 });
    const id = await q.queueCoachingJob('s2', 'analysis', {});
    for (const n of [1, 2, 3]) expect(await next(q)).toMatchObject({ messageId: id, receiveCount: n });

    expect(await next(q, { within: 3000 })).toBeNull();
    expect(await q.getQueueMetrics()).toMatchObject({ totalDepth: 0 });
    expect(await q.getFailedJobs()).toEqual([
      expect.objectContaining({ messageId: id, receivedCount: 3, body: expect.objectContaining({ sessionId: 's2', jobType: 'analysis' }) }),
    ]);
  });

  it.each(['releaseInFlightMessage', 'requeueJob'])('%s: the job is delivered again at once, not when its window ends', async (handBack) => {
    const q = replica();
    const id = await q.queueCoachingJob('s3', 'transcription', {});
    const first = await next(q);
    await q[handBack](first.receiptHandle, 'main');
    const t = Date.now();
    expect(await next(q)).toMatchObject({ messageId: id, receiveCount: 2 });
    expect(Date.now() - t).toBeLessThan(1000);
  });

  it('a heartbeat keeps a job that outlasts its window from being delivered twice', async () => {
    const a = replica({ window: 1 });
    const b = replica({ window: 1 });
    await a.queueCoachingJob('s4', 'transcription', {});
    const m = await next(a);
    const beat = startVisibilityHeartbeat({ extend: (s) => a.extendJobTimeout(m.receiptHandle, s), intervalMs: 300, extendSeconds: 1 });
    const other = await next(b, { within: 3000 });
    beat.stop();
    expect(other).toBeNull();
    await a.completeJob(m.receiptHandle);
    expect(await b.getQueueMetrics()).toMatchObject({ totalDepth: 0 });
    expect(await b.getFailedJobs()).toEqual([]);
  });

  it('the phases of one report are separate jobs, and the same phase twice is one', async () => {
    const q = replica();
    const report = (payload) => q.queueCoachingJob('s5', 'observe_teacher_report', payload);
    const preview = await report({ phase: 'preview' });
    const deliver = await report({ phase: 'deliver' });
    const tap = await report({ phase: 'teacher_tap' });
    expect(new Set([preview, deliver, tap]).size).toBe(3);
    expect(await report({ phase: 'deliver' })).toBe(deliver);

    // A second recording for the same debrief carries its own nonce.
    const one = await q.queueCoachingJob('s5', 'observe_debrief', { dedupNonce: 'audio-a' });
    expect(await q.queueCoachingJob('s5', 'observe_debrief', { dedupNonce: 'audio-b' })).not.toBe(one);
    expect(await q.getQueueMetrics()).toMatchObject({ messagesAvailable: 5 });
  });

  it('a job on the failed list does not block the same work being queued again', async () => {
    const q = replica();
    const lost = await q.queueCoachingJob('s6', 'analysis', {});
    expect(await useUpDeliveries(q)).toEqual([]);
    const again = await q.queueCoachingJob('s6', 'analysis', {});
    expect(again).not.toBe(lost);
    expect(await next(q)).toMatchObject({ messageId: again, receiveCount: 1 });
  });

  it('a generic job with an explicit id: one while it is queued, free again once it has failed', async () => {
    const q = replica();
    const queue = () => q.queueJob('q6', 'homework', { n: 1 }, { deduplicationId: 'q6-homework' });
    const lost = await queue();
    expect(await queue()).toBe(lost);
    expect(await useUpDeliveries(q)).toEqual([]);
    expect(await queue()).not.toBe(lost);
  });

  // "Someone else" can name the same teacher again, and a coach whose report did not go out is told to try again: both
  // ask for a preview the queue has already done once.
  it.each([
    ['the preview of an observation report', 'receiveJobs', 'completeJob',
      (q) => q.queueCoachingJob('s7', 'observe_teacher_report', { phase: 'preview', dedupNonce: 'teacher-a' })],
    ['a video', 'receiveVideoJobs', 'completeVideoJob', (q) => q.queueVideoJob('v7', 'video_generation', {})],
    ['a generic job with an explicit id', 'receiveJobs', 'completeJob',
      (q) => q.queueJob('g7', 'homework', {}, { deduplicationId: 'g7-homework' })],
  ])('%s is one job until it is done, and can then be asked for again at once', async (_, from, done, ask) => {
    const q = replica();
    const first = await ask(q);
    expect(await ask(q)).toBe(first);
    const m = await next(q, { from });
    expect(await ask(q)).toBe(first);
    await q.releaseInFlightMessage(m.receiptHandle);
    expect(await ask(q)).toBe(first);
    await q[done]((await next(q, { from })).receiptHandle);

    const second = await ask(q);
    expect(second).not.toBe(first);
    expect(await next(q, { from })).toMatchObject({ messageId: second, receiveCount: 1 });
  });

  it.each([
    ['still counted as in flight', 60000, { messagesInFlight: 1, messagesAvailable: 0 }],
    ['already back on the queue', 50, { messagesInFlight: 0, messagesAvailable: 1 }],
  ])('a job finished after its window ended, %s, comes off the queue, finishing it does not throw, and its work can be asked for again', async (_, recheckMs, before) => {
    const q = replica({ window: 1, recheckMs });
    const ask = () => q.queueCoachingJob('s8', 'analysis', {});
    const first = await ask();
    const m = await next(q);
    await sleep(1300);
    expect(await q.getQueueMetrics()).toMatchObject(before);
    expect(await ask()).toBe(first);
    await expect(q.completeJob(m.receiptHandle)).resolves.toBeUndefined();
    expect(await q.getQueueMetrics()).toMatchObject({ totalDepth: 0 });
    expect(await ask()).not.toBe(first);
  });

  it('a job another worker has taken over is left with it when the first one finishes', async () => {
    const a = replica({ window: 1 });
    await a.queueCoachingJob('s9', 'analysis', {});
    const mine = await next(a);
    const b = replica();
    const theirs = await next(b);
    expect(theirs).toMatchObject({ messageId: mine.messageId, receiveCount: 2 });

    await expect(a.completeJob(mine.receiptHandle)).resolves.toBeUndefined();
    await expect(a.extendJobTimeout(mine.receiptHandle, 60)).rejects.toThrow(/no longer held/i);
    await expect(a.releaseInFlightMessage(mine.receiptHandle, 'main')).rejects.toThrow();
    expect(await b.getQueueMetrics()).toMatchObject({ messagesInFlight: 1, messagesAvailable: 0 });
    await b.completeJob(theirs.receiptHandle);
    expect(await b.getQueueMetrics()).toMatchObject({ totalDepth: 0 });
  });

  it('a paper handed back fresh starts again at its first delivery', async () => {
    const q = replica();
    const id = await q.queueJob('u10', 'assessment_generate', { requestId: 'r10' });
    const m = await next(q);
    const { messageId } = await q.handBackAsFresh(m.receiptHandle, m.body);
    expect(messageId).not.toBe(id);
    expect(await next(q)).toMatchObject({ messageId, receiveCount: 1, body: m.body });
    expect(await q.getQueueMetrics()).toMatchObject({ totalDepth: 1 });
  });

  it('each queue has the window it has on Amazon: main 15 minutes, video 30, quiz 10', async () => {
    const q = replica();
    await q.queueCoachingJob('s11', 'analysis', {});
    await q.queueVideoJob('v11', 'video_generation', {});
    await q.queueJob('q11', 'quiz_report', {});
    for (const [from, kind, seconds] of [['receiveJobs', 'main', 900], ['receiveVideoJobs', 'video', 1800], ['receiveQuizJobs', 'quiz', 600]]) {
      const m = await next(q, { from });
      const left = await q._connection.pttl(`bull:t${seq}-${kind}:${m.messageId}:lock`);
      expect(left).toBeLessThanOrEqual(seconds * 1000);
      expect(left).toBeGreaterThan(seconds * 1000 - 5000);
    }
  });

  it('a delayed job still waits for its time', async () => {
    const q = replica();
    const t = Date.now();
    await q.queueJob('q12', 'quiz_report', {}, { delaySeconds: 1 });
    expect(await next(q, { from: 'receiveQuizJobs' })).toMatchObject({ receiveCount: 1, body: { groupId: 'q12' } });
    expect(Date.now() - t).toBeGreaterThanOrEqual(950);
  });
});
