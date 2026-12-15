'use strict';
/**
 * A training provider that one REGION does not see.
 *
 * WHY THIS EXISTS
 * Gilgit-Baltistan teachers hold the same training programmes as ICT (band selection writes niete_primary /
 * niete_middle_high for them too), and niete_middle_high scopes Oxbridge (GBTLA) and Beaconhouse (AI-Powered
 * Subject Pedagogy) next to NIETE. The operator's rule (15 Dec 2026): "for GB, Oxbridge and Beaconhouse trainings
 * should not be appearing. Only NIETE ones."
 *
 * THE RULE
 *   A region's hidden providers are taken out of the scope rows that every training list is built from
 *   (vendor-band-gate.service gateTeacherScopes: the WhatsApp Flow catalogue, the portal's vendors and levels, the
 *   internal level-states API) and out of the coach's school card. The REGION decides, never a per-user flag, and
 *   it is the registry's answer (region.service: 'gb' is the 'moawin' organization or the GB import source), so no
 *   region name lives here.
 *   Hide, never delete: assignments, progress, attempts and certificates stay in the database. Unlike the band
 *   gate, earned work does NOT bring a hidden provider back: the rule is "GB sees NIETE only".
 *   I-SAPS goes too (the operator, 15 Dec 2026: "Yeah isaps as well"): GB sees the NIETE trainings only.
 *
 * Pure: no requires, no I/O, so the portal, the coach card and the bot all use it in-process.
 */

/** region answer ('ict' | 'gb') -> the training_vendors.key values that region does not see. */
const HIDDEN_VENDORS_BY_REGION = Object.freeze({
  gb: Object.freeze(['OXBRIDGE', 'BEACONHOUSE', 'ISAPS']),
});

/** The registry organizations -> region answers, and the GB import source: the same facts as region.service. */
const ANSWER_BY_ORGANIZATION = Object.freeze({ niete: 'ict', moawin: 'gb' });
const GB_SOURCES = Object.freeze(['main_rumi_gb']);

const norm = (v) => (typeof v === 'string' ? v.trim().toLowerCase() : '');

/** Set of vendor keys hidden for a region answer; empty for ict, unknown or anything else. */
function hiddenVendorKeys(region) {
  const keys = Object.prototype.hasOwnProperty.call(HIDDEN_VENDORS_BY_REGION, region) ? HIDDEN_VENDORS_BY_REGION[region] : [];
  return new Set(keys);
}

/**
 * For callers that read the organization in SQL (the coach card) instead of calling region.service:
 * { source, organization } -> 'gb' | 'ict' | 'unknown', with region.service's order (the import source first).
 */
function regionAnswerOf({ source, organization } = {}) {
  if (GB_SOURCES.includes(norm(source))) return 'gb';
  return ANSWER_BY_ORGANIZATION[norm(organization)] || 'unknown';
}

const keyOf = (keys, id) => (keys instanceof Map ? keys.get(id) : (keys || {})[id]);

/**
 * The scope rows a region sees: the same array when nothing is hidden.
 *
 * @param {{scopes: Array<{vendor_id}>, vendorKeyById: Map|object, region: string}} p
 */
function dropHiddenScopes({ scopes, vendorKeyById, region }) {
  const rows = scopes || [];
  const hidden = hiddenVendorKeys(region);
  if (hidden.size === 0) return rows;
  const kept = rows.filter((r) => !hidden.has(String(keyOf(vendorKeyById, r.vendor_id) || '').trim().toUpperCase()));
  return kept.length === rows.length ? rows : kept;
}

module.exports = { HIDDEN_VENDORS_BY_REGION, hiddenVendorKeys, regionAnswerOf, dropHiddenScopes };
