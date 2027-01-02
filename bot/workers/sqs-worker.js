/**
 * AWS SQS Coaching Worker
 * Replaces PostgreSQL queue with AWS SQS for better scalability
 * Updated: Dec 24, 2025 - Added video_generation job type
 *
 * Features:
 * - AWS SQS long polling (efficient message retrieval)
 * - Concurrent job processing (3 jobs per worker)
 * - Automatic retry with DLQ (dead letter queue)
 * - Graceful shutdown handling
 * - Health check endpoint
 * - Monitoring and metrics
 *
 * Job Types Processed:
 * 1. transcription - Audio transcription via Soniox (30-60s)
 * 2. analysis - Pedagogical analysis via GPT-5 mini (20-40s)
 * 3. report_generation - Report + voice generation via Gamma/ElevenLabs (60-120s)
 * 4. lesson_plan_generation - Lesson plan/presentation via Gamma (60-180s)
 * 5. lesson_plan_extraction - Extract text from uploaded lesson plans
 * 6. video_generation - Educational video via Kie.ai + FFmpeg (10-12 min)
 * 7. exam_grading - Exam checking with OCR + GPT grading (5-10 min)
 *
 * Advantages over PostgreSQL queue:
 * - No database polling (reduces DB load by 90%)
 * - Better horizontal scaling (add more workers)
 * - Built-in retry and DLQ
 * - 5x lower latency (100ms vs 500ms)
 * - Fully managed service
 */

// Structured logging - must be first to capture all console.log calls
const { runWithCorrelation, generateCorrelationId } = require('../shared/utils/structured-logger');

require('dotenv').config();
const supabase = require('../shared/config/supabase');
const { logToFile } = require('../shared/utils/logger');
const SQSQueueService = require('../shared/services/queue');
const FreshHandback = require('../shared/services/queue/fresh-handback');
const CoachingService = require('../shared/services/coaching-orchestrator.service');
const LessonPlanExtractionWorker = require('./lesson-plan-extraction.worker');
const LessonPlanGenerationWorker = require('./lesson-plan-generation.worker');
const VideoGenerationWorker = require('./video-generation.worker');
const ExamGradingWorker = require('./exam-grading.worker');
const { runSonioxCleanup } = require('../shared/services/soniox-cleanup.service');
const { startVisibilityHeartbeat } = require('../shared/utils/sqs-visibility-heartbeat');
const { heartbeatCeilingMs, lp612DrainTimeoutMs } = require('../shared/config/lp612-flags');
const JobInterruption = require('../shared/utils/job-interruption');
const os = require('os');

// Configuration
// Issue #43 Phase 2: Include RAILWAY_REPLICA_ID for parallel worker identification
const REPLICA_ID = process.env.RAILWAY_REPLICA_ID || 'local';
const WORKER_ID = `sqs-worker-${os.hostname()}-${process.pid}-${REPLICA_ID}`;
const CONCURRENCY_PER_WORKER = parseInt(process.env.SQS_WORKER_CONCURRENCY || '3');
// Web quiz read-aloud clip jobs that may run at once on one replica: the rest of the quiz slots stay
// free for teachers' quiz generation (a clip job holds a slot ~70 s).
const WEB_AUDIO_SLOTS = 2;
const POLL_INTERVAL_MS = parseInt(process.env.SQS_POLL_INTERVAL || '100'); // Short poll between batches
const GRACEFUL_SHUTDOWN_TIMEOUT_MS = parseInt(process.env.GRACEFUL_SHUTDOWN_TIMEOUT || '30000');

/**
 * bd-3itk00 — how long a draining worker keeps finishing an in-flight ANALYSIS before handing it back.
 *
 * Measured on NIETE production, 14 days to 24 Nov 2026 (4,399 analysis jobs, claim to delete):
 * p50 150 s, p95 231 s, p99 275 s, max 565 s. The 30 s coaching window could only ever cut one off,
 * and the cut came after the model had replied: the next replica paid for the same analysis again.
 * 8 minutes covers the tail and a portal plan still being read (_awaitPortalPlan waits up to 3).
 *
 * The ceiling is the platform's: Railway gives the production and staging sqs-worker
 * drainingSeconds = 660 before SIGKILL. 30 s (phase 1) + 600 s leaves 30 s to release and flush.
 * Read at call time so a test, or an env change, is seen.
 */
const DEFAULT_ANALYSIS_DRAIN_TIMEOUT_MS = 8 * 60 * 1000;
const MAX_DRAIN_TIMEOUT_MS = 10 * 60 * 1000;
function analysisDrainTimeoutMs() {
  const n = parseInt(process.env.ANALYSIS_DRAIN_TIMEOUT_MS, 10);
  const ms = Number.isInteger(n) && n > 0 ? n : DEFAULT_ANALYSIS_DRAIN_TIMEOUT_MS;
  return Math.min(ms, MAX_DRAIN_TIMEOUT_MS);
}

/**
 * Keep a long job's SQS message invisible for as long as the job is ACTUALLY
 * running, then stop the instant it settles.
 *
 * A single up-front extendJobTimeout() is a bet on a number. When the bet loses,
 * the message goes visible mid-run, a second worker claims the same session and
 * restarts it from zero — which the teacher reads as the pipeline walking
 * backwards ("Step 1/5" again) and we pay for twice.
 *
 * The ceiling is deliberately BELOW the mid-flight watchdog's 45-minute
 * staleness bar, so a genuinely hung job still becomes visible again and the
 * watchdog stays the outer backstop rather than being out-waited by a heartbeat.
 *
 * The finally lives here, not at each call site, so it cannot be forgotten on
 * one arm of the switch.
 */
const HEARTBEAT_INTERVAL_MS = 60 * 1000;
const HEARTBEAT_EXTEND_SECONDS = 900;
const HEARTBEAT_CEILING_MS = 40 * 60 * 1000;

async function withVisibilityHeartbeat(receiptHandle, sessionId, jobType, run, { isReleased = () => false } = {}) {
  const heartbeat = startVisibilityHeartbeat({
    // Once shutdown has handed the message back, one more extension would hide it for another
    // 900 s from the worker that is meant to pick it up.
    extend: (seconds) => (isReleased() ? undefined : SQSQueueService.extendJobTimeout(receiptHandle, seconds)),
    intervalMs: HEARTBEAT_INTERVAL_MS,
    extendSeconds: HEARTBEAT_EXTEND_SECONDS,
    ceilingMs: HEARTBEAT_CEILING_MS,
    // A visibility blip is not a reason to abandon a report the teacher is
    // waiting for, so this is reported and swallowed rather than thrown.
    onExtendError: (err) => logToFile('visibility heartbeat: extend failed, continuing', {
      sessionId, jobType, error: err.message,
    }),
    onCeilingReached: () => logToFile('visibility heartbeat: ceiling reached, no longer extending', {
      sessionId, jobType,
    }),
  });
  try {
    return await run();
  } finally {
    heartbeat.stop();
  }
}

// bd-b0qwk.3: a coaching job can arrive naming no user. The portal's upload queues `{ from, audioId }`
// and never passes the webhook, so a whole portal-started chain spent with no teacher on its cost
// events. These jobs are keyed by the coaching session, and the session row has its teacher: look
// them up once, before the job runs, and name them on the job's context, so the job's model spend and
// every job it queues carry them. Never for a job that is not keyed by a coaching session.
// bd-oakmee.11.1: the session's owner (coaching_sessions.user_id: the bound teacher, else whoever
// recorded it) is named even when the envelope names someone else. A coach who records a teacher's
// lesson queues it under her own id, so the envelope alone split one session between coach and
// teacher. A failed, empty or slow lookup (capped) leaves the envelope's user and changes nothing else.
const COACHING_SESSION_JOBS = new Set(['transcription', 'analysis', 'lesson_plan_extraction', 'report_generation',
  'observe_debrief', 'observe_teacher_report']);
const SESSION_OWNER_LOOKUP_MS = 2000;

async function nameSessionOwner(sessionId, requester) {
  let timer;
  let owner;
  try {
    const lookup = supabase.from('coaching_sessions').select('user_id').eq('id', sessionId).maybeSingle();
    const capped = new Promise((resolve) => { timer = setTimeout(() => resolve({ data: null }), SESSION_OWNER_LOOKUP_MS); });
    const { data } = (await Promise.race([lookup, capped])) || {};
    owner = data && data.user_id;
  } catch (_) {
    // Naming the owner is for the cost record; it must never cost the job anything.
  } finally {
    clearTimeout(timer);
  }
  try {
    const sl = require('../shared/utils/structured-logger');
    if (!sl.setCorrelationUser?.(owner)) sl.setCorrelationUser?.(requester); // a non-uuid is refused there
  } catch (_) {
    // Same: the cost record only.
  }
}

/**
 * SQS Coaching Worker Class
 * Processes coaching jobs from AWS SQS queue
 */
class SQSCoachingWorker {
  constructor(workerId) {
    this.workerId = workerId;
    this.activeJobs = new Map(); // Map of receiptHandle -> Promise
    // Papers shutdown has stopped managing (handed back, or left to their visibility window), and
    // the subset whose message it handed back. See _handBackPapers.
    this.detachedHandles = new Set();
    this.releasedHandles = new Set();
    // bd-3itk00: every message shutdown has handed back. Its job's visibility heartbeat must not
    // hide it again from the replica that is meant to pick it up.
    this.handedBackHandles = new Set();
    this.isShuttingDown = false;
    this.isRunning = false;
    this.stats = {
      jobsProcessed: 0,
      jobsSucceeded: 0,
      jobsFailed: 0,
      messagesDeleted: 0,
      messagesRequeued: 0,
      startTime: new Date(),
      lastJobTime: null
    };
  }

  /**
   * Start the worker main loop
   */
  async start() {
    logToFile(`🚀 SQS Coaching Worker ${this.workerId} starting`, {
      concurrency: CONCURRENCY_PER_WORKER,
      pollInterval: POLL_INTERVAL_MS,
      pid: process.pid,
      hostname: os.hostname(),
      replicaId: REPLICA_ID  // Issue #43 Phase 2: Track parallel worker replicas
    });

    // bd-8sr958: is the damaged-recording repair engine (node-av in a child process) usable on THIS deploy? Logged once.
    require('../shared/services/coaching/recording-repair').probeEngine()
      .then((r) => require('../shared/utils/structured-logger').logEvent('recording.engine', r))
      .catch(() => {});

    this.isRunning = true;

    // The quiz queue polls in its own loop beside main/video (see _quizOwnLoop).
    const quizLoop = SQSCoachingWorker._quizOwnLoop() ? this.runQuizLoop() : null;

    // Main processing loop
    while (!this.isShuttingDown) {
      try {
        // Only fetch new jobs if we have capacity. With its own loop the quiz
        // queue brings its own budget, so its jobs do not use these slots.
        const availableSlots = CONCURRENCY_PER_WORKER
          - (quizLoop ? this._activeCount((m) => m.sourceQueue !== 'quiz') : this.activeJobs.size);

        if (availableSlots > 0) {
          await this.processNextBatch(availableSlots);
        } else {
          logToFile('Worker at max capacity, waiting...', {
            workerId: this.workerId,
            activeJobs: this.activeJobs.size,
            maxConcurrency: CONCURRENCY_PER_WORKER
          });
        }

        // Small delay between batches
        await this.sleep(POLL_INTERVAL_MS);

      } catch (error) {
        logToFile('❌ Error in worker main loop', {
          workerId: this.workerId,
          error: error.message,
          stack: error.stack
        });

        // Don't backoff here - SQS long polling handles this
        await this.sleep(1000);
      }
    }

    if (quizLoop) await quizLoop;

    // Wait for active jobs to complete during shutdown
    await this.waitForActiveJobs();

    logToFile(`✅ SQS Worker ${this.workerId} stopped gracefully`, {
      stats: this.stats
    });

    this.isRunning = false;
  }

  /**
   * bd-2240 (ported from main-bot bd-1372): resolve which queues this replica
   * should poll. Reads WORKER_QUEUES on every call (cheap; no caching) so tests
   * can flip env without resetModules between assertions.
   *
   * Empty / unset → all queues, which is exactly the behaviour NIETE had before
   * this change. So deploying this alone changes nothing; the split only starts
   * when WORKER_QUEUES is set on a service.
   */
  static _enabledQueues() {
    const raw = (process.env.WORKER_QUEUES || '').trim();
    if (!raw) return new Set(['main', 'video', 'quiz']);
    const parsed = raw.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    return parsed.length ? new Set(parsed) : new Set(['main', 'video', 'quiz']);
  }

  /**
   * Does the quiz queue get its own poll loop on this replica?
   *
   * Only when the replica polls quiz AND another queue. In the combined poll the
   * quiz queue had one slot and waited on Promise.all with the main queue's
   * 20-second long poll, so with `main` idle a replica took one quiz message per
   * ~20 s — production's flat ~1,800/h ceiling across 10 replicas — and every quiz
   * job sat received-but-unstarted until the main poll returned. A quiz-only
   * replica already gives the quiz queue the whole budget and keeps the one loop.
   *
   * QUIZ_QUEUE_OWN_LOOP=off (false/0/no) restores the combined poll exactly.
   * Read at call time.
   */
  static _quizOwnLoop() {
    const raw = String(process.env.QUIZ_QUEUE_OWN_LOOP || '').trim().toLowerCase();
    if (raw === 'false' || raw === '0' || raw === 'off' || raw === 'no') return false;
    const enabled = SQSCoachingWorker._enabledQueues();
    if (!enabled.has('quiz') || !SQSCoachingWorker._hasDedicatedQueue('quiz')) return false;
    return enabled.has('main') || (enabled.has('video') && SQSCoachingWorker._hasDedicatedQueue('video'));
  }

