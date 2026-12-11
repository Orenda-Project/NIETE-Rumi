/**
 * bd-4b0l9b.1 — "Start DC observation" on an FLN plan page: opens Digital Coaching with this plan attached
 * (`plan=fln:<id>`), the plan's grade and subject as her class, and its title for the plan card. The server turns the
 * pick into the plan's text, so the lesson is graded against this plan.
 *
 * Shown only while FLN is in the one lesson-plan picker for her (the switch, and FLN lessons on in the /fln/me the page holds);
 * nothing while that is read or off. The upload checks the switch again on the server.
 */
import { Link } from 'react-router-dom';
import { COACHING_HOME } from '../../teacher/coaching/paths';
import { useFlnPickerSwitch } from '../onePicker';
import { flnStrings, type FlnLang, type FlnSubjectKey } from '../strings';
import { Chrome } from './text';

type Props = { planId: number | string; title: string; grade: number | null; subject: FlnSubjectKey; lang: FlnLang; lessons: boolean };

export function observeHref({ planId, title, grade, subject }: Omit<Props, 'lang' | 'lessons'>): string {
  const q = new URLSearchParams();
  if (grade != null) q.set('grade', String(grade));
  q.set('plan', `fln:${planId}`);
  // Her class is named in English, as the coaching screen and the report name it.
  q.set('subjectName', flnStrings('en').subject[subject]);
  if (title) q.set('title', title);
  return `${COACHING_HOME}?${q.toString()}`;
}

export function ObserveButton(props: Props) {
  const on = useFlnPickerSwitch();
  if (on !== true || !props.lessons) return null;
  const s = flnStrings(props.lang);
  return (
    <div className="fln-pdf-dl">
      <Link className="fln-btn fln-pdf-dl-btn" to={observeHref(props)} aria-label={s.observe}>
        <Chrome text={s.observe} rtl={props.lang === 'ur'} />
      </Link>
    </div>
  );
}
