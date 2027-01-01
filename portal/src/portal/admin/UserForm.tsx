import { useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { useCopy } from '../teacher/i18n';
import { formatPhone } from '../teacher/format';
import { ButtonWithReason } from '../teacher/ui/ButtonWithReason';
import { ChoiceChips } from '../teacher/ui/ChoiceChips';
import { ConfirmTray } from '../teacher/ui/ConfirmTray';
import { TextLine } from '../teacher/ui/TextLine';
import { FOCUS, OUTLINE_WIDE } from '../teacher/ui/styles';
import { Failed, Loading, useLoad } from '../coach/ui';
import { PageHead } from './AdminFrame';
import { userAdmin, type Changes, type Check, type Level, type Person, type Role, type SchoolRef } from './api';
import { USER_ADMIN } from './copy';
import { Note, refusalText, schoolLine } from './parts';
import { SchoolPicker } from './SchoolPicker';
import { ADMIN_USERS } from './paths';

const ROLES: Role[] = ['teacher', 'principal', 'coach'];
const LEVELS: Level[] = ['PRIMARY', 'MIDDLE', 'HIGH'];
type Picked = Pick<SchoolRef, 'id' | 'name' | 'emis'>;
type Message = { tone: 'done' | 'error'; text: string } | null;
const same = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();
const shownPhone = (p: Person) => formatPhone(p.phone) ?? p.phone;

function useFields(p: Person | null) {
  const [role, setRole] = useState<Role | null>(p?.role ?? null);
  const [phone, setPhone] = useState(p ? shownPhone(p) : '');
  const [name, setName] = useState(p?.name ?? '');
  const [schools, setSchools] = useState<Picked[]>(p?.schools ?? []);
  const [levels, setLevels] = useState<Level[]>(p?.levels ?? []);
  // A teacher or principal has one school: leaving Coach keeps none of several, so the admin says which.
  const changeRole = (r: Role) => { setRole(r); if (r !== 'coach' && schools.length > 1) setSchools([]); };
  return { role, changeRole, phone, setPhone, name, setName, schools, setSchools, levels, setLevels };
}

function Fields({ f }: { f: ReturnType<typeof useFields> }) {
  const c = useCopy(USER_ADMIN);
  return (
    <>
      <ChoiceChips label={c.form.role} value={f.role} onChange={(k) => f.changeRole(k as Role)} options={ROLES.map((r) => ({ key: r, label: c.roles[r] }))} />
      <TextLine label={c.form.phone} value={f.phone} onChange={f.setPhone} maxLength={20} testId="user-phone" />
      <TextLine label={c.form.name} value={f.name} onChange={f.setName} maxLength={80} testId="user-name" />
      <SchoolPicker value={f.schools} onChange={f.setSchools} multiple={f.role === 'coach'} />
      {f.role === 'teacher' ? (
        <ChoiceChips multiple label={c.form.level} value={f.levels} onChange={(k) => f.setLevels(k as Level[])} options={LEVELS.map((l) => ({ key: l, label: c.levels[l] }))} />
      ) : null}
    </>
  );
}

export function AddUser() {
  const c = useCopy(USER_ADMIN);
  const navigate = useNavigate();
  const f = useFields(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>(null);
  const [found, setFound] = useState<Check | null>(null);

  const reason = busy ? c.saving : !f.role ? c.form.needRole : !f.phone.trim() ? c.form.needPhone : !f.name.trim() ? c.form.needName
    : !f.schools.length ? c.form.needSchool : f.role === 'teacher' && !f.levels.length ? c.form.needLevel : null;
  const body = () => ({
    role: f.role as Role, phone: f.phone, name: f.name, schoolIds: f.schools.map((s) => s.id), ...(f.role === 'teacher' ? { levels: f.levels } : {}),
  });

  const add = async () => {
    setFound(null);
    setBusy(true);
    const out = await userAdmin.add(body());
    setBusy(false);
    if (out.ok === false) return setMessage({ tone: 'error', text: refusalText(c, out) });
    return navigate(`${ADMIN_USERS}/${out.userId}`, { replace: true, state: { added: true, warning: out.warning } });
  };
  // A number on record is shown with who holds it before anything is written.
  const check = async () => {
    setMessage(null);
    setBusy(true);
    const out = await userAdmin.check(body());
    setBusy(false);
    if (out.ok === false) return setMessage({ tone: 'error', text: refusalText(c, out) });
    if (out.outcome === 'already_here') return setMessage({ tone: 'error', text: c.confirm.already });
    return out.outcome === 'new' ? add() : setFound(out);
  };

  const who = found?.person;
  return (
    <>
      <PageHead title={c.users.add} backTo={ADMIN_USERS} />
      <Fields f={f} />
      {message ? <Note tone={message.tone}>{message.text}</Note> : null}
      <ButtonWithReason label={c.users.add} reason={reason} onPress={check} testId="user-save" />
      <ConfirmTray open={!!found} title={c.confirm.onRecord} onClose={() => setFound(null)} cancelLabel={c.cancel} confirmLabel={c.confirm.move} onConfirm={add}
        line={who ? c.confirm.foundAt(who.name || c.users.noName, who.role ? c.roles[who.role] : c.noRole, who.schoolName || c.users.noSchool) : undefined}
        warning={found && f.role ? c.confirm.willBe(c.roles[f.role], found.toSchoolName) : undefined} />
    </>
  );
}

export function EditUser() {
  const { id = '' } = useParams();
  const c = useCopy(USER_ADMIN);
  const { state } = useLocation() as { state: { added?: boolean; warning?: string } | null };
  const [message, setMessage] = useState<Message>(
    state?.warning ? { tone: 'error', text: c.confirm.levelNotSaved } : state?.added ? { tone: 'done', text: c.confirm.added } : null,
  );
  const [version, setVersion] = useState(0);
  const { data, failed, reload } = useLoad(async () => ({ version, person: await userAdmin.user(id) }), [id, version]);
  return (
    <>
      <PageHead title={c.users.edit} backTo={ADMIN_USERS} />
      {message ? <Note tone={message.tone}>{message.text}</Note> : null}
      {!data ? (failed ? <Failed onRetry={reload} message={c.loadFailed} retryLabel={c.retry} /> : <Loading />)
        : <EditForm key={`${data.person.id}-${data.version}`} person={data.person} onMessage={setMessage} onSaved={() => setVersion((v) => v + 1)} />}
    </>
  );
}

function EditForm({ person, onMessage, onSaved }: { person: Person; onMessage: (m: Message) => void; onSaved: () => void }) {
  const c = useCopy(USER_ADMIN);
  const f = useFields(person);
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState<'role' | 'remove' | null>(null);

  const ids = f.schools.map((s) => s.id);
  const roleChanged = f.role !== person.role;
  const acrossCoach = roleChanged && (f.role === 'coach' || person.role === 'coach');
  const changes: Changes = {
    ...(f.name.trim() !== (person.name ?? '') ? { name: f.name } : {}),
    ...(f.phone.trim() !== shownPhone(person) ? { phone: f.phone } : {}),
    ...(roleChanged && f.role ? { role: f.role } : {}),
    ...(acrossCoach || !same(ids, person.schools.map((s) => s.id)) ? { schoolIds: ids } : {}),
    ...(f.role === 'teacher' && !same(f.levels, person.levels) ? { levels: f.levels } : {}),
  };
  const reason = busy ? c.saving : !Object.keys(changes).length ? c.form.noChange : !f.role ? c.form.needRole : !f.phone.trim() ? c.form.needPhone
    : !f.name.trim() ? c.form.needName : changes.schoolIds && !ids.length ? c.form.needSchool : changes.levels && !f.levels.length ? c.form.needLevel : null;

  const run = async (write: () => ReturnType<typeof userAdmin.edit>, done: string) => {
    setAsk(null);
    onMessage(null);
    setBusy(true);
    const out = await write();
    setBusy(false);
    if (out.ok === false) return onMessage({ tone: 'error', text: refusalText(c, out) });
    onMessage(out.warning ? { tone: 'error', text: c.confirm.levelNotSaved } : { tone: 'done', text: done });
    return onSaved();
  };
  const save = () => run(() => userAdmin.edit(person.id, changes), c.saved);

  return (
    <>
      <Fields f={f} />
      <ButtonWithReason label={c.save} reason={reason} onPress={() => (acrossCoach ? setAsk('role') : save())} testId="user-save" />
      {person.schools.length ? (
        <button type="button" disabled={busy} onClick={() => setAsk('remove')} className={cn(OUTLINE_WIDE, FOCUS, 'text-[#c8331f]')}>{c.confirm.remove}</button>
      ) : null}
      <ConfirmTray open={ask === 'role'} title={c.confirm.roleTitle} warning={f.role === 'coach' ? c.confirm.toCoach : c.confirm.fromCoach}
        onClose={() => setAsk(null)} cancelLabel={c.cancel} confirmLabel={c.confirm.change} onConfirm={save} />
      <ConfirmTray open={ask === 'remove'} title={c.confirm.removeTitle(person.name || c.users.noName)} line={c.confirm.removeLine(schoolLine(c, person.schools))}
        onClose={() => setAsk(null)} cancelLabel={c.cancel} confirmTone="danger" confirmLabel={c.confirm.removeYes}
        onConfirm={() => run(() => userAdmin.remove(person.id), c.confirm.removed)} />
    </>
  );
}
