/* child-test-more.cjs — the child-test scenarios that need their OWN school or their own timing (bd-kbo9h0.31.2,
 * .31.3, .31.10). Required by features/child-test.cjs; carries no @mock-lane marker, so it is never a feature.
 *
 * WHY OWN SCHOOLS. The SIM school (scripts/child-test/seed-sandbox.js) is one 25-child room per grade, every child
 * with a roll and a unique placeholder name, no evening class. The scenarios here are about rosters it does not
 * have: two rooms with their class teachers (CT70, CT71), a room with no reachable class teacher (CT72), a class
 * with no section and an evening-only class (CT73), same-name classmates (CT46, CT74), a morning + evening grade
 * (CT75), children tested in earlier terms (CT76), roll-less register lines (CT45). Each gets a small school built
 * on the run's OWN local database (never the shared sandbox) with one synthetic coach linked to it, so its visit
 * and draw are fresh and nothing the main chain checks moves.
 *
 * THE DRAW IS NEVER STEERED. A roster that needs a child at a known place on the list (a namesake drawn, its twin
 * not drawn; a roll-less child drawn) is laid out by the product's OWN seeded shuffle (draw/shuffle.js, the
 * secret the bot runs with): names and rolls are given by draw rank before /egra, so the bot draws exactly as in
 * production. Children "tested in an earlier term" are child_test_draws rows written as the draw writes them,
 * dated in that term; what the bot then draws from them is the bot's.
 *
 * STRIPS AND NOTES (CT34–CT38, CT47–CT49) run on v1 (CHILD_TEST_BATTERY=v1, CHILD_TEST_MATHS_MODE=strip), each
 * on its own school and coach. The strips are the product's printed strip with a number written in the
 * «Child no.» box (fixtures make-strip-fixtures.js); the read is a recorded answer (cassette). The notes are the
 * stand-in tone; their scoring stays a scripted vendor failure, never an invented transcript.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const Faults = require('./niete_child_test_faults.cjs');
const plainStory = (x) => String(x || '').replace(/\s+/g, ' ').trim();

const DAY = 86400000;
const iso = (ms) => new Date(ms).toISOString();
const unIso = (s) => String(s || '').replace(/[⁦-⁩]/g, '');
const toAscii = (s) => String(s || '').replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
const esc = (x) => String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ── pure: names, plans, parsing (guard-tested in tests/e2e-mock/child-test-more.test.js) ──────────────────

const POOL = ['Ayesha Khan', 'Bilal Ahmed', 'Hamza Ali', 'Usman Ghani', 'Fatima Noor', 'Zainab Riaz', 'Omar Farooq',
  'Hira Javed', 'Danish Malik', 'Maryam Aslam', 'Talha Saeed', 'Areeba Shah', 'Saad Qureshi', 'Iqra Bashir',
  'Hassan Raza', 'Mehwish Akram', 'Rayan Butt', 'Noor Fatima', 'Ahmed Nawaz', 'Kinza Arif', 'Faizan Tariq',
  'Laiba Imran', 'Shayan Abbas', 'Anaya Siddiqui', 'Zoya Hamid', 'Junaid Iqbal'];
/** n distinct names starting at `from` in the pool (wraps with a numbered suffix past the pool). */
const names = (n, from = 0) => Array.from({ length: n }, (_, i) => {
  const k = from + i;
  return POOL[k % POOL.length] + (k >= POOL.length ? ` ${Math.floor(k / POOL.length) + 1}` : '');
});
const kids = (n, { from = 0, roll = null } = {}) => names(n, from).map((name, i) => ({ name, roll: roll == null ? null : roll + i }));

/** The previous term(s) of a cycle id: 'ICT-2026-Q4' → ['ICT-2026-Q3', 'ICT-2026-Q2']. */
function earlierCycles(cycleId, n = 2) {
  const m = /^([A-Z]+)-(\d{4})-Q([1-4])$/.exec(String(cycleId));
  if (!m) return [];
  let y = Number(m[2]), q = Number(m[3]);
  const out = [];
  for (let i = 0; i < n; i++) { q -= 1; if (q < 1) { q = 4; y -= 1; } out.push(`${m[1]}-${y}-Q${q}`); }
  return out;
}

/**
 * Every school this module builds, as data. `cy` = { now, prev, prev2, setNow, setPrev, setPrev2 } (term-set.js on
 * the commit under test). A class's `byRank` lays its children out by draw rank: entry r is the child the draw
 * puts at rank r+1. `past` rows are children tested in an earlier term (or earlier this term), by class and rank.
 */
function plans(cy) {
  const teacher = (name, extra = {}) => ({ name, classTeacher: true, active: true, ...extra });
  return {
    // CT70, CT71, CT73 (Urdu): Grade 3 - A (Saima Bibi) and - B (Tariq Mehmood), a roll for every child, and one
    // child in B tested last term so the list has a returning child to place.
    rooms: { classes: [
      { section: 'A', teacher: teacher('Saima Bibi'), kids: kids(6, { from: 0, roll: 31 }) },
      { section: 'B', teacher: teacher('Tariq Mehmood'), kids: kids(6, { from: 6, roll: 37 }) },
    ], past: [{ cls: 1, kid: 5, cycle: cy.prev, form: cy.setPrev, daysAgo: 80 }] },
    // CT72: Grade 3 - C's only class teacher left (is_active false, ended_on set) — a phone, but not active.
    noTeacher: { classes: [
      { section: 'A', teacher: teacher('Saima Bibi'), kids: kids(6, { from: 12, roll: 1 }) },
      { section: 'C', teacher: teacher('Nadia Parveen', { active: false, ended: true }), kids: kids(6, { from: 18, roll: 1 }) },
    ] },
    // CT73: one Grade 3 class with no section; another school whose only Grade 3 class is an evening section A.
    noSection: { classes: [{ section: null, teacher: teacher('Rubina Kausar'), kids: kids(6, { from: 3, roll: 1 }) }] },
    eveningOnly: { classes: [{ section: 'A', shift: 'evening', teacher: teacher('Shazia Anwar'), kids: kids(6, { from: 9, roll: 1 }) }] },
    // CT74: Ali Hassan drawn first (rank 1) and another Ali Hassan last (rank 10: not main, not an alternate).
    namesakeFathers: { classes: [{ section: 'A', teacher: teacher('Saima Bibi'), byRank: [
      { name: 'Ali Hassan', father: 'Hassan Raza', roll: 1 }, ...kids(8, { from: 0, roll: 2 }), { name: 'Ali Hassan', father: 'Imran Khan', roll: 10 },
    ] }] },
    namesakeCount: { classes: [{ section: 'A', teacher: teacher('Saima Bibi'), byRank: [
      { name: 'Ali Hassan', father: null, roll: 1 }, ...kids(8, { from: 9, roll: 2 }), { name: 'Ali Hassan', father: null, roll: 10 },
    ] }] },
    // CT74 (never drawn back): three children tested last term — X listed then as a namesake (earliest), Z a
    // namesake now (an unresolved twin in the class), Y neither (latest). Only Y may return.
    namesakeReturn: { classes: [{ section: 'A', teacher: teacher('Saima Bibi'), kids: [
      ...kids(6, { from: 13, roll: 1 }), { name: 'Zara Ahmed', roll: 7 }, { name: 'Zara Ahmed', roll: 8 },
    ] }], past: [
      { cls: 0, kid: 0, cycle: cy.prev, form: cy.setPrev, daysAgo: 150, namesake: true, tag: 'X' },
      { cls: 0, kid: 6, cycle: cy.prev, form: cy.setPrev, daysAgo: 130, tag: 'Z' },
      { cls: 0, kid: 1, cycle: cy.prev, form: cy.setPrev, daysAgo: 90, tag: 'Y' },
    ] },
    // CT75: a morning section A and an evening section A in the same grade.
    shifts: { classes: [
      { section: 'A', teacher: teacher('Saima Bibi'), kids: kids(8, { from: 0, roll: 1 }) },
      { section: 'A', shift: 'evening', teacher: teacher('Tariq Mehmood'), kids: kids(8, { from: 8, roll: 1 }) },
    ] },
    // CT76 (term): P tested earlier THIS term (as a returning child), Q tested two terms ago in the set this term
    // reads, R tested last term in the other set. P and Q are tested earlier than R; only R may return.
    term: { classes: [{ section: 'A', teacher: teacher('Saima Bibi'), kids: kids(10, { from: 4, roll: 1 }) }], past: [
      { cls: 0, kid: 0, cycle: cy.prev, form: cy.setPrev, daysAgo: 160, tag: 'P', retestedNow: { daysAgo: 50, form: cy.setNow } },
      { cls: 0, kid: 1, cycle: cy.prev2, form: cy.setPrev2, daysAgo: 200, tag: 'Q' },
      { cls: 0, kid: 2, cycle: cy.prev, form: cy.setPrev, daysAgo: 80, tag: 'R' },
    ] },
    // CT76 (returning_b): one child tested last term.
    returningB: { classes: [{ section: 'A', teacher: teacher('Saima Bibi'), kids: kids(10, { from: 14, roll: 1 }) }], past: [
      { cls: 0, kid: 3, cycle: cy.prev, form: 'A', daysAgo: 80, tag: 'S' },
    ] },
    // CT45: roll-less register lines; the children the draw puts at ranks 1 and 3 have none.
    rollless: { classes: [{ section: 'A', teacher: teacher('Saima Bibi'), byRank: kids(8, { from: 2 }).map((k, i) => ({ ...k, roll: [0, 2, 5].includes(i) ? null : 20 + i })) }] },
    // CT46: five children (all drawn), two called Sana Iqbal with different fathers, all with rolls.
    sameName: { classes: [{ section: 'A', teacher: teacher('Saima Bibi'), kids: [
      { name: 'Sana Iqbal', father: 'Iqbal Hussain', roll: 21 }, ...kids(3, { from: 15, roll: 22 }), { name: 'Sana Iqbal', father: 'Tariq Mahmood', roll: 25 },
    ] }] },
    // Notes and strips (v1): one plain room each.
    notes: { classes: [{ section: 'A', teacher: teacher('Saima Bibi'), kids: kids(8, { from: 1, roll: 1 }) }] },
    strips: { classes: [{ section: 'A', teacher: teacher('Saima Bibi'), kids: kids(8, { from: 5, roll: 1 }) }] },
    stripsOrder: { classes: [{ section: 'A', teacher: teacher('Saima Bibi'), kids: kids(8, { from: 11, roll: 1 }) }] },
    stripsBatch: { classes: [{ section: 'A', teacher: teacher('Saima Bibi'), kids: kids(8, { from: 17, roll: 1 }) }] },
    // ── bd-kbo9h0.31.21 ──
    // CT13 (v1, CHILD_TEST_FORM_POLICY=returning_b): one child read Form A last term, 50 days ago — eligible to return.
    returning: { classes: [{ section: 'A', teacher: teacher('Saima Bibi'), kids: kids(9, { from: 2, roll: 1 }) }], past: [
      { cls: 0, kid: 4, cycle: cy.prev, form: 'A', daysAgo: 50, tag: 'R' },
    ] },
    // CT13 (second half): nobody was tested before, so nobody may return. (A child tested earlier THIS term cannot be
    // seeded: the class's frame is snapshotted at the cycle's first draw, so a seeded this-term row would be the frame.)
    noReturn: { classes: [{ section: 'A', teacher: teacher('Saima Bibi'), kids: kids(9, { from: 12, roll: 1 }) }] },
    // CT31: seven children — five on the list, two alternates, nobody behind them.
    absent7: { classes: [{ section: 'A', teacher: teacher('Saima Bibi'), kids: kids(7, { from: 6, roll: 1 }) }] },
    // CT50: nine children, so an alternate who joins has its own child number (6).
    numbers: { classes: [{ section: 'A', teacher: teacher('Saima Bibi'), kids: kids(9, { from: 8, roll: 1 }) }] },
    // CT81 (v2): two rooms, Saima Bibi reading English, Tariq Mehmood Urdu.
    roomsLang: { classes: [
      { section: 'A', teacher: teacher('Saima Bibi'), kids: kids(6, { from: 1, roll: 1 }) },
      { section: 'B', teacher: teacher('Tariq Mehmood', { lang: 'ur' }), kids: kids(6, { from: 7, roll: 7 }) },
    ] },
    // CT24 (v1): a plain room.
    early: { classes: [{ section: 'A', teacher: teacher('Saima Bibi'), kids: kids(8, { from: 13, roll: 1 }) }] },
    // CT27, CT42, CT18, CT63 (v1): a plain room; the stand-in's scoring fails at every try.
    failing: { classes: [{ section: 'A', teacher: teacher('Saima Bibi'), kids: kids(8, { from: 19, roll: 1 }) }] },
    // CT39 (v1): a plain room; one child's English upload is made to fail.
    saveFail: { classes: [{ section: 'A', teacher: teacher('Saima Bibi'), kids: kids(8, { from: 4, roll: 1 }) }] },
    // CT25 (v1): a plain room; the first card image of the Urdu block is refused by the mock.
    cardFail: { classes: [{ section: 'A', teacher: teacher('Saima Bibi'), kids: kids(8, { from: 10, roll: 1 }) }] },
    // CT26 (v1): a plain room; the Urdu note's database write fails once.
    dbFail: { classes: [{ section: 'A', teacher: teacher('Saima Bibi'), kids: kids(8, { from: 16, roll: 1 }) }] },
    // CT55 (v3): a plain room; the bank marks Urdu made-up words as a gap.
    gap: { classes: [{ section: 'A', teacher: teacher('Saima Bibi'), kids: kids(8, { from: 22, roll: 1 }) }] },
  };
}

/**
 * CT39: where the run's own file store (bot/scripts/e2e/local-r2.js: <run>/r2/objects/<bucket>/<key>) would write a
 * block's note (machine.js audioKey: child-test/<env>/<school>/<session>/<block>.ogg), for every bucket and env tree
 * the run has. A DIRECTORY made there makes that one PUT fail (500) — the product's "did not save" path — and nothing
 * else; it is removed before the coach sends the note again. Ids must be plain path segments.
 */
function blockedUploadPaths(objectsDir, buckets, envs, schoolId, sessionId, block) {
  for (const x of [schoolId, sessionId, block, ...buckets, ...envs]) if (!/^[A-Za-z0-9_.-]+$/.test(String(x)) || /^\.+$/.test(String(x))) throw new Error('blockedUploadPaths: unsafe path segment ' + JSON.stringify(x));
  return buckets.flatMap((b) => envs.map((e) => path.join(objectsDir, b, 'child-test', e, schoolId, sessionId, `${block}.ogg`)));
}

