#!/usr/bin/env node
'use strict';
/**
 * bd-wpqqk8 — give re-printed G1-5 lesson versions a quiz source, but only where the
 * re-printed pages still say what the quiz would be written from.
 *
 *   node --env-file=<env> scripts/carry-lp-asset-sources.js --expect-ref <supabase ref> --out <result.json>
 *        [--apply] [--decisions <result.json from another site>] [--limit N]
 *
 * For every CURRENT lesson asset (not an assessment day) with no exact-version row in
 * niete_lp_asset_sources: take the newest older version of that day that has one, read the
 * current PDF's text layer (R2 GET + pdftotext), and run lp-source-carry.compare. Only a
 * 'carry' decision writes: the older script, bound to the CURRENT version triple, verified
 * 'carry:page_words'. Everything else is reported (mismatch = the day needs a new source made
 * from what it was printed from; never guessed here).
 *
 * --build-inputs <jsonl>: what a re-print run rendered each page from, one line per page:
 *   {lesson_id, pdf_sha1, slide_script_path}. When the current asset's source_sha1 IS that pdf_sha1
 *   (the asset's own record of its render), the proof is the render input, not the text layer
 *   (Nastaliq pages have no usable one): input == older script -> carry ('carry:build_input');
 *   input differs (a content fix) -> that input becomes the new source ('reprint:build_input').
 *
 * --decisions: a site with no R2 keys here (sandbox) reuses another site's decisions, but only
 * for the identical pair (same current lesson|version|hash AND same older lesson|version|hash).
 *
 * Dry run unless --apply. Re-running is a no-op: a carried version is no longer a candidate.
 * Run it after every re-print upload.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const Carry = require('../shared/services/quiz/lp-source-carry');

const VERIFIED = Object.freeze({
  PAGE: 'carry:page_words', BUILD: 'carry:build_input', REPRINT: 'reprint:build_input',
});
// Key-order-free JSON: jsonb does not keep the key order the file was written with.
const canon = (v) => (Array.isArray(v) ? `[${v.map(canon).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}`
    : JSON.stringify(v));
const same = (a, b) => canon(a) === canon(b);
const ASSESSMENT_SUFFIX = '_seg995';
const PAGE = 1000;
const key = (r) => `${r.lesson_id}|${r.version_stamp}|${r.content_hash}`;

async function paged(client, table, cols, filter) {
  const out = [];
  for (let from = 0; ; from += PAGE) {
    // eslint-disable-next-line no-await-in-loop
    const { data, error } = await filter(client.from(table).select(cols)).order('lesson_id').range(from, from + PAGE - 1);
    if (error) throw new Error(`${table}: ${error.message || error}`);
    out.push(...(data || []));
    if (!data || data.length < PAGE) return out;
  }
}

/** Current, non-assessment lesson versions with no exact source, each with its newest sourced older version. */
function candidates(assets, sources) {
  const have = new Map(sources.map((s) => [key(s), s]));
  const byLesson = new Map();
  assets.forEach((a) => byLesson.set(a.lesson_id, [...(byLesson.get(a.lesson_id) || []), a]));
  const out = [];
  for (const [lessonId, rows] of byLesson) {
    if (lessonId.endsWith(ASSESSMENT_SUFFIX)) continue;
    const cur = rows.find((a) => a.is_current);
    if (!cur || have.has(key(cur))) continue;
    const older = rows.filter((a) => a !== cur && have.has(key(a)))
      .sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)))[0];
    out.push({ current: cur, older: older ? have.get(key(older)) : null });
  }
  return out.sort((x, y) => x.current.lesson_id.localeCompare(y.current.lesson_id));
}

