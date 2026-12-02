'use strict';
/**
 * engine.js — the skill developing engine (bd-epxj54.3). Isolated and pure:
 *   step(state, report, config) -> { state, events, standings }
 * No database, no clock, no network, no sends. Every parameter is read from the config (the tde_* config tables,
 * shaped like config_v1.json), never from a constant here. Events are DRY RUN only: they are logged for the
 * operator to watch; nothing reaches a teacher or a coach (v1; prepareConfig refuses `events.dry_run` = false).
 *
 * Rules (plan v4, 2 Dec; each is a row in tde_engine_rules):
 *  - focus pick: lowest band first, rank (hierarchy) breaks ties; a skill needs `standing.min_reports_to_act`
 *    readings of its own; only bands <= `focus.candidate_max_level`; a skill with no data is never picked.
 *  - hold: no switch until the focus skill is `hold.rise_bands` above where it began, held for
 *    `hold.sessions_after_rise` more reports, and `hold.min_days_on_focus` days on focus. Then it is cleared.
 *  - regression: a cleared skill that falls `regression.min_drop_bands` below the best band it was cleared at is
 *    queued and taken (by rank) after the current focus clears. Cleared skills are not re-picked otherwise.
 *  - stuck: no rise for `stuck.days_without_rise` days OR `stuck.ai_coachings_without_rise` AI coachings -> an
 *    `escalate_coach` event (who the coach is is resolved later; nothing is sent), then quiet for `stuck.repeat_after_days`.
 *  - nudge: after `nudge.after_sessions_without_rise` reports on the focus without a rise -> `nudge_training`
 *    with the mapped courses (not offered before), at most `nudge.max_per_skill` per focus.
 *
 * State is plain JSON (it is stored in tde_focus.state), so a job can load it, step one new report, and save it.
 * A "session on the focus" is a report that gave the focus skill a reading; a report that cannot speak to the
 * skill (indicators N/A) is not one.
 */
const standing = require('./standing');

const DAY = 86400000;
const ts = (iso) => Date.parse(iso);
const clone = (o) => JSON.parse(JSON.stringify(o));
const daysBetween = (fromIso, toIso) => Math.floor((ts(toIso) - ts(fromIso)) / DAY);

const prepareConfig = standing.prepareConfig;

function initialState() {
  return {
    v: 1,
    n_reports: 0,
    last_report_at: null,
    recent_ids: [],
    readings: {}, // skill -> last `standing.window_reports` readings
    focus: null, // see newFocus
    cleared: {}, // skill -> { level, at } the best band it was cleared at
    queue: [], // regressions waiting for the current focus to clear
    last_escalation: {}, // skill -> ISO of the last escalate_coach
    no_focus_reason: null, // last no_focus reason logged (so it is logged once, not every report)
  };
}

function standingsFromState(state, C) {
  return standing.standingsFromReadings(prepareConfig(C), state.readings);
}

const event = (type, skill, at, payload) => ({ event_type: type, skill_code: skill || null, event_at: at, dry_run: true, payload });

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

/** Who to work on next: the regression queue first (lowest rank), then the normal pick. Returns { skill, level, via, candidates } or { none: reason }. */
function chooseNext(state, standings, C) {
  const maxLevel = Number(C.rule('focus.candidate_max_level'));
  const minReports = Number(C.rule('standing.min_reports_to_act'));
  const byCode = Object.fromEntries(standings.map((s) => [s.skill_code, s]));

  // 1. a regression that is still a problem
  const queued = [...state.queue].sort((a, b) => C.rank[a] - C.rank[b]);
  for (const code of queued) {
    const s = byCode[code];
    state.queue = state.queue.filter((q) => q !== code);
    if (s && s.level !== null && s.level <= maxLevel) return { skill: code, level: s.level, via: 'return_queue', candidates: [] };
    // it recovered (or lost its data) while waiting: drop it from the queue and carry on
  }

  // 2. the normal pick
  const eligible = [];
  let sawNeedWithTooFewReports = false;
  for (const s of standings) {
    if (s.level === null) continue; // no data: never picked
    if (Object.prototype.hasOwnProperty.call(state.cleared, s.skill_code)) continue; // cleared: back only via the queue
    if (s.level > maxLevel) continue;
    if (s.n_reports < minReports) { sawNeedWithTooFewReports = true; continue; }
    eligible.push(s);
  }
  if (!eligible.length) {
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
  state.no_focus_reason = null;
  const pickRule = C.rule('focus.pick');
  if (from) {
    events.push(event('focus_switched', next.skill, at, { from, level: next.level, reason: next.via === 'return_queue' ? 'return_queue' : 'new_pick', pick: pickRule, candidates: next.candidates }));
  } else {
    events.push(event('focus_set', next.skill, at, { level: next.level, reason: pickRule, candidates: next.candidates }));
  }
}

function pickIfNone(state, standings, at, C, events, from) {
  if (state.focus) return;
  const next = chooseNext(state, standings, C);
  if (next.none) {
    if (state.no_focus_reason !== next.none) {
      state.no_focus_reason = next.none;
      events.push(event('no_focus', null, at, { reason: next.none, previous_focus: from || null }));
    }
    return;
  }
  setFocus(state, next, at, C, events, from);
}

/** Cleared skills that slipped: queue them (a focus is active) or free them for the normal pick (no focus). Others ratchet up. */
function handleRegressions(state, standings, at, C, events) {
  if (!C.rule('regression.queue_cleared_skill_drop')) return;
  const minDrop = Number(C.rule('regression.min_drop_bands'));
  for (const code of Object.keys(state.cleared).sort((a, b) => C.rank[a] - C.rank[b])) {
    const now = levelOf(standings, code);
    const was = state.cleared[code].level;
    if (now === null) continue;
    if (was - now >= minDrop) {
      delete state.cleared[code];
      if (state.focus) {
        state.queue.push(code);
        events.push(event('regression_queued', code, at, { cleared_level: was, level_now: now, drop_bands: was - now, current_focus: state.focus.skill }));
      }
      // no focus: it simply competes in the normal pick again
    } else if (now > was) {
      state.cleared[code].level = now; // remember the best band reached
    }
  }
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
    if (f.rise_at === null) { f.rise_at = at; f.rise_confirmed = 0; } else { f.rise_confirmed += 1; }
    const needed = Number(C.rule('hold.sessions_after_rise'));
    const minDays = Number(C.rule('hold.min_days_on_focus'));
    const days = daysBetween(f.since, at);
    if (f.rise_confirmed >= needed && days >= minDays) {
      events.push(event('focus_cleared', f.skill, at, { level_at_start: f.level_at_start, level_now: level, days_on_focus: days, sessions: f.sessions }));
      state.cleared[f.skill] = { level, at };
      const from = f.skill;
      state.focus = null;
      return from; // caller picks the next focus
    }
    events.push(event('focus_hold', f.skill, at, {
      reason: f.rise_confirmed < needed ? 'confirming_rise' : 'min_days',
      level_now: level, confirmed: f.rise_confirmed, needed, days_on_focus: days, days_needed: minDays,
    }));
    return null;
  }
  // no rise (or the rise was lost)
  f.rise_at = null;
  f.rise_confirmed = 0;
  f.no_rise_sessions += 1;
  if (report.source === 'dc') f.no_rise_dc += 1;
  return null;
}

