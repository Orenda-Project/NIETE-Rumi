/**
 * Gilgit-Baltistan sees NIETE trainings only: Oxbridge (GBTLA) and Beaconhouse (AI-Powered Subject Pedagogy)
 * are hidden for the GB region, on every surface that turns assignments -> scopes into a training list.
 *
 * THE RULE (one place: bot/shared/services/training/region-vendor-gate.rules.js)
 *   - by REGION (region.service: 'gb' = registry organization 'moawin', or the GB import source), never per user;
 *   - hide, never delete: assignments, progress, attempts and certificates stay as they are, and earned work does
 *     NOT bring the provider back (the operator's word: GB should only see NIETE);
 *   - ICT is untouched; GB sees NIETE only (the operator, 15 Dec: I-SAPS as well);
 *   - fails open: a read that errors leaves the list as it was.
 *
 * Made-up data only (public repo).
 */
const Rules = require('../../bot/shared/services/training/region-vendor-gate.rules');
const { gateTeacherScopes } = require('../../bot/shared/services/training/vendor-band-gate.service');

let tableStates;
function makeChain(tableName) {
  const state = tableStates[tableName] || {};
  const filters = [];
  const run = () => {
    let rows = state.rows || [];
    for (const [col, val] of filters) {
      if (val && typeof val === 'object' && Array.isArray(val.in)) rows = rows.filter(r => val.in.includes(r[col]));
      else rows = rows.filter(r => r[col] === val);
    }
    return rows;
  };
  const chain = {};
  chain.select = () => chain;
  chain.eq = (c, v) => { filters.push([c, v]); return chain; };
  chain.in = (c, v) => { filters.push([c, { in: v }]); return chain; };
  ['neq', 'gt', 'gte', 'lt', 'lte', 'like', 'ilike', 'is', 'not', 'or', 'order', 'limit', 'range', 'filter', 'contains']
    .forEach(m => { chain[m] = () => chain; });
  chain.maybeSingle = async () => (state.error ? { data: null, error: state.error } : { data: run()[0] || null, error: null });
  chain.single = chain.maybeSingle;
  chain.then = (resolve, reject) =>
    Promise.resolve(state.error ? { data: null, error: state.error } : { data: run(), error: null }).then(resolve, reject);
  return chain;
}
const supabase = { from: (t) => makeChain(t) };

const U = 'u-1';
const SCOPES = [
  { program_id: 'p-prim', vendor_id: 'v-niete', level_ids: null },
  { program_id: 'p-mh', vendor_id: 'v-niete', level_ids: [3, 4] },
  { program_id: 'p-mh', vendor_id: 'v-isaps', level_ids: null },
  { program_id: 'p-mh', vendor_id: 'v-bh', level_ids: null },
  { program_id: 'p-mh', vendor_id: 'v-ox', level_ids: null },
  { program_id: 'p-std', vendor_id: 'v-ox', level_ids: null },
];
const vendorsOf = (rows) => [...new Set(rows.map(r => r.vendor_id))].sort();

function seed({ user, work = false }) {
  tableStates = {
    users: { rows: [{ id: U, role: 'teacher', teacher_level: ['MIDDLE', 'HIGH'], ...user }] },
    region_features: { rows: [
      { region: 'sihala', organization: 'niete', display_name: 'Sihala', is_active: true, sort_order: 1 },
      { region: 'gilgit-baltistan', organization: 'moawin', display_name: 'Gilgit-Baltistan', is_active: true, sort_order: 9 },
    ] },
    training_vendors: { rows: [
      { id: 'v-niete', key: 'TALEEMABAD' }, { id: 'v-isaps', key: 'ISAPS' },
      { id: 'v-bh', key: 'BEACONHOUSE' }, { id: 'v-ox', key: 'OXBRIDGE' },
    ] },
    training_programs: { rows: [
      { id: 'p-prim', key: 'niete_primary' }, { id: 'p-mh', key: 'niete_middle_high' }, { id: 'p-std', key: 'niete_standard' },
    ] },
    training_levels: { rows: [{ id: 40, vendor_id: 'v-bh' }, { id: 50, vendor_id: 'v-ox' }] },
    training_courses: { rows: [{ id: 400, level_id: 40 }, { id: 500, level_id: 50 }] },
    training_modules: { rows: [{ id: 4000, course_id: 400 }, { id: 5000, course_id: 500 }] },
    teacher_training_progress: { rows: work ? [{ user_id: U, module_id: 4000 }, { user_id: U, module_id: 5000 }] : [] },
    training_certificates: { rows: [] },
    training_assessment_attempts: { rows: [] },
  };
  require('../../bot/shared/services/region-registry')._clearCache();
}

