#!/usr/bin/env node
'use strict';
/**
 * Queue #203 — build one training module's no-sound flashcard deck: cards/<module>.json → NN.webp cards, plus the
 * list to paste into app_settings.training_flashcards.modules["<module>"]. See README.md beside this file.
 *
 *   node scripts/training/flashcards/build-deck.js cards/16.json --out portal/public/training-cards/16
 *   node scripts/training/flashcards/build-deck.js cards/16.json --upload            # R2_* from the environment
 *   node scripts/training/flashcards/build-deck.js --stills video.mp4 --at 0:12,1:05 --out /tmp/stills
 *
 * Card WORDS are written by a person (or drafted and then checked by the pedagogy owner): this script never invents
 * them. It renders, encodes, checks size and uploads. Credentials come from the environment only
 * (R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME — the bot's own names).
 *
 * playwright-core, sharp and @aws-sdk/client-s3 are bot dependencies (bot/package.json), loaded lazily from bot/
 * so the pure functions below can be tested by the root suite, which runs before `bot/ npm ci`.
 */
const fs = require('fs');
const path = require('path');
const { createRequire } = require('module');

const REPO = path.resolve(__dirname, '../../..');
const MAX_CARD_BYTES = 100 * 1024;
const MAX_CARDS = 40; // the server's cap (dashboard/lib/training-flashcards.js)
const R2_PREFIX = 'training/flashcards';
const WIDTH = 360;
const SCALE = 2;

// ------------------------------------------------------------------ pure parts (tested)

const isText = (v) => typeof v === 'string' && v.trim().length > 0;

/** A deck file's problems, as plain sentences; [] when it is good. */
function validateDeck(deck) {
  const errs = [];
  if (!deck || typeof deck !== 'object' || Array.isArray(deck)) return ['the deck must be a JSON object'];
  if (!/^[A-Za-z0-9_-]+$/.test(String(deck.module ?? ''))) errs.push('module must be the module id (letters, digits, _ or -)');
  if (!isText(deck.title)) errs.push('title is missing');
  if (deck.lang !== undefined && deck.lang !== 'en' && deck.lang !== 'ur') errs.push('lang must be "en" or "ur"');
  if (deck.cover !== undefined) {
    const c = deck.cover;
    if (!c || typeof c !== 'object' || (c.lines !== undefined && !(Array.isArray(c.lines) && c.lines.every(isText)))) {
      errs.push('cover must be an object; cover.lines a list of text');
    }
  }
  if (!Array.isArray(deck.cards) || !deck.cards.length) {
    errs.push('cards must be a non-empty list');
    return errs;
  }
  const total = deck.cards.length + (deck.cover ? 1 : 0);
  if (total > MAX_CARDS) errs.push(`a deck holds at most ${MAX_CARDS} cards (this one has ${total})`);
  deck.cards.forEach((c, i) => {
    const at = `card ${i + 1}`;
    if (!c || typeof c !== 'object') { errs.push(`${at} must be an object`); return; }
    if (!isText(c.title)) errs.push(`${at}: title is missing`);
    if (!isText(c.body)) errs.push(`${at}: body is missing`);
    ['example', 'do', 'dont', 'image'].forEach((k) => { if (c[k] !== undefined && !isText(c[k])) errs.push(`${at}: ${k} must be text`); });
    if (c.check !== undefined) {
      const k = c.check;
      if (!k || !isText(k.question) || !Array.isArray(k.options) || k.options.length < 2 || !k.options.every(isText)) {
        errs.push(`${at}: check needs a question and 2+ options`);
      }
    }
  });
  return errs;
}

/** 0 → "00": card files sort in deck order. The cover, when there is one, is 00. */
const cardFile = (i) => `${String(i).padStart(2, '0')}.webp`;

/** R2 key of a card: training/flashcards/<module>/NN.webp. */
function cardKey(moduleId, i) {
  const m = String(moduleId);
  if (!/^[A-Za-z0-9_-]+$/.test(m)) throw new Error(`bad module id: ${m}`);
  return `${R2_PREFIX}/${m}/${cardFile(i)}`;
}

/** The stored R2 URL form the server presigns (endpoint/bucket/key, as module media are stored). */
function r2Url(endpoint, bucket, key) {
  return `${String(endpoint).replace(/\/+$/, '')}/${bucket}/${key}`;
}

/** What a screen reader says for a card: its words, since the words are inside the picture. */
function altFor(deck, card) {
  if (!card) {
    const c = deck.cover || {};
    return [deck.title, c.sub, ...(c.lines || [])].filter(isText).join('. ');
  }
  const parts = [card.title, card.body];
  if (isText(card.example)) parts.push(`Example: ${card.example}`);
  if (isText(card.do)) parts.push(`Do: ${card.do}`);
  if (isText(card.dont)) parts.push(`Don't: ${card.dont}`);
  if (card.check) parts.push(`Check: ${card.check.question} ${card.check.options.map((o, i) => `${i + 1}. ${o}`).join(' ')}`);
  return parts.filter(isText).join('. ').replace(/\.\./g, '.').slice(0, 1000);
}

