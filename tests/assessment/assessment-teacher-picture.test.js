/**
 * bd-ylyr8f (queue #473) — the portal editor lets a teacher add her own picture (a photo she takes
 * or one from her phone) to a question; the new version prints it in the paper and the answer key.
 * Behind app_settings assessment_teacher_pictures_enabled, off while the row is absent.
 */
jest.mock('../../bot/shared/utils/constants', () => ({
  ...jest.requireActual('../../bot/shared/utils/constants'),
  WHATSAPP_TOKEN: 'test-token',
  PHONE_NUMBER_ID: 'test-phone-id',
}));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn() }));

const { makeFakeDb } = require('./helpers/fake-postgrest');
let mockDb;
jest.mock('../../bot/shared/config/supabase', () => ({ from: (t) => mockDb.client.from(t) }));
const mockStore = new Map();
jest.mock('../../bot/shared/storage/r2', () => ({
  uploadExamBuffer: jest.fn(async ({ userId, examId, filename }) => `exams/${userId}/${examId}/${filename}`),
  uploadBuffer: jest.fn(async (buffer, key) => { mockStore.set(key, buffer); return `https://r2.example/${key}`; }),
  downloadFromR2: jest.fn(async (key) => {
    if (!mockStore.has(key)) throw Object.assign(new Error('NoSuchKey'), { name: 'NoSuchKey' });
    return mockStore.get(key);
  }),
  getPresignedGetUrl: jest.fn(async (key) => `https://r2.example/${key}?signed`),
  buildR2PublicUrl: (k) => `https://r2.example/${k}`,
  getPresignedUrl: jest.fn(async (u) => `${u}?signed`),
}));
const mockRenders = [];
jest.mock('../../bot/shared/services/assessment/assessment-format', () => ({
  rendererFor: () => ({ ext: 'pdf', render: async (html) => { mockRenders.push(html); return Buffer.from('pdf'); } }),
}));
jest.mock('../../bot/shared/services/assessment/book-content.service', () => ({
  listChapters: jest.fn(async () => [{ chapterNumber: 2, title: 'Plants' }]),
}));

const r2 = require('../../bot/shared/storage/r2');

const U = '7f1c2a40-0000-4000-8000-000000000001';
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000, 7)]);
const REQ = {
  id: 'r1', user_id: U, grade_code: 'grade_4', subject_code: 'science', chapter_number: 2,
  page_ranges: null, output_format: 'pdf', has_answer_lines: true, textbook_id: 't1',
};
const TREE = {
  seen: {
    objective: { MCQs: [{ question: 'Which part takes in water?', options: ['A) root', 'B) leaf'], answer: 'A) root', marks: 1 }] },
    subjective: { 'Short Questions': [{ question: 'Label the parts of the plant in the picture.', answer: 'root, stem, leaf', marks: 3, lines: 3 }] },
  },
};
const paper = (id, over = {}) => ({
  id, request_id: 'r1', attempt: 1, status: 'ready', edited_from: null, exam_json: TREE,
  created_at: '2026-12-01T09:00:00.000Z', file_r2_key: `exams/${U}/${id}/G4.pdf`,
  answer_key_r2_key: `exams/${U}/${id}/G4_AnswerKey.pdf`, question_count: 2, total_marks: 4, ...over,
});
const SWITCH = 'assessment_teacher_pictures_enabled';

function seed({ pictures = true, req = REQ, papers = [paper('v1')] } = {}) {
  mockDb = makeFakeDb({
    assessment_requests: [req],
    assessment_papers: papers,
    users: [{ id: U, phone_number: '923000000000', school_name: 'School', preferred_language: 'en' }],
    app_settings: [
      { key: 'assessment_editing_enabled', value: true },
      ...(pictures === null ? [] : [{ key: SWITCH, value: pictures }]),
    ],
  });
}

beforeEach(() => { jest.clearAllMocks(); mockStore.clear(); mockRenders.length = 0; seed(); });

const Editor = require('../../bot/shared/services/assessment/assessment-editor.service');

