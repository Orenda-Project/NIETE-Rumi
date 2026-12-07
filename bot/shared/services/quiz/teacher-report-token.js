'use strict';
/**
 * The teacher's report link token — kind `tr`.
 *
 * A teacher opens their quiz report at `/r/<token>`: from the /quiz menu, from
 * the report list and the caption message, from a template button. The token says WHOSE report
 * and WHICH quiz (`q`, or '*' for every class), and nothing else; every read
 * behind it filters on that teacher. It is signed with the web quiz's own key
 * (web-quiz-token sign/verify, so one secret and one HMAC rule) and lives 7
 * days; it is never printed in a PDF.
 *
 * A child-page token (session `s`, preview `p`) is never a report token: the
 * kind is part of what is signed.
 */

const WQT = require('./web-quiz-token');

const KIND = 'tr';
// 7 days (COS privacy ruling): the link lives only in the teacher's own WhatsApp messages
// and "My quiz reports" mints a fresh one on every tap; no report token is ever printed in
// a PDF (PDFs are forwarded to class groups by design).
const TTL_S = 7 * 24 * 60 * 60;
const ALL = '*';

/**
 * @param {{teacherId: string, quizId?: string|null, ttlS?: number, now?: number}} args  ttlS: shorter only (clamped to TTL_S)
 * @returns {string|null} null when there is no teacher or no secret (fails closed)
 */
function signTeacherReport({ teacherId, quizId = null, ttlS = TTL_S, now = Date.now() } = {}) {
  if (!teacherId) return null;
  const life = Math.max(60, Math.min(TTL_S, Number(ttlS) || TTL_S)); // never longer than TTL_S
  return WQT.sign({ k: KIND, t: String(teacherId), q: quizId ? String(quizId) : ALL, exp: Math.floor(now / 1000) + life });
}

/** { teacherId, quizId|null } for a genuine, unexpired report token; else null. */
function verifyTeacherReport(token) {
  const p = WQT.verify(token, KIND);
  if (!p || !p.t) return null;
  return { teacherId: p.t, quizId: p.q && p.q !== ALL ? p.q : null };
}

/**
 * Why a token was refused, for the page's message and the denied event:
 * { reason: 'expired', teacherId } when it is genuine and of this kind but past its date, else { reason: 'bad' }.
 * The body is read only after the signature is checked with the expiry ignored, so the teacherId is the one
 * we signed — never a value the caller typed. Nothing here grants access. A live token: { reason: 'ok', teacherId }.
 */
function inspect(token) {
  const v = verifyTeacherReport(token);
  if (v) return { reason: 'ok', teacherId: v.teacherId };
  try {
    const dot = String(token || '').indexOf('.');
    if (dot < 1) return { reason: 'bad' };
    const body = token.slice(0, dot);
    const key = WQT.secret();
    if (!key) return { reason: 'bad' };
    const crypto = require('crypto');
    const want = crypto.createHmac('sha256', key).update(body).digest('base64url').slice(0, 22);
    const sig = token.slice(dot + 1);
    if (sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return { reason: 'bad' };
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    return p && p.k === KIND && p.t && p.exp && p.exp < Math.floor(Date.now() / 1000)
      ? { reason: 'expired', teacherId: String(p.t) }
      : { reason: 'bad' };
  } catch {
    return { reason: 'bad' };
  }
}

/** 'ok' | 'expired' | 'bad' — inspect() without the teacher. */
function explain(token) {
  return inspect(token).reason;
}

module.exports = { signTeacherReport, verifyTeacherReport, explain, inspect, KIND, TTL_S };
