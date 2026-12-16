#!/usr/bin/env node
'use strict';
/**
 * Print the debrief context pack for one teacher (queue #491). Read-only: it reads the environment's own database and writes nothing.
 *   node bot/scripts/tde-debrief-pack.js --teacher <users.id> [--session <coaching_sessions.id>] [--raw]
 * Default output is the coach view (what a notes builder or the judge would be handed). --raw adds the pack with band numbers: for
 * the operator and for tests, never for a coach. Ignores the tde_debrief_pack switch (it is for looking, not for serving).
 */
require('dotenv').config();
const arg = (n) => { const i = process.argv.indexOf(`--${n}`); return i > -1 ? process.argv[i + 1] : null; };

(async () => {
  const teacher = arg('teacher');
  if (!teacher) { console.error('usage: tde-debrief-pack.js --teacher <users.id> [--session <id>] [--raw]'); process.exit(2); }
  const client = require('../shared/config/supabase');
  const dp = require('../shared/services/teacher-development/debrief-pack');
  const { buildPack, coachView } = require('../shared/services/teacher-development/context-pack');
  let session = { id: null, user_id: teacher, created_at: null };
  const sid = arg('session');
  if (sid) {
    const { data, error } = await client.from('coaching_sessions').select('id, user_id, created_at, analysis_data').eq('id', sid).single();
    if (error || !data) { console.error('session not found'); process.exit(1); }
    if (String(data.user_id).toLowerCase() !== teacher.toLowerCase()) { console.error('that session is not this teacher\'s'); process.exit(1); }
    session = data;
  }
  const focus = await dp.visitFocus(session);
  const input = await dp.__load(teacher, { excludeSessionId: session.id, beforeIso: session.created_at, focus });
  const pack = buildPack({ config: input.config, teacherId: teacher, reports: input.reports, focus: input.focus, lastActions: input.lastActions, asOf: new Date().toISOString() });
  console.log(JSON.stringify(process.argv.includes('--raw') ? { view: coachView(pack), pack } : coachView(pack), null, 2));
  process.exit(0);
})().catch((e) => { console.error(`failed: ${e.message}`); process.exit(1); });
