'use strict';
/**
 * bd-lbqlym — local stand-in for the portal backend, for run.mjs: serves the built harness, mints the same token and
 * presigned links GET /training/module/:id does, and answers /api/portal/training/abr/:token/:file with the REAL
 * handler (dashboard/lib/training-abr.js), streaming byte ranges through this process (TRAINING_ABR_PROXY behaviour)
 * because R2's CORS does not allow a localhost origin. READ-ONLY against R2.
 *
 *   node bench-server.cjs --env <.env.prod> --key training/TALEEMABAD/128/<uuid>.mp4 --dist <dir> [--port 0]
 */
const path = require('path');
const fs = require('fs');
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > -1 ? process.argv[i + 1] : d; };
const repo = path.resolve(__dirname, '../../..');
const envFile = arg('env');
for (const line of fs.readFileSync(envFile, 'utf8').split('\n')) {
  const m = /^\s*(R2_[A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line);
  if (m) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}
process.env.TRAINING_ABR_SECRET = 'bench-only-secret';
process.env.TRAINING_ABR_PROXY = '1';
const express = require(path.join(repo, 'dashboard/node_modules/express'));
const abr = require(path.join(repo, 'dashboard/lib/training-abr.js'));
const r2 = require(path.join(repo, 'dashboard/services/r2.service.js'));

const KEY = arg('key');
const DIST = arg('dist');
const prefix = abr.abrPrefixForKey(KEY);
const app = express();
app.get('/bench/info', async (_req, res) => {
  const token = abr.signToken({ prefix, secret: process.env.TRAINING_ABR_SECRET });
  res.json({
    orig: await r2.presignKey(KEY, 3600),
    f360: await r2.presignKey(`${prefix}360p.mp4`, 3600),
    hls: `/api/portal/training/abr/${token}/master.m3u8`,
  });
});
app.get('/api/portal/training/abr/:token/:file', abr.createFileHandler({
  r2: { presignKey: r2.presignKey, getText: r2.getObjectText, openRange: r2.openRange },
}));
app.use(express.static(DIST));
const srv = app.listen(Number(arg('port', '0')), '127.0.0.1', () => {
  console.log(JSON.stringify({ port: srv.address().port }));
});
