'use strict';
/**
 * App redirect — send a teacher to the NIETE app instead of serving a feature
 * on WhatsApp.
 *
 * Every feature a teacher can reach by a slash command, a typed trigger, a
 * quick-reply chip, a menu row, the intent classifier or a media upload has ONE
 * switch here. A switch is a row in `app_settings` (the table the assessment
 * flags already use — the bot and the portal share it, so a flip is one write,
 * not an env var on several Railway services).
 *
 * Contract:
 *   1. FAIL CLOSED. Absent row, malformed value, or a failed lookup mean OFF,
 *      and OFF is today's behaviour exactly. Redirecting must be deliberate.
 *   2. ON (true) → the teacher gets ONE notice with the Play Store link, in her
 *      language, and the feature does not run.
 *   2a. THE APP LINK (bd-fmf24g.35/.46), for the seven features with a teacher-app
 *      page (app-login-link.js LANDINGS): a LIST of users.id → those teachers (a
 *      pilot); "teachers" → every REGISTERED TEACHER (users.role teacher, and
 *      registration-status isRegistered). Either way only for a teacher on the
 *      teacher app (portal_teacher_v2, read with the portal's own rule), and the
 *      answer is ONE message with a button that opens the app signed in, on the
 *      feature's page — no Play Store notice, no quiet hour. Anyone a "teachers"
 *      switch does not cover (a principal, a coach, a number that never
 *      registered, a child's handset, an account that cannot be read) keeps
 *      today's WhatsApp flow — except a leader's lesson-plan request, which 2d
 *      may send to the app. "teachers" on a feature with no page is OFF.
 *   2b. THE COACH APP LINK (bd-fmf24g.52), for /menu and /observe only (COACH_LINKS): a coach gets ONE message with a
 *      button that opens the COACH app signed in — /menu on coach Home, /observe on the coach app's Observe page —
 *      when ALL hold: users.role is coach; they are on the coach app (portal_coach_v2, the portal's rule: true or a
 *      list holding them); and they are on `coach_app_link`, a JSON LIST of users.id that is SEPARATE from
 *      portal_coach_v2 (more coaches on the coach app never changes WhatsApp by itself). Any other value of
 *      coach_app_link — true, "teachers", an object, no row — is OFF, and so is a failed read. It is asked before the
 *      teacher link and only decides for someone on the list; everyone else goes on exactly as below. Old code never
 *      reads coach_app_link, so a rollback reads it as OFF: no notice, no link, for anyone.
 *   2c. COACH /training (bd-s42dye.3): a third COACH_LINKS request with its OWN switch, `coach_app_training` (see
 *      COACH_LINK_FLAGS), so it never moves /menu or /observe and they never move it. It takes `true` (every coach), "coaches"
 *      (every users.role = coach) or a JSON list of users.id; no row, any other value, or a failed read is OFF. The same
 *      two conditions as 2b still hold: role coach, on the coach app (portal_coach_v2). It lands the coach app's Training
 *      Library (/portal/coach/training) and only for the doors that mean "open training" (COACH_LINK_DOORS) — typed
 *      /training, the chip, the menu row and openTrainingFlow — never /certificates or an exam/capstone button. Old
 *      code never reads the key, so a rollback reads it as OFF.
 *   2d. LEADER LESSON PLANS (bd-zcgpkx, bd-a73p5m): a leader's lesson-plan request opens the Lesson Plans tab
 *      (/portal/teacher/lessons, target `leader_lessons`, app-login-link.js LEADER_LANDINGS) under its OWN switch,
 *      `leader_app_lesson_plan`: true (every leader), "coaches" (users.role coach only — in ICT a principal also
 *      teaches, and the WhatsApp catalogue holds their own class's plans), or a JSON list of users.id; no row, any
 *      other value, or a failed read is OFF. Only when users.role is in the leader family (observe-gate LEADER_ROLES)
 *      and they are not an analytics-only account (portal_analytics_only; the portal sends those to analytics). Only
 *      from LEADER_LINK_DOORS: the plain "open lesson plans" doors and, since bd-l6424d, the doors where a leader names
 *      a topic, typed, spoken or already in flight (the operator, 23 Oct: "yes to topic requests too"; the tab has
 *      every plan, and no path carries the topic into the app). The operator, 19 Oct: "Send leaders straight into the app, the same as teachers"; until 23 Oct it opened Send
 *      a lesson plan (the FLN builder) and asked for FLN share. The operator, 23 Oct: "A coach who types 'lesson plan'
 *      on WhatsApp still gets 'Send a lesson plan', not the new tab -- they can get new tab". The tab (bd-4joiqz)
 *      needs no FLN share. The builder (/portal/fln/send) is not linked from the tab (LeaderHome and the coach
 *      Training Library link it); inside the tab a leader can send only from a Reading Hour / Numeracy plan's own page
 *      ("Send to teacher"), which shows only with FLN share. Old code never reads the key: a rollback is OFF.
 *      bd-uxzi8c.1: a leader's PAPER request rides the same rules under its OWN key, `leader_app_assessment`, from any
 *      door, landing the paper maker (/portal/assessment, target `leader_assessment`). And `assessment_app_unregistered`
 *      (true or a list) lets a nameless users.role teacher take the 2a paper link; papers only. Both OFF when absent.
 *   2e. THE SCHOOL CARD (openSchoolCard): a coach's `/school card [EMIS or school name]` opens one of their schools'
 *      pages (/portal/coach/school/<EMIS>) or My schools (/portal/coach/people), under the portal's OWN switch,
 *      `portal_coach_school_card` (dashboard/lib/feature-flags.js reads the same key): true, or a JSON list of users.id.
 *      "coaches", "teachers", an object, no row or a failed read is OFF, and so is anything the portal would not read as
 *      on, so a coach never gets a link to a School card the portal hides from them. The same two checks as 2b hold:
 *      role coach, on the coach app (portal_coach_v2). Only from its own door ('command'). Which school: an exact EMIS
 *      among their leader_schools, else exactly one school-search hit among them, else My schools
 *      (schools/school-card-door.js). Always ONE message, never a list, a menu or a Flow. Not covered → false, and the
 *      text handler goes on exactly as before. Old code never reads the key for the bot: a rollback is OFF.
 *   2f. THE COACH APP NUDGE (bd-9652yj, queue #166 option B), for /menu and /observe (the menu's Observe row too): ONE
 *      cta_url message, the coach-app page's button [Open in the app] and a line that says "If the app gives trouble,
 *      reply 1 and I'll carry on here on WhatsApp" (coach-app-nudge.service owns the reply, the day's choice and the app's
 *      way back). Its OWN switch, `coach_app_nudge`: true → every coach the portal shows the FULL coach app to; a JSON
 *      list of users.id → only those. Either way the portal's own rule must hold: users.role coach, portal_coach_v2 on for
 *      them (true or a list holding them) AND portal_coach_full_app on for them (true or a list holding them). Any other
 *      value — "coaches", "teachers", an object, false, no row — is OFF, and so is a failed read. Asked BEFORE 2b
 *      (coach_app_link stays as it is and can be retired later). A coach who chose WhatsApp today (reply 1, or the app's
 *      "Continue on WhatsApp") gets today's flow until PKT midnight: no second nudge. Old code never reads the key, so a
 *      rollback is OFF.
 *   2g. THE PRINCIPAL APP LINK (bd-eqkr0n, queue #203 follow-up), for observe, papers and /training (PRINCIPAL_LINKS): a principal the
 *      principal app is on for (app_settings portal_principal_app names her: true, "true" or a list holding her; AND
 *      users.role principal: the portal's own rule, dashboard/lib/teacher-app isPrincipalAppUser) gets ONE cta_url
 *      message, the coach nudge's line without its "reply 1" sentence and its [Open in the app] button, signed in on her
 *      Observations page. Nothing is armed: the operator, 20 Nov, "we can even ignore the WhatsApp one for Principals",
 *      so a "1" after it is an ordinary message. Any door that asks for observe (/observe, her bare "observe", the
 *      menu's Observe row). Asked after the coach nudge and before the October coach link. Anyone else, or a failed
 *      read, goes on exactly as before; old code never reads the key for the bot, so a rollback is today's flow.
 *   2h. THE COACH OBSERVE WHATSAPP BUTTON (queue #266), for observe only (COACH_WA_BUTTON): a coach the portal shows the
 *      HITL visit flow to (users.role coach AND the portal's own rule, observer-report-copy flowV6OnFor: portal_coach_v2,
 *      portal_coach_full_app and portal_coach_flow_v2 all name them) gets the app's button (cta_url, the coach app's
 *      Observe page) and then ONE reply-button message, "Continue on WhatsApp" (id coach_app_wa:observe), whose tap
 *      starts today's WhatsApp /observe (observe/coach-observe-continue handleContinueButton). The operator, 24 Nov: "they
 *      should still [get] the portal link, but a button to still continue thru the whatsapp just in case something
 *      breaks"; and "The WhatsApp fallback is just for the coaches. Principal can only do it on the app" (2g is
 *      unchanged). Two messages because a message carries a link button OR reply buttons, never both. No switch of its
 *      own: it rides the portal's switches, so it follows the coach app's rollout. Every ask gets both (no day's-choice
 *      skip). Asked FIRST, before 2f. Anyone the rule does not cover, or a failed read, goes on exactly as before; old
 *      code never sends the button, so a rollback is today's flow (a button already in a chat then does nothing).
 *      Queue #343: app_settings `coach_observe_app_only` (true, "true" or a list of users.id) drops the WhatsApp button for
 *      a coach it names who has activated the portal (users.portal_activated); the app's button still goes. The tap of a
 *      button already in a chat is untouched. Flip the row off to bring the button back (no deploy).
 *   3. QUIET HOUR, per teacher, shared by every switch. A second redirect
 *      inside 60 minutes sends NOTHING — and still reports "handled", so the
 *      caller does not fall through to the feature or to AI chat. After the
 *      hour the next redirect sends the notice again and restarts the clock.
 *
 * The quiet-hour clock is a row in `user_feature_first_use` with
 * feature = 'app_redirect_notice': `video_shown_at` is when the notice was last
 * sent (the table's "intro shown" timestamp — the notice is the app's intro) and
 * `intro_shown_count` how many times. The table already carries the
 * (user_id, feature) unique key this upserts on, so no schema change.
 */

