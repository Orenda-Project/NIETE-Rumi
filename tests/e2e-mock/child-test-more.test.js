/**
 * The child-test scenarios driven on their own schools (bd-kbo9h0.31.2, .31.3, .31.10): CT34–CT38, CT45–CT49, CT70–CT76.
 * .claude/qa/shared/child-test-more.cjs builds a small school per scenario on the run's local database and drives /egra
 * on it. A roster that does not match its scenario's Given makes a PASS or FAIL mean nothing, so these pin the rosters
 * (two rooms with their teachers, an ended class teacher, no section, an evening class, namesakes at known draw ranks,
 * roll-less lines, earlier-term tests), the parsers that read the bot's list and teacher messages, the numbered strip
 * fixtures, and the stand-in scripted failure, which must leave the child-number read to its recorded answer.
 *
 * Red-first: fails before the module and the fixtures exist (Cannot find module / missing files).
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const MORE = require(path.join(ROOT, '.claude/qa/shared/child-test-more.cjs'));
const DRIVER_SRC = fs.readFileSync(path.join(ROOT, '.claude/qa/shared/features/child-test.cjs'), 'utf8');
const MEDIA = path.join(ROOT, '.claude/qa/fixtures/whatsapp/niete/media/child-test');

const CY = { now: 'ICT-2026-Q4', prev: 'ICT-2026-Q3', prev2: 'ICT-2026-Q2', setNow: 'A', setPrev: 'B', setPrev2: 'A' };
const P = MORE.plans(CY);
const allKids = (plan) => plan.classes.flatMap((c) => c.byRank || c.kids);

describe('child-test-more: the rosters match their scenarios', () => {
  test('CT70/CT71: Grade 3 - A (Saima Bibi) and - B (Tariq Mehmood), a roll for every child, a returning child in B', () => {
    const [a, b] = P.rooms.classes;
    expect([a.section, a.teacher.name, b.section, b.teacher.name]).toEqual(['A', 'Saima Bibi', 'B', 'Tariq Mehmood']);
    expect(a.teacher.classTeacher && b.teacher.classTeacher).toBe(true);
    expect(allKids(P.rooms).every((k) => Number.isInteger(k.roll))).toBe(true);
    expect(P.rooms.past).toEqual([expect.objectContaining({ cls: 1, cycle: CY.prev, form: CY.setPrev })]);
    expect(P.rooms.past[0].daysAgo).toBeGreaterThanOrEqual(42);
  });

  test('CT72: room C has no ACTIVE class teacher (the only one left, with a number)', () => {
    const c = P.noTeacher.classes.find((x) => x.section === 'C');
    expect(c.teacher).toEqual(expect.objectContaining({ active: false, ended: true }));
    expect(P.noTeacher.classes.find((x) => x.section === 'A').teacher.active).toBe(true);
  });

  test('CT73: one class with no section; an evening-only section A', () => {
    expect(P.noSection.classes).toHaveLength(1);
    expect(P.noSection.classes[0].section).toBeNull();
    expect(P.eveningOnly.classes).toEqual([expect.objectContaining({ section: 'A', shift: 'evening' })]);
  });

  test('CT74: Ali Hassan at draw rank 1 (drawn) and rank 10 (neither main nor alternate); fathers differ, then nothing differs', () => {
    for (const plan of [P.namesakeFathers, P.namesakeCount]) {
      const r = plan.classes[0].byRank;
      expect(r).toHaveLength(10);
      expect(r.map((k, i) => (k.name === 'Ali Hassan' ? i + 1 : null)).filter(Boolean)).toEqual([1, 10]);
    }
    const f = P.namesakeFathers.classes[0].byRank;
    expect(f[0].father).not.toEqual(f[9].father);
    const g = P.namesakeCount.classes[0].byRank;
    expect(g[0].father).toBeNull(); expect(g[9].father).toBeNull();
  });

  test('CT74 (never drawn back): the namesake children were tested EARLIER than the one child who may return', () => {
    const by = Object.fromEntries(P.namesakeReturn.past.map((p) => [p.tag, p]));
    expect(by.X.namesake).toBe(true);
    const kidsX = P.namesakeReturn.classes[0].kids;
    expect(kidsX.filter((k) => k.name === kidsX[by.Z.kid].name)).toHaveLength(2);   // Z has an unresolved twin now
    expect(by.X.daysAgo).toBeGreaterThan(by.Y.daysAgo);
    expect(by.Z.daysAgo).toBeGreaterThan(by.Y.daysAgo);
    expect(by.Y.daysAgo).toBeGreaterThanOrEqual(42);
  });

  test('CT75: a morning and an evening section A in one grade', () => {
    expect(P.shifts.classes.map((c) => `${c.section}:${c.shift || 'morning'}`)).toEqual(['A:morning', 'A:evening']);
  });

  test('CT76: same-term (P) and same-set (Q) children tested earlier than the one who may return (R, the other set)', () => {
    const by = Object.fromEntries(P.term.past.map((p) => [p.tag, p]));
    expect(by.P.retestedNow.form).toBe(CY.setNow);
    expect(by.Q.form).toBe(CY.setNow);
    expect(by.R.form).not.toBe(CY.setNow);
    expect(Math.min(by.P.daysAgo, by.Q.daysAgo)).toBeGreaterThan(by.R.daysAgo);
    expect(P.returningB.past).toHaveLength(1);
  });

  test('CT45: no roll at draw ranks 1 and 3 (both on the list), rolls elsewhere', () => {
    const r = P.rollless.classes[0].byRank;
    expect(r[0].roll).toBeNull(); expect(r[2].roll).toBeNull();
    expect(r.filter((k) => k.roll != null).length).toBeGreaterThan(0);
  });

  test('CT46: a class of five (drawn in full), two Sana Iqbal with different fathers, every child with a roll', () => {
    const k = P.sameName.classes[0].kids;
    expect(k).toHaveLength(5);
    const sana = k.filter((x) => x.name === 'Sana Iqbal');
    expect(sana).toHaveLength(2);
    expect(sana[0].father).not.toEqual(sana[1].father);
    expect(k.every((x) => Number.isInteger(x.roll))).toBe(true);
  });

  test('no accidental namesakes: every other class has distinct names', () => {
    for (const [key, plan] of Object.entries(P)) {
      for (const c of plan.classes) {
        const n = (c.byRank || c.kids).map((k) => k.name.toLowerCase());
        const dup = n.filter((x, i) => n.indexOf(x) !== i);
        const meant = { namesakeFathers: ['ali hassan'], namesakeCount: ['ali hassan'], namesakeReturn: ['zara ahmed'], sameName: ['sana iqbal'] }[key] || [];
        expect([...new Set(dup)].sort()).toEqual(meant);
      }
    }
  });

  test('earlier terms roll back across a year', () => {
    expect(MORE.earlierCycles('ICT-2027-Q1')).toEqual(['ICT-2026-Q4', 'ICT-2026-Q3']);
    expect(MORE.earlierCycles('nonsense')).toEqual([]);
  });
});

describe('child-test-more: reading the bot', () => {
  test('the v2 list (list.js doc example) parses into rooms, numbers and the alternates line', () => {
    const v = MORE.parseV2List(['*Grade 3 · 5 children*', "Today's children, by classroom. Ask each class teacher to send them *one at a time*.", '',
      '*Grade 3 - A* · Teacher: Saima Bibi', '1. Ayesha Khan', '2. Bilal Ahmed (father: Ahmed Raza)', '',
      '*Grade 3 - B* · ask the head teacher for this room', '3. Hamza Ali', '', 'Only if someone is absent: Usman Ghani (3-A), Sana Iqbal (3-B)'].join('\n'));
    expect(v.header).toBe('Grade 3 · 5 children');
    expect(v.rooms.map((r) => [r.label, r.who, r.kids.map((k) => k.no)])).toEqual([
      ['Grade 3 - A', 'Teacher: Saima Bibi', [1, 2]], ['Grade 3 - B', 'ask the head teacher for this room', [3]]]);
    expect(v.rooms[0].kids[1].line).toBe('Bilal Ahmed (father: Ahmed Raza)');
    expect(v.last).toBe('Only if someone is absent: Usman Ghani (3-A), Sana Iqbal (3-B)');
  });

  test('an Urdu list parses with Urdu digits and the isolates dropped', () => {
    const v = MORE.parseV2List('جماعت سوم · ۵ بچے\n\n*جماعت سوم - A (شام)* · ٹیچر: ⁨Saima⁩\n۱. ⁨Ayesha Khan⁩');
    expect(v.rooms).toEqual([{ label: 'جماعت سوم - A (شام)', who: 'ٹیچر: Saima', kids: [{ no: 1, line: 'Ayesha Khan' }] }]);
  });

  test('a class teacher message: its first line and its numbered children', () => {
    const m = MORE.parseTeacherMessage("For today's reading and maths check, please send these children from Grade 3 - A to the coach one at a time, in this order:\n1. Ayesha Khan\n2. Hamza Ali\nWhen one comes back, send the next.");
    expect(m.first).toMatch(/from Grade 3 - A to the coach/);
    expect(m.children).toEqual(['Ayesha Khan', 'Hamza Ali']);
  });
});

describe('child-test-more: fixtures and the stand-in failure', () => {
  test('the numbered strips are committed, distinct JPEGs of the printed strip', () => {
    const files = ['1', '2', '3', '4', '5', '9', 'empty'].map((n) => path.join(MEDIA, `strip-no-${n}.jpg`));
    const bufs = files.map((f) => fs.readFileSync(f));
    for (const b of bufs) expect(b.slice(0, 3).toString('hex')).toBe('ffd8ff');
    expect(new Set(bufs.map((b) => b.toString('base64'))).size).toBe(files.length);
  });

  test('the stand-in scoring failure leaves the child-number read alone and still fails the strip scoring', () => {
    const m = /kind: 'llm', match: '([^']+)'/.exec(DRIVER_SRC);
    expect(m).not.toBeNull();
    const lit = m[1].replace(/\\\\/g, '\\');
    const [, body, flags] = /^\/(.+)\/([a-z]*)$/.exec(lit);
    const re = new RegExp(body, flags);
    const prompts = require(path.join(ROOT, 'bot/shared/services/child-test/scoring/prompts.js'));
    const hay = (prompt) => JSON.stringify({ messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }] });
    expect(re.test(hay(prompts.CHILD_NO()))).toBe(false);
    const strip = prompts.STRIP({ written: [{ id: 'w1', prompt: '34 + 28' }], wordProblem: { id: 'wp', prompt_en: 'Ali had 15 marbles.' }, expectedCode: 'G3-A' });
    expect(re.test(hay(strip))).toBe(true);
  });

  test('every own-school id is a driver scenario, and the driver hands them to the module', () => {
    const ids = ['CT34', 'CT35', 'CT36', 'CT37', 'CT38', 'CT45', 'CT46', 'CT47', 'CT48', 'CT49', 'CT70', 'CT71', 'CT72', 'CT73', 'CT74', 'CT75', 'CT76'];
    const driver = require(path.join(ROOT, '.claude/qa/shared/features/child-test.cjs'));
    const have = new Set(driver.SCENARIOS.map((s) => s[0]));
    for (const id of ids) expect(have.has(id)).toBe(true);
    expect(DRIVER_SRC).toMatch(/child-test-more\.cjs'\)\)\.drive\(/);
  });
});

/**
 * bd-kbo9h0.31.21 — the parked v1 scenarios that also need their own school: the returning child (CT13), no alternate
 * left (CT31), the child number through an absence (CT50), two rooms in two languages (CT81), a re-delivered older
 * note (CT24), and the child whose marks never come (CT27, CT42, CT18, CT63: the stand-in's scripted scoring failure
 * runs to its last try, then the check opens with the fields empty).
 */
