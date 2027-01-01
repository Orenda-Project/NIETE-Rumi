import type { ChipData } from "../../teacher/ui";

/**
 * bd-4404s7.6 — a school's last visit as a status tone (COACH.md §0b, "Pick a school"): amber (waiting) for none
 * or more than 30 days, grey (info) for 8 to 30 days, green (done) within a week. Status tones only: never a
 * feature or grade colour.
 */
export type VisitTone = "waiting" | "info" | "done";

export function visitTone(days: number | null | undefined): VisitTone {
  if (days == null || days > 30) return "waiting";
  if (days >= 8) return "info";
  return "done";
}

export function visitChip(days: number | null | undefined, words: { noVisitsYet: string; today: string; daysAgo: (n: number) => string }): ChipData {
  const text = days == null ? words.noVisitsYet : days <= 0 ? words.today : words.daysAgo(days);
  return { text, tone: visitTone(days) };
}

/**
 * A teacher's two visits in words, where principals are shown apart and a principal has visited: the coaches' ("Coach visit
 * 2d", or "No coach visits yet") and the principal's. Null for every other teacher, who keeps the one "Last visit".
 */
export function visitWords(
  t: { daysSinceVisit: number | null; daysSincePrincipalVisit?: number | null },
  words: { noCoachVisitsYet: string; coachVisitDays: (d: number) => string; principalVisitDays: (d: number) => string },
): { coach: string; principal: string } | null {
  if (t.daysSincePrincipalVisit == null) return null;
  return {
    coach: t.daysSinceVisit == null ? words.noCoachVisitsYet : words.coachVisitDays(t.daysSinceVisit),
    principal: words.principalVisitDays(t.daysSincePrincipalVisit),
  };
}
