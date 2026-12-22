'use strict';
/**
 * training.feature — the family phone binding scenarios on the mock lane (bd-kbo9h0.31.20):
 *   T700 T701 T702 T703 T704 T705 T706 T707 T757
 *
 * They were hard-recorded BLOCKED: "a binding is made only from a JUGNU- code a child's web page mints". The page's
 * mint is one row in child_bind_codes (child-bind-codes.repo mint: code, canonical_id, minted_at, expires_at ≤ +1 h),
 * so this driver writes that row into the run's OWN database, as the page would, and the family's side is real
 * WhatsApp traffic through the bot: the code sent from a family phone, STOP, /quiz. The page's Undo is the bot's own
 * route (POST /api/internal/wq/bind/undo, what the portal forwards); the daily expiry is the job's one call
 * (bot/scripts/e2e/sweep.js bind-expiry, its clock E2E_SWEEP_NOW). Decision-log lines are read from the run's bot.log.
 *
 * Every child row this block writes carries import_run_id = RUN_TAG, and the finally removes them with their codes
 * and bindings. Only the run's own local database is written (canFlip — E2E_LOCAL_DB); anywhere else every id is
 * BLOCKED with that reason.
 */
const fs = require('fs');
const path = require('path');

const OWNED = ['T700', 'T701', 'T702', 'T703', 'T704', 'T705', 'T706', 'T707', 'T757'];
const NAMES = {
  T700: 'A family phone binding is erased, never kept, when it is undone, stopped or expires',
  T701: 'With web_quiz_phone_bind on, a family\'s "JUGNU-" message saves the child\'s place and gets one reply',
  T702: 'With web_quiz_phone_bind on, a code is refused for a teacher\'s phone, a full phone, or a stale code',
  T703: 'With web_quiz_phone_bind on, STOP removes every child\'s place from the phone and gets one reply',
  T704: 'With web_quiz_phone_bind on, /quiz opens the same children the door counts',
  T705: 'With web_quiz_phone_bind on, a family phone gets at most 8 service replies in one Pakistan day',
  T706: 'With web_quiz_phone_bind on, the STOP reply says only that the phone was removed',
  T707: 'With web_quiz_phone_bind on, a JUGNU- code or STOP from an unknown phone keeps the phone key off the decision log',
  T757: 'A saved place on a family phone ends on the 31 March that closes its school year',
};

// ── pure pieces (guarded by tests/e2e-mock/training-driver-family-phone.test.js) ─────────────────────────────
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // child-bind-codes.repo: [A-Z2-9] without O and I
const jugnuCode = (rand = Math.random) => 'JUGNU-' + Array.from({ length: 5 }, () => ALPHABET[Math.floor(rand() * ALPHABET.length)]).join('');

/** A family phone no teacher or seed holds: 92 + 3 + 9 random digits, never the driver's or a child-prefix phone. */
const familyPhone = (rand = Math.random) => '92348' + String(Math.floor(1e6 + rand() * 8.9e6));

/**
 * The run's bot.log (pino-pretty, ANSI-coloured) → [{ msg, fields }]: one entry per "[ts] LEVEL: msg" line, with the
 * indented "key: value" lines under it. Values are JSON-parsed when they can be ("…" strings, numbers, true/false).
 */
function parseBotLog(text) {
  const out = [];
  let cur = null;
  for (const raw of String(text || '').replace(/\x1b\[[0-9;]*m/g, '').split('\n')) {
    const head = /^\[[^\]]+\]\s+[A-Z]+:\s+(.*)$/.exec(raw);
    if (head) { cur = { msg: head[1].trim(), fields: {} }; out.push(cur); continue; }
    const kv = /^\s{2,}([A-Za-z_][\w.]*):\s(.*)$/.exec(raw);
    if (kv && cur) {
      let v = kv[2].trim();
      try { v = JSON.parse(v); } catch (_) { /* kept as text */ }
      cur.fields[kv[1]] = v;
    }
  }
  return out;
}

/** The events named `name` in a parsed log slice. */
const eventsNamed = (events, name) => events.filter((e) => e.fields.event === name || e.msg === name);

/** Sum of message_ledger counts (rows of one trigger). */
const ledgerSum = (rows) => (Array.isArray(rows) ? rows.reduce((n, r) => n + (Number(r.count) || 0), 0) : null);

/** The child ids a hub token carries: its payload is base64url(JSON {k:'h', ids}) before the "." (web-quiz-token sign). */
function hubIds(token) {
  try {
    const p = JSON.parse(Buffer.from(String(token).split('.')[0], 'base64url').toString('utf8'));
    return p && p.k === 'h' && Array.isArray(p.ids) ? p.ids.map(String) : null;
  } catch (_) { return null; }
}

/** A binding row erased the way the table promises: no phone, a fingerprint kept, revoked by `by`. */
const erasedBy = (row, by) => Boolean(row && row.phone_norm === null && row.phone_tomb && row.revoked_at && row.revoked_by === by);

