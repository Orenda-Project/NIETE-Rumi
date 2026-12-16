'use strict';
/**
 * q484 — the seed of the prompt store: every Digital Coach prompt as it is in code TODAY, so the stored v1 is a byte-for-byte
 * copy and nothing changes when a switch is turned on. Pure parts (the set, the check against the goldens) are separate from
 * the database part (seed), so the check can run with no database.
 *
 * A prompt is stored as the text it is sent as (the five fixed system prompts) or as a template with {{slots}} (the lesson
 * prompt, the focused report, the voice note, the debrief); code fills the slots, so the stored words and the code's logic
 * can never disagree about what a slot means.
 */

const fs = require('fs');
const path = require('path');
const { KEYS, sha256 } = require('./ids');
const { slotNames } = require('./template');

const GOLDENS = path.join(__dirname, '../../../tests/dc-prompts/__goldens__');
const SEED_BY = 'seed-dc-prompts';

/** [{ key, body, slots, codeStamp, rubricSha8 }] from the code as it is now. */
function seedSet() {
  const K = KEYS;
  const v6 = require('../coaching/frameworks/fico17-v6-framework');
  let informed = null; // the observer-notes scorer is not on every branch (staging has none): its prompt is seeded only where it exists
  try { informed = require('../coaching/frameworks/fico17-v6/informed'); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; } // optional-require: the observer-notes scorer is not on staging; the catch skips its prompt
  const ficoS = require('../coaching/frameworks/fico-s-framework');
  const report = require('../coaching/report-v2/focus-report/prompt.v1');
  const voice = require('../coaching/report-v2/focus-report/voice.v1');
  const debrief = require('../observe/focus-debrief/prompt.v1');
  const rubric = (stamp) => (String(stamp).includes('+') ? String(stamp).split('+').pop() : null);
  const fixed = (key, body, stamp) => ({ key, body, slots: [], codeStamp: stamp, rubricSha8: rubric(stamp) });
  const template = (key, body) => ({ key, body, slots: slotNames(body), codeStamp: null, rubricSha8: null });
  return [
    fixed(K.V6_FULL, v6.getSystemPrompt(), v6.promptVersion),
    fixed(K.V6_STARRED, v6.getStarredSystemPrompt(), v6.STARRED_PROMPT_VERSION),
    fixed(K.V6_DC11, v6.dc11Variant().getSystemPrompt(), v6.DC11_PROMPT_VERSION),
    ...(informed ? [fixed(K.V6_NOTES, informed.getInformedSystemPrompt(), informed.informedVariant([]).promptVersion)] : []),
    fixed(K.FICO_S, ficoS.getSystemPrompt(), ficoS.promptVersion),
    template(K.V6_USER, v6.USER_TEMPLATE),
    template(K.FOCUS_REPORT, report.TEMPLATE),
    template(K.FOCUS_VOICE, voice.TEMPLATE),
    template(K.FOCUS_DEBRIEF, debrief.TEMPLATE),
  ];
}

const isFixed = (key) => !['dc.v6.user', 'dc.focus.report', 'dc.focus.voice', 'dc.focus.debrief'].includes(key);

/**
 * Renders every fixture of every prompt from `bodies` ({ key: stored body }) and compares it with its golden.
 * @returns {{ ok: boolean, checked: number, mismatches: Array<{ case: string, key: string }> }}
 */
function checkAgainstGoldens(bodies) {
  const { CASES, keyOfCase } = require('../../../tests/dc-prompts/fixtures');
  const mismatches = [];
  let checked = 0;
  for (const name of Object.keys(CASES)) {
    const key = keyOfCase(name);
    const body = bodies[key];
    const golden = fs.readFileSync(path.join(GOLDENS, `${name}.txt`), 'utf8');
    const rendered = typeof body !== 'string' ? null : (isFixed(key) ? body : CASES[name](body));
    checked += 1;
    if (rendered !== golden) mismatches.push({ case: name, key });
  }
  return { ok: mismatches.length === 0, checked, mismatches };
}

const bodiesOf = (set) => Object.fromEntries(set.map((s) => [s.key, s.body]));

/**
 * Stores v1 of every prompt (idempotent) and labels it 'production' where that label is still empty.
 *   - refuses to run when the code's own prompts differ from the goldens in any byte (the goldens are what shipped);
 *   - a version with the same sha256 already stored is reused, never added again; changed code (a new rubric) adds the next
 *     version and does NOT move a label: moving production is the operator's own act;
 *   - after writing it reads every label back and checks the DATABASE's render against the goldens again.
 * `apply` false (the default) only reports what it would do.
 */
async function seed({ apply = false, by = SEED_BY } = {}) {
  const store = require('./prompt-store'); // loads the database client: only the seed itself needs it
  const set = seedSet();
  const before = checkAgainstGoldens(bodiesOf(set));
  if (!before.ok) throw new Error(`seed refused: the code's prompts differ from the goldens in ${before.mismatches.length} case(s), first: ${before.mismatches[0].case}`);

  const report = [];
  for (const item of set) {
    const versions = await store.listVersions(item.key);
    const sha = sha256(item.body);
    let row = versions.find((v) => v.sha256 === sha);
    let action = 'kept';
    if (!row) {
      action = apply ? 'inserted' : 'would insert';
      if (apply) {
        row = await store.insertVersion({ key: item.key, body: item.body, slots: item.slots, codeStamp: item.codeStamp, rubricSha8: item.rubricSha8, note: 'seed: byte-for-byte copy of the code prompt', createdBy: by });
      }
    }
    let label = 'unchanged';
    const { data: current } = await require('../../config/supabase').from('prompt_labels').select('version').eq('key', item.key).eq('label', 'production').maybeSingle();
    if (!current) {
      if (row && apply) { await store.setLabel({ key: item.key, label: 'production', version: row.version, updatedBy: by }); label = 'production -> v' + row.version; } else label = apply ? 'none' : 'would label production';
    } else if (row && current.version !== row.version) {
      label = `production stays at v${current.version} (code is v${row.version}: moving it is the operator's)`;
    }
    report.push({ key: item.key, version: row ? row.version : null, action, label, sha8: sha.slice(0, 8) });
  }

  let after = null;
  if (apply) {
    // The copy the seed stored (the version whose sha is the code's), read back: what the database serves for it.
    const bodies = {};
    for (const item of set) {
      const v = (await store.listVersions(item.key)).find((x) => x.sha256 === sha256(item.body));
      bodies[item.key] = v && sha256(v.body) === v.sha256 ? v.body : null;
    }
    after = checkAgainstGoldens(bodies);
    if (!after.ok) throw new Error(`seed check failed: the database's render differs from the goldens in ${after.mismatches.length} case(s), first: ${after.mismatches[0].case} (${after.mismatches[0].key})`);
  }
  return { applied: apply, report, goldens: { code: before.checked, db: after ? after.checked : null } };
}

module.exports = { seedSet, checkAgainstGoldens, seed, SEED_BY };
