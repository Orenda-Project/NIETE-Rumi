'use strict';
/**
 * THE WEB CHILD QUIZ — the channel-free service behind /api/internal/wq/*.
 *
 * A child opens the class link on a web page instead of answering WhatsApp
 * messages. Everything here reads and writes the SAME rows the WhatsApp quiz
 * does — quiz_share_codes, quiz_sessions (source 'share_link'), quiz_answers,
 * students — so the teacher's 12-hour report, /quiz counts, the nudge and the
 * hardest-question tallies see a web child exactly like a WhatsApp child. It
 * sends nothing on WhatsApp: no function here calls the WhatsApp service.
 *
 * What is different on the web, and why:
 *   - A web session has no phone (parent_phone NULL). The class-card sender
 *     already skips a missing phone, so nothing is ever sent for one.
 *   - device_ref (server-random, per browser) replaces the phone as "which
 *     handset": it tells a replay on the same phone from one on a sibling's.
 *   - The FIRST finished attempt per child counts (first_completed), so a
 *     replay is practice and cannot raise a class score. WhatsApp keeps its
 *     latest-attempt rule; the report picks the rule per class code (attemptRuleFor).
 *   - The teacher's own preview (a signed `p` token) is stored with
 *     user_id = the teacher — the existing self-test marker — so it never
 *     reaches the roster, the average or the league table.
 *
 * Errors are thrown as WqError {status, body}; the router turns them into
 * responses. No phone number, no child's full name and no free text is logged.
 */
const supabase = require('../../config/supabase');
const { logToFile } = require('../../utils/logger');
const { logEvent } = require('../../utils/structured-logger');
const { normaliseClasses } = require('../../utils/text-format');
const crypto = require('crypto');
const T = require('./web-quiz-token');
const Steps = require('./web-quiz-steps');
const WebItems = require('./web-quiz-items');
const Figure = require('./web-quiz-figure');
const WordHelp = require('./quiz-word-help');
const PictureZoom = require('./web-quiz-picture-zoom');
const Pictures = require('./pictures');
const { pointsAtPicture } = require('./quiz-picture-words');
const { pageTopic } = require('./quiz-child-title');
const GatesV2 = require('./quiz-author-gates-v2');

const { presupposesPicture } = GatesV2;
const Funnel = require('./quiz-funnel');
const { oneAttemptPerChild } = require('./one-attempt-per-child');
const { excludeSelfTests } = require('./teacher-self-test');
const { clampLanguage } = require('../../config/ux-strings');
const { childTeacherLabel } = require('./quiz-teacher-label');
const Roster = require('./web-quiz-roster');
const Identity = require('./web-quiz-identity');
const IdRoster = require('./web-quiz-identity-roster');
const { underWatchRoot } = require('./watch-root');
const Pulse = require('./web-quiz-pulse');
const OrderSeed = require('./web-quiz-order-seed');
const WebQuizBrand = require('../../config/web-quiz-brand');
const { orgName, botName } = require('../../config/branding');
const Art = require('./web-quiz-art-id');
const Tel = require('./web-quiz-telemetry');
const Fast = require('./web-quiz-fast');
const OwnResume = require('./web-quiz-own-resume');
// Reads on the child's request path: a per-attempt deadline + one retry when web_quiz_db_deadline is on.
const { read: dbRead } = require('./web-quiz-db-deadline');

const QUESTIONS_MAX = 15;          // = video-quiz.service QUESTIONS_PER_SESSION
const CHIPS_MAX = 40;
const CHIP_WINDOW_DAYS = 90;
const BOARD_TOP = 7;
const MEDIA_TTL_S = 6 * 60 * 60;
const CODE_RX = /^[A-Z0-9]{4,12}$/;
const SLOT_RX = /^[A-D](,[A-D])*$/;
const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;
const SLOTS = ['A', 'B', 'C', 'D'];

const { WqError } = require('./web-quiz-error');
const fail = (status, error, extra = {}) => { throw new WqError(status, { error, ...extra }); };

function requireOn() {
  if (!T.secret()) fail(503, 'web_quiz_off');
}

const firstName = (name) => String(name || '').trim().split(/\s+/)[0] || '';
const norm = (s) => String(s || '').toLowerCase().normalize('NFKC').replace(/\s+/g, ' ').trim();
const levelFor = (pct) => (pct >= 80 ? 'mastered' : pct >= 60 ? 'developing' : 'needs_practice');
const normSlots = (v) => String(v || '').toUpperCase().replace(/[^A-D]/g, '').split('').sort().join(',');

/** Midnight in Pakistan (UTC+5, no DST) for "today" counts, as an ISO string. */
function pktMidnightIso(now = Date.now()) {
  const local = new Date(now + PKT_OFFSET_MS);
  local.setUTCHours(0, 0, 0, 0);
  return new Date(local.getTime() - PKT_OFFSET_MS).toISOString();
}

// ─── the code ───────────────────────────────────────────────────────────────

const SC_COLS = 'id, code, quiz_id, video_id, teacher_user_id, teacher_name, topic, language, '
  + 'active, expires_at, invited_by_student_id, parent_share_code_id';

/**
 * Resolve a class code or a friend's challenge code. A challenge code collapses
 * to its PARENT (the teacher's code), exactly as resolveInvite does for
 * WhatsApp, so the child counts toward the same class report. A code with a
 * parent and NO inviter is a "watch another video" code (web-quiz-videos.js):
 * it plays its own video quiz, so it is not collapsed.
 */
async function resolveCode(rawCode) {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!CODE_RX.test(code)) fail(404, 'not_found');
  // web_quiz_challenge_early (the hub's switch cache, never a read of its own): the parent code rides this read, along
  // the parent_share_code_id foreign key, so a challenge code makes one read, not two. Off: today's two.
  const withParent = require('./web-quiz-hub-flags').nowOf('challengeEarly');
  const { data: got, error } = await dbRead('resolveCode:quiz_share_codes:1', (db) => db.from('quiz_share_codes').select(withParent ? `${SC_COLS}, parent:parent_share_code_id(${SC_COLS})` : SC_COLS).eq('code', code).maybeSingle());
  if (error) fail(502, 'db_unavailable');
  if (!got) fail(404, 'not_found');
  let sc = got;
  let carried; // the parent row the read carried (null: none), undefined when it did not ask
  if (withParent) { const { parent: p, ...own } = got; sc = own; carried = p === undefined ? undefined : p; }
  const lang = clampLanguage(sc.language);
  // The same test beginFromCode applies to the code that was used.
  if (!sc.active || (sc.expires_at && new Date(sc.expires_at) < new Date())) fail(410, 'expired', { lang });
  let parent = sc;
  if (sc.parent_share_code_id && sc.invited_by_student_id && carried !== undefined) {
    if (carried) parent = carried;
  } else if (sc.parent_share_code_id && sc.invited_by_student_id) {
    const { data: p } = await dbRead('resolveCode:quiz_share_codes:2', (db) => db.from('quiz_share_codes').select(SC_COLS).eq('id', sc.parent_share_code_id).maybeSingle());
    if (p) parent = p;
  }
  return {
    code, lang, row: sc, parent,
    shareCodeId: parent.id,
    quizId: parent.quiz_id || sc.quiz_id,
    teacherUserId: parent.teacher_user_id,
    invitedByStudentId: sc.invited_by_student_id || null,
    moreVideosOf: sc.parent_share_code_id && !sc.invited_by_student_id ? sc.parent_share_code_id : null,
  };
}

// ─── questions ──────────────────────────────────────────────────────────────

const Q_COLS = 'id, external_id, sort_order, question_text, option_a, option_b, option_c, option_d, '
  + 'correct_option, explanation, option_feedback, media, render_pattern';

/**
 * A question the page can play. A stem that sends the child to a picture
 * ("Look at the pictures. Which one is a leaf?") needs one: the row's own
 * picture file, a figure, or picture options. Without any, the child would be
 * asked about a picture that is not there, so the web quiz leaves it out and
 * the score counts only the questions that were played.
 */
function hasPicture(q) {
  const m = (q && q.media) || {};
  const w = m.web && typeof m.web === 'object' ? m.web : {};
  if (questionImageOf(m)) return true;
  if (Array.isArray(m.option_images) && m.option_images.some(Boolean)) return true;
  if (Array.isArray(w.options) && w.options.some((o) => o && (o.pic || o.img))) return true;
  // Options that are pictures themselves (emoji, no letter or digit): today's WhatsApp picture question.
  const texts = [q.option_a, q.option_b, q.option_c, q.option_d].map((t) => String(t == null ? '' : t).trim()).filter(Boolean);
  if (texts.length >= 2 && texts.every((t) => !/[\p{L}\p{N}]/u.test(t))) return true;
  // Last, because it draws: a figure counts only if it actually draws (what E2 would send).
  try { return Boolean(Figure.figureFor(q)); } catch { return false; }
}

function playable(q) {
  const web = WebItems.webPayload(q);
  const stem = (web && web.text) || (q && q.question_text) || '';
  // A stem that points at a picture ("look at the picture") or supposes one ("if a diagram
  // shows…", the authoring gate's own rule) is not played without that picture: quizzes written
  // before the gate still carry such stems.
  return !(pointsAtPicture(stem) || presupposesPicture(stem)) || hasPicture(q);
}

/**
 * A word_blank that is not the question asked (quiz-author-gates-v2 WORD_BLANK_NOT_ASKED /
 * WORD_BLANK_NOT_A_WORD): 318 of 392 production items hide a letter of a word the question treats
 * as whole, or hold a sentence. Gates v2, web only: the picture goes; a stem that stands on its own
 * then plays as text, one that needs the picture is left out by playable(). Never below
 * WORD_BLANK_FLOOR playable items — then the quiz plays as today, logged.
 */
const WORD_BLANK_FLOOR = 3;
function wrongWordBlank(row) {
  const fig = row && row.media && row.media.figure;
  if (!fig || String(fig.type || '').toLowerCase() !== 'word_blank') return false;
  const options = [row.option_a, row.option_b, row.option_c, row.option_d].filter((o) => o != null && String(o).trim() !== '');
  const correct = 'ABCD'.indexOf(String(row.correct_option || '').trim().toUpperCase().charAt(0));
  const q = { question: row.question_text || '', options, correct_index: correct >= 0 ? correct : null, figure: fig };
  return GatesV2.questionErrors(q, 0, { language: (row.media && row.media.language) || undefined })
    .some((e) => /WORD_BLANK_NOT_(ASKED|A_WORD)/.test(e));
}
function withoutFigure(row) {
  const media = { ...row.media };
  delete media.figure;
  delete media.question_image;
  if (media.web && typeof media.web === 'object' && media.web.figure) { media.web = { ...media.web }; delete media.web.figure; }
  return { ...row, media };
}
async function withoutWrongWordBlanks(quizId, served, out, { log = false } = {}) {
  if (!served.some(wrongWordBlank)) return out;
  if (!(await GatesV2.refreshFlag())) return out;
  const wrong = new Set(served.filter(wrongWordBlank).map((q) => q.id));
  const fixed = served.map((q) => (wrong.has(q.id) ? withoutFigure(q) : q)).filter(playable);
  if (fixed.length < WORD_BLANK_FLOOR) {
    if (log) logEvent('web_quiz.word_blank_kept', { quizId, n: wrong.size, served: out.length });
    return out;
  }
  if (log) {
    const kept = new Set(fixed.map((q) => q.id));
    logEvent('web_quiz.word_blank_hidden', {
      quizId, hidden: [...wrong].filter((id) => !kept.has(id)), text_only: [...wrong].filter((id) => kept.has(id)),
    });
  }
  return fixed;
}

// An evening round's rows carry media.round (and round_key): it serves its 'lesson' and 'recall' items only.
const ROUND_SERVED = new Set(['lesson', 'recall']);
/**
 * The rows a quiz may serve: every row, except on an evening round, where a row it marked anything else (an item whose
 * key is held, or dropped by the key review) is never served: not on the page, not at the start, the answers or the
 * finish, all of which read through here. Any other quiz: the same array.
 */
function servableRows(rows) {
  if (!rows.some((q) => q && q.media && (q.media.round != null || q.media.round_key != null))) return rows;
  return rows.filter((q) => q && q.media && ROUND_SERVED.has(q.media.round));
}

/** The quiz's questions in the order a WhatsApp child gets them, capped like a session; only playable ones. */
async function loadQuestions(quizId, { log = false } = {}) {
  // Each row carries its review statuses in the same request, so a question a reviewer held is not served even from
  // a link sent before the review (bd-g2baes.3). The embed unreadable → the plain read, every row, logged.
  const Keys = require('./quiz-key-review.service');
  const read = (cols) => dbRead('loadQuestions:quiz_questions:1', (db) => db.from('quiz_questions').select(cols)
    .eq('quiz_id', quizId).order('external_id', { ascending: true }).order('sort_order', { ascending: true }));
  let { data, error } = await read(`${Q_COLS}, ${Keys.REVIEW_EMBED}`);
  if (error) {
    logEvent('quiz_keys.serve_hold_unread', { quizId, channel: 'web', error: error.message || String(error) });
    ({ data, error } = await read(Q_COLS));
  }
  if (error) fail(502, 'db_unavailable');
  const reviewed = Keys.servedAfterReview(data || []);
  if (log && reviewed.held.length) logEvent('quiz_keys.serve_held_skipped', { quizId, channel: 'web', n: reviewed.held.length, qids: reviewed.held });
  const rows = servableRows(reviewed.rows);
  // One ordering rule for both channels (transcript bank by sort_order, video
  // bank legacy-first) — the WhatsApp engine's own function.
  const { orderForSession } = require('./video-quiz.service');
  const served = orderForSession(rows).slice(0, QUESTIONS_MAX);
  let out = served.filter(playable);
  out = await withoutWrongWordBlanks(quizId, served, out, { log });
  if (log && out.length < served.length) {
    const qids = served.filter((q) => !playable(q)).map((q) => q.id);
    logEvent('web_quiz.unplayable_skipped', { quizId, n: qids.length, qids, served: out.length });
  }
  return out;
}

function mediaUrl(code, qid, k) {
  return `/api/wq/media/${code}/${qid}?k=${k}`;
}

/**
 * The picture file behind `img` and E10 ?k=q. Never media.question_card: that is
 * the WhatsApp card, the stem and the lettered options painted into a PNG in
 * display order; on the page the stem and options are already text, so the
 * card repeated them and its letters could disagree with the buttons. A figure
 * question's own PNG (question_image) is the drawing only.
 */
function questionImageOf(media) {
  const m = media || {};
  // A picture the review judged misleading (Figure.pictureHidden) is not shown: the
  // question plays on its text, or, when its stem sends the child to the picture, is
  // left out like any picture question with no picture (playable).
  if (Figure.pictureHidden(m)) return null;
  if (m.question_image) return m.question_image;
  // The grid is WhatsApp's collage of the picture OPTIONS ("1. word" painted
  // under each). When the options carry their own pictures the page shows those
  // as the answer tiles, so the grid would show every option twice.
  const ownPictures = Array.isArray(m.option_images) && m.option_images.some(Boolean);
  return ownPictures ? null : m.grid || null;
}

function optionImageOf(media, i) {
  const list = (media && media.option_images) || null;
  return Array.isArray(list) ? list[i] || null : null;
}

const mediaLang = (m) => clampLanguage(m && m.language);

/** The v2 item's picture for this slot (media.web.options[].pic), if any. */
function webOptionPic(media, slot) {
  const opts = media && media.web && Array.isArray(media.web.options) ? media.web.options : null;
  const o = opts ? opts.find((x) => x && x.slot === slot) : null;
  return o && o.pic ? o.pic : null;
}

function feedbackFor(q, i) {
  const fb = q.option_feedback;
  const wrong = fb && typeof fb === 'object' ? fb.wrong : null;
  const v = wrong ? wrong[String(i)] : null;
  // Stored for WhatsApp ("C) Good try! … The correct answer is B) …"): the page keeps the mix-up
  // and the reason only — its letters differ, it names the answer itself, and never praises a miss.
  const clean = typeof v === 'string' ? require('./web-quiz-feedback').cleanWrongFeedback(v) : '';
  return clean || null;
}

/**
 * The options in the ONE order every other surface shows them in — the
 * WhatsApp quiz, the question card's letters, the teacher's PDF answer key
 * (video-quiz-render displayOrder: the stored media.display_order, else the
 * same seeded shuffle). Each option keeps its stored slot, so the answer key,
 * the feedback and the media links are untouched. Options the render module
 * counts differently from this payload keep the stored order.
 */
function inDisplayOrder(q, options) {
  try {
    const render = require('./video-quiz-render.service');
    const order = render.displayOrder(q, render.optionLabels(q));
    if (order.length !== options.length) return options;
    return order.map((k) => options[k]);
  } catch (e) {
    logToFile('⚠️ web-quiz: display order unavailable, stored order kept', { error: e.message });
    return options;
  }
}

function questionPayload(row, i, code, audio, zoom) {
  // A figure's own A-D part names become P-S everywhere the page shows them.
  const q = Figure.withPartLetters(row);
  const options = [];
  [q.option_a, q.option_b, q.option_c, q.option_d].forEach((text, idx) => {
    if (text == null || String(text).trim() === '') return;
    const o = { slot: SLOTS[idx], text: String(text) };
    if (optionImageOf(q.media, idx)) {
      // Near-identical pictures are served cropped to where they differ (web-quiz-picture-zoom).
      o.img = mediaUrl(code, q.id, SLOTS[idx]) + (zoom ? '&z=1' : '');
      const name = Figure.pictureOptionName(text);
      o.text = name || '';
      if (name) o.name = name;
    }
    const pic = webOptionPic(q.media, SLOTS[idx]);
    if (pic) o.pic = pic;
    const fb = feedbackFor(q, idx);
    if (fb) o.fb = fb;
    options.push(o);
  });
  // Today's WhatsApp picture question sends its options as emoji (🌸 🍃 🌰 🥕).
  // On the page each becomes a colour picture tile, unnamed: the picture is the option.
  const nouns = options.map((o) => (o.img || o.pic ? null : Pictures.emojiNoun(o.text)));
  if (options.length >= 2 && nouns.every(Boolean)) {
    options.forEach((o, k) => { o.pic = { kind: 'pictogram', name: nouns[k], unnamed: true }; });
  }
  const out = {
    qid: q.id, i: i + 1, text: q.question_text || '', pattern: q.render_pattern || null,
    options: inDisplayOrder(q, options), correct_slot: normSlots(q.correct_option), why: q.explanation || null,
  };
  if (out.correct_slot.includes(',')) out.multi = true;
  // SCHEMA_v2: a web item (media.web) carries its own type/options/key; absent = today's question.
  const web = WebItems.webPayload(q);
  if (web) {
    Object.assign(out, web);
    (out.options || []).forEach((o) => {
      if (o && typeof o.fb === 'string') {
        const clean = require('./web-quiz-feedback').cleanWrongFeedback(o.fb);
        if (clean) o.fb = clean; else delete o.fb;
      }
    });
  }
  if (questionImageOf(q.media)) out.img = mediaUrl(code, q.id, 'q');
  const figure = Figure.figureFor(q);
  if (figure) {
    const { src, ...rest } = figure;
    out.figure = src ? { ...rest, url: mediaUrl(code, q.id, 'q') } : rest;
  }
  if (audio && audio[q.id]) out.audio = audio[q.id];
  // Last, after anything that fills options: picture options become drawings.
  Figure.drawOptionPics(out.options, mediaLang(q.media));
  if (Array.isArray(out.left)) out.left = Figure.drawOptionPics(out.left.map((l) => ({ ...l })), mediaLang(q.media));
  return out;
}

/**
 * bd-0q8b4x — short Urdu meanings under hard English words (media.word_help), as `words`
 * on each question, only while app_settings quiz_word_help is on (and, with
 * quiz_word_help_lot, only for the class links the lot puts in the help half). Off: nothing added.
 */
async function withWordHelp(rows, payloads, shareCodeId) {
  if (!rows.some((r) => r && r.media && Array.isArray(r.media.word_help))) return payloads;
  const f = await require('./quiz-word-help-flag').readFlag();
  payloads.forEach((p, i) => {
    const words = WordHelp.servedWords(rows[i], { ...f, shareCodeId });
    if (words) p.words = words;
  });
  return payloads;
}

const Round = () => require('./web-quiz-evening-round');

/**
 * The questions THIS sitting plays: the quiz's served set, for everyone; for an evening round, the child's own set
 * (web-quiz-evening-round selectRoundItems: 5 lesson items + the 2 recall items whose originals this child missed).
 * The one seam a per-child item set plugs into (start order, answers, finish), so the three never disagree about what
 * a child was asked. `session` carries id (the recall tie-break's seed), student_id, and from roundSitting round_plain
 * and round_skip. Any other quiz: the same array.
 */
function sittingQuestions(questions, session) {
  const s = session || {};
  if (s.round_plain) return questions;
  return Round().selectRoundItems(questions, { studentId: s.student_id || null, seed: s.id ? OrderSeed.seedOf(s.id) : null, skip: s.round_skip || null });
}

