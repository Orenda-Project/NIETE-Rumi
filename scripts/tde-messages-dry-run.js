#!/usr/bin/env node
'use strict';
/**
 * tde-messages-dry-run.js — what one test teacher's account would get from the TDE messages, tonight and on Saturday (queue #492).
 *
 * READ-ONLY: only HTTP GET against the project's REST layer (the key is read from the env file and never printed); no database write, no
 * WhatsApp send, no ledger row. It runs tonight's tick for that one teacher in memory (act off, as on prod today: the tick is not even deployed
 * there), feeds its events to the messages job in `dry` mode, then renders the three messages as samples so the wording can be read.
 *
 *   node scripts/tde-messages-dry-run.js --env NIETE-Rumi/.env.prod --phone-suffix <digits> --out <dir> [--journey-draft file.json] [--now ISO]
 * Output: <out>/dry-run-<pkt date>.md and .json
 */
const fs = require('fs');
const path = require('path');

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > -1 ? process.argv[i + 1] : d; };
const ENV = arg('env');
const SUFFIX = arg('phone-suffix');
const OUT = arg('out');
if (!ENV || !SUFFIX || !OUT) { console.error('usage: --env <file> --phone-suffix <digits> --out <dir> [--journey-draft f.json] [--now ISO]'); process.exit(64); }
if (!/^\d{6,12}$/.test(SUFFIX)) { console.error('phone suffix must be digits'); process.exit(64); }

const root = path.join(__dirname, '..');
const envText = fs.readFileSync(ENV, 'utf8');
const envVal = (k) => (envText.match(new RegExp(`^${k}=(.*)$`, 'm')) || [])[1]?.replace(/^"|"$/g, '').trim();
const URL_ = envVal('SUPABASE_URL');
const KEY = envVal('SUPABASE_SERVICE_ROLE_KEY');
if (!URL_ || !KEY) { console.error('env file has no SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY'); process.exit(1); }

/** GET only. A table that does not exist (not migrated on this database) is `null`, said in the report. */
async function get(q) {
  const res = await fetch(`${URL_}/rest/v1/${q}`, { method: 'GET', headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } });
  if (res.status === 404 || res.status === 400) { const b = await res.json().catch(() => ({})); if (/relation|schema cache|does not exist/i.test(JSON.stringify(b))) return null; throw new Error(`GET ${q.split('?')[0]} ${res.status}`); }
  if (!res.ok) throw new Error(`GET ${q.split('?')[0]} ${res.status}`);
  return res.json();
}

const { memoryStore } = require(path.join(root, 'bot/shared/services/teacher-development/tde-tick-memory-store'));
const { tickTeacher } = require(path.join(root, 'bot/shared/services/teacher-development/tde-tick.service'));
const { withLiveRules } = require(path.join(root, 'bot/shared/services/teacher-development/tde-tick-defaults'));
const { toReport, FRAMEWORKS, STATUSES } = require(path.join(root, 'bot/shared/services/teacher-development/tick-reports'));
const messages = require(path.join(root, 'bot/shared/services/teacher-development/messages/tde-messages.service'));
const { memoryMessagesStore } = require(path.join(root, 'bot/shared/services/teacher-development/messages/messages-memory-store'));
const { compose } = require(path.join(root, 'bot/shared/services/teacher-development/messages/compose'));
const { weekOf } = require(path.join(root, 'bot/shared/services/coaching/weekly-report/week'));
const { pktDate } = require(path.join(root, 'bot/shared/services/nudges/pkt-time'));
const { NAMES } = require(path.join(root, 'bot/shared/templates/tde-messages.template'));

const VERSION = 'live-1';
const tickNow = new Date(arg('now', '2026-12-17T03:00:00+05:00'));
const msgNow = new Date(`${pktDate(tickNow)}T10:00:00+05:00`);
const satNow = (() => { const d = new Date(msgNow); while (new Intl.DateTimeFormat('en', { weekday: 'short', timeZone: 'Asia/Karachi' }).format(d) !== 'Sat') d.setUTCDate(d.getUTCDate() + 1); return d; })();

