/**
 * BullMQ driver behaviour — the SQS pull/ack model emulated on BullMQ manual mode.
 * bullmq + ioredis are virtually mocked (opt-in deps; not loaded on the default
 * sqs path). The mock keeps a per-queue-name job registry so a Worker(name) pulls
 * exactly what Queue(name).add() pushed, mirroring real BullMQ semantics.
 * The same rules on a real Redis: bullmq-redelivery.test.js.
 */

let registry;          // queueName → [{ id, name, data, opts }]
let workers;           // queueName → the Worker built for it
let queues;            // queueName → the Queue built for it
let pickups;           // job id → how often it has been picked up
let failedLists;       // queueName → jobs on its failed list
let jobGone;           // Job.fromId finds nothing
let moveToCompleted, extendLock, moveToFailed, moveToWait, remove, removeDeduplicationKey, getJobCounts, redisSet;
let logToFile, logEvent;

// What BullMQ throws when the lock on a job has expired.
const lostLock = () => Object.assign(new Error('Missing lock for job j. moveToFinished'), { code: -2 });

function load() {
  jest.resetModules();
  registry = new Map();
  workers = {};
  queues = {};
  pickups = {};
  failedLists = {};
  jobGone = false;
  moveToCompleted = jest.fn().mockResolvedValue();
  extendLock = jest.fn().mockResolvedValue(1);
  moveToFailed = jest.fn().mockResolvedValue();
  moveToWait = jest.fn().mockResolvedValue(1);
  remove = jest.fn().mockResolvedValue();
  removeDeduplicationKey = jest.fn().mockResolvedValue(true);
  getJobCounts = jest.fn().mockResolvedValue({ waiting: 3, active: 1, delayed: 2 });
  redisSet = jest.fn().mockResolvedValue();
  logToFile = jest.fn();
  logEvent = jest.fn();

  const { EventEmitter } = require('events');
  const jobsFor = (name) => { if (!registry.has(name)) registry.set(name, []); return registry.get(name); };

  class Queue extends EventEmitter {
    constructor(name) { super(); this.name = name; queues[name] = this; }
    async add(jobName, data, opts = {}) {
      const dedup = opts.deduplication && opts.deduplication.id;
      const standing = dedup && jobsFor(this.name).find((j) => j.opts.deduplication && j.opts.deduplication.id === dedup);
      if (standing) return { id: standing.id };
      jobsFor(this.name).push({ id: opts.jobId, name: jobName, data, opts });
      return { id: opts.jobId };
    }
    async getJobCounts(...args) { return getJobCounts(...args); }
    async getFailed(start, end) { return (failedLists[this.name] || []).slice(start, end + 1); }
  }
  class Worker extends EventEmitter {
    constructor(name, processor, opts) {
      super();
      Object.assign(this, { name, processor, opts, startStalledCheckTimer: jest.fn() });
      workers[name] = this;
    }
    async getNextJob() {
      const j = jobsFor(this.name).shift();
      if (!j) return undefined;
      pickups[j.id] = (pickups[j.id] || 0) + 1;
      return { id: j.id, data: j.data, attemptsStarted: pickups[j.id], moveToFailed, removeDeduplicationKey };
    }
  }
  const Job = {
    fromId: jest.fn(async (queue, id) => (jobGone ? undefined : { id, moveToCompleted, extendLock, moveToWait, remove })),
  };

  jest.doMock('bullmq', () => ({ Queue, Worker, Job }), { virtual: true });
  jest.doMock('ioredis', () => function IORedis() { return {}; }, { virtual: true });
  jest.doMock('../../bot/shared/utils/logger', () => ({ logToFile }));
  jest.doMock('../../bot/shared/services/cache/railway-redis.service', () => ({ set: redisSet }), { virtual: true });
  jest.doMock('../../bot/shared/utils/structured-logger', () => ({ getCurrentCorrelationId: () => 'c1', logEvent }));

  process.env.REDIS_URL = 'redis://localhost:6379';
  return require('../../bot/shared/services/queue/bullmq-queue.service');
}

const queued = (name) => registry.get(name) || [];
const tokenOf = (msg) => msg.receiptHandle.split(':')[2];

/** Put a pulled job back on its queue, as the stalled check does, and pull it again. */
async function pullAgain(q, job) {
  registry.get('rumi-main').unshift(job);
  return q.receiveJobs(1);
}

afterEach(() => {
  jest.resetModules();
  jest.restoreAllMocks();
  delete process.env.REDIS_URL;
  delete process.env.SQS_MAX_RECEIVE_COUNT;
});

