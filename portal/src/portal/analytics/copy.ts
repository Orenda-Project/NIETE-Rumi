/**
 * bd-s6qbts.3 — EVERY word the schools analytics page shows, in one place, keyed by language.
 *
 * English only in v1 (PLAN v2 §4). Urdu is a DATA change: add `ur: { … }` beside `en` with the same keys (the type
 * makes a missing key a build error), then register it with the portal's Urdu completeness checks
 * (teacher/copyRegistry.ts COPY_MODULES) like the auth pages. No component holds a literal word.
 *
 * DATA is not copy: a school's name, its region, its EMIS code and every number come from the API as they are.
 *
 * bd-97x22y.2 (PLAN v6) — the ICT dashboard's structure: six tabs, her section labels (written in sentence case; the
 * page sets them in capitals, so an Urdu table needs no capitals of its own), sector cards, a chart per tab.
 * Scores as %, usage as counts (operator, 2026-10-14): `percent` below is the ONLY place a % sign is written, and
 * only the FICO / HITL score values use it (the page test checks every % on every tab). No bands, no thresholds.
 */
import type { SchoolsTab } from './tabs';
import type { LpBand, LpGroup } from '../types/portal';

export type SortKey =
  | 'name' | 'region' | 'teachers' | 'lpsOpened' | 'trainingModules' | 'dcObservations'
  | 'humanObservations' | 'avgFico' | 'avgHitl' | 'coachVisits';

export type PeriodPreset = 'week' | 'month' | 'quarter' | 'year';

export type ObservationKind = 'dc' | 'human';

