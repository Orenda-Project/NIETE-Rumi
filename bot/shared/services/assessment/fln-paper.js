const Oral = require('./fln-oral-sheet');

const isFlnPaper = (examJson, writtenCount) =>
  Boolean(examJson && examJson._oral && examJson._oral.cardClass) && writtenCount === 0;

// An FLN maths pack carries its level bands and no board layout. The child
// writes the answer beside the question, so the paper prints no ruled lines.
const isFlnMaths = (examJson) =>
  Boolean(examJson && Array.isArray(examJson._bands) && examJson._bands.length && !examJson._layout);

// bd-f5rbdn: an Urdu-digit pack reads right to left in the Urdu font.
const URDU_DIGIT = /[\u06F0-\u06F9]/;
const usesUrduDigits = (examJson) =>
  Boolean(examJson) && URDU_DIGIT.test(JSON.stringify(examJson.unseen || examJson));
// bd-b5da2a: the Urdu maths pack prints English numerals, so its Urdu words set the direction.
const URDU_TEXT = /[\u0600-\u06FF]/;
const usesUrduText = (examJson) =>
  Boolean(examJson) && URDU_TEXT.test(JSON.stringify(examJson.unseen || examJson));

// bd-f5rbdn: the skip note is said once to the child, not printed inside question 1.
const SKIP_NOTES = ['جو سوال نہ آئے، اسے چھوڑ دیں، کوئی بات نہیں۔', 'If a question is hard, skip it. That is okay.'];
function splitSkipNote(text) {
  if (typeof text !== 'string') return { note: null, rest: text };
  const [first, ...more] = text.split('\n');
  const note = first.trim();
  return SKIP_NOTES.includes(note) ? { note, rest: more.join('\n') } : { note: null, rest: text };
}

// 'picture_count' -> 'Picture count'
const headingFor = (type) => {
  const s = String(type || '').replace(/_/g, ' ').trim();
  return s ? s[0].toUpperCase() + s.slice(1) : '';
};

const FORM_ID = /^([A-D])-/;
const FORM_SUFFIX = / \([A-D]\)$/;

// A round pack merges its forms into one oral; split it back, one card per form.
function formsOf(oral) {
  const tasks = oral.tasks || [];
  const letters = [...new Set(tasks.map((t) => (FORM_ID.exec(t.id) || [])[1]).filter(Boolean))];
  if (letters.length < 2 || tasks.some((t) => !FORM_ID.test(t.id))) return [{ letter: null, oral }];
  const strip = (s) => (typeof s === 'string' ? s.replace(FORM_SUFFIX, '') : s);
  return letters.map((letter) => {
    const mine = (x) => (FORM_ID.exec(x.id) || [])[1] === letter;
    const own = tasks.filter(mine);
    return {
      letter,
      oral: {
        ...oral,
        tasks: own.map((t) => ({ ...t, label_en: strip(t.label_en), label_ur: strip(t.label_ur) })),
        content: (oral.content || []).filter(mine),
        marks: own.reduce((n, t) => n + (Number(t.marks) || 0), 0) || oral.marks,
      },
    };
  });
}

// A merged pack's title reads "X، فارم A / X، فارم B"; with a heading per form, print just "X".
const FORM_TAG = /\s*[،,]\s*(?:فارم|Form)\s*⁦?[A-D]⁩?\s*$/u;
const baseTitle = (t) => String(t || '').split(' / ')[0].replace(FORM_TAG, '');

function renderFlnPaper({ oral, grade, schoolName, rtl, esc, fontFaces }) {
  const forms = formsOf(oral);
  const raw = (rtl ? oral.title_ur : oral.title_en) || oral.title_en || oral.title_ur || '';
  const title = forms.length > 1 ? baseTitle(raw) : raw;
  const medium = rtl ? 'ur' : 'en';
  const cards = forms.map(({ letter, oral: sub }) => letter
    ? `<div class="fln-form"><div class="form-head">Form ${letter} · فارم ${letter}</div>
${Oral.childCard(sub, { medium, text: esc })}</div>`
    : Oral.childCard(sub, { medium, text: esc })).join('\n');
  return `<!DOCTYPE html>
<html lang="${medium}"${rtl ? ' dir="rtl"' : ''}>
<head><meta charset="utf-8"><title>Grade ${esc(grade)} · ${esc(title)}</title>
<style>
  @page { size: A4; margin: 14mm 12mm; }
  ${fontFaces()}
  body { font-family: ${rtl ? "'PaperUrdu','PaperLatin',serif" : "'PaperLatin','PaperUrdu',Arial,sans-serif"};
    color: #000; margin: 0; }
  .school { text-align: center; font-weight: 700; font-size: 13pt; }
  .class-line { text-align: center; font-size: 11.5pt; margin: 2px 0 10px; direction: ltr; unicode-bidi: isolate; }
${Oral.ORAL_CSS}${Oral.FLN_CSS}
  section.oral-card { break-before: auto; }
  .fln-form + .fln-form { break-before: page; }
  .form-head { text-align: center; font-weight: 700; font-size: 13pt; margin: 0 0 6px; direction: ltr; unicode-bidi: isolate; }
</style></head>
<body>
${schoolName ? `<div class="school">${esc(schoolName)}</div>` : ''}
<div class="class-line">Grade ${esc(grade)} · ${esc(title)}</div>
${cards}
</body></html>`;
}

module.exports = { isFlnPaper, isFlnMaths, usesUrduDigits, usesUrduText, splitSkipNote, headingFor, formsOf, renderFlnPaper };
