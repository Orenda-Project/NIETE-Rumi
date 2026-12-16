// KNOWN DESIGN DEBT (Nov 2026): lesson plans are spread over ~20 tables, one set per product generation
// (K-5 v8/v9, 6-12, GB, legacy). Do NOT add another per-region or per-generation LP table, cache or env
// flag: extend the existing table with the book as the separator, say so in the PR, and ask the operator
// (Hataf) before any new LP table.
// Why, target model, follow-up (audit planned): docs/lesson-plan-data-model-debt.md
'use strict';
/**
 * THE AFTERNOON QUIZ OFFER — a quiz written from the lessons a teacher
 * PLANNED today, with no recording anywhere in it.
 *
 * At 15:00 PKT the sweeper asks this module to build the day's cohort: every
 * teacher who took a K-5 lesson plan that counts for today, grouped by the
 * class they took it for. Each teacher gets exactly one `teacher_nudges` row —
 * `pending` when they are going to be asked, `skipped` with a reason when they
 * are not, so the funnel can count the teachers we deliberately left alone as well
 * as the ones we reached.
 *
 * THE THREE RULES THAT ARE NOT OBVIOUS FROM THE CODE
 *
 *  1. A lesson taken after 14:00 PKT counts for the NEXT school day (D2). A
 *     teacher planning tomorrow's lesson at 16:00 has not taught it yet, so
 *     quizzing their class on it this afternoon asks children about a lesson
 *     that has not happened. Friday afternoon therefore lands on Monday.
 *  2. Assessment segments (`_seg995`) are excluded and revision segments
 *     (`_seg990`) are included (D9). An assessment day already has its own
 *     paper; a revision day is exactly when a quiz is worth having.
 *  3. The answer key that rides along with an assessment is a separate
 *     download row pointing at an `asset_kind='answer_key'` asset. It is never
 *     a quiz source — a quiz written from the marking scheme hands children
 *     the answers.
 *
 * IDEMPOTENCE. The build is safe on every sweeper tick and on every replica:
 * a cheap count keyed on `nudge_date` short-circuits the work, and the real
 * guarantee is the `teacher_nudges` UNIQUE (user_id, nudge_date, kind) — a
 * second insert comes back `created:false` rather than a second offer.
 *
 * FLAG-GATED, read at call time: `LP_QUIZ_OFFER_ENABLED`. Unset, nothing is
 * read and nothing is written.
 */

const supabase = require('../../config/supabase');
const { logToFile } = require('../../utils/logger');
const { logEvent } = require('../../utils/structured-logger');
const { pagedRows } = require('../../utils/postgrest-paged');
const PktTime = require('./pkt-time');
const { flagOn } = require('./flags');
const BuildSwitch = require('../../config/quiz-build-switch');
const Store = require('./teacher-nudges.store');
const WhatsAppService = require('../whatsapp.service');
const { resolveUx } = require('../../config/ux-strings');
const { normalizeSubject, SUBJECT_NAMES_UR } = require('../../config/lp612-subject-order');
const { teacherLanguageFor, needsLanguageAsk, quizLanguageFor } = require('../quiz/transcript-quiz-language');
const Catalog = require('../lp-v8-catalog.service');
const SourceStore = require('../quiz/lp-asset-source.store');
const AppOpens = require('../quiz/lp-app-opens.store');
const ClosedWindow = require('../quiz/closed-window-offer');
const { LP_V8 } = require('../quiz/quiz-sources');
const ReligiousHold = require('../quiz/lp-religious-hold');
const Funnel = require('../quiz/quiz-funnel');
const LessonClaim = require('../quiz/lp-lesson-claim');
const QuizMenuFlags = require('../quiz/quiz-menu-flags');
const FeatureIntro = require('../feature-intro.service');
const { mergeWithinCap, FIELD_CAPS } = require('../../utils/merge-within-cap');
const WindowClosedTemplate = require('./window-closed-template');
const SendRetry = require('./send-retry');

/** The `teacher_nudges.kind` this module owns. */
const KIND = 'lp_quiz_offer';

/** Segments that are an assessment paper, not a lesson (D9). */
const ASSESSMENT_SUFFIX = '_seg995';

/**
 * PostgREST puts an `.in()` list in the URL, so it is chunked rather than sent
 * as one filter of unbounded length. 200 uuids ≈ 7.4 KB, comfortably inside
 * every proxy's request-line limit.
 */
const IN_CHUNK = 200;

/**
 * How far back the download window reaches. The cohort can only contain
 * lessons from today (before the cutoff) or from the previous school day
 * (after it) — and the longest gap between two school days is Friday to
 * Monday, three calendar days. Four is that plus a day of slack; the JS
 * `cohortRuleDate` filter, not this bound, decides what actually counts.
 */
const WINDOW_DAYS = 4;

/**
 * The order pre-checks run in, and the only reasons this module can record.
 * Order matters for the funnel: a teacher outside the pilot sectors should be
 * counted as "not piloted", not as "had no lesson", whichever is also true.
 */
const SKIP_REASONS_USED = [
  'not_school_day',
  'sector_not_piloted',
  'no_lesson',
  // Build time only: lessons were taken, but none has a slide script for the
  // exact version served, so no quiz can be made (the /quiz source rule).
  'no_quiz_source',
  // Build time only: every lesson taken is in a subject held out of
  // machine-written quizzes until its religious review (quiz/lp-religious-hold).
  'religious_review_pending',
  'coaching_yes_today',
  'coached_today',
  'offered_today',
  'sent_today',
  'window_closed',
  // At send time only: the window was closed and app_settings.lp_quiz_offer_window_template
  // named a template, so the template went (or was dry-run) instead (window-closed-template.js).
  'window_closed_template',
  // At send time only: a cohort built late (the worker was down at 15:00, or the
  // switch went on in the evening) is due the moment it exists.
  'quiet_hours',
  // At send time only: new quiz builds are switched off (app_settings quiz_new_builds), so a yes could only end in
  // "could not start" (bd-x0339t).
  'builds_off',
];

// ─── flags ───────────────────────────────────────────────────────────────────

function enabled() {
  return flagOn('LP_QUIZ_OFFER_ENABLED');
}

// bd-97daxo.34.12: the pure rules live in lp-quiz-offer-rules.js (the 6-12 offer
// and the lp612 provider read them there, without an import cycle); re-exported below.
const { intEnv, cutoffHour, cohortRuleDate, classKey } = require('./lp-quiz-offer-rules');

const sendHour = () => intEnv('LP_QUIZ_OFFER_SEND_HOUR_PKT', 15);
const sendMinute = () => intEnv('LP_QUIZ_OFFER_SEND_MINUTE_PKT', 0);

/** Empty means every sector — that is the sandbox default (D10). */
function pilotSectors() {
  const raw = (process.env.LP_QUIZ_OFFER_SECTORS || '').trim();
  if (!raw) return null;
  const list = raw.split(',').map((s) => s.trim()).filter(Boolean);
  return list.length ? new Set(list) : null;
}

// ─── pure rules ──────────────────────────────────────────────────────────────

/**
 * lesson_id → catalog topic, built once. The catalog is static (2,038 K-5 lessons).
 *
 * `topic` first: it is the clean name the lesson PDF's own caption prints
 * ("Comparing & ordering unlike fractions"). `topic_short` is the row's run-on
 * sub-headings cut at 80 code points ("Comparing / Ordering Unlike Fractions /
 * Discovery / Skill Sharpener — Comparing…") — a name the teacher never saw on
 * the lesson they took. It is only the fallback. The 72-code-point list-row cap
 * is held by `rowDescription`'s clip, not by the choice of name.
 */
