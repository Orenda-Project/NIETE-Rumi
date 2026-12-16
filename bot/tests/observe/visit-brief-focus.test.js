/**
 * bd-jphyet (queue #474) — the pre-visit brief, ported to the coach app, gains ONE line for a teacher on the Skills
 * Development focus: "Working on <Skill> since <Date>", first, read from the Skill Engine (tde_focus), falling back to
 * the sd_focus settings row. Anyone else's brief is byte-for-byte what it was (the WhatsApp Flow never passes a focus).
 */
const { buildBriefViewModel } = require('../../shared/services/observe/observe-brief-card');
const { readBriefFocus } = require('../../shared/services/observe/observe-brief-focus');

const TEACHER = '60530046-7ac3-4ea3-a976-b43c37c23213';
const SD_ROW = {
  key: 'sd_focus',
  value: { [`user:${TEACHER}`]: { report: 'v1', debrief: 'v1', indicator: 'C1' } },
  created_at: '2026-12-09T13:30:14.498382+00:00',
};

const ACTIVE = [{ version: 'v1', active: true }];

/** A tiny supabase double: tables → rows, with .select().eq().in().order().limit() chains that filter by eq/is-not-null. */
function fakeDb(tables) {
  const q = (name) => {
    let rows = (tables[name] || []).slice();
    const chain = {
      select: () => chain,
      eq: (c, v) => { rows = rows.filter((r) => r[c] === v); return chain; },
      not: (c, op, v) => { rows = rows.filter((r) => (op === 'is' && v === null ? r[c] != null : true)); return chain; },
      order: () => chain,
      limit: (n) => { rows = rows.slice(0, n); return chain; },
      then: (res) => res({ data: rows, error: null }),
    };
    return chain;
  };
  return { from: (n) => q(n) };
}

describe('buildBriefViewModel — focus line', () => {
  test('no focus → focus_text is empty and every other field is unchanged', () => {
    const base = buildBriefViewModel({ teacher: { teacher_name: 'Abid' }, trend: [], moves: [] });
    const withNull = buildBriefViewModel({ teacher: { teacher_name: 'Abid' }, trend: [], moves: [], focus: null });
    expect(base.focus_text).toBe('');
    expect(withNull).toEqual(base);
  });

  test('a focus → "Working on <Skill> since <Date>" in English', () => {
    const vm = buildBriefViewModel({
      teacher: { teacher_name: 'Abid', preferred_language: 'en' }, trend: [], moves: [],
      focus: { skillName: 'Ask, listen and respond', since: '2026-12-09T13:30:14.498Z' },
    });
    expect(vm.focus_text).toBe('Working on Ask, listen and respond since 9 Dec');
  });

  test('Urdu: the line is Urdu, carries the skill and a date, and the view is RTL', () => {
    const vm = buildBriefViewModel({
      teacher: { preferred_language: 'ur' }, trend: [], moves: [],
      focus: { skillName: 'سنیں اور جواب دیں', since: '2026-12-09T13:30:14.498Z' },
    });
    expect(vm.rtl).toBe(true);
    expect(vm.focus_text).toContain('سنیں اور جواب دیں');
    expect(vm.focus_text).not.toMatch(/Working on/);
  });

  test('a focus without a date still names the skill, never prints "undefined"', () => {
    const vm = buildBriefViewModel({ teacher: {}, trend: [], moves: [], focus: { skillName: 'Plan and frame the lesson', since: null } });
    expect(vm.focus_text).toBe('Working on Plan and frame the lesson');
  });
});

describe('readBriefFocus — who is on a focus, which skill, since when', () => {
  test('a teacher NOT in sd_focus → null, and the Skill Engine is never read', async () => {
    const from = jest.fn(fakeDb({ app_settings: [SD_ROW] }).from);
    const out = await readBriefFocus({ from }, 'someone-else');
    expect(out).toBeNull();
    expect(from.mock.calls.map((c) => c[0])).not.toContain('tde_focus');
  });

  test('on sd_focus with a Skill Engine focus row → the engine skill and its start date (source engine)', async () => {
    const db = fakeDb({
      app_settings: [SD_ROW], tde_config_versions: ACTIVE,
      tde_focus: [{ teacher_id: TEACHER, skill_code: 'B', since: '2026-12-01T05:00:00Z', config_version: 'v1' }],
      tde_skills: [{ config_version: 'v1', code: 'B', name_en: 'Explain and model', name_ur: null }],
    });
    const out = await readBriefFocus(db, TEACHER);
    expect(out).toMatchObject({ skillName: 'Explain and model', since: '2026-12-01T05:00:00Z', source: 'engine', indicator: 'C1' });
  });

  test('on sd_focus, Skill Engine has no focus row → skill from the indicator map, date = the day the sd_focus row was created, as the debrief notes say (source sd_focus_row)', async () => {
    const db = fakeDb({
      app_settings: [SD_ROW], tde_config_versions: ACTIVE,
      tde_focus: [],
      tde_indicator_skill_map: [{ config_version: 'v1', rubric: 'fico_v6', indicator: 'C1', skill_code: 'C' }],
      tde_skills: [{ config_version: 'v1', code: 'C', name_en: 'Ask, listen and respond', name_ur: null }],
    });
    const out = await readBriefFocus(db, TEACHER);
    expect(out).toMatchObject({ skillName: 'Ask, listen and respond', since: '2026-12-09', source: 'sd_focus_row' });
  });

  test('an entry that carries its own `since` wins over the row date', async () => {
    const row = { ...SD_ROW, value: { [`user:${TEACHER}`]: { indicator: 'C1', since: '2026-12-02' } } };
    const db = fakeDb({
      app_settings: [row], tde_config_versions: ACTIVE, tde_focus: [],
      tde_indicator_skill_map: [{ config_version: 'v1', rubric: 'fico_v6', indicator: 'C1', skill_code: 'C' }],
      tde_skills: [{ config_version: 'v1', code: 'C', name_en: 'Ask, listen and respond' }],
    });
    expect((await readBriefFocus(db, TEACHER)).since).toBe('2026-12-02');
  });

  test('rows of a config version that is not the active one are ignored', async () => {
    const db = fakeDb({
      app_settings: [SD_ROW], tde_config_versions: ACTIVE,
      tde_focus: [{ teacher_id: TEACHER, skill_code: 'B', since: '2026-11-01T05:00:00Z', config_version: 'v0' }],
      tde_indicator_skill_map: [{ config_version: 'v1', rubric: 'fico_v6', indicator: 'C1', skill_code: 'C' }],
      tde_skills: [{ config_version: 'v0', code: 'B', name_en: 'Old' }, { config_version: 'v1', code: 'C', name_en: 'Ask, listen and respond' }],
    });
    expect(await readBriefFocus(db, TEACHER)).toMatchObject({ skillName: 'Ask, listen and respond', source: 'sd_focus_row' });
  });

  test('any read failure → null (the brief simply has no focus line)', async () => {
    const out = await readBriefFocus({ from: () => { throw new Error('boom'); } }, TEACHER);
    expect(out).toBeNull();
  });
});
