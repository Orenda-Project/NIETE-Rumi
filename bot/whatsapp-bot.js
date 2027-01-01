// Structured logging - must be first to capture all console.log calls
const { generateCorrelationId, runWithCorrelation } = require('./shared/utils/structured-logger');

require('dotenv').config();
const express = require('express');
const { trackWebhookWork, installWebDrain } = require('./shared/utils/web-drain');
const fs = require('fs');

// Import Services
const WhatsAppService = require('./shared/services/whatsapp.service');
const InboundTyping = require('./shared/services/inbound-typing');

// Meta bill cut FX4: taps whose answer, on a teacher's own session, is the coaching analysis job
// (see InboundTyping.showNow). The session id is the id's last segment (uuids have no "_").
const LP_JOB_ANSWERED_TAP = /^(lpconfirm_yes_|lessonplan_no_|lp_none_)/;
const lpJobAnsweredSession = (tapId) => (LP_JOB_ANSWERED_TAP.test(tapId) ? tapId.split('_').pop() || null : null);
const tapIdOf = (message) => {
  const i = message && message.interactive;
  return String((i && ((i.button_reply && i.button_reply.id) || (i.list_reply && i.list_reply.id))) || '');
};
const SessionService = require('./shared/services/session.service');
const OpenAIService = require('./shared/services/openai.service');
const CoachingService = require('./shared/services/coaching-orchestrator.service');
const PortalInviteService = require('./shared/services/portal-invite.service');
const ReadingAssessmentService = require('./shared/services/reading-assessment.service');

// Import Handlers
const { handleTextMessage, isSelectVideoButton } = require('./shared/handlers/text-message.handler');
const { matchHosVideoButton, sendHosVideo } = require('./shared/handlers/hos-broadcast-video');
// bd-ri5o9.1 — the report-invite template's QUICK_REPLY had no reader at all.
const { matchObserveReportTap, isObserveReportTapText } = require('./shared/services/observe/report-tap-routing');
const { handleVoiceMessage } = require('./shared/handlers/voice-message.handler');
const { handleImageMessage } = require('./shared/handlers/image-message.handler');

// LP fidelity: the coaching LP-selection list is populated from the teacher's recent downloads (labelled
// like the delivery caption she saw when she made the LP — D25), and each row carries the LP-version keys
// the fidelity pass resolves. Flag-gated OFF (LP_FIDELITY_ENABLED); any failure returns [] so the flow
// falls back to the Yes/No prompt. Non-blocking by construction.
async function __recentFidelityLps(userId) {
  try {
    const { isFidelityEnabled } = require('./shared/services/coaching/fidelity/fidelity-orchestrator');
    if (!isFidelityEnabled() || !userId) return [];
    const { getRecentFidelityLps } = require('./shared/services/coaching/lp-coaching/recent-fidelity-lps.service');
    return await getRecentFidelityLps(userId);
  } catch (e) {
    try { require('./shared/utils/logger').logToFile('[lp-fidelity] recent LP fetch failed (Yes/No fallback)', { error: e.message }); } catch (_) { /* ignore */ }
    return [];
  }
}

// bd-lqpog — route the LP-selection prompt to the right send method (a list payload
// throws in sendInteractiveButtons and stalls coaching). Extracted + unit-tested.
const { sendLpPrompt: __sendLpPrompt } = require('./shared/services/coaching/lp-coaching/send-lp-prompt');
const ExamCheckerHandler = require('./shared/handlers/exam-checker.handler');

// Import Utils
const { logToFile, logError, LOGS_DIR } = require('./shared/utils/logger');
const validators = require('./shared/utils/validators');
const { handleStatusWebhook } = require('./shared/services/whatsapp-status-pricing');
const constants = require('./shared/utils/constants');
const { setUserLanguage } = require('./shared/utils/language-cache');

// Import Database helpers
const { getOrCreateUser, trackChatStart } = require('./shared/database/bot-helpers');
const ConversationState = require('./shared/services/conversation-state.service');
const supabase = require('./shared/config/supabase');
const railwayRedis = require('./shared/services/cache/railway-redis.service');

// Live voice calls (bd-1hae7) — the bot only RECOGNISES and FORWARDS call
// events; all media work lives in the separate `calls` Railway service.
const { extractCallEvents, forwardCallEvents } = require('./shared/calls/call-forwarder');

// Import Routes (Flow encryption endpoints), and Meta's X-Hub-Signature-256 check (off | log | enforce)
const flowEndpointRoutes = require('./shared/routes/flow-endpoint.routes');
const WebhookSignature = require('./shared/services/webhook-signature');
// Create Express app. `verify` keeps the raw bytes Meta signed (req.rawBody); req.body is parsed exactly as before.
const app = express();
// bd-2z5fuc: an internal route whose body is bigger than 100kb (the coaching breakdown's analysis_data) gets its own
// limit, for the internal key only; mounted first so the global 100kb parser below passes the parsed body by.
require('./shared/routes/internal-json-limits').mountInternalJsonLimits(app, { verify: WebhookSignature.captureRawBody });
app.use(express.json({ verify: WebhookSignature.captureRawBody }));

// Mount routes (Flow encryption endpoints). Meta signs these too; enforce answers 432, its code for a bad signature.
app.use('/api/flows', WebhookSignature.requireMetaSignature({ route: 'flows', rejectStatus: 432 }), flowEndpointRoutes);
// service-to-service API (portal → bot). Shared-secret auth lives
// inside the router. Mounted before the inline /api/internal/send-password-reset
// route below; Express falls through when no route in the router matches.
// The web child quiz (portal -> bot), behind the same x-api-key check. Mounted
// first so its paths never fall into the general internal router.
app.use('/api/internal/wq', require('./shared/routes/web-quiz-internal.routes'));
// The teacher's web quiz report (portal /t/<token> -> bot), same x-api-key check.
// The coach app's pre-visit brief (portal visit page -> bot), same x-api-key check. bd-jphyet (queue #474).
app.use('/api/internal/observe', require('./shared/routes/observe-brief-internal.routes'));
// User management for the portal's Admin role (portal -> bot), same x-api-key check.
app.use('/api/internal/user-admin', require('./shared/routes/user-admin-internal.routes'));
app.use('/api/internal/tr', require('./shared/routes/teacher-report-internal.routes'));
// A teacher sends a storybook to the class (portal /api/teacher/stories, /api/teacher/story/share), same x-api-key check.
app.use('/api/internal/ts', require('./shared/routes/story-teacher-internal.routes'));
// "Make a quiz" inside the page the closed-window coaching report opens (portal /cq, /cr), same x-api-key check.
app.use('/api/internal/rq', require('./shared/routes/report-quiz-internal.routes'));
// ── first touch: the optional mounts in shared/services/first-touch/mounts.js, one line each in name order ──
for (const [, file, mount] of require('./shared/services/first-touch/mounts')) {
  try { require(`./shared/services/first-touch/${file}`)[mount](app); } catch (err) { require('./shared/services/first-touch/mount-failed')(file, err); } // not mounted; every other route is today's
}
// ── end first touch ──
const internalApiRoutes = require('./shared/routes/internal-api.routes');
const { clampLanguage } = require('./shared/config/ux-strings');
app.use('/api/internal', internalApiRoutes);

// Create temp directory if it doesn't exist
if (!fs.existsSync(constants.TEMP_DIR)) {
  fs.mkdirSync(constants.TEMP_DIR, { recursive: true });
}

/**
 * Handle broadcast status webhooks (delivered/read notifications)
 * Updates broadcast_messages table with delivery status for tracking
 * @param {Array} statuses - Array of status objects from webhook
 */
async function handleBroadcastStatusWebhook(statuses) {
  for (const status of statuses) {
    try {
      const messageWamid = status.id;
      const newStatus = status.status; // 'sent', 'delivered', 'read', 'failed'
      const timestamp = status.timestamp ? new Date(parseInt(status.timestamp) * 1000).toISOString() : new Date().toISOString();

      // Log failed message statuses with error details
      // Error 131042 (payment issue), 131049 (frequency cap), etc. come here
      if (newStatus === 'failed') {
        const errorCode = status.errors?.[0]?.code || 'unknown';
        const errorTitle = status.errors?.[0]?.title || 'Unknown error';
        const errorMessage = status.errors?.[0]?.message || '';
        logToFile('❌ MESSAGE DELIVERY FAILED', {
          messageWamid,
          errorCode,
          errorTitle,
          errorMessage,
          recipientId: status.recipient_id,
          timestamp,
          fullErrors: status.errors
        });
        // A teacher's report WhatsApp took and then could not deliver: un-stamped, counted, tried again or held for
        // the next /quiz (quiz_report_send_checked; off: no Redis call). Never throws.
        await require('./shared/services/quiz/report-delivery').onFailedStatus(status);
        // Meta refused a free-form send past her 24h window (131047): the next report/quiz goes as a template. Never throws.
        await require('./shared/services/quiz/meta-window-cache.service').onFailedStatus(status);
        // A file SHE sent that WhatsApp could not hand us (131052): one reply a day, resend as a Document. Never throws.
        await require('./shared/services/inbound-media-failed.service').onFailedStatus(status);
        // Don't continue - let it fall through to potentially update broadcast_messages if needed
      }

      // Only track delivered and read statuses for broadcasts (not sent/failed)
      if (!['delivered', 'read', 'failed'].includes(newStatus)) {
        continue;
      }

      // bd-gzfdu9: the recommended clip's message → video_reco_events (flag off: no read). Never throws.
      await require('./shared/services/coaching/video-reco/status-events').recordStatus(status);

      logToFile('📬 Broadcast status update received', {
        messageWamid,
        status: newStatus,
        timestamp
      });

      // Find the broadcast message by message_id (WhatsApp wamid) and update its status
      const { data: broadcastMessage, error: findError } = await supabase
        .from('broadcast_messages')
        .select('id, broadcast_id, status')
        .eq('message_id', messageWamid)
        .single();

      if (findError || !broadcastMessage) {
        // Not a broadcast message - this is normal for regular messages
        continue;
      }

      // Only update if new status is "higher" than current
      // Status progression: pending → sent → delivered → read
      const statusOrder = { 'pending': 0, 'sent': 1, 'delivered': 2, 'read': 3, 'failed': -1 };
      if (statusOrder[newStatus] <= statusOrder[broadcastMessage.status]) {
        continue; // Don't downgrade status
      }

      // Update the broadcast message status
      const updateFields = { status: newStatus };
      if (newStatus === 'delivered') {
        updateFields.delivered_at = timestamp;
      } else if (newStatus === 'read') {
        updateFields.read_at = timestamp;
      }

      const { error: updateError } = await supabase
        .from('broadcast_messages')
        .update(updateFields)
        .eq('id', broadcastMessage.id);

      if (updateError) {
        logToFile('❌ Failed to update broadcast message status', {
          error: updateError.message,
          messageId: broadcastMessage.id
        });
        continue;
      }

      // Update the count in broadcast_logs using RPC function
      if (newStatus === 'delivered') {
        await supabase.rpc('increment_broadcast_count', {
          p_broadcast_id: broadcastMessage.broadcast_id,
          p_column_name: 'delivered_count'
        });
      } else if (newStatus === 'read') {
        await supabase.rpc('increment_broadcast_count', {
          p_broadcast_id: broadcastMessage.broadcast_id,
          p_column_name: 'read_count'
        });
      }

      logToFile('✅ Broadcast message status updated', {
        messageId: broadcastMessage.id,
        broadcastId: broadcastMessage.broadcast_id,
        newStatus
      });
    } catch (error) {
      logToFile('❌ Error processing broadcast status', {
        error: error.message,
        status
      });
    }
  }
}

/**
 * bd-2482 (NIETE port of PK bd-1598): video-library broadcast "Select Video"
 * CTA tap. Opens the Student Videos Flow directly, bypassing any per-user
 * gate in text-message.handler.js. On any sendFlow error, falls back to the
 * keyword path (handleTextMessage 'video') so the tap never dead-ends.
 */
/**
 * Attendance taps — the principal's tap-or-voice choice, and legacy class picks.
 *
 * `att_method_*` is the live one: it answers "how would you like to mark?", which the
 * router asks in chat because the voice half cannot be answered from inside a Flow
 * `att_class_*` is a picker button from before the register moved into the Flow, and may
 * still be sitting on a handset; the chat class picker is no longer produced.
 *
 * Registered for BOTH button_reply and list_reply: a list selection arrives in a
 * different branch than a button, and emitting an id with a consumer in only one
 * branch is how a tap silently does nothing — a past fix shipped exactly that.
 */
async function handleAttendanceTap(interactiveId, from, user) {
  const AttendanceRouter = require('./shared/services/attendance-router.service');
  const constants = require('./shared/utils/constants');

  let decision;
  if (interactiveId.startsWith('att_method_')) {
    decision = await AttendanceRouter.resolveMethodChoice(user.id, interactiveId);
    // Answered by tapping, so stop listening for a typed answer — otherwise the next
    // message containing "voice" would be read as choosing it all over again.
    if (decision.action !== 'ASK_METHOD') await AttendanceRouter.closeMethodQuestion(user.id);
  } else if (interactiveId.startsWith('att_register_')) {
    // bd-37lyd — "whose register?", for a principal who is also a class teacher.
    // The method is in the id, so nothing has to be remembered between the two taps.
    decision = await AttendanceRouter.resolveRegisterChoice(user.id, interactiveId);
  } else if (interactiveId.startsWith('att_voice_')) {
    // Which class the voice note is for. Only the voice branch asks this — the tap
    // branch picks its class on a Flow screen.
    decision = await AttendanceRouter.resolveVoiceClassChoice(user.id, interactiveId);
  } else if (interactiveId.startsWith('att_class_')) {
    decision = await AttendanceRouter.resolveClassChoice(user.id, interactiveId);
  } else {
    return false;
  }

  // Voice leaves the Flow behind — a Flow cannot receive a voice note. Arm the wait
  // and hand the conversation back to chat; voice-message.handler picks it up.
  if (decision.action === 'AWAIT_VOICE') {
    const VoiceAttendance = require('./shared/services/voice-attendance.service');
    await VoiceAttendance.arm(user.id, { subject: decision.subject, targetId: decision.targetId });
    await WhatsAppService.sendMessage(from, decision.message);
    return true;
  }

  // "Which class is the voice note for?" — buttons while they fit, a list past that.
  if (decision.action === 'ASK_CLASS_FOR_VOICE') {
    await WhatsAppService.sendInteractiveButtons(from, {
      body: decision.message,
      buttons: decision.buttons,
    });
    return true;
  }

  if (decision.action === 'ASK_CLASS_FOR_VOICE_LIST') {
    await WhatsAppService.sendInteractiveMessage(from, {
      body: { text: decision.message },
      action: { button: 'Choose class', sections: [{ title: 'Your classes', rows: decision.rows }] },
    });
    if (decision.truncated) {
      await WhatsAppService.sendMessage(from, `Showing your first ${AttendanceRouter.MAX_ROWS} classes.`);
    }
    return true;
  }

  // Re-ask rather than assume, when a method id comes back that we do not know.
  // ASK_REGISTER is the second question a principal who owns a class is asked —
  // "your teachers, or your own class?" — and renders identically. (bd-37lyd)
  if (decision.action === 'ASK_METHOD' || decision.action === 'ASK_REGISTER') {
    await WhatsAppService.sendInteractiveButtons(from, {
      body: decision.message,
      buttons: decision.buttons,
    });
    return true;
  }

  // One Flow, opened with "<userId>:student" (no target) for a teacher; it picks
  // the class and the date. MARK_* carry an explicit target — a principal always.
  if (decision.action === 'OPEN_REGISTER'
      || decision.action === 'MARK_TEACHERS' || decision.action === 'MARK_STUDENTS') {
    if (!constants.ATTENDANCE_MARKING_FLOW_ID) {
      await WhatsAppService.sendMessage(from, 'Attendance is not available on this number yet.');
      return true;
    }
    await WhatsAppService.sendFlow(from, {
      flowId: constants.ATTENDANCE_MARKING_FLOW_ID,
      header: '📋 Attendance',
      body: decision.action === 'MARK_TEACHERS'
        ? "Mark your school's teachers — pick the day, then tap whoever is away."
        : 'Mark your class for today.',
      buttonText: 'Mark attendance',
      flowToken: decision.flowToken,
    });
    return true;
  }

  // /class owns class creation now — attendance points at it rather than shipping a
  // second way to make one. The token is the one every class-manager sender
  // builds, so the Flow's completion is recognised whichever door opened it. (bd-2724)
  if (decision.action === 'SEND_CLASS_MANAGER') {
    if (constants.CLASS_MANAGER_FLOW_ID) {
      const { classManagerFlowToken } = require('./shared/services/classes/class-entry.service');
      await WhatsAppService.sendFlow(from, {
        flowId: constants.CLASS_MANAGER_FLOW_ID,
        header: '🏫 Your classes',
        body: decision.message,
        buttonText: 'Manage classes',
        flowToken: classManagerFlowToken(user.id),
      });
      return true;
    }
    await WhatsAppService.sendMessage(from, `${decision.message} Send /class to set one up.`);
    return true;
  }

  // bd-2713: a class that exists but has no students. Send them where the
  // students are added instead of opening a register with nobody on it. Without
  // this branch EMPTY_CLASS falls through to the generic message below and the
  // teacher gets told what is wrong with no way to act on it.
  if (decision.action === 'EMPTY_CLASS') {
    if (constants.EDIT_CLASS_FLOW_ID) {
      await WhatsAppService.sendFlow(from, {
        flowId: constants.EDIT_CLASS_FLOW_ID,
        header: '📋 Add students',
        body: decision.message,
        buttonText: 'Add students',
        flowToken: `${user.id}:${decision.listId}`,
      });
      return true;
    }
    await WhatsAppService.sendMessage(from, decision.message);
    return true;
  }

  await WhatsAppService.sendMessage(from, decision.message || 'Sorry, something went wrong.');
  return true;
}

