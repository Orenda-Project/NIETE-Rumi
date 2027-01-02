/**
 * FEAT-053 bd-21/bd-22 — guided debrief for leader observations.
 *
 * bd-21 (this slice): entry points — the Debrief sasa / Baadaye choice after
 * form submission, and the pending-debrief interactive list on /observe
 * re-trigger (quiz-list pattern, bd-1246 lesson: every list row id MUST have
 * a dispatch branch in whatsapp-bot.js or taps die at "Unknown list item ID").
 *
 * bd-22 adds startDebrief (guide builder + delivery). Design + research base:
 * Reports/Active/School Leader Feature - Jul 2026/Observe Build/DEBRIEF_GUIDE_DESIGN.md
 *
 * A session is debrief-able only after the observer submitted the form
 * (status 'observer_review_complete') — before that there is no v2 to build
 * the guide from. debrief_status: 'pending' → 'done' (bd-28); 'skipped' has
 * no writer in v1 (pendings persist, list shows newest 9).
 */

const WhatsAppService = require('../whatsapp.service');
const supabase = require('../../config/supabase');
const { observeStrings, observeLang } = require('./observe-strings');
const { isTerminalStatus } = require('../coaching/session-terminal');
const { languageFor } = require('./observe-language');
const { coachOf } = require('./observe-people');
const { logToFile } = require('../../utils/logger');
const ObserveState = require('./observe-state.service');
const GPT5MiniService = require('../gpt5-mini.service');
const { detectRegion } = require('../../utils/region');
const { isUptakeLoopEnabled } = require('../../config/uptake-loop-flags');
const { mergeWithinCap, FIELD_CAPS } = require('../../utils/merge-within-cap');
const {
  buildGuidePrompt,
  validateGuide,
  renderGuideMessage,
  buildFallbackGuide,
  groundMomentTime,
  plainCodeNames,
  normaliseMomentAnswer,
} = require('./observe-debrief-guide');

// The button ids and the Debrief now / Later choice live in a pure module (bd-31ziu8), re-exported below unchanged.
const { BUTTON_NOW_PREFIX, BUTTON_LATER_PREFIX, buildDebriefChoiceButtons } = require('./observe-debrief-buttons');
const LIST_ROW_PREFIX = 'observe_debrief_';
const LIST_NEW_ID = 'observe_new';
const MAX_PENDING_ROWS = 9; // + the new-observation sentinel = 10 (WhatsApp cap)

/**
 * Parse a button_reply id. Returns {action:'now'|'later', sessionId} or null.
 */
function parseDebriefButtonId(buttonId) {
  if (!buttonId || typeof buttonId !== 'string') return null;
  if (buttonId.startsWith(BUTTON_NOW_PREFIX)) {
    return { action: 'now', sessionId: buttonId.slice(BUTTON_NOW_PREFIX.length) };
  }
  if (buttonId.startsWith(BUTTON_LATER_PREFIX)) {
    return { action: 'later', sessionId: buttonId.slice(BUTTON_LATER_PREFIX.length) };
  }
  return null;
}

/**
 * Parse a list_reply id. Returns {action:'debrief', sessionId} | {action:'new'} | null.
 * Button ids share the observe_debrief_ prefix — they are NOT list rows, so
 * reject them explicitly (prefix-overlap guard).
 */
function parseDebriefListReplyId(listId) {
  if (!listId || typeof listId !== 'string') return null;
  if (listId === LIST_NEW_ID) return { action: 'new' };
  if (parseDebriefButtonId(listId)) return null;
  if (listId.startsWith(LIST_ROW_PREFIX)) {
    return { action: 'debrief', sessionId: listId.slice(LIST_ROW_PREFIX.length) };
  }
  return null;
}

/**
 * The coach submitted the FICO form: say it is saved, and offer the debrief —
 * as ONE buttons message, the acknowledgement on top of the question.
 *
 * These used to be two messages back to back (a text, then the buttons), read
 * together, with nothing decided between them. Kept apart only when the joined
 * body would overrun WhatsApp's 1,024 code points. If the buttons are refused,
 * the coach still hears the form was saved — the /observe list carries the
 * pending debrief as its durable way back in.
 *
 * @param {string} from       the coach's number
 * @param {string|null} sessionId
 * @param {object} S          observeStrings in the coach's language
 */
async function acknowledgeFormSubmitted(from, sessionId, S) {
  if (!sessionId) {
    await WhatsAppService.sendMessage(from, S.submitted_ack);
    return;
  }
  const choice = buildDebriefChoiceButtons(sessionId, S);
  const merged = mergeWithinCap([S.submitted_ack, choice.body], FIELD_CAPS.body);
  if (!merged) {
    await WhatsAppService.sendMessage(from, S.submitted_ack);
    await WhatsAppService.sendInteractiveButtons(from, choice);
    return;
  }
  const sent = await WhatsAppService.sendInteractiveButtons(from, { ...choice, body: merged });
  if (sent === false) {
    logToFile('⚠️ observe: saved+debrief buttons refused — sending the saved line alone', { sessionId }, 'warn');
    await WhatsAppService.sendMessage(from, S.submitted_ack);
  }
}

/**
 * Sessions awaiting a debrief for this observer, newest first, capped at 9.
 * Backed by the partial index idx_coaching_sessions_observer_pending.
 */
async function listPendingDebriefs(observerUserId, opts = {}) {
  // bd-43474: MAX_PENDING_ROWS is a WhatsApp interactive-list limit (9 + the
  // sentinel = 10). The Flow's NavigationList holds 20, so it passes its own
  // window rather than inheriting a constraint that does not apply to it.
  const limit = opts.limit == null ? MAX_PENDING_ROWS : opts.limit;
  const offset = opts.offset || 0;
  const { data, error } = await supabase
    .from('coaching_sessions')
    .select('id, created_at, user_id, observer_user_id, analysis_data')
    .eq('observer_user_id', observerUserId)
    .eq('observation_type', 'leader_observation')
    .eq('debrief_status', 'pending')
    .eq('status', 'observer_review_complete')
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);
  if (error) throw new Error(`listPendingDebriefs failed: ${error.message}`);
  return _withObservedTeacher(data || []);
}

/**
 * bd-2669: attach the observed teacher from the linked observation_schedules
 * row (session_id — stamped by markDone for a scheduled visit, or by
 * observe-who for one recorded ad-hoc). A failure here only costs the name, so
 * it degrades to the rows as they were rather than breaking the list.
 */
async function _withObservedTeacher(rows) {
  if (!rows.length) return rows;
  let named = rows;
  try {
    const { data } = await supabase
      .from('observation_schedules')
      .select('session_id, teacher_name, school_name')
      .in('session_id', rows.map((r) => r.id));
    const bySession = new Map();
    for (const s of (data || [])) {
      if (s.session_id && !bySession.has(s.session_id)) bySession.set(s.session_id, s);
    }
    if (bySession.size) {
      named = rows.map((r) => {
        const s = bySession.get(r.id);
        return s ? { ...r, teacher_name: s.teacher_name, school_name: s.school_name } : r;
      });
    }
  } catch (_) {
    named = rows;
  }
  return _withUsersName(named);
}

/**
 * Second source for the rows the schedule join missed.
 *
 * The schedule row is stamped only for a scheduled visit or one an ad-hoc
 * "who did you observe?" answer attached, and the delivery blob's name is
 * written only when a report is SENT — so at the pending stage a row with no
 * schedule had nothing at all and rendered as the literal 'Observation'.
 * Measured on prod, 15 Sep 2026, over 163 stage-B rows: 80 of them (49%) had
 * no name, 53 of those were bound to a teacher, and 52 of the 53 were
 * resolvable from that teacher's own users row. Reach 50% -> 82%.
 *
 * BOUND ONLY: user_id is the observed teacher when the coach picked her, and
 * the observer when she did not, so a self-owned row is skipped rather than
 * labelled with the coach's own name. The 27 unbound rows stay nameless — no
 * read can name them; that needs the capture-time question answered.
 *
 * The label comes from the patch resolver's displayNameOf, which degrades to
 * the role plus the LAST FOUR digits. The generic person-name helper falls back
 * to a whole phone number, and `name` is read ALOUD on a voice call, so digits
 * must never reach that field. `registration_pending_name` is a boolean flag on
 * every users row and is never a name.
 *
 * ONE batched read for the whole list, never one per row, and read-only:
 * nothing is written. A failure costs the name, not the list.
 */
