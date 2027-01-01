/**
 * bd-2460 — shared, fail-closed feature flags backed by `app_settings`.
 *
 * Why the database and not an env var: the bot and the dashboard are separate
 * Railway services with separate environments. An env var would have to be set
 * twice and could drift, which is exactly the "two surfaces, two answers"
 * problem this exists to prevent. They share one Supabase, so one row is one
 * answer for both.
 *
 * `app_settings` is already the home for config flags (pic_lp_backend_ab) —
 * no new table.
 *
 * FAIL CLOSED, always. An absent row, a malformed value, or a failed lookup
 * all read as OFF. Turning a feature on has to be a deliberate act, and a
 * database hiccup must never expose something unfinished to teachers.
 */

// bd-fmf24g.46 — "teachers" (every users.role teacher) is read through the bot's module, so the portal and the
// WhatsApp app link give one answer to "is she on the teacher app?". The portal service deploys the whole repo.
const { isTeachersValue, isTeacherRole, isCoachRole } = require('../../bot/shared/services/teacher-audience');
// bd-sex15q.13 — the six ICT sectors an RM row may name (one list, the analytics gate's).
const { SECTORS } = require('./analytics-lists');

/** app_settings key for the UG_EG-backed Assessment Generator. */
const ASSESSMENT_GENERATOR_KEY = 'assessment_generator_enabled';

/** app_settings key for editing a generated paper (bd-hb8qs). */
const ASSESSMENT_EDITING_KEY = 'assessment_editing_enabled';

/**
 * What every surface says while the Assessment Generator is off. Kept
 * character-identical to the bot's /assessment fallback
 * (bot/shared/handlers/text-message.handler.js) so a teacher who tries
 * WhatsApp and then the portal gets one consistent answer.
 */
const ASSESSMENT_GENERATOR_OFF_MESSAGE =
  "The assessment generator is being prepared for you. We'll notify you when it's live.";

/** Flag cache: how long a row is held, and the cap on holding a failed read. See readFlagRow. */
const FLAG_CACHE_TTL_MS_DEFAULT = 30_000;
const FLAG_FAILURE_TTL_MS = 5_000;
const flagCaches = new WeakMap();

/** FLAG_CACHE_TTL_MS when it is a number >= 0 (0 turns the cache off), else 30 s. Read per fill, so a test can set it. */
function flagCacheTtlMs() {
  const raw = process.env.FLAG_CACHE_TTL_MS;
  const n = raw === undefined || raw === '' ? NaN : Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : FLAG_CACHE_TTL_MS_DEFAULT;
}

/** One uncached read of app_settings.key, as { data, error }; a thrown read comes back as an error. */
async function fetchFlagRow(supabase, key) {
  try {
    const { data, error } = await supabase
      .from('app_settings')
      .select('value')
      .eq('key', key)
      .maybeSingle();
    return { data: data || null, error: error || null };
  } catch (err) {
    return { data: null, error: { message: (err && err.message) || String(err) } };
  }
}

/**
 * The app_settings row for one key, from an in-process cache. GET /api/portal/config asks 13 keys on every
 * request, and uncached each one was a PostgREST GET: about half of all prod API traffic.
 *
 *   - A row (or no row) is held for FLAG_CACHE_TTL_MS, default 30 s, so a flag change shows within that.
 *   - A failed read is held for at most 5 s, so a DB blip cannot pin a flag off.
 *   - One read in flight per key: a burst of requests shares it.
 *   - It holds the ROW, never an answer, so every caller below keeps its own rule (lists, "teachers", strict).
 *
 * Keyed by client as well as key, so two clients never share an entry.
 *
 * @param {object} supabase
 * @param {string} key app_settings.key
 * @returns {Promise<{ data: object|null, error: object|null }>}
 */
function readFlagRow(supabase, key) {
  if (!supabase || (typeof supabase !== 'object' && typeof supabase !== 'function')) {
    return fetchFlagRow(supabase, key);
  }
  let cache = flagCaches.get(supabase);
  if (!cache) {
    cache = new Map();
    flagCaches.set(supabase, cache);
  }
  const hit = cache.get(key);
  if (hit && (hit.pending || Date.now() - hit.at < hit.ttl)) return hit.promise;

  const entry = { pending: true, at: 0, ttl: 0, promise: null };
  entry.promise = fetchFlagRow(supabase, key).then((row) => {
    const ttl = flagCacheTtlMs();
    entry.pending = false;
    entry.at = Date.now();
    entry.ttl = row.error ? Math.min(FLAG_FAILURE_TTL_MS, ttl) : ttl;
    return row;
  });
  cache.set(key, entry);
  return entry.promise;
}

/**
 * Read a boolean flag from app_settings.
 *
 * Only a real `true` (JSON boolean, or the string "true") counts as on.
 * Anything else — including 1, "yes", an object, or no row at all — is off.
 * Guessing at intent is how a half-configured flag turns a feature on by
 * accident.
 *
 * @param {object} supabase client for whichever service is asking
 * @param {string} key app_settings.key
 * @returns {Promise<boolean>}
 */
async function isFlagEnabled(supabase, key) {
  try {
    const { data, error } = await readFlagRow(supabase, key);
    if (error || !data) return false;

    let value = data.value;
    if (typeof value === 'string') {
      // JSONB can round-trip as a quoted string; tolerate both '"true"' and 'true'.
      try { value = JSON.parse(value); } catch (_) { /* fall through to the raw string */ }
    }
    if (value === true) return true;
    if (typeof value === 'string') return value.trim().toLowerCase() === 'true';
    return false;
  } catch (_) {
    return false;
  }
}

