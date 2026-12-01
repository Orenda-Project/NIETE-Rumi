/**
 * Bot-side reader for the shared, fail-closed feature flags in `app_settings`.
 *
 * Mirrors dashboard/lib/feature-flags.js. The two are deliberately separate
 * files rather than a cross-tree require: the dashboard's guarded imports of
 * bot code are allowed to fail in some environments, and a gate that can
 * silently vanish is not a gate. They read the SAME key with the SAME rules;
 * tests/portal/assessment-generator-flag.test.js pins the contract.
 *
 * FAIL CLOSED — absent row, malformed value, or failed lookup all mean OFF.
 */
const supabase = require('./supabase');
const { logToFile } = require('../utils/logger');
const GradeGate = require('../services/assessment/grade-gate');

const ASSESSMENT_GENERATOR_KEY = 'assessment_generator_enabled';

/**
 * Editing INDIVIDUAL QUESTIONS is a second, narrower switch.
 *
 * Ticking questions off a paper is the safe half — it only ever removes what the
 * model wrote, and it cannot corrupt the stored tree. Editing rewrites exam_json
 * in place, so it ships behind its own flag and can be turned off without taking
 * the whole review layer down with it. Both are fail-closed, so a deployment
 * that has never heard of this key gets ticking only.
 */
const ASSESSMENT_EDITING_KEY = 'assessment_editing_enabled';

/**
 * Word output is BUILT but not good enough to offer.
 *
 * The .docx is a genuine Word file — the bytes are a zip, `file(1)` calls it
 * "Microsoft Word 2007+", and the renderer/extension contract holds. What it is
 * not yet is a good PAPER: the marking header stacks as separate lines instead
 * of a table, there are no borders, and the layout is flat. A teacher who picks
 * Word to edit her paper would get something worse than the PDF she can already
 * print, so it stays dark until the layout is worth having.
 */
const ASSESSMENT_DOCX_KEY = 'assessment_docx_enabled';

/**
 * Versioned editing (the Edit button on the paper, the ✓/✗ list, every "Make
 * my paper" a new version). TRANSITIONAL: it decides which entry screen INIT
 * returns, so it has to flip together with the review Flow publish, and it is
 * deleted once the old KEEP/PICK path is. Seeded false by migration V1.5.6.
 * `assessment_editing_enabled` stays the kill switch above it.
 */
const ASSESSMENT_VERSIONS_KEY = 'assessment_versions_enabled';

/**
 * The quiz author's source gates (every question quotes the moment that carries
 * its answer; grade 1-2 stems at most 8 words; a teaching error recorded). Off
 * by default: with it off, quiz authoring is exactly what it was. One key and
 * one reader for every lane that adds a gate behind it.
 */
const QUIZ_AUTHOR_GATES_V2_KEY = 'quiz_author_gates_v2';

/**
 * Board-pattern papers (a grade's exam laid out the way the board sets it: fixed
 * sections, fixed marks, a marking scheme). Off by default. Read in exactly two
 * places — /assessment/options (offer it) and /assessment/create (accept it) —
 * never by the worker: a job already queued with a pattern finishes as one.
 */
const ASSESSMENT_FDE_PATTERN_KEY = 'assessment_fde_pattern_enabled';

/**
 * Which subjects the pattern may be offered for, as a JSON array of subject keys
 * (e.g. ["maths","science"]). A narrower switch under the flag above, so one
 * subject can be held back without turning the others off. Absent or unreadable
 * means EVERY subject the pattern holds: the flag is the kill switch, this only
 * narrows, and a typo here must not silently take the whole feature down.
 */
const ASSESSMENT_FDE_PATTERN_SUBJECTS_KEY = 'assessment_fde_pattern_subjects';

/**
 * The G9-12 FBISE board patterns (bd-5jmnfj.38.25). Their OWN switch, off by default, apart from the
 * FDE flag above: turning G1-5 patterns on or off never offers or hides a G9-12 board paper. The
 * 6-12 grade gate still decides which teachers and cells see one.
 */
const ASSESSMENT_BOARD_PATTERN_KEY = 'assessment_board_pattern_enabled';

/**
 * Which subjects' board-pattern papers get the reader pass (one more model call after the layout
 * that names the Section A items another part of the paper gives away), as a JSON array of
 * subject keys (e.g. ["urdu"]). FAIL CLOSED, the other direction from the subjects list above:
 * absent, [], a value that is not an array of strings, or a failed read all mean NO subject. This
 * one adds a model call and a re-ask to every paper it names, so only a written value turns it on.
 * Read by the orchestrator per paper; the engine reads only the subjects it was built for.
 */