const supabase = require('../config/supabase');
const WhatsAppService = require('./whatsapp.service');
const { logToFile } = require('../utils/logger');
const { resolveUx } = require('../config/ux-strings');
const { appStoreUrl } = require('../config/branding');
const InboundTyping = require('./inbound-typing');
const { signAppLink, LANDINGS } = require('./app-login-link');
const { portalUrl } = require('../config/branding');
const { isTeachersValue, isTeacherRole, isCoachRole } = require('./teacher-audience');
const { isRegistered } = require('../utils/registration-status');
const { newJourneyId } = require('./app-journey');
const { LEADER_ROLES } = require('./observe/observe-gate');
// The offer state only (a leaf module): the handlers that answer it require this file, not the other way round.
const CoachAppOffer = require('./coach-app-offer');
const { isPrincipalRole } = require('../config/role-features');
const { PRINCIPAL_APP_KEY, namesUser } = require('./observe/principal-app-switch');
const { isLpWhatsappPdfOffFor } = require('./lp-whatsapp-off');

/** feature → app_settings key. The keys are the contract with whoever flips them. */
const APP_REDIRECT_FLAGS = Object.freeze({
  teacher_training: 'app_redirect_teacher_training',
  lesson_plan: 'app_redirect_lesson_plan',
  assessment_generator: 'app_redirect_assessment_generator',
  ai_coaching: 'app_redirect_ai_coaching',
  observe: 'app_redirect_observe',
  remark: 'app_redirect_remark',
  reading_test: 'app_redirect_reading_test',
  quiz: 'app_redirect_quiz',
  video: 'app_redirect_video',
  homework: 'app_redirect_homework',
  exam_checker: 'app_redirect_exam_checker',
  attendance: 'app_redirect_attendance',
  classes: 'app_redirect_classes',
  presentation: 'app_redirect_presentation',
  general_chat: 'app_redirect_general_chat',
  menu: 'app_redirect_menu', // bd-fmf24g.35 — /menu; only ever a pilot link (no Play Store notice exists for it)
});

/**
 * bd-fmf24g.42 — the app link's words, per feature: [body key, button key] in ux-strings. One short line per command,
 * nothing else. /menu IS the generic line; a linkable feature (LANDINGS) missing here gets it too, never older copy.
 */
const APP_LINK_COPY = Object.freeze({
  menu: ['appLinkBody', 'appLinkButton'],
  coach_menu: ['appLinkBodyCoachHome', 'appLinkButtonCoachHome'], // bd-fmf24g.52
  coach_observe: ['appLinkBodyCoachObserve', 'appLinkButtonCoachObserve'], // bd-fmf24g.52
  coach_training: ['appLinkBodyCoachTraining', 'appLinkButtonCoachTraining'], // bd-s42dye.3
  // The School card (coach-school-target.js): one school, by prefix (the line names it: params.school), or My schools.
  'coach_school:*': ['appLinkBodyCoachSchoolCard', 'appLinkButtonCoachSchoolCard'],
  coach_schools: ['appLinkBodyCoachSchools', 'appLinkButtonCoachSchools'],
  leader_lessons: ['appLinkBodyLeaderLessonPlan', 'appLinkButtonLeaderLessonPlan'], // bd-zcgpkx, bd-a73p5m — the tab
  leader_assess: ['appLinkBodyJugnu', 'appLinkButtonJugnu'], // a leader's "jugnu": the Learning Assessment
  leader_assessment: ['appLinkBodyAssessment', 'appLinkButtonAssessment'], // bd-uxzi8c.1 — the teacher's paper words
  lesson_plan: ['appLinkBodyLessonPlan', 'appLinkButtonLessonPlan'],
  assessment_generator: ['appLinkBodyAssessment', 'appLinkButtonAssessment'],
  ai_coaching: ['appLinkBodyCoaching', 'appLinkButtonCoaching'],
  ai_coaching_recording: ['appLinkBodyCoachingSaved', 'appLinkButtonCoachingSaved'], // bd-c5reix — her recording kept
  teacher_training: ['appLinkBodyTraining', 'appLinkButtonTraining'],
  attendance: ['appLinkBodyAttendance', 'appLinkButtonAttendance'],
  classes: ['appLinkBodyClasses', 'appLinkButtonClasses'],
});
const APP_LINK_GENERIC = APP_LINK_COPY.menu;

/**
 * The [body, button] keys for a landing: its own pair, else the pair of its prefix (`coach_school:947` →
 * 'coach_school:*'), else the generic line. A prefix is everything up to and including the first ':'.
 */
function linkCopyFor(feature) {
  const f = String(feature || '');
  if (Object.prototype.hasOwnProperty.call(APP_LINK_COPY, f)) return APP_LINK_COPY[f];
  const colon = f.indexOf(':');
  const prefix = colon > 0 ? `${f.slice(0, colon + 1)}*` : null;
  if (prefix && Object.prototype.hasOwnProperty.call(APP_LINK_COPY, prefix)) return APP_LINK_COPY[prefix];
  return APP_LINK_GENERIC;
}

