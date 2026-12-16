#!/usr/bin/env node
'use strict';
/**
 * q484 — seeds the prompt store with the Digital Coach's prompts exactly as they are in code (see
 * shared/services/prompts/dc-seed.js). Dry run by default.
 *
 *   set -a; . ./.env.sandbox; set +a
 *   node scripts/seed-dc-prompts.js --target sandbox            # what it would do
 *   node scripts/seed-dc-prompts.js --target sandbox --apply    # do it
 *
 * --target must name the database SUPABASE_URL points at (sandbox | staging): a mismatch aborts before any connection is
 * opened. Production is refused here on purpose: the production seed is a database write that needs the operator's typed go
 * (root CLAUDE.md Rule 7), and the operator runs it with --target prod --allow-prod.
 */
const REFS = { sandbox: 'olvritwoqujtjvwfulbh', staging: 'rpqkekcfvumypldbejhp', prod: 'ihzciabopbttygxxgrkm' };

async function main() {
  const args = process.argv.slice(2);
  const target = args[args.indexOf('--target') + 1];
  const apply = args.includes('--apply');
  if (!REFS[target]) { console.error(`usage: seed-dc-prompts.js --target ${Object.keys(REFS).join('|')} [--apply]`); process.exit(64); }
  const m = /^https:\/\/([a-z0-9]+)\.supabase\.co/.exec(process.env.SUPABASE_URL || '');
  const ref = m && m[1];
  if (ref !== REFS[target]) { console.error(`abort: --target ${target} expects project ${REFS[target]}, SUPABASE_URL is ${ref || 'unset'}`); process.exit(65); }
  if (target === 'prod' && !args.includes('--allow-prod')) { console.error('abort: the production seed is a prod database write: it needs the operator\'s typed go (pass --allow-prod after it)'); process.exit(66); }

  const { seed } = require('../shared/services/prompts/dc-seed');
  const out = await seed({ apply });
  console.log(`${apply ? 'APPLIED' : 'DRY RUN'} on ${target} (${ref})`);
  for (const r of out.report) console.log(`  ${r.key.padEnd(18)} v${String(r.version).padEnd(4)} ${r.action.padEnd(13)} ${r.label}  sha ${r.sha8}`);
  console.log(`goldens: code render ${out.goldens.code} cases equal${out.goldens.db ? `; database render ${out.goldens.db} cases equal` : ''}`);
}

main().then(() => process.exit(0), (err) => { console.error(`FAILED: ${err.message}`); process.exit(1); });
