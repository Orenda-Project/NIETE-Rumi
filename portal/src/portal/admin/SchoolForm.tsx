import { useState } from 'react';
import { MapPin } from 'lucide-react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { useCopy } from '../teacher/i18n';
import { ButtonWithReason } from '../teacher/ui/ButtonWithReason';
import { ConfirmTray } from '../teacher/ui/ConfirmTray';
import { SelectField } from '../teacher/ui/SelectField';
import { StatusChip } from '../teacher/ui/StatusChip';
import { TextLine } from '../teacher/ui/TextLine';
import { FOCUS, OUTLINE_WIDE } from '../teacher/ui/styles';
import { Failed, Loading, useLoad } from '../coach/ui';
import { PageHead } from './AdminFrame';
import { userAdmin, type Area, type Done, type School } from './api';
import { USER_ADMIN } from './copy';
import { Note, refusalText } from './parts';
import { ADMIN_SCHOOLS, ADMIN_USERS } from './paths';

type Message = { tone: 'done' | 'error'; text: string } | null;
const areaOf = (areas: Area[], s: School) => areas.find((a) => a.region === s.region && (!a.district || a.district === s.district))?.id ?? null;

function SchoolFields({ name, setName, areas, area, setArea, emis, setEmis }: {
  name: string; setName: (v: string) => void; areas: Area[]; area: string | null; setArea: (v: string) => void;
  emis: string; setEmis: ((v: string) => void) | null;
}) {
  const c = useCopy(USER_ADMIN);
  return (
    <>
      <TextLine label={c.school.name} value={name} onChange={setName} maxLength={80} testId="school-name" />
      <SelectField label={c.school.area} title={c.school.selectArea} value={area} onChange={setArea} icon={<MapPin className="h-5 w-5" />}
        options={areas.map((a) => ({ value: a.id, label: a.title }))} />
      {setEmis ? <TextLine label={c.school.emisOptional} value={emis} onChange={setEmis} maxLength={16} testId="school-emis" />
        : <p className="m-0 px-1 text-[16px]"><span className="text-[#6b7280]">{c.school.emis}: </span><bdi className="font-semibold">{emis || c.school.noEmis}</bdi></p>}
    </>
  );
}

export function AddSchool() {
  const c = useCopy(USER_ADMIN);
  const navigate = useNavigate();
  const areas = useLoad(userAdmin.areas, []);
  const [name, setName] = useState('');
  const [area, setArea] = useState<string | null>(null);
  const [emis, setEmis] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>(null);
  const [similar, setSimilar] = useState<string | null>(null);

  const add = async (confirmSimilar: boolean) => {
    setSimilar(null);
    setMessage(null);
    setBusy(true);
    const out = await userAdmin.addSchool({ name, emis, areaId: area as string, confirmSimilar });
    setBusy(false);
    if (out.ok === false) {
      if (out.reason === 'similar') return setSimilar(out.schoolName ?? '');
      return setMessage({ tone: 'error', text: refusalText(c, out) });
    }
    return navigate(`${ADMIN_SCHOOLS}/${out.schoolId}`, { replace: true, state: { added: true } });
  };
  const reason = busy ? c.saving : !name.trim() ? c.school.needName : !area ? c.school.needArea : null;
  return (
    <>
      <PageHead title={c.school.add} backTo={ADMIN_SCHOOLS} />
      {!areas.data ? (areas.failed ? <Failed onRetry={areas.reload} message={c.loadFailed} retryLabel={c.retry} /> : <Loading />) : (
        <>
          <SchoolFields name={name} setName={setName} areas={areas.data} area={area} setArea={setArea} emis={emis} setEmis={setEmis} />
          {message ? <Note tone={message.tone}>{message.text}</Note> : null}
          <ButtonWithReason label={c.school.add} reason={reason} onPress={() => add(false)} testId="school-save" />
        </>
      )}
      <ConfirmTray open={similar !== null} title={c.school.similarTitle} line={c.school.similarLine(similar ?? '')} onClose={() => setSimilar(null)}
        cancelLabel={c.cancel} confirmLabel={c.school.similarYes} onConfirm={() => add(true)} />
    </>
  );
}

