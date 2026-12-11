'use strict';
/**
 * A teacher adds her own school (bd-d2bdah). Used by the registration Flow's add-your-school screens, behind the
 * school_create_in_flow switch (school-create.flags).
 *
 *   listAreas()          the sectors (and Gilgit-Baltistan districts) a school can be in, read from the schools table
 *   areaById(id)         an area id from the phone, looked up and never trusted
 *   validate(input)      what she typed, cleaned, or the field that is wrong
 *   checkDuplicate(...)  the hard gate: the SAME rows the table holds now (never the search cache), same EMIS anywhere,
 *                        a similar name inside her area (school-match)
 *   createSchool(...)    the row, with its sector, type, author and provenance; re-checks nothing about duplicates:
 *                        the caller has run the gate and decided
 *
 * A school she adds is a normal row of `schools`: it is searched, picked, attached to a coach and counted like any other,
 * and tagged by source_system = 'teacher_created', created_by_user_id and a NULL reviewed_at until a reviewer sees it.
 */
const supabase = require('../../config/supabase');
const { logToFile } = require('../../utils/logger');
const Match = require('./school-match');
const Search = require('./school-search.service');

const GB_REGION = 'Gilgit-Baltistan';
const AREAS_TTL_MS = 5 * 60 * 1000;
const NAME_MIN = 3;
const NAME_MAX = 80;
const SOURCE = 'teacher_created';
const COLUMNS = 'id, name, region, district, emis, is_active, is_probable_test, merged_into_id, source_system, school_type';

let areasCache = { at: 0, areas: null };

const cut = (s, n) => { const a = [...String(s || '')]; return a.length <= n ? a.join('') : `${a.slice(0, n - 1).join('')}…`; };

// A school a test number added is marked is_probable_test; another test number's duplicate gate still has to see it.
const testMade = (r) => r && r.is_probable_test === true && r.source_system === SOURCE;

const realRow = (r) => r && r.name && r.is_active !== false && r.is_probable_test !== true && !r.merged_into_id
  && !/^NFE - /.test(r.name) && r.source_system !== 'rumi_qa';

/** The areas, in a Flow dropdown's shape plus the fields needed to write a row: {id, title, region, district}. */
async function listAreas({ force = false } = {}) {
  if (!force && areasCache.areas && Date.now() - areasCache.at < AREAS_TTL_MS) return areasCache.areas;
  const { data, error } = await supabase.from('schools').select(COLUMNS);
  if (error) {
    logToFile('⚠️ school create: could not read the areas', { error: error.message }, 'warn');
    return areasCache.areas || [];
  }
  const seen = new Map();
  for (const r of data || []) {
    if (!realRow(r) || !r.region) continue;
    if (r.region === GB_REGION) {
      if (!r.district) continue;
      seen.set(`d:${r.district}`, { id: `d:${r.district}`, title: cut(`GB · ${r.district}`, 30), region: GB_REGION, district: r.district });
    } else {
      seen.set(`r:${r.region}`, { id: `r:${r.region}`, title: cut(r.region, 30), region: r.region, district: null });
    }
  }
  const areas = [...seen.values()].sort((a, b) => (a.title > b.title ? 1 : -1));
  areasCache = { at: Date.now(), areas };
  return areas;
}

async function areaById(id) {
  const key = String(id == null ? '' : id).trim();
  if (!key) return null;
  return (await listAreas()).find((a) => a.id === key) || null;
}

const TEST_NAME = /(^|[^a-z])(test|testing|demo|sample|dummy|zz+)([^a-z]|$)/i;
function looksLikeTest(name) { return TEST_NAME.test(String(name || '')); }

/**
 * What she typed, cleaned. { ok:true, name, emis, schoolType } or { ok:false, field }.
 * emis is optional: empty → null; otherwise digits only, at least 3.
 */
