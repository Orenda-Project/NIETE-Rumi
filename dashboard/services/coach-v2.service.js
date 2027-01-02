/**
 * bd-o15qnr.3 — the coach app v2's read side (behind app_settings.portal_coach_v2).
 *
 * Every number is computed from tables that already exist; nothing new is
 * stored (Rule 15, schema checked live 2026-10-06):
 *   observation_schedules      a coach's visits (scheduled_for, scheduled_slot, status, session_id)
 *   coaching_sessions          HITL = observation_type 'leader_observation' (observer_user_id is
 *                              the coach, user_id the observed teacher); DC = a teacher's own
 *                              recording (observation_type null)
 *   teacher_training_progress  completed_at per module, so "last training" is max(completed_at)
 *   leader_schools             the coach's schools
 *   the patch resolver         the coach's teachers and their lifetime counts
 *
 * Scores are framework-agnostic percentages via getOverall, counted only for
 * observations that reached review (TERMINAL — the same rule the patch and the
 * Observations page use). A visit still in flight counts as a visit, never as a
 * score.
 *
 * `query` is injected ((sql, params) => Promise<{rows}>) like every leader-*
 * service, so this is unit-testable without a live DB.
 */

const { getOverall } = require('./coaching-frameworks.service');
// bd-pni007 — an FDE (obs612) visit's result as every portal surface shows it (pure; frameworks/obs612 data only).
const { portalSummary } = require('../../bot/shared/services/observe/obs612/view');
// bd-o15qnr.45 — the fine step the observation page shows (pure, no requires), for a list row's stage.
const { observeStep, talkOf } = require('../../bot/shared/services/observe/portal-observe-step');
const { getPatchTeachers } = require('./leader-patch.service');
const { regionSetOf, madeByPrincipal } = require('../lib/coach-card-principals');
const { ACTIVITY_CTE } = require('./lp-activity.service');
// bd-o15qnr.23: "today" is the day in Pakistan, not the UTC date — overdue, Home's
// today, the week and the team schedule all count from it.
const { karachiToday } = require('../lib/visit-time');
const { searchSchools } = require('../../bot/shared/utils/school-search');

const TERMINAL_STATUSES = ['completed', 'observer_review_complete'];
/** The report has reached the teacher (bot portal-observe.service REPORT_OUT). */
const REPORT_OUT = ['sent', 'awaiting_teacher_tap', 'operator_review'];
/** The teaching levels a coach may set, in canonical order (bot: utils/teacher-level VALID_LEVELS). */
const TEACHING_LEVELS = ['PRIMARY', 'MIDDLE', 'HIGH'];
const DEAD_STATUSES = ['failed', 'cancelled'];
/**
 * bd-f5a245 (queue #245) — the statuses the bot's portal-observe-step calls `stopped` (its STOPPED set): nothing works on
 * the observation any more. stepOf names them so too, so /coach/observation and /leader/observe say the same thing.
 */
const STOPPED_STATUSES = ['cancelled', 'abandoned', 'failed'];
const SCHOOL_VISIT_WINDOW_DAYS = 90;

/**
 * bd-o15qnr.30 (queue #214) — the debrief is due 3 school days after the visit (#188's LOCK round, v7), then it leaves
 * Needs you. School days are Monday to Saturday. The portal's coach/flow/debriefDue.ts is the twin (a test holds the
 * two in step).
 */
const DEBRIEF_SCHOOL_DAYS = 3;
const PK_DAY = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' });

/** The visit's day (YYYY-MM-DD) → the day its debrief is due (YYYY-MM-DD); Sunday is not a school day. */
function debriefDueDay(visitDay, schoolDays = DEBRIEF_SCHOOL_DAYS) {
  const d = new Date(`${visitDay}T00:00:00Z`);
  let left = schoolDays;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (d.getUTCDay() !== 0) left -= 1;
  }
  return d.toISOString().slice(0, 10);
}

/**
 * bd-o15qnr.55 (queue #363) — a Feedback Form (step `draft`) stays in Needs you 7 CALENDAR days after the visit, then it
 * leaves (the operator, 3 Dec: "1 week"). It stays in History and still opens. Production had 145 Forms by 61 observers,
 * the oldest 51 days, because nothing aged a Form out.
 */
const FORM_DAYS = 7;