const ASSESSMENT_FDE_READER_PASS_SUBJECTS_KEY = 'assessment_fde_reader_pass_subjects';
// The subjects the FDE stem check runs for (bd-5jmnfj.22), a JSON list like the reader pass's.
const ASSESSMENT_FDE_STEM_CHECK_SUBJECTS_KEY = 'assessment_fde_stem_check_subjects';
// Topic papers (bd-6clakk.6/.9): the WhatsApp door's "paper on topics" button and the portal's Topics step
// (the topics list comes back empty). Off until the A/B test starts.
const ASSESSMENT_TOPIC_CTA_KEY = 'assessment_topic_cta_enabled';

/**
 * WhatsApp's own number-change notice moves the teacher's account to her new number
 * (services/identity/number-change.js). Off by default: with it off the notice is only recorded, as before.
 */
const META_NUMBER_CHANGE_KEY = 'meta_number_change_enabled';

/**
 * After a teacher's number moves (coach edit, WhatsApp's number change, an "Is this you?" claim), the accounts retired
 * into hers get a newer edit_phone row on her new number, so the analytics keep crediting them to her
 * (services/identity/repoint-retired.js). Off by default: with it off a move writes what it always has.
 */
const REPOINT_ON_NUMBER_MOVE_KEY = 'repoint_retired_on_number_move_enabled'; // gitleaks:allow — an app_settings key name, not a secret
const isRepointOnNumberMoveEnabled = () => isFlagEnabled(REPOINT_ON_NUMBER_MOVE_KEY);

async function isFlagEnabled(key) {
  try {
    const { data, error } = await supabase
      .from('app_settings')
      .select('value')
      .eq('key', key)
      .maybeSingle();
    if (error || !data) return false;
    let value = data.value;
    if (typeof value === 'string') {
      try { value = JSON.parse(value); } catch (_) { /* keep the raw string */ }
    }
    if (value === true) return true;
    if (typeof value === 'string') return value.trim().toLowerCase() === 'true';
    return false;
  } catch (err) {
    logToFile('⚠️ Feature-flag lookup failed — treating as off', { key, error: err?.message });
    return false;
  }
}

const isAssessmentGeneratorEnabled = () => isFlagEnabled(ASSESSMENT_GENERATOR_KEY);
const isAssessmentEditingEnabled = () => isFlagEnabled(ASSESSMENT_EDITING_KEY);
const isAssessmentDocxEnabled = () => isFlagEnabled(ASSESSMENT_DOCX_KEY);
const isAssessmentVersionsEnabled = () => isFlagEnabled(ASSESSMENT_VERSIONS_KEY);
const isAssessmentFdePatternEnabled = () => isFlagEnabled(ASSESSMENT_FDE_PATTERN_KEY);
const isAssessmentBoardPatternEnabled = () => isFlagEnabled(ASSESSMENT_BOARD_PATTERN_KEY);
const isAssessmentTopicCtaEnabled = () => isFlagEnabled(ASSESSMENT_TOPIC_CTA_KEY);

/**
 * The number-change switch as 'on' | 'off' | 'unreadable'. Same rules as isFlagEnabled (only a written true is on), but
 * a read that failed is told apart from a switch that is off, so the move can say which; both act as off.
 */
async function metaNumberChangeState() {
  try {
    const value = decodeOnce(await readSetting(META_NUMBER_CHANGE_KEY));
    if (value === true) return 'on';
    if (typeof value === 'string' && value.trim().toLowerCase() === 'true') return 'on';
    return 'off';
  } catch (err) {
    logToFile('⚠️ Feature-flag lookup failed — treating as off', { key: META_NUMBER_CHANGE_KEY, error: err?.message });
    return 'unreadable';
  }
}
const isMetaNumberChangeEnabled = async () => (await metaNumberChangeState()) === 'on';

/**
 * The subject keys the pattern may be offered for, lower-cased, or null for "all".
 * Null on an absent row, a value that is not an array of strings, or a failed
 * read — see ASSESSMENT_FDE_PATTERN_SUBJECTS_KEY for why that direction. An
 * empty array is a real answer: no subject.
 */