/**
 * How many questions a sitting serves, for the page to name. An evening round ships its whole pool (the start's order
 * picks the child's set from it) but serves the child's set, 5 + 2, while that order can reach the page (roundSitting's
 * gate); `k` (the link's chip) is the child it names. Any other quiz, or a round with both switches off: every question.
 * Pure; `f` is the hub's switches, already read.
 */
function servedCount(questions, f, shareCodeId, k) {
  if (!Round().roundFields(questions) || (!OrderSeed.onFor(f, shareCodeId) && !f.eveningRound)) return questions.length;
  return Round().selectRoundItems(questions, { k: k || null }).length;
}

/**
 * The session the seam needs, for an evening round's questions only (any other quiz: `s` as it is, nothing read).
 * The round's own set holds only while the start reply can carry it to the page (web_quiz_order_seed, or this link in
 * web_quiz_order_seed_pct's arm, or web_quiz_evening_round on, see orderRows; `s.share_code_id` names the link at start,
 * answers and finish alike); with all off a round plays as an ordinary quiz everywhere, as the page does.
 * A named child's sitting also carries round_skip: the lesson items they answered right earlier today
 * (web-quiz-evening-round-seen; bounded by the session's own start, so start, answers and finish read the same).
 */
async function roundSitting(rows, s) {
  if (!Round().roundFields(rows || [])) return s;
  const f = await require('./web-quiz-hub-flags').flags();
  if (!OrderSeed.onFor(f, s.share_code_id) && !f.eveningRound) return { ...s, round_plain: true };
  if (!s.student_id || s.user_id) return s;
  const skip = await require('./web-quiz-evening-round-seen').rightEarlierToday({
    sessionId: s.id, studentId: s.student_id, createdAt: s.created_at, roundQuizId: s.quiz_id, rows,
  });
  return skip.size ? { ...s, round_skip: skip } : s;
}

/**
 * "Done for tonight!" (web_quiz_evening_round on, an evening round, a named child): the child already finished this
 * round (`priorP`: the start's own earlier-finish lookup, so nothing more is read), or the child's set would be EMPTY
 * now, every lesson item answered right earlier today and no recall item in the round (evening round roundSetEmpty).
 * The start then answers { round_done_for_tonight: true, class_link_code, round_code } and opens no sitting, so answers
 * and finish never see the child (the page names the two codes on its own line). A round with a recall item never
 * empties and reads nothing more; else the seam's same-day read, bounded by now. Returns those codes (the page logs
 * web_quiz.round_done_for_tonight with them when it shows the words: one line per refusal, never two). Off, any other
 * quiz, a failed read: null.
 */
async function doneForTonight(ctx, studentId, rowsP, priorP = null) {
  const f = await require('./web-quiz-hub-flags').flags();
  if (!f.eveningRound) return null;
  const got = await rowsP;
  const rows = (got && got.rows) || [];
  const fields = Round().roundFields(rows);
  if (!fields) return null;
  const codes = { class_link_code: fields.class_link_code, round_code: fields.round_code };
  // A round is played once: a child with a finished sitting on it gets no second one.
  if (await Promise.resolve(priorP).catch(() => null)) return codes;
  if (!Round().roundCanEmpty(rows)) return null;
  const sitting = await roundSitting(rows, { id: null, student_id: studentId, user_id: null, quiz_id: ctx.quizId, created_at: new Date().toISOString() });
  if (sitting.round_plain || !Round().roundSetEmpty(rows, { skip: sitting.round_skip })) return null;
  return codes;
}

// Is this quiz an evening round? (meta.source, set when the round's row is written and never changed): one small read
// of the quiz row, no columns but the id, kept per quiz for the process; bounded.
const ROUND_QUIZZES = new Map();
const ROUND_QUIZZES_MAX = 5000;
async function isRoundQuiz(quizId) {
  if (ROUND_QUIZZES.has(quizId)) return ROUND_QUIZZES.get(quizId);
  const { data, error } = await dbRead('orderRows:quizzes:round', (db) => db.from('quizzes').select('id')
    .eq('id', quizId).eq('meta->>source', Round().ROUND_SOURCE).maybeSingle());
  if (error) throw new Error(error.message || String(error));
  if (ROUND_QUIZZES.size >= ROUND_QUIZZES_MAX) ROUND_QUIZZES.delete(ROUND_QUIZZES.keys().next().value);
  ROUND_QUIZZES.set(quizId, Boolean(data));
  return Boolean(data);
}

/**
 * The questions the start reply's order is made from, read beside the session insert: { rows, seeded }, or null
 * (the start reply is today's). Two gates, each its own boolean: `round` (web_quiz_evening_round on and this quiz an
 * evening round: its child's set must reach the page whatever the seed switch says; unseeded unless the seed is on) and
 * `seeded` (web_quiz_order_seed, or this link in web_quiz_order_seed_pct's on arm (OrderSeed.onFor); the hub's switch
 * read, cached: every quiz its own order). Neither: nothing read beyond the round check. A failed read: null.
 */
async function orderRows(quizId, shareCodeId) {
  try {
    const f = await require('./web-quiz-hub-flags').flags();
    const round = Boolean(f.eveningRound) && await isRoundQuiz(quizId);
    const seeded = OrderSeed.onFor(f, shareCodeId);
    if (!round && !seeded) return null;
    return { rows: await loadQuestions(quizId), seeded };
  } catch (e) {
    logToFile('⚠️ web-quiz: sitting order unavailable, the quiz order kept', { error: e.message });
    return null;
  }
}

/**
 * The start reply's order: the sitting's own (web-quiz-order-seed.js) { order, seed, pinned }, or for an unseeded round
 * the child's set in the round's own order (options where they are); null (today's). `set` = the sitting's questions.
 */
async function sittingOrderOf(rowsP, session) {
  const got = await rowsP;
  if (!got) return null;
  const sitting = await roundSitting(got.rows || [], session);
  const rows = sittingQuestions(got.rows || [], sitting);
  if (!rows.length) return null;
  const swap = swapCounts(got.rows, sitting, rows);
  if (!got.seeded) return { order: { q: rows.map((q) => q.id), o: {} }, seed: null, pinned: 0, set: rows, swap };
  return { ...OrderSeed.sittingOrder(rows, rows.map((q, i) => questionPayload(q, i, '', {}, null)), session.id), set: rows, swap };
}

/** round_started's swap counts: items of the child's set left out as answered right today, and how many could not be
 * refilled (only when there are any). */
function swapCounts(all, sitting, set) {
  if (!sitting.round_skip) return {};
  const unswapped = sittingQuestions(all, { ...sitting, round_skip: null });
  const nSwapped = unswapped.filter((q) => sitting.round_skip.has(q.id) && !set.includes(q)).length;
  const nShort = Math.max(0, unswapped.length - set.length);
  return { ...(nSwapped ? { n_swapped: nSwapped } : {}), ...(nShort ? { n_short: nShort } : {}) };
}
const orderFields = (ord) => (ord ? { order: ord.order } : {});
const orderEvent = (ord) => (ord && ord.seed != null ? { order_seed: ord.seed, pinned_n: ord.pinned, order_algo: OrderSeed.ALGO } : {});
// session_started.order_arm (all | pct | off): the link's arm while either order switch is set, so the canary's on-arm
// share is read from the events; neither set: no field (today's event). The hub's cached switch read; a failure: none.
async function orderArm(shareCodeId) {
  try {
    const arm = OrderSeed.armOf(await require('./web-quiz-hub-flags').flags(), shareCodeId);
    return arm ? { order_arm: arm } : {};
  } catch { return {}; }
}

/** The sibling media helpers (read-aloud clips, lesson video); absent or failing = no audio / no video, never an error. */
function mediaHelpers() {
  try { return require('./web-quiz-media'); } catch { return null; }
}

// ─── the class's name chips ────────────────────────────────────────────────

/**
 * A child's own code under the watch root (a class-less child's quiz after a video), or the root code itself: no class,
 * so no classmates. The root (app_settings VALUE web_quiz_watch_root, the key the videos module mints under) comes in
 * the page's own identity-mode settings read, so no code pays a read for it; no root = today's page. A failed read may
 * hide a root, so it fails closed: every code is treated as no class (only its own players, no roster).
 */
async function isWatchCode(ctx) {
  const { root, unreadable } = await IdRoster.watchRootState();
  if (unreadable) return true;
  if (!root) return false;
  if (ctx.moreVideosOf === root || ctx.shareCodeId === root) return true;
  // deeper: a watch child's lesson code, a friend's code under it, ... (by ancestry; once per request)
  if (!watchMemo.has(ctx)) {
    const rows = [ctx.row, ctx.parent].filter((r) => r && r.id);
    watchMemo.set(ctx, rows.length ? underWatchRoot(rows, root, readCodeParents).then((u) => u.size > 0) : Promise.resolve(false));
  }
  return watchMemo.get(ctx);
}
const watchMemo = new WeakMap();
// board()'s own guard: as isWatchCode, but an unreadable root is read once more first (past the 30 s a failed read is
// kept), so a blip does not close every class's table; still unreadable: treated as the watch quiz (fails closed).
async function watchBoard(ctx) {
  if ((await IdRoster.watchRootState()).unreadable && (await IdRoster.watchRootState(Date.now(), { retryFailed: true })).unreadable) return true;
  return isWatchCode(ctx);
}
async function readCodeParents(ids) {
  const { data, error } = await dbRead('watchRoot:quiz_share_codes', (db) => db.from('quiz_share_codes').select('id, parent_share_code_id').in('id', ids));
  if (error) throw new Error(error.message);
  return data || [];
}

/**
 * Children who played THIS teacher's links in the last 90 days (not invited
 * friends, not the teacher's own runs), most recent first, capped at 40.
 * Internal rows carry studentId; the public chip never does.
 */
async function classChips(ctx) {
  const since = new Date(Date.now() - CHIP_WINDOW_DAYS * 86400000).toISOString();
  // A watch code's teacher is the watch root's: its other codes are strangers, so only this code's own players; the
  // root code itself is no class at all. Every other code of that teacher leaves the watch children's codes out.
  // One settings read for the whole call: a failed read is no class (a later good read must not open the pool).
  const { root, unreadable } = await IdRoster.watchRootState();
  if (root && ctx.shareCodeId === root) return [];
  const watch = unreadable || await isWatchCode(ctx);
  const { data: codes } = watch ? { data: [] } : await dbRead('classChips:quiz_share_codes:1', (db) => {
    const q = db.from('quiz_share_codes').select(root ? 'id, parent_share_code_id' : 'id')
      .eq('teacher_user_id', ctx.teacherUserId).is('invited_by_student_id', null).gte('created_at', since);
    return (root ? q.or(`parent_share_code_id.is.null,parent_share_code_id.neq.${root}`) : q).limit(200);
  });
  const deep = root && (codes || []).length ? await underWatchRoot(codes, root, readCodeParents) : new Set();
  const ids = (codes || []).filter((c) => c.id === root || !deep.has(c.id)).map((c) => c.id);   // the root's own old finishes stay, as today
  if (!ids.includes(ctx.shareCodeId)) ids.push(ctx.shareCodeId);
  const { data: sessions } = await dbRead('classChips:quiz_sessions:1', (db) => db.from('quiz_sessions')
    .select('student_id, student_name, user_id, created_at, share_code_id')
    .in('share_code_id', ids).is('invited_by_student_id', null).not('student_id', 'is', null)
    .gte('created_at', since).order('created_at', { ascending: false }).limit(500));
  const seen = new Set();
  const chips = [];
  // A phone remembers the chip it was given on an earlier link of this teacher;
  // chips are minted per code, so keep every code's chip for the child as an alias.
  const aliases = new Map();
  for (const s of sessions || []) {
    if (!s.student_id || !s.share_code_id) continue;
    if (!aliases.has(s.student_id)) aliases.set(s.student_id, new Set());
    aliases.get(s.student_id).add(T.chipId(s.share_code_id, s.student_id));
  }
  for (const s of excludeSelfTests(sessions || [], ctx.teacherUserId)) {
    if (!s.student_id || seen.has(s.student_id)) continue;
    seen.add(s.student_id);
    const first = firstName(s.student_name);
    if (!first) continue;
    chips.push({ chip: T.chipId(ctx.shareCodeId, s.student_id), first, animal: T.animalFor(s.student_id), studentId: s.student_id, name: s.student_name,
      aliases: aliases.get(s.student_id) || new Set() });
    if (chips.length >= CHIPS_MAX) break;
  }
  return chips;
}

const publicChip = (c) => ({ chip: c.chip, first: c.first, animal: c.animal });

/** A roster child as a public chip: first name and animal, the class label only when it tells two classes apart. */
function rosterChip(ctx, { kid, label }, one = null) {
  const c = { chip: T.chipId(ctx.shareCodeId, kid.id), first: firstName(Roster.displayName(kid, ctx.lang)), animal: T.animalFor(kid.id) };
  if (label) c.cls = label;
  // Two children of the class share this first name: the roll number tells the child which card is theirs.
  const twin = one && one.kids.some((k) => k.id !== kid.id && norm(firstName(Roster.displayName(k, ctx.lang))) === norm(c.first));
  if (twin && kid.roll_number != null) c.roll = Number(kid.roll_number);
  return c;
}

// ─── live counts ────────────────────────────────────────────────────────────

// A child's page never gets a class count under 5 ("1 in your class played today" tells the next child who): under 5
// the boot sends class_today 0 and no now, so the page draws neither line. The ICT-wide count is not a class count.
const CLASS_COUNT_FLOOR = 5;
function childLive(counts, now) {
  return { ...counts, class_today: counts.class_today >= CLASS_COUNT_FLOOR ? counts.class_today : 0, ...(now >= CLASS_COUNT_FLOOR ? { now } : {}) };
}

async function liveCounts(ctx, { together = false } = {}) {
  const since = pktMidnightIso();
  const out = { class_today: 0, ict_today_floor: 0 };
  const classToday = () => dbRead('liveCounts:quiz_sessions:1', (db) => db.from('quiz_sessions').select('student_id, user_id, status, completed_at, created_at')
    .eq('share_code_id', ctx.shareCodeId).is('invited_by_student_id', null).eq('status', 'completed').gte('completed_at', since));
  const ictToday = () => dbRead('liveCounts:quiz_sessions:2', (db) => db.from('quiz_sessions').select('id', { count: 'exact', head: true })
    .eq('source', 'share_link').eq('status', 'completed').is('user_id', null).gte('completed_at', since));
  try {
    // Fast first page: both counts at once; each lands exactly as it would one after the other (a failed first count
    // leaves both at 0, a failed second keeps the first).
    const both = together ? Promise.allSettled([classToday(), ictToday()]) : null;
    const settled = (i) => both.then((r) => (r[i].status === 'fulfilled' ? r[i].value : Promise.reject(r[i].reason)));
    const { data } = await (both ? settled(0) : classToday());
    out.class_today = oneAttemptPerChild(excludeSelfTests(data || [], ctx.teacherUserId)).length;
    const { count } = await (both ? settled(1) : ictToday());
    out.ict_today_floor = count || 0;
  } catch (e) {
    logToFile('⚠️ web-quiz: live counts unavailable', { error: e.message });
  }
  return out;
}

// ─── E2 the quiz ────────────────────────────────────────────────────────────

const QUIZ_MEDIA_CACHE_MS = 5 * 60 * 1000;
// A pending page asks for its late clips every 5 s when each question is written as it is done (web-quiz-audio-each-flag.js).
const LATE_FAST_MS = 5000;
const QUIZ_MEDIA_CACHE_MAX = 500;
const quizMediaCache = new Map();

/** E2, timed: one web_quiz.getquiz_timing line per call (steps, total). */
function getQuiz(code, opts = {}) {
  return Steps.run('getquiz', {}, (mark) => getQuizTimed(code, opts, mark));
}

// The class heading for a code (null until a child has finished): the report's, so the page names the class as the
// teacher's own texts do. A "watch another video" code is named after the class code it came from; a class-less
// child's watch code has no class to name.
async function classLabel(ctx) {
  try {
    if (await isWatchCode(ctx)) return null;
    const cls = await require('./video-quiz-report.service').loadClassRows(ctx.moreVideosOf || ctx.shareCodeId);
    return (cls && cls.className) || null;
  } catch { return null; }
}