  /**
   * Does the queue DRIVER have a dedicated `video` / `quiz` queue to poll? SQS has one
   * only when its URL is configured; BullMQ always has all three named queues (one
   * Redis). Gating on the SQS URL alone left the quiz queue unpolled under
   * QUEUE_DRIVER=bullmq while the bot kept enqueuing onto it — every quiz sat
   * "generating" for ever in the local mock lane (bd-p99wn, the twin of bd-2aetj).
   */
  static _hasDedicatedQueue(kind) {
    const driver = String(process.env.QUEUE_DRIVER || 'sqs').toLowerCase();   // read exactly as queue/index.js reads it
    if (driver === 'bullmq') {
      if (!process.env.REDIS_URL && !SQSCoachingWorker._warnedNoRedis) {   // once: a BullMQ worker with no Redis would otherwise poll nothing, silently, for ever
        SQSCoachingWorker._warnedNoRedis = true;
        logToFile('❌ QUEUE_DRIVER=bullmq but REDIS_URL is unset — no queue can be polled', { kind }, 'error');
      }
      return !!process.env.REDIS_URL;
    }
    return kind === 'quiz' ? !!process.env.SQS_QUIZ_QUEUE_URL : !!process.env.SQS_VIDEO_QUEUE_URL;
  }

  /**
   * Slots the quiz loop may hold at once, per replica (QUIZ_QUEUE_CONCURRENCY,
   * default 6). Most quiz jobs are a re-queue that finishes in milliseconds; a
   * generate holds a slot ~35-80 s and renders at most 3 pages at a time.
   */
  static _quizConcurrency() {
    const n = parseInt(process.env.QUIZ_QUEUE_CONCURRENCY, 10);
    return Number.isFinite(n) && n > 0 ? n : 6;
  }

  /** How many in-flight jobs match `pred(meta)`. */
  _activeCount(pred) {
    let n = 0;
    for (const meta of this.activeJobs.values()) if (pred(meta || {})) n += 1;
    return n;
  }

  /**
   * The quiz queue's own loop: long-poll ONLY the quiz queue for as many
   * messages as there are free quiz slots, and start each job the moment the
   * poll returns. Runs until shutdown, beside the main loop in start().
   */
  async runQuizLoop() {
    const limit = SQSCoachingWorker._quizConcurrency();
    logToFile('Quiz queue poll loop started', { workerId: this.workerId, quizConcurrency: limit });
    while (!this.isShuttingDown) {
      try {
        const free = limit - this._activeCount((m) => m.sourceQueue === 'quiz');
        if (free > 0) {
          const jobs = await SQSQueueService.receiveQuizJobs(Math.min(free, 10));
          (jobs || []).forEach((job) => { job.sourceQueue = 'quiz'; });
          if (this.isShuttingDown && jobs && jobs.length) {
            await this._handBackUnstarted(jobs);
            break;
          }
          for (const job of jobs || []) {
            this.processJob(job);
          }
        }
        await this.sleep(POLL_INTERVAL_MS);
      } catch (error) {
        logToFile('❌ Error in quiz queue poll loop', { workerId: this.workerId, error: error.message }, 'error');
        await this.sleep(1000);
      }
    }
  }

  /**
   * What WORKER_QUEUES resolved to on this boot, for the startup log.
   *
   * Two services run this same file — both poll `main` (lp612_author has no dedicated queue; it
   * rides `main`, see queueJob() in lp612-serving.service.js) and can carry two different
   * LP612_AUTHOR_TIMEOUT_MS / LP612_AUTHOR_ROUNDS values, silently, for as long as nobody
   * happens to look. This does not decide correctness — several services legitimately CAN all
   * poll `main` — it only makes the choice visible in the boot log instead of invisible.
   */
  static _workerQueuesBootStatus() {
    const raw = (process.env.WORKER_QUEUES || '').trim();
    return {
      raw: raw || null,
      enabled: [...SQSCoachingWorker._enabledQueues()],
      isDefaulted: !raw,
    };
  }

  /**
   * Process a batch of jobs from SQS
   * Uses long polling for efficiency
   * Polls only the queues this replica is configured to handle (WORKER_QUEUES).
   */
  async processNextBatch(maxMessages) {
    try {
      // bd-2240: WORKER_QUEUES lets each service poll a subset of queues, so a
      // 10-12 minute video job can be isolated onto its own worker instead of
      // occupying a slot that coaching jobs are queued behind. Default polls
      // everything — preserves prior NIETE behaviour.
      const enabled = SQSCoachingWorker._enabledQueues();
      const hasVideoQueue = SQSCoachingWorker._hasDedicatedQueue('video');
      const hasQuizQueue = SQSCoachingWorker._hasDedicatedQueue('quiz');
      const pollsMain = enabled.has('main');
      const pollsVideo = enabled.has('video') && hasVideoQueue;
      // A quiz queue with its own loop (runQuizLoop) is not polled here.
      const pollsQuiz = enabled.has('quiz') && hasQuizQueue && !SQSCoachingWorker._quizOwnLoop();

      // Slot allocation. If main is enabled it gets the bulk; dedicated queues
      // get 1 slot each. If main is NOT enabled (e.g. a video-only worker), the
      // whole slot budget goes to the queue(s) that are.
      const dedicated = (pollsVideo ? 1 : 0) + (pollsQuiz ? 1 : 0);
      const mainQueueSlots = pollsMain ? Math.max(1, maxMessages - dedicated) : 0;
      const videoSlots = pollsVideo ? (pollsMain || pollsQuiz ? 1 : maxMessages) : 0;
      const quizSlots = pollsQuiz ? (pollsMain || pollsVideo ? 1 : maxMessages) : 0;

      // Poll queues in parallel
      const pollPromises = [];
      if (pollsMain) pollPromises.push(SQSQueueService.receiveJobs(mainQueueSlots));
      if (pollsVideo) pollPromises.push(SQSQueueService.receiveVideoJobs(videoSlots));
      if (pollsQuiz) pollPromises.push(SQSQueueService.receiveQuizJobs(quizSlots));

      if (pollPromises.length === 0) return; // misconfigured — skip this tick

      const results = await Promise.all(pollPromises);
      let idx = 0;
      const mainJobs = pollsMain ? (results[idx++] || []) : [];
      const videoJobs = pollsVideo ? (results[idx++] || []) : [];
      const quizJobs = pollsQuiz ? (results[idx++] || []) : [];

      // Mark jobs with their source queue for proper completion
      mainJobs.forEach(job => { job.sourceQueue = 'main'; });
      videoJobs.forEach(job => { job.sourceQueue = 'video'; });
      quizJobs.forEach(job => { job.sourceQueue = 'quiz'; });

      const allJobs = [...mainJobs, ...videoJobs, ...quizJobs];

      if (allJobs.length === 0) {
        // No jobs available (normal - SQS long polling will wait)
        return;
      }

      // bd-3itk00: SIGTERM landed while this long poll was open (it waits up to 20 s). A replica that
      // is going away starts nothing new: the messages go straight back for a replica that is not.
      if (this.isShuttingDown) {
        await this._handBackUnstarted(allJobs);
        return;
      }

      logToFile('📥 Received batch from SQS', {
        workerId: this.workerId,
        batchSize: allJobs.length,
        mainQueueJobs: mainJobs.length,
        videoQueueJobs: videoJobs.length,
        quizQueueJobs: quizJobs.length,
        jobTypes: allJobs.map(j => j.body.jobType),
        // bd-2240: enabledQueues is the field that makes a PARTIAL rollout
        // visible — if replicas disagree here, the env change only reached some
        // of them. Summarise by this value before trusting a split is in effect.
        enabledQueues: [...enabled],
        usingDedicatedVideoQueue: pollsVideo,
        usingDedicatedQuizQueue: pollsQuiz
      });

      // Process each job concurrently
      for (const job of allJobs) {
        this.processJob(job);
      }

    } catch (error) {
      logToFile('❌ Error processing batch', {
        workerId: this.workerId,
        error: error.message
      });
    }
  }

  /**
   * Process a single job
   * Non-blocking - runs in background
   */
  processJob(job) {
    const { receiptHandle, body, sourceQueue } = job;
    const { sessionId, jobType, payload, correlationId: incomingCorrelationId } = body;

    // bd-qyi45h.17: a long poll that was in flight when SIGTERM arrived can still return a job.
    // Shutdown has already handed its papers back by then and will not see this one, so starting it
    // would leave its row `generating` behind a dying process. Nothing has run yet: hand it straight
    // back for a live worker.
    if (this.isShuttingDown) {
      const queue = sourceQueue || 'main';
      logToFile('Job claimed after shutdown began; handing it back unstarted', { workerId: this.workerId, jobType, sourceQueue: queue });
      this._giveBack(receiptHandle, { sourceQueue: queue, jobType, body }).catch((err) => logToFile(
        '⚠️ Could not hand back a job claimed after shutdown began', { workerId: this.workerId, jobType, error: err.message },
      ));
      return;
    }

    // Use correlation ID from message or generate new one
    const correlationId = incomingCorrelationId || generateCorrelationId();
    // bd-b0qwk: the user the job was queued for (the envelope's userId; a payload.userId / user_id on
    // envelopes queued before it existed), so the job's model spend names its user. Anything that is
    // not a users.id is dropped by runWithCorrelation, so a phone in a payload never reaches the logs.
    const requester = body.userId || (payload && (payload.userId || payload.user_id));
    // bd-oakmee.11.1: a coaching-session job is charged to its session's owner, named inside the job
    // once the row is read; every other job to the user its envelope names.
    const sessionOwned = COACHING_SESSION_JOBS.has(jobType) && !!sessionId;

    logToFile('📋 Job claimed from SQS', {
      workerId: this.workerId,
      replicaId: REPLICA_ID,
      messageId: job.messageId,
      sessionId,
      jobType,
      correlationId,
      sourceQueue: sourceQueue || 'main'
    });

    // Create job promise wrapped with correlation context
    // All logs within the job will automatically include correlationId
    const jobPromise = runWithCorrelation(correlationId, async () => {
      if (sessionOwned) await nameSessionOwner(sessionId, requester);
      return this.executeJob(sessionId, jobType, payload, receiptHandle, sourceQueue, body,
        { messageId: job.messageId, receiveCount: job.receiveCount })
        .then(async () => {
          // Handed back at shutdown: the message may already be another worker's. Deleting it
          // here would take the paper away from the run that now owns it.
          if (this.releasedHandles.has(receiptHandle)) {
            logToFile('Job finished after its message was handed back; leaving the message alone', {
              workerId: this.workerId, sessionId, jobType,
            });
            return;
          }
          // Job succeeded - delete from queue using correct completion method
          if (sourceQueue === 'video') {
            await SQSQueueService.completeVideoJob(receiptHandle);
          } else if (sourceQueue === 'quiz') {
            await SQSQueueService.completeQuizJob(receiptHandle);
          } else {
            await SQSQueueService.completeJob(receiptHandle);
          }
          this.stats.jobsSucceeded++;
          this.stats.messagesDeleted++;

          logToFile('✅ Job completed and removed from queue', {
            workerId: this.workerId,
            replicaId: REPLICA_ID,
            sessionId,
            jobType,
            sourceQueue: sourceQueue || 'main'
          });
        })
        .catch(async (error) => {
          // bd-3itk00: the job says it was cut off (a dropped connection, or this replica shutting
          // down) and left the row as it was. Put the message straight back for another replica
          // instead of failing it; the job decided this only while the queue has attempts left.
          if (error && error.retryable) {
            await this._handBackForRetry(job, error);
            return;
          }
          // Job failed
          await this.handleJobFailure(job, error);
          this.stats.jobsFailed++;

          logToFile('❌ Job failed', {
            workerId: this.workerId,
            replicaId: REPLICA_ID,
            sessionId,
            jobType,
            error: error.message
          });

          // bd-brblff: the job says another delivery cannot succeed (e.g. a recording no transcriber can
          // decode). Remove the message now rather than leave it for SQS to run again at the end of its
          // visibility window: same bytes, same paid failure, and the teacher told again each time.
          if (error && error.permanent) {
            await this._removePermanentFailure(job, error);
          }
        })
        .finally(() => {
          // Remove from active jobs
          this.activeJobs.delete(receiptHandle);
          this.stats.lastJobTime = new Date();
        });
    }, sessionOwned ? {} : { userId: requester });

    // Add to active jobs.
    // bd-yd2kb: store sourceQueue alongside the promise so graceful shutdown can
    // release the exact message (right queue) back to SQS on a deploy.
    // bd-oak77.11: and jobType, because the drain has to tell the classes APART. A 40-second
    // transcription and a 7-minute lesson cannot share one deadline: 30s is right for the first and
    // an order of magnitude short of the second, while a blanket 10-minute drain would make every
    // coaching deploy ten minutes slower for nothing. Without this field the drain has no way to
    // know which it is holding.
    // A paper also carries its requestId, the only way shutdown can find its row to hand it back.
    this.activeJobs.set(receiptHandle, {
      promise: jobPromise, sourceQueue, jobType,
      // bd-upejat.211: and its body, so a hand-back can send it out again as a fresh message.
      ...(jobType === 'assessment_generate' ? { requestId: payload && payload.requestId, body } : {}),
    });
    this.stats.jobsProcessed++;
  }

