'use strict';

/**
 * bd-quza0g — addressing a WhatsApp user whose phone number Meta withholds (port of the main bot's BUG-182 Layer 1,
 * bd-vho1c / bd-x28lr.1, whatsapp-ai-bot shared/utils/wa-recipient.js).
 *
 * A user who has adopted a WhatsApp username can reach the bot identified only by a business-scoped user id (BSUID):
 * the inbound webhook carries `messages[].from_user_id` and OMITS `from` and `wa_id`, and a reply must be addressed
 * with `recipient`, never `to`. Sending `to` anyway returns `(#100) The parameter to is required`.
 *
 * The validator hands the id on as `from`, so it reaches the send layer as a bare string through every call site.
 * One predicate at the boundary (the two paced transports in whatsapp.service.js) covers every one of them.
 *
 * The predicate follows Meta's documented format: ISO 3166 alpha-2 country code, ".", optional "ENT.", then 1–128
 * alphanumerics (KE.1612900526900332, US.ENT.11815799212886844830). A stray leading "+" on an id is dropped. A phone
 * number payload, a payload with no `to` (read receipt, typing indicator) and a value that is neither a phone nor a
 * documented id are returned as the very same object: Meta answers them exactly as it did before this module.
 */

const { logEvent } = require('./structured-logger');

/** An optional "+", then 6–20 digits. */
const PHONE_RE = /^\+?\d{6,20}$/;
/** Meta's documented BSUID shape. */
const BSUID_RE = /^[A-Z]{2}\.(?:ENT\.)?[A-Za-z0-9]{1,128}$/;

/** Trim, and drop a single leading "+" when what follows is an id. Null when the input is not a usable string. */
function normaliseCandidate(id) {
  if (typeof id !== 'string') return null;
  const trimmed = id.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('+') && BSUID_RE.test(trimmed.slice(1))) return trimmed.slice(1);
  return trimmed;
}

/** True only for a value in Meta's documented BSUID format (a stray leading "+" tolerated). */
function isBusinessScopedUserId(id) {
  const candidate = normaliseCandidate(id);
  return candidate !== null && BSUID_RE.test(candidate);
}

/**
 * Rewrite a Cloud API message payload so an id recipient travels in `recipient`. Never throws.
 * @param {object} payload
 * @returns {object} the same object, or a copy with `to` replaced by `recipient`
 */
function applyRecipientAddressing(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return payload;
  if (!('to' in payload)) return payload;
  const candidate = normaliseCandidate(payload.to);
  if (candidate === null || PHONE_RE.test(candidate)) return payload;
  if (!BSUID_RE.test(candidate)) {
    try {
      logEvent('whatsapp.recipient.invalid', { length: candidate.length, type: payload.type });
    } catch (_) {
      // Reporting must never cost a send.
    }
    return payload;
  }
  const { to, ...rest } = payload;
  return { ...rest, recipient_type: rest.recipient_type || 'individual', recipient: candidate };
}

module.exports = { isBusinessScopedUserId, applyRecipientAddressing };