async function _withUsersName(rows) {
  const needed = [...new Set(rows
    .filter((r) => !r.teacher_name && r.user_id && r.user_id !== r.observer_user_id)
    .map((r) => r.user_id))];
  if (!needed.length) return rows;
  try {
    const { displayNameOf } = require('./patch-resolver.service');
    const { data } = await supabase
      .from('users')
      .select('id, name, phone_number, role')
      .in('id', needed);
    if (!data || !data.length) return rows;
    const byId = new Map(data.map((u) => [u.id, u]));
    return rows.map((r) => {
      if (r.teacher_name || !byId.has(r.user_id)) return r;
      const label = displayNameOf(byId.get(r.user_id));
      return label ? { ...r, teacher_name: label } : r;
    });
  } catch (_) {
    return rows;
  }
}

/**
 * bd-24: sessions whose debrief is DONE but whose combined report has not
 * reached the teacher — the durable re-entry point for "Baadaye" on the send
 * offer. Row cap shared with the debrief rows in buildPendingListPayload.
 */
async function listUnsentReports(observerUserId, opts = {}) {
  const limit = opts.limit == null ? MAX_PENDING_ROWS : opts.limit;
  const offset = opts.offset || 0;
  const { data, error } = await supabase
    .from('coaching_sessions')
    .select('id, created_at, user_id, observer_user_id, analysis_data')
    .eq('observer_user_id', observerUserId)
    .eq('observation_type', 'leader_observation')
    .eq('debrief_status', 'done')
    .eq('status', 'observer_review_complete')
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);
  if (error) throw new Error(`listUnsentReports failed: ${error.message}`);
  // bd-1ezak: awaiting_teacher_tap counted as DONE, so a report waiting on the
  // teacher's tap VANISHED from Send-reports. includeAwaitingTap surfaces those
  // rows (annotated below); the default keeps historical chat-list semantics.
  const DONE = opts.includeAwaitingTap
    ? ['sent', 'operator_review']
    : ['sent', 'awaiting_teacher_tap', 'operator_review'];
  const dOf = (r) => (r.analysis_data && r.analysis_data.teacher_delivery) || {};
  const open = (data || [])
    .filter((r) => !DONE.includes(dOf(r).status))
    .map((r) => ({ ...r, delivery_status: dOf(r).status || null, template_sent_at: dOf(r).template_sent_at || null }));
  // bd-bos31: these rows never got the schedule join, so every one of them
  // rendered as the literal "Observation". The pending list has had it since
  // bd-2669; this one was simply missed.
  return _withObservedTeacher(open);
}

// bd-1ezak — the live status line a Send-reports row carries (Flow metadata is
// plain English by convention on these screens, same as 'debrief pending').
const _META_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function sendReportRowMeta(sess) {
  const d = (sess && sess.analysis_data && sess.analysis_data.teacher_delivery) || {};
  const status = (sess && sess.delivery_status) || d.status || null;
  if (status === 'awaiting_teacher_tap') {
    const ts = (sess && sess.template_sent_at) || d.template_sent_at;
    const when = ts ? new Date(ts) : null;
    const day = when && !Number.isNaN(when.getTime())
      ? ` ${when.getUTCDate()} ${_META_MONTHS[when.getUTCMonth()]}` : '';
    return `invite sent${day} - waiting for teacher's tap`;
  }
  if (status === 'send_failed') return 'send failed - tap to retry';
  return 'report not sent yet';
}

/**
 * bd-tju8f — stage A of the coach's worklist: observations not yet at the FICO
 * form. Everything here is RESUMABLE (audio + transcript live on the row); the
 * `resume` field says which step a tap re-enters:
 *   gate  → re-send the photo/LP prompt (with its normal skip path)
 *   form  → re-send the FICO form Flow (awaiting_observer_review)
 *   retry → re-queue analysis (failed, or silently stuck mid-pipeline), bounded
 *   wait  → fresh pipeline still working — informational row, no action
 */
const STAGE_A_STATUSES = ['confirmed', 'transcribing', 'analyzing', 'analysis_started',
  'analysis_complete', 'awaiting_photo', 'awaiting_classroom_photo', 'awaiting_lesson_plan',
  'awaiting_observer_review', 'failed',
  // /observe2: waiting for the coach at its own step (the check, or the form still to seal). When that
  // message never reached the coach, this list is the only way back to the visit (5 Oct 2026).
  // observe2_moments: Rumi is reading the recording. A recording held for its form (record first) is
  // in the list from the moment it is saved, so its form can be filled meanwhile.
  'observe2_moments', 'observe2_ready', 'observe2_checking',
  // bd-pni007: an FDE (obs612) visit whose recording is in and whose FDE form the coach has not submitted yet.
  'obs612_form'];

function resumeKindFor(status, updatedAt, nowMs = Date.now()) {
  if (status === 'obs612_form') return 'obs612_form';
  if (String(status || '').startsWith('observe2_')) return 'observe2';
  if (['awaiting_photo', 'awaiting_classroom_photo', 'awaiting_lesson_plan'].includes(status)) return 'gate';
  if (status === 'awaiting_observer_review') return 'form';
  if (status === 'failed') return 'retry';
  const ageMin = (nowMs - Date.parse(updatedAt || 0)) / 60000;
  return ageMin > 30 ? 'retry' : 'wait';   // a 30-min-silent pipeline is stuck, not working
}

async function listUnfinished(observerUserId, opts = {}) {
  const limit = opts.limit == null ? MAX_PENDING_ROWS : opts.limit;
  const { data, error } = await supabase
    .from('coaching_sessions')
    .select('id, status, created_at, updated_at, user_id, observer_user_id, analysis_data')
    .eq('observer_user_id', observerUserId)
    .eq('observation_type', 'leader_observation')
    .eq('debrief_status', 'pending')
    .in('status', STAGE_A_STATUSES)
    .order('created_at', { ascending: false })
    .range(0, limit - 1);
  if (error) throw new Error(`listUnfinished failed: ${error.message}`);
  const rows = await _withObservedTeacher(data || []);
  const unsealed = await _unsealedObserve2Forms(rows.map((r) => r.id));
  return rows.map((r) => {
    const resume = resumeKindFor(r.status, r.updated_at);
    // An /observe2 recording whose form is still to fill (a recording that came first, held or sent
    // before the seal) says so, whether Rumi is still reading it or done. A stuck pipeline keeps retry.
    const fill = unsealed.has(r.id) && (resume === 'observe2' || resume === 'wait');
    return { ...r, resume: fill ? 'observe2_form' : resume };
  });
}

/** Session ids, of those given, linked to an /observe2 form not sealed yet. A failed read costs the row text, not the list. */
async function _unsealedObserve2Forms(sessionIds) {
  try {
    const got = await require('./observe2/field-form.store').formsForSessions(sessionIds);
    if (!got.ok) return new Set();
    return new Set(got.forms.filter((f) => !f.sealed_at).map((f) => f.coaching_session_id));
  } catch (err) {
    logToFile('❌ observe worklist: /observe2 forms not read (rows keep their generic text)', { error: err.message }, 'error');
    return new Set();
  }
}

/** Total rows waiting for this coach — drives the "show more" decision. */
async function countPending(observerUserId) {
  const [p, u] = await Promise.all([
    listPendingDebriefs(observerUserId, { limit: 1000 }).catch(() => []),
    listUnsentReports(observerUserId, { limit: 1000 }).catch(() => []),
  ]);
  return p.length + u.length;
}

// bd-2216: the deployment's own timezone, not a hardcoded one. This row is how
// a coach identifies WHICH observation to pick, so a wrong clock time makes the
// list ambiguous — ICT coaches were seeing East Africa Time, two hours behind
// their own. Config-driven per this codebase's region philosophy: an explicit
// DISPLAY_TIMEZONE wins, else the deployment region's zone, else UTC.
const REGION_TIMEZONES = {
  niete: 'Asia/Karachi',
  punjab: 'Asia/Karachi',
  pakistan: 'Asia/Karachi',
  tanzania: 'Africa/Dar_es_Salaam',
  kenya: 'Africa/Nairobi',
  yemen: 'Asia/Aden',
  palestine: 'Asia/Hebron',
};

function _displayTimeZone() {
  if (process.env.DISPLAY_TIMEZONE) return process.env.DISPLAY_TIMEZONE;
  return REGION_TIMEZONES[detectRegion()] || 'UTC';
}

// "12 Jul, 09:46" in the deployment's timezone — fits the 24-char title cap.
function _rowTitle(createdAt) {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
      timeZone: _displayTimeZone(),
    }).format(new Date(createdAt));
  } catch (_) {
    return String(createdAt).slice(0, 16);
  }
}

// Score-free row context: the focus-area headline if the analysis has one.
// (focus_area_sw.indicator is an ID like "C3.7" — title_sw is the human text.)
function _rowDescription(analysisData, S) {
  const focus =
    (analysisData && (analysisData.focus_area_sw || analysisData.focus_area)) || {};
  const label = focus.title_sw || focus.title || focus.indicator;
  return (label || S.list_row_default_desc).slice(0, 72);
}