describe('child-test-more: the deeper own-school rosters (bd-kbo9h0.31.21)', () => {
  test('CT13: one child tested >= 42 days ago in an earlier term (Form A then); the no-return school has nobody tested before', () => {
    expect(P.returning.past).toHaveLength(1);
    expect(P.returning.past[0]).toEqual(expect.objectContaining({ cycle: CY.prev, form: 'A' }));
    expect(P.returning.past[0].daysAgo).toBeGreaterThanOrEqual(42);
    expect(allKids(P.returning).length).toBeGreaterThanOrEqual(8);
    // a seeded this-term row would become the class's frame (snapshotted at the cycle's first draw): no past at all
    expect(P.noReturn.past || []).toHaveLength(0);
    expect(allKids(P.noReturn).length).toBeGreaterThanOrEqual(8);
  });

  test('CT31: exactly seven children — five listed and two alternates, nobody left to top up', () => {
    expect(allKids(P.absent7)).toHaveLength(7);
  });

  test('CT50: more children than the list (5 + 2 alternates), so the alternate who joins has a number of its own', () => {
    expect(allKids(P.numbers).length).toBeGreaterThan(7);
  });

  test('CT81: two rooms, each with an active class teacher, one teacher reading English and one Urdu', () => {
    const [a, b] = P.roomsLang.classes;
    expect([a.section, b.section]).toEqual(['A', 'B']);
    expect([a.teacher.lang || 'en', b.teacher.lang]).toEqual(['en', 'ur']);
    expect(a.teacher.active !== false && b.teacher.active !== false).toBe(true);
  });

  test('CT24 / CT27 / CT42 / CT18 / CT63: a plain room each, at least three children on the list', () => {
    for (const k of ['early', 'failing']) expect(allKids(P[k]).length).toBeGreaterThanOrEqual(8);
  });

  test('CT39: the English upload is made to fail by a directory standing where its file must go — under the run\'s own file store only', () => {
    const at = MORE.blockedUploadPaths('/run/r2/objects', ['rumi-sandbox'], ['local'], 'school-1', 'sess-1', 'english');
    expect(at).toEqual(['/run/r2/objects/rumi-sandbox/child-test/local/school-1/sess-1/english.ogg']);
    expect(() => MORE.blockedUploadPaths('/run/r2/objects', ['b'], ['local'], 'school-1', '../x', 'english')).toThrow(/unsafe/);
    expect(allKids(P.saveFail).length).toBeGreaterThanOrEqual(8);
  });
});

