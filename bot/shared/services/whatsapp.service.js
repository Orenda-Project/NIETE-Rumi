const realAxios = require('axios');
const FormData = require('form-data');
const fs = require('fs');
const { WHATSAPP_TOKEN, PHONE_NUMBER_ID } = require('../utils/constants');
const { logToFile, logError } = require('../utils/logger');
const { downloadFromR2, downloadMedia, extractKeyFromUrl } = require('../storage/r2');
// bd-c00np: every media send writes into its OWN temp directory — see private-temp.js.
const { privateTempPath, removePrivateTemp } = require('../utils/private-temp');
const { getOfferedLanguages } = require('../config/languages');
const { resolveUx, clampLanguage } = require('../config/ux-strings');
const { featureMenuRows } = require('../config/role-features');
const { envMenuGates } = require('../config/menu-gates');

/**
 * WhatsApp Cloud API limits this module has to respect, measured in CODE
 * POINTS. Named here because both were previously implicit: the list had no
 * row guard at all, and the button title was clipped with `.substring`, which
 * counts UTF-16 units.
 */
const MAX_LIST_ROWS = 10;      // total across ALL sections, not per section
const MAX_BUTTON_TITLE = 20;   // reply-button title
const MAX_FOOTER = 60;         // interactive footer.text

// Prefer ASSET_BASE_URL; fall back to legacy ASSETS_BASE_URL. Empty when
// neither is set — the carousel template builder below guards against that.
const ASSETS_BASE_URL = (process.env.ASSET_BASE_URL || process.env.ASSETS_BASE_URL || '').replace(/\/$/, '');

// ─── WhatsApp media-id cache ────────────────────────────────────────────────
// An R2 object cannot be handed to Meta as a link, so every send downloads it
// and re-uploads it to the Media API for an id. The same picture sent to a
// class of forty children was forty downloads and forty uploads of identical
// bytes. Meta keeps an uploaded media id usable for 30 days, so the id is
// remembered for 25, keyed on the R2 key.
//
// Redis is a CONVENIENCE here, never a dependency: every helper swallows its
// own failure and returns the value that makes the caller do what it did
// before the cache existed.
const MEDIA_ID_TTL_SECONDS = 25 * 24 * 60 * 60;

function mediaCacheKey(r2Key) {
  return `wa:media:${require('crypto').createHash('sha1').update(String(r2Key)).digest('hex')}`;
}

async function getCachedMediaId(r2Key) {
  try {
    const redis = require('./cache/railway-redis.service');
    const id = await redis.get(mediaCacheKey(r2Key));
    return typeof id === 'string' && id ? id : null;
  } catch (error) {
    logToFile('⚠️ media-id cache read failed (continuing without it)', { error: error.message });
    return null;
  }
}

async function cacheMediaId(r2Key, mediaId) {
  if (!mediaId) return;
  try {
    const redis = require('./cache/railway-redis.service');
    await redis.set(mediaCacheKey(r2Key), mediaId, MEDIA_ID_TTL_SECONDS);
  } catch (error) {
    logToFile('⚠️ media-id cache write failed (continuing)', { error: error.message });
  }
}
const GRAPH_API_VERSION = process.env.GRAPH_API_VERSION || 'v21.0';
// WHATSAPP_API_BASE is the ONE seam between this service and Meta. Unset (every deployment) it
// is graph.facebook.com; the local mock E2E lane points it at bot/scripts/e2e/mock-graph-api.js,
// which serves the same /<version>/<phone_number_id>/messages paths. Nothing else may change here.
const GRAPH_API_HOST = (process.env.WHATSAPP_API_BASE || 'https://graph.facebook.com').replace(/\/+$/, '');
const GRAPH_API_BASE = `${GRAPH_API_HOST}/${GRAPH_API_VERSION}`;
// A media GET that failed with one of these never reached the host, so a second try over IPv4 is safe (bd-ehz254.33).
const MEDIA_TRANSPORT_ERRORS = new Set(['ENETUNREACH', 'EHOSTUNREACH', 'ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN', 'ECONNREFUSED']);

// ─── Paced transports ───────────────────────────────────────────────────────
// `fetch` and `axios` in THIS FILE are not the raw clients. Every Cloud API
// `/messages` POST made through them goes through the send pacer
// (whatsapp-send-pacer.js): it waits for a slot in the recipient's schedule
// (shared by every process, so a burst to one phone is spaced out instead of
// refused with 131056) and retries a rate-limit refusal (131056, 130429,
// 131048) with backoff. Nothing else is retried, so a message Meta may have
// accepted is never sent twice. Media uploads, reads and every other URL pass
// straight through, and a retry repeats only the `/messages` POST, never the
// upload before it.
//
// Wrapping the two transports once, here, instead of editing each sender means
// every send site in this file is covered, including any added later. The raw
// clients are resolved at CALL time, so a test's stub of global.fetch or of the
// axios module is still what runs underneath.
const pacer = require('./whatsapp-send-pacer');
const SendSource = require('./whatsapp-send-source');
// bd-0wrn4: a message or reaction to the person whose inbound the webhook is handling answers it,
// so its deferred "typing…" must not go up. Both transports below tell the scope (see inbound-typing.js).
const InboundTyping = require('./inbound-typing');
// Synthetic test phones only (WA_OUTBOUND_ECHO_TO): the sent payload is logged for the sandbox simulation's reply reader.
const OutboundEcho = require('./outbound-echo');

/** What a caller of a paced transport sees for a send that was never attempted. */
function pacingRefusal(local) {
  return {
    status: 429,
    data: { error: { code: `local_${local}`, message: `Not sent: ${local} by per-recipient send pacing` } },
  };
}

const axios = {
  get: (...args) => realAxios.get(...args),
  // `gate` is ours, never axios's: { budget } for a send an HTTP response waits on, { source } names the feature.
  post: (url, body, config, gate = {}) => {
    if (!pacer.isMessagesUrl(url)) return realAxios.post(url, body, config);
    InboundTyping.noteOutbound(body);
    // Created synchronously, inside the sender, so its stack names the caller.
    const site = new Error('whatsapp send site');
    const source = SendSource.sourceOf(gate.source);
    const kind = pacer.kindOf(body);
    return pacer.send({ to: body && body.to, kind, budget: gate.budget, site, source }, async () => {
      try {
        return { value: await realAxios.post(url, body, config), code: null };
      } catch (error) {
        const code = pacer.metaErrorCodeOf(error);
        if (code === null) throw error; // no Meta verdict (network, timeout): never retried
        return { error, code };
      }
    }).then((out) => {
      const sent = out.value;
      const result = {
        ok: !out.local && !out.error && !!sent,
        status: sent ? sent.status : (out.error && out.error.response ? out.error.response.status : null),
        messageId: sent && sent.data && sent.data.messages && sent.data.messages[0] && sent.data.messages[0].id,
        local: out.local,
      };
      OutboundEcho.note(body, result);
      if (body && body.to) SendSource.logSend({ source, kind, to: body.to, ...result, status: out.local ? 429 : result.status });
      if (out.local) {
        throw Object.assign(new Error(pacingRefusal(out.local).data.error.message), {
          response: pacingRefusal(out.local), paced: out.local,
        });
      }
      return out.value;
    });
  },
};

/** The wamid of a sent message, read from a clone so the caller still reads the body. Never throws. */
async function messageIdOf(response) {
  try {
    if (!response || typeof response.clone !== 'function') return null;
    const data = await response.clone().json();
    return (data && data.messages && data.messages[0] && data.messages[0].id) || null;
  } catch (_) {
    return null;
  }
}

/**
 * @param {string} url
 * @param {object} init
 * @param {{bestEffort?: boolean, budget?: object, source?: string}} [gate] a best-effort send (a
 *   reaction) goes only if the recipient has room right now; it is never waited
 *   for or retried. `budget` (pacer SYNC_BUDGET) caps the wait of a send that an
 *   HTTP response is waiting on.
 */
function fetch(url, init, gate = {}) {
  const rawFetch = globalThis.fetch;
  if (!pacer.isMessagesUrl(url)) return rawFetch(url, init);
  const site = new Error('whatsapp send site');
  let body = null;
  try { body = JSON.parse((init && init.body) || 'null'); } catch (_) { body = null; }
  InboundTyping.noteOutbound(body);
  // A POST with no recipient (the read receipt / typing indicator) is not a
  // message: it is not paced and never retried.
  const to = body && body.to;
  const source = SendSource.sourceOf(gate.source);
  const kind = pacer.kindOf(body);
  return pacer.send(
    { to, kind, bestEffort: Boolean(gate.bestEffort) || !to, budget: gate.budget, site, source },
    async () => {
      const response = await rawFetch(url, init);
      if (!response || response.ok !== false) return { value: response, code: null };
      // Read Meta's verdict once, and hand the caller a response it can still read.
      let data = null;
      try { data = await response.json(); } catch (_) { data = null; }
      const replay = {
        ok: false,
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
        json: async () => data,
        text: async () => (data == null ? '' : JSON.stringify(data)),
      };
      return { value: replay, code: pacer.metaCodeOfBody(data) };
    },
  ).then(async (out) => {
    if (to) {
      const result = { ok: !out.local && !!out.value && out.value.ok !== false, status: out.value ? out.value.status : 429, local: out.local };
      OutboundEcho.note(body, result);
      SendSource.logSend({ source, kind, to, messageId: result.ok ? await messageIdOf(out.value) : null, ...result });
    }
    if (!out.local) return out.value;
    const refusal = pacingRefusal(out.local);
    return {
      ok: false, status: refusal.status, paced: out.local,
      json: async () => refusal.data, text: async () => JSON.stringify(refusal.data),
    };
  });
}

/**
 * WhatsApp Service
 * Handles all WhatsApp Cloud API interactions
 */
class WhatsAppService {
  /**
   * Remove emotion tags from text
   * @param {string} text - Text that may contain emotion tags like [warmly], [thoughtfully], etc.
   * @returns {string} Text with emotion tags removed
   * @private
   */
  static _removeEmotionTags(text) {
    // Remove emotion tags like [warmly], [thoughtfully], [enthusiastically], etc.
    // Also handles tags with spaces inside like [warm ly]
    return text.replace(/\[[a-zA-Z\s]+\]\s*/g, '').trim();
  }

