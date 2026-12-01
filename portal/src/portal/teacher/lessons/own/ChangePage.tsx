import { useEffect, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { teacherPath } from '../../routes';
import { ChoiceChips, DockButton } from '../../ui';
import { FOCUS } from '../../ui/styles';
import { useCopy } from '../../i18n';
import TeacherPage from '../../TeacherPage';
import { lessonsUrl } from '../paths';
import { OWN } from './copy';
import { CHANGE_PARTS, TEXT_MAX, checkLocal, readChange, type ChangeAt, type Refusal } from './change';
import { requestChange, useLpMakeOwn } from './api';
import { ChangeEntry } from './ChangeEntry';

/**
 * bd-snkn32.15 — "Change this plan": she picks a part, says what should change, and the waiting screen opens on the
 * changed plan (the same Preparing poll and viewer as any own plan). The bot decides; a refusal is told in plain words
 * and she stays. Dark unless lpMakeOwn.
 */
export function ChangePage() {
  const c = readChange(useLocation().search);
  const on = useLpMakeOwn();
  if (!c || on === false) return <Navigate to={teacherPath('lessons')} replace />;
  return <Change c={c} />;
}

function Change({ c }: { c: ChangeAt }) {
  const C = useCopy(OWN);
  const navigate = useNavigate();
  const location = useLocation();
  const [part, setPart] = useState<string | null>(c.part ?? null); // a section card names its section
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Refusal | 'error' | 'pick' | null>(null);
  // bd-snkn32.55 — at 360px the box for her words starts under the dock; a picked part brings her to it.
  const box = useRef<HTMLTextAreaElement>(null);
  const toBox = (focus: boolean) => {
    const el = box.current;
    if (!el) return;
    if (typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
    if (focus) el.focus();
  };
  useEffect(() => { if (c.part) toBox(false); }, [c.part]);
  const back = () => (location.key !== 'default' ? navigate(-1) : navigate(teacherPath('lessons'), { replace: true }));

  async function send() {
    if (busy) return;
    // bd-snkn32.55 — the button is never a silent grey: it says what is missing.
    if (!part) { setSaid('pick'); return; }
    const local = checkLocal(c.band, part, text);
    if (local) { setSaid(local === 'bad_request' ? 'error' : local); if (local === 'too_short') toBox(true); return; }
    setBusy(true);
    setSaid(null);
    const r = await requestChange(c.own, part as string, text);
    setBusy(false);
    if (r && 'renderId' in r) {
      navigate(lessonsUrl('preparing', {
        grade: c.grade, subject: c.subject, chapter: c.chapter, lesson: c.lesson, render: r.renderId, title: c.title,
      }), { replace: true });
      return;
    }
    setSaid(r && 'outcome' in r ? r.outcome : 'error');
  }

  const used = c.left <= 0;
  return (
    <TeacherPage
      feature="lessons"
      crumb={c.title ?? C.changeTitle}
      title={used ? C.changeTitle : C.whichPart}
      onBack={back}
      testId="own-change"
      dock={used ? undefined : (
        <DockButton disabled={busy} testId="own-change-send" onClick={() => { void send(); }}>
          {said === 'error' ? C.tryAgain : C.changeMyPlan}
        </DockButton>
      )}
    >
      {used ? <ChangeEntry at={c} /> : (
        <>
          {/* bd-snkn32.55 — chips, not five tall rows: at 360px the rows pushed her words' box under the dock. */}
          <ChoiceChips
            label={C.whichPart}
            hideLabel
            options={CHANGE_PARTS[c.band].map((p) => ({ key: p, label: C.partNames[p] }))}
            value={part}
            onChange={(p) => { setPart(p); if (said === 'pick') setSaid(null); toBox(true); }}
            testIdPrefix="own-part-"
          />
          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] font-semibold text-[#4b5563]">{C.whatToChange}</span>
            <span className="text-[13px] text-[#6b7280]">{C.changeHint}</span>
            <textarea
              ref={box}
              value={text}
              maxLength={TEXT_MAX}
              onChange={(e) => setText(e.target.value)}
              className={`min-h-[96px] rounded-2xl border border-[#e5e7eb] bg-white px-4 py-3 text-[16px] ${FOCUS}`}
              data-testid="own-change-text"
            />
          </label>
          {said ? (
            <p role="alert" className="text-[16px] font-semibold text-[#c8331f]">
              {said === 'error' ? C.couldNotMake : said === 'pick' ? C.pickPart : C.refusals[said]}
            </p>
          ) : null}
        </>
      )}
    </TeacherPage>
  );
}
