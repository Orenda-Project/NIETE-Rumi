import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, TriangleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useCopy } from '../teacher/i18n';
import { Loading, Failed } from '../coach/ui';
import { FOCUS, OUTLINE_WIDE } from '../teacher/ui/styles';
import type { Refusal, SchoolRef } from './api';
import { USER_ADMIN, type UserAdminCopy } from './copy';

/** The screen's sentence for a refused write; a reason with no words of its own is the plain "did not go through". */
export function refusalText(c: UserAdminCopy, r: Refusal): string {
  if (r.reason === 'cooldown') return c.cooldown(r.hoursRemaining ?? 48);
  if (r.reason === 'has_people') return c.hasPeople(r.people ?? 0, r.coaches ?? 0);
  if (r.reason === 'duplicate_emis') return r.schoolName ? c.duplicateEmis(r.schoolName) : c.refusals.duplicate_name;
  return (c.refusals as Record<string, string>)[r.reason] ?? c.refusals.failed;
}

/** A result that stays on the screen: done (green) or refused (red). */
export function Note({ tone, children }: { tone: 'done' | 'error'; children: ReactNode }) {
  const Icon = tone === 'done' ? Check : TriangleAlert;
  return (
    <p role={tone === 'done' ? 'status' : 'alert'} className={cn('m-0 flex gap-2.5 rounded-2xl px-3.5 py-3 text-[16px] font-medium leading-snug',
      tone === 'done' ? 'bg-[#eaf6ef] text-[#2f7a52]' : 'bg-[#fee4e2] text-[#c8331f]')}>
      <Icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
      <span dir="auto" className="min-w-0 flex-1">{children}</span>
    </p>
  );
}

/** What is typed, once typing stops. */
export function useSettled(value: string, ms = 300): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return settled.trim();
}

/** A list read page by page. A new `key` starts again; an answer for an older key is dropped. */
export function usePages<T>(load: (page: number) => Promise<{ items: T[]; total: number }>, key: string) {
  const [state, setState] = useState<{ key: string; items: T[]; total: number; page: number } | null>(null);
  const [failed, setFailed] = useState<false | 'error' | 'off'>(false);
  const [busy, setBusy] = useState(false);
  const latest = useRef(key);
  latest.current = key;
  const read = (page: number) => {
    setFailed(false);
    setBusy(true);
    load(page).then((r) => {
      if (latest.current !== key) return;
      setState((s) => ({ key, items: page > 1 && s ? [...s.items, ...r.items] : r.items, total: r.total, page }));
      setBusy(false);
    }).catch((e) => {
      if (latest.current !== key) return;
      // The lists answer 404 only while the switch is off.
      setFailed((e as { response?: { status?: number } })?.response?.status === 404 ? 'off' : 'error');
      setBusy(false);
    });
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => read(1), [key]);
  const here = state && state.key === key ? state : null;
  return { items: here?.items ?? null, total: here?.total ?? 0, failed, busy, more: () => read((here?.page ?? 0) + 1), retry: () => read((here?.page ?? 0) + 1) };
}

/** The list's states: grey blocks, could not load, nothing found, the rows, Show more. */
export function PagedList<T>({ pages, children }: { pages: ReturnType<typeof usePages<T>>; children: (items: T[]) => ReactNode }) {
  const c = useCopy(USER_ADMIN);
  if (pages.failed === 'off') return <Note tone="error">{c.off}</Note>;
  if (!pages.items) return pages.failed ? <Failed onRetry={pages.retry} message={c.loadFailed} retryLabel={c.retry} /> : <Loading />;
  if (!pages.items.length) return <p className="m-0 px-1 py-6 text-center text-[16px] text-[#6b7280]">{c.none}</p>;
  return (
    <>
      <p className="m-0 px-1 text-[13px] text-[#6b7280]">{c.total(pages.total)}</p>
      {children(pages.items)}
      {pages.failed ? <Failed onRetry={pages.retry} message={c.loadFailed} retryLabel={c.retry} /> : null}
      {!pages.failed && pages.items.length < pages.total
        ? <button type="button" disabled={pages.busy} onClick={pages.more} className={cn(OUTLINE_WIDE, FOCUS)}>{c.more}</button> : null}
    </>
  );
}

export const schoolLine = (c: UserAdminCopy, schools: Pick<SchoolRef, 'name'>[]) => {
  if (!schools.length) return c.users.noSchool;
  return schools.length === 1 ? schools[0].name : c.users.moreSchools(schools[0].name, schools.length - 1);
};
