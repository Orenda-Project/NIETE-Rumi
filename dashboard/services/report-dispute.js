'use strict';
/**
 * q377 / bd-vsel51 — a teacher's detailed dispute of her coaching report: parse the form, store one row.
 *
 * DETAIL IS REQUIRED. Per indicator she ticks: the level she thinks is right (1-4; higher/lower on a V3 section) and a
 * reason from the list; "something else" needs her words. Optional: her words, the moment in the lesson (m:ss), and
 * for the whole dispute one voice note (up to 20 s, R2 under report-dispute-notes/<id>). Or she disputes "the whole
 * report" in words or by voice. The DC's level is read from her own session, never from the form.
 *
 * ONE ROW PER REPORT (UNIQUE coaching_session_id): a second send is "already". Disputes are data: this file writes
 * report_disputes and the voice note only, never a score, rubric or prompt. Free text is stored, never logged.
 * submit() returns { status: saved | already | invalid | failed }; it never throws.
 */
const crypto = require('crypto');
const { indicatorsFor } = require('./report-dispute-indicators');
const { cleanReason } = require('./report-dispute-reasons');
const { noteStore } = require('./coach-note-store');

const NOTE_MAX = 500;
const REASON_TEXT_MAX = 1000;
const MAX_SECONDS = 4 * 3600;
const NOTE_PREFIX = 'report-dispute-notes';
const EXT = { mp4: 'm4a', 'x-m4a': 'm4a', mpeg: 'mp3' };

/** The rows she may dispute for this report's analysis_data, in her language. */
const itemsFor = (analysis, language) => indicatorsFor(analysis, language).items;

const str = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const list = (raw) => (Array.isArray(raw) ? raw : raw == null ? [] : [raw]).map((x) => String(x));

/** "m:ss", "h:mm:ss" or plain seconds → whole seconds, or null when it is none of those. */
function secondsOf(raw) {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s) return null;
  if (/^\d{1,5}$/.test(s)) { const n = Number(s); return n <= MAX_SECONDS ? n : null; }
  const m = /^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})$/.exec(s);
  if (!m) return null;
  const [h, mm, ss] = [Number(m[1] || 0), Number(m[2]), Number(m[3])];
  if (ss > 59 || (m[1] != null && mm > 59)) return null;
  const n = h * 3600 + mm * 60 + ss;
  return n <= MAX_SECONDS ? n : null;
}

/**
 * The form body → { ok, scope, items, reasonText } or { ok: false, error }:
 *   empty   nothing ticked (no indicator, not the whole report)
 *   detail  something ticked but the detail is missing or not one of the offered answers
 * `available` = itemsFor(...); opts.hasNote says a voice note came with it (it counts as the whole-report detail).
 */
function parseSubmission(body, available, opts = {}) {
  const b = body && typeof body === 'object' ? body : {};
  const rows = Array.isArray(available) ? available : [];
  const picked = new Set(list(b.pick));
  const whole = b.whole === '1' || b.whole === 1 || b.whole === true || b.whole === 'on';
  const reasonText = str(b.reason_text, REASON_TEXT_MAX);
  if (!picked.size && !whole) return { ok: false, error: 'empty' };
  // An indicator that was not offered to her is never accepted, whatever the form says.
  if ([...picked].some((code) => !rows.some((r) => r.code === code))) return { ok: false, error: 'detail' };
  const items = [];
  for (const row of rows) {
    if (!picked.has(row.code)) continue;
    const raw = b[`thinks_${row.code}`];
    const hit = row.options.find((o) => String(o.value) === String(raw));
    const reason = cleanReason(b[`reason_${row.code}`]);
    const note = str(b[`note_${row.code}`], NOTE_MAX);
    if (!hit || !reason || (reason === 'other' && !note)) return { ok: false, error: 'detail' };
    items.push({
      code: row.code, name: row.name, given: row.given,
      thinks: typeof hit.value === 'number' ? hit.value : String(hit.value),
      reason, note, at: secondsOf(b[`at_${row.code}`]),
    });
  }
  if (!items.length) {
    if (!reasonText && !opts.hasNote) return { ok: false, error: 'detail' };
    return { ok: true, scope: 'report', items: [], reasonText };
  }
  return { ok: true, scope: 'indicators', items, reasonText };
}

const noteKey = (id, type) => {
  const sub = String(type || '').split('/')[1] || 'bin';
  const ext = (EXT[sub.split(';')[0]] || sub.split(';')[0]).replace(/[^a-z0-9]/gi, '').slice(0, 8) || 'bin';
  return `${NOTE_PREFIX}/${id}.${ext}`;
};

/** Store her dispute for her own report. */
async function submit(supabase, { sessionId, userId, body, note }, deps = {}) {
  const put = deps.put || ((buf, key, type) => noteStore().put(buf, key, type));
  const del = deps.del || ((key) => noteStore().del(key));
  const newId = deps.newId || (() => crypto.randomUUID());
  try {
    const { data: session } = await supabase.from('coaching_sessions').select('id, analysis_data')
      .eq('id', sessionId).eq('user_id', userId).maybeSingle();
    if (!session) return { status: 'invalid' };
    const { data: user } = await supabase.from('users').select('school_id, preferred_language').eq('id', userId).maybeSingle();
    const language = user && user.preferred_language === 'ur' ? 'ur' : 'en';
    const offered = indicatorsFor(session.analysis_data, language);
    const hasNote = Boolean(note && Buffer.isBuffer(note.buffer) && note.buffer.length);
    const parsed = parseSubmission(body, offered.items, { hasNote });
    if (!parsed.ok) return { status: 'invalid' };

    const id = newId();
    let voiceKey = null;
    if (hasNote) {
      // A note that fails to upload never stops the dispute: her words and levels still reach the team.
      try {
        const key = noteKey(id, note.type);
        await put(note.buffer, key, note.type);
        voiceKey = key;
      } catch (_) { voiceKey = null; }
    }
    const { error } = await supabase.from('report_disputes').insert({
      id,
      coaching_session_id: sessionId,
      teacher_user_id: userId,
      school_id: (user && user.school_id) || null,
      scope: parsed.scope,
      rubric: offered.rubric,
      items: parsed.items,
      reason_text: parsed.reasonText,
      voice_note_key: voiceKey,
      language,
    });
    if (error) {
      if (voiceKey) { try { await del(voiceKey); } catch (_) { /* best effort */ } }
      return { status: error.code === '23505' ? 'already' : 'failed' };
    }
    return { status: 'saved', id };
  } catch (_) {
    return { status: 'failed' };
  }
}

/** Has she already disputed this report? Never throws: a failed read is "no" (the unique key still stops a second). */
async function existing(supabase, sessionId) {
  try {
    const { data } = await supabase.from('report_disputes').select('id').eq('coaching_session_id', sessionId).maybeSingle();
    return Boolean(data);
  } catch (_) {
    return false;
  }
}

module.exports = { itemsFor, parseSubmission, submit, existing, secondsOf, NOTE_MAX, REASON_TEXT_MAX };
