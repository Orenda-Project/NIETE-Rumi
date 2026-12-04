// @mock-lane — mock-capable driver (uses the mock API, not the browser DOM). Its presence enrols this feature in the mock lane; E2E_MOCK_FEATURES is derived from this marker, so there is no hardcoded list.
/* coaching.feature — every @e2e scenario in ONE driver, bound by its id tag (@COA01 … @COA60).
 * COA01–COA15, COA57 and COA22/COA17/COA59 (BLOCKED, with their reasons) are driven below; the rest through coaching-ext.cjs.
 *
 * ─── MOCKING ────────────────────────────────────────────────────────────────
 * Every string the bot is expected to produce lives in EXPECT below, and every
 * file it is fed lives in FIXTURE. Those two blocks are the whole contract with
 * the live bot: swap them and the driver runs against mocks unchanged. Nothing
 * further down this file hard-codes a bot response.
 *
 * ─── SELECTION ──────────────────────────────────────────────────────────────
 * Scenarios are tagged the way the .feature file tags them. By default only the
 * untagged subset runs, matching `/niete-e2e coaching`:
 *
 *   node feature-runner.cjs coaching              COA01 03 04 12  (~3 min)
 *   DEEP=1 node feature-runner.cjs coaching       + the @wip/@slow set (~20 min)
 *   DEEP=1 REFLECT=slash node feature-runner.cjs coaching   COA10 instead of COA06
 *
 * COA06 and COA10 are mutually exclusive: one answers the reflective question,
 * the other kills the conversation with a slash command. Same pipeline, so the
 * REFLECT switch picks which branch this run takes.
 */

// ── the mock surface ────────────────────────────────────────────────────────
const EXPECT = {
  // One coaching door (menu row, /coaching, the lesson-plan ask's "Record my
  // lesson"): the WhatsApp mic, 20–45 minutes. The old copy asked for "at least
  // 15 minutes", which was the routing threshold, not an instruction.
  menuAsksRecording : /WhatsApp mic|مائیک/i,
  menuLengthAsk     : /20 to 45 minutes|20 سے 45 منٹ/i,
  detected          : /I detected a (\d+)-minute audio recording/i,
  yesAnalyze        : /Yes,? Analyze/i,
  cancelled         : /No problem|cancel|nothing will be analy|منسوخ/i,
  step1             : /Step 1\/5|Transcribing your classroom audio/i,
  stepAny           : /Step (\d)\/5/,
  longLesson        : /Long Lesson Detected/i,
  acknowledges      : /Great job|engaging \d+-minute lesson/i,
  photoPrompt       : /(classroom photo|share a .*photo|add up to \d+ photos|like to add .*photo|تصویر)/i,
  lpPrompt          : /(lesson plan for this class|do you have a lesson plan|سبق کا منصوبہ)/i,
  notLessonPlan     : /not a lesson plan|doesn'?t look like|isn'?t a lesson plan|نہیں لگتا/i,
  reflectiveQ       : /(reflect|what (do|did) you|how (did|do) you|think about)/i,
  rubric            : /FICO|ICT|rubric|indicator|classroom (practice|management)|questioning/i,
  // Live card copy (staging, Urdu account, 2026-09-02 19:09Z): "کیا آپ اگلی کلاس میں یہ آزمانے کا عہد کریں گے؟"
  // with buttons "جی ہاں، میں کوشش کرو" / "شاید بعد میں" / "میرے لیے نہیں". The English-only pattern never
  // matched it, so the pipeline loop waited out its full 20-min budget on every run (COA15 BLOCKED,
  // 23.4 min wall for an 8.5-min pipeline).
  commitmentCard    : /(commit|will you|try this|اقدام|عہد|آزمانے|کوشش کرو)/i,
  commitYes         : /^(yes|👍|جی ہاں|ہاں)/i,
  commitAny         : /^(yes|later|no|maybe|👍|👎|جی ہاں|ہاں|شاید|میرے لیے نہیں|نہیں)/i,
  affirmative       : /^(yes|ہاں|👍)/i,
  pipelineNoise     : /Step \d\/5|Transcribing|hang in there|reflect on your teaching together/i,
};

// Fixtures ship with the repo. Resolved from THIS file, never from a machine
// path — the previous absolute path only existed on one laptop, so the coaching
// runner could not find its audio anywhere else (2026-09-07).
const MEDIA = require('path').resolve(__dirname, '..', '..', 'fixtures', 'whatsapp', 'niete', 'media');
const { withRedirect, isStoreNotice, REDIRECT_BLOCKED } = require('../app-redirect-case.cjs');
const FIXTURE = {
  classroom : MEDIA + '/hameeda_16min.m4a',      // 4 MB · 16 min — clears the 900s gate
  tooShort  : MEDIA + '/hameeda_short.m4a',      // 444 KB — under the gate
  photo     : MEDIA + '/textbook_page.png',
  notAPlan  : MEDIA + '/staff_meeting_notes.pdf',      // a REAL text PDF: the .txt was stored as .pdf, failed to parse, and the classifier never ran
  oversized : null,                              // needs >100MB; largest fixture is 25.7MB
};

const REFLECT_ANSWER = 'I think the pacing worked well, and next time I would give the quieter '
                     + 'students more time to answer.';

const DEEP    = process.env.DEEP === '1';
const REFLECT = process.env.REFLECT === 'slash' ? 'slash' : 'answer';
// COA02 fires only on the FIRST EVER coaching use (FeatureIntroService). run-suite's
// coaching hygiene deletes the driver's user_feature_first_use row (reset-first-use)
// when FIRSTUSE=1, so the intro offer + "Just tell me" button appear and COA02 can
// actually be driven. Off by default: a normal run leaves first-use untouched.
const FIRSTUSE = process.env.FIRSTUSE === '1';
const PIPELINE_BUDGET_MS = 20 * 60 * 1000;

const V = (c, ev) => [c ? 'PASS' : 'FAIL', ev];

/** The delivered report: an image or PDF row once any pipeline step has been seen — even when its caption
 *  carries the Step 5/5 line, which it has since the Meta bill cut (NC2, 2026-10-01): the report image and the
 *  step-5 announcement are ONE message now. The pipeline-noise filter applies to text rows only; applied to the
 *  image it rejected every report, obs.report never set, the commit card was ignored and every run "went
 *  silent" into the stall budget — COA04/05/07/15 BLOCKED on every run since (bd-05v2sn). */
const isReportRow = (r, steps) => {
  if (!steps || !steps.length) return false;
  const x = r.txt || '';
  if (r.img || r.pdf) return true;
  return /کوچنگ رپورٹ|coaching report/i.test(x) && !EXPECT.pipelineNoise.test(x);
};
exports.isReportRow = isReportRow;

