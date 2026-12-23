'use strict';
/* niete_dc_prompt_store.cjs — COA149 (q484, 2055fab4): the Digital Coach's prompts stored as versions. Called from
 * features/coaching.cjs.
 *
 * The store is written only by the operator's seed (bot/scripts/seed-dc-prompts.js → shared/services/prompts/dc-seed.js
 * seed({ apply: true })). The script itself refuses any database but sandbox or staging by project ref, so the lane runs
 * the SAME seed function, in a child process, against the run's own local database (db.env). The run's database is cut
 * from a schema dump that predates the store, so its migration (V1.10.21__prompt_store.sql, idempotent) is applied first
 * through the local Postgres, and PostgREST is told to reload its schema.
 *
 * What it proves on the rows: every seeded version is a byte-for-byte copy of the code prompt (the seed's own golden
 * check, and each row's sha256 matches its body); each key has 'production' pointing at its version and a trigger-written
 * history row for it; a second seed adds nothing; an agent's name cannot move a label to 'candidate'; and a stored
 * version cannot be edited. Serving from the store stays behind app_settings dc_prompt_source, default 'code' (unit-tested
 * in bot/tests/dc-prompts/prompt-store.test.js).
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const ID = 'COA149';
const NAME = 'The coach\'s prompts are stored as exact, unchangeable versions, and only a person can put one live';
const MIGRATION = 'infrastructure/supabase/migrations/V1.10.21__prompt_store.sql';

function pgBin() {
  for (const d of [process.env.LOCAL_DB_PG_BIN, '/opt/homebrew/opt/postgresql@17/bin', '/usr/local/opt/postgresql@17/bin', '/usr/lib/postgresql/17/bin']) {
    if (d && fs.existsSync(path.join(d, 'psql'))) return d;
  }
  return null;
}

function runDb() {
  const run = process.env.RUN_DIR;
  if (!run) return null;
  const f = path.join(run, 'db', 'db.env');
  if (!fs.existsSync(f)) return null;
  const env = Object.fromEntries(fs.readFileSync(f, 'utf8').split('\n').map((l) => l.match(/^([A-Z_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2]]));
  return env.LOCAL_DB_NAME && env.SUPABASE_URL ? env : null;
}

function psql(db, sql) {
  const bin = pgBin();
  return execFileSync(path.join(bin, 'psql'), ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-p', process.env.LOCAL_DB_PG_PORT || '54329',
    '-U', 'postgres', '-d', db.LOCAL_DB_NAME, '-At', '-c', sql], { stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();
}

/** Run a few lines against the bot's own prompt store in a child process pointed at the run's database. */
function inStore(db, body) {
  // by absolute path, so the engine-bridge test (which resolves ./ requires from this file's folder) reads it right
  const mod = (m) => JSON.stringify(path.join(ROOT, 'bot', 'shared', 'services', 'prompts', m));
  const code = `const store = require(${mod('prompt-store')}); const seed = require(${mod('dc-seed')});
(async () => { ${body} })().then((o) => { process.stdout.write('@@RESULT@@' + JSON.stringify(o)); process.exit(0); }, (e) => { process.stdout.write('@@RESULT@@' + JSON.stringify({ threw: e.message })); process.exit(0); });`;
  const out = execFileSync(process.execPath, ['-e', code], { cwd: path.join(ROOT, 'bot'),
    env: { ...process.env, SUPABASE_URL: db.SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: db.SUPABASE_SERVICE_ROLE_KEY, SUPABASE_KEY: db.SUPABASE_SERVICE_ROLE_KEY },
    stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000 }).toString();
  const at = out.lastIndexOf('@@RESULT@@');
  if (at < 0) return { threw: 'the store call printed no result: ' + out.slice(-200) };
  return JSON.parse(out.slice(at + '@@RESULT@@'.length));
}

module.exports = async function dcPromptStore({ rec, want, sleep }) {
  if (!want(ID)) return;
  const s = Date.now();
  const db = runDb();
  if (!db || !pgBin()) return rec('COA149', NAME, 'BLOCKED', { reason: 'needs the run\'s own local database and Postgres 17\'s psql (E2E_ENV=local)', db: !!db, psql: !!pgBin() }, 0);
  try {
    let applied = false;
    if (psql(db, "select to_regclass('public.prompt_versions') is not null") !== 't') {
      psql(db, fs.readFileSync(path.join(ROOT, MIGRATION), 'utf8'));
      psql(db, "notify pgrst, 'reload schema'");
      await sleep(3000);
      applied = true;
    }
    const count = () => Number(psql(db, 'select count(*) from prompt_versions'));
    const v0 = count();
    const first = inStore(db, 'return await seed.seed({ apply: true });');
    if (first.threw) return rec('COA149', NAME, 'FAIL', { step: 'seed', threw: first.threw, migrationApplied: applied }, Date.now() - s);
    const keys = first.report.map((r) => r.key);
    const v1 = count();
    const bad = psql(db, "select count(*) from prompt_versions where sha256 <> encode(sha256(convert_to(body, 'UTF8')), 'hex')");
    const live = psql(db, "select count(*) from prompt_labels where label = 'production'");
    const logged = psql(db, "select count(*) from prompt_label_changes where label = 'production'");
    const second = inStore(db, 'return await seed.seed({ apply: true });');
    const v2 = count();
    const agent = inStore(db, `const k = ${JSON.stringify(keys[0])}; try { await store.setLabel({ key: k, label: 'candidate', version: 1, updatedBy: 'claude' }); return { moved: true }; } catch (e) { return { moved: false, error: e.message }; }`);
    const candidate = psql(db, `select count(*) from prompt_labels where label = 'candidate' and key = '${keys[0].replace(/'/g, "''")}'`);
    let edited = true, editError = null;
    try { psql(db, `update prompt_versions set body = body || ' ' where key = '${keys[0].replace(/'/g, "''")}'`); } catch (e) { edited = false; editError = String((e.stderr && e.stderr.toString()) || e.message).split('\n')[0].slice(0, 160); }
    const ok = v1 - v0 === keys.length && first.goldens.db === first.goldens.code && first.goldens.db > 0 && bad === '0'
      && Number(live) >= keys.length && Number(logged) >= keys.length
      && !second.threw && second.report.every((r) => r.action === 'kept') && v2 === v1
      && agent.moved === false && candidate === '0' && !edited;
    rec('COA149', NAME, ok ? 'PASS' : 'FAIL', {
      migrationApplied: applied, keys: keys.length, versionsAdded: v1 - v0, goldens: first.goldens, shaMismatches: Number(bad),
      production: { labels: Number(live), historyRows: Number(logged) }, secondSeed: { added: v2 - v1, actions: [...new Set((second.report || []).map((r) => r.action))] },
      agentMove: agent, editRefused: !edited ? editError : 'NO — the version was edited',
      data: { checked: 6, tables: ['prompt_versions', 'prompt_labels', 'prompt_label_changes'] },
    }, Date.now() - s);
  } catch (e) {
    rec('COA149', NAME, 'FAIL', { threw: String((e.stderr && e.stderr.toString()) || e.message).slice(0, 300) }, Date.now() - s);
  }
};
module.exports.ID = ID;
