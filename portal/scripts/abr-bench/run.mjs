#!/usr/bin/env node
/**
 * bd-lbqlym (queue #425) — the throttled-3G before/after for adaptive-bitrate training videos.
 *
 *   cd portal && node scripts/abr-bench/run.mjs --env ../NIETE-Rumi/.env.prod --key training/TALEEMABAD/128/<uuid>.mp4 \
 *        --out <dir> [--runs 3] [--seconds 60] [--profiles fast3g,slow3g]
 *
 * Builds the real TrainingVideo into a tiny page, serves it with a stand-in backend (bench-server.cjs: the real route
 * code, READ-ONLY against R2), then for each profile and each of {before: plain original MP4, after: HLS} opens the
 * page in a fresh Android-Chrome context with Chrome's DevTools network throttling on FROM THE FIRST BYTE, and records:
 *   - time to first frame (page open → first painted video frame), then a tap on Play at that moment,
 *     and the time playback actually STARTS (first `playing`)
 *   - stalls in the first N seconds (count and total time stuck), and how far it had played
 *   - MB downloaded in the window (encoded bytes, every request)
 *   - the rung it was on (HLS only)
 * Writes results.json and results.md into --out. Nothing here ships.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, devices } from 'playwright-core';
import { build } from 'vite';
import react from '@vitejs/plugin-react-swc';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > -1 ? process.argv[i + 1] : d; };
const ENV = path.resolve(arg('env'));
const KEY = arg('key');
const OUT = path.resolve(arg('out', path.join(here, 'out')));
const RUNS = Number(arg('runs', '3'));
const SECONDS = Number(arg('seconds', '60'));
const PROFILES = arg('profiles', 'fast3g,slow3g').split(',');
const MODES = arg('modes', 'orig,hls').split(',');
// --ua whatsapp: the user agent WhatsApp's in-app browser sends on Android (a Chromium WebView, `; wv`). Same engine as
// Chrome, so this proves the page and player behave under that UA; it is not a real handset.
// --break hls: the playlist route answers 502 (the player must fall back to the progressive 360p MP4);
// --break hls,360: the 360p MP4 is refused too (it must land on the original MP4). Proves the ladder in a real browser.
const BREAK = arg('break', '').split(',').filter(Boolean);
const UA = { whatsapp: 'Mozilla/5.0 (Linux; Android 13; Pixel 5 Build/TQ3A.230805.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.6099.230 Mobile Safari/537.36' }[arg('ua', '')];

// Chrome DevTools' own presets.
const NET = {
  fast3g: { label: 'Fast 3G', downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8, latency: 562.5 },
  slow3g: { label: 'Slow 3G', downloadThroughput: (400 * 1024) / 8, uploadThroughput: (400 * 1024) / 8, latency: 2000 },
};

function findChromium() {
  const b = path.join(homedir(), '.cache', 'ms-playwright');
  if (!existsSync(b)) return undefined;
  for (const d of readdirSync(b).sort().reverse()) {
    for (const rel of ['chrome-linux64/chrome', 'chrome-linux/chrome']) {
      const p = path.join(b, d, rel);
      if (/^chromium-/.test(d) && existsSync(p)) return p;
    }
  }
  return undefined;
}

const dist = mkdtempSync(path.join(tmpdir(), 'abr-bench-dist-'));
await build({
  root, configFile: false, logLevel: 'error', plugins: [react()],
  resolve: { alias: [{ find: '@', replacement: path.join(root, 'src') }] },
  build: { outDir: dist, emptyOutDir: true, rollupOptions: { input: path.join(here, 'harness.html') } },
});

const srv = spawn('node', [path.join(here, 'bench-server.cjs'), '--env', ENV, '--key', KEY, '--dist', dist], { stdio: ['ignore', 'pipe', 'inherit'] });
const port = await new Promise((resolve, reject) => {
  srv.stdout.once('data', (d) => resolve(JSON.parse(String(d)).port));
  srv.once('exit', (c) => reject(new Error(`bench-server exited ${c}`)));
});
const origin = `http://127.0.0.1:${port}`;
const pageUrl = (mode) => `${origin}/scripts/abr-bench/harness.html?mode=${mode}`;

const browser = await chromium.launch({ executablePath: findChromium(), args: ['--autoplay-policy=no-user-gesture-required'] });

async function oneRun(profileKey, mode) {
  const net = NET[profileKey];
  const ctx = await browser.newContext({ ...devices['Pixel 5'], ...(UA ? { userAgent: UA } : {}) });
  const page = await ctx.newPage();
  if (BREAK.includes('hls')) await page.route('**/api/portal/training/abr/**', (r) => r.fulfill({ status: 502, body: '{}' }));
  if (BREAK.includes('360')) await page.route('**/360p.mp4?*', (r) => r.abort());
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: net.latency, downloadThroughput: net.downloadThroughput, uploadThroughput: net.uploadThroughput });
  let bytes = 0;
  let counting = true;
  cdp.on('Network.dataReceived', (e) => { if (counting) bytes += e.encodedDataLength || 0; });
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e).slice(0, 160)));

  await page.addInitScript(() => {
    const m = { firstFrameMs: null, playStartMs: null, stalls: 0, stallMs: 0, rungs: [], seenSrc: null };
    window.__bench = m;
    let stalledAt = null;
    const attach = (v) => {
      // A teacher sees the first frame, then taps Play: do exactly that (muted, because a headless tap has no gesture).
      v.muted = true; v.playsInline = true;
      v.requestVideoFrameCallback(() => {
        if (m.firstFrameMs === null) { m.firstFrameMs = performance.now(); v.play().catch(() => {}); }
      });
      v.addEventListener('playing', () => {
        if (m.playStartMs === null) m.playStartMs = performance.now();
        if (stalledAt !== null) { m.stallMs += performance.now() - stalledAt; stalledAt = null; }
      });
      v.addEventListener('waiting', () => { if (m.playStartMs !== null && stalledAt === null) { stalledAt = performance.now(); m.stalls += 1; } });
      window.__benchStop = () => { if (stalledAt !== null) { m.stallMs += performance.now() - stalledAt; stalledAt = null; } };
    };
    new MutationObserver(() => {
      const v = document.querySelector('[data-testid=bv]');
      if (v && !v.__attached) { v.__attached = true; attach(v); }
      const q = document.querySelector('[data-testid=bv-quality]');
      if (q && m.rungs[m.rungs.length - 1] !== q.textContent) m.rungs.push(q.textContent);
    }).observe(document, { childList: true, subtree: true, characterData: true });
  });

  const t0 = Date.now();
  await page.goto(pageUrl(mode), { waitUntil: 'commit', timeout: 120000 });
  await page.waitForTimeout(SECONDS * 1000);
  counting = false;
  const m = await page.evaluate(() => {
    window.__benchStop?.();
    const v = document.querySelector('[data-testid=bv]');
    return { ...window.__bench, playedSeconds: v ? v.currentTime : 0, src: v?.currentSrc ? (v.currentSrc.startsWith('blob:') ? 'hls.js (MSE)' : v.currentSrc.split('?')[0].split('/').slice(-2).join('/')) : null };
  });
  await ctx.close();
  return {
    profile: net.label, mode: mode === 'orig' ? 'before (plain MP4)' : 'after (HLS)',
    firstFrameSeconds: m.firstFrameMs === null ? null : +(m.firstFrameMs / 1000).toFixed(1),
    playStartSeconds: m.playStartMs === null ? null : +(m.playStartMs / 1000).toFixed(1),
    stallsIn60s: m.stalls, stalledSeconds: +(m.stallMs / 1000).toFixed(1),
    playedSeconds: +m.playedSeconds.toFixed(1), megabytes: +(bytes / 1e6).toFixed(2),
    rungs: m.rungs, playing: m.src, pageErrors, wallSeconds: +((Date.now() - t0) / 1000).toFixed(0),
  };
}

