'use strict';
/**
 * Review and merge the schools teachers add (bd-d2bdah). The data owner works a queue of unreviewed teacher-created
 * schools: confirm one, fix its name/type/area, or merge it into the school it duplicates. A merge moves the copy's
 * teachers, coach links and invite codes to the kept school, makes the copy inactive and pointing at it, and writes a log
 * row that records exactly what moved, so unmerge puts back only that. Nothing is ever deleted.
 *
 * Reached from the internal API (routes/internal-api.routes.js) and scripts/school-review.js. Not a teacher-facing path.
 */
const supabase = require('../../config/supabase');
const { logToFile } = require('../../utils/logger');
const Search = require('./school-search.service');

const SOURCE = 'teacher_created';
const TYPES = ['nfe', 'formal'];
const COLUMNS = 'id, name, region, district, emis, school_type, source_system, is_active, is_probable_test, merged_into_id, reviewed_at, created_by_user_id, possible_duplicate_of, created_at';
const GB_REGION = 'Gilgit-Baltistan';

const areaOf = (s) => (s.region === GB_REGION && s.district ? `GB · ${s.district}` : s.region || null);
const fail = (reason) => ({ ok: false, reason });

async function readSchool(id) {
  const { data, error } = await supabase.from('schools').select(COLUMNS).eq('id', id).maybeSingle();
  if (error) throw new Error(error.message || 'schools read failed');
  return data || null;
}

/** Unreviewed teacher-created schools, oldest first, with what a reviewer needs to decide. */
async function listQueue({ limit = 200 } = {}) {
  const { data, error } = await supabase.from('schools').select(COLUMNS)
    .eq('source_system', SOURCE).is('reviewed_at', null).is('merged_into_id', null)
    .eq('is_active', true).eq('is_probable_test', false).order('created_at', { ascending: true }).limit(limit);
  if (error) throw new Error(error.message || 'queue read failed');
  const rows = data || [];
  if (!rows.length) return [];

  const ids = rows.map((r) => r.id);
  const creators = [...new Set(rows.map((r) => r.created_by_user_id).filter(Boolean))];
  const dupIds = [...new Set(rows.map((r) => r.possible_duplicate_of).filter(Boolean))];

  const { data: users } = await supabase.from('users').select('id, school_id').in('school_id', ids);
  const teachers = {};
  (users || []).forEach((u) => { teachers[u.school_id] = (teachers[u.school_id] || 0) + 1; });

  let mine = [];
  if (creators.length) {
    const r = await supabase.from('schools').select('id, created_by_user_id, created_at').eq('source_system', SOURCE).in('created_by_user_id', creators);
    mine = r.data || [];
  }
  const dups = {};
  if (dupIds.length) {
    const r = await supabase.from('schools').select('id, name').in('id', dupIds);
    (r.data || []).forEach((d) => { dups[d.id] = { id: d.id, name: d.name }; });
  }
  return rows.map((s) => {
    const theirs = mine.filter((m) => m.created_by_user_id === s.created_by_user_id).sort((a, b) => (a.created_at > b.created_at ? 1 : -1));
    return {
      id: s.id, name: s.name, area: areaOf(s), region: s.region, district: s.district || null, emis: s.emis || null,
      schoolType: s.school_type || null, createdAt: s.created_at, createdByUserId: s.created_by_user_id || null,
      teacherCount: teachers[s.id] || 0,
      possibleDuplicateOf: s.possible_duplicate_of ? dups[s.possible_duplicate_of] || { id: s.possible_duplicate_of, name: null } : null,
      creatorSchoolCount: theirs.length,
      // One school per teacher is the norm: a second one is what a reviewer looks at first.
      secondByCreator: theirs.length > 1 && theirs[0].id !== s.id,
    };
  });
}

/** Confirm a school as real. */
async function markReviewed(id, { by, now = new Date() } = {}) {
  try {
    const s = await readSchool(id);
    if (!s) return fail('not_found');
    if (s.source_system !== SOURCE) return fail('not_teacher_created');
    const { error } = await supabase.from('schools').update({ reviewed_at: now.toISOString() }).eq('id', id);
    if (error) throw new Error(error.message);
    logToFile('🏫 school reviewed', { schoolId: id, by: by || null });
    return { ok: true };
  } catch (e) {
    logToFile('⚠️ school review: mark failed', { schoolId: id, error: e.message }, 'warn');
    return fail('error');
  }
}

