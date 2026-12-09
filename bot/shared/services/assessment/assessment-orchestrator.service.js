'use strict';
/**
 * Turning a queued request into a paper, and then into a paper someone has.
 *
 * Every step it calls already works alone. What this adds is three things that
 * only exist at the seam: the sequence, a record of what happened, and what she
 * hears when a step fails.
 *
 * The file is deliberately in two halves, because they answer to different
 * masters:
 *
 *   buildPaper()  load → generate → render → upload → record. Knows nothing
 *                 about who asked or how they get it. Returns a result.
 *   process()     buildPaper plus the WhatsApp tail — document by link, answer
 *                 key, the offer to trim, and a sentence when it goes wrong.
 *
 * The split is what lets a second surface exist without a second generator.
 * Before it, the send was welded to the end of the pipeline and the row was
 * written `ready` only AFTER a successful send — so a caller with nobody to
 * message could build a perfectly good paper and be told it had failed.
 *
 * The failure paths carry most of the weight in the delivery half. A teacher
 * has been told "about a minute"; if a step throws and nothing reaches her, she
 * is left watching a chat that will never update, and the only thing she can do
 * is ask again — which runs the same failure. So every exit from process()
 * either sends her a document or sends her a sentence, and both are recorded.
 */

const supabase = require('../../config/supabase');
const { logToFile } = require('../../utils/logger');
const BookContent = require('./book-content.service');
const Generation = require('./assessment-generation.service');
const Renderer = require('./assessment-paper.renderer');
const TopicKey = require('./topic-key.renderer');
const FdeRenderer = require('./assessment-paper-fde.renderer');
// The renderer is chosen by the requested format, in one place, so the bytes
// and the filename can never disagree. Requiring htmlToPdf directly here is
// what let a Word request produce a PDF named .docx.
const { rendererFor } = require('./assessment-format');
const r2 = require('../../storage/r2');
const WhatsAppService = require('../whatsapp.service');

// The module's job entry point is `async function process`, and a function
// declaration shadows the global of the same name across the WHOLE module — so
// `process.env` anywhere in this file resolves to that function's `.env`, which
// is undefined. The environment is therefore captured here, through globalThis,
// which the declaration cannot shadow. Read live (not destructured) so a test
// can set the variable after this module loads.
const ENV = globalThis.process.env;

// One definition, shared with the Flow endpoint and the portal's browse
// service. Was copied verbatim into three files.
const { SUBJECT_LABEL } = require('./assessment-vocabulary');
const { resolveUx } = require('../../config/ux-strings');
const Delivery = require('./assessment-delivery');
const { isAssessmentVersionsEnabled, fdeReaderPassSubjects, fdeStemCheckSubjects, isFlagEnabled } = require('../../config/feature-flags');
const { STEM_CHECK_SUBJECTS } = require('./fde-stem-check');
const { READER_SUBJECTS } = require('./fde-reader');
const Patterns = require('./patterns');
const RepeatGuard = require('./repeat-guard');
const PaperReuse = require('./paper-reuse');
const Fit = require('./page-fit');
const PaperFixedSet = require('./paper-fixed-set');
const FlnServe = require('./fln-fixed-set.serve');

/**
 * What she is told, per failure. Each one names the thing she can change; a
 * message that only apologises spends her attention and buys her nothing.
 */
const TEACHER_MESSAGE = {
  BOOK_NOT_FOUND: "We don't have that book yet. Try a different grade or subject.",
  CHAPTER_NOT_FOUND: "We couldn't find that chapter. Please pick another one.",
  NO_CONTENT: "We don't have the text for that chapter yet — please try another chapter.",
  PAGE_OUT_OF_RANGE: 'Those page numbers are outside this book. Please check and try again.',
  INVALID_PAGE_RANGE: "Those page numbers didn't make sense. Try something like 4-14.",
  TRUNCATED: 'That was a lot to write in one go. Please try again with fewer questions.',
  MODEL_UNAVAILABLE: "Sorry — we couldn't build your paper just now. Please try again in a moment.",
  BAD_JSON: "Sorry — that didn't come out right. Please try again.",
  TOO_MANY_FLAWS: "Too many questions in this paper weren't good enough to print, so we held it back. Please try again — a new paper is written from scratch.",
  NO_QUESTIONS: "Sorry — we couldn't write questions from that chapter. Please try another.",
  RENDER_FAILED: "Sorry — we couldn't make the file. Please try again.",
  UPLOAD_FAILED: "Sorry — we couldn't save your paper. Please try again.",
  // bd-g2fsng: written by the stalled-paper sweep (paper-stall-sweep.js), never sent by it.
  STALLED: 'Sorry — making your paper stopped before it finished. Please try again.',
  SEND_FAILED: "Your paper is made but we couldn't send it here. "
    + 'Please send /assessment to try again.',
};

const FALLBACK_MESSAGE = 'Sorry — something went wrong making your paper. Please try again.';

/** Phone numbers and names never reach a stored error (see the column comment). */
function safeDetail(err) {
  // bd-qyi45h.1: a failed board paper's `detail` (the hard rules that held it) rides beside the message
  return [err?.message, err?.detail].filter(Boolean).map(String).join(' | ')
    .replace(/\b\d{9,15}\b/g, '[number]')
    .slice(0, 500);
}

function fileName({ grade, subject, chapterTitle, format, suffix = '' }) {
  const label = (SUBJECT_LABEL[subject] || subject || 'Subject').replace(/[^A-Za-z0-9]/g, '');
  const chapter = chapterTitle
    ? `_${String(chapterTitle).replace(/[^A-Za-z0-9]+/g, '').slice(0, 24)}` : '';
  return `Grade${grade}_${label}${chapter}${suffix}.${format}`;
}

/**
 * The Flow to offer her for trimming the paper.
 *
 * Read here rather than through `utils/constants`, which loads dotenv — a bot/
 * dependency that throws in any root test suite. And read in its OWN function
 * because the exported job entry point below is called `process`, which shadows
 * the global of that name inside its body: `process.env` there is the job
 * argument's `.env`, which is undefined. That shadowing turned the whole offer
 * into a silent no-op, caught only because a test asserted the send.
 */
