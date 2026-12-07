/**
 * flow-emulator — plays Meta's side of a WhatsApp Flow from its stored JSON.
 *
 * What it must get right, because the feature scripts and the bot both depend on it:
 *   · screens, their visible components, `${data.x}` / `${form.x}` bindings, Form init-values,
 *     `visible` conditions, the routing model (a transition the model forbids is refused);
 *   · Footer actions: `navigate` (payload becomes the next screen's data), `data_exchange`
 *     (an ENCRYPTED round trip to the bot's endpoint — the bot's own flow-encryption.service is
 *     the counterpart in these tests, so the contract is the real one), `complete` (the
 *     nfm_reply payload: the action payload, or the endpoint's extension_message_response.params);
 *   · a probe shaped like the browser helper's: { text, items:[{text, disabled, kind}] };
 *   · honesty: anything it does not model is refused, not faked. PhotoPicker / DocumentPicker are modelled
 *     (bd-kbo9h0.31.13): an optional one can stay empty; a file is attached for real — encrypted and hosted as
 *     WhatsApp's media CDN does, and the bot's own roster-media.decryptMedia recovers the bytes in these tests.
 *
 * Red-first: fails on develop — the module does not exist.
 */
const fs = require('fs');
const path = require('path');
const http = require('http');
const { createEmulator, FlowTransport } = require('../../bot/scripts/e2e/flow-emulator');
const enc = require('../../bot/shared/services/flow-encryption.service');

const SETTINGS = JSON.parse(fs.readFileSync(path.join(__dirname, '../../.claude/qa/fixtures/flows/SETTINGS_FLOW_ID.json'), 'utf8'));

const NAV = {
  version: '6.3',
  routing_model: { PICK: ['DONE'], DONE: [] },
  screens: [
    { id: 'PICK', title: 'Pick a level', layout: { type: 'SingleColumnLayout', children: [
      { type: 'Form', name: 'f', children: [
        { type: 'TextHeading', text: 'Which level?' },
        { type: 'TextBody', text: 'Hidden hint', visible: false },
        { type: 'RadioButtonsGroup', name: 'level', label: 'Level', required: true, 'data-source': [{ id: 'l1', title: 'Level 1' }, { id: 'l2', title: 'Level 2', enabled: false }] },
        { type: 'TextInput', name: 'note', label: 'Note', required: false },
        { type: 'Footer', label: 'Next', 'on-click-action': { name: 'navigate', next: { type: 'screen', name: 'DONE' }, payload: { level: '${form.level}', note: '${form.note}' } } },
      ] } ] } },
    { id: 'DONE', title: 'Done', terminal: true, data: { level: { type: 'string', __example__: 'l1' } }, layout: { type: 'SingleColumnLayout', children: [
      { type: 'TextBody', text: 'You chose ${data.level}' },
      { type: 'Footer', label: 'Finish', 'on-click-action': { name: 'complete', payload: { level: '${data.level}', note: '${data.note}' } } },
    ] } },
  ],
};

