#!/usr/bin/env node
'use strict';
/**
 * q484 — proves the prompt store on a real database, per path, for ONE test user: with dc_prompt_source set for that user
 * only, every Digital Coach prompt the bot builds equals the code prompt (the seed is a byte copy), the stamp is unchanged, the
 * store logged the sha it served, and anyone else still gets the code. It never moves a candidate or production label: that is
 * a person's act (setLabel refuses an agent's name), so the bot-level rollback is covered by tests/dc-prompts/prompt-store.test.js
 * and the label-move history by infrastructure/scripts/prompt-store-selftest.sql.
 *
 *   set -a; . ./.env.sandbox; set +a
 *   node scripts/verify-dc-prompt-store.js --target sandbox --user <uuid> --set-switch    # turn it on for that user, then check
 *   node scripts/verify-dc-prompt-store.js --target sandbox --user <uuid> --clear-switch  # turn it off again
 *
 * Writes only app_settings.dc_prompt_source. Prod is refused.
 */
const REFS = { sandbox: 'olvritwoqujtjvwfulbh', staging: 'rpqkekcfvumypldbejhp' };
const argv = process.argv.slice(2);
const opt = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const has = (n) => argv.includes(n);
const target = opt('--target'); const userId = opt('--user');
if (!REFS[target] || !userId) { console.error('usage: verify-dc-prompt-store.js --target sandbox|staging --user <uuid> [--set-switch|--clear-switch]'); process.exit(64); }
const ref = (/^https:\/\/([a-z0-9]+)\.supabase\.co/.exec(process.env.SUPABASE_URL || '') || [])[1];
if (ref !== REFS[target]) { console.error(`abort: --target ${target} expects ${REFS[target]}, SUPABASE_URL is ${ref || 'unset'}`); process.exit(65); }

const logger = require('../shared/utils/logger');
const logs = [];
const realLog = logger.logToFile;
logger.logToFile = (msg, meta, level) => { logs.push({ msg, meta }); if (!/serving the stored|refused|failed/.test(msg)) return realLog && undefined; };

const supabase = require('../shared/config/supabase');
const store = require('../shared/services/prompts/prompt-store');
const sw = require('../shared/services/coaching/fico-rubric-switch');
const { CASES, TRANSCRIPT, META, keyOfCase } = require('../tests/dc-prompts/fixtures');
const fw = require('../shared/services/coaching/frameworks/fico17-v6-framework');
const ficoS = require('../shared/services/coaching/frameworks/fico-s-framework');
let informed = null; // not on every branch (staging has no observer-notes scorer)
try { informed = require('../shared/services/coaching/frameworks/fico17-v6/informed'); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; } // optional-require: the observer-notes scorer is not on staging; the catch skips its prompt

const reset = () => { store._resetCache(); sw._resetCache(); logs.length = 0; };
const NOTES = [{ id: 'n1', text: 'asked a question', at: 12 }];

async function scorerPaths(who) {
  const out = [];
  const scorers = {
    'dc11 (self-recording DC)': fw.dc11Variant(),
    'v6 full (dc2)': fw,
    'v6 starred (dc2s)': fw.starredVariant(),
    'v6 + observer notes': (informed ? (() => { try { return informed.informedVariant(NOTES); } catch (e) { return null; } })() : null),
    'FICO-S (dc4)': ficoS,
  };
  for (const [name, base] of Object.entries(scorers)) {
    if (!base) { out.push({ path: name, skipped: 'not on this branch' }); continue; }
    reset();
    const got = await store.applyToScorer(base, who);
    const served = logs.filter((l) => /serving the stored/.test(l.msg)).map((l) => l.meta);
    const refused = logs.filter((l) => /refused|failed/.test(l.msg)).map((l) => l.meta);
    const sysEqual = got.getSystemPrompt() === base.getSystemPrompt();
    const userEqual = got.buildAnalysisPrompt(TRANSCRIPT, META) === base.buildAnalysisPrompt(TRANSCRIPT, META);
    out.push({
      path: name, from_db: got !== base, system_equals_code: sysEqual, user_prompt_equals_code: userEqual,
      stamp_unchanged: got.promptVersion === base.promptVersion, stamp: got.promptVersion, served, refused,
      ok: got !== base && sysEqual && userEqual && got.promptVersion === base.promptVersion && served.length > 0 && !refused.length,
    });
  }
  return out;
}

async function templatePaths(who) {
  const out = [];
  for (const [name, key] of [['focused report', 'dc.focus.report'], ['voice note', 'dc.focus.voice'], ['debrief', 'dc.focus.debrief']]) {
    const caseName = Object.keys(CASES).find((c) => keyOfCase(c) === key && c.endsWith('self-reason-lines.en'));
    reset();
    let body = null;
    const built = await store.buildWithStore(key, who, (b) => { body = b; return CASES[caseName](b || undefined); });
    const code = CASES[caseName]();
    out.push({ path: name, key, from_db: body !== null, equals_code: built.prompt === code, sha8: built.source && built.source.sha8, ok: body !== null && built.prompt === code });
  }
  const userKey = 'dc.v6.user';
  reset();
  const r = await store.resolveTemplate(userKey, who);
  out.push({ path: 'lesson prompt template', key: userKey, from_db: Boolean(r), equals_code: Boolean(r) && r.body === fw.USER_TEMPLATE, sha8: r && r.sha256.slice(0, 8), ok: Boolean(r) && r.body === fw.USER_TEMPLATE });
  return out;
}

async function main() {
  if (has('--set-switch')) {
    const value = JSON.stringify({ [`user:${userId}`]: 'production' });
    const { error } = await supabase.from('app_settings').upsert({ key: 'dc_prompt_source', value }, { onConflict: 'key' });
    if (error) throw new Error(`could not set the switch: ${error.message}`);
    console.log(`switch ON for user ${userId} only: dc_prompt_source = ${value}`);
  }
  if (has('--clear-switch')) {
    const { error } = await supabase.from('app_settings').delete().eq('key', 'dc_prompt_source');
    if (error) throw new Error(`could not clear the switch: ${error.message}`);
    console.log('switch cleared: dc_prompt_source row removed (OFF for everyone)');
  }
  reset();
  const report = { target, ref };
  const stranger = '00000000-0000-4000-8000-000000000000';
  const src = await store.sourceFor({ userId });
  reset();
  const other = await store.sourceFor({ userId: stranger });
  report.source_for_test_user = src; report.source_for_anyone_else = other;
  report.scorers = await scorerPaths({ userId });
  report.templates = await templatePaths({ userId });
  reset();
  const strangerFw = await store.applyToScorer(fw.dc11Variant(), { userId: stranger });
  report.anyone_else_gets_code_object = strangerFw && strangerFw.promptSource === undefined;

  const all = [...report.scorers.filter((s) => !s.skipped), ...report.templates];
  report.ok = report.scorers.every((s) => s.skipped || s.ok) && report.templates.every((t) => t.ok) && (!has('--set-switch') || (src === 'production' && other === 'code')) && all.length > 0;
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.ok ? 0 : 2);
}
main().catch((e) => { console.error(`FAILED: ${e.message}`); process.exit(1); });
