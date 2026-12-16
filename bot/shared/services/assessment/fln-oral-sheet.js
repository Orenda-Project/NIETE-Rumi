/**
 * The FLN teacher sheet and child card.
 *
 * A wrapper round the engine's oral sheet (fde-oral-sheet), which stays exactly as it is. For a part that names
 * an FLN cardClass it adds the filled teacher script once, above the tasks, and puts the card style and a lang
 * attribute on the child card. Any other part comes back byte for byte as the engine made it.
 */
const Base = require('./fde-oral-sheet');

const CARD_LANG = { 'fln-ur': 'ur', 'fln-en': 'en' };
const NOTE_OPEN = '<div class="oral-note">';
const CARD_OPEN = '<section class="oral-card">';

const isFln = (oral) => Boolean(oral && CARD_LANG[oral.cardClass]);

// The FLN class record is a level sheet, not a marks sheet: the script tells the teacher to tick a level.
const LEVELS = {
  en: { grid: 'Class record: reading level', child: 'Child', levels: ['Beginner', 'Intermediate', 'Advance', 'Graduate'], notes: 'Notes' },
  ur: { grid: 'جماعت کا ریکارڈ: پڑھنے کی سطح', child: 'بچے کا نام', levels: ['بیگنر', 'انٹرمیڈیٹ', 'ایڈوانس', 'گریجویٹ'], notes: 'نوٹ' },
};
const GRID_RE = /<div class="oral-grid">[\s\S]*?<\/table><\/div>/;

/** The engine's marks grid swapped for one tick column per level, keeping the engine's row count. */
function levelGrid(html, ctx) {
  const w = LEVELS[ctx.medium === 'ur' ? 'ur' : 'en'];
  const rows = (html.match(GRID_RE)?.[0].match(/<tr class="child">/g) || []).length;
  const head = [w.child, ...w.levels, w.notes].map((h) => `<th>${ctx.text(h)}</th>`).join('');
  const blank = `<tr class="child">${'<td></td>'.repeat(w.levels.length + 2)}</tr>`;
  return html.replace(GRID_RE, () => `<div class="oral-grid"><div class="k">${ctx.text(w.grid)}</div><table><tr>${head}</tr>${blank.repeat(rows)}</table></div>`);
}

/** The engine's teacher sheet, with the part's teacher script after the note (spec 9.1). */
function oralSheet(oral, ctx) {
  const base = Base.oralSheet(oral, ctx);
  if (!base || !isFln(oral)) return base;
  // bd-8gdwwo: a placement check carries no marks, so its section titles drop the "(1)"
  // and the "placed here when the pass count is met" line goes (the script says it).
  const html = levelGrid(base, ctx)
    .replace(/ <span class="m">\([^<]*\)<\/span>(?=<\/div>)/g, '')
    .replace(/<div class="oral-rubric" data-scoring="placement">[^<]*<\/div>/g, '');
  if (typeof oral.teacher_script !== 'string' || !oral.teacher_script.trim()) return html;
  const note = html.indexOf(NOTE_OPEN);
  const end = note < 0 ? -1 : html.indexOf('</div>', note);
  if (end < 0) throw new Error('fln-oral-sheet: no note on the oral sheet to put the teacher script after');
  const at = end + '</div>'.length;
  return `${html.slice(0, at)}<div class="fln-teacher-script">${ctx.text(oral.teacher_script)}</div>${html.slice(at)}`;
}

/** The engine's child card, with the FLN card style and language on its section. */
function childCard(oral, ctx) {
  const html = Base.childCard(oral, ctx);
  if (!html || !isFln(oral) || !html.startsWith(CARD_OPEN)) return html;
  const size = oral.cardSize === 'lg' || oral.cardSize === 'md' ? ` ${oral.cardSize}` : '';
  return `<section class="oral-card ${oral.cardClass}${size}" lang="${CARD_LANG[oral.cardClass]}">${html.slice(CARD_OPEN.length)}`;
}

// The FLN child card (SPEC-urdu-text U7), added to a page only for a part with a cardClass.
const FLN_CSS = `
  .oral-card.fln-ur { font-family: 'PaperUrdu', 'Noto Nastaliq Urdu', 'Jameel Noori Nastaleeq', serif; line-height: 2.4; word-spacing: 0.4em; white-space: pre-line; direction: rtl; }
  .oral-card.fln-ur.lg { font-size: 28pt; }
  .oral-card.fln-ur.md { font-size: 26pt; }
  .oral-card.fln-en { line-height: 1.8; word-spacing: 0.3em; white-space: pre-line; }
  .oral-card.fln-en.lg { font-size: 24pt; }
  .oral-card.fln-en.md { font-size: 22pt; }
  .fln-teacher-script { white-space: pre-line; border: 1px solid #000; padding: 4px 8px; margin-bottom: 8px; font-size: 0.95em; }
`;

module.exports = { oralSheet, childCard, ORAL_CSS: Base.ORAL_CSS, FLN_CSS };