/** The visit's day (YYYY-MM-DD) → the last day its Form is in Needs you (YYYY-MM-DD). */
function formDueDay(visitDay, days = FORM_DAYS) {
  const d = new Date(`${visitDay}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The Pakistan day (YYYY-MM-DD) of a timestamp; null when unknown. */
function pkDayOf(value) {
  if (!value) return null;
  const at = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(at.getTime())) return null;
  const parts = PK_DAY.formatToParts(at);
  const get = (t) => parts.find((p) => p.type === t).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/**
 * bd-o15qnr.30 (queue #214) — why a session row must not be offered to this reader, or null when it may.
 *
 *   no_teacher             the row names no observed teacher: getCoachObservation refuses it (404)
 *   teacher_not_in_patch   its teacher is not in the reader's patch now (moved, removed, a test school she left):
 *                          getCoachObservation refuses it (404) — the operator's 4 Oct "Pending debrief", 21 Nov
 *
 * The page's own guard, as one predicate, so a list can never offer a row its page refuses.
 */
function refusedBecause(r, patchIds) {
  if (!r.user_id) return 'no_teacher';
  if (!patchIds.has(r.user_id)) return 'teacher_not_in_patch';
  return null;
}

/** A Debrief (step talk) past its due day — it leaves Needs you, stays in History and still opens. */
function debriefPastDue(r, step, today) {
  if (step !== 'talk') return false;
  const visitDay = pkDayOf(r.created_at);
  return !!visitDay && today > debriefDueDay(visitDay);
}

/** bd-o15qnr.55 — a Feedback Form past its 7 days: it leaves Needs you, stays in History and still opens. */
function formPastDue(r, step, today) {
  if (step !== 'draft') return false;
  const visitDay = pkDayOf(r.created_at);
  return !!visitDay && today > formDueDay(visitDay);
}

/**
 * bd-o15qnr.53 (queue #246) — a report she has not sent (step `report`, still hers) past the same due day: it leaves
 * Needs you like the Debrief and a stopped analysis (one rule for everything in Needs you), stays in History and still
 * opens. A send already running (stage `sending`) is the system's, In progress whatever its age, so it is never late.
 * Production had 715 debriefed, unsent reports by switch accounts back to August (most closed by the bot's undelivered
 * chaser, gave_up_at); without this they would all be in Needs you.
 */
function reportPastDue(r, step, today) {
  if (step !== 'report' || stageOf(r) === 'sending') return false;
  const visitDay = pkDayOf(r.created_at);
  return !!visitDay && today > debriefDueDay(visitDay);
}

/**
 * bd-f5a245 (queue #245) — why a stopped analysis (step `stopped`) no longer sits in Needs you, or null while it does:
 *
 *   stopped_past_due   3 school days after the visit, like a late debrief (the same due day)
 *   stopped_redone     she has observed that teacher again since (a later observation that is not cancelled): the new
 *                      visit is the one to follow
 *
 * It stays in History either way, and its page still opens.
 */
function stoppedLeaves(r, step, today, liveRows) {
  if (step !== 'stopped') return null;
  const visitDay = pkDayOf(r.created_at);
  if (visitDay && today > debriefDueDay(visitDay)) return 'stopped_past_due';
  const at = Date.parse(r.created_at);
  const again = liveRows.some((o) => o.id !== r.id && o.user_id === r.user_id && o.status !== 'cancelled'
    && Date.parse(o.created_at) > at);
  return again ? 'stopped_redone' : null;
}

/**
 * bd-o15qnr.30 — the stale-item rules (switch on, `v7`): the rows a list may show and the ones it holds back, with why.
 * `open` = every live row the observation page serves; `waitingOk(row, step)` = may it sit in Needs you.
 */
function staleRules(liveRows, patch, today) {
  const patchIds = new Set(patch.map((t) => t.rumiUserId).filter(Boolean));
  const withheld = [];
  const open = [];
  for (const r of liveRows) {
    const why = refusedBecause(r, patchIds);
    if (why) withheld.push({ id: r.id, reason: why });
    else open.push(r);
  }
  const late = new Set();
  for (const r of open) {
    const step = stepOf(r);
    const why = debriefPastDue(r, step, today) ? 'debrief_past_due'
      : reportPastDue(r, step, today) ? 'report_past_due'
        : formPastDue(r, step, today) ? 'form_past_due'
        : stoppedLeaves(r, step, today, liveRows);
    if (why) { withheld.push({ id: r.id, reason: why }); late.add(r.id); }
  }
  return { open, withheld, waitingOk: (r) => !late.has(r.id) };
}

/**
 * bd-f5a245 — the rows a list reads. Off: as before, failed and cancelled are not visits. On (`v7`): only a cancelled one
 * is dropped (she cancelled it); a failed or abandoned one is hers to act on, so Needs you and History list it.
 */
function liveRowsOf(rows, v7) {
  return (rows || []).filter((r) => (v7 ? r.status !== 'cancelled' : !DEAD_STATUSES.includes(r.status)));
}

/**
 * What sits in Needs you: the Feedback Form, the Debrief, and (switch on) a stopped analysis (bd-f5a245) and a report she
 * has not sent (bd-o15qnr.53, queue #246: the debrief is done, "Send the report" is hers — no report started, the preview
 * ready or being made, or the send failed). Once she has pressed Send (stage `sending`) it is In progress, not hers.
 * `stage` is the row's stageOf (needed for `report` only).
 */
function needsHer(step, v7, stage) {
  if (step === 'draft' || step === 'talk') return true;
  if (!v7) return false;
  return step === 'stopped' || (step === 'report' && stage !== 'sending');
}

/** bd-o15qnr.53 — Needs you's one order, whatever waits (Form, Debrief, Send report, stopped): the one waiting longest first. */
function oldestFirst(a, b) {
  const at = (r) => { const t = Date.parse(isoStamp(r.createdAt || r.created_at) || ''); return Number.isNaN(t) ? Infinity : t; };
  const d = at(a) - at(b);
  return Number.isNaN(d) || d === 0 ? 0 : d;
}

/**
 * A coach observation started in the PORTAL can be opened in the portal; one
 * captured on WhatsApp cannot (the portal's observation view refuses it).
 * Kept in step with bot/shared/services/coaching/portal-coaching.service.js
 * PORTAL_KEY_RX — a test reads the bot source and compares the two.
 */
const PORTAL_KEY_RX = /\/classroom_audio\/[^/]+\/\d{4}-\d{2}\/portal_[A-Za-z0-9-]+\.[a-z0-9]+$/;

// ── SQL ──────────────────────────────────────────────────────────────────────
//
// analysis_data is never pulled whole (Class R: the 24/25-Aug wedge was full
// analysis_data pulls): only ->'scores' (what getOverall reads) and, for a
// report's name, ->'teacher_delivery', rebuilt into the same shape.
//
// DATE columns come back ::text. node-pg turns a DATE into a JS Date at LOCAL
// midnight, and toISOString() then moves it a day back on any server east of
// UTC (found live on a PKT machine: two 2026-10-05 visits counted on 10-04).

const SQL = {
  // bd-w0zbbe: whether each holding names a school — its school_id, or (a holding written before school_id existed) a
  // school whose EMIS key is the holding's key. The August test fixtures 'test:9001'/'test:9002' name none; the bot
  // already drops them (patch-resolver), and here they showed as two empty schools no visit could be booked at.
  LEADER_SCHOOLS: `
    SELECT ls.school_ext_id, ls.school_name, ls.emis,
           (ls.school_id IS NOT NULL
            OR EXISTS (SELECT 1 FROM schools s WHERE 'niete:' || s.emis = ls.school_ext_id)) AS names_a_school
    FROM leader_schools ls
    WHERE ls.leader_user_id = $1
    ORDER BY ls.school_name ASC NULLS LAST
  `,

  // Every HITL visit of these teachers, by any coach; failed/cancelled never count.
  // bd-o15qnr.9: id, observer (and name), debrief status and audio key too, for
  // the Visit page's Last visit row ("HITL · You", "Report sent", opens or not).
  // observer_role: whether a principal made the visit (madeByPrincipal, in loadTeachers).
  TEACHER_FACTS: `
    SELECT c.id, c.user_id, c.created_at, c.status, c.debrief_status, c.audio_url,
           c.observer_user_id, ou.name AS observer_name, ou.role AS observer_role,
           jsonb_build_object('scores', c.analysis_data->'scores',
                              'teacher_delivery', jsonb_build_object('status', c.analysis_data->'teacher_delivery'->'status')) AS analysis_data
    FROM coaching_sessions c
    LEFT JOIN users ou ON ou.id = c.observer_user_id
    WHERE c.user_id = ANY($1::uuid[])
      AND c.observation_type = 'leader_observation'
      AND c.status NOT IN ('failed', 'cancelled')
  `,

  // Which of these people (peopleInRegions) are at a school in a listed region ($2: trimmed, lower-case names).
  TEACHING_PRINCIPALS: `
    SELECT u.id
    FROM users u JOIN schools sch ON sch.id = u.school_id
    WHERE u.id = ANY($1::uuid[]) AND lower(btrim(sch.region)) = ANY($2::text[])
  `,

  TEACHER_TRAINING: `
    SELECT user_id, max(completed_at) AS last_training_at
    FROM teacher_training_progress
    WHERE user_id = ANY($1::uuid[])
    GROUP BY user_id
  `,

  // THIS coach's observations. The schedule join mirrors
  // leader-observations.service: LATERAL + LIMIT 1 because markDone stamps
  // session_id on every matching upcoming row.
  COACH_SESSIONS: `
    SELECT c.id, c.user_id, c.created_at, c.status, c.debrief_status, c.audio_url,
           jsonb_build_object('scores', c.analysis_data->'scores',
                              'teacher_delivery', c.analysis_data->'teacher_delivery',
                              'observer_debrief', jsonb_build_object(
                                'audio_id', c.analysis_data->'observer_debrief'->'audio_id',
                                'audio_r2_key', c.analysis_data->'observer_debrief'->'audio_r2_key',
                                'too_short_at', c.analysis_data->'observer_debrief'->'too_short_at',
                                'failed_at', c.analysis_data->'observer_debrief'->'failed_at',
                                'feedback_failed_at', c.analysis_data->'observer_debrief'->'feedback_failed_at',
                                'duplicate_refused_at', c.analysis_data->'observer_debrief'->'duplicate_refused_at',
                                'feedback', jsonb_typeof(c.analysis_data->'observer_debrief'->'feedback') = 'object'),
                              'obs612', jsonb_build_object('rubric_id', c.analysis_data->'obs612'->'rubric_id',
                                                           'result', c.analysis_data->'obs612'->'result',
                                                           'grade', c.analysis_data->'obs612'->'grade',
                                                           'subject', c.analysis_data->'obs612'->'subject'),
                              'observed_lesson', c.analysis_data->'observed_lesson') AS analysis_data,
           u.name           AS teacher_name,
           u.phone_number   AS teacher_phone,
           os.teacher_name  AS sched_teacher_name,
           os.school_name   AS sched_school_name,
           os.school_ext_id AS sched_school_ext_id,
           os.teacher_ext_id AS sched_teacher_ext_id
    FROM coaching_sessions c
    LEFT JOIN users u ON u.id = c.user_id
    LEFT JOIN LATERAL (
      SELECT s.teacher_name, s.school_name, s.school_ext_id, s.teacher_ext_id
      FROM observation_schedules s
      WHERE s.session_id = c.id
      ORDER BY s.updated_at DESC NULLS LAST
      LIMIT 1
    ) os ON true
    WHERE c.observer_user_id = $1 AND c.observation_type = 'leader_observation'
    ORDER BY c.created_at DESC
  `,

  // Her visits in [from, to], plus every still-upcoming visit before today (overdue).
  MY_SCHEDULES: `
    SELECT id, leader_user_id, teacher_name, school_name, school_ext_id, teacher_ext_id,
           scheduled_for::text AS scheduled_for, scheduled_slot, status, session_id
    FROM observation_schedules
    WHERE leader_user_id = $1 AND status <> 'cancelled'
      AND ((scheduled_for BETWEEN $2::date AND $3::date)
           OR (status = 'upcoming' AND scheduled_for < $4::date))
    ORDER BY scheduled_for ASC, scheduled_slot ASC NULLS LAST, created_at ASC
  `,

  // bd-o15qnr.8 — her next upcoming visit on or after today, whatever its date
  // (the Observe hub's "Next: …" chip). Overdue ones (before today) are not "next".
  NEXT_VISIT: `
    SELECT id, leader_user_id, teacher_name, school_name, school_ext_id, teacher_ext_id,
           scheduled_for::text AS scheduled_for, scheduled_slot, status, session_id
    FROM observation_schedules
    WHERE leader_user_id = $1 AND status = 'upcoming' AND scheduled_for >= $2::date
    ORDER BY scheduled_for ASC, scheduled_slot ASC NULLS LAST, created_at ASC
    LIMIT 1
  `,

  // bd-o15qnr.20 — "Lesson plans opened": the distinct plans one teacher used,
  // all time, through lp-activity's OWN definition (portal opens + plans that
  // reached her on WhatsApp — the count her Home shows). $1 user, $2/$3 null.
  LP_OPENED: `
    WITH ${ACTIVITY_CTE}
    SELECT count(DISTINCT kind || ':' || ref) AS n FROM lp_activity
  `,

  SCHEDULE_BY_ID: `
    SELECT id, leader_user_id, teacher_name, school_name, school_ext_id, teacher_ext_id,
           scheduled_for::text AS scheduled_for, scheduled_slot, status, session_id
    FROM observation_schedules
    WHERE id = $1::uuid
    LIMIT 1
  `,

  // bd-f5a245 — the observation a done visit made, just enough for stepOf (switch on): a visit whose analysis stopped is
  // not "Done".
  VISIT_SESSION: `
    SELECT id, status, debrief_status,
           jsonb_build_object('teacher_delivery', jsonb_build_object('status', analysis_data->'teacher_delivery'->'status')) AS analysis_data
    FROM coaching_sessions
    WHERE id = $1::uuid AND observation_type = 'leader_observation'
    LIMIT 1
  `,

  TEACHER_HISTORY: `
    SELECT id, created_at, status, debrief_status, observation_type, observer_user_id, audio_url,
           jsonb_build_object('scores', analysis_data->'scores',
                              'teacher_delivery', jsonb_build_object('status', analysis_data->'teacher_delivery'->'status')) AS analysis_data
    FROM coaching_sessions
    WHERE user_id = $1::uuid AND status NOT IN ('failed', 'cancelled')
    ORDER BY created_at DESC
    LIMIT 30
  `,

  // The team view: every coach in the deployment, or one ($last = coach id).
  TEAM_TOTALS: `
    SELECT count(*) FILTER (WHERE scheduled_for = $1::date)                     AS today,
           count(*) FILTER (WHERE scheduled_for BETWEEN $2::date AND $3::date)  AS week,
           count(*) FILTER (WHERE scheduled_for BETWEEN $4::date AND $5::date)  AS month
    FROM observation_schedules
    WHERE status <> 'cancelled' AND ($6::uuid IS NULL OR leader_user_id = $6::uuid)
  `,

  TEAM_DAYS: `
    SELECT scheduled_for::text AS day, count(*) AS n
    FROM observation_schedules
    WHERE status <> 'cancelled' AND scheduled_for BETWEEN $1::date AND $2::date
      AND ($3::uuid IS NULL OR leader_user_id = $3::uuid)
    GROUP BY scheduled_for
  `,

  TEAM_VISITS: `
    SELECT s.id, s.leader_user_id, s.teacher_name, s.school_name, s.scheduled_slot, s.status,
           u.name AS coach_name
    FROM observation_schedules s
    LEFT JOIN users u ON u.id = s.leader_user_id
    WHERE s.status <> 'cancelled' AND s.scheduled_for = $1::date
      AND ($2::uuid IS NULL OR s.leader_user_id = $2::uuid)
    ORDER BY s.scheduled_slot ASC NULLS LAST, u.name ASC
    LIMIT 2000
  `,

  COACHES: `
    SELECT id, name FROM users WHERE role = 'coach' ORDER BY name ASC NULLS LAST
  `,

  // bd-o15qnr.10 — one HITL observation, for its read-only report. The caller
  // re-checks that its teacher is in the coach's patch before serving it.
  OBSERVATION_BY_ID: `
    SELECT id, created_at, status, debrief_status, observation_type, user_id, observer_user_id, audio_url,
           analysis_data->'scores'                AS scores,
           analysis_data->>'executive_summary'    AS summary,
           analysis_data->'teacher_delivery'      AS delivery,
           analysis_data->>'framework'            AS framework,
           analysis_data->'obs612'                AS obs612
    FROM coaching_sessions
    WHERE id = $1::uuid AND observation_type = 'leader_observation'
    LIMIT 1
  `,

  // bd-o15qnr.13 — her teaching levels for Edit teacher's multi-select, from
  // users.teacher_level (bd-60095), the column staging and main carry.
  TEACHER_LEVELS: `
    SELECT teacher_level FROM users WHERE id = $1::uuid LIMIT 1
  `,

  USER_NAME: `
    SELECT name FROM users WHERE id = $1::uuid LIMIT 1
  `,
};

// ── small helpers ────────────────────────────────────────────────────────────

function isoDay(value) {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

function isoStamp(value) {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

function addDays(day, n) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Whole days from `from` (a date or timestamp) to `today` (YYYY-MM-DD); null when unknown. */
function daysSince(from, today) {
  const day = isoDay(from);
  if (!day) return null;
  const ms = Date.parse(`${today}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`);
  return Number.isNaN(ms) ? null : Math.max(0, Math.round(ms / 86400000));
}

/** Monday to Sunday around `day`. */
function weekBounds(day) {
  const d = new Date(`${day}T00:00:00Z`);
  const back = (d.getUTCDay() + 6) % 7; // Monday = 0
  const from = addDays(day, -back);
  return { from, to: addDays(from, 6) };
}

function monthBounds(day) {
  const [y, m] = day.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, '0');
  return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, '0')}` };
}

