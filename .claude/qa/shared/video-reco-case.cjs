'use strict';
/**
 * video-reco-case — the recommended training clip (VIDREC) on the mock lane: COA90–COA95 (bd-gzfdu9), COA104–COA110
 * (R9 / R9c / R9d behind VIDEO_RECO_ALIGNED) and COA96 (the lesson-plan list's Upload-new row). bd-kbo9h0.31.1.
 *
 * HOW A REPORT IS MADE HERE. The clip switches are process env read at call time (video-reco/flags.js), so each report
 * runs in its own child process with the scenario's switches (bot/scripts/e2e/report-job.js → the same
 * CoachingService.generateReport the worker's report_generation case calls), against the stack's DB, Redis, mock Graph
 * API and cassettes. The session it reports on is a COPY of a session this run analysed itself (the donor: transcript,
 * diarization and analysis are the bot's own); when the run has none yet, one recording is walked through the pipeline
 * first. A scenario sets only what its Given names: the switches, the teacher's language, the reflection she typed
 * (the commitment the card is written from), clips she was shown before (video_recommendations rows), her 24 h window
 * (the 131047 cache key in Redis), or the analysis form's name.
 *
 * HOW A VERDICT IS READ. The driver's outbox during the report (the "watch this" cta_url, the clip's /v link in a
 * caption), the session's video_recommendations row, the report image's strip (bot/scripts/e2e/hero-text.js
 * --with-strip: the same renderer on the same session) and the pages the links open (bot/scripts/e2e/page-get.js: the
 * portal's own /v and /cr routers, which sign nobody in). A Given the lane cannot produce (the engine picked no clip,
 * the card the model wrote asks something else) is BLOCKED with what happened, never a PASS or a FAIL.
 *
 * SWITCH PROFILES. "VIDEO_RECO_ENABLED is on" = that switch alone, every other VIDEO_RECO_* unset (their defaults: the
 * clip message off since bd-9dbhh0.1, so the clip rides as a link in the report caption). "VIDEO_RECO_ALIGNED is on for
 * the NIETE sandbox bot" = the sandbox bot's own aligned set: ENABLED, ALIGNED and its 15-chapter allowlist (the 9 first
 * clips + the R9c second clips). The A/B (VIDEO_RECO_AB_ENABLED) stays off so the driver is always in the clip arm.
 *
 * Results come back as a Map id → [verdict, evidence, {ms}]; coaching.cjs records them with literal ids.
 */
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const { promisify } = require('util');
const run = promisify(execFile);
const SC = require(path.join(__dirname, '..', 'engine', 'bin', 'stack-control.cjs'));

const REPO = path.resolve(__dirname, '..', '..', '..');
const MEDIA = path.resolve(__dirname, '..', 'fixtures', 'whatsapp', 'niete', 'media');
const DB_TOOL = path.join(__dirname, 'niete_coaching_db.py');

// The sandbox bot's VIDEO_RECO_ALLOWLIST (Railway "NIETE-Rumi Staging" / sandbox / bot, read 2026-12-03): the 9 R9 first
// clips + the R9c second clips. Seg ids of public training chapters, not credentials.
const ALLOW_SANDBOX = '177-s4,3-s2,451-s3,481-s2,722-s2,782-s1,790-s3,791-s2,95-s1,790-s2,804-s2,905-s5,794-s2,745-s1,451-s1';
const UNSET = { VIDEO_RECO_ENABLED: '', VIDEO_RECO_AB_ENABLED: '', VIDEO_RECO_MODE: '', VIDEO_RECO_ALLOWLIST: '', VIDEO_RECO_REASON: '',
  VIDEO_RECO_CR_CARD: '', VIDEO_RECO_WA_MESSAGE: '', VIDEO_RECO_CLIP_TEMPLATE: '', VIDEO_RECO_ALIGNED: '', VIDEO_RECO_LATER_VISITS: '' };
const ENV = {
  on: { ...UNSET, VIDEO_RECO_ENABLED: 'true' },
  off: { ...UNSET },
  aligned: { ...UNSET, VIDEO_RECO_ENABLED: 'true', VIDEO_RECO_ALIGNED: 'true', VIDEO_RECO_ALLOWLIST: ALLOW_SANDBOX },
  alignedLaterOff: { ...UNSET, VIDEO_RECO_ENABLED: 'true', VIDEO_RECO_ALIGNED: 'true', VIDEO_RECO_ALLOWLIST: ALLOW_SANDBOX, VIDEO_RECO_LATER_VISITS: 'false' },
};