export function EditSchool() {
  const { id = '' } = useParams();
  const c = useCopy(USER_ADMIN);
  const { state } = useLocation() as { state: { added?: boolean } | null };
  const [message, setMessage] = useState<Message>(state?.added ? { tone: 'done', text: c.school.added } : null);
  const [version, setVersion] = useState(0);
  const { data, failed, reload } = useLoad(async () => {
    const [school, areas] = await Promise.all([userAdmin.school(id), userAdmin.areas()]);
    return { school, areas, version };
  }, [id, version]);
  return (
    <>
      <PageHead title={c.school.edit} backTo={ADMIN_SCHOOLS} />
      {message ? <Note tone={message.tone}>{message.text}</Note> : null}
      {!data ? (failed ? <Failed onRetry={reload} message={c.loadFailed} retryLabel={c.retry} /> : <Loading />)
        : <EditForm key={`${data.school.id}-${data.version}`} school={data.school} areas={data.areas} onMessage={setMessage} onSaved={() => setVersion((v) => v + 1)} />}
    </>
  );
}

function EditForm({ school, areas, onMessage, onSaved }: { school: School; areas: Area[]; onMessage: (m: Message) => void; onSaved: () => void }) {
  const c = useCopy(USER_ADMIN);
  const was = areaOf(areas, school);
  const [name, setName] = useState(school.name);
  const [area, setArea] = useState(was);
  const [emis, setEmis] = useState(school.emis ?? '');
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(false);

  const changes = {
    ...(name.trim() !== school.name ? { name } : {}),
    ...(area && area !== was ? { areaId: area } : {}),
    ...(emis.trim() !== (school.emis ?? '') ? { emis } : {}),
  };
  const run = async (write: () => Promise<Done>) => {
    setAsk(false);
    onMessage(null);
    setBusy(true);
    const out = await write();
    setBusy(false);
    if (out.ok === false) return onMessage({ tone: 'error', text: refusalText(c, out) });
    onMessage({ tone: 'done', text: c.saved });
    return onSaved();
  };
  const reason = busy ? c.saving : !Object.keys(changes).length ? c.form.noChange : !name.trim() ? c.school.needName : null;
  const counts = (['teachers', 'principals', 'coaches'] as const).map((k) => `${c.school.counts[k]}: ${school[k]}`);
  return (
    <>
      <div className="flex flex-wrap gap-1.5 px-1">
        {!school.isActive ? <StatusChip text={c.school.inactive} tone="error" /> : null}
        {counts.map((t) => <StatusChip key={t} text={t} className="bg-white" />)}
      </div>
      <Link to={`${ADMIN_USERS}?school=${school.id}`} className={cn(OUTLINE_WIDE, FOCUS)}>{c.school.seeUsers}</Link>
      {/* Coach records are keyed on the EMIS: it is set once, while no coach holds the school. */}
      <SchoolFields name={name} setName={setName} areas={areas} area={area} setArea={setArea} emis={emis} setEmis={!school.emis && !school.coaches ? setEmis : null} />
      <ButtonWithReason label={c.save} reason={reason} onPress={() => run(() => userAdmin.editSchool(school.id, changes))} testId="school-save" />
      {school.isActive
        ? <button type="button" disabled={busy} onClick={() => setAsk(true)} className={cn(OUTLINE_WIDE, FOCUS, 'text-[#c8331f]')}>{c.school.deactivate}</button>
        : <button type="button" disabled={busy} onClick={() => run(() => userAdmin.setActive(school.id, true))} className={cn(OUTLINE_WIDE, FOCUS)}>{c.school.reactivate}</button>}
      <ConfirmTray open={ask} title={c.school.deactivateTitle} line={c.school.deactivateLine} onClose={() => setAsk(false)} cancelLabel={c.cancel}
        confirmTone="danger" confirmLabel={c.school.deactivateYes} onConfirm={() => run(() => userAdmin.setActive(school.id, false))} />
    </>
  );
}
