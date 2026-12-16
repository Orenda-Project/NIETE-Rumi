import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

/**
 * Queue #490 (TDE v2 part 2) — the visits the TDE recommended, in the coach and principal apps.
 *   - DARK BY DEFAULT: { on: false }, a failed read, or an API without the route show exactly what the screens showed before (no section,
 *     no chip, the same order, the same array);
 *   - on: Home's Needs you lists the visits (reason, due date), opening that teacher's booking; New visit's teacher step lists the
 *     recommended teachers first, each with its reason.
 */
vi.mock("../../components/PortalLayout", () => ({ default: ({ children }: any) => <div>{children}</div> }));
vi.mock("../CoachGate", () => ({ default: ({ children }: any) => <>{children}</> }));
vi.mock("../../hooks/useAuth", () => ({ useAuth: () => ({ user: { firstName: "Hataf", role: "coach", phoneNumber: "923001234567" }, loading: false }) }));
vi.mock("../../services/api", () => ({
  coach: { getPeople: vi.fn(), getSchedule: vi.fn(), editSchedule: vi.fn(), getVisitRecs: vi.fn() },
  leader: { createSchedule: vi.fn() },
}));
import { coach } from "../../services/api";
import CoachNewVisit from "../pages/CoachNewVisit";
import { VisitRecsCard } from "./VisitRecsCard";
import { coachBookingPath } from "./paths";
import { inVisitOrder, readVisitRecs, recOf, resetVisitRecsCache } from "./useVisitRecs";

const C = coach as any;

const PEOPLE = {
  success: true,
  schools: [{ schoolExtId: "niete:494", emis: "494", name: "IMCB G-9/4", teachers: 3, visits: 1, daysSinceVisit: 41, avgHitl: 58 }],
  teachers: [
    { teacherExtId: "923001110005", name: "Sadia Noor", phone: "923001110005", schoolExtId: "niete:494", emis: "494", schoolName: "IMCB G-9/4", hitl: 1, dc: 0, avgHitl: 49, daysSinceVisit: 41, daysSinceTraining: 64 },
    { teacherExtId: "923001110006", name: "Hina Tariq", phone: "923001110006", schoolExtId: "niete:494", emis: "494", schoolName: "IMCB G-9/4", hitl: 2, dc: 4, avgHitl: 66, daysSinceVisit: 20, daysSinceTraining: 15 },
    { teacherExtId: "923001110007", name: "Zara Khan", phone: "923001110007", schoolExtId: "niete:494", emis: "494", schoolName: "IMCB G-9/4", hitl: 0, dc: 1, avgHitl: null, daysSinceVisit: null, daysSinceTraining: null },
  ],
};
const REC = (over: Record<string, unknown> = {}) => ({
  id: "v1", teacherExtId: "923001110006", name: "Hina Tariq", schoolName: "IMCB G-9/4", schoolExtId: "niete:494",
  reason: "escalate_coach", reasons: ["escalate_coach"], dueOn: "2026-12-20", openedOn: "2026-12-16", overdue: false, ...over,
});
const ON = (rows: unknown[], order: string[]) => ({ success: true, on: true, rows, order, mode: "any_hitl" });
const names = () => Array.from(document.querySelectorAll("[data-history-row]")).map((el) => el.querySelector("[class*=line-clamp]")?.textContent);

beforeEach(() => {
  vi.clearAllMocks();
  resetVisitRecsCache();
  C.getPeople.mockResolvedValue(PEOPLE);
  C.getSchedule.mockResolvedValue({ success: true, from: "x", to: "y", overdue: [], visits: [] });
});

describe("the shared read", () => {
  it("{ on: false } is null: nothing for the screens to render", async () => {
    C.getVisitRecs.mockResolvedValue({ success: true, on: false });
    expect(await readVisitRecs()).toBeNull();
  });

  it("a failed read and an API without the route are null too", async () => {
    C.getVisitRecs.mockRejectedValue(new Error("500"));
    expect(await readVisitRecs()).toBeNull();
    resetVisitRecsCache();
    C.getVisitRecs.mockImplementation(undefined);
    delete C.getVisitRecs;
    expect(await readVisitRecs()).toBeNull();
    C.getVisitRecs = vi.fn();
  });

  it("on: the rows and the order", async () => {
    C.getVisitRecs.mockResolvedValue(ON([REC()], ["923001110006"]));
    const r = await readVisitRecs();
    expect(r?.rows).toHaveLength(1);
    expect(recOf(r, "923001110006")?.reason).toBe("escalate_coach");
    expect(recOf(r, "nobody")).toBeNull();
  });

  it("the order: off keeps the very same array; on puts the named first, the rest after in the order given", async () => {
    const list = [{ k: "a" }, { k: "b" }, { k: "c" }];
    expect(inVisitOrder(list, null, (t) => t.k)).toBe(list);
    C.getVisitRecs.mockResolvedValue(ON([], ["c", "a"]));
    const recs = await readVisitRecs();
    expect(inVisitOrder(list, recs, (t) => t.k).map((t) => t.k)).toEqual(["c", "a", "b"]);
  });
});

