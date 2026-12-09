// training-portal/items — question shapes on the child's web quiz (moved from training.feature @T228 @T202 @T990): near-
// identical picture options shown close up, a WhatsApp-coded match question played as tap-to-match, and the web items
// (picture, listen, order, match). Every answer is read back from quiz_answers, the row the teacher's report counts.
'use strict';
const path = require('path');
const { L, expect, PLAIN, quiz, payload, find, botModule, phone } = require('./lib.cjs');
const { WAIT, onScreen } = L;
const runs = {};
const M6 = onScreen('M6');

async function land(page, ctx, code, start, name) {
  const r = await L.reachFast(page, ctx, code, (x) => x.text.startsWith(start), name || ('It' + Math.floor(Math.random() * 1e5)));
  await page.waitForSelector(M6 + ' .wq-item', { state: 'visible', timeout: WAIT });
  await L.sleep(500);
  return r;
}
// The last answer stored for a question of this quiz: { slot, ok }.
async function stored(ctx, quizId, start) {
  const deadline = Date.now() + 15000;
  for (;;) {
    const r = await L.rows(ctx, 'select a.selected_option, a.is_correct from quiz_answers a join quiz_questions q on q.id = a.question_id where q.quiz_id = ' + L.q(quizId)
      + ' and q.question_text like ' + L.q(start + '%') + ' order by a.created_at desc limit 1');
    if (r.length) return { slot: r[0][0], ok: r[0][1] === 't' };
    if (Date.now() > deadline) throw new Error('no answer stored for "' + start + '" within 15 s');
    await L.sleep(500);
  }
}
const sharpOf = (ctx) => require(require.resolve('sharp', { paths: [path.join(ctx.runDir, 'src', 'bot')] }));

// @T228 — three bins that differ only in the heap on top are shown cropped to the heap; whole-different pictures and a size
// question are shown whole.
runs.T228 = async (page, ctx) => {
  await phone(page, 360, 740);
  const sharp = sharpOf(ctx);
  const S = 170;
  const img = async (body) => (await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}"><rect width="${S}" height="${S}" fill="#fff"/>${body}</svg>`)).jpeg().toBuffer()).toString('base64');
  const bin = (heap) => img(`<rect x="30" y="55" width="110" height="110" fill="#666"/><rect x="22" y="48" width="126" height="12" fill="#888"/><ellipse cx="85" cy="40" rx="45" ry="14" fill="${heap}"/>`);
  const bins = [await bin('#3a9'), await bin('#c84'), await bin('#e5e')];
  const wholes = [await img('<circle cx="85" cy="85" r="70" fill="#e33"/>'), await img('<rect x="10" y="50" width="150" height="70" fill="#36c"/>'), await img('<polygon points="85,10 160,160 10,160" fill="#2a2"/>')];
  const pics = (b64s) => ({ language: 'en', render_pattern: 'P5', question_image: { b64: bins[0] }, option_images: b64s.map((b64, index) => ({ b64, index })) });
  const { code } = await quiz(ctx, { topic: 'Bins', qs: [...PLAIN,
    ['Which picture goes with this one?', ['Picture 1', 'Picture 2', 'Picture 3', null], 'B', pics(bins)],
    ['Which picture shows the same shape?', ['Picture 1', 'Picture 2', 'Picture 3', null], 'A', pics(wholes)],
    ['Which bin is bigger?', ['Picture 1', 'Picture 2', 'Picture 3', null], 'C', pics(bins)],
  ] });
  const qz = await payload(page, ctx, code);
  const zoomed = (q) => q.options.map((o) => /[?&]z=1\b/.test(o.img || ''));
  const near = find(qz, 'Which picture goes'), whole = find(qz, 'Which picture shows'), size = find(qz, 'Which bin is bigger');
  expect(zoomed(near).every(Boolean), 'the near-identical bins are not served close up: ' + JSON.stringify(near.options.map((o) => o.img)));
  expect(zoomed(whole).every((z) => !z), 'pictures that differ as wholes are cropped');
  expect(zoomed(size).every((z) => !z), 'a question about size is cropped');
  await land(page, ctx, code, 'Which picture goes');
  await page.waitForFunction(() => [...document.querySelectorAll('.wq-item .wq-opt img.wq-z')].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: WAIT });
  const tiles = await page.$$eval('.wq-item .wq-opt', (bs) => bs.map((b) => {
    const i = b.querySelector('img'); const r = b.getBoundingClientRect(); const ir = i ? i.getBoundingClientRect() : null;
    return { z: Boolean(i && i.classList.contains('wq-z')), nat: i ? [i.naturalWidth, i.naturalHeight] : null, tile: Math.round(r.width), img: ir ? [Math.round(ir.width), Math.round(ir.height)] : null };
  }));
  expect(tiles.length === 3 && tiles.every((t) => t.z), 'the page does not draw the bins close up: ' + JSON.stringify(tiles));
  // the crop is the heap (a wide, short strip of the 170 x 170 picture), drawn across the tile
  expect(tiles.every((t) => t.nat[0] / t.nat[1] > 1.5), 'the served pictures are not the cropped strip: ' + JSON.stringify(tiles.map((t) => t.nat)));
  expect(tiles.every((t) => t.img[0] >= 0.7 * t.tile), 'a crop does not fill its tile: ' + JSON.stringify(tiles.map((t) => [t.img, t.tile])));
  await land(page, ctx, code, 'Which bin is bigger');
  const sizeTiles = await page.$$eval('.wq-item .wq-opt img', (is) => is.map((i) => i.classList.contains('wq-z')));
  expect(sizeTiles.length === 3 && sizeTiles.every((z) => !z), 'the size question is drawn close up on the page');
  return { near: tiles.map((t) => t.nat.join('x') + ' in a ' + t.tile + ' px tile'), whole: 'served whole', size: 'served whole' };
};

