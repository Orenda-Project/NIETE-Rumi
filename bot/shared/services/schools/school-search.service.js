'use strict';
/**
 * Find a school from what a teacher types — for the registration Flow's school step (bd-x7aprz.2).
 *
 * The operator, 2026-10-16: she can only CHOOSE an existing school, never add one, and she has to
 * be able to search for it. So this reads the `schools` table (446 real rows on prod, EMIS-keyed,
 * populated from fde_production) and nothing else, and offers only rows that exist and are not
 * `is_probable_test`.
 *
 * What she types is rarely what the row says. The free-text column this replaces held 522
 * spellings of 465 schools ('IMSG(VI-X) G7/2' vs 'IMSG (VI-X) G-7/2'). So matching is done on
 * folded text: lowercase, accents dropped, brackets and commas as spaces, hyphens, slashes and
 * dots removed inside a word ('G-7/2' and 'G7/2' are both 'g72'). The school's prefix is also
 * searchable spelled out ('IMSG' = Islamabad Model School for Girls) and so is its sector, so
 * "model school girls g 9/1" and "tarnol" both find a school. One typo in a long word is
 * forgiven ('bhara kahu' for 'Bhara Kau').
 *
 * An EMIS typed exactly ranks first. Nothing matched is an empty list — never a guess.
 *
 * The 446 rows are read once and kept for ten minutes: a search runs inside Meta's ~10 s Flow
 * data_exchange budget, and the table changes only when a coach adds a school.
 */

const { logToFile } = require('../../utils/logger');
const Match = require('./school-match');

const CACHE_MS = 10 * 60 * 1000;
const DEFAULT_LIMIT = 10;
const COLUMNS = 'id, name, region, emis, is_probable_test, district, source_system, school_type, merged_into_id';

// The ICT school-name prefixes, spelled out. Only for matching; never shown.
const PREFIXES = Object.freeze({
  imsg: 'islamabad model school girls',
  imsb: 'islamabad model school boys',
  ims: 'islamabad model school',
  imcg: 'islamabad model college girls',
  imcb: 'islamabad model college boys',
  ghs: 'government high school',
});

// Words that carry no signal on their own in a school search.
const STOPWORDS = new Set(['for', 'of', 'the', 'and', 'in', 'at', 'no', 'number']);

let cache = { at: 0, rows: null };

