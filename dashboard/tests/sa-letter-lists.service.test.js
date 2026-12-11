'use strict';
/**
 * The letter-name lists, version 1 (switch sa_letter_lists_v1, app_settings, OFF by default), and plain waw / ye in the
 * other Urdu letter activities (switch sa_letters_plain_hamza, OFF by default), on the battery route and in the runner.
 *
 *   lists      English: A-Z once each, 13 capital and 13 small, mixed. Urdu: the 36 plain letters plus noon ghunna and
 *              do-chashmi he, once each, mixed, no hamza or madda form. Written out here as code points, apart from the
 *              module, so a slip in one cannot hide in the other.
 *   route      both OFF: the served battery is today's, byte for byte. Lists ON: <lang>.letter_names5 is served as
 *              en.letter_names26 / ur.letter_names38 (list_version 1, repeat from_start) in its place, in tasks and in
 *              the RDF lists; the old task and its ids never reach the phone. Plain ON: in the other Urdu letter
 *              activities U+0624 becomes U+0648 and U+0626 becomes U+06CC (with the plain letter's own clip), and the
 *              letter-name task keeps its list.
 *   runner     a repeat task shows every letter once; only after the last one, with time left, does it go on from the
 *              first again (cells of that pass carry pass: 2). The result says when the first pass ended.
 */
const fs = require('fs');
const path = require('path');
const express = require('express');
const core = require('../sa/sa-core');
const { SWITCHES, applySwitches } = require('../routes/sa-battery-switches');
const { createSaEngineRouter, LETTER_LISTS_KEY, PLAIN_HAMZA_KEY } = require('../routes/sa-engine.routes');

const BATTERIES = path.join(__dirname, '..', '..', 'bot', 'shared', 'data', 'child-test', 'sa');
const SA = path.join(__dirname, '..', 'sa');
const read = (name) => JSON.parse(fs.readFileSync(path.join(BATTERIES, name), 'utf8'));
const COACH = [1, 2, 3, 4, 5].flatMap((g) => ['ur', 'en'].map((l) => `sa.coach.G${g}.A.${l}.json`));
const GAME = fs.readdirSync(BATTERIES).filter((n) => /^sa\.game\..*\.json$/.test(n)).sort();
const cp = (...xs) => xs.map((x) => String.fromCodePoint(x));

const EN = 'yiEOAuFXGzQwKnbSmpLRjChtdV'.split('');
const UR = cp(0x0627, 0x062F, 0x067E, 0x062C, 0x062A, 0x06CC, 0x0679, 0x0632, 0x0633, 0x0637, 0x06A9, 0x0688, 0x0648, 0x0642,
  0x0636, 0x0641, 0x06BA, 0x0639, 0x062B, 0x062D, 0x063A, 0x0631, 0x0638, 0x0634, 0x0630, 0x0686, 0x0635, 0x06D2, 0x06BE, 0x0628,
  0x06AF, 0x062E, 0x0646, 0x0691, 0x0645, 0x0698, 0x0644, 0x06C1);
const PLAIN36 = cp(0x0627, 0x0628, 0x067E, 0x062A, 0x0679, 0x062B, 0x062C, 0x0686, 0x062D, 0x062E, 0x062F, 0x0688, 0x0630,
  0x0631, 0x0691, 0x0632, 0x0698, 0x0633, 0x0634, 0x0635, 0x0636, 0x0637, 0x0638, 0x0639, 0x063A, 0x0641, 0x0642, 0x06A9,
  0x06AF, 0x0644, 0x0645, 0x0646, 0x0648, 0x06C1, 0x06CC, 0x06D2);
const [WAW_HAMZA, YE_HAMZA, WAW, YE] = cp(0x0624, 0x0626, 0x0648, 0x06CC);
const NEVER = cp(0x0624, 0x0626, 0x0622, 0x0621);

const ALL_OFF = Object.fromEntries(Object.keys(SWITCHES).map((k) => [k, false]));
const EARLIER_ON = Object.fromEntries(Object.keys(SWITCHES).map((k) => [k, !/^r28/.test(k)]));
const EVERY_ON = Object.fromEntries(Object.keys(SWITCHES).map((k) => [k, true]));

