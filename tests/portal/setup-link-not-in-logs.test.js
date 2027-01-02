'use strict';
/**
 * The link that sets a portal password works for 7 days for whoever opens it first, so its token is never in a log line.
 * The line still says what happened, and to whose account when that is known.
 */
const util = require('util');

const USER = '11111111-1111-4111-8111-111111111111';
const TOKEN = '22222222-2222-4222-8222-222222222222';
const DAY = 24 * 60 * 60 * 1000;

let logged;
let saved;
let sent;
const lines = () => logged.map((args) => util.inspect(args, { depth: 8 })).join('\n');

/** The service with a database that answers `row` (or `error`) and takes updates (or refuses them). */
function service({ row = null, error = null, refuse = null, whatsapp = async () => true } = {}) {
  jest.resetModules();
  logged = [];
  saved = [];
  sent = [];
  jest.doMock('../../bot/shared/utils/logger', () => ({ logToFile: (...args) => logged.push(args) }));
  jest.doMock('../../bot/shared/config/branding', () => ({ portalUrl: () => 'https://portal.example' }));
  jest.doMock('../../bot/shared/services/whatsapp.service', () => ({
    sendMessage: async (to, text) => { sent.push(text); return whatsapp(); },
  }));
  jest.doMock('../../bot/shared/config/supabase', () => ({
    from: () => ({
      update: (values) => ({ eq: async () => { saved.push(values); return { error: refuse && refuse(values) }; } }),
      select: () => ({ eq: () => ({ single: async () => ({ data: row, error }) }) }),
    }),
  }));
  return require('../../bot/shared/services/portal-invite.service');
}
afterEach(() => jest.resetModules());

const row = (over) => ({
  id: USER, name: 'A Teacher', phone_number: '', portal_activated: false,
  portal_invite_expires_at: new Date(Date.now() + DAY).toISOString(), ...over,
});
// What the database says when a row breaks a rule: it quotes the whole row, the new token too.
const refuseRow = (values) => ({
  code: '23514', message: 'new row for relation "users" violates check constraint "users_role_check"',
  details: `Failing row contains (${USER}, ${values.portal_invite_token}).`,
});

describe('making a link', () => {
  test('made, for a script to show once', async () => {
    const out = await service().generatePortalToken(USER);
    expect(out).toMatchObject({ success: true, token: saved[0].portal_invite_token });
    expect(lines()).not.toContain(out.token);
    expect(lines()).toContain(USER);
  });

  test('made and sent', async () => {
    const out = await service().sendPortalInvite(USER, '', 'en');
    expect(out.success).toBe(true);
    expect(sent[0]).toContain(`https://portal.example/portal/setup/${out.token}`);
    expect(lines()).not.toContain(out.token);
    expect(lines()).toContain(USER);
  });

  test('made, but the message did not go out', async () => {
    const out = await service({ whatsapp: async () => { throw new Error('WhatsApp said no'); } }).sendPortalInvite(USER, '', 'en');
    expect(out.success).toBe(false);
    expect(lines()).not.toContain(saved[0].portal_invite_token);
    expect(lines()).toContain('WhatsApp said no');
  });

  test.each(['generatePortalToken', 'sendPortalInvite'])('%s: the database refused it', async (make) => {
    const out = await service({ refuse: refuseRow })[make](USER, '', 'en');
    expect(out.success).toBe(false);
    expect(lines()).not.toContain(saved[0].portal_invite_token);
    expect(lines()).toContain('violates check constraint');
  });
});

describe('checking a link', () => {
  test.each([
    ['good', { row: row() }, true, USER],
    ['expired', { row: row({ portal_invite_expires_at: new Date(Date.now() - DAY).toISOString() }) }, false, USER],
    ['already used', { row: row({ portal_activated: true }) }, false, USER],
    ['not known', { error: { code: 'PGRST116', message: 'no rows' } }, false, 'not found'],
    ['the database is down', { error: { code: '', message: 'fetch failed' } }, false, 'fetch failed'],
  ])('%s', async (_what, database, valid, says) => {
    const out = await service(database).validateToken(TOKEN);
    expect(out.valid).toBe(valid);
    expect(lines()).not.toContain(TOKEN);
    expect(lines()).toContain(says);
  });
});
