'use strict';
/**
 * bd-xorfy — tell the teacher about her own observation visit.
 *
 * A coach books, moves or cancels a visit (in WhatsApp /observe, or on the
 * portal) and the teacher used to hear nothing until the coach walked into her
 * classroom. This sends her the date and time on WhatsApp, in her language.
 *
 * RULES, SAME DISCIPLINE AS observe-calendar
 * ------------------------------------------
 * 1. **The notice may never break the scheduling.** Every path returns a
 *    boolean and none throws. A Meta rejection, an unapproved template or a
 *    missing users row leaves the coach's visit saved exactly as it was.
 * 2. **No phone, no notice.** teacher_ext_id is the teacher's phone for rows
 *    keyed on a Rumi teacher; an off-Rumi teacher is keyed by a name slug and
 *    has no number to send to. We never look a phone up by name.
 * 3. **Her language, not the coach's.** Read from HER users row, clamped to
 *    this market (observe-language), market default when unset.
 * 4. **A WhatsApp outage is tried again later** (bd-ehz254.42). 14 Dec 2026:
 *    8 notices lost to Meta's 131000 / #2 is_transient block. A send that never
 *    connected, or an outage answer, is tried again 10, 30 and 90 minutes on
 *    (send-retry.laterTry), each time only if the visit is unchanged: same date
 *    and slot and still upcoming (or still cancelled, for a cancel notice). The
 *    timer lives in this process: a restart in between drops the later tries.
 *    A plain refusal is not retried. Switches: NUDGE_META_RETRY / NUDGE_NET_RETRY.
 *
 * ROLLOUT
 * -------
 * OBSERVE_TEACHER_NOTIFY_ENABLED, default OFF — the templates must be approved
 * on the WABA before anything is sent.
 *   unset / 'false' / ''  — dormant, zero calls
 *   'true'                — every coach
 *   'id-a,id-b'           — only those leader_user_ids
 */

const supabase = require('../../config/supabase');
const { logToFile } = require('../../utils/logger');
const { templateCodeFor, DEFAULT_LANGUAGE } = require('../../config/languages');
const { clampToMarket, marketDefault } = require('./observe-language');
const { TEMPLATES } = require('../../templates/observe-visit-notice.template');
const SendRetry = require('../nudges/send-retry');

const KINDS = Object.keys(TEMPLATES);

const COPY = {
  en_US: {
    coach: 'Your coach',
    teacher: 'Teacher',
    noTime: 'To be confirmed by your coach',
    dayJoin: ', ',
    clock: (h, h12, mm) => `${h12}:${mm} ${h < 12 ? 'AM' : 'PM'}`,
    days: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
    months: ['January', 'February', 'March', 'April', 'May', 'June', 'July',
      'August', 'September', 'October', 'November', 'December'],
  },
  ur: {
    coach: 'آپ کے کوچ',
    teacher: 'محترم استاد',
    noTime: 'کوچ بعد میں بتائیں گے',
    dayJoin: '، ',
    clock: (h, h12, mm) => {
      let part = 'رات';
      if (h < 12) part = 'صبح';
      else if (h < 16) part = 'دوپہر';
      else if (h < 19) part = 'شام';
      return `${part} ${h12}:${mm}`;
    },
    days: ['اتوار', 'پیر', 'منگل', 'بدھ', 'جمعرات', 'جمعہ', 'ہفتہ'],
    months: ['جنوری', 'فروری', 'مارچ', 'اپریل', 'مئی', 'جون', 'جولائی',
      'اگست', 'ستمبر', 'اکتوبر', 'نومبر', 'دسمبر'],
  },
};

/** Read at call time; a worker outlives any one env snapshot. */
function _enabledFor(leaderUserId) {
  const raw = (process.env.OBSERVE_TEACHER_NOTIFY_ENABLED || '').trim();
  if (!raw || raw === 'false' || raw === '0') return false;
  if (raw === 'true') return true;
  return raw.split(',').map((s) => s.trim()).filter(Boolean).includes(String(leaderUserId));
}

/** The teacher's number, or null for a name-slug (off-Rumi) teacher. */
function _phoneOf(teacherExtId) {
  const s = String(teacherExtId == null ? '' : teacherExtId).replace(/[\s-]/g, '');
  return /^\+?\d{10,15}$/.test(s) ? s.replace(/^\+/, '') : null;
}

const _s = (v) => {
  const t = String(v == null ? '' : v).trim();
  return t || null;
};

async function _user(column, value, fields) {
  try {
    const { data, error } = await supabase.from('users').select(fields).eq(column, value).maybeSingle();
    return error ? null : data || null;
  } catch (_) {
    return null;
  }
}

