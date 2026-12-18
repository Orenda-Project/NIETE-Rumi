import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import i18n from 'i18next';

/** Taleemabad Wrapped over the real components with the network stubbed: the story, the share card, empty, failed, off, Urdu. */
vi.mock('../../components/PortalLayout', () => ({ default: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock('../../lib/recordingSession', () => ({ useRecordingSession: () => null, useLogoutGuard: (f: () => void) => f }));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ user: { firstName: 'Sample', lastName: 'Teacher', phoneNumber: '923000000000' }, logout: vi.fn() }) }));
vi.mock('../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock('../../lib/useNewUi', async (orig) => ({ ...(await orig<object>()), readConfigShared: () => Promise.resolve({ success: true, features: {} }) }));

import api from '../../services/api';
import { WrappedPage } from './WrappedPage';

const http = api as unknown as { get: ReturnType<typeof vi.fn> };
const BODY = {
  success: true, year: 2026, firstName: 'Ayesha', busiestMonth: 3, peer: null, shareUrl: null,
  cards: [{ kind: 'plans', n: 40 }, { kind: 'taught', n: 12, topSubject: 'science' }],
  share: { firstName: 'Ayesha', counts: [{ kind: 'plans', n: 40 }, { kind: 'taught', n: 12 }] },
};
let answer: () => Promise<unknown>;
beforeEach(async () => {
  cleanup();
  vi.clearAllMocks();
  if (!i18n.isInitialized) await i18n.init({ lng: 'en', resources: {} });
  await act(async () => { await i18n.changeLanguage('en'); });
  http.get.mockImplementation(async (url: string) => (url === '/me/wrapped' ? answer() : { data: {} }));
});
afterEach(() => vi.restoreAllMocks());

const page = () => render(
  <MemoryRouter initialEntries={['/portal/teacher/wrapped']}>
    <Routes>
      <Route path="/portal/teacher/wrapped" element={<WrappedPage />} />
      <Route path="*" element={<p data-testid="elsewhere">elsewhere</p>} />
    </Routes>
  </MemoryRouter>,
);
const ok = (body: Record<string, unknown>) => () => Promise.resolve({ data: body });

describe('the story', () => {
  it('opens on hello and waits: nothing advances by itself; Next goes through every slide to the share card', async () => {
    answer = ok(BODY);
    page();
    expect(await screen.findByText('Hi Ayesha')).toBeTruthy();
    expect(screen.getByTestId('wrapped-back')).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByTestId('wrapped-next'));
    expect(screen.getByTestId('wrapped-n-plans').textContent).toBe('40');
    expect(screen.getByText('lesson plans you used')).toBeTruthy();
    fireEvent.click(screen.getByTestId('wrapped-next'));
    expect(screen.getByTestId('wrapped-n-taught').textContent).toBe('12');
    expect(screen.getByText('Most taught: Science')).toBeTruthy();
    fireEvent.click(screen.getByTestId('wrapped-next'));
    expect(screen.getByText('March was your busiest month')).toBeTruthy();
    fireEvent.click(screen.getByTestId('wrapped-next'));
    expect(screen.getByTestId('wrapped-share-counts').textContent).toContain('40');
    expect(screen.queryByTestId('wrapped-next')).toBeNull();
    fireEvent.click(screen.getByTestId('wrapped-back'));
    expect(screen.getByText('March was your busiest month')).toBeTruthy();
  });

  it('tapping the slide itself also goes on', async () => {
    answer = ok(BODY);
    page();
    fireEvent.click(await screen.findByTestId('wrapped-slide-intro'));
    expect(screen.getByTestId('wrapped-n-plans')).toBeTruthy();
  });

  it('the share link is a WhatsApp share of her first name and counts only', async () => {
    answer = ok(BODY);
    page();
    await screen.findByText('Hi Ayesha');
    for (let k = 0; k < 4; k += 1) fireEvent.click(screen.getByTestId('wrapped-next'));
    const href = (screen.getByTestId('wrapped-share-wa') as HTMLAnchorElement).href;
    expect(href).toMatch(/^https:\/\/wa\.me\/\?text=/);
    const text = decodeURIComponent(href.split('text=')[1]);
    expect(text).toContain("Ayesha's 2026 on Rumi: 40 lesson plans · 12 classes taught.");
    expect(text).not.toMatch(/http/);
  });

  it('Copy puts the same text on the clipboard', async () => {
    answer = ok(BODY);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    page();
    await screen.findByText('Hi Ayesha');
    for (let k = 0; k < 4; k += 1) fireEvent.click(screen.getByTestId('wrapped-next'));
    await act(async () => { fireEvent.click(screen.getByTestId('wrapped-share-copy')); });
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("Ayesha's 2026 on Rumi"));
    expect(await screen.findByText('Copied')).toBeTruthy();
  });
});

describe('the other states', () => {
  it('no data: one friendly card, no numbers, no share', async () => {
    answer = ok({ ...BODY, cards: [], share: null });
    page();
    expect(await screen.findByTestId('wrapped-empty')).toBeTruthy();
    expect(screen.queryByTestId('wrapped-story')).toBeNull();
  });
  it('switch off (404) → back to Home', async () => {
    answer = () => Promise.reject({ response: { status: 404 } });
    page();
    expect(await screen.findByTestId('elsewhere')).toBeTruthy();
  });
  it('failed → Could not load, and Try again asks again', async () => {
    answer = () => Promise.reject(new Error('net'));
    page();
    const retry = await screen.findByText('Try again');
    answer = ok(BODY);
    fireEvent.click(retry);
    await waitFor(() => expect(screen.getByText('Hi Ayesha')).toBeTruthy());
  });
  it('Urdu: the story reads right to left in Urdu words', async () => {
    await act(async () => { await i18n.changeLanguage('ur'); });
    answer = ok(BODY);
    page();
    expect(await screen.findByText(/السلام علیکم/)).toBeTruthy();
    fireEvent.click(screen.getByTestId('wrapped-next'));
    expect(screen.getByText('لیسن پلان استعمال کیے')).toBeTruthy();
  });
});
