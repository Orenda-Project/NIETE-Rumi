// coach-needs-you — the hand-written coach-portal scenarios for bd-o15qnr.55 (queue #363): Needs you stops growing.
//   NYU01  a Feedback Form leaves Needs you, the pending count and the Home count 7 calendar days after its visit; History
//          keeps it (dashboard/services/coach-v2.service.js formPastDue, behind portal_coach_flow_v2 = "v7").
//   NYU02  a recording kept on this phone that belongs to no visit leaves Needs you and the Home count after 3 days and stays
//          under "On this phone" (portal/src/portal/coach/observe/unlinkedKeep.ts, keptRecording.ts, KeptRows.tsx).
//   NYU03  the old Observations pages (/portal/leader/observations, /portal/leader/observe/new) send a v2 coach to /portal/coach.
// The coach app these rules live in is the FULL one: Observe opens only with portal_coach_full_app, the stale rules only with
// portal_coach_flow_v2, and /portal/coach is a Home (not the Training Library) only with portal_coach_school_card. Each
// scenario switches those on for the run's demo coach, waits until /config says so, and puts them back OFF when it ends:
// the other coach-portal scenarios expect today's coach app. Joined to the generated coach-portal driver by
// .claude/qa/web/gen_page_features.py (EXTRA).
'use strict';
const STORE = require('./portal-phone-store.cjs');
const { DEMO, MODES, expect, asRole, watch, visit, setFlags } = require('../lib.cjs');

const FULL = { portal_coach_school_card: true, portal_coach_full_app: true, portal_coach_flow_v2: true };
const e164 = (p) => '92' + p.slice(1);
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";

/** /config (the switches the pages read) as the signed-in coach. */
const config = (page) => page.evaluate(() => fetch('/api/portal/config', { credentials: 'include' }).then((r) => r.json()).catch(() => null));
async function fullAppOn(page) {
  const deadline = Date.now() + 45000;
  let f = null;
  while (Date.now() < deadline) {
    const c = await config(page);
    f = c && c.features;
    if (f && f.schoolCard === true && f.coachFullApp === true && f.coachFlowV2 === true) return;
    await page.waitForTimeout(1000);
  }
  throw new Error('/config never turned the full coach app on (last: ' + JSON.stringify(f && { schoolCard: f.schoolCard, coachFullApp: f.coachFullApp, coachFlowV2: f.coachFlowV2 }) + ')');
}

/** Coach app v2 + the full app's switches, the demo coach signed in and /config agreeing. */
async function signedIn(page, ctx) {
  await setFlags(ctx, { ...MODES.coachV2, ...FULL });
  await asRole(page, ctx, 'coach', null);
  await fullAppOn(page);
}
const off = (ctx) => setFlags(ctx, Object.fromEntries(Object.keys(FULL).map((k) => [k, false])));

/** A JSON GET as the signed-in coach (the same reads the pages make). */
const getJson = (page, url) => page.evaluate((u) => fetch(u, { credentials: 'include' }).then((r) => r.json()), url);

function healthy(w, where) {
  expect(!w.errors.length, where + ': uncaught page error — ' + w.errors[0]);
  expect(!w.fivexx.length, where + ': API returned ' + [...new Set(w.fivexx)].join(', '));
}

/** Every observation link (its id) inside one section of the page. */
const idsIn = (page, testId) => page.getByTestId(testId).first().locator('a[href^="/portal/coach/observation/"]')
  .evaluateAll((as) => as.map((a) => a.getAttribute('href').split('/')[4]));

