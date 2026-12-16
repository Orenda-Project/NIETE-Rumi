/**
 * Queue #490 (TDE v2 part 2) — every word of the TDE's recommended visits, for the coach and the principal, in English and Urdu.
 * Read with `useCopy(VISITS)`. Labels, never sentences (the registry's rule). The Urdu is MACHINE-DRAFTED and awaits a native check.
 * Reasons are what the nightly tick records (visit-need.js): escalate_coach, severe_slip, inactive, new_focus, no_hitl, low_confidence.
 * Data (names, schools) comes from the API as it is; the day is written with the Schedule area's own month words.
 */
import { bilingual, type Bilingual } from '../../teacher/i18n';
import type { VisitReason } from '../types';

export const VISITS_COPY = {
  heading: 'Visits recommended',
  recommended: 'Recommended',
  overdue: 'Overdue',
  due: (day: string) => `Due ${day}`,
  book: 'Book this visit',
  reasons: {
    escalate_coach: 'Needs coach help',
    severe_slip: 'Big drop lately',
    inactive: 'No AI coaching lately',
    new_focus: 'New focus starting',
    no_hitl: 'Not visited lately',
    low_confidence: 'Needs a closer look',
  } satisfies Record<VisitReason, string>,
};

// NATIVE-CHECK (queue #490, machine-drafted)
const VISITS_COPY_UR = {
  heading: 'تجویز کردہ دورے',
  recommended: 'تجویز کردہ',
  overdue: 'مقررہ دن گزر گیا',
  due: (day: string) => `مقررہ دن ${day}`,
  book: 'یہ دورہ بک کریں',
  reasons: {
    escalate_coach: 'کوچ کی مدد درکار',
    severe_slip: 'حالیہ نمایاں کمی',
    inactive: 'کوچنگ نہیں ہوئی',
    new_focus: 'نیا فوکس شروع',
    no_hitl: 'عرصے سے دورہ نہیں',
    low_confidence: 'قریب سے دیکھنا ہوگا',
  },
};

export const VISITS = bilingual(VISITS_COPY, VISITS_COPY_UR);

export const COPY_ENTRY = { screen: 'Coach · Recommended visits', module: VISITS as Bilingual<unknown>, same: [] as readonly string[] } as const;