/**
 * bd-4r3rei — the funnel's bot rows. Each is a semantic event (the `event` column) carrying the journey id (a core
 * Axiom column, structured-logger AXIOM_CORE_FIELDS), so one query joins them to the portal's page rows:
 *   app_funnel.command      she asked, and the app link is in play for her: feature, door, verdict (link | whatsapp), why
 *   app_funnel.link_sent    the link went out: via cta_url (the button) or text (Meta refused the button)
 *   app_funnel.link_failed  it did not, and why — she is on the WhatsApp flow instead
 * No phone, no name, no token: ids only (the user id is the key the portal logs too). Never throws — a log line must
 * not decide what a teacher receives.
 */
function funnelEvent(name, props) {
  try { logToFile(name, { event: name, ...props }); } catch (_) { /* logging never decides the answer */ }
}

/** Mint the journey and log what she asked for. `verdict` is 'link' (a link goes out) or 'whatsapp' (she keeps the flow). */
function startJourney({ userId, feature, door, verdict, why, audience = 'teacher', match, offer }) {
  const journeyId = newJourneyId();
  // `match` (the School card only): how the school was found — emis | name | several | no_match | no_query | no_schools.
  // `offer` (the coach app nudge only): 'reply1', the way back to WhatsApp the message carries.
  funnelEvent('app_funnel.command', { journeyId, userId, feature, door, verdict, ...(why ? { why } : {}), audience,
    ...(match ? { match } : {}), ...(offer ? { offer } : {}) });
  return { journeyId, feature, door, userId, audience };
}

/**
 * bd-fmf24g.52 — the coach app link. Request → the coach-app page it lands on (app-login-link.js COACH_LANDINGS).
 * Only these two; any other request a coach makes is today's path.
 */
const COACH_LINKS = Object.freeze({
  menu: 'coach_menu', observe: 'coach_observe', teacher_training: 'coach_training',
  // The School card: My schools when no single school is picked; openSchoolCard picks the page (2e).
  school_card: require('./coach-school-target').COACH_SCHOOLS,
});
/** Who gets it: a JSON list of users.id, and nothing else. Not an app_redirect_* key — old code never reads it. */
const COACH_LINK_KEY = 'coach_app_link';
/**
 * bd-s42dye.3 — which switch each coach request rides. /menu and /observe stay on `coach_app_link` (a LIST only);
 * /training has its own, `coach_app_training`, so the three never move each other. Not app_redirect_* keys.
 */
const COACH_TRAINING_KEY = 'coach_app_training';
/**
 * The School card's switch is the PORTAL's (dashboard/lib/feature-flags.js isFlagEnabledForUser reads it for the card's
 * routes and /config), so the bot and the app agree on who has the card.
 */
const COACH_SCHOOL_CARD_KEY = 'portal_coach_school_card';
const COACH_LINK_FLAGS = Object.freeze({
  menu: COACH_LINK_KEY, observe: COACH_LINK_KEY, teacher_training: COACH_TRAINING_KEY, school_card: COACH_SCHOOL_CARD_KEY,
});
/** The requests whose switch also takes `true` and "coaches" (everyone), not only a list. */
const COACH_LINK_EVERYONE = Object.freeze(['teacher_training']);
/**
 * The requests whose switch takes `true` but NOT "coaches": the portal's rule (true, or a list). "coaches" is not a
 * value the portal reads, so it would send a coach to a card the app does not show.
 */
const COACH_LINK_TRUE_OR_LIST = Object.freeze(['school_card']);
/**
 * A request listed here goes to the coach app only from these doors (the `reason` the caller gives). /training reaches
 * teacher_training from /certificates and the exam and capstone buttons too; those are not "open training" and keep
 * their WhatsApp behaviour. A request not listed has no door restriction (menu, observe: as before).
 */
const COACH_LINK_DOORS = Object.freeze({ teacher_training: ['command', 'chip', 'menu', 'training_door'], school_card: ['command'] });
/** The coach app's own switch (dashboard/lib/feature-flags.js PORTAL_COACH_V2_KEY): true or a list of users.id. */
const COACH_APP_KEY = 'portal_coach_v2';

/**
 * bd-9652yj — the coach app nudge (2f): request → the coach-app page (app-login-link.js COACH_LANDINGS) and its words.
 * Its switch is its own; the portal's full-app switch (dashboard/lib/feature-flags.js PORTAL_COACH_FULL_APP_KEY) is read
 * with the portal's rule (true, or a list holding them).
 */
const NUDGE_LINKS = Object.freeze({ observe: 'coach_observe', menu: 'coach_menu' });
const NUDGE_COPY = Object.freeze({
  coach_observe: ['coachNudgeBodyObserve', 'coachNudgeButton'],
  coach_menu: ['coachNudgeBodyHome', 'coachNudgeButton'],
});
const COACH_NUDGE_KEY = 'coach_app_nudge';
const COACH_FULL_APP_KEY = 'portal_coach_full_app';

/**
 * bd-eqkr0n (2g) — request → the page a principal's link lands on (app-login-link.js LANDINGS), for a principal the
 * principal app is on for. Observe only: her other requests keep their own paths. The line is the coach nudge's first
 * sentence on its own (no way back to WhatsApp is offered), the button the nudge's words (its own keys, so this needs
 * none of the nudge's code).
 */
// bd-uxzi8c (queue #205): an exam paper too. The teacher app's own paper page and words (APP_LINK_COPY), since the
// principal app opens the teacher app's pages; before this a principal got the WhatsApp Flow and the PDF in chat.
// bd-l82vfe (queue #296): /training too, on the teacher Training page in the teacher link's words. The principal app's
// own Home Training tile opens that page (principal/HomeV6.tsx); before this a principal got the WhatsApp Training Flow
// (prod, 27 Oct-26 Nov: 18 principals, 14 of them in Gilgit-Baltistan, test accounts aside). The operator, 26 Nov:
// "/training should go for the IAB flow, not the WhatsApp."
const PRINCIPAL_LINKS = Object.freeze({
  observe: 'principal_observe', assessment_generator: 'assessment_generator', teacher_training: 'teacher_training',
});
/**
 * A request listed here goes to the principal app only from these doors (the `reason` the caller gives), the same doors
 * as the coach's /training (COACH_LINK_DOORS): /certificates and the module exam and capstone buttons also reach
 * teacher_training but are not "open training", so they keep their WhatsApp behaviour. Observe and papers: any door.
 */
const PRINCIPAL_LINK_DOORS = Object.freeze({ teacher_training: ['command', 'chip', 'menu', 'training_door'] });
const PRINCIPAL_COPY = Object.freeze({ principal_observe: ['principalAppBodyObserve', 'principalAppButtonObserve'] });

/**
 * 2h — a coach on the portal's HITL switches asking to observe: request → the coach-app page, the app message's words,
 * and the WhatsApp reply button that follows it (its words and its id). Observe only. The button's id is answered by
 * observe/coach-observe-continue handleContinueButton (whatsapp-bot.js routes the `coach_app_wa:` prefix there).
 */
// The button's id and its tap live in one leaf module (observe/coach-observe-continue.js); it requires this file only
// at call time, so there is no load cycle.
const CoachObserveContinue = require('./observe/coach-observe-continue');
const COACH_WA_BUTTON = Object.freeze({
  observe: Object.freeze({
    landing: 'coach_observe',
    copy: ['coachObserveAppBody', 'coachObserveAppButton'],
    bodyKey: 'coachObserveWhatsappBody',
    buttonKey: 'coachObserveWhatsappButton',
    id: CoachObserveContinue.continueButtonId('observe'),
  }),
});
/** The portal's v6/v7 visit-flow switch (dashboard/lib/feature-flags.js), read with the portal's rule (flowV6OnFor). */
const FLOW_V2_KEY = 'portal_coach_flow_v2';