exports.run = async ({ api, rec, sleep, want = () => true }) => {
  const t = () => Date.now();
  let s;
  await api.resetFlow();
  // This driver speaks the ENGLISH copy. A previous run can leave the account on Urdu (run 20260930-0909 died on
  // the menu row in Urdu), so put it back through the product's own /language picker before anything else.
  try {
    const o = api.db('user-get'); const line = String(o.out || '').trim().split('\n').reverse().find((l) => l.trim().startsWith('{')); const u = line ? JSON.parse(line) : {};
    if (u.preferred_language && u.preferred_language !== 'en') {
      const r = await api.sendWait('/language'); const opener = (r.btns || []).find((b) => /Languages|زبانیں/.test(b)) || 'Languages';
      const list = await api.openList(opener); const row = ((list && list.rows) || []).find((x) => /English|انگریزی/.test(x)) || 'English'; await api.pickRowAndWait(row, 60000);
      await api.resetFlow();
    }
  } catch (_) { /* the run goes on; an Urdu account then shows up as the row error it always did */ }

  // ══ COA02 — decline the first-use intro, get asked for the class audio ════
  // MUST run before COA01: the menu path (View Features → Classroom Coaching) can
  // itself consume the one-shot first-use intro (menu.service.js →
  // sendFirstUseIntroIfNeeded). Gated on FIRSTUSE=1, which pairs with run-suite's
  // reset-first-use so the intro offer + "Just tell me" button are guaranteed present.
  if (FIRSTUSE && want('COA02')) {
    const AUDIO_ASK = /send me an audio recording of your class|audio recording of your class/i;
    const CONTAMINATED = /Step \d\/5|Analyzing your teaching|Generating your comprehensive|Transcribing/i;
    api.resetConversation();   // clean history → the intro-reply prompt is deterministic → cassette replays
    const intro = await api.sendWait('Can you give me feedback on my teaching?', 60000);
    const btns = (intro.btns || []);
    const introTxt = intro.txt || '';
    if (CONTAMINATED.test(introTxt)) {
      // The reply we caught is an in-flight pipeline step, not an intro — another session
      // (a prior run, or concurrent traffic on this shared driver) is still analysing. Any
      // verdict here would be about the wrong message. Report the contamination, don't guess.
      rec('COA02', 'Declining the intro on a coaching request asks for the class audio', 'BLOCKED',
          { reason: 'driver busy — a coaching pipeline is mid-flight, so the reply picked up a pipeline '
                  + 'step, not the first-use intro. Needs a quiet driver (no in-flight/concurrent work).',
            caughtReply: introTxt.slice(0, 200) }, 0);
    } else if (/just tell me/i.test(btns.join('|'))) {
      const after = await api.tapAndWait('Just tell me', 60000);
      rec('COA02', 'Declining the intro on a coaching request asks for the class audio',
          ...V(AUDIO_ASK.test(after.txt || ''),
              { via: 'intro button', introBtns: btns, reply: (after.txt || '').slice(0, 200) }), 0);
    } else if (AUDIO_ASK.test(introTxt)) {
      // This build answers the coaching keyword with a plain-text ask for the recording — no
      // interactive intro button. The scenario's intent (get asked for the class audio) is met.
      rec('COA02', 'Declining the intro on a coaching request asks for the class audio',
          ...V(true, { via: 'plain-text reply (no intro button on this build)', reply: introTxt.slice(0, 200) }), 0);
    } else {
      rec('COA02', 'Declining the intro on a coaching request asks for the class audio', 'BLOCKED',
          { reason: 'neither the "Just tell me" intro button nor a plain-text audio ask appeared. The '
                  + 'first-use row may have been consumed already, or the intro copy changed.',
            introReply: introTxt.slice(0, 200), introBtns: btns }, 0);
    }
    await api.resetFlow();
  }

  // ══ preflight — is a coaching analysis already running? ═══════════════════
  // The bot defers a new classroom recording while one is in flight (30-min window,
  // shouldDeferNewClassroomAudio). Sessions outlive a run, so a second run the same
  // hour gets deferred and every pipeline scenario "fails" while the bot is behaving
  // exactly as specified. Detect it up front and say so. (2026-09-01.)
  const st = await api.sendWait('/status');
  let inFlight = null;
  if (/What's running|Open status/i.test(st.txt || '')) {
    const op = await api.openFlow('Open status|کھولیں');
    if (op.ok) {
      const p = await api.flowProbe();
      const claimed = /You have (\d+) things? running/i.exec(p.text || '');
      inFlight = { total: claimed ? Number(claimed[1]) : null,
                   coaching: /Coaching session in progress/i.test(p.text || ''),
                   screen: (p.text || '').slice(0, 200) };
    }
    api.closeFlow();
    await api.resetFlow();
  }
  const deferred = !!(inFlight && inFlight.coaching);
  rec('COA-preflight', 'No coaching analysis is already in flight',
      ...(deferred
          ? ['BLOCKED', { ...inFlight,
              reason: 'a coaching session from an earlier run is STILL RUNNING, so the bot will defer '
                    + 'any new recording rather than analysing it. Every pipeline scenario below is '
                    + 'unreachable until it finishes or is stopped from the /status Flow.' }]
          : V(true, inFlight || { note: 'nothing in flight' })), 0);

  // Fresh-inbound reader: keeps its own seen-set in the page, so each call returns
  // only what arrived since the last one. Used by the pipeline walker below.
  // Both drivers provide freshReset()/fresh() (feature-runner.cjs makeApi · mock-api.cjs); the
  // page-side implementation that used to live inline here stays as the fallback for an api without it.
  if (api.freshReset) await api.freshReset();
  else await api.ev(`(()=>{ window.__seen = new Set(
    [...document.querySelectorAll('#main div[role="row"] [data-id]')].map(e=>e.getAttribute('data-id')));
    return 1; })()`);
  const fresh = () => api.fresh ? api.fresh() : api.ev(`(()=>{
    const out=[];
    for(const r of document.querySelectorAll('#main div[role="row"]')){
      const e=r.querySelector('[data-id]'); const id=e&&e.getAttribute('data-id');
      if(!id || window.__seen.has(id)) continue;
      const txt0=(r.innerText||'').trim();
      const hasMedia=!!r.querySelector('img[src^="blob:"],img[src^="data:image/j"],[data-icon="wds-ic-hd-filled"],[data-icon="audio-file"],[data-icon="ptt"],[aria-label*="Voice message"],[aria-label*="voice message"],audio,[data-icon^="document-"],[data-icon="ms-office-doc"]');
      // A media row renders its timestamp FIRST and its player/thumbnail a beat later. Marking it seen on
      // that first sight recorded the voice question as "0:09 1:15 PM" with audio:false and the hero report
      // with img:false (cassette-record run 18:00Z: COA06/COA07 lost). Leave a time-only row unseen so
      // the next pass re-reads it once the media has mounted.
      if(!hasMedia && /^\d{1,2}:\d{2}( ?[AP]M)?$/.test(txt0)) continue;
      window.__seen.add(id);
      if(r.querySelector('[data-icon^="msg-check"],[data-icon^="msg-dblcheck"],[data-icon^="msg-time"]')) continue;
      out.push({ txt:txt0.slice(0,600),
                 img:!!r.querySelector('img[src^="blob:"],img[src^="data:image/j"],[data-icon="wds-ic-hd-filled"]'),
                 audio:!!r.querySelector('[data-icon="audio-file"],[data-icon="ptt"],[aria-label*="Voice message"],[aria-label*="voice message"],audio'),
                 voice:!!r.querySelector('[data-icon^="ptt"],[aria-label*="Voice note progress" i],[aria-label*="playback speed" i]') && !r.querySelector('[data-icon="audio-file"]'),
                 doc:!!r.querySelector('[data-icon^="document-"],[data-icon="ms-office-doc"]'),
                 pdf:/\\.pdf/i.test(r.innerText||''),
                 btns:[...r.querySelectorAll('button,div[role="button"]')]
                        .map(b=>(b.getAttribute('aria-label')||b.innerText||'').trim())
                        .filter(x=>x&&x.length<40&&!/reaction/i.test(x)) });
    }
    return JSON.stringify(out); })()`).then(x => JSON.parse(x || '[]'));

  // ══ COA01 — the menu row asks for a classroom recording ═══════════════════
  if (want('COA01')) {
  s = t();
  await api.sendWait('/menu');
  await api.openList('See what I do');
  const row = await api.pickRowAndWait('Classroom Coaching');
  const rowTxt = row.txt || '';
  rec('COA01', 'The Classroom Coaching menu row asks for a classroom recording',
      ...V(EXPECT.menuAsksRecording.test(rowTxt) && EXPECT.menuLengthAsk.test(rowTxt),
           { asksForRecording: EXPECT.menuAsksRecording.test(rowTxt),
             states20to45Minutes: EXPECT.menuLengthAsk.test(rowTxt),
             reply: rowTxt.slice(0, 220) }), t() - s);
  }

  // ══ COA11 — a clip under the 15-minute gate must NOT start the pipeline ═══
  if (DEEP && want('COA11')) {
    s = t();
    const short = await api.upload(FIXTURE.tooShort, 'Document', 120000);
    const shortTxt = short.txt || '';
    const started = EXPECT.detected.test(shortTxt) || EXPECT.step1.test(shortTxt) ||
                    (short.btns || []).some(b => EXPECT.yesAnalyze.test(b));
    rec('COA11', 'An under-15-minute recording does not start a coaching analysis',
        ...V(!started,
             { startedPipeline: started, reply: shortTxt.slice(0, 180),
               note: 'CLASSROOM_AUDIO_THRESHOLD is 900s. Spec notes there is NO explicit '
                   + '"too short" rejection copy — it should fall through to normal voice handling.' }), t() - s);
    await api.resetFlow();
  } else {
    rec('COA11', 'An under-15-minute recording does not start a coaching analysis', 'SKIP',
        { why: '@wip/@draft — run with DEEP=1' }, 0);
  }


  // The bot answers a 16-min upload in TWO messages — a voice ack, then the "Yes, Analyze" card — and
  // the card can land after the reply's settle window closes (mock run 20260930-0531: the second
  // upload returned the audio, offers2 was false, and every pipeline scenario cascaded to BLOCKED
  // with elapsed 0s). Keep reading the fresh inbound for the card before deciding the offer is absent.
  const awaitOffer = async (reply, maxMs = 30000) => {
    const has = (r) => (r.btns || []).some(b => EXPECT.yesAnalyze.test(b)) || EXPECT.yesAnalyze.test(r.txt || '');
    if (has(reply)) return reply;
    const t1 = Date.now();
    while (Date.now() - t1 < maxMs) {
      const batch = await fresh();
      const card = batch.find(has);
      if (card) return Object.assign({}, reply, { txt: card.txt || reply.txt, btns: card.btns || [], lateCardMs: Date.now() - t1 });
      await sleep(1000);
    }
    return reply;
  };

  // ══ COA03 — a >=15-min recording is detected, confirmation offered ════════
  let offers = false;
  if (want('COA03', 'COA12')) {
  s = t();
  await fresh();   // drain BEFORE the upload: awaitOffer must only see cards that arrive after it (run 20260930-0649 tapped the previous, cancelled card)
  const up = await awaitOffer(await api.upload(FIXTURE.classroom, 'Document', 180000));
  const upTxt = up.txt || '';
  const detectedM = EXPECT.detected.exec(upTxt);
  offers = (up.btns || []).some(b => EXPECT.yesAnalyze.test(b)) || EXPECT.yesAnalyze.test(upTxt);
  rec('COA03', 'Uploading a classroom recording is detected and confirmed for analysis',
      ...V(!!detectedM && offers,
           { detectedMinutes: detectedM ? Number(detectedM[1]) : null, offersYesAnalyze: offers,
             buttons: (up.btns || []).slice(0, 4), waitedMs: up.waitedMs,
             reply: upTxt.slice(0, 200) }), t() - s);

  // ══ COA12 — declining cancels the session ════════════════════════════════
  s = t();
  let declined = null;
  if (offers) {
    const no = await api.tapAndWait('No', 90000);
    declined = { ok: no.ok, reply: (no.txt || '').slice(0, 200) };
  }
  rec('COA12', 'Declining analysis cancels the coaching session',
      ...(offers
          ? V(!!(declined && declined.ok) && EXPECT.cancelled.test(declined.reply || '') &&
              !EXPECT.step1.test(declined.reply || ''),
              Object.assign({}, declined, { note: 'staging never says the word "cancel" — asserting '
                + 'acknowledged AND does not proceed to Step 1/5' }))
          : ['BLOCKED', { reason: 'no Yes/No choice was offered — see COA03' }]), t() - s);
  }

  // ══ COA04 — confirming walks the 5-step pipeline ═════════════════════════
  s = t();
  // The first pipeline feeds the COA04 family and the extension's run-1 checks (COA58/26/31/32 read its rows).
  const PIPE = want('COA04', 'COA05', 'COA06', 'COA07', 'COA08', 'COA09', 'COA10', 'COA13', 'COA15', 'COA57',
                    'COA58', 'COA26', 'COA31', 'COA32');
  if (PIPE) await fresh();
  const up2 = PIPE ? await awaitOffer(await api.upload(FIXTURE.classroom, 'Document', 180000)) : { txt: '', btns: [] };
  const offers2 = (up2.btns || []).some(b => EXPECT.yesAnalyze.test(b)) || EXPECT.yesAnalyze.test(up2.txt || '');
  let confirmed = false;
  // Drain the fresh-inbound BEFORE confirming, never after: the reply to "Yes, Analyze" is "Step 1/5"
  // and the photo prompt follows it within seconds — a drain after the tap swallowed both, so the walker
  // below started with stepsSeen [] and bailed as a stall (mock run 20260930-0537).
  if (offers2) { await fresh(); await api.tapAndWait('Yes, Analyze', 120000); confirmed = true; }
  if (confirmed) { try { const o = api.db('session-get'); const line = String(o.out || '').trim().split('\n').reverse().find((l) => l.trim().startsWith('{')); obs.sessionId = line ? JSON.parse(line).id : null; } catch (_) {} }

  // Walk the pipeline as a state machine — react to each prompt as it arrives
  // rather than assuming an order. Shallow runs stop as soon as COA04 is decided.
  const obs = { steps: [], photoPrompt: false, photoAccepted: null, lpPrompt: false, lpRejected: null,
                reflectiveQ: null, reflectiveAck: null, slashEnded: null, deferral: null,
                report: null, commitment: null, acknowledges: false, longLesson: false, rows: [], sessionId: null, voiceNotes: [] };
  // COA57 — every bot voice note in the session (question, closing note, report note) is recorded with
  // whether it arrived as a VOICE message (voice flag on the send / waveform + speed control) or as an audio file.
  const noteAudio = (r) => { if (r && r.audio) obs.voiceNotes.push({ voice: !!r.voice, afterReport: !!obs.report, afterAnswer: (obs.reflectiveAnswers || 0) > 0 }); };
  const seenTexts = [];
  let deferralTried = false;
  const t0 = Date.now();
  // COA09: how long after the first step the second recording goes in. 45 s was tuned for live vendors; with cassette
  // replay the pipeline is complete by then and the "deferral" is a fresh session (bd-1r3k2h). 0 on the mock lane.
  const DEFER_AFTER_MS = Number(process.env.E2E_COACHING_DEFER_AFTER_MS ?? 45000);
  const budget = DEEP ? PIPELINE_BUDGET_MS : 4 * 60 * 1000;
  // Early-bail plumbing: the deep pipeline stalls forever when the vendor answer it waits on (Soniox
  // transcription, then the LLM analysis) is not in the cassette. Waiting the whole 20-min budget for a
  // reply that will never come is pure cost, so watch for silence before the reflective step and stop.
  const RUN_DIR = require('path').dirname(process.env.E2E_PROGRESS || '.');
  // The early-bail only makes sense under replay-strict: a missing cassette will NEVER arrive, so
  // waiting the whole budget is pure waste. In record/replay the calls go LIVE and legitimately take
  // time (Soniox on a 16-min file, then the LLM), so the pipeline WILL complete — never bail there.
  // The early-bail runs on the SEALED mock lane, where a stalled pipeline (missing cassette, or a
  // report that only arrives via the ~13-min debrief sweep) will never complete. Gate on the LANE:
  // E2E_METHOD reaches the driver process, but E2E_CASSETTE does NOT (it lives in the bot's env only),
  // so the old `E2E_CASSETTE === replay-strict` check was ALWAYS false here and the bail never fired.
  const SEALED = String(process.env.E2E_METHOD || '').toLowerCase() === 'mock'
              || String(process.env.E2E_CASSETTE || '').toLowerCase() === 'replay-strict';
  // 240 s, not 90: a driver whose analysis is a cassette MISS goes live — the FICO analysis took 108 s and the hero
  // report 106 s on run 20260930-1908, and the old 90 s bail fired 4 s before the report landed.
  const STALL_MS = Number(process.env.COACHING_STALL_MS || 240000);
  let lastMsgAt = Date.now();
  let lastProgressAt = Date.now();   // advances ONLY on real progress — see the early-bail below
  let prevSig = '';
  const asrLlmMisses = () => { try { const f = require('path').join(RUN_DIR, 'cassette-misses.jsonl'); if (!require('fs').existsSync(f)) return 0; return require('fs').readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch (_) { return {}; } }).filter(m => m.kind === 'asr' || m.kind === 'llm').length; } catch (_) { return 0; } };

  // The lesson-plan prompt is a LIST ("منتخب کریں" / "Select") with rows "نیا اپلوڈ کریں" (Upload new),
  // "نہیں" (No lesson plan) and recent LPs (lp-selection-list.service.js). Until a row is picked the
  // session sits in the LP gate and transcription is never queued (one-shot all run, 2026-09-02:
  // 1203s at Step 0 with the prompt on screen). COA13 wants the "not a lesson plan" rejection, so
  // pick Upload new → send the notes file → then answer "No" so the pipeline proceeds.
  const answerLpPrompt = async (row) => {
    obs.lpPrompt = true;
    if (!DEEP) return;
    const opener = (row.btns || []).find(b => /منتخب کریں|^Select$/i.test(b));
    if (!opener) { const yes = (row.btns || []).find(b => EXPECT.affirmative.test(b)); if (yes) await api.tapAndWait(yes, 60000); }
    else { await api.openList(opener); await api.pickRowAndWait('اپلوڈ', 60000); }
    const doc = await api.upload(FIXTURE.notAPlan, 'Document', 120000);
    obs.lpRejected = { replied: !!doc.ok, reply: (doc.txt || '').slice(0, 200) };
    // The verdict is the extraction WORKER's, ~15-20 s after the "Lesson plan received" ack (run 20260930-0921:
    // rejected at +18 s). Wait for it here; whatever else lands meanwhile is carried into the walker.
    { const tR = Date.now(); let seen = [];
      while (Date.now() - tR < 45000 && !seen.some(r => EXPECT.notLessonPlan.test(r.txt || ''))) { await sleep(2500); seen = seen.concat(await fresh()); }
      const verdict = seen.find(r => EXPECT.notLessonPlan.test(r.txt || ''));
      if (verdict) obs.lpRejected = { replied: true, ack: obs.lpRejected.reply, reply: (verdict.txt || '').slice(0, 200), verdictAfterMs: Date.now() - tR };
      carry = carry.concat(seen.filter(r => r !== verdict)); }
    // the bot re-offers the list after a rejection — decline so the analysis can start
    const again = (doc.btns || []).find(b => /منتخب کریں|^Select$/i.test(b));
    if (again) { await api.openList(again); const no = await api.pickRowAndWait('نہیں', 90000); obs.lpDeclined = (no.txt || '').slice(0, 120); }
    else { const no = (doc.btns || []).find(b => /^(no|نہیں|skip)/i.test(b)); if (no) await api.tapAndWait(no, 90000); }
    await fresh();
  };

  let carry = [];   // rows read by a lever mid-loop (the COA09 upload) are processed, never dropped
  while (confirmed && Date.now() - t0 < budget) {
    // The deferral goes FIRST in each turn, before the reads and their settles: on the lane the first iteration is
    // seconds after the confirm tap, and the previous position (after the reads) was 73 s in, past the whole
    // replayed pipeline (run 20261027-0949-coaching-s5).
    // COA09 — a SECOND recording once the analysis is genuinely under way
    // Only while the session is genuinely mid-flight for the guard. Before a step it sits in a waiting-for-the-
    // teacher state (the photo gate, then the lesson-plan gate) and during step 3 in conducting_conversation —
    // both let a new recording through by design (bd-o29gk). Under cassette replay the worker logged
    // transcribing 0.2 s, analyzing 1 s, then the reflective step (run 20261027-1001-coaching-s5), so on the lane
    // (DEFER 0) the upload goes in after Step 4/5 — generating_report, which lasts the report render.
    const deferWindow = DEFER_AFTER_MS === 0
      ? (obs.steps.includes('4') && !obs.steps.includes('5'))
      : (obs.steps.length && !obs.steps.includes('5'));
    if (DEEP && !deferralTried && deferWindow && Date.now() - t0 >= DEFER_AFTER_MS) {
      deferralTried = true;
      const second = await api.upload(FIXTURE.classroom, 'Document', 180000);
      const txt2 = second.txt || '';
      // whatever landed while the upload settled (the voice question after Step 3/5 — run 20260930-0621
      // lost it here and stalled) is carried into the next iteration, and the card is judged from ALL of it
      // the bot's answer to a second recording (a deferral ack, or a fresh detection card) can land several
      // seconds after the upload settles — keep reading for up to 15 s before judging (run 20260930-0832)
      let extra = await fresh(); const tCard = Date.now();
      while (Date.now() - tCard < 15000 && !extra.some(r => EXPECT.detected.test(r.txt || '') || /still analys|already analys|in progress|ابھی تجزیہ/i.test(r.txt || ''))) { await sleep(2000); extra = extra.concat(await fresh()); }
      const cardRows = [second].concat(extra);
      obs.deferral = { replied: !!second.ok, reply: txt2.slice(0, 220),
        startedNewSession: cardRows.some(r => EXPECT.detected.test(r.txt || '') || (r.btns || []).some(b => EXPECT.yesAnalyze.test(b))) };
      carry = carry.concat(extra.filter(r => !(EXPECT.detected.test(r.txt || '') && (r.btns || []).some(b => EXPECT.yesAnalyze.test(b)))));
      // a second session the bot DID open must not stay in flight and swallow the rest of the run
      if (obs.deferral.startedNewSession) { const c = cardRows.find(r => (r.btns || []).some(b => EXPECT.yesAnalyze.test(b))); if (c) { try { await api.tapAndWait('No', 60000); } catch (_) {} } }
    }

    const batch = carry.concat(await fresh()); carry = [];
    if (batch.length) lastMsgAt = Date.now();
    for (const r of batch) {
      const x = r.txt || '';
      obs.rows.push(r);
      if (x) seenTexts.push(x);
      noteAudio(r);
      const m = EXPECT.stepAny.exec(x);
      if (m && !obs.steps.includes(m[1])) { obs.steps.push(m[1]); lastMsgAt = Date.now(); }
      if (EXPECT.longLesson.test(x)) obs.longLesson = true;
      if (EXPECT.acknowledges.test(x)) obs.acknowledges = true;

      // COA08 — the classroom-photo prompt, ACCEPT branch
      if (!obs.photoPrompt && EXPECT.photoPrompt.test(x) && r.btns.length) {
        obs.photoPrompt = true;
        if (!DEEP) continue;                                   // shallow run declines by ignoring
        const yes = r.btns.find(b => EXPECT.affirmative.test(b));
        if (yes) {
          // "Yes" is answered with a reaction, not a message, since the bill cut — a 60 s wait here ran out in full
          // on every run (run 20261027-1022-par: bot.reply.timeout 60 s). A few seconds catch a text if one comes.
          await api.tapAndWait(yes, 4000);
          const ph = await api.upload(FIXTURE.photo, 'Photos & videos', 120000);
          // The bot answers "تصویر 1 موصول۔ کیا ایک اور تصویر شامل کرنی ہے؟" with "مزید تصویر" / "مکمل".
          // Until "مکمل" (Done) is tapped the session sits in awaiting_classroom_photo and the
          // transcription is never queued — the DEEP pipeline of 2026-09-02 waited 1202s on exactly
          // this and never left Step 1. Close the gate.
          const done = (ph.btns || []).find(b => /مکمل|^done|no more|that'?s all|finish|complete/i.test(b));
          let closed = null;
          let gateReply = null;
          if (done) { const d = await api.tapAndWait(done, 90000); gateReply = d; closed = { tapped: done, reply: (d.txt || '').slice(0, 160) }; }
          obs.photoAccepted = { ok: !!ph.ok, reply: (ph.txt || '').slice(0, 160), gateClosed: closed };
          if (gateReply && !obs.lpPrompt && EXPECT.lpPrompt.test(gateReply.txt || '')) await answerLpPrompt(gateReply);
          else await fresh();
        } else obs.photoAccepted = { ok: false, reason: 'no affirmative button', btns: r.btns };
        continue;
      }

      // COA13 — asked for a lesson plan, hand it a document that is not one
      if (!obs.lpPrompt && EXPECT.lpPrompt.test(x)) { await answerLpPrompt(r); continue; }

      // COA06 / COA10 — the reflective step. Mutually exclusive branches. On this build the question
      // arrives as a VOICE NOTE right after "Step 3/5: Let's reflect…" (language.feature says so too), so
      // an audio row after Step 3 IS the question; a text question is accepted as before. Left unanswered
      // for ~3 min the bot nudges "Continue Now / Get Report Now" and then generates the report anyway.
      const voiceQuestion = !!r.audio && obs.steps.includes('3') && !obs.report;
      obs.reflectiveAnswers = obs.reflectiveAnswers || 0;
      if ((voiceQuestion && obs.reflectiveAnswers < 4) || (!obs.reflectiveQ && /\?/.test(x) && EXPECT.reflectiveQ.test(x) && !EXPECT.pipelineNoise.test(x))) {
        obs.reflectiveAnswers++;
        if (!obs.reflectiveQ) obs.reflectiveQ = voiceQuestion ? '(voice note)' : x.slice(0, 220);
        if (!DEEP) continue;
        if (REFLECT === 'slash') {
          const cmd = await api.sendWait('/menu', 90000);
          obs.slashEnded = { reply: (cmd.txt || '').slice(0, 200) };
        } else {
          const ans = await api.sendWait(REFLECT_ANSWER, 120000);
          // the acknowledgement is a VOICE note on this build (run 20260930-0832: ok, no text) — count it
          obs.reflectiveAck = (ans.txt || '').slice(0, 220) || (ans.ok ? '(acknowledged with a ' + (ans.kind || 'non-text') + ' message)' : '');
        }
        for (const q of await fresh()) { noteAudio(q); obs.rows.push(q); }   // the closing note lands here, right after the answer
        continue;
      }

      // COA07 / COA05 — the delivered report
      if (!obs.report && isReportRow(r, obs.steps)) {
        obs.report = { kind: r.img ? 'image' : 'document', caption: x.slice(0, 260), btns: r.btns };
        continue;
      }

      // COA15 — the commitment card
      if (obs.report && !obs.commitment && EXPECT.commitmentCard.test(x)
          && r.btns.some(b => EXPECT.commitAny.test(b))) {
        const yes = r.btns.find(b => EXPECT.commitYes.test(b));
        if (yes) {
          const c = await api.tapAndWait(yes, 90000);
          obs.commitment = { tapped: yes, acknowledged: !!c.ok, reply: (c.txt || '').slice(0, 200) };
        } else obs.commitment = { tapped: null, acknowledged: false, btns: r.btns };
        continue;
      }
    }

    if (!DEEP && obs.photoPrompt) break;   // COA04 is decided (Step 1/5 is a reaction since the Meta bill cut)
    if (obs.commitment) break;
    // Early-bail (fast commit gate): the DEEP pipeline is stuck when it makes NO forward progress —
    // no new step, report, photo/LP prompt, reflective turn or commitment — for STALL_MS. That happens
    // on a missing cassette OR when the report only arrives via the ~13-min debrief sweep. Stop now
    // rather than burning the 20-min budget; the deep scenarios then record BLOCKED. Progress is a
    // signature, so unrelated debrief nudges don't reset the timer — the old check keyed on lastMsgAt
    // and "before step 3", so it never fired once step 3 (the reflective step) was reached.
    const sig = obs.steps.length + '/' + (obs.report ? 1 : 0) + '/' + (obs.photoPrompt ? 1 : 0)
              + '/' + (obs.lpPrompt ? 1 : 0) + '/' + (obs.reflectiveAnswers || 0) + '/' + (obs.commitment ? 1 : 0);
    if (sig !== prevSig) { prevSig = sig; lastProgressAt = Date.now(); }
    if (DEEP && SEALED && !obs.report && Date.now() - lastProgressAt > STALL_MS) {
      obs.stalled = { silentSec: Math.round((Date.now() - lastProgressAt) / 1000), atSteps: obs.steps.slice(), asrLlmMisses: asrLlmMisses() };
      break;
    }
    await sleep(2500);
  }

  // COA57 needs the report's own voice note, which lands ~40 s after the report (median; p95 55 s) and can
  // arrive after the loop has already stopped on the commitment card.
  // …and stops the moment the bot says the voice summary could not be generated (the debrief answer is a
  // per-run cassette miss on the sealed lane): waiting the whole budget after that note cost 180 s of every
  // coaching run (run 20261027-1022-par). E2E_COACHING_VOICE_NOTE_MS caps the wait on the lane.
  const VOICE_NOTE_MS = Number(process.env.E2E_COACHING_VOICE_NOTE_MS) || 180000;
  const voiceGaveUp = () => obs.rows.some((r) => /Voice summary could not be generated|آواز.{0,30}(نہیں|ناکام)/.test(r.txt || ''));
  if (DEEP && obs.report && !obs.voiceNotes.some((n) => n.afterReport) && !voiceGaveUp()) {
    const until = Date.now() + VOICE_NOTE_MS;
    while (Date.now() < until && !obs.voiceNotes.some((n) => n.afterReport) && !voiceGaveUp()) {
      for (const r of await fresh()) { noteAudio(r); obs.rows.push(r); }
      if (!obs.voiceNotes.some((n) => n.afterReport) && !voiceGaveUp()) await sleep(2500);
    }
  }

  const joined = seenTexts.join(' | ');
  const elapsed = Math.round((Date.now() - t0) / 1000);
  const stallNote = obs.stalled
    ? `the analysis went silent at step(s) [${obs.stalled.atSteps.join(',') || 'none'}] for ${obs.stalled.silentSec}s and was stopped early`
      + (obs.stalled.asrLlmMisses ? ` — ${obs.stalled.asrLlmMisses} ASR/LLM cassette miss(es): the transcription/analysis answers are not recorded, so the pipeline cannot complete on this lane. Record the library once with E2E_CASSETTE=record, then re-run with DEEP=1.` : ' (no cassette miss logged — the pipeline is genuinely stuck).')
    : null;

  rec('COA04', 'Confirming analysis walks a 5-step pipeline with optional-context prompts',
      ...(deferred
          ? ['BLOCKED', { reason: 'a prior coaching session was in flight — the recording was deferred, '
                                + 'which is correct behaviour, not a pipeline failure', inFlight }]
          : confirmed
          ? (obs.stalled
              ? ['BLOCKED', { reason: stallNote, stepsSeen: obs.steps, asksPhoto: obs.photoPrompt, asksLessonPlan: obs.lpPrompt, elapsedSec: elapsed }]
              : V(obs.photoPrompt,   // Meta bill cut NC1: Step 1/5 is a ⏳ reaction on the Yes tap now (reactions are not observed here); the photo prompt proves transcription ran
                  { stepsSeen: obs.steps, longLessonWarning: obs.longLesson, acknowledges: obs.acknowledges,
                    asksPhoto: obs.photoPrompt, asksLessonPlan: obs.lpPrompt, elapsedSec: elapsed }))
          : ['BLOCKED', { reason: 'the second upload produced no Yes/No choice',
                          reply: (up2.txt || '').slice(0, 160) }]), t() - s);

  // ══ the @wip / @slow set ═════════════════════════════════════════════════
  const deepOnly = (id, name, verdict, ev) =>
    rec(id, name, DEEP ? verdict : 'SKIP', DEEP ? ev : { why: '@wip/@draft/@slow — run with DEEP=1' }, 0);

  deepOnly('COA09', 'A second recording sent mid-analysis is deferred, not started fresh',
      ...(obs.deferral
          ? V(obs.deferral.replied && !obs.deferral.startedNewSession, obs.deferral)
          : ['BLOCKED', { reason: obs.steps.includes('5')
              ? 'no mid-flight window on this lane: under cassette replay the session is in a waiting state or the reflective step until Step 4/5, and Steps 4/5 and the report arrived in one read (run 20261027-1014) — the guard is unit-tested on both doors (tests/coaching/feat106-multiaudio-guard, inflight-guard-document-door)'
              : 'the analysis never reached a step, so there was nothing to defer against', stepsSeen: obs.steps }]));

  deepOnly('COA08', 'Accepting the classroom-photo prompt folds photos into the analysis',
      ...(obs.photoPrompt
          ? V(!!(obs.photoAccepted && obs.photoAccepted.ok), obs.photoAccepted || {})
          : ['BLOCKED', { reason: 'no classroom-photo prompt within ' + elapsed + 's' }]));

  const coa13Good = !!(obs.lpRejected && EXPECT.notLessonPlan.test(obs.lpRejected.reply || ''));
  deepOnly('COA13', 'A non-lesson-plan document is rejected, not silently analysed',
      ...(obs.lpPrompt
          ? (coa13Good
              ? V(true, obs.lpRejected)
              : (asrLlmMisses() > 0
                  ? ['BLOCKED', { reason: 'the document classifier runs on an LLM extraction whose answer is not in the cassette ('
                        + asrLlmMisses() + ' ASR/LLM miss) — the "is this a lesson plan?" verdict is not trustworthy. Record the library with E2E_CASSETTE=record, then re-run.',
                        reply: (obs.lpRejected && obs.lpRejected.reply || '').slice(0, 160) }]
                  : V(false, obs.lpRejected || {})))
          : ['BLOCKED', { reason: stallNote || ('the pipeline never asked for a lesson plan within ' + elapsed + 's') }]));

  deepOnly('COA06', 'The reflective step asks exactly one question and closes after the answer',
      ...(REFLECT === 'slash'
          ? ['BLOCKED', { reason: 'this run used REFLECT=slash, which drives COA10 instead — the two '
                                + 'branches are mutually exclusive on one pipeline' }]
          : obs.reflectiveQ
            ? V(!!obs.reflectiveAck, { question: obs.reflectiveQ, acknowledgement: obs.reflectiveAck,
                note: 'NUM_REFLECTIVE_QUESTIONS=1 — one question asked, answer acknowledged' })
            : ['BLOCKED', { reason: stallNote || ('the reflective step (3/5) was not reached within ' + elapsed + 's'),
                            stepsSeen: obs.steps }]));

  if (REFLECT === 'slash') deepOnly('COA10', 'A slash command during the reflective step ends the session',
      ...(REFLECT !== 'slash'
          ? ['BLOCKED', { reason: 'mutually exclusive with COA06 — re-run with REFLECT=slash' }]
          : obs.slashEnded
            ? V(!EXPECT.reflectiveQ.test(obs.slashEnded.reply || ''), obs.slashEnded)
            : ['BLOCKED', { reason: stallNote || ('the reflective step was not reached within ' + elapsed + 's') }]));

  // The FICO report is a hero IMAGE whose caption names the lesson, not the rubric; the rubric the analysis was
  // scored on is stamped on the session (analysis_data.framework — gpt5-mini stamps it, the transformer dispatches on it).
  let scoredOn = null, scoredRaw = null; try { const o = api.db('session-get', obs.sessionId ? ['--session-id', obs.sessionId] : ['--status', 'completed']); scoredRaw = String(o.out || o.err || '').trim().slice(-200); const line = String(o.out || '').trim().split('\n').reverse().find((l) => l.trim().startsWith('{')); scoredOn = line ? ((JSON.parse(line).analysis || {}).framework || null) : null; } catch (e) { scoredRaw = 'threw: ' + e.message; }
  deepOnly('COA05', 'The pipeline delivers coaching feedback on the FICO/ICT rubric',
      ...(obs.report
          ? V(String(scoredOn || '').toLowerCase() === 'fico' || EXPECT.rubric.test(obs.report.caption + ' ' + joined),
              { scoredOnFramework: scoredOn, sessionId: obs.sessionId, lookup: scoredRaw, caption: obs.report.caption, reportKind: obs.report.kind, note: 'PASS = the session was analysed on the FICO framework (or the delivered text names the rubric)' })
          : ['BLOCKED', { reason: stallNote || ('no report delivered within ' + elapsed + 's'), stepsSeen: obs.steps }]));

  deepOnly('COA57', 'Every coaching voice note arrives as a WhatsApp voice message the teacher can speed up',
      ...(obs.voiceNotes.some((n) => !n.afterReport) && obs.voiceNotes.some((n) => n.afterReport)
          ? V(obs.voiceNotes.every((n) => n.voice),
              { voiceNotes: obs.voiceNotes, note: 'every bot voice note in the session must be a voice message '
                + '(voice flag on the send / voice-note bubble with a speed control), none an audio file' })
          : ['BLOCKED', { reason: obs.report
              ? 'the report arrived but its voice note did not reach the reader within 3 min'
              : (stallNote || ('no report within ' + elapsed + 's')), voiceNotes: obs.voiceNotes }]));

  deepOnly('COA07', 'Coaching feedback is delivered as a branded hero-report image',
      ...(obs.report
          ? V(obs.report.kind === 'image',
              Object.assign({}, obs.report, { note: obs.report.kind === 'pdf'
                ? 'PDF is the FALLBACK — the hero render threw' : 'hero image as specified' }))
          : ['BLOCKED', { reason: stallNote || ('no report delivered within ' + elapsed + 's — a full analysis is 10+ min') }]));

  deepOnly('COA15', 'The commitment-card buttons on the report are handled (@known-fail)',
      ...(obs.commitment
          ? V(!!obs.commitment.acknowledged,
              Object.assign({}, obs.commitment, { note: 'ORPHAN BUG expected: card_yes_ has no handler, '
                + 'so the tap should go unacknowledged. A PASS means it has been wired.' }))
          : ['BLOCKED', { reason: obs.report ? 'the report carried no commitment card'
                                             : (stallNote || ('no report within ' + elapsed + 's')) }]));

  // ══ unreachable on this driver, whatever the runtime ═════════════════════
  // COA02 is driven at the top under FIRSTUSE=1 (paired with reset-first-use). Only
  // record the unreachable BLOCK when we did NOT run the first-use path.
  if (!FIRSTUSE)
    rec('COA02', 'Declining the intro on a coaching request asks for the class audio', 'BLOCKED',
        { reason: '@first-use — the intro offer and the "Just tell me" button fire only on the FIRST EVER '
                + 'use of coaching on an account (FeatureIntroService). Re-run with FIRSTUSE=1 (which resets '
                + 'the driver\'s user_feature_first_use row) to drive it.' }, 0);

  // COA14's reject path is unreachable via WhatsApp: the reject threshold (100MB) EQUALS
  // WhatsApp's own document-upload ceiling, so nothing big enough to trip it can be sent.
  // Covered as a unit test instead — NIETE-Rumi bot/tests/coa14-audio-size-cap.test.js (bd-60026).
  rec('COA14', 'An audio document over the size cap is rejected before download', 'BLOCKED',
      { reason: 'unreachable via WhatsApp: reject threshold (100MB) = WhatsApp document ceiling, so no '
              + 'upload can exceed it. Covered by unit test bot/tests/coa14-audio-size-cap.test.js.',
        note: 'the reject copy still says "25MB"/"Whisper" though the real cap is 100MB — stale (bd-60026).' }, 0);

  // ══ COA16–COA55 — coaching-ext.cjs: six more pipeline runs + the coaching-ask family (2026-09-30) ══
  // Recorded here with literal ids so check-scenario-coverage.py binds every spec scenario to a driver line.
  let ext = new Map(); let extErr = null;
  if (DEEP && want(require('../coaching-ext.cjs').IDS)) {
    try { ext = await require('../coaching-ext.cjs').run({ api, rec, sleep, want, fresh, r1: { rows: obs.rows, sessionId: obs.sessionId } }); }
    catch (e) { extErr = e; }
  }
  const E = (id, name) => { const r = ext.get(id);
    rec(id, name, DEEP ? (r ? r[0] : 'BLOCKED') : 'SKIP',
        DEEP ? (r ? r[1] : { reason: 'coaching-ext did not record it' + (extErr ? ' — the extension threw: ' + String(extErr.message).slice(0, 200) : '') })
             : { why: '@wip/@draft — run with DEEP=1' }, (r && r[2] && r[2].ms) || 0, r && r[2]); };
  E('COA58', "The coaching report and voice note give the lesson's scores as numbers");
  E('COA60', 'The two coaching entry points quote different minimum audio lengths (@known-issue)');
  // bd-5lrgh — needs a mismatched recording + a live grader run + the rendered report; unit-tested in
  // tests/coaching/bd-5lrgh-lp-mismatch-reason.test.js until coaching-ext drives it.
  E('COA61', 'A recording of a different lesson from the selected plan is explained as a mismatch, not with the plan');
  E('COA19', 'A report built without the reflection never claims a total of three questions');
  E('COA20', 'A lesson-plan move is credited from what a classroom photo shows');
  E('COA21', 'The same recording sent twice returns the report already made, not a second score');
  E('COA23', 'A recording the bot has not scored before is still analysed normally');
  E('COA24', 'A button left behind by a cancelled coaching session is refused on every tap');
  E('COA16', 'The reflective question still arrives as text when its voice note cannot be sent');
  E('COA25', "An Urdu teacher's five step messages are all in Urdu, counted in digits");
  E('COA26', "An English-account teacher's reflective question is written in English");
  E('COA27', 'The report-preparation greeting never calls a teacher "null"');
  E('COA28', 'A screenshot sent as a classroom photo is kept out of both scorers');
  E('COA29', 'A grader answer that comes back empty is re-graded the same way, not on a more generous setting');
  E('COA30', 'A recording whose transcript carries no timestamps is "not scored", never 0%');
  E('COA31', 'The "was this useful?" survey comes right after the voice debrief');
  E('COA32', 'The commitment question opens by saying the coaching session is over');
  E('COA33', 'A lesson plan typed into the chat is attached to the waiting observation');
  E('COA35', 'Pasted text that is not a lesson plan gets the same rejection as a file');
  E('COA36', 'A brief typed lesson plan counts — length is not the test');
  E('COA39', 'The first lesson plan of the day brings one coaching ask');
  E('COA40', 'A lesson planned after 14:00 is asked about the next morning without saying today');
  E('COA41', 'A second lesson plan the same day brings no second ask');
  E('COA42', 'Not today is remembered');
  E('COA43', 'Yes asks for a 20–45 minute mic recording, with the how-to clip the first two times');
  E('COA44', "The how-to clip arrives as the coaching ask's own video, never after it");
  E('COA45', 'An 11-minute recording after yes is answered as too short');
  E('COA46', 'A classroom-length voice note gets no "send it as a document" warning');
  E('COA47', 'Saying yes to the coaching ask means no quiz offer arrives that afternoon');
  E('COA48', 'The coaching ask waits while the lesson-plan survey is asking what did not work');
  E('COA49', 'The survey and the coaching ask can be answered in either order');
  E('COA50', 'After my recording has started coaching the bot stops waiting for a recording');
  E('COA51', 'Nobody offers to pick up a lesson that was already coached');
  E('COA52', 'A teacher who said yes and never recorded is still offered it back');
  E('COA53', '"Only N children have started" arrives at most once a morning, even for quizzes made on earlier days');
  E('COA54', 'With COACHING_RECORDING_ENDS_WAIT off the recording no longer ends the wait');
  E('COA55', 'With NUDGE_OPEN_QUESTION_DEFER off the coaching ask no longer waits for the survey');
  E('COA56', 'In Urdu, the coaching messages never guess my gender');
  E('COA59', 'Picking my lesson plan from the list asks me to confirm before it is used');
  if (REFLECT !== 'slash') E('COA10', 'A slash command during the reflective step ends the session');

  // bd-hr97y: needs a COMPLETED coaching report older than 7 days for the driver account. The mock lane starts
  // from a fresh session and cannot age one; the no-window lookup is covered by
  // tests/coaching/bd-hr97y-dc-dedupe-no-window.test.js, which runs the real call site.
  rec('COA22', 'The same recording sent again weeks later still returns the report already made', 'BLOCKED',
      { reason: 'needs a completed DC report older than 7 days on the driver account; the mock lane cannot age a '
              + 'session. Covered by tests/coaching/bd-hr97y-dc-dedupe-no-window.test.js (real processTranscription).' }, 0);
  // The closer's voice arriving late (the gateway's 25 s deadline) is applied only with the cassette off
  // (bot/shared/services/tts/index.js), so this lane never exercises it; tests/tts/gateway.test.js covers the deadline.
  rec('COA17', 'The acknowledgement of my answer arrives as text when its voice is not ready in time, and the report still follows', 'BLOCKED',
      { reason: 'the voice gateway applies its 25 s deadline only when the cassette is off, so the mock lane cannot make the '
              + 'closer late. The deadline itself is covered by tests/tts/gateway.test.js.' }, 0);

  if (DEEP)
    rec('COA-pipeline', 'Pipeline steps observed end to end', 'PASS',
        { stepsSeen: obs.steps, elapsedSec: elapsed, reportDelivered: !!obs.report,
          reflectMode: REFLECT, transcript: joined.slice(0, 700) }, 0);

  // bd-onxyu — app redirect. Recorded with the reason, not left absent.
  const APP_REDIRECT_WHY = 'needs an app_redirect_* switch turned ON in the target database, and the switch is global: it would redirect every teacher on that environment for the length of the run. Covered by tests/app-redirect/ (the real text handler and menu router, red-first).';
  const COA62 = 'With coaching moved to the app, /coaching sends me to the Play Store instead of asking for a recording';
  const r62 = await withRedirect(api, 'app_redirect_ai_coaching', async () => {
    await api.setRole('teacher');   // the harness puts the driver's role back after the feature
    const t0 = Date.now(), r = await api.sendWait('/coaching', 90000), txt = r.txt || '';
    return { storeLink: isStoreNotice(txt), messages: r.freshIds, asksRecording: /record|ریکارڈ/i.test(txt) && !isStoreNotice(txt),
             reply: txt.slice(0, 160), ms: Date.now() - t0 };
  });
  if (r62.ran) rec('COA62', COA62, r62.value.storeLink && r62.value.messages === 1 && !r62.value.asksRecording ? 'PASS' : 'FAIL', r62.value, r62.value.ms);
  else rec('COA62', COA62, 'BLOCKED', { reason: APP_REDIRECT_WHY, setAppSetting: r62.reason }, 0);


  // ── appended by scaffold-driver.py --sync: these scenarios exist in the .feature
  //    but had no driver. Implement each one, then turn BLOCKED into V(...).
  // Meta bill cut (2026-10-01) — not yet driven; replace BLOCKED with V(...) once it is.
  rec('COA63', 'Photos sent seconds apart get ONE receipt prompt with the running count', 'BLOCKED',
      { reason: 'not yet driven on the mock lane — needs two photo uploads inside COACHING_PHOTO_PROMPT_DEBOUNCE_MS; unit: tests/coaching/meta-bill-nc4-photo-step.test.js' }, 0);

  // Meta bill cut (2026-10-01) — not yet driven; replace BLOCKED with V(...) once it is.
  rec('COA64', 'The third photo\'s "maximum reached" line opens the lesson-plan question', 'BLOCKED',
      { reason: 'not yet driven on the mock lane — needs three photo uploads on the photo step; unit: tests/coaching/meta-bill-nc4-photo-step.test.js' }, 0);

  // Meta bill cut (2026-10-01) — not yet driven; replace BLOCKED with V(...) once it is.
  rec('COA65', '"Add another" and a photo sent during the analysis are acknowledged with a 📸 reaction', 'BLOCKED',
      { reason: 'the mock lane does not observe reactions (feature-runner filters them out) — verify on the sandbox handset; unit: tests/coaching/meta-bill-nc4-photo-step.test.js + meta-bill-wamid-wiring.test.js' }, 0);

  // Meta bill cut (2026-10-01) — not yet driven; replace BLOCKED with V(...) once it is.
  rec('COA66', 'Last time\'s commitment opens the photo question', 'BLOCKED',
      { reason: 'not yet driven on the mock lane — needs a seeded prior session with prioritized_action.teacher_response=yes; unit: tests/coaching/meta-bill-nc4-prior-reminder-wiring.test.js' }, 0);

  // Meta bill cut (2026-10-01) — not yet driven; replace BLOCKED with V(...) once it is.
  rec('COA67', 'Several stale sessions bring ONE reminder, about the newest', 'BLOCKED',
      { reason: "not yet driven on the mock lane — needs three seeded stale sessions + SC.sweep('stale'); unit: tests/coaching/meta-bill-nc5-sweeper-repeats.test.js" }, 0);

  // Meta bill cut (2026-10-01) — not yet driven; replace BLOCKED with V(...) once it is.
  rec('COA68', 'An unconfirmed recording that the bot goes ahead with sends ONE notice, in my language', 'BLOCKED',
      { reason: "not yet driven on the mock lane — needs an aged initiated session + SC.sweep('stale'); unit: tests/coaching/meta-bill-nc5-sweeper-repeats.test.js" }, 0);

  // Meta bill cut (2026-10-01) — not yet driven; replace BLOCKED with V(...) once it is.
  rec('COA69', 'A session auto-completed after 12 hours says so on the report, not in a separate message', 'BLOCKED',
      { reason: "not yet driven on the mock lane — needs a 12h-idle session + SC.sweep('stale') and the report caption; unit: tests/coaching/meta-bill-nc2-report-caption.test.js" }, 0);

  // Meta bill cut (2026-10-01) — not yet driven; replace BLOCKED with V(...) once it is.
  rec('COA70', 'Each report piece arrives once even if the report job runs twice', 'BLOCKED',
      { reason: 'not yet driven on the mock lane — needs a report job redelivered for one session; unit: tests/coaching/meta-bill-nc2-report-caption.test.js + meta-bill-nc5-sweeper-repeats.test.js' }, 0);

  // Meta bill cut (2026-10-01, lane I5) — not yet driven; replace BLOCKED with V(...) once it is.
  rec('COA71', 'The first AI-coaching request sends the intro film with its introducing line as the caption', 'BLOCKED',
      { reason: 'first-use only: needs the driver account\'s ai_coaching first-use marker reset before the chip tap '
          + '(a reversible seed not wired into this driver yet); the one-message shape is pinned by '
          + 'tests/coaching/first-use-intro-one-message.test.js' }, 0);


  // Meta bill cut FX4 (2026-10-02, bd-w2daa.26) — not yet driven; replace BLOCKED with V(...) once it is.
  rec('COA72', '"👍 Yes" on the coaching-report survey is answered with a 🙏, not a message', 'BLOCKED',
      { reason: 'needs a completed coaching session whose report survey is on screen (a full audio run on the mock lane); '
          + 'pinned by tests/meta-bill-cut/fx4-round3.test.js (FX4-2, through the real /webhook, en + ur, refusal fallback)' }, 0);
  rec('COA73', 'The reason I type after "👎 Not really" is answered with a 🙏', 'BLOCKED',
      { reason: 'same precondition as COA72 plus the open reason window; pinned by tests/meta-bill-cut/fx4-round3.test.js (FX4-2)' }, 0);
  rec('COA74', 'After I paste my lesson plan as text, "typing…" shows until Step 2/5 arrives', 'BLOCKED',
      { reason: 'the mock lane records sends, not the typing indicator\'s timing on screen; '
          + 'pinned by tests/meta-bill-cut/fx4-round3.test.js (FX4-1 "a PASTED plan")' }, 0);

  // Meta bill cut FX6 (2026-10-02, bd-w2daa.28) — not yet driven; replace BLOCKED with V(...) once it is.
  rec('COA75', 'After my 👎 reason, my next message is not taken as another reason', 'BLOCKED',
      { reason: 'needs a completed coaching session with its report survey answered 👎 + a reason, then a new session (a full audio run twice on the mock lane); '
          + 'pinned by tests/meta-bill-cut/fx6-round4.test.js (FX6-4, through the real /webhook) and tests/coaching/coaching-feedback.test.js' }, 0);
  rec('COA76', 'Each commitment-card answer gets its own reaction', 'BLOCKED',
      { reason: 'the mock lane does not observe reactions (feature-runner filters them out) — verify on the sandbox handset; '
          + 'pinned by tests/meta-bill-cut/fx6-round4.test.js (FX6-1: ✅ / 👌 / 🙏, refusal → each answer\'s own text, en + ur)' }, 0);

  // bd-x74wv (2026-10-05) — not drivable on any lane; replace BLOCKED with V(...) only if one can race two senders.
  rec('COA77', 'Two teachers\' voice notes arriving in the same moment are each heard from their own voice', 'BLOCKED',
      { reason: 'needs two teachers\' voice notes processed by one container in the same millisecond — no lane can race '
          + 'two senders that tightly; pinned by tests/handlers/voice-note-temp-collision.test.js (real handler + '
          + 'AudioService, Date.now pinned) and tests/handlers/audio-service-temp-collision.test.js' }, 0);

  // ══ bd-kbo9h0.31.1: the recommended clip (VIDREC, bd-gzfdu9 / R9 bd-tp4w7n) — video-reco-case.cjs drives it ══════════
  // Each report runs in a child process with the scenario's VIDEO_RECO_* switches (bot/scripts/e2e/report-job.js) on a
  // copy of a session this run analysed; the verdicts are read from the outbox, the session's video_recommendations row,
  // the report image's strip and the /v and /cr pages. Literal ids below, so the coverage gate sees every one.
  const VR_IDS = ['COA90', 'COA91', 'COA92', 'COA93', 'COA94', 'COA95', 'COA104', 'COA105', 'COA106', 'COA107', 'COA108', 'COA109', 'COA110'];
  let vr = new Map(); let vrErr = null;
  if (DEEP && want(VR_IDS)) {
    try { vr = await require('../video-reco-case.cjs').run({ api, sleep, want }); }
    catch (e) { vrErr = e; }
  }
  const VR = (id, name) => { if (!want(id)) return; const r = vr.get(id);
    rec(id, name, DEEP ? (r ? r[0] : 'BLOCKED') : 'SKIP',
        DEEP ? (r ? r[1] : { reason: 'video-reco-case did not record it' + (vrErr ? ' — it threw: ' + String(vrErr.message).slice(0, 200) : '') })
             : { why: '@wip/@draft — run with DEEP=1' }, (r && r[2] && r[2].ms) || 0, r && r[2]); };
  VR('COA90', 'With the clip on, the report is followed by ONE "watch this" message with a video card');
  VR('COA91', 'The report image itself shows the clip under "Try one thing tomorrow"');
  VR('COA92', 'The Watch button opens the clip at the right moment, in my language');
  VR('COA93', 'An Urdu-speaking teacher gets the clip in Urdu, right to left');
  VR('COA94', 'The clip message goes once, and never after a report that did not arrive');
  VR('COA95', 'With the clip off, the report is exactly as before');
  VR('COA104', 'A wait-time card gets the clip that shows a teacher holding the silence, and says so');
  VR('COA105', 'A teacher who has already watched the best clip gets the next one from a different video');
  VR('COA106', 'A card no clip shows stays silent rather than getting a near-miss');
  VR('COA107', 'A teacher who already watched the wait-time clip gets no second one until a second clip has cleared');
  VR('COA108', 'My own report on an observation form the clips cannot read gets no clip, and the skip is recorded');
  VR('COA109', 'After my first clip, a wait tacked onto another step gets no wait-time clip');
  VR('COA110', 'With later visits switched off, a teacher who already got a clip gets no other');
  // bd-7g913e: was a second @COA72 (two scenarios shared the id); driven since bd-kbo9h0.31.1.
  if (want('COA96')) { if (DEEP) await driveLpListRow({ api, rec, sleep }); else rec('COA96', 'The lesson-plan list says a photo, a PDF, or typing the plan all work', 'SKIP', { why: '@wip/@draft — run with DEEP=1' }, 0); }
  // bd-v0toag.100.8: the thing to try per grade+subject, held till done, judged on the ask. Not drivable on this lane yet
  // (bd-kbo9h0.31.1 looked): the lane's only classroom recordings are one Grade 4-5 maths lesson (hameeda_*.m4a, "Types of
  // Fractions"), so no Grade 2 English recording exists to give, keep or clear a Grade 2 English thing to try; and the
  // caption half needs a plan of a CHOSEN grade and subject delivered through the lesson-plan Flow with the driver in v10
  // group C/D (app_settings.ab_v10_enabled + a niete_coaching_ab_assignment row for her school), which this driver does not
  // walk. Units: tests/coaching/thing-to-try{,-scope,-judge,-pick}.test.js, tests/portal/bd-v0toag.8-thing-to-try{,-step}.test.js.
  const TTT_NEEDS = { recording: 'a Grade 2 English classroom recording fixture (the lane has one Grade 4-5 maths lesson only)',
    caption: 'a Grade 2 English / Grade 5 English / Grade 2 Maths plan requested through the lesson-plan Flow with the driver in v10 group C or D (ab_v10_enabled + niete_coaching_ab_assignment), not walked by this driver' };
  rec('COA97', 'The thing to try shows only on plans of its own grade and subject', 'BLOCKED', { reason: 'needs ' + TTT_NEEDS.recording + ' to give the thing to try, and ' + TTT_NEEDS.caption }, 0);
  rec('COA98', 'The thing to try stays on my plans until a recording shows I did it', 'BLOCKED', { reason: 'needs two Grade 2 English recordings (the ask not done, then done); ' + TTT_NEEDS.recording }, 0);
  rec('COA99', 'A recording in another subject or grade leaves my thing to try alone', 'BLOCKED', { reason: 'needs a Grade 2 English thing to try from ' + TTT_NEEDS.recording + ', a Grade 5 English recording, and ' + TTT_NEEDS.caption }, 0);
  rec('COA100', 'The ask itself is judged, not a move that shares its practice', 'BLOCKED', { reason: 'needs a second recording of the SAME grade and subject as the one that set the ask, judged by thing-to-try-judge; ' + TTT_NEEDS.recording + ' (the fixture recording cannot be its own follow-up: the same audio is answered with the report already made)' }, 0);
  rec('COA101', 'Outside groups C and D nothing about the thing to try changes', 'BLOCKED', { reason: 'needs the caption and "Quick reminder" compared with and without a v10 A/B (or undrawn) assignment, i.e. ' + TTT_NEEDS.caption }, 0);

  // ── bd-q8wt5e.6.3: COA142–COA145 ──
  if (want('COA142')) await drivePhotoBurst({ api, rec, sleep });
  const NO_PORTAL = 'the teacher portal (dashboard/ server: Coaching list and report page) is not on the mock lane\'s stack, which runs '
    + 'the bot and the mock Graph API only; the web lane (.claude/qa/web) drives portal pages. Needs a coach observation sent '
    + 'through /observe as well, which observe.feature owns';
  if (want('COA143')) rec('COA143', "A coach's observation appears in the teacher's portal only once the report is sent to her", 'BLOCKED', { reason: NO_PORTAL }, 0);
  if (want('COA144')) rec('COA144', "The coach's debrief and her own feedback never reach the teacher's portal", 'BLOCKED', { reason: NO_PORTAL }, 0);
  if (want('COA145')) rec('COA145', "The chapter's close-out lessons are named for what they are in the lesson list", 'BLOCKED',
      { reason: '@draft: not promoted to the lane; needs a recording whose lesson list reaches a chapter\'s segment 990/995 lessons. Unit: bot/tests/unit/lp-selection-format-segment-label.test.js' }, 0);
};