(async () => {
  const lines = [];
  const say = (s = '') => lines.push(s);
  const [teacher] = (await get(`users?select=id,name,preferred_language&phone_number=like.*${SUFFIX}&deleted_at=is.null&limit=2`)) || [];
  if (!teacher) throw new Error('no teacher with that phone suffix');
  const id = teacher.id;
  const settings = Object.fromEntries(((await get('app_settings?select=key,value&key=in.(tde_live,tde_act,tde_messages)')) || []).map((r) => [r.key, r.value]));
  const enrol = await get(`tde_enrolments?select=config_version,since,is_active&teacher_id=eq.${id}`);
  const skills = (await get(`tde_skills?select=code,name_en,name_ur&config_version=eq.${VERSION}`)) || [];
  const rows = (await get(`coaching_sessions?select=id,user_id,framework,observer_user_id,analysis_data,analysis_completed_at,completed_at,created_at,duplicate_of_session_id&user_id=eq.${id}&status=in.(${STATUSES.join(',')})&framework=in.(${FRAMEWORKS.join(',')})&analysis_data=not.is.null&duplicate_of_session_id=is.null&order=created_at.asc&limit=1000`)) || [];
  const reports = rows.map(toReport).filter(Boolean);
  const week = weekOf(satNow);
  const training = (await get(`teacher_training_progress?select=module_id&user_id=eq.${id}&completed_at=gte.${week.fromIso}&completed_at=lt.${week.toIso}`)) || [];
  const nudges = (await get(`teacher_nudges?select=kind,status,nudge_date&user_id=eq.${id}&nudge_date=gte.${new Date(msgNow.getTime() - 7 * 864e5).toISOString().slice(0, 10)}`)) || [];

  // live-1 as the migrations build it on prod: S1 only, fico_v6 D5 -> S1, the v1 bands and weights, the tick's rules
  const v1 = JSON.parse(fs.readFileSync(path.join(root, 'tests/teacher-development/fixtures/config_v1.json'), 'utf8'));
  const config = withLiveRules({
    ...v1, version: VERSION,
    skills: [{ code: 'S1', name_en: 'Children Questioning', rank: 1 }],
    indicator_skill_map: [{ rubric: 'fico_v6', indicator: 'D5', skill_code: 'S1', weight: 1 }],
    training_skill_map: [],
  });
  const tstore = memoryStore({ config, version: VERSION, enrolled: [id], reports: { [id]: reports } });
  const night = await tickTeacher({ store: tstore, config, version: VERSION, teacherId: id, now: tickNow, act: false, runId: 'dry-492', historySince: '2026-10-06' });
  const events = night.events.map((e) => ({ ...e, teacher_id: id }));
  const snap = [...tstore.db.snapshots.values()][0];

  const draft = arg('journey-draft') ? JSON.parse(fs.readFileSync(arg('journey-draft'), 'utf8')) : null;
  const rules = draft ? [{ rule_key: 'messages.journey.s1', rule_value: draft }] : [];
  const mk = (mode, extra = {}) => memoryMessagesStore({
    settings: { tde_live: { on: true, config_version: VERSION }, tde_messages: { mode, teachers: [id], templates: NAMES }, ...extra },
    rules, enrolled: [id], events, skills, teachers: { [id]: teacher }, nudges: { [id]: nudges },
    week: { [id]: { sessions: rows.filter((r) => r.created_at >= week.fromIso && r.created_at < week.toIso).map((r) => ({ observer_user_id: r.observer_user_id })), trainingDone: training.length, now: snap ? { skill_code: snap.skill_code, standings: snap.standings } : null, then: null } },
  });
  const noClaim = async () => 'owner';
  const tonight = await messages.run({ now: msgNow, store: mk('dry'), claim: noClaim, redis: {}, sender: async () => { throw new Error('dry run must not send'); } });
  const saturday = await messages.run({ now: satNow, store: mk('dry'), claim: noClaim, redis: {}, sender: async () => { throw new Error('dry run must not send'); } });

  const first = String(teacher.name || '').trim().split(/\s+/)[0] || '(no name)';
  say(`# TDE messages: dry run for one test account (queue #492)`);
  say(`Read-only (GET), nothing sent, nothing written. Tick run in memory as of ${tickNow.toISOString()} (act off, the state on prod today).`);
  say(`Teacher: first name "${first}", preferred language ${teacher.preferred_language || '(unset: English)'}, ${reports.length} genuine report(s) in the engine's window.`);
  say(`Prod state read: tde_live=${JSON.stringify(settings.tde_live ?? null)} · tde_act=${JSON.stringify(settings.tde_act ?? null)} · tde_messages=${JSON.stringify(settings.tde_messages ?? null)} (null = row/table not on this database yet) · enrolment=${JSON.stringify(enrol)}`);
  say(`Journey text for S1: ${draft ? 'DRAFT from the file given (not on any database, wording is the operator\'s)' : 'none: the focus-start message would be skipped (no_journey_text)'}.`);
  say();
  say(`## Tonight's tick (${pktDate(tickNow)} 03:00 PKT) for this teacher`);
  say(night.events.length ? night.events.map((e) => `- ${e.event_type} ${e.skill_code || ''} (${e.rule_key})`).join('\n') : '- no events (no focus change tonight)');
  say(`- focus after the tick: ${night.focus || 'none'}`);
  say();
  say(`## What the messages job would do tonight (${pktDate(msgNow)} 10:00 PKT, mode dry)`);
  const show = (items) => (items.length ? items.map((i) => `- ${i.kind} (${i.key}): ${i.skip ? `SKIP ${i.skip}` : `${i.template} / ${i.language}\n  params: ${JSON.stringify(i.params)}`}`).join('\n') : '- nothing to send');
  say(show(tonight.items.filter((i) => i.kind !== 'week_end')));
  say();
  say(`## Saturday preview (${pktDate(satNow)} 10:00 PKT): the week-end message with the week so far`);
  say(show(saturday.items.filter((i) => i.kind === 'week_end')));
  say();
  say(`## Samples of all three messages for this account (made-up facts, to read the wording)`);
  const S1 = skills.find((s) => s.code === 'S1') || { code: 'S1', name_en: 'Children Questioning', name_ur: null };
  const next = { code: 'S2', name_en: 'Wait Time (sample)', name_ur: null };
  for (const lang of ['en', 'ur']) {
    const t = { ...teacher, preferred_language: lang };
    say(`### ${lang}`);
    for (const [kind, facts] of [
      ['focus_start', { skill: S1, journey: draft }],
      ['week_end', { week, skill: S1, counts: { dc: 2, hitl: 1, training: 1 }, progress: 'up' }],
      ['focus_close', { skill: S1, outcome: 'cleared', days: 23, reports: 4, next }],
      ['focus_close', { skill: S1, outcome: 'rested', days: 21, reports: 2, next: null }],
    ]) {
      const m = compose({ kind, teacher: t, facts });
      say(`- ${kind}: ${m.skip ? `SKIP ${m.skip}` : `${m.template} ${JSON.stringify(m.components[0].parameters.map((p) => p.text))}`}`);
    }
  }
  fs.mkdirSync(OUT, { recursive: true });
  const base = path.join(OUT, `dry-run-${pktDate(tickNow)}`);
  fs.writeFileSync(`${base}.md`, `${lines.join('\n')}\n`);
  fs.writeFileSync(`${base}.json`, JSON.stringify({ tickNow, events: night.events, tonight, saturday }, null, 2));
  console.log(`wrote ${base}.md`);
})().catch((e) => { console.error(`dry run failed: ${e.message}`); process.exit(1); });
