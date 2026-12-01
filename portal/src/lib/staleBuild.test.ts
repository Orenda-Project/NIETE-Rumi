/**
 * bd-nr8mrm.11 — a tab left open across a deploy runs the old app.
 *
 * lazyPage only reloads when an old chunk is gone; a tab whose pages are all loaded never notices. Ramisha's
 * tab, opened before the page-count heads-up shipped, made a paper with the old code a day later. On the
 * New paper steps the app asks the server for index.html and, when it names a different main script, reloads
 * once (her picks are kept in sessionStorage). Never a loop: one reload per new build.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mainScriptOf, reloadIfStale } from './staleBuild';

const page = (hash: string) =>
  `<!doctype html><html><head><script type="module" crossorigin src="/assets/index-${hash}.js"></script></head></html>`;

function setup(running: string | null, served: string | Error) {
  const doc = new DOMParser().parseFromString(running ? page(running) : '<html></html>', 'text/html');
  const fetchFn = vi.fn(async () => {
    if (served instanceof Error) throw served;
    return { ok: true, text: async () => page(served) } as Response;
  });
  const reload = vi.fn();
  return { doc, fetchFn, reload, storage: window.sessionStorage };
}

beforeEach(() => window.sessionStorage.clear());

describe('mainScriptOf', () => {
  it('finds the hashed main script in index.html', () => {
    expect(mainScriptOf(page('PnMmveA4'))).toBe('/assets/index-PnMmveA4.js');
  });
  it('skips a preloaded chunk that happens to be called index', () => {
    const html = `<link rel="modulepreload" href="/assets/index-Chunk111.js">${page('Main2222')}`;
    expect(mainScriptOf(html)).toBe('/assets/index-Main2222.js');
  });
  it('is null when there is none (dev server, Android app)', () => {
    expect(mainScriptOf('<script type="module" src="/src/main.tsx"></script>')).toBeNull();
  });
});

describe('reloadIfStale', () => {
  it('reloads when the server names a newer main script', async () => {
    const s = setup('PnMmveA4', 'Zx9newer');
    expect(await reloadIfStale(s)).toBe(true);
    expect(s.reload).toHaveBeenCalledTimes(1);
    expect(s.fetchFn).toHaveBeenCalledWith('/index.html', { cache: 'no-store' });
  });

  it('does nothing when the tab runs the current build', async () => {
    const s = setup('PnMmveA4', 'PnMmveA4');
    expect(await reloadIfStale(s)).toBe(false);
    expect(s.reload).not.toHaveBeenCalled();
  });

  it('reloads once per new build, never a loop', async () => {
    const s = setup('PnMmveA4', 'Zx9newer');
    await reloadIfStale(s);
    await reloadIfStale(s);
    expect(s.reload).toHaveBeenCalledTimes(1);
  });

  it('stays put when offline or the server fails', async () => {
    const s = setup('PnMmveA4', new Error('offline'));
    expect(await reloadIfStale(s)).toBe(false);
    expect(s.reload).not.toHaveBeenCalled();
  });

  it('stays put when the running page has no hashed script', async () => {
    const s = setup(null, 'Zx9newer');
    expect(await reloadIfStale(s)).toBe(false);
    expect(s.reload).not.toHaveBeenCalled();
  });
});
