'use strict';
/**
 * engine.js — the skill developing engine (bd-epxj54.3; time and phase 2 rules: queue #489, TDE v2 tick). Isolated and pure:
 *   step(state, report, config) -> { state, events, standings }     one new FICO report
 *   tick(state, asOfIso, config) -> { state, events, standings }    time alone: the nightly evaluation
 *   carryState(state, config, { from, to, skillMap, at }) -> { state, events }   a new skill set / map: keep the teacher steady
 * No database, no clock, no network, no sends. Every parameter is read from the config (the tde_* config tables,
 * shaped like config_v1.json), never from a constant here. Events are DRY RUN only: they are logged for the
 * operator to watch; nothing reaches a teacher or a coach (prepareConfig refuses `events.dry_run` = false; the tick service,
 * not the engine, decides whether a decision is acted on). Every event names its `rule` (the key of tde_engine_events' upsert).
 *
 * Rules (plan v4, 2 Dec; each is a row in tde_engine_rules):
 *  - focus pick: lowest band first, rank (hierarchy) breaks ties; a skill needs `standing.min_reports_to_act`
 *    readings of its own; only bands <= `focus.candidate_max_level`; a skill with no data is never picked.
 *  - hold: no switch until the focus skill is `hold.rise_bands` above where it began, held for
 *    `hold.sessions_after_rise` more reports, and `hold.min_days_on_focus` days on focus. Then it is cleared.
 *    The days are time: a tick clears a confirmed rise once the days are up, with no new report.
 *  - regression: a cleared skill that falls `regression.min_drop_bands` below the best band it was cleared at is
 *    queued and taken (by rank) after the current focus clears, once `regression.min_skills_between` focuses have
 *    run since it cleared (default 1 = right after the current one); a drop of `regression.severe_drop_bands` skips that
 *    wait (not the wait for the current focus to clear). If nothing else needs work the wait shrinks to nothing.
 *  - stuck: no rise for `stuck.days_without_rise` days OR `stuck.ai_coachings_without_rise` AI coachings -> an
 *    `escalate_coach` event (who the coach is is resolved later; nothing is sent), then quiet for `stuck.repeat_after_days`.
 *  - coach window (`coach_window.enabled`): an escalation opens a coach cycle, the stuck clocks restart; a rise closes it, still
 *    flat after `coach_window.reports` reports or `coach_window.days` days -> `skill_rested`, the next skill is picked, the rested
 *    one may return after `coach_window.rest_skills_between` other focuses (or at once if nothing else needs work).
 *  - nudge: after `nudge.after_sessions_without_rise` reports on the focus without a rise (and, if the row is there, every
 *    `nudge.after_days_without_rise` days without one, with no report needed) -> `nudge_training` with the mapped courses
 *    (not offered before), at most `nudge.max_per_skill` per focus.
 *  - inactivity (`inactivity.days_without_dc` is a row): no AI coaching (DC) in that many days -> an `inactive` event, again
 *    after `inactivity.repeat_after_days`. A coach (HITL) report is not an AI coaching.
 *  - maintenance (`maintenance.enabled`): every skill Strong -> `maintenance_entered`, no focus; a cleared skill that slips must hold
 *    the slip for `maintenance.slip_hold_reports` reports before it becomes the focus.
 *  - recalibration: carryState maps old skills to new ones and keeps focus, clocks, cleared marks, queue and spacing; the focus may
 *    not clear or switch for `recalibration.grace_reports` reports.
 *
 * State is plain JSON (it is stored in tde_focus.state and the daily snapshot), so a job can load it, step one new report, and
 * save it. A "session on the focus" is a report that gave the focus skill a reading; a report that cannot speak to the
 * skill (indicators N/A) is not one. States saved by earlier versions lack the newer fields; norm() fills them.
 */
const standing = require('./standing');

const DAY = 86400000;
const ts = (iso) => Date.parse(iso);
const clone = (o) => JSON.parse(JSON.stringify(o));
const daysBetween = (fromIso, toIso) => Math.floor((ts(toIso) - ts(fromIso)) / DAY);