/** The app_settings.training_flashcards fragment for this deck. */
function settingsFragment(moduleId, srcs, alts) {
  return { [String(moduleId)]: srcs.map((src, i) => ({ src, alt: alts[i] })) };
}

/** "0:12,1:05,75" → [12, 65, 75] seconds; throws on anything else. */
function parseTimes(s) {
  return String(s).split(',').map((t) => t.trim()).filter(Boolean).map((t) => {
    const m = /^(?:(\d+):)?(\d+(?:\.\d+)?)$/.exec(t);
    if (!m) throw new Error(`bad time: ${t} (use m:ss or seconds)`);
    return (m[1] ? Number(m[1]) * 60 : 0) + Number(m[2]);
  });
}

function parseArgs(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--upload' || a === '--allow-draft') o[a.slice(2)] = true;
    else if (['--out', '--public-path', '--stills', '--at', '--chrome', '--ffmpeg'].includes(a)) o[a.slice(2)] = argv[++i];
    else if (a.startsWith('--')) throw new Error(`unknown option ${a}`);
    else o._.push(a);
  }
  return o;
}

// ------------------------------------------------------------------ rendering

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function imageData(file, baseDir) {
  const p = path.resolve(baseDir, file);
  const ext = path.extname(p).slice(1).toLowerCase().replace('jpg', 'jpeg');
  return `data:image/${ext};base64,${fs.readFileSync(p).toString('base64')}`;
}

/** One card's HTML (the template supplies the styles). The cover is index 0 when the deck has one. */
function cardHTML(deck, card, n, total, baseDir) {
  const head = `<div class="top"><b>${esc(deck.label || 'Rumi')}</b><span>${n} / ${total}</span></div>`;
  if (!card) {
    const c = deck.cover || {};
    return `<article class="card cover"><div class="top"><b>Rumi</b><span>${esc(deck.level || '')}</span></div><div class="rule"></div>
<h1 class="move">${esc(deck.title)}</h1>${c.sub ? `<p class="blk sub">${esc(c.sub)}</p>` : ''}
${(c.lines || []).length ? `<ul class="blk">${c.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}${c.foot ? `<p class="blk foot">${esc(c.foot)}</p>` : ''}</article>`;
  }
  const ex = card.example ? `<div class="blk"><span class="k">${esc(deck.exampleLabel || 'In a GB classroom')}</span>${esc(card.example)}</div>` : '';
  const dd = card.do || card.dont ? `<div class="dd">${card.do ? `<div class="do"><b>${esc(deck.doLabel || 'Do')}</b>${esc(card.do)}</div>` : ''}${card.dont ? `<div class="dont"><b>${esc(deck.dontLabel || "Don't")}</b>${esc(card.dont)}</div>` : ''}</div>` : '';
  const img = card.image ? `<img class="pic" alt="" src="${imageData(card.image, baseDir)}">` : '';
  const chk = card.check ? `<div class="chk"><span class="k">${esc(deck.checkLabel || 'Check')}</span>${esc(card.check.question)}<ol>${card.check.options.map((o) => `<li>${esc(o)}</li>`).join('')}</ol></div>` : '';
  return `<article class="card">${head}<h2 class="move">${esc(card.title)}</h2><div class="rule"></div>${img}
<div class="blk"><span class="k">${esc(deck.bodyLabel || 'Why')}</span>${esc(card.body)}</div>${ex}${dd}${chk}</article>`;
}

function botRequire(name) {
  try {
    return createRequire(path.join(REPO, 'bot', 'package.json'))(name);
  } catch (_) {
    throw new Error(`${name} is not installed: run \`npm ci\` in bot/ first (SKIP_PLAYWRIGHT_INSTALL=1 is fine with --chrome)`);
  }
}

async function renderDeck(deck, baseDir, opts) {
  const { chromium } = botRequire('playwright-core');
  const sharp = botRequire('sharp');
  const template = fs.readFileSync(path.join(__dirname, 'template.html'), 'utf8');
  const slots = [...(deck.cover ? [null] : []), ...deck.cards];
  const browser = await chromium.launch({ executablePath: opts.chrome || process.env.CHROME_PATH || undefined });
  try {
    const page = await browser.newPage({ viewport: { width: WIDTH, height: 600 }, deviceScaleFactor: SCALE });
    const out = [];
    for (let i = 0; i < slots.length; i += 1) {
      const html = template
        .replace('{{lang}}', deck.lang === 'ur' ? 'ur' : 'en')
        .replace('{{dir}}', deck.lang === 'ur' ? 'rtl' : 'ltr')
        .replace('{{card}}', () => cardHTML(deck, slots[i], i + (deck.cover ? 0 : 1), deck.cards.length, baseDir)); // a function: card text may hold $&
      // eslint-disable-next-line no-await-in-loop
      await page.setContent(html, { waitUntil: 'networkidle' });
      // eslint-disable-next-line no-await-in-loop
      await page.evaluate(() => document.fonts.ready);
      // eslint-disable-next-line no-await-in-loop
      const png = await page.locator('.card').screenshot({ type: 'png' });
      // eslint-disable-next-line no-await-in-loop
      const webp = await sharp(png).webp({ quality: 80, effort: 6 }).toBuffer();
      if (webp.length > MAX_CARD_BYTES) throw new Error(`card ${i} is ${Math.round(webp.length / 1024)} KB, over the 100 KB budget: shorten it`);
      out.push({ file: cardFile(i), bytes: webp, alt: altFor(deck, slots[i]) });
    }
    return out;
  } finally {
    await browser.close();
  }
}