let topicIndex = null;
function catalogTopic(lessonId) {
  if (!topicIndex) {
    topicIndex = new Map();
    try {
      for (const book of Catalog.catalog().books || []) {
        for (const chapter of book.chapters || []) {
          for (const lesson of chapter.lessons || []) {
            topicIndex.set(lesson.lesson_id, lesson.topic || lesson.topic_short || null);
          }
        }
      }
    } catch (err) {
      // No catalog means no topic in the copy, never no offer.
      logToFile('lp quiz offer: catalog unreadable — offers will name the class, not the lesson', { error: err.message }, 'error');
    }
  }
  return topicIndex.get(lessonId) || null;
}

/**
 * The lesson fields an offer and the quiz it makes both need. The topic is
 * resolved here, at build time, so the send and the quiz row read the same
 * words the teacher saw on the lesson they picked.
 */
function lessonOf(row) {
  return {
    lesson_id: row.lesson_id,
    asset_id: row.asset_id,
    version_stamp: row.version_stamp,
    content_hash: row.content_hash,
    delivered_at: row.created_at,
    topic: catalogTopic(row.lesson_id),
  };
}

/**
 * Download rows → one entry per teacher, their classes, each class's lessons
 * oldest first. A lesson taken twice (a resend) appears once.
 *
 * @param {object[]} rows
 * @returns {{userId: string, classes: {key: string, grade: *, subject: *, lessons: object[]}[]}[]}
 */
function groupLessons(rows) {
  const byTeacher = new Map();
  for (const row of rows || []) {
    if (!row || !row.user_id) continue;
    if (!byTeacher.has(row.user_id)) byTeacher.set(row.user_id, new Map());
    const classes = byTeacher.get(row.user_id);
    const key = classKey(row.grade, row.subject);
    if (!classes.has(key)) classes.set(key, { key, grade: row.grade, subject: row.subject, lessons: [] });
    const cls = classes.get(key);
    if (cls.lessons.some((l) => l.lesson_id === row.lesson_id)) continue;
    cls.lessons.push(lessonOf(row));
  }
  const out = [];
  for (const [userId, classes] of byTeacher) {
    const list = [...classes.values()].sort((a, b) => a.key.localeCompare(b.key));
    for (const cls of list) {
      cls.lessons.sort((a, b) => new Date(a.delivered_at) - new Date(b.delivered_at));
    }
    out.push({ userId, classes: list });
  }
  return out.sort((a, b) => a.userId.localeCompare(b.userId));
}

/**
 * The one place that decides whether a teacher is asked. Pure, so the same
 * function runs at build time over the day's facts and again at send time over
 * fresher ones — a teacher coached between 15:00 and the send is not asked.
 *
 * @returns {string|null} the first reason that fails, or null
 */
function preChecks({
  isSchoolDay = true, sectorAllowed = true, lessonCount = 0,
  coachingYesToday = false, coachedToday = false, offeredToday = false,
  sentToday = false, windowOpen = true,
} = {}) {
  if (!isSchoolDay) return 'not_school_day';
  if (!sectorAllowed) return 'sector_not_piloted';
  if (!lessonCount) return 'no_lesson';
  if (coachingYesToday) return 'coaching_yes_today';
  if (coachedToday) return 'coached_today';
  if (offeredToday) return 'offered_today';
  if (sentToday) return 'sent_today';
  if (!windowOpen) return 'window_closed';
  return null;
}

// ─── reads ───────────────────────────────────────────────────────────────────

function chunks(list, size = IN_CHUNK) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** Has today's cohort already been built? One count, before any paging. */
async function alreadyBuilt(nudgeDate) {
  const { count, error } = await supabase
    .from('teacher_nudges')
    .select('id', { count: 'exact', head: true })
    .eq('kind', KIND)
    .eq('nudge_date', nudgeDate);
  if (error) {
    // Not fatal: the UNIQUE is the real guarantee, this read only saves work.
    logToFile('lp quiz offer: cohort count failed, building anyway', { nudgeDate, error: error.message }, 'error');
    return false;
  }
  return (count || 0) > 0;
}

/**
 * Every plan a teacher TOOK whose rule date could be `nudgeDate`: a `sent` v8 download (it reached
 * her on WhatsApp) and — bd-qvevax.3 — a plan she read in the teacher app (a viewer open in
 * niete_lp_opens, shaped as a download by lp-app-opens.store). Since 12 Oct 2026 the app is how
 * most plans are read; counting only downloads left those teachers out of the offer. The same
 * lesson taken both ways is one lesson (groupLessons de-duplicates by lesson_id within a class).
 */
async function downloadsFor(nudgeDate) {
  const upper = PktTime.atPkt(nudgeDate, cutoffHour(), 0);
  const lower = new Date(PktTime.atPkt(nudgeDate, 0, 0).getTime() - WINDOW_DAYS * 86400000);
  const rows = await pagedRows('lp quiz offer: downloads', () => supabase
    .from('niete_lp_downloads')
    .select('user_id, lesson_id, asset_id, version_stamp, content_hash, grade, subject, chapter_number, segment_index, created_at')
    .eq('status', 'sent')
    .gte('created_at', lower.toISOString())
    .lt('created_at', upper.toISOString()));
  const opened = await AppOpens.viewerOpensAsDownloads(lower.toISOString(), upper.toISOString());
  const taken = [...rows, ...opened].filter((r) => r.asset_id && cohortRuleDate(r.created_at) === nudgeDate);
  logEvent('lp_quiz_offer.cohort', { nudgeDate, ...surfaceMix(taken) });
  return taken;
}

/**
 * Teachers by where the day's lessons came from: WhatsApp only, the app only, or both. For the
 * production watcher (Axiom lp_quiz_offer.cohort) — the mix moved from WhatsApp to the app on
 * 12 Oct 2026, and this is the line that shows it.
 */
function surfaceMix(rows) {
  const byTeacher = new Map();
  for (const r of rows) {
    if (!r.user_id) continue;
    if (!byTeacher.has(r.user_id)) byTeacher.set(r.user_id, new Set());
    byTeacher.get(r.user_id).add(r.via === 'app' ? 'app' : 'wa');
  }
  const mix = { wa: 0, app: 0, both: 0, teachers: byTeacher.size };
  for (const s of byTeacher.values()) {
    if (s.size > 1) mix.both += 1; else if (s.has('app')) mix.app += 1; else mix.wa += 1;
  }
  return mix;
}

/** The asset ids that are a LESSON — an answer key is never a quiz source. */
async function lessonAssetIds(assetIds) {
  const found = new Set();
  for (const part of chunks([...new Set(assetIds)])) {
    // eslint-disable-next-line no-await-in-loop
    const rows = await pagedRows('lp quiz offer: assets', () => supabase
      .from('niete_lp_assets')
      .select('id, asset_kind')
      .in('id', part));
    for (const row of rows) if (row.asset_kind === 'lesson') found.add(row.id);
  }
  return found;
}

/**
 * The users columns the offer reads, and no others. Named rather than `*` so a
 * build never pulls every column of every candidate, and so the schema guards can
 * see what this path depends on. Add a field here before reading it below.
 */
const TEACHER_COLUMNS = 'id, school_id, region, phone_number, preferred_language, last_message_at, is_test_user';

async function teachersById(userIds) {
  const byId = new Map();
  for (const part of chunks(userIds)) {
    // eslint-disable-next-line no-await-in-loop
    const rows = await pagedRows('lp quiz offer: teachers', () => supabase
      .from('users')
      .select(TEACHER_COLUMNS)
      .in('id', part)
      .eq('role', 'teacher')
      // A soft-deleted (retired) account is never a candidate. `deleted_at` is
      // on every NIETE database (V1.4.6), so the filter runs in SQL.
      .is('deleted_at', null));
    // `is_test_user` is filtered HERE, not with `.neq('is_test_user', true)`:
    // neq is SQL `<>`, which drops NULL rows, and the column is null for most
    // real teachers. A neq would quietly empty the cohort.
    for (const row of rows) if (row.is_test_user !== true) byId.set(row.id, row);
  }
  return byId;
}

