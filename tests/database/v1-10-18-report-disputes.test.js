'use strict';
/**
 * V1.10.18 (q377 / bd-vsel51) — report_disputes: a teacher's detailed dispute of her coaching report.
 * SQL-text contract test (no database): one row per report, additive, re-runnable, reversed by its rollback,
 * mirrored in the fresh-install schema. No score column of any table is touched.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '../../infrastructure/supabase');
const raw = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const code = (f) => raw(f).replace(/--[^\n]*/g, '').replace(/\s+/g, ' ').toLowerCase();
const UP = code('migrations/V1.10.18__report_disputes.sql');
const DOWN = code('migrations/ROLLBACK_V1.10.18__report_disputes.sql');

test('creates report_disputes, one row per report, re-runnable', () => {
  expect(UP).toContain('create table if not exists report_disputes');
  expect(UP).toMatch(/coaching_session_id uuid not null unique references coaching_sessions \(id\)/);
  expect(UP).toMatch(/teacher_user_id uuid not null references users \(id\)/);
  expect(UP).toMatch(/school_id uuid references schools \(id\)/);
  expect(UP).toMatch(/id uuid primary key default gen_random_uuid\(\)/);
});

test('the dispute is detailed: items as a json array, scope, reason text, voice note key', () => {
  expect(UP).toMatch(/scope text not null check \(scope in \('indicators', 'report'\)\)/);
  expect(UP).toMatch(/items jsonb not null default '\[\]'::jsonb check \(jsonb_typeof\(items\) = 'array'\)/);
  expect(UP).toMatch(/reason_text text check \(length\(reason_text\) <= 1000\)/);
  expect(UP).toContain('voice_note_key text');
  expect(UP).toMatch(/created_at timestamptz not null default now\(\)/);
  // D9: a soft-delete column, so a withdrawn dispute is hidden, not lost.
  expect(UP).toMatch(/deleted_at timestamptz,? ?\)/);
});

test('RLS on, the dashboard read role can select, nothing destructive, PostgREST reloaded last', () => {
  expect(UP).toContain('alter table report_disputes enable row level security');
  expect(UP).not.toMatch(/drop |delete from|truncate|update /);
  expect(UP.trim().endsWith("notify pgrst, 'reload schema';")).toBe(true);
});

test('no score is written: the migration names no coaching_sessions or metrics column', () => {
  expect(UP).not.toMatch(/alter table coaching_sessions|alter table coaching_quality_metrics/);
});

test('the rollback drops only the table', () => {
  const stmts = DOWN.split(';').map((s) => s.trim()).filter(Boolean);
  // No BEGIN/COMMIT: the migration runner's exec_sql refuses transaction control, and one call is one transaction.
  expect(stmts).toEqual(['drop table if exists report_disputes']);
});

test('the fresh-install schema carries the table', () => {
  expect(code('00_complete-schema.sql')).toContain('create table if not exists report_disputes');
});
