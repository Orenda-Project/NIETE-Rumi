/**
 * flow-media-host — the lane's stand-in for WhatsApp's media CDN (bd-kbo9h0.31.13).
 *
 * A Flow's picker never hands the endpoint an image: it hands an https cdn_url and the keys, and the bot fetches,
 * verifies and decrypts (roster-media.decryptMedia refuses plain http). So the lane serves the encrypted bytes
 * over real TLS from a certificate it mints, and the bot is started with NODE_EXTRA_CA_CERTS naming it. This test
 * proves that path end to end in a CHILD node process (the CA is read at startup, as in the bot): the emulator
 * attaches a file, the host serves it, and the bot's own decryptMedia, with its own default fetch, gets the bytes.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { startMediaHost } = require('../../bot/scripts/e2e/flow-media-host');
const { encryptMedia } = require('../../bot/scripts/e2e/flow-emulator');

describe('flow-media-host', () => {
  let host, dir;
  beforeAll(async () => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fmh-')); host = await startMediaHost({ dir }); });
  afterAll(async () => { if (host) await host.close(); fs.rmSync(dir, { recursive: true, force: true }); });

  test('serves what was put over https on 127.0.0.1, with a CA file the bot can trust', async () => {
    expect(host.url).toMatch(/^https:\/\/127\.0\.0\.1:\d+$/);
    expect(fs.readFileSync(host.caFile, 'utf8')).toMatch(/BEGIN CERTIFICATE/);
    const u = await host.put(Buffer.from('abc'));
    expect(u.startsWith(host.url + '/m/')).toBe(true);
    expect(host.count()).toBe(1);
  });

  test("the bot's decryptMedia, in a process started with NODE_EXTRA_CA_CERTS, fetches and decrypts an attached file", async () => {
    const data = Buffer.from('the lesson plan, page 1');
    const { cdnFile, encryption_metadata } = encryptMedia(data);
    const media = { media_id: '1', file_name: 'p1.jpg', cdn_url: await host.put(cdnFile), encryption_metadata };
    const script = `require(${JSON.stringify(path.join(__dirname, '../../bot/shared/services/roster/roster-media'))})
      .decryptMedia(${JSON.stringify(media)}).then((m) => process.stdout.write(m.data.toString('utf8')), (e) => { process.stdout.write('ERR ' + e.message); });`;
    const out = await new Promise((resolve) => {
      const { execFile } = require('child_process');
      execFile(process.execPath, ['-e', script], { env: { ...process.env, NODE_EXTRA_CA_CERTS: host.caFile, NODE_OPTIONS: '' }, timeout: 20000 }, (e, stdout) => resolve(stdout || String(e)));
    });
    expect(out).toBe('the lesson plan, page 1');
  });

  test('without the CA the same fetch is refused: the trust is the CA file, nothing looser', async () => {
    const { cdnFile, encryption_metadata } = encryptMedia(Buffer.from('x'));
    const media = { media_id: '2', file_name: 'x.jpg', cdn_url: await host.put(cdnFile), encryption_metadata };
    const script = `require(${JSON.stringify(path.join(__dirname, '../../bot/shared/services/roster/roster-media'))})
      .decryptMedia(${JSON.stringify(media)}).then(() => process.stdout.write('OK'), (e) => process.stdout.write('ERR'));`;
    const env = { ...process.env, NODE_OPTIONS: '' }; delete env.NODE_EXTRA_CA_CERTS; delete env.NODE_TLS_REJECT_UNAUTHORIZED;
    const out = execFileSync(process.execPath, ['-e', script], { env, encoding: 'utf8', timeout: 20000 });
    expect(out).toBe('ERR');
  });
});
