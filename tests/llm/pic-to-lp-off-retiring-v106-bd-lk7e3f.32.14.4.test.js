/**
 * bd-lk7e3f.32.14.4 (v106 group 6, staging and main only): the photo-to-plan classifier and metadata extractor leave
 * gpt-4o-mini, whose dated version OpenAI retires on 14 Jan 2027. Sandbox does not carry these files (bd-2540), so this
 * part of the move is made on staging.
 *
 * Both are extraction to JSON at temperature 0 on OpenAI's own API, so they move to gpt-5.4-mini, as their main-bot twins
 * did in #2788 (v101, "all nine"; the twins' missed bars: the classifier called 4 non-textbook photos textbook pages
 * against a bar of 1, the extractor missed its grade bar by one). The gpt-5 family refuses `max_tokens`, so the limit
 * moves to `max_completion_tokens` unchanged; the temperature stays. The env var still wins when set.
 *
 * UNCHECKED on NIETE's own photos.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '../..');
const DIR = 'bot/shared/services/pic-to-lp/';

function callObject(rel) {
  const lines = fs.readFileSync(path.join(ROOT, rel), 'utf8').split('\n');
  const s = lines.findIndex((l) => /\.create\(\s*$/.test(l) || /\.create\(\{\s*$/.test(l));
  if (s < 0) throw new Error(`${rel}: no create( call`);
  let e = s; let depth = 0; let opened = false;
  for (; e < lines.length; e++) {
    for (const ch of lines[e].replace(/\/\/.*$/, '')) { if (ch === '{') { depth++; opened = true; } else if (ch === '}') depth--; }
    if (opened && depth === 0) break;
  }
  return lines.slice(s, e + 1).map((l) => l.replace(/\/\/.*$/, '')).join('\n');
}

describe('v106: the photo-to-plan jobs run gpt-5.4-mini when nothing is set', () => {
  test.each([
    ['classifier.service.js', 'PIC_LP_CLASSIFIER_MODEL', '60'],
    ['metadata-extractor.service.js', 'PIC_LP_EXTRACTOR_MODEL', '4000'],
  ])('%s', (file, envVar, limit) => {
    const src = fs.readFileSync(path.join(ROOT, DIR, file), 'utf8');
    expect(src).toMatch(new RegExp(`const MODEL = process\\.env\\.${envVar} \\|\\| 'gpt-5\\.4-mini';`));
    expect(src).not.toMatch(/['"]gpt-4o(-mini)?['"]/);
    const call = callObject(DIR + file);
    expect(call).toMatch(/model: MODEL,/);
    expect(call).not.toMatch(/\bmax_tokens\b/);
    expect(call).toMatch(new RegExp(`max_completion_tokens: ${limit},`));
    expect(call).toMatch(/temperature: 0,/);
    expect(call).toMatch(/response_format: \{ type: 'json_object' \}/);
  });
});
