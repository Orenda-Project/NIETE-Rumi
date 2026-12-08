/**
 * Training scenarios that sat BLOCKED on the mock lane for a missing driver or lane data (bd-kbo9h0.31.4,
 * .31.5, .31.8). The lane runs are the proof (BLOCKED → PASS/FAIL); these pin the pieces a run depends on,
 * so a later edit cannot quietly put them back.
 *
 * .31.8  T07 / T08 (and T26) failed VENDOR:NO_ITEM: the 13 Oct rename made the vendor picker's row titles
 *        the programme names, so a click on "Beacon House" found nothing. The row id is the vendor KEY.
 * .31.4  T85–T90 were hard-recorded BLOCKED ("the mock lane provisions no I-SAPS level" — it does, level 26);
 *        T26 waited for "*Q3/3*" (the paper is now min(4, bank) MCQs + 1 CRQ, and the header carries the
 *        previous verdict) and needs a rubric-sound written answer to PASS the module.
 * .31.5  T94–T99 were hard-recorded BLOCKED ("no driver counts a child's bubbles or reads reactions"); the
 *        seed gains picture cards / a lesson video / a class report already out.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const REPO = path.resolve(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(REPO, p), 'utf8');
const TRAINING = '.claude/qa/shared/features/training.cjs';

describe('.31.8 — partner bands are opened by vendor key, not by the renamed title', () => {
  const src = read(TRAINING);
  test('openBandLevel clicks the picker row by id for Beacon House, Oxbridge and I-SAPS', () => {
    expect(src).toMatch(/const VENDOR_KEY = \{ 'Beacon House': 'BEACONHOUSE', 'Oxbridge': 'OXBRIDGE', 'I-SAPS': 'ISAPS' \}/);
    expect(src).toMatch(/api\.flowClick\(vendor, \{ settleMs: 2500, \.\.\.\(VENDOR_KEY\[vendor\] \? \{ id: VENDOR_KEY\[vendor\] \} : \{\}\) \}\)/);
  });
  test('those keys are the ones the rename left alone', () => {
    const sql = read('scripts/migrations/2026-10-13-rename-training-vendors.sql');
    for (const k of ['OXBRIDGE', 'BEACONHOUSE', 'ISAPS']) expect(sql).toContain(`WHERE key = '${k}'`);
  });
  test('the Flow emulator picks a row by id even when its title no longer says the vendor', async () => {
    const { createEmulator } = require('../../bot/scripts/e2e/flow-emulator');
    const open = async () => { const em = createEmulator(PICKER, { screen: 'VENDOR_PICKER', data: { vendor_options: OPTIONS } }); await em.open(); return em; };
    const byTitle = await (await open()).click('Beacon House', { settleMs: 0 });
    expect(byTitle).toMatchObject({ ok: false, err: 'NO_ITEM:Beacon House' });   // what T07 hit on the lane
    const em = await open();
    const byKey = await em.click('Beacon House', { settleMs: 0, id: 'BEACONHOUSE' });
    expect(byKey).toMatchObject({ ok: true, clicked: 'AI-Powered Subject Pedagogy, 6-10' });
    expect(em.probe().items.find((i) => i.id === 'BEACONHOUSE').selected).toBe(true);
  });
});

// The vendor picker's shape: row titles are the programme names (training_vendors.name), ids the keys.
const OPTIONS = [
  { id: 'TALEEMABAD', title: 'NIETE' },
  { id: 'BEACONHOUSE', title: 'AI-Powered Subject Pedagogy, 6-10' },
  { id: 'OXBRIDGE', title: 'Smart Schools Project: Game-Based Teaching, Learning and Assessment (GBTLA), 6-10' },
];
const PICKER = { version: '7.0', screens: [{ id: 'VENDOR_PICKER', terminal: true,
  data: { vendor_options: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, title: { type: 'string' } } }, __example__: [] } },
  layout: { type: 'SingleColumnLayout', children: [{ type: 'Form', name: 'f', children: [
    { type: 'RadioButtonsGroup', name: 'vendor', label: 'Programme', 'data-source': '${data.vendor_options}', required: true },
    { type: 'Footer', label: 'Open program', 'on-click-action': { name: 'complete', payload: {} } },
  ] }] } }] };

describe('.31.4 — the I-SAPS scenarios have a driver', () => {
  const src = read(TRAINING);
  const isaps = require('../../.claude/qa/shared/training-isaps.cjs');
  test('T85–T90 are driven by training-isaps.cjs, not hard-recorded BLOCKED', () => {
    expect(isaps.OWNED).toEqual(['T85', 'T86', 'T87', 'T88', 'T89', 'T90']);
    expect(src).toMatch(/require\('\.\.\/training-isaps\.cjs'\)\.run\(/);
    expect(src).not.toMatch(/the mock lane provisions no I-SAPS level/);
  });
  test('each of Module 1\'s four CRQs gets the answer written to its own rubric', () => {
    const stems = {
      'They have developed a unit on "Ecosystems and Energy Flow."': /Revised Taxonomy has two dimensions/,
      'However, one student, Farah, raises her hand': /12-minute activity/,
      'Based on Sir Ken Robinson\'s arguments in his talk': /industrial, standardized paradigm/,
      'Based on Michael Fullan\'s concepts of shifting from "innovation" to "innovativeness"': /Dear Superintendent/,
    };
    for (const [stem, want] of Object.entries(stems)) expect(isaps.crqAnswerFor('*✅ Correct · Q5/5*\n\n' + stem)).toMatch(want);
    expect(isaps.crqAnswerFor('another module\'s question')).toBe(isaps.CRQ_ANSWER);
  });
  test('T26 waits for the written question by its counter, which the bill cut prefixes with the last verdict', () => {
    expect(src).toMatch(/new RegExp\('\(\^\|\[\\\\s\*\]\)Q' \+ \(nMcq \+ 1\) \+ '\\\\\/' \+ \(nMcq \+ 1\) \+ '\\\\b'\)/);
    const re = (n) => new RegExp('(^|[\\s*])Q' + n + '\\/' + n + '\\b');
    expect(re(5).test('*✅ Correct · Q5/5*\n\nYou are an 8th-grade math teacher.')).toBe(true);
    expect(re(5).test('*Q5/5*')).toBe(true);
    expect(re(5).test('Q15/5')).toBe(false);
    expect(src).not.toMatch(/ev\.mcq\.first === 'Q1\/3'/);
  });
  test('T26 passes the live module\'s sessions and releases written-answer results for its own run only', () => {
    expect(src).toMatch(/seed-module-pass', \['--module', String\(u\.id\), '--program-key', 'niete_isaps_pilot'\]/);
    expect(src).toMatch(/setAppSetting\('isaps_crq_results_released', true\)/);
    expect(src).toMatch(/setAppSetting\('isaps_crq_results_released', false\)/);
  });
});

describe('.31.5 — the fewer-bubbles scenarios have a driver, and the seed the shapes they need', () => {
  const src = read(TRAINING);
  const fb = require('../../.claude/qa/shared/training-fewer-bubbles.cjs');
  test('T94–T99 are driven by training-fewer-bubbles.cjs, not hard-recorded BLOCKED', () => {
    expect(fb.OWNED).toEqual(['T94', 'T95', 'T96', 'T97', 'T98', 'T99']);
    expect(src).toMatch(/require\('\.\.\/training-fewer-bubbles\.cjs'\)\.run\(/);
    expect(src).not.toMatch(/no driver yet counts a child's bubbles/);
  });
  test('view() reads a picture-headed message, a list\'s rows and a button message\'s ids off the raw send', () => {
    const list = fb.view({ seq: 3, type: 'interactive.list', txt: 'Q', raw: { interactive: { type: 'list', action: { sections: [{ rows: [{ id: 'vq_1_0', title: 'A', description: '37' }] }] } } } });
    expect(list.options).toEqual([{ kind: 'list', id: 'vq_1_0', title: 'A', text: '37' }]);
    const card = fb.view({ seq: 4, type: 'interactive.button', txt: 'All done!', btns: ['Invite a friend'],
      raw: { interactive: { type: 'button', header: { type: 'image', image: { id: 'm1' } }, action: { buttons: [{ reply: { id: 'vq_invite_yes', title: 'Invite a friend' } }] } } } });
    expect(card.picture).toBe(true);
    expect(card.options[0]).toEqual({ kind: 'button', id: 'vq_invite_yes', title: 'Invite a friend', text: 'Invite a friend' });
  });
  test('seed-class-quiz: --card-q puts a fetchable card on those questions; --broken-q keeps its unfetchable one', () => {
    const py = `import sys,json; sys.path.insert(0, ${JSON.stringify(path.join(REPO, '.claude/qa/shared'))}); import niete_training_db as m
qs=[('q','1','2','3','4','A')]*4
print(json.dumps([[r['media'] for r in m._class_quiz_rows('Q', qs, card_qs={1,3})], [r['media'] for r in m._class_quiz_rows('Q', qs, broken_q=True)]]))`;
    const [cards, broken] = JSON.parse(execFileSync('python3', ['-c', py], { encoding: 'utf8' }).trim());
    const CARD = 'https://example.com/qa-seed-question-card.png';
    expect(cards.map((m) => m && m.question_card)).toEqual([CARD, null, CARD, null]);
    expect(broken.map((m) => m && m.question_card)).toEqual([null, null, 'https://example.invalid/qa-missing-card.png', null]);
  });
  test('seed-class-quiz takes --card-q, --card-url, --with-video and --report-sent', () => {
    const help = execFileSync('python3', [path.join(REPO, '.claude/qa/shared/niete_training_db.py'), 'seed-class-quiz', '--help'], { encoding: 'utf8' });
    for (const f of ['--card-q', '--card-url', '--with-video', '--report-sent', '--video-quiz']) expect(help).toContain(f);
    // --video-quiz makes the quiz one video-quiz.service quizForVideo finds: quiz_source 'video' on that video
    const src = read('.claude/qa/shared/niete_training_db.py');
    expect(src).toMatch(/body\["quiz_source"\] = "video"; body\["video_id"\] = vq_video\["id"\]/);
    const py = `import sys,json; sys.path.insert(0, ${JSON.stringify(path.join(REPO, '.claude/qa/shared'))}); import niete_training_db as m
print(json.dumps(m._class_quiz_rows('Q', [('q','1','2','3','4','A')]*2, card_qs={2}, card_url='http://127.0.0.1:54611/b/qa/e2e/question-card.png')[1]['media']))`;
    expect(JSON.parse(execFileSync('python3', ['-c', py], { encoding: 'utf8' }).trim())).toEqual({ question_card: 'http://127.0.0.1:54611/b/qa/e2e/question-card.png' });
  });
  test('the card the driver seeds is a real PNG, PUT into the run\'s own file store as a bucket URL (the bot downloads cards)', () => {
    const png = fs.readFileSync(path.join(REPO, '.claude/qa/fixtures/whatsapp/niete/quiz/question-card.png'));
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    const src = read('.claude/qa/shared/training-fewer-bubbles.cjs');
    expect(src).toMatch(/method: 'PUT'/);
    expect(src).toMatch(/'\/' \+ bucket\.trim\(\) \+ '\/qa\/e2e\/question-card\.png'/);
    expect(src).toMatch(/'--card-url', card\.url/);
  });
});
