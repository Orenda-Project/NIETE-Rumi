'use strict';
/**
 * tde-visit-notice.service.js — the WhatsApp notice to a COACH about a visit the TDE recommended (queue #490, TDE v2 part 2). BUILT DARK.
 *
 * Tonight the notification is in-app only (the Needs you row on the coach's Home). This is the WhatsApp copy of it, behind its own switch:
 *   app_settings tde_visit_notice  {"on": false}  — the seeded value. Nothing is read or sent past this one read while it is off.
 *   {"on": true, "template": "<approved template name>", "coaches": [users.id]}  — a message goes out only when on is a real `true` AND a template
 *   name is set. NO TEMPLATE HAS BEEN SUBMITTED to Meta by this code; the operator names one here once it is approved. Without a name the run ends
 *   `no_template`, sends nothing and marks nothing (the same rule as the weekly usage report: an unapproved template is a logged skip, never a free-form fallback).
 *
 * One message per open ledger row (tde_visit_recommendations.notified_at is set only after Meta accepted it, so a restart sends nothing twice), to each
 * COACH of the teacher's school (a principal is not messaged: the in-app list is hers). Her language comes from her own users row (English as the floor).
 * Capped per run. Never throws.
 *
 * Proposed template body (for whoever writes it; 4 parameters): "{{1}}, {{2}} needs a visit: {{3}}. Please visit by {{4}}."
 */
const { logToFile } = require('../../utils/logger');
const { templateCodeFor, DEFAULT_LANGUAGE } = require('../../config/languages');
const { parseNotice, NOTICE_KEY } = require('./visit-switch');

const LIMIT = 50;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_UR = ['جنوری', 'فروری', 'مارچ', 'اپریل', 'مئی', 'جون', 'جولائی', 'اگست', 'ستمبر', 'اکتوبر', 'نومبر', 'دسمبر'];
const REASONS = {
  en_US: { escalate_coach: 'Needs coach help', severe_slip: 'Big drop lately', inactive: 'No AI coaching lately', new_focus: 'New focus starting', no_hitl: 'Not visited lately', low_confidence: 'Needs a closer look' },
  ur: { escalate_coach: 'کوچ کی مدد درکار', severe_slip: 'حالیہ نمایاں کمی', inactive: 'کوچنگ نہیں ہوئی', new_focus: 'نیا فوکس شروع', no_hitl: 'عرصے سے دورہ نہیں', low_confidence: 'قریب سے دیکھنا ہوگا' },
};

function dayText(iso, code) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  if (!m) return '—';
  return `${Number(m[3])} ${(code === 'ur' ? MONTHS_UR : MONTHS)[Number(m[2]) - 1]}`;
}

/**
 * @param {{store: object, send: Function, now?: Date, limit?: number}} deps
 *   store: getSetting, listUnnoticed(version, limit), coachesOf(teacherId), teacherName(teacherId), markNotified(id, atIso)
 *   send:  (phone, templateName, languageCode, components) => Promise<boolean>
 */
async function sendNotices({ store, send, now = new Date(), limit = LIMIT }) {
  try {
    const sw = parseNotice(await store.getSetting(NOTICE_KEY));
    if (!sw.on) return { outcome: 'off', sent: 0, failed: 0 };
    if (!sw.canSend) {
      logToFile('tde_visit_notice: on, but no template is named — nothing sent', {});
      return { outcome: 'no_template', sent: 0, failed: 0 };
    }
    const live = await store.getSetting('tde_live');
    const version = (live && typeof live === 'object' && typeof live.config_version === 'string' && live.config_version.trim()) || 'live-1';
    const rows = (await store.listUnnoticed(version, limit)) || [];
    let sent = 0; let failed = 0;
    for (const row of rows.slice(0, limit)) {
      let delivered = false;
      for (const coach of (await store.coachesOf(row.teacher_id)) || []) {
        if (!sw.allows(coach.id) || !coach.phone) continue;
        const code = (() => { const c = templateCodeFor(coach.language || DEFAULT_LANGUAGE); return REASONS[c] ? c : templateCodeFor(DEFAULT_LANGUAGE); })();
        const values = [coach.name || '—', (await store.teacherName(row.teacher_id)) || '—', REASONS[code][row.primary_reason] || REASONS[code].no_hitl, dayText(row.due_on, code)];
        try {
          const ok = await send(coach.phone, sw.template, code, [{ type: 'body', parameters: values.map((text) => ({ type: 'text', text })) }]);
          if (ok) { delivered = true; sent += 1; } else failed += 1;
        } catch (err) {
          failed += 1;
          logToFile('❌ tde_visit_notice: a send failed (non-blocking)', { error: err && err.message }, 'error');
        }
      }
      if (delivered) await store.markNotified(row.id, now.toISOString());
    }
    return { outcome: 'ran', sent, failed };
  } catch (err) {
    logToFile('❌ tde_visit_notice: the run stopped (non-blocking)', { error: err && err.message }, 'error');
    return { outcome: 'error', sent: 0, failed: 0 };
  }
}

module.exports = { sendNotices, LIMIT };
