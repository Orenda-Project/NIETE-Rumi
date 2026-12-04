'use strict';
/**
 * training — the I-SAPS go-live gates on the mock lane (T85–T90, bd-vej4h / bd-hxm7a; bd-kbo9h0.31.4).
 *
 * These were recorded BLOCKED with "the mock lane provisions no I-SAPS level". It does: the seed carries
 * the Teacher Development Programme (vendor key ISAPS, programme niete_isaps_pilot), Level 1: Novice
 * (level 26) — nine modules ("Module 1 - …", a training_course each) of sessions (training_modules,
 * "Unit 101" …), and one module exam per module (a training_grand_quiz, source_quiz_id 90N, MCQs plus
 * four CRQs). T26 already reached it; the vendor picker row is chosen by its KEY (training.cjs
 * VENDOR_KEY). What T85–T90 needed was a driver that walks INTO a module and sits its quick checks and
 * exam, which is this file.
 *
 * Every state is built for the scenario, never assumed: the I-SAPS assignment is switched on, level 26 is
 * reverted to nothing done, the sessions a scenario's Given names are seeded passed (seed-module-pass —
 * a progress row and a passed check, which is what "passed" means for a session), and the rest is driven
 * live. Written answers are held unless app_settings isaps_crq_results_released is true; this file never
 * sets it, so every exam here runs HELD — the state T88 and T90 describe. Level 26 is reverted and the
 * assignment switched off in `finally`.
 *
 * Owned ids: T85 T86 T87 T88 T89 T90. training.cjs records a BLOCKED fallback for any id not reached.
 */