/**
 * bd-onxyu — the app-redirect switch for a button that STARTS a feature.
 * True = handled (notice sent or quiet hour); the branch returns.
 */
async function buttonRedirectsToApp(feature, user, from, reason) {
  if (!user?.id) return false;
  const { redirectIfFlagged } = require('./shared/services/app-redirect.service');
  const { getUserLanguage } = require('./shared/utils/language-cache');
  return redirectIfFlagged(feature, { userId: user.id, from, language: await getUserLanguage(user.id), reason });
}

async function openStudentVideosFlowFromCta(message, from, user) {
  if (await buttonRedirectsToApp('video', user, from, 'select_video_cta')) return;
  const { STUDENT_VIDEOS_FLOW_ID } = require('./shared/utils/constants');
  logToFile('🎬 Student Videos: Select Video CTA tapped', { from, userId: user?.id });
  if (STUDENT_VIDEOS_FLOW_ID) {
    try {
      await WhatsAppService.sendFlow(from, {
        flowId: STUDENT_VIDEOS_FLOW_ID,
        header: '🎬 Student Videos',
        body: 'Choose your class, subject and topic — I will send the video to your chat.',
        buttonText: 'Browse',
        flowToken: `${user?.id || from}:student-videos:${Date.now()}`,
      });
      return;
    } catch (flowErr) {
      logToFile('Student Videos CTA: sendFlow failed, falling back to keyword path', { error: flowErr.message });
    }
  }
  await handleTextMessage(message, from, 'video', user);
}

/**
 * Track when a user replies after receiving a broadcast
 * Updates broadcast_messages.replied_at and increments replied_count
 * @param {string} userId - User UUID
 */
async function trackBroadcastReply(userId) {
  try {
    // Find any broadcast messages for this user that:
    // 1. Were sent/delivered/read (not pending or failed)
    // 2. Haven't been marked as replied yet
    // 3. Were sent in the last 7 days (reasonable engagement window)
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

    const { data: unrepliedMessages, error: findError } = await supabase
      .from('broadcast_messages')
      .select('id, broadcast_id')
      .eq('user_id', userId)
      .in('status', ['sent', 'delivered', 'read'])
      .is('replied_at', null)
      .gte('sent_at', sevenDaysAgo)
      .limit(10); // Cap to prevent large updates

    if (findError || !unrepliedMessages || unrepliedMessages.length === 0) {
      return; // No unreplied broadcasts to track
    }

    logToFile('📬 User replied after broadcast', {
      userId,
      unrepliedCount: unrepliedMessages.length
    });

    // Mark all as replied
    const messageIds = unrepliedMessages.map(m => m.id);
    const { error: updateError } = await supabase
      .from('broadcast_messages')
      .update({ replied_at: new Date().toISOString() })
      .in('id', messageIds);

    if (updateError) {
      logToFile('❌ Failed to update broadcast replied_at', {
        error: updateError.message,
        messageIds
      });
      return;
    }

    // Increment replied_count for each unique broadcast
    const broadcastIds = [...new Set(unrepliedMessages.map(m => m.broadcast_id))];
    for (const broadcastId of broadcastIds) {
      // Use RPC function to increment replied_count
      await supabase.rpc('increment_replied_count', { p_broadcast_id: broadcastId });
    }

    logToFile('✅ Broadcast reply tracked', {
      userId,
      messagesUpdated: messageIds.length,
      broadcastsUpdated: broadcastIds.length
    });
  } catch (error) {
    logToFile('❌ Error in trackBroadcastReply', {
      error: error.message,
      userId
    });
  }
}

/**
 * Webhook verification endpoint (GET)
 */
app.get('/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  console.log('Webhook verification request received');
  const tokenMatches = token === constants.WEBHOOK_VERIFY_TOKEN;
  // Never log the presented token: on a genuine Meta check it IS the secret (bd-04od7).
  console.log('Mode:', mode, '| verify token matches:', tokenMatches);

  if (mode === 'subscribe' && tokenMatches) {
    console.log('Webhook verified successfully!');
    res.status(200).send(challenge);
  } else {
    console.log('Webhook verification failed');
    res.status(403).send('Forbidden');
  }
});

/**
 * Webhook endpoint to receive messages (POST)
 */
