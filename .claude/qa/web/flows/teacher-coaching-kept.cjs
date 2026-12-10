// teacher-coaching-kept — teacher-coaching NYU04 (bd-o15qnr.55, queue #363): a teacher's Digital Coaching take recorded on a
// coach's phone is kept as a Digital Coaching recording (its row's link is { kind: 'dc', attemptId }), so the coach's Observe
// never lists it as one of hers ("Recording, no teacher"). portal/src/portal/teacher/coaching/NewObservation.tsx startRecording
// (beat { kind: 'dc' }), lib/recordingSession.ts (the row's `link`), coach/observe/keptRecording.ts listKeptItems (skips dc).
//
// ONE browser = one phone: the demo teacher records on it (teacher app v2), stops before sending, and is signed out; the demo
// coach then signs in on the same phone (coach app v2 with the full app, where Observe lives). The recording is real
// MediaRecorder output kept by the portal's own recorder; only the microphone is a stand-in (headless Chromium has none): an
// init script gives getUserMedia a tone from an AudioContext, so the product's recorder, store and link code all run.
'use strict';
const STORE = require('./portal-phone-store.cjs');
const { MODES, expect, asRole, watch, visit, setFlags } = require('../lib.cjs');

const FULL = { portal_coach_school_card: true, portal_coach_full_app: true, portal_coach_flow_v2: true };
const LINK = '/portal/teacher/coaching/new?grade=2&subjectName=Numeracy';

/** The phone's microphone stand-in: a 440 Hz tone as the stream getUserMedia returns (device boundary only). */
function fakeMic() {
  const md = navigator.mediaDevices || {};
  const make = async (c) => {
    if (!c || !c.audio) throw new DOMException('no video device', 'NotFoundError');
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ac.createOscillator(); osc.frequency.value = 440;
    const dst = ac.createMediaStreamDestination();
    osc.connect(dst); osc.start();
    return dst.stream;
  };
  try { Object.defineProperty(navigator, 'mediaDevices', { value: Object.assign(md, { getUserMedia: make }), configurable: true }); } catch (_) { md.getUserMedia = make; }
}

/** The phone's kept recordings (the portal's IndexedDB store), with their links. */
const keptRows = (page) => page.evaluate((st) => new Promise((res) => {
  const r = indexedDB.open(st.DB, st.VERSION);
  r.onupgradeneeded = () => { r.result.createObjectStore(st.RECORDINGS, { keyPath: 'id' }); r.result.createObjectStore(st.CHUNKS, { keyPath: ['id', 'seq'] }); };
  r.onsuccess = () => {
    const tx = r.result.transaction(st.RECORDINGS, 'readonly');
    const g = tx.objectStore(st.RECORDINGS).getAll();
    g.onsuccess = () => { res(g.result.map((x) => ({ id: x.id, finished: x.finished, elapsedMs: x.elapsedMs, link: x.link || null }))); r.result.close(); };
    g.onerror = () => res([]);
  };
  r.onerror = () => res([]);
}), STORE);

const nyu04 = { id: 'NYU04', title: "Coach phone: a teacher's Digital Coaching take is kept as a Digital Coaching recording, not as one with no teacher", run: async (page, ctx) => {
  try {
    await page.addInitScript(fakeMic);
    // the teacher's take, on this phone
    await asRole(page, ctx, 'teacher', 'teacherV2');
    const w = watch(page);
    await visit(page, ctx, LINK, { settle: '/portal/teacher/coaching/new', heading: /^Start DC observation$/ });
    await page.getByRole('button', { name: /^Recording$/ }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: /Record lesson/ }).first().click();
    await page.getByTestId('dc-record-clock').waitFor({ state: 'visible', timeout: 20000 }).catch(() => { throw new Error('the recorder did not start (no clock)'); });
    await page.waitForTimeout(4000);
    await page.getByRole('button', { name: /^Stop$/ }).first().click();
    await page.getByRole('button', { name: /Yes, finish/ }).first().click();
    let rows = [];
    for (let i = 0; i < 40; i++) { rows = await keptRows(page); if (rows.some((r) => r.finished)) break; await page.waitForTimeout(250); }
    const take = rows.find((r) => r.finished) || rows[0];
    expect(take, 'no recording kept on the phone after Stop');
    expect(take.link && take.link.kind === 'dc' && /^att-/.test(String(take.link.attemptId || '')),
      'the kept copy is not tied to a Digital Coaching attempt: ' + JSON.stringify(take.link));
    // not sent: she leaves without sending; the coach signs in on the same phone
    await page.context().clearCookies();
    await setFlags(ctx, { ...MODES.v2, ...FULL });
    await asRole(page, ctx, 'coach', null);
    await visit(page, ctx, '/portal/coach/observe');
    const needs = page.getByTestId('needs-you').first();
    await needs.waitFor({ state: 'visible', timeout: 20000 }).catch(() => { throw new Error('no Needs you on her Observe page (is the full coach app on?)'); });
    await page.waitForTimeout(1500); // the phone's rows are read once on arrival
    const body = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
    expect(!/Recording, no teacher/.test(body), 'her Observe page lists the teacher\'s take as "Recording, no teacher"');
    const still = (await keptRows(page)).find((r) => r.id === take.id);
    expect(still, 'the take is no longer on the phone, so "not listed" proves nothing');
    expect(!w.errors.length, 'uncaught page error — ' + w.errors[0]);
    expect(!w.fivexx.length, 'API returned ' + [...new Set(w.fivexx)].join(', '));
    return { kept: { id: take.id, elapsedMs: take.elapsedMs, link: { kind: take.link.kind, attempt: true } }, observe: 'no "Recording, no teacher"', stillOnPhone: true,
      mic: 'a tone from an AudioContext stands in for the microphone; the recorder and store are the portal\'s' };
  } finally {
    await setFlags(ctx, { ...MODES.teacherV2, ...Object.fromEntries(Object.keys(FULL).map((k) => [k, false])) });
  }
} };

module.exports = [nyu04];
module.exports.fakeMic = fakeMic;
