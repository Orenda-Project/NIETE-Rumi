import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, within, waitFor, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

/**
 * bd-4b0l9b (ICT review, 7 Dec: "There's still a separate FLN box below the New Lesson Plan card")
 * — FLN is not a second picker. With portal_lp_fln_picker on (GET /config features.lpFlnPicker) and FLN lessons on
 * for her (GET /fln/me):
 *
 *   New lesson plan   no separate Reading Hour & Numeracy band; the one Grade and subject picker lists Reading Hour ·
 *                     English, Reading Hour · Urdu and Numeracy beside the usual subjects of Grades 1–5, each with a
 *                     New tag until she has opened an FLN plan; a pick opens that subject's levels and lessons.
 *   Lessons home      a Reading Hour & Numeracy card (green edge + New until used) that opens the picker.
 *   Switch off        today's screens, unchanged (the band, no card).
 */

const cfg = vi.hoisted(() => ({ features: {} as Record<string, unknown> }));
vi.mock("../../lib/useNewUi", () => ({ readConfigShared: () => Promise.resolve({ features: cfg.features }) }));

import { ClassPicker } from "../../teacher/ui/ClassPicker";
import { flnPickerExtras, useFlnOnePicker } from "../onePicker";
import { flnStrings } from "../strings";
import { FlnHomeCard } from "../FlnHomeCard";

const EN = flnStrings("en");

function stubFln(me: unknown, newTags: unknown = { fln: { used: false }, own: { used: false } }) {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
    if (url.endsWith("/api/portal/fln/me")) return me === 404 ? json({}, 404) : json(me);
    if (url.endsWith("/api/portal/lp/new-tags")) return newTags === 404 ? json({}, 404) : json(newTags);
    return json({}, 404);
  }));
}

beforeEach(() => { cfg.features = {}; });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function Probe() {
  const on = useFlnOnePicker();
  return <span data-testid="on">{String(on)}</span>;
}

describe("useFlnOnePicker — the switch and FLN lessons both on", () => {
  it("true only when lpFlnPicker is a real true AND /fln/me says lessons", async () => {
    cfg.features = { lpFlnPicker: true };
    stubFln({ lessons: true });
    render(<Probe />);
    await waitFor(() => expect(screen.getByTestId("on").textContent).toBe("true"));
  });
  it("switch off → false, whatever /fln/me says", async () => {
    cfg.features = { lpFlnPicker: false };
    stubFln({ lessons: true });
    render(<Probe />);
    await waitFor(() => expect(screen.getByTestId("on").textContent).toBe("false"));
  });
  it("switch on but FLN lessons off (404) → false", async () => {
    cfg.features = { lpFlnPicker: true };
    stubFln(404);
    render(<Probe />);
    await waitFor(() => expect(screen.getByTestId("on").textContent).toBe("false"));
  });
});

describe("flnPickerExtras — the three FLN subjects for Grades 1–5", () => {
  it("Grade 2: three subjects, each to its lesson list for Grade 2, tagged New", () => {
    const x = flnPickerExtras(2, EN, true);
    expect(x.map((e) => e.name)).toEqual([EN.subject["rh-en"], EN.subject["rh-ur"], EN.subject.num]);
    expect(x.map((e) => e.to)).toEqual([
      "/portal/fln/list/rh-en?grade=2", "/portal/fln/list/rh-ur?grade=2", "/portal/fln/list/num?grade=2",
    ]);
    expect(x.every((e) => e.tag === EN.band.newTag)).toBe(true);
  });
  it("once used: no tag", () => {
    expect(flnPickerExtras(3, EN, false).every((e) => e.tag === undefined)).toBe(true);
  });
  it("Grade 6 and above: none", () => {
    expect(flnPickerExtras(6, EN, true)).toEqual([]);
    expect(flnPickerExtras(12, EN, true)).toEqual([]);
  });
});