app.post('/webhook', WebhookSignature.requireMetaSignature({ route: 'webhook', rejectStatus: 401 }), async (req, res) => {
  // ACK. Measured on staging 2026-09-06: a child's join-Flow reply got no HTTP
  // response at all — still open after 180 s — while the session had been
  // created one second in and three messages had already gone to that phone.
  // The cause was structural, not local: roughly twenty branches of this
  // handler end in a bare `return`, and a `return` here leaves the route
  // without answering Meta. Meta re-delivers what it was not acked for; the
  // message-id dedupe below stops that becoming duplicate work, but a webhook
  // endpoint that habitually fails to answer is one Meta will stop trusting.
  //
  // So the ack is sent ONCE, as soon as the message is accepted, and every
  // later send goes through this helper — `headersSent` makes it idempotent,
  // which is what lets the pre-existing acks stay exactly where they are.
  const ack = () => { if (!res.headersSent) res.status(200).send('EVENT_RECEIVED'); };
  // Generate correlation ID for tracing this request across all logs
  const correlationId = generateCorrelationId();

  // Wrap the entire request processing with correlation context
  // All console.log calls inside will automatically include correlationId
  // Tracked, so a deploy's drain waits for this work and not just for the ack.
  // bd-0wrn4: the request runs inside an inbound-typing context, so a reply made anywhere below
  // (any handler, any depth) is seen by the deferred "typing…" for this message.
  await trackWebhookWork(InboundTyping.withRequest(() => runWithCorrelation(correlationId, async () => {
    logToFile('=== INCOMING WEBHOOK ===', { correlationId });

    // Issue #58 FIX: Add button payload diagnostic logging
    // Helps debug why some button clicks aren't being processed
    const webhookChange = req.body.entry?.[0]?.changes?.[0];
    const webhookValue = webhookChange?.value;
    const webhookField = webhookChange?.field;
    logToFile('Webhook diagnostic', {
      correlationId,
      field: webhookField,
      hasMessages: !!webhookValue?.messages,
      hasStatuses: !!webhookValue?.statuses,
      messageType: webhookValue?.messages?.[0]?.type,
      buttonPayload: webhookValue?.messages?.[0]?.button?.payload,
      interactiveType: webhookValue?.messages?.[0]?.interactive?.type,
      interactiveId: webhookValue?.messages?.[0]?.interactive?.list_reply?.id ||
                     webhookValue?.messages?.[0]?.interactive?.button_reply?.id
    });
    if (webhookField && webhookField !== 'messages') {
      logToFile('Non-messages webhook payload', {
        correlationId,
        field: webhookField,
        value: JSON.stringify(webhookValue).slice(0, 2000),
      });
    }

    try {
      // Live voice calls (bd-1hae7.2) — handled FIRST and returned, so a calls
      // payload can never fall through into message handling. The media work
      // runs in a separate Railway service; this hands the event over the
      // private network and answers Meta immediately. Forwarding is
      // fire-and-forget: if the calls service is down we still 200, because a
      // Meta retry storm on the messages webhook would be far worse.
      const callEvents = extractCallEvents(req.body);
      if (callEvents) {
        logToFile('Call events received', {
          correlationId,
          count: callEvents.calls.length,
          events: callEvents.calls.map((c) => `${c.event || '?'}:${c.id}`),
        });
        void forwardCallEvents(callEvents);
        ack();
        return;
      }

      // Check for status webhooks first (delivered/read notifications)
      // Used for broadcast delivery tracking
      const statusValidation = validators.validateWebhookStatus(req);
      if (statusValidation) {
        await handleStatusWebhook(statusValidation, handleBroadcastStatusWebhook);
        ack();
        return;
      }

      // Validate webhook structure
      const validation = validators.validateWebhookMessage(req);

    if (!validation) {
      ack();
      return;
    }

    const { entry, message, from, messageBody, messageType, messageTimestamp, phoneNumberId } = validation;

    // Skip webhooks for other phone numbers (prevents cross-WABA processing)
    if (!validators.isOurPhoneNumber(phoneNumberId)) {
      ack();
      return;
    }

    // Skip test webhooks
    if (validators.isTestWebhook(entry)) {
      ack();
      return;
    }

    logToFile(`Message received from ${from}`, {
      messageType: messageType,
      identityKind: validation.identityKind,   // 'bsuid' = a username sender with no phone (bd-quza0g): count these in niete-logs
      messageId: message.id,
      timestamp: messageTimestamp,
      hasText: !!message.text,
      hasAudio: !!message.audio,
      isVoiceNote: !!message.audio?.voice, // a voice note is audio with audio.voice=true; there is no top-level voice field
      fullMessage: message
    });

    // Skip test phone numbers
    if (validators.isTestPhoneNumber(from)) {
      ack();
      return;
    }

    // Check message timestamp (24-hour window)
    if (!validators.isWithin24Hours(messageTimestamp, from)) {
      ack();
      return;
    }
    // Her message re-opens the 24h window: drop any 131047 flag (bd-v0toag.108). Fire-and-forget, never throws.
    void require('./shared/services/quiz/meta-window-cache.service').clearWindowClosed(from);

    // Per-phone rate limit (Redis sliding window; RATE_LIMIT_MAX / RATE_LIMIT_WINDOW_SECONDS).
    // Fails open when Redis is down. A misbehaving phone is dropped BEFORE we spend LLM/Gamma dollars on it.
    // We deliberately do NOT reply on the burst message — that would double the cost. First over-limit send
    // gets a one-off "slow down" nudge (also rate-limited via the same window at 1/window/user).
    const rateCheck = await railwayRedis.checkRateLimit(from);
    if (!rateCheck.allowed) {
      logToFile('⛔ Rate limit exceeded, dropping message', {
        from, count: rateCheck.count, limit: constants.RATE_LIMIT_MAX,
        windowSeconds: constants.RATE_LIMIT_WINDOW_SECONDS, resetAt: rateCheck.resetAt
      });
      const nudgeCheck = await railwayRedis.checkRateLimit(`ratenudge:${from}`, 1, constants.RATE_LIMIT_WINDOW_SECONDS);
      if (nudgeCheck.allowed) {
        try {
          const WhatsAppService = require('./shared/services/whatsapp.service');
          await WhatsAppService.sendMessage(from, `You're sending messages very quickly. Please slow down and try again in a minute.`);
        } catch (e) {
          logToFile('nudge send failed', { error: e.message });
        }
      }
      ack();
      return;
    }

    // Check if already processed (Redis-backed duplicate detection)
    const alreadyProcessed = await SessionService.isProcessed(message.id);
    if (alreadyProcessed) {
      logToFile('⚠️  Duplicate message detected and skipped', {
        messageId: message.id,
        from,
        timestamp: messageTimestamp
      });
      ack();
      return;
    }

    // Mark as processed
    await SessionService.markAsProcessed(message.id);

    // Answered here, before any handler runs: from this point on every branch
    // is allowed to `return` without thinking about the response, and a slow
    // handler (a quiz start is ~6 paced sends) can no longer hold the socket
    // open past Meta's patience.
    ack();

    logToFile('✅ Message accepted for processing', {
      messageId: message.id,
      from,
      type: messageType
    });

    // A message with neither a phone nor a business-scoped id (a username sender's id IS `from`, bd-quza0g):
    // nothing below can reply to an undefined sender. Stopped here with a true log line (phoneless-inbound.js).
    if (await require('./shared/services/phoneless-inbound').handlePhonelessInbound({ from, fromUserId: validation.fromUserId, messageType })) return;

    // bd-oak77.13 — Meta Conversational Components. With `enable_welcome_message`
    // set on the number, a teacher OPENING a brand-new chat posts a message of
    // `type: "request_welcome"` with no body, before she has typed anything.
    // Nothing here had a branch for it, so it fell through to the terminal else
    // and `unsupportedTypeReply()` — her first ever message from the bot was
    // "I can only reply to text and voice messages" (the flag has been true on
    // the staging number). Answered here, ahead of the reaction and the typing
    // indicator, because there is no message of hers in the chat to react to.
    const { maybeHandleRequestWelcome } = require('./shared/handlers/welcome.handler');
    if (await maybeHandleRequestWelcome(messageType, { from })) return;

    // Send appropriate reaction based on whether this is user's first message
    const emoji = SessionService.getReactionEmoji(from);
    await WhatsAppService.sendReaction(from, message.id, emoji);

    // Read receipt now; "typing…" only if no reply (message OR reaction) has gone out within
    // INBOUND_TYPING_DEFER_MS (2 s) and the handler is still working. Sent up front, it hung on
    // screen ~25 s over every reply that is only a reaction (bd-0wrn4) — see inbound-typing.js.
    InboundTyping.open(from, message.id, WhatsAppService);
    // Meta bill cut FX4 (bd-w2daa.26): a lesson-plan tap on a teacher's OWN session ("Yes" to a
    // recent plan, "No lesson plan", "No") is answered by the analysis job, but reached its hand-off
    // only after the user, session and linker lookups — 2.24 s on sandbox, past the 2 s deadline.
    // One read of the session's kind, alongside the user lookup, puts "typing…" up as soon as we
    // know. A coach observation still answers with its text at once (no typing flash before it).
    const lpTapSession = lpJobAnsweredSession(tapIdOf(message));
    if (lpTapSession) {
      require('./shared/services/coaching/lp-coaching/lp-outcome-ack.service')
        .isSelfServeSession(lpTapSession)
        .then((selfServe) => { if (selfServe) InboundTyping.showNow(); })
        .catch(() => {});
    }
    // Meta bill cut FX7 (bd-w2daa.31): a tap whose whole answer is a free reaction (the coaching
    // survey "Yes", the commit card, "Taught it today", …) settles here, before its handler's lookups
    // and writes can outlast the 2 s deadline and put "typing…" up over nothing (TRIAGE #46).
    require('./shared/services/reaction-only-taps').settleAtDoor(tapIdOf(message));

    // Get or create user in database
    let user = null;
    try {
      user = await getOrCreateUser(from);
      logToFile('User retrieved/created', { userId: user.id, phoneNumber: from });
      // bd-b0qwk: name the requester on this request's context, so the cost of every model call it
      // makes, here or in any job it queues, says whom it was for. Optional call: suites that stub
      // the logger do not carry it.
      require('./shared/utils/structured-logger').setCorrelationUser?.(user.id);
    } catch (error) {
      // `error`, not `info` — an outage, not a routine miss. Downstream handlers must not read the null as "no account".
      logError(`❌ User lookup failed — ${require('./shared/services/phoneless-inbound').describeLookupFailure(error)}`, { phoneNumber: from, error: error.message, code: error.code || null });
    }

    // WHO IS HOLDING THIS HANDSET — decided once, here, for every message type
    // (bd-2yyry.1). A proven child is answered by StudentIngress.route() below;
    // everyone else — and every failure — takes the ordinary dispatch.
    const StudentIngress = require('./shared/services/student-ingress');
    if (user) {
      try { await StudentIngress.attach(user, from, { body: messageBody }); } catch (err) {
        logToFile('⚠️ student-ingress attach failed (non-fatal)', { error: err.message });
      }
    }

    // Track chat start for funnel analysis (for all message types)
    if (user) {
      try {
        // For text messages, pass the messageBody to extract session_id
        // For voice/audio messages, pass empty string (no session_id possible)
        const trackingMessage = messageType === 'text' ? messageBody : '';
        await trackChatStart(user, from, trackingMessage);
      } catch (error) {
        logToFile('⚠️ Error with funnel tracking', { error: error.message });
        // Continue - tracking failure shouldn't break bot
      }

      // Track broadcast reply engagement (non-blocking)
      trackBroadcastReply(user.id).catch(err => {
        logToFile('⚠️ Error tracking broadcast reply', { error: err.message });
      });
    }

    // A child's message is routed here (bd-2yyry.3): a quiz code, an answer,
    // /video, the child menu, a school question — and one short line for
    // everything else. Returns false for every other handset.
    if (await StudentIngress.route({ message, messageType, messageBody, from, user })) return;

    // bd-ik5e8j.5 (queue #85) — the first-touch how-to film. Here, after the user lookup and the child check and
    // before routing by type, so every message a person sends passes it once (statuses and request_welcome never
    // reach this line). Film 1 goes to a covered teacher on her first message, then her message is handled as
    // today; it never throws and waits at most SEND_TIMEOUT_MS (howto-first-touch.service). Off unless the
    // howto_first_touch switch covers her.
    if (user) {
      await require('./shared/services/howto-first-touch.service').maybeSendHowtoFirstTouch({ user, from, correlationId });
    }

    // The data analyst on WhatsApp (services/data-analyst/entry.js): someone the data_analyst_whatsapp switch
    // names sends "data" and asks ICT data questions until "menu" or 30 min idle, answered from the data team's
    // governed MCP. Off unless DATA_MCP_URL (and its address and model key) are set; everyone else, and every
    // message outside data mode, falls through to the text handler unchanged. A failure here never stops it.
    if (user && messageType === 'text' && messageBody) {
      try {
        if (await require('./shared/services/data-analyst/entry').maybeHandleDataAnalyst({ user, from, messageBody, correlationId, messageId: message.id })) return;
      } catch (err) {
        logError('data analyst door failed (non-fatal)', { error: err.message });
      }
    }

    // Route to appropriate handler based on message type
    if (messageType === 'text' && messageBody) {
      await handleTextMessage(message, from, messageBody, user);
    } else if (messageType === 'audio' || messageType === 'voice') {
      await handleVoiceMessage(message, from, user);
    } else if (messageType === 'image' && message.image) {
      // Handle image messages for multimodal vision analysis
      await handleImageMessage(message, from, user);
    } else if (messageType === 'document' && message.document) {
      // Handle document uploads (lesson plans for coaching)
      await handleDocumentMessage(message, from, user);
    } else if (messageType === 'interactive' && message.interactive?.type === 'button_reply') {
      // Handle interactive button responses
      const buttonId = message.interactive.button_reply.id;
      logToFile('📱 Interactive button clicked', { buttonId, from });

      // "Pick up where you left off" / "Start fresh" — the answer to an interrupted
      // task the sweeper offered back. Routed FIRST because it is a decision about a
      // task that is already paused: any other branch that matched would start
      // something new on top of it. The handler returns false for ids it does not
      // own, so nothing else is shadowed.
      if (user) {
        const ConversationResume = require('./shared/services/conversation-resume.service');
        if (await ConversationResume.handleResumeButton(user, from, buttonId)) return;
      }

      // bd-d2bdah: the two buttons under "is this your school?" (a colleague's invite). false for any other id.
      if (user && buttonId.startsWith('sjoin_')) {
        const { getUserLanguage } = require('./shared/utils/language-cache');
        let language;
        try { language = await getUserLanguage(user.id); } catch (_) { language = undefined; }
        if (await require('./shared/services/schools/school-invite.chat').handleJoinButton({ user, phone: from, buttonId, language })) return;
      }

      // Queue #266 — "Continue on WhatsApp" (coach_app_wa:<kind>), the reply button that follows the app's button for a
      // coach on the portal's HITL switches (app-redirect 2h): a coach's tap starts today's WhatsApp /observe; anyone
      // else gets the app again, never the WhatsApp flow. false only for an id that is not this button.
      if (user && buttonId.startsWith('coach_app_wa:')) {
        const { handleContinueButton } = require('./shared/services/observe/coach-observe-continue-tap');
        const { getUserLanguage } = require('./shared/utils/language-cache');
        let language;
        try { language = await getUserLanguage(user.id); } catch (_) { language = undefined; }
        if (await handleContinueButton(user, from, buttonId, { language })) return;
      }

      // The data analyst's buttons (services/data-analyst/entry.js): Ask another, Main menu, Data answer / Normal, a quick
      // pick, a clarifying option. A hand-back (Main menu, Normal) runs the ordinary text handler with those words.
      if (buttonId.startsWith('da_')) {
        try {
          const r = await require('./shared/services/data-analyst/entry').handleDataAnalystButton({ user, from, buttonId, messageId: message.id });
          if (r.handled) {
            if (r.normalText) await handleTextMessage(message, from, r.normalText, user);
            return;
          }
        } catch (err) {
          logError('data analyst button failed (non-fatal)', { error: err.message });
        }
      }

      // /feedback's three topic buttons (nfb_topic_<topic>): the tap opens the one-message report. false (switch off,
      // no user) → the chain below runs as before.
      if (buttonId.startsWith('nfb_topic_')) {
        try {
          const WaFeedback = require('./shared/services/feedback/whatsapp-feedback-intake.service');
          if (await WaFeedback.tryHandleButton({ user, from, buttonId })) return;
        } catch (err) {
          logToFile('⚠️ WhatsApp feedback topic tap failed — today\'s handling', { error: err && err.message }, 'error');
        }
      }

      // ── first touch: the maker fallback's three buttons (quiz_maker_page; off or a throw → today's chain) ──
      if (buttonId.startsWith('ft_fb_')) {
        try {
          if (await require('./shared/services/first-touch/maker.fallback').handleFallbackButton({ user, phone: from, id: buttonId, lang: user && user.preferred_language })) return;
        } catch (err) {
          logToFile('⚠️ first touch: the fallback tap failed — today\'s handling', { error: err && err.message });
        }
      }
      // ── end first touch ──

      // Child test (bd-s1oo0.4): every ctst_ button (offer, Present/Absent/Refused, Stop, Menu,
      // No strip photo) belongs to the child test. Inert unless CHILD_TEST_ENABLED; false → the
      // chain below runs as before.
      if (user && buttonId.startsWith('ctst_')) {
        const ChildTest = require('./shared/handlers/child-test.handler');
        if (await ChildTest.handleButton(user, from, buttonId)) return;
      }

      // bd-2712 — "Grade another teacher?" after a Supervisor Remark submit.
      // Re-enters through handleRemarkCommand rather than reaching into the flow
      // sender directly, so BOTH gates (capability + open cycle) are re-checked:
      // a cycle can close between two teachers, and a principal must not keep a
      // private door open just because she was mid-session.
      if (buttonId === 'remark_next') {
        const { handleRemarkCommand } = require('./shared/handlers/remark-command.handler');
        await handleRemarkCommand(user, from, '/remark');
        return;
      }

      // The end-of-module exam offer, sent when the last unit of a module is
      // completed. Routed BEFORE the module/quiz prefixes below because
      // `module_exam_start_` must not be mistaken for either.
      if (buttonId.startsWith('module_exam_start_')) {
        if (await buttonRedirectsToApp('teacher_training', user, from, 'module_exam_button')) return;
        const courseId = buttonId.replace('module_exam_start_', '');
        const QuizDelivery = require('./shared/services/training/quiz-delivery.service');
        await QuizDelivery.startModuleExam(user.id, courseId, from);
        return;
      }
      // Teacher-training module + quiz buttons
      if (buttonId.startsWith('training_module_done_')) {
        const moduleId = buttonId.replace('training_module_done_', '');
        const ContentDelivery = require('./shared/services/training/content-delivery.service');
        await ContentDelivery.handleModuleDone(user.id, moduleId, from);
        return;
      }
      if (buttonId === 'training_pause') {
        await WhatsAppService.sendMessage(from, '⏸ Paused. Send /training when you want to pick up where you left off.');
        return;
      }
      // immediate retry of a failed module quiz. Must be matched
      // BEFORE the generic `training_quiz_` answer handler below, whose id
      // regex expects `training_quiz_<uuid>_<option>` and would reject this.
      if (buttonId.startsWith('training_quiz_retry_')) {
        const moduleId = buttonId.replace('training_quiz_retry_', '');
        const QuizDelivery = require('./shared/services/training/quiz-delivery.service');
        await QuizDelivery.startTrainingQuiz(user.id, parseInt(moduleId, 10), from);
        return;
      }
      if (buttonId.startsWith('training_quiz_')) {
        const QuizDelivery = require('./shared/services/training/quiz-delivery.service');
        // bd-2525: pass the inbound wamid so the answer tap itself gets the
        // ✅/❌ reaction.
        await QuizDelivery.handleQuizButton(user.id, buttonId, from, message.id);
        return;
      }
      // BH open-ended capstone start 
      if (buttonId.startsWith('capstone_start_')) {
        if (await buttonRedirectsToApp('teacher_training', user, from, 'capstone_button')) return;
        const CapstoneDelivery = require('./shared/services/training/capstone-delivery.service');
        await CapstoneDelivery.handleCapstoneButton(user.id, buttonId, from);
        return;
      }

      // Commitment-card buttons ("Will you commit to trying this in your next
      // class?" → Yes / Maybe later / Not for me) — sent after every self-serve
      // coaching report. They were registered nowhere: every tap fell through to
      // generic text handling and was lost. One-line delegation; id parsing, the
      // record merge and the ack live in the service.
      if (buttonId.startsWith('card_')) {
        const { handleCardButton } = require('./shared/services/coaching/coaching-card/card-response.service');
        // Meta bill cut (N2-C11): the tap's wamid lets the ack be a free ✅ reaction.
        if (await handleCardButton(buttonId, from, user && user.preferred_language, message.id)) return;
      }

      // Coaching survey buttons (👍 Yes / 👎 Not really) — sent once the report AND the
      // voice debrief have both landed. Must be registered here: an unrecognised prefix
      // falls through to generic text handling and the tap is silently lost.
      if (buttonId.startsWith('coaching_fb_yes_') || buttonId.startsWith('coaching_fb_no_')) {
        const CoachingFeedbackService = require('./shared/services/coaching/coaching-feedback.service');
        // FX4: the tap's wamid — the thank-you is a 🙏 reaction on it.
        await CoachingFeedbackService.handleFeedbackButton(buttonId, from, { messageId: message.id });
        return;
      }

      // LP feedback survey buttons (👍 Yes / 👎 Not really) — 30s after LP delivery
      if (buttonId.startsWith('lp_feedback_yes_') || buttonId.startsWith('lp_feedback_no_')) {
        const LpFeedbackService = require('./shared/services/lp-feedback.service');
        // FX1: the tap's wamid — the receipt is a 🙏 reaction on it.
        await LpFeedbackService.handleFeedbackButton(buttonId, from, { messageId: message.id });
        return;
      }

      // 6-12 lesson survey (bd-86ivw) — `lp612_fb_(yes|no)_(en|ur)_<segment_id>`, sent a short
      // while after a 6-12 PDF lands. A SEPARATE prefix from `lp_feedback_` above because the
      // lesson is identified by a text segment id, not a lesson_plans UUID, and that branch's
      // regex would reject it. Registered here beside its siblings: an emitted prefix with no
      // dispatcher falls through to generic text handling and the tap is silently lost.
      if (buttonId.startsWith('lp612_fb_')) {
        const Lp612FeedbackService = require('./shared/services/lp612-feedback.service');
        if (await Lp612FeedbackService.handleFeedbackButton(buttonId, from)) return;
      }

      // Assessment survey — `asmt_fb_(yes|no)_<paper uuid>`, sent 30s after a paper and its key
      // land. Its own prefix: no sibling regex accepts it, and an undispatched tap is lost silently.
      if (buttonId.startsWith('asmt_fb_')) {
        const AssessmentFeedbackService = require('./shared/services/assessment/assessment-feedback.service');
        if (await AssessmentFeedbackService.handleAssessmentFeedbackButton(buttonId, from)) return;
      }

      // 6-12 usage follow-up (bd-b708h) — `lp612_used_(taught|planned|not_yet)_<segment_id>`,
      // the second question on the 👍 path. It answers "was a lesson TAUGHT", which is the one
      // thing this lane cannot infer: a render row is a cache miss, not a delivery.
      // Kept ABOVE the `lp_used_` branch so the two prefixes stay visibly distinct — they do not
      // overlap (`lp612_used_` does not start with `lp_used_`), and the K-5 regex demands a UUID
      // where this one carries a segment id, so a mis-route would silently drop the tap.
      if (buttonId.startsWith('lp612_used_')) {
        const Lp612FeedbackService = require('./shared/services/lp612-feedback.service');
        if (await Lp612FeedbackService.handleUsageButton(buttonId, from, { messageId: message.id })) return;
      }

      // LP usage follow-up (bd-vw0aj) — the 👍 path when a voice note was delivered.
      // `lp_used_(taught|planned|not_yet)_<uuid>`. An unregistered prefix falls through to
      // generic text handling and the tap is silently lost, so this must stay beside the
      // survey buttons it follows.
      if (buttonId.startsWith('lp_used_')) {
        const LpFeedbackService = require('./shared/services/lp-feedback.service');
        await LpFeedbackService.handleUsageButton(buttonId, from, { messageId: message.id });
        return;
      }

      // FEAT-080  — Oxbridge Grade 6-12 LP picker buttons.
      // `oxbridge_lp_pick_<catalogRowId>` → deliver the verbatim Oxbridge LP.
      // `oxbridge_lp_rumi`                → re-run the standard LLM LP path.
      if (buttonId.startsWith('oxbridge_lp_pick_') || buttonId === 'oxbridge_lp_rumi') {
        const OxbridgeLpService = require('./shared/services/oxbridge-lp.service');
        const pending = await OxbridgeLpService.getPendingPicker(from);
        try {
          if (buttonId.startsWith('oxbridge_lp_pick_')) {
            const rowId = parseInt(buttonId.replace('oxbridge_lp_pick_', ''), 10);
            const row = await OxbridgeLpService.getById(rowId);
            const language = (pending && pending.language) || 'en';
            if (row) {
              // Whose ask it was, for its lifecycle row (LP_LIFECYCLE_PATHS) — the delivery itself is unchanged.
              await OxbridgeLpService.deliverOxbridgeLp(from, row, language, { userId: user && user.id });
            } else {
              await WhatsAppService.sendMessage(
                from,
                language === 'ur'
                  ? 'معذرت — Oxbridge لیسن پلان دستیاب نہیں ہو سکا۔'
                  : "Sorry — that Oxbridge lesson plan wasn't available."
              );
            }
          } else {
            // "Generate Rumi LP" — re-invoke the normal LLM LP path using the
            // topic we cached at picker-send time.
            const topic = (pending && pending.topic) || '';
            const language = (pending && pending.language) || null;
            if (topic && user) {
              const { handleLessonPlanRequest } = require('./shared/handlers/text-message.handler');
              const typingController = WhatsAppService.startContinuousTypingIndicator(from, message.id);
              try {
                await handleLessonPlanRequest(from, topic, user, null, language, typingController);
              } finally {
                try { typingController.stop(); } catch (_) { /* best-effort */ }
              }
            } else {
              await WhatsAppService.sendMessage(
                from,
                'OK — please tell me the topic again and I\'ll generate a fresh lesson plan.'
              );
            }
          }
        } finally {
          await OxbridgeLpService.clearPendingPicker(from);
        }
        return;
      }

      // Coaching confirmation buttons
      if (buttonId.startsWith('coaching_confirm_')) {
        const sessionId = buttonId.replace('coaching_confirm_', '');
        // NC1: the tap's wamid lets the Yes get a free ⏳ reaction instead of Step 1/5.
        await CoachingService.handleConfirmation(sessionId, from, true, message.id);
      } else if (buttonId.startsWith('att_method_') || buttonId.startsWith('att_register_')
                 || buttonId.startsWith('att_voice_') || buttonId.startsWith('att_class_')) {
        if (user?.id) { await handleAttendanceTap(buttonId, from, user); }
        else { await WhatsAppService.sendMessage(from, 'Please say "register" first.'); }
} else if (buttonId.startsWith('coaching_cancel_')) {
        const sessionId = buttonId.replace('coaching_cancel_', '');
        await CoachingService.handleConfirmation(sessionId, from, false);
      }
      // /observe2 — "How long is this period?" → save it, send the live field form.
      else if (buttonId.startsWith('obs2_period:')) {
        const Observe2Start = require('./shared/services/observe/observe2/start');
        const claimed = user ? await Observe2Start.handlePeriodButton(user, from, buttonId) : false;
        if (!claimed) logToFile('⚠️ /observe2 period button not handled', { buttonId, hasUser: !!user }, 'warn');
      }
      // /observe2 — "Fill the form" on a recording saved before its form (record first, fill later).
      else if (buttonId.startsWith('obs2_fill:')) {
        const Observe2Start = require('./shared/services/observe/observe2/start');
        const claimed = user ? await Observe2Start.handleFillButton(user, from, buttonId) : false;
        if (!claimed) logToFile('⚠️ /observe2 fill button not handled', { buttonId, hasUser: !!user }, 'warn');
      }
      // bd-tju8f — resume / cancel family. ORDER: the *_yes_/_no_ variants must
      // precede the bare observe_cancel_ prefix they share.
      else if (buttonId.startsWith('observe_cancel_yes_')) {
        const ObserveResume = require('./shared/services/observe/observe-resume.service');
        if (user) await ObserveResume.cancelObservation(buttonId.replace('observe_cancel_yes_', ''), from, user);
      }
      else if (buttonId.startsWith('observe_cancel_no_')) {
        const ObserveResume = require('./shared/services/observe/observe-resume.service');
        if (user) await ObserveResume.keepObservation(buttonId.replace('observe_cancel_no_', ''), from, user);
      }
      else if (buttonId.startsWith('observe_cancel_')) {
        const ObserveResume = require('./shared/services/observe/observe-resume.service');
        if (user) await ObserveResume.askCancel(buttonId.replace('observe_cancel_', ''), from, user);
      }
      else if (buttonId.startsWith('observe_form_')) {
        const ObserveResume = require('./shared/services/observe/observe-resume.service');
        if (user) await ObserveResume.sendForm(buttonId.replace('observe_form_', ''), from, user);
      }
      else if (buttonId.startsWith('observe_retry_')) {
        const ObserveResume = require('./shared/services/observe/observe-resume.service');
        if (user) await ObserveResume.runRetry(buttonId.replace('observe_retry_', ''), from, user);
      }
      else if (buttonId.startsWith('observe_ok_')) {
        logToFile('🔁 observe-resume: wait acknowledged', { buttonId });
      }
      // FEAT-102 /observe buttons — teacher-manage / send-to-teacher / debrief
      else if (buttonId.startsWith('observe_tmg_')) {
        const ObserveSend = require('./shared/services/observe/observe-send.service');
        if (user) await ObserveSend.handleTeacherManageButton(user, from, buttonId);
        else logToFile('⚠️ observe teacher-manage button without user', { buttonId });
      }
      else if (buttonId.startsWith('observe_send_')) {
        const ObserveSend = require('./shared/services/observe/observe-send.service');
        const parsed = ObserveSend.parseSendButtonId(buttonId);
        if (parsed && user) {
          if (parsed.action === 'start') await ObserveSend.startSendFlow(parsed.sessionId, from, user);
          else if (parsed.action === 'later') await ObserveSend.handleSendLater(parsed.sessionId, from, user);
          else if (parsed.action === 'confirm') await ObserveSend.handleSendConfirm(parsed.sessionId, from, user, { messageId: message.id });
          else if (parsed.action === 'other') await ObserveSend.handleSendOther(parsed.sessionId, from, user);
          else if (parsed.action === 'cancel') await ObserveSend.handleSendCancel(parsed.sessionId, from, user);
          else if (parsed.action === 'retry') await ObserveSend.handleSendRetry(parsed.sessionId, from, user);
        } else {
          logToFile('⚠️ observe send button without user/parse', { buttonId, hasUser: !!user });
        }
      }
      else if (buttonId.startsWith('observe_debrief_now_') || buttonId.startsWith('observe_debrief_later_')) {
        const ObserveDebrief = require('./shared/services/observe/observe-debrief.service');
        const parsed = ObserveDebrief.parseDebriefButtonId(buttonId);
        if (parsed && user) {
          if (parsed.action === 'now') await ObserveDebrief.startDebrief(parsed.sessionId, from, user);
          else await ObserveDebrief.handleDebriefLater(parsed.sessionId, from, user);
        } else {
          logToFile('⚠️ observe debrief button without user/parse', { buttonId, hasUser: !!user });
        }
      }
      // Lesson plan buttons
      else if (buttonId.startsWith('lessonplan_yes_')) {
        const sessionId = buttonId.replace('lessonplan_yes_', '');
        await CoachingService.handleLessonPlanResponse(sessionId, from, true);
        // R165: the document she sends next belongs to THIS observation.
        try {
          await require('./shared/services/coaching/media-target.service').setTarget(user.id, sessionId, 'lp');
        } catch (targetErr) {
          logToFile('⚠️ media-target: could not record lp target (non-fatal)', { sessionId, error: targetErr.message });
        }
      } else if (buttonId.startsWith('lessonplan_no_')) {
        const sessionId = buttonId.replace('lessonplan_no_', '');
        await CoachingService.handleLessonPlanResponse(sessionId, from, false);
      }
      // bd-2c1gj — "use this lesson plan?" after a coach picks from the LP list
      // on an observation: "Yes" links it, "Change lesson plan" re-sends the menu.
      else if (buttonId.startsWith('lpconfirm_')) {
        const { handleLpConfirmTap } = require('./shared/services/coaching/lp-coaching/lp-list-selection.handler');
        // R165: pass WHO tapped, as the list tap does.
        await handleLpConfirmTap(buttonId, from, { userId: user?.id });
      }
      // Classroom-photo prompt buttons (Phase 1C-B). The photo-prompt.service
      // emits these IDs but neither was previously routed → sessions got stuck
      // at status=awaiting_photo with no way for the teacher to advance.
      // "No" → transition to the LP prompt (same next step as post-photo).
      // "Yes" → set status=awaiting_classroom_photo and tell the teacher to
      //         upload the photo now (image-message.handler picks it up).
      else if (buttonId.startsWith('photo_no_')) {
        const sessionId = buttonId.replace('photo_no_', '');
        logToFile('📸 User declined classroom photo — advancing to LP prompt', { sessionId, from });
        // One owner for landing on the lesson-plan step: it merges conversation_state,
        // takes recents from the session OWNER and language from the TAPPER, sends before
        // it commits, and refuses a session that has already been cancelled.
        const { advanceToLessonPlanStep } = require('./shared/services/coaching/lp-coaching/lp-step.service');
        await advanceToLessonPlanStep({ sessionId, from, tapperUserId: user.id });
      } else if (buttonId.startsWith('photo_yes_')) {
        const sessionId = buttonId.replace('photo_yes_', '');
        // One owner for landing on the classroom-photo step: it merges
        // conversation_state, takes the language from the TAPPER, re-points the
        // media target at this observation, and REFUSES a session that has
        // already been cancelled. This write used to sit here inline with no
        // status read, which is how "Yes" revived a cancelled observation while
        // its sibling "No" on the same message correctly refused (bd-n9832).
        const { advanceToClassroomPhotoStep } = require('./shared/services/coaching/classroom-photo/photo-yes.service');
        await advanceToClassroomPhotoStep({ sessionId, from, tapperUserId: user && user.id });
      }
      // bd-u35ex: the classroom-photo collection (image-message.handler.js Phase 3)
      // sends "Add another / Done" buttons (photo_more_ / photo_done_) after each
      // photo — but NEITHER had a handler, so tapping "Done" was a DEAD END: the
      // session stayed at awaiting_classroom_photo, analysis was never queued, and
      // no report was produced (only the early generic voice ack). This is the
      // "photo wiring off / lessons drop in the middle" cluster (R26/49/52/53 and
      // the downstream no-report reports). Both buttons are now wired.
      else if (buttonId.startsWith('photo_done_')) {
        const sessionId = buttonId.replace('photo_done_', '');
        logToFile('📸 User done adding classroom photos — advancing to LP prompt', { sessionId, from });
        // One owner for landing on the lesson-plan step: it merges conversation_state,
        // takes recents from the session OWNER and language from the TAPPER, sends before
        // it commits, and refuses a session that has already been cancelled.
        const { advanceToLessonPlanStep } = require('./shared/services/coaching/lp-coaching/lp-step.service');
        await advanceToLessonPlanStep({ sessionId, from, tapperUserId: user.id });
      }
      // bd-u35ex / bd-pzs9a: "Add another" — keep collecting. The whole tap lives in
      // add-another.service so it can be executed by a test; this branch only dispatches.
      else if (buttonId.startsWith('photo_more_')) {
        const sessionId = buttonId.replace('photo_more_', '');
        const { handleAddAnotherPhotoTap } = require('./shared/services/coaching/classroom-photo/add-another.service');
        // NC4: the tap's wamid lets "Add another" get a free 📸 reaction instead of a text.
        await handleAddAnotherPhotoTap({ sessionId, from, user, messageId: message.id });
      }
      // Stale session reminder buttons - Continue coaching.
      // The body lives in continue-coaching.service so it can be executed by a
      // test; this branch only dispatches.
      else if (buttonId.startsWith('coaching_continue_')) {
        const sessionId = buttonId.replace('coaching_continue_', '');
        const { handleContinueCoachingTap } = require('./shared/services/coaching/continue-coaching.service');
        await handleContinueCoachingTap({ sessionId, from, user });
      }
      // Stale session reminder buttons - Finish and get partial report
      else if (buttonId.startsWith('coaching_finish_')) {
        const sessionId = buttonId.replace('coaching_finish_', '');
        // The body lives in finish-early.service so it can be executed by a test
        // and so the status write goes through the shared terminal guard. This
        // button is the TWIN of coaching_continue_ on the very same reminder
        // message, and only the twin was guarded (bd-n9832).
        const { handleFinishCoachingTap } = require('./shared/services/coaching/finish-early.service');
        await handleFinishCoachingTap({ sessionId, from, user });
      }
      // Vocabulary comprehension button answers
      else if (buttonId.startsWith('vocab_answer_')) {
        const selectedOption = buttonId.replace('vocab_answer_', '');  // "1", "2", or "3"
        logToFile('📖 Vocabulary answer button clicked', { buttonId, selectedOption, from });

        // Check if user is in comprehension flow
        const RedisComprehensionService = require('./shared/services/redis-comprehension.service');
        // Correct function name (was getFlowByUserId, should be findActiveFlowByUser)
        const flowData = await RedisComprehensionService.findActiveFlowByUser(user.id);

        if (flowData) {
          const assessmentId = flowData.assessment_id; // Use correct property name
          const questions = flowData.questions;
          const currentQuestionIndex = flowData.current_question_index;
          const currentQuestion = questions[currentQuestionIndex];

          // Record the answer
          const isCorrect = currentQuestion.expected_answer === selectedOption;
          const answerResult = {
            questionId: currentQuestion.id,
            questionType: currentQuestion.type,
            question: currentQuestion.question,
            studentAnswer: selectedOption,
            expectedAnswer: currentQuestion.expected_answer,
            correct: isCorrect,
            confidence: 1.0,  // Button answers are definitive
            explanation: isCorrect ? 'Correct button selection' : 'Incorrect button selection'
          };

          // recordAnswer only takes 2 params (assessmentId, answerResult)
          const updatedFlow = await RedisComprehensionService.recordAnswer(
            assessmentId,
            answerResult
          );

          logToFile('✅ Vocabulary answer recorded', {
            assessmentId,
            questionIndex: currentQuestionIndex,
            selectedOption,
            isCorrect
          });

          // Send feedback
          if (isCorrect) {
            await WhatsAppService.sendMessage(from, '✅ Correct!');
          } else {
            await WhatsAppService.sendMessage(from, `❌ That was ${currentQuestion.expected_answer}`);
          }

          // Check if more questions
          const nextQuestionIndex = updatedFlow.current_question_index;
          if (nextQuestionIndex < questions.length) {
            const nextQuestion = questions[nextQuestionIndex];

            // Send next question (handle image questions)
            if (nextQuestion.imageUrl && nextQuestion.buttons) {
              await WhatsAppService.sendImageWithButtons(
                from,
                nextQuestion.imageUrl,
                `Question ${nextQuestionIndex + 1}/${questions.length}: ${nextQuestion.question}`,
                nextQuestion.buttons
              );
            } else {
              await WhatsAppService.sendMessage(
                from,
                `Question ${nextQuestionIndex + 1}/${questions.length}: ${nextQuestion.question}`
              );
            }
          } else {
            // All questions answered - finalize
            const ComprehensionService = require('./shared/services/reading/comprehension.service');
            const { data: assessment } = await supabase
              .from('reading_assessments')
              .select('grade_level')
              .eq('id', assessmentId)
              .single();

            const comprehensionAnalysis = await ComprehensionService.analyzeComprehension(
              questions,
              updatedFlow.answers,
              assessment?.grade_level || 2,
              user.language || 'en'
            );

            // Store results
            await supabase
              .from('reading_assessments')
              .update({
                comprehension_answers: updatedFlow.answers,
                comprehension_score: comprehensionAnalysis.score,
                comprehension_analysis: comprehensionAnalysis
              })
              .eq('id', assessmentId);

            // Clear Redis state
            await RedisComprehensionService.clearFlow(assessmentId);

            // Generate combined report
            const AnalysisService = require('./shared/services/reading/analysis.service');
            await AnalysisService.generateCombinedReport(
              assessmentId,
              user.id,
              from,
              user.language || 'en'
            );
          }
        } else {
          logToFile('⚠️ No comprehension flow found for vocab answer', { userId: user.id });
          await WhatsAppService.sendMessage(from, 'Please start a reading assessment first.');
        }
      }
      // Feature video consent buttons (Integration Point 1 - after feature completion)
      else if (buttonId.startsWith('show_feature_video_') || buttonId.startsWith('skip_feature_video_')) {
        logToFile('🎥 Feature consent button clicked', { buttonId, from, userId: user?.id });

        if (user) {
          const FeatureLinkerService = require('./shared/services/feature-linker.service');
          const handled = await FeatureLinkerService.handleConsentButtonResponse(user.id, from, buttonId);

          if (!handled) {
            logToFile('⚠️ Feature consent button not handled', { buttonId, userId: user.id });
          }
        } else {
          logToFile('⚠️ No user found for feature consent button', { buttonId, from });
        }
      }
      // Keyword detection consent buttons (Integration Point 3 - chat keywords)
      else if (buttonId.startsWith('keyword_show_video_') || buttonId.startsWith('keyword_skip_video_')) {
        logToFile('🔍 Keyword consent button clicked', { buttonId, from, userId: user?.id });

        if (user) {
          const FeatureKeywordDetectorService = require('./shared/services/feature-keyword-detector.service');
          const handled = await FeatureKeywordDetectorService.handleKeywordConsentButton(user.id, from, buttonId);

          if (!handled) {
            logToFile('⚠️ Keyword consent button not handled', { buttonId, userId: user.id });
          }
        } else {
          logToFile('⚠️ No user found for keyword consent button', { buttonId, from });
        }
      }
      // Issue #35: Video Style Selection - Carousel button callback
      else if (buttonId.startsWith('style_')) {
        logToFile('🎨 Video style button clicked', { buttonId, from, userId: user?.id });

        if (user) {
          const VideoOrchestrator = require('./shared/services/video/video-orchestrator.service');
          const { parseStyleFromButtonId } = require('./shared/handlers/text-message.handler');

          // Parse style from button ID (style_photorealistic → photorealistic)
          const selectedStyle = parseStyleFromButtonId(buttonId);

          // Check if user was awaiting style selection
          const styleState = await VideoOrchestrator.checkAwaitingStyle(user.id);

          if (styleState) {
            logToFile('✅ Processing video style selection', {
              userId: user.id,
              selectedStyle,
              topic: styleState.topic
            });

            await VideoOrchestrator.handleStyleSelection(
              user,
              from,
              selectedStyle,
              styleState.sessionId,
              styleState.topic,
              styleState.language,
              styleState.customization
            );
          } else {
            // No awaiting state - might be stale button click
            logToFile('⚠️ Style button clicked but no awaiting state', { buttonId, userId: user.id });
            await WhatsAppService.sendMessage(from,
              "That style selection has expired. Please use /video to start a new video request."
            );
          }
        } else {
          logToFile('⚠️ No user found for style button', { buttonId, from });
        }
      }
      // Exam Checker buttons
      else if (ExamCheckerHandler.isExamCheckerButton(buttonId)) {
        if (user) {
          await ExamCheckerHandler.handleExamButton(buttonId, from, user);
        } else {
          logToFile('⚠️ No user found for exam checker button', { buttonId, from });
        }
      }
      // Quiz invite buttons (free-message path) — a parent taps "Start Quiz"
      // or "Not now". No Rumi account required (parent isn't necessarily a user).
      else if (buttonId === 'quiz_invite_start') {
        const QuizSessionService = require('./shared/services/quiz/quiz-session.service');
        logToFile('▶️ quiz_invite_start tapped', { from });
        await QuizSessionService.startQuizFromInvite(from);
      }
      else if (buttonId === 'quiz_invite_skip') {
        const QuizSessionService = require('./shared/services/quiz/quiz-session.service');
        logToFile('⏭️ quiz_invite_skip tapped', { from });
        const state = await QuizSessionService.getActiveState(from);
        if (state) await QuizSessionService.endSession(from, state, 'incomplete');
      }
      // Quiz answer buttons: quiz_<questionId>_<A|B|C>
      else if (/^quiz_[a-zA-Z0-9\-]+_[ABC]$/i.test(buttonId)) {
        const QuizSessionService = require('./shared/services/quiz/quiz-session.service');
        logToFile('🅰️ Quiz answer button tapped', { buttonId, from });
        const state = await QuizSessionService.getActiveState(from);
        if (state) {
          await QuizSessionService.handleAnswer(from, buttonId, state);
        } else {
          logToFile('⚠️ Quiz answer tapped but no active state', { buttonId, from });
        }
      }
      // Follow-up LP buttons (post-report): stash intent + ask for next topic;
      // text-message.handler intercepts the reply and queues the LP.
      else if (
        buttonId.startsWith('quiz_revise_next_') ||
        buttonId.startsWith('quiz_revise_only_') ||
        buttonId.startsWith('quiz_extend_') ||
        buttonId.startsWith('quiz_bridge_')
      ) {
        const QuizFollowUpService = require('./shared/services/quiz/quiz-follow-up.service');
        await QuizFollowUpService.handleFollowUpButton(buttonId, user, from);
      }
      else if (buttonId === 'quiz_skip_followup') {
        logToFile('⏭️ quiz_skip_followup tapped', { from, userId: user?.id });
        // Silent skip — teacher acknowledged the report, no follow-up LP this round.
      }
      // Two-button confirmation on a quiz intent (send to class vs show in chat).
      else if (buttonId === 'quiz_send_to_class' || buttonId === 'quiz_show_in_chat') {
        try {
          const QuizIntentRouter = require('./shared/services/quiz/quiz-intent-router.service');
          await QuizIntentRouter.handleConfirmationButton(buttonId, user, from);
        } catch (err) {
          logToFile('❌ quiz intent button routing failed', { buttonId, error: err.message });
        }
      }
      // Student Video Library post-delivery survey (👍 Yes / 👎 Not really).
      else if (buttonId.startsWith('student_video_feedback_yes_') || buttonId.startsWith('student_video_feedback_no_')) {
        const StudentVideoFeedbackService = require('./shared/services/student-video-feedback.service');
        await StudentVideoFeedbackService.handleFeedbackButton(buttonId, from);
      }
      // bd-2482 (NIETE port of PK bd-2308/2313): Video quizzes — the offer
      // after a video, an answer tap, the share-with-class offer, the
      // invite-a-friend offer. All use the `vq_` prefix so they can never
      // collide with the parent-quiz `quiz_` ids handled elsewhere.
      // handleAnswer stays LAST: it treats anything left as an answer id, so
      // a new offer button placed after it would be swallowed as a wrong answer.
      else if (buttonId.startsWith('vq_')) {
        const VideoQuizService = require('./shared/services/quiz/video-quiz.service');
        const VideoQuizShare = require('./shared/services/quiz/video-quiz-share.service');
        const VideoQuizInvite = require('./shared/services/quiz/video-quiz-invite.service');
        // bd-2475 (ported from PK) — the watch-more/binge offer, chained
        // after a declined invite. Same LAST-before-handleAnswer placement,
        // same reason.
        const VideoQuizBinge = require('./shared/services/quiz/video-quiz-binge.service');
        const HandoutClass = require('./shared/services/quiz/handout-class.service');
        const handled = await VideoQuizService.handleOfferButton(buttonId, from)
          || await VideoQuizShare.handleShareButton(buttonId, from)
          || await VideoQuizInvite.handleInviteButton(buttonId, from)
          || await VideoQuizBinge.handleMoreButton(buttonId, from)
          // "Which class is this quiz for?" (vq_wc_) — before handleAnswer, like every offer.
          || await HandoutClass.handleTap(buttonId, from)
          // The tap's own wamid: the verdict's free ✅/❌ reaction lands on it.
          || await VideoQuizService.handleAnswer(from, buttonId, { messageId: message.id });
        if (!handled) {
          logToFile('⚠️ unrouted vq_ button', { buttonId, from });
        }
      }
      // Transcript quiz: which language the quiz should be written in
      // (tq_lang_ur_/tq_lang_en_). Matched BEFORE the generic `tq_` branch —
      // its own block so the two can be reviewed and merged independently.
      else if (buttonId.startsWith('tq_lang_')) {
        const TranscriptQuizOffer = require('./shared/services/quiz/transcript-quiz-offer.service');
        if (!(await TranscriptQuizOffer.handleLanguageButton(buttonId, from, user))) {
          logToFile('⚠️ unrouted tq_lang_ button', { buttonId, from });
        }
      }
      // The 15:00 quiz offer on the lessons a teacher planned (lpquiz_yes_/
      // lpquiz_no_). Its class-list rows arrive as list_reply, routed there.
      else if (buttonId.startsWith('lpquiz_')) {
        const LpQuizOffer = require('./shared/services/nudges/lp-quiz-offer.service');
        if (!(await LpQuizOffer.handleButton(buttonId, from, user))) {
          logToFile('⚠️ unrouted lpquiz_ button', { buttonId, from });
        }
      }
      // The teacher's /quiz home (tqh_make / tqh_reports / tqh_class). Its own
      // branch: `tqh_` does not start with `tq_`, so the one below never sees it.
      else if (buttonId.startsWith('tqh_')) {
        const TeacherQuizHome = require('./shared/services/quiz/teacher-quiz-home.service');
        if (!(await TeacherQuizHome.handleHomeButton(buttonId, from, user))) {
          logToFile('⚠️ unrouted tqh_ button', { buttonId, from });
        }
      }
      // Transcript quiz: the post-coaching offer (tq_yes_/tq_no_) and the
      // /quiz actions (tq_link_/tq_report_). Its own prefix on purpose —
      // never `quiz_` (parent quiz) or `vq_` (video quiz).
      else if (buttonId.startsWith('tq_')) {
        const TranscriptQuizOffer = require('./shared/services/quiz/transcript-quiz-offer.service');
        const TranscriptQuizList = require('./shared/services/quiz/transcript-quiz-list.service');
        // The tap's wamid: a 'Not now' is answered with a free reaction on it.
        const handled = await TranscriptQuizOffer.handleOfferButton(buttonId, from, { messageId: message.id })
          || await TranscriptQuizList.handleActionButton(buttonId, from);
        if (!handled) {
          logToFile('⚠️ unrouted tq_ button', { buttonId, from });
        }
      }
      // The coaching ask on the first lesson plan of the day (lpask_yes_/lpask_no_).
      // Its own prefix: "yes" opens the menu's Classroom Coaching door.
      else if (buttonId.startsWith('lpask_')) {
        const LpCoachingAsk = require('./shared/services/nudges/lp-coaching-ask.service');
        if (!(await LpCoachingAsk.handleButton(buttonId, from, user))) {
          logToFile('⚠️ unrouted lpask_ button', { buttonId, from });
        }
      }
      // Edit-class multi-class picker: open the edit-class flow for the chosen class.
      else if (buttonId.startsWith('edit_class_')) {
        const listId = buttonId.replace('edit_class_', '');
        logToFile('📋 Edit class button selected', { listId, userId: user?.id, from });
        if (!user?.id) {
          await WhatsAppService.sendMessage(from, 'Sorry, I could not identify your account. Please try "edit class" again.');
        } else if (!constants.EDIT_CLASS_FLOW_ID) {
          await WhatsAppService.sendMessage(from, 'Sorry, class editing is not available right now. Please try again later.');
        } else {
          const { data: classRow } = await supabase
            .from('student_lists')
            .select('id, class_name, section')
            .eq('id', listId)
            .eq('user_id', user.id)
            .eq('is_active', true)
            .single();
          if (!classRow) {
            await WhatsAppService.sendMessage(from, 'I could not find that class. Please say "edit class" to refresh your class list.');
          } else {
            const flowToken = `${user.id}:${classRow.id}`;
            await WhatsAppService.sendFlow(from, {
              flowId: constants.EDIT_CLASS_FLOW_ID,
              header: '📋 Edit Class',
              body: `Edit roster for ${classRow.section ? `${classRow.class_name} - ${classRow.section}` : classRow.class_name}`,
              buttonText: 'Edit Class',
              flowToken
            });
          }
        }
      }
      // bd-2482 (NIETE port of PK bd-1598): video-library broadcast
      // "Select Video" CTA arriving as an interactive button_reply.
      else if (buttonId === 'select_video' || isSelectVideoButton({ buttonId })) {
        await openStudentVideosFlowFromCta(message, from, user);
      }
      else {
        logToFile('⚠️ Unknown button ID', { buttonId });
      }
    } else if (messageType === 'button' && message.button) {
      // Issue #35: Handle carousel template button responses
      // Carousel template buttons come as messageType='button' with payload in message.button.payload
      const buttonPayload = message.button.payload;
      const buttonText = message.button.text;

      logToFile('🎠 Carousel template button clicked', {
        buttonPayload,
        buttonText,
        from,
        userId: user?.id
      });

      // bd-nnco2: the DC-intro broadcast's "View notification" quick-reply —
      // deliver the official FDE authorization letter (repo asset — no hosting,
      // no expiring URL) and log a countable tap event for broadcast tracking.
      if (buttonPayload === 'VIEW_FDE_NOTIFICATION') {
        logToFile('📄 FDE notification requested (broadcast button)', {
          event: 'broadcast.fde_notification_viewed',
          from,
          userId: user?.id || null,
        });
        // local require: `path` is NOT a module-scope import in this file, and an
        // untested branch is exactly where a ReferenceError hides (bd-nnco2 QA).
        const fdePdf = require('path').join(__dirname, 'shared', 'assets', 'fde-notification-digital-coach.pdf');
        await WhatsAppService.sendDocument(
          from,
          fdePdf,
          'FDE Notification - Digital Coach.pdf',
          'FDE کا سرکاری notification — Digital Coach'
        );
      }
      // Handle style_* payloads from video style carousel
      else if (buttonPayload && buttonPayload.startsWith('style_')) {
        if (user) {
          const VideoOrchestrator = require('./shared/services/video/video-orchestrator.service');
          const { parseStyleFromButtonId } = require('./shared/handlers/text-message.handler');

          // Parse style from payload (style_photorealistic → photorealistic)
          const selectedStyle = parseStyleFromButtonId(buttonPayload);

          // Check if user was awaiting style selection
          const styleState = await VideoOrchestrator.checkAwaitingStyle(user.id);

          if (styleState) {
            logToFile('✅ Processing video style selection (carousel template)', {
              userId: user.id,
              selectedStyle,
              topic: styleState.topic
            });

            await VideoOrchestrator.handleStyleSelection(
              user,
              from,
              selectedStyle,
              styleState.sessionId,
              styleState.topic,
              styleState.language,
              styleState.customization
            );
          } else {
            // No awaiting state - might be stale button click
            logToFile('⚠️ Style carousel button clicked but no awaiting state', {
              buttonPayload,
              userId: user.id
            });
            await WhatsAppService.sendMessage(from,
              "That style selection has expired. Please use /video to start a new video request."
            );
          }
        } else {
          logToFile('⚠️ No user found for carousel button', { buttonPayload, from });
        }
      } else if (buttonPayload && buttonPayload.startsWith('menu_')) {
        // Handle menu_* payloads from feature menu carousel
        if (user) {
          const MenuService = require('./shared/services/menu.service');

          logToFile('📋 Processing menu selection (carousel/list)', {
            userId: user.id,
            buttonPayload
          });

          await MenuService.handleMenuButtonResponse(
            user,
            from,
            buttonPayload,
            // Rule 20 (language protocol): `users` has NO `language` column, so the
            // old `user.language` read was always undefined and every menu tap was
            // handled in English — including for teachers who chose Urdu.
            user.preferred_language || 'en'
          );
        } else {
          logToFile('⚠️ No user found for menu button', { buttonPayload, from });
        }
      }
      // bd-2482 (NIETE port of PK bd-1598): video-library broadcast
      // "Select Video" QUICK_REPLY. Templates deliver QUICK_REPLY as
      // messageType:'button'; match payload OR button text (EN/UR) since
      // Meta strips the payload on some registrations.
      else if (isSelectVideoButton({ buttonPayload, buttonText })) {
        await openStudentVideosFlowFromCta(message, from, user);
      }
      // bd-07cjd — head-of-school broadcast: "Lesson Plans video" /
      // "Teacher Training video" reply with that video. MUST stay above the
      // bd-kggts fallthrough, where "Lesson Plans video" reads as an LP request.
      else if (matchHosVideoButton({ buttonPayload, buttonText })) {
        await sendHosVideo(matchHosVideoButton({ buttonPayload, buttonText }), from, {
          sendVideoByLink: (to, url) => WhatsAppService.sendVideoByLink(to, url),
          resolveUrl: (url) => require('./shared/storage/r2').getPresignedUrl(url, 3600),
          sendMessage: (to, text) => WhatsAppService.sendMessage(to, text),
          log: (event, data) => logToFile('🎬 HoS broadcast video tap', { event, ...data, userId: user?.id || null }),
        });
      }
      // bd-t9mxp.1 — "Send it" on the document_ready template (a quiz sheet or register held back by a closed
      // 24 h window). MUST stay above the bd-kggts fallthrough. The tap reopens the window; the handler re-runs
      // that delivery to the tapper through its owning path (doc-ready-tap.js).
      else if (buttonPayload && buttonPayload.startsWith('doc_ready_')) {
        await require('./shared/services/doc-ready-tap').handleTap(buttonPayload, from, user);
      }
      // "Make a quiz" on the coaching report template (closed window): the payload names the session; the tap is the yes.
      else if (buttonPayload && buttonPayload.startsWith('tqr_')) {
        const TranscriptQuizOffer = require('./shared/services/quiz/transcript-quiz-offer.service');
        if (!(await TranscriptQuizOffer.handleReportQuizTap(buttonPayload, from))) logToFile('⚠️ unrouted tqr_ payload', { buttonPayload });
      }
      // bd-ri5o9.1 — the teacher tapped "Get Report" on the report-invite
      // template. MUST stay above the bd-kggts fallthrough: below it this branch
      // is unreachable, which is exactly the bug. The payload carries the session,
      // and the worker's 'teacher_tap' phase re-checks that `from` is the number
      // the coach named before it delivers anything.
      else if (matchObserveReportTap({ payload: buttonPayload, text: buttonText })) {
        const sessionId = matchObserveReportTap({ payload: buttonPayload, text: buttonText });
        logToFile('📨 observe report tap received', {
          event: 'observe.report.tap_received', sessionId, from, userId: user?.id || null,
        });
        const CoachingJobQueueService = require('./shared/services/coaching/coaching-job-queue.service');
        await CoachingJobQueueService.queueObserveTeacherReport(sessionId, { from, phase: 'teacher_tap' });
      }
      // …the same button with the payload stripped by Meta (bd-2482 class). The
      // label proves intent but never WHICH report, so we must not guess a
      // session — tell the teacher we are on it and leave a countable event.
      else if (isObserveReportTapText(buttonText)) {
        logToFile('📨 observe report tap — text only, no session payload', {
          event: 'observe.report.tap_no_payload', buttonText, from, userId: user?.id || null,
        });
        await handleTextMessage(message, from, String(buttonText).trim(), user);
      }
      // FALLTHROUGH (bd-kggts). A QUICK_REPLY is the teacher saying that phrase —
      // so route its text through the normal text path instead of dead-ending.
      //
      // Before this, anything that was not style_* or the bd-2482 video CTA was
      // logged and dropped. The K-5 lesson-plan broadcast button
      // ("Lesson Plans & Assessment") matches the LP intent matcher at STRONG tier,
      // but the text never reached the matcher, so tapping it did nothing.
      //
      // Text first, payload second: Meta strips the payload on some registrations
      // (already learned on bd-2482), so the visible label is the reliable signal.
      else {
        const asText = String(buttonText || buttonPayload || '').trim();
        // bd-ri5o9.1 — this fallthrough is deliberately silent about intent, so a
        // payload nobody routes becomes an ordinary chat message with no error
        // anywhere. That is how the whole report-tap path stayed dead for a month.
        // Emit a countable event so the NEXT unrouted payload is visible on day one.
        if (buttonPayload) {
          logToFile('⚠️ Template button payload matched no branch — routed as text', {
            event: 'observe.report.tap_unrouted', buttonPayload, buttonText, from,
          });
        }
        if (asText) {
          logToFile('↩️ Template button → text handler', { asText, buttonPayload, from });
          await handleTextMessage(message, from, asText, user);
        } else {
          logToFile('⚠️ Template button with no text or payload', { buttonPayload, buttonText });
        }
      }
    } else if (messageType === 'interactive' && message.interactive?.type === 'nfm_reply') {
      // Handle WhatsApp Flow submissions (registration, reading assessment, etc.)
      const flowName = message.interactive?.nfm_reply?.name || '';

      // Parse response_json to determine flow type
      let responseJson = {};
      try {
        responseJson = JSON.parse(message.interactive?.nfm_reply?.response_json || '{}');
      } catch (error) {
        logToFile('❌ Failed to parse flow response_json', { from, error: error.message });
      }

      // bd-2482 (NIETE port of PK bd-2309/2338): video-quiz Flow submissions
      // are routed on the FLOW TOKEN (`vq:<sessionId>:<questionId>` for a
      // picture-answer, `vqjoin:...` for a new student's name+class) — not on
      // response shape, since a generic {screen_0_..: "2"} payload would have
      // to be guessed at. The token is ours by construction.
      const vqToken = responseJson.flow_token || message.interactive?.nfm_reply?.flow_token || '';

      // The data analyst's question Flow (token `dataq:<userId>:<ts>`, services/data-analyst/entry.js). Claimed first and
      // unconditionally, as vqm: is, so detectFlowType's colon rule can never send it to attendance.
      if (typeof vqToken === 'string' && vqToken.startsWith('dataq:')) {
        try {
          await require('./shared/services/data-analyst/entry').handleDataAnalystFlowReply({ user, from, messageId: message.id, responseJson: { ...responseJson, flow_token: vqToken } });
        } catch (err) {
          logError('data analyst Flow reply failed (non-fatal)', { error: err.message });
        }
        return;
      }

      if (typeof vqToken === 'string' && vqToken.startsWith('vqjoin:')) {
        try {
          const VideoQuizShare = require('./shared/services/quiz/video-quiz-share.service');
          const handled = await VideoQuizShare.handleJoinFlowReply(from, vqToken, responseJson);
          if (handled) return;
        } catch (joinErr) {
          logToFile('❌ student join Flow reply routing failed', { error: joinErr.message });
        }
      }

      // A "select all that apply" answer comes back from its own Flow with the
      // token `vqm:<sessionId>:<questionId>`. Routed FIRST and unconditionally:
      // handleMultiFlowReply() claims every `vqm:` reply, readable or not,
      // because detectFlowType()'s attendance_marking rule matches ANY
      // flow_token containing a colon — the misroute that has already eaten the
      // exam-generator, observe and training-msq flows.
      if (typeof vqToken === 'string' && vqToken.startsWith('vqm:')) {
        try {
          const VideoQuizService = require('./shared/services/quiz/video-quiz.service');
          const handled = await VideoQuizService.handleMultiFlowReply(from, vqToken, responseJson);
          if (handled) return;
        } catch (vqmErr) {
          logToFile('❌ multi-select quiz Flow reply routing failed', { error: vqmErr.message }, 'error');
          return;
        }
      }

      // bd-ra8xu.60: the Observation Notes Flow (token `obsnotes:<sessionId>`). Claimed first and unconditionally, as
      // vqm: is, so detectFlowType's colon rule can never send it to attendance; the handler never throws.
      if (typeof vqToken === 'string' && vqToken.startsWith('obsnotes:')) {
        const ObservationNotes = require('./shared/services/observe/observation-notes');
        await ObservationNotes.handleFlowReply(user, from, vqToken, responseJson, { messageId: message.id });
        return;
      }

      if (typeof vqToken === 'string' && vqToken.startsWith('vq:')) {
        try {
          const [, , questionId] = vqToken.split(':');
          const picked = Object.entries(responseJson)
            .filter(([k]) => k !== 'flow_token')
            .map(([, v]) => v)
            .find((v) => /^\d+$/.test(String(v)));
          if (questionId && picked !== undefined) {
            const VideoQuizService = require('./shared/services/quiz/video-quiz.service');
            await VideoQuizService.handleAnswer(from, `vq_${questionId}_${picked}`, { messageId: message.id });
            return;
          }
          logToFile('⚠️ video-quiz Flow reply had no option index', { vqToken, responseJson });
        } catch (vqFlowErr) {
          logToFile('❌ video-quiz Flow reply routing failed', { error: vqFlowErr.message });
        }
      }

      // Use centralized flow type detection (fixes registration→attendance misrouting)
      const { detectFlowType } = require('./shared/utils/flow-type-detector');
      const flowType = detectFlowType(responseJson);

      logToFile('📋 Processing flow submission', {
        from,
        flowName,
        flowType,
        responseFields: Object.keys(responseJson)
      });

      const FlowResponseHandler = require('./shared/handlers/flow-response.handler');

      if (flowType === 'reading_assessment') {
        // Reading Assessment Flow
        logToFile('📖 Detected reading assessment flow submission', {
          from,
          responseFields: Object.keys(responseJson)
        });

        try {
          const success = await FlowResponseHandler.handleReadingAssessmentFlow(message, from, user.id);

          if (!success) {
            logToFile('❌ Reading assessment flow processing failed', { from, responseJson });
          } else {
            logToFile('✅ Reading assessment flow processed successfully', { from });
          }
        } catch (flowError) {
          logToFile('❌ Exception in reading assessment flow handler', {
            from,
            error: flowError.message,
            stack: flowError.stack,
            responseJson
          });
        }
      } else if (flowType === 'registration') {
        // Registration Flow
        logToFile('📝 Detected registration flow submission', {
          from,
          responseFields: Object.keys(responseJson)
        });

        // bd-x7aprz.2: ONE apology at most. The handler already sends it on failure; this branch
        // used to send a second, near-identical one on top (flow-response.handler.js).
        await FlowResponseHandler.routeRegistrationSubmission(message, from, user?.id);
      } else if (flowType === 'attendance_setup') {
        // Attendance Setup — endpoint flow's terminal ack. The endpoint at
        // /api/flows/attendance-setup already parsed the roster, created the
        // class, and rendered the confirmation in its own SUCCESS screen.
        // Nothing to do here except log completion.
        //
        // bd-2714: this used to call FlowResponseHandler.handleAttendanceSetupFlow,
        // which the 2026-08-10 teardown (696fbd9) deleted while leaving the call
        // behind — so every completion threw `is not a function` into a catch whose
        // user-visible error was suppressed on 2026-07-13. Silent, and live on main.
        logToFile('📋 Attendance setup flow completion (class already created by endpoint)', {
          from,
          responseFields: Object.keys(responseJson)
        });
      } else if (flowType === 'attendance_marking') {
        // Attendance Marking — endpoint flow's terminal ack. The endpoint at
        // /api/flows/attendance-marking already wrote the register through
        // attendance-write.service (one write path for both actors) and rendered
        // the tallies in its own SAVED screen. Nothing to do here except log.
        //
        // bd-2714: this used to call FlowResponseHandler.handleAttendanceMarkingFlow,
        // deleted by the 2026-08-10 teardown (696fbd9) with the call left behind.
        // Observed on staging 2026-08-14 08:01:40Z: the write succeeded ("Teacher
        // attendance saved", 3 present) and then the completion threw
        // `handleAttendanceMarkingFlow is not a function` — swallowed, so the
        // principal got no acknowledgement at all. Live on main too.
        //
        // This branch is also the seam a future register -> /staff hand-off travels
        // through, so it needs to stay reachable.
        logToFile('📋 Attendance marking flow completion (register already written by endpoint)', {
          from,
          responseFields: Object.keys(responseJson)
        });
      } else if (flowType === 'class_manager') {
        // /class. The endpoint wrote every change before the Flow closed and its
        // own SAVED screen confirmed it, so this branch only claims the completion
        // — without it the save fell to the "Thanks for your response! Type /menu…"
        // catch-all below.
        logToFile('🏫 Class manager flow completion (changes already written by endpoint)', {
          from,
          responseFields: Object.keys(responseJson)
        });
      } else if (flowType === 'roster') {
        // The Flow already showed the result on its own terminal screen; this is
        // the chat breadcrumb so the coach can see it later in the thread.
        //
        // Keyed off roster_action, not a fixed "saved": the same terminal screen
        // now closes a scan, a correction, a hand-over to a class teacher and an
        // untouched view, and the one line the coach can scroll back to has to
        // say which. The sentences live in roster-ack.js, next to the list of
        // actions the endpoint emits, and a test pins the two together.
        const { rosterAckText } = require('./shared/utils/roster-ack');
        await WhatsAppService.sendMessage(from, rosterAckText(responseJson));
      } else if (flowType === 'remark') {
        // Supervisor Remark (bd-2712). The endpoint already did every write
        // before the Flow closed, so this branch ONLY acknowledges — it must not
        // re-persist anything. Without it the principal lands on the catch-all
        // "Thanks for your response! Type /menu…", which reads as the evaluation
        // having gone nowhere (whatsapp-flows rules 10 + 11).
        logToFile('📝 Detected supervisor remark flow submission', {
          from, responseFields: Object.keys(responseJson),
        });
        try {
          const { resolveUx } = require('./shared/config/ux-strings');
          const left = Number(responseJson.remark_left || 0);
          const teacher = responseJson.remark_teacher || '';

          // ONE message, not two. The confirmation and the next-step prompt are
          // the same beat, and an earlier version sent the ack ("…Send /remark
          // again for the next teacher.") AND a button underneath — telling her
          // the same thing twice, once in prose she must retype and once as a tap.
          //
          // The button is single, not a yes/no pair: finishing is the common case
          // and must not cost a tap, so "no" is simply not answering. Any other
          // reply falls through to normal chat, which is why there is no state to
          // clear either.
          if (left > 0) {
            await WhatsAppService.sendInteractiveButtons(from, {
              body: resolveUx('remarkAckSubmitted', {
                user,
                params: { teacher, left: resolveUx('remarkAnotherPrompt', { user }) },
              }),
              buttons: [{ id: 'remark_next', title: resolveUx('remarkAnotherButton', { user }) }],
            });
          } else {
            await WhatsAppService.sendMessage(from, resolveUx('remarkAckSubmitted', {
              user,
              params: { teacher, left: resolveUx('remarkAckAllDone', { user }) },
            }));
          }
        } catch (ackError) {
          logError('❌ Exception acking supervisor remark', {
            from, error: ackError.message, stack: ackError.stack,
          });
        }
      } else if (flowType === 'teacher_training') {
        // Teacher Training Flow — hand off to FlowResponseHandler which routes
        // by training_action to content delivery or grand quiz start.
        logToFile('🎓 Detected teacher training flow submission', {
          from,
          responseFields: Object.keys(responseJson)
        });
        try {
          await FlowResponseHandler.handleTeacherTrainingFlow(message, from, user.id);
        } catch (flowError) {
          logToFile('❌ Exception in teacher training flow handler', {
            from, error: flowError.message, stack: flowError.stack
          });
          await WhatsAppService.sendMessage(from, 'Sorry, something went wrong loading your training content. Please try /training again.');
        }
      } else if (flowType === 'training_msq') {
        // Training multi-answer question — the CheckboxGroup Flow's completion
        // payload IS the answer. Unlike the other endpoint flows nothing was
        // persisted during the exchange (the screen completes rather than
        // round-tripping), so this branch owns the write: grade the set,
        // advance the attempt, send the next question.
        logToFile('🎓 Detected multi-answer training question submission', {
          from,
          responseFields: Object.keys(responseJson)
        });
        try {
          const QuizDelivery = require('./shared/services/training/quiz-delivery.service');
          // message.id is the wamid of the teacher's own Flow submission, so the
          // ✅/❌ verdict reaction lands on her message exactly as it does on the
          // interactive-list surface (bd-2525 / bd-43496).
          const recorded = await QuizDelivery.handleQuizFlowSubmission(user.id, responseJson, from, message.id);
          if (!recorded) {
            logToFile('⚠️ Multi-answer submission was not recorded', { from });
          }
        } catch (msqError) {
          logToFile('❌ Exception handling multi-answer training submission', {
            from, error: msqError.message, stack: msqError.stack
          });
          await WhatsAppService.sendMessage(from, 'Sorry, something went wrong saving your answer. Please send /training to continue.');
        }
      } else if (flowType === 'observe') {
        // FEAT-102: the editable FICO observation form was submitted. The
        // endpoint already applied the observer's v2 edits; ack + offer the
        // debrief (Now / Later). Failure here never un-persists the submission.
        try {
          const { observeStrings } = require('./shared/services/observe/observe-strings');
          const ObserveDebrief = require('./shared/services/observe/observe-debrief.service');
          const tokenParts = (responseJson.flow_token || '').split(':');
          const observerId = tokenParts[0];
          const observeSessionId = tokenParts[1];
          const { data: obsRow } = await supabase
            .from('users').select('preferred_language').eq('id', observerId).maybeSingle();
          const obsLang = clampLanguage(obsRow?.preferred_language);
          const S = observeStrings(obsLang);
          if (observerId) await ObserveDebrief.clearStateAfterSubmit(observerId, observeSessionId);
          // "Saved" and "debrief now or later?" — one buttons message, ack on top.
          await ObserveDebrief.acknowledgeFormSubmitted(from, observeSessionId, S);
          logToFile('🔭 Observe FICO submission acknowledged', { from, sessionId: observeSessionId });
        } catch (observeAckErr) {
          logToFile('⚠️ observe ack failed (submission itself already persisted)', { error: observeAckErr.message });
        }
      } else if (flowType === 'observe_visit') {
        // bd-2432 (port of main-bot FEAT-116 bd-2301): the visit picker's
        // "Start observation" completion — bind the picked teacher and send
        // the record prompt. Without this branch the completion falls to the
        // generic "/menu" fallback below (the exact upstream bd-2294 failure).
        logToFile('🔭 Detected observe-visit flow submission', { from, responseFields: Object.keys(responseJson) });
        try {
          await FlowResponseHandler.handleObserveVisitFlow(message, from, user?.id);
        } catch (visitErr) {
          logToFile('❌ observe-visit completion handler failed', { from, error: visitErr.message });
        }
      } else if (flowType === 'observe2') {
        // /observe2: the live field form (sealed) or the "What Rumi heard" check (checked). The
        // endpoint already sent the follow-up in chat when the coach tapped Seal / Submit; this
        // branch only claims the completion so it never lands on the generic catch-all below.
        logToFile('📝 Detected observe2 flow submission', { from, responseFields: Object.keys(responseJson) });
        try {
          await FlowResponseHandler.handleObserve2Completion(responseJson, from, user);
        } catch (observe2Err) {
          logToFile('❌ observe2 completion handler failed', { from, error: observe2Err.message }, 'error');
        }
      } else if (flowType === 'obs612_lesson') {
        // bd-ra8xu.50: "Plan my visit" named the lesson's class (and subject). The completion carries the same tap id
        // the chat lists send, so the list handler does the rest (the visit's nonce / form checks included).
        logToFile('📝 Detected Plan my visit lesson completion', { tap: responseJson.tap || null });
        try {
          const Obs612 = require('./shared/services/observe/obs612/visit');
          const claimed = user && responseJson.tap ? await Obs612.handleTap(user, from, String(responseJson.tap)) : false;
          if (!claimed) logToFile('⚠️ Plan my visit lesson completion not handled', { hasUser: !!user, tap: responseJson.tap || null }, 'warn');
        } catch (lessonErr) {
          logToFile('❌ Plan my visit lesson completion failed', { error: lessonErr.message }, 'error');
        }
      } else if (flowType === 'obs612') {
        // bd-pni007: FDE's grade 6-12 form closed. The endpoint saved every screen and, on Submit, sent the coach's
        // summary; this branch only claims the completion so it never lands on the generic catch-all below.
        logToFile('📝 Detected FDE (obs612) form completion', { from, outcome: responseJson.obs612 || null, formId: responseJson.form_id || null });
      } else if (flowType === 'child_test_check') {
        // Child test: the coach's check of one child's marks. The endpoint saved each
        // block as its screen was submitted; this only confirms in one line (or says it did not save).
        try {
          const { handleCheckCompletion } = require('./shared/services/child-test/check-flow');
          await handleCheckCompletion(responseJson, from, user);
        } catch (childTestErr) {
          logToFile('❌ child test check completion handler failed', { from, error: childTestErr.message }, 'error');
        }
      } else if (flowType === 'status') {
        // /status. The endpoint did every write before the Flow closed,
        // so this branch ONLY acknowledges. Without it the completion landed on the
        // catch-all below and answered "Thanks for your response! Type /menu…" —
        // so a teacher who had just stopped a task was told nothing about it, and
        // every /status use logged a spurious unknown-flow warning.
        logToFile('📋 Detected status flow submission', {
          from, responseFields: Object.keys(responseJson),
        });
        try {
          await FlowResponseHandler.handleStatusFlowCompletion(responseJson, from, user);
        } catch (statusAckErr) {
          logToFile('❌ status completion handler failed', { from, error: statusAckErr.message }, 'error');
        }
      } else if (flowType === 'assessment_gen') {
        // The assessment Flow CLOSES on submit rather than ending on a screen,
        // so the "making your paper" line she used to read there arrives here
        // as a message. Without this branch the completion falls to the
        // catch-all below and she is told "Type /menu" — the bd-1249 failure.
        logToFile('📝 Detected assessment flow submission', {
          from, action: responseJson.assessment_action,
        });
        try {
          // The completion's own id: a remake is acknowledged with a reaction on it.
          await FlowResponseHandler.handleAssessmentFlowCompletion(responseJson, from, user, { messageId: message.id });
        } catch (ackErr) {
          logToFile('❌ assessment completion handler failed', { from, error: ackErr.message }, 'error');
        }
      } else if (flowType === 'student_quiz') {
        // The child's /quiz Flow (bd-2yyry.13): the action already ran after the
        // screen closed and the chat carries its result — log only.
        try {
          await FlowResponseHandler.handleStudentQuizFlowCompletion(responseJson, from);
        } catch (sqErr) {
          logToFile('❌ student quiz flow completion failed', { error: sqErr.message }, 'error');
        }
        return;
      } else if (flowType === 'transcript_quiz') {
        // /quiz. Every ending already sent its own chat message (tqMaking, the
        // report, the resent link), so this only logs. Without it a completion
        // fell to the attendance rule or the generic "/menu" arm below.
        try {
          await FlowResponseHandler.handleTranscriptQuizFlowCompletion(responseJson, from);
        } catch (tqAckErr) {
          logToFile('❌ transcript quiz completion handler failed', { from, error: tqAckErr.message }, 'error');
        }
      } else {
        // Unknown flow type
        logToFile('⚠️ Received unknown flow submission', {
          from,
          flowType,
          responseFields: Object.keys(responseJson)
        });

        await WhatsAppService.sendMessage(
          from,
          "Thanks for your response! Type /menu to see what I can help you with."
        );
      }
    } else if (messageType === 'interactive' && message.interactive?.type === 'list_reply') {
      // Handle interactive list responses (Reading Assessment, Teacher Training quiz, ...)
      const listReply = message.interactive.list_reply;
      const listId = listReply.id;
      logToFile('📋 Interactive list item selected', { listId, from });

      // The data analyst's quick picks and clarifying options (da_pick_*, da_opt_*), as on the button branch.
      if (listId.startsWith('da_')) {
        try {
          const r = await require('./shared/services/data-analyst/entry').handleDataAnalystButton({ user, from, buttonId: listId, messageId: message.id });
          if (r.handled) {
            if (r.normalText) await handleTextMessage(message, from, r.normalText, user);
            return;
          }
        } catch (err) {
          logError('data analyst list pick failed (non-fatal)', { error: err.message });
        }
      }

      // Child test (bd-s1oo0.4): a child, an alternate or a school tapped on the child-test list.
      if (user && listId.startsWith('ctst_')) {
        const ChildTest = require('./shared/handlers/child-test.handler');
        if (await ChildTest.handleList(user, from, listId)) { ack(); return; }
      }

      // bd-2482 (NIETE port of PK bd-2309): video-quiz answers arrive as
      // list_reply whenever the question has 4 options or a title too long
      // for a 20-char button. Same `vq_` ids as the button path — routed
      // here too, or a four-option question would accept no answer at all.
      if (listId.startsWith('att_class_') || listId.startsWith('att_method_')
          || listId.startsWith('att_register_') || listId.startsWith('att_voice_')) {
        if (user?.id && await handleAttendanceTap(listId, from, user)) return;
      }

      // The 15:00 quiz offer: a class picked from its list, or Not today.
      if (listId.startsWith('lpquiz_')) {
        const LpQuizOffer = require('./shared/services/nudges/lp-quiz-offer.service');
        if (!(await LpQuizOffer.handleListPick(listId, from, user))) {
          logToFile('⚠️ unrouted lpquiz_ list row', { listId, from });
        }
        ack();
        return;
      }

      // Transcript quiz: a row tapped in the /quiz lesson list.
      if (listId.startsWith('tq_pick_') || listId.startsWith('tq_page_')) {
        const TranscriptQuizList = require('./shared/services/quiz/transcript-quiz-list.service');
        await TranscriptQuizList.handleListPick(listId, from, user);
        ack();
        return;
      }

      // The teacher's class pick from a 3+-class "Which class is this quiz for?" list.
      if (listId.startsWith('vq_wc_')) {
        const HandoutClass = require('./shared/services/quiz/handout-class.service');
        if (await HandoutClass.handleTap(listId, from)) return;
      }

      // /quiz "My quiz reports": a sent quiz tapped (tqr_<quizId>) or the next page (tqr_page_<n>).
      if (listId.startsWith('tqr_')) {
        const TeacherReportList = require('./shared/services/quiz/teacher-report-list.service');
        if (!(await TeacherReportList.handleReportsPick(listId, from, user))) {
          logToFile('⚠️ unrouted tqr_ list row', { listId, from });
        }
        ack();
        return;
      }

      // bd-v0toag.10 — a child's "who helped?" tap after a lesson quiz (vqh_<n|c|t|f>_<lang>_<session>).
      if (listId.startsWith('vqh_')) {
        const QuizHelpedBy = require('./shared/services/quiz/quiz-helped-by');
        if (await QuizHelpedBy.handleTap(from, listId)) { ack(); return; }
      }

      if (listId.startsWith('vq_')) {
        const VideoQuizService = require('./shared/services/quiz/video-quiz.service');
        if (await VideoQuizService.handleAnswer(from, listId, { messageId: message.id })) return;
      }

      // Teacher-training grand quiz answers — handle before Reading Assessment routing.
      if (listId && listId.startsWith('training_quiz_')) {
        const QuizDelivery = require('./shared/services/training/quiz-delivery.service');
        // bd-2525: the LIST path is the one teachers actually take — quiz
        // options are delivered as an interactive list — so the wamid matters
        // most here. Same reaction as the button path above.
        await QuizDelivery.handleQuizButton(user.id, listId, from, message.id);
        return;
      }

      // bd-wa5io — LP-selection menu taps (lp_select_/lp_upload_/lp_none_). The
      // menu became a LIST when LP fidelity shipped, but these ids had no
      // list_reply routing: the linker was never called and the session hung at
      // awaiting_lesson_plan. Handle BEFORE the Reading-Assessment session logic.
      // R165 — the coach's answer to "which teacher is this photo /
      // lesson plan for?": binds the parked media to the tapped observation.
      if (listId.startsWith('mediatarget_')) {
        const { handleMediaTargetTap } = require('./shared/services/coaching/media-attach.service');
        if (user?.id && await handleMediaTargetTap(listId, from, user)) return;
      }

      if (/^lp_(select|upload|none|own)_/.test(listId)) {
        const { handleLpListSelection } = require('./shared/services/coaching/lp-coaching/lp-list-selection.handler');
        // R165: pass WHO tapped so lp_upload_ can record the media target.
        if (await handleLpListSelection(listId, from, { userId: user?.id })) return;
      }

      // /observe2 — "How long is this period?" is a list since 25 minutes joined it (four periods do
      // not fit three reply buttons). The same ids as the old buttons, which the button branch still routes.
      if (listId.startsWith('obs2_period:')) {
        const Observe2Start = require('./shared/services/observe/observe2/start');
        const claimed = user ? await Observe2Start.handlePeriodButton(user, from, listId) : false;
        if (!claimed) logToFile('⚠️ /observe2 period row not handled', { listId, hasUser: !!user }, 'warn');
        ack();
        return;
      }

      // bd-pni007 — the lesson's class and subject (FDE's grade 6-12 tools, /observe and /observe2).
      if (listId.startsWith('o612:')) {
        const Obs612 = require('./shared/services/observe/obs612/visit');
        const claimed = user ? await Obs612.handleTap(user, from, listId) : false;
        if (!claimed) logToFile('⚠️ obs612 lesson row not handled', { listId, hasUser: !!user }, 'warn');
        ack();
        return;
      }

      // CRITICAL: Get the CURRENT session first, then query conversations in THAT session
      const { getOrCreateSession } = require('./shared/database/bot-helpers');
      const currentSessionId = await getOrCreateSession(user.id);

      logToFile('📋 Current session retrieved', { currentSessionId });

      // the SAME reader the text and voice handlers use.
      //
      // This was a third, subtly different read of `conversations.current_state`.
      // Unlike the other two it filtered `.not('current_state','is',null)`, so it
      // could actually find a value — but it also filtered by `session_id`, and
      // chat_sessions rotate after 30 minutes idle. A teacher who opened the reading
      // test, got pulled away for half an hour and came back to tap her language
      // landed in a NEW session, so her own state was invisible and the tap was
      // refused. State is now keyed on the teacher, so a break cannot orphan it.
      const activeState = await ConversationState.getState(user.id);
      const sessionId = activeState?.payload?.sessionId || currentSessionId;
      const currentState = activeState?.step || null;

      logToFile('📋 Interactive list - session state check', {
        listId,
        currentSessionId,
        stateFound: Boolean(activeState),
        flow: activeState?.flow || null,
        sessionId,
        currentState,
      });

      // Reading Assessment language selection
      if (listId.startsWith('reading_lang_')) {
        const language = listId.replace('reading_lang_', ''); // 'en' or 'ur'

        if (currentState !== 'AWAITING_READING_LANGUAGE') {
          logToFile('⚠️ Invalid state for language selection', {
            currentState: currentState || 'null/undefined',
            expectedState: 'AWAITING_READING_LANGUAGE',
            sessionDataFound: !!sessionData,
            userId: user?.id
          });
          await WhatsAppService.sendMessage(
            from,
            'Sorry, this selection is no longer valid. Please start a new reading test with /reading test'
          );
          return;
        }

        try {
          await ReadingAssessmentService.handleLanguageSelection(
            user.id,
            sessionId,
            from,
            language,
            user.preferred_language || 'en'
          );
          logToFile('✅ Language selection processed', { userId: user.id, language });
        } catch (error) {
          logToFile('❌ Error processing language selection', {
            userId: user.id,
            error: error.message,
            stack: error.stack
          });
          await WhatsAppService.sendMessage(
            from,
            'Sorry, there was an error processing your selection. Please try again with /reading test'
          );
        }
      }
      // Reading Assessment grade level selection
      else if (listId.startsWith('reading_grade_')) {
        const gradeLevel = parseInt(listId.replace('reading_grade_', '')); // 0-4

        if (currentState !== 'AWAITING_READING_GRADE') {
          logToFile('⚠️ Invalid state for grade selection', { currentState, expectedState: 'AWAITING_READING_GRADE' });
          await WhatsAppService.sendMessage(
            from,
            'Sorry, this selection is no longer valid. Please start a new reading test with /reading test'
          );
          return;
        }

        try {
          await ReadingAssessmentService.handleGradeSelection(
            user.id,
            sessionId,
            from,
            gradeLevel,
            user.preferred_language || 'en'
          );
          logToFile('✅ Grade selection processed', { userId: user.id, gradeLevel });
        } catch (error) {
          logToFile('❌ Error processing grade selection', {
            userId: user.id,
            error: error.message,
            stack: error.stack
          });
          await WhatsAppService.sendMessage(
            from,
            'Sorry, there was an error processing your selection. Please try again with /reading test'
          );
        }
      }
      // Language preference selection (from /language command)
      else if (listId.startsWith('lang_')) {
        const languageCode = listId.replace('lang_', ''); // 'ur' or 'en'

        logToFile('🌐 Language preference selection', { listId, languageCode, userId: user?.id });

        try {
          // There is deliberately no 'auto' branch any more. "Auto-detect" was a
          // user-facing switch that UNLOCKED the preference, which is the one
          // thing protecting a teacher's choice from being overwritten by the
          // language of a classroom recording. In a two-language market with a
          // working picker its upside was saving a tap; its downside was the
          // wrong-language class this workstream exists to remove.
          //
          // An unknown code cannot reach here from our own list, but a stale
          // client could replay an old row id — so the writer validates against
          // the offer and returns false rather than storing it.
          const success = await setUserLanguage(user.id, languageCode, true);

          if (!success) {
            logToFile('❌ Failed to update language preference', { userId: user.id, languageCode });
            await WhatsAppService.sendMessage(from, 'Sorry, there was an error updating your language preference. Please try again.');
            return;
          }

          // Confirm in the language she just chose — the first message after a
          // switch contradicting the switch is its own bug.
          const confirmMessages = {
            'ur': '✅ زبان اردو میں تبدیل ہو گئی۔ اب میں اردو میں جواب دوں گی۔',
            'en': '✅ Language set to English. I will now respond in English.',
          };

          const confirmMessage = confirmMessages[languageCode] || confirmMessages.en;
          await WhatsAppService.sendMessage(from, confirmMessage);
          logToFile('✅ Language preference updated', { userId: user.id, languageCode, locked: true });
        } catch (error) {
          logToFile('❌ Error processing language selection', {
            userId: user?.id,
            languageCode,
            error: error.message,
            stack: error.stack
          });
          await WhatsAppService.sendMessage(from, 'Sorry, there was an error processing your selection. Please try again with /language');
        }
      }
      // Issue #35: Video style selection via list fallback (when carousel template fails)
      else if (listId.startsWith('style_')) {
        logToFile('🎨 Video style list selection detected (fallback)', { listId, userId: user?.id });

        if (user) {
          const VideoOrchestrator = require('./shared/services/video/video-orchestrator.service');
          const { parseStyleFromButtonId } = require('./shared/handlers/text-message.handler');

          // Parse style from list ID (style_photorealistic → photorealistic)
          const selectedStyle = parseStyleFromButtonId(listId);

          // Check if user was awaiting style selection
          const styleState = await VideoOrchestrator.checkAwaitingStyle(user.id);

          if (styleState) {
            logToFile('✅ Processing video style selection (list fallback)', {
              userId: user.id,
              selectedStyle,
              topic: styleState.topic
            });

            await VideoOrchestrator.handleStyleSelection(
              user,
              from,
              selectedStyle,
              styleState.sessionId,
              styleState.topic,
              styleState.language,
              styleState.customization
            );
          } else {
            // No awaiting state - might be stale selection
            logToFile('⚠️ Style list selection but no awaiting state', { listId, userId: user.id });
            await WhatsAppService.sendMessage(from,
              "That style selection has expired. Please use /video to start a new video request."
            );
          }
        } else {
          logToFile('⚠️ No user found for style list selection', { listId, from });
        }
      }
      // Feature menu selection via list fallback (when carousel template fails)
      else if (listId.startsWith('menu_')) {
        logToFile('📋 Menu list selection detected (fallback)', { listId, userId: user?.id });

        if (user) {
          const MenuService = require('./shared/services/menu.service');

          logToFile('✅ Processing menu selection (list fallback)', {
            userId: user.id,
            listId
          });

          await MenuService.handleMenuButtonResponse(
            user,
            from,
            listId,
            // Rule 20 (language protocol): `users` has NO `language` column, so the
            // old `user.language` read was always undefined and every menu tap was
            // handled in English — including for teachers who chose Urdu.
            user.preferred_language || 'en'
          );
        } else {
          logToFile('⚠️ No user found for menu list selection', { listId, from });
        }
      }
      // Video language selection (Issue #8 fix - handler was missing)
      else if (['en', 'ur', 'ar', 'es', 'bal-PK', 'sd-PK', 'ps-PK', 'pa-PK', 'ta-LK'].includes(listId)) {
        logToFile('🎬 Video language selection detected', { listId, userId: user?.id });

        try {
          const VideoOrchestrator = require('./shared/services/video/video-orchestrator.service');
          const languageState = await VideoOrchestrator.checkAwaitingLanguage(user.id);

          if (languageState) {
            await VideoOrchestrator.handleLanguageSelection(
              user,
              from,
              listId,
              languageState.sessionId,
              languageState.topic
            );
            logToFile('✅ Video language selection processed', { userId: user.id, language: listId });
          } else {
            // No video language state - might be stale selection
            logToFile('⚠️ Video language selection but no awaiting state', { listId, userId: user?.id });
          }
        } catch (error) {
          logToFile('❌ Error processing video language selection', {
            userId: user?.id,
            language: listId,
            error: error.message,
            stack: error.stack
          });
          await WhatsAppService.sendMessage(from, 'Sorry, there was an error processing your language selection. Please try /video again.');
        }
      }
      // FEAT-102 bd-2215 — the /observe interactive-list rows. Ported from the
      // main bot; NIETE had the button handlers but NOT these list branches, so
      // every row in the pending list dead-ended at "Unknown list item ID".
      // Riffat hit it (2026-07-20): after finishing one observation, tapping
      // "🎙 New observation" did nothing, so a second observation was impossible.
      //
      // Manage-list rows (observe_tmg_<idx>).
      else if (listId.startsWith('observe_tmg_')) {
        const ObserveSend = require('./shared/services/observe/observe-send.service');
        if (user) await ObserveSend.handleTeacherManage(user, from, listId);
        else logToFile('⚠️ observe teacher-manage tap without user', { listId });
      }
      // bd-2668 "who did you observe?" rows (observe_who_<sessionId>_<idx|other>),
      // sent after an unbound capture. Distinct prefix, so ordering among the
      // other observe_ branches does not matter — kept here beside its siblings.
      else if (listId.startsWith('observe_who_')) {
        const ObserveWho = require('./shared/services/observe/observe-who.service');
        if (user) await ObserveWho.handleObservedTeacherPick(user, from, listId);
        else logToFile('⚠️ observe who-pick tap without user', { listId });
      }
      // Teacher-pick rows (observe_pickt_<idx> | observe_pickt_new).
      // MUST stay ahead of observe_send_ — both are observe list prefixes.
      else if (listId.startsWith('observe_pickt_')) {
        const ObserveSend = require('./shared/services/observe/observe-send.service');
        if (user) await ObserveSend.handleTeacherPick(user, from, listId);
        else logToFile('⚠️ observe teacher-pick tap without user', { listId });
      }
      // bd-tju8f — stage-A resume rows + the binding-prompt rows.
      else if (listId.startsWith('observe_resume_')) {
        const ObserveResume = require('./shared/services/observe/observe-resume.service');
        if (user) await ObserveResume.resume(listId.replace('observe_resume_', ''), from, user);
        else logToFile('⚠️ observe resume tap without user', { listId });
      }
      else if (listId.startsWith('observe_bind_')) {
        const ObserveBinding = require('./shared/services/observe/observe-binding.service');
        if (user) await ObserveBinding.handleBindingTap(listId, from, user);
        else logToFile('⚠️ observe bind tap without user', { listId });
      }
      // Unsent-report rows (observe_send_<sessionId>).
      else if (listId.startsWith('observe_send_')) {
        const ObserveSend = require('./shared/services/observe/observe-send.service');
        if (user) await ObserveSend.startSendFlow(listId.replace('observe_send_', ''), from, user);
        else logToFile('⚠️ observe send list tap without user', { listId });
      }
      // Pending-debrief rows (observe_debrief_<sessionId>) + the
      // "new observation" sentinel (observe_new).
      else if (listId.startsWith('observe_debrief_') || listId === 'observe_new') {
        const ObserveDebrief = require('./shared/services/observe/observe-debrief.service');
        const parsed = ObserveDebrief.parseDebriefListReplyId(listId);
        logToFile('🔭 Observe debrief-list row tapped', { listId, from });
        if (parsed && user) {
          if (parsed.action === 'debrief') {
            // bd-tju8f: a parked debrief recording (the binding sheet's "this is
            // a debrief" row) is consumed by THIS pick — she never re-sends it.
            const ObserveBinding = require('./shared/services/observe/observe-binding.service');
            const consumedParked = await ObserveBinding.consumeParkedDebrief(user, from, parsed.sessionId);
            if (!consumedParked) await ObserveDebrief.startDebrief(parsed.sessionId, from, user);
          } else {
            // "new observation" — same arm as /observe's capture path.
            // bd-2432 (upstream bd-2330): an assigned coach reaches the
            // school→teacher→brief picker from THIS tap too — the pending-
            // debrief list preempts /observe, so without this route a coach
            // with a pending debrief could never reach the picker.
            const { maybeLaunchVisitFlow } = require('./shared/handlers/observe-command.handler');
            if (!(await maybeLaunchVisitFlow(user, from))) {
              // observeLang (NOT the main bot's sw/en test) — NIETE serves ur/en,
              // and Riffat's list rendered in Urdu, so the sw test would have
              // replied in English to an Urdu user.
              const { observeStrings, observeLang } = require('./shared/services/observe/observe-strings');
              const ObserveState = require('./shared/services/observe/observe-state.service');
              const { getObserveArm } = require('./shared/services/observe/observe-gate');
              await WhatsAppService.sendMessage(from, observeStrings(observeLang(user)).capture_prompt);
              await ObserveState.setState(user.id, 'awaiting_audio', { arm: getObserveArm(user) });
            }
          }
        } else {
          logToFile('⚠️ observe debrief list tap without user/parse', { listId, hasUser: !!user });
        }
      }
      else {
        logToFile('⚠️ Unknown list item ID', { listId });
      }
    } else {
      // A WhatsApp number change arrives as a `system` message: recorded (identity-events), then moved to the new number
      // when its switch is on and Meta's signature verified (identity/number-change). Never answered; neither throws.
      // Awaited, after the ack, so a deploy's drain waits for a move in flight; "typing…" is settled first, so a slow
      // recorder or move never shows it over a message that gets no reply.
      if (messageType === 'system') {
        InboundTyping.nothingComing({ reason: 'system_message' });
        const signatureOk = req.webhookSignatureOk === true;
        await require('./shared/services/identity/identity-events').recordSystem({ message, user }).catch(() => {})
          .then(() => require('./shared/services/identity/number-change').applyNumberChange({ message, user, signatureOk }))
          .catch(() => {});
      }
      // bd-fbih0: reactions/stickers get NO reply (reacting 👍 used to trigger
      // the error text); video gets an explanatory line naming the supported
      // inputs (a coach mid-photo-capture read the old generic reply as the
      // bot breaking). Everything else keeps the historical fallback.
      const { unsupportedTypeReply } = require('./shared/utils/unsupported-message');
      // The interactive SUB-type matters: WhatsApp posts `call_permission_reply`
      // around a voice call, and answering it told the teacher "I can only reply
      // to text and voice" the moment she hung up (bd-1hae7).
      const interactiveSubType = message.interactive?.type;
      const reply = unsupportedTypeReply(messageType, interactiveSubType);
      logToFile(`⚠️ Unsupported message type: ${messageType}`, {
        replied: !!reply, interactiveType: interactiveSubType,
      });
      if (reply) await WhatsAppService.sendMessage(from, reply);
    }

    // Always respond with 200 OK to acknowledge receipt
    ack();
  } catch (error) {
    logToFile('❌ Error processing webhook', {
      error: error.message,
      stack: error.stack
    });
    ack(); // Still send 200 to avoid retries
  } finally {
    // Nothing more will answer this message from this request: a deferred "typing…" that has
    // not gone up yet never will (bd-0wrn4). No-op before open() / for a handed-off join.
    InboundTyping.endDispatch();
  }
  }))); // End of runWithCorrelation (tracked by web-drain)
});

