'use strict';
/**
 * flow-media-host — the mock lane's stand-in for WhatsApp's media CDN (bd-kbo9h0.31.13).
 *
 * When a coach picks a photo or a file in a Flow, WhatsApp uploads it ENCRYPTED to its CDN and the endpoint gets
 * {media_id, file_name, cdn_url, encryption_metadata}; the bot fetches cdn_url, verifies and decrypts
 * (bot/shared/services/roster/roster-media.js, which refuses anything but https). flow-emulator.attach() does the
 * client's half (the encryption); this is the CDN's half: an https server on 127.0.0.1 holding the encrypted bytes.
 *
 * The certificate is minted here (openssl, IP SAN 127.0.0.1) into `dir`, and the bot trusts it only because the
 * lane starts it with NODE_EXTRA_CA_CERTS=<caFile> — never NODE_TLS_REJECT_UNAUTHORIZED=0, so every other https
 * call the bot makes is verified as in production. A lane device only.
 *
 *   const host = await startMediaHost({ dir });   // { url, caFile, put(buf) → https url, count(), close() }
 */
const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

function mintCert(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const keyFile = path.join(dir, 'media-host.key.pem');
  const caFile = path.join(dir, 'media-host.cert.pem');
  if (!fs.existsSync(keyFile) || !fs.existsSync(caFile)) {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', keyFile, '-out', caFile,
      '-days', '7', '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1'], { stdio: 'pipe', timeout: 30000 });
  }
  return { keyFile, caFile };
}

/** @param {{dir:string, port?:number}} opts */
async function startMediaHost(opts) {
  if (!opts || !opts.dir) throw new Error('flow-media-host: needs { dir } for its certificate');
  const { keyFile, caFile } = mintCert(opts.dir);
  const blobs = new Map();
  const server = https.createServer({ key: fs.readFileSync(keyFile), cert: fs.readFileSync(caFile) }, (req, res) => {
    const id = decodeURIComponent(String(req.url || '').replace(/^\/m\//, '').split('?')[0]);
    const buf = req.method === 'GET' ? blobs.get(id) : null;
    if (!buf) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': buf.length });
    res.end(buf);
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(opts.port || 0, '127.0.0.1', resolve); });
  const url = `https://127.0.0.1:${server.address().port}`;
  return {
    url,
    caFile,
    async put(buf) { const id = crypto.randomBytes(12).toString('hex'); blobs.set(id, Buffer.from(buf)); return `${url}/m/${id}`; },
    count: () => blobs.size,
    close: () => new Promise((resolve) => { server.closeAllConnections && server.closeAllConnections(); server.close(() => resolve()); }),
  };
}

module.exports = { startMediaHost, mintCert };
