#!/usr/bin/env node
/* test_niete_lp_k5_scripts.js — the real Urdu and Science slide scripts behind lesson-plan L118 L119 L121 L122 L125 and
 * language LANG27 LANG28 on the mock lane (bd-kbo9h0.31.29).
 *
 * Run: node .claude/qa/shared/test_niete_lp_k5_scripts.js
 *
 * Pins: the fixture holds the sandbox row for every lesson the drivers name, at the version named; each script is one
 * the product's quiz digest can read (lp-quiz-digest carry: a topic and something to ask about); the Grade 3 Urdu
 * script is the lesson L125's Given describes (بہار → بہاریں); no phone number rides along; seedScript writes the row
 * under the run database's asset id, leaves an existing row alone and refuses a hash that is not the fixture's.
 * Red-first: fails before the fixture exists.
 */
const assert = require('assert');
const path = require('path');
const K = require(path.join(__dirname, 'niete_lp_k5_scripts.cjs'));

let n = 0;
const t = async (name, fn) => { await fn(); n++; console.log('  ok  ' + name); };

(async () => {
  const fx = K.load();
  await t('the fixture holds every lesson the drivers name, at the version named', () => {
    for (const { lesson_id: lesson, version_stamp: v } of K.SCRIPTS) {
      const r = K.rowFor(lesson, fx, v);
      assert.ok(r, 'no row for ' + lesson + ' ' + v);
      assert.strictEqual(r.version_stamp, v, lesson);
      assert.ok(typeof r.content_hash === 'string' && r.content_hash.length >= 8, lesson + ' content_hash');
      assert.ok(r.slide_script && typeof r.slide_script === 'object' && Object.keys(r.slide_script).length, lesson + ' slide_script');
    }
  });
  await t('each script is one the quiz digest reads (a topic and something to ask about)', () => {
    process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://127.0.0.1:1';
    process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'test';
    // bot dependencies: this checkout's bot/node_modules, else the main checkout's (a worktree has none of its own),
    // the same rule bot/scripts/e2e/local-db.sh node_path() follows
    const fs = require('fs');
    const repo = path.resolve(__dirname, '..', '..', '..');
    if (!fs.existsSync(path.join(repo, 'bot', 'node_modules'))) {
      try {
        const common = require('child_process').execFileSync('git', ['-C', repo, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' }).trim();
        process.env.NODE_PATH = [path.join(path.dirname(common), 'bot', 'node_modules'), process.env.NODE_PATH].filter(Boolean).join(path.delimiter);
        require('module').Module._initPaths();
      } catch (_) { /* the require below says what is missing */ }
    }
    const { carry } = require(path.join(repo, 'bot/shared/services/quiz/lp-quiz-digest.service.js'));
    for (const { lesson_id: lesson, version_stamp: v } of K.SCRIPTS) {
      const c = carry(K.rowFor(lesson, fx, v).slide_script);
      const text = JSON.stringify(c);
      assert.ok(text.length > 400, lesson + ' carries too little: ' + text.slice(0, 200));
    }
  });
  await t('the Grade 3 Urdu script is "واحد اور جمع" and teaches بہار → بہاریں (L125\'s Given)', () => {
    const s = JSON.stringify(K.rowFor('grade_3_urdu_ch5_seg5', fx).slide_script);
    assert.ok(s.includes('واحد اور جمع') && s.includes('بہاریں'));
  });
  await t('L106: the August plan of "واحد اور جمع" is an August version (lp-ab-ch310 AUGUST), not the default', () => {
    const a = K.rowFor('grade_3_urdu_ch5_seg5', fx, 'v8u-20260816T2311');
    assert.ok(a && /^v8u?-202608/.test(a.version_stamp));
    assert.strictEqual(K.rowFor('grade_3_urdu_ch5_seg5', fx).version_stamp, 'v10card_14Oct');
    assert.ok(JSON.stringify(a.slide_script).includes('واحد اور جمع'));
  });
  await t('the Grade 5 Science script is a science lesson', () => {
    const s = JSON.stringify(K.rowFor('grade_5_general_science_ch1_seg3', fx).slide_script);
    assert.ok(/system|nervous|respirat|skelet/i.test(s));
  });
  await t('no phone number rides along', () => {
    assert.ok(!/\b(92|0)3\d{9}\b/.test(JSON.stringify(fx)));
  });
  await t('seedScript: inserts under the run asset id, idempotent, refuses a foreign hash', async () => {
    const r = K.rowFor('grade_4_urdu_ch5_seg1', fx);
    const inserted = []; const deleted = [];
    const fake = (asset, have) => ({
      get: async (p) => (/niete_lp_assets/.test(p) ? (asset ? [asset] : []) : have),
      insert: async (tb, rows) => { inserted.push({ tb, rows }); return rows; },
      del: async (p) => { deleted.push(p); return []; },
    });
    const a = { id: 'asset-1', version_stamp: r.version_stamp, content_hash: r.content_hash };
    const got = await K.seedScript(fake(a, []), 'grade_4_urdu_ch5_seg1', fx);
    assert.strictEqual(inserted.length, 1);
    assert.strictEqual(inserted[0].tb, 'niete_lp_asset_sources');
    assert.deepStrictEqual({ ...inserted[0].rows[0], slide_script: undefined }, { asset_id: 'asset-1', lesson_id: 'grade_4_urdu_ch5_seg1', version_stamp: r.version_stamp,
      content_hash: r.content_hash, slide_script: undefined, source_url: K.QA_SOURCE, verified: r.verified || 'qa' });
    assert.deepStrictEqual([got.asset_id, got.version_stamp, got.content_hash, got.seeded], ['asset-1', r.version_stamp, r.content_hash, true]);
    await got.cleanup();
    assert.ok(/asset_id=eq\.asset-1&source_url=eq\.qa-e2e-lane-seed/.test(deleted[0]));
    const again = await K.seedScript(fake(a, [{ asset_id: 'asset-1' }]), 'grade_4_urdu_ch5_seg1', fx);
    assert.strictEqual(inserted.length, 1); assert.strictEqual(again.seeded, false);
    await assert.rejects(K.seedScript(fake({ ...a, content_hash: 'zzzzzzzzzzzz' }, []), 'grade_4_urdu_ch5_seg1', fx), /hash/);
    await assert.rejects(K.seedScript(fake(null, []), 'grade_4_urdu_ch5_seg1', fx), /no grade_4_urdu_ch5_seg1/);
    await assert.rejects(K.seedScript(fake(a, []), 'grade_9_nothing', fx), /no fixture script/);
  });
  console.log(n + ' passed');
})().catch((e) => { console.error('FAIL', e && e.stack || e); process.exit(1); });