/**
 * Handle document messages (classroom audio or lesson plan uploads for coaching)
 * @param {Object} message - WhatsApp message object
 * @param {string} from - Sender phone number
 * @param {Object|null} user - User object from database
 * @returns {Promise<void>}
 */
async function handleDocumentMessage(message, from, user) {
  logToFile('📄 Document received', { from, documentId: message.document.id });

  // Check if user exists
  if (!user) {
    await WhatsAppService.sendMessage(from, "Please complete registration first.");
    return;
  }

  try {
    const documentId = message.document.id;
    const mimeType = message.document.mime_type || '';
    const fileSize = message.document.file_size || 0;

    logToFile('Document details', { documentId, mimeType, filename: message.document.filename, fileSize });

    // bd-3ipd2: a classroom photo sent AS A DOCUMENT (Android "Document" picker /
    // full-resolution send) lands here, not in the image handler. Historically it
    // was dropped — the document handler only ever recognised AUDIO. If the teacher
    // is on the photo step, capture it exactly like an image-message photo.
    // R165: same shared resolver as the image webhook — the
    // observation the coach tapped photo_yes_ for wins; with two at the photo
    // gate she is asked which teacher (this gate used to take the newest).
    try {
      const { isImageMime } = require('./shared/services/coaching/photo-capture-routing');
      if (isImageMime(mimeType)) {
        const { handlePhotoArrival } = require('./shared/services/coaching/media-attach.service');
        if (await handlePhotoArrival({ user, from, mediaId: documentId, mimeType, kind: 'photo', messageId: message.id })) return;
      }
    } catch (photoDocErr) {
      logToFile('⚠️ Classroom-photo-as-document check failed (non-critical)', { error: photoDocErr.message });
      // fall through to normal document handling
    }

    // CLASSROOM COACHING DETECTION: Check if document is an audio file.
    // Rifat's ask (Coach Platform card): teachers can now upload classroom
    // recordings as WhatsApp documents (up to 100MB Meta limit) instead of
    // voice messages (16MB Meta limit). Below we (a) detect audio MIME,
    // (b) refuse one over 100 MB before download, sized from Meta's media info
    // because the webhook carries no file_size, (c) fall through to the existing
    // ffprobe + duration-based routing for anything smaller.
    const {
      resolveAudioDocument,
      buildTooLargeMessage,
    } = require('./shared/handlers/audio-document-router');
    const audioClassification = await resolveAudioDocument(
      { mimeType, fileSize, filename: message.document.filename, mediaId: documentId },
      { getMediaInfo: (id) => WhatsAppService.getMediaInfo(id) },
    );
    if (audioClassification.sizeLookupError) {
      logToFile('⚠️ Audio document size unknown (media info failed), downloading as before', {
        userId: user.id, documentId, mimeType, error: audioClassification.sizeLookupError,
      }, 'warn');
    }

    if (audioClassification.decision === 'reject_too_large') {
      logToFile('🚫 Audio document over the 100 MB cap — refused before download', {
        userId: user.id,
        documentId,
        mimeType,
        fileSizeMB: audioClassification.sizeMB
      });
      await WhatsAppService.sendMessage(from, buildTooLargeMessage(audioClassification.sizeMB, { user }));
      return;
    }

    if (audioClassification.decision === 'route_to_audio_pipeline') {
      logToFile('🎵 Audio document detected, checking duration...', {
        fileSizeMB: audioClassification.sizeMB
      });

      try {
        // Download audio to check duration with ffprobe
        // WhatsApp API doesn't provide duration for documents, only for voice messages
        logToFile('Downloading audio document to check duration...');
        const audioBuffer = await WhatsAppService.downloadMedia(documentId);
        logToFile('Audio downloaded', { bufferSize: audioBuffer.length });

        // Get duration using ffprobe
        const AudioService = require('./shared/services/audio.service');
        const audioDuration = await AudioService.getAudioDuration(audioBuffer);
        const audioDurationRounded = Math.round(audioDuration); // Round to integer for database

        logToFile('Audio duration extracted via ffprobe', {
          duration: audioDuration,
          durationRounded: audioDurationRounded,
          durationMinutes: Math.round(audioDuration / 60),
          mimeType
        });

        // Check if audio is 15+ minutes (900 seconds) = classroom audio
        const CLASSROOM_AUDIO_THRESHOLD = 900; // 15 minutes in seconds

        if (audioDurationRounded >= CLASSROOM_AUDIO_THRESHOLD) {
          logToFile('🎓 CLASSROOM AUDIO DETECTED (15+ minutes)', {
            duration: audioDuration,
            durationMinutes: Math.round(audioDuration / 60)
          });

          // Create session for this user (needed for coaching flow)
          const { getOrCreateSession } = require('./shared/database/bot-helpers');
          const sessionId = await getOrCreateSession(user.id);

          logToFile('✅ Session created for classroom coaching', { sessionId });

          // FEAT-102 bd-29: a school leader's classroom recording arrives HERE
          // (phone recorders share a 40-min lesson as a FILE). Route it to the
          // /observe HITL flow, NEVER into teacher coaching. Dark-safe: inert
          // unless OBSERVE_MEWAKA_FLOW_ID is set (see observe-audio-router).
          {
            const { routeLeaderAudio } = require('./shared/services/observe/observe-audio-router');
            const observeHandled = await routeLeaderAudio({
              user, from, audioId: documentId, sessionId, isLongAudio: true, mimeType,
            });
            if (observeHandled) return;
          }

          // bd-uwpohl — a lesson sent as a file is a coaching request, same as a voice note.
          // bd-c5reix — when the answer is the app link, the file is kept for the app (the bytes are already here).
          {
            const { getUserLanguage } = require('./shared/utils/language-cache');
            const kept = await require('./shared/services/coaching/whatsapp-recording.service').redirectClassroomRecording({
              userId: user.id, from, language: await getUserLanguage(user.id), reason: 'classroom_audio_document',
              mediaId: documentId, buffer: audioBuffer, mimeType, filename: message.document.filename,
              seconds: audioDurationRounded, door: 'document',
            });
            if (kept) return;
          }

          // The in-flight guard through the FILE door: an analysis already running for her means this
          // recording is deferred with an ack, exactly as a voice note is in voice-message.handler —
          // until now only that door was guarded, and a second file opened a fresh session.
          {
            const { deferNewClassroomAudioIfInFlight } = require('./shared/services/coaching/coaching-inflight-guard');
            const { getUserLanguage } = require('./shared/utils/language-cache');
            const { getCoachingMessage } = require('./shared/config/coaching-messages');
            const deferred = await deferNewClassroomAudioIfInFlight({
              userId: user.id, supabase,
              sendAck: async () => WhatsAppService.sendMessage(from, getCoachingMessage('coaching_stillAnalysing', await getUserLanguage(user.id))),
            });
            if (deferred) return;
          }

          // Route to classroom coaching flow
          await CoachingService.initiateCoachingSession(
            user.id,
            sessionId,
            documentId,
            from,
            audioDurationRounded
          );

          return; // Exit early - coaching flow will handle everything
        }

        // Route short audio documents to voice handler for transcription
        // Instead of showing confusing "send classroom audio first" message
        // bd-tju8f: a LEADER's audio document is never "just a short audio" —
        // hand the router the resolved duration and let the wall decide (an
        // armed debrief consumes it; unbound classroom-length goes to binding).
        if (user) {
          const { isSchoolLeader } = require('./shared/services/observe/observe-gate');
          if (isSchoolLeader(user)) {
            const { routeLeaderAudio } = require('./shared/services/observe/observe-audio-router');
            const shortDocHandled = await routeLeaderAudio({
              user, from, audioId: documentId, sessionId: null,
              durationSeconds: audioDurationRounded || null, mimeType,
            });
            if (shortDocHandled) return;
          }
        }
        // After "Record my lesson": a 5–15 minute file is part of a lesson, too
        // short to coach — say so from the probed length in hand, before it is
        // handed on and transcribed as a chat question.
        if (user) {
          const LpCoachingAsk = require('./shared/services/nudges/lp-coaching-ask.service');
          if (await LpCoachingAsk.catchShortRecording({ user, from, seconds: audioDurationRounded, path: 'document' })) return;
        }
        logToFile('🎤 Audio document < 15 min, routing to voice handler for transcription', {
          duration: audioDuration,
          durationMinutes: Math.round(audioDuration / 60),
          documentId,
          mimeType
        });

        // Construct a message object that voice handler expects
        // Voice handler looks for message.audio?.id || message.voice?.id
        const voiceMessage = {
          audio: { id: documentId },
          // Include original message properties for compatibility
          from: from,
          type: 'audio'
        };

        // Route to voice message handler
        await handleVoiceMessage(voiceMessage, from, user);

        return; // Exit early - voice handler will process the audio
      } catch (durationError) {
        // enrich the log so the NEXT long-audio failure is fully
        // diagnosable (Maria's 29:40 recording died here with no userId/mediaId
        // logged, so the root could not be pinned; the truncation theory was
        // disproven — no session row was ever created).
        logToFile('⚠️ Could not get audio duration, treating as regular document', {
          error: durationError.message,
          stack: durationError.stack,
          userId: user && user.id,
          from,
          documentId,
          mimeType,
          fileSizeMB: audioClassification.sizeMB,
        });
        // INVARIANT: a school leader's long recording must NEVER fall
        // through to the misleading "send a classroom audio first" reply. If the
        // duration probe fails we cannot classify it as long, but a leader who
        // sent an audio DOCUMENT almost certainly sent a classroom recording —
        // route to /observe (dark-safe: inert unless OBSERVE is on). This upholds
        // observe-audio-router's stated invariant even on a probe failure.
        try {
          const { isSchoolLeader } = require('./shared/services/observe/observe-gate');
          if (isSchoolLeader(user)) {
            const { routeLeaderAudio } = require('./shared/services/observe/observe-audio-router');
            const observeHandled = await routeLeaderAudio({
              user, from, audioId: documentId, sessionId: null, isLongAudio: true, mimeType,
            });
            if (observeHandled) return;
          }
        } catch (routeErr) {
          logToFile('⚠️ observe fallback on duration-probe failure errored', {
            userId: user && user.id, error: routeErr.message,
          });
        }
        // Continue with regular document flow if duration check fails
      }
    }

    // LESSON PLAN DOCUMENT: Check if there's an active coaching session awaiting lesson plan.
    // bd-9hzdn.2: match observer_user_id too — in the /observe flow the COACH uploads
    // the teacher's lesson plan; the session row is owned by the observed teacher.
    // R165: resolved through the shared media resolver — the
    // observation the coach tapped Upload / Yes for wins; with two sessions at
    // awaiting_lesson_plan she is asked which teacher. This gate used to take
    // the sender's NEWEST session (newest-first, one row, all columns) — every
    // document of a coach running observations back-to-back landed on it.
    const { handleLessonPlanMediaArrival } = require('./shared/services/coaching/media-attach.service');
    const lpHandled = await handleLessonPlanMediaArrival({ user, from, mediaId: documentId, mimeType, messageId: message.id });
    if (!lpHandled) {
      // bd-r2uzg1.18.7 — a lesson plan (or a photo as a file) sent after she sent her lesson from the recording
      // screen in the last 24 h cannot join it: ONE message per burst with the Digital Coaching button. An audio
      // file whose length could not be read is not this. Anyone else: the reply below, as before.
      if (audioClassification.decision !== 'route_to_audio_pipeline') {
        const { answerMediaAfterAppRecording } = require('./shared/services/coaching/app-recording-media.service');
        if (await answerMediaAfterAppRecording({ user, from, kind: 'document' })) return;
      }
      // No active coaching session - regular document
      await WhatsAppService.sendMessage(from,
        "I received your document. If you're trying to submit a lesson plan for classroom coaching, " +
        "please send me a classroom audio recording first (15+ minutes)."
      );
    }
  } catch (error) {
    // include userId + stack + documentId so a dropped recording is
    // attributable (Maria's 29:40 recording left NO diagnosable trail because
    // this catch logged only {error, from}).
    logToFile('❌ Error handling document', {
      error: error.message,
      stack: error.stack,
      userId: user && user.id,
      documentId: message && message.document && message.document.id,
      from
    });
    await WhatsAppService.sendMessage(from, "Sorry, I encountered an error processing your document.");
  }
}

