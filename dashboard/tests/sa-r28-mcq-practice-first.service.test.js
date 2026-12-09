'use strict';
/**
 * sa_r28_mcq_practice_first (app_settings, OFF by default, fail-closed): the story questions' practice example comes
 * BEFORE the story, as "how to answer", not after it.
 *
 * Today (OFF) the spoken story questions (round 28, <lang>.story_mcq_w3) open with a practice item that carries its own
 * one-line story («سلیم کو سکول جاتے ہوئے ایک کالا بٹوا ملا۔» / "Mary had a little lamb…") and its own question. It plays
 * right after the child has read the story, so the first question the child hears is about a story they never read.
 * The content owner chose option B: the example moves in front of the story. ON, the RDF auto and RDF manual order is
 *
 *   1. <lang>.story_howto_w3   the example: Jugnu says how it works, then the questions' own practice item (its one-liner,
 *                              its question, its four answers) exactly as before; nothing is scored or synced
 *   2. <lang>.story_w3         the story, as before (its 60 s, its fluency)
 *   3. <lang>.story_mcq_w3     the scored questions about that story, with no practice
 *
 * so nothing with its own story follows the story. Blocks B1-B5, the whole battery and the game forms are untouched.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const core = require('../sa/sa-core');
const { SWITCHES, applySwitches } = require('../routes/sa-battery-switches');
const { createSaEngineRouter } = require('../routes/sa-engine.routes');

let JSDOM = null;
try { ({ JSDOM } = require('jsdom')); } catch (_) {
  try { ({ JSDOM } = require(path.join(__dirname, '../../portal/node_modules/jsdom'))); } catch (__) { /* not installed here */ }
}
const maybe = JSDOM ? describe : describe.skip;

const BATTERIES = path.join(__dirname, '..', '..', 'bot', 'shared', 'data', 'child-test', 'sa');
const DASH = path.join(__dirname, '..');
const COACH = [1, 2, 3, 4, 5].flatMap((g) => ['ur', 'en'].map((l) => `sa.coach.G${g}.A.${l}.json`));
const GAME = fs.readdirSync(BATTERIES).filter((n) => /^sa\.game\..*\.json$/.test(n)).sort();
const read = (name) => JSON.parse(fs.readFileSync(path.join(BATTERIES, name), 'utf8'));
const LISTS = ['rdf_auto', 'rdf_manual'];
const LANGS = ['ur', 'en'];
const KEY = 'r28McqPracticeFirst';
const names = Object.keys(SWITCHES).filter((k) => k !== KEY);
/** Every other switch ON (sandbox and staging run all of round 28's content), and the round-28 MCQ alone (production). */
const BASES = {
  every_on: Object.fromEntries(names.map((k) => [k, true])),
  mcq_only: { ...Object.fromEntries(names.map((k) => [k, !/^r28/.test(k)])), r28Mcq: true },
};
const on = (base) => ({ ...base, [KEY]: true });
const off = (base) => ({ ...base, [KEY]: false });
const task = (b, id) => b.tasks.find((t) => t.id === id);
const ids = (b, list) => (list === 'tasks' ? b.tasks.map((t) => t.id) : b[list]);
/** A practice item that brings its own story (the one-liner the child hears before its question). */
const ownStory = (p) => !!(p && p.passage);
const sha1Key = (lang, text) => `sa/v5/${lang}/${crypto.createHash('sha1').update(`${lang}|${text}`).digest('hex').slice(0, 12)}.mp3`;
const pf = () => require('../routes/sa-r28-practice-first');

/** The route as a phone reads it, every switch as `sw` says (the new one by its own reader). */
async function serve(name, sw) {
  const readers = Object.fromEntries([...names, KEY].map((k) => [k, () => sw[k] === true]));
  const app = express();
  app.use(createSaEngineRouter({ on: () => true, switchHold: () => false, voiceV2: () => false, voiceTashdeed: () => false, voiceV4: () => false,
    letterLists: () => false, plainHamza: () => false, ...readers, env: {} }));
  const srv = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  try { return await (await fetch(`http://127.0.0.1:${srv.address().port}/sa/batteries/${name}`)).json(); } finally { srv.close(); }
}

