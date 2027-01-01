import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { fixtureCoaching, fixtureObservations, fixtureResponse, REGION_ORDER } from "./fixtures";
import type { ObservationsAnalyticsResponse, ObservationsCounts, SchoolsAnalyticsResponse } from "../types/portal";

/**
 * The five-teacher rule on FDE's page. The server leaves out an average that too few different teachers stand behind
 * (its answer then carries `minTeachers`) and still says how many observations were scored. The page shows — there,
 * never a 0, and one line saying why in each part that has such a —. A — where nothing was scored gets no such line,
 * and an answer without `minTeachers` (the switch off, another organization's view, an older server) reads as before.
 */
const h = vi.hoisted(() => ({
  getSchools: vi.fn(),
  getCoaching: vi.fn(),
  getLpEngagement: vi.fn(),
  getObservations: vi.fn(),
  getScope: vi.fn(),
}));

vi.mock("../hooks/useAuth", () => ({
  useAuth: () => ({
    user: { firstName: "FDE Islamabad", role: "unregistered", analyticsOnly: true },
    loading: false,
    logout: vi.fn(),
  }),
}));
vi.mock("../services/api", async (orig) => ({
  ...(await orig<typeof import("../services/api")>()),
  analytics: { getSchools: h.getSchools, getCoaching: h.getCoaching, getLpEngagement: h.getLpEngagement, getScope: h.getScope },
  observationsAnalytics: { get: h.getObservations },
}));

import SchoolsAnalytics from "./SchoolsAnalytics";

type Params = { from?: string | null; to?: string | null; region?: string | null };
type Score = "avgFico" | "avgHitl";
type SectionScore = "sectionB" | "sectionC" | "sectionD";
const ALL: SectionScore[] = ["sectionB", "sectionC", "sectionD"];
const blank = <T,>(row: T, keys: readonly string[] = []): T => ({ ...row, ...Object.fromEntries(keys.map((k) => [k, null])) });

/** A schools answer with the rule on, these headline scores left out. */
const schoolsAnswer = (p: Params, leftOut: Score[] = []): SchoolsAnalyticsResponse => {
  const a = fixtureResponse(p);
  return { ...a, minTeachers: 5, overview: blank(a.overview, leftOut) };
};

/** An observations answer with the rule on, these sections of one kind left out: headline, by region, by school. */
const observationsAnswer = (p: Params, kind: "human" | "dc", leftOut: {
  headline?: SectionScore[]; regions?: Record<string, SectionScore[]>; schools?: Record<string, SectionScore[]>;
}): ObservationsAnalyticsResponse => {
  const a = fixtureObservations(p);
  return {
    ...a,
    minTeachers: 5,
    [kind]: {
      overview: blank(a[kind].overview, leftOut.headline),
      regions: a[kind].regions.map((r) => blank(r, leftOut.regions?.[r.region])),
      schools: a[kind].schools.map((s) => blank(s, leftOut.schools?.[s.schoolId])),
    },
  };
};

function renderPage(rest = "") {
  return render(
    <MemoryRouter initialEntries={[`/portal/analytics/schools${rest}`]}>
      <Routes>
        <Route path="/portal/analytics/schools/:tab?" element={<SchoolsAnalytics />} />
      </Routes>
    </MemoryRouter>,
  );
}

const NOTE = "small-groups-note";
const notes = () => screen.queryAllByTestId(NOTE);

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-13T09:00:00+05:00"));
  window.matchMedia = vi.fn().mockImplementation((q: string) => ({
    matches: false, media: q, onchange: null,
    addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
  })) as unknown as typeof window.matchMedia;
  h.getSchools.mockImplementation(async (p: Params) => schoolsAnswer(p));
  h.getCoaching.mockImplementation(async (p: Params) => fixtureCoaching(p));
  h.getObservations.mockImplementation(async (p: Params) => observationsAnswer(p, "human", {}));
  h.getScope.mockResolvedValue({ success: true, organization: "niete", regions: [...REGION_ORDER] });
});
afterEach(() => vi.useRealTimers());

describe("Overview", () => {
  it("a score left out shows — with how many were scored, and one line under the scores says why", async () => {
    h.getSchools.mockImplementation(async (p: Params) => schoolsAnswer(p, ["avgHitl"]));
    renderPage();
    const tile = await screen.findByTestId("tile-avgHitl");
    expect(tile).toHaveTextContent("—");
    expect(tile).toHaveTextContent(`${fixtureResponse().overview.hitlN} scored`);
    expect(tile).not.toHaveTextContent("%");
    expect(screen.getByTestId("tile-avgFico")).toHaveTextContent("%");
    expect(within(screen.getByTestId("section-scores")).getByTestId(NOTE)).toHaveTextContent(/fewer than 5 teachers/);
    expect(notes()).toHaveLength(1);
  });

  it("no line when every score is shown", async () => {
    renderPage();
    await screen.findByTestId("tile-avgHitl");
    expect(notes()).toHaveLength(0);
  });

  it("no line when nothing was scored: that — means what it always did", async () => {
    h.getSchools.mockImplementation(async (p: Params) => {
      const a = schoolsAnswer(p, ["avgHitl"]);
      return { ...a, overview: { ...a.overview, hitlN: 0 } };
    });
    renderPage();
    expect(await screen.findByTestId("tile-avgHitl")).toHaveTextContent("—");
    expect(notes()).toHaveLength(0);
  });

  it("no line when the answer does not carry the rule", async () => {
    h.getSchools.mockImplementation(async (p: Params) => {
      const { minTeachers: _off, ...a } = schoolsAnswer(p, ["avgHitl"]);
      return a;
    });
    renderPage();
    await screen.findByTestId("tile-avgHitl");
    expect(notes()).toHaveLength(0);
  });
});