const prepareConfig = standing.prepareConfig;

const RULE_OF = Object.freeze({
  focus_set: 'focus.pick',
  focus_switched: 'focus.pick',
  no_focus: 'focus.pick',
  focus_hold: 'hold',
  focus_cleared: 'hold',
  regression_queued: 'regression',
  nudge_training: 'nudge',
  escalate_coach: 'stuck',
  inactive: 'inactivity',
  maintenance_entered: 'maintenance',
  coach_window_opened: 'coach_window',
  skill_rested: 'coach_window',
  recalibrated: 'recalibration',
});

function initialState() {
  return {
    v: 1,
    n_reports: 0,
    first_seen_at: null, // first report or first tick: the inactivity clock for a teacher with no DC yet
    last_report_at: null,
    last_dc_at: null, // newest AI coaching (DC) report; HITL does not count
    last_inactive_at: null, // last `inactive` event (repeat after inactivity.repeat_after_days)
    recent_ids: [],
    readings: {}, // skill -> last `standing.window_reports` readings
    focus: null, // see newFocus
    focus_seq: 0, // how many focuses have been set (the spacing clock)
    cleared: {}, // skill -> { level, at, seq } the best band it was cleared at, and focus_seq at the clear
    queue: [], // regressions waiting for the current focus to clear
    queue_meta: {}, // skill -> { seq, was, severe } for the queue
    rested: {}, // skill -> { at, seq } parked after a coach window that did not move it
    coach_window: null, // { skill, opened_at, reports, level_at_open }
    mode: null, // null | 'maintenance'
    slips: {}, // skill -> consecutive reports a cleared skill has been below its cleared band (maintenance)
    grace: 0, // reports left before the focus may switch after a recalibration
    carried_from: null,
    last_escalation: {}, // skill -> ISO of the last escalate_coach
    no_focus_reason: null, // last no_focus reason logged (so it is logged once, not every report)
  };
}

/** A state saved by an earlier version, with the newer fields filled (never mutates the input). */
function norm(state) {
  const base = initialState();
  const out = { ...base, ...state };
  for (const k of ['readings', 'cleared', 'queue_meta', 'rested', 'slips', 'last_escalation']) out[k] = out[k] || {};
  out.queue = out.queue || [];
  return out;
}

function standingsFromState(state, C) {
  return standing.standingsFromReadings(prepareConfig(C), state.readings);
}

const event = (type, skill, at, payload) => ({ event_type: type, rule: RULE_OF[type], skill_code: skill || null, event_at: at, dry_run: true, payload });

function newFocus(skill, level, at, C) {
  return {
    skill,
    since: at,
    level_at_start: level,
    target_level: Math.min(level + Number(C.rule('hold.rise_bands')), C.maxLevel),
    sessions: 0, // reports that read the focus skill since it was set
    no_rise_sessions: 0, // ... of which showed no rise (reset when a rise is seen)
    no_rise_dc: 0, // ... AI coachings (dc) among them
    no_rise_since: at, // start of the current no-rise stretch
    rise_at: null, // when the current rise was first seen
    rise_confirmed: 0, // reports that held the rise after it was first seen
    nudges: [], // [{ at, courses }]
  };
}

const levelOf = (standings, skill) => (standings.find((s) => s.skill_code === skill) || {}).level ?? null;

