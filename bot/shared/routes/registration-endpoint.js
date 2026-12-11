/**
 * Registration Flow Endpoint Handler
 *
 * Handles endpoint-based WhatsApp Flow for user registration.
 * Uses data_api_version 3.0 with encrypted data exchange.
 *
 * v5 (docs/flows/registration-flow-v5.json, bd-x7aprz.2) — what new numbers get:
 *   PERSONAL_INFO {full_name, language} → ROLE_SCHOOL {role, school_query}
 *   → SCHOOL_PICK {school_id | 'none'} → TEACHING {grade, subjects} → SUCCESS
 *   Country and organization are set, not asked; the school is chosen from `schools`
 *   (school-search.service), never typed in. Role: registration-roles.js.
 *
 * v4 below stays served, unchanged in shape, until every environment's Flow is republished:
 * the endpoint ships first, and Meta keeps serving the old asset until the new one is
 * published. The two are told apart on the first submit — v4 sends a country, v5 does not.
 *
 * v4 Flow screens (split-screen + conditional org):
 *   PERSONAL_INFO → REGION_INFO (if PK) → PROFESSIONAL_INFO → SUCCESS (if org != "other")
 *   PERSONAL_INFO → REGION_INFO (if PK) → PROFESSIONAL_INFO → ORG_DETAILS → SUCCESS (if org == "other")
 *   PERSONAL_INFO → PROFESSIONAL_INFO (if not PK) → SUCCESS
 *   PERSONAL_INFO → PROFESSIONAL_INFO (if not PK) → ORG_DETAILS → SUCCESS (if org == "other")
 *
 * PERSONAL_INFO: full_name, country, language
 *   Endpoint provides: countries + languages (data-sources), init_language
 *
 * REGION_INFO: region (only for Pakistan users)
 *   Endpoint provides: regions (dropdown data-source)
 *
 * PROFESSIONAL_INFO: organization, organization_other, school_name, grade, subjects
 *   Endpoint provides: organizations, grades, subjects (dropdown data-sources)
 *
 * SUCCESS: terminal screen
 *   Endpoint provides: welcome_message, portal_message, extension_message_response
 *
 * Key patterns (learned from attendance endpoint bugs):
 * - Response format: {screen, data} ONLY - NO version field
 * - BACK must return ALL declared data fields with values
 * - Check both INIT and init for action names
 * - handlePing returns {data: {status: 'active'}}
 * - Log full JSON responses for debugging
 *
 * Updated: February 16, 2026
 */

const { logToFile } = require('../utils/logger');
const redisService = require('../services/cache/railway-redis.service');
const { findSchoolByEmis } = require('../services/schools/school-resolver.service');

/**
 * Persist a completed screen's fields to the user row AS SOON AS the screen is
 * submitted — not at SUCCESS. In production the terminal Flow payload arrives with
 * the earlier screens' values empty (Redis round-trip loses them; verified in
 * niete-logs 2026-09-03: a real teacher's completion had full_name:"" while the
 * last screen's role/school survived), so relying on it drops the name and, on the
 * org="other" path, the role. Writing per screen makes the account correct whatever
 * the terminal payload loses. Only non-empty values are written, so nothing is ever
 * blanked; failure is logged and swallowed — a Redis/DB hiccup must not break the
 * Flow response the teacher is waiting on.
 */
async function persistToUser(userId, cols) {
  const clean = {};
  for (const [k, v] of Object.entries(cols)) {
    if (v === undefined || v === null) continue;
    if (typeof v === 'string' && v.trim() === '') continue;
    clean[k] = v;
  }
  if (!userId || Object.keys(clean).length === 0) return;
  try {
    const supabase = require('../config/supabase');   // lazy: importing this module must stay side-effect-free
    const { error } = await supabase.from('users').update(clean).eq('id', userId);
    if (error) logToFile('⚠️ registration: per-screen user write failed', { userId, cols: Object.keys(clean), error: error.message });
    else logToFile('✅ registration: per-screen persisted', { userId, cols: Object.keys(clean) });
  } catch (e) {
    logToFile('⚠️ registration: per-screen user write threw', { userId, error: e.message });
  }
}
const { getOfferedLanguages, offerDefaultLanguage } = require('../config/languages');
const { clampLanguage } = require('../config/ux-strings');
const {
  COUNTRIES_DROPDOWN,
  REGIONS_DROPDOWN,
  NIETE_ORGANIZATION,
  ORGANIZATIONS_DROPDOWN,
  GRADES_DROPDOWN,
  SUBJECTS_DROPDOWN,
  ROLES_DROPDOWN
} = require('../config/registration-data');

const REDIS_PREFIX = 'reg_flow:';
const REDIS_TTL = 3600; // 1 hour

// Which role the form may write is decided in ONE place,
// registration-roles.js roleToWrite(): teacher or principal, and never over a coach or AEO an
// admin set. An unknown/empty value → null (users.role is then left as it is).
const { roleToWrite, formRole, isAdminRole } = require('../config/registration-roles');
const { searchSchools, findPickableSchool, searchSchoolsInArea, listSchoolsInArea } = require('../services/schools/school-search.service');
// bd-d2bdah: add-your-school in the Flow (v7). Lazy, so importing this module stays side-effect free.
const SchoolCreate = () => require('../services/schools/school-create.service');
const SchoolCreateFlags = () => require('../services/schools/school-create.flags');
const { resolveUx, gradeLabelFor, subjectLabelFor } = require('../config/ux-strings');

/** The bits of her row the form pre-fills from and guards on. null when it cannot be read. */
async function readUser(userId) {
  if (!userId) return null;
  try {
    const supabase = require('../config/supabase');   // lazy: importing this module must stay side-effect-free
    const { data, error } = await supabase.from('users')
      .select('id, name, role, preferred_language, language_locked, school_id, organization, grades_taught, subjects_taught, phone_number, is_test_user')
      .eq('id', userId)
      .maybeSingle();
    if (error) {
      logToFile('⚠️ registration: user read failed', { userId, error: error.message }, 'warn');
      return null;
    }
    return data || null;
  } catch (e) {
    logToFile('⚠️ registration: user read threw', { userId, error: e.message }, 'warn');
    return null;
  }
}

/**
 * Mark the account complete AT THE SCREEN THAT ENDS THE FLOW, not at the terminal payload.
 *
 * Both SUCCESS branches below tell the teacher "Your registration is
 * complete." Until now neither wrote `registration_completed` — the flag was set only
 * when the terminal Flow payload later reached flow-response.handler.js
 * (handleRegistrationFlow). That is exactly the payload this file's own header documents
 * as unreliable ("the terminal Flow payload arrives with the earlier screens' values
 * empty… verified in the logs 2026-09-03"), which is why the NAME write was moved
 * per screen. The completion flag was never moved with it, so a teacher whose terminal
 * payload was lost ended registered-in-fact and unregistered-on-the-row.
 *
 * On prod that shows as a 76.7% completion rate over the last 7 days: of 30 named users
 * created in that window, 23 carry the flag. flow-response.handler.js still writes it too
 * — a second write of `true` is a no-op, and losing it there no longer loses the fact.
 */
async function markRegistrationComplete(userId) {
  await persistToUser(userId, {
    registration_completed: true,
    registration_completed_at: new Date().toISOString(),
  });
  // Not awaited: another live account with her school and name is recorded, never acted on (identity-events).
  require('../services/identity/identity-events').checkWouldMatch(userId, 'flow_endpoint').catch(() => {});
}

/**
 * Build the "Your portal is ready at <host>" line for the SUCCESS screen.
 * Returns just the welcome line if PORTAL_URL is unset, so cloners running
 * without a portal don't render a broken example-host string.
 */
