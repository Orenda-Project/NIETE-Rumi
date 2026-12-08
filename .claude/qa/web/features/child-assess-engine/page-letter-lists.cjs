// page-letter-lists — the version-1 letter-name lists (sa_letter_lists_v1) and plain waw / ye (sa_letters_plain_hamza)
// on the web lane: CT320 (plain waw / ye ON, the served batteries over HTTP), CT318 (lists ON: the served batteries, then
// a child on the page, a fast one and a slow one), CT317 (both OFF, every coach battery over HTTP). The switches are set
// on THIS run's own database (lib.cjs withSwitches). ON groups first, the OFF check last: an OFF costs the server's hold.
'use strict';
const crypto = require('crypto');
const L = require('./lib.cjs');
const P = require('./_probe412.cjs');

const LISTS = 'sa_letter_lists_v1';
const HAMZA = 'sa_letters_plain_hamza';
const FORMS = [1, 2, 3, 4, 5].flatMap((g) => ['ur', 'en'].map((l) => `sa.coach.G${g}.A.${l}`));
const NEW = { en: 'en.letter_names26', ur: 'ur.letter_names38' };
const OLD = { en: 'en.letter_names5', ur: 'ur.letter_names5' };
// the Urdu letter activities the switch swaps; ur.letter_names5 holds waw- / ye-hamza only in its extension (cards 31-32),
// served with sa_r28_ceiling ON, so it is checked only when the battery served OFF shows one
const PLAIN_PARTS = ['ur.letters', 'ur.letter_sounds_rec', 'ur.letter_names5'];
const cardsOf = (t) => [].concat(t.items || [], t.ext_items || [], t.practice || []);
const WAW_H = 'ؤ', YE_H = 'ئ', WAW = 'و', YE = 'ی';
const NOT_IN_UR38 = ['ؤ', 'ئ', 'آ', 'ء']; // ؤ ئ آ ء
const IN_UR38 = ['ں', 'ھ']; // ں ھ
const LISTS_OF = ['rdf_auto', 'rdf_manual'];

const T = (b, id) => (b && Array.isArray(b.tasks) ? b.tasks.find((t) => t && t.id === id) || null : null);
const sha = (o) => crypto.createHash('sha256').update(JSON.stringify(o)).digest('hex');
const ids = (b) => [].concat((b.tasks || []).map((t) => t.id), ...Object.keys(b).filter((k) => Array.isArray(b[k])).map((k) => b[k]),
  ...Object.values(b.blocks || {}).filter(Array.isArray));
const hamzaIn = (xs) => (xs || []).some((x) => x === WAW_H || x === YE_H);
const shows = (t) => (t.items || []).map((it) => it.show);

async function every(ctx, fn) { const out = {}; for (const f of FORMS) out[f] = await fn(f, await L.battery(ctx, f)); return out; }

