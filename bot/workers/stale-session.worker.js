/**
 * Stale Session Worker
 * Coaching Stuck Sessions - Railway Cron Service
 *
 * Runs every 15 minutes via Railway Cron
 *
 * Currently handles:
 * - Coaching sessions stuck in 'conducting_conversation' status
 *
 * Timeline for Coaching:
 * - 0h: User last interacted
 * - 2h: Send reminder (if idle)
 * - 12h: Auto-generate partial report (if still no response)
 *
 * Future extensibility:
 * - Reading assessments (stuck in awaiting_audio)
 * - Lesson plan generation (stuck in processing)
 * - Any other multi-step flows
 *
 * Created: November 30, 2025
 */

require('dotenv').config();
const supabase = require('../shared/config/supabase');
const { firstNameOf } = require('../shared/utils/person-name');
const { logToFile } = require('../shared/utils/logger');
const WhatsAppService = require('../shared/services/whatsapp.service');
const CoachingJobQueueService = require('../shared/services/coaching/coaching-job-queue.service');
const { runSonioxCleanup } = require('../shared/services/soniox-cleanup.service');
const { classifyStuckInitiatedSession, classifyStuckMidFlightSession, MIDFLIGHT_MAX_AGE_MS } = require('../shared/services/coaching/coaching-stale-recovery');
const IabUnreflectedSwitch = require('../shared/services/coaching/iab-unreflected-switch');

// Coaching thresholds (in milliseconds).
//
// bd-2700: these were hardcoded, which made the reflection-timeout path
// untestable — one end-to-end verification cost 12 hours of waiting. They are now
// env-overridable in MINUTES, defaulting to the production values. Staging sets
// COACHING_REMINDER_MINUTES=2 / COACHING_AUTO_COMPLETE_MINUTES=5 so the whole
// reminder → auto-complete → partial-report path can be exercised in one sitting.
//
// PRODUCTION MUST NOT SET THESE. A 5-minute auto-complete on prod would cut real
// teachers off mid-reflection and ship them a partial report while they type.
const MINUTE_MS = 60 * 1000;

/**
 * Read a minutes-valued env override, falling back to a default when unset,
 * non-numeric, or negative. Zero IS honoured — COACHING_USER_ACTIVE_MINUTES=0
 * deliberately disables the "user is active, skip them" guard, which otherwise
 * swallows every short-threshold test run (a teacher actively testing is never
 * idle enough to sweep).
 */
function _minutesFromEnv(name, defaultMs) {
  const raw = process.env[name];
  if (raw === undefined || raw === null || String(raw).trim() === '') return defaultMs;
  const mins = Number(raw);
  if (!Number.isFinite(mins) || mins < 0) return defaultMs;
  return mins * MINUTE_MS;
}

const COACHING_REMINDER_THRESHOLD_MS = _minutesFromEnv('COACHING_REMINDER_MINUTES', 2 * 60 * MINUTE_MS);  // default 2 hours
const COACHING_AUTO_COMPLETE_THRESHOLD_MS = _minutesFromEnv('COACHING_AUTO_COMPLETE_MINUTES', 12 * 60 * MINUTE_MS);  // default 12 hours
const USER_ACTIVE_THRESHOLD_MS = _minutesFromEnv('COACHING_USER_ACTIVE_MINUTES', 5 * MINUTE_MS);  // default 5 minutes
// bd-bmc9a0.2 — ICT IAB row 32: a lesson recorded in the teacher app (IAB) that she never reflected on goes to her chat
// after 24 hours, not 12, while app_settings dc_iab_unreflected_report_24h is on (iab-unreflected-switch.js). Off, or
// for any other lesson, the 12 hours above stand. Overridable in minutes like the others, for a short test run.
const IAB_AUTO_COMPLETE_THRESHOLD_MS = _minutesFromEnv('COACHING_IAB_AUTO_COMPLETE_MINUTES', 24 * 60 * MINUTE_MS);  // default 24 hours
// bd-ehz254.69: a lesson nobody has touched for this long gets no reminder and no automatic report — weeks late, both
// confuse more than they help. The photo gate draws the same line (PHOTO_GATE_SWEEP_MAX_AGE_DAYS).
const COACHING_SWEEP_MAX_IDLE_MS = 7 * 24 * 60 * MINUTE_MS;
// bd-j3j4b: how long a session may sit at the photo / lesson-plan gate before we
// auto-advance it to a report (default 60 min). The photo/LP is optional.
const PHOTO_GATE_THRESHOLD_MS = _minutesFromEnv('COACHING_PHOTO_GATE_MINUTES', 60 * MINUTE_MS);
const { PHOTO_GATE_STATUSES, shouldAutoAdvancePhotoGate } = require('../shared/services/coaching/photo-gate-sweep');
// The reflection total comes from NUM_REFLECTIVE_QUESTIONS, never a literal.
// This worker told teachers "0/3 reflections" and promised "3 more questions"
// for months after the debrief was cut to one question.
const { reflectionProgress } = require('../shared/services/coaching/reflection-progress');

// Future: Reading assessment thresholds
// const READING_REMINDER_THRESHOLD_MS = 1 * 60 * 60 * 1000;  // 1 hour
// const READING_CANCEL_THRESHOLD_MS = 24 * 60 * 60 * 1000;   // 24 hours

/**
 * Main entry point - called by Railway Cron
 */
async function main() {
  const startTime = Date.now();
  console.log('============================================');
  console.log('🕐 Stale session worker started:', new Date().toISOString());
  console.log('============================================');

  try {
    // Process coaching sessions
    const coachingResults = await processStaleCoachingSessions();
    console.log('📊 Coaching results:', coachingResults);

    // bd-2417: recover sessions frozen at the confirmation gate.
    const stuckInitiatedResults = await processStuckInitiatedSessions();
    console.log('🔓 Stuck-initiated recovery:', stuckInitiatedResults);

    // bd-2378: purge old Soniox transcriptions + files so the account never
    // fills up (~2000) and starts failing every transcription. Best-effort —
    // never fails the cron.
    try {
      const sonioxResults = await runSonioxCleanup();
      console.log('🧹 Soniox cleanup:', sonioxResults);
    } catch (cleanupErr) {
      console.error('⚠️ Soniox cleanup failed (non-fatal):', cleanupErr.message);
    }

    // Future: Process reading assessments
    // const readingResults = await processStaleReadingAssessments();
    // console.log('📊 Reading results:', readingResults);

    const duration = Date.now() - startTime;
    console.log(`✅ Worker completed in ${duration}ms`);
    console.log('============================================');
    process.exit(0);
  } catch (error) {
    console.error('❌ Worker error:', error);
    logToFile('❌ Stale session worker error', { error: error.message, stack: error.stack });
    process.exit(1);
  }
}

/**
 * Process coaching sessions in 'conducting_conversation' status
 * @returns {Promise<object>} Results summary
 */
async function processStaleCoachingSessions() {
  const now = Date.now();
  let reminders = 0;
  let autoCompleted = 0;
  let skipped = 0;

  // bd-bmc9a0.2: one switch read per tick (30 s cache, fails closed).
  const iabOn = await IabUnreflectedSwitch.on();
  const autoCompleteMs = (session) => autoCompleteThresholdFor(session, iabOn);

  // Query sessions in conducting_conversation status. audio_url + observation_type say whether it is her own
  // portal (IAB) lesson (bd-bmc9a0.2) — two short columns.
  const { data: staleSessions, error } = await supabase
    .from('coaching_sessions')
    .select(`id, user_id, status, audio_url, observation_type, conversation_state, transcript_text, analysis_data, lesson_plan_text, reminder_sent_at, created_at, users!inner(name, phone_number)`)
    .eq('status', 'conducting_conversation')
    .order('created_at', { ascending: true });

  if (error) {
    throw new Error(`Failed to query stale sessions: ${error.message}`);
  }

  console.log(`📋 Found ${staleSessions?.length || 0} sessions in conducting_conversation`);

  // Meta bill cut NC5 (N1-12): ONE reminder per teacher per sweep. A teacher with
  // ten stale sessions got ten "incomplete coaching session" reminders in the same
  // minute (51 such bursts in a week). Only their NEWEST reminder-eligible session
  // is reminded; an older one is never reminded once a newer sibling has been —
  // otherwise the next tick would walk down the list one reminder at a time.
  const reminderPick = pickReminderSessions(staleSessions || [], now, autoCompleteMs);

  for (const session of staleSessions || []) {
    // Get last interaction time from conversation_state
    const lastInteraction = session.conversation_state?.last_interaction
      ? new Date(session.conversation_state.last_interaction).getTime()
      : new Date(session.created_at).getTime();

    const idleTime = now - lastInteraction;
    const idleHours = (idleTime / (1000 * 60 * 60)).toFixed(1);

    console.log(`  → Session ${session.id.substring(0, 8)}... idle for ${idleHours}h`);

    if (idleTime > COACHING_SWEEP_MAX_IDLE_MS) {
      console.log('    🗃 Too old to chase, left as it is');
      skipped++;
      continue;
    }

    // Check if user is currently active (don't interrupt)
    const isUserBusy = await checkUserActivity(session.user_id);
    if (isUserBusy) {
      console.log(`    ⏳ User active, skipping`);
      skipped++;
      continue;
    }

    // Phase 2: Auto-complete (12h threshold; 24h for an unreflected IAB lesson while the switch is on — bd-bmc9a0.2)
    const threshold = autoCompleteMs(session);
    if (idleTime >= threshold) {
      const iab = threshold !== COACHING_AUTO_COMPLETE_THRESHOLD_MS;
      console.log(`    🔄 Auto-completing (${idleHours}h > ${threshold / (60 * MINUTE_MS)}h threshold${iab ? ', IAB' : ''})`);
      if (await autoCompleteSession(session, { iab })) autoCompleted++;
      continue;
    }

    // Phase 1: Send reminder (2h threshold, not already sent)
    if (idleTime >= COACHING_REMINDER_THRESHOLD_MS && !session.reminder_sent_at) {
      if (!reminderPick.has(session.id)) {
        logToFile('📨 Coaching reminder folded — the teacher is reminded about their newest session only', {
          sessionId: session.id, userId: session.user_id,
        });
        skipped++;
        continue;
      }
      console.log(`    📨 Sending reminder (${idleHours}h > 2h threshold)`);
      if (await sendSessionReminder(session)) reminders++;
    }
  }

  return { total: staleSessions?.length || 0, reminders, autoCompleted, skipped };
}