/**
 * Health check endpoint
 */
app.get('/', (req, res) => {
  res.send('WhatsApp AI Bot is running!');
});

/**
 * Clear conversation history endpoint
 */
app.post('/clear-history/:userId', (req, res) => {
  const userId = req.params.userId;
  OpenAIService.clearHistory(userId);
  res.send(`Conversation history cleared for user ${userId}`);
});

/**
 * Get session statistics endpoint (for debugging)
 */
app.get('/stats', (req, res) => {
  const stats = SessionService.getStats();
  res.json(stats);
});

/**
 * Health check endpoint
 */
app.get('/health', (req, res) => {
  const path = require('path');
  const versionFile = path.join(__dirname, 'VERSION');
  let version = require('./package.json').version; // single source: package.json, overridden by VERSION file below

  try {
    if (fs.existsSync(versionFile)) {
      version = fs.readFileSync(versionFile, 'utf8').trim();
    }
  } catch (err) {
    console.error('Error reading VERSION file:', err);
  }

  res.json({
    status: 'healthy',
    service: 'Rumi WhatsApp Bot',
    version: version,
    // The commit this process runs (E2E_COMMIT_SHA locally, RAILWAY_GIT_COMMIT_SHA on Railway,
    // else null). An E2E runner compares it to the commit it was asked to test and refuses to
    // drive a mismatch — see bot/shared/utils/build-info.js.
    commit: require('./shared/utils/build-info').commitSha(),
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
    environment: process.env.NODE_ENV || 'development'
  });
});