  /**
   * Execute a job based on its type
   * @param {string} sessionId - Session or request ID
   * @param {string} jobType - Type of job
   * @param {object} payload - Job payload
   * @param {string} receiptHandle - SQS receipt handle
   * @param {string} sourceQueue - Source queue ('main' or 'video')
   * @param {object} body - the message envelope
   * @param {{messageId?: string, receiveCount?: number}} meta - which delivery of which message this is
   */
  async executeJob(sessionId, jobType, payload, receiptHandle, sourceQueue = 'main', body = null, meta = {}) {
    logToFile(`🔄 Executing ${jobType} job`, {
      workerId: this.workerId,
      sessionId,
      jobType,
      sourceQueue
    });

    switch (jobType) {
      case 'transcription':
        // This extension used to be gated on `payload.duration > 600`, which NO
        // producer sets — all five callers queue `{ from, audioId }` only — so the
        // branch never ran and every transcription lived on the queue's bare 900s
        // window. Measured over the nine days to 15 Sep: 28 transcription jobs
        // were redelivered in the 880-990s band, each one replaying
        // "Step 1/5: Transcribing" and, past 15,000 characters, "Long Lesson
        // Detected" — 12 teachers were told that twice.
        //
        // A classroom recording is >= 15 minutes by definition (the classroom
        // audio threshold is what routed it to this job in the first place), so
        // the condition never had anything to decide: extend unconditionally and
        // heartbeat for the tail.
        await SQSQueueService.extendJobTimeout(receiptHandle, 1200); // 20 min
        await withVisibilityHeartbeat(receiptHandle, sessionId, 'transcription',
          () => CoachingService.processTranscription(sessionId, payload),
          { isReleased: () => this.handedBackHandles.has(receiptHandle) });
        break;

      case 'analysis':
        // The only long-running job in this switch with no extension at all,
        // while its twelve siblings all have one. p50 is ~2 min but the tail is
        // long: photo vision, prior-session compression, and an 11k-output-token
        // model call. 230 sessions ran analysis more than once in the nine days
        // to 15 Sep, 158 of those gaps inside the 880-990s band — the teacher
        // stalls on "Step 2/5", sees the earlier steps again when the second
        // worker restarts from zero, and we pay for the analysis twice.
        await SQSQueueService.extendJobTimeout(receiptHandle, 900); // 15 min
        // bd-3itk00: the message id lets a later run of the SAME message find the analysis this one
        // saved (no second model call); the receive count tells a cut-off run whether attempts remain.
        await withVisibilityHeartbeat(receiptHandle, sessionId, 'analysis',
          () => CoachingService.processAnalysis(sessionId, payload,
            { messageId: meta && meta.messageId, receiveCount: meta && meta.receiveCount }),
          { isReleased: () => this.handedBackHandles.has(receiptHandle) });
        break;

      case 'observe_debrief':
        // FEAT-102: observer debrief recording — transcription can run 10-30 min.
        if (typeof SQSQueueService.extendJobTimeout === 'function') {
          await SQSQueueService.extendJobTimeout(receiptHandle, 1200);
        }
        await require('../shared/services/observe/observe-debrief.service')
          .processDebriefRecording(sessionId, payload);
        break;

      case 'observe_teacher_report':
        // FEAT-102: combined FICO report render (Playwright + LLM) / delivery.
        if (typeof SQSQueueService.extendJobTimeout === 'function') {
          await SQSQueueService.extendJobTimeout(receiptHandle, 600);
        }
        await require('../shared/services/observe/observe-send.service')
          .processTeacherReport(sessionId, payload);
        break;

      case 'lesson_plan_extraction':
        await LessonPlanExtractionWorker.process({
          coachingSessionId: sessionId,
          ...payload
        });
        break;

      case 'lesson_plan_generation':
        // Lesson plan generation via Gamma API (can take 1-3 minutes)
        await SQSQueueService.extendJobTimeout(receiptHandle, 600); // 10 min
        await LessonPlanGenerationWorker.process(payload);
        break;

      case 'report_generation':
        // Report generation can be slow (Gamma API + voice generation)
        // This step includes: enhancing analysis, generating PDF/Gamma report,
        // creating voice debrief, and sending all results to user
        await SQSQueueService.extendJobTimeout(receiptHandle, 1200); // 20 min
        await CoachingService.generateReport(sessionId, payload);
        break;

      case 'video_generation':
        // Video generation takes 10-12 minutes
        // Pipeline: Script → TTS → Images → Videos → Assembly
        // Use correct queue for timeout extension
        if (sourceQueue === 'video') {
          await SQSQueueService.extendVideoJobTimeout(receiptHandle, 900); // 15 min
        } else {
          await SQSQueueService.extendJobTimeout(receiptHandle, 900); // 15 min
        }
        await VideoGenerationWorker.process(payload);
        break;

      case 'exam_grading':
        // Exam grading with OCR + GPT (can take 5-10 minutes)
        await SQSQueueService.extendJobTimeout(receiptHandle, 720); // 12 min
        await ExamGradingWorker.process(payload);
        break;

      case 'homework_bundle_generation': {
        // One job = one (grade × subject) group: R2 fetch + pdf-lib merge +
        // WhatsApp document send. 5-min extension covers a 12-chapter bundle.
        await SQSQueueService.extendJobTimeout(receiptHandle, 300);
        const HomeworkBundleWorker = require('./homework-bundle.worker');
        await HomeworkBundleWorker.process(payload);
        break;
      }

      case 'assessment_generate': {
        // Load the chapter, write the questions, render the paper, and — if the
        // payload's `deliver` says so — send it. ONE job type for both
        // surfaces: the WhatsApp Flow queues deliver:'whatsapp' and the portal
        // queues deliver:'none', so there is no second queue, no second
        // consumer, and nothing here to keep in step with them.
        //
        // A fixed five-minute window was a bet a long paper could lose (two
        // attempts at the model's timeout, an empty-reply retry, two renders), and
        // a lost bet handed the same paper to a second worker mid-write. It now
        // runs under the heartbeat, for as long as it actually runs. The up-front
        // window is the heartbeat's own size, so a worker killed in its first
        // minute hands the job back only once the paper's row reads as stale and
        // the next delivery can take it over.
        //
        // The row gets its own heartbeat. A redelivery takes a `generating` row
        // over after PAPER_STALE_MS (180 s) of silence, and the generator alone
        // can be silent far longer than that while it waits on the model, so the
        // worker touches the row every minute for as long as the run is alive.
        // Both heartbeats stop the moment shutdown hands the paper back.
        await SQSQueueService.extendJobTimeout(receiptHandle, HEARTBEAT_EXTEND_SECONDS);
        const AssessmentOrchestrator = require('../shared/services/assessment/assessment-orchestrator.service');
        const requestId = payload && payload.requestId;
        const isReleased = () => this.releasedHandles.has(receiptHandle);
        const rowHeartbeat = startVisibilityHeartbeat({
          extend: () => (isReleased() ? undefined : AssessmentOrchestrator.touchGeneratingPaper(requestId)),
          intervalMs: HEARTBEAT_INTERVAL_MS,
          ceilingMs: HEARTBEAT_CEILING_MS,
          onExtendError: (err) => logToFile('paper row heartbeat: touch failed, continuing', {
            sessionId, jobType, error: err.message,
          }),
        });
        try {
          await withVisibilityHeartbeat(receiptHandle, requestId, 'assessment_generate',
            () => AssessmentOrchestrator.process(payload), { isReleased });
        } finally {
          rowHeartbeat.stop();
        }
        break;
      }

      case 'lp612_author':
      case 'gb_lp_author': // bd-rj6w0n.14.16.12: a GB runtime lesson runs the same author, so the same heartbeat
      case 'lp612_own': { // bd-snkn32: a teacher's Make-my-own fork can wait ~12 min for the shared plan, so the same heartbeat
        // Write a 6-12 lesson plan that has never been asked for
        // before, render it, cache it in R2 and send it.
        //
        // The longest job on this worker. The author call alone is 1-2.5 min and
        // the revision ladder can triple that; the measured worst case end to
        // end is around 10 minutes. The comment used to stop there and rely on
        // ONE 900s extension to outlast the whole job — it didn't.
        //
        // bd-awqt3: LP612_AUTHOR_TIMEOUT_MS (lp612-author.worker.js's own hard
        // stop) only bounds authoring + the final render inside that worker's
        // withTimeout(). Everything after — the PDF read, both R2 uploads, the
        // DB writes and the per-waiter WhatsApp delivery loop — runs AFTER that
        // timeout resolves and is unbounded. Add staging running that timeout at
        // up to 840s on one worker vs 720s on another and a single 900s
        // extension can leave as little as 60s of margin for an unbounded tail.
        // A load test measured jobs running past 936s — 36s past this window —
        // at which point the message goes visible again, a second worker claims
        // the same lesson, and duplicate authoring doubles the load exactly when
        // contention is already why the first run was slow.
        //
        // The fix is structural rather than a bigger number: a heartbeat
        // (shared/utils/sqs-visibility-heartbeat.js) re-extends visibility every
        // ~60s for as long as this job is ACTUALLY running — however long that
        // is — and stops the instant it settles, success or failure, via the
        // finally below. It is bounded by an absolute ceiling (2x the job's own
        // hard timeout) so a genuinely hung job still becomes visible again
        // eventually instead of being kept alive forever.
        await SQSQueueService.extendJobTimeout(receiptHandle, 900);
        const heartbeat = startVisibilityHeartbeat({
          extend: (seconds) => SQSQueueService.extendJobTimeout(receiptHandle, seconds),
          intervalMs: 60 * 1000,
          extendSeconds: 900,
          ceilingMs: heartbeatCeilingMs(), // bd-w36m5: shared with the reaper, see lp612-flags.js
          // No correlationId here: it's not a parameter of executeJob(), and logToFile already
          // pulls the current one from AsyncLocalStorage (set by runWithCorrelation in
          // processJob(), which wraps this whole call) — see shared/utils/logger.js.
          onExtendError: (err) => logToFile(`${jobType} heartbeat: extend failed, continuing`, {
            sessionId, error: err.message,
          }),
          onCeilingReached: () => logToFile(`${jobType} heartbeat: ceiling reached, no longer extending`, {
            sessionId,
          }),
        });
        try {
          const AuthorWorker = jobType === 'gb_lp_author'
            ? require('./gb-lp-author.worker')
            : jobType === 'lp612_own'
              ? require('./lp612-own.worker')
              : require('./lp612-author.worker');
          await AuthorWorker.process(payload);
        } finally {
          heartbeat.stop();
        }
        break;
      }

      // Quiz jobs (v2 envelope with body.groupId). Producers enqueue via
      // SQSQueueService.queueJob(); each handler in quiz-job-handler does a
      // cancel-flag check, an optional cascade re-queue (quiz_report/quiz_expire),
      // then the work. Returns { ok } or { skipped } — either way we ack.
      case 'quiz_report': {
        // PDF render + R2 upload + WhatsApp send (up to ~10 min worst case).
        if (sourceQueue === 'quiz') {
          await SQSQueueService.extendQuizJobTimeout(receiptHandle, 600);
        } else {
          await SQSQueueService.extendJobTimeout(receiptHandle, 600);
        }
        const QuizJobHandler = require('./quiz-job-handler');
        await QuizJobHandler.handleQuizReport(this._buildQuizBody(body));
        break;
      }
      // A web quiz's read-aloud clips (question, options, why, wrong-option feedback), recorded
      // when the teacher is handed the web link and when the page is opened. Re-reads the quiz
      // and skips one already recorded, so a redelivery is harmless.
      case 'quiz_web_audio': {
        const jobPayload = (body && body.payload) ? body.payload : (payload || {});
        // A teacher's quiz generation shares these quiz slots: at most WEB_AUDIO_SLOTS clip jobs
        // run at once on a replica; one more comes back in a minute instead of taking a slot.
        let others = 0;
        for (const [rh, m] of this.activeJobs) if (rh !== receiptHandle && m && m.jobType === 'quiz_web_audio') others += 1;
        if (others >= WEB_AUDIO_SLOTS) {
          await SQSQueueService.queueJob(jobPayload.quizId || sessionId, 'quiz_web_audio', jobPayload, {
            delaySeconds: 60, deduplicationId: `${jobPayload.quizId || sessionId}-quiz_web_audio-later-${Date.now()}`,
          });
          break;
        }
        if (sourceQueue === 'quiz') await SQSQueueService.extendQuizJobTimeout(receiptHandle, 600);
        else await SQSQueueService.extendJobTimeout(receiptHandle, 600);
        await require('../shared/services/quiz/web-quiz-publish.service').runQuizAudioJob(jobPayload);
        break;
      }
      case 'quiz_expire': {
        const QuizJobHandler = require('./quiz-job-handler');
        await QuizJobHandler.handleQuizExpire(this._buildQuizBody(body));
        break;
      }
      case 'quiz_nudge': {
        const QuizJobHandler = require('./quiz-job-handler');
        await QuizJobHandler.handleQuizNudge(this._buildQuizBody(body));
        break;
      }
      case 'quiz_reminder': {
        const QuizJobHandler = require('./quiz-job-handler');
        await QuizJobHandler.handleQuizReminder(this._buildQuizBody(body));
        break;
      }

      // bd-2482 (NIETE port of PK bd-2317/2334): the class report for a
      // SHARED video quiz. A distinct jobType from 'quiz_report' on purpose —
      // sharing a dedup key with the parent quiz report would let one
      // silently swallow the other. Keyed on the share code, not the quiz.
      // The legacy 'video_quiz_report' name is also consumed so messages
      // already in flight at deploy time still land.
      case 'quiz_video_report':
      case 'video_quiz_report': {
        const VideoQuizReport = require('../shared/services/quiz/video-quiz-report.service');
        const jobPayload = (body && body.payload) ? body.payload : (payload || {});
        const shareCodeId = jobPayload.shareCodeId || body.referenceId || body.groupId;
        const targetAt = jobPayload.targetAt ? new Date(jobPayload.targetAt) : null;
        if (targetAt && targetAt > new Date()) {
          const wait = Math.min(900, Math.max(60,
            Math.floor((targetAt - Date.now()) / 1000)));
          await SQSQueueService.queueJob(shareCodeId, 'quiz_video_report',
            { shareCodeId, targetAt: jobPayload.targetAt }, {
              delaySeconds: wait,
              deduplicationId: `${shareCodeId}-quiz_video_report-${Date.now()}`,
            });
          break;
        }
        // bd-safqef.2: a child who answered every question but never reached the score is finished first, so the
        // report counts them instead of showing them as not having played. Never throws. Called here, not inside
        // generate, so the report service never requires the web quiz service (no require cycle).
        await require('../shared/services/quiz/web-quiz-answered-finish').finishAnsweredFor(shareCodeId);
        await VideoQuizReport.generate(shareCodeId, { reason: 'scheduled' });
        break;
      }

      // Transcript quiz (the post-coaching quiz written from the lesson
      // recording). Three job types on the quiz queue; each handler re-reads
      // the quizzes row and is a no-op when its step already happened, so an
      // at-least-once redelivery is harmless.
      case 'quiz_offer': {
        if (sourceQueue === 'quiz') {
          await SQSQueueService.extendQuizJobTimeout(receiptHandle, 300);
        } else {
          await SQSQueueService.extendJobTimeout(receiptHandle, 300);
        }
        const TranscriptQuizOffer = require('../shared/services/quiz/transcript-quiz-offer.service');
        const p = (body && body.payload) ? body.payload : (payload || {});
        await TranscriptQuizOffer.processOffer(p.coachingSessionId || body.groupId, p);
        break;
      }
      case 'quiz_generate': {
        // Two model calls + a PDF render + three sends: give it room.
        if (sourceQueue === 'quiz') {
          await SQSQueueService.extendQuizJobTimeout(receiptHandle, 600);
        } else {
          await SQSQueueService.extendJobTimeout(receiptHandle, 600);
        }
        const TranscriptQuizGenerate = require('../shared/services/quiz/transcript-quiz-generate.service');
        const p = (body && body.payload) ? body.payload : (payload || {});
        await TranscriptQuizGenerate.process(p.quizId || body.groupId, p);
        break;
      }
      // bd-2yyry.8 — the videos offer for a child who never answered the
      // friend invite. The handler re-reads the invite key and is a no-op when
      // the invite was answered meanwhile, so redelivery is harmless.
      case 'quiz_child_videos_offer': {
        const Invite = require('../shared/services/quiz/video-quiz-invite.service');
        const p = (body && body.payload) ? body.payload : (payload || {});
        if (p.phone) await Invite.offerVideosIfUnanswered(p.phone);
        break;
      }

      case 'quiz_nudge_teacher': {
        const p = (body && body.payload) ? body.payload : (payload || {});
        const quizId = p.quizId || body.groupId;
        const TranscriptQuizNudge = require('../shared/services/quiz/transcript-quiz-nudge.service');
        // Two reasons to wait: the target has not arrived, or it has but the
        // hour is one we do not message teachers in. The second also catches
        // jobs queued before the quiet-hours rule existed.
        const decision = TranscriptQuizNudge.nudgeDispatch({ targetAt: p.targetAt });
        if (decision.action === 'requeue') {
          await SQSQueueService.queueJob(quizId, 'quiz_nudge_teacher',
            { quizId, targetAt: decision.targetAt }, {
              delaySeconds: decision.delaySeconds,
              deduplicationId: `${quizId}-quiz_nudge_teacher-${Date.now()}`,
            });
          break;
        }
        await TranscriptQuizNudge.process(quizId);
        break;
      }

      default:
        throw new Error(`Unknown job type: ${jobType}`);
    }
  }

