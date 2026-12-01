'use strict';
/**
 * bd-ehz254.18 — the key repair must not flip a key between two block types of the union.
 *
 * Live, 28 Nov 2026 17:40Z (grade 9 biology) and 10 more times 23-28 Nov: a practice block came back
 * typed as another block. ajv reports `items` as extra only from the branches that do not allow it, so the
 * repair renamed items->steps; the next pass the practice branch called `steps` extra and renamed it back,
 * for all five passes (cite->title too, spec<->src on a diagram/figure). A key that ANY branch of the union
 * allows at that path is not a misspelling and is left for the schema gate.
 *
 * REAL ajv on purpose: tests/__mocks__/ajv.js (the root-suite stub) passes a oneOf when ANY branch passes and
 * reports no per-branch errors, so the bug cannot be seen through it. CI installs bot/ deps before the root
 * suite (.github/workflows/ci.yml, bd-nij2nd), so the real package is there.
 */
jest.mock('ajv', () => jest.requireActual(require('path').join(__dirname, '../../bot/node_modules/ajv')));

const { repairNearMissKeys } = require('../../bot/shared/services/lp612-key-repair');
const BASE = require('./__fixtures__/v9_gate_base.lp.json');

const fresh = () => JSON.parse(JSON.stringify(BASE));

test('the 28 Nov live case: items/cite on a mistyped practice block are not flipped back and forth', () => {
  const doc = fresh();
  const block = doc.sections[2].blocks[1];
  expect(block.type).toBe('practice');
  block.type = 'worked_example';
  const before = JSON.parse(JSON.stringify(block));

  expect(repairNearMissKeys(doc)).toEqual([]);
  expect(doc.sections[2].blocks[1]).toEqual(before);
});

test('the spec<->src variant (diagram typed as textbook_figure) is left alone too', () => {
  const doc = fresh();
  const block = doc.sections[1].blocks[4];
  expect(block.type).toBe('diagram');
  block.type = 'textbook_figure';
  const before = JSON.parse(JSON.stringify(block));

  expect(repairNearMissKeys(doc)).toEqual([]);
  expect(doc.sections[1].blocks[4]).toEqual(before);
});

test('a real misspelling inside a union block is still repaired, once', () => {
  const doc = fresh();
  const block = doc.sections[2].blocks[1];   // practice: `itemz` is allowed by no block type
  block.itemz = block.items;
  delete block.items;

  expect(repairNearMissKeys(doc)).toEqual([{ path: '/sections/2/blocks/1', from: 'itemz', to: 'items' }]);
  expect(doc.sections[2].blocks[1]).toEqual(BASE.sections[2].blocks[1]);
});

test('the bd-znzjqi page2 typo is still repaired with real ajv', () => {
  const doc = fresh();
  doc.page2.coaching_lookfer = doc.page2.coaching_lookfor;
  delete doc.page2.coaching_lookfor;

  expect(repairNearMissKeys(doc)).toEqual([{ path: '/page2', from: 'coaching_lookfer', to: 'coaching_lookfor' }]);
});