describe('sa_r28_mcq_practice_first: the switch', () => {
  test('the switch is app_settings sa_r28_mcq_practice_first, read per request with the round-28 switches', async () => {
    expect(SWITCHES[KEY]).toBe('sa_r28_mcq_practice_first');
    const served = await serve('sa.coach.G3.A.ur.json', on(BASES.every_on));
    expect(served.rdf_auto.indexOf('ur.story_howto_w3')).toBeGreaterThanOrEqual(0);
    const plain = await serve('sa.coach.G3.A.ur.json', off(BASES.every_on));
    expect(plain.tasks.some((t) => /howto/.test(t.id))).toBe(false);
  });

  test('fails closed: absent, false, null, 1 or "true" serve exactly what OFF serves, byte for byte', () => {
    for (const name of COACH) {
      for (const base of Object.values(BASES)) {
        const want = JSON.stringify(applySwitches(read(name), off(base)));
        for (const v of [undefined, false, null, 1, 'true']) {
          expect([name, v, JSON.stringify(applySwitches(read(name), { ...base, [KEY]: v }))]).toEqual([name, v, want]);
        }
      }
    }
  });
});

describe('sa_r28_mcq_practice_first OFF: the order is unchanged', () => {
  test('OFF: every coach form runs the story, then its questions; the practice example (its own one-line story) is still on the questions', () => {
    for (const name of COACH) {
      for (const base of Object.values(BASES)) {
        const b = applySwitches(read(name), off(base));
        for (const lang of LANGS) {
          for (const list of [...LISTS, 'tasks']) {
            const o = ids(b, list);
            const s = o.indexOf(`${lang}.story_w3`);
            expect([name, list, s >= 0, o[s + 1]]).toEqual([name, list, true, `${lang}.story_mcq_w3`]);
            expect(o.some((id) => /howto/.test(id))).toBe(false);
          }
          expect([name, task(b, `${lang}.story_mcq_w3`).practice.filter(ownStory).length]).toEqual([name, 1]);
        }
      }
    }
  });

  test('ON adds the example and moves the practice, nothing else: ON less the example, with the practice back on the questions, is OFF', () => {
    for (const name of COACH) {
      for (const base of Object.values(BASES)) {
        const before = applySwitches(read(name), off(base));
        const after = applySwitches(read(name), on(base));
        const back = { ...after, tasks: after.tasks.filter((t) => !t.howto).map((t) => (/\.story_mcq_w3$/.test(t.id) ? { ...t, practice: task(before, t.id).practice } : t)) };
        for (const list of LISTS) back[list] = after[list].filter((id) => !/howto/.test(id));
        expect([name, back]).toEqual([name, before]);
      }
    }
  });
});