// @T202 — a WhatsApp match question ("A-1, B-2, C-3") is the page's tap-to-match: each animal's picture with its letter, then
// its sound; right only when every pair is right; WhatsApp still has the lettered drawing and the coded options.
runs.T202 = async (page, ctx) => {
  await phone(page, 360, 740);
  const SOUNDS = { type: 'match', left: ['cat', 'dog', 'cow'], right: ['meow', 'woof', 'moo'] };
  const STEM = 'Match A, B and C to the sound each animal makes.';
  const { code, quizId } = await quiz(ctx, { topic: 'Animal sounds', qs: [...PLAIN,
    [STEM, ['A-2, B-1, C-3', 'A-1, B-2, C-3', 'A-3, B-2, C-1', null], 'B', { language: 'en', figure: SOUNDS, render_pattern: 'P3' }, 'A cat says meow, a dog says woof and a cow says moo.']] });
  const play = async (pairs, name) => {
    await land(page, ctx, code, 'Match', name);
    const shown = await page.evaluate(() => ({
      kind: document.querySelector('.wq-item').getAttribute('data-kind'),
      left: [...document.querySelectorAll('.wq-ml')].map((b) => ({ letter: b.querySelector('.wq-lab').innerText.trim(), pic: Boolean(b.querySelector('.wq-pic svg')) })),
      right: [...document.querySelectorAll('.wq-mr')].map((b) => ({ slot: b.getAttribute('data-slot'), text: b.innerText.trim() })),
      figure: Boolean(document.querySelector('.wq-item .wq-fig')),
    }));
    // tap each left tile, then its partner
    for (let i = 0; i < pairs.length; i++) { await page.click('.wq-ml[data-i="' + i + '"]'); await page.click('.wq-mr[data-slot="' + pairs[i] + '"]'); }
    await page.click('#wq-check');
    await page.waitForSelector('#wq-next', { state: 'visible', timeout: WAIT });
    return shown;
  };
  const shown = await play(['A', 'B', 'C'], 'Match' + Math.floor(Math.random() * 1e5));
  expect(shown.kind === 'match', 'drawn as "' + shown.kind + '", not tap-to-match');
  expect(shown.left.length === 3 && shown.left.every((l) => l.pic && /^[A-Z]$/.test(l.letter)), 'the animals are not pictures with a letter: ' + JSON.stringify(shown.left));
  expect(shown.right.map((r) => r.text).join('|').match(/meow/) && shown.right.length === 3, 'the sounds are not the partners: ' + JSON.stringify(shown.right));
  expect(!shown.figure, 'the lettered drawing is shown as well');
  const right = await stored(ctx, quizId, 'Match');
  expect(right.ok && right.slot === 'A,B,C', 'every pair right was stored as ' + JSON.stringify(right));
  await play(['B', 'A', 'C'], 'Match' + Math.floor(Math.random() * 1e5));
  const wrong = await stored(ctx, quizId, 'Match');
  expect(!wrong.ok && wrong.slot === 'B,A,C', 'one pair wrong was stored as ' + JSON.stringify(wrong));
  // WhatsApp: the row is untouched (coded options), and its drawing is the lettered figure
  const row = (await L.rows(ctx, 'select option_a, option_b, correct_option from quiz_questions where quiz_id = ' + L.q(quizId) + ' and question_text = ' + L.q(STEM)))[0];
  expect(row[1] === 'A-1, B-2, C-3' && row[2] === 'B', 'the WhatsApp row changed: ' + JSON.stringify(row));
  const wa = botModule(ctx, 'shared/services/quiz/transcript-quiz-figure.js').renderFigureSvg(SOUNDS, 'en');
  expect(wa && /<svg/.test(wa), 'the WhatsApp match drawing is not drawn');
  return { left: shown.left.map((l) => l.letter), right: shown.right.map((r) => r.text), allRight: right, onePairWrong: wrong, whatsapp: { options: row.slice(0, 2), drawing: 'lettered figure (renderFigureSvg)' } };
};

