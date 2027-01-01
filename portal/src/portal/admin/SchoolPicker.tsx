import { useState } from 'react';
import { Plus, School as SchoolIcon, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useCopy } from '../teacher/i18n';
import { ListRow } from '../teacher/ui/ListRow';
import { Tray } from '../teacher/ui/Tray';
import { FOCUS, LIST_CARD, OUTLINE_WIDE } from '../teacher/ui/styles';
import { SearchBox } from '../coach/ui';
import { userAdmin, type SchoolRef } from './api';
import { USER_ADMIN } from './copy';
import { PagedList, usePages, useSettled } from './parts';

type Picked = Pick<SchoolRef, 'id' | 'name' | 'emis'>;

/** One school (teacher, principal: a pick replaces it) or several (coach), from every active school. */
export function SchoolPicker({ value, onChange, multiple }: { value: Picked[]; onChange: (s: Picked[]) => void; multiple: boolean }) {
  const c = useCopy(USER_ADMIN);
  const [open, setOpen] = useState(false);
  const label = multiple ? c.form.schools : c.form.school;
  return (
    <section aria-label={label} className="flex flex-col gap-1.5">
      <h2 className="m-0 text-[16px] font-semibold">{label}</h2>
      {value.length ? (
        <ul className={cn(LIST_CARD, 'm-0 list-none p-0')}>
          {value.map((s, i) => (
            <li key={s.id} className={cn('flex min-h-[56px] items-center gap-3 ps-4', i > 0 && 'border-t border-[#f0f1f3]')}>
              <SchoolIcon className="h-5 w-5 shrink-0 text-[#6b7280]" aria-hidden="true" />
              <span className="flex min-w-0 flex-1 flex-col py-2">
                <bdi className="text-[16px] font-semibold leading-snug [overflow-wrap:anywhere]">{s.name}</bdi>
                <span className="text-[13px] text-[#6b7280]">{s.emis ? c.school.emisLine(s.emis) : c.school.noEmis}</span>
              </span>
              <button type="button" aria-label={c.form.takeOff(s.name)} onClick={() => onChange(value.filter((x) => x.id !== s.id))}
                className={cn('flex h-14 w-14 shrink-0 items-center justify-center text-[#6b7280]', FOCUS)}>
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {multiple || !value.length ? (
        <button type="button" onClick={() => setOpen(true)} className={cn(OUTLINE_WIDE, FOCUS)}>
          <Plus className="h-5 w-5" aria-hidden="true" />{value.length ? c.form.addSchool : c.form.selectSchool}
        </button>
      ) : null}
      <Tray open={open} title={c.form.selectSchool} onClose={() => setOpen(false)} tall>
        {open ? <Schools taken={value.map((s) => s.id)} onPick={(s) => { onChange(multiple ? [...value, s] : [s]); setOpen(false); }} /> : null}
      </Tray>
    </section>
  );
}

function Schools({ taken, onPick }: { taken: string[]; onPick: (s: Picked) => void }) {
  const c = useCopy(USER_ADMIN);
  const [typed, setTyped] = useState('');
  const q = useSettled(typed);
  const pages = usePages(async (page) => {
    const r = await userAdmin.schools({ q: q || undefined, status: 'active', page });
    return { items: r.schools, total: r.total };
  }, q);
  return (
    <>
      <SearchBox value={typed} onChange={setTyped} placeholder={c.form.searchSchool} />
      <PagedList pages={pages}>
        {(items) => (
          <div className={LIST_CARD}>
            {items.filter((s) => !taken.includes(s.id)).map((s, i) => (
              <ListRow key={s.id} variant="row" first={i === 0} label={s.name} glyph={<SchoolIcon className="h-6 w-6" aria-hidden="true" />}
                subtitle={[s.emis ? c.school.emisLine(s.emis) : c.school.noEmis, s.district ?? s.region].filter(Boolean).join(' · ')} onPress={() => onPick(s)} />
            ))}
          </div>
        )}
      </PagedList>
    </>
  );
}