async function getQuizTimed(code, { p, k } = {}, mark = () => {}) {
  requireOn();
  // web_quiz_page_warm (never waited for): every page switch's read starts now beside the code's, and the fast page is
  // decided once they answered (a cold cache no longer drops it); off, the switches are read where each is used.
  const warm = require('./web-quiz-page-warm').onNow() ? require('./web-quiz-page-warm').touch() : null;
  let fast = warm ? false : Fast.on();
  // app_settings web_quiz_class_doors (30 s cache, fails closed), read beside the code: the edge opens the class table
  // and the league in the link's language only when the answer says so.
  const classDoors = require('./web-quiz-class-doors-flag').on().catch(() => false);
  const ctx = await resolveCode(code);
  // web_quiz_challenge_early: a friend's challenge starts the challenger's score now, beside the page's own reads, and it
  // is awaited where today's code reads it (a failure surfaces there, as today)
  const challengeP = ctx.invitedByStudentId && require('./web-quiz-hub-flags').nowOf('challengeEarly') ? Fast.early(challengeOf(ctx)) : null;
  if (warm) { await warm; fast = Fast.on(); }
  mark('resolve', { shareCodeId: ctx.shareCodeId });
  // A grown-up's chosen language for the child the link's chip names (web-quiz-quiz-lang.js, web_quiz_return_lang):
  // started now beside the reads below, only with a chip; it never fails the quiz.
  const childLang = k ? require('./web-quiz-quiz-lang').field(ctx, k).catch(() => ({})) : null;
  // Fast first page (web_quiz_fast): every read below that needs only the resolved code starts now, beside the
  // questions, and is awaited where today's code reads it; off, each one starts there as today.
  // web_quiz_link_together: the quiz row is read once, for the page and for the class resolution
  const quizRowP = fast && require('./web-quiz-hub-flags').linkTogetherNow()
    ? Fast.early(dbRead('getQuizTimed:quizzes:1', (db) => db.from('quizzes').select('id, topic, grade, subject, language, meta, video_id, list_id').eq('id', ctx.quizId).maybeSingle()))
    : null;
  const pre = fast ? {
    idn: Fast.early(identityV2(ctx, quizRowP ? { quizP: quizRowP.then((r) => (r && r.data) || null) } : undefined)),
    label: Fast.early(classLabel(ctx)),
    live: Fast.early(liveCounts(ctx, { together: true })),
    brand: Fast.early(WebQuizBrand.resolveBrandKey({ db: supabase, orgName, botName })),
    nav: Fast.early(require('./web-quiz-hub-flags').pageNav()),
    rt: Fast.early(Tel.flag()),
    ui: Fast.early(require('./web-quiz-ur-polish').ui()),
    ask: Fast.early(require('./web-quiz-invite-ask').mode()),
  } : null;
  const got = (key, start) => (pre ? pre[key] : start());
  if (pre) pre.boot = Fast.early(pre.idn.then((idn) => (idn ? identityBoot(ctx, idn) : null)));
  // web_quiz_class_pic_early: the class picture's facts start now, with the code row resolved above and the class the
  // identity works out (a resolution that failed or was not made: the facts resolve it themselves, as today)
  const picP = pre && require('./web-quiz-hub-flags').nowOf('classPicEarly')
    ? require('./web-quiz-class-pic').early(ctx, { classP: pre.idn.then((idn) => (idn && !idn.invited && idn.resolved !== NONE_CLASS ? idn.resolved : null), () => null) })
    : null;
  const [questions, { data: quizRow }] = await Promise.all([
    loadQuestions(ctx.quizId, { log: true }),
    quizRowP || dbRead('getQuizTimed:quizzes:1', (db) => db.from('quizzes').select('id, topic, grade, subject, language, meta, video_id, list_id').eq('id', ctx.quizId).maybeSingle()),
  ]);
  mark('questions');
  // A storybook the teacher sent (story-teacher.service, web_quiz_stories_teacher) has no questions: the page joins the
  // child and opens the book. Any other quiz with none is the 404 it always was.
  const story = questions.length ? null : await require('./story-teacher.service').storyForQuiz(quizRow, ctx);
  if (!questions.length && !story) fail(404, 'no_questions');
  // The language the quiz's clips are recorded in (the row's, else its questions' script).
  const voiceLang = clampLanguage(require('./web-quiz-publish.service').quizLanguage(quizRow, questions));
  // A library lesson's page speaks the lesson's language, never its class code's: a lesson code minted in
  // the class's language before videos/start took the lesson's is corrected here (the library hands its
  // known codes straight to the page, so this is the one place every such code passes through).
  if (ctx.moreVideosOf && voiceLang !== ctx.lang) {
    logEvent('web_quiz.lesson_code_relabeled', { shareCodeId: ctx.shareCodeId, quizId: ctx.quizId, from: ctx.lang, to: voiceLang });
    ctx.lang = voiceLang;
    supabase.from('quiz_share_codes').update({ language: voiceLang }).eq('id', ctx.row.id)
      .then(({ error }) => { if (error) logToFile('⚠️ web-quiz: could not correct a lesson code\'s language', { error: error.message }); }, () => {});
  }
  const helpers = mediaHelpers();
  let audio = {};
  let video = null;
  // One voice per quiz (web-quiz-one-voice-flag.js): no recorded person's voice beside the quiz voice. Its clips are
  // in their own slot (meta.web_one): the page is served from it, and meta.web is left as it is. Read in the page's
  // own settings read (web-quiz-identity-roster.js), so the switch costs the page no read.
  // The plan as it applies to this quiz (its language): null keeps today's voice, as with the switch off.
  const oneVoice = story ? null : require('./web-quiz-one-voice-flag').forQuiz(await IdRoster.oneVoicePlan(), ctx.quizId, voiceLang);
  const quizMeta = (quizRow && quizRow.meta) || {};
  const audioMeta = oneVoice ? { ...quizMeta, web: quizMeta.web_one || {} } : quizMeta;
  // The signed media of a code are reused for 5 minutes (they live 6 h): the library's prefetch and
  // the tap that follows it, or a class opening the same link together, sign them once. The key is
  // everything the links are made from, so new clips or edited questions are signed at once.
  const mediaKey = require('crypto').createHash('sha1').update(JSON.stringify([
    ctx.code, ctx.quizId, ctx.parent.video_id || (quizRow && quizRow.video_id) || null,
    audioMeta.web || null,   // the slot the page is served from (meta.web_one with one voice)
    questions.map((q) => [q.id, q.question_text, q.media || null]),
    ...(oneVoice ? ['one_voice', oneVoice.sig] : []),
  ])).digest('base64');
  const cached = quizMediaCache.get(mediaKey);
  const hit = Boolean(cached && Date.now() - cached.at < QUIZ_MEDIA_CACHE_MS);
  if (hit) {
    ({ audio, video } = cached);
  } else if (helpers) {
    // web_quiz_clip_stable_sign (rides the identity read above: no read of its own): one link per clip for the hour
    const stable = await IdRoster.clipStableSign();
    try { audio = (await helpers.presignAudio(audioMeta, stable ? { expiresIn: MEDIA_TTL_S, stable } : { expiresIn: MEDIA_TTL_S })) || {}; } catch { audio = {}; }
    const videoId = ctx.parent.video_id || (quizRow && quizRow.video_id) || null;
    if (videoId) {
      try { video = (await helpers.presignVideo({ video_id: videoId }, { db: supabase, expiresIn: MEDIA_TTL_S })) || null; } catch { video = null; }
    }
  }
  // The library's Download button needs the bank video's id (only with the library on).
  if (video && video.url) {
    const videoId = ctx.parent.video_id || (quizRow && quizRow.video_id) || null;
    if (videoId && await require('./web-quiz-library-flag').libraryOn()) video = { ...video, vid: videoId };
  }
  // A quiz without its read-aloud clips (or with clips of an older voice version) gets them now,
  // recorded by the worker: the backfill for quizzes authored before clips were made at authoring.
  // Until they are recorded the page is told (audio_pending): it asks again and takes them as they land.
  let audioPending = false;
  let lateMs = 0;
  if (!story) try {
    const Publish = require('./web-quiz-publish.service');
    audioPending = !Publish.isCurrent(Publish.webOf(quizMeta, { oneVoice }), { oneVoice });
    // web_quiz_audio_each_question: the recording writes each question as it is done, so a pending page asks every 5 s.
    // The switch rides the page's identity settings read (above, for one voice): no read of its own.
    if (audioPending && await IdRoster.audioEachQuestion()) lateMs = LATE_FAST_MS;
    Publish.requestQuizAudio(ctx.quizId, { meta: quizMeta, planKnown: true, ...(oneVoice ? { oneVoice } : {}) }).catch(() => {});
  } catch { /* the page reads aloud */ }
  // The item's own recorded clips (the sound of a "whose sound is this?" item).
  if (!hit) {
    try { audio = await require('./web-quiz-sound').withRecordedClips(questions, audio, { expiresIn: MEDIA_TTL_S, oneVoice }); } catch { /* the page reads aloud */ }
    // The voice-mix alarm: a one-voice page that still carries two voices (clips of an older plan, a shared-line set
    // in another voice). The plan's kept bank recordings are expected and do not count. A quiz key, never its id.
    if (oneVoice) try {
      const set = require('./web-quiz-voice').sharedSets(oneVoice)[voiceLang];
      const mix = require('./web-quiz-one-voice-flag').mixOf(audio, { sharedTag: set ? set.path : null });
      if (mix.mixed) logEvent('web_quiz.voice_mix', { qk: require('./web-quiz-kid').qk(ctx.quizId), tags: mix.tags, bank: [...oneVoice.bank] });
    } catch { /* an alarm never breaks the page */ }
    if (helpers) {
      if (quizMediaCache.size >= QUIZ_MEDIA_CACHE_MAX) quizMediaCache.clear();
      quizMediaCache.set(mediaKey, { at: Date.now(), audio, video });
    }
  }
  mark('media');
  // Identity v2: the child types their name and the server matches inside the hand-out's class.
  const idn = await got('idn', () => identityV2(ctx));
  // A teacher with a class list: the child gives a roll number, so no classmates' names ship.
  // A watch code's teacher is the watch root's: the class-less child is on none of that teacher's lists.
  const roster = idn || (await isWatchCode(ctx)) ? null : await Roster.loadRoster(ctx.teacherUserId, { grade: quizRow && quizRow.grade });
  // v2 ships no classmates' names at all: only this phone's remembered children (page storage).
  // An invited friend is not in the class: no classmates' names, ever (a pick would score as a classmate).
  const invited = Boolean(ctx.invitedByStudentId);
  const chips = idn || roster || invited ? [] : await classChips(ctx);
  // A quiz whose class the server cannot tell (two lists, no grade match): the page asks the class first.
  const pick = roster ? Roster.pickList(roster, { listId: quizRow && quizRow.list_id, grade: quizRow && quizRow.grade }, (id) => classKey(ctx, id)) : null;
  const preview = Boolean(p) && isPreviewFor(p, ctx);
  mark('roster');
  // The class and the teacher are named exactly as the teacher's own texts
  // name them: the forwarded WhatsApp message's "Teacher <name>", and the
  // report's class heading for this code (null until a child has finished).
  const label = await got('label', () => classLabel(ctx));
  const zooms = await Promise.all(questions.map((q) => PictureZoom.zoomFor(q).catch(() => null)));
  mark('label');
  const out = {
    quiz: {
      id: ctx.quizId, code: ctx.code,
      topic: pageTopic({ lang: ctx.lang, meta: quizRow && quizRow.meta, fallback: ctx.parent.topic || (quizRow && quizRow.topic) }),
      // a video lesson's Urdu-script name (web_quiz_videos_ur_titles): an Urdu page shows it (wq.js); off or none: no key
      ...(await urTopicOf(ctx.parent.video_id || (quizRow && quizRow.video_id))),
      lang: ctx.lang, dir: ctx.lang === 'ur' ? 'rtl' : 'ltr',
      // The language the quiz's clips are recorded in (the row's, else its questions' script): the page's
      // shared feedback lines follow it, so one quiz is never two voices (an English quiz quoting an Urdu word).
      voice_lang: voiceLang,
      ...(audioPending ? { audio_pending: true } : {}),
      ...(lateMs ? { late_ms: lateMs } : {}),
      grade: (quizRow && quizRow.grade) || null, subject: (quizRow && quizRow.subject) || null,
      n: questions.length,
      questions: await withWordHelp(questions, questions.map((q, i) => questionPayload(q, i, ctx.code, audio, zooms[i])), ctx.shareCodeId),
    },
    cls: {
      // A friend's challenge names only the challenger: never the challenger's teacher or class.
      label: invited ? null : label, teacher: invited ? null : childTeacherLabel(ctx.parent.teacher_name, ctx.lang), chips: chips.map(publicChip),
      ...(roster ? { roster: { lists: roster.lists.length, ...(pick.ask ? { classes: pick.ask } : {}) } } : {}),
      ...(idn ? { identity: await got('boot', () => identityBoot(ctx, idn)) } : {}),
    },
    // now: classmates with a right answer in the last 2 minutes (peer pulse ring), sent only when there are some.
    // A friend's challenge gets neither the class count nor who is playing now: the friend is not in the class.
    live: invited ? { ...(await got('live', () => liveCounts(ctx))), class_today: 0 }
      : childLive(await got('live', () => liveCounts(ctx)), Pulse.liveNow(ctx.shareCodeId)),
    video,
    preview,
    // Which brand the page wears: a key only; the edge owns the brand's look.
    brand: await got('brand', () => WebQuizBrand.resolveBrandKey({ db: supabase, orgName, botName })),
  };
  mark('live');
  // A friend's challenge: the page keeps the friend away from the challenger's class (its table, its group).
  if (ctx.invitedByStudentId) { out.invited = true; out.challenge = await (challengeP || challengeOf(ctx)); }
  // web_quiz_challenge_fold (the hub's switch cache, no read): a door with a challenger puts its way in first (wq.js landing)
  if (out.challenge && require('./web-quiz-hub-flags').nowOf('challengeFold')) out.challenge_fold = true;
  // web_quiz_end_fit (the hub's switch cache, no read): the end screen's stars stay one row, its headline balanced (wq.js)
  if (require('./web-quiz-hub-flags').nowOf('endFit')) out.end_fit = true;
  // web_quiz_share_name_bidi (the hub's switch cache, no read): the English share words isolate the child's name (wq.js)
  if (require('./web-quiz-hub-flags').nowOf('nameBidi')) out.name_bidi = true;
  // web_quiz_end_short (the hub's switch cache, no read; only beside end_fit): the end screen fits a short phone (wq.js)
  if (out.end_fit && require('./web-quiz-hub-flags').nowOf('endShort')) out.end_short = true;
  // web_quiz_end_once (the hub's switch cache, no read): Jugnu's end-screen line never repeats the card's heading (wq.js)
  if (require('./web-quiz-hub-flags').nowOf('endOnce')) out.end_once = true;
  // web_quiz_share_page_lang (the hub's switch cache, no read): the share follow-ups speak the page's language (wq.js)
  if (require('./web-quiz-hub-flags').nowOf('sharePageLang')) out.share_page_lang = true;
  // web_quiz_voice_v2 (the hub's switch cache, no read): no clip leaves the child in silence; iPhones get mp3 (wq.js)
  if (require('./web-quiz-hub-flags').nowOf('voiceV2')) out.voice_v2 = true;
  // web_quiz_voice_webaudio (the hub's switch cache, no read): a clip the browser refused to decode plays via Web Audio (wq.js)
  if (require('./web-quiz-hub-flags').nowOf('voiceWa')) out.voice_wa = true;
  // web_quiz_challenge_line_keep (the hub's switch cache, no read): a number in the challenge words keeps its word (wq.js)
  if (require('./web-quiz-hub-flags').nowOf('challengeLineKeep')) out.challenge_line_keep = true;
  // web_quiz_challenge_line_sent (the hub's switch cache, no read): the challenge line breaks only between its sentences (wq.js)
  if (require('./web-quiz-hub-flags').nowOf('challengeLineSent')) out.challenge_line_sent = true;
  // The Home button and the step-back (web-quiz-hub-flags pageNav): absent when both switches are off.
  const nav = await got('nav', () => require('./web-quiz-hub-flags').pageNav());
  if (nav) out.nav = nav;
  // web_quiz_rewatch_done (the same hub switch read as `nav`): a finished lesson opened again (?again=1) says it is a
  // replay (wq.js); named only when on. web_quiz_video_clean_start (the same read): the lesson video shows one play
  // button at 0:00, the player's own controls only once it plays (wq.js); named only when on.
  const hubFlags = await require('./web-quiz-hub-flags').flags().catch(() => ({}));
  if (hubFlags.rewatchDone === true) out.rewatch_done = true;
  if (hubFlags.videoClean === true) out.video_clean = true;
  // quiz.n (the start card's count, the link preview's): what a sitting serves (the same switch read)
  out.quiz.n = servedCount(questions, hubFlags, ctx.shareCodeId, k);
  // The pictures this link previews as (web-quiz-art.js): the class one, and the invite on a challenge code.
  out.art = {
    class: Art.artId('l', ctx.parent.code || ctx.code), schools: Art.artId('s', ctx.parent.code || ctx.code),
    invite: ctx.invitedByStudentId ? Art.artId('i', ctx.code) : null,
  };
  // The teacher's own class link previews as its class (web-quiz-class-pic.js; quiz_teacher_home, and the story send's
  // switch for a story): named only when on, so a switched-off payload is today's.
  const teach = await require('./web-quiz-class-pic').field(ctx, { story, ...(picP ? { factsP: picP } : {}) });
  if (teach) Object.assign(out.art, teach);
  // Whether the page sends its page-session events (wq-tel.js).
  out.rt = await got('rt', () => Tel.flag());
  // The Urdu polish (web-quiz-ur-polish.js): one class on the page root when on; absent when off.
  const ui = await got('ui', () => require('./web-quiz-ur-polish').ui());
  // the light Urdu face (web_quiz_face_lite), from the hub-flags read pageNav just awaited: ui.fl, else the ui as it was
  if (ui) out.ui = require('./web-quiz-ur-polish').lite(ui);
  // The sound + motion kit (web-quiz-juice.js): named only when on, so a switched-off payload is today's.
  if (await require('./web-quiz-juice').field()) out.juice = true;
  // The invite ask (web-quiz-invite-ask.js): named only when it is not off, so a switched-off payload is today's.
  const ask = await got('ask', () => require('./web-quiz-invite-ask').mode());
  if (ask !== 'off') out.invite_ask = ask;
  // An old, finished class link opens the child's hub (web-quiz-link-home.js): named only when on, so a switched-off payload is today's.
  // Never on an evening round's code, told by this quiz row (no read).
  if (await require('./web-quiz-link-home').field(ctx, { preview, quiz: quizRow })) out.link_home = true;
  // A lesson video under app_settings web_quiz_videos_v3: the page opened from the child home's Videos door puts the play first (named only when on).
  if (video && video.url && await require('./web-quiz-library-flag').videosV3On()) out.videos_v3 = true;
  // web_quiz_video_shelf: a lesson's Quiz button on the Videos door opens the page at its questions (?to=q); named only when on.
  if (video && video.url && await require('./web-quiz-library-flag').videoShelfOn()) out.video_shelf = true;
  // A class link on a phone that holds a child asks "Is it <First>?" first (web-quiz-link-known.js): named only when on.
  if (await require('./web-quiz-link-known').field(ctx, { preview })) out.link_known = true;
  // The edge sends this page's head before the bot answers next time (named only when on).
  if (fast) out.fast = true;
  // One voice per quiz: the page shows a line with no clip instead of reading it in the phone's voice, and plays the
  // shared lines from the plan voice's set (named only when on).
  if (oneVoice) { out.one_voice = true; out.voice_sets = require('./web-quiz-voice').sharedSets(oneVoice); }
  // web_quiz_voice_gap_phone (the same settings read): a line with no clip is read by the phone's own voice, not left silent
  if (oneVoice && await IdRoster.voiceGapPhone()) {
    out.voice_gap_phone = true;
    // web_quiz_voice_gap_slow (the same read): a clip that is there but will not play is read by the phone's voice too
    if (await IdRoster.voiceGapSlow()) out.voice_gap_slow = true;
  }
  // The edge reads it (web-quiz.routes uiLangOf, for /class and /schools), and so does the page (wq.js B.class_doors:
  // the table's skeleton, list-state marks and chips).
  if (await classDoors) out.class_doors = true;
  // The edge opens the quiz page in it, before the link's ?lang (named only when on and chosen).
  if (childLang) Object.assign(out, await childLang);
  if (story) require('./story-teacher.service').storyBoot(out, story, ctx);
  // Minified page files (web-quiz-minify.js): named only when on, so a switched-off payload is today's.
  if (require('./web-quiz-minify').on()) out.min = true;
  return out;
}

async function urTopicOf(vid) {
  if (!vid) return {};
  const t = (await require('./web-quiz-videos').urTitleOf(vid)).title_ur;
  return t ? { topic_ur: t } : {};
}

async function quizInfo(quizId) {
  try {
    const { data } = await dbRead('quizInfo:quizzes:1', (db) => db.from('quizzes').select('grade, list_id').eq('id', quizId).maybeSingle());
    return { grade: (data && data.grade) || null, listId: (data && data.list_id) || null };
  } catch { return { grade: null, listId: null }; }
}

/** An opaque per-code key for one of the teacher's class lists (the page never sees a list id). */
const classKey = (ctx, listId) => T.chipId(ctx.shareCodeId, `list:${listId}`);

/**
 * The teacher's roster and the ONE class this quiz plays against (the child's
 * chosen class key, else the quiz's list, else its grade's list). `one` is the
 * roster cut to that class; `ask` lists the classes when the child must choose.
 */
async function oneClass(ctx, chosen) {
  const q = await quizInfo(ctx.quizId);
  const roster = (await isWatchCode(ctx)) ? null : await Roster.loadRoster(ctx.teacherUserId, { grade: q.grade });
  if (!roster) return { roster: null, grade: q.grade };
  const pick = Roster.pickList(roster, { listId: q.listId, grade: q.grade, chosen: chosen == null ? null : String(chosen) }, (id) => classKey(ctx, id));
  return { roster, grade: q.grade, ask: pick.ask || null, one: pick.ask ? null : Roster.onlyList(roster, pick.list) };
}

async function gradeOf(quizId) {
  try {
    const { data } = await dbRead('gradeOf:quizzes:1', (db) => db.from('quizzes').select('grade').eq('id', quizId).maybeSingle());
    return (data && data.grade) || null;
  } catch { return null; }
}

// ─── E11 the teacher's "Who played?" (their own preview link only) ──────────

function requireTeacher(body, ctx) {
  if (!body.p || !isPreviewFor(body.p, ctx)) fail(401, 'bad_token');
}

/** A counted row as the teacher sees it: first name and roll number only. */
function whoRow(s, roster, lang) {
  const listed = roster ? roster.kids.find((k) => k.id === s.student_id) : null;
  return {
    ref: s.id,
    first: firstName(listed ? Roster.displayName(listed, lang) : s.student_name),
    roll: listed && listed.roll_number != null ? Number(listed.roll_number) : null,
    on_list: Boolean(listed),
    correct: s.correct_answers || 0,
    total: s.total_questions_answered || 0,
  };
}

/**
 * Every child counted on this class code (each child's first finish, the rule
 * the league and the report use), children not on the class list first so the
 * teacher sees what may need fixing. Nothing beyond first names + roll numbers.
 */
async function whoPlayed(body = {}) {
  requireOn();
  const ctx = await resolveCode(body.code);
  requireTeacher(body, ctx);
  if ((await IdRoster.identityMode()) === 'v2') return whoPlayedV2(ctx);
  const roster = await Roster.loadRoster(ctx.teacherUserId, { grade: await gradeOf(ctx.quizId) });
  const { data } = await supabase.from('quiz_sessions')
    .select('id, student_id, student_name, user_id, status, correct_answers, total_questions_answered, completed_at, created_at')
    .eq('share_code_id', ctx.shareCodeId).is('invited_by_student_id', null).eq('status', 'completed');
  const counted = oneAttemptPerChild(excludeSelfTests(data || [], ctx.teacherUserId), { rule: 'first_completed' })
    .filter((s) => s.student_id);
  const rows = counted.map((s) => whoRow(s, roster, ctx.lang))
    .sort((a, b) => (a.on_list - b.on_list) || ((a.roll || 0) - (b.roll || 0)) || a.first.localeCompare(b.first));
  // The class this quiz is for (its list, else its grade's): who of it has not played yet.
  const { one } = await oneClass(ctx, null);
  const done = new Set(counted.map((s) => s.student_id));
  const notPlayed = one && one.lists.length
    ? one.kids.filter((k) => !done.has(k.id))
      .map((k) => ({ first: firstName(Roster.displayName(k, ctx.lang)), roll: k.roll_number != null ? Number(k.roll_number) : null }))
      .sort((a, b) => ((a.roll || 0) - (b.roll || 0)) || a.first.localeCompare(b.first))
    : null;
  const total = (await loadQuestions(ctx.quizId)).length || Math.max(0, ...rows.map((r) => r.total));
  const avg = rows.length ? Math.round((rows.reduce((n, r) => n + r.correct, 0) / rows.length) * 10) / 10 : null;
  return {
    roster: Boolean(roster),
    summary: {
      played: rows.length,
      on_list: rows.filter((r) => r.on_list).length,
      of: one && one.lists.length ? one.kids.length : null,
      avg, total,
      hardest: await hardestQuestion(ctx.quizId, counted.map((s) => s.id)),
    },
    not_played: notPlayed,
    rows,
  };
}

/**
 * The question most counted children missed: { n (its place in the quiz, 1-based), missed }.
 * Null with fewer than two finishers or when nobody missed anything (nothing to point at).
 */
