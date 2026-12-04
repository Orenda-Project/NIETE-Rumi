// KNOWN DESIGN DEBT (Nov 2026): lesson plans are spread over ~20 tables, one set per product generation
// (K-5 v8/v9, 6-12, GB, legacy). Do NOT add another per-region or per-generation LP table, cache or env
// flag: extend the existing table with the book as the separator, say so in the PR, and ask the operator
// (Hataf) before any new LP table.
// Why, target model, follow-up (audit planned): docs/lesson-plan-data-model-debt.md
'use strict';
/**
 * bd-fmf24g.15 — what a teacher asked for that takes a while, and where it has got to, kept on the server.
 *
 * WHY. The teacher app follows a paper or a grades 6-12 lesson plan app-wide (the strip, the ready banner),
 * and keeps a finished one on Home ("Ready for you"). Until now the only memory of it was the browser's, so a
 * refresh or a second phone lost it, and nothing recorded whether she had seen or opened it. This is that
 * record, and the read that rebuilds the strip and Home from it.
 *
 * NO NEW TABLE. Each item is a row that already exists per teacher:
 *   paper        assessment_requests (surface 'portal') + its latest attempt in assessment_papers
 *   lesson plan  niete_lp612_renders she is waiting on (waiters / requested_by), and — once written — her
 *                'portal' rows in niete_lp612_deliveries (the bot's per-teacher claim, bd-5rz1v.21)
 * and two nullable timestamps on the two per-teacher rows hold what only the app knows:
 *   notice_seen_at    she CLOSED the ready banner with its X (or went to Home from it). A banner that ran its 10
 *                     seconds untouched is not seen: nothing is written, so the WhatsApp fallback may still follow
 *   notice_opened_at  she opened it — or, for a failed paper, tapped it
 * A lesson plan opened ANY way (the viewer, WhatsApp's link, Recent) is already in niete_lp_opens; that counts
 * as opened too, so a teacher who opens it some other way never sees it again on Home.
 *
 * WHAT IS LISTED. Only what the app still needs:
 *   being made   for under 30 minutes (a worker that lost it must not leave "Being made" on her screen for ever;
 *                the waiting page can still ask about it)
 *   ready        not opened, and inside its 24 WEEKDAY hours (lib/weekday-hours), stamped `homeUntil`
 *   failed       a paper she has not tapped, from the last day. A failed lesson plan is not listed: its waiter
 *                list is emptied when it ends, so there is no per-teacher row to mark her tap on.
 * Ready lesson plans are the ones she WAITED for (delivered within two minutes of the render completing); one
 * that was already written when she asked she opens at once and is not "made for you".
 *
 * Every id is the session's user's; an id that is not hers is "not found", never an error that says it exists.
 * Reads THROW on a database error (the route answers 502): an empty list would tell her nothing is waiting.
 *
 * Nothing here sends a message. The WhatsApp fallback is the bot's, and reads these same two timestamps.
 *
 * QUIZ OFFER (behind app_settings.quiz_offer_closed_window = { app_card: true }; missing, any other shape or a failed
 * read is OFF, and OFF is the list above exactly, with no extra read but the switch's own). When the teacher's WhatsApp window
 * was shut, the bot skips today's 15:00 lesson-plan quiz offer and the lesson-plan coaching ask (a teacher_nudges row,
 * status 'skipped', context.skip_reason 'window_closed' / 'window_closed_template'). Most of those teachers took the
 * lesson in this app, so Home lists ONE `quiz_offer` item that day ("Make a quiz on today's lesson"); its tap opens
 * the quiz home the app already has. It goes once a quiz made today covers the lesson, or once the teacher taps it
 * (context.app_card_opened_at, merged into the row's jsonb: no new column, and the row keeps its status and reason).
 * The item carries `lessonKey`, the /quiz list's key for that lesson (`lsn_lp_v8_<id>` of its newest delivery: a WhatsApp
 * delivery 'sent' or a K-5 app open, in the list's 30 days), so the tap opens the quiz home on THAT lesson (?lesson=).
 * No delivery found, or the read fails: no lessonKey, and the tap opens the quiz home as before.
 */

const { weekdayDeadline } = require('../lib/weekday-hours');
// The assessment's own names for its subjects ("Science", "Maths"), as the paper list shows them.
const { subjectLabel } = require('../../bot/shared/services/assessment/assessment-vocabulary');
// The lessons held out of machine-written quizzes (Islamiyat, Urdu ch 1-3): never offered on the card (bd-fzyx0a).
const { isHeldLesson } = require('../../bot/shared/services/quiz/lp-religious-hold');
// Built-ins only (the bot's logger cannot load in the portal build).
const telemetry = require('./telemetry.service');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