// ── NYU01 seed: two Feedback Forms (status awaiting_observer_review = step "draft") by the demo coach, 8 and 6 days ago ──
async function seedForms(ctx) {
  const coachId = (await ctx.sql('select id from users where phone_number = ' + q(e164(DEMO.coach)))).split('\n')[0];
  expect(coachId, 'the demo coach is not in the run database');
  // two different teachers of her patch (leader_schools → schools → users), so each row is its own teacher
  const teachers = (await ctx.sql('select u.id from leader_schools l join schools s on l.school_id = s.id or ' + q('niete:') + ' || s.emis = l.school_ext_id'
    + ' join users u on u.school_id = s.id and u.role = ' + q('teacher') + ' and u.deleted_at is null where l.leader_user_id = ' + q(coachId)
    + ' group by u.id order by u.id limit 2')).split('\n').filter(Boolean);
  expect(teachers.length === 2, 'the demo coach has fewer than two teachers in her patch: ' + teachers.length);
  const ins = (teacher, days) => ctx.sql('insert into coaching_sessions (user_id, observer_user_id, observation_type, status, debrief_status, created_at, updated_at) values ('
    + [teacher, coachId].map(q).join(', ') + ", 'leader_observation', 'awaiting_observer_review', 'pending', now() - interval '" + days + " days', now() - interval '" + days + " days') returning id");
  const old = (await ins(teachers[0], 8)).split('\n')[0];
  const fresh = (await ins(teachers[1], 6)).split('\n')[0];
  return { coachId, old, fresh };
}

// ── NYU02 seed: two recordings on this phone (the portal's own IndexedDB store) that name no visit, 4 days and 1 day old ──
// lib/recordingStore.ts: DB niete-lesson-recordings v1, stores recordings {id,…} and chunks [id, seq]. A row with no `link`
// and nothing in the coach's teacher list is unlinked (lib/recordingLink.ts); listKept needs at least one piece.
async function keepOnPhone(page, rows) {
  return page.evaluate(async ({ list, st }) => {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open(st.DB, st.VERSION);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains(st.RECORDINGS)) d.createObjectStore(st.RECORDINGS, { keyPath: 'id' });
        if (!d.objectStoreNames.contains(st.CHUNKS)) d.createObjectStore(st.CHUNKS, { keyPath: ['id', 'seq'] });
      };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    const tx = db.transaction([st.RECORDINGS, st.CHUNKS], 'readwrite');
    for (const it of list) {
      tx.objectStore(st.RECORDINGS).put({ id: it.id, mimeType: 'audio/webm', ext: '.webm', startedAt: it.startedAt, elapsedMs: 61000, finished: true });
      tx.objectStore(st.CHUNKS).put({ id: it.id, seq: 0, blob: new Blob([new Uint8Array(2048)], { type: 'audio/webm' }) });
    }
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    db.close();
    return list.length;
  }, { list: rows, st: STORE });
}

/** One kept row's upload state, from the portal's store: { uploaded: bool, key } or null when the row is gone. */
const uploadedOf = (page, id) => page.evaluate(({ rid, st }) => new Promise((res) => {
  const r = indexedDB.open(st.DB, st.VERSION);
  r.onsuccess = () => {
    const g = r.result.transaction(st.RECORDINGS, 'readonly').objectStore(st.RECORDINGS).get(rid);
    g.onsuccess = () => { const m = g.result; res(m ? { uploaded: !!(m.uploaded && m.uploaded.key), told: !!(m.uploaded && m.uploaded.told) } : null); r.result.close(); };
    g.onerror = () => res(null);
  };
  r.onerror = () => res(null);
}), { rid: id, st: STORE });