/**
 * Internal API: Send password reset code via WhatsApp
 * Called by portal backend to send reset codes through the main bot
 *
 * Security: API key authentication required
 */
app.post('/api/internal/send-password-reset', async (req, res) => {
  try {
    // Verify API key (shared secret between portal and main bot)
    const apiKey = req.headers['x-api-key'];
    const expectedApiKey = process.env.INTERNAL_API_KEY;

    if (apiKey !== expectedApiKey) {
      logToFile('❌ Unauthorized internal API call', {
        endpoint: '/api/internal/send-password-reset',
        ip: req.ip
      });
      return res.status(401).json({
        success: false,
        error: 'Unauthorized'
      });
    }

    const { phoneNumber, code, language } = req.body;

    if (!phoneNumber || !code) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: phoneNumber, code'
      });
    }

    logToFile('📞 Internal API: Sending password reset code', {
      phoneNumber,
      language,
      caller: 'portal-backend'
    });

    // Send via approved AUTHENTICATION template so delivery works
    // regardless of the 24-hour customer-service window. Body/footer are
    // Meta-generated ("*{{1}}* is your verification code." / "This code
    // expires in 10 minutes."); we only supply the code, twice (once as
    // the BODY variable, once as the OTP button payload so the tap-to-copy
    // button copies the same value).
    //
    // The portal waits for this answer and gives up after 10 s, so the send is
    // budgeted: per-recipient pacing never holds it for the phone's next slot,
    // and it is not retried inside the request — past the budget it goes now.
    const templateLang = clampLanguage(language);
    const { SYNC_BUDGET } = require('./shared/services/whatsapp-send-pacer');
    const sent = await WhatsAppService.sendTemplate(
      phoneNumber,
      'portal_password_reset_niete',
      templateLang,
      [
        { type: 'body', parameters: [{ type: 'text', text: code }] },
        { type: 'button', sub_type: 'url', index: 0, parameters: [{ type: 'text', text: code }] },
      ],
      { budget: SYNC_BUDGET.SEND_IF_LATE }
    );

    if (sent) {
      logToFile('✅ Password reset code sent via WhatsApp', {
        phoneNumber,
        language
      });
      res.json({
        success: true,
        message: 'Password reset code sent successfully'
      });
    } else {
      logToFile('❌ Failed to send password reset code', {
        phoneNumber
      });
      res.status(500).json({
        success: false,
        error: 'Failed to send WhatsApp message'
      });
    }
  } catch (error) {
    logToFile('❌ Internal API error', {
      endpoint: '/api/internal/send-password-reset',
      error: error.message,
      stack: error.stack
    });
    res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
});

