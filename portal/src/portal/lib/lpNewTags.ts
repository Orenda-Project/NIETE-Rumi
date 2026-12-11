/**
 * Has this teacher used each new kind of lesson plan yet? (GET /api/portal/lp/new-tags, switch portal_lp_new_tags.)
 * A kind she has not used is drawn loud with a "New" tag; once used, it stays but drops the standout.
 *
 *   'new'   switch on, never used        → loud + "New"
 *   'used'  switch on, used at least once → dimmed
 *   null    loading, switch off (404), an error or a malformed answer → today's look, unchanged (fail closed)
 *
 * Plain fetch with the session cookie (like fln/api.ts), read on every mount and never cached: a plan opened a
 * minute ago must already count.
 */
import { useEffect, useState } from 'react';

export type LpNewTag = 'new' | 'used' | null;
export interface LpNewTags { fln: LpNewTag; own: LpNewTag }

const NONE: LpNewTags = { fln: null, own: null };
const URL = '/api/portal/lp/new-tags';

const tagOf = (x: unknown): LpNewTag | undefined => {
  const used = (x as { used?: unknown } | null | undefined)?.used;
  return typeof used === 'boolean' ? (used ? 'used' : 'new') : undefined;
};

export async function readLpNewTags(): Promise<LpNewTags> {
  try {
    const res = await fetch(URL, { credentials: 'include', cache: 'no-store', headers: { Accept: 'application/json' } });
    if (!res.ok) return NONE;
    const body = (await res.json()) as { fln?: unknown; own?: unknown };
    const fln = tagOf(body?.fln);
    const own = tagOf(body?.own);
    return fln && own ? { fln, own } : NONE;
  } catch {
    return NONE;
  }
}

export function useLpNewTags(): LpNewTags {
  const [tags, setTags] = useState<LpNewTags>(NONE);
  useEffect(() => {
    let live = true;
    void readLpNewTags().then((t) => { if (live) setTags(t); });
    return () => { live = false; };
  }, []);
  return tags;
}
