/**
 * bd-3x5d9t (queue #662) — the hosted "Full lesson plan" page for G3 English ch5 day 3 (the page the live phone card
 * links to) carries q652's fixes (bd-hv33hp, live on the full plan since 22 Dec), not the old text. The old page told
 * teachers the anagram of Shore is "Heros"; the answer is Horse (the horse is drawn on p.53). It also taught care as a
 * silent-e long vowel. Red first: on origin/sandbox this page failed.
 */

const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', '..', 'portal', 'public', 'v9h-b17a6a909a0664e9', 'g3_ch5', 'g3_ch5_English_seg3.v9.html');

describe('G3 English ch5 day 3 Full lesson plan page carries the q652 fixes (bd-3x5d9t)', () => {
  const html = fs.readFileSync(FILE, 'utf8');

  test('the anagram answer is Horse, never "Heros"', () => {
    expect(html).not.toMatch(/\bHeros\b/);
    expect(html).toContain('Shore -&gt; Horse (see the horse on p.53)');
  });

  test('care is no longer taught as a silent-e long vowel', () => {
    expect(html).not.toContain('the a in care is LONG');
    expect(html).toContain('the a in safe is LONG because of the silent e');
  });

  test('every card section link lands', () => {
    for (const id of ['open', 'explain', 'we', 'you', 'check', 'hw']) expect(html).toContain(`id="v9-${id}"`);
  });
});
