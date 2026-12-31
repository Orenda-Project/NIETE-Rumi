'use strict';
/** V1.10.22 — users.role accepts 'admin'; nothing else about the column moves. SQL-text contract (no database). */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '../../infrastructure/supabase');
const code = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/--[^\n]*/g, '').replace(/\s+/g, ' ').toLowerCase().trim();
const UP = code('migrations/V1.10.22__users_admin_role.sql');
const DOWN = code('migrations/ROLLBACK_V1.10.22__users_admin_role.sql');

test('up: a 3 s lock_timeout, then the live list plus admin, with no table scan', () => {
  expect(UP.startsWith("set local lock_timeout = '3s';")).toBe(true);
  expect(UP).toContain("check (role in ('teacher', 'principal', 'coach', 'unregistered', 'admin')) not valid");
  expect(UP).not.toMatch(/update |delete |drop table|drop column/);
});

test('down: admins are parked before the old list returns', () => {
  expect(DOWN.indexOf("update users set role = 'unregistered' where role = 'admin'")).toBeLessThan(DOWN.indexOf('add constraint'));
  expect(DOWN).toContain("check (role in ('teacher', 'principal', 'coach', 'unregistered')) not valid");
});

test('registering on WhatsApp never overwrites an admin; coach and AEO are protected exactly as before', () => {
  const { roleToWrite, ADMIN_ROLES } = require('../../bot/shared/config/registration-roles');
  expect(roleToWrite('teacher', 'admin')).toBeNull();
  expect(roleToWrite('teacher', 'coach')).toBeNull();
  expect(roleToWrite('teacher', 'aeo')).toBeNull();
  expect(roleToWrite('admin', null)).toBeNull();
  expect(ADMIN_ROLES).toEqual(['coach', 'aeo', 'admin']);
});