describe('sa_r28_mcq_practice_first ON: the example comes first', () => {
  test('ON: in every coach form RDF auto, RDF manual (and tasks) run the example, then the story, then its questions, Urdu and English', () => {
    for (const name of COACH) {
      for (const base of Object.values(BASES)) {
        const b = applySwitches(read(name), on(base));
        for (const lang of LANGS) {
          for (const list of [...LISTS, 'tasks']) {
            const o = ids(b, list);
            const h = o.indexOf(`${lang}.story_howto_w3`);
            expect([name, list, h >= 0, o[h + 1], o[h + 2]]).toEqual([name, list, true, `${lang}.story_w3`, `${lang}.story_mcq_w3`]);
          }
        }
      }
    }
  });

  test('ON: no comprehension practice brings its own story after the story: nothing from the story to its questions carries one', () => {
    for (const name of COACH) {
      for (const base of Object.values(BASES)) {
        const b = applySwitches(read(name), on(base));
        for (const list of [...LISTS, 'tasks']) {
          const o = ids(b, list);
          for (const q of b.tasks.filter((t) => t.kind === 'mcq' && !t.howto && t.depends_on && o.includes(t.id))) {
            const from = o.indexOf(q.depends_on.task);
            const to = o.indexOf(q.id);
            expect([name, list, q.id, from >= 0 && from < to]).toEqual([name, list, q.id, true]);
            const after = o.slice(from, to + 1).map((id) => task(b, id));
            expect([name, list, q.id, after.filter((t) => (t.practice || []).some(ownStory)).map((t) => t.id)]).toEqual([name, list, q.id, []]);
          }
        }
      }
    }
  });

  test('ON: the example is the questions\' own practice item, unchanged; the questions keep their script, items and gate, with no practice', () => {
    for (const name of COACH) {
      const before = applySwitches(read(name), off(BASES.every_on));
      const b = applySwitches(read(name), on(BASES.every_on));
      for (const lang of LANGS) {
        const h = task(b, `${lang}.story_howto_w3`);
        const q0 = task(before, `${lang}.story_mcq_w3`);
        const q = task(b, `${lang}.story_mcq_w3`);
        expect([name, h.howto, h.kind, h.response, h.items, h.practice]).toEqual([name, true, 'mcq', 'tap', [], q0.practice]);
        expect(h.before).toBe(`${lang}.story_w3`);
        expect([name, q.practice]).toEqual([name, []]);
        const { practice: _a, ...restNow } = q;
        const { practice: _b, ...restThen } = q0;
        expect([name, restNow]).toEqual([name, restThen]);
      }
    }
  });

  test('ON: blocks B1-B5, the whole battery and the game forms are untouched', () => {
    for (const name of COACH) {
      const before = applySwitches(read(name), off(BASES.every_on));
      const b = applySwitches(read(name), on(BASES.every_on));
      expect([name, b.blocks, b.full, b.rdf]).toEqual([name, before.blocks, before.full, before.rdf]);
    }
    for (const name of GAME) {
      for (const base of Object.values(BASES)) {
        expect([name, JSON.stringify(applySwitches(read(name), on(base)))]).toEqual([name, JSON.stringify(applySwitches(read(name), off(base)))]);
      }
    }
  });

  test('ON: the example\'s lines, in the battery\'s language: how to answer before it, the lead into the story after it; gender-neutral Urdu, never "test", each clip keyed by its words under sa/v5 and on disk', () => {
    const { LINES } = pf();
    expect(Object.keys(LINES).sort()).toEqual(['en', 'ur']);
    const GENDERED = /(گا\/گی|گے\/گی|تا\/تی|تے\/تی|سکتے ہیں|سکتی ہیں|رہے ہوں گے|رہی ہوں گی|سوچ رہی|سوچ رہے|کرو گی|کرو گے)/u;
    for (const lang of LANGS) {
      for (const k of ['intro', 'after']) {
        const l = LINES[lang][k];
        expect([lang, k, l.audio]).toEqual([lang, k, sha1Key(lang, l.text)]);
        expect(fs.existsSync(path.join(DASH, l.audio))).toBe(true);
        expect(/\btests?\b|ٹیسٹ|امتحان/iu.test(l.text)).toBe(false);
        if (lang === 'ur') expect(GENDERED.test(l.text)).toBe(false);
      }
    }
    expect(LINES.en.intro.text).toMatch(/^First, let us see how to answer a question\./);
    expect(LINES.en.after.text).toMatch(/story\.$/);
    expect(LINES.ur.intro.text).toMatch(/^پہلے دیکھتے ہیں کہ سوال کا جواب کیسے دینا ہے۔/u);
    expect(LINES.ur.after.text).toMatch(/کہانی/u);
    for (const name of COACH) {
      const b = applySwitches(read(name), on(BASES.every_on));
      for (const lang of LANGS) {
        const h = task(b, `${lang}.story_howto_w3`);
        expect([name, h.script.intro, h.script.after, h.instruction]).toEqual([name, LINES[b.lang].intro, LINES[b.lang].after, LINES[b.lang].intro]);
        expect(h.coach_text && typeof h.coach_text.text === 'string' && h.coach_text.text.length > 0).toBe(true);
      }
    }
  });
});

