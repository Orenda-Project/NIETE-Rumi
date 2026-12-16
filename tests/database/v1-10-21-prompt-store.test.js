'use strict';
/**
 * V1.10.21 (q484) — the prompt store: three tables for the Digital Coach's prompts as versioned rows.
 * SQL-text contract test (no database): immutable versions, label history written by trigger, RLS on, nothing destructive,
 * reversed by its rollback, mirrored in the fresh-install schema.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '../../infrastructure/supabase');
const raw = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const code = (f) => raw(f).replace(/--[^\n]*/g, '').replace(/\s+/g, ' ').toLowerCase();
const UP = code('migrations/V1.10.21__prompt_store.sql');
const DOWN = code('migrations/ROLLBACK_V1.10.21__prompt_store.sql');

test('creates the three tables, re-runnable', () => {
  for (const t of ['prompt_versions', 'prompt_labels', 'prompt_label_changes']) {
    expect(UP).toContain(`create table if not exists ${t}`);
    expect(UP).toContain(`alter table ${t} enable row level security`);
  }
});

test('a version is one row per (key, version), with its sha and author', () => {
  expect(UP).toMatch(/constraint prompt_versions_key_version_uniq unique \(key, version\)/);
  expect(UP).toMatch(/sha256 text not null check \(sha256 ~ '\^\[0-9a-f\]\{64\}\$'\)/);
  expect(UP).toMatch(/created_by text not null/);
  expect(UP).toMatch(/id uuid primary key default gen_random_uuid\(\)/);
});

test('a label can only point at a stored version, and only production/candidate/draft exist', () => {
  expect(UP).toMatch(/label text not null check \(label in \('production', 'candidate', 'draft'\)\)/);
  expect(UP).toMatch(/foreign key \(key, version\) references prompt_versions \(key, version\)/);
  expect(UP).toMatch(/constraint prompt_labels_key_label_uniq unique \(key, label\)/);
  expect(UP).toMatch(/create table if not exists prompt_labels \( id uuid primary key/);
});

test('versions and history are append-only (trigger refuses update and delete)', () => {
  expect(UP).toMatch(/create trigger prompt_versions_immutable before update or delete on prompt_versions/);
  expect(UP).toMatch(/create trigger prompt_label_changes_immutable before update or delete on prompt_label_changes/);
  expect(UP).toContain("raise exception '% is append-only: % refused'");
});

test('every label move writes its history row by trigger', () => {
  expect(UP).toMatch(/create trigger prompt_labels_change_log after insert or update or delete on prompt_labels/);
  for (const a of ["'set'", "'move'", "'remove'"]) expect(UP).toContain(a);
});

test('nothing destructive on existing data; PostgREST reloaded last', () => {
  expect(UP).not.toMatch(/drop table|delete from|truncate|update prompt|insert into prompt_versions/);
  expect(UP).toContain("notify pgrst, 'reload schema'");
});

test('the rollback drops only what the migration added', () => {
  const stmts = DOWN.split(';').map((s) => s.trim()).filter(Boolean);
  expect(stmts).toEqual([
    'drop table if exists prompt_label_changes',
    'drop table if exists prompt_labels',
    'drop table if exists prompt_versions',
    'drop function if exists prompt_labels_record_change()',
    'drop function if exists prompt_store_refuse_change()',
    "notify pgrst, 'reload schema'",
  ]);
});

test('the fresh-install schema carries the tables and triggers', () => {
  const schema = code('00_complete-schema.sql');
  for (const t of ['prompt_versions', 'prompt_labels', 'prompt_label_changes']) expect(schema).toContain(`create table if not exists ${t}`);
  expect(schema).toContain('create trigger prompt_labels_change_log');
});