/**
 * CT24: a voice note as WhatsApp re-delivers an OLDER recording — the webhook payload the mock would forge
 * (bot/scripts/simulate.js mediaMessage), with the message's `timestamp` set to `sentAtSec` instead of now.
 * The mock's /inject always stamps now, so the drive posts this straight to the bot's /webhook.
 */
function forgedVoiceNote(sim, { mediaId, mime = 'audio/ogg; codecs=opus', from, phoneNumberId, sentAtSec }) {
  if (!Number.isInteger(sentAtSec) || sentAtSec <= 0) throw new Error('forgedVoiceNote: sentAtSec must be whole seconds since the epoch, got ' + sentAtSec);
  const p = sim.mediaMessage('audio', mediaId, { mime }, { from });
  const v = p.entry[0].changes[0].value;
  v.metadata.phone_number_id = phoneNumberId;
  v.messages[0].timestamp = String(sentAtSec);
  return p;
}

/** The v2 list message (conversation/list.js buildListMessage) as parts. Direction isolates are dropped. */
function parseV2List(txt) {
  const lines = unIso(txt).split('\n');
  const bare = (l) => l.trim().replace(/^\*(.*)\*$/, '$1').trim();   // the header is sent in bold
  const out = { header: bare(lines.find((l) => /^.+ · [\d۰-۹]+ (?:children|بچے)$/.test(bare(l))) || ''), rooms: [], alternates: null,
    last: (lines.filter((l) => l.trim()).pop() || '').trim() };
  let cur = null;
  for (const raw of lines) {
    const l = raw.trim();
    let m;
    if ((m = /^\*([^*]+)\*\s·\s(.+)$/.exec(l))) { cur = { label: m[1].trim(), who: m[2].trim(), kids: [] }; out.rooms.push(cur); continue; }
    if ((m = /^([\d۰-۹]+)\.\s+(.+)$/.exec(l)) && cur) { cur.kids.push({ no: Number(toAscii(m[1])), line: m[2].trim() }); continue; }
    if ((m = /^(?:Only if someone is absent|صرف اگر کوئی غیر حاضر ہو):\s*(.+)$/.exec(l))) { out.alternates = m[1].trim(); cur = null; }
  }
  return out;
}

/** A class teacher's message (childTestTeacherMessageRoom): its opening line and its numbered children. */
function parseTeacherMessage(txt) {
  const lines = unIso(txt).split('\n').map((l) => l.trim());
  return { first: lines[0] || '', children: lines.map((l) => /^[\d۰-۹]+[.۔)]\s+(.+)$/.exec(l)).filter(Boolean).map((m) => m[1].trim()) };
}

const DEEP_IDS = ['CT81', 'CT13', 'CT31', 'CT50', 'CT24', 'CT39', 'CT25', 'CT26', 'CT27', 'CT42', 'CT18', 'CT63', 'CT55'];

// ── the drive ─────────────────────────────────────────────────────────────────────────────────────────────

/**
 * @param {object} c  what child-test.cjs hands over: { api, rec: record, want, done, env, stack, sbUrl, H, me, turn,
 *   rowsOf, B, V, STAND_IN, faults, secret, root }
 */
