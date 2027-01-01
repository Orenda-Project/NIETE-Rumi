/**
 * BullMQ (Redis) Queue Service — AWS-free alternative to the SQS driver.
 *
 * Selected by QUEUE_DRIVER=bullmq (see ./index.js). Exposes the EXACT same method
 * surface as sqs-queue.service.js so the worker poll loop (workers/sqs-worker.js)
 * and every producer are driver-agnostic. The only env a cloner needs for the full
 * async pipeline is REDIS_URL — no AWS account, no SQS queues. The jobs live in that
 * Redis and nowhere else: it must keep its data on disk and never evict keys
 * (maxmemory-policy noeviction).
 *
 * The worker leaves a job it could not finish alone and counts on the queue to bring
 * it back. Amazon does that by itself; here this file does:
 * - Picking a job up starts its window (WINDOW_SECONDS, the visibility timeouts of the
 *   Amazon queues). The window is BullMQ's lock on the job, and extendJobTimeout renews it.
 * - Every RECHECK_MS each worker process puts the jobs whose window ran out back at the
 *   front of their queue, whether that worker failed the job, was killed or is stuck.
 * - Every pickup counts (receiveCount). Past maxReceives() the job goes to the failed
 *   list instead of to a worker: the dead-letter queue, read with getFailedJobs().
 *
 * How the rest of the SQS pull/ack model maps onto BullMQ:
 * - receiveJobs(n)      → one blocking Worker.getNextJob(token) per call; the worker loop
 *   polls continuously, and the ~5 s block paces it on an empty queue like a long poll.
 * - receiptHandle       → "<queueKey>:<jobId>:<token>" (self-contained → stateless
 *   ack/extend; the token is the lock token from getNextJob).
 * - completeJob(rh)     → job.moveToCompleted(null, token, false).
 * - releaseInFlightMessage / requeueJob → job.moveToWait(token), delivered again at once.
 * - delaySeconds        → { delay: ms } (BullMQ supports per-job delay on any queue).
 * - dedup               → { deduplication: { id } }, never the job id: a job id stays taken
 *   while a failed job is kept, which would refuse the same work for good.
 * - metrics             → queue.getJobCounts('waiting','active','delayed').
 *
 * Envelope shapes are byte-identical to the SQS driver (v1.0 for coaching/video,
 * v2.0 for the generic queueJob) so handlers read body.* the same way either way.
 */

const { logToFile } = require('../../utils/logger');
const RedisService = require('../cache/railway-redis.service');
const { getCurrentCorrelationId, getCurrentUserId, logEvent } = require('../../utils/structured-logger');
const { maxReceives } = require('../../utils/job-interruption');
const { buildDedupId } = require('./dedup-id');

// bd-b0qwk: same as the SQS driver: the user a job is queued for rides in its envelope so the
// worker can name them on the job's model spend. Read defensively (suites stub the logger).
function requesterField() {
  const userId = typeof getCurrentUserId === 'function' ? getCurrentUserId() : undefined;
  return userId ? { userId } : {};
}
const crypto = require('crypto');

// Logical queue names (Redis key namespaces). Kept stable so a deploy that switches
// drivers mid-flight doesn't strand jobs under a renamed queue.
const QUEUE_NAMES = {
  main: process.env.BULLMQ_MAIN_QUEUE || 'rumi-main',
  video: process.env.BULLMQ_VIDEO_QUEUE || 'rumi-video',
  quiz: process.env.BULLMQ_QUIZ_QUEUE || 'rumi-quiz',
};

// How long a worker has before its job goes back to the queue: the visibility timeouts of the
// Amazon queues. extendJobTimeout renews it for anything longer.
const WINDOW_SECONDS = { main: 900, video: 1800, quiz: 600 };

// How often a worker process looks for jobs whose window ran out. A lost job comes back at the
// second look after that, so up to a minute later.
const RECHECK_MS = 30 * 1000;

// A coaching or video job is not run again within the hour it was queued in, even when it is done:
// the one-hour Redis key of the SQS driver.
const QUEUED_ONCE_MS = 3600 * 1000;

