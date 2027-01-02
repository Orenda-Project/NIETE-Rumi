'use strict';
/** The few ways the seven-day clean-up touches the database. Reads throw: what cannot be read is never guessed at. */
const PAGE = 1000;
const IN = 40; // ids or links per query: a list of links makes a long address

async function read(query, what) {
  const { data, error, count } = await query;
  if (error) throw Object.assign(new Error(`${what}: ${error.message || 'read failed'}`), { code: error.code });
  return count != null ? count : data || [];
}

/** Every row of a query that `page(from, to)` narrows, in a fixed order. A server may hand out fewer than asked: only an empty page is the end. */
async function readAll(page, what) {
  const out = [];
  for (;;) {
    const rows = await read(page(out.length, out.length + PAGE - 1), what);
    if (!rows.length) return out;
    out.push(...rows);
  }
}

/** `query(part)` for the values in parts of IN; no values, no query. */
async function readIn(values, query, what) {
  const list = [...new Set(values.filter(Boolean))]; const out = [];
  for (let i = 0; i < list.length; i += IN) out.push(...await read(query(list.slice(i, i + IN)), what));
  return out;
}

/**
 * Empties the given columns of the given rows through seven_day_clear (V1.10.23), the one function that may: it refuses
 * any other table, column or value, and keeps the row's updated_at. Returns how many rows changed; throws if it refuses.
 */
async function clear(supabase, table, ids, patch, seen = null) {
  const { data, error } = await supabase.rpc('seven_day_clear', { p_table: table, p_ids: ids, p_patch: patch, p_seen: seen });
  if (error) throw new Error(`seven_day_clear ${table}: ${error.message || 'refused'}`);
  return Number(data) || 0;
}

module.exports = { read, readAll, readIn, clear };
