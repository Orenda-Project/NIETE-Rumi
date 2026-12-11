import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { FlnProvider } from '../FlnContext';
import { LessonList } from '../LessonList';
import { flnStrings } from '../strings';
import { ME_TEACHER, rhEnG1, stubFetch } from './listFixtures';
import { clearDraft, holdDraft, peekDraft } from '../../teacher/coaching/draft';
import { COACHING_NEW } from '../../teacher/coaching/paths';

/**
 * Digital Coaching's From the library for an FLN class opens this list with `pick=dc`: a tap on a lesson plan CHOOSES
 * it for her recording (it goes on her held draft and she is back on the one screen) instead of opening it. The guide
 * is not a lesson, so it is not offered; Back is the one screen; Other levels keeps choosing.
 */
const EN = flnStrings('en');

function Where() {
  const loc = useLocation();
  return <div data-testid="where" data-path={loc.pathname} data-search={loc.search} data-keep={String((loc.state as { keep?: boolean } | null)?.keep ?? '')} />;
}
function renderPick() {
  return render(
    <MemoryRouter initialEntries={['/portal/fln/list/rh-en?grade=1&pick=dc']}>
      <FlnProvider me={ME_TEACHER}>
        <Routes>
          <Route path="/portal/fln/list/:subject" element={<LessonList subject="rh-en" grade={1} level={null} />} />
          <Route path="*" element={null} />
        </Routes>
      </FlnProvider>
      <Where />
    </MemoryRouter>,
  );
}
const where = () => screen.getByTestId('where');

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  clearDraft();
  stubFetch({ '/catalogue': { status: 200, body: rhEnG1() } });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); clearDraft(); });

describe('LessonList, choosing for Digital Coaching (pick=dc)', () => {
  it('a tap puts the FLN plan on her draft, keeps her class, and goes back to the one screen', async () => {
    holdDraft({ audio: null, photos: [], cls: { grade: 1, subject: EN.subject['rh-en'], subjectKey: null, featureKey: 'fln:rh-en' }, plan: null });
    const { container } = renderPick();
    await screen.findByText('Synthetic screener');
    fireEvent.click(container.querySelector('[data-fln-row="9003"]') as HTMLElement);
    const d = peekDraft();
    expect(d?.plan).toMatchObject({ kind: 'library', pick: { flnId: '9003' } });
    expect(d?.cls).toMatchObject({ featureKey: 'fln:rh-en' });
    await waitFor(() => expect(where().dataset.path).toBe(COACHING_NEW));
    expect(where().dataset.keep).toBe('true');
  });

  it('a draft the page lost (a reload) is rebuilt with the FLN class', async () => {
    const { container } = renderPick();
    await screen.findByText('Synthetic screener');
    fireEvent.click(container.querySelector('[data-fln-row="9003"]') as HTMLElement);
    expect(peekDraft()?.cls).toMatchObject({ grade: 1, subject: EN.subject['rh-en'], featureKey: 'fln:rh-en' });
  });

  it('offers lessons only (no guide); Back is the one screen; Other levels keeps choosing', async () => {
    const { container } = renderPick();
    await screen.findByText('Synthetic screener');
    expect(screen.queryByText('Synthetic guide')).toBeNull();
    expect(container.querySelector('.fln-back')?.getAttribute('href')).toBe(COACHING_NEW);
    fireEvent.click(screen.getByRole('button', { name: new RegExp(EN.otherLevels) }));
    const l2 = screen.getByRole('link', { name: new RegExp(EN.level(2)) });
    expect(l2.getAttribute('href')).toContain('pick=dc');
  });
});
