// page-offline — what the child's page asks the network for when it prepares a session for offline (bd-q8wt5e.41.2):
// CT288. Every request of the phone's browser (the page's and its service worker's: a Chromium service worker's
// requests are emitted on the browser context) is recorded in order.
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('./lib.cjs');
const P = require('./_probe412.cjs');

const INDEX = path.join(__dirname, '..', '..', '..', '..', '..', 'dashboard', 'sa', 'timings.index.json');

async function prepared(page, ctx, { noIndex = false } = {}) {
  return L.phone(page, ctx, { mic: 'speech', init: P.probeInit() }, async (ph) => {
    const reqs = [];
    ph.context.on('request', (r) => { const u = new URL(r.url()); if (u.origin === new URL(ctx.baseUrl).origin) reqs.push(u.pathname); });
    if (noIndex) await ph.context.route('**/sa/timings.index.json', (r) => r.abort('failed'));
    await ph.open({ block: 'rdf_auto' });
    // the preparation runs in the background: wait until the requests stop coming (3 s quiet), at most 90 s
    let n = -1;
    for (const end = Date.now() + 90000; Date.now() < end; await L.sleep(3000)) { if (reqs.length === n) break; n = reqs.length; }
    const first = { phase: (await ph.view()).phase, text: (await ph.text()).trim().slice(0, 200) };
    return { reqs: reqs.slice(), first, errors: ph.errors.slice() };
  });
}

function check(r) {
  const clip = (u) => /\/sa\/v\d\/(ur|en)\/[^/]+\.mp3$/.test(u);
  const iPrompt = r.reqs.indexOf('/sa/v5/prompt_timings.json');
  const iClip = r.reqs.findIndex(clip);
  const v4json = [...new Set(r.reqs.filter((u) => /^\/sa\/v4\/(ur|en)\/[^/]+\.json$/.test(u)))].sort();
  const v4mp3 = [...new Set(r.reqs.filter((u) => /^\/sa\/v4\/(ur|en)\/[^/]+\.mp3$/.test(u)))];
  return { iPrompt, iClip, v4json, v4mp3, clips: r.reqs.filter(clip).length };
}