// @T990 — web items: picture, listen, order, match. Each shows its type, its own options (pictures with spoken names) and
// what the voice reads; the source goes by its time or section, never the classroom words; an order item is right only in order.
const QUOTE = 'so first the seed then it grows into a small plant';
const web = (type, stem, key, why, options, extra) => ({ v: 2, type, wa: { from: 'projected' }, source: { kind: 'transcript', quote: QUOTE, at: '04:12' }, stem, key, why, options, ...(extra || {}) });
const picto = (slot, text, name) => ({ slot, text, name: text, pic: { kind: 'pictogram', name } });
const RECORD_SPEECH = () => {
  window.__said = [];
  const s = window.speechSynthesis; if (!s || typeof s.speak !== 'function') return;
  const speak = s.speak.bind(s);
  s.speak = function (u) { try { window.__said.push(String(u.text || '')); } catch (_) { /* keep going */ } return speak(u); };
};
async function voice(page) {
  await page.evaluate(() => { window.__said = []; });
  await page.click('#wq-spk').catch(() => {});
  let said = [], still = 0;
  for (let i = 0; i < 40 && still < 4; i++) {
    await L.sleep(500);
    const now = await page.evaluate(() => ({ said: window.__said.slice(), busy: Boolean(window.speechSynthesis && (speechSynthesis.speaking || speechSynthesis.pending)) }));
    still = now.said.length === said.length && !now.busy ? still + 1 : 0; said = now.said;
  }
  return said.join(' ');
}
runs.T990 = async (page, ctx) => {
  await phone(page, 412, 915);
  await page.addInitScript(RECORD_SPEECH);
  const ITEMS = [
    ['Which one is an animal?', ['Apple', 'Cat', 'Bus', null], 'B', { language: 'en', web: web('picture', 'Which one is an animal?', 'B', 'A cat is an animal.', [picto('A', 'Apple', 'apple'), picto('B', 'Cat', 'cat'), picto('C', 'Bus', 'bus')]) }],
    ['Listen. Which one is it?', ['Apple', 'Chair', 'Pencil', null], 'A', { language: 'en', web: web('listen', 'Listen. Which one is it?', 'A', 'An apple.', [picto('A', 'Apple', 'apple'), picto('B', 'Chair', 'chair'), picto('C', 'Pencil', 'pencil')]) }],
    ['Put the stages in order.', ['Flower', 'Fruit', 'Seed', null], 'C,A,B', { language: 'en', web: web('order', 'Put the stages in order.', 'C,A,B', 'Seed, then flower, then fruit.', [{ slot: 'A', text: 'Flower' }, { slot: 'B', text: 'Fruit' }, { slot: 'C', text: 'Seed' }]) }],
    ['Match each animal to its home.', ['Hive', 'Nest', 'Water', null], 'B,C,A', { language: 'en', web: web('match', 'Match each animal to its home.', 'B,C,A', 'A bird lives in a nest, a fish in water, a bee in a hive.', [{ slot: 'A', text: 'Hive' }, { slot: 'B', text: 'Nest' }, { slot: 'C', text: 'Water' }], { left: [{ text: 'Bird' }, { text: 'Fish' }, { text: 'Bee' }] }) }],
  ];
  const { code, quizId } = await quiz(ctx, { topic: 'Web items', qs: [...PLAIN, ...ITEMS] });
  const qz = await payload(page, ctx, code);
  const raw = JSON.stringify(qz);
  expect(!raw.includes(QUOTE), 'the classroom words (the source quote) are in the page\'s payload');
  const kinds = {};
  for (const [stem, , , media] of ITEMS) {
    const p = find(qz, stem.slice(0, 12));
    expect(p && p.type === media.web.type, stem + ': served as ' + (p && p.type));
    expect(p.source && p.source.at === '04:12' && !('quote' in p.source), stem + ': its source is ' + JSON.stringify(p.source));
    await land(page, ctx, code, stem.slice(0, 12));
    const seen = await page.evaluate(() => {
      const it = document.querySelector('.wq-item');
      return { kind: it.getAttribute('data-kind'), pics: [...it.querySelectorAll('.wq-pic[aria-label]')].map((e) => e.getAttribute('aria-label')), text: document.body.innerText };
    });
    expect(seen.kind === media.web.type, stem + ': the page draws "' + seen.kind + '"');
    expect(!seen.text.includes(QUOTE), stem + ': the classroom words are on the page');
    const said = await voice(page);
    if (media.web.type === 'picture') {
      expect(seen.pics.join() === 'Apple,Cat,Bus', 'the picture options are not named: ' + JSON.stringify(seen.pics));
      expect(/animal/i.test(said) && /Cat/.test(said), 'the voice does not read the question and the options: "' + said + '"');
    }
    if (media.web.type === 'listen') expect(/Listen/i.test(said), 'the voice does not read the listen stem: "' + said + '"');
    if (media.web.type === 'order') expect(/order/i.test(said) && /Seed/.test(said), 'the voice does not read the order item: "' + said + '"');
    if (media.web.type === 'match') expect(/Bird/.test(said), 'the voice does not read the match rows: "' + said + '"');
    kinds[media.web.type] = { pics: seen.pics.length, said: said.slice(0, 90) };
  }
  // the order item: the steps in another order are wrong, in the key's order right, and the review shows the order
  const order = async (seq) => {
    await land(page, ctx, code, 'Put the stages');
    for (const s of seq) await page.click('.wq-pool .wq-opt[data-slot="' + s + '"]');
    await page.click('#wq-check');
    await page.waitForSelector('#wq-next', { state: 'visible', timeout: WAIT });
    return stored(ctx, quizId, 'Put the stages');
  };
  const wrong = await order(['A', 'C', 'B']);
  expect(!wrong.ok && wrong.slot === 'A,C,B', 'the steps out of order were stored as ' + JSON.stringify(wrong));
  const right = await order(['C', 'A', 'B']);
  expect(right.ok && right.slot === 'C,A,B', 'the steps in order were stored as ' + JSON.stringify(right));
  const fin = await L.finishFast(page, ctx, code, 'Rev' + Math.floor(Math.random() * 1e5), { open: false });
  const key = (fin.questions.find((x) => x.text.startsWith('Put the stages')) || {}).correct_slot;
  expect(key === 'C,A,B', 'the review\'s order key is ' + key);
  return { kinds, order: { wrong, right, reviewKey: key }, source: '04:12 (no quote)' };
};

module.exports = { runs };