describe('flow-emulator: navigate Flow', () => {
  test('opens on the requested screen and probes what a teacher would see', async () => {
    const em = createEmulator(NAV, { flowId: 'f1', flowToken: 'tok', action: 'navigate', screen: 'PICK' });
    await em.open();
    const p = em.probe();
    expect(p.screen).toBe('PICK');
    expect(p.text).toContain('Which level?');
    expect(p.text).not.toContain('Hidden hint');
    expect(p.items.map((i) => i.text)).toEqual(['Level 1', 'Level 2', 'Note', 'Next']);
    expect(p.items.find((i) => i.text === 'Level 2').disabled).toBe(true);
    expect(p.items.find((i) => i.text === 'Next').disabled).toBe(true);   // required `level` unset
  });

  test('pick fills a required field, the footer enables, navigate carries the payload into the next screen data', async () => {
    const em = createEmulator(NAV, { flowId: 'f1', flowToken: 'tok', action: 'navigate', screen: 'PICK' });
    await em.open();
    expect(em.pick('Level 2')).toEqual({ ok: false, err: 'OPTION_DISABLED:Level 2' });
    expect(em.pick('Level 1')).toEqual({ ok: true, picked: 'Level 1' });
    expect(em.type('remember this')).toEqual({ ok: true, typed: 'remember this' });
    expect(em.state('Next')).toEqual({ found: true, text: 'Next', disabled: false });
    const r = await em.click('Next');
    expect(r).toEqual({ ok: true, clicked: 'Next' });
    expect(em.probe().screen).toBe('DONE');
    expect(em.probe().text).toContain('You chose l1');
  });

  test('complete produces the nfm_reply payload and closes the Flow', async () => {
    const done = [];
    const em = createEmulator(NAV, { flowId: 'f1', flowToken: 'tok', action: 'navigate', screen: 'PICK', onComplete: (r) => done.push(r) });
    await em.open(); em.pick('Level 1'); em.type('n'); await em.click('Next');
    const r = await em.click('Finish');
    expect(r.ok).toBe(true);
    expect(done).toEqual([{ flowId: 'f1', flowToken: 'tok', name: 'flow_f1', response_json: { level: 'l1', note: 'n' } }]);
    expect(em.isOpen()).toBe(false);
  });

  test('click on an OPTION\'s text selects it — the browser helper clicks whatever carries the text (lesson-plan.cjs drives lists this way)', async () => {
    const em = createEmulator(NAV, { flowId: 'f1', flowToken: 'tok', action: 'navigate', screen: 'PICK' });
    await em.open();
    expect(await em.click('Level 1')).toEqual({ ok: true, clicked: 'Level 1' });
    expect(em.state('Next')).toEqual({ found: true, text: 'Next', disabled: false });
    expect(await em.click('Level 2')).toEqual({ ok: false, err: 'DISABLED:Level 2' });
  });

  test('refuses a transition the routing model does not allow, and an unknown item, as harness errors', async () => {
    const bad = JSON.parse(JSON.stringify(NAV)); bad.routing_model.PICK = [];
    const em = createEmulator(bad, { flowId: 'f1', flowToken: 'tok', action: 'navigate', screen: 'PICK' });
    await em.open(); em.pick('Level 1');
    const r = await em.click('Next');
    expect(r).toEqual({ ok: false, err: 'ROUTING_REFUSED:PICK→DONE' });
    // a miss names what WAS on screen, so a failed run explains itself without a re-run
    expect(await em.click('Nope')).toEqual({ ok: false, err: 'NO_ITEM:Nope', seen: ['Level 1', 'Level 2', 'Note', 'Next'] });
    expect(em.pick('Level 9')).toEqual({ ok: false, err: 'OPTION_ABSENT:Level 9' });
  });

  test('click matches the text a teacher sees ANYWHERE on a list row — description and metadata too, as the browser does', async () => {
    // The K-5 lesson rows are titled "○ Memory Lane" and carry "Day 1 · p.2" in the description;
    // lesson-plan.cjs taps "Day 1", which the browser finds because it clicks any text on the row.
    const LIST = { version: '6.3', routing_model: { L: [] }, screens: [{ id: 'L', title: 'Lessons', terminal: true, layout: { type: 'SingleColumnLayout', children: [
      { type: 'NavigationList', name: 'lessons', 'list-items': '${data.items}' } ] } }] };
    const done = [];
    const em = createEmulator(LIST, { flowId: 'f2', flowToken: 'tok', action: 'navigate', screen: 'L', onComplete: (r) => done.push(r), data: { items: [
      { id: 'seg1', 'main-content': { title: '○ Memory Lane', description: 'Day 1 · p.2', metadata: 'All About Me' }, 'on-click-action': { name: 'complete', payload: { lesson: 'seg1' } } },
      { id: 'seg2', 'main-content': { title: '○ Journey Through the Text', description: 'Day 2 · p.3-4' }, 'on-click-action': { name: 'complete', payload: { lesson: 'seg2' } } } ] } });
    await em.open();
    expect(em.probe().items.map((i) => i.text)).toEqual(['○ Memory Lane', '○ Journey Through the Text']);   // probe shows titles, as the screen does
    // probe().text is what the browser's dialog innerText would be — the rows are part of it, so a
    // script asserting /Grade 1/ on the grade screen reads the same thing on both lanes (lesson-plan L10)
    expect(em.probe().text).toContain('○ Memory Lane');
    expect(em.probe().text).toContain('Day 2 · p.3-4');
    expect(await em.click('Day 2')).toEqual({ ok: true, clicked: '○ Journey Through the Text' });
    expect(done.map((d) => d.response_json)).toEqual([{ lesson: 'seg2' }]);
  });

  test('a Dropdown with an on-select-action submits on pick, its label is clickable as an "open", and option rows show their description', async () => {
    // The Teacher Training LEVEL_DETAIL screen: picking a module IS the submit (on-select-action
    // data_exchange), and the picker rows read "<title>" + "<course · ▶ Next up>" on the phone.
    const LD = { version: '6.3', routing_model: { LEVEL_DETAIL: ['SUCCESS'], SUCCESS: [] }, screens: [
      { id: 'LEVEL_DETAIL', title: 'Level', data: { module_list: { type: 'array', __example__: [] } }, layout: { type: 'SingleColumnLayout', children: [ { type: 'Form', name: 'f', children: [
        { type: 'Dropdown', name: 'module_id', label: 'Pick a module to watch', 'data-source': '${data.module_list}', 'on-select-action': { name: 'data_exchange', payload: { _action: 'open_module', module_id: '${form.module_id}' } } },
        { type: 'Footer', label: 'Back to home', 'on-click-action': { name: 'data_exchange', payload: { _action: 'back_home' } } } ] } ] } },
      { id: 'SUCCESS', title: 'Done', terminal: true, data: { message: { type: 'string', __example__: '' } }, layout: { type: 'SingleColumnLayout', children: [
        { type: 'TextBody', text: '${data.message}' }, { type: 'Footer', label: 'Close', 'on-click-action': { name: 'complete', payload: {} } } ] } } ] };
    const seen = []; const done = [];
    const transport = { exchange: async (url, req) => { seen.push(req); return { screen: 'SUCCESS', data: { message: 'Opening module…',
      extension_message_response: { params: { training_action: 'open_module', module_id: req.data.module_id } } } }; } };
    const em = createEmulator(LD, { flowId: 't1', flowToken: 'u:tt:1', action: 'navigate', screen: 'LEVEL_DETAIL', transport, endpointUrl: 'http://bot/api/flows/teacher-training', onComplete: (r) => done.push(r),
      data: { module_list: [ { id: '11', title: 'Classroom Rules', description: 'Course 1 · ✓ Passed' }, { id: '12', title: 'Entry & Exit Routines', description: 'Course 1 · ▶ Next up' }, { id: '13', title: 'Seating Plans', description: 'Course 2 · 🔒 Locked' } ] } });
    await em.open();
    const p = em.probe();
    expect(p.items.filter((i) => i.kind === 'option').map((i) => i.text)).toEqual(['Classroom Rules · Course 1 · ✓ Passed', 'Entry & Exit Routines · Course 1 · ▶ Next up', 'Seating Plans · Course 2 · 🔒 Locked']);
    expect(p.text).toContain('▶ Next up');
    expect(await em.click('Pick a module to watch')).toEqual({ ok: true, clicked: 'Pick a module to watch' });   // "opens" the picker, no state change
    expect(em.probe().screen).toBe('LEVEL_DETAIL');
    const r = em.pick('Entry & Exit Routines');
    expect(r).toEqual({ ok: true, picked: 'Entry & Exit Routines · Course 1 · ▶ Next up' });
    await em.settle();                                              // the on-select-action's exchange is async
    expect(seen).toEqual([{ version: '3.0', action: 'data_exchange', flow_token: 'u:tt:1', screen: 'LEVEL_DETAIL', data: { _action: 'open_module', module_id: '12' } }]);
    expect(em.probe().screen).toBe('SUCCESS');
    expect(await em.click('Close')).toEqual({ ok: true, clicked: 'Close' });
    expect(done).toEqual([{ flowId: 't1', flowToken: 'u:tt:1', name: 'flow_t1', response_json: { training_action: 'open_module', module_id: '12' } }]);
  });

  // Registration v5.1/v6 (whatsapp-flows rules 11 + 14): the endpoint's SUCCESS reply carries
  // extension_message_response and the Flow's own SUCCESS screen DECLARES it, so WhatsApp closes the Flow at once and
  // sends the params as the nfm_reply. Entering SUCCESS and taking the Done footer's payload instead dropped
  // full_name, language and identity: the welcome came in the wrong language with no "Is this you?" line
  // (bd-apnnh2.6.8). A SUCCESS that does not declare it (teacher training, above) is still entered.
  test('a SUCCESS reply with extension params closes at once when the SUCCESS screen declares them', async () => {
    const REG = { version: '7.0', routing_model: { TEACHING: ['SUCCESS'], SUCCESS: [] }, screens: [
      { id: 'TEACHING', title: 'Reg', data: {}, layout: { type: 'SingleColumnLayout', children: [ { type: 'Form', name: 'f', children: [
        { type: 'Footer', label: 'Finish', 'on-click-action': { name: 'data_exchange', payload: { form_rev: '6' } } } ] } ] } },
      { id: 'SUCCESS', title: 'Done', terminal: true, data: { t_done: { type: 'string', __example__: 'Done' },
        extension_message_response: { type: 'object', properties: { params: { type: 'object', properties: { identity: { type: 'string' } } } } } },
      layout: { type: 'SingleColumnLayout', children: [
        { type: 'Footer', label: '${data.t_done}', 'on-click-action': { name: 'complete', payload: { registration_action: 'complete' } } } ] } } ] };
    const done = [];
    const params = { registration_action: 'complete', flow_token: 'u:registration:1', language: 'en', identity: 'claimed' };
    const transport = { exchange: async () => ({ screen: 'SUCCESS', data: { t_done: 'Done', extension_message_response: { params } } }) };
    const em = createEmulator(REG, { flowId: 'r6', flowToken: 'u:registration:1', action: 'navigate', screen: 'TEACHING', transport, endpointUrl: 'http://bot/api/flows/registration', onComplete: (r) => done.push(r) });
    await em.open();
    expect(await em.click('Finish')).toMatchObject({ ok: true });
    expect(em.isOpen()).toBe(false);
    expect(done).toEqual([{ flowId: 'r6', flowToken: 'u:registration:1', name: 'flow_r6', response_json: params }]);
  });

  // The child-test check Flow (bd-s1oo0.6) lists the words Rumi heard wrong as a pre-ticked
  // ChipsSelector: untick = the child read it right. Meta's ChipsSelector is a multi-select with a
  // data-source and init-values, the same contract as CheckboxGroup; the emulator must model it or
  // the check Flow cannot be driven on the mock lane at all (bd-s1oo0.9).
  test('a ChipsSelector is a multi-select: init-values pre-tick chips, a pick toggles one, required counts an empty set', async () => {
    const chips = {
      version: '7.3',
      routing_model: { CHECK: [] },
      screens: [{ id: 'CHECK', title: 'Check', terminal: true, layout: { type: 'SingleColumnLayout', children: [
        { type: 'Form', name: 'f', 'init-values': { wrong: ['w1', 'w3'] }, children: [
          { type: 'ChipsSelector', name: 'wrong', label: 'Words read wrong', required: true,
            'data-source': [{ id: 'w1', title: 'kitab' }, { id: 'w2', title: 'qalam' }, { id: 'w3', title: 'ghar' }] },
          { type: 'Footer', label: 'Save', 'on-click-action': { name: 'complete', payload: { wrong: '${form.wrong}' } } },
        ] } ] } }],
    };
    const em = createEmulator(chips, { flowId: 'c1', flowToken: 'tok', action: 'navigate', screen: 'CHECK' });
    await em.open();
    const p = em.probe();
    expect(p.text).toContain('Words read wrong');
    expect(p.items.filter((i) => i.kind === 'option').map((i) => i.text)).toEqual(['kitab', 'qalam', 'ghar']);
    const ticked = () => em.probe().items.filter((i) => i.kind === 'option' && i.selected).map((i) => i.text);
    expect(ticked()).toEqual(['kitab', 'ghar']);
    expect(em.pick('kitab')).toEqual({ ok: true, picked: 'kitab' });      // untick
    expect(em.pick('qalam')).toEqual({ ok: true, picked: 'qalam' });      // tick
    expect(ticked()).toEqual(['qalam', 'ghar']);
    em.pick('ghar'); em.pick('qalam');
    expect(em.probe().items.find((i) => i.text === 'Save').disabled).toBe(true);   // required, now empty
  });

  test('a component it does not model is refused honestly, never faked', async () => {
    const pp = JSON.parse(JSON.stringify(NAV));
    pp.screens[0].layout.children[0].children.push({ type: 'ImageCarousel', name: 'pics', images: [] });
    const em = createEmulator(pp, { flowId: 'f1', flowToken: 'tok', action: 'navigate', screen: 'PICK' });
    await expect(em.open()).rejects.toThrow(/UNSUPPORTED_COMPONENT:ImageCarousel/);
  });
});

