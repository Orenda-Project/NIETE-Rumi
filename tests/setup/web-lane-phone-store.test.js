'use strict';
/**
 * The web lane's phone-side helpers (bd-kbo9h0.31.30), pinned statically (no stack, so CI runs them):
 *   1. the store coach-portal NYU02 seeds and teacher-coaching NYU04 reads IS the portal's own recording store
 *      (portal/src/portal/lib/recordingStore.ts DB_NAME / VERSION / RECORDINGS / CHUNKS) — a renamed store must fail here,
 *      not seed a database the page never reads (NYU02 would then FAIL on an empty Needs you, NYU04 pass vacuously);
 *   2. the drivers name the scenarios the specs park (NYU01–03 coach-portal, NYU04 teacher-coaching);
 *   3. child-assess-engine CT171's in-app rule refuses a NEW element's play() with no tap, lets a tapped element play, and
 *      keeps it unlocked for later clips with no tap — the model of dashboard/tests/sa-r10-audio.service.test.js webview().
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');

describe('web lane: the phone (bd-kbo9h0.31.30)', () => {
  test('the drivers\' store is the portal\'s recording store', () => {
    const STORE = require('../../.claude/qa/web/flows/portal-phone-store.cjs');
    const src = fs.readFileSync(path.join(ROOT, 'portal/src/portal/lib/recordingStore.ts'), 'utf8');
    const c = (name) => { const m = new RegExp('const ' + name + '\\s*=\\s*([^;]+);').exec(src); return m && m[1].trim().replace(/^"|"$/g, ''); };
    expect(c('DB_NAME')).toBe(STORE.DB);
    expect(Number(c('VERSION'))).toBe(STORE.VERSION);
    expect(c('RECORDINGS')).toBe(STORE.RECORDINGS);
    expect(c('CHUNKS')).toBe(STORE.CHUNKS);
  });

  test('the drivers name NYU01–NYU03 (coach-portal) and NYU04 (teacher-coaching)', () => {
    const cp = require('../../.claude/qa/web/features/coach-portal.cjs').scenarios.map((s) => s.id);
    const tc = require('../../.claude/qa/web/features/teacher-coaching.cjs').scenarios.map((s) => s.id);
    expect(cp).toEqual(expect.arrayContaining(['NYU01', 'NYU02', 'NYU03']));
    expect(tc).toContain('NYU04');
    expect(typeof require('../../.claude/qa/web/flows/teacher-coaching-kept.cjs').fakeMic).toBe('function');
  });

  test('CT171\'s in-app rule: a new element plays only inside a tap, and stays unlocked', async () => {
    const { inAppRule } = require('../../.claude/qa/web/features/child-assess-engine/page-voice.cjs');
    const played = [];
    class HTMLMediaElement { constructor(src) { this.src = src; } play() { played.push(this.src); return Promise.resolve(); } }
    class DOMException extends Error { constructor(m, name) { super(m); this.name = name; } }
    const win = { HTMLMediaElement, DOMException, navigator: { userActivation: { isActive: false } }, location: { origin: 'http://x' }, performance: { now: () => 1 }, Promise };
    win.window = win;
    vm.runInNewContext(inAppRule(), win);
    const a = new HTMLMediaElement('/a.mp3'), b = new HTMLMediaElement('/b.mp3');
    await expect(a.play()).rejects.toMatchObject({ name: 'NotAllowedError' });     // new, no tap
    win.navigator.userActivation.isActive = true;
    await a.play();                                                                 // inside a tap: unlocked
    win.navigator.userActivation.isActive = false;
    await a.play();                                                                 // later, no tap: still plays
    await expect(b.play()).rejects.toMatchObject({ name: 'NotAllowedError' });     // another new element: refused
    expect(played).toEqual(['/a.mp3', '/a.mp3']);
    expect(win.__inApp.refused.map((r) => r.src)).toEqual(['/a.mp3', '/b.mp3']);
  });
});