// The failed list: how many to keep per queue.
const FAILED_KEPT = 1000;

// While Redis is down every retry of every connection is an 'error' event: one line in this long.
const ERROR_LOG_MS = 10 * 1000;

// BullMQ has a limit of its own on how often a job may lose its worker. _receive counts the
// deliveries, so that limit is set out of the way.
const NO_STALL_LIMIT = 1000000;

// BullMQ's error codes for "this job is not yours any more": gone, lock expired, no longer active,
// locked by another worker.
const NOT_OURS = new Set([-1, -2, -3, -6]);

class BullMQQueueService {
  constructor() {
    this.redisUrl = process.env.REDIS_URL;
    this._bullmq = null;       // lazily-required module
    this._connection = null;   // dedicated ioredis connection for BullMQ
    this._queues = {};         // name → Queue
    this._workers = {};        // name → Worker (manual mode, for getNextJob)
    this._lastErrorLoggedAt = 0;
    this.windowSeconds = { ...WINDOW_SECONDS };
    this.recheckMs = RECHECK_MS;

    if (!this.redisUrl) {
      logToFile('⚠️  REDIS_URL not configured. BullMQ queue driver disabled.', null, 'warn');
    } else {
      logToFile('✅ BullMQ queue driver selected', { queues: QUEUE_NAMES });
    }
  }

  // ── lazy infra ────────────────────────────────────────────────────────────

  _lib() {
    if (this._bullmq) return this._bullmq;
    try {
      // Lazy so the default (SQS) driver never needs bullmq installed, and so the
      // root test pass (which mocks it) controls when it loads.
      this._bullmq = require('bullmq');
    } catch (err) {
      throw new Error(
        'QUEUE_DRIVER=bullmq but the "bullmq" package is not installed. ' +
        'Run `npm install bullmq` in bot/ (it is a declared dependency; this only ' +
        'happens if you installed with --omit=optional or a partial tree). Original: ' + err.message
      );
    }
    return this._bullmq;
  }

  _conn() {
    if (this._connection) return this._connection;
    if (!this.redisUrl) throw new Error('BullMQ queue not configured (REDIS_URL unset)');
    const IORedis = require('ioredis');
    // BullMQ requires maxRetriesPerRequest: null on its blocking connection.
    this._connection = new IORedis(this.redisUrl, { maxRetriesPerRequest: null });
    return this._connection;
  }

  // BullMQ reconnects by itself and reports each failed try as an 'error' event. Without a listener
  // those go to the console and never reach the log.
  _logErrors(emitter, queue) {
    emitter.on('error', (err) => {
      const now = Date.now();
      if (now - this._lastErrorLoggedAt < ERROR_LOG_MS) return;
      this._lastErrorLoggedAt = now;
      logToFile('❌ Queue error (bullmq)', { queue, error: (err && (err.message || err.code)) || String(err) }, 'error');
    });
  }

  _queue(key) {
    if (this._queues[key]) return this._queues[key];
    const { Queue } = this._lib();
    const queue = new Queue(QUEUE_NAMES[key], { connection: this._conn() });
    this._logErrors(queue, QUEUE_NAMES[key]);
    this._queues[key] = queue;
    return queue;
  }

  // Manual-mode worker (no processor fn) → we drive it with getNextJob/moveToCompleted.
  _worker(key) {
    if (this._workers[key]) return this._workers[key];
    const { Worker } = this._lib();
    const worker = new Worker(QUEUE_NAMES[key], null, {
      connection: this._conn(),
      lockDuration: this.windowSeconds[key] * 1000,
      stalledInterval: this.recheckMs,
      maxStalledCount: NO_STALL_LIMIT,
      autorun: false, // we never call run(); we pull manually via getNextJob
    });
    this._logErrors(worker, QUEUE_NAMES[key]);
    worker.on('stalled', (jobId) => logToFile('🔁 Job back on the queue: its window ran out (bullmq)', { queue: QUEUE_NAMES[key], jobId }, 'warn'));
    // run() would start this check; a worker that is never run has to start it itself, or a job
    // whose worker went away stays "in flight" for good.
    worker.startStalledCheckTimer();
    this._workers[key] = worker;
    return worker;
  }

