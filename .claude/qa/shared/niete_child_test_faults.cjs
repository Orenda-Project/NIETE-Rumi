'use strict';
/* niete_child_test_faults.cjs — the child-test mock-lane levers of bd-kbo9h0.31.25, used by child-test-more.cjs.
 *
 *   CT25  cardFallback / errorLines / idsOnly — the story card's image send is refused by the mock Graph API's own
 *         refusal lever (POST <mock>/refuse, bot/scripts/e2e/mock-graph-api.js); these judge what came back: the
 *         product's text fallback (machine.js sendCardPage) and its child_test.card_send_failed line in bot.log.
 *   CT26  runDb / writeFaultSql / armWriteFault / clearWriteFault — the voice note's database write (store.js
 *         attachBlockMedia: an UPDATE of child_test_blocks.audio_r2_key) made to fail by a trigger on the RUN'S OWN
 *         local database (<RUN_DIR>/db/db.env, 127.0.0.1), for one session and one block, dropped right after.
 *         Never a shared database: runDb refuses unless the caller says the run's database is local.
 *   CT55  gapBank / gapNodeOptions — the Given "the item bank marks Urdu made-up words as { gap: true }" is a bank this
 *         commit does not ship. The bot is restarted with a preload (niete_child_test_gap_preload.cjs) that hands
 *         bank-v3.js the commit's own item-bank.v3.json with that one task marked, through bank-v3's own test seam
 *         (__setForTest). Every other task is the commit's.
 *   CT18  scoreTick — the product's own score-recovery tick (conversation/recovery.js sweepOnce) run on demand from the
 *         run's source (niete_child_test_score_tick.cjs), as bot/scripts/e2e/sweep.js does for the other sweeps: the
 *         worker ticks every 30 s, six scorings a tick, so a run's backlog of stand-in retries outlasted the wait.
 *
 * Test: tests/e2e-mock/child-test-faults.test.js
 */
const fs = require('fs');
const path = require('path');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BLOCK = /^[a-z][a-z0-9_.]{0,40}$/;
const plain = (s) => String(s == null ? '' : s).replace(/[⁦-⁩*]/g, '').replace(/\s+/g, ' ').trim();

// ── CT25 ─────────────────────────────────────────────────────────────────────────────────────────────────────────
/** The fallback bubble: `header`, a blank line, then text whose start is in the story. → { ok, matchesStory, text } */
function cardFallback(items, storyText, header) {
  for (const m of items || []) {
    const t = String((m && m.txt) || '');
    const i = t.indexOf(header + '\n\n');
    if (i < 0) continue;
    const text = plain(t.slice(i + header.length + 2));
    const head = text.slice(0, 20);
    const matchesStory = head.length >= 8 && plain(storyText).includes(head);
    return { ok: matchesStory, matchesStory, text: text.slice(0, 160) };
  }
  return { ok: false, matchesStory: false, text: null };
}

/** pino-pretty bot.log → the ERROR entries named `event`: [{ msg, fields }]. */
function errorLines(text, event) {
  const out = [];
  let cur = null;
  for (const raw of String(text || '').replace(/\x1b\[[0-9;]*m/g, '').split('\n')) {
    const head = /^\[[^\]]+\]\s+([A-Z]+):\s+(.*)$/.exec(raw);
    if (head) { cur = head[1] === 'ERROR' && head[2].trim() === event ? { msg: head[2].trim(), fields: {} } : null; if (cur) out.push(cur); continue; }
    const kv = /^\s{2,}([A-Za-z_][\w.]*):\s(.*)$/.exec(raw);
    if (kv && cur) { let v = kv[2].trim(); try { v = JSON.parse(v); } catch (_) { /* text */ } cur.fields[kv[1]] = v; }
  }
  return out;
}

// the logger's own fields, on every line
const ENVELOPE = new Set(['service', 'env', 'region', 'correlationId', 'pid', 'hostname', 'level', 'time', 'msg', 'event']);
/** Only ids: every field is the envelope, an id-like key, or a short plain token; nothing holds a forbidden value. */
function idsOnly(fields, { forbid = [] } = {}) {
  const extra = [];
  for (const [k, v] of Object.entries(fields || {})) {
    if (ENVELOPE.has(k)) continue;
    const s = String(v);
    const idish = /(?:Id|_id|^id)$/.test(k) || ['block', 'part', 'index', 'task', 'stage'].includes(k);
    if (!idish || s.length > 64 || /[؀-ۿ]/.test(s) || forbid.some((f) => f && s.includes(f))) extra.push(k);
  }
  return { ok: !extra.length, extra };
}

// ── CT26 ─────────────────────────────────────────────────────────────────────────────────────────────────────────
function writeFaultSql(sessionId, block) {
  if (!UUID.test(String(sessionId))) throw new Error('writeFaultSql: not a session id: ' + JSON.stringify(sessionId));
  if (!BLOCK.test(String(block))) throw new Error('writeFaultSql: not a block name: ' + JSON.stringify(block));
  return [
    "create or replace function e2e_ct_write_fault() returns trigger language plpgsql as $f$ begin raise exception 'e2e mock lane: scripted database write failure (child-test CT26)'; end $f$;",
    'drop trigger if exists e2e_ct_write_fault on child_test_blocks;',
    'create trigger e2e_ct_write_fault before update on child_test_blocks for each row',
    `  when (new.session_id = '${sessionId}' and new.block = '${block}' and new.audio_r2_key is distinct from old.audio_r2_key)`,
    '  execute function e2e_ct_write_fault();',
  ].join('\n');
}
const clearWriteFaultSql = () => 'drop trigger if exists e2e_ct_write_fault on child_test_blocks; drop function if exists e2e_ct_write_fault();';

