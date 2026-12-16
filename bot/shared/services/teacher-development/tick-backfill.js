'use strict';
/**
 * tick-backfill.js — the backfill of the TDE tick (queue #489): a history of teachers' FICO reports driven through the REAL tick service
 * (tickTeacher) night by night over an in-memory store, then compared with the reference replay (replay.replayDaily, which calls the engine
 * directly). The two must agree on every teacher's final state and every event: that is the proof the service's reading window, snapshot
 * round trip, idempotent re-run and upserts add nothing the engine did not decide. No database, no network, nothing sent.
 *
 *   node bot/shared/services/teacher-development/tick-backfill.js --snapshot <file.sqlite> [--from YYYY-MM-DD] [--to YYYY-MM-DD]
 *        [--act] [--out <report.json>]
 * The snapshot is the anonymised 100-teacher one (T01-T100); the config is the snapshot's active version with the live tick rules added
 * (tde-tick-defaults.js: the rows the migration seeds into live-1).
 */
const { memoryStore } = require('./tde-tick-memory-store');
const { pktDate } = require('../nudges/pkt-time');

const canon = (rows) => [...rows]
  .map((e) => ({ tick_date: e.tick_date, rule_key: e.rule_key, skill_code: e.skill_code || null, event_type: e.event_type, event_at: e.event_at, dry_run: e.dry_run, payload: JSON.parse(JSON.stringify(e.payload)) }))
  .sort((a, b) => (a.tick_date < b.tick_date ? -1 : a.tick_date > b.tick_date ? 1 : 0) || (a.rule_key < b.rule_key ? -1 : a.rule_key > b.rule_key ? 1 : 0) || String(a.skill_code).localeCompare(String(b.skill_code)));

function nightsBetween(from, to) {
  const out = [];
  for (let t = Date.parse(`${from}T00:00:00+05:00`); pktDate(new Date(t)) <= to; t += 86400000) out.push(pktDate(new Date(t)));
  return out;
}

/** opts: { config, byTeacher, from, to, act, repeatEachNight, historySince }. */
async function run(opts) {
  const { config, byTeacher, from, to, act = false, repeatEachNight = false, historySince } = opts;
  const { tickTeacher } = require('./tde-tick.service');
  const version = config.version;
  const ids = Object.keys(byTeacher).sort();
  const store = memoryStore({ config, version, enrolled: ids, reports: byTeacher });
  for (const date of nightsBetween(from, to)) {
    const now = new Date(`${date}T03:00:00+05:00`);
    for (const teacherId of ids) {
      const args = { store, config, version, teacherId, now, act, runId: `backfill-${date}`, historySince };
      await tickTeacher(args);
      if (repeatEachNight) await tickTeacher(args); // a re-run of the same night must change nothing
    }
  }
  const teachers = {};
  const focus = {};
  for (const id of ids) {
    const snaps = [...store.db.snapshots.values()].filter((s) => s.teacher_id === id).sort((a, b) => (a.tick_date < b.tick_date ? 1 : -1));
    const events = [...store.db.events.values()].filter((e) => e.teacher_id === id);
    teachers[id] = { teacher_id: id, state: snaps[0] ? JSON.parse(JSON.stringify(snaps[0].state)) : null, events: canon(events) };
    const f = store.db.focus.get(`${version}|${id}`);
    if (f) focus[id] = f;
  }
  return { teachers, asReplay: teachers, focus, focusRows: store.db.focus.size, eventRows: store.db.events.size, snapshots: store.db.snapshots.size };
}

/** { equal, teachers, differing: [teacher ids] }: reference replay (replayDaily) vs a backfill run. Compares final state and every event. */
function compare(ref, out) {
  const got = out.teachers || out;
  const differing = [];
  const ids = Object.keys(ref).sort();
  for (const id of ids) {
    const a = ref[id];
    const b = got[id];
    const same = b && JSON.stringify(a.state) === JSON.stringify(b.state) && JSON.stringify(canon(a.events)) === JSON.stringify(canon(b.events));
    if (!same) differing.push(id);
  }
  for (const id of Object.keys(got)) if (!ref[id]) differing.push(id);
  return { equal: differing.length === 0, teachers: ids.length, differing };
}

function summarise(ref) {
  const byType = {};
  let events = 0;
  let withFocus = 0;
  for (const r of Object.values(ref)) {
    events += r.events.length;
    if (r.state.focus) withFocus += 1;
    for (const e of r.events) byType[e.event_type] = (byType[e.event_type] || 0) + 1;
  }
  return { teachers: Object.keys(ref).length, with_focus: withFocus, events, by_type: byType };
}

async function main(argv) {
  const arg = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
  const file = arg('--snapshot');
  if (!file) { console.error('usage: tick-backfill.js --snapshot <file.sqlite> [--from D] [--to D] [--act] [--out report.json]'); return 2; }
  const replay = require('./replay');
  const { withLiveRules } = require('./tde-tick-defaults');
  const { DatabaseSync } = require('node:sqlite'); // Node 22+; only the CLI needs it
  const { config: base, byTeacher, asOfDefault } = replay.loadSnapshot(new DatabaseSync(file, { readOnly: true }));
  const config = withLiveRules(base);
  const dates = Object.values(byTeacher).flat().map((r) => pktDate(new Date(r.report_at))).sort();
  const from = arg('--from') || dates[0];
  const to = arg('--to') || pktDate(new Date(Date.parse(asOfDefault) + 86400000));
  const act = argv.includes('--act');
  const historySince = '1970-01-01T00:00:00Z'; // the snapshot already starts at the FICO v6 date
  const ref = replay.replayDaily(config, byTeacher, { from, to, act, historySince });
  const out = await run({ config, byTeacher, from, to, act, historySince });
  const cmp = compare(ref, out);
  const report = { snapshot: file.split('/').pop(), from, to, act, config_version: config.version, nights: nightsBetween(from, to).length, ...summarise(ref), compare: cmp, tde_focus_rows: out.focusRows, event_rows: out.eventRows };
  console.log(JSON.stringify(report, null, 2));
  if (arg('--out')) require('fs').writeFileSync(arg('--out'), `${JSON.stringify(report, null, 2)}\n`);
  return cmp.equal ? 0 : 1;
}

if (require.main === module) main(process.argv.slice(2)).then((c) => process.exit(c));

module.exports = { run, compare, summarise, nightsBetween, canon };
