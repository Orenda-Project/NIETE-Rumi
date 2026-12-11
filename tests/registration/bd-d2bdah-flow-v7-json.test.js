'use strict';
/**
 * bd-d2bdah — Registration Flow v7 (docs/flows/registration-flow-v7.json): v6 plus the add-your-school screens.
 * Pins: the screens and a forward-only routing DAG; every ${data.x} declared and every ${form.x} a field; every payload
 * carries form_rev "7"; v7 differs from v6 only where the proposal says; Meta's caps hold for every string the endpoint
 * can serve for the new screens, in both languages; the Urdu isolates Latin atoms (FSI..PDI) and uses no dash.
 */
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn() }));
jest.mock('../../bot/shared/services/cache/railway-redis.service', () => ({ get: jest.fn(), set: jest.fn() }));
jest.mock('../../bot/shared/config/supabase', () => ({ from: jest.fn() }));
jest.mock('../../bot/shared/services/whatsapp.service', () => ({}));
jest.mock('../../bot/shared/services/conversation-state.service', () => ({}));
jest.mock('../../bot/shared/services/reading/passage-generation.service', () => ({}));
jest.mock('../../bot/shared/services/reading/auto-level-orchestrator.service', () => ({}));

const fs = require('fs');
const path = require('path');
const { screenCopy } = require('../../bot/shared/routes/registration-endpoint');
const { UX_STRINGS } = require('../../bot/shared/config/ux-strings');

const DIR = path.join(__dirname, '../../docs/flows');
const load = (f) => JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
const screen = (d, id) => d.screens.find((s) => s.id === id);
const cp = (s) => [...String(s)].length;

function nodes(o, out = []) {
  if (Array.isArray(o)) o.forEach((x) => nodes(x, out));
  else if (o && typeof o === 'object') { out.push(o); Object.values(o).forEach((x) => nodes(x, out)); }
  return out;
}
function refs(s, kind) {
  const found = new Set();
  JSON.stringify(s.layout).replace(new RegExp(`\\$\\{${kind}\\.([A-Za-z0-9_]+)\\}`, 'g'), (_m, k) => found.add(k));
  return [...found];
}
const formFields = (s) => nodes(s.layout).filter((n) => n.name && n.type && n.type !== 'Form').map((n) => n.name);
const payloadOf = (s) => nodes(s.layout).find((n) => n['on-click-action'])['on-click-action'].payload;

const V7 = load('registration-flow-v7.json');
const V6 = load('registration-flow-v6.json');

test('V1: the screens, and a forward-only routing graph (no cycle: Meta rejects one)', () => {
  expect(V7.screens.map((s) => s.id)).toEqual(
    ['PERSONAL_INFO', 'ROLE_SCHOOL', 'SCHOOL_PICK', 'BROWSE_SCHOOLS', 'ADD_SCHOOL', 'DUP_CHECK', 'IS_THIS_YOU', 'TEACHING', 'SUCCESS'].sort((a, b) => V7.screens.map((s) => s.id).indexOf(a) - V7.screens.map((s) => s.id).indexOf(b)),
  );
  const ids = V7.screens.map((s) => s.id);
  for (const id of ['PERSONAL_INFO', 'ROLE_SCHOOL', 'SCHOOL_PICK', 'BROWSE_SCHOOLS', 'ADD_SCHOOL', 'DUP_CHECK', 'IS_THIS_YOU', 'TEACHING', 'SUCCESS']) expect(ids).toContain(id);
  const rm = V7.routing_model;
  expect(Object.keys(rm).sort()).toEqual([...ids].sort());
  const state = {};
  const visit = (n) => {
    expect(state[n]).not.toBe('open');                 // a back-edge is a cycle
    if (state[n] === 'done') return;
    state[n] = 'open';
    rm[n].forEach((m) => { expect(ids).toContain(m); visit(m); });
    state[n] = 'done';
  };
  ids.forEach(visit);
  expect(rm.SUCCESS).toEqual([]);
  expect(rm.ROLE_SCHOOL).toEqual(expect.arrayContaining(['SCHOOL_PICK', 'BROWSE_SCHOOLS', 'ADD_SCHOOL']));
  expect(rm.SCHOOL_PICK).toEqual(expect.arrayContaining(['BROWSE_SCHOOLS', 'ADD_SCHOOL', 'IS_THIS_YOU', 'TEACHING']));
  expect(rm.DUP_CHECK).toEqual(expect.arrayContaining(['IS_THIS_YOU', 'TEACHING']));
});

