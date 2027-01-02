'use strict';
/** What a log line may not hold once LOG_PRIVACY is on. Numbers and names here are made up. */
const Privacy = require('../../bot/shared/utils/log-privacy');
const { clean, cleanText, phoneRef, isOn, said } = Privacy;

const KEY = 'k'.repeat(40);
const env = { ...process.env };
beforeEach(() => { process.env.LOG_PRIVACY = 'on'; process.env.WEB_QUIZ_KID_KEY = KEY; });
afterAll(() => { process.env = env; });

describe('the switch', () => {
  test.each([['on', true], ['ON', true], ['true', true], [' on ', true], ['off', false], ['false', false], ['', false], ['yes please', false], [undefined, false]])('LOG_PRIVACY=%s → %s', (value, want) => {
    if (value === undefined) delete process.env.LOG_PRIVACY; else process.env.LOG_PRIVACY = value;
    expect(isOn()).toBe(want);
  });
});

describe('phone numbers', () => {
  const ref = () => phoneRef('923001234567');
  test('become a reference that stays the same, however the number is written', () => {
    expect(ref()).toMatch(/^ph_[0-9a-f]{12}$/);
    for (const n of ['923001234567', '+923001234567', '00923001234567', '03001234567', '0300-1234567', '0300 1234567', '+92 300 1234567']) expect(cleanText(`Message received from ${n}: text`)).toBe(`Message received from ${ref()}: text`);
    expect(phoneRef('923001234568')).not.toBe(ref());
  });
  test('the reference depends on the key; with no key there is none', () => {
    const was = ref();
    process.env.WEB_QUIZ_KID_KEY = 'z'.repeat(40);
    expect(ref()).not.toBe(was);
    for (const k of ['', 'short']) { process.env.WEB_QUIZ_KID_KEY = k; expect(cleanText('to 923001234567')).toBe('to [phone]'); }
  });
  test('in any field, at any depth, as text or as a number', () => {
    const out = clean({ phoneNumber: '923001234567', fullMessage: { from: '923001234567', context: { from: '923001234567' } }, response: { contacts: [{ input: '923001234567', wa_id: '923001234567' }] }, n: 923001234567, audioUrl: 'https://files.example/audio/923001234567/a.ogg' });
    expect(JSON.stringify(out)).not.toMatch(/3001234567/);
    expect(out.response.contacts[0]).toEqual({ input: ref(), wa_id: ref() });
    expect(out.audioUrl).toBe(`https://files.example/audio/${ref()}/a.ogg`);
  });
  test.each(['phone', 'phoneNumber', 'phone_number', 'from', 'to', 'recipientId', 'wa_id', 'recipient'])('a number from another country in %s', (field) => {
    expect(clean({ [field]: '971501234567' })[field]).toMatch(/^ph_/);
  });
  test('a WhatsApp message id carries the number; it loses it and still tells messages apart', () => {
    const id = (phone, tail) => 'wamid.' + Buffer.concat([Buffer.from([0x1c, 0x18, phone.length]), Buffer.from(phone), Buffer.from([0x15, 2, 0, 0x11, 0x18, 0x12]), Buffer.from(tail), Buffer.from([0])]).toString('base64');
    const a = clean({ messageId: id('923001234567', '3EB0A1B2C3D4E5F6') }).messageId;
    expect(a).toMatch(/^wamid\./);
    expect(Buffer.from(a.slice(6), 'base64').toString('latin1')).not.toMatch(/\d{7}/);
    expect(a).not.toBe(clean(id('923001234567', '3EB0A1B2C3D4E5F7')));
    expect(a).toBe(clean(id('923001234567', '3EB0A1B2C3D4E5F6')));
  });
  test('an identity card number and an e-mail address', () => {
    expect(cleanText('61101-1234567-1, a.b@example.com')).toBe('[id card], [email]');
  });
  test('what only looks like a number stays', () => {
    const line = { time: '2027-01-01T18:22:50.123Z', at: 1767291770123, ms: 92300, id: '6f413430-b00b-4a84-a070-3b193ef9bca6', key: 'kf92/3001234567890123456.ogg', bytes: 923001234567890, cost: 0.0123 };
    expect(clean(line)).toEqual(line);
  });
});

