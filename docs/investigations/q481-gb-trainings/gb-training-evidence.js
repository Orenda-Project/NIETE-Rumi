'use strict';
// q481 step 0 — READ-ONLY (GET only) evidence: what Gilgit-Baltistan users see / hold in training, on NIETE prod.
// Run from NIETE-Rumi/:  node <this file> [envfile, default .env.prod]. Reads the env file, never prints it.
const fs = require('fs');
const envFile = process.argv[2] || '.env.prod';
const env = Object.fromEntries(fs.readFileSync(envFile, 'utf8').split('\n').filter(l => /^[A-Z_]+=/.test(l))
  .map(l => [l.split('=')[0], l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]));
const URL = env.SUPABASE_URL, KEY = env.SUPABASE_SERVICE_ROLE_KEY;
async function get(path) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const r = await fetch(`${URL}/rest/v1/${path}`, { headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, Range: `${from}-${from + 999}` } });
    const j = await r.json();
    if (!Array.isArray(j)) throw new Error(path.slice(0, 60) + ' -> ' + JSON.stringify(j).slice(0, 200));
    out.push(...j);
    if (j.length < 1000) break;
  }
  return out;
}
const inList = (ids) => `in.(${ids.join(',')})`;
const chunks = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };
async function byUsers(table, select, ids, extra = '') {
  const out = [];
  for (const c of chunks(ids, 80)) out.push(...await get(`${table}?select=${select}&user_id=${inList(c)}${extra}`));
  return out;
}
const tally = (rows, f) => rows.reduce((m, r) => { const k = f(r); m[k] = (m[k] || 0) + 1; return m; }, {});
(async () => {
  const a = await get('users?select=id,role,region,source,teacher_level&region=eq.Gilgit-Baltistan');
  const b = await get('users?select=id,role,region,source,teacher_level&source=eq.main_rumi_gb');
  const users = [...new Map([...a, ...b].map(u => [u.id, u])).values()];
  console.log('GB users (region=Gilgit-Baltistan OR source=main_rumi_gb):', users.length, '| by region', JSON.stringify(tally(users, u => u.region)), '| by role', JSON.stringify(tally(users, u => u.role)), '| band', JSON.stringify(tally(users, u => JSON.stringify(u.teacher_level))));
  const ids = users.map(u => u.id);
  const vendors = await get('training_vendors?select=id,key,name');
  const programs = await get('training_programs?select=id,key');
  const vk = new Map(vendors.map(v => [v.id, v.key])), pk = new Map(programs.map(p => [p.id, p.key]));
  const scopes = await get('training_program_scopes?select=program_id,vendor_id,level_ids');
  const assigns = await byUsers('teacher_training_assignments', '*', ids);
  console.log('assignment columns:', Object.keys(assigns[0] || {}).join(','));
  const active = assigns.filter(x => x.is_active !== false && !x.revoked_at);
  console.log('GB users with >=1 assignment:', new Set(assigns.map(x => x.user_id)).size, '| rows', assigns.length, '| active', active.length);
  console.log('assignments by programme:', JSON.stringify(tally(assigns, x => pk.get(x.program_id) || x.program_id)));
  // what each GB user is offered: assignments -> scopes -> vendor
  const offered = {};
  for (const u of new Set(active.map(x => x.user_id))) {
    const progs = active.filter(x => x.user_id === u).map(x => x.program_id);
    const vs = new Set(scopes.filter(s => progs.includes(s.program_id)).map(s => vk.get(s.vendor_id)));
    const key = [...vs].sort().join('+') || '(none)';
    offered[key] = (offered[key] || 0) + 1;
  }
  console.log('GB users by providers OFFERED through active assignments:', JSON.stringify(offered));
  // work per vendor
  const levels = await get('training_levels?select=id,vendor_id'); const lv = new Map(levels.map(l => [l.id, vk.get(l.vendor_id)]));
  const courses = await get('training_courses?select=id,level_id'); const cv = new Map(courses.map(c => [c.id, lv.get(c.level_id)]));
  const modules = await get('training_modules?select=id,course_id'); const mv = new Map(modules.map(m => [m.id, cv.get(m.course_id)]));
  const prog = await byUsers('teacher_training_progress', 'user_id,module_id', ids);
  const pw = {}; for (const r of prog) { const v = mv.get(r.module_id) || '?'; (pw[v] = pw[v] || new Set()).add(r.user_id); }
  console.log('GB users with PROGRESS rows, by provider:', JSON.stringify(Object.fromEntries(Object.entries(pw).map(([k, s]) => [k, s.size]))), '| rows', JSON.stringify(tally(prog, r => mv.get(r.module_id) || '?')));
  const certs = await byUsers('training_certificates', 'user_id,level_id', ids);
  console.log('GB certificates by provider:', JSON.stringify(tally(certs, c => lv.get(c.level_id) || '?')));
  const atts = await byUsers('training_assessment_attempts', 'user_id,level_id', ids);
  console.log('GB level/exam attempts by provider:', JSON.stringify(tally(atts, c => lv.get(c.level_id) || '?')), '| users', JSON.stringify(Object.fromEntries(Object.entries(atts.reduce((m, r) => { const v = lv.get(r.level_id) || '?'; (m[v] = m[v] || new Set()).add(r.user_id); return m; }, {})).map(([k, s]) => [k, s.size]))));
  fs.writeFileSync(process.env.OUT_IDS || '/dev/null', JSON.stringify({ users: users.length }));
})().catch(e => { console.error(e); process.exit(1); });