/**
 * Queue #343 — the 2h button's own switch (app_settings; true, "true" or a list of users.id). It names the coaches who get
 * the app's button ONLY, once the operator has the coaches' word that the portal's /observe works for them. Off by default.
 */
const COACH_OBSERVE_APP_ONLY_KEY = 'coach_observe_app_only';

/** The teacher app's own switch (dashboard/lib/feature-flags.js PORTAL_TEACHER_V2_KEY): true, "teachers", or a list of users.id. */
const TEACHER_APP_KEY = 'portal_teacher_v2';

/** bd-a73p5m — request → the page a leader's link lands on (app-login-link.js LEADER_LANDINGS), behind LEADER_LP_KEY. */
const LEADER_LINKS = Object.freeze({ lesson_plan: 'leader_lessons', assessment_generator: 'leader_assessment' });
const LEADER_LP_KEY = 'leader_app_lesson_plan';
/**
 * bd-uxzi8c.1 — a leader's paper request rides its OWN switch, same values as LEADER_LP_KEY, so neither moves the
 * other. Every door that reaches the paper request means "make a paper", so it has no door list.
 */
const LEADER_PAPER_KEY = 'leader_app_assessment';
const LEADER_LINK_FLAGS = Object.freeze({ lesson_plan: LEADER_LP_KEY, assessment_generator: LEADER_PAPER_KEY });
/**
 * bd-uxzi8c.1 — a teacher with no name yet (isRegistered false) asking for a PAPER gets the teacher link as a
 * registered teacher would: true, "true" or a JSON list of users.id. Only on top of a "teachers" paper switch and the
 * teacher app (the portal opens it for every users.role teacher, named or not). Other features keep the old rule.
 */
const UNREGISTERED_PAPER_KEY = 'assessment_app_unregistered';
/** The doors that mean "open lesson plans": typed "lesson plan", the chip, the menu row and its number. */
const LEADER_PLAIN_DOORS = Object.freeze(['bare_command', 'chip', 'menu', 'menu_choice']);
/**
 * bd-l6424d — the doors where a leader NAMES A TOPIC, which open the same tab (the operator, 23 Oct: "yes to topic
 * requests too"). Typed: the lesson_plan intent (`intent`, before the catalogue), then `lesson_plan_intent` (the
 * catalogue door that intent, a topic typed after the menu asked for one, and the Oxbridge picker's "Generate" tap
 * reach). Spoken: `voice_intent` (before the spoken answer), then `voice_lesson_plan_intent`. In flight: the worker's
 * cutover rescue, `cutover_inflight_gamma`. Each path asks its first door first and returns once a link is sent, so a
 * leader receives the tab at most once. The later door decides only when the first did not send: if the switch said
 * no, it says no again and the catalogue Flow goes; if the switch said yes but Meta refused the button and its
 * plain-text link, it tries the link once more (a second app_funnel.command and link_failed row) before the Flow.
 * `ft_fallback` (the first-touch "Lesson plan" button) is in neither list: a covered coach who taps it gets the Flow.
 */
const LEADER_TOPIC_DOORS = Object.freeze(['intent', 'lesson_plan_intent', 'voice_intent', 'voice_lesson_plan_intent',
  'cutover_inflight_gamma']);
const LEADER_LINK_DOORS = Object.freeze([...LEADER_PLAIN_DOORS, ...LEADER_TOPIC_DOORS]);
/** dashboard/lib/feature-flags.js PORTAL_ANALYTICS_ONLY_KEY: a JSON list of users.id the portal routes to analytics. */
const ANALYTICS_ONLY_KEY = 'portal_analytics_only';

const NOTICE_FEATURE = 'app_redirect_notice';
const QUIET_MS = 60 * 60 * 1000;

/**
 * The switches are read on EVERY open message (general_chat), so they are read
 * together, once, and held for a short while. 30 s is the longest a flip waits
 * to take effect on a running replica.
 */
// APP_SETTINGS_FLAG_TTL_MS: the E2E mock lane sets 1000 so a flipped switch is seen in a second instead of
// 31 (bd-k5gjje); one value for every switch cache (config/app-settings-ttl.js, bd-0vaqcg).
const FLAG_TTL_MS = require('../config/app-settings-ttl').APP_SETTINGS_FLAG_TTL_MS;
let flagCache = null; // { at, values: Map<key, raw value> }

function parseValue(value) {
  let v = value;
  if (typeof v === 'string') {
    try { v = JSON.parse(v); } catch (_) { /* keep the raw string */ }
  }
  return v;
}

function isOn(value) {
  const v = parseValue(value);
  if (v === true) return true;
  if (typeof v === 'string') return v.trim().toLowerCase() === 'true';
  return false;
}

/** "coaches" — the value that means every users.role = coach (bd-s42dye.3). Trimmed and case-folded, as "teachers" is. */
function isCoachesValue(value) {
  const v = parseValue(value);
  return typeof v === 'string' && v.trim().toLowerCase() === 'coaches';
}

/** A pilot list: a JSON array of users.id strings holding this teacher (bd-fmf24g.35). Anything else is not a pilot. */
function listHas(value, userId) {
  const v = parseValue(value);
  return Array.isArray(v) && Boolean(userId) && v.some((id) => typeof id === 'string' && id === String(userId));
}

/** key → parsed app_settings value, for every switch plus the teacher-app flag. Empty on a failed read (fail closed). */
async function settingValues(now) {
  if (flagCache && now - flagCache.at < FLAG_TTL_MS) return flagCache.values;
  const values = new Map();
  try {
    const { data, error } = await supabase
      .from('app_settings')
      .select('key,value')
      .in('key', [...Object.values(APP_REDIRECT_FLAGS), TEACHER_APP_KEY, COACH_LINK_KEY, COACH_TRAINING_KEY, COACH_APP_KEY,
        LEADER_LP_KEY, LEADER_PAPER_KEY, UNREGISTERED_PAPER_KEY, ANALYTICS_ONLY_KEY, COACH_SCHOOL_CARD_KEY, COACH_NUDGE_KEY, COACH_FULL_APP_KEY, PRINCIPAL_APP_KEY,
        FLOW_V2_KEY, COACH_OBSERVE_APP_ONLY_KEY]);
    if (error) throw new Error(error.message || 'app_settings read failed');
    for (const row of data || []) values.set(row.key, row.value);
  } catch (err) {
    // Fail closed, and do not cache the failure — the next message retries.
    logToFile('⚠️ App-redirect flag lookup failed — treating all as off', { error: err?.message });
    return values;
  }
  flagCache = { at: now, values };
  return values;
}

/** Is the redirect switch for `feature` on for everyone (the Play Store notice)? A pilot list is NOT this. */
async function isRedirectEnabled(feature, { now = Date.now() } = {}) {
  const key = APP_REDIRECT_FLAGS[feature];
  if (!key) throw new Error(`app-redirect: unknown feature "${feature}"`);
  return isOn((await settingValues(now)).get(key));
}

/** Her users row — only the columns the link decision reads. Throws on a failed read; null when there is none. */
async function loadAccount(userId) {
  const { data, error } = await supabase
    .from('users')
    .select('id, role, name, registration_completed, registration_state, portal_activated')
    .eq('id', userId)
    .maybeSingle();
  if (error) throw new Error(error.message || 'users read failed');
  return data || null;
}

