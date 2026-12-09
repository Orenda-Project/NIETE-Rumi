'use strict';
// (sandbox requires ./fixtures/binds-loopback here; staging has no such fixture yet. The servers below bind 127.0.0.1.)
/**
 * Round 29 (app_settings sa_r29_story_read_on, default OFF; the content owner, 9 Dec): the story keeps its one-minute
 * mark for fluency, and the child may read on after it, up to a total the switch sets (true: 180 s; a whole number of
 * seconds 61-600: that total), before the questions. The enumerator-led EGRA in Rawalpindi did the same (one minute,
 * then two more).
 *
 * The minute is untouched: at 60 s the recorder stops and the story's result is the one it is today (time_up, 60 s
 * used), so words correct per minute come from the first minute only. The read-on is not recorded. It ends on Done (the
 * star), on the coach's End, or at the total, and then the questions start; coach-led, the last-word screen still
 * follows it, its hint taken from the 60-s recording. One read_on event { ms, ended, limit_s } says how long the child
 * read on. No read-on when nothing follows the story, or its questions would not be asked.
 *
 * Do NOT simply lengthen the timer: the scorer clamps the time used to 1-60 s, so a longer clip would score 90 words
 * read in 90 s as 90 words a minute (bot/tests/child-test/sa-r29-story-read-on.test.js proves both).
 *
 * OFF (no row, false, anything else): the served battery, the runner and the screens are exactly as before.
 */
const fs = require('fs');
const path = require('path');
const express = require('express');
const core = require('../sa/sa-core');
const { SWITCHES, applySwitches, readOnSeconds, READ_ON_DEFAULT_S } = require('../routes/sa-battery-switches');

let JSDOM = null;
try { ({ JSDOM } = require('jsdom')); } catch (_) { /* not installed here */ }
const maybe = JSDOM ? describe : describe.skip;

const WORDS = 'one two three four five six seven eight nine ten eleven twelve'.split(' ');
const STORY = () => ({
  id: 'en.story_w3', subtask: 'oral_reading_fluency', lang: 'en', response: 'record', kind: 'passage', time_limit_s: 60,
  passage: { text: WORDS.join(' ') },
  items: WORDS.map((w, k) => ({ id: `en.story_w3.w${k + 1}`, target: w, line: 1 + Math.floor(k / 4) })),
});
const COMP = () => ({
  id: 'en.story_comp_w3', subtask: 'reading_comprehension', lang: 'en', response: 'oral', kind: 'questions',
  items: [{ id: 'en.story_w3.q1', prompt: { text: 'one?' }, gate: { min_words: 1 }, needs_line: 1 },
    { id: 'en.story_w3.q2', prompt: { text: 'two?' }, gate: { min_words: 9 }, needs_line: 3 }],
  depends_on: { task: 'en.story_w3', upto_item: 'last_word_tap' },
});

/** The runner over the story (and its questions unless `alone`), started and begun at t = 0. */
function runner(opts = {}, { alone = false } = {}) {
  let t = 0;
  const events = [];
  const tasks = alone ? [STORY()] : [STORY(), COMP()];
  const r = core.createRunner({ battery: { battery_id: 'b', tasks }, now: () => t, mic: () => 'ok', wall: () => 'w', onEvent: (e) => events.push(e), ...opts });
  r.start(); r.instructionDone(); r.begin();
  return { r, events, at: (ms) => { t = ms; }, readOn: () => events.filter((e) => e.type === 'read_on') };
}
const AUTO = { skip_last_word: true };
const MANUAL = { manual: true };

describe('the runner: OFF is today', () => {
  for (const v of [undefined, null, 0, 60, 59, '180', NaN, true]) {
    test(`read_on_s ${String(v)}: RDF auto ends the story at 60 s; coach-led goes to the last word`, () => {
      const a = runner({ ...AUTO, read_on_s: v });
      a.at(60000); a.r.tick();
      expect(a.r.view().phase).toBe('task_end');
      expect(a.readOn()).toEqual([]);
      const m = runner({ ...MANUAL, read_on_s: v });
      m.at(60000); m.r.tick();
      expect(m.r.view().phase).toBe('last_word');
    });
  }
});