const scenarios = [
  { id: 'NYU01', title: 'Coach app v2: a Form left unfinished for more than 7 days after its visit leaves Needs you, the banner and the Home count; History keeps it', run: async (page, ctx) => {
    try {
      await signedIn(page, ctx);
      // what already waits on her in the demo data, before the two Forms (counts only; ids below say which rows)
      const base = { home: (await getJson(page, '/api/portal/coach/home')).home.counts.waiting, pending: (await getJson(page, '/api/portal/coach/pending')).waiting };
      const f = await seedForms(ctx);
      const w = watch(page);

      // Home: the Observe tile's "N waiting" (GET /coach/home counts.waiting) and the pending count (GET /coach/pending, the banner's read)
      const homeResp = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/portal/coach/home', { timeout: 30000 });
      await visit(page, ctx, '/portal/coach');
      const home = (await (await homeResp).json()).home.counts.waiting;
      const tile = page.getByTestId('feature-tiles').locator('a[href="/portal/coach/observe"]');
      await tile.waitFor({ state: 'visible', timeout: 20000 }).catch(() => { throw new Error('no Observe tile on Home'); });
      const tileText = (await tile.innerText()).replace(/\s+/g, ' ');
      const pending = await getJson(page, '/api/portal/coach/pending');
      expect(home === base.home + 1, 'the Home count did not grow by exactly the one Form in its 7 days: ' + base.home + ' → ' + home);
      expect(new RegExp('\\b' + home + ' waiting').test(tileText), 'the Observe tile does not show "' + home + ' waiting": ' + tileText);
      expect(pending.waiting === base.pending + 1 && pending.ids.includes(f.fresh) && !pending.ids.includes(f.old),
        'the pending (banner) count is not the 6-day Form only: ' + JSON.stringify({ base: base.pending, now: pending.waiting, fresh: pending.ids.includes(f.fresh), old: pending.ids.includes(f.old) }));
      const banner = await page.getByTestId('pending-banner').count();

      // Observe: Needs you lists the 6-day Form, not the 8-day one
      await visit(page, ctx, '/portal/coach/observe');
      await page.getByTestId('needs-you').first().waitFor({ state: 'visible', timeout: 20000 });
      const seeAll = page.getByTestId('needs-you').getByRole('button', { name: /See all/ });
      if (await seeAll.count()) await seeAll.first().click();
      let needs = [];
      for (let i = 0; i < 40 && !needs.includes(f.fresh); i++) { needs = await idsIn(page, 'needs-you'); if (!needs.includes(f.fresh)) await page.waitForTimeout(250); }
      expect(needs.includes(f.fresh), 'Needs you does not list the Form from 6 days ago: ' + JSON.stringify(needs));
      expect(!needs.includes(f.old), 'Needs you still lists the Form from 8 days ago');

      // History: both Forms
      await visit(page, ctx, '/portal/coach/reports');
      let hist = [];
      for (let i = 0; i < 40 && !(hist.includes(f.fresh) && hist.includes(f.old)); i++) {
        hist = await page.locator('a[href^="/portal/coach/observation/"]').evaluateAll((as) => as.map((a) => a.getAttribute('href').split('/')[4]));
        if (!(hist.includes(f.fresh) && hist.includes(f.old))) await page.waitForTimeout(250);
      }
      expect(hist.includes(f.fresh) && hist.includes(f.old), 'History does not list both Forms: ' + JSON.stringify({ fresh: hist.includes(f.fresh), old: hist.includes(f.old) }));
      healthy(w, 'Home, Observe and History');
      return { forms: { old8d: f.old, fresh6d: f.fresh }, home: { before: base.home, after: home, tile: tileText }, pending: { before: base.pending, after: pending.waiting },
        bannerDrawn: banner, bannerNote: 'with the visit flow switch on the bar is not drawn (ui.tsx PendingBanner, bd-o15qnr.45); its count is GET /coach/pending, checked above',
        needsYou: needs.length, history: hist.length };
    } finally { await off(ctx); }
  } },

  { id: 'NYU02', title: 'Coach app v2: a recording with no teacher, 3 days old, leaves Needs you and Home but stays listed under On this phone', run: async (page, ctx) => {
    try {
      await signedIn(page, ctx);
      const day = 86400000;
      const now = Date.now();
      const old = { id: 'e2e-nyu02-old-' + now.toString(36), startedAt: new Date(now - 4 * day - 3600000).toISOString() };
      const fresh = { id: 'e2e-nyu02-new-' + now.toString(36), startedAt: new Date(now - 1 * day - 3600000).toISOString() };
      await keepOnPhone(page, [old, fresh]);
      const w = watch(page);

      // Observe: Needs you has the 1-day copy as "Recording, no teacher"; On this phone lists both
      await visit(page, ctx, '/portal/coach/observe');
      const needsSec = page.getByTestId('needs-you').first();
      await needsSec.waitFor({ state: 'visible', timeout: 20000 });
      let needsText = '';
      for (let i = 0; i < 40 && !/Recording, no teacher/.test(needsText); i++) { needsText = (await needsSec.innerText()).replace(/\s+/g, ' '); if (!/Recording, no teacher/.test(needsText)) await page.waitForTimeout(250); }
      const noTeacherRows = (needsText.match(/Recording, no teacher/g) || []).length;
      expect(noTeacherRows === 1, 'Needs you does not list exactly the one recent "Recording, no teacher" (found ' + noTeacherRows + '): ' + needsText.slice(0, 300));
      // the phone sends its no-visit copies up for the Rumi team a few seconds after a page opens (useKeepUnlinked, once per
      // load); the rows are read once on arrival, so wait for the store to say the older copy is saved, then open Observe again
      let up = null;
      for (let i = 0; i < 120 && !(up && up.uploaded); i++) { up = await uploadedOf(page, old.id); if (!(up && up.uploaded)) await page.waitForTimeout(500); }
      expect(up && up.uploaded, 'the older copy was never saved for the Rumi team (its row has no uploaded key after 60 s): ' + JSON.stringify(up));
      await visit(page, ctx, '/portal/coach/observe');
      // On this phone (KeptRows.tsx OnPhoneSection): opens in place; its line and each row's chip say where a copy stands
      const phoneSec = page.getByTestId('on-this-phone').first();
      await phoneSec.waitFor({ state: 'visible', timeout: 20000 }).catch(() => { throw new Error('no "On this phone" section on Observe'); });
      await phoneSec.getByRole('button').first().click();
      const list = page.getByTestId('on-this-phone-list').first();
      await list.waitFor({ state: 'visible', timeout: 10000 });
      let phoneText = '';
      for (let i = 0; i < 40; i++) { phoneText = (await list.innerText()).replace(/\s+/g, ' '); if (/Saved · leaves/.test(phoneText)) break; await page.waitForTimeout(500); }
      const listed = (phoneText.match(/Recording, no teacher/g) || []).length;
      const savedOld = /saved for the Rumi team/.test(phoneText) && /Saved · leaves/.test(phoneText);
      const phoneEvidence = { onPhone: phoneText.slice(0, 300), onPhoneRows: listed, olderSavedForRumiTeam: savedOld };
      expect(savedOld, '"On this phone" does not say the older one is saved for the Rumi team: ' + JSON.stringify(phoneEvidence));

      // Home: the Needs you count on Home (home-kept) counts the recent copy only
      await visit(page, ctx, '/portal/coach');
      const kept = page.getByTestId('home-kept').first();
      await kept.waitFor({ state: 'visible', timeout: 20000 }).catch(() => { throw new Error('no Needs you card on Home for the recent copy'); });
      const keptText = (await kept.innerText()).replace(/\s+/g, ' ');
      const keptRows = (keptText.match(/Recording, no teacher/g) || []).length;
      expect(keptRows === 1, 'the Home count includes the 4 days old copy (rows: ' + keptRows + '): ' + keptText.slice(0, 200));
      expect(listed === 2, '"On this phone" does not list both copies (rows: ' + listed + '); the section lists only copies 3+ days old (KeptRows.tsx OnPhoneSection, useOnPhoneItems): ' + JSON.stringify(phoneEvidence));
      healthy(w, 'Observe and Home');
      return { copies: { old4d: old.startedAt, new1d: fresh.startedAt }, needsYouNoTeacher: noTeacherRows, ...phoneEvidence, homeKeptRows: keptRows };
    } finally { await off(ctx); }
  } },

  { id: 'NYU03', title: 'Coach app v2: the old Observations pages send her to her own Observe, so no new recording is made without a visit', run: async (page, ctx) => {
    try {
      await signedIn(page, ctx);
      const w = watch(page);
      // every h1/h2 the page ever draws, so a flash of the old page is seen
      await page.addInitScript(() => {
        window.__heads = [];
        new MutationObserver(() => { for (const h of document.querySelectorAll('h1, h2')) { const t = h.innerText && h.innerText.trim(); if (t && !window.__heads.includes(t)) window.__heads.push(t); } })
          .observe(document, { subtree: true, childList: true, characterData: true });
      });
      const out = [];
      for (const p of ['/portal/leader/observations', '/portal/leader/observe/new']) {
        const seen = await visit(page, ctx, p, { settle: '/portal/coach' });
        const heads = await page.evaluate(() => window.__heads || []);
        const old = heads.filter((h) => /^(Observations|Send a lesson|Record)/i.test(h));
        expect(!old.length, p + ': the old page drew ' + JSON.stringify(old));
        out.push({ from: p, settled: seen.settled, headings: heads.slice(0, 6) });
      }
      healthy(w, 'the old Observations pages');
      return { pages: out, switches: 'coach app v2 + school card + full app + visit flow v2 (the app Observe lives in)' };
    } finally { await off(ctx); }
  } },
];

module.exports = scenarios;