/**
 * Interactive-list payload for sendInteractiveMessage: one row per pending
 * debrief + the "start a new observation" sentinel. Max 10 rows total.
 */
function buildPendingListPayload(pendings, S, unsentReports = [], unfinished = []) {
  // bd-2669: lead with WHO, not when. A coach with two pending debriefs could
  // not tell them apart from a date and a focus-area line (Aleeha R28, Riffat
  // R29). The name comes from the linked observation_schedules row; legacy
  // rows that never recorded a teacher keep the old date-led shape.
  const debriefRows = pendings.map((p) => {
    const name = p.teacher_name;
    const when = _rowTitle(p.created_at);
    const desc = name
      ? [when, p.school_name].filter(Boolean).join(' · ')
      : _rowDescription(p.analysis_data, S);
    return {
      id: `${LIST_ROW_PREFIX}${p.id}`,
      title: `📋 ${name || when}`.slice(0, 24),
      description: String(desc).slice(0, 72),
    };
  });
  // bd-24: debrief-done sessions whose report hasn't reached the teacher yet
  const sendRows = unsentReports.map((r) => {
    const d = (r.analysis_data && r.analysis_data.teacher_delivery) || {};
    return {
      id: `observe_send_${r.id}`,
      title: `📨 ${_rowTitle(r.created_at)}`.slice(0, 24),
      description: (d.teacher_name
        ? `${S.list_send_desc_prefix} ${d.teacher_name}`
        : S.list_send_default_desc).slice(0, 72),
    };
  });
  // bd-tju8f: three labelled stage sections inside the WhatsApp 10-row cap.
  // Priority when over budget: stage A (the previously-INVISIBLE backlog this
  // exists for) → debriefs → sends; the new-observation sentinel always ships.
  const unfinishedRows = (unfinished || []).map((u) => ({
    id: `observe_resume_${u.id}`,
    title: `📝 ${u.teacher_name || _rowTitle(u.created_at)}`.slice(0, 24),
    description: String(S[`resume_desc_${u.resume}`] || S.resume_desc_gate || '').slice(0, 72),
  }));
  const budget = MAX_PENDING_ROWS;   // 9 + the sentinel = 10 (WhatsApp cap)
  const a = unfinishedRows.slice(0, budget);
  const b = debriefRows.slice(0, Math.max(0, budget - a.length));
  const c = sendRows.slice(0, Math.max(0, budget - a.length - b.length));
  const sections = [];
  if (a.length) sections.push({ title: String(S.section_stage_a || S.list_section_title).slice(0, 24), rows: a });
  if (b.length) sections.push({ title: String(a.length ? (S.section_stage_b || S.list_section_title) : S.list_section_title).slice(0, 24), rows: b });
  if (c.length) sections.push({ title: String((a.length || S.section_stage_c) ? (S.section_stage_c || S.list_section_title) : S.list_section_title).slice(0, 24), rows: c });
  sections.push({
    title: String(S.list_section_new || S.list_section_title).slice(0, 24),
    rows: [{
      id: LIST_NEW_ID,
      title: S.list_new_observation.slice(0, 24),
      description: S.list_new_observation_desc.slice(0, 72),
    }],
  });
  return {
    body: S.list_body,
    action: { button: S.list_button, sections },
  };
}

/**
 * "Baadaye" — acknowledge and leave debrief_status 'pending' so the session
 * resurfaces in the /observe list. A stale tap on an already-done debrief
 * gets the already-done ack instead of a pointer to a list entry that no
 * longer exists (review fix).
 */
async function handleDebriefLater(sessionId, from, user) {
  const lang = observeLang(user);
  const S = observeStrings(lang);
  try {
    const { data: row } = await supabase
      .from('coaching_sessions')
      .select('debrief_status')
      .eq('id', sessionId)
      .single();
    if (row && row.debrief_status && row.debrief_status !== 'pending') {
      await WhatsAppService.sendMessage(from, S.debrief_already_done);
      return;
    }
  } catch (_) { /* staleness check is best-effort */ }
  logToFile('🗓 observe debrief deferred', { sessionId, phoneNumber: from });
  await WhatsAppService.sendMessage(from, S.debrief_later_ack);
}

/**
 * Called from the observe_mewaka nfm branch after a form submission.
 * Clears the observer's capture/form state — but NEVER a live
 * awaiting_debrief_audio armed for a DIFFERENT session (review fix: the FO
 * may be mid-debrief for observation A when form B's submission lands;
 * wiping the state would misroute the debrief recording).
 */
async function clearStateAfterSubmit(observerId, submittedSessionId) {
  const state = await ObserveState.getState(observerId);
  if (
    state && state.state === 'awaiting_debrief_audio'
    && state.sessionId && state.sessionId !== submittedSessionId
  ) {
    logToFile('🔭 observe: form submitted while mid-debrief for another session — state left armed', {
      submittedSessionId, debriefSessionId: state.sessionId,
    });
    return false;
  }
  await ObserveState.clearState(observerId);
  return true;
}

/**
 * Arm awaiting_debrief_audio for a session — but NEVER over a live debrief
 * recording armed for a DIFFERENT session (same invariant as
 * clearStateAfterSubmit / onAnalysisReady). Used by startDebrief and the
 * worker's too-short re-arm, which can otherwise race a concurrent debrief.
 */
async function armDebriefAudio(observerId, sessionId, guideSnapshot) {
  const state = await ObserveState.getState(observerId);
  if (
    state && state.state === 'awaiting_debrief_audio'
    && state.sessionId && state.sessionId !== sessionId
  ) {
    logToFile('🔭 observe: refused to arm debrief audio over a live debrief for another session', {
      wantSession: sessionId, liveSession: state.sessionId,
    });
    return false;
  }
  await ObserveState.setState(observerId, 'awaiting_debrief_audio', {
    sessionId, guide_snapshot: guideSnapshot || null,
  });
  return true;
}

// NOTE (D28): cross-session closure ("Mara ya mwisho ulisema utajaribu…")
// is deliberately NOT built here. Observations are not linked to a teacher
// until P3 (D5) — seeding the guide from the observer's previous session
// would attribute another TEACHER's commitment to this one. Ships with P3.

/**
 * bd-22 — "Debrief sasa" (button or pending-list pick): build the 6-step
 * guide from the observer's OWN edited analysis (v2), deliver it as ONE
 * text message + the recording instruction, and arm awaiting_debrief_audio.
 *
 * Guide build: single LLM attempt → programmatic gates (validateGuide) →
 * deterministic fallback on ANY failure. The FO standing next to the teacher
 * always gets a guide.
 */
/**
 * The debrief guide and "When you're with the teacher: open the voice recorder…"
 * as ONE text — the instruction is the guide's last paragraph, which is also
 * exactly where it sat as a second bubble. A guide is budgeted to 2,200 code
 * points, so the pair fits WhatsApp's 4,096 with room to spare; a stored snapshot
 * that somehow does not (it is not re-validated on a re-send) keeps the two
 * messages. No guide at all: the instruction alone, as before.
 */
async function _sendGuideWithInstruction(from, guideText, S, lpCheckText = '') {
  // The lesson plan check (HITL switch) is the notes' last section: its own message after the notes, then the instruction.
  if (lpCheckText) {
    if (guideText) await WhatsAppService.sendMessage(from, guideText);
    guideText = lpCheckText;
  }
  const merged = guideText
    ? mergeWithinCap([guideText, S.debrief_record_instruction], FIELD_CAPS.text)
    : null;
  if (merged) {
    await WhatsAppService.sendMessage(from, merged);
    return;
  }
  if (guideText) await WhatsAppService.sendMessage(from, guideText);
  await WhatsAppService.sendMessage(from, S.debrief_record_instruction);
}

/**
 * The debrief guide for one observation: the coach's OWN edited analysis (v2)
 * and, with the uptake loop on, the record from before this visit. Single LLM
 * attempt → programmatic gates (validateGuide) → deterministic fallback on ANY
 * failure, so a coach always gets a guide. Shared by startDebrief (WhatsApp)
 * and the portal (bd-5rz1v.6), which persists it as guide_snapshot.
 *
 * @param {object} session  coaching_sessions row (select '*')
 * @param {string} lang     the coach's language
 * @returns {Promise<object>} the guide
 */
