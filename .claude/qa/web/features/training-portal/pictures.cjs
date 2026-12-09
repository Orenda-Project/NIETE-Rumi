// training-portal/pictures — what the child's web quiz draws for pictures (moved from training.feature @T195 @T196 @T197
// @T198 @T228 @T199 @T201 @T202). Each scenario seeds its own quiz, lands on the question (web-quiz-child-page/lib reachFast:
// the earlier answers go in through the bot API, the page reopens on the target) and measures what the page drew. Where a
// Then is about the WhatsApp side of the same row, the run's own bot module draws it (the same code the WhatsApp quiz runs).
'use strict';
const { L, expect, PNG, PLAIN, quiz, payload, find, botModule, phone, rect, overlap } = require('./lib.cjs');
const { WAIT, onScreen } = L;
const runs = {};
const M6 = onScreen('M6');
const APPLE_RED = '#F8312F';   // the colour bank's apple (bot/tests/quiz/web-quiz/web-quiz-pictures.test.js)

async function land(page, ctx, code, start) {
  const r = await L.reachFast(page, ctx, code, (x) => x.text.startsWith(start), 'Pic' + Math.floor(Math.random() * 1e5));
  await page.waitForSelector(M6 + ' .wq-item', { state: 'visible', timeout: WAIT });
  await L.sleep(600);
  return r;
}
// The figure drawn above the question: its svg markup, the colours it fills with, and its box.
const figureOnPage = (page) => page.evaluate(() => {
  const f = document.querySelector('.wq-item .wq-fig'); if (!f) return null;
  const svg = f.querySelector('.wq-svg svg'); const r = f.querySelector('.wq-figbox').getBoundingClientRect();
  const fills = svg ? [...new Set([...svg.querySelectorAll('[fill]')].map((e) => e.getAttribute('fill').toUpperCase()))] : [];
  return { html: svg ? svg.outerHTML : '', fills, w: r.width, h: r.height, type: f.className };
});

// @T195 — counted things are colour pictures on the page; WhatsApp keeps its line art; a row coloured on purpose keeps its colour.
runs.T195 = async (page, ctx) => {
  await phone(page, 360, 740);
  const APPLES = { type: 'count_objects', count: 12, picto: 'apple' };
  const ROWS = { type: 'count_objects', rows: [{ picto: 'apple', count: 3, color: 'cool' }, { picto: 'apple', count: 2, color: 'warn' }] };
  const { code } = await quiz(ctx, { topic: 'Counting apples', qs: [
    ...PLAIN,
    ['How many apples are in the picture?', ['10', '11', '12', '13'], 'C', { language: 'en', figure: APPLES }],
    ['Which row has more apples, the red row and the blue row?', ['The first row', 'The second row', 'They are the same', null], 'A', { language: 'en', figure: ROWS }],
  ] });
  await land(page, ctx, code, 'How many apples');
  const apples = await figureOnPage(page);
  expect(apples && apples.html, 'no drawing above "How many apples…"');
  expect(apples.html.toUpperCase().includes(APPLE_RED), 'the apples are not the colour picture (no ' + APPLE_RED + '); fills: ' + apples.fills.slice(0, 8).join(' '));
  const appleCount = (apples.html.match(new RegExp(APPLE_RED, 'gi')) || []).length;
  expect(apples.w >= 300, 'the drawing is ' + Math.round(apples.w) + ' px wide on a 360 px phone');
  // WhatsApp: the same spec through the PNG path's renderer is line art
  const wa = botModule(ctx, 'shared/services/quiz/transcript-quiz-figure.js').renderFigureSvg(APPLES, 'en');
  expect(wa && !wa.toUpperCase().includes(APPLE_RED), 'the WhatsApp drawing of the same spec carries the colour bank');
  await land(page, ctx, code, 'Which row has more');
  const rows = await figureOnPage(page);
  expect(rows && rows.html, 'no drawing above the coloured-rows question');
  expect(!rows.html.toUpperCase().includes(APPLE_RED), 'the row coloured on purpose was repainted with the bank colour');
  return { apples: { colour: APPLE_RED, marks: appleCount, width: Math.round(apples.w) }, whatsapp: 'line art (renderFigureSvg, no colour bank)', rowsKeptColour: rows.fills.slice(0, 6) };
};

