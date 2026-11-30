// KNOWN DESIGN DEBT (Nov 2026): lesson plans are spread over ~20 tables, one set per product generation
// (K-5 v8/v9, 6-12, GB, legacy). Do NOT add another per-region or per-generation LP table, cache or env
// flag: extend the existing table with the book as the separator, say so in the PR, and ask the operator
// (Hataf) before any new LP table.
// Here: GB is gated by LP_GB_K5_ENABLED, a temporary launch gate; route by the region's books, not a new flag.
// Why, target model, follow-up (audit planned): docs/lesson-plan-data-model-debt.md
/**
 * Pakistan Lesson Plan Flow Endpoint (FEAT-059 / FEAT-109)
 *
 * v2 screens: SELECT_GRADE → SELECT_SUBJECT → SELECT_CHAPTER → SELECT_TOPIC → SUCCESS
 * (v1's SPEC welcome screen was removed for FEAT-109; teachers land directly
 *  on the grade picker.)
 *
 * Grade routing (FEAT-109 iter 3):
 *   - Grades 1–5  → pre_generated_lps rows where curriculum='pakistan'
 *                    (the primary-curriculum corpus). Delivery: R2 presigned URL
 *                    + sendDocumentByLink (Palestine pattern, bd-2054).
 *   - Grades 6–10 → lesson_plan_catalog rows where source='oxbridge'.
 *                    Delivery: OxbridgeLpService.deliverOxbridgeLp — plain
 *                    text chunked send + PDF rendered from content_html.
 *
 * Grade dropdown is STATIC 1..10 (not filtered by DB coverage); grades that
 * have no corpus surface a friendly "no LPs yet" message on the subject screen.
 *
 * Topic IDs carry a source prefix ("PK-<uuid>" or "OX-<bigint>") so
 * SELECT_TOPIC → SUCCESS knows which delivery pipeline to call.
 *
 * FEAT-059 v3 (bd-fg3p4): grades 1-5 now serve the K-5 **v8** corpus through
 * NavigationList screens with a SELECT_LESSON step — the teacher picks the
 * actual day's lesson (section · topic · pages), with a ✓/○ tick showing what
 * she has already downloaded. Availability comes from niete_lp_assets, so a
 * lesson appears the moment its PDF is uploaded: no code change, no Flow
 * republish, no deploy.
 *
 * Grades 6-10 are UNCHANGED — FEAT-080's Oxbridge picker is live with 70 LPs
 * and keeps its own lookup and its own delivery pipeline.
 *
 * Three id prefixes keep the pipelines unambiguous: V8- (v8 corpus),
 * PK- (legacy pre_generated_lps), OX- (Oxbridge). Unprefixed = legacy PK.
 *
 * Dispatch is on payload.step (the storybooks NavigationList pattern), with a
 * fallback to screen-based routing: the deploy order is endpoint first, THEN
 * Flow republish (Meta health-probes the endpoint before allowing publish), so
 * for a window this endpoint serves the OLD v2 Flow, whose payloads have no step.
 */

const supabase = require('../config/supabase');
const { pagedRows } = require('../utils/postgrest-paged');
const { logToFile } = require('../utils/logger');
// Additive semantic-event channel (feature.action.result) — see the tap event in serveLp612().
const { logEvent } = require('../utils/structured-logger');
const { buildR2PublicUrl, getPresignedUrl } = require('../storage/r2');
const WhatsAppService = require('../services/whatsapp.service');
const { SYNC_BUDGET } = require('../services/whatsapp-send-pacer');
const OxbridgeLpService = require('../services/oxbridge-lp.service');
const { clampLanguage, resolveUx } = require('../config/ux-strings');
const V8Catalog = require('../services/lp-v8-catalog.service');
const V8Delivery = require('../services/lp-v8-delivery.service');
// bd-97daxo.4 — the books her region names (null = today's ICT list). Book-first: a region with a list gets its
// books in the K-5 lane and is told a grade it has no books for is not available yet (GB: 11-12; its 6-10 list is ICT's books, bd-qchgya).
const TeacherBooks = require('../services/teacher-books.service');
const Lp612Catalog = require('../services/lp612-catalog.service');
const Lp612Serving = require('../services/lp612-serving.service');
const BookCurriculum = require('../services/book-curriculum.service');
const {
  isLp612Enabled, isLp612Grade, isLp612LangMenuEnabled,
  isLp612RouteAll, lp612ServesGrade, // bd-oak77.4
  isGbK5Enabled, // bd-rj6w0n.14.4
} = require('../config/lp612-flags');
const Lp612Curriculum = require('../services/lp612-curriculum.service');
const Lp612GbShelf = require('../services/lp612-gb-shelf.service');
const Lp612OwnOffer = require('../services/lp612-own-offer'); // bd-iceyyu — Make my own, a hand-off to the portal
const teacherRef = (id) => { try { return id ? require('../services/quiz/web-quiz-kid').tk(id) : null; } catch (_) { return null; } };
const { LANGUAGE_OFFER, offerDefaultLanguage } = require('../config/languages');
const FlowTelemetry = require('./pakistan-lp-telemetry');

const CURRICULUM_TAG = 'pakistan';
const STATIC_GRADES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const OXBRIDGE_MIN_GRADE = 6;

const gradeTitle = (g) => `Grade ${g}`;
const gradeRank = (g) => {
  const n = parseInt(String(g), 10);
  return Number.isFinite(n) ? n : 99;
};
const isOxbridgeGrade = (g) => {
  const n = parseInt(String(g), 10);
  return Number.isFinite(n) && n >= OXBRIDGE_MIN_GRADE && n <= 12;
};

// ─── Pakistan pre-gen source helpers ────────────────────────────────────

/**
 * PAGED, NOT UNBOUNDED (bd-oak77.27).
 *
 * PostgREST answers a select with at most its `db-max-rows` — 1000, measured on
 * both refs 2026-09-07 — and returns NO error when it truncates. The rows this
 * returns are then reduced in JS: `distinct(rows, 'subject')` for the subject
 * screen, `distinct(rows, 'chapter_title')` for the chapter screen, and the
 * `generation_status === 'completed'` filter BELOW runs client-side, so a
 * truncated read silently drops whole subjects and chapters from the K-5
 * fallback menu with nothing in the logs. That failure has already shipped once
 * on the sibling 6-12 grade picker.
 *
 * 304 rows today. The bound belongs in the query, not in the current row count.
 */
async function fetchPakistanRows(filter = {}) {
  const build = () => {
    let q = supabase
      .from('pre_generated_lps')
      .select('id,grade,subject,chapter_number,chapter_title,pdf_r2_key_en,pdf_r2_key_ur,generation_status')
      .eq('curriculum', CURRICULUM_TAG)
      .eq('is_current', true);
    for (const [k, v] of Object.entries(filter)) q = q.eq(k, v);
    return q;
  };
  const data = await pagedRows('Pakistan LP: pre_generated_lps', build);
  return data.filter((r) => r.generation_status === 'completed' && (r.pdf_r2_key_en || r.pdf_r2_key_ur));
}

// ─── Oxbridge catalog source helpers ────────────────────────────────────

/** Paged for the same reason as `fetchPakistanRows` — its rows are reduced with
 *  `distinct()` into the subject and chapter screens. 70 rows today. */
async function fetchOxbridgeRows(filter = {}) {
  const build = () => {
    let q = supabase
      .from('lesson_plan_catalog')
      .select('id,grade,subject,chapter_title,description,content_html')
      .eq('source', 'oxbridge')
      .eq('is_active', true);
    if (filter.grade) q = q.eq('grade', filter.grade);         // e.g. 'Grade Six'
    if (filter.subject) q = q.eq('subject', filter.subject);
    if (filter.chapter_title) q = q.eq('chapter_title', filter.chapter_title);
    return q;
  };
  return pagedRows('Oxbridge LP: lesson_plan_catalog', build);
}