  /**
   * Build the body shape quiz-job-handler expects from either envelope.
   * v2.0 messages have body.groupId; v1.0 (legacy coaching/video) have
   * sessionId / videoRequestId. Aliasing here lets quiz job-types ride the
   * same worker without touching existing producers.
   */
  _buildQuizBody(body) {
    const b = body || {};
    return {
      groupId: b.groupId || b.sessionId || b.videoRequestId,
      payload: b.payload || {}
    };
  }

  /**
   * Handle job failure
   * SQS will automatically retry up to 3 times, then move to DLQ
   */
  async handleJobFailure(job, error) {
    const { receiptHandle, body } = job;
    const { sessionId, jobType } = body;

    try {
      logToFile('Handling job failure', {
        workerId: this.workerId,
        messageId: job.messageId,
        sessionId,
        jobType,
        error: error.message
      });

      // Skip DB update for lesson_plan_generation - it handles its own error state
      if (jobType === 'lesson_plan_generation') {
        logToFile('Lesson plan generation failure handled by worker', { sessionId });
        return;
      }

      // FEAT-102: an observe job failure must NOT corrupt the completed
      // observation row — a debrief/report-send failure never marks the
      // coaching session 'failed' (the observation itself already succeeded).
      if (jobType === 'observe_debrief' || jobType === 'observe_teacher_report') {
        logToFile('Observe job failure — session status untouched', { sessionId, jobType });
        return;
      }

      // Update coaching session with error
      const { error: updateError } = await supabase
        .from('coaching_sessions')
        .update({
          status: 'failed',
          error_message: error.message,
          error_stack: error.stack,
          updated_at: new Date().toISOString()
        })
        .eq('id', sessionId);

      if (updateError) {
        logToFile('Warning: Could not update session status', {
          sessionId,
          error: updateError.message
        });
      }

      // SQS will automatically retry the message (up to 3 times)
      // After 3 failures, it goes to DLQ
      // We can manually requeue for immediate retry if desired:

      // Option 1: Let SQS handle retry (recommended)
      // Do nothing - message visibility timeout will expire and it will be retried

      // Option 2: Manual requeue for immediate retry (not recommended)
      // await SQSQueueService.requeueJob(receiptHandle);
      // this.stats.messagesRequeued++;

      // For now, we let SQS handle it (Option 1)

    } catch (err) {
      logToFile('❌ Exception in handleJobFailure', {
        workerId: this.workerId,
        sessionId,
        error: err.message
      });
    }
  }

  /**
   * The job types whose work must be FINISHED rather than handed back on a deploy.
   *
   * bd-oak77.11. Membership is a statement about cost, not about importance: releasing one of these
   * mid-run buys nothing, because the render row is still `authoring`, so whichever replica claims
   * the redelivered message authors the same lesson again from round 0 — another ~$0.30-0.60 and
   * another 2.5-7 minutes on a teacher who is already waiting.
   *
   * A paper (`assessment_generate`) used to be here too. It is not any more: the drain only works
   * when the platform gives the process minutes, and on a deploy it gives seconds, so a "drained"
   * paper simply died with its message hidden for 900 s and its row reading as busy. A paper is
   * now handed back the moment SIGTERM arrives (_handBackPapers), and its row says so.
   */
  static LONG_JOB_TYPES = new Set(['lp612_author', 'gb_lp_author', 'lp612_own']);

  /**
   * How long shutdown keeps finishing a job of this type before handing it back; 0 = hand it back at
   * the 30 s coaching deadline, as always.
   *
   * bd-3itk00 adds `analysis`. Handing one back throws away whatever the model has already written:
   * the next replica calls the model again from zero (paid twice, ~2.5 more minutes for the teacher).
   * On 24 Nov a deploy did that to two analyses that were 0.1 s and ~2 s from done. Production and
   * staging give this service 660 s to drain, so finishing them costs only the old container's time.
   */
  static drainDeadlineMs(jobType) {
    if (SQSCoachingWorker.LONG_JOB_TYPES.has(jobType)) return lp612DrainTimeoutMs();
    if (jobType === 'analysis') return analysisDrainTimeoutMs();
    return 0;
  }

  /**
   * Hand every in-flight paper back at once: row to `queued` FIRST, then the message to
   * visibility 0, so the next worker takes it over straight away instead of ~15 minutes later.
   *
   * The order matters. A delivery that arrived between the two would read a fresh `generating`
   * row, skip it as another run's, and ack the paper's only message. For the same reason a paper
   * whose row could not be marked keeps its message hidden; it comes back when the window runs
   * out, by which time the row is stale and is taken over then (the old path, never worse).
   *
   * Either way shutdown stops managing the paper (detachedHandles): it neither waits on it nor
   * releases it later. Its run dies with the process.
   */
  async _handBackPapers() {
    const papers = [...this.activeJobs.entries()]
      .filter(([rh, m]) => m && m.jobType === 'assessment_generate' && !this.detachedHandles.has(rh));
    if (!papers.length) return;
    const AssessmentOrchestrator = require('../shared/services/assessment/assessment-orchestrator.service');
    const ready = [];
    for (const [receiptHandle, meta] of papers) {
      this.detachedHandles.add(receiptHandle);
      // Stop both heartbeats before the row changes, so neither can undo the hand-back.
      this.releasedHandles.add(receiptHandle);
      // eslint-disable-next-line no-await-in-loop
      const marked = await Promise.resolve()
        .then(() => AssessmentOrchestrator.releasePaperForTakeover(meta.requestId))
        .catch(() => false);
      if (marked) {
        ready.push([receiptHandle, meta]);
      } else {
        this.releasedHandles.delete(receiptHandle);
        logToFile('Paper row could not be handed back; leaving its message to the visibility window', {
          workerId: this.workerId, requestId: meta.requestId || null,
        });
      }
    }
    await this._releaseInFlight(ready, 'shutdown: paper handed back for immediate take-over');
  }

  /** In-flight jobs shutdown still manages: everything except the papers it has handed back. */
  _managedJobs() {
    return [...this.activeJobs.entries()].filter(([rh]) => !this.detachedHandles.has(rh));
  }

  _partitionInFlight() {
    const long = [];
    const short = [];
    for (const [receiptHandle, meta] of this._managedJobs()) {
      const bucket = SQSCoachingWorker.drainDeadlineMs(meta && meta.jobType) > 0 ? long : short;
      bucket.push([receiptHandle, meta]);
    }
    return { long, short };
  }

  /**
   * Release a set of in-flight messages back to their own queues (VisibilityTimeout: 0).
   *
   * bd-yd2kb (ports main-bot bd-1541): without this a message stays invisible for the full
   * per-queue visibility timeout (up to 20 min on coaching), so a deploy landing mid-analysis makes
   * the teacher wait ~20 min for her report (the 2026-05-11 main-bot incident). Per-call try/catch
   * is mandatory: one ReceiptHandleIsInvalid — a job that finished but had not hit `.finally` when
   * SIGTERM fired — must not abort the rest of the loop.
   */
  async _releaseInFlight(entries, reason) {
    if (!entries.length) return 0;
    for (const [receiptHandle] of entries) this.handedBackHandles.add(receiptHandle);
    logToFile(`⚠️ Releasing ${entries.length} in-flight message(s) back to SQS — ${reason}`, {
      workerId: this.workerId,
      inFlightCount: entries.length,
      reason,
      jobTypes: entries.map(([, m]) => (m && m.jobType) || 'unknown'),
    });
    const results = await Promise.allSettled(
      entries.map(async ([receiptHandle, meta]) => {
        try {
          await this._giveBack(receiptHandle, meta);
          logToFile('🔄 Released in-flight message on shutdown', {
            workerId: this.workerId,
            sourceQueue: meta && meta.sourceQueue,
            jobType: meta && meta.jobType,
          });
        } catch (err) {
          logToFile('⚠️ Failed to release in-flight message on shutdown (will fall back to visibility timeout)', {
            workerId: this.workerId,
            sourceQueue: meta && meta.sourceQueue,
            jobType: meta && meta.jobType,
            error: err.message,
          });
        }
      })
    );
    const released = results.filter((r) => r.status === 'fulfilled').length;
    logToFile(`✅ Shutdown release complete: ${released}/${entries.length} in-flight messages released back to SQS`, {
      workerId: this.workerId,
      reason,
    });
    return released;
  }

  /**
   * bd-upejat.211: give one message back to its queue. A paper goes out as a fresh copy (receive count
   * 0), because every visibility hand-back counts as a receive and a rolling deploy can hand one paper
   * back three times, which moves its only message to the DLQ (2 Dec 06:07Z). Anything else, or a
   * copy that could not be sent, is released by visibility as before.
   */
  async _giveBack(receiptHandle, meta) {
    const queue = (meta && meta.sourceQueue) || 'main';
    if (FreshHandback.wantsFresh(meta) && typeof SQSQueueService.handBackAsFresh === 'function') {
      try {
        await SQSQueueService.handBackAsFresh(receiptHandle, meta.body);
        return;
      } catch (err) {
        logToFile('⚠️ Fresh hand-back failed; releasing the message instead', {
          workerId: this.workerId, jobType: meta.jobType, error: err.message,
        });
      }
    }
    await SQSQueueService.releaseInFlightMessage(receiptHandle, queue);
  }

  /**
   * bd-3itk00: messages a long poll returned after SIGTERM. None of them was started, so each goes
   * straight back to its own queue for a replica that is not shutting down.
   */
  async _handBackUnstarted(jobs) {
    const entries = jobs.map((j) => [j.receiptHandle, { sourceQueue: j.sourceQueue || 'main', jobType: j.body && j.body.jobType, body: j.body }]);
    return this._releaseInFlight(entries, 'received after shutdown began: not started');
  }

  /**
   * bd-brblff: a job that failed with `error.permanent` (handleJobFailure has already recorded it). Its message is
   * deleted so SQS does not deliver it again. A message handed back at shutdown is left alone: it may be another
   * replica's now. A failed delete is logged and swallowed; the message then returns as before.
   */
  async _removePermanentFailure(job, error) {
    const { receiptHandle, body, sourceQueue } = job;
    const { sessionId, jobType } = body || {};
    if (this.releasedHandles.has(receiptHandle) || this.handedBackHandles.has(receiptHandle)) return;
    try {
      if (sourceQueue === 'video') {
        await SQSQueueService.completeVideoJob(receiptHandle);
      } else if (sourceQueue === 'quiz') {
        await SQSQueueService.completeQuizJob(receiptHandle);
      } else {
        await SQSQueueService.completeJob(receiptHandle);
      }
      this.stats.messagesDeleted++;
      logToFile('🛑 Job failed permanently — message removed, not delivered again', {
        workerId: this.workerId, replicaId: REPLICA_ID, messageId: job.messageId, sessionId, jobType,
        receiveCount: job.receiveCount || null, reason: error.permanentReason || null,
      });
    } catch (err) {
      logToFile('⚠️ Could not remove the permanently failed job; SQS will deliver it again', {
        workerId: this.workerId, messageId: job.messageId, sessionId, jobType, error: err.message,
      });
    }
  }

  /**
   * bd-3itk00: a job that was cut off (a dropped connection, or this replica shutting down) and said
   * so with `error.retryable`. Its row is untouched and the teacher was told nothing; the message goes
   * back now, so the next attempt starts in seconds rather than when the visibility window (up to
   * 15 minutes, heartbeat-extended) runs out. A failed release falls back to that window.
   */
  async _handBackForRetry(job, error) {
    const { receiptHandle, body, sourceQueue } = job;
    const { sessionId, jobType } = body || {};
    this.handedBackHandles.add(receiptHandle);
    try {
      await SQSQueueService.releaseInFlightMessage(receiptHandle, sourceQueue || 'main');
      this.stats.messagesRequeued++;
      logToFile('🔁 Job cut off — handed back to SQS for another attempt (not failed)', {
        workerId: this.workerId, replicaId: REPLICA_ID, messageId: job.messageId, sessionId, jobType,
        receiveCount: job.receiveCount || null, reason: error.retryReason || null, error: error.message,
      });
    } catch (err) {
      logToFile('⚠️ Could not hand the cut-off job back; it returns when its visibility window ends', {
        workerId: this.workerId, messageId: job.messageId, sessionId, jobType, error: err.message,
      });
    }
  }

