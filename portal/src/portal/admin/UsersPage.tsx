import { useState } from 'react';
import { UserPlus } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { useCopy } from '../teacher/i18n';
import { formatPhone } from '../teacher/format';
import { ChoiceChips } from '../teacher/ui/ChoiceChips';
import { HistoryRow } from '../teacher/ui/HistoryRow';
import { FOCUS, LIST_CARD, OUTLINE_WIDE, PRIMARY_WIDE } from '../teacher/ui/styles';
import { SearchBox, useLoad } from '../coach/ui';
import { userAdmin, type Role } from './api';
import { USER_ADMIN } from './copy';
import { PagedList, schoolLine, usePages, useSettled } from './parts';
import { ADMIN_USERS } from './paths';

const ROLES: Role[] = ['teacher', 'principal', 'coach'];

/** Everyone with a role, at every school; a search also finds a number that has no role yet. ?school=<id> is one school. */
export default function UsersPage() {
  const c = useCopy(USER_ADMIN);
  const [params, setParams] = useSearchParams();
  const schoolId = params.get('school') || undefined;
  const [typed, setTyped] = useState('');
  const [role, setRole] = useState<'all' | Role>('all');
  const q = useSettled(typed);
  const school = useLoad(async () => (schoolId ? userAdmin.school(schoolId) : null), [schoolId]).data;
  const pages = usePages(async (page) => {
    const r = await userAdmin.users({ q: q || undefined, role: role === 'all' ? undefined : role, schoolId, page });
    return { items: r.users, total: r.total };
  }, JSON.stringify([q, role, schoolId]));

  return (
    <>
      <Link to={`${ADMIN_USERS}/new`} className={cn(PRIMARY_WIDE, FOCUS)}>
        <UserPlus className="h-5 w-5" aria-hidden="true" />{c.users.add}
      </Link>
      <SearchBox value={typed} onChange={setTyped} placeholder={c.users.search} />
      <ChoiceChips label={c.users.filter} hideLabel value={role} onChange={(k) => setRole(k as 'all' | Role)}
        options={[{ key: 'all', label: c.users.all }, ...ROLES.map((r) => ({ key: r, label: c.users[r] }))]} />
      {schoolId ? (
        <div className="flex flex-col gap-2">
          <h1 className="m-0 px-1 text-[20px] font-semibold"><bdi>{school?.name ?? c.form.school}</bdi></h1>
          <button type="button" onClick={() => setParams({})} className={cn(OUTLINE_WIDE, FOCUS)}>{c.users.allSchools}</button>
        </div>
      ) : null}
      <PagedList pages={pages}>
        {(items) => (
          <div className={LIST_CARD}>
            {items.map((u, i) => (
              <HistoryRow key={u.id} lead="person" first={i === 0} wrapTitle title={u.name || c.users.noName}
                extra={`${formatPhone(u.phone) ?? u.phone} · ${schoolLine(c, u.schools)}`}
                chip={{ text: u.role ? c.roles[u.role] : c.noRole, tone: u.role ? 'info' : 'waiting' }}
                action="chevron" to={`${ADMIN_USERS}/${u.id}`} />
            ))}
          </div>
        )}
      </PagedList>
    </>
  );
}
