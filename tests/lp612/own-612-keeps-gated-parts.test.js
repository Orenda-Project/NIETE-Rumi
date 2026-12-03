/**
 * bd-ehz254.29 — grade 6–12 own plans failed NOT_ACCEPTED (14 of 74, 26 Nov–3 Dec on live): the instruction told the
 * rewrite to do what the gates then refuse.
 *
 * Evidence (niete-logs "lp612 edit: candidate introduced blocking defects", 26 Nov–3 Dec): 50 of 56 rejected FIRST
 * rounds carried WARMUP ("1 warm-up items; the spec wants a scaffold, a prerequisite and a spaced-review item", "no item
 * is tagged spaced"). The 6–12 instruction borrowed the grades 1–5 load line, "at most 1 opening question" (2 for up to
 * 30 children), and lint_lp.js refuses a v9 warm-up with fewer than 3 items (scaffold, prerequisite, spaced). The
 * second most common round-1 refusal was VISUAL V6 (a subject's required diagram kind gone, 15 of 56). So round 1 broke
 * the plan by following its brief, and the one repair round had to fix that AND keep her change: 13 of 77 failed.
 *
 * Here: the 6–12 instruction never caps the warm-up below the gate's 3, names the three kinds it must keep, and keeps
 * every diagram's kind. The grades 1–5 load line (its own gate, its own caps) is unchanged.
 */
const { buildOwnInstruction } = require('../../bot/shared/services/lp612-own-instruction');
const { loadLine } = require('../../bot/shared/services/lp-own-period');

const SIZES = ['up30', '31_50', '51_70', 'over70'];
const answers = (size) => ({ size, resources: ['textbook'], level: 'on_track', way: 'tarl', note: '' });
const g612 = (size) => buildOwnInstruction(answers(size), { grade: 8, segmentId: 'grade_8_geography.c06.p084-084', subject: 'geography' });

describe('6–12 own instruction does not order what the gates refuse (bd-ehz254.29)', () => {
  it.each(SIZES)('size %s: no cap on opening questions below the warm-up gate (3 items)', (size) => {
    const text = g612(size);
    const caps = [...text.matchAll(/at most (\d+) opening question/gi)].map((m) => Number(m[1]));
    caps.forEach((n) => expect(n).toBeGreaterThanOrEqual(3));
  });

  it.each(SIZES)('size %s: keeps the three warm-up items by kind', (size) => {
    const text = g612(size);
    expect(text).toMatch(/warm-up/i);
    expect(text).toMatch(/scaffold/);
    expect(text).toMatch(/prerequisite/);
    expect(text).toMatch(/spaced/);
  });

  it('keeps every diagram and its kind (VISUAL V6)', () => {
    expect(g612('31_50')).toMatch(/keep every diagram[^.]*\bkind\b/i);
  });

  it('still shrinks the load with her class (You Do questions, homework)', () => {
    expect(g612('over70')).toMatch(/You Do at most 2 questions/);
    expect(g612('up30')).toMatch(/You Do at most 4 questions/);
  });
});

describe('grades 1–5 load line is unchanged', () => {
  it('still caps the opening question for a big class', () => {
    expect(loadLine('over70')).toMatch(/at most 1 opening question/);
    expect(loadLine('up30')).toMatch(/at most 2 opening questions/);
  });
});