function round1(n) {
  return n == null ? null : Math.round(n * 10) / 10;
}

function mean(values) {
  const xs = values.filter((v) => typeof v === 'number' && !Number.isNaN(v));
  return xs.length ? round1(xs.reduce((a, b) => a + b, 0) / xs.length) : null;
}

function scoreOf(row) {
  if (!row || !TERMINAL_STATUSES.includes(row.status) || !row.analysis_data) return null;
  const o = getOverall(row.analysis_data);
  return o && o.percentage != null ? o.percentage : null;
}

function emisOf(schoolExtId) {
  if (!schoolExtId) return null;
  const s = String(schoolExtId);
  const code = s.includes(':') ? s.slice(s.lastIndexOf(':') + 1) : s;
  return code.trim() || null;
}

/** "HH:MM" sorts as time; anything else (null, a legacy word) after the times. */
function slotKey(slot) {
  return /^\d{2}:\d{2}$/.test(String(slot || '')) ? String(slot) : '~';
}

function digitsOf(s) {
  return String(s || '').replace(/\D/g, '');
}

/** A searched phone in any local form, as the E.164-without-plus the users table holds. */
function normalisePhone(digits) {
  if (digits.startsWith('0')) return `92${digits.slice(1)}`;
  if (digits.length === 10 && digits.startsWith('3')) return `92${digits}`;
  return digits;
}