function pdfText(buffer) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'carry-'));
  const file = path.join(dir, 'p.pdf');
  try {
    fs.writeFileSync(file, buffer);
    return execFileSync('pdftotext', ['-q', '-enc', 'UTF-8', file, '-'], { maxBuffer: 64 << 20 }).toString('utf8');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

const pairKey = (c) => `${key(c.current)}>${c.older ? key(c.older) : '-'}`;

/**
 * @param {object} d injected: readAssets(), readSources(), readScript(assetId), pageText(r2Key),
 *   upsertSource(row), apply, decisions (Map pairKey -> decision) | null, limit,
 *   builds (Map "lesson_id|pdf_sha1" -> slide script object) | null
 * @returns {Promise<object[]>} one result per candidate (keys, numbers, decision, outcome; never text)
 */
async function run(d) {
  let list = candidates(await d.readAssets(), await d.readSources());
  if (d.limit) list = list.slice(0, d.limit);
  const out = [];
  for (const c of list) {
    const a = c.current;
    const r = {
      asset_id: a.id, lesson_id: a.lesson_id, version_stamp: a.version_stamp, content_hash: a.content_hash,
      older_version: c.older ? c.older.version_stamp : null, older_hash: c.older ? c.older.content_hash : null,
      older_verified: c.older ? c.older.verified : null, pair: pairKey(c),
    };
    out.push(r);
    const build = d.builds && a.source_sha1 ? d.builds.get(`${a.lesson_id}|${a.source_sha1}`) : null;
    if (!c.older && !build) { r.decision = 'no_older_source'; r.outcome = 'skipped'; continue; }
    try {
      // eslint-disable-next-line no-await-in-loop
      const older = c.older ? await d.readScript(c.older.asset_id) : null;
      let script = older;
      let verified = VERIFIED.PAGE;
      let sourceUrl = c.older ? c.older.source_url || null : null;
      if (build) {
        r.proof = 'build_input';
        if (older && same(build, older)) { r.decision = 'carry'; verified = VERIFIED.BUILD; } else {
          r.decision = 'reprint'; verified = VERIFIED.REPRINT; script = build; sourceUrl = null;
        }
      } else if (d.decisions) {
        r.decision = d.decisions.get(r.pair) || 'no_decision';
        verified = d.verifiedFor ? d.verifiedFor.get(r.pair) || VERIFIED.PAGE : VERIFIED.PAGE;
      } else {
        // eslint-disable-next-line no-await-in-loop
        const cmp = Carry.compare(script, await d.pageText(a.r2_key));
        Object.assign(r, { words: cmp.words, found: cmp.found, ratio: Number(cmp.ratio.toFixed(4)), missing: cmp.missing.slice(0, 10) });
        r.decision = Carry.decide(cmp);
        r.proof = 'page_words';
      }
      r.verified = verified;
      if (r.decision !== 'carry' && r.decision !== 'reprint') { r.outcome = 'skipped'; continue; }
      if (!d.apply) { r.outcome = 'would_write'; continue; }
      // eslint-disable-next-line no-await-in-loop
      await d.upsertSource({
        asset_id: a.id, lesson_id: a.lesson_id, version_stamp: a.version_stamp, content_hash: a.content_hash,
        slide_script: script, source_url: sourceUrl, verified,
      });
      r.outcome = 'written';
    } catch (err) {
      r.decision = r.decision || 'error';
      r.outcome = 'error';
      r.error = String(err.message || err).split('\n')[0].slice(0, 160);
    }
  }
  return out;
}

/** jsonl {lesson_id, pdf_sha1, slide_script_path} -> Map "lesson_id|pdf_sha1" -> script (paths relative to the file). */
function readBuildInputs(file) {
  const m = new Map();
  fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).forEach((l) => {
    const b = JSON.parse(l);
    const p = path.resolve(path.dirname(file), b.slide_script_path);
    m.set(`${b.lesson_id}|${b.pdf_sha1}`, JSON.parse(fs.readFileSync(p, 'utf8')));
  });
  return m;
}

function parseArgs(argv) {
  const a = { apply: false };
  for (let i = 0; i < argv.length; i += 1) {
    const k = argv[i];
    if (k === '--apply') a.apply = true;
    else if (['--expect-ref', '--out', '--decisions', '--limit', '--build-inputs'].includes(k)) {
      a[k.slice(2).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = argv[i + 1]; i += 1;
    }
  }
  if (a.limit) a.limit = parseInt(a.limit, 10);
  return a;
}

function summary(results) {
  const t = {};
  results.forEach((r) => { const k = `${r.decision}/${r.outcome}`; t[k] = (t[k] || 0) + 1; });
  return t;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.expectRef || !args.out) {
    console.error('usage: --expect-ref <ref> --out <result.json> [--apply] [--decisions <file>] [--limit N]');
    process.exit(2);
  }
  if (!String(process.env.SUPABASE_URL || '').includes(args.expectRef)) {
    console.error('REFUSED: SUPABASE_URL is not the expected project'); process.exit(3);
  }
  const client = require('../shared/config/supabase');
  const store = require('../shared/services/quiz/lp-asset-source.store');
  const prior = args.decisions ? JSON.parse(fs.readFileSync(args.decisions, 'utf8')).results.filter((r) => r.proof !== 'build_input') : null;
  const decisions = prior ? new Map(prior.map((r) => [r.pair, r.decision])) : null;
  const verifiedFor = prior ? new Map(prior.map((r) => [r.pair, r.verified])) : null;
  const builds = args.buildInputs ? readBuildInputs(args.buildInputs) : null;
  const results = await run({
    apply: args.apply,
    limit: args.limit,
    decisions,
    verifiedFor,
    builds,
    readAssets: () => paged(client, 'niete_lp_assets', 'id, lesson_id, version_stamp, content_hash, r2_key, source_sha1, is_current, created_at',
      (q) => q.eq('asset_kind', 'lesson').like('lesson_id', 'grade_%')),
    readSources: () => paged(client, 'niete_lp_asset_sources', 'asset_id, lesson_id, version_stamp, content_hash, verified, source_url',
      (q) => q.like('lesson_id', 'grade_%')),
    readScript: async (assetId) => {
      const { data, error } = await client.from('niete_lp_asset_sources').select('slide_script').eq('asset_id', assetId).single();
      if (error) throw new Error(`niete_lp_asset_sources: ${error.message}`);
      return data.slide_script;
    },
    pageText: async (r2Key) => pdfText(await require('../shared/storage/r2').downloadFromR2(r2Key)),
    upsertSource: (row) => store.upsertSource(row),
  });
  const s = summary(results);
  fs.writeFileSync(args.out, JSON.stringify({ at: new Date().toISOString(), apply: args.apply, summary: s, results }, null, 1));
  console.log(JSON.stringify(s));
}

if (require.main === module) main().catch((e) => { console.error('FATAL:', e.message); process.exit(1); });

module.exports = { run, candidates, parseArgs, summary, pairKey, readBuildInputs, VERIFIED };
