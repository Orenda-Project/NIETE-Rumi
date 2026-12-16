'use strict';
require('./fixtures/binds-loopback');
/**
 * Round 30 (coach feedback, #egratest 9 Dec; bd-ht30g3): a sum is written top to bottom, the way the textbook sets it
 * out, so the child lines up place values:
 *
 *        13
 *      +  6
 *      ────
 *       ___        (a spoken sum: the blank; a typed sum: the box the keypad fills)
 *
 * app_settings sa_r30_sum_columns → battery.ui.r30_sum_columns. ON: every + − × sum the child sees (spoken one at a time,
 * typed on the keypad, or a tap task's label) is drawn in columns, numbers right-aligned, the sign beside the last
 * number, a rule under it and the answer under the rule. A sum mixing signs, or a division, stays on one line. What Jugnu
 * says is unchanged. OFF: today's screens.
 */
const express = require('express');
const fs = require('fs');
const path = require('path');
const { SWITCHES, applySwitches } = require('../routes/sa-battery-switches');

let JSDOM = null;
try { ({ JSDOM } = require('jsdom')); } catch (_) { /* not installed here */ }
const maybe = JSDOM ? describe : describe.skip;

const BATTERY = { battery_id: 'b', tasks: [{ id: 'ma.add1', items: [] }] };

describe('sa_r30_sum_columns switch (sa-battery-switches.js)', () => {
  test('named, and ON puts battery.ui.r30_sum_columns', () => {
    expect(SWITCHES.r30SumColumns).toBe('sa_r30_sum_columns');
    expect(applySwitches(BATTERY, { r30SumColumns: true }).ui).toEqual({ r30_sum_columns: true });
  });
  test('OFF: no ui key, the battery as before', () => {
    expect(applySwitches(BATTERY, { r30SumColumns: false })).toEqual(BATTERY);
  });
});

describe('the engine route reads sa_r30_sum_columns', () => {
  async function served(reader) {
    const { createSaEngineRouter } = require('../routes/sa-engine.routes');
    const off = () => false;
    const app = express();
    app.use(createSaEngineRouter({ on: () => true, practiceAllMaths: off, passageRotation: off, voiceV2: off, r30SumColumns: reader }));
    const srv = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    try {
      const name = fs.readdirSync(path.join(__dirname, '..', '..', 'bot', 'shared', 'data', 'child-test', 'sa')).find((n) => /^sa\.coach\..*\.ur\.json$/.test(n));
      const r = await fetch(`http://127.0.0.1:${srv.address().port}/sa/batteries/${name}`);
      return r.json();
    } finally { srv.close(); }
  }
  test('ON reaches the served battery; OFF does not', async () => {
    expect((await served(() => true)).ui.r30_sum_columns).toBe(true);
    const off = await served(() => false);
    expect(off.ui && off.ui.r30_sum_columns).toBeFalsy();
  });
});

