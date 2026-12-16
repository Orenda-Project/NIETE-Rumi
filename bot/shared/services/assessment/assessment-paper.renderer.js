'use strict';
/**
 * The exam paper itself — the one artefact a teacher actually sees.
 *
 * Laid out the way the papers teachers already print are laid out: school name,
 * a marking header with Roll No and Obtained Marks, the standing instructions,
 * then the questions. Deliberately NOT the coloured web preview the previous
 * generator emitted — a gradient banner and emoji section headings are fine on a
 * screen and wrong on a photocopier, where they cost ink and say nothing.
 *
 * Everything is inline-styled and self-contained because this HTML is fed
 * straight to a headless browser for printing; there is no stylesheet to load.
 *
 * On escaping: every string here came from a language model. It is rendered as
 * text, never as markup — a question containing a stray angle bracket must
 * appear on the page, not disappear into the DOM.
 */

const fs = require('fs');
const path = require('path');
const FreePrint = require('./free-secondary-print');
const Chrome = require('./free-secondary-chrome');
const { orderedLists } = require('./assessment-order');
const { compactCss } = require('./compact-print');
const Fit = require('./page-fit');
const Diagram = require('./paper-diagram');
const Picture = require('./question-picture');

/**
 * Fonts are base64-embedded into the HTML, not named and hoped for.
 *
 * The Chromium that prints this runs headless on a container with NO system
 * fonts. A stylesheet that merely NAMES 'Noto Nastaliq Urdu' gets no glyphs and
 * every Urdu character renders as an empty box. This has shipped here before:
 * hundreds of unreadable Urdu reports went out because a redesign copied a
 * template's CSS and not its font embedding. Naming a font that happens to be
 * installed on the author's laptop is the exact shape of that bug.
 */
const FONT_FILES = {
  latin: 'Lexend-Regular.ttf',
  latinBold: 'Lexend-Bold.ttf',
  nastaliq: 'NotoNastaliqUrdu-Regular.ttf',
  nastaliqBold: 'NotoNastaliqUrdu-Bold.ttf',
};

let _fonts = null;
function fonts() {
  if (_fonts) return _fonts;
  _fonts = {};
  for (const [key, file] of Object.entries(FONT_FILES)) {
    const abs = path.join(__dirname, '..', '..', 'fonts', file);
    try {
      _fonts[key] = fs.existsSync(abs) ? fs.readFileSync(abs).toString('base64') : '';
    } catch {
      _fonts[key] = '';
    }
  }
  return _fonts;
}

function fontFaces() {
  const f = fonts();
  const face = (family, weight, data) => (data
    ? `@font-face{font-family:'${family}';font-weight:${weight};font-style:normal;`
      + `src:url(data:font/ttf;base64,${data}) format('truetype');}`
    : '');
  return [
    face('PaperLatin', 400, f.latin),
    face('PaperLatin', 700, f.latinBold),
    face('PaperUrdu', 400, f.nastaliq),
    face('PaperUrdu', 700, f.nastaliqBold),
  ].filter(Boolean).join('\n');
}

const SUBJECT_NAMES = {
  eng: 'English', english: 'English',
  urdu: 'Urdu',
  maths: 'Mathematics', math: 'Mathematics', mathematics: 'Mathematics',
  islamiat: 'Islamiat',
  science: 'Science', gensci: 'Science',
  genk: 'General Knowledge', general_knowledge: 'General Knowledge',
  sst: 'Social Studies', social_studies: 'Social Studies',
  general_knowledge_en: 'General Knowledge', social_studies_en: 'Social Studies',
  // G6-12 registry codes (subject-config.js).
  general_science: 'General Science', computer_science: 'Computer Science', history: 'History',
  geography: 'Geography', zarai_taleem: 'Zarai Taleem', physics: 'Physics', chemistry: 'Chemistry',
  biology: 'Biology', pakistan_studies: 'Pakistan Studies', pakistan_studies_ur: 'Pakistan Studies',
};

// Taught in Urdu, so the paper is set right to left.
const RTL_SUBJECTS = new Set(['urdu', 'islamiat', 'genk', 'general_knowledge', 'sst', 'social_studies']);
// G6-12 Urdu-medium registry codes (subject-config.js rows with medium 'ur'); urdu/islamiat are above.
['pakistan_studies_ur', 'zarai_taleem'].forEach((c) => RTL_SUBJECTS.add(c));

