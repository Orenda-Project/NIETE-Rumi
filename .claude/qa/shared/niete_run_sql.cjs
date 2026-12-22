'use strict';
/**
 * niete_run_sql — SQL on THIS mock-lane run's own database clone, nothing else (bd-kbo9h0.31.28).
 *
 * The lane's database is a per-run `CREATE DATABASE run_<epoch>_<pid> TEMPLATE golden_…` on the machine's local
 * Postgres 17 cluster (bot/scripts/e2e/local-db.sh up writes its name to <RUN_DIR>/db/db.name). PostgREST cannot do
 * DDL, so the one scenario that needs the database WITHOUT a column (training T415: "a database without the new
 * column") goes through psql here. target() refuses anything but a run clone on 127.0.0.1: never the golden, never
 * `postgres`, never a remote host. The proxy's query log (<RUN_DIR>/db/queries.log) is found here too: it is how a
 * driver counts the reads a route made (T413 "reads the class, the sessions and the children once each").
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const RUN_DB = /^run_\d+_\d+$/;

/** { ok, dbName, port } when this names a run clone on the local cluster; { ok: false, why } otherwise. */
function target({ dbName, port } = {}) {
  if (!dbName || !RUN_DB.test(String(dbName))) return { ok: false, why: 'not a run database clone: ' + String(dbName).slice(0, 40) };
  if (!/^\d{2,5}$/.test(String(port || ''))) return { ok: false, why: 'no local Postgres port' };
  return { ok: true, dbName: String(dbName), port: String(port) };
}

/** psql's arguments for a target (local host only, stop on the first error, no psqlrc). */
function argv(tg) {
  return ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-p', tg.port, '-U', 'postgres', '-d', tg.dbName];
}

/** The run's database folder: <RUN_DIR>/db (local-stack.sh), else RUN_DIR itself. */
function dbDir(runDir = process.env.RUN_DIR) {
  if (!runDir) return null;
  for (const d of [path.join(runDir, 'db'), runDir]) if (fs.existsSync(path.join(d, 'db.name'))) return d;
  return null;
}

/** This run's target, read from the run folder and LOCAL_DB_PG_PORT (local-db.sh's default 54329). */
function runTarget(env = process.env) {
  const d = dbDir(env.RUN_DIR);
  if (!d) return { ok: false, why: 'no <RUN_DIR>/db/db.name: this run has no local database clone' };
  const dbName = fs.readFileSync(path.join(d, 'db.name'), 'utf8').trim();
  return target({ dbName, port: env.LOCAL_DB_PG_PORT || '54329' });
}

/** Run SQL on the run's clone → { ok, out } | { ok: false, err }. */
function sql(text, env = process.env) {
  const tg = runTarget(env);
  if (!tg.ok) return { ok: false, err: tg.why };
  try {
    const out = execFileSync('psql', [...argv(tg), '-c', text], { encoding: 'utf8', timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'] });
    return { ok: true, out: String(out || '').trim() };
  } catch (e) {
    return { ok: false, err: String((e && (e.stderr || e.message)) || e).trim().slice(0, 300) };
  }
}

/** The proxy's full-query log of this run (one `<METHOD> <table>?<query>` line per request), or null. */
function queryLog(env = process.env) {
  const d = dbDir(env.RUN_DIR);
  const f = d && path.join(d, 'queries.log');
  return f && fs.existsSync(f) ? f : null;
}

module.exports = { target, argv, dbDir, runTarget, sql, queryLog, RUN_DB };
