'use strict';
/**
 * The nightly TDE tick (queue #489, TDE v2). The worker calls run() every hour (workers/tde-tick-schedule.js); almost every call
 * ends at once ("off" or "not_due"). Same shape as the teacher_activity job (teacher-activity-run.service.js): a switch, a due
 * window, one worker per tick (claimTick), one run marker per Pakistan date, batches with a pause, an Axiom outcome
 * `tde_tick.run.<outcome>` with counts only, never a user id.
 *
 * In order, each step a way out:
 *   1. app_settings tde_live (the TDE kill switch, queue #382) must be {"on": true}. Else off. TDE tables are read only after.
 *   2. The tick time is the engine rule `tick.time_pkt` (default 03:00, Pakistan). It is due from that minute for
 *      DUE_WINDOW_MIN minutes (an hourly tick lands inside it once).
 *   3. One worker per tick (claimTick), then the run marker: this Pakistan date already ran -> done_already.
 *   4. The config for the live version and the enrolled teachers are read (a failed read: read_failed, nothing written).
 *   5. Teachers in batches of BATCH_SIZE, a pause between. Per teacher (tickTeacher): load last night's snapshot (or carry the
 *      state from another config version), read the DC + coach reports since, step them in date order, run the time rules as of
 *      now, write. A teacher that fails is counted and skipped; the rest still run.
 *   6. No failed teacher -> the run marker is written. Otherwise `partial`, no marker, and the next hourly tick in the window
 *      runs again: every write is an upsert, so a re-run changes nothing that already ran.
 *
 * tde_act (app_settings, default OFF) decides what a decision does, per teacher:
 *   off (or the teacher not in its list): the decisions are written as events marked dry_run and the engine state as a daily
 *     snapshot; tde_focus, tde_skill_readings and tde_skill_standing are NOT written (nothing reads a dry decision);
 *   on {"on": true, "teachers": [users.id, ...]}: the listed teachers act: events are real, tde_focus / readings / standings written.
 *     No "teachers" key = every enrolled teacher; an empty list = nobody.
 * The tick sends nothing to anyone, in either mode (v1 rule). Reading tde_focus on the teacher's report is a later part.
 *
 * Queue #490 (part 2): for a teacher the app_settings switch tde_visits covers (default OFF), the tick also decides whether she needs a HITL visit and why
 * (visit-need.js) and keeps her one open row in tde_visit_recommendations (visit-ledger.js): independent of tde_act. After the run, a dark WhatsApp coach
 * notice step (tde-visit-notice.service.js) runs only while the ledger is on; its own switch is off and it needs an approved template name.
 */
const { logToFile } = require('../../utils/logger');
const { logEvent, generateCorrelationId, runWithCorrelation } = require('../../utils/structured-logger');
const { pktDate, pktHour, pktMinute } = require('../nudges/pkt-time');
const engine = require('./engine');
const standing = require('./standing');
const { eventRows } = require('./tick-rows');
const { decideVisit } = require('./visit-need');
const { planLedger } = require('./visit-ledger');
const { parseVisits, VISITS_KEY } = require('./visit-switch');

const LIVE_KEY = 'tde_live';
const ACT_KEY = 'tde_act';
const TICK_KEY = 'tde_tick:v1:tick';
const runMarkerKey = (date) => `tde_tick:v1:run:${date}`;
const MARKER_TTL_SECONDS = 36 * 3600;
const BATCH_SIZE = 50;
const PAUSE_MS = 500;
const DUE_WINDOW_MIN = 90;
const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DEFAULT_TIME = '03:00';
const DAY = 86400000;

const norm = (id) => String(id || '').trim().toLowerCase();
const parse = (v) => { if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch (_) { return v; } };

/** The config version TDE is live on, or null (off). Only `"on": true` turns it on (same reading as tde-gate.js). */
function liveVersion(value) {
  const v = parse(value);
  if (!v || typeof v !== 'object' || Array.isArray(v) || v.on !== true) return null;
  const cv = typeof v.config_version === 'string' ? v.config_version.trim() : '';
  return cv || 'live-1';
}

/** { on, teachers: Set|null, actsFor(id) } from the tde_act value. Default OFF; only a real `true` turns it on. */
function parseAct(value) {
  const v = parse(value);
  const on = !!v && typeof v === 'object' && !Array.isArray(v) && v.on === true;
  const list = on && Array.isArray(v.teachers) ? new Set(v.teachers.map(norm)) : null;
  return { on, teachers: list, actsFor: (id) => on && (list === null || list.has(norm(id))) };
}

/** Minutes after midnight of an HH:MM, or the default's. */
function slotMinutes(value) {
  const m = HHMM.exec(typeof value === 'string' ? value : '') || HHMM.exec(DEFAULT_TIME);
  const min = Number(m[1]) * 60 + Number(m[2]);
  return min + DUE_WINDOW_MIN > 24 * 60 ? null : min; // the window must end by midnight (latest 22:30)
}
function isDue(now, slot) {
  if (slot === null) return false;
  const minute = pktHour(now) * 60 + pktMinute(now);
  return minute >= slot && minute < slot + DUE_WINDOW_MIN;
}

