'use strict';
/**
 * User management: an admin adds, edits, deactivates and reactivates schools. A school is never deleted.
 * Validation, areas and the duplicate gate are the registration form's (schools/school-create.service).
 * History: schools_history_trigger, attributed by asAdmin. Rules: docs/features/user-management.md
 */
const Create = require('../schools/school-create.service');
const Search = require('../schools/school-search.service');
const { db, no, rows, one, asAdmin, emisOf, loadSchool } = require('./admin-db');

const SOURCE = 'admin_created';

/** Name and EMIS cleaned by the registration form's rules, or the refusal. */
function checked(name, emis) {
  const v = Create.validate({ name, emis, nfe: 'not_sure' });
  return v.ok ? v : no(v.field === 'emis' ? 'invalid_emis' : 'invalid_name');
}

/** The write, with the table's two unique indexes (EMIS; name in a region) read as "already there". */
async function write(q) {
  try {
    const [row] = await rows(q.select('id'));
    if (!row) throw new Error('school not written');
    Search._resetCache();
    return { ok: true, schoolId: row.id };
  } catch (e) {
    if (e.code === '23505') return no(/emis/i.test(e.message) ? 'duplicate_emis' : 'duplicate_name');
    throw e;
  }
}

const createSchool = ({ actorUserId, name, emis, areaId, confirmSimilar }) => asAdmin(actorUserId, async () => {
  const v = checked(name, emis);
  if (!v.ok) return v;
  const area = await Create.areaById(areaId);
  if (!area) return no('invalid_area');
  const dup = await Create.checkDuplicate({ name: v.name, emis: v.emis, area, includeTest: true });
  if (dup.kind === 'emis') return no('duplicate_emis', { schoolName: dup.school.name });
  if (dup.kind === 'similar' && confirmSimilar !== true) return no('similar', { schoolName: dup.school.name });
  return write(db().from('schools').insert({
    name: v.name, emis: v.emis, region: area.region, district: area.district, is_active: true, source_system: SOURCE,
    is_probable_test: Create.looksLikeTest(v.name), created_by_user_id: actorUserId,
    possible_duplicate_of: dup.kind === 'similar' ? dup.school.id : null,
  }));
});

const editSchool = ({ actorUserId, schoolId, changes: c = {} }) => asAdmin(actorUserId, async () => {
  const school = await loadSchool(schoolId);
  if (!school) return no('school_not_found');
  const patch = {};
  if (c.name !== undefined) {
    const v = checked(c.name, '');
    if (!v.ok) return v;
    if (v.name !== school.name) patch.name = v.name;
  }
  if (c.areaId !== undefined) {
    const area = await Create.areaById(c.areaId);
    if (!area) return no('invalid_area');
    if (area.region !== school.region || (area.district && area.district !== school.district)) Object.assign(patch, { region: area.region, district: area.district });
  }
  if (c.emis !== undefined && String(c.emis).trim() !== (emisOf(school) || '')) {
    const v = checked('Any name', c.emis);
    if (!v.ok) return v;
    // Coach records are keyed on the EMIS, so it is set once, and only while no coach holds the school.
    if (emisOf(school) || await one(db().from('leader_schools').select('id').eq('school_id', school.id))) return no('emis_fixed');
    const twin = await one(db().from('schools').select('id, name').eq('emis', v.emis));
    if (twin) return no('duplicate_emis', { schoolName: twin.name });
    patch.emis = v.emis;
  }
  if (!Object.keys(patch).length) return { ok: true, schoolId: school.id, changed: [] };
  const out = await write(db().from('schools').update({ ...patch }).eq('id', school.id));
  if (!out.ok) return out;
  // The coach's school list shows its own copy of the name.
  if (patch.name) await rows(db().from('leader_schools').update({ school_name: patch.name }).eq('school_id', school.id).select('id'));
  return { ...out, changed: Object.keys(patch) };
});

const counted = async (q) => {
  const { count, error } = await q;
  if (error) throw new Error(error.message);
  return count || 0;
};
const HEAD = { count: 'exact', head: true };
const peopleAt = (id) => counted(db().from('users').select('id', HEAD).eq('school_id', id).is('deleted_at', null));
const coachesAt = (id) => counted(db().from('leader_schools').select('id', HEAD).eq('school_id', id));

const setSchoolActive = ({ actorUserId, schoolId, active }) => asAdmin(actorUserId, async () => {
  const school = await loadSchool(schoolId);
  if (!school) return no('school_not_found');
  if (school.merged_into_id) return no('school_merged');
  if (!active) {
    const [people, coaches] = await Promise.all([peopleAt(school.id), coachesAt(school.id)]);
    if (people || coaches) return no('has_people', { people, coaches });
  }
  return write(db().from('schools').update({ is_active: active === true }).eq('id', school.id));
});

/** The sectors and districts a school can be in. */
const listAreas = ({ actorUserId }) => asAdmin(actorUserId, async () => (
  { ok: true, areas: (await Create.listAreas()).map(({ id, title, region, district }) => ({ id, title, region, district })) }));

module.exports = { listAreas, createSchool, editSchool, setSchoolActive };