const INSTRUCTIONS = [
  'Read all questions carefully before answering.',
  'Answer all questions in the space provided.',
  'Write clearly and legibly.',
  'Time allowed: as specified by your teacher.',
];

// How much room a written answer needs. Multiple choice and matching get none —
// she marks the option or draws the line, and blank ruled lines under an MCQ
// just waste the page.
const ANSWER_LINES = {
  'brief answers': 2, 'short questions': 4, 'short answer': 4,
  'restricted response question': 4, 'long question': 8, 'long answer': 8,
  'essay writing': 10, 'story writing': 10, 'letter writing': 10,
  'application writing': 10, 'paragraph writing': 6, 'picture description': 6,
  'word problems': 4, 'mind map': 6, 'flow chart': 6, 'label the diagram': 4,
  'logical reasoning': 4, 'word sentences': 3, 'word meanings': 3,
  'simple writing': 6, 'story completion': 6, 'rewriting': 3,
};

// Type keys that name a bucket rather than a kind of question. Never used as a
// heading; the questions under them still render normally.
const GENERIC_TYPES = new Set(['other', 'others', 'misc', 'miscellaneous', 'general']);

const NO_LINES = new Set([
  'mcqs', 'msqs', 'true/false', 'match the column', 'circle the correct answer',
  'fill in the blanks', 'missing letters', 'listening', 'speaking', 'reading',
]);

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Escaped, but line breaks in a passage survive as line breaks. */
function escMultiline(value) {
  return esc(value).replace(/\n/g, '<br>');
}

function subjectName(subject) {
  const k = String(subject || '').trim().toLowerCase();
  return SUBJECT_NAMES[k] || String(subject || '');
}

function isRtl(subject) {
  return RTL_SUBJECTS.has(String(subject || '').trim().toLowerCase());
}

/**
 * MCQ options sit side by side (bd-cj8ggk.3): four to a row when every option is short, two when any is
 * medium, one a line only when one is long. Same thresholds as the board-pattern paper's `.opts`.
 */
function optionsClass(options) {
  const longest = Math.max(0, ...options.map((o) => [...String(o == null ? '' : o)].length));
  if (longest > 40) return 'options';
  return longest > 14 ? 'options two' : 'options four';
}

function marksLabel(marks, word) {
  const n = Number(marks);
  if (!Number.isFinite(n) || n <= 0) return '';
  return `<span class="marks">[${n} ${word || (n === 1 ? 'mark' : 'marks')}]</span>`;
}

/**
 * bd-bfnsk — the bounds within which the model's own `lines`
 * number is believed. Prod values run 0..15 (an essay asks for 15); anything
 * outside, fractional or non-numeric is a malformed field, not a request for a
 * page of lines, and falls back to the type's default.
 */
const MAX_STORED_LINES = 15;

/** The stored `lines` as a whole number in bounds, or null. */
function storedLines(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  if (typeof value === 'string' && !/^\s*\d+\s*$/.test(value)) return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > MAX_STORED_LINES) return null;
  return n;
}

/**
 * How many ruled lines a question gets. Every question the model writes
 * carries a `lines` number sized to the answer it expects (15 for an essay, 2
 * for a brief answer) and until bd-bfnsk the paper ignored it in favour of a
 * per-type table. Now:
 *
 *   * nowhere to write — a no-line type, options to mark, columns to match — 0,
 *     whatever `lines` says;
 *   * otherwise the stored number, when it is sane (see storedLines);
 *   * otherwise the type's default, as before.
 *
 * This is the one rule for every paper: the PDF and the Word file are both
 * made from renderPaper's HTML, and so is the revised paper.
 */
function answerLinesFor(questionType, question) {
  const key = String(questionType || '').trim().toLowerCase();
  if (NO_LINES.has(key)) return 0;
  if (question && Array.isArray(question.options) && question.options.length) return 0;
  if (question && (question.column_a || question.column_b)) return 0;
  const stored = storedLines(question && question.lines);
  if (stored !== null) return stored;
  return ANSWER_LINES[key] ?? 3;
}

// A comprehension sub-question's lines: its own number when sane, else 2.
const SUB_QUESTION_LINES = 2;

function ruledLines(count) {
  if (!count) return '';
  return `<div class="answer-space">${'<div class="answer-line"></div>'.repeat(count)}</div>`;
}

