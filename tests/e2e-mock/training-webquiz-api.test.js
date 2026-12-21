/**
 * training.feature's web child quiz on the mock lane (bd-kbo9h0.31.19). 76 parked scenarios carried an id and no
 * driver code at all. training-webquiz-api.cjs drives the ones whose Then steps are the bot's /api/internal/wq
 * answers against the lane's own bot, and records the rest BLOCKED with what the lane lacks. The lane run is the
 * proof (no driver → PASS/FAIL/BLOCKED); these pin what a run depends on.
 */
const fs = require('fs');
const path = require('path');
const REPO = path.resolve(__dirname, '..', '..');
const MOD = path.join(REPO, '.claude', 'qa', 'shared', 'training-webquiz-api.cjs');
const FEATURE = fs.readFileSync(path.join(REPO, 'tests', 'features', 'whatsapp', 'niete', 'training.feature'), 'utf8');

const W = require(MOD);

// The ids of the bead's list (g-training-nodriver.tsv): web quiz API, child page, portal, identity v2, practice door —
// less the 32 whose Then steps are on a portal page, moved with their ids to the web lane (tests/features/web/
// training-portal.feature, bd-kbo9h0.31.26) and driven there.
const IDS = ('T1257 T694 T710 T983 T101 T106 T102 T103 T104 T105 T107 T108 T109 T410 T411 T412 T497 T498 T413 T414 T415 '
  + 'T170 T171 T189 T163 T164 T194 T110 T111 T165 T212 T210 T213 T243 T950').split(' ');
// less the nine that moved to the web lane with their ids (T984-T987, T951-T955: web-quiz-child-page.feature, bd-kbo9h0.31.27).

describe('every parked id has a driver step: a real check or a BLOCKED with its reason', () => {
  test('the module names every one of those ids, each with its scenario title verbatim', () => {
    expect(Object.keys(W.NAMES).sort()).toEqual([...IDS].sort());
    for (const id of IDS) {
      const line = FEATURE.split('\n').findIndex((l) => l.trim().startsWith('@') && new RegExp(`@${id}\\b`).test(l));
      expect(line).toBeGreaterThan(-1);
      const title = FEATURE.split('\n')[line + 1].trim().replace(/^Scenario: /, '');
      expect(W.NAMES[id]).toBe(title);
    }
  });
  test('each id is either driven or BLOCKED with a concrete reason, never both and never neither', () => {
    for (const id of IDS) {
      const driven = W.DRIVEN.includes(id);
      const why = W.BLOCKED_WHY[id];
      expect(driven !== Boolean(why)).toBe(true);
      if (why) expect(why.length).toBeGreaterThan(60);
    }
  });
  test('training.cjs runs the module and keeps a literal fallback for the @e2e ids', () => {
    const src = fs.readFileSync(path.join(REPO, '.claude', 'qa', 'shared', 'features', 'training.cjs'), 'utf8');
    expect(src).toContain("await require('../training-webquiz-api.cjs').run({ api, rec, want, sleep, dbJson, seenIds });");
    expect(src).toContain("wf('T694');");
    // the moved ids are no longer recorded on the mock lane: the web lane drives them
    for (const id of ['T113', 'T114', 'T115', 'T116', 'T117']) expect(src).not.toContain(`wf('${id}');`);
  });
});

describe('the judges the API steps use', () => {
  const { tiesSharePlace, chipShapeOk, logHits, slotsInOrder } = W.judges;
  test('a league table: tied children share a place, the next one takes its own index', () => {
    const r = (place, correct) => ({ place, first: 'x', animal: 'owl', correct, total: 4 });
    expect(tiesSharePlace([r(1, 4), r(1, 4), r(3, 3), r(3, 3), r(5, 2)])).toBe(true);
    expect(tiesSharePlace([r(1, 4), r(2, 4)])).toBe(false);        // a tie that does not share
    expect(tiesSharePlace([r(1, 4), r(1, 4), r(2, 3)])).toBe(false); // dense ranking is not the table's rule
  });
  test('a name button is a first name and an animal, never a full name or a phone', () => {
    expect(chipShapeOk({ chip: 'abc', first: 'Amina', animal: 'owl' })).toBe(true);
    expect(chipShapeOk({ chip: 'abc', first: 'Amina Khan', animal: 'owl' })).toBe(false);
    expect(chipShapeOk({ chip: 'abc', first: 'Amina', animal: 'owl', phone: '923001234567' })).toBe(false);
    expect(chipShapeOk({ chip: 'abc', first: '923001234567', animal: 'owl' })).toBe(false);
  });
  test('log entries (pino-pretty, multi-line) are read after an offset, whole, with their colours stripped', () => {
    const text = '[2026-12-08 13:10:28.793 +0500] INFO: web_quiz.page_open\n    iab: 1\n'
      + '\x1b[32m[2026-12-08 13:10:29.598 +0500] INFO: web_quiz.page_open\x1b[0m\n    iab: 0\n[2026-12-08 13:10:30.000 +0500] INFO: other';
    expect(logHits(text, /page_open/, 0)).toHaveLength(2);
    expect(logHits(text, /page_open[\s\S]*iab: 0/, 0)).toEqual(['[2026-12-08 13:10:29.598 +0500] INFO: web_quiz.page_open\n    iab: 0']);
    expect(logHits(text, /page_open/, text.indexOf('\x1b'))).toHaveLength(1);
  });
  test('a stored display order reads as the slots the page lists', () => {
    expect(slotsInOrder([3, 1, 0, 2])).toBe('DBAC');
  });
});