  /**
   * Initiate graceful shutdown.
   *
   * TWO PHASES, because this worker runs two populations of job with wildly different durations
   * (bd-oak77.11, from the operator's requirement that "deploy should never kill in progress
   * authoring lesson plans").
   *
   *   Phase 1 — GRACEFUL_SHUTDOWN_TIMEOUT_MS (30s). Stop polling and wait for everything. Short
   *             jobs finish here and the deploy is exactly as fast as it is today.
   *   Phase 2 — whatever is left is split. Everything that is NOT a long job is released back to
   *             SQS immediately, which is today's behaviour and right for it. The long jobs are
   *             WAITED ON for a further drainDeadlineMs(jobType) — lp612DrainTimeoutMs() (10 min
   *             default) for a lesson, analysisDrainTimeoutMs() (8 min) for an analysis (bd-3itk00) —
   *             during which the per-job visibility heartbeat is still running inside the job promise
   *             and keeps the message invisible, so nothing else can claim it while we finish it.
   *   Phase 3 — a long job still in flight at its deadline has its message released too, so
   *             if we do run out of time the handover is at least immediate rather than waiting out
   *             the remaining visibility window.
   *
   * Polling stops at SIGTERM: a long poll already open when it lands hands whatever it returns
   * straight back (bd-3itk00), so a replica that is going away starts nothing new.
   *
   * NOTE: none of this runs at all unless the platform gives the process time. Railway's default is
   * `RAILWAY_DEPLOYMENT_DRAINING_SECONDS = 0` — SIGTERM then SIGKILL — and Axiom shows 24 shutdowns
   * over 30 days in which this method logged its first line and NOTHING it emits afterwards. The
   * matching Railway setting (`drainingSeconds` >= Phase 1 + Phase 2 + margin) is part of this
   * change and is documented in the lane's RECOMMENDED_RAILWAY.md.
   */
  async shutdown() {
    logToFile(`🛑 Graceful shutdown initiated for worker ${this.workerId}`, {
      activeJobs: this.activeJobs.size,
      drainTimeoutMs: lp612DrainTimeoutMs(),
    });

    this.isShuttingDown = true;
    // bd-3itk00: job code reads this to tell "the process is going away" from "my work failed".
    JobInterruption.markShuttingDown();

    // Phase 0 — papers go back at once; the platform may give us only seconds.
    await this._handBackPapers();

    // Phase 1 — the coaching deadline, unchanged.
    await Promise.race([this.waitForActiveJobs(), this.sleep(GRACEFUL_SHUTDOWN_TIMEOUT_MS)]);

    // A paper that started after Phase 0 would otherwise be released below as a short job with its
    // row still `generating`, and the next delivery would skip it and ack its only message.
    await this._handBackPapers();

    if (this._managedJobs().length === 0) return;

    // Phase 2 — hand back the short jobs, keep finishing the long ones.
    const { long, short } = this._partitionInFlight();
    await this._releaseInFlight(short, 'shutdown timeout reached (short job)');

    if (!long.length) return;

    // Phase 2b — finish each long job up to ITS OWN deadline (an analysis 8 min, a lesson 10 min),
    // in parallel; Phase 3 — one still running at its deadline is handed back at once.
    logToFile(`⏳ Draining ${long.length} long-running job(s) — the work is being finished, not abandoned`, {
      workerId: this.workerId,
      jobTypes: long.map(([, m]) => (m && m.jobType) || 'unknown'),
      drainTimeoutMs: long.map(([, m]) => SQSCoachingWorker.drainDeadlineMs(m && m.jobType)),
    });

    let handedBack = 0;
    await Promise.all(long.map(async ([receiptHandle, meta]) => {
      await Promise.race([
        Promise.resolve(meta && meta.promise).catch(() => {}),
        this.sleep(SQSCoachingWorker.drainDeadlineMs(meta && meta.jobType)),
      ]);
      if (!this.activeJobs.has(receiptHandle)) return;
      handedBack += 1;
      await this._releaseInFlight([[receiptHandle, meta]], `long-job drain deadline reached (${(meta && meta.jobType) || 'unknown'})`);
    }));

    if (!handedBack) {
      logToFile('✅ Long-running jobs drained to completion before exit', {
        workerId: this.workerId,
        count: long.length,
      });
    }
  }

  /**
   * Wait for all active jobs to complete
   */
  async waitForActiveJobs() {
    // A paper already handed back is not waited on: its run is abandoned by design.
    const managed = this._managedJobs();
    if (managed.length === 0) {
      return;
    }

    logToFile(`⏳ Waiting for ${managed.length} active jobs to complete...`, {
      workerId: this.workerId
    });

    // bd-yd2kb: activeJobs values are { promise, sourceQueue } now — await the promises.
    await Promise.allSettled(managed.map(([, v]) => v.promise));

    logToFile('✅ All active jobs completed', {
      workerId: this.workerId
    });
  }

  /**
   * Get worker statistics
   */
  getStats() {
    const uptime = new Date() - this.stats.startTime;
    return {
      workerId: this.workerId,
      isRunning: this.isRunning,
      isShuttingDown: this.isShuttingDown,
      activeJobs: this.activeJobs.size,
      maxConcurrency: CONCURRENCY_PER_WORKER,
      totalJobsProcessed: this.stats.jobsProcessed,
      jobsSucceeded: this.stats.jobsSucceeded,
      jobsFailed: this.stats.jobsFailed,
      messagesDeleted: this.stats.messagesDeleted,
      messagesRequeued: this.stats.messagesRequeued,
      successRate: this.stats.jobsProcessed > 0
        ? ((this.stats.jobsSucceeded / this.stats.jobsProcessed) * 100).toFixed(2) + '%'
        : 'N/A',
      uptimeSeconds: Math.round(uptime / 1000),
      lastJobTime: this.stats.lastJobTime,
      startTime: this.stats.startTime
    };
  }

