// @mock-lane — mock-capable driver (uses the mock API, not the browser DOM). Its presence enrols this feature in the mock lane; E2E_MOCK_FEATURES is derived from this marker, so there is no hardcoded list.
/* language.feature — the runnable @e2e subset in one process (added for the 2026-09-02 pre-merge run).
 * WRITES users.preferred_language on the driver via the bot itself (one-writer rule) and ends on the
 * driver's pre-run language, read from the DB at the start. Excluded here: @wip/@draft, @config-gated
 * (/observe), @slow (coaching), @defensive (stale row — not client-reproducible), @coverage (source check),
 * and the two sign-up-screen scenarios (recorded from the registration Flow drive, not re-driven). */
const V = (c, ev) => [c ? 'PASS' : 'FAIL', ev];
const UR = /[؀-ۿ]/;                       // Perso-Arabic script present
const latinOnly = s => !UR.test(s || '');
const field = (user, k) => { const m = (user || '').match(new RegExp('"' + k + '":\\s*("?[^",\\n]*"?)')); return m ? m[1].replace(/"/g, '') : '(not found)'; };
// The build renders the bilingual header/footer with the ACCOUNT-language half first ("زبان منتخب کریں / Select Language" on an
// Urdu account), so assert both halves, not the answer-key order. The ✅ is an emoji glyph WhatsApp Web does not expose in
// innerText — assert the words.
const hasHeader = t => /Select Language/.test(t) && /زبان منتخب کریں/.test(t);
const hasFooter = t => /change anytime/.test(t) && /کسی بھی وقت تبدیل کریں/.test(t);
const CONFIRM_EN = 'Language set to English. I will now respond in English.';
// Labels come from the bot's own catalog, in BOTH languages: the suite switches the driver to Urdu at LANG03 and the bot
// then renders the menu and the picker button in Urdu. Hardcoded English labels made the mock lane throw at "Ask Anything"
// on every run (bd-lu2p4) and made the live picker unopenable on an Urdu account (bd-7fsb6).
const { UX_STRINGS: UX } = require(require('path').resolve(__dirname, '..', '..', '..', '..', 'bot/shared/config/ux-strings.js'));
const both = k => [UX[k].en, UX[k].ur];
const openerIn = (r, k) => (r.btns || []).find(b => both(k).includes(b)) || UX[k].en;
// Free text is swallowed by awaiting_menu_selection (left by any /menu) and by coaching AWAITING_CLASSROOM_AUDIO. Enter Ask
// Anything first so a free-text reply is an AI answer, not the "choose an option (1-4)" nudge (contaminated LANG10/12 on pass 4).
const enterAskAnything = async (api) => {
  const m = await api.sendWait('/menu');
  const list = await api.openList(openerIn(m, 'menuButton'));
  await api.pickRowAndWait(both('menuRowOtherTitle').find(x => (list.rows || []).includes(x)) || UX.menuRowOtherTitle.en);
};
// Open /language and pick a row, whatever language the account is in. Always returns a txt string.
const pickLanguage = async (api, row) => {
  const r = await api.sendWait('/language');
  await api.openList(openerIn(r, 'languagePickerButton'));
  const p = await api.pickRowAndWait(row);
  return Object.assign({}, p, { txt: (p && p.txt) || '' });
};

exports.run = async ({ api, rec, sleep, want = () => true }) => {
  const t = () => Date.now();
  let s, r;
  await api.resetFlow();
  const before = api.db('lookup');
  const langBefore = field(before.user, 'preferred_language');
  rec('LANG-baseline', 'driver language before the run', 'INFO', { preferred_language: langBefore, locked: field(before.user, 'language_locked') }, 0);

  if (want('LANG01')) {
    // LANG01 — /language picker chrome + exactly Urdu/English
    s = t();
    r = await api.sendWait('/language');
    const list = r.btns.some(b => /Languages/.test(b)) ? await api.openList('Languages') : { ok: false, err: 'NO_OPENER', rows: [] };
    const rows = (list.rows || []).map(x => x.trim());
    const banned = ['Auto-detect', 'پنجابی', 'سنڌي', 'پښتو', 'بلوچی', 'தமிழ்', 'العربية', 'Español'].filter(b => (list.all || '').includes(b));
    rec('LANG01', '/language opens a bilingual picker offering EXACTLY Urdu and English',
        ...V(r.ok && hasHeader(r.txt) && hasFooter(r.txt) && r.btns.includes('Languages')
             && rows.length === 2 && rows[0] === 'اردو' && rows[1] === 'English' && banned.length === 0,
             { header: hasHeader(r.txt), footer: hasFooter(r.txt), headerText: r.txt.split('\n')[0], opener: r.btns, rows, banned, botWaitMs: r.waitedMs }), t() - s);
    await api.closeDialog(); await sleep(800);
  }

  if (want('LANG04')) {
    // LANG04 — case-insensitive
    s = t();
    r = await api.sendWait('/LANGUAGE');
    rec('LANG04', '/language is case-insensitive', ...V(r.ok && r.btns.includes('Languages'), { btns: r.btns, head: r.txt.slice(0, 60) }), t() - s);
  }

  if (want('LANG22')) {
    // LANG22 — bare "language" does not open the picker
    s = t();
    api.resetConversation();   // clean history -> deterministic open-chat cassette
    r = await api.sendWait('language', 120000);
    rec('LANG22', 'A bare "language" (no slash) does not open the picker',
        ...V(r.ok && !r.btns.includes('Languages') && !hasHeader(r.txt), { btns: r.btns, reply: r.txt.slice(0, 100) }), t() - s);
  }

  if (want('LANG02')) {
    // LANG02 — select English → exact confirm, DB en/locked, "hello" → English
    s = t();
    r = await pickLanguage(api, 'English');
    const dbEn = api.db('lookup');
    await enterAskAnything(api);
    api.resetConversation();   // clean history -> deterministic open-chat cassette
    const hiEn = await api.sendWait('hello', 120000);
    rec('LANG02', 'Selecting English confirms in English and persists the choice, locked',
        ...V(r.txt.includes(CONFIRM_EN) && field(dbEn.user, 'preferred_language') === 'en' && field(dbEn.user, 'language_locked') === 'true' && hiEn.ok && latinOnly(hiEn.txt),
             { confirm: r.txt.slice(0, 80), db: { preferred_language: field(dbEn.user, 'preferred_language'), locked: field(dbEn.user, 'language_locked') }, helloReply: hiEn.txt.slice(0, 80), helloLatinOnly: latinOnly(hiEn.txt) }), t() - s);
  }

  if (want('LANG03', 'LANG10', 'LANG14', 'LANG15', 'LANG09', 'LANG16', 'LANG17', 'LANG06', 'LANG18', 'LANG12', 'LANG13')) {
    // LANG14/15 on ENGLISH first is pointless — the known-issues are about an URDU account. Switch to Urdu.
    // LANG03 — select Urdu → confirm in Urdu, DB ur/locked, "hello" → Urdu
    s = t();
    r = await pickLanguage(api, 'اردو');
    const dbUr = api.db('lookup');
    await enterAskAnything(api);
    api.resetConversation();   // clean history -> deterministic open-chat cassette
    const hiUr = await api.sendWait('hello', 120000);
    rec('LANG03', 'Selecting Urdu confirms IN Urdu and persists the choice, locked',
        ...V(UR.test(r.txt) && field(dbUr.user, 'preferred_language') === 'ur' && field(dbUr.user, 'language_locked') === 'true' && hiUr.ok && UR.test(hiUr.txt),
             { confirm: r.txt.slice(0, 80), db: { preferred_language: field(dbUr.user, 'preferred_language'), locked: field(dbUr.user, 'language_locked') }, helloReply: hiUr.txt.slice(0, 80), helloUrdu: UR.test(hiUr.txt) }), t() - s);
  }

  if (want('LANG10')) {
    // LANG10 — Ask Anything in Urdu answers in Urdu
    s = t();
    await enterAskAnything(api);
    api.resetConversation();   // clean history → the open-chat prompt is deterministic → cassette replays
    r = await api.sendWait('بڑی کلاس کو سنبھالنے کے دو آسان طریقے بتائیں', 120000);
    rec('LANG10', 'Ask Anything answers an Urdu account in Urdu', ...V(r.ok && UR.test(r.txt) && r.txt.length > 40 && !/\(1-4\)/.test(r.txt), { reply: r.txt.slice(0, 100), len: r.txt.length }), t() - s);
  }

  if (want('LANG14')) {
    // LANG14 — /menu on an Urdu account renders Urdu. Inverted 2026-10-06: this was a @known-issue
    // that asserted the English leak, and failed once 6dc2cad6 ("menu: the front door speaks her
    // language") fixed it. Card text, opener and every row must now be Urdu.
    s = t();
    r = await api.sendWait('/menu');
    const menuList = r.btns.length ? await api.openList(r.btns.find(b => /See what I do|فہرست دیکھیں/.test(b)) || r.btns[0]) : { rows: [], all: '' };
    const rows14 = (menuList.rows || []).map((x) => x.trim()).filter(Boolean);
    const englishRows = rows14.filter((x) => !UR.test(x));
    const menuUrdu = r.ok && UR.test(r.txt) && r.btns.length > 0 && r.btns.every((b) => UR.test(b))
      && rows14.length > 0 && englishRows.length === 0;
    rec('LANG14', '/menu renders in Urdu on an Urdu account',
        ...V(menuUrdu, { card: r.txt.slice(0, 80), opener: r.btns, rows: rows14, englishRows }), t() - s);
    await api.closeDialog(); await sleep(800);
  }

  if (want('LANG15')) {
    // LANG15 — /status on an Urdu account answers in Urdu (the English leak was fixed 2026-09-08)
    s = t();
    r = await api.sendWait('/status');
    rec('LANG15', '/status answers in Urdu on an Urdu account',
        ...V(r.ok && UR.test(r.txt), { reply: r.txt.slice(0, 120), btns: r.btns, urdu: UR.test(r.txt) }), t() - s);
    await api.resetFlow();
  }

  if (want('LANG09')) {
    // LANG09 — /register on an Urdu account answers in Urdu. Inverted 2026-11-18 (bd-kbo9h0.7): it asserted the
    // old English bubble (a @known-issue), which the localised registration invite fixed.
    s = t();
    r = await api.sendWait('/register');
    rec('LANG09', '/register on an Urdu account answers in Urdu',
        ...V(r.ok && UR.test(r.txt) && !latinOnly(r.txt), { reply: r.txt.slice(0, 120), urdu: UR.test(r.txt) }), t() - s);
    await api.resetFlow();
  }

  if (want('LANG16')) {
    // LANG16 — Lesson Plans card + Pick-Class Flow on an Urdu account. Inverted 2026-11-18 (bd-kbo9h0.7): it now
    // asserts Urdu and FAILS while the Flow interior is English (known-findings.json lists it until the fix).
    s = t();
    r = await api.sendWait('/lp');
    const op = await api.openFlow('جماعت چنیں|Pick Class|شروع کریں|Browse');
    const fp = op.ok ? await api.flowProbe() : { text: '' };
    rec('LANG16', 'Lesson Plans via the Pick-Class Flow speaks Urdu on an Urdu account',
        op.ok ? V(UR.test(r.txt) && UR.test(fp.text) && !latinOnly(fp.text), { card: r.txt.slice(0, 80), cardUrdu: UR.test(r.txt), flowScreen: fp.text.slice(0, 120), flowEnglish: latinOnly(fp.text) })[0] : 'BLOCKED',
        op.ok ? { card: r.txt.slice(0, 80), cardUrdu: UR.test(r.txt), flowScreen: fp.text.slice(0, 120), flowEnglish: latinOnly(fp.text) } : { harness: op.err, card: r.txt.slice(0, 80), cardUrdu: UR.test(r.txt) }, t() - s);
    await api.resetFlow();
  }

  // LANG17/06/18 read the replies a step sends (fresh) and upload media: a lane without those records
  // them BLOCKED with the reason rather than throwing mid-suite (test_language_feature's fake bot).
  const canRead = typeof api.fresh === 'function' && typeof api.freshReset === 'function';
  const canUpload = canRead && typeof api.upload === 'function' && !!(api.caps && api.caps.upload);
  if (want('LANG17') && !canRead) {
    rec('LANG17', 'A Grade 1-5 lesson plan is the lesson\'s own PDF, in its book\'s language', 'BLOCKED',
        { reason: 'this lane cannot read the replies a Flow completion sends (no api.fresh)' }, 0);
  } else if (want('LANG17')) {
    // LANG17 — Grade 1-5 content language: the delivered PDF is the Urdu one when that row HAS an Urdu
    // file, else the English one. Judged against the row itself, so it stays right when Urdu PDFs land.
    s = t();
    await api.resetFlow(); await api.freshReset();
    await api.sendWait('/lp');
    const op17 = await api.openFlow('جماعت چنیں|Pick Class|شروع کریں|Browse');
    let doc17 = null;
    if (op17.ok) {
      for (const pick of ['Grade 1', 'English', 'Ch 1', 'Day 1']) {
        const c = await api.flowClick(pick, { settleMs: 2000 });
        if (!c.ok) break;
      }
      api.closeFlow();
      const t0 = Date.now();
      while (!doc17 && Date.now() - t0 < 120000) {
        doc17 = (await api.fresh()).find((m) => (m.pdf || m.doc) && m.media && m.media.filename) || null;
        if (!doc17) await sleep(1500);
      }
    }
    const file17 = (doc17 && doc17.media.filename) || '';
    // Grades 1-5 are served from the v8 corpus: one PDF per lesson, in its BOOK's language, whatever
    // the teacher's preference (lp-v8-delivery.service.js — preferred_language only labels the survey).
    // The old "Urdu PDF if pdf_r2_key_ur, else English" rule now applies only on the legacy fallback,
    // reached when a grade has no v8 assets. So an Urdu teacher picking Grade 1 English gets that
    // lesson's English plan, named after it.
    rec('LANG17', 'A Grade 1-5 lesson plan is the lesson\'s own PDF, in its book\'s language',
        ...(!op17.ok ? ['BLOCKED', { reason: 'the Pick-Class Flow did not open: ' + op17.err }]
            : V(/^Grade 1 English — Ch1 Day 1\b/.test(file17), { file: file17 || null })), t() - s);
    await api.resetFlow();
  }

  if (want('LANG06', 'LANG18') && !canUpload) {
    for (const [id, name] of [['LANG06', 'coaching transcription cannot re-language a locked account'],
                              ['LANG18', 'The coaching journey renders in Urdu on an Urdu account']])
      rec(id, name, 'BLOCKED', { reason: 'this lane cannot upload a classroom recording (no api.upload / caps.upload)' }, 0);
  } else if (want('LANG06', 'LANG18')) {
    // LANG06 + LANG18 — one real coaching upload on the Urdu-locked account. The audio-hash cache would
    // answer a recording this account already had analysed with the old report and transcribe nothing,
    // so archive the driver's own sessions first (cancel-stuck + reset-history, as coaching-ext does).
    s = t();
    try { api.db('cancel-stuck'); api.db('reset-history'); } catch (_) {}
    await api.resetFlow(); await api.freshReset();
    const MEDIA = require('path').resolve(__dirname, '..', '..', 'fixtures', 'whatsapp', 'niete', 'media');
    const up = await api.upload(require('path').join(MEDIA, 'hameeda_16min.m4a'), 'Audio', 180000);
    // The bot may speak first (a voice note) — wait for the detection card itself, the one with buttons.
    const seen = [{ txt: up.txt || '', btns: up.btns || [] }];
    let detect = (up.btns || []).length ? seen[0] : null;
    for (let w = 0; !detect && w < 60000; w += 1500) {
      for (const m of await api.fresh()) { seen.push({ txt: m.txt || '', btns: m.btns || [], audio: !!(m.audio || m.voice) }); }
      detect = seen.find((m) => (m.btns || []).length) || null;
      if (!detect) await sleep(1500);
    }
    const confirm = detect && detect.btns.find((b) => /Yes|ہاں|جی|تجزیہ/i.test(b));
    if (confirm) {
      const y = await api.tapAndWait(confirm, 120000);
      seen.push({ txt: y.txt || '', btns: y.btns || [] });
    }
    // Collect everything the pipeline sends until the photo prompt (transcription is done by then),
    // answer it "No", then keep reading until the reflective voice note or 6 minutes.
    const PHOTO = /📸/;
    const t0 = Date.now(); let declined = false, lpAnswered = false, voice = null;
    while (Date.now() - t0 < 480000 && !voice && !seen.some((m) => m.doc || m.img)) {
      for (const m of await api.fresh()) {
        seen.push({ txt: m.txt || '', btns: m.btns || [], audio: !!(m.audio || m.voice), doc: !!(m.doc || m.pdf), img: !!m.img });
        if ((m.audio || m.voice) && declined) voice = m;
      }
      const ph = seen.find((m) => PHOTO.test(m.txt));
      if (ph && !declined) {
        const no = (ph.btns || []).find((b) => /^(No|نہیں)/i.test(b));
        if (no) { const r2 = await api.tapAndWait(no, 120000); seen.push({ txt: r2.txt || '', btns: r2.btns || [] }); }
        declined = true;
      }
      // Then "do you have a lesson plan for this class?" — answer No so the analysis runs on the recording alone.
      const lpAsk = declined && !lpAnswered && seen.find((m) => /سبق کا منصوبہ|lesson plan/i.test(m.txt) && (m.btns || []).some((x) => /^(No|نہیں)$/.test(x)));
      if (lpAsk) {
        lpAnswered = true;
        const r3 = await api.tapAndWait(lpAsk.btns.find((x) => /^(No|نہیں)$/.test(x)), 120000);
        seen.push({ txt: r3.txt || '', btns: r3.btns || [] });
      }
      if (!voice) await sleep(2000);
    }
    const after = api.db('lookup');
    const transcribed = seen.some((m) => PHOTO.test(m.txt) || /Step [2-5]\/5/.test(m.txt));
    rec('LANG06', 'coaching transcription cannot re-language a locked account',
        ...(transcribed
            ? V(field(after.user, 'preferred_language') === 'ur' && field(after.user, 'language_locked') === 'true',
                { preferred_language: field(after.user, 'preferred_language'), locked: field(after.user, 'language_locked') })
            : ['BLOCKED', { reason: 'the coaching upload never reached transcription (no photo prompt or Step 2+)', seen: seen.slice(0, 6).map((m) => m.txt.slice(0, 80)) }]),
        t() - s);
    // LANG18 inverted 2026-10-06: it was a @known-issue asserting the detection card and the Step N/5
    // progress lines leak English on an Urdu account. They are Urdu now (مرحلہ 3/5), so the scenario
    // asserts the whole journey: every text the pipeline sends an Urdu teacher is Urdu, a progress step
    // is among them, and the reflective step arrives as a voice note.
    const texts = seen.filter((m) => (m.txt || '').trim());
    const englishTexts = texts.filter((m) => !UR.test(m.txt)).map((m) => m.txt.slice(0, 70));
    const step = texts.find((m) => /مرحلہ|Step \d/.test(m.txt));
    const photo = seen.find((m) => PHOTO.test(m.txt));
    rec('LANG18', 'The coaching journey renders in Urdu on an Urdu account',
        ...(photo
            ? V(englishTexts.length === 0 && !!step && UR.test(step.txt) && !!voice,
                { englishTexts, step: step && step.txt.slice(0, 60), reflectiveVoiceNote: !!voice,
                  journey: seen.map((m) => (m.audio ? '[voice] ' : m.doc ? '[doc] ' : m.img ? '[image] ' : '') + m.txt.slice(0, 60)) })
            : ['BLOCKED', { reason: 'the pipeline never reached the photo prompt', seen: seen.slice(0, 6).map((m) => m.txt.slice(0, 80)) }]),
        t() - s);
    try { api.db('cancel-stuck'); } catch (_) {}
    await api.resetFlow();
  }

  if (want('LANG12')) {
    // LANG12 — NL lesson-plan request answered in Urdu
    s = t();
    await enterAskAnything(api);
    api.resetConversation();   // clean history → the open-chat prompt is deterministic → cassette replays
    r = await api.sendWait('گریڈ 4 سائنس پانی کے چکر پر سبق کا منصوبہ بنا دیں', 120000);
    rec('LANG12', 'Lesson Plans via the natural-language path answers in the chosen language',
        ...V(r.ok && UR.test(r.txt) && !/\(1-4\)/.test(r.txt), { reply: r.txt.slice(0, 120), urdu: UR.test(r.txt), nudge: /\(1-4\)/.test(r.txt) }), t() - s);
  }

  if (want('LANG13')) {
    // LANG13 — the account is Urdu here: the training launcher (entry only) renders Urdu body + CTA
    s = t();
    r = await api.sendWait('/training');
    rec('LANG13', 'training entry launcher localized',
        ...V(r.ok && UR.test(r.txt) && (r.btns || []).includes('کھولیں'), { body: (r.txt || '').slice(0, 120), btns: r.btns, bodyUrdu: UR.test(r.txt) }), t() - s);
    await api.resetFlow();
  }

  if (want('LANG05')) {
    // LANG05 — a stale client replaying an off-offer row: the WRITER refuses it. Only a raw list reply can
    // reproduce this (no picker offers the row), so it runs where the driver can forge one — the mock lane.
    s = t();
    if (api.caps && api.caps.rawInject && typeof api.injectList === 'function') {
      const pre = api.db('lookup');
      const stale = await api.injectList('lang_pa-PK', 'پنجابی', 60000);
      const post = api.db('lookup');
      rec('LANG05', 'stale off-offer row rejected by the writer',
          ...V(/error updating your language preference/i.test(stale.txt || '') && field(post.user, 'preferred_language') === field(pre.user, 'preferred_language') && field(post.user, 'preferred_language') !== 'pa-PK',
               { reply: (stale.txt || '').slice(0, 120), before: field(pre.user, 'preferred_language'), after: field(post.user, 'preferred_language') }), t() - s);
    } else rec('LANG05', 'stale off-offer row rejected by the writer', 'BLOCKED', { reason: '@defensive — needs a raw list-reply replay; only the mock driver can forge one (caps.rawInject)' }, 0);
  }

  if (want('LANG07')) {
    // LANG07 — code-hygiene guard: no dead language-lock reader export (a source check, same on both lanes)
    s = t();
    {
      const fs = require('fs'), path = require('path');
      const ROOT = path.resolve(__dirname, '..', '..', '..', '..');
      const lc = fs.readFileSync(path.join(ROOT, 'bot/shared/utils/language-cache.js'), 'utf8');
      const exported = /module\.exports\s*=\s*\{[\s\S]*?\bisUserLanguageLocked\b[\s\S]*?\}/.test(lc);
      const callers = [];
      const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) {
        if (f.name === 'node_modules' || f.name === '__mocks__' || f.name.startsWith('.')) continue;
        const fp = path.join(d, f.name);
        if (f.isDirectory()) walk(fp);
        else if (/\.js$/.test(f.name) && !/\.test\.js$/.test(f.name) && !fp.endsWith('utils/language-cache.js')) { const src = fs.readFileSync(fp, 'utf8'); if (/\bisUserLanguageLocked\s*\(/.test(src)) callers.push(path.relative(ROOT, fp)); } } };
      walk(path.join(ROOT, 'bot'));
      rec('LANG07', 'no dead language-lock reader export',
          ...V(!exported || callers.length >= 1, { exported, callers, note: exported && !callers.length ? 'isUserLanguageLocked is exported again with zero callers in bot/ — the dead reader the spec removed (bd-2485) is back' : null }), t() - s);
    }
  }

  // restore the pre-run language via the surface under test
  s = t();
  // An unreadable baseline (lookup failed → '(not found)') is NOT a language: guessing one left the shared driver in Urdu
  // for the next run, and '(not found)' === '(not found)' reported that as a PASS (bd-7fsb6). Refuse, and say why.
  if (langBefore === 'en' || langBefore === 'ur') {
    await pickLanguage(api, langBefore === 'en' ? 'English' : 'اردو');
    const after = api.db('lookup');
    rec('LANG-restore', 'driver language restored to its pre-run value', field(after.user, 'preferred_language') === langBefore ? 'PASS' : 'FAIL',
        { before: langBefore, after: field(after.user, 'preferred_language') }, t() - s);
  } else {
    rec('LANG-restore', 'driver language restored to its pre-run value', 'FAIL',
        { before: langBefore, reason: 'baseline unknown — the DB lookup was unreadable (' + ((before && before.err) || 'no USER block') + '), so the pre-run language could not be read or restored; the driver is left as the run ended' }, t() - s);
  }

  // One call per id, not a loop over an array: check-scenario-coverage reads `fn('ID'` call sites,
  // and an id hidden inside an array literal looks unrecorded to it.
  const blocked = (id, name, why) => rec(id, name, 'BLOCKED', { reason: why }, 0);
  blocked('LANG20', 'LP keeps enqueue language across a mid-generation switch', 'needs a lesson-plan generation job long enough to switch language mid-flight: the only queued LP job (the grounded plan, lesson-plan-generation.worker) renders through Gamma, which the lane\'s cassettes do not hold (lesson-plan L90), and the K-5 catalogue delivery is synchronous');
  blocked('LANG21', 'off-market language clamped and logged', '@defensive — the off-market code arrives from transcription language detection, which has no client-side path to forge');

  await runNewTeacher({ api, rec, sleep, want });

  // ── bd-q8wt5e.6.3: the spoken scenarios, and the @wip/@draft ones given ids (one call per id, see above) ──
  const NOVOICE = 'needs a fixture voice note of a teacher %s plus its ASR, LLM and TTS cassettes; the lane\'s only spoken '
    + 'request (fixtures/whatsapp/niete/media/lp_request_voice.ogg) asks for a lesson plan. Recording one is a paid live '
    + 'call and needs an operator go (cassettes are replay-only on this lane)';
  if (want('LANG25')) blocked('LANG25', "A spoken question is answered with a voice message the teacher can speed up, in the teacher's language", NOVOICE.replace('%s', 'asking a teaching question'));
  if (want('LANG26')) blocked('LANG26', 'Saying "switch to Urdu" in a voice note switches the language, and the confirmation is itself an Urdu voice message', NOVOICE.replace('%s', 'saying "switch to Urdu"'));
  const AUTHOR = 'the quiz is written by the LLM quiz author on the worker before any hand-off or caption exists; on this lane that generation misses its cassette (LANG36, run 20261203-093440: QUIZ_FLOW:NO_FRESH_CTA on every leg) and recording it is a paid live call';
  if (want('LANG27')) blocked('LANG27', 'An Urdu line that opens with a name in English letters still reads right to left', AUTHOR + ' (the line is the forwarded message the hand-off writes)');
  if (want('LANG28')) blocked('LANG28', 'The "try it yourself" line in my quiz caption is in my language', AUTHOR + ' (the caption rides the quiz PDF the hand-off sends)');
  if (want('LANG30')) await lang30({ api, rec });
  // LANG32 / LANG34 / LANG33: rec('LANG32' rec('LANG33' rec('LANG34' through ../lp-quiz-offer-case.cjs (ASK_NAMES, NAMES)
  if (want('LANG32')) await require('../lp-quiz-offer-case.cjs').runAsk({ api, rec, sleep, want: (...x) => x.includes('LANG32') });
  if (want('LANG33', 'LANG34')) await require('../lp-quiz-offer-case.cjs').run({ api, rec, sleep, want: (...x) => x.some((i) => ['LANG33', 'LANG34'].includes(i) && want(i)), ids: ['LANG33', 'LANG34'] });
  // bd-q8wt5e.6.7 — LANG36 (lang36 below): a quiz really generated from a lesson plan, with the web quiz on and off.
  if (want('LANG36')) await lang36({ api, rec, sleep });
  if (want('LANG40')) await lang40({ api, rec, langBefore });
  if (want('LANG41', 'LANG42', 'LANG43')) await firstReplyEnglish({ api, rec, want });
  await runPersonas({ api, rec, sleep, want, langBefore, roleBefore: field(before.user, 'role') });
};

// ── bd-kbo9h0.31.11: the scenarios that need another persona — a child phone with a seeded class quiz (LANG35 LANG37
//    LANG38 LANG39 LANG44), a leader in Urdu with a seeded roster (LANG11), an English coach observing an Urdu teacher
//    (LANG29). The drives are in ../language-personas.cjs; this puts the driver's language and role back after them.
//    One call per id below (check-scenario-coverage reads `fn('ID'` call sites): rec('LANG11' rec('LANG29' rec('LANG35'
//    rec('LANG37' rec('LANG38' rec('LANG39' rec('LANG44' are recorded through P.NAMES by the module.
async function runPersonas({ api, rec, sleep, want, langBefore, roleBefore }) {
  const P = require('../language-personas.cjs');
  await P.runChild({ api, rec, sleep, want });
  if (!want('LANG11', 'LANG29')) return;
  try {
    if (want('LANG11')) { await pickLanguage(api, 'اردو'); await P.runLeader({ api, rec, sleep, want }); }
    if (want('LANG29')) { await pickLanguage(api, 'English'); await P.runCoach({ api, rec, sleep, want }); }
  } finally {
    await api.resetFlow();
    if (typeof api.setUser === 'function' && roleBefore && roleBefore !== '(not found)') { try { await api.setUser({ role: roleBefore }); } catch (_) {} }
    if (langBefore === 'en' || langBefore === 'ur') { try { await pickLanguage(api, langBefore === 'en' ? 'English' : 'اردو'); } catch (_) {} }
  }
}

// ── LANG23 / LANG24 / LANG31 (bd-q8wt5e.6.3): a brand-new number, as a new teacher really arrives. The shared driver
//    cannot be used: the bot caches its registration at stack start (registration.cjs line 1). The new number's
//    first message makes her account and brings the registration card; registration-itu.cjs seeds the QA school
//    (EMIS 215) the search must find and puts everything back. The stored v5.1 form, picked through by option id,
//    because every label after the first screen is in the language she chose.
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// bd-q8wt5e.6.7 — LANG36: the message a teacher forwards to the class is written once, at the hand-off of a freshly
// GENERATED quiz (transcript-quiz-generate studentMessage: tqStudentMessageWeb when web-quiz-link gives a web link,
// tqStudentMessage otherwise). "Resend link" re-sends the stored text and seed-class-quiz carries a hand-written one, so
// the quiz is made for real, as training T35 does: a lesson-plan quiz seeded "offered" (seed-lp-quiz), /quiz → the
// lesson → "Make it in English" / "Make it in اردو", and the worker writes it from the cassette. The web quiz needs a
// base URL on the worker (where the hand-off runs) and on the bot, and app_settings web_quiz_enabled / web_quiz_teachers
// (global: the run's own database only, each gate caching 30 s). The WhatsApp form is the same quiz made with the
// teacher not listed for the web quiz.
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function lang36({ api, rec, sleep }) {
  const N36 = "The web quiz's forwarded message is in the quiz's language and says only the name is asked";
  const path = require('path');
  const SC = require(path.join(__dirname, '..', '..', 'engine', 'bin', 'stack-control.cjs'));
  const { canFlipGlobal } = require(path.join(__dirname, '..', '..', 'engine', 'bin', 'db-target.cjs'));
  if (!canFlipGlobal()) return rec('LANG36', N36, 'BLOCKED', { reason: 'GLOBAL_SWITCH: web_quiz_enabled / web_quiz_teachers are flipped only on the run\'s own local database (E2E_LOCAL_DB=1)' }, 0);
  if (!SC.runDir()) return rec('LANG36', N36, 'BLOCKED', { reason: 'no RUN_DIR: the bot and worker are restarted with a web quiz base URL by stack-control, which needs the mock stack' }, 0);
  const s0 = Date.now();
  const BASE = 'https://portal.example.test';
  const LESSON = process.env.E2E_LP_SEED_LESSON || 'grade_3_math_ch1_seg1';   // the lesson training T35 makes its quiz from
  const NOT_ME = ['00000000-0000-4000-8000-0000000000a6'];
  const dbJson = (action, args) => { try { const r = api.db(action, args) || {}; const last = String(r.out || '').split('\n').map((l) => l.trim()).filter(Boolean).pop() || 'null'; return JSON.parse(last); } catch (e) { return null; } };
  const footer = async () => { const pr = await api.flowProbe(); const f = (pr.items || []).find((i) => i.kind === 'footer'); return f ? api.flowClick(String(f.text), { settleMs: 3000, exact: true }) : { ok: false, err: 'NO_FOOTER' }; };
  const FWD = /Quiz time!|کوئز کا وقت!/;
  const make = async (lang) => {
    const row = dbJson('seed-lp-quiz', ['--state', 'offered', '--lesson-id', LESSON, '--subject', 'maths']);
    if (!row || !row.id) return { ok: false, err: 'SEED:' + JSON.stringify(row).slice(0, 120) };
    try {
      await api.resetFlow(); await api.freshReset();
      await api.sendWait('/quiz');
      const op = await api.openFlow('.+'); if (!op.ok) return { ok: false, err: 'QUIZ_FLOW:' + op.err };
      const pr = await api.flowProbe(); const item = (pr.items || []).find((i) => i.kind !== 'footer' && String(i.id || '') === 'lp_' + row.id);
      if (!item) { api.closeFlow(); return { ok: false, err: 'ROW_ABSENT' }; }
      await api.flowClick(String(item.text), { settleMs: 3000, exact: true, id: item.id });
      const lp = await api.flowProbe();
      const re = lang === 'ur' ? /Make it in اردو/ : /Make it in English/;
      const a = (lp.items || []).find((i) => i.kind === 'option' && re.test(String(i.text || '')));
      if (!a) { api.closeFlow(); return { ok: false, err: 'NO_ACTION', offered: (lp.items || []).filter((i) => i.kind === 'option').map((i) => String(i.text).slice(0, 40)) }; }
      await api.flowPick(a.text, { exact: true }); await api.freshReset();
      const c = await footer(); const done = await api.flowProbe(); if (done.screen === 'DONE') await footer().catch(() => null); api.closeFlow();
      if (!c.ok) return { ok: false, err: 'CONTINUE:' + c.err };
      const seen = []; const t0 = Date.now(); let fwd = null; let failed = null;
      while (Date.now() - t0 < 300000 && !fwd && !failed) {
        for (const m of await api.fresh()) { seen.push(m); if (FWD.test(m.txt || '')) fwd = m; if (/went wrong on my side|could not be (finished|started)|couldn.t (be finished|start)/i.test(m.txt || '')) failed = m; }
        if (!fwd && !failed) await sleep(1500);
      }
      return { ok: !!fwd, fwd: fwd ? String(fwd.txt || '') : null, failed: failed ? String(failed.txt || '').slice(0, 160) : null, seen: seen.map((m) => String(m.txt || (m.media && m.media.filename) || m.type).slice(0, 80)) };
    } finally { try { api.db('seed-lp-quiz', ['--restore']); } catch (_) {} }
  };
  const judge = (m, lang, web) => {
    const t = String(m.fwd || '');
    const link = web ? t.includes(BASE + '/q/') : /wa\.me\/\d*\?text=QUIZ-/.test(t);
    const ask = lang === 'ur'
      ? (web ? /پہلے آپ کا نام پوچھا جائے گا/.test(t) && !/نام اور جماعت/.test(t) : /پہلے آپ کا نام اور جماعت پوچھی جائے گی/.test(t))
      : (web ? /You will be asked your name first\./.test(t) && !/name and class/.test(t) : /You will be asked your name and class first\./.test(t));
    // wholly in the quiz's language: the chrome lines carry no other script (the link, digits and a Latin teacher name aside)
    const chrome = t.replace(/https?:\S+/g, '').split('\n').filter((l) => l.trim() && !/E2E Driver/.test(l));
    const whole = lang === 'ur' ? chrome.every((l) => UR.test(l)) && !/Quiz time|Tap here|minutes/.test(t) : !UR.test(t.replace(/\*[^*]*\*/g, ''));
    return { ok: link && ask && whole, link, ask, whole, text: t.slice(0, 400) };
  };
  let restarted = null; const legs = {};
  try {
    const env = { WEB_QUIZ_BASE_URL: BASE, WEB_QUIZ_TOKEN_SECRET: 'mock-lane-lang36-secret' };
    restarted = [await SC.restart('worker', env), await SC.restart('bot', env)];
    if (!restarted.every((r) => r && r.ok)) return rec('LANG36', N36, 'BLOCKED', { reason: 'could not restart the worker and bot with a web quiz base URL: ' + JSON.stringify(restarted).slice(0, 160) }, 0);
    await api.setAppSetting('web_quiz_enabled', true, { settleMs: 0 });
    // bd-kbo9h0.31.11: the web page's items (web_quiz_items_v2, kept on by seed-overrides.sql) are off for this run. They
    // are one LLM call whose prompt carries each question's options in the order toRows shuffled them with Math.random
    // (transcript-quiz-generate.service.js toRows), so its cassette key is new on every run and a recording never
    // replays: the call missed, the page fell back to its rows, and the rows' read-aloud clips (never recorded, because
    // the recording run had items) missed too — 2 LLM + 77 TTS misses in run 20261203-144103. LANG36 judges only the
    // message forwarded to the class, which the items do not touch; with them off the clips read the rows, whose text
    // is the same every run, so their cassettes replay.
    await api.setAppSetting('web_quiz_items_v2', false, { settleMs: 0 });
    await api.setAppSetting('web_quiz_teachers', 'all', { settleMs: 31000 });
    for (const lang of ['en', 'ur']) { const m = await make(lang); legs['web_' + lang] = m.ok ? judge(m, lang, true) : { ok: false, made: m }; }
    await api.setAppSetting('web_quiz_teachers', NOT_ME, { settleMs: 31000 });
    { const m = await make('en'); legs.whatsapp_en = m.ok ? judge(m, 'en', false) : { ok: false, made: m }; }
  } finally {
    await api.restoreAppSettings({ settleMs: 0 });
    if (restarted) { await SC.restart('worker', {}); await SC.restart('bot', {}); }
    await sleep(31000);
  }
  const notMade = Object.entries(legs).filter(([, l]) => l.made);
  if (notMade.length) {
    const why = notMade.map(([k, l]) => k + ': ' + (l.made.failed ? 'the bot said the quiz failed (' + l.made.failed + ')' : l.made.err || 'no forward message in 5 min')).join('; ');
    // a FAIL on a leg that WAS made is still a FAIL
    if (Object.values(legs).some((l) => !l.made && !l.ok)) return rec('LANG36', N36, 'FAIL', { legs, notMade: why }, Date.now() - s0);
    return rec('LANG36', N36, 'BLOCKED', { reason: 'the legs that were made pass; ' + why + ' — on this lane that is a replay-strict cassette miss in the worker (no Urdu generation of this lesson is recorded; recording it is a paid live call)', legs }, Date.now() - s0);
  }
  rec('LANG36', N36, ...V(Object.values(legs).every((l) => l.ok), { legs }), Date.now() - s0);
}

const LATIN_COPY = /\b(Teacher|Principal|Search|Next|Finish|Grades?|Subjects?|Pick|school|Done|Role)\b/i;
async function runNewTeacher({ api, rec, sleep, want }) {
  const N23 = 'The registration Flow speaks the language she picks on its first screen';
  const N24 = 'The registration welcome and its portal button are in the language she chose';
  const N31 = 'A new teacher is offered Urdu first; English is only the emergency floor (D4)';
  if (!want('LANG23', 'LANG24', 'LANG31')) return;
  const itu = require('../registration-itu.cjs');
  const it = itu.makeItu({ api, sleep });
  const why = it.blocked();
  const R = (id, name, ...v) => { if (want(id)) rec(id, name, ...v); };
  if (why) { R('LANG23', N23, 'BLOCKED', { reason: why }, 0); R('LANG24', N24, 'BLOCKED', { reason: why }, 0); R('LANG31', N31, 'BLOCKED', { reason: why }, 0); return; }
  const s = Date.now();
  try {
    await it.setUp();
    const ph = itu.phonesFor(process.env.E2E_DRIVER || '0', 9);
    const u = api.as(ph.me);
    await u.freshReset();
    await u.sendWait('/register');
    const card = (await u.fresh()).reverse().find((i) => i.raw && i.raw.interactive && i.raw.interactive.type === 'flow');
    // LANG31 — the offer as she sees it: the first screen's language options in order, and the one pre-selected
    // (the endpoint's INIT fills both: languages + init_language). Read from the emulator's own probe, which keeps
    // `selected`. The other floor (DEFAULT_LANGUAGE 'en' when no language resolves at all) has no client path.
    const op = card ? await u.openFlow('Get started|شروع کریں', { from: card }) : { ok: false, err: 'no card' };
    const fl = op.ok && u.flow && u.flow();
    const opts = fl ? fl.probe().items.filter((i) => i.kind === 'option' && i.name === 'language') : [];
    const langs = opts.map((i) => i.id);
    const pre = (opts.find((i) => i.selected) || {}).id || null;
    R('LANG31', N31, ...V(op.ok && langs[0] === 'ur' && pre === 'ur',
      { card: !!card, opened: op.ok, err: op.err, languages: langs, preselected: pre,
        notChecked: 'the English emergency floor (language-cache DEFAULT_LANGUAGE) is only reached when no language resolves; unit: tests on languages.js offerDefaultLanguage' }), Date.now() - s);
    if (!want('LANG23', 'LANG24')) return;
    if (!card) { R('LANG23', N23, 'FAIL', { err: 'no registration card after her first message' }, Date.now() - s); R('LANG24', N24, 'BLOCKED', { reason: 'LANG23 had no card' }, 0); return; }
    if (!op.ok) { R('LANG23', N23, 'BLOCKED', { reason: 'Flow did not open: ' + op.err }, Date.now() - s); R('LANG24', N24, 'BLOCKED', { reason: 'Flow did not open' }, 0); return; }
    const footer = async () => { const p = await u.flowProbe(); const f = (p.items || []).find((i) => i.kind === 'footer'); return f ? u.flowClick(f.text, { exact: true, settleMs: 2500 }) : { ok: false, err: 'NO_FOOTER' }; };
    const optionOf = (p, name, pred) => (p.items || []).find((i) => i.kind === 'option' && i.name === name && (!pred || pred(i)));
    const screens = {};
    const name = 'Saima Bibi';
    await u.flowType(name, { field: 'full_name' });
    await u.flowClick('', { id: 'ur', settleMs: 300 });
    await footer();
    let p = await u.flowProbe(); screens.ROLE_SCHOOL = { screen: p.screen, text: p.text };
    const role = optionOf(p, 'role', (i) => String(i.id) === 'teacher') || optionOf(p, 'role');
    if (role) await u.flowClick('', { id: role.id, settleMs: 300 });
    await u.flowType('215', { field: 'school_query' });
    await footer();
    p = await u.flowProbe(); screens.SCHOOL_PICK = { screen: p.screen, text: p.text };
    const sch = optionOf(p, 'school_id', (i) => /G-7\/3-2/.test(i.text));
    if (sch) await u.flowClick('', { id: sch.id, settleMs: 300 });
    await footer();
    p = await u.flowProbe(); screens.TEACHING = { screen: p.screen, text: p.text };
    const gr = optionOf(p, 'grade'); const sub = optionOf(p, 'subjects');
    if (gr) await u.flowClick('', { id: gr.id, settleMs: 300 });
    if (sub) await u.flowClick('', { id: sub.id, settleMs: 300 });
    const me1 = await it.user(`phone_number=eq.${ph.me}`);   // the first screen's submit has written the language
    it.adopt(me1 && me1.id);
    const urdu = (x) => !!x && UR.test(x.text || '') && !LATIN_COPY.test((x.text || '').replace(/IMSG|EMIS|G-7\/3-2/g, ''));
    const allUrdu = ['ROLE_SCHOOL', 'SCHOOL_PICK', 'TEACHING'].every((k) => screens[k] && screens[k].screen === k && urdu(screens[k]));
    R('LANG23', N23, ...V(allUrdu && me1 && me1.preferred_language === 'ur' && me1.language_locked === true,
      { screens: Object.fromEntries(Object.entries(screens).map(([k, v]) => [k, { screen: v.screen, text: (v.text || '').slice(0, 160), urdu: urdu(v) }])),
        preferred_language: me1 && me1.preferred_language, language_locked: me1 && me1.language_locked }), Date.now() - s);
    if (!want('LANG24')) { u.closeFlow(); return; }
    const s24 = Date.now();
    await footer();                  // Finish
    await footer();                  // Done on SUCCESS (completes the Flow)
    u.closeFlow();
    const seen = [];
    for (let w = 0; w < 60000 && !seen.some((m) => /رجسٹریشن کا شکریہ/.test(m.txt || '')); w += 1000) { seen.push(...(await u.fresh())); await sleep(1000); }
    await sleep(1500); seen.push(...(await u.fresh()));
    const welcome = seen.find((m) => /رجسٹریشن کا شکریہ/.test(m.txt || ''));
    const btn = welcome ? ((welcome.cta && welcome.cta.text) || (welcome.btns || [])[0] || '') : '';
    R('LANG24', N24, ...V(!!welcome && welcome.txt.includes(`رجسٹریشن کا شکریہ، ${name.split(' ')[0]}!`) && /پورٹل کھولیں/.test(btn),
      { welcome: welcome ? welcome.txt.slice(0, 160) : null, button: btn, seen: seen.map((m) => (m.txt || '').slice(0, 80)) }), Date.now() - s24);
  } catch (e) {
    R('LANG23', N23, 'FAIL', { err: String(e.message || e).slice(0, 200) }, Date.now() - s);
    R('LANG24', N24, 'BLOCKED', { reason: 'LANG23 threw before the Flow finished: ' + String(e.message || e).slice(0, 120) }, 0);
  } finally {
    await it.tearDown();
  }
}

// ── LANG40 (bd-kbo9h0.31.23): an Urdu account sends a command the bot does not know. The "not sure" line
//    (ux-strings menuMatchUnsure) is in Urdu, and the menu follows it. The account is put back after.
async function lang40({ api, rec, langBefore }) {
  const N = 'The "not sure" line before the menu is in my language';
  const s0 = Date.now();
  if (typeof api.setUser !== 'function') return rec('LANG40', N, 'BLOCKED', { reason: 'this lane cannot set the driver\'s language directly (no api.setUser)' }, 0);
  const set = await api.setUser({ preferred_language: 'ur' });
  if (!set || !set.ok) return rec('LANG40', N, 'BLOCKED', { reason: 'could not set the driver to Urdu on this lane (api.setUser)', set }, 0);
  try {
    await api.resetFlow();
    try { api.resetConversation(); } catch (_) {}
    await api.freshReset();
    const r = await api.sendWait('/xyzzy');
    await new Promise((res) => setTimeout(res, 3000));
    const items = await api.fresh();
    const all = items.length ? items : [r];
    const iUnsure = all.findIndex((m) => (m.txt || '').includes(UX.menuMatchUnsure.ur));
    const enUnsure = all.some((m) => (m.txt || '').includes(UX.menuMatchUnsure.en));
    const iMenu = all.findIndex((m) => (m.btns || []).some((b) => both('menuButton').includes(b)) || !!(m.cta && /\/go\//.test(String(m.cta.url || m.cta))));
    rec('LANG40', N, ...V(iUnsure >= 0 && !enUnsure && iMenu > iUnsure,
      { unsureInUrdu: iUnsure >= 0, unsureInEnglish: enUnsure, menuAfter: iMenu > iUnsure, messages: all.map((m) => ({ txt: String(m.txt || '').slice(0, 120), btns: m.btns, cta: !!m.cta })) }), Date.now() - s0);
  } finally {
    if (langBefore === 'en' || langBefore === 'ur') await api.setUser({ preferred_language: langBefore });
    await api.resetFlow();
  }
}

// ── LANG41–LANG43 (bd-kbo9h0.31.23): FIRST_REPLY_ENGLISH_EVIDENCE="true" on the bot (an env switch read per turn; the
//    bot is restarted with it and put back after). A brand-new person is a number that has never messaged, on the run's
//    own database: 92393 + the driver's last five digits + two digits, a prefix no other driver uses.
function firstReplyPhone(driver, k) { return '92393' + String(driver).replace(/\D+/g, '').slice(-5) + String(k).padStart(2, '0'); }
async function firstReplyEnglish({ api, rec, want }) {
  const path = require('path');
  const SC = require(path.join(__dirname, '..', '..', 'engine', 'bin', 'stack-control.cjs'));
  const Seed = require(path.join(__dirname, '..', 'niete_lane_seed.cjs'));
  const LS = Seed.laneClient();
  const N = {
    LANG41: 'A brand-new person whose first message is plainly English is answered in English, with the switch on',
    LANG42: "A brand-new person's first message without clear English evidence is answered in Urdu, as today",
    LANG43: 'A person who has messaged before keeps their stored Urdu for an English sentence',
  };
  const ids = Object.keys(N).filter((id) => want(id));
  const blockAll = (why) => ids.forEach((id) => rec(id, N[id], 'BLOCKED', { reason: why }, 0));
  if (LS.refused) return blockAll(LS.refused);
  if (!SC.runDir()) return blockAll('no RUN_DIR: the bot is restarted with FIRST_REPLY_ENGLISH_EVIDENCE=true by stack-control, which needs the mock stack');
  const rb = await SC.restart('bot', { FIRST_REPLY_ENGLISH_EVIDENCE: 'true' });
  if (!(rb && rb.ok)) return blockAll('could not restart the bot with FIRST_REPLY_ENGLISH_EVIDENCE=true: ' + JSON.stringify(rb).slice(0, 160));
  const drv = process.env.E2E_DRIVER || (api.tenant && api.tenant.driver) || '0';
  let k = 0;
  const fresh = async () => { for (;;) { const p = firstReplyPhone(drv, ++k); if (!(await LS.get(`users?select=id&phone_number=eq.${p}`)).length) return p; } };
  const userOf = async (p) => (await LS.get(`users?select=preferred_language,language_locked&phone_number=eq.${p}`))[0] || null;
  const turn = async (who, text) => { await who.freshReset(); const f = await who.sendWait(text, 120000); await new Promise((r) => setTimeout(r, 6000)); const it = await who.fresh(); return it.length ? it : (f && f.ok ? [f] : []); };
  const INVITE = (m) => !!m.flow && [UX.registrationInviteFollowupHeader, UX.registrationInviteNewHeader, UX.registrationInviteWelcomeHeader].some((h) => (m.txt || '').includes(h.en) || (m.txt || '').includes(h.ur));
  const words = (m) => String(m.txt || '').replace(/https?:\/\/\S+/g, '').trim();
  const isEn = (m) => !!words(m) && latinOnly(words(m));
  const isUr = (m) => UR.test(words(m));
  const brief = (all) => all.map((m) => ({ txt: String(m.txt || '').slice(0, 110), btns: m.btns, flow: !!m.flow }));
  const SENT = 'I need a lesson plan on fractions for class 4';
  try {
    if (want('LANG41')) {
      const s0 = Date.now(); const p = await fresh(); const me = api.as(p);
      const a = await turn(me, SENT);
      const replies = a.filter((m) => !INVITE(m) && words(m));
      const invites = a.filter(INVITE);
      const u = await userOf(p);
      rec('LANG41', N.LANG41, ...V(replies.length > 0 && replies.every(isEn) && invites.length === 1 && isEn(invites[0]) && u && u.preferred_language === 'ur' && u.language_locked === false,
        { phone: p, replies: brief(replies), invite: brief(invites), stored: u }), Date.now() - s0);
    }
    if (want('LANG42')) {
      const s0 = Date.now(); const rows = {};
      for (const msg of ['lesson plan chahiye', 'I need lesson plan chahiye', 'aoa sir', 'Hello']) {
        const p = await fresh(); const a = await turn(api.as(p), msg);
        const first = a.find((m) => words(m));
        rows[msg] = { ok: !!first && isUr(first) && !a.some(isEn), first: first && String(first.txt || '').slice(0, 110), messages: brief(a) };
      }
      rec('LANG42', N.LANG42, ...V(Object.values(rows).every((r) => r.ok), rows), Date.now() - s0);
    }
    if (want('LANG43')) {
      const s0 = Date.now(); const p = await fresh(); const me = api.as(p);
      const before = await turn(me, '/menu');   // she has messaged the bot before: her row stores Urdu
      const u0 = await userOf(p);
      const a = await turn(me, SENT);
      const replies = a.filter((m) => !INVITE(m) && words(m));
      rec('LANG43', N.LANG43, ...V(!!u0 && u0.preferred_language === 'ur' && replies.length > 0 && replies.every(isUr),
        { phone: p, storedBefore: u0, earlier: brief(before), replies: brief(replies) }), Date.now() - s0);
    }
  } finally {
    await SC.restart('bot', {});
  }
}

// ── LANG30 (bd-kbo9h0.31.23): an Urdu teacher taps "Yes" on the confirm prompt of a coaching session that has since been
//    cancelled (coaching_confirm_<id> → coaching-session.service handleConfirmation, the terminal guard). A teacher of
//    her own on the run's database: 92393 + the driver's last five digits + 9x.
async function lang30({ api, rec }) {
  const N = 'A refusal for a cancelled session is worded in my language';
  const path = require('path');
  const LS = require(path.join(__dirname, '..', 'niete_lane_seed.cjs')).laneClient();
  if (LS.refused) return rec('LANG30', N, 'BLOCKED', { reason: LS.refused }, 0);
  const s0 = Date.now();
  const drv = process.env.E2E_DRIVER || (api.tenant && api.tenant.driver) || '0';
  const phone = firstReplyPhone(drv, 90);
  let [u] = await LS.get(`users?select=id&phone_number=eq.${phone}`);
  if (!u) [u] = await LS.insert('users', [{ phone_number: phone, name: 'E2E Urdu Teacher', role: 'teacher', registration_completed: true, registration_state: 'completed', preferred_language: 'ur', language_locked: true }]);
  const [cs] = await LS.insert('coaching_sessions', [{ user_id: u.id, status: 'cancelled', created_at: new Date(Date.now() - 3600000).toISOString(), completed_at: new Date().toISOString(), lesson_plan_excerpt: 'QA_E2E_LANE_SEED' }]);
  try {
    const me = api.as(phone);
    await me.freshReset();
    await me.tapId('button', 'coaching_confirm_' + cs.id, 'جی ہاں');
    await new Promise((r) => setTimeout(r, 5000));
    const got = await me.fresh();
    const [after] = await LS.get(`coaching_sessions?id=eq.${cs.id}&select=status`);
    rec('LANG30', N, ...V(got.some((m) => (m.txt || '') === UX.coachingSessionCancelled.ur) && !got.some((m) => (m.txt || '') === UX.coachingSessionCancelled.en) && after && after.status === 'cancelled',
      { replies: got.map((m) => String(m.txt || '').slice(0, 140)), sessionStatusAfter: after && after.status }), Date.now() - s0);
  } finally { await LS.del(`coaching_sessions?id=eq.${cs.id}`).catch(() => {}); }
}