/** Does any text of these replies say a recording/voice was deleted (the STOP reply must never say so)? */
const SAYS_DELETED = /record|deleted|erase|voice|آواز|ریکارڈ|مٹا|حذف|ڈیلیٹ/i;

// The binder's lines in either language (ux-strings jugnuBind*): a new family phone's user row is Urdu by default, so
// the saved line comes in Urdu unless the family wrote the page's English prefill.
const LINE = {
  saved: /place is saved on this phone|کی جگہ اس فون پر محفوظ ہو گئی/,
  openBtn: /^(Open my page|میرا صفحہ کھولیں)$/,
  teacher: /a teacher's number on Jugnu|جگنو پر ایک ٹیچر کا ہے/,
  full: /already keeps four children's places|پہلے ہی چار بچوں کی جگہ محفوظ ہے/,
  stopped: /removed this phone number from the children's names|یہ فون نمبر بچوں کے ناموں سے ہٹا دیا/,
  nothing: /Nothing was saved for this phone|اس فون کے لیے کچھ محفوظ نہیں تھا/,
};

exports.OWNED = OWNED;
exports.NAMES = NAMES;
exports.jugnuCode = jugnuCode;
exports.familyPhone = familyPhone;
exports.parseBotLog = parseBotLog;
exports.eventsNamed = eventsNamed;
exports.ledgerSum = ledgerSum;
exports.erasedBy = erasedBy;
exports.hubIds = hubIds;
exports.SAYS_DELETED = SAYS_DELETED;
exports.LINE = LINE;