/**
 * The report rows that match what the coach typed, in their own order: her teacher's or her school's name, with case,
 * spaces and punctuation not mattering and the words in any order (bd-bfagiy: "i103", "I 10 3", "tahira i-10/3"); or,
 * with four digits or more, the teacher's phone typed any local way. A name with digits in it ("No.2 G-10/2") is still
 * searched as a name.
 */
function filterReports(rows, query) {
  const digits = digitsOf(query);
  const byPhone = (r) => {
    if (digits.length < 4) return false;
    const phone = digitsOf(r.teacherPhone);
    return !!phone && (phone.includes(normalisePhone(digits)) || phone.includes(digits));
  };
  const byName = new Set(searchSchools(rows, query, (r) => ({ names: [r.teacherName, r.schoolName] })));
  return rows.filter((r) => byPhone(r) || byName.has(r));
}

// ── teachers: the patch plus the three new numbers ──────────────────────────

// bd-33wxxi.4 — `role` 'principal' (the principal app's observation screens) reads her own school (leader-patch's
// principal entry, users.school_id); every coach read passes nothing and stays 'coach'.
// `principalsApart` (principals_visible_regions, read by the route): at a school in one of these regions an observation a
// principal made, or a person's of themselves, is not a coach's visit: not in the count, the average or the last visit, as
// on the School card. A principal's latest visit to someone else is still said, on its own (daysSincePrincipalVisit, only on
// a teacher who has one). No region = every visit, as before.
async function loadTeachers(query, leaderUserId, today, role = 'coach', principalsApart = []) {
  const patch = await getPatchTeachers(query, leaderUserId, { role });
  const ids = [...new Set(patch.map((t) => t.rumiUserId).filter(Boolean))];

  const facts = new Map();
  const training = new Map();
  const leftOut = new Map(); // finished visits not counted, per teacher
  const principalLast = new Map(); // a principal's latest visit, per teacher
  if (ids.length) {
    const [f, t] = await Promise.all([
      query(SQL.TEACHER_FACTS, [ids]),
      query(SQL.TEACHER_TRAINING, [ids]),
    ]);
    const ofSelf = (r) => !!r.observer_user_id && r.observer_user_id === r.user_id;
    const notCoach = (r) => madeByPrincipal(r) || ofSelf(r);
    const apart = await peopleInRegions(query, (f.rows || []).filter(notCoach).map((r) => r.user_id), principalsApart);
    for (const r of f.rows || []) {
      if (notCoach(r) && apart.has(r.user_id)) {
        // The patch's own count (p.observations) holds the finished ones.
        if (TERMINAL_STATUSES.includes(r.status)) leftOut.set(r.user_id, (leftOut.get(r.user_id) || 0) + 1);
        const at = isoStamp(r.created_at);
        if (!ofSelf(r) && at > (principalLast.get(r.user_id) || '')) principalLast.set(r.user_id, at);
        continue;
      }
      if (!facts.has(r.user_id)) facts.set(r.user_id, []);
      facts.get(r.user_id).push(r);
    }
    for (const r of t.rows || []) training.set(r.user_id, r.last_training_at);
  }

  const teachers = patch.map((p) => {
    const mine = (p.rumiUserId && facts.get(p.rumiUserId)) || [];
    const latest = mine.reduce((acc, r) => (!acc || isoStamp(r.created_at) > isoStamp(acc.created_at) ? r : acc), null);
    const lastTrainingAt = (p.rumiUserId && training.get(p.rumiUserId)) || null;
    return {
      teacherExtId: p.teacherExtId,
      name: p.name,
      phone: p.phone,
      onRumi: p.onRumi,
      rumiUserId: p.rumiUserId,
      schoolName: p.schoolName,
      emis: p.emis,
      schoolExtId: p.emis ? `niete:${p.emis}` : null,
      hitl: leftOut.has(p.rumiUserId) ? Math.max(0, p.observations - leftOut.get(p.rumiUserId)) : p.observations,
      dc: p.coachingSessions,
      avgHitl: mean(mine.map(scoreOf)),
      lastVisitAt: latest ? isoStamp(latest.created_at) : null,
      daysSinceVisit: latest ? daysSince(latest.created_at, today) : null,
      lastVisitScore: latest ? scoreOf(latest) : null,
      ...(principalLast.has(p.rumiUserId) ? { daysSincePrincipalVisit: daysSince(principalLast.get(p.rumiUserId), today) } : {}),
      lastTrainingAt: isoStamp(lastTrainingAt),
      daysSinceTraining: lastTrainingAt ? daysSince(lastTrainingAt, today) : null,
      trainingModules: p.trainingModules,
      examsGenerated: p.examsGenerated,
      // bd-o15qnr.11 — shown (not edited) on Edit teacher
      isPrincipal: !!p.isPrincipal,
      // bd-sf8ioj — the person reading: a principal who holds her own school is in her own patch. People and Edit
      // teacher keep her (15 Sep rule); New visit and her own Schedule visit leave her out (queue #199).
      isSelf: !!p.rumiUserId && String(p.rumiUserId) === String(leaderUserId),
      // bd-ewbzns.1 — her teaching levels (users.teacher_level), for the Primary / Middle / High filter
      levels: p.levels || [],
      scores: mine.map(scoreOf).filter((s) => s != null),
      latest,
    };
  });
  return teachers;
}

/** Which of these people (users.id) are at a school in one of `list`'s regions. Nobody, and no read, when either is empty. */
async function peopleInRegions(query, userIds, list) {
  const regions = [...regionSetOf(list)];
  const ids = regions.length ? [...new Set(userIds)] : [];
  if (!ids.length) return new Set();
  const { rows } = await query(SQL.TEACHING_PRINCIPALS, [ids, regions]);
  return new Set((rows || []).map((r) => r.id));
}

