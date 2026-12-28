/**
 * Queue #203 — the pure parts of scripts/training/flashcards/build-deck.js: deck validation, key naming, the settings
 * fragment it prints, and the committed decks themselves. Rendering and upload need bot/ deps and are run by hand.
 */
const fs = require('fs');
const path = require('path');
const bd = require('../../scripts/training/flashcards/build-deck');
const { parseFlashcards } = require('../../dashboard/lib/training-flashcards');

const CARDS_DIR = path.join(__dirname, '../../scripts/training/flashcards/cards');
const PUBLIC_DIR = path.join(__dirname, '../../portal/public/training-cards');

const good = () => ({
  module: '16',
  title: 'Solve Basic Operations',
  cover: { sub: 's', lines: ['a', 'b'] },
  cards: [{ title: 'T', body: 'B', example: 'E', do: 'D', dont: 'N', check: { question: 'Q?', options: ['x', 'y'] } }],
});

describe('validateDeck', () => {
  test('a good deck has no problems', () => {
    expect(bd.validateDeck(good())).toEqual([]);
  });

  test.each([
    ['not an object', []],
    ['bad module id', { ...good(), module: '../16' }],
    ['no title', { ...good(), title: '' }],
    ['bad lang', { ...good(), lang: 'fr' }],
    ['no cards', { ...good(), cards: [] }],
    ['card without body', { ...good(), cards: [{ title: 'T' }] }],
    ['check with one option', { ...good(), cards: [{ title: 'T', body: 'B', check: { question: 'Q', options: ['x'] } }] }],
    ['example not text', { ...good(), cards: [{ title: 'T', body: 'B', example: 3 }] }],
    ['too many cards', { ...good(), cards: Array.from({ length: 40 }, () => ({ title: 'T', body: 'B' })) }],
  ])('%s is a problem', (_n, deck) => {
    expect(bd.validateDeck(deck).length).toBeGreaterThan(0);
  });
});

describe('names and output', () => {
  test('card files and R2 keys sort in deck order', () => {
    expect(bd.cardFile(0)).toBe('00.webp');
    expect(bd.cardKey(16, 7)).toBe('training/flashcards/16/07.webp');
    expect(() => bd.cardKey('../x', 1)).toThrow();
  });

  test('the R2 URL is the endpoint/bucket/key form the server presigns', () => {
    expect(bd.r2Url('https://acc.r2.cloudflarestorage.com/', 'bkt', 'training/flashcards/16/00.webp'))
      .toBe('https://acc.r2.cloudflarestorage.com/bkt/training/flashcards/16/00.webp');
  });

  test('the printed fragment is accepted by the server parser', () => {
    const frag = bd.settingsFragment(16, ['/training-cards/16/00.webp', '/training-cards/16/01.webp'], ['cover', 'one']);
    const s = parseFlashcards({ regions: ['gb'], teachers: 'all', modules: frag });
    expect(s.modules.get('16')).toEqual([{ src: '/training-cards/16/00.webp', alt: 'cover' }, { src: '/training-cards/16/01.webp', alt: 'one' }]);
  });

  test('alt text carries the card words', () => {
    const d = good();
    expect(bd.altFor(d, null)).toBe('Solve Basic Operations. s. a. b');
    const alt = bd.altFor(d, d.cards[0]);
    ['T', 'B', 'Example: E', 'Do: D', "Don't: N", 'Check: Q? 1. x 2. y'].forEach((w) => expect(alt).toContain(w));
  });

  test('card text is escaped into the HTML', () => {
    const d = good();
    d.cards[0].title = '<img src=x onerror=alert(1)>';
    expect(bd.cardHTML(d, d.cards[0], 1, 1, '.')).not.toContain('<img src=x');
  });

  test('times: m:ss and seconds; anything else throws', () => {
    expect(bd.parseTimes('0:12, 1:05,75')).toEqual([12, 65, 75]);
    expect(() => bd.parseTimes('12s')).toThrow();
  });

  test('upload without credentials names what is missing', () => {
    const saved = { ...process.env };
    ['R2_ENDPOINT', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET_NAME'].forEach((k) => delete process.env[k]);
    try {
      expect(bd.r2Env().missing).toEqual(['R2_ENDPOINT', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET_NAME']);
    } finally {
      process.env = saved;
    }
  });
});

describe('the committed decks', () => {
  const decks = fs.readdirSync(CARDS_DIR).filter((f) => f.endsWith('.json'));

  test.each(decks)('%s is valid and its rendered cards are committed, each under 100 KB', (f) => {
    const deck = JSON.parse(fs.readFileSync(path.join(CARDS_DIR, f), 'utf8'));
    expect(bd.validateDeck(deck)).toEqual([]);
    expect(f).toBe(`${deck.module}.json`);
    const dir = path.join(PUBLIC_DIR, String(deck.module));
    const files = fs.readdirSync(dir).sort();
    expect(files).toEqual(Array.from({ length: deck.cards.length + (deck.cover ? 1 : 0) }, (_, i) => bd.cardFile(i)));
    files.forEach((x) => expect(fs.statSync(path.join(dir, x)).size).toBeLessThan(bd.MAX_CARD_BYTES));
  });
});