/** The route with every content switch as `on` says, and the two new switches as given. */
async function serve(name, { on = ALL_OFF, letterLists = false, plainHamza = false } = {}) {
  const readers = Object.fromEntries(Object.keys(SWITCHES).map((k) => [k, () => on[k] === true]));
  const app = express();
  app.use(createSaEngineRouter({ on: () => true, switchHold: () => false, voiceV2: () => false, voiceTashdeed: () => false, voiceV4: () => false,
    ...readers, letterLists: () => letterLists, plainHamza: () => plainHamza, env: {} }));
  const srv = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  try { return await (await fetch(`http://127.0.0.1:${srv.address().port}/sa/batteries/${name}`)).json(); } finally { srv.close(); }
}
const task = (b, id) => b.tasks.find((t) => t.id === id);
const strings = (x, out = []) => {
  if (typeof x === 'string') out.push(x);
  else if (Array.isArray(x)) x.forEach((y) => strings(y, out));
  else if (x && typeof x === 'object') Object.values(x).forEach((y) => strings(y, out));
  return out;
};

describe('the version-1 letter-name lists', () => {
  test('English: A-Z once each, 13 capital and 13 small, not in alphabet order', () => {
    expect(EN).toHaveLength(26);
    expect(EN.map((x) => x.toLowerCase()).sort().join('')).toBe('abcdefghijklmnopqrstuvwxyz');
    expect(EN.filter((x) => /^[A-Z]$/.test(x))).toHaveLength(13);
    expect(EN.filter((x) => /^[a-z]$/.test(x))).toHaveLength(13);
    expect(EN.join('').toLowerCase()).not.toBe('abcdefghijklmnopqrstuvwxyz');
  });
  test('Urdu: the 36 plain letters, noon ghunna and do-chashmi he, once each; no hamza or madda form; one code point each', () => {
    expect(UR).toHaveLength(38);
    expect(new Set(UR).size).toBe(38);
    expect([...UR].sort()).toEqual([...PLAIN36, ...cp(0x06BA, 0x06BE)].sort());
    for (const x of NEVER) expect(UR).not.toContain(x);
    for (const x of UR) expect([...x.normalize('NFD')]).toHaveLength(1);
    expect(UR.join('')).not.toBe(PLAIN36.join(''));
  });
});

describe('both switches OFF: the battery as today', () => {
  test.each([...COACH, ...GAME])('%s: every switch OFF, and the sandbox of the day, are served byte for byte as before', async (name) => {
    for (const on of [ALL_OFF, EARLIER_ON]) {
      const got = await serve(name, { on });
      expect(JSON.stringify(got)).toBe(JSON.stringify(applySwitches(read(name), on)));
    }
  });
  test('the two switch names', () => {
    expect(LETTER_LISTS_KEY).toBe('sa_letter_lists_v1');
    expect(PLAIN_HAMZA_KEY).toBe('sa_letters_plain_hamza');
  });
});

