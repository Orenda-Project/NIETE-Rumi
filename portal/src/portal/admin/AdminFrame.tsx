import type { ReactNode } from 'react';
import { ChevronLeft, Languages, LogOut } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import nieteLogo from '@/assets/niete-logo.png';
import { cn } from '@/lib/utils';
import { useAuth } from '../hooks/useAuth';
import { useCopy, useFollowPreferredLanguage, useLang } from '../teacher/i18n';
import { useLanguageSwitch } from '../teacher/useLanguageSwitch';
import { Loading } from '../coach/ui';
import { Tabs } from '../teacher/ui/Tabs';
import { FOCUS } from '../teacher/ui/styles';
import { USER_ADMIN } from './copy';
import { ADMIN_SCHOOLS, ADMIN_USERS } from './paths';

const BAR_BUTTON = 'flex min-h-[56px] min-w-[56px] items-center justify-center gap-2 rounded-xl px-3 text-[15px] font-semibold text-white/85 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nu-focus';

/** The Admin's whole portal: a bar with the language and Log out, two tabs, the page. No other door exists. */
export function AdminFrame({ children }: { children: ReactNode }) {
  const c = useCopy(USER_ADMIN);
  const lang = useLang();
  const { user, loading, logout } = useAuth();
  const { status, toggle } = useLanguageSwitch();
  const { pathname } = useLocation();
  const ready = useFollowPreferredLanguage(!loading && !!user);
  return (
    <div lang={lang} dir={lang === 'ur' ? 'rtl' : 'ltr'} className="min-h-screen bg-[#f3f4f6] text-[#1d2025]">
      <header className="bg-primary text-primary-foreground">
        <div className="mx-auto flex max-w-3xl items-center gap-2.5 px-3">
          <img src={nieteLogo} alt="NIETE" className="h-8 w-8 rounded object-contain" />
          <span className="min-w-0 flex-1 truncate text-[17px] font-semibold">{c.title}</span>
          <button type="button" onClick={toggle} disabled={status === 'saving'} className={BAR_BUTTON}>
            <Languages className="hidden h-5 w-5 sm:block" aria-hidden="true" /><span>{c.switchLanguage}</span>
          </button>
          <button type="button" onClick={logout} aria-label={c.logout} className={BAR_BUTTON}>
            <LogOut className="h-5 w-5 rtl:rotate-180" aria-hidden="true" /><span className="hidden sm:inline">{c.logout}</span>
          </button>
        </div>
      </header>
      <main className="mx-auto flex max-w-3xl flex-col gap-3 px-3.5 pb-10 pt-3.5">
        {status === 'failed' ? <p role="alert" className="m-0 px-1 text-[15px] font-semibold text-[#c8331f]">{c.languageFailed}</p> : null}
        <Tabs
          label={c.title}
          value={pathname.startsWith(ADMIN_SCHOOLS) ? 'schools' : 'users'}
          tabs={[{ key: 'users', label: c.tabs.users, to: ADMIN_USERS }, { key: 'schools', label: c.tabs.schools, to: ADMIN_SCHOOLS }]}
        />
        {ready ? children : <Loading />}
      </main>
    </div>
  );
}

/** An inner page's heading, with Back. */
export function PageHead({ title, backTo }: { title: string; backTo: string }) {
  const c = useCopy(USER_ADMIN);
  return (
    <div className="flex items-center gap-1">
      <Link to={backTo} aria-label={c.back} className={cn('flex h-14 w-14 shrink-0 items-center justify-center rounded-full', FOCUS)}>
        <span className="flex h-10 w-10 items-center justify-center rounded-full border border-[#e5e7eb] bg-white text-[#33374a]">
          <ChevronLeft className="h-5 w-5 rtl:rotate-180" aria-hidden="true" />
        </span>
      </Link>
      <h1 className="m-0 min-w-0 flex-1 text-[24px] font-semibold leading-tight">{title}</h1>
    </div>
  );
}