function r2Env() {
  const e = process.env;
  const missing = ['R2_ENDPOINT', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET_NAME'].filter((k) => !e[k]);
  return missing.length ? { missing } : { endpoint: e.R2_ENDPOINT, bucket: e.R2_BUCKET_NAME, accessKeyId: e.R2_ACCESS_KEY_ID, secretAccessKey: e.R2_SECRET_ACCESS_KEY };
}

async function upload(cards, moduleId, env) {
  const { S3Client, PutObjectCommand } = botRequire('@aws-sdk/client-s3');
  const s3 = new S3Client({ region: 'auto', endpoint: env.endpoint, credentials: { accessKeyId: env.accessKeyId, secretAccessKey: env.secretAccessKey } });
  const urls = [];
  for (let i = 0; i < cards.length; i += 1) {
    const key = cardKey(moduleId, i);
    // eslint-disable-next-line no-await-in-loop
    await s3.send(new PutObjectCommand({ Bucket: env.bucket, Key: key, Body: cards[i].bytes, ContentType: 'image/webp', CacheControl: 'public, max-age=31536000, immutable' }));
    urls.push(r2Url(env.endpoint, env.bucket, key));
  }
  return urls;
}

function stills(video, times, outDir, ffmpeg = 'ffmpeg') {
  const { execFileSync } = require('child_process');
  fs.mkdirSync(outDir, { recursive: true });
  return times.map((t, i) => {
    const file = path.join(outDir, `still-${String(i + 1).padStart(2, '0')}-${Math.round(t)}s.jpg`);
    execFileSync(ffmpeg, ['-loglevel', 'error', '-y', '-ss', String(t), '-i', video, '-frames:v', '1', '-vf', 'scale=720:-2', '-q:v', '4', file]);
    return file;
  });
}

async function main(argv) {
  const o = parseArgs(argv);
  if (o.stills) {
    if (!o.at || !o.out) throw new Error('--stills needs --at <times> and --out <dir>');
    const files = stills(o.stills, parseTimes(o.at), o.out, o.ffmpeg);
    console.log(`Saved ${files.length} candidate pictures (a person picks which, if any, go on a card as "image"):\n${files.join('\n')}`);
    return;
  }
  const file = o._[0];
  if (!file) throw new Error('usage: build-deck.js <cards/<module>.json> (--out <dir> | --upload) [--public-path /training-cards/<module>]');
  if (!o.out && !o.upload) throw new Error('say where the cards go: --out <dir> or --upload');
  const deck = JSON.parse(fs.readFileSync(file, 'utf8'));
  const errs = validateDeck(deck);
  if (errs.length) throw new Error(`${file}:\n  ${errs.join('\n  ')}`);
  if (deck.draft && o.upload && !o['allow-draft']) throw new Error(`${file} is marked "draft": true. Have it checked, remove "draft", then upload.`);
  let env;
  if (o.upload) {
    env = r2Env();
    if (env.missing) throw new Error(`--upload needs ${env.missing.join(', ')} in the environment (nothing was rendered or sent)`);
  }

  const cards = await renderDeck(deck, path.dirname(path.resolve(file)), o);
  let srcs;
  if (o.upload) {
    srcs = await upload(cards, deck.module, env);
  } else {
    fs.mkdirSync(o.out, { recursive: true });
    cards.forEach((c) => fs.writeFileSync(path.join(o.out, c.file), c.bytes));
    const base = (o['public-path'] || `/training-cards/${deck.module}`).replace(/\/+$/, '');
    srcs = cards.map((c) => `${base}/${c.file}`);
  }
  const kb = cards.map((c) => Math.round(c.bytes.length / 102.4) / 10);
  console.error(`${cards.length} cards, ${kb.join(' + ')} KB = ${Math.round(kb.reduce((a, b) => a + b, 0))} KB${deck.draft ? '  (DRAFT: not checked yet)' : ''}`);
  console.log(JSON.stringify(settingsFragment(deck.module, srcs, cards.map((c) => c.alt)), null, 1));
}

if (require.main === module) {
  main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exit(1); });
}

module.exports = { validateDeck, cardFile, cardKey, r2Url, altFor, settingsFragment, parseTimes, parseArgs, cardHTML, r2Env, MAX_CARD_BYTES };
