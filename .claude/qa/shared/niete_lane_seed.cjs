'use strict';
/* niete_lane_seed.cjs — the lane data a few observe/coaching scenarios need and the mock lane's seed lacks
 * (bd-kbo9h0.31.7, bd-kbo9h0.31.9).
 *
 * Each builder returns the row a scenario's Given describes, shaped by the live schema (supabase/baseline/schema.sql:
 * users carries `name` and `phone_number`, a retired account `deleted_at` + `merged:<its own id>`). The client writes
 * ONLY to the run's own local database (E2E_ENV=local, db-target.cjs): on the shared sandbox these rows would reach
 * other testers' pickers and sweeps, so there it refuses and the scenario reports BLOCKED with that reason.
 * The driver that seeds a row deletes it again in a finally; the run's database is dropped at the end anyway.
 *
 * Test: node .claude/qa/shared/test_niete_lane_seed.js (a stand-in fetch, no database).
 */
const path = require('path');
const crypto = require('crypto');

const MARK = 'QA_E2E_LANE_SEED';                // coaching_sessions.lesson_plan_excerpt / own plan correlation_id
const OWN_TEMPLATE = 'qa-e2e';                  // niete_lp612_own_plans.template_version of a seeded plan

/** A PostgREST client on the run's own local database, or { refused } on any other. */
function laneClient(env = process.env, fetchImpl = globalThis.fetch, dbt) {
  let creds;
  try {
    const DBT = dbt || require(path.join(__dirname, '..', 'engine', 'bin', 'db-target.cjs'));
    creds = DBT.dbCreds(env);
  } catch (e) { return { refused: 'db-target.cjs unavailable: ' + String(e && e.message).slice(0, 120) }; }
  if (!creds || creds.kind !== 'local' || !creds.url || !creds.key) {
    return { refused: 'lane seeds are written only to the run\'s own local database (E2E_ENV=local); this run uses a shared one' };
  }
  const H = { apikey: creds.key, Authorization: `Bearer ${creds.key}`, 'Content-Type': 'application/json' };
  const call = async (method, p, body, prefer) => {
    const res = await fetchImpl(`${creds.url}/rest/v1/${p}`, {
      method, headers: prefer ? { ...H, Prefer: prefer } : H, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let json = null; try { json = text ? JSON.parse(text) : null; } catch (_) { json = null; }
    if (!res.ok) throw new Error(`${method} ${String(p).split('?')[0]} ${res.status}: ${text.slice(0, 200)}`);
    return json;
  };
  return {
    get: (p) => call('GET', p),
    insert: (table, rows) => call('POST', table, rows, 'return=representation'),
    patch: (p, body) => call('PATCH', p, body, 'return=representation'),
    del: (p) => call('DELETE', p, undefined, 'return=representation'),
  };
}

const iso = (ms) => new Date(ms).toISOString();

/** A retired twin of a teacher, as a fold leaves it: same name, school and role, deleted, number merged:<own id>. */
function mergedTwinRow({ name, schoolId, role = 'teacher', at = Date.now(), id = crypto.randomUUID() }) {
  return { id, name, role, school_id: schoolId, phone_number: `merged:${id}`, deleted_at: iso(at), deleted_reason: 'merged', deleted_by: MARK };
}

/** n extra teacher users at one school. Phones 92398 + the driver's last 6 digits + 2 digits: never a fixture
 *  teacher's (92399…) and never another slot's. */
function extraTeacherRows({ driver, schoolId, n }) {
  return Array.from({ length: n }, (_, i) => {
    const k = String(i + 1).padStart(2, '0');
    return { name: `E2E Teacher ${k}`, role: 'teacher', school_id: schoolId, phone_number: `92398${String(driver).slice(-6)}${k}` };
  });
}

/** A "Make my own" plan of a grades 1-5 lesson. A ready plan has a PDF under lp612/ (the table's CHECK); a failed or
 *  still-authoring one has none. */
function ownPlanRow({ userId, lessonId, status = 'ready', createdAt = Date.now(), id = crypto.randomUUID() }) {
  return { id, user_id: userId, lesson_id: lessonId, lang: 'en', template_version: OWN_TEMPLATE, answers: {}, status,
    r2_key: status === 'ready' ? `lp612/qa-e2e/${id}.pdf` : null, correlation_id: MARK,
    created_at: iso(createdAt), started_at: iso(createdAt), completed_at: status === 'ready' ? iso(createdAt) : null };
}

/** A lesson plan the teacher got on WhatsApp (lesson_plans), the row a 👍/👎 survey is answered on. No voice note:
 *  the survey's 👍 is then thanked with a 🙏, not asked the usage question. */
function lessonPlanRow({ userId, createdAt = Date.now() }) {
  return { user_id: userId, topic: 'Proper fractions, improper fractions & mixed numbers', grade: '4', subject: 'math',
    type: 'v8', status: 'completed', source: MARK, created_at: iso(createdAt),
    content: { trigger_mode: 'after_pdf_only', grade: 4, subject: 'math', chapter_number: 5, segment_number: 1 } };
}

/** Sessions waiting at the reflective step (conducting_conversation), idle for `hoursAgo` each, none reminded. */
function staleSessionRows({ userId, hoursAgo, now = Date.now() }) {
  return hoursAgo.map((h) => {
    const at = iso(now - h * 3600 * 1000);
    return { user_id: userId, status: 'conducting_conversation', created_at: at, lesson_plan_excerpt: MARK,
      conversation_state: { current_state: 'AWAITING_REFLECTION', last_interaction: at, questions_answered: 0 } };
  });
}

/** Move a seeded session `ms` further into the past (created_at, last interaction, reminder): the clock moving on. */
function agedBy(row, ms) {
  const back = (v) => (v ? iso(Date.parse(v) - ms) : v);
  const cs = row.conversation_state || {};
  return { created_at: back(row.created_at), reminder_sent_at: back(row.reminder_sent_at),
    conversation_state: { ...cs, last_interaction: back(cs.last_interaction), ...(cs.reminder_sent_at ? { reminder_sent_at: back(cs.reminder_sent_at) } : {}) } };
}

/** Her previous coaching session, finished, with "Yes, I'll try!" said to its commitment. */
function priorCommitmentRow({ userId, action, createdAt = Date.now() }) {
  return { user_id: userId, status: 'completed', created_at: iso(createdAt), completed_at: iso(createdAt), lesson_plan_excerpt: MARK,
    prioritized_action: { action, teacher_response: 'yes', responded_at: iso(createdAt) } };
}

/** A finished observation as an UNBOUND capture would leave it (user_id = the coach), report not yet sent: the
 *  analysis, form and debrief copied from a real one the run made. */
function bareObservationCopy(src, coachId) {
  const keep = { ...src };
  for (const k of ['id', 'created_at', 'updated_at', 'audio_hash', 'duplicate_of_session_id', 'reminder_sent_at']) delete keep[k];
  const ad = { ...(src.analysis_data || {}) };
  delete ad.teacher_delivery;
  return { ...keep, user_id: coachId, observer_user_id: coachId, analysis_data: ad, lesson_plan_excerpt: MARK };
}

module.exports = { MARK, OWN_TEMPLATE, laneClient, mergedTwinRow, extraTeacherRows, ownPlanRow, lessonPlanRow,
  staleSessionRows, agedBy, priorCommitmentRow, bareObservationCopy };