  // ── helpers ─────────────────────────────────────────────────────────────

  // Build the SQS-shaped message object the worker expects.
  _wrap(queueKey, job, token) {
    return {
      messageId: String(job.id),
      receiptHandle: `${queueKey}:${job.id}:${token}`,
      body: job.data,
      attributes: {},
      receiveCount: job.attemptsStarted, // this delivery included, as SQS counts
      receivedAt: new Date().toISOString(),
    };
  }

  _parseHandle(receiptHandle) {
    const i = receiptHandle.indexOf(':');
    const j = receiptHandle.indexOf(':', i + 1);
    if (i < 0 || j < 0) throw new Error(`Malformed BullMQ receiptHandle: ${receiptHandle}`);
    return {
      queueKey: receiptHandle.slice(0, i),
      jobId: receiptHandle.slice(i + 1, j),
      token: receiptHandle.slice(j + 1),
    };
  }

  async _held(receiptHandle) {
    const { queueKey, jobId, token } = this._parseHandle(receiptHandle);
    const { Job } = this._lib();
    return { queueKey, jobId, token, job: await Job.fromId(this._queue(queueKey), jobId) };
  }

  // A job that used up its deliveries goes to the failed list, and the same work may be queued again.
  async _giveUp(queueKey, job, token) {
    const deliveries = job.attemptsStarted - 1;
    await job.moveToFailed(new Error(`Given up after ${deliveries} deliveries`), token, false);
    await job.removeDeduplicationKey();
    logToFile('❌ Job given up, now on the failed list (bullmq)', {
      queue: QUEUE_NAMES[queueKey], jobId: String(job.id), jobType: job.data && job.data.jobType,
      correlationId: job.data && job.data.correlationId, deliveries,
    }, 'error');
  }

  // Pull up to one job from a queue (the worker loop polls continuously, so one
  // job per call keeps the driver simple while preserving throughput).
  async _receive(queueKey) {
    if (!this.redisUrl) return [];
    try {
      const token = crypto.randomUUID();
      const job = await this._worker(queueKey).getNextJob(token);
      if (!job) return [];
      if (job.attemptsStarted > maxReceives()) {
        await this._giveUp(queueKey, job, token);
        return [];
      }
      logToFile('📥 Received job (bullmq)', { queue: QUEUE_NAMES[queueKey], jobType: job.data && job.data.jobType, receiveCount: job.attemptsStarted });
      return [this._wrap(queueKey, job, token)];
    } catch (err) {
      logToFile('❌ Failed to receive jobs (bullmq)', { queue: queueKey, error: err.message });
      throw err;
    }
  }

  /** @returns {Promise<{id: string, duplicate: boolean}>} the new job, or the one that already stands for this work */
  async _add(queueKey, envelope, { deduplicationId, deduplicationMs, delaySeconds } = {}) {
    if (!this.redisUrl) throw new Error('BullMQ queue not configured (REDIS_URL unset)');
    const jobId = crypto.randomUUID();
    const opts = { jobId, removeOnComplete: true, removeOnFail: FAILED_KEPT };
    // Without a time the id is free again as soon as the job is done; with one it is kept that long.
    if (deduplicationId) opts.deduplication = { id: deduplicationId, ...(deduplicationMs ? { ttl: deduplicationMs } : {}) };
    if (delaySeconds && delaySeconds > 0) opts.delay = Math.min(900, delaySeconds) * 1000;
    const job = await this._queue(queueKey).add(envelope.jobType || 'job', envelope, opts);
    const id = String(job.id);
    return { id, duplicate: id !== jobId };
  }

