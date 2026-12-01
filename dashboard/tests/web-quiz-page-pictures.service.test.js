/* Web quiz page pictures at 360 px (dashboard/public/wq/wq.js figures + picture options, wq.css).
 *  - The zoom control is a small icon in the picture's corner, named for screen readers. As a
 *    "Make the picture bigger" pill it was wider than many of the pictures it enlarged.
 *  - A picture question with an odd number of options centres the last tile instead of leaving
 *    an empty slot in the grid.
 *  - An unnamed picture option (an emoji option drawn as a picture) is hidden from screen readers
 *    (its button carries the shape's name), never an empty aria-label.
 *  - Picture options are drawn at least 112 px. */
const fs = require('fs');
const path = require('path');
const WQI = require('../public/wq/wq.js');

const CSS = fs.readFileSync(path.join(__dirname, '../public/wq/wq.css'), 'utf8');
const T = { zoom: 'Make the picture bigger', labelHelp: 'Tap the part.', check: 'Check', listen: 'Listen again' };
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><rect x="0" y="0" width="200" height="100" fill="#fff"/></svg>';
const PIC = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72" role="img" aria-hidden="true"><circle cx="36" cy="36" r="20" fill="#00D26A"/></svg>';
const rule = (sel) => {
  const i = CSS.indexOf(sel + '{');
  return i < 0 ? '' : CSS.slice(i, CSS.indexOf('}', i) + 1);
};

describe('the zoom control is an icon in the picture corner', () => {
  it('has no visible words, only an accessible name', () => {
    const h = WQI.figureHtml({ figure: { kind: 'svg', svg: SVG, w: 200, h: 100, alt: 'Bars', type: 'fraction_bar' } }, T);
    const btn = /<button class="wq-zoom"[^>]*>([\s\S]*?)<\/button>/.exec(h);
    expect(btn).toBeTruthy();
    expect(btn[0]).toContain('aria-label="Make the picture bigger"');
    expect(btn[1].replace(/<span aria-hidden="true">[^<]*<\/span>/g, '').replace(/<[^>]+>/g, '').trim()).toBe('');
  });
  it('is a small round icon at the end of the picture card, never laid over the drawing (it hid a bar part)', () => {
    const r = rule('.wq-zoom');
    expect(r).not.toMatch(/position:absolute/);
    expect(r).toMatch(/align-self:flex-end/);
    // a child's tap target (web-quiz-item-types IT01): 48×48, and no bigger, so it stays an icon and not a pill
    expect(Number((/width:(\d+)px/.exec(r) || [])[1])).toBe(48);
    expect(Number((/height:(\d+)px/.exec(r) || [])[1])).toBe(48);
    expect(r).toMatch(/border-radius:50%/);
  });
  it('no other rule draws the zoom control under 48 px (the polished Urdu look drew it 44)', () => {
    const small = [...CSS.matchAll(/([^{}]*\.wq-zoom)\{([^}]*)\}/g)]
      .filter(([, , body]) => /(?:^|;)\s*(?:min-)?(?:width|height):(\d+)px/.test(body))
      .filter(([, , body]) => [...body.matchAll(/(?:^|;)\s*(?:min-)?(?:width|height):(\d+)px/g)].some((m) => Number(m[1]) < 48))
      .map(([, sel]) => sel.trim());
    expect(small).toEqual([]);
  });
});

describe('picture grids', () => {
  it('an odd last tile is centred across the grid, not left beside an empty slot', () => {
    const r = rule('.wq-pgrid>.wq-ptile:last-child:nth-child(odd)');
    expect(r).toMatch(/grid-column:1\s*\/\s*-1/);
    expect(r).toMatch(/justify-self:center/);
  });
  it('picture options are drawn at least 112 px', () => {
    const m = /\.wq-pic\{[^}]*width:(\d+)px/.exec(CSS);
    expect(m && Number(m[1])).toBeGreaterThanOrEqual(112);
  });
  it('an unnamed picture is not announced as an empty name; the button carries the shape name', () => {
    const q = { text: 'Which one is a LEAF?', options: ['A', 'B', 'C'].map((s) => ({ slot: s, text: '🍃', pic: { svg: PIC, name: '', alt: '' } })) };
    expect(WQI.kind(q)).toBe('picture');
    const h = WQI.itemHtml(q, T, 'en');
    expect(h).not.toContain('aria-label=""');
    expect((h.match(/class="wq-pic" aria-hidden="true"/g) || []).length).toBe(3);
    expect((h.match(/class="wq-opt wq-ptile[^"]*"[^>]*aria-label="/g) || []).length).toBe(3);
  });
});

describe('a zoomed picture option (near-identical pictures, cropped to where they differ)', () => {
  const { page: zpage, rule: zrule } = require('./wq-page-harness');
  test('the cropped picture fills its tile instead of sitting at the small picture size', () => {
    expect(zrule('.wq-opt.wq-ptile img.wq-z')).toMatch(/max-width:\s*100%/);
    expect(zrule('.wq-opt.wq-ptile img.wq-z')).toMatch(/height:\s*auto/);
  });
  test('an option whose picture is served zoomed carries the zoom class', () => {
    const SRC = require('fs').readFileSync(require('path').join(__dirname, '..', 'public', 'wq', 'wq.js'), 'utf8');
    const vm = require('vm');
    const ctx = { module: { exports: {} } };
    vm.createContext(ctx);
    vm.runInContext(SRC.slice(0, SRC.indexOf('if (typeof module !== \'undefined\' && module.exports) module.exports = WQI;')) + '\nmodule.exports = WQI;', ctx);
    const WQI = ctx.module.exports;
    const q = { qid: 'q1', text: 'Which picture goes with this one?', correct_slot: 'B', options: [
      { slot: 'A', text: '', img: '/api/wq/media/AB12CD/q1?k=A&z=1' }, { slot: 'B', text: '', img: '/api/wq/media/AB12CD/q1?k=B&z=1' }] };
    const html = WQI.itemHtml(q, { listen: 'Listen' }, 'en');
    const img = (html.match(/<img[^>]*k=A&amp;z=1[^>]*>/) || [''])[0];
    expect(img).toMatch(/class="wq-z\b/);
    // Exactly one class attribute, and loading never strips the zoom class.
    expect(img.match(/\sclass=/g)).toHaveLength(1);
    expect(img).not.toMatch(/className=''/);
    expect(zpage).toBeDefined();
  });
});