describe('flow-emulator: endpoint (data_exchange) Flow against the bot\'s own encryption', () => {
  let server, url, keys, seen;
  beforeAll(async () => {
    keys = enc.generateKeyPair();
    process.env.FLOW_PRIVATE_KEY = keys.privateKey;      // the bot side decrypts with this
    seen = [];
    // A stand-in for /api/flows/settings that speaks the REAL contract: processEncryptedRequest.
    server = http.createServer((req, res) => {
      let b = ''; req.on('data', (c) => { b += c; });
      req.on('end', async () => {
        try {
          const out = await enc.processEncryptedRequest(JSON.parse(b), async (d) => {
            seen.push(d);
            if (d.action === 'ping') return enc.handlePing();
            if (d.action === 'INIT') return { screen: 'SETTINGS_MAIN', data: { languages: [{ id: 'en', title: 'English' }, { id: 'ur', title: 'اردو (Urdu)' }],
              frameworks: [{ id: 'oecd', title: 'OECD 5D Framework' }, { id: 'hots', title: 'HOTS Framework' }], current_language: 'en', current_framework: 'oecd', info_text: 'Default for your region: OECD.' } };
            if (d.action === 'data_exchange' && d.screen === 'SETTINGS_MAIN') return { screen: 'SUCCESS', data: { confirmation_message: 'Your settings have been saved.',
              details_message: `Language: ${d.data.language} | Observation: ${d.data.observation_framework}`,
              extension_message_response: { params: { flow_token: d.flow_token, language: d.data.language, observation_framework: d.data.observation_framework } } } };
            return enc.createErrorResponse('unexpected');
          });
          res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end(out);
        } catch (e) { res.writeHead(500); res.end(JSON.stringify({ error: e.message })); }
      });
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    url = `http://127.0.0.1:${server.address().port}/api/flows/settings`;
  });
  afterAll(() => new Promise((r) => server.close(r)));

  test('the transport encrypts like the WhatsApp client and decrypts the flipped-IV response', async () => {
    const t = new FlowTransport({ publicKeyPem: keys.publicKey });
    const res = await t.exchange(url, { version: '3.0', action: 'ping' });
    expect(res).toEqual({ data: { status: 'active' } });
    expect(seen[seen.length - 1].action).toBe('ping');
  });

  test('INIT loads the first screen from the endpoint; init-values prefill the form; a data_exchange submit reaches SUCCESS with the completion params', async () => {
    const done = [];
    const em = createEmulator(SETTINGS, { flowId: 's1', flowToken: 'user-1:settings:1', action: 'data_exchange',
      transport: new FlowTransport({ publicKeyPem: keys.publicKey }), endpointUrl: url, onComplete: (r) => done.push(r) });
    await em.open();
    const p = em.probe();
    expect(p.screen).toBe('SETTINGS_MAIN');
    expect(p.text).toContain('Default for your region: OECD.');
    expect(p.items.map((i) => i.text)).toEqual(expect.arrayContaining(['English', 'اردو (Urdu)', 'OECD 5D Framework', 'HOTS Framework', 'Save Settings']));
    expect(em.state('Save Settings')).toEqual({ found: true, text: 'Save Settings', disabled: false });   // init-values satisfied `required`
    expect(em.pick('اردو (Urdu)')).toEqual({ ok: true, picked: 'اردو (Urdu)' });
    const r = await em.click('Save Settings');
    expect(r).toEqual({ ok: true, clicked: 'Save Settings' });
    const sent = seen[seen.length - 1];
    expect(sent).toMatchObject({ action: 'data_exchange', screen: 'SETTINGS_MAIN', flow_token: 'user-1:settings:1', data: { language: 'ur', observation_framework: 'oecd' } });
    expect(em.probe().screen).toBe('SUCCESS');
    expect(em.probe().text).toContain('Language: ur | Observation: oecd');
    await em.click('Done');
    expect(done).toEqual([{ flowId: 's1', flowToken: 'user-1:settings:1', name: 'flow_s1',
      response_json: { flow_token: 'user-1:settings:1', language: 'ur', observation_framework: 'oecd' } }]);
  });

  test('an endpoint error response is surfaced, not swallowed', async () => {
    const em = createEmulator(SETTINGS, { flowId: 's1', flowToken: 'user-1:settings:1', action: 'data_exchange',
      transport: new FlowTransport({ publicKeyPem: keys.publicKey }), endpointUrl: url });
    await em.open(); em.pick('English');
    // force the endpoint's error branch by driving from a screen the stub does not know
    em._debugSetScreen('SUCCESS');
    const r = await em.exchange({ anything: 1 });
    expect(r).toEqual({ ok: false, err: 'ENDPOINT_ERROR:unexpected' });
  });
});


// ── bd-kbo9h0.31.13: the /observe2 field form (Flow JSON 7.3) — expression If conditions, the media pickers,
//    a same-screen endpoint reply that refuses an answer, and the client's back button. ──
describe('flow-emulator: what the field form needs', () => {
  const { decryptMedia } = require('../../bot/shared/services/roster/roster-media');
  // A stand-in for WhatsApp's media CDN: put() stores the uploaded (encrypted) bytes and names an https URL.
  const cdn = () => { const store = new Map(); let n = 0; return { store, async put(buf) { const url = `https://cdn.test/m/${++n}`; store.set(url, Buffer.from(buf)); return url; } }; };
  const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');

  const FORM = {
    version: '7.3',
    routing_model: { ONE: ['TWO'], TWO: [] },
    screens: [
      { id: 'ONE', title: 'One', data: { error_messages: { type: 'object', __example__: {} } }, layout: { type: 'SingleColumnLayout', children: [
        { type: 'Form', name: 'f1', 'error-messages': '${data.error_messages}', children: [
          { type: 'TextInput', name: 'present', label: 'Children present', required: true },
          { type: 'RadioButtonsGroup', name: 'task', label: 'Did each child have a task?', required: true, 'data-source': [{ id: 'all', title: 'Every child had a task' }, { id: 'none', title: 'No work on their own' }] },
          { type: 'If', condition: "${form.task} != 'none'", then: [
            { type: 'RadioButtonsGroup', name: 'stuck', label: 'When the work got hard', required: true, 'data-source': [{ id: 'kept', title: 'Tried unasked, kept going' }] } ], else: [] },
          { type: 'If', condition: "${form.task} == 'all' && (${form.present} != '0' || !${data.strict})", then: [ { type: 'TextBody', text: 'Every child working' } ], else: [ { type: 'TextBody', text: 'Not everyone' } ] },
          { type: 'PhotoPicker', name: 'snaps', label: 'Optional photos', 'photo-source': 'camera_gallery', 'max-uploaded-photos': 2, 'max-file-size-kb': 1024 },
          { type: 'Footer', label: 'Part 1 done', 'on-click-action': { name: 'data_exchange', payload: { screen: 'ONE', present: '${form.present}', task: '${form.task}', stuck: '${form.stuck}', snaps: '${form.snaps}' } } } ] } ] } },
      { id: 'TWO', title: 'Two', terminal: true, data: {}, layout: { type: 'SingleColumnLayout', children: [
        { type: 'Form', name: 'f2', children: [
          { type: 'DocumentPicker', name: 'plan', label: 'The plan', 'min-uploaded-documents': 1, 'max-uploaded-documents': 2, 'max-file-size-kb': 1, 'allowed-mime-types': ['application/pdf', 'image/png'] },
          { type: 'Footer', label: 'Next', 'on-click-action': { name: 'data_exchange', payload: { screen: 'TWO', plan: '${form.plan}' } } } ] } ] } },
    ],
  };
  const endpoint = (reply) => { const seen = []; return { seen, transport: { exchange: async (url, req) => { seen.push(req); return reply(req); } } }; };

  test('an If with == / != / && / || / ! and parentheses is evaluated, not read as non-empty text', async () => {
    const em = createEmulator(FORM, { flowId: 'ff', flowToken: 'tok', action: 'navigate', screen: 'ONE', data: { strict: true } });
    await em.open();
    em.pick('No work on their own');
    let p = em.probe();
    expect(p.text).not.toContain('When the work got hard');            // != 'none' is false now
    expect(p.text).toContain('Not everyone');
    em.pick('Every child had a task'); em.type('0', { field: 'present' });
    p = em.probe();
    expect(p.text).toContain('When the work got hard');
    expect(p.text).toContain('Not everyone');                           // 'all' && ('0' != '0' || !true) → false
    em.type('30', { field: 'present' });
    expect(em.probe().text).toContain('Every child working');
  });

  test('an optional picker can be left empty: the footer is live and the payload carries no media', async () => {
    const { seen, transport } = endpoint(() => ({ screen: 'TWO', data: {} }));
    const em = createEmulator(FORM, { flowId: 'ff', flowToken: 'tok', action: 'navigate', screen: 'ONE', transport, endpointUrl: 'http://bot/x' });
    await em.open();
    const picker = em.probe().items.find((i) => i.name === 'snaps');
    expect(picker).toMatchObject({ kind: 'media', text: 'Optional photos', required: false, count: 0 });
    em.type('30', { field: 'present' }); em.pick('No work on their own');
    expect(em.state('Part 1 done')).toEqual({ found: true, text: 'Part 1 done', disabled: false });
    expect(await em.click('Part 1 done')).toEqual({ ok: true, clicked: 'Part 1 done' });
    expect(seen[0].data).toEqual({ screen: 'ONE', present: '30', task: 'none' });
  });

  test('a required picker holds the footer until a real file is attached, sent as WhatsApp\'s encrypted media the bot can decrypt', async () => {
    const host = cdn();
    const { seen, transport } = endpoint((req) => (req.screen === 'ONE' ? { screen: 'TWO', data: {} } : { data: { ok: true } }));
    const em = createEmulator(FORM, { flowId: 'ff', flowToken: 'tok', action: 'navigate', screen: 'ONE', transport, endpointUrl: 'http://bot/x' });
    await em.open(); em.type('30', { field: 'present' }); em.pick('No work on their own'); await em.click('Part 1 done');
    expect(em.probe().screen).toBe('TWO');
    expect(em.state('Next').disabled).toBe(true);                       // min-uploaded-documents: 1
    expect(await em.attach('plan', [{ data: PNG, fileName: 'plan.png', mime: 'image/png' }])).toEqual({ ok: false, err: 'NO_MEDIA_HOST:plan' });
    expect(await em.attach('plan', [{ data: Buffer.alloc(2048), fileName: 'big.pdf', mime: 'application/pdf' }], { host })).toEqual({ ok: false, err: 'TOO_LARGE:big.pdf' });
    expect(await em.attach('plan', [{ data: PNG, fileName: 'a.txt', mime: 'text/plain' }], { host })).toEqual({ ok: false, err: 'MIME_NOT_ALLOWED:text/plain' });
    expect(await em.attach('plan', [1, 2, 3].map((i) => ({ data: PNG, fileName: `p${i}.png`, mime: 'image/png' })), { host })).toEqual({ ok: false, err: 'TOO_MANY:3>2' });
    expect(await em.attach('nope', [{ data: PNG, fileName: 'p.png', mime: 'image/png' }], { host })).toEqual({ ok: false, err: 'NO_PICKER:nope' });
    expect(await em.attach('plan', [{ data: PNG, fileName: 'plan.png', mime: 'image/png' }], { host })).toEqual({ ok: true, attached: 1 });
    expect(em.state('Next').disabled).toBe(false);
    await em.click('Next');
    const sent = seen[seen.length - 1].data.plan;
    expect(sent).toHaveLength(1);
    expect(Object.keys(sent[0]).sort()).toEqual(['cdn_url', 'encryption_metadata', 'file_name', 'media_id']);
    expect(Object.keys(sent[0].encryption_metadata).sort()).toEqual(['encrypted_hash', 'encryption_key', 'hmac_key', 'iv', 'plaintext_hash']);
    expect(sent[0].cdn_url).toMatch(/^https:\/\/cdn\.test\//);
    // the bot's own decryption (sha256, HMAC, AES-256-CBC, plaintext hash) recovers the exact bytes
    const back = await decryptMedia(sent[0], { fetch: async (u) => host.store.get(u) });
    expect(back).toEqual({ mediaId: sent[0].media_id, fileName: 'plan.png', data: PNG });
  });

  test('a picker value is never put in a complete payload: WhatsApp delivers that media another way, not modelled', async () => {
    const host = cdn();
    const C = JSON.parse(JSON.stringify(FORM));
    C.screens[0].layout.children[0].children[5]['on-click-action'] = { name: 'complete', payload: { snaps: '${form.snaps}' } };
    const em = createEmulator(C, { flowId: 'ff', flowToken: 'tok', action: 'navigate', screen: 'ONE' });
    await em.open(); em.type('30', { field: 'present' }); em.pick('No work on their own');
    await em.attach('snaps', [{ data: PNG, fileName: 's.png', mime: 'image/png' }], { host });
    expect(await em.click('Part 1 done')).toEqual({ ok: false, err: 'PICKER_IN_COMPLETE_NOT_MODELLED:snaps' });
  });

  test('an endpoint reply to the SAME screen keeps what was typed and shows its error under the field', async () => {
    const { transport } = endpoint(() => ({ screen: 'ONE', data: { error_messages: { present: "Can't be more than 32." } } }));
    const em = createEmulator(FORM, { flowId: 'ff', flowToken: 'tok', action: 'navigate', screen: 'ONE', transport, endpointUrl: 'http://bot/x' });
    await em.open(); em.type('99', { field: 'present' }); em.pick('No work on their own');
    await em.click('Part 1 done');
    const p = em.probe();
    expect(p.screen).toBe('ONE');
    expect(p.errors).toEqual({ present: "Can't be more than 32." });
    expect(p.items.find((i) => i.name === 'present')).toMatchObject({ value: '99', error: "Can't be more than 32." });
    expect(p.text).toContain("Can't be more than 32.");
    expect(em.missing()).toEqual([]);
  });

  test('missing() names the required answers that hold the footer, by label', async () => {
    const em = createEmulator(FORM, { flowId: 'ff', flowToken: 'tok', action: 'navigate', screen: 'ONE' });
    await em.open(); em.type('30', { field: 'present' }); em.pick('Every child had a task');
    expect(em.missing()).toEqual(['When the work got hard']);
  });

  test('back() returns to the previous screen with its answers, as the client\'s back arrow does', async () => {
    const { transport } = endpoint(() => ({ screen: 'TWO', data: {} }));
    const em = createEmulator(FORM, { flowId: 'ff', flowToken: 'tok', action: 'navigate', screen: 'ONE', transport, endpointUrl: 'http://bot/x' });
    await em.open(); em.type('30', { field: 'present' }); em.pick('No work on their own'); await em.click('Part 1 done');
    expect(em.probe().screen).toBe('TWO');
    expect(em.back()).toEqual({ ok: true, screen: 'ONE' });
    const p = em.probe();
    expect(p.items.find((i) => i.name === 'present').value).toBe('30');
    expect(p.items.find((i) => i.text === 'No work on their own').selected).toBe(true);
    expect(em.back()).toEqual({ ok: false, err: 'NO_BACK:ONE' });
  });

  test('pick(title, { field }) picks in that field only, when two Dropdowns carry the same titles', async () => {
    const TWIN = { version: '7.3', routing_model: { A: [] }, screens: [{ id: 'A', title: 'A', terminal: true, layout: { type: 'SingleColumnLayout', children: [
      { type: 'Form', name: 'f', children: [
        { type: 'Dropdown', name: 'priority', label: 'Work on first', required: true, 'data-source': [{ id: 'C7', title: 'Real group work', description: 'Assigning and managing group work.' }] },
        { type: 'Dropdown', name: 'also_1', label: 'Also work on', required: false, 'data-source': [{ id: 'none', title: 'Nothing else' }, { id: 'C7', title: 'Real group work' }] },
        { type: 'Footer', label: 'Seal', 'on-click-action': { name: 'complete', payload: { p: '${form.priority}', a: '${form.also_1}' } } } ] } ] } }] };
    const em = createEmulator(TWIN, { flowId: 't', flowToken: 'tok', action: 'navigate', screen: 'A' });
    await em.open();
    expect(em.pick('Real group work', { field: 'also_1' })).toEqual({ ok: true, picked: 'Real group work' });
    const sel = () => em.probe().items.filter((i) => i.selected).map((i) => `${i.name}:${i.id}`);
    expect(sel()).toEqual(['also_1:C7']);
    expect(em.pick('Real group work', { field: 'nope' })).toEqual({ ok: false, err: 'OPTION_ABSENT:Real group work' });
    // exact matches the option's title even when the row also shows a description
    expect(em.pick('Real group work', { field: 'priority', exact: true })).toEqual({ ok: true, picked: 'Real group work · Assigning and managing group work.' });
    expect(sel()).toEqual(['priority:C7', 'also_1:C7']);
  });

  test('a SCREEN reply whose data carries its own `error` text is a screen (the field form refuses this way), not an endpoint error', async () => {
    const { transport } = endpoint(() => ({ screen: 'ONE', data: { error_messages: { present: 'Too many.' }, error: 'Too many.', has_error: true } }));
    const em = createEmulator(FORM, { flowId: 'ff', flowToken: 'tok', action: 'navigate', screen: 'ONE', transport, endpointUrl: 'http://bot/x' });
    await em.open(); em.type('99', { field: 'present' }); em.pick('No work on their own');
    expect(await em.click('Part 1 done')).toEqual({ ok: true, clicked: 'Part 1 done' });
    expect(em.probe().errors).toEqual({ present: 'Too many.' });
    // Meta's own error shape (no screen, error_message) is still surfaced
    const bad = endpoint(() => ({ data: { error: true, error_message: 'unexpected' } }));
    const em2 = createEmulator(FORM, { flowId: 'ff', flowToken: 'tok', action: 'navigate', screen: 'ONE', transport: bad.transport, endpointUrl: 'http://bot/x' });
    await em2.open(); em2.type('9', { field: 'present' }); em2.pick('No work on their own');
    expect(await em2.click('Part 1 done')).toEqual({ ok: false, err: 'ENDPOINT_ERROR:unexpected' });
  });

  test('missingFields() names each required answer still empty: its field name, label and type', async () => {
    const em = createEmulator(FORM, { flowId: 'ff', flowToken: 'tok', action: 'navigate', screen: 'ONE' });
    await em.open(); em.pick('Every child had a task');
    expect(em.missingFields()).toEqual([{ name: 'present', label: 'Children present', type: 'TextInput' }, { name: 'stuck', label: 'When the work got hard', type: 'RadioButtonsGroup' }]);
  });
});

