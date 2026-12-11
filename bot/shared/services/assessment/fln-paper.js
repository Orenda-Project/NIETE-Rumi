/**
 * The question paper of an FLN levelled-reading pack (bd-w1kopc).
 *
 * An FLN pack keeps everything in examJson._oral: no written questions, no book chapter. The child's
 * paper is the reading card the teacher puts in front of the child, so this page is the card alone:
 * no teacher script, no marks row, no chapter line. The teacher's half stays on the answer key.
 */
const Oral = require('./fln-oral-sheet');

/** True for an FLN pack whose paper has nothing written on it but the oral part. */
const isFlnPaper = (examJson, writtenCount) =>
  Boolean(examJson && examJson._oral && examJson._oral.cardClass) && writtenCount === 0;

function renderFlnPaper({ oral, grade, schoolName, rtl, esc, fontFaces }) {
  const title = (rtl ? oral.title_ur : oral.title_en) || oral.title_en || oral.title_ur || '';
  const medium = rtl ? 'ur' : 'en';
  return `<!DOCTYPE html>
<html lang="${medium}"${rtl ? ' dir="rtl"' : ''}>
<head><meta charset="utf-8"><title>Grade ${esc(grade)} · ${esc(title)}</title>
<style>
  @page { size: A4; margin: 14mm 12mm; }
  ${fontFaces()}
  body { font-family: ${rtl ? "'PaperUrdu','PaperLatin',serif" : "'PaperLatin',Arial,sans-serif"};
    color: #000; margin: 0; }
  .school { text-align: center; font-weight: 700; font-size: 13pt; }
  .class-line { text-align: center; font-size: 11.5pt; margin: 2px 0 10px; direction: ltr; unicode-bidi: isolate; }
${Oral.ORAL_CSS}${Oral.FLN_CSS}
  section.oral-card { break-before: auto; }
</style></head>
<body>
${schoolName ? `<div class="school">${esc(schoolName)}</div>` : ''}
<div class="class-line">Grade ${esc(grade)} · ${esc(title)}</div>
${Oral.childCard(oral, { medium, text: esc })}
</body></html>`;
}

module.exports = { isFlnPaper, renderFlnPaper };
