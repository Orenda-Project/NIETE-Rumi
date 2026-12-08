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
 * @param {object} supabase
 * @returns {Promise<string[]>} the listed region names, trimmed; [] for anything but a list of names. Never throws.
 */
async function readPrincipalRegions(supabase) {
  try {
    const { data, error } = await readFlagRow(supabase, COACH_CARD_PRINCIPALS_TEACH_REGIONS_KEY);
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

module.exports = { COACH_CARD_PRINCIPALS_TEACH_REGIONS_KEY, readPrincipalRegions };
