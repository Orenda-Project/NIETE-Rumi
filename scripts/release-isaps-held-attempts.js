#!/usr/bin/env node
/**
 * Release the HELD I-SAPS written-answer (CRQ) results — silently (bd-s42dye.5).
 *
 *   node scripts/release-isaps-held-attempts.js --target prod --confirm-host <host>           # dry-run (default)
 *   node scripts/release-isaps-held-attempts.js --target prod --confirm-host <host> --apply   # writes; flag must be flipped FIRST
 *
 *   --target sandbox|staging|prod   REQUIRED. SUPABASE_URL (and the service-role key, as far as it says) must be that
 *                                   database's, checked BEFORE any connection (scripts/lib/target-database.js).
 *   --confirm-host <host>           prod only: the host you mean, typed; it must be the one in SUPABASE_URL.
 *   --apply                         write. Without it nothing is written and the LLM is never called.
 *   --env-file <path>               load SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY (and the LLM / R2 keys the
 *                                   re-score and the certificate PDF need) from this file, overriding the shell.
 *   --only-users <uuid,uuid>        restrict to these users (for sandbox proofs). Default: every held attempt.
 *   --out <path>                    also write the JSON summary here.
 *
 * Order of operations for the operator (the flag flip is a SEPARATE, explicit step):
 *   1. run the SQL printed by --apply when it refuses (or the one in the PR);
 *   2. --dry-run, read the counts;
 *   3. --apply;
 *   4. verify with the query in the README.
 *
 * No WhatsApp, no Slack, nothing outbound. See isaps-held-release.service.js.
 */
const fs = require('fs');
const path = require('path');
const { assertProductionCertificateEnv } = require('./lib/certificate-issuing-env');
const { targetDatabase, ENV_FILES } = require('./lib/target-database');

const TARGETS = Object.keys(ENV_FILES);

function parseArgs(argv) {
  const out = { target: null, confirmHost: null, apply: false, envFile: null, out: null, onlyUsers: null };
  let sawDry = false;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--apply') out.apply = true;
    else if (a === '--dry-run') sawDry = true;
    else if (a === '--target') out.target = argv[++i];
    else if (a === '--confirm-host') out.confirmHost = argv[++i];
    else if (a === '--env-file') out.envFile = argv[++i];
    else if (a === '--out') out.out = argv[++i];
    else if (a === '--only-users') out.onlyUsers = String(argv[++i] || '').split(',').map(x => x.trim()).filter(Boolean);
    else throw new Error(`unknown argument: ${a}`);
  }
  if (!TARGETS.includes(out.target)) {
    throw new Error(`--target is required and must be one of: ${TARGETS.join(', ')}`);
  }
  if (out.apply && sawDry) throw new Error('--apply and --dry-run are mutually exclusive');
  return out;
}

function loadEnvFile(file) {
  const dotenv = require(require.resolve('dotenv', { paths: [path.join(__dirname, '..', 'bot'), path.join(__dirname, '..')] }));
  const parsed = dotenv.parse(fs.readFileSync(file));
  Object.assign(process.env, parsed);
}

async function main(argv) {
  const args = parseArgs(argv);
  if (args.envFile) loadEnvFile(args.envFile);
  else {
    // Same default the bot uses (cwd .env). Never overrides what the shell already set.
    try { require(require.resolve('dotenv', { paths: [path.join(__dirname, '..', 'bot'), path.join(__dirname, '..')] })).config({ quiet: true }); } catch (_) { /* optional */ }
  }

  const host = targetDatabase(args.target, process.env, args.confirmHost);
  // It issues certificates: against production, a non-production NODE_ENV stamps every PDF
  // 'NOT A REAL CERTIFICATE' (17 Oct 2026, bd-r2uzg1.16). Refused even on a dry run, so the
  // mistake surfaces before the go, not after.
  assertProductionCertificateEnv({
    supabaseUrl: process.env.SUPABASE_URL, nodeEnv: process.env.NODE_ENV, script: 'release-isaps-held-attempts.js',
  });
  process.stderr.write(`[release-isaps] target=${args.target} host=${host} mode=${args.apply ? 'APPLY' : 'dry-run'}\n`);

  // Only now is anything that connects loaded.
  const supabase = require('../bot/shared/config/supabase');
  const { releaseHeldAttempts } = require('../bot/shared/services/training/isaps-held-release.service');

  let scoreAnswer = async () => { throw new Error('dry-run must not call the LLM'); };
  if (args.apply) ({ scoreAnswer } = require('../bot/shared/services/training/capstone-delivery.service'));

  let summary;
  try {
    summary = await releaseHeldAttempts({ supabase, apply: args.apply, scoreAnswer, onlyUserIds: args.onlyUsers, log: m => process.stderr.write(`[release-isaps] ${m}\n`) });
  } catch (e) {
    if (e && e.code === 'FLAG_STILL_HELD') { process.stderr.write(`\n${e.message}\n`); process.exitCode = 3; return null; }
    throw e;
  }
  const json = JSON.stringify({ target: args.target, host, at: new Date().toISOString(), ...summary }, null, 2);
  process.stdout.write(`${json}\n`);   // not console.log: the bot logger rewrites it into a log line
  if (args.out) fs.writeFileSync(args.out, `${json}\n`);
  if (summary.errors.length) process.exitCode = 2;
  return summary;
}

module.exports = { parseArgs, main };

if (require.main === module) {
  main(process.argv.slice(2)).then(() => process.exit(process.exitCode || 0)).catch(e => { console.error(`[release-isaps] ABORTED: ${e.message}`); process.exit(1); });
}
