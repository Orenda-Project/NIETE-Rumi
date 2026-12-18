'use strict';
/**
 * The teacher's Wrapped — her own year in Rumi, in counts (queue #499; the shape follows Haroon's "Teacher Wrapped and
 * Connect" mockup). One call, one teacher, read live from the database with her own id (the session's, never a
 * parameter) and the calendar year in Pakistan time.
 *
 *   buildWrapped(supabase, userId, { now }) →
 *     { year, firstName, empty, busiestMonth, cards:[{ kind, n, ... }], peer, share }
 *
 * RULES (each one is a test in tests/portal/teacher-wrapped.service.test.js):
 *   - a card only where she has data (n > 0); a source that fails to read drops its own card, never the page
 *   - counts only: no score, no percentage, no band, no text of hers (a topic, a tip, a child's name)
 *   - her first name only; no family name, no id, nothing of another teacher
 *   - `peer` is null: who is introduced to whom is the owner's rule, not decided here (see PEER below)
 *   - `share` is her first name + her three biggest counts and nothing else (what a card or a public page may carry)
 *
 * The count rules are the ones the app already uses for Home's "Last 30 days" (docs/teacher-activity-store.md,
 * migration V1.10.5/6): plans = distinct plans opened in the app or received on WhatsApp; taught = lp_feedback
 * "taught"; DC observations = her own completed lessons (never a coach's visit); quizzes sent; papers = one per
 * Assessment Generator request that reached a ready root paper. Same words, same numbers, a longer window.
 */
const PKT_OFFSET_MS = 5 * 3600 * 1000;
const ROW_CAP = 1000; // PostgREST's own page; a teacher over it is counted at the cap, never wrongly high

/** Jan 1 00:00 Pakistan time of `year`, as an ISO instant. */
const yearStart = (year) => new Date(Date.UTC(year, 0, 1) - PKT_OFFSET_MS).toISOString();
const monthOf = (iso) => new Date(Date.parse(iso) + PKT_OFFSET_MS).getUTCMonth(); // 0-11, Pakistan month

const KIND_ORDER = ['plans', 'taught', 'coached', 'quizzes', 'papers'];

/** One read; a failure is `null` (the card is dropped), an empty answer is []. */
async function rows(query) {
  try {
    const { data, error } = await query;
    if (error || !Array.isArray(data)) return null;
    return data;
  } catch (_) {
    return null;
  }
}

const firstWord = (v) => {
  const s = typeof v === 'string' ? v.trim().split(/\s+/)[0] : '';
  return s ? s.slice(0, 40) : null;
};

/** The most common value, ties to the earlier key. */
function mostCommon(values) {
  const tally = new Map();
  for (const v of values) tally.set(v, (tally.get(v) || 0) + 1);
  let best = null; let bestN = 0;
  for (const [v, n] of tally) if (n > bestN) { best = v; bestN = n; }
  return best;
}

async function plansCard(db, userId, from, to) {
  const [opens, downloads, deliveries] = await Promise.all([
    rows(db.from('niete_lp_opens').select('plan_kind, plan_ref, opened_at').eq('user_id', userId).gte('opened_at', from).lt('opened_at', to).limit(ROW_CAP)),
    rows(db.from('niete_lp_downloads').select('lesson_id, created_at').eq('user_id', userId).eq('status', 'sent').gte('created_at', from).lt('created_at', to).limit(ROW_CAP)),
    rows(db.from('niete_lp612_deliveries').select('segment_id, delivered_at').eq('user_id', userId).neq('surface', 'portal').gte('delivered_at', from).lt('delivered_at', to).limit(ROW_CAP)),
  ]);
  if (!opens && !downloads && !deliveries) return null;
  const distinct = new Set();
  const dates = [];
  for (const o of opens || []) { distinct.add(`${o.plan_kind}:${o.plan_ref}`); dates.push(o.opened_at); }
  for (const d of downloads || []) { distinct.add(`k5:${d.lesson_id}`); dates.push(d.created_at); }
  for (const g of deliveries || []) { distinct.add(`g612:${g.segment_id}`); dates.push(g.delivered_at); }
  return { card: distinct.size ? { kind: 'plans', n: distinct.size } : null, dates };
}

