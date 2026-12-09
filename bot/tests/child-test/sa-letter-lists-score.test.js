'use strict';
/**
 * The scorer and the version-1 letter-name lists (switch sa_letter_lists_v1 on the battery route), and plain waw / ye
 * in the other Urdu letter activities (sa_letters_plain_hamza).
 *
 *   ids        en.letter_names26 / ur.letter_names38 are not in the battery file (the route builds them from
 *              <lang>.letter_names5 when it serves the battery), so the scorer builds them the same way: the 26 / 38
 *              cards, each with its answer, scored as a one-at-a-time letter-name grid.
 *   repeats    each letter is scored once, at its first showing. A child who finished the list with time left saw it
 *              again from the start (cells with pass 2): those cards are never scored. The model hears the recording
 *              cut at the end of the first pass, the list is prompted once, attempted / correct are of the first pass,
 *              and the rate is taken over the first pass's time (EGRA: a child who finishes early is not penalised).
 *   plain      a result that says hamza_plain was shown plain waw / ye, so its card is marked with them.
 * Fakes only: the clip, the cut and the model are stand-ins; the battery files are the committed ones.
 */
const score = require('../../shared/services/child-test/sa/score');

const pad = (n) => String(n).padStart(2, '0');
const cp = (...xs) => xs.map((x) => String.fromCodePoint(x));
const EN = 'yiEOAuFXGzQwKnbSmpLRjChtdV'.split('');
const UR = cp(0x0627, 0x062F, 0x067E, 0x062C, 0x062A, 0x06CC, 0x0679, 0x0632, 0x0633, 0x0637, 0x06A9, 0x0688, 0x0648, 0x0642,
  0x0636, 0x0641, 0x06BA, 0x0639, 0x062B, 0x062D, 0x063A, 0x0631, 0x0638, 0x0634, 0x0630, 0x0686, 0x0635, 0x06D2, 0x06BE, 0x0628,
  0x06AF, 0x062E, 0x0646, 0x0691, 0x0645, 0x0698, 0x0644, 0x06C1);
const [WAW_HAMZA, YE_HAMZA, WAW, YE] = cp(0x0624, 0x0626, 0x0648, 0x06CC);

const session = () => ({ id: 's1', grade: 3, form: 'A', item_bank_version: 'sa-battery', status: 'completed' });
const row = (block, lang, res) => ({ id: `row-${block}`, session_id: 's1', block, lang, response_mode: 'record', audio_r2_key: 'k', audio_r2_keys: null,
  responses: [{ kind: 'result', mode: 'record', session_id: 'p1', ...res }] });
/** n first-pass cells (2 s each), then `again` cells of the second pass. */
function cells(id, n, again = 0) {
  const first = Array.from({ length: n }, (_, i) => ({ i, item_id: `${id}.${pad(i + 1)}`, at_ms: i * 2000, ms: 2000, how: 'tap' }));
  const more = Array.from({ length: again }, (_, i) => ({ i, item_id: `${id}.${pad(i + 1)}`, at_ms: (n + i) * 2000, ms: 2000, how: 'tap', pass: 2 }));
  return first.concat(more);
}
/** The letters prompt's numbered card ("1: y 2: i …"). */
const card = (prompt) => {
  const line = prompt.split('\n').find((l) => /^1: /.test(l)) || '';
  return [...line.matchAll(/(?:^| )\d+: (\S+)/g)].map((m) => m[1]);
};
function deps(verdict = () => 'c', extra = {}) {
  const seen = { prompts: [], clips: [], slices: [] };
  return {
    seen,
    clipOf: async (key) => { seen.clips.push(key); return { base64: 'AAAA', durationSec: 60 }; },
    sliceOf: async (key, windows) => { seen.slices.push({ key, windows }); return windows.map((w) => ({ base64: 'BBBB', durationSec: w.to_s - w.from_s })); },
    model: () => 'test-model',
    chatJSON: async ({ prompt }) => {
      seen.prompts.push(prompt);
      const n = card(prompt).length;
      return { json: { found: true, items: Array.from({ length: n }, (_, k) => ({ i: k + 1, heard: 'x', v: verdict(k + 1), conf: 0.9 })) }, cost: 0, seconds: 1 };
    },
    ...extra,
  };
}