function reviewFlowId() {
  // The review layer is its OWN Flow, and it has to be.
  //
  // A WhatsApp Flow opens on screens[0]. The review screens used to live in the
  // generator Flow, where KEEP sat at index 6 and was reachable only from
  // CONFIRM — which is terminal, so it never routes onward. Opening straight
  // onto KEEP therefore asked the client to enter a screen with no reachable
  // predecessor: it painted for an instant and died with "Something went
  // wrong", while our endpoint logged a clean INIT and a valid 1068-byte
  // response. Proven by publishing KEEP alone as a one-screen Flow with the
  // exact same payload — it rendered perfectly.
  //
  // Falls back to the generator id so a deployment that has not been given the
  // new variable yet keeps its previous behaviour rather than silently sending
  // nothing at all.
  return (ENV && (ENV.ASSESSMENT_REVIEW_FLOW_ID || ENV.ASSESSMENT_GEN_FLOW_ID)) || '';
}

async function _patchPaper(paperId, patch) {
  if (!paperId) return;
  // bd-qyi45h.12: supabase-js resolves { error } rather than throwing, so a lost write used to vanish and a failed
  // paper stayed `generating` for ever. A write that errors is logged and tried once more after a short pause.
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    let error;
    try {
      const res = await supabase.from('assessment_papers')
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq('id', paperId);
      error = res && res.error ? res.error.message || String(res.error) : null;
    } catch (err) {
      error = err.message;
    }
    if (!error) return;
    // Losing the record must not lose the paper she is waiting for.
    logToFile('[assessment] could not update paper row', { paperId, attempt, status: patch.status, error });
    if (attempt === 1) await new Promise((r) => setTimeout(r, 500));
  }
}

/** Mark this run's paper as written now — only while it is still `generating`. */
async function _touchOwnPaper(paperId) {
  if (!paperId) return;
  try {
    await supabase.from('assessment_papers')
      .update({ updated_at: new Date().toISOString() })
      .eq('id', paperId)
      .eq('status', 'generating');
  } catch (err) {
    logToFile('[assessment] could not update paper row', { paperId, error: err.message });
  }
}

/**
 * Whether this run still holds its paper row: it reads `generating`. A row handed back (`queued`),
 * finished, unreadable, or never opened is not this run's to make again.
 */
async function _ownsPaper(paperId) {
  if (!paperId) return false;
  try {
    const { data, error } = await supabase.from('assessment_papers')
      .select('status').eq('id', paperId).maybeSingle();
    return !error && data?.status === 'generating';
  } catch (err) {
    logToFile('[assessment] could not read paper row', { paperId, error: err.message });
    return false;
  }
}

/**
 * Render the answer key, put it in storage, and record where it went.
 *
 * Every paper gets one now (bd-bfnsk) — the teacher is no longer asked, and a
 * job still carrying includeAnswerKey=false from before that change is not
 * obeyed. Shared by both surfaces: WhatsApp sends it after the paper, the portal
 * serves it from `answer_key_r2_key` behind its download button.
 *
 * Recorded BEFORE any send, and deliberately so. The upload is what makes the
 * key retrievable; the send is what makes it delivered, and those are different
 * facts. Until V1.4.2 this location went into a log line and nowhere else, so a
 * teacher who lost the message lost the key permanently: regenerating runs the
 * model again and yields different questions, so a new key would not match the
 * paper she printed.
 *
 * Never throws. The paper is the thing she asked for; a key that fails is
 * logged and returns null, and never turns a good paper into a failed one.
 */
async function _storeAnswerKey({
  paperId, requestId, userId, examJson, grade, subject, schoolName, pageReference, chapterTitle, renderer,
  // A board-pattern paper's key is its marking scheme: its own file name, its
  // own PDF footer, the paper's file name printed in its box, and its page
  // count read off the bytes by the caller. All optional — today's callers
  // pass none of them and get exactly the key they always got.
  suffix = '_AnswerKey', renderOpts = null, paperFileName = null, onBuffer = null,
  // A topic paper's key is grouped by topic; absent for every other paper.
  topics = null,
}) {
  try {
    const keyHtml = Renderer.renderAnswerKey({
      examJson, grade, subject, schoolName: schoolName || null, pageReference, chapterTitle,
      ...(paperFileName ? { paperFileName } : {}),
      ...(topics ? { topics } : {}),
    });
    const keyBuffer = renderOpts ? await renderer.render(keyHtml, renderOpts) : await renderer.render(keyHtml);
    if (onBuffer) onBuffer(keyBuffer);
    const keyName = fileName({ grade, subject, chapterTitle, format: renderer.ext, suffix });
    const keyKey = await r2.uploadExamBuffer({
      buffer: keyBuffer, userId, examId: paperId || requestId, filename: keyName,
    });
    await _patchPaper(paperId, { answer_key_r2_key: keyKey });
    return { keyKey, keyName };
  } catch (err) {
    logToFile('[assessment] answer key failed', { userId, requestId, paperId, error: err.message });
    return null;
  }
}

/**
 * How many pages a rendered PDF has: one `/Type /Page` object per page. The
 * `/Type /Pages` tree node above them is excluded by the `[^s]`. Null when the
 * bytes hold no page at all or cannot be read — an unknown count is printed as
 * "see the question paper", never guessed.
 */
