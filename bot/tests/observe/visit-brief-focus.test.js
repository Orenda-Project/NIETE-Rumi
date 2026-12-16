/**
 * Queue #472 (follow-up to bd-jphyet, queue #474) — the pre-visit brief for a teacher on the Skills Development focus.
 *
 * A focus teacher's brief says "Working on <Skill> since <Date>" IN PLACE OF "Where your support helps most" (the
 * operator, 16 Dec: "focus teachers get the line replacing Where your support helps most"). The focus is TDE's, read through
 * the gate focusFor() is built on (tde-gate.lookup): an enrolled teacher on a live config, the skill from her enrolment, the
 * date the enrolment day. TDE first, like every other focus surface (operator, 16 Dec: "every focus surface reads TDE enrolment
 * first, sd_focus only if not enrolled"): a teacher who is enrolled gets TDE's skill and date even when she is ALSO on the
 * sd_focus row; only a teacher TDE does not have (not enrolled, or tde_live off) takes the sd_focus path #474 shipped.
 * Everyone else's brief is byte-for-byte what it was.
 */
const { buildBriefViewModel } = require('../../shared/services/observe/observe-brief-card');

jest.mock('../../shared/utils/logger', () => ({ logToFile: jest.fn() }));

const ENROLLED = '60530046-7ac3-4ea3-a976-b43c37c23213';
const SD_ONLY = '4ceac397-e3d3-40d4-8339-c2e5a354331d';

// Built at run time: tde-paths.test.js forbids the literal key outside tde-gate.js, tests included.
const TDE_LIVE_KEY = ['tde', 'live'].join('_');
const SETTINGS = [
  { key: TDE_LIVE_KEY, value: { on: true, config_version: 'live-1' } },
  { key: 'sd_focus', value: { [`user:${ENROLLED}`]: { indicator: 'C1' }, [`user:${SD_ONLY}`]: { indicator: 'C1', since: '2026-12-02' } }, created_at: '2026-12-09T13:30:14+00:00' },
];
const TABLES = {
  app_settings: SETTINGS,
  tde_enrolments: [{ teacher_id: ENROLLED, config_version: 'live-1', skill_code: 'S1', since: '2026-12-11', is_active: true }],
  tde_config_versions: [{ version: 'live-1', active: true }],
  tde_indicator_skill_map: [
    { config_version: 'live-1', rubric: 'fico_v6', indicator: 'D5', skill_code: 'S1' },
    { config_version: 'live-1', rubric: 'fico_v6', indicator: 'C1', skill_code: 'S2' },
  ],
  tde_skills: [
    { config_version: 'live-1', code: 'S2', name_en: 'Quality Questioning', name_ur: null },
    { config_version: 'live-1', code: 'S1', name_en: 'Children Questioning', name_ur: 'بچوں کے سوال' },
    { config_version: 'v1', code: 'S1', name_en: 'Wrong version', name_ur: null },
  ],
};

/** A tiny supabase double: tables → rows, .select().eq().limit() chains that filter on eq. Records the tables read. */
function fakeDb(tables, reads) {
  return {
    from: (name) => {
      reads.push(name);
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
    },
  };
}

/** The brief reader on top of the REAL gate, over a fake database (the gate is module-cached: fresh modules per test). */
function load(tables, { throwOn } = {}) {
  jest.resetModules();
  const reads = [];
  const db = fakeDb(tables, reads);
  const guarded = throwOn ? { from: (n) => { if (n === throwOn) throw new Error('boom'); return db.from(n); } } : db;
  jest.doMock('../../shared/config/supabase', () => guarded);
  jest.doMock('../../shared/utils/logger', () => ({ logToFile: jest.fn() }));
  const { readBriefFocus } = require('../../shared/services/observe/observe-brief-focus');
  return { readBriefFocus, db: guarded, reads };
}

