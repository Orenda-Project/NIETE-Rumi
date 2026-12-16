'use strict';
/**
 * Queue #382 (bd-epxj54.5) — TDE reaches every focused path through the ONE chokepoint, focusFor().
 *
 *  1. The HITL debrief for an ENROLLED teacher is the targeted one for TDE's indicator (D5), opening with the enrolment day.
 *  2. A teacher who is not enrolled gets the same debrief as before TDE existed (C1, the sd_focus row's date).
 *  3. Structural: nothing outside focus-config.js / tde-gate.js reads the sd_focus or tde_ keys, so no path can bypass the gate
 *     (report-generator, hero report, voice, debrief and the coach brief all call focusFor / focusForAnalysis / focusForCoachVisit).
 */
const fs = require('fs');
const path = require('path');

jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn(), logEvent: jest.fn() }));
jest.mock('jsonrepair', () => ({ jsonrepair: (s) => s }), { virtual: true });
jest.mock('dotenv', () => ({ config: () => ({}) }), { virtual: true });

const U = '60530046-7ac3-4ea3-a976-b43c37c23213'; // enrolled
const V = '4ceac397-e3d3-40d4-8339-c2e5a354331d'; // not enrolled, on sd_focus

const GOOD = {
  intro: 'Notes.', went_well: ['Waiting: you gave Ali time before the next question.'],
  work_on_first: { title: 'Checking', seen: 'Most checks were one word.', next_step: 'Ask one child to explain.' },
  moment: { time: null, text: 'You asked "what is half of ten?"', answer: 'right' },
  conversation: ['a', 'b', 'c', 'd', 'e', 'f'].map((x) => `Line ${x}.`), outro: 'One try.',
};

function dc11Analysis() {
  const fw = require('../../bot/shared/services/coaching/frameworks/fico17-v6-framework');
  const v6 = require('../../bot/shared/services/coaching/frameworks/fico17-v6');
  const lv = {};
  for (const c of v6.DC_CODES) lv[c] = { result: 2, because: 'x', evidence: [{ time: '00:15', quote: 'Ali, what is half of ten?' }] };
  return { ...fw.dc11Variant().computeScores({ levels: lv, topic: 'Halves', subject: 'maths' }, false), framework: 'fico17_v6' };
}

async function build(userId, tables) {
  jest.resetModules();
  jest.doMock('../../bot/shared/config/supabase', () => ({
    from: jest.fn((table) => {
      const b = { select: () => b, eq: () => b, in: () => b, order: () => b, limit: () => b, maybeSingle: async () => ({ data: null }), single: async () => ({ data: null }), then: (r) => r({ data: tables[table] || [], error: null }) };
      return b;
    }),
  }));
  jest.doMock('../../bot/shared/services/whatsapp.service', () => ({}));
  jest.doMock('../../bot/shared/services/gpt5-mini.service', () => ({ completeJson: async () => ({ result: GOOD }) }));
  const { buildDebriefGuide } = require('../../bot/shared/services/observe/observe-debrief.service');
  return buildDebriefGuide({ id: 's1', user_id: userId, transcript_text: 'x', analysis_data: dc11Analysis() }, 'en');
}

const TABLES = {
  app_settings: [
    { key: 'sd_focus', value: { [`user:${U}`]: { indicator: 'C1', since: '2026-12-09' }, [`user:${V}`]: { indicator: 'C1', since: '2026-12-09' } }, created_at: '2026-12-09T13:30:14+00:00' },
    { key: 'tde_live', value: { on: true, config_version: 'live-1' } },
  ],
  tde_enrolments: [{ teacher_id: U, config_version: 'live-1', skill_code: 'S1', since: '2026-12-11', is_active: true }],
  tde_indicator_skill_map: [{ config_version: 'live-1', rubric: 'fico_v6', indicator: 'D5', skill_code: 'S1' }],
};

describe('the HITL debrief follows TDE for an enrolled teacher', () => {
  test('enrolled: D5, "working on <D5 skill> since 11 Dec 2026", source tde', async () => {
    const guide = await build(U, TABLES);
    const v6 = require('../../bot/shared/services/coaching/frameworks/fico17-v6');
    expect(guide.focus).toEqual({ indicator: 'D5', prompt_id: 'sd_focus_debrief_v1', since: '2026-12-11', since_source: 'tde' });
    expect(guide.intro).toBe(`This teacher has been working on ${v6.indicator('D5').name} since 11 Dec 2026.`);
  });
  test('not enrolled: exactly the pre-TDE debrief (C1, the entry\'s own date)', async () => {
    const guide = await build(V, TABLES);
    expect(guide.focus).toEqual({ indicator: 'C1', prompt_id: 'sd_focus_debrief_v1', since: '2026-12-09', since_source: 'entry' });
  });
  test('tde_live off: the enrolled teacher is back on C1 since 9 Dec', async () => {
    const guide = await build(U, { ...TABLES, app_settings: [TABLES.app_settings[0], { key: 'tde_live', value: { on: false, config_version: 'live-1' } }] });
    expect(guide.focus).toMatchObject({ indicator: 'C1', since: '2026-12-09', since_source: 'entry' });
  });
  test('a two-indicator skill: no focused notes at all (the normal debrief)', async () => {
    const guide = await build(U, { ...TABLES, tde_indicator_skill_map: [...TABLES.tde_indicator_skill_map, { config_version: 'live-1', rubric: 'fico_v6', indicator: 'D3', skill_code: 'S1' }] });
    expect(guide.focus).toBeUndefined();
  });
});

describe('no path can bypass the gate', () => {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  const root = path.join(__dirname, '..', '..', 'bot');
  const files = walk(root).filter((f) => f.endsWith('.js'));
  test('only focus-config.js and focus-parse.js touch the sd_focus key; only tde-gate.js reads the tde_ enrolment tables', () => {
    const allowedKey = new Set(['focus-config.js', 'focus-parse.js']);
    // queue #489: the nightly tick (tde-tick.service.js reads tde_live; tde-tick-store.js reads tde_enrolments) is a scheduler that writes
    // TDE's own tables. It is not a path to a teacher's report, debrief, voice note or brief, which all still go through focusFor().
    // queue #490: the visit notice (coach-only, dark) and the WhatsApp picker order read tde_live only to stay silent when TDE is not live.
    // They order or notify leaders; neither touches a teacher's report, debrief, voice note or brief.
    // queue #492: the teacher-messages job rides the same tick (tde-messages.service.js reads tde_live; tick-reads.js reads tde_enrolments to know who is
    // TDE's). It sends three template messages and changes no report, debrief, voice note or brief.
    const tickReads = new Set(['tde-tick.service.js', 'tde-tick-store.js', 'tde-messages.service.js', 'tick-reads.js', 'tde-visit-notice.service.js', 'tde-visit-order.js']);
    const offenders = [];
    for (const f of files) {
      const src = fs.readFileSync(f, 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
      const base = path.basename(f);
      if (/from\(\s*['"]app_settings['"]\s*\)[\s\S]{0,200}['"]sd_focus['"]/.test(src) && !allowedKey.has(base)) offenders.push(`${base}: reads sd_focus`);
      if (/from\(\s*['"]tde_enrolments['"]\s*\)/.test(src) && base !== 'tde-gate.js' && !tickReads.has(base)) offenders.push(`${base}: reads tde_enrolments`);
      if (/['"]tde_live['"]/.test(src) && base !== 'tde-gate.js' && !tickReads.has(base)) offenders.push(`${base}: reads tde_live`);
    }
    expect(offenders).toEqual([]);
  });
});