// ------------------------------------------------------------------------------------------------------------------
// The runner (sa-core): the example task
// ------------------------------------------------------------------------------------------------------------------
const P1 = { id: 'ur.story_mcq_w3.p1', role: 'practice', passage: { text: 'p story', audio: 'sa/v5/ur/syn_pp.mp3' },
  prompt: { text: 'p q', audio: 'sa/v5/ur/syn_pq.mp3' }, options: ['a', 'b', 'c', 'd'],
  option_audio: [1, 2, 3, 4].map((k) => `sa/v5/ur/syn_po${k}.mp3`), target_index: 1 };
const HOWTO = { id: 'ur.story_howto_w3', howto: true, before: 'ur.story_w3', kind: 'mcq', response: 'tap', subtask: 'reading_comprehension',
  lang: 'ur', replay_at_s: 10, next_at_s: 15, item_timeout_s: null, stop: {}, items: [], practice: [P1],
  script: { intro: { text: 'how intro' }, after: { text: 'how after' } } };
const STORY = { id: 'ur.story_w3', kind: 'passage', response: 'record', subtask: 'oral_reading_fluency', time_limit_s: 60, passage: { text: 'w1 w2' },
  items: Array.from({ length: 30 }, (_, i) => ({ id: `w${i + 1}`, target: `w${i + 1}`, line: i < 10 ? 1 : 2 })),
  depends_on: { task: 'ur.words4', skip_if_stop: 'early_stop_first_line' } };
const QS = [1, 2].map((n) => ({ id: `ur.story_w3.q${n}`, prompt: { text: `q${n}` }, options: ['a', 'b', 'c', 'd'], target_index: 0 }));
const MCQ = { id: 'ur.story_mcq_w3', kind: 'mcq', response: 'tap', subtask: 'reading_comprehension', lang: 'ur', replay_at_s: 10, next_at_s: 15,
  stop: {}, items: QS, practice: [], depends_on: { task: 'ur.story_w3', upto_item: 'last_word_tap' } };
const runnerOn = (tasks, opts) => {
  const events = [];
  const r = core.createRunner({ battery: { battery_id: 'b', tasks, ui: { r28_mcq: true } }, now: () => 0, onEvent: (e) => events.push(e), mic: () => 'ok', ...(opts || {}) });
  return { r, events };
};