const MAKING_MAX_AGE = 30 * MIN;
const FAILED_MAX_AGE = DAY;
const HOME_WEEKDAY_HOURS = 24;
/** Far enough back to hold a Friday-evening item on Monday evening; the weekday rule does the exact cut. */
const READ_WINDOW = 4 * DAY;
/** A delivery within this of the render completing is one she waited for. */
const WAITED_SECONDS = 120;

const PAPERS_SQL = `
  SELECT r.id AS request_id, r.grade_code, r.subject_code, r.chapter_number,
         r.question_count AS requested_questions, r.created_at, r.notice_seen_at, r.notice_opened_at,
         p.id AS paper_id, p.status AS paper_status, p.error_code, p.ready_at, p.question_count AS paper_questions
    FROM assessment_requests r
    LEFT JOIN LATERAL (
      SELECT p.id, p.status, p.error_code, p.ready_at, p.question_count
        FROM assessment_papers p
       WHERE p.request_id = r.id AND p.edited_from IS NULL
       ORDER BY p.attempt DESC
       LIMIT 1) p ON true
   WHERE r.user_id = $1::uuid
     AND r.surface = 'portal'
     AND r.created_at > $2::timestamptz
   ORDER BY r.created_at DESC
   LIMIT 30`;

const READY_LESSONS_SQL = `
  WITH d AS (
    SELECT dl.user_id, dl.render_id, dl.segment_id, dl.lang,
           MAX(dl.delivered_at) AS delivered_at,
           MAX(dl.notice_seen_at) AS notice_seen_at,
           MAX(dl.notice_opened_at) AS notice_opened_at
      FROM niete_lp612_deliveries dl
     WHERE dl.user_id = $1::uuid
       AND dl.surface = 'portal'
       AND dl.render_id IS NOT NULL
       AND dl.delivered_at > $2::timestamptz
     GROUP BY dl.user_id, dl.render_id, dl.segment_id, dl.lang)
  SELECT d.render_id, d.segment_id, d.lang, d.delivered_at, d.notice_seen_at, d.notice_opened_at,
         rn.started_at,
         (SELECT MIN(o.opened_at) FROM niete_lp_opens o
           WHERE o.user_id = d.user_id AND o.plan_kind = 'g612' AND o.plan_ref = d.segment_id
             AND o.lang IS NOT DISTINCT FROM d.lang AND o.opened_at >= d.delivered_at) AS opened_in_app,
         s.subtopic_title, s.menu_title, s.grade, s.subject
    FROM d
    JOIN niete_lp612_renders rn ON rn.id = d.render_id
    LEFT JOIN niete_lp612_segments s ON s.segment_id = d.segment_id
   WHERE rn.status = 'ready'
     AND rn.completed_at IS NOT NULL
     AND ABS(EXTRACT(EPOCH FROM (d.delivered_at - rn.completed_at))) < ${WAITED_SECONDS}
   ORDER BY d.delivered_at DESC
   LIMIT 20`;

const PENDING_LESSONS_SQL = `
  SELECT rn.id, rn.segment_id, rn.lang, rn.started_at,
         s.subtopic_title, s.menu_title, s.grade, s.subject
    FROM niete_lp612_renders rn
    LEFT JOIN niete_lp612_segments s ON s.segment_id = rn.segment_id
   WHERE rn.status = 'authoring'
     AND rn.started_at > $2::timestamptz
     AND (rn.requested_by = $1::uuid
          OR rn.waiters @> jsonb_build_array(jsonb_build_object('user_id', $1::text)))
   ORDER BY rn.started_at DESC
   LIMIT 20`;

/** The quiz-offer card's switch (app_settings, a JSON object; `app_card === true` is on). */
const QUIZ_OFFER_SWITCH = 'quiz_offer_closed_window';
const SWITCH_TTL_MS = 30 * 1000;
const SWITCH_FAILED_TTL_MS = 5 * 1000;
/** The two asks a shut window skips, the quiz offer first (it names the topics), and the two reasons it writes. */
const QUIZ_OFFER_KINDS = ['lp_quiz_offer', 'coaching_after_lp'];
const QUIZ_OFFER_REASONS = ['window_closed', 'window_closed_template'];
const PKT_OFFSET = 5 * HOUR; // Pakistan has no daylight saving