// the served-battery checks, pure (a battery in, the problems out), so each can be tried on a battery without the change
const check = {
  // both OFF: today's letter-name tasks in place; nothing of the new lists or the plain letters anywhere
  off(form, b) {
    const bad = [];
    for (const l of ['ur', 'en']) if (!T(b, OLD[l])) bad.push('no ' + OLD[l]);
    const all = ids(b);
    for (const id of Object.values(NEW)) if (all.includes(id)) bad.push(id + ' served');
    const marked = (b.tasks || []).filter((t) => 'repeat' in t || 'list_version' in t || 'hamza_plain' in t).map((t) => t.id);
    if (marked.length) bad.push('marked: ' + marked.join(' '));
    const letters = T(b, 'ur.letters');
    if (letters && !(letters.grid || []).includes(WAW_H)) bad.push('ur.letters has no waw-hamza');
    if (letters && !(letters.grid || []).includes(YE_H)) bad.push('ur.letters has no ye-hamza');
    return bad;
  },
  // lists ON: the new task in the old one's place, its cards; `before` is the same form served with the lists OFF
  listsOn(form, b, before) {
    const bad = [];
    for (const l of ['ur', 'en']) {
      const t = T(b, NEW[l]);
      if (!t) { bad.push('no ' + NEW[l]); continue; }
      if (ids(b).includes(OLD[l])) bad.push(OLD[l] + ' still served');
      if (t.repeat !== 'from_start' || t.list_version !== 1) bad.push(NEW[l] + ' repeat ' + t.repeat + ' list_version ' + t.list_version);
      const s = shows(t);
      if (new Set(s).size !== s.length) bad.push(NEW[l] + ' repeats a card');
      if (l === 'en') {
        const up = s.filter((x) => /^[A-Z]$/.test(x)).length, low = s.filter((x) => /^[a-z]$/.test(x)).length;
        const az = new Set(s.map((x) => x.toUpperCase()));
        if (s.length !== 26 || az.size !== 26 || up !== 13 || low !== 13) bad.push('en: ' + s.length + ' cards, ' + az.size + ' letters, ' + up + ' capital, ' + low + ' small');
        if (s.join('') === [...s].sort((x, y) => x.toLowerCase().localeCompare(y.toLowerCase())).join('')) bad.push('en: alphabetical order');
      } else {
        if (s.length !== 38) bad.push('ur: ' + s.length + ' cards');
        const off = NOT_IN_UR38.filter((x) => s.includes(x)); if (off.length) bad.push('ur holds ' + off.join(' '));
        const miss = IN_UR38.filter((x) => !s.includes(x)); if (miss.length) bad.push('ur lacks ' + miss.join(' '));
      }
      for (const k of LISTS_OF) {
        if (!Array.isArray(b[k]) || !before || !Array.isArray(before[k])) continue;
        if (b[k].indexOf(NEW[l]) !== before[k].indexOf(OLD[l])) bad.push(k + ': ' + NEW[l] + ' at ' + b[k].indexOf(NEW[l]) + ', ' + OLD[l] + ' was at ' + before[k].indexOf(OLD[l]));
      }
    }
    return bad;
  },
  // plain waw / ye ON: the Urdu letter activities that showed waw- / ye-hamza plain and marked; every other task as
  // `before` (the same form, OFF)
  hamzaOn(form, b, before) {
    const bad = [];
    for (const id of PLAIN_PARTS) {
      const t = T(b, id);
      if (!t) continue;
      const was = T(before, id);
      const had = was && (hamzaIn(was.grid) || cardsOf(was).some((it) => it && (hamzaIn(it.options) || hamzaIn([it.target, it.show]))));
      if (!had) { if (!was || sha(was) !== sha(t)) bad.push(id + ' changed though it showed no waw- or ye-hamza'); continue; }
      if (t.hamza_plain !== true) bad.push(id + ' not marked hamza_plain');
      if (hamzaIn(t.grid)) bad.push(id + ' grid still has waw- or ye-hamza');
      for (const it of cardsOf(t)) {
        if (!it) continue;
        if (hamzaIn(it.options) || hamzaIn([it.target, it.show])) bad.push(id + ' ' + it.id + ' still has waw- or ye-hamza');
        if (Array.isArray(it.options) && new Set(it.options).size !== it.options.length) bad.push(id + ' ' + it.id + ' has two identical options');
      }
      for (const plain of [WAW, YE]) {
        const clips = new Set((t.items || []).filter((it) => it && it.target === plain && it.prompt_audio).map((it) => it.prompt_audio));
        if (clips.size > 1) bad.push(id + ': ' + plain + ' asked with ' + clips.size + ' different clips');
      }
    }
    if (!PLAIN_PARTS.some((id) => T(b, id))) bad.push('no Urdu letter activity in ' + form);
    for (const t of b.tasks || []) {
      if (PLAIN_PARTS.includes(t.id)) continue;
      const was = T(before, t.id);
      if (!was || sha(was) !== sha(t)) bad.push(t.id + ' changed');
    }
    return bad;
  },
};