async function hardestQuestion(quizId, sessionIds) {
  if (sessionIds.length < 2) return null;
  try {
    const [questions, { data }] = await Promise.all([
      loadQuestions(quizId),
      supabase.from('quiz_answers').select('session_id, question_id, is_correct').in('session_id', sessionIds),
    ]);
    let best = null;
    questions.forEach((q, i) => {
      const missed = (data || []).filter((a) => a.question_id === q.id && a.is_correct === false).length;
      if (missed && (!best || missed > best.missed)) best = { n: i + 1, missed };
    });
    return best;
  } catch { return null; }
}

/**
 * Move one of this code's sessions to the right class-list child: { ref, roll }
 * answers "is this <first name>?" (409 is_this_you), { ref, chip } moves it. The
 * report and the league recompute each child's first finish on read, so a move
 * onto a child who already finished keeps that child's earlier finish.
 */
async function fixWho(body = {}) {
  requireOn();
  const ctx = await resolveCode(body.code);
  if ((body.studentId || body.add === true) && (await IdRoster.identityMode()) === 'v2') {
    requireTeacherOf(body, ctx);
    return fixWhoV2(ctx, body);
  }
  requireTeacher(body, ctx);
  const quizGrade = await gradeOf(ctx.quizId);
  const roster = await Roster.loadRoster(ctx.teacherUserId, { grade: quizGrade });
  if (!roster) fail(400, 'bad_request', { why: 'no_class_list' });
  const { data: s } = await supabase.from('quiz_sessions')
    .select('id, student_id, student_name, user_id, share_code_id, invited_by_student_id, status, correct_answers, total_questions_answered')
    .eq('id', String(body.ref || '')).eq('share_code_id', ctx.shareCodeId).maybeSingle();
  if (!s || s.user_id || s.invited_by_student_id || !s.student_id) fail(404, 'not_found');
  if (body.roll != null && !body.chip) {
    const roll = Roster.cleanRoll(body.roll);
    if (!roll) fail(400, 'bad_request', { why: 'roll' });
    const found = Roster.byRoll(roster, roll, quizGrade);
    if (!found.length) fail(404, 'roll_unknown');
    fail(409, 'is_this_you', { candidates: found.map((f) => rosterChip(ctx, f)) });
  }
  const want = String(body.chip || '');
  const target = roster.kids.find((k) => T.chipId(ctx.shareCodeId, k.id) === want);
  if (!target) fail(404, 'chip_unknown');
  const patch = { student_id: target.id, student_name: target.student_name, student_class: Roster.classOf(roster, target) };
  const { error } = await supabase.from('quiz_sessions').update(patch).eq('id', s.id).eq('share_code_id', ctx.shareCodeId);
  if (error) fail(502, 'db_unavailable');
  logEvent('web_quiz.identity_fixed', { sessionId: s.id, shareCodeId: ctx.shareCodeId, fromListed: roster.kids.some((k) => k.id === s.student_id) });
  return { ok: true, row: whoRow({ ...s, ...patch }, roster, ctx.lang) };
}

function isPreviewFor(p, ctx) {
  const tok = T.verify(p, 'p');
  return Boolean(tok && tok.sc === ctx.shareCodeId && tok.t === ctx.teacherUserId);
}

/**
 * A child's first name, one way on every screen of a page: on an Urdu quiz a child on the
 * teacher's class list is named with the list's Urdu spelling (Roster.displayName, the rule
 * "Are you…?" and Who-played use), anyone else by the name the session carries. One read of the
 * students rows on an Urdu quiz; an English quiz reads nothing.
 */
async function shownNames(lang, studentIds) {
  const ids = [...new Set((studentIds || []).filter(Boolean))];
  const names = new Map();
  if (lang === 'ur' && ids.length) {
    try {
      const { data } = await dbRead('shownNames:students:1', (db) => db.from('students').select('id, student_name, student_name_urdu').in('id', ids));
      (data || []).forEach((k) => names.set(k.id, Roster.displayName(k, lang)));
    } catch { /* the session's name, never a failed screen */ }
  }
  return (studentId, name) => firstName((studentId && names.get(studentId)) || name);
}

async function codeLanguage(shareCodeId) {
  try {
    const { data } = await dbRead('codeLanguage:quiz_share_codes:1', (db) => db.from('quiz_share_codes').select('language').eq('id', shareCodeId).maybeSingle());
    return clampLanguage(data && data.language);
  } catch { return clampLanguage(null); }
}

/**
 * A challenge's outcome from the side of `mine`: compares the two scores as
 * shares (6/8 ties 3/4). An empty score never wins. Pure.
 */
function challengeOutcome(mine, theirs) {
  const a = (Number(mine && mine.correct) || 0) * (Number(theirs && theirs.total) || 0);
  const b = (Number(theirs && theirs.correct) || 0) * (Number(mine && mine.total) || 0);
  if (!(Number(mine && mine.total) > 0)) return 'lose';
  if (a > b) return 'win';
  return a === b ? 'tie' : 'lose';
}

/** The friend who sent a challenge link: their first counted score on the class code. */
async function challengeOf(ctx) {
  const { data: rows } = await dbRead('challengeOf:quiz_sessions:1', (db) => db.from('quiz_sessions')
    .select('id, student_id, student_name, status, correct_answers, total_questions_answered, completed_at, created_at')
    .eq('share_code_id', ctx.shareCodeId).eq('student_id', ctx.invitedByStudentId).eq('status', 'completed'));
  const [best] = oneAttemptPerChild(rows || [], { rule: 'first_completed' });
  if (!best) return null;
  const nameOf = await shownNames(ctx.lang, [best.student_id]);
  const shown = nameOf(best.student_id, best.student_name);
  // web_quiz_share_name_bidi (the hub's switch cache, no read): on an Urdu page a name that would show in Latin letters
  // becomes the first name the child played under, as on the English page; a name in Urdu script is kept. The friend's
  // door, the result line and the challenge picture all take the name from here. Off: today's name.
  const first = ctx.lang === 'ur' && require('./web-quiz-hub-flags').nowOf('nameBidi') && !ARABIC_SCRIPT.test(shown) ? firstName(best.student_name) : shown;
  return { first, correct: best.correct_answers || 0, total: best.total_questions_answered || 0 };
}

// ─── E3 the session ─────────────────────────────────────────────────────────

const SESSION_COLS = 'id, quiz_id, student_id, student_name, user_id, share_code_id, status, device_ref, '
  + 'correct_answers, total_questions_answered, mastery_percentage, completed_at, created_at, expires_at, invited_by_student_id';

async function sessionFromToken(st) {
  const tok = T.verify(st, 's');
  if (!tok || !tok.sid) fail(401, 'bad_token');
  const { data: s, error } = await dbRead('sessionFromToken:quiz_sessions:1', (db) => db.from('quiz_sessions').select(SESSION_COLS).eq('id', tok.sid).maybeSingle());
  if (error) fail(502, 'db_unavailable');
  if (!s) fail(401, 'bad_token');
  return { s, tok };
}

async function answeredIds(sessionId) {
  const { data } = await dbRead('answeredIds:quiz_answers:1', (db) => db.from('quiz_answers').select('question_id, selected_option, is_correct').eq('session_id', sessionId));
  return data || [];
}

