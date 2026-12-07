// bd-3w7nv: a worked or faded example is one packing unit per STEP, as YOU-DO practice already is
// one per item (v8.1). On the G4 Ch9 corpus these were the tallest unsplittable blocks (faded_example
// median 1,166 chars, max 2,141); one that did not fit moved whole and left the rest of the page
// empty, 23% of the paper. The title and prompt stay with step 1; the answer stays with the last step.
const { buildHtml } = require('../../vendor/lp-v9/lib/template.js');

const fixture = (f) => JSON.parse(JSON.stringify(require(f)));
const DOCS = [
  ['ur', '../fixtures/lp-v9/GK_g1_seg2.ur.lp.json'],
  ['en', '../../../tests/lp612/__fixtures__/v9_gate_base.lp.json'],
];

function findBlocks(doc, type) {
  const out = [];
  (function walk(o) {
    if (Array.isArray(o)) o.forEach(walk);
    else if (o && typeof o === 'object') { if (o.type === type) out.push(o); Object.values(o).forEach(walk); }
  })(doc);
  return out;
}
describe('lp-v9 example steps pack one by one (bd-3w7nv)', () => {
  for (const [lang, f] of DOCS) {
    for (const [type, we] of [['worked_example', false], ['faded_example', true]]) {
      it(`${lang} ${type}: one box per step, numbered on, title on the first, answer on the last`, () => {
        const doc = fixture(f);
        const [b] = findBlocks(doc, type);
        expect(b && b.steps.length).toBeGreaterThanOrEqual(2);
        const { html } = buildHtml(doc, { lang, format: 'phone' });
        const classes = [...html.matchAll(/class="(blk exq[^"]*)"/g)].map((m) => m[1]).filter((c) => /\bwe\b/.test(c) === we);
        // every step of the first such block is its own box
        expect(classes.length).toBeGreaterThanOrEqual(b.steps.length);
        expect(classes[0]).toMatch(/\bmore\b/);
        expect(classes[0]).not.toMatch(/\bcont\b/);
        expect(classes[b.steps.length - 1]).toMatch(/\bcont\b/);
        expect(classes[b.steps.length - 1]).not.toMatch(/\bmore\b/);
        expect(html).toMatch(new RegExp(`<ol start="${b.steps.length}">`));
      });
    }
  }

  it('a one-step example stays one box', () => {
    const doc = fixture(DOCS[1][1]);
    const [b] = findBlocks(doc, 'worked_example');
    b.steps = b.steps.slice(0, 1);
    const { html } = buildHtml(doc, { lang: 'en', format: 'phone' });
    expect(html).toMatch(/class="blk exq sp-\d"/);
  });

  it('the split boxes join into one: no border or radius between them', () => {
    const { html } = buildHtml(fixture(DOCS[1][1]), { lang: 'en', format: 'phone' });
    expect(html).toMatch(/\.exq\.more\{[^}]*border-bottom-width:0/);
    expect(html).toMatch(/\.exq\.cont\{[^}]*border-top-width:0/);
  });
});
