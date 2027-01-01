/**
 * Observations analytics for the analytics-only accounts — the schools-analytics v7 Observations
 * tab (bd-97x22y.5, PLAN v7 "Observations"): the ICT dashboard's Observations tab, 1 to 1, for
 * Human and Digital Coach observations. Its own endpoint, GET /api/portal/analytics/observations,
 * so /analytics/schools keeps its answer exactly; same accounts, window, regions and school rule
 * as that route, whose helpers (and per-session score memo) it reuses rather than respells.
 *
 * Two halves, the schools service's contract style:
 *
 *   loadObservationsAnalyticsRows(query, range)  two set-based reads, no per-school loop: the
 *                                                schools (no roster), and the counted sessions
 *                                                with their FICO sections from the SHARED memo —
 *                                                analysis_data is read at most once per session
 *                                                per process for both routes.
 *   summarizeObservationsAnalytics(rows, opts)   PURE: rows in, response shape out.
 *
 * Her metrics and their NIETE source (her code: views.py ObservationsView ~2082 and
 * DigitalCoachView ~2629; sync_observations.py:38-41, 102-162; Observations.jsx):
 *   observations      counted sessions of that kind in the window — Digital Coach: observation_type
 *                     NULL, status 'completed'; Human: 'leader_observation', a TERMINAL status
 *                     (her "Total observations" / "Total DC observations").
 *   teachersObserved  distinct roster teachers with >=1 of them (her "Teachers observed",
 *                     Count(teacher_id, distinct)). Roster = role teacher, a school, not a test
 *                     user, at a counted school — the /analytics/schools teacher base.
 *   sectorsActive     overview only: sectors in scope with >=1 observation of that kind (her
 *                     "Sectors active" = data.sectors.length).
 *   sectionB / C / D  her FICO Section B (LP Fidelity), C (Teaching Practices), D (Engagement).
 *                     Hers is, per observation, the share of the section's marks (yes 1, partial
 *                     0.5, no 0); ours is the session's own FICO domain, points-pooled (steps-grid
 *                     sectionPct): B = lesson_plan_fidelity, C = high_leverage_practices,
 *                     D = student_engagement. A section marked assessed:false (no lesson plan) is
 *                     not scored — NIETE's rule (fico-framework.js:796). Out of 100, one decimal;
 *                     null when its n is 0, and when opts.minTeachers leaves it out as too small a
 *                     group (lib/small-groups.js); its n is then still sent.
 *   sectionBN / CN / DN  how many sessions that section was scored on (at every level, so B's smaller
 *                     base — scored only with a lesson plan — is visible).
 *   v6_visits         overview only: observations scored on FICO17 v6 (scores.rubric 'fico17_v6'). They count
 *                     as observations but give no section % (V3 and v6 never meet in one average; FICO6 r2 T7.D5).
 * Counts SUM from school to region to overview; teachers are distinct sets at each level. Section
 * averages follow HER rule (operator, 2026-10-15: "follow HER rule for the sections ported"): a
 * school's and the overview's average their observations (Σ % ÷ n — her Avg over observations,
 * views.py ObservationsView type_summary / school_stats); a SECTOR's is the mean of its schools'
 * averages, each school with a score counting once (views.py:2300-2330, sector_summary). So with a
 * sector chosen the overview (pooled) and that sector's card (school mean) can differ, as on hers.
 * The /analytics/schools averages (avgFico / avgHitl) stay pooled, unchanged.
 * No cycles (NIETE has none) and no TEACH / FLN counts (no source): omitted, not sent as 0.
 * No teacher identity leaves the server.
 *
 * v8 (FDE feedback 2026-10-19) — with opts.lists (dashboard/lib/analytics-lists), each list replacing its v7
 * rule when usable: a school counts only on FDE's programme list; a session counts only for a teacher of the
 * RDF populations (Primary ∪ 6-12, no test filter — the RDF's), on her school's row when that school is counted
 * and in her RDF sector, else on her RDF sector's "No school" row (noSchool: true, schoolId 'no-school:<sector>',
 * no EMIS or name; it adds to no `schools` count), so sectors still sum to the total.
 *
 * WHOSE REGIONS (bd-97daxo.3): "the six sectors" is the default; opts.regions — the regions the viewer's
 * organization owns, from the region registry — replaces it (schools-analytics.service's rule). A v8 population
 * teacher whose RDF sector is outside them is not counted.
 */

const {
  REGION_BUCKETS,
  countedSchoolBucket,
  loadCountedSessions,
} = require('./schools-analytics.service');
const { populationSectors, noSchoolId } = require('../lib/analytics-lists');
const { leaveOutSmallGroups } = require('../lib/small-groups');
const { HUMAN_OBSERVATION, FICO_SECTIONS } = require('./steps-grid.service');