function cleanName(raw) {
  // eslint-disable-next-line no-control-regex
  const s = String(raw || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim();
  return s.length >= 1 && s.length <= 40 ? s : null;
}

/** Earlier completed attempts by this child on this class code (the first one counts). */
async function priorFinish(shareCodeId, studentId, excludeId = null) {
  if (!studentId) return null;
  const { data } = await dbRead('priorFinish:quiz_sessions:1', (db) => db.from('quiz_sessions').select('id, device_ref, status, completed_at, created_at, student_id, correct_answers, total_questions_answered')
    .eq('share_code_id', shareCodeId).eq('student_id', studentId).eq('status', 'completed'));
  const rows = (data || []).filter((r) => r.id !== excludeId);
  const [first] = oneAttemptPerChild(rows, { rule: 'first_completed' });
  return first || null;
}

/** The best of this child's OTHER finishes on a class code (share of right answers, then more right), or null. */
async function bestBefore(shareCodeId, studentId, excludeId) {
  if (!studentId) return null;
  try {
    const { data } = await dbRead('bestBefore:quiz_sessions:1', (db) => db.from('quiz_sessions').select('id, correct_answers, total_questions_answered')
      .eq('share_code_id', shareCodeId).eq('student_id', studentId).eq('status', 'completed'));
    const rows = (data || []).filter((r) => r.id !== excludeId && (r.total_questions_answered || 0) > 0);
    if (!rows.length) return null;
    const share = (r) => (r.correct_answers || 0) / r.total_questions_answered;
    rows.sort((x, y) => (share(y) - share(x)) || ((y.correct_answers || 0) - (x.correct_answers || 0)));
    return { correct: rows[0].correct_answers || 0, total: rows[0].total_questions_answered };
  } catch {
    return null;
  }
}

async function countJoin(shareCodeId) {
  try {
    const { error } = await supabase.rpc('increment_share_code_uses', { code_id: shareCodeId });
    if (error) logToFile('⚠️ web-quiz: increment_share_code_uses failed', { shareCodeId, error: error.message });
  } catch (e) {
    logToFile('⚠️ web-quiz: increment_share_code_uses threw', { shareCodeId, error: e.message });
  }
}

/** A friend's door language kept on the new child (web_quiz_share_link_lang, on top of the one share). Never rejects. */
async function keepDoorLang(studentId, lang) {
  try {
    if (lang !== 'en' && lang !== 'ur') return false;
    const Switch = require('./web-quiz-card-switch');
    if (!((await Switch.shareOn()) && Switch.linkLangCached())) return false;
    return await require('./child-language.repo').doorKept(studentId, lang);
  } catch (_) {
    return false;
  }
}

/** E3, timed: one web_quiz.session_timing line per call (path, steps, total). */
// opts.device: the phone's own wq_dv (x-wq-device), for the reads that name a child this phone holds — never the body.
function startSession(body = {}, opts = {}) {
  const path = body.p ? 'preview' : body.roll != null ? 'roll' : body.chip ? 'chip' : body.from_st ? 'from_st' : body.new ? 'new' : 'other';
  return Steps.run('session', { path, ...(body.resume_st ? { resume: 1 } : {}) }, (mark) => startSessionTimed(body, mark, opts));
}

async function startSessionTimed(body = {}, mark = () => {}, { device = null } = {}) {
  requireOn();
  const fast = Fast.on();
  const ctx = await resolveCode(body.code);
  mark('resolve', { shareCodeId: ctx.shareCodeId });
  const deviceRef = T.cleanDeviceRef(body.device_ref) || T.newDeviceRef();

  // A returning page resumes its own open session instead of starting another.
  if (body.resume_st) {
    const tok = T.verify(body.resume_st, 's');
    if (tok && tok.sc === ctx.shareCodeId) {
      const { data: s } = await dbRead('startSessionTimed:quiz_sessions:1', (db) => db.from('quiz_sessions').select(SESSION_COLS).eq('id', tok.sid).maybeSingle());
      // A token resumes only ITS child: a body that names someone else (a typed name, a roll number, another
      // child's chip) starts that child's own session, never continues this one with their answers.
      const other = body.new || body.roll != null
        || (body.chip && !(s && s.student_id && String(body.chip) === T.chipId(ctx.shareCodeId, s.student_id)));
      if (other && s) logEvent('web_quiz.resume_skipped', { shareCodeId: ctx.shareCodeId, sessionId: s.id });
      if (s && !other && s.status === 'in_progress' && (!s.expires_at || new Date(s.expires_at) > new Date())) {
        return resumeReply(ctx, s, body.resume_st, tok.d || deviceRef, fast);
      }
    }
  }

  let student = null;
  let userId = null;
  let takerName = null;
  let takerClass = null;
  // Identity v2 (app_settings web_quiz_identity = 'v2'); null = today's path, untouched.
  const idn = body.p ? null : await identityV2(ctx);
  let found = null;
  let resolved = null;
  if (body.p) {
    if (!isPreviewFor(body.p, ctx)) fail(401, 'bad_token');
    userId = ctx.teacherUserId;           // the self-test marker: never a child
    takerName = ctx.parent.teacher_name || null;
  } else if (body.roll != null) {
    // "What is your roll number?" -> "Are you <first name>?": the page confirms with the chip.
    // A roll number resolves only within this quiz's one class list.
    const { roster, grade: quizGrade, ask, one } = await oneClass(ctx, body.list);
    if (!roster) fail(400, 'bad_request', { why: 'who' });
    const roll = Roster.cleanRoll(body.roll);
    if (!roll) fail(400, 'bad_request', { why: 'roll' });
    if (ask) fail(409, 'which_class', { classes: ask });
    const found = Roster.byRoll(one, roll, quizGrade);
    logEvent('web_quiz.roll_lookup', { shareCodeId: ctx.shareCodeId, matches: found.length });
    if (!found.length) fail(404, 'roll_unknown');
    fail(409, 'is_this_you', { candidates: found.map((f) => rosterChip(ctx, f)) });
  } else if (body.chip && idn && (found = await chipInClass(ctx, idn, String(body.chip), body.list))) {
    // v2: "Yes, it's me" on the one card, or a remembered child of the hand-out's class.
    student = { id: found.kid.id, student_name: found.kid.student_name, self_reported_class: found.cls.label || null };
    resolved = { via: viaOf(body.via, 'remembered'), classBound: found.bound, provisional: false };
  } else if (body.chip && (body.via === 'hub' || body.via === 'handset') && (found = await hubChipKid(ctx, String(body.chip), body.device_ref))) {
    // A hub link on the phone the hub trusted — or a chip the one-shot handset link offered (web-quiz-handset.js
    // trusts the device the same way): the child is one of that phone's own, however long ago they last played
    // (the teacher's recent-player chips below only reach the 40 newest players).
    student = found;
    found = null;
  } else if (body.chip && body.via === 'known' && (found = await require('./web-quiz-link-known').kidFor(ctx, String(body.chip), device))) {
    // "Is it <First>?" on a class link (web_quiz_link_known_child): a child this browser holds, as the one id they
    // are known by, so the finish reaches the home `/quiz` opens and no second child is made.
    student = found;
    found = null;
  } else if (body.chip) {
    const want = String(body.chip);
    const roster = await Roster.loadRoster(ctx.teacherUserId, { grade: await gradeOf(ctx.quizId) });
    const fromRoster = roster ? roster.kids.find((k) => T.chipId(ctx.shareCodeId, k.id) === want) : null;
    if (fromRoster) {
      student = { id: fromRoster.id, student_name: fromRoster.student_name, self_reported_class: Roster.classOf(roster, fromRoster) };
    } else {
      const chips = await classChips(ctx);
      const hit = chips.find((c) => c.chip === want) || chips.find((c) => c.aliases.has(want));
      if (!hit) fail(404, 'chip_unknown');
      const { data: st } = await dbRead('startSessionTimed:students:1', (db) => db.from('students').select('id, student_name, self_reported_class').eq('id', hit.studentId).maybeSingle());
      student = st || { id: hit.studentId, student_name: hit.name };
      // A class-list child remembered from an earlier code of this teacher keeps the list's class.
      const listed = roster ? roster.kids.find((k) => k.id === hit.studentId) : null;
      if (listed) student = { ...student, self_reported_class: Roster.classOf(roster, listed) };
    }
  } else if (body.from_st) {
    // "Watch another video": the session token of the quiz the child just played says who they
    // are. Accepted only for a session on a code of the same teacher; genuine but past its 7-day life is fine, the
    // same child reopening a quiz finished weeks ago (bd-j1pje0).
    const tok = T.verify(body.from_st, 's', { allowExpired: true });
    if (!tok || !tok.sid) fail(401, 'bad_token');
    const { data: prev } = await dbRead('startSessionTimed:quiz_sessions:2', (db) => db.from('quiz_sessions').select('student_id, share_code_id, user_id').eq('id', tok.sid).maybeSingle());
    if (!prev || !prev.student_id || prev.user_id) fail(401, 'bad_token');
    const { data: prevCode } = await dbRead('startSessionTimed:quiz_share_codes:1', (db) => db.from('quiz_share_codes').select('teacher_user_id').eq('id', prev.share_code_id).maybeSingle());
    if (!prevCode || prevCode.teacher_user_id !== ctx.teacherUserId) fail(401, 'bad_token');
    const { data: st } = await dbRead('startSessionTimed:students:2', (db) => db.from('students').select('id, student_name, self_reported_class').eq('id', prev.student_id).maybeSingle());
    if (!st) fail(401, 'bad_token');
    student = st;
    // A class-list child keeps the list's class (as the chip branch does).
    const roster = await Roster.loadRoster(ctx.teacherUserId, { grade: await gradeOf(ctx.quizId) });
    const listed = roster ? roster.kids.find((k) => k.id === st.id) : null;
    if (listed) student = { ...student, self_reported_class: Roster.classOf(roster, listed) };
  } else if (body.new && typeof body.new === 'object' && !body.new.force && (found = await handsetCard(ctx, body, device))) {
    // A name typed on a phone the handset link (or the hub) trusted that is one of THAT phone's children: the one
    // card to confirm, never a second row for the same child. "Yes, that's my name" (force) still makes a new child.
    logEvent('web_quiz.identity_step', { shareCodeId: ctx.shareCodeId, step: 'handset_confirm', hits: 1 });
    fail(409, 'is_this_you', { candidates: [found] });
  } else if (body.new && typeof body.new === 'object' && idn) {
    ({ student, resolved } = await newChildV2(ctx, body, idn));
  } else if (body.new && typeof body.new === 'object') {
    const name = cleanName(body.new.name);
    if (!name) fail(400, 'bad_request', { why: 'name' });
    const cls = body.new.cls == null ? null : String(body.new.cls).replace(/[^\p{L}\p{N} -]/gu, '').slice(0, 20) || null;
    if (!body.new.force) {
      const mine = norm(firstName(name));
      const { roster, grade: quizGrade, ask, one } = await oneClass(ctx, body.list);
      let candidates;
      if (roster) {
        // With a class list, a typo still finds the child ("Aysha" -> Ayesha) — but only in this
        // quiz's class: a name that class does not have is a new child, never another class's child.
        if (ask) fail(409, 'which_class', { classes: ask });
        candidates = Roster.byName(one, firstName(name), quizGrade).map((f) => rosterChip(ctx, f, one));
      } else {
        const chips = await classChips(ctx);
        candidates = chips.filter((c) => norm(c.first) === mine).map(publicChip);
      }
      candidates = candidates.slice(0, Roster.MAX_CANDIDATES);
      if (candidates.length) fail(409, 'maybe_you', { candidates });
    }
    const { data: created, error } = await supabase.from('students').insert({
      student_name: name, self_reported_class: cls, enrolled_by_user_id: ctx.teacherUserId || null,
      phone: null, list_id: null,
    }).select('id, student_name, self_reported_class').single();
    if (error || !created) {
      logToFile('❌ web-quiz: could not create student', { error: error && error.message }, 'error');
      fail(502, 'db_unavailable');
    }
    student = created;
  } else {
    fail(400, 'bad_request', { why: 'who' });
  }
  mark('identity');

  // A hub/library link carries the child's chip in its URL (?k=), and a link can be forwarded:
  // it plays straight through only on a phone that played as that child or opened their hub
  // (web-quiz-hub deviceMayName). Anywhere else it names NOBODY: chip_unknown, so the page
  // forgets the chip and asks who is playing, as for any new phone.
  if (student && body.chip && (body.via === 'hub' || body.via === 'handset') && body.confirm !== true
    && !(await require('./web-quiz-hub-device').deviceMayName(found ? found.kid.ids : [student.id], body.device_ref))) {
    logEvent('web_quiz.identity_step', { shareCodeId: ctx.shareCodeId, step: 'hub_other_device', hits: 0 });
    fail(404, 'chip_unknown');
  }
  // web_quiz_own_resume (bd-q8wt5e.20, @WQ038): a child's own card on a shared phone continues their open sitting
  // from THIS phone after a sibling's turn took the page's one stored sitting. Off: nothing is read, today's insert.
  const ownDevice = T.cleanDeviceRef(body.device_ref);
  if (student && !userId && body.chip && ownDevice && await OwnResume.on()) {
    const own = await OwnResume.openSitting({ shareCodeId: ctx.shareCodeId, studentId: student.id, deviceRef: ownDevice, cols: SESSION_COLS });
    if (own) {
      logEvent('web_quiz.own_resume', { shareCodeId: ctx.shareCodeId, sessionId: own.id });
      return resumeReply(ctx, own, T.signSession({ sessionId: own.id, deviceRef: ownDevice, shareCodeId: ctx.shareCodeId }), ownDevice, fast);
    }
  }
  if (student) {
    takerName = student.student_name;
    takerClass = student.self_reported_class || null;
  }
  // web_quiz_share_link_lang: a new child who came in through a card's door in its language (the link's ?lang=, the
  // page's `door_lang`) keeps it, so their Home and every later link open in it. Off, or no door language: nothing.
  const doorP = body.new && student ? keepDoorLang(student.id, body.door_lang) : null;
  // Fast start: the earlier-finish lookup (completed rows only; the new row is in progress) runs beside the insert.
  const priorP = fast && student ? Fast.early(priorFinish(ctx.shareCodeId, student.id)) : null;
  const prior = student && !fast ? await priorFinish(ctx.shareCodeId, student.id) : null;
  // web_quiz_order_seed: the questions for the sitting's own order are read beside the insert (off: nothing is read)
  const orderRowsP = orderRows(ctx.quizId, ctx.shareCodeId);
  // "Done for tonight!": a named child with nothing left in tonight's round opens no sitting (no row, no `st`).
  const done = student && !userId ? await doneForTonight(ctx, student.id, orderRowsP, priorP || prior) : null;
  if (done) return { round_done_for_tonight: true, ...done };

  const { data: session, error: sErr } = await supabase.from('quiz_sessions').insert({
    quiz_id: ctx.quizId,
    user_id: userId,
    student_id: student ? student.id : null,
    // A child opening their OWN challenge link (v2) plays for their class, not as their own guest.
    invited_by_student_id: idn && student && student.id === ctx.invitedByStudentId ? null : ctx.invitedByStudentId,
    student_name: takerName,
    student_class: takerClass,
    share_code_id: ctx.shareCodeId,
    source: 'share_link',
    parent_phone: null,
    device_ref: deviceRef,
    status: 'in_progress',
    expires_at: new Date(Date.now() + T.SESSION_TTL_S * 1000).toISOString(),
  }).select('id, created_at').single();
  if (sErr || !session) {
    logToFile('❌ web-quiz: could not create session', { quizId: ctx.quizId, error: sErr && sErr.message }, 'error');
    fail(502, 'db_unavailable');
  }
  mark('insert');
  if (doorP) await doorP;
  const ord = await sittingOrderOf(orderRowsP, { ...session, quiz_id: ctx.quizId, share_code_id: ctx.shareCodeId, student_id: student ? student.id : null, user_id: userId });
  if (fast) return startedFast({ body, ctx, session, student, userId, deviceRef, resolved, priorP, ord });

  await countJoin(ctx.shareCodeId);
  const quizSource = await quizSourceOf(ctx.quizId);
  Funnel.emit('child_joined', {
    quiz_id: ctx.quizId, session_id: session.id, share_code_id: ctx.shareCodeId, source: quizSource, channel: 'web',
    ...(userId ? { kind: 'self_test' } : {}),
  });
  // The same call a WhatsApp child's join makes (video-quiz-share startForStudent):
  // the first join of a code schedules the teacher's 12-hour report; later
  // joins are de-duplicated inside scheduleForShareCode.
  await scheduleJoin(ctx);
  const counted = countedFor(prior, deviceRef, Boolean(userId));
  if (resolved) logEvent('web_quiz.identity_resolved', { shareCodeId: ctx.shareCodeId, sessionId: session.id, ...resolved });
  // keep my place: the pick record the run row will carry (identity canon switch; off -> nothing stored or emitted).
  if (resolved) await require('./web-quiz-bind-page').recordPick({ sessionId: session.id, via: resolved.via, studentId: student && student.id, device: deviceRef });
  logEvent('web_quiz.session_started', {
    sessionId: session.id, shareCodeId: ctx.shareCodeId, quizId: ctx.quizId,
    preview: Boolean(userId), returning: Boolean(body.chip || body.from_st), counted: counted.counted,
    ...(ctx.moreVideosOf ? { moreVideos: true } : {}),
    // How the page identified the child (roll / name / remembered / chips / new): measures each path.
    via: /^[a-z_]{1,16}$/.test(String(body.via || '')) ? body.via : null,
    ...orderEvent(ord),
    ...(await orderArm(ctx.shareCodeId)),
  });
  if (ord && ord.set && !userId) Round().noteRound('started', ord.set, ord.swap);
  const nameOf = await shownNames(ctx.lang, [student && student.id]);
  return {
    st: T.signSession({ sessionId: session.id, deviceRef, shareCodeId: ctx.shareCodeId }),
    device_ref: deviceRef,
    ...counted,
    resume: { answered: [] },
    ...orderFields(ord),
    child: student ? { chip: T.chipId(ctx.shareCodeId, student.id), first: nameOf(student.id, student.student_name), animal: T.animalFor(student.id) } : null,
  };
}

/** A returning sitting's reply: its answered questions, its own order, the child; `st` resumes it. */
async function resumeReply(ctx, s, st, deviceRef, fast) {
  // Fast start (web_quiz_fast): the three lookups need only the session row, so they run together; each is
  // awaited where today's code reads it, so a failure surfaces as today.
  const pre = fast ? {
    answered: Fast.early(answeredIds(s.id)),
    prior: Fast.early(priorFinish(ctx.shareCodeId, s.student_id, s.id)),
    names: Fast.early(shownNames(ctx.lang, [s.student_id])),
  } : null;
  const answered = await (pre ? pre.answered : answeredIds(s.id));
  const prior = await (pre ? pre.prior : priorFinish(ctx.shareCodeId, s.student_id, s.id));
  const nameOf = await (pre ? pre.names : shownNames(ctx.lang, [s.student_id]));
  // web_quiz_order_seed: the sitting's own order again (the seed is the session's), so a reload plays on in it
  const ord = await sittingOrderOf(orderRows(ctx.quizId, ctx.shareCodeId), s);
  return {
    st, device_ref: deviceRef,
    ...countedFor(prior, deviceRef, Boolean(s.user_id)),
    resume: { answered: answered.map((a) => a.question_id) },
    ...orderFields(ord),
    child: s.student_id ? { chip: T.chipId(ctx.shareCodeId, s.student_id), first: nameOf(s.student_id, s.student_name), animal: T.animalFor(s.student_id) } : null,
  };
}

async function quizSourceOf(quizId) {
  try {
    const { data: q } = await dbRead('startSessionTimed:quizzes:1', (db) => db.from('quizzes').select('quiz_source').eq('id', quizId).maybeSingle());
    return (q && q.quiz_source) || null;
  } catch { return null; /* a missing label, never a stopped quiz */ }
}

/** The teacher's report schedule on a child's join (never on a "watch another video" code); never throws. */
async function scheduleJoin(ctx) {
  try {
    // A "watch another video" code was never sent by the teacher: no report of its own (a paid message).
    if (!ctx.moreVideosOf) await require('./video-quiz-report.service').scheduleForShareCode(ctx.shareCodeId);
  } catch (e) {
    logToFile('⚠️ web-quiz: report scheduling failed (the quiz still runs)', { shareCodeId: ctx.shareCodeId, error: e.message });
  }
}

/**
 * Fast start (web_quiz_fast), after the session row is written: the use count, the quiz's source for the join event,
 * the report schedule, the pick record and the shown name need only the code, the child and the new row, so they run
 * together. Each one already keeps its own failure (today's catches); the join and start events say what they said.
 * The identity line is logged before the pick starts, so the pick's own line still falls between it and the start line.
 */
async function startedFast({ body, ctx, session, student, userId, deviceRef, resolved, priorP, ord = null }) {
  // The earlier-finish lookup ran beside the insert; a failed one stops the start before anything else is written.
  const prior = priorP ? await priorP : null;
  if (resolved) logEvent('web_quiz.identity_resolved', { shareCodeId: ctx.shareCodeId, sessionId: session.id, ...resolved });
  const join = Fast.early(countJoin(ctx.shareCodeId));
  const source = Fast.early(quizSourceOf(ctx.quizId));
  const schedule = Fast.early(scheduleJoin(ctx));
  const pick = resolved ? Fast.early(require('./web-quiz-bind-page').recordPick({ sessionId: session.id, via: resolved.via, studentId: student && student.id, device: deviceRef })) : null;
  const names = Fast.early(shownNames(ctx.lang, [student && student.id]));
  await join;
  Funnel.emit('child_joined', {
    quiz_id: ctx.quizId, session_id: session.id, share_code_id: ctx.shareCodeId, source: await source, channel: 'web',
    ...(userId ? { kind: 'self_test' } : {}),
  });
  await schedule;
  const counted = countedFor(prior, deviceRef, Boolean(userId));
  if (pick) await pick;
  logEvent('web_quiz.session_started', {
    sessionId: session.id, shareCodeId: ctx.shareCodeId, quizId: ctx.quizId,
    preview: Boolean(userId), returning: Boolean(body.chip || body.from_st), counted: counted.counted,
    ...(ctx.moreVideosOf ? { moreVideos: true } : {}),
    via: /^[a-z_]{1,16}$/.test(String(body.via || '')) ? body.via : null,
    ...orderEvent(ord),
    ...(await orderArm(ctx.shareCodeId)),
  });
  if (ord && ord.set && !userId) Round().noteRound('started', ord.set, ord.swap);
  const nameOf = await names;
  return {
    st: T.signSession({ sessionId: session.id, deviceRef, shareCodeId: ctx.shareCodeId }),
    device_ref: deviceRef,
    ...counted,
    resume: { answered: [] },
    ...orderFields(ord),
    child: student ? { chip: T.chipId(ctx.shareCodeId, student.id), first: nameOf(student.id, student.student_name), animal: T.animalFor(student.id) } : null,
  };
}

function countedFor(prior, deviceRef, preview) {
  if (preview) return { counted: false, reason: 'preview' };
  if (!prior) return { counted: true };
  return { counted: false, reason: prior.device_ref && prior.device_ref === deviceRef ? 'already_finished' : 'finished_elsewhere' };
}

// ─── identity v2: name first, inside the hand-out's one class ──────────────

const NONE_CLASS = { state: 'none', class: null, classes: [], bound: null };
const VIA = ['remembered', 'hub', 'name', 'full_name', 'father', 'number', 'new', 'preview'];
const BOUND = ['code', 'quiz', 'single', 'grade', 'teacher_ask', 'child_ask', 'none'];
const viaOf = (v, dflt) => (VIA.includes(String(v || '')) ? String(v) : dflt);
const boundOf = (b) => (BOUND.includes(String(b || '')) ? String(b) : 'none');
const ARABIC_SCRIPT = /[؀-ۿݐ-ݿ]/;

/**
 * The v2 identity context of a code, or null when the setting is not 'v2'. An
 * invited friend (a challenge code) never meets the class roster: no class, no
 * matching, a provisional child (their class is not the inviter's).
 */
// quizP (web_quiz_link_together): the quiz row the page reads anyway, handed to the class resolution.
async function identityV2(ctx, { quizP = null } = {}) {
  if ((await IdRoster.identityMode()) !== 'v2') return null;
  if (ctx.invitedByStudentId) return { invited: true, resolved: NONE_CLASS };
  // A class-less child's own code under the watch root (or the root): nobody's class, so no class to match a name in.
  if (await isWatchCode(ctx)) return { invited: false, resolved: NONE_CLASS };
  try {
    const together = require('./web-quiz-hub-flags').linkTogetherNow();
    const rowsTogether = require('./web-quiz-hub-flags').nowOf('classRows');
    const resolved = await Identity.resolveQuizClass({
      teacherUserId: ctx.teacherUserId, quizId: ctx.quizId, shareCodeId: ctx.moreVideosOf || ctx.shareCodeId,
      ...(together ? { together: true, ...(quizP ? { quizP } : {}) } : {}),
      ...(rowsTogether ? { rowsTogether: true } : {}),
    });
    return { invited: false, resolved: resolved || NONE_CLASS };
  } catch (e) {
    logToFile('⚠️ web-quiz: class resolution failed — no roster for this start', { shareCodeId: ctx.shareCodeId, error: e.message });
    return { invited: false, resolved: NONE_CLASS };
  }
}

const askOf = (ctx, classes) => (classes || []).map((c) => ({ key: IdRoster.classKeyV2(ctx.shareCodeId, c), label: c.label || '' }));

/** E2's `cls.identity`: how the page should ask. Never a name, never a class id. */
async function identityBoot(ctx, idn) {
  const r = idn.resolved;
  let roster = !idn.invited && r.state === 'ambiguous';
  if (!idn.invited && r.state === 'known') roster = Boolean(((await IdRoster.rosterOf(r.class)) || []).length);
  return {
    mode: 'v2',
    class: {
      state: r.state,
      label: r.state === 'known' && r.class ? r.class.label || null : null,
      ask: r.state === 'ambiguous' ? askOf(ctx, r.classes) : null,
    },
    roster,
    invited: Boolean(idn.invited),
  };
}

/**
 * A typed name on a phone the handset link / hub trusted that is exactly ONE of that phone's children
 * (Identity.canon equal): that child's card for THIS code, or null (no trust, no match, two matches).
 */
async function handsetCard(ctx, body, device = null) {
  try {
    const d = T.cleanDeviceRef(body.device_ref);
    const name = cleanName(body.new && body.new.name);
    if (!d || !name) return null;
    const ids = await require('./web-quiz-hub-device').deviceKids(d);
    if (!ids.length) return null;
    const want = Identity.canon(name);
    if (!want) return null;
    const { data: rows } = await dbRead('handsetCard:students:1', (db) => db.from('students').select('id, student_name, student_name_urdu, is_active, status').in('id', ids));
    const live = (rows || []).filter((r) => r.is_active !== false && r.status !== 'merged');
    let hits = live.filter((r) => Identity.canon(r.student_name) === want);
    // web_quiz_link_known_child: a child types the name they are called by — their FIRST name — so on THIS phone's own
    // children (never a classmate) a first-name match is the same child too.
    if (!hits.length && T.cleanDeviceRef(device) === d && await require('./web-quiz-link-known').isOn()) hits = live.filter((r) => Identity.canon(firstName(r.student_name)) === want);
    if (hits.length !== 1) return null;
    const k = hits[0];
    const shown = ctx.lang === 'ur' && k.student_name_urdu && String(k.student_name_urdu).trim() ? k.student_name_urdu : k.student_name;
    return { chip: T.chipId(ctx.shareCodeId, k.id), first: firstName(shown), animal: T.animalFor(k.id) };
  } catch (_) {
    return null;
  }
}

/** A hub ?k= chip on a phone a hub trusted: the one of that phone's children whose chip on this code it is, or null. */
async function hubChipKid(ctx, want, deviceRef) {
  const ids = await require('./web-quiz-hub-device').deviceKids(deviceRef);
  const id = ids.find((x) => T.chipId(ctx.shareCodeId, x) === want);
  if (!id) return null;
  const { data: st } = await dbRead('hubChipKid:students:1', (db) => db.from('students').select('id, student_name, self_reported_class, is_active').eq('id', id).maybeSingle());
  return st && st.is_active !== false ? { id: st.id, student_name: st.student_name, self_reported_class: st.self_reported_class || null } : null;
}

/** The class a v2 start plays against: the resolved one, or the one the child chose (S1). Throws which_class. */
function classForStart(ctx, idn, list, { ask = true } = {}) {
  const r = idn.resolved;
  if (r.state === 'known') return { cls: r.class, chosen: false, bound: boundOf(r.bound), only: r.bound === 'single' };
  if (r.state !== 'ambiguous') return { cls: null, chosen: false, bound: 'none' };
  const key = list == null ? '' : String(list);
  if (key === 'none') return { cls: null, chosen: true, bound: 'none' };
  const cls = key ? r.classes.find((c) => IdRoster.classKeyV2(ctx.shareCodeId, c) === key) : null;
  if (cls) return { cls, chosen: true, bound: 'child_ask' };
  if (!ask) return null;
  logEvent('web_quiz.identity_step', { shareCodeId: ctx.shareCodeId, step: 'class', hits: r.classes.length });
  return fail(409, 'which_class', { classes: askOf(ctx, r.classes) });
}

/** A chip (a card the child tapped, or a remembered one) that is a child of the hand-out's class. */
async function chipInClass(ctx, idn, want, list) {
  if (idn.invited) return null;
  const r = idn.resolved;
  const pick = r.state === 'ambiguous' && list != null ? classForStart(ctx, idn, list, { ask: false }) : null;
  const pool = pick && pick.cls ? [pick] : r.state === 'known' ? [classForStart(ctx, idn, null)]
    : r.state === 'ambiguous' ? r.classes.map((c) => ({ cls: c, bound: 'child_ask' })) : [];
  for (const p of pool) {
    const kids = (await IdRoster.rosterOf(p.cls)) || [];
    const kid = kids.find((k) => k.ids.some((id) => T.chipId(ctx.shareCodeId, id) === want));
    if (kid) return { kid, cls: p.cls, bound: p.bound };
  }
  return null;
}

/**
 * A provisional child (no class list) this phone already played as on this code under the same name
 * (Identity.canon: case, spaces and spelling variants folded), or null. One read of the code's sessions on
 * this device, one of their students; ids and names never leave the server.
 */
async function provisionalOnDevice(shareCodeId, deviceRef, name) {
  if (!deviceRef || !shareCodeId) return null;
  const want = Identity.canon(name);
  if (!want) return null;
  try {
    const { data: rows } = await dbRead('provisionalOnDevice:quiz_sessions:1', (db) => db.from('quiz_sessions').select('student_id, student_name')
      .eq('share_code_id', shareCodeId).eq('device_ref', deviceRef).is('user_id', null).limit(50));
    const ids = [...new Set((rows || []).filter((r) => r.student_id && Identity.canon(r.student_name) === want).map((r) => r.student_id))];
    if (!ids.length) return null;
    const { data: kids } = await dbRead('provisionalOnDevice:students:1', (db) => db.from('students').select('id, student_name, self_reported_class, list_id').in('id', ids));
    const kid = (kids || []).find((k) => !k.list_id && Identity.canon(k.student_name) === want);
    return kid ? { id: kid.id, student_name: kid.student_name, self_reported_class: kid.self_reported_class || null } : null;
  } catch { return null; }
}

/** The first name a card or a question shows: as the child typed it in Urdu script, else as the list spells it. */
function shownFirstV2(ctx, kid, typed) {
  if (ctx.lang === 'ur' && kid.nameUrdu) return firstName(kid.nameUrdu);
  const t = firstName(typed);
  return ARABIC_SCRIPT.test(t) ? t : kid.first;
}

/** An "I don't know" (explicit null), an answer, or not asked (absent). */
function tiebreakers(n) {
  const out = {};
  const has = (k) => Object.prototype.hasOwnProperty.call(n, k);
  ['full_name', 'father'].forEach((k) => {
    if (!has(k)) return;
    if (n[k] == null) { out[k] = null; return; }
    out[k] = cleanName(n[k]);
    if (!out[k]) fail(400, 'bad_request', { why: 'name' });
  });
  if (has('number')) {
    if (n.number == null) out.number = null;
    else if (/^\d{1,3}$/.test(String(n.number).trim())) out.number = Number(String(n.number).trim());
    else fail(400, 'bad_request', { why: 'number' });
  }
  return out;
}

/**
 * "What is your name?" → one of: which_class, ask_more (the child's own full
 * name / father's name / list number), is_this_you (exactly ONE card), not_found
 * — or a provisional child of the hand-out, created here. Never a list of children.
 */
async function newChildV2(ctx, body, idn) {
  const n = body.new;
  const name = cleanName(n.name);
  if (!name) fail(400, 'bad_request', { why: 'name' });
  const answers = tiebreakers(n);
  const step = (s, hits) => logEvent('web_quiz.identity_step', { shareCodeId: ctx.shareCodeId, step: s, hits });
  const provisional = async (label, bound) => {
    // The same phone confirming the same name again on this code is the same child (a replay, never a new
    // child: the school league counts children, so a fresh row per replay would let one phone farm it).
    const again = await provisionalOnDevice(ctx.shareCodeId, T.cleanDeviceRef(body.device_ref), name);
    if (again) {
      step('provisional_reused', 1);
      return { student: again, resolved: { via: 'new', classBound: bound, provisional: true } };
    }
    // child identity store (web_quiz_identity_canon): this teacher's other code, same device, same name → the same loose child.
    const reused = await require('./child-identity-reuse').looseOnDevice({ teacherUserId: ctx.teacherUserId, deviceRef: T.cleanDeviceRef(body.device_ref), name });
    if (reused) return { student: reused, resolved: { via: 'new', classBound: bound, provisional: true } };
    step('provisional', 0);
    const { data: created, error } = await supabase.from('students').insert({
      student_name: name, self_reported_class: label || null, enrolled_by_user_id: ctx.teacherUserId || null, phone: null, list_id: null,
    }).select('id, student_name, self_reported_class').single();
    if (error || !created) {
      logToFile('❌ web-quiz: could not create student', { error: error && error.message }, 'error');
      fail(502, 'db_unavailable');
    }
    return { student: created, resolved: { via: 'new', classBound: bound, provisional: true } };
  };
  if (idn.invited) return provisional(null, 'none');
  const { cls, chosen, bound, only } = classForStart(ctx, idn, body.list);
  const label = cls ? cls.label || null : null;
  const kids = cls ? await IdRoster.rosterOf(cls) : null;
  if (!kids || !kids.length || n.force) return provisional(label, bound);
  // The class is named back to the child only when it tells something: not for a teacher's only class.
  const clsLine = label && (chosen || !only) ? { cls: label } : {};
  const m = Identity.match(kids, name, answers);
  if (m.outcome === 'one') {
    step('confirm', 1);
    const card = { chip: T.chipId(ctx.shareCodeId, m.kid.id), first: shownFirstV2(ctx, m.kid, name), animal: T.animalFor(m.kid.id) };
    fail(409, 'is_this_you', { candidates: [chosen && label ? { ...card, cls: label } : card] });
  }
  if (m.outcome === 'ask') {
    step(m.need, m.hits.length);
    fail(409, 'ask_more', { need: m.need, first: shownFirstV2(ctx, m.hits[0], name), ...clsLine });
  }
  if (m.same) {
    step('not_sure', m.same);
    return fail(409, 'not_found', { typed: name, ...clsLine, same: m.same });
  }
  step('name', 0);
  return fail(409, 'not_found', { typed: name, ...clsLine });
}

/** whoPlayed under v2: today's rows / not_played / summary, from the hand-out's class, plus provisional. */
async function whoPlayedV2(ctx) {
  const na = await IdRoster.nonAttempters({ shareCodeId: ctx.shareCodeId });
  const provisional = na.provisional.map((p) => ({ ref: p.sessionId, first: firstName(p.typed), correct: p.correct, total: p.total, ...(p.suggest ? { suggest: p.suggest } : {}) }));
  const rows = [
    ...provisional.map((p) => ({ ref: p.ref, first: p.first, roll: null, on_list: false, correct: p.correct, total: p.total })),
    ...na.played.map((p) => ({ ref: p.sessionId, first: p.first, roll: p.number, on_list: p.onList, correct: p.correct, total: p.total })),
  ].sort((a, b) => (a.on_list - b.on_list) || ((a.roll || 0) - (b.roll || 0)) || a.first.localeCompare(b.first));
  const total = (await loadQuestions(ctx.quizId)).length || Math.max(0, ...rows.map((r) => r.total));
  const avg = rows.length ? Math.round((rows.reduce((x, r) => x + r.correct, 0) / rows.length) * 10) / 10 : null;
  return {
    roster: na.class.state === 'known',
    class: { state: na.class.state, label: na.class.label, classes: na.class.classes },
    summary: {
      played: rows.length, on_list: rows.filter((r) => r.on_list).length, of: na.class.of, avg, total,
      hardest: await hardestQuestion(ctx.quizId, rows.map((r) => r.ref)),
    },
    not_played: na.notPlayed ? na.notPlayed.map((k) => ({ studentId: k.studentId, first: k.first, roll: k.number })) : null,
    rows,
    provisional,
  };
}

/**
 * "This is <child>": the typed (provisional) students row the finish was on is the chosen
 * child, so it is closed the way a merged duplicate is — status 'merged', merged_into the
 * survivor, not active — and no list or roster reads it as a child again. Only a typed row:
 * one with no class list and no active enrolment anywhere (a listed child is a real child,
 * never merged by this action). Best effort: the finish has already moved. → merged or not.
 */
async function mergeTypedInto(typedId, targetId) {
  if (!typedId || !targetId || typedId === targetId) return false;
  try {
    const { data: enr, error: eErr } = await supabase.from('class_enrollments').select('id').eq('student_id', typedId).eq('is_active', true);
    if (eErr || (enr && enr.length)) return false;
    const { data, error } = await supabase.from('students')
      .update({ status: 'merged', merged_into: targetId, is_active: false, updated_at: new Date().toISOString() })
      .eq('id', typedId).is('list_id', null).eq('status', 'active')
      .select('id');
    if (error) {
      logToFile('⚠️ web-quiz: typed child not marked merged', { studentId: typedId, error: error.message });
      return false;
    }
    return Boolean(data && data.length);
  } catch (err) {
    logToFile('⚠️ web-quiz: typed child not marked merged', { studentId: typedId, error: err.message });
    return false;
  }
}

/** The teacher's reconcile under v2: { ref, studentId } moves a finish onto a class child; { ref, add } enrols the typed child. */
async function fixWhoV2(ctx, body) {
  const r = await Identity.resolveQuizClass({ teacherUserId: ctx.teacherUserId, quizId: ctx.quizId, shareCodeId: ctx.shareCodeId });
  if (!r || r.state !== 'known') fail(409, 'which_class', { classes: askOf(ctx, (r && r.classes) || []) });
  const kids = (await IdRoster.rosterOf(r.class)) || [];
  const { data: s } = await supabase.from('quiz_sessions')
    .select('id, student_id, student_name, user_id, share_code_id, invited_by_student_id, status, correct_answers, total_questions_answered')
    .eq('id', String(body.ref || '')).eq('share_code_id', ctx.shareCodeId).maybeSingle();
  if (!s || s.user_id || s.invited_by_student_id || !s.student_id) fail(404, 'not_found');
  const label = r.class.label || null;
  const row = (patch, kid) => ({ ref: s.id, first: kid ? kid.first : firstName(patch.student_name || s.student_name), roll: kid ? kid.number : null,
    on_list: Boolean(kid), correct: s.correct_answers || 0, total: s.total_questions_answered || 0 });
  if (body.studentId) {
    const target = IdRoster.findKid(kids, String(body.studentId));
    if (!target) fail(404, 'student_unknown');
    const patch = { student_id: target.id, student_name: target.student_name, student_class: label };
    const { error } = await supabase.from('quiz_sessions').update(patch).eq('id', s.id).eq('share_code_id', ctx.shareCodeId);
    if (error) fail(502, 'db_unavailable');
    const fromListed = Boolean(IdRoster.findKid(kids, s.student_id));
    const merged = fromListed ? false : await mergeTypedInto(s.student_id, target.id);
    logEvent('web_quiz.identity_fixed', { sessionId: s.id, shareCodeId: ctx.shareCodeId, fromListed, merged });
    return { ok: true, row: row(patch, target) };
  }
  // { add: true }: the typed child joins the class list (ClassService, the same enrolment /roster makes).
  if (IdRoster.findKid(kids, s.student_id)) return { ok: true, already: true, row: row({}, IdRoster.findKid(kids, s.student_id)) };
  if (!r.class.id) fail(400, 'bad_request', { why: 'no_class' });
  const ClassService = require('../classes/class.service');
  const out = await ClassService.enrollExistingStudent({ classId: r.class.id, teacherUserId: ctx.teacherUserId, studentId: s.student_id });
  if (out.error === 'not_assigned') fail(403, 'not_your_class');
  if (out.error) fail(502, 'db_unavailable');
  await supabase.from('quiz_sessions').update({ student_class: label }).eq('id', s.id).eq('share_code_id', ctx.shareCodeId);
  IdRoster._forgetClass(r.class.id);
  logEvent('web_quiz.identity_enrolled', { sessionId: s.id, shareCodeId: ctx.shareCodeId });
  // The list number the child was given, so the report's notice can name it.
  return { ok: true, row: { ...row({}, null), on_list: true, roll: out.rollNumber != null ? Number(out.rollNumber) : null } };
}

/**
 * The teacher's report token (`tr`) for this code: same teacher, and a token for this quiz or
 * for all of the teacher's quizzes (signed kind 'tr'; a child's or preview token is refused).
 */
const { verifyTeacherReport } = require('./teacher-report-token');
function teacherReportOk(tr, ctx) {
  const tok = verifyTeacherReport(tr);
  return Boolean(tok && tok.teacherId === ctx.teacherUserId && (tok.quizId == null || tok.quizId === ctx.quizId));
}

/** The teacher of this code: their preview link (`p`) or their report token (`tr`). */
function requireTeacherOf(body, ctx) {
  if (body.p && isPreviewFor(body.p, ctx)) return;
  if (body.tr && teacherReportOk(body.tr, ctx)) return;
  fail(401, 'bad_token');
}

/**
 * POST /who/class — the teacher says which class an unbound hand-out was for
 * (the report's "Which class was this for?"). Writes quiz_share_codes.class_id,
 * so the children's page is bound from then on.
 */
async function whoClass(body = {}) {
  requireOn();
  const ctx = await resolveCode(body.code);
  requireTeacherOf(body, ctx);
  const all = await Identity.resolveQuizClass({ teacherUserId: ctx.teacherUserId });
  const cls = ((all && all.classes) || []).find((c) => IdRoster.classKeyV2(ctx.shareCodeId, c) === String(body.key || ''));
  if (!cls) fail(404, 'class_unknown');
  if (!cls.id) fail(400, 'bad_request', { why: 'no_class' });
  const { error } = await supabase.from('quiz_share_codes').update({ class_id: cls.id }).eq('id', ctx.shareCodeId);
  // The migration not applied here: a write naming the column fails PGRST204 (a read, 42703).
  if (error && (error.code === 'PGRST204' || error.code === '42703')) fail(503, 'not_ready');
  if (error) fail(502, 'db_unavailable');
  logEvent('web_quiz.identity_class_bound', { shareCodeId: ctx.shareCodeId, by: body.p ? 'preview' : 'report' });
  return { ok: true, class: { label: cls.label || '' } };
}

// ─── E4 answers ─────────────────────────────────────────────────────────────

/** The name the page shows for this child (an Urdu quiz: the class list's Urdu spelling), looked up once per session. */
async function pulseName(s) {
  const known = Pulse.knownName(s.id);
  if (known !== undefined) return known;
  const nameOf = await shownNames(await codeLanguage(s.share_code_id), [s.student_id]);
  return Pulse.rememberName(s.id, nameOf(s.student_id, s.student_name));
}

async function recordAnswers(body = {}) {
  requireOn();
  const { s } = await sessionFromToken(body.st);
  const list = Array.isArray(body.a) ? body.a : null;
  if (!list || !list.length || list.length > 20) fail(400, 'bad_request', { why: 'a' });
  const out = { recorded: [], dup: [], unknown: [] };
  if (s.status === 'completed') {
    // A finished quiz takes no more answers; the page's late flush is harmless.
    list.forEach((a) => out.dup.push(String(a && a.qid)));
    return { ...out, closed: true };
  }
  const rows = await loadQuestions(s.quiz_id);
  const questions = sittingQuestions(rows, await roundSitting(rows, s));
  const byId = new Map(questions.map((q) => [q.id, q]));
  const already = new Set((await answeredIds(s.id)).map((r) => r.question_id));
  const fresh = [];
  for (const a of list) {
    const qid = a && typeof a.qid === 'string' ? a.qid : null;
    const q = qid ? byId.get(qid) : null;
    const slot = a && typeof a.slot === 'string' ? a.slot.toUpperCase() : '';
    if (!q || !SLOT_RX.test(slot)) { out.unknown.push(String(qid)); continue; }
    if (already.has(qid) || fresh.some((r) => r.question_id === qid)) { out.dup.push(qid); continue; }
    const ms = Number(a.ms);
    fresh.push({
      session_id: s.id, question_id: qid, selected_option: slot,
      is_correct: WebItems.isCorrect(q, slot),
      response_time_seconds: Number.isFinite(ms) && ms >= 0 ? Math.min(3600, Math.round(ms / 1000)) : null,
    });
  }
  if (!fresh.length) return withPulse(s, body, out, fresh, questions);
  // A phone back from offline sends its whole queue at once: one insert, not one per answer.
  const { error } = await supabase.from('quiz_answers').insert(fresh.length === 1 ? fresh[0] : fresh);
  if (!error) {
    fresh.forEach((r) => out.recorded.push(r.question_id));
    return withPulse(s, body, out, fresh, questions);
  }
  if (error.code !== '23505') {
    logToFile('❌ web-quiz: answer insert failed', { sessionId: s.id, error: error.message }, 'error');
    fail(502, 'db_unavailable');
  }
  // The unique (session, question) index refused the batch: another flush landed some of it
  // first (a duplicate is an answer already recorded — the first one is the score). Re-read
  // and write the rest one row at a time.
  const landed = new Set((await answeredIds(s.id)).map((r) => r.question_id));
  for (const r of fresh) {
    if (landed.has(r.question_id)) { out.dup.push(r.question_id); continue; }
    const { error: e1 } = await supabase.from('quiz_answers').insert(r);
    if (e1 && e1.code === '23505') { out.dup.push(r.question_id); continue; }
    if (e1) {
      logToFile('❌ web-quiz: answer insert failed', { sessionId: s.id, error: e1.message }, 'error');
      fail(502, 'db_unavailable');
    }
    out.recorded.push(r.question_id);
  }
  return withPulse(s, body, out, fresh, questions);
}

/**
 * Peer pulse (web-quiz-pulse.js): this child's newly recorded RIGHT answers go into the class's ring
 * (never the teacher's preview), with the number the child saw; the response carries classmates'
 * right answers since the page's `since`, only when there are some.
 */
async function withPulse(s, body, out, rows, questions) {
  const right = s.user_id ? [] : rows.filter((r) => r.is_correct && out.recorded.includes(r.question_id));
  if (right.length) {
    // The name the page shows (an Urdu quiz: the class list's Urdu spelling), once per session; a friend has none.
    const first = s.invited_by_student_id ? null : await pulseName(s);
    // web_quiz_order_seed: each child sits their own order, so the event names its question too (each page shows its own number)
    const named = OrderSeed.onFor(await require('./web-quiz-hub-flags').flags(), s.share_code_id);
    right.forEach((r) => Pulse.push({
      shareCodeId: s.share_code_id, sessionId: s.id, first,
      qn: questions.findIndex((q) => q.id === r.question_id) + 1, invited: Boolean(s.invited_by_student_id),
      ...(named ? { qid: r.question_id } : {}),
    }));
  }
  // An invited friend is not in the class: they never see classmates (their own right answers still reach the class as "a friend").
  const pulse = s.invited_by_student_id ? [] : Pulse.since({ shareCodeId: s.share_code_id, sessionId: s.id, sinceMs: body.since });
  return pulse.length ? { ...out, pulse } : out;
}

// ─── E5 finish ──────────────────────────────────────────────────────────────

/** The challenge code this child forwards: one per child per class code, reused. */
async function challengeCodeFor(s) {
  if (!s.student_id || s.user_id) return null;
  try {
    const { data: have } = await dbRead('challengeCodeFor:quiz_share_codes:1', (db) => db.from('quiz_share_codes').select('code, active, expires_at')
      .eq('invited_by_student_id', s.student_id).eq('parent_share_code_id', s.share_code_id).limit(1));
    const live = (have || []).find((c) => c.active !== false && (!c.expires_at || new Date(c.expires_at) > new Date()));
    if (live) return live.code;
    const { data: parent } = await dbRead('challengeCodeFor:quiz_share_codes:2', (db) => db.from('quiz_share_codes')
      .select('id, quiz_id, video_id, teacher_user_id, teacher_name, topic, language').eq('id', s.share_code_id).maybeSingle());
    if (!parent) return null;
    const { randomCode } = require('./video-quiz-share.service');
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const { data, error } = await supabase.from('quiz_share_codes').insert({
        code: randomCode(), quiz_id: parent.quiz_id, teacher_user_id: parent.teacher_user_id,
        video_id: parent.video_id, teacher_name: parent.teacher_name, topic: parent.topic, language: parent.language,
        invited_by_student_id: s.student_id, parent_share_code_id: parent.id,
        expires_at: new Date(Date.now() + 30 * 86400000).toISOString(),
      }).select('id, code').single();
      if (!error && data) return data.code;
      if (error && error.code !== '23505') break;
    }
  } catch (e) {
    logToFile('⚠️ web-quiz: challenge code unavailable', { error: e.message });
  }
  return null;
}

