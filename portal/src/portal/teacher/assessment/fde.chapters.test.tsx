import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import summaries from './fixtures/fde-summaries.json';

/**
 * AG row 32 (1 Dec): a teacher who has not finished the book could not see that a board-pattern paper takes her
 * chapters. The Syllabus row's action says "Choose chapters" (not a bare Edit), the tray says to untick what she has
 * not taught and that the paper keeps the board's sections and marks, and unticking sends only her chapters.
 */

const { portal, config } = vi.hoisted(() => ({
  portal: {
    getAssessmentOptions: vi.fn(),
    getAssessmentChapters: vi.fn(),
    generateAssessment: vi.fn(),
    getAssessmentStatus: vi.fn(),
    getAssessmentPapers: vi.fn(),
    takeGenerateFailure: vi.fn(() => null),
  },
  config: { features: { assessmentGenerator: true, assessmentEditing: true } },
}));
vi.mock('../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() }, portal }));
vi.mock('../../lib/useNewUi', () => ({ readConfigShared: () => Promise.resolve(config) }));
vi.mock('../../lib/gradeSubjects', () => ({ loadGradeSubjects: () => Promise.resolve([]) }));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ user: { phoneNumber: 'fde-chapters' }, loading: false }) }));
vi.mock('../../components/PortalLayout', () => ({ default: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

import { ASSESSMENT_V2_COPY as C, ASSESSMENT_V2_COPY_UR as UR } from './copy';
import { forgetCatalogue } from './api';
import { clearPicksForTest, setPicks } from './store';
import { newPicks, toSpec, type Picks } from './model';
import { CheckStep } from './NewPaperSteps';
import { newPaperPath } from './paths';

const S = summaries as unknown as Record<string, unknown>;
const fdePicks = (over: Partial<Picks> = {}): Picks => ({
  ...newPicks(15), grade: 5, subject: 'science', subjectName: 'Science',
  coverBy: 'fde', style: 'fde', pattern: 'fde_g5_2027', patternIntent: 'fde_g5_2027', ...over,
});

function app() {
  return render(
    <MemoryRouter initialEntries={[newPaperPath('check')]}>
      <Routes><Route path={newPaperPath('check')} element={<CheckStep />} /><Route path="*" element={<p>elsewhere</p>} /></Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  clearPicksForTest();
  forgetCatalogue();
  sessionStorage.clear();
  portal.getAssessmentOptions.mockImplementation(async (g?: number, s?: string) => ({
    success: true, grades: [5], maxQuestions: 50, defaultQuestions: 15, patternGrades: [5],
    ...(g && s ? { types: [], patterns: [S[s]] } : {}),
  }));
  portal.getAssessmentChapters.mockResolvedValue({ success: true, chapters: Array.from({ length: 12 }, (_, i) => ({
    chapter_number: i + 1, chapter_title: `Unit ${i + 1}`, page_start: i * 20 + 1, page_end: i * 20 + 19, page_count: 19,
  })) });
});

describe('Board-pattern paper: only the chapters taught', () => {
  it('the Syllabus row says Choose chapters, in English and Urdu', async () => {
    expect(C.chooseChapters).toBe('Choose chapters');
    expect(UR.chooseChapters).toBeTruthy();
    expect(UR.chooseChapters).not.toMatch(/[0-9٠-٩]/);
    setPicks(fdePicks());
    app();
    const row = await screen.findByTestId('fde-row-syllabus');
    expect(row.textContent).toContain(C.chooseChapters);
    expect(row.textContent).not.toMatch(new RegExp(`${C.edit}$`));
  });

  it('the tray says to untick chapters not yet taught, and that sections and marks stay the board\'s', async () => {
    setPicks(fdePicks());
    app();
    fireEvent.click(await screen.findByTestId('fde-row-syllabus'));
    const tray = await screen.findByTestId('fde-syllabus-tray');
    expect(within(tray).getByTestId('fde-untick-hint').textContent).toBe(C.untickHint);
    expect(UR.untickHint).not.toMatch(/[0-9٠-٩]/);
  });

  it('unticking chapters she has not taught sends only the ones she keeps', async () => {
    setPicks(fdePicks());
    app();
    fireEvent.click(await screen.findByTestId('fde-row-syllabus'));
    const tray = await screen.findByTestId('fde-syllabus-tray');
    const boxes = await within(tray).findAllByRole('checkbox');
    const keep = boxes.length > 2 ? 2 : 1;
    boxes.slice(keep).forEach((b) => fireEvent.click(b));
    await waitFor(() => expect(within(tray).getAllByRole('checkbox').filter((b) => b.getAttribute('aria-checked') === 'true')).toHaveLength(keep));
    const stored = JSON.parse(sessionStorage.getItem('teacher-v2-assessment-new:v1') || '{}') as Picks;
    const spec = toSpec(stored) as { scope?: string; chapterNumbers?: number[]; pageRanges?: string; pattern: string };
    expect(spec.pattern).toBe('fde_g5_2027');
    expect(spec.scope).toBeUndefined();
    expect(Boolean(spec.chapterNumbers?.length || spec.pageRanges)).toBe(true);
  });
});
