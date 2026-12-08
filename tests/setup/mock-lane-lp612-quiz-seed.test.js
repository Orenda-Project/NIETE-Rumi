'use strict';
/**
 * The mock lane can seed the Grades 6-12 lesson the 6-12 quiz scenarios (training T71-T73) are made from.
 *
 * Those legs ask .claude/qa/shared/niete_training_db.py seed-lp612-delivery for "a Grade 8 maths lesson plan the
 * driver received" (--segment-like grade_8_mathematics*) and a Grade 7 one (grade_7_mathematics*). The helper copied
 * a REAL teacher's delivery of that book. The lane's seed keeps no teacher's deliveries, and of the 6-12 corpus only
 * Grade 6 and single segments, so on the lane there was nothing to copy: the helper exited, the driver read null and
 * every one of T71-T73 was BLOCKED "the 6-12 leg threw: SEED_612:null" (bd-kbo9h0.31.6).
 *
 * Now, with no delivery to copy, the helper hangs the delivery on a segment of that book: one the database has, else
 * the row in .claude/qa/fixtures/whatsapp/niete/quiz/lp612-segments.json, inserted for the run and deleted on
 * --restore. Pinned here, statically (no database, so CI runs it):
 *   1. the fixture has a row for every --segment-like the driver passes;
 *   2. every column of each row is a niete_lp612_segments column in the baseline dump, every NOT NULL column with no
 *      default is filled, and the CHECK-constrained values are allowed;
 *   3. the product's own /quiz provider (lp612.provider toItem) lists a delivery on that row, with no render, as a
 *      maths lesson titled by its subtopic, which is what T71 reads off the row.
 * The helper's own behaviour (insert, delivery with no render, restore) is pinned in
 * .claude/qa/shared/test_niete_training_db.py.
 */
const fs = require('fs');
const path = require('path');
const { REPO } = require('./test-seam-gates-lib');

jest.mock('../../bot/shared/config/supabase', () => ({ from: () => { throw new Error('no database in this test'); } }));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn() }));
jest.mock('../../bot/shared/utils/structured-logger', () => ({ logEvent: jest.fn() }));

const read = (p) => fs.readFileSync(path.join(REPO, p), 'utf8');
const FIXTURE = '.claude/qa/fixtures/whatsapp/niete/quiz/lp612-segments.json';
const DRIVER = '.claude/qa/shared/training-quiz-gen.cjs';
const BASELINE = 'supabase/baseline/schema.sql';

/** niete_lp612_segments as the baseline dump creates it: column -> { notNull, hasDefault }, plus its CHECKs. */
function baselineSegments() {
  const m = /CREATE TABLE public\.niete_lp612_segments \(\n([\s\S]*?)\n\);/.exec(read(BASELINE));
  if (!m) throw new Error(`${BASELINE} has no CREATE TABLE public.niete_lp612_segments`);
  const cols = {};
  const checks = {};
  for (const line of m[1].split('\n')) {
    const k = /CONSTRAINT \w+ CHECK \(\(\((\w+) = ANY \(ARRAY\[(.*?)\]\)\)\)\)/.exec(line);
    if (k) { checks[k[1]] = [...k[2].matchAll(/'([^']*)'::text/g)].map((x) => x[1]); continue; }
    const c = /^\s+(\w+) (.+?),?$/.exec(line);
    if (!c || c[1] === 'CONSTRAINT') continue;
    cols[c[1]] = { notNull: / NOT NULL/.test(c[2]), hasDefault: / DEFAULT /.test(c[2]) };
  }
  return { cols, checks };
}

/** The --segment-like patterns the driver's seed-lp612-delivery calls pass. */
function driverPatterns() {
  return [...read(DRIVER).matchAll(/'seed-lp612-delivery', \['--segment-like', '([^']+)'/g)].map((m) => m[1]);
}

/** PostgREST `like` with `*` as the wildcard, as the helper sends it. */
const likeMatch = (pattern, id) => new RegExp('^' + pattern.split('*').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$').test(id);

const rows = () => JSON.parse(read(FIXTURE)).segments;

describe('the mock lane can seed the 6-12 lesson a 6-12 quiz is made from', () => {
  test('the fixture has a segment for every book the driver asks for', () => {
    const patterns = driverPatterns();
    expect(patterns).toEqual(expect.arrayContaining(['grade_8_mathematics*', 'grade_7_mathematics*']));
    for (const p of patterns) expect([p, rows().some((r) => likeMatch(p, r.segment_id))]).toEqual([p, true]);
  });

  test('every row fits niete_lp612_segments as the baseline dump creates it', () => {
    const { cols, checks } = baselineSegments();
    const required = Object.entries(cols).filter(([, c]) => c.notNull && !c.hasDefault).map(([n]) => n);
    expect(required).toEqual(expect.arrayContaining(['segment_id', 'book_stem', 'grade', 'subject', 'chapter_key', 'subtopic_title', 'menu_title']));
    for (const r of rows()) {
      expect([r.segment_id, Object.keys(r).filter((k) => !cols[k])]).toEqual([r.segment_id, []]);
      expect([r.segment_id, required.filter((k) => r[k] == null)]).toEqual([r.segment_id, []]);
      for (const [col, allowed] of Object.entries(checks)) if (r[col] !== undefined) expect([r.segment_id, col, allowed.includes(r[col])]).toEqual([r.segment_id, col, true]);
      expect(r.notes).toBeUndefined();   // the helper sets notes to its restore mark
    }
  });

  test('the /quiz provider lists a delivery on each row, with no render, as a maths lesson titled by its subtopic', () => {
    const Provider = require('../../bot/shared/services/quiz/providers/lp612.provider');
    for (const seg of rows()) {
      const item = Provider.toItem({ id: 'd1', segment_id: seg.segment_id, lang: seg.language, template_version: 'qa-v1', render_id: null, delivered_at: '2026-12-03T05:00:00Z' }, seg);
      expect([seg.segment_id, item && item.subject, item && item.topic, item && item.grade]).toEqual([seg.segment_id, 'maths', seg.subtopic_title, seg.grade]);
    }
  });
});
