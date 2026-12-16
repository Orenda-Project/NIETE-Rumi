'use strict';
/**
 * tde-tick-memory-store.js — the nightly tick's store, in memory (queue #489). Same surface as tde-tick-store.js (the Supabase one), so the
 * tick service can be driven with no database: by the tests, and by the backfill that replays a snapshot day by day (tick-backfill.js).
 * Nothing here touches a network or a file.
 */
function memoryStore({ config, version = config.version, settings = {}, enrolled = [], reports = {}, failFetchFor = [] } = {}) {
  const db = {
    snapshots: new Map(), // `${v}|${teacher}|${date}` -> row
    events: new Map(), // `${v}|${teacher}|${date}|${rule}|${skill}` -> row
    focus: new Map(), // `${v}|${teacher}` -> row
    readings: new Map(), // `${v}|${session}|${skill}` -> row
    standings: new Map(), // `${v}|${teacher}|${skill}` -> row
  };
  const byTeacher = new Map(); // teacher -> snapshot rows (an index: the backfill ticks a hundred teachers for months)
  const store = {
    db,
    reads: { config: 0, enrolled: 0, fetch: 0 },
    async getSetting(key) { return Object.prototype.hasOwnProperty.call(settings, key) ? settings[key] : null; },
    async getRule(v, key) { const r = config.engine_rules.find((x) => x.rule_key === key); return v === version && r ? r.value : undefined; },
    async loadConfig(v) { store.reads.config += 1; return v === version ? config : null; },
    async listEnrolled(v) { store.reads.enrolled += 1; return v === version ? enrolled.map((t) => (typeof t === 'string' ? { teacher_id: t } : t)) : []; },
    async loadSnapshot(v, teacher, beforeDate) {
      const rows = (byTeacher.get(teacher) || []).filter((s) => s.config_version === v && s.tick_date < beforeDate);
      const best = rows.reduce((m, s) => (!m || s.tick_date > m.tick_date ? s : m), null);
      return best ? { tick_date: best.tick_date, state: JSON.parse(JSON.stringify(best.state)) } : null;
    },
    async loadAnySnapshot(teacher, notVersion) {
      const rows = (byTeacher.get(teacher) || []).filter((s) => s.config_version !== notVersion);
      const best = rows.reduce((m, s) => (!m || s.tick_date > m.tick_date ? s : m), null);
      return best ? { config_version: best.config_version, tick_date: best.tick_date, state: JSON.parse(JSON.stringify(best.state)) } : null;
    },
    async fetchReports(teacher, { afterIso, uptoIso }) {
      store.reads.fetch += 1;
      if (failFetchFor.includes(teacher)) throw new Error('reports read failed');
      return (reports[teacher] || []).filter((r) => (!afterIso || Date.parse(r.report_at) > Date.parse(afterIso)) && Date.parse(r.report_at) <= Date.parse(uptoIso))
        .sort((a, b) => Date.parse(a.report_at) - Date.parse(b.report_at));
    },
    async saveTeacher(v, teacher, out) {
      const snap = { config_version: v, teacher_id: teacher, ...out.snapshot };
      const key = `${v}|${teacher}|${out.snapshot.tick_date}`;
      const list = byTeacher.get(teacher) || [];
      const at = list.findIndex((x) => x.config_version === v && x.tick_date === snap.tick_date);
      if (at >= 0) list[at] = snap; else list.push(snap);
      byTeacher.set(teacher, list);
      db.snapshots.set(key, snap);
      for (const e of out.events) db.events.set(`${v}|${teacher}|${e.tick_date}|${e.rule_key}|${e.skill_code || ''}`, { config_version: v, teacher_id: teacher, ...e });
      if (out.focus) db.focus.set(`${v}|${teacher}`, { config_version: v, teacher_id: teacher, ...out.focus });
      for (const r of out.readings || []) db.readings.set(`${v}|${r.session_id}|${r.skill_code}`, { config_version: v, teacher_id: teacher, ...r });
      for (const s of out.standings || []) db.standings.set(`${v}|${teacher}|${s.skill_code}`, { config_version: v, teacher_id: teacher, ...s });
    },
  };
  return store;
}


module.exports = { memoryStore };
