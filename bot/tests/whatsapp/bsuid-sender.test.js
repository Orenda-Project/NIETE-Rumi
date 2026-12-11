'use strict';
/**
 * bd-quza0g — a WhatsApp username sender (no phone number) gets a real reply (port of the main bot's BUG-182 Layer 1).
 *
 * WHAT HAPPENED (NIETE production, 10 Dec 2026 09:39Z, corr-1796895574879-da079a3lp). Meta sent a message with
 * `from_user_id` and no `from` (its own "usernames are launching soon … reply to this sender's id" check). The
 * webhook read `from` only: 'Message received from undefined', the reaction refused (#100 "The parameter to is
 * required"), two user inserts with a null phone (23502, logged as "database unreachable"), then a crash on
 * `null.id`. No reply. Haroon's fix (ec8063d844, sandbox only) made the log honest and stopped the crash, but still
 * sent nothing by default and, with its switch on, only "send your message again": on the main bot hidden numbers
 * stayed hidden for days (Kenya, 29-30 Sep, 32 messages from 2 teachers, every one by id), so that loops.
 *
 * NOW, as on the main bot since 25 Sep: the business-scoped user id (BSUID) IS the sender's identity. It flows
 * through `from` like a phone, the account is keyed by it, and every outbound to it is addressed with `recipient`
 * (Meta refuses it in `to`) at ONE seam: the two paced transports every `/messages` POST in whatsapp.service.js
 * goes through. Phone-number payloads pass through byte-identical.
 */
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost';
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'test-key';
process.env.OPENAI_API_KEY = process.env.OPENAI_API_KEY || 'test-key';
process.env.OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY || 'test-key';

const fs = require('fs');
const path = require('path');
const { fixturePhone } = require('../quiz/web-quiz/fixture-phone');

// Synthetic values, built at runtime (no phone- or id-shaped literal in the repo).
const BSUID = 'PK.' + '1000000000' + '000041';
const ENT_BSUID = 'US.ENT.' + '1000000000' + '000042';
const PHONE = fixturePhone(43);

describe('applyRecipientAddressing: a business-scoped id travels in `recipient`', () => {
  const { applyRecipientAddressing, isBusinessScopedUserId } = require('../../shared/utils/wa-recipient');

  test('an id in `to` moves to `recipient`, and `to` is gone', () => {
    const out = applyRecipientAddressing({ messaging_product: 'whatsapp', to: BSUID, type: 'text', text: { body: 'x' } });
    expect(out).toEqual({ messaging_product: 'whatsapp', recipient_type: 'individual', recipient: BSUID, type: 'text', text: { body: 'x' } });
    expect(out).not.toHaveProperty('to');
  });

  test('a parent ("ENT.") id and a stray leading "+" are addressed too', () => {
    expect(applyRecipientAddressing({ to: ENT_BSUID, type: 'text' }).recipient).toBe(ENT_BSUID);
    expect(applyRecipientAddressing({ to: `+${BSUID}`, type: 'text' }).recipient).toBe(BSUID);
  });

  test('a phone-number payload is returned as the very same object (byte-identical)', () => {
    const payload = { messaging_product: 'whatsapp', to: PHONE, type: 'text', text: { body: 'x' } };
    expect(applyRecipientAddressing(payload)).toBe(payload);
    const plus = { to: `+${PHONE}`, type: 'text' };
    expect(applyRecipientAddressing(plus)).toBe(plus);
  });

  test('no recipient (read receipt, typing) or nothing at all: untouched', () => {
    const receipt = { messaging_product: 'whatsapp', status: 'read', message_id: 'wamid.x' };
    expect(applyRecipientAddressing(receipt)).toBe(receipt);
    expect(applyRecipientAddressing(undefined)).toBeUndefined();
    expect(applyRecipientAddressing(null)).toBeNull();
  });

  test('a value that is neither a phone nor a documented id is left exactly as it was, and never throws', () => {
    for (const to of ['ke.123', 'KE.', 'hello world', 'KE.12-34', '', 42, {}]) {
      const payload = { to, type: 'text' };
      expect(() => applyRecipientAddressing(payload)).not.toThrow();
      expect(applyRecipientAddressing(payload)).toBe(payload);
    }
  });

  test('isBusinessScopedUserId follows the documented shape only', () => {
    expect(isBusinessScopedUserId(BSUID)).toBe(true);
    expect(isBusinessScopedUserId(ENT_BSUID)).toBe(true);
    expect(isBusinessScopedUserId(PHONE)).toBe(false);
    expect(isBusinessScopedUserId(undefined)).toBe(false);
  });
});

describe('validateWebhookMessage: the id is the sender when Meta withholds the phone', () => {
  const { validateWebhookMessage } = require('../../shared/utils/validators');

  function webhook({ from, userId, waId } = {}) {
    const message = { id: 'wamid.t', timestamp: '1700000000', type: 'text', text: { body: 'Hi' } };
    if (from) message.from = from;
    if (userId) message.from_user_id = userId;
    const contact = { profile: { name: 'T' } };
    if (waId) contact.wa_id = waId;
    if (userId) contact.user_id = userId;
    return { body: { entry: [{ changes: [{ value: { metadata: { phone_number_id: '1' }, contacts: [contact], messages: [message] } }] }] } };
  }

  test('no phone anywhere: `from` is the business-scoped id, kind "bsuid"', () => {
    const v = validateWebhookMessage(webhook({ userId: BSUID }));
    expect(v.from).toBe(BSUID);
    expect(v.fromUserId).toBe(BSUID);
    expect(v.identityKind).toBe('bsuid');
  });

  test('a phone in messages[].from wins over the id, kind "phone"', () => {
    const v = validateWebhookMessage(webhook({ from: PHONE, userId: BSUID }));
    expect(v.from).toBe(PHONE);
    expect(v.identityKind).toBe('phone');
  });

  test('a phone only in contacts[].wa_id still wins over the id', () => {
    const v = validateWebhookMessage(webhook({ waId: PHONE, userId: BSUID }));
    expect(v.from).toBe(PHONE);
    expect(v.identityKind).toBe('phone');
  });

  test('neither phone nor id: `from` stays empty, kind "unknown"', () => {
    const v = validateWebhookMessage(webhook({}));
    expect(v.from).toBeUndefined();
    expect(v.identityKind).toBe('unknown');
  });
});