const SWITCH_SQL = 'SELECT value FROM app_settings WHERE key = $1';

const QUIZ_OFFER_SQL = `
  SELECT tn.id, tn.kind, tn.created_at, tn.updated_at, tn.context
    FROM teacher_nudges tn
   WHERE tn.user_id = $1::uuid
     AND tn.nudge_date = $2::date
     AND tn.kind = ANY($3::text[])
     AND tn.status = 'skipped'
     AND tn.context->>'skip_reason' = ANY($4::text[])
     AND tn.context->>'app_card_opened_at' IS NULL
   ORDER BY array_position($3::text[], tn.kind), tn.created_at
   LIMIT 5`;

/** Which of these lessons a quiz of the teacher's made since the day began already covers (lp-lesson-claim's meta.lessons). */
const QUIZZED_LESSONS_SQL = `
  SELECT DISTINCT l->>'lesson_id' AS lesson_id
    FROM quizzes q
   CROSS JOIN LATERAL jsonb_array_elements(
           CASE WHEN jsonb_typeof(q.meta->'lessons') = 'array' THEN q.meta->'lessons' ELSE '[]'::jsonb END) l
   WHERE q.teacher_id = $1::uuid
     AND q.created_at >= $2::timestamptz
     AND q.status NOT IN ('failed', 'cancelled', 'declined', 'skipped')
     AND l->>'lesson_id' = ANY($3::text[])`;

/** Her tap: stamped once into the row's context; `was` says whether it already was (one _opened event). */
const QUIZ_OFFER_OPENED_SQL = `
  WITH prev AS (
    SELECT id, context->>'app_card_opened_at' AS was
      FROM teacher_nudges
     WHERE id = $1::uuid AND user_id = $2::uuid AND kind = ANY($3::text[]) AND status = 'skipped'
     FOR UPDATE)
  UPDATE teacher_nudges t
     SET context = CASE WHEN prev.was IS NULL
                        THEN t.context || jsonb_build_object('app_card_opened_at', now())
                        ELSE t.context END
    FROM prev
   WHERE t.id = prev.id
  RETURNING t.id, t.kind, prev.was`;

const iso = (v) => (v == null ? null : new Date(v).toISOString());
/**
 * The /quiz list's key for a lesson plan: quiz-lesson-providers lessonKey('lp_v8', ref), where ref is the id of the
 * lesson's newest delivery (lp-v8-lesson-provider: WhatsApp deliveries 'sent' and K-5 app opens, newest per lesson, in
 * WINDOW_DAYS). The bot's quiz home reads `?lesson=<key>` (teacher-home.send lessonKeyOf) and checks the row is hers.
 * An app open is matched by plan_ref = lesson_id for every A/B group: lp-app-opens.store shape() gives each open
 * `lesson_id: plan_ref` (group A changes only the asset), and the offer's lesson_id comes from that same shape().
 */
const LESSON_KEY_PREFIX = 'lsn_lp_v8_';
const LESSON_WINDOW_MS = 30 * DAY;
const LESSON_DELIVERY_SQL = `
  SELECT id FROM (
    SELECT id::text AS id, created_at AS at FROM niete_lp_downloads
     WHERE user_id = $1::uuid AND lesson_id = $2 AND status = 'sent' AND created_at >= $3::timestamptz
    UNION ALL
    SELECT id::text AS id, opened_at AS at FROM niete_lp_opens
     WHERE user_id = $1::uuid AND plan_kind = 'k5' AND plan_ref = $2 AND opened_at >= $3::timestamptz
  ) d
  ORDER BY at DESC
  LIMIT 1`;

const ms = (v) => (v == null ? null : new Date(v).getTime());
const gradeOf = (code) => Number(String(code || '').replace(/^grade_/, '')) || null;

function assertUser(userId) {
  if (typeof userId !== 'string' || !UUID.test(userId)) throw new Error('teacher-notices: userId must be a uuid');
}

/** 'paper:<uuid>' | 'lesson:<uuid>' | 'quiz_offer:<nudge uuid>' → { kind, ref }, else null. */
function parseId(id) {
  if (typeof id !== 'string') return null;
  const m = id.match(/^(paper|lesson|quiz_offer):([0-9a-f-]{36})$/i);
  return m && UUID.test(m[2]) ? { kind: m[1], ref: m[2] } : null;
}