describe('sa_r28_mcq_practice_first: the runner', () => {
  test('the example validates with no scored items; a plain tap task with no items is still refused', () => {
    expect(core.validate({ tasks: [HOWTO, STORY, MCQ] })).toBe(true);
    expect(() => core.validate({ tasks: [{ ...HOWTO, howto: false }] })).toThrow(/tap task with no items/);
    expect(() => core.validate({ tasks: [{ ...HOWTO, practice: [] }] })).toThrow(/tap task with no items/);
  });

  test('the example runs instruction → practice → its end, never Ready or running; its result is howto, scored on nothing', () => {
    const { r, events } = runnerOn([HOWTO, STORY, MCQ]);
    r.start();
    expect([r.view().phase, r.view().task.id]).toEqual(['instruction', 'ur.story_howto_w3']);
    r.instructionDone();
    expect([r.view().phase, r.view().practice.id]).toEqual(['practice', 'ur.story_mcq_w3.p1']);
    expect(r.practiceAnswer(1).ok).toBe(true);
    expect(r.view().phase).toBe('ready'); // the engine's own rule after the last practice item; the screens begin it at once
    r.begin();
    const v = r.view();
    expect([v.phase, v.task.id]).toEqual(['task_end', 'ur.story_howto_w3']);
    expect(v.result).toMatchObject({ task_id: 'ur.story_howto_w3', howto: true, scored_on: 'none', correct: null, incorrect: null, attempted: 0, stop_reason: 'complete' });
    expect(events.filter((e) => e.type === 'task_start')).toEqual([]);
    expect(events.filter((e) => e.type === 'practice_answer').map((e) => [e.task_id, e.item_id])).toEqual([['ur.story_howto_w3', 'ur.story_mcq_w3.p1']]);
    r.next();
    expect([r.view().phase, r.view().task.id]).toEqual(['instruction', 'ur.story_w3']);
  });

  test('the example is skipped, silently, when its story would not run: the words part stopped on its first line, or no microphone', () => {
    const resume = { task_index: 0, seq: 0, results: [{ task_id: 'ur.words4', stop_reason: 'early_stop_first_line' }] };
    const a = runnerOn([HOWTO, STORY, MCQ], { resume });
    a.r.start();
    expect([a.r.view().phase, a.r.view().result && a.r.view().result.stop_reason, a.r.view().result && a.r.view().result.howto]).toEqual(['task_end', 'skipped_no_story', true]);
    a.r.next();
    expect([a.r.view().phase, a.r.view().result.task_id, a.r.view().result.stop_reason]).toEqual(['task_end', 'ur.story_w3', 'skipped_no_first_line']);
    const b = runnerOn([HOWTO, STORY, MCQ], { mic: () => 'no' });
    b.r.start();
    expect([b.r.view().phase, b.r.view().result.stop_reason]).toEqual(['task_end', 'skipped_no_story']);
    // a list that runs the example without its story right after it: no example
    const c = runnerOn([HOWTO, MCQ]);
    c.r.start();
    expect([c.r.view().phase, c.r.view().result.stop_reason]).toEqual(['task_end', 'skipped_no_story']);
    // the story runs (an unknown mic gets its check at the story): the example runs
    const d = runnerOn([HOWTO, STORY, MCQ], { mic: () => 'unknown', mic_check: true });
    d.r.start();
    expect(d.r.view().phase).toBe('instruction');
  });

  test('a section skip (the move-on when a part is not finished) marks the example\'s result howto too', () => {
    const WORDS = { id: 'ur.words4', response: 'tap', subtask: 'familiar_words', time_limit_s: 60, stop: {},
      items: [1, 2, 3].map((n) => ({ id: `ur.words4.${n}`, options: ['x', 'y'], target: 'x' })) };
    let t = 0;
    const events = [];
    const r = core.createRunner({ battery: { battery_id: 'b', tasks: [WORDS, HOWTO, STORY, MCQ] }, now: () => t, onEvent: (e) => events.push(e), mic: () => 'ok', incomplete: true });
    r.start(); r.instructionDone(); r.begin(); r.answer('x');
    t += 61000; r.tick();
    const skipped = events.filter((e) => e.type === 'task_end' && e.task_id === 'ur.story_howto_w3');
    expect(skipped.map((e) => [e.value.stop_reason, e.value.howto])).toEqual([['skipped_incomplete', true]]);
  });
});