describe('the switch', () => {
  test('absent or off: no upload, no picture kinds, the editor says pictures are off', async () => {
    for (const pictures of [null, false]) {
      seed({ pictures });
      expect(await Editor.savePicture({ userId: U, paperId: 'v1', buffer: JPEG })).toEqual({ code: 'PICTURES_DISABLED' });
      const kinds = await Editor.addKinds({ userId: U, paperId: 'v1' });
      expect(kinds.pictures).toBe(false);
      expect(kinds.kinds.map((k) => k.kind)).not.toContain('Label the Diagram');
      expect((await Editor.questions({ userId: U, paperId: 'v1' })).paper.pictures).toBe(false);
    }
    expect(r2.uploadBuffer).not.toHaveBeenCalled();
  });

  test('off: a picture inside an edit is refused, so an old draft cannot slip one through', async () => {
    seed({ pictures: false });
    const out = await Editor.validateEdit({ userId: U, paperId: 'v1', id: 'seen.subjective.Short Questions.0', edit: { picture: `assessment-pictures/${U}/v1/x.jpg` } });
    expect(out).toEqual({ ok: false, message: 'Adding pictures is not available right now.' });
  });
});

describe('savePicture', () => {
  test('stores her picture under her own name and hands back its key and a link to show it', async () => {
    const out = await Editor.savePicture({ userId: U, paperId: 'v1', buffer: JPEG });
    expect(out.key).toMatch(new RegExp(`^assessment-pictures/${U}/v1/[0-9a-f-]{36}\\.jpg$`));
    expect(out.url).toBe(`https://r2.example/${out.key}?signed`);
    expect(r2.uploadBuffer).toHaveBeenCalledWith(JPEG, out.key, 'image/jpeg');
  });

  test('refuses what is not a picture, what is too big, and a paper that is not hers', async () => {
    expect(await Editor.savePicture({ userId: U, paperId: 'v1', buffer: Buffer.from('<html>') })).toEqual({ code: 'NOT_A_PICTURE' });
    const huge = Buffer.concat([JPEG, Buffer.alloc(Editor.PICTURE_MAX_BYTES)]);
    expect(await Editor.savePicture({ userId: U, paperId: 'v1', buffer: huge })).toEqual({ code: 'PICTURE_TOO_BIG' });
    expect(await Editor.savePicture({ userId: 'someone-else', paperId: 'v1', buffer: JPEG })).toEqual({ code: 'NOT_FOUND' });
    expect(r2.uploadBuffer).not.toHaveBeenCalled();
  });

  test('a board-pattern paper keeps its own pictures: nothing is uploaded for it', async () => {
    seed({ papers: [paper('v1', { exam_json: { ...TREE, _layout: { preset_id: 'fde_g5', sections: [] } } })] });
    expect(await Editor.savePicture({ userId: U, paperId: 'v1', buffer: JPEG })).toEqual({ code: 'PATTERN_NO_EDIT' });
  });
});