const EN = {
  /** The page's own lang/dir: the words decide it, not the device setting — Urdu chrome over English words reads backwards. */
  lang: 'en',
  dir: 'ltr' as 'ltr' | 'rtl',
  /** Number formatting for this language (thousands separators). */
  numberLocale: 'en-US',
  months: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as readonly string[],

  frame: {
    brand: 'NIETE',
    logoAlt: 'NIETE logo',
    menu: 'Analytics',
    tabsMenu: 'Analytics tabs',
    page: 'Schools analytics',
    logout: 'Log out',
    signedIn: 'Signed in',
    privacy: 'Privacy policy',
  },

  /** The six tabs, in the ICT dashboard's order (tabs.ts). */
  tabs: {
    overview: 'Overview',
    lp: 'LP Engagement',
    training: 'Trainings',
    observations: 'Observations',
    coaching: 'Coaching',
    info: 'Information',
  } as Record<SchoolsTab, string>,

  title: 'Schools analytics',
  lede: "How NIETE is used in Islamabad's government schools, region by region. Every number is for a school or a region; no teacher is named on this page.",

  filters: {
    region: 'Region',
    allRegions: 'All regions',
    period: 'Period',
    presets: { week: 'This week', month: 'This month', quarter: 'Last 3 months', year: 'This year' } as Record<PeriodPreset, string>,
    dates: { from: 'From', to: 'To', allTime: 'All time' },
    updating: 'Updating…',
  },

  scope: {
    allTime: 'All time',
    from: (d: string) => `From ${d}`,
    upTo: (d: string) => `Up to ${d}`,
    schools: (n: string) => `${n} ${n === '1' ? 'school' : 'schools'}`,
    teachers: (n: string) => `${n} ${n === '1' ? 'teacher' : 'teachers'}`,
  },

  /** Her section labels, per tab (PLAN v6 §2). */
  sections: {
    schools: 'Schools',
    teachers: 'Teachers',
    snapshot: 'Performance snapshot',
    scores: 'Scores',
    coaching: 'Coaching',
    lpOverview: 'Engagement overview',
    sectors: 'Sectors — click to view school breakdown',
    lpChart: 'LPs opened by sector',
    trainingOverview: 'Training overview',
    trainingChart: 'Modules completed by sector',
    obsSummary: 'Summary',
    obsChart: 'Avg observation score by sector',
    obsSectors: 'Sector breakdown',
    coachingSectors: 'Sector overview',
  },

  /** Tile names. */
  tiles: {
    schools: 'Total schools',
    teachers: 'Total teachers',
    lpsOpened: 'LPs opened',
    teachersOpenedLp: 'Teachers who opened',
    /** v8 — the Overview's lesson-plan tile (the RDF's rule). */
    lpsUsed: 'Lesson plans used',
    regionsActive: 'Regions with activity',
    trainingModulesShort: 'Training modules',
    trainingModules: 'Modules completed',
    teachersTrained: 'Teachers trained',
    dcObservations: 'DC observations',
    teachersWithDc: 'Teachers observed',
    humanObservations: 'Human observations',
    avgFico: 'Avg FICO',
    avgHitl: 'Avg HITL',
    coaches: 'Total coaches',
    coachVisits: 'Coach visits',
    schoolsVisited: 'Schools visited',
  },

  /** The school table's and the cards' names for a number. */
  metrics: {
    teachers: 'Teachers',
    lpsOpened: 'LPs opened',
    trainingModules: 'Modules completed',
    dcObservations: 'DC observations',
    humanObservations: 'Human observations',
    avgFico: 'Avg FICO',
    avgHitl: 'Avg HITL',
    coachVisits: 'Coach visits',
    coaches: 'Coaches',
    observations: 'Observations',
  },
  overviewLabel: 'Overview',
  xOfN: (x: string, n: string) => `${x} of ${n} teachers`,
  xOfNShort: (x: string, n: string) => `${x} of ${n}`,
  /** Under a count already shown big: "of 442 teachers", "of 6 regions", "of 16 schools". */
  ofTeachers: (n: string) => `of ${n} teachers`,
  ofRegions: (n: string) => `of ${n} ${n === '1' ? 'region' : 'regions'}`,
  ofSchools: (n: string) => `of ${n} schools`,
  schoolsVisitedOf: (x: string, n: string) => `${x} of ${n} schools visited`,
  scored: (n: string) => `${n} scored`,
  /** A FICO / HITL score out of 100. The ONLY % on the page. */
  percent: (v: string) => `${v}%`,
  loggedSince: (d: string) => `logged since ${d}`,

  observations: {
    kinds: { dc: 'Digital Coach', human: 'Human' } as Record<ObservationKind, string>,
    kindLabel: 'Observations by',
  },

  sectorCards: {
    view: 'View schools',
    viewDetails: 'View details',
    viewVisits: 'View school visits',
    hide: 'Hide schools',
  },

  breakdown: {
    title: (region: string) => `School breakdown — ${region}`,
    back: 'Back to all regions',
  },

  chart: {
    noValue: 'Nothing scored',
  },

  schools: {
    title: 'Schools',
    columns: {
      name: 'School', region: 'Region', teachers: 'Teachers', lpsOpened: 'LPs opened',
      trainingModules: 'Modules completed', dcObservations: 'DC observations', humanObservations: 'Human observations',
      avgFico: 'Avg FICO', avgHitl: 'Avg HITL', coachVisits: 'Coach visits',
    } as Record<SortKey, string>,
    /** The small line under a column's name. */
    columnHints: { lpsOpened: 'x of N teachers', trainingModules: 'x of N teachers', dcObservations: 'x of N teachers', avgFico: '(n scored)', avgHitl: '(n scored)' } as Partial<Record<SortKey, string>>,
    emis: (code: string) => `EMIS ${code}`,
    /** v8 — a sector's row for its teachers with no school on FDE's list there. */
    noSchool: 'No school',
    search: 'Search schools',
    searchHint: 'School name or EMIS code',
    count: (shown: string, total: string) => `${shown} of ${total} schools`,
    showing: (shown: string, total: string) => `Showing ${shown} of ${total}`,
    more: (n: string) => `Show ${n} more`,
    none: 'No school matches.',
    empty: 'No schools here.',
    sortBy: 'Sort by',
    sortAsc: 'Lowest first',
    sortDesc: 'Highest first',
    reverse: 'Reverse the order',
    legendLowN: 'Grey: fewer than 3 scored',
    legendNone: '— nothing scored in this period',
  },

  /** The Information tab: what each number counts, grouped as the tabs are (PLAN v6 §2). */
  how: {
    title: 'How these numbers are worked out',
    /** v8 — the dates of the three lists the numbers are counted against. */
    listsAsOf: (schools: string, teachers: string, coaches: string) =>
      `Lists used: FDE's school list as of ${schools} · RDF teachers as of ${teachers} · RDF coach roster as of ${coaches}.`,
    groups: [
      {
        title: 'Schools and teachers',
        items: [
          { term: 'Schools', text: "The schools on FDE's programme list (its primary list or its middle and high list) in the six ICT regions: B.K, Sihala, Urban-I, Nilore, Urban-II and Tarnol. Any other school is not shown and not counted in any number." },
          { term: 'Teachers', text: "The teachers the Routine Data Flow (RDF) reports count, so both show the same numbers: Primary teachers and Grades 6-12 teachers, each in the region the RDF gives her. A teacher who teaches both is counted once. A teacher's activity counts for the school she is at now, so a teacher who moved takes her earlier activity with her." },
          { term: 'No school', text: "A region's teachers who have no school on FDE's list in that region: no school on record, a school that is not on the list, or a school in another region. They count in the region's totals, on a \"No school\" line of its school list." },
        ],
      },
      {
        title: 'LP Engagement',
        items: [
          { term: 'Lesson plans used', text: "The lesson plans the school's teachers used in the period, counted as the RDF counts them: every lesson plan sent on WhatsApp, and, on a day a teacher had none on WhatsApp, each different plan she opened in the app. On the Overview, x of N is how many of the N teachers used at least one." },
          { term: 'LPs opened', text: "Different lesson plans the school's teachers opened in the period: opening the same plan again counts once per teacher. Opens are recorded from 4 Oct 2026, so a period that starts earlier shows fewer than really happened." },
          { term: 'Teachers who opened', text: 'How many of the N teachers opened at least one lesson plan in the period ("x of N").' },
          { term: 'Regions with activity', text: 'Regions where at least one lesson plan was opened in the period, out of the six.' },
          // v8 (FDE feedback, 2026-10-19): the LP Engagement tab is Active / Non-Active, on the daily RDF's numbers.
          { term: 'Teachers tracked', text: "The daily RDF's teachers for the band, each in the RDF's sector: Primary is teachers whose levels include Primary; Mid / High is teachers whose levels include Middle or High. A teacher who teaches both is in both. Every sector's teachers add up to the total." },
          { term: 'Active and Non-Active', text: "A teacher is Active when she used at least one lesson plan in the period; using more does not count her again. Primary: a lesson plan she got on WhatsApp or opened in the app. Mid / High: a grade 6 to 12 lesson she opened in the app, got on WhatsApp, asked for, or rated. Non-Active: every other teacher tracked. This is the RDF's own rule, so the RDF's day or week gives the RDF's number." },
          { term: 'Overall LP Engagement', text: "Active teachers out of the teachers tracked, as a percentage to one decimal, as the RDF writes it. A sector's and a school's are worked out the same way over their own teachers." },
          { term: 'Sectors and schools', text: "Schools are those on FDE's programme list. A teacher with no school on record, at a school that is not on the list, or at a school in another region, is counted in her region on the No school line." },
          { term: 'By subject and by grade', text: "For each subject (or grade): the teachers who used at least one lesson plan of that subject (or grade) in the period, out of all teachers tracked. A teacher can be Active in several rows, so the rows do not add up to the overall; the Overall row is the tab's Overall LP Engagement. A plan whose grade or subject is not known makes her Active but is in no row." },
          { term: 'Active sectors', text: 'Sectors where at least one teacher tracked is Active, out of the six.' },
        ],
      },
      {
        title: 'Trainings',
        items: [
          { term: 'Modules completed', text: "Training modules the school's teachers finished in the period, each module counted once per teacher." },
          { term: 'Teachers trained', text: 'How many of the N teachers finished at least one module in the period ("x of N").' },
          // The Trainings tab (v8): the RDF's training numbers.
          { term: 'Teachers on the Trainings tab', text: "The same people the RDF's training cards count: everyone on NIETE's primary training programme (Primary) or its middle and high programme (Mid / High), whatever their role and whether or not they have a school. A teacher on both programmes is in both." },
          { term: 'Passed, In Progress, Not Started', text: "Each level of NIETE's ladder (Aspiring Teacher, Emerging Practitioner, Skilled Practitioner, Teacher Leader). Passed: holds the level's certificate. In Progress: no certificate yet, but has started the level (finished a module, or is ready for or has sat its exam). Not Started: nothing yet, or the level before is not passed yet. The percentage is how many of the programme's teachers passed. All time: the period does not change it; the tab says when the numbers were read." },
          { term: 'Mid / High programmes', text: 'Skilled Practitioner and Teacher Leader, then three programmes, each Passed with its certificate: Game-Based Teaching (GBTLA, by Oxbridge), AI-Powered Subject Pedagogy (by Beaconhouse; a certificate in any subject) and the Teacher Development Programme (by I-SAPS; counted over the teachers it is assigned to).' },
          { term: 'Sectors', text: 'A teacher is in the sector the RDF gives her. Teachers it gives no sector are shown together under No sector, so the sectors add up to the total. In a sector, a teacher at a school that is not on FDE\'s list is under No school.' },
          { term: 'Passed all levels', text: 'Primary: holds the Teacher Leader certificate. Mid / High: holds the Skilled Practitioner, Teacher Leader, Game-Based Teaching and AI-Powered Subject Pedagogy certificates. The Teacher Development Programme is shown on its own and is not part of it.' },
        ],
      },
      {
        title: 'Observations',
        items: [
          { term: 'DC observations', text: "Finished Digital Coach (AI) observations of the teachers' lessons in the period." },
          { term: 'Teachers observed', text: 'How many of the N teachers had at least one observation of that kind (Human or Digital Coach) in the period ("x of N").' },
          { term: 'Sectors active', text: 'Regions with at least one observation of that kind in the period.' },
          { term: 'LP Fidelity (Section B)', text: 'How closely the lesson followed its lesson plan: the FICO Section B score, out of 100 and shown as a percentage. A lesson with no lesson plan has no Section B score and is not counted in it, so fewer observations are scored for it than for C and D; its own "n scored" is shown on its card.' },
          { term: 'Teaching Practices (Section C)', text: 'The FICO Section C score (high-leverage teaching practices), out of 100 and shown as a percentage, averaged over the observations in the period.' },
          { term: 'Engagement (Section D)', text: 'The FICO Section D score (student engagement), out of 100 and shown as a percentage, averaged over the observations in the period.' },
          { term: 'Human observations', text: 'Finished observations of the teachers by a school leader or coach in the period, including ones the observer has reviewed.' },
          { term: 'Avg FICO', text: 'The average Digital Coach observation score, out of 100 and shown as a percentage, over the observations in the period that have a score. "n scored" is how many had one.' },
          { term: 'Avg HITL', text: "The average score of human observations after the observer's review, out of 100 and shown as a percentage. \"n scored\" is how many had one." },
          { term: 'Grey and —', text: 'An average from fewer than 3 scored observations is shown in grey: one or two lessons say little about a school. — means nothing was scored. A 0 is a real 0: none happened.' },
        ],
      },
      {
        title: 'Coaching',
        items: [
          { term: 'Total coaches', text: "The coaches on the RDF's ICT coach roster, each in the region the roster gives her. A coach with two phone numbers counts once. The period does not change it." },
          { term: 'Coach visits', text: "Scheduled coach visits marked done, on a day in the period, at a school on FDE's list." },
          { term: 'Schools visited', text: 'Schools with at least one coach visit in the period ("x of N" schools).' },
          { term: 'Schools in a region', text: "A region card's schools: every school counted in that region, visited or not." },
          { term: 'Coaches by sector', text: "The names of each region's coaches on the RDF roster, A to Z. Coaches are NIETE staff; no teacher is named." },
        ],
      },
      {
        title: 'Regions, periods and totals',
        items: [
          { term: 'Regions and totals', text: 'Counts are added up across schools. Avg FICO and Avg HITL are worked out over all the scored observations together, so a large school weighs more than a small one.' },
          { term: 'Section scores (B, C, D)', text: "These follow the ICT dashboard. A school's score, and the score at the top of the tab, average their observations. A region's card and its bars average the region's schools' scores instead, each school with a score counting once, so with a region chosen its card can differ a little from the score at the top." },
          { term: 'Period', text: 'Days are counted in Pakistan time, the first and the last day both included.' },
        ],
      },
    ] as ReadonlyArray<{ title: string; items: ReadonlyArray<{ term: string; text: string }> }>,
  },

  /**
   * FDE's view with the small-groups rule on (`minTeachers` in the server's answer, `n` here): the line under scores
   * where one was left out, and the definition the Information tab gives instead of `insteadOf` (an average from fewer
   * than 3 observations is never shown then, so nothing is ever grey).
   */
  smallGroups: {
    note: (n: string) => `An average from fewer than ${n} teachers shows as —, so no one teacher's score can be worked out. Sometimes another average is left out for the same reason.`,
    insteadOf: 'Grey and —',
    term: 'When an average shows —',
    text: (n: string) => `An average is shown only when at least ${n} different teachers were scored, so no one teacher's score can be worked out. With fewer it shows as —, and sometimes another average is left out for the same reason. — also shows when nothing was scored. A 0 is a real 0: none happened.`,
  },

  /**
   * bd-97daxo.33 — the observers view: who observed whom, FICO17 v6 as the main score. Only a non-FDE view
   * shows it (regionalWords sets observerView); FDE's view never renders a word of it.
   */
  observerView: false as boolean,
  observers: {
    summary: 'Observation summary',
    tiles: { observations: 'Total observations', people: 'People observed', areasActive: 'Areas active' },
    everyVisit: 'every finished visit',
    ofTeachers: (x: string, n: string) => `${x} of ${n} teachers`,
    ofPrincipals: (x: string, n: string) => `${x} of ${n} principals`,
    ofAreas: (n: string) => `of ${n} ${n === '1' ? 'area' : 'areas'}`,
    who: 'Who observed',
    kinds: { principal: 'Principals', fmo: 'FMOs', other: 'Other observers' },
    roles: { principal: 'primary observers', fmo: 'secondary observers', other: '' },
    unit: 'observations',
    by: (n: string) => `by ${n} ${n === '1' ? 'observer' : 'observers'}`,
    toTeachers: '→ teachers',
    toPrincipals: '→ principals',
    waiting: (n: string) => `${n} waiting for review`,
    share: (label: string, n: string, pct: string) => `${label} ${n} (${pct}%)`,
    score: 'Score — FICO17 v6',
    v6Label: 'FICO17 v6 score',
    v6Scored: (n: string) => `${n} ${n === '1' ? 'observation' : 'observations'} scored on v6 · each out of its own maximum`,
    noV6: 'No v6 visit yet',
    sections: { c: 'What the teacher does', d: 'What the children do', f: 'Subject knowledge' },
    sectionCodes: { c: 'C', d: 'D', f: 'F' },
    sectionLine: (code: string, n: string) => `Section ${code} · v6 · ${n} scored`,
    notInScore: 'Counted above, not in this score:',
    v3Part: (n: string, pct: string) => `${n} FICO V3 ${n === '1' ? 'visit' : 'visits'} (from before GB moved to v6; ${pct} on V3)`,
    hotsPart: (n: string) => `${n} HOTS ${n === '1' ? 'visit' : 'visits'} copied from old Rumi (no FICO score)`,
    toolPart: (n: string) => `${n} ${n === '1' ? 'visit' : 'visits'} on the grade 6–8 tools used before 17 Nov (no v6 score)`,
    otherPart: (n: string) => `${n} other ${n === '1' ? 'visit' : 'visits'} with no score`,
    neverMixed: 'V3 and v6 are never averaged together.',
    chart: 'Avg v6 scores by area',
    areas: 'Area breakdown',
    peopleLine: (t: string, p: string) => `${t} teachers · ${p} principals`,
    byPrincipals: 'By principals',
    byFmos: 'By FMOs',
    peopleObserved: 'People observed',
    v6Short: 'FICO17 v6',
    v6Of: (pct: string, n: string) => `${pct} (${n} scored)`,
    obs: (n: string) => `${n} obs`,
    pairs: {
      principalTeacher: 'Principal → teacher', fmoTeacher: 'FMO → teacher', fmoPrincipal: 'FMO → principal',
      principalPrincipal: 'Principal → principal', otherTeacher: 'Other → teacher', otherPrincipal: 'Other → principal',
    },
    schoolObserved: (t: string, tn: string, p: string, pn: string) => `${t} of ${tn} teachers · ${p} of ${pn} principals observed`,
    visits: (n: string) => `Who observed whom (${n})`,
    columns: { date: 'Day', who: 'Who → whom', rubric: 'Rubric', score: 'Score' },
    principal: 'Principal',
    fmo: 'FMO',
    other: 'Other',
    observed: { teacher: 'teacher', principal: 'principal' },
    rubrics: { v6: 'FICO17 v6', v3: 'FICO V3', hots: 'HOTS (copied)', fde612: 'Grade 6–8 tool', other: '—' },
    none: 'No finished observation in the period',
    noSchools: 'No schools in this area.',
    humanChips: { principal: (n: string) => `principals ${n}`, fmo: (n: string) => `FMOs ${n}` },
    v6Tile: 'FICO17 v6 (observations)',
    v3Chip: (pct: string, n: string) => `V3 ${pct} on ${n}`,
    byArea: 'By area',
    areaRows: {
      schoolsTeachers: 'Schools · teachers', lps: 'LPs opened', dc: 'DC observations', human: 'Human observations',
      training: 'Training modules', v6: 'FICO17 v6',
    },
  },

  /** The Overview's Principals section: shown apart from the teachers, only when the server sends `principals`. */
  principals: {
    section: 'Principals (head teachers)',
    note: 'Not counted in Total teachers.',
    tiles: {
      total: 'Principals', lps: 'LPs they opened', dc: 'Their DC observations', training: 'Modules they completed',
      made: 'Observations they made',
    },
    observed: (n: string) => `${n} observed`,
  },

  states: {
    loading: 'Loading the numbers',
    forbiddenTitle: 'Schools analytics',
    forbidden: 'This page is for analytics accounts. Ask the NIETE team if you need access.',
    error: "The numbers didn't load. Check your connection and try again.",
    coachingError: "The coaching numbers didn't load. Check your connection and try again.",
    retry: 'Try again',
  },

  /**
   * bd-97x22y.4 (PLAN v7) — the Trainings tab, her page 1 to 1: her labels, her level definitions (frontend
   * TrainingLevelCard.jsx / Trainings.jsx), her % passed. Level NAMES come from the API (training_levels); everything
   * else is here, keyed by the level's order (0-3).
   */
  trainingLevels: {
    bands: { primary: 'Primary Teachers', midhigh: 'Mid / High Teachers' },
    bandsLabel: 'Teachers',
    filter: { level: 'Training Level', all: 'All' },
    /** All time, from the server's snapshot. */
    snapshot: (when: string) => `All time · as of ${when}`,
    clock: { am: 'AM', pm: 'PM' },
    sections: {
      progress: 'Training level progress',
      chart: 'Training completion — sector comparison',
      sectors: 'Sectors',
    },
    /** The small line above a level card's name (hers: level 0 is "Beginning Teacher"). */
    cardLabels: ['Beginning Teacher', 'Emerging Practitioner', 'Skilled Practitioner', 'Teacher Leader'] as readonly string[],
    /** Her Mid / High names, and her chart's names for the two NIETE levels. */
    nieteName: (name: string) => `(NIETE) ${name}`,
    states: { passed: 'Passed', inProgress: 'In Progress', notStarted: 'Not Started' },
    whatIs: 'What is this level?',
    hideWhatIs: 'Hide definition',
    covered: 'What is covered',
    /** Her definitions of the four NIETE levels, by order. */
    definitions: [
      {
        short: 'Builds foundational knowledge and basic classroom skills for teachers new to the profession',
        full: 'Understanding core concepts, following structured routines, and applying simple strategies in literacy, numeracy, and classroom management.',
        coverage: [
          ['PP', 'Pedagogical Practice — Basic 5-step lesson planning, group reading, using diagrams to explain concepts'],
          ['CE', 'Content Expertise — Number sense, basic operations, phonics, Urdu letters and harakaat, early grammar, comprehension'],
          ['AF', 'Assessment & Feedback — Exit tickets, simple checklists, progress tracking, positive verbal feedback'],
          ['IE', 'Inclusive Education — Recognising diverse learners, simplified texts, flexible grouping, auditory aids'],
          ['DL', 'Digital Literacy — YouTube as teaching tool, Google search, basic PowerPoint or Slides'],
          ['CM', 'Classroom Management — Entry/exit routines, classroom rules, attention cues'],
          ['PG', 'Professional Growth — Reflective journaling, ethics and confidentiality, parent communication'],
        ],
      },
      {
        short: 'Develops structured lesson design and deeper content knowledge.',
        full: 'Teachers move from following instructions to applying and creating — designing activities, analysing student thinking, and using formative assessment purposefully.',
        coverage: [
          ['PP', "Pedagogical Practice — Bloom's Taxonomy, student-centred strategies, peer teaching, Socratic questioning, critical thinking"],
          ['CE', 'Content Expertise — Fractions, estimation, measurement, graphing, multi-skill literacy, paragraph writing, tenses, Urdu grammar'],
          ['AF', 'Assessment & Feedback — Seen vs unseen questions, formative quizzes, diagnostic assessments, summative assessment types'],
          ['IE', 'Inclusive Education — Scaffolding, differentiated assessments, Universal Design for Learning (UDL), child psychology'],
          ['DL', 'Digital Literacy — Blended learning, Google Forms for quizzes, digital progress tracking'],
          ['CM', 'Classroom Management — Managing multilingual classrooms, student SMART goals, behaviour charts'],
          ['PG', 'Professional Growth — SMART development goals, monthly reflective goal-setting, joining teacher networks'],
        ],
      },
      {
        short: 'Advances into inquiry-based and project-based learning, higher-order assessment design, and digital collaboration tools.',
        full: 'Teachers design complex learning experiences and begin contributing to wider school practice.',
        coverage: [
          ['PP', 'Pedagogical Practice — Project-based and inquiry-based learning, Socratic questioning, group problem-solving, sequenced lesson design'],
          ['CE', 'Content Expertise — Fractions, decimals, percentages, HCF/LCM, comprehension strategies, vocabulary, Urdu sentence types and grammar'],
          ['AF', 'Assessment & Feedback — Summative design, data-driven instruction, self-assessment, student portfolios, peer assessment, rubrics'],
          ['IE', 'Inclusive Education — Differentiated activities, learning stations, assistive technologies, advanced child psychology'],
          ['DL', 'Digital Literacy — Google Drive, Canva, interactive digital quizzes, Google Meet/Zoom for instruction'],
          ['CM', 'Classroom Management — Restorative practices, positive reinforcement, co-creating classroom culture'],
          ['PG', 'Professional Growth — Leading professional learning communities (PLCs), school-wide professional development strategy'],
        ],
      },
      {
        short: 'Develops school-wide leadership and peer mentoring capabilities.',
        full: 'Teachers design systemic programmes, lead colleague development, and drive inclusive and ethical school culture — shifting from classroom excellence to institution-level impact.',
        coverage: [
          ['PP', 'Pedagogical Practice — Mentoring peers in PBL, interdisciplinary lesson design, flipped classroom, leading peer observation programmes'],
          ['CE', 'Content Expertise — Coaching peers in maths pedagogy, correcting deep misconceptions, CPA method training, Urdu literacy coaching'],
          ['AF', 'Assessment & Feedback — School-wide assessment design, rubric workshops for colleagues, post-observation debrief facilitation'],
          ['IE', 'Inclusive Education — Mentoring peers in differentiation, creating IEPs, leading inclusion workshops, personalised learning frameworks'],
          ['DL', 'Digital Literacy — Leading school-wide Google tools initiative, implementing self-paced learning platforms'],
          ['CM', 'Classroom Management — Peer mentoring programmes, student behaviour committees, school-wide behaviour systems'],
          ['PG', 'Professional Growth — Community engagement, school-wide feedback systems, ethics policy leadership, shared development vision'],
        ],
      },
    ] as ReadonlyArray<{ short: string; full: string; coverage: ReadonlyArray<readonly [string, string]> }>,
    chart: {
      axis: '% of Teachers',
      /** The tooltip of one bar: "91% (497 of 548 teachers)". */
      tip: (pct: string, x: string, n: string) => `${pct} (${x} of ${n} teachers)`,
      none: 'No training completions recorded yet for this selection.',
    },
    sector: {
      passedAll: (n: string) => `of ${n} teachers have passed all levels`,
      passed: (n: string) => `${n} passed`,
      view: 'View Details',
      hide: 'Hide schools',
    },
    school: { passed: 'Passed', teachers: 'Teachers', none: 'No schools found.', noSchool: 'No school', noSchoolHint: "Not at a school on FDE's list" },
    /** Members the RDF allocation gives no sector: shown, never dropped, so the sectors add up to the total. */
    noSector: { title: 'No sector', note: 'On the programme, but not on the RDF allocation file, so the RDF gives them no sector' },
    /** The population line in the filter bar. */
    population: {
      primary: (n: string) => `${n} teachers on NIETE's primary programme (any role, any school), as the RDF counts them`,
      midhigh: (n: string) => `${n} teachers on NIETE's middle and high programme (any role, any school), as the RDF counts them`,
    },
    about: {
      title: 'About Training Levels',
      items: [
        { term: 'Aspiring Teacher (Level 0):', text: 'Builds foundational knowledge and basic classroom skills.' },
        { term: 'Emerging Practitioner (Level 1):', text: 'Develops structured lesson design and deeper content knowledge.' },
        { term: 'Skilled Practitioner (Level 2):', text: 'Advances into inquiry-based learning and digital collaboration.' },
        { term: 'Teacher Leader (Level 3):', text: 'Develops school-wide leadership and peer mentoring capabilities.' },
      ] as ReadonlyArray<{ term: string; text: string }>,
      /** How the three states and the % are worked out on NIETE's data. */
      counted: 'Teachers: everyone on NIETE\'s primary training programme, whatever their role and school, as the RDF counts them. Passed: holds the level\'s certificate. In Progress: no certificate yet, but has started the level (a module finished, or ready for or past its exam). Not Started: nothing yet, or the level below is not passed yet. The % is how many of the programme\'s teachers passed. "Passed all levels" means holds the Teacher Leader certificate.',
      /** Mid / High: her partner rules on NIETE's records. */
      countedMidHigh: 'Mid / High teachers: everyone on NIETE\'s middle and high programme, whatever their role and school. Game-Based Teaching (GBTLA) and AI-Powered Subject Pedagogy: Passed = holds the certificate (in any subject, for AI-Powered Subject Pedagogy), In Progress = started without it. Teacher Development Programme: counted over the teachers assigned it; Passed = holds its certificate, In Progress = has done a unit or sat a module exam without it. "Passed all levels" on Mid / High means the NIETE Skilled Practitioner, NIETE Teacher Leader, Game-Based Teaching and AI-Powered Subject Pedagogy certificates; the Teacher Development Programme is not part of it.',
    },
    /**
     * The Mid / High programmes under NIETE's own short names (operator, 2026-10-19: "NIETE's names, short"); the full
     * NIETE name and the partner who delivers it sit under "What is this?".
     */
    partners: {
      title: 'Training Programmes',
      oxbridge: 'Game-Based Teaching (GBTLA)',
      niete: 'NIETE Trainings',
      beaconhouse: 'AI-Powered Subject Pedagogy',
      isaps: 'Teacher Development Programme',
      /** The names in the chart, the sector cards and the filter. */
      oxbridgeShort: 'Game-Based Teaching (GBTLA)',
      beaconhouseShort: 'AI-Powered Subject Pedagogy',
      isapsShort: 'Teacher Development Programme',
      nieteFilter: (name: string) => `NIETE — ${name}`,
      summary: (passed: string, inProgress: string) => `${passed} passed · ${inProgress} in progress`,
      nieteSummary: 'Skilled Practitioner & Teacher Leader',
      perSession: 'Teachers per session',
      bySession: 'Breakdown by session',
      perLevel: 'Teachers per level',
      byLevel: 'Breakdown by level',
      perModule: 'Teachers per module',
      byModule: 'Breakdown by module',
      perSector: 'Per-sector breakdown',
      columns: { session: 'Session', level: 'Level', module: 'Module', sector: 'Sector', middle: 'Middle', high: 'High', total: 'Total' },
      completedAll: 'Completed all',
      unique: 'Unique teachers (any level)',
      uniqueNote: 'a teacher may appear in multiple levels above',
      courses: 'Courses',
      oxbridgeDefinition: {
        title: 'NIETE: Smart Schools Project: Game-Based Teaching, Learning and Assessment (GBTLA), 6-10 · delivered by Oxbridge',
        short: 'Game-Based Teaching, Learning, and Assessment (GBTLA) is a learner-centred approach that integrates curriculum-aligned games into teaching to promote active engagement, collaboration, critical thinking, and continuous formative assessment. Passed: holds the GBTLA certificate.',
        coverage: [
          ['Session 1', "Foundation – Purpose and Overview of GBTLA: Introduction to the principles, philosophy, and rationale of GBTLA. Participants explore how game-based learning supports curriculum delivery, student engagement, and assessment while understanding the teacher's role as a facilitator of learning."],
          ['Session 2', "Implementation – Structure and Teacher's Role: Focuses on the planning and implementation cycle of GBTLA, including lesson design, alignment with learning outcomes, classroom organisation, and effective facilitation using available classroom resources."],
          ['Session 3', "Using Offline Games: Develops teachers' capacity to facilitate low-cost, offline board and classroom games that reinforce curriculum concepts, encourage collaboration, and strengthen conceptual understanding without relying on digital technology."],
          ['Session 4', 'Assessment and Feedback: Explores the integration of formative assessment within gameplay. Teachers learn to observe evidence of learning, provide timely feedback, use questioning techniques, and make instructional decisions based on student performance.'],
          ['Session 5', 'Student Engagement, Behaviour and Classroom Management: Examines strategies for maintaining productive learning environments during game-based activities, including establishing routines, managing group dynamics, promoting positive behaviour, and ensuring equitable participation.'],
          ['Session 6', 'STEM/STEAM, Creativity and Advanced Applications: Introduces the application of GBTLA to STEM/STEAM education through inquiry, design thinking, problem-solving, creativity, and interdisciplinary learning experiences that extend beyond traditional classroom activities.'],
          ['Session 7', 'Bringing It All Together – GBTLA in Practice: A capstone session where participants integrate all components of GBTLA by designing, facilitating, and reflecting on complete game-based lessons, demonstrating effective planning, implementation, assessment, and classroom management.'],
        ] as ReadonlyArray<readonly [string, string]>,
      },
      isapsDefinition: {
        title: 'NIETE: Teacher Development Programme, 9-12 · delivered by I-SAPS',
        short: 'Level 1 (Novice) is nine modules for Middle and High teachers. Each module is a set of units followed by a module exam: multiple-choice questions and one written answer. Passed: holds the programme\'s certificate. It is counted over the teachers assigned it, shown on its own, and is not part of “passed all levels”.',
      },
      beaconhouseDefinition: {
        title: 'NIETE: AI-Powered Subject Pedagogy, 6-10 · delivered by Beaconhouse',
        short: "AI-Powered Subject Pedagogy builds teachers' professional knowledge and practical classroom skills to deliver engaging, inclusive, and effective instruction. The programme covers evidence-based teaching methodologies, AI-enhanced instruction, inquiry-based learning, problem-solving, and learner-centred practices across four core subjects. Passed: holds the certificate in at least one subject.",
        courses: [
        {
          name: 'English',
          desc: 'Builds foundational English language teaching knowledge and practical instructional skills for effective classroom practice.',
          modules: [
            {
        name: 'AI Literacy',
        desc: 'Builds teachers\' foundational AI knowledge and practical skills for effective classroom use. Covers AI concepts, responsible AI, prompt writing, and AI applications that enhance lesson planning, teaching, and productivity.',
        items: [
          { code: 'AI',  desc: 'AI fundamentals, models vs. agents, AI literacy' },
          { code: 'RAI', desc: 'Ethics, privacy, responsible AI, evaluating AI tools' },
          { code: 'PL',  desc: 'Prompt writing, refinement, and classroom prompts' },
          { code: 'TP',  desc: 'AI-assisted lesson planning and classroom workflows' },
        ],
      },
            {
              name: 'English Teaching Methodologies',
              desc: 'Builds teachers\' understanding of evidence-based English teaching approaches and learner-centred instructional practices for effective classroom instruction.',
              items: [
                { code: 'TM',  desc: 'Grammar Translation, Direct Method, Audio-Lingual, CLT' },
                { code: 'TBL', desc: 'Task-Based Learning and Flipped Classroom' },
                { code: 'LP',  desc: 'Lesson planning aligned with Student Learning Outcomes (SLOs)' },
              ],
            },
            {
              name: 'Reading & Writing Skills Instruction',
              desc: 'Strengthens teachers\' ability to develop reading, vocabulary, and writing skills using evidence-based strategies and AI-supported instruction.',
              items: [
                { code: 'RS', desc: 'Reading comprehension and think-aloud strategies' },
                { code: 'VS', desc: 'Vocabulary development and instructional techniques' },
                { code: 'WS', desc: 'Writing process, creative writing, and mind mapping' },
                { code: 'AI', desc: 'AI-supported reading and writing instruction' },
              ],
            },
            {
              name: 'Listening, Speaking & Language Use',
              desc: 'Develops teachers\' skills in teaching communication, grammar, listening, and speaking through interactive, learner-centred strategies.',
              items: [
                { code: 'LS', desc: 'Listening, storytelling, role-play, and debates' },
                { code: 'GU', desc: 'Grammar, sentence structure, tense, and punctuation' },
                { code: 'OC', desc: 'Pronunciation, intonation, and presentation skills' },
                { code: 'AI', desc: 'AI-supported differentiated instruction' },
              ],
            },
            {
              name: 'Assessment & Feedback in English',
              desc: 'Builds teachers\' capacity to assess learning, provide effective feedback, and use assessment data to improve instruction.',
              items: [
                { code: 'FA', desc: 'Formative assessment and classroom assessment strategies' },
                { code: 'FB', desc: 'Effective feedback techniques' },
                { code: 'RB', desc: 'Rubric design and application' },
                { code: 'AL', desc: 'Differentiated assessment and AI-supported teacher reflection' },
              ],
            },
          ],
        },
        {
          name: 'Mathematics',
          desc: 'Builds foundational mathematical knowledge and practical classroom skills for effective mathematics instruction.',
          modules: [
            { name: 'AI Literacy', desc: 'Builds teachers\' foundational AI knowledge and practical skills for effective classroom use. Covers AI concepts, responsible AI, prompt writing, and AI applications that enhance lesson planning, teaching, and productivity.', items: [
              { code: 'AI',  desc: 'AI fundamentals, models vs. agents, AI literacy' },
              { code: 'RAI', desc: 'Responsible AI, ethics, privacy, and AI evaluation' },
              { code: 'PL',  desc: 'Prompt writing and refinement' },
              { code: 'TP',  desc: 'AI-assisted lesson planning and classroom workflows' },
            ]},
            {
              name: 'Problem Solving & Mathematical Thinking',
              desc: 'Develops teachers\' ability to strengthen mathematical reasoning, problem-solving, and critical thinking through effective questioning, structured activities, and AI-supported instruction.',
              items: [
                { code: 'QT', desc: 'Questioning techniques for deeper mathematical thinking' },
                { code: 'PS', desc: 'Problem-solving strategies and real-world tasks' },
                { code: 'SA', desc: 'Structured mathematical activities' },
                { code: 'AI', desc: 'AI-supported question generation and lesson planning' },
              ],
            },
            {
              name: 'Collaborative Learning & Mathematical Discourse',
              desc: 'Builds teachers\' skills in creating collaborative mathematics classrooms that promote discussion, reflection, and active student participation.',
              items: [
                { code: 'CL', desc: 'Collaborative learning strategies' },
                { code: 'MD', desc: 'Mathematical discussions and discourse' },
                { code: 'SA', desc: 'Self- and peer-assessment' },
                { code: 'RT', desc: 'Reflective teaching and AI-supported lesson reflection' },
              ],
            },
            {
              name: 'Core Mathematical Concepts',
              desc: 'Strengthens teachers\' understanding of fundamental mathematical concepts and learning progressions to support effective mathematics instruction.',
              items: [
                { code: 'NR',  desc: 'Number systems and mathematical reasoning' },
                { code: 'FPR', desc: 'Fractions, ratios, percentages, and proportional reasoning' },
                { code: 'GM',  desc: 'Geometry and measurement' },
                { code: 'DS',  desc: 'Statistics, probability, and data handling' },
              ],
            },
            {
              name: 'Assessment & Feedback in Mathematics',
              desc: 'Builds teachers\' skills in assessing mathematical understanding, providing effective feedback, and improving learning outcomes.',
              items: [
                { code: 'FA', desc: 'Formative assessment and exit tickets' },
                { code: 'DF', desc: 'Differentiation and AI-supported instruction' },
                { code: 'FB', desc: 'Effective feedback strategies' },
                { code: 'RT', desc: 'Lesson reflection and continuous improvement' },
              ],
            },
          ],
        },
        {
          name: 'General Science',
          desc: 'Builds foundational scientific knowledge and practical classroom skills for effective science instruction.',
          modules: [
            { name: 'AI Literacy', desc: 'Builds teachers\' foundational AI knowledge and practical skills for effective classroom use. Covers AI concepts, responsible AI, prompt writing, and AI applications that enhance lesson planning, teaching, and productivity.', items: [
              { code: 'AI',  desc: 'AI fundamentals, models vs. agents, AI literacy' },
              { code: 'RAI', desc: 'Responsible AI, ethics, privacy, and AI evaluation' },
              { code: 'PL',  desc: 'Prompt writing and refinement' },
              { code: 'TP',  desc: 'AI-assisted lesson planning and classroom workflows' },
            ]},
            {
              name: 'Inquiry-Based Science Teaching',
              desc: 'Builds teachers\' skills in using inquiry-based approaches to promote scientific thinking, investigation, and hands-on learning.',
              items: [
                { code: 'IBL',  desc: 'Inquiry-based learning and scientific investigation' },
                { code: '5E',   desc: 'Applying the 5E instructional model' },
                { code: 'HI',   desc: 'Hands-on investigations and inquiry projects' },
                { code: 'AI',   desc: 'AI-supported science lesson planning' },
              ],
            },
            {
              name: 'Conceptual Understanding & Science Process Skills',
              desc: 'Strengthens teachers\' ability to develop conceptual understanding, scientific inquiry, and problem-solving through evidence-based teaching.',
              items: [
                { code: 'CU',   desc: 'Addressing misconceptions through conceptual teaching' },
                { code: 'SPS',  desc: 'Science process skills and inquiry' },
                { code: 'CM',   desc: 'Concept mapping and scientific models' },
                { code: 'STEM', desc: 'STEM activities and AI-supported reflection' },
              ],
            },
            {
              name: 'Differentiation, Inclusion & Scientific Communication',
              desc: 'Builds teachers\' skills in delivering inclusive science instruction and promoting effective scientific communication.',
              items: [
                { code: 'DI', desc: 'Differentiated instruction for diverse learners' },
                { code: 'SC', desc: 'Scientific vocabulary and communication' },
                { code: 'EL', desc: 'Student engagement, metacognition, and large-class strategies' },
                { code: 'AI', desc: 'AI-supported differentiation and instructional planning' },
              ],
            },
            {
              name: 'Assessment & Feedback in Science',
              desc: 'Builds teachers\' skills in assessing scientific understanding, providing effective feedback, and improving learning outcomes.',
              items: [
                { code: 'FA', desc: 'Formative assessment and exit tickets' },
                { code: 'QT', desc: 'Higher-order questioning and SLO alignment' },
                { code: 'FB', desc: 'Feedback strategies and rubric-based assessment' },
                { code: 'AI', desc: 'AI-supported question generation and assessment planning' },
              ],
            },
          ],
        },
        {
          name: 'Computer Science',
          desc: 'Builds foundational computer science knowledge and practical classroom skills for effective computing instruction.',
          modules: [
            { name: 'AI Literacy', desc: 'Builds teachers\' foundational AI knowledge and practical skills for effective classroom use. Covers AI concepts, responsible AI, prompt writing, and AI applications that enhance lesson planning, teaching, and productivity.', items: [
              { code: 'AI',  desc: 'AI fundamentals, models vs. agents, AI literacy' },
              { code: 'RAI', desc: 'Responsible AI, ethics, privacy, and AI evaluation' },
              { code: 'PL',  desc: 'Prompt writing and refinement' },
              { code: 'TP',  desc: 'AI-assisted lesson planning and classroom workflows' },
            ]},
            {
              name: 'CS Foundations',
              desc: 'Builds teachers\' foundational knowledge of computer science, curriculum planning, and responsible digital practices.',
              items: [
                { code: 'CP', desc: 'Curriculum planning and SLO alignment' },
                { code: 'BT', desc: 'Bloom\'s Taxonomy and higher-order thinking' },
                { code: 'DC', desc: 'Digital citizenship and CS terminology' },
                { code: 'AI', desc: 'AI-supported lesson planning and reflection' },
              ],
            },
            {
              name: 'Computational Thinking',
              desc: 'Develops teachers\' ability to strengthen computational thinking and problem-solving through learner-centred teaching strategies.',
              items: [
                { code: 'CT', desc: 'Computational thinking and design thinking' },
                { code: 'IS', desc: 'Inquiry-based, flipped, and microlearning approaches' },
                { code: 'QS', desc: 'Effective questioning for computational reasoning' },
                { code: 'AI', desc: 'AI-supported activities and assessment' },
              ],
            },
            {
              name: 'CS Concepts in the Classroom',
              desc: 'Builds teachers\' confidence in teaching core computer science concepts through engaging and practical classroom strategies.',
              items: [
                { code: 'CI', desc: 'Inquiry-based CS instruction' },
                { code: 'PS', desc: 'Computational problem-solving and design thinking' },
                { code: 'AS', desc: 'Active, flipped, and microlearning strategies' },
                { code: 'AI', desc: 'AI-supported classroom activities and resources' },
              ],
            },
            {
              name: 'Assessment & Feedback in Computer Science',
              desc: 'Builds teachers\' skills in assessing learning, providing effective feedback, and improving computer science instruction.',
              items: [
                { code: 'FA', desc: 'Formative assessment and exit tickets' },
                { code: 'FB', desc: 'Effective feedback strategies' },
                { code: 'RB', desc: 'Rubrics and success criteria' },
                { code: 'CA', desc: 'Constructive alignment and assessment design' },
              ],
            },
          ],
        },
      ] as ReadonlyArray<{
          name: string; desc: string;
          modules: ReadonlyArray<{ name: string; desc: string; items: ReadonlyArray<{ code: string; desc: string }> }>;
        }>,
      },
    },
    load: {
      busy: 'Loading the training numbers',
      error: "The training numbers didn't load. Check your connection and try again.",
    },
  },
  /** bd-97x22y.5 — the Observations tab in the ICT dashboard's words (PLAN v7, her Observations.jsx). */
  obsV7: {
    kinds: { human: 'Human observations', dc: 'Digital Coach observations' } as Record<ObservationKind, string>,
    summary: { human: 'Observation summary', dc: 'Digital Coach impact' } as Record<ObservationKind, string>,
    breakdown: 'FICO score breakdown',
    chart: { human: 'Avg observation scores by sector', dc: 'Digital Coach — avg scores by sector' } as Record<ObservationKind, string>,
    sectors: 'Sector breakdown',
    tiles: {
      observations: { human: 'Total observations', dc: 'Total DC observations' } as Record<ObservationKind, string>,
      teachersObserved: 'Teachers observed',
      sectorsActive: { human: 'Sectors active', dc: 'Sectors covered' } as Record<ObservationKind, string>,
    },
    /** Her three sections, in her order. */
    sections: { b: 'LP Fidelity', c: 'Teaching Practices', d: 'Engagement' },
    scoreCards: { b: 'LP Fidelity score', c: 'Teaching Practices score', d: 'Engagement score' },
    codes: { b: 'Section B', c: 'Section C', d: 'Section D' },
    /** "Section B — LP Fidelity" (the chart legend), "Section B — Human observations" (under a score card). */
    dash: (a: string, b: string) => `${a} — ${b}`,
    shortCodes: { b: 'B', c: 'C', d: 'D' },
    /** Her y-axis. */
    axis: 'Average score (%)',
    /** Under a sector card's count. */
    unit: { human: 'observations', dc: 'Digital Coach observations' } as Record<ObservationKind, string>,
    /** A school row's count: "12 obs". */
    obs: (n: string) => `${n} obs`,
    noSchools: 'No schools here.',
  },

  /** bd-97x22y.5 — the Coaching tab in the ICT dashboard's words (PLAN v7, her Coaching.jsx). */
  coachingV7: {
    totalCoaches: 'Total coaches',
    totalVisits: 'Total visits',
    schools: 'Schools',
    coaches: 'Coaches',
    byRegion: 'Coaches by sector',
    total: (n: string) => `${n} total`,
    coachesIn: (n: string) => `${n} ${n === '1' ? 'coach' : 'coaches'}`,
    none: 'No coaches',
  },

  /**
   * The LP Engagement tab: her sections in her order (LPEngagement.jsx) — the Primary / Mid-High toggle, ENGAGEMENT
   * OVERVIEW, TEACHER STATUS, SECTORS (ring cards → school breakdown), the subject and grade tables and the sector-wise
   * grouped bars — with Active / Non-Active teachers in place of her three schedule bands (FDE feedback, 2026-10-19).
   * Percentages are written with `percent` above.
   */
  lpEngagement: {
    bandLabel: 'Teachers',
    bands: { primary: 'Primary Teachers', midhigh: 'Mid / High Teachers' } as Record<LpBand, string>,
    /** Her section labels (set in capitals by the page). */
    sections: {
      overview: 'Engagement overview',
      status: 'Teacher status',
      sectors: 'Sectors — click to view school breakdown',
    },
    /** Her card titles, as she writes them. */
    cards: {
      bySubject: 'LP Engagement by Subject',
      byGrade: (grades: string) => `LP Engagement by Grade — ${grades}`,
      chart: 'Sector-wise Performance in Subjects & Grades',
      chartHint: 'Active teachers, % per sector',
    },
    grades: { primary: 'Grades 1–5', midhigh: 'Grades 6–12' } as Record<LpBand, string>,
    /** Her KPI cards (set in capitals by the card). */
    tiles: {
      overall: 'Overall LP Engagement',
      tracked: 'Total Teachers Tracked',
      activeSectors: 'Active Sectors',
      active: 'Active Teachers',
      nonActive: 'Non-Active Teachers',
    },
    /** The line under each card. */
    hints: {
      overall: { primary: 'Primary teachers who used a lesson plan', midhigh: 'Mid / High teachers who used a lesson plan' } as Record<LpBand, string>,
      /** Whose teachers: the RDF's, or — when the RDF lists are not loaded — the schools' roster today. */
      tracked: { rdf: "The daily RDF's teachers", roster: 'Teachers at the schools today' } as Record<'rdf' | 'roster', string>,
      activeSectors: 'Sectors with an active teacher',
      active: 'Used a lesson plan in the period',
      nonActive: 'No lesson plan in the period',
    },
    groups: { active: 'Active', nonActive: 'Non-Active' } as Record<LpGroup, string>,
    /** In the middle of a sector's ring, under its %, on two lines. */
    ring: ['Active', 'teachers'] as [string, string],
    totalTeachers: 'Total Teachers',
    columns: {
      subject: 'Subject',
      grade: 'Grade',
      school: 'School Name',
      lp: 'LP Engagement',
      lpShort: 'LP Engage',
    },
    overall: 'Overall',
    grade: (g: string) => `Grade ${g}`,
    viewBy: 'View By',
    viewByOptions: { subjects: 'Subjects', grades: 'Grades' } as Record<'subjects' | 'grades', string>,
    /** A sector's teachers with no school on FDE's list, as one line of its school breakdown. */
    noSchool: 'No school',
    noSchoolHint: "No school on FDE's list",
    noSchools: 'No schools found for this sector.',
    loading: 'Loading LP engagement',
    error: "The LP engagement numbers didn't load. Check your connection and try again.",
  },
};

