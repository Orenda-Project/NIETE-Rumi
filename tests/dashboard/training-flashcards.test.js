/**
 * Queue #203 — no-sound flashcard decks on a training part, for one region's teachers only.
 *
 * Pinned, in order of how much it matters:
 *   1. FAIL CLOSED: no row, a bad value, a failed read, an unlisted module or teacher, an unresolved region, or one
 *      bad card entry → {} (the module route adds nothing, so the page is byte-identical to before).
 *   2. Region: an ICT teacher never gets a GB deck, even when listed by id.
 *   3. Card entries: only /training-cards/<deck>/<file>.<img> paths, R2 URLs (signed) or https; no `..`, no http.
 */
const fc = require('../../dashboard/lib/training-flashcards');

const ROW = {
  regions: ['gb'],
  teachers: 'all',
  modules: { 16: ['/training-cards/16/01.webp', '/training-cards/16/02.webp'] },
};

function supabaseWith(value, { error = null, missing = false } = {}) {
  return {
    from: jest.fn(() => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: missing ? null : { value }, error }) }) }),
    })),
  };
}

const gb = async () => 'gb';
const ict = async () => 'ict';
const MOD = { id: 16 };

describe('card entries', () => {
  test.each([
    ['/training-cards/16/01.webp', 'local'],
    ['/training-cards/classroom-rules/07.png', 'local'],
    ['https://acc.r2.cloudflarestorage.com/bucket/training/flashcards/16/01.webp', 'remote'],
    ['https://cdn.example.org/a.webp', 'remote'],
  ])('%s is allowed', (e, kind) => {
    expect(fc.cardEntry(e)).toEqual({ kind, url: e });
  });

  test.each([
    ['/training-cards/../index.html'],
    ['/training-cards/16/01.html'],
    ['/training-cards/16/sub/01.webp'],
    ['/assets/16/01.webp'],
    ['training-cards/16/01.webp'],
    ['http://cdn.example.org/a.webp'],
    ['javascript:alert(1)'],
    ['https://user:pw@cdn.example.org/a.webp'],
    [''],
    [42],
  ])('%p is refused', (e) => {
    expect(fc.cardEntry(e)).toBeNull();
  });
});

describe('parsing the row', () => {
  test('the documented shape', () => {
    const s = fc.parseFlashcards(ROW);
    expect([...s.regions]).toEqual(['gb']);
    expect(s.teachers).toBe('all');
    expect(s.modules.get('16')).toHaveLength(2);
  });

  test('a JSON string of it', () => {
    expect(fc.parseFlashcards(JSON.stringify(ROW)).modules.has('16')).toBe(true);
  });

  test.each([
    ['null', null],
    ['true', true],
    ['"all"', 'all'],
    ['an array', [ROW]],
    ['no regions', { ...ROW, regions: undefined }],
    ['only unknown regions', { ...ROW, regions: ['punjab'] }],
    ['teachers missing', { ...ROW, teachers: undefined }],
    ['teachers true', { ...ROW, teachers: true }],
    ['modules an array', { ...ROW, modules: [] }],
  ])('%s is nothing', (_n, v) => {
    expect(fc.parseFlashcards(v)).toBeNull();
  });

  test('a card may be {src, alt}; alt is trimmed and a missing alt is ""', () => {
    const s = fc.parseFlashcards({ ...ROW, modules: { 16: [{ src: '/training-cards/16/01.webp', alt: ' Go concrete ' }, '/training-cards/16/02.webp'] } });
    expect(s.modules.get('16')).toEqual([
      { src: '/training-cards/16/01.webp', alt: 'Go concrete' },
      { src: '/training-cards/16/02.webp', alt: '' },
    ]);
  });

  test('a module with one bad entry is dropped whole, the others stay', () => {
    const s = fc.parseFlashcards({ ...ROW, modules: { 16: ROW.modules[16], 17: ['/training-cards/17/01.webp', '/x/../y'] } });
    expect(s.modules.has('16')).toBe(true);
    expect(s.modules.has('17')).toBe(false);
  });

  test('an empty deck or one over the cap is dropped', () => {
    const big = Array.from({ length: fc.MAX_CARDS + 1 }, (_, i) => `/training-cards/9/${i}.webp`);
    const s = fc.parseFlashcards({ ...ROW, modules: { 8: [], 9: big } });
    expect(s.modules.size).toBe(0);
  });
});

describe('flashcardsFor', () => {
  test('GB teacher, listed module: the deck, local paths as they are', async () => {
    expect(await fc.flashcardsFor(supabaseWith(ROW), MOD, 'u1', { regionOf: gb }))
      .toEqual({ flashcards: ROW.modules[16].map((src) => ({ src, alt: '' })) });
  });

  test('ICT teacher: nothing, even when listed by id', async () => {
    const row = { ...ROW, teachers: ['u1'] };
    expect(await fc.flashcardsFor(supabaseWith(row), MOD, 'u1', { regionOf: ict })).toEqual({});
  });

  test('unknown region: nothing', async () => {
    expect(await fc.flashcardsFor(supabaseWith(ROW), MOD, 'u1', { regionOf: async () => 'unknown' })).toEqual({});
  });

  test('a failing region read: nothing', async () => {
    expect(await fc.flashcardsFor(supabaseWith(ROW), MOD, 'u1', { regionOf: async () => { throw new Error('x'); } })).toEqual({});
  });

  test('teacher list: only the listed teacher', async () => {
    const row = { ...ROW, teachers: ['u1'] };
    expect((await fc.flashcardsFor(supabaseWith(row), MOD, 'u1', { regionOf: gb })).flashcards).toHaveLength(2);
    expect(await fc.flashcardsFor(supabaseWith(row), MOD, 'u2', { regionOf: gb })).toEqual({});
  });

  test('a module not listed: nothing, and the region is never read', async () => {
    const regionOf = jest.fn(gb);
    expect(await fc.flashcardsFor(supabaseWith(ROW), { id: 17 }, 'u1', { regionOf })).toEqual({});
    expect(regionOf).not.toHaveBeenCalled();
  });

  test.each([
    ['no row', supabaseWith(null, { missing: true })],
    ['a failed read', supabaseWith(null, { error: { message: 'boom' } })],
    ['a throwing client', { from: () => { throw new Error('down'); } }],
    ['a bad value', supabaseWith('yes please')],
  ])('%s: nothing', async (_n, client) => {
    expect(await fc.flashcardsFor(client, MOD, 'u1', { regionOf: gb })).toEqual({});
  });

  test('no signed-in teacher: nothing', async () => {
    expect(await fc.flashcardsFor(supabaseWith(ROW), MOD, null, { regionOf: gb })).toEqual({});
  });

  test('R2 entries are signed; a failed signature drops the whole deck', async () => {
    const r2 = 'https://acc.r2.cloudflarestorage.com/b/training/flashcards/16/01.webp';
    const row = { ...ROW, modules: { 16: [r2, '/training-cards/16/02.webp'] } };
    const signed = await fc.flashcardsFor(supabaseWith(row), MOD, 'u1', { regionOf: gb, resolveMediaUrl: async (u) => `signed:${u}` });
    expect(signed.flashcards.map((c) => c.src)).toEqual([`signed:${r2}`, '/training-cards/16/02.webp']);
    expect(await fc.flashcardsFor(supabaseWith(row), MOD, 'u1', { regionOf: gb, resolveMediaUrl: async () => null })).toEqual({});
  });
});
