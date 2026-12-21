import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import i18n from 'i18next';
import { MemoryRouter } from 'react-router-dom';

/**
 * Queue #500 — Dr Rifat Yasmeen's two observer portal-walkthrough films in the "?" tray, beside the manual (her Notion card,
 * 20 Dec: "add 2 observer walkthrough videos ... same place as the user manual, clearly labelled so Primary observers open
 * the Primary one and Middle/High the M/H one"):
 *
 *   Given the v6 switch is on        the tray (How to observe) has a "Portal walkthrough" part under the indicator guides:
 *                                    "Portal walkthrough · FICO Primary (Grades 1–5)" and "… FICO M/H (Grades 6–12)"
 *   Inside a visit                   its own level's film first, marked "This visit" (same rule as the guides)
 *   When she taps a film             the tray shows it: the signed link is asked for then (GET /help/walkthrough/:band),
 *                                    a player with controls; Back returns to the tray; a failed link says so and retries
 *   Not behind the help-videos switch  they show with no help manifest at all (the v6 switch is their only switch)
 *   The film is Urdu-narrated        both languages say so on the row
 *   The storage key               never reaches the page: only the signed link
 */

vi.mock('../../../components/PortalLayout', () => ({ default: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock('../../../lib/recordingSession', () => ({ useRecordingSession: () => null, useLogoutGuard: (f: () => void) => f }));
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ user: { firstName: 'Sample', lastName: 'Coach', phoneNumber: '923000000000' }, loading: false, logout: vi.fn() }) }));
vi.mock('../../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
const cfg = { features: {} as Record<string, boolean> };
vi.mock('../../../lib/useNewUi', async (orig) => ({
  ...(await orig<object>()),
  readConfigShared: () => Promise.resolve({ success: true, features: cfg.features }),
}));

import api from '../../../services/api';
import TeacherPage from '../../TeacherPage';
import { resetHelp } from '../api';
import { ObserveHelpButton } from './ObserveHelp';
import observeHelpSrc from './ObserveHelp.tsx?raw';

const http = api as unknown as { get: ReturnType<typeof vi.fn>; post: ReturnType<typeof vi.fn> };
const SIGNED = 'https://r2.example/signed-walkthrough?X-Amz-Signature=abc';
let walkAnswer: (band: string) => Promise<unknown>;

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  resetHelp();
  cfg.features = { coachFlowV2: true };
  walkAnswer = async (band) => ({ data: { success: true, band, url: SIGNED, seconds: band === '1-5' ? 517 : 549, bytes: band === '1-5' ? 6009014 : 6277656 } });
  http.get.mockImplementation(async (url: string) => {
    if (url === '/help') throw Object.assign(new Error('404'), { response: { status: 404 } });
    const m = /^\/help\/walkthrough\/(.+)$/.exec(url);
    if (m) return walkAnswer(m[1]);
    return { data: {} };
  });
  http.post.mockResolvedValue({ data: { success: true, seen: true } });
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
});

const page = (band?: '1-5' | '6-12') => render(
  <MemoryRouter>
    <TeacherPage title="Feedback Form" crumb="Observe" backTo="/portal/coach" action={<ObserveHelpButton band={band} />}><p>body</p></TeacherPage>
  </MemoryRouter>,
);
const openTray = async () => {
  fireEvent.click(await screen.findByTestId('observe-help-button'));
  return screen.findByTestId('observe-help-tray');
};
const PRIMARY = 'Portal walkthrough · FICO Primary (Grades 1–5)';
const MH = 'Portal walkthrough · FICO M/H (Grades 6–12)';

