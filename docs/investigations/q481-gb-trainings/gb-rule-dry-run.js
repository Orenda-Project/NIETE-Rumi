'use strict';
// READ-ONLY dry run of the region rule against a real database (GET reads only; nothing is written).
// Run from the repo root: node docs/investigations/q481-gb-trainings/gb-rule-dry-run.js .env.prod
const fs = require('fs');
const { createClient } = require('../../../bot/node_modules/@supabase/supabase-js');
const { gateTeacherScopes } = require('../../../bot/shared/services/training/vendor-band-gate.service');
const env = Object.fromEntries(fs.readFileSync(process.argv[2] || '.env.prod', 'utf8').split('\n').filter(l => /^[A-Z_]+=/.test(l))
  .map(l => [l.split('=')[0], l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]));
const sb = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
(async () => {
  const keyOf = new Map((await sb.from('training_vendors').select('id,key')).data.map(v => [v.id, v.key]));
  const users = [];
  for (const q of [sb.from('users').select('id,region,source').eq('region', 'Gilgit-Baltistan'), sb.from('users').select('id,region,source').eq('source', 'main_rumi_gb')]) users.push(...(await q).data);
  const gb = [...new Map(users.map(u => [u.id, u])).values()];
  // a control group: ICT users holding the same programmes
  const ict = (await sb.from('users').select('id,region').in('region', ['Sihala', 'Urban-I', 'Tarnol']).limit(300)).data;
  for (const [label, group] of [['GB', gb], ['ICT control', ict]]) {
    const tally = {}; let n = 0;
    for (const u of group) {
      const { data: a } = await sb.from('teacher_training_assignments').select('program_id').eq('user_id', u.id).eq('is_active', true);
      if (!a || !a.length) continue;
      const { data: scopes } = await sb.from('training_program_scopes').select('program_id,vendor_id,level_ids').in('program_id', a.map(x => x.program_id));
      const before = [...new Set(scopes.map(s => keyOf.get(s.vendor_id)))].sort().join('+');
      const after = [...new Set((await gateTeacherScopes(sb, u.id, scopes)).map(s => keyOf.get(s.vendor_id)))].sort().join('+');
      const k = `${before}  ->  ${after}`; tally[k] = (tally[k] || 0) + 1; n++;
    }
    console.log(`${label}: ${n} users with an active assignment (before -> after the rule)`); console.log(tally);
  }
})().catch(e => { console.error(e.message); process.exit(1); });
