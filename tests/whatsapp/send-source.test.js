/**
 * Every WhatsApp send names the feature that sent it (bd-m7vbno). Each /messages POST through the shared paced
 * transports logs one `whatsapp.send` line: source, kind, toHash (never the phone), ok, status, messageId. The source
 * is an explicit opts.source, else the withSource scope the send runs in, else 'unknown' (no caller has to change).
 * The pacer's own events (whatsapp.paced / whatsapp.rate_limited) carry it too. Exercised through the REAL
 * WhatsAppService; only the network (fetch, the axios stub) and the Redis boundary are faked.
 */

jest.mock('../../bot/shared/utils/constants', () => ({
  WHATSAPP_TOKEN: 'test-token',
  PHONE_NUMBER_ID: 'test-phone-id',
}));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn() }));
jest.mock('../../bot/shared/storage/r2', () => ({
  downloadFromR2: jest.fn(),
  downloadMedia: jest.fn(),
  extractKeyFromUrl: jest.fn(),
}));

// The Redis boundary: same arithmetic as the Lua script (see helpers/fake-pair-store.js).
const { FakePairStore } = require('./helpers/fake-pair-store');
const mockStore = new FakePairStore();
jest.mock('../../bot/shared/services/cache/railway-redis.service', () => ({
  isAvailable: () => mockStore.isAvailable(),
  evalScript: (...a) => mockStore.evalScript(...a),
  get: jest.fn().mockResolvedValue(null),
  set: jest.fn().mockResolvedValue(true),
}));

const axios = require('axios'); // mapped stub — axios.post is a jest.fn
const { logToFile } = require('../../bot/shared/utils/logger');
const WhatsAppService = require('../../bot/shared/services/whatsapp.service');

const PHONE_A = '923001110001';
const PHONE_B = '923001110002';

// Like a real Response, the body can be cloned: the send line reads the wamid from a clone, the caller the body.
const ok = (id = 'wamid.OK') => {
  const res = { ok: true, status: 200, json: async () => ({ messages: [{ id }] }) };
  res.clone = () => ({ ...res });
  return res;
};
const refused = (code) => ({
  ok: false,
  status: 400,
  json: async () => ({ error: { message: `(#${code}) refused`, code, type: 'OAuthException', fbtrace_id: 'X' } }),
});
const axiosRefusal = (code) => Object.assign(new Error('Request failed with status code 400'), {
  response: { status: 400, data: { error: { message: `(#${code}) refused`, code, fbtrace_id: 'X' } } },
});

const eventsNamed = (name) => logToFile.mock.calls.filter((c) => c[0] === name);
const messagesPosts = () => axios.post.mock.calls.filter((c) => /\/messages$/.test(c[0]));

beforeEach(() => {
  jest.useRealTimers();
  mockStore.tat.clear();
  mockStore.calls = [];
  mockStore.available = true;
  logToFile.mockClear();
  axios.post.mockReset();
  axios.post.mockResolvedValue({ data: { messages: [{ id: 'wamid.AX' }] }, status: 200 });
  global.fetch = jest.fn().mockResolvedValue(ok());
  // Short, deterministic delays: the retry and pacing arithmetic is the same at any scale.
  process.env.WA_RATE_LIMIT_RETRY_BASE_MS = '20';
  process.env.WA_PAIR_INTERVAL_MS = '6000';
  process.env.WA_PAIR_BURST = '8';
  delete process.env.WA_PAIR_MAX_WAIT_MS;
  delete process.env.WA_RATE_LIMIT_MAX_ATTEMPTS;
  delete process.env.WA_PAIR_PACING;
});

const SendSource = require('../../bot/shared/services/whatsapp-send-source');

describe('whatsapp.send names its source', () => {
  test('a plain sendMessage (fetch transport): source unknown, the outcome, and a hash, never the phone', async () => {
    expect(await WhatsAppService.sendMessage(PHONE_A, 'hello')).toBe(true);
    const sent = eventsNamed('whatsapp.send');
    expect(sent).toHaveLength(1);
    expect(sent[0][1]).toMatchObject({ event: 'whatsapp.send', source: 'unknown', kind: 'text', ok: true, status: 200, messageId: 'wamid.OK' });
    expect(sent[0][1].toHash).toMatch(/^[0-9a-f]{12}$/);
    expect(JSON.stringify(sent[0][1])).not.toContain(PHONE_A);
  });
  test('sendMessage with opts.source names it', async () => {
    await WhatsAppService.sendMessage(PHONE_A, 'hello', { source: 'lp_delivery' });
    expect(eventsNamed('whatsapp.send')[0][1]).toMatchObject({ source: 'lp_delivery' });
  });
  test('a send inside withSource (axios transport) names the scope', async () => {
    await SendSource.withSource('practice_door', () => WhatsAppService.sendInteractiveButtons(PHONE_A, {
      body: 'Pick one', buttons: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }],
    }));
    expect(eventsNamed('whatsapp.send')[0][1]).toMatchObject({ source: 'practice_door', ok: true, status: 200, messageId: 'wamid.AX' });
  });
  test('a refused send is logged not ok, and the pacer\'s rate_limited line carries the source too', async () => {
    process.env.WA_PAIR_INTERVAL_MS = '10';
    process.env.WA_RATE_LIMIT_MAX_ATTEMPTS = '1';
    global.fetch.mockResolvedValue(refused(131056));
    await SendSource.withSource('practice_door', () => WhatsAppService.sendMessage(PHONE_B, 'hi'));
    expect(eventsNamed('whatsapp.send')[0][1]).toMatchObject({ source: 'practice_door', ok: false, status: 400 });
    expect(eventsNamed('whatsapp.rate_limited')[0][1]).toMatchObject({ source: 'practice_door' });
  });
  test('a read receipt (no recipient) is not a message: no whatsapp.send line', async () => {
    await WhatsAppService.markAsRead('wamid.IN');
    expect(eventsNamed('whatsapp.send')).toHaveLength(0);
  });
});