const runs = {
  async CT288(page, ctx) {
    const index = JSON.parse(fs.readFileSync(INDEX, 'utf8'));
    const rows = { sa_rdf_w3_forms: true, sa_r28_letter_pick: true, sa_voice_v4: true };
    const until = (b) => JSON.stringify(b).includes('"sa/v4/') && JSON.stringify(b).includes('"sa/v5/') && (b.ui || {}).r28_letter_pick === true;
    const [withIdx, noIdx] = await P.withSwitches(ctx, rows, until, async () => [await prepared(page, ctx), await prepared(page, ctx, { noIndex: true })]);
    const a = check(withIdx), b = check(noIdx);
    // the picker's prompt timings: asked for, before any clip
    L.expect(a.iPrompt >= 0, 'sa/v5/prompt_timings.json was never asked for (' + a.clips + ' clips asked)');
    L.expect(a.iClip < 0 || a.iPrompt < a.iClip, 'a clip (' + withIdx.reqs[a.iClip] + ') was asked for before sa/v5/prompt_timings.json');
    // the v4 word timings: exactly the index's, beside the v4 clips the session asked for
    const want = a.v4mp3.filter((u) => { const m = /^\/sa\/v4\/(ur|en)\/([^/]+)\.mp3$/.exec(u); return (index[m[1]] || []).includes(m[2]); }).map((u) => u.replace(/\.mp3$/, '.json')).sort();
    L.expect(a.v4mp3.length, 'no v4 clip was asked for (the voice set is not v4)');
    L.expect(JSON.stringify(a.v4json) === JSON.stringify(want), 'v4 word timings asked: ' + a.v4json.length + ', the index lists ' + want.length + ' beside the clips asked; extra: ' + a.v4json.filter((u) => !want.includes(u)).slice(0, 5).join(' ') + ' missing: ' + want.filter((u) => !a.v4json.includes(u)).slice(0, 5).join(' '));
    // the index unreadable: no v4 timing file, the prompt timings still first
    L.expect(!b.v4json.length, 'with no index, ' + b.v4json.length + ' v4 word-timing file(s) were asked for: ' + b.v4json.slice(0, 5).join(' '));
    L.expect(b.iPrompt >= 0 && (b.iClip < 0 || b.iPrompt < b.iClip), 'with no index, prompt_timings.json was not asked before the clips (at ' + b.iPrompt + ', first clip at ' + b.iClip + ')');
    // the screen: the same first screen either way, no page error
    L.expect(withIdx.first.phase === noIdx.first.phase && withIdx.first.text === noIdx.first.text, 'the first screen differs with and without the index: ' + JSON.stringify([withIdx.first, noIdx.first]));
    L.expect(!withIdx.errors.length && !noIdx.errors.length, 'page errors: ' + withIdx.errors.concat(noIdx.errors).join(' | '));
    return { blocked: 'checked: on the child\'s page (RDF auto, sa_r28_letter_pick and the v4 voice on), sa/v5/prompt_timings.json was request #' + a.iPrompt + ', before the first clip (#' + a.iClip + ' of ' + a.clips + ' clip requests); the ' + a.v4json.length + ' v4 word-timing files asked for are exactly those dashboard/sa/timings.index.json lists beside the ' + a.v4mp3.length + ' v4 clips asked; with the index unreadable none was asked and prompt_timings.json still came first (#' + b.iPrompt + '); the first screen was the same both ways with no page error. Not driven: the coach\'s Get ready (the portal page preparing the same session) and "no score changes", because a score is made on the server from a finished session, which this check does not run to its end' };
  },

  // CT121: the coach's Get ready put the child's battery on the phone; the network goes after the first item
  async CT121(page, ctx) {
    const CE = require('./page-coach-end.cjs');
    const rows = { ...CE.COACH(), sa_rdf_w3_forms: true, sa_r8_offline_prep: true, sa_r8_offline_first: true, sa_r8_counts: false, sa_r28_letter_pick: false, sa_r28_ceiling: false };
    return P.withSwitches(ctx, rows, (b) => Array.isArray(b.rdf_auto) && !b.tasks.some((t) => t.r28 || 'base_n' in t), () =>
      L.phone(page, ctx, { mic: 'speech' }, async (ph) => {
        await CE.startRdfAuto(ph, ctx, rows, { getReady: true });
        const frame = () => ph.target;
        // the child's page logs Jugnu's clips, from the first item on
        await frame().evaluate(() => {
          const log = window.__off = { audio: [] };
          const p = HTMLMediaElement.prototype.play;
          HTMLMediaElement.prototype.play = function () {
            if (!this.__off) { this.__off = 1; for (const k of ['playing', 'error', 'ended']) this.addEventListener(k, () => log.audio.push({ t: Date.now(), ev: k, src: String(this.currentSrc || this.src).replace(location.origin, '') })); }
            const r = p.call(this); if (r && r.catch) r.catch((e) => log.audio.push({ t: Date.now(), ev: 'refused', name: e && e.name, src: String(this.src).replace(location.origin, '') })); return r;
          };
        });
        // the child: says each word (the fake microphone) and presses Next; reads the story 3 s and taps I'm done, then its
        // last word; answers a spoken question a second after it is asked; taps the first card of a tapped item
        let storyAt = null;
        const speak = async (v) => {
          const f = frame();
          if (v.phase === 'last_word') {
            const w = f.locator('.sae-lastword .sa-word'); const n = await w.count();
            if (n) { await w.nth(n - 1).click().catch(() => {}); return 'last-word'; }
          }
          if (v.phase !== 'running') return false;
          if (v.cell != null) {
            await L.sleep(1200);
            const b = f.locator('.sae-run-cell .sa-next').first();
            if (await b.isVisible().catch(() => false)) { await b.click({ timeout: 2000 }).catch(() => {}); return 'next'; }
            return false;
          }
          if (v.task.mode === 'record' && v.task.passage) {
            storyAt = storyAt || Date.now();
            if (Date.now() - storyAt < 3000) return false;
            const st = f.locator('.sae-star').first();
            if (await st.isVisible().catch(() => false)) { await st.click().catch(() => {}); storyAt = null; return 'story-done'; }
            return false;
          }
          if (v.task.mode === 'oral') {
            if (v.item_wait_ms == null || v.item_wait_ms < 1500) return false;
            const b = f.locator('.sae-run-oral .sae-primary').first();
            if (await b.isVisible().catch(() => false)) { await b.click({ timeout: 2000 }).catch(() => {}); await L.sleep(700); return 'oral'; }
            return false;
          }
          const t = f.locator('.sae-screen button.sa-tile:not([disabled])').first();
          if (await t.isVisible().catch(() => false)) { await t.click({ timeout: 2000 }).catch(() => {}); await L.sleep(500); return 'tap'; }
          return false;
        };
        const imgsSeen = new Map();
        // the first item, online
        await P.drive(ph, (v) => v.phase === 'running' && v.cell_index >= 1, { policy: speak, what: 'the first item', ms: 180000 });
        await ph.context.setOffline(true);
        const offAt = Date.now();
        let voiceNotReady = false;
        const watch = async (v) => {
          if (/The voice is not ready yet/.test(await frame().evaluate(() => document.body.innerText).catch(() => ''))) voiceNotReady = true;
          for (const i of await frame().evaluate(() => [...document.images].map((x) => ({ src: x.src.replace(location.origin, ''), ok: x.complete && x.naturalWidth > 0, done: x.complete }))).catch(() => [])) if (i.done) imgsSeen.set(i.src, i.ok);
          return speak(v);
        };
        const trail = await P.drive(ph, (v) => v.phase === 'battery_end', { policy: watch, what: 'the end of the battery, offline', ms: 1200000 });
        const offline = await frame().evaluate(() => window.__off.audio);
        const pendingOff = await ph.events();
        const imgs = [...imgsSeen.entries()].map(([src, ok]) => ({ src, ok }));
        const ver = await ph.view();
        await ph.context.setOffline(false);
        let left = pendingOff.length;
        for (const end = Date.now() + 90000; left && Date.now() < end; await L.sleep(3000)) left = (await ph.events()).length;
        const kept = await ph.serverEvents();
        const after = offline.filter((a) => a.t >= offAt);
        const played = after.filter((a) => a.ev === 'playing').length;
        const failed = after.filter((a) => a.ev === 'error' || a.ev === 'refused');
        L.expect(!voiceNotReady, '"The voice is not ready yet" appeared while offline');
        L.expect(played >= 3 && !failed.length, 'offline: ' + played + ' clips played, ' + failed.length + ' failed: ' + JSON.stringify(failed.slice(0, 4)));
        L.expect(imgs.every((i) => i.ok), 'a picture did not load offline: ' + JSON.stringify(imgs.filter((i) => !i.ok)));
        L.expect(pendingOff.some((e) => e.type === 'record_stop') && pendingOff.some((e) => e.type === 'task_end'), 'the answers and recordings made offline are not waiting on the phone: ' + pendingOff.map((e) => e.type).join(' '));
        L.expect(!left, left + ' event(s) still on the phone 90 s after the network came back');
        // the parts answered offline reached the server: their result rows with their recordings (child_test_blocks)
        const offParts = [...new Set(pendingOff.filter((e) => e.type === 'task_end').map((e) => e.task_id))];
        const recorded = new Set(pendingOff.filter((e) => e.type === 'task_end' && e.value && e.value.mode === 'record' && !/^skipped/.test(e.value.stop_reason || '')).map((e) => e.task_id));
        const there = (id) => blocks.some((b) => b.block === id && (!recorded.has(id) || b.key));
        let blocks = [];
        for (const end = Date.now() + 60000; Date.now() < end; await L.sleep(3000)) {
          const out = await ctx.sql('select b.block || \'|\' || coalesce(b.audio_r2_key, \'\') from child_test_blocks b join child_test_sessions s on s.id = b.session_id where s.id::text = ' + L.q(ph.session) + ' or s.client_session_id::text = ' + L.q(ph.session));
          blocks = String(out || '').split('\n').filter(Boolean).map((l) => { const [block, key] = l.split('|'); return { block, key }; });
          if (offParts.every(there)) break;
        }
        L.expect(offParts.length && offParts.every(there), 'the parts answered offline (' + offParts.join(' ') + ') did not reach the server with their recordings: ' + JSON.stringify(blocks));
        L.expect(kept.some((e) => e.type === 'record_stop'), 'the server kept no record_stop of the offline recordings: ' + kept.map((e) => e.type).join(' '));
        L.expect(imgs.length > 0, 'no picture was shown in the whole battery');
        const parts = (await ph.results()).map((r) => r.task_id);
        return { offline_after_first_item: true, parts_run_offline: parts.length, clips_played_offline: played, clips_failed: 0, pictures: imgs.length, events_waited: pendingOff.length, kept_parts: offParts, events_kept: kept.length, steps: trail.length };
      }));
  },
};

const order = { CT288: 60, CT121: 61 };
module.exports = { runs, order };
