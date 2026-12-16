'use strict';

/**
 * The audit row for a coach edit.
 *
 * Defined at module scope, deliberately: column-completeness.test.js binds an
 * object literal to the NEAREST PRECEDING `.from('…')`, so writing this inline
 * next to the insert made the guard read action/person/to/user_id as columns of
 * `users` — whichever table the surrounding code had queried last.
 */
/**
 * The audit actions the Manage-teachers flow writes.
 *
 * `leader_roster_audit.action` carries a CHECK constraint. These four were
 * added to the code and NOT to the constraint, so every edit raised 23514 and
 * wrote nothing for a day — silently, because the writer below used to swallow
 * its errors whole. V1.4.7 widened the constraint; a test pins this list
 * against that migration so the two can never drift apart again.
 */
const ROSTER_AUDIT_ACTIONS = Object.freeze([
  'edit_name', 'edit_level', 'edit_phone', 'edit_phone_escalated',
]);

/**
 * Write one audit row. Never throws; returns whether the row landed.
 *
 * The rule an audit writer has to satisfy is narrow: a failed audit must not
 * fail the edit the coach just made — she did the work, the work succeeded, and
 * losing our record of it is our problem, not hers. The original honoured that
 * with `catch (_) {}`, which also made a table rejecting every row look exactly
 * like a table accepting them.
 *
 * So: still no throw, but a refusal is LOUD in the logs and visible in the
 * return value. Note the supabase client RESOLVES with `{ error }` rather than
 * rejecting — the old try/catch could not have caught a constraint violation
 * even in principle.
 */
async function writeRosterAudit(supabase, row, log) {
  const report = (why, extra) => {
    try {
      (log || logToFile)('roster audit row REJECTED - the edit stands, the record does not', {
        why, action: row && row.action, actor_user_id: row && row.actor_user_id, ...extra,
      }, 'error');
    } catch (_) { /* a broken logger must not break the edit either */ }
    return false;
  };

  try {
    const { error } = await supabase.from('leader_roster_audit').insert([row]) || {};
    if (error) return report('insert_rejected', { code: error.code, message: error.message });
    return true;
  } catch (e) {
    return report('insert_threw', { message: e && e.message });
  }
}

function buildEditAuditRow(actorId, person, action, detail) {
  return {
    action,
    actor_user_id: actorId,
    affected_leader_user_id: actorId,
    teacher_ext_id: person && person.userId,
    teacher_phone_e164: (person && person.phone) || null,
    teacher_name: (person && person.name) || null,
    detail: { via: 'observe_flow', ...(detail || {}) },
  };
}
/**
 * bd-2430/bd-2431 (visit picker) + bd-2443 (scheduling UI) — the observe-visit
 * Flow endpoint handler.
 *
 * TWO UIs served by one handler, switched by OBSERVE_SCHEDULING_UI:
 *
 * LEGACY (flag off — the live v1 Flow): INIT → SELECT_SCHOOL NavigationList →
 * SELECT_TEACHER (paginated NavigationList, 18/page — bd-2431) → BRIEF →
 * complete{step:'start'}. Byte-compatible with the published v1 Flow — pinned
 * by tests. The flag exists because code and the Flow asset deploy at
 * different moments: BOTH mixed states (new code + v1 Flow, old code + v2
 * Flow) must keep working.
 *
 * SCHEDULING (flag on — the v2 Flow): INIT → MENU (debriefs/schedule/new with
 * live counts) → DEBRIEFS (tap exits to the chat debrief) · SCHEDULE (Dropdown
 * of upcoming visits → BRIEF → start) · SELECT_SCHOOL/SELECT_TEACHER (Dropdown
 * pickers — WhatsApp's dropdown sheet gives native client-side search; no
 * pagination needed, 200-option cap ≥ the 160-teacher max) → BRIEF_SCHEDULE →
 * SCHEDULE_PICKER (CalendarPicker of the school's week — Mon–Sat in Gilgit-Baltistan, Mon–Fri elsewhere,
 * bd-97daxo.30 — + slot Dropdown) → CONFIRM_SCHEDULED
 * → SCHEDULE loop, or step:'done' → SUCCESS close (the localized chat ack is
 * sent by flow-response.handler off the completion params).
 *
 * NO `version` field ever appears in a response (bd-215). flowToken = coach
 * user.id (bare UUID — colons would trip the loose token detectors).
 * bd-2331: NavigationList/Dropdown chrome is Latin-only.
 */

const LeaderSource = require('../services/observe/assignment/leader-source');
const ObserveState = require('../services/observe/observe-state.service');
// bd-88krt — Flow screen text is per-language DATA, never a literal here.
const { observeStrings, observeLang } = require('../services/observe/observe-strings');
const { buildBriefViewModel } = require('../services/observe/observe-brief-card');
const { readBriefFocus } = require('../services/observe/observe-brief-focus');
const { getObserveArm } = require('../services/observe/observe-gate');
const { canSelfCoach, canObserve, observesOwnSchool, observesAtOnce } = require('../config/role-features');
const { logToFile } = require('../utils/logger');
const { pickerLabelOf } = require('../services/observe/patch-resolver.service');

// bd-2443: read per-call — the flag flips alongside the Flow republish and
// must not require a process restart to be testable.
const schedulingOn = () => process.env.OBSERVE_SCHEDULING_UI === 'true';

// bd-2331 (CRITICAL): Meta's list/dropdown secondary text fails on Arabic/Urdu
// script — all picker chrome below is English/Latin. Brief/date screens are
// text components and stay in the coach's language.
const PICKER_LANG = 'en';

const SCHOOL_TAP = 'Tap to see teachers';
const TEACHERS_WORD = 'teachers';
const DUE_WORD = 'due for a visit';
const NEEDS_SUPPORT = 'Needs support';
const LAST_VISITED = 'Last visited';
const NOT_VISITED = 'Not yet visited';
const NEXT_LABEL = 'Next page ➡';
const PREV_LABEL = '⬅ Previous page';
const MORE_TEACHERS = 'more teachers';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const PAGE_SIZE = 18; // legacy NavigationList pagination (bd-2431)
const SCHEDULE_AHEAD_DAYS = 56;
const DROPDOWN_CAP = 200; // Meta Dropdown ceiling — clamp + log, never silently

const clip = (s, n) => { const t = String(s == null ? '' : s); return t.length <= n ? t : t.slice(0, n - 1) + '…'; };