describe('what people said or wrote', () => {
  test.each(['textSample', 'transcriptSample', 'transcription', 'transcript', 'question', 'priorFeedback', 'body', 'caption', 'description', 'title', 'topic', 'response', 'transcript_text', 'answer'])('%s: only its length', (field) => {
    expect(clean({ a: { [field]: 'Good morning class' } }).a[field]).toBe('[18 characters]');
  });
  test.each(['transcriptionPreview', 'rawEnhancedAnalysisPreview', 'lessonPlanExcerpt', 'lesson_plan_excerpt', 'sample'])('%s, a piece of a longer text: only its length', (field) => {
    expect(clean({ [field]: 'Good morning class', sampleRate: 16000 })).toEqual({ [field]: '[18 characters]', sampleRate: 16000 });
    expect(clean({ [field]: 0.4 })[field]).toBe(0.4);
  });
  test('inside one of our own sentences: said() is its length, and the words themselves while off', () => {
    expect(`Processing TEXT message: ${said('Zarneen Testwala')}`).toBe('Processing TEXT message: [16 characters]');
    expect([said(''), said(null), said(undefined)]).toEqual(['', null, undefined]);
    process.env.LOG_PRIVACY = 'off';
    expect(said('Zarneen Testwala')).toBe('Zarneen Testwala');
  });
  test('a field of that name that holds more than text is read through', () => {
    expect(clean({ response: { status: 'sent', text: { body: 'hello there' } }, transcript: null, question: 3 })).toEqual({ response: { status: 'sent', text: { body: '[11 characters]' } }, transcript: null, question: 3 });
  });
  test('Urdu, Arabic or Hindi words anywhere: how many', () => {
    expect(cleanText('no quote found: آج ہم اسم پڑھیں گے، ٹھیک ہے؟ (turn 3)')).toBe('no quote found: [7 words] (turn 3)');
    expect(clean({ reason: 'मुझे लेसन' }).reason).toBe('[2 words]');
  });
  test('a longer quotation inside an English sentence', () => {
    expect(cleanText('moment 2: quote "please open your books now" is not in the text')).toBe('moment 2: quote "[5 words]" is not in the text');
    expect(cleanText("status 'sent' for template \"lesson_ready\"")).toBe("status 'sent' for template \"lesson_ready\"");
  });
  test('quotations are told apart from the words between them', () => {
    expect(cleanText('moment "a" was dropped because nobody said it, "b" was kept')).toBe('moment "a" was dropped because nobody said it, "b" was kept');
  });
  test('a date range is not a phone number', () => {
    const range = { from: '2027-01-01', to: '2027-01-31' };
    expect(clean(range)).toEqual(range);
  });
  test('JSON inside a text: its fields follow the same rules', () => {
    expect(cleanText('400 {"to":"971501234567","text":"Good morning class","code":131000}')).toMatch(/^400 \{"to":"ph_[0-9a-f]{12}","text":"\[18 characters\]","code":131000\}$/);
  });
  test('our own words stay', () => {
    const line = { level: 'info', msg: 'Transcription completed (no diarization)', reason: 'the plan has no must-happen move', event: 'coaching.session.completed', model: 'gemini-3.7-flash', status: 'completed' };
    expect(clean(line)).toEqual(line);
  });
});

describe('names of people', () => {
  test.each(['teacherName', 'teacher_name', 'firstName', 'first_name', 'studentName', 'student_name', 'childName', 'fatherName', 'observerName', 'fullName', 'displayName', 'coachName', 'teacherFirstName', 'student_name_urdu'])('%s', (field) => {
    expect(clean({ [field]: 'Zarneen Testwala' })[field]).toBe('[name]');
  });
  test('`name` only where it is a person\'s', () => {
    expect(clean({ contacts: [{ profile: { name: 'Zarneen' } }], user: { name: 'Zarneen', id: 'u1' }, err: { name: 'TypeError', message: 'x' }, flow: { name: 'Registration v4' } }))
      .toEqual({ contacts: [{ profile: { name: '[name]' } }], user: { name: '[name]', id: 'u1' }, err: { name: 'TypeError', message: 'x' }, flow: { name: 'Registration v4' } });
  });
  test('an address on the internet', () => {
    expect(clean({ ip: '203.0.113.9', req: { ip: '::1' }, counts: { ip: 4 } })).toEqual({ ip: '[ip]', req: { ip: '[ip]' }, counts: { ip: 4 } });
  });
});