describe('region-vendor-gate.rules (pure)', () => {
  test('GB hides Oxbridge, Beaconhouse and I-SAPS; ICT and unknown hide nothing', () => {
    expect([...Rules.hiddenVendorKeys('gb')].sort()).toEqual(['BEACONHOUSE', 'ISAPS', 'OXBRIDGE']);
    expect([...Rules.hiddenVendorKeys('ict')]).toEqual([]);
    expect([...Rules.hiddenVendorKeys('unknown')]).toEqual([]);
    expect([...Rules.hiddenVendorKeys(undefined)]).toEqual([]);
  });
  test('NIETE (and its archive) are never hidden for GB', () => {
    const hidden = Rules.hiddenVendorKeys('gb');
    expect(hidden.has('ISAPS')).toBe(true);
    expect(hidden.has('TALEEMABAD')).toBe(false);
    expect(hidden.has('TALEEMABAD_LEGACY')).toBe(false);
  });
  test('dropHiddenScopes keeps the same array when nothing is hidden', () => {
    const vendorKeyById = new Map([['v-niete', 'TALEEMABAD'], ['v-ox', 'OXBRIDGE']]);
    const rows = [{ vendor_id: 'v-niete' }];
    expect(Rules.dropHiddenScopes({ scopes: rows, vendorKeyById, region: 'gb' })).toBe(rows);
    expect(Rules.dropHiddenScopes({ scopes: [...rows, { vendor_id: 'v-ox' }], vendorKeyById, region: 'ict' }).length).toBe(2);
  });
  test('regionAnswerOf: GB source or a moawin organization is gb; a niete organization is ict', () => {
    expect(Rules.regionAnswerOf({ source: 'main_rumi_gb' })).toBe('gb');
    expect(Rules.regionAnswerOf({ organization: 'moawin' })).toBe('gb');
    expect(Rules.regionAnswerOf({ organization: 'niete' })).toBe('ict');
    expect(Rules.regionAnswerOf({})).toBe('unknown');
  });
});

describe('gateTeacherScopes — region rule', () => {
  test('a GB teacher (region value) sees NIETE only', async () => {
    seed({ user: { region: 'Gilgit-Baltistan' } });
    const out = await gateTeacherScopes(supabase, U, SCOPES);
    expect(vendorsOf(out)).toEqual(['v-niete']);
  });
  test('a GB teacher with no region value but the GB import source is hidden too', async () => {
    seed({ user: { region: null, source: 'main_rumi_gb' } });
    expect(vendorsOf(await gateTeacherScopes(supabase, U, SCOPES))).toEqual(['v-niete']);
  });
  test('earned Beaconhouse / Oxbridge work does not bring them back for GB (and nothing is read as a delete)', async () => {
    seed({ user: { region: 'Gilgit-Baltistan' }, work: true });
    expect(vendorsOf(await gateTeacherScopes(supabase, U, SCOPES))).toEqual(['v-niete']);
    expect(tableStates.teacher_training_progress.rows.length).toBe(2);
  });
  test('I-SAPS handed out by hand (the pilot programme, ungated by band) is hidden for GB too; ICT keeps it', async () => {
    const pilot = [...SCOPES, { program_id: 'p-pilot', vendor_id: 'v-isaps', level_ids: null }];
    seed({ user: { region: 'Gilgit-Baltistan' } });
    tableStates.training_programs.rows.push({ id: 'p-pilot', key: 'niete_isaps_pilot' });
    expect(vendorsOf(await gateTeacherScopes(supabase, U, pilot))).toEqual(['v-niete']);
    seed({ user: { region: 'Sihala' } });
    tableStates.training_programs.rows.push({ id: 'p-pilot', key: 'niete_isaps_pilot' });
    expect(vendorsOf(await gateTeacherScopes(supabase, U, pilot))).toContain('v-isaps');
  });
  test('an ICT teacher keeps every provider (ICT unchanged)', async () => {
    seed({ user: { region: 'Sihala' } });
    expect(vendorsOf(await gateTeacherScopes(supabase, U, SCOPES))).toEqual(['v-bh', 'v-isaps', 'v-niete', 'v-ox']);
  });
  test('a teacher with no region keeps every provider', async () => {
    seed({ user: { region: null } });
    expect(vendorsOf(await gateTeacherScopes(supabase, U, SCOPES))).toEqual(['v-bh', 'v-isaps', 'v-niete', 'v-ox']);
  });
  test('fails open: an unreadable registry leaves the rows as they were', async () => {
    seed({ user: { region: 'Gilgit-Baltistan' } });
    tableStates.region_features = { error: { message: 'boom' } };
    const out = await gateTeacherScopes(supabase, U, SCOPES);
    expect(vendorsOf(out)).toEqual(['v-bh', 'v-isaps', 'v-niete', 'v-ox']);
  });
  test('a coach or principal in GB is hidden the same (the rule is the region, not the role)', async () => {
    seed({ user: { region: 'Gilgit-Baltistan', role: 'principal', teacher_level: null } });
    expect(vendorsOf(await gateTeacherScopes(supabase, U, SCOPES))).toEqual(['v-niete']);
  });
});
