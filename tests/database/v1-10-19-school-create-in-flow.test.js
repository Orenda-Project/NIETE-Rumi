'use strict';
/**
 * V1.10.19 (bd-d2bdah / q467) — a teacher adds her own school in the registration Flow and invites peers.
 * SQL-text contract test (no database): additive only, a 3 s lock_timeout first, no foreign key onto a live table,
 * re-runnable, reversed by its rollback, mirrored in the fresh-install schema.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '../../infrastructure/supabase');
const raw = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const code = (f) => raw(f).replace(/--[^\n]*/g, '').replace(/\s+/g, ' ').toLowerCase();
const UP = code('migrations/V1.10.19__school_create_in_flow.sql');
const DOWN = code('migrations/ROLLBACK_V1.10.19__school_create_in_flow.sql');

test('the first statement sets a 3 s lock_timeout for the transaction', () => {
  expect(UP.trim().startsWith("set local lock_timeout = '3s';")).toBe(true);
  expect(DOWN.trim().startsWith("set local lock_timeout = '3s';")).toBe(true);
});

test('schools gets five nullable columns, each re-runnable, none with a default or a foreign key', () => {
  for (const col of ['school_type', 'created_by_user_id', 'reviewed_at', 'merged_into_id', 'possible_duplicate_of']) {
    expect(UP).toMatch(new RegExp(`alter table schools add column if not exists ${col} `));
  }
  const alters = UP.split(';').filter((s) => s.includes('alter table schools'));
  expect(alters).toHaveLength(5);
  for (const a of alters) {
    expect(a).not.toMatch(/ default |not null|references/);
  }
  expect(UP).toMatch(/school_type text check \(school_type in \('nfe', 'formal'\)\)/);
});

test('no foreign key reaches users or any other big live table; only the small schools table and our own invites', () => {
  expect(UP).not.toMatch(/references users/);
  const refs = [...UP.matchAll(/references (\w+)/g)].map((m) => m[1]).sort();
  // school_invites.school_id, school_merges.from_school_id, school_merges.into_school_id, school_invite_joins.invite_id
  expect(refs).toEqual(['school_invites', 'schools', 'schools', 'schools']);
});

test('the merge log is a plural table name with both school ids referencing schools (data-standards D3, D14)', () => {
  expect(UP).toMatch(/create table if not exists school_merges \(/);
  expect(UP).toMatch(/from_school_id uuid not null references schools \(id\)/);
  expect(UP).toMatch(/into_school_id uuid not null references schools \(id\)/);
});

test('the invite code has a fixed alphabet without look-alikes and is unique', () => {
  expect(UP).toMatch(/code text not null unique check \(code ~ '\^\[a-hj-np-z2-9\]\{6\}\$'\)/);
});

test('three new tables, RLS on, re-runnable', () => {
  for (const t of ['school_invites', 'school_invite_joins', 'school_merges']) {
    expect(UP).toContain(`create table if not exists ${t}`);
    expect(UP).toContain(`alter table ${t} enable row level security`);
  }
});

test('nothing destructive; the one UPDATE is the NFE backfill of three named rows; PostgREST reloaded last', () => {
  expect(UP).not.toMatch(/drop |delete from|truncate/);
  const updates = UP.split(';').filter((s) => /^\s*update /.test(s));
  expect(updates).toHaveLength(1);
  expect(updates[0]).toMatch(/update schools set school_type = 'nfe' where name in \('nfe - becs', 'nfe - nchd', 'nfe - nef'\) and school_type is null/);
  expect(UP.trim().endsWith("notify pgrst, 'reload schema';")).toBe(true);
});

test('the rollback drops only what the migration added, in dependency order', () => {
  const stmts = DOWN.split(';').map((s) => s.trim()).filter(Boolean);
  expect(stmts).toEqual([
    "set local lock_timeout = '3s'",
    'drop table if exists school_merges',
    'drop table if exists school_invite_joins',
    'drop table if exists school_invites',
    'alter table schools drop column if exists possible_duplicate_of',
    'alter table schools drop column if exists merged_into_id',
    'alter table schools drop column if exists reviewed_at',
    'alter table schools drop column if exists created_by_user_id',
    'alter table schools drop column if exists school_type',
  ]);
});

test('the fresh-install schema carries the columns and the tables', () => {
  const mirror = code('00_complete-schema.sql');
  for (const col of ['school_type', 'created_by_user_id', 'reviewed_at', 'merged_into_id', 'possible_duplicate_of']) {
    expect(mirror).toContain(`alter table schools add column if not exists ${col} `);
  }
  for (const t of ['school_invites', 'school_invite_joins', 'school_merges']) {
    expect(mirror).toContain(`create table if not exists ${t}`);
  }
});
