#!/usr/bin/env node
/**
 * bd-lbqlym.3 — real-browser check of the quality picker on the REAL TrainingVideo with the REAL hls.js and the real
 * playlist route (read-only against R2, same stand-in backend as run.mjs). Pixel 5 emulation, no throttling.
 *
 *   cd portal && node scripts/abr-bench/picker.mjs --env ../NIETE-Rumi/.env.prod --key training/TALEEMABAD/128/<uuid>.mp4 --out <dir>
 *
 * Checks (English, then Urdu): chip shows after the manifest, menu lists Auto + the rungs, picking 1080p holds the
 * 1080p rung (the badge) while Auto would have started at 360p, the choice survives a reload, picking 360p holds 360p,
 * Auto goes back to ABR, Escape closes the menu. Writes results.json and screenshots (menu open, en + ur). Nothing ships.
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
const STORE = 'niete.trainingVideo.quality';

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

const dist = mkdtempSync(path.join(tmpdir(), 'abr-picker-dist-'));
await build({
  root, configFile: false, logLevel: 'error', plugins: [react()],
  resolve: { alias: [{ find: '@', replacement: path.join(root, 'src') }] },
  css: { postcss: root },
  build: { outDir: dist, emptyOutDir: true, rollupOptions: { input: path.join(here, 'harness.html') } },
});
const srv = spawn('node', [path.join(here, 'bench-server.cjs'), '--env', ENV, '--key', KEY, '--dist', dist], { stdio: ['ignore', 'pipe', 'inherit'] });
const port = await new Promise((resolve, reject) => {
  srv.stdout.once('data', (d) => resolve(JSON.parse(String(d)).port));
  srv.once('exit', (c) => reject(new Error(`bench-server exited ${c}`)));
});
const url = `http://127.0.0.1:${port}/scripts/abr-bench/harness.html?mode=hls`;
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: findChromium(), args: ['--autoplay-policy=no-user-gesture-required'] });
const checks = [];
const ok = (name, pass, detail) => { checks.push({ name, pass: !!pass, detail }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail !== undefined ? `  (${JSON.stringify(detail)})` : ''}`); };

const badge = (page) => page.locator('[data-testid=bv-quality]').first();
const chip = (page) => page.locator('[data-testid=bv-quality-button]');
const rowsOf = (page) => page.getByRole('menuitemradio').allTextContents();
const store = (page) => page.evaluate((k) => localStorage.getItem(k), STORE);
const rungNow = async (page) => ((await badge(page).textContent().catch(() => '')) || '').trim();
async function waitRung(page, want, ms = 40000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if ((await rungNow(page)) === want) return true; await page.waitForTimeout(500); }
  return false;
}
async function open(ctxOpts, lang) {
  const ctx = await browser.newContext({ ...devices['Pixel 5'], ...ctxOpts });
  await ctx.addInitScript(([l]) => { try { if (l && !localStorage.getItem('i18nextLng')) localStorage.setItem('i18nextLng', l); } catch (e) {} }, [lang]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 160)));
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await chip(page).waitFor({ state: 'visible', timeout: 60000 });
  return { ctx, page, errors };
}

try {
  // ---- English
  let { ctx, page, errors } = await open({}, 'en');
  ok('en: chip shows once the manifest has loaded', await chip(page).isVisible());
  ok('en: chip reads Auto by default', (await chip(page).textContent()).trim() === 'Auto', await chip(page).textContent());
  const box = await chip(page).boundingBox();
  ok('en: chip tap target is at least 56px', box && box.height >= 56 && box.width >= 56, box);
  await chip(page).click();
  const menu = page.getByRole('menu');
  ok('en: menu opens with role=menu data-state=open', (await menu.getAttribute('data-state')) === 'open');
  const rows = await rowsOf(page);
  ok('en: menu lists Auto first then each rung', rows[0] === 'Auto' && rows.length >= 3 && rows.slice(1).every((r) => /^\d{3,4}p$/.test(r)), rows);
  await page.screenshot({ path: path.join(OUT, 'picker-en-menu.png') });
  const hi = rows[rows.length - 1];
  const lo = rows[1];
  await page.keyboard.press('Escape');
  ok('en: Escape closes the menu', (await page.getByRole('menu').count()) === 0);

  ok('en: Auto starts on the lowest rung', await waitRung(page, lo), await rungNow(page));
  await chip(page).click();
  await page.getByRole('menuitemradio', { name: hi }).click();
  ok(`en: picking ${hi} holds that rung`, await waitRung(page, hi, 40000), await rungNow(page));
  ok('en: chip now reads the choice', (await chip(page).textContent()).trim() === hi);
  ok('en: choice saved on the device', (await store(page)) === hi.replace('p', ''), await store(page));
  await page.screenshot({ path: path.join(OUT, `picker-en-${hi}.png`) });
  await page.waitForTimeout(6000);
  ok(`en: still ${hi} six seconds later (ABR is not overriding the choice)`, (await rungNow(page)) === hi, await rungNow(page));

  await page.reload({ waitUntil: 'domcontentloaded' });
  await chip(page).waitFor({ state: 'visible', timeout: 60000 });
  ok(`en: after a reload the chip remembers ${hi}`, (await chip(page).textContent()).trim() === hi);
  ok(`en: after a reload it plays ${hi} from the start`, await waitRung(page, hi, 40000), await rungNow(page));

  await chip(page).click();
  await page.getByRole('menuitemradio', { name: lo }).click();
  ok(`en: picking ${lo} drops to that rung`, await waitRung(page, lo, 40000), await rungNow(page));
  await chip(page).click();
  await page.getByRole('menuitemradio', { name: 'Auto' }).click();
  ok('en: picking Auto saves "auto"', (await store(page)) === 'auto', await store(page));
  ok('en: chip reads Auto again', (await chip(page).textContent()).trim() === 'Auto');
  ok('en: no page errors', errors.length === 0, errors);
  await ctx.close();

  // ---- Urdu (a fresh device: no stored choice)
  ({ ctx, page, errors } = await open({}, 'ur'));
  ok('ur: page is right-to-left', (await page.evaluate(() => document.documentElement.dir)) === 'rtl');
  ok('ur: chip reads خودکار', (await chip(page).textContent()).trim() === 'خودکار', await chip(page).textContent());
  ok('ur: chip aria-label is the Urdu title', (await chip(page).getAttribute('aria-label')) === 'ویڈیو کا معیار');
  await chip(page).click();
  const rowsUr = await rowsOf(page);
  ok('ur: menu lists خودکار then the rungs, each rung isolated', rowsUr[0] === 'خودکار' && rowsUr.slice(1).every((r) => /^⁦\d{3,4}p⁩$/.test(r)), rowsUr);
  const cb = await chip(page).boundingBox();
  const mb = await page.getByRole('menu').boundingBox();
  ok('ur: chip sits at the left (end side) and the menu stays on screen', cb.x < 100 && mb.x >= 0, { chip: cb, menu: mb });
  await page.screenshot({ path: path.join(OUT, 'picker-ur-menu.png') });
  ok('ur: no page errors', errors.length === 0, errors);
  await ctx.close();
} finally {
  await browser.close();
  srv.kill();
}
writeFileSync(path.join(OUT, 'picker-results.json'), JSON.stringify({ key: KEY, device: 'Pixel 5 (Chromium)', checks }, null, 2));
const failed = checks.filter((c) => !c.pass);
console.log(`${checks.length - failed.length}/${checks.length} checks passed; wrote ${OUT}/picker-results.json`);
process.exit(failed.length ? 1 : 0);