// @T196 — emoji options are big unnamed colour picture tiles, in English and in Urdu; signs stay as they are.
runs.T196 = async (page, ctx) => {
  await phone(page, 360, 740);
  const out = {};
  for (const lang of ['en', 'ur']) {
    const stem = lang === 'ur' ? 'تصویریں دیکھیں۔ ان میں پتا کون سا ہے؟' : 'Look at the pictures. Which one is a LEAF?';
    const { code } = await quiz(ctx, { topic: 'Leaves ' + lang, lang, qs: [...PLAIN, [stem, ['🌸', '🍃', '🌰', '🥕'], 'B', { language: lang }],
      ['Which sign goes in the box? 5 _ 3', ['>', '<', '=', null], 'A', { language: lang }]] });
    await land(page, ctx, code, stem.slice(0, 12));
    const tiles = await page.$$eval('.wq-item .wq-pgrid .wq-opt', (bs) => bs.map((b) => {
      const r = b.getBoundingClientRect(); const s = b.querySelector('.wq-pic svg');
      return { w: r.width, h: r.height, svg: Boolean(s), svgW: s ? s.getBoundingClientRect().width : 0, word: (b.querySelector('.wq-pname') || {}).innerText || '', text: b.innerText.replace(/\s+/g, ' ').trim() };
    }));
    expect(tiles.length === 4, lang + ': ' + tiles.length + ' picture tiles, not 4');
    expect(tiles.every((t) => t.svg && t.svgW >= 60), lang + ': a tile is not a big picture: ' + JSON.stringify(tiles.map((t) => [t.svg, Math.round(t.svgW)])));
    expect(tiles.every((t) => !t.word && !/leaf|پتا/i.test(t.text)), lang + ': a tile carries a word: ' + JSON.stringify(tiles.map((t) => t.text)));
    const leafSvg = await page.$eval('.wq-item .wq-opt[data-slot="B"] .wq-pic', (e) => e.innerHTML);
    expect(/#00D26A/i.test(leafSvg), lang + ': the leaf tile is not the colour leaf');
    // the signs question: options stay as they are, no picture tiles
    await land(page, ctx, code, 'Which sign');
    const signs = await page.$$eval('.wq-item .wq-opt', (bs) => bs.map((b) => ({ text: b.innerText.trim(), pic: Boolean(b.querySelector('.wq-pic')) })));
    expect(signs.length === 3 && signs.every((s) => !s.pic) && ['>', '<', '='].every((g) => signs.some((s) => s.text.includes(g))), lang + ': the signs are not plain: ' + JSON.stringify(signs));
    out[lang] = { tiles: tiles.map((t) => Math.round(t.w) + 'x' + Math.round(t.h)), signs: signs.map((s) => s.text.slice(-1)) };
  }
  return out;
};

// @T197 — two picture options with WhatsApp's collage: the page shows the tiles once, no collage; a real question picture stays.
runs.T197 = async (page, ctx) => {
  await phone(page, 360, 740);
  const GRID = { b64: PNG };
  const { code } = await quiz(ctx, { topic: 'Picture options', qs: [...PLAIN,
    ['What did the bear think about?', ['1. Food', '2. Crying', null, null], 'A', { language: 'en', render_pattern: 'P5', grid: GRID, option_images: [{ b64: PNG }, { b64: PNG }] }],
    ['Which picture goes with this one?', ['Picture 1', 'Picture 2', null, null], 'A', { language: 'en', question_image: { b64: PNG }, grid: GRID, option_images: [{ b64: PNG }, { b64: PNG }] }],
  ] });
  const qz = await payload(page, ctx, code);
  const bear = find(qz, 'What did the bear'), goes = find(qz, 'Which picture goes');
  expect(bear && !bear.img && !bear.figure && bear.options.every((o) => o.img), 'the bear question still carries the collage: ' + JSON.stringify({ img: bear && bear.img }));
  expect(goes && goes.img, 'the "goes with this one" question lost its own picture');
  const seen = async (start) => {
    await land(page, ctx, code, start);
    return page.evaluate(() => {
      const item = document.querySelector('.wq-item');
      const above = [...item.querySelectorAll('img')].filter((i) => !i.closest('.wq-opt'));
      return { above: above.length, tiles: item.querySelectorAll('.wq-opt img').length };
    });
  };
  const a = await seen('What did the bear');
  expect(a.above === 0 && a.tiles === 2, 'the bear question shows ' + a.above + ' picture(s) above and ' + a.tiles + ' tiles');
  const b = await seen('Which picture goes');
  expect(b.above === 1 && b.tiles === 2, 'the "goes with this one" question shows ' + b.above + ' picture(s) above and ' + b.tiles + ' tiles');
  return { bear: a, goesWith: b };
};

// @T198 — at 360 px: a one-bar fraction picture tall enough to count, the third of three picture options centred, a small zoom icon beside the picture.
runs.T198 = async (page, ctx) => {
  await phone(page, 360, 740);
  const { code } = await quiz(ctx, { topic: 'Fractions and pictures', qs: [...PLAIN,
    ['What fraction of the bar is shaded?', ['3/4', '1/4', '1/2', '4/3'], 'A', { language: 'en', figure: { type: 'fraction_bar', bars: [{ parts: 4, shaded: 3 }] } }],
    ['Which one is an animal?', ['Apple', 'Cat', 'Bus', null], 'B', { language: 'en', web: { v: 2, type: 'picture', wa: { from: 'projected' }, source: { kind: 'transcript', quote: 'e2e' }, stem: 'Which one is an animal?', key: 'B', why: 'A cat is an animal.',
      options: [{ slot: 'A', text: 'Apple', pic: { kind: 'pictogram', name: 'apple' } }, { slot: 'B', text: 'Cat', pic: { kind: 'pictogram', name: 'cat' } }, { slot: 'C', text: 'Bus', pic: { kind: 'pictogram', name: 'bus' } }] } }],
  ] });
  await land(page, ctx, code, 'What fraction');
  const fig = await figureOnPage(page);
  expect(fig && fig.h / fig.w >= 1 / 6, 'the fraction bar is ' + (fig ? Math.round(fig.w) + 'x' + Math.round(fig.h) : 'missing') + ' px: too flat to count its parts');
  const bar = await rect(page, '.wq-item .wq-fig .wq-svg'), zoom = await rect(page, '.wq-item .wq-fig .wq-zoom');
  expect(zoom.w <= 48 && zoom.h <= 48, 'the zoom button is ' + Math.round(zoom.w) + 'x' + Math.round(zoom.h) + ' px, not a small icon');
  const drawn = await page.$eval('.wq-item .wq-fig .wq-svg svg', (s) => { const r = s.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  const cover = overlap(zoom, drawn) / (zoom.w * zoom.h);
  expect(cover <= 0.5, 'the zoom icon sits on the drawing (' + Math.round(cover * 100) + '% of it over the picture)');
  await land(page, ctx, code, 'Which one is an animal');
  const tiles = await page.$$eval('.wq-item .wq-pgrid .wq-opt', (bs) => bs.map((b) => { const r = b.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width }; }));
  const grid = await rect(page, '.wq-item .wq-pgrid');
  expect(tiles.length === 3, tiles.length + ' tiles');
  const third = tiles[2], mid = third.x + third.w / 2, gmid = grid.x + grid.w / 2;
  expect(third.y > tiles[0].y + 10, 'the third tile is not on its own row');
  expect(Math.abs(mid - gmid) <= 6, 'the third tile is not centred: its middle is ' + Math.round(mid) + ', the row\'s ' + Math.round(gmid));
  return { bar: Math.round(fig.w) + 'x' + Math.round(fig.h), zoom: Math.round(zoom.w) + 'x' + Math.round(zoom.h) + ' px, ' + Math.round(cover * 100) + '% over the drawing', thirdTileCentredBy: Math.round(Math.abs(mid - gmid)) + ' px', barBox: Math.round(bar.w) };
};

// @T199 — a drawn picture paints with the brand's colours (the page's --brand tokens), right/not-yet marks keep theirs.
runs.T199 = async (page, ctx) => {
  await phone(page, 360, 740);
  const { code } = await quiz(ctx, { topic: 'Brand pictures', qs: [...PLAIN,
    ['What fraction of the bar is shaded?', ['3/4', '1/4', '1/2', '4/3'], 'A', { language: 'en', figure: { type: 'fraction_bar', bars: [{ parts: 4, shaded: 3 }] } }]] });
  const html = await (await page.request.get(ctx.baseUrl + '/q/' + code)).text();
  const brandCss = (html.match(/<style id="wq-brand">([^<]*)<\/style>/) || [])[1] || '';
  expect(/--brand:\s*#/.test(brandCss), 'the page carries no brand colours from its configuration: ' + brandCss.slice(0, 120));
  await land(page, ctx, code, 'What fraction');
  // The engine paints with var(--amber) / var(--amber-soft) / var(--navy); the page points those at the brand.
  const read = () => page.evaluate(() => {
    const svg = document.querySelector('.wq-item .wq-svg svg'); const root = getComputedStyle(document.documentElement); const cs = getComputedStyle(svg);
    const shaded = [...svg.querySelectorAll('[fill*="--amber"], [style*="--amber"]')];
    const paint = shaded.length ? getComputedStyle(shaded[0]).fill : null;
    return { brand: root.getPropertyValue('--brand').trim(), brandL: root.getPropertyValue('--brand-l').trim(), ink: root.getPropertyValue('--brand-ink').trim(),
      amber: cs.getPropertyValue('--amber').trim(), amberSoft: cs.getPropertyValue('--amber-soft').trim(), navy: cs.getPropertyValue('--navy').trim(), shaded: shaded.length, paint };
  });
  const toRgb = (c) => page.evaluate((x) => { const d = document.createElement('i'); d.style.color = x; document.body.appendChild(d); const v = getComputedStyle(d).color; d.remove(); return v; }, c);
  const a = await read();
  expect(a.shaded > 0, 'the drawing paints nothing with the main colour token');
  expect(a.paint === await toRgb(a.brand), 'the shaded parts are ' + a.paint + ', not the brand colour ' + a.brand);
  expect(a.navy && (await toRgb(a.navy)) === (await toRgb(a.ink)), 'the lines are not the brand ink: ' + a.navy + ' vs ' + a.ink);
  // a different brand: the same drawing follows it (the brand tokens are the only thing changed)
  await page.evaluate(() => { document.documentElement.style.setProperty('--brand', '#123456'); document.documentElement.style.setProperty('--brand-ink', '#654321'); });
  const b = await read();
  expect(b.paint === 'rgb(18, 52, 86)', 'with another brand colour the picture is still ' + b.paint);
  // right and not yet keep their usual colours: answer wrong, then read the marks
  await page.evaluate(() => { document.documentElement.style.removeProperty('--brand'); document.documentElement.style.removeProperty('--brand-ink'); });
  await L.tap(page, '.wq-item .wq-opt[data-slot="B"]');
  await page.waitForSelector('#wq-next', { state: 'visible', timeout: WAIT });
  const marks = await page.evaluate(() => {
    const c = (sel) => { const e = document.querySelector(sel); return e ? getComputedStyle(e).backgroundColor + ' / ' + getComputedStyle(e).borderColor : null; };
    return { wrong: c('.wq-opt[data-slot="B"]'), right: c('.wq-opt[data-slot="A"]') };
  });
  await page.evaluate(() => document.documentElement.style.setProperty('--brand', '#123456'));
  const marks2 = await page.evaluate(() => {
    const c = (sel) => { const e = document.querySelector(sel); return e ? getComputedStyle(e).backgroundColor + ' / ' + getComputedStyle(e).borderColor : null; };
    return { wrong: c('.wq-opt[data-slot="B"]'), right: c('.wq-opt[data-slot="A"]') };
  });
  expect(marks.right && marks.wrong && marks.right !== marks.wrong, 'right and not yet are not told apart: ' + JSON.stringify(marks));
  expect(JSON.stringify(marks) === JSON.stringify(marks2), 'the right/not-yet colours change with the brand: ' + JSON.stringify({ marks, marks2 }));
  return { configured: brandCss.slice(0, 90), shadedPaint: a.paint, brand: a.brand, followsAnotherBrand: b.paint, marks };
};

// @T201 — a graph's labels and a place-value mat's rods are big enough on a phone; WhatsApp and the lesson plan drawing unchanged.
runs.T201 = async (page, ctx) => {
  await phone(page, 360, 740);
  const GRAPH = { type: 'graph', xMin: 0, xMax: 120, yMin: 0, yMax: 7, xStep: 18, yStep: 1,
    points: [{ x: 18, y: 6, label: '(18, 6)' }, { x: 27, y: 4, label: '(27, 4)' }, { x: 36, y: 3, label: '(36, 3)' }, { x: 54, y: 2, label: '(54, 2)' }],
    xLabel: 'Speed (km/h)', yLabel: 'Time (hours)', functions: [{ expr: '108/x', label: 'y = 108/x' }] };
  const BASE = { type: 'base_ten', model: 'blocks', hundreds: 3, tens: 4, ones: 6 };
  const { code } = await quiz(ctx, { topic: 'Graphs and blocks', qs: [...PLAIN,
    ['How long does the trip take at 27 km/h?', ['4 hours', '6 hours', '3 hours', '2 hours'], 'A', { language: 'en', figure: GRAPH }],
    ['What number do the blocks show?', ['346', '436', '364', '634'], 'A', { language: 'en', figure: BASE }],
  ] });
  const qz = await payload(page, ctx, code);
  const g = find(qz, 'How long does'), b = find(qz, 'What number do');
  expect(g.figure && g.figure.kind === 'svg', 'the graph is not drawn on the page: ' + JSON.stringify(g.figure || null).slice(0, 120));
  expect(b.figure && b.figure.kind === 'svg', 'the blocks are not drawn on the page: ' + JSON.stringify(b.figure || null).slice(0, 120));
  // the smallest text in the drawing as the child sees it
  const smallestText = () => page.evaluate(() => {
    const ts = [...document.querySelectorAll('.wq-item .wq-svg svg text')].filter((t) => t.textContent.trim());
    return ts.length ? Math.min(...ts.map((t) => t.getBoundingClientRect().height)) : 0;
  });
  await land(page, ctx, code, 'How long does');
  const gText = await smallestText();
  expect(gText >= 11, 'the graph\'s smallest label is ' + gText.toFixed(1) + ' px tall on a 360 px phone');
  await land(page, ctx, code, 'What number do');
  const rods = await page.evaluate(() => {
    const svg = document.querySelector('.wq-item .wq-svg svg'); if (!svg) return null;
    const rs = [...svg.querySelectorAll('g[data-bt="ten"] > rect:first-child')].map((r) => r.getBoundingClientRect());
    const counts = ['hundred', 'ten', 'one'].map((k) => svg.querySelectorAll('[data-bt="' + k + '"]').length);
    return { n: rs.length, width: rs.length ? Math.min(...rs.map((r) => Math.min(r.width, r.height))) : 0, counts };
  });
  // WhatsApp / the lesson plan drawing: the engine's own render of the stored spec (no page width, no stacking)
  const R = botModule(ctx, 'shared/services/quiz/transcript-quiz-figure.js');
  const waGraph = R.renderFigureSvg(GRAPH, 'en'), pageGraph = g.figure.svg;
  const vbW = (s) => Number((/viewBox="[-\d.]+\s+[-\d.]+\s+([\d.]+)/.exec(s) || [])[1] || 0);
  expect(vbW(waGraph) > vbW(pageGraph), 'the WhatsApp graph is drawn as narrow as the page\'s (' + vbW(waGraph) + ' vs ' + vbW(pageGraph) + ')');
  expect(rods && rods.n === 4 && rods.width >= 8.5 && rods.counts.join() === '3,4,6', 'the tens rods are ' + (rods ? rods.width.toFixed(1) : '?') + ' px wide on the phone, pieces ' + JSON.stringify(rods && rods.counts));
  return { graphSmallestLabelPx: +gText.toFixed(1), rodPx: +rods.width.toFixed(1), rods: rods.n, whatsappGraphWidth: vbW(waGraph), pageGraphWidth: vbW(pageGraph) };
};

module.exports = { runs };