/** Who to work on next: a due regression first (lowest rank), then the normal pick, then a skill that was made to wait (the wait shrinks). Returns { skill, level, via, candidates } or { none: reason }. */
function chooseNext(state, standings, C) {
  const maxLevel = Number(C.rule('focus.candidate_max_level'));
  const minReports = Number(C.rule('standing.min_reports_to_act'));
  const between = Math.max(1, Number(C.rule('regression.min_skills_between')));
  const restBetween = Math.max(1, Number(C.rule('coach_window.rest_skills_between')));
  const severeSkips = !!C.rule('regression.severe_skips_spacing');
  const byCode = Object.fromEntries(standings.map((s) => [s.skill_code, s]));
  const needs = (code) => { const s = byCode[code]; return !!s && s.level !== null && s.level <= maxLevel; };

  // 1. a regression that is still a problem and has waited long enough
  const queued = [...state.queue].sort((a, b) => C.rank[a] - C.rank[b]);
  const waiting = []; // queued skills still made to wait
  for (const code of queued) {
    const s = byCode[code];
    if (!needs(code)) { // it recovered (or lost its data) while waiting: drop it from the queue and carry on
      state.queue = state.queue.filter((q) => q !== code);
      delete state.queue_meta[code];
      continue;
    }
    const meta = state.queue_meta[code] || { seq: 0, severe: false };
    const others = state.focus_seq - meta.seq;
    if (between <= 1 || others >= between || (severeSkips && meta.severe)) {
      state.queue = state.queue.filter((q) => q !== code);
      delete state.queue_meta[code];
      return { skill: code, level: s.level, via: 'return_queue', candidates: [] };
    }
    waiting.push(code);
  }

  // 2. the normal pick (a queued skill that is made to wait, and a rested one, are not in it)
  const restedWaiting = [];
  const eligible = [];
  let sawNeedWithTooFewReports = false;
  for (const s of standings) {
    if (s.level === null) continue; // no data: never picked
    if (Object.prototype.hasOwnProperty.call(state.cleared, s.skill_code)) continue; // cleared: back only via the queue
    if (waiting.includes(s.skill_code)) continue;
    if (s.level > maxLevel) continue;
    if (s.n_reports < minReports) { sawNeedWithTooFewReports = true; continue; }
    const rest = state.rested[s.skill_code];
    if (rest && state.focus_seq - rest.seq < restBetween) { restedWaiting.push(s.skill_code); continue; }
    eligible.push(s);
  }
  if (!eligible.length) {
    // nothing else needs work: the wait shrinks to what is available (a slipped or rested skill is not a bounce if it is the only one)
    if (waiting.length) {
      const code = waiting[0];
      state.queue = state.queue.filter((q) => q !== code);
      delete state.queue_meta[code];
      return { skill: code, level: byCode[code].level, via: 'return_queue', candidates: [] };
    }
    if (restedWaiting.length) {
      const code = [...restedWaiting].sort((a, b) => C.rank[a] - C.rank[b])[0];
      return { skill: code, level: byCode[code].level, via: 'rested_return', candidates: [] };
    }
    const anyData = standings.some((s) => s.level !== null);
    return { none: sawNeedWithTooFewReports || !anyData ? 'not_enough_reports' : 'nothing_needs_work' };
  }
  eligible.sort((a, b) => (a.level - b.level) || (C.rank[a.skill_code] - C.rank[b.skill_code]));
  const pick = eligible[0];
  return {
    skill: pick.skill_code,
    level: pick.level,
    via: 'pick',
    candidates: eligible.map((s) => ({ skill: s.skill_code, level: s.level, avg: s.avg_level, n_reports: s.n_reports })),
  };
}

function setFocus(state, next, at, C, events, from) {
  state.focus = newFocus(next.skill, next.level, at, C);
  state.focus_seq += 1;
  state.no_focus_reason = null;
  state.mode = null;
  state.slips = {};
  delete state.rested[next.skill];
  const pickRule = C.rule('focus.pick');
  if (from) {
    const reason = next.via === 'return_queue' ? 'return_queue' : next.via === 'rested_return' ? 'rested_return' : 'new_pick';
    events.push(event('focus_switched', next.skill, at, { from, level: next.level, reason, pick: pickRule, candidates: next.candidates }));
  } else {
    events.push(event('focus_set', next.skill, at, { level: next.level, reason: pickRule, candidates: next.candidates }));
  }
}