describe('the tray lists the two films, labelled by level', () => {
  it('no help manifest at all: both rows are there, Primary first, with the exact labels', async () => {
    page();
    const tray = await openTray();
    const rows = within(tray).getAllByTestId('observe-walk-row');
    expect(rows.map((r) => r.getAttribute('data-band'))).toEqual(['1-5', '6-12']);
    expect(rows[0].textContent).toContain(PRIMARY);
    expect(rows[1].textContent).toContain(MH);
    // length, size and that the narration is Urdu: known before she taps
    expect(rows[0].textContent).toContain('8:37');
    expect(rows[0].textContent).toContain('6 MB');
    expect(rows[0].textContent).toContain('Urdu narration');
    expect(within(tray).queryByText('This visit')).toBeNull();
    // the guides are still there, and nothing was asked of the server just to draw the list
    expect(within(tray).getAllByTestId('observe-guide-row')).toHaveLength(2);
    expect(http.get).not.toHaveBeenCalledWith(expect.stringContaining('/help/walkthrough'));
  });

  it('inside a 6–12 visit: the M/H film first, marked "This visit"; the Primary one still reachable', async () => {
    page('6-12');
    const tray = await openTray();
    const rows = within(tray).getAllByTestId('observe-walk-row');
    expect(rows.map((r) => r.getAttribute('data-band'))).toEqual(['6-12', '1-5']);
    expect(within(rows[0]).getByText('This visit')).toBeTruthy();
    expect(within(rows[1]).queryByText('This visit')).toBeNull();
  });

  it('the switch off: no "?", so no films', async () => {
    cfg.features = { coachFlowV2: false, principalFlowV2: false };
    page();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByTestId('observe-help-button')).toBeNull();
    expect(screen.queryByTestId('observe-walk-row')).toBeNull();
  });

  it('in Urdu: both labels and the narration line in Urdu', async () => {
    if (!i18n.isInitialized) await i18n.init({ lng: 'en', resources: {} });
    await act(async () => { await i18n.changeLanguage('ur'); });
    try {
      page();
      const tray = await openTray();
      const rows = within(tray).getAllByTestId('observe-walk-row');
      expect(rows[0].textContent).toContain('پورٹل واک تھرو · فائیکو پرائمری (جماعت 1 تا 5)');
      expect(rows[1].textContent).toContain('پورٹل واک تھرو · فائیکو ایم ایچ (جماعت 6 تا 12)');
      expect(rows[0].textContent).toContain('اردو آڈیو');
    } finally {
      await act(async () => { await i18n.changeLanguage('en'); });
    }
  });
});

describe('opening a film', () => {
  it('asks for that band\'s signed link then, and plays it with controls; Back returns to the tray', async () => {
    page();
    const tray = await openTray();
    fireEvent.click(within(tray).getAllByTestId('observe-walk-row')[1]);
    const video = await screen.findByTestId('walk-video');
    expect(http.get).toHaveBeenCalledWith('/help/walkthrough/6-12');
    expect(http.get).not.toHaveBeenCalledWith('/help/walkthrough/1-5');
    expect(video.getAttribute('src')).toBe(SIGNED);
    expect(video.hasAttribute('controls')).toBe(true);
    expect(screen.getByTestId('observe-help-tray').textContent).toContain(MH);
    fireEvent.click(screen.getByTestId('walk-back'));
    expect(await screen.findAllByTestId('observe-walk-row')).toHaveLength(2);
    expect(screen.queryByTestId('walk-video')).toBeNull();
  });

  it('while the link loads: a grey block, not a spinner', async () => {
    let release: (v: unknown) => void = () => undefined;
    walkAnswer = () => new Promise((r) => { release = r; });
    page();
    const tray = await openTray();
    fireEvent.click(within(tray).getAllByTestId('observe-walk-row')[0]);
    expect(await screen.findByTestId('walk-loading')).toBeTruthy();
    expect(screen.queryByTestId('walk-video')).toBeNull();
    await act(async () => { release({ data: { success: true, band: '1-5', url: SIGNED, seconds: 517, bytes: 6009014 } }); });
    expect(await screen.findByTestId('walk-video')).toBeTruthy();
  });

  it('a failed link says so and Try again asks again', async () => {
    walkAnswer = async () => { throw new Error('503'); };
    page();
    const tray = await openTray();
    fireEvent.click(within(tray).getAllByTestId('observe-walk-row')[0]);
    expect(await screen.findByTestId('walk-failed')).toBeTruthy();
    expect(screen.queryByTestId('walk-video')).toBeNull();
    walkAnswer = async (band) => ({ data: { success: true, band, url: SIGNED, seconds: 517, bytes: 6009014 } });
    fireEvent.click(screen.getByTestId('walk-retry'));
    await waitFor(() => expect(screen.getByTestId('walk-video').getAttribute('src')).toBe(SIGNED));
    expect(http.get.mock.calls.filter((c) => c[0] === '/help/walkthrough/1-5')).toHaveLength(2);
  });

  it('an answer with success:false (or no url) is a failure too, never an empty player', async () => {
    walkAnswer = async () => ({ data: { success: false } });
    page();
    const tray = await openTray();
    fireEvent.click(within(tray).getAllByTestId('observe-walk-row')[0]);
    expect(await screen.findByTestId('walk-failed')).toBeTruthy();
    expect(screen.queryByTestId('walk-video')).toBeNull();
  });

  it('the page never holds the storage key: only the server names it', () => {
    expect(observeHelpSrc).not.toContain('observe-walkthrough');
  });
});