describe('the new task ids, read from the committed battery', () => {
  test('ur.letter_names38: the 38 cards in order, each with its name; repeat from_start; list_version 1', () => {
    const got = score.phoneSpecFor(session(), row('ur.letter_names38', 'ur', { cells: cells('ur.letter_names38', 3) }));
    expect(got).not.toBeNull();
    expect(got.spec).toMatchObject({ task: 'ur.letter_names38', kind: 'grid', subtask: 'letter_name_identification', lang: 'ur', present: 'one_at_a_time' });
    expect(got.spec.record.grid).toEqual(UR);
    expect(got.spec.record.answers.every((a) => typeof a === 'string' && a.length > 1)).toBe(true);
    expect(got.spec.record.per_row).toBe(38);
    expect(got.spec.record).toMatchObject({ repeat: 'from_start', list_version: 1, time_limit_s: 60 });
  });
  test('en.letter_names26: the 26 cards in order', () => {
    const got = score.phoneSpecFor(session(), row('en.letter_names26', 'en', {}));
    expect(got.spec.record.grid).toEqual(EN);
    expect(got.spec.record.answers).toEqual(EN);
  });
  test('the old ids are scored exactly as before: five letters, no repeat key', () => {
    const got = score.phoneSpecFor(session(), row('ur.letter_names5', 'ur', { cells: cells('ur.letter_names5', 5) }));
    expect(got.spec.record.grid).toHaveLength(5);
    expect(got.spec.record).not.toHaveProperty('repeat');
    expect(got.spec.record).not.toHaveProperty('list_version');
  });
});

describe('repeats: every letter scored once, at its first showing', () => {
  test('26 letters in 30 s, then 10 cards again: the clip is cut at the first pass; 26 prompted; rate over 30 s', async () => {
    const d = deps(() => 'c');
    const res = { cells: cells('en.letter_names26', 26, 10), last_item_index: 25, time_used_ms: 60000, stop_reason: 'time_up',
      first_pass_ms: 30000, repeat_cells: 10, rec_start_ms: 400, list_version: 1 };
    const got = await score.scoreRow(row('en.letter_names26', 'en', res), session(), d);
    expect(got.ok).toBe(true);
    expect(d.seen.clips).toEqual([]);
    expect(d.seen.slices).toHaveLength(1);
    expect(d.seen.slices[0].windows).toEqual([{ from_s: 0, to_s: 30.1 }]);
    expect(card(d.seen.prompts[0])).toEqual(EN);
    expect(got.marks).toMatchObject({ task: 'en.letter_names26', correct: 26, attempted: 26, seconds_used: 30, per_minute: 52 });
    expect(got.marks.detail.items).toHaveLength(26);
    expect(got.marks.detail).toMatchObject({ list_version: 1, repeat: { first_pass_s: 30, repeat_cells: 10, clip_to_s: 30.1 } });
  });

  test('the list finished with no time for a repeat: first-pass time, no cut needed', async () => {
    const d = deps(() => 'c');
    const res = { cells: cells('ur.letter_names38', 38), last_item_index: 37, time_used_ms: 57000, stop_reason: 'complete', first_pass_ms: 57000, repeat_cells: 0, rec_start_ms: 300 };
    const got = await score.scoreRow(row('ur.letter_names38', 'ur', res), session(), d);
    expect(d.seen.slices).toEqual([]);
    expect(d.seen.clips).toEqual(['k']);
    expect(card(d.seen.prompts[0])).toEqual(UR);
    expect(got.marks).toMatchObject({ correct: 38, attempted: 38, seconds_used: 57 });
  });

  test('the list not finished in the minute: today\'s rule, attempted to the card reached, the whole clip, 60 s', async () => {
    const d = deps((i) => (i <= 12 ? 'c' : 's'));
    const res = { cells: cells('ur.letter_names38', 12), last_item_index: 11, time_used_ms: 60000, stop_reason: 'time_up', first_pass_ms: null, repeat_cells: 0, rec_start_ms: 300 };
    const got = await score.scoreRow(row('ur.letter_names38', 'ur', res), session(), d);
    expect(d.seen.slices).toEqual([]);
    expect(got.marks).toMatchObject({ correct: 12, attempted: 12, seconds_used: 60, per_minute: 12 });
  });

  test('a repeat card the model would call right never adds a mark: attempted and correct stop at the list', async () => {
    const d = deps(() => 'c');
    const res = { cells: cells('en.letter_names26', 26, 26), last_item_index: 25, time_used_ms: 60000, stop_reason: 'time_up', first_pass_ms: 20000, repeat_cells: 26 };
    const got = await score.scoreRow(row('en.letter_names26', 'en', res), session(), d);
    expect(got.marks.attempted).toBe(26);
    expect(got.marks.correct).toBe(26);
    expect(got.marks.per_minute).toBe(78);
    expect(d.seen.slices[0].windows).toEqual([{ from_s: 0, to_s: 20.5 }]);
  });
});