describe('BullMQ driver — producers', () => {
  it('queueCoachingJob enqueues a v1.0 envelope on the main queue, under an id of its own', async () => {
    const q = load();
    const id = await q.queueCoachingJob('s1', 'transcription', { foo: 1 });
    const [job] = queued('rumi-main');
    expect(job.id).toBe(id);
    expect(job.data).toMatchObject({ sessionId: 's1', jobType: 'transcription', version: '1.0' });
    expect(job.opts.deduplication).toEqual({ id: 's1-transcription', ttl: 3600000 });
  });

  it('the phase and the nonce of a coaching job are part of what makes it the same work', async () => {
    const q = load();
    const ids = [];
    for (const payload of [{ phase: 'preview' }, { phase: 'deliver' }, { phase: 'deliver', dedupNonce: 'n1' }, { phase: 'deliver' }]) {
      ids.push(await q.queueCoachingJob('s1', 'observe_teacher_report', payload));
    }
    expect(queued('rumi-main').map((j) => j.opts.deduplication.id)).toEqual([
      's1-observe_teacher_report-preview', 's1-observe_teacher_report-deliver', 's1-observe_teacher_report-deliver-n1',
    ]);
    expect(ids[3]).toBe(ids[1]);
    expect(logToFile).toHaveBeenLastCalledWith(expect.stringMatching(/duplicate/i), expect.objectContaining({ jobId: ids[1] }));
  });

  it('queueVideoJob enqueues on the video queue, once an hour for one request', async () => {
    const q = load();
    await q.queueVideoJob('v1', 'video_generation', {});
    expect(queued('rumi-video')).toHaveLength(1);
    expect(queued('rumi-video')[0].data).toMatchObject({ videoRequestId: 'v1', version: '1.0' });
    expect(queued('rumi-video')[0].opts.deduplication).toEqual({ id: 'v1-video_generation', ttl: 3600000 });
  });

  it('queueJob routes quiz_* to the quiz queue, applies delay (ms) and dedup id', async () => {
    const q = load();
    const id = await q.queueJob('quiz1', 'quiz_report', { a: 1 }, { delaySeconds: 60, deduplicationId: 'dd1' });
    const job = queued('rumi-quiz')[0];
    expect(job.id).toBe(id);
    expect(job.opts.deduplication).toEqual({ id: 'dd1' });
    expect(job.opts.delay).toBe(60000);
    expect(job.data).toMatchObject({ groupId: 'quiz1', jobType: 'quiz_report', version: '2.0' });
  });

  it('queueJob says a job was queued only when it was', async () => {
    const q = load();
    const queue = () => q.queueJob('quiz1', 'quiz_report', {}, { deduplicationId: 'dd1' });
    const id = await queue();
    expect(await queue()).toBe(id);
    expect(queued('rumi-quiz')).toHaveLength(1);
    expect(logEvent).toHaveBeenCalledTimes(1);
    expect(logEvent).toHaveBeenCalledWith('queue.job.queued', expect.objectContaining({ messageId: id }));
  });

  it('queueJob without a dedup id never counts as a duplicate', async () => {
    const q = load();
    const ids = [await q.queueJob('g1', 'homework', {}), await q.queueJob('g1', 'homework', {})];
    expect(new Set(ids).size).toBe(2);
    expect(queued('rumi-main').map((j) => j.opts.deduplication)).toEqual([undefined, undefined]);
  });

  it('queueJob caps delay at the 900s ceiling and routes non-quiz to main', async () => {
    const q = load();
    await q.queueJob('lp1', 'lesson_plan', {}, { delaySeconds: 5000 });
    const job = queued('rumi-main')[0];
    expect(job.opts.delay).toBe(900000);
  });
});

describe('BullMQ driver — pull/ack consumers', () => {
  it('receiveJobs wraps a pulled job into the SQS-shaped message (receiptHandle encodes queue:id:token)', async () => {
    const q = load();
    const id = await q.queueCoachingJob('s2', 'analysis', {});
    const msgs = await q.receiveJobs(1);
    expect(msgs).toHaveLength(1);
    expect(msgs[0].messageId).toBe(id);
    expect(msgs[0].receiveCount).toBe(1);
    expect(msgs[0].body).toMatchObject({ sessionId: 's2', jobType: 'analysis' });
    expect(msgs[0].receiptHandle.startsWith(`main:${id}:`)).toBe(true);
  });

  it('receiveJobs returns [] on an empty queue', async () => {
    const q = load();
    await expect(q.receiveJobs(1)).resolves.toEqual([]);
  });

  it('completeJob acks via moveToCompleted using the token from the receiptHandle', async () => {
    const q = load();
    await q.queueCoachingJob('s3', 'report_generation', {});
    const [msg] = await q.receiveJobs(1);
    await q.completeJob(msg.receiptHandle);
    expect(moveToCompleted).toHaveBeenCalledWith(null, tokenOf(msg), false);
    expect(remove).not.toHaveBeenCalled();
  });

  it('extendJobTimeout renews the lock (extendLock) in ms', async () => {
    const q = load();
    await q.queueVideoJob('v2', 'video_generation', {});
    const [msg] = await q.receiveVideoJobs(1);
    await q.extendVideoJobTimeout(msg.receiptHandle, 600);
    expect(extendLock).toHaveBeenCalledWith(tokenOf(msg), 600000);
  });
});