async function taughtCard(db, userId, from, to) {
  const list = await rows(db.from('lp_feedback').select('subject, created_at').eq('user_id', userId).eq('used_in_class', 'taught').gte('created_at', from).lt('created_at', to).limit(ROW_CAP));
  if (!list) return null;
  const subject = mostCommon(list.map((r) => r.subject).filter((s) => typeof s === 'string' && s));
  return { card: list.length ? { kind: 'taught', n: list.length, topSubject: subject } : null, dates: list.map((r) => r.created_at) };
}

async function coachedCard(db, userId, from, to) {
  const list = await rows(db.from('coaching_sessions').select('completed_at').eq('user_id', userId).eq('status', 'completed').is('observation_type', null).gte('completed_at', from).lt('completed_at', to).limit(ROW_CAP));
  if (!list) return null;
  return { card: list.length ? { kind: 'coached', n: list.length } : null, dates: list.map((r) => r.completed_at) };
}

async function quizzesCard(db, userId, from, to) {
  const list = await rows(db.from('quizzes').select('created_at, total_students_completed').eq('teacher_id', userId).in('status', ['sent', 'report_sent']).gte('created_at', from).lt('created_at', to).limit(ROW_CAP));
  if (!list) return null;
  const played = list.reduce((s, q) => s + (Number.isFinite(q.total_students_completed) ? q.total_students_completed : 0), 0);
  return { card: list.length ? { kind: 'quizzes', n: list.length, played } : null, dates: list.map((r) => r.created_at) };
}

async function papersCard(db, userId, from, to) {
  const reqs = await rows(db.from('assessment_requests').select('id').eq('user_id', userId).limit(ROW_CAP));
  if (!reqs) return null;
  if (!reqs.length) return { card: null, dates: [] };
  const papers = await rows(db.from('assessment_papers').select('request_id, created_at').in('request_id', reqs.map((r) => r.id)).eq('status', 'ready').is('edited_from', null).gte('created_at', from).lt('created_at', to).limit(ROW_CAP));
  if (!papers) return null;
  const made = new Set(papers.map((p) => p.request_id));
  return { card: made.size ? { kind: 'papers', n: made.size } : null, dates: papers.map((p) => p.created_at) };
}

/**
 * PEER — "a teacher like you" (the mockup's connect card; ~102 teachers were pairable on 14 Dec). Who is introduced to
 * whom, and what is shown (first name only? school? a WhatsApp hand-off?) is Haroon's call (queue #499, parked), so
 * this returns null and the page draws no connect card. When the rule is decided it goes here and nowhere else.
 */
// eslint-disable-next-line no-unused-vars
async function peerFor(_db, _userId) { return null; }

async function buildWrapped(db, userId, { now = new Date() } = {}) {
  const year = new Date(now.getTime() + PKT_OFFSET_MS).getUTCFullYear();
  const from = yearStart(year);
  const to = yearStart(year + 1);

  const [user, ...parts] = await Promise.all([
    rows(db.from('users').select('first_name').eq('id', userId).limit(1)),
    plansCard(db, userId, from, to),
    taughtCard(db, userId, from, to),
    coachedCard(db, userId, from, to),
    quizzesCard(db, userId, from, to),
    papersCard(db, userId, from, to),
  ]);

  const cards = [];
  const dates = [];
  for (const p of parts) {
    if (!p) continue;
    if (p.card) cards.push(p.card);
    dates.push(...p.dates);
  }
  cards.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));

  const firstName = firstWord(user && user[0] && user[0].first_name);
  const busiest = dates.length ? mostCommon(dates.map(monthOf)) + 1 : null; // 1-12
  const top3 = [...cards]
    .sort((a, b) => b.n - a.n || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind))
    .slice(0, 3)
    .map((c) => ({ kind: c.kind, n: c.n }));

  return {
    year,
    firstName,
    empty: cards.length === 0,
    busiestMonth: busiest,
    cards,
    peer: await peerFor(db, userId),
    share: cards.length ? { firstName, counts: top3 } : null,
  };
}

module.exports = { buildWrapped, peerFor, yearStart, monthOf, KIND_ORDER };
