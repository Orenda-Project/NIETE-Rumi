'use strict';
/**
 * training.feature's portal scenarios moved, ids unchanged, to the web lane (bd-kbo9h0.31.26): their Then steps are on a
 * portal page, a page the bot serves through the portal, or a portal API route, which the WhatsApp mock lane never runs.
 * They live in tests/features/web/training-portal.feature, driven by .claude/qa/web/features/training-portal.cjs.
 *
 * Pinned here, statically (no stack, so CI runs it):
 *   1. the driver's TABLE is the spec's scenarios, in spec order, each id with its title verbatim (the move kept the text);
 *   2. every id a part implements is in the TABLE, once (a part cannot drive a scenario the spec does not have);
 *   3. none of the moved ids is left in training.feature, and training.feature says where each went;
 *   4. the mock lane no longer records them (its records would read as scenarios with no spec: E-NOSCENARIO);
 *   5. the helpers a part relies on behave: the six-character wa.me code rule (oldlink), and the scripted model fault is
 *      armed for every model call of its window and disarmed after it (reportquiz).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const REPO = path.resolve(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(REPO, p), 'utf8');
const SPEC = 'tests/features/web/training-portal.feature';
const DRIVER = path.join(REPO, '.claude/qa/web/features/training-portal.cjs');
const PARTS = path.join(REPO, '.claude/qa/web/features/training-portal');

function specRows() {
  const rows = []; let tag = null;
  for (const l of read(SPEC).split('\n')) {
    const t = /^\s*@(T\d+)\b/.exec(l); if (t) { tag = t[1]; continue; }
    const s = /^\s*Scenario(?: Outline)?:\s*(.*)$/.exec(l); if (s && tag) { rows.push({ id: tag, title: s[1].trim() }); tag = null; }
  }
  return rows;
}
// The TABLE literal, read as text (requiring the driver would load the parts and their stack-only helpers).
function tableRows() {
  const src = fs.readFileSync(DRIVER, 'utf8');
  const body = /const TABLE = \[\n([\s\S]*?)\n\];/.exec(src);
  if (!body) return [];
  return body[1].split('\n').map((l) => /\{ id: ("T\d+"), title: (".*") \},/.exec(l)).filter(Boolean).map((m) => ({ id: JSON.parse(m[1]), title: JSON.parse(m[2]) }));
}
const partIds = () => fs.readdirSync(PARTS).filter((f) => f.endsWith('.cjs') && f !== 'lib.cjs')
  .flatMap((f) => [...fs.readFileSync(path.join(PARTS, f), 'utf8').matchAll(/^runs\.(T\d+) = /gm)].map((m) => ({ id: m[1], part: f })));

describe('training.feature\'s portal scenarios on the web lane', () => {
  test('the driver TABLE is the spec, in order, titles verbatim', () => {
    const spec = specRows();
    expect(spec.length).toBe(44);
    expect(tableRows()).toEqual(spec);
  });

  test('every scenario a part drives is in the TABLE, and none twice', () => {
    const table = new Set(tableRows().map((r) => r.id));
    const ids = partIds();
    expect(ids.length).toBeGreaterThan(0);
    for (const { id, part } of ids) expect([id, part, table.has(id)]).toEqual([id, part, true]);
    expect(new Set(ids.map((x) => x.id)).size).toBe(ids.length);
  });

  test('the moved ids are gone from training.feature, which points to where they went', () => {
    const wa = read('tests/features/whatsapp/niete/training.feature');
    for (const { id } of specRows()) {
      expect(new RegExp('^\\s*@[^\\n]*@' + id + '\\b', 'm').test(wa) || new RegExp('^\\s*@' + id + '\\b', 'm').test(wa)).toBe(false);
      expect(wa).toMatch(new RegExp('@' + id + '\\b[^\\n]*moved[^\\n]*training-portal\\.feature|@' + id + ',[^\\n]*moved[^\\n]*training-portal\\.feature'));
    }
  });

  test('the mock lane records none of them', () => {
    const src = read('.claude/qa/shared/features/training.cjs') + read('.claude/qa/shared/training-webquiz-api.cjs');
    for (const { id } of specRows()) expect([id, new RegExp("[\\w$]\\(\\s*'" + id + "'").test(src) || new RegExp('^\\s+' + id + ':', 'm').test(src)]).toEqual([id, false]);
  });
});

describe('the part helpers', () => {
  test('oldlink renames the fixture code to the six characters a wa.me link carries', () => {
    const src = fs.readFileSync(path.join(PARTS, 'oldlink.cjs'), 'utf8');
    const CODE_RX = /\bQUIZ-([A-Z0-9]{6})\b/i;   // bot/shared/services/quiz/video-quiz-share.service.js
    expect(read('bot/shared/services/quiz/video-quiz-share.service.js')).toContain('const CODE_RX = /\\bQUIZ-([A-Z0-9]{6})\\b/i;');
    for (let i = 0; i < 50; i++) {
      const six = Math.random().toString(36).slice(2, 8).toUpperCase().padEnd(6, '7');
      expect(CODE_RX.exec('QUIZ-' + six)[1]).toBe(six);
    }
    expect(src).toContain(".toUpperCase().padEnd(6, '7')");
  });

  test('reportquiz arms the scripted model fault only for its window', async () => {
    const R = require(path.join(PARTS, 'reportquiz.cjs'));
    const runDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-faults-'));
    const ctx = { runDir };
    const file = path.join(runDir, 'cassette-faults.json');
    let inside = null;
    await R._withFault(ctx, 'guard', async () => { inside = JSON.parse(fs.readFileSync(file, 'utf8')); })();
    expect(inside).toEqual([{ kind: 'llm', match: '/./', times: 50, throw: 'scripted model fault (guard)' }]);
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual([]);
    await expect(R._withFault(ctx, 'guard', async () => { throw new Error('boom'); })()).rejects.toThrow('boom');
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual([]);
  });

  // A bot module that requires config/supabase (quiz-forward.js, @T945) aborts the whole runner (exit 78, no results.json)
  // when the runner has no SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY (run parallel-20261209-221909-training-portal).
  // botModule gives the runner the run's own local database, read from <run>/portal/.env, before it requires.
  test('botModule loads a module that needs the database env, from the run portal\'s own .env', () => {
    const { botModule } = require(path.join(PARTS, 'lib.cjs'));
    const runDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-botmodule-'));
    fs.mkdirSync(path.join(runDir, 'portal'));
    fs.writeFileSync(path.join(runDir, 'portal', '.env'), '# local run\nSUPABASE_URL=http://127.0.0.1:59999\nSUPABASE_SERVICE_ROLE_KEY=local-run-key\nPORT=4106\n');
    fs.mkdirSync(path.join(runDir, 'src', 'bot', 'shared'), { recursive: true });
    fs.writeFileSync(path.join(runDir, 'src', 'bot', 'shared', 'probe.js'),
      "if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('boot aborted');\n"
      + 'module.exports = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_ROLE_KEY };\n');
    const saved = { u: process.env.SUPABASE_URL, k: process.env.SUPABASE_SERVICE_ROLE_KEY };
    delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    try {
      expect(botModule({ runDir }, 'shared/probe.js')).toEqual({ url: 'http://127.0.0.1:59999', key: 'local-run-key' });
    } finally {
      if (saved.u === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = saved.u;
      if (saved.k === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = saved.k;
    }
  });
});