/**
 * @param {object} supabase
 * @returns {Promise<boolean>} whether the Assessment Generator is live
 */
function isAssessmentGeneratorEnabled(supabase) {
  return isFlagEnabled(supabase, ASSESSMENT_GENERATOR_KEY);
}

/** bd-3bvfj — app_settings key for teacher self-observation from the portal. */
const PORTAL_SELF_OBSERVATION_KEY = 'portal_self_observation';

/** bd-s1oo0.7 — app_settings key for the child test in the coach app (true or a pilot list). */
const PORTAL_CHILD_TEST_KEY = 'portal_child_test';

/** The coach's Learning assessment (the child takes the battery alone on the coach's phone): true or a pilot list. */
const PORTAL_CHILD_TEST_SA_KEY = 'portal_child_test_sa';

/**
 * The coach's per-session Results page for the Learning assessment (per task: how the child answered, the SA scale,
 * the recording's state; read only, no names). Same shape and rule as the keys above: true = everyone, a list of
 * users.id = a pilot, absent = off. Off, GET …/sa/session/:id/results is 404 and the page says "not available".
 */
const SA_RESULTS_VIEW_KEY = 'sa_results_view';

/**
 * Who reads ANY coach's session on that Results page (the admin view). Same shape and rule as the keys above: true =
 * everyone, a list of users.id = those users, absent = nobody. Checked for the portal SESSION user only; the bot then
 * skips its own-session check for that one read.
 */
const SA_RESULTS_ADMINS_KEY = 'sa_results_admins';

/**
 * The results dashboard on REAL sessions (GET …/sa/sessions): a coach's own sessions, a results admin's every coach's,
 * in the example dashboard's layout. Same shape and rule as the keys above: true = everyone, a list of users.id = a
 * pilot, absent = off. Off, the route is 404 and the page stays the example (or "not available").
 */
const SA_REAL_DASHBOARD_KEY = 'sa_real_dashboard';

/**
 * The visit review page (GET …/sa/session/:id/review, POST …/review/mark): one session item by item, with the
 * recordings, the app's and the scoring agents' marks, and a reviewer's own mark per item. Same shape and rule as the
 * keys above. Off, both routes are 404.
 */
const SA_REVIEW_PAGE_KEY = 'sa_review_page';

/**
 * bd-5rz1v.6 — app_settings key for a COACH running an /observe observation from
 * the portal (record or send the lesson, check the draft, the talk with the
 * teacher, send her the report). Same shape and rule as the key above.
 */
const PORTAL_COACH_OBSERVATION_KEY = 'portal_coach_observation';

/**
 * bd-5rz1v.12 — app_settings key for the portal's NEW UI (Direction B: light
 * screens, big rows, one bottom button, an indigo menu bar). It is designed and
 * shipped screen by screen behind this one row. Same shape and rule as the keys
 * above: true = everyone, a list of users.id = a pilot, absent = off.
 */
const PORTAL_NEW_UI_KEY = 'portal_new_ui';

/**
 * bd-o15qnr — app_settings key for the coach app v2 (the v18 coach design: Home
 * with today's visits, Scheduling, Observe, Schools & teachers). Same shape and
 * rule as the keys above: true = everyone, a list of users.id = a pilot,
 * absent = off. The portal shows it only to role=coach.
 */
const PORTAL_COACH_V2_KEY = 'portal_coach_v2';

/**
 * bd-fmf24g.1 — app_settings key for the TEACHER app v2 (the v28 teacher design:
 * Home with illustrated feature tiles, Lesson Plans, Digital Coaching, Training…).
 * Same shape and rule as the keys above: true = everyone, a list of users.id =
 * a pilot, absent = off. The portal shows it to teachers only (never the leader family).
 */
const PORTAL_TEACHER_V2_KEY = 'portal_teacher_v2';

/**
 * bd-snkn32 — app_settings key for "Make my own" lesson plan in the teacher app (Lesson Plans, grades 6-12): her class
 * answers rewrite the chapter's plan into a fork that is hers. Read only with portal_teacher_v2 on. Same shape and rule
 * as the keys above: true = everyone, a list of users.id = a pilot, "teachers" = every teacher, absent = off. Off, the
 * chapter page is today's and POST /api/portal/lp612/own is 404.
 */
const PORTAL_LP_MAKE_OWN_KEY = 'portal_lp_make_own';

/**
 * bd-snkn32.42 — "Made by a teacher": the shelf of approved own plans on the chapter page, read like
 * portal_lp_make_own (true / "teachers" / a list of users.id; with portal_teacher_v2 on). And the staff who approve a
 * plan before it is listed: LIST-ONLY (read with isUserListedInFlag, like portal_role_switch), anything else nobody.
 */
const PORTAL_LP_OWN_SHELF_KEY = 'portal_lp_own_shelf';

/**
 * "New" until used: the Lesson Plans FLN band and the Make my own card draw loud (green edge + "New") until this
 * teacher has used that kind, then plain (GET /api/portal/lp/new-tags). true = everyone, a list of users.id = a pilot,
 * "teachers" = every teacher; absent, malformed or a failed read = off (today's plain cards, the route is 404).
 */
const PORTAL_LP_NEW_TAGS_KEY = 'portal_lp_new_tags';

