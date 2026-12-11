/**
 * An FLN (Reading Hour / Numeracy) plan picked for a Digital Coaching recording.
 *
 * FLN plans have no PDF the bot can fetch, and the bot does not hold the corpus; the portal does. So the portal turns
 * the picked plan into plain text and the bot grades the lesson against it, the same path as a pasted plan.
 * Labels match the printed plan (scripts/fln-pdf/template.js), kept here because scripts/ does not ship with the server.
 */
const LABELS = {
  en: {
    slo: 'Learning outcomes', bring: 'Bring', before: 'Before class', homework: 'Homework',
    section: { opening: 'Opening', explain: 'Explain', practice: 'Practice', independent_practice: 'Independent practice', conclusion: 'Conclusion' },
    itemKind: { say: 'Say:', ask: 'Ask:', answer: 'Answer:' },
    groupLevel: { beginner: 'Beginner', intermediate: 'Intermediate', advance: 'Advanced' },
  },
  ur: {
    slo: 'سیکھنے کے نتائج', bring: 'ساتھ لائیں', before: 'کلاس سے پہلے', homework: 'گھر کا کام',
    section: { opening: 'آغاز', explain: 'وضاحت', practice: 'مشق', independent_practice: 'انفرادی مشق', conclusion: 'اختتام' },
    itemKind: { say: 'کہیں:', ask: 'پوچھیں:', answer: 'جواب:' },
    groupLevel: { beginner: 'ابتدائی گروپ', intermediate: 'درمیانی گروپ', advance: 'اعلیٰ گروپ' },
  },
};

// The bot stores pasted plans up to this size; a longer FLN plan is cut, never refused.
const MAX_CHARS = 20000;

const plain = (s) => String(s == null ? '' : s).replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\*([^*]+)\*/g, '$1').trim();

function itemLine(item, L) {
  const text = plain(item && item.text);
  if (!text) return '';
  const label = L.itemKind[item.kind];
  return label ? `${label} ${text}` : text;
}

// setup and homework are an array of moves or a bare string.
function moves(v, L) {
  if (Array.isArray(v)) return v.map((m) => itemLine(m, L)).filter(Boolean);
  const s = plain(v);
  return s ? [s] : [];
}

function sectionLines(s, L) {
  const out = [];
  (s.groups || []).forEach((g) => {
    const head = [plain(g.header), L.groupLevel[g.level] || ''].filter(Boolean).join(' · ');
    const items = (g.items || []).map((i) => itemLine(i, L)).filter(Boolean);
    if (!items.length) return;
    if (head) out.push(head);
    items.forEach((i) => out.push(`- ${i}`));
  });
  if (!out.length) return [];
  const name = L.section[s.kind] || plain(s.kind);
  return [`## ${name}${s.minutes ? ` (${s.minutes} min)` : ''}`, ...out];
}

/** The plan as plain text, or null when it has no teaching moves. */
function flnPlanText(plan) {
  if (!plan || typeof plan !== 'object') return null;
  const L = LABELS[plan.lang === 'ur' ? 'ur' : 'en'];
  const body = (plan.sections || []).flatMap((s) => sectionLines(s || {}, L));
  if (!body.length) return null;
  const block = (title, lines) => (lines.length ? [`## ${title}`, ...lines.map((l) => `- ${l}`)] : []);
  const total = plan.minutes && plan.minutes.total;
  const text = [
    `# ${plain(plan.title)}${total ? ` (${total} min)` : ''}`,
    ...block(L.slo, (plan.slo || []).map(plain).filter(Boolean)),
    ...block(L.bring, (plan.resources || []).map(plain).filter(Boolean)),
    ...block(L.before, moves(plan.setup, L)),
    ...body,
    ...block(L.homework, moves(plan.homework, L)),
  ].join('\n');
  return text.slice(0, MAX_CHARS);
}

function defaultDeps() {
  const corpus = require('./fln-corpus.service');
  const supabase = require('../config/supabase');
  const { isFlagEnabledForUser } = require('../lib/feature-flags');
  return { corpus, flagOn: (userId) => isFlagEnabledForUser(supabase, 'portal_lp_fln_picker', userId) };
}

/**
 * Check the pick on the server and return { text } or { reason }. Fail closed: switch off, a failed switch read,
 * a malformed id, an unknown or hidden plan all read as plan_not_found; a corpus that has not loaded is plan_not_ready.
 */
async function resolveFlnPick({ userId, flnId } = {}, deps = defaultDeps()) {
  const notFound = { reason: 'plan_not_found' };
  if (typeof flnId !== 'string' || !/^\d{1,9}$/.test(flnId)) return notFound;
  let on = false;
  try { on = (await deps.flagOn(userId)) === true; } catch { on = false; }
  if (!on) return notFound;
  if (!(await deps.corpus.ensure())) return { reason: 'plan_not_ready' };
  if (deps.corpus.isHidden(flnId)) return notFound;
  const text = flnPlanText(deps.corpus.plan(flnId));
  return text ? { text } : notFound;
}

module.exports = { flnPlanText, resolveFlnPick, MAX_CHARS };
