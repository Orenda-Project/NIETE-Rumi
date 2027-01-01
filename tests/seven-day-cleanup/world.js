'use strict';
/**
 * A small world for the clean-up's tests: the shared table double, a file store that remembers what was deleted, and
 * seven_day_clear as the database does it (infrastructure/supabase/migrations/V1.10.23__seven_day_cleanup.sql): the patch
 * lands on the given rows, a row touched since it was read is left alone. Everything is made up.
 */
const { tableDouble } = require('../../bot/tests/helpers/table-double');

const DAY = 86400000;
const NOW = Date.parse('2027-03-10T22:00:00Z'); // 3 AM in Pakistan on 11 March
const ago = (days) => new Date(NOW - days * DAY).toISOString();
const uuid = (n) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const url = (key) => `https://files.example/bucket/${key}`;
const SPOKEN = 'Take out your books and open page twelve please. Who can tell me what an adjective is?';

function world({ tables = {}, files = {}, refuse = [], failTables = {}, noFunction = false } = {}) {
  const have = new Map(Object.entries(files)); const deleted = []; const cleared = [];
  const db = tableDouble({ users: [{ id: uuid(900) }], report_disputes: [], coach_visit_requests: [], ...tables }, { failTables,
    rpcs: {
      seven_day_clear: ({ p_table: table, p_ids: ids, p_patch: patch, p_seen: seen }) => {
        if (noFunction) return { data: null, error: { message: 'Could not find the function public.seven_day_clear' } };
        const rows = (db.tables[table] || []).filter((r) => ids.includes(r.id) && (!seen || r.updated_at === seen));
        rows.forEach((r) => Object.assign(r, patch));
        if (ids.length) cleared.push({ table, ids, patch, deletedBefore: [...deleted] });
        return { data: rows.length, error: null };
      },
    } });
  const r2 = {
    extractKeyFromUrl: (u) => { const m = /^https:\/\/files\.example\/bucket\/([^?]+)/.exec(u); if (m) return m[1]; if (/^https?:/.test(u)) throw new Error('not our bucket'); return u; },
    buildR2PublicUrl: url,
    listKeys: async (p) => [...have.keys()].filter((k) => k.startsWith(p)),
    listObjects: async (p) => [...have].filter(([k]) => k.startsWith(p)).map(([key, at]) => ({ key, lastModified: new Date(at) })),
    deleteKey: async (k) => { if (refuse.includes(k)) return false; have.delete(k); deleted.push(k); return true; },
  };
  const logs = []; const events = [];
  return { db, r2, deleted, cleared, have, logs, events, t: (name) => db.tables[name],
    deps: { supabase: db, r2, log: (...a) => logs.push(a), event: (name, data) => events.push([name, data]) } };
}

/** A finished lesson with a recording, its text, a report that quotes it and a talk with the teacher about it. */
const lesson = (n, over = {}) => ({
  id: uuid(n), user_id: uuid(900), status: 'completed', created_at: ago(9), completed_at: ago(9), updated_at: ago(9), observation_type: null,
  audio_url: url(`classroom_audio/${uuid(900)}/2027-03/${uuid(n)}_1.ogg`), audio_id: 'wa-1', audio_hash: `hash-${n}`, transcript_text: SPOKEN, tokens_raw: [{ text: 'Take' }],
  silence_markers: [{ prevText: 'please', gap: 3 }], voice_debrief_url: url(`voice_debriefs/${uuid(900)}/${uuid(n)}_debrief.mp3`),
  report_pdf_url: url(`reports/${uuid(900)}/${uuid(n)}_report.png`), classroom_photos: [{ url: url(`images/${uuid(900)}/${n}_1.jpeg`), mime: 'image/jpeg', uploaded_at: ago(9) }],
  analysis_data: { overall: 78, domains: { teaching: { score: 3, evidence: 'Who can tell me what an adjective is?' } }, tip: 'Wait three seconds after a question.' },
  conversation_state: { questions: [{ question: 'What went well?', answer: 'The children answered in full sentences today.' }] },
  autofill_analysis_data: null, prioritized_action: { action: 'Wait three seconds.' }, diarization_data: { speakers: 2 }, duplicate_of_session_id: null, ...over,
});
const filesOfLesson = (n) => Object.fromEntries([`classroom_audio/${uuid(900)}/2027-03/${uuid(n)}_1.ogg`, `voice_debriefs/${uuid(900)}/${uuid(n)}_debrief.mp3`,
  `reports/${uuid(900)}/${uuid(n)}_report.png`, `images/${uuid(900)}/${n}_1.jpeg`].map((k) => [k, NOW - 9 * DAY]));

module.exports = { world, lesson, filesOfLesson, uuid, url, ago, DAY, NOW, SPOKEN };