/**
 * Meta bill cut NC5 (N1-12) — which sessions may get a reminder THIS sweep: per
 * teacher, the newest session that is reminder-eligible (idle past the reminder
 * threshold, short of auto-complete, not yet reminded) — and only if no NEWER
 * session of theirs has already been reminded. Pure: reads the rows the sweep
 * already holds, no extra query.
 * @returns {Set<string>} session ids
 */
function pickReminderSessions(sessions, nowMs = Date.now(), autoCompleteMs = () => COACHING_AUTO_COMPLETE_THRESHOLD_MS) {
  const createdMs = (s) => Date.parse(s.created_at || '') || 0;
  const idleMs = (s) => nowMs - (s.conversation_state?.last_interaction
    ? new Date(s.conversation_state.last_interaction).getTime()
    : createdMs(s));
  const newestReminded = new Map();   // user_id → newest created_at already reminded
  const newestEligible = new Map();   // user_id → newest eligible session
  for (const s of sessions) {
    if (s.reminder_sent_at) {
      newestReminded.set(s.user_id, Math.max(newestReminded.get(s.user_id) || 0, createdMs(s)));
      continue;
    }
    const idle = idleMs(s);
    if (idle < COACHING_REMINDER_THRESHOLD_MS || idle >= autoCompleteMs(s)) continue;
    const best = newestEligible.get(s.user_id);
    if (!best || createdMs(s) > createdMs(best)) newestEligible.set(s.user_id, s);
  }
  const pick = new Set();
  for (const [userId, s] of newestEligible) {
    if (createdMs(s) > (newestReminded.get(userId) || 0)) pick.add(s.id);
  }
  return pick;
}

/**
 * bd-bmc9a0.2 — how long this session waits for her reflection before its report goes to her chat.
 * 24 hours for her own portal (IAB) lesson while dc_iab_unreflected_report_24h is on; 12 hours for everything else
 * (WhatsApp-recorded lessons, a coach's observations, and every lesson while the switch is off).
 * @param {object} session  needs audio_url and observation_type
 * @param {boolean} iabOn
 */
function autoCompleteThresholdFor(session, iabOn) {
  if (!iabOn) return COACHING_AUTO_COMPLETE_THRESHOLD_MS;
  const { isPortalTeacherSession } = require('../shared/services/coaching/portal-coaching.service');
  return isPortalTeacherSession(session) ? IAB_AUTO_COMPLETE_THRESHOLD_MS : COACHING_AUTO_COMPLETE_THRESHOLD_MS;
}

/**
 * Check if user is currently active (don't interrupt them)
 * @param {string} userId - User UUID
 * @returns {Promise<boolean>} True if user is active
 */
async function checkUserActivity(userId) {
  const now = Date.now();

  // Check 1: Recent conversation activity
  const { data: recentConversation } = await supabase
    .from('conversations')
    .select('updated_at')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false })
    .limit(1)
    .single();

  if (recentConversation) {
    const lastActivity = new Date(recentConversation.updated_at).getTime();
    if (now - lastActivity < USER_ACTIVE_THRESHOLD_MS) {
      logToFile('User has recent conversation activity', {
        userId,
        lastActivity: recentConversation.updated_at
      });
      return true;
    }
  }

  // Check 2: Active reading assessment in progress
  const { data: activeReading } = await supabase
    .from('reading_assessments')
    .select('id, status')
    .eq('user_id', userId)
    .in('status', ['awaiting_audio', 'transcribing', 'analyzing'])
    .limit(1)
    .single();

  if (activeReading) {
    logToFile('User has active reading assessment', {
      userId,
      assessmentId: activeReading.id,
      status: activeReading.status
    });
    return true;
  }

  // Check 3: Another coaching session in active state. A row untouched for longer than the mid-flight watchdog's
  // ceiling is dead, not active (bd-ehz254.69): counting it silenced every later lesson of that teacher for good.
  const { data: activeCoaching } = await supabase
    .from('coaching_sessions')
    .select('id, status')
    .eq('user_id', userId)
    .in('status', ['transcribing', 'analyzing', 'awaiting_lesson_plan', 'generating_report'])
    .gt('updated_at', new Date(now - MIDFLIGHT_MAX_AGE_MS).toISOString())
    .limit(1)
    .single();

  if (activeCoaching) {
    logToFile('User has another active coaching session', {
      userId,
      sessionId: activeCoaching.id,
      status: activeCoaching.status
    });
    return true;
  }

  return false; // User is idle, safe to send reminder
}

/**
 * Extract context from session for user-friendly reminder
 * @param {object} session - Coaching session data
 * @returns {object} Context with topic and subject
 */
async function extractSessionContext(session) {
  // Strategy 1: Use lesson plan if available
  if (session.lesson_plan_text) {
    const lpPreview = session.lesson_plan_text.substring(0, 200);
    const topicMatch = lpPreview.match(/topic[:\s]+([^\n]+)/i);
    const subjectMatch = lpPreview.match(/subject[:\s]+([^\n]+)/i);

    if (topicMatch || subjectMatch) {
      return {
        topic: topicMatch?.[1]?.trim() || 'your lesson',
        subject: subjectMatch?.[1]?.trim() || null
      };
    }
  }

  // Strategy 2: Extract from transcript first meaningful content
  if (session.transcript_text) {
    const cleanedTranscript = session.transcript_text
      .replace(/\[\d+:\d+\]\s*(Teacher|Student)\s*\([A-Z]{2}\):\s*/gi, '')
      .trim();

    const words = cleanedTranscript.split(/\s+/).slice(0, 50);
    const topicPreview = words.join(' ') + '...';

    // Detect subject from keywords
    const subjectKeywords = {
      'math': ['number', 'add', 'subtract', 'multiply', 'equation', 'geometry', 'count'],
      'english': ['read', 'write', 'letter', 'word', 'sentence', 'story', 'alphabet'],
      'urdu': ['حروف', 'لفظ', 'جملہ', 'پڑھنا', 'لکھنا'],
      'science': ['plant', 'animal', 'body', 'experiment', 'observe', 'earth']
    };

    let detectedSubject = null;
    for (const [subject, keywords] of Object.entries(subjectKeywords)) {
      if (keywords.some(kw => cleanedTranscript.toLowerCase().includes(kw))) {
        detectedSubject = subject;
        break;
      }
    }

    return {
      topic: topicPreview,
      subject: detectedSubject
    };
  }

  // Strategy 3: Fallback to date
  const createdDate = new Date(session.created_at);
  return {
    topic: `your ${createdDate.toLocaleDateString()} classroom recording`,
    subject: null
  };
}

/**
 * Claim one row for this worker copy before it messages anyone.
 *
 * This sweep runs in EVERY copy of sqs-worker.js (one per replica, plus the video
 * worker), and the copies' 15-minute ticks line up because they all start at the
 * same deploy. A copy used to read "not yet reminded", send, and only then write —
 * so every copy that read before the first write sent its own message: ten
 * identical reminders to one teacher inside ten seconds was the normal case.
 *
 * The claim is a conditional UPDATE that only matches while the row is still in the
 * state the copy read it in, returning the rows it changed. One copy gets the row
 * back; every other copy gets nothing and moves on. Postgres serialises the two
 * UPDATEs, so this holds however the ticks interleave.
 *
 * @param {string} sessionId
 * @param {object} patch                 what to write
 * @param {Array<[string,string,*]>} guards  [['eq'|'is', column, value], ...]
 * @returns {Promise<boolean>} true = this copy owns the row now
 */
