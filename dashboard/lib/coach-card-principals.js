'use strict';
/**
 * bd-e6gbqj (queue #383) — coach_card_principals_teach_regions: the regions whose principals count as teachers on the
 * coach School card.
 *
 * Since 6 Nov (bd-17v39c.4.15, option A) the card leaves principals (users.role 'principal') out of every count, tile and
 * table, in every region. In Gilgit-Baltistan the principals also teach (staff shortages) and use Rumi, so the FMO could
 * not see a real part of the school's work. This row says which regions are the exception.
 *
 *   ["Gilgit-Baltistan"]   a principal at a school in that region (schools.region, compared ignoring case) counts as a
 *                          teacher on the card, tagged "Principal"
 *   no row, an empty list, true, "true", a string, an object, bad JSON, a failed read
 *                          = no region = the rule as it was. LIST-ONLY, like portal_role_switch: a broadcast value can
 *                          never turn every region on, and a failed read never changes a school's numbers.
 *
 * Read through lib/feature-flags.js readFlagRow (same 30 s cache). Turning it on or off is one app_settings upsert.
 */
const { readFlagRow } = require('./feature-flags');

const COACH_CARD_PRINCIPALS_TEACH_REGIONS_KEY = 'coach_card_principals_teach_regions';

/**
 * principals_visible_regions: the regions whose principals are SHOWN APART from the teachers, never counted as teachers.
 *
 *   ["Gilgit-Baltistan"]   the organization's analytics Overview gets a Principals section (its own total and activity,
 *                          outside Total teachers and every "x of N teachers"), and the coach School card lists the
 *                          observations principals made at the school. Those visits are then not coach observations
 *                          (the card, the teacher's page, Where to coach, My schools), and a principal's recording of
 *                          their own class is not an observation (the organization's observers numbers, My schools)
 *   anything else          = no region, read exactly as the key above: both pages are as they were.
 *
 * A second key because it answers a different question: the one above moves the teacher counts, this one never does.
 */
const PRINCIPALS_VISIBLE_REGIONS_KEY = 'principals_visible_regions';

/**
 * @param {object} supabase
 * @param {string} key one of the two keys above
 * @returns {Promise<string[]>} the listed region names, trimmed; [] for anything but a list of names. Never throws.
 */
async function readRegionList(supabase, key) {
  try {
    const { data, error } = await readFlagRow(supabase, key);
    if (error || !data) return [];
    let value = data.value;
    if (typeof value === 'string') {
      try { value = JSON.parse(value); } catch (_) { return []; }
    }
    if (!Array.isArray(value)) return [];
    return value.filter((r) => typeof r === 'string' && r.trim() !== '').map((r) => r.trim());
  } catch (_) {
    return [];
  }
}

const readPrincipalRegions = (supabase) => readRegionList(supabase, COACH_CARD_PRINCIPALS_TEACH_REGIONS_KEY);
const readVisiblePrincipalRegions = (supabase) => readRegionList(supabase, PRINCIPALS_VISIBLE_REGIONS_KEY);

/** A region name as it is compared: trimmed, lower case ('' for anything that is not a string). */
const regionKey = (v) => (typeof v === 'string' ? v.trim().toLowerCase() : '');

/** The listed regions as a Set of keys; anything but a list of names is no region (fail-closed). */
const regionSetOf = (list) => new Set((Array.isArray(list) ? list : []).map(regionKey).filter(Boolean));

/**
 * Did a principal make this visit? `observer_role` is the observer's users.role, read with the visit. The one rule for
 * "not a coach observation" where principals are shown apart: the School card's reads and My schools both use it.
 */
const madeByPrincipal = (visit) => visit.observer_role === 'principal';

module.exports = {
  COACH_CARD_PRINCIPALS_TEACH_REGIONS_KEY,
  PRINCIPALS_VISIBLE_REGIONS_KEY,
  readPrincipalRegions,
  readVisiblePrincipalRegions,
  regionKey,
  regionSetOf,
  madeByPrincipal,
};
