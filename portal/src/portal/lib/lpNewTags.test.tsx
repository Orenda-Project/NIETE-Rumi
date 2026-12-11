import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { readLpNewTags, useLpNewTags } from './lpNewTags';

/**
 * Has this teacher used each new kind of lesson plan yet? GET /api/portal/lp/new-tags.
 *   200 { fln:{used}, own:{used} } → 'new' when unused, 'used' when used
 *   404 (switch off), 5xx, network error, malformed → null for both (the page draws today's look)
 *   read on every mount, never cached
 */
function answer(status: number, body?: unknown) {
  const fn = vi.fn(async () => new Response(body === undefined ? null : JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fn);
  return fn;
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('readLpNewTags', () => {
  it('unused → new, used → used; plain fetch with the cookie, never cached', async () => {
    const f = answer(200, { success: true, fln: { used: false }, own: { used: true } });
    expect(await readLpNewTags()).toEqual({ fln: 'new', own: 'used' });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/portal/lp/new-tags');
    expect(init).toMatchObject({ credentials: 'include', cache: 'no-store' });
  });

  it('404, 500, a network error or a malformed body → null for both', async () => {
    for (const [s, b] of [[404, {}], [500, {}], [200, { success: true }], [200, { fln: { used: 'yes' }, own: {} }]] as const) {
      answer(s, b);
      expect(await readLpNewTags()).toEqual({ fln: null, own: null });
    }
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    expect(await readLpNewTags()).toEqual({ fln: null, own: null });
  });
});

function Probe() {
  const t = useLpNewTags();
  return <p data-testid="t">{`${t.fln}/${t.own}`}</p>;
}

describe('useLpNewTags', () => {
  it('null while loading, then the answer; a fresh read on every mount', async () => {
    const f = answer(200, { success: true, fln: { used: true }, own: { used: false } });
    render(<Probe />);
    expect(screen.getByTestId('t').textContent).toBe('null/null');
    await waitFor(() => expect(screen.getByTestId('t').textContent).toBe('used/new'));
    cleanup();
    render(<Probe />);
    await waitFor(() => expect(screen.getByTestId('t').textContent).toBe('used/new'));
    expect(f).toHaveBeenCalledTimes(2);
  });
});
