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

describe('mock-graph-api: media (Phase 2)', () => {
  const os = require('os'); const fs = require('fs'); const path = require('path');
  const fixture = () => { const p = path.join(os.tmpdir(), 'e2e-fixture-' + Date.now() + '.txt'); fs.writeFileSync(p, 'these are not lesson-plan notes'); return p; };

  test('the bot uploads bytes to /media, gets an id, and the send that references it is a doc reply with the bytes hashed', async () => {
    const boundary = 'xxBOUNDARYxx';
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="report.pdf"\r\nContent-Type: application/pdf\r\n\r\n`),
      Buffer.from('%PDF-1.4 fake'),
      Buffer.from(`\r\n--${boundary}\r\nContent-Disposition: form-data; name="messaging_product"\r\n\r\nwhatsapp\r\n--${boundary}--\r\n`),
    ]);
    const up = await fetch(`${base}/v21.0/${PH}/media`, { method: 'POST', headers: { 'Content-Type': 'multipart/form-data; boundary=' + boundary, Authorization: 'Bearer x' }, body });
    expect(up.status).toBe(200);
    const { id } = await up.json();
    expect(id).toMatch(/^media\.mock\./);
    const r = await post(`/v21.0/${PH}/messages`, { messaging_product: 'whatsapp', to: '923000000001', type: 'document', document: { id, filename: 'report.pdf', caption: 'Your coaching report' } });
    expect(r.status).toBe(200);
    const { items } = await get('/outbox');
    expect(items[0]).toMatchObject({ type: 'document', txt: 'Your coaching report', doc: true, img: false, audio: false, pdf: true });
    expect(items[0].media).toMatchObject({ id, filename: 'report.pdf', bytes: 13, mime: 'application/pdf' });
    expect(items[0].media.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  test('an image sent by link and an audio sent by id carry the flags the CDP reader would set', async () => {
    await post(`/v21.0/${PH}/messages`, { messaging_product: 'whatsapp', to: '923000000001', type: 'image', image: { link: 'https://cdn.example/hero.png', caption: 'Hero' } });
    await post(`/v21.0/${PH}/messages`, { messaging_product: 'whatsapp', to: '923000000001', type: 'audio', audio: { id: 'media.mock.none' } });
    const { items } = await get('/outbox');
    expect(items[0]).toMatchObject({ type: 'image', txt: 'Hero', img: true, media: { link: 'https://cdn.example/hero.png' } });
    expect(items[1]).toMatchObject({ type: 'audio', txt: '', audio: true });
  });

  test('an audio sent with voice:true is recorded as a voice message; without it, as an audio file', async () => {
    // WhatsApp renders a voice message (waveform + playback-speed control) only when the send says
    // voice:true; the drivers assert on this flag, so the mock must carry it through.
    await post(`/v21.0/${PH}/messages`, { messaging_product: 'whatsapp', to: '923000000001', type: 'audio', audio: { id: 'media.mock.a', voice: true } });
    await post(`/v21.0/${PH}/messages`, { messaging_product: 'whatsapp', to: '923000000001', type: 'audio', audio: { id: 'media.mock.b' } });
    const { items } = await get('/outbox');
    expect(items[0]).toMatchObject({ type: 'audio', audio: true, voice: true });
    expect(items[1]).toMatchObject({ type: 'audio', audio: true, voice: false });
  });

  test('a registered file is served back the way Meta does: GET /<id> → metadata with a url, GET url → the bytes', async () => {
    const p = fixture();
    const reg = await fetch(`${base}/media/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: p, mime: 'text/plain' }) });
    expect(reg.status).toBe(200);
    const { id, bytes } = await reg.json();
    expect(bytes).toBe(31);
    const meta = await (await fetch(`${base}/v21.0/${id}`, { headers: { Authorization: 'Bearer x' } })).json();
    expect(meta).toMatchObject({ id, mime_type: 'text/plain', file_size: 31 });
    expect(meta.url).toBe(`${base}/media/${id}/bytes`);
    const dl = await fetch(meta.url, { headers: { Authorization: 'Bearer x' } });
    expect(dl.status).toBe(200);
    expect(await dl.text()).toBe('these are not lesson-plan notes');
    expect((await fetch(`${base}/v21.0/media.mock.nope`)).status).toBe(404);
  });
});

