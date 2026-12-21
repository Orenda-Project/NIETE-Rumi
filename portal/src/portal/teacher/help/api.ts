import api from '../../services/api';

/**
 * bd-ik5e8j.4 — what the help entry reads and writes: GET /api/portal/help?lang= (her role's videos in the page's
 * language, and whether she has opened one before) and POST /api/portal/help/seen (once). Never throws.
 *
 * `seen` is also kept here for the page's life, so the moment she opens any help tray every "?" on screen stops
 * pulsing, before the server answers (subscribe / isSeenLocally).
 */
// bd-3xf7vb.1 (queue #217): 'observe' = the "?" on the coach and principal Observe pages (its film, when one is up).
export type HelpFeature = 'start' | 'lessons' | 'coaching' | 'training' | 'observe';
export type HelpVideo = {
  feature: string;
  lang: 'en' | 'ur';
  title: string;
  url: string;
  urlSmall: string | null;
  poster: string | null;
  seconds: number | null;
  bytes: number | null;
};
export type HelpData = { seen: boolean; videos: HelpVideo[] };

const KEEP_MS = 60 * 1000;
let kept: { lang: string; at: number; read: Promise<HelpData | null> } | null = null;
let seenHere = false;
let posted = false;
const listeners = new Set<() => void>();

/** Her help, cached for a minute per language; null when it could not be read (the "?" then stays still). */
export function loadHelp(lang: string): Promise<HelpData | null> {
  if (kept && kept.lang === lang && Date.now() - kept.at < KEEP_MS) return kept.read;
  const read = api.get('/help', { params: { lang } })
    .then(({ data }) => (data && data.success ? { seen: data.seen === true, videos: Array.isArray(data.videos) ? data.videos : [] } : null))
    .catch(() => null);
  kept = { lang, at: Date.now(), read };
  return read;
}

/**
 * Queue #500 — the observer portal-walkthrough films (Dr Rifat Yasmeen's, FICO Primary and FICO M/H), played in the Observe "?"
 * tray. `WALKTHROUGH_META` is what the row shows before she taps (length, size: the same files as the server's
 * dashboard/lib/observe-walkthroughs.js); the signed link comes from GET /help/walkthrough/:band only when she opens one.
 */
export type WalkBand = '1-5' | '6-12';
export const WALKTHROUGH_META: Record<WalkBand, { seconds: number; bytes: number }> = {
  '1-5': { seconds: 517, bytes: 6009014 },
  '6-12': { seconds: 549, bytes: 6277656 },
};

/** A film's signed link (good for an hour); null when the server could not give one. Never throws. */
export function loadWalkthrough(band: WalkBand): Promise<string | null> {
  return api.get(`/help/walkthrough/${band}`)
    .then(({ data }) => (data && data.success === true && typeof data.url === 'string' && /^https:\/\//.test(data.url) ? (data.url as string) : null))
    .catch(() => null);
}

/** She opened a help tray: every "?" stops at once; the server is told once per page life. */
export function markHelpSeen(): void {
  if (!seenHere) {
    seenHere = true;
    listeners.forEach((f) => f());
  }
  if (posted) return;
  posted = true;
  void api.post('/help/seen', {}).catch(() => { posted = false; });
}

export function isSeenLocally(): boolean {
  return seenHere;
}

export function subscribeSeen(f: () => void): () => void {
  listeners.add(f);
  return () => { listeners.delete(f); };
}

/** Tests only. */
export function resetHelp(): void {
  kept = null;
  seenHere = false;
  posted = false;
  listeners.clear();
}
