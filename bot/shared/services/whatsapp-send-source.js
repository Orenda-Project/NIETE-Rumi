'use strict';
/**
 * Which feature sent a WhatsApp message (bd-m7vbno).
 *
 * Every /messages POST through whatsapp.service.js's paced transports logs one `whatsapp.send` line with `source`:
 *   - an explicit name the caller passes (sendMessage opts.source), else
 *   - the name of the scope the send runs in:  withSource('practice_door', () => ...), else
 *   - 'unknown', so no existing caller has to change.
 * Only a short feature name is kept (a letter, then letters, digits, _ . : -, at most 64): anything that looks like a
 * phone, a person's name or free text falls back. The recipient is logged as the pacer's hash, never the number.
 */
const { AsyncLocalStorage } = require('async_hooks');
const { logToFile } = require('../utils/logger');

const UNKNOWN = 'unknown';
const NAME = /^[a-z][a-z0-9_.:-]{0,63}$/i;
const store = new AsyncLocalStorage();

const clean = (name) => (typeof name === 'string' && NAME.test(name) ? name : null);

function sourceOf(explicit) {
  return clean(explicit) || store.getStore() || UNKNOWN;
}

function withSource(source, fn) {
  const name = clean(source);
  return name ? store.run(name, fn) : fn();
}

/** One line per send the transports made (or the pacer refused locally); `to` is logged only as its hash. Never throws. */
function logSend({ source, kind, to, ok, status, messageId, local }) {
  try {
    const toHash = require('./whatsapp-send-pacer').toHash(to);
    const data = { event: 'whatsapp.send', source: sourceOf(source), kind: kind || UNKNOWN, toHash, ok: Boolean(ok), status: status == null ? null : status };
    if (messageId) data.messageId = messageId;
    if (local) data.paced = local;
    logToFile('whatsapp.send', data, ok ? 'info' : 'warn');
  } catch (_) { /* a log line never breaks a send */ }
}

module.exports = { UNKNOWN, sourceOf, withSource, logSend };