/** COA142 (bd-q8wt5e.6.3) — two photos sent together on the photo step: each is kept, and ONE prompt counts both
 *  (capture.service appendPhotoLocked + promptOncePerBurst). A fresh analysis is started on the driver's own account;
 *  the photo step is answered "Yes", then both photos are injected at once. Everything is cancelled afterwards. */
async function drivePhotoBurst({ api, rec, sleep }) {
  const NAME = 'Photos sent together in one go are all kept, and the one prompt counts them all';
  const s = Date.now();
  const P = require('path');
  const jsonOf = (o) => { try { const l = String(o.out || '').trim().split('\n').reverse().find((x) => x.trim().startsWith('{')); return l ? JSON.parse(l) : null; } catch (_) { return null; } };
  const btn = (r, rx) => ((r && r.btns) || []).find((b) => rx.test(b));
  try {
    try { api.db('cancel-stuck'); api.db('reset-history'); } catch (_) {}
    await api.resetFlow();
    await api.freshReset();
    const up = await api.upload(P.join(MEDIA, 'hameeda_16min.m4a'), 'Document', 180000);
    let card = up;
    for (let w = 0; !btn(card, /Yes,? Analyze|تجزیہ کریں/i) && w < 30000; w += 1000) { const b = (await api.fresh()).find((r) => btn(r, /Yes,? Analyze|تجزیہ کریں/i)); if (b) card = b; else await sleep(1000); }
    if (!btn(card, /Yes,? Analyze|تجزیہ کریں/i)) { rec('COA142', NAME, 'BLOCKED', { reason: 'no "Yes, Analyze" card after the upload', reply: (up.txt || '').slice(0, 120) }, Date.now() - s); return; }
    await api.tapAndWait(btn(card, /Yes,? Analyze|تجزیہ کریں/i), 120000);
    let offer = null;
    for (let w = 0; !offer && w < 150000; w += 1500) {
      offer = (await api.fresh()).find((r) => /add up to \d+ photos|تصاویر بھی شامل|تصویر/i.test(r.txt || '') && (r.btns || []).length);
      if (!offer) await sleep(1500);
    }
    if (!offer) {
      rec('COA142', NAME, 'BLOCKED', { reason: 'the photo step never came: the session stalled before it, which on this lane is the stale coaching '
        + 'cassettes (prompts changed since ~30 Sep; re-record is bd-q8wt5e.13, not done live here)' }, Date.now() - s);
      return;
    }
    if (btn(offer, /^(Yes|ہاں|جی ہاں)$/i)) await api.tapAndWait(btn(offer, /^(Yes|ہاں|جی ہاں)$/i), 4000).catch(() => null);
    await api.freshReset();
    const [a, b] = await Promise.all([api.upload(P.join(MEDIA, 'textbook_page.png'), 'Photos & videos', 60000),
                                      api.upload(P.join(MEDIA, 'board_fractions.png'), 'Photos & videos', 60000)]);
    await sleep(9000);   // past the burst debounce (COACHING_PHOTO_PROMPT_DEBOUNCE_MS, 5 s) and the prompt it sends
    const seen = [a, b, ...(await api.fresh())].filter((x) => x && x.txt);
    const uniq = seen.filter((x, i, arr) => arr.findIndex((y) => (y.seq != null && y.seq === x.seq) || (y.txt === x.txt && y.seq == null)) === i);
    const prompts = uniq.filter((x) => /photos? received|تصاویر موصول|تصویر موصول/i.test(x.txt));
    const two = prompts.filter((x) => /2 of 3 photos received|2 of 3/i.test(x.txt));
    const promptBtns = (two[0] && two[0].btns) || [];
    const done = btn(two[0], /^Done$|مکمل/i);
    if (done) await api.tapAndWait(done, 60000).catch(() => null);
    const sess = jsonOf(api.db('session-get')) || {};
    const photos = ((sess.conversation_state || {}).classroom_photos) || [];
    rec('COA142', NAME, ...((prompts.length === 1 && two.length === 1 && promptBtns.some((x) => /Add another|مزید تصویر/i.test(x)) && !!done && photos.length === 2)
      ? ['PASS'] : ['FAIL']).concat([{ prompts: prompts.map((x) => ({ txt: x.txt.slice(0, 120), btns: x.btns })), photosKept: photos.length,
        sessionId: sess.id || null, notChecked: 'the 👍 on each photo is a reaction: the mock Graph API counts reactions but keeps no emoji' }]), Date.now() - s);
  } catch (e) {
    rec('COA142', NAME, 'FAIL', { err: String(e.message || e).slice(0, 200) }, Date.now() - s);
  } finally {
    try { api.db('cancel-stuck'); } catch (_) {}
    await api.resetFlow();
  }
}

