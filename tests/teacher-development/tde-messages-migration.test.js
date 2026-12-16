'use strict';
// queue #492 — the migration and the code agree: the rule rows are the code's DEFAULTS, the switch is seeded OFF, the table is unique per teacher/kind/key.
const fs = require('fs');
const path = require('path');
const { DEFAULTS } = require('../../bot/shared/services/teacher-development/messages/rules');

const dir = path.join(__dirname, '..', '..', 'scripts', 'migrations');
const sql = fs.readFileSync(path.join(dir, '2026-12-16-tde-messages.sql'), 'utf8');
const down = fs.readFileSync(path.join(dir, '2026-12-16-tde-messages.down.sql'), 'utf8');

test('every messages.* rule row is a code default, same value, and no journey text is seeded', () => {
  const rows = {};
  for (const m of sql.matchAll(/\('live-1', '([a-z_.0-9]+)', '((?:[^']|'')*)'::jsonb,/g)) rows[m[1]] = JSON.parse(m[2].replace(/''/g, "'"));
  expect(rows).toEqual(DEFAULTS);
  expect(Object.keys(rows).some((k) => k.startsWith('messages.journey.'))).toBe(false);
});
test('every rule key passes the tde_engine_rules key CHECK', () => {
  for (const k of Object.keys(DEFAULTS)) expect(k).toMatch(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/);
});
test('the switch is seeded off', () => {
  expect(sql).toMatch(/\('tde_messages', '\{"mode": "off"\}'::jsonb/);
});
test('one row per teacher, kind and key; RLS on; the ledger holds no name, phone or text column', () => {
  expect(sql).toMatch(/UNIQUE \(config_version, teacher_id, message_kind, message_key\)/);
  expect(sql).toMatch(/ENABLE ROW LEVEL SECURITY/);
  const ddl = sql.slice(sql.indexOf('CREATE TABLE'), sql.indexOf(');', sql.indexOf('CREATE TABLE')));
  expect(ddl).not.toMatch(/\b(name|phone|phone_number|body|text|message_text)\b\s+text/);
});
test('soft delete (D9): the table has deleted_at, and a re-run adds it to a table that shipped without it', () => {
  expect(sql).toMatch(/deleted_at timestamptz,/);
  expect(sql).toMatch(/ALTER TABLE tde_teacher_messages ADD COLUMN IF NOT EXISTS deleted_at timestamptz;/);
  expect(sql).toMatch(/COMMENT ON COLUMN tde_teacher_messages\.deleted_at/);
});
test('the down file drops only this table and marks the destructive step', () => {
  expect(down).toMatch(/DROP TABLE IF EXISTS tde_teacher_messages/);
  expect(down).toMatch(/-- destructive: reviewed/);
  expect(down).not.toMatch(/DELETE/i);
});
test('rule defaults line up with the allowed week-end weekday and window', () => {
  expect(DEFAULTS['messages.week_end.weekday']).toBeGreaterThanOrEqual(0);
  expect(DEFAULTS['messages.week_end.weekday']).toBeLessThanOrEqual(6);
  expect(DEFAULTS['messages.window.last_hour']).toBeLessThan(21); // quiet hours start 21:00
});
