// coach-visit-recs — CPV01–CPV03 (queue #490, PR #6956): the TDE's recommended HITL visits on the coach app. The nightly
// tick writes one open row per teacher in tde_visit_recommendations; GET /api/portal/coach/visit-recs shows the rows of
// HER patch, and Home's "Visits recommended" section draws them. Dark by default: app_settings tde_visits decides per
// leader, and tde_live (the TDE kill switch) must be on too. The row is seeded here as the tick leaves it (the tick
// itself is unit-tested: tests/teacher-development/*visit*). When this run's database predates the TDE tables, the repo's
// own migrations are applied first (TDE_MIGRATIONS). Every switch is put back; seeded rows go.
'use strict';
const fs = require('fs');
const path = require('path');
const { DEMO, MODES, expect, asRole, watch, setFlags } = require('../lib.cjs');

const ROOT = path.resolve(__dirname, '..', '..', '..', '..');
const FULL = { portal_coach_school_card: true, portal_coach_full_app: true, portal_coach_flow_v2: true };
const KEYS = ['tde_visits', 'tde_live'];
const e164 = (p) => '92' + p.slice(1);
const q = (s) => (s === null || s === undefined ? 'null' : "'" + String(s).replace(/'/g, "''") + "'");
const getJson = (page, url) => page.evaluate((u) => fetch(u, { credentials: 'include' }).then((r) => r.json()).catch(() => null), url);

// This lane's database is built from supabase/baseline (a sandbox schema dump) that predates the TDE tables, so they are
// made here from the repo's own migrations, in date order, when missing. Each is idempotent (IF NOT EXISTS / ON CONFLICT).
const TDE_MIGRATIONS = ['2026-12-03-tde-config.sql', '2026-12-11-tde-enrolments.sql', '2026-12-16-tde-tick.sql', '2026-12-16-tde-visits.sql'];
async function ensureTable(ctx) {
  if (await ctx.sql("select to_regclass('public.tde_visit_recommendations') is not null") === 't') return 'present';
  for (const f of TDE_MIGRATIONS) {
    // the tick and visits migrations hang their rules on the live-1 version, which production got from the operator's
    // seed (2026-12-11-tde-live-seed.sql: skills and maps this lane does not need); only its version row is made here
    if (f !== '2026-12-03-tde-config.sql') await ctx.sql("insert into tde_config_versions (version, active, note) values ('live-1', false, 'e2e: version row only') on conflict (version) do nothing");
    await ctx.sql(fs.readFileSync(path.join(ROOT, 'scripts/migrations', f), 'utf8'));
  }
  return 'applied ' + TDE_MIGRATIONS.join(', ');
}

async function setup(ctx, { visitsFor }) {
  const table = await ensureTable(ctx);
  const coachId = (await ctx.sql('select id from users where phone_number = ' + q(e164(DEMO.coach)))).split('\n')[0];
  expect(coachId, 'the demo coach is not in the run database');
  const [teacherId, name] = (await ctx.sql("select u.id, u.name from leader_schools l join schools s on l.school_id = s.id or 'niete:' || s.emis = l.school_ext_id"
    + " join users u on u.school_id = s.id and u.role = 'teacher' and u.deleted_at is null and u.name is not null where l.leader_user_id = " + q(coachId)
    + ' order by u.id limit 1')).split('\n')[0].split('|');
  expect(teacherId, 'the demo coach has no named teacher in her patch');
  const version = (await ctx.sql("select version from tde_config_versions order by (version = 'live-1') desc limit 1")).split('\n')[0];
  expect(version, 'no tde_config_versions row to hang the ledger row on');
  const before = {};
  for (const k of KEYS) before[k] = await ctx.sql('select value::text from app_settings where key = ' + q(k));
  const set = (k, v) => ctx.sql('insert into app_settings (key, value) values (' + q(k) + ', ' + q(JSON.stringify(v)) + "::jsonb) on conflict (key) do update set value = excluded.value, updated_at = now()");
  await set('tde_live', { on: true, config_version: version });
  await set('tde_visits', visitsFor ? { on: true, coaches: [visitsFor === 'coach' ? coachId : '00000000-0000-4000-8000-000000000000'] } : { on: false });
  await ctx.sql("delete from tde_visit_recommendations where teacher_id = " + q(teacherId));
  const rowId = (await ctx.sql("insert into tde_visit_recommendations (config_version, teacher_id, primary_reason, reasons, due_on, opened_on, last_seen_on, created_at) values ("
    + q(version) + ', ' + q(teacherId) + ", 'no_hitl', '[{\"code\":\"no_hitl\"}]'::jsonb, (now() at time zone 'Asia/Karachi')::date + 7,"
    + " (now() at time zone 'Asia/Karachi')::date, (now() at time zone 'Asia/Karachi')::date, now() - interval '1 minute') returning id")).split('\n')[0];
  const restore = async () => {
    await ctx.sql('delete from tde_visit_recommendations where id = ' + q(rowId)).catch(() => {});
    for (const k of KEYS) {
      if (before[k]) await ctx.sql('insert into app_settings (key, value) values (' + q(k) + ', ' + q(before[k]) + "::jsonb) on conflict (key) do update set value = excluded.value").catch(() => {});
      else await ctx.sql('delete from app_settings where key = ' + q(k)).catch(() => {});
    }
    await setFlags(ctx, Object.fromEntries(Object.keys(FULL).map((k) => [k, false]))).catch(() => {});
  };
  return { table, coachId, teacherId, name, rowId, restore };
}

async function signedInHome(page, ctx) {
  await setFlags(ctx, { ...MODES.coachV2, ...FULL });
  await asRole(page, ctx, 'coach', null);
  for (const end = Date.now() + 45000; ; await page.waitForTimeout(1000)) {
    const c = await getJson(page, '/api/portal/config');
    const f = c && c.features;
    if (f && f.schoolCard === true && f.coachFullApp === true) break;
    if (Date.now() > end) throw new Error('/config never turned the coach school card on');
  }
  const w = watch(page);
  await page.goto(ctx.baseUrl + '/portal/coach', { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle').catch(() => {});
  return w;
}
const healthy = (w) => { expect(!w.errors.length, 'page error: ' + w.errors[0]); expect(!w.fivexx.length, '5xx: ' + [...new Set(w.fivexx)].join(', ')); };

module.exports = [
  { id: 'CPV01', title: 'Coach app v2: with visit recommendations on for her, Home lists the teacher the TDE recommends, with the reason and due date', run: async (page, ctx) => {
    const s = await setup(ctx, { visitsFor: 'coach' });
    try {
      const w = await signedInHome(page, ctx);
      const api = await getJson(page, '/api/portal/coach/visit-recs');
      expect(api && api.on === true, 'visit-recs is off for the coach the switch lists: ' + JSON.stringify(api));
      const row = (api.rows || []).find((r) => r.name === s.name);
      expect(row && row.reason === 'no_hitl' && row.dueOn && !row.overdue, 'the seeded visit is not offered as no_hitl, due, not overdue: ' + JSON.stringify(api.rows));
      const sec = page.getByTestId('home-visit-recs').first();
      await sec.waitFor({ state: 'visible', timeout: 20000 }).catch(() => { throw new Error('Home has no "Visits recommended" section'); });
      const text = (await sec.innerText()).replace(/\s+/g, ' ');
      for (const want of ['Visits recommended', s.name, 'Not visited lately', 'Due ']) expect(text.includes(want), 'the section lacks "' + want + '": ' + text);
      expect(api.order && api.order[0] === row.teacherExtId, 'her teacher lists do not put the recommended teacher first: ' + JSON.stringify((api.order || []).slice(0, 3)));
      healthy(w);
      return { migration: s.table, section: text.slice(0, 200), row: { reason: row.reason, dueOn: row.dueOn }, orderFirst: api.order[0] === row.teacherExtId };
    } finally { await s.restore(); }
  } },

  { id: 'CPV02', title: 'Coach app v2: a recommended visit leaves Home once a coach observation of that teacher lands', run: async (page, ctx) => {
    const s = await setup(ctx, { visitsFor: 'coach' });
    let obs = null;
    try {
      obs = (await ctx.sql("insert into coaching_sessions (user_id, observer_user_id, observation_type, status, debrief_status, created_at, updated_at) values ("
        + q(s.teacherId) + ', ' + q(s.coachId) + ", 'leader_observation', 'awaiting_observer_review', 'pending', now(), now()) returning id")).split('\n')[0];
      const w = await signedInHome(page, ctx);
      const api = await getJson(page, '/api/portal/coach/visit-recs');
      expect(api && api.on === true, 'visit-recs is off: ' + JSON.stringify(api));
      expect(!(api.rows || []).some((r) => r.name === s.name), 'the visit is still offered after an observation of that teacher landed');
      await page.waitForTimeout(2000);
      const names = await page.getByTestId('visit-rec').allInnerTexts();
      expect(!names.some((t) => t.includes(s.name)), 'Home still lists the visited teacher: ' + names.join(' | '));
      const status = (await ctx.sql('select status from tde_visit_recommendations where id = ' + q(s.rowId))).split('\n')[0];
      healthy(w);
      return { offered: (api.rows || []).length, homeRows: names.length, ledgerStatus: status, note: 'the tick closes the row (status done) on its next night; the app stops offering it at once' };
    } finally {
      if (obs) await ctx.sql('delete from coaching_sessions where id = ' + q(obs)).catch(() => {});
      await s.restore();
    }
  } },

  { id: 'CPV03', title: 'Coach app v2: with visit recommendations not on for her, Home shows no Visits recommended and her lists keep their order', run: async (page, ctx) => {
    const s = await setup(ctx, { visitsFor: 'someone-else' });
    try {
      const w = await signedInHome(page, ctx);
      const api = await getJson(page, '/api/portal/coach/visit-recs');
      expect(api && api.on === false && !api.rows && !api.order, 'visit-recs answered more than { on: false } for a coach the switch does not list: ' + JSON.stringify(api));
      await page.waitForTimeout(2000);
      expect(await page.getByTestId('home-visit-recs').count() === 0, 'Home shows "Visits recommended" for a coach the switch does not list');
      healthy(w);
      return { api };
    } finally { await s.restore(); }
  } },
];