describe('BullMQ driver — a job that was not finished comes back', () => {
  async function pulled(q = load()) {
    await q.queueCoachingJob('s4', 'analysis', {});
    const [job] = queued('rumi-main');
    const [msg] = await q.receiveJobs(1);
    return { q, job, msg };
  }

  it('each worker gives a job the window of its Amazon queue and looks for lost jobs itself', async () => {
    const q = load();
    await Promise.all([q.receiveJobs(1), q.receiveVideoJobs(1), q.receiveQuizJobs(1)]);
    for (const [name, seconds] of [['rumi-main', 900], ['rumi-video', 1800], ['rumi-quiz', 600]]) {
      expect(workers[name].opts).toMatchObject({ autorun: false, lockDuration: seconds * 1000, stalledInterval: 30000 });
      expect(workers[name].startStalledCheckTimer).toHaveBeenCalledTimes(1);
    }
    workers['rumi-main'].emit('stalled', 'j1', 'active');
    expect(logToFile).toHaveBeenLastCalledWith(expect.stringMatching(/back on the queue/i), { queue: 'rumi-main', jobId: 'j1' }, 'warn');
  });

  it('a third delivery still reaches the worker; the fourth pickup gives the job up instead', async () => {
    const { q, job, msg } = await pulled();
    expect((await pullAgain(q, job))[0].receiveCount).toBe(2);
    expect((await pullAgain(q, job))[0].receiveCount).toBe(3);
    expect(moveToFailed).not.toHaveBeenCalled();

    expect(await pullAgain(q, job)).toEqual([]);
    expect(moveToFailed).toHaveBeenCalledWith(expect.objectContaining({ message: 'Given up after 3 deliveries' }), expect.any(String), false);
    expect(removeDeduplicationKey).toHaveBeenCalledTimes(1);
    expect(logToFile).toHaveBeenLastCalledWith(
      expect.stringMatching(/given up/i), expect.objectContaining({ jobId: msg.messageId, jobType: 'analysis', deliveries: 3 }), 'error',
    );
  });

  it('SQS_MAX_RECEIVE_COUNT sets the number of deliveries here too', async () => {
    process.env.SQS_MAX_RECEIVE_COUNT = '1';
    const { q, job } = await pulled();
    expect(await pullAgain(q, job)).toEqual([]);
    expect(moveToFailed).toHaveBeenCalledTimes(1);
  });

  it.each(['releaseInFlightMessage', 'requeueJob'])('%s puts the job back at once', async (handBack) => {
    const { q, msg } = await pulled();
    await q[handBack](msg.receiptHandle, 'main');
    expect(moveToWait).toHaveBeenCalledWith(tokenOf(msg));
  });

  it('a job that is gone, or whose lock is, can be neither extended nor handed back', async () => {
    const { q, msg } = await pulled();
    extendLock.mockResolvedValueOnce(0);
    await expect(q.extendJobTimeout(msg.receiptHandle, 60)).rejects.toThrow(/no longer held/i);
    moveToWait.mockRejectedValueOnce(lostLock());
    await expect(q.releaseInFlightMessage(msg.receiptHandle)).rejects.toThrow(/missing lock/i);
    jobGone = true;
    await expect(q.extendJobTimeout(msg.receiptHandle, 60)).rejects.toThrow(/no longer held/i);
    await expect(q.releaseInFlightMessage(msg.receiptHandle)).rejects.toThrow(/no longer held/i);
  });

  it('finishing after the window ran out takes the job off the queue and is not an error', async () => {
    const { q, msg } = await pulled();
    moveToCompleted.mockRejectedValueOnce(lostLock());
    await expect(q.completeJob(msg.receiptHandle)).resolves.toBeUndefined();
    expect(remove).toHaveBeenCalledTimes(1);
    jobGone = true;
    await expect(q.completeJob(msg.receiptHandle)).resolves.toBeUndefined();
  });

  it('finishing a job another worker has now leaves it there', async () => {
    const { q, msg } = await pulled();
    moveToCompleted.mockRejectedValueOnce(Object.assign(new Error('Lock mismatch for job j.'), { code: -6 }));
    remove.mockRejectedValueOnce(new Error('Job j could not be removed because it is locked by another worker'));
    await expect(q.completeJob(msg.receiptHandle)).resolves.toBeUndefined();
    expect(logToFile).toHaveBeenLastCalledWith(expect.stringMatching(/after its window ran out/i), expect.objectContaining({ removed: false }), 'warn');
  });

  it('a Redis that is down is an error for the worker to see', async () => {
    const { q, msg } = await pulled();
    const down = () => Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
    moveToCompleted.mockRejectedValueOnce(down());
    await expect(q.completeJob(msg.receiptHandle)).rejects.toThrow(/ECONNREFUSED/);
    moveToCompleted.mockRejectedValueOnce(lostLock());
    remove.mockRejectedValueOnce(down());
    await expect(q.completeJob(msg.receiptHandle)).rejects.toThrow(/ECONNREFUSED/);
  });

  it('handBackAsFresh queues a copy that is no duplicate of anything, then drops the old job', async () => {
    const { q, msg } = await pulled();
    const { messageId } = await q.handBackAsFresh(msg.receiptHandle, msg.body);
    const [copy] = queued('rumi-main');
    expect(copy).toMatchObject({ id: messageId, data: msg.body });
    expect(copy.opts.deduplication).toBeUndefined();
    expect(moveToCompleted).toHaveBeenCalledWith(null, tokenOf(msg), false);
  });

  it('handBackAsFresh: a copy is enough when the old job cannot be dropped; without a body nothing is queued', async () => {
    const { q, msg } = await pulled();
    moveToCompleted.mockRejectedValueOnce(new Error('connect ECONNREFUSED'));
    await expect(q.handBackAsFresh(msg.receiptHandle, msg.body)).resolves.toEqual({ messageId: expect.any(String) });
    await expect(q.handBackAsFresh(msg.receiptHandle, null)).rejects.toThrow(/no message body/);
    expect(queued('rumi-main')).toHaveLength(1);
  });

  it('getFailedJobs lists the given-up jobs of all three queues, newest first', async () => {
    const q = load();
    const failed = (id, finishedOn) => ({ id, finishedOn, data: { jobType: 'x', id }, attemptsStarted: 4, failedReason: 'Given up after 3 deliveries' });
    failedLists = { 'rumi-main': [failed('m1', 30), undefined], 'rumi-video': [failed('v1', 50)], 'rumi-quiz': [failed('q1', 10)] };
    expect((await q.getFailedJobs()).map((m) => m.messageId)).toEqual(['v1', 'm1', 'q1']);
    expect(await q.getFailedJobs(1)).toEqual([{
      messageId: 'v1', receiptHandle: 'video:v1:', body: { jobType: 'x', id: 'v1' }, attributes: {}, receivedCount: 3, reason: 'Given up after 3 deliveries',
    }]);
  });
});

