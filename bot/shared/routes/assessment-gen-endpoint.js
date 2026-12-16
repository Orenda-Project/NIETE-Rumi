'use strict';
/**
 * The Assessment Generator Flow, driven from the server.
 *
 *   CLASS ──▶ COVERAGE ──┬─▶ QUESTIONS ──┬─▶ CONFIRM ──▶ (Flow closes)
 *                        └─▶ PAGES ──────┘   (via TYPES if she asks)
 *
 * CONFIRM is the terminal screen: it submits AND closes. The acknowledgement
 * arrives as a chat message rather than on a screen she has to dismiss.
 *
 * Every list she sees is built here as the screen is requested, rather than
 * published into the Flow and left to drift: the subjects offered are the books
 * we actually hold for her grade, the chapters are that book's real contents
 * page, and the question types are the ones valid for that subject. A teacher
 * cannot pick something we then have to refuse.
 *
 * State between screens lives in Redis under the flow token. Flows are
 * stateless by design — what she chose two screens ago is only knowable because
 * we wrote it down.
 */

const redis = require('../services/cache/railway-redis.service');
const supabase = require('../config/supabase');
const { logToFile } = require('../utils/logger');
const BookContent = require('../services/assessment/book-content.service');
const BookCurriculum = require('../services/book-curriculum.service');
const QuestionTypes = require('../services/assessment/question-types');
// The queue is no longer reached from here: enqueueing moved to
// assessment-request.service, which is required at its call site rather than
// at module load so this file stays loadable in a test process with no AWS
// configuration.

const SESSION_TTL_SECONDS = 15 * 60;

// One definition, shared with the services and the portal's browse service.
const { SUBJECT_LABEL: SUBJECT_TITLE } = require('../services/assessment/assessment-vocabulary');

// Which subjects a grade is actually taught. Shared, so the Flow and the
// portal cannot answer this differently. See assessment-vocabulary.
const { GRADE_BANDS, menuTitle } = require('../services/assessment/assessment-vocabulary');
const GradeGate = require('../services/assessment/grade-gate');
// The "Which test?" choice for Grades 1-5 English, Urdu and Maths (bd-zf49au.5). Off unless its switch is on.
const FlnDoor = require('../services/assessment/fln-front-door');

const COUNT_CHOICES = [10, 15, 20, 25, 30];

function sessionKey(token) { return `assessment_gen:${token || 'no-token'}`; }

async function readSession(token) {
  try {
    const s = await redis.get(sessionKey(token));
    return (s && typeof s === 'object') ? s : {};
  } catch (err) {
    logToFile('[assessment-flow] session read failed', { error: err.message });
    return {};
  }
}

async function writeSession(token, state) {
  try {
    await redis.set(sessionKey(token), state, SESSION_TTL_SECONDS);
  } catch (err) {
    logToFile('[assessment-flow] session write failed', { error: err.message });
  }
}

async function clearSession(token) {
  try { await redis.delete(sessionKey(token)); } catch { /* best effort */ }
}

// Meta requires a component's `visible` to be a boolean, not a truthy string,
// so the error TEXT and the decision to SHOW it are two fields. Deriving the
// flag here means no caller can set one and forget the other.
const screen = (id, data) => ({
  screen: id,
  data: ('error' in (data || {})) ? { ...data, has_error: Boolean(data.error) } : data,
});

/**
 * G6-12 grade gate (contract 1 §3). The settings are read only when a grade >= 6 is in play, so a
 * G1-5 teacher's Flow reads nothing more than it did before (A/grade-gate.js never looks at G1-5).
 */
async function gradeGateFor(grades) {
  if (grades.every((g) => Number(g) < 6)) return { flag: false };
  return require('../config/feature-flags').GradeGateSettings.load();
}

/**
 * The textbooks a list for her may draw from (bd-97daxo.4). `curriculum` is the TEACHER's — the
 * session carries it only when it is not ICT — so an ICT session reads `curriculum = 'ict'` exactly
 * as before, and a GB one (nbf_snc) reads NBF's books and ICT's together, each grade+subject
 * resolving to NBF's book where one is loaded (book-curriculum.service).
 */
function offeredBooks(columns, curriculum) {
  const list = BookCurriculum.curriculaFor(curriculum);
  const q = supabase.from('textbooks').select(columns);
  return list.length === 1 ? q.eq('curriculum', list[0]) : q.in('curriculum', list);
}

/**
 * Which grades we hold any book for, that this user is offered. Numeric order: a bare sort() puts 10 before 2.
 * A grade her region's book list does not cover (GB stops at 10, bd-qchgya) is not offered (bd-5jmnfj.38.42); no list
 * (ICT) keeps every grade — the portal filters the same way.
 */
async function gradesOnOffer(userId, curriculum) {
  const { data } = await offeredBooks('grade', curriculum);
  const all = [...new Set((data || []).map((r) => r.grade))].filter(Boolean).sort((a, b) => a - b);
  const gate = await gradeGateFor(all);
  const grades = GradeGate.offeredGrades(all, gate.flag, gate.kill, gate.killCells, userId);
  const TeacherBooks = require('../services/teacher-books.service');
  const shelf = userId ? await TeacherBooks.bookKeysForUser(userId) : null;
  const covered = Array.isArray(shelf) ? grades.filter((g) => TeacherBooks.gradeCovered(Number(g), shelf)) : grades;
  return covered.map((g) => ({ id: String(g), title: `Grade ${g}` }));
}

/**
 * Which subjects we hold a book for, in this grade, that this user is offered.
 * Keyed by book (bd-97daxo.4): a G1-5 subject is offered only where the ICT book the generator reads, or her own
 * loaded book (bd-6nskfq.1), is on her region's list (teacher-books); a grade her list does not cover (GB: 11-12) offers none. No list
 * offers everything, as before.
 */
async function subjectsOnOffer(grade, userId, curriculum) {
  const g = await gradeGateFor([grade]);
  const TeacherBooks = require('../services/teacher-books.service');
  const shelf = userId ? await TeacherBooks.bookKeysForUser(userId) : null; // GB 6+: no subjects (operator, 6 Nov)
  const { data } = await offeredBooks('subject', curriculum).eq('grade', Number(grade));
  // Two curricula can both hold a subject; she is offered it once. One curriculum: no change.
  const both = BookCurriculum.curriculaFor(curriculum).length > 1;
  const seen = new Set();
  const cells = (data || [])
    .map((r) => r.subject)
    .filter((s) => !both || (seen.has(s) ? false : seen.add(s)))
    .filter((s) => {
      const band = GRADE_BANDS[s];
      return !band || band.includes(Number(grade));
    })
    .filter((s) => GradeGate.cellAllowed(grade, s, g.flag, g.kill, g.killCells, userId));
  // bd-6nskfq.1 — her own loaded book (GB: gb_g5_maths + an nbf_snc textbook) is offered too.
  const offered = await Promise.all(cells.map((s) => TeacherBooks.assessmentOfferedFor(grade, s, shelf, curriculum)));
  return cells.filter((_, i) => offered[i]).map((s, _i, list) => ({ id: s, title: menuTitle(s, list) }));
}

/**
 * bd-97daxo.4 (operator, 6 Nov) — a grade her region has no books for (GB: 11-12) offers no subjects; say so in her
 * language rather than showing an empty list. '' (no message) for everyone else, exactly as before.
 */
async function notCoveredError(grade, userId, subjects) {
  if (subjects.length || !userId) return '';
  const TeacherBooks = require('../services/teacher-books.service');
  if (TeacherBooks.gradeCovered(grade, await TeacherBooks.bookKeysForUser(userId))) return '';
  return TeacherBooks.gradeNotCoveredMessage('exam', grade, await TeacherBooks.languageForUser(userId));
}

/**
 * The chapters she picked, as an array, whatever shape the session is in.
 *
 * She used to be able to pick exactly one, so a session written before the
 * CheckboxGroup carries scalar `chapterNumber`/`chapterTitle`. Those sessions
 * are still in Redis when this deploys and must keep working, so the scalar is
 * read as a list of one rather than migrated or ignored.
 */
function chaptersOf(state) {
  const nums = Array.isArray(state.chapterNumbers)
    ? state.chapterNumbers
    : (state.chapterNumber != null ? [state.chapterNumber] : []);
  const titles = Array.isArray(state.chapterTitles)
    ? state.chapterTitles
    : (state.chapterTitle != null ? [state.chapterTitle] : []);
  return nums
    .map(Number)
    .filter((n) => Number.isFinite(n))
    .map((n, i) => ({ number: n, title: titles[i] != null ? titles[i] : null }));
}

/**
 * "1-3, 5, 7, 8" from [1, 2, 3, 5, 7, 8]. A run of three or more becomes a
 * span; two neighbours stay a list, so "Chapters 2, 3" reads as it always did.
 * Needed once she can tick the whole book: twenty-four numbers in a caption is
 * a wall, "Chapters 1-24" is a sentence.
 */
function compressRuns(numbers) {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  const parts = [];
  for (let i = 0; i < sorted.length;) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j += 1;
    if (j - i >= 2) parts.push(`${sorted[i]}-${sorted[j]}`);
    else for (let k = i; k <= j; k += 1) parts.push(String(sorted[k]));
    i = j + 1;
  }
  return parts.join(', ');
}

/**
 * The chapter picker is TWO CheckboxGroups, not one (sheet request: a paper
 * covering at least half the syllabus; the old `max-selected-items: 6` is gone).
 *
 * Meta caps a single CheckboxGroup at 20 options, and the biggest ICT books
 * have 23 and 24 chapters — so with one group, chapters 21+ were never on the
 * screen at all. Chapters 1-20 go in `chapters`, 21-40 in `chapters_more`,
 * which is drawn only when the book has them. A hidden group still gets a
 * one-row placeholder: an empty data-source is not renderable, even hidden.
 */
const CHAPTER_GROUP_CAP = 20;
const NO_MORE_CHAPTERS_ID = '__none__';
const NO_MORE_CHAPTERS = Object.freeze([{ id: NO_MORE_CHAPTERS_ID, title: '-' }]);

function chapterOption(c) {
  return {
    id: String(c.chapterNumber),
    title: `${c.chapterNumber} · ${c.title}${c.pageStart ? ` (pages ${c.pageStart}-${c.pageEnd})` : ''}`,
  };
}

function coverageLists(chapters) {
  const options = (chapters || []).map(chapterOption);
  if (options.length > CHAPTER_GROUP_CAP * 2) {
    logToFile('[assessment-flow] book has more chapters than the picker holds', {
      chapters: options.length, shown: CHAPTER_GROUP_CAP * 2,
    });
  }
  const first = options.slice(0, CHAPTER_GROUP_CAP);
  const more = options.slice(CHAPTER_GROUP_CAP, CHAPTER_GROUP_CAP * 2);
  return {
    chapters: first,
    chapters_more: more.length ? more : [...NO_MORE_CHAPTERS],
    has_more_chapters: more.length > 0,
  };
}

/**
 * Every chapter she ticked, across both groups, as sorted unique numbers.
 * `chapters_more` is absent on a client still running the previously published
 * Flow, and `chapter` (scalar) on one from the single-select era; both still work.
 */
function pickedChapterNumbers(data) {
  const asList = (v) => (Array.isArray(v) ? v : (v != null ? [v] : []));
  const picked = [
    ...(data.chapters != null ? asList(data.chapters) : asList(data.chapter)),
    ...asList(data.chapters_more),
  ];
  return [...new Set(
    picked.map(Number).filter((n) => Number.isFinite(n) && n > 0),
  )].sort((a, b) => a - b);
}

function summaryOf(state) {
  // The ready FLN check is not made from a chapter, so it names itself instead of one.
  if (state.fln) return `${classLine(state)} · ${FlnDoor.label(state.subject, state.fln)}`;
  const chapters = chaptersOf(state);
  // "Chapter 2 · The Thirsty Crow" for one — unchanged, it is the common case
  // and she has read it a hundred times. "Chapters 2, 3" for several: the
  // titles are dropped there because four of them do not fit a Flow caption,
  // and a truncated title reads worse than none.
  const chapterLine = chapters.length === 1
    ? `Chapter ${chapters[0].number}${chapters[0].title ? ` · ${chapters[0].title}` : ''}`
    : (chapters.length > 1
      ? `Chapters ${compressRuns(chapters.map((c) => c.number))}`
      : null);

  return [
    state.grade ? `Grade ${state.grade}` : null,
    SUBJECT_TITLE[state.subject] || state.subject,
    chapterLine,
    (chapters.length === 0 && state.pageRanges) ? `Pages ${state.pageRanges}` : null,
  ].filter(Boolean).join(' · ');
}

/** "Grade 2 · Urdu": the class and subject alone, whatever else the session holds. */
function classLine(state) {
  return [
    state.grade ? `Grade ${state.grade}` : null,
    SUBJECT_TITLE[state.subject] || state.subject,
  ].filter(Boolean).join(' · ');
}

