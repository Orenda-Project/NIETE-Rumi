'use strict';
/**
 * RDF auto only (app_settings `sa_rdf_auto_only`, default OFF): ON for a programme, the coach's hand-over card at a
 * school of that programme offers no part to pick and the child takes RDF auto (coaches picked the other parts by
 * mistake). The coach's school list for the Learning assessment (sa-api listSchools) marks every school `rdfAutoOnly`,
 * true or false, while the row lists a programme and sa_rdf_w3_forms is ON (RDF auto exists only then); the portal
 * page (pages/LeaderAssess.tsx) reads the mark. OFF, the list is exactly as before (no field).
 *
 * Value: a JSON list of programme names, ["ict"], ["gb"] or both: the list shape and parser of the lesson-plan
 * programme switches (config/lp-whatsapp-programmes.js). No row, anything else (true, a list of user ids, an unknown
 * name, bad JSON) or a failed read is OFF.
 *
 * A school's programme is the one its child-test draws are labelled with (draw/region.js programmeIn): 'gb' for the
 * Gilgit-Baltistan region; 'ict' for an ICT sector, a blank region and a region the registry does not list (the
 * practice schools' 'ICT'). A registry that cannot be read marks no school (off), never every school.
 *
 *   programmes()          30 s cache of the row, fails closed ([] = off)
 *   listed(deps)          a test's `rdfAutoOnly` (a value, or a function returning one) through the same parser first;
 *                         else programmes()
 *   marker(deps, client)  null (no school is marked), or region value → true when that school's programme is listed
 */
const supabase = () => require('../../../config/supabase'); // eslint-disable-line global-require
const Snap = require('../../settings/settings-snapshot');
const Registry = require('../../region-registry');
const { parseProgrammeList } = require('../../../config/lp-whatsapp-programmes');
const rdfW3Switch = require('./rdf-w3-switch');
const { logToFile } = require('../../../utils/logger');

const KEY = 'sa_rdf_auto_only';
const TTL_MS = 30 * 1000;
let cache = null;

async function programmes(at = Date.now()) {
  if (cache && at - cache.at < TTL_MS) return cache.list;
  try {
    const { data, error } = await Snap.rows([KEY], () => supabase().from('app_settings').select('key, value').eq('key', KEY));
    if (error) throw new Error(error.message || 'app_settings read failed');
    const row = (data || []).find((r) => r && r.key === KEY);
    cache = { at, list: row ? parseProgrammeList(row.value) : [] };
    return cache.list;
  } catch (err) {
    logToFile('⚠️ sa rdf auto only: settings lookup failed — off', { error: err.message });
    return [];
  }
}

async function listed(deps = {}) {
  if (deps.rdfAutoOnly !== undefined) {
    return parseProgrammeList(typeof deps.rdfAutoOnly === 'function' ? await deps.rdfAutoOnly() : deps.rdfAutoOnly);
  }
  return programmes();
}

// draw/region.js labels: 'ict', or the registry key of another programme ('gilgit-baltistan')
const NAME_OF = (Region) => ({ [Region.ICT]: 'ict', [Region.GB]: 'gb' });

async function marker(deps = {}, client = null) {
  const names = await listed(deps);
  if (!names.length || !(await rdfW3Switch.enabled(deps))) return null;
  try {
    const rows = await Registry.listRegions(client || supabase());
    const Region = require('../draw/region'); // eslint-disable-line global-require
    const nameOf = NAME_OF(Region);
    return (region) => names.includes(nameOf[Region.programmeIn(rows, region)]);
  } catch (err) {
    logToFile('⚠️ sa rdf auto only: region registry unreadable — no school marked', { error: err.message }, 'warn');
    return null;
  }
}

function __reset() { cache = null; }

module.exports = { KEY, programmes, listed, marker, __reset };
