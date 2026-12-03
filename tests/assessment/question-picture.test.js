/**
 * bd-ylyr8f (queue #473) — a teacher adds her own picture to a question.
 * ICT feedback sheet, Assessment Generator rows 19 (Javeria Nayyab, picture description) and
 * 27 (Rabia Javed, point 1: pictures and diagrams in Science papers).
 *
 * The question carries only the picture's storage key ({ picture: { key } }); the printer is
 * handed a copy with the bytes laid in as a data URI, so the stored paper never holds a photo.
 */
const Picture = require('../../bot/shared/services/assessment/question-picture');

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 1)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(40, 1)]);
const U = '7f1c2a40-0000-4000-8000-000000000001';
const OWN = `assessment-pictures/${U}/p1/a1b2c3d4-aaaa-4bbb-8ccc-000000000001.jpg`;

describe('what a picture file is', () => {
  test('JPEG, PNG and WebP are known by their first bytes; anything else is not a picture', () => {
    expect(Picture.sniff(JPEG)).toBe('jpg');
    expect(Picture.sniff(PNG)).toBe('png');
    expect(Picture.sniff(WEBP)).toBe('webp');
    expect(Picture.sniff(Buffer.from('<svg onload="x()"></svg>'))).toBeNull();
    expect(Picture.sniff(Buffer.from('%PDF-1.4'))).toBeNull();
    expect(Picture.sniff(Buffer.alloc(0))).toBeNull();
  });

  test('a stored key names the teacher, the paper and the file type', () => {
    const key = Picture.keyFor({ userId: U, paperId: 'p1', ext: 'jpg' });
    expect(key).toMatch(new RegExp(`^assessment-pictures/${U}/p1/[0-9a-f-]{36}\\.jpg$`));
    expect(Picture.isOwnKey(key, U)).toBe(true);
    expect(Picture.isOwnKey(key, 'someone-else')).toBe(false);
    expect(Picture.isOwnKey('exams/x/y.pdf', U)).toBe(false);
    expect(Picture.isOwnKey(`assessment-pictures/${U}/../../exams/a.jpg`, U)).toBe(false);
  });
});

describe('setting a question\'s picture', () => {
  test('a key sets it, an empty value takes it away, the rest of the question is untouched', () => {
    const q = { question: 'Label the parts of this plant.', answer: 'root, stem, leaf', marks: 3 };
    const withPic = Picture.applyTo({ ...q }, OWN);
    expect(withPic).toEqual({ ...q, picture: { key: OWN } });
    expect(Picture.applyTo({ ...withPic }, '')).toEqual(q);
    expect(Picture.applyTo({ ...withPic }, null)).toEqual(q);
  });

  test('anything that is not one of our picture keys is refused with a reason she can read', () => {
    for (const bad of ['https://evil.example/x.jpg', 'exams/u/p/paper.pdf', { key: OWN }, 42]) {
      expect(() => Picture.applyTo({ question: 'Q' }, bad)).toThrow(expect.objectContaining({ code: 'EDIT_REJECTED' }));
    }
  });

  test('keysIn lists every picture a list of changes points at (edits and added questions)', () => {
    const keys = Picture.keysIn({
      edits: [{ id: 'a', edit: { picture: OWN } }, { id: 'b', edit: { marks: 2 } }, { id: 'c', edit: { picture: '' } }],
      added: [{ kind: 'short', edit: { picture: 'assessment-pictures/x/p/z.jpg' } }],
    });
    expect(keys).toEqual([OWN, 'assessment-pictures/x/p/z.jpg']);
  });
});

describe('laying the bytes in for the printer', () => {
  const tree = {
    seen: { subjective: { 'Picture Description': [{ question: 'Describe this picture.', answer: 'A market', marks: 4, picture: { key: OWN } }] } },
    unseen: { objective: { MCQs: [{ question: 'Q', options: ['A', 'B'], answer: 'A', marks: 1 }] } },
  };

  test('every picture becomes a data URI on a COPY; the stored tree keeps only its key', async () => {
    const download = jest.fn(async () => JPEG);
    const out = await Picture.embed(tree, { download });
    expect(download).toHaveBeenCalledWith(OWN);
    const q = out.seen.subjective['Picture Description'][0];
    expect(q.picture.src).toBe(`data:image/jpeg;base64,${JPEG.toString('base64')}`);
    expect(tree.seen.subjective['Picture Description'][0].picture).toEqual({ key: OWN });
  });

  test('a picture that cannot be fetched prints nothing rather than failing the paper', async () => {
    const out = await Picture.embed(tree, { download: async () => { throw new Error('NoSuchKey'); } });
    expect(out.seen.subjective['Picture Description'][0].picture.src).toBeUndefined();
  });

  test('a tree with no pictures is handed back without a download', async () => {
    const download = jest.fn();
    const plain = { unseen: tree.unseen };
    expect(await Picture.embed(plain, { download })).toEqual(plain);
    expect(download).not.toHaveBeenCalled();
  });
});

describe('printing it', () => {
  const src = `data:image/jpeg;base64,${JPEG.toString('base64')}`;
  test('the paper prints it big enough to label, inside the page, never split across pages', () => {
    const html = Picture.html({ picture: { key: OWN, src } }, 'paper');
    expect(html).toContain(`src="${src}"`);
    expect(html).toMatch(/max-width:\s*120mm/);
    expect(html).toMatch(/max-height:\s*80mm/);
    expect(html).toMatch(/break-inside:\s*avoid/);
  });

  test('the answer key prints a small copy so the teacher knows which picture the answer is for', () => {
    const html = Picture.html({ picture: { key: OWN, src } }, 'key');
    expect(html).toMatch(/max-height:\s*35mm/);
  });

  test('nothing prints for a question without a laid-in picture, or with a src that is not a picture', () => {
    expect(Picture.html({ question: 'Q' }, 'paper')).toBe('');
    expect(Picture.html({ picture: { key: OWN } }, 'paper')).toBe('');
    expect(Picture.html({ picture: { key: OWN, src: 'javascript:alert(1)' } }, 'paper')).toBe('');
    expect(Picture.html({ picture: { key: OWN, src: 'data:image/jpeg;base64,"><script>' } }, 'paper')).toBe('');
  });
});
