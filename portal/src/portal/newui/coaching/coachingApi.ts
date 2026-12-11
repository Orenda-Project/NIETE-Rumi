import api from '../../services/api';
import type { LibraryPick } from '../../lib/coachingSend';
import type { LessonPlanUsed } from '../home/progressApi';
import { PICKER_WORDS_EN, type PickerWords } from './pickerWords';
import { readConfigShared } from '../../lib/useNewUi';
import { sameSubjectName } from '../../lib/classKey';
import { subjectIcon } from '../../teacher/ui/subjects';

/**
 * bd-5rz1v.26 — Check and send's "Recent lesson plans": GET /api/portal/lesson-plans/recent
 * (bd-5rz1v.15), her plans most recently used first, opened in the portal or received on WhatsApp,
 * across both grade bands. Each carries `open` — exactly what Coaching's lesson-plan pick takes.
 *
 * A shortcut, not a requirement: a failure is an empty list, and plans the catalogue no longer
 * has (`found: false`) are left out. A Reading Hour / Numeracy (FLN) plan is kept only while the FLN
 * picker switch is on (the server checks it again when the recording starts); off or unread, it is left out.
 */
export async function getRecentPlans(limit = 3): Promise<LessonPlanUsed[]> {
  try {
    const [{ data }, flnOn] = await Promise.all([
      api.get('/lesson-plans/recent', { params: { limit } }),
      readConfigShared().then((c) => c?.features?.lpFlnPicker === true, () => false),
    ]);
    const plans: LessonPlanUsed[] = Array.isArray(data?.plans) ? data.plans : [];
    return plans.filter((p) => p && p.found === true && p.open && (p.open.lane !== 'fln' || flnOn));
  } catch {
    return [];
  }
}

/** What the bot links the lesson to: a grades 1-5 lesson, an FLN plan, or a grades 6-12 segment in its language. */
export function pickOf(plan: LessonPlanUsed): LibraryPick {
  if (plan.open.lane === 'k5') return { lessonId: plan.open.lessonId };
  if (plan.open.lane === 'fln') return { flnId: plan.open.planId };
  return { segmentId: plan.open.segmentId, lang: plan.open.lang === 'ur' ? 'ur' : 'en' };
}

/** The FLN subjects a class can use, by its subject's icon: Numeracy is Math, Reading Hour is English or Urdu. */
const FLN_FAMILIES = new Set(['calc', 'en', 'ur']);
const FLN_KEY_FAMILY: Record<string, string> = { num: 'calc', 'rh-en': 'en', 'rh-ur': 'ur' };

/**
 * Her recent plans for one class, at most three. A class plan matches grade and subject; an FLN plan has no grade
 * (it is level-banded and opened by teachers of any grade), so it matches by subject alone.
 * An FLN class (`flnKey`, picked as Reading Hour or Numeracy) gets only that subject's FLN plans.
 * bd-1p5nkt: names compared in any script; an Urdu class no longer matches every Urdu-named plan.
 */
export function plansForClass(
  plans: LessonPlanUsed[], grade: number | null, subject: string, flnKey?: string | null,
): LessonPlanUsed[] {
  if (flnKey) {
    // A class picked as an FLN subject (its Urdu name may not say which): only that subject's FLN plans.
    const fam = FLN_KEY_FAMILY[flnKey];
    return plans.filter((p) => p.open.lane === 'fln' && subjectIcon(p.subject) === fam).slice(0, 3);
  }
  const family = subjectIcon(subject);
  return plans.filter((p) => (p.open.lane === 'fln'
    ? FLN_FAMILIES.has(family) && subjectIcon(p.subject) === family
    : p.grade === grade && sameSubjectName(p.subject, subject))).slice(0, 3);
}

/** A recent plan's chips: "Grade 4", "Science", "Day 3" (the grade in `words`' language; English by default). */
export function planChips(p: LessonPlanUsed, words: Pick<PickerWords, 'grade'> = PICKER_WORDS_EN): string[] {
  return [
    p.grade != null ? words.grade(p.grade) : null,
    p.subject,
    p.dayLabel,
  ].filter((x): x is string => !!x);
}
