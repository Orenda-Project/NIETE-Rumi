'use strict';
/**
 * bd-d2bdah — the peer invite: a teacher who added her school forwards a link; a colleague taps it, the bot asks "is this
 * your school?", and a Yes lands her on that school. The bot never messages a third party: the teacher forwards it herself.
 */
const { makeDb } = require('./_fake-db');
let mockDb;
jest.mock('../../bot/shared/config/supabase', () => ({ from: (t) => mockDb.from(t) }));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn() }));

const Invite = require('../../bot/shared/services/schools/school-invite.service');

const NOW = new Date('2026-12-11T10:00:00Z');
const day = 24 * 3600 * 1000;
const SCHOOL = { id: 's-1', name: 'Al Huda School', region: 'Nilore', district: null, is_active: true, is_probable_test: false, source_system: 'teacher_created' };
const INVITER = { id: 'u-1', name: 'Ayesha Siddiqa', preferred_language: 'en', school_id: 's-1' };
const PEER = { id: 'u-2', name: null, preferred_language: 'ur', school_id: null, region: null };

beforeEach(() => {
  process.env.WHATSAPP_BOT_NUMBER = '+92 320 6281951';
  mockDb = makeDb({ schools: [{ ...SCHOOL }, { id: 's-2', name: 'Merged Away', region: 'Nilore', is_active: false, merged_into_id: 's-1' }], users: [{ ...INVITER }, { ...PEER }], school_invites: [], school_invite_joins: [] });
});
afterAll(() => { delete process.env.WHATSAPP_BOT_NUMBER; });

describe('codes', () => {
  test('six characters from the unambiguous alphabet (no 0, 1, I, O)', () => {
    for (let i = 0; i < 200; i += 1) expect(Invite.generateCode()).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
  });
  test('parseJoinText takes "JOIN CODE" in any case and spacing, and nothing else', () => {
    expect(Invite.parseJoinText('JOIN ABC234')).toBe('ABC234');
    expect(Invite.parseJoinText('  join   abc234 ')).toBe('ABC234');
    expect(Invite.parseJoinText('Join: abc234')).toBe('ABC234');
    expect(Invite.parseJoinText('JOIN ABC23')).toBeNull();
    expect(Invite.parseJoinText('JOIN ABC2345')).toBeNull();
    expect(Invite.parseJoinText('JOIN AB0O1I')).toBeNull();           // letters outside the alphabet
    expect(Invite.parseJoinText('please join ABC234 now')).toBeNull();
    expect(Invite.parseJoinText('')).toBeNull();
    expect(Invite.parseJoinText(null)).toBeNull();
  });
});