  /**
   * Send a text message via WhatsApp
   * @param {string} to - Recipient phone number
   * @param {string} message - Message text
   * @returns {Promise<boolean>}
   */
  static async sendMessage(to, message, opts = {}) {
    // bd-mo5pru: with no recipient Meta answers #100 «The parameter to is required».
    // Never call it; name the caller so the send site can be found and fixed.
    if (!to) {
      logToFile('whatsapp.send.no_recipient', {
        event: 'whatsapp.send.no_recipient',
        ...pacer.describeSite(new Error('whatsapp send site')),
      }, 'warn');
      return false;
    }
    try {
      // Remove emotion tags from text messages (they're only for voice)
      const cleanMessage = this._removeEmotionTags(message);

      // opts.budget (whatsapp-send-pacer SYNC_BUDGET): for a send an HTTP
      // response is waiting on — see the pacer for 'skip' vs 'send'.
      const response = await fetch(
        `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/messages`,
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: to,
            type: 'text',
            text: { body: cleanMessage },
          }),
        },
        { budget: opts && opts.budget, source: opts && opts.source }
      );

      // Skipped on purpose by the pacer (budgeted ack, no slot in time) — already
      // logged as whatsapp.paced; not a failed send.
      if (response.paced === 'skipped') return false;
      const data = await response.json();
      if (!response.ok) {
        logToFile('❌ Error sending WhatsApp message', { responseData: data });
        // Shaped like an axios rejection so one reader handles both transports:
        // sendMessage is on fetch, the image senders are on axios.
        WhatsAppService._reportSendError(opts, Object.assign(
          new Error((data && data.error && data.error.message) || `WhatsApp send failed (${response.status})`),
          { response: { status: response.status, data } },
        ));
        return false;
      }
      logToFile('✅ WhatsApp message sent', { messageId: data?.messages?.[0]?.id });
      require('./whatsapp-sent-ids').report(data?.messages?.[0]?.id);   // only a collect() caller sees it
      return true;
    } catch (error) {
      logToFile('❌ Exception sending WhatsApp message', { error: error.message });
      WhatsAppService._reportSendError(opts, error);
      return false;
    }
  }

  /**
   * Send a text message to a business-scoped user id (BSUID, "KE.…"), for a user whose webhook carried no phone.
   * Meta takes the id in `recipient`, never in `to`. Not paced (the pacer is keyed by phone); one reply per inbound.
   * @param {string} userId - the sender's business-scoped user id
   * @param {string} message - Message text
   * @returns {Promise<boolean>}
   */
  static async sendTextToUserId(userId, message) {
    try {
      const response = await fetch(`${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/messages`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient: userId,
          type: 'text',
          text: { body: this._removeEmotionTags(message) },
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        logToFile('❌ Error sending WhatsApp message to a user id', { responseData: data }, 'error');
        return false;
      }
      logToFile('✅ WhatsApp message sent to a user id', { messageId: data?.messages?.[0]?.id });
      return true;
    } catch (error) {
      logToFile('❌ Exception sending WhatsApp message to a user id', { error: error.message }, 'error');
      return false;
    }
  }

  /**
   * Hand a send failure to a caller that asked for it, and never let that
   * callback change what the send did. Callers that do not pass `onError` are
   * byte-for-byte unaffected: the boolean return contract is untouched.
   */
  static _reportSendError(opts, error) {
    const onError = opts && opts.onError;
    if (typeof onError !== 'function') return;
    try {
      onError(error);
    } catch (_) {
      // A caller's error handler must never be able to break the send path.
    }
  }

  /**
   * Hand Meta's message id (the wamid) to a caller that asked for it — the
   * success-side twin of `_reportSendError`. The boolean the sender returns is
   * still the delivery verdict; the id is what lets a caller that RECORDS a send
   * (a scheduled nudge) match it to a later status webhook. Callers that do not
   * pass `onMessageId` are byte-for-byte unaffected.
   */
  static _reportMessageId(opts, responseData) {
    const onMessageId = opts && opts.onMessageId;
    if (typeof onMessageId !== 'function') return;
    const id = responseData && responseData.messages && responseData.messages[0] && responseData.messages[0].id;
    if (!id) return;
    try {
      onMessageId(id);
    } catch (error) {
      // A caller's callback must never be able to turn a delivered message into
      // a failure — but a record that silently lost its id is a defect to see.
      logToFile('❌ onMessageId callback threw; the message WAS delivered', { messageId: id, error: error.message }, 'error');
    }
  }

  /**
   * The Meta error code inside a send failure, or null. One definition, in
   * config/meta-messaging-window.js — this is the convenience alias for
   * callers that already hold the service.
   */
  static metaErrorCodeOf(error) {
    return require('../config/meta-messaging-window').metaErrorCodeOf(error);
  }

  /**
   * Send a text message and return its WhatsApp message id, so the NEXT
   * message can quote it.
   *
   * `sendMessage` answers a boolean, which is all most callers want. The quiz
   * sender wants more: a P6a/P6b sound question is a column of near-identical
   * voice notes, and the label that names each one is only attached to it by
   * being a quoted reply. That needs the clip's id, which needs a send that
   * returns one. Same request shape as sendMessage otherwise, plus the
   * optional `context` Meta uses for a reply.
   *
   * @param {string} to
   * @param {string} message
   * @param {{contextMessageId?: string}} [opts] quote this message id
   * @returns {Promise<string|null>} the message id, or null on any failure
   */
  static async sendTextReturningId(to, message, opts = {}) {
    try {
      const cleanMessage = this._removeEmotionTags(message);
      const payload = {
        messaging_product: 'whatsapp',
        to,
        type: 'text',
        text: { body: cleanMessage },
      };
      if (opts && opts.contextMessageId) {
        payload.context = { message_id: opts.contextMessageId };
      }
      const response = await fetch(
        `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/messages`,
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
        }
      );
      const data = await response.json();
      if (!response.ok) {
        logToFile('❌ Error sending WhatsApp text (returning id)', { responseData: data }, 'error');
        return null;
      }
      const id = data?.messages?.[0]?.id || null;
      logToFile('✅ WhatsApp text sent (returning id)', { messageId: id, quoted: Boolean(opts?.contextMessageId) });
      return id;
    } catch (error) {
      // NULL, never a throw: the caller records one failed message and carries
      // on with the rest of the question rather than losing the whole send.
      logToFile('❌ Exception sending WhatsApp text (returning id)', { error: error.message }, 'error');
      return null;
    }
  }

  /**
   * Send an audio clip from an R2 key/URL and return its WhatsApp message id.
   *
   * The id is what the option label sent straight after can quote, which is
   * the only thing tying a label to the clip it names. Mirrors
   * sendAudioFromUrl + sendAudio, but answers the id instead of a boolean.
   *
   * @param {string} to
   * @param {string} audioUrl R2 key or R2 URL
   * @returns {Promise<string|null>} the message id, or null on any failure
   */
  static async sendAudioFromUrlReturningId(to, audioUrl) {
    const path = require('path');
    const tempDir = path.join(__dirname, '../../temp');
    let tmp = null;
    try {
      const audioBuffer = await downloadMedia(audioUrl);

      // Sniff the container rather than assume MP3: audio/ogg is what makes
      // WhatsApp render a real voice message instead of a music-player bubble.
      const isOgg = audioBuffer.slice(0, 4).toString('latin1') === 'OggS';
      const ext = isOgg ? 'ogg' : 'mp3';
      const contentType = isOgg ? 'audio/ogg' : 'audio/mpeg';

      tmp = privateTempPath(tempDir, `qaudio_${Date.now()}.${ext}`);
      const audioPath = tmp.filePath;
      fs.writeFileSync(audioPath, audioBuffer);

      const formData = new FormData();
      formData.append('file', fs.createReadStream(audioPath), { contentType, filename: `audio.${ext}` });
      formData.append('messaging_product', 'whatsapp');
      const uploadResponse = await axios.post(
        `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/media`, formData,
        { headers: { 'Authorization': `Bearer ${WHATSAPP_TOKEN}`, ...formData.getHeaders() } },
      );

      const sendResponse = await axios.post(
        `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/messages`,
        { messaging_product: 'whatsapp', to, type: 'audio', audio: { id: uploadResponse.data.id } },
        { headers: { 'Authorization': `Bearer ${WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' } },
      );

      const id = sendResponse?.data?.messages?.[0]?.id || null;
      logToFile('✅ WhatsApp audio sent (returning id)', { messageId: id });
      return id;
    } catch (error) {
      logToFile('❌ Error sending audio from URL (returning id)', {
        error: error.message, errorDetails: error.response?.data, audioUrl,
      }, 'error');
      return null;
    } finally {
      removePrivateTemp(tmp);
    }
  }

  /**
   * Send a reaction to a message
   * @param {string} to - Recipient phone number
   * @param {string} messageId - Message ID to react to
   * @param {string} emoji - Emoji to send (default: ❤️)
   * @param {{soleAck?: boolean}} [opts] - soleAck: this reaction IS the answer to the
   *   person's message (it replaced a billed text), so it must not be skipped for pacing
   * @returns {Promise<boolean>}
   */
  static async sendReaction(to, messageId, emoji = '❤️', opts = {}) {
    try {
      // A reaction is an acknowledgement, and it counts against the same
      // per-recipient limit as the reply it acknowledges. By default it is
      // BEST-EFFORT: sent only when the phone has room right now, never waited for,
      // never retried — a late 👍 means nothing, and a skipped one leaves the budget
      // for the reply (the webhook receipt, a quiz verdict that has its own text).
      //
      // A SOLE-ACK reaction (Meta bill cut FX4, bd-w2daa.26) is different: it replaced
      // a billed text ("Thanks — glad it was useful." → 🙏), so a skip means the tap got
      // no answer at all. It waits for its slot within the pacer's response budget and
      // is then sent anyway (SEND_IF_LATE), taking the slot the text it replaced would
      // have taken. Meta refusing it returns false, and every sole-ack caller then
      // sends that text. niete-logs production, 24 Sep–1 Oct 2026: 3,796 reactions skipped
      // by pacing (1.34% of ~283.5k attempted — 3,718 the webhook's receipt 👍, 78 quiz
      // verdicts, both of which have a text that carries the meaning), 119 refused by Meta
      // (101 of them 131056, the pair rate limit).
      const gate = opts && opts.soleAck
        ? { budget: pacer.SYNC_BUDGET.SEND_IF_LATE }
        : { bestEffort: true };
      const response = await fetch(
        `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/messages`,
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: to,
            type: 'reaction',
            reaction: {
              message_id: messageId,
              emoji: emoji,
            },
          }),
        },
        gate
      );

      // Skipped by the pacer (the phone has no room): already logged as
      // whatsapp.paced; not an error.
      if (response.paced) return false;
      const data = await response.json();
      if (!response.ok) {
        logToFile('Error sending reaction', data);
        return false;
      }
      logToFile('Reaction sent successfully', { emoji, messageId });
      return true;
    } catch (error) {
      logToFile('Error sending reaction', { error: error.message });
      return false;
    }
  }

  /**
   * Show typing indicator and mark message as read
   * @param {string} to - Recipient phone number
   * @param {string} messageId - Message ID
   * @returns {Promise<boolean>}
   */
  static async showTypingIndicator(to, messageId) {
    try {
      const response = await fetch(
        `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/messages`,
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            status: 'read',
            message_id: messageId,
            typing_indicator: {
              type: 'text',
            },
          }),
        }
      );

      const data = await response.json();
      if (!response.ok) {
        logToFile('Error showing typing indicator', data);
        return false;
      }
      logToFile('Typing indicator shown');
      return true;
    } catch (error) {
      logToFile('Error showing typing indicator', { error: error.message });
      return false;
    }
  }

  /**
   * Mark an inbound message as read (blue ticks) WITHOUT a typing indicator. Free.
   * bd-0wrn4: the webhook sends this at once and defers "typing…" (inbound-typing.js), because a
   * reply that is only a reaction must not leave "typing…" on screen for ~25 s.
   * @param {string} messageId - the inbound wamid
   * @returns {Promise<boolean>}
   */
  static async markAsRead(messageId) {
    if (!messageId) return false;
    try {
      const response = await fetch(
        `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/messages`,
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            status: 'read',
            message_id: messageId,
          }),
        }
      );
      if (response && response.ok === false) {
        let data = null;
        try { data = await response.json(); } catch (_) { data = null; }
        logToFile('Error marking message as read', data);
        return false;
      }
      return true;
    } catch (error) {
      logToFile('Error marking message as read', { error: error.message });
      return false;
    }
  }

  /**
   * Start continuous typing indicator that lasts until response is sent
   * The typing indicator will be refreshed every 20 seconds to keep it active
   * @param {string} to - Recipient phone number
   * @param {string} messageId - Message ID
   * @returns {Object} Controller object with stop() method to stop the typing indicator
   */
  static startContinuousTypingIndicator(to, messageId) {
    // Show typing indicator immediately — unless the webhook's inbound scope for this same message
    // is still waiting on its deadline (bd-0wrn4): then the scope shows it if no reply has gone out
    // by then, and never if the reply was a reaction or nothing. Outside a webhook request: at once.
    if (!InboundTyping.claimFirstBeat(to, messageId)) this.showTypingIndicator(to, messageId);

    // Refresh typing indicator every 20 seconds (before the 25 second timeout)
    const intervalId = setInterval(() => {
      this.showTypingIndicator(to, messageId);
    }, 20000); // 20 seconds

    // Return a controller object to stop the typing indicator
    return {
      stop: () => {
        clearInterval(intervalId);
        logToFile('Continuous typing indicator stopped');
      }
    };
  }

  /**
   * Get media metadata (including duration for audio/video files)
   * @param {string} mediaId - Media ID from WhatsApp
   * @returns {Promise<Object>} Media metadata including url, mime_type, size, and duration (for audio/video)
   */
  static async getMediaInfo(mediaId) {
    try {
      const mediaUrlResponse = await axios.get(
        `${GRAPH_API_BASE}/${mediaId}`,
        {
          headers: {
            'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
          },
        }
      );

      return mediaUrlResponse.data;
    } catch (error) {
      logToFile('❌ Error getting WhatsApp media info', { error: error.message });
      throw error;
    }
  }

  /**
   * Download media from WhatsApp
   * @param {string} mediaId - Media ID from WhatsApp
   * @returns {Promise<Buffer>}
   */
  static async downloadMedia(mediaId) {
    try {
      // Get media URL
      const mediaInfo = await this.getMediaInfo(mediaId);
      const mediaUrl = mediaInfo.url;

      // Download media file
      const fileConfig = {
        headers: {
          'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
        },
        responseType: 'arraybuffer',
      };
      let mediaResponse;
      try {
        mediaResponse = await axios.get(mediaUrl, fileConfig);
      } catch (error) {
        // The media host could not be reached at all (prod 7 Dec: ENETUNREACH on its IPv6 address, bd-ehz254.33):
        // try once more over IPv4. An HTTP answer means the host was reached, so it is not retried.
        if (error.response || !MEDIA_TRANSPORT_ERRORS.has(error.code)) throw error;
        logToFile('⚠️ WhatsApp media GET could not connect — retrying once over IPv4', { code: error.code }, 'warn');
        mediaResponse = await axios.get(mediaUrl, { ...fileConfig, family: 4 });
      }

      return Buffer.from(mediaResponse.data);
    } catch (error) {
      logToFile('❌ Error downloading WhatsApp media', { error: error.message });
      throw error;
    }
  }

  /**
   * Send a document via WhatsApp
   * @param {string} to - Recipient phone number
   * @param {string} filePath - Path to the document file
   * @param {string} filename - Filename to display
   * @param {string} caption - Document caption
   * @returns {Promise<boolean>}
   */
  static async sendDocument(to, filePath, filename, caption) {
    try {
      // Determine MIME type based on file extension
      const ext = filename.toLowerCase().split('.').pop();
      const mimeTypes = {
        'xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'xls': 'application/vnd.ms-excel',
        'pdf': 'application/pdf',
        'doc': 'application/msword',
        'docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      };
      const contentType = mimeTypes[ext] || 'application/octet-stream';

      // Upload document to WhatsApp
      const formData = new FormData();
      formData.append('file', fs.createReadStream(filePath), {
        contentType: contentType,
        filename: filename,
      });
      formData.append('messaging_product', 'whatsapp');

      const uploadResponse = await axios.post(
        `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/media`,
        formData,
        {
          headers: {
            'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
            ...formData.getHeaders(),
          },
        }
      );

      const mediaId = uploadResponse.data.id;

      // Send document message
      const sendResponse = await axios.post(
        `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/messages`,
        {
          messaging_product: 'whatsapp',
          to: to,
          type: 'document',
          document: {
            id: mediaId,
            caption: caption,
            filename: filename
          },
        },
        {
          headers: {
            'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
            'Content-Type': 'application/json',
          },
        }
      );

      logToFile('Document sent successfully', { response: sendResponse.data });
      require('./whatsapp-sent-ids').report(sendResponse.data?.messages?.[0]?.id);   // only a collect() caller sees it
      return true;
    } catch (error) {
      logToFile('Error sending document', {
        error: error.message,
        errorDetails: error.response?.data
      });
      return false;
    }
  }

  /**
   * Send an audio message via WhatsApp
   * @param {string} to - Recipient phone number
   * @param {Buffer} audioBuffer - Audio file buffer
   * @param {string} tempDir - Temporary directory for files
   * @returns {Promise<boolean>}
   */
  static async sendAudio(to, audioBuffer, tempDir, opts = {}) {
    let mediaId = null;
    let tmp = null;

    try {
      // Sniff the container instead of assuming MP3: every voice provider
      // returns Ogg Opus, and any straggler MP3 producer still sends as
      // audio/mpeg. Ogg Opus alone does NOT make a voice message: Meta renders
      // one only when the send says `voice: true` (below). Without it, a
      // teacher gets an audio file with no waveform and no speed button.
      const isOgg = audioBuffer.slice(0, 4).toString('latin1') === 'OggS';
      const ext = isOgg ? 'ogg' : 'mp3';
      const contentType = isOgg ? 'audio/ogg' : 'audio/mpeg';

      // Save audio to temp file. Every other sender here creates its temp dir
      // first; this one did not, so on a worker where the directory had never
      // been made the write threw ENOENT and the voice note was never uploaded.
      // privateTempPath makes it if absent, and gives this send a directory of its
      // own (bd-c00np): two voice notes in one millisecond shared `audio_<ms>.ogg`.
      tmp = privateTempPath(tempDir, `audio_${Date.now()}.${ext}`);
      const audioPath = tmp.filePath;
      fs.writeFileSync(audioPath, audioBuffer);

      // Upload media to WhatsApp
      const formData = new FormData();
      formData.append('file', fs.createReadStream(audioPath), {
        contentType,
        filename: `audio.${ext}`,
      });
      formData.append('messaging_product', 'whatsapp');
      formData.append('type', contentType); // the media API asks for the file's type

      const uploadResponse = await axios.post(
        `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/media`,
        formData,
        {
          headers: {
            'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
            ...formData.getHeaders(),
          },
        }
      );

      mediaId = uploadResponse.data.id;

      // Send audio message
      const sendResponse = await axios.post(
        `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/messages`,
        {
          messaging_product: 'whatsapp',
          to: to,
          type: 'audio',
          // Meta: "voice — set to true if sending a voice message; to send a
          // basic audio message, set to false or omit entirely." Only Ogg Opus
          // can be a voice message, so an MP3 stays plain audio.
          audio: isOgg ? { id: mediaId, voice: true } : { id: mediaId },
        },
        {
          headers: {
            'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
            'Content-Type': 'application/json',
          },
        }
      );

      // The media id is the one handle Meta returns the uploaded bytes by, so it
      // is what lets anyone fetch back exactly what the teacher heard.
      logToFile('Audio message sent successfully', {
        mediaId,
        messageId: sendResponse.data?.messages?.[0]?.id || null,
        bytes: audioBuffer.length,
        contentType,
        response: sendResponse.data,
      });
      WhatsAppService._reportMessageId(opts, sendResponse.data);
      return true;
    } catch (error) {
      // The media id survives a refused send: the voice note was uploaded, and
      // this is the handle to fetch exactly what was made.
      logToFile('❌ Error sending audio message', {
        error: error.message,
        errorDetails: error.response?.data,
        mediaId,
        bytes: audioBuffer ? audioBuffer.length : null,
      });
      return false;
    } finally {
      removePrivateTemp(tmp);
    }
  }

  /**
   * Send a document from URL via WhatsApp
   * @param {string} to - Recipient phone number
   * @param {string} documentUrl - URL of the document in R2 storage
   * @param {string} filename - Filename for the document
   * @param {string} caption - Optional caption
   * @returns {Promise<boolean>}
   */
  static async sendDocumentFromUrl(to, documentUrl, filename, caption) {
    const path = require('path');
    const tempDir = path.join(__dirname, '../../temp');
    let tmp = null;

    try {
      // Extract R2 key from URL and download using R2 client
      logToFile('Downloading document from R2', { documentUrl });
      const documentBuffer = await downloadMedia(documentUrl);

      // Save to temp file — in a directory of its own (bd-c00np), so a second send
      // of the same file name in the same millisecond cannot overwrite it.
      tmp = privateTempPath(tempDir, `temp_${Date.now()}_${filename}`);
      const tempFilePath = tmp.filePath;
      fs.writeFileSync(tempFilePath, documentBuffer);

      logToFile('Document downloaded from R2, sending to WhatsApp', { tempFilePath, size: documentBuffer.length });

      // Use existing sendDocument method
      const result = await this.sendDocument(to, tempFilePath, filename, caption);

      return result;
    } catch (error) {
      logToFile('❌ Error sending document from URL', {
        error: error.message,
        documentUrl,
        stack: error.stack
      });
      return false;
    } finally {
      removePrivateTemp(tmp);
    }
  }

  /**
   * Send audio from URL via WhatsApp
   * @param {string} to - Recipient phone number
   * @param {string} audioUrl - URL of the audio file in R2 storage
   * @returns {Promise<boolean>}
   */
  static async sendAudioFromUrl(to, audioUrl, opts) {
    const path = require('path');
    const tempDir = path.join(__dirname, '../../temp');

    try {
      // Extract R2 key from URL and download using R2 client
      logToFile('Downloading audio from R2', { audioUrl });
      const audioBuffer = await downloadMedia(audioUrl);

      logToFile('Audio downloaded from R2, sending to WhatsApp', { audioSize: audioBuffer.length });

      // Use existing sendAudio method
      return await this.sendAudio(to, audioBuffer, tempDir, opts);
    } catch (error) {
      logToFile('❌ Error sending audio from URL', {
        error: error.message,
        audioUrl,
        stack: error.stack
      });
      return false;
    }
  }

  /**
   * Send an OGG-Opus voicenote so WhatsApp renders it as a **voice message**
   * (inline waveform + play button), not a generic audio file card. Requires
   * OGG-Opus specifically; MP3 uploaded via sendAudio renders as "audio.mp3"
   * with a file badge instead of the voicenote bubble.
   *
   * Accepts either a full R2 URL or a bare R2 key — extractKeyFromUrl
   * normalises both. See `voicenote_ogg_r2_key` on curriculum_lp_ast.
   *
   * @param {string} to     - Recipient phone number
   * @param {string} r2KeyOrUrl - Bare R2 key or full R2 URL for the .ogg
   * @returns {Promise<boolean>}
   */
  static async sendVoicenoteFromR2Key(to, r2KeyOrUrl) {
    const path = require('path');
    const tempDir = path.join(__dirname, '../../temp');
    let tmp = null;

    try {
      const oggBuffer = await downloadMedia(r2KeyOrUrl);

      tmp = privateTempPath(tempDir, `voice_${Date.now()}.ogg`); // bd-c00np: own directory
      const voicePath = tmp.filePath;
      fs.writeFileSync(voicePath, oggBuffer);

      const formData = new FormData();
      formData.append('file', fs.createReadStream(voicePath), {
        contentType: 'audio/ogg', filename: 'voice.ogg',
      });
      formData.append('messaging_product', 'whatsapp');

      const uploadResponse = await axios.post(
        `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/media`,
        formData,
        { headers: { 'Authorization': `Bearer ${WHATSAPP_TOKEN}`, ...formData.getHeaders() } }
      );
      const mediaId = uploadResponse.data.id;

      await axios.post(
        `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/messages`,
        { messaging_product: 'whatsapp', to, type: 'audio', audio: { id: mediaId } },
        { headers: { 'Authorization': `Bearer ${WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' } }
      );

      // Name only what this function holds. A reference to a variable that is not
      // in scope here throws AFTER Meta has accepted the message, and the catch
      // below then reports a delivered voicenote as a failure.
      logToFile('Voicenote (OGG) sent successfully', { r2KeyOrUrl, size: oggBuffer.length });
      return true;
    } catch (error) {
      logToFile('❌ Error sending voicenote from R2 key', {
        error: error.message, r2KeyOrUrl,
        errorDetails: error.response?.data,
      });
      return false;
    } finally {
      removePrivateTemp(tmp);
    }
  }

  /**
   * Send an image from a (typically R2) URL via WhatsApp.
   * R2 URLs are private — WhatsApp can't fetch them directly (see the R2 note
   * in sendImageWithButtons) — so we download the bytes and hand the temp file
   * to sendImage, which uploads it to the Media API. Mirrors sendDocumentFromUrl
   * and sendAudioFromUrl.
   * @param {string} to - Recipient phone number
   * @param {string} imageUrl - URL of the image in R2 storage
   * @param {string} caption - Optional caption
   * @returns {Promise<boolean>}
   */
  static async sendImageFromUrl(to, imageUrl, caption = '') {
    const path = require('path');
    const tempDir = path.join(__dirname, '../../temp');
    let tmp = null;

    try {
      // Extract R2 key from URL and download using R2 client
      logToFile('Downloading image from R2', { imageUrl });
      const imageBuffer = await downloadMedia(imageUrl);

      // Save to temp file — in a directory of its own (bd-c00np).
      tmp = privateTempPath(tempDir, `img_${Date.now()}.png`);
      const tempFilePath = tmp.filePath;
      fs.writeFileSync(tempFilePath, imageBuffer);

      logToFile('Image downloaded from R2, sending to WhatsApp', { tempFilePath, size: imageBuffer.length });

      // tempFilePath contains '/' so sendImage takes the upload-file branch.
      const result = await this.sendImage(to, tempFilePath, caption);

      return result;
    } catch (error) {
      logToFile('❌ Error sending image from URL', {
        error: error.message,
        imageUrl,
        stack: error.stack
      });
      return false;
    } finally {
      removePrivateTemp(tmp);
    }
  }

  /**
   * Send an approved WhatsApp template message.
   * Used for paid utility/marketing sends outside the 24h customer-service
   * window (e.g. the quiz invite to cold parents). The template must already be
   * approved in the WABA — a clone without it registered gets a clear Meta
   * "template not found" error logged here and a false return (the caller
   * continues); it is a deployment-config gap, not a code bug.
   * @param {string} to - Recipient phone number
   * @param {string} templateName - Approved template name
   * @param {string} languageCode - Template language code (e.g. 'en', 'ur')
   * @param {Array} components - Template components (header/body/button params)
   * @param {{budget?: object}} [opts] budget: whatsapp-send-pacer SYNC_BUDGET, for
   *   a send an HTTP response is waiting on
   * opts.report: an object the caller owns; on a Meta refusal it gets `.code` (Meta's error code, e.g. 132001 = no such
   *   template) so a caller can tell "this template does not exist" from "try again" (bd-fmf24g.30), and `.message`
   *   (Meta's error text, bd-v0toag.127).
   * @returns {Promise<boolean>}
   */
  static async sendTemplate(to, templateName, languageCode, components = [], opts = {}) {
    try {
      const payload = {
        messaging_product: 'whatsapp',
        to,
        type: 'template',
        template: {
          name: templateName,
          language: { code: languageCode },
          ...(components && components.length ? { components } : {}),
        },
      };

      const response = await axios.post(
        `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/messages`,
        payload,
        {
          headers: {
            'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
            'Content-Type': 'application/json',
          },
        },
        { budget: opts && opts.budget, source: opts && opts.source }
      );

      logToFile('✅ Template message sent', {
        to: to.slice(-4),
        templateName,
        languageCode,
        response: response.data,
      });
      return true;
    } catch (error) {
      if (error && error.paced === 'skipped') return false; // budgeted, no slot in time — logged by the pacer
      if (opts && opts.report && typeof opts.report === 'object') {
        opts.report.code = error.response?.data?.error?.code ?? null;
        opts.report.message = error.response?.data?.error?.message ?? null; // bd-v0toag.127
      }
      logToFile('❌ Error sending template message', {
        error: error.message,
        errorDetails: error.response?.data,
        templateName,
        languageCode,
      });
      return false;
    }
  }

  /**
   * Send a video message via WhatsApp
   * @param {string} to - Recipient phone number
   * @param {Buffer} videoBuffer - Video file buffer
   * @param {string} tempDir - Temporary directory for files
   * @param {string} caption - Optional caption for the video
   * @returns {Promise<boolean>}
   */
  static async sendVideo(to, videoBuffer, tempDir, caption = '') {
    let tmp = null;

    try {
      // Save video to temp file — in a directory of its own (bd-c00np): two videos
      // in one millisecond shared `video_<ms>.mp4`.
      tmp = privateTempPath(tempDir, `video_${Date.now()}.mp4`);
      const videoPath = tmp.filePath;
      fs.writeFileSync(videoPath, videoBuffer);

      logToFile('Uploading video to WhatsApp', { size: videoBuffer.length, path: videoPath });

      // Upload media to WhatsApp
      const formData = new FormData();
      formData.append('file', fs.createReadStream(videoPath), {
        contentType: 'video/mp4',
        filename: 'video.mp4',
      });
      formData.append('messaging_product', 'whatsapp');

      const uploadResponse = await axios.post(
        `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/media`,
        formData,
        {
          headers: {
            'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
            ...formData.getHeaders(),
          },
        }
      );

      const mediaId = uploadResponse.data.id;
      logToFile('Video uploaded to WhatsApp', { mediaId });

      // Send video message
      const messagePayload = {
        messaging_product: 'whatsapp',
        to: to,
        type: 'video',
        video: {
          id: mediaId,
        },
      };

      // Add caption if provided
      if (caption) {
        messagePayload.video.caption = caption;
      }

      const sendResponse = await axios.post(
        `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/messages`,
        messagePayload,
        {
          headers: {
            'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
            'Content-Type': 'application/json',
          },
        }
      );

      logToFile('✅ Video message sent successfully', { response: sendResponse.data });
      return true;
    } catch (error) {
      logToFile('❌ Error sending video message', {
        error: error.message,
        errorDetails: error.response?.data
      });
      return false;
    } finally {
      removePrivateTemp(tmp);
    }
  }

  /**
   * Send video from URL via WhatsApp (downloads from R2 first)
   * @param {string} to - Recipient phone number
   * @param {string} videoUrl - URL of the video file in R2 storage
   * @param {string} caption - Optional caption for the video
   * @returns {Promise<boolean>}
   */
  static async sendVideoFromUrl(to, videoUrl, caption = '') {
    const path = require('path');
    const tempDir = path.join(__dirname, '../../temp');

    try {
      // Extract R2 key from URL and download using R2 client
      logToFile('📹 Downloading video from R2', { videoUrl });
      const videoBuffer = await downloadMedia(videoUrl);

      logToFile('Video downloaded from R2, sending to WhatsApp', { videoSize: videoBuffer.length });

      // Use existing sendVideo method
      return await this.sendVideo(to, videoBuffer, tempDir, caption);
    } catch (error) {
      // A missing R2 asset (e.g. an intro video that wasn't uploaded in this
      // region) is a graceful skip, not an error — downgrade the log so it
      // doesn't fire ERRO in dashboards. Callers already handle `false`.
      const isMissingAsset = error?.name === 'NoSuchKey'
        || /NoSuchKey|specified key does not exist/i.test(error?.message || '');
      if (isMissingAsset) {
        logToFile('⚠️ Video asset missing, skipping send', { videoUrl });
      } else {
        logToFile('❌ Error sending video from URL', {
          error: error.message,
          videoUrl,
          stack: error.stack
        });
      }
      return false;
    }
  }

  /**
   * Send a video to WhatsApp by URL (link mode) — Meta fetches the URL directly
   * and caches. For R2 private buckets, pass a presigned URL. Roughly 10x
   * faster than sendVideoFromUrl because we skip the download-then-reupload
   * roundtrip.
   *
   * @param {string} to
   * @param {string} videoLinkUrl - Publicly reachable HTTPS URL (or presigned R2 URL)
   * @param {string} caption
   * @returns {Promise<boolean>}
   */
  static async sendVideoByLink(to, videoLinkUrl, caption = '') {
    try {
      const messagePayload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'video',
        video: { link: videoLinkUrl, ...(caption ? { caption } : {}) },
      };
      const resp = await axios.post(
        `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/messages`,
        messagePayload,
        { headers: { Authorization: `Bearer ${WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' } }
      );
      logToFile('✅ Sent video by link', { to, urlPrefix: videoLinkUrl.slice(0, 80), messageId: resp.data?.messages?.[0]?.id });
      return true;
    } catch (error) {
      logToFile('❌ sendVideoByLink failed', {
        to,
        urlPrefix: videoLinkUrl.slice(0, 80),
        error: error.message,
        response: error.response?.data,
      });
      return false;
    }
  }

  /**
   * Send a file as a WhatsApp DOCUMENT by URL (link mode). Use this when the
   * asset is larger than WhatsApp's per-media-type inline limits (video 16 MB,
   * image 5 MB, audio 16 MB). Documents allow up to 100 MB via link mode.
   *
   * On mobile clients (iOS/Android), mp4 documents render as tappable file
   * cards with inline preview — teachers can play directly in-chat.
   *
   * opts.budget: whatsapp-send-pacer SYNC_BUDGET, for a send an HTTP response
   * is waiting on.
   */
  static async sendDocumentByLink(to, documentLinkUrl, filename, caption = '', opts = {}) {
    try {
      const messagePayload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'document',
        document: {
          link: documentLinkUrl,
          filename: filename || 'file',
          ...(caption ? { caption } : {}),
        },
      };
      const resp = await axios.post(
        `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/messages`,
        messagePayload,
        { headers: { Authorization: `Bearer ${WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' } },
        { budget: opts && opts.budget, source: opts && opts.source }
      );
      logToFile('✅ Sent document by link', { to, filename, urlPrefix: documentLinkUrl.slice(0, 80), messageId: resp.data?.messages?.[0]?.id });
      return true;
    } catch (error) {
      if (error && error.paced === 'skipped') return false; // budgeted, no slot in time — logged by the pacer
      logToFile('❌ sendDocumentByLink failed', {
        to,
        filename,
        urlPrefix: documentLinkUrl.slice(0, 80),
        error: error.message,
        response: error.response?.data,
      });
      return false;
    }
  }

  /**
   * Send an image via WhatsApp
   * @param {string} to - Recipient phone number
   * @param {string} mediaIdOrPath - Either a WhatsApp media ID or path to image file
   * @param {string} caption - Optional caption
   * @returns {Promise<boolean>}
   */
  static async sendImage(to, mediaIdOrPath, caption = '', opts = {}) {
    const path = require('path');

    try {
      let mediaId;

      // Check if mediaIdOrPath is a file path or media ID
      // Media IDs are numeric strings, file paths contain slashes or backslashes
      const isFilePath = mediaIdOrPath.includes('/') || mediaIdOrPath.includes('\\');

      if (isFilePath) {
        // Upload image to WhatsApp
        logToFile('Uploading image from file', { path: mediaIdOrPath });
        const formData = new FormData();
        const ext = path.extname(mediaIdOrPath).toLowerCase();
        const contentType = ext === '.png' ? 'image/png' : 'image/jpeg';

        formData.append('file', fs.createReadStream(mediaIdOrPath), {
          contentType: contentType,
          filename: path.basename(mediaIdOrPath),
        });
        formData.append('messaging_product', 'whatsapp');

        const uploadResponse = await axios.post(
          `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/media`,
          formData,
          {
            headers: {
              'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
              ...formData.getHeaders(),
            },
          }
        );

        mediaId = uploadResponse.data.id;
        logToFile('Image uploaded to WhatsApp', { mediaId });
      } else {
        // Use provided media ID
        mediaId = mediaIdOrPath;
        logToFile('Using cached image media ID', { mediaId });
      }

      // Send image message
      const sendResponse = await axios.post(
        `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/messages`,
        {
          messaging_product: 'whatsapp',
          to: to,
          type: 'image',
          image: {
            id: mediaId,
            caption: caption,
          },
        },
        {
          headers: {
            'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
            'Content-Type': 'application/json',
          },
        }
      );

      logToFile('Image sent successfully', { response: sendResponse.data });
      WhatsAppService._reportMessageId(opts, sendResponse.data);
      return true;
    } catch (error) {
      logToFile('❌ Error sending image', {
        error: error.message,
        errorDetails: error.response?.data
      });
      // The return stays a boolean for every existing caller. `onError` is the
      // opt-in seam for a caller that needs to ACT on which error this was —
      // a Meta re-engagement refusal has a different remedy from an invalid
      // parameter, and the code that distinguishes them was being logged and
      // then discarded here.
      WhatsAppService._reportSendError(opts, error);
      return false;
    }
  }

  /**
   * Send an animated sticker via WhatsApp
   * @param {string} to - Recipient phone number
   * @param {string} mediaIdOrPath - Either a WhatsApp media ID or path to WebP sticker file
   * @returns {Promise<boolean>}
   */
  static async sendSticker(to, mediaIdOrPath) {
    const path = require('path');

    try {
      let mediaId;

      // Check if mediaIdOrPath is a file path or media ID
      // Media IDs are numeric strings, file paths contain slashes or backslashes
      const isFilePath = mediaIdOrPath.includes('/') || mediaIdOrPath.includes('\\');

      if (isFilePath) {
        // Stickers are optional. The repo ships `bot/marketing/` with a README
        // but no binary assets — the cloner brings their own (or skips the
        // feature). If the file isn't there, log once and return false so the
        // caller can move on without crashing the bot.
        if (!fs.existsSync(mediaIdOrPath)) {
          logToFile('Sticker file not found — skipping sticker send (cosmetic)', {
            path: mediaIdOrPath,
            hint: 'Add a WebP sticker at this path, or set LOADING_STICKER_MEDIA_ID in .env to use a pre-uploaded Meta media ID.',
          });
          return false;
        }

        // Upload WebP sticker to WhatsApp
        logToFile('Uploading sticker from file', { path: mediaIdOrPath });
        const formData = new FormData();

        formData.append('file', fs.createReadStream(mediaIdOrPath), {
          contentType: 'image/webp',
          filename: path.basename(mediaIdOrPath),
        });
        formData.append('messaging_product', 'whatsapp');

        const uploadResponse = await axios.post(
          `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/media`,
          formData,
          {
            headers: {
              'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
              ...formData.getHeaders(),
            },
          }
        );

        mediaId = uploadResponse.data.id;
        logToFile('Sticker uploaded to WhatsApp', { mediaId });
      } else {
        // Use provided media ID
        mediaId = mediaIdOrPath;
        logToFile('Using cached sticker media ID', { mediaId });
      }

      // Send sticker message
      const sendResponse = await axios.post(
        `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/messages`,
        {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: to,
          type: 'sticker',
          sticker: {
            id: mediaId
          }
        },
        {
          headers: {
            'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
            'Content-Type': 'application/json',
          },
        }
      );

      logToFile('Sticker sent successfully', { response: sendResponse.data });
      return true;
    } catch (error) {
      logToFile('❌ Error sending sticker', {
        error: error.message,
        errorDetails: error.response?.data
      });
      return false;
    }
  }

  /**
   * Send an interactive button message via WhatsApp
   * @param {string} to - Recipient phone number
   * @param {Object} options - Button message options
   * @param {string} options.body - Message body text
   * @param {Array<{id: string, title: string}>} options.buttons - Array of buttons (max 3)
   * @param {{onMessageId?: function(string)}} [opts] - receives Meta's message id on success
   * @returns {Promise<boolean>}
   */
  static async sendInteractiveButtons(to, options, opts = {}) {
    try {
      const { body, buttons } = options;

      // WhatsApp allows max 3 buttons
      if (buttons.length > 3) {
        logToFile('⚠️ Too many buttons, WhatsApp allows max 3', { count: buttons.length });
        return false;
      }

      // Format buttons for WhatsApp API
      const formattedButtons = buttons.map(btn => ({
        type: 'reply',
        reply: {
          id: btn.id,
          // Code points, not UTF-16 units. `.substring(0, 20)` counts units, so
          // a title whose 20th code point is astral (an emoji, or any character
          // outside the BMP) is cut mid-surrogate — it passes locally and is
          // mangled or rejected at Meta. Meta counts code points.
          title: [...btn.title].slice(0, MAX_BUTTON_TITLE).join('')
        }
      }));

      const response = await axios.post(
        `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/messages`,
        {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: to,
          type: 'interactive',
          interactive: {
            type: 'button',
            body: {
              text: body
            },
            action: {
              buttons: formattedButtons
            }
          }
        },
        {
          headers: {
            'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
            'Content-Type': 'application/json',
          },
        }
      );

      logToFile('Interactive button message sent successfully', { response: response.data });
      WhatsAppService._reportMessageId(opts, response.data);
      return true;
    } catch (error) {
      logToFile('❌ Error sending interactive button message', {
        error: error.message,
        errorDetails: error.response?.data
      }, 'error');
      // Still a boolean for every caller. `onError` is the opt-in seam (as on sendMessage) for a caller
      // that must act on which refusal this was: the observe send flow retries, then falls back to text.
      WhatsAppService._reportSendError(opts, error);
      return false;
    }
  }

  /**
   * One link button (interactive cta_url): the body, and a button that opens `url`.
   * The button label is cut to 20 CODE POINTS (Meta's cap); the body to 1024.
   * @param {string} to
   * bd-gzfdu9: an optional `headerImage` (PNG Buffer) is uploaded to the Media API, as
   * sendImageBufferWithButtons does, and sent as the image header; a failed upload is a failed send
   * (false). Without it the payload is exactly as before.
   * @param {{body: string, buttonText: string, url: string, headerImage?: Buffer}} options
   * @returns {Promise<boolean>}
   */
  static async sendCtaUrl(to, options, opts = {}) {
    try {
      const { body, buttonText, url, headerImage } = options || {};
      if (!body || !buttonText || !/^https:\/\//.test(String(url || ''))) {
        logToFile('⚠️ cta_url message refused: body, button and an https url are required', {}, 'error');
        return false;
      }
      let header;
      if (Buffer.isBuffer(headerImage) && headerImage.length) {
        const formData = new FormData();
        formData.append('file', headerImage, { contentType: 'image/png', filename: 'image.png' });
        formData.append('messaging_product', 'whatsapp');
        const uploadResp = await axios.post(
          `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/media`,
          formData,
          { headers: { Authorization: `Bearer ${WHATSAPP_TOKEN}`, ...formData.getHeaders() }, timeout: 30000 },
        );
        header = { type: 'image', image: { id: uploadResp.data.id } };
      }
      const response = await axios.post(
        `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/messages`,
        {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to,
          type: 'interactive',
          interactive: {
            type: 'cta_url',
            ...(header ? { header } : {}),
            body: { text: [...body].slice(0, 1024).join('') },
            action: {
              name: 'cta_url',
              parameters: { display_text: [...buttonText].slice(0, MAX_BUTTON_TITLE).join(''), url },
            },
          },
        },
        { headers: { 'Authorization': `Bearer ${WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' } },
      );
      WhatsAppService._reportMessageId(opts, response.data);
      return true;
    } catch (error) {
      logToFile('❌ Error sending cta_url message', { error: error.message, errorDetails: error.response?.data }, 'error');
      return false;
    }
  }

  /**
   * FEAT-102 — send an image directly from an in-memory Buffer (no R2 round-trip).
   * Used by the /observe coach-card + FICO hero-report delivery (observe-send /
   * observe-coach-card / observe-teacher-report). Uploads the bytes to the Media
   * API, then sends by media id. Ported from the main bot.
   * @param {string} to
   * @param {Buffer} imageBuffer
   * @param {string} [caption]
   * @param {string} [mimeType]
   * @returns {Promise<boolean|object>}
   */
  static async sendImageFromBuffer(to, imageBuffer, caption = '', mimeType = 'image/png', opts = {}) {
    try {
      if (!imageBuffer || !imageBuffer.length) {
        logToFile('❌ sendImageFromBuffer: empty buffer', { to });
        return false;
      }
      const ext = mimeType.includes('jpeg') || mimeType.includes('jpg') ? 'jpg' : 'png';
      const formData = new FormData();
      formData.append('file', imageBuffer, { contentType: mimeType, filename: `image.${ext}` });
      formData.append('messaging_product', 'whatsapp');

      const uploadResp = await axios.post(
        `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/media`,
        formData,
        { headers: { Authorization: `Bearer ${WHATSAPP_TOKEN}`, ...formData.getHeaders() }, timeout: 30000 },
      );
      const mediaId = uploadResp.data.id;
      logToFile('Image buffer uploaded to WhatsApp', { mediaId, bytes: imageBuffer.length });
      return await WhatsAppService.sendImage(to, mediaId, caption, opts);
    } catch (error) {
      logToFile('❌ Error in sendImageFromBuffer', {
        error: error.message,
        errorDetails: error.response?.data,
      });
      WhatsAppService._reportSendError(opts, error);
      return false;
    }
  }

  /**
   * Interactive reply buttons whose HEADER is an in-memory image — one message
   * where a picture followed by a buttons question used to be two.
   *
   * The sibling of sendImageFromBuffer (same upload, by media id) and of
   * sendImageWithButtons, which takes a URL and so cannot carry a picture that
   * was rendered in memory (a child's quiz scorecard). Additive: no existing
   * sender changes. Returns a boolean like both, false on any failure, so the
   * caller can fall back to sending the picture and the buttons separately.
   *
   * @param {string} to
   * @param {Buffer} imageBuffer
   * @param {string} bodyText  ≤ 1024 code points (Meta refuses the whole message over it)
   * @param {Array<{id:string,title:string}>} buttons  1–3
   * @param {{mimeType?: string, onMessageId?: function(string)}} [opts]
   * @returns {Promise<boolean>}
   */
  static async sendImageBufferWithButtons(to, imageBuffer, bodyText, buttons, opts = {}) {
    try {
      if (!imageBuffer || !imageBuffer.length || !Array.isArray(buttons) || !buttons.length || buttons.length > 3) {
        logToFile('⚠️ sendImageBufferWithButtons: bad arguments', {
          hasImage: Boolean(imageBuffer && imageBuffer.length), count: buttons && buttons.length,
        });
        return false;
      }
      const mimeType = (opts && opts.mimeType) || 'image/png';
      const ext = mimeType.includes('jpeg') || mimeType.includes('jpg') ? 'jpg' : 'png';
      const formData = new FormData();
      formData.append('file', imageBuffer, { contentType: mimeType, filename: `image.${ext}` });
      formData.append('messaging_product', 'whatsapp');
      const uploadResp = await axios.post(
        `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/media`,
        formData,
        { headers: { Authorization: `Bearer ${WHATSAPP_TOKEN}`, ...formData.getHeaders() }, timeout: 30000 },
      );
      const mediaId = uploadResp.data.id;

      const response = await axios.post(
        `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/messages`,
        {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to,
          type: 'interactive',
          interactive: {
            type: 'button',
            header: { type: 'image', image: { id: mediaId } },
            body: { text: bodyText },
            action: {
              buttons: buttons.map((btn) => ({
                type: 'reply',
                reply: { id: btn.id, title: [...String(btn.title)].slice(0, MAX_BUTTON_TITLE).join('') },
              })),
            },
          },
        },
        { headers: { Authorization: `Bearer ${WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' } },
      );
      logToFile('✅ Image buffer with buttons sent', {
        response: response.data, mediaId, bytes: imageBuffer.length, buttonCount: buttons.length,
      });
      WhatsAppService._reportMessageId(opts, response.data);
      return true;
    } catch (error) {
      logToFile('❌ Error sending image buffer with buttons', {
        error: error.message, errorDetails: error.response?.data,
      }, 'error');
      return false;
    }
  }

  /**
   * Send image with interactive reply buttons (for vocabulary questions)
   * Word-level comprehension assessment
   * Fixed R2 private URL issue - now downloads from R2 first, uploads to WhatsApp
   * @param {string} to - Recipient phone number
   * @param {string} imageUrl - URL of image (R2 or public URL)
   * @param {string} bodyText - Question text (e.g., "Which picture shows 'tree'?")
   * @param {Array<{id: string, title: string}>} buttons - Array of buttons (max 3)
   * @returns {Promise<boolean>}
   */
  static async sendImageWithButtons(to, imageUrl, bodyText, buttons) {
    const path = require('path');
    const tempDir = path.join(__dirname, '../../temp');
    let tmp = null;

    try {
      // WhatsApp allows max 3 buttons
      if (buttons.length > 3) {
        logToFile('⚠️ Too many buttons for image message, WhatsApp allows max 3', { count: buttons.length });
        return false;
      }

      // Format buttons for WhatsApp API
      const formattedButtons = buttons.map(btn => ({
        type: 'reply',
        reply: {
          id: btn.id,
          title: btn.title.substring(0, 20) // WhatsApp button title max 20 chars
        }
      }));

      // Check if this is an R2 URL (private endpoint)
      // R2 URLs contain "r2.cloudflarestorage.com" - WhatsApp can't download from these
      // We need to download first, then upload to WhatsApp to get a media_id
      const isR2Url = imageUrl.includes('r2.cloudflarestorage.com');
      let imageHeader;

      if (isR2Url) {
        // Extract R2 key and download using credentials
        const key = extractKeyFromUrl(imageUrl);

        // Meta keeps an uploaded media id for 30 days, so the same picture sent
        // to a whole class does not need a download and an upload per child.
        // Cached for 25 days, keyed on the R2 key. Redis is a convenience, not
        // a dependency: any failure here falls through to the original path.
        const cachedId = await getCachedMediaId(key);
        if (cachedId) {
          logToFile('♻️ Reusing cached WhatsApp media id', { key, mediaId: cachedId });
          imageHeader = { id: cachedId };
        } else {
          logToFile('📥 Downloading image from R2 (private URL)', { imageUrl });
          const imageBuffer = await downloadFromR2(key);

          // Save to temp file — in a directory of its own (bd-c00np).
          tmp = privateTempPath(tempDir, `vocab_${Date.now()}.png`);
          const tempFilePath = tmp.filePath;
          fs.writeFileSync(tempFilePath, imageBuffer);

          logToFile('📤 Uploading image to WhatsApp Media API', { size: imageBuffer.length });

          // Upload to WhatsApp Media API
          const formData = new FormData();
          formData.append('file', fs.createReadStream(tempFilePath), {
            contentType: 'image/png',
            filename: 'vocabulary.png',
          });
          formData.append('messaging_product', 'whatsapp');

          const uploadResponse = await axios.post(
            `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/media`,
            formData,
            {
              headers: {
                'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
                ...formData.getHeaders(),
              },
            }
          );

          const mediaId = uploadResponse.data.id;
          logToFile('✅ Image uploaded to WhatsApp', { mediaId });

          removePrivateTemp(tmp);
          tmp = null;

          // Use media ID instead of link
          imageHeader = { id: mediaId };
          await cacheMediaId(key, mediaId);
        }
      } else {
        // Public URL - WhatsApp can download directly
        imageHeader = { link: imageUrl };
      }

      const payload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: to,
        type: 'interactive',
        interactive: {
          type: 'button',
          header: {
            type: 'image',
            image: imageHeader
          },
          body: { text: bodyText },
          action: {
            buttons: formattedButtons
          }
        }
      };

      const response = await axios.post(
        `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/messages`,
        payload,
        {
          headers: {
            'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
            'Content-Type': 'application/json',
          },
        }
      );

      logToFile('✅ Image with buttons sent successfully', {
        response: response.data,
        imageUrl,
        usedMediaId: isR2Url,
        buttonCount: buttons.length
      });
      return true;
    } catch (error) {
      logToFile('❌ Error sending image with buttons', {
        error: error.message,
        errorDetails: error.response?.data,
        imageUrl
      });
      return false;
    } finally {
      removePrivateTemp(tmp);
    }
  }

  /**
   * Interactive reply buttons with a VIDEO header (Meta: header.type='video').
   * Mirrors sendImageWithButtons: an R2 key/private URL is downloaded and
   * uploaded to the Media API for an id; a public URL is passed as a link.
   * Used for the once-per-teacher transcript-quiz offer that rides the intro
   * video. Returns false on any failure so the caller can fall back to plain
   * buttons — a teacher must never miss the offer because a video did not load.
   *
   * @param {string} to
   * @param {string} videoUrl   R2 key, R2 URL, or public https URL (mp4, ≤16 MB)
   * Also the coaching ask's how-to clip: the clip IS the ask's header, so the
   * two arrive as one message and the clip can never land after the question.
   *
   * @param {string} bodyText
   * @param {Array<{id:string,title:string}>} buttons  max 3
   * @param {{footer?: string, onMessageId?: function(string)}} [opts]
   *   `footer` — a label under the video (clipped to WhatsApp's 60 code points;
   *   absent, the payload has no footer, exactly as before). `onMessageId` —
   *   receives Meta's message id on success.
   * @returns {Promise<boolean>}
   */
  static async sendVideoWithButtons(to, videoUrl, bodyText, buttons, opts = {}) {
    const path = require('path');
    const tempDir = path.join(__dirname, '../../temp');
    let tmp = null;
    try {
      if (!videoUrl || !Array.isArray(buttons) || !buttons.length || buttons.length > 3) {
        logToFile('⚠️ sendVideoWithButtons: bad arguments', { hasVideo: Boolean(videoUrl), count: buttons?.length });
        return false;
      }
      const formattedButtons = buttons.map((btn) => ({
        type: 'reply',
        reply: { id: btn.id, title: [...String(btn.title)].slice(0, 20).join('') },
      }));

      const isPublic = /^https?:\/\//i.test(videoUrl) && !videoUrl.includes('r2.cloudflarestorage.com');
      let videoHeader;
      if (isPublic) {
        videoHeader = { link: videoUrl };
      } else {
        const key = extractKeyFromUrl(videoUrl);
        const buffer = await downloadFromR2(key);
        tmp = privateTempPath(tempDir, `hdr_${Date.now()}.mp4`); // bd-c00np: own directory
        const tempFilePath = tmp.filePath;
        fs.writeFileSync(tempFilePath, buffer);
        const formData = new FormData();
        formData.append('file', fs.createReadStream(tempFilePath), { contentType: 'video/mp4', filename: 'intro.mp4' });
        formData.append('messaging_product', 'whatsapp');
        const uploadResponse = await axios.post(
          `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/media`, formData,
          { headers: { Authorization: `Bearer ${WHATSAPP_TOKEN}`, ...formData.getHeaders() } },
        );
        removePrivateTemp(tmp);
        tmp = null;
        videoHeader = { id: uploadResponse.data.id };
      }

      const payload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'interactive',
        interactive: {
          type: 'button',
          header: { type: 'video', video: videoHeader },
          body: { text: bodyText },
          action: { buttons: formattedButtons },
        },
      };
      const footer = opts && opts.footer ? String(opts.footer).trim() : '';
      if (footer) {
        // Meta refuses the WHOLE message over 60 code points, so it is clipped
        // here rather than lost at the Graph API (language-protocol §3).
        payload.interactive.footer = { text: [...footer].slice(0, MAX_FOOTER).join('') };
      }
      const response = await axios.post(
        `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/messages`, payload,
        { headers: { Authorization: `Bearer ${WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' } },
      );
      logToFile('✅ Video with buttons sent', { response: response.data, buttonCount: buttons.length, usedMediaId: !isPublic });
      WhatsAppService._reportMessageId(opts, response.data);
      return true;
    } catch (error) {
      logToFile('❌ Error sending video with buttons', {
        error: error.message, errorDetails: error.response?.data, videoUrl,
      }, 'error');
      return false;
    } finally {
      removePrivateTemp(tmp);
    }
  }

  /**
   * Send interactive list message (used for Reading Assessment)
   * Supports WhatsApp Interactive Lists with sections and rows
   * @param {string} to - WhatsApp phone number (with country code)
   * @param {object} listData - List configuration object
   * @param {{onMessageId?: function(string)}} [opts] - receives Meta's message id on success
   * @returns {Promise<boolean>} Success status
   */
  static async sendInteractiveMessage(to, listData, opts = {}) {
    try {
      // Extract from nested structure (reading-assessment.service.js passes action.sections)
      const { header, body, footer, action } = listData;
      const { button, sections } = action || {};

      // Validate sections (WhatsApp allows max 10 sections, max 10 total rows)
      if (!sections || sections.length === 0) {
        logToFile('⚠️ No sections provided for interactive list', { listData });
        return false;
      }

      if (sections.length > 10) {
        logToFile('⚠️ Too many sections, WhatsApp allows max 10', { count: sections.length });
        return false;
      }

      // Count total rows across all sections
      const totalRows = sections.reduce((sum, section) => sum + (section.rows?.length || 0), 0);
      if (totalRows > 10) {
        logToFile('⚠️ Too many rows, WhatsApp allows max 10 total', { count: totalRows });
        return false;
      }

      const payload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: to,
        type: 'interactive',
        interactive: {
          type: 'list',
          body: {
            text: body.text || body // Support both {text: '...'} and direct string
          },
          action: {
            button: button || 'Options',
            sections: sections
          }
        }
      };

      // Add optional header and footer
      if (header) {
        payload.interactive.header = {
          type: header.type || 'text',
          text: header.text || header // Support both {type: 'text', text: '...'} and direct string
        };
      }

      if (footer) {
        payload.interactive.footer = {
          text: footer.text || footer // Support both {text: '...'} and direct string
        };
      }

      const response = await axios.post(
        `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/messages`,
        payload,
        {
          headers: {
            'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
            'Content-Type': 'application/json',
          },
        }
      );

      logToFile('✅ Interactive list message sent successfully', { response: response.data });
      WhatsAppService._reportMessageId(opts, response.data);
      return true;
    } catch (error) {
      logToFile('❌ Error sending interactive list message', {
        error: error.message,
        errorDetails: error.response?.data
      }, 'error');
      // Still a boolean for every caller. `onError` is the opt-in seam (as on sendMessage) for a caller
      // that must act on which refusal this was: the observe send flow retries, then falls back to text.
      WhatsAppService._reportSendError(opts, error);
      return false;
    }
  }

  /**
   * Send a WhatsApp Flow
   * @param {string} to - Recipient phone number
   * @param {object} flowData - Flow configuration
   * @param {string} flowData.flowId - Flow ID (e.g., '819028084215847')
   * @param {string} flowData.header - Header text
   * @param {string} flowData.body - Body text
   * @param {string} flowData.footer - Footer text (optional)
   * @param {string} flowData.buttonText - CTA button text (default: 'Start')
   * @param {string} flowData.screen - Initial screen to navigate to (default: 'READING_ASSESSMENT')
   * @param {string} flowData.flowToken - Custom flow token for data endpoint (optional, auto-generated if not provided)
   * @returns {Promise<boolean>} Success status
   */
  static async sendFlow(to, flowData) {
    try {
      const {
        flowId, header, headerImage, headerDocument, body, footer, buttonText = 'Start',
        screen, flowToken, screenData, navigateData,
      } = flowData;
      // Two live callers (video-quiz-share, video-quiz-sender) shipped on the
      // older `navigateData` name; `screenData` stays the primary name so a
      // caller reading this signature has one obvious choice, but the alias
      // keeps those two working without a call-site rename that would leave
      // the next caller free to make the same mistake.
      const resolvedScreenData = screenData ?? navigateData;

      if (!flowId) {
        logToFile('❌ Flow ID is required', { flowData });
        return false;
      }

      // Determine flow action mode:
      // - If screen is specified: use 'navigate' with flow_action_payload.screen (static flows)
      // - If no screen but flowToken exists: use 'data_exchange' (endpoint-based flows with data_api_version 3.0+)
      const useDataExchange = !screen && flowToken;
      const flowAction = useDataExchange ? 'data_exchange' : 'navigate';

      const parameters = {
        flow_message_version: '3',
        flow_token: flowToken || `flow_${Date.now()}`,
        flow_id: flowId,
        flow_cta: buttonText,
        flow_action: flowAction
      };

      // Only add flow_action_payload with screen for navigate mode
      if (!useDataExchange) {
        parameters.flow_action_payload = {
          screen: screen || 'READING_ASSESSMENT' // Default for backward compatibility
        };
        // A screen that DECLARES data needs it supplied when we open straight
        // onto it — navigate mode has no endpoint round-trip to fill it in.
        if (resolvedScreenData && Object.keys(resolvedScreenData).length) {
          parameters.flow_action_payload.data = resolvedScreenData;
        }
      }

      const payload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: to,
        type: 'interactive',
        interactive: {
          type: 'flow',
          // An interactive Flow message may carry an IMAGE header. A quiz
          // question drawn as a picture (a card or a figure) rides here, so the
          // picture and the checkboxes arrive as one message instead of two.
          // Text still wins when both are given — no caller passes both today.
          //
          // A DOCUMENT header carries a paper and its Edit button as one message
          // (accepted and rendered by the Cloud API on a Flow message, measured on
          // the sandbox WABA 30 Sep 2026). A document header has no caption of its
          // own; the body says what the document is.
          header: header
            ? { type: 'text', text: header }
            : (headerImage
              ? { type: 'image', image: { link: headerImage } }
              : (headerDocument && headerDocument.link
                ? { type: 'document', document: { link: headerDocument.link, filename: headerDocument.filename } }
                : undefined)),
          body: { text: body },
          footer: footer ? { text: footer } : undefined,
          action: {
            name: 'flow',
            parameters: parameters
          }
        }
      };

      // Remove undefined fields
      if (!payload.interactive.header) delete payload.interactive.header;
      if (!payload.interactive.footer) delete payload.interactive.footer;

      logToFile('📤 Sending WhatsApp Flow', {
        to,
        flowId,
        header,
        body,
        hasCustomFlowToken: !!flowToken
      });

      const response = await axios.post(
        `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/messages`,
        payload,
        {
          headers: {
            'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
            'Content-Type': 'application/json',
          },
        }
      );

      logToFile('✅ WhatsApp Flow sent successfully', {
        response: response.data,
        flowId
      });

      return true;
    } catch (error) {
      // ERROR, not info: a refused teacher-facing message is an outage from her
      // side, and at info level nothing watching the error stream sees it.
      logError('❌ Error sending WhatsApp Flow', {
        error: error.message,
        errorDetails: error.response?.data,
        flowId: flowData?.flowId,
        to,
      });
      return false;
    }
  }

  /**
   * Send language selection interactive list
   * Allows users to choose their preferred language via /language command
   *
   * @param {string} to - Recipient phone number
   * @param {string} currentLanguage - User's current language for bilingual header
   * @returns {Promise<boolean>}
   */
  static async sendLanguageSelectionList(to, currentLanguage = 'en') {
    try {
      logToFile('Sending language selection list', { to, currentLanguage });

      const response = await fetch(
        `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/messages`,
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: to,
            type: 'interactive',
            interactive: {
              type: 'list',
              // Chrome comes from the catalog, and stays deliberately BILINGUAL:
              // this is the screen a teacher reaches when the current language is
              // the wrong one, so rendering it only in the language she is trying
              // to leave is how a picker becomes unusable. The footer was
              // English-only, which is the part that was simply a bug.
              header: {
                type: 'text',
                text: resolveUx('languagePickerHeader', { language: currentLanguage })
              },
              body: {
                text: resolveUx('languagePickerBody', { language: currentLanguage })
              },
              footer: {
                text: resolveUx('languagePickerFooter', { language: currentLanguage })
              },
              action: {
                button: resolveUx('languagePickerButton', { language: currentLanguage }),
                sections: [
                  {
                    title: resolveUx('languagePickerSectionTitle', { language: currentLanguage }),
                    // Built from the language registry so this list and the
                    // /settings dropdown cannot drift apart. It used to be ten
                    // hardcoded rows — eight of them languages ICT does not
                    // serve, plus an "Auto-detect" row that switched OFF the
                    // lock protecting the teacher's choice, which is how a
                    // coaching recording could silently re-language her.
                    rows: getOfferedLanguages().map((lang) => ({
                      id: `lang_${lang.code}`,
                      title: lang.languageTitle,
                      description: lang.languageDescription,
                    })),
                  }
                ]
              }
            }
          }),
        }
      );

      const data = await response.json();
      if (!response.ok) {
        // level: 'error', not the default info. A rejected send means the teacher
        // received NOTHING — she typed /language and the bot went silent — and at
        // info level that never reaches error monitoring. This exact failure ran
        // seven times on staging before a human noticed by testing by hand.
        logToFile('❌ Error sending language selection list', { error: data }, 'error');
        return false;
      }

      logToFile('✅ Language selection list sent successfully', { messageId: data.messages?.[0]?.id });
      return true;
    } catch (error) {
      logToFile('❌ Error sending language selection list', {
        error: error.message
      }, 'error');
      return false;
    }
  }

  /**
   * Build style carousel payload for video style selection
   * Issue #35: Video Style Selection via WhatsApp Carousel
   * @param {string} to - Recipient phone number
   * @returns {Object} WhatsApp template message payload
   */
  static buildStyleCarouselPayload(to) {
    const assetsBase = process.env.ASSETS_BASE_URL || '';
    // Issue #35: Style sample images stored in template (uploaded via Meta Business Suite)
    // The template uses pre-uploaded images, we just need to provide button payloads
    return {
      messaging_product: 'whatsapp',
      to: to,
      type: 'template',
      template: {
        name: 'video_style_selection',
        language: { code: 'en' },
        components: [
          {
            type: 'CAROUSEL',
            cards: [
              // Card 1: Photorealistic
              {
                card_index: 0,
                components: [
                  {
                    type: 'HEADER',
                    parameters: [{ type: 'image', image: { link: `${assetsBase}/carousel/style_photorealistic.png` } }]
                  },
                  {
                    type: 'BUTTON',
                    sub_type: 'QUICK_REPLY',
                    index: 0,
                    parameters: [{ type: 'payload', payload: 'style_photorealistic' }]
                  }
                ]
              },
              // Card 2: Infographic
              {
                card_index: 1,
                components: [
                  {
                    type: 'HEADER',
                    parameters: [{ type: 'image', image: { link: `${assetsBase}/carousel/style_infographic.png` } }]
                  },
                  {
                    type: 'BUTTON',
                    sub_type: 'QUICK_REPLY',
                    index: 0,
                    parameters: [{ type: 'payload', payload: 'style_infographic' }]
                  }
                ]
              },
              // Card 3: Cartoon
              {
                card_index: 2,
                components: [
                  {
                    type: 'HEADER',
                    parameters: [{ type: 'image', image: { link: `${assetsBase}/carousel/style_cartoon.png` } }]
                  },
                  {
                    type: 'BUTTON',
                    sub_type: 'QUICK_REPLY',
                    index: 0,
                    parameters: [{ type: 'payload', payload: 'style_cartoon' }]
                  }
                ]
              },
              // Card 4: Sketch
              {
                card_index: 3,
                components: [
                  {
                    type: 'HEADER',
                    parameters: [{ type: 'image', image: { link: `${assetsBase}/carousel/style_sketch.png` } }]
                  },
                  {
                    type: 'BUTTON',
                    sub_type: 'QUICK_REPLY',
                    index: 0,
                    parameters: [{ type: 'payload', payload: 'style_sketch' }]
                  }
                ]
              }
            ]
          }
        ]
      }
    };
  }

  /**
   * Send style selection carousel for video generation
   * Issue #35: Video Style Selection via WhatsApp Carousel
   * Falls back to interactive list if carousel template fails
   * @param {string} to - Recipient phone number
   * @returns {Promise<boolean>}
   */
  static async sendStyleCarousel(to) {
    try {
      const payload = this.buildStyleCarouselPayload(to);

      logToFile('Attempting to send style carousel template', {
        to,
        templateName: 'video_style_selection'
      });

      const response = await fetch(
        `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/messages`,
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        logToFile('❌ Style carousel template FAILED - using fallback list', {
          to,
          errorCode: data.error?.code,
          errorMessage: data.error?.message,
          errorDetails: data.error?.error_data?.details
        });

        // Fallback to interactive list (no images, but always works)
        return await this.sendStyleListFallback(to);
      }

      logToFile('✅ Style carousel sent successfully', {
        to,
        messageId: data.messages?.[0]?.id
      });
      return true;
    } catch (error) {
      logToFile('❌ Style carousel exception - using fallback list', {
        to,
        error: error.message,
        stack: error.stack
      });

      // Fallback to interactive list on any exception
      return await this.sendStyleListFallback(to);
    }
  }

  /**
   * Fallback: Send style selection as interactive list (no images)
   * Used when carousel template fails (template not approved, rate limited, etc.)
   * Issue #35: Fallback for carousel template failures
   * @param {string} to - Recipient phone number
   * @returns {Promise<boolean>}
   */
  static async sendStyleListFallback(to) {
    try {
      logToFile('Sending style selection via interactive list fallback', { to });

      const payload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: to,
        type: 'interactive',
        interactive: {
          type: 'list',
          header: {
            type: 'text',
            text: '🎨 Choose Video Style'
          },
          body: {
            text: 'Select a visual style for your educational video. Each style creates a different look and feel.'
          },
          footer: {
            text: 'Tap to see options'
          },
          action: {
            button: 'View Styles',
            sections: [
              {
                title: 'Video Styles',
                rows: [
                  {
                    id: 'style_photorealistic',
                    title: 'Photorealistic',
                    description: 'Camera-quality, HDR, 8K realistic images'
                  },
                  {
                    id: 'style_infographic',
                    title: 'Infographic',
                    description: 'TED-Ed/Kurzgesagt flat vector style'
                  },
                  {
                    id: 'style_cartoon',
                    title: 'Cartoon',
                    description: 'Pixar-inspired animated characters'
                  },
                  {
                    id: 'style_sketch',
                    title: 'Sketch',
                    description: 'Whiteboard hand-drawn style'
                  }
                ]
              }
            ]
          }
        }
      };

      const response = await fetch(
        `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/messages`,
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        logToFile('❌ Style list fallback also FAILED', {
          to,
          errorCode: data.error?.code,
          errorMessage: data.error?.message
        });
        return false;
      }

      logToFile('✅ Style list fallback sent successfully', {
        to,
        messageId: data.messages?.[0]?.id
      });
      return true;
    } catch (error) {
      logToFile('❌ Style list fallback exception', {
        to,
        error: error.message
      });
      return false;
    }
  }

  // ============================================================================
  // Feature Menu Carousel Methods
  // ============================================================================

  /**
   * Feature video header handles from Resumable Upload API
   * These are used when SENDING the carousel template
   * Uploaded via: STAGING=true node scripts/templates/upload-menu-videos.js
   */
  static FEATURE_VIDEO_HANDLES = {
    lesson_plan: '4:bGVzc29uX3BsYW5fZmVhdHVyZV92Nl8yLjV4Lm1wNA==:dmlkZW8vbXA0:ARav8vOKJTl5fnsg-nyyevkOuJ6IUNuVnBK7dpP7ovG1JQLDtdoLbCUKPR19cCvnTiG_MMS32k59APiBaDeOMHtZaARSn3A1mVPS1O3vaGQRxw:e:1767013579:2002410153890842:100089382537557:ARZS6wFbgGvGa7H0wsg',
    coaching: '4:Y29hY2hpbmdfZmVhdHVyZV92aWRlby5tcDQ=:dmlkZW8vbXA0:ARYspNEUJd49DiAZgZuDbHWKHzFjMpYafHMMrYoUDLTdt-xSXHo9wMZxuPZLyJW1ADiofQ-Z5mL7WC-j-unLohNTLj1X0XvO2-nVIycdtQDTjQ:e:1767013583:2002410153890842:100089382537557:ARZtLT_ZnRdQFfjPmKw',
    reading: '4:cmVhZGluZ19mZWF0dXJlX3ZpZGVvXzIuNXgubXA0:dmlkZW8vbXA0:ARZ3vuitHyzNqImAOjoyY07n_JtcAmVFF0iK_q082zoFg3Z0Id9bxI40Dt0z2cUDVMqKKLkpzGonh2vkQkRBGK4fZqrrVNSn7DW4ctDuzhnUQg:e:1767013588:2002410153890842:100089382537557:ARatYbIdUUYco3hSeoU'
  };

  /**
   * Build feature menu carousel payload
   * Follows same pattern as buildStyleCarouselPayload - includes HEADER params
   * @param {string} to - Recipient phone number
   * @returns {Object} WhatsApp template message payload
   */
  static buildFeatureMenuCarouselPayload(to) {
    // v3: 4 cards - Lesson Plans, Video Generation, Coaching, Reading.
    // Video previews require an ASSET_BASE_URL (or legacy ASSETS_BASE_URL).
    // If neither is configured, the carousel still ships but with the video
    // preview URLs deliberately empty — Meta rejects the send rather than
    // letting a broken example-host URL go out.
    if (!ASSETS_BASE_URL) {
      logToFile('⚠️ ASSET_BASE_URL not configured — feature menu carousel videos will be empty', { to });
    }
    return {
      messaging_product: 'whatsapp',
      to: to,
      type: 'template',
      template: {
        name: 'feature_menu_carousel_v3',
        language: { code: 'en' },
        components: [
          {
            type: 'CAROUSEL',
            cards: [
              // Card 1: Lesson Plans
              {
                card_index: 0,
                components: [
                  {
                    type: 'HEADER',
                    parameters: [{ type: 'video', video: { link: `${ASSETS_BASE_URL}/videos/lesson-plans.mp4` } }]
                  },
                  {
                    type: 'BUTTON',
                    sub_type: 'QUICK_REPLY',
                    index: 0,
                    parameters: [{ type: 'payload', payload: 'menu_lesson_plan' }]
                  }
                ]
              },
              // Card 2: Video Generation
              {
                card_index: 1,
                components: [
                  {
                    type: 'HEADER',
                    parameters: [{ type: 'video', video: { link: `${ASSETS_BASE_URL}/videos/video-generation-v2.mp4` } }]
                  },
                  {
                    type: 'BUTTON',
                    sub_type: 'QUICK_REPLY',
                    index: 0,
                    parameters: [{ type: 'payload', payload: 'menu_video' }]
                  }
                ]
              },
              // Card 3: Classroom Coaching
              {
                card_index: 2,
                components: [
                  {
                    type: 'HEADER',
                    parameters: [{ type: 'video', video: { link: `${ASSETS_BASE_URL}/videos/classroom-coaching.mp4` } }]
                  },
                  {
                    type: 'BUTTON',
                    sub_type: 'QUICK_REPLY',
                    index: 0,
                    parameters: [{ type: 'payload', payload: 'menu_coaching' }]
                  }
                ]
              },
              // Card 4: Reading Assessment
              {
                card_index: 3,
                components: [
                  {
                    type: 'HEADER',
                    parameters: [{ type: 'video', video: { link: `${ASSETS_BASE_URL}/videos/reading-assessment.mp4` } }]
                  },
                  {
                    type: 'BUTTON',
                    sub_type: 'QUICK_REPLY',
                    index: 0,
                    parameters: [{ type: 'payload', payload: 'menu_reading' }]
                  }
                ]
              }
            ]
          }
        ]
      }
    };
  }

  /**
   * Send feature menu carousel
   * @param {string} to - Recipient phone number
   * @returns {Promise<boolean>}
   */
  /**
   * Send the feature menu.
   *
   * bd-2507 — this used to POST the Meta template `feature_menu_carousel_v3`
   * and only fall back to the interactive list when that failed. The template
   * is APPROVED, so the template WAS the menu, and the list was effectively
   * dead code. That made bd-2504 — Training first, Reading Assessment and AI
   * Video Generation removed — invisible: it edited the fallback while every
   * teacher kept seeing the old four cards.
   *
   * Now it goes straight to the list. Three reasons, in order of weight:
   *
   *   1. The list is defined in code, so the menu can be changed in a PR. The
   *      template needs a Meta review round-trip, which is the wrong cost for
   *      the surface that changes most often.
   *   2. The template is categorised MARKETING — subject to delivery limits and
   *      suppressed outright for teachers who opted out of marketing. An
   *      interactive list is not.
   *   3. One surface instead of two that silently disagree.
   *
   * The template is left registered and untouched. An unused approved template
   * costs nothing, and deleting it is a separate decision.
   *
   * Note this only covers IN-SESSION sends. A menu pushed outside the 24-hour
   * window still requires a template — that path is bd-2506 and is unchanged.
   *
   * @returns {Promise<boolean>} true if the menu was delivered
   */
  static async sendFeatureMenuCarousel(to, user = null, language = undefined, gates = undefined) {
    return await this.sendFeatureMenuListFallback(to, user, language, gates);
  }

  /**
   * Row 122 — the rows are chosen by role. DC ("coach ME") and HITL ("I
   * observed SOMEONE") are role-shaped and the menu used to say so nowhere, so
   * a principal tapped Classroom Coaching and got the observe binding list.
   *
   * `user` is optional: omitted, featureMenuRows falls back to the DC-only
   * default, so no caller can accidentally cost a teacher her menu.
   *
   * `language` is the teacher's resolved preference. Before it existed, every
   * string here was an English literal and the builder had no language argument
   * to give its rows: 9,205 sends in nine days, 1,060 of them logged as `ur`,
   * all 9,205 delivered in English to a cohort that is 99.0% Urdu. Omitted, it
   * falls back to `user.preferred_language` and then to the floor, so a caller
   * that forgets it still serves her own language rather than English.
   */
  static async sendFeatureMenuListFallback(to, user = null, language = undefined, gates = undefined) {
    try {
      const lang = clampLanguage(language || user?.preferred_language);
      logToFile('Sending feature menu list fallback', { to, language: lang });

      // Presence-based gating: a row appears only when the feature behind it can
      // actually START. `gates` is passed by sendMenu, which also resolves the
      // one gate that lives in the database; without it we fall back to the
      // env-only floor, which can only ever show FEWER rows.
      const rows = featureMenuRows(user, gates || envMenuGates()).map((row) => ({
        id: row.id, // never translated — the reply router matches on this
        title: resolveUx(row.titleKey, { language: lang }),
        description: resolveUx(row.descriptionKey, { language: lang }),
      }));

      // WhatsApp's hard cap is 10 rows TOTAL across all sections, and it
      // rejects the whole message — the teacher receives nothing. The builder
      // is role-aware, so it is exactly the thing that grows to 11 rows one
      // day. Refuse loudly here rather than let Meta refuse silently.
      if (rows.length > MAX_LIST_ROWS) {
        logToFile('❌ Feature menu refused — too many rows for a WhatsApp list', {
          to,
          rows: rows.length,
          max: MAX_LIST_ROWS,
          ids: rows.map((r) => r.id),
        }, 'error');
        return false;
      }

      const payload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: to,
        type: 'interactive',
        interactive: {
          type: 'list',
          header: {
            type: 'text',
            text: resolveUx('menuHeader', { language: lang })
          },
          body: {
            // Names no features on purpose. The old body listed the inventory
            // and became the place the inventory went stale — it advertised
            // reading assessment for weeks after the row was removed, and
            // while the feature could not start at all. The rows are the
            // inventory.
            text: resolveUx('menuBody', { language: lang })
          },
          footer: {
            text: resolveUx('menuFooter', { language: lang })
          },
          action: {
            button: resolveUx('menuButton', { language: lang }),
            sections: [
              {
                title: resolveUx('menuSectionTitle', { language: lang }),
                rows,
              }
            ]
          }
        }
      };

      const response = await fetch(
        `${GRAPH_API_BASE}/${PHONE_NUMBER_ID}/messages`,
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload)
        }
      );

      const data = await response.json();

      if (!response.ok) {
        // error, not the default info: a rejected send means the teacher
        // received NOTHING — she typed /menu and the bot went silent — and at
        // info level that never reaches error monitoring.
        logToFile('❌ Feature menu list fallback failed', {
          to,
          error: data.error?.message || 'Unknown error',
          errorCode: data.error?.code,
          errorDetails: JSON.stringify(data.error),
          status: response.status
        }, 'error');
        return false;
      }

      logToFile('✅ Feature menu list fallback sent', {
        to,
        messageId: data.messages?.[0]?.id
      });
      return true;
    } catch (error) {
      logToFile('❌ Feature menu list fallback exception', {
        to,
        error: error.message
      });
      return false;
    }
  }
}

module.exports = WhatsAppService;
module.exports.buildStyleCarouselPayload = WhatsAppService.buildStyleCarouselPayload;
module.exports.sendStyleCarousel = WhatsAppService.sendStyleCarousel;
module.exports.sendStyleListFallback = WhatsAppService.sendStyleListFallback;
module.exports.sendFeatureMenuCarousel = WhatsAppService.sendFeatureMenuCarousel;
module.exports.sendFeatureMenuListFallback = WhatsAppService.sendFeatureMenuListFallback;
