'use strict';
/**
 * An inbound message with no identity the bot can answer.
 *
 * A WhatsApp user who has adopted a username can write with no phone: Meta omits `messages[0].from` and
 * `contacts[0].wa_id` and sets only the business-scoped user id (`from_user_id`). Since bd-quza0g that id IS the
 * sender (utils/validators.js): the account is keyed by it and replies go to it (utils/wa-recipient.js), as on the
 * main bot since BUG-182. This door is left for a webhook carrying neither, which nothing can reply to.
 *
 * Before ec8063d844 such a webhook ran on with `from` undefined: the lookup missed, the create tried a row with a null
 * phone (Postgres 23502), the catch logged "database unreachable" while the database was up, and the turn crashed.
 * Now it stops here with one log line naming the real state.
 */

const { logToFile } = require('../utils/logger');

/**
 * What a failed getOrCreateUser actually means, for the log line. Only an error with no known code is an outage.
 * @param {Error|object} err
 * @returns {string}
 */
function describeLookupFailure(err) {
  const code = err && err.code;
  if (code === 'NO_PHONE') return 'no phone number in the webhook and no business-scoped id — no account can be matched';
  if (code === '23502') return 'user create refused: a not-null column was empty (no phone number?)';
  if (code === '23505') return 'user create refused: unique-key clash (the row exists but the lookup missed it)';
  return 'database unreachable, account state unknown';
}

/**
 * The webhook's door for a message with no sender at all.
 * @param {{ from?: string, fromUserId?: string|null, messageType?: string }} inbound
 * @returns {Promise<boolean>} true when the message had no sender and has been handled here (the caller stops)
 */
async function handlePhonelessInbound({ from, fromUserId, messageType } = {}) {
  if (from || fromUserId) return false;
  logToFile(`⚠️ Inbound with ${describeLookupFailure({ code: 'NO_PHONE' })}`, { type: messageType || null, reply: 'none (no sender)' });
  return true;
}

module.exports = { handlePhonelessInbound, describeLookupFailure };