/**
 * The principals who count as teachers here: those at a school in one of `principalRegions` (app_settings
 * coach_card_principals_teach_regions, read by the route), so My schools and Home agree with the School card. No region
 * listed, or no principal in the patch: nobody, and nothing is read.
 *
 * @param {Array<{isPrincipal?: boolean, rumiUserId?: string}>} people
 * @returns {Promise<Set<string>>} users.id
 */
async function teachingPrincipals(query, people, principalRegions) {
  return peopleInRegions(query, people.filter((t) => t.isPrincipal && t.rumiUserId).map((t) => t.rumiUserId), principalRegions);
}

/** Is this person one of the school's teachers, for a count or an average? */
const countsAsTeacher = (t, teaching) => !t.isPrincipal || teaching.has(t.rumiUserId);

/** bd-o15qnr.20 — the plans one teacher has used (null when she is not on Rumi). */
async function lpOpenedOf(query, teacher) {
  if (!teacher || !teacher.rumiUserId) return null;
  const { rows } = await query(SQL.LP_OPENED, [teacher.rumiUserId, null, null]);
  return Number((rows && rows[0] && rows[0].n) || 0);
}

/** Strip the internal `scores` list and `latest` row before a teacher leaves the service. */
function publicTeacher(t) {
  if (!t) return t;
  const { scores, latest, ...rest } = t;
  return rest;
}

/** bd-o15qnr.9 — her latest HITL visit, as the Visit page's Last visit row shows it. */
function lastVisitOf(teacher, leaderUserId) {
  const r = teacher && teacher.latest;
  if (!r) return null;
  const audio = r.audio_url ? String(r.audio_url).split('?')[0] : '';
  return {
    id: r.id || null,
    date: isoStamp(r.created_at),
    score: scoreOf(r),
    step: stepOf(r),
    byMe: !!r.observer_user_id && r.observer_user_id === leaderUserId,
    observerName: r.observer_name || null,
    portal: PORTAL_KEY_RX.test(audio),
  };
}

// ── report classification ───────────────────────────────────────────────────

/** The report's own status, from whichever slice the row's query carries. */
function deliveryStatusOf(r) {
  const td = r.delivery || (r.analysis_data || {}).teacher_delivery || {};
  return td.status || null;
}

/**
 * Where an observation stands for the coach: analysing · draft · talk · report · sent · stopped.
 * bd-15y1pc — the bot's portal-observe-step, read coarsely (a test holds the
 * two in step): a debrief that is done with no report out is `report`, never
 * `sent` — the teacher does not have it yet. A row with no debrief status at
 * all predates the debrief: reviewed was the end of it then, so it stays `sent`.
 * bd-f5a245 — failed, abandoned or cancelled is `stopped`, as the bot says (it read `analysing`: a failed analysis
 * looked as if it were still running).
 */
function stepOf(r) {
  if (STOPPED_STATUSES.includes(r.status)) return 'stopped';
  // bd-ra8xu.40 — 'obs612_form': an FDE (obs612) visit's form waits for the coach (portal-observe-step reads it so).
  if (r.status === 'awaiting_observer_review' || r.status === 'observe2_checked' || r.status === 'obs612_form') return 'draft';
  if (r.status === 'observer_review_complete' && r.debrief_status === 'pending') return 'talk';
  if (r.status === 'observer_review_complete' && r.debrief_status === 'done') {
    return REPORT_OUT.includes(deliveryStatusOf(r)) ? 'sent' : 'report';
  }
  if (TERMINAL_STATUSES.includes(r.status)) return 'sent';
  return 'analysing';
}

/**
 * bd-o15qnr.39 — her debrief is in and the Digital Coach is listening (the bot's `listening`, read the bot's way:
 * portal-observe-step talkOf; a test holds the two in step). Only for a `talk` row; a too-short, failed or refused talk
 * is hers again. COACH_SESSIONS carries these flags only (never the transcript); a row without them is not listening.
 */
function debriefListening(r) {
  const o = (r.analysis_data || {}).observer_debrief || {};
  if (stepOf(r) !== 'talk') return false;
  if (o.feedback) return true;
  if (!(o.audio_id || o.audio_r2_key)) return false;
  return !(o.too_short_at || o.failed_at || o.feedback_failed_at);
}

/**
 * bd-o15qnr.45 (queue #240) — the step the observation page shows (the bot's portal-observe-step), from the list read's
 * slices: analysing · draft · talk · listening · feedback · report · sending · waiting_teacher · sent · done. The Form's
 * statuses read as stepOf reads them (observe2_checked, an FDE form) so the two never disagree on `draft`.
 */
function stageOf(r) {
  if (stepOf(r) === 'draft') return 'draft';
  const ad = r.analysis_data || {};
  const td = ad.teacher_delivery || {};
  return observeStep({
    status: r.status,
    debriefStatus: r.debrief_status,
    deliveryStatus: deliveryStatusOf(r),
    sendRequested: !!td.send_requested_at,
    talk: talkOf(ad.observer_debrief),
  }).step;
}

/**
 * bd-o15qnr.45 — Observe's In progress (switch on): started, not finished, and not waiting on her. Her own steps (the
 * Form, the Debrief, Send report) are Needs you's or the visit's; the debrief being analysed stays in Needs you (the
 * operator approved its "Debrief: analysing" line there, bd-o15qnr.39).
 */
const IN_PROGRESS_STAGES = new Set(['analysing', 'sending', 'waiting_teacher']);

/**
 * bd-o15qnr.45 (the operator 23 Nov ~23:20: each card shows the grade and subject, never the rubric) — the class the visit
 * named: an FDE / FICO 6-12 visit's own block, else the grades 1-5 class named on Check and send (observed_lesson,
 * bd-o15qnr.40.7). The subject is a key (english, maths …); the page has the words. Nothing named: nulls.
 */
function classOf(analysis) {
  const a = analysis && typeof analysis === 'object' ? analysis : {};
  const fromObs = a.obs612 && typeof a.obs612 === 'object' ? a.obs612 : {};
  const fromLesson = a.observed_lesson && typeof a.observed_lesson === 'object' ? a.observed_lesson : {};
  const gradeOf = (g) => { const n = Number(g); return Number.isInteger(n) && n >= 1 && n <= 12 ? n : null; };
  const subjectOf = (x) => (typeof x === 'string' && /^[a-z_]{2,32}$/.test(x.trim().toLowerCase()) ? x.trim().toLowerCase() : null);
  const fdeGrade = gradeOf(fromObs.grade);
  const src = fdeGrade !== null ? fromObs : fromLesson;
  return { grade: gradeOf(src.grade), subject: subjectOf(src.subject) };
}

/** bd-pni007 — an FDE visit's list row: the tool, its result and the label ('FDE v1'); null for every other row. */
function obs612Row(analysis) {
  const s = portalSummary(analysis);
  return s ? { label: s.label, toolName: s.toolName, result: s.result } : null;
}