/** E5, timed: one web_quiz.finish_timing line per call (each step, total; labels and numbers only, never an id). */
function finishSession(body = {}) {
  return Steps.run('finish', {}, (mark) => finishSessionTimed(body, mark));
}

async function finishSessionTimed(body = {}, mark = () => {}) {
  requireOn();
  const fast = Fast.on();
  const { s, tok } = await sessionFromToken(body.st);
  mark('session');
  // Fast finish (web_quiz_fast): the answers need only the session, so they are read beside the questions.
  const answersP = fast ? Fast.early(answeredIds(s.id)) : null;
  const rows = await loadQuestions(s.quiz_id);
  const sitting = await roundSitting(rows, s);
  const questions = sittingQuestions(rows, sitting);
  mark('questions');
  const answers = await (answersP || answeredIds(s.id));
  mark('answers');
  const byQ = new Map(answers.map((a) => [a.question_id, a]));
  const served = questions.filter((q) => byQ.has(q.id));
  const total = served.length;
  const correct = served.filter((q) => byQ.get(q.id).is_correct).length;
  // Today's floors (video-quiz.service finish): nothing answered is not a
  // score, and fewer than half the quiz is started-but-unfinished.
  const need = Math.ceil(questions.length / 2);
  if (!total || total < need) fail(409, 'too_few_answered', { answered: total, need });
  const pct = Math.round((correct / total) * 100);
  const level = levelFor(pct);
  // Fast finish: the scorecard's lookups that need only the session start now, beside the completion write (none of
  // them reads this session's own completion: the earlier finish and best score leave it out, a friend's score is the
  // challenger's). Each is awaited where today's code reads it, so a failure surfaces as today; a lookup today's code
  // skips (the best score of a first finish, a class line not counted) is read and set aside.
  const pre = fast ? {
    prior: Fast.early(priorFinish(s.share_code_id, s.student_id, s.id)),
    names: Fast.early((async () => shownNames(s.student_id ? await codeLanguage(s.share_code_id) : null, [s.student_id]))()),
    classCode: Fast.early(classCodeOf(s)),
    storyBoard: Fast.early(require('./story-board').refused(s.quiz_id)),
    best: s.user_id ? null : Fast.early(bestField(s)),
    vs: s.invited_by_student_id && s.invited_by_student_id !== s.student_id ? Fast.early(versus(s, { correct, total })) : null,
    next: Fast.early(nextLesson(s)),
    door: Fast.early(require('./web-quiz-hub-door').field(s)),
    jugnu: Fast.early(require('./web-quiz-card').field(s)),
    fold: Fast.early(require('./web-quiz-hub-door').foldField(s)),
  } : null;

  const firstFinish = s.status !== 'completed';
  if (firstFinish) {
    const { error } = await supabase.from('quiz_sessions').update({
      status: 'completed', total_questions_answered: total, correct_answers: correct,
      mastery_percentage: pct, mastery_level: level, completed_at: new Date().toISOString(),
    }).eq('id', s.id);
    if (error) {
      logToFile('❌ web-quiz: could not complete session', { sessionId: s.id, error: error.message }, 'error');
      fail(502, 'db_unavailable');
    }
    // With the quiz stream on it, not awaited: the funnel watcher counts web finishes (bd-4dkwaf).
    require('./web-quiz-finish-event').emitFinished(s, pct, quizSourceOf);
    logEvent('web_quiz.session_completed', { sessionId: s.id, shareCodeId: s.share_code_id, correct, total, pct });
    // an evening round's sitting, once (its first finish): how many of the child's recall items came back right
    if (!sitting.round_plain && !s.user_id) {
      Round().noteRound('done', questions, { n_recall_right: served.filter((q) => q.media && q.media.round === 'recall' && byQ.get(q.id).is_correct).length });
    }
  }
  mark('complete', { completed_now: s.status !== 'completed' });
  // Fast finish: after the write, the challenge code (it may write one) and the class's finishers today (they must
  // see this completion) start together.
  if (pre) {
    pre.challenge = Fast.early(challengeCodeFor(s));
    pre.place = !s.user_id && !s.invited_by_student_id ? Fast.early(classFinishersToday(s.share_code_id)) : null;
  }
  const got = (key, start) => (pre ? pre[key] : start());

  const prior = await got('prior', () => priorFinish(s.share_code_id, s.student_id, s.id));
  mark('prior');
  // Counted when no OTHER attempt finished before this one.
  const earlier = prior && s.completed_at && String(prior.completed_at) > String(s.completed_at) ? null : prior;
  const counted = countedFor(earlier, tok.d, Boolean(s.user_id));
  const nameOf = await got('names', async () => shownNames(s.student_id ? await codeLanguage(s.share_code_id) : null, [s.student_id]));
  const first = nameOf(s.student_id, s.student_name);
  mark('names');
  const challengeCode = await got('challenge', () => challengeCodeFor(s));
  mark('challenge');
  const classCode = await got('classCode', () => classCodeOf(s));
  // A storybook has no class table (story-board.js, switch off: never read): its finish mints no class picture.
  const classArt = classCode && !s.invited_by_student_id && !(await got('storyBoard', () => require('./story-board').refused(s.quiz_id)));
  mark('class_code');
  // The card's remaining reads, in the order the payload used to await them, each timed.
  const best = earlier && !s.user_id ? await got('best', () => bestField(s)) : {};
  mark('best');
  const place = counted.counted && !s.user_id && !s.invited_by_student_id ? childPlace(placeToday(await got('place', () => classFinishersToday(s.share_code_id)), s.id)) : {};
  mark('place');
  const vs = s.invited_by_student_id && s.invited_by_student_id !== s.student_id ? await got('vs', () => versus(s, { correct, total })) : {};
  mark('versus');
  const next = await got('next', () => nextLesson(s));
  mark('next_lesson');
  const door = await got('door', () => require('./web-quiz-hub-door').field(s));
  mark('hub_door');
  // The Jugnu card (web-quiz-card.js; app_settings web_quiz_challenge_card): {} with the switch off.
  const jugnu = await got('jugnu', () => require('./web-quiz-card').field(s));
  // The child home on (web_quiz_home_v3): the card folds to the card and one next thing; {} with it off.
  const fold = await got('fold', () => require('./web-quiz-hub-door').foldField(s));
  // Keep this attempt (table quiz_attempts, switch web_quiz_keep_attempts): after the card's reads so it never moves them,
  // never awaited, reply unchanged. Only the finish that completed the session.
  if (firstFinish) require('./quiz-attempt-log').keep({ session: s, served, byQ, keyFor: WebItems.keyFor, channel: 'web' });
  return {
    score: { correct, total, pct, level },
    ...counted,
    review: served.map((q) => ({
      qid: q.id, picked: byQ.get(q.id).selected_option, correct_slot: WebItems.keyFor(q),
      ok: Boolean(byQ.get(q.id).is_correct), why: q.explanation || null,
    })),
    card: {
      first, animal: T.animalFor(s.student_id || s.id), correct, total, stars: correct,
      // A practice round: the card says so and carries the kept first-try score the league shows.
      ...(earlier && !s.user_id ? { practice: true, kept: { correct: earlier.correct_answers || 0, total: earlier.total_questions_answered || 0 } } : {}),
      // A practice round's goal: the best earlier score on this code, so the card can say "New best!".
      ...best,
      ...place,
    },
    challenge_code: challengeCode,
    // A friend's challenge: who won against the score the landing showed them.
    // (Never against themselves: a child who opens their own challenge link is not their own challenger.)
    ...vs,
    // The signed ids of the pictures this child can share (web-quiz-art.js).
    // A teacher's own run (user_id set) has no card: web-quiz-art refuses it, so its id could never draw (bd-ehz254.14).
    art: { card: s.user_id ? null : Art.artId('c', s.id), invite: challengeCode ? Art.artId('i', challengeCode) : null, class: classArt ? Art.artId('l', s.id) : null,
      // The class picture (nobody named) the shared table link /q/<CODE>/class previews as: getQuiz's art.class.
      table: classArt ? Art.artId('l', classCode) : null },
    // M4b library: a video quiz's scorecard offers the next lesson ("Next in this chapter").
    ...next,
    // The card's door to this child's hub (web-quiz-hub-door.js), with the hub and the door switched on.
    ...door,
    ...jugnu,
    ...fold,
    // "Remind me tomorrow" under the next step (web_quiz_push_remind): {} with it off.
    ...require('../push/web-quiz-push-field').pushField(),
  };
}

