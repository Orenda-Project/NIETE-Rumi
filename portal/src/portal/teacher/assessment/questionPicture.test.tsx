import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { AddKind, EditFields } from '../../services/api';

/**
 * bd-ylyr8f (queue #473) — a teacher adds her own picture to a question (ICT sheet AG rows 19 and 27).
 * The phone shrinks the photo, the app uploads it (POST /assessment/edit/:id/picture), and the question's
 * edit carries only the picture's key; '' takes it away. Off unless the paper says pictures are on.
 */

const { portal } = vi.hoisted(() => ({
  portal: {
    getAssessmentEditQuestions: vi.fn(),
    getAssessmentAddKinds: vi.fn(),
    validateAssessmentEdit: vi.fn(),
    saveAssessmentVersion: vi.fn(),
    uploadAssessmentPicture: vi.fn(),
  },
}));
vi.mock('../../services/api', () => ({
  default: { get: vi.fn(), post: vi.fn() },
  portal,
  language: { get: vi.fn(() => new Promise(() => {})), set: vi.fn() },
}));
vi.mock('../../components/PortalLayout', () => ({ default: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('./photo', async (orig) => ({
  ...(await orig<typeof import('./photo')>()),
  shrinkPhoto: vi.fn(async () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0, 0, 0, 0, 0, 0, 0, 0, 0])], { type: 'image/jpeg' })),
}));

import { addedEdit, blankValues, existingEdit, valuesFromFields } from './editForm';
import { fitWithin } from './photo';
import { EditQuestionPage } from './EditPages';
import { ASSESSMENT_V2_BASE as B, addQuestionPath, editQuestionPath } from './paths';

const KEY = 'assessment-pictures/u1/p1/abc.jpg';
const f = (over: Partial<EditFields> = {}): EditFields => ({
  shape: 'standard', question: 'Q', marks: '2', answer: 'A', lines: '3', lines_default: 3,
  lines_options: [], show_lines: false, ...over,
});
const drawKind: AddKind = { kind: 'Label the Diagram', label: 'Label the Diagram', layout: 'standard', section: 'subjective', marks: 5, lines: 3, needsPicture: true };

describe('editForm: the picture is a key', () => {
  it('reads the question\'s picture and its preview link', () => {
    const v = valuesFromFields(f({ picture: KEY, picture_url: 'https://r2/x' }));
    expect(v.picture).toBe(KEY);
    expect(v.pictureUrl).toBe('https://r2/x');
    expect(valuesFromFields(f()).picture).toBe('');
  });

  it('sends the picture only when she changed it; \'\' takes it away', () => {
    const had = f({ picture: KEY });
    expect(existingEdit(had, valuesFromFields(had))).not.toHaveProperty('picture');
    expect(existingEdit(had, { ...valuesFromFields(had), picture: '' })).toMatchObject({ picture: '' });
    expect(existingEdit(f(), { ...valuesFromFields(f()), picture: KEY })).toMatchObject({ picture: KEY });
  });

  it('a new question carries her picture when she added one, never the preview link', () => {
    const v = { ...blankValues(drawKind), picture: KEY, pictureUrl: 'https://r2/x' };
    expect(addedEdit(drawKind, v)).toMatchObject({ picture: KEY });
    expect(addedEdit(drawKind, v)).not.toHaveProperty('pictureUrl');
    expect(addedEdit(drawKind, blankValues(drawKind))).not.toHaveProperty('picture');
  });
});

describe('fitWithin: a photo shrinks to fit 1600px, never grows', () => {
  it.each([
    [4000, 3000, { width: 1600, height: 1200 }],
    [3000, 4000, { width: 1200, height: 1600 }],
    [800, 600, { width: 800, height: 600 }],
  ])('%i x %i', (w, h, out) => expect(fitWithin(w, h, 1600)).toEqual(out));
});

const paper = (pictures: boolean) => ({
  paper: { paperId: 'p1', version: 1, grade: 4, subject: 'science', chapterNumber: 1, rtl: false, questionCount: 1, marks: 2, pictures },
  items: [{ id: 'q1', number: 1, removed: false, type: 'Short Answer', section: 'subjective', marks: 2, text: 'Q', fields: f() }],
});

function editAt(path: string, routePath: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path={routePath} element={<EditQuestionPage mode={routePath.includes('/add/') ? 'add' : 'edit'} />} />
        <Route path="*" element={<p data-testid="elsewhere" />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('the question screen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    portal.validateAssessmentEdit.mockResolvedValue({ ok: true, marks: 2, text: 'Q' });
    portal.uploadAssessmentPicture.mockResolvedValue({ key: KEY, url: 'https://r2/x' });
  });

  it('no picture buttons while pictures are off', async () => {
    portal.getAssessmentEditQuestions.mockResolvedValue(paper(false));
    editAt(editQuestionPath('p1', 'q1'), `${B}/paper/:paperId/edit/q/:key`);
    await screen.findByTestId('assessment-edit-question');
    expect(screen.queryByTestId('question-picture')).toBeNull();
  });

  it('she chooses a photo: it is shrunk, uploaded, shown, and its key goes with the edit', async () => {
    portal.getAssessmentEditQuestions.mockResolvedValue(paper(true));
    editAt(editQuestionPath('p1', 'q1'), `${B}/paper/:paperId/edit/q/:key`);
    const input = await screen.findByTestId('question-picture-file');
    fireEvent.change(input, { target: { files: [new File(['x'], 'cat.jpg', { type: 'image/jpeg' })] } });
    await waitFor(() => expect(portal.uploadAssessmentPicture).toHaveBeenCalledWith('p1', expect.any(Blob)));
    expect(await screen.findByRole('img')).toHaveAttribute('src', 'https://r2/x');
    fireEvent.click(screen.getByRole('button', { name: /done/i }));
    await waitFor(() => expect(portal.validateAssessmentEdit).toHaveBeenCalled());
    expect(portal.validateAssessmentEdit.mock.calls[0][1].edit).toMatchObject({ picture: KEY });
  });

  it('a camera button opens the back camera', async () => {
    portal.getAssessmentEditQuestions.mockResolvedValue(paper(true));
    editAt(editQuestionPath('p1', 'q1'), `${B}/paper/:paperId/edit/q/:key`);
    expect(await screen.findByTestId('question-picture-camera')).toHaveAttribute('capture', 'environment');
  });

  it('a drawing question needs her picture before Done', async () => {
    portal.getAssessmentEditQuestions.mockResolvedValue(paper(true));
    portal.getAssessmentAddKinds.mockResolvedValue({ kinds: [drawKind], slotCap: 6, pictures: true });
    editAt(addQuestionPath('p1', drawKind.kind), `${B}/paper/:paperId/edit/add/:kind`);
    await screen.findByTestId('question-picture');
    fireEvent.click(screen.getByRole('button', { name: /done/i }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(portal.validateAssessmentEdit).not.toHaveBeenCalled();
  });
});
