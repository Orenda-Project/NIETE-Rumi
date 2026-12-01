// page-stall — a picker sound whose clip starts and then stalls on a weak link (bd-q8wt5e.41.2): CT297.
// A small HTTP server of the driver's own serves chosen clips as a weak link would: 'stall' sends the first 60% of the
// file and then nothing (the socket held open), 'slow' sends it in ten slices 250 ms apart, 'pause3' sends 40%, waits
// 3 s, then the rest. The phone's requests for those clips (the page's and its service worker's) are sent there by a
// context route; every other request goes to the stack as usual.
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const L = require('./lib.cjs');
const P = require('./_probe412.cjs');

const DASH = path.join(__dirname, '..', '..', '..', '..', '..', 'dashboard');

function weakLink() {
  const held = [];
  const hits = [];
  const srv = http.createServer((req, res) => {
    const m = /^\/(stall|slow|pause3)\/(sa\/v\d\/(?:ur|en)\/[0-9a-f]+\.mp3)/.exec(req.url);
    if (!m) { res.writeHead(404); res.end(); return; }
    const buf = fs.readFileSync(path.join(DASH, m[2]));
    const len = buf.length;
    // byte ranges, as a file server answers them (the media element reads the file's end for its length, then plays)
    const rg = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    const from = rg ? Number(rg[1]) : 0;
    const to = rg && rg[2] ? Math.min(len - 1, Number(rg[2])) : len - 1;
    hits.push({ t: Date.now(), mode: m[1], clip: m[2], from });
    const head = { 'content-type': 'audio/mpeg', 'accept-ranges': 'bytes', 'content-length': to - from + 1, 'cache-control': 'no-store', 'access-control-allow-origin': '*' };
    if (rg) head['content-range'] = 'bytes ' + from + '-' + to + '/' + len;
    res.writeHead(rg ? 206 : 200, head);
    const body = buf.subarray(from, to + 1);
    const cut = Math.floor(len * 0.6);
    if (m[1] === 'stall') {
      // the link dies 60% of the way in: what lies past it never comes (a read of the file's last 8 KB is answered)
      if (from >= len - 8192 && from > cut) { res.end(body); return; }
      res.write(body.subarray(0, Math.max(0, cut - from))); held.push(res); return;
    }
    if (m[1] === 'pause3') { const k = Math.max(0, Math.floor(len * 0.4) - from); res.write(body.subarray(0, k)); setTimeout(() => res.end(body.subarray(k)), 3000); return; }
    let i = 0; const n = 10, step = Math.ceil(body.length / n);
    const tick = () => { if (i >= n) { res.end(); return; } res.write(body.subarray(i * step, (i + 1) * step)); i++; setTimeout(tick, 250); };
    tick();
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok({
    port: srv.address().port, hits,
    close: () => { held.forEach((r) => { try { r.destroy(); } catch (_) { /* gone */ } }); srv.close(); },
  })));
}