function distinct(rows, key) {
  return [...new Set(rows.map((r) => r[key]).filter((v) => v != null && v !== ''))];
}

async function getPhoneForUser(userId) {
  if (!userId) return null;
  const { data } = await supabase
    .from('users')
    .select('phone_number,preferred_language')
    .eq('id', userId)
    .single();
  return data || null;
}

// ─── INIT ───────────────────────────────────────────────────────────────

async function handlePakistanLpInit(flowToken) {
  logToFile('Pakistan LP Flow INIT', { flowToken });
  return observed('INIT', flowToken, null, {}, () => openGradePickerFor(flowToken));
}

/**
 * Whose books this teacher gets (bd-97daxo.5): her registry region's curriculum where it has a book
 * for the grade and subject, ICT's otherwise — book-curriculum.service. Read from the flow token's
 * user; no user, no region or any failure is 'ict', which leaves every call below exactly as it was:
 * the catalogue calls take the curriculum only when it is not ICT.
 */
async function teacherCurriculum(flowToken) {
  return BookCurriculum.curriculumForUser(userIdFrom(flowToken) || null);
}

/**
 * bd-rj6w0n.14.4 — the GB K-5 lane: a teacher whose curriculum (above) is GB's 'nbf_snc', while
 * LP_GB_K5_ENABLED is on, gets {curriculum, language}; everyone else, and everyone with the flag off,
 * gets null and the path above runs unchanged. Her language is read only inside the lane.
 */
async function gbLane(flowToken, curriculum) {
  if (!isGbK5Enabled() || curriculum !== Lp612Curriculum.NBF_SNC) return null;
  return { curriculum, language: await Lp612Curriculum.languageForUserId(userIdFrom(flowToken)) };
}

async function openGradePickerFor(flowToken) {
  const curriculum = await teacherCurriculum(flowToken);
  const gb = await gbLane(flowToken, curriculum);
  // bd-qchgya — her book list says which of Grades 6-10 she has (GB: ICT's 6-10 books); read only in the GB lane.
  return openGradePicker(curriculum, gb, gb ? await TeacherBooks.bookKeysForUser(userIdFrom(flowToken) || null) : null);
}
const notIct = (curriculum) => Boolean(curriculum) && curriculum !== BookCurriculum.ICT;
/** Trailing positional args for a K-5 catalogue call: her region's book list, none when it names no books. */
const v8Shelf = (bookKeys) => (Array.isArray(bookKeys) ? [bookKeys] : []);
/** Trailing options for a 6-12 catalogue call: none for ICT. */
const lp612Args = (curriculum) => (notIct(curriculum) ? [{ curriculum }] : []);

const isV8Grade = (g) => {
  const n = parseInt(String(g), 10);
  return Number.isFinite(n) && n >= 1 && n <= V8Catalog.V8_MAX_GRADE;
};

// ─── DATA EXCHANGE dispatcher ───────────────────────────────────────────

/**
 * The dispatcher, wrapped so that WHAT WE RETURNED is observable.
 *
 * Everything this endpoint hands Meta used to vanish: `Pakistan LP
 * data_exchange` logged the request and nothing else, so a `{data:{error}}`
 * refusal — the shape Meta renders as "Something went wrong. Try again
 * later." — and a served screen were the same row (bd-oak77.26). `observed()`
 * emits the response side; it is telemetry only and cannot alter the value.
 */
async function handlePakistanLpDataExchange(flowToken, screen, screenData) {
  const d = screenData || {};
  logToFile('Pakistan LP data_exchange', { flowToken, screen, step: d.step });
  return observed('data_exchange', flowToken, screen, d, () => dispatchPakistanLpDataExchange(flowToken, screen, d));
}

/**
 * Run one Flow request and report its RESPONSE.
 *
 * A throw is observed and re-thrown unchanged: the route above turns it into a
 * 500, which the teacher sees as the same red screen an error object produces,
 * and that limb was the most invisible of all.
 */
async function observed(action, flowToken, screen, payload, fn) {
  const startedAt = Date.now();
  const userId = userIdFrom(flowToken) || null;
  let response;
  try {
    response = await fn();
  } catch (error) {
    FlowTelemetry.observeFlowResponse({ action, screenIn: screen, payload, userId, startedAt, error });
    throw error;
  }
  FlowTelemetry.observeFlowResponse({ action, screenIn: screen, payload, userId, startedAt, response });
  return response;
}

async function dispatchPakistanLpDataExchange(flowToken, screen, screenData) {
  const d = screenData || {};
  const step = d.step;
  // Her books — asked only by the steps that pick one (a lesson or segment tap names its own id).
  const books = () => teacherCurriculum(flowToken);
  // bd-97daxo.4 — the K-5 lane reads her region's BOOK LIST, not a curriculum (operator, 6 Nov: "tie the lesson
  // plans to books, books to regions"). A region with a list is book-first and never enters the curriculum lane.
  const shelf = () => TeacherBooks.bookKeysForUser(userIdFrom(flowToken) || null);

  // v3 Flow: every NavigationList row carries its own step, so routing never
  // depends on which screen Meta says we are on.
  const gradeStep = async () => {
    // bd-rj6w0n.14.17 — a GB teacher with LP_GB_K5_ENABLED on gets ONE menu: her book list says which books,
    // the GB lane serves English/Urdu/Maths/Science, and ICT's corpus serves the rest of the list (GK, SST, Islamiat).
    const c = await books();
    const gb = await gbLane(flowToken, c);
    const keys = await shelf();
    if (Array.isArray(keys)) return selectGrade(d, gb ? c : BookCurriculum.ICT, gb, keys, flowToken);
    return selectGrade(d, c, gb, null, flowToken);
  };
  if (step === 'grade')        return gradeStep();
  if (step === 'subject')      return selectSubject(d, await shelf());
  if (step === 'chapter')      return selectChapter(flowToken, d, await shelf());
  if (step === 'lesson')       return selectLesson(flowToken, d);
  if (step === 'lesson_page')  return selectLessonPage(flowToken, d, await shelf());
  if (step === 'chapter_page') return selectChapterPage(flowToken, d, await shelf());

  // The 6-12 runtime lane. Its own step names rather than a shared
  // one, for the reason the file header already gives about id prefixes: two
  // corpora behind one Flow stay unambiguous only if the routing says which.
  //
  // Each is guarded on the flag INDIVIDUALLY rather than once at the top,
  // because a teacher's scrollback outlives a flag. Rows rendered while the
  // feature was on stay tappable forever, and a tap on one after the flag goes
  // off must be refused, not served.
  if (step === 'lp612_subject')      return lp612Guard(async () => selectLp612Subject(d, await books()));
  if (step === 'lp612_chapter_page') return lp612Guard(async () => selectLp612ChapterPage(d, await books()));
  if (step === 'lp612_chapter')      return lp612Guard(async () => selectLp612Chapter(d, await books(), flowToken));
  if (step === 'lp612_segment')      return lp612Guard(() => selectLp612Segment(flowToken, d));
  if (step === 'lp612_segment_page') return lp612Guard(async () => selectLp612SegmentPage(d, await books()));
  // A 1-5 row is the K-5 lane's, so the 6-12 switch does not close it; isOfferedTo is its own switch.
  if (step === Lp612OwnOffer.STEP)   return isV8Grade(d.grade) ? selectLp612Own(flowToken, d) : lp612Guard(() => selectLp612Own(flowToken, d));
  if (step === 'lp612_serve')        return lp612Guard(() => serveLp612Segment(flowToken, d));
  // bd-rj6w0n.14.5 — a Coming Soon GB book can be seen but never opened.
  if (step === Lp612GbShelf.SOON_STEP) {
    const gb = await gbLane(flowToken, await books());
    return Lp612GbShelf.refuseComingSoon(gb && gb.language);
  }

  // v2 Flow fallback — payloads carry a screen but no step. Live during the
  // endpoint-deployed-but-Flow-not-yet-republished window.
  if (screen === 'SELECT_GRADE')    return gradeStep();
  if (screen === 'SELECT_SUBJECT')  return selectSubject(d, await shelf());
  if (screen === 'SELECT_CHAPTER')  return selectChapter(flowToken, d, await shelf());
  if (screen === 'SELECT_TOPIC')    return selectTopic(flowToken, d);

  logToFile('Pakistan LP: unroutable data_exchange', { screen, step });
  return { data: { error: { message: 'Something went wrong.' } } };
}