async function claimSession(sessionId, patch, guards, what) {
  let q = supabase.from('coaching_sessions').update(patch).eq('id', sessionId);
  for (const [op, col, val] of guards) q = op === 'is' ? q.is(col, val) : q.eq(col, val);
  const { data, error } = await q.select('id');
  if (error) {
    logToFile(`❌ ${what}: could not claim the session`, { sessionId, error: error.message }, 'error');
    return false;
  }
  if (!data || data.length === 0) {
    logToFile(`🤝 ${what}: another worker copy already has this session`, { sessionId });
    return false;
  }
  return true;
}

/**
 * Send reminder message for stale session
 * @param {object} session - Coaching session with user data
 * @returns {Promise<boolean>} true when the reminder reached WhatsApp
 */
async function sendSessionReminder(session) {
  try {
    // Claim first, send second: `reminder_sent_at` is written only by the copy that
    // wins, and only that copy sends. The conversation_state flag rides the same
    // write, as before.
    const claimedAt = new Date().toISOString();
    const claimed = await claimSession(session.id, {
      reminder_sent_at: claimedAt,
      conversation_state: {
        ...session.conversation_state,
        reminder_sent: true,
        reminder_sent_at: claimedAt,
      },
    }, [['is', 'reminder_sent_at', null], ['eq', 'status', 'conducting_conversation']], 'Coaching reminder');
    if (!claimed) return false;

    const context = await extractSessionContext(session);
    const progress = reflectionProgress(session.conversation_state?.questions_answered);
    const questionsAnswered = progress.answered;
    const questionsRemaining = progress.remaining;

    // Build contextual message
    let reminderText;

    if (context.subject) {
      reminderText = `Hi ${firstNameOf(session.users) || 'there'}! 👋\n\n` +
        `You have an incomplete coaching session for your ${context.subject} lesson` +
        (questionsAnswered > 0
          ? ` (${progress.label} reflections completed).\n\n`
          : `.\n\n`) +
        `Ready to continue? I just have ${questionsRemaining} more question${questionsRemaining === 1 ? '' : 's'} for you!`;
    } else {
      reminderText = `Hi ${firstNameOf(session.users) || 'there'}! 👋\n\n` +
        `You started a coaching session but didn't finish the reflective conversation.\n\n` +
        (questionsAnswered > 0
          ? `✅ Progress: ${progress.label} questions answered\n\n`
          : '') +
        `Would you like to continue and get your personalized feedback?`;
    }

    // Send interactive message with buttons
    const sent = await WhatsAppService.sendInteractiveButtons(session.users.phone_number, {
      body: reminderText,
      buttons: [
        { id: `coaching_continue_${session.id}`, title: 'Continue Now' },
        { id: `coaching_finish_${session.id}`, title: 'Get Report Now' }
      ]
    });

    if (!sent) {
      // WhatsApp refused. Give the claim back — only if it is still ours — so the
      // next tick tries again instead of this teacher never hearing.
      const { error: releaseError } = await supabase
        .from('coaching_sessions')
        .update({ reminder_sent_at: null })
        .eq('id', session.id)
        .eq('reminder_sent_at', claimedAt);
      if (releaseError) {
        logToFile('❌ Coaching reminder: could not release the claim after a refused send', {
          sessionId: session.id, error: releaseError.message,
        }, 'error');
      }
      logToFile('❌ Failed to send reminder', {
        sessionId: session.id,
        error: 'WhatsApp did not accept the reminder; claim released for the next tick',
      }, 'error');
      return false;
    }

    // Ids and counts only: the topic this used to carry was the opening words of the
    // classroom transcript, and lesson speech does not belong in the logs.
    logToFile('📨 Coaching reminder sent', {
      sessionId: session.id,
      userId: session.user_id,
      questionsAnswered,
    });
    return true;
  } catch (error) {
    logToFile('❌ Failed to send reminder', {
      sessionId: session.id,
      error: error.message
    }, 'error');
    return false;
  }
}

/**
 * Auto-complete session with partial report
 * @param {object} session - Coaching session with user data
 * @returns {Promise<boolean>} true when THIS worker copy completed it
 */
async function autoCompleteSession(session, { iab = false } = {}) {
  try {
    const progress = reflectionProgress(session.conversation_state?.questions_answered);
    const questionsAnswered = progress.answered;

    logToFile('🔄 Auto-completing stale coaching session', {
      sessionId: session.id,
      questionsAnswered,
      totalQuestions: progress.total
    });

    // 1. Update conversation state to mark as auto-completed
    const updatedState = {
      ...session.conversation_state,
      current_state: 'AUTO_COMPLETED',
      auto_completed: true,
      auto_completed_at: new Date().toISOString(),
      reflective_skipped: progress.isPartial,
      questions_at_completion: questionsAnswered,
      // bd-bmc9a0.2: her IAB lesson, sent after 24 hours — the report's caption says she did not reflect on it
      // (report-generator _heroCaptionLines). Only when the switch made it wait the 24 hours.
      ...(iab ? { auto_completed_via: 'iab_24h' } : {}),
    };

    // The status move IS the claim: it only matches while the session is still
    // waiting on the teacher. The copy that moves it queues the report and tells
    // the teacher; a copy that finds it already moved (another copy, or the
    // teacher's own "Get report now") does neither.
    const claimed = await claimSession(session.id, {
      conversation_state: updatedState,
      status: 'generating_report'
    }, [['eq', 'status', 'conducting_conversation']], 'Auto-complete');
    if (!claimed) return false;

    // 2. Queue report generation with partial flag
    await CoachingJobQueueService.queueReport(session.id, {
      from: session.users.phone_number,
      partial: progress.isPartial,
      autoCompleted: true
    });

    // 3. No separate notice (Meta bill cut NC5 / N2-U02). It used to be its own
    // English text ("I noticed you didn't get back to complete your coaching
    // session… generating your report now"); the same fact now rides as one line
    // on the report image's caption, in their language (report-generator,
    // `autoCompleted` → reportCaption_autoCompleted*), and "the report is coming"
    // is said by Step 4/5.
    logToFile('✅ Auto-complete initiated', {
      sessionId: session.id,
      questionsAnswered,
      notificationSent: false,
      noticeOn: 'report_caption',
    });
    return true;
  } catch (error) {
    logToFile('❌ Failed to auto-complete session', {
      sessionId: session.id,
      error: error.message
    }, 'error');
    return false;
  }
}

/**
 * Read-only CLI: print what the undelivered sweep's first tick WOULD do.
 *
 *   node workers/stale-session.worker.js --dry-run-undelivered
 *
 * Writes nothing, sends nothing, and ignores the kill switch — the point is to
 * read the plan before arming it, because the first real tick acts on a backlog
 * that has never been swept.
 */
async function dryRunUndeliveredCli() {
  console.log('============================================');
  console.log('Undelivered observations — DRY RUN. No writes, no messages.');
  console.log('============================================');
  try {
    const out = await dryRunUndeliveredReports();
    console.log(JSON.stringify(out, null, 2));
    if (out.queryFailed) console.error('one or more candidate reads FAILED — the tally is incomplete');
    if (out.ceilingHit) console.error('page ceiling hit — more candidates than one tick can read');
    process.exit(out.queryFailed ? 1 : 0);
  } catch (error) {
    console.error('dry run failed:', error.message);
    process.exit(1);
  }
}

// Gated — requiring this file as a library (e.g. from a test harness) does
// NOT fire the stale-session sweep. To run the sweep manually, invoke the
// exported `main` function.
if (require.main === module) {
  if (process.argv.includes('--dry-run-undelivered')) {
    // Deferred by one tick ON PURPOSE. This guard sits ABOVE the sweeps' own
    // `const` declarations, so calling straight into the dry run reads them
    // inside their temporal dead zone and dies with "Cannot access
    // UNDELIVERED_MAX_PAGES before initialization". `main()` gets away with it
    // only because its first `await` yields before it touches any of them.
    setImmediate(dryRunUndeliveredCli);
  } else {
    main();
  }
}

/**
 * bd-2417 (row 13): recover coaching sessions frozen at the confirmation gate
 * ('initiated' / AWAITING_CONFIRMATION). Past a grace window we proceed with the
 * recording (auto-confirm → queue transcription) so the teacher still gets her
 * report; if the audio is too old to still exist, mark it abandoned. This is
 * what stops Sidra's 16-min recording sitting frozen with "still analyzing".
 */
