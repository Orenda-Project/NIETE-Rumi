#!/usr/bin/env node
/**
 * Make an Admin: a portal account that sees User management and nothing else (docs/features/user-management.md).
 * Admins cannot make admins; this script is the only way. Needs migration V1.10.22.
 *
 *   node scripts/create-admin-user.js --env sandbox --name niete-admin --display "NIETE Admin" --commit
 *   node scripts/create-admin-user.js --env sandbox --phone 03XXXXXXXXX --display "Full Name" --commit
 *   node scripts/create-admin-user.js --env sandbox --name niete-admin --reset-password --commit
 *
 * --env is required; --env-file overrides the credentials file. Without --commit nothing is written.
 * The password is generated, stored hashed, and printed ONCE. Prefer --name: a teacher's, principal's or coach's phone is
 * refused, and a coach who adds an Admin's phone as a teacher would turn that account into a teacher.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { normaliseAccountName, storedPhoneFor, adminPhoneFor } = require('../dashboard/lib/analytics-account-name');
const { normalisePkPhone, assertProjectRef } = require('./create-analytics-user');

const ENVS = Object.freeze({
  sandbox: { file: '.env.sandbox', ref: 'olvritwoqujtjvwfulbh' },
  staging: { file: '.env.stage', ref: 'rpqkekcfvumypldbejhp' },
  prod: { file: '.env.prod', ref: 'ihzciabopbttygxxgrkm' },
});

// No 0/O, 1/l/I: it is read aloud or retyped once.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newPassword = () => Array.from({ length: 14 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');

async function read(q, what) {
  const { data, error } = await q;
  if (error) throw new Error(`${what} failed: ${error.message}`);
  return data;
}

/** The whole flow, dependencies passed in. Returns { action, userId, signInAs, password } (password null in a dry run). */
async function run({ supabase, hash, account, phone, display, resetPassword = false, commit = false }) {
  if (Boolean(account) === Boolean(phone)) throw new Error('REFUSED: give --name <account> OR --phone <number>');
  const signInAs = account ? normaliseAccountName(account) : normalisePkPhone(phone);
  if (!signInAs) throw new Error(`REFUSED: not a valid ${account ? 'account name (3-40 of a-z 0-9 _ -, starting with a letter)' : 'Pakistani mobile number'}`);
  const stored = account ? adminPhoneFor(signInAs) : signInAs;
  const find = (value) => read(supabase.from('users').select('id, role, school_id, deleted_at').eq('phone_number', value).maybeSingle(), 'user lookup');
  const existing = await find(stored);

  if (resetPassword) {
    if (!existing || existing.role !== 'admin' || existing.deleted_at) throw new Error('REFUSED: no admin signs in with that');
  } else {
    if (!String(display || '').trim()) throw new Error('REFUSED: --display "<Name>" is required');
    if (existing && existing.role === 'admin') throw new Error('REFUSED: already an admin; use --reset-password for a new password');
    if (existing && (existing.deleted_at || existing.school_id || ['teacher', 'principal', 'coach'].includes(existing.role))) {
      throw new Error(`REFUSED: this phone belongs to a ${existing.deleted_at ? 'closed account' : existing.role || 'person at a school'}; use --name instead`);
    }
    const listed = existing && await read(supabase.from('app_settings').select('value').eq('key', 'portal_analytics_only').maybeSingle(), 'analytics list');
    if (listed && JSON.stringify(listed.value || '').includes(existing.id)) throw new Error('REFUSED: this phone belongs to an analytics account; use --name instead');
    // One name must mean one account: the login tries the analytics account first.
    if (account && await find(storedPhoneFor(signInAs))) throw new Error('REFUSED: an analytics account already signs in with that name');
  }

  const action = resetPassword ? 'reset' : existing ? 'promote' : 'create';
  if (!commit) return { action, userId: existing ? existing.id : null, signInAs, password: null };

  const password = newPassword();
  const access = { portal_password_hash: await hash(password), portal_activated: true };
  const patch = resetPassword ? access : { ...access, role: 'admin', name: String(display).trim() };
  const row = existing
    ? await read(supabase.from('users').update(patch).eq('id', existing.id).select('id').single(), 'update')
    : await read(supabase.from('users').insert({ ...patch, phone_number: stored, school_id: null, registration_completed: null, preferred_language: 'en' }).select('id').single(), 'insert');
  return { action, userId: row.id, signInAs, password };
}

module.exports = { run };

async function main() {
  const argv = process.argv.slice(2);
  const val = (n) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : null; };
  const target = ENVS[val('env')];
  if (!target) throw new Error(`REFUSED: --env is required: ${Object.keys(ENVS).join(', ')}`);
  const env = {};
  for (const line of fs.readFileSync(path.resolve(val('env-file') || path.join(__dirname, '..', target.file)), 'utf8').split('\n')) {
    const m = /^\s*([A-Z_]+)=(.*)$/.exec(line);
    if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
  }
  const ref = assertProjectRef(env.SUPABASE_URL, target.ref);
  const { createClient } = require('../dashboard/node_modules/@supabase/supabase-js');
  const bcrypt = require('../dashboard/node_modules/bcryptjs');
  const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const out = await run({
    supabase, hash: (p) => bcrypt.hash(p, 10), account: val('name'), phone: val('phone'), display: val('display'),
    resetPassword: argv.includes('--reset-password'), commit: argv.includes('--commit'),
  });
  console.log(`\n  ${val('env')} (${ref}): ${out.action} admin, sign in as: ${out.signInAs}`);
  console.log(out.password ? `  password (shown once): ${out.password}\n` : '  DRY RUN: nothing written. Add --commit.\n');
}

if (require.main === module) main().catch((e) => { console.error(`\n  ${e.message}\n`); process.exit(2); });