function _buildPortalReadyMessage() {
  const { portalUrl } = require('../config/branding');
  const portal = portalUrl();
  if (!portal) return 'Your portal will be available soon.';
  // Strip protocol for readability in the WhatsApp Flow success card.
  const host = portal.replace(/^https?:\/\//, '');
  return `Your portal is ready at ${host}`;
}

/**
 * The PERSONAL_INFO screen's data payload.
 *
 * Extracted because FOUR code paths return this screen — INIT plus three BACK
 * routes — and each previously built the payload itself. Adding the language
 * question to only the INIT copy would have left the radio group with an empty
 * data-source on every back-navigation: the exact "the twenty-fourth site will
 * differ" failure this workstream keeps removing. One builder, four callers.
 *
 * @param {string} [currentLanguage] preserve her selection across BACK, so
 *   stepping back does not silently reset the answer to the default.
 */
function personalInfoData(currentLanguage) {
  return {
    countries: COUNTRIES_DROPDOWN,
    // Ask for the language up front, on the first screen she sees. Not asking is
    // the root cause of the whole language audit: 99.6% of teachers hold a
    // language nobody ever offered them, because this flow wrote eleven fields to
    // the users row and preferred_language was not one of them.
    //
    // Titles come from the registry, each in its own script, because she has not
    // told us her language yet — an English-only label is unreadable to exactly
    // the teachers most likely to want Urdu.
    languages: getOfferedLanguages().map(({ code, settingsTitle }) => ({
      id: code,
      title: settingsTitle,
    })),
    // Pre-selected so a teacher who taps straight through still lands on the
    // language ICT actually teaches in, rather than on the schema's English.
    init_language: clampLanguage(currentLanguage || offerDefaultLanguage()),
  };
}

/**
 * Handle INIT action - return PERSONAL_INFO screen with country dropdown only
 * Region is now on a separate screen, not included in INIT
 */
async function handleRegistrationInit(userId) {
  logToFile('📝 Registration flow INIT', { userId });

  // bd-x7aprz.2 — pre-filled from her row, so a teacher we partly know (a roster import, a coach
  // added her, a form she left half-way) only fills the gaps. Her language is pre-selected only
  // when SHE chose it (language_locked); the schema default 'en' was never a choice.
  const user = await readUser(userId);
  const chosen = user && user.language_locked ? user.preferred_language : null;

  // The v5 first screen, exactly as it is declared: v4 is no longer published on any environment
  // (staging and production took v5 on 2026-10-16 / 2026-10-19), so its countries and
  // init_country are not sent — every key a reply carries is one the screen declares
  // (tests/registration/bd-x7aprz9-finish-closes-flow.test.js).
  return { screen: 'PERSONAL_INFO', data: v5PersonalInfoData(user, chosen) };
}

/** PERSONAL_INFO as v5 declares it: the language question, pre-selected, and her name if we have it. */
function v5PersonalInfoData(user, chosenLanguage) {
  const { languages, init_language } = personalInfoData(chosenLanguage);
  return {
    languages,
    init_language,
    init_full_name: (user && typeof user.name === 'string' && user.name.trim()) || '',
  };
}

/**
 * Handle data_exchange for registration screens
 */
async function handleRegistrationDataExchange(userId, screen, screenData, flowToken, { signatureOk = false } = {}) {
  logToFile('📝 Registration flow data_exchange', {
    userId,
    screen,
    screenDataKeys: Object.keys(screenData || {}),
    screenData
  });

  if (screen === 'PERSONAL_INFO') {
    return await handlePersonalInfoSubmit(userId, screenData, flowToken);
  }

  if (screen === 'REGION_INFO') {
    return await handleRegionInfoSubmit(userId, screenData, flowToken);
  }

  if (screen === 'PROFESSIONAL_INFO') {
    return await handleProfessionalInfoSubmit(userId, screenData, flowToken);
  }

  if (screen === 'ORG_DETAILS') {
    return await handleOrgDetailsSubmit(userId, screenData, flowToken);
  }

  // v5 (bd-x7aprz.2)
  if (screen === 'ROLE_SCHOOL') {
    return await handleRoleSchoolSubmit(userId, screenData || {}, flowToken);
  }

  if (screen === 'SCHOOL_PICK') {
    return await handleSchoolPickSubmit(userId, screenData || {}, flowToken);
  }

  if (screen === 'BROWSE_SCHOOLS') {
    return await handleBrowseSubmit(userId, screenData || {}, flowToken);
  }

  if (screen === 'ADD_SCHOOL') {
    return await handleAddSchoolSubmit(userId, screenData || {}, flowToken);
  }

  if (screen === 'DUP_CHECK') {
    return await handleDupCheckSubmit(userId, screenData || {}, flowToken);
  }

  if (screen === 'IS_THIS_YOU') {
    return await handleIsThisYouSubmit(userId, screenData || {}, flowToken);
  }

  if (screen === 'TEACHING') {
    return await handleTeachingSubmit(userId, screenData || {}, flowToken, { signatureOk });
  }

  logToFile('⚠️ Unknown screen in registration flow', { screen });
  return createErrorResponse('Unknown screen');
}

/**
 * Handle PERSONAL_INFO screen submission
 * Split-screen routing - PK goes to REGION_INFO, others skip to PROFESSIONAL_INFO
 */
async function handlePersonalInfoSubmit(userId, screenData, flowToken) {
  const fullName = (screenData.full_name || '').trim();
  const country = screenData.country || '';

  if (!fullName) {
    return createErrorResponse('Name is required');
  }

  // v5 asks no country (every NIETE teacher is in Pakistan), so its first screen sends none.
  // v4 — still published on staging/prod until each is republished — always sends one.
  if (!Object.prototype.hasOwnProperty.call(screenData, 'country')) {
    return await handlePersonalInfoV5(userId, fullName, screenData, flowToken);
  }

  if (!country) {
    return createErrorResponse('Country is required');
  }

  // Clamped, not trusted. A stale published Flow version submits no language at
  // all, and a replayed payload could carry a code this deployment does not
  // serve — either way this must resolve to something offered rather than flow
  // onward as undefined and reach a write.
  const language = clampLanguage(screenData.language || offerDefaultLanguage());

  // Persist name + country to the account NOW (the terminal payload loses them — bd-2480).
  await persistToUser(userId, {
    name: fullName,
    country,
  });

  // Store partial registration data in Redis (region not collected yet)
  const regData = {
    full_name: fullName,
    country,
    region: null,
    language
  };
  await storeRegData(flowToken, regData);

  // Route based on country
  if (country === 'PK') {
    // Pakistan users → REGION_INFO screen
    const response = {
      screen: 'REGION_INFO',
      data: {
        regions: REGIONS_DROPDOWN
      }
    };

    logToFile('📤 PERSONAL_INFO → REGION_INFO (PK user)', {
      userId, country, response: JSON.stringify(response)
    });

    return response;
  }

  // Non-PK users → skip directly to PROFESSIONAL_INFO
  const response = {
    screen: 'PROFESSIONAL_INFO',
    data: {
      organizations: ORGANIZATIONS_DROPDOWN,
      grades: GRADES_DROPDOWN,
      subjects: SUBJECTS_DROPDOWN,
      roles: ROLES_DROPDOWN
    }
  };

  logToFile('📤 PERSONAL_INFO → PROFESSIONAL_INFO (non-PK, skipping region)', {
    userId, country, response: JSON.stringify(response)
  });

  return response;
}

/**
 * Handle REGION_INFO screen submission (new screen for PK users)
 * Updates Redis with selected region, navigates to PROFESSIONAL_INFO
 */
async function handleRegionInfoSubmit(userId, screenData, flowToken) {
  const province = screenData.region || null;

  // The screen has always carried the school's EMIS code (form.emis_code) and this handler
  // dropped it, storing only the province string. The EMIS is the one identifier the code
  // links on (users.school_id -> schools), so resolve it here; the stored region becomes the
  // school's sector, which is what every school-scoped read expects to find in users.region.
  // A miss keeps the old behaviour (province stored, no link) and is logged so it can be counted.
  const emisCode = String(screenData.emis_code == null ? '' : screenData.emis_code).trim();
  let school = null;
  if (emisCode) {
    school = await findSchoolByEmis(emisCode);
    if (!school) {
      logToFile('⚠️ registration: emis_not_found — province stored, no school link', { userId, emis_code: emisCode, province });
    }
  }
  const region = (school && school.region) || province;

  // Get stored data and update with region (+ the school, once known)
  const stored = await getRegData(flowToken);
  stored.region = region;
  if (school) stored.school_id = school.id;
  await storeRegData(flowToken, stored);
  await persistToUser(userId, school ? { region, school_id: school.id } : { region });

  const response = {
    screen: 'PROFESSIONAL_INFO',
    data: {
      organizations: ORGANIZATIONS_DROPDOWN,
      grades: GRADES_DROPDOWN,
      subjects: SUBJECTS_DROPDOWN,
      roles: ROLES_DROPDOWN
    }
  };

  logToFile('📤 REGION_INFO → PROFESSIONAL_INFO', {
    userId, region, response: JSON.stringify(response)
  });

  return response;
}

/**
 * Handle PROFESSIONAL_INFO screen submission
 * Organization is mandatory. If org is "other", navigate to ORG_DETAILS.
 * Otherwise, go directly to SUCCESS.
 */
async function handleProfessionalInfoSubmit(userId, screenData, flowToken) {
  const organization = screenData.organization || '';

  // Organization is mandatory
  if (!organization) {
    return createErrorResponse('Organization is required');
  }

  const stored = await getRegData(flowToken);
  const user = await readUser(userId);

  const allData = {
    ...stored,
    organization,
    school_name: (screenData.school_name || '').trim() || null,
    grade: screenData.grade || '',
    subjects: screenData.subjects || [],
    // The selection is carried into the completion payload — only a role the form may
    // grant, and never over an admin-set coach/AEO (registration-roles.js).
    // Her row unreadable → write no role: an unknown current role may be an admin-set coach.
    role: user ? roleToWrite(screenData.role, user.role) : null
  };

  // Persist role + professional fields NOW (org="other" adds ORG_DETAILS after this
  // screen, making it no longer the last screen, so the terminal payload drops the
  // role — bd-2773). Only the role id is validated; empties are skipped in persistToUser.
  await persistToUser(userId, {
    role: allData.role,
    school_name: allData.school_name,
    // users columns are grades_taught / subjects_taught (matching flow-response.handler); NOT
    // grade/subjects — a wrong name makes PostgREST reject the WHOLE update, which dropped the
    // role again on the org="other" path (bd-2773 verify, 2026-09-03: "Could not find the
    // 'subjects' column of 'users'").
    grades_taught: (Array.isArray(allData.grade) ? allData.grade.length : allData.grade) ? allData.grade : undefined,
    subjects_taught: (allData.subjects && allData.subjects.length) ? allData.subjects : undefined,
    organization: organization === 'other' ? undefined : organization,
  });

  // If org is "other", navigate to ORG_DETAILS for custom org name
  if (organization === 'other') {
    await storeRegData(flowToken, allData);

    const response = {
      screen: 'ORG_DETAILS',
      data: {}
    };

    logToFile('📤 PROFESSIONAL_INFO → ORG_DETAILS (org=other)', {
      userId, response: JSON.stringify(response)
    });

    return response;
  }

  // Non-"other" org → go directly to SUCCESS. This screen ENDS the flow, so the account
  // is marked complete here rather than waiting on the terminal payload.
  await markRegistrationComplete(userId);
  await deleteRegData(flowToken);

  const response = {
    screen: 'SUCCESS',
    data: {
      extension_message_response: {
        params: {
          flow_token: flowToken,
          full_name: allData.full_name || '',
          country: allData.country || '',
          region: allData.region || null,
          organization: allData.organization || null,
          organization_other: null,
          school_name: allData.school_name || null,
          grade: allData.grade || '',
          subjects: allData.subjects || [],
          role: allData.role || null, // bd-2404
          // Her language choice, carried to the terminal payload so the
          // completion handler can WRITE it and greet her in it.
          language: clampLanguage(allData.language || offerDefaultLanguage())
        }
      },
      welcome_message: `Welcome, ${allData.full_name || 'Teacher'}! Your registration is complete.`,
      portal_message: _buildPortalReadyMessage()
    }
  };

  logToFile('📤 PROFESSIONAL_INFO → SUCCESS', {
    userId, allData, response: JSON.stringify(response)
  });

  return response;
}

/**
 * Handle ORG_DETAILS screen submission
 * Collects custom organization name when user selected "Other".
 * Combines with stored data from Redis and returns SUCCESS.
 */
async function handleOrgDetailsSubmit(userId, screenData, flowToken) {
  const organizationOther = (screenData.organization_other || '').trim();

  // Custom org name is mandatory when "Other" is selected
  if (!organizationOther) {
    return createErrorResponse('Please enter your organization name');
  }

  const stored = await getRegData(flowToken);
  // ORG_DETAILS is the last screen on the org="other" path — mark complete here too.
  await markRegistrationComplete(userId);
  await deleteRegData(flowToken);

  const response = {
    screen: 'SUCCESS',
    data: {
      extension_message_response: {
        params: {
          flow_token: flowToken,
          full_name: stored.full_name || '',
          country: stored.country || '',
          region: stored.region || null,
          organization: stored.organization || 'other',
          organization_other: organizationOther,
          school_name: stored.school_name || null,
          grade: stored.grade || '',
          subjects: stored.subjects || [],
          role: stored.role || null, // bd-2404
          language: clampLanguage(stored.language || offerDefaultLanguage())
        }
      },
      welcome_message: `Welcome, ${stored.full_name || 'Teacher'}! Your registration is complete.`,
      portal_message: _buildPortalReadyMessage()
    }
  };

  logToFile('📤 ORG_DETAILS → SUCCESS', {
    userId, organizationOther, response: JSON.stringify(response)
  });

  return response;
}

/**
 * Handle BACK navigation between screens
 * Updated for split-screen routing
 * Added ORG_DETAILS → PROFESSIONAL_INFO
 */
async function handleRegistrationBack(userId, screen, flowToken) {
  logToFile('📝 Registration flow BACK', { userId, screen });

  // BACK from ORG_DETAILS → PROFESSIONAL_INFO
  if (screen === 'ORG_DETAILS') {
    return {
      screen: 'PROFESSIONAL_INFO',
      data: {
        organizations: ORGANIZATIONS_DROPDOWN,
        grades: GRADES_DROPDOWN,
        subjects: SUBJECTS_DROPDOWN,
      roles: ROLES_DROPDOWN
      }
    };
  }

  if (screen === 'REGION_INFO') {
    // REGION_INFO → back to PERSONAL_INFO. Her stored answer is re-read so that
    // stepping back does not silently reset the language she already picked.
    const stored = await getRegData(flowToken);
    return {
      screen: 'PERSONAL_INFO',
      data: personalInfoData(stored && stored.language)
    };
  }

  if (screen === 'PROFESSIONAL_INFO') {
    // Check if user is PK → go back to REGION_INFO, else → PERSONAL_INFO
    const stored = await getRegData(flowToken);

    if (stored.country === 'PK') {
      return {
        screen: 'REGION_INFO',
        data: {
          regions: REGIONS_DROPDOWN
        }
      };
    }

    // Non-PK user → back to PERSONAL_INFO
    return {
      screen: 'PERSONAL_INFO',
      data: personalInfoData(stored && stored.language)
    };
  }

  // v5 screens step back to the screen before them, with that screen's declared data.
  // (The v5 Flow sets no refresh_on_back, so the client normally goes back on its own; this is
  // the answer if a BACK ever reaches the endpoint.)
  if (['ROLE_SCHOOL', 'SCHOOL_PICK', 'IS_THIS_YOU', 'TEACHING', 'BROWSE_SCHOOLS', 'ADD_SCHOOL', 'DUP_CHECK'].includes(screen)) {
    const stored = await getRegData(flowToken);
    const user = await readUser(userId);
    const language = await screenLanguage(stored, user);
    if (screen === 'ROLE_SCHOOL') {
      return { screen: 'PERSONAL_INFO', data: v5PersonalInfoData(user, language) };
    }
    // bd-d2bdah: the v7 screens all step back to the one that asked the role and area.
    if (screen === 'SCHOOL_PICK' || screen === 'BROWSE_SCHOOLS' || screen === 'ADD_SCHOOL' || screen === 'DUP_CHECK') {
      return roleSchoolResponse(userId, user, language, stored);
    }
    if (stored.create === true) {
      const area = await areaFrom(stored.area);
      if (area) return schoolPickResponseV7(userId, user, language, stored.school_query || '', area);
    }
    return schoolPickResponse(userId, user, language, stored.school_query || '');
  }

  // Default: go to PERSONAL_INFO
  return {
    screen: 'PERSONAL_INFO',
    data: v5PersonalInfoData(null, null)
  };
}

// --- v5 (bd-x7aprz.2): name + language → role + school search → pick → grades + subjects ---
//
// The operator, 2026-10-16: no Country or Organization question (set automatically), roles
// Teacher / Principal only, the school CHOSEN from the schools table (searched, never typed in
// as free text), and a teacher whose school is not there finishes without one. Every screen
// writes what it collected to her row as it is submitted, as v4 does, so nothing depends on the
// terminal payload. Screens after the first speak the language she picked on it.

const SCHOOL_RESULTS = 10;
const NONE = 'none';
const FORM_REV = '6';                          // v6 sends it from SCHOOL_PICK, IS_THIS_YOU and TEACHING
const FORM_REV_V7 = '7';                       // v7 (bd-d2bdah) sends it from every screen after the first and is a superset of v6
const isV6Plus = (rev) => rev === FORM_REV || rev === FORM_REV_V7;
const BROWSE = 'browse';                       // SCHOOL_PICK answer: "all schools in {area}"
const ADD = 'add';                             // SCHOOL_PICK / BROWSE_SCHOOLS answer: "none of these — add my school"
const BROWSE_MAX = 198;                        // a Flow dropdown holds 200 options: the list, plus the "add" row, plus room
const ITU_ANSWERS = ['yes', 'no', 'not_sure'];
const IsThisYou = () => require('../services/identity/is-this-you');   // lazy: importing stays side-effect free

const GRADE_IDS = GRADES_DROPDOWN.map((g) => g.id);
const SUBJECT_IDS = SUBJECTS_DROPDOWN.map((s) => s.id);

// Grade/subject option titles: the class catalog's own labels where it has the code, the
// registration keys where it does not (its codes are the seeded reference set).
const EXTRA_GRADE_KEYS = { higher_secondary: 'regGradeHigherSecondary' };
const EXTRA_SUBJECT_KEYS = {
  islamiat: 'regSubjectIslamiat', physics: 'regSubjectPhysics', chemistry: 'regSubjectChemistry',
  biology: 'regSubjectBiology', social_studies: 'regSubjectSocialPakStudies',
  computer_science: 'regSubjectComputerScience', other: 'regSubjectOther',
};

const ux = (key, language, params) => resolveUx(key, { language, params });
const cut = (s, n) => { const a = [...String(s || '')]; return a.length <= n ? a.join('') : `${a.slice(0, n - 1).join('')}…`; };
const firstName = (s) => String(s || '').trim().split(/\s+/)[0] || '';

function gradeOptions(language) {
  return GRADE_IDS.map((id) => ({
    id,
    title: EXTRA_GRADE_KEYS[id] ? ux(EXTRA_GRADE_KEYS[id], language) : (gradeLabelFor(id, language) || id),
  }));
}

function subjectOptions(language) {
  return SUBJECT_IDS.map((id) => ({
    id,
    title: EXTRA_SUBJECT_KEYS[id] ? ux(EXTRA_SUBJECT_KEYS[id], language) : (subjectLabelFor(id, language) || id),
  }));
}

function roleOptions(language) {
  const KEY = { teacher: 'regFormRoleTeacher', principal: 'regFormRolePrincipal' };
  return ROLES_DROPDOWN.map(({ id }) => ({ id, title: KEY[id] ? ux(KEY[id], language) : id }));
}

/**
 * A school as a radio option. The SAME fields on every row (the NavigationList lesson, whatsapp-flows
 * rule 15): title = the name without its level bracket, cut to Meta's 30; description = the full
 * name, the sector and the EMIS. School names are Latin, so the description is safe from the
 * Urdu-script list-chrome defect.
 */
function schoolOption(s, language) {
  const short = String(s.name).replace(/\(\s*[ivxlc]+\s*-\s*[ivxlc]+\s*\)/gi, ' ').replace(/\s+/g, ' ').trim() || s.name;
  // bd-d2bdah: a school a teacher added says so, in her language (only when the caller passes one: v6 rows never do).
  const added = language && isTeacherCreated(s) ? ux('regFormTeacherAdded', language) : null;
  return {
    id: String(s.id),
    title: cut(short, 30),
    description: cut([s.name, s.region, s.emis ? `EMIS ${s.emis}` : null, added].filter(Boolean).join(' · '), 300),
  };
}
const isTeacherCreated = (s) => Boolean(s && (s.teacherCreated === true || s.source_system === 'teacher_created'));

/**
 * The words a v5 screen shows, in her language. Exported so the caps test can measure every string
 * the endpoint can serve, in both languages, without standing up a Flow.
 */
function screenCopy(screen, language, { query = '', name = '', count = 0, school = '', last2 = null, check = false, area = '', typed = '', kind = 'similar', teacherCreated = false, v7 = false } = {}) {
  const lang = clampLanguage(language);
  if (screen === 'ROLE_SCHOOL') {
    return {
      t_heading: ux('regFormRoleSchoolHeading', lang),
      t_role_label: ux('regFormRoleLabel', lang),
      t_search_label: ux('regFormSearchLabel', lang),
      t_search_help: ux('regFormSearchHelp', lang),
      t_search: ux('regFormSearchButton', lang),
      roles: roleOptions(lang),
      // bd-d2bdah: only a v7 form declares these (roleSchoolResponse adds them for it).
      ...(v7 ? { t_area_label: ux('regFormAreaLabel', lang), t_not_listed: ux('regFormNotListed', lang) } : {}),
    };
  }
  if (screen === 'BROWSE_SCHOOLS') {
    return {
      t_heading: ux('regFormBrowseHeading', lang, { area: cut(area, 30) }),
      t_note: ux('regFormPickAllNote', lang, { area: cut(area, 30) }),
      t_pick_label: ux('regFormPickLabel', lang),
      t_next: ux('regFormNext', lang),
    };
  }
  if (screen === 'ADD_SCHOOL') {
    return {
      t_heading: ux('regFormAddHeading', lang),
      t_name_label: ux('regFormNameLabel', lang),
      t_area_label: ux('regFormAreaLabel', lang),
      t_emis_label: ux('regFormEmisLabel', lang),
      t_emis_help: ux('regFormEmisHelp', lang),
      t_nfe_ask: ux('regFormNfeAsk', lang),
      t_nfe_label: ux('regFormNfeLabel', lang),
      t_add: ux('regFormAddButton', lang),
      nfe_options: [
        { id: 'yes', title: ux('regFormNfeYes', lang) },
        { id: 'no', title: ux('regFormNfeNo', lang) },
        { id: 'not_sure', title: ux('regFormNfeNotSure', lang) },
      ],
    };
  }
  if (screen === 'DUP_CHECK') {
    const emis = kind === 'emis';
    return {
      t_heading: ux('regFormDupHeading', lang),
      t_body: emis
        ? ux('regFormDupBodyEmis', lang, { school: cut(school, 60), area: cut(area, 30) })
        : ux('regFormDupBodySimilar', lang, {
          typed: cut(typed, 60), area: cut(area, 30), school: cut(school, 60), by: teacherCreated ? ux('regFormDupBy', lang) : '',
        }),
      t_answer_label: ux('regFormItuLabel', lang),
      t_next: ux('regFormContinue', lang),
      dup_options: [
        { id: 'same', title: ux('regFormDupSame', lang) },
        { id: 'different', title: ux(emis ? 'regFormDupWrongEmis' : 'regFormDupDifferent', lang) },
      ],
    };
  }
  if (screen === 'SCHOOL_PICK') {
    return {
      t_heading: ux('regFormPickHeading', lang),
      t_note: v7
        ? ux(count > 0 ? 'regFormPickNoteV7' : 'regFormPickNothingV7', lang, { query: cut(query, 40), area: cut(area, 30) })
        : ux(count > 0 ? 'regFormPickNote' : 'regFormPickNothing', lang, { query: cut(query, 40) }),
      t_pick_label: ux('regFormPickLabel', lang),
      t_next: ux('regFormNext', lang),
      none_option: [{ id: NONE, title: ux('regFormPickNone', lang) }],
    };
  }
  if (screen === 'TEACHING') {
    return {
      t_heading: ux('regFormTeachHeading', lang),
      t_note: ux('regFormTeachNote', lang),
      t_grades: ux('regFormGradesLabel', lang),
      t_subjects: ux('regFormSubjectsLabel', lang),
      t_finish: ux('regFormFinish', lang),
      grades: gradeOptions(lang),
      subjects: subjectOptions(lang),
    };
  }
  if (screen === 'IS_THIS_YOU') {
    // Only her own typed first name, the school she picked and at most two digits of the other number (D4).
    const params = { name: cut(name, 30), school: cut(school, 30) };
    const digits = /^\d{2}$/.test(String(last2 || ''));
    return {
      t_heading: ux('regFormItuHeading', lang),
      // check (bd-apnnh2.28.2): the same words, ending in a request for a check instead of a promise to link.
      t_body: check === true
        ? (digits ? ux('regFormItuBodyCheck', lang, { ...params, last2 }) : ux('regFormItuBodyCheckNoDigits', lang, params))
        : (digits ? ux('regFormItuBody', lang, { ...params, last2 }) : ux('regFormItuBodyNoDigits', lang, params)),
      t_answer_label: ux('regFormItuLabel', lang),
      answers: [
        { id: 'yes', title: ux('regFormItuYes', lang) },
        { id: 'no', title: ux('regFormItuNo', lang) },
        { id: 'not_sure', title: ux('regFormItuNotSure', lang) },
      ],
      t_next: ux('regFormNext', lang),
    };
  }
  if (screen === 'SUCCESS') {
    return {
      t_heading: ux('regFormDoneHeading', lang),
      welcome_message: ux('regFormDoneBody', lang, { name: firstName(name) || '🙂' }),
      t_done: ux('regFormDoneButton', lang),
    };
  }
  return {};
}

/** Her language for the screens after the first: what she picked there, else her row. */
async function screenLanguage(stored, user) {
  if (stored && stored.language) return clampLanguage(stored.language);
  return clampLanguage((user && user.language_locked && user.preferred_language) || offerDefaultLanguage());
}

// A hidden Dropdown still needs a non-empty source: this is what a v7 form gets when the switch is off for her.
const PLACEHOLDER_AREAS = [{ id: '-', title: '-' }];

/** The switch for her phone, read once at the first screen and remembered in her state. Never throws. */
async function createEnabledFor(user) {
  try { return (await SchoolCreateFlags().enabledFor(user && user.phone_number)) === true; } catch (_) { return false; }
}

/** Has she joined a school through a colleague's invite? false on any read failure. */
async function hasInviteJoin(userId) {
  try { return (await require('../services/schools/school-invite.service').hasJoin(userId)) === true; } catch (_) { return false; }
}

/** An area from the phone, looked up (never trusted). null when it is not one of ours or the read fails. */
async function areaFrom(id) {
  try { return await SchoolCreate().areaById(id); } catch (_) { return null; }
}

const asBool = (v) => v === true || v === 'true' || v === 1 || v === '1';

/**
 * A test number (users.is_test_user) sees, and is duplicate-checked against, the schools other test numbers added: those
 * rows are marked is_probable_test so no real teacher, dashboard or coach ever sees them, and the operator tests with such
 * numbers. A real teacher passes false and never meets one.
 */
const testCohort = (user) => ({ includeTest: Boolean(user && user.is_test_user === true) });

async function roleSchoolResponse(userId, user, language, stored = {}) {
  const current = user && user.school_id ? await findPickableSchool(user.school_id, testCohort(user)) : null;
  const rev7 = stored && stored.rev7 === true;
  const create = rev7 && stored.create === true;
  const { roles, ...copy } = screenCopy('ROLE_SCHOOL', language, { v7: rev7 });
  let v7Data = {};
  if (rev7) {
    let areas = PLACEHOLDER_AREAS;
    if (create) {
      try { areas = await SchoolCreate().listAreas(); } catch (_) { areas = []; }
      if (!areas.length) areas = PLACEHOLDER_AREAS;
    }
    v7Data = {
      show_area: create, area_required: create, query_required: !create, areas,
      ...(create && stored.area ? { init_area: String(stored.area) } : {}),
    };
  }
  return {
    screen: 'ROLE_SCHOOL',
    data: {
      ...copy,
      roles,
      // An admin-set coach/AEO is not asked: the form cannot change her role, so it does not pretend.
      show_role: !isAdminRole(user && user.role),
      init_role: formRole(user && user.role) || 'teacher',
      // A school already on her row is searched for her, so confirming it is one tap. An initial
      // value is SENT only when there is one — the shape production v4 already runs on.
      ...(current ? { init_query: current.name } : {}),
      ...v7Data,
    },
  };
}

async function handlePersonalInfoV5(userId, fullName, screenData, flowToken) {
  const language = clampLanguage(screenData.language || offerDefaultLanguage());
  const user = await readUser(userId);

  // Organization is no longer asked: the deployment's own, only where the row has none (an
  // organization a roster import set is kept). Remembered as a DEFAULT, so the school she picks
  // next can replace it with its region's owner (bd-97daxo.6).
  const orgDefaulted = !(user && user.organization);
  await persistToUser(userId, {
    name: fullName,
    country: 'PK',
    organization: orgDefaulted ? NIETE_ORGANIZATION : undefined,
  });

  // She chose it — through the ONE writer, locked, so a later recording cannot flip it.
  try {
    const { setUserLanguage } = require('../utils/language-cache');
    const ok = await setUserLanguage(userId, language, true);
    if (!ok) logToFile('⚠️ registration: language write rejected', { userId, language }, 'warn');
  } catch (e) {
    logToFile('⚠️ registration: language write threw', { userId, language, error: e.message }, 'warn');
  }

  // bd-d2bdah: a v7 form is told, for this one sign-up, whether she may add her own school. Decided here, once, so the
  // switch flipping half-way never changes the screens under her.
  const rev7 = screenData.form_rev === FORM_REV_V7;
  const create = rev7 ? await createEnabledFor(user) : false;
  const state = { v: 5, full_name: fullName, language, org_defaulted: orgDefaulted, ...(rev7 ? { rev7: true, create } : {}) };
  // A colleague who joined her school from a peer's invite already has it on her row: ask only her classes.
  if (create && user && user.school_id && await hasInviteJoin(userId)) {
    await storeRegData(flowToken, { ...state, school_id: user.school_id, joined: true });
    logToFile('📤 PERSONAL_INFO → TEACHING (joined from an invite)', { userId, language });
    return teachingResponse(user, language);
  }
  await storeRegData(flowToken, state);
  const response = await roleSchoolResponse(userId, user, language, state);
  logToFile('📤 PERSONAL_INFO → ROLE_SCHOOL (v5)', { userId, language, showRole: response.data.show_role });
  return response;
}

async function handleRoleSchoolSubmit(userId, screenData, flowToken) {
  const stored = await getRegData(flowToken);
  const user = await readUser(userId);
  const language = await screenLanguage(stored, user);

  // Her row unreadable → write no role: an unknown current role may be an admin-set coach.
  const role = user ? roleToWrite(screenData.role, user.role) : null;
  if (role) await persistToUser(userId, { role });
  else if (screenData.role) logToFile('📝 registration: role not written', { userId, submitted: String(screenData.role).slice(0, 20), existing: user && user.role });

  const query = String(screenData.school_query || '').trim().slice(0, 80);
  const base = { ...stored, role: role || stored.role || null, school_query: query };

  // bd-d2bdah (v7): search by name INSIDE her area, "my school isn't listed" up front, no EMIS gate anywhere.
  if (stored.create === true && screenData.form_rev === FORM_REV_V7) {
    const area = await areaFrom(screenData.area);
    if (!area) {
      // A required field the phone could not have left empty: an id we do not know. Nothing to search, nothing to write.
      logToFile('⚠️ registration: v7 area not recognised — finishing without a school', { userId, area: String(screenData.area || '').slice(0, 40) }, 'warn');
      await storeRegData(flowToken, { ...base, area: null, school_id: null });
      return teachingResponse(user, language);
    }
    await storeRegData(flowToken, { ...base, area: area.id });
    if (asBool(screenData.not_listed)) return addSchoolResponse(language, { ...base, area: area.id }, area);
    if (!query) return browseResponse(userId, language, area, user);
    return schoolPickResponseV7(userId, user, language, query, area);
  }
  await storeRegData(flowToken, base);
  return schoolPickResponse(userId, user, language, query);
}

/** SCHOOL_PICK for a v7 form: the matches inside her area, then "all schools in {area}" and "add my school". */
async function schoolPickResponseV7(userId, user, language, query, area) {
  let results = [];
  try { results = await searchSchoolsInArea(query, { limit: SCHOOL_RESULTS, area, ...testCohort(user) }); } catch (e) {
    logToFile('⚠️ registration: area search failed — offering browse and add only', { userId, error: e.message }, 'warn');
  }
  logToFile('🔎 registration: school search (area)', { userId, query, area: area.id, results: results.length });
  const copy = screenCopy('SCHOOL_PICK', language, { query, count: results.length, area: area.title, v7: true });
  const { none_option: _drop, ...rest } = copy;
  const schools = [
    ...results.map((s) => schoolOption(s, language)),
    { id: BROWSE, title: ux('regFormPickBrowse', language, { area: cut(area.title, 14) }) },
    { id: ADD, title: ux('regFormPickAdd', language) },
  ];
  const mine = user && user.school_id && results.some((s) => String(s.id) === String(user.school_id));
  return { screen: 'SCHOOL_PICK', data: { ...rest, schools, ...(mine ? { init_school: String(user.school_id) } : {}) } };
}

/** BROWSE_SCHOOLS: every pickable school of her area (the cap leaves room for the "add" row). */
async function browseResponse(userId, language, area, user = null) {
  let all = [];
  try { all = await listSchoolsInArea(area, testCohort(user)); } catch (e) {
    logToFile('⚠️ registration: area list failed — offering add only', { userId, error: e.message }, 'warn');
  }
  const schools = [...all.slice(0, BROWSE_MAX).map((s) => schoolOption(s, language)), { id: ADD, title: ux('regFormPickAdd', language) }];
  return { screen: 'BROWSE_SCHOOLS', data: { ...screenCopy('BROWSE_SCHOOLS', language, { area: area.title }), schools } };
}

/** ADD_SCHOOL, with her area (and any name she typed) carried over. */
async function addSchoolResponse(language, stored, area) {
  let areas = [];
  try { areas = await SchoolCreate().listAreas(); } catch (_) { areas = []; }
  if (!areas.length) areas = [{ id: area.id, title: area.title }];
  return {
    screen: 'ADD_SCHOOL',
    data: {
      ...screenCopy('ADD_SCHOOL', language),
      areas,
      init_area: area.id,
      ...(stored.school_query ? { init_name: String(stored.school_query).slice(0, 80) } : {}),
    },
  };
}

async function schoolPickResponse(userId, user, language, query) {
  const results = await searchSchools(query, { limit: SCHOOL_RESULTS });
  logToFile('🔎 registration: school search', { userId, query, results: results.length });
  const { none_option: noneOption, ...copy } = screenCopy('SCHOOL_PICK', language, { query, count: results.length });
  const schools = [...results.map(schoolOption), ...noneOption];
  const mine = user && user.school_id && results.some((s) => String(s.id) === String(user.school_id));
  return {
    screen: 'SCHOOL_PICK',
    data: { ...copy, schools, ...(mine ? { init_school: String(user.school_id) } : {}) },
  };
}

/**
 * The organization to write when she picks a school, or undefined to leave hers as it is (bd-97daxo.6).
 *
 * A teacher at a Gilgit-Baltistan school belongs to Moawin, not FDE: the owner of each region is in
 * the region registry (region_features.organization). Only a teacher whose organization was the
 * form's own default — none on her row when the form began — takes it from her school; one a roster
 * import or a migration set is hers and stays. A region the registry does not list, or a registry
 * that cannot be read, gives the deployment's own, as before: registration never stops over this.
 */
async function organizationForPickedSchool(userId, user, stored, school) {
  // Her row unreadable and no note from the first screen → write nothing: an unknown organization
  // may be one an import set (the same caution as the role).
  const defaulted = (stored && stored.org_defaulted === true) || Boolean(user && !user.organization);
  if (!defaulted) return undefined;
  let owner = null;
  try {
    const { organizationForRegion } = require('../services/region-registry');
    owner = await organizationForRegion(require('../config/supabase'), school.region);
  } catch (e) {
    let tk = null;
    try { tk = require('../services/quiz/web-quiz-kid').tk(userId); } catch (_) { /* no key → no reference */ }
    logToFile('⚠️ registration: region registry unreadable — organization stays the default', { tk, region: school.region, error: e.message }, 'warn');
  }
  return owner || NIETE_ORGANIZATION;
}

function idsFrom(value, allowed) {
  let list = value;
  if (typeof list === 'string') {
    try { list = JSON.parse(list); } catch (_) { list = list.split(','); }
  }
  if (!Array.isArray(list)) return [];
  return [...new Set(list.map((x) => String(x == null ? '' : x).trim()).filter((x) => allowed.includes(x)))];
}

async function handleSchoolPickSubmit(userId, screenData, flowToken) {
  const stored = await getRegData(flowToken);
  const user = await readUser(userId);
  const language = await screenLanguage(stored, user);

  const picked = String(screenData.school_id || '').trim();
  const area = stored.create === true ? await areaFrom(stored.area) : null;
  // bd-d2bdah: the two extra rows of a v7 pick list. Only meaningful for a sign-up that may add a school.
  if (area && picked === BROWSE) return browseResponse(userId, language, area, user);
  if (area && picked === ADD) return addSchoolResponse(language, stored, area);
  return chooseSchool({ userId, user, stored, flowToken, language, picked, formRev: screenData.form_rev });
}

/**
 * She picked (or declined) a school from a list: write it to her row, then "is this you?" (a v6+ form, a real school)
 * or TEACHING. Shared by SCHOOL_PICK, BROWSE_SCHOOLS and "yes, that one" on DUP_CHECK.
 */
async function chooseSchool({ userId, user, stored, flowToken, language, picked, formRev }) {
  let schoolId = null;
  let school = null;
  if (picked && picked !== NONE) {
    // Never trust the id the phone sends: it must be a real, non-test school.
    school = await findPickableSchool(picked, testCohort(user));
    if (school) {
      schoolId = school.id;
      // The school's sector is what every school-scoped read expects in users.region (bd-z8p96),
      // and the region's owner is her organization when she had none of her own (bd-97daxo.6).
      await persistToUser(userId, {
        school_id: school.id,
        region: school.region || undefined,
        organization: await organizationForPickedSchool(userId, user, stored, school),
      });
    } else {
      logToFile('⚠️ registration: picked school is not pickable — nothing stored', { userId, picked: String(picked).slice(0, 40) }, 'warn');
    }
  }
  const nextState = { ...stored, school_id: schoolId || (picked === NONE ? null : stored.school_id || null), itu: null, pending: null };
  await storeRegData(flowToken, nextState);

  // "Is this you?": only a v6+ form has the screen, and only a real school can have a match.
  if (isV6Plus(formRev) && school) {
    const fullName = stored.full_name || (user && user.name) || '';
    const offer = await IsThisYou().offer({ userId, schoolId: school.id, fullName });   // never throws
    if (offer.ask) {
      await storeRegData(flowToken, { ...nextState, itu: { candidateId: offer.candidate.id, schoolId: school.id, state: offer.state, answer: null } });
      return {
        screen: 'IS_THIS_YOU',
        // bd-apnnh2.28.4: a Yes links only an unused account; one in use, or used and gone quiet (silent), goes to a
        // person at Finish (decide: record_active, record_used), so its question asks for a check. A state this code
        // does not know never promises a link either.
        data: screenCopy('IS_THIS_YOU', language, {
          name: firstName(fullName), school: schoolOption(school).title, last2: offer.candidate.last2, check: offer.state !== 'unused',
        }),
      };
    }
  }
  return teachingResponse(user, language);
}

// --- v7 (bd-d2bdah): browse, add your school, the duplicate gate ---

/** BROWSE_SCHOOLS answer: a school of her area, or "add". */
async function handleBrowseSubmit(userId, screenData, flowToken) {
  const stored = await getRegData(flowToken);
  const user = await readUser(userId);
  const language = await screenLanguage(stored, user);
  const picked = String(screenData.school_id || '').trim();
  if (stored.create !== true) return teachingResponse(user, language);
  if (picked === ADD) {
    const area = await areaFrom(stored.area);
    if (area) return addSchoolResponse(language, stored, area);
    return teachingResponse(user, language);
  }
  return chooseSchool({ userId, user, stored, flowToken, language, picked, formRev: screenData.form_rev });
}

/**
 * ADD_SCHOOL answer: clean what she typed, run the HARD duplicate gate, then either create the school or ask "is it
 * one of these?". Every failure here finishes her sign-up without a school (as "none of these" always has): a broken
 * add-a-school path must never be a reason a teacher cannot register.
 */
async function handleAddSchoolSubmit(userId, screenData, flowToken) {
  const stored = await getRegData(flowToken);
  const user = await readUser(userId);
  const language = await screenLanguage(stored, user);
  if (stored.create !== true || !user) return teachingResponse(user, language);

  const area = await areaFrom(screenData.area);
  const nfe = ['yes', 'no', 'not_sure'].includes(screenData.nfe) ? screenData.nfe : 'not_sure';
  let v = SchoolCreate().validate({ name: screenData.school_name, emis: screenData.emis, nfe });
  // An EMIS that is not digits is dropped, not an error: EMIS is optional and never a gate.
  if (!v.ok && v.field === 'emis') v = SchoolCreate().validate({ name: screenData.school_name, emis: '', nfe });
  if (!area || !v.ok) {
    logToFile('⚠️ registration: add-school answer not usable — finishing without a school', { userId, field: !area ? 'area' : v.field }, 'warn');
    return teachingResponse(user, language);
  }

  let dup;
  try {
    dup = await SchoolCreate().checkDuplicate({ name: v.name, emis: v.emis, area, ...testCohort(user) });
  } catch (e) {
    logToFile('⚠️ registration: duplicate check failed — nothing created, finishing without a school', { userId, error: e.message }, 'warn');
    return teachingResponse(user, language);
  }
  const pending = { name: v.name, emis: v.emis, nfe, areaId: area.id };
  if (dup && (dup.kind === 'similar' || dup.kind === 'emis') && dup.school) {
    await storeRegData(flowToken, {
      ...stored, area: area.id,
      pending: { ...pending, dupKind: dup.kind, dupSchoolId: dup.school.id },
    });
    return {
      screen: 'DUP_CHECK',
      data: screenCopy('DUP_CHECK', language, {
        kind: dup.kind, typed: v.name, area: area.title, school: dup.school.name, teacherCreated: isTeacherCreated(dup.school),
      }),
    };
  }
  return createAndContinue({ userId, user, stored: { ...stored, area: area.id }, flowToken, language, pending, area, possibleDuplicateOf: null });
}

/** DUP_CHECK answer: "yes, that one" joins it; "no" creates hers, flagged as a possible copy for a reviewer. */
async function handleDupCheckSubmit(userId, screenData, flowToken) {
  const stored = await getRegData(flowToken);
  const user = await readUser(userId);
  const language = await screenLanguage(stored, user);
  const pending = stored.pending;
  if (stored.create !== true || !pending || !user) return teachingResponse(user, language);

  if (screenData.dup_choice === 'same') {
    return chooseSchool({ userId, user, stored, flowToken, language, picked: pending.dupSchoolId, formRev: screenData.form_rev });
  }
  const area = await areaFrom(pending.areaId);
  if (!area) return teachingResponse(user, language);
  // The wrong-EMIS case: the number she typed is another school's, so hers is created without it.
  const kept = pending.dupKind === 'emis' ? { ...pending, emis: null } : pending;
  return createAndContinue({ userId, user, stored, flowToken, language, pending: kept, area, possibleDuplicateOf: pending.dupSchoolId || null });
}

/** Create the school she described and write it to her row. Any failure → TEACHING without a school. */
async function createAndContinue({ userId, user, stored, flowToken, language, pending, area, possibleDuplicateOf }) {
  let res;
  try {
    res = await SchoolCreate().createSchool({ user, name: pending.name, emis: pending.emis, nfe: pending.nfe, area, possibleDuplicateOf });
  } catch (e) {
    logToFile('⚠️ registration: school create threw — finishing without a school', { userId, error: e.message }, 'warn');
    res = { ok: false, reason: 'error' };
  }
  // A teacher who added the same name a moment earlier won the table's unique key: hers is that row.
  const school = res && (res.ok || res.reason === 'exists') ? res.school : null;
  if (!school) {
    await storeRegData(flowToken, { ...stored, pending: null });
    return teachingResponse(user, language);
  }
  await persistToUser(userId, {
    school_id: school.id,
    region: school.region || area.region || undefined,
    organization: await organizationForPickedSchool(userId, user, stored, { region: school.region || area.region }),
  });
  await storeRegData(flowToken, {
    ...stored, school_id: school.id, created_school_id: res.ok ? school.id : null, itu: null, pending: null,
  });
  return teachingResponse(user, language);
}

/** TEACHING, pre-filled from HER OWN row only, never from a matched account (D4). */
function teachingResponse(user, language) {
  const { grades, subjects, ...copy } = screenCopy('TEACHING', language);
  const initGrades = idsFrom(user && user.grades_taught, GRADE_IDS);
  const initSubjects = idsFrom(user && user.subjects_taught, SUBJECT_IDS);
  return {
    screen: 'TEACHING',
    data: {
      ...copy,
      grades,
      subjects,
      ...(initGrades.length ? { init_grades: initGrades } : {}),
      ...(initSubjects.length ? { init_subjects: initSubjects } : {}),
    },
  };
}

/** IS_THIS_YOU: store the answer; nothing is written to any account until Finish. */
async function handleIsThisYouSubmit(userId, screenData, flowToken) {
  const stored = await getRegData(flowToken);
  const user = await readUser(userId);
  const language = await screenLanguage(stored, user);
  const answer = ITU_ANSWERS.includes(screenData.is_this_you) ? screenData.is_this_you : 'no';
  if (stored.itu) {
    await storeRegData(flowToken, { ...stored, itu: { ...stored.itu, answer } });
    IsThisYou().recordAnswer(userId, stored.itu, answer);
  }
  return teachingResponse(user, language);
}

/** After a claim: what she told the earlier screens, onto the account she claimed. Same guards as those screens. */
async function carryAnswers(ownerId, owner, stored) {
  // stored.school_id was validated when she picked it; a test number's school is still hers when she claims an account.
  const school = stored.school_id ? await findPickableSchool(stored.school_id, { includeTest: true }) : null;
  await persistToUser(ownerId, {
    name: stored.full_name || undefined,
    region: school ? school.region || undefined : undefined,              // the school's sector, as SCHOOL_PICK writes it
    role: owner && stored.role ? roleToWrite(stored.role, owner.role) || undefined : undefined,   // never over an admin-set role
    organization: owner && !owner.organization && school
      ? await organizationForPickedSchool(ownerId, owner, {}, school) : undefined,
  });
  if (stored.language) {
    try {
      await require('../utils/language-cache').setUserLanguage(ownerId, clampLanguage(stored.language), true);
    } catch (e) {
      logToFile('⚠️ registration: language carry threw', { error: e.message }, 'warn');
    }
  }
}

async function handleTeachingSubmit(userId, screenData, flowToken, { signatureOk = false } = {}) {
  const startedAt = Date.now();
  const stored = await getRegData(flowToken);
  const v6 = isV6Plus(screenData.form_rev);
  // "Is this you?": a Yes may move her number onto the matched account; the rest of the sign-up then writes there.
  const settled = v6 ? await IsThisYou().settle({ userId, stored, signatureOk, startedAt })
    : { ownerId: userId, identity: 'none', why: null };
  const ownerId = settled.ownerId || userId;
  const user = await readUser(ownerId);
  const language = await screenLanguage(stored, user);
  // A repeated Finish (already_done) finds the claim made: the first one carried her answers.
  if (settled.identity === 'claimed' && settled.why !== 'already_done') await carryAnswers(ownerId, user, stored);

  const grades = idsFrom(screenData.grade, GRADE_IDS);
  const subjects = idsFrom(screenData.subjects, SUBJECT_IDS);
  await persistToUser(ownerId, {
    grades_taught: grades.length ? grades : undefined,
    subjects_taught: subjects.length ? subjects : undefined,
  });

  // This screen ENDS the flow: the account is complete here, whatever the terminal payload does.
  await markRegistrationComplete(ownerId);
  await deleteRegData(flowToken);

  const fullName = stored.full_name || (user && user.name) || '';
  const schoolLinked = Boolean(stored.school_id || (user && user.school_id));
  const response = {
    screen: 'SUCCESS',
    data: {
      ...screenCopy('SUCCESS', language, { name: fullName }),
      // THIS is what closes the Flow (bd-x7aprz.9). An endpoint reply naming SUCCESS that carries
      // extension_message_response makes WhatsApp close the Flow at once and send these params as
      // the nfm_reply — the contract v4 completed on (whatsapp-flows rules 11 + 14). Without it the
      // client is asked to RENDER the SUCCESS screen; production's v5 reply did that and the client
      // never rendered it (2026-10-19, four Finish taps, no nfm_reply). Every param is a string.
      extension_message_response: {
        params: {
          registration_action: 'complete',
          flow_token: String(flowToken || ''),
          full_name: String(fullName || ''),
          language: String(language || ''),
          school_linked: schoolLinked ? 'yes' : 'no',
          ...(v6 ? { identity: String(settled.identity || 'none') } : {}),   // v5.1 does not declare it
          // bd-d2bdah: set only when SHE created her school, so the chat can offer to invite colleagues to it.
          ...(stored.created_school_id ? { created_school_id: String(stored.created_school_id) } : {}),
        },
      },
    },
  };
  logToFile('📤 TEACHING → SUCCESS (v5)', { userId, grades: grades.length, subjects: subjects.length, schoolLinked });
  return response;
}

// --- Redis helpers ---

async function storeRegData(flowToken, data) {
  try {
    // Stored as JSON text; get() hands it back already parsed (see getRegData).
    await redisService.set(`${REDIS_PREFIX}${flowToken}`, JSON.stringify(data), REDIS_TTL);
  } catch (error) {
    logToFile('⚠️ Redis store failed for registration', { flowToken, error: error.message });
  }
}

/**
 * The state saved by the earlier screens.
 *
 * railway-redis.service get() ALREADY JSON-parses what it reads. This used to parse again, so
 * JSON.parse(object) threw '"[object Object]" is not valid JSON' and every read returned {} —
 * 403 times in 30 days in niete-logs, every day: the SUCCESS card greeted "Teacher", BACK lost
 * the region screen, and the terminal payload arrived with the earlier screens empty (which the
 * per-screen writes were added to survive). A string is still parsed, for a value written raw.
 */
async function getRegData(flowToken) {
  try {
    const value = await redisService.get(`${REDIS_PREFIX}${flowToken}`);
    if (!value) return {};
    if (typeof value === 'object') return value;
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (error) {
    logToFile('⚠️ Redis get failed for registration', { flowToken, error: error.message });
    return {};
  }
}

async function deleteRegData(flowToken) {
  try {
    await redisService.set(`${REDIS_PREFIX}${flowToken}`, '{}', 1);
  } catch (error) {
    logToFile('⚠️ Redis delete failed for registration', { flowToken, error: error.message });
  }
}

// --- Error helper ---

function createErrorResponse(message) {
  return {
    data: {
      error: { message }
    }
  };
}

module.exports = {
  handleRegistrationInit,
  handleRegistrationDataExchange,
  handleRegistrationBack,
  createErrorResponse,
  screenCopy,
};
