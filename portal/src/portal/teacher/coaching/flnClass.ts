/**
 * Digital Coaching's Grade and subject picker names the three FLN subjects (Reading Hour · English, Reading Hour · Urdu,
 * Numeracy) for Grades 1-5 while the FLN picker switch is on. Before this a teacher could attach an FLN plan only from
 * Recent, so only after she had opened one. A class picked this way carries `featureKey: 'fln:<subject>'`, and From the
 * library opens that subject's FLN lesson list in choose mode (`pick=dc`).
 */
import type { SubjectsByGrade } from '../ui/catalogue';
import { flnStrings, type FlnSubjectKey } from '../../fln/strings';
import { FLN_SUBJECTS, isFlnSubject, listUrl } from '../../fln/listShared';
import { DC_PICK } from './libraryPick';

/** The grades the FLN plans serve. */
export const FLN_GRADES = [1, 2, 3, 4, 5] as const;

const NAMES = { en: flnStrings('en').subject, ur: flnStrings('ur').subject };

/** A catalogue's subjects per grade with the FLN subjects added for Grades 1-5, after the books, in the page's language. */
export function withFlnSubjects(byGrade: SubjectsByGrade | null | undefined, lang: string): SubjectsByGrade {
  const names = lang === 'ur' ? NAMES.ur : NAMES.en;
  const out: Record<number, readonly string[]> = { ...(byGrade ?? {}) };
  for (const g of FLN_GRADES) {
    const have = out[g] ?? [];
    out[g] = [...have, ...FLN_SUBJECTS.filter((k) => !have.some((n) => flnKeyForName(n) === k)).map((k) => names[k])];
  }
  return out;
}

/** Which FLN subject a name is, in either language, or null. */
export function flnKeyForName(name: string | null | undefined): FlnSubjectKey | null {
  if (!name) return null;
  return FLN_SUBJECTS.find((k) => NAMES.en[k] === name || NAMES.ur[k] === name) ?? null;
}

/** The FLN subject of a class picked as one (`featureKey: 'fln:<subject>'`), or null. */
export function flnKeyOf(cls: { featureKey?: string | null } | null | undefined): FlnSubjectKey | null {
  const k = cls?.featureKey;
  if (typeof k !== 'string' || !k.startsWith('fln:')) return null;
  const s = k.slice(4);
  return isFlnSubject(s) ? s : null;
}

/**
 * The FLN subject of her class: its featureKey, else (switch on, Grades 1-5) its name. A class that comes from a link
 * (`?grade=2&subjectName=Numeracy`) carries only the name.
 */
export function flnClassKey(cls: { grade: number; subject: string; featureKey?: string | null } | null | undefined, on: boolean): FlnSubjectKey | null {
  if (!cls) return null;
  return flnKeyOf(cls) ?? (on && (FLN_GRADES as readonly number[]).includes(cls.grade) ? flnKeyForName(cls.subject) : null);
}

/** From the library for an FLN class: the subject's lesson list for her grade, choosing a plan for Digital Coaching. */
export const flnLibraryHref = (key: FlnSubjectKey, grade: number) => `${listUrl(key, grade)}&pick=${DC_PICK}`;