async function sectorsBySchool(schoolIds) {
  const bySchool = new Map();
  if (!schoolIds.length) return bySchool;
  for (const part of chunks(schoolIds)) {
    // eslint-disable-next-line no-await-in-loop
    const rows = await pagedRows('lp quiz offer: schools', () => supabase
      .from('schools')
      .select('id, region')
      .in('id', part));
    for (const row of rows) bySchool.set(row.id, row.region);
  }
  return bySchool;
}

/** `users.school_id` → `schools.region`, falling back to `users.region`. */
function sectorFor(user, bySchool) {
  const viaSchool = user.school_id ? bySchool.get(user.school_id) : null;
  return viaSchool || user.region || null;
}

async function idsWithRowToday(table, column, ids, sinceIso) {
  const found = new Set();
  for (const part of chunks(ids)) {
    // eslint-disable-next-line no-await-in-loop
    const rows = await pagedRows(`lp quiz offer: ${table}`, () => supabase
      .from(table)
      .select(column)
      .in(column, part)
      .gte('created_at', sinceIso));
    for (const row of rows) found.add(row[column]);
  }
  return found;
}

/**
 * teacher → the catalog lessons an lp_v8 quiz of theirs already covers. A
 * lesson made into a quiz from /quiz (or yesterday's offer) is not offered
 * again: one quiz per lesson (lp-lesson-claim). The tap re-checks under the
 * claim; this only keeps the offer from naming a lesson that is already done.
 */
async function coveredLessonsByTeacher(ids, sinceIso) {
  const byTeacher = new Map();
  for (const part of chunks(ids)) {
    // eslint-disable-next-line no-await-in-loop
    const rows = await pagedRows('lp quiz offer: covered lessons', () => supabase
      .from('quizzes')
      .select('teacher_id, lessons:meta->lessons')   // the slice, never the 8 KB meta
      .in('teacher_id', part)
      .eq('quiz_source', LP_V8)
      .gte('created_at', sinceIso));
    for (const row of rows) {
      if (!byTeacher.has(row.teacher_id)) byTeacher.set(row.teacher_id, new Set());
      LessonClaim.lessonIdsOf(row).forEach((id) => byTeacher.get(row.teacher_id).add(id));
    }
  }
  return byTeacher;
}

/** The classes with every covered lesson taken out, and any class left empty dropped. */
function withoutCovered(classes, covered) {
  if (!covered || !covered.size) return classes;
  return classes
    .map((cls) => ({ ...cls, lessons: cls.lessons.filter((l) => !covered.has(l.lesson_id)) }))
    .filter((cls) => cls.lessons.length);
}

async function coachingYesToday(ids, nudgeDate) {
  const found = new Set();
  for (const part of chunks(ids)) {
    // eslint-disable-next-line no-await-in-loop
    const rows = await pagedRows('lp quiz offer: coaching ask', () => supabase
      .from('teacher_nudges')
      .select('user_id')
      .in('user_id', part)
      .eq('kind', 'coaching_after_lp')
      .eq('nudge_date', nudgeDate)
      .eq('choice', 'yes'));
    for (const row of rows) found.add(row.user_id);
  }
  return found;
}

// ─── the build ───────────────────────────────────────────────────────────────

/**
 * bd-xxl9i — the school days whose build wrote no row. alreadyBuilt() counts
 * the day's rows, so a day with no downloads (or every candidate filtered out
 * before a row is scheduled) read as "not built" and re-ran the whole cohort
 * query on every tick of every replica (staging: 770 builds on 10 Nov 2026).
 * Per process, so each replica builds an empty day once — "at most once a day",
 * the same as a day that wrote rows.
 */
const builtEmpty = new Set();
/** Tests only: forget the empty days, so suites that reuse one date stay independent. */
const forgetEmptyDays = () => builtEmpty.clear();

/**
 * Build one school day's cohort. Safe to call on every tick and from every
 * replica.
 *
 * @param {{nudgeDate: string, now: Date}} args
 * @returns {Promise<{inserted: number, skipped: Object<string, number>, built: boolean}>}
 */
async function buildCohort({ nudgeDate, now }) {
  const skipped = {};
  const bump = (reason) => { skipped[reason] = (skipped[reason] || 0) + 1; };

  if (!enabled()) {
    return { inserted: 0, skipped: { disabled: 1 }, built: false };
  }
  if (!PktTime.isSchoolDay(nudgeDate)) {
    return { inserted: 0, skipped: { not_school_day: 1 }, built: false };
  }
  if (builtEmpty.has(nudgeDate) || await alreadyBuilt(nudgeDate)) {
    return { inserted: 0, skipped: {}, built: false };
  }

  const downloads = await downloadsFor(nudgeDate);
  // bd-97daxo.34.6: the day's Grades 6-12 / GB lessons (niete_lp612_deliveries), per teacher.
  const lp612 = await require('./lp-quiz-offer-612').classesFor(nudgeDate);
  if (!downloads.length && !lp612.size) {
    builtEmpty.add(nudgeDate);
    logEvent('lp_quiz.cohort_built', { nudgeDate, candidates: 0, inserted: 0 });
    return { inserted: 0, skipped: {}, built: true };
  }

  const lessonAssets = await lessonAssetIds(downloads.map((r) => r.asset_id));
  const planned = downloads.filter((r) => lessonAssets.has(r.asset_id)
    && !String(r.lesson_id || '').endsWith(ASSESSMENT_SUFFIX));
  // A held subject (Islamiyat, until its religious review) is never offered. A
  // teacher whose every lesson was held is skipped under that reason, so the
  // funnel can tell the hold from a teacher with no lesson.
  const held = planned.filter((r) => ReligiousHold.isHeldLesson(r));
  const lessons = planned.filter((r) => !ReligiousHold.isHeldLesson(r));
  const heldOnly = new Set(held.map((r) => r.user_id));
  lessons.forEach((r) => heldOnly.delete(r.user_id));
  if (held.length) {
    logEvent('lp_quiz.lesson_held', {
      nudgeDate, reason: ReligiousHold.HELD_REASON, at: 'cohort',
      lessons: held.length, teachers: new Set(held.map((r) => r.user_id)).size,
    });
  }
  // The same exact-version source check /quiz uses: a lesson whose served
  // version has no slide script cannot be made into a quiz, so it is never
  // offered. A teacher left with none is skipped as `no_quiz_source`, not
  // `no_lesson`, so the funnel can tell a missing script from no lesson.
  const sourced = lessons.length ? await SourceStore.resolvableVersions(lessons) : new Set();
  const quizzable = lessons.filter((r) => sourced.has(SourceStore.versionKey(r)));
  const hasQuizzable = new Set(quizzable.map((r) => r.user_id));
  const noQuizSource = new Set(lessons.map((r) => r.user_id).filter((id) => !hasQuizzable.has(id)));

  // The candidate set is the RAW download rows: a teacher whose only lesson
  // was an assessment still earns a `no_lesson` row, which is how the funnel
  // sees that teacher at all.
  const candidateIds = [...new Set([...downloads.map((r) => r.user_id), ...lp612.keys()].filter(Boolean))];
  const teachers = await teachersById(candidateIds);
  const ids = [...teachers.keys()];
  if (!ids.length) {
    builtEmpty.add(nudgeDate);
    logEvent('lp_quiz.cohort_built', { nudgeDate, candidates: candidateIds.length, inserted: 0 });
    return { inserted: 0, skipped: {}, built: true };
  }

  const sectors = pilotSectors();
  const bySchool = sectors
    ? await sectorsBySchool([...new Set(ids.map((id) => teachers.get(id).school_id).filter(Boolean))])
    : new Map();

  const dayStart = PktTime.atPkt(nudgeDate, 0, 0).toISOString();
  const coached = await idsWithRowToday('coaching_sessions', 'user_id', ids, dayStart);
  const offered = await idsWithRowToday('quizzes', 'teacher_id', ids, dayStart);
  const saidYes = await coachingYesToday(ids, nudgeDate);

  // QUIZ_MENU_LESSON_ROWS off: no covered-lesson read; the cohort as it was built before.
  const covered = !QuizMenuFlags.lessonRows() ? new Map() : await coveredLessonsByTeacher(ids, new Date(
    PktTime.atPkt(nudgeDate, 0, 0).getTime() - WINDOW_DAYS * 86400000,
  ).toISOString());
  const byTeacher = new Map(groupLessons(quizzable)
    .map((g) => [g.userId, withoutCovered(g.classes, covered.get(g.userId))]));
  for (const [userId, cls] of lp612) byTeacher.set(userId, [...(byTeacher.get(userId) || []), ...cls]);
  const scheduledAt = PktTime.deferQuietHours(PktTime.atPkt(nudgeDate, sendHour(), sendMinute()));

  let inserted = 0;
  for (const userId of ids) {
    const user = teachers.get(userId);
    const classes = byTeacher.get(userId) || [];
    const sector = sectorFor(user, bySchool);
    const check = preChecks({
      isSchoolDay: true,
      sectorAllowed: !sectors || (sector !== null && sectors.has(sector)),
      lessonCount: classes.reduce((n, c) => n + c.lessons.length, 0),
      coachingYesToday: saidYes.has(userId),
      coachedToday: coached.has(userId),
      offeredToday: offered.has(userId),
    });
    let reason = check;
    if (check === 'no_lesson' && noQuizSource.has(userId)) reason = 'no_quiz_source';
    else if (check === 'no_lesson' && heldOnly.has(userId)) reason = ReligiousHold.HELD_REASON;

    // eslint-disable-next-line no-await-in-loop
    const { row, created } = await Store.schedule({
      userId,
      kind: KIND,
      nudgeDate,
      scheduledAt,
      context: { classes, sector, built_at: new Date(now || Date.now()).toISOString() },
    });
    if (!created) continue;                 // another replica got here first
    if (reason) {
      // eslint-disable-next-line no-await-in-loop
      await Store.markSkipped(row.id, reason, { classes: classes.length });
      bump(reason);
      continue;
    }
    inserted += 1;
  }

  logEvent('lp_quiz.cohort_built', {
    nudgeDate, candidates: candidateIds.length, inserted, skipped,
  });
  return { inserted, skipped, built: true };
}

