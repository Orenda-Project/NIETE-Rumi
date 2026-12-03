'use strict';
/**
 * The teacher's tap on the document_ready template (bd-t9mxp.1; sender: document-window-guard.js).
 *
 * The tap is an inbound message, so her 24-hour window is open again, and the delivery that the
 * closed window held back is re-run through the path that already owns it and its access checks:
 *   doc_ready_quiz_<quizId>          → the hand-out's resend (same code, never a second mint),
 *                                      only when the quiz is hers;
 *   doc_ready_reg_<listId>_<YYYY-MM> → the portal's own register send (attendance-portal
 *                                      sendRegister), which checks the list is hers, or — for
 *                                      listId "staff" — that she is a principal.
 * The payload never decides WHO gets the document: it always goes to the tapper.
 *
 * Returns true when the payload was ours (whatever came of it), false otherwise.
 * NOTHING HERE THROWS: it runs inside the webhook.
 */

const { logToFile } = require('../utils/logger');
const { parseTap } = require('./document-window-guard');

// Logs carry the teacher's keyed reference, never the raw id (tests/setup/log-raw-ids).
const logKey = (userId) => { try { return require('./quiz/web-quiz-kid').tk(userId); } catch (_) { return null; } };

const REG_REF = /^(.+)_(\d{4}-(?:0[1-9]|1[0-2]))$/;

function defaultDeps() {
  return {
    quizOwner: async (quizId) => {
      const { data } = await require('../config/supabase')
        .from('quizzes').select('teacher_id').eq('id', quizId).maybeSingle();
      return (data && data.teacher_id) || null;
    },
    resendQuiz: (quizId, phone) => require('./quiz/transcript-quiz-handoff.service')
      .sendHandoff(quizId, phone, { firstSend: false }),
    sendRegister: (args) => require('./attendance-portal.service').sendRegister(args),
  };
}

async function handleTap(payload, from, user, deps = defaultDeps()) {
  const tap = parseTap(payload);
  if (!tap) return false;
  const userId = user && user.id;
  try {
    if (!userId) {
      logToFile('⚠️ document_ready tap from a number with no user — nothing sent', { kind: tap.kind });
      return true;
    }
    if (tap.kind === 'quiz') {
      const owner = await deps.quizOwner(tap.ref);
      if (!owner || String(owner) !== String(userId)) {
        logToFile('🚫 document_ready tap: quiz is not this teacher\'s — nothing sent', { quizId: tap.ref, tk: logKey(userId) }, 'warn');
        return true;
      }
      const out = await deps.resendQuiz(tap.ref, from);
      logToFile('📨 document_ready tap: quiz hand-out resent', { quizId: tap.ref, tk: logKey(userId), ok: Boolean(out && out.ok) });
      return true;
    }
    if (tap.kind === 'reg') {
      const m = REG_REF.exec(tap.ref);
      if (!m) {
        logToFile('⚠️ document_ready tap: register ref unreadable — nothing sent', { ref: tap.ref, tk: logKey(userId) }, 'warn');
        return true;
      }
      const listId = m[1];
      const out = await deps.sendRegister({ userId, listId, month: m[2], staff: listId === 'staff' });
      logToFile('📨 document_ready tap: register sent', { listId, month: m[2], tk: logKey(userId), delivered: Boolean(out && out.delivered) });
      return true;
    }
    logToFile('⚠️ document_ready tap: unknown kind — nothing sent', { kind: tap.kind, tk: logKey(userId) }, 'warn');
    return true;
  } catch (err) {
    logToFile('❌ document_ready tap failed', { kind: tap.kind, tk: logKey(userId), error: err.message }, 'error');
    return true;
  }
}

module.exports = { handleTap };
