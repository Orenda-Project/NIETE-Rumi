'use strict';
/**
 * The 6-12 content gate, driven on the mock lane (bd-kbo9h0.31.6): lesson-plan.feature L74–L87, L95–L97.
 *
 * Each scenario asks for ONE Grades 6-12 lesson through the real LP Flow (Grade → Subject → Ch → lesson), waits for
 * what the chat receives, and then reads what the product made of it:
 *   - the PDF (text via pypdf),
 *   - the render row (niete_lp612_renders: status, rounds_used, lint_fails, overlay_dropped, model_used),
 *   - the stored document the PDF was made from (the run's own file store, lp612/{tv}/{lang}/{segment}.lp.json),
 *   - the author's own answers this run (the cassettes the worker hit or recorded), for preconditions the stored
 *     document can no longer show (a "(PBUH)" the normaliser rewrote before the gate read it).
 *
 * AUTHORED vs REUSED. The worker re-renders a stored document of an older template version before it authors
 * (bd-oak77.12), and on the lane the upstream bucket answers that read, so a lesson the sandbox once wrote comes back
 * without the author — and without the gate, which never runs on a reuse. The gate scenarios need the gate, so their
 * leg restarts the worker with LP_612_TEMPLATE_FALLBACK= (the product's own off switch) and clears the run's render
 * row: the lesson is written now, by the author, on the run's own cassette (live-then-store on a --record run).
 * The language scenarios (L83/L84) are about the renderer, so they take the cached lesson as it is.
 *
 * Segments the lane's seed does not keep are inserted from fixtures/whatsapp/niete/lesson-plan/lp612-gate-segments.json
 * into the run's private database and deleted again in cleanup().
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const SC = require(path.join(__dirname, '..', 'engine', 'bin', 'stack-control.cjs'));
const FIXTURE = path.join(__dirname, '..', 'fixtures', 'whatsapp', 'niete', 'lesson-plan', 'lp612-gate-segments.json');
const CASSETTES = path.join(__dirname, '..', 'fixtures', 'cassettes');
const BUCKET_GLOB = 'objects';

const short = (x, n = 200) => String(x == null ? '' : x).slice(0, n);
const norm = (s) => String(s || '').replace(/[‎‏⁦-⁩]/g, '').replace(/\s+/g, ' ').trim();

/** Every string in a JSON value, with its pointer — the doc's text, the way the gate harvests it. */
function strings(v, at = '', out = []) {
  if (typeof v === 'string') out.push({ at, s: v });
  else if (Array.isArray(v)) v.forEach((x, i) => strings(x, `${at}/${i}`, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) strings(x, `${at}/${k}`, out);
  return out;
}

exports.make = ({ api, db, sleep, openLP }) => {
  const added = [];
  let workerMode = null;   // 'author' once restarted with reuse off

  const fixtureRow = (id) => (JSON.parse(fs.readFileSync(FIXTURE, 'utf8')).segments || []).find((r) => r.segment_id === id) || null;

  /** The segment row in the run's database, inserting the fixture's when the seed lacks it. */
  const ensureSegment = async (id) => {
    if (!db) return { ok: false, err: 'no local database (E2E_LOCAL_DB=1 only)' };
    const have = await db.get(`niete_lp612_segments?segment_id=eq.${encodeURIComponent(id)}&select=*`);
    if (have[0]) return { ok: true, seg: have[0], added: false };
    const row = fixtureRow(id);
    if (!row) return { ok: false, err: `${id} is neither in the lane's seed nor in ${path.basename(FIXTURE)}` };
    const ins = await db.post('niete_lp612_segments', [row]);
    if (!ins[0]) return { ok: false, err: `could not insert ${id}` };
    added.push(id);
    return { ok: true, seg: ins[0], added: true };
  };

  /** Reuse off (author every lesson) or back to the lane's default. */
  const setWorker = async (mode) => {
    if (workerMode === mode) return { ok: true };
    const r = await SC.restart('worker', mode === 'author' ? { LP_612_TEMPLATE_FALLBACK: '' } : {});
    if (r.ok) workerMode = mode;
    return r;
  };

  const renderRow = async (id, lang) => (await db.get(`niete_lp612_renders?segment_id=eq.${encodeURIComponent(id)}&lang=eq.${lang}&select=id,status,template_version,rounds_used,lint_clean,lint_fails,model_used,error_code,error_detail,overlay_dropped,over_cap,over_time,render_degraded&order=created_at.desc&limit=1`))[0] || null;

  /** The document that made the PDF, from the run's own file store. */
  const storedDoc = (id, lang, tv) => {
    const root = path.join(SC.runDir(), 'r2', BUCKET_GLOB);
    try {
      for (const b of fs.readdirSync(root)) {
        const f = path.join(root, b, 'lp612', tv, lang, `${id}.lp.json`);
        if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
      }
    } catch (_) { /* no store yet */ }
    return null;
  };

  /** The LLM answers the run used since t0 (hit or recorded), read from the cassettes themselves. */
  const authorAnswers = (t0) => {
    let lines = [];
    try { lines = fs.readFileSync(path.join(SC.runDir(), 'cassette-trace.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch (_) { return { answers: [], misses: [] }; }
    const mine = lines.filter((j) => j.ts >= t0 && j.kind === 'llm');
    const answers = [];
    for (const j of mine) {
      try {
        const c = JSON.parse(fs.readFileSync(path.join(CASSETTES, `${j.key}.json`), 'utf8'));
        const v = c.value || {};
        answers.push(((v.choices || [])[0] || {}).message ? String(v.choices[0].message.content || '') : '');
      } catch (_) { /* a miss has no file */ }
    }
    return { answers, misses: mine.filter((j) => j.outcome && !/^(hit|live)$/.test(j.outcome)).map((j) => j.key) };
  };

  const pdfText = async (doc, name) => {
    const base = String(process.env.E2E_MOCK_URL || '').replace(/\/+$/, '') || (() => { try { return JSON.parse(fs.readFileSync(path.join(SC.runDir(), 'stack.json'), 'utf8')).mock_url; } catch (_) { return ''; } })();
    const res = await fetch(doc.media && doc.media.link ? doc.media.link : base + '/media/' + doc.media.id + '/bytes');   // a 6-12 PDF is sent by presigned link
    const buf = Buffer.from(await res.arrayBuffer());
    const out = path.join(SC.runDir() || '.', name); fs.writeFileSync(out, buf);
    const pages = JSON.parse(execFileSync('python3', ['-c', 'import sys,json,pypdf;r=pypdf.PdfReader(sys.argv[1]);print(json.dumps([(p.extract_text() or "") for p in r.pages]))', out], { encoding: 'utf8', timeout: 60000 }));
    return { pages, text: pages.join('\n'), bytes: buf.length, saved: out };
  };

  /** Walk the open Flow by the segment's own labels: exact first, then the clipped title. */
  const walkTo = async (seg) => {
    const trail = [];
    const urduDigits = (n) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);
    // an Urdu-medium book labels its chapters «باب ۱۱» where an English one says "Ch 11"
    const picks = [`Grade ${seg.grade}`, seg.subject, seg.language === 'ur' ? `باب ${urduDigits(seg.chapter_number)}` : `Ch ${seg.chapter_number}`, seg.menu_title, 'Done'];
    for (const want of picks) {
      const pr = await api.flowProbe();
      if (!pr.screen && !pr.text) break;
      const items = (pr.items || []).filter((i) => i.text && !i.disabled);
      const first = (i) => norm(i.text.split('\n')[0]);
      const hit = items.find((i) => first(i) === norm(want))
        || items.find((i) => first(i).startsWith(norm(want).slice(0, 18).replace(/…$/, '')))
        || items.find((i) => norm(want).startsWith(first(i).replace(/…$/, '')));
      if (!hit) { trail.push({ screen: pr.screen, want, offered: items.slice(0, 8).map(first), ok: false }); return { ok: false, trail }; }
      const c = await api.flowClick(hit.text.split('\n')[0], { settleMs: 3000, exact: true });
      trail.push({ screen: pr.screen, picked: first(hit), ok: !!c.ok, err: c.ok ? undefined : c.err });
      if (!c.ok) return { ok: false, trail };
      if (want === 'Done') break;
    }
    return { ok: true, trail };
  };

  /**
   * Ask for one lesson and wait for what comes back.
   * @returns {{ok, err?, trail, seen, pdf, file, render, doc, text, pages, waitedMs, answers, misses, t0}}
   */
  const drive = async ({ segmentId, lang, author, waitMs = 15 * 60 * 1000 }) => {
    const t0 = Date.now();
    const e = await ensureSegment(segmentId);
    if (!e.ok) return { ok: false, err: e.err };
    const w = await setWorker(author ? 'author' : 'default');
    if (!w.ok) return { ok: false, err: 'worker restart: ' + short(w.err, 160) };
    if (author) await db.del(`niete_lp612_renders?segment_id=eq.${encodeURIComponent(segmentId)}&lang=eq.${lang}`);
    await api.setUser({ preferred_language: lang, language_locked: true });
    await api.resetFlow();
    await api.freshReset();
    await api.sendWait('/lp');
    const op = await openLP();
    if (!op.ok) return { ok: false, err: 'Flow did not open: ' + op.err };
    const walk = await walkTo(e.seg);
    api.closeFlow();
    if (!walk.ok) return { ok: false, err: 'the Flow did not offer the lesson', trail: walk.trail };
    const seen = [];
    const started = Date.now();
    let pdf = null, render = null;
    while (Date.now() - started < waitMs) {
      for (const x of await api.fresh()) seen.push(x);
      pdf = seen.find((x) => (x.pdf || x.doc) && /\.pdf$/i.test((x.media && x.media.filename) || ''));
      render = await renderRow(segmentId, lang);
      if (pdf) break;
      if (render && render.status === 'failed' && Date.now() - started > 20000) { await sleep(8000); for (const x of await api.fresh()) seen.push(x); break; }
      await sleep(5000);
    }
    await sleep(3000);
    for (const x of await api.fresh()) seen.push(x);
    render = await renderRow(segmentId, lang);
    const doc = render && render.template_version ? storedDoc(segmentId, lang, render.template_version) : null;
    const text = pdf ? await pdfText(pdf, `${segmentId}_${lang}.pdf`).catch((err) => ({ pages: [], text: '', err: err.message })) : { pages: [], text: '' };
    const { answers, misses } = authorAnswers(t0);
    return { ok: true, trail: walk.trail, seen, pdf, file: pdf && pdf.media && pdf.media.filename, render, doc, text: text.text, pages: text.pages,
      waitedMs: Date.now() - started, answers, misses, t0,
      messages: seen.filter((x) => x.txt).map((x) => short(x.txt, 140)) };
  };

  /**
   * The page the PDF was printed from: the product's own builder (bot/vendor/lp-v9/lib/template.js buildHtml, from the
   * commit under test) over the stored document, as the worker's renderer calls it. Used where the PDF's text layer
   * cannot be read: the Nastaliq face carries no ToUnicode map, so pypdf returns noise for every Urdu glyph.
   */
  const pageOf = (doc, lang) => {
    if (!doc) return null;
    const src = path.join(SC.runDir(), 'src', 'bot', 'vendor', 'lp-v9', 'lib', 'template.js');
    const { buildHtml } = require(fs.existsSync(src) ? src : path.join(__dirname, '..', '..', '..', 'bot', 'vendor', 'lp-v9', 'lib', 'template.js'));
    const html = buildHtml(doc, { lang }).html.replace(/<style[\s\S]*?<\/style>/g, '');
    const badges = [...html.matchAll(/class="badge">([^<]{1,6})<\/span><span class="nm">([^<]*)</g)].map((m) => ({ badge: m[1], band: m[2] }));
    const ord = (/<ol class="ord"([^>]*)>/.exec(html) || [])[1];
    const text = html.replace(/<[^>]+>/g, ' ').replace(/&#10007;|&#10003;/g, ' ').replace(/\s+/g, ' ');
    return { badges, boardOrderList: ord === undefined ? null : (ord.trim() || 'default (Latin 1.)'), text };
  };

  const cleanup = async (origLang) => {
    if (db) for (const id of added.splice(0)) {
      await db.del(`niete_lp612_deliveries?segment_id=eq.${encodeURIComponent(id)}`);
      await db.del(`lp_feedback?lp612_segment_id=eq.${encodeURIComponent(id)}`);
      await db.del(`niete_lp612_renders?segment_id=eq.${encodeURIComponent(id)}`);
      await db.del(`niete_lp612_segments?segment_id=eq.${encodeURIComponent(id)}`);
    }
    if (workerMode === 'author') await setWorker('default');
    if (origLang) await api.setUser({ preferred_language: origLang.preferred_language || 'en', language_locked: !!origLang.language_locked });
  };

  return { drive, cleanup, strings, ensureSegment, pageOf };
};

exports.strings = strings;
exports.norm = norm;