async function buildDebriefGuide(session, lang) {
  const S = observeStrings(lang);
  const sessionId = session.id;
  const v2 = session.analysis_data || {};

  // Queue #444 (bd-edo026): a teacher on the skill-focus switch (app_settings sd_focus, user keys only) gets the targeted
  // notes: one skill, its own prompt. Everyone else, an FDE visit, another coach language or any failure here goes on to
  // the notes below, unchanged.
  // Queue #491 (TDE v2 part 3): the focus is the one the VISIT started on (visitFocus: a focus the engine moved since is not followed),
  // and, only for a teacher on app_settings tde_debrief_pack, the engine's context pack is computed. `notesContext` is its coach view
  // (skill names, trend words, dates, last promises: never a band number) and is handed to the notes builder ONLY when the switch's
  // `notes` is on. The prompt text is the operator's and unchanged: the builders do not read it yet. Anyone else: nothing happens here.
  let notesContext = null;
  try {
    const DebriefPack = require('../teacher-development/debrief-pack');
    const isObs = require('../coaching/frameworks/own-rubric').isObs612Scored(v2);
    const sdFocus = !isObs ? await DebriefPack.visitFocus(session) : null;
    const packed = !isObs ? await DebriefPack.packFor(session, { focus: sdFocus }) : null;
    notesContext = packed && packed.notes ? packed.view : null;
    if (sdFocus) {
      const focusGuide = await require('./focus-debrief').buildFocusGuide(session, lang, sdFocus, notesContext ? { context: notesContext } : undefined);
      if (focusGuide) {
        const LpCheckFocus = require('./lp-check');
        return LpCheckFocus.attachLpCheck(focusGuide, session, lang, { lpCheck: LpCheckFocus.lpCheckFor(session, lang) });
      }
    }
  } catch (focusErr) {
    logToFile('⚠️ observe debrief: focus notes failed — using the normal notes', { sessionId, error: focusErr.message });
  }

  // /observe2: the brief the coach's check produced is this visit's guide, as written (no model call).
  // The portal reads intro; WhatsApp sends text (renderGuideMessage).
  const brief = v2.observe2 && typeof v2.observe2.brief === 'string' ? v2.observe2.brief : '';
  if (brief) return { kind: 'observe2_brief', text: brief, intro: brief, sections: {}, outro: '' };

  // bd-pni007: an FDE (obs612) visit's guide is the coach's own "For the talk with the teacher" (obs612/summary.js), as
  // written: no model call, and never the FICO guide (its prompt reads FICO domains an FDE visit does not have).
  // Queue #184: a FICO 6-12 visit the Digital Coach pre-filled gets v6's notes (below, from the observer's record).
  const ficoSDc = require('./obs612/fico-s-dc').isDcVisit(session) && v2.obs612 && v2.obs612.tool === 'ficos';
  if (!ficoSDc && require('../coaching/frameworks/own-rubric').isObs612Scored(v2)) {
    const { buildTalkGuide, buildCoachSummary } = require('./obs612/summary');
    const talk = buildTalkGuide(v2, { lang }) || buildCoachSummary(v2, { lang });
    if (talk) return { kind: 'obs612_talk', text: talk, intro: talk, sections: {}, outro: '' };
    return buildFallbackGuide({}, { language: lang });
  }

  // Feedback-uptake loop (flag-gated): the record from BEFORE this visit (what
  // the AI coach asked, which attempt) plus THIS visit's verdict on it (written
  // into this session's own record at form submit). previousFocus had no
  // caller before this — the guide could never close the loop across sessions.
  let previousFocus = null;
  if (isUptakeLoopEnabled()) {
    try {
      const { loadPriorAction } = require('../coaching/coaching-trend.service');
      const prior = await loadPriorAction(session.user_id, { excludeSessionId: sessionId });
      const own = (session.prioritized_action && typeof session.prioritized_action === 'object') ? session.prioritized_action : {};
      if (prior && prior.target) {
        previousFocus = {
          title: prior.target.name || prior.target.indicator,
          try_this_tomorrow: prior.action || '',
          attempt: Number(prior.attempt) || 1,
          status: (own.uptake && own.uptake.status) || null,
          hand_over: !!(own.hand_over || prior.hand_over),
          instrument: prior.instrument || 'self',
        };
      }
    } catch (loopErr) {
      logToFile('[uptake-loop] debrief previousFocus failed (non-fatal)', { sessionId, error: loopErr.message });
    }
  }

  // The lesson plan check (the notes' last section, HITL switch only): started now, beside the notes' own model call.
  const LpCheck = require('./lp-check');
  const lpCheck = LpCheck.lpCheckFor(session, lang);

  let guide;
  try {
    const prompt = buildGuidePrompt(v2, { language: lang, previousFocus, ...(notesContext ? { context: notesContext } : {}) });
    // 6,000 like the judge: gpt-5-mini's reasoning counts against the cap, and the rubric-shaped Urdu notes reached
    // 4,000 in a replay (3 of 6 cut off), which sends the coach the canned fallback.
    const { result } = await GPT5MiniService.completeJson(prompt, {
      maxTokens: 6000, label: 'observeDebriefGuide', job: 'coaching.observeDebrief',
    });
    validateGuide(result, S, lang);
    // A moment's time stays only when the observation data holds it (the model is told never to invent one).
    guide = normaliseMomentAnswer(plainCodeNames(groundMomentTime(result, v2), v2));
    // Soft, log only: a verb that speaks to the teacher or the coach with a
    // gender is counted on observe.gendered_address; the guide goes out as is.
    const { noteGenderedAddress, guideFields } = require('./observe-gender-address');
    noteGenderedAddress('debrief_guide', guideFields(guide), { sessionId, language: lang });
  } catch (err) {
    logToFile('⚠️ observe debrief: guide LLM failed/invalid — using fallback', {
      sessionId, error: err.message,
    });
    // The fallback sanitizes interpolated v2 fields, but validate anyway —
    // if pathological v2 content still slips a gate, drop to the fully
    // static scaffold (always valid). The FO must never be left guideless.
    guide = buildFallbackGuide(v2, { language: lang, previousFocus });
    try {
      validateGuide(guide, S, lang);
    } catch (fallbackErr) {
      logToFile('⚠️ observe debrief: fallback failed gates — using static scaffold', {
        sessionId, error: fallbackErr.message,
      });
      guide = buildFallbackGuide({}, { language: lang });
    }
  }

  return LpCheck.attachLpCheck(guide, session, lang, { lpCheck });
}

async function startDebrief(sessionId, from, user) {
  const lang = observeLang(user);
  const S = observeStrings(lang);

  const { data: session, error } = await supabase
    .from('coaching_sessions')
    .select('*')
    .eq('id', sessionId)
    .single();
  if (error || !session) {
    logToFile('❌ observe debrief: session load failed', {
      sessionId, error: error && error.message,
    });
    await WhatsAppService.sendMessage(from, S.debrief_load_error);
    return;
  }
  if (session.observer_user_id !== user.id) {
    logToFile('🚫 observe debrief: observer mismatch', {
      sessionId, requester: user.id, owner: session.observer_user_id,
    });
    await WhatsAppService.sendMessage(from, S.debrief_not_yours);
    return;
  }
  if (isTerminalStatus(session.status)) {
    const { resolveUx } = require('../../config/ux-strings');
    await WhatsAppService.sendMessage(from, resolveUx('coachingSessionCancelled', { language: lang }));
    logToFile('🚫 observe debrief: refused — the observation is over', { sessionId, status: session.status });
    return;
  }
  if (session.debrief_status && session.debrief_status !== 'pending') {
    await WhatsAppService.sendMessage(from, S.debrief_already_done);
    return;
  }
  // Double-tap idempotency (review fix): if the FO is still armed to record
  // THIS session's debrief, don't burn another LLM call — re-send the guide
  // (from the persisted snapshot, so a silently-failed first send is repaired,
  // not just re-nudged) + the recording nudge. TTL expiry clears the state,
  // so a genuine later re-arm still rebuilds.
  const existing = await ObserveState.getState(user.id);
  if (existing && existing.state === 'awaiting_debrief_audio' && existing.sessionId === sessionId) {
    await _sendGuideWithInstruction(
      from, existing.guide_snapshot ? renderGuideMessage(existing.guide_snapshot, S) : null, S,
      // A FICO 6-12 visit's notes kept from before queue #255 are re-sent without the lesson plan check (notesFor).
      existing.guide_snapshot ? require('./lp-check').renderLpCheckMessage(require('./lp-check').notesFor(session, existing.guide_snapshot).lp_check, S) : '');
    logToFile('🔭 observe debrief: already armed for this session — re-sent guide + nudge', { sessionId });
    return;
  }

  const guide = await buildDebriefGuide(session, lang);

  await _sendGuideWithInstruction(from, renderGuideMessage(guide, S), S, require('./lp-check').renderLpCheckMessage(guide.lp_check, S));
  // Direct arm (NOT the guarded armDebriefAudio): the FO explicitly chose to
  // debrief THIS session now — their tap is the intent, so it wins over any
  // stale arm for another session (which becomes pending, resurfaces in the
  // list). The guard is only for the background worker's too-short re-arm,
  // which must never override a newer user-initiated debrief.
  await ObserveState.setState(user.id, 'awaiting_debrief_audio', {
    sessionId, guide_snapshot: guide,
  });
  logToFile('🗣 observe debrief guide delivered', { sessionId, userId: user.id, lang });
}