describe('WhatsAppService: every /messages POST goes through the seam', () => {
  function loadWith({ axiosCalls, fetchCalls }) {
    jest.resetModules();
    jest.doMock('axios', () => ({
      get: jest.fn(async () => ({ data: {} })),
      post: jest.fn(async (url, body) => { axiosCalls.push({ url, body }); return { status: 200, data: { messages: [{ id: 'wamid.out' }] } }; }),
    }));
    globalThis.fetch = jest.fn(async (url, init) => {
      fetchCalls.push({ url, body: JSON.parse(init.body) });
      return { ok: true, status: 200, json: async () => ({ messages: [{ id: 'wamid.out' }] }), clone() { return this; } };
    });
    return require('../../shared/services/whatsapp.service');
  }

  const realFetch = globalThis.fetch;
  afterEach(() => { globalThis.fetch = realFetch; jest.dontMock('axios'); });

  test('fetch transport: a text to an id goes as `recipient`, no `to`', async () => {
    const fetchCalls = [];
    const WA = loadWith({ axiosCalls: [], fetchCalls });
    expect(await WA.sendMessage(BSUID, 'hello')).toBe(true);
    const sent = fetchCalls.find((c) => /\/messages$/.test(c.url));
    expect(sent.body).toMatchObject({ recipient: BSUID, type: 'text', text: { body: 'hello' } });
    expect(sent.body).not.toHaveProperty('to');
  });

  test('fetch transport: the reaction to an id goes as `recipient` (was #100 "The parameter to is required")', async () => {
    const fetchCalls = [];
    const WA = loadWith({ axiosCalls: [], fetchCalls });
    await WA.sendReaction(BSUID, 'wamid.in', '👍');
    const sent = fetchCalls.find((c) => /\/messages$/.test(c.url) && c.body.type === 'reaction');
    expect(sent.body.recipient).toBe(BSUID);
    expect(sent.body).not.toHaveProperty('to');
  });

  test('axios transport: a template to an id goes as `recipient`, no `to`', async () => {
    const axiosCalls = [];
    const WA = loadWith({ axiosCalls, fetchCalls: [] });
    await WA.sendTemplate(BSUID, 'hello_world', 'en');
    const sent = axiosCalls.find((c) => /\/messages$/.test(c.url));
    expect(sent.body.recipient).toBe(BSUID);
    expect(sent.body).not.toHaveProperty('to');
  });

  test('control: a phone number is sent exactly as before, in `to`', async () => {
    const fetchCalls = [];
    const axiosCalls = [];
    const WA = loadWith({ axiosCalls, fetchCalls });
    await WA.sendMessage(PHONE, 'hello');
    await WA.sendTemplate(PHONE, 'hello_world', 'en');
    expect(fetchCalls.find((c) => /\/messages$/.test(c.url)).body).toEqual({ messaging_product: 'whatsapp', to: PHONE, type: 'text', text: { body: 'hello' } });
    const tpl = axiosCalls.find((c) => /\/messages$/.test(c.url)).body;
    expect(tpl.to).toBe(PHONE);
    expect(tpl).not.toHaveProperty('recipient');
  });
});

describe('source hygiene: one send layer, one seam', () => {
  const BOT = path.resolve(__dirname, '..', '..');
  const SKIP = new Set(['node_modules', 'tests', 'scripts', 'vendor', 'coverage']);

  function shippedJs(dir, out = []) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith('.') || SKIP.has(e.name)) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) shippedJs(p, out);
      else if (e.name.endsWith('.js') && !e.name.endsWith('.test.js')) out.push(p);
    }
    return out;
  }

  test('no shipped file but whatsapp.service.js posts to the Cloud API /messages endpoint', () => {
    const offenders = shippedJs(BOT)
      .filter((f) => path.basename(f) !== 'whatsapp.service.js')
      .filter((f) => /PHONE_NUMBER_ID\}?\/messages/.test(fs.readFileSync(f, 'utf8')));
    expect(offenders.map((f) => path.relative(BOT, f))).toEqual([]);
  });

  test('both paced transports address the wire body through applyRecipientAddressing', () => {
    const src = fs.readFileSync(path.join(BOT, 'shared/services/whatsapp.service.js'), 'utf8');
    expect(src).toMatch(/realAxios\.post\(url, applyRecipientAddressing\(body\), config\)/);
    expect(src).toMatch(/rawFetch\(url, addressedInit\(init, body\)\)/);
    // Nothing else in the file reaches Meta around the seam.
    expect(src.match(/realAxios\.post\(/g)).toHaveLength(2);   // non-/messages pass-through + the seamed send
    expect(src.match(/rawFetch\(/g)).toHaveLength(2);          // non-/messages pass-through + the seamed send
  });
});