/**
 * bd-snkn32.56 — "Make my own" from a learning goal or topic (no textbook in class), grades 6-12. LIST-ONLY while it is
 * tested with a few teachers (read with isUserListedInFlag): a JSON list of users.id; true, "teachers", absent or a
 * failed read is nobody. Rides with portal_lp_make_own. The bot reads the same key (lp612-own-goal.store).
 */
const PORTAL_LP_OWN_GOAL_START_KEY = 'portal_lp_own_goal_start';
const PORTAL_LP_OWN_REVIEWERS_KEY = 'portal_lp_own_reviewers';

/**
 * bd-ik5e8j.4 — app_settings key for the teacher app's help videos (queue #85): the "?" on a feature's page, its tray,
 * and More → How to use. Read only with portal_teacher_v2 on. Same shape and rule as the keys above: true = everyone,
 * a list of users.id = a pilot, "teachers" = every teacher, absent / anything else / a failed read = off. Off, every
 * page is today's and GET /api/portal/help is 404.
 */
const PORTAL_HELP_VIDEOS_KEY = 'portal_help_videos';

/**
 * bd-33wxxi.1 — the PRINCIPAL app, per user: app_settings key that puts a principal (users.role principal) on the
 * teacher app every teacher has (lib/teacher-app.js teacherAppOnFor: portal_teacher_v2, portal_teacher_home_card and
 * portal_teacher_home_look then answer ON for her), plus her school. Same shape and rule as the keys above: a list of
 * users.id = those principals, true = every principal, absent = off. It never opens anything for a teacher or a coach
 * (a coach who is also a principal at a school keeps the coach app), and "teachers" names nobody here. Off, every
 * principal keeps /portal/leader exactly as it was. /config sends it as features.principalApp.
 */
const PORTAL_PRINCIPAL_APP_KEY = 'portal_principal_app';

/**
 * bd-tbprit.1 — app_settings key for the coach's disagreements card in the portal (the C/D teachers who
 * answered "Not accurate" to their coaching report, v10 coaching test). Same rule as the keys above:
 * true = everyone, a list of users.id = a pilot, absent = off. Off, /cv/:token keeps the v1 card.
 */
const COACH_DISAGREEMENT_CARD_KEY = 'coach_disagreement_card';

/**
 * Teacher Home card — app_settings key for the teacher Home's ONE card (the next thing to do: a class send few children
 * finished, a fresh coach report, a lesson to quiz, an observation, the first plan), the scores row under it, and the
 * card's tap log. Same shape and rule as the keys above: true = everyone, a list of users.id = a pilot,
 * "teachers" = every teacher, absent = off. Off, the Home is today's tree and GET /me/home is 404.
 */
const PORTAL_TEACHER_HOME_CARD_KEY = 'portal_teacher_home_card';

/**
 * Teacher Home card — app_settings key for the PER-TEACHER tile order on the Home (most-used first, by distinct days in 28;
 * services/teacher-home-order.service.js). Read only when portal_teacher_home_card is on too: the order is an
 * experiment measured against the card's cohort, so it never runs alone. Same shape and rule as the keys above.
 */
const PORTAL_TEACHER_HOME_ORDER_KEY = 'portal_teacher_home_order';

/**
 * Teacher Home "Quizzes" tile — app_settings key for one more tile under the eight (full width, so they still fill four
 * rows): the teacher's quiz home, opened signed from GET /me/home's `quizHome`. Read with portal_teacher_home_card on (its
 * route's own guard); the tile is drawn only when there IS a quiz home (the bot answered; never for a coach). Same shape
 * and rule as the keys above: true = everyone, a list of users.id = a pilot, "teachers" = every teacher, absent = off.
 */
const PORTAL_TEACHER_HOME_QUIZ_TILE_KEY = 'portal_teacher_home_quiz_tile';

/**
 * Teacher Home look — app_settings key for the teacher Home's new LOOK (the band, the tinted card, the progress strip,
 * the 2-up rows and the phone menu). Read only when portal_teacher_home_card is on too: the look redraws the card's
 * Home, so it never runs alone. Same shape and rule as the keys above; absent = off, and off is today's Home.
 */
const PORTAL_TEACHER_HOME_LOOK_KEY = 'portal_teacher_home_look';

/**
 * The coach School Card: the coach Home, a school's card for a period, the by-teacher grids, her Teacher page, her
 * lists, Her coaching reports and the coach's view of one DC report (dashboard/services/coach-school-card.service.js).
 * Same shape and rule as the keys above: true = everyone, a list of users.id = a pilot, absent = off. Its routes also
 * need portal_coach_v2; off for her, every one of them is a 404 and /config says schoolCard: false. The bot reads
 * the same key for its WhatsApp door.
 */
const PORTAL_COACH_SCHOOL_CARD_KEY = 'portal_coach_school_card';

/**
 * bd-jjcofw — the FULL coach app, per user: app_settings key that opens the coach app v2's Schedule and Observe
 * (scheduling and new visits, a visit, recording it, the observation pages) for the users it lists, on top of what
 * every v2 coach gets (coach/training/appReady.ts COACH_APP_READY). Same shape and rule as the keys above: a list of
 * users.id = those users, true = everyone, absent = off. /config sends it as features.coachFullApp, only with
 * portal_coach_v2 on for her (the pages live inside v2). A tester switch: everyone else's app is unchanged.
 */
