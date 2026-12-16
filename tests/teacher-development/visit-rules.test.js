'use strict';
// queue #490 — the visit.* rule rows of the migration and ROW_DEFAULTS are the same list, row for row, so the code never runs on a number the
// operator cannot see and change. Also: the two switches ship OFF and the ledger table has the one-open-row guard.
const fs = require('fs');
const path = require('path');
const { ROW_DEFAULTS } = require('../../bot/shared/services/teacher-development/visit-need');

const sql = fs.readFileSync(path.join(__dirname, '..', '..', 'scripts', 'migrations', '2026-12-16-tde-visits.sql'), 'utf8');

test('every live-1 visit rule the migration adds equals ROW_DEFAULTS, with the same value', () => {
  const rows = {};
  for (const m of sql.matchAll(/\('live-1', '(visit\.[a-z_]+)', '((?:[^']|'')*)'::jsonb,/g)) rows[m[1]] = JSON.parse(m[2].replace(/''/g, "'"));
  expect(rows).toEqual(ROW_DEFAULTS);
});

test('both switches are seeded OFF and nobody is enrolled or listed by the migration', () => {
  expect(sql).toMatch(/\('tde_visits', '\{"on": false\}'::jsonb/);
  expect(sql).toMatch(/\('tde_visit_notice', '\{"on": false\}'::jsonb/);
  expect(sql).not.toMatch(/INSERT INTO tde_enrolments/);
});

test('at most one open row per teacher and version is a database rule, not a hope', () => {
  expect(sql).toMatch(/CREATE UNIQUE INDEX IF NOT EXISTS tde_visit_recommendations_one_open ON tde_visit_recommendations \(config_version, teacher_id\) WHERE status = 'open'/);
});

test('the down file drops only the ledger table and says why it is safe', () => {
  const down = fs.readFileSync(path.join(__dirname, '..', '..', 'scripts', 'migrations', '2026-12-16-tde-visits.down.sql'), 'utf8');
  expect(down).toMatch(/DROP TABLE IF EXISTS tde_visit_recommendations/);
  expect(down).toMatch(/destructive: reviewed/);
  expect(down).not.toMatch(/DELETE FROM/);
});