async function processStuckInitiatedSessions() {
  const { data: stuck } = await supabase
    .from('coaching_sessions')
    .select('id, user_id, status, created_at, audio_id, users!inner(phone_number, name, preferred_language)')
    .eq('status', 'initiated')
    .order('created_at', { ascending: true })
    .limit(50);

  let confirmed = 0; let abandoned = 0; let skipped = 0;
  for (const session of (stuck || [])) {
    const decision = classifyStuckInitiatedSession(session);
    if (decision.action === 'skip') { skipped += 1; continue; }

    try {
      if (decision.action === 'auto_confirm') {
        // The status move is the claim (see claimSession): only the copy that moves
        // the session out of 'initiated' queues the transcription and tells her.
        const claimed = await claimSession(session.id, {
          status: 'confirmed',
          confirmed_at: new Date().toISOString(),
          conversation_state: { current_state: 'AWAITING_ANALYSIS' },
          updated_at: new Date().toISOString(),
        }, [['eq', 'status', 'initiated']], 'Confirmation-gate recovery');
        if (!claimed) { skipped += 1; continue; }
        // Meta bill cut NC5 (N2-C18): ONE message, in THEIR language, that also
        // carries the wait Step 1/5 used to announce seconds later ("up to 15
        // minutes — no need to wait here…"). It goes first, and the job is told
        // Step 1/5 is said only when it actually went out.
        const { resolveUx, clampLanguage } = require('../shared/config/ux-strings');
        const gateName = firstNameOf(session.users);
        const noticeSent = await WhatsAppService.sendMessage(
          session.users.phone_number,
          resolveUx(gateName ? 'coachingConfirmGateProceeding' : 'coachingConfirmGateProceedingNoName', {
            language: clampLanguage(session.users.preferred_language),
            params: gateName ? { name: gateName } : {},
          }),
        );
        await CoachingJobQueueService.queueTranscription(session.id, {
          from: session.users.phone_number,
          audioId: session.audio_id,
          ...(noticeSent ? { step1Announced: true } : {}),
        });
        confirmed += 1;
        logToFile('🔄 Stuck confirmation-gate session auto-proceeded', { sessionId: session.id, reason: decision.reason });
      } else if (decision.action === 'abandon') {
        await supabase.from('coaching_sessions').update({
          status: 'abandoned',
          error_message: `Confirmation gate: ${decision.reason} (bd-2417)`,
          updated_at: new Date().toISOString(),
        }).eq('id', session.id);
        abandoned += 1;
        logToFile('🚫 Stuck confirmation-gate session abandoned', { sessionId: session.id, reason: decision.reason });
      }
    } catch (err) {
      logToFile('⚠️ Failed to recover stuck initiated session', { sessionId: session.id, error: err.message });
    }
  }
  return { total: (stuck || []).length, confirmed, abandoned, skipped };
}


/** One replica sweeps at a time. Six of them multiply every message sent. */
const UNTAPPED_SWEEP_LOCK = 'observe-untapped-sweep';
const UNTAPPED_SWEEP_LOCK_TTL_SECONDS = 10 * 60;
/** Rows per read. The candidate set is 61 today; the paging is the guarantee. */
const UNTAPPED_PAGE_SIZE = 200;
/** 5,000 candidates. Past this the sweep says so instead of silently stopping. */
const UNTAPPED_MAX_PAGES = 25;

/** Reports acted on in ONE tick. A backlog drains over ticks, never in one. */
function untappedMaxPerTick() {
  const n = Number(process.env.OBSERVE_UNTAPPED_MAX_PER_TICK);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 25;
}

/**
 * Read every report still waiting on a tap, oldest first.
 *
 * bd-n6fl1. The previous read was `.limit(500)` with NO `.order()`, over a pool
 * of 1,518 rows growing ~500 a week. An unordered limit returns whichever rows
 * the planner hands back, so once the pool crossed 500 the overdue reports fell
 * outside the slice and stayed outside it: measured on prod 2026-09-08, 31 of 31
 * overdue reports invisible, 0 visible, every one at heap rank >= 505.
 *
 * Ordering alone does not fix that — oldest-500-of-a-growing-pool re-reads the
 * same settled rows for ever and still never reaches the new ones. What fixes it
 * is asking for the ACTIONABLE rows: the three JSON-path predicates below narrow
 * 1,518 to 61, and because every action we take writes `nudged_at` or
 * `gave_up_at`, the set drains instead of cycling. The paging is then real
 * progression rather than a fixed window, and the classifier still decides in JS
 * so a drifting operator can only ever cost us rows, never send a wrong message.
 *
 * The narrow projection from bd-mwn4j is untouched: `analysis_data` is a ~62 KB
 * JSONB per row and pulling it whole is what OOM-wedged prod on 24/25 Aug.
 *
 * Load math, measured against prod via PostgREST on 2026-09-08:
 *   before — 500 rows x 1.3 KB = 616 KB, 0.78 s, x6 replicas x4/hr = 15 MB/hr
 *   after  —  61 rows x 1.3 KB =  76 KB, 1.33 s, x1 replica  x4/hr = 0.3 MB/hr
 * The query is slower per run (it evaluates the predicate over the whole
 * `leader_observation` set rather than stopping at the first 500) and ~50x
 * cheaper per hour, because single-flight removes the replica multiplier. That
 * per-run cost grows with the pool; a partial index on the delivery status is
 * what removes it, and is filed rather than smuggled in here.
 */
