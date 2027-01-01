import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { fireEvent, screen, within } from "@testing-library/react";
import { loadApp, net, renderApp, resetAll } from "./harness.testdata";
import { EMIS, schoolCard } from "./fixtures.testdata";
import type { SchoolCardData } from "./types";

vi.mock("axios", async () => (await import("./harness.testdata")).axiosMock());
vi.setConfig({ testTimeout: 20_000 });

/**
 * bd-e6gbqj (queue #383) — principals who teach. In a region the server switches on (coach_card_principals_teach_regions,
 * Gilgit-Baltistan) a principal is a row of the teacher table like any teacher, tagged "Principal", and the overview says
 * how many of its teachers they are ("incl. 2 principals"). With the switch off the server sends neither field, and the
 * card is exactly as it was (option A, bd-17v39c.4.15).
 */
const CARD = `/portal/coach/school/${EMIS}`;
const HEAD = { teacherExtId: "900000000777", name: "Tariq Sample" };

function on(card: SchoolCardData) {
  net.answers.set("/config", { success: true, features: { coachV2: true, schoolCard: true } });
  net.answers.set("/coach/people", { success: true, schools: [], teachers: [] });
  net.answers.set(`/coach/school/${EMIS}/card`, card);
}

/** The fixture school with its first n principals made rows of the table (isPrincipal) and counted in principalsInStaff. */
function teaching(n: number): SchoolCardData {
  const c = schoolCard();
  const teachers = c.teachers.map((t, i) => (i < n ? { ...t, isPrincipal: true } : t));
  return { ...c, teachers, school: { ...c.school, principals: [HEAD], ...(n > 0 ? { principalsInStaff: n } : {}) } };
}

beforeAll(async () => { await loadApp(); }, 120_000);
beforeEach(async () => { await resetAll(); });

describe("principals who teach (GB)", () => {
  it("a principal row carries a Principal tag; teachers' rows do not", async () => {
    on(teaching(1));
    await renderApp(CARD);
    const table = await screen.findByTestId("teacher-table");
    const rows = within(table).getAllByTestId(/^table-row/);
    const tagged = rows.filter((r) => within(r).queryByTestId("row-principal-tag"));
    expect(tagged).toHaveLength(1);
    expect(within(tagged[0]).getByTestId("row-principal-tag")).toHaveTextContent("Principal");
    expect(tagged[0]).toHaveAccessibleName(/Principal/);
  });

  it("the overview says how many of its teachers are principals", async () => {
    on(teaching(2));
    await renderApp(CARD);
    const ov = await screen.findByTestId("overview");
    expect(within(ov).getByTestId("incl-principals")).toHaveTextContent("incl. 2 principals");
  });

  it("one principal is singular", async () => {
    on(teaching(1));
    await renderApp(CARD);
    expect(await screen.findByTestId("incl-principals")).toHaveTextContent("incl. 1 principal");
  });

  it("Urdu: ہیڈ ٹیچر, on the line and the tag", async () => {
    on(teaching(2));
    await renderApp(CARD, "ur");
    expect(await screen.findByTestId("incl-principals")).toHaveTextContent("ہیڈ ٹیچر");
    expect(screen.getAllByTestId("row-principal-tag")[0]).toHaveTextContent("ہیڈ ٹیچر");
  });

  it("switch off (no principalsInStaff, no isPrincipal rows): no line, no tag", async () => {
    on(teaching(0));
    await renderApp(CARD);
    await screen.findByTestId("teacher-table");
    expect(screen.queryByTestId("incl-principals")).toBeNull();
    expect(screen.queryByTestId("row-principal-tag")).toBeNull();
  });
});

// principals_visible_regions: the observations principals MADE at this school, apart from the coach observations.
describe("observations by principals", () => {
  const row = (n: number, done: boolean) => ({ id: `obs-${n}`, date: "2026-10-27", by: "Tariq Sample", of: `Teacher ${n}`, done });
  const withObs = (rows: ReturnType<typeof row>[]): SchoolCardData => {
    const done = rows.filter((r) => r.done).length;
    return { ...schoolCard(), principalObservations: { done, open: rows.length - done, rows } };
  };

  it("says who observed whom; a finished one opens its report, an unfinished one says so and opens nothing", async () => {
    on(withObs([row(1, true), row(2, false)]));
    await renderApp(CARD);
    const s = await screen.findByTestId("principal-observations");
    expect(s).toHaveTextContent("1 finished · 1 not finished");
    const link = within(s).getByRole("link", { name: /Teacher 1/ });
    expect(link).toHaveAttribute("href", expect.stringContaining("/portal/coach/session/obs-1"));
    expect(link).toHaveTextContent("by Tariq Sample");
    expect(within(s).getByText("Teacher 2")).toBeInTheDocument();
    expect(within(s).queryByRole("link", { name: /Teacher 2/ })).toBeNull();
    expect(within(s).getAllByText("Not finished")).toHaveLength(1);
  });

  it("the first five, then all of them", async () => {
    on(withObs([1, 2, 3, 4, 5, 6, 7].map((n) => row(n, true))));
    await renderApp(CARD);
    const s = await screen.findByTestId("principal-observations");
    expect(within(s).getAllByRole("link")).toHaveLength(5);
    fireEvent.click(within(s).getByRole("button", { name: /show more/i }));
    expect(within(s).getAllByRole("link")).toHaveLength(7);
  });

  it("none in the period: one plain line", async () => {
    on(withObs([]));
    await renderApp(CARD);
    expect(await screen.findByTestId("no-principal-obs")).toHaveTextContent("No observations by principals this week");
  });

  it("Urdu", async () => {
    on(withObs([row(1, true)]));
    await renderApp(CARD, "ur");
    expect(await screen.findByTestId("principal-observations")).toHaveTextContent("مکمل");
    expect(screen.getByText("ہیڈ ٹیچر کے مشاہدات")).toBeInTheDocument();
  });

  it("switch off (no field): no section at all", async () => {
    on(teaching(0));
    await renderApp(CARD);
    await screen.findByTestId("teacher-table");
    expect(screen.queryByTestId("principal-observations")).toBeNull();
    expect(screen.queryByTestId("no-principal-obs")).toBeNull();
    expect(screen.queryByText("Observations by principals")).toBeNull();
  });
});