describe('the runner: ON (read_on_s 180)', () => {
  test('RDF auto: at 60 s the story ends exactly as OFF (same events, same result), then the read-on', () => {
    const off = runner(AUTO);
    off.at(60000); off.r.tick();
    const on = runner({ ...AUTO, read_on_s: 180 });
    on.at(60000); on.r.tick();
    expect(on.r.view().phase).toBe('read_on');
    expect(on.events).toEqual(off.events);
    expect(on.r.results()).toEqual(off.r.results());
    const res = on.r.results()[0];
    expect(res.stop_reason).toBe('time_up');
    expect(res.time_used_ms).toBe(60000);
    expect(res.elapsed_ms).toBe(60000);
  });

  test('the read-on ends at 180 s in total, then the questions', () => {
    const x = runner({ ...AUTO, read_on_s: 180 });
    x.at(60000); x.r.tick();
    x.at(179999); x.r.tick();
    expect(x.r.view().phase).toBe('read_on');
    expect(x.r.view().read_on_left_ms).toBe(1);
    x.at(180000); x.r.tick();
    expect(x.r.view().phase).toBe('task_end');
    expect(x.r.view().read_on_ended).toBe('cap');
    expect(x.readOn()).toEqual([expect.objectContaining({ type: 'read_on', task_id: 'en.story_w3', value: { ms: 120000, ended: 'cap', limit_s: 180 } })]);
    x.r.next();
    expect(x.r.view().task.id).toBe('en.story_comp_w3');
    // the story's result is still the minute's
    expect(x.r.results()[0]).toEqual(expect.objectContaining({ stop_reason: 'time_up', time_used_ms: 60000 }));
  });

  test('Done ends the read-on (90 s: 30 s read on)', () => {
    const x = runner({ ...AUTO, read_on_s: 180 });
    x.at(60000); x.r.tick();
    x.at(90000); x.r.done();
    expect(x.r.view().phase).toBe('task_end');
    expect(x.r.view().read_on_ended).toBe('done');
    expect(x.readOn().map((e) => e.value)).toEqual([{ ms: 30000, ended: 'done', limit_s: 180 }]);
  });

  test('another total from the switch (120 s)', () => {
    const x = runner({ ...AUTO, read_on_s: 120 });
    x.at(60000); x.r.tick();
    x.at(119999); x.r.tick();
    expect(x.r.view().phase).toBe('read_on');
    x.at(120000); x.r.tick();
    expect(x.readOn().map((e) => e.value)).toEqual([{ ms: 60000, ended: 'cap', limit_s: 120 }]);
  });

  test('coach-led: read-on, then the last-word screen; the result is the minute\'s (time_up, 60 s used)', () => {
    const x = runner({ ...MANUAL, read_on_s: 180 });
    x.at(60000); x.r.tick();
    expect(x.r.view().phase).toBe('read_on');
    expect(x.r.results()).toEqual([]);
    x.at(75000); x.r.done();
    expect(x.r.view().phase).toBe('last_word');
    expect(x.r.view().read_on_ended).toBe('done');
    x.at(80000); x.r.lastWord(5, { how: 'confirm', suggested: 5 });
    const res = x.r.results()[0];
    expect(res).toEqual(expect.objectContaining({ stop_reason: 'time_up', time_used_ms: 60000, last_word_index: 5 }));
    expect(x.readOn().map((e) => e.value)).toEqual([{ ms: 15000, ended: 'done', limit_s: 180 }]);
    // one read-on only: the task ends on the tap
    expect(x.r.view().phase).toBe('task_end');
  });

  test('coach-led, the total reached: the last-word screen', () => {
    const x = runner({ ...MANUAL, read_on_s: 180 });
    x.at(60000); x.r.tick();
    x.at(180000); x.r.tick();
    expect(x.r.view().phase).toBe('last_word');
    expect(x.r.view().read_on_ended).toBe('cap');
  });

  test('the coach\'s End during the read-on ends only the read-on', () => {
    const x = runner({ ...AUTO, read_on_s: 180 });
    x.at(60000); x.r.tick();
    x.at(70000); x.r.coachEnd();
    expect(x.r.view().phase).toBe('task_end');
    expect(x.r.results()[0].stop_reason).toBe('time_up');
    expect(x.readOn().map((e) => e.value)).toEqual([{ ms: 10000, ended: 'coach', limit_s: 180 }]);
  });

  test('a story finished inside the minute has no read-on', () => {
    const x = runner({ ...AUTO, read_on_s: 180 });
    x.at(40000); x.r.done();
    expect(x.r.view().phase).toBe('task_end');
    expect(x.readOn()).toEqual([]);
  });

  test('the child taps her own last word (neither RDF auto\'s no-tap nor coach-led): no read-on, she would tap past the minute', () => {
    const x = runner({ read_on_s: 180 });
    x.at(60000); x.r.tick();
    expect(x.r.view().phase).toBe('last_word');
    expect(x.readOn()).toEqual([]);
  });

  test('nothing depends on the story: no read-on', () => {
    const x = runner({ ...AUTO, read_on_s: 180 }, { alone: true });
    x.at(60000); x.r.tick();
    expect(x.r.view().phase).toBe('task_end');
  });

  test('the questions would be skipped (the child read nothing aloud): no read-on', () => {
    const x = runner({ ...AUTO, reading_position: true, read_on_s: 180 });
    x.r.log('record_start', { task_id: 'en.story_w3' });
    x.r.voiceWatch(() => 'running');
    x.at(60000); x.r.tick();
    expect(x.r.view().phase).toBe('task_end');
    x.r.next();
    expect(x.r.results().map((r) => r.stop_reason)).toEqual(['time_up', 'skipped_no_voice']);
  });

  test('a reload during an RDF-auto read-on goes on at the questions (the story is not run again)', () => {
    const x = runner({ ...AUTO, read_on_s: 180 });
    x.at(60000); x.r.tick();
    expect(x.r.snapshot().task_index).toBe(1);
  });
});