describe('mock-graph-api: inbound injection', () => {
  let bot, received, botUrl;
  beforeAll(async () => {
    received = [];
    bot = http.createServer((req, res) => {
      let b = ''; req.on('data', (c) => { b += c; });
      req.on('end', () => { received.push({ url: req.url, body: JSON.parse(b) }); res.writeHead(200); res.end('EVENT_RECEIVED'); });
    });
    await new Promise((r) => bot.listen(0, '127.0.0.1', r));
    botUrl = 'http://127.0.0.1:' + bot.address().port;
  });
  afterAll(() => new Promise((r) => bot.close(r)));

  test('POST /inject forwards a text webhook to the bot with the bot\'s phone_number_id', async () => {
    const api2 = createMockGraphApi({ phoneNumberId: PH, botUrl });
    const port = await api2.listen(0);
    try {
      const r = await fetch(`http://127.0.0.1:${port}/inject`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'text', from: '923000000001', text: '/menu' }) });
      expect(r.status).toBe(200);
      const j = await r.json();
      expect(j).toMatchObject({ ok: true, status: 200 });
      expect(j.messageId).toMatch(/^sim_/);
      expect(received).toHaveLength(1);
      expect(received[0].url).toBe('/webhook');
      const msg = received[0].body.entry[0].changes[0].value;
      expect(msg.metadata.phone_number_id).toBe(PH);
      expect(msg.messages[0].text.body).toBe('/menu');
      expect(msg.messages[0].from).toBe('923000000001');
    } finally { await api2.close(); }
  });

  test('POST /inject kind=document reads a local file, registers it, and forwards a document message the handler can download', async () => {
    received.length = 0;
    const os = require('os'); const fs = require('fs'); const path = require('path');
    const p = path.join(os.tmpdir(), 'notes-' + Date.now() + '.txt'); fs.writeFileSync(p, 'staff meeting notes');
    const api2 = createMockGraphApi({ phoneNumberId: PH, botUrl });
    const port = await api2.listen(0);
    try {
      const r = await fetch(`http://127.0.0.1:${port}/inject`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'document', from: '923000000001', path: p, mime: 'text/plain' }) });
      const j = await r.json();
      expect(j.ok).toBe(true);
      expect(j.mediaId).toMatch(/^media\.mock\./);
      const m = received[0].body.entry[0].changes[0].value.messages[0];
      expect(m.type).toBe('document');
      expect(m.document).toMatchObject({ id: j.mediaId, mime_type: 'text/plain', filename: path.basename(p), file_size: 19 });
      const meta = await (await fetch(`http://127.0.0.1:${port}/v21.0/${j.mediaId}`)).json();
      expect(meta.file_size).toBe(19);
    } finally { await api2.close(); }
  });

  test('POST /inject kind=sticker forwards a sticker message (training T98: "a sticker gets no reply at all")', async () => {
    received.length = 0;
    const os = require('os'); const fs = require('fs'); const path = require('path');
    const p = path.join(os.tmpdir(), 'sticker-' + Date.now() + '.webp'); fs.writeFileSync(p, 'RIFFxxxxWEBP');
    const api2 = createMockGraphApi({ phoneNumberId: PH, botUrl });
    const port = await api2.listen(0);
    try {
      const r = await fetch(`http://127.0.0.1:${port}/inject`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'sticker', from: '923000000001', path: p }) });
      const j = await r.json();
      expect(j.ok).toBe(true);
      const m = received[0].body.entry[0].changes[0].value.messages[0];
      expect(m.type).toBe('sticker');
      expect(m.sticker).toMatchObject({ id: j.mediaId, mime_type: 'image/webp', animated: false });
    } finally { await api2.close(); }
  });

  test('POST /inject kind=flow forwards a Flow completion (nfm_reply) with the response_json', async () => {
    received.length = 0;
    const api2 = createMockGraphApi({ phoneNumberId: PH, botUrl });
    const port = await api2.listen(0);
    try {
      const r = await fetch(`http://127.0.0.1:${port}/inject`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'flow', from: '923000000001', flowId: '777', response_json: { flow_token: 'u:settings:1', language: 'en' } }) });
      expect((await r.json()).ok).toBe(true);
      const m = received[0].body.entry[0].changes[0].value.messages[0];
      expect(m.interactive.type).toBe('nfm_reply');
      expect(m.interactive.nfm_reply.name).toBe('flow_777');
      expect(JSON.parse(m.interactive.nfm_reply.response_json)).toEqual({ flow_token: 'u:settings:1', language: 'en' });
    } finally { await api2.close(); }
  });

  test('POST /inject kind=list forwards a list_reply', async () => {
    received.length = 0;
    const api2 = createMockGraphApi({ phoneNumberId: PH, botUrl });
    const port = await api2.listen(0);
    try {
      await fetch(`http://127.0.0.1:${port}/inject`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'list', from: '923000000001', id: 'row3', title: 'Ask Anything' }) });
      const m = received[0].body.entry[0].changes[0].value.messages[0];
      expect(m.interactive.list_reply).toEqual({ id: 'row3', title: 'Ask Anything' });
    } finally { await api2.close(); }
  });

  test('GET /health reports the outbox position and the bot it forwards to', async () => {
    const h = await get('/health');
    expect(h.ok).toBe(true);
    expect(h.seq).toBe(0);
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
