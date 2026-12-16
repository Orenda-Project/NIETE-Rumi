'use strict';
/**
 * debrief-pack.js — the plumbing between the engine's context pack and the debrief (queue #491, TDE v2 part 3).
 *
 *   app_settings tde_debrief_pack = {"on": true, "teachers": ["<users.id>"], "notes": false, "judge": false}     default: ABSENT = OFF
 *     on + teachers   the pack is computed for exactly those teachers (no `teachers` key, or [] = nobody: narrower than tde_act,
 *                     because this one is switched on for ONE account first)
 *     notes / judge   the coach view is also HANDED to the notes builder / the debrief judge. Their prompt text is the operator's and
 *                     is unchanged: a builder that does not read the view produces the same bytes with or without it
 *   Nothing here sends anything, writes a row, or edits a prompt. A teacher not on the list gets the debrief exactly as it was.
 *
 *   visitFocus(session)   the focus the debrief is about. A focus that changes between the visit and the debrief: the debrief keeps the
 *                         focus the visit started on (a pin never turns a focus ON; it only keeps WHICH skill).
 *   packFor(session)      { pack, view, notes, judge } or null. Fails closed: any problem is null and the debrief goes on as it was.
 *
 * The pack is built from the teacher's reports BEFORE this visit (so "last HITL" is the previous one), her last two promises
 * (previous debrief commitment: analysis_data.teacher_delivery.notes.commitment_sw; the DC commitment card: prioritized_action) and
 * the engine's config. The log line carries counts only, never an id.
 */
const { logToFile } = require('../../utils/logger');
const { cachedSwitch } = require('../settings/switch-cache');
const { pktDate } = require('../nudges/pkt-time');
const { buildPack, coachView } = require('./context-pack');

const KEY = 'tde_debrief_pack';
const TTL_MS = 30 * 1000;
const norm = (id) => String(id || '').trim().toLowerCase();
const parse = (v) => { if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch (_) { return v; } };

/** { on, teachers:Set, notes, judge, computesFor(id) } from the row's value. Anything unreadable is OFF. */
function parseSwitch(value) {
  const v = parse(value);
  const ok = !!v && typeof v === 'object' && !Array.isArray(v) && v.on === true;
  const teachers = ok && Array.isArray(v.teachers) ? new Set(v.teachers.map(norm).filter(Boolean)) : new Set();
  return { on: ok, teachers, notes: ok && v.notes === true, judge: ok && v.judge === true, computesFor: (id) => ok && teachers.has(norm(id)) };
}

// ── focus pin ───────────────────────────────────────────────────────────────────────────────────────────────────────────