// Static 1..10 grade dropdown — surface all grades even where the DB is
// still empty; the subject screen shows a friendly message if no LPs exist.
async function openGradePicker(curriculum, gb = null, bookKeys = null) {
  // Grades 11 and 12 do not exist on this picker today. They appear
  // only when the flag is on AND the 6-12 corpus actually holds segments for
  // them, because unlike 1-10 there is no fallback corpus behind them: an empty
  // grade 12 row would be a dead end, not a "check back soon".
  let grades = STATIC_GRADES;
  if (gb) {
    // A GB teacher: her Grades 1-5 books, plus the Grades 6-10 her list names (ICT's books, bd-qchgya) while the
    // 6-12 lane that serves them is on. No list, or the lane off: Grades 1-5 only, as before.
    const upper = isLp612Enabled() && Array.isArray(bookKeys)
      ? STATIC_GRADES.filter((g) => g > 5 && TeacherBooks.gradeCovered(g, bookKeys)) : [];
    grades = [...Lp612Curriculum.GB_K5_GRADES, ...upper];
  } else if (isLp612Enabled()) {
    try {
      const extra = (await Lp612Catalog.buildGradeItems(...lp612Args(curriculum)))
        .map((i) => parseInt(i.id, 10))
        .filter((g) => Number.isFinite(g) && !STATIC_GRADES.includes(g));
      if (extra.length) grades = [...STATIC_GRADES, ...extra].sort((a, b) => a - b);
    } catch (err) {
      // The picker is the front door. A corpus lookup that fails must cost the
      // teacher grade 12, not the whole menu.
      logToFile('LP 6-12: grade picker lookup failed, serving static grades', {
        error: err.message,
      });
    }
  }

  // `items` is what the v3 NavigationList binds; `grades` is kept so a still-
  // published v2 Flow (Dropdown-bound) does not render an empty screen during
  // the deploy window.
  return {
    screen: 'SELECT_GRADE',
    data: {
      items: V8Catalog.buildGradeItems(grades),
      grades: grades.map((g) => ({ id: String(g), title: gradeTitle(g) })),
    },
  };
}

// SELECT_GRADE → SELECT_SUBJECT
// Grade 1–5: subjects from pre_generated_lps.
// Grade 6–10: subjects from lesson_plan_catalog (Oxbridge), or the 6-12 lane when on.
// GB 6-10 (bd-qchgya): only the 6-12 lane, never Oxbridge, and only grades her book list covers.
async function selectGrade(screenData, curriculum, gb = null, bookKeys = null, flowToken = null) {
  const gradeStr = screenData && screenData.grade;
  if (!gradeStr) return { data: { error: { message: 'Please select a class.' } } };
  const grade = parseInt(gradeStr, 10);

  // bd-97daxo.4 (operator, 6 Nov) — her region's book list also says which grades she has books for. A grade
  // it does not cover (GB: 6+, and any Grade 1-5 with no GB book yet) is told so, politely and in her language,
  // rather than handed ICT's books or the Oxbridge picker. No list (every ICT teacher): nothing changes.
  if (!TeacherBooks.gradeCovered(grade, bookKeys)) {
    const language = await TeacherBooks.languageForUser(userIdFrom(flowToken) || null);
    return { data: { error: { message: TeacherBooks.gradeNotCoveredMessage('lp', grade, language) } } };
  }

  // bd-rj6w0n.14.4 — a GB teacher reads only the nbf_snc books, through the 6-12 catalogue, and never
  // the ICT K-5 v8 corpus or Oxbridge below. Needs LP_612_ENABLED too: the lp612 steps are guarded on it.
  // bd-qchgya — a Grade 6-10 her list covers goes on to ICT's 6-12 catalogue below (never Oxbridge).
  const gbUpper = Boolean(gb) && isLp612Enabled() && Array.isArray(bookKeys) && grade > 5;
  if (gb && !gbUpper) {
    if (!isLp612Enabled() || !Lp612Curriculum.GB_K5_GRADES.includes(grade)) {
      return { data: { error: { message: resolveUx('lp612GbGradeOnly', { language: gb.language }) } } };
    }
    // bd-rj6w0n.14.5 — every GB book for the grade; one without ready plans is listed as Coming Soon.
    const items = await Lp612GbShelf.gbShelfItems(grade, Array.isArray(bookKeys) ? { ...gb, bookKeys } : gb);
    // bd-rj6w0n.14.17 — the rest of her book list (GK, SST, Islamiat: ICT's books, taken as is) keeps its K-5 row.
    if (Array.isArray(bookKeys)) {
      const v8 = V8Catalog.buildSubjectItems(grade, await V8Delivery.availableLessonIds(), bookKeys);
      items.push(...v8.filter((i) => !Lp612Curriculum.isGbOnRequestSubject(grade, i.id)));
    }
    return {
      screen: 'SELECT_SUBJECT',
      data: { items, grade_value: String(grade), grade_display: gradeTitle(grade) },
    };
  }

  // ── v8 corpus (grades 1-5), with the LEGACY corpus as the fallback ────
  // Grades 1-5 are served by pre_generated_lps TODAY. Until the v8 uploader has
  // run there are zero niete_lp_assets rows, so replacing this path outright
  // would take the LP menu away from every K-5 teacher on deploy. v8 wins where
  // it has content; where it does not, the legacy path answers exactly as before.
  // bd-oak77.4 — LP_612_ROUTE_K5 (ships FALSE) hands grades 1-5 to the 6-12
  // catalogue instead. The 62 books it holds are grades 6-12, so a K-5 teacher
  // will be told there are no lessons for her class: this is the operator's
  // switch, not a recommendation, and the default keeps her on the K-5 v8 corpus.
  if (isV8Grade(grade) && !lp612ServesGrade(grade)) {
    const available = await V8Delivery.availableLessonIds();
    const items = V8Catalog.buildSubjectItems(grade, available, ...v8Shelf(bookKeys));
    if (items.length) {
      return {
        screen: 'SELECT_SUBJECT',
        data: { items, grade_value: String(grade), grade_display: gradeTitle(grade) },
      };
    }
    logToFile('Pakistan LP: no v8 assets for grade — falling back to pre_generated_lps', { grade });
  }

  // ── the 6-12 corpus, with OXBRIDGE as the fallback ───────────────────────
  // Same shape of decision as v8-over-legacy above, and for the same reason:
  // 70 Oxbridge LPs are live for grades 6-10 today, and this lane must not take
  // them away from a grade whose books the segmentation fleet has not finished.
  // The 6-12 corpus wins where it has content; where it does not, Oxbridge
  // answers exactly as it does now.
  // `lp612ServesGrade` is the ONE definition of which grades this corpus claims,
  // shared with the free-text router in text-message.handler so the two cannot
  // drift (bd-w36m5). It already folds in isLp612Enabled() and LP_612_ROUTE_K5.
  if (lp612ServesGrade(grade)) {
    // bd-la9f5e — with a region list, only the ICT 6-12 books on it (GB: no Zarai Taleem). ICT: unchanged call.
    const args = Array.isArray(bookKeys) ? [{ ...(lp612Args(curriculum)[0] || {}), bookKeys }] : lp612Args(curriculum);
    const items = await Lp612Catalog.buildSubjectItems(grade, ...args);
    if (items.length) {
      return {
        screen: 'SELECT_SUBJECT',
        data: { items, grade_value: String(grade), grade_display: gradeTitle(grade) },
      };
    }
    // bd-oak77.4 — LEAK 2. With LP_612_ROUTE_ALL on, the operator's instruction is that the
    // menu IS the answer for 6-12, so an empty 6-12 catalogue must NOT quietly hand her the old
    // Oxbridge picker instead — that is the picker being reachable by another name. She gets the
    // honest "nothing for this class yet" that the tail of this function already sends, which
    // names the actual state and points at what will work (rule 24(d)).
    if (isLp612RouteAll() || gbUpper) {
      logToFile('LP route-all: no segments for grade — Oxbridge fallback suppressed', { grade });
      return { data: { error: { message: `No lesson plans available for ${gradeTitle(grade)} yet. Try another class or check back soon.` } } };
    }
    logToFile('LP 6-12: no segments for grade — falling back to Oxbridge', { grade });
  }

  let subjects = [];
  if (isOxbridgeGrade(grade)) {
    const gword = OxbridgeLpService.gradeWord(grade);
    if (!gword) return { data: { error: { message: `Grade ${grade} lesson plans are being prepared.` } } };
    const rows = await fetchOxbridgeRows({ grade: gword });
    subjects = distinct(rows, 'subject').sort().map((s) => ({ id: s, title: s }));
  } else {
    const rows = await fetchPakistanRows({ grade });
    subjects = distinct(rows, 'subject').sort().map((s) => ({ id: s, title: s }));
  }

  if (subjects.length === 0) {
    return { data: { error: { message: `No lesson plans available for ${gradeTitle(grade)} yet. Try another class or check back soon.` } } };
  }
  return {
    screen: 'SELECT_SUBJECT',
    data: {
      items: asNavItems(subjects, 'subject', { grade: String(grade) }, () => `${gradeTitle(grade)} lesson plans`),
      subjects,
      grade_value: String(grade),
      grade_display: gradeTitle(grade),
    },
  };
}