const KINDS = Object.freeze({
  dc: (s) => s.observation_type === null || s.observation_type === undefined,
  human: (s) => s.observation_type === HUMAN_OBSERVATION,
});

const SECTION_OUT = Object.freeze({ b: ['sectionB', 'sectionBN'], c: ['sectionC', 'sectionCN'], d: ['sectionD', 'sectionDN'] });

function round1(n) {
  return Math.round(n * 10) / 10;
}

/** scoredIds: the different teachers each section was scored on, kept per row for the small-groups rule. */
function emptyAcc() {
  return {
    observations: 0, teachers: new Set(), b: [0, 0], c: [0, 0], d: [0, 0], v6: 0,
    scoredIds: { b: new Set(), c: new Set(), d: new Set() },
  };
}

function addSession(acc, s) {
  acc.observations += 1;
  if (s.user_id) acc.teachers.add(s.user_id);
  if (s.v6 === true) acc.v6 += 1;
  const sections = s.sections || {};
  for (const k of Object.keys(FICO_SECTIONS)) {
    const v = sections[k];
    if (typeof v === 'number' && Number.isFinite(v)) {
      acc[k][0] += v;
      acc[k][1] += 1;
      if (s.user_id) acc.scoredIds[k].add(s.user_id);
    }
  }
}

function mergeInto(into, a) {
  into.observations += a.observations;
  into.v6 += a.v6;
  for (const t of a.teachers) into.teachers.add(t);
  for (const k of Object.keys(FICO_SECTIONS)) { into[k][0] += a[k][0]; into[k][1] += a[k][1]; }
}

/**
 * A sector's sections, her rule: the mean of its schools' (unrounded) averages, each school with a
 * score counting once; n stays the observations scored.
 */
function sectorSections(schoolAccs) {
  const out = {};
  for (const [k, [avg, n]] of Object.entries(SECTION_OUT)) {
    let sum = 0;
    let schools = 0;
    let scored = 0;
    for (const a of schoolAccs) {
      if (a[k][1] > 0) { sum += a[k][0] / a[k][1]; schools += 1; scored += a[k][1]; }
    }
    out[avg] = schools > 0 ? round1(sum / schools) : null;
    out[n] = scored;
  }
  return out;
}

/** The block a school row, a region card and the overview share. */
function metrics(acc) {
  const out = { observations: acc.observations, teachersObserved: acc.teachers.size };
  for (const [k, [avg, n]] of Object.entries(SECTION_OUT)) {
    out[avg] = acc[k][1] > 0 ? round1(acc[k][0] / acc[k][1]) : null;
    out[n] = acc[k][1];
  }
  return out;
}

/**
 * @param {{
 *   schools?: Array<{id, name, emis, region, is_active, is_probable_test}>,
 *   sessions?: Array<{school_id, user_id, is_test, observation_type, sections: {b, c, d}, v6?: boolean}>
 * }} rows
 * @param {{region?: string|null, lists?: object|null, regions?: readonly string[], minTeachers?: number|null}} [opts]
 *   region: a bucket name from parseRegionFilter, or null for all; regions: the viewer's regions (FDE's six when
 *   omitted); minTeachers: the fewest different teachers an average may rest on (lib/small-groups), none when omitted
 * @returns {{dc: {overview, regions, schools}, human: {overview, regions, schools}}}
 */
