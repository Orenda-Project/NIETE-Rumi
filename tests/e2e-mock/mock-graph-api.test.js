/**
 * mock-graph-api — the smallest stand-in for Meta's Graph API the local E2E lane needs.
 *
 * Phase 1 scope (menu / language / status): text and interactive sends only. It records
 * every outbound payload as a normalized "outbox" item shaped like the WhatsApp Web reply the
 * CDP runner reads (txt = header+body+footer lines, btns = button titles or the list opener),
 * validates the Meta field caps in CODE POINTS and rejects like Meta would, and forges
 * inbound webhooks to the bot on request. It does not render Flows and never pretends to.
 *
 * Red-first: fails on develop — the module does not exist.
 */
const http = require('http');
const { createMockGraphApi } = require('../../bot/scripts/e2e/mock-graph-api');

const PH = 'ph-1';
let api, base;

const post = (path, body) => fetch(base + path, {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer x' },
  body: JSON.stringify(body),
});
const get = async (path) => (await fetch(base + path)).json();
const text = (body, to = '923000000001') => ({ messaging_product: 'whatsapp', to, type: 'text', text: { body } });
const buttons = (body, titles, extra = {}) => ({
  messaging_product: 'whatsapp', to: '923000000001', type: 'interactive',
  interactive: { type: 'button', body: { text: body }, ...extra,
    action: { buttons: titles.map((t, i) => ({ type: 'reply', reply: { id: 'b' + i, title: t } })) } },
});
const list = (header, body, footer, button, rows) => ({
  messaging_product: 'whatsapp', to: '923000000001', type: 'interactive',
  interactive: { type: 'list', header: { type: 'text', text: header }, body: { text: body }, footer: { text: footer },
    action: { button, sections: [{ title: 'Features', rows: rows.map((r, i) => ({ id: 'row' + i, title: r })) }] } },
});

beforeAll(async () => {
  api = createMockGraphApi({ phoneNumberId: PH });
  const port = await api.listen(0);
  base = 'http://127.0.0.1:' + port;
});
afterAll(async () => { await api.close(); });
beforeEach(async () => { await post('/reset', {}); });