describe('child-test-more: a re-delivered older voice note (CT24)', () => {
  const sim = require(path.join(ROOT, 'bot/scripts/simulate.js'));

  test('the forged note carries the given WhatsApp timestamp, the bot\'s phone_number_id and the coach as sender', () => {
    const p = MORE.forgedVoiceNote(sim, { mediaId: 'm123', mime: 'audio/ogg; codecs=opus', from: '923000000001', phoneNumberId: 'pn-1', sentAtSec: 1700000000 });
    const v = p.entry[0].changes[0].value;
    expect(v.metadata.phone_number_id).toBe('pn-1');
    expect(v.messages[0]).toEqual(expect.objectContaining({ from: '923000000001', timestamp: '1700000000', type: 'audio' }));
    expect(v.messages[0].audio).toEqual(expect.objectContaining({ id: 'm123', mime_type: 'audio/ogg; codecs=opus', voice: true }));
  });

  test('a timestamp that is not a whole number of seconds is refused, never sent as "now"', () => {
    expect(() => MORE.forgedVoiceNote(sim, { mediaId: 'm', from: '1', phoneNumberId: 'p', sentAtSec: 'soon' })).toThrow(/sentAtSec/);
  });
});

describe('child-test: no parked stub stands in for a drive (bd-kbo9h0.31.21)', () => {
  test('the ids driven on their own schools are handed to the module, and no "not written yet" stub is left', () => {
    const ids = ['CT13', 'CT18', 'CT24', 'CT27', 'CT31', 'CT39', 'CT42', 'CT50', 'CT63', 'CT81'];
    const m = /const MORE = \[([^\]]+)\]/.exec(DRIVER_SRC);
    expect(m).not.toBeNull();
    for (const id of ids) expect(m[1]).toContain(`'${id}'`);
    expect(DRIVER_SRC).not.toMatch(/drive not written yet/);
    const more = fs.readFileSync(path.join(ROOT, '.claude/qa/shared/child-test-more.cjs'), 'utf8');
    for (const id of ids) expect(more).toMatch(new RegExp(`record\\('${id}'`));
  });
});

describe('child-test-more: reading the coach sheet (CT36)', () => {
  // pdf_text.py prints {"ok":false,"err":…} when it cannot read a PDF (no pypdf on the machine). Read as the sheet's text
  // it never has the quick-sums line, so CT36 FAILED a correct sheet; it is "could not read the sheet" (BLOCKED).
  test('an unreadable PDF is an error, never the sheet\'s text', () => {
    expect(MORE.sheetTextOf('{"ok": false, "err": "No module named \'pypdf\'"}')).toEqual({ error: "pdf_text: No module named 'pypdf'" });
  });
  test('a read PDF is its text; plain text and a render error pass through', () => {
    expect(MORE.sheetTextOf('{"ok": true, "pages": 1, "text": "Quick sums (30 seconds)"}')).toBe('Quick sums (30 seconds)');
    expect(MORE.sheetTextOf('Quick sums (30 seconds)')).toBe('Quick sums (30 seconds)');
    expect(MORE.sheetTextOf({ error: 'render failed' })).toEqual({ error: 'render failed' });
  });
});