function testKindScreen(state, error = '') {
  return screen('TEST_KIND', { summary: classLine(state), kinds: FlnDoor.kinds(state.subject), error });
}

// ── The review journey ──────────────────────────────────────────────────────
//
// She comes back to this Flow already holding a paper, so her token names a
// PAPER rather than a half-built request: `<userId>:assessment-review:<paperId>`.
// Same Flow, same endpoint, different entry point — which is why the token, not
// a screen id, decides where INIT lands.
//
//   KEEP ──▶ PICK ──▶ one of six screens, by question shape ──▶ PICK_DONE
//
// Removing and editing are two jobs, so they are two screens. On one screen,
// unticking a question and then editing it are contradictory actions taken in
// the same breath; ordered, the second list never offers a question she already
// dropped.

// Required lazily, at call time, NOT at module scope. The revision service
// reaches R2 and so pulls in `@aws-sdk/client-s3`, which lives in bot/ — and CI
// runs the root suite before bot's deps are installed. A top-level require here
// kills every root suite that loads this endpoint for an unrelated reason.
const Selection = require('../services/assessment/assessment-selection');
const Edit = require('../services/assessment/assessment-edit');
const { isAssessmentEditingEnabled } = require('../config/feature-flags');
const revision = () => require('../services/assessment/assessment-revision.service');
const { SYNC_BUDGET } = require('../services/whatsapp-send-pacer');

const REVIEW_MARKER = ':assessment-review:';

/**
 * A NavigationList row's title, description and metadata are each capped at 20
 * characters — CLIENT-SIDE. The Flow JSON uploads and publishes clean because
 * these are data, not literals, so nothing catches an over-long value until a
 * teacher taps and the screen refuses to render. "1 mark · MCQs" fits;
 * "4 marks · Match the Column" does not, and it took the PICK screen down.
 */
const NAV_MAX = 20;

/** Fit a row field to the cap, cutting at a word boundary where one is close. */
function navFit(text, max = NAV_MAX) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  // CODE POINTS, which is what Meta counts: `.length` counts UTF-16 units, so
  // an emoji-led row was cut one character short (or, worse, mid-surrogate).
  const chars = [...t];
  if (chars.length <= max) return t;
  const cut = chars.slice(0, Math.max(0, max)).join('');
  const space = cut.lastIndexOf(' ');
  // Strip a dangling space or punctuation mark — and NOTHING else. This was
  // `[\s\W]+$`, and in JavaScript `\W` is "not [A-Za-z0-9_]", so every Urdu
  // letter matched: a cut Urdu row lost all its text and read as a bare "1".
  // The same defect as optionTitle, one function along.
  return (space > cut.length * 0.5 ? cut.slice(0, space) : cut).replace(/[\s.,;:!?—–\-·۔،]+$/u, '');
}

/**
 * What a question says on a list row.
 *
 * The MARKS lead, because they are the thing she is weighing when she decides
 * what to fix, and they are what survives the cap. The type follows only if
 * there is room left for it to be read.
 */
function navDescription(q) {
  const marks = `${q.marks} mark${q.marks === 1 ? '' : 's'}`;
  const withType = `${marks} · ${q.type || ''}`.trim();
  return withType.length <= NAV_MAX ? withType : marks;
}

/** Which screen each question shape is edited on. */
const SHAPE_SCREEN = {
  standard: 'EDIT_STANDARD',
  options: 'EDIT_OPTIONS',
  columns: 'EDIT_COLUMNS',
  words: 'EDIT_WORDS',
  passage: 'EDIT_PASSAGE',
  comprehension: 'EDIT_COMPREHENSION',
};

/** The paper id a review token names, or null for an ordinary session. */
function paperIdFromToken(flowToken) {
  const i = String(flowToken || '').indexOf(REVIEW_MARKER);
  return i === -1 ? null : String(flowToken).slice(i + REVIEW_MARKER.length) || null;
}

function totalsOf(items, selected) {
  const keep = new Set(selected);
  const kept = items.filter((q) => keep.has(q.id));
  const marks = kept.reduce((s, q) => s + (Number(q.marks) || 0), 0);
  return { count: kept.length, marks, kept };
}

/**
 * The running total she reads while ticking questions.
 *
 * When she asked for a marks budget it shows the target beside the actual — the
 * paper is generated to fit, but she can untick and re-tick her way back over
 * it, and "18 marks" alone does not tell her whether that is over or under what
 * she asked for. Without a budget the line is exactly what it always was.
 */
function summaryLine(count, marks, budget = null) {
  const head = `${count} question${count === 1 ? '' : 's'} · ${marks} marks`;
  return Number(budget) > 0 ? `${head} of ${budget}` : head;
}

/**
 * One page of the tick list.
 *
 * `selected` is the running answer for the WHOLE paper and lives in the session,
 * not in the form: the form only knows the twenty rows on screen, so trusting it
 * alone would drop every question she never scrolled to.
 */
function keepScreen({ items, selected, page, error = '', totalMarks = null }) {
  const view = Selection.pageOf(items, page);
  const keep = new Set(selected);
  const t = totalsOf(items, selected);
  return screen('KEEP', {
    summary: summaryLine(t.count, t.marks, totalMarks),
    progress: view.total > view.items.length
      ? `Questions ${view.from}-${view.to} of ${view.total}` : '',
    questions: view.items.map((q) => ({
      id: q.id,
      title: Selection.optionTitle(q),
      description: `${q.marks} mark${q.marks === 1 ? '' : 's'}${q.type ? ` · ${q.type}` : ''}`,
    })),
    selected: view.items.filter((q) => keep.has(q.id)).map((q) => q.id),
    page: String(view.index),
    has_prev: view.hasPrev,
    has_next: view.hasNext,
    error,
  });
}

/** An empty tick list that explains itself, for when there is no paper. */
function reviewError(message) {
  return screen('KEEP', {
    summary: '', progress: '', questions: [], selected: [],
    page: '0', has_prev: false, has_next: false, error: message,
  });
}

/**
 * The picker — built from what survived KEEP.
 *
 * A NavigationList must be the only component on its screen (the repo's own
 * guard enforces it), so the rebuild button lives on PICK_DONE next door rather
 * than under the list.
 */
function pickScreen({ items, selected, screenId = 'PICK', error = '', totalMarks = null }) {
  const { kept, count, marks } = totalsOf(items, selected);
  // A RadioButtonsGroup, not a NavigationList. The list has to share its screen
  // with a Footer so "Done editing" is a real button and not a row that reads
  // like a fifth question — and a NavigationList cannot share a screen with
  // anything. Radio titles also get 30 characters to the NavigationList's 20.
  return screen(screenId, {
    summary: summaryLine(count, marks, totalMarks),
    questions: kept.map((q) => ({
      id: q.id,
      title: Selection.optionTitle(q),
      description: navDescription(q),
    })),
    error,
    has_error: Boolean(error),
  });
}

function pickDoneScreen({ items, selected, error = '', totalMarks = null }) {
  const t = totalsOf(items, selected);
  const summary = summaryLine(t.count, t.marks, totalMarks);
  return screen('PICK_DONE', {
    summary,
    note: 'Nothing to fix? Just rebuild.',
    // Same rule as CONFIRM: drawn with the payload it will send back.
    extension_message_response: completionPayload('rebuilt', summary),
    error,
  });
}

/** The edit screen for one question, pre-filled with what it currently says. */
function editScreen(item, { error = '', overrides = null } = {}) {
  const shape = item.shape || Edit.shapeOf(item.question);
  const f = Edit.fieldsFor(item.question);
  const data = {
    heading: `سوال ${item.number} · Question ${item.number}`,
    subheading: `${item.type || ''} · ${item.marks} mark${item.marks === 1 ? '' : 's'}`.trim(),
    marks_hint: 'A whole number, 1 or more.',
    question: f.question,
    marks: Number(f.marks) || 1,
    error,
  };

  if (shape === 'options' || shape === 'words') {
    const label = shape === 'words' ? 'لفظ' : 'جواب';
    f.slots.forEach((v, i) => {
      data[`slot_${i}`] = v;
      data[`slot_label_${i}`] = `${label} ${i + 1}`;
      // A blank beyond the first free one is hidden: showing six empty boxes on
      // a question that has two options is noise, not affordance.
      data[`slot_show_${i}`] = i < f.slots.filter((x) => x !== '').length + 1;
    });
  } else if (shape === 'columns') {
    const filled = f.pairs.filter((p) => p.left || p.right).length;
    f.pairs.forEach((p, i) => {
      data[`left_${i}`] = p.left;
      data[`right_${i}`] = p.right;
      data[`left_label_${i}`] = `جوڑا ${i + 1} — بائیں · Pair ${i + 1} left`;
      data[`right_label_${i}`] = `جوڑا ${i + 1} — دائیں · Pair ${i + 1} right`;
      data[`pair_show_${i}`] = i < filled + 1;
    });
  } else if (shape === 'passage') {
    data.passage = f.passage;
    data.section = f.section || '';
  } else if (shape === 'comprehension') {
    data.passage = f.passage;
    data.subs = f.subs.map((sub) => ({
      id: `sub-${sub.index}`,
      'main-content': {
        title: navFit(`${String.fromCharCode(97 + sub.index)}) ${sub.text}`),
        description: sub.marks == null ? '' : navFit(`${sub.marks} marks`),
        metadata: '',
      },
      'on-click-action': {
        name: 'data_exchange',
        payload: { _action: 'open_sub', question_id: item.id, sub_index: String(sub.index) },
      },
    }));
  }

  // On a refusal her typing must survive, or she retypes the whole question.
  if (overrides) Object.assign(data, overrides);
  return screen(SHAPE_SCREEN[shape] || 'EDIT_STANDARD', data);
}

/** The sub-question screen, carrying its passage as context. */
function subScreen(item, subIndex, { error = '', overrides = null } = {}) {
  const f = Edit.fieldsFor(item.question);
  const sub = f.subs[subIndex] || { text: '', marks: null };
  const raw = (item.question.questions || [])[subIndex] || {};
  const options = Array.isArray(raw.options) ? raw.options : [];
  const data = {
    heading: `سوال ${item.number} · ${String.fromCharCode(97 + subIndex)}`,
    subheading: sub.marks == null ? '' : `${sub.marks} marks`,
    marks_hint: 'A whole number, 1 or more.',
    passage_hint: `Passage: "${String(f.passage).slice(0, 60)}…"`,
    question: sub.text,
    marks: Number(sub.marks) || 1,
    error,
  };
  const slots = [...options.map(String)];
  while (slots.length < Edit.SLOT_CAP) slots.push('');
  slots.forEach((v, i) => {
    data[`slot_${i}`] = v;
    data[`slot_label_${i}`] = `جواب ${i + 1}`;
    data[`slot_show_${i}`] = i < options.length + 1;
  });
  if (overrides) Object.assign(data, overrides);
  return screen('EDIT_SUB', data);
}

/** Collect slot_0..slot_N off a submitted form, in order. */
function slotsFrom(data, prefix = 'slot_') {
  const out = [];
  for (let i = 0; i < Edit.SLOT_CAP; i += 1) out.push(String(data[`${prefix}${i}`] ?? ''));
  return out;
}

async function loadItems(state, flowToken, userId) {
  const paperId = state.paperId || paperIdFromToken(flowToken);
  const owner = state.userId || userId;
  const { items, code } = await revision().listQuestions({ paperId, userId: owner });
  return { items, code, paperId, owner };
}

async function openReview(userId, paperId, flowToken, totalMarks = null) {
  const { items, code } = await revision().listQuestions({ paperId, userId });
  if (!items) {
    return reviewError(code === 'NOT_READY'
      ? 'That paper is still being made. I will send it here when it is done.'
      : "I couldn't find that paper. Send /assessment to make a new one.");
  }
  const selected = items.filter((q) => q.selected).map((q) => q.id);
  await writeSession(flowToken, { userId, paperId, page: 0, selected, totalMarks });
  return keepScreen({ items, selected, page: 0, totalMarks });
}

/**
 * Fold this page's ticks into the answer for the whole paper.
 *
 * Only the ids ON THIS PAGE are decided by `keep`; everything else keeps what it
 * had. Replacing the whole set would untick every question she has not scrolled
 * to — the paper would quietly shrink to one screenful.
 */
function mergePageTicks({ selected, pageIds, keep }) {
  const onPage = new Set(pageIds);
  const ticked = new Set(Array.isArray(keep) ? keep : []);
  const out = new Set((selected || []).filter((id) => !onPage.has(id)));
  for (const id of pageIds) if (ticked.has(id)) out.add(id);
  return out;
}