describe('plain waw / ye on the recorded Urdu letter sounds', () => {
  const run = async (res) => {
    const d = deps(() => 'c');
    const got = await score.scoreRow(row('ur.letter_sounds_rec', 'ur', { time_used_ms: 60000, stop_reason: 'time_up', ...res }), session(), d);
    return { got, card: card(d.seen.prompts[0]) };
  };
  test('hamza_plain on the result: the card is marked with plain waw and ye', async () => {
    const { got, card: c } = await run({ hamza_plain: true });
    expect(got.ok).toBe(true);
    expect(c).not.toContain(WAW_HAMZA);
    expect(c).not.toContain(YE_HAMZA);
    expect(c.filter((x) => x === WAW).length).toBeGreaterThan(0);
    expect(c.filter((x) => x === YE).length).toBeGreaterThan(0);
  });
  test('without it (every phone today): the card as before, with waw- and ye-hamza', async () => {
    const { card: c } = await run({});
    expect(c).toContain(WAW_HAMZA);
    expect(c).toContain(YE_HAMZA);
  });
});

describe('plain waw / ye on the Urdu letter-name card (ur.letter_names5, the first RDF part)', () => {
  const LN = 'ur.letter_names5';
  const { plainRecord } = require('../../shared/services/child-test/sa/letter-lists');
  // a child who reached card 40 on the extended list (sa_r28_ceiling ON), as the phone records it
  const run = async (res) => {
    const d = deps(() => 'c');
    const got = await score.scoreRow(row(LN, 'ur', { time_used_ms: 60000, stop_reason: 'time_up', base_n: 5, cells: cells(LN, 40), last_item_index: 39, ...res }), session(), d);
    return { got, prompt: d.seen.prompts[0] || '', card: card(d.seen.prompts[0] || '') };
  };
  test('hamza_plain on the result: cards 31 and 32 are marked as plain waw and ye, each with its own name', async () => {
    const { got, prompt, card: c } = await run({ hamza_plain: true });
    expect(got.ok).toBe(true);
    expect([c[30], c[31]]).toEqual([WAW, YE]);
    expect(c).not.toContain(WAW_HAMZA);
    expect(c).not.toContain(YE_HAMZA);
    expect(prompt).toContain(`31: ${WAW} (\u0648\u0627\u0624)`);
    expect(prompt).toContain(`32: ${YE} (\u0686\u06BE\u0648\u0679\u06CC \u06CC\u06D2)`);
  });
  test('without it (every phone today): cards 31 and 32 as before, waw-hamza and ye-hamza with their names', async () => {
    const { prompt, card: c } = await run({});
    expect([c[30], c[31]]).toEqual([WAW_HAMZA, YE_HAMZA]);
    expect(prompt).toContain(`31: ${WAW_HAMZA} (\u0648\u0627\u0624 \u06C1\u0645\u0632\u06C1)`);
    expect(prompt).toContain(`32: ${YE_HAMZA} (\u06C1\u0645\u0632\u06C1)`);
  });
  test('the scorer\'s card for such a result carries the plain letter\'s name on its items too, not only its answers', () => {
    const items = [{ id: 'x.31', show: WAW_HAMZA, target: WAW_HAMZA, answer: '\u0648\u0627\u0624 \u06C1\u0645\u0632\u06C1' },
      { id: 'x.32', show: YE_HAMZA, target: YE_HAMZA, answer: '\u06C1\u0645\u0632\u06C1' },
      { id: 'x.33', show: WAW, target: WAW, answer: '\u0648\u0627\u0624' }];
    const rec = { grid: items.map((x) => x.show), answers: items.map((x) => x.answer), items };
    const got = plainRecord(rec);
    expect(got.grid).toEqual([WAW, YE, WAW]);
    expect(got.answers).toEqual(['\u0648\u0627\u0624', '\u0686\u06BE\u0648\u0679\u06CC \u06CC\u06D2', '\u0648\u0627\u0624']);
    expect(got.items.map((x) => [x.show, x.target, x.answer])).toEqual([[WAW, WAW, '\u0648\u0627\u0624'], [YE, YE, '\u0686\u06BE\u0648\u0679\u06CC \u06CC\u06D2'], [WAW, WAW, '\u0648\u0627\u0624']]);
    expect(rec.items[0].show).toBe(WAW_HAMZA); // never changed in place
  });
});