const dayAfter = (day) => new Date(Date.parse(`${day}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);

/** The focus object focusFor() gives, rebuilt from what a guide recorded (guide.focus: indicator, since, since_source). */
function fromGuide(g) {
  return { indicator: g.indicator, reportVersion: 'v1', debriefVersion: 'v1', ...(g.since ? { since: g.since, sinceSource: g.since_source || 'tde' } : {}) };
}

/**
 * The focus the debrief is about: today's answer (null = no focus, the kill switch, a teacher who is not TDE's: all unchanged), kept
 * on the skill the visit started on when the engine has moved her since.
 *   1. the notes were already written (guide_snapshot.focus): a rebuild keeps them on that skill
 *   2. else the focus the engine held on the visit day (tde_tick_snapshots), for a teacher the tick acts for
 *   3. else today's answer
 */
async function visitFocus(session, deps = {}) {
  const d = { ...defaultDeps(), ...deps };
  const current = await d.focusFor(session.user_id);
  if (!current || current.sinceSource !== 'tde') return current;
  try {
    const od = (session.analysis_data && session.analysis_data.observer_debrief) || {};
    const g = od.guide_snapshot && od.guide_snapshot.focus;
    if (g && g.indicator) return g.indicator === current.indicator ? current : fromGuide(g);

    const sk = await d.skillFor(session.user_id);
    if (!sk || sk.source !== 'tde_focus' || !session.created_at) return current;
    const snap = await d.snapshotAt({ teacherId: session.user_id, version: sk.version }, dayAfter(pktDate(session.created_at)));
    const held = snap && snap.state && snap.state.focus && snap.state.focus.skill;
    if (!held || held === sk.skill) return current;
    return (await d.focusForSkill(held, snap.state.focus.since)) || current;
  } catch (err) {
    logToFile('tde_debrief_pack.pin_failed', { error: err.message }, 'warn');
    return current;
  }
}

// ── the pack ────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The two promises before this visit: the previous debrief's commitment and the newest DC commitment card. */
async function loadLastActions(client, teacherId, { excludeSessionId, beforeIso }) {
  let q = client.from('coaching_sessions')
    .select('id, created_at, observer_user_id, prioritized_action, delivery_notes:analysis_data->teacher_delivery->notes')
    .eq('user_id', teacherId).in('status', ['completed', 'observer_review_complete']);
  if (beforeIso) q = q.lt('created_at', beforeIso);
  const { data, error } = await q.order('created_at', { ascending: false }).limit(20);
  if (error) throw new Error(`coaching_sessions read failed: ${error.message || 'error'}`);
  const rows = (data || []).filter((r) => r.id !== excludeSessionId);
  const day = (r) => new Date(r.created_at).toISOString().slice(0, 10);
  const deb = rows.find((r) => r.observer_user_id && r.delivery_notes && typeof r.delivery_notes.commitment_sw === 'string' && r.delivery_notes.commitment_sw.trim());
  const dc = rows.find((r) => r.prioritized_action && typeof r.prioritized_action === 'object' && r.prioritized_action.action);
  return {
    debrief: deb ? { action: deb.delivery_notes.commitment_sw.trim(), at: day(deb), session_id: deb.id } : null,
    dc: dc ? { action: String(dc.prioritized_action.action), at: day(dc), session_id: dc.id, ...(dc.prioritized_action.indicator ? { indicator: String(dc.prioritized_action.indicator) } : {}) } : null,
  };
}

async function defaultLoad(teacherId, { excludeSessionId, beforeIso, focus }) {
  const client = require('../../config/supabase');
  const { supabaseStore } = require('./tde-tick-store');
  const { prepareConfig } = require('./standing');
  const gate = require('./tde-gate');
  const store = supabaseStore(client);
  const version = gate.liveVersion(await store.getSetting(gate.LIVE_KEY)) || gate.DEFAULT_CONFIG_VERSION;
  const config = await store.loadConfig(version);
  if (!config) throw new Error('no config for the live version');
  const since = prepareConfig(config).rule('ingest.history_since');
  const upto = beforeIso || new Date().toISOString();
  const reports = (await store.fetchReports(teacherId, { afterIso: null, uptoIso: upto, createdSinceIso: since ? `${since}T00:00:00Z` : null }))
    .filter((r) => r.report_id !== excludeSessionId);
  const lastActions = await loadLastActions(client, teacherId, { excludeSessionId, beforeIso });
  return { config, reports, lastActions, focus: focus || null };
}

const sw = cachedSwitch({
  ttlMs: TTL_MS,
  off: () => null,
  read: async () => {
    const { data, error } = await require('../../config/supabase').from('app_settings').select('value').eq('key', KEY).maybeSingle();
    if (error) throw new Error(error.message || 'app_settings read failed');
    return data ? data.value : null;
  },
  log: (err) => logToFile('tde_debrief_pack: settings read failed — pack off', { error: err.message }, 'error'),
});

function defaultDeps() {
  return {
    getSwitch: () => sw.get(),
    load: defaultLoad,
    now: () => new Date().toISOString(),
    focusFor: (id) => require('./focus-config').focusFor(id),
    skillFor: (id) => require('./tde-gate').skillFor(id),
    focusForSkill: (skill, since) => require('./tde-gate').focusForSkill(skill, since),
    snapshotAt: ({ teacherId, version }, beforeDate) => require('./tde-tick-store').supabaseStore().loadSnapshot(version, teacherId, beforeDate),
  };
}

/**
 * @param {object} session  the coaching_sessions row of the visit being debriefed
 * @param {object} [deps]   injected in tests; `focus` is the focus the debrief is about (visitFocus), so the pack and the notes agree
 * @returns {Promise<{pack:object, view:object, notes:boolean, judge:boolean}|null>}
 */
async function packFor(session, deps = {}) {
  try {
    if (!session || !session.user_id) return null;
    const d = { ...defaultDeps(), ...deps };
    const s = parseSwitch(await d.getSwitch());
    if (!s.computesFor(session.user_id)) return null;
    const input = await d.load(session.user_id, { excludeSessionId: session.id, beforeIso: session.created_at || null, focus: deps.focus || null });
    const pack = buildPack({ config: input.config, teacherId: session.user_id, reports: input.reports, focus: input.focus, lastActions: input.lastActions, visitReason: input.visitReason || null, asOf: d.now() });
    const view = coachView(pack, 'en');
    logToFile('tde_debrief_pack.built', {
      skills_with_readings: pack.skills.filter((x) => x.trend !== 'none').length,
      has_focus: !!pack.focus,
      has_last_hitl: !!pack.last_hitl_at,
      has_last_debrief_action: !!pack.last_actions.debrief,
      has_last_dc_action: !!pack.last_actions.dc,
      has_visit_reason: !!pack.visit_reason,
      to_notes: s.notes,
      to_judge: s.judge,
    });
    return { pack, view, notes: s.notes, judge: s.judge };
  } catch (err) {
    logToFile('tde_debrief_pack.failed — the debrief goes on without it', { error: err.message }, 'warn');
    return null;
  }
}

/** The coach view for the debrief JUDGE: the view when the switch has `judge` on for this teacher, else null. Never throws. */
async function judgeContext(session, deps = {}) {
  const r = await packFor(session, deps);
  return r && r.judge ? r.view : null;
}

module.exports = { KEY, parseSwitch, visitFocus, packFor, judgeContext, loadLastActions, __load: defaultLoad, _sw: sw };