// a child on the page through one letter-name part (RDF auto). press(v, onShowMs) → true: press Next on the card on show.
// backAt: in the repeat (pass 2), press Back once on the card with this index.
async function letterRun(page, ctx, lang, press, backAt = null) {
  const id = NEW[lang];
  return L.phone(page, ctx, { mic: 'speech', init: P.probeInit() }, async (ph) => {
    let served = null;
    await ph.open({ lang, block: 'rdf_auto', only: [id], reshape: (b) => { served = T(b, id); return b; } });
    const shown = [];
    let pass = 1, last = null, at = 0, backed = null;
    const policy = async (v) => {
      if (v.phase !== 'running' || !v.task || v.task.id !== id || v.cell == null) return false;
      if (last === null || v.cell_index !== last) {
        if (last !== null && v.cell_index === 0 && last === v.cells_n - 1) pass += 1;
        shown.push({ i: v.cell_index, card: v.cell, pass, left_ms: v.time_left_ms });
        last = v.cell_index; at = Date.now();
      }
      if (backAt != null && !backed && pass === 2 && v.cell_index === backAt) {
        const b = ph.page.locator('.sae-back-item').first();
        L.expect(await b.isVisible().catch(() => false), 'no Back on card ' + backAt + ' of the repeat');
        await b.click({ timeout: 2000 });
        const after = await ph.until((x) => x.cell_index !== backAt, 'Back to take effect', 5000);
        backed = { from: backAt, to: after.cell_index, pass };
        last = after.cell_index; at = Date.now();
        shown.push({ i: after.cell_index, card: after.cell, pass, left_ms: after.time_left_ms, back: true });
        return 'back';
      }
      if (!press(v, Date.now() - at)) return 'wait';
      const n = ph.page.locator('.sae-run-cell .sa-next').first();
      if (await n.isVisible().catch(() => false)) { await n.click({ timeout: 2000 }).catch(() => {}); return 'next'; }
      return false;
    };
    await P.drive(ph, (v) => v.phase === 'task_end' || v.phase === 'battery_end' || v.phase === 'silence_reminder', { policy, what: 'the end of the letter names', ms: 150000 });
    const res = (await ph.results()).find((r) => r.task_id === id);
    return { served, shown, backed, res };
  });
}

const until = {
  off: (b) => !!T(b, OLD.ur) && !T(b, NEW.ur) && !T(b, NEW.en) && !(T(b, 'ur.letters') || {}).hamza_plain,
  listsOn: (b) => !!T(b, NEW.ur) && !!T(b, NEW.en) && (b.ui || {}).back_button === true,
  listsOff: (b) => !!T(b, OLD.ur) && !T(b, NEW.ur) && (b.ui || {}).back_button === true,
  hamzaOn: (b) => (T(b, 'ur.letters') || {}).hamza_plain === true,
  hamzaOff: (b) => !!T(b, 'ur.letters') && !(T(b, 'ur.letters') || {}).hamza_plain,
};
const PAGE_ROWS = { sa_rdf_w3_forms: true, sa_back_button: true }; // the letter names in the RDF lists, and Back on

