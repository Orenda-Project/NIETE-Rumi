/**
 * bd-ehz254.45 — a teacher's own 6-12 lesson is REPAIRED, not refused, when the AI's rewrite comes back with a
 * mechanical break. Live 1-15 Dec 2026 (niete-logs, edit lane): the rewrite dropped lesson_id / schema_version /
 * provenance (a partial reply), sent a picture block with `src` that matched no block type, or sent
 * page2.next_period as a list. Each one cost her the lesson ("the gates rejected the rewrite").
 *
 * repairEditCandidate(candidate, original) fixes ONLY what can be fixed without inventing anything:
 *   - a required top-level part she already has and the reply left out is copied back from her lesson;
 *   - a block that carries a picture `src` but is not a valid block of its type becomes a textbook_figure;
 *   - a non-string next_period that is a list of lines is joined into one line.
 * Everything else is left for the gates, which still decide.
 */
const { repairEditCandidate } = require('../../bot/shared/services/lp612-edit-repair');
const { validateDoc } = require('../../bot/vendor/lp-v9/lib/validate');

const BASE = require('./__fixtures__/v9_gate_base.lp.json');
const clone = (d) => JSON.parse(JSON.stringify(d));

test('the fixture is schema-valid, so every case below starts from a working lesson', () => {
  expect(validateDoc(BASE).ok).toBe(true);
});

test('required top-level parts the reply dropped are copied back from her lesson', () => {
  const cand = clone(BASE);
  delete cand.lesson_id; delete cand.schema_version; delete cand.provenance;
  const notes = repairEditCandidate(cand, BASE);
  expect(cand.lesson_id).toBe(BASE.lesson_id);
  expect(cand.schema_version).toBe(BASE.schema_version);
  expect(cand.provenance).toEqual(BASE.provenance);
  expect(cand.provenance).not.toBe(BASE.provenance); // a copy: her lesson is never shared by reference
  expect(validateDoc(cand).ok).toBe(true);
  expect(notes.join(' ')).toMatch(/lesson_id/);
});

test('a part the reply DID send is never overwritten with hers', () => {
  const cand = clone(BASE);
  cand.slo = 'Her new objective line';
  repairEditCandidate(cand, BASE);
  expect(cand.slo).toBe('Her new objective line');
});

test('an optional top-level part she has is not forced back (only required parts are restored)', () => {
  const orig = clone(BASE); orig.notes = 'a note';
  const cand = clone(BASE);
  repairEditCandidate(cand, orig);
  expect(cand.notes).toBeUndefined();
});

test.each(['image', 'picture', 'figure', 'paragraph'])(
  'a "%s" block carrying a picture src becomes a valid textbook_figure', (type) => {
    const cand = clone(BASE);
    cand.sections[1].blocks.splice(3, 0, {
      type, id: 'fig-1', src: 'figures/p11_fig1.png', alt: 'A labelled leaf', page: 'p.11',
    });
    expect(validateDoc(cand).ok).toBe(false);
    repairEditCandidate(cand, BASE);
    const b = cand.sections[1].blocks[3];
    expect(b).toEqual({ type: 'textbook_figure', id: 'fig-1', src: 'figures/p11_fig1.png', caption: 'A labelled leaf', page: 'p.11' });
    expect(validateDoc(cand).ok).toBe(true);
  });

test('a valid block with no src is never touched', () => {
  const cand = clone(BASE);
  repairEditCandidate(cand, BASE);
  expect(cand).toEqual(BASE);
});

test('a paragraph WITH its text keeps its type; only the stray src is dropped', () => {
  const cand = clone(BASE);
  cand.sections[1].blocks[0].src = 'x.png';
  repairEditCandidate(cand, BASE);
  expect(cand.sections[1].blocks[0].type).toBe('paragraph');
  expect(cand.sections[1].blocks[0].src).toBeUndefined();
  expect(validateDoc(cand).ok).toBe(true);
});

test('next_period sent as a list of lines is joined into one line', () => {
  const cand = clone(BASE);
  cand.page2.next_period = ['Next: the determinant (p.26).', 'It uses the same entry addresses.'];
  repairEditCandidate(cand, BASE);
  expect(cand.page2.next_period).toBe('Next: the determinant (p.26). It uses the same entry addresses.');
  expect(validateDoc(cand).ok).toBe(true);
});

test('next_period missing or unusable falls back to hers', () => {
  const cand = clone(BASE);
  cand.page2.next_period = { lesson: 7 };
  repairEditCandidate(cand, BASE);
  expect(cand.page2.next_period).toBe(BASE.page2.next_period);
});

test('a reply that is not a document is left alone (the gates refuse it, she keeps hers)', () => {
  expect(repairEditCandidate(null, BASE)).toEqual([]);
  expect(repairEditCandidate([], BASE)).toEqual([]);
});

test('a reply WITHOUT the lesson body (sections, page2) is not filled in from hers: it stays refused', () => {
  const cand = { one_screen: 'shorter homework' };
  expect(repairEditCandidate(cand, BASE)).toEqual([]);
  expect(cand).toEqual({ one_screen: 'shorter homework' });
});