function validate({ name, emis, nfe } = {}) {
  const clean = String(name == null ? '' : name).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  const len = [...clean].length;
  if (len < NAME_MIN || len > NAME_MAX || /^[\d\s./-]+$/.test(clean)) return { ok: false, field: 'name' };
  const rawEmis = String(emis == null ? '' : emis).trim();
  let cleanEmis = null;
  if (rawEmis) {
    const d = rawEmis.replace(/[\s#-]/g, '');
    if (!/^\d{3,12}$/.test(d)) return { ok: false, field: 'emis' };
    cleanEmis = d;
  }
  if (!['yes', 'no', 'not_sure'].includes(nfe)) return { ok: false, field: 'nfe' };
  return { ok: true, name: clean, emis: cleanEmis, schoolType: nfe === 'yes' ? 'nfe' : nfe === 'no' ? 'formal' : null };
}

/** Fresh rows of one area (and, for Gilgit-Baltistan, one district): what a duplicate is compared with. */
async function rowsInArea(area, { includeTest = false } = {}) {
  let q = supabase.from('schools').select(COLUMNS).eq('region', area.region);
  if (area.district) q = q.eq('district', area.district);
  const { data, error } = await q;
  if (error) throw new Error(error.message || 'schools read failed');
  return (data || []).filter((r) => realRow(r) || (includeTest && testMade(r) && r.is_active !== false && !r.merged_into_id));
}

/**
 * The duplicate gate. { kind:'emis'|'similar'|'none', school?, others? }.
 * Throws when the table cannot be read: the caller must not create a school it could not compare.
 */
async function checkDuplicate({ name, emis, area, includeTest = false }) {
  const rows = await rowsInArea(area, { includeTest });
  const digits = Match.digitsOf(emis);
  if (digits) {
    const { data, error } = await supabase.from('schools').select(COLUMNS).eq('emis', digits);
    if (error) throw new Error(error.message || 'schools read failed');
    const hit = (data || []).find((r) => (r.is_probable_test !== true || (includeTest && testMade(r))) && !r.merged_into_id);
    if (hit) return { kind: 'emis', school: hit };
  }
  return Match.findDuplicate(rows, { name, emis: '' });
}

async function countCreatedBy(userId) {
  if (!userId) return 0;
  const { data } = await supabase.from('schools').select('id').eq('created_by_user_id', userId);
  return (data || []).length;
}

/**
 * Write the school. The caller has run checkDuplicate and decided; the table's own unique (name, region) is the last
 * guard against two teachers adding the same name in the same second.
 * @returns {Promise<{ok:true, school}|{ok:false, reason:'invalid', field}|{ok:false, reason:'exists', school}|{ok:false, reason:'error'}>}
 */
async function createSchool({ user, name, emis, nfe, area, possibleDuplicateOf = null }) {
  const v = validate({ name, emis, nfe });
  if (!v.ok) return { ok: false, reason: 'invalid', field: v.field };
  if (!area || !area.region) return { ok: false, reason: 'invalid', field: 'area' };
  if (!user || !user.id) return { ok: false, reason: 'error' };

  const row = {
    name: v.name,
    region: area.region,
    district: area.district || null,
    emis: v.emis,
    school_type: v.schoolType,
    source_system: SOURCE,
    is_active: true,
    is_probable_test: Boolean(user.is_test_user) || looksLikeTest(v.name),
    created_by_user_id: user.id,
    possible_duplicate_of: possibleDuplicateOf || null,
  };
  const { data, error } = await supabase.from('schools').insert(row).select(COLUMNS).single();
  if (error) {
    if (error.code === '23505') {
      const { data: found } = await supabase.from('schools').select(COLUMNS).eq('name', v.name).eq('region', area.region).maybeSingle();
      if (found) return { ok: false, reason: 'exists', school: found };
    }
    logToFile('⚠️ school create: insert failed', { userId: user.id, error: error.message, code: error.code || null }, 'warn');
    return { ok: false, reason: 'error' };
  }
  Search._resetCache();
  logToFile('🏫 school created in the registration flow', { userId: user.id, schoolId: data.id, region: area.region, schoolType: v.schoolType, flaggedDuplicate: Boolean(possibleDuplicateOf), probableTest: row.is_probable_test });
  return { ok: true, school: data };
}

module.exports = {
  listAreas, areaById, validate, checkDuplicate, createSchool, countCreatedBy, looksLikeTest, rowsInArea,
  NAME_MIN, NAME_MAX, SOURCE, _resetCache: () => { areasCache = { at: 0, areas: null }; },
};