// SELECT_SUBJECT → SELECT_CHAPTER
async function selectSubject(screenData, bookKeys) {
  const gradeStr = screenData && screenData.grade;
  const subject = screenData && screenData.subject;
  if (!gradeStr || !subject) return { data: { error: { message: 'Please select a subject.' } } };
  const grade = parseInt(gradeStr, 10);

  // ── v8 corpus (grades 1-5), legacy fallback — see selectGrade ─────────
  if (isV8Grade(grade)) {
    const available = await V8Delivery.availableLessonIds();
    const items = V8Catalog.buildChapterItems(grade, subject, available, ...v8Shelf(bookKeys));
    if (items.length) {
      return {
        screen: 'SELECT_CHAPTER',
        data: {
          items,
          grade_value: String(grade),
          subject_value: subject,
          header_text: `${gradeTitle(grade)} — ${V8Catalog.subjectTitle(grade, subject, ...v8Shelf(bookKeys))}`,
        },
      };
    }
    logToFile('Pakistan LP: no v8 chapters — falling back to pre_generated_lps', { grade, subject });
  }

  let chapters = [];
  if (isOxbridgeGrade(grade)) {
    const gword = OxbridgeLpService.gradeWord(grade);
    const rows = await fetchOxbridgeRows({ grade: gword, subject });
    // Oxbridge doesn't have chapter_number — use chapter_title as the id (URL-safe would be nice but Meta Flow only cares about string).
    chapters = distinct(rows, 'chapter_title').sort().map((title) => ({ id: title, title: title }));
  } else {
    const rows = await fetchPakistanRows({ grade, subject });
    const seen = new Set();
    rows.sort((a, b) => (a.chapter_number || 0) - (b.chapter_number || 0)).forEach((r) => {
      const key = String(r.chapter_number);
      if (seen.has(key)) return;
      seen.add(key);
      chapters.push({
        id: key,
        title: r.chapter_title
          ? `Ch ${r.chapter_number}: ${r.chapter_title.replace(/\s*\(chapter reading — full LP pending\)\s*$/, '')}`
          : `Chapter ${r.chapter_number}`,
      });
    });
  }

  if (chapters.length === 0) {
    return { data: { error: { message: `No ${subject} lesson plans for ${gradeTitle(grade)} yet.` } } };
  }
  return {
    screen: 'SELECT_CHAPTER',
    data: {
      items: asNavItems(chapters, 'chapter', { grade: String(grade), subject }),
      chapters,
      grade_value: String(grade),
      subject_value: subject,
      header_text: `${gradeTitle(grade)} — ${subject}`,
    },
  };
}

// SELECT_CHAPTER → SELECT_TOPIC
// Topic IDs are prefixed: "PK-<uuid>" or "OX-<bigint>" so SELECT_TOPIC
// knows which delivery path to call.
async function selectChapter(flowToken, screenData, bookKeys) {
  const gradeStr = screenData && screenData.grade;
  const subject = screenData && screenData.subject;
  const chapter = screenData && screenData.chapter;
  if (!gradeStr || !subject || !chapter) {
    return { data: { error: { message: 'Please pick a chapter.' } } };
  }
  const grade = parseInt(gradeStr, 10);

  // ── v8 corpus (grades 1-5), legacy fallback — see selectGrade ─────────
  if (isV8Grade(grade)) {
    const v8 = await v8LessonScreen(flowToken, grade, subject, chapter, 1, 'SELECT_LESSON', bookKeys);
    if (v8 && v8.screen) return v8;
    logToFile('Pakistan LP: no v8 lessons — falling back to pre_generated_lps', { grade, subject, chapter });
  }

  let topics = [];
  let chapterHeader = chapter;
  if (isOxbridgeGrade(grade)) {
    const gword = OxbridgeLpService.gradeWord(grade);
    const rows = await fetchOxbridgeRows({ grade: gword, subject, chapter_title: chapter });
    topics = rows.map((r) => {
      const extracted = OxbridgeLpService.extractTopicFromDescription(r.description);
      return {
        id: `OX-${r.id}`,
        title: extracted || r.chapter_title || `LP #${r.id}`,
      };
    });
    chapterHeader = chapter;
  } else {
    const rows = await fetchPakistanRows({ grade, subject, chapter_number: parseInt(chapter, 10) });
    const chapterTitleClean = (rows[0]?.chapter_title || `Chapter ${chapter}`).replace(/\s*\(chapter reading — full LP pending\)\s*$/, '');
    topics = rows.map((r) => ({
      id: `PK-${r.id}`,
      title: rows.length === 1 ? 'Full Chapter Lesson Plan' : (r.chapter_title || `Chapter ${r.chapter_number}`),
    }));
    chapterHeader = `Ch ${chapter}: ${chapterTitleClean}`;
  }

  if (topics.length === 0) {
    return { data: { error: { message: 'No lesson plan for that chapter yet.' } } };
  }
  // v3 renames this screen to SELECT_LESSON (the routing model has no
  // SELECT_TOPIC), but the item ids keep their OX-/PK- prefixes so the delivery
  // pipeline is unchanged.
  return {
    screen: 'SELECT_LESSON',
    data: {
      items: asNavItems(topics, 'lesson'),
      topics,
      grade_value: String(grade),
      subject_value: subject,
      chapter_value: String(chapter),
      header_text: `${gradeTitle(grade)} ${subject} · ${chapterHeader}`,
    },
  };
}


/**
 * Wrap a legacy {id,title} option list as NavigationList items.
 *
 * The v3 Flow binds ${data.items} on every selection screen, so the Oxbridge
 * (6-12) branches have to speak that shape too — otherwise the live 6-12
 * picker renders an EMPTY screen on the new Flow. The legacy key is kept
 * alongside so a still-published v2 Flow keeps working during the deploy window.
 */
function asNavItems(options, step, basePayload = {}, meta = () => undefined) {
  return options.slice(0, V8Catalog.PAGE_SIZE).map((o) => {
    const item = {
      id: String(o.id),
      'main-content': {
        title: V8Catalog.clip(o.title, V8Catalog.TITLE_CAP),
      },
      'on-click-action': {
        name: 'data_exchange',
        payload: { step, ...basePayload, [step]: String(o.id) },
      },
    };
    const m = meta(o);
    if (m) item['main-content'].metadata = V8Catalog.clip(m, V8Catalog.META_CAP);
    return item;
  });
}