/**
 * How tall a ruled line has to be for the child holding the pencil.
 *
 * A Grade 1 hand writes letters roughly twice the height a Grade 5 hand does,
 * and a line it cannot fit its writing between is worse than no line at all —
 * it makes neat work look untidy. Sized from printed handwriting guides:
 * ~9mm for the youngest, tapering to ~6.5mm by Grade 5.
 */
function lineHeightMm(grade) {
  const g = Number(grade);
  if (!Number.isFinite(g)) return 7;
  if (g <= 2) return 9;
  if (g <= 4) return 7.5;
  return 6.5;
}

/**
 * One question, rendered for whichever of the six shapes it is. Order matters —
 * a comprehension question also has a `passage`, so it must be tested before the
 * passage-only case.
 */
function renderQuestion(question, number, questionType, opts) {
  const { includeAnswerKey, answerLines } = opts;
  const lines = (n) => (opts.trimLines ? Fit.trimmedLines(n) : n);
  const out = [];

  if (typeof question === 'string') {
    return `<div class="q"><p><b>${number}.</b> ${esc(question)}</p></div>`;
  }

  const marks = marksLabel(question.marks, opts.marksWord);
  const answer = includeAnswerKey && question.answer
    ? `<div class="answer"><b>Answer:</b> ${esc(question.answer)}</div>` : '';

  out.push('<div class="q">');

  if (Array.isArray(question.options) && question.options.length) {
    out.push(`<p><b>${number}.</b> ${esc(question.question)} ${marks}</p>`);
    out.push(`<div class="${optionsClass(question.options)}">`);
    question.options.forEach((o) => out.push(`<div class="opt">${esc(o)}</div>`));
    out.push('</div>');
  } else if (question.column_a || question.column_b) {
    const a = question.column_a || [];
    const b = question.column_b || [];
    out.push(`<p><b>${number}.</b> ${esc(question.question)} ${marks}</p>`);
    const [colA, colB] = opts.columnHeads || ['Column A', 'Column B'];
    out.push(`<table class="match"><tr><th>${esc(colA)}</th><th>${esc(colB)}</th></tr>`);
    // Pad to the longer column — dropping a row loses a question.
    for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
      out.push(`<tr><td>${esc(a[i] || '')}</td><td>${esc(b[i] || '')}</td></tr>`);
    }
    out.push('</table>');
  } else if (Array.isArray(question.words) && question.words.length) {
    out.push(`<p><b>${number}.</b> ${esc(question.question || '')} ${marks}</p>`);
    out.push('<div class="words">');
    question.words.forEach((w) => out.push(
      `<div class="word">${esc(w)}${answerLines ? '<span class="rule"></span>' : ''}</div>`));
    out.push('</div>');
  } else if (question.passage && Array.isArray(question.questions)) {
    out.push(`<p><b>${number}.</b> ${esc(question.question || 'Read the passage and answer the questions.')} ${marks}</p>`);
    out.push(`<div class="passage">${escMultiline(question.passage)}</div>`);
    out.push('<div class="subs">');
    question.questions.forEach((sub, i) => {
      const letter = String.fromCharCode(97 + i);
      const subText = typeof sub === 'string' ? sub : sub.question;
      const subMarks = typeof sub === 'string' ? '' : marksLabel(sub.marks, opts.marksWord);
      out.push(`<p class="sub"><b>${letter})</b> ${esc(subText)} ${subMarks}</p>`);
      if (typeof sub === 'object' && Array.isArray(sub.options) && sub.options.length) {
        out.push(`<div class="${optionsClass(sub.options)}">`);
        sub.options.forEach((o) => out.push(`<div class="opt">${esc(o)}</div>`));
        out.push('</div>');
      } else if (answerLines) {
        const own = typeof sub === 'object' ? storedLines(sub && sub.lines) : null;
        out.push(ruledLines(lines(own !== null ? own : SUB_QUESTION_LINES)));
      }
      if (includeAnswerKey && typeof sub === 'object' && sub.answer) {
        out.push(`<div class="answer"><b>Answer:</b> ${esc(sub.answer)}</div>`);
      }
    });
    out.push('</div>');
  } else if (question.passage) {
    const label = question.section ? `[${esc(question.section)}] ` : '';
    out.push(`<p><b>${number}.</b> ${label}${esc(question.question || '')} ${marks}</p>`);
    out.push(`<div class="passage">${escMultiline(question.passage)}</div>`);
  } else {
    out.push(`<p><b>${number}.</b> ${esc(question.question)} ${marks}</p>`);
    // bd-ipoxhx.10: a mind map, flow chart or labelling figure is drawn, and the child writes on it.
    const fig = Diagram.figureFor(questionType, question, { rtl: opts.rtl });
    if (fig) {
      out.push(`<div class="diagram" style="margin:6px auto;max-width:150mm;break-inside:avoid">${fig.svg}</div>`);
      if (fig.bank) out.push(`<div class="bank" style="border:1px solid #000;padding:4px 10px;margin:4px 0 0;display:inline-block">${fig.bank.map(esc).join(' &nbsp;·&nbsp; ')}</div>`);
    } else if (answerLines) out.push(ruledLines(lines(answerLinesFor(questionType, question))));
  }

  // bd-ylyr8f: her own picture, right under the question's own line (out[1]), before options or lines.
  const pic = Picture.html(question, 'paper');
  if (pic) out.splice(2, 0, pic);

  if (answer) out.push(answer);
  out.push('</div>');
  return out.join('\n');
}