/**
 * Is she on the teacher app? portal_teacher_v2 read with the portal's rule (dashboard/lib/feature-flags.js
 * isFlagEnabledForUser): a list holding her, true, or "teachers" and her role is teacher. `account` is read only
 * for "teachers".
 */
async function onTeacherApp(appValue, userId, account) {
  if (listHas(appValue, userId) || isOn(appValue)) return true;
  if (!isTeachersValue(appValue)) return false;
  const a = await account();
  return Boolean(a) && isTeacherRole(a.role);
}

/**
 * bd-6clakk Task 9 — is this user on the teacher app (the portal's rule)? The gate for an offer that lands in the app
 * outside a redirect (the assessment door's "paper on topics"): off the app the link would land on the old dashboard.
 * Fails closed: an unreadable switch or account is false.
 */
async function isOnTeacherApp(userId) {
  try {
    const values = await settingValues(Date.now());
    let read = null;
    return await onTeacherApp(values.get(TEACHER_APP_KEY), userId, () => { if (!read) read = loadAccount(userId); return read; });
  } catch (err) {
    logToFile('⚠️ teacher-app check failed — treated as off', { userId, error: err?.message }, 'warn');
    return false;
  }
}

/**
 * bd-fmf24g.35/.46 — the one-tap link. For a feature with a v2 page:
 *   'link'      her switch is a LIST holding her (a pilot), or "teachers" and she is a registered teacher —
 *               and, either way, she is on the teacher app. The pilot gate and the v2 flag must agree, so a
 *               teacher who would land on a page she cannot open never gets the link.
 *   'whatsapp'  the switch is "teachers" but it does not cover her: today's flow, never the Play Store notice.
 *   null        not a link matter (off, a list without her, plain true): the notice path decides.
 * Her users row is read only when the answer depends on it, so general_chat (every open message) never reads it.
 * `note.why` is filled with the reason when the answer is 'whatsapp' (the funnel's command row says why).
 */
/** bd-uxzi8c.1 — UNREGISTERED_PAPER_KEY on for this user: true, "true" or a list holding them. Anything else is off. */
function unregisteredPaperOn(values, userId) {
  const flag = values.get(UNREGISTERED_PAPER_KEY);
  return isOn(flag) || listHas(flag, userId);
}

async function linkVerdict(feature, userId, now, note = {}, sharedAccount = null) {
  const key = APP_REDIRECT_FLAGS[feature];
  if (!key) throw new Error(`app-redirect: unknown feature "${feature}"`);
  if (!Object.prototype.hasOwnProperty.call(LANDINGS, feature)) return null;
  // lp_whatsapp_pdf_off: her programme is listed, so a lesson plan is the app link whatever her switch says (no Flow,
  // no PDF, no Play Store notice). Not listed, absent or malformed: the rules below, as before.
  if (feature === 'lesson_plan' && await isLpWhatsappPdfOffFor(userId)) return 'link';
  const values = await settingValues(now);
  const flag = values.get(key);
  const pilot = listHas(flag, userId);
  if (!pilot && !isTeachersValue(flag)) return null;

  let read = null;
  const account = sharedAccount || (() => { if (!read) read = loadAccount(userId); return read; });
  const app = values.get(TEACHER_APP_KEY);
  try {
    if (pilot) return (await onTeacherApp(app, userId, account)) ? 'link' : null;
    const a = await account();
    let why = null;
    if (!a) why = 'no_account';
    else if (!isTeacherRole(a.role)) why = 'not_a_teacher';
    else if (!isRegistered(a) && !(feature === 'assessment_generator' && unregisteredPaperOn(values, userId))) why = 'not_registered';
    else if (!(await onTeacherApp(app, userId, account))) why = 'not_on_teacher_app';
    if (!why) return 'link';
    note.why = why;
    logToFile('↩️ App link: not for her — the WhatsApp flow runs', { userId, feature, why });
    return 'whatsapp';
  } catch (err) {
    logToFile('⚠️ App link: her account could not be read — the WhatsApp flow runs', { userId, feature, error: err?.message }, 'warn');
    note.why = 'account_unreadable';
    return pilot ? null : 'whatsapp';
  }
}

/**
 * bd-fmf24g.52 — the coach app link: the coach-app page to land on (COACH_LINKS), or null for today's path. The list
 * is checked first, so nobody off it pays a users read. On it: their role must be coach and they must be on the coach
 * app, as the portal reads portal_coach_v2 (isFlagEnabledForUser: true or a list holding them; "teachers" never
 * covers a coach). A failed read is null — today's flow, never silence.
 * bd-s42dye.3: each request has its own switch (COACH_LINK_FLAGS), and /training's also takes true and "coaches"
 * (COACH_LINK_EVERYONE) and only from its own doors (COACH_LINK_DOORS). Those are still the same two role/app checks.
 */
async function coachLink(feature, userId, now, reason) {
  if (!Object.prototype.hasOwnProperty.call(COACH_LINKS, feature)) return null;
  const doors = COACH_LINK_DOORS[feature];
  if (doors && !doors.includes(reason)) return null;
  const values = await settingValues(now);
  const flag = values.get(COACH_LINK_FLAGS[feature]);
  const everyone = (COACH_LINK_EVERYONE.includes(feature) && (isOn(flag) || isCoachesValue(flag)))
    || (COACH_LINK_TRUE_OR_LIST.includes(feature) && isOn(flag));
  if (!everyone && !listHas(flag, userId)) return null;
  let why = null;
  try {
    const a = await loadAccount(userId);
    const app = values.get(COACH_APP_KEY);
    if (!a) why = 'no_account';
    else if (!isCoachRole(a.role)) why = 'not_a_coach';
    else if (!(listHas(app, userId) || isOn(app))) why = 'not_on_coach_app';
  } catch (err) {
    logToFile('⚠️ Coach app link: the account could not be read — the WhatsApp flow runs', { userId, feature, error: err?.message }, 'warn');
    return null;
  }
  if (why) {
    logToFile('↩️ Coach app link: not for this user — the WhatsApp flow runs', { userId, feature, why });
    return null;
  }
  return COACH_LINKS[feature];
}

/**
 * bd-9652yj — is this coach covered by the nudge (2f)? The switch first (true, or a list holding them), so nobody off it
 * pays a users read; then the portal's rule: role coach, on the coach app, on the full app. `note.why` says why not, for
 * someone the switch covers. Throws on a failed users read (the caller treats that as off).
 */
async function nudgeCovers(values, userId, note = {}) {
  const flag = values.get(COACH_NUDGE_KEY);
  if (!isOn(flag) && !listHas(flag, userId)) return false;
  const a = await loadAccount(userId);
  const on = (key) => { const v = values.get(key); return listHas(v, userId) || isOn(v); };
  if (!a) note.why = 'no_account';
  else if (!isCoachRole(a.role)) note.why = 'not_a_coach';
  else if (!on(COACH_APP_KEY)) note.why = 'not_on_coach_app';
  else if (!on(COACH_FULL_APP_KEY)) note.why = 'not_on_full_app';
  return !note.why;
}

/** Is the nudge on for this coach? The report-ready line asks it. Fails closed: any failure is false. */
async function isCoachNudged(userId, { now = Date.now() } = {}) {
  if (!userId) return false;
  try {
    return await nudgeCovers(await settingValues(now), userId);
  } catch (err) {
    logToFile('⚠️ Coach app nudge: the check failed — treated as off', { tk: CoachAppOffer.tkOf(userId), error: err?.message }, 'warn');
    return false;
  }
}

/**
 * The nudge's decision for a request: 'nudge' (send it), 'whatsapp_today' (she chose WhatsApp today: today's flow, no
 * link at all), or null (not this coach's matter: the October coach link and everything below decide as before).
 */