describe('a picture on an edited question', () => {
  test('someone else\'s picture key is refused', async () => {
    const out = await Editor.validateEdit({ userId: U, paperId: 'v1', id: 'seen.subjective.Short Questions.0', edit: { picture: 'assessment-pictures/other-user/v9/a.jpg' } });
    expect(out).toEqual({ ok: false, message: 'That picture could not be found. Please add it again.' });
  });

  test('the new version prints it in the paper and the key; the stored paper keeps only its key', async () => {
    const { key } = await Editor.savePicture({ userId: U, paperId: 'v1', buffer: JPEG });
    const id = 'seen.subjective.Short Questions.0';
    expect(await Editor.validateEdit({ userId: U, paperId: 'v1', id, edit: { picture: key } })).toMatchObject({ ok: true });
    const out = await Editor.saveVersion({ userId: U, parentId: 'v1', changes: { edits: [{ id, edit: { picture: key } }] } });
    expect(out).toMatchObject({ status: 'ready', version: 2 });

    const dataUri = `data:image/jpeg;base64,${JPEG.toString('base64')}`;
    const [paperHtml, keyHtml] = mockRenders;
    expect(paperHtml).toContain(dataUri);
    expect(keyHtml).toContain(dataUri);
    // The picture sits under its own question, before the lines the child writes on.
    expect(paperHtml.indexOf(dataUri)).toBeGreaterThan(paperHtml.indexOf('Label the parts of the plant'));

    const stored = mockDb.tables.assessment_papers.find((p) => p.id === out.paperId).exam_json;
    expect(stored.seen.subjective['Short Questions'][0].picture).toEqual({ key });
    expect(JSON.stringify(stored)).not.toContain('base64');
  });

  test('an Urdu paper prints it too', async () => {
    seed({ req: { ...REQ, subject_code: 'urdu' } });
    const { key } = await Editor.savePicture({ userId: U, paperId: 'v1', buffer: JPEG });
    const id = 'seen.subjective.Short Questions.0';
    await Editor.saveVersion({ userId: U, parentId: 'v1', changes: { edits: [{ id, edit: { picture: key } }] } });
    expect(mockRenders[0]).toContain('dir="rtl"');
    expect(mockRenders[0]).toContain('data:image/jpeg;base64,');
  });

  test('the editor shows the picture already on a question', async () => {
    const key = `assessment-pictures/${U}/v1/a1b2c3d4-aaaa-4bbb-8ccc-000000000001.jpg`;
    const withPic = JSON.parse(JSON.stringify(TREE));
    withPic.seen.subjective['Short Questions'][0].picture = { key };
    seed({ papers: [paper('v1', { exam_json: withPic })] });
    const out = await Editor.questions({ userId: U, paperId: 'v1' });
    expect(out.paper.pictures).toBe(true);
    const item = out.items.find((i) => i.id === 'seen.subjective.Short Questions.0');
    expect(item.fields.picture).toBe(key);
    expect(item.fields.picture_url).toBe(`https://r2.example/${key}?signed`);
  });
});

describe('adding a question with a picture', () => {
  test('the drawing types (Label the Diagram, Mind Map, Flow Chart) are offered, needing her picture', async () => {
    const out = await Editor.addKinds({ userId: U, paperId: 'v1' });
    expect(out.pictures).toBe(true);
    expect(out.kinds.find((k) => k.kind === 'Label the Diagram')).toMatchObject({ needsPicture: true, section: 'subjective' });
    expect(out.kinds.find((k) => k.kind === 'Brief Answers')).not.toHaveProperty('needsPicture');
  });

  test('Label the Diagram without her picture is refused; with it, it prints her picture', async () => {
    const edit = { question: 'Label the parts of this plant.', answer: '1 root 2 stem 3 leaf', marks: '3' };
    const without = await Editor.validateEdit({ userId: U, paperId: 'v1', kind: 'Label the Diagram', edit });
    expect(without).toEqual({ ok: false, message: 'Add the picture for this question.' });
    const { key } = await Editor.savePicture({ userId: U, paperId: 'v1', buffer: JPEG });
    expect(await Editor.validateEdit({ userId: U, paperId: 'v1', kind: 'Label the Diagram', edit: { ...edit, picture: key } }))
      .toMatchObject({ ok: true, marks: 3 });
    const out = await Editor.saveVersion({ userId: U, parentId: 'v1', changes: { added: [{ kind: 'Label the Diagram', edit: { ...edit, picture: key } }] } });
    expect(out.status).toBe('ready');
    expect(mockRenders[0]).toContain('data:image/jpeg;base64,');
  });

  test('any ordinary question she adds may carry a picture too', async () => {
    const { key } = await Editor.savePicture({ userId: U, paperId: 'v1', buffer: JPEG });
    const out = await Editor.validateEdit({ userId: U, paperId: 'v1', kind: 'Brief Answers', edit: { question: 'What is in the picture?', answer: 'A seed', picture: key } });
    expect(out).toMatchObject({ ok: true });
    expect(out.question.picture).toEqual({ key });
  });

  test('saveVersion refuses a picture that is not hers', async () => {
    const out = await Editor.saveVersion({ userId: U, parentId: 'v1', changes: { added: [{ kind: 'Brief Answers', edit: { question: 'Q?', answer: 'A', picture: 'assessment-pictures/other/v1/a.jpg' } }] } });
    expect(out).toMatchObject({ status: 'failed', code: 'INVALID_CHANGES' });
    expect(mockRenders).toEqual([]);
  });
});
