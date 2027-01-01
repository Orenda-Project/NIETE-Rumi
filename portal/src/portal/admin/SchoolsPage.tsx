import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { useCopy } from '../teacher/i18n';
import { ChoiceChips } from '../teacher/ui/ChoiceChips';
import { HistoryRow } from '../teacher/ui/HistoryRow';
import { FOCUS, LIST_CARD, PRIMARY_WIDE } from '../teacher/ui/styles';
import { SearchBox } from '../coach/ui';
import { userAdmin } from './api';
import { USER_ADMIN } from './copy';
import { PagedList, usePages, useSettled } from './parts';
import { ADMIN_SCHOOLS } from './paths';

type Status = 'active' | 'inactive';

export default function SchoolsPage() {
  const c = useCopy(USER_ADMIN);
  const [typed, setTyped] = useState('');
  const [status, setStatus] = useState<Status>('active');
  const q = useSettled(typed);
  const pages = usePages(async (page) => {
    const r = await userAdmin.schools({ q: q || undefined, status, page });
    return { items: r.schools, total: r.total };
  }, JSON.stringify([q, status]));
  return (
    <>
      <Link to={`${ADMIN_SCHOOLS}/new`} className={cn(PRIMARY_WIDE, FOCUS)}><Plus className="h-5 w-5" aria-hidden="true" />{c.school.add}</Link>
      <SearchBox value={typed} onChange={setTyped} placeholder={c.school.search} />
      <ChoiceChips label={c.school.filter} hideLabel value={status} onChange={(k) => setStatus(k as Status)}
        options={[{ key: 'active', label: c.school.active }, { key: 'inactive', label: c.school.inactive }]} />
      <PagedList pages={pages}>
        {(items) => (
          <div className={LIST_CARD}>
            {items.map((s, i) => (
              <HistoryRow key={s.id} lead="school" first={i === 0} wrapTitle title={s.name}
                extra={[s.emis ? c.school.emisLine(s.emis) : c.school.noEmis, s.district ?? s.region].filter(Boolean).join(' · ')}
                chip={{ text: c.school.people(s.teachers + s.principals + s.coaches), tone: 'info' }} action="chevron" to={`${ADMIN_SCHOOLS}/${s.id}`} />
            ))}
          </div>
        )}
      </PagedList>
    </>
  );
}