async function fdePatternSubjects() {
  try {
    const { data, error } = await supabase
      .from('app_settings')
      .select('value')
      .eq('key', ASSESSMENT_FDE_PATTERN_SUBJECTS_KEY)
      .maybeSingle();
    if (error || !data) return null;
    let value = data.value;
    if (typeof value === 'string') {
      try { value = JSON.parse(value); } catch (_) { return null; }
    }
    if (!Array.isArray(value) || !value.every((v) => typeof v === 'string')) return null;
    return value.map((v) => v.trim().toLowerCase()).filter(Boolean);
  } catch (err) {
    logToFile('Feature-flag lookup failed — treating as every subject', { key: ASSESSMENT_FDE_PATTERN_SUBJECTS_KEY, error: err?.message });
    return null;
  }
}
/** The subject keys the reader pass runs for, lower-cased; [] (off) on anything but a written list. */
async function fdeReaderPassSubjects() {
  try {
    const { data, error } = await supabase
      .from('app_settings')
      .select('value')
      .eq('key', ASSESSMENT_FDE_READER_PASS_SUBJECTS_KEY)
      .maybeSingle();
    if (error || !data) return [];
    let value = data.value;
    if (typeof value === 'string') {
      try { value = JSON.parse(value); } catch (_) { return []; }
    }
    if (!Array.isArray(value) || !value.every((v) => typeof v === 'string')) return [];
    return value.map((v) => v.trim().toLowerCase()).filter(Boolean);
  } catch (err) {
    logToFile('Feature-flag lookup failed — treating as off', { key: ASSESSMENT_FDE_READER_PASS_SUBJECTS_KEY, error: err?.message });
    return [];
  }
}
/** The subject keys the stem check runs for; the same rules as the reader pass's list. */
async function fdeStemCheckSubjects() {
  try {
    const { data, error } = await supabase
      .from('app_settings')
      .select('value')
      .eq('key', ASSESSMENT_FDE_STEM_CHECK_SUBJECTS_KEY)
      .maybeSingle();
    if (error || !data) return [];
    let value = data.value;
    if (typeof value === 'string') {
      try { value = JSON.parse(value); } catch (_) { return []; }
    }
    if (!Array.isArray(value) || !value.every((v) => typeof v === 'string')) return [];
    return value.map((v) => v.trim().toLowerCase()).filter(Boolean);
  } catch (err) {
    logToFile('Feature-flag lookup failed — treating as off', { key: ASSESSMENT_FDE_STEM_CHECK_SUBJECTS_KEY, error: err?.message });
    return [];
  }
}
/**
 * Same rules as isFlagEnabled, and the row must BE this key: a reader that took
 * whatever row came back would turn the author's gates on from another flag.
 */
async function isQuizAuthorGatesV2() {
  try {
    const { data, error } = await supabase
      .from('app_settings')
      .select('key, value')
      .eq('key', QUIZ_AUTHOR_GATES_V2_KEY)
      .maybeSingle();
    if (error || !data || data.key !== QUIZ_AUTHOR_GATES_V2_KEY) return false;
    let value = data.value;
    if (typeof value === 'string') {
      try { value = JSON.parse(value); } catch (_) { /* keep the raw string */ }
    }
    if (value === true) return true;
    if (typeof value === 'string') return value.trim().toLowerCase() === 'true';
    return false;
  } catch (err) {
    logToFile('⚠️ Feature-flag lookup failed — treating as off', { key: QUIZ_AUTHOR_GATES_V2_KEY, error: err?.message });
    return false;
  }
}

/**
 * G6-12 (contract 1 §4-§5). The three keys of the grade gate. The rules that judge them live in
 * services/assessment/grade-gate.js, so this loader stays dumb: per call, no cache, raw decoded values.
 */
const ASSESSMENT_GRADES_6_12_KEY = 'assessment_grades_6_12';
const ASSESSMENT_GRADES_6_12_KILL_KEY = 'assessment_grades_6_12_kill'; // gitleaks:allow — an app_settings key name, not a secret
const ASSESSMENT_GRADES_6_12_KILL_CELLS_KEY = 'assessment_grades_6_12_kill_cells'; // gitleaks:allow — a key name

/** One app_settings value: undefined when the row is absent; a failed read throws. */
async function readSetting(key) {
  const { data, error } = await supabase.from('app_settings').select('value').eq('key', key).maybeSingle();
  if (error) throw new Error(error.message || 'app_settings read failed');
  return data ? data.value : undefined;
}