function paperItem(r, nowMs) {
  const status = r.paper_status;
  const state = status === 'ready' ? 'ready' : status === 'failed' ? 'failed' : 'making';
  const startedAt = iso(r.created_at);
  const readyAt = state === 'ready' ? iso(r.ready_at || r.created_at) : null;
  const opened = r.notice_opened_at != null;
  if (state === 'making' && nowMs - ms(r.created_at) > MAKING_MAX_AGE) return null;
  if (state === 'failed' && (opened || nowMs - ms(r.created_at) > FAILED_MAX_AGE)) return null;
  let homeUntil = null;
  if (state === 'ready') {
    if (opened) return null;
    homeUntil = iso(weekdayDeadline(readyAt, HOME_WEEKDAY_HOURS));
    if (!homeUntil || ms(homeUntil) <= nowMs) return null;
  }
  const key = r.subject_code || null;
  return {
    id: `paper:${r.request_id}`,
    kind: 'paper',
    state,
    title: null,
    grade: gradeOf(r.grade_code),
    subject: key ? subjectLabel(key) : null,
    subjectKey: key,
    chapterNumber: r.chapter_number == null ? null : Number(r.chapter_number),
    questions: r.paper_questions ?? r.requested_questions ?? null,
    startedAt,
    readyAt,
    seenAt: iso(r.notice_seen_at),
    openedAt: iso(r.notice_opened_at),
    homeUntil,
    paperId: state === 'ready' ? r.paper_id : null,
    renderId: null,
    lessonId: null,
    lang: null,
    errorCode: state === 'failed' ? (r.error_code || 'UNKNOWN') : null,
  };
}

const lessonTitle = (r) => r.subtopic_title || r.menu_title || null;

function pendingLessonItem(r, nowMs) {
  if (nowMs - ms(r.started_at) > MAKING_MAX_AGE) return null;
  return {
    id: `lesson:${r.id}`,
    kind: 'lesson',
    state: 'making',
    title: lessonTitle(r),
    grade: r.grade == null ? null : Number(r.grade),
    subject: r.subject || null,
    subjectKey: null,
    chapterNumber: null,
    questions: null,
    startedAt: iso(r.started_at),
    readyAt: null,
    seenAt: null,
    openedAt: null,
    homeUntil: null,
    paperId: null,
    renderId: r.id,
    lessonId: r.segment_id,
    lang: r.lang || null,
    errorCode: null,
  };
}

function readyLessonItem(r, nowMs) {
  const openedAt = r.notice_opened_at || r.opened_in_app || null;
  if (openedAt) return null;
  const readyAt = iso(r.delivered_at);
  const homeUntil = iso(weekdayDeadline(readyAt, HOME_WEEKDAY_HOURS));
  if (!homeUntil || ms(homeUntil) <= nowMs) return null;
  return {
    id: `lesson:${r.render_id}`,
    kind: 'lesson',
    state: 'ready',
    title: lessonTitle(r),
    grade: r.grade == null ? null : Number(r.grade),
    subject: r.subject || null,
    subjectKey: null,
    chapterNumber: null,
    questions: null,
    startedAt: iso(r.started_at || r.delivered_at),
    readyAt,
    seenAt: iso(r.notice_seen_at),
    openedAt: null,
    homeUntil,
    paperId: null,
    renderId: r.render_id,
    lessonId: r.segment_id,
    lang: r.lang || null,
    errorCode: null,
  };
}

// ── The quiz-offer card ─────────────────────────────────────────────────────────────────────────────────────────

let switchCache = null; // { at, ttl, on }

/** Is the card on? A JSON object with app_card === true; anything else, or a failed read, is off. 30 s cache. */
async function quizOfferCardOn(query, nowMs) {
  if (switchCache && nowMs - switchCache.at < switchCache.ttl) return switchCache.on;
  let on = false;
  let ttl = SWITCH_TTL_MS;
  try {
    const { rows } = await query(SWITCH_SQL, [QUIZ_OFFER_SWITCH]);
    let value = rows && rows[0] ? rows[0].value : null;
    if (typeof value === 'string') {
      try { value = JSON.parse(value); } catch (_) { value = null; }
    }
    on = !!value && typeof value === 'object' && !Array.isArray(value) && value.app_card === true;
  } catch (error) {
    on = false; // fail-closed, and asked again soon so a blip cannot pin it off
    ttl = SWITCH_FAILED_TTL_MS;
  }
  switchCache = { at: nowMs, ttl, on };
  return on;
}