function pdfPageCount(buffer) {
  try {
    const n = (buffer.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
    return n > 0 ? n : null;
  } catch {
    return null;
  }
}

/**
 * A board-pattern paper: generated by pattern, printed by its layout.
 *
 * Runs inside buildPaper's try, after the paper row is open and the duplicate
 * guard has passed, so a coded failure here (PATTERN_SHORT_SLOT, BAD_JSON, …)
 * ends exactly like today's: the row `failed` with that code. A short slot is
 * first made once more in the same row; only the second run's failure is final.
 *
 * The order is fixed by what each document prints. The marking scheme's box
 * tells the teacher how many pages the paper has and on which page each frame
 * fell, so the paper is rendered and counted first; then the scheme, which is
 * counted in turn. Both counts — and the scheme's storage location — are on
 * the row in the same write that makes it `ready`, so nobody can read a ready
 * pattern paper whose `_layout.pages` is still empty. The scheme is therefore
 * built here and not in process(), which only sends it.
 *
 * Pattern papers are always PDF: the footer's page total is Chromium's, and
 * each document is rendered with ITS OWN options — a footer carries the fonts
 * of the page it was made for and loses them on any other.
 */
async function _buildPatternPaper({ job, user, paperId }) {
  const {
    userId, requestId, grade, subject, chapterNumber, pageRanges, pattern, scope, answerLines = true,
  } = job;
  // `totalMarks` on the job is not read: the pattern's total is the paper's.
  // The reader pass, per paper, for a subject it was built for and the setting names; the setting is
  // never read for any other subject, so their papers are built as before.
  const readKey = Patterns.normalise(subject);
  const readerPass = READER_SUBJECTS.includes(readKey) && (await fdeReaderPassSubjects()).includes(readKey);
  // A paper off FDE's split by thinking level is written once more and the nearer kept, while the
  // `assessment_fde_split_retry` setting is on (bd-5jmnfj.18): it can double a paper's cost and time.
  const splitRetry = await isFlagEnabled('assessment_fde_split_retry');
  // The stem check (bd-5jmnfj.22), for an English-medium subject the setting names: one more read per paper.
  const stemCheck = STEM_CHECK_SUBJECTS.includes(readKey) && (await fdeStemCheckSubjects()).includes(readKey);
  const generate = () => Generation.generatePatternExam({
    grade, subject, pattern, scope, pageRanges, chapterNumber, requestId,
    ...(readerPass ? { readerPass: true } : {}),
    ...(splitRetry ? { splitRetry: true } : {}),
    ...(stemCheck ? { stemCheck: true } : {}),
    // A write per section, so the row reads as a live run. Only while it IS this run's: a paper a
    // stopping worker handed back (`queued`) is never flipped back to `generating`, or the next
    // delivery would skip it and ack its only message.
    onSection: () => _touchOwnPaper(paperId),
  });
  // Re-serving (bd-2oi189): every stored paper is stamped with its inputs' key; with the setting on, a
  // paper another teacher already had on that key is used instead of writing one. The stamp rides on
  // the stored row only, never on the paper handed on. See paper-reuse.js.
  const reuseKey = PaperReuse.reuseKey({ grade, subject, pattern, scope, pageRanges, chapterNumber, readerPass, splitRetry, stemCheck });
  // A full-book request on a pattern with a fixed, checked set is served from the set first; an
  // empty set or a failed read falls through to the donor path. See paper-fixed-set.js.
  const set = PaperFixedSet.setFor({ pattern, scope, subject });
  const setPaper = (set && await isFlagEnabled('assessment_paper_fixed_set'))
    ? await PaperFixedSet.findSetPaper({ db: supabase, set, subject, userId }) : null;
  const donor = setPaper || ((await isFlagEnabled('assessment_paper_reuse'))
    ? await PaperReuse.findDonor({ db: supabase, key: reuseKey, userId }) : null);
  let generated;
  if (donor) {
    generated = {
      examJson: donor.examJson,
      questionCount: donor.questionCount,
      tokenData: { model: donor.model, inputTokens: 0, outputTokens: 0 },
      pageReference: donor.pageReference,
    };
    logToFile('[assessment] paper reused', { requestId, paperId, donorId: donor.id, pattern, ...(setPaper ? { set } : {}) });
  } else {
    // A paper that came back short is made once more, from nothing, in the same row: a fresh run
    // draws different questions and usually fills the slot. Only a short slot, only once, and only
    // while the row is still this run's; the second run's failure is the row's, as any failure is.
    try {
      generated = await generate();
    } catch (err) {
      if (!['PATTERN_SHORT_SLOT', 'TOO_MANY_FLAWS'].includes(err.code) || !(await _ownsPaper(paperId))) throw err;
      logToFile('[assessment] pattern paper retried', {
        requestId, paperId, pattern, code: err.code,
        ...(Array.isArray(err.shortfall) ? { shortfall: err.shortfall } : {}),
        ...(err.detail ? { detail: String(err.detail) } : {}),
      });
      generated = await generate();
    }
  }
  const stored = (j) => PaperReuse.stamp(j, { key: reuseKey, from: donor?.id, pageReference: generated.pageReference });

  const versioned = await isAssessmentVersionsEnabled();
  await _patchPaper(paperId, {
    exam_json: stored(generated.examJson),
    ...(versioned ? {} : { original_exam_json: generated.examJson }),
    question_count: generated.questionCount,
    model: generated.tokenData?.model,
    input_tokens: generated.tokenData?.inputTokens,
    output_tokens: generated.tokenData?.outputTokens,
  });

  const renderer = rendererFor('pdf');
  let examJson = generated.examJson;
  // A G9-12 board paper (bd-5jmnfj.38.25.3) prints with its own footer and total, frames nothing, and is filed as FBISE.
  const board = examJson._layout?.profile === 'board';
  const Print = board ? require('./board-render/print') : FdeRenderer;
  const tag = board ? '_FBISE' : '_FDE';
  const html = Renderer.renderPaper({
    examJson, grade, subject,
    schoolName: user.school_name || null,
    pageReference: generated.pageReference,
    chapterTitle: null,
    answerLines,
  });
  let buffer;
  try {
    buffer = await renderer.render(html, { pdfOptions: Print.pdfOptions(examJson, 'paper') });
  } catch (err) {
    throw Object.assign(err, { code: 'RENDER_FAILED' });
  }

  const paperPages = pdfPageCount(buffer);
  let framePages = null;
  if (!board) try {
    const found = await FdeRenderer.framePages(buffer);
    if (found && Object.keys(found).length) framePages = found;
  } catch (err) {
    logToFile('[assessment] frame pages unreadable', { requestId, paperId, error: err.message });
  }
  // What the scheme's box needs, on the copy it is printed from.
  examJson = {
    ...examJson,
    _layout: {
      ...examJson._layout,
      pages: paperPages == null ? null : { paper: paperPages, scheme: null },
      ...(framePages ? { frame_pages: framePages } : {}),
    },
  };

  const name = fileName({ grade, subject, chapterTitle: null, format: renderer.ext, suffix: tag });
  let key;
  try {
    key = await r2.uploadExamBuffer({
      buffer, userId, examId: paperId || requestId, filename: name,
    });
  } catch (err) {
    throw Object.assign(err, { code: 'UPLOAD_FAILED' });
  }

  // A board-pattern paper is two files: the paper and the marking scheme the
  // teacher marks forty copies with. Unlike a plain paper's key, a scheme that
  // cannot be made fails the paper (RENDER_FAILED) rather than leaving the teacher a
  // rehearsal they cannot mark the way the board will.
  let schemePages = null;
  const answerKey = await _storeAnswerKey({
    paperId, requestId, userId, examJson, grade, subject,
    schoolName: user.school_name, pageReference: generated.pageReference, chapterTitle: null, renderer,
    suffix: `${tag}_MarkingScheme`,
    renderOpts: { pdfOptions: Print.pdfOptions(examJson, 'scheme') },
    paperFileName: name,
    onBuffer: (b) => { schemePages = pdfPageCount(b); },
  });
  if (!answerKey) {
    throw Object.assign(new Error('the marking scheme could not be made'), { code: 'RENDER_FAILED' });
  }

  const pages = paperPages == null && schemePages == null ? null : { paper: paperPages, scheme: schemePages };
  examJson = { ...examJson, _layout: { ...examJson._layout, pages } };
  const marks = Print.totalMarks(examJson);

  logToFile('[assessment] pattern paper rendered', {
    requestId, paperId, pattern, pages, framePages,
  });

  await _patchPaper(paperId, {
    status: 'ready',
    file_r2_key: key,
    exam_json: stored(examJson),
    total_marks: Number.isFinite(marks) ? marks : null,
    ready_at: new Date().toISOString(),
  });

  return {
    status: 'ready',
    paperId,
    key,
    examJson,
    questionCount: generated.questionCount,
    marks: Number.isFinite(marks) ? marks : null,
    filename: name,
    renderer,
    chapterTitle: null,
    pageReference: generated.pageReference,
    versioned,
    // Already stored (or null when it failed): process() sends it, never rebuilds it.
    answerKey,
  };
}

/**
 * How long a paper may go unwritten in `generating` before a redelivered job
 * takes it over. The worker touches a live paper's row every minute
 * (touchGeneratingPaper), whatever the model is doing, so three minutes of
 * silence is three missed touches: a run that was stopped, with the teacher
 * still waiting for its paper.
 *
 * It cannot lean on the generator's own writes. A pattern section waits up to
 * 300 s on the model, twice, and writes the row only when it finishes, so
 * without the touch anything under ten minutes could steal a live paper.
 */
const PAPER_STALE_MS = 180 * 1000;
const UNIQUE_VIOLATION = '23505';

/**
 * The generated paper this request already has (version 1, never an edit of
 * it), or null — also null when it cannot be read, which the caller treats as
 * "build as before".
 */
async function _existingPaperFor(requestId) {
  try {
    const { data, error } = await supabase.from('assessment_papers')
      .select('id, status, file_r2_key, question_count, total_marks, error_code, created_at, updated_at')
      .eq('request_id', requestId)
      .is('edited_from', null)
      .order('attempt', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) {
      logToFile('[assessment] could not read the existing paper', { requestId, error: error.message });
      return null;
    }
    return data || null;
  } catch (err) {
    logToFile('[assessment] could not read the existing paper', { requestId, error: err.message });
    return null;
  }
}

/**
 * The queue delivered a job whose request already has a paper. SQS delivers at
 * least once: a deploy hands an in-flight job back, and a job that outlives its
 * visibility window reaches a second worker. Before this was read, the second
 * run called the model again and recorded the result nowhere.
 *
 * Returns `{ result }` when this delivery must not build (the paper exists, or
 * another run is writing it), or `{ paperId }` to build — into the stale row
 * it took over, or with no row at all when the existing one cannot be read,
 * which is what happened before and never leaves a teacher worse off.
 */
async function _onDuplicate(requestId) {
  const existing = await _existingPaperFor(requestId);
  if (!existing) {
    logToFile('[assessment] could not open paper row — continuing', { requestId, error: 'duplicate request, existing paper unreadable' });
    return { paperId: null };
  }
  const skipped = (extra) => {
    logToFile('[assessment] duplicate delivery skipped', { requestId, paperId: existing.id, status: existing.status, ...extra });
  };

  if (existing.status === 'ready') {
    skipped();
    return {
      result: {
        status: 'ready', duplicate: true, paperId: existing.id, key: existing.file_r2_key || null,
        questionCount: existing.question_count ?? null, marks: existing.total_marks ?? null,
      },
    };
  }
  if (existing.status === 'failed') {
    skipped();
    return { result: { status: 'failed', duplicate: true, code: existing.error_code || 'UNKNOWN', paperId: existing.id } };
  }

  const lastWrite = Date.parse(existing.updated_at || existing.created_at);
  const silentMs = Number.isFinite(lastWrite) ? Date.now() - lastWrite : 0;
  // `queued` means no run owns the row: a stopping worker handed it back
  // (releasePaperForTakeover), so there is nothing to wait for.
  if (existing.status !== 'queued' && silentMs < PAPER_STALE_MS) {
    skipped({ silentMs });
    return { result: { status: 'skipped', duplicate: true, paperId: existing.id } };
  }

  // Written now, so a further delivery sees a run in progress and skips it — and only if the row is still
  // exactly what was read (bd-g2fsng): two deliveries that read the same stale row would otherwise both build it.
  if (!(await _claimForTakeover(existing))) {
    skipped({ silentMs, reason: 'taken over by another run' });
    return { result: { status: 'skipped', duplicate: true, paperId: existing.id } };
  }
  logToFile('[assessment] taking over a stale paper', { requestId, paperId: existing.id, silentMs, status: existing.status });
  return { paperId: existing.id };
}

/**
 * `generating`, written only while the row still reads the status and updated_at this delivery saw.
 * False when another run changed it first. A write the database refuses is logged and the delivery
 * builds anyway, as it did before this check: never worse than before.
 */
async function _claimForTakeover(existing) {
  try {
    let q = supabase.from('assessment_papers')
      .update({ status: 'generating', updated_at: new Date().toISOString() })
      .eq('id', existing.id)
      .eq('status', existing.status);
    if (existing.updated_at) q = q.eq('updated_at', existing.updated_at);
    const { data, error } = await q.select('id');
    if (error) {
      logToFile('[assessment] could not claim the stale paper — building anyway', { paperId: existing.id, error: error.message || String(error) });
      return true;
    }
    return Array.isArray(data) && data.length > 0;
  } catch (err) {
    logToFile('[assessment] could not claim the stale paper — building anyway', { paperId: existing.id, error: err.message });
    return true;
  }
}

/**
 * The worker's row heartbeat: mark a paper that is still being made as
 * written now, so a redelivery reads a live run and leaves it alone. Only a
 * `generating` generated row is touched — never a finished one, never an edit,
 * and never a row already handed back. A failed touch is logged and swallowed;
 * the next minute's touch is the retry.
 */
async function touchGeneratingPaper(requestId) {
  if (!requestId) return;
  try {
    await supabase.from('assessment_papers')
      .update({ updated_at: new Date().toISOString() })
      .eq('request_id', requestId)
      .is('edited_from', null)
      .eq('status', 'generating');
  } catch (err) {
    logToFile('[assessment] could not touch paper row', { requestId, error: err.message });
  }
}

/**
 * A stopping worker hands its paper back: `generating` goes to `queued`, which
 * the next delivery takes over at once (see _onDuplicate). Called BEFORE the
 * message is made visible again — a delivery that read a fresh `generating`
 * row would skip it and ack the paper's only message.
 *
 * Returns false when it could not be written (no request id, or the database
 * refused), and the caller must then leave the message alone. A row that is
 * already ready or failed is not changed, and that is not a failure: a
 * redelivery returns it as it is.
 */
async function releasePaperForTakeover(requestId) {
  if (!requestId) return false;
  try {
    const { data, error } = await supabase.from('assessment_papers')
      .update({ status: 'queued', updated_at: new Date().toISOString() })
      .eq('request_id', requestId)
      .is('edited_from', null)
      .eq('status', 'generating')
      .select('id');
    if (error) {
      logToFile('[assessment] could not hand paper back', { requestId, error: error.message });
      return false;
    }
    if (Array.isArray(data) && data.length > 0) return true;
    // Nothing changed (bd-g2fsng). Fine when the row is finished or does not exist yet. A row still
    // `queued` is one this worker is mid-takeover on: its own `generating` write may land after this,
    // so it is not reported handed back and its message waits out the visibility window.
    // An unreadable row is not reported handed back either.
    const { data: rows, error: readErr } = await supabase.from('assessment_papers')
      .select('status').eq('request_id', requestId).is('edited_from', null);
    if (readErr) return false;
    return (rows || []).every((r) => r.status === 'ready' || r.status === 'failed');
  } catch (err) {
    logToFile('[assessment] could not hand paper back', { requestId, error: err.message });
    return false;
  }
}

/**
 * Everything between a queued request and a finished document — and nothing
 * about handing it over.
 *
 * This half has no idea who asked or how they will get it. It loads the
 * content, runs the model, renders, uploads, and writes the row; the caller
 * decides what happens next. That separation is the whole reason it exists:
 * WhatsApp wants the paper pushed to a phone, the portal wants it sitting
 * behind a download button, and neither should have to care about the other.
 *
 * Returns a RESULT rather than throwing, because both outcomes are ordinary.
 * A model that returns nothing usable is a Tuesday, not an exception, and a
 * caller that has to wrap this in try/catch to find out is a caller that will
 * eventually forget to.
 *
 *   { status:'ready',  paperId, key, examJson, questionCount, marks, filename }
 *   { status:'failed', code, paperId }
 *
 * and, when the queue delivered this request a second time (`duplicate: true`,
 * no model call, nothing to hand over again):
 *
 *   { status:'ready',   duplicate, paperId, key, questionCount, marks }
 *   { status:'failed',  duplicate, code, paperId }
 *   { status:'skipped', duplicate, paperId }      another run is writing it
 *
 * `user` is passed in rather than looked up here. The lookup belongs to
 * whoever needs to reach her: WhatsApp cannot deliver without a phone number,
 * the portal never needs one, and making this function demand a phone would
 * have re-coupled it to the surface it was split away from. It reads
 * `school_name` off the object for the paper's header, so a caller with no
 * user at all can pass `{}` and get an unheaded paper.
 */
async function buildPaper(job, user = {}) {
  const {
    userId, requestId, grade, subject, chapterNumber, pageRanges,
    questionTypes = [], contentSource = 'unseen', questionCount, totalMarks = null, seenCount = null, seenTypes = null,
    seenPicked = null, // AG row 21: the book questions she ticked; new jobs only
    outputFormat = 'pdf', answerLines = true, pattern = null, scope = null, compact = false,
    pages = null, // bd-nr8mrm: the page count she asked for, 1-5; fitted only behind assessment_page_fit
    // The teacher's curriculum (bd-97daxo.4): set by the request only when it is not ICT, so an ICT
    // job reads its ICT book exactly as before.
    curriculum = undefined,
  } = job;

  // Open the record before doing any work, so a job that dies mid-flight leaves
  // a row the watchdog can find rather than nothing at all.
  //
  // The insert's error is read. The index is unique on a request's generated
  // paper, so an insert that succeeds proves this is the first delivery and
  // nothing else is looked up; one that hits the index is a second delivery of
  // the same job, and must not call the model again (see _onDuplicate).
  let paperId = null;
  try {
    const { data, error } = await supabase.from('assessment_papers')
      // A topic paper says so on its own row, as its request does (bd-6clakk.8); any other keeps the default.
      .insert({ request_id: requestId, status: 'generating', ...(scope && scope.kind === 'topics' ? { paper_kind: 'topic' } : {}) })
      .select('id').single();
    if (error && String(error.code) === UNIQUE_VIOLATION) {
      const dup = await _onDuplicate(requestId);
      if (dup.result) return dup.result;
      paperId = dup.paperId;
    } else {
      if (error) {
        logToFile('[assessment] could not open paper row — continuing', { requestId, error: error.message });
      }
      paperId = data?.id || null;
    }
  } catch (err) {
    logToFile('[assessment] could not open paper row — continuing', { requestId, error: err.message });
  }

  try {
    // A board-pattern job: its own generator and printer, after the same row
    // and the same duplicate guard. Without `pattern` nothing below changes.
    if (pattern) return await _buildPatternPaper({ job, user, paperId });

    const own = curriculum ? { curriculum } : {};
    const source = chapterNumber != null
      ? await BookContent.loadChapterContent({ grade, subject, chapterNumber, ...own })
      : await BookContent.loadPageRangeContent({ grade, subject, pageRanges, ...own });

    // A topic paper carries its ticked topics in its own tree, so an edit can
    // rebuild the key's summary (scope is not stored on the request).
    const topics = TopicKey.topicsFromScope(scope);
    const isTopic = Boolean(topics && topics.length);
    // bd-6clakk.11: an English or Urdu topic paper also gets FDE's oral part, written
    // alongside from the same pages; null when the subject has none or it came back short.
    // Her earlier questions on these pages, so asking again gives a new paper.
    const avoid = await RepeatGuard.previousQuestions({ db: supabase, requestId, grade });
    // bd-5jmnfj.38.31: grade 6 and up gets its own free paper (time-sized, marking points, checked).
    const secondary = Number(grade) >= 6;
    // bd-pw1ccr.38: a G1-5 topic paper is checked for skipped skills and copied worked examples, re-asked once.
    const writeExam = secondary ? require('./free-secondary.service').generateExam
      : isTopic ? (a) => require('./topics/topic-exam').writeTopicExam(a, Generation.generateExam)
        : Generation.generateExam;
    // Re-serving (bd-h8zy3q), behind the same setting as board papers: a donor's paper and oral part, or null.
    const reuseKey = PaperReuse.plainReuseKey({ grade, subject, chapterNumber, pageRanges, questionTypes, contentSource, questionCount, totalMarks, seenCount, seenTypes, scope, compact, curriculum, pages });
    // Not when she has earlier questions to avoid: the writer runs with that list, as with the setting off.
    const donor = (await FlnServe.serveFlnSet({ scope, grade, subject })) || ((!avoid.length && await isFlagEnabled('assessment_paper_reuse_plain')) ? await PaperReuse.findDonor({ db: supabase, key: reuseKey, userId }) : null);
    const [generated, oral] = donor ? [{ examJson: donor.examJson, questionCount: donor.questionCount, tokenData: { model: donor.model, inputTokens: 0, outputTokens: 0 } }, null] : await Promise.all([writeExam({
      grade, subject,
      pageContent: source.content,
      pageReference: source.pageReference,
      // Always: answers are generated for every paper, so a key can always be
      // made — now, after a revision, or from the portal later (bd-bfnsk).
      contentSource, questionCount, totalMarks, questionTypes, includeAnswerKey: true, seenCount,
      ...(seenTypes ? { seenTypes } : {}), // bd-e5n2jf: per-type Seen counts, new jobs only
      ...(seenPicked ? { seenPicked } : {}),
      // A topic paper tests the ticked topics' skills; any other job passes no key at all.
      ...(scope && scope.kind === 'topics' ? { slos: scope.slos } : {}),
      ...(avoid.length ? { avoidQuestions: avoid } : {}),
      // Grade 6 and up asks about the lesson by name; G1-5 gets exactly the arguments it always did.
      ...(secondary ? { chapterTitle: source.chapterTitle || null, keySeed: paperId || requestId } : {}),
    }), isTopic ? Generation.generateTopicOral({ grade, subject, pageContent: source.content, requestId }) : null]);

    // With versioned editing the generated row IS version 1 and is never
    // rewritten, so the frozen copy is redundant. Until the flag is on, the old
    // in-place edit path still needs it to keep the model's paper recoverable.
    const versioned = await isAssessmentVersionsEnabled();
    if (isTopic) generated.examJson._topics = topics;
    if (oral) generated.examJson._oral = oral;
    // "Save paper" rides on the paper itself, so every edit and re-render prints it the same way.
    if (compact) generated.examJson._print = { compact: true };
    const stored = PaperReuse.stamp(generated.examJson, { key: reuseKey, from: donor?.id, pageReference: source.pageReference });
    await _patchPaper(paperId, {
      exam_json: stored,
      ...(versioned ? {} : { original_exam_json: stored }),
      question_count: generated.questionCount,
      model: generated.tokenData?.model,
      input_tokens: generated.tokenData?.inputTokens,
      output_tokens: generated.tokenData?.outputTokens,
    });

    // The paper never carries the answers; the key is a second document built
    // after it.
    const htmlNow = () => Renderer.renderPaper({
      examJson: generated.examJson,
      grade, subject,
      schoolName: user.school_name || null,
      pageReference: source.pageReference,
      chapterTitle: source.chapterTitle || null,
      answerLines,
      ...(topics && topics.length ? { paperKind: 'topic' } : {}),
    });

    const renderer = rendererFor(outputFormat);
    // a page target on a PDF is printed, counted and tightened until it fits (page-fit.js).
    const target = renderer.ext === 'pdf' ? Fit.pageTarget(pages) : null;
    const fitting = target !== null && await isFlagEnabled('assessment_page_fit');
    let buffer;
    let pageFit;
    try {
      if (fitting) {
        const out = await Fit.fitToPages({
          target,
          start: Fit.firstStep({ compact }),
          render: async (step) => {
            const { compact: c, twoCol, trimLines } = Fit.FIT_STEPS[step];
            generated.examJson._print = { compact: c, fit: { twoCol, trimLines } };
            const b = await renderer.render(htmlNow());
            return { buffer: b, pages: pdfPageCount(b) };
          },
        });
        // The last step tried is the one printed; it rides on the paper so every re-render matches.
        generated.examJson._print = { ...generated.examJson._print, pages: target };
        buffer = out.buffer;
        pageFit = { target, pages: out.pages, fits: out.fits, needs: out.needs };
        logToFile('[assessment] page fit', { requestId, paperId, ...pageFit, step: out.step });
      } else {
        buffer = await renderer.render(htmlNow());
      }
    } catch (err) {
      throw Object.assign(err, { code: 'RENDER_FAILED' });
    }

    // The extension comes off the SAME object as the renderer.
    const name = fileName({ grade, subject, chapterTitle: source.chapterTitle, format: renderer.ext });
    let key;
    try {
      key = await r2.uploadExamBuffer({
        buffer, userId, examId: paperId || requestId, filename: name,
      });
    } catch (err) {
      throw Object.assign(err, { code: 'UPLOAD_FAILED' });
    }

    const marks = Renderer.totalMarks(Renderer.collectQuestions
      ? Renderer.collectQuestions(generated.examJson) : []);

    // Ready the moment the bytes are safely in storage.
    //
    // This used to be written AFTER the WhatsApp send, which made a delivery
    // problem look like a generation problem: a perfectly good paper whose
    // send returned falsy was recorded `failed` with no file_r2_key, so it
    // could not even be handed over a second time. Storage is what makes a
    // paper real; delivery is a separate thing that can be retried.
    await _patchPaper(paperId, {
      status: 'ready',
      file_r2_key: key,
      total_marks: Number.isFinite(marks) ? marks : null,
      ready_at: new Date().toISOString(),
      ...(pageFit ? { exam_json: { ...stored, _print: generated.examJson._print } } : {}),
      ...(pageFit && !versioned ? { original_exam_json: { ...stored, _print: generated.examJson._print } } : {}),
    });

    return {
      status: 'ready',
      paperId,
      key,
      examJson: generated.examJson,
      questionCount: generated.questionCount,
      marks: Number.isFinite(marks) ? marks : null,
      filename: name,
      renderer,
      chapterTitle: source.chapterTitle || null,
      pageReference: source.pageReference,
      versioned,
      ...(topics && topics.length ? { topics } : {}),
      ...(pageFit ? { pageFit } : {}),
    };
  } catch (err) {
    const code = err.code || 'UNKNOWN';
    // A short pattern slot says which slot and by how many, so the line alone names the failure.
    logToFile('[assessment] build failed', {
      userId, requestId, paperId, code, error: err.message,
      ...(Array.isArray(err.shortfall) ? { shortfall: err.shortfall } : {}),
      ...(err.detail ? { detail: String(err.detail) } : {}),
    });

    // A board-pattern failure carries the paper as the model wrote it and the model's name, so the
    // row can be read afterwards. A plain failure carries neither and writes what it wrote before.
    await _patchPaper(paperId, {
      status: 'failed', error_code: code, error_detail: safeDetail(err),
      ...(err.examJson && typeof err.examJson === 'object' ? { exam_json: err.examJson } : {}),
      ...(err.model ? { model: String(err.model) } : {}),
    });

    return { status: 'failed', code, paperId };
  }
}

/**
 * The job that turns a queued request into a paper in a teacher's chat.
 *
 * `buildPaper` plus a WhatsApp tail — and the tail is the part that is
 * genuinely WhatsApp-shaped: a document by link, an answer key after it, an
 * offer to trim, and a sentence when any of it goes wrong.
 */
async function process(job) {
  // `includeAnswerKey` on the job is no longer read: every paper gets its key.
  const { userId, requestId, grade, subject } = job;

  // Where this paper is going.
  //
  // Absent means WhatsApp, and that default is load-bearing rather than
  // tidy: jobs written before this flag existed are still in the queue and
  // carry no `deliver` at all. Reading it as 'none' would build their papers
  // and silently never send them.
  const deliver = job.deliver || 'whatsapp';
  const toWhatsApp = deliver === 'whatsapp';

  // Who to send it to. Looked up first when we intend to message her, because
  // everything after that is work on behalf of someone we must be able to
  // reach — a paper built for a teacher we cannot contact is a paper nobody
  // ever sees.
  //
  // A portal request has nobody to reach: she is holding the page. The lookup
  // is still made (the paper's header carries her school name) but a missing
  // phone number is no longer fatal, because nothing here depends on it.
  const { data: user, error: userErr } = await supabase
    .from('users')
    .select('phone_number, preferred_language, school_name')
    .eq('id', userId)
    .maybeSingle();

  if (toWhatsApp && (userErr || !user || !user.phone_number)) {
    logToFile('[assessment] no teacher to deliver to — dropping', { userId, requestId });
    return { status: 'failed', code: 'NO_RECIPIENT' };
  }
  const phone = user?.phone_number || null;

  const built = await buildPaper(job, user || {});

  // A second delivery of a request that already has its paper (or is having it
  // written). Whatever the first run made, sent and said stands: nothing is sent
  // again, no second key is built, no apology repeats, and the worker acks.
  if (built.duplicate) {
    return {
      status: built.status, paperId: built.paperId, duplicate: true,
      ...(built.code ? { code: built.code } : {}),
      ...(built.key ? { key: built.key } : {}),
    };
  }

  // Nothing to hand over and nobody to hand it to. The paper is built, the row
  // says so, and whoever asked for it is polling — which is the entire contract
  // for a surface that is not a chat.
  if (!toWhatsApp) {
    // Nobody to send it to, but it is still made and stored, so the portal's
    // "Answer key" button has something behind it.
    // A board-pattern paper's marking scheme was stored with it.
    if (built.status === 'ready' && built.answerKey === undefined) {
      await _storeAnswerKey({
        paperId: built.paperId, requestId, userId, examJson: built.examJson, grade, subject,
        schoolName: user?.school_name, pageReference: built.pageReference,
        chapterTitle: built.chapterTitle, renderer: built.renderer,
        ...(built.topics ? { topics: built.topics } : {}),
      });
    }
    logToFile('[assessment] built without delivery', {
      userId, requestId, paperId: built.paperId, status: built.status, deliver,
    });
    return built.status === 'ready'
      ? {
        status: 'ready',
        paperId: built.paperId,
        key: built.key,
        questionCount: built.questionCount,
        answerKeySent: null,
      }
      : { status: 'failed', code: built.code, paperId: built.paperId };
  }

  // A build that failed has already recorded itself. All that is left is to
  // tell her, because she was promised a paper in about a minute and silence
  // is the one outcome that is not allowed.
  if (built.status !== 'ready') {
    await _apologise(phone, built.code, { userId });
    return { status: 'failed', code: built.code, paperId: built.paperId };
  }

  const {
    paperId, key, examJson, questionCount, filename: name, renderer,
    chapterTitle, pageReference,
  } = built;

  try {
    // Signed rather than public: a child's exam paper is not a link to leave open.
    // It goes out by LINK, so the signature is the point — WhatsApp fetches the
    // url itself and it stops working an hour later. (Handing a signed url to a
    // sender that re-downloads server-side instead silently loses the document:
    // presigning rewrites host/bucket/key into bucket.host/key, and the key
    // extraction looks for the bucket in the path.)
    const url = await r2.getPresignedUrl(r2.buildR2PublicUrl(key), 3600);

    const caption = [
      `Grade ${grade} ${SUBJECT_LABEL[subject] || subject}`,
      chapterTitle,
      `${questionCount} questions`,
    ].filter(Boolean).join(' · ');

    // The caption says what the document is, so there is no herald message. A
    // "your paper is ready 👇" sent BEFORE the document is a promise made by a
    // step that has not run yet, and when the send failed that is exactly what
    // she was left holding.
    // Versioned editing: the paper carries its own Edit button — one message,
    // the PDF as the header of a Flow message whose button opens the list for
    // THIS row (version 1). Otherwise, exactly the document it always was.
    const versioned = built.versioned === true;
    let sent;
    if (versioned) {
      const title = [`Grade ${grade} ${SUBJECT_LABEL[subject] || subject}`, chapterTitle].filter(Boolean).join(' · ');
      const delivered = await Delivery.sendPaperWithEditButton({
        phone, url, filename: name, caption, user,
        body: resolveUx('assessmentPaperBody', {
          user, params: { title, count: questionCount, marks: built.marks ?? 0 },
        }),
        flowToken: paperId ? `${userId}:assessment-review:${paperId}` : null,
      });
      sent = delivered.sent;
    } else {
      sent = await WhatsAppService.sendDocumentByLink(phone, url, name, caption);
    }
    if (!sent) {
      throw Object.assign(new Error('sendDocumentByLink returned falsy'),
        { code: 'SEND_FAILED' });
    }

    // The paper is hers now. Whatever happens to the key from here is logged,
    // never allowed to turn a delivered paper into a "failed" message.
    // Every paper is followed by its key (bd-bfnsk).
    let answerKeySent = false;
    const stored = built.answerKey !== undefined ? built.answerKey : await _storeAnswerKey({
      paperId, requestId, userId, examJson, grade, subject,
      schoolName: user.school_name, pageReference, chapterTitle, renderer,
      ...(built.topics ? { topics: built.topics } : {}),
    });
    if (stored) {
      try {
        const keyUrl = await r2.getPresignedUrl(r2.buildR2PublicUrl(stored.keyKey), 3600);
        answerKeySent = !!(await WhatsAppService.sendDocumentByLink(
          phone, keyUrl, stored.keyName, resolveUx('assessmentKeyCaption', { user, params: { title: caption } })));
        logToFile(answerKeySent ? '[assessment] answer key delivered' : '[assessment] answer key send returned falsy',
          { userId, requestId, paperId, key: stored.keyKey });
      } catch (err) {
        logToFile('[assessment] answer key failed', { userId, requestId, paperId, error: err.message });
      }
    }

    // The paper is rarely exactly right first time, and without this the only
    // way to change it is to build another one from scratch. The offer comes
    // AFTER the document — a prompt sent before the send is a promise made by a
    // step that has not run yet — and it can only ever be an addition: a paper
    // that arrived is delivered whether or not she is offered the trim.
    //
    // Not with versioned editing: the Edit button is already ON the paper.
    if (paperId && !versioned) {
      try {
        const flowId = reviewFlowId();
        if (flowId) {
          await WhatsAppService.sendFlow(phone, {
            flowId,
            // Teacher-addressed, so read in her CURRENT language at send time.
            // It names marks and wording, not only removal: the Flow has done
            // all three since 6 Sep and almost nobody knew (bd-q3rfn).
            header: resolveUx('assessmentReviewOfferHeader', { user }),
            body: resolveUx('assessmentReviewOfferBody', { user }),
            buttonText: resolveUx('assessmentReviewOfferButton', { user }),
            // The token names the PAPER; INIT reads it and opens REVIEW rather
            // than starting a new request. No `screen`, so this is data_exchange.
            flowToken: `${userId}:assessment-review:${paperId}`,
          });
        }
      } catch (err) {
        logToFile('[assessment] could not offer the review', { userId, paperId, error: err.message });
      }
    }

    // "Was this paper useful? How can we make it better?" — 30s later, once per paper. An
    // addition like the review offer: it can never turn a delivered paper into a failure.
    try {
      require('./assessment-feedback.service').scheduleAssessmentFeedback({ paperId, userId, phone });
    } catch (err) {
      logToFile('[assessment] could not schedule the survey', { paperId, error: err.message });
    }

    logToFile('[assessment] delivered', {
      userId, requestId, paperId, questions: questionCount, key, answerKeySent,
    });
    return { status: 'ready', paperId, key, questionCount, answerKeySent };
  } catch (err) {
    const code = err.code || 'UNKNOWN';
    logToFile('[assessment] delivery failed', { userId, requestId, paperId, code, error: err.message });

    // `failed`, deliberately, even though the bytes are safely in R2.
    //
    // It would be tidier to leave the row `ready` and record only the error —
    // the paper does exist. But `status` is not a description of the file, it
    // is the gate on everything downstream: assessment-revision's
    // _loadOwnedPaper refuses any paper that is not `ready` with NOT_READY, and
    // that is the correct answer here. She never received this paper, so
    // offering her a Flow to trim it would be offering to edit something she
    // has never seen. This is the invariant commit 1f44184f was written to
    // establish — "the paper was made, marked delivered, and never sent" — and
    // it stays.
    //
    // What has changed is that the patch MERGES rather than replaces, so
    // file_r2_key (written by buildPaper before any send was attempted)
    // survives. Previously the ready-patch never ran at all on this path, so a
    // failed delivery lost the location of a paper that existed — it could not
    // even be re-sent without regenerating it.
    await _patchPaper(paperId, {
      status: 'failed', error_code: code, error_detail: safeDetail(err),
    });

    await _apologise(phone, code, { userId });
    return { status: 'failed', code, paperId };
  }
}

/**
 * Tell her what happened. Never throws: a failure to deliver the apology is
 * worth a log line and nothing more, because there is no further fallback and
 * the caller's own outcome does not change.
 */
async function _apologise(phone, code, { userId } = {}) {
  try {
    await WhatsAppService.sendMessage(phone, TEACHER_MESSAGE[code] || FALLBACK_MESSAGE);
  } catch (sendErr) {
    logToFile('[assessment] could not even send the apology', { userId, error: sendErr.message });
  }
}

module.exports = {
  process, buildPaper, fileName, TEACHER_MESSAGE, pdfPageCount,
  // For the board-pattern branch, which runs inside buildPaper after this guard.
  _existingPaperFor, PAPER_STALE_MS,
  // For the worker: the row heartbeat, and the hand-back at a deploy.
  touchGeneratingPaper, releasePaperForTakeover,
};