async function handleKeep(userId, data, flowToken) {
  const state = await readSession(flowToken);
  const { items, paperId, owner } = await loadItems(state, flowToken, userId);
  if (!items) return reviewError("I couldn't find that paper. Send /assessment to make a new one.");

  const page = Number.parseInt(data.page, 10) || 0;
  const view = Selection.pageOf(items, page);
  const selected = [...mergePageTicks({
    selected: state.selected ?? items.map((q) => q.id),
    pageIds: view.items.map((q) => q.id),
    keep: data.keep,
  })];

  const action = String(data._action || 'done');
  const save = (extra) => writeSession(flowToken, { ...state, userId: owner, paperId, ...extra });

  if (action === 'next' || action === 'prev') {
    const nextPage = action === 'next' ? view.index + 1 : view.index - 1;
    await save({ page: nextPage, selected });
    return keepScreen({ items, selected, page: nextPage });
  }

  // She can untick everything; it is a real state and it means something. Saying
  // so here keeps her one tap from a paper.
  if (selected.length === 0) {
    await save({ page: view.index, selected });
    return keepScreen({
      items, selected, page: view.index,
      error: 'Keep at least one question, then tap Next.',
    });
  }

  await save({ page: view.index, selected });

  // Editing off: ticking is the whole journey, so Next rebuilds rather than
  // handing her a picker whose every row leads to a screen she cannot open.
  if (!(await isAssessmentEditingEnabled())) {
    return rebuildAndClose({ paperId, owner, selected, flowToken });
  }
  return pickScreen({ items, selected });
}

async function handlePick(userId, data, flowToken, screenId = 'PICK') {
  const state = await readSession(flowToken);
  const { items } = await loadItems(state, flowToken, userId);
  if (!items) return reviewError("I couldn't find that paper. Send /assessment to make a new one.");
  const selected = state.selected ?? items.map((q) => q.id);

  const action = String(data._action || 'summary');

  // The "Done editing" row — she is finished with the list and wants the paper.
  if (action === 'pick_done') return pickDoneScreen({ items, selected });


  if (action === 'open') {
    // A gate, not a UI hint: a stale or hand-built client must not be able to
    // walk into a screen the deployment has switched off.
    if (!(await isAssessmentEditingEnabled())) {
      return pickDoneScreen({ items, selected });
    }
    if (!data.question_id) {
      return pickScreen({ items, selected, screenId, error: 'Tap a question first, then Edit.' });
    }
    const item = items.find((q) => q.id === data.question_id);
    if (!item) {
      return pickScreen({ items, selected, screenId, error: 'That question is no longer on the paper.' });
    }
    await writeSession(flowToken, { ...state, editing: item.id, editingSub: null });
    return editScreen(item);
  }
  return pickDoneScreen({ items, selected });
}

/**
 * Rebuild the paper from her ticks and end the Flow. Shared by two paths.
 *
 * The rebuild — and its document send — is awaited INSIDE the Flow request,
 * which Meta gives ~10 s. The send is budgeted so per-recipient pacing cannot
 * hold it for the phone's next slot: past the budget it goes out now, unpaced.
 */
async function rebuildAndClose({ paperId, owner, selected, flowToken }) {
  const result = await revision().rerender({
    paperId, userId: owner, selectedIds: selected, budget: SYNC_BUDGET.SEND_IF_LATE,
  });
  await clearSession(flowToken);

  if (result.status !== 'ready') return done('rebuild_failed', result.code || '');

  const n = result.questionCount;
  return done('rebuilt', `${n} question${n === 1 ? '' : 's'}`
    + `${result.marks ? ` · ${result.marks} marks` : ''}`);
}

async function handlePickDone(userId, data, flowToken) {
  const state = await readSession(flowToken);
  const { items, paperId, owner } = await loadItems(state, flowToken, userId);
  if (!items) return reviewError("I couldn't find that paper. Send /assessment to make a new one.");
  const selected = state.selected ?? items.map((q) => q.id);

  if (String(data._action) === 'pick') return pickScreen({ items, selected });

  if (!selected.length) {
    return pickDoneScreen({ items, selected, error: 'Keep at least one question.' });
  }

  return rebuildAndClose({ paperId, owner, selected, flowToken });
}

async function handleEditSave(userId, screenId, data, flowToken) {
  const state = await readSession(flowToken);
  const { items, paperId, owner } = await loadItems(state, flowToken, userId);
  if (!items) return reviewError("I couldn't find that paper. Send /assessment to make a new one.");
  const selected = state.selected ?? items.map((q) => q.id);

  // Checked here too, and before anything is written: the screen is only one of
  // three ways into this handler, and the other two do not pass through PICK.
  if (!(await isAssessmentEditingEnabled())) {
    return pickDoneScreen({ items, selected });
  }

  // The payload names the question wherever it can — a NavigationList row
  // carries its own id, and trusting only the session breaks when she reopens
  // the Flow or the session has rolled.
  const wantedId = data.question_id || state.editing;
  const item = items.find((q) => q.id === wantedId);
  if (!item) return pickDoneScreen({ items, selected, error: 'That question is no longer there.' });

  // A comprehension screen is a list, not a form: its only action is opening a
  // sub-question.
  if (screenId === 'EDIT_COMPREHENSION') {
    if (String(data._action) === 'open_sub') {
      const idx = Number.parseInt(data.sub_index, 10) || 0;
      await writeSession(flowToken, { ...state, editing: item.id, editingSub: idx });
      return subScreen(item, idx);
    }
    return pickDoneScreen({ items, selected });
  }

  const shape = item.shape || Edit.shapeOf(item.question);
  const edit = {};
  if (data.question !== undefined) edit.question = data.question;
  if (data.passage !== undefined) edit.passage = data.passage;
  if (data.marks !== undefined) edit.marks = data.marks;

  const isSub = screenId === 'EDIT_SUB';
  if (isSub) edit.subIndex = state.editingSub ?? 0;

  if (isSub || shape === 'options' || shape === 'words') edit.slots = slotsFrom(data);
  if (shape === 'columns') {
    edit.pairs = [];
    for (let i = 0; i < Edit.SLOT_CAP; i += 1) {
      edit.pairs.push({ left: String(data[`left_${i}`] ?? ''), right: String(data[`right_${i}`] ?? '') });
    }
  }

  const res = await revision().saveEdit({ paperId, userId: owner, questionId: item.id, edit });

  if (res.status !== 'ok') {
    // Back to the SAME screen, carrying what she typed — a refusal that clears
    // the form makes her retype the whole question to fix one field.
    const overrides = { question: data.question ?? undefined };
    if (edit.slots) edit.slots.forEach((v, i) => { overrides[`slot_${i}`] = v; });
    if (edit.pairs) {
      edit.pairs.forEach((p, i) => { overrides[`left_${i}`] = p.left; overrides[`right_${i}`] = p.right; });
    }
    return isSub
      ? subScreen(item, edit.subIndex, { error: res.message, overrides })
      : editScreen(item, { error: res.message, overrides });
  }

  const fresh = await revision().listQuestions({ paperId, userId: owner });
  const nextItems = fresh.items || items;
  if (isSub) {
    const parent = nextItems.find((q) => q.id === item.id) || item;
    await writeSession(flowToken, { ...state, editingSub: null });
    return editScreen(parent);
  }
  await writeSession(flowToken, { ...state, editing: null, editingSub: null });
  // Back to the LIST, not to the end. Editing one question and being dropped at
  // the finish makes editing a second question impossible without starting the
  // whole review again; the "Done editing" row is how she leaves.
  //
  // PICK_MORE rather than PICK because Meta refuses a BACKWARD route: 
  //   "Backward route [EDIT_STANDARD->PICK] ... is not allowed"
  // (measured against the API, 2026-09-06). PICK_MORE is the same list one step
  // further along, so the return is a forward route.
  return pickScreen({ items: nextItems, selected, screenId: 'PICK_MORE' });
}

/**
 * Finish the Flow.
 *
 * There is no closing screen. "Making your paper — about a minute, it will
 * arrive in this chat" is a sentence ABOUT the chat, so the chat is where it
 * belongs; a screen carrying it cost the teacher a tap to dismiss and told her
 * nothing she could act on.
 *
 * Meta only allows `complete` on a terminal screen, so CONFIRM and PICK_DONE
 * ARE the terminal screens — their Footer completes and the Flow closes. What
 * comes back here is the payload that rides out with the completion: the router
 * matches on `assessment_action` and sends the acknowledgement as a message.
 */
function done(action, summary) {
  // PICK_DONE, not a 'SUCCESS' screen: SUCCESS went with SUBMITTED, and naming
  // a screen the Flow does not have leaves the client with nothing to render.
  // PICK_DONE is terminal and real, so returning it here both ends the journey
  // and carries the payload the completion needs.
  return screen('PICK_DONE', {
    summary: summary || '',
    note: '',
    extension_message_response: { params: { assessment_action: action, summary: summary || '' } },
    error: '',
  });
}

/**
 * The payload a terminal screen's Footer sends back when it completes.
 *
 * This has to be supplied when the screen is DRAWN, not in the reply to its
 * submit. A Flow interpolates `${data.extension_message_response}` from the
 * data the screen already holds; by the time the endpoint answers the submit,
 * the completion has been built and sent.
 *
 * Getting that backwards shipped a Flow that closed correctly and told the
 * teacher nothing: the completion arrived carrying only the form fields, the
 * detector could not recognise it, and it fell through to the loose attendance
 * fallback — which acknowledged nothing and logged no error.
 */
function completionPayload(action, summary) {
  return { params: { assessment_action: action, summary: summary || '' } };
}

// ── Versioned editing: the ✓/✗ list ────────────────────────────────────────
//
// Behind assessment_versions_enabled (and the review Flow v8 publish, which it
// is flipped together with). The token names the VERSION she tapped Edit on.
//
//   LIST ──▶ ADD_TYPE / EDIT_* / REMOVED ──▶ LIST_MORE ──▶ … ──▶ DONE (complete)
//
// Every edit goes into a DRAFT held in the Flow session; nothing touches the
// database until "Make my paper", and then the completion INSERTS a new
// version (revision.createVersion). No Flow action here waits on a render.
//
// LIST and LIST_MORE are the same list. There are two because Meta refuses a
// backward route: after an edit the list is shown again as LIST_MORE, a
// forward step, and the edit screens are reached from it at runtime.

const { isAssessmentVersionsEnabled } = require('../config/feature-flags');
const { resolveUx, clampLanguage, UX_STRINGS } = require('../config/ux-strings');
const { shortType } = require('../services/assessment/assessment-vocabulary');
const { isRtl } = require('../services/assessment/assessment-paper.renderer');

const VERSION_KIND = 'versions';
const ADD_KINDS = ['short', 'long', 'mcq', 'fill'];
// The printed type an added question joins, for its lines and its screen.
const ADD_KIND_TYPE = { short: 'Short Questions', long: 'Long Question', mcq: 'MCQs', fill: 'Fill in the Blanks' };
const ADD_KIND_TITLE = {
  short: 'مختصر سوال · Short answer',
  long: 'طویل سوال · Long answer',
  mcq: 'کثیر انتخابی · MCQ',
  fill: 'خالی جگہ · Fill in the blank',
};

const ux = (state, key, params) => resolveUx(key, { language: state.lang, params });
const uxRaw = (state, key) => (UX_STRINGS[key] && (UX_STRINGS[key][state.lang] || UX_STRINGS[key].en)) || '';
const clone = (x) => JSON.parse(JSON.stringify(x ?? {}));

function isVersionSession(state) {
  return state && state.kind === VERSION_KIND && !!state.draft;
}

function navRow(id, title, description, payload) {
  return {
    id,
    'main-content': { title: navFit(title), description: navFit(description || ''), metadata: '' },
    'on-click-action': { name: 'data_exchange', payload },
  };
}

function marksText(state, marks) {
  return marks === 1 ? ux(state, 'assessmentRowMark1') : ux(state, 'assessmentRowMarks', { marks });
}

/**
 * A question row, in the operator's copy: "1. Amna is Happy - ✅" on the paper,
 * "–. Jojo saw ____ - ❌" taken off. The TEXT is what gets cut (at a word, as
 * navFit does); the status suffix always survives the 20-code-point cap.
 */
function questionTitle(q) {
  const prefix = `${q.removed ? '–' : q.number}. `;
  const suffix = q.removed ? ' - ❌' : ' - ✅';
  const room = NAV_MAX - [...prefix].length - [...suffix].length;
  return `${prefix}${navFit(q.text, room)}${suffix}`;
}

function questionRow(state, q, i) {
  const payload = { _action: 'open', question_id: q.id };
  if (q.removed) {
    return navRow(`q${i}`, questionTitle(q), ux(state, 'assessmentRowRemoved', { marks: q.marks }), payload);
  }
  const marks = marksText(state, q.marks);
  const withType = `${marks} · ${shortType(q.type)}`;
  return navRow(`q${i}`, questionTitle(q), [...withType].length <= NAV_MAX ? withType : marks, payload);
}

function activeTotals(tree) {
  const Renderer = require('../services/assessment/assessment-paper.renderer');
  const qs = Renderer.collectQuestions(tree);
  return { count: qs.length, marks: Renderer.totalMarks(qs) };
}

