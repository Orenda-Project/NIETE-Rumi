'use strict';
/**
 * q377 / bd-vsel51 — the reasons a teacher can pick for disputing one indicator (or the whole report). Pure.
 * Codes are stored in report_disputes.items[].reason and counted on the internal dashboard; the words are shown to
 * her (en/ur). Urdu is a draft until a native check (same status as fico17_v6.ur.json).
 */
const REASONS = {
  missed: { en: 'I did this, but the report missed it', ur: 'میں نے یہ کیا تھا، رپورٹ نے نہیں پکڑا' },
  wrong_level: { en: 'The level does not match what happened', ur: 'یہ لیول اس سے میل نہیں کھاتا جو ہوا' },
  bad_audio: { en: 'The recording or the words it heard were wrong', ur: 'ریکارڈنگ یا جو الفاظ سنے گئے وہ غلط تھے' },
  not_applicable: { en: 'This does not apply to my lesson', ur: 'یہ میرے سبق پر لاگو نہیں ہوتا' },
  other: { en: 'Something else (I will write it)', ur: 'کچھ اور (میں لکھتی ہوں)' },
};

const CODES = Object.keys(REASONS);

/** One known reason code, or null. Accepts a code or a list (a form sends either); the first known one wins. */
function cleanReason(raw) {
  const list = Array.isArray(raw) ? raw : [raw];
  const hit = list.map((x) => String(x == null ? '' : x)).find((x) => CODES.includes(x));
  return hit || null;
}

module.exports = { REASONS, CODES, cleanReason };