describe('with the practice example ON too (sa_r28_mcq_practice_first): example → story (60 s, read on to 180 s) → questions', () => {
  const SA = path.join(__dirname, '..', '..', 'bot', 'shared', 'data', 'child-test', 'sa');
  /** The coach's G3 form as sandbox and staging serve it: every switch ON, the practice example and the read-on (180 s) among them. */
  const both = () => applySwitches(JSON.parse(fs.readFileSync(path.join(SA, 'sa.coach.G3.A.ur.json'), 'utf8')),
    { ...Object.fromEntries(Object.keys(SWITCHES).map((k) => [k, true])), r28McqPracticeFirst: true, r29StoryReadOn: 180 });
  /** A scripted child through one RDF list, every answer right; each story is read through its minute and on, to the total. */
  function walk(served, block) {
    let t = 0;
    const events = [];
    const story = {};
    const picked = { ...served, tasks: served[block].map((id) => served.tasks.find((x) => x.id === id)).filter(Boolean) };
    const w3 = picked.ui || {};
    const r = core.createRunner({
      battery: picked, now: () => t, onEvent: (e) => events.push({ ...e, at: t }), audio_check: false, warmup: false, mic: () => 'ok',
      oral_practice: false, keypad_warmup: false, one_at_a_time: w3.one_at_a_time === true, cell_next_only: w3.cell_next_only === true,
      skip_last_word: w3.auto_no_last_word === true, manual: block === 'rdf_manual',
      read_on_s: w3.r29_story_read_on, // as sa-engine.js passes it to the coach's battery
    });
    r.start();
    for (let guard = 0; guard < 3000 && r.view().phase !== 'battery_end'; guard += 1) {
      t += 50;
      const v = r.view();
      if (v.phase === 'instruction') { r.instructionDone(); continue; }
      if (v.phase === 'practice') {
        if (v.practice.role === 'example' && r.practiceModelled()) continue;
        r.practiceAnswer(v.practice.target_index != null ? v.practice.target_index : v.practice.target); continue;
      }
      if (v.phase === 'ready') { r.begin(); continue; }
      if (v.phase === 'running' && /\.story_w3$/.test(v.task.id)) {
        const t0 = events.find((e) => e.type === 'task_start' && e.task_id === v.task.id).at;
        r.log('record_start', { task_id: v.task.id });
        r.voice();
        const seen = [];
        for (const ms of [60000, 179999, 180000]) { t = t0 + ms; r.tick(); seen.push(r.view().phase); }
        story[v.task.id] = { seen, ended: r.view().read_on_ended };
        continue;
      }
      if (v.phase === 'running') {
        if (v.task.mode === 'record') { r.log('record_start', { task_id: v.task.id }); r.voice(); if (v.cell != null) r.nextCell('tap'); else r.done(); continue; }
        if (v.task.mode === 'oral') { r.promptDone(); r.answer('spoken'); continue; }
        if (r.promptDone) r.promptDone();
        r.answer(v.item.target_index != null ? v.item.target_index : v.item.target);
        continue;
      }
      if (v.phase === 'last_word') { r.lastWord(5, { how: 'confirm', suggested: 5 }); continue; }
      if (v.phase === 'task_end') { r.next(); continue; }
      if (v.phase === 'mic_check') { r.micChecked(true, 0.5); continue; }
      throw new Error(`walk stuck in ${v.phase}`);
    }
    return { events, story, results: r.results(), end: r.view().phase };
  }
  const at = (events, type, id) => events.findIndex((e) => e.type === type && e.task_id === id);

  for (const block of ['rdf_auto', 'rdf_manual']) {
    test(`${block}: the example, then the story's minute and its read-on to 180 s, then the questions, in both subjects`, () => {
      const served = both();
      expect(served.ui.r29_story_read_on).toBe(180);
      const { events, story, results, end } = walk(served, block);
      expect(end).toBe('battery_end');
      for (const lang of ['ur', 'en']) {
        const id = `${lang}.story_w3`;
        // the list itself: the example right before the story, the questions right after it
        const list = served[block];
        expect([lang, list.indexOf(`${lang}.story_howto_w3`) + 1, list.indexOf(`${lang}.story_mcq_w3`) - 1]).toEqual([lang, list.indexOf(id), list.indexOf(id)]);
        const howEnd = at(events, 'task_end', `${lang}.story_howto_w3`);
        const storyIntro = at(events, 'task_intro', id);
        const storyStart = at(events, 'task_start', id);
        const readOn = at(events, 'read_on', id);
        const qIntro = at(events, 'task_intro', `${lang}.story_mcq_w3`);
        const qEnd = at(events, 'task_end', `${lang}.story_mcq_w3`);
        expect([lang, howEnd >= 0, howEnd < storyIntro, storyIntro < storyStart, storyStart < readOn, readOn < qIntro, qIntro < qEnd])
          .toEqual([lang, true, true, true, true, true, true]);
        // the example's own one-liner and question come before the story, none between the story and its questions
        const taps = events.map((e, i) => [e, i]).filter(([e]) => e.type === 'practice_answer' && e.item_id === `${lang}.story_mcq_w3.p1`).map(([, i]) => i);
        expect([lang, taps.length > 0, taps.every((i) => i < storyStart)]).toEqual([lang, true, true]);
        // at 60 s the read-on, still at 179.999 s, and at 180 s it ends (coach-led: the last-word screen follows)
        expect([lang, story[id]]).toEqual([lang, { seen: ['read_on', 'read_on', block === 'rdf_auto' ? 'task_end' : 'last_word'], ended: 'cap' }]);
        expect([lang, events.filter((e) => e.type === 'read_on' && e.task_id === id).map((e) => e.value)]).toEqual([lang, [{ ms: 120000, ended: 'cap', limit_s: 180 }]]);
        // the story is scored on its minute; the example is scored on nothing
        expect([lang, results.find((x) => x.task_id === id)]).toEqual([lang, expect.objectContaining({ stop_reason: 'time_up', time_used_ms: 60000 })]);
        expect([lang, results.find((x) => x.task_id === `${lang}.story_howto_w3`)]).toEqual([lang, expect.objectContaining({ howto: true, scored_on: 'none' })]);
      }
    });
  }
});