/**
 * The sweeper's per-kind hook. Called on every tick; builds at most once a day.
 * @param {{now?: Date}} args
 */
async function prepare({ now } = {}) {
  const at = now ? new Date(now) : new Date();
  if (!enabled()) return { built: false, inserted: 0, reason: 'disabled' };
  const nudgeDate = PktTime.pktDate(at);
  const due = PktTime.pktHour(at) > sendHour()
    || (PktTime.pktHour(at) === sendHour() && PktTime.pktMinute(at) >= sendMinute());
  if (!due) return { built: false, inserted: 0, reason: 'before_send_time' };
  return buildCohort({ nudgeDate, now: at });
}

// ─── one teacher's lessons for a day (the class link's evening round) ───────

const PKT_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The lessons each teacher took that count for `dayPkt`, by this cohort's own rule: the cutoff
 * (a lesson taken after it is the next school day's), lesson assets only (never an answer key),
 * no assessment segment, no held subject, and only a version that has a slide script. WhatsApp
 * deliveries and app opens, as the build reads them. Nothing else here reads it: the class link's
 * evening round imports it (thousands of classes at once, so it is batched), and the round is
 * written from exactly what this offer would name.
 *
 * Read-only. One teacher reads only their own app opens; many read the window once, as the build
 * does. A failed app-open read is logged and the WhatsApp lessons still count; a failed download
 * read throws (the caller decides).
 *
 * @param {string[]} teacherIds  users.id
 * @param {string} dayPkt        a PKT calendar date, YYYY-MM-DD
 * @returns {Promise<Map<string, {key: string, grade: *, subject: *, lessons: object[]}[]>>} every id
 *   asked for is a key; [] when it took nothing that counts
 */
async function lpTakenFor(teacherIds, dayPkt) {
  const ids = [...new Set((teacherIds || []).filter((id) => typeof id === 'string' && id))];
  const out = new Map(ids.map((id) => [id, []]));
  if (!ids.length || !PKT_DATE_RE.test(String(dayPkt || ''))) return out;
  const upper = PktTime.atPkt(dayPkt, cutoffHour(), 0);
  const lower = new Date(PktTime.atPkt(dayPkt, 0, 0).getTime() - WINDOW_DAYS * 86400000);
  const rows = [];
  for (const part of chunks(ids)) {
    // eslint-disable-next-line no-await-in-loop
    rows.push(...await pagedRows('lp taken: downloads', () => supabase
      .from('niete_lp_downloads')
      .select('user_id, lesson_id, asset_id, version_stamp, content_hash, grade, subject, chapter_number, segment_index, created_at')
      .in('user_id', part)
      .eq('status', 'sent')
      .gte('created_at', lower.toISOString())
      .lt('created_at', upper.toISOString())));
  }
  let opened = [];
  try {
    opened = ids.length === 1
      ? await AppOpens.teacherViewerOpensBetween(ids[0], lower.toISOString(), new Date(upper.getTime() - 1).toISOString(), 200)
      : (await AppOpens.viewerOpensAsDownloads(lower.toISOString(), upper.toISOString())).filter((r) => out.has(r.user_id));
  } catch (err) {
    logToFile('lp taken: app opens unreadable — WhatsApp lessons only', { error: err.message }, 'error');
  }
  const taken = [...rows, ...opened].filter((r) => r.asset_id && cohortRuleDate(r.created_at) === dayPkt);
  if (!taken.length) return out;
  const lessonAssets = await lessonAssetIds(taken.map((r) => r.asset_id));
  const lessons = taken.filter((r) => lessonAssets.has(r.asset_id)
    && !String(r.lesson_id || '').endsWith(ASSESSMENT_SUFFIX)
    && !ReligiousHold.isHeldLesson(r));
  const sourced = lessons.length ? await SourceStore.resolvableVersions(lessons) : new Set();
  for (const g of groupLessons(lessons.filter((r) => sourced.has(SourceStore.versionKey(r))))) {
    if (out.has(g.userId)) out.set(g.userId, g.classes);
  }
  return out;
}

/**
 * One teacher's lessons for `dayPkt` (lpTakenFor for one id).
 * @returns {Promise<{nudgeDate: string|null, classes: object[]}>}
 */
async function lpTakenToday(teacherId, dayPkt) {
  if (!teacherId || !PKT_DATE_RE.test(String(dayPkt || ''))) return { nudgeDate: dayPkt || null, classes: [] };
  const map = await lpTakenFor([teacherId], dayPkt);
  return { nudgeDate: dayPkt, classes: map.get(teacherId) || [] };
}

// ─── the send (the sweeper's handler for this kind) ──────────────────────────

/** The free-form window a teacher opens by writing to the bot (D3). */
const WINDOW_MS = 24 * 60 * 60 * 1000;
/** WhatsApp: 10 list rows in total, so nine classes plus "Not today". */
const MAX_CLASS_ROWS = 9;
/** WhatsApp field caps, in code points. */
const CAPS = Object.freeze({ rowTitle: 24, rowDesc: 72, button: 20, footer: 60 });
const QUIZ_SOURCE = LP_V8;            // never 'lesson_plan', the column default
/** A language's own digits, where its prose uses them (Urdu: U+06F0–06F9, never ٠١٢٣). */
const NATIVE_DIGITS = Object.freeze({ ur: '۰۱۲۳۴۵۶۷۸۹' });
/** The questions a quiz has — the number the offer promises ({q} in its copy). */
const QUESTION_COUNT = 8;
/** The user_feature_first_use row that counts this offer's intro film — never the coaching film's. */
const FILM_FEATURE_KEY = 'lp_quiz_offer';
/** A language's own subject names, keyed on the lp612 canonical name. English is the name itself. */
const SUBJECT_NAMES = Object.freeze({ ur: SUBJECT_NAMES_UR });

const cps = (s) => [...String(s == null ? '' : s)].length;

/**
 * Western digits by default — the coaching offer and the teacher's pre-send PDF
 * write Western digits inside Urdu, and the two offers should read alike.
 * LP_QUIZ_OFFER_NATIVE_DIGITS=on (read at call time) writes the language's own.
 */
function nativeDigits() {
  return (process.env.LP_QUIZ_OFFER_NATIVE_DIGITS || '').trim().toLowerCase() === 'on';
}

function digitsFor(n, language) {
  const str = String(n == null ? '' : n);
  const digits = nativeDigits() ? NATIVE_DIGITS[language] : null;
  return digits ? str.replace(/[0-9]/g, (d) => digits[Number(d)]) : str;
}

// ─── the intro film ──────────────────────────────────────────────────────────

/**
 * Explicit map (not a computed `process.env[...]`) so
 * tests/setup/env-template-completeness.test.js and a plain grep can both see
 * the two per-language names. Same shape as the coaching offer's film.
 */
const INTRO_VIDEO_BY_LANGUAGE = {
  ur: () => process.env.LP_QUIZ_OFFER_INTRO_VIDEO_UR,
  en: () => process.env.LP_QUIZ_OFFER_INTRO_VIDEO_EN,
};

/** Per-language film first, the shared one second, null when neither is set. */
function introVideo(language) {
  const shared = (process.env.LP_QUIZ_OFFER_INTRO_VIDEO || '').trim() || null;
  const perLanguage = INTRO_VIDEO_BY_LANGUAGE[language];
  if (!perLanguage) return shared;
  return (perLanguage() || '').trim() || shared;
}

/** How many offers carry the film, per teacher. 0 is legitimate ("never"); anything unreadable is 1. */
function introVideoShows() {
  const raw = (process.env.LP_QUIZ_OFFER_INTRO_VIDEO_SHOWS || '').trim();
  if (raw === '') return 1;
  const n = parseInt(raw, 10);
  return Number.isNaN(n) || n < 0 ? 1 : n;
}

const titleCase = (s) => String(s || '').split(' ').filter(Boolean)
  .map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

/** When the full English name would overflow a 24-code-point row title. */
const EN_SHORT = Object.freeze({
  // Only reached when the full title overruns its field: never for a K-5 list
  // row ("Grade 4 · Mathematics" is 21 of 24), but it is for a 20-code-point
  // button, which the two-class film offer uses.
  mathematics: 'Maths',
  'general science': 'Science',
  'general knowledge': 'Gen. Knowledge',
  'social studies': 'Social Studies',
  'pakistan studies': 'Pak Studies',
});

/**
 * A subject as the teacher reads it. Download rows carry the catalog key
 * (`math`, `general_science`); the lp612 folding maps every spelling to one
 * canonical name, which is what the Urdu table is keyed on.
 */
function subjectName(subject, language, { short = false } = {}) {
  const canon = normalizeSubject(String(subject == null ? '' : subject).replace(/_/g, ' '));
  const local = SUBJECT_NAMES[language];
  if (local && local[canon]) return local[canon];
  if (short && EN_SHORT[canon]) return EN_SHORT[canon];
  return titleCase(canon) || 'Lesson';
}

/** "Grade 4 · Mathematics", fitted to the 24-code-point list row title. */
function rowTitle(cls, language) {
  const grade = digitsFor(cls.grade, language);
  const make = (short) => resolveUx('lpQuizOfferRowTitle', {
    language, params: { grade, subject: subjectName(cls.subject, language, { short }) },
  });
  let title = make(false);
  if (cps(title) > CAPS.rowTitle) title = make(true);
  return Catalog.clip(title, CAPS.rowTitle);
}

/** The topics of a class's lessons, fitted to the 72-code-point description. */
function rowDescription(cls, language) {
  const topics = (cls.lessons || []).map((l) => l.topic).filter(Boolean).join(' · ');
  if (!topics) return null;
  const overhead = cps(resolveUx('lpQuizOfferRowDesc', { language, params: { topics: '' } }));
  return resolveUx('lpQuizOfferRowDesc', {
    language, params: { topics: Catalog.clip(topics, CAPS.rowDesc - overhead) },
  });
}

function shapeOf(classes) {
  if (classes.length > 1) return 'list';
  return classes[0].lessons.length > 1 ? 'class' : 'one';
}

function yesNoButtons(nudgeId, language) {
  return [
    { id: `lpquiz_yes_${nudgeId}`, title: resolveUx('lpQuizYes', { language }) },
    { id: `lpquiz_no_${nudgeId}`, title: resolveUx('lpQuizNo', { language }) },
  ];
}

/**
 * Two classes while the intro film is still being shown: the list, as THREE
 * reply buttons under the film — one message instead of the film and then the
 * list (a list message cannot carry a video header; a buttons message can).
 *
 * Nothing the two messages said is dropped: the body is the list's own body,
 * then one line per class with that row's topics (the row descriptions), and the
 * film's caption becomes the footer. The button ids are the list rows' ids, so
 * a tap is answered exactly as the row tap was (handleButton → handleListPick).
 *
 * Null — and the caller keeps the film-then-list shape — when a class title
 * cannot fit a 20-code-point button even with its short subject name, or the
 * body would overrun 1,024 code points.
 */
function twoClassFilmOffer(nudgeId, classes, language, listBodyText) {
  const titleWithin = (cls, cap) => {
    const grade = digitsFor(cls.grade, language);
    for (const short of [false, true]) {
      const t = resolveUx('lpQuizOfferRowTitle', {
        language, params: { grade, subject: subjectName(cls.subject, language, { short }) },
      });
      if (cps(t) <= cap) return t;
    }
    return null;
  };
  const buttons = [];
  const lines = [];
  for (const cls of classes) {
    const title = titleWithin(cls, CAPS.button);
    if (!title) return null;
    buttons.push({ id: `lpquiz_pick_${nudgeId}_${cls.key}`, title });
    const topics = rowDescription(cls, language);
    lines.push(topics ? `• ${rowTitle(cls, language)} — ${topics}` : `• ${rowTitle(cls, language)}`);
  }
  const none = resolveUx('lpQuizOfferNone', { language });
  if (cps(none) > CAPS.button) return null;
  buttons.push({ id: `lpquiz_none_${nudgeId}`, title: none });
  const body = mergeWithinCap([listBodyText, lines.join('\n')], FIELD_CAPS.body);
  if (!body) return null;
  return { body, buttons, footer: Catalog.clip(resolveUx('lpQuizOfferFilmCaption', { language }), CAPS.footer) };
}

async function teacherById(userId) {
  const { data, error } = await supabase.from('users')
    .select(TEACHER_COLUMNS)
    .eq('id', userId)
    .is('deleted_at', null)   // a teacher retired since 15:00 is not offered
    .maybeSingle();
  if (error) throw new Error(`lp quiz offer: user read failed — ${error.message}`);
  if (!data || !data.phone_number) {
    throw new Error(`lp quiz offer: user ${userId} not found`);
  }
  return data;
}

async function hasRowSince(table, column, userId, sinceIso) {
  const { data, error } = await supabase.from(table)
    .select('id')
    .eq(column, userId)
    .gte('created_at', sinceIso)
    .limit(1);
  if (error) throw new Error(`lp quiz offer: ${table} read failed — ${error.message}`);
  return (data || []).length > 0;
}

/**
 * The facts `preChecks` needs, read fresh at send time: the cohort was built at
 * 15:00 and the day can have moved since (a coaching session, a yes to the
 * coaching ask, a closed window).
 */
async function sendTimeFacts(row, user, at) {
  const since = PktTime.atPkt(row.nudge_date, 0, 0).toISOString();
  const last = user.last_message_at ? new Date(user.last_message_at).getTime() : NaN;
  const [coachedToday, offeredToday, coachingRow, todays] = await Promise.all([
    hasRowSince('coaching_sessions', 'user_id', row.user_id, since),
    hasRowSince('quizzes', 'teacher_id', row.user_id, since),
    Store.todayRow(row.user_id, 'coaching_after_lp', row.nudge_date),
    Store.rowsFor(row.user_id, { kind: KIND, fromDate: row.nudge_date, toDate: row.nudge_date }),
  ]);
  return {
    windowOpen: Number.isFinite(last) && at.getTime() - last < WINDOW_MS,
    coachedToday,
    offeredToday,
    coachingYesToday: Boolean(coachingRow && coachingRow.choice === 'yes'),
    sentToday: (todays || []).some((r) => r.id !== row.id && r.status === 'sent'),
  };
}

/**
 * Deliver one claimed `lp_quiz_offer` row. The sweeper records the outcome —
 * this function never marks the row itself, or every row would be written twice.
 *
 * @returns {Promise<{sent:true, messageIds:string[], context:Object}|{skipped:string}>}
 * @throws when the teacher is gone or WhatsApp refuses — the sweeper marks the
 *   row failed, which is a defect to look at, never a quiet success.
 */
async function send(row, { now, windowTemplate = WindowClosedTemplate } = {}) {
  const at = now ? new Date(now) : new Date();
  const skip = (reason) => {
    logEvent('lp_quiz.offer_skipped', { nudgeId: row.id, userId: row.user_id, reason, at: 'send' });
    return { skipped: reason };
  };

  if (!enabled()) return skip('disabled');
  // New quiz builds switched off (app_settings quiz_new_builds, config/quiz-build-switch): no quiz could be made, so
  // a teacher who said yes would only get a second message saying it could not start.
  if (await BuildSwitch.newBuildsOff()) return skip(BuildSwitch.BUILDS_OFF);
  // Never at night. `prepare` builds the cohort on any tick from the send hour to
  // midnight and books every row for the send hour, so a late build is due at once;
  // an offer about today's lessons at 22:00 is stale, not deferred (the coaching ask
  // keeps the same rule). The window is the shared one (NUDGE_QUIET_HOURS_PKT).
  if (PktTime.deferQuietHours(at).getTime() !== at.getTime()) return skip('quiet_hours');
  const classes = ((row.context && row.context.classes) || []).filter((c) => c && (c.lessons || []).length);
  const lessonCount = classes.reduce((n, c) => n + c.lessons.length, 0);
  if (!lessonCount) return skip('no_lesson');

  const user = await teacherById(row.user_id);
  const reason = preChecks({
    isSchoolDay: true, sectorAllowed: true, lessonCount, ...(await sendTimeFacts(row, user, at)),
  });
  // quiz_offer_closed_window on: a closed-window skip says on its row and its event which way the offer was held
  // (held_path 'template' = the reminder template went, 'none' = nothing reached the teacher).
  const trace = reason === 'window_closed' && (await ClosedWindow.settings()).trace;
  if (reason === 'window_closed' && await windowTemplate.templateName()) {
    const res = await windowTemplate.sendWindowClosedTemplate({ user });
    const held = trace ? { held_path: res && res.sent ? 'template' : 'none' } : {};
    logEvent('lp_quiz.offer_skipped', { nudgeId: row.id, userId: row.user_id, reason: 'window_closed_template', at: 'send', ...res, ...held });
    return { skipped: 'window_closed_template', context: { ...res, ...held } };
  }
  if (trace) {
    logEvent('lp_quiz.offer_skipped', { nudgeId: row.id, reason, at: 'send', held_path: 'none' });
    return { skipped: reason, context: { held_path: 'none' } };
  }
  if (reason) return skip(reason);

  const language = teacherLanguageFor({ preferredLanguage: user.preferred_language });
  const shape = shapeOf(classes);
  const to = user.phone_number;
  const context = { shape, class_count: classes.length, language };
  // Meta's message id, kept on the row (context.message_ids) so "did this
  // teacher get the offer?" can be matched to a delivery webhook. Reported by
  // the send; the boolean it returns stays the delivery verdict.
  const messageIds = [];
  // The last send error, so a send that never reached Meta can be tried again (bd-6jaq0i, send-retry.js).
  let sendError = null;
  const sendOpts = { onMessageId: (id) => messageIds.push(id), onError: (e) => { sendError = e; } };
  let ok;
  // The intro film, in the teacher's language, while their count is under
  // LP_QUIZ_OFFER_INTRO_VIDEO_SHOWS. No film configured: nothing is read.
  const video = introVideo(language);
  const shownCount = video ? await FeatureIntro.introShownCount(row.user_id, FILM_FEATURE_KEY) : 0;
  const wantVideo = Boolean(video) && shownCount < introVideoShows();
  let videoSent = false;

  if (shape === 'list') {
    const shown = classes.slice(0, MAX_CLASS_ROWS);
    const dropped = classes.slice(MAX_CLASS_ROWS).map((c) => c.key);
    const rows = shown.map((cls) => {
      const description = rowDescription(cls, language);
      return {
        id: `lpquiz_pick_${row.id}_${cls.key}`,
        title: rowTitle(cls, language),
        ...(description ? { description } : {}),
      };
    });
    rows.push({ id: `lpquiz_none_${row.id}`, title: resolveUx('lpQuizOfferNone', { language }) });
    const list = {
      body: {
        text: resolveUx('lpQuizOfferListBody', {
          language, params: { n: digitsFor(classes.length, language), q: digitsFor(QUESTION_COUNT, language) },
        }),
      },
      action: {
        button: resolveUx('lpQuizOfferListButton', { language }),
        sections: [{ rows }],
      },
    };
    if (dropped.length) {
      list.footer = Catalog.clip(resolveUx('lpQuizOfferMore', {
        language, params: { n: digitsFor(dropped.length, language) },
      }), CAPS.footer);
      context.dropped_classes = dropped;
    }
    // A list message cannot carry a video header. Two classes fit three reply
    // buttons, so they ride under the film as ONE message; otherwise the film
    // goes first as its own message, awaited, so it lands above the list. A film
    // that fails never holds the offer back — the list goes alone.
    const asButtons = wantVideo && classes.length === 2
      ? twoClassFilmOffer(row.id, classes, language, list.body.text)
      : null;
    if (asButtons) {
      videoSent = await WhatsAppService.sendVideoWithButtons(
        to, video, asButtons.body, asButtons.buttons, { ...sendOpts, footer: asButtons.footer });
      if (videoSent) {
        ok = true;
      } else {
        logToFile('⚠️ lp quiz offer: film-with-buttons failed, sending the list alone', { nudgeId: row.id }, 'warn');
      }
    } else if (wantVideo) {
      videoSent = await WhatsAppService.sendVideoFromUrl(to, video, resolveUx('lpQuizOfferFilmCaption', { language }));
      if (!videoSent) logToFile('⚠️ lp quiz offer: intro video failed, sending the list alone', { nudgeId: row.id }, 'warn');
    }
    if (!ok) ok = await WhatsAppService.sendInteractiveMessage(to, list, sendOpts);
  } else {
    const cls = classes[0];
    const first = cls.lessons[0];
    const grade = digitsFor(cls.grade, language);
    const q = digitsFor(QUESTION_COUNT, language);
    const subject = subjectName(cls.subject, language);
    let body;
    if (shape === 'class') {
      body = resolveUx('lpQuizOfferClass', {
        language,
        params: { n: digitsFor(cls.lessons.length, language), q, grade, subject, topic: first.topic || subject },
      });
    } else if (first.topic) {
      body = resolveUx('lpQuizOfferOne', { language, params: { topic: first.topic, q } });
    } else {
      body = resolveUx('lpQuizOfferOneUntitled', { language, params: { grade, subject, q } });
    }
    const buttons = yesNoButtons(row.id, language);
    if (wantVideo) {
      videoSent = await WhatsAppService.sendVideoWithButtons(to, video, body, buttons, sendOpts);
      if (!videoSent) logToFile('⚠️ lp quiz offer: intro video failed, sending plain buttons', { nudgeId: row.id }, 'warn');
      ok = videoSent;
    }
    if (!ok) ok = await WhatsAppService.sendInteractiveButtons(to, { body, buttons }, sendOpts);
  }
  // Counted only when the film actually went; FeatureIntro is not touched at
  // all when no film is configured.
  if (videoSent) await FeatureIntro.markVideoShown(row.user_id, FILM_FEATURE_KEY, { incrementIntroCount: true });

  const offerFunnel = {
    nudge_id: row.id, teacher_id: row.user_id, source: QUIZ_SOURCE, channel: 'lp_offer', n: classes.length,
  };
  // Never reached Meta (24 Nov 2026: 102 offers lost to ENETUNREACH): ask the sweeper for another try. Not
  // counted as an offer yet, so the funnel counts it once, when it finally goes or finally fails.
  const retry = !ok && SendRetry.nextTry(row, sendError, at);
  if (retry) {
    logEvent('lp_quiz.offer_retry', { nudgeId: row.id, tries: retry.tries, code: retry.code });
    throw SendRetry.retryError(`lp quiz offer: WhatsApp not reached (${retry.code}); retry ${retry.tries}`, retry);
  }
  if (!ok) {
    logToFile('❌ lp quiz offer: WhatsApp refused the offer', { nudgeId: row.id, shape }, 'error');
    Funnel.emit('offer_made', { ...offerFunnel, delivered: false });
    throw new Error(`lp quiz offer: WhatsApp refused the ${shape} offer`);
  }
  Funnel.emit('offer_made', { ...offerFunnel, delivered: true });
  logEvent('lp_quiz.offer_sent', {
    nudgeId: row.id, userId: row.user_id, shape, classes: classes.length,
    dropped: (context.dropped_classes || []).length, language,
    withVideo: Boolean(videoSent), shownCount,
    // The two-class list sent as film + three buttons in one message.
    asButtons: shape === 'list' && Boolean(videoSent) && classes.length === 2 && !context.dropped_classes,
  });
  return { sent: true, messageIds, context };
}

// ─── the answer ──────────────────────────────────────────────────────────────

// A nudge id is a uuid (no underscore), so the first `_` after it starts the
// class key — which itself may contain underscores (`g5_general_science`).
const BUTTON_RX = /^lpquiz_(yes|no)_([^_]+)$/;
const PICK_RX = /^lpquiz_pick_([^_]+)_([a-z0-9_]+)$/;
const NONE_RX = /^lpquiz_none_([^_]+)$/;

// bd-ehz254.42: the reply answers a tap she just made, so an outage gets a short retry in place, never a later copy
// that would land after whatever she did next. 14 Dec 2026: 3 replies lost to Meta's 131000 / #2 is_transient.
const REPLY_RETRIES = 2;
const REPLY_WAIT_MS = 3000;

async function reply(to, key, language) {
  const text = resolveUx(key, { language });
  for (let tries = 0; ; tries += 1) {
    let sendError = null;
    const ok = await WhatsAppService.sendMessage(to, text, { onError: (e) => { sendError = e; } });
    if (ok) return;
    if (tries >= REPLY_RETRIES || !SendRetry.isRetryable(sendError)) break;
    logEvent('lp_quiz.reply_retry', { key, tries: tries + 1 });
    await new Promise((resolve) => setTimeout(resolve, REPLY_WAIT_MS));
  }
  logToFile('❌ lp quiz offer: reply not delivered', { key }, 'error');
}

/**
 * The row a tap answers, or why it cannot be answered. A tap belongs to the
 * teacher the row was sent to, on a row that was sent, within a day of it.
 */
async function answerable(nudgeId, user, at) {
  const row = await Store.byId(nudgeId);
  if (!row || row.kind !== KIND) return { state: 'expired', row: null };
  if (user && user.id && row.user_id !== user.id) return { state: 'expired', row: null };
  if (row.quiz_id) return { state: 'already', row };
  if (row.status !== 'sent') return { state: 'expired', row };
  const sentAt = new Date(row.sent_at || row.scheduled_at).getTime();
  if (!Number.isFinite(sentAt) || at.getTime() - sentAt > WINDOW_MS) return { state: 'expired', row };
  return { state: 'open', row };
}

/**
 * The quizzes row for an LP-born quiz, exactly as PLAN_R8 §2.3 names it.
 *
 * `askLanguage`: the teacher has still to choose the quiz language, so the row
 * waits `offered` at `awaiting_language` — the state the transcript quiz's ask
 * leaves its own row in, which is what its tq_lang_ handler flips.
 */
async function insertQuiz(row, cls, { askLanguage = false } = {}) {
  const lessons = cls.lessons.map((l) => ({
    lesson_id: l.lesson_id,
    asset_id: l.asset_id,
    version_stamp: l.version_stamp,
    content_hash: l.content_hash,
    delivered_at: l.delivered_at,
  }));
  const first = cls.lessons[0];
  const { data, error } = await supabase.from('quizzes')
    .insert({
      teacher_id: row.user_id,
      quiz_source: QUIZ_SOURCE,
      coaching_session_id: null,
      lesson_plan_id: null,
      topic: first.topic || `${subjectName(cls.subject, 'en')} lesson`,
      grade: cls.grade == null ? null : String(cls.grade),
      subject: cls.subject || null,
      status: askLanguage ? 'offered' : 'generating',
      meta: {
        step: askLanguage ? 'awaiting_language' : 'digest',
        ...(askLanguage ? { awaiting_language: true } : {}),
        source: 'lp_offer',
        nudge_id: row.id,
        lessons,
        lesson_links: require('../quiz/quiz-lesson-link').fromPlanLessons(lessons),
        class: { grade: cls.grade, subject: cls.subject },
        lesson_date: row.nudge_date,
        claimed_at: new Date().toISOString(),
        // Committed now unless the language is still to be chosen — then the
        // answer to that ask dates it (transcript-quiz-offer startGenerating).
        ...(askLanguage ? {} : { accepted_at: new Date().toISOString() }),
      },
    })
    .select('id')
    .single();
  if (error || !data) throw new Error(`lp quiz offer: quiz insert failed — ${error ? error.message : 'no row'}`);
  return data.id;
}

async function accept(nudgeId, key, from, user, at) {
  const language = teacherLanguageFor({ preferredLanguage: user && user.preferred_language });
  const { state, row } = await answerable(nudgeId, user, at);
  if (state === 'already') {
    await reply(from, 'tqAlreadyMaking', language);
    return true;
  }
  const classes = (row && row.context && row.context.classes) || [];
  const cls = state === 'open'
    ? (key ? classes.find((c) => c.key === key) : (classes.length === 1 ? classes[0] : null))
    : null;
  if (!cls || !(cls.lessons || []).length) {
    logEvent('lp_quiz.offer_answered', { nudgeId, choice: 'expired', state });
    Funnel.emit('offer_answered', {
      nudge_id: nudgeId, teacher_id: user && user.id, source: QUIZ_SOURCE, channel: 'lp_offer', choice: 'expired',
    });
    await reply(from, 'lpQuizExpired', language);
    return true;
  }

  // A class in a held subject makes no quiz, whenever the offer naming it was
  // built. The offer stays open, so another class on the same list can be picked.
  if (cls.lessons.some((l) => ReligiousHold.isHeldLesson({ subject: cls.subject, lesson_id: l.lesson_id }))) {
    logEvent('lp_quiz.lesson_held', {
      nudgeId, userId: row.user_id, class: cls.key, reason: ReligiousHold.HELD_REASON, at: 'tap',
    });
    await reply(from, 'tqLpLessonUnavailable', language);
    return true;
  }

  const choice = key ? `class:${key}` : 'yes';
  await Store.recordAnswer(row.id, { choice });
  logEvent('lp_quiz.offer_answered', { nudgeId, userId: row.user_id, choice });
  Funnel.emit('offer_answered', { nudge_id: nudgeId, teacher_id: row.user_id, source: QUIZ_SOURCE, channel: 'lp_offer', choice });

  // bd-97daxo.34.6: a 6-12 / GB class is made by the lp612 provider, as /quiz makes it.
  if (cls.source === 'lp612') {
    return require('./lp-quiz-offer-612').acceptLp612({ row, cls, from, user, language, reply });
  }

  // The quiz language is the teacher's to choose, exactly as on the quiz born
  // from a recording: every subject but Urdu and Islamiyat is asked first.
  const askLanguage = needsLanguageAsk(cls.subject);

  // ONE QUIZ PER LESSON, whichever door asked (lp-lesson-claim). A lesson the
  // teacher already made a quiz for from /quiz since this offer went out is
  // left out of the class; with nothing left, nothing new is made.
  // QUIZ_MENU_LESSON_ROWS off: the tap inserts its own quiz with no claim, as before.
  const claiming = QuizMenuFlags.lessonRows();
  const since = new Date(Math.min(...cls.lessons.map((l) => new Date(l.delivered_at || row.scheduled_at).getTime()))
    - 86400000).toISOString();
  const taken = new Set(!claiming ? [] : (await LessonClaim.coveringQuizzes(row.user_id, cls.lessons.map((l) => l.lesson_id), { since }))
    .flatMap((q) => LessonClaim.lessonIdsOf(q)));
  const open = { ...cls, lessons: cls.lessons.filter((l) => !taken.has(l.lesson_id)) };
  if (!open.lessons.length) {
    logEvent('lp_quiz.quiz_claimed', { nudgeId, won: false, reason: 'covered', userId: row.user_id, class: cls.key });
    await reply(from, 'lpQuizAlreadyHave', language);
    return true;
  }
  const claim = !claiming
    ? { won: true, quizId: await insertQuiz(row, open, { askLanguage }) }
    : await LessonClaim.claimLessons({
      teacherId: row.user_id,
      lessonIds: open.lessons.map((l) => l.lesson_id),
      since,
      insert: () => insertQuiz(row, open, { askLanguage }),
      via: 'lp_offer',
    });
  if (!claim.won) {
    logEvent('lp_quiz.quiz_claimed', { nudgeId, won: false, reason: claim.reason, userId: row.user_id, class: cls.key });
    await reply(from, claim.existing ? 'lpQuizAlreadyHave' : 'tqAlreadyMaking', language);
    return true;
  }
  const { quizId } = claim;
  if (!(await Store.claimQuiz(row.id, quizId))) {
    // Another tap (or replica) claimed this offer first; its quiz is the one.
    const { error } = await supabase.from('quizzes').delete().eq('id', quizId);
    if (error) logToFile('❌ lp quiz offer: could not remove the losing quiz row', { quizId, error: error.message }, 'error');
    logEvent('lp_quiz.quiz_claimed', { nudgeId, quizId, won: false });
    await reply(from, 'tqAlreadyMaking', language);
    return true;
  }

  // The quiz's own state machine: the ask, its answer, and the one place an
  // lp_v8 quiz is queued. Required here, never the other way round.
  const TranscriptQuizOffer = require('../quiz/transcript-quiz-offer.service');
  if (askLanguage) {
    // The transcript quiz's own ask and buttons (tq_lang_<code>_<quizId>); its
    // handler generates this row once the teacher answers. Nothing is queued
    // until then. The subject rule is the first, easy tap.
    // No digest yet (the author digests the planned lesson after the answer):
    // the ask's examples fit the class's subject.
    await TranscriptQuizOffer.sendLanguageAsk(quizId, from, language, quizLanguageFor(cls.subject, null), {
      subject: cls.subject,
    });
    logEvent('lp_quiz.language_asked', { nudgeId, quizId, userId: row.user_id, class: cls.key });
  } else if (!(await TranscriptQuizOffer.queueLpQuiz({ quizId, nudgeId: row.id, phone: from, language }))) {
    return true;
  } else {
    // Urdu / Islamiyat: no language to ask, so the yes IS the commitment.
    Funnel.emit('accepted', {
      quiz_id: quizId, nudge_id: row.id, teacher_id: row.user_id, source: QUIZ_SOURCE, channel: 'lp_offer',
    });
  }
  logEvent('lp_quiz.quiz_claimed', {
    nudgeId, quizId, won: true, userId: row.user_id, class: cls.key, lessons: open.lessons.length, quiz_source: QUIZ_SOURCE,
    awaiting_language: askLanguage,
  });
  return true;
}

async function decline(nudgeId, from, user, at) {
  const language = teacherLanguageFor({ preferredLanguage: user && user.preferred_language });
  const { state, row } = await answerable(nudgeId, user, at);
  if (state === 'already') {
    await reply(from, 'tqAlreadyMaking', language);
    return true;
  }
  if (state !== 'open') {
    logEvent('lp_quiz.offer_answered', { nudgeId, choice: 'expired', state });
    Funnel.emit('offer_answered', {
      nudge_id: nudgeId, teacher_id: user && user.id, source: QUIZ_SOURCE, channel: 'lp_offer', choice: 'expired',
    });
    await reply(from, 'lpQuizExpired', language);
    return true;
  }
  await Store.recordAnswer(row.id, { choice: 'no' });
  logEvent('lp_quiz.offer_answered', { nudgeId, userId: row.user_id, choice: 'no' });
  Funnel.emit('offer_answered', { nudge_id: nudgeId, teacher_id: row.user_id, source: QUIZ_SOURCE, channel: 'lp_offer', choice: 'no' });
  await reply(from, 'lpQuizDeclined', language);
  return true;
}

/**
 * `lpquiz_yes_<id>` / `lpquiz_no_<id>` — and the class ids `lpquiz_pick_…` /
 * `lpquiz_none_…`, which arrive as BUTTON replies when a two-class offer went out
 * as film + three buttons (twoClassFilmOffer). They are answered exactly as the
 * list rows they stand in for. False when the id is not ours.
 */
async function handleButton(buttonId, from, user, { now } = {}) {
  const m = BUTTON_RX.exec(buttonId || '');
  if (!m) return handleListPick(buttonId, from, user, { now });
  const at = now ? new Date(now) : new Date();
  return m[1] === 'yes' ? accept(m[2], null, from, user, at) : decline(m[2], from, user, at);
}

/** `lpquiz_pick_<id>_<classKey>` / `lpquiz_none_<id>`. False when the id is not ours. */
async function handleListPick(rowId, from, user, { now } = {}) {
  const at = now ? new Date(now) : new Date();
  const pick = PICK_RX.exec(rowId || '');
  if (pick) return accept(pick[1], pick[2], from, user, at);
  const none = NONE_RX.exec(rowId || '');
  if (none) return decline(none[1], from, user, at);
  return false;
}

// Registered at load: the worker requires this module, and the sweeper claims
// only kinds something in the process has registered. A failure here must not
// break the require chain (the webhook loads this module for the taps), so it
// is logged at error level: an unregistered kind is never claimed, silently.
try {
  require('./teacher-nudges.sweeper').register(KIND, (row, opts) => send(row, opts), { prepare });
} catch (err) {
  logToFile('lp quiz offer: sweeper registration failed — no offers will be sent', { error: err.message }, 'error');
}

module.exports = {
  KIND,
  SKIP_REASONS_USED,
  ASSESSMENT_SUFFIX,
  enabled,
  sendHour,
  sendMinute,
  cutoffHour,
  pilotSectors,
  cohortRuleDate,
  // The /quiz lesson-plan rows (quiz/lp-v8-lesson-provider) name and date a
  // lesson exactly as this offer does.
  catalogTopic,
  subjectName,
  classKey,
  groupLessons,
  preChecks,
  sectorFor,
  buildCohort,
  // The class link's evening round: teachers' lessons for a day, by the cohort rule.
  lpTakenFor,
  lpTakenToday,
  forgetEmptyDays,
  prepare,
  send,
  rowTitle,
  handleButton,
  handleListPick,
  REPLY_RETRIES,
  REPLY_WAIT_MS,
};
