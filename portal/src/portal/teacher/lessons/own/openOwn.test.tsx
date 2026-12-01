import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, renderHook, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';

/**
 * bd-snkn32.22 — her own Make my own plan opened by its key (`?plan=g612:<id>`, Recent / All lesson plans) or from a
 * lesson row (useOpenLesson) carries what the viewer needs for "Change this plan" (state.own), as Preparing's open and
 * Home's card (bd-snkn32.21) already do:
 *
 *   Given the plan that opens is her own   the viewer gets own: the plan id, its band, the changes left
 *   Given an ordinary 6–12 plan            the viewer opens as before, with no own
 *   Given the status cannot be read        the plan still opens, without own
 */

const openPlan = vi.fn(async () => 'viewer');
vi.mock('../../../lib/lessonPlanOpen', () => ({ useLessonPlanOpener: () => openPlan }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('../../../components/PortalLayout', () => ({ default: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
const open = vi.fn();
const status = vi.fn();
vi.mock('../../../newui/lessons/lessonPlansApi', () => ({
  lessonPlans: { open: (...a: unknown[]) => open(...a), status: (id: string) => status(id) },
}));

import { OpenPlanPage } from '../OpenPlanPage';
import { useOpenLesson } from '../useOpenLesson';

const SEG = 'grade_9_physics.c02.p037-038';
const OWN = { state: 'ready', source: { lane: 'g612', renderId: 'own-1' }, own: { changesLeft: 1, band: 'g612' } };
const at = (p: unknown[]) => (p[2] as { state: { own?: Record<string, unknown> } }).state;

beforeEach(() => {
  openPlan.mockClear(); open.mockReset(); status.mockReset();
  open.mockResolvedValue({ state: 'ready', source: { lane: 'g612', renderId: 'own-1' } });
});

describe('OpenPlanPage (?plan=) — her own plan', () => {
  const page = () => render(
    <MemoryRouter initialEntries={[`/portal/teacher/lessons/open?plan=g612:${SEG}&grade=9&title=Motion`]}><OpenPlanPage /></MemoryRouter>,
  );
  it('opens with own: id, band, changes left', async () => {
    status.mockResolvedValue(OWN);
    page();
    await waitFor(() => expect(openPlan).toHaveBeenCalledTimes(1));
    expect(status).toHaveBeenCalledWith('own-1');
    expect(at(openPlan.mock.calls[0]).own).toMatchObject({ own: 'own-1', band: 'g612', left: 1, grade: 9, lesson: SEG });
  });
  it('an ordinary plan opens without own', async () => {
    status.mockResolvedValue({ state: 'ready', source: { lane: 'g612', renderId: 'own-1' } });
    page();
    await waitFor(() => expect(openPlan).toHaveBeenCalledTimes(1));
    expect(at(openPlan.mock.calls[0]).own).toBeUndefined();
  });
  it('an unreadable status still opens the plan', async () => {
    status.mockRejectedValue(new Error('502'));
    page();
    await waitFor(() => expect(openPlan).toHaveBeenCalledTimes(1));
    expect(at(openPlan.mock.calls[0]).own).toBeUndefined();
  });
});

describe('useOpenLesson — her own plan', () => {
  const wrap = ({ children }: { children: ReactNode }) => <MemoryRouter>{children}</MemoryRouter>;
  const lesson = { id: SEG, kind: 'lesson', number: 3, part: null, title: 'Motion', pages: null, sent: false, answerKey: false, lane: 'g612' } as const;
  it('opens with own when the plan is hers', async () => {
    status.mockResolvedValue(OWN);
    const { result } = renderHook(() => useOpenLesson(), { wrapper: wrap });
    await result.current.open(lesson, { grade: 9, subject: 'physics', chapter: 'c02' });
    expect(at(openPlan.mock.calls[0]).own).toMatchObject({ own: 'own-1', band: 'g612', left: 1, chapter: 'c02', lesson: SEG });
  });
  it('a grades 1–5 plan is not asked about', async () => {
    open.mockResolvedValue({ state: 'ready', source: { lane: 'k5', lessonId: 'k1', assetKind: 'lesson' } });
    const { result } = renderHook(() => useOpenLesson(), { wrapper: wrap });
    await result.current.open({ ...lesson, id: 'k1', lane: 'k5' }, { grade: 3, subject: 'math' });
    expect(status).not.toHaveBeenCalled();
    expect(at(openPlan.mock.calls[0]).own).toBeUndefined();
  });
});