  /**
   * Sleep helper
   */
  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

// ============================================================================
// MAIN EXECUTION
// ============================================================================

// Create worker instance
const worker = new SQSCoachingWorker(WORKER_ID);

/**
 * Exit only once the log lines we just wrote have actually left the process — bd-oak77.11.
 *
 * MEASURED, on this lane's own first successful drain (staging, 2026-09-06). The worker took
 * SIGTERM at 17:31:23, held on, and finished the lesson: `lp612 author finished` at 17:37:58, the
 * render row `ready` at 17:38:00.4 with its PDF in R2, `waiters` emptied by the atomic claim that
 * runs immediately before the delivery loop. Every one of those facts is in the database. NOT ONE
 * log line after 17:37:58 exists — not the delivery confirmation, not the drain's own
 * "drained to completion".
 *
 * `logToFile` is `console.log`, and `console.log` to a pipe is asynchronous. `process.exit()`
 * discards whatever has not yet been handed to the OS, so the last second or two of a shutdown's
 * output — precisely the part that says whether the shutdown worked — was being thrown away.
 *
 * That is rule 24(d) at the level of the drain itself: a mechanism whose success cannot be observed
 * cannot be trusted, and "did that deploy keep the teacher's lesson?" should be a query, not an
 * inference from a row. `stream.write('', cb)` calls back once the preceding writes have drained;
 * the timer is the backstop so a stuck pipe can never turn a shutdown into a hang, and `done`
 * guarantees exactly one exit however the race lands.
 *
 * Exported and parameterised so the contract is tested rather than asserted — a test cannot call
 * the real `process.exit`.
 */
function exitAfterFlush(code, { exit = (c) => process.exit(c), stream = process.stdout, timeoutMs = 2000 } = {}) {
  let exited = false;
  const done = () => {
    if (exited) return;
    exited = true;
    exit(code);
  };
  const backstop = setTimeout(done, timeoutMs);
  if (backstop.unref) backstop.unref();
  try {
    stream.write('', () => {
      clearTimeout(backstop);
      done();
    });
  } catch (_) {
    // A broken pipe on the way out is not a reason to stay alive.
    clearTimeout(backstop);
    done();
  }
}

// Graceful shutdown handlers
process.on('SIGTERM', async () => {
  logToFile('Received SIGTERM signal');
  await worker.shutdown();
  exitAfterFlush(0);
});

process.on('SIGINT', async () => {
  logToFile('Received SIGINT signal');
  await worker.shutdown();
  exitAfterFlush(0);
});

// Uncaught exception handler
process.on('uncaughtException', (error) => {
  logToFile('❌ UNCAUGHT EXCEPTION', {
    error: error.message,
    stack: error.stack
  });
  // bd-oak77.11: same flush as the signal handlers — a crash's own explanation is exactly the
  // output most worth not losing.
  worker.shutdown().then(() => {
    exitAfterFlush(1);
  });
});

// Unhandled rejection handler
process.on('unhandledRejection', (reason, promise) => {
  logToFile('❌ UNHANDLED REJECTION', {
    reason: reason,
    promise: promise
  });
});

// ============================================================================
// HEALTH CHECK ENDPOINT
// ============================================================================

const express = require('express');
const app = express();
const HEALTH_PORT = process.env.SQS_WORKER_HEALTH_PORT || 3200;

app.get('/health', async (req, res) => {
  const stats = worker.getStats();

  // Worker is healthy if it's running and not stuck
  const isHealthy = worker.isRunning && !worker.isShuttingDown;

  // Check if worker is stuck (no job processed in last 15 minutes)
  const fifteenMinutesAgo = new Date(Date.now() - 15 * 60 * 1000);
  const isStuck = stats.lastJobTime && stats.lastJobTime < fifteenMinutesAgo;

  // Get queue metrics
  let queueMetrics = null;
  try {
    queueMetrics = await SQSQueueService.getQueueMetrics();
  } catch (error) {
    logToFile('Warning: Could not get queue metrics', { error: error.message });
  }

  res.status(isHealthy && !isStuck ? 200 : 503).json({
    status: isHealthy && !isStuck ? 'healthy' : 'unhealthy',
    worker: stats,
    queue: queueMetrics,
    isStuck: isStuck,
    timestamp: new Date().toISOString()
  });
});

app.get('/stats', (req, res) => {
  res.json(worker.getStats());
});

app.get('/queue-metrics', async (req, res) => {
  try {
    const metrics = await SQSQueueService.getQueueMetrics();
    res.json(metrics);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Root path for Railway healthcheck (railway.json uses healthcheckPath: "/")
app.get('/', (req, res) => {
  const isHealthy = worker.isRunning && !worker.isShuttingDown;
  res.status(isHealthy ? 200 : 503).json({ status: isHealthy ? 'ok' : 'unhealthy' });
});

// Readiness probe (for Railway/Kubernetes)
app.get('/ready', (req, res) => {
  const isReady = worker.isRunning && !worker.isShuttingDown;
  res.status(isReady ? 200 : 503).json({
    ready: isReady,
    timestamp: new Date().toISOString()
  });
});

function startHealthEndpoint() {
  return app.listen(HEALTH_PORT, () => {
    logToFile(`Health check endpoint listening on port ${HEALTH_PORT}`, {
      workerId: WORKER_ID,
    });
  });
}

// ============================================================================
// LESSON PLAN RECOVERY
// ============================================================================

const LessonPlanQueueService = require('../shared/services/lesson-plan-queue.service');
const WhatsAppService = require('../shared/services/whatsapp.service');

/**
 * Recover stale lesson plan requests
 * Re-queues requests that were stuck in 'processing' state
 * Called on startup AND periodically to catch jobs stuck after deployment
 */
// The queued render's attempt limit — the same one the generation worker and the health check read.
const { MAX_ATTEMPTS: MAX_LP_ATTEMPTS } = require('../shared/config/lesson-plan-generation');

async function recoverStaleLessonPlanRequests() {
  try {
    logToFile('Checking for stale lesson plan requests...');

    // Get requests stuck in processing for > 5 minutes (reduced from 10 to catch deployment issues faster)
    const staleRequests = await LessonPlanQueueService.getStaleRequests(5);

    if (staleRequests.length === 0) {
      logToFile('No stale lesson plan requests found');
      return;
    }

    logToFile(`Found ${staleRequests.length} stale lesson plan requests`, {
      requestIds: staleRequests.map(r => r.id)
    });

    for (const request of staleRequests) {
      // Re-check status to avoid race conditions with worker
      const currentRequest = await LessonPlanQueueService.getRequest(request.id);
      if (!currentRequest || currentRequest.status !== 'processing') {
        logToFile('Stale request no longer processing, skipping', {
          requestId: request.id,
          currentStatus: currentRequest?.status
        });
        continue;
      }

      if (request.retry_count >= MAX_LP_ATTEMPTS) {
        // Max retries exceeded - send apology and mark failed
        logToFile('Stale request exceeded max retries, sending apology', {
          requestId: request.id,
          retryCount: request.retry_count
        });

        // Mark as failed FIRST to prevent race conditions
        await LessonPlanQueueService.markFailed(request.id, 'Exceeded max retries during recovery', undefined, { final: true });

        try {
          const apologyMessages = {
            en: "I'm sorry, there was a problem creating your lesson plan. Please try again by sending your request one more time.",
            ur: "معذرت، آپ کا لیسن پلان بنانے میں مسئلہ ہوا۔ براہ کرم اپنی درخواست دوبارہ بھیج کر کوشش کریں۔",
            ar: "عذراً، حدثت مشكلة في إنشاء خطة درسك. يرجى المحاولة مرة أخرى بإرسال طلبك مرة أخرى.",
            es: "Lo siento, hubo un problema al crear tu plan de lección. Por favor intenta de nuevo enviando tu solicitud una vez más."
          };
          await WhatsAppService.sendMessage(
            request.phone_number,
            apologyMessages[request.language] || apologyMessages.en
          );
        } catch (msgError) {
          logToFile('Failed to send apology for stale request', { error: msgError.message });
        }
      } else {
        // Re-queue for processing
        await LessonPlanQueueService.requeueRequest(request);
        logToFile('Stale request re-queued', { requestId: request.id });
      }
    }

    logToFile(`Recovered ${staleRequests.length} stale lesson plan requests`);
  } catch (error) {
    logToFile('Error recovering stale lesson plan requests', {
      error: error.message,
      stack: error.stack
    });
  }
}

// ============================================================================
// VIDEO GENERATION RECOVERY (Issue #38)
// ============================================================================

/**
 * Recover stale video generation requests
 * Re-queues requests that were stuck in 'processing' state due to deployment
 * Issue #38: Video jobs lost during Railway deployments
 * Called on startup AND periodically to catch jobs stuck after deployment
 */
async function recoverStaleVideoRequests() {
  const MAX_RETRIES = 3;
  const STALE_THRESHOLD_MINUTES = 12; // Video gen takes ~10 min, so 12 min = definitely stale (reduced from 15)

  try {
    logToFile('Checking for stale video requests...');

    // Get video requests stuck in processing for > 12 minutes
    const staleThreshold = new Date(Date.now() - STALE_THRESHOLD_MINUTES * 60 * 1000).toISOString();

    const { data: staleRequests, error } = await supabase
      .from('video_requests')
      .select('id, user_id, topic, language, customization, style, retry_count, session_id')
      .eq('status', 'processing')
      .lt('started_at', staleThreshold);

    if (error) {
      logToFile('Error querying stale video requests', { error: error.message });
      return;
    }

    if (!staleRequests || staleRequests.length === 0) {
      logToFile('No stale video requests found');
      return;
    }

    logToFile(`Found ${staleRequests.length} stale video requests`, {
      requestIds: staleRequests.map(r => r.id)
    });

    for (const request of staleRequests) {
      const currentRetryCount = request.retry_count || 0;

      if (currentRetryCount >= MAX_RETRIES) {
        // Max retries exceeded - send apology and mark failed
        logToFile('Stale video request exceeded max retries, sending apology', {
          requestId: request.id,
          retryCount: currentRetryCount
        });

        try {
          // Get user's phone number
          const { data: user } = await supabase
            .from('users')
            .select('phone_number')
            .eq('id', request.user_id)
            .single();

          if (user?.phone_number) {
            const apologyMessages = {
              en: "I'm sorry, there was a problem creating your video about \"" + request.topic + "\". Please try again by sending /video.",
              ur: "معذرت، آپ کی ویڈیو \"" + request.topic + "\" بنانے میں مسئلہ ہوا۔ براہ کرم \u2066/video\u2069 بھیج کر دوبارہ کوشش کریں۔",
              ar: "عذراً، حدثت مشكلة في إنشاء الفيديو عن \"" + request.topic + "\". يرجى المحاولة مرة أخرى بإرسال \u2066/video\u2069.",
              es: "Lo siento, hubo un problema al crear tu video sobre \"" + request.topic + "\". Por favor intenta de nuevo enviando /video."
            };
            await WhatsAppService.sendMessage(
              user.phone_number,
              apologyMessages[request.language] || apologyMessages.en
            );
          }
        } catch (msgError) {
          logToFile('Failed to send apology for stale video request', { error: msgError.message });
        }

        // Mark as failed
        await supabase
          .from('video_requests')
          .update({
            status: 'failed',
            error_message: 'Exceeded max retries after deployment interruption',
            completed_at: new Date().toISOString()
          })
          .eq('id', request.id);

      } else {
        // Reset to pending and re-queue
        logToFile('Re-queuing stale video request', {
          requestId: request.id,
          topic: request.topic,
          previousRetryCount: currentRetryCount
        });

        // Update status to pending and increment retry count
        await supabase
          .from('video_requests')
          .update({
            status: 'pending',
            retry_count: currentRetryCount + 1,
            started_at: null  // Reset started_at so it doesn't look stale immediately
          })
          .eq('id', request.id);

        // Re-queue to dedicated video queue (or main queue if not configured)
        try {
          await SQSQueueService.queueVideoJob(
            request.id,
            'video_generation',
            {
              videoRequestId: request.id,
              userId: request.user_id,
              topic: request.topic,
              language: request.language,
              customization: request.customization,
              style: request.style
            }
          );

          logToFile('Stale video request re-queued to video queue', {
            requestId: request.id,
            usingDedicatedQueue: !!process.env.SQS_VIDEO_QUEUE_URL
          });
        } catch (sqsError) {
          logToFile('Failed to re-queue video request to SQS', {
            requestId: request.id,
            error: sqsError.message
          });
        }
      }
    }

    logToFile(`Recovered ${staleRequests.length} stale video requests`);
  } catch (error) {
    logToFile('Error recovering stale video requests', {
      error: error.message,
      stack: error.stack
    });
  }
}

// ============================================================================
// bd-2kxxa.3 — DEBRIEF SELF-HEAL SWEEP
// ============================================================================
/**
 * Re-queue debrief recordings whose transcription failed. processDebriefRecording
 * now catches a transcription-stage throw, records it on the row
 * (analysis_data.observer_debrief.{transcription_error,failed_at,attempts}) and
 * returns — so nothing retries unless this does. Rules, per database-engineering §2:
 *
 *   J1 single-flight   per-row Redis setNX `debrief:retry:<id>` (30 min) — six
 *                      replicas ticking in the same minute queue ONE job; and the
 *                      queue layer dedups the same audioId for 1h on top
 *   J2 per-tick cap    .limit(20), oldest first — a backlog drips, never bursts
 *   J3 narrow reads    id, debrief_status, created_at and the debrief blob via a
 *                      JSON path — NEVER analysis_data whole (it carries the full
 *                      FICO analysis). DB-side filters keep rows that can never be
 *                      retried (no audio, already transcribed, past the media
 *                      ceiling) out of the 20-row window so they cannot starve it.
 *   J4 kill switch     OBSERVE_DEBRIEF_RETRY_OFF=1 → no query, no lock, no queue.
 *                      unset = ON.
 *   J5 idempotent      the re-queued job reads audio_id from the row, skips
 *                      re-transcription when a transcript exists, delivers-only
 *                      when feedback exists; the coach is told once (row flag)
 *   J6 age ceiling     28 days — Meta media ids expire ~30 days; the selector
 *                      also caps attempts at 6
 *   J7 log line        one per tick: {scanned, eligible, queued, skipped}
 *
 * Class P: this worker redeploys on every merge to develop, so a 15-minute
 * setInterval can starve; the sweep also runs once ~2 minutes after boot. The
 * per-row lock makes the extra run harmless.
 */
const DEBRIEF_RETRY_INTERVAL_MS = 15 * 60 * 1000;
const DEBRIEF_RETRY_LOCK_TTL_S = 30 * 60;
const DEBRIEF_RETRY_TICK_CAP = 20;

/**
 * One tick of the quiz funnel watcher — what the boot timer and the interval
 * below call. The watcher decides everything else (armed or not, whose replica
 * speaks, whether a summary or an alert is due); this only guarantees that a
 * monitor can never take down the worker it runs in.
 *
 * @param {{watch?: {run: Function}}} deps the watcher, injectable for the suite
 * @returns {Promise<Object|null>} the watcher's outcome, or null when it threw
 */
const QUIZ_FUNNEL_WATCH_TICK_MS = 15 * 60 * 1000;
async function runQuizFunnelWatch({ watch } = {}) {
  try {
    const w = watch || require('../shared/services/monitoring/quiz-funnel-watch.service');
    return await w.run();
  } catch (error) {
    logToFile('Error in quiz funnel watch (non-fatal)', { error: error.message }, 'error');
    return null;
  }
}

/**
 * One check of the production incident watch (rule-based Slack alerts, no model): what the boot timer
 * and the 5-minute interval call. The watch decides everything else (armed or not, whose replica speaks,
 * what to post); this only guarantees a monitor can never take down the worker it runs in.
 *
 * @param {{watch?: {run: Function}}} deps the watch, injectable for the suite
 * @returns {Promise<Object|null>} the watch's outcome, or null when it threw
 */
const PROD_INCIDENT_WATCH_TICK_MS = 5 * 60 * 1000;
async function runProdIncidentWatch({ watch } = {}) {
  try {
    const w = watch || require('../shared/services/monitoring/prod-incident-watch.service');
    return await w.run();
  } catch (error) {
    logToFile('Error in prod incident watch (non-fatal)', { error: error.message }, 'error');
    return null;
  }
}

async function runDebriefRetrySweep({ now = Date.now() } = {}) {
  if (process.env.OBSERVE_DEBRIEF_RETRY_OFF === '1') {
    return { off: true, scanned: 0, eligible: 0, queued: 0, skipped: 0 };
  }
  const { selectDebriefsToRetry, MAX_AGE_DAYS } = require('../shared/services/observe/debrief-retry-sweep');
  const redisService = require('../shared/services/cache/railway-redis.service');
  const CoachingJobQueueService = require('../shared/services/coaching/coaching-job-queue.service');

  const cutoffIso = new Date(now - MAX_AGE_DAYS * 24 * 3600 * 1000).toISOString();
  // Verified against the live NIETE DB on 2026-09-03: this exact filter shape
  // returned the 11 stuck rows and nothing else (PostgREST JSON-path filters).
  const { data: rows, error } = await supabase
    .from('coaching_sessions')
    .select('id, debrief_status, created_at, observer_debrief:analysis_data->observer_debrief')
    .eq('debrief_status', 'pending')
    .not('status', 'in', require('../shared/services/coaching/session-terminal').TERMINAL_IN_FILTER)
    .not('observer_user_id', 'is', null)
    .not('analysis_data->observer_debrief->>audio_id', 'is', null)
    .is('analysis_data->observer_debrief->>transcript', null)
    .gte('created_at', cutoffIso)
    .order('created_at', { ascending: true })
    .limit(DEBRIEF_RETRY_TICK_CAP);
  if (error) {
    logToFile('❌ debrief retry sweep: query failed', { error: error.message }, 'error');
    return { scanned: 0, eligible: 0, queued: 0, skipped: 0, error: error.message };
  }

  const scanned = (rows || []).length;
  // The reasons rows were refused ride back in this tally, so the tick's log
  // line can say "8 skipped because the recording is gone" instead of a bare
  // eligible:0 that reads identically to "nothing was stuck".
  const reasons = {};
  const eligible = selectDebriefsToRetry(rows || [], now, {}, reasons);
  let queued = 0;
  let skipped = 0;
  for (const row of eligible) {
    const lock = await redisService.setNX(`debrief:retry:${row.id}`, String(now), DEBRIEF_RETRY_LOCK_TTL_S);
    if (!lock) { skipped++; continue; }   // another replica (or the previous tick) owns this retry
    try {
      const attempt = (Number(row.observer_debrief.attempts) || 0) + 1;
      await CoachingJobQueueService.queueObserveDebrief(row.id, {
        audioId: row.observer_debrief.audio_id,
        trigger: 'debrief_retry_sweep',
        attempt,
        // The queue layer dedups sessionId:jobType[:phase][:nonce] for 1h and the
        // nonce is sha1(audioId) — the SAME for every retry of this recording. A
        // per-attempt phase makes each retry its own job while replicas issuing
        // the same attempt still dedup. Nothing in the observe_debrief path
        // reads phase (only observe_teacher_report does).
        phase: `retry-${attempt}`,
      });
      queued++;
    } catch (err) {
      skipped++;
      logToFile('❌ debrief retry sweep: queue failed for one row', { sessionId: row.id, error: err.message }, 'error');
    }
  }
  const summary = {
    scanned, eligible: eligible.length, queued, skipped,
    mediaGone: Number(reasons.mediaGone) || 0,
  };
  logToFile('🔁 debrief retry sweep', summary);
  return summary;
}

// ============================================================================
// START WORKER
// ============================================================================

logToFile('🚀 Starting SQS Coaching Worker', {
  workerId: WORKER_ID,
  nodeVersion: process.version,
  platform: process.platform,
  concurrency: CONCURRENCY_PER_WORKER,
  pollInterval: POLL_INTERVAL_MS,
  environment: process.env.NODE_ENV || 'development',
  sqsQueueUrl: process.env.SQS_QUEUE_URL,
  // Which deploy and replica booted (Railway sets both). The incident watch tells a crash loop (one
  // deployment's replicas booting again and again) from a deploy (each replica boots once) by these.
  deploymentId: process.env.RAILWAY_DEPLOYMENT_ID || null,
  replicaId: process.env.RAILWAY_REPLICA_ID || null,
});

/** Exported so a test can assert the decision directly rather than scraping a log string. */
function resolveWorkerQueuesBootStatus() {
  return SQSCoachingWorker._workerQueuesBootStatus();
}

// The Challenge's child-voice orphans — a recording whose result call never came (the tab closed between the
// upload and the result) is deleted by nobody else. Swept hourly from the replicas that poll the main queue
// (the first pass a few minutes after boot), bounded per tick, idempotent across replicas (a delete is a
// delete), off with WEB_QUIZ_VOICE_SWEEP=off; each tick logs counts only.
const CHALLENGE_VOICE_SWEEP_INTERVAL_MS = 60 * 60 * 1000;
const CHALLENGE_VOICE_SWEEP_FIRST_MS = 3 * 60 * 1000;
function challengeVoiceSweepEnabled(env = process.env) {
  const raw = String(env.WEB_QUIZ_VOICE_SWEEP || '').trim().toLowerCase();
  if (raw === 'off' || raw === 'false' || raw === '0' || raw === 'no') return false;
  return SQSCoachingWorker._enabledQueues().has('main');
}
/**
 * One tick of the lesson-plan health check — what the boot timer and the hourly interval call. The
 * check decides everything else (switched on or not, which replica reads, the verdict); this only
 * guarantees that a monitor can never take down the worker it runs in.
 *
 * @param {{health?: {run: Function}}} deps the check, injectable for the suite
 * @returns {Promise<Object|null>} the check's outcome, or null when it threw
 */
const LP_HEALTH_TICK_MS = 60 * 60 * 1000;
const LP_HEALTH_FIRST_MS = 3 * 60 * 1000;
async function runLessonPlanHealth({ health } = {}) {
  try {
    const h = health || require('../shared/services/monitoring/lesson-plan-health.service');
    const result = await h.run();
    // One line per tick, whatever the check decided: a tick that returned early is never mistaken for a
    // timer that never fired (this service redeploys several times a day).
    const { outcome, reason, verdict, error: failure } = result || {};
    logToFile('Lesson-plan health tick', { outcome, reason, verdict, error: failure });
    return result;
  } catch (error) {
    logToFile('Error in lesson-plan health check (non-fatal)', { error: error.message }, 'error');
    return null;
  }
}

/**
 * The lesson-plan health check (monitoring/lesson-plan-health.service): an hourly tick plus a boot run,
 * because this service redeploys several times a day and each restart resets the timer. Main-queue
 * replicas only; among them, exactly one reads per tick (the check's own read-back claim). A no-op
 * until LP_LIFECYCLE_PATHS switches a path on.
 */
/**
 * The boot step that schedules the worker's periodic checks — what startWorker calls. Each check is
 * guarded: a broken monitor is said at error level and never stops the boot or the checks after it.
 */
function schedulePeriodicChecks({ worker: w = null } = {}) {
  scheduleChallengeVoiceSweep({ worker: w });
  scheduleCoachVoiceNoteSweep({ worker: w });
  // The reminder push's due tick (WEB_QUIZ_PUSH_SEND_ENABLED) and its ungated expiry tick (workers/push-ticks.js).
  try {
    require('./push-ticks').schedulePushTicks();
  } catch (error) {
    logToFile('Error scheduling the push ticks (non-fatal)', { error: error && error.message }, 'error');
  }
  try {
    scheduleLessonPlanHealth({ worker: w });
  } catch (error) {
    logToFile('Error scheduling the lesson-plan health check (non-fatal)', { error: error && error.message }, 'error');
  }
  try {
    // bd-v0toag.10 — day-3 quiz retest; a no-op until app_settings quiz_slo_retest_enabled is on.
    require('./quiz-retest-schedule').scheduleQuizRetest({ worker: w, hasMainQueue: SQSCoachingWorker._enabledQueues().has('main') });
  } catch (error) {
    logToFile('Error scheduling the quiz retest sweep (non-fatal)', { error: error && error.message }, 'error');
  }
  try {
    // The class evening round (16:00-19:59 PKT school days); a no-op until app_settings web_quiz_evening_round is on.
    require('./evening-round-schedule').scheduleEveningRound({ worker: w, hasMainQueue: SQSCoachingWorker._enabledQueues().has('main') });
  } catch (error) {
    logToFile('Error scheduling the evening round writer (non-fatal)', { error: error && error.message }, 'error');
  }
  try {
    // The twice-a-day teacher activity count (Home numbers, My journey, team view); a no-op until teacher_activity_slots.
    require('./teacher-activity-schedule').scheduleTeacherActivity({ worker: w, hasMainQueue: SQSCoachingWorker._enabledQueues().has('main') });
  } catch (error) {
    logToFile('Error scheduling the teacher activity job (non-fatal)', { error: error && error.message }, 'error');
  }
  try {
    // The nightly TDE tick (queue #489): time rules + the day's reports for enrolled teachers; a no-op until app_settings tde_live is on.
    require('./tde-tick-schedule').scheduleTdeTick({ worker: w, hasMainQueue: SQSCoachingWorker._enabledQueues().has('main') });
  } catch (error) {
    logToFile('Error scheduling the TDE tick job (non-fatal)', { error: error && error.message }, 'error');
  }
  try {
    // Recordings, photos, lesson text and chats older than seven days, at night; a no-op until app_settings seven_day_cleanup is set.
    require('./seven-day-cleanup-schedule').scheduleSevenDayCleanup({ worker: w, hasMainQueue: SQSCoachingWorker._enabledQueues().has('main') });
  } catch (error) {
    logToFile('Error scheduling the seven-day clean-up (non-fatal)', { error: error && error.message }, 'error');
  }
  try {
    // The daily web quiz voice alarm (share of sittings that lost a clip) on the ops stream; a no-op until its env is set.
    require('./web-quiz-voice-watch-schedule').scheduleWebQuizVoiceWatch({ worker: w, hasMainQueue: SQSCoachingWorker._enabledQueues().has('main') });
  } catch (error) {
    logToFile('Error scheduling the web quiz voice alarm (non-fatal)', { error: error && error.message }, 'error');
  }
  try {
    // bd-hrurui — re-marks I-SAPS module exams whose written answer failed to mark (a model-key outage); silent.
    require('./crq-resweep-schedule').scheduleCrqResweep({ worker: w, hasMainQueue: SQSCoachingWorker._enabledQueues().has('main') });
  } catch (error) {
    logToFile('Error scheduling the CRQ re-sweep (non-fatal)', { error: error && error.message }, 'error');
  }
  try {
    // The nightly answer-key review flag into quiz_item_reviews; a no-op until app_settings quiz_key_review_job is set.
    require('./quiz-key-review-schedule').scheduleQuizKeyReview({ worker: w, hasMainQueue: SQSCoachingWorker._enabledQueues().has('main') });
  } catch (error) {
    logToFile('Error scheduling the answer-key review flag (non-fatal)', { error: error && error.message }, 'error');
  }
}

function scheduleLessonPlanHealth({ worker: w = null, setIntervalFn = setInterval, setTimeoutFn = setTimeout } = {}) {
  if (!SQSCoachingWorker._enabledQueues().has('main')) {
    logToFile('Lesson-plan health check not scheduled on this replica', { reason: 'no main queue' });
    return null;
  }
  if (require('../shared/services/monitoring/lesson-plan-health.service').healthCheckOff()) {
    logToFile('Lesson-plan health check not scheduled', { reason: 'LP_HEALTH_CHECK=off' });
    return null;
  }
  const tick = () => {
    if (w && w.isShuttingDown) {
      logToFile('Lesson-plan health tick', { outcome: 'skipped', reason: 'shutting_down' });
      return undefined;
    }
    return runLessonPlanHealth();
  };
  // The hourly timer starts at the boot run, not at boot. A tick's claim lives 59 minutes: anchored at
  // boot, the first hourly tick would land 57 minutes after the boot run's claim and be refused on every
  // replica — one skipped hour after every deploy.
  let timer = null;
  const first = setTimeoutFn(() => {
    timer = setIntervalFn(tick, LP_HEALTH_TICK_MS);
    return tick();
  }, LP_HEALTH_FIRST_MS);
  if (first && typeof first.unref === 'function') first.unref();
  logToFile('Lesson-plan health check scheduled (hourly + boot, main-queue replicas; a no-op until LP_LIFECYCLE_PATHS is set)');
  return { tick, get timer() { return timer; } };
}

function scheduleChallengeVoiceSweep({ worker: w = null, setIntervalFn = setInterval, setTimeoutFn = setTimeout } = {}) {
  if (!challengeVoiceSweepEnabled()) {
    logToFile('Challenge voice orphan sweep not scheduled on this replica', { reason: 'no main queue, or WEB_QUIZ_VOICE_SWEEP=off' });
    return null;
  }
  const tick = async () => {
    if (w && w.isShuttingDown) return;
    try {
      const res = await require('../shared/services/quiz/web-quiz-challenge').sweepOrphans();
      logToFile('🧹 Challenge voice orphan sweep', res);
    } catch (error) {
      logToFile('Error in challenge voice orphan sweep (non-fatal)', { error: error.message });
    }
    // Challenge clip warm (app_settings web_quiz_challenge_clip_warm, off by default): the first tick after boot, then
    // once a Pakistan day, the coming passages' clips are recorded before a child meets them. Never stops the sweep.
    try {
      const ClipWarm = require('../shared/services/quiz/web-quiz-challenge-clip-warm');
      if (await ClipWarm.switchOn()) await ClipWarm.daily();
    } catch (error) {
      logToFile('Error in challenge clip warm (non-fatal)', { error: error.message }, 'error');
    }
    try {
      await require('../shared/services/quiz/web-quiz-challenge-sweeper').tick(); // stuck runs, the daily job (binding expiry always; every other part behind its own switch)
    } catch (error) {
      logToFile('Error in challenge housekeeping tick (non-fatal)', { error: error.message });
    }
  };
  const first = setTimeoutFn(tick, CHALLENGE_VOICE_SWEEP_FIRST_MS);
  if (first && typeof first.unref === 'function') first.unref();
  const timer = setIntervalFn(tick, CHALLENGE_VOICE_SWEEP_INTERVAL_MS);
  logToFile('Periodic Challenge voice orphan sweep enabled (hourly, main-queue replicas)');
  return { tick, timer };
}

// bd-v0toag.67: the teacher's voice note for her coach is deleted 30 days after it was saved if the coach has
// not marked the visit done ("I have visited" still deletes it at once, in the portal). Daily, from the
// replicas that poll the main queue, with a first pass a few minutes after boot (Class P: each redeploy resets
// the interval); bounded per run and idempotent across replicas (the key is nulled only after R2 confirms).
const COACH_VOICE_NOTE_SWEEP_INTERVAL_MS = 24 * 60 * 60 * 1000;
const COACH_VOICE_NOTE_SWEEP_FIRST_MS = 4 * 60 * 1000;
function scheduleCoachVoiceNoteSweep({ worker: w = null, setIntervalFn = setInterval, setTimeoutFn = setTimeout } = {}) {
  if (!SQSCoachingWorker._enabledQueues().has('main')) {
    logToFile('Coach voice-note sweep not scheduled on this replica', { reason: 'no main queue' });
    return null;
  }
  const tick = async () => {
    if (w && w.isShuttingDown) {
      logToFile('Coach voice-note sweep tick', { outcome: 'skipped', reason: 'shutting_down' });
      return;
    }
    try {
      const res = await require('../shared/services/coach-voice-note-retention.service').sweepExpiredVoiceNotes({ maxAgeDays: 30 });
      logToFile('🧹 Coach voice-note 30-day sweep', res);
    } catch (error) {
      logToFile('Error in coach voice-note sweep (non-fatal)', { error: error.message }, 'error');
    }
  };
  const first = setTimeoutFn(tick, COACH_VOICE_NOTE_SWEEP_FIRST_MS);
  if (first && typeof first.unref === 'function') first.unref();
  const timer = setIntervalFn(tick, COACH_VOICE_NOTE_SWEEP_INTERVAL_MS);
  logToFile('Coach voice-note 30-day sweep enabled (daily + boot, main-queue replicas)');
  return { tick, timer };
}

// make the WORKER_QUEUES decision visible on every boot, not just inferable after an
// incident (see _workerQueuesBootStatus() above for why this matters for lp612_author).
{
  const queuesBootStatus = resolveWorkerQueuesBootStatus();
  if (queuesBootStatus.isDefaulted) {
    logToFile(
      '⚠️  WORKER_QUEUES is unset on this service — defaulting to ALL queues (main, video, quiz). '
      + 'If another service running this same file has a DIFFERENT value for a per-job-type '
      + 'config env var (e.g. LP612_AUTHOR_TIMEOUT_MS, LP612_AUTHOR_ROUNDS) while also polling '
      + 'one of these queues, a job of that type will silently get different behaviour depending '
      + 'on which replica happens to claim it. Set WORKER_QUEUES explicitly per '
      + 'service so each job type has ONE owning worker class.',
      queuesBootStatus,
    );
  } else {
    logToFile('WORKER_QUEUES resolved', queuesBootStatus);
  }
}

// Recover stale requests before starting worker. Gated behind
// require.main === module so the file can be required as a library without
// firing the recovery sweep + worker start.
function startWorker() {
  startHealthEndpoint();
  // web_quiz.config: the buckets, link host and token-secret source this worker runs with (names only).
  require('../shared/services/quiz/web-quiz-config-line').logWebQuizConfig();
  return Promise.all([
    recoverStaleLessonPlanRequests(),
    recoverStaleVideoRequests(),
    ExamGradingWorker.recoverStaleExamSessions(),
    // bd-g2fsng: papers a dead run left `generating`/`queued` fail as STALLED, so the teacher can ask again.
    require('../shared/services/assessment/paper-stall-sweep').failStalledPapers(),
    // bd-ehz254.35: a quiz a dead job left `generating` is requeued once, then failed with the teacher told.
    require('../shared/services/quiz/quiz-stall-sweep').sweepStalledQuizzes(),
  ]).then(() => {
    worker.start().catch((error) => {
      logToFile('❌ Fatal error in worker', {
        error: error.message,
        stack: error.stack,
      });
      process.exit(1);
    });

    // Periodic stale job recovery - runs every 5 minutes
    const STALE_CHECK_INTERVAL_MS = 5 * 60 * 1000;
    setInterval(async () => {
      if (worker.isShuttingDown) return;
      try {
        await recoverStaleLessonPlanRequests();
        await recoverStaleVideoRequests();
        await ExamGradingWorker.recoverStaleExamSessions();
        await require('../shared/services/assessment/paper-stall-sweep').failStalledPapers();
        await require('../shared/services/quiz/quiz-stall-sweep').sweepStalledQuizzes();
      } catch (error) {
        logToFile('Error in periodic stale check', { error: error.message });
      }
    }, STALE_CHECK_INTERVAL_MS);

    logToFile('Periodic stale job recovery enabled (every 5 minutes)');

    // bd-2482 (NIETE port of PK bd-2398): video-quiz offers nobody answered
    // age out to 'ignored' after 24h, so offer-response rate is a clean
    // GROUP BY instead of guessing what NULL means. Idempotent update on the
    // shared DB — concurrent regional workers are safe.
    const VideoQuizService = require('../shared/services/quiz/video-quiz.service');
    const runQuizOfferSweep = () => {
      if (worker.isShuttingDown) return;
      VideoQuizService.sweepIgnoredOffers({ maxAgeHours: 24 }).catch(() => {
        // sweepIgnoredOffers never throws by contract; belt-and-braces.
      });
    };
    setTimeout(runQuizOfferSweep, 3 * 60 * 1000);
    setInterval(runQuizOfferSweep, 24 * 60 * 60 * 1000);
    logToFile('Video-quiz offer sweep enabled (daily, NULL offers >24h → ignored)');

    // bd-2378: NIETE has no Railway Cron for stale-session.worker.js, so the
    // Soniox storage purge is driven from this always-on worker instead. Every
    // 15 minutes, delete old (>2h) completed transcriptions + files so the
    // Soniox account never fills up (~2000) and starts failing transcription.
    const SONIOX_CLEANUP_INTERVAL_MS = 15 * 60 * 1000;
    setInterval(async () => {
      if (worker.isShuttingDown) return;
      try {
        const res = await runSonioxCleanup();
        logToFile('🧹 Soniox periodic cleanup', res);
      } catch (error) {
        logToFile('Error in Soniox periodic cleanup (non-fatal)', { error: error.message });
      }
    }, SONIOX_CLEANUP_INTERVAL_MS);

    logToFile('Periodic Soniox storage cleanup enabled (every 15 minutes)');

    schedulePeriodicChecks({ worker });

    // bd-2417: NIETE has no Railway Cron, so drive stale-session recovery from
    // this always-on worker too — auto-complete abandoned reflection sessions
    // (send the report), and unfreeze sessions stuck at the confirmation gate.
    const { runRecovery, __thresholds: staleThresholds } = require('./stale-session.worker');
    // bd-2700: the sweep INTERVAL bounds how fast a threshold can be observed —
    // a 2-minute reminder still waits up to 15 minutes for the next sweep, so the
    // interval is overridable alongside the thresholds. Defaults to 15 minutes.
    const STALE_RECOVERY_INTERVAL_MS = (() => {
      const raw = process.env.STALE_RECOVERY_INTERVAL_MINUTES;
      const mins = Number(raw);
      // Floor at 1 minute: a tighter loop hammers the DB for no benefit.
      if (raw === undefined || !Number.isFinite(mins) || mins < 1) return 15 * 60 * 1000;
      return mins * 60 * 1000;
    })();
    // Log what was actually resolved. A staging override silently reaching prod is
    // the failure mode here, so make it visible in the deploy logs either way.
    logToFile('⏱️  Stale-session thresholds resolved', {
      reminderMinutes: staleThresholds.reminderMs / 60000,
      autoCompleteMinutes: staleThresholds.autoCompleteMs / 60000,
      // bd-bmc9a0.2: an unreflected IAB lesson, while app_settings dc_iab_unreflected_report_24h is on.
      iabAutoCompleteMinutes: staleThresholds.iabAutoCompleteMs / 60000,
      userActiveMinutes: staleThresholds.userActiveMs / 60000,
      sweepIntervalMinutes: STALE_RECOVERY_INTERVAL_MS / 60000,
    });
    setInterval(async () => {
      if (worker.isShuttingDown) return;
      try {
        const res = await runRecovery();
        logToFile('🔄 Stale-session recovery sweep', res);
      } catch (error) {
        logToFile('Error in stale-session recovery (non-fatal)', { error: error.message });
      }

      // 6-12 renders stranded by a restart. This table was the one thing with an
      // in-flight state and NO sweep, and the gap is not survivable: `requestLesson`
      // reads `authoring` as "someone else is already paying for this one", so a row
      // whose worker died tells every later teacher her lesson is being written, for
      // ever. Measured on staging 2026-09-03 — one deploy mid-authoring did it, and
      // NIETE deploys on every merge to `develop`.
      //
      // Required lazily and in its own try: this sweep must never be able to take the
      // stale-session recovery above down with it.
      try {
        const { reapStrandedRenders } = require('../shared/services/lp612-serving.service');
        const reaped = await reapStrandedRenders();
        if (reaped) logToFile('🔄 Reaped stranded 6-12 renders', { count: reaped });
      } catch (error) {
        logToFile('Error reaping stranded 6-12 renders (non-fatal)', { error: error.message });
      }
    }, STALE_RECOVERY_INTERVAL_MS);

    logToFile(`Periodic stale-session recovery enabled (every ${STALE_RECOVERY_INTERVAL_MS / 60000} minutes)`);

    // The teacher-nudge sweep — the periodic half of
    // the LP-born coaching ask and the 15:00 quiz offer. Expire what is stuck,
    // build each kind's cohort, claim what is due, hand it to that kind's handler.
    //
    // GATED ON THE QUEUE CLASS. `sqs-worker` and `sqs-worker-video` are two Railway
    // services running THIS SAME FILE. An ungated interval would sweep every tick
    // twice, on two services, for ever. The pending -> sending claim makes that
    // harmless rather than double-sending — but "harmless because we win a race" is
    // not a design. One owning worker class is, and `main` is it.
    //
    // GATED ON THE FLAG AT BOOT as well as inside runSweep: unset and this block
    // registers nothing, so merging it changes nothing anywhere. Turning the flag
    // OFF takes effect on the very next tick (runSweep re-reads it); turning it ON
    // needs a restart, which is what changing a Railway variable does anyway.
    //
    // NOTE FOR THE HANDLER LANES: the sweeper claims only kinds that something in
    // THIS process has registered. Whatever module calls `register()` must be
    // loaded by the worker (or by its require chain) or its kind is never claimed.
    const teacherNudges = require('../shared/services/nudges/teacher-nudges.sweeper');
    const nudgeQueues = SQSCoachingWorker._enabledQueues();
    if (teacherNudges.isEnabled() && nudgeQueues.has('main')) {
      // Each kind's handler registers itself with the sweeper at load.
      require('../shared/services/nudges/lp-coaching-ask.service');
      // The 15:00 quiz offer registers its kind (handler + cohort prepare) at load.
      require('../shared/services/nudges/lp-quiz-offer.service');
      // The v10 group B weekly usage report (Saturday morning PKT) registers its kind at load.
      // It does nothing until app_settings v10_weekly_report_enabled is true (bd-v0toag.32).
      require('../shared/services/coaching/weekly-report/job');
      // The topic-end nudge (bd-pw1ccr.4) registers its kind at load.
      // It does nothing until app_settings topic_end_nudge_enabled is true.
      require('../shared/services/nudges/topic-end-nudge.service');
      // The weak-skill Jugnu nudge (bd-ptl6x9.7) registers its kind at load.
      // It does nothing until app_settings weak_skill_jugnu_enabled is true (test accounts only until audience 'all').
      require('../shared/services/nudges/weak-skill-jugnu/job');
      // Same shape as STALE_RECOVERY_INTERVAL_MS above: a value below the
      // one-minute floor is refused rather than clamped, and the default stands.
      const TEACHER_NUDGES_SWEEP_MS = (() => {
        const raw = process.env.TEACHER_NUDGES_SWEEP_MINUTES;
        const mins = Number(raw);
        if (raw === undefined || !Number.isFinite(mins) || mins < 1) return 5 * 60 * 1000;
        return mins * 60 * 1000;
      })();
      const runTeacherNudgesSweep = async () => {
        if (worker.isShuttingDown) return;
        try {
          await teacherNudges.runSweep({});
        } catch (error) {
          // runSweep never throws by contract; wrapped anyway, because a sweeper
          // that can take the interval down takes both asks with it.
          logToFile('Error in teacher-nudge sweep (non-fatal)', { error: error.message }, 'error');
        }
      };
      // First run 90 s after boot: this service redeploys several times on a busy
      // day and each restart resets the interval, so an interval alone can be reset
      // for ever and never fire (Class P).
      setTimeout(runTeacherNudgesSweep, 90 * 1000);
      setInterval(runTeacherNudgesSweep, TEACHER_NUDGES_SWEEP_MS);
      logToFile('Teacher-nudge sweep enabled', {
        everyMinutes: TEACHER_NUDGES_SWEEP_MS / 60000,
        firstRunSeconds: 90,
        queues: [...nudgeQueues],
      });
    } else {
      // Silent-by-default is how an unswept queue class stays invisible. Say which
      // of the two gates closed, once, in the deploy log.
      logToFile('Teacher-nudge sweep NOT enabled on this service', {
        flag: teacherNudges.isEnabled(),
        queues: [...nudgeQueues],
        reason: !teacherNudges.isEnabled() ? 'TEACHER_NUDGES_ENABLED unset' : 'this worker class does not own the main queue',
      });
    }

    // bd-fmf24g.15 — the WhatsApp fallback for a finished paper / grades 6-12 lesson plan she did not see in the
    // teacher app. BUILT SWITCHED OFF: the sweep reads app_settings.portal_ready_whatsapp_enabled (absent = off) and
    // sends nothing until the operator turns it on AND the two templates are approved on this WABA. Owned by the
    // worker class that owns the `main` queue (this file also runs as the video worker), first run 90 s after boot
    // and then every 20 s (Class P); bounded per tick (Class R). Required lazily and in its own try: it must never be
    // able to stop the sweeps above from starting.
    try {
      const readyWhatsapp = require('../shared/services/portal-ready-whatsapp.service');
      readyWhatsapp.scheduleSweep({ worker, queues: SQSCoachingWorker._enabledQueues() });
    } catch (error) {
      logToFile('Portal ready WhatsApp fallback sweep NOT registered', { error: error.message }, 'error');
    }

    // Coach reports in the app — the ONE WhatsApp link to a coach's debrief report she has not opened (recorded in the
    // portal, 10 minutes after it is ready). OFF unless app_settings.coach_reports_app lists her; outside her 24-hour
    // window it waits for the approved template (app_settings.coach_report_template_enabled). Same owner, first run and
    // interval rules as the sweep above, and its own try so it can never stop another sweep starting.
    try {
      const coachReportWhatsapp = require('../shared/services/observe/coach-report-whatsapp.service');
      coachReportWhatsapp.scheduleSweep({ worker, queues: SQSCoachingWorker._enabledQueues() });
    } catch (error) {
      logToFile('Coach report WhatsApp fallback sweep NOT registered', { error: error.message }, 'error');
    }

    // Offer interrupted tasks back. Rides the same always-on worker as the sweeps
    // above (this deployment has no cron), on a deliberately slower interval: the
    // window we are detecting is measured in hours, and a teacher whose step timed
    // out ten minutes ago has not been waiting long enough to be worth a message.
    //
    // sweepAndOffer never throws by contract — it tallies per-teacher failures and
    // keeps going — but it is wrapped anyway so a surprise cannot take the worker
    // down with it.
    //
    // Quiet hours: inside the quiet window (21:00–07:00 PKT unless
    // NUDGE_QUIET_HOURS_PKT says otherwise) the sweep sends no offer and leaves
    // each one for the first tick after it, counting them as deferredQuietHours. A night of such ticks offers, expires and fails nothing,
    // so that count is in the log condition below — without it every deferring
    // tick is silent and a sweep holding offers until 07:00 looks idle.
    const ConversationResume = require('../shared/services/conversation-resume.service');
    const RESUME_OFFER_INTERVAL_MS = 30 * 60 * 1000;
    setInterval(async () => {
      if (worker.isShuttingDown) return;
      try {
        const res = await ConversationResume.sweepAndOffer();
        // skippedLocked belongs in here. acquireLock fails CLOSED — no
        // cache, no sweep — which is the right direction, but it was the one
        // outcome that produced no log line, so a sweeper that was lock-blocked or
        // cache-starved on EVERY interval looked exactly like a healthy idle one.
        // Every field the sweep can report must be able to speak.
        if (res.offered || res.expired || res.failed || res.skippedLocked || res.skippedActive || res.deferredQuietHours) {
          logToFile('🔄 Interrupted-task resume sweep', res);
        }
      } catch (error) {
        logToFile('Error in resume sweep (non-fatal)', { error: error.message });
      }
    }, RESUME_OFFER_INTERVAL_MS);

    logToFile('Interrupted-task resume offers enabled (every 30 minutes)');

    // bd-2kxxa.3: debrief recordings whose transcription failed get re-queued.
    // Once shortly after boot (Class P — this service redeploys faster than a
    // 15-minute interval fires), then every 15 minutes. Never throws by
    // contract; wrapped anyway.
    const runDebriefRetry = async () => {
      if (worker.isShuttingDown) return;
      try {
        await runDebriefRetrySweep();
      } catch (error) {
        logToFile('Error in debrief retry sweep (non-fatal)', { error: error.message }, 'error');
      }
    };
    setTimeout(runDebriefRetry, 2 * 60 * 1000);
    setInterval(runDebriefRetry, DEBRIEF_RETRY_INTERVAL_MS);
    logToFile('Debrief retry sweep enabled (boot + every 15 minutes; OBSERVE_DEBRIEF_RETRY_OFF=1 disables)', {
      enabled: process.env.OBSERVE_DEBRIEF_RETRY_OFF !== '1',
    });

    // The quiz funnel watcher — the ONE monitor that messages the operator. It
    // replaced the hourly failure digest, which posted ~13 times a day: a 2-hourly
    // funnel summary for both quiz streams (08-22 local), and an alert only when
    // something is wrong, each incident at most once per 2 h. It lives here
    // because this process holds the Axiom credentials and runs on Railway, so it
    // reports whether or not anyone's machine is on. A complete no-op until
    // QUIZ_FUNNEL_WATCH_ENABLED=true, so merging this changes nothing anywhere.
    //
    // Boot run as well as the interval (Class P): this service redeploys several
    // times a day and each restart resets the timer. The watcher's summary slots
    // and alert dedup live in Redis, and ~10 replicas take a read-back lock per
    // tick, so the extra boot run and the replicas cost nothing and send nothing twice.
    const runFunnelWatchTick = () => {
      if (worker.isShuttingDown) return;
      runQuizFunnelWatch();
    };
    setTimeout(runFunnelWatchTick, 3 * 60 * 1000);
    setInterval(runFunnelWatchTick, QUIZ_FUNNEL_WATCH_TICK_MS);
    logToFile('Quiz funnel watcher enabled (15-minute tick; set QUIZ_FUNNEL_WATCH_ENABLED=true to arm)', {
      armed: String(process.env.QUIZ_FUNNEL_WATCH_ENABLED || '').toLowerCase() === 'true',
    });

    // The production incident watch: rule-based alerts to one Slack channel when something major breaks
    // (a provider refusing calls, a job-failure or error spike, portal 5xx, a service down, a crash loop),
    // one thread per incident and an all-clear; plus the OpenRouter key-budget early warning. No model is
    // called anywhere. A no-op until PROD_ALERTS_ENABLED=true, so merging this changes nothing anywhere.
    // Boot run (90 s in, so a crash-looping worker still gets a check in) plus the interval; ~10 replicas
    // take a read-back claim per check, so exactly one queries and speaks.
    const runIncidentWatchTick = () => {
      if (worker.isShuttingDown) return;
      runProdIncidentWatch();
    };
    setTimeout(runIncidentWatchTick, 90 * 1000);
    setInterval(runIncidentWatchTick, PROD_INCIDENT_WATCH_TICK_MS);
    logToFile('Prod incident watch scheduled (5-minute check; set PROD_ALERTS_ENABLED=true to arm)', {
      armed: String(process.env.PROD_ALERTS_ENABLED || '').toLowerCase() === 'true',
      dryRun: String(process.env.PROD_ALERTS_DRY_RUN || '').toLowerCase() === 'true',
    });
  });
}

if (require.main === module) {
  startWorker();
}

// Export for testing
module.exports = {
  SQSCoachingWorker, WORKER_ID, startWorker, runDebriefRetrySweep, resolveWorkerQueuesBootStatus,
  exitAfterFlush, runQuizFunnelWatch, runProdIncidentWatch, scheduleChallengeVoiceSweep, challengeVoiceSweepEnabled,
  scheduleCoachVoiceNoteSweep,
  runLessonPlanHealth, scheduleLessonPlanHealth, schedulePeriodicChecks, recoverStaleLessonPlanRequests,
};