/**
 * bd-safqef.2: a child's sitting with EVERY question answered whose finish never arrived (the page closed before the
 * score, an offline finish never sent) is completed from the server with the finish's own scoring, write and events
 * (session_completed carries by:'server'). Only an in_progress sitting of a named child, never a teacher's own run; the
 * write is conditional on in_progress, so a page finish racing it completes the row once. → {correct,total,pct} | null.
 */
async function completeAnswered(s) {
  if (!s || s.status !== 'in_progress' || !s.student_id || s.user_id) return null;
  const rows = await loadQuestions(s.quiz_id);
  const questions = sittingQuestions(rows, await roundSitting(rows, s));
  if (!questions.length) return null;   // a storybook send: no questions, nothing to finish, no answers read
  const byQ = new Map((await answeredIds(s.id)).map((a) => [a.question_id, a]));
  if (questions.some((q) => !byQ.has(q.id))) return null;
  const total = questions.length;
  const correct = questions.filter((q) => byQ.get(q.id).is_correct).length;
  const pct = Math.round((correct / total) * 100);
  const { data, error } = await supabase.from('quiz_sessions').update({
    status: 'completed', total_questions_answered: total, correct_answers: correct,
    mastery_percentage: pct, mastery_level: levelFor(pct), completed_at: new Date().toISOString(),
  }).eq('id', s.id).eq('status', 'in_progress').select('id');
  if (error || !data || !data.length) return null;
  require('./web-quiz-finish-event').emitFinished(s, pct, quizSourceOf);
  logEvent('web_quiz.session_completed', { sessionId: s.id, shareCodeId: s.share_code_id, correct, total, pct, by: 'server' });
  return { correct, total, pct };
}

/** The class code a session was played on (the scorecard's class picture), or null. */
async function classCodeOf(s) {
  const { data: scRow } = await dbRead('finishSession:quiz_share_codes:1', (db) => db.from('quiz_share_codes').select('code').eq('id', s.share_code_id).maybeSingle());
  return (scRow && scRow.code) || null;
}

async function bestField(s) {
  const best = await bestBefore(s.share_code_id, s.student_id, s.id);
  return best ? { best } : {};
}

/** {next} for a video quiz with the library on, else nothing (the payload stays today's). */
async function nextLesson(s) {
  if (!(await require('./web-quiz-library-flag').libraryOn())) return {};
  const next = await require('./web-quiz-bank').nextInChapter({ quizId: s.quiz_id, studentId: s.student_id, shareCodeId: s.share_code_id });
  return next ? { next } : {};
}

async function versus(s, mine) {
  try {
    const ch = await challengeOf({ shareCodeId: s.share_code_id, invitedByStudentId: s.invited_by_student_id, lang: await codeLanguage(s.share_code_id) });
    return ch ? { vs: { ...ch, outcome: challengeOutcome(mine, ch) } } : {};
  } catch (e) {
    logToFile('⚠️ web-quiz: challenge outcome unavailable', { sessionId: s.id, error: e.message });
    return {};
  }
}

/** Today's (PKT) counted class finishers of one class code: first finish per child, no teacher, no invited friend. */
async function classFinishersToday(shareCodeId) {
  try {
    const { data } = await dbRead('classFinishersToday:quiz_sessions:1', (db) => db.from('quiz_sessions').select('id, student_id, user_id, status, completed_at, created_at')
      .eq('share_code_id', shareCodeId).is('invited_by_student_id', null).eq('status', 'completed').gte('completed_at', pktMidnightIso()));
    return oneAttemptPerChild((data || []).filter((r) => !r.user_id), { rule: 'first_completed' });
  } catch (e) {
    logToFile('⚠️ web-quiz: class finishers unavailable', { error: e.message });
    return [];
  }
}

/** The card's class line, never a count under 5: nth from 5 up; under 5 only done_today (the page's "You finished this quiz today!"). */
function childPlace(p) {
  if (!p || !p.nth) return {};
  return p.nth >= CLASS_COUNT_FLOOR ? { nth: p.nth } : { done_today: true };
}

/** The card's "6 children in your class finished this quiz today.": how many finished up to and including this session ({} when it is not one). Pure. */
function placeToday(rows, sessionId) {
  const mine = rows.find((r) => r.id === sessionId);
  return mine ? { nth: rows.filter((r) => String(r.completed_at) <= String(mine.completed_at)).length } : {};
}

// ─── E6 the class league table ─────────────────────────────────────────────

/** Ranked by score (pct, then correct); ties share a place (1, 1, 3). Pure. */
function rankRows(rows) {
  const sorted = [...rows].sort((a, b) => (b.pct - a.pct) || (b.correct - a.correct) || a.first.localeCompare(b.first));
  let place = 0;
  return sorted.map((r, i) => {
    const prev = sorted[i - 1];
    if (!prev || prev.pct !== r.pct || prev.correct !== r.correct) place = i + 1;
    return { ...r, place };
  });
}

async function board(code, { st } = {}) {
  requireOn();
  // app_settings web_quiz_class_doors: `class_doors: true` marks the table's one primary on the page
  const doors = require('./web-quiz-class-doors-flag').on().catch(() => false);
  const ctx = await resolveCode(code);
  // A friend's challenge code is not the class: its table (classmates' first names) is not theirs to see.
  if (ctx.invitedByStudentId) fail(404, 'not_found');
  // The watch quiz (and any code under it) has no class: its table would be every class-less child. No root set: today's.
  // First, so a watch code never starts the twin read.
  if (await watchBoard(ctx)) fail(404, 'not_found');
  // A storybook the teacher sent has no class table (web_quiz_story_board_refuse; off: today's board, no extra read).
  if (await require('./story-board').refused(ctx.quizId)) fail(404, 'no_board');
  // The quiz's twin in the other language, read beside the table only with the switch on (web-quiz-class-twin).
  const Twin = require('./web-quiz-class-twin');
  const twinP = doors.then((on) => (on ? Twin.find(ctx) : null));
  const report = require('./video-quiz-report.service');
  // The teacher report's own loader: self-tests and invited friends out, one
  // attempt per child (first finished for a web-arm quiz).
  const cls = await report.loadClassRows(ctx.shareCodeId);
  const nameOf = await shownNames(ctx.lang, ((cls && cls.rows) || []).map((r) => r.studentId));
  const rows = ((cls && cls.rows) || []).map((r) => ({
    sessionId: r.sessionId, studentId: r.studentId, first: nameOf(r.studentId, r.name),
    animal: T.animalFor(r.studentId || r.sessionId), correct: r.correct, total: r.total, pct: r.pct, studentClass: r.studentClass,
  }));
  const ranked = rankRows(rows);
  const n = ranked.length;
  const out = {
    finishers_n: n,
    class_avg_pct: n ? Math.round(ranked.reduce((a, r) => a + (r.pct || 0), 0) / n) : 0,
    rows: ranked.slice(0, BOARD_TOP).map((r) => ({ place: r.place, first: r.first, animal: r.animal, correct: r.correct, total: r.total })),
    more_n: Math.max(0, n - BOARD_TOP),
  };
  let me = null;
  if (st) {
    const tok = T.verify(st, 's');
    if (tok && tok.sc === ctx.shareCodeId) {
      const { data: s } = await dbRead('board:quiz_sessions:1', (db) => db.from('quiz_sessions').select('id, student_id').eq('id', tok.sid).maybeSingle());
      const mine = s && ranked.find((r) => (s.student_id ? r.studentId === s.student_id : r.sessionId === s.id));
      if (mine) { me = mine; out.you = { place: mine.place, correct: mine.correct, total: mine.total, pct: mine.pct }; }
    }
  }
  if (await doors) {
    out.class_doors = true;
    // The child's own class as the teacher's report reads it (what the child typed, one format), and whether every
    // row is of it: the page titles the table "Class 3" only then. Only a grade number counts: the field is free text,
    // and on real rows it sometimes holds a word or a name, which must never become a title.
    const classOf = (r) => { const c = normaliseClasses([r.studentClass])[0]; return /^(1[0-2]|[1-9])$/.test(c || '') ? c : null; };
    const mc = me && classOf(me);
    if (mc) { out.my_class = mc; out.one_class = ranked.every((r) => classOf(r) === mc); }
    // A table of more than one class: the child's own class on its own, re-ranked (the page's "Only Class 3" chip).
    // Its rows are the table's own shape; no row carries a class.
    if (mc && !out.one_class) {
      const own = rankRows(ranked.filter((r) => classOf(r) === mc).map(({ place, ...r }) => r));
      const you = own.find((r) => r.sessionId === me.sessionId);
      out.only = {
        finishers_n: own.length,
        class_avg_pct: Math.round(own.reduce((a, r) => a + (r.pct || 0), 0) / own.length),
        rows: own.slice(0, BOARD_TOP).map((r) => ({ place: r.place, first: r.first, animal: r.animal, correct: r.correct, total: r.total })),
        more_n: Math.max(0, own.length - BOARD_TOP),
        ...(you ? { you: { place: you.place, correct: you.correct, total: you.total, pct: you.pct } } : {}),
      };
    }
    // The same lesson in the other language (Play from a table shown in the child's language opens it).
    const twin = Twin.shown(await twinP, me && me.studentId);
    if (twin) out.twin = twin;
  }
  return out;
}

// ─── E7 me ──────────────────────────────────────────────────────────────────

async function me(body = {}) {
  requireOn();
  const ctx = await resolveCode(body.code);
  const wanted = new Set((Array.isArray(body.chips) ? body.chips : []).slice(0, 10).map(String));
  const chips = (await classChips(ctx)).filter((c) => wanted.has(c.chip));
  const out = { history: [], friends_finished: [] };
  if (!chips.length) return out;
  const chipOf = new Map(chips.map((c) => [c.studentId, c.chip]));
  const ids = chips.map((c) => c.studentId);
  const { data: mine } = await supabase.from('quiz_sessions')
    .select('id, student_id, share_code_id, correct_answers, total_questions_answered, mastery_percentage, completed_at')
    .in('student_id', ids).eq('status', 'completed').order('completed_at', { ascending: false }).limit(30);
  const { data: friends } = await supabase.from('quiz_sessions')
    .select('id, student_name, invited_by_student_id, share_code_id, correct_answers, total_questions_answered, completed_at')
    .in('invited_by_student_id', ids).eq('status', 'completed').order('completed_at', { ascending: false }).limit(20);
  const codeIds = [...new Set([...(mine || []), ...(friends || [])].map((r) => r.share_code_id).filter(Boolean))];
  const topics = new Map();
  const vids = new Map();
  if (codeIds.length) {
    const { data: codes } = await supabase.from('quiz_share_codes').select('id, topic, video_id').in('id', codeIds);
    (codes || []).forEach((c) => { topics.set(c.id, c.topic || ''); if (c.video_id) vids.set(c.id, c.video_id); });
  }
  // web_quiz_videos_ur_titles: a video lesson's row carries its Urdu-script name (an Urdu page shows it); off: not read
  const urs = new Map(await Promise.all([...vids].map(async ([id, vid]) => [id, (await urTopicOf(vid)).topic_ur])));
  const urOf = (codeId) => (urs.get(codeId) ? { topic_ur: urs.get(codeId) } : {});
  out.history = (mine || []).map((r) => ({
    chip: chipOf.get(r.student_id), topic: topics.get(r.share_code_id) || '', ...urOf(r.share_code_id),
    date: String(r.completed_at || '').slice(0, 10), correct: r.correct_answers || 0,
    total: r.total_questions_answered || 0, pct: r.mastery_percentage || 0,
  }));
  // The challenger's score a friend was shown: their FIRST finish on that class code.
  const firstOf = (studentId, codeId) => (mine || []).filter((m) => m.student_id === studentId && m.share_code_id === codeId)
    .sort((a, b) => String(a.completed_at).localeCompare(String(b.completed_at)))[0];
  out.friends_finished = (friends || []).map((r) => {
    const theirs = firstOf(r.invited_by_student_id, r.share_code_id);
    const friend = { correct: r.correct_answers || 0, total: r.total_questions_answered || 0 };
    return {
      chip: chipOf.get(r.invited_by_student_id), first: firstName(r.student_name), topic: topics.get(r.share_code_id) || '', ...urOf(r.share_code_id),
      ...friend,
      ...(theirs ? { outcome: challengeOutcome(friend, { correct: theirs.correct_answers || 0, total: theirs.total_questions_answered || 0 }) } : {}),
    };
  });
  return out;
}

// ─── E8 events ──────────────────────────────────────────────────────────────

const EVENT_NAME_RX = /^[a-z][a-z0-9_]{0,39}$/;
const EVENT_PROPS = Object.freeze({
  code: /^[A-Z0-9]{4,12}$/i, qid: /^[0-9a-f-]{8,64}$/i, slot: /^[A-D]$/i, step: /^[a-z0-9_]{1,32}$/,
  src: /^[a-z0-9_]{1,32}$/, how: /^[a-z0-9_]{1,24}$/, reason: /^[a-z0-9_]{1,40}$/, lang: /^(en|ur)$/, net: /^[a-z0-9_]{1,16}$/, err: /^[a-z0-9_]{1,40}$/,
  file: /^[a-z0-9_.-]{1,40}$/, // an error's script by file name only ('wq.js'), or 'other' / 'page'; never a URL
  part: /^[a-z]{1,4}$/, // which spoken part had no clip (audio_missing): q, opt, stim, fig, left, why, fb, hint
  // M4b library: a bank video's id, a grade, a bank subject name
  vid: /^[0-9a-f-]{36}$/i, g: /^(NURSERY|KG|[1-6])$/, s: /^(English|Maths|Urdu|Science|Geography|General Knowledge|History|Islamic Studies)$/,
  // The share funnel: what the phone could share with, how the child did, and where a page's link came from (push:
  // the child reminder opened it; reminders c1).
  cap: /^(file|native|none)$/, band: /^(low|mid|high)$/, via: /^(invite|card|table|direct|push)$/,
  // The invite ask (web-quiz-invite-ask.js): the arm (a0 today's button, a1 the panel) and the tile tapped.
  v: /^a[01]$/, who: /^(home|cousin|street)$/,
  // class-link: round_done_for_tonight (wq.js, "Done for tonight!" shown): the round's two codes the start's reply named.
  class_link_code: /^[A-HJ-NP-Z2-9]{8,16}$/, round_code: /^[A-Z0-9]{4,12}$/i,
  // the finish-screen install card: where an install meter row came from (the finish screen's card; the hub's rows carry none).
  at: /^(hub|finish)$/,
  // reminders: the hub install card's one outcome per view (hub-play.js): when it was decided, and what held the card first.
  when: /^(render|offer|tour_end|hide)$/, held: /^tour$/,
  // reminders c1: every install meter row's platform (from the user agent) and display mode, so installs count by platform.
  platform: /^(android|ios|desktop|other)$/, display_mode: /^(browser|standalone|minimal-ui|fullscreen)$/,
});
const EVENT_NUMS = ['ms', 'seq', 'n', 'i', 'pct', 't', 'list_ms', 'nav_ms', 'ff_ms', 'ch_i', 'line', 'col'];
const EVENT_BOOLS = ['ok'];
// The voice events' own fields (wq.js clipFacts / playable / probeSrc), on these names only: where the clip came
// from (never its address), its format, the page's view state, ms since the child last touched the page (gms; -1 none),
// and what the phone can play; audio_probe (the sitting's first media_err_4, sent after its audio_fallback): what a
// 2-byte fetch of that clip got back (fst: the HTTP status, or opaque / net / timeout / err; fct: type/subtype only).
// audio_wa (web_quiz_voice_webaudio): a refused clip's Web Audio play, its outcome (ok), how and the step that failed.
const VOICE_EVENTS = new Set(['audio_fallback', 'audio_retry', 'audio_format', 'audio_slow', 'audio_probe', 'audio_wa']);
const VOICE_PROPS = Object.freeze({ host: /^(self|r2|other)$/, fmt: /^(ogg|mp3|m4a|aac|wav|other)$/, vis: /^(hidden|visible)$/, can: /^ogg[01]mp3[01]$/,
  fst: /^([1-5][0-9]{2}|opaque|net|timeout|err)$/, fct: /^[a-z]+\/[a-z0-9.+-]{1,40}$/ });
// A stalled clip's element at give-up (audio_fallback) or at its late start (audio_slow): rs readyState 0-4,
// ns networkState 0-3, buf seconds buffered (wq.js heldFacts).
const VOICE_HELD_EVENTS = new Set(['audio_fallback', 'audio_slow']);
const VOICE_HELD_INTS = Object.freeze({ rs: 4, ns: 3 });
// Page-session telemetry (wq-tel.js; app_settings web_quiz_rich_telemetry): its events and props are kept only
// while the switch is on, so a cached page or a switched-off deployment logs nothing new.
const TEL_NAMES = new Set(['page_start', 'screen_enter', 'screen_leave', 'vis', 'hb', 'page_end']);
const TEL_PROPS = Object.freeze({
  ps: /^[a-z0-9]{8,16}$/, pps: /^[a-z0-9]{8,16}$/, scr: /^[a-z0-9_]{1,24}$/, from: /^[a-z0-9_]{1,24}$/,
  state: /^(hidden|visible)$/, page: /^(quiz|hub|lib|ch)$/,
});
const TEL_NUMS = ['pseq', 'sm', 'total_ms', 'vis_ms', 'count'];
// Jugnu's Book: a class lights count on class_wall_shown (NAME_PROPS below), a finite number or dropped.
const wallNum = (v) => (Number.isFinite(v) ? v : null);
// Events v2 (app_settings web_quiz_events_v2), applied only with it on:
//   w           the writer's mark: the relay stamps p on every page event (SERVER_ONLY below)
//   NAME_PROPS  props scoped to ONE event name: {name: {prop: rule}}; a rule is a regex for a string, or a function
//               (value → kept value | null). For that name it replaces the general rule for the prop (ch_helped's
//               `v` is the help answer, three-valued, and the page sends 0 = on their own, 1 = with help; every
//               other name keeps the A/B arm's /^a[01]$/). A new name-scoped prop is one entry here.
// With v2 on the relay writes `w: 'p'` on every page event (the page never marks itself 's'), and drops a name only
// the server writes (one ev_dropped{why:'server_only', n} per batch), so a console cannot forge a measurement.
// Doors are scoped by (name, door): only quiz_reply, class_link and link_home-shown are server-written.
const SERVER_ONLY = new Set(['m_result', 'm_lost', 'ch_swept', 'lamp_lit', 'light_lit', 'identity_reused', 'sample_window',
  'sample_drawn', 'class_week_forwarded', 'ev_dropped', 'reply_capped']);