function summarizeObservationsAnalytics(rows = {}, opts = {}) {
  const filter = opts.region || null;
  const src = rows || {};
  const regionList = opts.regions || REGION_BUCKETS;

  const lists = opts.lists || null;
  const population = populationSectors(lists);

  // Counted schools only: active, not a probable test, in the viewer's regions (v8: on FDE's list).
  const bySchool = new Map();
  for (const s of src.schools || []) {
    const bucket = countedSchoolBucket(s, lists, regionList);
    if (!bucket) continue;
    bySchool.set(s.id, { school: s, bucket, acc: { dc: emptyAcc(), human: emptyAcc() } });
  }
  const noSchool = new Map();

  // v7: a test teacher's session is out, and so is one at a school that is not counted.
  // v8: a session counts for a population teacher only, on her school or her sector's No-school row.
  for (const s of src.sessions || []) {
    let entry;
    if (population) {
      if (!s || !population.has(s.user_id)) continue;
      const sector = population.get(s.user_id);
      if (!regionList.includes(sector)) continue;
      entry = s.school_id != null ? bySchool.get(s.school_id) : null;
      if (!entry || entry.bucket !== sector) {
        if (!noSchool.has(sector)) noSchool.set(sector, { school: null, bucket: sector, noSchool: true, acc: { dc: emptyAcc(), human: emptyAcc() } });
        entry = noSchool.get(sector);
      }
    } else {
      if (!s || s.is_test === true) continue;
      entry = bySchool.get(s.school_id);
      if (!entry) continue;
    }
    for (const [kind, is] of Object.entries(KINDS)) {
      if (is(s)) addSession(entry.acc[kind], s);
    }
  }

  const order = new Map(regionList.map((b, i) => [b, i]));
  const entries = [...bySchool.values(), ...noSchool.values()].sort((a, b) => (order.get(a.bucket) - order.get(b.bucket))
    || (a.noSchool ? 1 : 0) - (b.noSchool ? 1 : 0)
    || String((a.school && a.school.name) || '').localeCompare(String((b.school && b.school.name) || '')));

  const out = {};
  for (const kind of Object.keys(KINDS)) {
    const regionAcc = new Map(regionList.map((b) => [b, { schools: 0, acc: emptyAcc(), schoolAccs: [] }]));
    const overview = { schools: 0, acc: emptyAcc() };
    const schools = [];
    for (const e of entries) {
      const acc = e.acc[kind];
      // A No-school row shows only where it has an observation of this kind; it is never a school.
      if (e.noSchool && acc.observations === 0) continue;
      const r = regionAcc.get(e.bucket);
      if (!e.noSchool) r.schools += 1;
      mergeInto(r.acc, acc);
      if (!e.noSchool) r.schoolAccs.push(acc);
      if (filter && e.bucket !== filter) continue;
      if (!e.noSchool) overview.schools += 1;
      mergeInto(overview.acc, acc);
      schools.push(e.noSchool ? {
        schoolId: noSchoolId(e.bucket), emis: null, name: null, noSchool: true, region: e.bucket, ...metrics(acc),
      } : {
        schoolId: e.school.id,
        emis: e.school.emis == null ? null : String(e.school.emis),
        name: e.school.name,
        region: e.bucket,
        ...metrics(acc),
      });
    }
    const regions = regionList.map((b) => {
      const r = regionAcc.get(b);
      return { region: b, schools: r.schools, ...metrics(r.acc), ...sectorSections(r.schoolAccs) };
    });
    const sectorsActive = regions.filter((r) => (!filter || r.region === filter) && r.observations > 0).length;
    out[kind] = {
      overview: { schools: overview.schools, ...metrics(overview.acc), sectorsActive, v6_visits: overview.acc.v6 },
      regions,
      schools,
    };
    if (opts.minTeachers) {
      for (const [k, [avg]] of Object.entries(SECTION_OUT)) {
        // schoolMeans: a sector's card is the mean of its schools', the chosen sector's headline pools its observations.
        leaveOutSmallGroups(out[kind], avg, entries.map((e) => ({
          id: e.noSchool ? noSchoolId(e.bucket) : e.school.id,
          region: e.bucket,
          school: !e.noSchool,
          n: e.acc[kind][k][1],
          teachers: e.acc[kind].scoredIds[k].size,
        })), { min: opts.minTeachers, region: filter, schoolMeans: true });
      }
    }
  }
  return out;
}

// ── the reads ────────────────────────────────────────────────────────────────

// Every school, as the summariser decides what counts — no roster: this tab has no "of N teachers".
// Unaliased on purpose (the table is read whole; nothing to disambiguate).
const SCHOOLS_SQL = `
  SELECT id, name, emis, region, is_active, is_probable_test
    FROM schools`;

/**
 * Two reads in parallel — the schools, and the counted sessions with their scores and sections
 * from the memo /analytics/schools shares (plus, for sessions neither route has read yet, one
 * score read).
 *
 * @param {(sql: string, params?: any[]) => Promise<{rows: any[]}>} query
 * @param {{from: string|null, to: string|null}} range from analyticsRange (validated YYYY-MM-DD or null)
 * @param {{memo?: object, regions?: string[]}} [opts] the score memo (schools-analytics' own by default); regions:
 *   a non-FDE view's own regions — only their schools and sessions are read (null = every row, FDE's view)
 * @returns {Promise<{schools: any[], sessions: any[], scoreReads: number}>}
 */
async function loadObservationsAnalyticsRows(query, range = {}, opts = {}) {
  const r = { from: range.from || null, to: range.to || null };
  const regions = opts.regions || null;
  const [schoolRes, counted] = await Promise.all([
    regions ? query(`${SCHOOLS_SQL}
   WHERE region = ANY($1::text[])`, [regions]) : query(SCHOOLS_SQL, []),
    loadCountedSessions(query, r, { ...(opts.memo ? { memo: opts.memo } : {}), regions }),
  ]);
  return {
    schools: schoolRes.rows || [],
    sessions: counted.sessions.map(({ pct, ...s }) => s),
    scoreReads: counted.scoreReads,
  };
}

module.exports = {
  REGION_BUCKETS,
  summarizeObservationsAnalytics,
  loadObservationsAnalyticsRows,
};