const PORTAL_COACH_FULL_APP_KEY = 'portal_coach_full_app';

/**
 * bd-o15qnr.26 — the coach VISIT FLOW v2, per user (queue #177, Option A): Schedule becomes the one open list of her
 * visits (Overdue · Today · Coming up · Earlier, Cancel visit on each row), the menu's Observe becomes Observations,
 * New visit gets the teaching-level chips and the Home a Today card. Same shape and rule as the keys above: a list of
 * users.id = those users, true = everyone, absent = off. /config sends it as features.coachFlowV2, only with
 * portal_coach_v2 AND portal_coach_full_app on for her (it reworks the Schedule and Observe screens those open).
 * A tester switch: everyone else's app is unchanged.
 */
const PORTAL_COACH_FLOW_V2_KEY = 'portal_coach_flow_v2';

/**
 * bd-oe6r47 (queue #278) — UPLOAD-ONLY RECORDING on the coach portal (coach app and principal app): the observe
 * recording step and the debrief recording step hide the in-app web recorder; the main button opens the phone's own
 * recorder where the browser allows (<input type=file accept=audio/* capture>) and "Upload recording" picks a file,
 * both into the same upload path. The operator, 25 Nov: "until we are completely sure ... the recordings don't go away
 * if you have bad internet ... we only give the upload recording button".
 *
 * bd-ih6cej — FAIL-CLOSED since 25 Nov ~17:20 (the operator: "Actually on second thought, give both the options again. But
 * advise whoever is using to use their own recorders if their internet is not very good."): OFF for all, so the in-app
 * recorder is back, with Upload recording and a weak-internet line beside it. Same shapes as the keys above:
 *
 *   true (or "true")       → upload-only for everyone
 *   ["<users.id>", …]      → upload-only for those users
 *   no row, anything else, a failed read → OFF (the in-app recorder)
 *
 * bd-mcksos (queue #279; the operator, 25 Nov: "the upload only functionality should be behind a person only flag as
 * well") — two PER-PERSON rows on top of it, read LIST-ONLY like portal_role_switch (true, "true", "teachers", an object
 * or bad JSON names nobody, so neither can flip everyone; a failed read names nobody, so everyone stays on the global):
 *
 *   portal_observe_upload_only_on   ["<users.id>", …] → upload-only even with the global off
 *   portal_observe_upload_only_off  ["<users.id>", …] → the in-app recorder even with the global on (testers)
 *
 * Per-person beats global; a person on both lists is upload-only (the protective answer). No rows at all = today.
 *
 * /config sends the answer as features.observeUploadOnly. It only changes what the portal draws: the upload routes take a
 * file however it was recorded, so there is no server gate to keep in step. Teachers' own recording is not touched.
 */
const PORTAL_OBSERVE_UPLOAD_ONLY_KEY = 'portal_observe_upload_only';
/**
 * bd-ma9jiy (queue #262) — portal_recording_resume: a TEACHER's own Digital Coaching recording kept on the phone (cut by a
 * kill, or never sent) reopens as a paused recording with Resume / Stop. Read with isFlagEnabledForUser (fail-closed:
 * no row / false = off; true or "teachers" = every teacher; a list of users.id = those). Served as
 * features.recordingResume. Coaches and principals have it on by default, unswitched.
 */
const PORTAL_RECORDING_RESUME_KEY = 'portal_recording_resume';
/**
 * bd-8sr958 (queue #320) — recording_repair: the portal checks a picked recording (chips for a damaged file, an empty one
 * refused) and a lesson the team is recovering reads "Recovering · With team" with no Send again; the coach's teacher card
 * lists the lesson. One app-wide row, fail-closed (isFlagEnabled); served as features.recordingRepair. The worker's repair
 * itself is not behind it (a finished file is untouched).
 */
const RECORDING_REPAIR_KEY = 'recording_repair';
/** bd-nr8mrm — fit a paper to the pages she asked for; one app-wide row, read by the bot's build and /config. */
const ASSESSMENT_PAGE_FIT_KEY = 'assessment_page_fit';

/**
 * bd-q261rec (queue #261) — portal_upload_pieces: a recording is sent IN PIECES (each one a short PUT, resumed after a
 * drop, retried by itself), not as one PUT of the whole file. The operator 26 Nov (via Godfather): teachers on their own
 * switch; coaches and principals with the coach/principal flow v2.
 *
 *   no row                  coaches and principals on the flow v2: on; teachers: off
 *   true / "teachers" / […] read with isFlagEnabledForUser for TEACHERS (everyone / every teacher / those users.id);
 *                           coaches and principals on the flow v2 stay on
 *   "off"                   nobody (the kill switch: everyone back on the one-PUT send)
 *
 * Fail-closed for teachers (a failed read is off); a failed read leaves coaches on, their default. Served as
 * features.uploadPieces. The pieces routes take any user's own upload, so there is no server gate to keep in step.
 */
const PORTAL_UPLOAD_PIECES_KEY = 'portal_upload_pieces';

/**
 * @param {object} supabase
 * @param {string|null} userId the SESSION user
 * @param {{ leaderFlowV2: boolean }} opts  the coach's or principal's flow v2 is on for her
 * @returns {Promise<boolean>}
 */