function fold(s) {
  return String(s == null ? '' : s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
}

/** Words of a text: brackets and commas split, hyphens/slashes/dots join. 'IMSG (VI-X) G-7/2' → ['imsg','vix','g72']. */
function words(s) {
  return fold(s)
    .replace(/[()[\]{},;:'"“”‘’]/g, ' ')
    .replace(/[-/\\.]/g, '')
    .split(/\s+/)
    .map((w) => w.replace(/[^a-z0-9]/g, ''))
    .filter(Boolean);
}

/** One run of letters and digits — what substring matching is done against. */
function compact(s) {
  return fold(s).replace(/[^a-z0-9]+/g, '');
}

/** At most one edit apart (insert, delete or substitute). Cheap, bounded. */
function withinOneEdit(a, b) {
  if (a === b) return true;
  const la = a.length; const lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  let i = 0; let j = 0; let edits = 0;
  while (i < la && j < lb) {
    if (a[i] === b[j]) { i += 1; j += 1; continue; }
    edits += 1;
    if (edits > 1) return false;
    if (la > lb) i += 1;
    else if (lb > la) j += 1;
    else { i += 1; j += 1; }
  }
  return edits + (la - i) + (lb - j) <= 1;
}

/** A school a test number added through the registration Flow: marked is_probable_test, shown only to other test numbers. */
const isTestMade = (row) => row.is_probable_test === true && row.source_system === 'teacher_created';
const visibleTo = (ix, includeTest) => !ix.testMade || includeTest === true;

function indexRow(row) {
  const nameWords = words(row.name);
  const spelled = PREFIXES[nameWords[0]] || '';
  const all = [...nameWords, ...words(spelled), ...words(row.region)];
  return { row, words: all, text: compact([row.name, spelled, row.region].join(' ')), emis: String(row.emis == null ? '' : row.emis).trim(), testMade: isTestMade(row) };
}

async function loadRows() {
  if (cache.rows && Date.now() - cache.at < CACHE_MS) return cache.rows;
  const supabase = require('../../config/supabase');
  const { data, error } = await supabase.from('schools').select(COLUMNS);
  if (error) {
    logToFile('⚠️ school search: could not read schools', { error: error.message }, 'error');
    return cache.rows || [];
  }
  const rows = (data || []).filter((r) => r && r.id && r.name && (r.is_probable_test !== true || isTestMade(r)) && !r.merged_into_id).map(indexRow);
  cache = { at: Date.now(), rows };
  return rows;
}

/** loadRows, but a copy older than maxAgeMs is read again (the add-your-school path: another teacher's new school must show within seconds). */
async function loadRowsFresh(maxAgeMs) {
  if (cache.rows && Date.now() - cache.at > maxAgeMs) cache = { at: 0, rows: null };
  return loadRows();
}

function scoreRow(ix, queryWords, queryCompact) {
  if (queryCompact && ix.emis && ix.emis === queryCompact) return { score: 1000, matched: queryWords.length };
  let score = 0; let matched = 0;
  for (const w of queryWords) {
    if (ix.text.includes(w)) { score += w.length; matched += 1; continue; }
    if (w.length >= 5 && ix.words.some((x) => withinOneEdit(w, x))) { score += w.length - 1; matched += 1; }
  }
  if (queryCompact.length >= 3 && ix.text.includes(queryCompact)) score += 5;
  if (/^\d{3,}$/.test(queryCompact) && ix.emis.startsWith(queryCompact)) score += 50;
  return { score, matched };
}

/**
 * Schools matching what she typed, best first.
 * @param {string} query
 * @param {{limit?: number}} [opts]
 * @returns {Promise<Array<{id:string,name:string,region:?string,emis:?string}>>}
 */
async function searchSchools(query, { limit = DEFAULT_LIMIT, includeTest = false } = {}) {
  const queryWords = words(query).filter((w) => !STOPWORDS.has(w));
  const queryCompact = compact(query);
  if (!queryWords.length || queryCompact.length < 2) return [];
  const need = Math.max(1, Math.ceil(queryWords.length * 0.6));
  const rows = (await loadRows()).filter((ix) => visibleTo(ix, includeTest));
  return rows
    .map((ix) => ({ ix, ...scoreRow(ix, queryWords, queryCompact) }))
    .filter((r) => r.score > 0 && (r.score >= 1000 || r.matched >= need))
    .sort((a, b) => (b.score - a.score) || (b.matched - a.matched) || (a.ix.row.name.length - b.ix.row.name.length))
    .slice(0, limit)
    .map(({ ix }) => ({ id: ix.row.id, name: ix.row.name, region: ix.row.region || null, emis: ix.row.emis || null }));
}

/** The school with this id if it is a real (non-test) school she may pick, else null. Never trusts the client. */
async function findPickableSchool(id, { includeTest = false } = {}) {
  const key = String(id == null ? '' : id).trim();
  if (!key) return null;
  const rows = await loadRows();
  const hit = rows.find((ix) => String(ix.row.id) === key && visibleTo(ix, includeTest));
  if (hit) return { id: hit.row.id, name: hit.row.name, region: hit.row.region || null, emis: hit.row.emis || null };
  // Not in this process's copy: a school another teacher added in the last ten minutes. Ask the table.
  try {
    const supabase = require('../../config/supabase');
    const { data, error } = await supabase.from('schools').select(COLUMNS).eq('id', key).maybeSingle();
    if (error || !data || !data.name || data.merged_into_id) return null;
    if (data.is_probable_test === true && !(includeTest && isTestMade(data))) return null;
    return { id: data.id, name: data.name, region: data.region || null, emis: data.emis || null };
  } catch (_) {
    return null;
  }
}

/**
 * The add-your-school path's search (bd-d2bdah): inside ONE area, English or Urdu, teacher-created schools included
 * (they are rows of the same table), a copy at most `maxAgeMs` old. The same fold-and-compare as searchSchools for
 * Latin text, plus a word-by-word comparison on the consonant skeleton (school-match) so a name typed in Urdu finds
 * the Latin row and the other way round.
 * @param {string} query
 * @param {{limit?:number, area?:{region:?string,district:?string}, maxAgeMs?:number}} [opts]
 * @returns {Promise<Array<{id,name,region,district,emis,teacherCreated:boolean,schoolType:?string}>>}
 */
async function searchSchoolsInArea(query, { limit = DEFAULT_LIMIT, area = null, maxAgeMs = 20 * 1000, includeTest = false } = {}) {
  const queryWords = words(query).filter((w) => !STOPWORDS.has(w));
  const queryCompact = compact(query);
  const qTokens = Match.tokens(query);
  if ((!queryWords.length || queryCompact.length < 2) && !qTokens.length) return [];
  const rows = (await loadRowsFresh(maxAgeMs)).filter((ix) => visibleTo(ix, includeTest)).filter((ix) => !area
    || ((ix.row.region || null) === (area.region || null) && (!area.district || (ix.row.district || null) === area.district)));
  const needLatin = Math.max(1, Math.ceil(queryWords.length * 0.6));
  const needSkel = Math.max(1, Math.ceil(qTokens.length * 0.6));
  const scored = rows.map((ix) => {
    const a = queryWords.length ? scoreRow(ix, queryWords, queryCompact) : { score: 0, matched: 0 };
    const rowTokens = Match.tokens(ix.row.name);
    let m2 = 0; let s2 = 0; let distinct = 0;
    for (const w of qTokens) {
      const hit = rowTokens.find((x) => Match.tokenMatch(w, x));
      if (hit) { m2 += 1; s2 += w.length; if (!/^(school|government|model|boys|girls|primary|middle|high)$/.test(w)) distinct += 1; }
    }
    const latinOk = a.score >= 1000 || (a.score > 0 && a.matched >= needLatin);
    const skelOk = m2 >= needSkel && distinct >= 1;
    return { ix, score: Math.max(latinOk ? a.score : 0, skelOk ? s2 : 0), ok: latinOk || skelOk };
  }).filter((r) => r.ok && r.score > 0);
  scored.sort((a, b) => (b.score - a.score) || (a.ix.row.name.length - b.ix.row.name.length));
  return scored.slice(0, limit).map(({ ix }) => ({
    id: ix.row.id, name: ix.row.name, region: ix.row.region || null, district: ix.row.district || null, emis: ix.row.emis || null,
    teacherCreated: ix.row.source_system === 'teacher_created', schoolType: ix.row.school_type || null,
  }));
}

/** Every pickable school of one area, by name: the "show all schools in my area" list (a Flow dropdown holds up to 200). */
async function listSchoolsInArea(area, { maxAgeMs = 20 * 1000, includeTest = false } = {}) {
  const rows = (await loadRowsFresh(maxAgeMs)).filter((ix) => visibleTo(ix, includeTest)).filter((ix) => (ix.row.region || null) === ((area && area.region) || null)
    && (!area || !area.district || (ix.row.district || null) === area.district));
  return rows.map((ix) => ({
    id: ix.row.id, name: ix.row.name, region: ix.row.region || null, district: ix.row.district || null, emis: ix.row.emis || null,
    teacherCreated: ix.row.source_system === 'teacher_created', schoolType: ix.row.school_type || null,
  })).sort((a, b) => (a.name > b.name ? 1 : -1));
}

function _resetCache() { cache = { at: 0, rows: null }; }

module.exports = { searchSchools, searchSchoolsInArea, listSchoolsInArea, findPickableSchool, _resetCache };