// ── bd-28: debrief recording + coach-the-coach ─────────────────────────

// Read-merge-write into analysis_data.observer_debrief (D26: zero new
// columns). Safe: applyObserverEdits has already produced v2 by debrief
// time, and P3 send-to-teacher only reads. `extraColumns` lets the caller
// set debrief_status in the same write.
async function _mergeObserverDebrief(sessionId, patch, extraColumns = {}) {
  const { data: row, error } = await supabase
    .from('coaching_sessions')
    .select('analysis_data')
    .eq('id', sessionId)
    .single();
  if (error || !row) {
    throw new Error(`observer_debrief merge: session load failed: ${error && error.message}`);
  }
  const analysis = row.analysis_data || {};
  const merged = {
    ...analysis,
    observer_debrief: { ...(analysis.observer_debrief || {}), ...patch },
  };
  const { error: updateError } = await supabase
    .from('coaching_sessions')
    .update({ analysis_data: merged, ...extraColumns })
    .eq('id', sessionId);
  if (updateError) {
    throw new Error(`observer_debrief merge: update failed: ${updateError.message}`);
  }
  return merged;
}

/**
 * The observer_debrief fields a NEW debrief recording writes: its own id, MIME,
 * guide and time, and every field the last attempt left behind cleared. Shared
 * by the WhatsApp voice note (startDebriefFromAudio) and the portal upload
 * (bd-5rz1v.6), so a re-recording resets exactly the same things either way.
 *
 * A new recording is a FRESH debrief. The worker skips re-transcription
 * when a transcript is already stored (correct for retries of the same audio) —
 * so a stale transcript/feedback from a previous attempt must be cleared, or
 * every retry re-coaches the OLD recording and the FO can never recover from a
 * bad first attempt. bd-2kxxa.3: same for the failure counters — a new
 * recording starts at zero attempts and may be told once again if it, too,
 * fails. audio_mime is the container (a phone-recorder AAC arrives as a
 * DOCUMENT); the worker names the temp file from it so the transcription
 * fallback is never handed an AAC labelled .ogg.
 */
function freshRecordingPatch({ audioId, audioMime, guideSnapshot, recordedAt }) {
  return {
    audio_id: audioId,
    audio_mime: audioMime || null,
    guide_snapshot: guideSnapshot || null,
    recorded_at: recordedAt,
    transcript: null,
    transcript_language: null,
    diarization_confidence: null,
    feedback: null,
    attempts: 0,
    transcription_error: null,
    // Must be cleared with the rest, or the class becomes a tombstone: the
    // coach who is told to re-record does so, the fresh recording lands on a
    // row still marked media_gone, and the retry planner refuses it forever.
    error_class: null,
    failed_at: null,
    failure_notified_at: null,
    // bd-zq0ea: the hash belongs to the recording, not the row — a new one
    // starts without it, or a stale hash could match against itself later.
    audio_hash: null,
    // bd-75lkrv: a new recording has no archived copy yet (the portal sets its own key after this spread).
    audio_r2_key: null,
    duplicate_of_session_id: null,
  };
}

/**
 * bd-28 (web side) — a voice note arrived while awaiting_debrief_audio.
 * Persist audio id + guide snapshot on the row (row-derived recovery,
 * bd-1525 class), queue the dedicated observe_debrief job — NEVER
 * queueTranscription (its processor writes transcript_text and would
 * overwrite the LESSON transcript on this same row) — ack, clear state.
 */
async function startDebriefFromAudio(user, from, audioId, observeState, opts = {}) {
  const lang = observeLang(user);
  const S = observeStrings(lang);
  const sessionId = observeState && observeState.sessionId;
  if (!sessionId) {
    logToFile('❌ observe debrief audio: state has no sessionId', { userId: user.id });
    await WhatsAppService.sendMessage(from, S.debrief_load_error);
    return;
  }
  const CoachingJobQueueService = require('../coaching/coaching-job-queue.service');
  try {
    // A new recording is a FRESH debrief — freshRecordingPatch says what that clears.
    await _mergeObserverDebrief(sessionId, freshRecordingPatch({
      audioId,
      audioMime: (opts && opts.mimeType) || null,
      guideSnapshot: observeState.guide_snapshot || null,
      recordedAt: new Date().toISOString(),
    }));
    await CoachingJobQueueService.queueObserveDebrief(sessionId, { from, audioId });
    await WhatsAppService.sendMessage(from, S.debrief_audio_received);
    await ObserveState.clearState(user.id);
    logToFile('🎙 observe debrief recording queued', { sessionId, userId: user.id });
  } catch (err) {
    logToFile('❌ observe debrief capture failed', { sessionId, error: err.message });
    await WhatsAppService.sendMessage(from, S.debrief_feedback_failed);
  }
}

// Deliver stored feedback (praise bubble + card) and mark done. Sends are
// CHECKED — WhatsAppService.sendMessage returns false instead of throwing,
// and flipping 'done' after a silent failure would lose the feedback forever
// (review fix). A throw here keeps status 'pending' and lets SQS retry;
// the feedback is already persisted, so the retry is deliver-only.
async function _deliverCoachFeedback(sessionId, from, feedback, S, framework, lang = 'en', opts = {}) {
  // bd-5rz1v.6: a talk recorded in the PORTAL is read there — the feedback is
  // already stored on the row, so nothing is rendered or sent to WhatsApp; the
  // done-flip, completion and everything after it are the same.
  if (opts.portal) {
    await _markDebriefDone(sessionId, feedback);
    logToFile('🖥️ observe debrief: feedback ready for the portal — nothing sent to WhatsApp', { sessionId });
    return;
  }
  const { renderCoachFeedbackMessages } = require('./observe-coach-feedback');
  const [, cardMsg] = renderCoachFeedbackMessages(feedback, S);

  // Coach reports in the app: for a coach with app_settings.coach_reports_app on, the report is a page in her app, so
  // ONE link to it goes in place of the picture and its caption ('sent'; 'not_claimed' = already opened, closed or
  // messaged). If Meta refuses the link, today's text card goes, so she is never left without her feedback. Off for
  // her (or no link here): exactly today's picture below. The "Send the report?" buttons follow either way.
  const { sendReportLinkNow } = require('./coach-report-whatsapp.service');
  const link = await sendReportLinkNow({ sessionId, coachId: opts.coachUserId || null, phone: from, lang });
  if (link === 'sent' || link === 'not_claimed' || link === 'failed') {
    if (link === 'failed') {
      const sentText = await WhatsAppService.sendMessage(from, cardMsg);
      if (sentText === false) throw new Error('observe debrief: feedback send failed — retrying via SQS');
    }
    await _markDebriefDone(sessionId, feedback);
    await _offerSendReport(sessionId, from, S);
    return;
  }

  const { sendCoachReportPicture } = require('./coach-report-card');
  if (!(await sendCoachReportPicture(from, feedback, S, framework, lang))) {
    throw new Error('observe debrief: feedback send failed — retrying via SQS');
  }
  await _markDebriefDone(sessionId, feedback);
  await _offerSendReport(sessionId, from, S);
}

// FEAT-053 bd-24: the natural next step — offer to send the teacher her
// combined report. Non-fatal: the /observe list carries an unsent-report
// row as the durable re-entry point.
async function _offerSendReport(sessionId, from, S) {
  try {
    const { buildSendChoiceButtons } = require('./observe-send.service');
    await WhatsAppService.sendInteractiveButtons(from, buildSendChoiceButtons(sessionId, S));
  } catch (offerErr) {
    logToFile('⚠️ observe: send-report offer failed (list re-entry still available)', {
      sessionId, error: offerErr.message,
    });
  }
}

// The debrief is done once its feedback is delivered — to the chat or to the portal.
async function _markDebriefDone(sessionId, feedback) {
  const { error } = await supabase
    .from('coaching_sessions')
    .update({ debrief_status: 'done' })
    .eq('id', sessionId);
  if (error) throw new Error(`observe debrief: done-flip failed: ${error.message}`);
  logToFile('✅ observe debrief coached', { sessionId, rubric: feedback && feedback.rubric });

  // bd-9rrd5: debrief done — if the teacher report already went out (the other
  // completion order), the observation is COMPLETE. Non-fatal by design.
  const { maybeCompleteObservation } = require('./observe-completion');
  await maybeCompleteObservation(sessionId);
}