/** The Pakistan day of `nowMs`: its date ('YYYY-MM-DD') and its start and end instants. */
function pktDay(nowMs) {
  const local = new Date(nowMs + PKT_OFFSET);
  const date = local.toISOString().slice(0, 10);
  const start = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - PKT_OFFSET;
  return { date, start, end: start + DAY };
}

/** The row's lessons in order, each with what the card can say about it (never an invented topic). */
function lessonsOf(row) {
  const c = row.context || {};
  if (row.kind === 'lp_quiz_offer') {
    const out = [];
    for (const cls of Array.isArray(c.classes) ? c.classes : []) {
      for (const l of (cls && Array.isArray(cls.lessons)) ? cls.lessons : []) {
        if (l && l.lesson_id) {
          out.push({
            lessonId: String(l.lesson_id), topic: l.topic || null,
            grade: cls.grade == null ? null : (Number(cls.grade) || null), subject: cls.subject || null,
          });
        }
      }
    }
    return out;
  }
  return c.lesson_id ? [{ lessonId: String(c.lesson_id), topic: c.topic || null, grade: null, subject: null }] : [];
}

const SHOWN_MAX = 5000;
const shownToday = new Map(); // nudge id → PKT date, so a poll does not log the same card again

function logQuizOffer(event, row) {
  try {
    telemetry.logEvent(event, { data_json: JSON.stringify({ row_kind: row.kind, nudge_id: row.id }) });
  } catch (_) { /* logging never decides the answer */ }
}

function noteShown(row, date) {
  if (shownToday.get(row.id) === date) return;
  if (shownToday.size >= SHOWN_MAX) shownToday.clear();
  shownToday.set(row.id, date);
  logQuizOffer('teacher_notice.quiz_offer_shown', row);
}

/**
 * Today's one quiz-offer item for the teacher, or null. Only called with the switch on. A failed read is no card (the rest of
 * Home still loads): this is an extra, never the reason the teacher's list fails.
 */
async function quizOfferItem(query, userId, nowMs) {
  const day = pktDay(nowMs);
  try {
    const { rows } = await query(QUIZ_OFFER_SQL, [userId, day.date, QUIZ_OFFER_KINDS, QUIZ_OFFER_REASONS]);
    const rank = (r) => QUIZ_OFFER_KINDS.indexOf(r.kind);
    const candidates = (rows || [])
      .slice().sort((a, b) => rank(a) - rank(b) || (ms(a.created_at) || 0) - (ms(b.created_at) || 0))
      .map((r) => ({ row: r, lessons: lessonsOf(r) })).filter((c) => c.lessons.length);
    if (!candidates.length) return null;
    const ids = [...new Set(candidates.flatMap((c) => c.lessons.map((l) => l.lessonId)))];
    const quizzed = await query(QUIZZED_LESSONS_SQL, [userId, new Date(day.start).toISOString(), ids]);
    const done = new Set((quizzed.rows || []).map((r) => r.lesson_id));
    for (const { row, lessons } of candidates) {
      // a held lesson can never be quizzed: its tap would fail (bd-fzyx0a), so it is passed over like a quizzed one
      const lesson = lessons.find((l) => !done.has(l.lessonId) && !isHeldLesson({ lesson_id: l.lessonId, subject: l.subject }));
      if (!lesson) continue;
      noteShown(row, day.date);
      const at = iso(row.updated_at || row.created_at);
      const lessonKey = await lessonKeyFor(query, userId, lesson.lessonId, nowMs);
      return {
        id: `quiz_offer:${row.id}`,
        kind: 'quiz_offer',
        state: 'ready',
        title: lesson.topic,
        grade: lesson.grade,
        subject: lesson.subject,
        subjectKey: null,
        chapterNumber: null,
        questions: null,
        startedAt: at,
        readyAt: at,
        seenAt: null,
        openedAt: null,
        homeUntil: iso(day.end),
        paperId: null,
        renderId: null,
        lessonId: lesson.lessonId,
        lang: null,
        errorCode: null,
        nudgeId: row.id,
        from: row.kind,
        ...(lessonKey ? { lessonKey } : {}),
      };
    }
    return null;
  } catch (error) {
    console.error('❌ teacher-notices: quiz offer read failed', { error: error && error.message });
    return null;
  }
}