/**
 * Every question the paper PRINTS, in printing order, with its type.
 *
 * A question she took off the paper stays in the tree flagged `removed: true`
 * (so it can be brought back without moving any other question's id). Skipping
 * it HERE, in the one walk the paper, the answer key and the total all go
 * through, is what keeps a caller from forgetting it.
 */
function collectQuestions(examJson) {
  const found = [];
  const push = (entry) => {
    if (entry.question && entry.question.removed === true) return;
    found.push(entry);
  };
  // One walk across both halves (bd-ipoxhx.3): a Both paper prints each type once.
  for (const { section, category, type, list } of orderedLists(examJson)) {
    list.forEach((q) => q && push({ section, category, type, question: q }));
  }
  return found;
}

/**
 * What one question is worth: the sum of its parts when its parts carry marks,
 * else its own number. One rule for the paper's total and the key's column, so
 * the two can never disagree.
 */
function questionMarks(question) {
  if (Array.isArray(question?.questions)) {
    const subs = question.questions.reduce((s, q) => s + (Number(q?.marks) || 0), 0);
    if (subs > 0) return subs;
  }
  return Number(question?.marks) || 0;
}

function totalMarks(questions) {
  return questions.reduce((sum, { question }) => sum + questionMarks(question), 0);
}

// The paper a child writes on never carries the answers, whatever was asked for.
// The key is its own document — see renderAnswerKey. (`includeAnswerKey` is still
// accepted so older callers keep working; it changes nothing here.)
// eslint-disable-next-line no-unused-vars
function renderPaper({ examJson, grade, subject, schoolName, pageReference,
                       chapterTitle, includeAnswerKey = false, answerLines = true, paperKind = null, compact = false }) {
  // A board-pattern paper carries its layout and prints by it; read off the paper, never a flag.
  // A G9-12 board paper (bd-5jmnfj.38.24) prints by its own renderer.
  if (examJson && examJson._layout && examJson._layout.profile === 'board') return require('./assessment-paper-board.renderer').renderBoardPaper(examJson);
  if (examJson && examJson._layout) return require('./assessment-paper-fde.renderer').renderPaper(arguments[0]);
  const lineMm = lineHeightMm(grade);
  const questions = collectQuestions(examJson);
  const Fln = require('./fln-paper');
  const flnMaths = Fln.isFlnMaths(examJson);
  const rtl = isRtl(subject) || (flnMaths && (Fln.usesUrduDigits(examJson) || Fln.usesUrduText(examJson)));
  if (Fln.isFlnPaper(examJson, questions.length)) {
    return Fln.renderFlnPaper({ oral: examJson._oral, grade, schoolName, rtl, esc, fontFaces });
  }
  // bd-nr8mrm: the fit step stored on the paper, so a re-print lays out the same.
  const fit = examJson?._print?.fit || null;
  // bd-mkrqoe: a G1-5 Urdu-medium paper reads its chrome in Urdu; a view, the stored paper is unchanged.
  const chrome = Chrome.forPaper(examJson, { grade, rtl });
  const opts = { includeAnswerKey: false, answerLines, marksWord: Chrome.marksWord(chrome), rtl, columnHeads: Chrome.columnHeads(chrome),
    trimLines: fit?.trimLines === true };
  // bd-luork8: an FLN maths pack prints no ruled lines; bd-f5rbdn: no section heads,
  // and its skip note prints once on its own line, not inside question 1.
  if (flnMaths) opts.answerLines = false;
  const L = Chrome.labelsFor(chrome);

  const body = [];
  if (flnMaths && questions.length) {
    const { note, rest } = Fln.splitSkipNote(questions[0].question && questions[0].question.question);
    if (note) {
      questions[0] = { ...questions[0], question: { ...questions[0].question, question: rest } };
      body.push(`<p class="fln-note">${esc(note)}</p>`);
    }
  }
  let number = 1;
  let lastType = null;
  let lastMain = null;
  let run = null;
  const closeRun = () => { if (run) body.push(`<div class="cols2">${run.join('')}</div><!--cols2-->`); run = null; };

  for (const { type, question } of questions) {
    if (type !== lastType) {
      closeRun();
      // The model's schema has a catch-all bucket, and questions land in it
      // legitimately. "OTHER" printed as a section heading on a child's paper
      // says nothing — the shared instruction under it already does the work.
      const head = !flnMaths && type && !GENERIC_TYPES.has(String(type).trim().toLowerCase()) ? Chrome.headingFor(chrome, type) : '';
      if (head) body.push(`<h3 class="type">${esc(head)}</h3>`);
      lastType = type;
      lastMain = null;
    }
    // A shared instruction ("Write True or False") belongs above its group once,
    // not restated over every question under it.
    const main = question && question.main_question;
    if (main && main !== lastMain) {
      closeRun();
      body.push(`<p class="lead">${esc(main)}</p>`);
      lastMain = main;
    }
    const html = renderQuestion(question, number, type, opts);
    if (fit?.twoCol === true && Fit.isColumnQuestion(question)) (run ||= []).push(html);
    else { closeRun(); body.push(html); }
    number += 1;
  }
  closeRun();

  const heading = [`Grade ${esc(grade)}`, esc(subjectName(subject))].join(' · ');
  // bd-b5da2a: an FLN placement test is not tied to a chapter, so it prints no chapter or pages.
  const sub = (flnMaths || examJson?._oral?.cardClass) ? '' : chapterTitle
    ? `${esc(chapterTitle)}${pageReference ? ` · Pages ${esc(pageReference)}` : ''}`
    : (pageReference ? `Pages ${esc(pageReference)}` : '');

  return `<!DOCTYPE html>
<html lang="${rtl ? 'ur' : 'en'}"${rtl ? ' dir="rtl"' : ''}>
<head><meta charset="utf-8"><title>${heading}</title>
<style>
  @page { size: A4; margin: 14mm 12mm; }
  ${fontFaces()}
  body { font-family: ${rtl
    ? "'PaperUrdu','PaperLatin',serif"
    : "'PaperLatin',Arial,sans-serif"}; font-size: ${rtl ? '13.5pt' : '12pt'};
    color: #000; line-height: ${rtl ? 2.0 : 1.5}; margin: 0; }
  /* Latin runs inside an RTL paper need BOTH halves: isolation stops the run
     reordering its Urdu neighbours, and an explicit ltr direction stops the run
     itself laying out right-to-left. Isolation alone was the 5 Sep defect:
     "[1 mark]" printed as "[mark 1]" and every instruction lost its full stop
     to the front of the line, while the Urdu around them was perfectly correct. */
  .marks, .num { direction: ltr; unicode-bidi: isolate; }
  .school { text-align: center; font-weight: 700; font-size: 13pt; letter-spacing: .01em; }
  .class-line { text-align: center; font-size: 11.5pt; margin: 2px 0 10px; }
  .chapter { text-align: center; font-size: 10.5pt; color: #333; margin-bottom: 10px; }
  table.marks-header { width: 100%; border-collapse: collapse; margin-bottom: 12px; font-size: 11pt;
    direction: ltr; unicode-bidi: isolate; text-align: left; }
  table.marks-header td { border: 1px solid #333; padding: 5px 7px; height: 22px; text-align: left; }
  table.marks-header td.k { background: #f2f2f2; font-weight: 600; white-space: nowrap; width: 22%; }
  .instructions { border: 1px solid #999; padding: 7px 10px; font-size: 10.5pt; margin-bottom: 14px;
    direction: ltr; unicode-bidi: isolate; text-align: left; }
  .instructions ol { margin: 4px 0 0; padding-${rtl ? 'right' : 'left'}: 18px; }
  h3.type { font-size: 11.5pt; text-transform: uppercase; letter-spacing: .04em;
            border-bottom: 1.5px solid #000; padding-bottom: 3px; margin: 16px 0 9px;
            direction: ltr; unicode-bidi: isolate; text-align: left; }
  .lead { font-weight: 600; margin: 8px 0 6px; }
  .q { margin-bottom: 11px; page-break-inside: avoid; }
  .q p { margin: 0 0 4px; }
  .marks { font-size: 10pt; color: #444; float: ${rtl ? 'left' : 'right'}; }
  .options { margin-${rtl ? 'right' : 'left'}: 18px; }
  .opt { margin: 2px 0; }
  .options.four { display: grid; grid-template-columns: repeat(4, 1fr); gap: 1px 10px; }
  .options.two { display: grid; grid-template-columns: repeat(2, 1fr); gap: 1px 10px; }
  .words { margin-${rtl ? 'right' : 'left'}: 18px; }
  .word { margin: 5px 0; }
  .word .rule { display: inline-block; border-bottom: 1px solid #999; width: 190px; margin-${rtl ? 'right' : 'left'}: 10px; }
  .passage { border: 1px solid #bbb; background: #fafafa; padding: 8px 10px; margin: 6px 0 8px; }
  .subs { margin-${rtl ? 'right' : 'left'}: 18px; }
  .sub { margin: 6px 0 3px; }
  table.match { border-collapse: collapse; margin: 6px 0 0 ${rtl ? '0' : '18px'}; width: 70%; }
  table.match th, table.match td { border: 1px solid #666; padding: 5px 8px; text-align: ${rtl ? 'right' : 'left'}; }
  table.match th { background: #f2f2f2; }
  .answer-space { margin: 5px 0 0 ${rtl ? '0' : '18px'}; }
  .answer-line { border-bottom: 1px solid #aaa; height: ${lineMm}mm; }
  .answer { background: #eef7ee; border-${rtl ? 'right' : 'left'}: 3px solid #4a4; padding: 3px 7px; margin-top: 4px; font-size: 10.5pt; }${Chrome.css(chrome)}
</style>${compact || examJson?._print?.compact === true ? compactCss({ rtl }) : ''}${Fit.fitCss(fit)}</head>
<body>
${schoolName ? `<div class="school">${esc(schoolName)}</div>` : ''}
<div class="class-line">${heading}</div>
${sub ? `<div class="chapter">${sub}</div>` : ''}
<table class="marks-header">
  <tr><td class="k">${L.studentName}</td><td colspan="3"></td></tr>
  <tr><td class="k">${L.rollNo}</td><td></td><td class="k">${L.date}</td><td></td></tr>
${paperKind === 'topic' ? '' : `  <tr><td class="k">${L.totalMarks}</td><td>${totalMarks(questions)}</td><td class="k">${L.obtainedMarks}</td><td></td></tr>
`}</table>
${instructionsBox(L, Chrome.instructionsFor(chrome, INSTRUCTIONS))}
${body.join('\n')}
</body></html>`;
}

