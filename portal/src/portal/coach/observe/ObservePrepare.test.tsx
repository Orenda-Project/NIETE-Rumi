import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import i18n from "i18next";

/**
 * bd-5ctcm4 (queue #375; the operator 3 Dec, V2b: "the main observation page, top to bottom: grade, subject, lesson plan,
 * THEN Record / Attach") — the visit's page, with portal_observe_lp_first on, asks the class, subject and lesson plan before
 * Start recording / Upload recording. What she chooses is held per visit, so the recording screen shows the plan and Check
 * and send starts from the class. The class question is asked only while it is on for her (as on Check and send).
 */
vi.mock("../../services/api", () => ({
  leader: { getObserveLessonQuestion: vi.fn(), getObserveRecentPlans: vi.fn(async () => ({ plans: [] })) },
}));
vi.mock("../../newui/lessons/lessonPlansApi", () => ({ lessonPlans: { catalogue: vi.fn(() => Promise.reject(new Error("no catalogue"))) } }));
vi.mock("../../components/coaching/LibraryPicker", () => ({
  default: ({ onPick }: any) => <button onClick={() => onPick({ pick: { lessonId: "g4_sci_ch2_seg1" }, title: "Plants", sub: "Library" })}>pick plants</button>,
}));
vi.mock("../../lib/pickedRead", () => ({ holdFile: vi.fn(async (f: File) => ({ file: f })), isFileRefused: () => false, tellUnreadablePick: vi.fn() }));
const flow = vi.hoisted(() => ({ on: true }));
vi.mock("../flow/useCoachFlowV2", () => ({ useFlowV6: () => flow.on, useFlowV2: () => flow.on }));

import { leader } from "../../services/api";
import ObservePrepare from "./ObservePrepare";
import { clearHeldClass, clearHeldPlan, getHeldClass, getHeldPlan } from "../observePlan";

const VISIT: any = { id: "v1", teacherExtId: "t1", schoolExtId: "s1", teacherName: "Ayesha Noor", schoolName: "Model School G-7", status: "upcoming" };
const L = leader as any;

beforeEach(async () => {
  vi.clearAllMocks();
  clearHeldPlan("v1"); clearHeldClass("v1");
  flow.on = true;
  L.getObserveLessonQuestion.mockResolvedValue({ ask: true, grades: [6, 7, 8], subjects: ["english", "maths", "science"], subjectGrades: [6, 7, 8] });
  if (!i18n.isInitialized) await i18n.init({ lng: "en", resources: {} });
  await act(async () => { await i18n.changeLanguage("en"); });
});
const view = () => render(<MemoryRouter><ObservePrepare visit={VISIT} /></MemoryRouter>);

describe("ObservePrepare", () => {
  it("asks Class and subject first, then the lesson plan (optional) with the two choices", async () => {
    view();
    expect(await screen.findByText("Class and subject")).toBeInTheDocument();
    const text = document.body.textContent || "";
    expect(text.indexOf("Class and subject")).toBeLessThan(text.indexOf("Lesson plan"));
    expect(screen.getByText("Optional")).toBeInTheDocument();
    expect(screen.getByTestId("prepare-niete")).toBeInTheDocument();
    expect(screen.getByTestId("prepare-own")).toBeInTheDocument();
  });

  it("the class question not asked for her: no class fields, the plan alone", async () => {
    L.getObserveLessonQuestion.mockResolvedValue({ ask: false });
    view();
    expect(await screen.findByTestId("prepare-niete")).toBeInTheDocument();
    expect(screen.queryByText("Class and subject")).toBeNull();
  });

  it("choosing a class is held for the visit (Check and send starts from it)", async () => {
    view();
    await screen.findByText("Class and subject");
    fireEvent.click(await screen.findByRole("button", { name: /Class/ }));
    fireEvent.click(await screen.findByText("Grade 6"));
    await waitFor(() => expect(getHeldClass("v1")).toMatchObject({ grade: "6" }));
  });

  it("choosing a NIETE plan holds it (the recording screen shows it) and shows it as a card with Change and Remove plan", async () => {
    view();
    fireEvent.click(await screen.findByTestId("prepare-niete"));
    fireEvent.click(screen.getByText("pick plants"));
    await waitFor(() => expect(screen.getByTestId("prepare-plan")).toHaveTextContent("Plants"));
    expect(getHeldPlan("v1")).toMatchObject({ kind: "library", title: "Plants", lessonId: "g4_sci_ch2_seg1" });
    fireEvent.click(screen.getByRole("button", { name: "Remove plan" }));
    expect(getHeldPlan("v1")).toBeNull();
  });

  it("the teacher's own file: a wrong type is refused, a PDF is held", async () => {
    view();
    fireEvent.click(await screen.findByTestId("prepare-own"));
    fireEvent.change(screen.getByTestId("attach-file"), { target: { files: [new File([new Uint8Array([1])], "x.exe")] } });
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(getHeldPlan("v1")).toBeNull();
    fireEvent.change(screen.getByTestId("attach-file"), { target: { files: [new File([new Uint8Array([1])], "plan.pdf", { type: "application/pdf" })] } });
    await waitFor(() => expect(getHeldPlan("v1")).toMatchObject({ kind: "file", title: "plan.pdf" }));
  });

  it("a plan already held (back from the recording) is shown, not asked again", async () => {
    view();
    fireEvent.click(await screen.findByTestId("prepare-niete"));
    fireEvent.click(screen.getByText("pick plants"));
    await screen.findByTestId("prepare-plan");
    const again = render(<MemoryRouter><ObservePrepare visit={VISIT} /></MemoryRouter>);
    expect(await again.findAllByTestId("prepare-plan")).not.toHaveLength(0);
  });

  it("in Urdu", async () => {
    await act(async () => { await i18n.changeLanguage("ur"); });
    view();
    expect(await screen.findByText("جماعت اور مضمون")).toBeInTheDocument();
    expect(screen.getByText("لیسن پلان")).toBeInTheDocument();
    await act(async () => { await i18n.changeLanguage("en"); });
  });
});