/** { flag, kill, killCells } for GradeGate; { flag: false } when the flag is off, absent or anything failed. */
async function loadGradeGateSettings() {
  try {
    const flag = await readSetting(ASSESSMENT_GRADES_6_12_KEY);
    // Off (absent, false, junk, an empty list) answers after this ONE read; prod has no row.
    const value = decodeOnce(flag);
    const mayAdmit = (Array.isArray(value) && value.length > 0) || GradeGate.isSixTwelveAdmitted(value, 'probe');
    if (!mayAdmit) return { flag: false };
    const [kill, killCells] = await Promise.all([
      readSetting(ASSESSMENT_GRADES_6_12_KILL_KEY), readSetting(ASSESSMENT_GRADES_6_12_KILL_CELLS_KEY)]);
    return { flag, kill, killCells };
  } catch (err) {
    logToFile('Grade-gate settings lookup failed — treating as off', { error: err?.message });
    return { flag: false };
  }
}
const GradeGateSettings = { load: loadGradeGateSettings };

function decodeOnce(value) {
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch (_) { return value; }
}

/**
 * Bot port of dashboard/lib/feature-flags.js isFlagEnabledForUser: no `strict`, no cache, and no
 * "teachers" (it needs a users read; here it answers false). One rule, GradeGate.isSixTwelveAdmitted;
 * tests/portal/feature-flags-user-parity.test.js pins the two readers to the same answers.
 */
async function isFlagEnabledForUser(key, userId) {
  if (typeof userId !== 'string' || userId === '') return false;
  try {
    return GradeGate.isSixTwelveAdmitted(await readSetting(key), userId);
  } catch (err) {
    logToFile('⚠️ Feature-flag lookup failed — treating as off', { key, error: err?.message });
    return false;
  }
}

/**
 * "Is this you?" at sign-up (services/identity/is-this-you.js). Off by default. true or "true": on for
 * everyone. A JSON list of users.id: on only for those registering accounts (testers). Absent, false, junk or a failed
 * read: off. Read on every screen with no cache, so turning it off stops the next screen.
 */
const REGISTRATION_IS_THIS_YOU_KEY = 'registration_is_this_you_enabled';
const isRegistrationIsThisYouEnabled = (userId) => isFlagEnabledForUser(REGISTRATION_IS_THIS_YOU_KEY, userId);

/**
 * "Is this you?" also asks about an account in use (a message or portal sign-in in the last 30 days), as state "active";
 * a Yes about it goes to a person at Finish (record_active), never a claim (bd-apnnh2.28.2, operator 30 Nov 2026: a
 * teacher with an account in use makes a second one on a new number). Same reading as the switch above: off by
 * default; true or "true" for everyone; a JSON list of users.id for testers. Read only when the other account is active.
 */
const REGISTRATION_IS_THIS_YOU_ACTIVE_KEY = 'registration_is_this_you_include_active';
const isRegistrationIsThisYouIncludeActive = (userId) => isFlagEnabledForUser(REGISTRATION_IS_THIS_YOU_ACTIVE_KEY, userId);

module.exports = {
  ASSESSMENT_GENERATOR_KEY, ASSESSMENT_EDITING_KEY, ASSESSMENT_DOCX_KEY, ASSESSMENT_VERSIONS_KEY,
  isFlagEnabled, isAssessmentGeneratorEnabled, isAssessmentEditingEnabled,
  isAssessmentDocxEnabled, isAssessmentVersionsEnabled,
  QUIZ_AUTHOR_GATES_V2_KEY, isQuizAuthorGatesV2,
  ASSESSMENT_FDE_PATTERN_KEY, isAssessmentFdePatternEnabled,
  ASSESSMENT_FDE_PATTERN_SUBJECTS_KEY, fdePatternSubjects,
  ASSESSMENT_BOARD_PATTERN_KEY, isAssessmentBoardPatternEnabled,
  ASSESSMENT_FDE_READER_PASS_SUBJECTS_KEY, fdeReaderPassSubjects,
  ASSESSMENT_FDE_STEM_CHECK_SUBJECTS_KEY, fdeStemCheckSubjects,
  ASSESSMENT_TOPIC_CTA_KEY, isAssessmentTopicCtaEnabled,
  META_NUMBER_CHANGE_KEY, isMetaNumberChangeEnabled, metaNumberChangeState,
  REPOINT_ON_NUMBER_MOVE_KEY, isRepointOnNumberMoveEnabled,
  ASSESSMENT_GRADES_6_12_KEY, ASSESSMENT_GRADES_6_12_KILL_KEY, ASSESSMENT_GRADES_6_12_KILL_CELLS_KEY,
  GradeGateSettings, isFlagEnabledForUser,
  REGISTRATION_IS_THIS_YOU_KEY, isRegistrationIsThisYouEnabled,
  REGISTRATION_IS_THIS_YOU_ACTIVE_KEY, isRegistrationIsThisYouIncludeActive,
};
