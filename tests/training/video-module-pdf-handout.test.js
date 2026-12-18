/**
 * A video module can carry a PDF handout (the page of the video, for a teacher on weak internet), in the same
 * column a PDF-only module already uses: training_modules.source_media_url ending .pdf.
 *
 * THE RULE (bot/shared/services/training/handout-pdf.rules.js + .service.js)
 *   - a PDF-only module (no video_url) keeps its PDF for everyone: nothing here touches it;
 *   - a VIDEO module's PDF shows only where app_settings 'training_pdf_handouts' says so:
 *       'off' (also no row, a bad value, a failed read) -> nobody;  'gb' -> teachers in the GB region;  'all' -> everyone;
 *   - by REGION (region.service), never per user; the bot's WhatsApp delivery is untouched (video wins there).
 *
 * Made-up data only (public repo).
 */
const Rules = require('../../bot/shared/services/training/handout-pdf.rules');
const Service = require('../../bot/shared/services/training/handout-pdf.service');

let tableStates;
function makeChain(tableName) {
  const state = tableStates[tableName] || {};
  const filters = [];
  const run = () => {
    let rows = state.rows || [];
    for (const [col, val] of filters) rows = rows.filter((r) => r[col] === val);
    return rows;
  };
  const chain = {};
  chain.select = () => chain;
  chain.eq = (c, v) => { filters.push([c, v]); return chain; };
  ['neq', 'gt', 'gte', 'lt', 'lte', 'like', 'ilike', 'is', 'not', 'or', 'order', 'limit', 'range', 'filter', 'contains', 'in']
    .forEach((m) => { chain[m] = () => chain; });
  chain.maybeSingle = async () => (state.error ? { data: null, error: state.error } : { data: run()[0] || null, error: null });
  chain.single = chain.maybeSingle;
  chain.then = (resolve, reject) =>
    Promise.resolve(state.error ? { data: null, error: state.error } : { data: run(), error: null }).then(resolve, reject);
  return chain;
}
const supabase = { from: (t) => makeChain(t) };

const U = 'u-1';
const VIDEO = { id: 10, video_url: 'https://x.r2.cloudflarestorage.com/b/training/TALEEMABAD/10/a.mp4', source_media_url: 'https://x.r2.cloudflarestorage.com/b/training/TALEEMABAD/10/h.pdf' };
const PDF_ONLY = { id: 11, video_url: null, source_media_url: 'https://x.r2.cloudflarestorage.com/b/training/TALEEMABAD/11/p.pdf' };
const VIDEO_NO_PDF = { id: 12, video_url: 'https://x.r2.cloudflarestorage.com/b/training/TALEEMABAD/12/a.mp4', source_media_url: null };
const VIDEO_OTHER_URL = { id: 13, video_url: 'https://x.r2.cloudflarestorage.com/b/v.mp4', source_media_url: 'https://example.org/page.html' };

function seed({ mode, user, settingsError }) {
  tableStates = {
    app_settings: settingsError ? { error: { message: 'boom' } } : { rows: mode === undefined ? [] : [{ key: 'training_pdf_handouts', value: mode }] },
    users: { rows: [{ id: U, role: 'teacher', ...user }] },
    region_features: { rows: [
      { region: 'sihala', organization: 'niete', display_name: 'Sihala', is_active: true, sort_order: 1 },
      { region: 'gilgit-baltistan', organization: 'moawin', display_name: 'Gilgit-Baltistan', is_active: true, sort_order: 9 },
    ] },
  };
  require('../../bot/shared/services/region-registry')._clearCache();
  process.env.FLAG_CACHE_TTL_MS = '0';
}
const GB = { region: 'Gilgit-Baltistan' };
const ICT = { region: 'Sihala' };

describe('handout-pdf.rules (pure)', () => {
  test('the switch reads off | gb | all, and anything else is off', () => {
    expect(Rules.parseMode('gb')).toBe('gb');
    expect(Rules.parseMode('ALL')).toBe('all');
    expect(Rules.parseMode(' off ')).toBe('off');
    expect(Rules.parseMode('"gb"')).toBe('gb');
    expect(Rules.parseMode({ mode: 'gb' })).toBe('gb');
    for (const bad of [undefined, null, '', 'yes', 'true', 1, true, [], {}, { mode: 'everyone' }]) expect(Rules.parseMode(bad)).toBe('off');
  });
  test('a PDF-only module is always shown; a video module follows the switch and the region', () => {
    expect(Rules.handoutVisible({ module: PDF_ONLY, mode: 'off', region: 'ict' })).toBe(true);
    expect(Rules.handoutVisible({ module: VIDEO, mode: 'off', region: 'gb' })).toBe(false);
    expect(Rules.handoutVisible({ module: VIDEO, mode: 'gb', region: 'gb' })).toBe(true);
    expect(Rules.handoutVisible({ module: VIDEO, mode: 'gb', region: 'ict' })).toBe(false);
    expect(Rules.handoutVisible({ module: VIDEO, mode: 'gb', region: 'unknown' })).toBe(false);
    expect(Rules.handoutVisible({ module: VIDEO, mode: 'all', region: 'ict' })).toBe(true);
    expect(Rules.handoutVisible({ module: VIDEO, mode: 'all', region: 'unknown' })).toBe(true);
  });
  test('only a .pdf source ever counts as a handout', () => {
    expect(Rules.handoutVisible({ module: VIDEO_NO_PDF, mode: 'all', region: 'gb' })).toBe(false);
    expect(Rules.handoutVisible({ module: VIDEO_OTHER_URL, mode: 'all', region: 'gb' })).toBe(false);
    expect(Rules.handoutVisible({ module: null, mode: 'all', region: 'gb' })).toBe(false);
  });
});

describe('handout-pdf.service (reads the switch and the region)', () => {
  test('gb: a GB teacher gets the handout of a video module, an ICT teacher does not', async () => {
    seed({ mode: 'gb', user: GB });
    expect((await Service.handoutAccess(supabase, U))(VIDEO)).toBe(true);
    seed({ mode: 'gb', user: ICT });
    expect((await Service.handoutAccess(supabase, U))(VIDEO)).toBe(false);
  });
  test('gb: the GB import source counts as GB even with no region', async () => {
    seed({ mode: 'gb', user: { source: 'main_rumi_gb' } });
    expect((await Service.handoutAccess(supabase, U))(VIDEO)).toBe(true);
  });
  test('all: everyone; off and no row: nobody; PDF-only modules unchanged in every state', async () => {
    seed({ mode: 'all', user: ICT });
    expect((await Service.handoutAccess(supabase, U))(VIDEO)).toBe(true);
    for (const mode of ['off', undefined]) {
      seed({ mode, user: GB });
      const can = await Service.handoutAccess(supabase, U);
      expect(can(VIDEO)).toBe(false);
      expect(can(PDF_ONLY)).toBe(true);
    }
  });
  test('fails closed: a failed switch read, an unknown user, no user id', async () => {
    seed({ settingsError: true, user: GB });
    const can = await Service.handoutAccess(supabase, U);
    expect(can(VIDEO)).toBe(false);
    expect(can(PDF_ONLY)).toBe(true);
    seed({ mode: 'gb', user: GB });
    expect((await Service.handoutAccess(supabase, 'nobody'))(VIDEO)).toBe(false);
    expect((await Service.handoutAccess(supabase, null))(VIDEO)).toBe(false);
  });
});
