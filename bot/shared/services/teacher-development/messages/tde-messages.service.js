'use strict';
/**
 * The TDE teacher messages job (queue #492, TDE v2 part 4). The worker calls run() every hour right after the nightly tick job
 * (workers/tde-tick-schedule.js); almost every call ends at once ("off"). DARK: nothing is read, planned or sent unless
 * app_settings tde_messages says so (messages/rules.js: off | dry | send, default off, send reaches only the listed teachers).
 *
 * Three messages, all one approved template each, never free text (there is no fallback):
 *   focus_start  from focus_set / focus_switched      the skill's name + the per-skill journey text (config row)
 *   week_end     the week-end weekday, in the window   the week's coaching reports, coach visits, training, focus progress in words
 *   focus_close  from focus_cleared / skill_rested    what the work came to + the next skill of the same night's decision
 * In order, each step a way out:
 *   1. tde_messages mode off -> off. tde_live off -> off. One worker per hour (claimTick).
 *   2. Plan: real events (tde_act on; in dry mode also dry events) of the last `expire_after_days` days for the listed teachers -> ledger rows
 *      (tde_teacher_messages, UNIQUE per config version, teacher, kind, key: a restart or second worker inserts nothing twice). The week-end
 *      message is planned only on its weekday inside the window.
 *   3. Deliver each open row: window (09:00-20:59 PKT) -> cap (the ask cap: weekly cap, never two mornings running; week_end is exempt from the
 *      morning rule) -> facts -> compose -> approved-template check -> claim the row -> send. A row that cannot go yet stays planned until it expires.
 * dry mode writes one `tde_messages.dry` line per message and nothing else. A run logs `tde_messages.run.<outcome>` with counts only.
 */
const { logToFile } = require('../../../utils/logger');
const { logEvent, generateCorrelationId, runWithCorrelation } = require('../../../utils/structured-logger');
const { pktDate, pktHour } = require('../../nudges/pkt-time');
const caps = require('../../nudges/caps');
const { weekOf } = require('../../coaching/weekly-report/week');
const { liveVersion } = require('../tde-tick.service');
const { parseSettings, resolveRules } = require('./rules');
const { planFromEvents } = require('./plan');
const { compose, weekFacts } = require('./compose');

const SETTINGS_KEY = 'tde_messages';
const LIVE_KEY = 'tde_live';
const TICK_KEY = 'tde_messages:v1:tick';
const REFUSED_CODES = new Set([132001, 132015, 132016]); // template not found / paused / disabled
const USAGE_KIND = 'weekly_usage_report';
const DAY = 86400000;
const RULE = { start: 'messages.focus_start.enabled', close: 'messages.focus_close.enabled', weekEnd: 'messages.week_end.enabled' };
const ENABLED = { focus_start: RULE.start, focus_close: RULE.close, week_end: RULE.weekEnd };

const dayMs = (d) => Date.parse(`${d}T00:00:00Z`);
const addDays = (d, n) => new Date(dayMs(d) + n * DAY).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((dayMs(b) - dayMs(a)) / DAY);
const weekdayOf = (d) => new Date(dayMs(d)).getUTCDay();

function inWindow(now, rules) {
  const h = pktHour(now);
  return h >= Number(rules.get('messages.window.first_hour')) && h <= Number(rules.get('messages.window.last_hour'));
}

/** Default sender: the approved template through whatsapp.service. {ok, code}. */
async function defaultSender({ to, template, languageCode, components }) {
  const report = {};
  const ok = await require('../../whatsapp.service').sendTemplate(to, template, languageCode, components, { report });
  return { ok: !!ok, code: report.code };
}

/** The rows that count toward the cap: the teacher's sent asks (kinds in the rule) and the TDE messages already sent, as nudge-shaped rows. */
async function capRows(store, version, teacherId, today, rules) {
  const from = addDays(today, -7);
  const kinds = new Set(rules.get('messages.cap_counts_kinds') || []);
  const nudges = (await store.nudgeRows(teacherId, from)).filter((r) => r && r.status === 'sent' && kinds.has(r.kind));
  const own = (await store.ledgerSentSince(version, teacherId, from)).map((r) => ({ status: 'sent', nudge_date: r.sent_date }));
  return [...nudges, ...own];
}

function journeyFor(rules, skillCode) { return rules.journey(skillCode); }

async function factsFor(row, { store, version, rules, skills, now }) {
  const skillOf = (code) => (code ? skills.find((s) => s.code === code) || { code, name_en: code, name_ur: null } : null);
  const c = row.context || {};
  if (row.message_kind === 'focus_start') return { skill: skillOf(row.skill_code), journey: journeyFor(rules, row.skill_code) };
  if (row.message_kind === 'focus_close') return { skill: skillOf(row.skill_code), outcome: c.outcome, days: c.days, reports: c.reports, next: skillOf(c.next_skill) };
  const week = weekOf(now);
  const raw = await store.readWeek(version, row.teacher_id, week);
  const f = weekFacts(raw);
  return { week, skill: skillOf(f.skill_code), counts: f.counts, progress: f.progress };
}