maybe('r30_sum_columns on a DOM (sa-ui.js)', () => {
  let dom; const keep = {}; const views = [];
  beforeEach(() => {
    dom = new JSDOM('<!doctype html><main id="m"></main>', { url: 'https://portal.test/sa/play.html', pretendToBeVisual: true });
    for (const k of ['window', 'document', 'location', 'navigator', 'HTMLElement', 'Node', 'requestAnimationFrame', 'cancelAnimationFrame']) {
      keep[k] = global[k];
      global[k] = k === 'window' ? dom.window : dom.window[k];
    }
    jest.resetModules();
  });
  afterEach(() => { views.splice(0).forEach((v) => { try { v.destroy(); } catch (_) { /* gone */ } }); for (const k of Object.keys(keep)) global[k] = keep[k]; dom.window.close(); });
  const flush = (ms) => new Promise((res) => setTimeout(res, ms || 20));
  function mount(battery) {
    const c = require('../sa/sa-core');
    const ui = require('../sa/sa-ui');
    const runner = c.createRunner({ battery, now: () => 0, mic: () => 'ok' });
    const said = [];
    const el = document.getElementById('m');
    const view = ui.mount(el, { runner, battery, lang: 'ur', mode: 'game', speak: (x) => { said.push(x && (x.text || x.ur || x.en)); return Promise.resolve(); } });
    views.push(view);
    return { runner, el, view, said };
  }
  const toRunning = (x) => { x.runner.start(); x.runner.instructionDone(); x.runner.begin(); x.view.render(); };
  const B = (ui, task) => Object.assign({ battery_id: 'b', tasks: [task] }, ui ? { ui } : {});
  const COL = { r30_sum_columns: true, r8_latin_digits: true };
  const MENTAL = (ui, show, say) => B(ui, { id: 'ma.add2i', subtask: 'mental_addition', response: 'record', present: 'one_at_a_time', say_on: 'replay', lang: null,
    script: { intro: { text: 'سوال' } }, items: [{ id: 'i1', target: 19, say: say || '۱۳ جمع ۶', show }] });
  const TYPED = (ui, shown) => B(ui, { id: 'ma.add2', subtask: 'addition_level_2', response: 'keypad', lang: null, script: {}, items: [{ id: 'a1', target: 19, shown }] });
  const rows = (col) => [...col.querySelectorAll('.sae-colsum-row')].map((r) => [r.querySelector('.sae-colsum-op').textContent, r.querySelector('.sae-colsum-n').textContent]);

  test('ON: a spoken sum is drawn in columns, sign beside the last number, a rule, the blank under it', async () => {
    const x = mount(MENTAL(COL, '13 + 6'));
    toRunning(x);
    const col = x.el.querySelector('.sae-run-cell .sae-onecell .sae-colsum');
    expect(col).not.toBeNull();
    expect(col.getAttribute('dir')).toBe('ltr');
    expect(rows(col)).toEqual([['', '13'], ['+', '6']]);
    expect(col.querySelector('.sae-colsum-rule')).not.toBeNull();
    expect(col.querySelector('.sae-colsum-ans .sae-sum-blank')).not.toBeNull();
    expect(col.textContent).not.toContain('=');
    x.said.length = 0;
    x.el.querySelector('.sae-replay').click();
    await flush();
    expect(x.said).toContain('۱۳ جمع ۶');
  });

  test('ON: subtraction and multiplication are in columns too, with their own sign', () => {
    for (const [show, want] of [['19 − 6', [['', '19'], ['−', '6']]], ['25 - 7', [['', '25'], ['-', '7']]], ['3 × 4', [['', '3'], ['×', '4']]]]) {
      const x = mount(MENTAL(COL, show));
      toRunning(x);
      expect(rows(x.el.querySelector('.sae-colsum'))).toEqual(want);
      x.view.destroy();
    }
  });

  test('ON: Urdu digits in a sum still come out in 0-9, in columns', () => {
    const x = mount(MENTAL(COL, '۱۳ + ۶'));
    toRunning(x);
    expect(rows(x.el.querySelector('.sae-colsum'))).toEqual([['', '13'], ['+', '6']]);
  });

  test('ON: a typed sum has the keypad\'s box under the rule, no = sign', () => {
    for (const shown of ['13 + 6 =', '22 + 37 =', '59 - 37']) {
      const x = mount(TYPED(COL, shown));
      toRunning(x);
      const col = x.el.querySelector('.sae-colsum');
      expect(col).not.toBeNull();
      expect(col.querySelector('.sae-colsum-ans .sae-typed')).not.toBeNull();
      expect(col.textContent).not.toContain('=');
      expect(x.el.querySelector('.sae-sumrow')).toBeNull();
      x.view.destroy();
    }
  });

  test('ON: the typed number lands in the box under the rule', () => {
    const x = mount(TYPED(COL, '13 + 6 ='));
    toRunning(x);
    x.el.querySelector('[data-key="1"]').click();
    x.el.querySelector('[data-key="9"]').click();
    expect(x.el.querySelector('.sae-colsum-ans .sae-typed').textContent).toBe('19');
  });

  test('ON: a sum that mixes signs, or divides, stays on one line', () => {
    for (const show of ['5 + 3 - 2', '8 ÷ 2']) {
      const x = mount(MENTAL(COL, show));
      toRunning(x);
      expect(x.el.querySelector('.sae-colsum')).toBeNull();
      x.view.destroy();
    }
  });

  test('ON without r8 digits: still in columns (the switch stands alone)', () => {
    const x = mount(MENTAL({ r30_sum_columns: true }, '13 + 6'));
    toRunning(x);
    expect(rows(x.el.querySelector('.sae-colsum'))).toEqual([['', '13'], ['+', '6']]);
  });

  test('OFF: today\'s screens, the sum on one line', () => {
    const x = mount(MENTAL({ r8_latin_digits: true }, '13 + 6'));
    toRunning(x);
    expect(x.el.querySelector('.sae-colsum')).toBeNull();
    expect(x.el.querySelector('.sae-onecell').textContent.replace(/\s+/g, ' ').trim()).toBe('13 + 6 = ___');
    const k = mount(TYPED({ r8_latin_digits: true }, '13 + 6 ='));
    toRunning(k);
    expect(k.el.querySelector('.sae-colsum')).toBeNull();
    expect(k.el.querySelector('.sae-sumrow .sae-sum').textContent).toBe('13 + 6 =');
  });
});