describe('sa_letter_lists_v1 ON', () => {
  test.each(COACH)('%s: the new tasks in the old tasks\' place, in tasks and in both RDF lists', async (name) => {
    const before = applySwitches(read(name), EARLIER_ON);
    const b = await serve(name, { on: EARLIER_ON, letterLists: true });
    const ids = b.tasks.map((t) => t.id);
    expect(ids).not.toContain('en.letter_names5');
    expect(ids).not.toContain('ur.letter_names5');
    expect(ids.indexOf('ur.letter_names38')).toBe(before.tasks.findIndex((t) => t.id === 'ur.letter_names5'));
    expect(ids.indexOf('en.letter_names26')).toBe(before.tasks.findIndex((t) => t.id === 'en.letter_names5'));
    for (const k of ['rdf_auto', 'rdf_manual']) {
      expect(b[k]).toEqual(before[k].map((id) => ({ 'ur.letter_names5': 'ur.letter_names38', 'en.letter_names5': 'en.letter_names26' }[id] || id)));
    }
    expect(strings(b).filter((s) => /letter_names5/.test(s))).toEqual([]);
  });

  test('English: the 26 cards in order, each answered by itself; one at a time, timed, repeat from_start, list_version 1', async () => {
    const b = await serve('sa.coach.G3.A.ur.json', { on: EARLIER_ON, letterLists: true });
    const t = task(b, 'en.letter_names26');
    expect(t.items.map((x) => x.show)).toEqual(EN);
    expect(t.grid).toEqual(EN);
    expect(t.items.map((x) => x.target)).toEqual(EN);
    expect(t.items.map((x) => x.answer)).toEqual(EN);
    expect(t.items.map((x) => x.id)).toEqual(EN.map((_, k) => `en.letter_names26.${String(k + 1).padStart(2, '0')}`));
    expect(t).toMatchObject({ present: 'one_at_a_time', response: 'record', time_limit_s: 60, subtask: 'letter_name_identification', repeat: 'from_start', list_version: 1, lang: 'en' });
  });

  test('Urdu: the 38 cards in order, each answered by its name (the same names Jugnu uses)', async () => {
    const b = await serve('sa.coach.G3.A.ur.json', { on: EARLIER_ON, letterLists: true });
    const t = task(b, 'ur.letter_names38');
    const { UR_LETTER_NAMES } = require('../../bot/shared/services/child-test/sa/scripts');
    expect(t.items.map((x) => x.show)).toEqual(UR);
    expect(t.grid).toEqual(UR);
    expect(t.items.map((x) => x.answer)).toEqual(UR.map((x) => UR_LETTER_NAMES[x]));
    expect(t.items.every((x) => typeof x.answer === 'string' && x.answer.length > 0)).toBe(true);
    expect(t).toMatchObject({ direction: 'rtl', repeat: 'from_start', list_version: 1, lang: 'ur' });
  });

  test('the old task\'s words go with it: instruction, script, coach text, practice (its ids renamed), title', async () => {
    const before = applySwitches(read('sa.coach.G3.A.ur.json'), EARLIER_ON);
    const b = await serve('sa.coach.G3.A.ur.json', { on: EARLIER_ON, letterLists: true });
    for (const [from, to] of [['ur.letter_names5', 'ur.letter_names38'], ['en.letter_names5', 'en.letter_names26']]) {
      const old = task(before, from);
      const t = task(b, to);
      for (const k of ['instruction', 'script', 'coach_text', 'title', 'advance_after_s', 'stop', 'kind', 'family', 'w3']) expect(t[k]).toEqual(old[k]);
      expect(t.practice.map((p) => ({ ...p, id: p.id.replace(to, from) }))).toEqual(old.practice);
      expect(t.practice.every((p) => p.id.startsWith(`${to}.p`))).toBe(true);
    }
  });

  test('with every other switch ON (the ceiling, the counts, the letter pick) the new task carries no ceiling keys, and the runner takes the battery', async () => {
    for (const name of COACH) {
      const b = await serve(name, { on: EVERY_ON, letterLists: true });
      for (const id of ['en.letter_names26', 'ur.letter_names38']) {
        const t = task(b, id);
        expect(t).toBeDefined();
        expect(t).not.toHaveProperty('base_n');
        expect(t).not.toHaveProperty('ext_items');
        expect(t).not.toHaveProperty('ext_stop');
        expect(t).not.toHaveProperty('practice_r28');
        expect(t.items).toHaveLength(id === 'en.letter_names26' ? 26 : 38);
      }
      expect(core.validate(b)).toBe(true);
    }
  });

  test('a game battery (no letter-name task) is served as before', async () => {
    for (const name of GAME) {
      const got = await serve(name, { on: EARLIER_ON, letterLists: true });
      expect(JSON.stringify(got)).toBe(JSON.stringify(applySwitches(read(name), EARLIER_ON)));
    }
  });
});

