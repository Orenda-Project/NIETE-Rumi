'use strict';
/**
 * The web lane can load the Story Time registry the Trail v2 scenarios read.
 *
 * The lane's database carries challenge_passages (a migration applied per run: web_quiz_challenge_registry.sql), but
 * no row of it: the seed snapshot keeps no Story Time registry. So the lantern, the shelf, the new lamp's "longer
 * stories" and Story Time had nothing to name, and WQ232/WQ233/WQ239/WQ248 were BLOCKED as "Trail v2 ... off on this
 * lane". .claude/qa/web/features/web-quiz-child-page/trailv2.cjs now loads the sandbox's own practice rows from
 * .claude/qa/fixtures/web/challenge-passages.json into each run's database.
 *
 * Pinned here, statically (no database, so CI runs it):
 *   1. the fixture says where its rows came from, and holds only the practice pool;
 *   2. every column of every row is a challenge_passages column in the repo's complete schema (CREATE TABLE plus its
 *      ALTER TABLE ... ADD COLUMN lines), and every NOT NULL column with no default is filled;
 *   3. the rows the driver names are there in the state it relies on: en.read.1.story01 and en.listen.1.story01
 *      released and reviewed in band 1, en.read.1.story02 not released (the driver moves its release and puts it back),
 *      a reserve story present (it must never reach the shelf);
 *   4. no row carries a person's id (the registry is reference content, the same for every child).
 */
const fs = require('fs');
const path = require('path');

const REPO = path.resolve(__dirname, '..', '..');
const FIXTURE = '.claude/qa/fixtures/web/challenge-passages.json';
const SCHEMA = 'infrastructure/supabase/00_complete-schema.sql';
const read = (p) => fs.readFileSync(path.join(REPO, p), 'utf8');

/** challenge_passages as the complete schema makes it: column -> { notNull, hasDefault }. */
function schemaColumns() {
  const sql = read(SCHEMA);
  const m = /CREATE TABLE IF NOT EXISTS (?:public\.)?challenge_passages \(\n([\s\S]*?)\n\);/.exec(sql);
  if (!m) throw new Error(`${SCHEMA} has no CREATE TABLE challenge_passages`);
  const cols = {};
  for (const line of m[1].split('\n')) {
    const c = /^\s+([a-z_0-9]+)\s+([^,]+)/.exec(line);
    if (!c || /^(CONSTRAINT|PRIMARY|UNIQUE|CHECK|FOREIGN)$/i.test(c[1])) continue;
    cols[c[1]] = { notNull: /NOT NULL|PRIMARY KEY/i.test(c[2]), hasDefault: /DEFAULT/i.test(c[2]) };
  }
  const add = /ALTER TABLE (?:public\.)?challenge_passages\s+ADD COLUMN IF NOT EXISTS ([a-z_0-9]+)\s+([^;,]+)/g;
  let a;
  while ((a = add.exec(sql))) cols[a[1]] = cols[a[1]] || { notNull: /NOT NULL/i.test(a[2]), hasDefault: /DEFAULT/i.test(a[2]) };
  return cols;
}

describe('web lane: the Story Time registry fixture', () => {
  const fx = JSON.parse(read(FIXTURE));
  const rows = fx.rows;

  test('says where its rows came from, and is the practice pool only', () => {
    expect(fx._provenance).toMatch(/sandbox/);
    expect(fx._provenance).toMatch(/read-only/);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.pool === 'practice')).toBe(true);
  });

  test('every column is a challenge_passages column, and every required one is filled', () => {
    const cols = schemaColumns();
    const unknown = [...new Set(rows.flatMap((r) => Object.keys(r)))].filter((c) => !cols[c]);
    expect(unknown).toEqual([]);
    const required = Object.entries(cols).filter(([, c]) => c.notNull && !c.hasDefault).map(([k]) => k);
    const empty = rows.flatMap((r) => required.filter((k) => r[k] === null || r[k] === undefined).map((k) => `${r.passage_id}.${k}`));
    expect(empty).toEqual([]);
  });

  test('holds the rows the Trail v2 driver names, in the state it relies on', () => {
    const by = Object.fromEntries(rows.map((r) => [r.passage_id, r]));
    for (const id of ['en.read.1.story01', 'en.listen.1.story01']) {
      expect(by[id]).toBeDefined();
      expect(by[id].status).toBe('reviewed');
      expect(by[id].band).toBe(1);
      expect(Date.parse(by[id].released_at)).toBeLessThan(Date.now());
    }
    expect(by['en.read.1.story02']).toBeDefined();
    expect(by['en.read.1.story02'].released_at).toBeNull();
    expect(rows.some((r) => /\.reserve\d+$/.test(r.passage_id))).toBe(true);
    // a lamp opens "longer stories" for grade 3 only while band 2 has a released, reviewed English story (WQ239)
    expect(rows.some((r) => r.lang === 'en' && r.band === 2 && r.status === 'reviewed' && r.released_at && !/\.reserve\d+$/.test(r.passage_id))).toBe(true);
  });

  test('carries no person\'s id', () => {
    const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))];
    expect(keys.filter((k) => /(^|_)(teacher|student|school|user|child|canonical)(_id)?$|_by_id$/.test(k))).toEqual([]);
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    expect(rows.flatMap((r) => Object.values(r)).filter((v) => typeof v === 'string' && uuid.test(v))).toEqual([]);
  });
});
