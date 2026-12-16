'use strict';
/**
 * Writes tests/dc-prompts/__goldens__/<prompt>/<fixture>.txt from the code. Run it ONLY on code whose prompts are the
 * ones that shipped: a golden is the text a teacher's call is sent today, and a changed golden is a changed prompt.
 *   node tests/dc-prompts/write-goldens.js
 */
const fs = require('fs');
const path = require('path');
const { CASES } = require('./fixtures');

const dir = path.join(__dirname, '__goldens__');
let n = 0;
for (const [name, render] of Object.entries(CASES)) {
  const file = path.join(dir, `${name}.txt`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, render());
  n += 1;
}
console.log(`wrote ${n} goldens to ${dir}`);
