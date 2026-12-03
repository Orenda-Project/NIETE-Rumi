import { useEffect } from 'react';

/**
 * bd-nr8mrm.11 — a tab left open across a deploy keeps running the old app (lazyPage only notices when an old
 * chunk is gone). At a safe point, the start and the end of New paper (her picks live in sessionStorage), ask the
 * server for index.html; when it names a different main script, reload once. One reload per new build: if the
 * reload still serves the old page (a cache), we stay put rather than loop.
 */
const MAIN = /<script[^>]*\ssrc="(\/assets\/index-[\w-]+\.js)"/;
const KEY = 'niete:stale-reload';

export function mainScriptOf(html: string): string | null {
  return html.match(MAIN)?.[1] ?? null;
}

type Deps = {
  doc?: Document;
  fetchFn?: (url: string, init: RequestInit) => Promise<Response>;
  reload?: () => void;
  storage?: Storage;
};

export async function reloadIfStale({
  doc = document,
  fetchFn = (u, i) => fetch(u, i),
  reload = () => window.location.reload(),
  storage = window.sessionStorage,
}: Deps = {}): Promise<boolean> {
  const running = mainScriptOf(doc.documentElement.outerHTML);
  if (!running) return false;
  try {
    const res = await fetchFn('/index.html', { cache: 'no-store' });
    if (!res.ok) return false;
    const latest = mainScriptOf(await res.text());
    if (!latest || latest === running || storage.getItem(KEY) === latest) return false;
    storage.setItem(KEY, latest);
    reload();
    return true;
  } catch {
    return false;
  }
}

/** Checks once when the step opens. */
export function useReloadIfStale(): void {
  useEffect(() => { void reloadIfStale(); }, []);
}
