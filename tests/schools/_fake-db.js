'use strict';
/**
 * A small in-memory stand-in for the supabase client, enough for the school services: select / eq / neq / is / in / not /
 * ilike-less filters, order, limit, maybeSingle, single, insert (+ select + single), update (+ filters + select), upsert-free.
 * Unique (name, region) on schools raises 23505 like the real table.
 */
function makeDb(seed = {}) {
  const tables = {};
  for (const [t, rows] of Object.entries(seed)) tables[t] = rows.map((r) => ({ ...r }));
  const calls = [];
  let seq = 1;
  const rows = (t) => { if (!tables[t]) tables[t] = []; return tables[t]; };
  const uuid = () => `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`;

  function from(table) {
    const filters = [];
    let mode = 'select'; let payload = null; let orderBy = null; let lim = null; let wantRows = false; let single = null;
    const matches = (r) => filters.every(([op, col, val]) => {
      const v = r[col];
      if (op === 'eq') return v !== undefined && String(v) === String(val) ? true : (val === null ? v == null : false);
      if (op === 'neq') return String(v) !== String(val);
      if (op === 'is') return val === null ? v == null : v === val;
      if (op === 'in') return val.map(String).includes(String(v));
      if (op === 'not') { const [o2, v2] = val; if (o2 === 'is') return !(v2 === null ? v == null : v === v2); return true; }
      if (op === 'gte') return v >= val;
      if (op === 'lt') return v < val;
      return true;
    });
    const exec = () => {
      calls.push({ table, mode, filters: filters.slice(), payload });
      if (mode === 'select') {
        let out = rows(table).filter(matches).map((r) => ({ ...r }));
        if (orderBy) out.sort((a, b) => (a[orderBy.col] > b[orderBy.col] ? 1 : -1) * (orderBy.asc ? 1 : -1));
        if (lim != null) out = out.slice(0, lim);
        return { data: out, error: null };
      }
      if (mode === 'insert') {
        const list = Array.isArray(payload) ? payload : [payload];
        const made = [];
        for (const p of list) {
          if (table === 'schools' && rows('schools').some((r) => r.name === p.name && (r.region || null) === (p.region || null))) {
            return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "schools_name_region_key"' } };
          }
          if (table === 'school_invites' && rows(table).some((r) => r.code === p.code)) return { data: null, error: { code: '23505', message: 'duplicate key value' } };
          if (table === 'school_invite_joins' && rows(table).some((r) => r.invite_id === p.invite_id && r.user_id === p.user_id)) return { data: null, error: { code: '23505', message: 'duplicate key value' } };
          const row = { id: uuid(), created_at: new Date().toISOString(), ...p };
          rows(table).push(row); made.push({ ...row });
        }
        return { data: made, error: null };
      }
      if (mode === 'update') {
        const hit = rows(table).filter(matches);
        hit.forEach((r) => Object.assign(r, payload));
        return { data: hit.map((r) => ({ ...r })), error: null };
      }
      return { data: null, error: { message: 'unsupported' } };
    };
    const finish = () => {
      const res = exec();
      if (res.error) return res;
      if (single) {
        const d = res.data || [];
        if (single === 'maybe') return { data: d[0] || null, error: null };
        return d[0] ? { data: d[0], error: null } : { data: null, error: { message: 'no rows' } };
      }
      return res;
    };
    const q = {
      select: () => { if (mode === 'select') wantRows = true; return q; },
      insert: (p) => { mode = 'insert'; payload = p; return q; },
      update: (p) => { mode = 'update'; payload = p; return q; },
      eq: (c, v) => { filters.push(['eq', c, v]); return q; },
      neq: (c, v) => { filters.push(['neq', c, v]); return q; },
      is: (c, v) => { filters.push(['is', c, v]); return q; },
      in: (c, v) => { filters.push(['in', c, v]); return q; },
      not: (c, o, v) => { filters.push(['not', c, [o, v]]); return q; },
      gte: (c, v) => { filters.push(['gte', c, v]); return q; },
      lt: (c, v) => { filters.push(['lt', c, v]); return q; },
      order: (col, o = {}) => { orderBy = { col, asc: o.ascending !== false }; return q; },
      limit: (n) => { lim = n; return q; },
      maybeSingle: () => { single = 'maybe'; return Promise.resolve(finish()); },
      single: () => { single = 'one'; return Promise.resolve(finish()); },
      then: (resolve, reject) => Promise.resolve(finish()).then(resolve, reject),
    };
    return q;
  }
  return { from, tables, calls, rows };
}
module.exports = { makeDb };