/** The lesson's /quiz list key, or null (none in the window, or the read failed: the card still shows, opening the quiz home). */
async function lessonKeyFor(query, userId, lessonId, nowMs) {
  try {
    const { rows } = await query(LESSON_DELIVERY_SQL, [userId, lessonId, new Date(nowMs - LESSON_WINDOW_MS).toISOString()]);
    const id = rows && rows[0] && rows[0].id;
    return id ? `${LESSON_KEY_PREFIX}${id}` : null;
  } catch (error) {
    console.error('❌ teacher-notices: lesson key read failed', { error: error && error.message });
    return null;
  }
}

/** The teacher's tap on the card. Switch off, not theirs, or not a skipped ask → not found. Written once; one _opened event. */
async function markQuizOfferOpened(query, userId, nudgeId, nowMs) {
  if (!(await quizOfferCardOn(query, nowMs))) return { ok: false, code: 'NOT_FOUND' };
  const { rows } = await query(QUIZ_OFFER_OPENED_SQL, [nudgeId, userId, QUIZ_OFFER_KINDS]);
  const row = (rows || [])[0];
  if (!row) return { ok: false, code: 'NOT_FOUND' };
  if (row.was == null) logQuizOffer('teacher_notice.quiz_offer_opened', row);
  return { ok: true };
}

/**
 * Her items, newest first.
 * @param {(sql: string, params: any[]) => Promise<{rows: any[]}>} query
 * @returns {Promise<{ items: object[] }>}
 */
async function listNotices(query, userId, { now = new Date() } = {}) {
  assertUser(userId);
  const nowMs = now.getTime();
  const since = new Date(nowMs - READ_WINDOW).toISOString();
  const [papers, ready, pending, quizOffer] = await Promise.all([
    query(PAPERS_SQL, [userId, since]),
    query(READY_LESSONS_SQL, [userId, since]),
    query(PENDING_LESSONS_SQL, [userId, since]),
    quizOfferCardOn(query, nowMs).then((on) => (on ? quizOfferItem(query, userId, nowMs) : null)),
  ]);
  const items = [
    ...(papers.rows || []).map((r) => paperItem(r, nowMs)),
    ...(ready.rows || []).map((r) => readyLessonItem(r, nowMs)),
    ...(pending.rows || []).map((r) => pendingLessonItem(r, nowMs)),
    quizOffer,
  ].filter(Boolean);
  items.sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
  return { items };
}

const SEEN_SET = 'notice_seen_at = COALESCE(notice_seen_at, now())';
const OPENED_SET = `notice_opened_at = COALESCE(notice_opened_at, now()), ${SEEN_SET}`;

function updateSql(kind, set) {
  return kind === 'paper'
    ? `UPDATE assessment_requests SET ${set}
        WHERE id = $1::uuid AND user_id = $2::uuid AND surface = 'portal'
        RETURNING id`
    : `UPDATE niete_lp612_deliveries SET ${set}
        WHERE render_id = $1::uuid AND user_id = $2::uuid AND surface = 'portal'
        RETURNING id`;
}

async function mark(query, userId, id, set, now = new Date()) {
  assertUser(userId);
  const parsed = parseId(id);
  if (!parsed) return { ok: false, code: 'BAD_ID' };
  if (parsed.kind === 'quiz_offer') {
    // It never banners, so there is no "seen"; "opened" is the teacher's tap.
    if (set !== OPENED_SET) return { ok: false, code: 'BAD_ID' };
    return markQuizOfferOpened(query, userId, parsed.ref, now.getTime());
  }
  const { rows } = await query(updateSql(parsed.kind, set), [parsed.ref, userId]);
  if ((rows || []).length) return { ok: true };
  // bd-m8zwt1.14 — the viewer settles every plan it shows, but only a plan she waited for in the app has a portal
  // delivery row: her own plan, a cached one or one from WhatsApp has none. Nothing to mark, not a 404 on every open
  // (the open itself is in niete_lp_opens). A paper keeps NOT_FOUND: only papers she asked for here are ever told.
  return parsed.kind === 'lesson' ? { ok: true, marked: false } : { ok: false, code: 'NOT_FOUND' };
}

/** She closed the banner (X, or went to Home from it). Written once; a later call changes nothing. */
const markSeen = (query, userId, id) => mark(query, userId, id, SEEN_SET);
/** She opened it (or tapped a failed paper). Also means seen. Written once. */
const markOpened = (query, userId, id, { now = new Date() } = {}) => mark(query, userId, id, OPENED_SET, now);

module.exports = {
  listNotices, markSeen, markOpened, parseId,
  HOME_WEEKDAY_HOURS, MAKING_MAX_AGE, QUIZ_OFFER_SWITCH,
};
