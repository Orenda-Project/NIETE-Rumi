'use strict';
/**
 * A teacher's voice note or lesson-plan file is lost when the media host's IPv6 address is unreachable (bd-ehz254.33).
 *
 * Production, 7 Dec 2026 16:00-16:10Z: the graph lookup for the media answered, then the file GET failed
 *   ❌ Error downloading WhatsApp media  connect ENETUNREACH 2a03:2880:f350:80:face:b00c:0:3:443 - Local (:::0)
 * on 8 inbound messages (3 teachers), and each teacher got an error reply. downloadMedia made one GET and rethrew.
 * Now a transport failure with no HTTP answer is retried once over IPv4; an HTTP error answer is never retried.
 */

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost';
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'test-key';
process.env.OPENAI_API_KEY = process.env.OPENAI_API_KEY || 'test-key';
process.env.OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY || 'test-key';

function netError(code) {
  const e = new Error(`connect ${code} 2a03:2880:f350:80:face:b00c:0:3:443 - Local (:::0)`);
  e.code = code;
  return e;
}

function httpError(status) {
  const e = new Error(`Request failed with status code ${status}`);
  e.code = 'ERR_BAD_REQUEST';
  e.response = { status };
  return e;
}

describe('WhatsAppService.downloadMedia when the media host cannot be reached', () => {
  let get;
  let WhatsAppService;

  beforeEach(() => {
    jest.resetModules();
    get = jest.fn();
    jest.doMock('axios', () => ({ get, post: jest.fn() }));
    WhatsAppService = require('../../shared/services/whatsapp.service');
  });

  function graphThen(...fileResults) {
    get.mockImplementationOnce(async () => ({ data: { url: 'https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=1' } }));
    fileResults.forEach((r) => get.mockImplementationOnce(async () => { if (r instanceof Error) throw r; return r; }));
  }

  test.each(['ENETUNREACH', 'EHOSTUNREACH', 'ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN', 'ECONNREFUSED'])(
    'a %s on the file GET is retried once over IPv4 and the file is returned', async (code) => {
      graphThen(netError(code), { data: Buffer.from('OggS-bytes') });
      const buf = await WhatsAppService.downloadMedia('1314701201490871');
      expect(buf.toString()).toBe('OggS-bytes');
      expect(get).toHaveBeenCalledTimes(3);
      expect(get.mock.calls[1][1].family).toBeUndefined();
      expect(get.mock.calls[2][0]).toBe(get.mock.calls[1][0]);
      expect(get.mock.calls[2][1]).toMatchObject({ family: 4, responseType: 'arraybuffer' });
    });

  test('when the IPv4 retry also fails, the error is thrown as before', async () => {
    graphThen(netError('ENETUNREACH'), netError('ENETUNREACH'));
    await expect(WhatsAppService.downloadMedia('m')).rejects.toThrow('ENETUNREACH');
    expect(get).toHaveBeenCalledTimes(3);
  });

  test('an HTTP error answer (the host was reached) is not retried', async () => {
    graphThen(httpError(404));
    await expect(WhatsAppService.downloadMedia('m')).rejects.toThrow('404');
    expect(get).toHaveBeenCalledTimes(2);
  });

  test('a first GET that works makes exactly one file request', async () => {
    graphThen({ data: Buffer.from('ok') });
    expect((await WhatsAppService.downloadMedia('m')).toString()).toBe('ok');
    expect(get).toHaveBeenCalledTimes(2);
  });
});
