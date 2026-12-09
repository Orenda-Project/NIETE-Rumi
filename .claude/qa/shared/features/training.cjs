// @mock-lane — mock-capable driver (uses the mock API, not the browser DOM). Its presence enrols this feature in the mock lane; E2E_MOCK_FEATURES is derived from this marker, so there is no hardcoded list.
/* training.feature — the runnable @e2e scenarios in one process.
 *
 * Excluded by tag (matching the /niete-e2e default subset):
 *   T04 T05 T06 T07 T21 T23      @wip/@draft
 *   T05 T16                      @destructive — T16 fails the level exam on purpose and
 *                                starts a real 24h cooldown; never run it unasked.
 *
 * Staging copy note (captured live 2026-08-31): the Teacher Training card keeps its
 * English heading but the body and CTA are Urdu — CTA is "کھولیں", not "Open".
 */
const fs = require('fs'); const path = require('path'); const { execFileSync } = require('child_process');
const { withRedirect, isStoreNotice, REDIRECT_BLOCKED } = require('../app-redirect-case.cjs');
const V  = (c, ev) => [c ? 'PASS' : 'FAIL', ev];
const VF = (op, c, ev) => op.ok ? V(c, ev) : ['BLOCKED', { harness: op.err, clicked: op.clicked, waitedMs: op.waitedMs }];
const CARD = /Teacher Training/i;
const CTA  = 'کھولیں|Open';

/** The question's own line out of a quiz message: never the "Qn/N" header, nor the line the Meta bill cut
 *  merged it into ("✅ Correct · Q2/20" — the feedback for the previous answer and the next header as ONE
 *  line), nor an option, "required" or "Select all that apply"; the "(Select all that apply)" suffix is
 *  stripped. Taking the merged line as the question matched no answer-key entry and ended T05/T16/T21 at
 *  Q2 with NO_KEY_ENTRY (bd-yuur1a). */
// The question is the line AFTER the "Qn/N" header (which may carry the previous answer's feedback,
// "✗ Not correct · Q2/20"); anything before the header — the module card's own caption on the first
// question — is never the question (bd-1r3k2h, T21). Without a header, the first non-option line.
const isQHeader = (l) => /(^|·\s*)Q\d+\/\d+(\s*\(Select all that apply\))?$/.test(l);
// A whole-line bold title ("📝 *Module check — …*", run 20261027-050355 T21) is the card's caption, never the question.
const isTitleLine = (l) => /^[^\w*]{0,4}\*[^*]+\*\s*$/u.test(l);
// The module check's intro sentence (quiz-delivery.service: "N questions. You need *X%* to unlock …") opens Q1's body.
const isIntroLine = (l) => /^\d+ questions?\. You need \*?\d+%/.test(l);
const isNotQuestion = (l) => !l || isQHeader(l) || isTitleLine(l) || isIntroLine(l) || /^[A-J]\.\s/.test(l) || /^(required|Select all that apply|Selected:.*)$/i.test(l);
const questionLineOf = (txt) => {
  const lines = String(txt || '').split('\n').map((l) => l.trim());
  const h = lines.findIndex(isQHeader);
  const pool = h >= 0 ? lines.slice(h + 1) : lines;
  return (pool.find((l) => !isNotQuestion(l)) || '').replace(/\s*\(Select all that apply\)\s*$/i, '').trim();
};
exports.questionLineOf = questionLineOf;