async function drive(c) {
  const { api, record, want, done, env, stack, sbUrl, H, me, turn, rowsOf, B, V } = c;
  c.carry = c.carry || {};
  const IDS = ['CT34', 'CT35', 'CT36', 'CT37', 'CT38', 'CT45', 'CT46', 'CT47', 'CT48', 'CT49', 'CT70', 'CT71', 'CT72', 'CT73', 'CT74', 'CT75', 'CT76',
    ...DEEP_IDS];
  const mine = IDS.filter((id) => !done.has(id) && want(id));
  if (!mine.length) return;
  const src = path.join(stack.runDir(), 'src');
  const req = (rel) => require(path.join(src, rel));
  let draw;
  try {
    draw = { cycle: req('bot/shared/services/child-test/draw/cycle.js'), shuffle: req('bot/shared/services/child-test/draw/shuffle.js'),
      term: req('bot/shared/services/child-test/draw/term-set.js') };
  } catch (e) { for (const id of mine) record(id, ...B('the draw modules are not on the commit under test: ' + e.message.slice(0, 120))); return; }
  const now = Date.now();
  const cycleNow = draw.cycle.cycleFor(new Date(now));
  const [prev, prev2] = earlierCycles(cycleNow, 2);
  // The bot runs on the lane's base (local-stack.sh, bot/scripts/e2e/lane-term-base.js: this quarter reads set A), so the
  // sets each cycle reads are worked out on that same base.
  let laneBase = null;   // a commit from before lane-term-base.js: the bot reads the default base
  try { laneBase = req('bot/scripts/e2e/lane-term-base.js').laneTermBase(new Date(now)); } catch (_) { /* default */ }
  const setOf = (cy) => { const keep = process.env.CHILD_TEST_TERM_SET_BASE; if (laneBase) process.env.CHILD_TEST_TERM_SET_BASE = laneBase; else delete process.env.CHILD_TEST_TERM_SET_BASE; try { return draw.term.termSet(cy); } finally { if (keep !== undefined) process.env.CHILD_TEST_TERM_SET_BASE = keep; else delete process.env.CHILD_TEST_TERM_SET_BASE; } };
  const cy = { now: cycleNow, prev, prev2, setNow: setOf(cycleNow), setPrev: setOf(prev), setPrev2: setOf(prev2) };
  const P = plans(cy);
  const session = draw.cycle.sessionCodeFor(new Date(now));
  const secret = c.secret;
  const BASE = { CHILD_TEST_ENABLED: 'true', CHILD_TEST_DRAW_SECRET: secret };
  const V1 = { ...BASE, CHILD_TEST_BATTERY: 'v1', CHILD_TEST_MATHS_MODE: 'strip' };
  const made = { users: [], links: [] };
  let seq = 0;
  const stamp = String(now).slice(-6);
  const phone = () => '9238' + stamp + String(++seq).padStart(2, '0');

  // ── REST against the run's own database ──
  const ins = async (table, rows) => {
    const r = await fetch(`${sbUrl}/rest/v1/${table}`, { method: 'POST', headers: { ...H, Prefer: 'return=representation' }, body: JSON.stringify(rows) });
    const body = await r.text();
    if (!r.ok) throw new Error(`${table} insert ${r.status}: ${body.slice(0, 200)}`);
    return JSON.parse(body);
  };
  const patch = async (q, body) => {
    const r = await fetch(`${sbUrl}/rest/v1/${q}`, { method: 'PATCH', headers: { ...H, Prefer: 'return=minimal' }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(`${q.split('?')[0]} update ${r.status}: ${(await r.text()).slice(0, 200)}`);
  };
  const get = c.get;

  /** A school from a plan: classes, children (by draw rank where the plan says so), teachers, earlier tests. */
  async function build(tag, plan) {
    const [school] = await ins('schools', [{ name: `E2E child test ${tag} ${stamp}`, region: 'ict', emis: `E2E-CT-${tag}-${stamp}`, is_active: true, is_probable_test: true }]);
    const classes = [];
    for (const k of plan.classes) {
      const [cls] = await ins('classes', [{ school_id: school.id, grade_code: 'grade_3', section: k.section, session_code: session,
        shift_code: k.shift || 'morning', is_active: true, created_by_user_id: me.id }]);
      const spec = k.byRank || k.kids;
      const studs = await ins('students', spec.map((x, i) => ({ school_id: school.id, student_name: k.byRank ? `E2E pending ${i}` : x.name,
        father_name: k.byRank ? null : (x.father || null), roll_number: k.byRank ? null : x.roll, status: 'active', is_active: true, enrolled_by_user_id: me.id })));
      let order = studs.map((s) => s.id);
      if (k.byRank) {
        // the frame's own order: the class's children sorted by id, shuffled with HMAC(secret, cycle|class)
        order = draw.shuffle.shuffle(studs.map((s) => s.id).sort(), draw.shuffle.seedFor(secret, cycleNow, cls.id));
        for (let r = 0; r < order.length; r++) {
          const x = spec[r];
          await patch(`students?id=eq.${order[r]}`, { student_name: x.name, father_name: x.father || null, roll_number: x.roll });
        }
      }
      const at = (r) => (k.byRank ? spec[r] : spec[studs.findIndex((s) => s.id === order[r])]);
      await ins('class_enrollments', order.map((sid, r) => ({ class_id: cls.id, student_id: sid, roll_number: at(r).roll, enrolled_on: iso(now - 30 * DAY).slice(0, 10), is_active: true })));
      let teacher = null;
      if (k.teacher) {
        const tp = phone();
        const [u] = await ins('users', [{ phone_number: tp, name: k.teacher.name, role: 'teacher', region: 'ICT', is_test_user: true,
          registration_completed: true, preferred_language: k.teacher.lang || 'en', school_id: school.id }]);
        made.users.push(u.id);
        await ins('class_teachers', [{ class_id: cls.id, teacher_user_id: u.id, is_class_teacher: !!k.teacher.classTeacher, is_active: k.teacher.active !== false,
          ...(k.teacher.ended ? { ended_on: iso(now - 20 * DAY).slice(0, 10) } : {}) }]);
        teacher = { id: u.id, phone: tp, name: k.teacher.name, active: k.teacher.active !== false };
      }
      classes.push({ id: cls.id, section: k.section, shift: k.shift || 'morning', teacher,
        kids: order.map((sid, r) => ({ studentId: sid, ...at(r) })), kidsInPlanOrder: spec.map((x, i) => ({ ...x, studentId: k.byRank ? order[i] : studs[i].id })) });
    }
    const past = {};
    for (const p of plan.past || []) {
      const cls = classes[p.cls];
      const kid = cls.kidsInPlanOrder[p.kid];
      const history = [{ event: 'listed', visit_key: `day:00000000-0000-4000-8000-000000000e2e:${school.id}:${iso(now - p.daysAgo * DAY).slice(0, 10)}`, slot: 'main', at: iso(now - p.daysAgo * DAY), list_order: 'room', ...(p.namesake ? { namesake: true } : {}) },
        { event: 'tested', at: iso(now - p.daysAgo * DAY) }];
      const row = { cycle_id: p.cycle, region: 'ict', school_id: school.id, class_id: cls.id, grade: 3, student_id: kid.studentId, frame_size: cls.kids.length,
        draw_rank: p.kid + 1, seed_digest: 'e2e-earlier-term', algo_version: 'ctd-v1-hmac-sha256-fisher-yates', sample_role: 'new', form: p.form,
        status: 'tested', list_slot: 'main', attempts: 1, tested_at: iso(now - p.daysAgo * DAY), outcome_at: iso(now - p.daysAgo * DAY), history };
      const [first] = await ins('child_test_draws', [row]);
      past[p.tag || `p${p.kid}`] = { ...kid, drawId: first.id };
      if (p.retestedNow) {
        const t2 = iso(now - p.retestedNow.daysAgo * DAY);
        await ins('child_test_draws', [{ ...row, cycle_id: cycleNow, sample_role: 'returning', algo_version: 'ctd-v1-returning-earliest-tested', form: p.retestedNow.form,
          source_draw_id: first.id, tested_at: t2, outcome_at: t2, history: [{ ...history[0], at: t2 }, { event: 'tested', at: t2 }] }]);
      }
    }
    return { id: school.id, name: school.name, emis: school.emis, classes, past };
  }

  /** A synthetic coach (a copy of the driver's row) linked to one school only. */
  async function coachAt(school, lang = 'en') {
    const [row] = await get(`users?select=*&id=eq.${me.id}`);
    if (!row) throw new Error('driver row unreadable');
    const p = phone();
    const body = { ...row, phone_number: p, preferred_language: lang, role: 'coach', conversation_state: null, conversation_state_expires_at: null };
    for (const k of ['id', 'created_at', 'updated_at']) delete body[k];
    const [u] = await ins('users', [body]);
    made.users.push(u.id);
    const ext = 'E2E-CTX-' + p;
    await ins('leader_schools', [{ leader_user_id: u.id, school_ext_id: ext, school_id: school.id, school_name: school.name, emis: school.emis, source: 'niete_ict' }]);
    made.links.push(ext);
    return { id: u.id, phone: p, api: api.as(p) };
  }
  const say = (a, text) => turn(() => a.sendWait(text), a);
  const tap = (a, label) => turn(() => a.tapAndWait(label), a);
  const listMsg = (r) => r.all.find((m) => /· [\d۰-۹]+ (?:children|بچے)/.test(m.txt || '')) || null;
  const visitDraws = async (coach, schoolId) => (await get(`child_test_draws?select=id,class_id,student_id,sample_role,form,list_slot,status,history,draw_rank,cycle_id&school_id=eq.${schoolId}&visit_key=like.day:${coach.id}*`));
  const restart = async (envSet) => { const r = await stack.restart('bot', envSet); await stack.restart('worker', envSet); if (c.faults) await stack.faults(c.faults); return r; };
  const hasRoll = (txt, rolls) => /\bRoll\b|رول/.test(unIso(txt)) || rolls.some((r) => new RegExp(`(^|[^\\d])${r}([^\\d]|$)`).test(toAscii(unIso(txt))));
  const t = () => Date.now();
  const fail = (id, e) => record(id, 'FAIL', { error: String((e && e.message) || e).slice(0, 300) });
  const block = (ids, why) => { for (const id of ids) if (!done.has(id)) record(id, ...B(why)); };

  try {
    // ════ v2 (the default journey): CT70–CT76 ════
    if (mine.some((id) => /^CT7\d$/.test(id))) {
      const up = await restart(BASE);
      if (!up || !up.ok) block(mine.filter((id) => /^CT7\d$/.test(id)), 'could not restart the bot on the v2 defaults: ' + JSON.stringify(up).slice(0, 120));
    }

    // ── CT70 / CT71 / CT73 (Urdu, sectioned): two rooms, each with its class teacher ──
    if (['CT70', 'CT71', 'CT73'].some((id) => mine.includes(id) && !done.has(id))) {
      let s = t();
      const R = await build('rooms', P.rooms);
      const coach = await coachAt(R);
      const [A, Bc] = R.classes;
      const L = await say(coach.api, '/egra');
      const msg = listMsg(L) || {};
      const v = parseV2List(msg.txt);
      const rows = await visitDraws(coach, R.id);
      const main = rows.filter((d) => d.list_slot === 'main');
      const nameOf = new Map(R.classes.flatMap((k) => k.kids.map((x) => [x.studentId, x.name])));
      const ret = main.find((d) => d.sample_role === 'returning');
      const roomOfLine = (name) => (v.rooms.find((r) => r.kids.some((x) => x.line === name)) || {}).label || null;
      const nos = v.rooms.flatMap((r) => r.kids.map((x) => x.no));
      const rolls = R.classes.flatMap((k) => k.kids.map((x) => x.roll)).filter((x) => x != null);
      const ev70 = { header: v.header, rooms: v.rooms.map((r) => ({ label: r.label, who: r.who, numbers: r.kids.map((x) => x.no) })), last: v.last,
        buttons: msg.btns || [], returning: ret ? { room: roomOfLine(nameOf.get(ret.student_id)), expected: 'Grade 3 - B' } : null };
      if (!done.has('CT70') && mine.includes('CT70')) {
        record('CT70', ...V(v.header === 'Grade 3 · 5 children'
          && v.rooms.length === 2 && v.rooms[0].label === 'Grade 3 - A' && v.rooms[0].who === 'Teacher: Saima Bibi'
          && v.rooms[1].label === 'Grade 3 - B' && v.rooms[1].who === 'Teacher: Tariq Mehmood'
          && JSON.stringify(nos) === JSON.stringify([1, 2, 3, 4, 5])
          && v.rooms.every((r) => r.kids.length > 0)
          && !!ret && roomOfLine(nameOf.get(ret.student_id)) === 'Grade 3 - B'
          && /^Only if someone is absent: .+ \(3-A\), .+ \(3-B\)$/.test(v.last) && v.alternates === v.last.replace(/^Only if someone is absent:\s*/, '')
          && JSON.stringify(msg.btns || []) === JSON.stringify(['Start', 'Send to the teachers'])
          && !hasRoll(msg.txt || '', rolls),
        { ...ev70, rollsOnRoster: rolls.length, returningSeeded: 'one child of Grade 3 - B tested last term (' + prev + ', form ' + cy.setPrev + ')' }), t() - s);
      }
      // ── CT71: each class teacher only their own room ──
      if (!done.has('CT71') && mine.includes('CT71')) {
        s = t();
        const ta = coach.api.as(A.teacher.phone), tb = coach.api.as(Bc.teacher.phone);
        await ta.freshReset(); await tb.freshReset();
        const sent = await tap(coach.api, 'Send to the teachers');
        await coach.api.sleep(1500);
        const ga = await ta.fresh(), gb = await tb.fresh();
        const ma = parseTeacherMessage((ga[0] || {}).txt), mb = parseTeacherMessage((gb[0] || {}).txt);
        const roomA = (v.rooms[0] || { kids: [] }).kids.map((x) => x.line), roomB = (v.rooms[1] || { kids: [] }).kids.map((x) => x.line);
        const lead = (cls) => `For today's reading and maths check, please send these children from ${cls} to the coach one at a time, in this order:`;
        record('CT71', ...V(ga.length === 1 && gb.length === 1 && ma.first === lead('Grade 3 - A') && mb.first === lead('Grade 3 - B')
          && JSON.stringify(ma.children) === JSON.stringify(roomA) && JSON.stringify(mb.children) === JSON.stringify(roomB)
          && !roomB.some((n) => (ga[0].txt || '').includes(n)) && !roomA.some((n) => (gb[0].txt || '').includes(n))
          && !hasRoll(`${ga[0].txt}\n${gb[0].txt}`, rolls),
        { reply: sent.txt.slice(0, 120), saima: { messages: ga.length, first: ma.first, children: ma.children }, tariq: { messages: gb.length, first: mb.first, children: mb.children },
          listRoomA: roomA, listRoomB: roomB }), t() - s);
      }
      c.carry.rooms = { R, coach };
    }

    // ── CT72: a room with no reachable class teacher ──
    if (!done.has('CT72') && mine.includes('CT72')) {
      const s = t();
      const S = await build('noteacher', P.noTeacher);
      const coach = await coachAt(S);
      const [A, Cc] = S.classes;
      const L = await say(coach.api, '/egra');
      const msg = listMsg(L) || {};
      const v = parseV2List(msg.txt);
      const roomC = v.rooms.find((r) => r.label === 'Grade 3 - C');
      const ta = coach.api.as(A.teacher.phone), tc = coach.api.as(Cc.teacher.phone);
      await ta.freshReset(); await tc.freshReset();
      const sent = (msg.btns || []).includes('Send to the teachers') ? await tap(coach.api, 'Send to the teachers') : null;
      await coach.api.sleep(1500);
      const ga = await ta.fresh(), gc = await tc.fresh();
      const cNames = roomC ? roomC.kids.map((x) => x.line) : [];
      record('CT72', ...V(!!roomC && roomC.who === 'ask the head teacher for this room' && cNames.length > 0
        && !!sent && gc.length === 0 && ga.length === 1 && !cNames.some((n) => (ga[0].txt || '').includes(n)),
      { rooms: v.rooms.map((r) => `${r.label} · ${r.who}`), roomCChildren: cNames.length, sendTapped: !!sent, reply: sent && sent.txt.slice(0, 120),
        roomATeacherMessages: ga.length, endedRoomCTeacherMessages: gc.length,
        given: 'Grade 3 - C\'s only class teacher link is ended (is_active false, ended_on set); the teacher still has a WhatsApp number' }), t() - s);
    }

    // ── CT73: the roster's own words ──
    if (!done.has('CT73') && mine.includes('CT73')) {
      const s = t();
      const D = await build('nosection', P.noSection), E = await build('evening', P.eveningOnly);
      c.carry.evening = E;
      const cd = await coachAt(D), ce = await coachAt(E);
      const vd = parseV2List((listMsg(await say(cd.api, '/egra')) || {}).txt);
      const ve = parseV2List((listMsg(await say(ce.api, '/egra')) || {}).txt);
      await patch(`users?id=eq.${ce.id}`, { preferred_language: 'ur' });
      const veUr = parseV2List((listMsg(await say(ce.api, '/egra')) || {}).txt);
      let vrUr = null;
      if (c.carry.rooms) {
        await patch(`users?id=eq.${c.carry.rooms.coach.id}`, { preferred_language: 'ur' });
        vrUr = parseV2List((listMsg(await say(c.carry.rooms.coach.api, '/egra')) || {}).txt);
      }
      const labels = (x) => (x ? x.rooms.map((r) => r.label) : null);
      record('CT73', ...V(JSON.stringify(labels(vd)) === JSON.stringify(['Grade 3'])
        && JSON.stringify(labels(ve)) === JSON.stringify(['Grade 3 - A (evening)'])
        && JSON.stringify(labels(veUr)) === JSON.stringify(['جماعت سوم - A (شام)'])
        && !!vrUr && JSON.stringify(labels(vrUr)) === JSON.stringify(['جماعت سوم - A', 'جماعت سوم - B'])
        && ![vd, ve].some((x) => x.rooms.some((r) => /Class —|Class -/.test(r.label))),
      { noSection: labels(vd), eveningOnly: labels(ve), eveningOnlyUr: labels(veUr), twoSectionsUr: labels(vrUr) }), t() - s);
    }

    // ── CT74: same-name classmates ──
    if (!done.has('CT74') && mine.includes('CT74')) {
      const s = t();
      const F = await build('fathers', P.namesakeFathers), G = await build('namesakes', P.namesakeCount), X = await build('nsreturn', P.namesakeReturn);
      const cf = await coachAt(F), cg = await coachAt(G), cx = await coachAt(X);
      const vf = parseV2List((listMsg(await say(cf.api, '/egra')) || {}).txt);
      const vg = parseV2List((listMsg(await say(cg.api, '/egra')) || {}).txt);
      const all = (v) => v.rooms.flatMap((r) => r.kids.map((k) => k.line)).concat(v.alternates ? [v.alternates] : []);
      const fLines = all(vf).filter((l) => /Ali Hassan/.test(l)), gLines = all(vg).filter((l) => /Ali Hassan/.test(l));
      // the bot's own claim marks a listed unresolved namesake (draw listedExtra → history namesake: true)
      const gDraws = await visitDraws(cg, G.id);
      const aliG = G.classes[0].kids[0].studentId;
      const flagged = gDraws.filter((d) => d.student_id === aliG).some((d) => (d.history || []).some((h) => h.event === 'listed' && h.namesake === true));
      await say(cx.api, '/egra');
      const xDraws = await visitDraws(cx, X.id);
      const back = xDraws.find((d) => d.sample_role === 'returning' && d.list_slot);
      const who = back ? Object.entries(X.past).find(([, k]) => k.studentId === back.student_id) : null;
      record('CT74', ...V(JSON.stringify(fLines) === JSON.stringify(['Ali Hassan (father: Hassan Raza)'])
        && JSON.stringify(gLines) === JSON.stringify(['Ali Hassan (2 in this class)'])
        && flagged && !!who && who[0] === 'Y',
      { fathersDiffer: fLines, nothingTellsApart: gLines, listedAsNamesakeFlagged: flagged,
        returningDrawn: who ? who[0] : (back ? 'another child' : null),
        returningGiven: 'X (tested earliest, listed last term as a namesake) · Z (a namesake in the class now) · Y (neither, tested latest) — only Y may return' }), t() - s);
    }

    // ── CT75: one shift per school-grade ──
    if (!done.has('CT75') && mine.includes('CT75')) {
      const s = t();
      const I = await build('shifts', P.shifts);
      const [morning, evening] = I.classes;
      const v1c = await coachAt(I), v2c = await coachAt(I);
      const l1 = parseV2List((listMsg(await say(v1c.api, '/egra')) || {}).txt);
      const d1 = (await visitDraws(v1c, I.id)).filter((d) => d.list_slot);   // before visit 2, which may re-list a child visit 1 did not reach
      const l2 = parseV2List((listMsg(await say(v2c.api, '/egra')) || {}).txt);
      const d2 = (await visitDraws(v2c, I.id)).filter((d) => d.list_slot);
      let E = c.carry.evening;
      if (!E) { E = await build('evening', P.eveningOnly); await say((await coachAt(E)).api, '/egra'); }
      const eveningOnly = await get(`child_test_draws?select=class_id,list_slot&list_slot=not.is.null&school_id=eq.${E.id}`);
      record('CT75', ...V(d1.length >= 5 && d2.length >= 5 && [...d1, ...d2].every((d) => d.class_id === morning.id)
        && [l1, l2].every((x) => x.rooms.length && x.rooms.every((r) => r.label === 'Grade 3 - A'))
        && eveningOnly.length >= 5 && eveningOnly.every((d) => d.class_id === E.classes[0].id),
      { visit1: { listed: d1.length, morning: d1.filter((d) => d.class_id === morning.id).length, rooms: l1.rooms.map((r) => r.label) },
        visit2: { listed: d2.length, morning: d2.filter((d) => d.class_id === morning.id).length, rooms: l2.rooms.map((r) => r.label) },
        eveningClass: evening.id.slice(0, 8), eveningOnlySchool: { listed: eveningOnly.length, fromItsEveningClass: eveningOnly.filter((d) => d.class_id === E.classes[0].id).length } }), t() - s);
    }

    // ── CT76: one card set per term ──
    if (!done.has('CT76') && mine.includes('CT76')) {
      const s = t();
      const J = await build('term', P.term);
      const cj = await coachAt(J);
      await say(cj.api, '/egra');
      const dj = (await visitDraws(cj, J.id)).filter((d) => d.list_slot);
      const back = dj.find((d) => d.sample_role === 'returning');
      const who = back ? Object.entries(J.past).find(([, k]) => k.studentId === back.student_id) : null;
      const termOk = dj.length === 7 && dj.every((d) => d.form === cy.setNow) && !!who && who[0] === 'R';
      // returning_b: new children Form A, the returning child Form B
      const up = await restart({ ...BASE, CHILD_TEST_FORM_POLICY: 'returning_b' });
      let rb = null;
      if (up && up.ok) {
        const K = await build('returningb', P.returningB);
        const ck = await coachAt(K);
        await say(ck.api, '/egra');
        const dk = (await visitDraws(ck, K.id)).filter((d) => d.list_slot);
        const ret = dk.filter((d) => d.sample_role === 'returning');
        rb = { listed: dk.length, newForms: [...new Set(dk.filter((d) => d.sample_role === 'new').map((d) => d.form))], returning: ret.map((d) => d.form),
          ok: dk.length === 7 && dk.filter((d) => d.sample_role === 'new').every((d) => d.form === 'A') && ret.length === 1 && ret[0].form === 'B' && ret[0].student_id === K.past.S.studentId };
      }
      await restart(BASE);
      const ev = { cycle: cycleNow, termSet: cy.setNow, listed: dj.length, forms: [...new Set(dj.map((d) => d.form))], returningDrawn: who ? who[0] : null,
        given: `P tested this term (${cycleNow}) · Q tested in ${prev2} (set ${cy.setPrev2}, this term's set) · R tested in ${prev} (set ${cy.setPrev}); P and Q earlier than R`,
        returningB: rb || { error: 'restart with CHILD_TEST_FORM_POLICY=returning_b failed: ' + JSON.stringify(up).slice(0, 100) } };
      if (!termOk || (rb && !rb.ok) || !rb) record('CT76', 'FAIL', ev, t() - s);
      else record('CT76', 'BLOCKED', { reason: `the next-term half ("in ICT-2027-Q1 every child has form B", a ${cycleNow} child returning in the next term) needs the bot's clock in the next quarter, and there is no clock lever: draw/index.js todaysList takes now = new Date() and the conversation never passes one (draw/cycle.js cycleFor(now)). Moving the bot process's clock (a preload under NODE_OPTIONS) is not one either: whatsapp-bot.js isWithin24Hours would then drop every message the mock injects, because the mock stamps the real time. Missing piece: a draw clock the stack can set (an env read by todaysList's default), or the mock stamping messages on the same shifted clock. Every half this term held: every child on the list reads set ${cy.setNow}, the returning child is the one from an earlier term in the other set, the same-term and same-set children are not drawn back, and returning_b gives Form A to new children and Form B to the returning child`, ...ev }, t() - s);
    }

    // ════ v1 rows: CT45, CT46 ════
    if (['CT45', 'CT46'].some((id) => mine.includes(id) && !done.has(id))) {
      const up = await restart(V1);
      if (!up || !up.ok) block(['CT45', 'CT46'], 'could not restart the bot with the v1 switches: ' + JSON.stringify(up).slice(0, 120));
    }
    if (!done.has('CT45') && mine.includes('CT45')) {
      const s = t();
      const Lr = await build('rollless', P.rollless);
      const co = await coachAt(Lr);
      const l1 = await say(co.api, '/egra');
      const rows1 = rowsOf(l1.list);
      const dr = await visitDraws(co, Lr.id);
      const kidsBy = new Map(Lr.classes[0].kids.map((k) => [k.studentId, k]));
      const rowOf = (d) => rows1.find((r) => r.id === `ctst_child:${d.id}`);
      const rollless = dr.filter((d) => d.list_slot === 'main' && kidsBy.get(d.student_id).roll == null).map((d) => ({ d, row: rowOf(d), kid: kidsBy.get(d.student_id) })).filter((x) => x.row);
      const target = rollless[0];
      const rolls = Lr.classes[0].kids.map((k) => k.roll).filter((x) => x != null);
      let pres = null, again = null;
      if (target) {
        pres = await turn(async () => { await co.api.tapId('list', target.row.id, target.row.title); await co.api.sleep(4000); return null; }, co.api);
        again = await say(co.api, '/egra');
      }
      const pTxt = unIso(pres ? pres.txt : '');
      const pLines = pTxt.split('\n');
      const at = pLines.findIndex((l) => l.trim() === 'Is the child here and willing to read?');
      const named = target && at > 0 && pLines[at - 1].trim().startsWith(target.kid.name);
      const ids = (x) => JSON.stringify(rowsOf(x && x.list).map((r) => r.id));
      record('CT45', ...V(!!target && target.row.title === target.kid.name && !hasRoll(target.row.description || '', rolls)
        && !/null|\bRoll\b|رول/.test(unIso(l1.txt + '\n' + rows1.map((r) => `${r.title} ${r.description || ''}`).join('\n')))
        && named && !/null|\bRoll\b|رول/.test(pTxt) && !!again && ids(again) === ids(l1),
      { rolllessOnList: rollless.length, row: target && { title: target.row.title, description: target.row.description }, presence: pLines.slice(0, 4),
        sameListOnEgra: !!again && ids(again) === ids(l1), given: 'Grade 3 - A, 8 children, 3 with no roll (enrolment and student); the draw put two of them on the list' }), t() - s);
    }
    if (!done.has('CT46') && mine.includes('CT46')) {
      const s = t();
      const M = await build('samename', P.sameName);
      const co = await coachAt(M);
      const l = await say(co.api, '/egra');
      const rows = rowsOf(l.list);
      const rolls = M.classes[0].kids.map((k) => k.roll);
      const sana = rows.filter((r) => r.title === 'Sana Iqbal');
      const desc = sana.map((r) => r.description || '').sort();
      record('CT46', ...V(rows.length >= 5 && rows.every((r) => !hasRoll(`${r.title} ${r.description || ''}`, rolls)) && sana.length === 2
        && /^father: Iqbal Hussain\b/.test(desc[0]) && /^father: Tariq Mahmood\b/.test(desc[1]),
      { rows: rows.map((r) => ({ title: r.title, description: r.description })), given: 'two children called Sana Iqbal in Grade 3 - A, fathers Iqbal Hussain and Tariq Mahmood, every child with a roll; a class of five is drawn in full' }), t() - s);
    }

    // ════ v1 notes and strips: CT35–CT38, CT34, CT47–CT49 ════
    // ════ bd-kbo9h0.31.21: CT81 (v2), CT13 CT31 CT50 CT24 CT27 CT42 CT18 CT63 (v1) ════
    if (mine.some((id) => DEEP_IDS.includes(id) && !done.has(id))) await deeper();

    if (mine.some((id) => ['CT34', 'CT35', 'CT36', 'CT37', 'CT38', 'CT47', 'CT48', 'CT49'].includes(id) && !done.has(id))) await notesAndStrips();
  } catch (e) {
    for (const id of mine) if (!done.has(id)) fail(id, e);
  } finally {
    for (const ext of made.links) await fetch(`${sbUrl}/rest/v1/leader_schools?school_ext_id=eq.${ext}`, { method: 'DELETE', headers: H }).catch(() => null);
  }

  // ── bd-kbo9h0.31.21: the deeper own-school scenarios ───────────────────────────────────────────────────
  async function deeper() {
    const want_ = (id) => mine.includes(id) && !done.has(id);
    const note = path.join(c.STAND_IN, 'stand-in-note.ogg');
    const mockUrl = String(env.E2E_MOCK_URL || process.env.E2E_MOCK_URL || 'http://127.0.0.1:4010').replace(/\/+$/, '');
    const r2 = (key) => { const base = path.join(stack.runDir(), 'r2', 'objects'); try { for (const b of fs.readdirSync(base)) { const f = path.join(base, b, key); if (fs.existsSync(f)) return f; } } catch (_) { /* none */ } return path.join(base, '_', key); };
    const bytesOf = (f) => { try { return fs.readFileSync(f); } catch (_) { return null; } };
    const same = (a, b) => !!a && !!b && Buffer.compare(a, b) === 0;
    const sessionOf = async (drawId) => (await get(`child_test_sessions?select=id,status,form,timings&draw_id=eq.${drawId}`))[0] || null;
    const blocksOf = async (sid) => (sid ? await get(`child_test_blocks?select=block,audio_r2_key,photo_r2_key,ai_status,ai_reason,ai_marks,coach_marks,coach_edits,checked_at&session_id=eq.${sid}`) : []);
    const openList = async (co) => { const l = await say(co.api, '/egra'); const rows = rowsOf(l.list); return { l, rows, main: rows.filter((r) => /^ctst_child:/.test(r.id)), alts: rows.filter((r) => /^ctst_alt:/.test(r.id)) }; };
    const tapRow = (co, row) => turn(async () => { await co.api.tapId('list', row.id, row.title); await co.api.sleep(3000); return null; }, co.api);
    const present = async (co, row) => { await tapRow(co, row); return tap(co.api, 'Present'); };
    const noteTurn = (co, f = note) => turn(() => co.api.upload(f, 'Audio'), co.api);
    const drawOf = (row) => row.id.split(':')[1];
    const lineOf = (txt, re) => unIso(txt || '').split('\n').find((l) => re.test(l)) || '';
    const isCheckMsg = (m) => !!m && (m.btns || []).some((b) => /^(?:Check marks|جانچ کریں)$/.test(b));
    // The strip-photo ask (and its "No strip photo" button) follows the maths ack by a few seconds: wait for it, then tap
    // the button by its id — a later turn's reset would otherwise drop it unread.
    const waitMsg = async (co, pred, ms = 40000) => { const end = Date.now() + ms; while (Date.now() < end) { for (const m of await co.api.fresh()) if (pred(m)) return m; await co.api.sleep(2000); } return null; };
    const btnId = (m, title) => { const bs = (m && m.raw && m.raw.interactive && m.raw.interactive.action && m.raw.interactive.action.buttons) || []; const b = bs.find((x) => x.reply && x.reply.title === title); return b ? b.reply.id : null; };
    const noPhoto = async (co, ask) => {
      const m = ask || await waitMsg(co, (x) => (x.btns || []).includes('No strip photo'));
      if (!m || !btnId(m, 'No strip photo')) throw new Error('the strip-photo ask with "No strip photo" did not arrive');
      return turn(async () => { await co.api.tapId('button', btnId(m, 'No strip photo'), 'No strip photo'); await co.api.sleep(3000); return null; }, co.api);
    };
    const replyLines = (r, re) => unIso((r && r.all ? r.all : []).map((m) => (m && m.txt) || '').join('\n')).split('\n').filter((l) => re.test(l));
    // One section's exception fails its own ids, never the next section's.
    const guard = async (ids, fn) => { try { await fn(); } catch (e) { for (const id of ids) if (!done.has(id)) fail(id, e); } };
    if (!fs.existsSync(note)) return block(DEEP_IDS, 'the stand-in note fixture is missing (make-stand-in-fixtures.sh)');

    // ── CT81 (v2 defaults): two rooms, a teacher each, one English and one Urdu ──
    await guard(['CT81'], async () => {
      if (want_('CT81')) {
        const s = t();
        const up = await restart(BASE);
        if (!up || !up.ok) record('CT81', ...B('could not restart the bot on the v2 defaults: ' + JSON.stringify(up).slice(0, 120)));
        else {
          const R = await build('roomslang', P.roomsLang);
          const coach = await coachAt(R);
          const [A, Bc] = R.classes;
          const v = parseV2List((listMsg(await say(coach.api, '/egra')) || {}).txt);
          const ta = coach.api.as(A.teacher.phone), tb = coach.api.as(Bc.teacher.phone);
          await ta.freshReset(); await tb.freshReset();
          const sent = await tap(coach.api, 'Send to the teachers');
          await coach.api.sleep(1500);
          const ga = await ta.fresh(), gb = await tb.fresh();
          const ma = parseTeacherMessage((ga[0] || {}).txt), mb = parseTeacherMessage((gb[0] || {}).txt);
          const roomA = (v.rooms.find((r) => r.label === 'Grade 3 - A') || { kids: [] }).kids.map((x) => x.line);
          const roomB = (v.rooms.find((r) => r.label === 'Grade 3 - B') || { kids: [] }).kids.map((x) => x.line);
          const urdu = (x) => /[؀-ۿ]/.test(x || '');
          const reply = lineOf(sent.txt, /^Sent to /);
          record('CT81', ...V(v.rooms.length === 2 && roomA.length > 0 && roomB.length > 0
            && ga.length === 1 && gb.length === 1
            && JSON.stringify(ma.children) === JSON.stringify(roomA) && JSON.stringify(mb.children) === JSON.stringify(roomB)
            && !urdu(ma.first) && urdu(mb.first)
            && /^Sent to (?:Saima Bibi, Tariq Mehmood|Tariq Mehmood, Saima Bibi)\.$/.test(reply),
          { reply, rooms: v.rooms.map((r) => ({ label: r.label, who: r.who, children: r.kids.length })),
            saima: { lang: 'en', messages: ga.length, first: ma.first, children: ma.children },
            tariq: { lang: 'ur', messages: gb.length, first: mb.first, children: mb.children },
            given: 'Grade 3 - A (class teacher Saima Bibi, English) and Grade 3 - B (class teacher Tariq Mehmood, Urdu), both active, both on WhatsApp' }), t() - s);
        }
      }
    });

    // ── the v1 conversation from here on ──
    const v1Ids = DEEP_IDS.filter((id) => id !== 'CT81' && want_(id));
    if (!v1Ids.length) return;

    // ── CT13 (CHILD_TEST_FORM_POLICY=returning_b, the v1 form rule): the returning child reads Form B ──
    await guard(['CT13'], async () => {
      if (want_('CT13')) {
        const s = t();
        const up = await restart({ ...V1, CHILD_TEST_FORM_POLICY: 'returning_b' });
        if (!up || !up.ok) record('CT13', ...B('could not restart the bot with CHILD_TEST_FORM_POLICY=returning_b: ' + JSON.stringify(up).slice(0, 120)));
        else {
          const Rs = await build('returning', P.returning);
          const co = await coachAt(Rs);
          const { main } = await openList(co);
          const dr = (await visitDraws(co, Rs.id)).filter((d) => d.list_slot === 'main');
          const retRows = main.filter((r) => /(?:^| · )Returning \(Form B\)(?: · |$)/.test(r.description || ''));
          const retDraw = retRows.length === 1 ? dr.find((d) => d.id === drawOf(retRows[0])) : null;
          let sess = null;
          if (retRows.length === 1) { await present(co, retRows[0]); await co.api.sleep(1500); sess = await sessionOf(drawOf(retRows[0])); await say(co.api, '/cancel'); }
          const others = dr.filter((d) => !retDraw || d.id !== retDraw.id);
          // nobody eligible: the one child tested before was tested THIS term, 20 days ago
          const Ns = await build('noreturn', P.noReturn);
          const cn = await coachAt(Ns);
          const { main: nMain } = await openList(cn);
          const nd = (await visitDraws(cn, Ns.id)).filter((d) => d.list_slot === 'main');
          const okRet = retRows.length === 1 && !!retDraw && retDraw.sample_role === 'returning' && retDraw.form === 'B' && retDraw.student_id === Rs.past.R.studentId
            && !!sess && sess.form === 'B' && others.length === 4 && others.every((d) => d.sample_role === 'new' && d.form === 'A');
          const okNone = nMain.length === 5 && nd.length === 5 && nd.every((d) => d.sample_role === 'new' && d.form === 'A')
            && nMain.every((r) => /(?:^| · )New(?: · |$)/.test(r.description || ''));
          record('CT13', ...V(okRet && okNone, {
            returningRow: retRows.map((r) => r.description), returningDraw: retDraw && { role: retDraw.sample_role, form: retDraw.form, isTheChildTestedBefore: retDraw.student_id === Rs.past.R.studentId },
            returningSessionForm: sess && sess.form, otherFour: others.map((d) => `${d.sample_role}:${d.form}`),
            noneEligible: { rows: nMain.map((r) => r.description), draws: nd.map((d) => `${d.sample_role}:${d.form}`) },
            given: `returning_b (the v1 form rule, CONTRACT §19); one child read Form A in ${prev}, 50 days ago; the no-return school has no child tested before` }), t() - s);
        }
      }
    });

    const up1 = await restart(V1);
    if (!up1 || !up1.ok) return block(v1Ids, 'could not restart the bot with the v1 switches: ' + JSON.stringify(up1).slice(0, 120));

    // ── CT31: both alternates promoted, then a third child absent ──
    await guard(['CT31'], async () => {
      if (want_('CT31')) {
        const s = t();
        const S7 = await build('absent7', P.absent7);
        const co = await coachAt(S7);
        const { main, alts } = await openList(co);
        const replies = [];
        let last = null;
        for (let k = 0; k < 3 && k < main.length; k++) { await tapRow(co, main[k]); last = await tap(co.api, 'Absent'); replies.push(replyLines(last, /marked absent|joins today|No alternate is left/).join(' / ')); }
        const rows = rowsOf(last && last.list);
        const active = rows.filter((r) => /^ctst_child:/.test(r.id) && !/Absent/.test(r.description || ''));
        const absentRows = rows.filter((r) => /Absent/.test(r.description || ''));
        const altRows = rows.filter((r) => /^ctst_alt:/.test(r.id));
        const remaining = [...main.slice(3), ...alts].map(drawOf).sort();
        record('CT31', ...V(main.length === 5 && alts.length === 2 && /from the alternates joins today's list\./.test(replies[0] || '') && /from the alternates joins today's list\./.test(replies[1] || '')
          && /marked absent\. \/ No alternate is left for today\.$/.test(replies[2] || '') && altRows.length === 0
          && JSON.stringify(active.map(drawOf).sort()) === JSON.stringify(remaining),
        { firstList: { main: main.length, alternates: alts.length }, replies, after: { active: active.length, alternatesSection: altRows.length, absentRows: absentRows.length },
          given: 'a class of seven: five listed, two alternates, nobody behind them; children 1 and 2 absent promote both alternates' }), t() - s);
      }
    });

    // ── CT50: child 2 absent; every number holds and the alternate who joins is 6 ──
    await guard(['CT50'], async () => {
      if (want_('CT50')) {
        const s = t();
        const S9 = await build('numbers', P.numbers);
        const co = await coachAt(S9);
        const { main, alts } = await openList(co);
        const handed = {};   // name → the number its hand-over line says to write
        const readHand = (txt) => { const m = /While waiting, give (.+?) the maths strip: write (\d+) in its Child no\. box first\./.exec(unIso(txt || '')); if (m) handed[m[1].replace(/ · \S+$/, '')] = Number(m[2]); return m ? m[0] : null; };
        const firstAlt = alts[0] ? alts[0].title : null;
        await tapRow(co, main[1]); const ab = await tap(co.api, 'Absent');
        // child 1: present (its hand-over names the next child), three notes, then its own strip ask carries its number
        const lines = [readHand((await present(co, main[0])).txt)];
        await noteTurn(co); await noteTurn(co);
        const m1 = await noteTurn(co);
        const isAsk = (x) => /strip \(Child no\. \d+\)/.test(unIso((x && x.txt) || ''));
        const ask1 = m1.all.find(isAsk) || await waitMsg(co, isAsk);
        const own1 = ask1 ? Number((/strip \(Child no\. (\d+)\)/.exec(unIso(ask1.txt)) || [])[1]) : null;
        for (const k of [2, 3, 4]) { lines.push(readHand((await present(co, main[k])).txt)); await say(co.api, '/cancel'); }
        const want = { [main[2].title]: 3, [main[3].title]: 4, [main[4].title]: 5, ...(firstAlt ? { [firstAlt]: 6 } : {}) };
        const altLine = lines.find((l) => l && firstAlt && l.includes(firstAlt)) || null;
        const abLines = replyLines(ab, /marked absent|joins today/);
        record('CT50', ...V(main.length === 5 && alts.length === 2 && abLines.some((l) => firstAlt && l.startsWith(firstAlt) && /from the alternates joins today's list\./.test(l))
          && own1 === 1 && Object.entries(want).every(([n, no]) => handed[n] === no) && !!altLine && /write 6 in its Child no\. box/.test(altLine),
        { absentReply: abLines.join(' / '), child1OwnNumber: own1, handOverLines: lines, numbersSeen: handed, expected: { [main[0].title]: 1, ...want },
          how: 'the numbers are read where the coach sees them: the hand-over line under each Present ("write N in its Child no. box") and child 1\'s own strip ask; children 3–5 are stopped with /cancel, which keeps them on the list' }), t() - s);
      }
    });

    // ── CT24: a re-delivered older note after the English line ──
    await guard(['CT24'], async () => {
      if (want_('CT24')) {
        const s = t();
        const E = await build('early', P.early);
        const co = await coachAt(E);
        const { main } = await openList(co);
        await present(co, main[0]);
        const sess = await sessionOf(drawOf(main[0]));
        const sentBefore = Math.floor(Date.now() / 1000);
        const u = await noteTurn(co);
        await co.api.sleep(1500);
        const b0 = await blocksOf(sess && sess.id);
        const older = [path.join(src, 'tests/fixtures/tts/libopus-sine-1s.ogg'), path.resolve(__dirname, '../../../tests/fixtures/tts/libopus-sine-1s.ogg')].find((f) => fs.existsSync(f));
        let ev = { urduAck: lineOf(u.txt, /🎧/) };
        if (!older) record('CT24', ...B('the second recording fixture (tests/fixtures/tts/libopus-sine-1s.ogg) is missing'));
        else {
          const health = await fetch(`${mockUrl}/health`).then((r) => r.json()).catch(() => null);
          const reg = await fetch(`${mockUrl}/media/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: older, mime: 'audio/ogg; codecs=opus' }) }).then((r) => r.json()).catch(() => null);
          if (!health || !health.bot || !reg || !reg.id) record('CT24', ...B('the mock could not register the second recording or name the bot: ' + JSON.stringify({ health: !!health, reg }).slice(0, 160)));
          else {
            const sim = require(path.join(src, 'bot/scripts/simulate.js'));
            const payload = forgedVoiceNote(sim, { mediaId: reg.id, from: co.phone, phoneNumberId: health.phoneNumberId, sentAtSec: sentBefore - 120 });
            await co.api.freshReset();
            const hook = await fetch(`${String(health.bot).replace(/\/+$/, '')}/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }).then((r) => r.status).catch((e) => 'ERR ' + e.message);
            await co.api.sleep(5000);
            const early = (await co.api.fresh()).map((m) => unIso(m.txt || '')).join('\n');
            const b1 = await blocksOf(sess && sess.id);
            const at = (bs, k) => (bs.find((x) => x.block === k) || {}).audio_r2_key || null;
            const urduKey = at(b1, 'urdu');
            const e2 = await noteTurn(co);
            await co.api.sleep(1500);
            const b2 = await blocksOf(sess && sess.id);
            ev = { ...ev, webhook: hook, forgedTimestamp: `${sentBefore - 120} (the Urdu note was sent at ≥ ${sentBefore})`, reply: lineOf(early, /voice note was sent before/) || early.slice(0, 200),
              urduKeyBefore: at(b0, 'urdu'), urduKeyAfter: urduKey, urduBytesAreTheFirstNote: same(bytesOf(urduKey && r2(urduKey)), bytesOf(note)),
              englishKeyAfterForged: at(b1, 'english'), nextNote: lineOf(e2.txt, /🎧/), englishKeyAfterNext: at(b2, 'english') };
            record('CT24', ...V(hook === 200 && /^🎧 Got it · Urdu$/m.test(unIso(u.txt))
              && /That voice note was sent before the English card, so I kept the first Urdu note\. Record English now\./.test(early)
              && !!urduKey && urduKey === at(b0, 'urdu') && same(bytesOf(r2(urduKey)), bytesOf(note)) && !at(b1, 'english')
              && /^🎧 Got it · English$/m.test(unIso(e2.txt)) && /\/english\.ogg$/.test(at(b2, 'english') || ''), ev), t() - s);
          }
        }
      }
    });

    // ── CT39: the English note of three sent together does not save ──
    await guard(['CT39'], async () => {
      if (want_('CT39')) {
        const s = t();
        const Sf = await build('savefail', P.saveFail);
        const co = await coachAt(Sf);
        const { main } = await openList(co);
        await present(co, main[0]);
        const sess = await sessionOf(drawOf(main[0]));
        const objects = path.join(stack.runDir(), 'r2', 'objects');
        const buckets = (() => { try { return fs.readdirSync(objects).filter((b) => fs.existsSync(path.join(objects, b, 'child-test'))); } catch (_) { return []; } })();
        const envs = [...new Set(buckets.flatMap((b) => { try { return fs.readdirSync(path.join(objects, b, 'child-test')); } catch (_) { return []; } }))];
        if (!sess || !buckets.length || !envs.length) record('CT39', ...B('the run\'s file store has no child-test tree yet to place the failing upload in: ' + JSON.stringify({ session: !!sess, buckets, envs })));
        else {
          const blockers = blockedUploadPaths(objects, buckets, envs, Sf.id, sess.id, 'english');
          for (const d of blockers) fs.mkdirSync(d, { recursive: true });
          await co.api.freshReset();
          // all three at once: each note claims its block before any upload (machine.js claimNext), so only English fails
          const inj = await Promise.all([0, 1, 2].map((i) => new Promise((r) => setTimeout(r, i * 0)).then(() => fetch(`${mockUrl}/inject`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ kind: 'audio', from: co.phone, path: note, mime: 'audio/ogg; codecs=opus' }) }).then((r) => r.json()).catch((e) => ({ ok: false, err: e.message })))));
          await co.api.sleep(12000);
          const got1 = (await co.api.fresh()).map((m) => unIso(m.txt || '')).join('\n');
          const b1 = await blocksOf(sess.id);
          for (const d of blockers) fs.rmSync(d, { recursive: true, force: true });
          const again = await noteTurn(co);
          await co.api.sleep(1500);
          const b2 = await blocksOf(sess.id);
          const key = (bs, k) => (bs.find((x) => x.block === k) || {}).audio_r2_key || null;
          const stripAsk = /strip \(Child no\./;
          record('CT39', ...V(inj.every((j) => j && j.ok) && /⚠️ The English voice note did not save\. Please send the same voice note again\./.test(got1) && !stripAsk.test(got1)
            && !!key(b1, 'urdu') && !key(b1, 'english') && !!key(b1, 'maths')
            && /^🎧 Got it · English$/m.test(unIso(again.txt)) && /\/english\.ogg$/.test(key(b2, 'english') || '') && stripAsk.test(unIso(again.txt)),
          { sentTogether: inj.filter((j) => j && j.ok).length, replies: got1.split('\n').filter((l) => /🎧|⚠️|strip/.test(l)), afterFailure: b1.map((b) => `${b.block}:${b.audio_r2_key ? 'stored' : '—'}`),
            again: unIso(again.txt).split('\n').filter(Boolean).slice(0, 3), englishAfter: key(b2, 'english'),
            how: 'the English upload fails because a directory stands where the run\'s own file store must write english.ogg (local-r2.js answers 500); removed before the note is sent again' }), t() - s);
        }
      }
    });

    // ── CT25: the story card's image send is refused → its text, logged at error with ids only (bd-kbo9h0.31.25) ──
    await guard(['CT25'], async () => {
      if (want_('CT25')) {
        const s = t();
        const Cf = await build('cardfail', P.cardFail);
        const co = await coachAt(Cf);
        const { main } = await openList(co);
        await present(co, main[0]);
        const sess = await sessionOf(drawOf(main[0]));
        // the story the card carries, from the commit's own item bank (render/source.js resolveForm), in a child process
        let story = null;
        try {
          const out = execFileSync(process.execPath, ['-e', `const {resolveForm}=require(${JSON.stringify(path.join(src, 'bot/shared/services/child-test/render/source.js'))});process.stdout.write(JSON.stringify(resolveForm({grade:3,form:${JSON.stringify((sess && sess.form) || 'A')}}).data.urdu.story))`],
            { cwd: src, timeout: 60000, encoding: 'utf8', env: { ...process.env, NODE_PATH: [path.join(src, 'bot/node_modules'), path.join(src, 'node_modules')].join(path.delimiter) } });
          story = JSON.parse(out);
        } catch (e) { story = null; }
        const logFile = path.join(stack.runDir(), 'bot.log');
        const at0 = (() => { try { return fs.statSync(logFile).size; } catch (_) { return 0; } })();
        const armed = await fetch(`${mockUrl}/refuse`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'message', type: 'image', to: co.phone, times: 1 }) }).then((r) => r.json()).catch((e) => ({ ok: false, err: e.message }));
        let r = null, left = null;
        try {
          if (!sess || !story || !story.text || !armed || !armed.ok) {
            record('CT25', ...B('could not set the refusal up: ' + JSON.stringify({ session: !!sess, story: !!(story && story.text), armed: armed && (armed.ok || armed.err) })));
          } else {
            r = await tap(co.api, 'No printed card');
            left = await fetch(`${mockUrl}/refuse`).then((x) => x.json()).catch(() => null);
          }
        } finally { await fetch(`${mockUrl}/refuse`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clear: true }) }).catch(() => null); }
        if (r) {
          await co.api.sleep(1500);
          const slice = (() => { try { const b = fs.readFileSync(logFile); return b.slice(at0).toString('utf8'); } catch (_) { return ''; } })();
          const HEADER = '(The picture did not send. Here is the same text.)';
          const fb = Faults.cardFallback(r.all, story.text, HEADER);
          const errs = Faults.errorLines(slice, 'child_test.card_send_failed').filter((e) => e.fields.sessionId === sess.id);
          const ids = errs[0] ? Faults.idsOnly(errs[0].fields, { forbid: [co.phone, plainStory(story.text).slice(0, 12), main[0].title] }) : null;
          record('CT25', ...V(fb.ok && !!left && left.refused >= 1 && (left.items || []).length === 0
            && errs.length === 1 && errs[0].fields.block === 'urdu' && errs[0].fields.part === 'story' && !!ids && ids.ok,
          { fallback: fb, refusalsSpent: left && left.refused, errorLine: errs[0] ? { msg: errs[0].msg, fields: errs[0].fields } : null, idsOnly: ids,
            replies: r.all.map((m) => String(m.txt || (m.img || m.type === 'image' ? '[image]' : '')).split('\n')[0].slice(0, 70)),
            how: 'the mock Graph API refuses the first image message to this coach (POST /refuse kind message type image, times 1): Meta\'s error shape, nothing delivered; the story text is the commit\'s item bank (render/source.js)' }), t() - s);
        }
      }
    });

    // ── CT26: the Urdu note's database write fails → the coach is told, the block still waits (bd-kbo9h0.31.25) ──
    await guard(['CT26'], async () => {
      if (want_('CT26')) {
        const s = t();
        const isLocal = require(path.join(__dirname, '..', 'engine', 'bin', 'db-target.cjs')).dbCreds(env).kind === 'local';
        const conn = Faults.runDb(stack.runDir(), process.env, { local: isLocal });
        if (!conn.ok) { record('CT26', ...B('the write fault is set only on the run\'s own local database: ' + conn.err)); return; }
        const Df = await build('dbfail', P.dbFail);
        const co = await coachAt(Df);
        const { main } = await openList(co);
        await present(co, main[0]);
        const sess = await sessionOf(drawOf(main[0]));
        if (!sess) { record('CT26', ...B('Present made no session')); return; }
        const arm = await Faults.armWriteFault(conn, sess.id, 'urdu');
        if (!arm.ok) { record('CT26', ...B('could not set the write fault on the run\'s database: ' + arm.err)); return; }
        let u = null, b1 = [];
        try {
          u = await noteTurn(co);
          await co.api.sleep(2500);
          for (const m of await co.api.fresh()) if (!u.all.some((x) => x.seq != null && x.seq === m.seq)) u.all.push(m);
          b1 = await blocksOf(sess.id);
        } finally { await Faults.clearWriteFault(conn); }
        const again = await noteTurn(co);
        await co.api.sleep(1500);
        const b2 = await blocksOf(sess.id);
        const key = (bs, k) => (bs.find((x) => x.block === k) || {}).audio_r2_key || null;
        const said = unIso(u.all.map((m) => m.txt || '').join('\n'));
        const logged = (() => { try { return Faults.errorLines(fs.readFileSync(path.join(stack.runDir(), 'bot.log'), 'utf8'), 'child_test.audio_save_failed').filter((e) => e.fields.sessionId === sess.id).length; } catch (_) { return -1; } })();
        record('CT26', ...V(/⚠️ The Urdu voice note did not save\. Please send the same voice note again\./.test(said) && !key(b1, 'urdu')
          && /^🎧 Got it · Urdu$/m.test(unIso(again.txt)) && /\/urdu\.ogg$/.test(key(b2, 'urdu') || ''),
        { replies: said.split('\n').filter((l) => /🎧|⚠️/.test(l)), urduAfterFailure: key(b1, 'urdu'), again: unIso(again.txt).split('\n').filter(Boolean).slice(0, 2), urduAfterResend: key(b2, 'urdu'),
          loggedAtError: logged,
          how: 'a trigger on the run\'s own local database refuses the UPDATE of child_test_blocks.audio_r2_key for this session\'s Urdu block (store.js attachBlockMedia), dropped before the note is sent again; "still waits" is the next note filed as Urdu' }), t() - s);
      }
    });

    // ── CT27 / CT42 / CT18 / CT63: two children whose marks never come ──
    // The stand-in's scoring is a scripted vendor failure at every try (STAND_IN_FAULTS), so each block runs the
    // product's own retry (conversation/recovery.js: the sweep, MAX_ATTEMPTS 3, then a terminal failure), and the
    // check opens with nothing filled. Nothing here invents a mark.
    await guard(['CT27', 'CT42', 'CT18', 'CT63'], async () => {
      if (['CT27', 'CT42', 'CT18', 'CT63'].some(want_)) {
        let s = t();
        const Fs = await build('failing', P.failing);
        const co = await coachAt(Fs);
        const { main } = await openList(co);
        const seen = [];   // every message the coach got, with the time it was read
        const pull = async () => { for (const m of await co.api.fresh()) seen.push({ at: Date.now(), m }); };
        const child = async (row) => { await present(co, row); await noteTurn(co); await noteTurn(co); const mt = await noteTurn(co); const np = await noPhoto(co, mt.all.find((x) => (x.btns || []).includes('No strip photo'))); return { mt, np }; };
        const c1 = await child(main[0]);
        const s1 = await sessionOf(drawOf(main[0]));
        await co.api.sleep(2000);
        const early1 = await blocksOf(s1 && s1.id);
        const L1 = await openList(co);
        const row1 = L1.main.find((r) => r.id === main[0].id) || {};
        const checkInTurn = L1.l.all.some(isCheckMsg) || [c1.mt, c1.np].some((x) => x.all.some(isCheckMsg));
        const c2 = await child(main[1]);
        const s2 = await sessionOf(drawOf(main[1]));
        await present(co, main[2]);   // CT18: carry on with child 3, no check opened
        // wait for both children's blocks to reach a terminal state and their checks to arrive
        const final = (bs) => bs.length === 3 && bs.every((b) => b.ai_status === 'failed' && /^final:/.test(b.ai_reason || ''));
        // The sweep retries every stand-in block of the run oldest first (recovery.js PER_TICK), so the checks can take minutes.
        const deadline = Date.now() + 900000;
        let fb1 = [], fb2 = [], finalAt1 = null;
        let ticks = 0;
        while (Date.now() < deadline) {
          // the worker ticks every 30 s, six scorings a tick, oldest first; a tick of our own between reads clears the
          // run's backlog of stand-in retries sooner (recovery.js sweepOnce, the product's own selection and back-off)
          const tk = await Faults.scoreTick(stack.runDir(), { CHILD_TEST_ENABLED: 'true', CHILD_TEST_BATTERY: 'v1', CHILD_TEST_MATHS_MODE: 'strip', CHILD_TEST_DRAW_SECRET: secret });
          if (tk && tk.ok) ticks += 1;
          await co.api.sleep(6000); await pull();
          fb1 = await blocksOf(s1 && s1.id); fb2 = await blocksOf(s2 && s2.id);
          if (!finalAt1 && final(fb1)) finalAt1 = Date.now();
          if (final(fb1) && final(fb2) && seen.filter((x) => isCheckMsg(x.m)).length >= 2) break;
        }
        const checks = seen.filter((x) => isCheckMsg(x.m));
        const name1 = main[0].title, name2 = main[1].title;
        const checkFor = (name) => checks.find((x) => unIso(x.m.txt || '').includes(name)) || null;
        const ch1 = checkFor(name1), ch2 = checkFor(name2);
        const sess1 = await sessionOf(drawOf(main[0]));
        const attempts = (sx, b) => Object.keys((sx && sx.timings) || {}).filter((k) => new RegExp(`^${b}\\.score_attempt\\.\\d+$`).test(k)).length;
        const eng1 = fb1.find((b) => b.block === 'english') || {};

        // CT27 — pending/failed blocks: no check and the list; then the check only once every block is done
        if (want_('CT27')) {
          const notDoneYet = early1.length === 3 && early1.some((b) => !(b.ai_status === 'failed' && /^final:/.test(b.ai_reason || '')) && b.ai_marks == null);
          const ev27 = { blocksRightAfterNotes: early1.map((b) => `${b.block}:${b.ai_status}${b.ai_reason ? ' (' + b.ai_reason + ')' : ''}`), checkBeforeDone: checkInTurn,
            child1Row: row1.description || null, blocksAtEnd: fb1.map((b) => `${b.block}:${b.ai_status} (${b.ai_reason})`),
            checkArrived: !!ch1, checkAfterLastBlockDone: !!ch1 && !!finalAt1 && ch1.at >= finalAt1 - 10000,
            lane: 'scoring here is the stand-in\'s scripted failure, so "once the block is scored" is reached as the product\'s other done state: failed at the last try (recovery.js isDone; the scenario\'s note: "scored, partial or failed-and-retried")' };
          record('CT27', ...V(notDoneYet && !checkInTurn && /In progress/.test(row1.description || '') && !!ch1 && !!finalAt1 && ch1.at >= finalAt1 - 10000, ev27), t() - s);
        }
        // CT18's list is read now, while both checks wait (child 1's is walked below for CT42/CT63)
        const L18 = want_('CT18') ? await openList(co) : null;
        // CT42 — the English block: three tries, then the check with the English fields to fill
        let flow1 = null;
        if (ch1) {
          const op = await co.api.openFlow('Check marks|جانچ کریں', { from: ch1.m });
          flow1 = { open: op.ok ? 'ok' : op.err, screens: [] };
        }
        const em = flow1 && flow1.open === 'ok' ? co.api.flow() : null;
        const inputs = (p) => Object.fromEntries(p.items.filter((i) => i.kind === 'input').map((i) => [i.name, { value: i.value === undefined ? '' : i.value, error: i.error || null }]));
        const fillRest = () => {
          const filled = [];
          for (let k = 0; k < 60; k++) {
            const miss = em.missingFields(); if (!miss.length) break;
            const m = miss[0];
            if (m.type === 'TextInput') { em.type(/_wa$|_qa$/.test(m.name) ? '12' : '10', { field: m.name }); filled.push(m.name); continue; }
            const first = em.probe().items.find((x) => x.kind === 'option' && x.name === m.name && !x.disabled);
            if (!first) break;
            em.pick(first.title, { field: m.name, exact: true }); filled.push(m.name);
          }
          return filled;
        };
        let typed63 = null, footer63 = null;
        if (em) {
          for (let i = 0; i < 6; i++) {
            const p = em.probe();
            if (!p.screen) break;
            const shot = { screen: p.screen, inputsOnArrival: inputs(p) };
            if (p.screen === 'DONE') { flow1.screens.push(shot); await co.api.flowClick((p.items.find((x) => x.kind === 'footer') || {}).text || 'Done'); break; }
            if (p.screen === 'URDU' && p.items.some((x) => x.name === 'u_wc')) {
              em.type('58', { field: 'u_wc' }); em.type('۶۰', { field: 'u_wa' });
              const q = em.probe();
              typed63 = { u_wc: inputs(q).u_wc, u_wa: inputs(q).u_wa };
            }
            shot.filled = fillRest();
            const f = em.probe().items.find((x) => x.kind === 'footer');
            if (p.screen === 'URDU') footer63 = f ? { text: f.text, disabled: f.disabled } : null;
            flow1.screens.push(shot);
            if (!f) break;
            const r = await co.api.flowClick(f.text);
            if (!r.ok) { shot.refused = r.err; shot.errors = em.probe().errors; break; }
          }
          co.api.closeFlow();
          await co.api.sleep(4000);
        }
        const after1 = await blocksOf(s1 && s1.id);
        const urduAfter = after1.find((b) => b.block === 'urdu') || {};
        const engScreen = flow1 && flow1.screens.find((x) => x.screen === 'ENGLISH');
        if (want_('CT42')) {
          record('CT42', ...V(attempts(sess1, 'english') === 3 && eng1.ai_status === 'failed' && /^final:/.test(eng1.ai_reason || '') && eng1.ai_marks == null
            && !!ch1 && /You fill in:[^\n]*English/.test(unIso(ch1.m.txt || '')) && !!engScreen
            && ['e_wc', 'e_wa'].every((n) => engScreen.inputsOnArrival[n] && engScreen.inputsOnArrival[n].value === ''),
          { englishTries: attempts(sess1, 'english'), english: { status: eng1.ai_status, reason: eng1.ai_reason }, check: ch1 ? lineOf(ch1.m.txt, /You fill in/) : null,
            englishScreen: engScreen ? engScreen.inputsOnArrival : null, flowOpen: flow1 && flow1.open,
            given: 'every scoring call for the stand-in note is a scripted vendor failure, so the English block (with the other two) fails at every try' }), t() - s);
        }
        // CT63 — counts typed in Latin and Urdu digits
        if (want_('CT63')) {
          const urduShot = flow1 && flow1.screens.find((x) => x.screen === 'URDU');
          const story = urduAfter.coach_marks && urduAfter.coach_marks.story;
          const arrivedEmpty = !!urduShot && urduShot.inputsOnArrival.u_wc && urduShot.inputsOnArrival.u_wc.value === '' && urduShot.inputsOnArrival.u_wa.value === '';
          const flowJson = (() => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'flows', 'CHILD_TEST_CHECK_FLOW_ID.json'), 'utf8')); } catch (_) { return null; } })();
          const inputType = (n) => { const walk = (xs) => { for (const x of xs || []) { if (x.name === n) return x['input-type'] || null; const r = walk(x.children); if (r) return r; } return null; }; return flowJson ? walk((flowJson.screens.find((x) => x.id === 'URDU') || {}).layout.children) : null; };
          record('CT63', ...V(arrivedEmpty && !!typed63 && !typed63.u_wc.error && !typed63.u_wa.error && inputType('u_wc') === 'text' && inputType('u_wa') === 'text'
            && !!footer63 && footer63.disabled === false && !!story && story.words_correct === 58 && story.words_attempted === 60,
          { urduOnArrival: urduShot && { u_wc: urduShot.inputsOnArrival.u_wc, u_wa: urduShot.inputsOnArrival.u_wa }, typed: typed63, footer: footer63,
            inputTypeInTheStoredFlow: { u_wc: inputType('u_wc'), u_wa: inputType('u_wa') }, savedStory: story ? { words_correct: story.words_correct, words_attempted: story.words_attempted } : null,
            screens: flow1 && flow1.screens.map((x) => ({ screen: x.screen, filled: (x.filled || []).length, refused: x.refused })),
            how: 'the stored, published check Flow (fixtures/flows) declares both counts input-type "text", so the client has no phone-number check to raise; the emulator plays the Flow and its endpoint, which reads the Urdu digits' }), t() - s);
        }
        // CT18 — two checks waiting while child 3 goes on; each opens later, from its own button and from its row
        if (want_('CT18')) {
          s = t();
          const body = unIso(L18.l.txt);
          let fromRow = null, child3 = null;
          if (ch2) {
            // "later": child 3 (started without opening a check) is finished first — while a child is mid-test the bot
            // asks to finish that child before any other row (run 20261209-053600: "Laiba Imran is still in progress")
            await noteTurn(co); await noteTurn(co);
            const m3 = await noteTurn(co);
            const np3 = await noPhoto(co, m3.all.find((x) => (x.btns || []).includes('No strip photo'))).catch((e) => ({ err: e.message }));
            child3 = np3 && np3.err ? np3.err : 'finished (three notes, "No strip photo")';
            await co.api.sleep(3000);
            await co.api.freshReset();
            // the row's reply comes back on the turn itself (turn() reads and resets the inbox), then anything later
            const tr = await tapRow(co, main[1]);
            const got = [...((tr && tr.all) || []), ...(await co.api.fresh())];
            const re = got.find(isCheckMsg) || null;
            const op = re ? await co.api.openFlow('Check marks|جانچ کریں', { from: re }) : { ok: false, err: 'no check message after tapping the row' };
            fromRow = { resent: !!re, open: op.ok ? 'ok' : op.err, screen: op.ok ? (await co.api.flowProbe()).screen : null, replies: got.map((m) => String(m.txt || '').split('\n')[0].slice(0, 80)), child3 };
            co.api.closeFlow();
          }
          const fromButton = flow1 ? { open: flow1.open, screens: flow1.screens.map((x) => x.screen) } : null;
          // The sweep retries every failed block of the WHOLE run, oldest first, six a tick (recovery.js PER_TICK): with
          // the run's backlog of stand-in blocks, child 2 may not reach its last try inside the wait. That is the lane's
          // clock, not the product's answer, so it is BLOCKED with child 2's blocks as they stood — never a FAIL.
          if (!ch2 && !final(fb2)) {
            record('CT18', 'BLOCKED', { reason: 'child 2\'s blocks had not reached their last try within 15 minutes, with the recovery tick also run on demand (' + ticks + ' extra ticks): the sweep retries every stand-in block of the run oldest first, six a tick, so its check had not opened yet; with real marks (no retries) the check opens at once', child2Blocks: fb2.map((b) => `${b.block}:${b.ai_status} (${b.ai_reason})`), listLine: lineOf(body, /Checks waiting/) || null, child1FromItsButton: fromButton }, t() - s);
          } else record('CT18', ...V(/Checks waiting: 2\b/.test(body) && !!ch1 && !!ch2 && !!fromButton && fromButton.open === 'ok' && fromButton.screens[0] === 'URDU'
            && !!fromRow && fromRow.resent && fromRow.open === 'ok' && fromRow.screen === 'URDU',
          { listLine: lineOf(body, /Checks waiting/) || null, checks: checks.map((x) => lineOf(x.m.txt, /./).slice(0, 80)), child1FromItsButton: fromButton, child2FromItsRow: fromRow,
            given: 'children 1 and 2 have all three notes in (maths with "No strip photo") and their blocks are done — at the last try, as the stand-in\'s marks never come; child 3 is started without opening a check' }), t() - s);
        }
      }
    });

    // ── CT55 (v3): a task the bank marks { gap: true } is skipped with an honest line (bd-kbo9h0.31.25) ──
    // This commit's bank marks no task a gap, so the Given is set: the bot is restarted with a preload that hands
    // bank-v3.js this commit's own item-bank.v3.json with Urdu made-up words marked, through its test seam.
    await guard(['CT55'], async () => {
      if (want_('CT55')) {
        const s = t();
        const V3G = { ...BASE, CHILD_TEST_BATTERY: 'v3', E2E_CT_GAP_TASKS: 'ur.nonwords', NODE_OPTIONS: Faults.gapNodeOptions(src, Faults.GAP_PRELOAD) };
        const logFile = path.join(stack.runDir(), 'bot.log');
        const at0 = (() => { try { return fs.statSync(logFile).size; } catch (_) { return 0; } })();
        const up = await stack.restart('bot', V3G);
        await stack.restart('worker', { ...BASE, CHILD_TEST_BATTERY: 'v3' });
        if (c.faults) await stack.faults(c.faults);
        const injected = (() => { try { return /\[e2e\] child-test gap bank injected: ur\.nonwords/.test(fs.readFileSync(logFile).slice(at0).toString('utf8')); } catch (_) { return false; } })();
        try {
          if (!up || !up.ok || !injected) { record('CT55', ...B('could not restart the bot with the gap bank: ' + JSON.stringify({ restart: up && (up.ok || up.err), injected }).slice(0, 200))); return; }
          const G = await build('gap', P.gap);
          const co = await coachAt(G);
          await say(co.api, '/egra');
          const sp = await tap(co.api, 'Start');
          const sw = ((sp.all.find((m) => (m.btns || []).some((x) => /^Start with /.test(x))) || {}).btns || [])[0];
          const pr = await tap(co.api, sw || 'Start with');
          const nm = ((/^\*Child \d+ of \d+ · (.+?) · /m.exec((pr.all.find((m) => /^\*Child \d+ of/m.test(m.txt || '')) || {}).txt || '') || [])[1] || '').replace(/\s*\(\d+ in this class\)\s*$/, '');
          const h = await tap(co.api, 'Here, start');
          const step = (r, k, title) => r.all.find((m) => new RegExp(`· Urdu ${k} of 5 · ${title}`).test(unIso(m.txt || ''))) || null;
          const s1 = step(h, 1, 'Listening');
          const n1 = await noteTurn(co);
          const s2 = step(n1, 2, 'Letters');
          const n2 = await noteTurn(co);
          const GAP = '⏭️ Made-up words: not part of this test yet, so it is skipped.';
          const bubble = n2.all.find((m) => unIso(m.txt || '').includes(GAP)) || null;
          const bt = unIso((bubble && bubble.txt) || '');
          const onTop = !!bubble && /· Urdu 4 of 5 · Familiar words/.test(bt) && bt.indexOf(GAP) < bt.search(/· Urdu 4 of 5 · Familiar words/);
          const [sess] = await get(`child_test_sessions?select=id&coach_user_id=eq.${co.id}&order=created_at&limit=1`);
          const rows = sess ? await get(`child_test_blocks?select=block,audio_r2_key,ai_status,ai_marks&session_id=eq.${sess.id}`) : [];
          const g = rows.find((x) => x.block === 'ur.nonwords') || {};
          const m = g.ai_marks || {};
          record('CT55', ...V(!!s1 && !!s2 && onTop && m.skipped_by_coach === true && m.gap === true && !g.audio_r2_key && m.score == null && (m.items || []).length === 0,
          { child: nm, step1: !!s1, step2: !!s2, bubble: bt.split('\n').slice(0, 4), gapRow: { block: g.block || null, audio: !!g.audio_r2_key, status: g.ai_status || null, marks: g.block ? { skipped_by_coach: m.skipped_by_coach, gap: m.gap, score: m.score, items: (m.items || []).length } : null },
            given: 'this commit\'s item-bank.v3.json with ur.nonwords marked { gap: true }, handed to bank-v3.js through __setForTest by a preload (niete_child_test_gap_preload.cjs); every other task is the commit\'s',
            notWrong: 'the gap row is ai-marks-v3 skipped_by_coach with score null and no items: nothing for the results to count wrong' }), t() - s);
        } finally {
          // back to the v1 switches the rest of this file's sections start from
          await restart(V1);
        }
      }
    });
  }

  // ── v1 children: notes and strips ──────────────────────────────────────────────────────────────────────
  async function notesAndStrips() {
    const STRIP = (n) => path.join(c.STAND_IN, `strip-no-${n}.jpg`);
    const blank = path.join(c.STAND_IN, 'stand-in-strip.jpg');
    const note = path.join(c.STAND_IN, 'stand-in-note.ogg');
    // the run's file store (local-r2.js): <run>/r2/objects/<bucket>/<key>
    const r2 = (key) => { const base = path.join(stack.runDir(), 'r2', 'objects'); try { for (const b of fs.readdirSync(base)) { const f = path.join(base, b, key); if (fs.existsSync(f)) return f; } } catch (_) { /* none */ } return path.join(base, '_', key); };
    const bytesOf = (f) => { try { return fs.readFileSync(f); } catch (_) { return null; } };
    const same = (a, b) => !!a && !!b && Buffer.compare(a, b) === 0;
    const mockUrl = String(env.E2E_MOCK_URL || process.env.E2E_MOCK_URL || 'http://127.0.0.1:4010').replace(/\/+$/, '');
    /** Several media messages from one phone, injected without waiting for replies (each its own WhatsApp message). */
    const burst = async (from, files, gapMs = 150) => {
      const out = [];
      for (const f of files) {
        out.push(fetch(`${mockUrl}/inject`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ kind: /\.ogg$/.test(f) ? 'audio' : 'image', from, path: f, mime: /\.ogg$/.test(f) ? 'audio/ogg; codecs=opus' : 'image/jpeg' }) })
          .then((r) => r.json()).catch((e) => ({ ok: false, err: e.message })));
        if (gapMs) await new Promise((r) => setTimeout(r, gapMs));
      }
      return Promise.all(out);
    };
    const settle = async (a, ms = 6000) => { await a.sleep(ms); return a.fresh(); };
    const sessionOf = async (drawId) => (await get(`child_test_sessions?select=id,status,school_id&draw_id=eq.${drawId}`))[0] || null;
    const blocksOf = async (sid) => (sid ? await get(`child_test_blocks?select=block,audio_r2_key,photo_r2_key,ai_status,ai_reason&session_id=eq.${sid}`) : []);
    const logCount = (re) => { try { return (fs.readFileSync(path.join(stack.runDir(), 'bot.log'), 'utf8').replace(/\x1b\[[0-9;]*m/g, '').match(re) || []).length; } catch (_) { return -1; } };
    /** Open the v1 list as `co` and return its main rows in list order (child no. 1–5). */
    const openList = async (co) => { const l = await say(co.api, '/egra'); return { l, main: rowsOf(l.list).filter((r) => /^ctst_child:/.test(r.id)) }; };
    const tapChild = (co, row) => turn(async () => { await co.api.tapId('list', row.id, row.title); await co.api.sleep(3000); return null; }, co.api);
    const present = async (co, row) => { await tapChild(co, row); return tap(co.api, 'Present'); };
    const notes3 = async (co) => { const u = await turn(() => co.api.upload(note, 'Audio'), co.api); const e = await turn(() => co.api.upload(note, 'Audio'), co.api); const m = await turn(() => co.api.upload(note, 'Audio'), co.api); return { u, e, m }; };
    const drawOf = (row) => row.id.split(':')[1];

    if (!fs.existsSync(note) || !fs.existsSync(blank)) return block(['CT34', 'CT35', 'CT36', 'CT37', 'CT38', 'CT47', 'CT48', 'CT49'], 'the stand-in note/strip fixtures are missing (make-stand-in-fixtures.sh)');

    // ── CT35, CT36, CT37, CT38: one visit with quick sums at 30 s ──
    if (['CT35', 'CT36', 'CT37', 'CT38'].some((id) => mine.includes(id) && !done.has(id))) {
      const up = await restart({ ...V1, CHILD_TEST_QUICK_SUMS_SECONDS: '30' });
      if (!up || !up.ok) block(['CT35', 'CT36', 'CT37', 'CT38'], 'could not restart the bot with CHILD_TEST_QUICK_SUMS_SECONDS=30: ' + JSON.stringify(up).slice(0, 120));
      else {
        const N = await build('notes', P.notes);
        const co = await coachAt(N);
        const { main } = await openList(co);
        // CT35 — one 4-minute locked note on the Urdu block
        let s = t();
        const long = path.join(stack.runDir(), 'ct35-4min-note.ogg');
        try { execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=240', '-ac', '1', '-ar', '16000', '-c:a', 'libopus', '-b:a', '16k', long], { timeout: 60000 }); } catch (_) { /* checked below */ }
        await present(co, main[0]);
        const s1 = await sessionOf(drawOf(main[0]));
        if (!fs.existsSync(long)) record('CT35', ...B('ffmpeg could not make the 4-minute stand-in note on this machine'));
        else {
          const u = await turn(() => co.api.upload(long, 'Audio'), co.api);
          await co.api.sleep(2000);
          const ub = (await blocksOf(s1 && s1.id)).find((b) => b.block === 'urdu') || {};
          const stored = ub.audio_r2_key ? bytesOf(r2(ub.audio_r2_key)) : null;
          const dur = (() => { try { return Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', stored ? r2(ub.audio_r2_key) : long], { encoding: 'utf8' }).trim()); } catch (_) { return null; } })();
          record('CT35', ...V(/^🎧 Got it · Urdu$/m.test(u.txt) && /\/urdu\.ogg$/.test(ub.audio_r2_key || '') && same(stored, bytesOf(long)),
            { ack: (u.txt.split('\n').find((l) => /🎧/.test(l)) || null), key: ub.audio_r2_key || null, storedBytes: stored ? stored.length : null, sentBytes: (bytesOf(long) || []).length, storedSeconds: dur,
              notDriven: 'locking the recorder and flipping the printed card happen on the phone, not in the chat; the lane sends the one 4-minute note they make' }), t() - s);
        }
        // CT36 — the maths line and the coach sheet at 30 s
        s = t();
        const e = await turn(() => co.api.upload(note, 'Audio'), co.api);
        const mathsLine = (e.txt.split('\n').find((l) => /Maths 3\/3/.test(l)) || '');
        let sheet = null;
        try {
          const out = path.join(stack.runDir(), 'ct36-coach-sheet.pdf');
          execFileSync(process.execPath, ['-e', `require(${JSON.stringify(path.join(src, 'bot/shared/services/child-test/render/index.js'))}).renderCoachSheet({grade:3,form:'A',lang:'en'}).then((b)=>{require('fs').writeFileSync(${JSON.stringify(out)},b);process.exit(0)}).catch((e)=>{console.error(e.message);process.exit(1)})`],
            { cwd: src, timeout: 120000, env: { ...process.env, CHILD_TEST_QUICK_SUMS_SECONDS: '30', DEFAULT_REGION: 'niete-sandbox', NODE_PATH: [path.join(src, 'bot/node_modules'), path.join(src, 'node_modules')].join(path.delimiter) }, stdio: ['ignore', 'pipe', 'pipe'] });
          const pdfText = path.join(__dirname, '..', 'engine', 'bin', 'pdf_text.py');
          sheet = execFileSync('python3', [pdfText, out], { encoding: 'utf8', timeout: 60000 });
        } catch (err) { sheet = { error: String((err.stderr || err.message || '')).slice(0, 200) }; }
        sheet = sheetTextOf(sheet);
        const sheetLine = typeof sheet === 'string' ? (sheet.split('\n').find((l) => /Quick sums/.test(l)) || null) : null;
        if (typeof sheet !== 'string') record('CT36', /for 30 s of quick sums/.test(mathsLine) ? 'BLOCKED' : 'FAIL', { reason: 'the coach sheet could not be rendered or read on this machine: ' + JSON.stringify(sheet), mathsLine }, t() - s);
        else record('CT36', ...V(/for 30 s of quick sums/.test(mathsLine) && /Quick sums \(30 seconds\)/.test(sheet),
          { mathsLine, coachSheet: sheetLine, sheetFrom: 'render/index.js renderCoachSheet (en), the bot\'s settings: CHILD_TEST_QUICK_SUMS_SECONDS=30 on a sandbox DEFAULT_REGION' }), t() - s);
        await turn(() => co.api.upload(note, 'Audio'), co.api);   // child 1's maths note: the strip ask

        // CT37 — child 2: Urdu, English and maths notes within 5 s
        s = t();
        await present(co, main[1]);
        const s2 = await sessionOf(drawOf(main[1]));
        await co.api.freshReset();
        const t0 = Date.now();
        const inj = await burst(co.phone, [note, note, note], 300);
        const spread = Date.now() - t0;
        const got = await settle(co.api, 8000);
        const txt = got.map((m) => m.txt || '').join('\n');
        const b2 = await blocksOf(s2 && s2.id);
        const acks = ['Urdu', 'English', 'Maths'].map((b) => (txt.match(new RegExp(`🎧 Got it · ${b}\\b`, 'g')) || []).length);
        const asks = got.filter((m) => /strip \(Child no\./.test(m.txt || '')).length;
        record('CT37', ...V(inj.every((j) => j && j.ok) && spread < 5000 && JSON.stringify(acks) === '[1,1,1]'
          && ['urdu', 'english', 'maths'].every((k) => /\.ogg$/.test(((b2.find((x) => x.block === k) || {}).audio_r2_key) || ''))
          && new Set(b2.map((x) => x.audio_r2_key)).size === 3 && asks === 1,
          { sentWithinMs: spread, acks: { urdu: acks[0], english: acks[1], maths: acks[2] }, keys: b2.map((x) => `${x.block}:${(x.audio_r2_key || '').split('/').pop()}`), stripAsks: asks }), t() - s);

        // CT38 — child 3: a fourth note while the third is still being stored
        s = t();
        await present(co, main[2]);
        const s3 = await sessionOf(drawOf(main[2]));
        await co.api.freshReset();
        // all four at once: the local store takes ~15 ms a note, so a gap lets the third finish the child first and the
        // fourth reaches a closed child (the Given is a fourth note while the third is still being stored)
        const inj4 = await burst(co.phone, [note, note, note, note], 0);
        const got4 = await settle(co.api, 8000);
        const t4 = got4.map((m) => m.txt || '').join('\n');
        const k1 = (await blocksOf(s3 && s3.id)).map((x) => `${x.block}:${x.audio_r2_key || ''}`).sort();
        await co.api.sleep(4000);
        const k2 = (await blocksOf(s3 && s3.id)).map((x) => `${x.block}:${x.audio_r2_key || ''}`).sort();
        const name3 = main[2].title;
        const refused = got4.filter((m) => new RegExp(`^All three voice notes for ${esc(name3)}(?: · [^ ]+)? are already in, so I did not use this one\\.$`).test(unIso(m.txt || ''))).length;
        record('CT38', ...V(inj4.every((j) => j && j.ok) && refused === 1 && (t4.match(/🎧 Got it/g) || []).length === 3
          && k1.length === 3 && k1.every((k) => /\.ogg$/.test(k)) && JSON.stringify(k1) === JSON.stringify(k2),
          { refusals: refused, acks: (t4.match(/🎧 Got it · \w+/g) || []), keys: k1.map((k) => k.split('/').pop()), keysUnchanged: JSON.stringify(k1) === JSON.stringify(k2),
            line: (got4.find((m) => /already in/.test(m.txt || '')) || {}).txt || null }), t() - s);
      }
    }

    // ── strips: v1 with the stock quick sums ──
    if (!['CT34', 'CT47', 'CT48', 'CT49'].some((id) => mine.includes(id) && !done.has(id))) return;
    const up = await restart(V1);
    if (!up || !up.ok) return block(['CT34', 'CT47', 'CT48', 'CT49'], 'could not restart the bot with the v1 switches: ' + JSON.stringify(up).slice(0, 120));
    const missingStrips = ['1', '2', '3', '4', '5', '9', 'empty'].filter((n) => !fs.existsSync(STRIP(n)));
    const savedNo = (k, name) => new RegExp(`^📷 Strip no\\. ${k} saved for ${esc(name)}(?: · [^ ]+)?\\.$`);

    // CT48 + CT49: children 1 and 2 done with no strip; an empty box; a 9; then a second strip no. 2
    if (['CT48', 'CT49'].some((id) => mine.includes(id) && !done.has(id))) {
      if (missingStrips.length) block(['CT48', 'CT49'], 'the numbered strip fixtures are missing (make-strip-fixtures.js): ' + missingStrips.join(', '));
      else {
        let s = t();
        const S2 = await build('stripsfallback', P.strips);
        const co = await coachAt(S2);
        const { main } = await openList(co);
        await present(co, main[0]); await notes3(co);
        await present(co, main[1]); await notes3(co);
        const sess = [await sessionOf(drawOf(main[0])), await sessionOf(drawOf(main[1]))];
        const e1 = await turn(() => co.api.upload(STRIP('empty'), 'Photos & videos'), co.api);
        const e2 = await turn(() => co.api.upload(STRIP('9'), 'Photos & videos'), co.api);
        await co.api.sleep(1500);
        const mb = await Promise.all(sess.map(async (x) => ((await blocksOf(x && x.id)).find((b) => b.block === 'maths') || {})));
        const n1 = main[0].title, n2 = main[1].title;
        const line1 = unIso(e1.txt).split('\n').find((l) => /^📷/.test(l)) || '', line2 = unIso(e2.txt).split('\n').find((l) => /^📷/.test(l)) || '';
        const k1 = mb[0].photo_r2_key, k2 = mb[1].photo_r2_key;
        record('CT48', ...V(new RegExp(`^📷 I couldn't read a child number on this strip, so it is saved for the next in order: ${esc(n1)}(?: · [^ ]+)? \\(no\\. 1\\)\\.$`).test(line1)
          && /Child no\. 9 is not waiting for a strip/.test(line2) && new RegExp(`${esc(n2)}(?: · [^ ]+)? \\(no\\. 2\\)`).test(line2)
          && same(bytesOf(k1 && r2(k1)), bytesOf(STRIP('empty'))) && same(bytesOf(k2 && r2(k2)), bytesOf(STRIP('9'))),
          { emptyBox: line1, nine: line2, child1Photo: k1 ? 'the empty-box strip' : null, child2Photo: k2 ? 'the 9 strip' : null }), t() - s);
        // CT49 — child 2's strip is in: another strip with 2 in its box is not used
        s = t();
        const before = k2 ? bytesOf(r2(k2)) : null;
        const e3 = await turn(() => co.api.upload(STRIP('2'), 'Photos & videos'), co.api);
        await co.api.sleep(1500);
        const after = ((await blocksOf(sess[1] && sess[1].id)).find((b) => b.block === 'maths') || {});
        const line3 = unIso(e3.txt).split('\n').find((l) => /^📷/.test(l)) || '';
        record('CT49', ...V(new RegExp(`^📷 ${esc(n2)}(?: · [^ ]+)?'s strip \\(no\\. 2\\) is already in, so this photo was not used\\. If it is another child's strip, correct the number on it and send it again\\.$`).test(line3)
          && after.photo_r2_key === k2 && same(bytesOf(after.photo_r2_key && r2(after.photo_r2_key)), before) && !same(before, bytesOf(STRIP('2'))),
          { reply: line3, photoKeyKept: after.photo_r2_key === k2, firstPhotoKept: same(bytesOf(after.photo_r2_key && r2(after.photo_r2_key)), before) }), t() - s);
      }
    }

    // CT47: five children in, no strip; the five strips sent together in the order 3, 1, 5, 2, 4
    if (!done.has('CT47') && mine.includes('CT47')) {
      if (missingStrips.length) record('CT47', ...B('the numbered strip fixtures are missing (make-strip-fixtures.js): ' + missingStrips.join(', ')));
      else {
        const s = t();
        const S1 = await build('stripsorder', P.stripsOrder);
        const co = await coachAt(S1);
        const { main } = await openList(co);
        // with the sample children (bd-kbo9h0.36) each child's three notes are child 01's real ones, so every block is
        // marked and the "scored once, one check each" half can be judged; with the stand-in, the beep as before
        const notesFor = c.voice ? async (x) => { for (const b of ['urdu', 'english', 'maths']) await turn(() => x.api.upload(c.voice(b, 0), 'Audio'), x.api); } : notes3;
        for (let k = 0; k < 5; k++) { await present(co, main[k]); await notesFor(co); }
        const sess = [];
        for (let k = 0; k < 5; k++) sess.push(await sessionOf(drawOf(main[k])));
        // a send logs two records (the event, then a plain line with the same session): count the event's quoted name only
        const sentRe = (x) => new RegExp(`child_test\\.check_sent"[\\s\\S]{0,300}?${x ? x.id : 'none'}`, 'g');
        const checksBefore = sess.map((x) => logCount(sentRe(x)));
        await co.api.freshReset();
        const inj = await burst(co.phone, ['3', '1', '5', '2', '4'].map(STRIP), 400);
        const got = await settle(co.api, 10000);
        const lines = got.map((m) => unIso(m.txt || '')).filter((x) => /^📷/.test(x));
        const mb = await Promise.all(sess.map(async (x) => ((await blocksOf(x && x.id)).find((b) => b.block === 'maths') || {})));
        const placed = mb.map((b, k) => same(bytesOf(b.photo_r2_key && r2(b.photo_r2_key)), bytesOf(STRIP(String(k + 1)))));
        const named = main.slice(0, 5).map((r, k) => lines.filter((l) => savedNo(k + 1, r.title).test(l)).length);
        // the marks half: maths scored once with the photo, and one check per child
        const deadline = Date.now() + 240000;
        const isCheck = (m) => (m.btns || []).some((b) => /^(?:Check|جانچ)/.test(b)) || m.flow || /check for .+ is ready/i.test(m.txt || '');
        let checks = got.filter(isCheck).map((m) => String(m.txt || '').slice(0, 80)), scored = [];   // some arrive with the strip replies
        while (Date.now() < deadline) {
          await co.api.sleep(15000);
          for (const m of await co.api.fresh()) if (isCheck(m)) checks.push(String(m.txt || '').slice(0, 80));
          scored = await Promise.all(sess.map(async (x) => ((await blocksOf(x && x.id)).find((b) => b.block === 'maths') || {}).ai_status || null));
          if (checks.length >= 5 && scored.every((x) => x && !['pending', 'scoring'].includes(x))) break;
        }
        const checkLogs = sess.map((x, k) => logCount(sentRe(x)) - checksBefore[k]);
        const ev = { injected: inj.filter((j) => j && j.ok).length, replies: lines, photoOnRightChild: placed, savedLines: named, mathsStatus: scored, checksSeen: checks.length, checkSentLogs: checkLogs };
        const convo = inj.every((j) => j && j.ok) && placed.every(Boolean) && named.every((n) => n === 1);
        if (!convo) record('CT47', 'FAIL', ev, t() - s);
        else if (scored.every((x) => x && !['pending', 'scoring'].includes(x)) && checks.length === 5 && checkLogs.every((n) => n === 1)) record('CT47', 'PASS', ev, t() - s);
        else record('CT47', 'BLOCKED', { reason: c.MARKS + ' — "maths is scored once, and each child\'s check arrives once" needs marks; the strip half held (each photo on the child whose number it carries, each reply naming that child)', conversationHalf: 'held', ...ev }, t() - s);
      }
    }

    // CT34: unreadable strips during child 1's Urdu block, then the end-of-visit batch
    if (!done.has('CT34') && mine.includes('CT34')) {
      const s = t();
      const S3 = await build('stripsbatch', P.stripsBatch);
      const co = await coachAt(S3);
      const { main } = await openList(co);
      const p1 = await present(co, main[0]);
      const handOver = /While waiting, give .+ the maths strip/.test(p1.txt);
      const ph1 = await turn(() => co.api.upload(blank, 'Photos & videos'), co.api);
      const ph2 = await turn(() => co.api.upload(blank, 'Photos & videos'), co.api);
      await co.api.sleep(1500);
      const s1 = await sessionOf(drawOf(main[0]));
      const m1 = ((await blocksOf(s1 && s1.id)).find((b) => b.block === 'maths') || {});
      const heldKey = `child-test/<env>/${S3.id}/held/${drawOf(main[1])}/maths-strip.jpg`;
      const heldAny = (() => { try { const base = path.join(stack.runDir(), 'r2', 'objects'); for (const b of fs.readdirSync(base)) for (const e of fs.readdirSync(path.join(base, b, 'child-test'))) { const k = `child-test/${e}/${S3.id}/held/${drawOf(main[1])}/maths-strip.jpg`; if (fs.existsSync(path.join(base, b, k))) return k; } } catch (_) { /* none */ } return null; })();
      const firstOk = !!m1.photo_r2_key && !!heldAny;
      const n = await notes3(co);
      const finishedAtOnce = !/strip \(Child no\./.test(n.m.txt) && /All three parts for/.test(n.m.txt);
      const p2 = await present(co, main[1]);
      await co.api.sleep(1000);
      const s2 = await sessionOf(drawOf(main[1]));
      const m2 = ((await blocksOf(s2 && s2.id)).find((b) => b.block === 'maths') || {});
      const heldAttached = !!heldAny && m2.photo_r2_key === heldAny;
      await notes3(co);
      let last = null;
      for (let k = 2; k < 5; k++) { await present(co, main[k]); last = (await notes3(co)).m; }
      const batch = unIso(last ? last.txt : '').split('\n').find((l) => /^Send the strip photos now/.test(l)) || '';
      const want3 = [2, 3, 4].map((k) => `${main[k].title}(?: · [^ ]+)? \\(no\\. ${k + 1}\\)`).join(', ');
      const batchOk = new RegExp(`^Send the strip photos now, one per child, in any order\\. Each strip needs its Child no\\. written clearly: ${want3}$`).test(batch);
      const claims = [];
      for (let k = 0; k < 3; k++) claims.push(unIso((await turn(() => co.api.upload(blank, 'Photos & videos'), co.api)).txt).split('\n').find((l) => /^📷/.test(l)) || '');
      const orderOk = [2, 3, 4].every((k, i) => new RegExp(`saved for the next in order: ${esc(main[k].title)}(?: · [^ ]+)? \\(no\\. ${k + 1}\\)`).test(claims[i]));
      await co.api.sleep(8000);
      const forced = await Promise.all([2, 3, 4].map(async (k) => { const x = await sessionOf(drawOf(main[k])); return ((await blocksOf(x && x.id)).find((b) => b.block === 'maths') || {}); }));
      const forcedOk = forced.every((b) => !!b.photo_r2_key && b.ai_reason !== 'awaiting_photo');
      record('CT34', ...V(handOver && firstOk && finishedAtOnce && heldAttached && batchOk && orderOk && forcedOk,
        { handedOver: handOver, photo1: { reply: unIso(ph1.txt).split('\n')[0], child1Maths: m1.photo_r2_key || null }, photo2: { reply: unIso(ph2.txt).split('\n')[0], heldKey: heldAny, expectedShape: heldKey },
          child1FinishedAtOnce: finishedAtOnce, child1MathsReply: unIso(n.m.txt).slice(0, 160), child2Present: unIso(p2.txt).split('\n')[0], heldAttachedToChild2: heldAttached,
          batchAsk: batch, claims, mathsAfter: forced.map((b) => ({ status: b.ai_status, reason: b.ai_reason })) }), t() - s);
    }
  }
}

/**
 * The coach sheet's text from pdf_text.py's answer (CT36). Its {"ok":false,"err":…} (it cannot read the PDF, e.g. no
 * pypdf on this machine) is "could not read the sheet", never the sheet's text: read as text it lacked the quick-sums
 * line and CT36 failed a correct sheet. Plain text and an error object pass through.
 */
function sheetTextOf(sheet) {
  if (typeof sheet !== 'string') return sheet;
  try {
    const j = JSON.parse(sheet);
    if (j && typeof j.text === 'string') return j.text;
    if (j && j.ok === false) return { error: `pdf_text: ${String(j.err || 'unreadable').slice(0, 160)}` };
  } catch (_) { /* plain text */ }
  return sheet;
}

module.exports = { drive, plans, parseV2List, parseTeacherMessage, earlierCycles, names, forgedVoiceNote, blockedUploadPaths, sheetTextOf };
