/**
 * Which name a certificate prints.
 *
 * Issuance freezes the account's name into training_certificates.teacher_name_snapshot
 * (certificate.service.js). An account with no name at that moment gets the placeholder
 * 'Teacher'. The PDF prints the snapshot and is cached at pdf_r2_key.
 *
 * The rule: the certificate follows the account's name. When the account has a real name
 * that differs from the snapshot (a missing name added, a misspelling corrected, a first
 * name completed), the certificate is re-rendered with it on its next download. The name it
 * was first issued with is kept in teacher_name_issued (certificate-pdf.service.js), so a
 * corrected certificate is never rewritten without a trace. An account with no real name
 * never replaces a named certificate.
 *
 * Pure: no database, no env. certificate-pdf.service.js applies it on fetch.
 */

/** What issuance writes when the account has no name (certificate.service.js). */
const PLACEHOLDER_TEACHER_NAME = 'Teacher';

/** training_certificates.teacher_name_snapshot is a VARCHAR(200) (00_complete-schema.sql). */
const MAX_NAME_LENGTH = 200;

/**
 * Is this snapshot the "no name" placeholder: null, blank, or 'Teacher' in any case?
 * @param {string|null|undefined} name
 * @returns {boolean}
 */
function isPlaceholderTeacherName(name) {
  const t = String(name == null ? '' : name).trim();
  return t === '' || t.toLowerCase() === PLACEHOLDER_TEACHER_NAME.toLowerCase();
}

/**
 * A name with its outer spaces removed and inner runs of spaces made one.
 * @param {string|null|undefined} name
 * @returns {string}
 */
function tidyName(name) {
  return String(name == null ? '' : name).trim().replace(/\s+/g, ' ');
}

/** A name folded for comparison: tidy spaces, NFC, lower case. */
function comparableName(name) {
  return tidyName(name).normalize('NFC').toLowerCase();
}

/**
 * True when two real names look like different people: they share no word and
 * neither is the start of the other. A completed name ('Musa' -> 'Musa Khan'), a
 * shortened one and a spelling fix inside a longer name all share a word or a
 * prefix; a number passed on to someone else, or a coach edit to another person,
 * does not. Letter case is ignored.
 * @param {string|null|undefined} a
 * @param {string|null|undefined} b
 * @returns {boolean}
 */
function namesAreUnrelated(a, b) {
  const x = comparableName(a);
  const y = comparableName(b);
  if (!x || !y) return false;
  if (x.startsWith(y) || y.startsWith(x)) return false;
  const words = new Set(x.split(' '));
  return !y.split(' ').some((w) => words.has(w));
}

/**
 * The name to put on this certificate instead of its snapshot, or null to leave it.
 * Returns the account's name when it is a real name and differs from the snapshot
 * (compared after tidying spaces and ignoring letter case, so spacing or case alone
 * never re-renders a certificate). It returns null when the snapshot holds a real name
 * and the account name is unrelated to it (namesAreUnrelated): that account may belong
 * to someone else now, and their name must not land on this teacher's certificate.
 * A placeholder snapshot is always repaired.
 * @param {string|null|undefined} snapshot - training_certificates.teacher_name_snapshot
 * @param {string|null|undefined} accountName - users.name now
 * @returns {string|null}
 */
function nameToRepair(snapshot, accountName) {
  if (isPlaceholderTeacherName(accountName)) return null;
  const wanted = tidyName(accountName).slice(0, MAX_NAME_LENGTH);
  if (isPlaceholderTeacherName(snapshot)) return wanted;
  if (comparableName(snapshot) === comparableName(wanted)) return null;
  if (namesAreUnrelated(snapshot, wanted)) return null;
  return wanted;
}

module.exports = {
  PLACEHOLDER_TEACHER_NAME,
  isPlaceholderTeacherName,
  namesAreUnrelated,
  nameToRepair,
  tidyName,
};