/** A scripted child through a served battery's RDF list: every answer right, every story read and "done". */
function walk(served, block) {
  let t = 0;
  const now = () => (t += 250);
  const events = [];
  const picked = { ...served, tasks: served[block].map((id) => task(served, id)).filter(Boolean) };
  const w3 = picked.ui || {};
  const r = core.createRunner({
    battery: picked, now, onEvent: (e) => events.push(e), audio_check: false, warmup: false, mic: () => 'ok', oral_practice: false, keypad_warmup: false,
    one_at_a_time: w3.one_at_a_time === true, cell_next_only: w3.cell_next_only === true, skip_last_word: w3.auto_no_last_word === true,
    manual: block === 'rdf_manual',
  });
  r.start();
  for (let guard = 0; guard < 3000 && r.view().phase !== 'battery_end'; guard += 1) {
    const v = r.view();
    if (v.phase === 'instruction') { r.instructionDone(); continue; }
    if (v.phase === 'practice') {
      if (v.practice.role === 'example' && r.practiceModelled()) continue;
      r.practiceAnswer(v.practice.target_index != null ? v.practice.target_index : v.practice.target); continue;
    }
    if (v.phase === 'ready') { r.begin(); continue; }
    if (v.phase === 'running') {
      if (v.task.mode === 'record') {
        r.log('record_start', { task_id: v.task.id });
        if (v.cell != null) { r.voice(); r.nextCell('tap'); } else { r.voice(); r.done(); }
        continue;
      }
      if (v.task.mode === 'oral') { r.promptDone(); r.answer('spoken'); continue; }
      if (r.promptDone) r.promptDone();
      r.answer(v.item.target_index != null ? v.item.target_index : v.item.target);
      continue;
    }
    if (v.phase === 'last_word') { r.lastWord(20); continue; }
    if (v.phase === 'task_end') { r.next(); continue; }
    if (v.phase === 'mic_check') { r.micChecked(true, 0.5); continue; }
    throw new Error(`walk stuck in ${v.phase}`);
  }
  return events;
}
const at = (events, type, id) => events.findIndex((e) => e.type === type && e.task_id === id);
const practiceTaps = (events, lang) => events.map((e, i) => [e, i]).filter(([e]) => e.type === 'practice_answer' && e.item_id === `${lang}.story_mcq_w3.p1`).map(([, i]) => i);

describe('sa_r28_mcq_practice_first: a scripted child through the served G3 forms', () => {
  for (const name of ['sa.coach.G3.A.ur.json', 'sa.coach.G3.A.en.json']) {
    for (const block of LISTS) {
      test(`ON (${name}, ${block}): example, story, questions in both subjects; the example's taps come before the story starts, none between the story and its questions`, () => {
        const events = walk(applySwitches(read(name), on(BASES.every_on)), block);
        for (const lang of LANGS) {
          const howEnd = at(events, 'task_end', `${lang}.story_howto_w3`);
          const storyIntro = at(events, 'task_intro', `${lang}.story_w3`);
          const storyStart = at(events, 'task_start', `${lang}.story_w3`);
          const mcqEnd = at(events, 'task_end', `${lang}.story_mcq_w3`);
          expect([lang, howEnd >= 0, howEnd < storyIntro, storyIntro < storyStart, storyStart < mcqEnd]).toEqual([lang, true, true, true, true]);
          const taps = practiceTaps(events, lang);
          expect([lang, taps.length > 0, taps.every((i) => i < storyStart), taps.filter((i) => i > storyStart && i < mcqEnd)]).toEqual([lang, true, true, []]);
        }
      });
    }
  }

  test('OFF (sa.coach.G3.A.ur.json, rdf_auto): today\'s order, the example\'s one-line story after the story', () => {
    const events = walk(applySwitches(read('sa.coach.G3.A.ur.json'), off(BASES.every_on)), 'rdf_auto');
    for (const lang of LANGS) {
      const storyEnd = at(events, 'task_end', `${lang}.story_w3`);
      const taps = practiceTaps(events, lang);
      expect([lang, at(events, 'task_intro', `${lang}.story_howto_w3`), taps.length > 0, taps.every((i) => i > storyEnd)]).toEqual([lang, -1, true, true]);
    }
  });
});