/** The run's own database: <runDir>/db/db.env LOCAL_DB_NAME on 127.0.0.1. Refused unless `local` (db-target kind). */
function runDb(runDir, env = process.env, { local } = {}) {
  if (!local) return { ok: false, err: 'refused: the run\'s database is not its own local one (E2E_LOCAL_DB=1)' };
  let db = null;
  try { db = (/^LOCAL_DB_NAME=(.+)$/m.exec(fs.readFileSync(path.join(runDir, 'db', 'db.env'), 'utf8')) || [])[1] || null; } catch (_) { db = null; }
  if (!db) return { ok: false, err: 'no LOCAL_DB_NAME in ' + path.join(runDir || '?', 'db', 'db.env') };
  const bin = env.LOCAL_DB_PG_BIN || ['/opt/homebrew/opt/postgresql@17/bin', '/usr/local/opt/postgresql@17/bin', '/usr/lib/postgresql/17/bin'].find((d) => fs.existsSync(path.join(d, 'psql')));
  return { ok: true, psql: bin ? path.join(bin, 'psql') : 'psql', port: String(env.LOCAL_DB_PG_PORT || '54329'), db: db.trim(), host: '127.0.0.1' };
}
const defaultExec = (bin, args, opts) => new Promise((resolve, reject) => {
  require('child_process').execFile(bin, args, { encoding: 'utf8', timeout: 60000, ...(opts || {}) }, (e, out, err) => (e ? reject(Object.assign(e, { stderr: err, stdout: out })) : resolve(out)));
});
async function psql(conn, sql, exec = defaultExec) {
  if (!conn || !conn.ok) return { ok: false, err: (conn && conn.err) || 'no run database' };
  try {
    await exec(conn.psql, ['-h', conn.host, '-p', conn.port, '-U', 'postgres', '-d', conn.db, '-v', 'ON_ERROR_STOP=1', '-qAtc', sql]);
    return { ok: true };
  } catch (e) { return { ok: false, err: String((e && (e.stderr || e.message)) || e).slice(0, 200) }; }
}
const armWriteFault = (conn, sessionId, block, exec) => psql(conn, writeFaultSql(sessionId, block), exec);
const clearWriteFault = (conn, exec) => psql(conn, clearWriteFaultSql(), exec);

// ── CT55 ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const LANG = { ur: 'ur', en: 'en' };
/** A copy of a §21.3 bank with each reading task id (ur.nonwords, en.words, …) marked { gap: true, reason }. */
function gapBank(bank, tasks) {
  const out = JSON.parse(JSON.stringify(bank));
  for (const id of tasks) {
    const [lang, kind] = String(id).split('.');
    let hit = 0;
    for (const set of Object.values(out.sets || {})) {
      const r = set && set.reading && set.reading[LANG[lang]];
      if (r && r[kind]) { r[kind] = { ...r[kind], gap: true, reason: 'e2e mock lane: marked a gap for CT55 (bank-v3 __setForTest)' }; hit += 1; }
    }
    if (!hit) throw new Error('gapBank: the bank has no task ' + id);
  }
  return out;
}
/** The stack's own dns pin (local-stack.sh restart exports it) plus the preload, each path quoted. */
const gapNodeOptions = (src, preload) => `--require "${path.join(src, 'bot', 'scripts', 'e2e', 'dns-pin.js')}" --require "${preload}"`;
const GAP_PRELOAD = path.join(__dirname, 'niete_child_test_gap_preload.cjs');

// ── CT18 ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const TICK = path.join(__dirname, 'niete_child_test_score_tick.cjs');
async function scoreTick(runDir, env = {}, exec = defaultExec) {
  if (!runDir) return { ok: false, err: 'NO_RUN_DIR' };
  const kv = Object.entries(env).map(([k, v]) => `${k}=${v}`);
  try {
    const out = await exec(process.execPath, [TICK, ...kv], { cwd: path.join(runDir, 'src'), timeout: 120000 });
    const line = String(out || '').trim().split('\n').reverse().find((l) => l.trim().startsWith('{')) || '';
    return JSON.parse(line);
  } catch (e) {
    const line = String((e && e.stdout) || '').trim().split('\n').reverse().find((l) => l.trim().startsWith('{'));
    try { if (line) return JSON.parse(line); } catch (_) { /* below */ }
    return { ok: false, err: String((e && e.message) || e).slice(0, 200) };
  }
}

module.exports = { cardFallback, errorLines, idsOnly, writeFaultSql, clearWriteFaultSql, runDb, armWriteFault, clearWriteFault, gapBank, gapNodeOptions, GAP_PRELOAD, scoreTick };