/**
 * bd-b5elb — the coach-feedback LLM pass, with ONE guided repair. A shape
 * rejection from validateCoachFeedback used to dead-end the whole debrief
 * (coach told "couldn't analyze it", no retry of the LLM call): 10 sessions
 * since 20-Aug held a transcript and no feedback, three distinct validator
 * errors in one morning (24-Aug). The repair feeds the validator's error back
 * and asks for a corrected SAME-shape answer. The harm gate stays programmatic
 * — a repair that still fails validation throws; there is no bypass and no
 * manufactured praise.
 */
async function coachFeedbackWithRepair(prompt, sessionId, validateOpts = {}) {
  const { validateCoachFeedback } = require('./observe-coach-feedback');
  // Soft, log only (observe.gendered_address): the card is returned exactly as
  // written and never re-asked for a verb — the repair below is for shape only.
  const { noteGenderedAddress, feedbackFields } = require('./observe-gender-address');
  const { result } = await GPT5MiniService.completeJson(prompt, {
    maxTokens: 6000, label: 'observeCoachFeedback', job: 'coaching.observeDebrief',
  });
  // Queue #230: the judge sometimes writes a rubric KEY where a line belongs (try.move "one_improvement_only"); the
  // answer is stored and sent in words, so no card, page or report ever prints a key.
  const { feedbackInWords } = require('./observe-coach-rubric');
  try {
    validateCoachFeedback(result, validateOpts);
    noteGenderedAddress('coach_feedback', feedbackFields(result), { sessionId });
    return feedbackInWords(result);
  } catch (vErr) {
    logToFile('⚠️ observe debrief: feedback failed validation — one guided repair', {
      sessionId, error: vErr.message,
    });
    const repairPrompt = `${prompt}\n\nIMPORTANT — your previous answer was rejected by a strict validator with this error:\n"${vErr.message}"\nProduce the SAME JSON shape again, corrected so the validator passes. Stay faithful to the transcript; fix only what the error names. Remember the hard rules: a harmful debrief (teacher disparaged, or feedback aimed at the person not the moves) must have wins: [] , NO praise_line, and a filled concern {what_happened, why_it_matters, instead}; a non-harmful one needs a praise_line and exactly 2 wins, each with behaviour + evidence.`;
    const { result: repaired } = await GPT5MiniService.completeJson(repairPrompt, {
      maxTokens: 6000, label: 'observeCoachFeedbackRepair', job: 'coaching.observeDebrief',
    });
    validateCoachFeedback(repaired, validateOpts);   // still strict — throws on a second miss
    noteGenderedAddress('coach_feedback', feedbackFields(repaired), { sessionId, repaired: true });
    return feedbackInWords(repaired);
  }
}

// bd-2kxxa.3 — the temp-file extension for a debrief download, from the
// webhook's MIME. Whisper (the last-resort transcription fallback) sniffs the
// extension; a mislabelled container is a 400. Unknown/absent → .ogg, which is
// what every voice note is and what the file was always called before.
const _MIME_EXTENSIONS = [
  [/aac/i, '.aac'],
  [/mp4|m4a/i, '.m4a'],
  [/mpeg|mp3|mpga/i, '.mp3'],
  [/ogg|opus|oga/i, '.ogg'],
  [/wav/i, '.wav'],
  [/webm/i, '.webm'],
  [/flac/i, '.flac'],
  [/amr/i, '.amr'],
];
function tempExtensionFor(mime) {
  if (!mime || typeof mime !== 'string') return '.ogg';
  const hit = _MIME_EXTENSIONS.find(([re]) => re.test(mime));
  return hit ? hit[1] : '.ogg';
}

/**
 * bd-2kxxa.3 — persist a transcription-stage failure on the row and tell the
 * coach ONCE. Never throws: a failure to record the failure must not turn back
 * into the unhandled throw this exists to remove.
 */
async function _recordTranscriptionFailure(sessionId, from, observerDebrief, err, S, opts = {}) {
  const { classifyTranscriptionFailure, ERROR_CLASS } = require('./debrief-retry-sweep');
  const now = new Date().toISOString();
  const attempts = (Number(observerDebrief.attempts) || 0) + 1;
  const alreadyNotified = !!observerDebrief.failure_notified_at;
  // Classify HERE, because this is the only place that still holds the failing
  // request. `transcription_error` alone was recorded for weeks and read by
  // nothing, so a dead WhatsApp media id was retried exactly like a provider
  // outage and the coach was told the same thing about both.
  const errorClass = classifyTranscriptionFailure(err);
  const mediaGone = errorClass === ERROR_CLASS.MEDIA_GONE;
  const patch = {
    transcription_error: String((err && err.message) || err).slice(0, 500),
    error_class: errorClass,
    failed_at: now,
    attempts,
  };
  if (!alreadyNotified) patch.failure_notified_at = now;

  // Class N: a terminal-for-this-attempt failure logs at error level so the
  // monitor sees it — the old path logged nothing at all from here.
  logToFile('❌ observe debrief: transcription failed — recorded for the retry sweep', {
    sessionId, attempts, errorClass, error: patch.transcription_error, notify: !alreadyNotified,
  }, 'error');

  let persisted = false;
  try {
    await _mergeObserverDebrief(sessionId, patch);
    persisted = true;
  } catch (mergeErr) {
    logToFile('❌ observe debrief: could not persist transcription failure', {
      sessionId, error: mergeErr.message,
    }, 'error');
  }
  // Notify-once. Merge FIRST so the flag is durable before the send: a send
  // after an unpersisted flag would repeat on the next attempt.
  if (!alreadyNotified && persisted && from && !opts.portal) {
    // The copy names the ACTUAL state. One shared fallback across two different
    // states sent a whole fix cycle at the wrong layer: a coach promised
    // "I'll keep retrying automatically" about a recording that no retry can
    // ever reach waits instead of re-recording, and reports it as a hang.
    try {
      await WhatsAppService.sendMessage(from,
        mediaGone ? S.debrief_media_gone : S.debrief_processing_failed);
    } catch (sendErr) {
      logToFile('⚠️ observe debrief: failure notice send threw', { sessionId, error: sendErr.message });
    }
  }
}

/**
 * bd-zq0ea — HITL row 185: has this coach already been coached on these exact
 * bytes, for another observation? If so: tell them, keep THIS observation
 * pending with the recording detached, and re-arm it for the right recording.
 *
 * The audio id is cleared on purpose: the debrief retry sweep re-queues every
 * pending row that has an audio id and no transcript, so a kept id would be
 * refused — and the coach re-messaged — every tick.
 *
 * Fails OPEN on a lookup error (the debrief is analysed as before). Never
 * throws: it runs inside the transcription try, whose catch would record a
 * refusal as a transcription failure.
 *
 * @returns {Promise<boolean>} true → the caller must not transcribe
 */
async function _refuseIfAlreadyAnalysed(session, sessionId, from, audioHash, observerDebrief, S, opts = {}) {
  // bd-r98hph: a test account (app_settings.skip_recording_duplicate_check) may send the same debrief again.
  if (await require('../coaching/duplicate-check-switch').skipsCheck(session.observer_user_id)) {
    logToFile('🧪 observe debrief: duplicate check skipped for this test account', { sessionId });
    return false;
  }
  let prior = null;
  try {
    const { findPriorAnalysedDebrief } = require('../coaching/audio-hash-cache');
    prior = await findPriorAnalysedDebrief(supabase, {
      observerUserId: session.observer_user_id, audioHash, excludeSessionId: sessionId,
    });
  } catch (err) {
    logToFile('⚠️ observe debrief: duplicate check failed — analysing normally (non-fatal)', {
      sessionId, error: err && err.message,
    }, 'warn');
    return false;
  }
  if (!prior) return false;

  try {
    await _mergeObserverDebrief(sessionId, {
      audio_id: null,
      audio_mime: null,
      // bd-5rz1v.6: a portal talk is detached the same way, so the portal asks for another.
      ...(opts.portal ? { audio_r2_key: null } : {}),
      duplicate_of_session_id: prior.id,
      duplicate_refused_at: new Date().toISOString(),
    });
  } catch (err) {
    // Nothing is analysed either way. Left un-detached, the retry sweep picks the
    // row up again later and this runs once more — a self-healing retry.
    logToFile('❌ observe debrief: could not record a duplicate refusal', {
      sessionId, priorSessionId: prior.id, error: err && err.message,
    }, 'error');
    return true;
  }

  try {
    if (!opts.portal) {
      await armDebriefAudio(session.observer_user_id, sessionId, observerDebrief.guide_snapshot);
      await WhatsAppService.sendMessage(from, S.debrief_duplicate_recording);
    }
  } catch (err) {
    logToFile('⚠️ observe debrief: duplicate notice/re-arm failed', { sessionId, error: err && err.message }, 'warn');
  }
  logToFile('🔁 observe debrief: recording already analysed — resubmission refused', {
    sessionId, priorSessionId: prior.id, audioHash,
  });
  return true;
}

