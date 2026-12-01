/**
 * bd-0kkp3i (queue #338, operator 1 Dec) — Grade 11-12 subjects we coach and observe but hold NO book for.
 *
 * Education and Tarjuma-tul-Quran are FBISE HSSC (Grades XI-XII) subjects (Inclusive Scheme of Studies 2024: elective
 * "Education"; compulsory "Translation of Holy Quran", which FBISE's own notices call Tarjuma-tul-Quran). They are NAMED in
 * the two pickers that record a lesson's subject — Digital Coaching's (the teacher's class) and Check and send's (the
 * coach's) — and nowhere else: no lesson plan, library shelf or paper stands behind them, so a pick finds no book.
 * Mirror of the bot's bot/shared/config/no-book-subjects.js (the portal is its own bundle); the Urdu names are drafts.
 */
import type { SubjectsByGrade } from "../teacher/ui/catalogue";

export type NoBookSubject = { key: string; grades: readonly number[]; en: string; ur: string };

export const NO_BOOK_SUBJECTS: readonly NoBookSubject[] = [
  { key: "education", grades: [11, 12], en: "Education", ur: "تعلیم" },
  { key: "tarjuma_tul_quran", grades: [11, 12], en: "Tarjuma-tul-Quran", ur: "ترجمۃ القرآن" },
];

const clean = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

/** The subject's name in the page's language ('ur' → Urdu, anything else English). */
export const noBookName = (s: NoBookSubject, lang: string) => (lang === "ur" ? s.ur : s.en);

/** Which no-book subject a name is (either language, FBISE's other spelling too), or null. */
export function noBookKeyOf(name: string | null | undefined): string | null {
  const n = clean(String(name ?? ""));
  if (!n) return null;
  const hit = NO_BOOK_SUBJECTS.find((s) => clean(s.en) === n || clean(s.ur) === n);
  if (hit) return hit.key;
  if (/^tarjuma[ _-]?(tul|ul)?[ _-]?quran$|^translation of (the )?holy quran$|^ترجمہ قرآن$/.test(n)) return "tarjuma_tul_quran";
  return null;
}

/**
 * A catalogue's subjects per grade with the no-book subjects added for the grades that have them (after the books, in
 * the page's language; one already named by the catalogue is not added twice).
 */
export function withNoBookSubjects(byGrade: SubjectsByGrade | null | undefined, lang: string): SubjectsByGrade {
  const out: Record<number, readonly string[]> = { ...(byGrade ?? {}) };
  for (const s of NO_BOOK_SUBJECTS) {
    for (const g of s.grades) {
      const have = out[g] ?? [];
      if (have.some((n) => noBookKeyOf(n) === s.key)) continue;
      out[g] = [...have, noBookName(s, lang)];
    }
  }
  return out;
}
