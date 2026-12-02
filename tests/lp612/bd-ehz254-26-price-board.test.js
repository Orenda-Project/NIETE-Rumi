/**
 * bd-ehz254.26 — a G1-5 own plan was refused as a board use (OWN_NEEDS_BOARD) on prod, 1 Dec 11:07Z (niete-logs,
 * ownId eb66ebf5): "...looks at the price board picture and the two...". A price board in the book's picture is a
 * shop sign, not her classroom board; bd-snkn32.77 / bd-ehz254.22 exempted sign and notice boards only.
 * A real board use on the same line still refuses.
 */
const { checkK5Rewrite } = require('../../bot/shared/services/lp-k5-own');

const script = (say) => ({
  goal: 'Add prices to find the total.',
  meta: { day: 1 },
  hook: { warmUp: { teacherAsks: 'What do you buy at the shop?' } },
  iDo: { steps: [{ n: 1, say }] },
  weDo: { action: 'Read two prices from page 107 together.' },
  youDo: { action: 'Each child adds two prices alone.' },
  wrap: { exitOptions: [{ prompt: 'What do a pencil and an eraser cost together?' }] },
});
const reasons = (say) =>
  checkK5Rewrite(script('Look at page 107.'), script(say), { resources: ['textbook'] }).join('; ');

// The refused line from prod, then the same idea in other common words.
const SIGNS = [
  'Each child opens her own book to p.107 and looks at the price board picture and the two prices on it.',
  'Read the prices on the price-board in the picture.',
  'Point to the menu board in the picture of the tea shop.',
  'What does the billboard in the picture tell us?',
  'Read the name board of the shop on page 107.',
  'تصویر میں قیمتوں کا بورڈ دیکھیں اور دو چیزوں کی قیمت پڑھیں۔',
  'دکان کے ریٹ بورڈ پر لکھی قیمت بتائیں۔',
];
const REAL = [
  'Look at the price board picture, then write the total on the board.',
  'تصویر میں قیمتوں کا بورڈ دیکھیں، پھر بورڈ پر جمع لکھیں۔',
];

describe('board gate, no board: a price, menu or name board in the book is not her board', () => {
  it.each(SIGNS)('passes "%s"', (say) => expect(reasons(say)).toBe(''));
});

describe('board gate, no board: a real board use beside a price board still refuses', () => {
  it.each(REAL)('refuses "%s"', (say) => expect(reasons(say)).toMatch(/uses a board she does not have/));
});