function pickIfNone(state, standings, at, C, events, from) {
  if (state.focus) return;
  const next = chooseNext(state, standings, C);
  if (next.none) {
    if (next.none === 'nothing_needs_work' && C.rule('maintenance.enabled')) {
      if (state.mode !== 'maintenance') {
        state.mode = 'maintenance';
        state.no_focus_reason = next.none;
        events.push(event('maintenance_entered', null, at, { previous_focus: from || null, watching: 'every report is still graded; a slip that holds becomes the focus' }));
      }
      return;
    }
    if (state.no_focus_reason !== next.none) {
      state.no_focus_reason = next.none;
      events.push(event('no_focus', null, at, { reason: next.none, previous_focus: from || null }));
    }
    return;
  }
  setFocus(state, next, at, C, events, from);
}

/** Cleared skills that slipped: queue them (a focus is active), hold the slip (maintenance) or free them for the normal pick (no focus). Others ratchet up. */
function handleRegressions(state, standings, at, C, events) {
  if (!C.rule('regression.queue_cleared_skill_drop')) return;
  const minDrop = Number(C.rule('regression.min_drop_bands'));
  const severeDrop = Number(C.rule('regression.severe_drop_bands'));
  const holdSlip = Number(C.rule('maintenance.slip_hold_reports'));
  const watching = !!C.rule('maintenance.enabled') && !state.focus && state.mode === 'maintenance';
  for (const code of state.queue) { // a queued skill that keeps falling becomes a severe slip
    const meta = state.queue_meta[code];
    const now = levelOf(standings, code);
    if (meta && meta.was !== undefined && now !== null && meta.was - now >= severeDrop) meta.severe = true;
  }
  for (const code of Object.keys(state.cleared).sort((a, b) => C.rank[a] - C.rank[b])) {
    const now = levelOf(standings, code);
    const was = state.cleared[code].level;
    if (now === null) continue;
    if (was - now >= minDrop) {
      if (watching) {
        state.slips[code] = (state.slips[code] || 0) + 1;
        if (state.slips[code] < holdSlip) continue; // not held long enough yet: still only watching
        delete state.slips[code];
      }
      const seq = state.cleared[code].seq ?? 0;
      delete state.cleared[code];
      if (state.focus) {
        state.queue.push(code);
        state.queue_meta[code] = { seq, was, severe: was - now >= severeDrop };
        events.push(event('regression_queued', code, at, { cleared_level: was, level_now: now, drop_bands: was - now, current_focus: state.focus.skill, severe: was - now >= severeDrop }));
      }
      // no focus: it simply competes in the normal pick again
    } else {
      delete state.slips[code];
      if (now > was) state.cleared[code].level = now; // remember the best band reached
    }
  }
}

/** Clear the focus (the rise is confirmed and the days are up). Returns the cleared skill. */
function clearFocus(state, level, at, events) {
  const f = state.focus;
  events.push(event('focus_cleared', f.skill, at, { level_at_start: f.level_at_start, level_now: level, days_on_focus: daysBetween(f.since, at), sessions: f.sessions }));
  state.cleared[f.skill] = { level, at, seq: state.focus_seq };
  if (state.coach_window && state.coach_window.skill === f.skill) state.coach_window = null;
  state.focus = null;
  return f.skill;
}

/** A report arrived that gave the focus skill a reading: count it, track the rise, hold or clear. */
function trackFocus(state, standings, report, at, C, events) {
  const f = state.focus;
  const level = levelOf(standings, f.skill);
  f.sessions += 1;
  if (level !== null && level >= f.target_level) {
    f.no_rise_sessions = 0;
    f.no_rise_dc = 0;
    f.no_rise_since = at;
    if (state.coach_window && state.coach_window.skill === f.skill) state.coach_window = null; // it rose inside the window
    if (f.rise_at === null) { f.rise_at = at; f.rise_confirmed = 0; } else { f.rise_confirmed += 1; }
    const needed = Number(C.rule('hold.sessions_after_rise'));
    const minDays = Number(C.rule('hold.min_days_on_focus'));
    const days = daysBetween(f.since, at);
    if (f.rise_confirmed >= needed && days >= minDays && !state.grace) return clearFocus(state, level, at, events);
    events.push(event('focus_hold', f.skill, at, {
      reason: f.rise_confirmed < needed ? 'confirming_rise' : days < minDays ? 'min_days' : 'recalibration_grace',
      level_now: level, confirmed: f.rise_confirmed, needed, days_on_focus: days, days_needed: minDays,
    }));
    return null;
  }
  // no rise (or the rise was lost)
  f.rise_at = null;
  f.rise_confirmed = 0;
  f.no_rise_sessions += 1;
  if (report.source === 'dc') f.no_rise_dc += 1;
  if (state.coach_window && state.coach_window.skill === f.skill) state.coach_window.reports += 1;
  return null;
}