/**
 * One page of the list, in the operator's order (30 Sep): up to 16 questions,
 * "➕ Add a question", "⬅️ Previous" / "More questions ➡️" when there is a page
 * that way, and "📄 Make my paper" LAST. 20 rows at most — Meta's cap for a
 * NavigationList.
 */
function listScreen(id, state) {
  const items = Selection.indexQuestions(state.draft);
  const view = Selection.pageOf(items, state.page, Selection.LIST_PAGE_SIZE);
  state.page = view.index;
  state.listScreen = id;
  const t = activeTotals(state.draft);
  const rows = [
    ...view.items.map((q, k) => questionRow(state, q, view.from - 1 + k)),
    navRow('add', ux(state, 'assessmentRowAdd'), ux(state, 'assessmentRowAddDesc'), { _action: 'add' }),
  ];
  if (view.hasPrev) {
    const from = (view.index - 1) * Selection.LIST_PAGE_SIZE + 1;
    rows.push(navRow('prev', ux(state, 'assessmentRowPrev'),
      ux(state, 'assessmentRowPrevDesc', { from, to: from + Selection.LIST_PAGE_SIZE - 1 }),
      { _action: 'page', page: String(view.index - 1) }));
  }
  if (view.hasNext) {
    const from = view.to + 1;
    rows.push(navRow('next', ux(state, 'assessmentRowNext'),
      ux(state, 'assessmentRowNextDesc', { from, to: Math.min(from + Selection.LIST_PAGE_SIZE - 1, view.total), total: view.total }),
      { _action: 'page', page: String(view.index + 1) }));
  }
  rows.push(navRow('done', ux(state, 'assessmentRowMake'),
    ux(state, 'assessmentRowMakeDesc', { count: t.count, marks: t.marks }), { _action: 'done' }));
  return screen(id, { rows });
}

/** A list with one row that explains itself — nothing else can be shown on LIST. */
function listMessage(id, message) {
  return screen(id, { rows: [navRow('msg', message, '', { _action: 'noop' })] });
}

function pageHolding(state, questionId) {
  const i = Selection.indexQuestions(state.draft).findIndex((q) => q.id === questionId);
  return i < 0 ? state.page || 0 : Math.floor(i / Selection.LIST_PAGE_SIZE);
}

/**
 * An edit screen for the versions path: today's screen, plus the answer-key
 * entry, answer lines, the correct option and the remove box. Remembers which
 * of those were VISIBLE, because a hidden component's value must never be read
 * as a change (an MCQ's hidden answer box would otherwise clear its answer).
 */
function versionEditScreen(item, state, { mode = 'edit', error = '', overrides = null, kind = null } = {}) {
  const base = editScreen(item, { error });
  const type = item.type || (kind ? ADD_KIND_TYPE[kind] : '');
  const f = Edit.fieldsFor(item.question, {
    type, labels: { newOption: uxRaw(state, 'assessmentOptionNew'), notSet: uxRaw(state, 'assessmentOptionNotSet') },
  });
  const data = {
    ...base.data,
    answer: f.answer,
    answer_hint: ux(state, 'assessmentAnswerHint'),
    show_remove: mode === 'edit',
  };
  if (base.screen === 'EDIT_STANDARD') {
    Object.assign(data, { lines: f.lines, lines_options: f.lines_options, show_lines: f.show_lines });
  }
  if (base.screen === 'EDIT_OPTIONS') {
    Object.assign(data, {
      correct: f.correct, correct_options: f.correct_options,
      show_correct: f.show_correct, show_answer_text: f.show_answer_text,
    });
  }
  if (mode === 'add') {
    data.heading = 'نیا سوال · New question';
    data.subheading = ADD_KIND_TITLE[kind] || '';
    if (base.screen === 'EDIT_OPTIONS') {
      // Four blanks ready to type into; she needs at least two and a correct one.
      for (let i = 0; i < Edit.SLOT_CAP; i += 1) data[`slot_show_${i}`] = i < 4;
      data.correct_options = [
        ...Array.from({ length: Edit.SLOT_CAP }, (_, i) => ({ id: String(i), title: uxRaw(state, 'assessmentOptionNew').replace('{n}', String(i + 1)) })),
        { id: 'none', title: uxRaw(state, 'assessmentOptionNotSet') },
      ];
      data.correct = 'none';
    }
  }
  state.editingView = {
    screen: base.screen,
    showLines: data.show_lines === true,
    showCorrect: data.show_correct === true,
    showAnswerText: base.screen !== 'EDIT_OPTIONS' || data.show_answer_text === true,
    showRemove: data.show_remove === true,
    linesDefault: f.lines_default,
  };
  if (overrides) Object.assign(data, overrides);
  return screen(base.screen, data);
}

function versionSubScreen(item, subIndex, state, { error = '', overrides = null } = {}) {
  const base = subScreen(item, subIndex, { error });
  const sub = (item.question.questions || [])[subIndex] || {};
  const data = {
    ...base.data,
    answer: typeof sub === 'object' && sub.answer != null ? String(sub.answer) : '',
    answer_hint: ux(state, 'assessmentAnswerHint'),
  };
  state.editingView = { screen: 'EDIT_SUB', showAnswerText: true };
  if (overrides) Object.assign(data, overrides);
  return screen('EDIT_SUB', data);
}

/** The comprehension list: its sub-questions, then "remove", then "back". */
function versionComprehensionScreen(item, state) {
  const base = editScreen(item);
  const rows = [
    ...(base.data.subs || []),
    navRow('remove', ux(state, 'assessmentRowRemoveQ'), '', { _action: 'remove', question_id: item.id }),
    navRow('back', ux(state, 'assessmentRowBackToList'), '', { _action: 'back' }),
  ];
  return screen('EDIT_COMPREHENSION', { ...base.data, subs: rows });
}

function removedScreen(item, state) {
  const q = item.question || {};
  const parts = [String(q.question || q.main_question || '')];
  if (Array.isArray(q.options)) parts.push(q.options.join('\n'));
  if (Array.isArray(q.column_a)) parts.push(q.column_a.map((a, i) => `${a} — ${(q.column_b || [])[i] || ''}`).join('\n'));
  if (Array.isArray(q.words)) parts.push(q.words.join(', '));
  if (q.passage) parts.push(String(q.passage).slice(0, 300));
  const body = parts.filter(Boolean).join('\n\n');
  return screen('REMOVED', {
    heading: ux(state, 'assessmentRemovedHeading'),
    subheading: `${shortType(item.type) || ''} · ${marksText(state, item.marks)}`.replace(/^ · /, ''),
    body: [...body].length > 1000 ? `${[...body].slice(0, 999).join('')}…` : body,
  });
}

async function doneScreen(state) {
  const t = activeTotals(state.draft);
  const summary = ux(state, 'assessmentDoneSummary', { count: t.count, marks: t.marks });
  let changes = ux(state, 'assessmentDoneNoChanges');
  let dirty = false;
  const loaded = await revision().loadVersion({ paperId: state.paperId, userId: state.userId });
  if (loaded.paper) {
    const d = Selection.diffTrees(loaded.paper.exam_json, state.draft);
    const parts = [
      d.edited ? ux(state, 'assessmentDoneEdited', { n: d.edited }) : null,
      d.removed ? ux(state, 'assessmentDoneRemoved', { n: d.removed }) : null,
      d.added ? ux(state, 'assessmentDoneAdded', { n: d.added }) : null,
      d.restored ? ux(state, 'assessmentDoneRestored', { n: d.restored }) : null,
    ].filter(Boolean);
    dirty = parts.length > 0;
    if (dirty) changes = parts.join(' · ');
  }
  const canMake = t.count > 0;
  // No extension_message_response here, unlike PICK_DONE and CONFIRM: DONE is
  // reached from a NavigationList row, and from there Meta's client refuses an
  // object-valued data key ("Data Validation Error: Required
  // [key=data.extension_message_response]", measured in the preview on 30 Sep —
  // the same response renders when a Form Footer asks for it). Meta drops that
  // payload from the completion anyway; the flow token routes it.
  return screen('DONE', {
    summary,
    changes,
    note: dirty && state.version ? ux(state, 'assessmentDoneNote', { version: state.version }) : '',
    can_make: canMake,
    error: canMake ? '' : ux(state, 'assessmentDoneEmpty'),
  });
}

/** INIT on a review token with versions on: resume her draft, or open the version. */
async function openList(userId, paperId, flowToken) {
  const prior = await readSession(flowToken);
  if (isVersionSession(prior) && prior.paperId === paperId && prior.userId === userId) {
    const state = { ...prior, page: prior.page || 0, editing: null, editingSub: null, adding: null };
    const out = listScreen('LIST', state);
    await writeSession(flowToken, state);
    return out;
  }

  const res = await revision().listVersionItems({ paperId, userId });
  let lang = 'en';
  try {
    const { data } = await supabase.from('users').select('preferred_language').eq('id', userId).maybeSingle();
    lang = clampLanguage(data?.preferred_language);
  } catch { /* the floor is fine for a screen */ }
  if (!res.paper) {
    const key = res.code === 'NOT_READY' ? 'assessmentNotReady' : null;
    return listMessage('LIST', key ? resolveUx(key, { language: lang })
      : "I couldn't find that paper. Send /assessment to make a new one.");
  }
  const req = res.paper.assessment_requests || {};
  const g = String(req.grade_code || '').match(/(\d+)/);
  const state = {
    kind: VERSION_KIND,
    userId,
    paperId,
    version: res.version,
    lang,
    subject: req.subject_code || null,
    grade: g ? Number(g[1]) : null,
    rtl: isRtl(req.subject_code),
    draft: clone(res.paper.exam_json),
    nonce: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
    page: 0,
    listScreen: 'LIST',
    editing: null,
    editingSub: null,
    adding: null,
  };
  const out = listScreen('LIST', state);
  await writeSession(flowToken, state);
  return out;
}

async function handleVersionList(screenId, data, state, flowToken) {
  const action = String(data._action || '');
  const save = async (out) => { await writeSession(flowToken, state); return out; };
  state.listScreen = screenId;

  if (action === 'page') {
    state.page = Number.parseInt(data.page, 10) || 0;
    return save(listScreen(screenId, state));
  }
  if (action === 'add') {
    state.adding = null;
    return save(screen('ADD_TYPE', {
      kinds: ADD_KINDS.map((k) => ({ id: k, title: ADD_KIND_TITLE[k] })), error: '',
    }));
  }
  if (action === 'done') return save(await doneScreen(state));
  if (action === 'open') {
    const item = Selection.indexQuestions(state.draft).find((q) => q.id === data.question_id);
    if (!item) return save(listScreen(screenId, state));
    state.editing = item.id;
    state.editingSub = null;
    state.adding = null;
    if (item.removed) return save(removedScreen(item, state));
    if (Edit.shapeOf(item.question) === 'comprehension') return save(versionComprehensionScreen(item, state));
    return save(versionEditScreen(item, state, { mode: 'edit' }));
  }
  return save(listScreen(screenId, state));
}

async function handleVersionAddType(data, state, flowToken) {
  const kind = String(data.kind || '');
  if (!ADD_KINDS.includes(kind)) {
    return screen('ADD_TYPE', {
      kinds: ADD_KINDS.map((k) => ({ id: k, title: ADD_KIND_TITLE[k] })), error: ux(state, 'assessmentAddPickType'),
    });
  }
  state.adding = { kind };
  state.editing = null;
  const d = Edit.NEW_DEFAULTS[kind];
  const blank = kind === 'mcq'
    ? { question: '', options: ['', '', '', ''], marks: d.marks }
    : { question: '', marks: d.marks, lines: d.lines };
  const out = versionEditScreen({ id: null, number: null, type: ADD_KIND_TYPE[kind], marks: d.marks, question: blank },
    state, { mode: 'add', kind });
  await writeSession(flowToken, state);
  return out;
}

/** What she sent from an edit screen, reading only what the screen SHOWED. */
function versionEditFrom(screenId, data, state, shape) {
  const v = state.editingView || {};
  const edit = {};
  if (data.question !== undefined) edit.question = data.question;
  if (data.passage !== undefined) edit.passage = data.passage;
  if (data.marks !== undefined) edit.marks = data.marks;
  if (v.showAnswerText && data.answer !== undefined) edit.answer = data.answer;
  if (v.showCorrect && data.correct !== undefined) edit.correct = data.correct;
  if (v.showLines && data.lines !== undefined) {
    edit.lines = data.lines;
    edit.linesDefault = v.linesDefault;
  }
  if (v.showRemove && (data.remove === true || data.remove === 'true')) edit.remove = true;
  if (screenId === 'EDIT_SUB' || shape === 'options' || shape === 'words') edit.slots = slotsFrom(data);
  if (shape === 'columns') {
    edit.pairs = [];
    for (let i = 0; i < Edit.SLOT_CAP; i += 1) {
      edit.pairs.push({ left: String(data[`left_${i}`] ?? ''), right: String(data[`right_${i}`] ?? '') });
    }
  }
  return edit;
}

