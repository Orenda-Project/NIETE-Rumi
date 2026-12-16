import type { VisitRec } from "../types";

/** A recommended visit opens that teacher's booking: the coach's New visit at the teacher step of her school. */
export const coachBookingPath = (r: Pick<VisitRec, "teacherExtId" | "schoolExtId">): string =>
  `/portal/coach/new-visit?school=${encodeURIComponent(r.schoolExtId || "")}&teacher=${encodeURIComponent(r.teacherExtId)}`;