function maybeNudge(state, at, C, events) {
  const f = state.focus;
  if (!f || f.rise_at !== null || f.no_rise_sessions === 0) return;
  const max = Number(C.rule('nudge.max_per_skill'));
  const after = Number(C.rule('nudge.after_sessions_without_rise'));
  if (f.nudges.length >= max || f.no_rise_sessions < after * (f.nudges.length + 1)) return;
  emitNudge(state, at, C, events, 'sessions');
}

function emitNudge(state, at, C, events, by) {
  const f = state.focus;
  const offered = new Set(f.nudges.flatMap((n) => n.courses));
  const courses = (C.training[f.skill] || []).filter((c) => !offered.has(c)).slice(0, Number(C.rule('nudge.courses_per_nudge')));
  if (!courses.length) return;
  f.nudges.push({ at, courses });
  events.push(event(C.rule('nudge.action'), f.skill, at, {
    courses, nudge_no: f.nudges.length, sessions_without_rise: f.no_rise_sessions, level_at_start: f.level_at_start, by,
    track_review: !!C.rule('nudge.track_review'), sent: false,
  }));
}

/**
 * A teacher who was simply not observed is not stuck (spec doc 488). With the inactivity rule on, the day clocks (stuck by days,
 * nudge by days) only run while she has had an AI coaching inside the inactivity window; otherwise she is `inactive`, which is
 * its own event. Without the inactivity row nothing changes (v1).
 */
function observedRecently(state, at, C) {
  const x = C.rule('inactivity.days_without_dc');
  if (x === null || x === undefined || x === false) return true;
  return !!state.last_dc_at && daysBetween(state.last_dc_at, at) < Number(x);
}

/** Time: a nudge once the focus has gone `nudge.after_days_without_rise` days without a rise (and since the last nudge). */
function nudgeByDays(state, at, C, events) {
  const f = state.focus;
  const days = C.rule('nudge.after_days_without_rise');
  if (!f || days === null || days === undefined || f.rise_at !== null) return;
  if (f.nudges.length >= Number(C.rule('nudge.max_per_skill'))) return;
  if (!observedRecently(state, at, C)) return;
  const since = f.nudges.length ? f.nudges[f.nudges.length - 1].at : f.no_rise_since;
  if (daysBetween(since, at) < Number(days)) return;
  emitNudge(state, at, C, events, 'days');
}

function maybeEscalate(state, standings, at, C, events) {
  const f = state.focus;
  if (!f) return;
  if (state.coach_window && state.coach_window.skill === f.skill) return; // a coach cycle is open: the coach already has it
  const level = levelOf(standings, f.skill);
  if (level === null || level >= f.target_level) return; // rising: not stuck
  const daysNoRise = daysBetween(f.no_rise_since, at);
  const byAi = f.no_rise_dc >= Number(C.rule('stuck.ai_coachings_without_rise'));
  const byDays = daysNoRise >= Number(C.rule('stuck.days_without_rise')) && observedRecently(state, at, C);
  if (!byAi && !byDays) return;
  const last = state.last_escalation[f.skill];
  if (last && daysBetween(last, at) < Number(C.rule('stuck.repeat_after_days'))) return;
  state.last_escalation[f.skill] = at;
  events.push(event(C.rule('stuck.action'), f.skill, at, {
    reason: byAi && byDays ? 'both' : byAi ? 'ai_coachings' : 'days',
    ai_coachings: f.no_rise_dc, days_without_rise: daysNoRise, days_on_focus: daysBetween(f.since, at),
    level_at_start: f.level_at_start, level_now: level,
    coach_ref: null, // resolved by a later step; v1 never contacts anyone
    sent: false,
  }));
  if (C.rule('coach_window.enabled')) {
    state.coach_window = { skill: f.skill, opened_at: at, reports: 0, level_at_open: level };
    f.no_rise_dc = 0; // the clocks restart with the coach's cycle
    f.no_rise_sessions = 0;
    f.no_rise_since = at;
    events.push(event('coach_window_opened', f.skill, at, { window_reports: Number(C.rule('coach_window.reports')), window_days: Number(C.rule('coach_window.days')), level_now: level }));
  }
}