/** The instructions box; none at all when the paper's language has no instruction line yet (bd-mkrqoe). */
function instructionsBox(L, lines) {
  if (!lines.length) return '';
  return `<div class="instructions"><b>${L.instructions}</b>
  <ol>${lines.map((i) => `<li>${esc(i)}</li>`).join('')}</ol>
</div>`;
}

/** The text a question asks, short enough to sit beside its answer. */
function questionLabel(question) {
  if (typeof question === 'string') return question;
  return question.question || question.main_question || '';
}

/**
 * The answer key, as a document of its own: every question in the order and
 * under the number the paper printed it, with its answer beside it. A question
 * the model gave no answer for still appears, so the numbering matches the
 * paper and the teacher sees the gap rather than a renumbered list.
 *
 * The last column is what the question is worth, written the way the paper
 * writes it, and each part of a passage carries its own part marks: marking
 * forty copies from the key should not need the question paper open beside it.
 * On an Urdu key the marks are a Latin run inside a right-to-left table and
 * stay isolated left-to-right.
 */
function renderAnswerKey({ examJson, grade, subject, schoolName, pageReference, chapterTitle, topics }) {
  // A board-pattern paper's key is its marking scheme.
  if (examJson && examJson._layout && examJson._layout.profile === 'board') return require('./assessment-scheme-board.renderer').renderBoardScheme(examJson);
  if (examJson && examJson._layout) return require('./assessment-paper-fde.renderer').renderMarkingScheme(arguments[0]);
  const questions = collectQuestions(examJson);
  const Fln = require('./fln-paper');
  const flnMaths = Fln.isFlnMaths(examJson);
  const rtl = isRtl(subject) || (flnMaths && (Fln.usesUrduDigits(examJson) || Fln.usesUrduText(examJson)));
  // bd-b5da2a: the key names marks in the paper's own language.
  const keyMarksWord = Chrome.marksWord(Chrome.forPaper(examJson, { grade, rtl }));
  if (flnMaths && questions.length) {
    // The skip note is for the child, so the key shows question 1 without it.
    const { note, rest } = Fln.splitSkipNote(questions[0].question && questions[0].question.question);
    if (note) questions[0] = { ...questions[0], question: { ...questions[0].question, question: rest } };
  }
  const dash = '—';
  // A topic paper's key says which skill each answer tests, and sums the paper by topic.
  const byTopic = Array.isArray(topics) && topics.length > 0;
  // bd-6clakk.11: an English or Urdu topic paper ends with FDE's oral teacher sheet.
  const oral = examJson && examJson._oral;
  const Oral = oral ? require(oral.cardClass ? './fln-oral-sheet' : './fde-oral-sheet') : null;

  const rows = [];
  let number = 1;
  let lastType = null;
  for (const { type, question } of questions) {
    if (type !== lastType) {
      if (!flnMaths && type && !GENERIC_TYPES.has(String(type).trim().toLowerCase())) {
        rows.push(`<tr class="type"><td colspan="4">${esc(type)}</td></tr>`);
      }
      lastType = type;
    }
    let answer;
    const subsAnswered = question && Array.isArray(question.questions)
      && question.questions.some((q) => q && typeof q === 'object' && q.answer);
    if (question && Array.isArray(question.questions) && question.passage
        && !subsAnswered && question.answer) {
      // The model wrote the comprehension answer once, on the passage, and it
      // could not be split per sub-question: print it whole rather than a dash
      // beside every part (bd-bfnsk).
      answer = escMultiline(question.answer);
    } else if (question && Array.isArray(question.questions) && question.passage) {
      answer = question.questions.map((sub, i) => {
        const letter = String.fromCharCode(97 + i);
        const a = typeof sub === 'object' && sub.answer ? esc(sub.answer) : dash;
        const part = typeof sub === 'object' ? marksLabel(sub && sub.marks, keyMarksWord) : '';
        // The letter is a Latin run: isolated, or "c) —" reads "—(c" on an Urdu key.
        return `<div><b class="num">${letter})</b> ${a}${part ? ` ${part}` : ''}${FreePrint.markingHtml(sub, esc)}${FreePrint.levelHtml(examJson, sub, esc)}</div>`;
      }).join('');
    } else if (question && Array.isArray(question.words) && question.words.length && !question.answer) {
      answer = dash;
    } else {
      const fig = Diagram.figureFor(type, question, { rtl: isRtl(subject) });
      const text = (fig && fig.answer) || (question && question.answer);
      answer = text ? escMultiline(text) : dash;
      answer += FreePrint.markingHtml(question, esc);
      answer += FreePrint.levelHtml(examJson, question, esc);
    }
    rows.push(`<tr><td class="num">${number}.</td><td class="qt">${esc(questionLabel(question))}${Picture.html(question, 'key')}</td>`
      + `<td class="ans">${answer}${byTopic && question && question.slo ? `<div class="slo">SLO ${esc(question.slo)}</div>` : ''}</td><td class="mk">${marksLabel(questionMarks(question), keyMarksWord)}</td></tr>`);
    number += 1;
  }

  const heading = [`Grade ${esc(grade)}`, esc(subjectName(subject))].join(' · ');
  // bd-8gdwwo: an Urdu-medium FLN key has its heading, title and teacher note in Urdu.
  const urKey = rtl && (flnMaths || Boolean(oral && oral.cardClass));
  // bd-b5da2a: an FLN placement test is not tied to a chapter, so it prints no chapter or pages.
  const sub = (flnMaths || examJson?._oral?.cardClass) ? '' : chapterTitle
    ? `${esc(chapterTitle)}${pageReference ? ` · Pages ${esc(pageReference)}` : ''}`
    : (pageReference ? `Pages ${esc(pageReference)}` : '');

  return `<!DOCTYPE html>
<html lang="${rtl ? 'ur' : 'en'}"${rtl ? ' dir="rtl"' : ''}>
<head><meta charset="utf-8"><title>${heading}${urKey ? '، جوابی کلید' : ' · Answer Key'}</title>
<style>
  @page { size: A4; margin: 14mm 12mm; }
  ${fontFaces()}
  body { font-family: ${rtl
    ? "'PaperUrdu','PaperLatin',serif"
    : "'PaperLatin',Arial,sans-serif"}; font-size: ${rtl ? '13pt' : '11.5pt'};
    color: #000; line-height: ${rtl ? 1.9 : 1.45}; margin: 0; }
  .num, .marks { direction: ltr; unicode-bidi: isolate; }
  .title, .teacher { direction: ${urKey ? 'rtl' : 'ltr'}; unicode-bidi: isolate; }
  .school { text-align: center; font-weight: 700; font-size: 13pt; }
  .class-line { text-align: center; font-size: 11.5pt; margin: 2px 0 2px; }
  .title { text-align: center; font-size: 15pt; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; margin: 6px 0 2px; }
  .chapter { text-align: center; font-size: 10.5pt; color: #333; margin-bottom: 12px; }
  .teacher { border: 1px solid #999; padding: 6px 10px; font-size: 10.5pt; margin-bottom: 12px; color: #222; }
  table.key { width: 100%; border-collapse: collapse; }
  table.key td { border-bottom: 1px solid #ccc; padding: 6px 7px; vertical-align: top; }
  table.key td.num { width: 7%; font-weight: 700; white-space: nowrap; }
  table.key td.qt { width: 40%; color: #333; }
  table.key td.ans { width: 40%; font-weight: 600; }
  table.key td.mk { width: 13%; white-space: nowrap; font-size: 10pt; color: #444; text-align: ${rtl ? 'left' : 'right'}; }
  table.key td.ans .marks { font-weight: 400; font-size: 10pt; color: #444; white-space: nowrap; }
  table.key tr.type td { border-bottom: 1.5px solid #000; font-size: 10.5pt; font-weight: 700;
    text-transform: uppercase; letter-spacing: .04em; padding-top: 14px; }
  tr { page-break-inside: avoid; }
${byTopic ? `  .topic-summary { border: 1px solid #999; padding: 6px 10px; margin-bottom: 12px; font-size: 10.5pt; }
  .ts-line { direction: ltr; unicode-bidi: isolate; text-align: left; }
  table.key td.ans .slo { font-weight: 400; font-size: 9.5pt; color: #444; direction: ltr; unicode-bidi: isolate; }
` : ''}${oral ? Oral.ORAL_CSS : ''}${oral && oral.cardClass ? Oral.FLN_CSS : ''}</style></head>
<body>
${schoolName ? `<div class="school">${esc(schoolName)}</div>` : ''}
<div class="class-line">${heading}</div>
<div class="title">${urKey ? 'جوابی کلید' : 'Answer Key'}</div>
${sub ? `<div class="chapter">${sub}</div>` : ''}
<div class="teacher">${urKey ? `استاد کے لیے: سوالوں کے نمبر سوالیہ پرچے کے مطابق ہیں۔ ${dash} والے سوال کا نمونہ جواب نہیں دیا گیا۔` : `For the teacher. Numbers match the question paper. ${dash} marks a question the generator gave no model answer for.`}</div>${byTopic ? `
${require('./topic-key.renderer').renderTopicSummary({ questions, topics })}` : ''}
<table class="key">
${rows.join('\n')}
</table>${oral ? `
${Oral.oralSheet(oral, { medium: rtl ? 'ur' : 'en', text: esc })}${oral.cardClass ? Oral.childCard(oral, { medium: rtl ? 'ur' : 'en', text: esc }) : ''}` : ''}
</body></html>`;
}

module.exports = {
  renderPaper, renderAnswerKey, collectQuestions, totalMarks, renderQuestion,
  answerLinesFor, storedLines, MAX_STORED_LINES,
  NO_LINES, isRtl, subjectName, GENERIC_TYPES, questionMarks,
  // For a second renderer that prints the same fonts and escapes the same way.
  fontFaces, esc,
};