async function isUploadPiecesFor(supabase, userId, { leaderFlowV2 = false } = {}) {
  if (!userId) return false;
  let off = false;
  try {
    const { data } = await readFlagRow(supabase, PORTAL_UPLOAD_PIECES_KEY);
    let value = data ? data.value : null;
    if (typeof value === 'string') { try { value = JSON.parse(value); } catch (_) { /* the raw string */ } }
    off = typeof value === 'string' && value.trim().toLowerCase() === 'off';
  } catch (_) { off = false; }
  if (off) return false;
  if (leaderFlowV2) return true;
  return isFlagEnabledForUser(supabase, PORTAL_UPLOAD_PIECES_KEY, userId);
}
const PORTAL_OBSERVE_UPLOAD_ONLY_ON_KEY = 'portal_observe_upload_only_on';
const PORTAL_OBSERVE_UPLOAD_ONLY_OFF_KEY = 'portal_observe_upload_only_off';

/**
 * bd-oe6r47 / bd-ih6cej / bd-mcksos — is upload-only recording on for this user? Her per-person row first (on, then off),
 * else the global (isFlagEnabledForUser's rule). The three rows are read at once. Fail-closed; never throws.
 *
 * @param {object} supabase
 * @param {string|null} userId the SESSION user
 * @returns {Promise<boolean>}
 */
async function isObserveUploadOnlyFor(supabase, userId) {
  if (!userId) return false;
  const [forced, kept, global] = await Promise.all([
    isUserListedInFlag(supabase, PORTAL_OBSERVE_UPLOAD_ONLY_ON_KEY, userId),
    isUserListedInFlag(supabase, PORTAL_OBSERVE_UPLOAD_ONLY_OFF_KEY, userId),
    isFlagEnabledForUser(supabase, PORTAL_OBSERVE_UPLOAD_ONLY_KEY, userId),
  ]);
  if (forced) return true;
  if (kept) return false;
  return global;
}

/**
 * Coach reports in the app — the coach's debrief report as a page in the coach app (dashboard/services/coach-report.service.js),
 * the card on her Home that announces it, and, in the bot, the link that replaces today's WhatsApp report picture. Same
 * shape and rule as the keys above: a list of users.id = those coaches, true = every coach, absent = off. Its routes also
 * need portal_coach_v2; off for her, every one is a 404 and /config says coachReportsApp: false. The bot reads the same key
 * (one row, one answer for both services).
 */
const COACH_REPORTS_APP_KEY = 'coach_reports_app';

/**
 * bd-sex15q.13 — COACHIP, the coach and RM insight portal (SPEC v2 §2, API.md §5). Three switches, every one off with
 * no row; turning one on is one app_settings upsert, and it takes effect within the flag cache's TTL (readFlagRow, 30 s).
 *
 *   portal_coachip         list of users.id (or true)            the coach routes answer; S1 is the coach's home
 *   portal_coachip_rm      OBJECT {"<users.id>": "<sector>"}       the RM routes answer for that sector (rmSectorFor)
 *   portal_coachip_decode  list of users.id                      POST /coachip/teacher-name answers for own codes
 *
 * portal_coachip_rm is an object on purpose: isFlagEnabledForUser reads an object as OFF, so the RM row can never
 * switch on a coach route by accident.
 */
const PORTAL_COACHIP_KEY = 'portal_coachip';
const PORTAL_COACHIP_RM_KEY = 'portal_coachip_rm';
const PORTAL_COACHIP_DECODE_KEY = 'portal_coachip_decode';

/**
 * bd-3bvfj — a flag that can be on for EVERYONE or for a PILOT.
 *
 *   true (or "true")            → on for every user
 *   ["<user id>", …] (or JSON)  → on only for those users.id values
 *   "teachers"                  → on for every user whose users.role is teacher (bd-fmf24g.46; one more read,
 *                                 of her users row, and only for this value). The leader family and role
 *                                 'unregistered' are off. Code before bd-fmf24g.46 reads it as OFF.
 *   anything else, no row, or a failed read → OFF
 *
 * Same fail-closed rule as isFlagEnabled: the only way on is a deliberate,
 * well-formed value. An object, a number or an empty list is OFF, and a pilot
 * list never matches a missing user.
 *
 * `strict` (bd-4joiqz): a READ that fails throws instead of answering OFF, for the one caller whose safe answer
 * to "unknown" is not "off" (lp-reader: a principal ON the teacher app is a teacher, so a switch it cannot read
 * must not class her as a leader). No row, and every value above, answer exactly as without it. Default off:
 * every other caller is unchanged.
 *
 * @param {object} supabase
 * @param {string} key app_settings.key
 * @param {string|null} userId the SESSION user
 * @param {{ strict?: boolean }} [opts]
 * @returns {Promise<boolean>}
 */
async function isFlagEnabledForUser(supabase, key, userId, { strict = false } = {}) {
  if (!userId) return false;
  try {
    const { data, error } = await readFlagRow(supabase, key);
    if (error && strict) throw new Error(error.message || 'app_settings read failed');
    if (error || !data) return false;

    let value = data.value;
    if (typeof value === 'string') {
      try { value = JSON.parse(value); } catch (_) { /* fall through to the raw string */ }
    }
    if (value === true) return true;
    // `await` so a failed read lands in the catch below (OFF), never in the caller.
    if (isTeachersValue(value)) return await isTeacherUser(supabase, userId, { strict });
    if (typeof value === 'string') return value.trim().toLowerCase() === 'true';
    if (Array.isArray(value)) return value.some((id) => typeof id === 'string' && id === userId);
    return false;
  } catch (error) {
    if (strict) throw error;
    return false;
  }
}