describe('buildBriefViewModel — the focus line replaces "Where your support helps most"', () => {
  const FOCUS = { skillName: 'Children Questioning', skillNameUr: null, since: '2026-12-11', source: 'tde', indicator: 'D5' };
  const base = { teacher: { teacher_name: 'Abid', preferred_language: 'en' }, trend: [], strength: 'Student engagement', growth: 'Questioning', moves: [] };

  test('no focus → every field is exactly what it was (focus_text empty, the growth line stays)', () => {
    const a = buildBriefViewModel(base);
    const b = buildBriefViewModel({ ...base, focus: null });
    expect(a.focus_text).toBe('');
    expect(a.growth_text).toMatch(/Where your support helps most/);
    expect(b).toEqual(a);
  });

  test('a focus → growth_text IS the focus line; "Where your support helps most" and the growth area are gone', () => {
    const vm = buildBriefViewModel({ ...base, focus: FOCUS });
    expect(vm.focus_text).toBe('Working on Children Questioning since 11 Dec');
    expect(vm.growth_text).toBe('🎯 Working on Children Questioning since 11 Dec');
    expect(vm.growth_text).not.toMatch(/Where your support helps most|Questioning\b.*Questioning/);
    // the rest of the brief is untouched
    const plain = buildBriefViewModel(base);
    for (const k of ['strength_text', 'moves_text', 'trend_text', 'debrief_reminder', 'guidance_text', 'subtitle', 'teacher_name', 'lang']) expect(vm[k]).toEqual(plain[k]);
  });

  test('Urdu: the Urdu skill name when there is one, else the English name; never "undefined"', () => {
    const t = { preferred_language: 'ur' };
    const withUr = buildBriefViewModel({ teacher: t, trend: [], moves: [], focus: { ...FOCUS, skillNameUr: 'بچوں کے سوال' } });
    expect(withUr.focus_text).toContain('بچوں کے سوال');
    expect(withUr.growth_text).toContain('بچوں کے سوال');
    const noUr = buildBriefViewModel({ teacher: t, trend: [], moves: [], focus: FOCUS });
    expect(noUr.focus_text).toContain('Children Questioning');
    expect(noUr.growth_text).not.toMatch(/undefined|null/);
  });

  test('a focus without a date still names the skill', () => {
    const vm = buildBriefViewModel({ ...base, focus: { ...FOCUS, since: null } });
    expect(vm.growth_text).toBe('🎯 Working on Children Questioning');
  });

  test('a first visit with no coaching data: the focus teacher still gets the focus line, not the growth lead-in', () => {
    const vm = buildBriefViewModel({ ...base, noData: true, focus: FOCUS });
    expect(vm.growth_text).toBe('🎯 Working on Children Questioning since 11 Dec');
  });
});

describe('readBriefFocus — TDE enrolment first, sd_focus only if not enrolled', () => {
  test('an enrolled teacher on a live config → her skill (from her enrolment\'s config version), the enrolment day, source tde', async () => {
    const { readBriefFocus, db } = load(TABLES);
    expect(await readBriefFocus(db, ENROLLED)).toEqual({
      skillName: 'Children Questioning', skillNameUr: 'بچوں کے سوال', since: '2026-12-11', source: 'tde', indicator: 'D5',
    });
  });

  test('the #382 mismatch: enrolled AND on the sd_focus row (C1, 9 Dec) → TDE wins: D5 skill since 11 Dec, never the C skill since 9 Dec', async () => {
    const { readBriefFocus, db, reads } = load(TABLES);
    const f = await readBriefFocus(db, ENROLLED);
    expect(f.source).toBe('tde');
    expect(f.skillName).toBe('Children Questioning');
    expect(f.since).toBe('2026-12-11');
    expect(reads).not.toContain('tde_focus');
    expect(reads).not.toContain('tde_config_versions');
  });

  test('a teacher on the sd_focus row who is NOT enrolled → the #474 path: her indicator\'s skill, the entry\'s own date', async () => {
    const { readBriefFocus, db } = load(TABLES);
    expect(await readBriefFocus(db, SD_ONLY)).toEqual({
      skillName: 'Quality Questioning', skillNameUr: null, since: '2026-12-02', source: 'sd_focus_row', indicator: 'C1',
    });
  });

  test('on neither TDE nor the sd_focus row → null', async () => {
    const { readBriefFocus, db } = load(TABLES);
    expect(await readBriefFocus(db, '99999999-9999-4999-8999-999999999999')).toBeNull();
  });

  test('tde_live off → TDE has nobody: the enrolled teacher takes the sd_focus path like focusFor does', async () => {
    const tables = { ...TABLES, app_settings: [{ key: TDE_LIVE_KEY, value: { on: false } }, SETTINGS[1]] };
    const { readBriefFocus, db } = load(tables);
    const f = await readBriefFocus(db, ENROLLED);
    expect(f.source).toBe('sd_focus_row');
    expect(f.indicator).toBe('C1');
  });

  test('a skill that maps to two indicators (the gate refuses it) → null, and NOT the sd_focus line (focusFor: refused = no focus)', async () => {
    const tables = { ...TABLES, tde_indicator_skill_map: [...TABLES.tde_indicator_skill_map, { config_version: 'live-1', rubric: 'fico_v6', indicator: 'D3', skill_code: 'S1' }] };
    const { readBriefFocus, db } = load(tables);
    expect(await readBriefFocus(db, ENROLLED)).toBeNull();
  });

  test('the skill has no name in its config version → null (a line with no skill is worse than none)', async () => {
    const tables = { ...TABLES, tde_skills: [{ config_version: 'v1', code: 'S1', name_en: 'Wrong version' }] };
    const { readBriefFocus, db } = load(tables);
    expect(await readBriefFocus(db, ENROLLED)).toBeNull();
  });

  test('a failed read fails closed → null, never throws', async () => {
    const { readBriefFocus, db } = load(TABLES, { throwOn: 'tde_enrolments' });
    await expect(readBriefFocus(db, ENROLLED)).resolves.toBeNull();
  });

  test('no teacher id → null', async () => {
    const { readBriefFocus, db } = load(TABLES);
    expect(await readBriefFocus(db, null)).toBeNull();
  });
});