async function tick({ now, store, sender, claim, redis }) {
  let settings;
  let version;
  try {
    settings = parseSettings(await store.getSetting(SETTINGS_KEY));
    if (settings.mode === 'off') return { outcome: 'off', reason: 'switch' };
    version = liveVersion(await store.getSetting(LIVE_KEY));
  } catch (err) {
    logToFile('❌ TDE messages: a switch could not be read', { error: err && err.message }, 'error');
    return { outcome: 'read_failed', reason: 'switch' };
  }
  if (!version) return { outcome: 'off', reason: 'no_live' };
  const owner = await claim(redis, { tickMin: 60 }, TICK_KEY);
  if (owner !== 'owner') return { outcome: 'skipped', reason: owner };

  const dry = settings.mode === 'dry';
  const today = pktDate(now);
  const started = Date.now();
  const counts = { planned: 0, sent: 0, skipped: 0, failed: 0, waiting: 0, expired: 0, errors: 0 };
  let rules; let skills; let enrolled;
  try {
    rules = resolveRules(await store.listRules(version));
    skills = await store.listSkills(version);
    enrolled = (await store.listEnrolled(version)).map((r) => r && r.teacher_id).filter(Boolean);
  } catch (err) {
    logToFile('❌ TDE messages: config could not be read — nothing planned', { error: err && err.message }, 'error');
    return { outcome: 'read_failed' };
  }
  const listed = (id) => settings.has(id);

  // 2. plan
  const sinceDate = addDays(today, -Number(rules.get('messages.expire_after_days')));
  let wanted = [];
  try {
    const events = (await store.recentEvents(version, { sinceDate, includeDry: dry })).filter((e) => listed(e.teacher_id));
    wanted = planFromEvents(events).filter((m) => rules.get(ENABLED[m.kind]) !== false).map((m) => ({ ...m, due_date: m.key }));
    const weekEndDay = Number(rules.get('messages.week_end.weekday'));
    if (rules.get(RULE.weekEnd) !== false && weekdayOf(today) === weekEndDay && inWindow(now, rules)) {
      const { weekStart } = weekOf(now);
      for (const id of enrolled.filter(listed)) wanted.push({ teacher_id: id, kind: 'week_end', key: weekStart, skill_code: null, context: {}, due_date: today });
    }
  } catch (err) {
    logToFile('❌ TDE messages: events could not be read — nothing planned', { error: err && err.message }, 'error');
    return { outcome: 'read_failed' };
  }

  const world = { store, version, rules, skills, now };
  if (dry) {
    const items = [];
    for (const m of wanted) {
      counts.planned += 1;
      const teacher = await store.readTeacher(m.teacher_id);
      const row = { teacher_id: m.teacher_id, message_kind: m.kind, skill_code: m.skill_code, context: m.context };
      const out = teacher ? compose({ kind: m.kind, teacher, facts: await factsFor(row, world), skipQuiet: rules.get('messages.week_end.skip_quiet_week') !== false }) : { skip: 'no_teacher' };
      const item = { kind: m.kind, key: m.key, skill: m.skill_code, teacherId: m.teacher_id, template: out.template || null, language: out.language || null, skip: out.skip || null, params: out.components ? out.components[0].parameters.map((p) => p.text) : null };
      items.push(item);
      logEvent('tde_messages.dry', item);
    }
    const summary = { outcome: 'dry', ...counts, ms: Date.now() - started };
    logEvent('tde_messages.run.dry', summary);
    return { ...summary, items };
  }

  for (const m of wanted) {
    try {
      await store.ledgerInsert({
        config_version: version, teacher_id: m.teacher_id, message_kind: m.kind, message_key: m.key, skill_code: m.skill_code,
        context: { ...m.context, due_date: m.due_date }, planned_date: today,
      });
    } catch (err) { counts.errors += 1; logToFile('⚠️ TDE messages: a row could not be planned', { error: err && err.message }, 'warn'); }
  }

  // 3. deliver
  let open = [];
  try { open = await store.ledgerOpen(version); } catch (err) { logToFile('❌ TDE messages: the open rows could not be read', { error: err && err.message }, 'error'); return { outcome: 'read_failed' }; }
  const expireDays = Number(rules.get('messages.expire_after_days'));
  const approved = new Set(settings.approved);
  for (const row of open) {
    if (!listed(row.teacher_id)) continue; // left the list since it was planned: stays untouched
    counts.planned += 1;
    try {
      const due = (row.context && row.context.due_date) || row.message_key;
      const limit = row.message_kind === 'week_end' ? 0 : expireDays;
      if (daysBetween(due, today) > limit) { await store.ledgerMark(row.id, 'expired', { skip_reason: 'expired' }); counts.expired += 1; continue; }
      if (!inWindow(now, rules)) { counts.waiting += 1; continue; }

      const skip = async (reason, extra = {}) => { await store.ledgerMark(row.id, 'skipped', { skip_reason: reason, ...extra }); counts.skipped += 1; logEvent('tde_messages.skipped', { kind: row.message_kind, teacherId: row.teacher_id, reason }); };

      const teacher = await store.readTeacher(row.teacher_id);
      if (!teacher || !teacher.phone_number) { await skip('no_phone'); continue; }

      const cap = Number(rules.get('messages.weekly_cap'));
      const rows = await capRows(store, version, row.teacher_id, today, rules);
      if (caps.weeklyCapReached(rows, { nudgeDate: today, cap })) {
        if (row.message_kind === 'week_end') await skip('weekly_cap'); else counts.waiting += 1;
        continue;
      }
      if (row.message_kind !== 'week_end' && caps.sentYesterday(rows, { nudgeDate: today })) { counts.waiting += 1; continue; }

      if (row.message_kind === 'week_end' && rules.get('messages.week_end.with_usage_report') === 'skip') {
        const usage = (await store.nudgeRows(row.teacher_id, row.message_key)).some((r) => r && r.kind === USAGE_KIND && r.status === 'sent' && r.nudge_date >= row.message_key);
        if (usage) { await skip('usage_report_same_day'); continue; }
      }

      const msg = compose({ kind: row.message_kind, teacher, facts: await factsFor(row, world), skipQuiet: rules.get('messages.week_end.skip_quiet_week') !== false });
      if (msg.skip) { await skip(msg.skip); continue; }
      if (!approved.has(msg.template)) { await skip('template_not_approved', { template_name: msg.template }); continue; }

      if (!(await store.ledgerClaim(row.id))) continue; // another worker has it
      const meta = { template_name: msg.template, language: msg.language, sent_date: today, sent_at: now.toISOString() };
      let res;
      try {
        res = await sender({ to: teacher.phone_number, template: msg.template, languageCode: msg.languageCode, components: msg.components });
      } catch (err) {
        await store.ledgerMark(row.id, 'failed', { ...meta, skip_reason: 'send_error' });
        counts.failed += 1;
        logEvent('tde_messages.failed', { kind: row.message_kind, teacherId: row.teacher_id, template: msg.template, error: err && err.message });
        continue;
      }
      if (res && res.ok) {
        await store.ledgerMark(row.id, 'sent', meta);
        counts.sent += 1;
        logEvent('tde_messages.sent', { kind: row.message_kind, teacherId: row.teacher_id, template: msg.template, language: msg.language });
      } else if (res && REFUSED_CODES.has(res.code)) {
        await store.ledgerMark(row.id, 'skipped', { ...meta, skip_reason: 'template_not_approved' });
        counts.skipped += 1;
        logEvent('tde_messages.skipped', { kind: row.message_kind, teacherId: row.teacher_id, reason: 'template_not_approved', metaCode: res.code });
      } else {
        await store.ledgerMark(row.id, 'failed', { ...meta, skip_reason: `send_failed_${(res && res.code) || 'none'}` });
        counts.failed += 1;
        logEvent('tde_messages.failed', { kind: row.message_kind, teacherId: row.teacher_id, template: msg.template, metaCode: (res && res.code) || null });
      }
    } catch (err) {
      counts.errors += 1;
      logToFile('⚠️ TDE messages: a row failed to process — it stays for the next hour', { error: err && err.message }, 'warn');
    }
  }
  const summary = { outcome: 'ran', version, ...counts, ms: Date.now() - started };
  logEvent('tde_messages.run.ran', summary);
  return summary;
}

/** @param {object} deps all injectable. Never throws. */
async function run(deps = {}) {
  const {
    now = new Date(),
    store = require('./messages-store').supabaseMessagesStore(),
    sender = defaultSender,
    claim = (...a) => require('../../monitoring/quiz-funnel-watch.service').claimTick(...a),
    redis = require('../../cache/railway-redis.service'),
  } = deps;
  return runWithCorrelation(generateCorrelationId(), async () => {
    try {
      return await tick({ now, store, sender, claim, redis });
    } catch (err) {
      logToFile('❌ TDE messages: the run stopped', { error: err && err.message }, 'error');
      return { outcome: 'error' };
    }
  });
}

module.exports = { run, tick, defaultSender, SETTINGS_KEY, TICK_KEY };