/**
 * bd-fmf24g.52 — is this user on the COACH app? What CoachGate (frontend) and requireLeaderRole + requireCoachV2 (API)
 * let through: portal_coach_v2 on for them (isFlagEnabledForUser) AND users.role coach. The WhatsApp coach link asks
 * the same question (bot/shared/services/app-redirect.service.js), and /go asks it before landing a coach token on a
 * coach page. No user, no row, or a failed read is no.
 *
 * @param {object} supabase
 * @param {string|null} userId
 * @returns {Promise<boolean>}
 */
async function isCoachAppUser(supabase, userId) {
  if (!userId) return false;
  try {
    if (!(await isFlagEnabledForUser(supabase, PORTAL_COACH_V2_KEY, userId))) return false;
    const { data, error } = await supabase
      .from('users')
      .select('role')
      .eq('id', userId)
      .maybeSingle();
    if (error || !data) return false;
    return isCoachRole(data.role);
  } catch (_) {
    return false;
  }
}

/**
 * bd-sex15q.13 — the RM's sector, or null. app_settings.portal_coachip_rm must be a JSON OBJECT (stored as jsonb or
 * as a JSON string) whose key is exactly this users.id and whose value is one of the six ICT sectors. A list, a
 * number, true, bad JSON, another user's key, a sector that is not one of the six, no user, or a failed read → null.
 * Fail closed, like isFlagEnabledForUser: the only way on is a deliberate, well-formed row.
 *
 * @param {object} supabase
 * @param {string|null} userId the SESSION user
 * @returns {Promise<string|null>}
 */
async function rmSectorFor(supabase, userId) {
  if (!userId || typeof userId !== 'string') return null;
  try {
    const { data, error } = await readFlagRow(supabase, PORTAL_COACHIP_RM_KEY);
    if (error || !data) return null;
    let value = data.value;
    if (typeof value === 'string') {
      try { value = JSON.parse(value); } catch (_) { return null; }
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    if (!Object.prototype.hasOwnProperty.call(value, userId)) return null;
    const sector = value[userId];
    return typeof sector === 'string' && SECTORS.includes(sector) ? sector : null;
  } catch (_) {
    return null;
  }
}

/** bd-fmf24g.46 — is this user a teacher (users.role)? No row or a failed read is no (`strict`: a failed read throws). */
async function isTeacherUser(supabase, userId, { strict = false } = {}) {
  const { data, error } = await supabase
    .from('users')
    .select('role')
    .eq('id', userId)
    .maybeSingle();
  if (error && strict) throw new Error(error.message || 'users read failed');
  if (error || !data) return false;
  return isTeacherRole(data.role);
}

/**
 * bd-o15qnr — the /leader/observe pipeline's gate. Coach v2's Take observation
 * runs on that pipeline, so a coach in the v2 pilot can use it without also
 * being in the portal_coach_observation pilot. Either flag opens it; neither,
 * or no session user, keeps it closed (fail-closed, like each flag alone).
 *
 * @param {object} supabase
 * @param {string|null} userId the SESSION user
 * @returns {Promise<boolean>}
 */
async function isCoachObservationOn(supabase, userId) {
  if (await isFlagEnabledForUser(supabase, PORTAL_COACH_OBSERVATION_KEY, userId)) return true;
  return isFlagEnabledForUser(supabase, PORTAL_COACH_V2_KEY, userId);
}

function isAssessmentEditingEnabled(supabase) {
  return isFlagEnabled(supabase, ASSESSMENT_EDITING_KEY);
}

/**
 * app_settings key: the accounts that see ONLY the schools analytics page (federal
 * and sector officials). The value is a JSON array of users.id — nothing else.
 */
const PORTAL_ANALYTICS_ONLY_KEY = 'portal_analytics_only';

/**
 * The users.id list a LIST-ONLY flag names.
 *
 * Unlike isFlagEnabledForUser, a broadcast value (true, "true", "teachers") is NOT
 * "everyone" here — it is nobody. For portal_analytics_only "everyone" would lock every
 * teacher out of her own portal and show every teacher every school's numbers, so the
 * only way onto the list is to be named on it. An object, a number, unparseable JSON or
 * a non-string entry is ignored the same way.
 *
 * An absent row is an empty list. A failed READ throws, so a gate can tell "you are not
 * on the list" (403) from "we could not check" (500); both deny.
 *
 * @param {object} supabase
 * @param {string} key app_settings.key
 * @returns {Promise<string[]>}
 */
async function readUserListFlag(supabase, key) {
  const { data, error } = await readFlagRow(supabase, key);
  if (error) throw new Error(`app_settings read failed for ${key}: ${error.message || error}`);
  if (!data) return [];
  let value = data.value;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch (_) { return []; }
  }
  if (!Array.isArray(value)) return [];
  return value.filter((id) => typeof id === 'string' && id.trim() !== '');
}

/**
 * bd-97daxo.3 — app_settings key: which ORGANIZATION each analytics-only account belongs to, a JSON object
 * {"<users.id>": "<organization>"} (region_features.organization values: 'niete', 'moawin'). An account on
 * portal_analytics_only and absent from this map is FDE's ('niete'), so FDE's accounts need no row here.
 */
const PORTAL_ANALYTICS_ORGANIZATIONS_KEY = 'portal_analytics_organizations';

