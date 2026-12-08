import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { screen, within } from "@testing-library/react";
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