/**
 * Start server. Gated behind `require.main === module` so requiring this
 * file as a library (e.g. from a test harness or a downstream that wants the
 * Express `app` without its listener) does NOT bind to a port.
 */
function startServer() {
  // web_quiz.config: the buckets, link host and token-secret source this bot runs with (names only).
  require('./shared/services/quiz/web-quiz-config-line').logWebQuizConfig();
  // web_quiz_page_boot: the child page's switches warmed now, not on the first children after a deploy (never waited for).
  require('./shared/services/quiz/web-quiz-page-warm').boot().catch(() => {});
  // webhook.signature_config: the signature mode this process starts in and whether it has a secret (never its value).
  WebhookSignature.logSignatureConfig();
  return app.listen(constants.PORT, () => {
  // Read version from VERSION file
  const path = require('path');
  const versionFile = path.join(__dirname, 'VERSION');
  let version = require('./package.json').version; // single source: package.json, overridden by VERSION file below

  try {
    if (fs.existsSync(versionFile)) {
      version = fs.readFileSync(versionFile, 'utf8').trim();
    }
  } catch (err) {
    console.error('Error reading VERSION file:', err);
  }

  const { buildStartupMessage } = require('./shared/utils/startup-banner');
  const startupMessage = buildStartupMessage({ version, port: constants.PORT, logsDir: LOGS_DIR });

  console.log(startupMessage);
  logToFile('🚀 Bot server started', { port: constants.PORT, logsDir: LOGS_DIR });

  // Non-blocking startup checks (delayed to not slow boot)
  setTimeout(() => {
    try {
      const { validateBootRequirements } = require('./shared/utils/setup-validator');
      const result = validateBootRequirements();
      if (!result.ok) {
        logToFile('Setup validation issues detected', { warnings: result.warnings, errors: result.errors });
      }
    } catch (err) {
      // setup-validator is optional — skip silently if not present
    }

    try {
      const { checkForUpdates } = require('./shared/utils/version-check');
      checkForUpdates(version).catch(() => {});
    } catch (err) {
      // version-check is optional — skip silently if not present
    }
  }, 10000);
  });
}

if (require.main === module) {
  const server = startServer();
  // Graceful web drain. On a deploy SIGTERM, stop accepting connections and
  // wait for in-flight webhook WORK to finish (the route acks before it works,
  // so waiting for sockets alone exits mid-send). Bounded inside Railway's
  // draining window — see shared/utils/web-drain.js.
  installWebDrain({ server, log: logToFile });
  // Child test: a block saved by a container a deploy removed before it was scored is
  // picked up here — once soon after boot, then every 30 s. Inert unless CHILD_TEST_ENABLED=true;
  // CHILD_TEST_SCORE_RECOVERY_OFF=1 turns it off.
  try {
    require('./shared/services/child-test/conversation/recovery').start();
  } catch (err) {
    logToFile('child_test.score_sweep_start_failed', { error: err.message }, 'error');
  }
  // The self-administered battery's recordings: scored here only with CHILD_TEST_SA_SCORER=on (off by default).
  try {
    require('./shared/services/child-test/sa/score').start();
  } catch (err) {
    logToFile('child_test.sa_score_sweep_start_failed', { error: err.message }, 'error');
  }
}

module.exports = { app, startServer };