  // The worker calls this once the work is done, and reads a throw as a failed job. So finishing after the
  // window ran out is not an error: the job comes off the queue, unless another worker already has it.
  async _ack(receiptHandle) {
    const { queueKey, jobId, token, job } = await this._held(receiptHandle);
    if (!job) return; // already removed
    try {
      await job.moveToCompleted(null, token, false);
    } catch (err) {
      if (!NOT_OURS.has(err.code)) throw err;
      let removed = true;
      try {
        await job.remove();
      } catch (e) {
        if (!/locked by another worker/.test(e.message)) throw e;
        removed = false;
      }
      logToFile('⚠️ Job finished after its window ran out (bullmq)', { queue: QUEUE_NAMES[queueKey], jobId, removed }, 'warn');
    }
  }

  async _extend(receiptHandle, additionalSeconds) {
    const { jobId, token, job } = await this._held(receiptHandle);
    const held = job && await job.extendLock(token, Math.min(additionalSeconds, 43200) * 1000);
    if (!held) throw new Error(`Job ${jobId} is no longer held by this worker`);
  }

  async _release(receiptHandle) {
    const { jobId, token, job } = await this._held(receiptHandle);
    if (!job) throw new Error(`Job ${jobId} is no longer held by this worker`);
    await job.moveToWait(token);
  }

  async _metrics(queueKey) {
    if (!this.redisUrl) throw new Error('BullMQ queue not configured (REDIS_URL unset)');
    const counts = await this._queue(queueKey).getJobCounts('waiting', 'active', 'delayed');
    const m = {
      messagesAvailable: counts.waiting || 0,
      messagesInFlight: counts.active || 0,
      messagesDelayed: counts.delayed || 0,
      timestamp: new Date().toISOString(),
    };
    m.totalDepth = m.messagesAvailable + m.messagesInFlight + m.messagesDelayed;
    return m;
  }

  // ── producers (SQS-parity surface) ──────────────────────────────────────

  async queueCoachingJob(sessionId, jobType, payload = {}) {
    const correlationId = getCurrentCorrelationId();
    const envelope = { sessionId, jobType, payload, correlationId, ...requesterField(), queuedAt: new Date().toISOString(), version: '1.0' };
    const { id, duplicate } = await this._add('main', envelope, {
      deduplicationId: buildDedupId(sessionId, jobType, payload), deduplicationMs: QUEUED_ONCE_MS,
    });
    logToFile(duplicate ? '⚠️  Duplicate coaching job, not queued again (bullmq)' : '📤 Coaching job queued (bullmq)', { sessionId, jobType, jobId: id });
    return id;
  }

  async queueVideoJob(videoRequestId, jobType, payload = {}) {
    const correlationId = getCurrentCorrelationId();
    const envelope = { videoRequestId, jobType, payload, correlationId, ...requesterField(), queuedAt: new Date().toISOString(), version: '1.0' };
    const { id, duplicate } = await this._add('video', envelope, {
      deduplicationId: `${videoRequestId}-${jobType}`, deduplicationMs: QUEUED_ONCE_MS,
    });
    logToFile(duplicate ? '⚠️  Duplicate video job, not queued again (bullmq)' : '📤 Video job queued (bullmq)', { videoRequestId, jobType, jobId: id });
    return id;
  }

  async queueJob(groupId, jobType, payload = {}, opts = {}) {
    const isQuizJob = jobType && jobType.startsWith('quiz_');
    const queueKey = isQuizJob ? 'quiz' : 'main';
    const correlationId = getCurrentCorrelationId();
    const envelope = { groupId, jobType, payload, correlationId, ...requesterField(), queuedAt: new Date().toISOString(), version: '2.0' };
    // Dedup only when the caller passes an explicit id (matches SQS, whose default
    // deduplicationId embeds Date.now() → effectively unique).
    const { id, duplicate } = await this._add(queueKey, envelope, { deduplicationId: opts.deduplicationId, delaySeconds: opts.delaySeconds });
    if (duplicate) {
      logToFile('⚠️  Duplicate job, not queued again (bullmq)', { groupId, jobType, jobId: id, queue: queueKey });
      return id;
    }
    logToFile('📤 Job queued (bullmq, v2 envelope)', { groupId, jobType, jobId: id, queue: queueKey, delaySeconds: opts.delaySeconds || 0 });
    logEvent('queue.job.queued', { correlationId, jobType, requestId: groupId, messageId: id });
    return id;
  }