async function coachNudge(feature, userId, now) {
  if (!Object.prototype.hasOwnProperty.call(NUDGE_LINKS, feature)) return null;
  const values = await settingValues(now);
  const flag = values.get(COACH_NUDGE_KEY);
  if (!isOn(flag) && !listHas(flag, userId)) return null;
  const note = {};
  try {
    if (!(await nudgeCovers(values, userId, note))) {
      logToFile('↩️ Coach app nudge: not for this user — today\'s path', { tk: CoachAppOffer.tkOf(userId), feature, why: note.why });
      return null;
    }
  } catch (err) {
    logToFile('⚠️ Coach app nudge: the account could not be read — today\'s path', { tk: CoachAppOffer.tkOf(userId), feature, error: err?.message }, 'warn');
    return null;
  }
  if (await CoachAppOffer.choseWhatsappToday(userId)) return 'whatsapp_today';
  return 'nudge';
}

/**
 * 2h — is this a coach the portal shows the HITL visit flow to, asking for a request that has the WhatsApp button
 * (COACH_WA_BUTTON)? The flow switch is read first (no row, or one that does not name them, costs no users read); then
 * the users row must say coach and the portal's own rule must hold (observer-report-copy flowV6OnFor: portal_coach_v2,
 * portal_coach_full_app and portal_coach_flow_v2 all name them). A principal is never covered here: 2g answers her.
 * Any failed read is false: the next path decides, never a guess.
 */
async function coachWaButtonCovers(feature, userId, now) {
  if (!Object.prototype.hasOwnProperty.call(COACH_WA_BUTTON, feature)) return false;
  const values = await settingValues(now);
  if (!namesUser(values.get(FLOW_V2_KEY), userId)) return false;
  try {
    const a = await loadAccount(userId);
    if (!a || !isCoachRole(a.role)) return false;
    // The portal's rule, from the one place the bot keeps it (required here: that module needs none of this file).
    const { flowV6OnFor } = require('./observe/observer-report-copy');
    return flowV6OnFor(values, a);
  } catch (err) {
    logToFile('⚠️ Coach observe WhatsApp button: the account could not be read — the next path decides', { tk: CoachObserveContinue.tkOf(userId), feature, error: err?.message }, 'warn');
    return false;
  }
}

/**
 * Queue #343 — is this coach to get the app's button ONLY (no "Continue on WhatsApp")? Yes when coach_observe_app_only names
 * her AND she has activated the portal (users.portal_activated true: a coach who never has, e.g. in Gilgit-Baltistan, has no
 * portal to go to, so she keeps the WhatsApp button). No row, off, or a failed read is false: today's two messages.
 */
async function coachAppOnly(userId, now) {
  try {
    const values = await settingValues(now);
    if (!namesUser(values.get(COACH_OBSERVE_APP_ONLY_KEY), userId)) return false;
    const a = await loadAccount(userId);
    return Boolean(a) && a.portal_activated === true;
  } catch (err) {
    logToFile('⚠️ Coach observe app-only: the account could not be read — the WhatsApp button stays', { tk: CoachObserveContinue.tkOf(userId), error: err?.message }, 'warn');
    return false;
  }
}

/**
 * 2h — the reply-button message that follows the app's button: one line and ONE button whose id starts today's WhatsApp
 * flow (observe/coach-observe-continue handleContinueButton). Best effort: the app's link already went, so a refusal or a throw
 * is logged at error and the ask stays handled. Never throws.
 */
async function sendWhatsappButton(feature, { userId, from, language, journey }) {
  const spec = COACH_WA_BUTTON[feature];
  const fx = { journeyId: journey && journey.journeyId, userId, feature, audience: 'coach' };
  let sent = false;
  try {
    sent = await WhatsAppService.sendInteractiveButtons(from, {
      body: resolveUx(spec.bodyKey, { language }),
      buttons: [{ id: spec.id, title: resolveUx(spec.buttonKey, { language }) }],
    });
  } catch (err) {
    logToFile('❌ Coach observe WhatsApp button: send threw — she has the app link only', { tk: CoachObserveContinue.tkOf(userId), feature, error: err?.message }, 'error');
  }
  if (sent) funnelEvent('app_funnel.wa_button_sent', fx);
  else {
    logToFile('❌ Coach observe WhatsApp button not delivered — she has the app link only', { tk: CoachObserveContinue.tkOf(userId), feature }, 'error');
    funnelEvent('app_funnel.wa_button_failed', fx);
  }
  return Boolean(sent);
}

/**
 * bd-eqkr0n (2g) — the principal link: the page to land on (PRINCIPAL_LINKS), or null for the next path. The switch is
 * read first (no row, or one that does not name her, costs no users read); then her users row, which must say
 * principal. `account` is the caller's memoised users read. A failed read is null: today's flow, never a guess.
 */
async function principalLink(feature, userId, now, account, reason) {
  if (!Object.prototype.hasOwnProperty.call(PRINCIPAL_LINKS, feature)) return null;
  const doors = PRINCIPAL_LINK_DOORS[feature];
  if (doors && !doors.includes(reason)) return null;
  const values = await settingValues(now);
  if (!namesUser(values.get(PRINCIPAL_APP_KEY), userId)) return null;
  let a;
  try {
    a = await account();
  } catch (err) {
    let tk = null;
    try { tk = require('./quiz/web-quiz-kid').tk(userId); } catch (_) { /* no key → no reference */ }
    logToFile('⚠️ Principal app link: the account could not be read — the WhatsApp flow runs', { tk, feature, error: err?.message }, 'warn');
    return null;
  }
  if (!a || !isPrincipalRole(a.role)) return null;
  return PRINCIPAL_LINKS[feature];
}

/** Is this users.role in the leader family? Trim + lowercase, as the portal's isLeaderRole does. */
function isLeaderRole(role) {
  return typeof role === 'string' && LEADER_ROLES.includes(role.trim().toLowerCase());
}

/**
 * bd-zcgpkx — the leader link: the page to land on (LEADER_LINKS), or null for the next path. Asked only from
 * LEADER_LINK_DOORS and only when the switch covers them, so nobody pays a users read while it is off. `account` is
 * the caller's memoised users read, shared with the teacher link. Someone who is not a leader (or, on "coaches", not a
 * coach) is not this link's audience and goes on, unlogged, to the teacher link; an analytics-only account or an
 * unreadable account keeps today's flow. bd-a73p5m: FLN share is not asked — the Lesson Plans tab does not need it.
 */
async function leaderLink(feature, userId, now, reason, account) {
  if (!Object.prototype.hasOwnProperty.call(LEADER_LINKS, feature)) return null;
  if (feature === 'lesson_plan' && !LEADER_LINK_DOORS.includes(reason)) return null;
  const values = await settingValues(now);
  const flag = values.get(LEADER_LINK_FLAGS[feature]);
  const coachesOnly = isCoachesValue(flag);
  if (!isOn(flag) && !coachesOnly && !listHas(flag, userId)) return null;
  let a;
  try {
    a = await account();
  } catch (err) {
    logToFile('⚠️ Leader app link: the account could not be read — the WhatsApp flow runs', { userId, feature, error: err?.message }, 'warn');
    return null;
  }
  if (!a || !isLeaderRole(a.role) || (coachesOnly && !isCoachRole(a.role))) return null;
  if (listHas(values.get(ANALYTICS_ONLY_KEY), userId)) {
    logToFile('↩️ Leader app link: not for this user — the WhatsApp flow runs', { userId, feature, why: 'analytics_only' });
    return null;
  }
  return LEADER_LINKS[feature];
}