export type AnalyticsWords = typeof EN;

export const SCHOOLS_ANALYTICS_COPY: { readonly en: AnalyticsWords; readonly ur?: AnalyticsWords } = { en: EN };

/** Whose view the words are for: GET /api/portal/analytics/scope (the viewer's organization and its regions). */
export type WordsScope = {
  organization?: string | null;
  regions?: readonly string[] | null;
  /** bd-97daxo.33: a view's areas and their districts (GET /analytics/scope), when its region is split by district. */
  areas?: readonly string[] | null;
  areaDistricts?: Readonly<Record<string, readonly string[]>> | null;
};

/** FDE's organization: its view keeps the words above exactly. */
const DEFAULT_ORGANIZATION = 'niete';

/** "Gilgit-Baltistan", "Hunza and Skardu", "A, B and C". */
const joinNames = (names: readonly string[]): string =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** Replace each [from, to] in a text; a word-for-word phrase replacement keeps the rest in step with FDE's text. */
const swap = (text: string, pairs: ReadonlyArray<readonly [string | RegExp, string]>): string =>
  pairs.reduce<string>((t, [from, to]) => t.replace(from, to), text);

/**
 * Another organization's view (Moawin's Gilgit-Baltistan): the same page over its own regions' schools, roster and
 * coaches. FDE's programme list, the RDF's lists, Islamabad, the six ICT sectors and the ICT dashboard are FDE's, so
 * none of them is named; "sector" is FDE's word for a region. Its LP Engagement teachers follow the view's own rule
 * (dashboard/services/lp-engagement WHOSE BANDS): her level, else her registration grades, else Primary.
 */