describe('the coach\'s Results names the new tasks with the letter-name title it already uses', () => {
  const sa = require('../../shared/services/child-test/app/sa-api.service');
  const COACH = 'aaaaaaaa-0000-4000-8000-000000000001';
  const SID = 'cccccccc-0000-4000-8000-000000000009';
  const world = (blocks) => ({
    enabled: async () => true,
    supabase: { from: () => { throw new Error('no direct reads'); } },
    store: {
      getSession: async (id) => ({ ok: true, session: id === SID ? { id: SID, coach_user_id: COACH, student_id: 'st-1', draw_id: 'd-1', school_id: 'sch-1', grade: 3, form: 'A', item_bank_version: 'sa-battery', status: 'completed', started_at: '2026-12-02T05:00:00Z', finished_at: '2026-12-02T05:20:00Z', device: { block: 'rdf_auto' } } : null }),
      listBlocks: async (id) => ({ ok: true, blocks: id === SID ? blocks : [] }),
    },
    saStore: { findByClient: async () => ({ ok: true, sessionId: null }) },
    bank: null,
    now: () => new Date('2026-12-02T06:00:00Z'),
    log: () => {},
    logError: () => {},
  });
  const scored = (block, at) => ({ block, response_mode: 'record', lang: 'ur', created_at: at, ai_status: 'scored', audio_r2_key: 'k',
    ai_marks: { correct: 20, attempted: 26, per_minute: 40 }, responses: [{ kind: 'result', mode: 'record', stop_reason: 'time_up' }] });
  test('en.letter_names26 and ur.letter_names38: «Letter names» / «حروف کے نام»; an old id keeps the bank\'s answer', async () => {
    const out = await sa.saResults({ userId: COACH, sessionId: SID }, world([scored('ur.letter_names38', '2026-12-02T05:01:00Z'), scored('en.letter_names26', '2026-12-02T05:02:00Z'), scored('ur.words4', '2026-12-02T05:03:00Z')]));
    expect(out.tasks.map((t) => [t.taskId, t.title])).toEqual([
      ['ur.letter_names38', { en: 'Letter names', ur: 'حروف کے نام' }],
      ['en.letter_names26', { en: 'Letter names', ur: 'حروف کے نام' }],
      ['ur.words4', null],
    ]);
  });
});