// ─── v8 lesson screen + delivery (grades 1-5) ───────────────────────────

const userIdFrom = (flowToken) => String(flowToken || '').split(':')[0];

/**
 * Build a SELECT_LESSON (or SELECT_LESSON_MORE) screen for one chapter.
 * The ✓/○ tick is per-teacher, so this needs the flow token.
 */
async function v8LessonScreen(flowToken, grade, subject, chapter, page, screenId, bookKeys, carriedLead = false) {
  const userId = userIdFrom(flowToken);
  const [available, downloaded] = await Promise.all([
    V8Delivery.availableLessonIds(),
    V8Delivery.downloadedLessonIds(userId),
  ]);
  // Make my own goes first on page 1 when it is on for her; page 2 learns of it from the More row's lead.
  const offered = page === 1 && Boolean(userId) && await Lp612OwnOffer.isOfferedTo(userId);
  const lead = offered || (page > 1 && carriedLead);
  const shelfArgs = lead ? [Array.isArray(bookKeys) ? bookKeys : undefined, 1] : v8Shelf(bookKeys);
  const { items, total } = V8Catalog.buildLessonItems(grade, subject, chapter, available, downloaded, page, ...shelfArgs);
  if (!items.length) {
    return { data: { error: { message: 'Those lesson plans are being prepared — check back soon.' } } };
  }
  if (offered) {
    const rtl = Boolean((V8Catalog.bookFor(grade, subject, ...v8Shelf(bookKeys)) || {}).rtl);
    items.unshift(Lp612OwnOffer.ownRow({ grade, subject, chapterKey: String(chapter), rtl }));
    logToFile('LP 1-5: Make my own row shown', { tk: teacherRef(userId), grade, subject, chapter: String(chapter) });
  }
  const ch = V8Catalog.chapterFor(grade, subject, chapter, ...v8Shelf(bookKeys));
  // A review chapter (GB's 'R1' "Review 1") is named by its title; every other header reads as it always has.
  const chapterPart = ch && ch.review ? ch.title : `Ch ${chapter}: ${ch ? ch.title : ''}`;
  return {
    screen: screenId,
    data: {
      items,
      grade_value: String(grade),
      subject_value: subject,
      chapter_value: String(chapter),
      header_text: `${gradeTitle(grade)} ${V8Catalog.subjectTitle(grade, subject, ...v8Shelf(bookKeys))} · ${chapterPart}`.trim(),
      lesson_total: String(total),
    },
  };
}

/** "More lessons →" — a second screen, because Meta rejects a self-route. */
async function selectLessonPage(flowToken, d, bookKeys) {
  const grade = parseInt(d.grade, 10);
  if (!isV8Grade(grade) || !d.subject || d.chapter === undefined) {
    return { data: { error: { message: 'Please pick a chapter again.' } } };
  }
  return v8LessonScreen(flowToken, grade, d.subject, d.chapter, parseInt(d.page, 10) || 2, 'SELECT_LESSON_MORE', bookKeys, d.lead === '1');
}

/**
 * "More chapters →" (bd-97daxo.5): a K-5 book with more than 20 chapters (GB's Urdu books) pages onto
 * SELECT_CHAPTER_MORE, the second chapter screen the published Flow already holds for Grades 6-12.
 */
async function selectChapterPage(flowToken, d, bookKeys) {
  const grade = parseInt(d.grade, 10);
  if (!isV8Grade(grade) || !d.subject) return { data: { error: { message: 'Please pick a subject again.' } } };
  const available = await V8Delivery.availableLessonIds();
  const items = V8Catalog.buildChapterItems(grade, d.subject, available, Array.isArray(bookKeys) ? bookKeys : undefined,
    parseInt(d.page, 10) || 2);
  if (!items.length) return { data: { error: { message: 'Please pick a subject again.' } } };
  return {
    screen: 'SELECT_CHAPTER_MORE',
    data: {
      items,
      grade_value: String(grade),
      subject_value: d.subject,
      header_text: `${gradeTitle(grade)} — ${V8Catalog.subjectTitle(grade, d.subject, ...v8Shelf(bookKeys))}`,
    },
  };
}

// ── One bundle per double tap (Meta bill cut NL2, bd-w2daa.9; ported to staging by bd-o1j8g.13) ──
//
// A teacher who taps the same lesson twice got the whole bundle twice — the
// "Preparing…" line, the PDF, the voice note and, 30 s later, a second survey:
// 811 times in 7 days on production, median gap 19.6 s, every one a billed
// message. The claim is (teacher, lesson) for two minutes, taken BEFORE the
// delivery starts, so the second tap finds it and sends nothing new — the
// teacher already has that lesson on its way.
//
// Fail OPEN: no cache, a cache error, or no user id all mean "deliver". A rare
// double send is a cost; a swallowed lesson is a teacher with nothing. And a
// delivery that did not reach the teacher releases the claim, so a retry is served.
const V8_DELIVERY_CLAIM_SECS = 120;
const v8DeliveryClaimKey = (userId, lessonId) => `lpv8_deliver:${userId}:${lessonId}`;

async function claimV8Delivery(userId, lessonId) {
  if (!userId) return true;
  try {
    const redisService = require('../services/cache/railway-redis.service');
    if (typeof redisService.setNX !== 'function') return true;
    const claimed = await redisService.setNX(
      v8DeliveryClaimKey(userId, lessonId), { at: Date.now() }, V8_DELIVERY_CLAIM_SECS,
    );
    return claimed !== false;
  } catch (err) {
    logToFile('Pakistan LP v8: delivery claim unavailable — delivering anyway', { lessonId, error: err.message });
    return true;
  }
}

async function releaseV8Delivery(userId, lessonId) {
  if (!userId) return;
  try {
    const redisService = require('../services/cache/railway-redis.service');
    if (typeof redisService.delete === 'function') await redisService.delete(v8DeliveryClaimKey(userId, lessonId));
  } catch (err) {
    logToFile('Pakistan LP v8: delivery claim release failed (non-fatal)', { lessonId, error: err.message });
  }
}

/**
 * A lesson row was tapped. Delivery is fire-and-forget: data_exchange has a
 * ~10s budget and an R2 presign plus a Meta document send can exceed it, so the
 * SUCCESS screen returns first and the PDF follows into the chat. Only the
 * double-tap claim (one fail-fast cache SET NX) is awaited before it.
 */
async function selectLesson(flowToken, d) {
  const raw = d && d.lesson;
  if (!raw) return { data: { error: { message: 'Please pick a lesson.' } } };

  const { source, rawId } = V8Catalog.parseLessonId(raw);
  if (source === 'oxbridge') return selectTopicOxbridge(flowToken, rawId);
  if (source !== 'v8')       return selectTopicPakistan(flowToken, rawId);

  const hit = V8Catalog.lessonById(rawId);
  if (!hit) {
    logToFile('Pakistan LP v8: unknown lesson id', { lessonId: rawId });
    return { data: { error: { message: 'That lesson plan is not available right now.' } } };
  }

  const userId = userIdFrom(flowToken);
  if (await claimV8Delivery(userId, rawId)) {
    Promise.resolve(V8Delivery.deliverV8Lesson({
      userId, lessonId: rawId, correlationId: `lpv8:${rawId}:${userId}`,
    }))
      .then((res) => {
        // Not delivered → let the next tap through instead of swallowing it.
        if (!res || res.ok !== true) return releaseV8Delivery(userId, rawId);
        return undefined;
      })
      .catch((err) => {
        logToFile('Pakistan LP v8: deliver threw', { lessonId: rawId, error: err.message });
        return releaseV8Delivery(userId, rawId);
      });
  } else {
    logToFile('Pakistan LP v8: same lesson tapped again inside the window — not re-sent', {
      userId, lessonId: rawId, windowSecs: V8_DELIVERY_CLAIM_SECS,
    });
    logEvent('lp_v8.delivery.duplicate_tap_skipped', { userId, lessonId: rawId, windowSecs: V8_DELIVERY_CLAIM_SECS });
  }

  const { lesson, book, chapter } = hit;
  return {
    screen: 'SUCCESS',
    data: {
      message: `Your lesson plan — ${lesson.day_label}: ${lesson.topic_short || lesson.topic} `
        + `(${gradeTitle(book.grade)} ${book.subject}, Ch ${chapter.number}) — is on its way!`,
    },
  };
}