describe('mock-graph-api: sends', () => {
  test('a text send answers like Meta and lands in the outbox normalized', async () => {
    const r = await post(`/v21.0/${PH}/messages`, text('hello teacher'));
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.messages[0].id).toMatch(/^wamid\.mock\./);
    const out = await get('/outbox');
    expect(out.items).toHaveLength(1);
    expect(out.items[0]).toMatchObject({ seq: 1, to: '923000000001', type: 'text', txt: 'hello teacher', btns: [] });
  });

  test('an interactive list is read the way WhatsApp Web shows it: header+body+footer text, the opener as the button, the rows', async () => {
    await post(`/v21.0/${PH}/messages`, list("Here's what I can do!", 'Pick one', 'Managed by NIETE', 'View Features',
      ['Teacher Training', 'Lesson Plans', 'Classroom Coaching', 'Ask Anything']));
    const { items } = await get('/outbox');
    expect(items[0].type).toBe('interactive.list');
    expect(items[0].txt.split('\n')[0]).toBe("Here's what I can do!");
    expect(items[0].txt).toContain('Managed by NIETE');
    expect(items[0].btns).toEqual(['View Features']);
    expect(items[0].list.rows.map((r) => r.title)).toEqual(['Teacher Training', 'Lesson Plans', 'Classroom Coaching', 'Ask Anything']);
    expect(items[0].list.rows[3].id).toBe('row3');
  });

  test('reply buttons become btns in order', async () => {
    await post(`/v21.0/${PH}/messages`, buttons('Analyze this?', ['Yes, analyze', 'No']));
    const { items } = await get('/outbox');
    expect(items[0].type).toBe('interactive.button');
    expect(items[0].btns).toEqual(['Yes, analyze', 'No']);
    expect(items[0].raw.interactive.type).toBe('button');
  });

  test('the outbox pages by seq and filters by recipient', async () => {
    await post(`/v21.0/${PH}/messages`, text('one', '923000000001'));
    await post(`/v21.0/${PH}/messages`, text('two', '923000000002'));
    await post(`/v21.0/${PH}/messages`, text('three', '923000000001'));
    const all = await get('/outbox');
    expect(all.items.map((i) => i.txt)).toEqual(['one', 'two', 'three']);
    expect(all.last).toBe(3);
    const after = await get('/outbox?after=1&to=923000000001');
    expect(after.items.map((i) => i.txt)).toEqual(['three']);
  });

  test('reactions and read/typing signals are acknowledged but never become outbox replies', async () => {
    // WhatsApp Web shows neither as a message row; the CDP reader never sees them. The first live
    // mock run picked a reaction up as "the reply" and M01 read an empty header (2026-09-07).
    let r = await post(`/v21.0/${PH}/messages`, { messaging_product: 'whatsapp', to: '923000000001', type: 'reaction', reaction: { message_id: 'sim_1', emoji: '👍' } });
    expect(r.status).toBe(200);
    r = await post(`/v21.0/${PH}/messages`, { messaging_product: 'whatsapp', status: 'read', message_id: 'sim_1', typing_indicator: { type: 'text' } });
    expect(r.status).toBe(200);
    await post(`/v21.0/${PH}/messages`, text('the actual reply'));
    const { items } = await get('/outbox');
    expect(items.map((i) => i.txt)).toEqual(['the actual reply']);
    expect(items[0].seq).toBe(1);
    const h = await get('/health');
    expect(h.signals).toBe(2);
  });

  test('signals are kept in their own log, so a driver can read a reaction on a tap (bd-kbo9h0.31.5)', async () => {
    // training T94/T98/T99 assert "a ✅ appears on the child's tap", "a ✍️ appears on that voice note", "no
    // typing… before the 👌". Counting signals cannot say WHICH message got WHICH emoji; the log can. It
    // stays out of /outbox (the test above), and carries the outbox seq it followed so order is readable.
    await post('/reset', {});
    await post(`/v21.0/${PH}/messages`, text('Question 1'));
    await post(`/v21.0/${PH}/messages`, { messaging_product: 'whatsapp', status: 'read', message_id: 'sim_7', typing_indicator: { type: 'text' } });
    await post(`/v21.0/${PH}/messages`, { messaging_product: 'whatsapp', recipient_type: 'individual', to: '923000000009', type: 'reaction', reaction: { message_id: 'sim_8', emoji: '✅' } });
    await post(`/v21.0/${PH}/messages`, { messaging_product: 'whatsapp', status: 'read', message_id: 'sim_9' });
    const all = await get('/signals');
    expect(all.items.map((s) => [s.kind, s.message_id, s.emoji || null, s.afterSeq])).toEqual([
      ['typing', 'sim_7', null, 1], ['reaction', 'sim_8', '✅', 1], ['read', 'sim_9', null, 1],
    ]);
    expect(all.items[1].to).toBe('923000000009');
    const mine = await get('/signals?to=923000000009');
    expect(mine.items.map((s) => s.emoji)).toEqual(['✅']);
    expect((await get('/signals?after=2')).items.map((s) => s.kind)).toEqual(['read']);
    expect((await get('/outbox')).items.map((i) => i.txt)).toEqual(['Question 1']);
    await post('/reset', {});
    expect((await get('/signals')).items).toEqual([]);
  });

  test('a send to a phone_number_id that is not the bot\'s is refused', async () => {
    const r = await post('/v21.0/other/messages', text('x'));
    expect(r.status).toBe(400);
  });
});

