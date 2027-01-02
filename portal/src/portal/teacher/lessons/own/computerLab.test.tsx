import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

/**
 * bd-zrdvmi.135 (ICT sheet, Lesson Plan row 858) — a Computer Science teacher in the computer lab can say so.
 *
 *   Given grades 6–12 Computer Science    "What you have" offers Computers, not ticked
 *   Given any other subject, or 1–5       it does not, and an address that carries it is cleaned
 */

vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('../../../components/PortalLayout', () => ({ default: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock('../../../lib/recordingSession', () => ({ useRecordingSession: () => null }));
vi.mock('../../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock('../../../lib/useNewUi', async (orig) => ({
  ...(await orig<object>()),
  readConfigShared: () => Promise.resolve({ success: true, features: { lpMakeOwn: true } }),
}));

import api from '../../../services/api';
import { resetLessonPlans } from '../../../newui/lessons/lessonPlansApi';
import { OwnPage } from './OwnPage';
import { LESSONS_OWN, ownUrl, readOwn } from './state';
import { OWN_COPY as C } from './copy';
import { resourcesFor } from './rules';

const http = api as unknown as { get: ReturnType<typeof vi.fn> };
const LAB = 'Computers (computer lab)';
const query = (url: string) => url.slice(url.indexOf('?'));
const url = (grade: number, subject: string) => ownUrl({ grade, subject, chapter: 'c05', step: 'resources', seg: 's1', size: 'up30', level: 'on_track', purpose: 'new' });

function Where() {
  return <div data-testid="where">{useLocation().search}</div>;
}
function at(to: string) {
  return render(
    <MemoryRouter initialEntries={[to]}>
      <Routes><Route path={LESSONS_OWN} element={<OwnPage />} /><Route path="*" element={<div />} /></Routes>
      <Where />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  resetLessonPlans();
  http.get.mockImplementation(async (u: string) => {
    const data: Record<string, unknown> = {
      '/lp612/grades': { grades: [{ grade: 6 }] },
      '/lp612/subjects': { subjects: [{ subject: 'Computer Science', lesson_count: 1 }, { subject: 'Science', lesson_count: 1 }] },
      '/lp612/chapters': { chapters: [{ chapter_key: 'c05', chapter_number: 5, chapter_title: 'Files', lesson_count: 1 }] },
      '/lp612/lessons': { lessons: [{ segment_id: 's1', title: 'The Recycle Bin', pages_label: 'p.78–79', sent: false }] },
    };
    if (!(u in data)) throw Object.assign(new Error(`404 ${u}`), { response: { status: 404 } });
    return { data: { success: true, ...(data[u] as object) } };
  });
});

describe('resourcesFor', () => {
  it.each([[6, 'Computer Science'], [9, 'Computer Studies'], [12, 'computer_science']])('Grade %i %s has computers', (grade, subject) => {
    expect(resourcesFor({ grade, subject })).toContain('computers');
  });
  it.each([[7, 'Science'], [10, 'Physics'], [6, 'English'], [5, 'Computer Science']])('Grade %i %s has not', (grade, subject) => {
    expect(resourcesFor({ grade, subject })).toEqual(['textbook', 'board', 'charts', 'objects', 'audio']);
  });
});

describe('the address', () => {
  it('keeps computers for Computer Science and drops them for another subject', () => {
    const q = (subject: string) => query(ownUrl({ grade: 6, subject, chapter: 'c05', res: ['board', 'computers'] }));
    expect(readOwn(q('Computer Science'))?.res).toEqual(['board', 'computers']);
    expect(readOwn(q('Science'))?.res).toEqual(['board']);
  });
});

describe('What you have', () => {
  it('offers computers to a Computer Science teacher, not ticked, and keeps her tick', async () => {
    at(url(6, 'Computer Science'));
    fireEvent.click(await screen.findByText(LAB));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toMatch(/res=computers/));
  });
  it('does not offer them to a Science teacher', async () => {
    at(url(6, 'Science'));
    await screen.findByText(C.resourceNames612.objects);
    expect(screen.queryByText(LAB)).toBeNull();
  });
});