describe("ClassPicker extras — more subjects beside the usual ones", () => {
  const CAT = { 2: ["English", "Math"], 7: ["English"] };
  it("the picked grade lists its extras after its subjects, as links with their tag", () => {
    render(
      <MemoryRouter>
        <ClassPicker label="Pick" combos={[]} subjectsByGrade={CAT} extras={(g) => flnPickerExtras(g, EN, true)} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: /Pick/ }));
    fireEvent.click(screen.getByRole("radio", { name: /Grade 2/ }));
    const dlg = screen.getByRole("dialog", { name: "Pick" });
    const link = within(dlg).getByRole("link", { name: new RegExp(EN.subject["rh-en"]) });
    expect(link.getAttribute("href")).toBe("/portal/fln/list/rh-en?grade=2");
    expect(within(link).getByText(EN.band.newTag)).toBeTruthy();
    expect(within(dlg).getAllByRole("link")).toHaveLength(3);
    expect(within(dlg).getByRole("button", { name: /Math/ })).toBeTruthy();
  });
  it("a grade with no extras shows none", () => {
    render(
      <MemoryRouter>
        <ClassPicker label="Pick" combos={[]} subjectsByGrade={CAT} extras={(g) => flnPickerExtras(g, EN, true)} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: /Pick/ }));
    fireEvent.click(screen.getByRole("radio", { name: /Grade 7/ }));
    expect(within(screen.getByRole("dialog", { name: "Pick" })).queryAllByRole("link")).toHaveLength(0);
  });
  // bd-4b0l9b.5 — the order a cell sits in the tray: FLN first only where the page asks for it.
  const order = (dlg: HTMLElement) => Array.from(dlg.querySelectorAll("a, button[aria-pressed], button[role='radio'], [role='dialog'] section a, [role='dialog'] section button"))
    .filter((el) => el.closest("section"))
    .map((el) => el.getAttribute("aria-label") ?? el.textContent ?? "");
  it("without extrasFirst (Digital Coaching): extras still come after the grade's subjects", () => {
    render(<MemoryRouter><ClassPicker label="Pick" combos={[]} subjectsByGrade={CAT} extras={(g) => flnPickerExtras(g, EN, false)} /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: /Pick/ }));
    fireEvent.click(screen.getByRole("radio", { name: /Grade 2/ }));
    const cells = order(screen.getByRole("dialog", { name: "Pick" }));
    expect(cells[0]).toMatch(/English/);
    expect(cells[cells.length - 1]).toBe(EN.subject.num);
  });
  it("extrasFirst: the grade's extras come before its subjects", () => {
    render(<MemoryRouter><ClassPicker label="Pick" combos={[]} subjectsByGrade={CAT} extrasFirst extras={(g) => flnPickerExtras(g, EN, false)} /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: /Pick/ }));
    fireEvent.click(screen.getByRole("radio", { name: /Grade 2/ }));
    const cells = order(screen.getByRole("dialog", { name: "Pick" }));
    expect(cells.slice(0, 3)).toEqual([EN.subject["rh-en"], EN.subject["rh-ur"], EN.subject.num]);
    expect(cells[3]).toMatch(/English/);
  });
  it("defaultOpen + defaultGrade: the tray opens on that grade, no grade tap", () => {
    render(<MemoryRouter><ClassPicker label="Pick" combos={[]} subjectsByGrade={CAT} defaultOpen defaultGrade={2} extras={(g) => flnPickerExtras(g, EN, false)} /></MemoryRouter>);
    const dlg = screen.getByRole("dialog", { name: "Pick" });
    expect(within(dlg).getByRole("radio", { name: /Grade 2/ }).getAttribute("aria-checked")).toBe("true");
    expect(within(dlg).getByRole("link", { name: EN.subject["rh-en"] })).toBeTruthy();
  });
  it("defaultGrade without defaultOpen: tapping the trigger still asks for a grade", () => {
    render(<MemoryRouter><ClassPicker label="Pick" combos={[]} subjectsByGrade={CAT} defaultGrade={2} /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: /Pick/ }));
    expect(within(screen.getByRole("dialog", { name: "Pick" })).getByRole("radio", { name: /Grade 2/ }).getAttribute("aria-checked")).toBe("false");
  });
  it("defaultOpen opens the tray on arrival", () => {
    render(<MemoryRouter><ClassPicker label="Pick" combos={[]} subjectsByGrade={CAT} defaultOpen /></MemoryRouter>);
    expect(screen.getByRole("dialog", { name: "Pick" })).toBeTruthy();
  });
});

describe("FlnHomeCard — Lessons home", () => {
  it("on: a Reading Hour & Numeracy card into the picker, loud with New until used", async () => {
    cfg.features = { lpFlnPicker: true };
    stubFln({ lessons: true });
    render(<MemoryRouter><FlnHomeCard /></MemoryRouter>);
    const a = await screen.findByRole("link", { name: new RegExp(EN.band.title) });
    expect(a.getAttribute("href")).toBe("/portal/teacher/lessons/new?open=1");
    await waitFor(() => expect(a.getAttribute("data-new")).toBe("true"));
  });
  it("used: the card stays, plain", async () => {
    cfg.features = { lpFlnPicker: true };
    stubFln({ lessons: true }, { fln: { used: true }, own: { used: false } });
    render(<MemoryRouter><FlnHomeCard /></MemoryRouter>);
    const a = await screen.findByRole("link", { name: new RegExp(EN.band.title) });
    await new Promise((r) => setTimeout(r, 20));
    expect(a.getAttribute("data-new")).toBeNull();
  });
  it("off: nothing", async () => {
    cfg.features = { lpFlnPicker: false };
    stubFln({ lessons: true });
    const { container } = render(<MemoryRouter><FlnHomeCard /></MemoryRouter>);
    await new Promise((r) => setTimeout(r, 20));
    expect(container.textContent).toBe("");
  });
});