function refusalOverrides(data, edit) {
  const o = {};
  if (data.question !== undefined) o.question = data.question;
  if (data.answer !== undefined) o.answer = data.answer;
  if (data.passage !== undefined) o.passage = data.passage;
  if (edit.slots) edit.slots.forEach((val, i) => { o[`slot_${i}`] = val; });
  if (edit.pairs) edit.pairs.forEach((p, i) => { o[`left_${i}`] = p.left; o[`right_${i}`] = p.right; });
  return o;
}

async function handleVersionEdit(screenId, data, state, flowToken) {
  const save = async (out) => { await writeSession(flowToken, state); return out; };
  const items = Selection.indexQuestions(state.draft);

  // A question she is ADDING: build it, then place it. Only the session changes.
  if (state.adding && screenId !== 'EDIT_COMPREHENSION' && screenId !== 'EDIT_SUB') {
    const { kind } = state.adding;
    const shape = kind === 'mcq' ? 'options' : 'standard';
    const edit = versionEditFrom(screenId, data, state, shape);
    let q;
    try {
      q = Edit.newQuestion(kind, edit);
    } catch (err) {
      const d = Edit.NEW_DEFAULTS[kind];
      const blank = kind === 'mcq' ? { question: '', options: ['', '', '', ''], marks: d.marks } : { question: '', marks: d.marks, lines: d.lines };
      return save(versionEditScreen({ id: null, number: null, type: ADD_KIND_TYPE[kind], marks: d.marks, question: blank },
        state, { mode: 'add', kind, error: err.message, overrides: refusalOverrides(data, edit) }));
    }
    const placed = Selection.appendQuestion(state.draft, { kind, subject: state.subject, grade: state.grade }, q);
    state.draft = placed.tree;
    state.adding = null;
    state.page = pageHolding(state, placed.id);
    return save(listScreen('LIST_MORE', state));
  }

  const item = items.find((q) => q.id === (data.question_id || state.editing));
  if (!item) return save(listScreen('LIST_MORE', state));

  if (screenId === 'EDIT_COMPREHENSION') {
    const action = String(data._action || '');
    if (action === 'open_sub') {
      const idx = Number.parseInt(data.sub_index, 10) || 0;
      state.editing = item.id;
      state.editingSub = idx;
      return save(versionSubScreen(item, idx, state));
    }
    if (action === 'remove') {
      state.draft = Selection.setRemoved(state.draft, item.id, true) || state.draft;
    }
    state.page = pageHolding(state, item.id);
    return save(listScreen('LIST_MORE', state));
  }

  const shape = Edit.shapeOf(item.question);
  const edit = versionEditFrom(screenId, data, state, shape);
  if (screenId === 'EDIT_SUB') edit.subIndex = state.editingSub ?? 0;

  let updated;
  try {
    updated = Edit.applyEdit(item.question, edit);
  } catch (err) {
    const overrides = refusalOverrides(data, edit);
    return save(screenId === 'EDIT_SUB'
      ? versionSubScreen(item, edit.subIndex, state, { error: err.message, overrides })
      : versionEditScreen(item, state, { mode: 'edit', error: err.message, overrides }));
  }
  state.draft = Selection.replaceAt(state.draft, item.id, updated) || state.draft;
  state.editing = null;
  state.editingSub = null;
  state.page = pageHolding(state, item.id);
  return save(listScreen('LIST_MORE', state));
}

async function handleVersionRemoved(data, state, flowToken) {
  const item = Selection.indexQuestions(state.draft).find((q) => q.id === (data.question_id || state.editing));
  if (item && String(data._action) === 'restore') {
    state.draft = Selection.setRemoved(state.draft, item.id, false) || state.draft;
    state.page = pageHolding(state, item.id);
  }
  state.editing = null;
  const out = listScreen('LIST_MORE', state);
  await writeSession(flowToken, state);
  return out;
}

/** The versions path's data exchange, or null when this is not a versions session. */
async function handleVersionExchange(screenId, data, flowToken) {
  const state = await readSession(flowToken);
  if (!isVersionSession(state)) return null;
  logToFile('[assessment-flow] review action', {
    userId: state.userId, screen: screenId, action: data._action == null ? null : String(data._action), versions: true,
  });
  if (screenId === 'LIST' || screenId === 'LIST_MORE') return handleVersionList(screenId, data, state, flowToken);
  if (screenId === 'ADD_TYPE') return handleVersionAddType(data, state, flowToken);
  if (screenId === 'REMOVED') return handleVersionRemoved(data, state, flowToken);
  if (screenId === 'DONE') return doneScreen(state);
  if (String(screenId).startsWith('EDIT_')) return handleVersionEdit(screenId, data, state, flowToken);
  return listScreen(state.listScreen || 'LIST', state);
}

/** Back (refresh_on_back): the screen she came from, with fresh data. */
async function handleVersionBack(screenId, flowToken) {
  const state = await readSession(flowToken);
  if (!isVersionSession(state)) return null;
  if (screenId === 'EDIT_SUB') {
    const item = Selection.indexQuestions(state.draft).find((q) => q.id === state.editing);
    if (item) return versionComprehensionScreen(item, state);
  }
  if (state.adding && String(screenId).startsWith('EDIT_')) {
    return screen('ADD_TYPE', { kinds: ADD_KINDS.map((k) => ({ id: k, title: ADD_KIND_TITLE[k] })), error: '' });
  }
  state.editing = null;
  state.adding = null;
  const out = listScreen(state.listScreen || 'LIST', state);
  await writeSession(flowToken, state);
  return out;
}

/**
 * "Make my paper", AFTER the Flow closed (DONE is terminal). The draft in the
 * session becomes a new version — or, if she changed nothing, the same version
 * is sent again. `onStart(kind)` runs once the completion is known to be the
 * first of its kind, before the slow part, so the chat order is: ack → paper
 * with its Edit button → key.
 */
async function rebuildVersionFromCompletion({ flowToken, userId, user, onStart }) {
  const paperId = paperIdFromToken(flowToken);
  const state = await readSession(flowToken);
  const doneKey = `assessment_rebuilt:${flowToken}`;
  if (!isVersionSession(state) || state.paperId !== paperId) {
    // Meta retries a completion webhook; one that arrives after we finished and
    // cleared the session is a duplicate, not an expired draft.
    let finished = null;
    try { finished = await redis.get(doneKey); } catch { finished = null; }
    return finished ? { status: 'duplicate' } : { status: 'expired' };
  }
  const claimed = await redis.setNX(`assessment_rebuild:${flowToken}:${state.nonce || 'x'}`, '1', 600);
  if (!claimed) return { status: 'duplicate' };

  const owner = state.userId || userId;
  const markDone = async () => {
    try { await redis.set(doneKey, state.nonce || '1', 600); } catch { /* best effort */ }
    await clearSession(flowToken);
  };

  const parent = await revision().loadVersion({ paperId, userId: owner });
  const dirty = parent.paper
    ? Object.values(Selection.diffTrees(parent.paper.exam_json, state.draft)).some((n) => n > 0)
    : true;

  if (!dirty) {
    if (onStart) await onStart('resend');
    const r = await revision().resendVersion({ paperId, userId: owner, user });
    await markDone();
    return r.status === 'resent' ? { status: 'resent' } : { status: 'failed', code: r.code, apologised: true };
  }

  if (onStart) await onStart('build');
  const r = await revision().createVersion({ parentId: paperId, userId: owner, tree: state.draft, user });
  await markDone();
  if (r.status !== 'ready') return { status: 'failed', code: r.code, apologised: true };
  return {
    status: 'rebuilt',
    summary: `${r.questionCount} question${r.questionCount === 1 ? '' : 's'}${r.marks ? ` · ${r.marks} marks` : ''}`,
    version: r.version,
  };
}

async function handleInit(userId, flowToken) {
  // A review token means she already has a paper and wants to trim it. Checked
  // before anything else, because every screen below assumes a fresh request.
  const reviewPaperId = paperIdFromToken(flowToken);
  if (reviewPaperId && (await isAssessmentVersionsEnabled())) {
    // The ✓/✗ list: only its entry screen, LIST, is ever returned from INIT.
    return openList(userId, reviewPaperId, flowToken);
  }
  if (reviewPaperId) {
    // The budget she set when the paper was made, so the review screen can show
    // her total against her target rather than on its own.
    const prior = await readSession(flowToken);
    return openReview(userId, reviewPaperId, flowToken, prior.totalMarks ?? null);
  }

  // Her curriculum, once per Flow: written into the session only when it is not ICT, so an ICT
  // session is the object it always was (bd-97daxo.4).
  const curriculum = await BookCurriculum.curriculumForUser(userId);
  const own = curriculum !== BookCurriculum.ICT ? { curriculum } : {};
  await writeSession(flowToken, { userId, ...own });
  const grades = await gradesOnOffer(userId, curriculum);
  if (grades.length === 0) {
    // Nothing imported yet. Say so rather than showing an empty dropdown.
    return screen('CLASS', {
      grades: [], subjects: [],
      error: 'No books are loaded yet. Please try again later.',
    });
  }
  // Subjects are filled in properly once she picks a grade; the first render
  // needs a non-empty list because the component requires one.
  const subjects = await subjectsOnOffer(grades[0].id, userId, curriculum);
  return screen('CLASS', { grades, subjects, error: '' });
}