/**
 * bd-7vcy1p — who a debrief speaks to: the COACH, resolved from the row.
 *
 *   1. `observer_user_id` → her users row (coachOf). The row is the source of
 *      truth, as in bd-wwcgf: never the join, which rides `user_id` (the
 *      observed teacher on a bound session).
 *   2. Her row has no phone or the lookup failed → `payload.from`. Only the
 *      intakes set it, and both resolved the coach first: the WhatsApp voice
 *      note (startDebrief checked the sender is the observer) and the portal
 *      upload (its coach lookup). The retry sweep never sets it.
 *   3. A row with no observer at all is not a bound observation, so its
 *      `user_id` is its owner: `payload.from`, else that owner's phone.
 *   Otherwise null — the caller sends nothing.
 *
 * @returns {Promise<{phone: string|null, name: string|null}>}
 */
async function _debriefCoach(session, payload = {}) {
  const fromPayload = payload.from || null;
  if (session.observer_user_id) {
    const coach = await coachOf(session);
    return {
      phone: (coach && coach.phone) || fromPayload,
      name: (coach && coach.name) || null,
    };
  }
  const owner = session.users || {};
  return { phone: fromPayload || owner.phone_number || null, name: owner.name || null };
}

/**
 * bd-28 (worker side) — transcribe the debrief recording and coach the coach.
 * Success: praise line + 2-wins-1-try card, debrief_status → 'done', rubric
 * booleans persisted for the study. Any failure keeps status 'pending' (the
 * session resurfaces in the /observe list) and tells the FO gently.
 *
 * Idempotent under SQS redelivery (review fix): 'done' → no-op; stored
 * feedback → deliver-only; stored transcript → skip re-transcription.
 * Write order: transcript merge → feedback merge → checked sends → done-flip.
 */