/** Fix a school's name, type or area. Her teachers' sector follows an area change. Does not mark it reviewed. */
async function editSchool(id, { name, schoolType, region, district } = {}) {
  try {
    const s = await readSchool(id);
    if (!s) return fail('not_found');
    const cols = {};
    if (name !== undefined) {
      const clean = String(name || '').replace(/\s+/g, ' ').trim();
      if ([...clean].length < 3 || [...clean].length > 80) return fail('invalid_name');
      cols.name = clean;
    }
    if (schoolType !== undefined) {
      if (schoolType !== null && !TYPES.includes(schoolType)) return fail('invalid_type');
      cols.school_type = schoolType;
    }
    if (region !== undefined) cols.region = region || null;
    if (district !== undefined) cols.district = district || null;
    if (!Object.keys(cols).length) return { ok: true, changed: false };
    const { error } = await supabase.from('schools').update(cols).eq('id', id);
    if (error) throw new Error(error.message);
    if (cols.region !== undefined) await supabase.from('users').update({ region: cols.region }).eq('school_id', id);
    Search._resetCache();
    logToFile('🏫 school edited', { schoolId: id, fields: Object.keys(cols) });
    return { ok: true, changed: true };
  } catch (e) {
    logToFile('⚠️ school review: edit failed', { schoolId: id, error: e.message }, 'warn');
    return fail('error');
  }
}

/** Move `table.school_id` from one school to another for the rows that point at it; returns the ids moved. */
async function repoint(table, fromId, intoId, extra = {}) {
  const { data } = await supabase.from(table).select('id').eq('school_id', fromId);
  const ids = (data || []).map((r) => r.id);
  if (!ids.length) return [];
  const { error } = await supabase.from(table).update({ school_id: intoId, ...extra }).in('id', ids).eq('school_id', fromId);
  if (error) throw new Error(`${table}: ${error.message}`);
  return ids;
}

/** Merge a teacher-created copy into the school it duplicates. Reversible with unmerge(logId). */
async function mergeSchool({ fromId, intoId, by } = {}) {
  try {
    if (!fromId || !intoId) return fail('not_found');
    if (fromId === intoId) return fail('same');
    const [from, into] = await Promise.all([readSchool(fromId), readSchool(intoId)]);
    if (!from || !into) return fail('not_found');
    if (from.source_system !== SOURCE) return fail('not_teacher_created');
    if (from.merged_into_id) return fail('already_merged');
    if (into.is_active === false || into.is_probable_test === true || into.merged_into_id) return fail('target_unavailable');

    const movedUsers = await repoint('users', fromId, intoId, { region: into.region || null });
    const movedLeaders = await repoint('leader_schools', fromId, intoId);
    const movedInvites = await repoint('school_invites', fromId, intoId);
    const { error } = await supabase.from('schools')
      .update({ merged_into_id: intoId, is_active: false, reviewed_at: new Date().toISOString() }).eq('id', fromId);
    if (error) throw new Error(error.message);
    const { data: log, error: lerr } = await supabase.from('school_merges').insert({
      from_school_id: fromId, into_school_id: intoId, moved_user_ids: movedUsers, moved_leader_ids: movedLeaders,
      moved_invite_ids: movedInvites, merged_by: by || null,
    }).select('id').single();
    if (lerr) throw new Error(lerr.message);
    Search._resetCache();
    logToFile('🏫 school merged', { fromId, intoId, users: movedUsers.length, leaders: movedLeaders.length, invites: movedInvites.length, by: by || null });
    return { ok: true, logId: log.id, moved: { users: movedUsers.length, leaders: movedLeaders.length, invites: movedInvites.length } };
  } catch (e) {
    logToFile('⚠️ school review: merge failed', { fromId, intoId, error: e.message }, 'warn');
    return fail('error');
  }
}

/** Undo a merge: put back what moved, and only what still points at the kept school. */
async function unmerge(logId) {
  try {
    const { data: log, error } = await supabase.from('school_merges').select('*').eq('id', logId).maybeSingle();
    if (error) throw new Error(error.message);
    if (!log) return fail('not_found');
    if (log.reverted_at) return fail('already_reverted');
    const from = await readSchool(log.from_school_id);
    const back = async (table, ids, extra = {}) => {
      if (!ids || !ids.length) return;
      const { error: e } = await supabase.from(table).update({ school_id: log.from_school_id, ...extra }).in('id', ids).eq('school_id', log.into_school_id);
      if (e) throw new Error(`${table}: ${e.message}`);
    };
    await back('users', log.moved_user_ids, { region: (from && from.region) || null });
    await back('leader_schools', log.moved_leader_ids);
    await back('school_invites', log.moved_invite_ids);
    const { error: serr } = await supabase.from('schools').update({ merged_into_id: null, is_active: true }).eq('id', log.from_school_id);
    if (serr) throw new Error(serr.message);
    await supabase.from('school_merges').update({ reverted_at: new Date().toISOString() }).eq('id', logId);
    Search._resetCache();
    logToFile('🏫 school unmerged', { logId, fromId: log.from_school_id });
    return { ok: true };
  } catch (e) {
    logToFile('⚠️ school review: unmerge failed', { logId, error: e.message }, 'warn');
    return fail('error');
  }
}

module.exports = { listQueue, markReviewed, editSchool, mergeSchool, unmerge, SOURCE };