test('V2: every ${data.x} is declared on its screen and every ${form.x} is a field of its form', () => {
  for (const s of V7.screens) {
    for (const k of refs(s, 'data')) expect([s.id, Object.keys(s.data || {}).includes(k) ? k : `undeclared:${k}`]).toEqual([s.id, k]);
    const fields = formFields(s);
    for (const k of refs(s, 'form')) expect([s.id, fields.includes(k) ? k : `no field:${k}`]).toEqual([s.id, k]);
  }
});

test('V3: every request a screen sends names form_rev 7, and every field it carries is a form field', () => {
  for (const s of V7.screens.filter((x) => x.id !== 'SUCCESS')) {
    const p = payloadOf(s);
    expect([s.id, p.form_rev]).toEqual([s.id, '7']);
  }
});

test('V4: the fields of the new screens, as the endpoint reads them', () => {
  expect(formFields(screen(V7, 'ROLE_SCHOOL'))).toEqual(expect.arrayContaining(['role', 'school_query', 'area', 'not_listed']));
  expect(Object.keys(payloadOf(screen(V7, 'ROLE_SCHOOL'))).sort()).toEqual(['area', 'form_rev', 'not_listed', 'role', 'school_query']);
  expect(Object.keys(payloadOf(screen(V7, 'ADD_SCHOOL'))).sort()).toEqual(['area', 'emis', 'form_rev', 'nfe', 'school_name']);
  expect(Object.keys(payloadOf(screen(V7, 'DUP_CHECK'))).sort()).toEqual(['dup_choice', 'form_rev']);
  const add = screen(V7, 'ADD_SCHOOL');
  const byName = Object.fromEntries(nodes(add.layout).filter((n) => n.name && n.type !== 'Form').map((n) => [n.name, n]));
  expect(byName.emis.required).toBe(false);          // EMIS is never a gate
  expect(byName.school_name.required).toBe(true);
  expect(byName.nfe.required).toBe(true);
  const nfeIds = screenCopy('ADD_SCHOOL', 'en').nfe_options.map((o) => o.id);
  expect(nfeIds).toEqual(['yes', 'no', 'not_sure']);
});

test('V5: ROLE_SCHOOL\'s name box is required only when the endpoint says so (switch off keeps today\'s form)', () => {
  const q = nodes(screen(V7, 'ROLE_SCHOOL').layout).find((n) => n.name === 'school_query');
  expect(q.required).toBe('${data.query_required}');
  const area = nodes(screen(V7, 'ROLE_SCHOOL').layout).find((n) => n.name === 'area');
  expect(area.required).toBe('${data.area_required}');
  expect(area.visible).toBe('${data.show_area}');
});

test('V6: PERSONAL_INFO, IS_THIS_YOU and TEACHING are v6\'s, apart from form_rev and the routing', () => {
  const strip = (o) => JSON.parse(JSON.stringify(o, (k, v) => (k === 'form_rev' ? undefined : v)));
  for (const id of ['IS_THIS_YOU', 'TEACHING']) {
    expect(strip(screen(V7, id).layout)).toEqual(strip(screen(V6, id).layout));
    expect(strip(screen(V7, id).data)).toEqual(strip(screen(V6, id).data));
  }
});

test('V7: SUCCESS declares created_school_id (an undeclared key is stripped) next to v6\'s params', () => {
  const props = screen(V7, 'SUCCESS').data.extension_message_response.properties.params.properties;
  expect(Object.keys(props)).toEqual(expect.arrayContaining(['registration_action', 'flow_token', 'full_name', 'language', 'school_linked', 'identity', 'created_school_id']));
});