/** "12 Jun" — Latin (list chrome). '' on an unparseable date. */
function fmtVisitDate(iso) {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** "Wed 6 Aug" from YYYY-MM-DD (Latin — dropdown/list chrome). */
function fmtDayDate(ymd) {
  const ms = Date.parse(`${ymd}T00:00:00Z`);
  if (!Number.isFinite(ms)) return String(ymd || '');
  const d = new Date(ms);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/**
 * Who this person is, as the picker prints it. '' when genuinely unknown.
 *
 * bd-r2uzg1.18.5: the same label Manage teachers prints (patch-resolver pickerLabelOf) — 'Principal' for a
 * principal, else every band ('Primary + Middle + High'). This printed `level`, one band and never the role,
 * so a principal read as PRIMARY here and as Principal on Manage teachers.
 */
function teacherLevel(t) {
  if (!t) return '';
  const label = pickerLabelOf(t);
  if (label) return label;
  const lvl = t.level || (t.grade != null && t.grade !== '' ? `Grade ${t.grade}` : null);
  return lvl ? String(lvl) : '';
}

/**
 * bd-43530 — `users.phone_number` for this row (operator: "phone number should
 * be taken from the users table as the phone number field for that teacher").
 *
 * `phone_e164` is that column, carried through listTeachers. It falls back to
 * `teacher_ext_id` because that field IS the phone for 980 of 992 live
 * observation_schedules rows; the 12 legacy `name:` slugs are not phones and
 * must not be printed as one.
 */
function teacherPhone(t) {
  const p = String((t && t.phone_e164) || '').trim();
  if (p) return p;
  const ext = String((t && t.teacher_ext_id) || '').trim();
  return /^[0-9]{6,}$/.test(ext) ? ext : '';
}

/**
 * bd-43530 — the level moved to the FRONT of this line so `description` is free
 * to hold the phone alone. A phone shares no field: 12 digits do not fit beside
 * 'EARLY_YEARS' in the legacy NavigationList's 20-char description, and a
 * number clipped to "92300123456…" cannot be dialled while still reading as
 * real. This line caps at 80 and the longest real value is ~48.
 */
function teacherMeta(t) {
  const parts = [];
  const level = teacherLevel(t);
  if (level) parts.push(level);
  if (t.needsSupport) parts.push(NEEDS_SUPPORT);
  const dateStr = t.lastVisitAt ? fmtVisitDate(t.lastVisitAt) : '';
  parts.push(t.lastVisitAt && dateStr ? `${LAST_VISITED} ${dateStr}` : NOT_VISITED);
  return parts.join(' · ');
}

// ── legacy NavigationList builders (v1 Flow — unchanged, bd-2430/2431) ───────

function schoolItem(s) {
  const metaParts = [`${s.teacherCount} ${TEACHERS_WORD}`];
  if (s.dueCount > 0) metaParts.push(`${s.dueCount} ${DUE_WORD}`);
  return {
    id: String(s.school_ext_id),
    'main-content': {
      title: clip(s.school_name || 'School', 30),
      description: clip(SCHOOL_TAP, 30),
      metadata: clip(metaParts.join(' · '), 80),
    },
    'on-click-action': { name: 'data_exchange', payload: { step: 'school', school_ext_id: String(s.school_ext_id) } },
  };
}

function teacherItem(t, schoolExtId) {
  const mc = {
    title: clip(t.teacher_name || 'Teacher', 30),
    metadata: clip(teacherMeta(t), 80),
  };
  // bd-43530: the phone, alone, uncut. Omitted entirely when there isn't one —
  // an empty secondary line beats a truncated or invented number.
  const phone = teacherPhone(t);
  if (phone) mc.description = clip(phone, 20);
  return {
    id: String(t.teacher_ext_id),
    'main-content': mc,
    'on-click-action': {
      name: 'data_exchange',
      payload: { step: 'teacher', teacher_ext_id: String(t.teacher_ext_id), school_ext_id: String(schoolExtId) },
    },
  };
}

function pageNavItem(schoolExtId, page, isNext, remaining) {
  return {
    id: `page:${page}`,
    'main-content': {
      title: clip(isNext ? NEXT_LABEL : PREV_LABEL, 30),
      metadata: clip(isNext ? `${remaining} ${MORE_TEACHERS}` : ' ', 80),
    },
    'on-click-action': {
      name: 'data_exchange',
      payload: { step: 'school', school_ext_id: String(schoolExtId), page },
    },
  };
}

async function schoolsScreen(userId) {
  const schools = await LeaderSource.listSchools(userId);
  return { screen: 'SELECT_SCHOOL', data: { items: schools.map((s) => schoolItem(s)) } };
}

async function teachersScreen(userId, schoolExtId, page = 0) {
  const teachers = await LeaderSource.listTeachers(userId, schoolExtId);
  const p = Number.isFinite(Number(page)) && Number(page) > 0 ? Math.floor(Number(page)) : 0;
  const start = p * PAGE_SIZE;
  const slice = teachers.slice(start, start + PAGE_SIZE);
  const items = slice.map((t) => teacherItem(t, schoolExtId));
  if (p > 0) items.unshift(pageNavItem(schoolExtId, p - 1, false, 0));
  const remaining = teachers.length - (start + slice.length);
  if (remaining > 0) items.push(pageNavItem(schoolExtId, p + 1, true, remaining));
  try { await ObserveState.setState(userId, 'awaiting_pick', { schoolExtId, page: p }); } catch (_) {}
  return {
    screen: 'SELECT_TEACHER',
    data: { items, school_ext_id: String(schoolExtId || '') },
  };
}


// ── bd-88krt · search + act-on-a-visit (HITL R37/R39) ────────────────────────
//
// Meta's Flow Dropdown holds 200 options and has NO built-in search or filter
// field, and there is no searchable-list component. The documented way to search
// is TextInput -> data_exchange -> server-filtered options, which is what
// SEARCH_TEACHER does. RadioButtonsGroup caps at 20, so that is the ceiling on
// how many matches a screen can render — and it is why the action bar is a
// radio group rather than several footer buttons (Meta allows only one Footer).

const TEACHER_MATCH_CAP = 20;   // RadioButtonsGroup ceiling

/**
 * Filter a roster by part of a name. A BLANK term returns everyone — a coach
 * with five teachers should never be made to type. Nameless rows can never
 * match but must never throw.
 */
function filterTeachersByTerm(teachers, term, cap = TEACHER_MATCH_CAP) {
  const list = Array.isArray(teachers) ? teachers : [];
  const t = String(term == null ? '' : term).trim().toLowerCase();
  if (!t) return list;
  return list
    .filter((x) => String((x && x.teacher_name) || '').toLowerCase().includes(t))
    .slice(0, cap);
}

/**
 * Which screen a choice from the action bar leads to. Anything unexpected (a
 * stale Flow client, a renamed option) falls back to running the observation —
 * the coach is standing in a classroom, so a dead end is the worst outcome.
 */
function visitActionTarget(choice) {
  if (choice === 'reschedule') return 'SCHEDULE_EDIT';
  if (choice === 'cancel') return 'CANCEL';
  return 'BRIEF';
}

/** One line naming who, where and when. Unknown parts are omitted, never printed. */
function visitSummary(row) {
  const r = row || {};
  const bits = [r.teacher_name, r.school_name].filter(Boolean).map((x) => clip(String(x), 24));
  const when = [r.scheduled_for, r.scheduled_slot].filter(Boolean).join(' ');
  if (when) bits.push(when);
  return clip(bits.join(' · '), 80);
}


/**
 * bd-88krt — which school a teacher belongs to. A cross-school name search
 * returns no school, and the brief needs one; asking the roster is cheaper and
 * more honest than threading an empty string through the Flow.
 */
async function schoolOfTeacher(userId, teacherExtId) {
  try {
    const all = await LeaderSource.listTeachers(userId);
    const hit = (all || []).find((t) => String(t.teacher_ext_id) === String(teacherExtId));
    return (hit && hit.school_ext_id) || '';
  } catch (_) {
    return '';
  }
}



// bd-88krt — shorthands so the Flow steps stay readable. Screen copy is always
// per-language DATA (language protocol), never a literal at the call site.
const S_ = (lang) => observeStrings(lang);
const _done = (heading, body, action = 'roster', schoolName = '') => ({
  heading: heading || '',
  body: body || '',
  school_name: schoolName || '',
  extension_message_response: { params: { observe_visit_action: action } },
});

/**
 * SUCCESS payload. Every key the screen declares is filled here with a safe
 * default, so no call site can omit one — a declared-but-missing key fails the
 * entire screen with payload-schema-error, which is exactly how "Schedule an
 * observation" broke live on 17 Aug.
 *
 * `opts.params` replaces the close params wholesale. The result screens' one-tap
 * exits (Main menu / Close) close the Flow from the endpoint with their own
 * *_next params, and they still build the screen data here, so no call site
 * hand-rolls a SUCCESS payload.
 */
const _success = (heading, body, opts = {}) => ({
  heading: heading || '',
  body: body || '',
  action: opts.action || 'done',
  teacher_name: opts.teacherName || '',
  sched_date: opts.date || '',
  sched_slot: opts.slot || '',
  extension_message_response: {
    params: opts.params || {
      observe_visit_action: opts.action || 'done',
      // flow_token rides along on the schedule close — dropping it broke
      // visit-flow-scheduling when the payload moved into this helper.
      ...(opts.flowToken ? { flow_token: opts.flowToken } : {}),
      teacher_name: opts.teacherName || '',
      sched_date: opts.date || '',
      sched_slot: opts.slot || '',
    },
  },
});

// ── scheduling-UI builders (v2 Flow — bd-2443) ───────────────────────────────

// Lazy requires — observe-debrief pulls whatsapp.service; keep cycles out.
// bd-0cxz6: MODULE scope. This used to be declared inside handle(), so
// menuScreen's call to it threw ReferenceError, was swallowed by a catch,
// and the empty-school menu silently never trimmed.
const _admin = () => require('../services/observe/observe-school-admin.service');

const _debriefService = () => require('../services/observe/observe-debrief.service');
const _scheduleStore = () => require('../services/observe/observe-schedule.service');

/**
 * The leader's users row (role, language, school_id): `user` when the caller holds one with a role, else
 * read (the Flow endpoint holds none). Null on a failed read.
 */
async function _leaderMe(userId, user) {
  try {
    return (user && typeof user.role === 'string') ? user : await LeaderSource.leaderProfile(userId);
  } catch (_) {
    return null;
  }
}

/**
 * Does this leader observe at once (config/role-features observesAtOnce)? Nobody since 18 Nov (bd-31ziu8, operator
 * ~16:40: a principal schedules "the same as coach"), so every leader books a visit, as coaches always have. False on a
 * failed read too: a leader is never sent past the date picker on a guess.
 */
async function _observesAtOnce(userId, user) {
  return observesAtOnce(await _leaderMe(userId, user));
}

/**
 * bd-9bppaz — the leader, when they may BOTH have their own lesson coached and observe others (a principal:
 * config/role-features.js). Null for anyone else and on a failed read: the Digital Coach is never offered on a guess.
 * `user` is the users row when the caller holds one; the Flow endpoint does not, so the profile is read.
 */
async function _selfCoachingLeader(userId, user) {
  try {
    const me = (user && typeof user.role === 'string') ? user : await LeaderSource.leaderProfile(userId);
    return me && canSelfCoach(me) && canObserve(me) ? me : null;
  } catch (_) {
    return null;
  }
}

/**
 * bd-9bppaz — "My own lesson" on the /observe menu. Operator, 15 Nov: "When they select themselves it is a DC flow, and
 * when they choose their teachers it is an HITL flow." The teacher picker never lists the leader (leader-source.js), so
 * this row is how a principal chooses themselves here; the binding list already offers it for a recording sent first.
 */
async function _selfLessonRow(userId, user) {
  const me = await _selfCoachingLeader(userId, user);
  if (!me) return null;
  const S = observeStrings(observeLang(me));
  return {
    id: 'self_dc',
    'main-content': { title: clip(S.bind_row_self_dc, 30), metadata: clip(S.bind_row_self_dc_desc, 80) },
    'on-click-action': { name: 'data_exchange', payload: { step: 'self_dc' } },
  };
}

/**
 * bd-9bppaz — "My own lesson" tapped: close the Flow as 'self_dc'; the chat side (flow-response.handler) opens the
 * Classroom Coaching door. No teacher is bound and no observation is armed. Anyone who may not self-coach gets the menu.
 */
async function selfLessonStep(userId, user) {
  if (!(await _selfCoachingLeader(userId, user))) return menuScreen(userId, { user });
  const params = { observe_visit_action: 'self_dc', visit_next: 'done' };
  return { screen: 'SUCCESS', data: _success('', '', { action: 'self_dc', params }) };
}

/**
 * bd-slknzt (queue #203) — the /observe menu's roster admin, a coach's alone. The operator, 20 Nov: "on WhatsApp for the
 * principal, the /observe is showing some buttons that dont make sense for principal e.g. Add or Remove school. Only
 * coaches can do that. The principal can just conduct observations." A principal's menu keeps the observation rows
 * (work waiting, My schedule, Schedule new observation, My own lesson) and loses these.
 */
const COACH_ONLY_MENU_ROWS = Object.freeze(new Set(['manage', 'manage_teachers']));

/**
 * The steps behind those two rows: Add or remove a school (search, add, remove) and Manage teachers (add, move, remove,
 * edit). A principal who sends one (a Flow left open on yesterday's menu) is answered with the menu, never a roster write.
 */
const COACH_ONLY_STEPS = Object.freeze(new Set([
  'add_search_open', 'add_search', 'add_school', 'manage_search', 'manage', 'remove_school',
  'teacher_school_open', 'teacher_action_open', 'teacher_action_pick',
  'teacher_add_open', 'teacher_add_lookup', 'teacher_add_named', 'teacher_add_commit',
  'teacher_remove_open', 'teacher_remove_check', 'teacher_remove_commit',
  'teacher_edit_open', 'teacher_edit_field', 'teacher_edit_route', 'teacher_edit_name_commit',
  'teacher_edit_level_commit', 'teacher_edit_role_commit', 'teacher_edit_phone_check', 'teacher_edit_phone_commit',
]));

async function menuScreen(userId, opts = {}) {
  let pending = 0;
  let upcoming = 0;
  // Who is asking, read once for the whole menu. A principal observes in their own school; since 18 Nov (bd-31ziu8) a
  // principal schedules exactly as a coach does, so the menu is the coach's.
  const me = await _leaderMe(userId, opts.user);
  const ownSchool = observesOwnSchool(me);
  // bd-0cxz6: how many schools she actually has. Zero is a real state now that
  // /observe opens for any coach, and the menu must not offer her a scheduling
  // path that can only dead-end on an empty school list.
  let schoolCount = opts.schoolCount;
  let holdings = null;   // leader_schools rows only; null = not read here
  if (schoolCount == null) {
    try {
      const A = _admin();
      holdings = (await A.listMySchools(userId)).length;
      schoolCount = holdings;
    } catch (_) { schoolCount = 1; }   // unknown -> behave as today
  }
  // A principal's own school (users.school_id) is one of theirs; the picker lists it (leader-source).
  if (ownSchool && !schoolCount && me && me.school_id) schoolCount = 1;
  let nForm = 0; let nDebrief = 0; let nSend = 0;
  try {
    const Debrief = _debriefService();
    const [f, p, u] = await Promise.all([
      Debrief.listUnfinished(userId, { limit: 100 }).catch(() => []),
      Debrief.listPendingDebriefs(userId, { limit: 100 }).catch(() => []),
      Debrief.listUnsentReports(userId, { limit: 100 }).catch(() => []),
    ]);
    nForm = f.length; nDebrief = p.length; nSend = u.length;
    pending = nForm + nDebrief + nSend;
  } catch (_) { /* counts stay 0 — the menu must always render */ }
  try { upcoming = await _scheduleStore().countUpcoming(userId); } catch (_) {}
  // bd-tju8f (operator design, 2026-08-24): three stage rows with counts —
  // mirror of the old single "Complete debriefs" row. Zero-count rows are
  // hidden (same conditional-trim pattern as the schoolCount==0 case below).
  const stageRows = [
    { id: 'work_form', title: 'Complete the form', n: nForm, meta: `${nForm} to finish`, step: 'work_form' },
    { id: 'debriefs', title: 'Complete debriefs', n: nDebrief, meta: `${nDebrief} pending`, step: 'debriefs' },
    { id: 'work_send', title: 'Send reports', n: nSend, meta: `${nSend} to send`, step: 'work_send' },
  ].filter((r) => r.n > 0).map((r) => ({
    id: r.id,
    'main-content': { title: r.title, metadata: r.meta },
    'on-click-action': { name: 'data_exchange', payload: { step: r.step } },
  }));
  let items = [
    ...stageRows,
    {
      id: 'schedule',
      'main-content': {
        // bd-88krt: the row now leads to run / reschedule / cancel, so it should
        // say so. NavigationList caps title at 30 chars and metadata at 80.
        title: 'My schedule',
        metadata: upcoming > 0
          ? `${upcoming} upcoming · run, reschedule or cancel`
          : 'Nothing scheduled yet',
      },
      'on-click-action': { name: 'data_exchange', payload: { step: 'schedule' } },
    },
    {
      id: 'new',
      'main-content': {
        title: 'Schedule new observation',
        metadata: 'Pick a school and teacher',
      },
      'on-click-action': { name: 'data_exchange', payload: { step: 'schools' } },
    },
    {
      // bd-88krt — occasional roster admin sits BELOW the daily actions.
      id: 'manage',
      'main-content': {
        title: 'Add or remove a school',
        metadata: 'Search every school by name or EMIS',
      },
      'on-click-action': { name: 'data_exchange', payload: { step: 'add_search_open' } },
    },
    {
      // Teacher-level admin is its OWN entry. Folding it into the school one
      // would hide it behind a label that promises something else.
      id: 'manage_teachers',
      'main-content': {
        // Names all four things the coach can do here, now that Edit exists:
        // "Add" is also how a teacher is MOVED between schools, and a row that
        // does not say so hides the action the coach came for. Flow
        // NavigationList metadata caps at 80; this is 25.
        title: 'Manage teachers',
        metadata: 'Add, move, remove or edit',
      },
      'on-click-action': { name: 'data_exchange', payload: { step: 'teacher_school_open' } },
    },
  ];
  if (ownSchool) {
    // bd-slknzt: a principal conducts observations only: no roster admin (COACH_ONLY_MENU_ROWS). Scheduling rows stay
    // the coach's (bd-31ziu8: "It has to be the same as coach").
    items = items.filter((i) => !COACH_ONLY_MENU_ROWS.has(i.id));
  }
  // bd-9bppaz: a principal's own lesson, after the observe rows and before the roster admin. It needs no school.
  // The profile is read once, above: a failed read (me null) shows no row and is never retried here.
  const self = me ? await _selfLessonRow(userId, me) : null;
  if (!schoolCount && ownSchool && self) {
    // bd-slknzt: a principal with no school is not offered "add your first school" (a coach's action): nothing to
    // schedule or observe yet, so her own lesson only. (No self row either: the observation rows, never an empty list.)
    return { screen: 'MENU', data: { items: [self] } };
  }
  if (!schoolCount && !ownSchool) {
    // Nothing to debrief, schedule or observe until she has a school. Show the
    // one action that gets her unstuck, and say why the rest is missing.
    const only = items.filter((i) => i.id === 'manage');   // teacher admin needs a school first
    only[0]['main-content'].metadata = 'Start here — add your first school';
    if (self) only.push(self);
    return { screen: 'MENU', data: { items: only } };
  }
  if (self) {
    // Before the roster admin; a principal has none (bd-slknzt), so it goes last (findIndex -1 would splice it in
    // before the LAST row).
    const at = items.findIndex((i) => i.id === 'manage');
    items.splice(at === -1 ? items.length : at, 0, self);
  }
  return { screen: 'MENU', data: { items } };
}

// bd-43474: Meta's NavigationList holds 20 rows. Reserve one for "show more"
// so a coach with a long backlog can always reach the rest.
const DEBRIEF_PAGE = 19;

async function _stageScreen(userId, offset, { screen, step, fetch, metaOf, action }) {
  const Debrief = _debriefService();
  const off = Math.max(0, Number(offset) || 0);
  const upto = off + DEBRIEF_PAGE + 1;
  const rows = await fetch(Debrief, userId, { limit: upto }).catch(() => []);
  const nameOf = (sess) => sess.teacher_name
    || (sess.analysis_data && sess.analysis_data.teacher_delivery && sess.analysis_data.teacher_delivery.teacher_name)
    || 'Observation';
  const row = (sess) => ({
    id: String(sess.id),
    'main-content': {
      title: clip(nameOf(sess), 30),
      metadata: clip([sess.school_name, `Observed ${fmtVisitDate(sess.created_at)}`, metaOf(sess)].filter(Boolean).join(' - '), 80),
    },
    // bd-ej21x: with the OBS_ACTION screen published (flag mirrors the
    // OBSERVE_STAGE_SCREENS deploy-order contract), a row opens "This
    // observation" instead of jumping straight into the chat handoff.
    'on-click-action': process.env.OBSERVE_OBS_ACTION === 'true'
      ? { name: 'data_exchange', payload: { step: 'obs_action', session_id: String(sess.id), stage: step } }
      : {
        name: 'complete',
        payload: { observe_visit_action: typeof action === 'function' ? action(sess) : action, session_id: String(sess.id) },
      },
  });
  const all = rows.map(row);
  const page = all.slice(off, off + DEBRIEF_PAGE);
  const items = [...page];
  if (all.length > off + DEBRIEF_PAGE) {
    items.push({
      id: 'more',
      'main-content': { title: 'Show more', metadata: `${off + page.length} of ${all.length} shown` },
      'on-click-action': { name: 'data_exchange', payload: { step, offset: off + DEBRIEF_PAGE } },
    });
  }
  if (!items.length) {
    items.push({
      id: 'none',
      'main-content': { title: 'Nothing pending', metadata: 'Use the back arrow to return' },
      'on-click-action': { name: 'data_exchange', payload: { step } },
    });
  }
  return { screen, data: { items } };
}

// bd-tju8f: each stage renders on its OWN Flow screen with its own 19-row page
// (operator design — per-stage budgets instead of one stitched list).
// WORK_FORM / WORK_SEND are the two screens added to the Flow JSON in the same
// change; DEBRIEFS keeps its published title and id.
// Deploy-order safety: until the Flow JSON carrying WORK_FORM/WORK_SEND is
// PUBLISHED on this WABA, render those stages on the existing DEBRIEFS screen
// (right rows, provisional title). Flip OBSERVE_STAGE_SCREENS=true after the
// republish — code first, Flow second, env third; each step is safe alone.
const _stageScreenId = (want) => (process.env.OBSERVE_STAGE_SCREENS === 'true' ? want : 'DEBRIEFS');
const workFormScreen = (userId, offset) => _stageScreen(userId, offset, {
  screen: _stageScreenId('WORK_FORM'), step: 'work_form',
  fetch: (D, u, o) => D.listUnfinished(u, o),
  metaOf: (s) => ({ gate: 'finish setup', form: 'form to submit',
    retry: 'stopped - tap to retry', wait: 'analysing…', observe2: 'next step waiting',
    observe2_form: 'recorded lesson - fill the form', obs612_form: 'FDE form to fill' })[s.resume] || 'finish setup',
  action: 'resume',
});
const debriefsScreen = (userId, offset) => _stageScreen(userId, offset, {
  screen: 'DEBRIEFS', step: 'debriefs',
  fetch: (D, u, o) => D.listPendingDebriefs(u, o),
  metaOf: () => 'debrief pending', action: 'debrief',
});
// bd-1ezak: the Send-reports screen now carries the LIVE delivery status per
// row (invite sent <date> — waiting for tap / send failed / not sent yet), and
// includes the awaiting-tap rows that used to vanish entirely.
const workSendScreen = (userId, offset) => _stageScreen(userId, offset, {
  screen: _stageScreenId('WORK_SEND'), step: 'work_send',
  fetch: (D, u, o) => D.listUnsentReports(u, { ...o, includeAwaitingTap: true }),
  // Test doubles may stub the service without the helper — fall back to the
  // historical constant rather than throwing mid-screen.
  metaOf: (s) => {
    const D = _debriefService();
    return typeof D.sendReportRowMeta === 'function' ? D.sendReportRowMeta(s) : 'report not sent yet';
  },
  action: 'send_report',
});

// bd-ej21x — one lookup the OBS_ACTION steps share: how to re-fetch a stage's
// rows, which legacy complete-action "Continue" must carry, and where to fall
// back when the session vanished between list and tap.
const _stageDefs = {
  work_form: { fetch: (D, u, o) => D.listUnfinished(u, o), action: 'resume', screen: workFormScreen },
  debriefs: { fetch: (D, u, o) => D.listPendingDebriefs(u, o), action: 'debrief', screen: debriefsScreen },
  work_send: { fetch: (D, u, o) => D.listUnsentReports(u, { ...o, includeAwaitingTap: true }), action: 'send_report', screen: workSendScreen },
};

function _clampOptions(options, label, userId) {
  if (options.length > DROPDOWN_CAP) {
    logToFile('observe-visit: dropdown options clamped', { userId, label, total: options.length, cap: DROPDOWN_CAP });
    return options.slice(0, DROPDOWN_CAP);
  }
  return options;
}

async function scheduleScreen(userId) {
  const rows = await _scheduleStore().listUpcoming(userId).catch(() => []);
  let options = rows.map((r) => ({
    id: String(r.id),
    title: clip(r.teacher_name || 'Teacher', 30),
    description: clip(r.school_name || '', 60),
    metadata: clip(`${r.overdue ? 'Overdue - ' : ''}${fmtDayDate(r.scheduled_for)}${r.scheduled_slot ? ` - ${r.scheduled_slot}` : ''}`, 80),
  }));
  if (!options.length) {
    options = [{ id: 'none', title: 'No scheduled visits yet', description: 'Go back and schedule one' }];
  }
  return { screen: 'SCHEDULE', data: { options: _clampOptions(options, 'schedule', userId) } };
}

async function schoolsScreenV2(userId) {
  const schools = await LeaderSource.listSchools(userId);
  const options = schools.map((s) => {
    const parts = [`${s.teacherCount} ${TEACHERS_WORD}`];
    if (s.dueCount > 0) parts.push(`${s.dueCount} ${DUE_WORD}`);
    return {
      id: String(s.school_ext_id),
      title: clip(s.school_name || 'School', 30),
      description: clip(parts.join(' - '), 60),
    };
  });
  return { screen: 'SELECT_SCHOOL', data: { options: _clampOptions(options, 'schools', userId) } };
}

async function teachersScreenV2(userId, schoolExtId, term = null) {
  const all = await LeaderSource.listTeachers(userId, schoolExtId);
  // bd-88krt: a term arrives only from SEARCH_TEACHER; blank means "show all".
  const teachers = filterTeachersByTerm(all, term);
  const options = teachers.map((t) => ({
    id: String(t.teacher_ext_id),
    title: clip(t.teacher_name || 'Teacher', 30),
    // bd-43530: phone here, level folded into metadata — see teacherMeta.
    description: clip(teacherPhone(t), 30),
    metadata: clip(teacherMeta(t), 80),
  }));
  try { await ObserveState.setState(userId, 'awaiting_pick', { schoolExtId }); } catch (_) {}
  return {
    screen: 'SELECT_TEACHER',
    data: { options: _clampOptions(options, 'teachers', userId), school_ext_id: String(schoolExtId || '') },
  };
}

/**
 * Shared brief builder. screenId = 'BRIEF' (observe path — Footer completes
 * with step:'start') or 'BRIEF_SCHEDULE' (scheduling path — Footer goes to
 * the picker). Field set identical (operator: "the same UI").
 */
async function briefScreen(userId, screenData, screenId = 'BRIEF') {
  const teacherExtId = screenData && (screenData.teacher_ext_id || screenData.teacher_ext);
  const schoolExtId = screenData && screenData.school_ext_id;
  const brief = await LeaderSource.buildBrief(userId, teacherExtId, schoolExtId);
  // Queue #472: a teacher the Teacher Development Engine has a focus for gets "Working on <Skill> since <Date>" in the growth
  // line (the same text field, so the published Flow asset is unchanged). Its own guard: a failed lookup is the ordinary brief.
  let focus = null;
  try {
    const teacherId = brief.teacher && brief.teacher.user_id;
    if (teacherId) focus = await readBriefFocus(require('../config/supabase'), teacherId);
  } catch (_) { focus = null; }
  const vm = buildBriefViewModel({
    teacher: brief.teacher,
    trend: brief.trend,
    strength: brief.strengthLabel,
    growth: brief.growthLabel,
    moves: brief.moves,
    noData: brief.noData,
    focus,
    loop: brief.loop || null, // feedback-uptake loop (null when off)
  });
  let page = 0;
  let origin = screenData && screenData.origin;
  try {
    const st = await ObserveState.getState(userId);
    page = (st && st.page) || 0;
    if (!origin) origin = st && st.origin;
  } catch (_) {}
  try { await ObserveState.setState(userId, 'brief_shown', { schoolExtId, teacherExtId, page, origin: origin || 'new' }); } catch (_) {}
  return {
    screen: screenId,
    data: {
      teacher_name: vm.teacher_name,
      subtitle: vm.subtitle,
      strength_text: vm.strength_text,
      growth_text: vm.growth_text,
      moves_intro: vm.moves_intro,
      moves_text: vm.moves_text,
      trend_text: vm.trend_text,
      debrief_reminder: vm.debrief_reminder,
      guidance_text: vm.guidance_text,
      teacher_ext_id: String(teacherExtId || ''),
      school_ext_id: String(schoolExtId || ''),
    },
  };
}

async function _teacherAndSchoolNames(userId, teacherExtId, schoolExtId) {
  let teacherName = 'Teacher';
  let schoolName = '';
  try {
    const t = await LeaderSource.resolveTeacher(userId, teacherExtId, schoolExtId);
    if (t && t.teacher_name) teacherName = t.teacher_name;
  } catch (_) {}
  try {
    const schools = await LeaderSource.listSchools(userId);
    const s = schools.find((x) => String(x.school_ext_id) === String(schoolExtId));
    if (s && s.school_name) schoolName = s.school_name;
  } catch (_) {}
  return { teacherName, schoolName };
}

/**
 * bd-97daxo.30 — the visit school's week on a date picker: Mon-Sat for a Gilgit-Baltistan school, Mon-Fri elsewhere.
 *
 * Only for a published Flow that reads it. The new Flow's buttons that open SCHEDULE_PICKER / SCHEDULE_EDIT send
 * school_week '1' and the screens declare include_days; the Flow published before it does neither, keeps its fixed
 * Mon-Fri and must not be sent a key it does not declare. Meta serves the old JSON until the asset is republished,
 * which is only allowed after this endpoint is live, so both arrive for a while.
 */
async function _withSchoolWeek(data, screenData, userId, schoolExtId) {
  if (!screenData || String(screenData.school_week || '') !== '1') return data;
  const { schoolWeekFor } = require('../services/observe/school-week');
  return { ...data, include_days: await schoolWeekFor(userId, schoolExtId) };
}

async function pickerScreen(userId, screenData) {
  const teacherExtId = screenData && screenData.teacher_ext_id;
  const schoolExtId = screenData && screenData.school_ext_id;
  const { teacherName, schoolName } = await _teacherAndSchoolNames(userId, teacherExtId, schoolExtId);
  const today = new Date();
  const max = new Date(today.getTime() + SCHEDULE_AHEAD_DAYS * 24 * 3600 * 1000);
  try { await ObserveState.setState(userId, 'awaiting_pick', { schoolExtId, teacherExtId, origin: 'new' }); } catch (_) {}
  return {
    screen: 'SCHEDULE_PICKER',
    data: await _withSchoolWeek({
      recap: clip(`${teacherName}${schoolName ? ` - ${schoolName}` : ''}`, 80),
      min_date: today.toISOString().slice(0, 10),
      max_date: max.toISOString().slice(0, 10),
      teacher_ext_id: String(teacherExtId || ''),
      school_ext_id: String(schoolExtId || ''),
    }, screenData, userId, schoolExtId),
  };
}

async function saveScheduleStep(userId, screenData) {
  const teacherExtId = screenData && screenData.teacher_ext_id;
  const schoolExtId = screenData && screenData.school_ext_id;
  const date = screenData && screenData.obs_date;
  const slot = screenData && screenData.obs_slot;
  const { teacherName, schoolName } = await _teacherAndSchoolNames(userId, teacherExtId, schoolExtId);
  await _scheduleStore().saveSchedule(userId, {
    school_ext_id: String(schoolExtId || ''),
    teacher_ext_id: String(teacherExtId || ''),
    teacher_name: teacherName,
    school_name: schoolName,
    date,
    slot,
  });
  logToFile('🗓️ observe-visit: schedule saved', { userId, teacherExtId, date, slot });
  return {
    screen: 'CONFIRM_SCHEDULED',
    data: {
      recap: clip(`${teacherName} - ${fmtDayDate(date)} at ${slot}${schoolName ? ` - ${schoolName}` : ''}`, 120),
      teacher_name: teacherName,
      sched_date: String(date || ''),
      sched_slot: String(slot || ''),
    },
  };
}

/** The "I'm done for now" exit — endpoint-driven SUCCESS close. The chat ack
 * (localized, recapping the schedule + the /observe re-entry) is sent by
 * flow-response.handler off these params. */
function successDone(flowToken, screenData, lang = 'en') {
  // bd-88krt: SUCCESS is now data-driven so a cancel stops reading "Observation
  // scheduled". EVERY path to it must supply heading+body — a declared key the
  // endpoint omits fails the whole screen (payload-schema-error, learned live).
  const S = observeStrings(lang);
  return {
    screen: 'SUCCESS',
    data: _success(S.flow_scheduled_heading, S.flow_scheduled_body, {
      action: 'done',
      flowToken,
      teacherName: (screenData && screenData.teacher_name) || '',
      date: (screenData && screenData.sched_date) || '',
      slot: (screenData && screenData.sched_slot) || '',
    }),
  };
}

// ── bind + start (shared by both UIs) ────────────────────────────────────────

async function bindAndStart(userId, screenData, user, opts = {}) {
  const teacherExtId = screenData && (screenData.teacher_ext_id || screenData.teacher_ext);
  const schoolExtId = screenData && screenData.school_ext_id;
  let teacher = null;
  try {
    teacher = await LeaderSource.resolveTeacher(userId, teacherExtId, schoolExtId);
  } catch (err) {
    logToFile('observe-visit: resolveTeacher failed', { userId, teacherExtId, error: err.message });
  }
  const arm = user ? getObserveArm(user) : 'functional';
  await ObserveState.setState(userId, 'awaiting_audio', {
    arm,
    // school_ext_id rides along so the capture lifecycle can retire the
    // matching observation_schedules row (bd-2445).
    boundTeacher: teacher ? { ...teacher, school_ext_id: String(schoolExtId || '') } : null,
    // Which flow this Start belongs to: an /observe2 recording joins its field form, a classic one never does.
    origin: opts.observe2 ? 'observe2' : 'observe',
  });
  // bd-5n1a2: this line used to say "teacher bound" even when resolveTeacher
  // returned null — which is exactly the case that silently breaks the capture
  // (unbound session → report goes to the coach, who-ask re-fires). Say which
  // one actually happened.
  if (teacher) {
    logToFile('🔭 observe-visit: teacher bound, awaiting_audio', {
      userId, teacherExtId, boundUserId: teacher.user_id || null,
    });
  } else {
    // level='error' is required, not decorative: an unbound capture sends the
    // report to the coach instead of the teacher, so an on-caller wants this in
    // the `level == 'error'` dashboard filter rather than buried at info.
    logToFile('❌ observe-visit: teacher bind FAILED — capture will run UNBOUND', {
      userId, teacherExtId, schoolExtId: String(schoolExtId || ''),
    }, 'error');
  }
  return { action: 'bound', boundTeacher: teacher };
}

/** Recover {schoolExtId, page, teacherExtId, origin} from payload/state. */
async function rememberedPick(userId, screenData) {
  let schoolExtId = screenData && screenData.school_ext_id;
  let page = screenData && screenData.page;
  let teacherExtId = screenData && screenData.teacher_ext_id;
  let origin = null;
  try {
    const st = await ObserveState.getState(userId);
    if (!schoolExtId) schoolExtId = st && st.schoolExtId;
    if (page == null) page = st && st.page;
    if (!teacherExtId) teacherExtId = st && st.teacherExtId;
    origin = st && st.origin;
  } catch (_) {}
  return { schoolExtId, page: page || 0, teacherExtId, origin };
}

// ── dispatch ─────────────────────────────────────────────────────────────────

/**
 * @param {string} userId    coach user.id (from flow_token)
 * @param {string} action    'INIT' | 'data_exchange' | 'BACK' | 'complete' | 'ping'
 * @param {string} screen    current screen id (on BACK: the screen being LEFT)
 * @param {object} screenData decrypted screen payload
 * @param {string} flowToken raw flow token
 * @param {object} [user]    coach users row (optional — for the observe arm on bind)
 */
async function handle(userId, action, screen, screenData = {}, flowToken = '', user = null, opts = {}) {
  const step = screenData && screenData.step;
  const v2 = schedulingOn();
  logToFile('observe-visit flow', { userId, action, screen, step, v2 });

  if (action === 'INIT' || action === 'init') {
    return v2 ? menuScreen(userId, opts) : schoolsScreen(userId);
  }

  if (action === 'BACK') {
    // `screen` is the screen being LEFT (bd-2365).
    if (v2) {
      if (screen === 'DEBRIEFS' || screen === 'SCHEDULE' || screen === 'SELECT_SCHOOL') return menuScreen(userId);
      if (screen === 'SELECT_TEACHER') return schoolsScreenV2(userId);
      if (screen === 'BRIEF_SCHEDULE') {
        const { schoolExtId } = await rememberedPick(userId, screenData);
        return teachersScreenV2(userId, schoolExtId);
      }
      if (screen === 'SCHEDULE_PICKER') {
        const { schoolExtId, teacherExtId } = await rememberedPick(userId, screenData);
        return briefScreen(userId, { teacher_ext_id: teacherExtId, school_ext_id: schoolExtId }, 'BRIEF_SCHEDULE');
      }
      if (screen === 'CONFIRM_SCHEDULED') return scheduleScreen(userId);
      if (screen === 'BRIEF') {
        const { schoolExtId, origin } = await rememberedPick(userId, screenData);
        if (origin === 'schedule') return scheduleScreen(userId);
        return teachersScreenV2(userId, schoolExtId);
      }
      return menuScreen(userId);
    }
    // legacy BACK (v1 Flow — unchanged)
    if (screen === 'SELECT_TEACHER') return schoolsScreen(userId);
    const { schoolExtId, page } = await rememberedPick(userId, screenData);
    return teachersScreen(userId, schoolExtId, page);
  }

  if (action === 'complete') {
    return bindAndStart(userId, screenData, user, { observe2: String(flowToken || '').endsWith(':observe2-visit') });
  }

  // bd-88krt — the coach's language for Flow screen text, taken from the user
  // object this handler already receives. No query, and nothing that can exit
  // the process in a test.
  const _flowLang = observeLang(user || {});

  if (action === 'data_exchange') {
    // bd-slknzt: roster admin is a coach's. A principal's menu never offers it; a step from an old screen gets the menu.
    if (COACH_ONLY_STEPS.has(step) && observesOwnSchool(await _leaderMe(userId, user))) {
      // The principal's keyed reference (tk), never her raw id, on the log line (tests/setup/log-raw-ids).
      let tkRef = null;
      try { tkRef = require('../services/quiz/web-quiz-kid').tk(userId); } catch (_) { /* no key → no reference */ }
      logToFile('🚫 observe-visit: roster admin refused — a principal conducts observations only', { tk: tkRef, step }, 'warn');
      return menuScreen(userId, { user });
    }
    // v2-only steps (the v1 Flow never sends them, so they are inert dark)
    if (step === 'add_search_open') return { screen: 'ADD_SEARCH', data: {} };
    if (step === 'self_dc') return selfLessonStep(userId, user);
    if (step === 'debriefs') return debriefsScreen(userId, screenData && screenData.offset);
    if (step === 'work_form') return workFormScreen(userId, screenData && screenData.offset);
    if (step === 'work_send') return workSendScreen(userId, screenData && screenData.offset);
    // bd-ej21x — "This observation": Continue (legacy chat handoff, byte-
    // identical payload) or Cancel (in-flow, the visit-cancel pattern).
    if (step === 'obs_action') {
      const def = _stageDefs[screenData && screenData.stage] || _stageDefs.debriefs;
      const sid = String((screenData && screenData.session_id) || '');
      const rows = await def.fetch(_debriefService(), userId, { limit: 100 }).catch(() => []);
      const sess = rows.find((r) => String(r.id) === sid);
      if (!sess) return def.screen(userId, 0);
      const tName = sess.teacher_name
        || (sess.analysis_data && sess.analysis_data.teacher_delivery && sess.analysis_data.teacher_delivery.teacher_name)
        || 'Observation';
      // Meta: a NavigationList screen allows no other components, so the
      // session summary rides as the Continue row's metadata (80-char cap).
      const summary = clip([tName, sess.school_name, `Observed ${fmtVisitDate(sess.created_at)}`]
        .filter(Boolean).join(' - '), 80);
      return { screen: 'OBS_ACTION', data: { items: [
        { id: 'continue',
          'main-content': { title: 'Continue this observation', metadata: summary },
          'on-click-action': { name: 'complete', payload: { observe_visit_action: def.action, session_id: sid } } },
        { id: 'cancel',
          'main-content': { title: 'Cancel this observation', metadata: 'It leaves your list — the recording stays saved' },
          // one tap must never cancel — the row opens the in-flow confirm below
          'on-click-action': { name: 'data_exchange', payload: { step: 'obs_cancel_confirm', session_id: sid, stage: screenData && screenData.stage } } },
      ] } };
    }
    // bd-ej21x — the in-flow confirm: same screen, two server-fed rows. Yes
    // proceeds to obs_cancel; Keep re-renders the Continue/Cancel pair.
    if (step === 'obs_cancel_confirm') {
      const sid = String((screenData && screenData.session_id) || '');
      const stage = (screenData && screenData.stage) || 'debriefs';
      return { screen: 'OBS_ACTION', data: { items: [
        { id: 'cancel_yes',
          'main-content': { title: 'Yes, cancel it', metadata: 'It leaves your list — the recording stays saved' },
          'on-click-action': { name: 'data_exchange', payload: { step: 'obs_cancel', session_id: sid } } },
        { id: 'cancel_keep',
          'main-content': { title: 'Keep this observation', metadata: 'Go back' },
          'on-click-action': { name: 'data_exchange', payload: { step: 'obs_action', session_id: sid, stage } } },
      ] } };
    }
    if (step === 'obs_cancel') {
      const Resume = require('../services/observe/observe-resume.service');
      const res = await Resume.cancelObservationCore(
        String((screenData && screenData.session_id) || ''), user || { id: userId });
      const S = observeStrings(_flowLang);
      if (res.outcome === 'cancelled' || res.outcome === 'already') {
        return { screen: 'SUCCESS', data: _success(S.obs_cancelled_heading, S.obs_cancelled_body, { action: 'cancelled' }) };
      }
      // 'raced' is the cancel that lost to the pipeline — the same thing the
      // coach needs to hear as 'too_late', and never the generic failure copy
      // (one fallback across distinct states misdirects every field report).
      const body = ['too_late', 'raced'].includes(res.outcome)
        ? S.cancel_too_late : S.flow_action_failed_body;
      return { screen: 'SUCCESS', data: _success(S.flow_action_failed_heading, body, { action: 'noop' }) };
    }
    if (step === 'schedule') return scheduleScreen(userId);
    if (step === 'schools') return schoolsScreenV2(userId);
    if (step === 'sched_teacher') {
      const picked = screenData && screenData.picked;
      if (!picked || picked === 'none') return scheduleScreen(userId);
      const rows = await _scheduleStore().listUpcoming(userId).catch(() => []);
      const row = rows.find((r) => String(r.id) === String(picked));
      if (!row) return scheduleScreen(userId);
      // bd-88krt: offer run / reschedule / cancel first (HITL R39). Running the
      // observation is still one tap away, so the common path costs nothing.
      return { screen: 'VISIT_ACTION', data: { visit_id: String(row.id), summary: visitSummary(row) } };
    }

    // bd-88krt — the action bar's choice.
    if (step === 'visit_action') {
      const visitId = screenData && screenData.visit_id;
      const rows = await _scheduleStore().listUpcoming(userId).catch(() => []);
      const row = rows.find((r) => String(r.id) === String(visitId));
      if (!row) return scheduleScreen(userId);
      const target = visitActionTarget(screenData && screenData.choice);

      if (target === 'CANCEL') {
        const ok = await _scheduleStore().cancelById(userId, row.id).catch(() => false);
        const S = observeStrings(_flowLang);
        return {
          screen: 'SUCCESS',
          data: _success(
            ok ? S.flow_cancelled_heading : S.flow_action_failed_heading,
            ok ? S.flow_cancelled_body : S.flow_action_failed_body,
            { action: ok ? 'cancelled' : 'noop', teacherName: row.teacher_name || '' },
          ),
        };
      }
      if (target === 'SCHEDULE_EDIT') {
        const today = new Date();
        const max = new Date(today.getTime() + 60 * 24 * 60 * 60 * 1000);
        return { screen: 'SCHEDULE_EDIT', data: await _withSchoolWeek({
          visit_id: String(row.id),
          summary: visitSummary(row),
          min_date: today.toISOString().slice(0, 10),
          max_date: max.toISOString().slice(0, 10),
          slots: _scheduleStore().SLOTS.map((x) => ({ id: String(x), title: String(x) })),
        }, screenData, userId, row.school_ext_id) };
      }
      try { await ObserveState.setState(userId, 'awaiting_pick', { schoolExtId: row.school_ext_id, teacherExtId: row.teacher_ext_id, origin: 'schedule' }); } catch (_) {}
      return briefScreen(userId, { teacher_ext_id: row.teacher_ext_id, school_ext_id: row.school_ext_id, origin: 'schedule' }, 'BRIEF');
    }

    // bd-88krt — save a reschedule.
    if (step === 'visit_edit') {
      const visitId = screenData && screenData.visit_id;
      const date = screenData && screenData.date;
      const slot = screenData && screenData.slot;
      let ok = false;
      try { ok = await _scheduleStore().rescheduleById(userId, visitId, date, slot); } catch (_) { ok = false; }
      const rows2 = await _scheduleStore().listUpcoming(userId).catch(() => []);
      const moved = rows2.find((r) => String(r.id) === String(visitId)) || {};
      const S2 = observeStrings(_flowLang);
      return {
        screen: 'SUCCESS',
        data: _success(
          ok ? S2.flow_rescheduled_heading : S2.flow_action_failed_heading,
          ok ? S2.flow_rescheduled_body : S2.flow_action_failed_body,
          { action: ok ? 'rescheduled' : 'noop', teacherName: moved.teacher_name || '',
            date: date || '', slot: slot || '' },
        ),
      };
    }

    // bd-88krt — the TextInput search. Meta gives no built-in Dropdown search,
    // so the term comes back here and the options are filtered server-side.
    if (step === 'teacher_search') {
      // The search link sits on SELECT_SCHOOL, BEFORE a school is chosen, so
      // there is no school to scope by — and searching the coach's whole patch
      // is what she actually wants (median 123 teachers across her schools).
      return teachersScreenV2(userId, null, screenData && screenData.term);
    }

    // ── bd-88krt · search, and owning your school list ───────────────────
    const _opt = (id, title, description, metadata) => ({
      id: String(id), title: clip(title || '', 30),
      description: clip(description || '', 30), metadata: clip(metadata || '', 80),
    });

    // Schools I already have, by name or EMIS.
    if (step === 'school_search') {
      const A = _admin();
      const mine = await A.listMySchools(userId).catch(() => []);
      const hits = mine.filter((x) => A.matchSchool(x, screenData && screenData.term)).slice(0, A.RESULT_CAP);
      const options = hits.length
        ? hits.map((x) => _opt(x.school_ext_id, x.school_name, `EMIS ${x.emis || ''}`, ''))
        : [_opt('none', S_(_flowLang).search_no_match, '', '')];
      return { screen: 'SCHOOL_RESULTS', data: { options } };
    }

    // My teachers at a school, by name or phone.
    if (step === 'teacher_search') {
      const A = _admin();
      const schoolExtId = (screenData && screenData.school_ext_id) || null;
      const all = await LeaderSource.listTeachers(userId, schoolExtId).catch(() => []);
      const hits = all.filter((t) => A.matchTeacher(t, screenData && screenData.term)).slice(0, A.RESULT_CAP);
      const options = hits.length
        ? hits.map((t) => _opt(t.teacher_ext_id, t.teacher_name, teacherLevel(t), t.phone_e164 || ''))
        : [_opt('none', S_(_flowLang).search_no_match, '', '')];
      return { screen: 'TEACHER_RESULTS', data: { options, school_ext_id: String(schoolExtId || '') } };
    }

    // The whole universe of schools — what she can ADD.
    if (step === 'add_search') {
      const A = _admin();
      const hits = await A.searchUniverse(userId, screenData && screenData.term).catch(() => []);
      const options = hits.length
        ? hits.map((x) => _opt(x.school_ext_id, x.school_name,
            `EMIS ${x.emis}`, x.alreadyMine ? S_(_flowLang).school_already_mine : ''))
        : [_opt('none', S_(_flowLang).search_no_match, '', '')];
      return { screen: 'ADD_RESULTS', data: { options } };
    }

    if (step === 'add_school') {
      const A = _admin();
      const picked = screenData && screenData.picked;
      const S = S_(_flowLang);
      if (!picked || picked === 'none') return { screen: 'ACTION_DONE', data: _done(S.search_no_match, '') };
      const res = await A.addSchoolForCoach(userId, picked).catch(() => ({ ok: false }));
      if (!res.ok) return { screen: 'ACTION_DONE', data: _done(S.flow_action_failed_heading, S.flow_action_failed_body) };
      return { screen: 'ACTION_DONE', data: _done(
        S.school_added_heading,
        // teacherCount (what she HOLDS) as well as teachersMapped (what this
        // call wrote) — a re-submit maps 0 and must not read as "no teachers".
        A.addedSchoolAck(_flowLang, {
          schoolName: res.schoolName, teachersMapped: res.teachersMapped,
          teacherCount: res.teacherCount, alreadyMine: res.alreadyMine,
        }),
        'roster', res.schoolName) };
    }

    // bd-gndeg: the search sits BEFORE the picker because a screen holds one
    // Footer (MANAGE_SCHOOLS' is already "remove") and routing is a DAG, so a
    // screen cannot re-filter itself. Same shape as ADD_SEARCH -> ADD_RESULTS.
    if (step === 'manage_search') return { screen: 'REMOVE_SEARCH', data: {} };

    if (step === 'manage') {
      const A = _admin();
      const term = screenData && screenData.term;
      const mine = await A.listMySchools(userId).catch(() => []);
      // Reuse the matcher the add path uses — name, EMIS or full ext id. A
      // blank term matches everything, so a short list needs no typing.
      const hits = mine.filter((x) => A.matchSchool({
        school_name: x.school_name, emis: x.emis, school_ext_id: x.school_ext_id,
      }, term));
      const options = hits.length
        ? hits.slice(0, A.RESULT_CAP).map((x) => _opt(x.school_ext_id, x.school_name, `EMIS ${x.emis || ''}`, ''))
        : [_opt('none', S_(_flowLang).search_no_match, '', '')];
      return { screen: 'MANAGE_SCHOOLS', data: { options } };
    }

    if (step === 'remove_school') {
      const A = _admin();
      const picked = screenData && screenData.picked;
      const S = S_(_flowLang);
      if (!picked || picked === 'none') return { screen: 'ACTION_DONE', data: _done(S.search_no_match, '') };
      const res = await A.removeSchoolForCoach(userId, picked).catch(() => ({ ok: false }));
      return { screen: 'ACTION_DONE', data: res.ok
        ? _done(S.school_removed_heading, A.removedSchoolAck(_flowLang, { schoolName: res.schoolName }), 'roster')
        : _done(S.flow_action_failed_heading, S.flow_action_failed_body) };
    }

    // ── teachers, one at a time ──────────────────────────────────────
    //
    // Two data_exchange round trips per change: a *_lookup/_check step that
    // only READS and renders the plan, then a *_commit step that writes. The
    // coach sees what is about to happen and can back out.
    //
    // On the derived model the write is a single one — the person's school —
    // so "remove" clears it and there is no assignment row either way.

    const _T = () => require('../services/observe/observe-teacher-admin.service');
    const _P = () => require('../services/observe/patch-resolver.service');
    const _E = () => require('../services/observe/teacher-edit.service');

    /**
     * Every coach edit leaves a row in leader_roster_audit — the same table
     * add/remove/move already write to, so the queue of "what did coaches do"
     * stays one query. A Case-3 phone attempt is recorded here too: that IS the
     * escalation queue, rather than a new table for a handful of rows.
     */
    /**
     * The account on the destination number, WITH the counts the classifier
     * needs. Returns null when the number is free.
     *
     * If any count query fails we return the row with NO counts block, which
     * classifyTarget reads as TAKEN — "we could not read the history" is not
     * "there is none", and an unnecessary escalation is far cheaper than a
     * wrong merge.
     */
    const _loadTargetWithHistory = async (phone) => {
      const supabase = require('../config/supabase');
      const { data: row } = await supabase.from('users')
        .select('id, name, phone_number').eq('phone_number', phone).maybeSingle();
      if (!row) return null;
      try {
        const tables = [
          ['certificates', 'training_certificates'],
          ['attempts', 'training_assessment_attempts'],
          ['progress', 'teacher_training_progress'],
          ['coaching', 'coaching_sessions'],
        ];
        const counts = {};
        for (const [key, table] of tables) {
          const { count, error } = await supabase.from(table)
            .select('id', { count: 'exact', head: true }).eq('user_id', row.id);
          if (error) return row;            // no counts -> classified TAKEN
          counts[key] = count || 0;
        }
        return { ...row, counts };
      } catch (_) {
        return row;                          // same: fail closed
      }
    };

    const _editAudit = async (actorId, person, action, detail) => {
      const supabase = require('../config/supabase');
      return writeRosterAudit(
        supabase, buildEditAuditRow(actorId, person, action, detail));
    };


    /**
     * The person the coach picked, resolved through HER OWN derived roster.
     *
     * Authorisation is the list itself: if she does not hold them, they are not
     * in it and every edit step refuses. That is the same rule add/remove use,
     * and it means no edit step needs its own permission check.
     */
    const _editPerson = async (leaderUserId, schoolExtId, pickedUserId) => {
      if (!pickedUserId || pickedUserId === 'none') return null;
      const supabase = require('../config/supabase');
      const people = await _P().listPatchViaSupabase(supabase, leaderUserId, schoolExtId).catch(() => []);
      const p = people.find((x) => x.userId === pickedUserId);
      if (!p) return null;
      // The picker carries display fields only; the edit rules need the row.
      const { data: row } = await supabase.from('users')
        .select('id, name, phone_number, role, teacher_level, teacher_level_updated_at')
        .eq('id', pickedUserId).maybeSingle();
      return { ...p, row: row || null };
    };

    // TEACHER_DONE carries the school it just acted on. The reopen
    // needs it to land the coach back on THIS school's action picker instead of
    // the top menu, and every finish path goes through this one helper, so the
    // school is threaded here rather than at 16 call sites.
    const _doneSchool = String((screenData && screenData.school_ext_id) || '');
    const _tdone = (heading, body) => ({
      screen: 'TEACHER_DONE',
      data: { heading, body, school_ext_id: _doneSchool },
    });
    const _refuse = (key) => _tdone(S_(_flowLang).flow_action_failed_heading, _T().refusalBody(_flowLang, key));

    /**
     * The ids the coach ticked, from EITHER wire shape.
     *
     * The published Flow asset and the deployed code change over at different
     * moments — Meta keeps serving the old JSON until it is republished, and
     * republishing is only allowed once the endpoint is live. So for the length
     * of that window the CheckboxGroup's `teacher_ext_ids` array and the old
     * Dropdown's single `teacher_ext_id` both arrive, and both have to work.
     * The confirm hop then carries the selection back as a comma-joined string
     * in that SAME declared key: a screen that declares a key it is not sent
     * fails silently with nothing in the logs, and this flow has already been
     * taken down once that way.
     */
    const _pickIds = (d) => {
      const raw = (d && d.teacher_ext_ids) != null ? d.teacher_ext_ids : (d && d.teacher_ext_id);
      const list = Array.isArray(raw) ? raw : String(raw == null ? '' : raw).split(',');
      return [...new Set(list.map((x) => String(x).trim()).filter((x) => x && x !== 'none'))];
    };

    if (step === 'teacher_school_open') {
      const A = _admin();
      const mine = await A.listMySchools(userId).catch(() => []);
      const options = mine.length
        ? mine.slice(0, A.LIST_CAP).map((x) => _opt(x.school_ext_id, x.school_name, `EMIS ${x.emis || ''}`, ''))
        : [_opt('none', S_(_flowLang).search_no_match, '', '')];
      return { screen: 'TEACHER_SCHOOL', data: { options } };
    }

    // Reported from the field: "when a user selects the option to add a
    // teacher, the remove option appears as well, even if removal isn't
    // needed."
    //
    // He was describing the screen ORDER. Picking a school used to commit the
    // coach to adding (the Footer read "Add a teacher" before she had said
    // which action she wanted), and removing was reachable only as a link at
    // the bottom of the add screen, under a phone box she had no reason to
    // fill. The choice now sits on its own screen between the two:
    //
    //   TEACHER_SCHOOL -> TEACHER_ACTION -> TEACHER_ADD | TEACHER_PICK
    //
    // Both destinations are the SAME screens and steps as before, so the add
    // and remove paths past this point are untouched.
    // The finish screen's links close the Flow through HERE.
    //
    // They cannot use `complete` directly — an EmbeddedLink only accepts
    // data_exchange / navigate / open_url (Meta rejects `complete` on one) —
    // and they cannot navigate back to TEACHER_ACTION either, because a
    // TEACHER_DONE -> TEACHER_ACTION route makes the existing
    // TEACHER_ACTION -> TEACHER_DONE route a backward pair, which the routing
    // model refuses. Verified both against the Graph API.
    //
    // So the link does a round trip and we close from the endpoint, carrying
    // the same roster_next the Footer used to carry. The chat-side loop
    // (rosterTeacherNextTarget) is unchanged and reopens on the action picker.
    if (step === 'teacher_done_next') {
      const next = String((screenData && screenData.next) || 'done');
      const schoolExtId = String((screenData && screenData.school_ext_id) || '');
      return {
        screen: 'SUCCESS',
        data: _success('', '', {
          action: 'roster_teacher',
          params: {
            observe_visit_action: 'roster_teacher',
            roster_next: next,
            school_ext_id: schoolExtId,
          },
        }),
      };
    }

    // Every result screen ends the same way — Main menu, or Close.
    //
    // Both are ONE tap. They are not a `complete` action, because an
    // EmbeddedLink only accepts data_exchange / navigate / open_url (Meta
    // rejects `complete` on one), so the link round-trips here and we close
    // from the endpoint carrying the same *_next value the old Footer carried.
    // The chat-side targets (rosterTeacherNextTarget / rosterNextTarget /
    // _visitNextTarget) already understand 'menu' and 'done', so the loop
    // behaviour is unchanged — only the number of taps is.
    if (step === 'teacher_done_next' || step === 'action_done_next' || step === 'visit_done_next') {
      const next = String((screenData && screenData.next) || 'done');
      const params = { roster_next: next, visit_next: next };
      if (step === 'teacher_done_next') {
        params.observe_visit_action = 'roster_teacher';
        params.school_ext_id = String((screenData && screenData.school_ext_id) || '');
      } else if (step === 'action_done_next') {
        params.observe_visit_action = 'roster';
        params.school_name = String((screenData && screenData.school_name) || '');
      } else {
        // SUCCESS is shared by cancel/reschedule/done, and the chat-side arm is
        // chosen by THIS value — passing our own would misroute the ack.
        // `done_action`, never `action`: that key is reserved — it collides
        // with the decrypt destructure and arrives as 'data_exchange'.
        params.observe_visit_action = String((screenData && screenData.done_action) || 'done');
        params.teacher_name = String((screenData && screenData.teacher_name) || '');
      }
      return {
        screen: 'SUCCESS',
        data: _success('', '', {
          action: params.observe_visit_action, teacherName: params.teacher_name, params,
        }),
      };
    }

    if (step === 'teacher_action_open') {
      const schoolExtId = String((screenData && screenData.school_ext_id) || '');
      if (!schoolExtId || schoolExtId === 'none') return _refuse('not_my_school');
      const A = _admin();
      const mine = await A.listMySchools(userId).catch(() => []);
      const school = mine.find((x) => x.school_ext_id === schoolExtId);
      if (!school) return _refuse('not_my_school');
      // A NavigationList, so each action is one tap instead of a
      // radio plus Continue — the same shape MENU and the field picker use.
      // The school name is the screen TITLE: Meta refuses any sibling component
      // on a NavigationList screen, so there is nowhere to put a sentence.
      const _act = (id, title, metadata) => ({
        id,
        'main-content': { title, metadata },
        'on-click-action': {
          name: 'data_exchange',
          payload: { step: 'teacher_action_pick', choice: id, school_ext_id: schoolExtId },
        },
      });
      return {
        screen: 'TEACHER_ACTION',
        data: {
          school_ext_id: schoolExtId,
          // The screen TITLE is static ("Manage teachers") — it has to say what
          // the screen is, and the school name would not fit beside it inside
          // the 30-code-point cap. The school rides on each row instead, which
          // has its own metadata line.
          items: [
            // "Add" is also how a teacher is MOVED between schools; saying so
            // is what a coach reported as missing (bd-eydf3, ported from sandbox).
            _act('add', 'Add a teacher', `To ${school.school_name} - moves them if they are elsewhere`),
            _act('edit', 'Edit a teacher', 'Name, level, role or number'),
            _act('remove', 'Remove a teacher', `Takes them off ${school.school_name}`),
          ],
        },
      };
    }

    // The fork. Neither branch writes: both land on a screen that still asks
    // for a number or a name before anything changes.
    if (step === 'teacher_action_pick') {
      // READ `choice`, NEVER `action`. `action` is the reserved
      // Flow request field: the endpoint destructures
      //   const { action, flow_token, screen, data } = decryptedData
      // so a payload key of that name arrives as 'data_exchange', not the
      // coach's pick. Shipping it that way meant every tap on this screen fell
      // through to _refuse('not_found') — "there is nothing to remove" — with
      // no phone screen ever shown. `choice` is the key VISIT_ACTION already
      // uses and proves works.
      const picked = String((screenData && screenData.choice) || '').trim();
      const schoolExtId = String((screenData && screenData.school_ext_id) || '');
      // Re-enter at the step the coach chose. `step` is read off screenData, so
      // rewriting it is the whole handoff — and it keeps the add and remove
      // paths as the single implementation each already had, rather than a
      // second copy that can drift.
      const next = picked === 'remove' ? 'teacher_remove_open'
        : picked === 'add' ? 'teacher_add_open'
          : picked === 'edit' ? 'teacher_edit_open'
            : null;
      if (!next) return _refuse('not_found');
      return handle(userId, 'data_exchange', screen,
        { ...screenData, step: next, school_ext_id: schoolExtId }, flowToken, user, opts);
    }

    if (step === 'teacher_add_open') {
      const schoolExtId = String((screenData && screenData.school_ext_id) || '');
      if (!schoolExtId || schoolExtId === 'none') return _refuse('not_my_school');
      const A = _admin();
      const mine = await A.listMySchools(userId).catch(() => []);
      const school = mine.find((x) => x.school_ext_id === schoolExtId);
      if (!school) return _refuse('not_my_school');
      // Composed HERE, not in the screen. Flow substitutes ${data.x} only when
      // it is the whole property value — a reference inside a sentence is
      // printed literally, which is what put "${data.school_name}" in front of
      // a coach.
      return {
        screen: 'TEACHER_ADD',
        data: {
          school_ext_id: schoolExtId,
          intro: `Adding a teacher to ${school.school_name}.\n\nType their WhatsApp number and we'll look them up before anything changes.`,
        },
      };
    }

    // READS ONLY. The number is all we asked for; the name screen appears only
    // when we do not know this person's name — a new number, or an account on
    // record with no name (T.needsName). It used to be the new number alone,
    // so a nameless account was confirmed as "Name: " and placed nameless.
    if (step === 'teacher_add_lookup') {
      const T = _T();
      const schoolExtId = String((screenData && screenData.school_ext_id) || '');
      const plan = await T.planAdd({
        actorLeaderUserId: userId, schoolExtId, rawPhone: screenData && screenData.phone,
      }).catch(() => ({ outcome: 'failed' }));

      if (['invalid_phone', 'not_my_school', 'is_coach', 'failed'].includes(plan.outcome)) {
        return _refuse(plan.outcome);
      }

      if (plan.outcome === 'new') {
        return {
          screen: 'TEACHER_NAME',
          data: {
            school_ext_id: schoolExtId,
            phone: String(plan.phone || ''),
            intro: `We don't have an account for ${plan.phone}.\n\nWhat is their full name?`,
          },
        };
      }

      if (T.needsName(plan)) {
        return {
          screen: 'TEACHER_NAME',
          data: {
            school_ext_id: schoolExtId,
            phone: String(plan.phone || ''),
            intro: T.blankNameIntro(_flowLang, plan),
          },
        };
      }

      return { screen: 'TEACHER_CONFIRM', data: T.foundAccountScreen(_flowLang, plan, schoolExtId) };
    }

    // The name screen's Continue — a new person, or a nameless account on
    // record: either way the typed name goes to the confirm, which carries it
    // to teacher_add_commit.
    if (step === 'teacher_add_named') {
      const T = _T();
      const schoolExtId = String((screenData && screenData.school_ext_id) || '');
      const name = String((screenData && screenData.name) || '').trim();
      if (!name) return _refuse('name_required');
      const plan = await T.planAdd({
        actorLeaderUserId: userId, schoolExtId, rawPhone: screenData && screenData.phone,
      }).catch(() => ({ outcome: 'failed' }));
      if (plan.outcome !== 'new') {
        // A nameless account on record: confirm with the name she just typed.
        // commitAdd writes it only if the record is still blank.
        if (T.needsName(plan)) {
          return { screen: 'TEACHER_CONFIRM', data: T.foundAccountScreen(_flowLang, { ...plan, name }, schoolExtId) };
        }
        // Someone registered, or named the account, between the two taps — the
        // record wins: fall back to the found path.
        return { screen: 'TEACHER_CONFIRM', data: T.foundAccountScreen(_flowLang, plan, schoolExtId) };
      }
      return { screen: 'TEACHER_CONFIRM', data: T.foundAccountScreen(_flowLang, { ...plan, name }, schoolExtId) };
    }

    if (step === 'teacher_add_commit') {
      const T = _T();
      const res = await T.commitAdd({
        actorLeaderUserId: userId,
        schoolExtId: String((screenData && screenData.school_ext_id) || ''),
        rawPhone: screenData && screenData.phone,
        name: screenData && screenData.name,
      }).catch(() => ({ outcome: 'failed' }));

      if (!res.wrote && res.outcome !== 'already_here') return _refuse(res.outcome || 'failed');
      return _tdone(S_(_flowLang).teacher_added_heading || 'Done', T.addPlanAck(_flowLang, res));
    }

    if (step === 'teacher_remove_open') {
      const A = _admin();
      const schoolExtId = String((screenData && screenData.school_ext_id) || '');
      const mine = await A.listMySchools(userId).catch(() => []);
      const school = mine.find((x) => x.school_ext_id === schoolExtId);
      if (!school) return _refuse('not_my_school');
      // Her people at THIS school, derived — the same list the picker shows.
      const supabase = require('../config/supabase');
      const people = await _P().listPatchViaSupabase(supabase, userId, schoolExtId).catch(() => []);
      const options = people.length
        // displayName, not name. `name` is null for the 83 people on prod who
        // carry none, and _opt turns null into the EMPTY STRING — a blank,
        // unidentifiable row, on the only two screens that built the title this
        // way. The scheduling list has always rendered the label; these did
        // not, which also blocked the rename that would have fixed it.
        ? people.slice(0, A.LIST_CAP).map((p) => _opt(
          // bd-r2uzg1.18.5: 'Principal', else every band — the label the Observe list prints too.
          p.userId, p.displayName || p.name, pickerLabelOf(p), p.phone || ''))
        : [_opt('none', S_(_flowLang).search_no_match, '', '')];
      return {
        screen: 'TEACHER_PICK',
        data: {
          options,
          school_ext_id: schoolExtId,
          intro: `Tick everyone to take off ${school.school_name}.`,
        },
      };
    }

    // ── EDIT ─────────────────────────────────────────────────────────────
    // Same shape as remove: pick the person from the coach's OWN derived list,
    // so she can only ever edit someone she actually holds. Authorisation is
    // the list, not a later check.
    if (step === 'teacher_edit_open') {
      const A = _admin();
      const schoolExtId = String((screenData && screenData.school_ext_id) || '');
      const mine = await A.listMySchools(userId).catch(() => []);
      const school = mine.find((x) => x.school_ext_id === schoolExtId);
      if (!school) return _refuse('not_my_school');
      const supabase = require('../config/supabase');
      const people = await _P().listPatchViaSupabase(supabase, userId, schoolExtId).catch(() => []);
      const options = people.length
        // displayName, not name. `name` is null for the 83 people on prod who
        // carry none, and _opt turns null into the EMPTY STRING — a blank,
        // unidentifiable row, on the only two screens that built the title this
        // way. The scheduling list has always rendered the label; these did
        // not, which also blocked the rename that would have fixed it.
        ? people.slice(0, A.LIST_CAP).map((p) => _opt(
          // bd-r2uzg1.18.5: 'Principal', else every band — the label the Observe list prints too.
          p.userId, p.displayName || p.name, pickerLabelOf(p), p.phone || ''))
        : [_opt('none', S_(_flowLang).search_no_match, '', '')];
      return {
        screen: 'TEACHER_EDIT_PICK',
        data: {
          options,
          school_ext_id: schoolExtId,
          intro: `Pick the person to edit at ${school.school_name}.`,
        },
      };
    }

    // Which field. Named here rather than on the screen so the copy can carry
    // what we already know about the person.
    if (step === 'teacher_edit_field') {
      const schoolExtId = String((screenData && screenData.school_ext_id) || '');
      const pickedUserId = String((screenData && screenData.teacher_ext_id) || '');
      if (!pickedUserId || pickedUserId === 'none') return _refuse('not_found');
      const person = await _editPerson(userId, schoolExtId, pickedUserId);
      if (!person) return _refuse('not_found');

      // A NavigationList, not a radio + Continue: picking the field IS the
      // navigation, so one tap goes where two used to. Same component MENU and
      // OBS_ACTION already use, so the screen reads like the rest of the flow.
      //
      // The subtitle carries the CURRENT value rather than a description of the
      // field. "Level / Primary + Middle" answers "what is it now?" — which is
      // what a coach opened this screen to find out — where "the grades they
      // teach" only restates the title.
      const row = (person.row || {});
      const curLevel = require('../utils/teacher-level').teacherLevelOf(row);
      const curRole = String(row.role || 'teacher').trim().toLowerCase() === 'principal'
        ? 'Principal' : 'Teacher';
      const _row = (id, title, metadata) => ({
        id,
        'main-content': { title, metadata: metadata || '' },
        'on-click-action': {
          name: 'data_exchange',
          payload: {
            step: 'teacher_edit_route',
            field: id,
            school_ext_id: schoolExtId,
            teacher_ext_id: pickedUserId,
          },
        },
      });
      return {
        screen: 'TEACHER_EDIT_FIELD',
        data: {
          school_ext_id: schoolExtId,
          teacher_ext_id: pickedUserId,
          // Meta refuses any sibling component on a NavigationList screen, so
          // the person's name rides in the screen TITLE rather than a TextBody.
          // Every row already shows its current value, so the body text it
          // replaced was only naming who we are editing.
          heading: person.name || 'This teacher',
          items: [
            _row('name', 'Name', person.name || 'Not on record'),
            _row('level', 'Level', curLevel.length ? curLevel.join(' + ') : 'Not on record'),
            _row('role', 'Role', curRole),
            _row('phone', 'Phone number', person.phone || 'Not on record'),
          ],
        },
      };
    }

    // The chosen field opens its own screen. `field` (not `data`) is the payload
    // key on purpose: a key literally named `data` collides with the decrypt
    // destructure and arrives as 'data_exchange', which is what silently broke
    // the remove path once.
    if (step === 'teacher_edit_route') {
      const schoolExtId = String((screenData && screenData.school_ext_id) || '');
      const pickedUserId = String((screenData && screenData.teacher_ext_id) || '');
      const field = String((screenData && screenData.field) || '').trim();
      const person = await _editPerson(userId, schoolExtId, pickedUserId);
      if (!person) return _refuse('not_found');

      if (field === 'name') {
        return {
          screen: 'TEACHER_EDIT_NAME',
          data: {
            school_ext_id: schoolExtId,
            teacher_ext_id: pickedUserId,
            intro: `Currently: ${person.name || '(no name on record)'}.\n\nType the full name.`,
          },
        };
      }
      if (field === 'level') {
        const E = _E();
        const cur = (person.row && require('../utils/teacher-level').teacherLevelOf(person.row)) || [];
        return {
          screen: 'TEACHER_EDIT_LEVEL',
          data: {
            school_ext_id: schoolExtId,
            teacher_ext_id: pickedUserId,
            intro: `${person.name || 'This teacher'} currently teaches ${cur.length ? cur.join(' + ') : 'no level on record'}.\n\nPick every level they teach.`,
            options: [
              _opt('PRIMARY', 'Primary (Grades 1-5)', '', ''),
              _opt('MIDDLE', 'Middle (Grades 6-8)', '', ''),
              _opt('HIGH', 'High (Grades 9-10)', '', ''),
            ],
          },
        };
      }
      if (field === 'role') {
        // Reads as Teacher when the column is NULL, matching role-features.js —
        // a bulk-seeded row must not present as "no role on record" and then
        // report "no change" when the coach picks Teacher.
        const cur = String((person.row && person.row.role) || 'teacher').trim().toLowerCase();
        const isPrincipal = cur === 'principal';
        return {
          screen: 'TEACHER_EDIT_ROLE',
          data: {
            school_ext_id: schoolExtId,
            teacher_ext_id: pickedUserId,
            intro: `${person.name || 'This teacher'} is recorded as a *${isPrincipal ? 'Principal' : 'Teacher'}*.\n\nA Principal can also observe other teachers, and their voice notes are treated as observations rather than their own lesson.`,
            options: [
              _opt('teacher', 'Teacher', 'Teaches their own class', ''),
              _opt('principal', 'Principal', 'Teaches and observes others', ''),
            ],
          },
        };
      }
      if (field === 'phone') {
        return {
          screen: 'TEACHER_EDIT_PHONE',
          data: {
            school_ext_id: schoolExtId,
            teacher_ext_id: pickedUserId,
            intro: `${person.name || 'This teacher'} is on ${person.phone || '(no number)'}.\n\nType their NEW WhatsApp number. We check it before anything moves.`,
          },
        };
      }
      return _refuse('not_found');
    }

    // ── the writes ───────────────────────────────────────────────────────
    // Each one RE-RESOLVES the person rather than trusting the payload: the
    // confirm is a separate round trip and the roster can move between taps.

    if (step === 'teacher_edit_name_commit') {
      const E = _E();
      const schoolExtId = String((screenData && screenData.school_ext_id) || '');
      const pickedUserId = String((screenData && screenData.teacher_ext_id) || '');
      const person = await _editPerson(userId, schoolExtId, pickedUserId);
      if (!person) return _refuse('not_found');

      const plan = E.planNameEdit(person.row || {}, screenData && screenData.name);
      if (!plan.ok) return _refuse('name_required');
      if (plan.unchanged) return _tdone('No change', `${plan.name} already has that name.`);

      const supabase = require('../config/supabase');
      const { error } = await supabase.from('users').update(plan.patch).eq('id', pickedUserId);
      if (error) return _refuse('failed');
      await _editAudit(userId, person, 'edit_name', { to: plan.name });
      return _tdone('Saved', `Their name is now *${plan.name}*.`);
    }

    if (step === 'teacher_edit_level_commit') {
      const E = _E();
      const schoolExtId = String((screenData && screenData.school_ext_id) || '');
      const pickedUserId = String((screenData && screenData.teacher_ext_id) || '');
      const person = await _editPerson(userId, schoolExtId, pickedUserId);
      if (!person) return _refuse('not_found');

      const raw = screenData && screenData.bands;
      const bands = Array.isArray(raw) ? raw : String(raw || '').split(',').filter(Boolean);
      const plan = E.planLevelEdit(person.row || {}, bands);
      if (!plan.ok) {
        // The cooldown is the teacher's protection; say why rather than failing
        // blankly, or the coach retries and thinks the feature is broken.
        if (plan.reason === 'cooldown') {
          return _tdone('Not yet',
            `${person.name || 'This teacher'}'s level was changed recently. It can be changed again in about ${plan.hoursRemaining} hour(s).`);
        }
        return _refuse(plan.reason === 'empty_selection' ? 'name_required' : 'failed');
      }
      if (plan.unchanged) return _tdone('No change', `${person.name || 'They'} already teach ${plan.bands.join(' + ')}.`);

      // applyBandSelection is the ONE writer: it also reconciles
      // teacher_training_assignments, so the programmes follow the bands.
      const { applyBandSelection } = require('../services/training/band-selection.service');
      const res = await applyBandSelection(pickedUserId, plan.bands).catch(() => ({ ok: false }));
      if (!res || !res.ok) {
        if (res && res.reason === 'cooldown') {
          return _tdone('Not yet', res.message || 'That level was changed too recently.');
        }
        return _refuse('failed');
      }
      await _editAudit(userId, person, 'edit_level', { to: plan.bands });
      return _tdone('Saved', `${person.name || 'They'} now teach *${plan.bands.join(' + ')}*.`);
    }

    if (step === 'teacher_edit_role_commit') {
      const E = _E();
      const schoolExtId = String((screenData && screenData.school_ext_id) || '');
      const pickedUserId = String((screenData && screenData.teacher_ext_id) || '');
      const person = await _editPerson(userId, schoolExtId, pickedUserId);
      if (!person) return _refuse('not_found');

      const plan = E.planRoleEdit(person.row || {}, screenData && screenData.role);
      if (!plan.ok) return _refuse(plan.reason === 'invalid_role' ? 'invalid_role' : 'failed');
      if (plan.unchanged) {
        return _tdone('No change',
          `${person.name || 'They'} ${plan.role === 'principal' ? 'is already recorded as a Principal' : 'is already recorded as a Teacher'}.`);
      }

      // bd-dsu5mq: the one role write (teacher-edit-commit.service writeRoleChange), shared with the portal's Edit
      // teacher. It also fills a blank users.region / organization from the school, so a teacher made Principal here
      // gets the Digital Coach's pre-fill like any principal, and logs the coach AND the person changed.
      const { writeRoleChange } = require('../services/observe/teacher-edit-commit.service');
      const wrote = await writeRoleChange({
        actorUserId: userId, targetUserId: pickedUserId, schoolExtId,
        from: (person.row && person.row.role) || null, plan, via: 'observe_flow',
      });
      if (!wrote.ok) return _refuse('failed');
      // from/to both recorded: this write changes what the person MAY DO, so
      // "it used to say teacher" is the fact an unpick would need.
      await _editAudit(userId, person, 'edit_role', {
        from: (person.row && person.row.role) || null, to: plan.role,
      });
      return _tdone('Saved', plan.role === 'principal'
        ? `${person.name || 'They'} are now recorded as a *Principal*, and can observe other teachers.`
        : `${person.name || 'They'} are now recorded as a *Teacher*.`);
    }

    // READS ONLY. Classifies the destination number and tells the coach exactly
    // what will happen before anything moves.
    if (step === 'teacher_edit_phone_check') {
      const E = _E();
      const T = _T();
      const schoolExtId = String((screenData && screenData.school_ext_id) || '');
      const pickedUserId = String((screenData && screenData.teacher_ext_id) || '');
      const person = await _editPerson(userId, schoolExtId, pickedUserId);
      if (!person) return _refuse('not_found');

      const phone = T.normaliseTeacherPhone(screenData && screenData.phone);
      if (!phone) return _refuse('invalid_phone');
      if (person.row && phone === person.row.phone_number) {
        return _tdone('No change', 'That is already their number.');
      }

      const target = await _loadTargetWithHistory(phone);
      const verdict = E.classifyTarget(target);

      if (verdict === E.CASE_TAKEN) {
        // Refuse and record. 36.8% of accounts carry irreplaceable history, so
        // this is a real teacher's record, not an empty slot.
        await _editAudit(userId, person, 'edit_phone_escalated', {
          to_phone: phone, reason: 'destination_has_history',
        });
        // Says nothing about WHY, deliberately. Earlier copy told the coach the
        // number "belongs to someone with their own training records", which
        // leaks another teacher's existence to anyone who types a number. The
        // audit row above carries the real reason for us.
        return _tdone('Please wait while we fix your data',
          'This change will take some time, please check back later.');
      }

      const carried = verdict === E.CASE_SHELL ? (target && target.counts) || {} : {};
      const note = verdict === E.CASE_SHELL
        ? '\n\nThe new number has some recent activity; it will be kept.'
        : '';
      return {
        screen: 'TEACHER_EDIT_PHONE_CONFIRM',
        data: {
          school_ext_id: schoolExtId,
          teacher_ext_id: pickedUserId,
          phone,
          plan: `Moving *${person.name || 'this teacher'}* from ${person.phone || '(no number)'} to ${phone}.`
            + `\n\nTheir training, certificates and visits move with them.${note}`,
        },
      };
    }

    if (step === 'teacher_edit_phone_commit') {
      const E = _E();
      const T = _T();
      const schoolExtId = String((screenData && screenData.school_ext_id) || '');
      const pickedUserId = String((screenData && screenData.teacher_ext_id) || '');
      const person = await _editPerson(userId, schoolExtId, pickedUserId);
      if (!person) return _refuse('not_found');

      const phone = T.normaliseTeacherPhone(screenData && screenData.phone);
      if (!phone) return _refuse('invalid_phone');

      // RE-CLASSIFY. The confirm was a separate round trip; the destination can
      // have acquired history since, and a stale verdict is how two teachers
      // get fused.
      const target = await _loadTargetWithHistory(phone);
      const verdict = E.classifyTarget(target);
      if (verdict === E.CASE_TAKEN) {
        await _editAudit(userId, person, 'edit_phone_escalated', {
          to_phone: phone, reason: 'destination_has_history_at_commit',
        });
        // Same copy as the check path — one consistent message, and neither
        // version hints at who else that number reaches.
        return _tdone('Please wait while we fix your data',
          'This change will take some time, please check back later.');
      }

      const supabase = require('../config/supabase');
      const oldPhone = person.row && person.row.phone_number;

      // Retire the shell FIRST. Its phone must be free before the survivor can
      // take it — phone_number is UNIQUE — and a soft delete keeps it
      // recoverable if the classifier was ever wrong.
      if (verdict === E.CASE_SHELL && target && target.id) {
        const { error: rErr } = await supabase.from('users')
          .update({ ...E.retireMergedPatch(userId), phone_number: `merged:${target.id}` })
          .eq('id', target.id);
        if (rErr) return _refuse('failed');
      }

      const { error } = await supabase.from('users')
        .update({ phone_number: phone }).eq('id', pickedUserId);
      if (error) return _refuse('failed');

      // The roster and any booked visit key on the phone STRING, so they have
      // to follow or she drops out of her coach's picker with no error.
      await supabase.from('observation_schedules')
        .update({ teacher_ext_id: phone }).eq('teacher_ext_id', oldPhone);

      await _editAudit(userId, person, 'edit_phone', {
        from_phone: oldPhone, to_phone: phone, case: verdict,
        retired_user_id: verdict === E.CASE_SHELL && target ? target.id : null,
      });
      // The accounts retired into hers follow her number, in this flow's own words (never throws).
      await require('../services/identity/repoint-retired').repointRetired({ userId: pickedUserId, toPhone: phone },
        (detail) => _editAudit(userId, person, 'edit_phone', detail));
      return _tdone('Moved',
        `*${person.name || 'They'}* are now on ${phone}. Their history moved with them.`);
    }

    // READS ONLY — and where the coach learns a booked visit will go.
    if (step === 'teacher_remove_check') {
      const T = _T();
      const schoolExtId = String((screenData && screenData.school_ext_id) || '');
      const picked = _pickIds(screenData);
      if (!picked.length) return _refuse('not_found');
      const supabase = require('../config/supabase');
      const people = await _P().listPatchViaSupabase(supabase, userId, schoolExtId).catch(() => []);
      // Her order, not the payload's, so the confirm list reads the same way
      // the picker did.
      const chosen = people.filter((p) => picked.includes(p.userId));
      if (!chosen.length) return _refuse('not_found');
      return {
        screen: 'TEACHER_REMOVE_CONFIRM',
        data: {
          // displayName, not name. `name` is null for the 83 people on prod who
          // carry none, and this screen then confirmed the removal of "that
          // teacher" — the picker row she tapped was legible and the screen
          // agreeing to it was not.
          plan: T.removalPlanAck(_flowLang, {
            names: chosen.map((p) => p.displayName || p.name),
            schoolName: chosen[0].schoolName,
          }),
          school_ext_id: schoolExtId,
          teacher_ext_id: chosen.map((p) => p.userId).join(','),
        },
      };
    }

    if (step === 'teacher_remove_commit') {
      const T = _T();
      const schoolExtId = String((screenData && screenData.school_ext_id) || '');
      const picked = _pickIds(screenData);
      if (!picked.length) return _refuse('not_found');

      // The display names are resolved BEFORE the write: afterwards these
      // people are off the school, so her patch no longer returns them and the
      // done screen would have nobody to name.
      const supabase = require('../config/supabase');
      const before = await _P().listPatchViaSupabase(supabase, userId, schoolExtId).catch(() => []);
      const labelOf = new Map(before.map((p) => [p.userId, p.displayName || p.name]));

      const res = await T.commitRemovals({
        actorLeaderUserId: userId,
        schoolExtId,
        userIds: picked,
        reason: (screenData && screenData.reason) || null,
      }).catch(() => ({ ok: false }));
      if (!res.ok) return _refuse(res.reason || 'failed');

      return _tdone(
        S_(_flowLang).teacher_removed_heading || 'Removed',
        T.removedTeachersAck(_flowLang, {
          names: res.removed.map((p) => labelOf.get(p.userId)
            || _P().displayNameOf({ name: p.name, phone: p.phone })),
          schoolName: res.schoolName,
          visitsCancelled: res.visitsCancelled,
          skippedCount: (res.skipped || []).length,
        }),
      );
    }

    if (step === 'teacher_cancel') {
      return _tdone(S_(_flowLang).teacher_cancelled_heading || 'No changes', _T().refusalBody(_flowLang, 'cancelled'));
    }

    if (step === 'to_picker') {
      // A principal never books a visit. "Pick date & time" on a Flow published before this change starts
      // the observation instead (BRIEF_SCHEDULE may route to BRIEF in every published version).
      if (await _observesAtOnce(userId, user)) {
        return briefScreen(userId, { teacher_ext_id: screenData && screenData.teacher_ext_id,
          school_ext_id: screenData && screenData.school_ext_id }, 'BRIEF');
      }
      return pickerScreen(userId, screenData);
    }
    if (step === 'save_schedule') return saveScheduleStep(userId, screenData);
    if (step === 'done') return successDone(flowToken || userId, screenData, _flowLang);

    if (step === 'school') {
      // v2 Dropdown Footer sends `picked`; the legacy NavigationList tap (and
      // its pagination rows) send school_ext_id (+page). Shape-discriminated
      // so BOTH Flow versions work against this code (the deploy-order rule).
      if (screenData && screenData.picked != null) return teachersScreenV2(userId, screenData.picked);
      return teachersScreen(userId, screenData.school_ext_id, screenData.page || 0);
    }
    if (step === 'teacher') {
      if (screenData && screenData.picked != null) {
        // A cross-school search returns no school_ext_id, so resolve it from the
        // teacher herself rather than sending the brief an empty school.
        let schoolExtId = screenData.school_ext_id;
        if (!schoolExtId) schoolExtId = await schoolOfTeacher(userId, screenData.picked);
        // A principal goes straight to "Start observation" (BRIEF), no date picker. Only when the Flow
        // says it can route there (at_once, sent by the teacher pickers of the Flow published with this change): an
        // older Flow keeps the brief it can route to, whose "Record the lesson now" link also starts at once.
        const atOnce = String(screenData.at_once || '') === '1' && await _observesAtOnce(userId, user);
        return briefScreen(userId, { teacher_ext_id: screenData.picked, school_ext_id: schoolExtId },
          atOnce ? 'BRIEF' : 'BRIEF_SCHEDULE');
      }
      return briefScreen(userId, screenData, 'BRIEF');
    }
    if (step === 'start') return bindAndStart(userId, screenData, user, { observe2: String(flowToken || '').endsWith(':observe2-visit') });
    if (step === 'back') {
      const { schoolExtId, page } = await rememberedPick(userId, screenData);
      return teachersScreen(userId, schoolExtId, page);
    }
    if (!step || screen === 'SELECT_SCHOOL') return v2 ? schoolsScreenV2(userId) : schoolsScreen(userId);
  }

  logToFile('observe-visit: unknown action/step', { action, step, screen });
  return v2 ? menuScreen(userId) : schoolsScreen(userId);
}

// The coach whose id is the flow token is the actor for every write this handler
// makes — Manage Teachers' users rows included — so record_history names a person
// rather than the connection role (bd-a21ks). Wrapped at the boundary; nothing
// inside changes signature.
const { runAsActor: _runAsActor } = require('../utils/actor-context');

module.exports = {
  handle: (userId, ...rest) => _runAsActor(userId, () => handle(userId, ...rest)),
  // bd-88krt — pure decisions, unit-tested
  filterTeachersByTerm,
  schoolOfTeacher,
  visitActionTarget,
  visitSummary,
  TEACHER_MATCH_CAP,
  writeRosterAudit,
  ROSTER_AUDIT_ACTIONS,
  // exported for tests / reuse:
  schoolItem,
  teacherItem,
  schoolsScreen,
  teachersScreen,
  briefScreen,
  bindAndStart,
  menuScreen,
  debriefsScreen,
  scheduleScreen,
  schoolsScreenV2,
  teachersScreenV2,
  pickerScreen,
  PAGE_SIZE,
};
