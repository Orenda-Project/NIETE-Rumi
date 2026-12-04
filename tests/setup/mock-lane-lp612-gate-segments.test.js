'use strict';
/**
 * The mock lane can reach every 6-12 segment the lesson-plan content-gate drives ask for (bd-kbo9h0.31.6).
 *
 * lesson-plan.cjs contentGate() asks lp612-gate-drive.cjs for one Grades 6-12 lesson per scenario (L74, L77–L79, L83,
 * L84, L86, L87). The lane's seed keeps Grade 6 and single segments of the corpus (supabase/baseline/seed-keep.json);
 * a segment it does not keep must be in .claude/qa/fixtures/whatsapp/niete/lesson-plan/lp612-gate-segments.json, which
 * the drive inserts into the run's private database. Without it the Flow never offers the lesson and the scenario
 * cannot run. Pinned statically (no database, so CI runs it):
 *   1. every segment the driver names is kept by the seed or carried by the fixture;
 *   2. every fixture row fits niete_lp612_segments as the baseline dump creates it (columns, NOT NULLs, CHECKs);
 *   3. the walk's labels exist on each row: grade, subject, chapter number, menu title.
 */
const fs = require('fs');
const path = require('path');
const { REPO } = require('./test-seam-gates-lib');

const read = (p) => fs.readFileSync(path.join(REPO, p), 'utf8');
const FIXTURE = '.claude/qa/fixtures/whatsapp/niete/lesson-plan/lp612-gate-segments.json';
const DRIVER = '.claude/qa/shared/features/lesson-plan.cjs';
const KEEP = 'supabase/baseline/seed-keep.json';
const BASELINE = 'supabase/baseline/schema.sql';

function baselineSegments() {
  const m = /CREATE TABLE public\.niete_lp612_segments \(\n([\s\S]*?)\n\);/.exec(read(BASELINE));
  const cols = {}; const checks = {};
  for (const line of m[1].split('\n')) {
    const k = /CONSTRAINT \w+ CHECK \(\(\((\w+) = ANY \(ARRAY\[(.*?)\]\)\)\)\)/.exec(line);
    if (k) { checks[k[1]] = [...k[2].matchAll(/'([^']*)'::text/g)].map((x) => x[1]); continue; }
    const c = /^\s+(\w+) (.+?),?$/.exec(line);
    if (!c || c[1] === 'CONSTRAINT') continue;
    cols[c[1]] = { notNull: / NOT NULL/.test(c[2]), hasDefault: / DEFAULT /.test(c[2]) };
  }
  return { cols, checks };
}

const driven = () => [...read(DRIVER).matchAll(/segmentId: '([^']+)'/g)].map((m) => m[1]);
const kept = () => JSON.parse(read(KEEP)).niete_lp612_segments.map((r) => r[0]);
// Grade 6 is kept whole by the seed (seed-keep.json lists its segments one by one).
const fixtureRows = () => JSON.parse(read(FIXTURE)).segments;

describe('the mock lane can reach every 6-12 segment the content-gate drives ask for', () => {
  test('every driven segment is kept by the seed or carried by the fixture', () => {
    const ids = driven();
    expect(ids.length).toBeGreaterThanOrEqual(5);
    const have = new Set([...kept(), ...fixtureRows().map((r) => r.segment_id)]);
    expect(ids.filter((id) => !have.has(id) && !/^grade_6_/.test(id))).toEqual([]);
  });

  test('every fixture row fits niete_lp612_segments as the baseline dump creates it', () => {
    const { cols, checks } = baselineSegments();
    const required = Object.entries(cols).filter(([, c]) => c.notNull && !c.hasDefault).map(([n]) => n);
    for (const r of fixtureRows()) {
      expect([r.segment_id, Object.keys(r).filter((k) => !cols[k])]).toEqual([r.segment_id, []]);
      expect([r.segment_id, required.filter((k) => r[k] == null)]).toEqual([r.segment_id, []]);
      for (const [col, allowed] of Object.entries(checks)) if (r[col] !== undefined) expect([r.segment_id, col, allowed.includes(r[col])]).toEqual([r.segment_id, col, true]);
    }
  });

  test('each fixture row carries the labels the Flow walk picks by', () => {
    for (const r of fixtureRows()) {
      expect([r.segment_id, Number.isInteger(r.grade) && r.grade >= 6, !!r.subject, Number.isInteger(r.chapter_number), !!r.menu_title, r.is_current])
        .toEqual([r.segment_id, true, true, true, true, true]);
    }
  });
});