async function handleDataExchange(userId, screenId, formData, flowToken) {
  const state = await readSession(flowToken);
  state.userId = state.userId || userId;
  const data = formData || {};

  // ── The review journey ───────────────────────────────────────────────────
  // Its own path, entered by token rather than by walking the screens above.
  //
  // The action VALUE is logged, not just the payload's keys: the generic
  // endpoint line records only keys, which told us PICK arrived without a
  // question_id 834 times but not what she pressed. This is the funnel for
  // "did she edit, or did she only finish?" (bd-q3rfn).
  // Versioned editing: its own screens, and the EDIT_* screens when the
  // session was opened by the ✓/✗ list. Falls through to the old path for a
  // session the old path opened.
  if (paperIdFromToken(flowToken)
    && ['LIST', 'LIST_MORE', 'ADD_TYPE', 'REMOVED', 'DONE'].concat(Object.values(SHAPE_SCREEN), ['EDIT_SUB']).includes(screenId)) {
    const out = await handleVersionExchange(screenId, data, flowToken);
    if (out) return out;
  }
  if (screenId === 'KEEP' || screenId === 'PICK' || screenId === 'PICK_MORE') {
    logToFile('[assessment-flow] review action', {
      userId,
      screen: screenId,
      action: data._action == null ? null : String(data._action),
      hasQuestionId: !!data.question_id,
    });
  }
  if (screenId === 'KEEP') return handleKeep(userId, data, flowToken);
  // Both list screens share one handler: they render identical rows, and the
  // only reason there are two is that Meta refuses a backward route from an
  // edit screen back to PICK.
  if (screenId === 'PICK' || screenId === 'PICK_MORE') {
    return handlePick(userId, data, flowToken, screenId);
  }
  if (screenId === 'PICK_DONE') return handlePickDone(userId, data, flowToken);
  if (String(screenId).startsWith('EDIT_')) {
    return handleEditSave(userId, screenId, data, flowToken);
  }

  // ── CLASS → COVERAGE ─────────────────────────────────────────────────────
  if (screenId === 'CLASS') {
    const grade = Number(data.grade);
    const subject = String(data.subject || '');
    const subjects = await subjectsOnOffer(grade, state.userId, state.curriculum);

    // She picked a grade — the Grade Dropdown's on-select-action, not Continue.
    // Answer with THAT grade's subjects. Without this the list stays the one
    // INIT rendered for grades[0] (Grade 1), which has no Science or Social
    // Studies, so no G4/G5 teacher could ever see them (bd-g4jkt).
    if (data.trigger === 'grade_selected') {
      return screen('CLASS', { grades: await gradesOnOffer(state.userId, state.curriculum), subjects, error: await notCoveredError(grade, state.userId, subjects) });
    }

    // A stale client can submit a pair that is not on offer. Re-render rather
    // than accept it — the next screen would only fail on a missing book.
    if (!subjects.some((s) => s.id === subject)) {
      return screen('CLASS', {
        grades: await gradesOnOffer(state.userId, state.curriculum), subjects,
        error: `We don't have that subject for Grade ${grade}. Please pick another.`,
      });
    }

    Object.assign(state, {
      grade, subject,
      chapterNumbers: null, chapterTitles: null,
      chapterNumber: null, chapterTitle: null, pageRanges: null,
      fln: null,
    });
    await writeSession(flowToken, state);

    let chapters = [];
    try {
      chapters = await BookContent.listChapters({ grade, subject, curriculum: state.curriculum });
    } catch (err) {
      logToFile('[assessment-flow] chapter list failed', { grade, subject, error: err.message });
    }

    if (chapters.length === 0) {
      // No contents page for this book — page numbers are the only way in.
      return screen('PAGES', {
        summary: summaryOf(state),
        hint: 'Type the pages you want, for example 4-14.',
        error: '',
      });
    }

    // Grades 1-5 English, Urdu, Maths: a chapter test, or the ready FLN check? (bd-zf49au.5)
    if (await FlnDoor.offered({ grade, subject, curriculum: state.curriculum })) return testKindScreen(state);

    return screen('COVERAGE', {
      summary: summaryOf(state),
      has_chapters: true,
      ...coverageLists(chapters),
      error: '',
    });
  }

  // ── TEST_KIND → COVERAGE | FLN_READY ─────────────────────────────────────
  if (screenId === 'TEST_KIND') {
    const pick = FlnDoor.pick(state.subject, String(data.test_kind || ''));
    if (!pick.ok) return testKindScreen({ ...state, fln: null }, 'Please pick one.');
    // The switch can go off between two screens; then every answer is the chapter test.
    const fln = pick.fln && await FlnDoor.offered(state) ? pick.fln : null;
    state.fln = fln;
    await writeSession(flowToken, state);
    if (!fln) {
      return screen('COVERAGE', {
        summary: summaryOf(state), has_chapters: true,
        ...(await chapterOptions(state)), error: '',
      });
    }
    return screen('FLN_READY', {
      recap: FlnDoor.recap(state),
      extension_message_response: completionPayload('queued', summaryOf(state)),
      error: '',
    });
  }

  // ── COVERAGE → PAGES | QUESTIONS ─────────────────────────────────────────
  if (screenId === 'COVERAGE') {
    const wantsPages = data.use_pages === true || data.use_pages === 'true';
    if (wantsPages) {
      const book = await bookPages(state);
      return screen('PAGES', {
        summary: summaryOf(state),
        hint: book.totalPages
          ? `This book has pages 1-${book.totalPages}.`
          : 'Type the pages you want, for example 4-14.',
        error: '',
      });
    }

    // A CheckboxGroup sends an array of the ids it was drawn with — which are
    // strings, because a Flow data-source id always is. Both groups are read;
    // `data.chapter` is read too: a client mid-session on the previous,
    // single-select screen is still posting the old key.
    const chapterNumbers = pickedChapterNumbers(data);

    if (chapterNumbers.length === 0) {
      return screen('COVERAGE', {
        summary: summaryOf(state), has_chapters: true,
        ...(await chapterOptions(state)),
        error: 'Please choose at least one chapter, or tick the box to type page numbers.',
      });
    }

    const chapters = await BookContent.listChapters({ grade: state.grade, subject: state.subject, curriculum: state.curriculum });
    const chapterTitles = chapterNumbers.map((n) => {
      const chosen = chapters.find((c) => c.chapterNumber === n);
      return chosen ? chosen.title : null;
    });
    // The scalar keys are cleared, not left behind: a stale `chapterNumber`
    // from an earlier pass through this screen would outrank the array in
    // `chaptersOf` on the next read and quietly narrow her paper to one chapter.
    Object.assign(state, {
      chapterNumbers, chapterTitles, chapterNumber: null, chapterTitle: null, pageRanges: null,
    });
    await writeSession(flowToken, state);
    return questionsScreen(state);
  }

  // ── PAGES → QUESTIONS ────────────────────────────────────────────────────
  if (screenId === 'PAGES') {
    const pageRanges = String(data.page_ranges || '').trim();
    const book = await bookFacts(state);
    let pages;
    try {
      pages = BookContent.parsePageRanges(pageRanges);
    } catch (err) {
      const last = await BookContent.lastPrintedPage(book.id, book.totalPages);
      return screen('PAGES', {
        summary: summaryOf(state),
        hint: last ? `This book has pages 1-${last}.` : '',
        error: 'Try something like 4-14, or 4, 9, 12.',
      });
    }
    // total_pages counts page rows and runs short of the printed numbers; the real
    // last page is looked up only when a typed page passes it (bd-ehz254.7).
    let last = book.totalPages;
    let beyond = last ? pages.filter((p) => p > last) : [];
    if (beyond.length) {
      last = await BookContent.lastPrintedPage(book.id, last);
      beyond = pages.filter((p) => p > last);
    }
    if (beyond.length) {
      return screen('PAGES', {
        summary: summaryOf(state),
        hint: `This book has pages 1-${last}.`,
        error: `This book has pages 1-${last}. You asked for ${beyond.join(', ')}.`,
      });
    }
    Object.assign(state, {
      pageRanges, chapterNumbers: null, chapterTitles: null,
      chapterNumber: null, chapterTitle: null,
    });
    await writeSession(flowToken, state);
    return questionsScreen(state);
  }

  // ── QUESTIONS → TYPES | COUNTS (| CONFIRM for an old client) ────────────
  if (screenId === 'QUESTIONS') {
    const contentSource = String(data.content_source || 'unseen');
    const needsTypes = contentSource === 'unseen' || contentSource === 'both';

    // Which Flow is the device on? The previous published QUESTIONS screen always
    // posts `question_count` (its Footer interpolates the box, empty or not); the
    // current one has no such box and never sends the key. The code ships BEFORE
    // the new Flow JSON — Meta will not publish a Flow whose endpoint does not
    // answer — so for that window every device is on the old screens, and routing
    // one to COUNTS, a screen its Flow does not contain, kills it on the device.
    // An old client keeps the old journey, whole.
    const legacyCounts = Object.prototype.hasOwnProperty.call(data, 'question_count');

    let questionCount = null;
    if (legacyCounts) {
      // A Flow TextInput enforces no bounds at all, so this is the only thing
      // standing between "999" and a request for 999 questions. Refused on the
      // screen rather than clamped: quietly turning 40 into 25 gives her a
      // paper she never asked for and never says so.
      const parsed = QuestionTypes.parseQuestionCount(data.question_count);
      if (!parsed.ok) {
        Object.assign(state, { contentSource });
        await writeSession(flowToken, state);
        return questionsScreen(state, parsed.message);
      }
      questionCount = parsed.count;
    }

    // The marks budget beside it. Optional, so a blank box is an answer ("no
    // budget") and not a refusal — but a number she DID type is held to its
    // range and bounced back the same way the count is, rather than clamped.
    const budget = QuestionTypes.parseTotalMarks(data.total_marks);
    if (!budget.ok) {
      Object.assign(state, { contentSource });
      await writeSession(flowToken, state);
      return questionsScreen(state, budget.message);
    }

    Object.assign(state, {
      contentSource,
      questionCount,
      totalMarks: budget.marks,
      legacyCounts,
      // A second pass through this screen must not leave the previous pass's
      // picks behind: she may have changed the category, and the types that
      // were valid for the old one are not necessarily valid for the new.
      pickedTypes: null,
      questionTypes: null,
      seenCount: null,
      seenCounted: null,
      // bd-e5n2jf: the current QUESTIONS Footer posts a static `seen_types: true`.
      // With it, Seen gets the same type + count boxes as Unseen (Mubashar Zia,
      // 20 Nov); a device still on the published Flow never sends it and keeps
      // the single SEEN_COUNT box, a screen its Flow has.
      seenTypesFlow: !legacyCounts && (data.seen_types === true || data.seen_types === 'true'),
      phase: null,
      seenPicked: null,
      seenTypes: null,
    });
    if (state.seenTypesFlow && contentSource !== 'unseen') state.phase = 'seen';
    await writeSession(flowToken, state);

    // The CATEGORY decides whether she picks types, not an opt-in she has to find.
    // `seen` lifts its questions out of the book, so each already IS a type and
    // planCounts() discards any choice; `unseen` and `both` have new questions to
    // write and nothing to inherit a type from, so the choice is a step.
    // An old published Flow keeps its old journey whole (see legacyCounts above).
    if (legacyCounts) return needsTypes ? typesScreen(state) : confirmScreen(state);

    // Current Flow, in the teacher's own words:
    //   Seen   → how many Seen questions, then the recap
    //   Unseen → which types, then how many of each
    //   Both   → how many Seen FIRST, on its own screen, then the Unseen types
    //            and their counts. Kept apart on purpose — "I would rather it be
    //            clear" — so the two numbers are never mistaken for each other.
    if (contentSource === 'unseen' || inSeen(state)) return typesScreen(state);
    return seenCountScreen(state);
  }

  // ── SEEN_COUNT → CONFIRM (Seen) | TYPES (Both) ───────────────────────────
  if (screenId === 'SEEN_COUNT') {
    const both = state.contentSource === 'both';
    const parsed = QuestionTypes.parseQuestionCount(data.seen_count);
    if (!parsed.ok) {
      refused('SEEN_COUNT', state, parsed.message, { value: data.seen_count });
      return seenCountScreen(state, parsed.message);
    }
    // On Both, Seen may not take the whole paper — the Unseen part needs at
    // least one question, and the ceiling counts the two together.
    if (both && parsed.count >= QuestionTypes.MAX_QUESTIONS) {
      const message = `Leave room for Unseen questions — Seen can be up to ${QuestionTypes.MAX_QUESTIONS - 1}.`;
      refused('SEEN_COUNT', state, message, { value: data.seen_count });
      return seenCountScreen(state, message);
    }
    if (both) {
      Object.assign(state, { seenCount: parsed.count, seenCounted: null });
      await writeSession(flowToken, state);
      return typesScreen(state);
    }
    Object.assign(state, { questionCount: parsed.count, questionTypes: null, seenCount: null, seenCounted: null });
    await writeSession(flowToken, state);
    return confirmScreen(state);
  }

  // bd-e5n2jf: Seen has its own screens, because Meta's routing model must be
  // acyclic and Both cannot loop COUNTS → TYPES. They run the TYPES/COUNTS
  // handlers in the Seen phase; the plain screens on Both are the Unseen pass.
  if (screenId === 'SEEN_TYPES' || screenId === 'SEEN_COUNTS') {
    if (state.seenTypesFlow) state.phase = 'seen';
    screenId = screenId.slice('SEEN_'.length);
  } else if ((screenId === 'TYPES' || screenId === 'COUNTS') && inSeen(state) && state.contentSource === 'both') {
    state.phase = 'unseen';
  }

  // ── TYPES → COUNTS ───────────────────────────────────────────────────────
  // The types she ticked no longer go straight to the recap. She names how many
  // of each next, which is the whole point of picking them separately: a total
  // divided evenly over her picks was our arithmetic, not her paper.
  if (screenId === 'TYPES') {
    const seenPhase = inSeen(state);
    const kind = seenPhase ? 'Seen' : 'Unseen';
    const offered = typesOffered(state).map((t) => t.id);
    // Order is HERS — the COUNTS boxes are labelled in the order she ticked, so
    // the list she reads there matches the list she just left. Ids are filtered
    // against what this subject actually offers: a stale or hand-made payload
    // must not create a box for a type the prompts have never heard of.
    const picked = (Array.isArray(data.question_types) ? data.question_types : [])
      .map((id) => String(id))
      .filter((id, i, all) => offered.includes(id) && all.indexOf(id) === i);

    if (picked.length === 0) {
      const message = `Please choose at least one type of ${kind} question.`;
      refused('TYPES', state, message, { picked: 0 });
      return typesScreen(state, message);
    }
    // The count boxes are a fixed bank, so more picks than boxes would silently
    // drop the tail of her selection. Say so instead.
    if (picked.length > QuestionTypes.MAX_TYPE_SLOTS) {
      const message = `Please choose up to ${QuestionTypes.MAX_TYPE_SLOTS} types of ${kind} question.`;
      refused('TYPES', state, message, { picked: picked.length });
      return typesScreen(state, message);
    }

    if (seenPhase) {
      // The Seen boxes follow the list's order: she reads them against the book's
      // own exercise headings, which the list mirrors.
      state.seenPicked = offered.filter((id) => picked.includes(id));
      await writeSession(flowToken, state);
      return countsScreen(state);
    }
    state.pickedTypes = picked;
    await writeSession(flowToken, state);
    // An old published Flow has no COUNTS screen: routing there kills it on the
    // device. That client offered her a total, not per-type boxes, so it keeps the
    // old journey — straight to the recap, the total spread by submit().
    if (state.legacyCounts) return confirmScreen(state);
    return countsScreen(state);
  }

  // ── COUNTS → CONFIRM ─────────────────────────────────────────────────────
  // One number per type she picked. The paper's size is their sum, so
  // `questionCount` stops being something she types and becomes something we
  // derive — which is what makes the counts below survive planCounts().
  if (screenId === 'COUNTS') {
    if (inSeen(state)) return seenCountsDone(state, data, flowToken);
    const picked = Array.isArray(state.pickedTypes) ? state.pickedTypes : [];
    if (picked.length === 0) return typesScreen(state);

    const seen = state.contentSource === 'both' ? (Number(state.seenCount) || 0) : 0;
    // AG row 12: Seen picked by type counts each group as one, like Unseen; a single Seen number counts one each.
    const seenLimit = seen && state.seenCounted != null ? { counted: Number(state.seenCounted) || 0, items: seen } : seen;
    const parsed = QuestionTypes.parsePerTypeCounts(picked, data, state.subject, state.grade, seenLimit);
    if (!parsed.ok) {
      refused('COUNTS', state, parsed.message, { slot: parsed.slot || null, seen });
      return countsScreen(state, parsed.message, parsed.slot);
    }

    // The paper is Seen + Unseen. Her Unseen counts are stored exactly as typed.
    Object.assign(state, { questionTypes: parsed.types, questionCount: parsed.total + seen });
    await writeSession(flowToken, state);
    return confirmScreen(state);
  }

  // ── CONFIRM → queue the job, then close the Flow ─────────────────────────
  if (screenId === 'CONFIRM') {
    Object.assign(state, {
      outputFormat: String(data.output_format || 'pdf'),
      answerLines: data.answer_lines !== false && data.answer_lines !== 'false',
      compact: data.save_paper === true || data.save_paper === 'true',
      pages: await pagesChoice(data.page_limit),
    });

    try {
      await submit(state);
    } catch (err) {
      logToFile('[assessment-flow] submit failed', { error: err.message, userId: state.userId });
      // The terminal screen is shared, so every line of it has to change on the
      // failure path. Leaving the heading and caption saying a paper is coming
      // is worse than the failure: she waits for something nobody is making.
      return done('queue_failed');
    }

    await clearSession(flowToken);
    return done('queued', summaryOf(state));
  }

  logToFile('[assessment-flow] unknown screen', { screenId });
  return screen('CLASS', { grades: await gradesOnOffer(state.userId, state.curriculum), subjects: [], error: '' });
}