const PAGE_BIND = new Set(['bind_offered', 'bind_sent']);
const SERVER_DOORS = new Set(['quiz_reply', 'class_link']);
function serverOnly(e) {
  const n = String((e && e.n) || '');
  if (SERVER_ONLY.has(n) || n.startsWith('class_round_') || n.startsWith('sample_ping_') || (n.startsWith('bind_') && !PAGE_BIND.has(n))) return true;
  if (n === 'door_shown' || n === 'door_tap') return SERVER_DOORS.has(e.door) || (n === 'door_shown' && e.door === 'link_home');
  return false;
}
const DOOR_PROPS = Object.freeze({
  door: /^(card|hub_first|link_home|class_link|install|quiz_reply|shelf|next|tomorrow|friend)$/,
  surface: /^(scorecard|hub|book|end_card|story_time|landing|wa_reply)$/,
  pid: /^[a-z0-9._-]{1,64}$/i, nx: /^(trail|story|numbers|new|seen)$/,
  slot: (v) => (Number.isInteger(v) && v >= 1 && v <= 99 ? v : null),
});
const HELPED_V = /^(self|helped|not_asked)$/;
const helpedV = (v) => (v === 0 ? 'self' : v === 1 ? 'helped' : (typeof v === 'string' && HELPED_V.test(v) ? v : null));
const CARD_SOURCE = /^(quiz|read|story|challenge)$/;
const boolOnly = (v) => (typeof v === 'boolean' ? v : null);
const NAME_PROPS = Object.freeze({
  // The doors (EVENTS §2): which door, on which surface, its 1-based slot as a number (every other name keeps `slot`
  // as the answer letter), a shelf tile's passage id, the next line's choice.
  door_shown: DOOR_PROPS,
  door_tap: DOOR_PROPS,
  ch_helped: Object.freeze({ v: helpedV }),
  // the grown-up's keep answer (web-quiz-trail-page.js) and the keep notice being shown
  ch_audio_consent: Object.freeze({ v: /^(kept_ok|kept_no|not_asked|notice_shown)$/ }),
  bind_offered: Object.freeze({ surface: /^(trail|hub|book|end_card)$/ }),
  // Jugnu's Book: class_wall_shown {shown, term_total?, week_n?} (the class lights line; no class id from the page).
  class_wall_shown: Object.freeze({ shown: /^(total|hidden_under5)$/, term_total: wallNum, week_n: wallNum }),
  // The finish card (web_quiz_card_v3, wq-finish-card.js): the events contract's names beside src/ok/how.
  card_shown: Object.freeze({ source: CARD_SOURCE, share_ok: boolOnly, tried: boolOnly }),
  card_share: Object.freeze({ source: CARD_SOURCE, kind: /^(card_image|invite_link)$/, path: /^(file|native|wa|copy)$/ }),
});
const nameProp = (rule, value) => (typeof rule === 'function' ? rule(value) : (typeof value === 'string' && rule.test(value) ? value : null));
const BATCH_MAX = 20;
const SHARE_PATHS = ['native', 'wa', 'copy', 'file', 'save'];
const SHARE_CODE_RX = /^[A-Z0-9]{4,12}$/i;

/**
 * A share code as the logs may hold it: the first 12 hex of HMAC-SHA256 under the web quiz token secret. A
 * challenge share's code (`to`) and a page open's code meet on this, so a share joins the landing it produced
 * without the code that opens a child's challenge ever being logged in clear. Null without a secret. Pure.
 */
function codeHash(code) {
  const key = T.secret();
  if (!key || typeof code !== 'string' || !SHARE_CODE_RX.test(code)) return null;
  return crypto.createHmac('sha256', key).update(`wqcode|${code.toUpperCase()}`).digest('hex').slice(0, 12);
}
const UA_MAX = 300;
const PROBE_MAX = 4096;

const ERR_MAX = 80;

// A capitalised word a browser itself writes ("[object Event]", "NotAllowedError", "JSON"): kept in an error
// slug. Any other capitalised word past the first unsafe character may be a name, so it becomes '_'.
const BROWSER_WORD = /^(?:[A-Z][A-Za-z]*(?:Error|Exception|Event|Element|Array|Object|Promise|Function|Storage|Request|Response|Worker|Context|Node|List|Buffer|Stream|Track|Source|Target)|Object|Promise|Uncaught|Script|Cannot|Failed|Unexpected|Invalid|Illegal|Maximum|Unhandled|Rejection|Error|Event|JSON|URL|NaN|Infinity|Window|Document|Navigator|Audio|Video|Image|Blob|File|Symbol|Math|Date|Number|String|Boolean|Array|WebSocket|Notification|Network|Timeout)$/;

/**
 * An error event's reason, safe to log, as a slug: lower-cased, cut before any URL, every run of characters
 * outside [a-z0-9_ .:-] one '_', token-like words removed, at most 80 characters. A browser's own message
 * ("[object Event]", "Cannot read properties of null (reading 'x')") is the only clue to a page that broke on
 * a real phone, so it is kept as a slug instead of being cut at its first '[' or quote. Past that first unsafe
 * character a capitalised word that is not a browser's own word is '_', so a name there is no more readable
 * than when the message was cut at that point. `whole` (an unhandled rejection's reason, which can be any value
 * the page held) applies that from the first character. Text with nothing Latin left is 'unreadable'. Pure.
 */
function safeErr(v, { whole = false } = {}) {
  if (typeof v !== 'string') return null;
  let s = v;
  const url = s.search(/[a-z][a-z0-9+.-]*:\/\//i);
  if (url >= 0) s = s.slice(0, url);
  if (!s.trim()) return null;
  const bad = whole ? 0 : s.toLowerCase().search(/[^a-z0-9_ .:-]/);
  if (bad >= 0) s = s.slice(0, bad) + s.slice(bad).replace(/(^|[^A-Za-z])([A-Z][A-Za-z]*)/g, (m, pre, w) => pre + (BROWSER_WORD.test(w) ? w : '_'));
  s = s.toLowerCase().replace(/[^a-z0-9_ .:-]+/g, '_').replace(/_+/g, '_');
  // A long word with digits in it is a token or an id, never a reason.
  s = s.replace(/(^|[ .:-])(?=[a-z0-9_]*[0-9])[a-z0-9_]{20,}/g, '$1').replace(/ {2,}/g, ' ');
  if (s.length > ERR_MAX) {
    const cut = s.slice(0, ERR_MAX + 1).lastIndexOf(' ');
    s = s.slice(0, cut > 0 ? cut : ERR_MAX);
  }
  s = s.replace(/^[ ._:-]+|[ ._:-]+$/g, '');
  return s || 'unreadable';
}

/**
 * Which app's browser a UA is: whatsapp (WhatsApp's own browser: "WA4A/<v>" or "WhatsApp"), webview (another
 * app's: Android "; wv)", or Facebook/Instagram on iPhone), samsung (Samsung Internet), else browser. Pure.
 */
function uaApp(ua) {
  const s = String(ua || '');
  if (/\bWA4A\/|WhatsApp/.test(s)) return 'whatsapp';
  if (/; wv\)|FBAN|FBAV|Instagram/.test(s)) return 'webview';
  if (/SamsungBrowser\//.test(s)) return 'samsung';
  return 'browser';
}

/**
 * Keep only allow-listed props of the right shape: no names, no free text, no phone. `rich`: the page-session
 * telemetry switch (TEL_NAMES / TEL_PROPS / TEL_NUMS are dropped while it is off). `v2`: web_quiz_events_v2
 * (ch_helped keeps its three-valued answer). Pure.
 */
// The folded card's next_pick kinds: the slot's own, a list (a child's name never rides `kind`).
const NEXT_PICK_KINDS = new Set(['story', 'storybook', 'game', 'read', 'listen', 'video', 'quiz', 'trail']);

function cleanEvent(e, { rich = false, v2 = false } = {}) {
  if (!e || typeof e !== 'object' || !EVENT_NAME_RX.test(String(e.n || ''))) return null;
  if (!rich && TEL_NAMES.has(e.n)) return null;
  const props = {};
  for (const [k, rx] of Object.entries(EVENT_PROPS)) {
    if (typeof e[k] === 'string' && rx.test(e[k])) props[k] = e[k];
  }
  if (v2 && serverOnly(e)) return null;
  if (v2) {
    props.w = 'p';
    const scoped = Object.prototype.hasOwnProperty.call(NAME_PROPS, e.n) ? NAME_PROPS[e.n] : null;
    if (scoped) {
      for (const [k, rule] of Object.entries(scoped)) {
        delete props[k];
        const kept = nameProp(rule, e[k]);
        if (kept != null) props[k] = kept;
      }
    }
  }
  if (rich) {
    for (const [k, rx] of Object.entries(TEL_PROPS)) if (typeof e[k] === 'string' && rx.test(e[k])) props[k] = e[k];
    for (const k of TEL_NUMS) {
      const v = Number(e[k]);
      if (e[k] !== undefined && e[k] !== null && e[k] !== '' && Number.isFinite(v)) props[k] = v;
    }
  }
  if (e.n === 'error') {
    const err = safeErr(e.err, { whole: e.src === 'rej' });
    if (err) props.err = err;
  }
  for (const k of EVENT_NUMS) {
    const v = Number(e[k]);
    if (e[k] !== undefined && Number.isFinite(v)) props[k === 'n' ? 'count' : k] = v;
  }
  for (const k of EVENT_BOOLS) if (typeof e[k] === 'boolean') props[k] = e[k];
  if (VOICE_EVENTS.has(e.n)) {
    for (const [k, rx] of Object.entries(VOICE_PROPS)) if (typeof e[k] === 'string' && rx.test(e[k])) props[k] = e[k];
    if (Number.isFinite(e.gms)) props.gms = e.gms;
    if (VOICE_HELD_EVENTS.has(e.n)) {
      for (const [k, max] of Object.entries(VOICE_HELD_INTS)) if (Number.isInteger(e[k]) && e[k] >= 0 && e[k] <= max) props[k] = e[k];
      if (typeof e.buf === 'number' && e.buf >= 0 && e.buf < 3600) props.buf = e.buf;
    }
  }
  // The page sends answer right/wrong as 1/0: kept as a boolean (it was dropped while only booleans passed).
  if (e.ok === 1 || e.ok === 0) props.ok = e.ok === 1;
  if (typeof e.ua === 'string' && e.ua) props.ua = e.ua.slice(0, UA_MAX);
  if (e.store === 0 || e.store === 1) props.store = e.store;
  // In-app browser (WhatsApp's own browser): the page sends 1/0; kept as 0/1 so the logs can split on it.
  // A friend's own run (card_view): 0/1.
  if (e.friend === 0 || e.friend === 1) props.friend = e.friend;
  // The folded card (the child home on): card_view's fold 1, and the one next thing's kind on its next_pick.
  if (e.n === 'card_view' && e.fold === 1) props.fold = 1;
  if (e.n === 'next_pick' && NEXT_PICK_KINDS.has(e.kind)) props.kind = e.kind;
  if (e.iab === 0 || e.iab === 1) props.iab = e.iab;
  else if (typeof e.iab === 'boolean') props.iab = e.iab ? 1 : 0;
  // A page_open's UA names the app: the page's own flag missed WhatsApp's browser (WA4A) and counted other apps'
  // webviews, so the UA decides here, for new and cached pages alike.
  if ((e.n === 'page_open' || e.n === 'page_start') && props.ua) {
    props.ua_app = uaApp(props.ua);
    props.iab = props.ua_app === 'whatsapp' ? 1 : 0;
  }
  if (SHARE_PATHS.includes(e.path)) props.path = e.path;
  // The code a challenge share carried, and a page open's own code, hashed alike (codeHash); `to` is never kept.
  const toH = typeof e.to === 'string' ? codeHash(e.to) : null;
  if (toH) props.to_h = toH;
  if (e.n === 'page_open' && props.code) {
    const codeH = codeHash(props.code);
    if (codeH) props.code_h = codeH;
  }
  if (e.n === 'probe') {
    const probe = cleanProbe(e.probe);
    if (probe) props.probe = probe;
  }
  return { name: e.n, props };
}

/**
 * The capability probe's results (storage, share, in-app-browser markers):
 * one flat level of short strings, numbers and booleans, under 4 KB. Nested
 * objects are dropped; an oversized probe is dropped whole.
 */
function cleanProbe(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
  const out = {};
  for (const [k, v] of Object.entries(p).slice(0, 80)) {
    if (!/^[A-Za-z0-9_.-]{1,40}$/.test(k)) continue;
    if (typeof v === 'string') out[k] = v.slice(0, 200);
    else if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    else if (typeof v === 'boolean') out[k] = v;
  }
  return JSON.stringify(out).length <= PROBE_MAX ? out : null;
}

const EV3 = () => require('./web-quiz-events-v3');
// The page's doors (door_shown / door_tap): with events v2 on each line is keyed (EVENTS §1-2, §6).
const DOOR_NAMES = new Set(Object.keys(NAME_PROPS).filter((n) => NAME_PROPS[n] === DOOR_PROPS));

/**
 * A batch's keys for its door lines: dk from the phone's device (the edge's x-wq-device; the body's `dr` only when no
 * device header came), kid from the page's signed hub token `ht` and the picked child's `chip` (a genuine, unexpired
 * hub token whose ids name that chip, as the hub resolves a picked chip); anything else is kid null. Never throws;
 * the token and the chip are never logged.
 */
function doorKeys(body, device) {
  const K = require('./web-quiz-kid');
  const ref = typeof device === 'string' && device ? device : body.dr;
  let studentId = null;
  if (typeof body.ht === 'string' && typeof body.chip === 'string' && body.chip) {
    const tok = T.verify(body.ht, 'h');
    if (tok && Array.isArray(tok.ids)) studentId = tok.ids.map(String).find((id) => T.chipId('h', id) === body.chip) || null;
  }
  return { kid: studentId ? K.kid(studentId) : null, dk: K.dk(ref) };
}

/**
 * The scorecard card's child: its door lines leave the page before Play, so they carry no hub token or chip, but the
 * batch carries the quiz session's signed token (st) and that session IS this child. The session id comes from the
 * telemetry's own verifier; ONE read by that id gives the session's student, folded to the canonical child (merges
 * followed), then its kid. An unknown session, a session with no student or a failed read: null. Never throws; the
 * token, the session id and the student id are never logged.
 */
async function sessionKid(sid) {
  try {
    const { data } = await dbRead('cardDoorKid:quiz_sessions:1', (db) => db.from('quiz_sessions').select('student_id').eq('id', sid).maybeSingle());
    const studentId = data && data.student_id ? String(data.student_id) : null;
    if (!studentId) return null;
    const canon = await IdRoster.canonicalStudentIds([studentId]);
    return require('./web-quiz-kid').kid(canon.get(studentId) || null);
  } catch (_) {
    return null;
  }
}

/**
 * The page's events, relayed. `device`: this phone's device_ref from the request's x-wq-device (the edge's wq_dv
 * cookie); it keys the door lines only.
 */
function events(body = {}, { device = null } = {}) {
  const all = Array.isArray(body.events) ? body.events : [];
  const list = all.slice(0, BATCH_MAX);
  const rich = Tel.on();
  const v2 = require('./web-quiz-hub-flags').eventsV2Now();
  // the slice is never silent (events v2)
  if (v2 && all.length > BATCH_MAX) logEvent('web_quiz.ev_dropped', require('./web-quiz-kid').envelope({ n: all.length - BATCH_MAX, where: 'batch_slice' }));
  // The batch's own ids (never logged raw): the session from its signed token, the phone as a hash.
  const ids = rich ? Tel.batchIds(body) : {};
  const forged = v2 ? list.filter(serverOnly).length : 0;
  if (forged) logEvent('web_quiz.ev_dropped', require('./web-quiz-kid').envelope({ n: forged, why: 'server_only' }));
  let logged = 0;
  let keys = null;
  let card = null; // the card's door lines waiting for the session's child: { sid, lines }
  for (const e of list) {
    // Events v3 (web_quiz_events_v3): the next-thing slot's lines, keyed and with their sitting id. Off: today's path.
    if ((EV3().relayed(e) || EV3().forged(e)) && require('./web-quiz-next-offer-state').eventsV3Now()) {
      if (EV3().forged(e)) continue;   // a server-only v3 name from a page is never logged
      EV3().relay(e, body, device, { onTap: (kid, offer) => require('./web-quiz-next-offer-state').noteTap(kid, offer) }).catch(() => {});
      logged += 1;
      continue;
    }
    const c = cleanEvent(e, { rich, v2 });
    if (!c) continue;
    if (v2 && DOOR_NAMES.has(c.name)) {
      // A door line: the child's and the phone's keys; never the share code, the session or the unkeyed device hash.
      if (!keys) keys = doorKeys(body, device);
      const K = require('./web-quiz-kid');
      const fields = K.stripIds({ ...c.props, ...ids });
      // The scorecard card with no child from the hub token: keyed by the batch's quiz session once it is read.
      if (!keys.kid && c.props.door === 'card') {
        if (!card) card = { sid: Tel.batchIds(body).sid || null, lines: [] };
        if (card.sid) {
          card.lines.push([`web_quiz.${c.name}`, fields]);
          logged += 1;
          continue;
        }
      }
      logEvent(`web_quiz.${c.name}`, K.envelope({ ...fields, kid: keys.kid, dk: keys.dk }));
    } else logEvent(`web_quiz.${c.name}`, { ...c.props, ...ids });
    // The old-link re-offer stands down once the page has opened on that code (web-quiz-old-link.js).
    if (c.name === 'page_open' && c.props.code) require('./web-quiz-old-link').noteOpen(c.props.code);
    logged += 1;
  }
  if (card && card.lines.length) {
    // The page is answered at once; the card's lines follow the one session read (kid null when it finds no child).
    const K = require('./web-quiz-kid');
    const { dk } = keys;
    sessionKid(card.sid)
      .then((kid) => { for (const [name, fields] of card.lines) logEvent(name, K.envelope({ ...fields, kid, dk })); })
      .catch(() => {});
  }
  return { logged };
}

// ─── E10 media ──────────────────────────────────────────────────────────────

/**
 * Where a question's picture lives: a redirect to a presigned R2 URL, or —
 * for the option pictures the generator stored inline as base64 — the bytes.
 */
async function media(code, qid, { k, z } = {}) {
  requireOn();
  const ctx = await resolveCode(code);
  if (qid === 'video') {
    const helpers = mediaHelpers();
    const v = helpers ? await helpers.presignVideo({ video_id: ctx.parent.video_id }, { db: supabase, expiresIn: MEDIA_TTL_S }).catch(() => null) : null;
    if (!v || !v.url) fail(404, 'not_found');
    return { redirect: v.url };
  }
  if (!/^[0-9a-f-]{8,64}$/i.test(String(qid || ''))) fail(404, 'not_found');
  const { data: q } = await supabase.from('quiz_questions').select('id, media').eq('id', qid).eq('quiz_id', ctx.quizId).maybeSingle();
  if (!q) fail(404, 'not_found');
  const key = String(k || 'q').toUpperCase();
  const item = key === 'Q' ? questionImageOf(q.media) : SLOTS.includes(key) ? optionImageOf(q.media, SLOTS.indexOf(key)) : null;
  if (!item) fail(404, 'not_found');
  // ?z=1: the option cropped to where the set's pictures differ (questionPayload adds it).
  if (String(z || '') === '1' && key !== 'Q' && item.b64) {
    const box = await PictureZoom.zoomFor(q).catch(() => null);
    const png = box ? await PictureZoom.crop(item.b64, box) : null;
    if (png) return { bytes: png, contentType: 'image/png' };
  }
  const url = typeof item === 'string' ? item : item.url || item.r2_url || null;
  if (url) {
    const r2 = require('../../storage/r2');
    const signed = await r2.getPresignedUrl(url, MEDIA_TTL_S).catch(() => url);
    return { redirect: signed || url };
  }
  if (item.b64) {
    const buf = Buffer.from(String(item.b64), 'base64');
    const png = buf.length > 3 && buf[0] === 0x89 && buf[1] === 0x50;
    return { bytes: buf, contentType: png ? 'image/png' : 'image/jpeg' };
  }
  fail(404, 'not_found');
}

module.exports = {
  getQuiz, startSession, recordAnswers, finishSession, completeAnswered, board, me, events, media, _resetQuizCache: () => quizMediaCache.clear(),
  // the children this browser holds, for a class link's "Is it <First>?" (web-quiz-link-known.js)
  knownKids: (body = {}, { device = null } = {}) => require('./web-quiz-link-known').known(body, resolveCode, { device }),
  // exported for tests and the router
  WqError, rankRows, cleanEvent, NAME_PROPS, pktMidnightIso, resolveCode, classChips, whoPlayed, fixWho, whoClass, challengeOutcome,
  // the render matrix (scripts/qa/render-matrix) turns synthetic rows into page items with it
  questionPayload,
  withWordHelp,
  // the share pictures (web-quiz-art.js) name the child and the challenger exactly as the page does
  shownNames, challengeOf,
  BOARD_TOP, QUESTIONS_MAX,
  codeHash,
};