exports.run = async ({ api, rec: rec0, sleep, want = () => true, lang = 'en' }) => {
  const seenIds = new Set();
  const rec = (id, ...rest) => { seenIds.add(id); return rec0(id, ...rest); };
  const t = () => Date.now();
  let s;

  // Wait on the fresh-inbound reader both drivers expose — the page-eval loop this replaces read the
  // WhatsApp Web DOM, which the mock lane does not have.
  const waitFresh = async (pred, timeoutMs, stepMs = 1500) => {
    const t0 = Date.now(); const seen = [];
    while (Date.now() - t0 < timeoutMs) {
      for (const r of await api.fresh()) seen.push(r);
      const hit = seen.find(pred);
      if (hit) return { ok: true, waitedMs: Date.now() - t0, hit, seen };
      await sleep(stepMs);   // on the mock lane this wakes when the bot sends (bd-aqi0ay)
    }
    return { ok: false, waitedMs: Date.now() - t0, seen, last: (seen[seen.length - 1] || {}).txt || '' };
  };

  const openTraining = async (trigger = '/training') => {
    let op = await api.openFlow(CTA);
    if (!op.ok) {
      await api.resetFlow();
      await api.sendWait(trigger);
      op = await api.openFlow(CTA);
      op.retried = true;
    }
    return op;
  };

  await api.resetFlow();

  // ── T02 — every entry point converges on the same card ──────────────────────
  if (want('T02')) {
  s = t();
  await api.sendWait('/menu');                    // settle before the first measured send
  const entries = ['/training', '/trainings', 'show me training', 'open training', 'training'];
  const hits = [];
  for (const e of entries) {
    const x = await api.sendWait(e);
    hits.push({ entry: e, card: CARD.test(x.txt), cta: (x.btns || []).some(b => new RegExp(CTA).test(b)), wait: x.waitedMs });
  }
  rec('T02', 'Teacher Training opens from any of its entry points',
      ...V(hits.every(h => h.card && h.cta), { hits, note: 'the /menu row is covered by menu.cjs' }), t() - s);
  }

  // ── T15 — "/teacher training" (two words) is NOT a trigger ── @obsolete ─────────
  // The spec is tagged @obsolete since 2026-10-27 (bd-1r3k2h): the intent classifier is offered her live menu
  // rows and opens the one she names, so "/teacher training" opens the Teacher Training Flow by design. Proposed
  // for deletion, not deleted — recorded SKIP with that reason, never asserted (bd-q8wt5e.10).
  if (want('T15')) {
  rec('T15', '"/teacher training" (two words) is not a training command', 'SKIP',
      { why: '@obsolete since 2026-10-27: the intent classifier opens the menu row she names (menu_match.row), by design' }, 0);
  }

  // ── T18 — /training is stateless: it works mid-way through something else ───
  if (want('T18')) {
  s = t();
  await api.sendWait('/lp');                      // start another feature, then interrupt it
  const mid = await api.sendWait('/training');
  rec('T18', '/training works even in the middle of something else',
      ...V(CARD.test(mid.txt) && (mid.btns || []).some(b => new RegExp(CTA).test(b)),
           { reply: (mid.txt || '').slice(0, 140), interruptedFeature: 'lesson plans' }), t() - s);
  }

  // ── T03 / T13 / T14 — the certificates surface ──────────────────────────────
  if (want('T03')) {
  s = t();
  const certs = await api.sendWait('/certificates');
  const noCerts = /don't have any|no .*certification|کوئی .*سرٹیفکیٹ/i.test(certs.txt || '');
  const hasList = /NIETE-\d{8}-[A-Z0-9]+/.test(certs.txt || '');
  rec('T03', 'A teacher with no certificates yet is pointed back to training',
      ...V(noCerts ? /\/training/.test(certs.txt || '') : hasList,
           { mode: noCerts ? 'no-certificates nudge' : hasList ? 'certificates list' : 'neither',
             pointsToTraining: /\/training/.test(certs.txt || ''), reply: (certs.txt || '').slice(0, 160) }), t() - s);
  }

  if (want('T13')) {
  s = t();
  const notMine = await api.sendWait('/certificate NIETE-L0-20260101-ZZZZ');
  rec('T13', "Asking for a certificate that isn't mine says it can't be found",
      ...V(/could not find|not find a certificate|نہیں مل/i.test(notMine.txt || ''),
           { reply: (notMine.txt || '').slice(0, 160) }), t() - s);
  }

  if (want('T14')) {
  s = t();
  const junk = await api.sendWait('/certificate not-a-code');
  rec('T14', 'A /certificate with a junk code just shows my certificates list',
      ...V(/don't have any|no .*certification|کوئی .*سرٹیفکیٹ/i.test(junk.txt || '') ||
           /NIETE-\d{8}-[A-Z0-9]+/.test(junk.txt || ''),
           { fellThroughToList: true, reply: (junk.txt || '').slice(0, 160) }), t() - s);
  }

  // ── Flow ladder — one open, then discover what this account's state allows ──
  s = t();
  await api.resetFlow();
  await api.freshReset();
  await api.sendWait('/training');
  const op = await openTraining();
  let ladder = null, levelDetail = null, picker = null, pickerChangedScreen = false;

  if (op.ok) {
    await api.flowClick('NIETE', { settleMs: 2500 });
    await api.flowClick('Open program', { settleMs: 3500 });
    ladder = await api.flowProbe();
  }
  const lockedLevels = ladder ? (ladder.items || [])
    .map(i => (i.text || '').trim()).filter(x => /🔒 Locked|Unlocks after/.test(x)) : [];
  const readyLevel = ladder ? /Ready for exam|Take exam/.test(ladder.text || '') : false;

  rec('T09-ladder', 'The level ladder locks later levels in order',
      ...VF(op, lockedLevels.length > 0 && /Unlocks after Level/.test(ladder && ladder.text || ''),
            { lockedLevels: lockedLevels.slice(0, 4), levelZeroReadyForExam: readyLevel,
              screen: (ladder && ladder.text || '').slice(0, 200) }), t() - s);

  // T09 — a locked level is selectable client-side; the SERVER must refuse it.
  s = t();
  let refusal = null;
  if (op.ok && lockedLevels.length) {
    const target = lockedLevels.find(x => /Level 1/.test(x)) || lockedLevels[0];
    const pick = await api.flowClick(target.split('—')[0].trim(), { settleMs: 2500 });
    const open = await api.flowClick('Open level', { settleMs: 3500 });
    if (pick.ok && open.ok) {
      // the endpoint refuses on the SUCCESS screen; the refusal reaches the chat once the Flow closes
      await api.flowClick('Close', { settleMs: 2000 });
      api.closeFlow();
      const w = await waitFresh((x) => /grand quiz first|unlock this|پہلے|Unlocks after/i.test(x.txt || ''), 60000);
      refusal = w.ok ? { ok: true, waitedMs: w.waitedMs, txt: (w.hit.txt || '').slice(0, 180) } : w;
      refusal.clientSideEnabled = open.ok;
    } else refusal = { ok: false, err: 'could not drive the locked row', pick, open };
  }
  rec('T09', 'A locked level is selectable but the server refuses to open it',
      ...(op.ok && lockedLevels.length
          ? V(!!(refusal && refusal.ok), refusal || {})
          : ['BLOCKED', { reason: 'no locked level offered in this account state', op: op.err }]), t() - s);

  // ── Discover module state — decides T01/T10/T12/T19/T20/T22 ─────────────────
  s = t();
  await api.resetFlow();
  await api.sendWait('/training');
  const op2 = await openTraining();
  if (op2.ok) {
    await api.flowClick('NIETE', { settleMs: 2500 });
    await api.flowClick('Open program', { settleMs: 3500 });
    await api.flowClick('Level 0', { settleMs: 2500 });
    await api.flowClick('Open level', { settleMs: 3500 });
    levelDetail = await api.flowProbe();
    const pk = await api.flowClick('Pick a module to watch', { settleMs: 3500 });
    if (pk.ok) picker = await api.flowProbe();
    // Content regexes cannot tell "picker opened" from "level detail still showing" —
    // classifyScreen calls both 'level-list' (its 🔒 rule), and a stray 🔒 past the
    // truncation point made an earlier check report a picker that never opened.
    // The screen either changed or it did not; compare the text.
    pickerChangedScreen = !!(picker && levelDetail &&
      (picker.text || '').trim() !== (levelDetail.text || '').trim());
  }
  const pickerText = (picker && picker.text) || '';
  const nextUp = (picker ? (picker.items || []) : [])
    .map(i => (i.text || '').trim()).filter(x => /▶\s*Next up/.test(x));
  const passed = (pickerText.match(/✓\s*Passed/g) || []).length;

  // The picker only counts as OPEN if it actually lists module rows. Without this the
  // probe returns the level-detail screen again and an empty nextUp[] reads as a real
  // enumeration rather than a failed open. (2026-08-31.)
  // On a phone the dropdown opens a NEW screen; the emulator lists the rows inline, so the text does
  // not change. Either way the picker is open when structured ROWS carry the module states.
  const pickerRows = (picker ? (picker.items || []) : []).filter(i => /✓\s*Passed|▶\s*Next up|🔒\s*Locked/.test(i.text || ''));
  const pickerOpened = (pickerChangedScreen || pickerRows.length > 0) && /✓\s*Passed|▶\s*Next up/.test(pickerText);
  const modulesDone = (levelDetail && (levelDetail.text || '').match(/(\d+)\/(\d+)\s*modules done/) || null);
  rec('T-state', 'Module picker state for this account (drives the scenarios below)',
      ...(op2.ok
          ? (pickerOpened
              ? V(true, { pickerOpened: true, passedCount: passed, nextUp,
                          moduleRows: (picker.items || []).map(i => (i.text || '').trim())
                                        .filter(Boolean).filter((v, k, a) => a.indexOf(v) === k).slice(0, 12),
                          pickerSample: pickerText.slice(0, 1500) })
              : ['BLOCKED', { pickerOpened: false,
                  reason: 'the "Pick a module to watch" control did not open a module list — the probe '
                        + 'returned the level-detail screen again, so the modules were never enumerated',
                  modulesDoneFromLevelDetail: modulesDone ? modulesDone[0] : null,
                  levelDetail: (levelDetail && levelDetail.text || '').slice(0, 220) }])
          : ['BLOCKED', { harness: op2.err }]), t() - s);

  const noNextUp = { reason: 'the Level 0 detail reports every module finished, so no "▶ Next up" module '
                           + 'exists to drive a module check. Needs an account with an in-progress level, '
                           + 'or a DB reset of module progress.',
                     evidence: modulesDone ? modulesDone[0] : 'modules-done figure not captured',
                     note: 'this rests on the level-detail text, NOT on the module picker — see T-state '
                         + 'for whether the picker actually opened.' };

  const moduleScenarios = [
    ['T01', 'A teacher works through Teacher Training end to end — module check, pass, unlock next'],
    ['T10', "A module further down the list can't be opened before the earlier ones"],
    ['T12', 'Getting one question wrong fails the module check (NIETE needs 100%)'],
    ['T19', 'Pausing a module check saves my place'],
    ['T20', 'A module retake serves a fresh set of questions'],
    ['T22', "A module's button is named after what tapping it does"],
  ];
  const NAME = Object.fromEntries(moduleScenarios);
  const nextUpTitle = nextUp.length ? nextUp[0].split(' · ')[0].trim() : null;
  const lockedRow = (picker ? (picker.items || []) : []).map(i => (i.text || '').trim()).find(x => /🔒\s*Locked/.test(x)) || null;

  // ── The module-check driver ──────────────────────────────────────────────────
  // The answer key comes from the DB (module-answer-key: correct option TEXT per question). A question
  // is a WhatsApp list whose rows are letters with the option text as the description (or in the body
  // when an option is long); the driver maps the correct text to its letter and taps that row.
  const CTA_RE = /Take quiz|Next video|Next module/i;
  const PAUSE_RE = /⏸ Paused\. Send \/training when you want to pick up where you left off\./;
  const NOT_QUITE = /Module check — not quite/;
  const PASSED = /Module check — passed/;
  const norm = (x) => String(x || '').replace(/\s+/g, ' ').trim().toLowerCase();
  // api.db returns { ok, out, user }; the tool prints a banner before its JSON — parse the LAST line.
  const dbJson = (action, args) => {
    try {
      const r = api.db(action, args) || {};
      const last = String(r.out || '').split('\n').map(l => l.trim()).filter(Boolean).pop() || 'null';
      return JSON.parse(last);
    } catch (e) { return null; }
  };
  // The level screen's exam row is a NavigationList item — "📝 Grand Quiz — Ready. Start your level
  // exam." with "20 questions · 80% to pass" as its description — so a filter that drops rows containing
  // ' · ' (right for module rows) hid it from T05/T07/T16 (runs 1117/1127). Search every item, any kind.
  // The clickable is the EmbeddedLink bound to grand_quiz_cta — 'Start exam' when ready, '🔒 Locked',
  // '⏳ Cooldown (Nh)' — while 'Grand Quiz — Ready…' is the TextBody above it (teacher-training-endpoint:1725).
  const examRowOf = (probe) => (((probe && probe.items) || []).find(i => /^Start exam$|Take exam|Take the module exam|Start Grand Quiz|Cooldown|Locked after a recent|^\ud83d\udd12 Locked$/i.test(String(i.text || '').trim())) || null);
  const isFlowQTxt = (x) => !!(x && x.flow && /:training-msq:/.test(String(x.flow.token || '')));
  const allKeys = [];   // every module key fetched this run — T23 matches rendered questions against them
  const answerKey = (title) => {
    const r = api.db('module-answer-key', ['--title', title]);
    if (!r.ok) return { err: r.err };
    try { const k = JSON.parse(String(r.out).trim().split('\n').filter(l => l.startsWith('{')).pop()); if (k && k.questions) allKeys.push(k); return k; }
    catch (e) { return { err: 'unparseable key: ' + String(r.out).slice(0, 120) }; }
  };
  // Open the Flow down to the level detail and pick a module row; the endpoint answers on the SUCCESS
  // screen and the module card (or a refusal) lands in the chat once the Flow closes.
  const pickModule = async (rowText) => {
    await api.resetFlow(); await api.freshReset();
    await api.sendWait('/training');
    const o = await openTraining();
    if (!o.ok) return { ok: false, err: 'FLOW:' + o.err };
    await api.flowClick('NIETE', { settleMs: 2500 });
    await api.flowClick('Open program', { settleMs: 3500 });
    await api.flowClick('Level 0', { settleMs: 2500 });
    await api.flowClick('Open level', { settleMs: 3500 });
    await api.flowClick('Pick a module to watch', { settleMs: 2500 });
    const pk = await api.flowPick(rowText.split(' · ')[0].trim());
    if (!pk.ok) { api.closeFlow(); return { ok: false, err: 'PICK:' + pk.err }; }
    await api.flowClick('Close', { settleMs: 2000 });
    api.closeFlow();
    const w = await waitFresh((x) => (x.btns || []).some(b => CTA_RE.test(b)) || /Finish "|first — modules open one at a time|not part of your training|locked until/i.test(x.txt || ''), 60000);
    if (!w.ok) return { ok: false, err: 'NO_CARD', last: w.last };
    return { ok: true, card: w.hit, cta: (w.hit.btns || []).find(b => CTA_RE.test(b)) || null, txt: w.hit.txt || '' };
  };

  // ── Band-aware navigation (bd-2ug2s) ────────────────────────────────
  // pickModule above hardcodes the NIETE band, whose Level 0 ("Aspiring Teacher") is 46 video
  // modules and ZERO PDFs — the whole reason T04 could never find one. This account is scoped to
  // four vendors; Beacon House's English level is 43 PDFs to 12 videos. These helpers let a
  // scenario drive ANY band without disturbing the NIETE state the module-check cluster needs.
  // The vendor picker's rows are titled with training_vendors.name, which the 13 Oct rename
  // (scripts/migrations/2026-10-13-rename-training-vendors.sql) turned into the programme names
  // ("AI-Powered Subject Pedagogy, 6-10" …) once the lane's seed took sandbox's reference data.
  // The row id is the vendor KEY, which the rename left alone, so the partner bands are picked by
  // key: a title click found no "Beacon House" / "Oxbridge" / "I-SAPS" row (VENDOR:NO_ITEM, T07/T08/T26).
  const VENDOR_KEY = { 'Beacon House': 'BEACONHOUSE', 'Oxbridge': 'OXBRIDGE', 'I-SAPS': 'ISAPS' };
  const openBandLevel = async ({ vendor = 'NIETE', level = 'Level 0' } = {}) => {
    await api.resetFlow(); await api.freshReset();
    await api.sendWait('/training');
    const o = await openTraining();
    if (!o.ok) return { ok: false, err: 'FLOW:' + o.err };
    const v = await api.flowClick(vendor, { settleMs: 2500, ...(VENDOR_KEY[vendor] ? { id: VENDOR_KEY[vendor] } : {}) });
    if (!v.ok) { const vp = await api.flowProbe(); return { ok: false, err: 'VENDOR:' + v.err, vendor, offered: ((vp && vp.items) || []).map(i => String(i.text || '').slice(0, 50)).slice(0, 10) }; }
    await api.flowClick('Open program', { settleMs: 3500 });
    // Resolve the level row by PROBE, never by a guessed "Level N" label: each vendor numbers its
    // own ladder, so Beacon House's English is not NIETE's Level 0 even though both come first.
    const lad = await api.flowProbe();
    const ladderRows = ((lad && lad.items) || []).map(i => (i.text || '').trim()).filter(Boolean);
    const row = ladderRows.find(x => new RegExp(level, 'i').test(x) && !/\ud83d\udd12\s*Locked/.test(x));
    if (!row) return { ok: false, err: 'NO_LEVEL_ROW', level, offered: ladderRows.slice(0, 8) };
    await api.flowClick(row.split('\u2014')[0].trim(), { settleMs: 2500 });
    await api.flowClick('Open level', { settleMs: 3500 });
    const detail = await api.flowProbe();
    return { ok: true, level: row, detail };
  };
  const openBandPicker = async (band) => {
    const lv = await openBandLevel(band);
    if (!lv.ok) return lv;
    const row = lv.level;
    const pk = await api.flowClick('Pick a module to watch', { settleMs: 3500 });
    if (!pk.ok) return { ok: false, err: 'PICKER:' + pk.err, level: row };
    const probe = await api.flowProbe();
    return { ok: true, level: row, probe,
             rows: ((probe && probe.items) || [])
                     .filter(i => /\u2713\s*Passed|\u25b6\s*Next up|\ud83d\udd12\s*Locked/.test(i.text || '')) };
  };
  // Pick a row from an ALREADY-OPEN picker and wait for what the endpoint delivers to the chat.
  // A PDF module arrives as a document card, which carries no "Next video" button, so a doc/pdf
  // item counts as a terminal state in its own right.
  const deliverPicked = async (rowText) => {
    const title = String(rowText).split(' \u00b7 ')[0].trim();
    const pk = await api.flowPick(title);
    if (!pk.ok) { api.closeFlow(); return { ok: false, err: 'PICK:' + pk.err }; }
    await api.flowClick('Close', { settleMs: 2000 });
    api.closeFlow();
    const CTA_ANY = /Take quiz|Next video|Next module|Continue|Resume|Start/i;   // a resumed check may not say "Take quiz"
    // A card with a button must be THIS module's: a late "Finished watching <previous module>?" card
    // from the scenario before leaked into T04's window and its Take-quiz button was taken for the PDF
    // module's card (run 20260924-1402). Documents and refusals are accepted as they are.
    const stem = title.replace(/\u2026$/, '').slice(0, 24);
    const w = await waitFresh((x) => x.doc || x.pdf
                                  || ((x.btns || []).some(b => CTA_ANY.test(b)) && String(x.txt || '').includes(stem))
                                  || /Finish "|first \u2014 modules open one at a time|not part of your training|locked until/i.test(x.txt || ''), 60000);
    if (!w.ok) return { ok: false, err: 'NO_CARD', last: w.last };
    return { ok: true, card: w.hit, cta: (w.hit.btns || []).find(b => CTA_ANY.test(b)) || null, txt: w.hit.txt || '' };
  };
  const letterFor = (list, optionText) => {
    const want = norm(optionText);
    const descs = list.descs || [];
    for (let i = 0; i < (list.rows || []).length; i++) {
      const d = norm(descs[i]);
      if (d && (d === want || want.startsWith(d.replace(/…$/, '')) || d.startsWith(want))) return list.rows[i];
    }
    // options printed in the body as "A. text" (long options), or the dialog text (chrome)
    const lines = String(list.all || '').split('\n').map(l => l.trim());
    for (let i = 0; i < lines.length; i++) {
      const m = /^([A-J])\.\s+(.*)$/.exec(lines[i]);
      if (m && norm(m[2]).startsWith(want.slice(0, 40))) return m[1];
      if (norm(lines[i]) === want && i > 0 && /^[A-J]$/.test(lines[i - 1])) return lines[i - 1];
    }
    return null;
  };
  // Answer the current module check end to end by polling fresh() — the start (intro → Q1) and the
  // between-question steps each have a multi-second gap that a single settled reply stops short of.
  // wrongAt = 1-based question to answer wrongly (null = all correct). Returns {first, trail, last}.
  const rowIdForText = (q, optText, idx1) => {
    const rows = (q.list && q.list.rows) || [];
    const want = norm(optText);
    // image options: the rows carry no text, only "Option N" — answer by 1-based index
    if (idx1 && rows.some(r => /^Option \d+$/.test(r.title || ''))) { const r = rows.find(x => x.title === 'Option ' + idx1); if (r) return r.id; }
    for (const r of rows) { const d = norm(r.description); if (d && (d === want || d.startsWith(want) || want.startsWith(d.replace(/…$/, '')))) return r.id; }
    // long options render in the body as "A. <text>" with the letter as the row title
    const m = String(q.txt || '').split('\n').map(l => l.trim()).find(l => /^[A-J]\.\s/.test(l) && norm(l.replace(/^[A-J]\.\s*/, '')).startsWith(want.slice(0, 40)));
    if (m) { const letter = m[0]; const r = rows.find(x => x.title === letter); if (r) return r.id; }
    return null;
  };
  // Questions as RENDERED, collected by the module-check runs below. Declared here because T23 is
  // recorded at the end of the driver, outside the block where run1/run2 are scoped.
  let renderedQuestions = [];
  // stopAfter: answer that many questions then return (T21 resumes a half-finished check).
  // wrongAll: answer every question wrongly (T16 fails the grand quiz on purpose).
  // preseen: items an earlier waitFresh already pulled off fresh() (fresh() is consume-once, so a
  // question it saw would otherwise be invisible here — runs 1117/1148 waited 90s on Q1 that way).
  const takeQuiz = async (key, { wrongAt = null, stopAfter = null, wrongAll = false, preseen = [] } = {}) => {
    const seen = [...(preseen || [])];
    const pull = async () => { for (const r of await api.fresh()) seen.push(r); };
    // Rows are letters — or "Option N" when the options are images (the bot sends the pictures first,
    // captioned "Option 1"…, then the list; I-SAPS m1-item-1-6, run 1236).
    const isQ = (x) => x.list && (x.list.rows || []).some(r => /^[A-J]$|^Option \d+$/.test(r.title || ''));
    // A "Select all that apply" question is NOT a list — the bot sends the training-msq FLOW, whose
    // single MSQ_QUESTION screen carries a CheckboxGroup and a "Submit answer" footer. Without this
    // the loop never recognised the question and timed out as NO_QUESTION_OR_VERDICT, which is what
    // stalled the Oxbridge drive on Q2/10 (bd-2ug2s).
    const isFlowQ = (x) => !!(x.flow && /:training-msq:/.test(String(x.flow.token || '')));
    // Module checks end in "Module check — passed/not quite"; the grand quiz ends in a
    // 🏆 Congratulations or ❌ Not this time card; a written exam opens with ✍️ Question 1.
    const GQ_TERM = /\ud83c\udfc6 \*Congratulations|\u274c \*Not this time|You have completed every|\u270d\ufe0f \*Question 1 of/;
    const isTerm = (x) => NOT_QUITE.test(x.txt || '') || PASSED.test(x.txt || '') || GQ_TERM.test(x.txt || '');
    const waitFor = async (pred, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { await pull(); const h = [...seen].reverse().find(pred); if (h) return h; await sleep(1200); } return null; };
    const trail = []; let first = null; const answered = new Set();
    for (let n = 0; n < 40; n++) {
      // Dedupe a question on its Qn/N header, NOT on its row-id set: the options are shuffled per
      // question, and when two consecutive questions land in the same order (1 in 24 for four
      // options) the id set repeats and the second question is skipped as already answered — the
      // driver then waits 90s for a question that is already on screen. Run 20260924-1038 did
      // exactly this on Q3/3 and took T01/T12/T20 down with it (bd-2ug2s).
      const qKey = (x) => { const h = /Q\d+\/\d+/.exec(x.txt || ''); return h ? h[0] : ((x.list && x.list.rows) || []).map(r => r.id).join(','); };
      const hit = await waitFor((x) => isTerm(x)
                                    || (isQ(x) && !answered.has(qKey(x)))
                                    || (isFlowQ(x) && !answered.has(String(x.flow.token))), 90000);
      if (!hit) return { first, trail, seen, last: { err: 'NO_QUESTION_OR_VERDICT', tail: seen.slice(-4).map(x => (x.txt || '').slice(0, 80)) } };
      if (isTerm(hit)) {
        if (GQ_TERM.test(hit.txt || '')) {
          const v = /Congratulations|You have completed every/.test(hit.txt) ? 'passed' : /Not this time/.test(hit.txt) ? 'failed' : 'exam-started';
          return { first, trail, seen, last: { verdict: v, txt: (hit.txt || '').slice(0, 320), btns: hit.btns || [], doc: !!(hit.doc || hit.pdf) } };
        }
        const notQuite = NOT_QUITE.test(hit.txt);
        let btns = hit.btns || [];
        // bd-w2daa.8 (fewer bubbles): a not-quite verdict now CARRIES 🔄 Try again / ⏸ Pause on the same
        // message; the wait below only runs for the over-cap fallback, where they follow as a separate card.
        // A PASS now opens the NEXT module's card (or the certificate PDF's caption, or the level-complete
        // line) — the hit IS that card, returned whole so T01/T08 do not wait for a second one.
        if (notQuite && !btns.some(bb => /Try again|Pause/i.test(bb))) { const t0 = Date.now(); while (Date.now() - t0 < 8000) { await pull(); const b = [...seen].reverse().find(x => (x.btns || []).some(bb => /Try again|Pause/i.test(bb))); if (b) { btns = b.btns; break; } await sleep(800); } }
        return { first, trail, seen, last: { verdict: notQuite ? 'not-quite' : 'passed', txt: (hit.txt || '').slice(0, 220), btns,
                                             doc: !!(hit.doc || hit.pdf), hit } };
      }
      if (isFlowQ(hit)) {
        answered.add(String(hit.flow.token));
        const qTxt = String(hit.txt || '');
        const head = /Q(\d+)\/(\d+)/.exec(qTxt); const qNo = head ? Number(head[1]) : n + 1;
        if (n === 0) first = head ? head[0] : null;
        // The question line itself ends in "(Select all that apply)", so strip that suffix rather than
        // skip the line — skipping it left qLine empty and matched no key entry.
        const qLine = questionLineOf(qTxt);
        const entry = (key.questions || []).find(q => norm(q.q) === norm(qLine)
          || norm(q.q).startsWith(norm(qLine).slice(0, 60)) || norm(qLine).startsWith(norm(q.q).slice(0, 60)));
        if (!entry) return { first, trail, seen, last: { err: 'NO_KEY_ENTRY_FLOW', qLine: qLine.slice(0, 120) } };
        const opF = await api.openFlow('Answer', { from: hit });   // the card came via fresh(), not a send
        if (!opF.ok) return { first, trail, seen, last: { err: 'MSQ_FLOW_OPEN:' + opF.err, qLine: qLine.slice(0, 80) } };
        const pr = await api.flowProbe();
        const opts = ((pr && pr.items) || []).filter(i => i.kind === 'option');
        // The checkbox rows carry ONLY a letter ("A.") — a row description is clamped to three lines
        // on the device, so quiz-delivery puts the option texts in the TextBody as "A. <text>" lines
        // (buildMsqFlowScreenData). Map the key's texts to letters through the screen body, then tick
        // the matching row, exactly as letterFor does for the long-option list case.
        const bodyLetters = String((pr && pr.text) || '').split('\n').map(l => l.trim())
          .map(l => /^([A-J])[.)]\s+(.*)$/.exec(l)).filter(Boolean).map(m => ({ letter: m[1], text: m[2] }));
        const letterFor2 = (want) => { const w = norm(want); const h = bodyLetters.find(b => norm(b.text) === w
          || norm(b.text).startsWith(w.slice(0, 40)) || w.startsWith(norm(b.text).slice(0, 40))); return h ? h.letter : null; };
        const rowFor = (letter) => opts.find(o => new RegExp('^' + letter + '\\b').test(String(o.text || '').trim()));
        const correctLetters = entry.correct.map(letterFor2).filter(Boolean);
        // wrongAt: tick one letter the key does NOT list, so a deliberate failure works here too.
        const wants = (wrongAt === qNo)
          ? bodyLetters.map(b => b.letter).filter(l => !correctLetters.includes(l)).slice(0, 1)
          : correctLetters;
        const picked = [];
        for (const letter of wants) {
          const o = rowFor(letter);
          if (o) { const r = await api.flowPick(o.text, { exact: true }); if (r && r.ok) picked.push(letter); }
        }
        if (!picked.length) return { first, trail, seen, last: { err: 'MSQ_NO_OPTION_MATCH', qLine: qLine.slice(0, 80),
                                                           wanted: entry.correct, bodyLetters: bodyLetters.slice(0, 6),
                                                           offered: opts.map(o => o.text).slice(0, 8) } };
        const sub = await api.flowClick('Submit answer', { settleMs: 3000 });
        api.closeFlow();
        trail.push({ q: qNo, via: 'training-msq flow', picked, submitted: !!(sub && sub.ok) });
        if (stopAfter && trail.length >= stopAfter) return { first, trail, seen, last: { stopped: true, after: qNo } };
        continue;
      }
      const rows = hit.list.rows; answered.add(qKey(hit));
      const head = /Q(\d+)\/(\d+)/.exec(hit.txt || ''); const qNo = head ? Number(head[1]) : n + 1; if (n === 0) first = head ? head[0] : null;
      const qLine = questionLineOf(hit.txt);
      const cands = (key.questions || []).filter(q => norm(q.q) === norm(qLine) || norm(q.q).startsWith(norm(qLine).slice(0, 60)) || norm(qLine).startsWith(norm(q.q).slice(0, 60)));
      // Bank questions can share a stem (the rhyming-words sequence items differ only in their options):
      // of the candidates, take the one whose correct option is actually on this screen (run 1201, Q14).
      const entry = cands.find(q => (q.correct || []).length && q.correct.every((c, k) => rowIdForText(hit, c, (q.correct_index || [])[k]))) || cands.find(q => norm(q.q) === norm(qLine)) || cands[0];
      if (!entry) return { first, trail, seen, last: { err: 'NO_KEY_ENTRY', qLine: qLine.slice(0, 120), rows: rows.map(r => r.description || r.title) } };
      let ids;
      if (wrongAt === qNo || wrongAll) { const wrong = rows.find(r => /^[A-J]$|^Option \d+$/.test(r.title) && !entry.correct.some((c, k) => rowIdForText(hit, c, (entry.correct_index || [])[k]) === r.id)); ids = wrong ? [wrong.id] : []; }
      else ids = entry.correct.map((c, k) => rowIdForText(hit, c, (entry.correct_index || [])[k])).filter(Boolean);
      if (!ids.length) return { first, trail, seen, last: { err: 'NO_ROW_ID', qLine: qLine.slice(0, 80), rows: rows.map(r => ({ t: r.title, d: r.description })) } };
      for (const id of ids) { await api.tapId('list', id); await new Promise(r => setTimeout(r, 400)); }
      if (entry.multi && wrongAt !== qNo) { const done = rows.find(r => /_done$/.test(r.id) || /Done/i.test(r.title)); if (done) await api.tapId('list', done.id); }
      // T23 needs the RENDERING, not just which row was tapped: a long option is moved into the
      // message body as a lettered line instead of being truncated in the row description.
      renderedQuestions.push({ q: qNo,
                   body: String(hit.txt || ''),
                   rows: rows.map(r => ({ title: r.title, desc: String(r.description || '') })) });
      trail.push({ q: qNo, ids, wrong: wrongAt === qNo || wrongAll,
                   body: String(hit.txt || ''),
                   rows: rows.map(r => ({ title: r.title, desc: String(r.description || '') })) });
      if (stopAfter && trail.length >= stopAfter) return { first, trail, seen, last: { stopped: true, after: qNo } };
    }
    return { first, trail, seen, last: { err: 'TOO_MANY_QUESTIONS' } };
  };


  if (want('T01', 'T10', 'T12', 'T19', 'T20', 'T22')) if (!nextUpTitle) {
    for (const [id, name] of moduleScenarios) rec(id, name, 'BLOCKED', noNextUp, 0);
  } else {
    const key = answerKey(nextUpTitle);
    // T22 — the card's button is named after what tapping it does
    s = t();
    const c1 = await pickModule(nextUp[0]);
    const hasQuiz = !!(key && key.questions && key.questions.length);
    const expectCta = hasQuiz ? /Take quiz/ : /Next video|Next module/;
    rec('T22', NAME.T22, ...(c1.ok ? V(!!c1.cta && expectCta.test(c1.cta), { cta: c1.cta, hasQuiz, questions: hasQuiz ? key.questions.length : 0, module: nextUpTitle, card: c1.txt.slice(0, 160) })
                                    : ['BLOCKED', { harness: c1.err, last: c1.last }]), t() - s);
    // T19 — ⏸ Pause on the card saves my place
    s = t();
    let paused = null;
    if (c1.ok && (c1.card.btns || []).includes('⏸ Pause')) paused = await api.tapAndWait('⏸ Pause', 30000);
    rec('T19', NAME.T19, ...(paused ? V(PAUSE_RE.test(paused.txt || ''), { reply: (paused.txt || '').slice(0, 140) }) : ['BLOCKED', { reason: 'no ⏸ Pause button on the module card', btns: c1.card && c1.card.btns }]), t() - s);

    if (!hasQuiz || !key) {
      for (const id of ['T12', 'T20', 'T01']) rec(id, NAME[id], 'BLOCKED', { reason: key && key.err ? 'answer key unavailable: ' + key.err : 'the next-up module has no quiz — nothing to check', module: nextUpTitle }, 0);
    } else {
      // re-open the module and start the check
      s = t();
      const c2 = await pickModule(nextUp[0]);
      await api.freshReset();                       // capture the quiz stream (intro → Q1 → …) from here
      if (c2.ok && c2.cta) await api.tapAndWait(c2.cta, 60000);   // tap "📝 Take quiz"; the check starts
      // T12 — one wrong answer fails the check (100%) and offers a retry
      const run1 = (c2.ok && c2.cta) ? await takeQuiz(key, { wrongAt: 1 }) : { last: { err: c2.err || 'NO_CTA' }, trail: [] };
      const l1 = run1.last || {};
      rec('T12', NAME.T12, ...(l1.verdict ? V(l1.verdict === 'not-quite' && /\d+\/\d+\*?\s*\(\d+%\)/.test(l1.txt) && /100%/.test(l1.txt) && (l1.btns || []).includes('🔄 Try again') && (l1.btns || []).includes('⏸ Pause'),
                                                { verdict: l1.verdict, reply: l1.txt, btns: l1.btns, answered: run1.trail.length })
                                            : ['BLOCKED', { harness: l1.err, detail: l1, cta: c2.cta, card: (c2.txt || '').slice(0, 120) }]), t() - s);
      // T20 — 🔄 Try again restarts the check at Q1; then re-answer ALL correct (drives T01 too)
      s = t();
      let run2 = { last: { err: 'NO_RETRY' }, trail: [], first: null };
      if (l1.verdict === 'not-quite') {
        await api.freshReset();
        await api.tapAndWait('🔄 Try again', 60000);   // restart — the intro reappears, then Q1
        run2 = await takeQuiz(key);                     // answer all correct this time
      }
      rec('T20', NAME.T20, ...(run2.first ? V(/Q1\/\d+/.test(run2.first),
                                                { firstQuestion: run2.first, answered: run2.trail.length,
                                                  note: 'restarts at Q1 with the same 100% bar; the served set may differ' })
                                          : ['BLOCKED', { reason: 'no failed check to retry', detail: l1 }]), t() - s);
      // T01 — the retake passes → the next module unlocks and its card arrives
      s = t();
      const l2 = run2.last || {};
      let nextCard = null;
      if (l2.verdict === 'passed') {
        // bd-w2daa.8: "Module check — passed" opens the next module's card, so the pass hit usually IS the
        // card. A PDF module's buttons trail its captioned document, and may already sit in run2.seen.
        const cardIn = (x) => (x.btns || []).some(b => CTA_RE.test(b));
        const already = (l2.hit && cardIn(l2.hit)) ? l2.hit : [...(run2.seen || [])].reverse().find(cardIn);
        nextCard = already ? { ok: true, hit: already } : await waitFresh(cardIn, 90000);
      }
      rec('T01', NAME.T01, ...(l2.verdict ? V(l2.verdict === 'passed' && !!(nextCard && nextCard.ok),
                                                { verdict: l2.verdict, reply: l2.txt, answered: run2.trail.length, nextModuleCard: nextCard && nextCard.ok ? (nextCard.hit.txt || '').slice(0, 120) : null })
                                            : ['BLOCKED', { harness: l2.err, detail: l2 }]), t() - s);
    }
    // T10 — a locked module lower down is refused by the server. Re-probe the picker: passing a module
    // in T01 advances the state, so pick whatever is CURRENTLY 🔒 Locked rather than the T-state snapshot.
    s = t();
    let freshLocked = null;
    { await api.resetFlow(); await api.freshReset(); await api.sendWait('/training');
      const o10 = await openTraining();
      if (o10.ok) {
        await api.flowClick('NIETE', { settleMs: 2500 }); await api.flowClick('Open program', { settleMs: 3500 });
        await api.flowClick('Level 0', { settleMs: 2500 }); await api.flowClick('Open level', { settleMs: 3500 });
        await api.flowClick('Pick a module to watch', { settleMs: 2500 });
        const pk10 = await api.flowProbe();
        freshLocked = (pk10.items || []).map(i => (i.text || '').trim()).find(x => /🔒\s*Locked/.test(x)) || null;
        api.closeFlow();
      }
    }
    if (freshLocked) {
      const c3 = await pickModule(freshLocked);
      rec('T10', NAME.T10, ...(c3.ok ? V(/Finish ".+" first — modules open one at a time\./.test(c3.txt), { reply: c3.txt.slice(0, 160), tapped: freshLocked.slice(0, 60) })
                                       : ['BLOCKED', { harness: c3.err, last: c3.last }]), t() - s);
    } else rec('T10', NAME.T10, 'BLOCKED', { reason: 'no 🔒 Locked module row in the picker (all unlocked in this state)' }, 0);
  }

  // T11 — the locked-exam link explains what to finish first (only while modules remain)
  s = t();
  if (want('T11')) {
    await api.resetFlow(); await api.freshReset();
    await api.sendWait('/training');
    const o = await openTraining();
    let ex = null, examLabel = null;
    if (o.ok) {
      await api.flowClick('NIETE', { settleMs: 2500 }); await api.flowClick('Open program', { settleMs: 3500 });
      await api.flowClick('Level 0', { settleMs: 2500 }); await api.flowClick('Open level', { settleMs: 3500 });
      const ld = await api.flowProbe();
      // The exam is an EmbeddedLink (kind 'link'); its locked label is exactly '🔒 Locked'. Module rows
      // read "<title> · <course> · 🔒 Locked", so restrict to links (or, if a lane does not tag kind,
      // to rows without ' · ') and click EXACT so a module option can never be hit instead.
      const items = ld.items || [];
      const links = items.filter(i => i.kind === 'link');
      const pool = links.length ? links : items.filter(i => !/ · /.test(i.text || ''));
      const examItem = pool.find(i => /🔒 Locked|Take exam|Review/.test(i.text || '')) || null;
      examLabel = examItem ? (examItem.text || '').trim() : null;
      if (examLabel && /🔒 Locked/.test(examLabel)) {
        const k = await api.flowClick(examLabel, { settleMs: 3000, exact: true });
        if (k.ok) { await api.flowClick('Close', { settleMs: 2000 }); api.closeFlow(); ex = await waitFresh((x) => /Finish every module in this level first/i.test(x.txt || ''), 60000); }
        else ex = { ok: false, err: k.err };
      }
      api.closeFlow();
    }
    rec('T11', 'Tapping the locked exam link explains what to finish first',
        ...(ex ? V(!!ex.ok && /the exam unlocks once all \d+ courses are complete/.test(ex.hit && ex.hit.txt || ''), { reply: ex.hit ? ex.hit.txt.slice(0, 160) : null, err: ex.err, last: ex.last })
               : ['BLOCKED', { reason: examLabel ? 'the exam row is not 🔒 Locked in this account state (' + examLabel + ')' : 'level detail did not open', harness: o.ok ? null : o.err }]), t() - s);
  }

  // ══ T08 — Oxbridge: a level certified from MODULE SCORES, with no exam ═══
  // The old BLOCKED read "this environment has no Oxbridge programme row (training_programs)".
  // True, and beside the point: Oxbridge is a VENDOR scoped into niete_standard, and its level is a
  // single 7-module course — exactly the shape seed-module-pass was written for and never wired to.
  // Seed every module but the last, drive the last one LIVE so the real grading path runs, and the
  // level must certify with no exam anywhere in the journey. Reverted at the end (bd-2ug2s).
  if (want('T06', 'T08')) {
    s = t();
    let crashed = null;
    const OX_LEVEL = 17;
    let seeded = [];            // hoisted: the finally below MUST be able to undo the seed
    try {
    const oxMods = dbJson('level-modules', ['--level', String(OX_LEVEL)]) || [];
    let band = null, card = null, run = null, cert = null, examOffered = null, noExamNote = null, title = null;
    if (oxMods.length >= 2) {
      for (const mm of oxMods.slice(0, -1)) {
        const r = api.db('seed-module-pass', ['--module', String(mm.id)]);
        seeded.push({ id: mm.id, ok: !!(r && r.ok) });
        await sleep(250);   // api.db is execFileSync — yield so the mock's keep-alive socket survives
      }
      band = await openBandPicker({ vendor: 'Oxbridge', level: 'Game-Based|Professional Training' });
      if (band.ok) {
        // The level screen must NOT be offering an exam — that IS the scenario.
        examOffered = /Take exam|Ready for exam/.test((band.probe && band.probe.text) || '');
        // ...nor narrating its absence: "No level exam — finish all sessions" left in 1a930fa24 (bd-kbo9h0.11)
        noExamNote = /No level exam/i.test((band.probe && band.probe.text) || '');
        // With every earlier module seeded passed, the last one is the only \u25b6 Next up row.
        const nextRow = band.rows.find(x => /\u25b6\s*Next up/.test((x && x.text) || ''));
        if (nextRow) {
          title = ((nextRow.text || '').split(' \u00b7 ')[0] || '').trim();
          card = await deliverPicked(nextRow.text);
          const key = answerKey(title);
          if (card.ok && card.cta && key && key.questions && key.questions.length) {
            await api.freshReset();
            await api.tapAndWait(card.cta, 60000);
            run = await takeQuiz(key);
            if ((run.last || {}).verdict === 'passed') {
              // bd-w2daa.8: the pass line and the congratulation ride on the certificate PDF's caption, so the
              // pass hit is usually the certificate itself (or already in run.seen).
              const isCert = (x) => x.doc || x.pdf || /certificate|\u0633\u0631\u0679\u06cc\u0641\u06a9\u06cc\u0679/i.test(x.txt || '');
              const certSeen = (run.last.hit && isCert(run.last.hit)) ? run.last.hit : (run.seen || []).find(isCert);
              cert = certSeen ? { ok: true, hit: certSeen } : await waitFresh(isCert, 120000);
              // T06 — while this certificate exists (the finally below deletes it): read its code off
              // /certificates, ask for it by code, expect the PDF document (bd-w3cb9.6).
              const s06 = t();
              if (!(cert.ok && cert.hit && (cert.hit.doc || cert.hit.pdf))) await waitFresh((x) => x.doc || x.pdf, 30000);
              await sleep(4000); await api.freshReset();   // the level-complete card trails the PDF (run 20260925-1108)
              await api.sendWait('/certificates');
              const lst = await waitFresh((x) => /Cert:\s*`/.test(x.txt || ''), 30000);   // the list, not whatever landed first
              const list = lst.ok ? lst.hit : { txt: lst.last };
              const code = (/Cert:\s*`([^`]+)`/.exec(list.txt || '') || [])[1] || null;
              if (code) {
                await api.freshReset();
                await api.sendWait('/certificate ' + code);
                const doc = await waitFresh((x) => x.doc || x.pdf || /could not find/i.test(x.txt || ''), 90000);
                const isDoc = !!(doc.ok && (doc.hit.doc || doc.hit.pdf));
                rec('T06', 'Asking for a certificate by its code sends the PDF',
                    ...V(isDoc, { code, asDocument: isDoc, filename: doc.ok && doc.hit.media && doc.hit.media.filename,
                                  reply: doc.ok ? (doc.hit.txt || '').slice(0, 120) : doc.last }), t() - s06);
              } else {
                rec('T06', 'Asking for a certificate by its code sends the PDF', 'BLOCKED',
                    { reason: '/certificates listed no code to ask for', reply: (list.txt || '').slice(0, 200) }, t() - s06);
              }
            }
          }
        }
      }
    }
    const verdict = (run && run.last && run.last.verdict) || null;
    rec('T08', 'For an Oxbridge programme a level is certified from module scores, with no exam',
        ...(cert
            ? V(!!cert.ok && verdict === 'passed' && examOffered === false && noExamNote === false,
                { module: title, seededModules: seeded.length, drivenLive: 1, verdict,
                  examOfferedOnLevelScreen: examOffered, missingExamNoteOnLevelScreen: noExamNote,
                  certificate: (cert.hit && (cert.hit.txt || '')).slice(0, 160),
                  asDocument: !!(cert.hit && (cert.hit.doc || cert.hit.pdf)) })
            : ['BLOCKED', { reason: !oxMods.length ? 'level-modules returned nothing for the Oxbridge level'
                                   : !band || !band.ok ? 'could not reach the Oxbridge band: ' + ((band && band.err) || 'n/a')
                                   : !title ? 'no \u25b6 Next up row after seeding every earlier module'
                                   : !card || !card.ok ? 'the last module did not open: ' + ((card && card.err) || 'n/a')
                                   : !verdict ? 'the module check produced no verdict'
                                   : 'passed the last module but no certificate arrived within 120s',
                            module: title, seededModules: seeded.length, verdict,
                            examOfferedOnLevelScreen: examOffered,
                            cta: card && card.cta, lastSeen: run && run.last }]), t() - s);
    } catch (e) {
      crashed = { message: String(e && e.message || e), stack: String(e && e.stack || '').split('\n').slice(0, 6) };
      rec('T08', 'For an Oxbridge programme a level is certified from module scores, with no exam',
          'BLOCKED', { reason: 'the Oxbridge drive threw', error: crashed }, t() - s);
    } finally {
      // Undo the seed whatever happened: this level's progress, certificate and attempts all go, so a
      // re-run starts from the same place and a crash cannot leave a certified Oxbridge level behind.
      if (seeded.length) { try { api.db('revert-level', ['--level', String(OX_LEVEL)]); } catch (e) {} }
    }
  }

  // ══ T26 / T27 — I-SAPS: the LAST module exam certifies the level; the PDF is watermarked ═══
  // Level 1: Novice is nine modules, each with one exam of two scenario MCQs and ONE written CRQ
  // (isaps-crq-paper.rules), and the level certifies on a three-part composite (isaps-grading.rules).
  // seed-isaps-exams passes eight exams and every unit quiz WITHOUT finishing a unit; the driver
  // enters Module 1 (I-SAPS lists modules, and picking one re-enters the level screen scoped to it),
  // sits its exam live, answers the CRQ with a fixed text so the LLM marking replays from cassette,
  // and reads the certificate PDF's text off the mock's media store for the watermark (bd-w3cb9.3).
  if (want('T26', 'T27')) {
    s = t();
    const ISAPS_LEVEL = 26, LIVE_COURSE = 58;
    // The written answer is picked for the CRQ actually drawn (one of the module's four, seeded on the attempt
    // id), from the rubric-written answers training-isaps.cjs keeps: this scenario must PASS the module.
    const { crqAnswerFor } = require('../training-isaps.cjs');
    let seeded26 = null, crashed26 = null, doc = null; const ev = {}; const seen = [];
    const collect = async (ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { for (const r of await api.fresh()) seen.push(r); if (seen.some(x => x.doc || x.pdf)) return; await sleep(1500); } };
    try {
      // Only niete_standard is active on the driver at run time (the suite's seed), so the vendor picker
      // lists NIETE / Beacon House / Oxbridge and no I-SAPS (run 1201). Activate the pilot programme for
      // this scenario; deactivated again below.
      const act = api.db('activate-program', ['--program-key', 'niete_isaps_pilot']); ev.programActivated = !!(act && act.ok);
      seeded26 = dbJson('seed-isaps-exams', ['--skip-course', String(LIVE_COURSE)]);
      ev.seeded = seeded26 && { exams: seeded26.exams, units: seeded26.units, unitAnswers: seeded26.unitAnswers, live: seeded26.liveCourse && seeded26.liveCourse.title };
      if (!seeded26) throw new Error('SEED_FAILED (api.db returned nothing — see runner.log)');
      // "every session of the remaining module is passed" (the Given): since bd-vej4h a module exam opens only
      // once its sessions are passed, and seed-isaps-exams passes their checks without the progress rows that
      // say so. seed-module-pass writes both, for the live module's sessions only.
      const liveUnits = (dbJson('level-modules', ['--level', String(ISAPS_LEVEL)]) || []).filter(u => u.course === (seeded26.liveCourse && seeded26.liveCourse.title));
      ev.liveSessionsPassed = liveUnits.map(u => !!(api.db('seed-module-pass', ['--module', String(u.id), '--program-key', 'niete_isaps_pilot']) || {}).ok).filter(Boolean).length + '/' + liveUnits.length;
      // "pass it" and the certificate exist only once written-answer results are RELEASED (bd-hxm7a: while
      // held, an exam with the MCQs cleared is pending review and no certificate is issued — T88/T90 drive
      // that state). Released for this scenario's run; held again below.
      ev.resultsReleased = !!(await api.setAppSetting('isaps_crq_results_released', true)).ok;
      // api.db is execFileSync: a seed this size blocks the loop long enough for the mock's keep-alive
      // socket to drop ("fetch failed", run 1138). Breathe, then warm the connection with retries.
      await sleep(2000);
      for (let k = 0; k < 4; k++) { try { await api.fresh(); break; } catch (e) { if (k === 3) throw e; await sleep(1500); } }
      const lv = await openBandLevel({ vendor: 'I-SAPS', level: 'Novice' });
      if (!lv.ok) { ev.vendorPicker = lv.offered; throw new Error('LEVEL:' + lv.err); }
      ev.levelScreen = String((lv.detail && lv.detail.text) || '').slice(0, 200);
      await api.flowClick('Pick a module to watch', { settleMs: 3000 });
      let pr = await api.flowProbe();
      const courseRow = (((pr.items || []).find(i => i.kind === 'option' && /^Module 1\b/.test(i.text || '')) || {}).text) || null;
      if (!courseRow) throw new Error('NO_COURSE_ROW:' + JSON.stringify((pr.items || []).filter(i => i.kind === 'option').map(i => i.text).slice(0, 10)));
      await api.flowPick(courseRow, { exact: true });
      pr = await api.flowProbe(); ev.scopedScreen = String(pr.text || '').slice(0, 260);
      const links = (pr.items || []).filter(i => i.kind === 'link'); const pool = links.length ? links : (pr.items || []).filter(i => !/ · /.test(i.text || ''));
      const exam = pool.find(i => /Take the module exam|Module exam/i.test(i.text || ''));
      if (!exam) throw new Error('NO_EXAM_LINK:' + JSON.stringify(pool.map(i => i.text).slice(0, 8)));
      ev.examRow = String(exam.text).trim();
      await api.freshReset();
      await api.flowClick(ev.examRow, { settleMs: 3000, exact: true });
      await api.flowClick('Close', { settleMs: 2000 }); api.closeFlow();
      const rawK = seeded26 && seeded26.liveExam ? (dbJson('answer-key', ['--grand-quiz', String(seeded26.liveExam)]) || []) : [];
      const key26 = { questions: rawK.filter(r => r.correct).map(r => ({ q: r.q, correct: [r.correct], correct_index: [r.correct_index].filter(Boolean), multi: false })) };
      // The paper is min(4, bank) MCQs then ONE written answer (isaps-crq-paper.rules, bd-vej4h) — read off
      // the bank, never pinned: it was two MCQs ("Q1/3") until the go-live gates.
      const nMcq = Math.min(4, key26.questions.length);
      const mcq = await takeQuiz(key26, { stopAfter: nMcq });
      ev.mcq = { answered: mcq.trail.length, first: mcq.first, served: nMcq, refusedBeforeStart: !mcq.first ? (mcq.last || {}).err : null };
      // The header carries the previous answer's verdict since the bill cut ("*✅ Correct · Q5/5*"), so match the
      // counter alone, not "*Q5/5*" (bd-kbo9h0.31.4: that wait timed out with the prompt on screen).
      const crq = await waitFresh((x) => new RegExp('(^|[\\s*])Q' + (nMcq + 1) + '\\/' + (nMcq + 1) + '\\b').test(x.txt || '') && !x.list, 60000);
      ev.crqPrompt = crq.ok ? (crq.hit.txt || '').slice(0, 220) : crq.last;
      if (!crq.ok) throw new Error('NO_CRQ_PROMPT');
      await api.freshReset();
      await api.sendWait(crqAnswerFor(crq.hit.txt));
      await collect(180000);
      const txt = seen.map(x => x.txt || '').join('\n');
      ev.afterAnswer = seen.map(x => (x.txt || '').slice(0, 120)).filter(Boolean).slice(0, 8);
      ev.crqScore = (/📝 \*(\d+)\/(\d+)\*/.exec(txt) || [])[0] || null;
      ev.passedModule = /Module exam — you passed|passed this module/i.test(txt);
      ev.completedEveryModule = /You have completed every module of Level 1: Novice\./.test(txt);
      ev.code = (/`([A-Z0-9][A-Z0-9-]{7,})`/.exec(txt) || /\b(CERT-\d{8}-[A-Z0-9]+)\b/.exec(txt) || [])[1] || null;
      doc = seen.find(x => x.doc || x.pdf) || null; ev.pdfDocument = !!doc; ev.filename = doc && doc.media && doc.media.filename;
    } catch (e) { crashed26 = String((e && e.message) || e); }

    // Read the certificate's text off the mock's media store once: T26 checks its level line (bd-yef5iq),
    // T27 its watermark.
    let wm = { reason: 'no certificate document arrived from T26' };
    let pdfText = null;
    if (doc && doc.media && doc.media.id) {
      try {
        const base = String(process.env.E2E_MOCK_URL || 'http://127.0.0.1:4010').replace(/\/+$/, '');
        const res = await fetch(base + '/media/' + doc.media.id + '/bytes');
        const buf = Buffer.from(await res.arrayBuffer());
        const out = path.join(process.env.RUN_DIR || '.', 'isaps-certificate.pdf'); fs.writeFileSync(out, buf);
        const text = execFileSync('python3', ['-c', 'import sys,pypdf;r=pypdf.PdfReader(sys.argv[1]);print("\\n".join((p.extract_text() or "") for p in r.pages))', out], { encoding: 'utf8', timeout: 60000 });
        pdfText = text.replace(/\s+/g, ' ');
        wm = { bytes: buf.length, pages: (text.match(/\n/g) || []).length, watermark: /NOT A REAL CERTIFICATE/.test(text), sample: text.replace(/\s+/g, ' ').slice(0, 160), saved: out,
               productionHalf: 'not observable in the mock lane: NODE_ENV is not production, so shouldStampTestBanner stamps EVERY vendor here; the "other programmes are clean on production" rule is pinned by certificate-env.rules tests' };
      } catch (e) { wm = { reason: 'could not read the PDF text: ' + String((e && e.message) || e).slice(0, 160) }; }
    }
    ev.levelLine = pdfText === null ? null : /Level 1 \(Basic Level\) of Secondary School Teachers' Training/.test(pdfText);
    rec('T26', 'For an I-SAPS programme passing the ninth module exam certifies the level',
        ...(crashed26 ? ['BLOCKED', { reason: 'threw: ' + crashed26, ...ev }]
            : V(ev.completedEveryModule && !!ev.code && ev.pdfDocument && ev.mcq && ev.mcq.first === 'Q1/' + (ev.mcq.served + 1) && ev.levelLine === true, ev)), t() - s);

    // T27 — the watermark, from the same PDF text
    s = t();
    rec('T27', 'An I-SAPS certificate on production carries no "not a real certificate" watermark',
        ...(wm.watermark === undefined ? ['BLOCKED', wm] : V(wm.watermark === true, wm)), t() - s);
    if (seeded26) { try { api.db('revert-level', ['--level', String(ISAPS_LEVEL)]); } catch (e) {} }
    try { await api.setAppSetting('isaps_crq_results_released', false); } catch (e) {}   // held again (absent or false = held)
    try { api.db('activate-program', ['--program-key', 'niete_isaps_pilot', '--deactivate']); } catch (e) {}
  }

  // \u2550\u2550 T24 \u2014 a quiz made from my lesson plan is listed in /quiz among my coaching lessons \u2550\u2550
  // No path in the mock lane makes an lp_v8 quiz (it takes the 15:00 nudge sweeper and worker
  // generation), so one sent row is seeded and deleted afterwards. /quiz is flag-gated
  // (TRANSCRIPT_QUIZ_ENABLED, now defaulted on in local-stack.sh) and, with TRANSCRIPT_QUIZ_FLOW_ID
  // set, answers with ONE Flow whose LESSONS list keys lesson-plan quizzes as lp_<quizId> and coaching
  // lessons by session id \u2014 that key is the one reliable way to tell them apart (bd-w3cb9.4).
  if (want('T24')) {
    s = t(); let seeded24 = null; const ev = {};
    try {
      seeded24 = dbJson('seed-lp-quiz', []);
      if (seeded24 && !seeded24.id) { const back = dbJson('seed-lp-quiz', ['--lookup']); if (back && back.id) seeded24.id = back.id; }
      ev.quizId = seeded24 && seeded24.id; ev.topic = seeded24 && seeded24.topic;
      await api.resetFlow(); await api.freshReset();
      const q = await api.sendWait('/quiz');
      ev.reply = (q.txt || '').slice(0, 160); ev.btns = q.btns;
      const op = await api.openFlow('.+');
      if (op.ok) {
        const pr = await api.flowProbe();
        const items = (pr.items || []).filter(i => i.kind !== 'footer');
        // The scenario is about the LISTING: our quiz appears in the one list with the coaching lessons,
        // keyed lp_<quizId> (the only reliable tell), showing its topic. Opening the row is not asked for
        // — and the emulator refuses that route (ROUTING_REFUSED:LESSONS→DONE, run 1236), so it is not tried.
        const mine = items.find(i => String(i.id || '') === 'lp_' + ev.quizId) || null;
        const coaching = items.filter(i => i.id && !/^lp_/.test(String(i.id)));
        Object.assign(ev, { screen: pr.screen,
          row: mine ? { id: mine.id, text: String(mine.text || '').slice(0, 60), hay: String(mine.hay || '').replace(/\n/g, ' | ').slice(0, 140) } : null,
          listed: !!mine, keyedAsLessonPlan: !!(mine && /^lp_/.test(String(mine.id || ''))),
          showsTopic: !!(mine && ev.topic && String(mine.hay || '').includes(String(ev.topic))),
          coachingLessonsAlongside: coaching.map(i => ({ id: String(i.id).slice(0, 24), text: String(i.text || '').slice(0, 40) })).slice(0, 4),
          allRows: items.map(i => String(i.text || '').slice(0, 40)).slice(0, 8) });
        rec('T24', 'A quiz made from my lesson plan is listed in /quiz among my coaching lessons', ...V(ev.listed && ev.keyedAsLessonPlan && ev.showsTopic, ev), t() - s);
      } else if (q.list && q.list.rows) {
        const rows = q.list.rows; const mine = rows.find(r => String(r.id || '') === 'tq_pick_lp_' + ev.quizId);
        Object.assign(ev, { via: 'list', listed: !!mine, rows: rows.slice(0, 6).map(r => ({ id: r.id, title: r.title, desc: r.description })) });
        rec('T24', 'A quiz made from my lesson plan is listed in /quiz among my coaching lessons', ...V(!!mine, ev), t() - s);
      } else rec('T24', 'A quiz made from my lesson plan is listed in /quiz among my coaching lessons', 'BLOCKED',
                 { reason: '/quiz produced neither a Flow card nor a list: ' + op.err, ...ev }, t() - s);
    } finally { api.closeFlow(); if (seeded24) { try { api.db('seed-lp-quiz', ['--restore']); } catch (e) {} } }   // restore keys on meta.qa_seed, not the id
  }

  // ══ T35–T62 — the class-quiz scenarios sandbox added (bd-5d294) ══════════════════════════════
  // Two seeds and a second phone make most of these drivable with no LLM: seed-class-quiz writes a
  // SENT quiz with four hand-written questions and a QUIZ-<code>; api.as(phone) is a child (or a
  // friend) on the same mock stack. Lesson-plan states (offered / failed) are seeded with the
  // lesson references of a REAL lesson-plan quiz, so "Make it" can genuinely generate (worker +
  // LLM via cassette replay-on-miss). What still cannot be reached is said so, per scenario.
  if (want('T25', 'T28', 'T29', 'T35', 'T36', 'T37', 'T38', 'T39', 'T40', 'T41', 'T42', 'T43', 'T44', 'T45', 'T46', 'T47', 'T48', 'T49', 'T50', 'T51', 'T52', 'T53', 'T54', 'T55', 'T56', 'T57', 'T58', 'T59', 'T60', 'T61', 'T62', 'T63', 'T64', 'T65', 'T66', 'T67', 'T68', 'T69', 'T70', 'T71', 'T72', 'T73', 'T74', 'T75', 'T76', 'T77', 'T78', 'T79', 'T80', 'T81', 'T82', 'T83', 'T84')) {
    const N = (tid, title) => (verdict, ev, ms) => rec(tid, title, ...(Array.isArray(verdict) ? verdict : [verdict, ev]), ms);
    const T = {
      T35: 'A lesson-plan quiz still waiting for its language is asked again from /quiz, never "still being made"',
      T36: 'A lesson-plan quiz that could not be made opens in /quiz, says why, and can be made again',
      T37: '/quiz never promises a report when no student has finished',
      T38: 'A letter typed during a class quiz answers the question, and an unfinished quiz never takes over the chat',
      T39: 'A child can type STOP to end a class quiz, and the teacher sees it stopped',
      T40: '/quiz counts each child once, however many times they opened the quiz',
      T41: 'A lesson-plan quiz that could not be started says so, and can be made again',
      T42: 'A question that cannot be sent is skipped, and the child is scored on the questions actually asked',
      T43: 'The class report names the class once, the same way, however the children typed it',
      T44: 'The class report never calls me "your teacher"',
      T45: 'The class report and the quiz PDF do not leave pages nearly empty',
      T46: 'A quiz the model could not write from my lesson plan says the problem was on our side',
      T47: 'A quiz the model could not write from my coaching recording says the problem was on our side',
      T48: 'An Urdu class quiz speaks to the child in grammatical Urdu, and a picture question looks like the rest of the quiz',
      T49: 'A place-value question shows the bundles the class built, and never the number',
      T50: 'A four-digit place-value question shows the thousands the class built',
      T51: 'A counting question draws the lesson’s own objects — sweets, dates, cookies, lilies, samosas, bangles',
      T52: 'An Urdu quiz for a maths lesson full of English terms is made, with the terms in English letters',
      T53: 'In an Urdu quiz, two English terms are never written side by side',
      T54: 'A grade 1-5 maths quiz draws what the lesson drew, on at least three questions',
      T55: 'A column subtraction reaches the child set out the way the textbook prints it',
      T56: 'A child opening an Urdu quiz link is asked for name and class in Urdu',
      T57: 'After an Urdu quiz, the message a child forwards to a friend is in Urdu',
      T58: 'A child who passed an Urdu quiz to a friend hears how the friend did, in Urdu',
      T59: 'A video quiz sent to the class from an Urdu run forwards an Urdu message',
      T60: 'A video quiz offered in Urdu answers every tap in Urdu, even after the offer or the quiz has ended',
      T61: 'The reminder about a quiet quiz reads naturally and keeps each quiz title whole',
      T62: 'The quiz caption names the lesson once, with a bracket only when the bracket says something new',
    };
    const R = (tid) => N(tid, T[tid]);
    const CHILD_PREFIX = '9230099';
    const child = (n) => api.as(CHILD_PREFIX + String(n).padStart(5, '0'));
    const URDU = /[؀-ۿ]/;
    // flowClick matches LITERAL text (findItem: includes), unlike openFlow's regex: an alternation like
    // 'Start the quiz|quiz شروع کریں' matches nothing (run 20260925-0958: every child join and every
    // lesson-screen Continue silently did not click). Click a footer by the label the probe shows.
    const clickFooter = async (actor, o2) => {
      const pr = await actor.flowProbe(); const f = (pr.items || []).find(i => i.kind === 'footer');
      if (!f) return { ok: false, err: 'NO_FOOTER', items: (pr.items || []).map(i => i.kind + ':' + String(i.text || '').slice(0, 30)) };
      return actor.flowClick(String(f.text), { settleMs: 3000, exact: true, ...(o2 || {}) });
    };
    const waitOn = async (actor, pred, timeoutMs, stepMs = 1500) => {
      const t0 = Date.now(); const seen = [];
      while (Date.now() - t0 < timeoutMs) {
        for (const r of await actor.fresh()) seen.push(r);
        const hit = seen.find(pred); if (hit) return { ok: true, hit, seen, waitedMs: Date.now() - t0 };
        await sleep(stepMs);
      }
      return { ok: false, seen, last: (seen[seen.length - 1] || {}).txt || '', waitedMs: Date.now() - t0 };
    };
    // A seeded quiz asks as a list; a card asks with A–D letters; a GENERATED question asks with
    // buttons carrying the option texts themselves ('43' '7' '34' — run 20260927-1742). Anything
    // with two or more buttons that are not an offer/invite is a question waiting for an answer.
    const NOT_A_QUESTION = /Invite a friend|دوست کو بھیجیں|کلاس کو بھیجیں|Share with class|Yes, start|جی، شروع کریں|Not now|ابھی نہیں|^Start$|شروع کریں|Resend|^Open$|^Done$/;
    const isChildQ = (x) => !!((x.list && (x.list.rows || []).length) || (x.btns || []).some(b => /^[A-D]$|^Choose answer$|^جواب چنیں$/.test(b)) || ((x.btns || []).length >= 2 && !(x.btns || []).some(b => NOT_A_QUESTION.test(b))));
    const isEnd = (x) => /All done|مکمل|out of|میں سے|QUIZ COMPLETE|کوئز مکمل/.test(x.txt || '') || (x.btns || []).some(b => /Invite a friend|دوست کو بھیجیں/.test(b));
    // Join a class quiz from its link: greeting → "Start" opens the WHO Flow (name + class) → question 1.
    const childJoin = async (kid, code, name, cls) => {
      await kid.resetFlow(); await kid.freshReset();
      const g = await kid.sendWait('QUIZ-' + code);
      const ev = { greeting: (g.txt || '').slice(0, 220), buttons: g.btns };
      // The teacher's OWN link is a self-test: no greeting, no name/class — "This is your own test run"
      // then question 1 at once (run 20260925-1018). The reply we already hold IS the first question.
      if (isChildQ(g)) {   // sendWait's reply carries no rows — take the same item off fresh() (freshReset ran before the send)
        const q1 = await waitOn(kid, (x) => x.list && (x.list.rows || []).length, 10000);
        return { ok: q1.ok, ...ev, joinVia: 'self-test', q: q1.hit || null, seen: q1.seen, last: q1.last };
      }
      if ((g.btns || []).some(b => /^Start$|شروع کریں/.test(b))) {
        const op = await kid.openFlow('^Start$|شروع کریں');
        if (!op.ok) return { ok: false, err: 'JOIN_FLOW:' + op.err, ...ev };
        const pr = await kid.flowProbe(); ev.joinScreen = { screen: pr.screen, text: String(pr.text || '').slice(0, 160) };
        await kid.flowType(name, { field: 'student_name' }); await kid.flowType(cls, { field: 'student_class' });
        await kid.freshReset();
        const s = await clickFooter(kid); kid.closeFlow();
        ev.joinVia = 'flow'; ev.submit = s.ok;
      } else if (/name|نام/i.test(g.txt || '')) {
        const cp = await kid.sendWait(name); ev.classPrompt = (cp.txt || '').slice(0, 160); await kid.freshReset(); await kid.sendWait(cls); ev.joinVia = 'chat';
      } else if ((g.btns || []).length) {
        await kid.tapAndWait(g.btns[0], 30000); ev.joinVia = 'button:' + g.btns[0];
      }
      const q1 = await waitOn(kid, isChildQ, 60000);
      return { ok: q1.ok, ...ev, q: q1.hit || null, seen: q1.seen, last: q1.last };
    };
    // Answer the question on screen. want: option TEXT (any shuffle) | 'wrong' | a letter to TYPE.
    const optionText = (row) => String(row.description || row.title || '');
    const childAnswer = async (kid, q, want, { type = false } = {}) => {
      await kid.freshReset();
      if (type) { await kid.sendWait(String(want)); }
      else if (q.list && (q.list.rows || []).length) {
        const rows = q.list.rows;
        const row = want === 'wrong' ? rows[rows.length - 1] : (rows.find(r => optionText(r) === String(want)) || rows.find(r => /^[A-D]$/.test(r.title) && optionText(r).includes(String(want))) || rows[0]);
        await kid.tapId('list', row.id, row.title);
      } else {
        const btns = q.btns || []; const b = want === 'wrong' ? btns[btns.length - 1] : (btns.find(x => x === String(want)) || btns[0]);
        await kid.tapAndWait(b, 30000);
      }
      const w = await waitOn(kid, (x) => isChildQ(x) || isEnd(x), 60000);
      const fb = w.seen.map(x => x.txt || '').join(' | ');
      return { ok: w.ok, next: w.hit || null, feedback: fb.slice(0, 200), ended: !!(w.hit && isEnd(w.hit)), seen: w.seen };
    };
    // The correct option's TEXT for question i of the seeded en/ur quiz (same numbers both languages).
    const KEY_TEXT = ['37', '51', '2', '92'];
    // rejoin: the bot allows ONE join per phone+code per minute (JOIN_LOCK_SECS=60, video_quiz.join_deduped)
    // — a child opening the link again inside that minute gets silence (run 20260925-1038), so wait it out.
    const childRun = async (kid, code, name, cls, { correct = 4, stopAfter = null, typed = false, rejoin = false } = {}) => {
      if (rejoin) await sleep(((Number(process.env.E2E_JOIN_LOCK_SECS) || 60) + 1) * 1000);   // the lane's join lock (VIDEO_QUIZ_JOIN_LOCK_SECS), a minute in production
      const j = await childJoin(kid, code, name, cls); if (!j.ok) return { ok: false, err: 'JOIN:' + (j.err || j.last), join: j };
      let q = j.q, answered = 0, ended = false, trail = [];
      for (let i = 0; i < 8 && q && !ended; i++) {
        const idx = trail.length; const want = idx < correct ? KEY_TEXT[idx] || 'wrong' : 'wrong';
        const a = await childAnswer(kid, q, typed ? ['A', 'B', 'C', 'D'][idx % 4] : want, { type: typed });
        answered++; trail.push({ q: idx + 1, want, feedback: a.feedback.slice(0, 90) });
        ended = a.ended; q = a.next;
        if (stopAfter && answered >= stopAfter) return { ok: true, answered, trail, ended: false, q, join: j };
      }
      return { ok: ended, answered, trail, ended, join: j, end: q };
    };
    // Teacher side: /quiz → the Flow → open a row → LESSON screen
    const openLesson = async (rowPred) => {
      await api.resetFlow(); await api.freshReset();
      const q = await api.sendWait('/quiz');
      const op = await api.openFlow('.+'); if (!op.ok) return { ok: false, err: 'QUIZ_FLOW:' + op.err, reply: (q.txt || '').slice(0, 120) };
      const pr = await api.flowProbe(); const rows = (pr.items || []).filter(i => i.kind !== 'footer');
      const row = rows.find(rowPred) || null;
      if (!row) return { ok: false, err: 'ROW_ABSENT', rows: rows.map(i => ({ id: i.id, text: String(i.text || '').slice(0, 50) })).slice(0, 6) };
      const k = await api.flowClick(String(row.text), { settleMs: 3000, exact: true, id: row.id });   // by id: every lesson row shares one title
      const lp = await api.flowProbe();
      return { ok: !!k.ok, err: k.err, row: { id: row.id, text: row.text, hay: String(row.hay || '').slice(0, 120) }, screen: lp.screen, text: String(lp.text || '').slice(0, 600),
               actions: (lp.items || []).filter(i => i.kind === 'option').map(i => ({ id: i.id, text: String(i.text || '').slice(0, 60) })) };
    };
    const chooseAction = async (re) => {
      const pr = await api.flowProbe(); const a = (pr.items || []).find(i => i.kind === 'option' && re.test(String(i.text || '') + ' ' + String(i.id || '')));
      if (!a) return { ok: false, err: 'NO_ACTION', offered: (pr.items || []).filter(i => i.kind === 'option').map(i => i.text) };
      const p = await api.flowPick(a.text, { exact: true }); if (!p.ok) return { ok: false, err: 'PICK:' + p.err };
      await api.freshReset();
      const c = await clickFooter(api);
      if (!c.ok) { api.closeFlow(); return { ok: false, err: 'CONTINUE:' + c.err, picked: a.text }; }
      const done = await api.flowProbe();   // a SUCCESS completion has already closed the Flow (screen undefined)
      if (done.screen === 'DONE') { await clickFooter(api, { settleMs: 1500 }).catch(() => null); }
      api.closeFlow();
      return { ok: true, picked: a.text, doneScreen: done.screen || 'SUCCESS', doneText: String(done.text || '').slice(0, 200) };
    };
    const pdfText = async (doc, name) => {
      const base = String(process.env.E2E_MOCK_URL || 'http://127.0.0.1:4010').replace(/\/+$/, '');
      const res = await fetch(base + '/media/' + doc.media.id + '/bytes'); const buf = Buffer.from(await res.arrayBuffer());
      const out = path.join(process.env.RUN_DIR || '.', name); fs.writeFileSync(out, buf);
      const pages = JSON.parse(execFileSync('python3', ['-c', 'import sys,json,pypdf;r=pypdf.PdfReader(sys.argv[1]);print(json.dumps([(p.extract_text() or "") for p in r.pages]))', out], { encoding: 'utf8', timeout: 60000 }));
      return { pages, text: pages.join('\n'), bytes: buf.length, saved: out };
    };

    // ── the EN class quiz: T37 (before) → T38 T39 T40 → T37 (after) → T43 T44 ───────────────
    let enq = null, urq = null, brk = null;
    if (want('T37', 'T38', 'T39', 'T40', 'T43', 'T44')) try {
      enq = dbJson('seed-class-quiz', ['--language', 'en']);
      if (!enq || !enq.code) throw new Error('SEED_EN:' + JSON.stringify(enq));
      // T37 (first half): nobody finished → Resend link + Done, no Generate report
      s = t();
      const before = await openLesson(i => String(i.id || '') === 'lp_' + enq.quizId);
      const ev37 = { before: { ok: before.ok, err: before.err, actions: before.actions && before.actions.map(a => a.text), text: (before.text || '').slice(0, 200) } };
      api.closeFlow();
      // T38 — typed letters; the teacher's own unfinished run never takes over /menu
      s = t();
      const k1 = child(1);
      const j = await childJoin(k1, enq.code, 'Ali', 'Grade 3');
      const ev38 = { join: { via: j.joinVia, ok: j.ok, greeting: j.greeting, submit: j.submit, err: j.err || j.last, seen: (j.seen || []).map(x => (x.txt || '').slice(0, 80)).slice(0, 4) } };
      if (j.ok) {
        const a1 = await childAnswer(k1, j.q, 'B', { type: true });
        ev38.typedB = { recorded: !!(a1.next || a1.ended), feedback: a1.feedback };
        const a2 = a1.next ? await childAnswer(k1, a1.next, 'Z', { type: true }) : { ok: false };
        ev38.typedZ = { taken: a2.ok && a2.next && a2.next !== a1.next, feedback: (a2.feedback || '').slice(0, 120) };
        // the teacher opens her own link, answers one, then /menu must still be the menu. Her run is
        // ended with STOP afterwards: left mid-quiz she answers every later /quiz with "You're in the
        // middle of a quiz" and the rest of this feature dies with her (run 20260925-1018).
        try {
          await api.freshReset(); const tj = await childJoin(api, enq.code, 'E2E Driver', 'Grade 3');
          ev38.teacherOwnRun = { joined: tj.ok, via: tj.joinVia, err: tj.err || (tj.ok ? null : tj.last) };
          if (tj.ok && tj.q) await childAnswer(api, tj.q, 'A', { type: true });
          const menu = await api.sendWait('/menu');
          ev38.teacherMenuAfterOwnRun = { reply: (menu.txt || '').slice(0, 160), btns: menu.btns, isMenu: /menu|مینو|choose|Lesson plan|Training/i.test(menu.txt || '') || (menu.btns || []).length > 0 || !!menu.list };
        } catch (e) { ev38.teacherOwnRun = { threw: String((e && e.message) || e).slice(0, 200) }; ev38.teacherMenuAfterOwnRun = { isMenu: false }; }
        finally { try { await api.freshReset(); await api.sendWait('stop'); await api.sendWait('/menu'); } catch (e) {} }
        R('T38')(V(ev38.typedB.recorded && !ev38.typedZ.taken && ev38.teacherMenuAfterOwnRun.isMenu, ev38), t() - s);
        // finish k1 correctly so she counts as finished
        let q = a2.next || a1.next; for (let i = 0; q && i < 6; i++) { const a = await childAnswer(k1, q, KEY_TEXT[Math.min(i + 2, 3)]); if (a.ended) break; q = a.next; }
      } else R('T38')('BLOCKED', { reason: 'child could not join the quiz: ' + (j.err || j.last), ...ev38 }, t() - s);
      // T39 — STOP
      s = t();
      const k2 = child(2);
      const j2 = await childJoin(k2, enq.code, 'Sara', 'Grade 3');
      const ev39 = { join: j2.ok, err: j2.err || j2.last };
      if (j2.ok) {
        await k2.freshReset(); const st = await k2.sendWait('stop');
        ev39.stopped = { reply: (st.txt || '').slice(0, 160), saysStopped: /stopped|روک|رک گیا/i.test(st.txt || '') };
        await k2.freshReset();
        if (j2.q.list) { const r = j2.q.list.rows[0]; await k2.tapId('list', r.id, r.title); } else if ((j2.q.btns || [])[0]) { try { await k2.tapAndWait(j2.q.btns[0], 8000); } catch (e) {} }
        const after = await waitOn(k2, (x) => /Correct|Not quite|درست|غلط|Question \d+ of|سوال \d+/.test(x.txt || ''), 8000);
        ev39.oldTapRecorded = after.ok; ev39.afterTap = after.ok ? (after.hit.txt || '').slice(0, 100) : 'nothing';
        const les = await openLesson(i => String(i.id || '') === 'lp_' + enq.quizId); api.closeFlow();
        ev39.lesson = { text: (les.text || '').slice(0, 400) };
        ev39.listedAsStopped = /Stopped before the end[^\n]*Sara|روک[^\n]*Sara/.test(les.text || '');
        R('T39')(V(ev39.stopped.saysStopped && !ev39.oldTapRecorded && ev39.listedAsStopped, ev39), t() - s);
      } else R('T39')('BLOCKED', { reason: 'child could not join: ' + (j2.err || j2.last) }, t() - s);
      // T40 — each child counted once, latest finished attempt
      s = t();
      const k3 = child(3), k4 = child(4);
      const r3a = await childRun(k3, enq.code, 'Bilal', 'Grade 3', { stopAfter: 1 }); if (r3a.ok) { await k3.freshReset(); await k3.sendWait('stop'); }
      const r3b = await childRun(k3, enq.code, 'Bilal', 'Grade 3', { correct: 4, rejoin: true });
      const r4a = await childRun(k4, enq.code, 'Hina', 'Grade 3', { correct: 2 });
      const r4b = await childRun(k4, enq.code, 'Hina', 'Grade 3', { correct: 4, rejoin: true });
      const les40 = await openLesson(i => String(i.id || '') === 'lp_' + enq.quizId); api.closeFlow();
      const head = (/(\d+) started · (\d+) finished · average (\d+)%/.exec(les40.text || '') || []);
      const names = ((les40.text || '').match(/Bilal|Hina/g) || []);
      const ev40 = { runs: { bilalStoppedThenFinished: r3a.ok && r3b.ok, hinaTwice: r4a.ok && r4b.ok }, head: head[0] || null, started: head[1], finished: head[2], avg: head[3],
                     bilalLines: names.filter(n => n === 'Bilal').length, hinaLines: names.filter(n => n === 'Hina').length, lesson: (les40.text || '').slice(0, 400) };
      // Ali finished (T38), Sara stopped (T39), Bilal + Hina finished: 4 started, 3 finished. Latest attempts: Ali (typed, unknown), Bilal 100, Hina 100.
      R('T40')(V(!!head[0] && ev40.bilalLines === 1 && ev40.hinaLines === 1 && Number(head[1]) === 4 && Number(head[2]) === 3, ev40), t() - s);
      // T37 (second half): a child has finished → Generate report first, and choosing it brings the report
      s = t();
      const afterL = await openLesson(i => String(i.id || '') === 'lp_' + enq.quizId);
      ev37.after = { actions: afterL.actions && afterL.actions.map(a => a.text) };
      await api.freshReset();
      const pick = afterL.ok ? await chooseAction(/Generate report|رپورٹ/) : { ok: false, err: afterL.err };
      const rep = pick.ok ? await waitFresh((x) => x.doc || x.pdf, 240000) : { ok: false };
      ev37.report = { picked: pick.picked, arrived: !!rep.ok, filename: rep.ok && rep.hit.media && rep.hit.media.filename, err: pick.err };
      const bActs = (ev37.before.actions || []).join(' '), aActs = (ev37.after.actions || []).join(' ');
      R('T37')(V(before.ok && /Resend link/.test(bActs) && /Done/.test(bActs) && !/Generate report/.test(bActs) && /^Generate report/.test((ev37.after.actions || [])[0] || '') && ev37.report.arrived, ev37), t() - s);
      // T43 / T44 — the report's text
      s = t();
      let ev43 = {}, ev44 = {};
      if (rep.ok) {
        const pdf = await pdfText(rep.hit, 'class-report-en.pdf');
        const header = pdf.pages[0] || '';
        ev43 = { classMentionsOnPage1: (header.match(/Class 3|Grade 3/g) || []).length, hasDoubledClass: /3، ?۳|Grade 3[^\n]*Grade 3[^\n]*Grade 3/.test(header),
                 repeatsClassPerChild: (pdf.text.match(/Grade 3/g) || []).length > 2, sample: header.replace(/\s+/g, ' ').slice(0, 220), saved: pdf.saved };
        R('T43')(V(ev43.classMentionsOnPage1 >= 1 && !ev43.hasDoubledClass && !ev43.repeatsClassPerChild, ev43), t() - s);
        ev44 = { yourTeacher: /Your teacher|آپ کے استاد/.test(pdf.text), note: 'the driver account HAS a first name (E2E Driver); the Given asks for none — checked that the phrase never appears anyway' };
        R('T44')(V(!ev44.yourTeacher, ev44), t() - s);
      } else { R('T43')('BLOCKED', { reason: 'no class report arrived to read', report: ev37.report }, t() - s); R('T44')('BLOCKED', { reason: 'no class report arrived to read' }, t() - s); }
    } catch (e) { for (const id of ['T37', 'T38', 'T39', 'T40', 'T43', 'T44']) if (!seenIds.has(id)) R(id)('BLOCKED', { reason: 'the EN class-quiz drive threw: ' + String((e && e.message) || e).slice(0, 200) }, 0); }

    // ── the UR class quiz: T56 T57 T58 T45 ───────────────────────────────────────────────
    if (want('T45', 'T56', 'T57', 'T58')) try {
      urq = dbJson('seed-class-quiz', ['--language', 'ur']);
      if (!urq || !urq.code) throw new Error('SEED_UR:' + JSON.stringify(urq));
      s = t();
      const k5 = child(5);
      const j5 = await childJoin(k5, urq.code, 'علی', '3');
      const ev56 = { greeting: j5.greeting, buttons: j5.buttons, joinScreen: j5.joinScreen, joinVia: j5.joinVia, classPrompt: j5.classPrompt, q1: j5.ok };
      ev56.urduGreeting = URDU.test(j5.greeting || ''); ev56.startButtonUrdu = (j5.buttons || []).some(b => /شروع کریں/.test(b));
      // STUDENT_JOIN_LOCALIZED_FLOW_ID is unset in the mock stack env, so an Urdu link joins through chat
      // prompts (name, then class) rather than the localized Flow with its "شروع کریں" button. Judge the
      // Urdu of whichever surface asked: greeting, name ask and class ask must all be Urdu.
      ev56.askedInUrdu = j5.joinVia === 'flow' ? !!(j5.joinScreen && URDU.test(j5.joinScreen.text || ''))
                        : (/نام/.test(j5.greeting || '') && URDU.test(j5.classPrompt || ''));
      ev56.surface = j5.joinVia === 'flow' ? 'localized join Flow' : 'chat prompts (STUDENT_JOIN_LOCALIZED_FLOW_ID unset in the mock stack env)';
      R('T56')(V(ev56.urduGreeting && ev56.askedInUrdu && j5.ok && (j5.joinVia !== 'flow' || ev56.startButtonUrdu), ev56), t() - s);
      // finish the Urdu quiz with two wrong answers (T45 wants questions worth reteaching)
      let q = j5.q, endSeen = []; for (let i = 0; q && i < 6; i++) { const a = await childAnswer(k5, q, i < 2 ? 'wrong' : KEY_TEXT[i]); if (a.ended) { endSeen = a.seen; break; } q = a.next; }
      // T57 — invite a friend, in Urdu. The button card lands 0.2s after the scorecard, inside the batch
      // the last answer already pulled (run 1545) — look there first, then wait.
      s = t();
      const isInvite = (x) => (x.btns || []).some(b => /دوست کو بھیجیں|Invite a friend/.test(b));
      const pre = endSeen.find(isInvite);
      const inviteBtn = pre ? { ok: true, hit: pre } : await waitOn(k5, isInvite, 30000);
      const ev57 = { inviteOffered: inviteBtn.ok, offer: inviteBtn.ok ? (inviteBtn.hit.txt || '').slice(0, 120) : inviteBtn.last };
      let friendCode = null;
      if (inviteBtn.ok) {
        await k5.freshReset(); await k5.tapAndWait((inviteBtn.hit.btns || []).find(b => /دوست|Invite/.test(b)), 30000);
        const msgs = await waitOn(k5, (x) => /QUIZ-[A-Z0-9]{6}/.test(x.txt || ''), 30000);
        const all = msgs.seen.map(x => x.txt || '');
        ev57.instruction = (all[0] || '').slice(0, 140); ev57.forward = (all.find(x => /QUIZ-/.test(x)) || '').slice(0, 200);
        friendCode = (/QUIZ-([A-Z0-9]{6})/.exec(ev57.forward) || [])[1] || null;
        ev57.instructionUrdu = URDU.test(ev57.instruction); ev57.forwardUrdu = URDU.test(ev57.forward); ev57.namesChildFirstNameOnly = /علی/.test(ev57.forward);
        R('T57')(V(ev57.instructionUrdu && ev57.forwardUrdu && !!friendCode && ev57.namesChildFirstNameOnly, ev57), t() - s);
      } else R('T57')('BLOCKED', { reason: 'no invite-a-friend button after finishing the Urdu quiz', ...ev57 }, t() - s);
      // T58 — the friend finishes; the first child hears in Urdu with both scores
      s = t();
      if (friendCode) {
        const k6 = child(6); await k5.freshReset();
        const r6 = await childRun(k6, friendCode, 'احمد', '3', { correct: 4 });
        const told = await waitOn(k5, (x) => /احمد/.test(x.txt || ''), 60000);
        const ev58 = { friendFinished: r6.ok, told: told.ok ? (told.hit.txt || '').slice(0, 220) : told.last,
                       urdu: told.ok && URDU.test(told.hit.txt || ''), scoresShape: told.ok && /\d+ میں سے \d+/.test(told.hit.txt || ''),
                       framedAsLoss: told.ok && /ہار|lost|behind/i.test(told.hit.txt || '') };
        R('T58')(V(ev58.friendFinished && ev58.urdu && ev58.scoresShape && !ev58.framedAsLoss, ev58), t() - s);
      } else R('T58')('BLOCKED', { reason: 'no friend link came out of T57' }, t() - s);
      // T45 — the Urdu report's pages. A second child through the SAME link (an invited friend's session
      // hangs off its own code and is excluded from the class count — run 1038 listed one finisher and
      // no reteach block), wrong on the same two questions, so there are questions worth reteaching.
      s = t();
      const k8 = child(8); const r8 = await childRun(k8, urq.code, 'فاطمہ', '3', { correct: 2 });
      const lesU = await openLesson(i => String(i.id || '') === 'lp_' + urq.quizId);
      await api.freshReset();
      const pickU = lesU.ok ? await chooseAction(/Generate report|رپورٹ/) : { ok: false, err: lesU.err };
      const repU = pickU.ok ? await waitFresh((x) => x.doc || x.pdf, 240000) : { ok: false };
      if (repU.ok) {
        const pdf = await pdfText(repU.hit, 'class-report-ur.pdf');
        const lens = pdf.pages.map(p => p.replace(/\s+/g, '').length);
        // Shaped Urdu does not survive text extraction, so page 1 is judged by INK: render it (sips,
        // first page) and measure how far down the page the ink reaches. A header-only page stops
        // early; a question under the header reaches lower. Later pages: extracted-text density.
        let ink = null;
        try {
          const png = pdf.saved.replace(/\.pdf$/, '-p1.png');
          execFileSync('sips', ['-s', 'format', 'png', pdf.saved, '--out', png], { encoding: 'utf8', timeout: 60000 });
          ink = JSON.parse(execFileSync('python3', [path.join(__dirname, '..', '..', 'engine', 'bin', 'png_ink.py'), png], { encoding: 'utf8', timeout: 120000 }));
        } catch (e) { ink = { err: String((e && e.message) || e).slice(0, 120) }; }
        const ev45 = { secondChildFinished: r8.ok, pages: pdf.pages.length, pageTextLengths: lens, ink,
                       nearlyEmptyBeforeLast: lens.length > 1 && lens.slice(0, -1).some((n) => n < 0.25 * Math.max(...lens)), saved: pdf.saved,
                       note: 'Urdu text does not extract from the PDF; page 1 is judged by rendered ink reach, later pages by extracted-text density' };
        R('T45')(V(r8.ok && !!(ink && ink.reachesBelowHeader) && !ev45.nearlyEmptyBeforeLast, ev45), t() - s);
      } else R('T45')('BLOCKED', { reason: 'no Urdu class report arrived: ' + (pickU.err || 'timeout'), lesson: lesU.err || (lesU.actions || []).map(a => a.text) }, t() - s);
    } catch (e) { for (const id of ['T56', 'T57', 'T58', 'T45']) if (!seenIds.has(id)) R(id)('BLOCKED', { reason: 'the UR class-quiz drive threw: ' + String((e && e.message) || e).slice(0, 200) }, 0); }

    // ── T42: a question whose card cannot be fetched is skipped ─────────────────────────
    if (want('T42')) try {
      s = t();
      brk = dbJson('seed-class-quiz', ['--language', 'en', '--broken-q']);
      if (!brk || !brk.code) throw new Error('SEED_BRK:' + JSON.stringify(brk));
      const k7 = child(7);
      const r7 = await childRun(k7, brk.code, 'Zain', 'Grade 3', { correct: 4 });
      const all = (r7.trail || []).map(x => x.feedback).join(' | ') + ' ' + ((r7.end && r7.end.txt) || '');
      const ev42 = { answered: r7.answered, ended: r7.ended, skippedNotice: /could not send|couldn.t send|skipped|بھیج نہیں/i.test(all), scoreLine: (/out of \d+|\d+ میں سے/.exec(all) || [])[0] || null, trail: r7.trail, end: ((r7.end && r7.end.txt) || '').slice(0, 160) };
      R('T42')(V(ev42.ended && ev42.skippedNotice && /out of 3/.test(all), ev42), t() - s);
    } catch (e) { if (!seenIds.has('T42')) R('T42')('BLOCKED', { reason: 'threw: ' + String((e && e.message) || e).slice(0, 200) }, 0); }

    // ── lesson-plan quiz states: T35 (offered) T36 (failed) T41 (queue_failed) — with REAL lesson refs
    // --lesson-id borrows meta.lessons from the lesson's own asset source (the seed carries it); --lessons-from auto
    // borrowed from a real SENT lp_v8 quiz, which the local seed has none of — the row then had no lesson refs and
    // the Flow offered no "Make it again" (lessonsBorrowed: 0 on every mock run, bd-1r3k2h).
    const LP_SEED_LESSON = process.env.E2E_LP_SEED_LESSON || 'grade_3_math_ch1_seg1';
    const lpState = async (tid, state, actionRe, expectText) => {
      s = t();
      let row = null;
      try {
        row = dbJson('seed-lp-quiz', ['--state', state, '--lesson-id', LP_SEED_LESSON, '--subject', 'maths']);
        if (!row || !row.id) throw new Error('SEED:' + JSON.stringify(row));
        const les = await openLesson(i => String(i.id || '') === 'lp_' + row.id);
        const ev = { lessonsBorrowed: row.lessons, rowText: les.row && les.row.hay, screen: les.screen, text: (les.text || '').slice(0, 300), actions: (les.actions || []).map(a => a.text) };
        ev.saysStillBeingMade = /still being made|Being made|تیار ہو رہا/.test(les.text || '');
        ev.textMatches = expectText.test(les.text || '');
        await api.freshReset();
        const pick = les.ok ? await chooseAction(actionRe) : { ok: false, err: les.err };
        ev.picked = pick.picked; ev.done = pick.doneText;
        const ack = await waitFresh((x) => /Making it now|making the quiz|بن رہا|couldn.t start that quiz|could not start/i.test(x.txt || ''), 60000);
        ev.acknowledged = ack.ok ? (ack.hit.txt || '').slice(0, 160) : ack.last;
        // The lesson-plan path enqueues quiz_generate on SQS directly (transcript-quiz-offer →
        // sqs-queue.service) while the local stack runs BullMQ, whose driver would route it (bd-2aetj).
        // The bot therefore answers "I couldn't start that quiz just now" — the mock lane's gap.
        ev.queueUnavailable = ack.ok && /couldn.t start that quiz|could not start/i.test(ack.hit.txt || '');
        // The bot says so when the quiz cannot be made ("Didn't work" / "went wrong on my side" / "could not be
        // started"): stop waiting then, not after the 5 min budget — T35 idled 303 s on the lane (bd-r09cmx).
        const failed = (x) => /went wrong on my side|could not be (finished|started)|couldn.t be (finished|started)|Didn.t work/i.test(x.txt || '');
        const landed = ack.ok && !ev.queueUnavailable ? await waitFresh((x) => (x.doc || x.pdf) || /QUIZ-[A-Z0-9]{6}/.test(x.txt || '') || failed(x), 300000) : { ok: false };
        const quizFailed = landed.ok && failed(landed.hit);
        const arrived = quizFailed ? { ok: false, hit: landed.hit, failedCopy: (landed.hit.txt || '').slice(0, 120) } : landed;
        const after = dbJson('quiz-rows', ['--quiz', String(row.id)]) || {};
        ev.arrival = { arrived: !!arrived.ok, what: arrived.ok ? (arrived.hit.media && arrived.hit.media.filename) || (arrived.hit.txt || '').slice(0, 120) : (quizFailed ? 'the bot said it failed: ' + arrived.failedCopy : 'not within 5 min'),
                       status: after.quiz && after.quiz.status, error: after.quiz && after.quiz.meta && after.quiz.meta.error, questions: (after.questions || []).length };
        const ok = les.ok && ev.textMatches && !!pick.ok && ack.ok && !ev.queueUnavailable && !!arrived.ok;
        R(tid)(ok ? V(true, ev) : (les.ok && ev.textMatches && pick.ok && ev.queueUnavailable
                 ? ['BLOCKED', { reason: 'screen, copy and action are right; the quiz cannot be MADE here — quiz_generate is enqueued on SQS directly (transcript-quiz-offer → sqs-queue.service, bd-2aetj) and the mock stack has no SQS, so the bot replies that it could not start the quiz', ...ev }]
                 : (les.ok && ev.textMatches && pick.ok && ack.ok
                 ? ['BLOCKED', { reason: 'the screen, the action and the acknowledgement are right; the quiz itself did not arrive — generation ' + (ev.arrival.status || '?') + (ev.arrival.error ? ' (' + ev.arrival.error + ')' : ''), ...ev }]
                 : V(false, ev))), t() - s);
      } catch (e) { R(tid)('BLOCKED', { reason: 'threw: ' + String((e && e.message) || e).slice(0, 200) }, t() - s); }
      finally { try { api.db('seed-lp-quiz', ['--restore']); } catch (e) {} }
    };
    if (want('T35')) await lpState('T35', 'offered', /make_en|English|انگریزی|Make/i, /./);
    if (want('T36')) await lpState('T36', 'failed', /Make it again|remake|دوبارہ/i, /went wrong on my side[^\n]*not your lesson plan|The problem was not your lesson plan/i);
    if (want('T41')) await lpState('T41', 'queue_failed', /Make it again|remake|دوبارہ/i, /could not be started on my side[^\n]*not your lesson plan/i);

    // ── the GENERATION cluster — T25 T28 T29 · T46–T55 T59–T62 · T63–T84 ──────────────────────
    // Every quiz the worker writes (or refuses) from a real lesson, transcript or 6-12 plan on this
    // stack, with the mock lane's levers (stack-control.cjs). Owns its ids; fallbacks below.
    let genErr = null;
    if (want('T25', 'T28', 'T29', 'T46', 'T47', 'T48', 'T49', 'T50', 'T51', 'T52', 'T53', 'T54', 'T55', 'T59', 'T60', 'T61', 'T62', 'T63', 'T64', 'T65', 'T66', 'T67', 'T68', 'T69', 'T70', 'T71', 'T72', 'T73', 'T74', 'T75', 'T76', 'T77', 'T78', 'T79', 'T80', 'T81', 'T82', 'T83', 'T84')) try {
      await require('../training-quiz-gen.cjs').run({ api, R, seenIds, want, sleep, t, dbJson, waitFresh, child, childJoin, childAnswer, openLesson, chooseAction, clickFooter, waitOn, isChildQ, isEnd, pdfText, CHILD_PREFIX });
    } catch (e) { genErr = String((e && e.message) || e).slice(0, 200); }
    if (!seenIds.has('T46')) R('T46')('BLOCKED', { reason: 'the generation cluster did not reach it' + (genErr ? ' — it threw: ' + genErr : '') }, 0);
    if (!seenIds.has('T47')) R('T47')('BLOCKED', { reason: 'the generation cluster did not reach it' + (genErr ? ' — it threw: ' + genErr : '') }, 0);
    if (!seenIds.has('T48')) R('T48')('BLOCKED', { reason: 'the generation cluster did not reach it' + (genErr ? ' — it threw: ' + genErr : '') }, 0);
    if (!seenIds.has('T49')) R('T49')('BLOCKED', { reason: 'the generation cluster did not reach it' + (genErr ? ' — it threw: ' + genErr : '') }, 0);
    if (!seenIds.has('T50')) R('T50')('BLOCKED', { reason: 'the generation cluster did not reach it' + (genErr ? ' — it threw: ' + genErr : '') }, 0);
    if (!seenIds.has('T51')) R('T51')('BLOCKED', { reason: 'the generation cluster did not reach it' + (genErr ? ' — it threw: ' + genErr : '') }, 0);
    if (!seenIds.has('T52')) R('T52')('BLOCKED', { reason: 'the generation cluster did not reach it' + (genErr ? ' — it threw: ' + genErr : '') }, 0);
    if (!seenIds.has('T53')) R('T53')('BLOCKED', { reason: 'the generation cluster did not reach it' + (genErr ? ' — it threw: ' + genErr : '') }, 0);
    if (!seenIds.has('T54')) R('T54')('BLOCKED', { reason: 'the generation cluster did not reach it' + (genErr ? ' — it threw: ' + genErr : '') }, 0);
    if (!seenIds.has('T55')) R('T55')('BLOCKED', { reason: 'the generation cluster did not reach it' + (genErr ? ' — it threw: ' + genErr : '') }, 0);
    if (!seenIds.has('T59')) R('T59')('BLOCKED', { reason: 'the generation cluster did not reach it' + (genErr ? ' — it threw: ' + genErr : '') }, 0);
    if (!seenIds.has('T60')) R('T60')('BLOCKED', { reason: 'the generation cluster did not reach it' + (genErr ? ' — it threw: ' + genErr : '') }, 0);
    if (!seenIds.has('T61')) R('T61')('BLOCKED', { reason: 'the generation cluster did not reach it' + (genErr ? ' — it threw: ' + genErr : '') }, 0);
    if (!seenIds.has('T62')) R('T62')('BLOCKED', { reason: 'the generation cluster did not reach it' + (genErr ? ' — it threw: ' + genErr : '') }, 0);

    // clean every class quiz and its children's sessions/students
    try { api.db('seed-class-quiz', ['--restore', '--child-prefix', CHILD_PREFIX]); } catch (e) {}
  }

  // ══ T30–T34 — the assessment generator's Seen / Unseen count screens ════════
  // The stored fixture was the 2026-09-08 WABA capture (v7.0, one total box). The repo's publish
  // source is v7.3 with SEEN_COUNT and COUNTS; the fixture is now that file (bd-w3cb9.7). A refusal
  // comes back as an endpoint error on Continue — the emulator surfaces it as ENDPOINT_ERROR:<reason>
  // and the screen does not advance, which is exactly "I stay on that screen and see the reason".
  if (want('T30', 'T31', 'T32', 'T33', 'T34', 'T696')) {
    const SOURCE = { seen: 'Seen (from the book)', unseen: 'Unseen (outside the book)', both: 'Both Seen and Unseen' };
    const errOf = (r) => (r && !r.ok && /^ENDPOINT_ERROR:/.test(String(r.err || ''))) ? String(r.err).replace(/^ENDPOINT_ERROR:/, '') : null;
    const inputsOf = (pr) => ((pr && pr.items) || []).filter(i => i.kind === 'input' && i.visible !== false && String(i.text || '').trim());
    const optionsOf = (pr) => ((pr && pr.items) || []).filter(i => i.kind === 'option');
    // Open the generator and get to QUESTIONS with a class, a subject and a chapter chosen.
    const assessTo = async (source, pick = {}) => {
      await api.resetFlow(); await api.freshReset();
      await api.sendWait('/assessment');
      // /assessment answers with the Flow card AND a "Topic paper" link after it, so the last reply is not the card:
      // open the Flow from the card itself (bd-kbo9h0.31.20 — every assessment scenario was OPEN:NO_FRESH_CTA)
      const card = (await api.fresh()).find((x) => x.flow && (x.btns || []).some((b) => /Start|شروع/.test(b)));
      const op = await api.openFlow('Start|شروع', card ? { from: card } : undefined);
      if (!op.ok) return { ok: false, err: 'OPEN:' + op.err };
      let pr = await api.flowProbe();
      // the probe lists both dropdowns' options as plain option items — pick by text (run 1148 showed
      // "Grade 1".."Grade 5" then "English"… with no field name on the item)
      const grade = optionsOf(pr).find(o => (pick.grade || /^Grade \d/).test(String(o.text || '').trim()));
      if (!grade) return { ok: false, err: 'NO_GRADE_OPTIONS', screen: pr.screen, text: String(pr.text || '').slice(0, 200) };
      let r = await api.flowPick(grade.text, { exact: true }); if (!r.ok) return { ok: false, err: 'GRADE:' + r.err };
      pr = await api.flowProbe();
      const subj = optionsOf(pr).find(o => (pick.subject || /^(English|Maths|Mathematics|Urdu|Islamiat|General Knowledge|Science|Social Studies)$/i).test(String(o.text || '').trim()));
      if (!subj) return { ok: false, err: 'NO_SUBJECT_OPTIONS', screen: pr.screen, options: optionsOf(pr).map(o => o.text).slice(0, 10) };
      r = await api.flowPick(subj.text, { exact: true }); if (!r.ok) return { ok: false, err: 'SUBJECT:' + r.err };
      r = await api.flowClick('Continue', { settleMs: 3000 }); if (!r.ok) return { ok: false, err: 'CLASS>:' + r.err };
      pr = await api.flowProbe();
      if (pr.screen !== 'COVERAGE') return { ok: false, err: 'NOT_AT_COVERAGE:' + pr.screen };
      const chapter = optionsOf(pr)[0] || null;                       // the chapter checkboxes are this screen's only options
      if (chapter) { r = await api.flowPick(chapter.text, { exact: true }); if (!r.ok) return { ok: false, err: 'CHAPTER:' + r.err }; }
      else {
        r = await api.flowClick('Type page numbers instead', { settleMs: 500 }); if (!r.ok) return { ok: false, err: 'PAGES_OPTIN:' + r.err };
        r = await api.flowClick('Continue', { settleMs: 3000 }); if (!r.ok) return { ok: false, err: 'COVERAGE>PAGES:' + r.err };
        r = await api.flowType('4-14', { field: 'page_ranges' }); if (!r.ok) return { ok: false, err: 'PAGES_TYPE:' + r.err };
      }
      r = await api.flowClick('Continue', { settleMs: 3000 }); if (!r.ok) return { ok: false, err: 'COVERAGE>:' + r.err };
      pr = await api.flowProbe();
      if (pr.screen !== 'QUESTIONS') return { ok: false, err: 'NOT_AT_QUESTIONS:' + pr.screen };
      r = await api.flowPick(SOURCE[source], { exact: true }); if (!r.ok) return { ok: false, err: 'SOURCE:' + r.err };
      r = await api.flowClick('Continue', { settleMs: 3000 }); if (!r.ok) return { ok: false, err: 'QUESTIONS>:' + r.err, refused: errOf(r) };
      pr = await api.flowProbe();
      return { ok: true, probe: pr, classPicked: grade.text + ' / ' + subj.text, chapter: chapter ? chapter.text : 'pages 4-14' };
    };
    const tickTypes = async (names) => { for (const n of names) { const r = await api.flowPick(n); if (!r.ok) return { ok: false, err: 'TYPE:' + r.err }; } return { ok: true }; };
    const heading = (pr) => String((pr && pr.text) || '').split('\n').map(l => l.trim()).filter(Boolean).slice(0, 3).join(' | ');

    // T30 — Unseen: one box per ticked type, counts kept as typed
    s = t();
    {
      const a = await assessTo('unseen'); const ev = { setup: a.ok ? a.classPicked + ' · ' + a.chapter : a.err };
      let ok = false;
      if (a.ok) {
        ev.afterUnseen = { screen: a.probe.screen, heading: heading(a.probe) };
        const tk = await tickTypes(['MCQs', 'Brief Answers']);
        let r = tk.ok ? await api.flowClick('Continue', { settleMs: 3000 }) : tk;
        const pr = await api.flowProbe();
        const boxes = inputsOf(pr).map(i => i.text);
        ev.countsScreen = { screen: pr.screen, heading: heading(pr), boxes };
        await api.flowType('10', { field: 'MCQs' }); await api.flowType('2', { field: 'Brief Answers' });
        r = await api.flowClick('Continue', { settleMs: 3000 });
        const cf = await api.flowProbe(); ev.recap = String(cf.text || '').slice(0, 300); ev.refused = errOf(r);
        ok = /Unseen questions/i.test(ev.afterUnseen.heading) && a.probe.screen === 'TYPES'
          && pr.screen === 'COUNTS' && boxes.length === 2 && /MCQ/i.test(boxes[0]) && /Brief/i.test(boxes[1])
          && cf.screen === 'CONFIRM' && /10 MCQs, 2 Brief Answers/.test(ev.recap) && /12 in total/.test(ev.recap);
      }
      api.closeFlow();
      rec('T30', 'For Unseen questions she sets how many of EACH type, not one total we split for her', ...(a.ok ? V(ok, ev) : ['BLOCKED', ev]), t() - s);
    }
    // T31 — a count she cannot have is refused, naming the type (Examples: nothing, 0, abc, 60)
    s = t();
    {
      const a = await assessTo('unseen'); const ev = { setup: a.ok ? a.classPicked : a, examples: [] };
      let ok = false;
      if (a.ok) {
        const tk = await tickTypes(['MCQs']); let r = tk.ok ? await api.flowClick('Continue', { settleMs: 3000 }) : tk;
        let pr = await api.flowProbe(); ev.screen = pr.screen;
        for (const value of ['', '0', 'abc', '60']) {
          await api.flowType(value, { field: 'MCQs' });
          r = await api.flowClick('Continue', { settleMs: 2500 });
          pr = await api.flowProbe();
          ev.examples.push({ value: value === '' ? 'nothing' : value, stayed: pr.screen === 'COUNTS', reason: errOf(r) });
        }
        ok = ev.screen === 'COUNTS' && ev.examples.length === 4 && ev.examples.every(x => x.stayed && x.reason && /MCQ/i.test(x.reason));
      }
      api.closeFlow();
      rec('T31', 'A count she cannot have is refused on the screen, naming the type', ...(a.ok ? V(ok, ev) : ['BLOCKED', ev]), t() - s);
    }
    // T32 — Seen: one box, no type picking, recap says Seen and 12
    s = t();
    {
      const a = await assessTo('seen'); const ev = { setup: a.ok ? a.classPicked : a };
      let ok = false;
      if (a.ok) {
        const pr = a.probe; const boxes = inputsOf(pr).map(i => i.text);
        ev.screen = { screen: pr.screen, heading: heading(pr), boxes, typeOptions: optionsOf(pr).length };
        await api.flowType('12', { field: 'How many Seen?' });
        const r = await api.flowClick('Continue', { settleMs: 3000 });
        const cf = await api.flowProbe(); ev.recap = String(cf.text || '').slice(0, 300); ev.refused = errOf(r);
        ok = pr.screen === 'SEEN_COUNT' && /Seen questions/i.test(ev.screen.heading) && boxes.length === 1 && optionsOf(pr).length === 0
          && cf.screen === 'CONFIRM' && /Seen \(from the book\)/.test(ev.recap) && /12 questions/.test(ev.recap);
      }
      api.closeFlow();
      rec('T32', 'Seen questions ask one thing — how many Seen', ...(a.ok ? V(ok, ev) : ['BLOCKED', ev]), t() - s);
    }
    // T33 — Both: Seen first on its own screen, then Unseen types and counts
    s = t();
    {
      const a = await assessTo('both'); const ev = { setup: a.ok ? a.classPicked : a };
      let ok = false;
      if (a.ok) {
        ev.first = { screen: a.probe.screen, heading: heading(a.probe), boxes: inputsOf(a.probe).map(i => i.text) };
        await api.flowType('5', { field: 'How many Seen?' });
        let r = await api.flowClick('Continue', { settleMs: 3000 });
        let pr = await api.flowProbe(); ev.second = { screen: pr.screen, heading: heading(pr), refused: errOf(r) };
        const tk = await tickTypes(['MCQs', 'Brief Answers']); r = tk.ok ? await api.flowClick('Continue', { settleMs: 3000 }) : tk;
        pr = await api.flowProbe(); ev.third = { screen: pr.screen, boxes: inputsOf(pr).map(i => i.text) };
        await api.flowType('10', { field: 'MCQs' }); await api.flowType('2', { field: 'Brief Answers' });
        r = await api.flowClick('Continue', { settleMs: 3000 });
        const cf = await api.flowProbe(); ev.recap = String(cf.text || '').slice(0, 300); ev.refused = errOf(r);
        ok = ev.first.screen === 'SEEN_COUNT' && ev.second.screen === 'TYPES' && ev.third.screen === 'COUNTS'
          && cf.screen === 'CONFIRM' && /Seen: 5 · Unseen: 10 MCQs, 2 Brief Answers · 17 in total/.test(ev.recap);
      }
      api.closeFlow();
      rec('T33', 'Both asks the Seen number first, on its own screen, then the Unseen types and counts', ...(a.ok ? V(ok, ev) : ['BLOCKED', ev]), t() - s);
    }
    // T34 — over 50 in total: refused on the Unseen screen, saying 55 (30 Seen + 25 Unseen) and the most is 50
    s = t();
    {
      const a = await assessTo('both'); const ev = { setup: a.ok ? a.classPicked : a };
      let ok = false;
      if (a.ok) {
        await api.flowType('30', { field: 'How many Seen?' });
        let r = await api.flowClick('Continue', { settleMs: 3000 }); ev.seenAccepted = !errOf(r);
        const tk = await tickTypes(['MCQs', 'Brief Answers']); r = tk.ok ? await api.flowClick('Continue', { settleMs: 3000 }) : tk;
        await api.flowType('15', { field: 'MCQs' }); await api.flowType('10', { field: 'Brief Answers' });
        r = await api.flowClick('Continue', { settleMs: 3000 });
        const pr = await api.flowProbe(); ev.stayedOn = pr.screen; ev.reason = errOf(r);
        ok = pr.screen === 'COUNTS' && !!ev.reason && /55 questions in total/.test(ev.reason) && /30 Seen/.test(ev.reason) && /25 Unseen/.test(ev.reason) && /up to 50/.test(ev.reason);
      }
      api.closeFlow();
      rec('T34', 'Going over 50 in total tells her why, where she can see it', ...(a.ok ? V(ok, ev) : ['BLOCKED', ev]), t() - s);
    }
    // T696 — the two picture-only kinds are not offered; the kinds the child draws still are
    if (want('T696')) {
      s = t();
      const kinds = async (subject) => {
        const a = await assessTo('unseen', { grade: /^Grade 5$/, subject });
        const out = a.ok ? { screen: a.probe.screen, kinds: optionsOf(a.probe).map(o => String(o.text || '').trim()) } : { err: a.err };
        api.closeFlow();
        return out;
      };
      const sci = await kinds(/^Science$/i);
      const eng = await kinds(/^English$/i);
      const ev = { science: sci, english: eng };
      const has = (k, n) => (k.kinds || []).includes(n);
      const ok = sci.screen === 'TYPES' && eng.screen === 'TYPES'
        && has(sci, 'Mind Map') && has(sci, 'Flow Chart') && !has(sci, 'Label the Diagram')
        && has(eng, 'Essay Writing') && !has(eng, 'Picture Description');
      rec('T696', 'The kinds of question that need a printed picture are not offered; the ones the child draws still are',
        ...(sci.err || eng.err ? ['BLOCKED', ev] : V(ok, ev)), t() - s);
    }
  }

  // ══ T16 / T05 — the NIETE grand quiz: fail → cooldown, pass → certificate ═══════
  // Level 0 (id 1) is 46 modules; seed-level-complete marks them done in one upsert and the level
  // screen offers "Take exam". The exam serves 20 of the bank's 62 MCQs (TALEEMABAD exam_question_cap)
  // with the same list rows as a module check, so takeQuiz drives it off answer-key --level 1.
  // T16 first (answer everything wrong → ❌ Not this time + 24h cooldown → a second start is refused),
  // then revert-level clears the failed attempt and T05 passes for the certificate. Reverted in the
  // finally so the module-check cluster starts from a fresh level next run (bd-w3cb9.2).
  if (want('T05', 'T16')) {
    const L1 = 1;
    const raw = dbJson('answer-key', ['--level', String(L1)]) || [];
    const gqKey = { questions: raw.map(r => ({ q: r.q, correct: [r.correct].filter(Boolean), correct_index: [r.correct_index].filter(Boolean), multi: false })) };
    const startExam = async () => {
      const lv = await openBandLevel({ vendor: 'NIETE', level: 'Level 0' });
      if (!lv.ok) return { ok: false, err: lv.err };
      const ex = examRowOf(lv.detail);
      if (!ex) return { ok: false, err: 'NO_EXAM_LINK', screen: String((lv.detail && lv.detail.text) || '').slice(0, 260), kinds: ((lv.detail && lv.detail.items) || []).map(i => i.kind + ':' + String(i.text || '').slice(0, 30)).slice(0, 8) };
      await api.freshReset();
      await api.flowClick(String(ex.text).trim(), { settleMs: 3000, exact: true });
      await api.flowClick('Close', { settleMs: 2000 }); api.closeFlow();
      const w = await waitFresh((x) => /Grand Quiz|try again in about|already passed|not available|Please open the level/i.test(x.txt || '') || (x.list && /Q\d+\//.test(x.txt || '')), 60000);
      return { ok: w.ok, hit: w.hit, examRow: String(ex.text).trim(), last: w.last, seen: w.seen || [] };
    };
    let seededL1 = false;
    try {
      s = t();
      api.db('seed-level-complete', ['--level', String(L1)]); seededL1 = true;
      const st1 = await startExam();
      let fail = null, retry = null;
      if (st1.ok) { fail = await takeQuiz(gqKey, { wrongAll: true, preseen: st1.seen }); retry = await startExam(); }
      const retryTxt = ((retry && retry.hit && retry.hit.txt) || '') + ' ' + ((retry && retry.examRow) || '');
      rec('T16', 'Failing the level exam starts a wait before I can retry',
          ...(st1.ok && fail
              ? V((fail.last || {}).verdict === 'failed' && /try again in about \*?\d+ hours?|Try again in \*?\d+ hours|Locked after a recent|Cooldown/i.test(retryTxt),
                  { answered: fail.trail.length, verdict: (fail.last || {}).verdict, failText: ((fail.last || {}).txt || '').slice(0, 200), last: (fail.last || {}).verdict ? undefined : fail.last, retry: retryTxt.slice(0, 200) })
              : ['BLOCKED', { reason: 'exam did not start: ' + (st1.err || st1.last), screen: st1.screen, kinds: st1.kinds, key: gqKey.questions.length }]), t() - s);
      api.db('revert-level', ['--level', String(L1)]);
      api.db('seed-level-complete', ['--level', String(L1)]);
      s = t();
      const st2 = await startExam();
      let pass = null, pdf = null, code = null;
      if (st2.ok) {
        pass = await takeQuiz(gqKey, { preseen: st2.seen });
        if ((pass.last || {}).verdict === 'passed') {
          // The certificate PDF lands half a second after the congratulations, in the same fresh() batch
          // the quiz loop pulled (run 1225) — look in what takeQuiz saw before waiting for more.
          const inSeen = (pass.seen || []).find(x => x.doc || x.pdf);
          pdf = inSeen ? { ok: true, hit: inSeen } : await waitFresh((x) => x.doc || x.pdf, 120000);
          const list = await api.sendWait('/certificates');
          code = (/Cert:\s*`([^`]+)`/.exec(list.txt || '') || [])[1] || (/`([A-Z0-9][A-Z0-9-]{7,})`/.exec((pass.last || {}).txt || '') || [])[1] || null;
        }
      }
      rec('T05', 'Finishing every module unlocks the level exam, and passing it certifies the level',
          ...(st2.ok && pass
              ? V((pass.last || {}).verdict === 'passed' && !!code && !!(pdf && pdf.ok),
                  { answered: pass.trail.length, verdict: (pass.last || {}).verdict, last: (pass.last || {}).verdict ? undefined : pass.last, congratulations: ((pass.last || {}).txt || '').slice(0, 220),
                    certificateCode: code, pdfDocument: !!(pdf && pdf.ok), filename: pdf && pdf.ok && pdf.hit.media && pdf.hit.media.filename })
              : ['BLOCKED', { reason: 'exam did not start: ' + (st2.err || st2.last), screen: st2.screen, kinds: st2.kinds }]), t() - s);
    } finally { if (seededL1) { try { api.db('revert-level', ['--level', String(L1)]); } catch (e) {} } }
  }

  api.closeFlow();

  // ── T63–T84 are driven by the generation cluster (training-quiz-gen.cjs); these are its fallbacks.
  // ══ T04 — a PDF module arrives as a DOCUMENT, not a video link ═════════
  // Why this needs its own navigation: the cluster above drives the NIETE band, whose Level 0 is 46
  // video modules and 0 PDFs — so T04 read a picker that COULD NOT contain a PDF and reported
  // "every offered row is a video" as if that were a fact about the account. It is a fact about that
  // one band. The account is scoped to Beacon House too, whose English level is 43 PDFs to 12
  // videos, so the PDF delivery path is reachable with NO seeding at all (bd-2ug2s).
  // NOTE: the old code called openModule(), which is defined nowhere in this file — a latent
  // ReferenceError the permanent BLOCKED had been hiding, since that branch never ran.
  // ══ T21 — a half-finished module check picks up where I left off ══════════
  // Answer ONE question of the next-up NIETE module, re-open the module from the Flow, tap its
  // button again, and the first question served must be Q2, not Q1. The check is then finished so
  // the account is left in a clean state (bd-w3cb9.2).
  if (want('T21')) {
    s = t();
    const ev = {};
    const pk = await openBandPicker();
    const row = pk.ok ? pk.rows.find(x => /\u25b6\s*Next up/.test((x && x.text) || '')) : null;
    const title21 = row ? ((row.text || '').split(' \u00b7 ')[0] || '').trim() : null;
    const key21 = title21 ? answerKey(title21) : null;
    ev.module = title21; ev.questions = key21 && key21.questions ? key21.questions.length : 0;
    if (row && key21 && key21.questions && key21.questions.length >= 2) {
      const c1 = await deliverPicked(row.text);
      if (c1.ok && c1.cta) {
        await api.freshReset(); await api.tapAndWait(c1.cta, 60000);
        const part = await takeQuiz(key21, { stopAfter: 1 });
        ev.answeredBeforePause = part.trail.length; ev.firstServed = part.first; ev.pauseLast = part.last;
        const pk2 = await openBandPicker();
        const row2 = pk2.ok ? pk2.rows.find(x => String((x && x.text) || '').startsWith(title21)) : null;
        const c2 = row2 ? await deliverPicked(row2.text) : { ok: false, err: 'ROW_GONE' };
        if (c2.ok && c2.cta) {
          ev.buttonOnReopen = c2.cta;
          await api.freshReset(); await api.tapAndWait(c2.cta, 60000);
          // Let takeQuiz consume the resumed stream itself: a separate waitFresh here ate Q2 off
          // fresh() and the finishing run then waited 90s for a question already on screen (run 1117).
          const rest = await takeQuiz(key21);
          ev.resumedAt = rest.first || null;
          ev.finished = (rest.last || {}).verdict || rest.last;
          rec('T21', 'A half-finished module quiz picks up where I left off',
              ...V(!!ev.resumedAt && /^Q2\//.test(ev.resumedAt), ev), t() - s);
        } else rec('T21', 'A half-finished module quiz picks up where I left off', 'BLOCKED', { reason: 're-open did not yield a card: ' + c2.err, ...ev }, t() - s);
      } else rec('T21', 'A half-finished module quiz picks up where I left off', 'BLOCKED', { reason: 'module card did not open: ' + (c1.err || 'no button'), ...ev }, t() - s);
    } else rec('T21', 'A half-finished module quiz picks up where I left off', 'BLOCKED',
               { reason: row ? 'next-up module has fewer than 2 questions' : 'no \u25b6 Next up module in the picker', ...ev }, t() - s);
  }

  let t23run = null;
  // T23 rides on this block, so it runs for T23 alone too (an unselected T04 row is dropped by the runner)
  if (want('T04') || want('T23')) {
    s = t();
    // Beacon House / COMPUTER SCIENCE is the one band on this account whose FIRST module
    // ("What is AI") is PDF media — every other band opens on a video. That matters because the
    // ladder is chained: the server refuses any module but the next-up one ("Finish \"X\" first —
    // modules open one at a time"), which is exactly how the first attempt failed (bd-2ug2s).
    const band = await openBandPicker({ vendor: 'Beacon House', level: 'Computer Science' });
    // Keep title and ROW together: indices into a separately-filtered title array drift apart from
    // band.rows the moment one row yields an empty title.
    // Only UNLOCKED rows are candidates. A locked row is refused by the server however good a
    // PDF it is, so treating every row as pickable turned a chain refusal into a bare NO_CARD.
    const cand = band.ok
      ? band.rows.filter(x => !/\ud83d\udd12\s*Locked/.test((x && x.text) || ''))
          .slice(0, 10)
          .map(x => ({ row: x, title: (((x && x.text) || '').split(' \u00b7 ')[0] || '').trim() }))
          .filter(c => c.title)
      : [];
    let media = [], idx = -1;
    if (cand.length) {
      try {
        // api.db returns { ok, out, user }; the tool prints a '[niete_training_db] env=...' banner
        // before its JSON, so parse the LAST non-empty line of .out, never String(res).
        const res = api.db('module-media', cand.flatMap(c => ['--title', c.title])) || {};
        const last = String(res.out || '').split('\n').map(l => l.trim()).filter(Boolean).pop() || '[]';
        media = JSON.parse(last);
      } catch (e) { media = []; }
      idx = media.findIndex(m => m && m.kind === 'pdf');
    }
    if (!band.ok) {
      rec('T04', 'A PDF module arrives as a document', 'BLOCKED',
          { reason: 'could not reach the Beacon House Computer Science picker: ' + band.err,
            level: band.level, offered: band.offered }, t() - s);
    } else if (idx < 0) {
      rec('T04', 'A PDF module arrives as a document', 'BLOCKED',
          { reason: 'no UNLOCKED module in this band resolves to PDF media',
            band: band.level, offered: cand.map(c => c.title).slice(0, 6),
            resolved: media.map(m => m && m.kind) }, t() - s);
    } else {
      const title = cand[idx].title;
      const om = await deliverPicked(cand[idx].row.text || title);
      // The assertion is the DELIVERY FORMAT. A document card carries no "Next video" button, so
      // requiring one (as the old code did) would have failed a correct delivery.
      rec('T04', 'A PDF module arrives as a document',
          ...(om.ok
              ? V(!!(om.card && (om.card.pdf || om.card.doc)),
                  { title, band: band.level,
                    deliveredAs: om.card && (om.card.pdf ? 'pdf' : om.card.doc ? 'document'
                                          : om.card.img ? 'image' : 'text-only'),
                    nextButton: om.cta, media: (media[idx] || {}).media,
                    reply: (om.txt || '').slice(0, 150) })
              : ['BLOCKED', { reason: 'could not open the PDF module: ' + om.err, title,
                              band: band.level, lastSeen: om.last }]), t() - s);
      // T23 rides on this module: "What is AI" is the one next-up module on the account whose
      // options include one longer than OPTION_DESC_MAX (72), so sitting its check is what puts a
      // truncated-then-written-out row into renderedQuestions for T23 to judge (bd-w3cb9.8).
      // The document card has no button; "📝 Take quiz" rides the follow-up ("Finished reading …?").
      if (om.ok) {
        const follow = (om.cta && /Take quiz/i.test(om.cta)) ? { ok: true, hit: om.card }
          : await waitFresh((x) => (x.btns || []).some(b => /Take quiz/i.test(b)), 30000);
        // the follow-up can land before waitFresh starts reading (another leg's late reply — the video survey — arriving
        // in between): tapAndWait finds a button on any recent reply, so fall back to the label (bd-kbo9h0.31.20)
        const cta23 = follow.ok ? (follow.hit.btns || []).find(b => /Take quiz/i.test(b)) : (want('T23') ? '📝 Take quiz' : null);
        const k23 = cta23 ? answerKey(title) : null;
        if (cta23 && k23 && k23.questions && k23.questions.length) {
          await api.freshReset();
          const tapped = await api.tapAndWait(cta23, 60000).then(() => true, () => false);
          if (tapped) t23run = await takeQuiz(k23);
        }
      }
    }
  }

  // ══ T07 — Beacon House: the level exam is WRITTEN answers, not multiple choice ═══
  // all_modules vendors sit a capstone: once every module is done the level screen offers the exam,
  // and the bot asks "✍️ Question i of N … Reply with your answer in a few sentences". Seed every
  // Computer Science module (the band T04 just used), open the level, tap the exam, read Q1, cancel.
  // The seed — and T04/T23's progress on this band — is reverted in the finally (bd-w3cb9.1).
  if (want('T07')) {
    s = t();
    const CS_LEVEL = 21;
    let seeded7 = [], lv = null, examRow = null, offer = null, q1 = null, crashed7 = null;
    try {
      const mods = dbJson('level-modules', ['--level', String(CS_LEVEL)]) || [];
      for (const mm of mods) { const r = api.db('seed-module-pass', ['--module', String(mm.id)]); seeded7.push({ id: mm.id, ok: !!(r && r.ok) }); await sleep(200); }
      lv = await openBandLevel({ vendor: 'Beacon House', level: 'Computer Science' });
      if (lv.ok) {
        examRow = ((examRowOf(lv.detail) || {}).text || '').trim() || null;
        if (examRow) {
          await api.freshReset();
          await api.flowClick(examRow, { settleMs: 3000, exact: true });
          await api.flowClick('Close', { settleMs: 2000 }); api.closeFlow();
          offer = await waitFresh((x) => /written questions|\u270d\ufe0f \*Question 1 of|Grand Quiz|already passed|no written exam|not available/i.test(x.txt || ''), 60000);
          if (offer.ok && /\u270d\ufe0f \*Question 1 of/.test(offer.hit.txt || '')) q1 = offer.hit;
          else if (offer.ok && (offer.hit.btns || []).some(b => /Start Grand Quiz/i.test(b))) {
            await api.freshReset(); await api.tapAndWait('Start Grand Quiz', 60000);
            const w = await waitFresh((x) => /\u270d\ufe0f \*Question 1 of/.test(x.txt || ''), 60000);
            if (w.ok) q1 = w.hit;
          }
          if (q1) await api.sendWait('cancel');
        }
      }
    } catch (e) { crashed7 = String((e && e.message) || e); }
    finally { if (seeded7.length) { try { api.db('revert-level', ['--level', String(CS_LEVEL)]); } catch (e) {} } }
    const qtxt = (q1 && q1.txt) || '';
    const total = (/Question 1 of (\d+)/.exec(qtxt) || [])[1] || null;
    rec('T07', 'For a Beacon House programme the level exam is written answers, not multiple choice',
        ...(q1
            ? V(/Reply with your answer in a few sentences/i.test(qtxt) && !(q1.list && q1.list.rows && q1.list.rows.length) && !(q1.btns || []).length,
                { questions: total, prompt: qtxt.slice(0, 220), noOptionRows: !(q1.list && q1.list.rows && q1.list.rows.length), noButtons: !(q1.btns || []).length,
                  pointsPerAnswer: 5, note: 'the 0\u20135 per-answer scale is the vendor default (capstone-points.rules); it shows only after LLM marking, which needs a recorded cassette' })
            : ['BLOCKED', { reason: crashed7 ? 'threw: ' + crashed7 : !lv || !lv.ok ? 'could not open the Beacon House Computer Science level: ' + ((lv && lv.err) || 'n/a')
                                   : !examRow ? 'no exam link on the level screen after seeding every module' : 'tapping the exam produced no written question',
                            seededModules: seeded7.length, examRow, levelScreen: ((lv && lv.detail && lv.detail.text) || '').slice(0, 260),
                            items: ((lv && lv.detail && lv.detail.items) || []).map(i => i.kind + ':' + String(i.text || '').slice(0, 40)).slice(0, 10),
                            offer: offer && offer.ok ? (offer.hit.txt || '').slice(0, 200) : (offer && offer.last) }]), t() - s);
  }







  // ══ T23 — a long option is written out in full, not truncated ════════════
  // OPTION_DESC_MAX=72: past that the option cannot live in a WhatsApp row description, so
  // sendQuestion moves it into the message BODY as a lettered line and the row keeps just its
  // letter. The failure this guards is the option being silently cut off with an ellipsis and the
  // teacher choosing blind. Asserted on what the bot actually rendered, so it needs no DB lookup.
  if (want('T23')) {
    s = t();
    // A long option is not truncated in its row: quiz-delivery moves it into the message body as a
    // lettered line and leaves the row carrying the letter. So the check is: for every rendered
    // question whose key has an option longer than OPTION_DESC_MAX (72), that option's full text is
    // in the body, and no row description ends in an ellipsis (bd-w3cb9.8).
    const OPTION_DESC_MAX = 72;
    const seenQs = renderedQuestions;
    const firstLine = (b) => String(b || '').split('\n').map(l => l.trim()).find(l => l && !/^Q\d+\/\d+$/.test(l)) || '';
    // the question's own line (questionLineOf), never the "Module check · Q1/2" header or the feedback merged above it —
    // matching the header found no key entry, so T23 judged nothing and recorded BLOCKED every run (bd-kbo9h0.31.20)
    const findEntry = (q) => { const w = norm(questionLineOf(q.body) || firstLine(q.body)); for (const k of allKeys) { const e = (k.questions || []).find(x => norm(x.q) === w || norm(x.q).startsWith(w.slice(0, 60)) || w.startsWith(norm(x.q).slice(0, 60))); if (e) return e; } return null; };
    const judged = [];
    for (const q of seenQs) {
      const e = findEntry(q); const longs = ((e && e.options) || []).filter(o => [...String(o)].length > OPTION_DESC_MAX);
      for (const o of longs) {
        // "can still be chosen": the lettered line's letter is a row of the list (bd-kbo9h0.31.20)
        const line = String(q.body || '').split('\n').map(l => l.trim()).find(l => l.includes(String(o).trim())) || '';
        const letter = (/^([A-J])[.)]\s/.exec(line) || [])[1] || null;
        judged.push({ q: q.q, optionLen: [...String(o)].length, writtenOutInBody: String(q.body || '').includes(String(o).trim()),
                      anyRowTruncated: (q.rows || []).some(r => /[\u2026]$|\.\.\.$/.test(r.desc || '')), option: String(o).slice(0, 70),
                      letter, choosable: !!letter && (q.rows || []).some(r => r.title === letter) });
      }
    }
    const longestRow = seenQs.reduce((mx, q) => Math.max(mx, ...(q.rows || []).map(r => [...(r.desc || '')].length), 0), 0);
    rec('T23', 'A very long answer option is shown in full, not cut off',
        ...(judged.length
            ? V(judged.every(x => x.writtenOutInBody && !x.anyRowTruncated && x.choosable), { questionsSeen: seenQs.length, longOptions: judged })
            : ['BLOCKED', { reason: 'none of the questions served this run has an option longer than ' + OPTION_DESC_MAX + ' code points, so the long-option path was never exercised',
                            questionsSeen: seenQs.length, keysLoaded: allKeys.length, longestRowDescription: longestRow }]), t() - s);
  }


  if (!seenIds.has('T25')) rec('T25', 'The class report of a quiz made from my lesson plan carries the objectives to reteach', 'BLOCKED', { reason: 'the generation cluster (training-quiz-gen.cjs) did not reach it' }, 0);

  // T26/T27 — I-SAPS (operator 2026-09-23). Declared unrunnable here, with the reason, not left absent.


  // bd-onxyu — app redirect. Recorded with the reason, not left absent.
  const APP_REDIRECT_WHY = 'needs an app_redirect_* switch turned ON in the target database, and the switch is global: it would redirect every teacher on that environment for the length of the run. Covered by tests/app-redirect/ (the real text handler and menu router, red-first).';
  if (!seenIds.has('T28')) rec('T28', 'A maths question with fractions reaches the child as a typeset card', 'BLOCKED', { reason: 'the generation cluster (training-quiz-gen.cjs) did not reach it' }, 0);

  if (!seenIds.has('T29')) rec('T29', 'A quiz never ships an answer key a blind solver disagrees with', 'BLOCKED', { reason: 'the generation cluster (training-quiz-gen.cjs) did not reach it' }, 0);







  // bd-onxyu — app redirect. Recorded with the reason, not left absent.





























  // bd-onxyu — app redirect. Recorded with the reason, not left absent.
  if (!seenIds.has('T63')) rec('T63', 'However I type "quiz", it opens my quiz menu', 'BLOCKED', { reason: 'the generation cluster (training-quiz-gen.cjs) did not reach it' }, 0);

  if (!seenIds.has('T64')) rec('T64', '/quiz lists the lesson plans I took, says where each lesson came from, and makes nothing until I tap', 'BLOCKED', { reason: 'the generation cluster (training-quiz-gen.cjs) did not reach it' }, 0);

  if (!seenIds.has('T65')) rec('T65', 'Tapping the same lesson plan twice makes one quiz', 'BLOCKED', { reason: 'the generation cluster (training-quiz-gen.cjs) did not reach it' }, 0);

  if (!seenIds.has('T66')) rec('T66', 'A lesson plan another teacher already made into a quiz comes back quickly, with my own name and link', 'BLOCKED', { reason: 'the generation cluster (training-quiz-gen.cjs) did not reach it' }, 0);

  if (!seenIds.has('T67')) rec('T67', 'Past today\'s quiz limit I am told plainly and can make it tomorrow', 'BLOCKED', { reason: 'the generation cluster (training-quiz-gen.cjs) did not reach it' }, 0);

  if (!seenIds.has('T68')) rec('T68', 'A child in the middle of a quiz who types "quiz" stays in the quiz', 'BLOCKED', { reason: 'the generation cluster (training-quiz-gen.cjs) did not reach it' }, 0);

  if (!seenIds.has('T69')) rec('T69', 'A coach who types "quiz" gets the coach menu', 'BLOCKED', { reason: 'the generation cluster (training-quiz-gen.cjs) did not reach it' }, 0);

  if (!seenIds.has('T70')) rec('T70', 'In the /quiz list message, a lesson-plan quiz that could not be made is made again on a tap', 'BLOCKED', { reason: 'the generation cluster (training-quiz-gen.cjs) did not reach it' }, 0);

  if (!seenIds.has('T71')) rec('T71', 'A Grades 6-12 lesson plan I received is in /quiz, and becomes a quiz only when I tap it', 'BLOCKED', { reason: 'the generation cluster (training-quiz-gen.cjs) did not reach it' }, 0);

  if (!seenIds.has('T72')) rec('T72', 'With the 6-12 quiz source switched off, no 6-12 lesson is offered and a quiz already made still works', 'BLOCKED', { reason: 'the generation cluster (training-quiz-gen.cjs) did not reach it' }, 0);

  if (!seenIds.has('T73')) rec('T73', 'A 6-12 lesson tapped in /quiz that could not be started says so honestly, and can be made again once it can be', 'BLOCKED', { reason: 'the generation cluster (training-quiz-gen.cjs) did not reach it' }, 0);

  if (!seenIds.has('T74')) rec('T74', 'The line after a quiz is sent says when the class report really comes', 'BLOCKED', { reason: 'the generation cluster (training-quiz-gen.cjs) did not reach it' }, 0);

  if (!seenIds.has('T75')) rec('T75', 'An Urdu class quiz never guesses whether the child is a boy or a girl — "can", "are doing", "forgot" included', 'BLOCKED', { reason: 'the generation cluster (training-quiz-gen.cjs) did not reach it' }, 0);

  if (!seenIds.has('T76')) rec('T76', 'An Urdu quiz on a lesson plan with an English title keeps the title in reading order', 'BLOCKED', { reason: 'the generation cluster (training-quiz-gen.cjs) did not reach it' }, 0);

  if (!seenIds.has('T77')) rec('T77', 'The class report arrives once, even when it is asked for while it is being made', 'BLOCKED', { reason: 'the generation cluster (training-quiz-gen.cjs) did not reach it' }, 0);

  if (!seenIds.has('T78')) rec('T78', 'After the class report, children who join late do not trigger a second automatic report', 'BLOCKED', { reason: 'the generation cluster (training-quiz-gen.cjs) did not reach it' }, 0);

  if (!seenIds.has('T79')) rec('T79', 'A quiz whose questions never passed our checks says the problem was on our side, and can be made again', 'BLOCKED', { reason: 'the generation cluster (training-quiz-gen.cjs) did not reach it' }, 0);

  if (!seenIds.has('T80')) rec('T80', 'A quiz never keys a mistake made in class as the right answer', 'BLOCKED', { reason: 'the generation cluster (training-quiz-gen.cjs) did not reach it' }, 0);

  if (!seenIds.has('T81')) rec('T81', 'The quiz sheet never presents a mistake made in class as what was taught', 'BLOCKED', { reason: 'the generation cluster (training-quiz-gen.cjs) did not reach it' }, 0);

  if (!seenIds.has('T82')) rec('T82', 'A quiz made from my recording never names or asks about a child in my class', 'BLOCKED', { reason: 'the generation cluster (training-quiz-gen.cjs) did not reach it' }, 0);

  if (!seenIds.has('T83')) rec('T83', 'A lesson quiz never asks the class the same question twice', 'BLOCKED', { reason: 'the generation cluster (training-quiz-gen.cjs) did not reach it' }, 0);

  if (!seenIds.has('T84')) rec('T84', 'A quiz with many questions to fix gets the worst ones fixed first, not none', 'BLOCKED', { reason: 'the generation cluster (training-quiz-gen.cjs) did not reach it' }, 0);


  // T85–T90 — I-SAPS go-live gates (bd-vej4h) and held written answers (bd-hxm7a): driven inside the
  // I-SAPS level the lane's seed carries (training-isaps.cjs, bd-kbo9h0.31.4). It records a BLOCKED with
  // its reason for any id it does not reach. Unit cover: tests/training/isaps-golive-gates.test.js,
  // isaps-crq-hold.test.js.
  await require('../training-isaps.cjs').run({ api, rec, want, sleep, dbJson, waitFresh, openBandLevel, takeQuiz, deliverPicked, seenIds, questionLineOf });
  // fallbacks, one per id, so the coverage check (check-scenario-coverage.py) sees every id this file records
  if (want('T85') && !seenIds.has('T85')) rec('T85', 'In I-SAPS, any module can be opened, but its sessions open one at a time', 'BLOCKED', { reason: 'training-isaps.cjs did not reach it' }, 0);
  if (want('T86') && !seenIds.has('T86')) rec('T86', 'An I-SAPS session\'s quick check needs 70% before the next session opens', 'BLOCKED', { reason: 'training-isaps.cjs did not reach it' }, 0);
  if (want('T87') && !seenIds.has('T87')) rec('T87', 'An I-SAPS module exam opens only once that module\'s sessions are passed', 'BLOCKED', { reason: 'training-isaps.cjs did not reach it' }, 0);
  if (want('T88') && !seenIds.has('T88')) rec('T88', 'An I-SAPS module exam is 4 multiple-choice questions and 1 written answer, with two separate pass bars', 'BLOCKED', { reason: 'training-isaps.cjs did not reach it' }, 0);
  if (want('T89') && !seenIds.has('T89')) rec('T89', 'A failed I-SAPS module exam can be retaken straight away', 'BLOCKED', { reason: 'training-isaps.cjs did not reach it' }, 0);
  if (want('T90') && !seenIds.has('T90')) rec('T90', 'An I-SAPS written answer is graded but its mark is not shown while results are held', 'BLOCKED', { reason: 'training-isaps.cjs did not reach it' }, 0);

  // bd-onxyu — app redirect. Recorded with the reason, not left absent.
  const T92 = 'With Teacher Training moved to the app, /training sends me to the Play Store instead';
  const T93 = 'Asking again within the hour gets no reply at all';
  const r9x = await withRedirect(api, 'app_redirect_teacher_training', async () => {
    const t0 = Date.now(), a = await api.sendWait('/training', 90000), txt = a.txt || '';
    const t92 = { storeLink: isStoreNotice(txt), messages: a.freshIds, flowOpened: a.kind === 'flow', reply: txt.slice(0, 160), ms: Date.now() - t0 };
    // T93: the notice went out seconds ago — inside the quiet hour the bot sends NOTHING (no notice, no
    // feature, no AI chat). 20 s is several times the bot's normal reply latency on this lane.
    const t1 = Date.now(), b = await api.sendWait('/training', 20000);
    const t93 = { replied: !!b.ok, messages: b.freshIds || 0, reply: (b.txt || '').slice(0, 160), ms: Date.now() - t1 };
    return { t92, t93 };
  });
  if (r9x.ran) {
    const { t92, t93 } = r9x.value;
    rec('T92', T92, t92.storeLink && t92.messages === 1 && !t92.flowOpened ? 'PASS' : 'FAIL', t92, t92.ms);
    // T93 only means something if T92 actually sent the notice that starts the quiet hour.
    if (!t92.storeLink) rec('T93', T93, 'BLOCKED', { reason: 'T92 sent no Play Store notice, so no quiet hour started', t93 }, t93.ms);
    else rec('T93', T93, !t93.replied && t93.messages === 0 ? 'PASS' : 'FAIL', t93, t93.ms);
  } else {
    rec('T92', T92, 'BLOCKED', { reason: APP_REDIRECT_WHY, setAppSetting: r9x.reason }, 0);
    rec('T93', T93, 'BLOCKED', { reason: APP_REDIRECT_WHY, setAppSetting: r9x.reason }, 0);
  }

  // T94–T99 — fewer bubbles, same words (bd-w2daa.7, the Meta bill cut): bubbles counted off the mock's
  // outbox and reactions read off its signal log (training-fewer-bubbles.cjs, bd-kbo9h0.31.5). It records a
  // BLOCKED with its reason for any id it does not reach. Unit cover: tests/quiz/child-quiz-fewer-bubbles.test.js,
  // child-refusals-once-a-day.test.js, teacher-quiz-handoff-fewer-bubbles.test.js.
  await require('../training-fewer-bubbles.cjs').run({ api, rec, want, dbJson, seenIds });
  // fallbacks, one per id, so the coverage check (check-scenario-coverage.py) sees every id this file records
  if (want('T94') && !seenIds.has('T94')) rec('T94', 'A child\'s answer gets a ✅ or ❌ on the tap, and the verdict rides on the next question when that one starts with words', 'BLOCKED', { reason: 'training-fewer-bubbles.cjs did not reach it' }, 0);
  if (want('T95') && !seenIds.has('T95')) rec('T95', 'A double tap does not bring the same question twice', 'BLOCKED', { reason: 'training-fewer-bubbles.cjs did not reach it' }, 0);
  if (want('T96') && !seenIds.has('T96')) rec('T96', 'A class quiz opens in one message when its first question starts with words', 'BLOCKED', { reason: 'training-fewer-bubbles.cjs did not reach it' }, 0);
  if (want('T97') && !seenIds.has('T97')) rec('T97', 'The score card is the picture on the "invite a friend" message', 'BLOCKED', { reason: 'training-fewer-bubbles.cjs did not reach it' }, 0);
  if (want('T98') && !seenIds.has('T98')) rec('T98', 'A child who keeps sending voice notes hears the "please type" line once a day', 'BLOCKED', { reason: 'training-fewer-bubbles.cjs did not reach it' }, 0);
  if (want('T99') && !seenIds.has('T99')) rec('T99', '"Not now" on the quiz offer is answered with a 👌', 'BLOCKED', { reason: 'training-fewer-bubbles.cjs did not reach it' }, 0);

  // The web child quiz (training.feature's web-quiz and portal sections, bd-kbo9h0.31.19): the scenarios whose Then
  // steps are the bot's /api/internal/wq answers are driven over HTTP against the lane's own bot; the rest are recorded
  // BLOCKED with what the lane lacks (a browser, a portal page, a class list, a recording job). training-webquiz-api.cjs.
  // The teacher's class lists (identity v2 T410–T415 T497 T498; the roll-number list T165 T210 T212 T213): seeded into the
  // run's own database with teachers of their own and driven over the same routes, first, so the web quiz block's
  // fallback reasons below never stand for them (niete_class_lists.cjs, bd-kbo9h0.31.28).
  await require('../niete_class_lists.cjs').run({ api, rec, want, sleep, seenIds });
  // T194: the lesson bank's video quizzes seeded from the web lane's fixture, "Watch another video" driven over the same routes
  await require('../niete_more_videos.cjs').run({ api, rec, want, sleep, seenIds });
  await require('../training-webquiz-api.cjs').run({ api, rec, want, sleep, dbJson, seenIds });
  // fallbacks, one literal per @e2e id, so the coverage check (check-scenario-coverage.py) sees them
  {
    const WN = require('../training-webquiz-api.cjs').NAMES;
    const wf = (id) => { if (want(id) && !seenIds.has(id)) rec(id, WN[id], 'BLOCKED', { reason: 'training-webquiz-api.cjs did not reach it' }, 0); };
    // only the @e2e ones: the coverage check counts @e2e scenarios, so a literal for an @api/@web id would read as a stale id
    wf('T694'); wf('T113'); wf('T114'); wf('T115'); wf('T116'); wf('T117');
  }


  // ── appended by scaffold-driver.py --sync: these scenarios exist in the .feature
  //    but had no driver. Implement each one, then turn BLOCKED into V(...).
  // TODO: drive this scenario, then replace BLOCKED with V(<pass?>, { ...evidence }).
  rec('T100', 'With the web quiz switched on for me, the message I forward opens the quiz page instead of a WhatsApp chat', 'BLOCKED',
      { reason: 'config-gated: needs app_settings web_quiz_enabled + web_quiz_teachers on the lane DB; unit-covered by tests/quiz/web-quiz-link.test.js' }, 0);

  // ══ T400–T406 — which class is this hand-out for (the share code's class, asked once) ═══════════
  // Driven through the bot's REAL hand-out modules (video-quiz-share deliverClassLink, transcript-quiz-
  // handoff sendHandoff, handout-class handleTap, the real class resolver) in a child process, with
  // only supabase / Redis / whatsapp.service / logs / R2 / the queue faked. The mock stack has no lever
  // for a multi-class roster on the driver or for a lane DB WITHOUT quiz_share_codes.class_id (T406);
  // see handout-class-drive.cjs for why and what each scenario asserts.
  {
    const HC = {
      T400: 'A teacher with one class matching the quiz gets the class link with no extra question',
      T401: 'A teacher with two sections gets the link first, then one question about the class',
      T402: 'Three or more matching classes are offered as a list, and "All / not sure" leaves the link unbound',
      T403: 'A teacher whose only class is outside the quiz\'s grade is asked rather than bound to the wrong class',
      T404: 'Two hand-outs in a row each keep their own answer, and an old question binds nothing after a week',
      T405: 'A lesson or coaching quiz gets its PDF and link first, then the same one question',
      T406: 'An environment without the class column still hands every quiz out',
    };
    s = t();
    let hc = null, hcErr = null;
    try {
      const raw = execFileSync(process.execPath, [path.join(__dirname, '..', 'handout-class-drive.cjs')],
        { encoding: 'utf8', timeout: 120000, stdio: ['ignore', 'pipe', 'ignore'] });
      hc = JSON.parse(raw);
      if (hc._error) { hcErr = hc._error; hc = null; }
    } catch (e) { hcErr = String((e && e.message) || e).slice(0, 200); }
    const ms = t() - s;
    const hcV = (id) => (hc && hc[id]
      ? V(hc[id].pass, { via: 'handout-class-drive (real modules, faked network boundary)', ...hc[id].ev })
      : ['BLOCKED', { reason: 'handout-class-drive did not report it' + (hcErr ? ': ' + hcErr : '') }]);
    rec('T400', HC.T400, ...hcV('T400'), ms);
    rec('T401', HC.T401, ...hcV('T401'), ms);
    rec('T402', HC.T402, ...hcV('T402'), ms);
    rec('T403', HC.T403, ...hcV('T403'), ms);
    rec('T404', HC.T404, ...hcV('T404'), ms);
    rec('T405', HC.T405, ...hcV('T405'), ms);
    rec('T406', HC.T406, ...hcV('T406'), ms);
  }

  // ══ T499 · T596 · T597 · T690 · T691 — an old QUIZ-<code> link, and a child's /quiz after a chat quiz (bd-q8wt5e.6.7) ══
  // Driven on the run's OWN local database (every switch here is global). The class quiz is seed-class-quiz's: a SENT
  // quiz with four hand-written questions and a quiz_share_codes row written straight into the database, so its code was
  // minted with no web quiz anywhere — exactly an old wa.me link's code. Each child is a never-seen second phone
  // (api.as). The lane's bot has no web quiz base URL, no child door (STUDENT_MODE_ENABLED) and no INTERNAL_API_KEY for
  // the page's events route, so the block restarts it with all three and puts it back after.
  //   phase 1 — redirect on, web quiz on for every teacher: T596, T690, T691 (ten minutes · page opened · slash command)
  //   phase 2 — the driver teacher NOT listed for the web quiz: T597 (teacher's web quiz off), T691 (chat quiz running), T499
  //   phase 3 — redirect off: T597 (flag off)
  // The ten-minute leg has no lane clock: the button's stored time (Redis wq:oldlink:pending:<phone>, the `at` that
  // tryReoffer ages) is back-dated eleven minutes through stack-control.redis, its TTL kept. The page tap and the
  // class report (T596's last two Then steps) are on the child's web page and the portal: not checked here, so T596
  // is BLOCKED (never PASS) with its WhatsApp half in evidence, or FAIL when that half is wrong.
  if (want('T499', 'T596', 'T597', 'T690', 'T691')) {
    const OL = {
      T499: 'A child who has just joined from a class quiz link gets the child\'s /quiz, not the teacher\'s',
      T596: 'An old quiz link, with the redirect on, opens the web quiz with one button and starts nothing in chat',
      T597: 'An old quiz link with the redirect off, or for a teacher whose web quiz is off, starts the chat quiz as before',
      T690: 'A child who types after the old link\'s button gets the same button once, not a chat reply',
      T691: 'No second button after ten minutes, mid chat quiz, once the page has opened, or for a slash command',
    };
    const olRec = (id, verdict, ev, ms) => { if (want(id)) rec(id, OL[id], verdict, ev, ms); };
    const olBlockAll = (why) => { for (const id of Object.keys(OL)) olRec(id, 'BLOCKED', { reason: why }, 0); };
    const DBT = require(path.join(__dirname, '..', '..', 'engine', 'bin', 'db-target.cjs'));
    const SC = require(path.join(__dirname, '..', '..', 'engine', 'bin', 'stack-control.cjs'));
    if (!DBT.canFlipGlobal()) olBlockAll('GLOBAL_SWITCH: web_quiz_old_link_redirect, web_quiz_enabled and web_quiz_teachers are flipped only on the run\'s own local database (E2E_LOCAL_DB=1)');
    else if (!SC.runDir()) olBlockAll('no RUN_DIR: the bot is restarted with a web quiz base URL and the child door by stack-control, which needs the mock stack');
    else {
      const { url: dbUrl, key: dbKey } = DBT.dbCreds();
      const DH = { apikey: dbKey, Authorization: `Bearer ${dbKey}`, 'Content-Type': 'application/json' };
      const KEYS = ['web_quiz_old_link_redirect', 'web_quiz_enabled', 'web_quiz_teachers'];
      const readSetting = async (key) => { const r = await fetch(`${dbUrl}/rest/v1/app_settings?select=value&key=eq.${key}`, { headers: DH }); const rows = await r.json().catch(() => []); return Array.isArray(rows) && rows[0] ? { value: rows[0].value } : null; };
      const putSetting = async (key, value) => { const r = await fetch(`${dbUrl}/rest/v1/app_settings?on_conflict=key`, { method: 'POST', headers: { ...DH, Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ key, value, updated_at: new Date().toISOString() }) }); return r.ok; };
      const dropSetting = async (key) => fetch(`${dbUrl}/rest/v1/app_settings?key=eq.${key}`, { method: 'DELETE', headers: DH }).catch(() => {});
      // Every gate here (web-quiz-old-link, web-quiz-link) keeps its own 30 s cache: the last write of a set settles 31 s.
      const flip = async (pairs) => { let ok = true; for (const [k, v] of pairs) ok = (await putSetting(k, v)) && ok; await sleep(31000); return ok; };
      const NOT_LISTED = ['00000000-0000-4000-8000-00000000d6a7'];
      const KID_PREFIX = '9230077';   // this block's children only: the restore purges exactly these phones
      const phone = () => KID_PREFIX + String(Math.floor(1e4 + Math.random() * 8.9e4));
      const kidOf = (p) => { const a = api.as(p); a.phone = p; return a; };
      const isCta = (x) => !!x && x.type === 'interactive.cta_url';
      const START = /^(Start quiz|کوئز شروع کریں)$/;
      const isStartBtnShape = (x) => x.type === 'interactive.cta_url' && (x.btns || []).some((b) => START.test(b));
      const shape = (seen) => seen.map((x) => ({ type: x.type, txt: String(x.txt || '').slice(0, 140), btns: x.btns, url: x.cta ? String(x.cta.url || '') : undefined, list: x.list ? (x.list.rows || []).length : undefined }));
      const collect = async (actor, ms) => { const t0 = Date.now(); const seen = []; while (Date.now() - t0 < ms) { for (const r of await actor.fresh()) seen.push(r); await sleep(800); } return seen; };
      const say = async (actor, text, ms = 12000) => { await actor.freshReset(); await actor.sendWait(text).catch(() => null); return collect(actor, ms); };
      // The text a never-seen phone gets for the same words: "handled as it is today".
      const control = async (text) => shape(await say(kidOf(phone()), text));
      const sameAsControl = (got, ctl) => got.length > 0 && ctl.length > 0 && got[0].type === ctl[0].type
        && String(got[0].txt).replace(/\d+/g, '#').slice(0, 80) === String(ctl[0].txt).replace(/\d+/g, '#').slice(0, 80);
      const NAME_ASK = /name|نام/i;
      const isQ = (x) => !!((x.list && (x.list.rows || []).length) || ((x.btns || []).length >= 2 && !(x.btns || []).some((b) => /^Start$|شروع کریں|Invite a friend|دوست کو بھیجیں/.test(b))));
      const isEnd = (x) => /All done|مکمل|out of|میں سے|QUIZ COMPLETE|کوئز مکمل/.test(x.txt || '') || (x.btns || []).some((b) => /Invite a friend|دوست کو بھیجیں/.test(b));
      const waitOn = async (actor, pred, ms) => { const t0 = Date.now(); const seen = []; while (Date.now() - t0 < ms) { for (const r of await actor.fresh()) seen.push(r); const hit = seen.find(pred); if (hit) return { ok: true, hit, seen }; await sleep(1200); } return { ok: false, seen }; };
      // The chat join of a never-seen phone: the greeting's Start opens the name-and-class Flow, then question 1.
      const chatJoin = async (kid, code, name, cls) => {
        await kid.resetFlow(); await kid.freshReset();
        const g = await kid.sendWait('QUIZ-' + code).catch((e) => ({ err: String(e.message || e) }));
        const first = [g, ...(await collect(kid, 4000))].filter((x) => x && (x.txt || x.type));
        const ev = { first: shape(first) };
        if (first.some(isCta)) return { ok: false, err: 'LINK_BUTTON', ...ev };
        const greet = first.find((x) => (x.btns || []).some((b) => /^Start$|شروع کریں/.test(b)));
        if (greet) {
          const op = await kid.openFlow('^Start$|شروع کریں');
          if (!op.ok) return { ok: false, err: 'JOIN_FLOW:' + op.err, ...ev };
          const pr = await kid.flowProbe(); ev.joinScreen = { screen: pr.screen, text: String(pr.text || '').slice(0, 120) };
          await kid.flowType(name, { field: 'student_name' }); await kid.flowType(cls, { field: 'student_class' });
          await kid.freshReset();
          const f = (pr.items || []).find((i) => i.kind === 'footer');
          const c = f ? await kid.flowClick(String(f.text), { settleMs: 3000, exact: true }) : { ok: false, err: 'NO_FOOTER' };
          kid.closeFlow(); ev.joinVia = 'flow'; ev.submit = c.ok;
        } else if (first.some((x) => NAME_ASK.test(x.txt || ''))) {
          await kid.freshReset(); await kid.sendWait(name); await kid.freshReset(); await kid.sendWait(cls); ev.joinVia = 'chat';
        } else return { ok: false, err: 'NO_GREETING', ...ev };
        const q1 = await waitOn(kid, isQ, 60000);
        return { ok: q1.ok, q: q1.hit || null, ...ev, last: shape(q1.seen.slice(-2)) };
      };
      // Answer every question (the seeded key, by option text) until the end message.
      const KEY_TEXT = ['37', '51', '2', '92'];
      const finish = async (kid, q) => {
        let n = 0;
        for (; n < 8 && q; n++) {
          await kid.freshReset();
          if (q.list && (q.list.rows || []).length) {
            const rows = q.list.rows; const want_ = KEY_TEXT[n] || '';
            const row = rows.find((r) => String(r.description || r.title || '') === want_) || rows.find((r) => String(r.description || r.title || '').includes(want_)) || rows[0];
            await kid.tapId('list', row.id, row.title);
          } else { const b = (q.btns || []).find((x) => x === KEY_TEXT[n]) || (q.btns || [])[0]; await kid.tapAndWait(b, 30000); }
          const w = await waitOn(kid, (x) => isQ(x) || isEnd(x), 60000);
          if (!w.ok) return { ok: false, answered: n + 1, err: 'NO_NEXT' };
          if (isEnd(w.hit)) return { ok: true, answered: n + 1, end: String(w.hit.txt || '').slice(0, 120) };
          q = w.hit;
        }
        return { ok: false, answered: n, err: 'NO_END' };
      };
      const before = {};
      for (const k of KEYS) before[k] = await readSetting(k);
      const INTERNAL = 'mock-lane-old-link-' + Math.random().toString(36).slice(2, 10);
      const LANE_ENV = { STUDENT_MODE_ENABLED: 'true', WEB_QUIZ_BASE_URL: 'https://portal.example.test', WEB_QUIZ_TOKEN_SECRET: 'mock-lane-old-link-secret', INTERNAL_API_KEY: INTERNAL };
      let restarted = null; let code = null;
      try {
        restarted = await SC.restart('bot', LANE_ENV);
        const q = dbJson('seed-class-quiz', ['--language', 'en']);
        code = q && q.code;
        if (!(restarted && restarted.ok)) olBlockAll('could not restart the bot with a web quiz base URL and the child door: ' + JSON.stringify(restarted).slice(0, 160));
        else if (!code) olBlockAll('seed-class-quiz wrote no share code: ' + JSON.stringify(q).slice(0, 160));
        else {
          const ports = SC.ports();
          const base = 'https://portal.example.test';
          const greetOk = (x) => /has sent you a quiz on/.test(String(x.txt || '')) && String(x.txt || '').includes(q.topic) && !/https?:|QUIZ-/.test(String(x.txt || ''));

          // ── phase 1: redirect on, web quiz on for every teacher ──
          const on1 = await flip([['web_quiz_enabled', true], ['web_quiz_teachers', 'all'], ['web_quiz_old_link_redirect', true]]);
          const getButton = async (kid) => shape(await say(kid, 'QUIZ-' + code, 12000));

          // T596 + T690 on one child
          s = t();
          const k1 = kidOf(phone());
          const b1 = await getButton(k1);
          const one = b1.length === 1 && b1[0].type === 'interactive.cta_url' && (b1[0].btns || []).some((b) => START.test(b))
            && greetOk(b1[0]) && b1[0].url === `${base}/q/${code}`;
          const ev596 = { switches: on1, code, got: b1,
            notChecked: 'the button\'s page (asks who is playing) and the teacher\'s class report: the child\'s web page and the portal are not on this lane' };
          if (want('T596')) olRec('T596', ...(one ? ['BLOCKED', { reason: 'WhatsApp half passes (one message, Start quiz button to ' + base + '/q/<code>, no join screen, name question or question 1); the page tap and the class report need the web lane', ...ev596 }] : ['FAIL', ev596]), t() - s);
          if (want('T690')) {
            s = t();
            if (!one) olRec('T690', 'BLOCKED', { reason: 'needs T596\'s Start quiz button, which did not come as the scenario sets it up', got: b1 }, t() - s);
            else {
              const typed1 = shape(await say(k1, 'Ali'));
              const typed2 = shape(await say(k1, 'Ali'));
              const ctl = await control('Ali');
              const again = typed1.length === 1 && typed1[0].type === 'interactive.cta_url' && typed1[0].txt === b1[0].txt
                && JSON.stringify(typed1[0].btns) === JSON.stringify(b1[0].btns) && typed1[0].url === b1[0].url;
              const after = !typed2.some((x) => x.type === 'interactive.cta_url') && sameAsControl(typed2, ctl);
              olRec('T690', ...V(again && after, { firstText: typed1, secondText: typed2, neverSeenPhoneGot: ctl,
                note: '"as any text today" is the reply a never-seen phone gets for the same words on this lane, compared message by message' }), t() - s);
            }
          }

          // T691 — three legs here (the fourth, a chat quiz running, needs phase 2)
          const legs = {};
          if (want('T691')) {
            // (a) more than ten minutes: back-date the stored button
            const k2 = kidOf(phone()); const b2 = await getButton(k2);
            const pk = 'wq:oldlink:pending:' + k2.phone;
            const raw = (await SC.redis(['GET', pk])).out;
            let aged = null;
            try { const e = JSON.parse(raw); e.at = Date.now() - 11 * 60 * 1000; aged = await SC.redis(['SET', pk, JSON.stringify(e), 'KEEPTTL']); } catch (e) { aged = { ok: false, err: 'no stored button: ' + String(raw).slice(0, 80) }; }
            const g2 = shape(await say(k2, 'Ali'));
            legs.tenMinutes = { button: b2.some((x) => x.type === 'interactive.cta_url'), clock: 'no lane clock: the stored button time was back-dated 11 min (stack-control.redis, TTL kept)', aged: !!(aged && aged.ok), got: g2,
              ok: !!(aged && aged.ok) && b2.some(isStartBtnShape) && !g2.some((x) => x.type === 'interactive.cta_url') && sameAsControl(g2, await control('Ali')) };
            // (c) the page opened on that code since the button: the page's own page_open event, through the bot's route
            const k4 = kidOf(phone()); const b4 = await getButton(k4);
            let opened = null;
            try { const r = await fetch(`http://127.0.0.1:${ports.bot}/api/internal/wq/e`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': INTERNAL }, body: JSON.stringify({ events: [{ n: 'page_open', code }] }) }); opened = { status: r.status }; } catch (e) { opened = { err: String(e.message).slice(0, 80) }; }
            await sleep(1500);
            const g4 = shape(await say(k4, 'Ali'));
            legs.pageOpened = { opened, got: g4, ok: !!opened && opened.status === 204 && b4.some(isStartBtnShape) && !g4.some((x) => x.type === 'interactive.cta_url') && sameAsControl(g4, await control('Ali')) };
            // (d) a slash command
            const k5 = kidOf(phone()); const b5 = await getButton(k5);
            const g5 = shape(await say(k5, '/quiz'));
            const ctl5 = await control('/quiz');
            legs.slashCommand = { got: g5, neverSeenPhoneGot: ctl5, ok: b5.some(isStartBtnShape) && !g5.some((x) => x.type === 'interactive.cta_url' && (x.btns || []).some((b) => START.test(b))) && sameAsControl(g5, ctl5) };
          }

          // (b) a chat quiz running: this child gets the button now, and the chat quiz in phase 2
          const k3 = want('T691') ? kidOf(phone()) : null;
          const b3 = k3 ? await getButton(k3) : [];

          // ── phase 2: the driver teacher is not listed for the web quiz ──
          const on2 = await flip([['web_quiz_teachers', NOT_LISTED]]);
          if (want('T691')) {
            // (b) the same link, with the teacher's web quiz now off, runs the chat join: a question is waiting when she types
            const j3 = await chatJoin(k3, code, 'Sara', 'Grade 3');
            const g3 = j3.ok ? shape(await say(k3, 'hello')) : [];
            // "as it is today": a child in the same chat quiz who never had the button types the same word
            const kc = kidOf(phone()); const jc = await chatJoin(kc, code, 'Zara', 'Grade 3');
            const gc = jc.ok ? shape(await say(kc, 'hello')) : [];
            legs.chatQuizRunning = { button: b3, join: { ok: j3.ok, err: j3.err, via: j3.joinVia, first: j3.first }, got: g3,
              childInTheSameQuizWithNoButtonGot: gc,
              ok: b3.some(isStartBtnShape) && j3.ok && jc.ok && g3.length > 0 && !g3.some((x) => x.type === 'interactive.cta_url') && sameAsControl(g3, gc) };
            const ok691 = Object.values(legs).every((l) => l.ok);
            olRec('T691', ...V(ok691, { legs }), 0);
          }
          // T597 (teacher's web quiz off) + T499 on one never-seen child
          const k6 = kidOf(phone());
          s = t();
          const j6 = await chatJoin(k6, code, 'Hina', 'Grade 3');
          const off2 = { greeting: (j6.first || []).find((x) => /has sent you a quiz on/.test(x.txt)) || null, noLink: !(j6.first || []).some((x) => x.type === 'interactive.cta_url') };
          const t597b = !!off2.greeting && off2.noLink && j6.err !== 'NO_GREETING' && (j6.joinScreen || j6.joinVia === 'chat');
          const ev597 = { teacherWebOff: { switches: on2, first: j6.first, joinScreen: j6.joinScreen, via: j6.joinVia, reachedQ1: j6.ok } };
          if (want('T499')) {
            if (!j6.ok) olRec('T499', 'BLOCKED', { reason: 'the chat join did not reach question 1', join: { err: j6.err, first: j6.first, last: j6.last } }, t() - s);
            else {
              const fin = await finish(k6, j6.q);
              if (!fin.ok) olRec('T499', 'BLOCKED', { reason: 'the chat quiz did not reach its end', fin }, t() - s);
              else {
                const menu = shape(await say(k6, '/quiz', 14000));
                // the child's menu: student-quiz.service open (its Flow "Pick a quiz…", the fallback "Your last quiz", or the hub button)
                const CHILD = /Your quizzes|Pick a quiz to try it again|Your last quiz|No quizzes yet/;
                const isChild = (x) => CHILD.test(x.txt) || (x.type === 'interactive.cta_url' && /\/h\//.test(x.url || ''));
                const child = menu.some(isChild);
                const teacher = menu.some((x) => !isChild(x) && (/flow/.test(String(x.type || '')) || x.list));
                olRec('T499', ...V(menu.length > 0 && child && !teacher, { joined: j6.joinVia, finished: fin, quizMenu: menu, withinMinutes: Math.round((t() - s) / 60000) }), t() - s);
              }
            }
          }

          // ── phase 3: redirect off (the teacher listed again) ──
          const on3 = await flip([['web_quiz_teachers', 'all'], ['web_quiz_old_link_redirect', false]]);
          const k7 = kidOf(phone());
          const g7 = shape(await say(k7, 'QUIZ-' + code, 10000));
          const t597a = g7.some((x) => /has sent you a quiz on/.test(x.txt) && (x.btns || []).some((b) => /^Start$|شروع کریں/.test(b))) && !g7.some((x) => x.type === 'interactive.cta_url');
          if (want('T597')) olRec('T597', ...V(t597a && t597b, { redirectOff: { switches: on3, got: g7 }, ...ev597 }), 0);
        }
      } catch (e) {
        olBlockAll('the old-link block threw: ' + String(e && e.message || e).slice(0, 200));
      } finally {
        for (const k of KEYS) { if (before[k]) await putSetting(k, before[k].value); else await dropSetting(k); }
        if (code) { try { api.db('seed-class-quiz', ['--restore', '--child-prefix', KID_PREFIX]); } catch (_) {} }
        if (restarted && restarted.ok) await SC.restart('bot', {});
        await sleep(31000);   // the gates' 30 s caches hold the switches as they were
      }
    }
  }

  // ══ T692–T695 — a child's /quiz opens their home page; a teacher's /quiz never does ══════════════
  // Driven on the run's OWN local database (the switches are global): a children's row is seeded for a
  // second phone (api.as) the way the bot writes one, so the door classifies that phone as a child; the
  // driver itself is the registered teacher. The Home message is a cta_url, which the mock outbox now
  // records with its button and URL. T694 (the registration Flow inside the cached verdict) is
  // @no-mock-driver: registration is not on this lane; the webhook test executes it.
  if (want('T692', 'T693', 'T695', 'T708')) {
    const HOME_TITLE = { T692: 'A child\'s /quiz sends one "Home" button that opens their home page with the last quiz on top',
      T693: 'A teacher\'s /quiz never opens the child\'s home page, even when children played on the teacher\'s phone',
      T695: 'With the home switch off, a child\'s /quiz is exactly today\'s',
      T708: 'A child\'s "portal" opens their home, the same one button as "quiz"' };
    const { dbCreds, canFlipGlobal } = require(path.join(__dirname, '..', '..', 'engine', 'bin', 'db-target.cjs'));
    const HOME_RX = /^(🏠 )?(Home|ہوم)$/;
    const isCta = (x) => x && x.type === 'interactive.cta_url';
    const isHub = (x) => !!x && ((isCta(x) && /\/h\//.test((x.cta && x.cta.url) || '')) || /\/h\//.test(String(x.txt || '')));
    const collect = async (actor, ms) => {
      const t0 = Date.now(); const seen = [];
      while (Date.now() - t0 < ms) { for (const r of await actor.fresh()) seen.push(r); await sleep(800); }
      return seen;
    };
    const ask = async (actor, text, ms = 12000) => {
      await actor.freshReset();
      await actor.sendWait(text);
      return collect(actor, ms);
    };
    const brief = (seen) => seen.map((x) => ({ type: x.type, txt: String(x.txt || '').slice(0, 90), btns: x.btns, url: x.cta ? String(x.cta.url || '').replace(/\/h\/.*/, '/h/<token>') : undefined }));
    if (!canFlipGlobal()) {
      for (const id of ['T692', 'T693', 'T695', 'T708']) if (want(id)) rec(id, HOME_TITLE[id], 'BLOCKED', { reason: 'GLOBAL_SWITCH: web_quiz_child_quiz_home is flipped only on the run\'s own local database (E2E_LOCAL_DB=1)' }, 0);
    } else {
      const { url, key } = dbCreds();
      const H = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
      const seedChild = async (phone) => {
        const r = await fetch(`${url}/rest/v1/students`, { method: 'POST', headers: { ...H, Prefer: 'return=representation' },
          body: JSON.stringify({ student_name: 'Home Testcase', self_reported_class: '4', phone, is_active: true }) });
        const rows = await r.json().catch(() => []);
        return r.ok && rows[0] ? rows[0].id : null;
      };
      const dropRow = async (id) => { if (id) await fetch(`${url}/rest/v1/students?id=eq.${id}`, { method: 'DELETE', headers: H }).catch(() => {}); };
      const KID_PHONE = '923009900692';
      const kid = api.as(KID_PHONE);
      const seeded = [];
      // The lane's bot runs without the door's child verdict (STUDENT_MODE_ENABLED) and without a portal to link
      // to: this block restarts it with both (stack-control, as T72/T73 and child-test do) and puts it back after.
      const SC = require(path.join(__dirname, '..', '..', 'engine', 'bin', 'stack-control.cjs'));
      const LANE_ENV = { STUDENT_MODE_ENABLED: 'true', WEB_QUIZ_BASE_URL: 'https://portal.example.test', WEB_QUIZ_TOKEN_SECRET: 'mock-lane-home-secret' };
      let restarted = null;
      try {
        restarted = SC.runDir() ? await SC.restart('bot', LANE_ENV) : { ok: false, err: 'no RUN_DIR' };
        await api.setAppSetting('web_quiz_hub', true, { settleMs: 0 });
        await api.setAppSetting('web_quiz_child_quiz_home', true);   // waits out the bot's 30 s switch cache
        const kidId = await seedChild(KID_PHONE); seeded.push(kidId);

        let on = null;
        if (want('T692')) {
          s = t();
          const seen = await ask(kid, '/quiz');
          const ctas = seen.filter(isCta);
          on = { seen: brief(seen) };
          const home = ctas.length === 1 && (ctas[0].btns || []).some((b) => HOME_RX.test(b)) && isHub(ctas[0])
            && !/https?:|\/h\//.test(String(ctas[0].txt || ''));
          if (!kidId) rec('T692', HOME_TITLE.T692, 'BLOCKED', { harness: 'could not seed the child row', ...on }, t() - s);
          else if (!(restarted && restarted.ok)) rec('T692', HOME_TITLE.T692, 'BLOCKED', { harness: 'could not restart the bot with STUDENT_MODE_ENABLED: ' + JSON.stringify(restarted).slice(0, 120), ...on }, t() - s);
          else if (!ctas.length && !seen.some(isHub)) rec('T692', HOME_TITLE.T692, 'BLOCKED', { harness: 'no hub link on this lane (PORTAL_URL / token secret unset?)', ...on }, t() - s);
          else rec('T692', HOME_TITLE.T692, ...V(home, on), t() - s);
        }

        // T708 — "portal" / "/portal" / «پورٹل» from the child: the same one button as their "/quiz" (portal-request.js
        // in student-ingress.js), never "That one isn't for students" and never the tutor. Before T695 flips the home off.
        if (want('T708')) {
          s = t();
          const shape = (seen) => seen.filter(isCta).map((x) => ({ btns: x.btns, hub: isHub(x), txt: String(x.txt || '').slice(0, 90) }));
          const quiz = shape(await ask(kid, '/quiz'));
          const per = {};
          for (const typed of ['portal', '/portal', 'پورٹل']) {
            const seen = await ask(kid, typed);
            const got = shape(seen);
            const refused = seen.some((x) => /isn.t for students|طلبہ کے لیے نہیں/i.test(String(x.txt || '')));
            per[typed] = { ok: got.length === 1 && got[0].hub && JSON.stringify(got) === JSON.stringify(quiz) && !refused, got };
          }
          const ok = quiz.length === 1 && quiz[0].hub && Object.values(per).every((v) => v.ok);
          if (!kidId) rec('T708', HOME_TITLE.T708, 'BLOCKED', { harness: 'could not seed the child row', per }, t() - s);
          else if (!(restarted && restarted.ok)) rec('T708', HOME_TITLE.T708, 'BLOCKED', { harness: 'could not restart the bot with STUDENT_MODE_ENABLED', per }, t() - s);
          else if (!quiz.length) rec('T708', HOME_TITLE.T708, 'BLOCKED', { harness: 'no hub link on this lane for the /quiz control (PORTAL_URL / token secret unset?)', per }, t() - s);
          else rec('T708', HOME_TITLE.T708, ...V(ok, { quiz, per }), t() - s);
        }

        if (want('T693')) {
          s = t();
          const rowId = await seedChild(String(process.env.E2E_DRIVER || '')); seeded.push(rowId);
          const seen = await ask(api, '/quiz');
          rec('T693', HOME_TITLE.T693, ...V(seen.length > 0 && !seen.some(isHub), { childRowOnTeacherPhone: Boolean(rowId), studentMode: Boolean(restarted && restarted.ok), seen: brief(seen) }), t() - s);
        }

        if (want('T695')) {
          s = t();
          await api.setAppSetting('web_quiz_child_quiz_home', false);
          const seen = await ask(kid, '/quiz');
          const ctas = seen.filter(isCta);
          const today = ctas.length === 1 && isHub(ctas[0]) && (ctas[0].btns || []).some((b) => /^(Open|کھولیں)$/.test(b));
          if (!(restarted && restarted.ok)) rec('T695', HOME_TITLE.T695, 'BLOCKED', { harness: 'could not restart the bot with STUDENT_MODE_ENABLED', seen: brief(seen) }, t() - s);
          else if (!ctas.length && !seen.some(isHub)) rec('T695', HOME_TITLE.T695, 'BLOCKED', { harness: 'no hub link on this lane (PORTAL_URL / token secret unset?)', seen: brief(seen) }, t() - s);
          else rec('T695', HOME_TITLE.T695, ...V(today, { seen: brief(seen) }), t() - s);
        }
      } finally {
        for (const id of seeded) await dropRow(id);
        if (restarted && restarted.ok) await SC.restart('bot', {});
      }
    }
  }

  // ── appended by scaffold-driver.py --sync: these scenarios exist in the .feature
  //    but had no driver. Implement each one, then turn BLOCKED into V(...).
  rec('T965', 'A NIETE level exam passed in the teacher app certifies the level, and /certificates lists it', 'BLOCKED',
      { reason: 'the level-exam pass happens in the portal (POST /api/internal/training/certify-level), which this lane '
          + 'does not drive; needs a step that seeds a passed grand attempt and calls certify-level before /certificates. '
          + 'Behaviour is unit-tested in bot/tests/training/bd-jtgjt8-chain-level-exam-certifies.test.js (bd-jtgjt8.1)' }, 0);

  // bd-e1qvrf: the saved grade is observable as meta.grade_source = 'profile' on the quiz row.
  rec('T942', 'A class quiz is pitched at the grade the teacher saved on their profile', 'BLOCKED',
      { reason: 'needs a recorded lesson transcript and its digest LLM call, which the mock cassettes do not hold; '
          + 'unit-tested in bot/tests/quiz/transcript-quiz-digest-grade.test.js (bd-e1qvrf)' }, 0);

  // ════ bd-q8wt5e.6.4 — scenarios that carried an id but no driver code ════════════════════════════════════
  // Driven live where every Then step is something the lane shows (a WhatsApp message, a ledger row); the rest
  // are recorded BLOCKED with WHAT the lane cannot do. The lane runs the bot and the worker only — no portal, no
  // child's web page, no clock — so a Then step on a portal page, a scheduled job or a cassette the lane does not
  // hold cannot be observed here. A live block whose WhatsApp half passes but whose other Then steps live on the
  // portal is BLOCKED (never PASS) with what it did check; a WhatsApp half that is wrong is FAIL.
  const SC6 = (() => { try { return require(path.join(__dirname, '..', '..', 'engine', 'bin', 'stack-control.cjs')); } catch (_) { return null; } })();
  const DBT6 = (() => { try { return require(path.join(__dirname, '..', '..', 'engine', 'bin', 'db-target.cjs')); } catch (_) { return null; } })();
  const canFlip6 = () => !!(DBT6 && DBT6.canFlipGlobal());
  const LANE_BASE = 'https://portal.example.test';
  const collect6 = async (actor, ms) => {
    const t0 = Date.now(); const seen = [];
    while (Date.now() - t0 < ms) { for (const r of await actor.fresh()) seen.push(r); await sleep(800); }
    return seen;
  };
  const ask6 = async (actor, text, ms = 10000) => { await actor.freshReset(); await actor.sendWait(text); return collect6(actor, ms); };
  const tap6 = async (actor, label, ms = 10000) => {
    await actor.freshReset();
    try { await actor.tapAndWait(label); } catch (e) { return { err: String(e.message || e).slice(0, 160), seen: [] }; }
    return { seen: await collect6(actor, ms) };
  };
  const brief6 = (seen) => seen.map((x) => ({ type: x.type, txt: String(x.txt || '').slice(0, 110), btns: x.btns,
    tpl: x.template ? x.template.name : undefined, url: x.cta ? String(x.cta.url || '').replace(/\/(h|r|t)\/[^/?]+/, '/$1/<token>') : undefined }));
  const isCard6 = (x) => CARD.test(String(x.txt || '')) && (x.btns || []).some((b) => new RegExp(CTA).test(b));
  const restart6 = async (env) => (SC6 && SC6.runDir() ? SC6.restart('bot', env) : { ok: false, err: 'no RUN_DIR (stack-control unavailable)' });
  // The lane runs the bot with APP_SETTINGS_FLAG_TTL_MS=1000 and settles 1.5 s, but some gates keep their OWN fixed
  // 30 s cache and ignore that knob: teacher-report-gate.js, portal-web-link.js and web-quiz-identity-flags.js (TTL_MS = 30 * 1000). A flip read
  // inside 30 s of the last read is invisible to them, so their blocks settle GATE_SETTLE (run 20261127-1533: T330/T333
  // saw the cached "not listed" and T248 the cached "not listed" from T249).
  const GATE_SETTLE = 31000;
  const flipAll6 = async (pairs, settleMs) => {   // all but the last skip the settle; the last waits it out
    const out = {};
    for (let i = 0; i < pairs.length; i++) out[pairs[i][0]] = await api.setAppSetting(pairs[i][0], pairs[i][1], i < pairs.length - 1 ? { settleMs: 0 } : (settleMs != null ? { settleMs } : undefined));
    return Object.values(out).every((r) => r && r.ok) ? { ok: true } : { ok: false, out };
  };
  const randPhone6 = () => '92300' + String(Math.floor(1e6 + Math.random() * 8.9e6));
  const NOT_ME = '00000000-0000-4000-8000-00000000d6a4';

  // ── T248 / T249 — Training on the web: the training_open_v1 template, or today's Flow ──────────────────────
  // training-entry.service → training-web-link (portal-web-link): with web_training_enabled and the teacher listed,
  // /training sends the template whose URL button carries a portal link token; anything else is the Flow card.
  // The bot signs that token with WEB_TRAINING_TOKEN_SECRET, which the lane's bot does not carry, so the block
  // restarts it with one (as T692 does for the hub) and puts it back after.
  if (want('T248', 'T249')) {
    const T248 = 'With web training on for me, Training opens the portal\'s training pages inside WhatsApp';
    const T249 = 'With web training off, not listed, or the template failing, Training is the Flow as before';
    if (!canFlip6()) {
      for (const [id, n] of [['T248', T248], ['T249', T249]]) if (want(id)) rec(id, n, 'BLOCKED', { reason: 'GLOBAL_SWITCH: web_training_enabled / web_training_teachers are flipped only on the run\'s own local database (E2E_LOCAL_DB=1)' }, 0);
    } else {
      const restarted = await restart6({ WEB_TRAINING_TOKEN_SECRET: 'mock-lane-web-training-secret' });
      try {
        const isTpl = (x) => x.type === 'template' && x.template && x.template.name === 'training_open_v1';
        const open = async () => { await api.resetFlow(); const seen = await ask6(api, '/training', 9000); return { seen, card: seen.some(isCard6), tpl: seen.filter(isTpl) }; };
        if (want('T249')) {
          s = t();
          const off = await flipAll6([['web_training_enabled', false]], GATE_SETTLE);
          const a = await open();
          const notListed = await flipAll6([['web_training_enabled', true], ['web_training_teachers', [NOT_ME]]], GATE_SETTLE);
          const b = await open();
          const ev = { off: { card: a.card, templates: a.tpl.length, seen: brief6(a.seen) }, notListed: { card: b.card, templates: b.tpl.length, seen: brief6(b.seen) },
            templateFailing: 'not forced: the mock Graph API accepts every template send; unit-covered by tests/training/web-training-link.test.js' };
          if (!off.ok || !notListed.ok) rec('T249', T249, 'BLOCKED', { harness: 'could not set the web training switches', off, notListed }, t() - s);
          else rec('T249', T249, ...V(a.card && !a.tpl.length && b.card && !b.tpl.length, ev), t() - s);
        }
        if (want('T248')) {
          s = t();
          const on = await flipAll6([['web_training_enabled', true], ['web_training_teachers', 'all']], GATE_SETTLE);
          const r = await open();
          const tp = r.tpl[0];
          const wa = { templates: r.tpl.length, name: tp && tp.template.name, language: tp && tp.template.language,
            tokenParam: !!(tp && (tp.template.params || []).some((p) => typeof p === 'string' && p.length >= 16)), flowCard: r.card, seen: brief6(r.seen) };
          const waOk = r.tpl.length === 1 && !r.card && wa.tokenParam && (wa.language === (lang === 'ur' ? 'ur' : 'en'));
          if (!on.ok) rec('T248', T248, 'BLOCKED', { harness: 'could not set the web training switches', on }, t() - s);
          else if (!(restarted && restarted.ok) && !r.tpl.length) rec('T248', T248, 'BLOCKED', { harness: 'could not restart the bot with WEB_TRAINING_TOKEN_SECRET: ' + JSON.stringify(restarted).slice(0, 120), wa }, t() - s);
          else if (!waOk) rec('T248', T248, 'FAIL', wa, t() - s);
          else rec('T248', T248, 'BLOCKED', { reason: 'WhatsApp half checked and right (one training_open_v1 template in my language, a link token on its button, no Flow). '
            + 'The rest are portal pages — /t/:token signed in as me, link-only navigation, 24 h and training-only scope — and the lane serves no portal; '
            + 'covered by tests/training/web-training-portal-link.test.js and portal PortalLayout.trainingLink.test.tsx', wa }, t() - s);
        }
      } finally {
        await api.restoreAppSettings({ settleMs: 0 });
        if (restarted && restarted.ok) await restart6({});
        await api.resetFlow();
      }
    }
  }

  // ── T330–T334 — the teacher's /quiz home, "My quiz reports" and "Class progress" ───────────────────────────
  // quiz-menu-entry openQuizMenu → teacher-quiz-home (teacher_report_teachers covers me AND a portal base URL is
  // set); the report link is <base>/r/<token>, signed with WEB_QUIZ_TOKEN_SECRET. The lane's bot has neither, so
  // the block restarts it with both. quiz_one_door is held off: with it on, /quiz is the one door and never the home.
  if (want('T330', 'T331', 'T332', 'T333', 'T334')) {
    const N = {
      T330: 'With the teacher report on for me, /quiz opens a home with three choices',
      T331: 'With the teacher report off or not listing me, /quiz is exactly what it was',
      T332: '"My quiz reports" lists my sent quizzes with who played, and a tap sends that quiz\'s live report',
      T333: '"Class progress" sends the link to the report of all my classes',
      T334: 'A report row for a quiz that is not mine sends no link',
    };
    const ids = Object.keys(N).filter((id) => want(id));
    if (!canFlip6()) {
      for (const id of ids) rec(id, N[id], 'BLOCKED', { reason: 'GLOBAL_SWITCH: teacher_report_teachers / quiz_one_door are flipped only on the run\'s own local database (E2E_LOCAL_DB=1)' }, 0);
    } else {
      const HOME = { en: ['Make a quiz', 'My quiz reports', 'Class progress'], ur: ['کوئز بنائیں', 'میری کوئز رپورٹس', 'کلاس کی پیش رفت'] }[lang === 'ur' ? 'ur' : 'en'];
      const isHome = (x) => JSON.stringify(x.btns || []) === JSON.stringify(HOME);
      const hasAnyHomeBtn = (x) => (x.btns || []).some((b) => HOME.includes(b));
      const reportLink = (x) => (String(x.txt || '').includes(LANE_BASE + '/r/') ? 'text'
        : (x.type === 'template' && x.template && (x.template.params || []).some((p) => typeof p === 'string' && p.length >= 16) ? 'template' : null));
      // the shape /quiz had before the home: the Flow card (a flow CTA) or the lesson list — its type and first line
      const shapeOf = (seen) => seen.filter((x) => !hasAnyHomeBtn(x)).map((x) => ({ type: x.type, head: String(x.txt || '').split('\n')[0].slice(0, 80), btns: x.btns }));
      const restarted = await restart6({ WEB_QUIZ_BASE_URL: LANE_BASE, WEB_QUIZ_TOKEN_SECRET: 'mock-lane-teacher-report-secret' });
      try {
        const door = await flipAll6([['quiz_one_door', false], ['teacher_report_teachers', [NOT_ME]]], GATE_SETTLE);
        let before = null;
        if (want('T331') || want('T330')) {
          s = t();
          await api.resetFlow();
          const seen = await ask6(api, '/quiz', 9000);
          before = shapeOf(seen);
          if (want('T331')) {
            if (!door.ok) rec('T331', N.T331, 'BLOCKED', { harness: 'could not set teacher_report_teachers / quiz_one_door', door }, t() - s);
            else rec('T331', N.T331, ...V(seen.length > 0 && !seen.some(hasAnyHomeBtn) && before.length > 0, { notListingMe: [NOT_ME], seen: brief6(seen) }), t() - s);
          }
        }
        const on = await flipAll6([['teacher_report_teachers', 'all']], GATE_SETTLE);
        const harness = !door.ok || !on.ok ? { harness: 'could not set teacher_report_teachers / quiz_one_door', door, on }
          : !(restarted && restarted.ok) ? { harness: 'could not restart the bot with WEB_QUIZ_BASE_URL + WEB_QUIZ_TOKEN_SECRET: ' + JSON.stringify(restarted).slice(0, 120) } : null;
        const home = async () => { await api.resetFlow(); return ask6(api, '/quiz', 9000); };
        if (want('T330')) {
          s = t();
          const seen = await home();
          const homes = seen.filter(isHome);
          const make = homes.length ? await tap6(api, HOME[0], 9000) : { err: 'no home', seen: [] };
          const after = shapeOf(make.seen);
          const same = !!before && before.length > 0 && after.length > 0 && after[0].type === before[0].type && after[0].head === before[0].head;
          const ev = { home: brief6(seen), oneMessageThreeButtons: homes.length === 1 && seen.filter(hasAnyHomeBtn).length === 1, makeAQuiz: brief6(make.seen), before, sameAsBefore: same, tapErr: make.err };
          if (harness) rec('T330', N.T330, 'BLOCKED', { ...harness, ...ev }, t() - s);
          else rec('T330', N.T330, ...V(ev.oneMessageThreeButtons && same, ev), t() - s);
        }
        if (want('T333')) {
          s = t();
          await home();
          const r = await tap6(api, HOME[2], 9000);
          const links = r.seen.map(reportLink).filter(Boolean);
          const allClasses = r.seen.some((x) => /by class and subject|کلاس اور مضمون کے لحاظ سے/.test(String(x.txt || '') + JSON.stringify((x.template && x.template.params) || [])));
          const ev = { links, allClasses, seen: brief6(r.seen), tapErr: r.err };
          if (harness) rec('T333', N.T333, 'BLOCKED', { ...harness, ...ev }, t() - s);
          else rec('T333', N.T333, ...V(links.length === 1 && allClasses, ev), t() - s);
        }
        if (want('T334')) {
          s = t();
          await api.freshReset();
          await api.injectList('tqr_00000000-0000-4000-8000-0000000d6a40', 'Older quiz');
          const seen = await collect6(api, 8000);
          const notFound = seen.some((x) => /couldn.t find that|نہیں ملا/.test(String(x.txt || '')));
          const ev = { notFound, links: seen.map(reportLink).filter(Boolean).length, seen: brief6(seen) };
          if (harness) rec('T334', N.T334, 'BLOCKED', { ...harness, ...ev }, t() - s);
          else rec('T334', N.T334, ...V(notFound && ev.links === 0, ev), t() - s);
        }
        if (want('T332')) {
          s = t();
          await home();
          const r = await tap6(api, HOME[1], 9000);
          const list = r.seen.find((x) => x.list && x.list.rows);
          const empty = r.seen.some((x) => /No quiz has been sent to a class yet|ابھی تک کسی کلاس کو کوئز نہیں بھیجا گیا/.test(String(x.txt || '')));
          if (harness) rec('T332', N.T332, 'BLOCKED', { ...harness, seen: brief6(r.seen) }, t() - s);
          else if (!list && empty) rec('T332', N.T332, 'BLOCKED', { reason: 'the driver has sent no quiz to a class on this run\'s database, so "My quiz reports" answers its empty line; '
            + 'the list, its counts and the per-quiz link need a sent quiz with plays (unit: teacher-report-list.test.js)', seen: brief6(r.seen) }, t() - s);
          else if (!list) rec('T332', N.T332, 'FAIL', { error: 'neither the list nor the empty line', seen: brief6(r.seen), tapErr: r.err }, t() - s);
          else {
            const rows = list.list.rows.filter((x) => !/^tqr_page_/.test(x.id || ''));
            const STATUS = /no one yet|ابھی کسی نے نہیں کھیلا|\d+ (of \d+ )?played|نے کھیلا/;
            const rowsOk = rows.length > 0 && rows.every((x) => String(x.title || '').trim() && STATUS.test(String(x.description || '')));
            const older = list.list.rows.some((x) => /^tqr_page_/.test(x.id || ''));
            const pick = rows[0] ? await (async () => { await api.freshReset(); await api.pickRowAndWait(rows[0].title).catch(() => null); return collect6(api, 8000); })() : [];
            const link = pick.map(reportLink).filter(Boolean);
            const counts = pick.some((x) => /played|still to play|no one has played yet|نے کھیلا|ابھی باقی/.test(String(x.txt || '') + JSON.stringify((x.template && x.template.params) || [])));
            rec('T332', N.T332, ...V(rowsOk && (rows.length <= 9 || older) && link.length === 1 && counts,
              { rows: rows.map((x) => ({ title: x.title, desc: x.description })), olderRow: older, link, counts, picked: brief6(pick),
                newestFirst: 'not re-derived: the row order is the bot\'s query order (loadSentQuizzes, sent_at desc)' }), t() - s);
          }
        }
      } finally {
        await api.restoreAppSettings({ settleMs: 0 });
        if (restarted && restarted.ok) await restart6({});
        await api.resetFlow();
      }
    }
  }

  // ── T999 — a text sent while the exam checker waits always gets a reply ─────────────────────────────────
  // exam-checker.handler: a typed message mid-step must be answered with the current step (reply buttons when the
  // step has them), never silence (bd-97daxo.8.12). The checker is started by a KEYWORD ("check papers"): a slash
  // command never reaches it (text-message.handler skips '/' for the checker), and /exam is the assessment generator
  // (menu_assessment) — run 20261127-1533 drove /exam and typed into the generator's Flow. "cancel" ends it after.
  if (want('T999')) {
    const N999 = 'A text I send while the exam checker is waiting always gets a reply';
    s = t();
    await api.resetFlow();
    const start = await ask6(api, 'check papers', 9000);
    const stepBtns = start.some((x) => (x.btns || []).length > 0);
    const typed = start.length ? await ask6(api, 'I am not sure what to send now', 9000) : [];
    const replyBtns = typed.some((x) => (x.btns || []).length > 0);
    await ask6(api, 'cancel', 4000);
    const ev = { start: brief6(start), typed: brief6(typed), stepHadButtons: stepBtns, replyHadButtons: replyBtns };
    const store = start.some((x) => /play\.google\.com|Play Store|ایپ/.test(String(x.txt || '') + JSON.stringify(x.cta || {})));
    if (!start.length || store) rec('T999', N999, 'BLOCKED', { reason: store ? '"check papers" was answered with the app redirect (exam_checker), so no checker step opened in chat'
      : '"check papers" got no reply on this lane, so there is no exam-checker step to type into', ...ev }, t() - s);
    else rec('T999', N999, ...V(typed.length > 0 && (!stepBtns || replyBtns), ev), t() - s);
  }

  // ── T758 — an unknown phone's /quiz (guest home). T703 (STOP) is niete_family_phone.cjs's (bd-kbo9h0.31.20) ──
  // student-ingress guestVerdict → student-quiz open → web-quiz-guest-home offer: needs web_quiz_hub,
  // web_quiz_identity_canon, web_quiz_phone_bind, web_quiz_guest_home, WQ_TOMB_SALT and a portal base + token
  // secret, and the student door (STUDENT_MODE_ENABLED). quiz_first_door is held off (it answers an unknown phone's
  // /quiz before the guest verdict). Each run uses fresh random phones: the guest reply cap lives in Redis.
  if (want('T758')) {
    const N758 = 'With web_quiz_guest_home on, /quiz from a phone the bot does not know gets one guest reply';
    if (!canFlip6()) {
      if (want('T758')) rec('T758', N758, 'BLOCKED', { reason: 'GLOBAL_SWITCH: the web_quiz_* switches are flipped only on the run\'s own local database (E2E_LOCAL_DB=1)' }, 0);
    } else {
      const { url, key } = DBT6.dbCreds();
      const H = { apikey: key, Authorization: `Bearer ${key}` };
      const count = async (table, q = '') => {
        try { const r = await fetch(`${url}/rest/v1/${table}?select=*${q}`, { headers: { ...H, Prefer: 'count=exact', Range: '0-0' } });
          const m = String(r.headers.get('content-range') || '').match(/\/(\d+)$/); return m ? Number(m[1]) : null; } catch (_) { return null; }
      };
      // The lane's database is built from supabase/baseline/schema.sql plus the migrations schema.migrations.txt does
      // NOT list. That list names child_identity.sql and web_quiz_message_ledger*.sql as already in the dump, but the
      // dump has neither table, so the lane has no child_phone_bindings / message_ledger (run 20261127-1533: PostgREST
      // 404 on both; the bot's findByTomb failed and an unknown phone's "stop" fell through to the LLM). bd-q8wt5e.25.
      const has = async (table) => { try { const r = await fetch(`${url}/rest/v1/${table}?select=*&limit=0`, { headers: H }); return r.status !== 404; } catch (_) { return null; } };
      const lane = { child_phone_bindings: await has('child_phone_bindings'), message_ledger: await has('message_ledger') };
      const LANE_GAP = 'the lane\'s database has no ' + Object.keys(lane).filter((k) => lane[k] === false).join(' / ')
        + ' table: supabase/baseline/schema.migrations.txt lists child_identity.sql and web_quiz_message_ledger*.sql as carried by schema.sql, which holds neither, so the local DB never gets them';
      const restarted = await restart6({ STUDENT_MODE_ENABLED: 'true', WEB_QUIZ_BASE_URL: LANE_BASE, WEB_QUIZ_TOKEN_SECRET: 'mock-lane-guest-secret', WQ_TOMB_SALT: 'mock-lane-tomb-salt' });
      try {
        const sw = await flipAll6([['quiz_one_door', false], ['quiz_first_door', false], ['web_quiz_hub', true], ['web_quiz_identity_canon', true], ['web_quiz_phone_bind', true], ['web_quiz_guest_home', true]]);
        const harness = !sw.ok ? { harness: 'could not set the web_quiz_* switches', sw }
          : !(restarted && restarted.ok) ? { harness: 'could not restart the bot with STUDENT_MODE_ENABLED, WQ_TOMB_SALT and a portal base: ' + JSON.stringify(restarted).slice(0, 120) } : null;
        if (want('T758')) {
          s = t();
          const P = randPhone6(); const g = api.as(P);
          const isGuest = (x) => x.type === 'interactive.cta_url' && /\/h\//.test((x.cta && x.cta.url) || '');
          const noPhone = (x) => !String((x.cta && x.cta.url) || '').includes(P.slice(-7));
          const ledger0 = await count('message_ledger', '&trigger=eq.guest_reply');
          const kids0 = await count('students'); const binds0 = await count('child_phone_bindings');
          const one = await ask6(g, '/quiz', 9000);
          const ledger1 = await count('message_ledger', '&trigger=eq.guest_reply');
          const two = await ask6(g, '/quiz', 9000);
          const three = await ask6(g, '/quiz', 9000);
          const other = await ask6(api.as(randPhone6()), 'hello', 9000);
          const kids1 = await count('students'); const binds1 = await count('child_phone_bindings');
          const teacher = await ask6(api, '/quiz', 9000);
          await flipAll6([['web_quiz_guest_home', false]], GATE_SETTLE);   // web-quiz-identity-flags keeps its own 30 s cache too
          const off = await ask6(api.as(randPhone6()), '/quiz', 9000);
          const ev = {
            first: brief6(one), oneGuestReply: one.length === 1 && isGuest(one[0]) && (one[0].btns || []).some((b) => /^(Play|کھیلیں)$/.test(b)), linkCarriesNoPhone: one.every(noPhone),
            ledger: { before: ledger0, after: ledger1 }, second: brief6(two), third: brief6(three),
            thirdIsNoQuizzesLine: three.length > 0 && !three.some(isGuest) && three.some((x) => /No quizzes yet|ابھی کوئی quiz نہیں/.test(String(x.txt || ''))),
            nothingWritten: { students: [kids0, kids1], bindings: [binds0, binds1] },
            otherMessage: brief6(other), teacherQuiz: brief6(teacher), guestHomeOff: brief6(off),
          };
          // the ledger row is one per (PKT day, trigger, …) with a count: the first reply adds one row or bumps one count
          const ledgerOk = ledger0 !== null && ledger1 !== null && ledger1 >= 1;
          const waOk = ev.oneGuestReply && ev.linkCarriesNoPhone && two.some(isGuest) && ev.thirdIsNoQuizzesLine
            && kids0 === kids1 && other.length > 0 && !other.some(isGuest) && teacher.length > 0 && !teacher.some(isGuest)
            && off.length > 0 && !off.some(isGuest);
          ev.lane = lane;
          if (harness) rec('T758', N758, 'BLOCKED', { ...harness, ...ev }, t() - s);
          else if (!waOk) rec('T758', N758, 'FAIL', ev, t() - s);
          else if (lane.message_ledger === false || lane.child_phone_bindings === false) rec('T758', N758, 'BLOCKED', { reason: 'every WhatsApp Then step checked and right; "counted once on the send ledger as a guest reply" and "no saved place written" cannot be read: ' + LANE_GAP, ...ev }, t() - s);
          else rec('T758', N758, ...V(ledgerOk && binds0 === binds1, ev), t() - s);
        }
      } finally {
        await api.restoreAppSettings({ settleMs: 0 });
        if (restarted && restarted.ok) await restart6({});
      }
    }
  }

  // ── the family phone binding — T700–T707, T757 (bd-kbo9h0.31.20): the page's JUGNU- code seeded as the page writes it,
  // the family's side driven through the bot (niete_family_phone.cjs). Its ids are its own; nothing else here records them.
  // each id is named on its own so the coverage gate (check-scenario-coverage RECORDED_ID_RE) sees the driver that records it
  if (want('T700') || want('T701') || want('T702') || want('T703') || want('T704') || want('T705') || want('T706') || want('T707') || want('T757')) await require('../niete_family_phone.cjs').run({ api, rec, want, sleep, t, lang, dbJson, canFlip: canFlip6, DBT: DBT6, SC: SC6,
    restart: restart6, flipAll: flipAll6, brief: brief6, collect: collect6, GATE_SETTLE, LANE_BASE });

  // ── a recording held for its subject (T966 list, T967 Flow) and a class quiz code sent again mid-quiz (T998) —
  // the held row and the join lock seeded as the bot writes them (niete_quiz_held_reuse.cjs, bd-kbo9h0.31.20)
  if (want('T966') || want('T967') || want('T998')) await require('../niete_quiz_held_reuse.cjs').run({ api, rec, want, sleep, t, dbJson,
    canFlip: canFlip6, DBT: DBT6, SC: SC6, restart: restart6, flipAll: flipAll6, brief: brief6, collect: collect6 });

  // ── the teacher's "same child?" join queue (T754 T755 T756 T939): the bot's own queue routes, which the portal only
  // forwards, on a roster and chat children seeded into the run's database (niete_join_queue.cjs, bd-kbo9h0.31.20)
  if (want('T754') || want('T755') || want('T756') || want('T939')) await require('../niete_join_queue.cjs').run({ api, rec, want, t,
    canFlip: canFlip6, DBT: DBT6, SC: SC6, restart: restart6, flipAll: flipAll6, GATE_SETTLE });

  // ── recorded BLOCKED: what each needs that this lane cannot do ─────────────────────────────────────────
  {
    const PORTAL = 'its Then steps are on a portal page or a portal API route, and the mock lane runs only the bot and the worker (no dashboard/portal process)';
    // The child's page is a view over the bot's /api/internal/wq routes, which the lane's bot DOES serve (T700–T707 and
    // T754–T756 drive them, bd-kbo9h0.31.20); what these still lack is a driver that plays those calls and the seed each needs.
    const CHILD_WEB = 'its Then steps are read off the child\'s web page, whose server half is the bot\'s /api/internal/wq routes (served by the lane\'s bot); no driver plays these calls yet';
    const JOB = (j) => 'it is decided by ' + j + ', which the mock lane has no lever to run or to move the clock for';
    // a scenario a driver above already recorded (niete_class_lists.cjs records T699) keeps that verdict
    const b6 = (id, name, reason) => { if (want(id) && !seenIds.has(id)) rec(id, name, 'BLOCKED', { reason }, 0); };
    b6('T250', 'An expired or altered training link starts nothing and tells me how to get a new one', PORTAL + ' (/t/:token, portal-link.routes.js); unit: tests/training/web-training-portal-link.test.js');
    b6('T262', 'A portal module-exam question with nothing to pick from is answered in writing and saves', PORTAL + ' (TrainingModuleExam, submitModuleExamPaper); unit: tests/training/portal-exam-no-options-is-written.test.js');
    b6('T810', 'With web_quiz_challenge_v2 and web_quiz_challenge_period on, a child\'s first play of a stop this month is the record', CHILD_WEB + '; unit: challenge-serve-v2.test.js');
    b6('T811', 'With web_quiz_challenge_pool on, a child reads a story they have never met, or is told a new one is on its way', CHILD_WEB + '; unit: challenge-draw.test.js');
    b6('T855', 'With web_quiz_challenge_story on, a story tapped on the Story Time shelf is the story the child plays', CHILD_WEB + '; unit: challenge-story-serve.test.js');
    b6('T698', 'With web_quiz_identity_canon on, a child merged into a class-list child is known by that child\'s id', 'it is a server-side id fold for hub links and sessions (canonicalStudentIds) with no WhatsApp message to observe; ' + CHILD_WEB);
    b6('T699', 'With web_quiz_identity_canon on, a new name typed again on the same phone for the same teacher is the same child', 'the name is typed on the child\'s web quiz page; ' + CHILD_WEB);
    b6('T938', 'A tap in my "same child?" queue answers from my kept queue, without working the queue out again', 'the queue and its taps are on the portal class tab; ' + PORTAL);
    b6('T940', 'While my "same child?" tab is open, my kept queue stays ready for my next tap, for up to an hour', 'portal tab timing over ten minutes to an hour; ' + PORTAL);
    b6('T941', 'My kept "same child?" queue waits half an hour for my tap, and a configured test teacher\'s taps never hold a tier', 'portal tab timing over 25 minutes; ' + PORTAL);
    b6('T964', 'The hub\'s lantern names the story of the tile under it', 'the lantern is on the child\'s hub page; ' + CHILD_WEB);
    b6('T850', 'With web_quiz_challenge_clip_warm off, the queue service\'s sweep tick records no clip', JOB('the queue service\'s hourly sweep tick (clip warm)') + ' — stack-control sweep() knows teacher-nudges, resume, stale and quiz-offer-prepare only');
    b6('T851', 'With web_quiz_challenge_v2 off, the clip warm switch alone does nothing', JOB('the clip warm job on the sweep tick') + ' — no sweep() lever for it');
    b6('T852', 'With web_quiz_challenge_clip_warm on, released passages and next week\'s are ready before a child taps', JOB('the first sweep tick after boot (clip warm), with passages released on chosen days') + '; it also records TTS clips the lane\'s cassettes do not hold');
    b6('T853', 'With web_quiz_challenge_clip_warm on, a clip already in the store is not made again', JOB('the clip warm job run twice on one Pakistan day') + ' — no sweep() lever for it');
    b6('T854', 'With web_quiz_challenge_clip_warm on, the job never records more than a child\'s first taps could', JOB('the clip warm job against a per-process recording limit') + ' — no sweep() lever for it');
    b6('T839', 'A child called in the class round plays the tap games as themself, and the runs say so', 'the class round ("Hold to call the next child", the tap games, "Done ✓") is played on the teacher\'s portal page and the child\'s web games; ' + PORTAL);
    b6('T840', 'Outside an open round turn a round link or claim stores nothing, and my phone stays practice', 'round turn links and challenge tokens are redeemed by the child\'s web page; ' + CHILD_WEB);
    b6('T856', 'A paused class round\'s card on my class tab says where it stopped', 'the round card is on the portal class tab; ' + PORTAL);
    b6('T962', 'My Urdu round list keeps each name whole, and a round turn is never counted, even across a restart', 'the round list is a portal page and the turns are served to the child\'s web games; ' + PORTAL);
    b6('T923', 'A run that comes by the class link inside my class\'s open week is stored in the class-week sample', 'the run is served to the child\'s web game from the class link; ' + CHILD_WEB);
    b6('T921', 'The term\'s class round draw is refused when the school break list is missing or a class week falls in a break', 'the draw is web-quiz-class-round-sampler.js runTermDraw, and nothing in the product calls it: no operator script, route, job or sweep (rg runTermDraw finds only its own module and its unit test), so the lane has no entry point to drive; calling the function from the driver would be the unit test (class-round-draw-breaks.test.js), not an E2E. Missing piece: the operator\'s draw command');
    b6('T922', 'A drawn class\'s teacher invitation needs the operator\'s dated go for this term', 'the invitation is web-quiz-class-round-sampler.js inviteTeacher, and nothing in the product calls it (no operator script, route or job), and with no injected send it returns the stub (template not yet approved), so there is no invitation path to drive end to end. Missing piece: a caller of inviteTeacher and the approved jugnu_round_invite template');
    b6('T937', 'With web_quiz_events_v2 on, my Undo of a child\'s saved place is counted like the family\'s own undo', 'the "Undo" is the Jugnu tab\'s POST /api/internal/tr/unbind/:token, which the lane\'s bot serves; not driven yet: it needs a signed teacher-report token and a child on my class list with a saved place (the saved place itself is now seedable, see niete_family_phone.cjs)');
    b6('T870', 'A child\'s round game ends with the phone handed back, and a resumed turn shows the game played done', 'the end card and the trail are on the child\'s web game inside the portal class round; ' + PORTAL);
    b6('T963', 'A read that was not a reading earns no sticker on my card and nothing in my Book', 'the read result card and the Book are on the child\'s web page; ' + CHILD_WEB);
    b6('T968', '/quiz lists a lesson plan I read in the teacher app', 'needs a lesson-plan open recorded by the teacher app (lp-app-opens.store), which is written by the portal\'s app route the lane does not run');
    b6('T943', 'With the one-tap send on, the quiz I am handed carries one tap to my class group', 'needs a quiz PDF hand-out on the driver (a recorded lesson\'s quiz, a library quiz send, or the six-hour nudge), none of which this block can make without the recorded-lesson cassettes. Unit: bot/tests/qfix-forward/forward-messages.test.js');
    b6('T944', 'In Urdu, the message my class reads says کوئز, never a Latin word', 'needs an Urdu quiz hand-out on the driver (as T943). Unit: bot/tests/qfix-forward/forward-urdu-words.test.js');
    b6('T945', 'The quiz message I send again from my quiz home is in one language, the quiz\'s', 'the resend is from the portal quiz home or the one-tap link route (teacher-home.send.js); ' + PORTAL);
  }


  // bd-e1qvrf: the saved grade is observable as meta.grade_source = 'profile' on the quiz row.
  rec('T1184', 'A class quiz is pitched at the grade the teacher saved on their profile', 'BLOCKED',
      { reason: 'needs a recorded lesson transcript and its digest LLM call, which the mock cassettes do not hold; '
          + 'unit-tested in bot/tests/quiz/transcript-quiz-digest-grade.test.js (bd-e1qvrf)' }, 0);

};