describe('the served battery', () => {
  test('the switch row is sa_r29_story_read_on', () => {
    expect(SWITCHES.r29StoryReadOn).toBe('sa_r29_story_read_on');
  });
  test('the value: true is the default total (180 s); a whole number 61-600 (or its digits) is that total; else OFF', () => {
    expect(READ_ON_DEFAULT_S).toBe(180);
    expect(readOnSeconds(true)).toBe(180);
    expect(readOnSeconds(180)).toBe(180);
    expect(readOnSeconds(120)).toBe(120);
    expect(readOnSeconds('150')).toBe(150);
    expect(readOnSeconds(61)).toBe(61);
    expect(readOnSeconds(600)).toBe(600);
    for (const v of [undefined, null, false, 0, 60, 601, 90.5, '90.5', 'yes', 'true', {}, [180]]) expect([v, readOnSeconds(v)]).toEqual([v, null]);
  });
  const SA = path.join(__dirname, '..', '..', 'bot', 'shared', 'data', 'child-test', 'sa');
  const file = (g, lang) => JSON.parse(fs.readFileSync(path.join(SA, `sa.coach.${g}.A.${lang}.json`), 'utf8'));
  const LIVE = { rdfW3Forms: true, autoNoLastWord: true, coachLastWord: true, r28Mcq: true, r28StoryClock: true };
  for (const g of ['G1', 'G3', 'G5']) for (const lang of ['ur', 'en']) {
    test(`${g} ${lang}: ON puts the total on battery.ui.r29_story_read_on; the tasks are untouched; OFF is byte-identical`, () => {
      const off = applySwitches(file(g, lang), LIVE);
      expect(applySwitches(file(g, lang), { ...LIVE, r29StoryReadOn: 180 }).ui.r29_story_read_on).toBe(180);
      expect(applySwitches(file(g, lang), { ...LIVE, r29StoryReadOn: true }).ui.r29_story_read_on).toBe(180);
      expect(applySwitches(file(g, lang), { ...LIVE, r29StoryReadOn: 120 }).ui.r29_story_read_on).toBe(120);
      expect(applySwitches(file(g, lang), { ...LIVE, r29StoryReadOn: 180 }).tasks).toEqual(off.tasks);
      for (const v of [undefined, null, false, 60, 'yes']) {
        expect(JSON.stringify(applySwitches(file(g, lang), { ...LIVE, r29StoryReadOn: v }))).toBe(JSON.stringify(off));
      }
    });
  }
  test('with no other switch ON the battery gains only ui.r29_story_read_on', () => {
    expect(applySwitches(file('G3', 'ur'), { r29StoryReadOn: 180 }).ui).toEqual({ r29_story_read_on: 180 });
  });

  describe('the engine route reads the row', () => {
    async function body(readers) {
      jest.resetModules();
      const { createSaEngineRouter } = require('../routes/sa-engine.routes');
      const off = () => false;
      const app = express();
      app.use(createSaEngineRouter({ on: () => true, practiceAllMaths: off, passageRotation: off, voiceV2: off, ...readers }));
      const srv = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
      try {
        const r = await fetch(`http://127.0.0.1:${srv.address().port}/sa/batteries/sa.coach.G3.A.ur.json`);
        return r.json();
      } finally { srv.close(); }
    }
    const reader = (on, value) => Object.assign(() => on, { value: () => value });
    test('ON with 180', async () => { expect((await body({ r29StoryReadOn: reader(true, 180) })).ui.r29_story_read_on).toBe(180); });
    test('ON with true (the default total)', async () => { expect((await body({ r29StoryReadOn: reader(true, true) })).ui.r29_story_read_on).toBe(180); });
    test('OFF', async () => { const b = await body({ r29StoryReadOn: reader(false, null) }); expect(b.ui && b.ui.r29_story_read_on).toBeUndefined(); });
    test('the stored value read through the house reader: 150 → 150; "yes" → OFF', async () => {
      const { createBrotliFlag } = require('../routes/web-quiz-brotli-flag');
      const { MATCH } = require('../routes/sa-battery-switches');
      const db = (value) => () => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { value }, error: null }) }) }) }) });
      for (const [value, want] of [[150, true], [true, true], ['yes', false], [60, false]]) {
        const f = createBrotliFlag({ key: 'sa_r29_story_read_on', match: MATCH.r29StoryReadOn, db: db(value) });
        f(); await f.ready();
        expect([value, f()]).toEqual([value, want]);
      }
    });
  });
});