describe('BullMQ driver — connection errors', () => {
  it('reach the log, one line in ten seconds', async () => {
    const q = load();
    const now = jest.spyOn(Date, 'now').mockReturnValue(1000000);
    await q.receiveJobs(1);
    await q.getQueueMetrics();
    const errors = () => logToFile.mock.calls.filter(([m]) => /queue error/i.test(m)).map(([, data, level]) => [data.error, level]);
    workers['rumi-main'].emit('error', new Error('connect ECONNREFUSED'));
    queues['rumi-main'].emit('error', new Error('connect ECONNREFUSED'));
    expect(errors()).toEqual([['connect ECONNREFUSED', 'error']]);
    now.mockReturnValue(1010000);
    queues['rumi-main'].emit('error', Object.assign(new Error(''), { code: 'ETIMEDOUT' }));
    expect(errors()).toEqual([['connect ECONNREFUSED', 'error'], ['ETIMEDOUT', 'error']]);
  });
});

describe('BullMQ driver — metrics + cancel', () => {
  it('getQueueMetrics maps BullMQ job counts to the SQS metric shape', async () => {
    const q = load();
    const m = await q.getQueueMetrics();
    expect(m).toMatchObject({ messagesAvailable: 3, messagesInFlight: 1, messagesDelayed: 2, totalDepth: 6 });
  });

  it('cancelByGroupId writes a Redis cancel flag per jobType (driver-agnostic contract)', async () => {
    const q = load();
    await q.cancelByGroupId('quiz9', ['quiz_report', 'quiz_expire']);
    expect(redisSet).toHaveBeenCalledWith('sqs:cancel:quiz_report:quiz9', '1', 3600);
    expect(redisSet).toHaveBeenCalledWith('sqs:cancel:quiz_expire:quiz9', '1', 3600);
  });
});