/**
 * Queue #490: does she need a HITL visit tonight, and why? Only for a teacher the tde_visits switch covers; independent of tde_act (the ledger is its
 * own surface: the coach and principal list, not a change to what a teacher sees). Decides, then applies the plan to her one open ledger row.
 */
async function keepVisitLedger({ store, C, version, teacherId, events, state, standings, asOf, tickDate, runId }) {
  const lastHitl = await store.lastHitl(teacherId, asOf);
  const decision = decideVisit(C, { events, state, standings, lastHitlAt: lastHitl ? lastHitl.at : null, now: asOf });
  const open = await store.getOpenVisit(version, teacherId);
  const plan = planLedger({ open, decision, lastHitl, tickDate, runId, now: asOf });
  await store.applyVisitPlan(version, teacherId, plan);
  return { opened: plan.write && plan.write.op === 'insert' ? 1 : 0, closed: plan.close ? 1 : 0 };
}

/**
 * One teacher, one night. `config` is the engine config of the live version, `now` the tick instant. Writes through `store`
 * (see tde-tick-store.js). Idempotent: the state it starts from is the snapshot of an EARLIER date, so running it again the
 * same night reads the same reports, reaches the same decisions and upserts the same rows.
 */
async function tickTeacher({ store, config, version, teacherId, now, act, runId, historySince, visits = parseVisits(null) }) {
  const C = engine.prepareConfig(config);
  const asOf = now.toISOString();
  const tickDate = pktDate(now);

  let state = null;
  let carried = null;
  const prev = await store.loadSnapshot(version, teacherId, tickDate);
  if (prev) {
    state = engine.norm(prev.state);
  } else {
    const other = await store.loadAnySnapshot(teacherId, version);
    if (other) {
      const out = engine.carryState(other.state, C, { from: other.config_version, to: version, skillMap: C.rule('recalibration.skill_map') || undefined, at: asOf });
      state = out.state;
      carried = out.events;
    } else {
      state = engine.initialState();
    }
  }

  const lookbackMs = Number(C.rule('ingest.lookback_days')) * DAY;
  const afterIso = state.last_report_at || historySince || C.rule('ingest.history_since');
  const createdSinceIso = state.last_report_at ? new Date(Date.parse(state.last_report_at) - lookbackMs).toISOString() : null;
  const reports = await store.fetchReports(teacherId, { afterIso, uptoIso: asOf, createdSinceIso });

  const events = carried ? [...carried] : [];
  const stepped = [];
  for (const r of reports) {
    const out = engine.step(state, r, C);
    if (out.skipped) continue;
    state = out.state;
    stepped.push(r);
    events.push(...out.events);
  }
  const t = engine.tick(state, asOf, C);
  state = t.state;
  events.push(...t.events);
  const standings = engine.standingsFromState(state, C);

  const out = {
    snapshot: { tick_date: tickDate, skill_code: state.focus ? state.focus.skill : null, state, standings, is_dry_run: !act, run_id: runId },
    events: eventRows(events, { tickDate, act, runId }),
    focus: null,
    readings: [],
    standings: [],
  };
  if (act) {
    const f = state.focus;
    out.focus = {
      skill_code: f ? f.skill : null, level_at_start: f ? f.level_at_start : null, since: f ? f.since : null,
      sessions_since: f ? f.sessions : 0, return_queue: state.queue, state, run_id: runId,
    };
    for (const r of stepped) {
      const w = C.weights[r.source];
      if (!w || !w.counted || w.weight <= 0) continue;
      for (const rd of standing.readingsForReport(C, r)) {
        out.readings.push({ session_id: rd.report_id, skill_code: rd.skill_code, source: rd.source, rubric: rd.rubric, mean_level: rd.mean_level, n_indicators: rd.n_indicators, read_at: rd.read_at, run_id: runId });
      }
    }
    out.standings = standings.map((s) => ({ ...s, computed_at: asOf, run_id: runId }));
  }
  await store.saveTeacher(version, teacherId, out);
  const visit = visits.coversTeacher(teacherId) ? await keepVisitLedger({ store, C, version, teacherId, events, state, standings, asOf, tickDate, runId }) : null;
  return { teacher_id: teacherId, acted: !!act, reports: stepped.length, events: out.events, focus: state.focus ? state.focus.skill : null, visit };
}