maybe('the real engine + screens (jsdom): the recorder stops at the minute, the read-on is not recorded', () => {
  let dom;
  const keep = {};
  const live = [];
  beforeEach(() => {
    dom = new JSDOM('<!doctype html><main id="m"></main>', { url: 'https://portal.test/sa/play.html', pretendToBeVisual: true });
    for (const k of ['window', 'document', 'location', 'navigator', 'HTMLElement', 'Node', 'requestAnimationFrame', 'cancelAnimationFrame']) {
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

  const SA = path.join(__dirname, '..', '..', 'bot', 'shared', 'data', 'child-test', 'sa');
  const LIVE = { rdfW3Forms: true, autoNoLastWord: true, coachLastWord: true, r8TimeupContinue: true, incompleteMoveOn: true };
  function served(on) {
    const b = applySwitches(JSON.parse(fs.readFileSync(path.join(SA, 'sa.coach.G3.A.ur.json'), 'utf8')), on);
    const ids = ['ur.story_w3', 'ur.story_comp_w3'];
    const out = { ...b, tasks: ids.map((id) => ({ ...b.tasks.find((t) => t.id === id), practice: [] })) };
    for (const k of ['rdf_auto', 'rdf_manual', 'rdf_variants', 'full', 'blocks']) delete out[k];
    return out;
  }
  async function engine(on, opts = {}) {
    const storeMod = require('../sa/sa-store');
    const { start } = require('../sa/sa-engine');
    let t = 0;
    const said = [];
    const rec = [];
    let open = false;
    const s = await storeMod.open({ idb: null });
    const deps = {
      core: require('../sa/sa-core'), ui: require('../sa/sa-ui'), store: { open: () => Promise.resolve(s) },
      voice: { create: () => ({ speak: (x) => { said.push(x && x.text != null ? x.text : x); return Promise.resolve(); }, stop() {}, setMuted() {} }) },
      rec: { create: () => ({
        ready: () => Promise.resolve(true),
        start: (key) => { open = true; rec.push(['start', key, t]); return true; },
        stop: () => { if (open) rec.push(['stop', t]); open = false; return Promise.resolve({ duration_ms: 1, parts: 1 }); },
        recording: () => open,
      }) },
      now: () => t, micState: () => 'ok', win: dom.window,
    };
    const e = await start({ mount: document.getElementById('m'), battery: served(on), mode: opts.mode || 'proctored', lang: 'ur', session_id: `s-${Math.random()}`,
      audio_check: false, warmup: false, oral_practice: false, keypad_warmup: false, ...opts }, deps);
    live.push(e);
    const x = {
      e, said, rec,
      phase: () => e.runner.view().phase,
      el: () => document.getElementById('m'),
      // the page's own frame loop calls tick(): the clock moves, the timers run
      clock: async (ms) => { t += ms; await jest.advanceTimersByTimeAsync(300); },
      events: async () => s.events(e.session_id),
    };
    e.runner.start(); await jest.advanceTimersByTimeAsync(50);
    if (x.phase() === 'instruction') { e.runner.instructionDone(); await jest.advanceTimersByTimeAsync(50); }
    if (x.phase() === 'ready') { e.runner.begin(); await jest.advanceTimersByTimeAsync(50); }
    // driven from outside the screens: draw the run once, as the page's own tap would
    e.view.render(); await jest.advanceTimersByTimeAsync(1000);
    return x;
  }

  test('ON: recording 0-60 s only; the passage stays with a keep-reading chip and the star; the loop ends it at 180 s', async () => {
    const x = await engine({ ...LIVE, r29StoryReadOn: 180 });
    expect(x.phase()).toBe('running');
    expect(x.rec.map((r) => r[0])).toEqual(['start']);
    await x.clock(59000);
    expect(x.phase()).toBe('running');
    await x.clock(1000);
    expect(x.phase()).toBe('read_on');
    expect(x.rec).toEqual([['start', 'ur.story_w3', 0], ['stop', 60000]]);
    expect(x.el().getAttribute('data-phase')).toBe('read_on');
    expect(x.el().querySelector('.sae-chip-rec').textContent).toBe('کہانی آخر تک پڑھتے رہیں');
    expect(x.el().querySelector('.sae-star')).not.toBeNull();
    expect(x.el().querySelector('.sae-passage, .sa-passage')).not.toBeNull();
    expect(x.el().querySelector('.sae-clock')).toBeNull();
    // Jugnu does not say «رک جائیں» at the minute
    expect(x.said.filter((s) => String(s).includes('رک جائیں'))).toEqual([]);
    await x.clock(60000);
    expect(x.phase()).toBe('read_on');
    await x.clock(60000);
    expect(x.phase()).not.toBe('read_on');
    expect(x.rec.filter((r) => r[0] === 'start')).toHaveLength(1);
    const kept = (await x.events()).filter((ev) => ev.type === 'read_on');
    expect(kept.map((ev) => ev.value)).toEqual([{ ms: 120000, ended: 'cap', limit_s: 180 }]);
  });

  test('ON: the star during the read-on ends it; Jugnu then says the after line, not «رک جائیں»', async () => {
    const x = await engine({ ...LIVE, r29StoryReadOn: 180 });
    await x.clock(60000);
    expect(x.phase()).toBe('read_on');
    const before = x.said.length;
    x.el().querySelector('.sae-star').click();
    await jest.advanceTimersByTimeAsync(50);
    expect(x.phase()).toBe('task_end');
    expect(x.said.slice(before).some((s) => String(s).includes('رک جائیں'))).toBe(false);
  });

  test('ON: the story stays where the child scrolled it when the minute ends (the screen is redrawn for the read-on)', async () => {
    const x = await engine({ ...LIVE, r29StoryReadOn: 180 });
    const body = x.el().querySelector('.sae-run-rec .sae-body');
    expect(body).not.toBeNull();
    body.scrollTop = 240;
    await x.clock(60000);
    expect(x.phase()).toBe('read_on');
    const now = x.el().querySelector('.sae-run-rec .sae-body');
    expect(now).not.toBe(body);
    expect(now.scrollTop).toBe(240);
  });

  test('game mode: no read-on (the switch is for the coach\'s battery)', async () => {
    const x = await engine({ ...LIVE, r29StoryReadOn: 180 }, { mode: 'game' });
    await x.clock(60000);
    expect(x.phase()).not.toBe('read_on');
  });

  test('OFF: at 60 s the story ends and Jugnu says «رک جائیں» as today', async () => {
    const x = await engine(LIVE);
    await x.clock(60000);
    expect(x.phase()).not.toBe('read_on');
    expect(x.rec).toEqual([['start', 'ur.story_w3', 0], ['stop', 60000]]);
    expect(x.said.some((s) => String(s).includes('رک جائیں'))).toBe(true);
  });
});