const V = (c, ev) => [c ? 'PASS' : 'FAIL', ev];
const short = (x, n = 200) => String(x == null ? '' : x).slice(0, n);
const ISAPS_LEVEL = 26;
const PROGRAM = 'niete_isaps_pilot';
// The written answer: Module 1's exam draws ONE of four CRQs (seeded on the attempt id, so the draw differs
// run to run). Each prompt gets an answer written to its own I-SAPS rubric (10 marks, 60% to pass), picked
// by the prompt's stem — a teacher who has done the reading, not a stub. T26 needs it to PASS the module
// ("When I take that module exam and pass it"); T88–T90 only need it answered. One fixed answer per CRQ keeps
// the grader's prompts to four, all replayable from cassette.
const CRQ_ANSWERS = [
  [/Ecosystems and Energy Flow|Revised Bloom|two dimensions/i,
    'The Revised Taxonomy has two dimensions. The Cognitive Process Dimension is six thinking levels written as verbs: '
    + 'Remember, Understand, Apply, Analyze, Evaluate, Create. The Knowledge Dimension is four types of knowledge written as nouns: '
    + 'Factual, Conceptual, Procedural and Metacognitive. Every objective sits where a verb meets a noun. '
    + 'The current unit sits almost entirely at Remember + Factual: "define producer, consumer, decomposer" is recall of facts, and '
    + 'the 20 multiple-choice items test the same recall. Even "explain the carbon cycle" is Understand, and the test never asks for it. '
    + 'Nothing asks students to Apply, Analyze, Evaluate or Create, and nothing builds Conceptual or Procedural knowledge of how energy '
    + 'and matter move. That is exactly why students score well but cannot transfer the knowledge to a new situation. '
    + 'New objective (Analyze + Conceptual): students will analyze how removing one organism changes the flow of energy through a '
    + 'local food web and predict the effect on the other populations. Assessment task: each student gets a food web from an '
    + 'unfamiliar ecosystem (a mangrove in Karachi), is told a disease wipes out one consumer, and must draw arrows showing the new '
    + 'energy flow, explain the effect on two other populations with reasons, and justify the prediction with evidence. '
    + 'It is marked with a rubric for accurate energy flow, cause-and-effect reasoning and use of evidence.'],
  [/area of a rectangle|Farah|Tariq|divergent/i,
    'I would run a 12-minute activity in two planned halves. Minutes 0-5, divergent: I first validate Farah and Tariq: "Those are '
    + 'interesting ideas, let us test them." In a Think-Pair-Share, pairs brainstorm as many ways as they can to find the area of the '
    + '10 cm by 5 cm rectangle on mini whiteboards: counting 1 cm squares, cutting it into two triangles (2 x 1/2 x 10 x 5), splitting '
    + 'it into two 5 x 5 squares, and testing Farah\'s idea of adding the sides (30 cm) to see why perimeter is not area. '
    + 'Minutes 5-12, convergent: I bring the class back with short Direct Instruction and guided practice. We show that every valid '
    + 'method gives 50 square cm, explain why A = l x w is the efficient general rule, and students solve five practice problems '
    + 'with the formula, including one where they must choose between area and perimeter. '
    + 'Assessment of divergent thinking: I will look on each whiteboard for at least 3 different correct strategies and a reason why '
    + 'adding the sides gives perimeter, not area. Assessment of convergent thinking: I will check that each student correctly solves '
    + 'at least 4 of the 5 practice problems with correct square units, using a quick exit slip.'],
  [/graduation rate|Ken Robinson|ADHD|arts programs/i,
    'Robinson argues that our schools still run on an industrial, standardized paradigm that values a narrow academic kind of '
    + 'intelligence and treats children in batches. The three trends are linked by that paradigm. When the arts were cut, the school '
    + 'removed the movement, creativity and aesthetic experience that kept many students engaged, so learning became more '
    + 'anaesthetic: dull, seated and test-driven. Students who are bored and restless in that environment are increasingly labelled '
    + 'and medicated as ADHD, and students who see no relevance or success for themselves disengage and drop out, so the graduation '
    + 'rate falls. Cutting the arts causes disengagement, disengagement shows up as both attention problems and dropping out. '
    + 'The back-to-basics policy would reinforce the very paradigm that caused the problem: thirty more minutes of the same '
    + 'standardized maths and reading deepens the disengagement instead of addressing it. '
    + 'Alternative: reinstate the arts as a core part of the timetable through an integrated project-based learning block three '
    + 'afternoons a week, where students create a drama, music or visual-arts product connected to maths and reading content, in '
    + 'collaborative groups with choice. We would judge it by engagement and relevance: attendance, course completion, fewer '
    + 'behaviour referrals and student voice surveys, not only test scores.'],
  [/Fullan|innovativeness|STEM program|wait out/i,
    'Dear Superintendent, our district has repeatedly confused innovation with innovativeness. Innovation is adopting a specific new '
    + 'program; innovativeness is the ongoing capacity of teachers and schools to keep improving. Every 2-3 years we adopted a program, '
    + 'saw no quick rise in scores, abandoned it and bought the next one. Each time we invested in the product, not in people, so '
    + 'teachers learned to wait it out and the new STEM program will follow the same cycle unless we change approach. '
    + 'I propose capacity building with a focus on results: instead of another rollout, every school forms weekly Professional '
    + 'Learning Communities of maths and science teachers, supported by an instructional coach. Each PLC sets one shared student '
    + 'learning goal, looks at common assessment data every four weeks, tries agreed teaching strategies from the STEM materials, '
    + 'and adjusts based on the results. Teacher leaders from each PLC meet monthly across the district to share what worked. '
    + 'This builds capacity through collaboration, shared ownership and data literacy, so improvement continues whatever program we '
    + 'use. One concrete indicator: the percentage of maths and science teachers who use common assessment data to adjust their '
    + 'instruction each cycle, rising from a baseline to 80% within one year, alongside student results on those common assessments.'],
];
// Any other prompt (another module's exam) gets a sound general answer — scored, not relied on.
const CRQ_ANSWER = 'My philosophy of teaching rests on the belief that every child can learn when the classroom is '
  + 'safe, inclusive and purposeful. I see the teacher as a facilitator rather than a lecturer: I plan lessons around '
  + 'clear learning objectives, connect new ideas to what pupils already know, and use questioning and group work so '
  + 'that pupils construct understanding for themselves. I treat assessment as information for the next lesson, not '
  + 'a verdict on the child, and I reflect after each lesson on what worked and what I would change.';