/**
 * Submit the request AFTER the Flow has closed.
 *
 * CONFIRM is a terminal screen now, and a Footer can either `data_exchange`
 * (the endpoint runs, but a screen has to come back) or `complete` (the Flow
 * closes, but the endpoint never runs). It cannot do both on one tap. So making
 * CONFIRM terminal took the submit out of the journey with it: the branch that
 * writes the request row and queues the job stopped being reachable, and the
 * teacher got an acknowledgement for a paper nobody was making.
 *
 * The work moves here, to the completion. Everything needed survives the close:
 * the session is in Redis under the flow token for fifteen minutes, and
 * CONFIRM's own three fields arrive in the completion payload — they have to,
 * because CONFIRM never reached the endpoint to store them.
 */
/**
 * Rebuild her paper AFTER the review Flow has closed.
 *
 * The same trap as submitFromCompletion, one screen along: PICK_DONE is
 * terminal, so its Footer CLOSES the Flow instead of calling the endpoint.
 * `rebuildAndClose()` below is therefore unreachable from the live path, and
 * without this the teacher is told "Making your paper again — a few seconds"
 * by a step that never starts. She waits, and nothing arrives.
 *
 * Fixed once already for the NEW-paper path and not carried across
 * to the rebuild; the shapes are identical because the cause is.
 *
 * Everything needed survives the close: the ticks are in the Redis session
 * under the flow token, and the paper id is in the token itself.
 */
async function rebuildFromCompletion({ flowToken, userId, user = null, onStart = null }) {
  const paperId = paperIdFromToken(flowToken);
  if (!paperId) return { status: 'failed', code: 'NO_PAPER' };

  if (await isAssessmentVersionsEnabled()) {
    return rebuildVersionFromCompletion({ flowToken, userId, user, onStart });
  }

  const state = (await readSession(flowToken)) || {};
  const owner = state.userId || userId;
  if (!owner) return { status: 'failed', code: 'NO_OWNER' };

  // No stored ticks means she changed nothing — rebuild the paper whole rather
  // than treating "untouched" as "keep nothing".
  let selected = state.selected;
  if (selected == null) {
    const { items } = await revision().listQuestions({ paperId, userId: owner });
    selected = (items || []).map((q) => q.id);
  }

  let result;
  try {
    result = await revision().rerender({ paperId, userId: owner, selectedIds: selected });
  } catch (err) {
    logToFile('[assessment] rebuild from completion threw', { paperId, error: err?.message });
    return { status: 'failed', code: 'REBUILD_THREW' };
  }
  await clearSession(flowToken);

  if (result.status !== 'ready') return { status: 'failed', code: result.code || 'REBUILD_FAILED' };

  const n = result.questionCount;
  return {
    status: 'rebuilt',
    summary: `${n} question${n === 1 ? '' : 's'}${result.marks ? ` · ${result.marks} marks` : ''}`,
  };
}

// `answerKey` is no longer read: every paper gets a key and she is not asked. A
// stale client that still posts one is ignored rather than obeyed.
async function submitFromCompletion({ flowToken, userId, outputFormat, answerLines, savePaper, pageLimit }) {
  const state = await readSession(flowToken);

  // A session that has expired or was never written cannot be completed into a
  // half-request: `submit()` would insert a row with no grade and no book, and
  // the worker would fail on it later, far from the cause.
  if (!state || !state.grade || !state.subject) {
    logToFile('[assessment-flow] completion with no usable session', {
      userId, hasState: !!state && Object.keys(state).length > 0,
    });
    return { status: 'failed', code: 'NO_SESSION' };
  }

  // The GATE, distinct from hiding the option: a stale client still carries the
  // old screen and will post output_format=docx happily.
  const { resolveFormat } = require('../services/assessment/assessment-format');
  Object.assign(state, {
    userId: state.userId || userId,
    outputFormat: await resolveFormat(outputFormat),
    answerLines: answerLines !== false && answerLines !== 'false',
    compact: savePaper === true || savePaper === 'true',
    pages: await pagesChoice(pageLimit),
  });

  try {
    await submit(state);
  } catch (err) {
    logToFile('[assessment-flow] submit failed', { error: err.message, userId: state.userId });
    return { status: 'failed', code: err.code === GRADE_NOT_OFFERED ? GRADE_NOT_OFFERED : 'SUBMIT_FAILED' };
  }

  // Cleared so a replayed or duplicated completion cannot queue a second job
  // for the same request.
  await clearSession(flowToken);
  return { status: 'queued', summary: summaryOf(state) };
}

async function chapterOptions(state) {
  try {
    const chapters = await BookContent.listChapters({ grade: state.grade, subject: state.subject, curriculum: state.curriculum });
    return coverageLists(chapters);
  } catch { return coverageLists([]); }
}

async function bookFacts(state) {
  const curriculum = await BookCurriculum.textbookCurriculum(state.curriculum, state.grade, state.subject);
  const { data } = await supabase
    .from('textbooks').select('id, total_pages')
    .eq('curriculum', curriculum).eq('grade', Number(state.grade)).eq('subject', state.subject)
    .maybeSingle();
  return { id: data?.id || null, totalPages: data?.total_pages || null };
}

/** bookFacts with the last PRINTED page, not total_pages (a page-row count that runs short; bd-ehz254.7). */
async function bookPages(state) {
  const book = await bookFacts(state);
  return { ...book, totalPages: await BookContent.lastPrintedPage(book.id, book.totalPages) };
}

function questionsScreen(state, error = '') {
  return screen('QUESTIONS', {
    summary: summaryOf(state),
    count_hint: `Between 1 and ${QuestionTypes.MAX_QUESTIONS}.`,
    marks_hint: `Optional — up to ${QuestionTypes.MAX_TOTAL_MARKS}. Leave blank for no limit.`,
    error,
  });
}

/** The types this subject and grade support, as she sees them. */
function typesScreen(state, error = '') {
  // The limit rides the caption, so she reads it before she ticks, not after a
  // bounce. English and Urdu offer 18 types for 8 count boxes (bd-5jmnfj.4.18).
  const kind = inSeen(state) ? 'Seen' : 'Unseen';
  return screen(inSeen(state) ? 'SEEN_TYPES' : 'TYPES', {
    heading: `${kind} questions: which types?`,
    types_label: `${kind} question types`,
    summary: `${summaryOf(state)} · Pick up to ${QuestionTypes.MAX_TYPE_SLOTS}`,
    types: typesOffered(state).map((t) => ({ id: t.id, title: t.id })),
    error,
  });
}

/** bd-e5n2jf: on the new Flow, Seen and Both ask the Seen types first. */
function inSeen(state) {
  return Boolean(state.seenTypesFlow) && state.phase === 'seen';
}

/** The type list. Seen leaves out board-paper sections: those are not book exercises. */
function typesOffered(state) {
  const all = QuestionTypes.forSubject(state.subject, state.grade);
  return inSeen(state) ? all.filter((t) => t.category !== 'board') : all;
}

/**
 * COUNTS on the Seen pass. Seen only: her Seen counts ARE the paper. Both: they
 * become the Seen number, and the Unseen types come next.
 */
async function seenCountsDone(state, data, flowToken) {
  const picked = Array.isArray(state.seenPicked) ? state.seenPicked : [];
  if (picked.length === 0) return typesScreen(state);
  const parsed = QuestionTypes.parsePerTypeCounts(picked, data, state.subject, state.grade, 0);
  if (!parsed.ok) {
    refused('COUNTS', state, parsed.message, { slot: parsed.slot || null, phase: 'seen' });
    return countsScreen(state, parsed.message, parsed.slot);
  }
  const seenTypes = parsed.types.map((t) => ({ id: t.id, count: t.count, category: t.category }));
  if (state.contentSource === 'both') {
    if (parsed.counted >= QuestionTypes.MAX_QUESTIONS) {
      const message = `Leave room for Unseen questions — Seen can be up to ${QuestionTypes.MAX_QUESTIONS - 1}.`;
      refused('COUNTS', state, message, { phase: 'seen', total: parsed.total });
      return countsScreen(state, message);
    }
    Object.assign(state, {
      seenTypes, seenCount: parsed.total, seenCounted: parsed.counted, phase: 'unseen', pickedTypes: null, questionTypes: null,
    });
    await writeSession(flowToken, state);
    return typesScreen(state);
  }
  Object.assign(state, { seenTypes, questionCount: parsed.total, seenCount: null, seenCounted: null, questionTypes: null });
  await writeSession(flowToken, state);
  return confirmScreen(state);
}

/**
 * One count box per type she picked, in the order she picked them.
 *
 * A Flow has no in-screen reactivity, so "a box per pick" is a fixed bank of
 * slots whose label and visibility are data-bound and resolved here. A slot
 * past her pick count is hidden AND blanked: a hidden field that keeps a label
 * from an earlier pass will show it the moment she goes back and picks more.
 */
function countsScreen(state, error = '', errorSlot = null) {
  const seenPhase = inSeen(state);
  const picked = ((seenPhase ? state.seenPicked : state.pickedTypes) || []).slice(0, QuestionTypes.MAX_TYPE_SLOTS);
  const seen = !seenPhase && state.contentSource === 'both' ? (Number(state.seenCount) || 0) : 0;
  const data = {
    heading: `${seenPhase ? 'Seen' : 'Unseen'} questions: how many of each?`,
    summary: summaryOf(state),
    hint: seen
      ? `You asked for ${seen} Seen. Seen + Unseen can be up to ${QuestionTypes.MAX_QUESTIONS}.`
      : `Up to ${QuestionTypes.MAX_QUESTIONS} questions in total.`,
    error,
  };
  for (let i = 1; i <= QuestionTypes.MAX_TYPE_SLOTS; i += 1) {
    const id = picked[i - 1];
    data[`show_${i}`] = Boolean(id);
    // The box's own label IS the type, so she reads "MCQs", "Match the Column".
    // A TextInput label is clipped by the device past 20 code points — "How many
    // Match the Column?" arrived as "How many Match the C" — so the label is fitted
    // and the full name is always spelled out in the helper line under the box.
    data[`label_${i}`] = id ? fitLabel(id) : '';
    data[`help_${i}`] = id ? `How many ${id}?` : '';
  }
  // Red under THIS box when the refusal is about it, via the Form's
  // `error-messages` map (box name → message). A refusal about the whole paper
  // (Seen + Unseen over the ceiling) belongs to no single box and shows only in
  // the line above Continue. (A TextInput-level `error-message` is rejected by
  // Meta in this Flow version.)
  data.error_messages = (errorSlot && picked[errorSlot - 1]) ? { [`count_${errorSlot}`]: error } : {};
  return screen(seenPhase ? 'SEEN_COUNTS' : 'COUNTS', data);
}

/** The Seen number: one box. On Both it comes first, before the Unseen types. */
function seenCountScreen(state, error = '') {
  const both = state.contentSource === 'both';
  return screen('SEEN_COUNT', {
    summary: summaryOf(state),
    hint: both
      ? `Unseen questions come next. Up to ${QuestionTypes.MAX_QUESTIONS} in total.`
      : `Between 1 and ${QuestionTypes.MAX_QUESTIONS}.`,
    error,
    // The screen has one box, so every refusal on it is about that box.
    error_messages: error ? { seen_count: error } : {},
  });
}

/**
 * Record a refusal with the exact words we sent back. On 23 Sep a teacher hit
 * the ceiling, saw nothing change and tapped Continue twice — and the logs held
 * only the screen name, so what she was (or was not) shown could not be
 * answered from them. Info level: a refusal is the Flow working, not a failure.
 */