function regionalWords(
  w: AnalyticsWords,
  regions: readonly string[],
  areas: readonly string[] = [],
  areaDistricts: Readonly<Record<string, readonly string[]>> = {},
): AnalyticsWords {
  const where = joinNames(regions) || 'this region';
  const notHere = `No school in ${where} on record`;
  const how = (title: string, items: ReadonlyArray<{ term: string; text: string }>) => ({ title, items });
  const keep = (group: string, term: string, as?: string) => {
    const item = w.how.groups.find((g) => g.title === group)?.items.find((i) => i.term === term);
    return { term: as ?? term, text: item?.text ?? '' };
  };
  const base: AnalyticsWords = {
    ...w,
    lede: `How NIETE is used in ${where}'s schools, region by region. Every number is for a school or a region; no teacher is named on this page.`,
    sections: {
      ...w.sections,
      sectors: 'Regions — click to view school breakdown',
      lpChart: 'LPs opened by region',
      trainingChart: 'Modules completed by region',
      obsChart: 'Avg observation score by region',
      obsSectors: 'Region breakdown',
      coachingSectors: 'Region overview',
    },
    how: {
      ...w.how,
      listsAsOf: () => '',
      groups: [
        how('Schools and teachers', [
          { term: 'Schools', text: `The schools in ${where} on record: active, and not a test school. A school in another region is not shown and not counted in any number.` },
          { term: 'Teachers', text: "The teachers at those schools today (role teacher, not a test account). A teacher's activity counts for the school she is at now, so a teacher who moved takes her earlier activity with her." },
        ]),
        how('LP Engagement', [
          { term: 'Lesson plans used', text: swap(keep('LP Engagement', 'Lesson plans used').text, [[', counted as the RDF counts them:', ':']]) },
          keep('LP Engagement', 'LPs opened'),
          keep('LP Engagement', 'Teachers who opened'),
          { term: 'Regions with activity', text: 'Regions where at least one lesson plan was opened in the period.' },
          { term: 'Teachers tracked', text: "The teachers at the region's schools today, by band: Primary is teachers whose level includes Primary; Mid / High is teachers whose level includes Middle or High. A teacher who has not set a level is placed by the grades she gave at registration (grades 1 to 5 Primary, 6 to 12 Mid / High); one with neither counts as Primary. A teacher who teaches both is in both." },
          { term: 'Active and Non-Active', text: swap(keep('LP Engagement', 'Active and Non-Active').text, [[/ This is the RDF's own rule[^.]*\./, '']]) },
          { term: 'Overall LP Engagement', text: swap(keep('LP Engagement', 'Overall LP Engagement').text, [[', as the RDF writes it', ''], ["A sector's", "A region's"]]) },
          keep('LP Engagement', 'By subject and by grade'),
          { term: 'Active regions', text: 'Regions where at least one teacher tracked is Active.' },
        ]),
        how('Trainings', [
          keep('Trainings', 'Modules completed'),
          keep('Trainings', 'Teachers trained'),
          { term: 'Teachers on the Trainings tab', text: `Everyone in ${where} on NIETE's primary training programme (Primary) or its middle and high programme (Mid / High), whatever their role and whether or not they have a school. A teacher on both programmes is in both.` },
          keep('Trainings', 'Passed, In Progress, Not Started'),
          keep('Trainings', 'Mid / High programmes'),
          { term: 'Regions and No school', text: `A member is in the region of her school. Members with no school in ${where} on record (a coach, a principal, or a teacher with no school) are shown together under No school, so the numbers add up to the total.` },
          keep('Trainings', 'Passed all levels'),
        ]),
        how('Observations', [
          ...(w.how.groups.find((g) => g.title === 'Observations')?.items ?? [])
            .map((i) => (i.term === 'Sectors active' ? { term: 'Regions active', text: i.text } : i)),
        ]),
        how('Coaching', [
          { term: 'Total coaches', text: "The coaches (FMOs) linked to the region's schools on NIETE. A coach with two phone numbers counts once. The period does not change it." },
          { term: 'Coach visits', text: `Scheduled coach visits marked done, on a day in the period, at a school in ${where}.` },
          keep('Coaching', 'Schools visited'),
          keep('Coaching', 'Schools in a region'),
          { term: 'Coaches by region', text: "The names of each region's coaches (FMOs), A to Z. No teacher is named." },
        ]),
        how('Regions, periods and totals', [
          keep('Regions, periods and totals', 'Regions and totals'),
          { term: 'Section scores (B, C, D)', text: swap(keep('Regions, periods and totals', 'Section scores (B, C, D)').text, [['These follow the ICT dashboard. ', '']]) },
          keep('Regions, periods and totals', 'Period'),
        ]),
      ],
    },
    trainingLevels: {
      ...w.trainingLevels,
      sections: { ...w.trainingLevels.sections, chart: 'Training completion — region comparison', sectors: 'Regions' },
      school: { ...w.trainingLevels.school, noSchoolHint: notHere },
      noSector: { title: 'No school', note: `On the programme, but with no school in ${where} on record` },
      population: {
        primary: (n: string) => `${n} teachers in ${where} on NIETE's primary programme (any role, any school)`,
        midhigh: (n: string) => `${n} teachers in ${where} on NIETE's middle and high programme (any role, any school)`,
      },
      about: {
        ...w.trainingLevels.about,
        counted: swap(w.trainingLevels.about.counted, [["everyone on NIETE's", `everyone in ${where} on NIETE's`], [', as the RDF counts them', '']]),
        countedMidHigh: swap(w.trainingLevels.about.countedMidHigh, [["everyone on NIETE's", `everyone in ${where} on NIETE's`]]),
      },
      partners: {
        ...w.trainingLevels.partners,
        perSector: 'Per-region breakdown',
        columns: { ...w.trainingLevels.partners.columns, sector: 'Region' },
      },
    },
    obsV7: {
      ...w.obsV7,
      chart: { human: 'Avg observation scores by region', dc: 'Digital Coach — avg scores by region' },
      sectors: 'Region breakdown',
      tiles: { ...w.obsV7.tiles, sectorsActive: { human: 'Regions active', dc: 'Regions covered' } },
    },
    coachingV7: { ...w.coachingV7, byRegion: 'Coaches by region' },
    lpEngagement: {
      ...w.lpEngagement,
      sections: { ...w.lpEngagement.sections, sectors: 'Regions — click to view school breakdown' },
      cards: { ...w.lpEngagement.cards, chart: 'Region-wise Performance in Subjects & Grades', chartHint: 'Active teachers, % per region' },
      tiles: { ...w.lpEngagement.tiles, activeSectors: 'Active Regions' },
      // No RDF list is this view's: its teachers are always the schools' roster.
      hints: {
        ...w.lpEngagement.hints,
        tracked: { rdf: w.lpEngagement.hints.tracked.roster, roster: w.lpEngagement.hints.tracked.roster },
        activeSectors: 'Regions with an active teacher',
      },
      noSchoolHint: notHere,
      noSchools: 'No schools found for this region.',
    },
  };
  // bd-97daxo.33: who observed whom and FICO17 v6, for every non-FDE view; areas when the view's region is split by district.
  const withObservers = observerWords(base, where);
  return areas.length ? areaWords(withObservers, where, areas, areaDistricts) : withObservers;
}

/**
 * bd-97daxo.33 — a non-FDE view's observations: every finished visit (an FMO observing a teacher or a
 * principal, a principal observing a teacher), who observed whom, FICO17 v6 as the main score. Its Information tab
 * says so in place of the teacher-only Human observations and Avg HITL.
 */
function observerWords(w: AnalyticsWords, where: string): AnalyticsWords {
  const obs = w.how.groups.find((g) => g.title === 'Observations')?.items ?? [];
  const keep = (term: string) => obs.find((i) => i.term === term);
  const items = [
    { term: 'Total observations', text: `Every finished human observation in the period at a school in ${where}: an FMO observing a teacher or a principal, and a principal observing a teacher. A visit still waiting for the observer's review is not counted yet; the observer cards say how many are waiting. Test accounts are left out.` },
    { term: 'Principals and FMOs', text: 'Who did the observing, by their role on NIETE: a principal, or an FMO (a coach). Principals are the primary observers, FMOs the secondary. FMOs are named on each school\'s list of visits; principals are shown by role only; no teacher is named.' },
    { term: 'People observed', text: 'The different teachers and principals observed at least once in the period, out of the teachers and principals at those schools today.' },
    { term: 'FICO17 v6 score', text: `The main score. Observers in ${where} score on FICO17 v6, at every grade (grades 6-8 included since 17 Nov). Each visit is scored out of its own maximum (only the indicators that applied), and the average is the mean of those visit scores, shown with how many visits it is from. Its sections: C What the teacher does, D What the children do, F Subject knowledge. An area with no v6 visit shows "No v6 visit yet", never 0%.` },
    { term: 'Counted, not in the v6 score', text: 'FICO V3 visits (from before the move to v6) are averaged on their own and shown beside the v6 score, never mixed into it. HOTS visits copied from old Rumi, and visits on the grade 6-8 tools used before 17 Nov, count as observations but carry no v6 score.' },
    ...(keep('DC observations') ? [keep('DC observations')!] : []),
    { term: 'Digital Coach scores (B, C, D)', text: 'The Digital Coach tab keeps FICO V3: its Section B, C and D scores, out of 100 and shown as a percentage, over its scored observations. Digital Coach observes teachers only.' },
    ...(keep('Avg FICO') ? [keep('Avg FICO')!] : []),
  ];
  // Its totals item names the scores this view shows: Avg FICO and FICO17 v6 (no Avg HITL here).
  const totals = (i: { term: string; text: string }) => (i.term === 'Regions and totals'
    ? { ...i, text: 'Counts are added up across schools. Avg FICO and the FICO17 v6 score are worked out over all the scored observations together, so a large school weighs more than a small one.' }
    : i);
  return {
    ...w,
    observerView: true,
    how: {
      ...w.how,
      groups: w.how.groups.map((g) => (g.title === 'Observations' ? { ...g, items } : { ...g, items: g.items.map(totals) })),
    },
  };
}

/**
 * bd-97daxo.33 — a view whose region is split by district into areas (Gilgit and Baltistan): the filter, the cards and the
 * breakdown say "area", and the Information tab lists each area's districts (from the server's one area file).
 */
function areaWords(
  w: AnalyticsWords,
  where: string,
  areas: readonly string[],
  areaDistricts: Readonly<Record<string, readonly string[]>>,
): AnalyticsWords {
  const list = areas.map((a) => `${a}: ${joinNames(areaDistricts[a] ?? []) || 'its districts'}`).join('. ');
  return {
    ...w,
    lede: `How NIETE is used in ${where}'s schools, area by area. Every number is for a school or an area; teachers are never named.`,
    filters: { ...w.filters, region: 'Area', allRegions: `All of ${where}` },
    ofRegions: (n: string) => `of ${n} ${n === '1' ? 'area' : 'areas'}`,
    breakdown: { ...w.breakdown, back: 'Back to all areas' },
    sections: {
      ...w.sections,
      sectors: 'Areas — click to view school breakdown',
      lpChart: 'LPs opened by area',
      trainingChart: 'Modules completed by area',
      obsChart: 'Avg observation score by area',
      obsSectors: 'Area breakdown',
      coachingSectors: 'Area overview',
    },
    obsV7: {
      ...w.obsV7,
      chart: { human: 'Avg observation scores by area', dc: 'Digital Coach — avg scores by area' },
      sectors: 'Area breakdown',
      tiles: { ...w.obsV7.tiles, sectorsActive: { human: 'Areas active', dc: 'Areas covered' } },
    },
    coachingV7: { ...w.coachingV7, byRegion: 'Coaches by area' },
    lpEngagement: {
      ...w.lpEngagement,
      sections: { ...w.lpEngagement.sections, sectors: 'Areas — click to view school breakdown' },
      cards: { ...w.lpEngagement.cards, chart: 'Area-wise Performance in Subjects & Grades', chartHint: 'Active teachers, % per area' },
      tiles: { ...w.lpEngagement.tiles, activeSectors: 'Active Areas' },
      hints: { ...w.lpEngagement.hints, activeSectors: 'Areas with an active teacher' },
      noSchools: 'No schools found for this area.',
    },
    trainingLevels: {
      ...w.trainingLevels,
      sections: { ...w.trainingLevels.sections, chart: 'Training completion — area comparison', sectors: 'Areas' },
      partners: { ...w.trainingLevels.partners, perSector: 'Per-area breakdown', columns: { ...w.trainingLevels.partners.columns, sector: 'Area' } },
    },
    how: {
      ...w.how,
      groups: [
        {
          title: 'Areas',
          items: [
            { term: 'Gilgit and Baltistan', text: `${where} is shown area by area, each school in the area of its district. ${list}.` },
            { term: 'Area not set', text: 'A school with no district on record, or a district not in either area, is shown under Area not set until its district is added, so the areas always add up to the whole.' },
            { term: 'Who can see it', text: `Access does not change: this view shows ${where}'s schools only, whatever the area chosen.` },
          ],
        },
        ...w.how.groups,
      ],
    },
  };
}

/**
 * The words for a language, English until that language's table exists — and, given the viewer's scope, for its
 * organization: FDE's view (niete, or no scope) keeps them as they are; any other organization's view gets its own
 * regions' words (regionalWords).
 */
export function analyticsCopy(lang?: string | null, scope?: WordsScope | null): AnalyticsWords {
  const words = (lang === 'ur' && SCHOOLS_ANALYTICS_COPY.ur) || SCHOOLS_ANALYTICS_COPY.en;
  const organization = (scope?.organization ?? '').trim().toLowerCase();
  if (!organization || organization === DEFAULT_ORGANIZATION) return words;
  return regionalWords(words, scope?.regions ?? [], scope?.areas ?? [], scope?.areaDistricts ?? {});
}