async function lastNotice(userId) {
  try {
    const { data, error } = await supabase
      .from('user_feature_first_use')
      .select('video_shown_at,intro_shown_count')
      .eq('user_id', userId)
      .eq('feature', NOTICE_FEATURE)
      .maybeSingle();
    if (error) throw new Error(error.message || 'user_feature_first_use read failed');
    return data || null;
  } catch (err) {
    // Unknown → send. A duplicate notice is a smaller harm than a teacher who
    // is silently ignored because the clock could not be read.
    logToFile('⚠️ App-redirect quiet-hour lookup failed — sending', { userId, error: err?.message });
    return null;
  }
}

async function recordNotice(userId, previous, now) {
  try {
    // Built first, then upserted — the same shape feature-intro.service writes
    // this table with. intro_shown_count is added by an ALTER in the schema.
    const fields = {
      user_id: userId,
      feature: NOTICE_FEATURE,
      video_shown_at: new Date(now).toISOString(),
    };
    fields.intro_shown_count = (previous?.intro_shown_count || 0) + 1;
    const { error } = await supabase
      .from('user_feature_first_use')
      .upsert(fields, {
        onConflict: 'user_id,feature'
      });
    if (error) throw new Error(error.message || 'upsert failed');
  } catch (err) {
    logToFile('⚠️ App-redirect notice not recorded — the quiet hour will not hold', { userId, error: err?.message });
  }
}

/**
 * If `feature`'s switch is on, redirect this teacher to the app and report it
 * handled. The caller returns on `true` and runs the feature on `false`.
 *
 * @param {string} feature  a key of APP_REDIRECT_FLAGS
 * @param {object} args
 * @param {string} args.userId   users.id — no id (an unregistered sender) is never redirected
 * @param {string} args.from     WhatsApp number
 * @param {string} [args.language] her resolved language
 * @param {string} [args.reason] which door — log line only
 * @param {number} [args.now]    clock, for tests
 * @returns {Promise<boolean>} true = handled (notice sent, or silenced by the quiet hour)
 */
async function redirectIfFlagged(feature, args = {}) {
  const handled = await decideRedirect(feature, args);
  // Meta bill cut FX3 (bd-w2daa.24): typing state only — what is sent is unchanged. Not
  // redirected → the feature will answer, so a quiet-hour-held "typing…" may show now.
  if (!handled) InboundTyping.replyComing();
  return handled;
}

/**
 * The pilot's answer: ONE message — a line and a button that opens the app signed in on the right page.
 * No quiet hour: she asked for this, and each ask (menu, then lessons) is a different page. Failing closed means
 * false — the caller runs the WhatsApp flow — never silence.
 */
async function sendAppLink(feature, { userId, from, language, reason, journey, copy = null, params = null, prefill = null }) {
  const base = String(portalUrl() || '').replace(/\/+$/, '');
  const token = base ? signAppLink(userId, feature, journey && journey.journeyId, prefill || undefined) : null;
  // The funnel names the request she made (menu, observe…), not the page the token lands on (coach_menu…).
  const fx = { journeyId: journey && journey.journeyId, userId, feature: (journey && journey.feature) || feature, door: reason };
  // bd-s42dye.3 / bd-zcgpkx — a coach's or a leader's funnel rows say so; a teacher's carry no audience, as before.
  if (journey && (journey.audience === 'coach' || journey.audience === 'leader')) fx.audience = journey.audience;
  if (!token) {
    logToFile('⚠️ App link: no portal url or signing key on this deployment — the flow runs', { userId, feature }, 'warn');
    funnelEvent('app_funnel.link_failed', { ...fx, reason: 'no_portal_or_key' });
    return false;
  }
  const url = `${base}/go/${token}`;
  // bd-c5reix: `copy` (from onLink) names another pair of catalog keys for this one link.
  const [bodyKey, buttonKey] = copy || linkCopyFor(feature);
  // `params` fills the line's placeholders (the School card names the school); a line without any ignores them.
  const body = resolveUx(bodyKey, { language, ...(params ? { params } : {}) });
  const buttonText = resolveUx(buttonKey, { language });
  let sent = false;
  let via = 'cta_url';
  let threw = false;
  try {
    sent = await WhatsAppService.sendCtaUrl(from, { body, buttonText, url });
    // The button is the nicer form; if Meta refuses it the same link goes as plain text.
    if (!sent) { via = 'text'; sent = await WhatsAppService.sendMessage(from, `${body}\n${url}`); }
  } catch (err) {
    threw = true;
    logToFile('❌ App link: send threw', { userId, feature, error: err?.message }, 'error');
  }
  // The token is the credential: it is never logged.
  if (sent) {
    logToFile('🔗 App link sent', { userId, feature, reason, ...(fx.audience ? { audience: fx.audience } : {}) });
    funnelEvent('app_funnel.link_sent', { ...fx, via });
  } else {
    logToFile('❌ App link not delivered — the flow runs', { userId, feature, reason, ...(fx.audience ? { audience: fx.audience } : {}) }, 'error');
    funnelEvent('app_funnel.link_failed', { ...fx, reason: threw ? 'send_threw' : 'send_refused' });
  }
  return Boolean(sent);
}

/**
 * bd-c5reix — what a caller's onLink may change about the teacher link, checked: a teacher-app landing (LANDINGS)
 * and a pair of catalog keys for the line and the button. Anything else — a throw, null, a landing that is not one,
 * keys that are not a pair of strings — is today's link. The classroom-recording door saves her recording here.
 */
async function shapeLink(onLink, journey) {
  if (typeof onLink !== 'function') return {};
  let shape = null;
  try {
    shape = await onLink({ journey });
  } catch (err) {
    logToFile('⚠️ App link: the caller\'s onLink threw — today\'s link goes', { feature: journey && journey.feature, error: err?.message }, 'warn');
    return {};
  }
  if (!shape || typeof shape !== 'object') return {};
  const out = {};
  if (typeof shape.landing === 'string' && Object.prototype.hasOwnProperty.call(LANDINGS, shape.landing)) out.landing = shape.landing;
  if (Array.isArray(shape.copy) && shape.copy.length === 2 && shape.copy.every((k) => typeof k === 'string' && k)) out.copy = shape.copy;
  return out;
}