function refused(screenId, state, message, extra = {}) {
  logToFile('[assessment-flow] input refused', {
    screen: screenId,
    userId: state.userId,
    contentSource: state.contentSource,
    message,
    ...extra,
  });
}

const LABEL_MAX = 20;
/** Fit a TextInput label to the device's 20-code-point cap, at a word boundary if close. */
function fitLabel(text) {
  const chars = [...String(text || '').replace(/\s+/g, ' ').trim()];
  if (chars.length <= LABEL_MAX) return chars.join('');
  const cut = chars.slice(0, LABEL_MAX - 1).join('');
  const space = cut.lastIndexOf(' ');
  return `${(space >= 10 ? cut.slice(0, space) : cut).trim()}…`;
}

// bd-nr8mrm.7 — FEAT-209: the page count she may set on CONFIRM, as in the portal. A whole 1–5
// while assessment_page_fit is on, else null: a stale client cannot switch fitting on.
const PAGE_CHOICES = Object.freeze([
  { id: 'none', title: 'No limit' },
  { id: '1', title: '1 page' },
  ...['2', '3', '4', '5'].map((n) => ({ id: n, title: `${n} pages` })),
]);
async function pageFitOn() {
  const { isFlagEnabled } = require('../config/feature-flags');
  return typeof isFlagEnabled === 'function' ? isFlagEnabled('assessment_page_fit') : false;
}
async function pagesChoice(value) {
  const target = require('../services/assessment/page-fit').pageTarget(value);
  return target !== null && await pageFitOn() ? target : null;
}

async function confirmScreen(state) {
  const source = {
    seen: 'Seen (from the book)',
    unseen: 'Unseen (outside the book)',
    both: 'Seen and Unseen',
  }[state.contentSource] || 'Unseen (outside the book)';
  // Server-driven so the docx flag can hide Word without republishing the Flow.
  const { formatsOnOffer } = require('../services/assessment/assessment-format');

  // The breakdown is the last chance to catch a slip before the paper is made,
  // and it is the number she typed rather than a total she has to trust us to
  // have split her way. On the seen path there is no breakdown to show — the
  // book decides the types — so it stays the single total it has always been.
  const breakdown = (state.questionTypes || []).map((t) => `${t.count} ${t.id}`).join(', ');
  const seen = Number(state.seenCount) || 0;
  const seenDesc = (state.seenTypes || []).map((t) => `${t.count} ${t.id}`).join(', ');
  let size;
  if (state.contentSource === 'both' && seen && breakdown) {
    size = `Seen: ${seenDesc || seen} · Unseen: ${breakdown} · ${state.questionCount} in total`;
  } else if (state.contentSource === 'seen' && seenDesc) {
    size = `${seenDesc} · ${state.questionCount} in total`;
  } else if (breakdown) {
    size = `${breakdown} · ${state.questionCount} in total`;
  } else {
    size = `${state.questionCount} questions`;
  }

  return screen('CONFIRM', {
    recap: [summaryOf(state), `${source} · ${size}`].join('\n'),
    formats: await formatsOnOffer(),
    page_choices: PAGE_CHOICES,
    show_pages: await pageFitOn(),
    // Supplied HERE, on the render — the Footer can only send back data the
    // screen was drawn with.
    extension_message_response: completionPayload('queued', summaryOf(state)),
    error: '',
  });
}

/**
 * Write the request down, then queue the work. In that order: the row is what
 * the worker is handed and what the watchdog looks for, so a queued job that
 * refers to nothing is worse than a row with no job.
 */
/**
 * The pages a chapter covers, or null when the contents page never said.
 * Best-effort: a request whose coverage cannot be named is still a request,
 * and the generator works from the chapter number regardless.
 */
async function chapterPageRange(state) {
  const picked = chaptersOf(state);
  if (picked.length === 0) return null;
  try {
    const chapters = await BookContent.listChapters({
      grade: state.grade, subject: state.subject, curriculum: state.curriculum,
    });
    // One range per chapter, in page order, joined the way parsePageRanges
    // already reads: "15-27, 40-52". A chapter the contents
    // page never paginated contributes nothing rather than sinking the rest —
    // the same best-effort rule as before, now applied per chapter.
    //
    // Neighbouring chapters are merged into one span ("15-27" + "28-40" ->
    // "15-40"): with the whole book on offer, twenty-four ranges would
    // otherwise be printed on the paper's header after "Pages".
    const spans = picked
      .map((p) => chapters.find((x) => x.chapterNumber === p.number))
      .filter((c) => c && c.pageStart != null && c.pageEnd != null)
      .map((c) => [Number(c.pageStart), Number(c.pageEnd)])
      .sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const [lo, hi] of spans) {
      const last = merged[merged.length - 1];
      if (last && lo <= last[1] + 1) last[1] = Math.max(last[1], hi);
      else merged.push([lo, hi]);
    }
    return merged.length ? merged.map(([lo, hi]) => `${lo}-${hi}`).join(', ') : null;
  } catch (err) {
    logToFile('[assessment-flow] could not resolve chapter pages', {
      grade: state.grade, subject: state.subject,
      chapters: picked.map((p) => p.number), error: err.message,
    });
    return null;
  }
}

const GRADE_NOT_OFFERED = 'NOT_ELIGIBLE'; // lifecycle vocabulary: a deliberate policy

async function submit(state) {
  // The grade gate, in the ONE place both CONFIRM and submitFromCompletion pass through: a stale or
  // forged session for a hidden grade queues nothing (contract 1 §3 E3b, E3c). Thrown, so each
  // caller's existing failure path answers (CONFIRM: queue_failed screen; completion: failed).
  const g = await gradeGateFor([state.grade]);
  if (!GradeGate.cellAllowed(state.grade, state.subject, g.flag, g.kill, g.killCells, state.userId)) {
    logToFile('[assessment-flow] grade gate refused', { userId: state.userId, grade: state.grade, subject: state.subject });
    throw Object.assign(new Error('grade not offered'), { code: GRADE_NOT_OFFERED });
  }
  // The ready FLN check: name the book's first chapter (the worker loads a book before anything
  // else) and say which of the two sets is next.
  const flnScope = state.fln ? await FlnDoor.prepareSubmit(state, { listChapters: BookContent.listChapters, redis }) : null;
  const book = await bookFacts(state);
  const chapters = chaptersOf(state);

  // She chose chapters, not pages — but the row should still say which pages
  // it covers, so a request is readable later without re-reading the contents
  // page (which can change under a re-import).
  const pageRanges = state.pageRanges
    || (chapters.length ? await chapterPageRange(state) : null);

  // `assessment_requests.chapter_number` is an INTEGER and stays one: a single
  // chapter still names itself there, which is what every existing reader
  // (the browse service, the revision service, the orchestrator's job) expects.
  //
  // For SEVERAL chapters there is no scalar that is honest. Storing the first
  // would be actively wrong — the orchestrator branches on `chapterNumber !=
  // null` and would call loadChapterContent() for that one chapter, silently
  // dropping the rest of her paper. So multi-chapter coverage is carried by
  // `page_ranges`, the column that already exists for "which pages", already
  // holds a comma-joined list, and already routes to loadPageRangeContent().
  // No migration: a chapter IS its pages, and the CHECK constraint
  // (chapter_number IS NOT NULL OR page_ranges IS NOT NULL) is satisfied.
  const single = chapters.length === 1 ? chapters[0].number : null;

  // Her numbers, untouched. `state.questionTypes` is what COUNTS wrote down —
  // one count per type, as she typed them — and re-spreading a total over those
  // ids here is exactly the behaviour this screen exists to remove.
  //
  // The two fallbacks below are for the paths that never reach COUNTS: a `seen`
  // paper (no types to count, so the default mix sizes it) and a session that
  // predates this change but is still inside its fifteen minutes.
  const types = (state.questionTypes && state.questionTypes.length)
    ? state.questionTypes
    : ((state.pickedTypes && state.pickedTypes.length)
      ? QuestionTypes.withCounts(state.pickedTypes, state.questionCount, state.subject, state.grade)
      : QuestionTypes.defaultMix(state.subject, state.grade, state.questionCount));

  // The row and the job are built in ONE place now, because they
  // have to agree with each other on eleven fields and the portal needs the
  // same envelope. This function keeps the Flow-shaped work — resolving the
  // book, turning a chapter into pages, spreading counts across types — and
  // hands the result over.
  const AssessmentRequest = require('../services/assessment/assessment-request.service');

  await AssessmentRequest.createAndQueue({
    userId: state.userId,
    surface: 'whatsapp',
    grade: state.grade,
    subject: state.subject,
    textbookId: book.id,
    // Her curriculum, so the worker reads the same book's pages (absent on an ICT session).
    curriculum: state.curriculum,
    chapterNumber: single,
    // Carried so the worker and the logs can say what she actually picked,
    // even though the content is loaded from the unioned page ranges.
    chapterNumbers: chapters.length ? chapters.map((c) => c.number) : null,
    pageRanges,
    contentSource: state.contentSource || 'unseen',
    questionCount: state.questionCount || 20,
    seenCount: state.contentSource === 'both' ? (Number(state.seenCount) || null) : null,
    totalMarks: state.totalMarks ?? null,
    ...(state.pages ? { pages: state.pages } : {}),
    questionTypes: types,
    // Her per-type Seen counts (bd-e5n2jf); absent on the old single-box path.
    ...(state.seenTypes && state.seenTypes.length ? { seenTypes: state.seenTypes } : {}),
    // Always: the answer key stopped being her choice (bd-bfnsk).
    includeAnswerKey: true,
    answerLines: state.answerLines !== false,
    compact: state.compact === true,
    outputFormat: state.outputFormat || 'pdf',
    ...(flnScope ? { scope: flnScope } : {}),
  });
  if (flnScope) await FlnDoor.rememberRound(state, flnScope, redis);
}

async function handleBack(userId, screenId, flowToken) {
  if (paperIdFromToken(flowToken)) {
    const out = await handleVersionBack(screenId, flowToken);
    if (out) return out;
  }
  const state = await readSession(flowToken);
  // Back goes to the screen she actually came from, which on the unseen path is
  // no longer QUESTIONS: COUNTS sits between TYPES and CONFIRM now. Sending her
  // two screens back would quietly discard the picks and counts she just made.
  if (screenId === 'FLN_READY') {
    state.fln = null;
    await writeSession(flowToken, state);
    return testKindScreen(state);
  }
  if (screenId === 'COUNTS') return typesScreen(state);
  if (screenId === 'SEEN_COUNT' || screenId === 'SEEN_TYPES') return questionsScreen(state);
  if (screenId === 'SEEN_COUNTS') {
    state.phase = 'seen';
    await writeSession(flowToken, state);
    return typesScreen(state);
  }
  if (state.seenTypesFlow && !state.legacyCounts && state.contentSource !== 'unseen') {
    // bd-e5n2jf: Seen types → Seen counts → (Both: Unseen types → Unseen counts) → CONFIRM.
    if (screenId === 'CONFIRM') return countsScreen(state);
    if (screenId === 'TYPES') {
      if (inSeen(state)) return questionsScreen(state);
      state.phase = 'seen';
      await writeSession(flowToken, state);
      return countsScreen(state);
    }
  }
  if (screenId === 'CONFIRM') {
    // An old client has neither SEEN_COUNT nor COUNTS.
    if (state.legacyCounts) {
      return (state.pickedTypes && state.pickedTypes.length) ? typesScreen(state) : questionsScreen(state);
    }
    return state.contentSource === 'seen' ? seenCountScreen(state) : countsScreen(state);
  }
  if (screenId === 'TYPES') {
    // On Both the screen before the Unseen types is the Seen count.
    if (!state.legacyCounts && state.contentSource === 'both') return seenCountScreen(state);
    return questionsScreen(state);
  }
  if (screenId === 'QUESTIONS' || screenId === 'PAGES') {
    return screen('COVERAGE', {
      summary: summaryOf(state), has_chapters: true,
      ...(await chapterOptions(state)), error: '',
    });
  }
  return handleInit(userId, flowToken);
}

module.exports = {
  handleAssessmentGenInit: handleInit,
  handleAssessmentGenDataExchange: handleDataExchange,
  handleAssessmentGenBack: handleBack,
  submitFromCompletion,
  rebuildFromCompletion,
  // exported for tests
  _internal: { summaryOf, submit, confirmScreen, chapterPageRange, GRADE_BANDS, COUNT_CHOICES,
    coverageLists, pickedChapterNumbers, compressRuns, NO_MORE_CHAPTERS_ID, CHAPTER_GROUP_CAP,
    paperIdFromToken, mergePageTicks, REVIEW_MARKER, SHAPE_SCREEN, navFit, NAV_MAX,
    listScreen, doneScreen, openList, LIST_PAGE_SIZE: Selection.LIST_PAGE_SIZE },
};