describe("Home's Needs you: the visits recommended", () => {
  const home = () => render(<MemoryRouter><VisitRecsCard linkFor={coachBookingPath} /></MemoryRouter>);

  it("off: nothing at all", async () => {
    C.getVisitRecs.mockResolvedValue({ success: true, on: false });
    const { container } = home();
    await waitFor(() => expect(C.getVisitRecs).toHaveBeenCalled());
    expect(container.innerHTML).toBe("");
  });

  it("on with nothing recommended: nothing at all", async () => {
    C.getVisitRecs.mockResolvedValue(ON([], []));
    const { container } = home();
    await waitFor(() => expect(C.getVisitRecs).toHaveBeenCalled());
    expect(container.innerHTML).toBe("");
  });

  it("on: one row per visit with the teacher, the reason, the school and the due day, opening that teacher's booking", async () => {
    C.getVisitRecs.mockResolvedValue(ON([REC(), REC({ id: "v2", teacherExtId: "923001110005", name: "Sadia Noor", reason: "no_hitl", dueOn: "2026-12-23" })], []));
    home();
    const card = await screen.findByTestId("home-visit-recs");
    expect(within(card).getByText("Visits recommended")).toBeInTheDocument();
    const rows = within(card).getAllByTestId("visit-rec");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("Hina Tariq");
    expect(rows[0]).toHaveTextContent("Needs coach help");
    expect(rows[0]).toHaveTextContent("IMCB G-9/4");
    expect(rows[0]).toHaveTextContent("Due");
    expect(rows[0]).toHaveTextContent("20");
    expect(rows[1]).toHaveTextContent("Not visited lately");
    expect(rows[0].querySelector("a")).toHaveAttribute("href", "/portal/coach/new-visit?school=niete%3A494&teacher=923001110006");
  });

  it("overdue: the chip says Overdue", async () => {
    C.getVisitRecs.mockResolvedValue(ON([REC({ overdue: true })], []));
    home();
    expect(await screen.findByTestId("visit-rec")).toHaveTextContent("Overdue");
  });
});

describe("New visit, the teacher step", () => {
  const open = () => render(
    <MemoryRouter initialEntries={["/portal/coach/new-visit?school=niete%3A494"]}>
      <Routes><Route path="/portal/coach/new-visit" element={<CoachNewVisit />} /></Routes>
    </MemoryRouter>,
  );

  it("off (the default): the same order as before (never visited, then the longest since a visit), and no chip", async () => {
    C.getVisitRecs.mockResolvedValue({ success: true, on: false });
    open();
    await screen.findByText("Sadia Noor");
    expect(names()).toEqual(["Zara Khan", "Sadia Noor", "Hina Tariq"]);
    expect(screen.queryByTestId("rec-chip")).toBeNull();
  });

  it("the route missing (an older server): the same order as before", async () => {
    C.getVisitRecs.mockRejectedValue(new Error("404"));
    open();
    await screen.findByText("Sadia Noor");
    expect(names()).toEqual(["Zara Khan", "Sadia Noor", "Hina Tariq"]);
  });

  it("on: the recommended teacher first, with her reason; the rest in the server's order", async () => {
    C.getVisitRecs.mockResolvedValue(ON([REC()], ["923001110006", "923001110007", "923001110005"]));
    open();
    await screen.findByText("Sadia Noor");
    await waitFor(() => expect(names()[0]).toBe("Hina Tariq"));
    expect(names()).toEqual(["Hina Tariq", "Zara Khan", "Sadia Noor"]);
    const chips = screen.getAllByTestId("rec-chip");
    expect(chips).toHaveLength(1);
    expect(chips[0]).toHaveTextContent("Needs coach help");
  });
});
