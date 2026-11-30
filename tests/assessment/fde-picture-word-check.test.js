/**
 * A picture must show its word (bd-5jmnfj.4.41). The v18 and 30 Nov G1 English papers printed
 * a "bus" that reads as a van, a "van" drawn like a car and a "swimming" child sitting in a ring.
 * A look-model names what each image-model picture shows; a picture that does not show its word
 * is drawn again, told what it was mistaken for. A cached picture is checked too, so a bad
 * drawing already in the cache is replaced. The check never blocks a paper: a checker fault
 * passes the picture, and a picture still wrong after every try is printed but not cached.
 */

const Check = require('../../bot/shared/services/assessment/fde-picture-check');
const Pictures = require('../../bot/shared/services/assessment/fde-pictures');

const paper = (pictures) => ({
  unseen: { subjective: { Q: pictures.map((p, i) => ({ slot: `s${i}`, question: p.question || 'q', answer: p.answer, picture: p.picture })) } },
});
const items = (examJson) => examJson.unseen.subjective.Q;

function deps({ cached = {}, verdicts = [] } = {}) {
  const store = { ...cached };
  const calls = { generate: [], upload: [], check: [], log: [] };
  const queue = [...verdicts];
  let n = 0;
  return {
    calls,
    d: {
      headObject: async (key) => ({ exists: key in store }),
      downloadFromR2: async (key) => store[key],
      uploadBuffer: async (buf, key) => { calls.upload.push(key); store[key] = buf; },
      generateImage: async (prompt) => { calls.generate.push(prompt); n += 1; return Buffer.from(`png${n}`); },
      shrink: async (buf) => buf,
      gray: async () => ({ data: new Uint8Array(100).fill(255), width: 10, height: 10 }),
      check: async (picture, buf) => { calls.check.push([picture.name || picture.describe, buf.toString()]); return queue.length ? queue.shift() : { ok: true }; },
      log: (msg, meta) => calls.log.push([msg, meta]),
    },
  };
}

describe('the word a picture must show', () => {
  test('an object or count shows its name', () => {
    expect(Check.targetOf({ kind: 'object', name: 'bus' })).toBe('a bus');
    expect(Check.targetOf({ kind: 'count', name: 'apple', n: 3 })).toBe('a apple');
  });
  test('an action scene shows the child doing the action', () => {
    expect(Check.targetOf({ kind: 'scene', describe: 'One child swimming', show: { action: 'swimming' } })).toBe('a child swimming');
  });
  test('other scenes and drawn kinds are not checked', () => {
    expect(Check.targetOf({ kind: 'scene', describe: 'Two children meet' })).toBeNull();
    expect(Check.targetOf({ kind: 'dots', n: 3 })).toBeNull();
  });
});

describe('reading the look-model answer', () => {
  test('a clear yes and a clear no', () => {
    expect(Check.parseVerdict('{"sees":"a bus","shows_word":true}')).toEqual({ ok: true, sees: 'a bus' });
    expect(Check.parseVerdict('```json\n{"sees":"a small van","shows_word":false}\n```')).toEqual({ ok: false, sees: 'a small van' });
  });
  test('an answer it cannot read passes the picture', () => {
    expect(Check.parseVerdict('I think so')).toMatchObject({ ok: true, unread: true });
  });
});