function shapeReport(r, leaderUserId, teacherByUser) {
  const selfOwned = r.user_id && r.user_id === leaderUserId;
  const delivered = ((r.analysis_data || {}).teacher_delivery || {}).teacher_name;
  const patchTeacher = !selfOwned && r.user_id ? teacherByUser.get(r.user_id) : null;
  const audio = r.audio_url ? String(r.audio_url).split('?')[0] : '';
  return {
    id: r.id,
    createdAt: isoStamp(r.created_at),
    teacherName: r.sched_teacher_name || delivered || (selfOwned ? null : r.teacher_name) || null,
    teacherPhone: (selfOwned ? r.sched_teacher_ext_id : r.teacher_phone) || r.sched_teacher_ext_id || null,
    teacherExtId: r.sched_teacher_ext_id || (patchTeacher && patchTeacher.teacherExtId) || null,
    schoolName: r.sched_school_name || (patchTeacher && patchTeacher.schoolName) || null,
    schoolExtId: r.sched_school_ext_id || (patchTeacher && patchTeacher.schoolExtId) || null,
    status: r.status,
    step: stepOf(r),
    score: scoreOf(r),
    portal: PORTAL_KEY_RX.test(audio),
    obs612: obs612Row(r.analysis_data),
    listening: debriefListening(r),
    stage: stageOf(r),
    ...classOf(r.analysis_data),
  };
}

// ── public API ───────────────────────────────────────────────────────────────

/** The Teachers and Schools tabs. */
/** bd-w0zbbe — her holdings that name a school (SQL.LEADER_SCHOOLS names_a_school); a row without the flag is kept. */
function holdingsNamingASchool(res) {
  return ((res && res.rows) || []).filter((s) => s.names_a_school !== false);
}

async function getCoachPeople(query, leaderUserId, opts = {}) {
  const today = opts.today || karachiToday();
  const [teachers, schoolsRes, sessionsRes] = await Promise.all([
    loadTeachers(query, leaderUserId, today, 'coach', opts.visiblePrincipalRegions),
    query(SQL.LEADER_SCHOOLS, [leaderUserId]),
    query(SQL.COACH_SESSIONS, [leaderUserId]),
  ]);

  const teaching = await teachingPrincipals(query, teachers, opts.principalRegions);
  const teacherByUser = new Map(teachers.filter((t) => t.rumiUserId).map((t) => [t.rumiUserId, t]));
  const since = addDays(today, -SCHOOL_VISIT_WINDOW_DAYS);
  const visitsBySchool = new Map();
  for (const r of sessionsRes.rows || []) {
    if (DEAD_STATUSES.includes(r.status)) continue;
    const t = r.user_id ? teacherByUser.get(r.user_id) : null;
    const key = r.sched_school_ext_id || (t && t.schoolExtId);
    if (!key) continue;
    if (!visitsBySchool.has(key)) visitsBySchool.set(key, []);
    visitsBySchool.get(key).push(r);
  }

  const schools = holdingsNamingASchool(schoolsRes).map((s) => {
    const key = s.school_ext_id;
    const emis = s.emis || emisOf(key);
    const own = teachers.filter((t) => t.schoolExtId === key || (emis && t.emis === emis));
    // bd-17v39c.4.16 — "N teachers", the Teachers number and the avg are role teacher only, as on
    // the School card since #44; principals stay in the people list (Edit teacher needs them).
    // Except where principals teach (teachingPrincipals), as on the card since #383.
    const taught = own.filter((t) => countsAsTeacher(t, teaching));
    const visits = visitsBySchool.get(key) || [];
    const latest = visits.reduce((acc, r) => (!acc || isoStamp(r.created_at) > isoStamp(acc.created_at) ? r : acc), null);
    return {
      schoolExtId: key,
      emis,
      name: s.school_name || null,
      teachers: taught.length,
      visits: visits.filter((r) => isoDay(r.created_at) >= since).length,
      daysSinceVisit: latest ? daysSince(latest.created_at, today) : null,
      avgHitl: mean(taught.flatMap((t) => t.scores)),
    };
  });

  // `teaches`: only on a principal who counts, so every other answer is exactly as it was.
  const people = teachers.map((t) => (teaching.has(t.rumiUserId) ? { ...publicTeacher(t), teaches: true } : publicTeacher(t)));
  return { teachers: people, schools };
}

/** One school (by EMIS) and its teachers; null when it is not one of hers. */
async function getCoachSchool(query, leaderUserId, emis, opts = {}) {
  const { teachers, schools } = await getCoachPeople(query, leaderUserId, opts);
  const school = schools.find((s) => s.emis === String(emis));
  if (!school) return null;
  return {
    school,
    teachers: teachers.filter((t) => t.schoolExtId === school.schoolExtId || t.emis === school.emis),
  };
}

/** One teacher in her patch: numbers, history (HITL + DC), next visit; null otherwise. */
async function getCoachTeacher(query, leaderUserId, teacherExtId, opts = {}) {
  const today = opts.today || karachiToday();
  const teachers = await loadTeachers(query, leaderUserId, today, 'coach', opts.visiblePrincipalRegions);
  const teacher = teachers.find((t) => t.teacherExtId === teacherExtId);
  if (!teacher) return null;

  const [historyRes, schedRes, lpOpened] = await Promise.all([
    teacher.rumiUserId ? query(SQL.TEACHER_HISTORY, [teacher.rumiUserId]) : Promise.resolve({ rows: [] }),
    query(SQL.MY_SCHEDULES, [leaderUserId, today, addDays(today, 120), today]),
    lpOpenedOf(query, teacher),
  ]);
  const history = (historyRes.rows || []).map((r) => historyRow(r, leaderUserId));
  const next = (schedRes.rows || []).find((r) => r.status === 'upcoming' && r.teacher_ext_id === teacherExtId
    && isoDay(r.scheduled_for) >= today);
  // Primary / Middle / High only — early years is not a teacher level (operator).
  let levels = [];
  if (teacher.rumiUserId) {
    const lv = await query(SQL.TEACHER_LEVELS, [teacher.rumiUserId]);
    const raw = ((lv.rows || [])[0] || {}).teacher_level;
    const have = new Set((Array.isArray(raw) ? raw : []).map((b) => String(b || '').trim().toUpperCase()));
    levels = TEACHING_LEVELS.filter((b) => have.has(b));
  }
  return {
    teacher: { ...publicTeacher(teacher), levels, lpOpened },
    history,
    nextVisit: next ? shapeVisit(next, today) : null,
  };
}

/**
 * bd-o15qnr.10 — one History row and what it opens.
 *
 *   'observe' — her own portal-started observation: its existing page, which
 *               shows the step it is at (portal-observe.service `loadOwn`
 *               opens only these);
 *   'report'  — any other HITL whose report is out: the v2 read-only report;
 *   null      — a HITL still at draft/talk on WhatsApp, and every DC session
 *               (a DC report is the teacher's own: /coaching-session/:id).
 */
function historyRow(r, leaderUserId) {
  const hitl = r.observation_type === 'leader_observation';
  const step = hitl ? stepOf(r) : null;
  const audio = r.audio_url ? String(r.audio_url).split('?')[0] : '';
  const ownPortal = hitl && r.observer_user_id === leaderUserId && PORTAL_KEY_RX.test(audio);
  let open = null;
  if (ownPortal) open = 'observe';
  else if (hitl && step === 'sent') open = 'report';
  return {
    id: r.id,
    date: isoStamp(r.created_at),
    kind: hitl ? 'HITL' : 'DC',
    score: scoreOf(r),
    step,
    open,
  };
}

