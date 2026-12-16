'use strict';
// Test fakes for the TDE tick (queue #489). Not a test file. An in-memory store with the same surface as
// bot/shared/services/teacher-development/tde-tick-store.js, so the service, the replay and the backfill are tested on one contract.
const { cfg } = require('./helpers');

function fakeStore({ config = cfg, version = config.version, settings = {}, enrolled = [], reports = {}, failFetchFor = [] } = {}) {
  const db = {
    snapshots: new Map(), // `${v}|${teacher}|${date}` -> row
    events: new Map(), // `${v}|${teacher}|${date}|${rule}|${skill}` -> row
    focus: new Map(), // `${v}|${teacher}` -> row
    readings: new Map(), // `${v}|${session}|${skill}` -> row
    standings: new Map(), // `${v}|${teacher}|${skill}` -> row
  };
  const store = {
    db,
    reads: { config: 0, enrolled: 0, fetch: 0 },
    async getSetting(key) { return Object.prototype.hasOwnProperty.call(settings, key) ? settings[key] : null; },
    async getRule(v, key) { const r = config.engine_rules.find((x) => x.rule_key === key); return v === version && r ? r.value : undefined; },
    async loadConfig(v) { store.reads.config += 1; return v === version ? config : null; },
    async listEnrolled(v) { store.reads.enrolled += 1; return v === version ? enrolled.map((t) => (typeof t === 'string' ? { teacher_id: t } : t)) : []; },
    async loadSnapshot(v, teacher, beforeDate) {
      const rows = [...db.snapshots.values()].filter((s) => s.config_version === v && s.teacher_id === teacher && s.tick_date < beforeDate);
      rows.sort((a, b) => (a.tick_date < b.tick_date ? 1 : -1));
      return rows[0] ? { tick_date: rows[0].tick_date, state: JSON.parse(JSON.stringify(rows[0].state)) } : null;
    },
    async loadAnySnapshot(teacher, notVersion) {
      const rows = [...db.snapshots.values()].filter((s) => s.config_version !== notVersion && s.teacher_id === teacher);
      rows.sort((a, b) => (a.tick_date < b.tick_date ? 1 : -1));
      return rows[0] ? { config_version: rows[0].config_version, tick_date: rows[0].tick_date, state: JSON.parse(JSON.stringify(rows[0].state)) } : null;
    },
    async fetchReports(teacher, { afterIso, uptoIso }) {
      store.reads.fetch += 1;
      if (failFetchFor.includes(teacher)) throw new Error('reports read failed');
      return (reports[teacher] || []).filter((r) => (!afterIso || Date.parse(r.report_at) > Date.parse(afterIso)) && Date.parse(r.report_at) <= Date.parse(uptoIso))
        .sort((a, b) => Date.parse(a.report_at) - Date.parse(b.report_at));
    },
    async saveTeacher(v, teacher, out) {
      db.snapshots.set(`${v}|${teacher}|${out.snapshot.tick_date}`, { config_version: v, teacher_id: teacher, ...out.snapshot });
      for (const e of out.events) db.events.set(`${v}|${teacher}|${e.tick_date}|${e.rule_key}|${e.skill_code || ''}`, { config_version: v, teacher_id: teacher, ...e });
      if (out.focus) db.focus.set(`${v}|${teacher}`, { config_version: v, teacher_id: teacher, ...out.focus });
      for (const r of out.readings || []) db.readings.set(`${v}|${r.session_id}|${r.skill_code}`, { config_version: v, teacher_id: teacher, ...r });
      for (const s of out.standings || []) db.standings.set(`${v}|${teacher}|${s.skill_code}`, { config_version: v, teacher_id: teacher, ...s });
    },
  };
  return store;
}

function fakeRedis() {
  const m = new Map();
  return {
    m,
    isAvailable: () => true,
    async get(k) { return m.has(k) ? m.get(k) : null; },
    async set(k, v) { m.set(k, v); return true; },
    async setNX(k, v) { if (!m.has(k)) m.set(k, v); return true; },
  };
}

module.exports = { fakeStore, fakeRedis };