/**
 * The {users.id → value} map a MAP flag holds, as stored (a JSON object, or its JSON string). No row is an empty
 * map. Unlike readUserListFlag, a malformed value (a list, true, a number, unparseable JSON) THROWS rather than
 * reading as empty: an empty organization map makes every analytics account FDE's, which would show FDE's numbers
 * to another organization's account. A failed read throws too. The caller validates the entry it reads.
 *
 * @param {object} supabase
 * @param {string} key app_settings.key
 * @returns {Promise<Record<string, unknown>>}
 */
async function readUserMapFlag(supabase, key) {
  const { data, error } = await readFlagRow(supabase, key);
  if (error) throw new Error(`app_settings read failed for ${key}: ${error.message || error}`);
  if (!data) return {};
  let value = data.value;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch (_) { throw new Error(`app_settings ${key} is malformed: not JSON`); }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`app_settings ${key} is malformed: not a JSON object`);
  }
  return value;
}

/**
 * Is this user named on a list-only flag? Fail-closed: no user, no row, a broadcast or
 * malformed value, or a failed read are all "no".
 */
async function isUserListedInFlag(supabase, key, userId) {
  if (!userId) return false;
  try {
    return (await readUserListFlag(supabase, key)).includes(userId);
  } catch (_) {
    return false;
  }
}

/** Is this an analytics-only account? What the portal routes by (user.analyticsOnly). */
function isAnalyticsOnlyUser(supabase, userId) {
  return isUserListedInFlag(supabase, PORTAL_ANALYTICS_ONLY_KEY, userId);
}

/**
 * bd-tacnwy — app_settings key: the internal staff (our own testers) who may switch their OWN users.role from the
 * portal's profile pages (POST /api/portal/me/role, routes/portal-role-switch.routes.js). A JSON array of users.id and
 * nothing else: it is LIST-ONLY, read like portal_analytics_only, so true, "true", "teachers", an object or bad JSON
 * is nobody. Real teachers and coaches are never on it: for them the route is a 404 and /config says roleSwitch false.
 */
const PORTAL_ROLE_SWITCH_KEY = 'portal_role_switch';

/** The profile types a listed user may pick: users.role's CHECK allows these three and 'unregistered'. */
const ROLE_SWITCH_ROLES = Object.freeze(['teacher', 'coach', 'principal']);

/** Is this user on portal_role_switch? Fail-closed: no user, no row, a broadcast or malformed value, or a failed read is no. */
function isRoleSwitchUser(supabase, userId) {
  return isUserListedInFlag(supabase, PORTAL_ROLE_SWITCH_KEY, userId);
}

/** bd-6faz8m — app_settings key for editing a generated paper from the PORTAL only. */
const PORTAL_ASSESSMENT_EDITING_KEY = 'portal_assessment_editing_enabled';

/**
 * Portal paper editing. Row absent -> follow assessment_editing_enabled (so
 * nothing changes until the row is written); present -> only true / "true" is
 * on; a failed read is off. Boolean only, no pilot list.
 */
async function isPortalAssessmentEditingEnabled(supabase) {
  try {
    const { data, error } = await readFlagRow(supabase, PORTAL_ASSESSMENT_EDITING_KEY);
    if (error) return false;
    if (!data) return isAssessmentEditingEnabled(supabase);
    let value = data.value;
    if (typeof value === 'string') {
      try { value = JSON.parse(value); } catch (_) { /* fall through to the raw string */ }
    }
    if (value === true) return true;
    if (typeof value === 'string') return value.trim().toLowerCase() === 'true';
    return false;
  } catch (_) {
    return false;
  }
}

/**
 * The teacher sign-in page takes a non-PK mobile written with its country code (the server already accepts 10-15
 * digits). One switch for everyone: it is read before anyone is signed in. Off unless set.
 */
const PORTAL_LOGIN_INTL_NUMBERS_KEY = 'portal_login_intl_numbers';

/** @returns {Promise<boolean>} whether portal_login_intl_numbers is on */
function isLoginIntlNumbersEnabled(supabase) {
  return isFlagEnabled(supabase, PORTAL_LOGIN_INTL_NUMBERS_KEY);
}

// The lesson plan in the app and the activity Home have their own switches, kept in lib/lp-app-switches.js (this file is
// over the 300-line limit): portal_lp_feedback_bar, portal_teacher_home_activity, portal_teacher_journey,
// lp_whatsapp_pdf_off, lp_whatsapp_survey_off. They read through readFlagRow / isFlagEnabledForUser below.

/**
 * training_quiz_phone_marking: a quick check (module quiz) is marked on the phone.
 *
 * ON for her: POST /training/module/:id/quiz-attempts/start also sends each served question's key, so the page
 * marks an answer at once and sends it in the background instead of waiting on the server for every question
 * (a weak signal made each Check slow). POST …/answer still marks every answer with the bot's rule, so the
 * stored verdict never comes from the phone. Level exams never get a key.
 * OFF (no row, a malformed value, a failed read): no key, and the page checks each answer with the server.
 *
 * Shapes (isFlagEnabledForUser): true = everyone; "teachers" = every teacher; a JSON list of users.id = a pilot.
 */
const TRAINING_QUIZ_PHONE_MARKING_KEY = 'training_quiz_phone_marking';

/** @returns {Promise<boolean>} whether the session user's quick checks are marked on the phone; fails closed. */
function isQuizPhoneMarkingFor(supabase, userId) {
  return isFlagEnabledForUser(supabase, TRAINING_QUIZ_PHONE_MARKING_KEY, userId);
}