/** 'YYYY-MM-DD' → "Thursday, 8 October 2026" / "جمعرات، 8 اکتوبر 2026". */
function formatDate(isoDate, copy) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return String(isoDate || '');
  const day = copy.days[d.getUTCDay()];
  const date = `${d.getUTCDate()} ${copy.months[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  return `${day}${copy.dayJoin}${date}`;
}

/** 'HH:MM' → "9:30 AM" / "صبح 9:30"; no slot → "to be confirmed". */
function formatTime(slot, copy) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(slot || ''));
  if (!m) return copy.noTime;
  const h = Number(m[1]);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return copy.clock(h, h12, m[2]);
}

/**
 * @param {'scheduled'|'rescheduled'|'cancelled'} kind
 * @param {object} row an observation_schedules row (leader_user_id, teacher_ext_id,
 *   teacher_name, school_name, scheduled_for, scheduled_slot)
 * @returns {Promise<boolean>} true only when Meta accepted the send
 */
async function notifyTeacher(kind, row, { tries = 0 } = {}) {
  try {
    if (!row || !KINDS.includes(kind)) return false;
    if (!_enabledFor(row.leader_user_id)) return false;
    const phone = _phoneOf(row.teacher_ext_id);
    if (!phone) {
      logToFile('observe-teacher-notice: no phone for teacher — skipped', {
        scheduleId: row.id, kind,
      });
      return false;
    }

    const teacher = await _user('phone_number', row.teacher_ext_id, 'name, preferred_language');
    const coach = await _user('id', row.leader_user_id, 'name');

    const lang = clampToMarket(teacher && teacher.preferred_language) || marketDefault();
    // Meta locale code; anything we hold no copy for gets the emergency floor.
    let code = templateCodeFor(lang);
    if (!COPY[code]) code = templateCodeFor(DEFAULT_LANGUAGE);
    const copy = COPY[code];

    const values = [
      _s(teacher && teacher.name) || _s(row.teacher_name) || copy.teacher,
      _s(coach && coach.name) || copy.coach,
      _s(row.school_name) || '—',
      formatDate(row.scheduled_for, copy),
      formatTime(row.scheduled_slot, copy),
    ];
    const components = [{
      type: 'body',
      parameters: values.map((text) => ({ type: 'text', text })),
    }];

    const WhatsAppService = require('../whatsapp.service');
    let sendError = null;
    const sent = await WhatsAppService.sendTemplate(phone, TEMPLATES[kind].name, code, components,
      { onError: (e) => { sendError = e; } });
    logToFile(sent ? 'observe-teacher-notice: sent' : '❌ observe-teacher-notice: send rejected', {
      scheduleId: row.id, kind, template: TEMPLATES[kind].name, language: code, to: phone.slice(-4),
      ...(tries ? { retry: tries } : {}),
    }, sent ? 'info' : 'error');
    if (!sent) _tryLater(kind, row, tries, sendError);
    return !!sent;
  } catch (err) {
    logToFile('❌ observe-teacher-notice: failed (non-blocking)', {
      scheduleId: row && row.id, kind, error: err.message,
    }, 'error');
    return false;
  }
}

/** Is the visit still what the notice said? Same date and slot, and still upcoming (or still cancelled). */
function _unchanged(kind, was, now) {
  if (!now) return false;
  if (now.status !== (kind === 'cancelled' ? 'cancelled' : 'upcoming')) return false;
  return now.scheduled_for === was.scheduled_for && (now.scheduled_slot || null) === (was.scheduled_slot || null);
}

/** On an outage answer, the same notice again later, only if the visit has not changed meanwhile. Never throws. */
function _tryLater(kind, row, tries, error) {
  const next = SendRetry.laterTry(tries, error);
  if (!next || !row.id) return;
  logToFile('observe-teacher-notice: WhatsApp outage — will try again', {
    scheduleId: row.id, kind, retry: next.tries, code: next.code, at: next.at.toISOString(),
  }, 'warn');
  const timer = setTimeout(async () => {
    try {
      const { data: now } = await supabase.from('observation_schedules')
        .select('id, leader_user_id, teacher_ext_id, teacher_name, school_name, scheduled_for, scheduled_slot, status')
        .eq('id', row.id).maybeSingle();
      if (!_unchanged(kind, row, now)) {
        logToFile('observe-teacher-notice: visit changed since — not sent again', { scheduleId: row.id, kind });
        return;
      }
      await notifyTeacher(kind, now, { tries: next.tries });
    } catch (err) {
      logToFile('❌ observe-teacher-notice: later try failed', { scheduleId: row.id, kind, error: err.message }, 'error');
    }
  }, next.at.getTime() - Date.now());
  if (timer && typeof timer.unref === 'function') timer.unref();
}

module.exports = { notifyTeacher, formatDate, formatTime, _enabledFor, _phoneOf, KINDS };
