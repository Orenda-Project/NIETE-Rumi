'use strict';
const { createMemorySupabase } = require('../fixtures/memory-supabase');
const { run } = require('../../scripts/create-admin-user');

const hash = async (p) => `hash:${p}`;
const make = (users = [], listed = []) => createMemorySupabase({ users, app_settings: [{ key: 'portal_analytics_only', value: listed }] }, { unique: { users: ['phone_number'] } });
const PHONE = '923001110009';

test('an account name makes an admin the login accepts; the password is only returned', async () => {
  const db = make();
  const out = await run({ supabase: db, hash, account: 'NIETE-Admin', display: 'NIETE Admin', commit: true });
  expect(out).toMatchObject({ action: 'create', signInAs: 'niete-admin' });
  expect(out.password).toMatch(/^[A-Za-z2-9]{14}$/);
  expect(db.tables.users[0]).toMatchObject({ phone_number: 'admin:niete-admin', role: 'admin', school_id: null, portal_activated: true, portal_password_hash: `hash:${out.password}` });
});

test('without --commit nothing is written', async () => {
  const db = make();
  expect(await run({ supabase: db, hash, account: 'niete-admin', display: 'A' })).toMatchObject({ password: null });
  expect(db.tables.users).toHaveLength(0);
});

test.each([
  ['a teacher', { role: 'teacher' }], ['a coach', { role: 'coach' }], ['a principal', { role: 'principal' }],
  ['someone at a school', { role: null, school_id: 's' }], ['a closed account', { role: null, deleted_at: 'x' }], ['an admin', { role: 'admin' }],
])("%s's phone is refused, untouched", async (_n, over) => {
  const db = make([{ id: 'u', phone_number: PHONE, school_id: null, deleted_at: null, ...over }]);
  const before = JSON.stringify(db.tables.users);
  await expect(run({ supabase: db, hash, phone: PHONE, display: 'A', commit: true })).rejects.toThrow('REFUSED');
  expect(JSON.stringify(db.tables.users)).toBe(before);
});

test("an analytics account's name is refused", async () => {
  const db = make([{ id: 'u', phone_number: 'analytics:fde', role: 'unregistered' }]);
  await expect(run({ supabase: db, hash, account: 'fde', display: 'A', commit: true })).rejects.toThrow('analytics');
});

test('an analytics account that signs in by phone is refused', async () => {
  const db = make([{ id: 'u', phone_number: PHONE, role: 'unregistered', school_id: null, deleted_at: null }], ['u']);
  await expect(run({ supabase: db, hash, phone: PHONE, display: 'A', commit: true })).rejects.toThrow('analytics');
});

test("an analytics account cannot be made with an admin's name", async () => {
  const db = make([{ id: 'u', phone_number: 'admin:one', role: 'admin' }]);
  await expect(require('../../scripts/create-analytics-user').run({ supabase: db, account: 'one', name: 'One', commit: false, log: () => {} }))
    .rejects.toThrow('REFUSED: an admin');
});

test('a password reset changes the password only, and only for an admin', async () => {
  const db = make([{ id: 'u', phone_number: 'admin:one', role: 'admin', name: 'One', portal_password_hash: 'old' }]);
  await run({ supabase: db, hash, account: 'one', resetPassword: true, commit: true });
  expect(db.tables.users[0]).toMatchObject({ role: 'admin', name: 'One' });
  expect(db.tables.users[0].portal_password_hash).not.toBe('old');
  await expect(run({ supabase: db, hash, account: 'two', resetPassword: true, commit: true })).rejects.toThrow('REFUSED');
});