/**
 * bd-o15qnr.10 / bd-o15qnr.19 — one HITL observation for the v2 observation
 * page: when it was, where it stands (step, and whether it is her own portal
 * observation — the portal can take only those through each step), the Digital
 * Coach score (the draft's, before her check) and the final score, its summary,
 * who observed, the lesson audio key and — once the report is out — the stored
 * key of the report image the teacher received (the route signs both). Null
 * unless the observation's teacher is in this coach's patch, the same guard as
 * getCoachTeacher. Before bd-o15qnr.19 only sent reports were served.
 * For a principal (`role`) it must also be one they made.
 */
async function getCoachObservation(query, leaderUserId, sessionId, opts = {}) {
  const today = opts.today || karachiToday();
  const res = await query(SQL.OBSERVATION_BY_ID, [sessionId]);
  const row = (res.rows || [])[0];
  if (!row || !row.user_id) return null;
  const self = !!row.observer_user_id && row.observer_user_id === leaderUserId;
  // A principal's list (getCoachReports) holds the observations they made, so the page of one does too.
  if (opts.role === 'principal' && !self) return null;
  const step = stepOf(row);

  const teachers = await loadTeachers(query, leaderUserId, today, opts.role || 'coach');
  const teacher = teachers.find((t) => t.rumiUserId && t.rumiUserId === row.user_id);
  if (!teacher) return null;

  let observerName = null;
  if (row.observer_user_id) {
    const n = await query(SQL.USER_NAME, [row.observer_user_id]);
    observerName = ((n.rows || [])[0] || {}).name || null;
  }
  const sent = step === 'sent';
  const delivery = sent ? (row.delivery || {}) : {};
  const audio = row.audio_url ? String(row.audio_url).split('?')[0] : '';
  const overall = row.scores ? getOverall({ scores: row.scores }) : null;
  return {
    id: row.id,
    date: isoStamp(row.created_at),
    step,
    // bd-f5a245 — a stopped one she cancelled herself (the page keeps "Observation stopped"); failed / abandoned read false.
    cancelled: row.status === 'cancelled',
    portal: PORTAL_KEY_RX.test(audio),
    mine: self,
    score: scoreOf({ status: row.status, analysis_data: { scores: row.scores } }),
    dcScore: overall && overall.percentage != null ? overall.percentage : null,
    summary: row.summary || null,
    // bd-f5a245 — schoolExtId: a stopped visit's "Upload again" books the same teacher at the same school.
    teacher: { name: teacher.name, teacherExtId: teacher.teacherExtId, schoolName: teacher.schoolName, schoolExtId: teacher.schoolExtId },
    observer: { self, name: observerName },
    sentAt: delivery.sent_at || delivery.send_requested_at || null,
    caption: delivery.caption || null,
    reportKey: delivery.report_key || null,
    audioKey: row.audio_url || null,
    // bd-pni007 — an FDE visit: its result, rows and the coach's feedback (never a FICO score); null otherwise.
    obs612: portalSummary({ framework: row.framework, obs612: row.obs612 }),
  };
}

function shapeVisit(r, today) {
  const scheduledFor = isoDay(r.scheduled_for);
  return {
    id: r.id,
    teacherName: r.teacher_name || null,
    schoolName: r.school_name || null,
    schoolExtId: r.school_ext_id || null,
    teacherExtId: r.teacher_ext_id || null,
    scheduledFor,
    scheduledSlot: r.scheduled_slot || null,
    status: r.status,
    sessionId: r.session_id || null,
    overdue: r.status === 'upcoming' && !!scheduledFor && scheduledFor < today,
  };
}

function byWhen(a, b) {
  if (a.scheduledFor !== b.scheduledFor) return a.scheduledFor < b.scheduledFor ? -1 : 1;
  const ka = slotKey(a.scheduledSlot);
  const kb = slotKey(b.scheduledSlot);
  return ka === kb ? 0 : (ka < kb ? -1 : 1);
}

/** My schedule: visits in [from, to] and the overdue ones. */
async function getCoachSchedule(query, leaderUserId, opts = {}) {
  const today = opts.today || karachiToday();
  const week = weekBounds(today);
  const from = opts.from || week.from;
  const to = opts.to || week.to;
  const { rows } = await query(SQL.MY_SCHEDULES, [leaderUserId, from, to, today]);
  const all = (rows || []).map((r) => shapeVisit(r, today));
  return {
    from,
    to,
    overdue: all.filter((v) => v.overdue).sort(byWhen),
    visits: all.filter((v) => !v.overdue && v.scheduledFor >= from && v.scheduledFor <= to).sort(byWhen),
  };
}

/** Home: today's visits (the next upcoming one is `current`), her next visit on any day, and the tile numbers. */
async function getCoachHome(query, leaderUserId, opts = {}) {
  const today = opts.today || karachiToday();
  const [schedule, sessionsRes, patch, schoolsRes, nextRes] = await Promise.all([
    getCoachSchedule(query, leaderUserId, { today }),
    query(SQL.COACH_SESSIONS, [leaderUserId]),
    getPatchTeachers(query, leaderUserId, { role: 'coach' }),
    query(SQL.LEADER_SCHOOLS, [leaderUserId]),
    query(SQL.NEXT_VISIT, [leaderUserId, today]),
  ]);
  const teaching = await teachingPrincipals(query, patch, opts.principalRegions);
  const nextRow = nextRes && nextRes.rows && nextRes.rows[0];
  const todays = schedule.visits.filter((v) => v.scheduledFor === today);
  const currentId = (todays.find((v) => v.status === 'upcoming') || {}).id;
  let live = liveRowsOf(sessionsRes.rows, opts.v7);
  // bd-o15qnr.30 — switch on: the tile numbers count what the lists show (staleRules).
  let waitingOk = () => true;
  if (opts.v7) ({ open: live, waitingOk } = staleRules(live, patch, today));
  const steps = live.map((r) => (waitingOk(r) ? stepOf(r) : 'late'));
  return {
    today: todays.map((v) => ({ ...v, current: v.id === currentId })),
    next: nextRow ? shapeVisit(nextRow, today) : null,
    counts: {
      week: schedule.visits.length,
      overdue: schedule.overdue.length,
      // bd-o15qnr.53 — a report she has not sent counts too (switch on), as Needs you lists it.
      waiting: live.filter((r, i) => needsHer(steps[i], opts.v7, opts.v7 ? stageOf(r) : null)).length,
      inProgress: steps.filter((s) => s === 'analysing').length,
      // bd-17v39c.4.16 — the same total as the Teachers tab's number: teachers only, never a principal.
      teachers: patch.filter((t) => countsAsTeacher(t, teaching)).length,
      schools: holdingsNamingASchool(schoolsRes).length,
    },
  };
}

/**
 * bd-o15qnr.21 — what waits on HER (the pending banner on every v2 page): the
 * observations at the Feedback Form (draft) or Debrief (talk) step — Home's own
 * waiting rule — newest first, with their ids. The existing COACH_SESSIONS
 * query only; nothing new is read.
 */
async function getCoachPending(query, leaderUserId, opts = {}) {
  const { rows } = await query(SQL.COACH_SESSIONS, [leaderUserId]);
  let live = liveRowsOf(rows, opts.v7);
  // bd-o15qnr.30 — switch on: the banner counts what Needs you shows (staleRules); off: one query, as before.
  let waitingOk = () => true;
  let withheld;
  if (opts.v7) {
    const patch = await getPatchTeachers(query, leaderUserId, { role: opts.role || 'coach' });
    ({ open: live, waitingOk, withheld } = staleRules(live, patch, opts.today || karachiToday()));
  }
  // bd-o15qnr.53 — switch on: a report she has not sent too, as Needs you lists it.
  const ids = live
    .filter((r) => needsHer(stepOf(r), opts.v7, opts.v7 ? stageOf(r) : null) && waitingOk(r))
    .map((r) => r.id);
  return withheld ? { waiting: ids.length, ids, withheld } : { waiting: ids.length, ids };
}

