'use strict';
/**
 * messages-memory-store.js — the TDE messages store, in memory (queue #492). Same surface as messages-store.js (Supabase), so the service
 * runs with no database: the tests, and scripts/tde-messages-dry-run.js (which feeds it rows read from the database, read-only).
 */
function memoryMessagesStore({
  settings = {}, rules = [], enrolled = [], events = [], skills = [], teachers = {}, week = {}, nudges = {}, ledger = [], failTeacherRead = [],
} = {}) {
  const rows = ledger.map((r, i) => ({ id: r.id || `L${i}`, ...r }));
  let seq = rows.length;
  const store = {
    rows,
    reads: { events: 0, teacher: 0, week: 0 },
    async getSetting(key) { return Object.prototype.hasOwnProperty.call(settings, key) ? settings[key] : null; },
    async listRules() { return rules; },
    async listEnrolled() { return enrolled.map((t) => (typeof t === 'string' ? { teacher_id: t } : t)); },
    async recentEvents(_v, { sinceDate, includeDry }) {
      store.reads.events += 1;
      return events.filter((e) => e.tick_date >= sinceDate && (includeDry || e.dry_run === false));
    },
    async listSkills() { return skills; },
    async readTeacher(id) {
      store.reads.teacher += 1;
      if (failTeacherRead.includes(id)) throw new Error('teacher read failed');
      return teachers[id] || null;
    },
    async readWeek(_v, id) { store.reads.week += 1; return week[id] || { sessions: [], trainingDone: 0, now: null, then: null }; },
    async nudgeRows(id) { return nudges[id] || []; },
    async ledgerInsert(row) {
      const hit = rows.find((r) => r.config_version === row.config_version && r.teacher_id === row.teacher_id && r.message_kind === row.message_kind && r.message_key === row.message_key);
      if (hit) return { created: false, row: hit };
      seq += 1;
      const made = { id: `L${seq}`, status: 'planned', skip_reason: null, ...row };
      rows.push(made);
      return { created: true, row: made };
    },
    async ledgerOpen(version) { return rows.filter((r) => r.config_version === version && r.status === 'planned'); },
    async ledgerClaim(id) {
      const r = rows.find((x) => x.id === id);
      if (!r || r.status !== 'planned') return false;
      r.status = 'sending';
      return true;
    },
    async ledgerMark(id, status, patch = {}) {
      const r = rows.find((x) => x.id === id);
      if (!r) return false;
      Object.assign(r, patch, { status });
      return true;
    },
    async ledgerSentSince(version, id, fromDate) {
      return rows.filter((r) => r.config_version === version && r.teacher_id === id && r.status === 'sent' && r.sent_date >= fromDate);
    },
  };
  return store;
}

module.exports = { memoryMessagesStore };
