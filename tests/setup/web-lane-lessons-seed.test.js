'use strict';
/**
 * The web lane can seed what the Lesson Plans scenarios need and its demo database lacks (bd-kbo9h0.31.14).
 *
 * Run 20261204-062952-dfc52bc-mock-web left 40 tests/features/web/teacher-lessons.feature scenarios BLOCKED on demo data:
 *   · no grades 1–5 learning outcomes (assessment_topics is not in the seed): GET /lp612/own/goals answered 0;
 *   · a grades 6–12 catalogue of one lesson per grade: no Grade 7/8 General Science, no Grade 10 Chemistry, and no
 *     chapter with a next lesson;
 *   · no FLN corpus: the test portal had no FLN_CORPUS_BASE, so /api/portal/fln/catalogue answered 503.
 * The first two are .claude/qa/web/flows/lessons-seed.cjs (the sandbox's own rows, inserted into the run's database);
 * the third is dev-portal.sh's FLN_CORPUS_BASE (scripts/dev-portal.test.sh R4c) plus the bundle version below.
 * Pinned here statically (no database, so CI runs it):
 *   1. every fixture row fits its table as the baseline dump creates it (no unknown column, every NOT NULL one filled);
 *   2. the product's own reader (lp612-own-goal.store goalRows) lists outcomes from the fixture for every grades 1–5
 *      grade+subject the scenarios open, and the 6–12 rows for the subjects they open;
 *   3. each seeded chapter has a lesson with a next lesson; Grade 10 Chemistry has a mixed-SLO lesson and one that is not;
 *   4. the lane's golden database names an FLN bundle version the run's file store can serve.
 */
const fs = require('fs');
const path = require('path');
const { REPO } = require('./test-seam-gates-lib');

jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn() }));
jest.mock('../../bot/shared/utils/structured-logger', () => ({ logEvent: jest.fn() }));

const read = (p) => fs.readFileSync(path.join(REPO, p), 'utf8');
const Seed = require('../../.claude/qa/web/flows/lessons-seed.cjs');
const rowsOf = (table) => JSON.parse(fs.readFileSync(Seed.FIXTURES.find((f) => f.table === table).file, 'utf8')).rows;

/** A table as the baseline dump creates it: column -> { notNull, hasDefault }. */
function baselineTable(table) {
  const m = new RegExp(`CREATE TABLE public\\.${table} \\(\\n([\\s\\S]*?)\\n\\);`).exec(read('supabase/baseline/schema.sql'));
  if (!m) throw new Error(`schema.sql has no CREATE TABLE public.${table}`);
  const cols = {};
  for (const line of m[1].split('\n')) {
    const c = /^\s+(\w+) (.+?),?$/.exec(line);
    if (!c || c[1] === 'CONSTRAINT') continue;
    cols[c[1]] = { notNull: / NOT NULL/.test(c[2]), hasDefault: / DEFAULT /.test(c[2]) };
  }
  return cols;
}

/** A stand-in for the supabase-js query chain over the fixture rows (eq filters only, as goalRows uses). */
function fakeClient(tables) {
  return {
    from(t) {
      const f = [];
      const q = {
        select: () => q,
        eq: (c, v) => { f.push([c, v]); return q; },
        limit: async () => ({ data: (tables[t] || []).filter((r) => f.every(([c, v]) => r[c] === v)), error: null }),
      };
      return q;
    },
  };
}

describe('the web lane seeds the Lesson Plans reference rows its demo database lacks', () => {
  test.each(Seed.FIXTURES.map((f) => [f.table]))('every %s row fits the table as the baseline dump creates it', (table) => {
    const cols = baselineTable(table);
    const key = Seed.FIXTURES.find((f) => f.table === table).key;
    const required = Object.entries(cols).filter(([, c]) => c.notNull && !c.hasDefault).map(([n]) => n);
    const rows = rowsOf(table);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect([r[key], Object.keys(r).filter((k) => !cols[k])]).toEqual([r[key], []]);
      expect([r[key], required.filter((k) => r[k] == null)]).toEqual([r[key], []]);
      // json_populate_recordset gives NULL, not the column default, for a key the row lacks: every column is present
      expect([r[key], Object.keys(cols).filter((k) => !(k in r))]).toEqual([r[key], []]);
    }
    expect(new Set(rows.map((r) => r[key])).size).toBe(rows.length);
  });

  test('the insert is idempotent and keeps rows the run already has', () => {
    for (const f of Seed.FIXTURES) {
      const sql = Seed.insertSql(f, [{ [f.key]: "it's" }]);
      expect(sql).toMatch(new RegExp(`^insert into public\\.${f.table} select \\* from json_populate_recordset\\(null::public\\.${f.table}, `));
      expect(sql).toMatch(new RegExp(`on conflict \\(${f.key}\\) do nothing;\\n$`));
      expect(sql).toContain(`[{"${f.key}":"it's"}]`);
    }
  });

  test('the product lists grades 1–5 learning outcomes from the fixture for every grade+subject a scenario opens', async () => {
    const { goalRows } = require('../../bot/shared/services/lp612-own-goal.store');
    const client = fakeClient({ assessment_topics: rowsOf('assessment_topics') });
    for (const [grade, subject] of [[3, 'math'], [4, 'math'], [3, 'english'], [5, 'english'], [4, 'urdu']]) {
      const goals = await goalRows(client, { grade, subject });
      expect([grade, subject, goals.length > 0]).toEqual([grade, subject, true]);
    }
  });

  test('the product lists the seeded grades 6–12 subjects, each chapter with a next lesson', async () => {
    const { goalRows } = require('../../bot/shared/services/lp612-own-goal.store');
    const segs = rowsOf('niete_lp612_segments');
    const client = fakeClient({ niete_lp612_segments: segs });
    for (const [grade, subject, chapter] of Seed.CHAPTERS) {
      const goals = await goalRows(client, { grade, subject });
      expect([grade, subject, goals.length > 1]).toEqual([grade, subject, true]);
      const ch = segs.filter((s) => s.grade === grade && s.subject === subject && s.chapter_key === chapter);
      expect([grade, subject, ch.some((s) => s.next_segment_id && ch.some((n) => n.segment_id === s.next_segment_id))]).toEqual([grade, subject, true]);
    }
    expect(Seed.CHAPTERS).toEqual(expect.arrayContaining([[7, 'General Science', 'c01'], [8, 'General Science', 'c01'], [10, 'Chemistry', 'c05']]));
  });

  test('Grade 10 Chemistry has a lesson whose SLOs are mixed and one whose SLOs are not', () => {
    const { sloMix } = require('../../bot/shared/services/lp612-own-slo');
    const chem = rowsOf('niete_lp612_segments').filter((s) => s.grade === 10 && s.subject === 'Chemistry' && s.lp_type === 'content');
    expect(chem.some((s) => sloMix(s.segment_id))).toBe(true);
    expect(chem.some((s) => !sloMix(s.segment_id))).toBe(true);
  });

  test('the golden database names an FLN bundle version the corpus service accepts', () => {
    const m = /update public\.app_settings set value = to_jsonb\('(v\d+-\d{8}-[0-9a-f]{8})'::text\)[^;]*where key = 'fln_corpus_version';/.exec(read('supabase/baseline/seed-overrides.sql'));
    expect(m).not.toBeNull();
    expect(m[1]).toMatch(/^v\d+-\d{8}-[0-9a-f]{8}$/); // fln-corpus.service VERSION_RE
  });
});
