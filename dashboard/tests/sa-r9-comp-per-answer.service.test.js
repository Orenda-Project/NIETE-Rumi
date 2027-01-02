'use strict';
/**
 * bd-k6f5jw.5 (EGRA r9 follow-up): with sa_section_recording ON, a story's comprehension task kept ONE recording open
 * from Begin, so Jugnu's questions 2..N played into an echo-cancelled mic (Android call volume, quiet). Switch
 * sa_r9_comp_per_answer (default OFF; battery.ui.r9_comp_per_answer): a comprehension task (reading or listening)
 * records one clip per question, opened after Jugnu has asked it, as with section recording OFF. Its result carries no
 * rec_section, so the scorer and the coach screens take the per-item shape they already know. Other oral tasks keep
 * the one section recording.
 */
const { SWITCHES, applySwitches } = require('../routes/sa-battery-switches');

let JSDOM = null;
try { ({ JSDOM } = require('jsdom')); } catch (_) { /* not installed here */ }
const maybe = JSDOM ? describe : describe.skip;

function clock() { let t = 0; return { now: () => t, add: (ms) => { t += ms; } }; }
function battery(subtask, ui) {
  return { battery_id: 'b', ui, tasks: [{ id: 'en.t', subtask, mode: 'oral', lang: 'en', question_timeout_s: 30,
    items: [{ id: 'q1', prompt: { en: 'Who?' } }, { id: 'q2', prompt: { en: 'Where?' } }, { id: 'q3', prompt: { en: 'Why?' } }] }] };
}

describe('the switch', () => {
  test('named sa_r9_comp_per_answer; ON adds ui.r9_comp_per_answer; OFF no ui key', () => {
    const b = { battery_id: 'b', tasks: [{ id: 't' }] };
    expect(SWITCHES.r9CompPerAnswer).toBe('sa_r9_comp_per_answer');
    expect(applySwitches(b, { r9CompPerAnswer: true }).ui).toEqual({ r9_comp_per_answer: true });
    expect(applySwitches(b, { r9CompPerAnswer: false })).toEqual(b);
  });
  test('the engine route reads it', () => {
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'routes', 'sa-engine.routes.js'), 'utf8');
    expect(src).toMatch(/'r9CompPerAnswer'/);
  });
});

maybe('the page: per-question clips for a comprehension task (sa-ui)', () => {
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
  async function walk(b) {
    const core = require('../sa/sa-core');
    const ui = require('../sa/sa-ui');
    const c = clock();
    const runner = core.createRunner({ battery: b, now: c.now, mic: () => 'ok', oral_practice: false, section_recording: true });
    const calls = [];
    const view = ui.mount(document.getElementById('m'), { runner, battery: b, lang: 'en', mode: 'proctored', speak: () => Promise.resolve(),
      section_recording: true,
      onRecordStart: (t, it) => { calls.push('start ' + t.id + (it ? '/' + it.id : '')); runner.log('record_start', { task_id: t.id, item_id: it ? it.id : undefined }); },
      onRecordStop: (t, it) => calls.push('stop ' + t.id + (it ? '/' + it.id : '')) });
    views.push(view);
    runner.start(); runner.instructionDone(); runner.begin(); view.render(); await flush();
    for (let i = 0; i < 3; i++) { c.add(1000); runner.answer('spoken'); view.render(); await flush(); }
    const result = runner.view().result;
    runner.next(); view.render(); await flush();
    return { calls, result };
  }
  const starts = (calls) => calls.filter((s) => s.startsWith('start'));

  test('ON, reading comprehension: one clip per question, no section recording', async () => {
    const x = await walk(battery('reading_comprehension', { section_recording: true, r9_comp_per_answer: true }));
    expect(starts(x.calls)).toEqual(['start en.t/q1', 'start en.t/q2', 'start en.t/q3']);
    expect(x.result && x.result.rec_section).toBeUndefined();
  });
  test('ON, listening comprehension: one clip per question', async () => {
    const x = await walk(battery('listening_comprehension', { section_recording: true, r9_comp_per_answer: true }));
    expect(starts(x.calls)).toEqual(['start en.t/q1', 'start en.t/q2', 'start en.t/q3']);
  });
  test('ON, another oral task (spoken maths): still one section recording', async () => {
    const x = await walk(battery('oral_maths', { section_recording: true, r9_comp_per_answer: true }));
    expect(starts(x.calls)).toEqual(['start en.t']);
  });
  test('OFF: comprehension keeps the one section recording', async () => {
    const x = await walk(battery('reading_comprehension', { section_recording: true }));
    expect(starts(x.calls)).toEqual(['start en.t']);
  });
});
