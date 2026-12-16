'use strict';
/**
 * q484 — the Digital Coach's prompts are byte-identical to their goldens. These goldens were written from the code before
 * the prompt store existed (write-goldens.js), so this suite is also the proof that moving the storage changed no word.
 */
const fs = require('fs');
const path = require('path');
const { CASES } = require('./fixtures');

const dir = path.join(__dirname, '__goldens__');

describe('Digital Coach prompts equal their goldens', () => {
  test.each(Object.keys(CASES))('%s', (name) => {
    const golden = fs.readFileSync(path.join(dir, `${name}.txt`), 'utf8');
    expect(CASES[name]()).toBe(golden);
  });

  test('every golden file has a fixture (no orphan)', () => {
    const files = [];
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : files.push(path.relative(dir, path.join(d, e.name)).replace(/\.txt$/, ''))));
    walk(dir);
    // the notes golden belongs to a scorer that is not on every branch (staging has none)
    expect(files.filter((f) => CASES[f] || !f.startsWith('v6-system-notes/')).sort()).toEqual(Object.keys(CASES).sort());
  });
});
