import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import i18n from "i18next";

/**
 * bd-0kkp3i (queue #338, the operator 1 Dec: "add the following subjects for grade 11 and 12: Education and
 * Tarjuma-tul-Quran ... We do not have the book for these yet though. No LPs etc. Just for AI Coaching and HITL.") —
 * Digital Coaching's grade and subject picker names the two for Grades 11-12 only, after the catalogue's books and in the
 * page's language. They have no book: picking one sends the name as her class, and "From the library" opens Lesson Plans
 * (never a subject that has none). Her own classes and every other grade are as before.
 */

vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("../../components/PortalLayout", () => ({ default: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
const session = vi.hoisted(() => ({
  active: false, paused: false, stream: null, screenWentOff: false, recordingId: null, returnTo: null,
  elapsedMs: () => 0, start: vi.fn(async () => "recording"), pause: vi.fn(), resume: vi.fn(),
  finish: vi.fn(async () => null), askBeforeLogout: vi.fn(),
}));
vi.mock("../../lib/recordingSession", () => ({ useRecordingSession: () => session, useRecordingClock: () => 0 }));
const portal = vi.hoisted(() => ({
  getCoachingProgress: vi.fn(async () => ({ id: "sess-1", status: "analysing", stage: "analysing", reflection: null })),
  submitCoachingReflection: vi.fn(async () => ({ acknowledgement: "Thank you" })),
  getCoachingSession: vi.fn(),
  answerClassCheck: vi.fn(async (..._a: unknown[]) => ({ next: "analysis" })),
}));
vi.mock("../../services/api", () => ({ default: { get: vi.fn(), post: vi.fn() }, portal }));
const sendLesson = vi.hoisted(() => vi.fn(async (..._a: unknown[]) => ({ coachingSessionId: "sess-1" })));
vi.mock("../../lib/coachingSend", async (orig) => ({ ...(await orig<typeof import("../../lib/coachingSend")>()), sendLesson }));
vi.mock("../../lib/recordingStore", () => ({
  latestUnsent: vi.fn(async () => null),
  deleteRecording: vi.fn().mockResolvedValue(undefined),
  createRecording: vi.fn(), appendChunk: vi.fn(), markFinished: vi.fn(),
}));
vi.mock("../../lib/coachingUpload", async (orig) => ({
  ...(await orig<typeof import("../../lib/coachingUpload")>()),
  readAudioDuration: vi.fn().mockResolvedValue(1800),
}));

import "../routes";
import api from "../../services/api";
import { resetLessonPlans } from "../../newui/lessons/lessonPlansApi";
import coachingRoutes from "./routes";
import * as paths from "./paths";
import { COACHING_HOME } from "./paths";
import { clearDraft } from "./draft";
import { COACHING_V2_COPY as C } from "./copy";
import { beforeAll as preloadFirst } from "vitest";
import { preloadAll } from "@/lib/lazyPage";

// bd-sex15q.34 — these pages are their own chunks (lib/lazyPage); load them before stepping through them synchronously.
preloadFirst(() => preloadAll({ pages: true }), 120_000);

const COACHING_NEW = (paths as Record<string, unknown>).COACHING_NEW as string;
const http = api as unknown as { get: ReturnType<typeof vi.fn> };

let answers: Record<string, () => unknown>;
beforeEach(() => {
  vi.clearAllMocks();
  clearDraft();
  resetLessonPlans();
  session.active = false;
  answers = {
    "/me/grade-subjects": () => ({ success: true, combos: [
      { grade: 4, gradeCode: "grade_4", subject: "General Science", subjectKey: "science", featureKey: "general_science", source: "class", available: true },
    ] }),
    "/lesson-plans/recent": () => ({ plans: [
      { planKey: "k5:L3", kind: "k5", lessonId: "L3", found: true, title: "How plants make food", grade: 4, subject: "General Science",
        dayLabel: "Day 3", open: { lane: "k5", lessonId: "L3" } },
    ] }),
    "/teacher/coaching/history": () => ({ success: true, items: [
      { id: "s2", date: "2026-10-06", topic: "Parts of a plant", subject: "General Science", grade: 4, minutes: 34, percentage: null, reportReady: false },
      { id: "s1", date: "2026-10-02", topic: "Naming words", subject: "English", grade: 3, minutes: 31, percentage: 63, reportReady: true },
    ], kpis: { sessions: { value: 2, previous: null }, minutes: { value: 65, previous: null }, reports: { value: 1, previous: null } },
    trend: { bucketDays: 1, points: [] }, total: 2 }),
    "/curriculum/grades": () => ({ grades: [{ grade: 4, subject_count: 2 }] }),
    "/lp612/grades": () => ({ grades: [] }),
    "/curriculum/subjects": () => ({ subjects: [
      { subject_key: "general_science", subject: "General Science", lesson_count: 40 },
      { subject_key: "math", subject: "Math", lesson_count: 80 },
    ] }),
  };
  http.get.mockImplementation(async (url: string) => {
    const hit = answers[url];
    if (!hit) throw Object.assign(new Error(`404 ${url}`), { response: { status: 404 } });
    return { data: hit() };
  });
});

function Where() {
  const loc = useLocation();
  return <div data-testid="where">{loc.pathname}{loc.search}</div>;
}
function at(path: string) {
  const [pathname, search] = path.split("?");
  return render(
    <MemoryRouter initialEntries={[{ pathname, search: search ? `?${search}` : "" }]}>
      <Routes>
        {coachingRoutes.map((r) => <Route key={r.path} path={r.path} element={r.element} />)}
        <Route path="*" element={null} />
      </Routes>
      <Where />
    </MemoryRouter>,
  );
}
const m4a = () => new File(["a"], "lesson.m4a", { type: "audio/mp4" });

/** Step 3: the Recording card opens its tray (operator, 16 Oct: "open in tray and then asks for two options"). */
const recordingCard = () => screen.findByRole("button", { name: new RegExp(`^${C.recording}`) });
async function openRecording() {
  fireEvent.click(await recordingCard());
  return screen.getByRole("dialog", { name: C.recording });
}


const openPicker = async () => {
  fireEvent.click(await screen.findByRole("button", { name: /Grade and subject|Your class · |Grade \d+ · |جماعت اور مضمون/ }, { timeout: 8000 }));
  return screen.getByRole("dialog", { name: /Grade and subject|جماعت اور مضمون/ });
};
const gradeRadio = (n: number) => new RegExp(`^(Grade|جماعت) ${n}\\b`);

beforeEach(async () => {
  if (!i18n.isInitialized) await i18n.init({ lng: "en", resources: {} });
  await act(async () => { await i18n.changeLanguage("en"); });
  // the live catalogue: grades 4 and 10 have books; 11 and 12 none (no ICT book for them yet)
  answers["/curriculum/grades"] = () => ({ grades: [{ grade: 4, subject_count: 2 }] });
  answers["/lp612/grades"] = () => ({ grades: [{ grade: 10, subject_count: 1 }] });
  answers["/lp612/subjects"] = () => ({ subjects: [{ subject: "Physics", lesson_count: 40 }] });
});
afterEach(() => { cleanup(); });

describe("Digital Coaching's picker: Education and Tarjuma-tul-Quran for Grades 11-12 (no book)", () => {
  it("grade 11 and 12 list them after the books; grade 10 and grade 4 do not", async () => {
    at(COACHING_NEW);
    for (const g of [11, 12]) {
      const tray = await openPicker();
      fireEvent.click(await within(tray).findByRole("radio", { name: gradeRadio(g) }));
      expect(await within(tray).findByRole("button", { name: new RegExp(`Grade ${g} · Education`) })).toBeTruthy();
      expect(within(tray).getByRole("button", { name: new RegExp(`Grade ${g} · Tarjuma-tul-Quran`) })).toBeTruthy();
      fireEvent.click(within(tray).getByRole("button", { name: /Close/ }));
    }
    const tray = await openPicker();
    for (const g of [10, 4]) {
      fireEvent.click(await within(tray).findByRole("radio", { name: gradeRadio(g) }));
      expect(within(tray).queryByRole("button", { name: /Education|Tarjuma/ })).toBeNull();
    }
  });

  it("a G11 Education pick reads on the card, and From the library opens Lesson Plans (no subject, no book)", async () => {
    at(COACHING_NEW);
    const tray = await openPicker();
    fireEvent.click(await within(tray).findByRole("radio", { name: gradeRadio(11) }));
    fireEvent.click(await within(tray).findByRole("button", { name: /Grade 11 · Education/ }));
    expect(await screen.findByRole("button", { name: /Grade 11 · Education/ })).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: new RegExp(C.selectPlan) }));
    const sheet = await screen.findByRole("dialog");
    fireEvent.click(within(sheet).getByRole("button", { name: new RegExp(C.picker.fromLibrary) }));
    await waitFor(() => expect(screen.getByTestId("where").textContent).toMatch(/lessons/));
    expect(screen.getByTestId("where").textContent).not.toMatch(/subject=|chapters/);
  });

  it("Urdu: تعلیم and ترجمۃ القرآن", async () => {
    await act(async () => { await i18n.changeLanguage("ur"); });
    at(COACHING_NEW);
    const tray = await openPicker();
    fireEvent.click(await within(tray).findByRole("radio", { name: gradeRadio(12) }));
    expect(await within(tray).findByRole("button", { name: /تعلیم/ })).toBeTruthy();
    expect(within(tray).getByRole("button", { name: /ترجمۃ القرآن/ })).toBeTruthy();
  });
});