describe('getOrCreateInvite: one live code per inviter and school', () => {
  test('creates it with a 30-day expiry and 40 uses, and returns the same one next time', async () => {
    const a = await Invite.getOrCreateInvite({ user: INVITER, schoolId: 's-1', now: NOW });
    expect(a.ok).toBe(true);
    expect(a.invite.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(new Date(a.invite.expires_at).getTime()).toBe(NOW.getTime() + 30 * day);
    expect(a.invite.max_uses).toBe(40);
    const b = await Invite.getOrCreateInvite({ user: INVITER, schoolId: 's-1', now: new Date(NOW.getTime() + day) });
    expect(b.invite.code).toBe(a.invite.code);
    expect(mockDb.rows('school_invites')).toHaveLength(1);
  });
  test('an expired or revoked one is replaced by a fresh code', async () => {
    const a = await Invite.getOrCreateInvite({ user: INVITER, schoolId: 's-1', now: NOW });
    const later = new Date(NOW.getTime() + 31 * day);
    const b = await Invite.getOrCreateInvite({ user: INVITER, schoolId: 's-1', now: later });
    expect(b.invite.code).not.toBe(a.invite.code);
    mockDb.rows('school_invites').find((r) => r.code === b.invite.code).revoked_at = later.toISOString();
    const c = await Invite.getOrCreateInvite({ user: INVITER, schoolId: 's-1', now: later });
    expect(c.invite.code).not.toBe(b.invite.code);
  });
  test('a school that is not pickable (merged, inactive, test) gets no invite', async () => {
    expect((await Invite.getOrCreateInvite({ user: INVITER, schoolId: 's-2', now: NOW })).ok).toBe(false);
    expect((await Invite.getOrCreateInvite({ user: INVITER, schoolId: 'nope', now: NOW })).ok).toBe(false);
  });
});

describe('check and join', () => {
  let code;
  beforeEach(async () => { code = (await Invite.getOrCreateInvite({ user: INVITER, schoolId: 's-1', now: NOW })).invite.code; });

  test('a good code returns the school, its area label and the inviter\'s first name', async () => {
    const r = await Invite.check({ code, userId: 'u-2', now: NOW });
    expect(r).toMatchObject({ ok: true, areaLabel: 'Nilore', inviterName: 'Ayesha' });
    expect(r.school.id).toBe('s-1');
  });
  test('unknown, expired, revoked and full codes are refused with a reason', async () => {
    expect((await Invite.check({ code: 'ZZZZZZ', userId: 'u-2', now: NOW })).reason).toBe('invalid');
    expect((await Invite.check({ code, userId: 'u-2', now: new Date(NOW.getTime() + 31 * day) })).reason).toBe('expired');
    const row = mockDb.rows('school_invites')[0];
    row.revoked_at = NOW.toISOString();
    expect((await Invite.check({ code, userId: 'u-2', now: NOW })).reason).toBe('revoked');
    row.revoked_at = null; row.max_uses = 1;
    mockDb.rows('school_invite_joins').push({ id: 'j', invite_id: row.id, user_id: 'u-9', joined_at: NOW.toISOString() });
    expect((await Invite.check({ code, userId: 'u-2', now: NOW })).reason).toBe('full');
  });
  test('one phone redeems at most three codes a day', async () => {
    const row = mockDb.rows('school_invites')[0];
    for (let i = 0; i < 3; i += 1) mockDb.rows('school_invite_joins').push({ id: `j${i}`, invite_id: `other-${i}`, user_id: 'u-2', joined_at: new Date(NOW.getTime() - 1000).toISOString() });
    expect((await Invite.check({ code, userId: 'u-2', now: NOW })).reason).toBe('too_many');
    // yesterday's joins do not count
    mockDb.rows('school_invite_joins').forEach((j) => { j.joined_at = new Date(NOW.getTime() - 2 * day).toISOString(); });
    expect((await Invite.check({ code, userId: 'u-2', now: NOW })).ok).toBe(true);
    expect(row.max_uses).toBe(40);
  });
  test('a school merged away since the code was made is refused', async () => {
    mockDb.rows('schools').find((s) => s.id === 's-1').merged_into_id = 's-3';
    expect((await Invite.check({ code, userId: 'u-2', now: NOW })).reason).toBe('invalid');
  });

  test('join writes her school and sector, records the join once, and is safe to repeat', async () => {
    const r = await Invite.join({ code, user: PEER, now: NOW });
    expect(r.ok).toBe(true);
    const row = mockDb.rows('users').find((u) => u.id === 'u-2');
    expect(row).toMatchObject({ school_id: 's-1', region: 'Nilore' });
    expect(mockDb.rows('school_invite_joins')).toHaveLength(1);
    expect((await Invite.join({ code, user: PEER, now: NOW })).ok).toBe(true);
    expect(mockDb.rows('school_invite_joins')).toHaveLength(1);
    expect(await Invite.hasJoin('u-2')).toBe(true);
    expect(await Invite.hasJoin('u-1')).toBe(false);
  });
  test('the inviter cannot redeem her own code (nothing to join)', async () => {
    expect((await Invite.join({ code, user: INVITER, now: NOW })).reason).toBe('own');
  });
});

describe('the message she forwards', () => {
  test('a wa.me share link whose text carries a wa.me link to the bot with JOIN <code> prefilled', async () => {
    const { invite } = await Invite.getOrCreateInvite({ user: INVITER, schoolId: 's-1', now: NOW });
    const url = Invite.shareUrl({ invite, school: SCHOOL, areaLabel: 'Nilore', inviterName: 'Ayesha', language: 'en' });
    expect(url.startsWith('https://wa.me/?text=')).toBe(true);
    const text = decodeURIComponent(url.slice('https://wa.me/?text='.length));
    expect(text).toContain('Ayesha');
    expect(text).toContain('Al Huda School');
    expect(text).toContain(`https://wa.me/923206281951?text=${encodeURIComponent(`JOIN ${invite.code}`)}`);
  });
  test('the Urdu text carries the same link', async () => {
    const { invite } = await Invite.getOrCreateInvite({ user: INVITER, schoolId: 's-1', now: NOW });
    const url = Invite.shareUrl({ invite, school: SCHOOL, areaLabel: 'Nilore', inviterName: 'عائشہ', language: 'ur' });
    expect(decodeURIComponent(url.slice('https://wa.me/?text='.length))).toContain(`JOIN%20${invite.code}`);
  });
  test('no bot number configured → no link (never a link to the wrong bot)', async () => {
    delete process.env.WHATSAPP_BOT_NUMBER; delete process.env.REFERRAL_BOT_NUMBER;
    const { invite } = await Invite.getOrCreateInvite({ user: INVITER, schoolId: 's-1', now: NOW });
    expect(Invite.shareUrl({ invite, school: SCHOOL, areaLabel: 'Nilore', inviterName: 'A', language: 'en' })).toBeNull();
  });
});