describe('mock-graph-api: Meta field caps, in code points', () => {
  test('a 61-code-point footer is rejected with the field named, like Meta would', async () => {
    const r = await post(`/v21.0/${PH}/messages`, list('h', 'b', 'x'.repeat(61), 'Open', ['a']));
    expect(r.status).toBe(422);
    const j = await r.json();
    expect(j.error.code).toBe('E2E_CAP');
    expect(j.error.field).toBe('footer');
    expect(j.error.limit).toBe(60);
    expect(j.error.actual).toBe(61);
    expect((await get('/outbox')).items).toHaveLength(0);
  });

  test('a 60-code-point Urdu footer passes even though it is far more than 60 bytes', async () => {
    const footer = 'ک'.repeat(60);
    expect(Buffer.byteLength(footer)).toBeGreaterThan(60);
    const r = await post(`/v21.0/${PH}/messages`, list('h', 'b', footer, 'Open', ['a']));
    expect(r.status).toBe(200);
  });

  test('a 21-code-point button title is rejected', async () => {
    const r = await post(`/v21.0/${PH}/messages`, buttons('b', ['y'.repeat(21)]));
    expect(r.status).toBe(422);
    expect((await r.json()).error.field).toBe('button');
  });

  test('a 25-code-point list row title and an 11th row are rejected', async () => {
    let r = await post(`/v21.0/${PH}/messages`, list('h', 'b', 'f', 'Open', ['r'.repeat(25)]));
    expect(r.status).toBe(422);
    expect((await r.json()).error.field).toBe('row.title');
    r = await post(`/v21.0/${PH}/messages`, list('h', 'b', 'f', 'Open', Array.from({ length: 11 }, (_, i) => 'row ' + i)));
    expect(r.status).toBe(422);
    expect((await r.json()).error.field).toBe('rows');
  });
});

// (the media and inbound-injection suites of the sandbox mock are not promoted: staging's mock predates the voice
// flag and the document/flow/list inject kinds they describe)

describe('mock-graph-api: an example.invalid media link in an interactive HEADER is refused too (bd-1r3k2h)', () => {
  // A question card rides the picker as the interactive message's header image (video-quiz-render
  // CARD_RIDES_THE_PICKER); the T42 "unsendable question" seed points that card at example.invalid.
  // Meta fetches a header link before it sends, exactly as it does a top-level one.
  const withHeader = (link) => buttons('Tap A, B or C', ['A', 'B', 'C'], { header: { type: 'image', image: { link } } });
  test('a header image on example.invalid fails the send with Meta\'s media error', async () => {
    const r = await post(`/v21.0/${PH}/messages`, withHeader('https://example.invalid/qa-missing-card.png'));
    expect(r.status).toBe(400);
    expect((await r.json()).error.code).toBe(131053);
    expect((await get('/outbox')).items).toHaveLength(0);
  });
  test('a header image on any other host sends as before', async () => {
    const r = await post(`/v21.0/${PH}/messages`, withHeader('https://cdn.example/card.png'));
    expect(r.status).toBe(200);
    expect((await get('/outbox')).items).toHaveLength(1);
  });
});

describe('mock-graph-api: an example.invalid media link in an interactive HEADER is refused too (bd-1r3k2h)', () => {
  // A question card rides the picker as the interactive message's header image (video-quiz-render
  // CARD_RIDES_THE_PICKER); the T42 "unsendable question" seed points that card at example.invalid.
  // Meta fetches a header link before it sends, exactly as it does a top-level one.
  const withHeader = (link) => buttons('Tap A, B or C', ['A', 'B', 'C'], { header: { type: 'image', image: { link } } });
  test('a header image on example.invalid fails the send with Meta\'s media error', async () => {
    const r = await post(`/v21.0/${PH}/messages`, withHeader('https://example.invalid/qa-missing-card.png'));
    expect(r.status).toBe(400);
    expect((await r.json()).error.code).toBe(131053);
    expect((await get('/outbox')).items).toHaveLength(0);
  });
  test('a header image on any other host sends as before', async () => {
    const r = await post(`/v21.0/${PH}/messages`, withHeader('https://cdn.example/card.png'));
    expect(r.status).toBe(200);
    expect((await get('/outbox')).items).toHaveLength(1);
  });
});