function maybeNudge(state, at, C, events) {
  const f = state.focus;
  if (!f || f.rise_at !== null || f.no_rise_sessions === 0) return;
  const max = Number(C.rule('nudge.max_per_skill'));
  const after = Number(C.rule('nudge.after_sessions_without_rise'));
  if (f.nudges.length >= max || f.no_rise_sessions < after * (f.nudges.length + 1)) return;
  const offered = new Set(f.nudges.flatMap((n) => n.courses));
  const courses = (C.training[f.skill] || []).filter((c) => !offered.has(c)).slice(0, Number(C.rule('nudge.courses_per_nudge')));
  if (!courses.length) return;
  f.nudges.push({ at, courses });
  events.push(event(C.rule('nudge.action'), f.skill, at, {
    courses, nudge_no: f.nudges.length, sessions_without_rise: f.no_rise_sessions, level_at_start: f.level_at_start,
    track_review: !!C.rule('nudge.track_review'), sent: false,
  }));
}

function maybeEscalate(state, standings, at, C, events) {
  const f = state.focus;
  if (!f) return;
  const level = levelOf(standings, f.skill);
  if (level === null || level >= f.target_level) return; // rising: not stuck
  const daysNoRise = daysBetween(f.no_rise_since, at);
  const byAi = f.no_rise_dc >= Number(C.rule('stuck.ai_coachings_without_rise'));
  const byDays = daysNoRise >= Number(C.rule('stuck.days_without_rise'));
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
}

/** One new FICO report for one teacher. Reports must arrive in date order (replay sorts; a late one is skipped). */
function step(prevState, report, config) {
  const C = prepareConfig(config);
  if (prevState.recent_ids.includes(report.report_id)) return { state: prevState, events: [], standings: standingsFromState(prevState, C), skipped: 'duplicate' };
  if (prevState.last_report_at && ts(report.report_at) < ts(prevState.last_report_at)) return { state: prevState, events: [], standings: standingsFromState(prevState, C), skipped: 'out_of_order' };

  const state = clone(prevState);
  const events = [];
  const at = report.report_at;
  state.n_reports += 1;
  state.last_report_at = at;
  state.recent_ids = [...state.recent_ids, report.report_id].slice(-20);
  const added = standing.addReadings(C, state.readings, report);
  const standings = standingsFromState(state, C);

  handleRegressions(state, standings, at, C, events);

  let clearedSkill = null;
  let speaksToFocus = false;
  if (state.focus) {
    speaksToFocus = added.some((r) => r.skill_code === state.focus.skill);
    if (speaksToFocus) clearedSkill = trackFocus(state, standings, report, at, C, events);
  }
  if (!state.focus) pickIfNone(state, standings, at, C, events, clearedSkill);
  else if (speaksToFocus) maybeNudge(state, at, C, events);

  maybeEscalate(state, standings, at, C, events);
  return { state, events, standings };
}

/** Time alone (no report): can only escalate a stuck focus. `nowIso` is the evaluation time. */
function tick(prevState, nowIso, config) {
  const C = prepareConfig(config);
  const state = clone(prevState);
  const events = [];
  const standings = standingsFromState(state, C);
  maybeEscalate(state, standings, nowIso, C, events);
  return { state, events, standings };
}

module.exports = { prepareConfig, initialState, step, tick, standingsFromState };