// SELECT_TOPIC → SUCCESS (delivers via the correct pipeline)
async function selectTopic(flowToken, screenData) {
  const topicId = screenData && screenData.topic;
  if (!topicId) {
    return { data: { error: { message: 'Please pick a topic.' } } };
  }

  // Parse source prefix. Back-compat: an unprefixed uuid = pakistan.
  let source, rawId;
  if (topicId.startsWith('OX-')) { source = 'oxbridge'; rawId = topicId.slice(3); }
  else if (topicId.startsWith('PK-')) { source = 'pakistan'; rawId = topicId.slice(3); }
  else { source = 'pakistan'; rawId = topicId; }

  if (source === 'oxbridge') {
    return selectTopicOxbridge(flowToken, rawId);
  }
  return selectTopicPakistan(flowToken, rawId);
}

// --- Pakistan delivery path (existing) ---
async function selectTopicPakistan(flowToken, rowId) {
  const askedAt = new Date().toISOString();
  const { data: row, error } = await supabase
    .from('pre_generated_lps')
    .select('id,grade,subject,chapter_number,chapter_title,pdf_r2_key_en,pdf_r2_key_ur')
    .eq('id', rowId)
    .single();
  if (error || !row || (!row.pdf_r2_key_en && !row.pdf_r2_key_ur)) {
    logToFile('Pakistan LP: row lookup failed', { rowId, error: error?.message });
    return { data: { error: { message: 'That lesson plan is not available right now.' } } };
  }
  logToFile('Pakistan LP: topic selected, initiating delivery', {
    flowToken, rowId, chapter: row.chapter_number, subject: row.subject, grade: row.grade,
  });
  await sendPreDeliveryAck(flowToken, row);
  deliverPakistanLpAsync(flowToken, row, askedAt);
  const cleanTitle = (row.chapter_title || `Chapter ${row.chapter_number}`).replace(/\s*\(chapter reading — full LP pending\)\s*$/, '');
  return {
    screen: 'SUCCESS',
    data: {
      message: `Your lesson plan "${cleanTitle}" (${gradeTitle(row.grade)} ${row.subject}) is on its way!`,
    },
  };
}

// --- Oxbridge delivery path ---
async function selectTopicOxbridge(flowToken, rowId) {
  const askedAt = new Date().toISOString();
  const row = await OxbridgeLpService.getById(parseInt(rowId, 10));
  if (!row || !row.content_html) {
    logToFile('Oxbridge LP: row lookup failed', { rowId });
    return { data: { error: { message: 'That lesson plan is not available right now.' } } };
  }
  logToFile('Oxbridge LP: topic selected via Flow, initiating delivery', {
    flowToken, rowId, chapter_title: row.chapter_title, subject: row.subject, grade: row.grade,
  });

  // Fire-and-forget delivery via the existing Oxbridge pipeline (plain-text
  // chunked message + PDF from content_html via Playwright).
  const userId = (flowToken || '').split(':')[0];
  (async () => {
    try {
      const user = await getPhoneForUser(userId);
      if (!user?.phone_number) {
        logToFile('Oxbridge LP (Flow): no phone for user', { userId });
        return;
      }
      const language = clampLanguage(user?.preferred_language);
      // Immediate ack
      await WhatsAppService.sendMessage(
        user.phone_number,
        `📖 Sending your Oxbridge lesson plan: ${row.grade} ${row.subject} — ${row.chapter_title}…`
      );
      const ok = await OxbridgeLpService.deliverOxbridgeLp(user.phone_number, row, language, { userId, askedAt });
      if (!ok) {
        logToFile('Oxbridge LP (Flow): delivery returned false', { userId, rowId });
      }
    } catch (err) {
      logToFile('Oxbridge LP (Flow): delivery failed', { userId, rowId, error: err.message, stack: err.stack });
    }
  })();

  return {
    screen: 'SUCCESS',
    data: {
      message: `Your Oxbridge lesson plan "${row.chapter_title}" (${row.grade} ${row.subject}) is on its way!`,
    },
  };
}

// Immediate chat ack while the R2 fetch + Meta send happens. Awaited inside
// data_exchange (~10 s from Meta), so it is budgeted: a teacher who has just
// received several lesson plans may have no pacing slot for seconds, and then
// the ack is SKIPPED — the PDF follows and SUCCESS already says it is coming.
async function sendPreDeliveryAck(flowToken, row) {
  const userId = (flowToken || '').split(':')[0];
  try {
    const user = await getPhoneForUser(userId);
    if (!user?.phone_number) {
      logToFile('Pakistan LP: ack skipped — no phone for user', { userId });
      return;
    }
    const clean = (row.chapter_title || `Chapter ${row.chapter_number}`).replace(/\s*\(chapter reading — full LP pending\)\s*$/, '');
    const acked = await WhatsAppService.sendMessage(
      user.phone_number,
      `📘 Sending your lesson plan: ${gradeTitle(row.grade)} ${row.subject} — ${clean}…`,
      { budget: SYNC_BUDGET.SKIP_IF_LATE }
    );
    if (!acked) return;
    logToFile('Pakistan LP: ack sent', { userId, phone: user.phone_number, rowId: row.id });
  } catch (err) {
    logToFile('Pakistan LP: pre-delivery ack failed', { error: err.message, stack: err.stack });
  }
}