const results = [];
try {
  for (const p of PROFILES) {
    for (let i = 1; i <= RUNS; i += 1) {
      for (const mode of MODES) {
        const r = await oneRun(p, mode);
        r.run = i;
        results.push(r);
        console.log(JSON.stringify(r));
      }
    }
  }
} finally {
  await browser.close();
  srv.kill();
}

mkdirSync(OUT, { recursive: true });
const tag = [arg('ua', ''), BREAK.length ? `break-${BREAK.join('-')}` : ''].filter(Boolean).map((t) => `-${t}`).join('');
writeFileSync(path.join(OUT, `results${tag}.json`), JSON.stringify({ key: KEY, seconds: SECONDS, runs: RUNS, device: 'Pixel 5 (Android Chrome UA, Chromium)', results }, null, 2));
const med = (a) => { const s = a.filter((x) => x !== null).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
const rows = [];
for (const p of PROFILES) {
  for (const mode of MODES.map((m) => (m === 'orig' ? 'before (plain MP4)' : 'after (HLS)'))) {
    const rs = results.filter((r) => r.profile === NET[p].label && r.mode === mode);
    const ff = rs.map((r) => r.firstFrameSeconds);
    const ps = rs.map((r) => r.playStartSeconds);
    rows.push(`| ${NET[p].label} | ${mode} | ${ff.map((x) => (x === null ? 'none' : x)).join(' / ')} (median ${med(ff) ?? 'none'}) | ${ps.map((x) => (x === null ? 'never' : x)).join(' / ')} (median ${med(ps) ?? 'never'}) | ${rs.map((r) => `${r.stallsIn60s} (${r.stalledSeconds}s)`).join(' / ')} | ${rs.map((r) => r.playedSeconds).join(' / ')} | ${rs.map((r) => r.megabytes).join(' / ')} | ${[...new Set(rs.flatMap((r) => r.rungs))].join(', ') || '-'} |`);
  }
}
writeFileSync(path.join(OUT, `results${tag}.md`), [
  `# Training video on throttled 3G: before and after (${KEY})${UA ? ' — WhatsApp in-app browser user agent' : ''}`, '',
  `Window ${SECONDS} s from page open, ${RUNS} fresh runs each (values are run 1 / 2 / 3), Android Chrome (Pixel 5) emulation, DevTools network throttling on from the first byte. The viewer taps Play (muted) the moment the first frame shows.`, '',
  '| Network | Version | First frame (s) | Playing starts (s) | Stalls in window (stuck s) | Seconds played | MB downloaded | Rungs shown |',
  '|---|---|---|---|---|---|---|---|', ...rows, '',
].join('\n'));
console.log(`wrote ${OUT}/results${tag}.md`);