/**
 * User management, the Admin role's screens (routes/portal-user-admin.routes.js). Boolean only (isFlagEnabled): true = on
 * for every admin; no row, anything else, or a failed read = off, and every route is a 404.
 */
const PORTAL_USER_MANAGEMENT_KEY = 'portal_user_management';

/**
 * The small-groups rule on FDE's schools analytics (lib/small-groups.js).
 *
 * ON for an account: GET /analytics/schools and /analytics/observations leave out every score average that rests on
 * fewer than five different teachers, and any other that would give one away. OFF: every average is sent.
 *
 * true = every account on FDE's view; a JSON list of users.id = those accounts only (an account added later is not on
 * it, so `true` is the value for real use). No row, false, or a list she is not on = off.
 *
 * THE ONE SWITCH HERE WHOSE DOUBT READS AS ON. For the others "off" is the safe answer to a value nobody can read; here
 * "off" sends one teacher's score. So anything else (a number, an object, null, a word, broken JSON, a list holding
 * something that is not an id) and a failed read leave the averages out.
 */
const PORTAL_ANALYTICS_HIDE_SMALL_GROUPS_KEY = 'portal_analytics_hide_small_groups';

/** @returns {Promise<boolean>} whether this account's answers leave small groups out; a value or a read in doubt is yes. */
async function hidesSmallGroupsFor(supabase, userId) {
  const { data, error } = await readFlagRow(supabase, PORTAL_ANALYTICS_HIDE_SMALL_GROUPS_KEY);
  if (error) return true;
  if (!data) return false;
  let { value } = data;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch (_) { return true; }
  }
  if (Array.isArray(value) && value.every((id) => typeof id === 'string')) return value.includes(userId);
  return value !== false;
}

module.exports = {
  PORTAL_ANALYTICS_HIDE_SMALL_GROUPS_KEY,
  hidesSmallGroupsFor,
  PORTAL_USER_MANAGEMENT_KEY,
  TRAINING_QUIZ_PHONE_MARKING_KEY,
  isQuizPhoneMarkingFor,
  readFlagRow,
  PORTAL_LOGIN_INTL_NUMBERS_KEY,
  isLoginIntlNumbersEnabled,
  PORTAL_ANALYTICS_ONLY_KEY,
  readUserListFlag,
  PORTAL_ANALYTICS_ORGANIZATIONS_KEY,
  readUserMapFlag,
  isAnalyticsOnlyUser,
  isUserListedInFlag,
  PORTAL_ROLE_SWITCH_KEY,
  ROLE_SWITCH_ROLES,
  isRoleSwitchUser,
  PORTAL_ASSESSMENT_EDITING_KEY,
  isPortalAssessmentEditingEnabled,
  PORTAL_SELF_OBSERVATION_KEY,
  PORTAL_CHILD_TEST_KEY,
  PORTAL_CHILD_TEST_SA_KEY,
  SA_RESULTS_VIEW_KEY,
  SA_RESULTS_ADMINS_KEY,
  SA_REAL_DASHBOARD_KEY,
  SA_REVIEW_PAGE_KEY,
  PORTAL_COACH_OBSERVATION_KEY,
  PORTAL_NEW_UI_KEY,
  PORTAL_COACH_V2_KEY,
  PORTAL_COACH_SCHOOL_CARD_KEY,
  PORTAL_COACH_FULL_APP_KEY,
  PORTAL_COACH_FLOW_V2_KEY,
  PORTAL_OBSERVE_UPLOAD_ONLY_KEY,
  PORTAL_OBSERVE_UPLOAD_ONLY_ON_KEY,
  PORTAL_OBSERVE_UPLOAD_ONLY_OFF_KEY,
  isObserveUploadOnlyFor,
  isUploadPiecesFor,
  PORTAL_UPLOAD_PIECES_KEY,
  PORTAL_RECORDING_RESUME_KEY,
  RECORDING_REPAIR_KEY,
  ASSESSMENT_PAGE_FIT_KEY,
  COACH_REPORTS_APP_KEY,
  PORTAL_TEACHER_V2_KEY,
  PORTAL_LP_MAKE_OWN_KEY,
  PORTAL_LP_NEW_TAGS_KEY,
  PORTAL_LP_OWN_SHELF_KEY,
  PORTAL_LP_OWN_GOAL_START_KEY,
  PORTAL_LP_OWN_REVIEWERS_KEY,
  PORTAL_HELP_VIDEOS_KEY,
  PORTAL_PRINCIPAL_APP_KEY,
  COACH_DISAGREEMENT_CARD_KEY,
  PORTAL_TEACHER_HOME_CARD_KEY,
  PORTAL_TEACHER_HOME_ORDER_KEY,
  PORTAL_TEACHER_HOME_QUIZ_TILE_KEY,
  PORTAL_TEACHER_HOME_LOOK_KEY,
  PORTAL_COACHIP_KEY,
  PORTAL_COACHIP_RM_KEY,
  PORTAL_COACHIP_DECODE_KEY,
  rmSectorFor,
  isFlagEnabledForUser,
  isCoachAppUser,
  isCoachObservationOn,
  ASSESSMENT_GENERATOR_KEY,
  ASSESSMENT_EDITING_KEY,
  ASSESSMENT_GENERATOR_OFF_MESSAGE,
  isFlagEnabled,
  isAssessmentGeneratorEnabled,
  isAssessmentEditingEnabled,
};