const runs = {
  // CT320 (ON): every coach battery with plain waw / ye in the two Urdu letter activities, everything else as served OFF
  async CT320(page, ctx) {
    const before = await P.withSwitches(ctx, { [HAMZA]: false }, until.hamzaOff, () => every(ctx, (f, b) => b), { form: 'sa.coach.G3.A.ur' });
    const got = await P.withSwitches(ctx, { [HAMZA]: true }, until.hamzaOn, () => every(ctx, (f, b) => {
      const bad = check.hamzaOn(f, b, before[f]);
      L.expect(!bad.length, f + ': ' + bad.join('; '));
      const t = T(b, 'ur.letters');
      return { changed: PLAIN_PARTS.filter((id) => (T(b, id) || {}).hamza_plain === true), letters_grid_31_32: t && t.grid ? t.grid.slice(30, 32) : null };
    }), { form: 'sa.coach.G3.A.ur' });
    return { forms: Object.keys(got).length, G3_ur: got['sa.coach.G3.A.ur'], G3_en: got['sa.coach.G3.A.en'] };
  },

  // CT318 (ON): the served lists in both languages, in the old task's place; then a fast child (repeat, Back in the
  // repeat) and a slow child (the minute ends first, no repeat) on the Urdu page
  async CT318(page, ctx) {
    const before = await P.withSwitches(ctx, { ...PAGE_ROWS, [LISTS]: false }, until.listsOff, () => every(ctx, (f, b) => b));
    return P.withSwitches(ctx, { ...PAGE_ROWS, [LISTS]: true }, until.listsOn, async () => {
      const served = await every(ctx, (f, b) => {
        const bad = check.listsOn(f, b, before[f]);
        L.expect(!bad.length, f + ': ' + bad.join('; '));
        return { ur: shows(T(b, NEW.ur)).length, en: shows(T(b, NEW.en)).join('') };
      });
      // a fast child: Next on every card at once; Back on the 4th card of the repeat
      const fast = await letterRun(page, ctx, 'ur', () => true, 3);
      const r = fast.res;
      L.expect(r, 'no result for ' + NEW.ur);
      const n = fast.served.items.length;
      const first = fast.shown.filter((s) => s.pass === 1);
      L.expect(first.length === n && first.every((s, k) => s.i === k), 'the first pass did not show the ' + n + ' cards once each, in order: ' + JSON.stringify(first.map((s) => s.i)));
      const wrap = fast.shown[n];
      L.expect(wrap && wrap.pass === 2 && wrap.i === 0 && wrap.card === fast.shown[0].card, 'after the last card the next card shown was not the first again: ' + JSON.stringify(fast.shown.slice(n - 2, n + 2)));
      L.expect(fast.backed && fast.backed.to === fast.backed.from - 1, 'Back in the repeat: ' + JSON.stringify(fast.backed));
      const cells = r.cells || [];
      const p1 = cells.filter((c) => !(c.pass > 1)), p2 = cells.filter((c) => c.pass > 1);
      L.expect(p1.length === n && new Set(p1.map((c) => c.i)).size === n, 'the result keeps ' + p1.length + ' first-pass cards after Back in the repeat (want ' + n + ')');
      L.expect(r.last_item_index === n - 1, 'last_item_index ' + r.last_item_index + ' (want the first pass\'s last card, ' + (n - 1) + ')');
      L.expect(r.stop_reason === 'time_up' && r.first_pass_ms > 0 && r.first_pass_ms < 60000, 'the fast child ended as ' + r.stop_reason + ', first_pass_ms ' + r.first_pass_ms);
      L.expect(r.repeat_cells === p2.length && p2.length > 0 && r.list_version === 1, 'repeat_cells ' + r.repeat_cells + ', later-pass cells ' + p2.length + ', list_version ' + r.list_version);
      // a slow child: a card about every 2 s, so the minute ends before the last card
      const slow = await letterRun(page, ctx, 'ur', (v, onShow) => onShow >= 2000);
      const s = slow.res;
      L.expect(s && s.stop_reason === 'time_up' && (s.cells || []).length < n, 'the slow child ended as ' + (s && s.stop_reason) + ' after ' + (s && (s.cells || []).length) + ' cards');
      L.expect(s.first_pass_ms === null && s.repeat_cells === 0 && !slow.shown.some((x) => x.pass > 1), 'the slow child saw a repeat: first_pass_ms ' + s.first_pass_ms + ', repeat_cells ' + s.repeat_cells);
      return {
        served: { G3_ur_cards: served['sa.coach.G3.A.ur'].ur, G3_en_order: served['sa.coach.G3.A.en'].en, forms: Object.keys(served).length },
        fast: { cards: n, first_pass_ms: r.first_pass_ms, repeat_cells: r.repeat_cells, rec_start_ms: r.rec_start_ms, back: fast.backed, stop: r.stop_reason, last_item_index: r.last_item_index },
        slow: { cards: (s.cells || []).length, stop: s.stop_reason, first_pass_ms: s.first_pass_ms, repeat_cells: s.repeat_cells },
        note: 'the other end of "no repeat" (the last card passed after the minute is up) is timing the page cannot be made to hit on purpose; it is asserted in dashboard/tests/sa-letter-lists.service.test.js',
      };
    });
  },

  // CT317 (OFF): every coach battery, both rows removed and both rows false, served the same, today's tasks only. The
  // five-letter task is served only with sa_rdf_w3_forms on (as on sandbox), so that row is set in both stages.
  async CT317(page, ctx) {
    const W3 = { sa_rdf_w3_forms: true };
    const unset = await P.withSwitches(ctx, { ...W3, [LISTS]: null, [HAMZA]: null }, until.off, () => every(ctx, (f, b) => {
      const bad = check.off(f, b);
      L.expect(!bad.length, f + ' (neither switch set): ' + bad.join('; '));
      return sha(b);
    }));
    const off = await P.withSwitches(ctx, { ...W3, [LISTS]: false, [HAMZA]: false }, until.off, () => every(ctx, (f, b) => {
      const bad = check.off(f, b);
      L.expect(!bad.length, f + ' (both false): ' + bad.join('; '));
      L.expect(sha(b) === unset[f], f + ' served ' + sha(b).slice(0, 12) + ' with both switches false, ' + unset[f].slice(0, 12) + ' with neither set');
      return sha(b).slice(0, 12);
    }));
    return { forms: Object.keys(off).length, sha256: off };
  },
};

const order = { CT320: 30, CT318: 31, CT317: 98 };

module.exports = { runs, order, _check: check };