// ── the drive ────────────────────────────────────────────────────────────────────────────────────────────────
exports.run = async (ctx) => {
  const { api, rec, want, sleep, t, canFlip, DBT, SC, restart, flipAll, brief, collect, GATE_SETTLE, LANE_BASE } = ctx;
  const mine = OWNED.filter((id) => want(id));
  if (!mine.length) return;
  const R = (id) => (verdict, ev, ms) => rec(id, NAMES[id], verdict, ev, ms);
  const blockAll = (why) => { for (const id of mine) R(id)('BLOCKED', { reason: why }, 0); };
  if (!canFlip()) return blockAll('GLOBAL_SWITCH: web_quiz_phone_bind and its parents are flipped only on the run\'s own local database (E2E_LOCAL_DB=1)');
  if (!SC || !SC.runDir()) return blockAll('no RUN_DIR: the bot is restarted with WQ_TOMB_SALT and an internal key by stack-control, which needs the mock stack');

  const { url, key } = DBT.dbCreds();
  const H = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
  const rest = async (method, pathQ, body, prefer) => {
    const r = await fetch(`${url}/rest/v1/${pathQ}`, { method, headers: { ...H, ...(prefer ? { Prefer: prefer } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const txt = await r.text();
    let j = null; try { j = txt ? JSON.parse(txt) : null; } catch (_) { j = txt; }
    if (!r.ok) throw new Error(`REST ${method} ${pathQ.split('?')[0]} ${r.status}: ${String(txt).slice(0, 160)}`);
    return j;
  };
  const get = (table, q) => rest('GET', `${table}?${q}`);
  const RUN_TAG = 'qa-bind-' + Date.now().toString(36);
  const INTERNAL = 'mock-lane-bind-' + Math.random().toString(36).slice(2, 10);
  const ENV = { STUDENT_MODE_ENABLED: 'true', WEB_QUIZ_BASE_URL: LANE_BASE, WEB_QUIZ_TOKEN_SECRET: 'mock-lane-bind-secret',
    WQ_TOMB_SALT: 'mock-lane-tomb-salt', WEB_QUIZ_KID_KEY: 'mock-lane-kid-key', INTERNAL_API_KEY: INTERNAL };
  const ports = SC.ports();
  const wq = async (method, p, body) => {
    const r = await fetch(`http://127.0.0.1:${ports.bot}/api/internal/wq${p}`, { method, headers: { 'Content-Type': 'application/json', 'x-api-key': INTERNAL }, body: body ? JSON.stringify(body) : undefined });
    let j = null; try { j = await r.json(); } catch (_) { j = null; }
    return { status: r.status, body: j };
  };
  const logPath = path.join(SC.runDir(), 'bot.log');
  const logAt = () => { try { return fs.statSync(logPath).size; } catch (_) { return 0; } };
  const logSince = (at) => { try { const b = fs.readFileSync(logPath); return parseBotLog(b.slice(at).toString('utf8')); } catch (_) { return []; } };

  // the driver's own row (the teacher)
  const driverPhone = String(process.env.E2E_DRIVER || '').replace(/\D/g, '');
  const me = ((await get('users', `phone_number=eq.${driverPhone}&select=id`).catch(() => [])) || [])[0] || {};

  const kids = [];
  const newKid = async (first, extra = {}) => {
    const [row] = await rest('POST', 'students', [{ student_name: `${first} Bindqa`, enrolled_by_user_id: me.id || null, self_reported_class: 'Grade 4',
      status: 'active', is_active: true, import_run_id: RUN_TAG, ...extra }], 'return=representation');
    kids.push(row.id); nameOf.set(String(row.id), row.student_name); return row;
  };
  const mint = async (kid, { ageMin = 1, ttlMin = 59, fixed = null } = {}) => {
    const now = Date.now(); const code = fixed || jugnuCode();
    await rest('POST', 'child_bind_codes', [{ code, canonical_id: kid.id, device_ref: RUN_TAG,
      minted_at: new Date(now - ageMin * 60e3).toISOString(), expires_at: new Date(now - ageMin * 60e3 + ttlMin * 60e3).toISOString() }], 'return=minimal');
    return code;
  };
  const codeRow = async (code) => ((await get('child_bind_codes', `code=eq.${code}&select=used_at,outcome`)) || [])[0] || null;
  const bindingsOf = async (kid) => (await get('child_phone_bindings', `canonical_id=eq.${kid.id}&select=*&order=bound_at.asc`)) || [];
  const activeOn = (rows, phone) => rows.filter((b) => b.revoked_at === null && b.phone_norm === phone);
  const ledger = async (trigger) => ledgerSum(await get('message_ledger', `trigger=eq.${trigger}&select=count`).catch(() => null));
  // one send from `phone`, every reply collected for `ms` after it; silence returns [] after a short wait (not 90 s)
  const say = async (phone, text, ms = 6000) => {
    const a = phone === driverPhone ? api : api.as(phone);
    await a.freshReset(); await a.sendWait(text, 9000);
    return collect(a, ms);
  };
  const txtOf = (seen) => seen.map((x) => String(x.txt || '')).join(' | ');
  const isHub = (x) => x.type === 'interactive.cta_url' && /\/h\//.test(String((x.cta && x.cta.url) || ''));
  const hubToken = (x) => (/\/h\/([^/?#]+)/.exec(String((x && x.cta && x.cta.url) || '')) || [])[1] || null;
  // the children a /h/<token> page opens for: the token's own payload (web-quiz-token signHub: {k:'h', ids}), named
  // from the students rows; the bot's hub route is asked too, so a token it would refuse is not counted as a page
  const nameOf = new Map();
  const hubKids = async (x) => {
    const tok = hubToken(x); if (!tok) return null;
    const ids = hubIds(tok);
    const r = await wq('GET', '/hub/' + encodeURIComponent(tok));
    return { status: r.status, n: ids ? ids.length : null, names: (ids || []).map((id) => nameOf.get(String(id)) || '?') };
  };

  const FLAGS_ON = [['quiz_one_door', false], ['quiz_first_door', false], ['web_quiz_guest_home', false], ['web_quiz_bind_way_back', false],
    ['web_quiz_events_v2', false], ['web_quiz_hub', true], ['web_quiz_identity_canon', true], ['web_quiz_phone_bind', true]];
  let restarted = null;
  try {
    restarted = await restart(ENV);
    const sw = await flipAll(FLAGS_ON, GATE_SETTLE);
    if (!(restarted && restarted.ok)) return blockAll('could not restart the bot with WQ_TOMB_SALT, a kid key and an internal key: ' + JSON.stringify(restarted).slice(0, 160));
    if (!sw.ok) return blockAll('could not set the web_quiz_* switches: ' + JSON.stringify(sw).slice(0, 160));
    if (!me.id) return blockAll('the driver teacher (' + driverPhone + ') has no users row on the run\'s database');

    // ── T701 — a family's JUGNU- message saves the child's place and gets one reply ─────────────────────────
    const F1 = familyPhone(); let K1 = null; let c1 = null;
    if (want('T701', 'T700', 'T703')) {
      const s = t();
      K1 = await newKid('Ayesha'); c1 = await mint(K1);
      const l0 = await ledger('bind_reply');
      const seen = await say(F1, c1);
      const l1 = await ledger('bind_reply');
      const rows = await bindingsOf(K1); const cr = await codeRow(c1);
      const again = await say(familyPhone(), c1, 4000);   // the spent code, from another phone
      const rows2 = await bindingsOf(K1);
      const q = await say(F1, '/quiz', 5000);
      const qHub = q.find(isHub); const qKids = qHub ? await hubKids(qHub) : null;
      const ev = {
        bound: activeOn(rows, F1).length === 1, rows: rows.length, code: cr, replies: brief(seen),
        one: seen.length === 1, namesChild: /Ayesha/.test(txtOf(seen)), savedLine: LINE.saved.test(txtOf(seen)), button: seen[0] && seen[0].btns, toHub: !!(seen[0] && isHub(seen[0])),
        ledger: { before: l0, after: l1 }, spentAgain: { replies: brief(again), rowsAfter: rows2.length },
        quizWithinTenMin: { replies: brief(q), hub: qKids },
      };
      const ok = ev.bound && cr && cr.used_at && cr.outcome === 'bound' && ev.one && ev.namesChild && ev.savedLine && (ev.button || []).some((b) => LINE.openBtn.test(b)) && ev.toHub
        && l0 !== null && l1 === l0 + 1 && rows2.length === rows.length && !again.length
        && !!qHub && qKids && qKids.status === 200 && qKids.names.some((n) => /Ayesha/.test(n));
      if (want('T701')) R('T701')(ok ? 'PASS' : 'FAIL', ev, t() - s);
    }

    // ── T702 — refused for a teacher's phone, a full phone, or a stale code ─────────────────────────────────
    if (want('T702')) {
      const s = t(); const ev = {};
      const KT = await newKid('Bilal'); const ct = await mint(KT);
      const tSeen = await say(driverPhone, ct);
      ev.teacher = { replies: brief(tSeen), one: tSeen.length === 1, line: LINE.teacher.test(txtOf(tSeen)), saved: (await bindingsOf(KT)).length, code: await codeRow(ct) };
      const F2 = familyPhone(); const four = [];
      for (const n of ['Hina', 'Imran', 'Javed', 'Kiran']) { const k = await newKid(n); four.push(await say(F2, await mint(k), 3000)); }
      const K5 = await newKid('Laila'); const c5 = await mint(K5);
      const fSeen = await say(F2, c5);
      ev.fullPhone = { firstFour: four.map((x) => x.length), replies: brief(fSeen), one: fSeen.length === 1, line: LINE.full.test(txtOf(fSeen)), saved: (await bindingsOf(K5)).length, code: await codeRow(c5) };
      const F3 = familyPhone(); const silent = {};
      silent.unknown = await say(F3, 'JUGNU-ZZZZ' + ALPHABET[Math.floor(Math.random() * 8)], 4000);
      const KU = await newKid('Maryam'); const cu = await mint(KU); await say(familyPhone(), cu, 3000);   // spent by another family
      silent.used = await say(F3, cu, 4000);
      const KO = await newKid('Nadia'); const co = await mint(KO, { ageMin: 120, ttlMin: 60 });           // minted two hours ago
      silent.old = await say(F3, co, 4000);
      const KG = await newKid('Omar'); const cg = await mint(KG);
      await rest('PATCH', `students?id=eq.${KG.id}`, { is_active: false }, 'return=minimal');           // no longer on record
      silent.gone = await say(F3, cg, 4000);
      const K3 = await newKid('Parveen');
      for (let i = 0; i < 3; i++) await say(familyPhone(), await mint(K3), 3000);                         // on three phones
      const c3 = await mint(K3);
      silent.threePhones = await say(F3, c3, 4000);
      const onF3 = [];
      for (const k of [KU, KO, KG, K3]) onF3.push(...(await bindingsOf(k)).filter((b) => b.phone_norm === F3));
      ev.stale = Object.fromEntries(Object.entries(silent).map(([k, v]) => [k, v.length]));
      ev.stale.savedOnF3 = onF3.length;
      ev.stale.outcomes = { old: (await codeRow(co) || {}).outcome, gone: (await codeRow(cg) || {}).outcome, threePhones: (await codeRow(c3) || {}).outcome };
      const ok = ev.teacher.one && ev.teacher.line && ev.teacher.saved === 0
        && ev.fullPhone.firstFour.every((n) => n === 1) && ev.fullPhone.one && ev.fullPhone.line && ev.fullPhone.saved === 0
        && Object.values(silent).every((v) => v.length === 0) && onF3.length === 0;
      R('T702')(ok ? 'PASS' : 'FAIL', ev, t() - s);
    }

    // ── T703 — STOP erases every place on the phone and gets one reply ──────────────────────────────────────
    if (want('T703', 'T700') && K1) {
      const s = t(); const ev = {};
      const K1b = await newKid('Qasim'); await say(F1, await mint(K1b), 3000);   // a second child on the same phone
      const before = [...activeOn(await bindingsOf(K1), F1), ...activeOn(await bindingsOf(K1b), F1)].length;
      const stop = await say(F1, 'stop');
      const after = [...(await bindingsOf(K1)), ...(await bindingsOf(K1b))];
      ev.stop = { before, replies: brief(stop), one: stop.length === 1, done: LINE.stopped.test(txtOf(stop)), erased: after.filter((b) => erasedBy(b, 'stop')).length, active: after.filter((b) => b.revoked_at === null).length };
      ev.nothing = {};
      for (const w of ['stop', 'بند', 'سٹاپ', 'اسٹاپ']) { const r = await say(F1, w, 4000); ev.nothing[w] = { n: r.length, line: LINE.nothing.test(txtOf(r)) }; }
      const tStop = await say(driverPhone, 'stop', 5000);
      ev.teacherStop = { replies: brief(tStop), binderLine: LINE.nothing.test(txtOf(tStop)) || LINE.stopped.test(txtOf(tStop)) };
      const notWhole = await say(familyPhone(), 'please stop now', 5000);
      ev.notWholeMessage = { binderLine: LINE.nothing.test(txtOf(notWhole)) || LINE.stopped.test(txtOf(notWhole)) };
      // a child mid-quiz on a phone that holds a saved place: "stop" ends the quiz, the place stays
      ev.midQuiz = await midQuizStop(ctx, { say, mint, newKid, bindingsOf, activeOn, familyPhone, rest, me, txtOf, brief });
      const ok = before === 2 && ev.stop.one && ev.stop.done && ev.stop.erased === 2 && ev.stop.active === 0
        && Object.values(ev.nothing).every((x) => x.n === 1 && x.line)
        && tStop.length > 0 && !ev.teacherStop.binderLine && !ev.notWholeMessage.binderLine
        && ev.midQuiz.ok;
      if (want('T703')) R('T703')(ev.midQuiz.harness ? 'BLOCKED' : (ok ? 'PASS' : 'FAIL'), ev.midQuiz.harness ? { reason: 'the mid-quiz leg could not be set up: ' + ev.midQuiz.harness, ...ev } : ev, t() - s);
    }

    // ── T706 — the STOP reply says only that the phone was removed (English and Urdu) ───────────────────────
    if (want('T706')) {
      const s = t(); const ev = {};
      const Fe = familyPhone(); await say(Fe, await mint(await newKid('Rabia')), 3000);
      const pe = await api.as(Fe).setUser({ preferred_language: 'en' });   // a new phone's row is Urdu by default
      const en = await say(Fe, 'stop');
      const Fu = familyPhone(); await say(Fu, await mint(await newKid('Sana')), 3000);
      const fu = api.as(Fu); const pu = await fu.setUser({ preferred_language: 'ur' });
      const ur = await say(Fu, 'stop');
      ev.en = { setLanguage: pe && pe.ok !== false, replies: brief(en), one: en.length === 1, removed: /removed this phone number from the children's names/.test(txtOf(en)), saysDeleted: SAYS_DELETED.test(txtOf(en).replace(/removed this phone number/, '')) };
      ev.ur = { setLanguage: pu && pu.ok !== false, replies: brief(ur), one: ur.length === 1, removed: /فون نمبر بچوں کے ناموں سے ہٹا دیا/.test(txtOf(ur)), saysDeleted: SAYS_DELETED.test(txtOf(ur)) };
      const ok = ev.en.one && ev.en.removed && !ev.en.saysDeleted && ev.ur.one && ev.ur.removed && !ev.ur.saysDeleted;
      R('T706')(ok ? 'PASS' : 'FAIL', ev, t() - s);
    }

    // ── T704 — /quiz opens the same children the door counts (four at most, the dropped one logged) ─────────
    let F4 = null; let K4 = null;
    if (want('T704')) {
      const s = t(); const ev = {};
      F4 = familyPhone(); K4 = await newKid('Tariq');
      await say(F4, await mint(K4), 3000);
      for (const n of ['Uzma', 'Waqar', 'Yasir', 'Zara']) await newKid(n, { phone: F4 });   // four children who joined by chat on this phone
      const at = logAt();
      const q = await say(F4, '/quiz', 5000);
      const dropped = eventsNamed(logSince(at), 'web_quiz.token_ids_dropped');
      const hub = q.find(isHub); const hk = hub ? await hubKids(hub) : null;
      ev.on = { replies: brief(q), one: q.length === 1, hub: hk, dropped: dropped.map((e) => e.fields) };
      // recorded after the switch-off leg at the end of the block (that flip settles 30 s, so it runs once, last)
      ctx._t704 = { s, ev, ok: q.length === 1 && !!hub && hk && hk.status === 200 && hk.n === 4 && hk.names.some((n) => /Tariq/.test(n))
        && dropped.length === 1 && Number(dropped[0].fields.n) === 1 };
    }

    // ── T705 — at most 8 service replies a Pakistan day on one phone ────────────────────────────────────────
    if (want('T705')) {
      const s = t(); const ev = {};
      const F5 = familyPhone();
      const first = await say(F5, await mint(await newKid('Abida')), 3000);              // counted reply 1 (bind)
      await say(F5, 'stop', 3000);                                                         // erases: answered uncapped
      const counted = [first.length];
      for (let i = 0; i < 7; i++) counted.push((await say(F5, 'stop', 3000)).length);   // "nothing saved": counted replies 2..8
      const KC = await newKid('Bushra'); const cc = await mint(KC);
      const at = logAt();
      const capped = await say(F5, cc, 5000);                                              // the 9th: the binder works, no reply
      const capEv = eventsNamed(logSince(at), 'web_quiz.reply_capped');
      const boundAtCap = activeOn(await bindingsOf(KC), F5).length;
      const at2 = logAt();
      const cappedStop = await say(F5, 'stop', 5000);
      const capEv2 = eventsNamed(logSince(at2), 'web_quiz.reply_capped');
      // the bind just made is then erased by that STOP (an erase is a privacy action: answered even at the cap)
      ev.replies = counted; ev.ninth = { replies: brief(capped), bound: boundAtCap, code: await codeRow(cc), capped: capEv.map((e) => e.fields) };
      ev.stopAtCap = { replies: brief(cappedStop), capped: capEv2.map((e) => e.fields) };
      const noPhone = [...capEv, ...capEv2].every((e) => !JSON.stringify(e.fields).includes(F5.slice(-7)));
      const ok = counted.every((n) => n === 1) && capped.length === 0 && boundAtCap === 1 && capEv.length >= 1 && noPhone;
      ev.uncountable = 'not forced: the cap falls back to a process-local counter only when the run\'s own Redis is down, and the lane has no lever to take Redis away from the bot alone';
      R('T705')(!ok ? 'FAIL' : 'BLOCKED', ok ? { reason: 'the capped half is checked and right (8 counted replies, the 9th bound with no reply, reply_capped logged without the phone); "when the number of replies allowed today cannot be counted, the reply is still sent" needs Redis gone from under the bot alone, which the lane cannot do. Unit: message-ledger cap tests', ...ev } : ev, t() - s);
    }

    // ── T707 — JUGNU- or STOP from an unknown phone keeps the phone key off the decision log ────────────────
    if (want('T707')) {
      const s = t(); const ev = {};
      const decided = (evs) => eventsNamed(evs, 'student_ingress.decided').map((e) => e.fields);
      const Fu = familyPhone();
      let at = logAt(); await say(Fu, 'JUGNU-ZZZZ2', 3000); ev.code = decided(logSince(at));
      const Fs = familyPhone();
      at = logAt(); await say(Fs, 'stop', 3000); ev.stop = decided(logSince(at));
      // the same phone's /quiz, decided afresh (its cached verdict dropped, as its TTL would)
      await SC.redis(['DEL', `student_ingress:${Fs}`]);
      at = logAt(); await say(Fs, '/quiz', 3000); ev.quiz = decided(logSince(at));
      const ok = ev.code.length === 1 && !('ukey' in ev.code[0]) && ev.stop.length === 1 && !('ukey' in ev.stop[0])
        && ev.quiz.length === 1 && typeof ev.quiz[0].ukey === 'string' && ev.quiz[0].ukey.length === 16;
      R('T707')(ok ? 'PASS' : 'FAIL', ev, t() - s);
    }

    // ── T700 — undone on the page, stopped, or expired: the phone erased, only a fingerprint kept ───────────
    if (want('T700')) {
      const s = t(); const ev = {};
      // (a) the page's Undo
      const Fp = familyPhone(); const KP = await newKid('Danish'); const cp = await mint(KP);
      await say(Fp, cp, 3000);
      const undo = await wq('POST', '/bind/undo', { code: cp });
      const pRows = await bindingsOf(KP);
      ev.undo = { status: undo.status, body: undo.body, erased: pRows.filter((b) => erasedBy(b, 'page_undo')).length, rows: pRows.length };
      // a re-bind on the same phone is recognised as one
      await say(Fp, await mint(KP), 3000);
      const re = (await bindingsOf(KP)).filter((b) => b.revoked_at === null);
      ev.rebind = { active: re.length, rebindOf: re[0] && re[0].rebind_of, priorId: (pRows[0] || {}).id };
      // (b) stopped: T703's STOP on F1 (K1)
      const k1 = K1 ? await bindingsOf(K1) : [];
      ev.stopped = { erased: k1.filter((b) => erasedBy(b, 'stop')).length };
      // (c) expired: the daily job with its clock past the binding's expiry
      const Fx = familyPhone(); const KX = await newKid('Ehsan'); await say(Fx, await mint(KX), 3000);
      const live = (await bindingsOf(KX)).find((b) => b.revoked_at === null);
      const sweep = live ? await SC.sweep('bind-expiry', { E2E_SWEEP_NOW: new Date(Date.parse(live.expires_at) + 1000).toISOString() }) : { ok: false, err: 'no binding to expire' };
      const xRows = await bindingsOf(KX);
      ev.expired = { sweep: sweep && (sweep.result || sweep.err || sweep.out), erased: xRows.filter((b) => erasedBy(b, 'expiry')).length };
      // a JUGNU- code only as the message's last word, never a quiz share code
      // a fixed code: "<code> please" is not the binder's, so it reaches the chat model, whose cassette keys on the text
      const Fw = familyPhone(); const KW = await newKid('Farah'); const cw = await mint(KW, { fixed: 'JUGNU-QAWRD' });
      const mid = await say(Fw, `${cw} please`, 4000);
      ev.notLastWord = { saved: (await bindingsOf(KW)).length, code: await codeRow(cw), replies: brief(mid) };
      const last = await say(Fw, `my code is ${cw}`, 4000);
      // taken by the binder, never by the quiz door: the one reply is the saved line, no quiz greeting or join
      ev.lastWord = { saved: activeOn(await bindingsOf(KW), Fw).length, replies: brief(last), one: last.length === 1,
        savedLine: LINE.saved.test(txtOf(last)), quizJoin: /quiz|Start|شروع/i.test(txtOf(last).replace(/\/quiz/g, '')) };
      // (d) no fingerprint salt: nothing is written at all
      const r2 = await restart({ ...ENV, WQ_TOMB_SALT: '' });
      const Fn = familyPhone(); const KN = await newKid('Ghazala'); const cn = await mint(KN, { fixed: 'JUGNU-QANSL' });
      const ns = await say(Fn, cn, 4000);
      ev.noSalt = { restarted: !!(r2 && r2.ok), saved: (await bindingsOf(KN)).length, code: await codeRow(cn), replies: brief(ns) };
      await restart(ENV);
      const ok = undo.status === 200 && ev.undo.erased === 1 && ev.rebind.active === 1 && ev.rebind.rebindOf && ev.rebind.rebindOf === ev.rebind.priorId
        && (!want('T703') || ev.stopped.erased >= 1) && sweep && sweep.ok !== false && ev.expired.erased === 1
        && ev.notLastWord.saved === 0 && !(ev.notLastWord.code || {}).used_at && ev.lastWord.saved === 1 && ev.lastWord.one && ev.lastWord.savedLine && !ev.lastWord.quizJoin
        && ev.noSalt.restarted && ev.noSalt.saved === 0 && !(ev.noSalt.code || {}).used_at && !LINE.saved.test(txtOf(ns));
      R('T700')(ok ? 'PASS' : 'FAIL', ev, t() - s);
    }

    // ── T757 — a saved place ends on the 31 March that closes its school year ───────────────────────────────
    if (want('T757')) {
      const s = t(); const ev = {};
      const Fy = familyPhone(); const KY = await newKid('Hamza'); await say(Fy, await mint(KY), 3000);
      const live = (await bindingsOf(KY)).find((b) => b.revoked_at === null) || {};
      const exp = Date.parse(live.expires_at);
      ev.expiresAt = live.expires_at; ev.isMarch31PKT = Number.isFinite(exp) && /-03-31T18:59:59\.000Z$/.test(new Date(exp).toISOString());
      const before = await SC.sweep('bind-expiry', { E2E_SWEEP_NOW: new Date(exp - 1000).toISOString() });
      const stillRows = activeOn(await bindingsOf(KY), Fy).length;
      const q1 = await say(Fy, '/quiz', 4000);
      ev.oneSecondBefore = { sweep: before && before.result, active: stillRows, quiz: brief(q1) };
      // an old erased row (> 13 months) to be deleted for good
      const KD = await newKid('Iqra');
      const [old] = await rest('POST', 'child_phone_bindings', [{ canonical_id: KD.id, phone_norm: null, phone_tomb: 'qa-old-tomb-' + RUN_TAG, via: 'save',
        confirmed_at: new Date(exp - 500 * 864e5).toISOString(), expires_at: new Date(exp - 430 * 864e5).toISOString(),
        revoked_at: new Date(exp - 420 * 864e5).toISOString(), revoked_by: 'stop' }], 'return=representation');
      const after = await SC.sweep('bind-expiry', { E2E_SWEEP_NOW: new Date(exp + 1000).toISOString() });
      const yRows = await bindingsOf(KY);
      const cache = await SC.redis(['EXISTS', `student_ingress:${Fy}`]);
      const at = logAt(); const q2 = await say(Fy, '/quiz', 4000);
      const fresh = eventsNamed(logSince(at), 'student_ingress.decided').map((e) => e.fields);
      ev.afterExpiry = { sweep: after && after.result, erased: yRows.filter((b) => erasedBy(b, 'expiry')).length, verdictCached: cache && cache.out, quiz: brief(q2), decidedAfresh: fresh };
      ev.oldDeleted = ((await get('child_phone_bindings', `id=eq.${old.id}&select=id`)) || []).length === 0;
      const checked = ev.isMarch31PKT && stillRows === 1 && q1.some(isHub) && ev.afterExpiry.erased === 1 && String(cache && cache.out) === '0' && fresh.length === 1 && ev.oldDeleted;
      R('T757')(!checked ? 'FAIL' : 'BLOCKED', checked ? { reason: 'every Then step but the last is checked and right; "a stop finished as that child on that phone keeps the place until the next 31 March" is a renewal made when the child finishes a Challenge stop on the web page (web-quiz-bind-expiry renew), which the lane does not play. Unit: web-quiz-bind-expiry tests', ...ev } : ev, t() - s);
    }

    // ── T704's switch-off leg: with web_quiz_phone_bind off the /quiz reply is today's ──────────────────────
    if (want('T704') && ctx._t704) {
      const { s, ev } = ctx._t704;
      await flipAll([['web_quiz_phone_bind', false]], GATE_SETTLE);
      await SC.redis(['DEL', `student_ingress:${F4}`]);
      const at = logAt();
      const q = await say(F4, '/quiz', 5000);
      const hub = q.find(isHub); const hk = hub ? await hubKids(hub) : null;
      ev.off = { replies: brief(q), hub: hk, dropped: eventsNamed(logSince(at), 'web_quiz.token_ids_dropped').length };
      // off: the door's own set is the chat children only (StudentIdentity.findByPhone) — the bound child is not on it
      const offOk = q.length === 1 && !!hub && hk && hk.status === 200 && hk.n === 4 && !hk.names.some((n) => /Tariq/.test(n)) && ev.off.dropped === 0;
      R('T704')(ctx._t704.ok && offOk ? 'PASS' : 'FAIL', ev, t() - s);
      ctx._t704 = null;
    }
  } catch (e) {
    for (const id of mine) R(id)('BLOCKED', { reason: 'the family-phone block threw: ' + String((e && e.message) || e).slice(0, 220) }, 0);
  } finally {
    try {
      if (kids.length) {
        const ids = kids.join(',');
        await rest('DELETE', `child_phone_bindings?canonical_id=in.(${ids})`, null, 'return=minimal').catch(() => {});
        await rest('DELETE', `child_bind_codes?canonical_id=in.(${ids})`, null, 'return=minimal').catch(() => {});
        await rest('DELETE', `students?import_run_id=eq.${RUN_TAG}`, null, 'return=minimal').catch(() => {});
      }
    } catch (_) { /* the run's own database is thrown away with the run */ }
    await api.restoreAppSettings({ settleMs: 0 });
    if (restarted && restarted.ok) await restart({});
  }
};

/**
 * A child mid-quiz on a phone that holds a saved place sends "stop": the quiz's own stop runs, nothing saved is erased.
 * The quiz is a seeded class quiz (seed-class-quiz) joined from its QUIZ-<code> link on that phone.
 * → { ok, harness?, ... }
 */
async function midQuizStop(ctx, h) {
  const { api, dbJson, sleep } = ctx;
  const { say, mint, newKid, bindingsOf, activeOn, familyPhone: fp, txtOf, brief } = h;
  if (typeof dbJson !== 'function') return { harness: 'no seed tool (dbJson)' };
  const q = dbJson('seed-class-quiz', ['--language', 'en']);
  if (!q || !q.code) return { harness: 'seed-class-quiz wrote no share code: ' + JSON.stringify(q).slice(0, 120) };
  const C = fp(); const kid = api.as(C);
  const KM = await newKid('Junaid');
  await say(C, await mint(KM), 3000);
  // join: greeting → Start (the WHO Flow: name + class) or a chat name prompt → question 1
  await kid.resetFlow(); await kid.freshReset();
  const g = await kid.sendWait('QUIZ-' + q.code, 20000);
  const isQ = (x) => !!((x.list && (x.list.rows || []).length) || (x.btns || []).some((b) => /^[A-D]$|Choose answer/.test(b)));
  if ((g.btns || []).some((b) => /^Start$/.test(b))) {
    const op = await kid.openFlow('^Start$');
    if (op.ok) {
      await kid.flowType('Junaid', { field: 'student_name' }); await kid.flowType('Grade 3', { field: 'student_class' });
      const pr = await kid.flowProbe(); const f = (pr.items || []).find((i) => i.kind === 'footer');
      if (f) await kid.flowClick(String(f.text), { settleMs: 3000, exact: true });
      kid.closeFlow();
    }
  } else if (/name/i.test(g.txt || '')) { await kid.sendWait('Junaid', 20000); await kid.sendWait('Grade 3', 20000); }
  else if ((g.btns || []).length && !isQ(g)) { try { await kid.tapAndWait(g.btns[0], 20000); } catch (_) { /* the question may already be on screen */ } }
  let q1 = null;
  for (let i = 0; i < 20 && !q1; i++) { for (const x of await kid.fresh()) if (isQ(x)) q1 = x; if (!q1) await sleep(1500); }
  if (!q1) return { harness: 'the child never reached question 1', greeting: String(g.txt || '').slice(0, 120), btns: g.btns };
  const stop = await say(C, 'stop', 6000);
  const still = activeOn(await bindingsOf(KM), C).length;
  const binder = LINE.stopped.test(txtOf(stop)) || LINE.nothing.test(txtOf(stop));
  return { ok: still === 1 && stop.length > 0 && !binder, keptPlace: still, quizStopReply: brief(stop), binderAnswered: binder };
}
exports.midQuizStop = midQuizStop;