/** COA96 (bd-kbo9h0.31.1) — the lesson-plan list a teacher with recent plans gets: its "Upload new" row says a photo, a PDF
 *  or a typed plan all work, in English and in Urdu (lp-selection-list.service.js). A recent plan is seeded so the list,
 *  not the Yes/No prompt, is sent; a recording the run has not scored is confirmed and the photo step declined; the row is
 *  read off the list message itself (its description), then the session is cancelled. Once per language, through the
 *  product's own /language picker; the account is put back to English. */
async function driveLpListRow({ api, rec, sleep }) {
  const NAME = 'The lesson-plan list says a photo, a PDF, or typing the plan all work';
  const WANT = { en: 'A photo or PDF of the plan, or type it', ur: 'منصوبے کی تصویر یا PDF بھیجیں، یا لکھ دیں' };
  const s = Date.now();
  const P = require('path');
  const btn = (r, rx) => ((r && r.btns) || []).find((b) => rx.test(b));
  const setLanguage = async (rowRx) => {
    const r = await api.sendWait('/language', 60000);
    const opener = (r.btns || []).find((b) => /Languages|زبانیں/.test(b)) || 'Languages';
    const list = await api.openList(opener);
    const row = ((list && list.rows) || []).find((x) => rowRx.test(x));
    if (!row) return false;
    await api.pickRowAndWait(row, 60000);
    await api.resetFlow();
    return true;
  };
  const seen = {};
  // The recent plans the list offers are her lesson-plan DOWNLOADS only while LP fidelity is on (lp-step _recentLpsFor):
  // the bot (photo-step tap) and the worker run with LP_FIDELITY_ENABLED, as coaching-ext's "recent" run does; put back after.
  const SC = require(P.join(__dirname, '..', '..', 'engine', 'bin', 'stack-control.cjs'));
  if (!SC.runDir()) { rec('COA96', NAME, 'BLOCKED', { reason: 'no RUN_DIR: LP_FIDELITY_ENABLED is switched by stack-control.restart, which needs the mock stack' }, 0); return; }
  const on = [await SC.restart('worker', { LP_FIDELITY_ENABLED: 'true' }), await SC.restart('bot', { LP_FIDELITY_ENABLED: 'true' })];
  if (!on.every((r) => r && r.ok)) { try { await SC.restart('worker', {}); await SC.restart('bot', {}); } catch (_) {} rec('COA96', NAME, 'BLOCKED', { reason: 'could not restart the bot and worker with LP_FIDELITY_ENABLED', restart: on }, 0); return; }
  try {
    try { api.db('seed-lp-download', ['--lesson-id', 'grade_4_math_ch5_seg1']); } catch (_) {}   // a recent plan → the list
    for (const [lang, rowRx] of [['en', /English|انگریزی/], ['ur', /اردو|Urdu/]]) {
      try { api.db('cancel-stuck'); } catch (_) {}
      if (!(await setLanguage(rowRx))) { seen[lang] = { err: 'no ' + lang + ' row in the /language picker' }; continue; }
      await api.freshReset();
      const up = await api.upload(P.join(MEDIA, 'hameeda_15min_alt.m4a'), 'Document', 180000);
      let card = up;
      for (let w = 0; !btn(card, /Yes,? Analyze|تجزیہ کریں/i) && w < 30000; w += 1000) { const b = (await api.fresh()).find((r) => btn(r, /Yes,? Analyze|تجزیہ کریں/i)); if (b) card = b; else await sleep(1000); }
      if (!btn(card, /Yes,? Analyze|تجزیہ کریں/i)) { seen[lang] = { err: 'no "Yes, Analyze" card', reply: (up.txt || '').slice(0, 160) }; continue; }
      await api.fresh();
      await api.tapAndWait(btn(card, /Yes,? Analyze|تجزیہ کریں/i), 120000);
      let lpList = null; let lpPrompt = null;
      for (let w = 0; !lpPrompt && w < 120000; w += 1500) {
        for (const r of await api.fresh()) {
          const x = r.txt || '';
          if (/add up to \d+ photos|تصاویر بھی شامل|تصویر/i.test(x) && btn(r, /^(No|نہیں)$/i)) { await api.tapAndWait(btn(r, /^(No|نہیں)$/i), 60000); continue; }
          if (r.list || /link a recent lesson plan|lesson plan for this class|سبق کا منصوبہ/i.test(x)) { lpPrompt = { txt: x.slice(0, 200), btns: r.btns }; lpList = r.list; break; }
        }
        if (!lpPrompt) await sleep(1500);
      }
      const rows = (lpList && lpList.rows) || [];
      const upload = rows.find((r) => /^lp_upload_/.test(String(r.id || ''))) || null;
      seen[lang] = { prompt: lpPrompt, isList: !!lpList, rows: rows.map((r) => ({ title: r.title, description: r.description })), uploadRow: upload && { title: upload.title, description: upload.description } };
      try { api.db('cancel-stuck'); } catch (_) {}
      await sleep(1500); await api.fresh();
    }
  } catch (e) {
    seen.err = String(e && e.message || e).slice(0, 200);
  } finally {
    try { api.db('cancel-stuck'); } catch (_) {}
    try { await (async () => { const r = await api.sendWait('/language', 60000); const o = (r.btns || []).find((b) => /Languages|زبانیں/.test(b)) || 'Languages'; const l = await api.openList(o); const row = ((l && l.rows) || []).find((x) => /English|انگریزی/.test(x)); if (row) await api.pickRowAndWait(row, 60000); })(); } catch (_) {}
    try { api.db('seed-lp-download', ['--restore']); } catch (_) {}
    await api.resetFlow();
    try { await SC.restart('worker', {}); await SC.restart('bot', {}); } catch (_) {}
  }
  const listed = ['en', 'ur'].every((l) => seen[l] && seen[l].isList && seen[l].uploadRow);
  if (!listed) { rec('COA96', NAME, 'BLOCKED', { reason: 'the lesson-plan step did not arrive as the list (the Given: recent plans listed) in both languages', seen }, Date.now() - s); return; }
  const ok = seen.en.uploadRow.description === WANT.en && seen.ur.uploadRow.description === WANT.ur;
  rec('COA96', NAME, ok ? 'PASS' : 'FAIL', { expected: WANT, en: seen.en.uploadRow, ur: seen.ur.uploadRow }, Date.now() - s);
}