describe('the alarms', () => {
  // prod-incident-watch looks for these words in error and warning lines. A refusal it can't see is an outage nobody hears of.
  const { aplFor } = require('../../bot/shared/services/monitoring/prod-incident-watch.service');
  const phrases = [...new Set([...JSON.stringify(aplFor({ env: 'e', dataset: 'd' }).bins).matchAll(/s contains '([^']+)'/g)].map((m) => m[1].replace(/\\\\"|\\"/g, '"')))];
  const sentence = (p) => `You see: ${p}, please check your plan and billing details`;
  const shapes = {
    'an error text': (p) => ({ error: sentence(p) }),
    'an answer inside an error text': (p) => ({ error: `429 {"error":{"message":"${p.includes('"') ? 'x' : sentence(p)}","type":"x"${p.includes('"') ? `,${p}` : ''}}}` }),
    'an answer kept as text': (p) => ({ body: `{"error":{"message":"${p.includes('"') ? 'x' : sentence(p)}"${p.includes('"') ? `,${p}` : ''}}}` }),
    'an answer cut short': (p) => ({ response: `{"error":{"message":"${p.includes('"') ? 'x"' + `,${p}` : sentence(p)}` }),
    'an answer as it came': (p) => ({ response: p.includes('"') ? { error: { code: 429 } } : { error: { message: sentence(p) } } }),
  };
  test('there are phrases to check', () => { expect(phrases.length).toBeGreaterThan(12); });
  test.each(Object.keys(shapes))('still see a refusal in %s', (shape) => {
    for (const p of phrases) {
      const line = { level: 'error', msg: 'model call failed', ...shapes[shape](p) };
      const text = (o) => JSON.stringify(o).replace(/\\"/g, '"');
      expect([p, text(line).includes(p)]).toEqual([p, true]);
      expect([p, text(clean(line)).includes(p)]).toEqual([p, true]);
    }
  });
});

describe('never in the way', () => {
  test('the line it was given is not changed', () => {
    const line = { a: [{ from: '923001234567' }] };
    clean(line);
    expect(line.a[0].from).toBe('923001234567');
  });
  test('loops, very deep and odd values', () => {
    const loop = { from: '923001234567' }; loop.self = loop;
    let deep = { from: '923001234567' }; for (let i = 0; i < 60; i++) deep = { d: deep };
    expect(JSON.stringify(clean(loop))).not.toContain('3001234567');
    expect(JSON.stringify(clean(deep))).not.toContain('3001234567');
    expect(clean({ when: new Date(0), none: undefined, big: 10n, no: null, yes: true })).toEqual({ when: new Date(0), none: undefined, big: 10n, no: null, yes: true });
  });
  test('an error keeps its name and where it happened', () => {
    const e = clean(new TypeError('cannot send to 923001234567'));
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe('TypeError');
    expect(e.message).toBe(`cannot send to ${phoneRef('923001234567')}`);
    expect(e.stack).toMatch(/log-privacy\.test\.js/);
    expect(e.stack).not.toContain('3001234567');
  });
  test('a long line is done quickly', () => {
    const line = { stack: 'a'.repeat(200000), rows: Array.from({ length: 2000 }, (_, i) => ({ id: i, text: 'x y z '.repeat(20), digits: '12345'.repeat(40) })) };
    const t = process.hrtime.bigint();
    clean(line);
    expect(Number(process.hrtime.bigint() - t) / 1e6).toBeLessThan(1000);
  });
});