async function decideRedirect(feature, { userId, from, language, reason = 'unspecified', now = Date.now(), onLink = null } = {}) {
  if (userId && from) {
    // 2h — a coach on the portal's HITL switches asking to observe: the app's button, then the WhatsApp button. Every
    // ask (no day's-choice skip: "they should still [get] the portal link"). Asked before the nudge, so a coach on both
    // gets this form. false only when not even the link went: today's WhatsApp flow runs, never silence.
    if (await coachWaButtonCovers(feature, userId, now)) {
      const spec = COACH_WA_BUTTON[feature];
      const journey = startJourney({ userId, feature, door: reason, verdict: 'link', audience: 'coach', offer: 'wa_button' });
      const sent = await sendAppLink(spec.landing, { userId, from, language, reason, journey, copy: spec.copy });
      if (sent && !(await coachAppOnly(userId, now))) await sendWhatsappButton(feature, { userId, from, language, journey });
      return sent;
    }
    // bd-9652yj (2f) — the coach app nudge, before the October coach link.
    const nudge = await coachNudge(feature, userId, now);
    if (nudge === 'whatsapp_today') {
      startJourney({ userId, feature, door: reason, verdict: 'whatsapp', why: 'chose_whatsapp_today', audience: 'coach' });
      return false;
    }
    if (nudge === 'nudge') {
      const landing = NUDGE_LINKS[feature];
      const journey = startJourney({ userId, feature, door: reason, verdict: 'link', audience: 'coach', offer: 'reply1' });
      const sent = await sendAppLink(landing, { userId, from, language, reason, journey, copy: NUDGE_COPY[landing] });
      // The offer is armed only when the message went: a coach who got nothing runs today's flow (false), not a wait.
      if (sent) await CoachAppOffer.armReply(userId, feature, { journeyId: journey.journeyId, now });
      return sent;
    }
    // One users read for every question below (bd-zcgpkx): the principal, leader and teacher links share it.
    let read = null;
    const account = () => { if (!read) read = loadAccount(userId); return read; };
    // bd-eqkr0n (2g) — a principal on the principal app: the app's button only, no "reply 1" offer armed.
    const principal = await principalLink(feature, userId, now, account, reason);
    if (principal) {
      const journey = startJourney({ userId, feature, door: reason, verdict: 'link', audience: 'leader' });
      return sendAppLink(principal, { userId, from, language, reason, journey, copy: PRINCIPAL_COPY[principal] });
    }
    const coach = await coachLink(feature, userId, now, reason);
    if (coach) {
      const journey = startJourney({ userId, feature, door: reason, verdict: 'link', audience: 'coach' });
      return sendAppLink(coach, { userId, from, language, reason, journey });
    }
    const leader = await leaderLink(feature, userId, now, reason, account);
    if (leader) {
      const journey = startJourney({ userId, feature, door: reason, verdict: 'link', audience: 'leader' });
      return sendAppLink(leader, { userId, from, language, reason, journey });
    }
    const note = {};
    const verdict = await linkVerdict(feature, userId, now, note, account);
    if (verdict === 'link') {
      const journey = startJourney({ userId, feature, door: reason, verdict: 'link' });
      // bd-c5reix: the caller's work between deciding and sending (onLink), on this branch only.
      const shape = await shapeLink(onLink, journey);
      return sendAppLink(shape.landing || feature, { userId, from, language, reason, journey, copy: shape.copy || null });
    }
    if (verdict === 'whatsapp') {
      startJourney({ userId, feature, door: reason, verdict: 'whatsapp', why: note.why });
      return false;
    }
  }
  if (!(await isRedirectEnabled(feature, { now }))) return false;
  if (!userId || !from) return false;

  const previous = await lastNotice(userId);
  const lastAt = previous?.video_shown_at ? Date.parse(previous.video_shown_at) : NaN;
  if (Number.isFinite(lastAt) && now - lastAt < QUIET_MS) {
    logToFile('📵 App redirect: inside the quiet hour, no reply', { userId, feature, reason });
    // FX3: this turn ends silent — no "typing…" for it, and her next turns in the hour hold
    // theirs until their door decides (the text handler reaches it ~2.7 s in, past the 2 s deadline).
    InboundTyping.nothingComing({ reason: 'app_redirect_quiet_hour' });
    InboundTyping.expectSilence(from, lastAt + QUIET_MS);
    return true;
  }

  let sent = false;
  try {
    sent = await WhatsAppService.sendMessage(from, resolveUx('appRedirectNotice', {
      language,
      params: { url: appStoreUrl() },
    }));
  } catch (err) {
    logToFile('❌ App redirect: notice send threw', { userId, feature, error: err?.message }, 'error');
  }
  if (sent) {
    InboundTyping.expectSilence(from, now + QUIET_MS);   // FX3: her next hour of redirects is silent
    await recordNotice(userId, previous, now);
    logToFile('📲 App redirect: notice sent', { userId, feature, reason });
  } else {
    // Not recorded, so the next request tries again rather than going quiet.
    logToFile('❌ App redirect: notice not delivered', { userId, feature, reason }, 'error');
  }
  return true;
}

/**
 * The School card door (2e): a coach's `/school card [EMIS or name]`. true = handled (ONE message went: a button, or
 * the same line and link as text when Meta refused the button). false = not this coach's door, or nothing could be
 * sent: the caller goes on with today's handling, never silence.
 *
 * @param {object} args
 * @param {string} args.userId   users.id
 * @param {string} args.from     WhatsApp number
 * @param {string} [args.language] their resolved language
 * @param {string} [args.query]  the rest of the message as typed (an EMIS or a school name), '' for none
 * @param {number} [args.now]    clock, for tests
 * @returns {Promise<boolean>}
 */
async function openSchoolCard({ userId, from, language, query = '', now = Date.now() } = {}) {
  if (!userId || !from) return false;
  const reason = 'command';
  if (!(await coachLink('school_card', userId, now, reason))) return false;
  const pick = await require('./schools/school-card-door').pickSchool(userId, query);
  const journey = startJourney({ userId, feature: 'school_card', door: reason, verdict: 'link', audience: 'coach', match: pick.match });
  return sendAppLink(pick.target, {
    userId, from, language, reason, journey, params: pick.school ? { school: pick.school } : null,
  });
}

/**
 * The lesson-plan app link on its own, for a PDF send already in flight when her programme is on lp_whatsapp_pdf_off
 * (lp-pdf-off.js): a Flow tap, a worker's waiter, a typed curriculum topic. true when it went; false = nothing sent.
 */
async function sendLessonPlanLink({ userId, from, language, reason = 'lp_pdf_off', plan = null } = {}) {
  if (!userId || !from) return false;
  const journey = startJourney({ userId, feature: 'lesson_plan', door: reason, verdict: 'link', why: 'lp_pdf_off' });
  // bd-zrdvmi.60 — the plan she tapped (`k5:<lesson_id>`): the link opens THAT plan, in the same lesson-plan words.
  // A malformed key is today's link to Lesson Plans.
  if (typeof plan === 'string' && /^k5:[A-Za-z0-9_.-]{1,120}$/.test(plan)) {
    return sendAppLink('lp_open', { userId, from, language, reason, journey, copy: linkCopyFor('lesson_plan'), prefill: { plan } });
  }
  return sendAppLink('lesson_plan', { userId, from, language, reason, journey });
}

/**
 * bd-r2uzg1.18.7 — the Digital Coaching link on its own (landing ai_coaching), for a teacher whose photos or lesson plan
 * reached WhatsApp after she sent her lesson from the recording screen (coaching/app-recording-media.service). `copy`
 * is the [body, button] pair of catalog keys. true when it went; false = nothing sent (the caller sends the line).
 */
async function sendCoachingLink({ userId, from, language, reason = 'media_after_app_recording', copy = null } = {}) {
  if (!userId || !from) return false;
  const journey = startJourney({ userId, feature: 'ai_coaching', door: reason, verdict: 'link', why: 'media_after_app_recording' });
  return sendAppLink('ai_coaching', { userId, from, language, reason, journey, copy });
}

/**
 * A leader's "jugnu" / "reading game" (handlers/jugnu-command.js): the coach app's Learning Assessment, signed in
 * (landing leader_assess, /portal/leader/assess). The caller has already asked whether it opens for them
 * (child-test app-api learningAssessmentOpensFor). true when the link went; false = nothing sent (the caller says so).
 */
async function sendLearningAssessmentLink({ userId, from, language, reason = 'jugnu_word' } = {}) {
  if (!userId || !from) return false;
  const journey = startJourney({ userId, feature: 'learning_assessment', door: reason, verdict: 'link', audience: 'leader' });
  return sendAppLink('leader_assess', { userId, from, language, reason, journey });
}

function _resetForTests() { flagCache = null; }

module.exports = {
  APP_REDIRECT_FLAGS,
  NOTICE_FEATURE,
  QUIET_MS,
  FLAG_TTL_MS,
  isRedirectEnabled,
  isOnTeacherApp,
  isCoachNudged,
  redirectIfFlagged,
  openSchoolCard,
  sendLessonPlanLink,
  sendCoachingLink,
  sendLearningAssessmentLink,
  _resetForTests,
};