// The reflection the teacher types when asked what she will try next class (conversation_state.questions[Q3]): the
// commitment card is written from it, and the aligned engine reads the card's ask.
const Q3 = {
  wait: 'Next class, right after I ask a question, I will wait five to eight seconds in silence before I choose anyone to answer.',
  tps: 'Next class, when a student gives a one-word answer, I will let everyone think first and then talk in pairs for a minute before anyone answers aloud.',
  ownWords: 'Next class, instead of asking "Do you understand?", I will ask students to explain it in their own words.',
  twoVersions: 'Next class, I will give two versions of the task, an easier one and a harder one, and let students choose.',
  whyThenWait: 'Next class, I will ask "why?" after a student answers, and then wait a few seconds before taking the answer.',
};
// bd-kbo9h0.31.22: the card fuses her reflection with the lesson's growth target, so one wording can come back as another
// move (8 Dec: Q3.wait → "answer in a full sentence with a reason"). A scenario whose Given is the card's ask tries these
// reflections in order and keeps the first whose card asks it; every try is recorded, and replay makes the pick stable.
const Q3_TRIES = {
  wait: [Q3.wait,
    'My one thing for next class is wait time: after every question I will stay silent and count to five before I call on anyone, even when hands go up fast.',
    'Next class I will give thinking time. I will ask the question, then wait in silence for a few seconds so every child can think, and only then take an answer.'],
  tps: [Q3.tps,
    'Next class I will use think-pair-share: after a question everyone thinks alone for a moment, then talks it over with a partner, then pairs share with the class.',
    'My one thing for next class: before anyone answers aloud, students will discuss the question with the person next to them for one minute.'],
};
// bd-kbo9h0.31.29: the card is written about ONE fixed target (commitment-card.service targetBlock: "do NOT choose a
// different area"), and the donor lesson's target is student reasoning — so no reflection alone gave a one-move card.
// A teacher whose feedback loop carries an OPEN target from her previous lesson gets the card about THAT target
// (UPTAKE_LOOP_ENABLED; coaching-trend loadPriorAction → next-step pickTarget). These tries seed that previous lesson
// (niete_coaching_db seed-prior-target) on an indicator whose move is the Given's, with the same reflections.
const LOOP_TRIES = {
  wait: [{ indicator: 'F5', domain: 'teacher_subject_knowledge', name: 'Problem-Solving & Productive Struggle' },
    { indicator: 'C1', domain: 'high_leverage_practices', name: "Quality Questioning (Bloom's Aligned)" }],
  tps: [{ indicator: 'D1', domain: 'student_engagement', name: 'Diversity of Conceptual Expression' },
    { indicator: 'C4', domain: 'high_leverage_practices', name: 'Student Agency & Voice' }],
};
const withLoop = (q3s, priors) => [...q3s, ...priors.flatMap((prior) => [q3s[0], q3s[2]].map((q3) => ({ q3, prior })))];
Q3_TRIES.waitLoop = withLoop(Q3_TRIES.wait, LOOP_TRIES.wait);
Q3_TRIES.tpsLoop = withLoop(Q3_TRIES.tps, LOOP_TRIES.tps);
// What each ask looks like in the card the model writes from it — the Given is checked on the card, not assumed.
const ASK = {
  wait: /\b(wait|pause)\b[^.]*\b(second|silence|quiet)|\bwait time\b/i,
  tps: /think[- ,]*pair|\bin pairs\b|\bpartner\b|\bpair (up|talk)\b/i,
  ownWords: /own words|explain (it|why|what|how)/i,
  twoVersions: /two versions|(easier|simpler)[^.]*(harder|challenge)|let (students|them) choose/i,
  whyThenWait: /\bwhy\b[^.]*\bwait\b|\bwait\b[^.]*\bwhy\b/i,
};
// A card that asks ONE move: the model fuses her reflection with the lesson's target, and a card that adds "a full-sentence
// reason" (8 Dec: "wait five to eight seconds; ask for a full-sentence reason…") is a two-move card the aligned engine
// rightly serves nothing for (aligned.js: a move no clip shows). "A wait-time card" / "a think-pair-share card" is a card
// whose ask is that move alone, so the Given is read that way and the next reflection is tried otherwise.
const OTHER_MOVE = /full[- ]sentence|with a reason|\breason\b|\bexplain|own words|two versions|follow up|ask (them |students |once more )?["“']?why/i;
// bd-kbo9h0.31.29: "and nothing else" also rules out a card that chains steps — a second instruction after ";", ":",
// "then" or ", ask/invite/hear/show/split …" (9 Dec: "give silent think time and one minute in pairs, then hear two
// different student phrasings"; "show the fraction strip: split each part …; wait silently 5–8 seconds"). The trigger
// clause ("Next class, when …,") is not a step.
const mainOf = (s) => String(s || '').replace(/^\s*next class,?\s*(?:(?:when|after|while|as)\b[^,]*,\s*)?/i, '');
const CHAINED = /;|:\s|\bthen\b(?!\s+(?:talk|discuss|share|turn|pair|tell)\w*\b)|,\s*(?:and\s+)?(?:ask|invite|prompt|hear|show|split|name|follow|model|use|have)\b/i;
const oneStep = (s) => !CHAINED.test(mainOf(s));
const only = (rx) => ({ test: (s) => rx.test(String(s || '')) && !OTHER_MOVE.test(String(s || '')) && oneStep(s), toString: () => String(rx) + ' alone' });
module.exports.oneStep = oneStep;
ASK.waitOnly = only(ASK.wait);
ASK.tpsOnly = only(ASK.tps);
// R9 / R9c chapters by what they show (aligned.js SUB_ASK): the first wait clip, and the clips of each move.
const WAIT_FIRST = '790-s3';
const WAIT_CLIPS = ['790-s3', '451-s1'];
const TPS_CLIPS = ['791-s2', '451-s3', '790-s2', '804-s2', '905-s5', '794-s2', '745-s1'];

const B = (reason, extra = {}) => ['BLOCKED', { reason, ...extra }];
const V = (c, ev) => [c ? 'PASS' : 'FAIL', ev];
const short = (s, n = 220) => String(s == null ? '' : s).replace(/\s+/g, ' ').slice(0, n);
const BIDI = /[‎‏⁦-⁩‪-‮]/g;
const plain = (s) => String(s || '').replace(BIDI, '');
const UR_DIGITS = /[۰-۹]/;
const lastJson = (out) => { const l = String(out || '').replace(/\x1b\[[0-9;]*m/g, '').trim().split('\n').reverse().find((x) => /^\s*[[{]/.test(x)); try { return l ? JSON.parse(l) : null; } catch (_) { return null; } };
const kvOf = (env) => Object.entries(env || {}).map(([k, v]) => `${k}=${v}`);
const V_LINK = /https?:\/\/[^\s]+\/v\/[A-Za-z0-9_\-.]+/;

function v2Catalog() {
  try { return JSON.parse(fs.readFileSync(path.join(REPO, 'bot', 'shared', 'data', 'video-catalog.v2.json'), 'utf8')); } catch (_) { return null; }
}
function v2Segment(segId) {
  const d = v2Catalog(); if (!d) return null;
  for (const m of d.modules || []) for (const s of m.segments || []) if (s.seg_id === segId) return { module: m, segment: s };
  return null;
}

module.exports.run = async function runVideoReco(ctx) {
  const { api, sleep } = ctx;
  const want = ctx.want || (() => true);
  const out = new Map();
  const driver = process.env.E2E_DRIVER || '';
  const env = process.env.E2E_ENV || 'sandbox';
  let blockStart = 0;
  const set = (id, verdict, ev) => out.set(id, [verdict, ev, { t1: Date.now(), ms: blockStart ? Date.now() - blockStart : 0 }]);
  const guard = async (ids, fn) => {
    const mine = [].concat(ids);
    if (!want(mine)) return;
    blockStart = Date.now();
    try { await fn(); } catch (e) { for (const id of mine) if (!out.has(id)) set(id, ...B('threw: ' + short(e && e.message, 240), { stack: short(e && e.stack, 300) })); }
    finally { blockStart = 0; }
  };

  // ── levers ──────────────────────────────────────────────────────────────────────────────────────────────────────
  const db = async (action, extra = [], write = false) => {
    try {
      const { stdout } = await run('python3', [DB_TOOL, action, '--env', env, '--phone', driver, ...(write ? ['--yes-write'] : []), ...extra], { cwd: REPO, encoding: 'utf8', timeout: 90000 });
      return lastJson(stdout);
    } catch (e) { return { ok: false, err: short((e.stdout || '') + (e.stderr || '') + e.message, 300) }; }
  };
  const src = () => path.join(SC.runDir(), 'src');
  // the stack runs one COMMIT; a lever not yet committed there is taken from this working tree (stack-control.sweep's rule)
  const script = (name) => { const inSrc = path.join(src(), 'bot', 'scripts', 'e2e', name); return fs.existsSync(inSrc) ? inSrc : path.join(REPO, 'bot', 'scripts', 'e2e', name); };
  const node = async (name, args, timeout = 600000) => {
    try { const { stdout } = await run('node', [script(name), ...args], { cwd: src(), encoding: 'utf8', timeout, maxBuffer: 64 * 1024 * 1024 }); return { ok: true, stdout }; }
    catch (e) { return { ok: false, stdout: e.stdout || '', err: short((e.stderr || '') + e.message, 400) }; }
  };
  const tmp = (tag) => path.join(SC.runDir(), `vidrec-${tag}-${Date.now()}.json`);
  const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return { ok: false, err: 'unreadable: ' + e.message }; } };

  /** One report for `sessionId` with `profile`'s switches; what reached the driver while it ran, and the session's row. */
  async function report(sessionId, profile) {
    await api.fresh();
    const t0 = Date.now();
    const r = await node('report-job.js', [sessionId, ...kvOf(profile)]);
    const plainOut = String(r.stdout || '').replace(/\x1b\[[0-9;]*m/g, '');
    const m = plainOut.match(/\{"reportJob":true.*\}/);
    const job = m ? (() => { try { return JSON.parse(m[0]); } catch (_) { return null; } })() : null;
    await sleep(1500);
    const rows = await api.fresh();
    const recoRows = await db('video-reco-rows', ['--session-id', sessionId]);
    const reco = Array.isArray(recoRows) ? recoRows[0] || null : null;
    const sess = await db('session-get', ['--session-id', sessionId]);
    const lines = plainOut.split('\n');
    const hints = [];
    lines.forEach((l, i) => { if (/coaching\.report\.(template|clip_template|link_template|quiz)|Window-closed flag|window check|share template|sendShare|share_send|share-send/i.test(l)) hints.push(short(lines.slice(i, i + 8).join(' '), 400)); });
    hints.splice(0, Math.max(0, hints.length - 6));
    // the engine's own failure line ("[video-reco] failed (non-fatal)" + its error), so a status 'error' row says why
    lines.forEach((l, i) => { if (/\[video-reco\] failed/.test(l)) hints.push('ENGINE ' + short(lines.slice(i, i + 6).join(' '), 500)); });
    return { job: job || { ok: false, err: r.err || 'no reportJob line', tail: short(plainOut.slice(-400), 400) }, rows, reco, sess, hints, ms: Date.now() - t0 };
  }
  const seedCopy = async (opts = {}) => {
    const extra = ['--donor', (await ensureDonor()).id];
    if (opts.q3) extra.push('--q3', opts.q3, '--q3-language', opts.q3Language || 'en');
    if (opts.framework) extra.push('--framework', opts.framework);
    const r = await db('seed-report-session', extra, true);
    if (!r || !r.created) throw new Error('could not copy the donor session: ' + JSON.stringify(r).slice(0, 200));
    return r.id;
  };
  const shown = async (segId) => {
    const hit = v2Segment(segId);
    const r = await db('seed-video-shown', ['--seg-id', segId, '--module-id', String(hit ? hit.module.module_id : segId.split('-')[0])], true);
    if (!r || !r.created) throw new Error('could not seed the earlier clip ' + segId + ': ' + JSON.stringify(r).slice(0, 200));
    return r;
  };
  const purge = () => db('purge-video-reco', [], true);
  const heroStrip = async (sessionId, profile) => {
    const f = tmp('hero');
    const r = await node('hero-text.js', [sessionId, f, '--with-strip', ...kvOf(profile)], 300000);
    const j = readJson(f);
    return j && j.ok !== undefined ? j : { ok: false, err: r.err || 'no hero-text output' };
  };
  const page = async (mode, arg, profile) => {
    const f = tmp('page');
    const r = await node('page-get.js', [mode, arg, f, ...kvOf(profile)], 120000);
    const j = readJson(f);
    return j && j.ok !== undefined ? j : { ok: false, err: r.err || 'no page-get output' };
  };
  const cardText = async (sessionId) => {
    const r = await db('session-card', ['--session-id', sessionId]);
    return r && r.found ? r : null;
  };

  /** What the driver saw of the clip in one report's rows. */
  const clipView = (rows) => {
    const reportIdx = rows.findIndex((r) => r.img || r.doc || r.template);
    const commitIdx = rows.findIndex((r) => (r.btns || []).some((b) => /Yes, I.?ll try|Maybe later|Not for me|کوشش کرو|شاید بعد میں|میرے لیے نہیں/i.test(b)));
    const clipMsgs = rows.map((r, i) => ({ r, i })).filter(({ r }) => r.cta && /\/v\//.test(String(r.cta.url || '')));
    const captionLinks = rows.filter((r) => V_LINK.test(r.txt || '') && !(r.cta && /\/v\//.test(String(r.cta.url || ''))));
    return {
      reportIdx, commitIdx, report: reportIdx >= 0 ? { kind: rows[reportIdx].template ? 'template' : rows[reportIdx].img ? 'image' : 'document', caption: short(rows[reportIdx].txt, 300), template: rows[reportIdx].template || null } : null,
      clipMsgs: clipMsgs.map(({ r, i }) => ({ i, txt: short(r.txt, 400), btns: r.btns, url: r.cta.url, headerImage: !!(r.raw && r.raw.interactive && r.raw.interactive.header && r.raw.interactive.header.type === 'image'), raw: r.raw })),
      captionLinks: captionLinks.map((r) => (r.txt.match(V_LINK) || [''])[0]),
      kinds: rows.map((r) => (r.template ? 'template' : r.img ? 'image' : r.audio ? 'audio' : r.doc ? 'document' : r.cta ? 'cta' : (r.btns || []).length ? 'buttons' : 'text') + ':' + short(r.txt, 50)),
    };
  };
  const noClipAnywhere = async (sessionId, rep, profile) => {
    const cv = clipView(rep.rows);
    const cr = await page('cr', sessionId, profile);
    const crHasClip = cr.ok && cr.status === 200 && /\/v\/[A-Za-z0-9_\-.]+/.test(cr.html || '');
    return {
      ok: !!cv.report && cv.clipMsgs.length === 0 && cv.captionLinks.length === 0 && !(rep.reco && rep.reco.status === 'shown') && !(rep.reco && rep.reco.image_strip),
      crReadable: cr.ok && cr.status === 200, crHasClip,
      ev: { reportArrived: !!cv.report, reportKind: cv.report && cv.report.kind, clipMessages: cv.clipMsgs.length, captionLinks: cv.captionLinks, row: rep.reco && pickRow(rep.reco),
        imageStrip: !!(rep.reco && rep.reco.image_strip), crPage: cr.ok ? { status: cr.status, clipCard: crHasClip } : { err: cr.err }, rows: cv.kinds },
    };
  };
  const pickRow = (r) => (r ? { status: r.status, none_reason: r.none_reason, route: r.route, seg_id: r.seg_id, module_id: r.module_id, start_s: r.start_s, end_s: r.end_s,
    sent_via: r.sent_via, image_strip: r.image_strip, report_via: r.report_via, alias_kind: r.alias_kind, reason_en: short(r.reason_en, 300), reason_ur: short(r.reason_ur, 300),
    moment_at: r.moment_at, moment_quote: short(r.moment_quote, 160), language: r.language } : null);

  // ── the donor: a session of this driver the bot analysed on FICO ─────────────────────────────────────────────────
  let donor = null;
  async function ensureDonor() {
    if (donor) return donor;
    // ALWAYS this block's own recording, on a driver with no coaching history (isolate-history): the copies' picks and
    // cards then depend on nothing that ran before the block, so a run of this block alone and the whole feature give
    // the same donor (and replay the same recorded answers). Photo No, plan No, the reflection answered.
    {
      await api.resetFlow(); await db('cancel-stuck', [], true);
      const iso = await db('isolate-history', [], true);
      if (!iso || iso.isolated === undefined) throw new Error('could not isolate the driver\'s coaching history: ' + JSON.stringify(iso).slice(0, 200));
      try { api.resetConversation(); } catch (_) {}
      await api.fresh();
      const up = await api.upload(path.join(MEDIA, 'hameeda_16min.m4a'), 'Document', 180000);
      let card = up; const t0 = Date.now();
      const yesBtn = (r) => (r.btns || []).find((b) => /Yes,? Analyze|تجزیہ کریں/i.test(b));
      while (!yesBtn(card) && Date.now() - t0 < 30000) { const b = (await api.fresh()).find(yesBtn); if (b) card = b; else await sleep(1000); }
      if (!yesBtn(card)) throw new Error('no donor: the recording got no "Yes, Analyze" card (' + short(up.txt, 120) + ')');
      await api.fresh();
      await api.tapAndWait(yesBtn(card), 120000);
      const t1 = Date.now(); let answered = false; let reportSeen = false;
      while (Date.now() - t1 < 10 * 60 * 1000 && !reportSeen) {
        for (const r of await api.fresh()) {
          const x = r.txt || '';
          if (/add up to \d+ photos|تصاویر بھی شامل/i.test(x) && (r.btns || []).length) { const no = r.btns.find((b) => /^(No|نہیں)$/i.test(b)); if (no) await api.tapAndWait(no, 60000); continue; }
          if (/link a recent lesson plan|lesson plan for this class|سبق کا منصوبہ/i.test(x)) {
            const opener = (r.btns || []).find((b) => /Select|منتخب/i.test(b));
            if (opener) { await api.openList(opener); await api.pickRowAndWait(/[\u0600-\u06FF]/.test(x) ? 'نہیں' : 'No lesson plan', 90000); }
            else { const no = (r.btns || []).find((b) => /^(No|نہیں)$/i.test(b)); if (no) await api.tapAndWait(no, 90000); }
            continue;
          }
          if (!answered && r.audio && !reportSeen) {
            answered = true; await api.sendWait('I think the pacing worked well, and next time I would give the quieter students more time to answer.', 120000); continue;
          }
          if (r.img || r.doc) reportSeen = true;
        }
        if (!reportSeen) await sleep(2000);
      }
      await sleep(8000); await api.fresh();   // the report's follow-ups (voice note, survey, commit card) land, then are drained
      const sess = await db('session-get');
      const d = sess && sess.found && sess.analysis && sess.analysis.framework === 'fico' ? { found: true, id: sess.id } : null;
      if (!d) throw new Error('no donor: the block\'s own recording was not analysed on FICO (status ' + (sess && sess.status) + ', report seen ' + reportSeen + ')');
      donor = d;
    }
    return donor;
  }

  // ════ COA90 · COA91 · COA92 — the clip on, a report, its surfaces ═══════════════════════════════════════════════
  let base = null;   // the first clip report: COA94's second run reuses it
  await guard(['COA90', 'COA91', 'COA92', 'COA94'], async () => {
    await ensureDonor(); await purge();
    const id = await seedCopy({});
    const rep = await report(id, ENV.on);
    base = { id, rep };
    const cv = clipView(rep.rows);
    const row = rep.reco;
    const given = row && row.status === 'shown';
    const ev0 = { sessionId: id, job: rep.job.ok ? 'ok' : rep.job, report: cv.report, row: pickRow(row), rows: cv.kinds, switches: 'VIDEO_RECO_ENABLED=true only' };
    if (!rep.job.ok || !cv.report) {
      for (const sid of ['COA90', 'COA91', 'COA92']) set(sid, ...B('the report did not arrive: ' + short(rep.job.err || 'no report row in the outbox', 200), ev0));
      return;
    }
    if (!given) {
      for (const sid of ['COA90', 'COA91', 'COA92']) set(sid, ...B(`the engine picked no clip for this lesson (status ${row ? row.status : 'no row'}${row && row.none_reason ? ', ' + row.none_reason : ''}), so the clip's surfaces cannot be judged`, { ...ev0, engineError: (rep.hints || []).filter((h) => /^ENGINE /.test(h)) }));
      return;
    }
    const seg = v2Segment(row.seg_id) || {};
    // COA90 — after the commit buttons, ONE message: the clip's picture, title and length, why (a moment with its time), ▶ Watch
    {
      const m = cv.clipMsgs[0];
      const body = m ? plain(m.txt) : '';
      const checks = {
        oneMessage: cv.clipMsgs.length === 1,
        afterCommitButtons: !!m && cv.commitIdx >= 0 && m.i > cv.commitIdx,
        picture: !!m && m.headerImage,
        lengthStated: /\b\d+\s*min/i.test(body),
        momentWithTime: /\b\d{1,2}:\d{2}\b/.test(body),
        watchButton: !!m && (m.btns || []).length === 1 && /^▶\s*Watch/.test(plain(m.btns[0])),
        noTrainingLevel: !rep.rows.some((r) => /\blevel\s*\d|\bLevel\b|لیول/i.test(r.txt || '')),
      };
      set('COA90', ...V(Object.values(checks).every(Boolean), { ...ev0, checks, clipMessages: cv.clipMsgs.map((x) => ({ i: x.i, txt: x.txt, btns: x.btns, headerImage: x.headerImage })),
        commitIdx: cv.commitIdx, captionLinks: cv.captionLinks,
        ...(cv.clipMsgs.length === 0 && cv.captionLinks.length ? { why: 'no "watch this" message: the clip went as a /v link in the report caption (the clip message is off unless VIDEO_RECO_WA_MESSAGE=true, bd-9dbhh0.1 / COS 20261028T151950 §1.1)' } : {}) }));
    }
    // COA91 — the report image's strip: the clip's picture, "▶ Watch next:" and its title, "tap ▶ Watch in the next message"
    {
      const h = await heroStrip(id, ENV.on);
      const text = plain(h.text || '');
      const title = plain((seg.segment && seg.segment.title) || (h.strip && h.strip.title) || '');
      const checks = {
        stripOnImage: !!(h.strip) && !!row.image_strip,
        picture: !!(h.strip && (h.strip.thumb || h.strip.thumbPath || h.strip.thumbDataUri || h.strip.image)) || /<img[^>]+video-thumbs|data:image\/jpeg/.test(String(h.html || '')),
        watchNextTitle: /▶\s*Watch next:/.test(text) && (!title || text.includes(title)),
        tapInNextMessage: /tap ▶\s*Watch in the next message/.test(text),
      };
      set('COA91', ...V(checks.stripOnImage && checks.watchNextTitle && checks.tapInNextMessage, { ...ev0, checks, strip: h.strip || null, heroErr: h.ok ? undefined : h.err,
        stripText: short((text.match(/▶[^·]{0,120}·[^·]{0,120}/) || [''])[0], 260) }));
    }
    // COA92 — the page the clip's link opens: title, "Why this clip", a player at the chapter, "Watch from the start", back
    {
      const url = (cv.clipMsgs[0] && cv.clipMsgs[0].url) || cv.captionLinks[0] || null;
      if (!url) { set('COA92', ...B('no /v link reached the driver (no clip message, no caption link)', ev0)); }
      else {
        const p = await page('url', url, ENV.on);
        const html = p.html || '';
        const start = Number(row.start_s);
        // the player opens at the chapter: its src carries #t=<start> (when the media presigns) and its script seeks to C.start
        const cfg = (() => { const m = html.match(/var C=(\{[^;]*?\}),v=/); try { return m ? JSON.parse(m[1]) : null; } catch (_) { return null; } })();
        const startsAtChapter = start > 0 && !!cfg && Number(cfg.start) === start && (!/<video[^>]* src="/.test(html) || new RegExp(`#t=${Math.floor(start)}"`).test(html));
        const checks = {
          opens: p.ok && p.status === 200,
          title: /<h1>[^<]+<\/h1>/.test(html),
          whyThisClip: /Why this clip/.test(html),
          player: /<video\b/.test(html),
          startsAtChapter,
          fromStart: /id="fromStart"[^>]*>Watch from the start</.test(html) && /fs\.addEventListener\('click',function\(\)\{try\{v\.currentTime=0/.test(html),
          backToReport: /class="back" href="\/cr\/[^"]+"/.test(html),
          english: /<html lang="en" dir="ltr"/.test(html),
        };
        set('COA92', ...V(Object.values(checks).every(Boolean), { ...ev0, checks, linkFrom: cv.clipMsgs[0] ? 'the ▶ Watch button' : 'the /v link in the report caption (no clip message: VIDEO_RECO_WA_MESSAGE unset)',
          page: { status: p.status, err: p.err, h1: short((html.match(/<h1>([^<]*)<\/h1>/) || [])[1], 120), startS: row.start_s, endS: row.end_s, videoTag: short((html.match(/<video[^>]*>/) || [''])[0], 260) } }));
      }
    }
  });

  // ════ COA94 — the clip goes once; never after a report that went as a template ══════════════════════════════════
  await guard('COA94', async () => {
    if (!base) { set('COA94', ...B('needs the first clip report (COA90 block) and it did not run')); return; }
    const first = clipView(base.rep.rows);
    const firstClips = first.clipMsgs.length + first.captionLinks.length;
    if (!(base.rep.reco && base.rep.reco.status === 'shown')) { set('COA94', ...B('the engine picked no clip on the first report, so "only once" cannot be judged', { row: pickRow(base.rep.reco) })); return; }
    // the same session's report job again (a redelivered report_generation)
    const again = await report(base.id, ENV.on);
    const second = clipView(again.rows);
    // a closed window: the 131047 cache key makes _hasOpenMessageWindow false, so the report goes as the share template
    await ensureDonor(); await purge();   // the same pick as the first report: no clip history in the prompt
    const id2 = await seedCopy({});
    const key = `meta_window_closed:${String(driver).replace(/^\+/, '')}`;
    const setKey = await SC.redis(['SET', key, '1', 'EX', '900']);
    let closed;
    // the closed-window report goes as the share template the sandbox bot names (WHATSAPP_SHARE_TEMPLATE_DC, read from
    // Railway sandbox/bot 2026-12-03 — a template name); the lane's own env has none, so without it nothing could go
    try { closed = await report(id2, { ...ENV.on, WHATSAPP_SHARE_TEMPLATE_DC: 'share_dc_report_v1' }); } finally { await SC.redis(['DEL', key]); }
    const third = clipView(closed.rows);
    if (!third.report || third.report.kind !== 'template') {
      set('COA94', ...B('the closed-window half could not be set up: with the 131047 window-closed flag set, the report still went as '
        + (third.report ? third.report.kind : 'nothing') + ', not as the share template, so "a report that came as a template" is not met on this lane',
        { firstRun: { clipMessages: first.clipMsgs.length, captionLinks: first.captionLinks.length }, rerun: { clipMessages: second.clipMsgs.length, captionLinks: second.captionLinks.length, rows: second.kinds },
          closedWindow: { redis: setKey, report: third.report, rows: third.kinds, hints: closed.hints, row: pickRow(closed.reco) } }));
      return;
    }
    const checks = {
      firstHadOneClip: firstClips === 1,
      rerunSentNoSecond: second.clipMsgs.length === 0 && second.captionLinks.length === 0,
      closedWindowWentAsTemplate: !!third.report && third.report.kind === 'template',
      noClipAfterTemplate: third.clipMsgs.length === 0 && third.captionLinks.length === 0 && !rowsHaveVLink(closed.rows),
    };
    set('COA94', ...V(Object.values(checks).every(Boolean), { checks, firstRun: { clipMessages: first.clipMsgs.length, captionLinks: first.captionLinks.length },
      rerun: { rows: second.kinds, job: again.job.ok ? 'ok' : again.job }, closedWindow: { redis: setKey.ok, report: third.report, rows: third.kinds, row: pickRow(closed.reco) },
      note: 'a clip is "sent" either as the ▶ Watch message or as the /v link in the report caption; both are counted' }));
  });
  function rowsHaveVLink(rows) { return rows.some((r) => V_LINK.test(r.txt || '') || (r.cta && /\/v\//.test(String(r.cta.url || '')))); }

  // ════ COA93 — an Urdu teacher: the button "▶ ۲ منٹ دیکھیں", the page right to left with "یہ کلپ کیوں" ═════════════════
  await guard('COA93', async () => {
    await ensureDonor(); await purge();
    const set1 = await api.setUser({ preferred_language: 'ur' });
    let rep; let id;
    try { id = await seedCopy({}); rep = await report(id, ENV.on); }
    finally { await api.setUser({ preferred_language: 'en' }); }
    const cv = clipView(rep.rows);
    if (!(rep.reco && rep.reco.status === 'shown')) { set('COA93', ...B(`the engine picked no clip for the Urdu report (${rep.reco ? rep.reco.status + ' ' + (rep.reco.none_reason || '') : 'no row'})`, { setUser: set1, row: pickRow(rep.reco), rows: cv.kinds })); return; }
    const m = cv.clipMsgs[0];
    const btn = m && (m.btns || [])[0];
    const url = (m && m.url) || cv.captionLinks[0] || null;
    const p = url ? await page('url', url, ENV.on) : { ok: false, err: 'no /v link' };
    const html = p.html || '';
    const checks = {
      button: !!btn && /^▶\s*[۰-۹]+\s*منٹ دیکھیں$/.test(plain(btn).trim()) && UR_DIGITS.test(btn),
      pageRtl: /<html lang="ur" dir="rtl"/.test(html),
      whyHeading: /یہ کلپ کیوں/.test(html),
    };
    set('COA93', ...V(Object.values(checks).every(Boolean), { checks, sessionId: id, button: btn || null, clipMessages: cv.clipMsgs.length, captionLinks: cv.captionLinks,
      page: { status: p.status, err: p.err, h1: short((html.match(/<h1>([^<]*)<\/h1>/) || [])[1], 120) }, row: pickRow(rep.reco),
      ...(!m ? { why: 'no "watch this" message, so no ▶ button: the clip went as a /v link in the report caption (VIDEO_RECO_WA_MESSAGE unset, bd-9dbhh0.1)' } : {}) }));
  });

  // ════ COA95 — the clip off: no message, no strip, no card ═══════════════════════════════════════════════════════
  await guard('COA95', async () => {
    await ensureDonor(); await purge();
    const id = await seedCopy({});
    const rep = await report(id, ENV.off);
    const h = await heroStrip(id, ENV.off);
    const n = await noClipAnywhere(id, rep, ENV.off);
    const checks = { reportArrived: n.ev.reportArrived, noClipMessage: n.ev.clipMessages === 0 && n.ev.captionLinks.length === 0, noRow: !rep.reco, noStrip: !h.strip && !/▶\s*Watch next/.test(plain(h.text)), noClipCard: n.crReadable && !n.crHasClip };
    set('COA95', ...(checks.reportArrived && !n.crReadable ? B('the /cr report page did not render on the lane, so "no clip card on my report page" cannot be judged', { checks, ...n.ev })
      : V(Object.values(checks).every(Boolean), { checks, sessionId: id, ...n.ev, switches: 'every VIDEO_RECO_* unset' })));
  });

  // ════ R9 / R9c / R9d — aligned picks (sandbox's aligned set) ═════════════════════════════════════════════════════
  /** One aligned report: history seeded first, the reflection the card is written from, the switches. */
  async function aligned({ history = [], q3, framework, profile = ENV.aligned, prior = null }) {
    await ensureDonor(); await purge();
    for (const segId of history) await shown(segId);
    if (prior) {
      const p = await db('seed-prior-target', ['--indicator', prior.indicator, '--domain', prior.domain, '--name', prior.name], true);
      if (!p || !p.created) throw new Error('could not seed the previous lesson\'s open target: ' + JSON.stringify(p).slice(0, 200));
      profile = { ...profile, UPTAKE_LOOP_ENABLED: 'true' };
    }
    const id = await seedCopy({ q3, framework });
    const rep = await report(id, profile);
    const card = await cardText(id);
    return { id, rep, card, cardAction: card ? String(card.action || '') : '' };
  }
  /** aligned() with each reflection in `q3s` until the card asks `rx` (the Given); the last try is returned either way. */
  async function alignedUntil(opts, q3s, rx) {
    const tried = [];
    let r = null;
    for (const t of q3s) {
      const { q3, prior = null } = typeof t === 'string' ? { q3: t } : t;
      r = await aligned({ ...opts, q3, prior });
      tried.push({ q3: short(q3, 80), openTarget: prior ? prior.indicator : undefined, card: short(r.cardAction, 160), asks: rx.test(r.cardAction) });
      if (rx.test(r.cardAction)) break;
    }
    r.tried = tried;
    return r;
  }
  const givenCard = (r, rx, what) => (rx.test(r.cardAction) ? null
    : B(`the Given is not met: the card the model wrote from the reflection does not ask ${what}${r.tried ? ' (' + r.tried.length + ' reflections tried)' : ''}`, { card: r.card, row: pickRow(r.rep.reco), q3: 'see driver Q3', tried: r.tried }));

  await guard('COA104', async () => {
    const r = await alignedUntil({}, Q3_TRIES.waitLoop, ASK.waitOnly);
    const g = givenCard(r, ASK.waitOnly, 'to wait a few seconds after a question (and nothing else)'); if (g) { set('COA104', ...g); return; }
    const row = r.rep.reco || {};
    const v2 = v2Segment(row.seg_id);
    const usable = v2 && v2.segment.quality && v2.segment.quality.usable;
    const cv = clipView(r.rep.rows);
    const checks = {
      clipArrives: row.status === 'shown' && (cv.clipMsgs.length + cv.captionLinks.length) >= 1,
      theWaitChapter: row.seg_id === WAIT_FIRST,
      reasonSaysAsk: /^Your report asked you to wait a few seconds after a question before anyone answers/.test(plain(row.reason_en)),
      reasonSaysWhatItShows: !!v2 && /This clip shows/.test(plain(row.reason_en)),
      playsOnlyUsablePart: !!usable && Number(row.start_s) === Number(usable.start_s) && Number(row.end_s) === Number(usable.end_s)
        && (Number(usable.start_s) !== Number(v2.segment.start_s) || Number(usable.end_s) !== Number(v2.segment.end_s)),
    };
    set('COA104', ...V(Object.values(checks).every(Boolean), { checks, card: r.card, row: pickRow(row), chapter: v2 ? { start_s: v2.segment.start_s, end_s: v2.segment.end_s, usable } : null, clip: cv.clipMsgs.length ? 'message' : cv.captionLinks[0] || null }));
  });

  await guard('COA105', async () => {
    const before = '791-s2';
    const r = await alignedUntil({ history: [before] }, Q3_TRIES.tpsLoop, ASK.tpsOnly);
    const g = givenCard(r, ASK.tpsOnly, 'for think-pair-share (and nothing else)'); if (g) { set('COA105', ...g); return; }
    const row = r.rep.reco || {};
    const checks = {
      clipShown: row.status === 'shown',
      thinkPairShare: TPS_CLIPS.includes(row.seg_id),
      differentVideo: !!row.module_id && String(row.module_id) !== before.split('-')[0],
      notTheSameClip: row.seg_id !== before,
    };
    set('COA105', ...V(Object.values(checks).every(Boolean), { checks, alreadyShown: before, card: r.card, row: pickRow(row) }));
  });

  await guard('COA106', async () => {
    const cases = [
      ['own words', { q3: Q3.ownWords }, ASK.ownWords],
      ['two versions', { q3: Q3.twoVersions }, ASK.twoVersions],
      ['every wait clip already shown', { history: WAIT_CLIPS, q3: Q3.wait }, ASK.wait],
    ];
    const seen = [];
    for (const [label, o, rx] of cases) {
      const r = await aligned(o);
      const n = await noClipAnywhere(r.id, r.rep, ENV.aligned);
      seen.push({ label, givenMet: rx.test(r.cardAction), card: short(r.cardAction, 200), silent: n.ok, crReadable: n.crReadable, crHasClip: n.crHasClip, row: pickRow(r.rep.reco), ev: n.ev });
    }
    // The When is three alternatives ("Or … Or …"): each is judged where its Given held (the card the model wrote really asks
    // that), and the scenario is BLOCKED only when none held.
    const met = seen.filter((x) => x.givenMet);
    const unmet = seen.filter((x) => !x.givenMet).map((x) => ({ label: x.label, card: x.card }));
    if (!met.length) { set('COA106', ...B('the Given is not met for any alternative (the cards the model wrote ask something else)', { cases: seen })); return; }
    if (met.some((x) => !x.crReadable)) { set('COA106', ...B('the /cr report page did not render on the lane, so "no clip card" cannot be judged', { cases: seen })); return; }
    set('COA106', ...V(met.every((x) => x.silent && !x.crHasClip), { judged: met.map((x) => x.label), notMet: unmet, cases: seen }));
  });

  await guard('COA107', async () => {
    const r = await alignedUntil({ history: [WAIT_FIRST] }, Q3_TRIES.waitLoop, ASK.waitOnly);
    const g = givenCard(r, ASK.waitOnly, 'to wait a few seconds after a question (and nothing else)'); if (g) { set('COA107', ...g); return; }
    const n = await noClipAnywhere(r.id, r.rep, ENV.aligned);
    const reason = r.rep.reco && r.rep.reco.none_reason;
    if (!n.crReadable) { set('COA107', ...B('the /cr report page did not render on the lane, so "no clip card" cannot be judged', { ...n.ev })); return; }
    set('COA107', ...V(n.ok && !n.crHasClip && reason === 'aligned:later_uncleared', { alreadyShown: WAIT_FIRST, card: short(r.cardAction, 200), noneReason: reason, ...n.ev }));
  });

  await guard('COA108', async () => {
    const r = await aligned({ q3: Q3.wait, framework: 'fico17_v6' });
    const n = await noClipAnywhere(r.id, r.rep, ENV.aligned);
    const reason = r.rep.reco && r.rep.reco.none_reason;
    if (!n.ev.reportArrived) {
      set('COA108', ...B('the report did not arrive for the copy relabelled fico17_v6 (a FICO analysis under another form name), so "my coaching report arrives" is not met; a recording really scored on another form is needed',
        { job: r.rep.job, noneReason: reason, row: pickRow(r.rep.reco), rows: n.ev.rows })); return;
    }
    if (!n.crReadable) { set('COA108', ...B('the /cr report page did not render on the lane, so "no clip card" cannot be judged', { noneReason: reason, ...n.ev })); return; }
    set('COA108', ...V(n.ok && !n.crHasClip && reason === 'framework_unsupported:fico17_v6', { noneReason: reason, ...n.ev,
      how: 'a copy of this run\'s FICO-analysed session with analysis_data.framework renamed fico17_v6 (the form the R9c skip names)' }));
  });

  await guard('COA109', async () => {
    const r = await aligned({ history: ['791-s2'], q3: Q3.whyThenWait });
    const g = givenCard(r, ASK.whyThenWait, 'to ask "why?" and then wait'); if (g) { set('COA109', ...g); return; }
    const n = await noClipAnywhere(r.id, r.rep, ENV.aligned);
    if (!n.crReadable) { set('COA109', ...B('the /cr report page did not render on the lane, so "no clip card" cannot be judged', { ...n.ev })); return; }
    set('COA109', ...V(n.ok && !n.crHasClip && !WAIT_CLIPS.includes(r.rep.reco && r.rep.reco.seg_id), { alreadyShown: '791-s2', card: short(r.cardAction, 200), ...n.ev }));
  });

  await guard('COA110', async () => {
    const r = await alignedUntil({ history: ['791-s2'], profile: ENV.alignedLaterOff }, Q3_TRIES.wait, ASK.wait);
    const g = givenCard(r, ASK.wait, 'to wait a few seconds after a question'); if (g) { set('COA110', ...g); return; }
    const n = await noClipAnywhere(r.id, r.rep, ENV.alignedLaterOff);
    const reason = r.rep.reco && r.rep.reco.none_reason;
    if (!n.crReadable) { set('COA110', ...B('the /cr report page did not render on the lane, so "no clip card" cannot be judged', { noneReason: reason, ...n.ev })); return; }
    set('COA110', ...V(n.ok && !n.crHasClip && reason === 'aligned:later_off', { alreadyShown: '791-s2', card: short(r.cardAction, 200), noneReason: reason, ...n.ev }));
  });

  try { await purge(); } catch (_) { /* the next run purges first */ }
  return out;
};