async function readUntappedCandidates(tally) {
  const rows = [];
  for (let page = 0; page < UNTAPPED_MAX_PAGES; page += 1) {
    const from = page * UNTAPPED_PAGE_SIZE;
    // eslint-disable-next-line no-await-in-loop
    const { data, error } = await supabase
      .from('coaching_sessions')
      .select('id, teacher_delivery:analysis_data->teacher_delivery')
      .eq('observation_type', 'leader_observation')
      .not('status', 'in', require('../shared/services/coaching/session-terminal').TERMINAL_IN_FILTER)
      .not('analysis_data->teacher_delivery', 'is', null)
      .eq('analysis_data->teacher_delivery->>status', 'awaiting_teacher_tap')
      .is('analysis_data->teacher_delivery->>tapped_at', null)
      .is('analysis_data->teacher_delivery->>gave_up_at', null)
      .order('analysis_data->teacher_delivery->>template_sent_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + UNTAPPED_PAGE_SIZE - 1);
    if (error) {
      logToFile('⚠️ untapped sweep: query failed', { page, error: error.message });
      tally.queryFailed = true;
      return rows;
    }
    const batch = data || [];
    rows.push(...batch);
    tally.pages = page + 1;
    if (batch.length < UNTAPPED_PAGE_SIZE) return rows;
    if (page + 1 === UNTAPPED_MAX_PAGES) {
      // Never stop silently. THIS is the line whose absence hid six blind days.
      logToFile('⚠️ untapped sweep: page ceiling hit — more candidates than one tick can read', {
        pages: UNTAPPED_MAX_PAGES, read: rows.length,
      });
      tally.ceilingHit = true;
    }
  }
  return rows;
}

/**
 * Reports still waiting on a teacher's tap.
 *
 * A cold teacher gets a template she must tap before the report itself can be
 * sent. The planner (observe-untapped.service) decides; observe-send executes.
 * It is deliberately bounded — one nudge, then we stop and tell the coach — per
 * the operator's instruction not to trap anyone in an endless chase.
 *
 * Periodic-job contract (database-engineering §2), which this job now meets:
 *   J1 single-flight — one Redis lock, so six replicas send one set of messages
 *   J2 per-tick cap, oldest first — a backlog drains over ticks
 *   J3 narrow reads — the teacher_delivery slice only, never the whole JSONB
 *   J4 kill switch — OBSERVE_UNTAPPED_SWEEP_OFF=1 (unset = ON)
 *   J5 idempotent, notify-once — nudged_at / gave_up_at are written on the row
 *   J6 age ceiling — anything unchased past the ceiling is closed SILENTLY
 *   J7 a per-tick log line, every tick, including the ticks that found nothing
 */
async function processUntappedReports() {
  const tally = {
    total: 0, found: 0, scanned: 0, nudged: 0, gaveUp: 0, expired: 0,
    skipped: 0, failed: 0, remaining: 0, pages: 0,
  };

  // J4. Unset = ON: a sweep that fails open is the safer direction, because the
  // failure mode we are fixing is the one where nobody is ever told anything.
  if (process.env.OBSERVE_UNTAPPED_SWEEP_OFF === '1') {
    logToFile('🔔 untapped sweep off', { ...tally, reason: 'OBSERVE_UNTAPPED_SWEEP_OFF=1' });
    return { ...tally, disabled: true };
  }

  // J1. Required lazily so this worker keeps loading in tests and one-shot runs
  // that never reach the sweep.
  const RedisService = require('../shared/services/cache/railway-redis.service');
  const lockId = `${process.pid}-${Date.now()}`;
  const gotLock = await RedisService.acquireLock(
    UNTAPPED_SWEEP_LOCK, lockId, UNTAPPED_SWEEP_LOCK_TTL_SECONDS,
  );
  if (!gotLock) {
    // acquireLock fails CLOSED when the cache is unreachable: no lock, no sweep.
    // The right direction — a nudge not sent this tick is sent next tick, a nudge
    // sent six times cannot be unsent — but it must never be silent.
    logToFile('🔔 untapped sweep skipped — lock held elsewhere or cache unreachable', tally);
    return { ...tally, skippedLocked: true };
  }

  try {
    return await runUntappedSweep(tally);
  } finally {
    await RedisService.releaseLock(UNTAPPED_SWEEP_LOCK, lockId).catch(() => {});
  }
}

async function runUntappedSweep(tally) {
  const startedAt = Date.now();
  const ObserveSend = require('../shared/services/observe/observe-send.service');
  const { classifyUntappedDelivery } = require('../shared/services/observe/observe-untapped.service');

  const rows = await readUntappedCandidates(tally);
  tally.scanned = rows.length;

  // The server narrowed; the planner still decides. If the JSON operators ever
  // drift and stop filtering, this catches it rather than acting on the wrong rows.
  const offContract = rows.filter((r) => (r.teacher_delivery || {}).status !== 'awaiting_teacher_tap');
  if (offContract.length) {
    logToFile('⚠️ untapped sweep: rows came back that the query should have excluded', {
      scanned: rows.length, offContract: offContract.length,
    });
  }

  const actionable = rows.filter((r) => classifyUntappedDelivery(r.teacher_delivery || {}).action !== 'skip');
  tally.found = actionable.length;
  tally.total = actionable.length;
  tally.skipped = rows.length - actionable.length;

  // J2. Oldest first, capped. The read is already ordered by template_sent_at, so
  // the cap takes the reports that have been waiting longest.
  const cap = untappedMaxPerTick();
  const batch = actionable.slice(0, cap);
  tally.remaining = actionable.length - batch.length;

  for (const row of batch) {
    try {
      // eslint-disable-next-line no-await-in-loop
      const decision = await ObserveSend.processUntappedDelivery(row.id);
      if (decision.action === 'nudge') tally.nudged += 1;
      else if (decision.action === 'give_up') tally.gaveUp += 1;
      else if (decision.action === 'expire') tally.expired += 1;
      else tally.skipped += 1;
    } catch (err) {
      tally.failed += 1;
      logToFile('⚠️ untapped sweep: failed on one report', { sessionId: row.id, error: err.message });
    }
  }

  // J7. EVERY tick, not only the ones with work. The old line fired only when
  // candidates > 0, so six days of seeing nothing looked exactly like six days of
  // there being nothing to see.
  logToFile('🔔 untapped sweep done', { ...tally, ms: Date.now() - startedAt });
  return tally;
}

// ── Undelivered observations ───────────────────────────────────────────
//
// Three delivery states are written and read by nothing: `awaiting_confirm`
// (the coach saw the preview and tapped neither Send nor Cancel), `previewing`
// (the render was queued and she left), and a finished observation with no
// `teacher_delivery` key at all (she never opened the send flow). They are
// sub-states of `analysis_data` on a session whose own `status` is already
// terminal, and the only sweep that reads inside `teacher_delivery` narrows to
// `awaiting_teacher_tap` in the query itself — so they are structurally
// invisible, not missed by a filter.
//
// Measured read-only on production 15 Sep: of 2,499 finished coach
// observations, 465 have no delivery record, 62 sit at `awaiting_confirm` and
// 12 at `previewing`. 539 reports across 51 coaches, median age 14.4 days, and
// 13-26 fresh ones every day.
//
// Explicitly NOT ours: `awaiting_observer_review` (its own owner, mid-fix) and
// `awaiting_teacher_tap` (the untapped sweep). Two sweeps on one row is how a
// coach gets told two contradictory things about one observation in one tick.

const UNDELIVERED_SWEEP_LOCK = 'observe-undelivered-sweep';
const UNDELIVERED_SWEEP_LOCK_TTL_SECONDS = 10 * 60;
/** Rows per read. The candidate set is 539 today; the paging is the guarantee. */
const UNDELIVERED_PAGE_SIZE = 200;
/** 5,000 candidates per state. Past this the sweep says so rather than stopping. */
const UNDELIVERED_MAX_PAGES = 25;
const UNDELIVERED_FINISHED_STATUSES = ['completed', 'observer_review_complete'];

/** Reports acted on in ONE tick. A backlog drains over ticks, never in one. */
function undeliveredMaxPerTick() {
  const n = Number(process.env.OBSERVE_UNDELIVERED_MAX_PER_TICK);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 25;
}

/**
 * Silent expires allowed in ONE tick, counted SEPARATELY from the messages.
 *
 * 407 of today's 539 rows classify as expire. Those send nothing, so the
 * message cap does not bound them — but 407 rows closed in one tick is one tick
 * performing a migration, and if the classification is wrong there is no
 * intermediate state at which anyone notices. Its own ceiling means the first
 * real tick is small enough to read in the log before the next one runs.
 */
function undeliveredMaxExpirePerTick() {
  const n = Number(process.env.OBSERVE_UNDELIVERED_MAX_EXPIRE_PER_TICK);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 50;
}

/**
 * The three candidate reads, each narrow.
 *
 * `analysis_data` on an observation is the fattest JSONB in this database and
 * pulling it whole for a page of rows is what OOM-wedged production on two
 * consecutive nights: fat columns are TOAST-stored, so selecting one detoasts
 * and ships the whole blob and memory cost is rows x blob. Each query here
 * projects the slice it consumes plus the four scalars the planner and the CAS
 * need — and nothing else, in particular no `users(...)` join the executor
 * would only re-read anyway.
 *
 * Load math, against today's prod population:
 *   3 queries x up to 200 rows x ~1.3 KB = 780 KB worst case per tick,
 *   x1 replica (single-flight removes the multiplier) x4 ticks/hr = 3 MB/hour.
 * Selecting `analysis_data` whole instead would be 539 x ~62 KB = 33 MB per
 * tick, which is the wedge.
 */
async function readUndeliveredCandidates(tally) {
  const PROJECTION = 'id, status, updated_at, created_at, observer_user_id, '
    + 'teacher_delivery:analysis_data->teacher_delivery';
  // One query per owned state. The no-record case has no status string to match
  // on, so it cannot share a query with the other two.
  const lanes = [
    { name: 'awaiting_confirm', apply: (q) => q.eq('analysis_data->teacher_delivery->>status', 'awaiting_confirm') },
    { name: 'previewing', apply: (q) => q.eq('analysis_data->teacher_delivery->>status', 'previewing') },
    { name: 'no_record', apply: (q) => q.is('analysis_data->teacher_delivery', null) },
  ];

  const rows = [];
  for (const lane of lanes) {
    for (let page = 0; page < UNDELIVERED_MAX_PAGES; page += 1) {
      const from = page * UNDELIVERED_PAGE_SIZE;
      let q = supabase
        .from('coaching_sessions')
        .select(PROJECTION)
        .eq('observation_type', 'leader_observation')
        .in('status', UNDELIVERED_FINISHED_STATUSES);
      q = lane.apply(q);
      // Oldest first, then id — an unstable order re-reads one page forever and
      // the tail of the backlog is never seen.
      // eslint-disable-next-line no-await-in-loop
      const { data, error } = await q
        .order('updated_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, from + UNDELIVERED_PAGE_SIZE - 1);
      if (error) {
        logToFile('⚠️ undelivered sweep: query failed', { lane: lane.name, page, error: error.message });
        tally.queryFailed = true;
        break;
      }
      const batch = data || [];
      rows.push(...batch);
      tally.pages = (tally.pages || 0) + 1;
      if (batch.length < UNDELIVERED_PAGE_SIZE) break;
      if (page + 1 === UNDELIVERED_MAX_PAGES) {
        // Never stop silently. A ceiling hit that logs nothing is six blind days.
        logToFile('⚠️ undelivered sweep: page ceiling hit — more candidates than one tick can read', {
          lane: lane.name, pages: UNDELIVERED_MAX_PAGES, read: rows.length,
        });
        tally.ceilingHit = true;
      }
    }
  }
  return rows;
}

/**
 * Finished observations whose report never reached the teacher.
 *
 * Periodic-job contract, which this job meets:
 *   J1 single-flight — one Redis lock, so six replicas send one set of messages
 *   J2 per-tick cap, oldest first — plus a SEPARATE ceiling on silent expires
 *   J3 narrow reads — the teacher_delivery slice, never the whole JSONB
 *   J4 kill switch — OBSERVE_UNDELIVERED_SWEEP_OFF; UNSET = OFF (see below)
 *   J5 idempotent, notify-once — reminded_at / gave_up_at on the row, CAS-claimed
 *   J6 age ceiling — anything unchased past the ceiling is closed SILENTLY
 *   J7 a per-tick log line, every tick, including the ticks that found nothing
 *
 * J4 defaults the OTHER WAY from its sibling, deliberately. The untapped sweep
 * fails open because its failure mode is silence. This one's first tick acts on
 * a 539-row backlog that has never been swept, 407 of which it would close, so
 * its failure mode is a bulk write nobody asked for. It ships dark: the
 * operator reads a dry-run tally of what the first tick WOULD do, then sets
 * OBSERVE_UNDELIVERED_SWEEP_OFF=0 to arm it.
 */
async function processUndeliveredReports() {
  const tally = {
    total: 0, found: 0, scanned: 0, reminded: 0, gaveUp: 0, expired: 0,
    skipped: 0, failed: 0, remaining: 0, pages: 0, expireCapped: 0,
  };

  const off = process.env.OBSERVE_UNDELIVERED_SWEEP_OFF;
  const enabled = off !== undefined && String(off).trim() === '0';
  if (!enabled) {
    logToFile('🔔 undelivered sweep off', {
      ...tally,
      reason: off === undefined
        ? 'not enabled (set OBSERVE_UNDELIVERED_SWEEP_OFF=0 to arm)'
        : 'OBSERVE_UNDELIVERED_SWEEP_OFF is not 0',
    });
    return { ...tally, disabled: true };
  }

  // J1. Required lazily so this worker keeps loading in tests and one-shot runs
  // that never reach the sweep.
  const RedisService = require('../shared/services/cache/railway-redis.service');
  const lockId = `${process.pid}-${Date.now()}`;
  const gotLock = await RedisService.acquireLock(
    UNDELIVERED_SWEEP_LOCK, lockId, UNDELIVERED_SWEEP_LOCK_TTL_SECONDS,
  );
  if (!gotLock) {
    // acquireLock fails CLOSED when the cache is unreachable: no lock, no sweep.
    // A reminder not sent this tick is sent next tick; one sent six times cannot
    // be unsent. But it must never be silent.
    logToFile('🔔 undelivered sweep skipped — lock held elsewhere or cache unreachable', tally);
    return { ...tally, skippedLocked: true };
  }

  try {
    return await runUndeliveredSweep(tally);
  } finally {
    await RedisService.releaseLock(UNDELIVERED_SWEEP_LOCK, lockId).catch(() => {});
  }
}

async function runUndeliveredSweep(tally) {
  const startedAt = Date.now();
  const ObserveSend = require('../shared/services/observe/observe-send.service');
  const { classifyUndelivered } = require('../shared/services/observe/observe-undelivered.service');

  const rows = await readUndeliveredCandidates(tally);
  tally.scanned = rows.length;

  const candidateOf = (r) => ({
    deliveryStatus: (r.teacher_delivery || {}).status,
    sessionStatus: r.status,
    finishedAt: r.updated_at || r.created_at,
    reminded_at: (r.teacher_delivery || {}).reminded_at,
    reminder_count: (r.teacher_delivery || {}).reminder_count,
    gave_up_at: (r.teacher_delivery || {}).gave_up_at,
  });

  // The server narrowed; the planner still decides. If the JSON operators ever
  // drift and stop filtering, this catches it rather than acting on wrong rows.
  const actionable = rows.filter((r) => classifyUndelivered(candidateOf(r)).action !== 'skip');
  tally.found = actionable.length;
  tally.total = actionable.length;
  tally.skipped = rows.length - actionable.length;

  // J2. Oldest first, capped. The read is already ordered by updated_at.
  const cap = undeliveredMaxPerTick();
  const batch = actionable.slice(0, cap);
  tally.remaining = actionable.length - batch.length;

  const expireCap = undeliveredMaxExpirePerTick();
  for (const row of batch) {
    // The separate expire ceiling is enforced here rather than in the planner,
    // because it is a property of this tick and not of the row.
    if (tally.expired >= expireCap
        && classifyUndelivered(candidateOf(row)).action === 'expire') {
      tally.expireCapped += 1;
      tally.remaining += 1;
      continue;
    }
    try {
      // eslint-disable-next-line no-await-in-loop
      const decision = await ObserveSend.processUndeliveredDelivery(row.id);
      if (decision.action === 'remind') tally.reminded += 1;
      else if (decision.action === 'give_up') tally.gaveUp += 1;
      else if (decision.action === 'expire') tally.expired += 1;
      else tally.skipped += 1;
    } catch (err) {
      tally.failed += 1;
      logToFile('⚠️ undelivered sweep: failed on one report', { sessionId: row.id, error: err.message });
    }
  }

  // J7. EVERY tick, not only the ones with work — six days of seeing nothing
  // must not look identical to six days of there being nothing to see. The
  // actions are counted separately so a tick of 400 expires is never read as
  // 400 messages.
  logToFile('🔔 undelivered sweep done', { ...tally, ms: Date.now() - startedAt });
  return tally;
}

/**
 * Read-only: what the first tick WOULD do, per action, without doing any of it.
 *
 * The first tick on prod acts on a backlog that has never been swept, so the
 * operator reads this before the sweep is armed. Runs whatever the kill switch
 * says, because it writes nothing and sends nothing.
 */
async function dryRunUndeliveredReports(nowMs = Date.now()) {
  const { classifyUndelivered } = require('../shared/services/observe/observe-undelivered.service');
  const tally = { pages: 0 };
  const rows = await readUndeliveredCandidates(tally);

  const byAction = {};
  const byState = {};
  const remindCoaches = new Set();
  const coaches = new Set();
  for (const r of rows) {
    const td = r.teacher_delivery || {};
    const state = td.status || 'no_record';
    byState[state] = (byState[state] || 0) + 1;
    const { action, reason } = classifyUndelivered({
      deliveryStatus: td.status,
      sessionStatus: r.status,
      finishedAt: r.updated_at || r.created_at,
      reminded_at: td.reminded_at,
      reminder_count: td.reminder_count,
      gave_up_at: td.gave_up_at,
    }, nowMs);
    const key = action === 'skip' ? `skip/${reason}` : action;
    byAction[key] = (byAction[key] || 0) + 1;
    if (r.observer_user_id) coaches.add(r.observer_user_id);
    if (action === 'remind' || action === 'give_up') remindCoaches.add(r.observer_user_id);
  }

  const messagesUncapped = (byAction.remind || 0) + (byAction.give_up || 0);
  return {
    scanned: rows.length,
    byState,
    byAction,
    coachesInPopulation: coaches.size,
    coachesWhoWouldBeMessaged: remindCoaches.size,
    messagesIfUncapped: messagesUncapped,
    messagesOnFirstTick: Math.min(messagesUncapped, undeliveredMaxPerTick()),
    expiresIfUncapped: byAction.expire || 0,
    expiresOnFirstTick: Math.min(byAction.expire || 0, undeliveredMaxExpirePerTick()),
    caps: {
      maxPerTick: undeliveredMaxPerTick(),
      maxExpirePerTick: undeliveredMaxExpirePerTick(),
    },
    pages: tally.pages,
    ceilingHit: !!tally.ceilingHit,
    queryFailed: !!tally.queryFailed,
  };
}

/**
 * Run every recovery sweep WITHOUT process.exit — for the always-on sqs-worker
 * to call on its interval (NIETE has no Railway Cron, so the standalone main()
 * never fires here). main() wraps this for a standalone/cron invocation.
 */
async function runRecovery() {
  const coaching = await processStaleCoachingSessions();
  const stuckInitiated = await processStuckInitiatedSessions();
  // Never let one sweep's failure hide the others.
  let untapped = { total: 0 };
  try {
    untapped = await processUntappedReports();
  } catch (err) {
    logToFile('⚠️ untapped sweep threw (non-blocking)', { error: err.message });
  }
  let undelivered = { total: 0 };
  try {
    undelivered = await processUndeliveredReports();
  } catch (err) {
    logToFile('⚠️ undelivered sweep threw (non-blocking)', { error: err.message });
  }
  let photoGate = { found: 0, advanced: 0 };
  try {
    photoGate = await processStuckPhotoGateSessions();
  } catch (err) {
    logToFile('⚠️ photo-gate sweep threw (non-blocking)', { error: err.message });
  }
  let midFlight = { total: 0 };
  try {
    midFlight = await processStuckMidFlightSessions();
  } catch (err) {
    logToFile('⚠️ mid-flight watchdog threw (non-blocking)', { error: err.message });
  }
  // bd-aqotzx — a portal recording that did not sound like a class, unanswered for 24 hours: closed, no report.
  let classCheck = { found: 0, closed: 0 };
  try {
    classCheck = await require('../shared/services/coaching/portal-class-check').closeUnanswered();
    if (classCheck.closed) logToFile('🧭 class check: closed unanswered sessions', classCheck);
  } catch (err) {
    logToFile('⚠️ class-check sweep threw (non-blocking)', { error: err.message });
  }
  return { coaching, stuckInitiated, untapped, undelivered, photoGate, midFlight, classCheck };
}

/**
 * bd-h9gnk — the mid-flight watchdog. A session untouched for >45 min in any
 * processing status (transcribing → generating_report) gets ONE retry from the
 * phase it died in (stamped into analysis_data.watchdog so it can never loop);
 * a spent retry fails the session LOUDLY and tells the teacher to resend.
 *
 * bd-go4tl: observations are IN this sweep now. They were excluded at the query,
 * deferring to a "bd-tju8f sweep" that does not exist, so an observation that
 * died between transcribing and generating_report had nothing watching it — the
 * coach's only lever was tapping the row, which refused, while telling her the
 * team had been notified. Nobody was. Identity is the one thing that differs:
 * on a bound observation every message and job callback goes to the COACH. The
 * observed teacher never started this and must never hear about it; if the coach
 * cannot be resolved we go silent rather than message the wrong person.
 */
/**
 * bd-go4tl — who the mid-flight watchdog should talk to about this session.
 * Teacher session: the teacher. Bound observation: the COACH, in the COACH's
 * language. Coach unresolvable: nobody (better silent than the wrong person —
 * the same call the photo-gate sweep already makes).
 */
async function resolveMidFlightRecipient(session) {
  // Language resolution goes through observeLang, the single owner — never a
  // local `|| 'en'` floor (language-protocol: language is data, not code).
  const { observeLang } = require('../shared/services/observe/observe-strings');
  const u = session.users || {};
  const isObservation = session.observation_type === 'leader_observation'
    && !!session.observer_user_id && session.observer_user_id !== session.user_id;
  if (!isObservation) {
    return { phone: u.phone_number, name: u.name, lang: observeLang(u), isObservation: false };
  }
  const { data: coach } = await supabase
    .from('users').select('phone_number, preferred_language, name')
    .eq('id', session.observer_user_id).maybeSingle();
  if (!coach || !coach.phone_number) {
    logToFile('⚠️ mid-flight watchdog: could not resolve the coach — staying silent', {
      sessionId: session.id, observerUserId: session.observer_user_id }, 'error');
    return { phone: null, name: null, lang: observeLang(null), isObservation: true };
  }
  return { phone: coach.phone_number, name: coach.name, lang: observeLang(coach), isObservation: true };
}

async function processStuckMidFlightSessions() {
  const { getCoachingMessage } = require('../shared/config/coaching-messages');
  const { observeStrings } = require('../shared/services/observe/observe-strings');
  const { MIDFLIGHT_MAX_AGE_MS } = require('../shared/services/coaching/coaching-stale-recovery');
  const staleBefore = new Date(Date.now() - 45 * 60 * 1000).toISOString();
  const tooOldBefore = new Date(Date.now() - MIDFLIGHT_MAX_AGE_MS).toISOString();
  // bd-go4tl / bd-mwn4j: project the SLICE, never the fat column. This sweep now
  // includes observations, whose analysis_data carries the whole FICO analysis —
  // pulling it for 25 rows every 15 minutes per replica is the exact shape that
  // OOM-wedged prod on 24/25 Aug. The planner only reads .watchdog; the one row
  // we actually act on re-reads its own analysis_data by primary key to merge.
  // Load math: 25 rows x ~200 bytes x 4 ticks/hr x replicas — kilobytes, not MB.
  // bd-0h9ira: the select named `coaching_sessions.name` (bd-60092, 14 Sep), a column
  // that does not exist. PostgREST answered 42703, nothing read the error, and every
  // sweep from then on found 0 rows. The person's name is users.name, in the embed.
  // Read the error: a query that fails must say so, not look like a quiet day.
  const { data: stuck, error } = await supabase
    .from('coaching_sessions')
    .select('id, user_id, status, created_at, updated_at, audio_id, audio_url, observation_type, observer_user_id, watchdog:analysis_data->watchdog, users!inner(name, phone_number, preferred_language)')
    .in('status', ['confirmed', 'transcribing', 'transcription_complete', 'analyzing', 'analysis_started', 'analysis_complete', 'generating_report'])
    .lt('updated_at', staleBefore)
    .gt('updated_at', tooOldBefore)
    .order('updated_at', { ascending: true })
    .limit(25);
  if (error) {
    logToFile('❌ Mid-flight watchdog: sweep query failed', { code: error.code, error: error.message }, 'error');
    return { total: 0, retried: 0, failed: 0, skipped: 0, queryFailed: true };
  }

  let retried = 0; let failed = 0; let skipped = 0;
  for (const session of (stuck || [])) {
    // The planner's contract is the full row shape; feed it the projected slice.
    const decision = classifyStuckMidFlightSession(
      { ...session, analysis_data: { watchdog: session.watchdog || null } });
    if (decision.action === 'skip') { skipped += 1; continue; }
    // bd-go4tl — WHO hears about this. On a bound observation the joined
    // `users` row is the observed TEACHER; she did not start this and must
    // never be messaged. An unresolvable coach means silence, not the teacher.
    const { phone, lang, isObservation } = await resolveMidFlightRecipient(session);
    // An observation with no reachable coach must not be re-queued: the job
    // metadata's `from` falls back to session.users.phone_number downstream,
    // which on a bound observation is the OBSERVED TEACHER. Re-queueing here
    // would message her about an observation she never started. Leave it for a
    // human instead of guessing a recipient.
    if (isObservation && !phone && decision.action === 'retry') { skipped += 1; continue; }
    try {
      if (decision.action === 'retry') {
        // Stamp FIRST — if the queue call dies, the next sweep fails loudly
        // instead of retrying forever. bd-go4tl: the stamp is also the
        // SINGLE-FLIGHT CLAIM (database-engineering J1) — CAS on the updated_at
        // this replica read, so of N replicas racing the same row exactly one
        // queues. Without it every replica re-queued the same session, which is
        // the bd-m1jih x10 spam shape.
        // Single-row PK read of the fat column, only for the row we are acting
        // on — legal under skill §1.1, and the only way to merge without
        // clobbering whatever else analysis_data holds.
        const { data: full } = await supabase
          .from('coaching_sessions').select('analysis_data').eq('id', session.id).maybeSingle();
        const { data: claimed } = await supabase.from('coaching_sessions').update({
          analysis_data: {
            ...((full && full.analysis_data) || {}),
            watchdog: { retried_at: new Date().toISOString(), from_status: session.status },
          },
          updated_at: new Date().toISOString(),
        }).eq('id', session.id).eq('updated_at', session.updated_at).select();
        if (!claimed || !claimed.length) { skipped += 1; continue; }   // another replica won
        // bd-s8iuo6: the dead job's Redis key (1 h) and SQS FIFO dedup id (5 min) would swallow an identical
        // enqueue, and the sweep's first tick lands inside that hour. A nonce per stuck stamp makes this enqueue
        // its own job through both layers (the debrief and teacher-report queues do the same); one stamp, one nonce.
        const dedupNonce = require('crypto').createHash('sha1')
          .update(`watchdog:${session.id}:${session.updated_at}`).digest('hex').slice(0, 16);
        if (decision.queue === 'transcription') {
          await CoachingJobQueueService.queueTranscription(session.id, { from: phone, audioId: session.audio_id, dedupNonce });
        } else if (decision.queue === 'analysis') {
          await CoachingJobQueueService.queueAnalysis(session.id, { from: phone, dedupNonce });
        } else {
          await CoachingJobQueueService.queueReport(session.id, { from: phone, dedupNonce });
        }
        retried += 1;
        logToFile('🔁 Mid-flight watchdog: retried a dead session', {
          sessionId: session.id, fromStatus: session.status, queue: decision.queue });
      } else {
        const { data: closed } = await supabase.from('coaching_sessions').update({
          status: 'failed',
          error_message: `mid-flight watchdog: ${decision.reason} (bd-h9gnk/bd-go4tl)`,
          updated_at: new Date().toISOString(),
        }).eq('id', session.id).eq('updated_at', session.updated_at).select();
        if (!closed || !closed.length) { skipped += 1; continue; }     // another replica won
        // A coach's portal observation is followed in the portal, not her chat.
        const { isPortalObservation } = require('../shared/services/coaching/portal-coaching.service');
        if (phone && !isPortalObservation(session)) {
          // An observation gets the coach-addressed wording; a teacher session
          // keeps its own. Neither claims an escalation — nothing escalates
          // from a NIETE worker, which ships no logs at all (bd-162d5).
          const body = isObservation
            ? observeStrings(lang).watchdog_stalled_coach
            : getCoachingMessage('coaching_analysisStalledFail', lang);
          await WhatsAppService.sendMessage(phone, body).catch(() => {});
        }
        failed += 1;
        logToFile('🛑 Mid-flight watchdog: failed a dead session LOUDLY', {
          sessionId: session.id, fromStatus: session.status, reason: decision.reason }, 'error');
      }
    } catch (err) {
      logToFile('⚠️ Mid-flight watchdog: recovery attempt threw', { sessionId: session.id, error: err.message });
    }
  }
  return { total: (stuck || []).length, retried, failed, skipped };
}

/**
 * bd-j3j4b: recover coaching sessions frozen at the photo / lesson-plan gate.
 * The photo/LP is optional and the FICO report is derivable from the class audio,
 * but a session that reached awaiting_photo / awaiting_classroom_photo /
 * awaiting_lesson_plan and never received a well-formed photo has nothing to
 * un-stick it (unlike conducting_conversation, which the 12h auto-complete
 * catches). Past PHOTO_GATE_THRESHOLD we auto-advance: queue analysis with
 * skipReflection (report-only — the teacher left; the vision pass still runs on
 * any captured photo) so she still gets her report.
 */
async function processStuckPhotoGateSessions() {
  // bd-tju8f (absorbs bd-m1jih) — six rules, all structural:
  //   single-flight claim  only the replica whose CAS update returns a row
  //                        queues + notifies (the 18-19 Aug x10-replica spam)
  //   updated_at staleness fresh activity is never yanked (the mid-flow yank)
  //   notify-once          a re-processed session never re-messages
  //   observer identity    a bound leader observation messages the COACH
  //   per-tick cap         oldest first; a backlog drains as a drip, never a burst
  //   age ceiling          older than the ceiling -> silently 'abandoned'
  const SWEEP_MAX_PER_TICK = Number(process.env.PHOTO_GATE_SWEEP_MAX_PER_TICK) || 8;
  const SWEEP_MAX_AGE_DAYS = Number(process.env.PHOTO_GATE_SWEEP_MAX_AGE_DAYS) || 7;
  const cutoff = new Date(Date.now() - PHOTO_GATE_THRESHOLD_MS).toISOString();
  const { data: stuck, error } = await supabase
    .from('coaching_sessions')
    // `preferred_language` so the notice below reaches a teacher in THEIR language:
    // PostgREST embeds only what the select names, and observeLang() floored the
    // missing value to English for every teacher (Meta bill cut NC5 found it —
    // that notice is now the only progress message this path sends).
    .select('id, user_id, observer_user_id, observation_type, status, created_at, updated_at, transcript_text, conversation_state, users!inner(phone_number, name, preferred_language)')
    .in('status', PHOTO_GATE_STATUSES)
    .lt('updated_at', cutoff);
  if (error) {
    logToFile('❌ photo-gate sweep query failed', { error: error.message }, 'error');
    return { found: 0, advanced: 0, abandoned: 0 };
  }

  const now = Date.now();
  // bd-5knlj: per-session threshold — leader observations wait hours, not minutes.
  const { gateThresholdFor } = require('../shared/services/coaching/photo-gate-sweep');
  // bd-gc1ge — the notification copy is DATA, not a literal (Rule 20).
  const { resolveUx } = require('../shared/config/ux-strings');
  const { observeLang } = require('../shared/services/observe/observe-strings');
  const { formatLessonDate } = require('../shared/services/quiz/transcript-quiz-language');
  const eligible = (stuck || [])
    .filter((s) => shouldAutoAdvancePhotoGate(s, now, gateThresholdFor(s)))
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));   // oldest first

  let advanced = 0;
  let abandoned = 0;
  for (const session of eligible) {
    if (advanced >= SWEEP_MAX_PER_TICK) break;
    const ageMs = now - Date.parse(session.created_at);
    const tooOld = ageMs > SWEEP_MAX_AGE_DAYS * 24 * 3600 * 1000;
    try {
      if (tooOld) {
        // Silent abandon: a report for a weeks-old lesson confuses more than it
        // helps. Audio + transcript stay on the row; nothing is messaged.
        const { data: claimedOld } = await supabase
          .from('coaching_sessions')
          .update({ status: 'abandoned' })
          .eq('id', session.id)
          .in('status', PHOTO_GATE_STATUSES)
          .select();
        if (claimedOld && claimedOld.length) {
          abandoned++;
          logToFile('🗃 photo-gate session past the age ceiling — abandoned silently', {
            sessionId: session.id, ageDays: Math.round(ageMs / 86400000) });
        }
        continue;
      }

      // SINGLE-FLIGHT CLAIM: exactly one replica wins the CAS; only the winner
      // queues + notifies. This is THE bd-m1jih fix.
      const alreadyNotified = !!(session.conversation_state && session.conversation_state.photo_gate_notified);
      const { data: claimed } = await supabase
        .from('coaching_sessions')
        .update({
          status: 'analysis_started',
          conversation_state: { ...(session.conversation_state || {}), photo_gate_notified: true },
        })
        .eq('id', session.id)
        .in('status', PHOTO_GATE_STATUSES)
        .select();
      if (!claimed || !claimed.length) continue;   // another replica won

      // Observer identity: on a bound leader observation, session.users is the
      // TEACHER — every message and job callback must reach the COACH.
      //
      // bd-gc1ge: carry the whole notified PERSON rather than a bare name, so
      // the greeting's name and its language cannot be read off two different
      // people — the exact shape of the bug bd-04m67 fixed elsewhere.
      let notifyPhone = session.users.phone_number;
      let notifyUser = session.users;
      let notifyRole = 'teacher';
      if (session.observation_type === 'leader_observation'
          && session.observer_user_id && session.observer_user_id !== session.user_id) {
        const { data: coach } = await supabase
          .from('users').select('phone_number, name, preferred_language')
          .eq('id', session.observer_user_id).single();
        if (coach && coach.phone_number) {
          notifyPhone = coach.phone_number; notifyUser = coach; notifyRole = 'coach';
        } else {
          logToFile('⚠️ photo-gate: could not resolve the coach — advancing silently', {
            sessionId: session.id, observerUserId: session.observer_user_id });
          notifyPhone = null;   // better silent than the wrong person
        }
      }

      // bd-gc1ge — this one line carried three defects: `${notifyName}` printed
      // the literal "null" for the 6,282 prod users with no name (and "Hi !" for
      // the 117 with ''), the copy was hardcoded English to a population that is
      // 3,045-of-3,209 Urdu, and the date was en-GB regardless of language.
      //
      // The language is the NOTIFIED person's own, via the same resolver
      // resolveMidFlightRecipient uses for this file's other sweep. Deliberately
      // NOT languageFor(): that resolves through the OBSERVE_FRAMEWORK pack,
      // which falls back to 'mewaka' when the var is unset on a worker service —
      // and mewaka's market default is SWAHILI, which is not a language any ICT
      // teacher reads.
      const notifyLang = notifyPhone ? observeLang(notifyUser) : null;
      // Null for a nameless person BY DESIGN (person-name.js), which is why the
      // catalogue carries a separate no-name SENTENCE rather than a blank slot.
      const notifyFirstName = notifyPhone ? firstNameOf(notifyUser) : null;

      let noticeSent = false;
      if (notifyPhone && !alreadyNotified) {
        const dated = ageMs > 24 * 3600 * 1000;
        const key = `coachingPhotoGateAdvancing${dated ? 'Dated' : ''}${notifyFirstName ? '' : 'NoName'}`;
        const params = {};
        if (notifyFirstName) params.name = notifyFirstName;
        // Localised with the sentence — formatLessonDate is the helper the
        // teacher PDF, the quiz offer and the report footer already share, and
        // it is PKT-anchored rather than container-local.
        if (dated) params.date = formatLessonDate(session.created_at, notifyLang);
        noticeSent = (await WhatsAppService.sendMessage(notifyPhone, resolveUx(key, { language: notifyLang, params }))) !== false;
      }

      // Meta bill cut NC5 (N2-C05): the notice now goes FIRST, and the analysis
      // job is told whether it went out. It already says "I'm putting together
      // your coaching report…", so Step 2/5 and Step 4/5 a minute later would be
      // the same sentence twice more; with `progressNoticeSent` both are skipped.
      await CoachingJobQueueService.queueAnalysis(session.id, {
        from: notifyPhone || session.users.phone_number,
        trigger: 'photo_gate_timeout',
        skipReflection: true,
        ...(noticeSent ? { progressNoticeSent: true } : {}),
      });

      advanced++;
      logToFile('✅ Photo-gate session auto-advanced → report', {
        sessionId: session.id,
        wasStatus: session.status,
        notified: noticeSent,
        // bd-gc1ge — why "Hi null!" survived to a teacher unseen: this line
        // recorded THAT a message went out and nothing about whether it could
        // be addressed. `hasName` is the missing fact. The name and phone are
        // deliberately NOT logged — this file logs ids only.
        recipient: notifyRole,
        hasName: notifyPhone ? !!notifyFirstName : null,
        lang: notifyLang });
    } catch (err) {
      logToFile('❌ Failed to auto-advance photo-gate session', { sessionId: session.id, error: err.message }, 'error');
    }
  }
  if (eligible.length) logToFile('🔔 photo-gate sweep done', { found: eligible.length, advanced, abandoned });
  return { found: eligible.length, advanced, abandoned };
}

module.exports = {
  main,
  runRecovery,
  processStuckInitiatedSessions,
  processStaleCoachingSessions,
  processStuckPhotoGateSessions,
  processStuckMidFlightSessions,
  processUntappedReports,
  readUntappedCandidates,
  untappedMaxPerTick,
  processUndeliveredReports,
  readUndeliveredCandidates,
  dryRunUndeliveredReports,
  undeliveredMaxPerTick,
  undeliveredMaxExpirePerTick,
  // Resolved thresholds, exported so tests can assert the env overrides
  // and so a deploy can log what it actually picked up (a staging value silently
  // shipping to prod is the failure mode worth catching loudly).
  __thresholds: {
    reminderMs: COACHING_REMINDER_THRESHOLD_MS,
    autoCompleteMs: COACHING_AUTO_COMPLETE_THRESHOLD_MS,
    iabAutoCompleteMs: IAB_AUTO_COMPLETE_THRESHOLD_MS,
    userActiveMs: USER_ACTIVE_THRESHOLD_MS,
    photoGateMs: PHOTO_GATE_THRESHOLD_MS,
  },
};
