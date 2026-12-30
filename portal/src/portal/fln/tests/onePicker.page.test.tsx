import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

/**
 * bd-4b0l9b (ICT review, 7 Dec: "There's still a separate FLN box below the New Lesson Plan card")
 * — the New lesson plan page itself. portal_lp_fln_picker on: Grade 2 in the one picker lists Reading Hour ·
 * English, Reading Hour · Urdu and Numeracy with New, each to its lesson list, AND the separate band stays (operator,
 * 11 Dec, task 466: "the separate FLN box stays"). Off: the band, as today.
 * Network boundary only: `services/api` (axios), `fetch` (FLN + new tags) and /config.
 */

const cfg = vi.hoisted(() => ({ features: {} as Record<string, unknown> }));
vi.mock("../../lib/useNewUi", () => ({ readConfigShared: () => Promise.resolve({ features: cfg.features }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("../../components/PortalLayout", () => ({ default: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("../../lib/recordingSession", () => ({ useRecordingSession: () => null }));
vi.mock("../../services/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }));

import api from "../../services/api";
import { resetLessonPlans } from "../../newui/lessons/lessonPlansApi";
import { rhEnG1 } from "./listFixtures";
import "../../teacher/routes";
import { NewLessonPage } from "../../teacher/lessons/NewLessonPage";
import { flnStrings } from "../strings";

const http = api as unknown as { get: ReturnType<typeof vi.fn> };
const EN = flnStrings("en");
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

beforeEach(() => {
  vi.clearAllMocks();
  resetLessonPlans();
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "http://localhost");
    if (url.pathname === "/api/portal/fln/me") return json(200, { lessons: true, share: false, role: "teacher", ui_lang: "en" });
    if (url.pathname === "/api/portal/fln/catalogue") return json(200, { ...rhEnG1(), grade: Number(url.searchParams.get("grade")) });
    if (url.pathname === "/api/portal/lp/new-tags") return json(200, { fln: { used: false }, own: { used: false } });
    return json(404, {});
  }));
  const answers: Record<string, () => unknown> = {
    "/me/grade-subjects": () => ({ success: true, combos: [
      { grade: 2, gradeCode: "grade_2", subject: "English", subjectKey: "english", source: "class", featureKey: "english", available: true },
    ] }),
    "/curriculum/grades": () => ({ grades: [{ grade: 2, subject_count: 1 }] }),
    "/lp612/grades": () => ({ grades: [] }),
    "/curriculum/subjects": () => ({ subjects: [{ subject_key: "english", subject: "English", lesson_count: 40 }] }),
  };
  http.get.mockImplementation(async (url: string) => {
    const hit = Object.entries(answers).find(([k]) => url === k || url.startsWith(`${k}/`));
    if (!hit) throw Object.assign(new Error(`404 ${url}`), { response: { status: 404 } });
    return { data: hit[1]() };
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const page = (path = "/portal/teacher/lessons/new") => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes><Route path="/portal/teacher/lessons/new" element={<NewLessonPage />} /></Routes>
  </MemoryRouter>,
);

describe("New lesson plan — FLN in the one picker", () => {
  it("switch on: Grade 2 lists the three FLN subjects with New, each to its list", async () => {
    cfg.features = { lpFlnPicker: true };
    page();
    fireEvent.click(await screen.findByRole("button", { name: /grade and subject/i }));
    fireEvent.click(await screen.findByRole("radio", { name: /Grade 2/ }));
    const dlg = screen.getByRole("dialog");
    const rh = await within(dlg).findByRole("link", { name: `${EN.subject["rh-en"]} · ${EN.band.newTag}` });
    expect(rh.getAttribute("href")).toBe("/portal/fln/list/rh-en?grade=2");
    expect(within(dlg).getByRole("link", { name: new RegExp(EN.subject.num) }).getAttribute("href")).toBe("/portal/fln/list/num?grade=2");
    // the separate Reading Hour & Numeracy box is kept under the picker (bd-zuz9oz)
    await waitFor(() => expect(document.querySelector(".fln-band")).not.toBeNull(), { timeout: 5000 });
  });
  it("switch on, ?open=1 (the Lessons home card): the tray is open on arrival", async () => {
    cfg.features = { lpFlnPicker: true };
    page("/portal/teacher/lessons/new?open=1");
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });
  // bd-4b0l9b.5 — Mon 14 Dec on prod, fewer teachers reached an FLN list once FLN moved into the picker: lead with it.
  it("switch on: Grade 2's tray lists the three FLN subjects first, then the usual subjects", async () => {
    cfg.features = { lpFlnPicker: true };
    page();
    fireEvent.click(await screen.findByRole("button", { name: /grade and subject/i }));
    fireEvent.click((await screen.findAllByRole("radio", { name: /Grade 2/ }))[0]); // the grade, not "Grade 2 · English"
    const dlg = screen.getByRole("dialog");
    await within(dlg).findByRole("link", { name: new RegExp(EN.subject.num) });
    const cells = Array.from(dlg.querySelectorAll("section a, section button")).map((el) => el.getAttribute("aria-label") ?? el.textContent ?? "");
    expect(cells[0]).toMatch(new RegExp(EN.subject["rh-en"]));
    expect(cells[2]).toMatch(new RegExp(EN.subject.num));
    expect(cells[3]).toMatch(/English/);
  });
  it("switch on, ?open=1 (the Lessons home card): opens on her lowest Grade 1–5 with FLN ready, no grade tap", async () => {
    cfg.features = { lpFlnPicker: true };
    page("/portal/teacher/lessons/new?open=1");
    const dlg = await screen.findByRole("dialog");
    const rh = await within(dlg).findByRole("link", { name: new RegExp(EN.subject["rh-en"]) });
    expect(rh.getAttribute("href")).toBe("/portal/fln/list/rh-en?grade=2");
  });
  it("switch off, ?open=1: the tray opens as today, on no grade", async () => {
    cfg.features = {};
    page("/portal/teacher/lessons/new?open=1");
    const dlg = await screen.findByRole("dialog");
    await new Promise((r) => setTimeout(r, 50));
    expect(within(dlg).queryAllByRole("link")).toHaveLength(0);
    expect(within(dlg).getByRole("radio", { name: /Grade 2/ }).getAttribute("aria-checked")).toBe("false");
  });
  it("switch off: the band under the picker, as today", async () => {
    cfg.features = {};
    page();
    await waitFor(() => expect(document.querySelector(".fln-band")).not.toBeNull(), { timeout: 5000 });
  });
});