const runs = {
  async CT297(page, ctx) {
    const ID = 'ur.letter_pick10';
    const rows = { sa_rdf_w3_forms: true, sa_r28_letter_pick: true, sa_r8_counts: false };
    return P.withSwitches(ctx, rows, (b) => (b.ui || {}).r28_letter_pick === true && b.tasks.some((t) => t.id === ID), async () => {
      const link = await weakLink();
      try {
        return await L.phone(page, ctx, { mic: 'speech', init: P.probeInit() }, async (ph) => {
          // the items as built (their v5 prompt clips are served as they are named in the file)
          const built = JSON.parse(fs.readFileSync(path.join(DASH, '..', 'bot', 'shared', 'data', 'child-test', 'sa', 'sa.coach.G3.A.ur.json'), 'utf8'));
          const items = built.tasks.find((t) => t.id === ID).items;
          const plan = { [items[0].prompt_audio]: 'stall', [items[1].prompt_audio]: 'slow', [items[2].prompt_audio]: 'pause3' };
          // before the page opens: its offline copy is made at open, through the same weak link
          await ph.context.route(/\/sa\/v\d\/(ur|en)\/[0-9a-f]+\.mp3/, (route) => {
            const p = new URL(route.request().url()).pathname.replace(/^\//, '');
            if (!plan[p]) return route.continue();
            return route.continue({ url: 'http://127.0.0.1:' + link.port + '/' + plan[p] + '/' + p });
          });
          await ph.open({ block: 'rdf_auto', only: [ID] });
          await P.drive(ph, (v) => v.phase === 'running' && v.task.id === ID, { what: 'the picker\'s first item', ms: 120000 });
          const it1 = items[0], it2 = items[1], it3 = items[2];
          const key = (a) => a.split('/').pop();
          // item 1 stalls: a card tapped while it is stalled is dropped; the item is set aside within about 11 s
          const t0 = Date.now();
          let tappedInStall = false;
          for (const end = Date.now() + 15000; Date.now() < end && !tappedInStall; await L.sleep(250)) {
            const log = await P.probeLog(ph.page);
            const pl = log.audio.filter((a) => a.src.endsWith(key(it1.prompt_audio)));
            // it started, has not ended, and is past its first second: the clip has stopped moving (60% of it came)
            if (pl.some((a) => a.ev === 'playing') && !pl.some((a) => a.ev === 'ended') && Date.now() - t0 > 3000) {
              const card = ph.page.locator('.sae-pick-cards button').filter({ hasText: it1.target }).first();
              await card.click({ timeout: 2000 }).catch(() => {});
              tappedInStall = true;
            }
          }
          const stallEvents = (await P.probeLog(ph.page)).audio.filter((a) => a.src.endsWith(key(it1.prompt_audio))).map((a) => a.ev);
          // the weak link must make Chromium START the clip and then stall it; when the browser never started it (it
          // can wait for more of the file before playing: only 'waiting' / 'stalled'), this is a clip that never loaded,
          // another scenario (CT192), and nothing here can be said about a stall mid-play
          if (!stallEvents.includes('playing')) {
            return { blocked: 'checked: the driver\'s weak link served ur.letter_pick10 item 1\'s sound as 60% of the file and then held it (hits ' + JSON.stringify(link.hits.map((h) => h.mode)) + '). Not driven: a clip that starts and then stalls, because Chromium did not start this clip on the part it had (its events: ' + stallEvents.join(' ') + '): it waited for more of the file, so the case on show is a clip that never loads, not one that stalls mid-play. Covered by dashboard/tests/sa-r28-clip-stall.service.test.js (a stub audio driven to play, then stop moving)' };
          }
          let gone = null;
          try { gone = await ph.until((v) => v.phase !== 'running' || v.item_index >= 1, 'item 1 to be set aside', 60000); } catch (e) {
            const evs = (await ph.events()).filter((x) => x.item_id === it1.id || /voice|clip|stall|unavail/.test(x.type)).map((x) => x.type + (x.value ? ':' + JSON.stringify(x.value) : ''));
            const au = (await P.probeLog(ph.page)).audio.filter((a) => a.src.endsWith(key(it1.prompt_audio))).map((a) => a.t + ' ' + a.ev);
            const v = await ph.view();
            throw new Error('item 1 (its clip stalled' + (tappedInStall ? ', a card tapped during the stall' : '') + ') was still on show 60 s after the tap: item ' + v.item_index + ', offer_next ' + v.offer_next + '; its events: ' + evs.join(' ') + '; its clip: ' + au.join(' | ') + '; weak-link hits ' + JSON.stringify(link.hits.map((h) => h.mode + '@' + (h.t - t0))));
          }
          const asideMs = Date.now() - t0;
          const ev1 = await ph.events();
          const lost = ev1.filter((e) => e.type === 'item_unavailable' && e.item_id === it1.id);
          const scored1 = ev1.filter((e) => e.type === 'tap' && e.item_id === it1.id);
          const log1 = await P.probeLog(ph.page);
          const plays1 = log1.audio.filter((a) => a.ev === 'play()' && a.src.endsWith(key(it1.prompt_audio))).length;
          // items 2 (slow, moving) and 3 (a 3 s pause, then on): heard, then the right card scores
          const answer = async (it, idx) => {
            await ph.until((v) => v.phase === 'running' && v.item_index === idx, 'item ' + (idx + 1), 20000);
            let ended = false;
            for (const end = Date.now() + 20000; !ended && Date.now() < end; await L.sleep(250)) {
              ended = (await P.probeLog(ph.page)).audio.some((a) => a.ev === 'ended' && a.src.endsWith(key(it.prompt_audio)));
            }
            await L.sleep(600);
            await ph.page.locator('.sae-pick-cards button').filter({ hasText: it.target }).first().click({ timeout: 3000 });
            await ph.until((v) => v.phase !== 'running' || v.item_index > idx, 'item ' + (idx + 1) + ' to take the tap', 8000);
            const ev = await ph.events();
            return { ended, tap: ev.some((e) => e.type === 'tap' && e.item_id === it.id), unavailable: ev.some((e) => e.type === 'item_unavailable' && e.item_id === it.id) };
          };
          const r2 = await answer(it2, gone.item_index);
          const r3 = await answer(it3, gone.item_index + 1);
          const tts = (await P.probeLog(ph.page)).tts;
          L.expect(link.hits.some((h) => h.mode === 'stall'), 'the weak link never served item 1\'s clip (the route did not reach it)');
          L.expect(lost.length === 1, 'item 1 (stalled) was not set aside as unavailable: ' + JSON.stringify(ev1.filter((e) => e.item_id === it1.id).map((e) => e.type)));
          L.expect(asideMs <= 16000, 'item 1 was set aside ' + asideMs + ' ms after it was shown (want about 11 s)');
          L.expect(plays1 >= 2, 'item 1\'s clip was played ' + plays1 + ' time(s): no second try from the start');
          L.expect(tappedInStall && !scored1.length, 'the tap made during the stall was ' + (tappedInStall ? 'scored' : 'never made') + '; item 1\'s clip: ' + log1.audio.filter((a) => a.src.endsWith(key(it1.prompt_audio))).map((a) => (a.t) + ' ' + a.ev).join(' | ') + '; aside after ' + asideMs + ' ms');
          L.expect(r2.ended && r2.tap && !r2.unavailable, 'item 2 (a slow clip that keeps moving) was not heard and scored: ' + JSON.stringify(r2));
          L.expect(r3.ended && r3.tap && !r3.unavailable, 'item 3 (a clip that pauses 3 s, then plays on) was not heard and scored: ' + JSON.stringify(r3));
          L.expect(!tts.length, 'the phone\'s own voice said a sound: ' + JSON.stringify(tts));
          return { blocked: 'checked (sa_r28_letter_pick, RDF auto, ur.letter_pick10, a weak link of the driver\'s own): item 1\'s sound started and stalled; it was played ' + plays1 + ' times and set aside as item_unavailable ' + asideMs + ' ms after it was shown, never tapped/scored, and a card tapped during the stall was dropped; item 2 (a clip arriving slowly but moving) and item 3 (a clip pausing 3 s, then playing on) were heard to their end and the tap scored; the phone\'s own voice never spoke. Not driven: a stall on a replay the child asked for (the replay plays the clip the element already holds, so the network cannot stall it), and "a line not marked clip-only waits up to 60 s" (a stalled instruction held for a minute); both asserted in dashboard/tests/sa-r28-clip-stall.service.test.js. Weak-link hits: ' + JSON.stringify(link.hits.map((h) => h.mode)) + '; item 1\'s clip events: ' + stallEvents.join(' ') };
        });
      } finally { link.close(); }
    });
  },
};

const order = { CT297: 15 };
module.exports = { runs, order };
