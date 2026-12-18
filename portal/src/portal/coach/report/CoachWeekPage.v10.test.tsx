import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("../../components/PortalLayout", () => ({ default: ({ children }: { children: unknown }) => <div>{children as never}</div> }));
vi.mock("../CoachGate", () => ({ default: ({ children }: { children: unknown }) => <>{children as never}</> }));
vi.mock("../../hooks/useAuth", () => ({ useAuth: () => ({ user: { firstName: "Test", role: "coach" }, loading: false }) }));
vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => false } }));
vi.mock("./api", async (orig) => ({ ...(await orig<typeof import("./api")>()), getCoachWeek: vi.fn(), markWeek: vi.fn(), markSeen: vi.fn(), getReadyReports: vi.fn() }));
vi.mock("../../services/api", async (orig) => {
  const real = await orig<typeof import("../../services/api")>();
  return { ...real, portal: { ...real.portal, getConfig: vi.fn() }, language: { get: async () => ({ language: "en", locked: false }), set: async () => ({}) } };
});

import { WeekBody } from "./CoachWeekPage";
import { WeekBodyV7 } from "./WeekV7";
import { COACH_REPORT } from "./copy";
import type { CoachWeek } from "./api";

/**
 * Queue #498: the weekly report on version-10 debriefs. The table has all ten (the New ones tagged), the full-week button
 * says all 10, no Coach Training module (the mapping is not decided), one grey line when older debriefs of the week are
 * on the old 8; a week of older debriefs only is today's, with no line.
 */
const both = (en: string, ur: string) => ({ en, ur });
const row = (key: string, en: string, ur: string, week: [number, number], extra: Record<string, unknown> = {}) => ({
  key, name: both(en, ur), week: { done: week[0], of: week[1] }, last: null, ...extra,
});
const WEEK: CoachWeek = {
  version: 10, olderVersionCount: 2,
  monday: "2026-12-14", friday: "2026-12-18", target: 12, complete: 5, debriefs: 5, small: false, respectAll: true, training: null,
  focus: {
    key: "teacher_own_step", name: both("Teacher’s own step", "استاد کا اپنا اگلا قدم"), why: both("Own words stick.", "اپنے الفاظ"),
    week: { done: 1, of: 5 }, last: null,
    days: [{ date: "2026-12-14", items: [false] }, { date: "2026-12-15", items: [] }, { date: "2026-12-16", items: [] }, { date: "2026-12-17", items: [] }, { date: "2026-12-18", items: [] }],
    last10: { done: 1, of: 5 }, doneAt: 6, reached: false, next: null, nextName: null, steps: null,
  },
  strengths: [], keepInMind: [], lessonPlan: null,
  table: [
    row("teacher_own_reflection", "Teacher’s reflection", "استاد کا اپنا جائزہ", [3, 5], { isNew: true, group: "connect" }),
    row("specific_praise", "Specific praise", "مخصوص تعریف", [5, 5], { isNew: false, group: "strength" }),
    row("teacher_own_step", "Teacher’s own step", "استاد کا اپنا اگلا قدم", [1, 5], { isNew: false, group: "next_step" }),
  ],
};

const wrap = (ui: JSX.Element) => render(<MemoryRouter>{ui}</MemoryRouter>);

describe.each([
  ["the v6 week", (w: CoachWeek, lang: "en" | "ur" = "en") => <WeekBody w={w} C={COACH_REPORT[lang]} lang={lang} />],
  ["the v7 week", (w: CoachWeek, lang: "en" | "ur" = "en") => <WeekBodyV7 w={w} C={COACH_REPORT[lang]} lang={lang} />],
])("%s on version-10 debriefs", (_name, draw) => {
  it("says how many debriefs of the week are on the old 8, once, in grey", () => {
    wrap(draw(WEEK));
    expect(screen.getByTestId("week-older-version").textContent).toContain("2 debriefs from before the switch are on the old 8 behaviours.");
    wrap(draw({ ...WEEK, olderVersionCount: 0 }));
    expect(screen.getAllByTestId("week-older-version")).toHaveLength(1); // the second render added none
  });

  it("the full week lists the ten, the New ones tagged, and no module link", () => {
    wrap(draw(WEEK));
    const table = screen.getByTestId("week-table");
    expect(table.textContent).toContain(COACH_REPORT.en.v10WeekAll);
    fireEvent.click(within(table).getByRole("button"));
    const rows = within(table).getAllByRole("row");
    const reflection = rows.find((r) => r.textContent?.includes("Teacher’s reflection"))!;
    expect(reflection.textContent).toContain(COACH_REPORT.en.v10New);
    expect(reflection.textContent).toContain("3/5");
    expect(rows.find((r) => r.textContent?.includes("Specific praise"))!.textContent).not.toContain(COACH_REPORT.en.v10New);
    expect(screen.queryByTestId("week-open-module")).toBeNull();
  });

  it("a week of older debriefs only is today's: no line, today's button", () => {
    wrap(draw({ ...WEEK, version: 8, olderVersionCount: 0 }));
    expect(screen.queryByTestId("week-older-version")).toBeNull();
    expect(screen.getByTestId("week-table").textContent).toContain(COACH_REPORT.en.fullWeek);
  });

  it("Urdu: the grey line and the New tag are in Urdu", () => {
    wrap(draw(WEEK, "ur"));
    expect(screen.getByTestId("week-older-version").textContent).toContain("پرانے آٹھ رویوں");
  });
});
