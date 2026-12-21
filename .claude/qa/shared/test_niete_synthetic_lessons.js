#!/usr/bin/env node
'use strict';
/* Guard (bd-kbo9h0.31.29): the SYNTHETIC classroom recordings COA97–COA101 upload.
 * Each is an Ogg file the generator wrote from its fictional script (labelled SYNTHETIC in its name), long enough to be
 * a lesson, and the two Grade 2 English versions differ in exactly the move the scenarios turn on: the We Do partner
 * talk is absent from skip_partner and present in did_partner. Red: no fixtures. */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const DIR = path.resolve(__dirname, '..', 'fixtures', 'whatsapp', 'niete', 'media', 'synthetic-lessons');
const GEN = path.join(DIR, 'make-synthetic-lessons.cjs');
let fail = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };

ok(fs.existsSync(GEN), 'the generator is committed beside the recordings');
const src = fs.existsSync(GEN) ? fs.readFileSync(GEN, 'utf8') : '';
ok(/SYNTHETIC/.test(src) && /never used/.test(src), 'the generator says the recordings are synthetic and no real person\'s recording is used');
const { SCRIPTS } = fs.existsSync(GEN) ? require(GEN) : { SCRIPTS: {} };
const names = ['SYNTHETIC_g2_english_skip_partner', 'SYNTHETIC_g2_english_did_partner', 'SYNTHETIC_g5_english'];
for (const n of names) {
  const f = path.join(DIR, n + '.ogg');
  const has = fs.existsSync(f);
  ok(has, n + '.ogg exists');
  if (!has) continue;
  const head = Buffer.alloc(4); const fd = fs.openSync(f, 'r'); fs.readSync(fd, head, 0, 4, 0); fs.closeSync(fd);
  ok(head.toString('latin1') === 'OggS', n + '.ogg is an Ogg file');
  let dur = 0;
  try { dur = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8' }).trim()); } catch (_) { dur = -1; }
  ok(dur >= 930, n + ' lasts at least 15.5 minutes — the bot analyses a lesson of 15 minutes or more (' + dur + ' s)');
  ok(Array.isArray(SCRIPTS[n]) && SCRIPTS[n].length > 10, n + ' has its script in the generator');
}
const text = (n) => (SCRIPTS[n] || []).map((l) => l[1]).join(' ');
const PARTNER = /turn to your partner/i;
ok(!PARTNER.test(text('SYNTHETIC_g2_english_skip_partner')) && /work alone/i.test(text('SYNTHETIC_g2_english_skip_partner')), 'skip_partner leaves the partner talk out');
ok(PARTNER.test(text('SYNTHETIC_g2_english_did_partner')), 'did_partner does the partner talk');
// the plan's warm-up (m1) ends with a partner sentence: done in did_partner, left out of skip_partner
const WARM = /tell your partner one sentence/i;
ok(WARM.test(text('SYNTHETIC_g2_english_did_partner')) && !WARM.test(text('SYNTHETIC_g2_english_skip_partner')), 'the warm-up partner sentence is in did_partner only');
process.exit(fail ? 1 : 0);