async function tick({ now, redis, store, sleep, batchSize, pauseMs, notify }) {
  let version;
  try {
    version = liveVersion(await store.getSetting(LIVE_KEY));
  } catch (err) {
    logToFile('❌ TDE tick: the tde_live switch could not be read', { error: err && err.message }, 'error');
    return { outcome: 'read_failed', reason: 'switch' };
  }
  if (!version) return { outcome: 'off', reason: 'no_live' };

  let slot;
  try {
    slot = slotMinutes(await store.getRule(version, 'tick.time_pkt'));
  } catch (_) {
    slot = slotMinutes(DEFAULT_TIME);
  }
  if (!isDue(now, slot)) return { outcome: 'not_due' };

  const { claimTick } = require('../monitoring/quiz-funnel-watch.service');
  const claim = await claimTick(redis, { tickMin: 60 }, TICK_KEY);
  if (claim !== 'owner') return { outcome: 'skipped', reason: claim };
  const date = pktDate(now);
  if (await redis.get(runMarkerKey(date))) return { outcome: 'done_already' };

  const started = Date.now();
  let config; let roster; let act; let visits = parseVisits(null);
  try {
    config = await store.loadConfig(version);
    if (!config) return { outcome: 'off', reason: 'no_config' };
    roster = await store.listEnrolled(version);
    act = parseAct(await store.getSetting(ACT_KEY));
  } catch (err) {
    logToFile('❌ TDE tick: config or enrolments could not be read — nothing written', { error: err && err.message }, 'error');
    return { outcome: 'read_failed' };
  }

  try {
    visits = parseVisits(await store.getSetting(VISITS_KEY)); // the visit ledger is its own switch; a failed read leaves it off, the tick still runs
  } catch (err) {
    logToFile('⚠️ TDE tick: the tde_visits switch could not be read — no visit ledger tonight', { error: err && err.message }, 'warn');
  }

  const runId = `tde-tick-${date}`;
  const ids = [...new Set(roster.map((r) => r && r.teacher_id).filter(Boolean))];
  let batches = 0; let failed = 0; let acted = 0; let eventCount = 0; let reportCount = 0; const visitCount = { opened: 0, closed: 0 };
  for (let i = 0; i < ids.length; i += batchSize) {
    if (i > 0) await sleep(pauseMs);
    batches += 1;
    for (const teacherId of ids.slice(i, i + batchSize)) {
      try {
        const out = await tickTeacher({ store, config, version, teacherId, now, act: act.actsFor(teacherId), runId, visits });
        if (out.acted) acted += 1;
        eventCount += out.events.length;
        reportCount += out.reports;
        if (out.visit) { visitCount.opened += out.visit.opened; visitCount.closed += out.visit.closed; }
      } catch (err) {
        failed += 1;
        logToFile('⚠️ TDE tick: a teacher failed — the rest still run', { error: err && err.message }, 'warn');
      }
    }
  }
  let outcome = 'partial';
  if (failed === 0) {
    await redis.set(runMarkerKey(date), now.toISOString(), MARKER_TTL_SECONDS);
    outcome = 'ran';
  }
  // queue #490: the dark WhatsApp notice to coaches. Only while the visit ledger is on; it has its own switch (off) and needs an approved template name.
  let notice = null;
  if (visits.on && notify) {
    try { notice = (await notify({ now })).outcome; } catch (err) { logToFile('⚠️ TDE tick: the visit notice step failed (non-blocking)', { error: err && err.message }, 'warn'); }
  }
  const summary = { outcome, version, teachers: ids.length, batches, failed, acted, events: eventCount, reports: reportCount, visits: visitCount, ...(notice ? { notice } : {}), ms: Date.now() - started };
  logEvent(`tde_tick.run.${outcome}`, summary);
  return summary;
}

/** The dark coach notice (tde-visit-notice.service.js): its own switch is off, and with no approved template named it sends nothing. */
const defaultNotify = ({ now }) => require('./tde-visit-notice.service').sendNotices({
  store: require('./tde-visit-notice-store').supabaseNoticeStore(),
  send: (phone, template, code, components) => require('../whatsapp.service').sendTemplate(phone, template, code, components),
  now,
});

/** @param {{ now?: Date, redis?: object, store?: object, sleep?: Function, batchSize?: number, pauseMs?: number }} deps all injectable. Never throws. */
async function run(deps = {}) {
  const {
    now = new Date(),
    redis = require('../cache/railway-redis.service'),
    store = require('./tde-tick-store').supabaseStore(),
    sleep = (ms) => new Promise((r) => { setTimeout(r, ms); }),
    batchSize = BATCH_SIZE,
    pauseMs = PAUSE_MS,
    notify = defaultNotify,
  } = deps;
  return runWithCorrelation(generateCorrelationId(), async () => {
    try {
      return await tick({ now, redis, store, sleep, batchSize, pauseMs, notify });
    } catch (err) {
      logToFile('❌ TDE tick: the run stopped', { error: err && err.message }, 'error');
      return { outcome: 'error' };
    }
  });
}

module.exports = {
  run, tickTeacher, parseAct, liveVersion, slotMinutes, isDue, eventRows,
  LIVE_KEY, ACT_KEY, TICK_KEY, runMarkerKey, BATCH_SIZE, PAUSE_MS, DUE_WINDOW_MIN,
};
