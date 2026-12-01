'use strict';
/**
 * A document for a teacher, sent only while her 24-hour window is open (bd-t9mxp.1).
 *
 * WHY. Meta ACCEPTS a free-form document outside the window and refuses it afterwards, on
 * the status webhook, with 131047. sendDocument therefore answers true and the caller files
 * the document as delivered. Queue #457 (prod, 23-30 Nov): 453 of 1,782 documents refused —
 * 417 quiz hand-out sheets and 37 attendance registers. A send-time check cannot catch an
 * asynchronous refusal, so the check comes FIRST: the same one quiz invites and observe
 * reports use (QuizDeliveryService._hasOpenMessageWindow — the 131047 cache, then
 * chat_sessions against config/meta-messaging-window.js).
 *
 * CLOSED → the tap-to-get template (the observe report pattern): an approved UTILITY template,
 * one body variable (what is ready) and one QUICK_REPLY whose payload is `doc_ready_<kind>_<ref>`.
 * Her tap opens the window, and doc-ready-tap.js re-runs that delivery, which now goes free-form.
 *
 * BUILT SWITCHED OFF. `app_settings.document_ready_window_template` names the template (drafts:
 * infrastructure/templates/drafts/document_ready_v1_*.json, not submitted). Absent, not a template
 * name, or unreadable = off: a closed window then sends NOTHING and answers `window_closed` —
 * never a doomed send reported as delivered. Read at most every 30 s; a failed read is not cached.
 *
 * NOTHING HERE THROWS, except what `sendFree` itself throws (the caller's own send, passed through).
 */

const supabase = require('../config/supabase');
const { logToFile } = require('../utils/logger');
const { logEvent } = require('../utils/structured-logger');

const SETTING = 'document_ready_window_template';
const PAYLOAD_PREFIX = 'doc_ready_';
const TTL_MS = 30 * 1000;
/** Meta template names: lowercase letters, digits and underscores. */
const NAME_RE = /^[a-z0-9_]{1,512}$/;
/** Meta's cap on a template body parameter is generous; a label is one short line. */
const LABEL_MAX = 200;

let cache = null; // { at, name }

function _resetCache() { cache = null; }

/** The template name the switch holds, or null (off). */
async function templateName(now = Date.now()) {
  if (cache && now - cache.at < TTL_MS) return cache.name;
  try {
    const { data, error } = await supabase.from('app_settings').select('key, value').in('key', [SETTING]);
    if (error) throw new Error(error.message || 'app_settings read failed');
    const row = (data || []).find((r) => r.key === SETTING);
    const raw = row && typeof row.value === 'string' ? row.value.trim() : '';
    const name = NAME_RE.test(raw) ? raw : null;
    cache = { at: now, name };
    return name;
  } catch (err) {
    logToFile('⚠️ document window guard: template setting unreadable — off', { error: err.message }, 'warn');
    return null;
  }
}

function payloadFor(kind, ref) {
  return `${PAYLOAD_PREFIX}${kind}_${ref}`;
}

/** `doc_ready_<kind>_<ref>` → { kind, ref }, or null when this is not our button. */
function parseTap(payload) {
  if (typeof payload !== 'string' || !payload.startsWith(PAYLOAD_PREFIX)) return null;
  const rest = payload.slice(PAYLOAD_PREFIX.length);
  const cut = rest.indexOf('_');
  if (cut <= 0) return null;
  const kind = rest.slice(0, cut);
  const ref = rest.slice(cut + 1).trim();
  return ref ? { kind, ref } : null;
}

/** One line, inside the cap: Meta refuses a newline or tab inside a template value. */
function oneLine(text) {
  return [...String(text || '').replace(/\s+/g, ' ').trim()].slice(0, LABEL_MAX).join('');
}

/** The template's {{1}} from the catalog, read raw (no direction mark in a template value): en, or ur. */
function labelFor(key, language, params = {}) {
  const { UX_STRINGS } = require('../config/ux-strings');
  const v = UX_STRINGS[key] || {};
  const text = (language === 'ur' && v.ur) || v.en || '';
  return text.replace(/\{(\w+)\}/g, (m, k) => (params[k] == null ? '' : String(params[k])));
}

async function windowOpen(phone) {
  try {
    return await require('./quiz/quiz-delivery.service')._hasOpenMessageWindow(phone);
  } catch (err) {
    // The check itself already defaults to closed on error; this is the require failing.
    logToFile('⚠️ document window guard: window check failed — treated as closed', { error: err.message }, 'warn');
    return false;
  }
}

/**
 * @param {object} p
 * @param {string} p.phone
 * @param {string} p.kind        'quiz' | 'reg' — routes the tap (doc-ready-tap.js)
 * @param {string} p.ref         what the tap re-delivers
 * @param {string} p.label       the template's {{1}}: what is ready, in her language
 * @param {string} [p.language]  her language; the template is approved in en and ur
 * @param {() => Promise<boolean>} p.sendFree  today's free-form send
 * @returns {Promise<{route: 'free'|'template'|'skipped', sent: boolean, reason?: string}>}
 */
async function deliverDocument({ phone, kind, ref, label, language, sendFree }) {
  // Open: today's send, untouched — a throw from it is the caller's to handle, exactly as before.
  if (await windowOpen(phone)) {
    return { route: 'free', sent: Boolean(await sendFree()) };
  }
  try {
    const name = await templateName();
    if (!name) {
      logEvent('document_window.skipped', { kind, ref, reason: 'window_closed' });
      return { route: 'skipped', sent: false, reason: 'window_closed' };
    }
    // The languages the template is approved in (en, ur); anything else the floor.
    const lang = require('../config/ux-strings').clampLanguage(language, ['en', 'ur']);
    const WhatsAppService = require('./whatsapp.service');
    const ok = (await WhatsAppService.sendTemplate(phone, name, lang, [
      { type: 'body', parameters: [{ type: 'text', text: oneLine(label) }] },
      { type: 'button', sub_type: 'quick_reply', index: '0', parameters: [{ type: 'payload', payload: payloadFor(kind, ref) }] },
    ])) === true;
    if (!ok) {
      logToFile('❌ document window guard: template refused (not approved on this WABA?)', { template: name, lang, kind, ref }, 'error');
      return { route: 'template', sent: false, reason: 'template_refused' };
    }
    logEvent('document_window.template_sent', { kind, ref, template: name, lang });
    return { route: 'template', sent: true };
  } catch (err) {
    logToFile('❌ document window guard failed', { kind, ref, error: err.message }, 'error');
    return { route: 'skipped', sent: false, reason: 'error' };
  }
}

module.exports = {
  deliverDocument, payloadFor, parseTap, labelFor, templateName, SETTING, PAYLOAD_PREFIX, _resetCache,
};