  // ── consumers (SQS-parity surface) ──────────────────────────────────────

  async receiveJobs() { return this._receive('main'); }
  async receiveVideoJobs() { return this._receive('video'); }
  async receiveQuizJobs() { return this._receive('quiz'); }

  async completeJob(rh) { return this._ack(rh); }
  async completeVideoJob(rh) { return this._ack(rh); }
  async completeQuizJob(rh) { return this._ack(rh); }

  async extendJobTimeout(rh, secs) { return this._extend(rh, secs); }
  async extendVideoJobTimeout(rh, secs) { return this._extend(rh, secs); }
  async extendQuizJobTimeout(rh, secs) { return this._extend(rh, secs); }

  /**
   * Hand an unfinished job back so another worker gets it at once instead of when its window ends
   * (the worker does this when it is shutting down). The handle names the queue, so the second
   * argument of the SQS driver has nothing to do here. Throws when the job is no longer ours.
   */
  async releaseInFlightMessage(rh) { return this._release(rh); }
  async requeueJob(rh) { return this._release(rh); }

  /**
   * Hand a job back as a fresh copy that starts again at its first delivery (see fresh-handback.js for
   * why papers need it). Throws if the copy cannot be queued; the caller then uses releaseInFlightMessage.
   */
  async handBackAsFresh(rh, body) {
    if (!body || typeof body !== 'object') throw new Error('no message body to hand back');
    const { queueKey } = this._parseHandle(rh);
    const { id } = await this._add(queueKey, body);
    try {
      await this._ack(rh);
    } catch (err) {
      logToFile('⚠️ Fresh copy queued but the old job could not be removed (bullmq)', { jobId: id, error: err.message }, 'warn');
    }
    logToFile('🔁 Job handed back as a fresh copy (bullmq)', { jobType: body.jobType, jobId: id });
    return { messageId: id };
  }

  /** The jobs that were given up, newest first, over all three queues. */
  async getFailedJobs(maxMessages = 10) {
    if (!this.redisUrl) throw new Error('BullMQ queue not configured (REDIS_URL unset)');
    const lists = await Promise.all(Object.keys(QUEUE_NAMES).map(async (queueKey) => {
      const jobs = await this._queue(queueKey).getFailed(0, maxMessages - 1);
      return jobs.filter(Boolean).map((job) => ({ queueKey, job }));
    }));
    return lists.flat()
      .sort((x, y) => y.job.finishedOn - x.job.finishedOn)
      .slice(0, maxMessages)
      .map(({ queueKey, job }) => ({
        messageId: String(job.id),
        receiptHandle: `${queueKey}:${job.id}:`,
        body: job.data,
        attributes: {},
        receivedCount: job.attemptsStarted - 1, // the last pickup is the one that gave it up
        reason: job.failedReason,
      }));
  }

  async getQueueMetrics() { return this._metrics('main'); }
  async getVideoQueueMetrics() { return this._metrics('video'); }

  /**
   * Cancel pending jobs for a group. Identical contract to the SQS driver: writes
   * `sqs:cancel:<jobType>:<groupId>` (1h TTL), which the worker handler checks (see
   * quiz-job-handler `isCancelled`).
   */
  async cancelByGroupId(groupId, jobTypes = []) {
    const CANCEL_TTL = 3600;
    for (const jobType of jobTypes) {
      try {
        await RedisService.set(`sqs:cancel:${jobType}:${groupId}`, '1', CANCEL_TTL);
        logToFile('🛑 Cancel flag set (bullmq)', { groupId, jobType });
      } catch (err) {
        logToFile('⚠️ Failed to set cancel flag (bullmq, non-fatal)', { groupId, jobType, error: err.message });
      }
    }
  }
}

module.exports = new BullMQQueueService();
