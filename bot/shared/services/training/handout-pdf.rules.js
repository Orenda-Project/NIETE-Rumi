'use strict';
/**
 * Who sees the PDF handout of a VIDEO training module.
 *
 * WHY THIS EXISTS
 * Gilgit-Baltistan teachers often have weak internet, so Ali Ahmed's team wrote a PDF handout for every NIETE video
 * module of Levels 1-3 (the page of the video, in English and Urdu). A PDF-only module already carries its document in
 * training_modules.source_media_url and the portal shows it as pdf_url. A video module has that column empty, so a
 * handout goes in the same column and the same portal control shows it. The catch: that control showed any .pdf
 * source to EVERYONE, ICT included, and the handouts were asked for by GB. So a video module's handout is switched.
 *
 * THE RULE
 *   - a module with no video_url is a PDF module: its PDF is its content, shown to everyone, unchanged;
 *   - a module WITH a video_url shows its .pdf handout only where app_settings 'training_pdf_handouts' allows:
 *       'off' (the default: no row, a bad value, a failed read) -> nobody;
 *       'gb'  -> teachers in the GB region (the region registry's answer, never a per-user flag);
 *       'all' -> every teacher and coach;
 *   - hide, never delete: the column keeps the PDF either way; WhatsApp is untouched (video wins there).
 *
 * Pure: no requires, no I/O.
 */

const HANDOUT_SWITCH_KEY = 'training_pdf_handouts';
const MODES = Object.freeze(['off', 'gb', 'all']);

/** The app_settings value -> 'off' | 'gb' | 'all'. Anything not named exactly is 'off'. */
function parseMode(value) {
  let v = value;
  if (v && typeof v === 'object' && !Array.isArray(v)) v = v.mode;
  if (typeof v !== 'string') return 'off';
  let t = v.trim();
  if (t.length > 1 && t.startsWith('"') && t.endsWith('"')) t = t.slice(1, -1).trim();
  t = t.toLowerCase();
  return MODES.includes(t) ? t : 'off';
}

/** True when a module's source_media_url points at a PDF document. */
function isPdfSource(url) {
  return typeof url === 'string' && /\.pdf(\?|$)/i.test(url);
}

/**
 * @param {{module: {video_url?, source_media_url?}|null, mode: string, region: string}} p
 * @returns {boolean} may this reader see the module's PDF?
 */
function handoutVisible({ module: m, mode, region }) {
  if (!m || !isPdfSource(m.source_media_url)) return false;
  if (!m.video_url) return true;
  if (mode === 'all') return true;
  return mode === 'gb' && region === 'gb';
}

module.exports = { HANDOUT_SWITCH_KEY, parseMode, isPdfSource, handoutVisible };