async function processDebriefRecording(sessionId, payload = {}) {
  const fs = require('fs');
  const path = require('path');
  const { TEMP_DIR } = require('../../utils/constants');
  const TranscriptionProcessorService = require('../coaching/transcription-processor.service');
  const {
    MIN_TRANSCRIPT_CHARS,
    buildCoachFeedbackPrompt,
    validateCoachFeedback,
  } = require('./observe-coach-feedback');

  const { data: session, error } = await supabase
    .from('coaching_sessions')
    .select('*, users(name, phone_number, preferred_language)')
    .eq('id', sessionId)
    .single();
  if (error || !session) {
    throw new Error(`observe debrief: session not found: ${error && error.message}`);
  }

  // Everything this function says goes to the COACH: the praise line, the card
  // and its caption, the send prompt and its buttons, and every failure notice.
  // `session.users` rides `user_id`, which is the observed TEACHER once one is
  // bound — reading it wrote to an English coach in the teacher's Urdu, and made
  // the send flow mixed-language end to end. The teacher's own artefacts are
  // resolved separately, for her, in observe-send.
  //
  // bd-7vcy1p: the same join chose the RECIPIENT, whenever the payload had no
  // `from` — and the debrief retry sweep never sends one. On NIETE production
  // the coach's praise, card and send-report buttons went to 4 teachers and the
  // failure notice to 8 more (3 Sep, 13 Oct 2026). The recipient now comes from
  // the row: the coach (`observer_user_id`), never `session.users`.
  const coach = await _debriefCoach(session, payload);
  const from = coach.phone;
  const lang = await languageFor('coach', session);
  const S = observeStrings(lang);
  const observerDebrief = (session.analysis_data && session.analysis_data.observer_debrief) || {};
  // bd-5rz1v.6: a talk recorded in the PORTAL (an R2 upload, no WhatsApp media
  // id) is transcribed and coached exactly the same, read from R2, and nothing
  // about it is said on WhatsApp — the portal reads the row. A voice note sent
  // later carries an audio id, so it is a WhatsApp talk again.
  const { talkOf } = require('./portal-observe-step');
  const portal = talkOf(observerDebrief).portal;

  // Redelivery guards (in order of how far the previous attempt got):
  if (session.debrief_status === 'done') {
    logToFile('🔭 observe debrief: already done — redelivery no-op', { sessionId });
    return;
  }
  // bd-7vcy1p: no coach to tell means silence, not the teacher (the rule
  // bd-go4tl set for the stale-session sweep). Checked before any transcription
  // or LLM spend; the row stays 'pending' with its recording, so the /observe
  // list still shows it and a later retry can finish it.
  if (!from && !portal) {
    logToFile('❌ observe debrief: no coach recipient — nothing sent, row left pending', {
      sessionId, observerUserId: session.observer_user_id || null, trigger: payload.trigger || null,
    }, 'error');
    return;
  }
  if (observerDebrief.feedback) {
    logToFile('🔭 observe debrief: feedback stored — deliver-only redelivery', { sessionId });
    await _deliverCoachFeedback(sessionId, from, observerDebrief.feedback, S,
      session.analysis_data && session.analysis_data.framework, lang, { portal, coachUserId: session.observer_user_id });
    return;
  }

  // bd-1525 class: payload can lose fields — the row is the source of truth.
  const audioId = payload.audioId || observerDebrief.audio_id;
  const r2Key = !audioId && portal ? observerDebrief.audio_r2_key : null;
  if (!audioId && !r2Key) throw new Error('observe debrief: no audio id in payload or row');

  // bd-2kxxa.3: the temp file carries the recording's REAL container. It used
  // to be `.ogg` whatever arrived; an AAC sent as a WhatsApp document reached
  // the Whisper fallback mislabelled and was answered "400 invalid format".
  const tempAudioPath = path.join(TEMP_DIR,
    `observe_debrief_${sessionId}_${Date.now()}${tempExtensionFor(observerDebrief.audio_mime)}`);
  try {
    let transcript = observerDebrief.transcript || '';
    let diarization = null;

    if (!transcript) {
      // bd-ri5o9.2 — a debrief is the COACH and the TEACHER, not a lesson. Without
      // these roles the classroom schema applies and one of the two adults is
      // announced as "Student" — and because the label follows word count, WHICH
      // adult flips between sessions (80/20 across 520 production debriefs). Every
      // downstream pass reads this transcript, so a report could quote the coach
      // as the teacher (reported by a coach, 2026-08-25).
      const { DEBRIEF_ROLES } = require('../speaker-roles');
      let transcription;
      let audioHash = null;
      try {
        if (!fs.existsSync(TEMP_DIR)) fs.mkdirSync(TEMP_DIR, { recursive: true });
        // bd-75lkrv: a WhatsApp debrief already archived (an earlier attempt) is read from R2: Meta drops the
        // media id in about three weeks, and the retry sweep keeps trying for 28 days. R2 unreadable → Meta.
        const r2Store = require('../../storage/r2');
        const archivedKey = !r2Key && audioId ? observerDebrief.audio_r2_key : null;
        let audioData = null;
        if (archivedKey) {
          try { audioData = await r2Store.downloadFromR2(archivedKey); } catch (e) {
            logToFile('⚠️ observe debrief: archived audio unreadable, falling back to Meta', { sessionId, error: e && e.message }, 'warn');
          }
        }
        const servedFromArchive = !!audioData;
        if (!audioData) {
          audioData = r2Key ? await r2Store.downloadFromR2(r2Key) : await WhatsAppService.downloadMedia(audioId);
        }
        fs.writeFileSync(tempAudioPath, audioData);
        // bd-zq0ea (HITL row 185) — a debrief is analysed once. Checked on the
        // downloaded bytes, BEFORE transcription, so a repeat costs no ASR/LLM.
        audioHash = require('../coaching/audio-hash-cache').computeAudioHash(audioData);
        if (await _refuseIfAlreadyAnalysed(session, sessionId, from, audioHash, observerDebrief, S, { portal })) return;
        // bd-75lkrv (q437): KEEP the WhatsApp recording. Before transcription, so a transcription failure cannot lose
        // it; best-effort, so an R2 failure never costs the coach her feedback (archiveDebriefAudio never throws).
        if (audioId && !r2Key && !servedFromArchive) {
          const archiveKey = await require('./observe-debrief-audio-archive').archiveDebriefAudio({
            sessionId, audioId, buffer: audioData, mime: observerDebrief.audio_mime, r2: r2Store,
          });
          if (archiveKey) {
            try { await _mergeObserverDebrief(sessionId, { audio_r2_key: archiveKey }); } catch (e) {
              logToFile('⚠️ observe debrief: archived but could not save the key on the row', { sessionId, archiveKey, error: e && e.message }, 'warn');
            }
          }
        }
        transcription = await TranscriptionProcessorService.transcribeWithDiarization(
          tempAudioPath, { roles: DEBRIEF_ROLES });
      } catch (txErr) {
        // bd-2kxxa.3 — THE bug. There was no catch here: the throw reached
        // handleJobFailure (a deliberate no-op for observe jobs), SQS retried
        // 3x inside ~45 minutes — all inside a 17-hour provider outage — and
        // dead-lettered. The row sat 'pending' with audio_id and no transcript,
        // the coach had only heard "feedback in a few minutes", nothing retried
        // (11 debriefs, 6 coaches, 1 Sep 2026). Now: record the failure on the
        // row, tell her ONCE, and return without rethrowing — the worker's
        // debrief-retry sweep owns retries (30-min spacing, 6 attempts, 28-day
        // ceiling). SQS's three blind retries within minutes are useless in an
        // outage and would only re-send messages.
        await _recordTranscriptionFailure(sessionId, from, observerDebrief, txErr, S, { portal });
        return; // debrief_status stays 'pending' (closed vocabulary — list filters read it)
      }
      // Before anything reads or saves it: without names when app_settings `lesson_text_names_out` says so.
      transcription = await require('../coaching/lesson-names/service').namesOut(transcription, session, 'coach_talk');
      transcript = (transcription && transcription.transcript) || '';
      diarization = transcription && transcription.diarization;

      if (transcript.length < MIN_TRANSCRIPT_CHARS) {
        logToFile('🔇 observe debrief: transcript too short for feedback', {
          sessionId, chars: transcript.length,
        });
        if (portal) {
          // The portal asks for a longer recording; there is no chat state to re-arm.
          await _mergeObserverDebrief(sessionId, { too_short_at: new Date().toISOString() });
          return; // stays 'pending'
        }
        // Re-arm the recording state so "record a longer stretch and send it"
        // actually works — but never over a debrief the FO started for another
        // session meanwhile (re-verify fix: this write raced clearStateAfterSubmit).
        await armDebriefAudio(session.observer_user_id, sessionId, observerDebrief.guide_snapshot);
        await WhatsAppService.sendMessage(from, S.debrief_too_short);
        return; // stays 'pending' — resurfaces in the /observe list
      }

      // bd-k10vyi (queue #423): who is the coach, decided from what is said, not from who talks most. Behind app_settings
      // `debrief_role_pass` (off = the word-count labels above, unchanged); new debriefs only. A miss or a throw keeps them.
      let rolePass = null;
      try {
        rolePass = await require('./debrief-role-pass').relabel({ transcript, sessionId });
      } catch (rpErr) {
        logToFile('⚠️ observe debrief: role pass failed — keeping the word-count labels', { sessionId, error: rpErr && rpErr.message }, 'warn');
      }
      if (rolePass && rolePass.transcript) transcript = rolePass.transcript;

      // Persist the transcript BEFORE the LLM pass so an analysis failure
      // never loses the recording's content (and redelivery skips re-transcribing).
      await _mergeObserverDebrief(sessionId, {
        transcript,
        ...(rolePass && rolePass.role_pass ? { role_pass: rolePass.role_pass } : {}),
        // bd-zq0ea — what a later resubmission of these bytes matches on. It
        // only counts as "analysed" once `feedback` lands beside it.
        audio_hash: audioHash,
        transcript_language: transcription.language || null,
        diarization_confidence:
          (transcription.diarization && transcription.diarization.confidence) || null,
        names_out: transcription.hidden, // undefined = not saved, and the counts of an earlier recording go
      });
    }

    let feedback;
    // The feedback is written FOR the coach, so it is written in her language.
    const _fbLang = lang;
    try {
      const { buildCoachFeedbackPromptI18n } = require('./observe-coach-feedback');
      // Queue #491: the engine's coach view reaches the judge's builders only when app_settings tde_debrief_pack has `judge` on, for
      // a teacher on its list (judgeContext is null for everyone else and never throws). The judge prompt text is the operator's and
      // unchanged: no builder reads the view yet.
      const _judgeCtx = await require('../teacher-development/debrief-pack').judgeContext(session);
      const prompt = _fbLang !== 'sw' ? buildCoachFeedbackPromptI18n(transcript, {
        // bd-7vcy1p: the officer is the coach. `session.users` named the bound
        // teacher here, on every bound debrief, live or retried.
        foName: coach.name,
        ...(_judgeCtx ? { context: _judgeCtx } : {}),
      }, _fbLang) : buildCoachFeedbackPrompt(transcript, {
        guide: observerDebrief.guide_snapshot || null,
        diarization,
        language: lang,
      });
      // Queue #444 (bd-edo026): a targeted debrief (the guide carries `focus`) is judged on that one skill. Any other guide: the prompt as it was.
      const _prompt = (observerDebrief.guide_snapshot && observerDebrief.guide_snapshot.focus && _fbLang !== 'sw')
        ? require('./focus-debrief/judge').withFocus(prompt, observerDebrief.guide_snapshot.focus, _judgeCtx ? { context: _judgeCtx } : undefined) : prompt;
      // Queue #498 (phase 2 of #423): behind app_settings `debrief_judge_v10`, a NEW ur/en debrief (not a targeted one) is judged on
      // Rifat's ten behaviours, her prompt verbatim. Off, or a miss or a throw: the eight-behaviour judge below, exactly as before.
      // Nothing already judged is re-scored; a row carries the version it was judged on (feedback.rubric_version).
      let v10 = null;
      if (_fbLang !== 'sw' && !(observerDebrief.guide_snapshot && observerDebrief.guide_snapshot.focus)) {
        try {
          if (await require('./debrief-judge-v10/switch').on(session.observer_user_id)) {
            const previousStep = await require('./debrief-judge-v10/previous-step').previousStepFor(session);
            v10 = await require('./debrief-judge-v10/judge').judge({ transcript, previousStep, sessionId });
            logToFile('✅ observe debrief judged on the ten behaviours', { sessionId, rubric: v10.rubric });
          }
        } catch (v10Err) {
          logToFile('⚠️ observe debrief: ten-behaviour judge failed — keeping the eight-behaviour judge', { sessionId, error: v10Err && v10Err.message }, 'warn');
        }
      }
      // ur/en: the judge scores rehearsal too (the rubric's eighth behaviour); Swahili's prompt does not ask for it.
      // bd-ah8f7y: the transcript goes to the score-leak guard, so a figure the coach SAID is not read as a score.
      feedback = v10 || await coachFeedbackWithRepair(_prompt, sessionId, { rehearsal: _fbLang !== 'sw', transcript });
      // The lesson plan check's five parts (notes written with the check only): their own call, after the 8 behaviours,
      // kept beside them and never scored. Null (no check in the notes, a FICO 6-12 visit, or the judge failed) leaves the
      // feedback as it was.
      const lpDiscussion = await require('./lp-check').judgeDiscussion({
        transcript, lpCheck: (observerDebrief.guide_snapshot || {}).lp_check, lang: _fbLang, sessionId, session,
      });
      if (lpDiscussion) feedback = { ...feedback, lp_discussion: lpDiscussion };
    } catch (llmErr) {
      logToFile('⚠️ observe debrief: coach-feedback LLM failed/invalid', {
        sessionId, error: llmErr.message,
      });
      if (portal) {
        // The transcript is kept; the portal offers to try again.
        await _mergeObserverDebrief(sessionId, { feedback_failed_at: new Date().toISOString() });
        return;
      }
      await WhatsAppService.sendMessage(from, S.debrief_feedback_failed);
      return; // transcript stored; status stays 'pending'
    }

    await _mergeObserverDebrief(sessionId, {
      feedback, completed_at: new Date().toISOString(),
    });
    await _deliverCoachFeedback(sessionId, from, feedback, S,
      session.analysis_data && session.analysis_data.framework, _fbLang, { portal, coachUserId: session.observer_user_id });
  } finally {
    try { if (fs.existsSync(tempAudioPath)) fs.unlinkSync(tempAudioPath); } catch (_) { /* temp cleanup */ }
  }
}

module.exports = {
  listUnfinished,
  resumeKindFor,
  parseDebriefButtonId,
  parseDebriefListReplyId,
  buildDebriefChoiceButtons,
  acknowledgeFormSubmitted,
  listPendingDebriefs,
  listUnsentReports,
  sendReportRowMeta,
  countPending,
  buildPendingListPayload,
  handleDebriefLater,
  clearStateAfterSubmit,
  armDebriefAudio,
  startDebrief,
  startDebriefFromAudio,
  tempExtensionFor,
  processDebriefRecording,
  coachFeedbackWithRepair,
  // bd-5rz1v.6: the portal builds the same guide, writes the same reset, merges the same record.
  buildDebriefGuide,
  freshRecordingPatch,
  mergeObserverDebrief: _mergeObserverDebrief,
  // The deployment's display clock, for other observe surfaces that print a time (/observe2).
  displayTimeZone: _displayTimeZone,
};