// Fire-and-forget deliver — presigned-URL pattern:
// presigned R2 URL + sendDocumentByLink, no tmpfile, no buffer-as-path bug.
function deliverPakistanLpAsync(flowToken, row, askedAt) {
  const userId = (flowToken || '').split(':')[0];
  (async () => {
    let phone;
    let language;
    try {
      const user = await getPhoneForUser(userId);
      phone = user?.phone_number;
      if (!phone) {
        logToFile('Pakistan LP: no phone for user', { userId });
        return;
      }
      language = clampLanguage(user?.preferred_language);
      const r2Key = (language === 'ur' && row.pdf_r2_key_ur)
        ? row.pdf_r2_key_ur
        : (row.pdf_r2_key_en || row.pdf_r2_key_ur);
      const cleanTitle = (row.chapter_title || `Chapter ${row.chapter_number}`).replace(/\s*\(chapter reading — full LP pending\)\s*$/, '');
      const filename = `${cleanTitle} — ${row.subject}.pdf`.replace(/["<>?*|\\/]/g, '');

      logToFile('Pakistan LP: building presigned URL', { userId, phone, r2Key });
      const presigned = await getPresignedUrl(buildR2PublicUrl(r2Key));
      logToFile('Pakistan LP: sending PDF via sendDocumentByLink', { userId, phone, filename, r2Key });

      const sendResp = await WhatsAppService.sendDocumentByLink(phone, presigned, filename);
      if (!sendResp) {
        throw new Error('sendDocumentByLink returned falsy');
      }
      logToFile('Pakistan LP: PDF delivered', { userId, rowId: row.id, r2Key, phone });
      await recordPreGenAsk({ userId, phone, row, language, askedAt, outcome: { status: 'completed' } });

      // Optional voicenote at convention path <same-stem>.ogg
      const voicenoteKey = r2Key.replace(/\.pdf$/i, '.ogg');
      try {
        if (typeof WhatsAppService.sendVoicenoteFromR2Key === 'function') {
          await WhatsAppService.sendVoicenoteFromR2Key(phone, voicenoteKey);
        }
      } catch (vnErr) {
        logToFile('Pakistan LP: voicenote skip (non-fatal)', { userId, voicenoteKey, error: vnErr.message });
      }
    } catch (err) {
      logToFile('Pakistan LP: delivery failed', { userId, rowId: row.id, error: err.message, stack: err.stack });
      if (phone) {
        await recordPreGenAsk({
          userId, phone, row, language, askedAt,
          outcome: { status: 'failed', errorCode: 'DELIVERY_FAILED', errorMessage: err.message },
        });
      }
    }
  })();
}

/**
 * Her pre-generated chapter ask's lifecycle row — source pre_gen_chapter, the same source the typed
 * handler's pre-generated hit writes, naming the pre_generated_lps row — once the send has its
 * outcome. Switched by LP_LIFECYCLE_PATHS; never throws.
 */
async function recordPreGenAsk({ userId, phone, row, language, askedAt, outcome }) {
  let Lifecycle = null;
  try {
    Lifecycle = require('../services/lesson-plan-lifecycle.service');
    const { SOURCES, CHANNELS } = Lifecycle.LIFECYCLE;
    return await Lifecycle.recordOutcome({
      userId,
      phone,
      topic: (row.chapter_title || `Chapter ${row.chapter_number}`).replace(/\s*\(chapter reading — full LP pending\)\s*$/, ''),
      language,
      source: SOURCES.PRE_GEN_CHAPTER,
      channel: CHANNELS.WHATSAPP,
      grade: row.grade,
      subject: row.subject,
      artifactRef: row.id,
      askedAt,
      // Pre-generated: the PDF existed when she asked.
      generatedAt: askedAt,
      ...outcome,
    });
  } catch (err) {
    // Describing the ask threw (recordOutcome itself never does): reported, never thrown into her delivery.
    if (Lifecycle) Lifecycle.recorderThrew(err, Lifecycle.LIFECYCLE.SOURCES.PRE_GEN_CHAPTER);
    return null;
  }
}

// ─── the 6-12 runtime lane ──────────────────────────────────────────────
//
// Same three selection screens as the K-5 lane, bound to the same Flow, reading
// niete_lp612_segments instead of a static catalogue. The difference is the last
// step: there is no pre-rendered PDF waiting. Tapping a subtopic asks the
// serving service for one, which either finds it in R2 or has it written.

/** Every 6-12 step passes through here.
 *
 *  A teacher's scrollback outlives a feature flag: rows rendered while the
 *  feature was on remain tappable forever. Turning the flag off has to mean the
 *  lane is closed, not that old rows keep working — otherwise "off" is not off.
 */
async function lp612Guard(fn) {
  if (!isLp612Enabled()) {
    logToFile('LP 6-12: step arrived while the feature is disabled', {});
    return { data: { error: { message: 'Those lesson plans are not available right now.' } } };
  }
  return fn();
}

async function lp612ChapterScreen(d, page, screenId, curriculum) {
  const grade = parseInt(d.grade, 10);
  if (!Number.isFinite(grade) || !d.subject) {
    return { data: { error: { message: 'Please select a subject.' } } };
  }
  const { items } = await Lp612Catalog.buildChapterItems(grade, d.subject, page, ...lp612Args(curriculum));
  if (!items.length) {
    return { data: { error: { message: 'Those lesson plans are being prepared — check back soon.' } } };
  }
  return {
    screen: screenId,
    data: {
      items,
      grade_value: String(grade),
      subject_value: d.subject,
      header_text: `${gradeTitle(grade)} — ${d.subject}`,
    },
  };
}

async function selectLp612Subject(d, curriculum) {
  return lp612ChapterScreen(d, 1, 'SELECT_CHAPTER', curriculum);
}

/** "More chapters →" — a second screen, because Meta rejects a self-route.
 *  53 chapters across 13 books were unreachable without it. */
async function selectLp612ChapterPage(d, curriculum) {
  return lp612ChapterScreen(d, parseInt(d.page, 10) || 2, 'SELECT_CHAPTER_MORE', curriculum);
}

async function lp612SegmentScreen(d, page, screenId, curriculum, flowToken = null) {
  const grade = parseInt(d.grade, 10);
  if (!Number.isFinite(grade) || !d.subject || !d.chapter_key) {
    return { data: { error: { message: 'Please pick a chapter again.' } } };
  }
  // `book_stem` rides in the tapped row's own payload. Two books can share a
  // (grade, subject) and number their chapters from c01, so without it this lists
  // both books' lessons under one chapter (bd-oak77.5). Absent on rows rendered
  // before that shipped, which is why buildSegmentItems treats it as optional.
  // bd-iceyyu — Make my own goes first on page 1 for a flag-on teacher; the catalogue keeps a row free for it, and a
  // later page knows from its More row (`lead`). Flag off: the catalogue is asked exactly as before.
  const offered = page === 1 && Boolean(flowToken) && await Lp612OwnOffer.isOfferedTo(userIdFrom(flowToken));
  const lead = offered || (page > 1 && d.lead === '1') ? 1 : 0;
  const args = lead ? [{ ...(lp612Args(curriculum)[0] || {}), lead }] : lp612Args(curriculum);
  const { items, total, rtl } = await Lp612Catalog.buildSegmentItems(
    grade, d.subject, d.chapter_key, page, d.book_stem || null, ...args);
  if (offered && items.length) {
    items.unshift(Lp612OwnOffer.ownRow({ grade, subject: d.subject, chapterKey: String(d.chapter_key), rtl: Boolean(rtl) }));
    logToFile('LP 6-12: Make my own row shown', { tk: teacherRef(userIdFrom(flowToken)), grade, subject: d.subject, chapterKey: d.chapter_key });
  }
  if (!items.length) {
    return { data: { error: { message: 'Those lesson plans are being prepared — check back soon.' } } };
  }
  return {
    screen: screenId,
    data: {
      items,
      grade_value: String(grade),
      subject_value: d.subject,
      chapter_value: String(d.chapter_key),
      header_text: `${gradeTitle(grade)} ${d.subject}`,
      lesson_total: String(total),
    },
  };
}

async function selectLp612Chapter(d, curriculum, flowToken = null) {
  return lp612SegmentScreen(d, 1, 'SELECT_LESSON', curriculum, flowToken);
}

/**
 * bd-iceyyu — "Make my own" was tapped. ONE message (a button into the portal's Make my own on this chapter, signed
 * in), and the Flow closes saying the button is in the chat. Re-checked here: a row in scrollback outlives the flag.
 */
async function selectLp612Own(flowToken, d) {
  const grade = parseInt(d.grade, 10);
  const unavailable = (language) => ({ data: { error: { message: resolveUx('lpOwnUnavailable', { language }) } } });
  if (!Number.isInteger(grade) || grade < 1 || grade > 12 || !d.subject || !d.chapter_key) return unavailable();
  const userId = userIdFrom(flowToken);
  if (!(await Lp612OwnOffer.isOfferedTo(userId))) return unavailable();
  const who = await getPhoneForUser(userId);
  if (!who || !who.phone_number) return unavailable();
  const language = who.preferred_language;
  logToFile(`LP ${grade <= 5 ? '1-5' : '6-12'}: Make my own row tapped`, { tk: teacherRef(userId), grade, subject: d.subject, chapterKey: d.chapter_key });
  const sent = await Lp612OwnOffer.sendOwnLink({
    userId, phone: who.phone_number, language, grade, subject: d.subject, chapterKey: String(d.chapter_key),
  });
  if (!sent) return unavailable(language);
  return { screen: 'SUCCESS', data: { message: resolveUx('lpOwnFlowAck', { language }) } };
}

/** "More lessons →" — a second screen, because Meta rejects a self-route. */
async function selectLp612SegmentPage(d, curriculum) {
  return lp612SegmentScreen(d, parseInt(d.page, 10) || 2, 'SELECT_LESSON_MORE', curriculum);
}

/**
 * A subtopic was tapped. This is where a lesson gets written.
 *
 * Fire-and-forget, like the K-5 lane and for a sharper version of the same
 * reason: data_exchange has roughly a ten-second budget, and a first hit here
 * is minutes, not milliseconds. Awaiting it would fail the Flow with a generic
 * "Something went wrong" AND still leave the lesson being authored in the
 * background — the worst of both. So SUCCESS returns now, and every subsequent
 * word to the teacher (the ack, the follow-up, the PDF, the apology) arrives in
 * her chat from the serving service and the worker.
 */
async function selectLp612Segment(flowToken, d) {
  const segmentId = d && d.segment_id;
  if (!segmentId) return { data: { error: { message: 'Please pick a lesson.' } } };

  const userId = userIdFrom(flowToken);
  const who = await getPhoneForUser(userId);
  if (!who || !who.phone_number) {
    logToFile('LP 6-12: no phone for user, cannot serve', { userId, segmentId });
    return { data: { error: { message: 'That lesson plan is not available right now.' } } };
  }

  // The language step. Behind its OWN flag (deploy-before-republish — see
  // lp612-flags.js): while it is off this function is yesterday's, byte for
  // byte, serving in her stored preference.
  if (isLp612LangMenuEnabled()) {
    return lp612LanguageScreen(segmentId, who);
  }

  serveLp612(segmentId, userId, who, who.preferred_language);

  // Teacher-addressed text reads her CURRENT preference at send time (root
  // CLAUDE.md rule 20), so this comes from the catalog rather than being a
  // hardcoded English sentence — `who.preferred_language` is already loaded
  // above for exactly this request.
  return {
    screen: 'SUCCESS',
    data: { message: resolveUx('lp612FlowAck', { language: who.preferred_language }) },
  };
}

// ── the language step ──────────────────────────────────────────────────────

/**
 * «اردو / English», as the FINAL tap before serving.
 *
 * A PER-REQUEST choice, deliberately: no setUserLanguage(), no
 * preferred_language write. She may want physics in English and Islamiat in
 * Urdu, and a write here would silently flip her whole bot UI (language
 * protocol invariant 8: a lock is a decision, not a side effect). Her usual
 * language merely goes FIRST; a teacher with none gets the deployment's offer
 * default first.
 *
 * The Urdu row's metadata deliberately states the operator's own composition
 * policy — scientific terms stay in English — so the teacher's expectation
 * matches the document before she opens it. Caps are CODE POINTS (title 30 ·
 * description 20 · metadata 80); the copy below is operator-approved
 * (2026-09-03) and measured.
 */
async function lp612LanguageScreen(segmentId, who) {
  const segment = await Lp612Catalog.segmentById(segmentId);
  if (!segment) {
    logToFile('LP 6-12: language screen for unknown segment', { segmentId });
    return { data: { error: { message: 'That lesson plan is not available right now.' } } };
  }

  const rows = {
    ur: {
      id: 'ur',
      'main-content': {
        title: 'اردو',
        description: 'مکمل سبق اردو میں',
        metadata: 'سائنسی اصطلاحات انگریزی میں رہتی ہیں',
      },
      'on-click-action': {
        name: 'data_exchange',
        payload: { step: 'lp612_serve', segment_id: segmentId, lang: 'ur' },
      },
    },
    en: {
      id: 'en',
      'main-content': {
        title: 'English',
        description: 'Full plan in English',
      },
      'on-click-action': {
        name: 'data_exchange',
        payload: { step: 'lp612_serve', segment_id: segmentId, lang: 'en' },
      },
    },
  };

  // Her usual language first, then the rest of the offer in its own order —
  // derived from LANGUAGE_OFFER rather than a hardcoded pair, so the row set
  // and the offer cannot drift apart.
  const first = clampLanguage(who.preferred_language || offerDefaultLanguage());
  const order = [first, ...LANGUAGE_OFFER.filter((l) => l !== first)];

  return {
    screen: 'SELECT_LANGUAGE',
    data: {
      items: order.map((id) => rows[id]).filter(Boolean),
      header_text: String(segment.menu_title || segment.subtopic_title || ''),
    },
  };
}

/**
 * A language row was tapped: serve exactly as the old segment tap did, with the
 * CHOSEN language as the document and her stored preference as the voice of the
 * acks (the uiLang/lang split — the two territories diverge the moment an
 * Urdu-UI teacher orders an English physics plan). The payload's lang is passed
 * through raw: clampLanguage() inside requestLesson is the ONE validation
 * surface, and a tampered payload floors there — no second validator grows
 * here.
 */
async function serveLp612Segment(flowToken, d) {
  const segmentId = d && d.segment_id;
  if (!segmentId) return { data: { error: { message: 'Please pick a lesson.' } } };

  const userId = userIdFrom(flowToken);
  const who = await getPhoneForUser(userId);
  if (!who || !who.phone_number) {
    logToFile('LP 6-12: no phone for user, cannot serve', { userId, segmentId });
    return { data: { error: { message: 'That lesson plan is not available right now.' } } };
  }

  serveLp612(segmentId, userId, who, d.lang);

  // Her UI language, NOT `d.lang`. `d.lang` is the DOCUMENT she just ordered;
  // this screen is addressed TO her, and the two territories diverge the moment
  // an Urdu-reading teacher orders an English physics plan. Same catalog string
  // as the flag-off segment tap above, so both taps say the same thing.
  //
  // It was a hardcoded English sentence, which is what rule 20 forbids: an Urdu
  // teacher who had just tapped «اردو» was answered in English on the last
  // screen before the Flow closed. It also promised "in a moment" — the stale
  // timing bd-2ym0h removed everywhere else, and untrue on a lane whose first
  // hit is minutes.
  return {
    screen: 'SUCCESS',
    data: { message: resolveUx('lp612FlowAck', { language: who.preferred_language }) },
  };
}

/** The one fire-and-forget hand-off to serving — shared by the flag-off tap
 *  and the language-row tap, so the two paths cannot drift. */
function serveLp612(segmentId, userId, who, lang) {
  const correlationId = `lp612:${segmentId}:${userId}`;

  // THE FIRST EVENT IN THE LANE, and the only place the tap itself is observable. Everything
  // after this point is asynchronous and reports from serving or the worker, so without it a
  // request that never reached serving at all — a throw inside the hand-off, a promise dropped —
  // leaves no trace that a teacher ever asked. It sits here rather than in the two callers for
  // the reason the comment above gives: two copies of one hand-off is how they drift apart.
  //
  // No renderId, model, family or tier: none of them EXISTS yet at a tap (the render row is
  // claimed inside requestLesson, and the model is resolved in the worker from the segment's
  // book). Emitting them as nulls here would put four permanently-empty fields on the highest-
  // volume event in the lane. `correlationId` is what joins this to the rows that do carry them.
  logEvent('lp612.tap.received', {
    segmentId,
    userId,
    lang: clampLanguage(lang),
    uiLang: clampLanguage(who && who.preferred_language),
    correlationId,
  });

  Promise.resolve(Lp612Serving.requestLesson({
    segmentId,
    userId,
    phone: who.phone_number,
    lang,
    uiLang: who.preferred_language,
    correlationId,
  })).catch((err) => logToFile('LP 6-12: serving threw', {
    segmentId, userId, error: err.message,
  }));
}

async function handlePakistanLpBack(flowToken, screen) {
  return observed('BACK', flowToken, screen, {}, () => openGradePickerFor(flowToken));
}

module.exports = {
  handlePakistanLpInit,
  // exported for tests:
  selectLesson,
  selectLessonPage,
  v8LessonScreen,
  isV8Grade,
  handlePakistanLpDataExchange,
  handlePakistanLpBack,
  gradeTitle,
  gradeRank,
  isOxbridgeGrade,
  CURRICULUM_TAG,
  STATIC_GRADES,
};
