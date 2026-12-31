/**
 * User management's reads: people and schools across the whole portal. Only the admin routes call this
 * (routes/portal-user-admin.routes.js). Admins, closed accounts, dashboard (analytics)
 * accounts and accounts with no real number are never listed.
 */
const { teacherLevelOf } = require('../../bot/shared/utils/teacher-level');

const PAGE_SIZE = 30;
const ROLES = ['teacher', 'principal', 'coach'];

const likeText = (s) => `%${s.replace(/[\\%_]/g, '\\$&')}%`;
/** The part of a typed number that every spelling shares: 0300…, 300… and 92300… all become 300…; '' under 4 digits. */
function phoneTail(q) {
  if (!/^[\d\s+()-]+$/.test(q)) return '';
  const d = q.replace(/\D/g, '').replace(/^(0092|92|0)/, '');
  return d.length >= 4 ? d : '';
}

const PEOPLE = `u.deleted_at IS NULL AND u.role IS DISTINCT FROM 'admin' AND u.phone_number ~ '^[0-9]+$'
  AND NOT EXISTS (SELECT 1 FROM app_settings a WHERE a.key = 'portal_analytics_only' AND a.value::text LIKE '%' || u.id || '%')`;
const COACH_SCHOOLS = `(SELECT json_agg(json_build_object('id', cs.id, 'name', cs.name, 'emis', cs.emis, 'region', cs.region, 'isActive', cs.is_active) ORDER BY cs.name)
  FROM leader_schools ls JOIN schools cs ON cs.id = ls.school_id WHERE ls.leader_user_id = u.id)`;
const USER_ROW = `SELECT u.id, u.name, u.phone_number, u.role, u.teacher_level, u.teacher_level_updated_at,
  CASE WHEN u.role = 'coach' THEN ${COACH_SCHOOLS}
       WHEN s.id IS NOT NULL THEN json_build_array(json_build_object('id', s.id, 'name', s.name, 'emis', s.emis, 'region', s.region, 'isActive', s.is_active)) END AS schools`;
const FROM_USERS = 'FROM users u LEFT JOIN schools s ON s.id = u.school_id';

const person = (r) => ({
  id: r.id, name: r.name || null, phone: r.phone_number, role: ROLES.includes(r.role) ? r.role : null,
  levels: teacherLevelOf(r), levelsChangedAt: r.teacher_level_updated_at || null, schools: r.schools || [],
});

/** With no search, only people with a role: thousands of numbers have only ever said hello. A search finds them too. */
async function listUsers(query, { q = '', role = null, schoolId = null, page = 1 }) {
  const params = [];
  const p = (v) => { params.push(v); return `$${params.length}`; };
  const where = [PEOPLE];
  if (role) where.push(`u.role = ${p(role)}`);
  else if (!q && !schoolId) where.push(`u.role = ANY(${p(ROLES)})`);
  if (schoolId) {
    const id = p(schoolId);
    where.push(`((u.role IS DISTINCT FROM 'coach' AND u.school_id = ${id}) OR (u.role = 'coach' AND EXISTS
      (SELECT 1 FROM leader_schools l WHERE l.leader_user_id = u.id AND l.school_id = ${id})))`);
  }
  if (q) {
    const text = p(likeText(q));
    const exact = p(q);
    const tail = phoneTail(q);
    where.push(`(u.name ILIKE ${text} OR s.name ILIKE ${text} OR s.emis::text = ${exact}
      ${tail ? `OR u.phone_number LIKE ${p(likeText(tail))}` : ''}
      OR (u.role = 'coach' AND EXISTS (SELECT 1 FROM leader_schools l JOIN schools x ON x.id = l.school_id
          WHERE l.leader_user_id = u.id AND (x.name ILIKE ${text} OR x.emis::text = ${exact}))))`);
  }
  const { rows } = await query(`${USER_ROW}, count(*) OVER () AS total ${FROM_USERS} WHERE ${where.join(' AND ')}
    ORDER BY (u.name IS NULL), lower(u.name), u.id LIMIT ${PAGE_SIZE} OFFSET ${p((page - 1) * PAGE_SIZE)}`, params);
  return { users: rows.map(person), total: rows.length ? Number(rows[0].total) : 0, pageSize: PAGE_SIZE };
}

async function getUser(query, id) {
  const { rows } = await query(`${USER_ROW} ${FROM_USERS} WHERE ${PEOPLE} AND u.id = $1`, [id]);
  return rows[0] ? person(rows[0]) : null;
}

/** `status`: 'active' | 'inactive' | null (both). Schools merged into another are not schools any more. */
async function listSchools(query, { q = '', status = null, page = 1, id = null }) {
  const params = [];
  const p = (v) => { params.push(v); return `$${params.length}`; };
  const where = ['s.merged_into_id IS NULL'];
  if (id) where.push(`s.id = ${p(id)}`);
  if (status) where.push(`s.is_active = ${p(status === 'active')}`);
  if (q) where.push(`(s.name ILIKE ${p(likeText(q))} OR s.emis::text = ${p(q)})`);
  const { rows } = await query(`WITH page AS (
      SELECT s.id, s.name, s.emis, s.region, s.district, s.is_active, count(*) OVER () AS total FROM schools s
      WHERE ${where.join(' AND ')} ORDER BY lower(s.name), s.id LIMIT ${PAGE_SIZE} OFFSET ${p((page - 1) * PAGE_SIZE)})
    SELECT page.*,
      (SELECT count(*) FROM users u WHERE u.school_id = page.id AND u.deleted_at IS NULL AND u.role = 'principal') AS principals,
      (SELECT count(*) FROM users u WHERE u.school_id = page.id AND u.deleted_at IS NULL AND u.role IS DISTINCT FROM 'principal') AS teachers,
      (SELECT count(DISTINCT l.leader_user_id) FROM leader_schools l WHERE l.school_id = page.id) AS coaches
    FROM page ORDER BY lower(page.name), page.id`, params);
  return {
    schools: rows.map((r) => ({
      id: r.id, name: r.name, emis: r.emis == null ? null : String(r.emis), region: r.region || null, district: r.district || null,
      isActive: r.is_active !== false, teachers: Number(r.teachers), principals: Number(r.principals), coaches: Number(r.coaches),
    })),
    total: rows.length ? Number(rows[0].total) : 0,
    pageSize: PAGE_SIZE,
  };
}

module.exports = { ROLES, PAGE_SIZE, phoneTail, listUsers, getUser, listSchools };
