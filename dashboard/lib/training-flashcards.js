'use strict';
/**
 * Queue #203 — no-sound flashcard decks on a training part, for one region's teachers only (the GB pilot).
 *
 * training_modules rows are shared by every region that holds the programme (ICT and GB hold the same NIETE
 * modules), so cards cannot live in the module's own content: they would reach ICT too. They live in ONE
 * app_settings row, `training_flashcards`:
 *
 *   {"regions":["gb"], "teachers":"all" | ["<user id>", …],
 *    "modules":{"16":[{"src":"/training-cards/16/01.webp","alt":"<the card's words>"}, …]}}
 *
 * A card is {src, alt} (alt is what a screen reader says; the card's words are in the picture) or a bare src string.
 * scripts/training/flashcards/build-deck.js prints the module's list in this shape.
 *
 * FAIL CLOSED like every flag here (training-abr.js is the model): no row, a bad value, a failed read, a module
 * not listed, a teacher not listed, a region that does not resolve, or ANY card entry that is not allowed → no
 * cards, and the module route adds nothing, so the page is byte-identical to before.
 *
 * A card entry is one of
 *   - a portal-build path under /training-cards/ (the decks committed in portal/public/training-cards/), or
 *   - an R2 URL (presigned per request, like the module's own media), or
 *   - any other https URL (passed through).
 * Region comes from the region registry (teacher-region.service → region.service), never a literal here.
 */
const { readFlagRow } = require('./feature-flags');

const FLASHCARDS_KEY = 'training_flashcards';
const REGIONS = new Set(['ict', 'gb']);
const MAX_CARDS = 40;
const LOCAL_CARD = /^\/training-cards\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\.(webp|png|jpe?g)$/;

/** One card entry, or null when it is not allowed. Pure: R2 URLs are only recognised here, signed by the caller. */
function cardEntry(entry) {
  if (typeof entry !== 'string') return null;
  const e = entry.trim();
  if (!e || e.includes('..')) return null;
  if (e.startsWith('/')) return LOCAL_CARD.test(e) ? { kind: 'local', url: e } : null;
  try {
    const u = new URL(e);
    return u.protocol === 'https:' && !u.username && !u.password ? { kind: 'remote', url: e } : null;
  } catch (_) {
    return null;
  }
}

/** A list item → { src, alt } or null. */
function asCard(x) {
  const src = typeof x === 'string' ? x : (x && typeof x === 'object' ? x.src : null);
  if (!cardEntry(src)) return null;
  const alt = x && typeof x === 'object' && typeof x.alt === 'string' ? x.alt.trim().slice(0, 1000) : '';
  return { src: src.trim(), alt };
}

/**
 * The row's value → { regions:Set, teachers:'all'|Set<string>, modules:Map<string,string[]> }, or null for anything
 * not exactly that shape. A module whose list holds one bad entry, or none, or more than MAX_CARDS, is dropped.
 */
function parseFlashcards(value) {
  let v = value;
  if (typeof v === 'string') {
    try { v = JSON.parse(v); } catch (_) { return null; }
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  if (!Array.isArray(v.regions)) return null;
  const regions = new Set(v.regions.filter((r) => typeof r === 'string').map((r) => r.trim().toLowerCase()).filter((r) => REGIONS.has(r)));
  if (!regions.size) return null;
  let teachers;
  if (v.teachers === 'all') teachers = 'all';
  else if (Array.isArray(v.teachers)) teachers = new Set(v.teachers.filter((t) => typeof t === 'string' || typeof t === 'number').map(String));
  else return null;
  if (!v.modules || typeof v.modules !== 'object' || Array.isArray(v.modules)) return null;
  const modules = new Map();
  for (const [id, list] of Object.entries(v.modules)) {
    if (!Array.isArray(list) || !list.length || list.length > MAX_CARDS) continue;
    const cards = list.map(asCard);
    if (cards.some((c) => !c)) continue;
    modules.set(String(id), cards);
  }
  return { regions, teachers, modules };
}

/** The teacher's region ('ict' | 'gb' | 'unknown'); any doubt is 'unknown'. */
async function defaultRegionOf(supabase, userId) {
  const { regionState } = require('../services/teacher-region.service');
  return (await regionState(supabase, userId)).region;
}

/**
 * What GET /training/module/:id adds: { flashcards: [{src, alt}, …] } when the row names this module, this teacher and her
 * region; {} otherwise or on any doubt. Never throws.
 * @param {{ regionOf?: Function, resolveMediaUrl?: Function }} deps  injected in tests
 */
async function flashcardsFor(supabase, mod, userId, deps = {}) {
  try {
    if (!mod || mod.id === undefined || mod.id === null || !userId) return {};
    const { data, error } = await readFlagRow(supabase, FLASHCARDS_KEY);
    if (error || !data) return {};
    const s = parseFlashcards(data.value);
    if (!s) return {};
    const list = s.modules.get(String(mod.id));
    if (!list) return {};
    if (s.teachers !== 'all' && !s.teachers.has(String(userId))) return {};
    const regionOf = deps.regionOf || defaultRegionOf;
    if (!s.regions.has(await regionOf(supabase, userId))) return {};
    const resolve = deps.resolveMediaUrl || require('./media-url').resolveMediaUrl;
    const urls = await Promise.all(list.map((c) => (cardEntry(c.src).kind === 'local' ? c.src : resolve(c.src, 3600))));
    if (urls.some((u) => !u)) return {};
    return { flashcards: list.map((c, i) => ({ src: urls[i], alt: c.alt })) };
  } catch (_) {
    return {};
  }
}

module.exports = { FLASHCARDS_KEY, MAX_CARDS, cardEntry, parseFlashcards, flashcardsFor };