/** The coach window ran out with no rise (reports or days): the skill rests and the focus moves on. Returns the rested skill. */
function checkCoachWindow(state, at, C, events) {
  const w = state.coach_window;
  const f = state.focus;
  if (!w || !f || f.skill !== w.skill) return null;
  const reports = w.reports >= Number(C.rule('coach_window.reports'));
  const days = daysBetween(w.opened_at, at) >= Number(C.rule('coach_window.days'));
  if (!reports && !days) return null;
  events.push(event('skill_rested', f.skill, at, {
    reason: reports ? 'reports' : 'days', reports: w.reports, days: daysBetween(w.opened_at, at), level_now: w.level_at_open, level_at_start: f.level_at_start,
  }));
  state.rested[f.skill] = { at, seq: state.focus_seq };
  state.coach_window = null;
  state.focus = null;
  return f.skill;
}

/** Time: no AI coaching (DC) in `inactivity.days_without_dc` days. */
function checkInactivity(state, at, C, events) {
  const x = C.rule('inactivity.days_without_dc');
  if (x === null || x === undefined) return;
  const ref = state.last_dc_at || state.first_seen_at;
  if (!ref) return;
  const days = daysBetween(ref, at);
  if (days < Number(x)) return;
  if (state.last_inactive_at && daysBetween(state.last_inactive_at, at) < Number(C.rule('inactivity.repeat_after_days'))) return;
  state.last_inactive_at = at;
  events.push(event('inactive', null, at, { days_since_dc: days, last_dc_at: state.last_dc_at, days_threshold: Number(x), sent: false }));
}

/** One new FICO report for one teacher. Reports must arrive in date order (replay sorts; a late one is skipped). */
function step(prevState, report, config) {
  const C = prepareConfig(config);
  if (prevState.recent_ids.includes(report.report_id)) return { state: prevState, events: [], standings: standingsFromState(prevState, C), skipped: 'duplicate' };
  if (prevState.last_report_at && ts(report.report_at) < ts(prevState.last_report_at)) return { state: prevState, events: [], standings: standingsFromState(prevState, C), skipped: 'out_of_order' };

  const state = norm(clone(prevState));
  const events = [];
  const at = report.report_at;
  state.n_reports += 1;
  state.last_report_at = at;
  if (!state.first_seen_at) state.first_seen_at = at;
  if (report.source === 'dc') { state.last_dc_at = at; state.last_inactive_at = null; }
  state.recent_ids = [...state.recent_ids, report.report_id].slice(-20);
  const added = standing.addReadings(C, state.readings, report);
  const standings = standingsFromState(state, C);

  handleRegressions(state, standings, at, C, events);

  let leftSkill = null; // a skill that stopped being the focus this step (cleared or rested)
  let speaksToFocus = false;
  if (state.focus) {
    speaksToFocus = added.some((r) => r.skill_code === state.focus.skill);
    if (speaksToFocus) leftSkill = trackFocus(state, standings, report, at, C, events);
  }
  if (state.focus && speaksToFocus) leftSkill = checkCoachWindow(state, at, C, events) || leftSkill;
  if (!state.focus) pickIfNone(state, standings, at, C, events, leftSkill);
  else if (speaksToFocus) maybeNudge(state, at, C, events);

  maybeEscalate(state, standings, at, C, events);
  if (state.grace > 0) state.grace -= 1;
  return { state, events, standings };
}

