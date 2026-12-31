import type { Bilingual } from './i18n';
import { COPY_ENTRY as FRAME_ENTRY } from './copy';
// bd-4404s7.2 — the coach Home and More/Profile words (coach/<area>/copy.ts), registered by name: a coach area joins the
// Urdu completeness checks when its owner adds the line here (a glob would put every coach area under the gate at once).
import { COPY_ENTRY as COACH_HOME_ENTRY } from '../coach/home/copy';
import { COPY_ENTRY as COACH_PROFILE_ENTRY } from '../coach/profile/copy';
// bd-x1tl95 — Send feedback (coach/feedback/copy.ts).
import { COPY_ENTRY as COACH_FEEDBACK_ENTRY } from '../coach/feedback/copy';
import { COPY_ENTRY as COACH_LIBRARY_ENTRY } from '../coach/training/copy';
// Coach Training, the coaching modules (coach/coachTraining/copy.ts).
import { COPY_ENTRY as COACH_TRAINING_ENTRY } from '../coach/coachTraining/copy';
// The coach's School card screens (coach/card/copy.ts).
import { COPY_ENTRY as COACH_SCHOOL_CARD_ENTRY } from '../coach/card/copy';
// Coach reports in the app: her debrief report page and its Home card (coach/report/copy.ts).
import { COPY_ENTRY as COACH_REPORT_ENTRY } from '../coach/report/copy';
// bd-17v39c.4.14 — Where to coach and Who to coach first (coach/card/whereCopy.ts).
import { WHERE_COPY_ENTRY as COACH_WHERE_ENTRY } from '../coach/card/whereCopy';
// Queue #490 — the TDE's recommended visits (coach/visits/copy.ts).
import { COPY_ENTRY as COACH_VISITS_ENTRY } from '../coach/visits/copy';
// bd-fmf24g.64 — the four auth pages (login, forgot password, enter code, setup): signed-out, so outside teacher/.
import { COPY_ENTRY as AUTH_ENTRY } from '../auth/copy';
// User management, the Admin role's screens (admin/copy.ts).
import { COPY_ENTRY as USER_ADMIN_ENTRY } from '../admin/copy';
// bd-lbqlym.3 — the training video's quality picker (components/trainingVideoCopy.ts), shared by the four training pages.
import { COPY_ENTRY as TRAINING_VIDEO_ENTRY } from '../components/trainingVideoCopy';
// Queue #203 — a training part's no-sound flashcard deck (components/trainingFlashcardsCopy.ts), both part views.
import { COPY_ENTRY as TRAINING_FLASHCARDS_ENTRY } from '../components/trainingFlashcardsCopy';

/**
 * bd-fmf24g.13 — every teacher v2 copy module that is bilingual, with the screen it serves and the keys that
 * are rightly the same in both languages. copyRegistry.test.ts holds each one to: no empty or still-English
 * Urdu, every Urdu value a label. The same list writes the Urdu review file (urdu-review.export.test.ts).
 *
 * A FEATURE REGISTERS ITSELF — nothing shared to edit: its `teacher/<folder>/copy.ts` exports
 *
 *   export const COPY_ENTRY: CopyEntry = { screen: 'Lesson Plans', module: LESSONS, same: [...] };
 *
 * and it is found here at build time (import.meta.glob), as routes are (teacher/routes.tsx).
 */
export type CopyEntry = {
  screen: string;
  module: Bilingual<unknown>;
  /** Paths rightly the same in both languages (a brand, "—", a separator-only function). */
  same?: readonly string[];
  /** Paths allowed past the 4-word label rule (words that mirror another surface word for word). */
  longOk?: readonly string[];
};

const found = import.meta.glob<{ COPY_ENTRY?: CopyEntry; COPY_ENTRIES?: readonly CopyEntry[] }>('./*/copy.ts', { eager: true });

/** A folder registers one module (COPY_ENTRY) or several (COPY_ENTRIES). */
export const COPY_MODULES: readonly CopyEntry[] = [
  FRAME_ENTRY,
  COACH_HOME_ENTRY,
  COACH_PROFILE_ENTRY,
  COACH_FEEDBACK_ENTRY,
  COACH_LIBRARY_ENTRY,
  COACH_TRAINING_ENTRY,
  COACH_SCHOOL_CARD_ENTRY,
  COACH_REPORT_ENTRY,
  COACH_WHERE_ENTRY,
  COACH_VISITS_ENTRY,
  AUTH_ENTRY,
  USER_ADMIN_ENTRY,
  TRAINING_VIDEO_ENTRY,
  TRAINING_FLASHCARDS_ENTRY,
  ...Object.keys(found).sort().flatMap((k) => [found[k].COPY_ENTRY, ...(found[k].COPY_ENTRIES ?? [])])
    .filter((e): e is CopyEntry => !!e),
];