/** One schedule entry of hers, with the teacher's numbers; null for anyone else's. */
async function getCoachVisit(query, leaderUserId, scheduleId, opts = {}) {
  const today = opts.today || karachiToday();
  const { rows } = await query(SQL.SCHEDULE_BY_ID, [scheduleId]);
  const row = rows && rows[0];
  if (!row || row.leader_user_id !== leaderUserId) return null;
  const teachers = await loadTeachers(query, leaderUserId, today, 'coach', opts.visiblePrincipalRegions);
  const teacher = teachers.find((t) => t.teacherExtId === row.teacher_ext_id) || null;
  const lpOpened = await lpOpenedOf(query, teacher);
  const visit = shapeVisit(row, today);
  // bd-f5a245 (switch on) — where the observation this visit made stands (null: none yet), so a visit whose analysis
  // stopped says so instead of "Done". Off: as before, no extra read.
  if (opts.v7) {
    const s = row.session_id ? ((await query(SQL.VISIT_SESSION, [row.session_id])).rows || [])[0] : null;
    visit.sessionStep = s ? stepOf(s) : null;
  }
  return {
    visit,
    teacher: teacher ? { ...publicTeacher(teacher), lpOpened } : null,
    lastVisit: lastVisitOf(teacher, leaderUserId),
  };
}

/** The team: totals, a count per day of the week, the day's visits grouped by time. */
async function getTeamSchedule(query, opts = {}) {
  const today = opts.today || karachiToday();
  const date = opts.date || today;
  const coachId = opts.coachId || null;
  const week = weekBounds(today);
  const month = monthBounds(today);
  const shown = weekBounds(date);

  const [totalsRes, daysRes, visitsRes, coachesRes] = await Promise.all([
    query(SQL.TEAM_TOTALS, [today, week.from, week.to, month.from, month.to, coachId]),
    query(SQL.TEAM_DAYS, [shown.from, shown.to, coachId]),
    query(SQL.TEAM_VISITS, [date, coachId]),
    query(SQL.COACHES, []),
  ]);

  const t = (totalsRes.rows && totalsRes.rows[0]) || {};
  const counts = new Map((daysRes.rows || []).map((r) => [isoDay(r.day), Number(r.n) || 0]));
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(shown.from, i);
    return { date: d, count: counts.get(d) || 0 };
  });

  const groups = [];
  const bySlot = new Map();
  for (const r of visitsRes.rows || []) {
    const slot = r.scheduled_slot || null;
    if (!bySlot.has(slot)) {
      const g = { slot, visits: [] };
      bySlot.set(slot, g);
      groups.push(g);
    }
    bySlot.get(slot).visits.push({
      id: r.id,
      coachId: r.leader_user_id,
      coachName: r.coach_name || null,
      mine: !!opts.me && r.leader_user_id === opts.me,
      teacherName: r.teacher_name || null,
      schoolName: r.school_name || null,
      status: r.status,
      done: r.status === 'done',
    });
  }
  groups.sort((a, b) => {
    const ka = slotKey(a.slot);
    const kb = slotKey(b.slot);
    return ka === kb ? 0 : (ka < kb ? -1 : 1);
  });

  return {
    date,
    totals: { today: Number(t.today) || 0, week: Number(t.week) || 0, month: Number(t.month) || 0 },
    days,
    groups,
    coaches: (coachesRes.rows || []).map((c) => ({ id: c.id, name: c.name || null, me: c.id === opts.me })),
  };
}

/** Reports: waiting for her, in progress, then every observation (search + pages). */
async function getCoachReports(query, leaderUserId, opts = {}) {
  const page = Math.max(1, Number(opts.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(opts.pageSize) || 30));
  const [sessionsRes, patch] = await Promise.all([
    query(SQL.COACH_SESSIONS, [leaderUserId]),
    getPatchTeachers(query, leaderUserId, { role: opts.role || 'coach' }),
  ]);
  const teacherByUser = new Map(patch.filter((t) => t.rumiUserId).map((t) => [t.rumiUserId, {
    teacherExtId: t.teacherExtId, schoolName: t.schoolName, schoolExtId: t.emis ? `niete:${t.emis}` : null,
  }]));
  let live = liveRowsOf(sessionsRes.rows, opts.v7);
  // bd-o15qnr.30 (queue #214) — switch on (`v7`): Needs you and Analysing never offer a row the observation page refuses,
  // and a Debrief past its due day leaves Needs you. History (`all`) keeps every row, as today. Off: as before.
  let toDo = (r) => !!r;
  let withheld;
  if (opts.v7) {
    const rules = staleRules(live, patch, opts.today || karachiToday());
    const open = new Set(rules.open.map((r) => r.id));
    withheld = rules.withheld;
    toDo = (r) => open.has(r.id) && rules.waitingOk(r);
  }
  const notToDo = new Set(live.filter((r) => !toDo(r)).map((r) => r.id));
  const shaped = live.map((r) => shapeReport(r, leaderUserId, teacherByUser));

  const q = String(opts.q || '').trim();
  let matched = shaped;
  if (q) matched = filterReports(shaped, q);

  const out = {
    // bd-f5a245 — switch on: a stopped analysis too (hers: upload the lesson again). bd-o15qnr.53 (queue #246) — and a
    // report she has not sent ("Send report"), in ONE order: the one waiting longest first. Off: as before.
    waiting: (() => {
      const w = shaped.filter((r) => needsHer(r.step, opts.v7, r.stage) && !notToDo.has(r.id));
      return opts.v7 ? w.sort(oldestFirst) : w;
    })(),
    // bd-o15qnr.45 — switch on: everything under way that does not wait on her (Observe's In progress); off: as before.
    inProgress: shaped.filter((r) => (opts.v7 ? IN_PROGRESS_STAGES.has(r.stage) : r.step === 'analysing') && !notToDo.has(r.id)),
    all: {
      total: matched.length,
      page,
      pageSize,
      items: matched.slice((page - 1) * pageSize, page * pageSize),
    },
  };
  // What was held back and why, for the route to log (never sent to the page).
  if (withheld) out.withheld = withheld;
  return out;
}

module.exports = {
  SQL,
  filterReports,
  PORTAL_KEY_RX,
  weekBounds,
  monthBounds,
  getCoachPeople,
  getCoachSchool,
  getCoachTeacher,
  getCoachObservation,
  getCoachPending,
  getCoachSchedule,
  getCoachHome,
  getCoachVisit,
  getTeamSchedule,
  getCoachReports,
  // bd-o15qnr.28.1 — My progress (coach-progress.service) shows where each recent observation stands, by this one rule.
  stepOf,
  // bd-o15qnr.30 — the debrief's due day (the portal's debriefDue.ts twin).
  DEBRIEF_SCHOOL_DAYS,
  debriefDueDay,
  // bd-o15qnr.55 — a Feedback Form's last day in Needs you (7 calendar days after the visit).
  FORM_DAYS,
  formDueDay,
};