describe('mock-graph-api: a scripted send refusal (bd-kbo9h0.31.22)', () => {
  // Scenarios are about what the bot does when WhatsApp REFUSES a send: "when the 🙏 cannot be sent, the bot sends
  // the thanks as text" (COA72/73/76), "when WhatsApp refuses the list twice" (OBS160), "a failed report send"
  // (OBS28). The lane could not make a send fail except through an example.invalid media link. POST /refuse arms N
  // refusals for sends matching {kind, to, type, interactive}; each is answered with Meta's error shape and never
  // reaches the outbox or the signal log.
  const reaction = (to = '923000000001', emoji = '🙏') => ({ messaging_product: 'whatsapp', to, type: 'reaction', reaction: { message_id: 'wamid.in.1', emoji } });
  test('an armed reaction refusal fails exactly `times` reactions, then reactions succeed again', async () => {
    const arm = await post('/refuse', { kind: 'reaction', times: 1 });
    expect(arm.status).toBe(200);
    const r1 = await post(`/v21.0/${PH}/messages`, reaction());
    expect(r1.status).toBe(500);
    expect((await r1.json()).error.code).toBe(131000);
    expect((await get('/signals')).items).toEqual([]);
    const r2 = await post(`/v21.0/${PH}/messages`, reaction());
    expect(r2.status).toBe(200);
    expect((await get('/signals')).items.map((s) => s.emoji)).toEqual(['🙏']);
    expect((await get('/refuse')).items).toEqual([]);
  });
  test('a reaction refusal can name its emoji, so the receipt 👍 still goes and only the acknowledgement is refused', async () => {
    await post('/refuse', { kind: 'reaction', emoji: '🙏', times: 1 });
    expect((await post(`/v21.0/${PH}/messages`, reaction('923000000001', '👍'))).status).toBe(200);
    expect((await post(`/v21.0/${PH}/messages`, reaction('923000000001', '🙏'))).status).toBe(500);
    expect((await post(`/v21.0/${PH}/messages`, reaction('923000000001', '🙏'))).status).toBe(200);
    expect((await get('/signals')).items.map((s) => s.emoji)).toEqual(['👍', '🙏']);
  });
  test('a message refusal matches on type and interactive kind, and leaves other sends alone', async () => {
    await post('/refuse', { kind: 'message', type: 'interactive', interactive: 'list', times: 2, code: 131000, status: 500 });
    const t = await post(`/v21.0/${PH}/messages`, text('still fine'));
    expect(t.status).toBe(200);
    const b = await post(`/v21.0/${PH}/messages`, buttons('Pick', ['A']));
    expect(b.status).toBe(200);
    for (let i = 0; i < 2; i++) {
      const l = await post(`/v21.0/${PH}/messages`, list('H', 'B', 'F', 'Open', ['x']));
      expect(l.status).toBe(500);
    }
    expect((await post(`/v21.0/${PH}/messages`, list('H', 'B', 'F', 'Open', ['x']))).status).toBe(200);
    const out = await get('/outbox');
    expect(out.items.map((i) => i.type)).toEqual(['text', 'interactive.button', 'interactive.list']);
    expect((await get('/refuse')).refused).toBe(2);
  });
  test('`to` scopes a refusal to one recipient; {clear:true} and /reset disarm it', async () => {
    await post('/refuse', { kind: 'message', to: '923000000002', times: 5 });
    expect((await post(`/v21.0/${PH}/messages`, text('to someone else'))).status).toBe(200);
    expect((await post(`/v21.0/${PH}/messages`, text('to two', '923000000002'))).status).toBe(500);
    await post('/refuse', { clear: true });
    expect((await post(`/v21.0/${PH}/messages`, text('to two', '923000000002'))).status).toBe(200);
    await post('/refuse', { kind: 'message', times: 1 });
    await post('/reset', {});
    expect((await post(`/v21.0/${PH}/messages`, text('after reset'))).status).toBe(200);
  });
});
