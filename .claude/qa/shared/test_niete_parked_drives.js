'use strict';
/* test_niete_parked_drives.js — bd-kbo9h0.31.23: the parked (@wip/@draft) scenarios of lesson-plan, language,
 * registration, menu and status are DRIVEN on the mock lane; the driver never records one as "not promoted to the
 * lane" (promotion is the promote step's call: promote_parked.py reads a PASS row, so a driver that skips a parked
 * scenario can never let it be promoted). Plus the pure helpers of lp-quiz-offer-case.cjs and the new numbers.
 *
 *   node .claude/qa/shared/test_niete_parked_drives.js
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const HERE = __dirname;
let failed = 0;
const t = async (name, fn) => { try { await fn(); console.log('  ok   ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e && e.message)); } };

// The 56 ids of the v5 parked list for these five features (bd-kbo9h0 v5_parked-417, g-lp-lang-reg.tsv).
const IDS = ['STA15', 'L99', 'L100', 'L101', 'L102', 'L103', 'L104', 'L105', 'L106', 'L107', 'L108', 'L109', 'L110', 'L111', 'L112',
  'L113', 'L114', 'L115', 'L116', 'L117', 'L118', 'L119', 'L120', 'L121', 'L122', 'L123', 'L124', 'L125', 'L126', 'L127', 'L128',
  'L141', 'L142', 'L143', 'T251', 'L149', 'R15', 'R16', 'R19', 'R20', 'R21', 'R22', 'R23', 'LANG27', 'LANG28', 'LANG30', 'LANG20',
  'LANG21', 'LANG32', 'LANG33', 'LANG34', 'LANG40', 'LANG41', 'LANG42', 'LANG43', 'M39'];
const FILES = ['features/lesson-plan.cjs', 'features/language.cjs', 'features/registration.cjs', 'features/menu.cjs', 'features/status.cjs',
  'lp-quiz-offer-case.cjs', 'registration-itu.cjs'].map((f) => path.join(HERE, f));

(async () => {
  await t('no driver records a parked scenario of these features as "not promoted to the lane"', () => {
    const offenders = [];
    for (const f of FILES.filter((x) => fs.existsSync(x))) {
      const src = fs.readFileSync(f, 'utf8');
      if (/not promoted to the lane|not promoted;/.test(src)) {
        for (const id of IDS) {
          const line = src.split('\n').find((l) => l.includes("'" + id + "'") && /not promoted|\bWIP\b|\bQZ\b|reason: W\b/.test(l));
          if (line) offenders.push(path.basename(f) + ' ' + id);
        }
        if (!offenders.length && /not promoted to the lane/.test(src) && path.basename(f) !== 'registration-itu.cjs') offenders.push(path.basename(f) + ' (constant)');
      }
    }
    assert.deepStrictEqual(offenders, []);
  });

  let C = {};
  try { C = require(path.join(HERE, 'lp-quiz-offer-case.cjs')); } catch (e) { failed++; console.log('  FAIL lp-quiz-offer-case.cjs loads\n       ' + e.message.split('\n')[0]); }
  await t('PKT clock: 15:05 PKT is 10:05Z, a Saturday rolls to Monday, Friday → Monday', () => {
    assert.strictEqual(C.atPkt('2026-12-08', 15, 5).toISOString(), '2026-12-08T10:05:00.000Z');
    assert.strictEqual(C.pktDate(Date.parse('2026-12-08T20:00:00Z')), '2026-12-09');
    assert.strictEqual(C.schoolDayFrom('2026-12-12'), '2026-12-14');
    assert.strictEqual(C.nextSchoolDay('2026-12-11'), '2026-12-14');
    assert.strictEqual(C.prevSchoolDay('2026-12-14'), '2026-12-11');
  });
  await t('the offer teachers, the front-door and first-reply numbers use prefixes no other driver uses', () => {
    const reg = require(path.join(HERE, 'features', 'registration.cjs'));
    const d = '923006477804';
    const mine = [C.offerPhone(d, 1), reg.frontDoorPhone(d, 1)];
    assert.ok(mine.every((p) => p.length === 12), 'twelve digits like the driver');
    assert.ok(mine[0].startsWith('92392') && mine[1].startsWith('92394'));
    const others = [reg.walkPhone(d), '92397', '92396', '92398'];
    for (const p of mine) assert.ok(!others.some((o) => p.startsWith(o.slice(0, 5))), p + ' collides');
  });
  await t('buttonIds / listRows read the mock outbox shapes; native digits are spotted', () => {
    const btn = { raw: { interactive: { action: { buttons: [{ reply: { id: 'lpquiz_yes_1' } }, { reply: { id: 'lpquiz_no_1' } }] } } } };
    const list = { raw: { interactive: { action: { sections: [{ rows: [{ id: 'lpquiz_pick_1_g4_math', title: 'Grade 4 · Mathematics', description: 'x' }, { id: 'lpquiz_none_1', title: 'Not today' }] }] } } } };
    assert.deepStrictEqual(C.buttonIds(btn), ['lpquiz_yes_1', 'lpquiz_no_1']);
    assert.deepStrictEqual(C.buttonIds(list), ['lpquiz_pick_1_g4_math', 'lpquiz_none_1']);
    assert.strictEqual(C.listRows(list)[1].title, 'Not today');
    assert.ok(C.hasNativeDigits('جماعت ۴') && !C.hasNativeDigits('جماعت 4 · 8 سوالوں'));
  });
  await t('the gendered-verb check never fires on the catalog\'s own Urdu coaching-ask copy', () => {
    const { UX_STRINGS: UX } = require(path.resolve(HERE, '..', '..', '..', 'bot/shared/config/ux-strings.js'));
    for (const k of ['lpAskBody', 'lpAskBodyFirstTime', 'lpAskYesReply']) assert.ok(!C.GENDERED.test(UX[k].ur), k);
    assert.ok(C.GENDERED.test('کیا آپ ریکارڈ کرنا چاہتی ہیں'));
  });
  await t('off the run\'s own database every quiz-offer scenario is BLOCKED with that reason, never driven or skipped as parked', async () => {
    const recs = {};
    const prev = process.env.E2E_ENV; process.env.E2E_ENV = 'sandbox';
    try {
      await C.run({ api: {}, rec: (id, n, v, ev) => { recs[id] = [v, ev]; }, sleep: async () => {}, want: () => true });
      await C.runAsk({ api: {}, rec: (id, n, v, ev) => { recs[id] = [v, ev]; }, sleep: async () => {}, want: () => true });
    } finally { if (prev === undefined) delete process.env.E2E_ENV; else process.env.E2E_ENV = prev; }
    for (const id of [...Object.keys(C.NAMES), ...Object.keys(C.ASK_NAMES)]) {
      assert.ok(recs[id], id + ' not recorded');
      assert.strictEqual(recs[id][0], 'BLOCKED', id);
      assert.ok(!/not promoted/.test(JSON.stringify(recs[id][1])), id + ' says not promoted');
    }
  });
  console.log(failed ? `\n${failed} failed` : '\nall passed');
  process.exit(failed ? 1 : 0);
})();