describe('sa_letters_plain_hamza ON: plain waw and ye in the other Urdu letter activities', () => {
  test.each([...COACH, ...GAME])('%s: ur.letters has no waw- or ye-hamza; each changed item keeps distinct options and takes the plain letter\'s clip', async (name) => {
    const before = applySwitches(read(name), EARLIER_ON);
    const b = await serve(name, { on: EARLIER_ON, plainHamza: true });
    const old = task(before, 'ur.letters');
    const t = task(b, 'ur.letters');
    expect(t.hamza_plain).toBe(true);
    const donor = (x) => old.items.find((it) => it.target === x);
    old.items.forEach((it, k) => {
      const now = t.items[k];
      const swap = (x) => (x === WAW_HAMZA ? WAW : x === YE_HAMZA ? YE : x);
      expect(now.id).toBe(it.id);
      expect(now.options).toEqual(it.options.map(swap));
      expect(new Set(now.options).size).toBe(now.options.length);
      expect(now.target).toBe(swap(it.target));
      if (it.target === WAW_HAMZA || it.target === YE_HAMZA) {
        expect(now.prompt_audio).toBe(donor(now.target).prompt_audio);
        expect(now.say).toBe(donor(now.target).say);
      } else {
        expect(now).toEqual(it.options.some((o) => o === WAW_HAMZA || o === YE_HAMZA) ? { ...it, options: it.options.map(swap) } : it);
      }
    });
    expect(t.grid).toEqual(old.grid.map((x) => (x === WAW_HAMZA ? WAW : x === YE_HAMZA ? YE : x)));
    expect(strings(t).some((s) => s === WAW_HAMZA || s === YE_HAMZA)).toBe(false);
  });

  test.each(COACH)('%s: ur.letter_sounds_rec\'s card shows plain waw and ye; every English task is untouched', async (name) => {
    for (const on of [EARLIER_ON, EVERY_ON]) {
      const before = applySwitches(read(name), on);
      const b = await serve(name, { on, plainHamza: true });
      const t = task(b, 'ur.letter_sounds_rec');
      expect(t.hamza_plain).toBe(true);
      expect(t.grid).toEqual(task(before, 'ur.letter_sounds_rec').grid.map((x) => (x === WAW_HAMZA ? WAW : x === YE_HAMZA ? YE : x)));
      for (const x of b.tasks.filter((y) => !/^ur\./.test(y.id))) expect(x).toEqual(task(before, x.id));
    }
  });

  // The letter-name task (the first part of RDF auto and RDF manual): the content owner's 8 Dec ask. Its cards 31 and 32
  // are waw-hamza and ye-hamza in the extension (ext_items), which the route serves in the list only with sa_r28_ceiling
  // ON (as on staging and production); with it OFF the task is today's five letters, which hold neither.
  const LN = 'ur.letter_names5';
  const SERVES_LN = [...COACH, ...GAME].filter((n) => task(read(n), LN));
  const cardsOf = (t) => (t.items || []).concat(t.ext_items || []);
  test('every battery file that holds ur.letter_names5 is a coach battery; its cards 31 and 32 are waw-hamza and ye-hamza', () => {
    expect(SERVES_LN.sort()).toEqual([...COACH].sort());
    for (const n of SERVES_LN) {
      const c = cardsOf(task(read(n), LN));
      expect([c[30].show, c[31].show]).toEqual([WAW_HAMZA, YE_HAMZA]);
    }
  });
  test.each(COACH)('%s: sa_r28_ceiling OFF: the five letters served hold no hamza form, so the task is served as it is, unmarked', async (name) => {
    const before = task(applySwitches(read(name), EARLIER_ON), LN);
    const t = task(await serve(name, { on: EARLIER_ON, plainHamza: true }), LN);
    expect(before.items).toHaveLength(5);
    expect(t).toEqual(before);
  });
  test.each(COACH)('%s: ur.letter_names5 shows plain waw and ye at cards 31 and 32, with the plain letter\'s name, marked hamza_plain', async (name) => {
    for (const on of [EVERY_ON, { ...EARLIER_ON, r28Ceiling: true }]) {
      const before = task(applySwitches(read(name), on), LN);
      expect(cardsOf(before).length).toBeGreaterThan(32);
      const t = task(await serve(name, { on, plainHamza: true }), LN);
      expect(t.hamza_plain).toBe(true);
      const was = cardsOf(before);
      const now = cardsOf(t);
      expect(now.map((it) => it.id)).toEqual(was.map((it) => it.id));
      // the plain letter's own name, as this task already gives it for its other waw / ye cards
      const nameOf = (x) => was.find((it) => it.target === x).answer;
      expect(nameOf(WAW)).toBe('\u0648\u0627\u0624');
      expect(nameOf(YE)).toBe('\u0686\u06BE\u0648\u0679\u06CC \u06CC\u06D2');
      expect([now[30].show, now[30].target, now[30].answer]).toEqual([WAW, WAW, nameOf(WAW)]);
      expect([now[31].show, now[31].target, now[31].answer]).toEqual([YE, YE, nameOf(YE)]);
      // every other card exactly as before
      now.forEach((it, k) => { if (k !== 30 && k !== 31) expect(it).toEqual(was[k]); });
      if (Array.isArray(before.grid)) expect(t.grid).toEqual(before.grid.map((x) => (x === WAW_HAMZA ? WAW : x === YE_HAMZA ? YE : x)));
      expect(strings(t).some((s) => s === WAW_HAMZA || s === YE_HAMZA)).toBe(false);
      // nothing else about the task changes: same keys, same practice, timing and words
      const rest = (x) => { const { items: _i, ext_items: _e, grid: _g, hamza_plain: _h, ...r } = x; return r; };
      expect(rest(t)).toEqual(rest(before));
    }
  });
  test.each(COACH)('%s: with sa_letters_plain_hamza OFF, ur.letter_names5 (and the whole battery) is served exactly as today', async (name) => {
    for (const on of [ALL_OFF, EARLIER_ON, EVERY_ON]) {
      const b = await serve(name, { on, plainHamza: false });
      expect(JSON.stringify(b)).toBe(JSON.stringify(applySwitches(read(name), on)));
      // the five-letter task is served only with sa_rdf_w3_forms on (every switch OFF serves no letter-name task)
      if (on !== ALL_OFF) expect(task(b, LN)).toBeDefined();
      if (task(b, LN)) expect(task(b, LN)).not.toHaveProperty('hamza_plain');
    }
  });
  test('the RDF lists still start with ur.letter_names5, now plain; the served battery still runs', async () => {
    const b = await serve('sa.coach.G3.A.ur.json', { on: EVERY_ON, plainHamza: true });
    for (const k of ['rdf_auto', 'rdf_manual']) if (Array.isArray(b[k])) expect(b[k][0]).toBe(LN);
    expect(core.validate(b)).toBe(true);
  });

  test('every clip the plain items name is on disk in each voice set the route can serve', async () => {
    const b = await serve('sa.coach.G3.A.ur.json', { on: EARLIER_ON, plainHamza: true });
    const was = new Set(task(read('sa.coach.G3.A.ur.json'), 'ur.letters').items.filter((it) => it.target === WAW_HAMZA || it.target === YE_HAMZA).map((it) => it.id));
    const changed = task(b, 'ur.letters').items.filter((it) => was.has(it.id));
    expect(changed.map((it) => it.target).sort()).toEqual([WAW, YE].sort());
    const keys = changed.map((it) => it.prompt_audio);
    for (const k of keys) for (const v of ['v1', 'v2', 'v4']) expect(fs.existsSync(path.join(SA, k.replace(/^sa\/v1\//, `${v}/`)))).toBe(true);
  });

  test('both switches ON: the new Urdu list (already plain) and the plain activities together; still runnable', async () => {
    const b = await serve('sa.coach.G4.A.ur.json', { on: EARLIER_ON, letterLists: true, plainHamza: true });
    expect(task(b, 'ur.letter_names38').items.map((x) => x.show)).toEqual(UR);
    expect(task(b, 'ur.letters').hamza_plain).toBe(true);
    expect(core.validate(b)).toBe(true);
  });
});

// ------------------------------------------------------------------------------------------------- the runner
const pad = (n) => String(n).padStart(2, '0');
function letters(id, shows, extra = {}) {
  return { id, w3: true, kind: 'grid', subtask: 'letter_name_identification', lang: 'en', response: 'record', present: 'one_at_a_time',
    time_limit_s: 60, advance_after_s: 3, stop: {}, grid: shows, items: shows.map((s, k) => ({ id: `${id}.${pad(k + 1)}`, show: s, target: s, answer: s })), ...extra };
}
function runner(t, opts = {}) {
  let clock = 0;
  const events = [];
  const r = core.createRunner({ battery: { battery_id: 'b', tasks: [t] }, now: () => clock, mic: () => 'ok', onEvent: (e) => events.push(e), ...opts });
  r.start(); r.instructionDone(); r.begin();
  return { r, events, step: (ms) => { clock += ms; } };
}

describe('the runner: every letter once, then again from the first while time is left', () => {
  test('three letters tapped through in 9 s: the fourth card is the first letter again (pass 2); time up ends it, finished', () => {
    const { r, step } = runner(letters('en.letter_names26', ['a', 'b', 'c'], { repeat: 'from_start', list_version: 1 }), { incomplete: true });
    r.log('record_start', { task_id: 'en.letter_names26' });
    for (let k = 0; k < 3; k += 1) { step(3000); r.nextCell('tap'); }
    expect(r.view().phase).toBe('running');
    expect(r.view().cell).toBe('a');
    expect(r.view().cell_index).toBe(0);
    step(2000); r.nextCell('tap');
    expect(r.view().cell).toBe('b');
    step(49000); r.tick();
    const res = r.view().result;
    expect(res.stop_reason).toBe('time_up');
    expect(res.cells.map((c) => [c.i, c.pass || 1])).toEqual([[0, 1], [1, 1], [2, 1], [0, 2], [1, 2]]);
    expect(res.cells.slice(0, 3).every((c) => !('pass' in c))).toBe(true);
    expect(res.first_pass_ms).toBe(9000);
    expect(res.repeat_cells).toBe(2);
    expect(res.rec_start_ms).toBe(0);
    expect(res.last_item_index).toBe(2);
    expect(res.list_version).toBe(1);
    expect(res.time_used_ms).toBe(60000);
    expect(r.results()).toHaveLength(1);
  });

  test('the list not finished in the minute: no repeat, no first_pass_ms', () => {
    const { r, step } = runner(letters('en.letter_names26', ['a', 'b', 'c', 'd'], { repeat: 'from_start' }));
    step(20000); r.nextCell('tap');
    step(20000); r.nextCell('tap');
    step(20000); r.tick();
    const res = r.view().result;
    expect(res.stop_reason).toBe('time_up');
    expect(res.cells.map((c) => c.i)).toEqual([0, 1, 2]);
    expect(res.first_pass_ms).toBeNull();
    expect(res.repeat_cells).toBe(0);
  });

  test('the last letter left after the minute is up: complete, never a repeat', () => {
    const { r, step } = runner(letters('en.letter_names26', ['a', 'b'], { repeat: 'from_start' }));
    step(30000); r.nextCell('tap');
    step(31000); r.nextCell('tap');
    expect(r.view().result.stop_reason).toBe('complete');
    expect(r.view().result.repeat_cells).toBe(0);
  });

  test('Back in the repeat pass undoes that pass\'s card only; never back across into the first pass', () => {
    const { r, step } = runner(letters('en.letter_names26', ['a', 'b', 'c'], { repeat: 'from_start' }), { back_button: true });
    for (let k = 0; k < 3; k += 1) { step(1000); r.nextCell('tap'); }
    expect(r.back('child')).toBe(false);
    step(1000); r.nextCell('tap');
    expect(r.back('child')).toBe(true);
    expect(r.view().cell).toBe('a');
    step(60000); r.tick();
    const res = r.view().result;
    expect(res.cells.map((c) => [c.i, c.pass || 1])).toEqual([[0, 1], [1, 1], [2, 1], [0, 2]]);
    expect(res.last_item_index).toBe(2);
  });

  test('a task without repeat (today\'s letter names) ends complete at its last card, its result keys as before', () => {
    const { r, step } = runner(letters('en.letter_names5', ['a', 'b', 'c']));
    for (let k = 0; k < 3; k += 1) { step(3000); r.nextCell('tap'); }
    const res = r.view().result;
    expect(res.stop_reason).toBe('complete');
    for (const k of ['first_pass_ms', 'repeat_cells', 'rec_start_ms', 'list_version', 'hamza_plain']) expect(res).not.toHaveProperty(k);
    expect(res.cells.every((c) => !('pass' in c))).toBe(true);
  });

  test('a task marked hamza_plain records it on its result; an unmarked one does not', () => {
    const tap = (mark) => ({ id: 'ur.letters', kind: 'grid', subtask: 'letter_name_identification', lang: 'ur', response: 'tap', time_limit_s: 60, stop: {},
      items: [{ id: 'ur.letters.001', target: WAW, options: [WAW, YE] }], ...(mark ? { hamza_plain: true } : {}) });
    for (const mark of [true, false]) {
      const { r } = runner(tap(mark));
      r.answer(WAW);
      const res = r.results().find((x) => x.task_id === 'ur.letters');
      if (mark) expect(res.hamza_plain).toBe(true); else expect(res).not.toHaveProperty('hamza_plain');
    }
  });
});