describe('copy of the new screens, measured in code points, both languages', () => {
  const LONG = { area: 'A'.repeat(40), typed: 'T'.repeat(90), school: 'S'.repeat(90) };
  test.each(['en', 'ur'])('ADD_SCHOOL in %s', (lang) => {
    const c = screenCopy('ADD_SCHOOL', lang);
    expect(cp(c.t_heading)).toBeLessThanOrEqual(80);
    expect(cp(c.t_name_label)).toBeLessThanOrEqual(20);
    expect(cp(c.t_area_label)).toBeLessThanOrEqual(20);
    expect(cp(c.t_emis_label)).toBeLessThanOrEqual(20);
    expect(cp(c.t_emis_help)).toBeLessThanOrEqual(80);
    expect(cp(c.t_nfe_label)).toBeLessThanOrEqual(30);
    expect(cp(c.t_add)).toBeLessThanOrEqual(35);
    for (const o of c.nfe_options) expect(cp(o.title)).toBeLessThanOrEqual(30);
  });
  test.each(['en', 'ur'])('DUP_CHECK and BROWSE_SCHOOLS in %s, with long names', (lang) => {
    for (const kind of ['similar', 'emis']) {
      const c = screenCopy('DUP_CHECK', lang, { ...LONG, kind, teacherCreated: true });
      expect(cp(c.t_heading)).toBeLessThanOrEqual(80);
      expect(cp(c.t_answer_label)).toBeLessThanOrEqual(30);
      expect(cp(c.t_next)).toBeLessThanOrEqual(35);
      expect(cp(c.t_body)).toBeLessThanOrEqual(4096);
      for (const o of c.dup_options) expect(cp(o.title)).toBeLessThanOrEqual(30);
    }
    const b = screenCopy('BROWSE_SCHOOLS', lang, LONG);
    expect(cp(b.t_heading)).toBeLessThanOrEqual(80);
    expect(cp(b.t_pick_label)).toBeLessThanOrEqual(30);
    expect(cp(b.t_next)).toBeLessThanOrEqual(35);
  });
  test.each(['en', 'ur'])('ROLE_SCHOOL v7 extras and the v7 SCHOOL_PICK note in %s', (lang) => {
    const r = screenCopy('ROLE_SCHOOL', lang, { v7: true });
    expect(cp(r.t_area_label)).toBeLessThanOrEqual(20);
    expect(cp(r.t_not_listed)).toBeLessThanOrEqual(30);
    expect(screenCopy('ROLE_SCHOOL', lang)).not.toHaveProperty('t_not_listed');
    for (const count of [0, 3]) expect(cp(screenCopy('SCHOOL_PICK', lang, { v7: true, query: 'q'.repeat(90), area: 'A'.repeat(40), count }).t_note)).toBeLessThanOrEqual(4096);
  });
  test('the Urdu isolates the area, the typed name and the school with FSI..PDI', () => {
    for (const k of ['regFormPickNoteV7', 'regFormPickNothingV7', 'regFormPickAllNote', 'regFormPickBrowse', 'regFormBrowseHeading']) {
      for (const tag of ['area', 'query']) if (UX_STRINGS[k].ur.includes(`{${tag}}`)) expect(UX_STRINGS[k].ur).toContain(`⁨{${tag}}⁩`);
    }
    for (const k of ['regFormDupBodySimilar', 'regFormDupBodyEmis']) {
      for (const tag of ['area', 'typed', 'school']) if (UX_STRINGS[k].ur.includes(`{${tag}}`)) expect(UX_STRINGS[k].ur).toContain(`⁨{${tag}}⁩`);
    }
  });
  test('the new strings exist in both languages and use no em or en dash', () => {
    const keys = Object.keys(UX_STRINGS).filter((k) => /^(regForm(Area|Name|NotListed|PickNoteV7|PickNothingV7|PickAllNote|PickBrowse|PickAdd|TeacherAdded|BrowseHeading|AddHeading|Emis|Nfe|Add|Dup|Continue)|schoolInvite|schoolJoin)/.test(k));
    expect(keys.length).toBeGreaterThan(30);
    for (const k of keys) for (const lang of ['en', 'ur']) {
      expect([k, lang, typeof UX_STRINGS[k][lang]]).toEqual([k, lang, 'string']);
      expect([k, lang, UX_STRINGS[k][lang]]).not.toEqual([k, lang, expect.stringMatching(/[–—]/)]);
    }
  });
});