// ------------------------------------------------------------------------------------------------------------------
// The engine and the screens (jsdom): no Ready screen for the example, its result never stored for the server
// ------------------------------------------------------------------------------------------------------------------
maybe('sa_r28_mcq_practice_first: the engine and the screens', () => {
  let dom;
  const keep = {};
  const live = [];
  beforeEach(() => {
    dom = new JSDOM('<!doctype html><main id="m"></main>', { url: 'https://portal.test/sa/run.html', pretendToBeVisual: true });
    for (const k of ['window', 'document', 'location', 'navigator', 'HTMLElement', 'Node', 'requestAnimationFrame', 'cancelAnimationFrame', 'MutationObserver']) {
      keep[k] = global[k];
      global[k] = k === 'window' ? dom.window : dom.window[k];
    }
    jest.resetModules();
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask'] });
  });
  afterEach(() => {
    live.splice(0).forEach((e) => { try { e.destroy(); } catch (_) { /* gone */ } });
    jest.useRealTimers();
    for (const k of Object.keys(keep)) global[k] = keep[k];
    dom.window.close();
  });
  const textOf = (x) => (x == null ? '' : typeof x === 'string' ? x : x.text != null ? x.text : (x.en || x.ur || ''));

  for (const block of LISTS) {
    test(`ON (${block}): after the example's practice the screens go straight to its end (no Ready screen), say its lead into the story, then the story; the example's result is never stored for the server`, async () => {
      const storeMod = require('../sa/sa-store');
      const { start } = require('../sa/sa-engine');
      const served = applySwitches(read('sa.coach.G3.A.ur.json'), on(BASES.every_on));
      const b = { ...served, tasks: ['ur.story_howto_w3', 'ur.story_w3', 'ur.story_mcq_w3'].map((id) => task(served, id)) };
      for (const k of ['rdf_auto', 'rdf_manual', 'rdf_variants', 'full', 'blocks', 'rdf']) delete b[k];
      let t = 0;
      const said = [];
      const phases = [];
      const s = await storeMod.open({ idb: null });
      const deps = {
        core: require('../sa/sa-core'), ui: require('../sa/sa-ui'), store: { open: () => Promise.resolve(s) },
        voice: { create: () => ({ speak: (x, a) => { said.push(textOf(x) || a); return Promise.resolve(); }, stop() {}, setMuted() {} }) },
        now: () => t, micState: () => 'ok', win: dom.window,
      };
      const e = await start({ mount: document.getElementById('m'), battery: b, mode: 'proctored', lang: 'ur', session_id: `pf-${block}`,
        audio_check: false, warmup: false, oral_practice: false, keypad_warmup: false, manual: block === 'rdf_manual', handover: false,
        onState: (v) => phases.push([v.phase, v.task && v.task.id]) }, deps);
      live.push(e);
      const clock = async (ms) => { t += ms; if (e.view && e.view.render) e.view.render(); await jest.advanceTimersByTimeAsync(ms); };
      const watch = new dom.window.MutationObserver(() => {
        const m = document.getElementById('m');
        const ph = m.getAttribute('data-phase');
        const v = e.runner.view();
        if (ph) phases.push([ph, v.task && v.task.id]);
      });
      watch.observe(document.getElementById('m'), { attributes: true, attributeFilter: ['data-phase'] });
      e.runner.start(); await clock(50);
      expect([e.runner.view().phase, e.runner.view().task.id]).toEqual(['instruction', 'ur.story_howto_w3']);
      e.runner.instructionDone(); await clock(50);
      expect(e.runner.view().phase).toBe('practice');
      e.runner.practiceAnswer(e.runner.view().practice.target_index); await clock(50);
      expect([e.runner.view().phase, e.runner.view().task.id]).toEqual(['task_end', 'ur.story_howto_w3']);
      await clock(3000);
      expect([e.runner.view().phase, e.runner.view().task.id]).toEqual(['instruction', 'ur.story_w3']);
      watch.disconnect();
      expect(phases.filter(([ph, id]) => id === 'ur.story_howto_w3' && (ph === 'ready' || ph === 'running'))).toEqual([]);
      expect(said).toContain(pf().LINES.ur.after.text);
      await clock(500);
      const stored = (await s.results(`pf-${block}`)).map((r) => r.task_id);
      expect(stored.includes('ur.story_howto_w3')).toBe(false);
      const evs = (await s.events(`pf-${block}`)).filter((x) => x.type === 'practice_answer').map((x) => x.task_id);
      expect(evs).toEqual(['ur.story_howto_w3']);
    }, 30000);
  }
});