const crqAnswerFor = (prompt) => ((CRQ_ANSWERS.find(([re]) => re.test(String(prompt || ''))) || [])[1]) || CRQ_ANSWER;

const NAMES = {
  T85: 'In I-SAPS, any module can be opened, but its sessions open one at a time',
  T86: "An I-SAPS session's quick check needs 70% before the next session opens",
  T87: "An I-SAPS module exam opens only once that module's sessions are passed",
  T88: 'An I-SAPS module exam is 4 multiple-choice questions and 1 written answer, with two separate pass bars',
  T89: 'A failed I-SAPS module exam can be retaken straight away',
  T90: 'An I-SAPS written answer is graded but its mark is not shown while results are held',
};
const OWNED = Object.keys(NAMES);

// "Unit 101 · ▶ Next up" → the label after the title
const lockOf = (row) => { const m = /·\s*(.+)$/.exec(String(row || '')); return m ? m[1].trim() : null; };
const isNext = (row) => /▶\s*Next up/.test(String(row || ''));
const isLocked = (row) => /🔒\s*Locked/.test(String(row || ''));

async function run(ctx) {
  // questionLineOf comes in from training.cjs (its one definition) rather than by require: a require back into
  // training.cjs would make the two modules a cycle (tests/setup/circular-deps.test.js).
  const { api, rec, want, sleep, dbJson, waitFresh, openBandLevel, takeQuiz, deliverPicked, seenIds, questionLineOf } = ctx;
  const questionLine = (txt) => (questionLineOf ? questionLineOf(txt) : String(txt || '').split('\n')[0]);
  if (!want(...OWNED)) return;
  const t = () => Date.now();
  const R = (id) => (verdict, ev, ms) => rec(id, NAMES[id], verdict, ev, ms);

  // ── the lane's catalogue, read once ──────────────────────────────────────────────────────
  const units = dbJson('level-modules', ['--level', String(ISAPS_LEVEL)]) || [];   // [{id,title,course}] in ladder order
  const unitsOf = (n) => units.filter((u) => new RegExp('^Module ' + n + '\\b').test(String(u.course || '')));
  const examRows = await api.rows('training_grand_quizzes', { level_id: ISAPS_LEVEL, is_active: true });
  const examOf = (n) => ((examRows && examRows.rows) || []).find((g) => Number(g.source_quiz_id) === 900 + n) || null;
  const examKey = (n) => {
    const ex = examOf(n); if (!ex) return null;
    const raw = dbJson('answer-key', ['--grand-quiz', String(ex.id)]) || [];
    const mcqs = raw.filter((r) => r.correct);
    return { examId: ex.id, mcqBank: mcqs.length,
             key: { questions: mcqs.map((r) => ({ q: r.q, correct: [r.correct], correct_index: [r.correct_index].filter(Boolean), multi: false })) } };
  };
  const seedPassed = async (list) => {
    const out = [];
    for (const u of list) { const r = api.db('seed-module-pass', ['--module', String(u.id), '--program-key', PROGRAM]); out.push(!!(r && r.ok)); await sleep(200); }
    return out.every(Boolean) ? out.length : -1;
  };
  const reset = async () => { api.db('revert-level', ['--level', String(ISAPS_LEVEL)]); await sleep(500); await api.fresh().catch(() => null); };

  // Open the I-SAPS level, then one module inside it. Returns the module-scoped LEVEL_DETAIL probe.
  const openModule = async (n) => {
    const lv = await openBandLevel({ vendor: 'I-SAPS', level: 'Novice' });
    if (!lv.ok) return { ok: false, err: 'LEVEL:' + lv.err, offered: lv.offered };
    await api.flowClick('Pick a module to watch', { settleMs: 3000 });
    const pr = await api.flowProbe();
    const row = (((pr.items || []).find((i) => i.kind === 'option' && new RegExp('^Module ' + n + '\\b').test(i.text || '')) || {}).text) || null;
    if (!row) return { ok: false, err: 'NO_MODULE_ROW', offered: (pr.items || []).filter((i) => i.kind === 'option').map((i) => short(i.text, 50)) };
    const pk = await api.flowPick(row, { exact: true });
    if (!pk.ok) return { ok: false, err: 'PICK:' + pk.err };
    return { ok: true, ...(await scoped()) };
  };
  const scoped = async () => {
    const pr = await api.flowProbe();
    const rows = (pr.items || []).filter((i) => i.kind === 'option').map((i) => String(i.text || ''));
    const links = (pr.items || []).filter((i) => i.kind === 'link').map((i) => String(i.text || '').trim());
    const text = String(pr.text || '');
    const examLine = text.split('\n').find((l) => /Module exam/.test(l)) || null;
    return { rows, links, text: short(text, 600), examLine, examCta: links.find((l) => /module exam|sessions|Being graded|Passed|Cooldown/i.test(l)) || null };
  };
  const rowFor = (rows, unitTitle) => rows.find((r) => r.startsWith(unitTitle)) || null;
  // Tap the exam slot's link and close the Flow; report the first quiz message (or none) within waitMs.
  // fresh() is consume-once: what this wait pulled (Q1 among it) is kept in lastStart and handed to
  // takeQuiz as preseen, or the quiz loop would wait 90 s for a question already on screen.
  let lastStart = [];
  const tapExam = async (cta, waitMs) => {
    await api.freshReset();
    const k = await api.flowClick(cta, { settleMs: 3000, exact: true });
    await api.flowClick('Close', { settleMs: 1500 }).catch(() => null); api.closeFlow();
    const w = await waitFresh((x) => /Q\d+\/\d+/.test(x.txt || '') || (x.list && (x.list.rows || []).length), waitMs);
    lastStart = w.seen || [];
    return { clicked: !!k.ok, clickErr: k.ok ? null : k.err, started: w.ok, first: w.ok ? short(w.hit.txt, 200) : null,
             said: (w.seen || []).map((x) => short(x.txt, 160)).filter(Boolean).slice(0, 4) };
  };
  // Sit an exam already started: answer the MCQs (wrongAt / wrongAll as takeQuiz takes them), then the
  // written answer, and collect what arrives until the verdict message.
  const sitExam = async (k, { wrongAt = null, wrongAll = false } = {}) => {
    const served = Math.min(4, k.mcqBank);
    const mcq = await takeQuiz(k.key, { stopAfter: served, wrongAt, wrongAll, preseen: lastStart });
    const ev = { mcqFirst: mcq.first, mcqAnswered: mcq.trail.length, mcqServedExpected: served,
                 mcqQuestions: mcq.trail.map((x) => short(questionLine(x.body), 90)),
                 mcqErr: mcq.last && mcq.last.err ? mcq.last : null };
    const crqHead = new RegExp('Q' + (served + 1) + '\\/' + (served + 1));
    const crq = await waitFresh((x) => crqHead.test(x.txt || '') && !x.list, 60000);
    ev.crqPrompt = crq.ok ? short(crq.hit.txt, 240) : null;
    ev.paper = mcq.first ? mcq.first.replace(/^Q1\//, '') : null;   // the N of "Q1/N"
    if (!crq.ok) return { ok: false, err: 'NO_CRQ_PROMPT', ...ev, tail: (crq.seen || []).map((x) => short(x.txt, 100)).slice(-4) };
    ev.crqAnswered = (CRQ_ANSWERS.find(([re]) => re.test(crq.hit.txt || '')) || [{ source: 'general' }])[0].source || 'general';
    await api.freshReset();
    await api.sendWait(crqAnswerFor(crq.hit.txt), 90000);
    const seen = [];
    const t0 = Date.now();
    while (Date.now() - t0 < 150000) {
      for (const r of await api.fresh()) seen.push(r);
      if (seen.some((x) => /Module exam for/.test(x.txt || '') || x.doc || x.pdf)) { await sleep(3000); for (const r of await api.fresh()) seen.push(r); break; }
      await sleep(1500);
    }
    return { ok: true, ...ev, after: seen.map((x) => ({ txt: short(x.txt, 400), doc: !!(x.doc || x.pdf), btns: x.btns || [] })) };
  };

  let crashed = null;
  try {
    const act = api.db('activate-program', ['--program-key', PROGRAM]);
    if (!act || !act.ok) throw new Error('ACTIVATE:' + ((act && act.err) || 'n/a'));
    if (!units.length) throw new Error('NO_UNITS: level-modules returned nothing for level ' + ISAPS_LEVEL);
    const m1 = unitsOf(1), m5 = unitsOf(5);
    if (m1.length < 3 || m5.length < 2) throw new Error('CATALOGUE: Module 1 has ' + m1.length + ' sessions, Module 5 ' + m5.length);
    await reset();

    // ══ T85 — any module opens; inside it, one session at a time ═══════════════════════════
    if (want('T85')) {
      const s = t(); const ev = {};
      const o5 = await openModule(5);
      ev.module5 = o5.ok ? { first: rowFor(o5.rows, m5[0].title), second: rowFor(o5.rows, m5[1].title), rows: o5.rows.slice(0, 4) } : { err: o5.err, offered: o5.offered };
      let o1 = null;
      if (o5.ok) {
        // back to the module list, then Module 1 — the same screen, scoped to another module
        const back = (o5.rows.find((r) => /All modules/.test(r)));
        if (back) { await api.flowPick(back, { exact: true }); await sleep(500); }
        const pr = await api.flowProbe();
        const row1 = (((pr.items || []).find((i) => i.kind === 'option' && /^Module 1\b/.test(i.text || '')) || {}).text) || null;
        if (row1) { await api.flowPick(row1, { exact: true }); o1 = { ok: true, ...(await scoped()) }; }
        else o1 = { ok: false, err: 'NO_MODULE_1_ROW_AFTER_BACK', offered: (pr.items || []).map((i) => short(i.text, 40)).slice(0, 10) };
        ev.module1 = o1.ok ? { first: rowFor(o1.rows, m1[0].title), second: rowFor(o1.rows, m1[1].title) } : o1;
      }
      api.closeFlow();
      // "open" is what the row says AND what happens: Module 5's first session is delivered, not refused.
      let card = null;
      if (o5.ok && isNext(ev.module5.first)) {
        const again = await openModule(5);
        if (again.ok) { card = await deliverPicked(rowFor(again.rows, m5[0].title)); }
        ev.module5FirstDelivered = card ? { ok: card.ok, cta: card.cta, refused: /first|locked|not part/i.test(card.txt || ''), txt: short(card.txt, 160), err: card.err } : null;
      }
      const ok = o5.ok && o1 && o1.ok;
      R('T85')(...(ok ? V(isNext(ev.module5.first) && isLocked(ev.module5.second) && isNext(ev.module1.first)
                            && !!(card && card.ok && !ev.module5FirstDelivered.refused), ev)
                      : ['BLOCKED', { reason: 'could not open the I-SAPS modules: ' + ((o5 && o5.err) || (o1 && o1.err)), ...ev }]), t() - s);
    }

    // ══ T87 — 4 of 6 sessions passed: the exam row says 2 more, and cannot be started ════════
    // ══ T86 — the 5th session's check, 2 of 3 right: under 70%, retry offered, 6th stays locked
    if (want('T86', 'T87')) {
      const s7 = t();
      await reset();
      const seeded = await seedPassed(m1.slice(0, 4));
      const ev7 = { sessions: m1.length, seededPassed: seeded };
      const o = await openModule(1);
      if (o.ok) {
        ev7.examLine = o.examLine; ev7.examCta = o.examCta;
        ev7.tap = o.examCta ? await tapExam(o.examCta, 15000) : null;
      } else api.closeFlow();
      const left = m1.length - 4;
      if (want('T87')) {
        R('T87')(...(o.ok && seeded === 4 && m1.length === 6
          ? V(new RegExp('finish ' + left + ' more sessions? in this module first').test(o.text) && !!ev7.tap && !ev7.tap.started, ev7)
          : ['BLOCKED', { reason: !o.ok ? 'could not open Module 1: ' + o.err : 'Module 1 is not six sessions with four seeded passed on this lane', ...ev7 }]), t() - s7);
      }
      if (want('T86')) {
        const s6 = t(); const ev6 = {};
        const fifth = m1[4], sixth = m1[5];
        const key = dbJson('module-answer-key', ['--module', String(fifth.id)]);
        ev6.session = fifth.title; ev6.questions = key && key.questions ? key.questions.length : null;
        let run = null, after = null;
        const o2 = await openModule(1);
        if (o2.ok) {
          ev6.fifthRow = rowFor(o2.rows, fifth.title);
          const card = await deliverPicked(ev6.fifthRow || fifth.title);
          ev6.card = { ok: card.ok, cta: card.cta, txt: short(card.txt, 140), err: card.err };
          if (card.ok && card.cta && key && key.questions && key.questions.length) {
            await api.freshReset();
            await api.tapAndWait(card.cta, 60000);
            run = await takeQuiz(key, { wrongAt: key.questions.length });   // every answer right but the last
            ev6.verdict = run.last && run.last.verdict; ev6.verdictText = run.last && short(run.last.txt, 260);
            ev6.retry = run.last && run.last.btns; ev6.answered = run.trail.length; ev6.err = run.last && run.last.err ? run.last : null;
          }
          const o3 = await openModule(1); api.closeFlow();
          after = o3.ok ? { fifth: rowFor(o3.rows, fifth.title), sixth: rowFor(o3.rows, sixth.title) } : { err: o3.err };
          ev6.after = after;
        } else { api.closeFlow(); ev6.err = o2.err; }
        const vt = String(ev6.verdictText || '');
        R('T86')(...(run && ev6.verdict
          ? V(ev6.questions === 3 && ev6.answered === 3 && ev6.verdict === 'not-quite' && /2\/3/.test(vt) && /70%/.test(vt)
              && (ev6.retry || []).some((b) => /Try again/i.test(b)) && !!after && isLocked(after.sixth), ev6)
          : ['BLOCKED', { reason: !o2.ok ? 'could not open Module 1: ' + o2.err : 'the fifth session\'s quick check did not run', ...ev6 }]), t() - s6);
      }
    }

    // ══ T88 + T90 — every Module 1 session passed; the exam: 3 of 4 MCQs, then the written answer ══
    const k1 = examKey(1);
    if (want('T88', 'T90')) {
      const s = t(); const ev = { mcqBank: k1 && k1.mcqBank };
      await reset();
      ev.seededPassed = await seedPassed(m1);
      const o = await openModule(1);
      let sat = null, reopened = null;
      if (o.ok && k1) {
        ev.examLine = o.examLine; ev.examCta = o.examCta;
        const st = o.examCta && /Take the module exam/.test(o.examCta) ? await tapExam(o.examCta, 30000) : null;
        ev.start = st;
        if (st && st.started) {
          sat = await sitExam(k1, { wrongAt: 1 });
          ev.sat = sat;
          const o2 = await openModule(1);
          reopened = o2.ok ? { examLine: o2.examLine, examCta: o2.examCta, tap: o2.examCta ? await tapExam(o2.examCta, 15000) : null } : { err: o2.err };
          ev.reopened = reopened;
        } else api.closeFlow();
      } else api.closeFlow();
      const after = (sat && sat.after) || [];
      const ack = after.find((x) => /Answer recorded/.test(x.txt));
      const verdict = after.find((x) => /Module exam for/.test(x.txt));
      ev.ack = ack ? ack.txt : null; ev.verdict = verdict ? verdict.txt : null;
      ev.certificate = after.some((x) => x.doc || /certificate code|Cert:/i.test(x.txt) && !/we'll issue/i.test(x.txt));
      const ran = !!(sat && sat.ok);
      const why = !o.ok ? 'could not open Module 1: ' + o.err : !k1 ? 'no Module 1 exam on this lane' : !(ev.start && ev.start.started) ? 'the module exam did not start' : 'the exam stopped before the written answer: ' + JSON.stringify((sat && (sat.err || sat.mcqErr)) || null);
      if (want('T88')) {
        R('T88')(...(ran
          ? V(sat.paper === String(Math.min(4, k1.mcqBank) + 1) && sat.mcqAnswered === Math.min(4, k1.mcqBank)
              && !!verdict && /multiple choice: \*3\/4\*, cleared/.test(verdict.txt) && /written answer is being graded/.test(verdict.txt)
              && !/\*\d+\/10\*|out of 10|feedback/i.test((ack ? ack.txt : '') + ' ' + verdict.txt) && !ev.certificate, ev)
          : ['BLOCKED', { reason: why, ...ev }]), t() - s);
      }
      if (want('T90')) {
        R('T90')(...(ran
          ? V(!!ack && /being graded/.test(ack.txt) && /takes some time/.test(ack.txt) && !/\*\d+\/\d+\*/.test(ack.txt)
              && !!reopened && /being graded/i.test(reopened.examLine || '') && !!reopened.tap && !reopened.tap.started, ev)
          : ['BLOCKED', { reason: why, ...ev }]), t() - s);
      }
    }

    // ══ T89 — a failed Module 1 exam is offered again at once, with a new draw ══════════════
    if (want('T89')) {
      const s = t(); const ev = {};
      await reset();
      ev.seededPassed = await seedPassed(m1);
      let first = null, second = null;
      const o = await openModule(1);
      if (o.ok && k1 && o.examCta && /Take the module exam/.test(o.examCta)) {
        const st = await tapExam(o.examCta, 30000);
        if (st.started) {
          first = await sitExam(k1, { wrongAll: true });
          ev.first = first && { paper: first.paper, mcq: first.mcqQuestions, verdict: ((first.after || []).find((x) => /Module exam for/.test(x.txt)) || {}).txt || null, err: first.err };
          const o2 = await openModule(1);
          ev.reopened = o2.ok ? { examLine: o2.examLine, examCta: o2.examCta } : { err: o2.err };
          if (o2.ok && o2.examCta && /Take the module exam/.test(o2.examCta)) {
            const st2 = await tapExam(o2.examCta, 30000);
            ev.retake = { started: st2.started, first: st2.first };
            if (st2.started) {
              // the second draw, read off the questions as they come (answered wrongly; reverted below)
              const mcq = await takeQuiz(k1.key, { stopAfter: Math.min(4, k1.mcqBank), wrongAll: true, preseen: lastStart });
              second = mcq.trail.map((x) => short(questionLine(x.body), 90));
              ev.secondDraw = second;
            }
          } else api.closeFlow();
        } else api.closeFlow();
      } else api.closeFlow();
      const failedMsg = ev.first && ev.first.verdict;
      R('T89')(...(first && first.ok && ev.reopened && !ev.reopened.err
        ? V(/You can take the module exam again now/.test(failedMsg || '') && /Take the module exam/.test(ev.reopened.examCta || '')
            && !!(ev.retake && ev.retake.started) && Array.isArray(second) && second.length > 0
            && JSON.stringify(second) !== JSON.stringify((first.mcqQuestions || []).slice(0, second.length)), ev)
        : ['BLOCKED', { reason: !o.ok ? 'could not open Module 1: ' + o.err : 'the first sitting did not complete: ' + JSON.stringify((first && (first.err || first.mcqErr)) || null), ...ev }]), t() - s);
    }
  } catch (e) {
    crashed = String((e && e.message) || e).slice(0, 300);
  } finally {
    try { api.closeFlow(); } catch (e) {}
    try { api.db('revert-level', ['--level', String(ISAPS_LEVEL)]); } catch (e) {}
    try { api.db('activate-program', ['--program-key', PROGRAM, '--deactivate']); } catch (e) {}
  }
  for (const id of OWNED) if (want(id) && !seenIds.has(id)) R(id)('BLOCKED', { reason: crashed ? 'the I-SAPS drive threw: ' + crashed : 'the I-SAPS drive did not reach it' }, 0);
}

module.exports = { run, OWNED, CRQ_ANSWERS, CRQ_ANSWER, crqAnswerFor, lockOf };