/**
 * Time alone (no report), evaluated at `nowIso`: a confirmed rise whose days are up is cleared, a coach window that ran out
 * rests its skill, a stuck focus is escalated, a nudge is due by days, and an inactive teacher is flagged. Calling it twice
 * with the same state and time gives the same answer, so a nightly job can be re-run.
 */
function tick(prevState, nowIso, config) {
  const C = prepareConfig(config);
  const state = norm(clone(prevState));
  const events = [];
  if (!state.first_seen_at) state.first_seen_at = nowIso;
  const standings = standingsFromState(state, C);
  let leftSkill = null;

  const f = state.focus;
  if (f && f.rise_at !== null && !state.grace) {
    const level = levelOf(standings, f.skill);
    if (level !== null && level >= f.target_level
      && f.rise_confirmed >= Number(C.rule('hold.sessions_after_rise')) && daysBetween(f.since, nowIso) >= Number(C.rule('hold.min_days_on_focus'))) {
      leftSkill = clearFocus(state, level, nowIso, events);
    }
  }
  if (state.focus) leftSkill = checkCoachWindow(state, nowIso, C, events) || leftSkill;
  if (!state.focus && leftSkill) pickIfNone(state, standings, nowIso, C, events, leftSkill);

  maybeEscalate(state, standings, nowIso, C, events);
  nudgeByDays(state, nowIso, C, events);
  checkInactivity(state, nowIso, C, events);
  return { state, events, standings };
}

/**
 * The skill set or a map changed (a new config version): keep the teacher steady. Old skill codes are mapped to new ones
 * (`skillMap`, identity for any code not in it); focus, clocks, cleared marks, queue, rested and spacing history are carried,
 * and the focus may not switch for `recalibration.grace_reports` reports. Pure; the caller re-reads the history under the
 * new map into `readings` if it needs to.
 */
function carryState(prevState, config, opts = {}) {
  const C = prepareConfig(config);
  const map = opts.skillMap || {};
  const m = (code) => (Object.prototype.hasOwnProperty.call(map, code) ? map[code] : code);
  const state = norm(clone(prevState));
  const remap = (obj) => { const out = {}; for (const [k, v] of Object.entries(obj)) out[m(k)] = v; return out; };
  const focusBefore = state.focus ? state.focus.skill : null;

  const readings = {};
  for (const [k, list] of Object.entries(state.readings)) {
    const to = m(k);
    readings[to] = (readings[to] || []).concat(list);
  }
  const window = Number(C.rule('standing.window_reports'));
  for (const k of Object.keys(readings)) {
    readings[k].sort((a, b) => Date.parse(a.read_at) - Date.parse(b.read_at));
    if (readings[k].length > window) readings[k].splice(0, readings[k].length - window);
  }
  state.readings = readings;
  if (state.focus) state.focus.skill = m(state.focus.skill);
  state.cleared = remap(state.cleared);
  state.queue = [...new Set(state.queue.map(m))];
  state.queue_meta = remap(state.queue_meta);
  state.rested = remap(state.rested);
  state.slips = remap(state.slips);
  state.last_escalation = remap(state.last_escalation);
  if (state.coach_window) state.coach_window.skill = m(state.coach_window.skill);
  state.carried_from = opts.from || null;
  state.grace = Number(C.rule('recalibration.grace_reports')) || 0;

  const at = opts.at || state.last_report_at || new Date(0).toISOString();
  const events = [event('recalibrated', null, at, {
    from: opts.from || null, to: opts.to || null, skill_map: map, grace_reports: state.grace,
    focus_before: focusBefore, focus_after: state.focus ? state.focus.skill : null,
  })];
  return { state, events, standings: standingsFromState(state, C) };
}

module.exports = { prepareConfig, initialState, norm, step, tick, carryState, standingsFromState, RULE_OF };
