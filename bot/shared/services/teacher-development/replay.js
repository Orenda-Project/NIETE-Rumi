'use strict';
/**
 * replay.js — run every teacher's FICO history through the engine in date order (bd-epxj54.3).
 * Pure functions (replayTeacher, replayAll, focusRow, eventRows, configFromRows) plus a CLI that reads the
 * anonymised snapshot (T01-T100) and writes tde_focus + tde_engine_events INTO THE SNAPSHOT. It touches no
 * database, sends nothing, and never writes to production.
 *
 *   node bot/shared/services/teacher-development/replay.js --snapshot <file.sqlite> [--run-id ID] [--as-of ISO]
 *
 * --as-of is the evaluation time for the closing tick (default: the newest report in the snapshot, so a teacher
 * stuck at the data cut is escalated as of that day, deterministically).
 */
const crypto = require('crypto');
const engine = require('./engine');

const uuidFrom = (s) => {
  const h = crypto.createHash('sha1').update(s).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

const byDate = (a, b) => (Date.parse(a.report_at) - Date.parse(b.report_at)) || String(a.report_id).localeCompare(String(b.report_id));

/** Oldest first, one step per report, then an optional closing tick at asOf. */
function replayTeacher(config, teacherId, reports, opts = {}) {
  const C = engine.prepareConfig(config);
  let state = engine.initialState();
  const events = [];
  const stamp = (evs) => evs.map((e) => ({ teacher_id: teacherId, run_id: opts.runId || null, ...e }));
  for (const r of [...reports].sort(byDate)) {
    const out = engine.step(state, r, C);
    state = out.state;
    events.push(...stamp(out.events));
  }
  if (opts.asOf) {
    const t = engine.tick(state, opts.asOf, C);
    state = t.state;
    events.push(...stamp(t.events));
  }
  return { teacher_id: teacherId, state, events, standings: engine.standingsFromState(state, C) };
}

/** byTeacher: { teacherId: [report] } -> { teacherId: result } */
function replayAll(config, byTeacher, opts = {}) {
  const out = {};
  for (const id of Object.keys(byTeacher).sort()) out[id] = replayTeacher(config, id, byTeacher[id], opts);
  return out;
}


/**
 * The reference for the nightly tick (queue #489): every teacher, night by night, calling the engine directly (no store, no service).
 * Each Pakistan date D from `from` to `to` (YYYY-MM-DD) is one night at 03:00 PKT: the reports that arrived since the last night are stepped in
 * date order, then the time rules run as of that instant. The tick service driven over the same history must produce exactly this
 * (tick-backfill.js compares them). opts: { from, to, act (default false), historySince, runId }.
 */
function replayDaily(config, byTeacher, opts = {}) {
  const { eventRows: rows } = require('./tick-rows');
  const { pktDate } = require('../nudges/pkt-time');
  const C = engine.prepareConfig(config);
  const historySince = opts.historySince || C.rule('ingest.history_since');
  const nights = [];
  for (let t = Date.parse(`${opts.from}T00:00:00+05:00`); pktDate(new Date(t)) <= opts.to; t += 86400000) nights.push(pktDate(new Date(t)));
  const out = {};
  for (const id of Object.keys(byTeacher).sort()) {
    const all = [...byTeacher[id]].sort(byDate);
    let state = engine.initialState();
    const events = [];
    for (const date of nights) {
      const now = new Date(`${date}T03:00:00+05:00`);
      const asOf = now.toISOString();
      const after = state.last_report_at || historySince;
      const night = [];
      for (const r of all) {
        if (Date.parse(r.report_at) <= Date.parse(after) || Date.parse(r.report_at) > Date.parse(asOf)) continue;
        const step = engine.step(state, r, C);
        if (step.skipped) continue;
        state = step.state;
        night.push(...step.events);
      }
      const t2 = engine.tick(state, asOf, C);
      state = t2.state;
      night.push(...t2.events);
      events.push(...rows(night, { tickDate: date, act: !!opts.act, runId: opts.runId || `replay-${date}` }));
    }
    out[id] = { teacher_id: id, state, events, standings: engine.standingsFromState(state, C) };
  }
  return out;
}

function focusRow(config, teacherId, state, runId, now) {
  const C = engine.prepareConfig(config);
  const f = state.focus;
  const t = now || state.last_report_at || new Date(0).toISOString();
  return {
    id: uuidFrom(`focus/${C.version}/${teacherId}`),
    config_version: C.version,
    teacher_id: teacherId,
    skill_code: f ? f.skill : null,
    level_at_start: f ? f.level_at_start : null,
    since: f ? f.since : null,
    sessions_since: f ? f.sessions : 0,
    return_queue: JSON.stringify(state.queue),
    state: JSON.stringify(state),
    run_id: runId || null,
    created_at: t,
    updated_at: t,
  };
}

function eventRows(config, events, now) {
  const C = engine.prepareConfig(config);
  return events.map((e, i) => ({
    id: uuidFrom(`event/${C.version}/${e.run_id}/${e.teacher_id}/${i}/${e.event_at}/${e.event_type}/${e.skill_code}`),
    config_version: C.version,
    teacher_id: e.teacher_id,
    event_type: e.event_type,
    skill_code: e.skill_code,
    event_at: e.event_at,
    dry_run: 1, // always: the table has CHECK (dry_run)
    payload: JSON.stringify(e.payload),
    run_id: e.run_id,
    created_at: now || e.event_at,
    updated_at: now || e.event_at,
  }));
}

/** Engine config (config_v1.json shape) from tde_ table rows (rule_value is JSON text). */
function configFromRows(rows) {
  return {
    version: rows.version,
    skills: rows.skills,
    indicator_skill_map: rows.indicator_skill_map,
    training_skill_map: rows.training_skill_map || [],
    level_bands: rows.level_bands,
    source_weights: rows.source_weights,
    engine_rules: rows.engine_rules.map((r) => ({ rule_key: r.rule_key, value: typeof r.rule_value === 'string' ? JSON.parse(r.rule_value) : r.rule_value })),
  };
}

// ---- CLI -------------------------------------------------------------------------------------------------------
function loadSnapshot(db) {
  const all = (sql) => db.prepare(sql).all().map((r) => ({ ...r }));
  const version = db.prepare('select version from tde_config_versions where active=1').get().version;
  const bool = (rows, cols) => rows.map((r) => { const o = { ...r }; for (const c of cols) o[c] = !!o[c]; return o; });
  const config = configFromRows({
    version,
    skills: all('select code, name_en, rank from tde_skills'),
    indicator_skill_map: all('select rubric, indicator, skill_code, weight from tde_indicator_skill_map'),
    training_skill_map: bool(all('select course_no, skill_code, is_home, confidence from tde_training_skill_map'), ['is_home']),
    level_bands: bool(all('select level, name_en, lower_bound, lower_inclusive, upper_bound, upper_inclusive from tde_level_bands'), ['lower_inclusive', 'upper_inclusive']),
    source_weights: bool(all('select source, weight, counted from tde_source_weights'), ['counted']),
    engine_rules: all('select rule_key, rule_value from tde_engine_rules'),
  });
  const byTeacher = {};
  for (const t of all('select teacher_id from snap_teachers order by teacher_id')) byTeacher[t.teacher_id] = [];
  for (const r of all('select report_id, teacher_id, source, rubric, report_at, levels_json from snap_reports')) {
    byTeacher[r.teacher_id].push({ report_id: r.report_id, source: r.source, rubric: r.rubric, report_at: r.report_at, levels: JSON.parse(r.levels_json) });
  }
  const asOfDefault = db.prepare('select max(report_at) m from snap_reports').get().m;
  return { config, byTeacher, asOfDefault };
}

function insertAll(db, table, rows) {
  if (!rows.length) return;
  const cols = Object.keys(rows[0]);
  const st = db.prepare(`insert into ${table} (${cols.join(',')}) values (${cols.map(() => '?').join(',')})`);
  for (const r of rows) st.run(...cols.map((c) => r[c]));
}

function main(argv) {
  const arg = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
  const file = arg('--snapshot');
  if (!file) { console.error('usage: replay.js --snapshot <file.sqlite> [--run-id ID] [--as-of ISO]'); return 2; }
  const { DatabaseSync } = require('node:sqlite'); // Node 22+; only the CLI needs it
  const db = new DatabaseSync(file);
  const { config, byTeacher, asOfDefault } = loadSnapshot(db);
  const asOf = arg('--as-of') || asOfDefault;
  const runId = arg('--run-id') || `replay-${asOf.slice(0, 10)}`;
  const results = replayAll(config, byTeacher, { runId, asOf });
  const version = engine.prepareConfig(config).version;
  const events = Object.values(results).flatMap((r) => r.events);
  db.exec('begin');
  db.prepare('delete from tde_focus where config_version=?').run(version);
  db.prepare('delete from tde_engine_events where config_version=?').run(version);
  insertAll(db, 'tde_focus', Object.values(results).map((r) => focusRow(config, r.teacher_id, r.state, runId, asOf)));
  insertAll(db, 'tde_engine_events', eventRows(config, events, asOf));
  db.exec('commit');
  const count = {};
  for (const e of events) count[e.event_type] = (count[e.event_type] || 0) + 1;
  const focused = Object.values(results).filter((r) => r.state.focus).length;
  console.log(JSON.stringify({ run_id: runId, as_of: asOf, teachers: Object.keys(results).length, with_focus: focused, events: events.length, by_type: count }, null, 2));
  return 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));

module.exports = { replayTeacher, replayAll, replayDaily, focusRow, eventRows, configFromRows, loadSnapshot };