describe('checkPicture', () => {
  test('asks the look-model about the word, and reads its answer', async () => {
    const seen = [];
    const analyze = async (buf, mime, o) => { seen.push(o); return { success: true, analysis: '{"sees":"a van","shows_word":false}' }; };
    const v = await Check.checkPicture({ kind: 'object', name: 'bus' }, Buffer.from('x'), { analyze });
    expect(v).toEqual({ ok: false, sees: 'a van' });
    expect(seen[0].prompt).toMatch(/a bus/);
    expect(seen[0].temperature).toBe(0);
  });
  test('a look-model fault passes the picture', async () => {
    const analyze = async () => { throw new Error('openai down'); };
    await expect(Check.checkPicture({ kind: 'object', name: 'bus' }, Buffer.from('x'), { analyze })).resolves.toMatchObject({ ok: true, skipped: true });
    const failed = async () => ({ success: false, error: 'x' });
    await expect(Check.checkPicture({ kind: 'object', name: 'bus' }, Buffer.from('x'), { analyze: failed })).resolves.toMatchObject({ ok: true, skipped: true });
  });
  test('a picture with nothing to check is not sent', async () => {
    let called = false;
    const analyze = async () => { called = true; return { success: true, analysis: '{}' }; };
    await expect(Check.checkPicture({ kind: 'scene', describe: 'two children' }, Buffer.from('x'), { analyze })).resolves.toMatchObject({ ok: true, skipped: true });
    expect(called).toBe(false);
  });
});

describe('resolvePictures with the check', () => {
  test('a drawing that does not show its word is drawn again, told what it looked like', async () => {
    const x = deps({ verdicts: [{ ok: false, sees: 'a small van' }, { ok: true }] });
    const out = await Pictures.resolvePictures(paper([{ picture: { kind: 'object', name: 'bus' } }]), x.d);
    expect(x.calls.generate).toHaveLength(2);
    expect(x.calls.generate[1]).toMatch(/not a small van/);
    expect(x.calls.upload).toEqual(['fde-pictures/v3/object/bus.jpg']);
    expect(items(out)[0].picture.src).toBe(`data:image/jpeg;base64,${Buffer.from('png2').toString('base64')}`);
  });

  test('a cached picture that does not show its word is replaced', async () => {
    const x = deps({ cached: { 'fde-pictures/v3/object/bus.jpg': Buffer.from('oldvan') }, verdicts: [{ ok: false, sees: 'a van' }, { ok: true }] });
    const out = await Pictures.resolvePictures(paper([{ picture: { kind: 'object', name: 'bus' } }]), x.d);
    expect(x.calls.check[0]).toEqual(['bus', 'oldvan']);
    expect(x.calls.generate).toHaveLength(1);
    expect(x.calls.upload).toEqual(['fde-pictures/v3/object/bus.jpg']);
    expect(items(out)[0].picture.src).toBe(`data:image/jpeg;base64,${Buffer.from('png1').toString('base64')}`);
  });

  test('a cached picture that shows its word is used as it is', async () => {
    const x = deps({ cached: { 'fde-pictures/v3/object/bus.jpg': Buffer.from('goodbus') } });
    await Pictures.resolvePictures(paper([{ picture: { kind: 'object', name: 'bus' } }]), x.d);
    expect(x.calls.generate).toHaveLength(0);
    expect(x.calls.check).toHaveLength(1);
  });

  test('still wrong after every try: the last drawing prints, is not cached, and is logged', async () => {
    const no = { ok: false, sees: 'a car' };
    const x = deps({ verdicts: [no, no, no, no] });
    const out = await Pictures.resolvePictures(paper([{ picture: { kind: 'object', name: 'van' } }]), x.d);
    expect(x.calls.generate).toHaveLength(3);
    expect(x.calls.upload).toEqual([]);
    expect(items(out)[0].picture.src).toBe(`data:image/jpeg;base64,${Buffer.from('png3').toString('base64')}`);
    expect(x.calls.log.some(([msg, meta]) => /does not show its word/.test(msg) && meta.name === 'van' && meta.sees === 'a car')).toBe(true);
  });

  test('an action scene is checked for its action', async () => {
    const x = deps({ verdicts: [{ ok: false, sees: 'a child sitting in a float ring' }, { ok: true }] });
    await Pictures.resolvePictures(paper([{ question: 'What is the child doing?', answer: 'swimming', picture: { kind: 'scene', describe: 'One child swimming in water' } }]), x.d);
    expect(x.calls.generate).toHaveLength(2);
    expect(x.calls.generate[1]).toMatch(/not a child sitting in a float ring/);
  });
});