describe("Observations", () => {
  it("no line on the tab when every score is shown", async () => {
    renderPage("/observations?region=Sihala");
    await screen.findByTestId("obs-schools");
    expect(notes()).toHaveLength(0);
  });

  it("the three score cards: — with how many were scored, an empty bar, and the line under them", async () => {
    h.getObservations.mockImplementation(async (p: Params) => observationsAnswer(p, "human", { headline: ["sectionB"] }));
    renderPage("/observations");
    const card = await screen.findByTestId("score-b");
    expect(within(card).getByTestId("score-value")).toHaveTextContent(/^—$/);
    expect(card).toHaveTextContent(`${fixtureObservations().human.overview.sectionBN} scored`);
    expect(within(card).getByTestId("score-bar")).toHaveStyle({ width: "0%" });
    expect(within(screen.getByTestId("section-obs-fico")).getByTestId(NOTE)).toHaveTextContent(/fewer than 5 teachers/);
    expect(notes()).toHaveLength(1);
  });

  it("a sector's score: — on its bar and on its card, never a 0, and one line for the two", async () => {
    h.getObservations.mockImplementation(async (p: Params) => observationsAnswer(p, "human", { regions: { Tarnol: ["sectionC"] } }));
    renderPage("/observations");
    const bar = await screen.findByTestId("bar-Tarnol-c");
    expect(within(bar).getByTestId("bar-value")).toHaveTextContent(/^—$/);
    expect(within(bar).queryByTestId("bar-fill")).toBeNull();
    expect(within(screen.getByTestId("sector-card-Tarnol")).getByTestId("section-c")).toHaveTextContent(/^—$/);
    expect(within(screen.getByTestId("sector-card-Tarnol")).getByTestId("section-d")).toHaveTextContent("%");
    expect(within(screen.getByTestId("section-obs-chart")).getByTestId(NOTE)).toBeInTheDocument();
    expect(notes()).toHaveLength(1);
  });

  it("a school's scores: — in its row, its count still shown, and the line over the sector's schools", async () => {
    h.getObservations.mockImplementation(async (p: Params) => observationsAnswer(p, "human", { schools: { "s-18": ALL } }));
    renderPage("/observations?region=Sihala");
    const row = await screen.findByTestId("obs-school-s-18");
    for (const k of ["b", "c", "d"]) expect(within(row).getByTestId(`section-${k}`)).toHaveTextContent(/^—$/);
    expect(within(row).getByTestId("obs-school-count")).toHaveTextContent("3 obs");
    const breakdown = screen.getByTestId("breakdown");
    const note = within(breakdown).getByTestId(NOTE);
    expect(note.compareDocumentPosition(screen.getByTestId("obs-schools")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(notes()).toHaveLength(1);
  });

  it("a school with nothing scored gets no line", async () => {
    // s-04 has no observation of either kind in the fixture: its — is "nothing scored"
    renderPage("/observations?region=Sihala");
    const row = await screen.findByTestId("obs-school-s-04");
    expect(within(row).getByTestId("section-c")).toHaveTextContent(/^—$/);
    expect(notes()).toHaveLength(0);
  });

  it("the line belongs to the kind on screen", async () => {
    h.getObservations.mockImplementation(async (p: Params) => observationsAnswer(p, "dc", { headline: ["sectionB"] }));
    renderPage("/observations");
    await screen.findByTestId("observations-human");
    expect(notes()).toHaveLength(0);
    await userEvent.setup().click(screen.getByTestId("obs-kind-dc"));
    await screen.findByTestId("observations-dc");
    expect(notes()).toHaveLength(1);
  });

  it("no line when the answer does not carry the rule", async () => {
    h.getObservations.mockImplementation(async (p: Params) => {
      const { minTeachers: _off, ...a } = observationsAnswer(p, "human", { headline: ALL, regions: { Sihala: ALL }, schools: { "s-18": ALL } });
      return a;
    });
    renderPage("/observations?region=Sihala");
    await screen.findByTestId("obs-schools");
    expect(notes()).toHaveLength(0);
  });
});

describe("Information", () => {
  const terms = () => screen.getAllByTestId("term").map((t) => t.textContent);
  const definition = (term: string) => screen.getAllByTestId("definition").find((d) => within(d).getByTestId("term").textContent === term)!;

  it("says when an average is left out, in place of the grey one (no average from under 3 observations is ever shown then)", async () => {
    renderPage("/info");
    const term = await screen.findByText("When an average shows —");
    expect(term.closest("[data-testid='definition']")).toHaveTextContent(/at least 5 different teachers/);
    expect(term.closest("[data-testid='definition']")).toHaveTextContent(/nothing was scored/);
    expect(terms()).not.toContain("Grey and —");
  });

  it("without the rule in the answer, every definition is as it was", async () => {
    h.getSchools.mockImplementation(async (p: Params) => fixtureResponse(p));
    renderPage("/info");
    await screen.findByTestId("how-counted");
    await vi.waitFor(() => expect(h.getSchools).toHaveBeenCalled());
    expect(terms()).toContain("Grey and —");
    expect(terms()).not.toContain("When an average shows —");
    expect(definition("Grey and —")).toHaveTextContent(/fewer than 3 scored observations/);
  });
});

/** The counts type is what both helpers above blank: a renamed field must fail here, not pass silently. */
const _fields: Array<keyof ObservationsCounts> = ALL;
void _fields;
