'use strict';
const OLD = { ...process.env };
beforeEach(() => { process.env.INTERNAL_API_KEY = 'k-test'; process.env.SUPABASE_URL = 'https://abc.supabase.co'; process.env.PORTAL_URL = 'https://portal.example.org/'; });
afterEach(() => { process.env = { ...OLD }; });
const { signWrappedShare, verifyWrappedShare, wrappedShareUrl } = require('../../dashboard/services/wrapped-share-token');
const SHARE = { firstName: 'Ayesha Khan', counts: [{ kind: 'plans', n: 40 }, { kind: 'taught', n: 12 }, { kind: 'quizzes', n: 3 }] };

test('round trip: a first name only and three counts, nothing else in the token', () => {
  const t = signWrappedShare(SHARE, 2026);
  const v = verifyWrappedShare(t);
  expect(v).toEqual({ ok: true, year: 2026, name: 'Ayesha', counts: SHARE.counts });
  const payload = JSON.parse(Buffer.from(t.split('.')[0], 'base64url').toString());
  expect(Object.keys(payload).sort()).toEqual(['c', 'exp', 'k', 'n', 'y']);
  expect(JSON.stringify(payload)).not.toContain('Khan');
});
test('a tampered count or name does not verify', () => {
  const [p, s] = signWrappedShare(SHARE, 2026).split('.');
  const body = JSON.parse(Buffer.from(p, 'base64url').toString());
  body.c[0][1] = 4000;
  expect(verifyWrappedShare(`${Buffer.from(JSON.stringify(body)).toString('base64url')}.${s}`)).toEqual({ ok: false });
});
test('expired, another key, junk and other links all read as nothing', () => {
  const t = signWrappedShare(SHARE, 2026, { now: 1000 });
  expect(verifyWrappedShare(t)).toEqual({ ok: false });
  const fresh = signWrappedShare(SHARE, 2026);
  process.env.INTERNAL_API_KEY = 'another';
  expect(verifyWrappedShare(fresh)).toEqual({ ok: false });
  expect(verifyWrappedShare('nope')).toEqual({ ok: false });
  expect(verifyWrappedShare(undefined)).toEqual({ ok: false });
});
test('unknown kinds, zero or fractional counts and no key give no link', () => {
  expect(signWrappedShare({ firstName: 'A', counts: [{ kind: 'secrets', n: 3 }] }, 2026)).toBeNull();
  expect(signWrappedShare({ firstName: 'A', counts: [{ kind: 'plans', n: 0 }, { kind: 'taught', n: 1.5 }] }, 2026)).toBeNull();
  delete process.env.INTERNAL_API_KEY;
  expect(signWrappedShare(SHARE, 2026)).toBeNull();
});
test('the link is the portal address, /w/<token>', () => {
  expect(wrappedShareUrl(SHARE, 2026)).toMatch(/^https:\/\/portal\.example\.org\/w\/[\w-]+\.[\w-]{22}$/);
  delete process.env.PORTAL_URL;
  expect(wrappedShareUrl(SHARE, 2026)).toBeNull();
});
