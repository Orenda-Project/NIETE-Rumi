import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

// Round 29 (server switch sa_r29_story_read_on): the story's questions are scored two ways on Results. A task that
// carries `egra` shows "Comprehension (EGRA, first minute)" (the questions about the text read in the first minute,
// the standard EGRA score) and "Comprehension (all questions)" (today's score), with one line saying what EGRA counts.
// A task without `egra` (the switch OFF, or the story not scored yet) renders exactly as before. The network is mocked.

vi.mock("../components/PortalLayout", () => ({ default: ({ children }: any) => <div>{children}</div> }));
vi.mock("../services/api", () => ({ childTestSa: { getResults: vi.fn() } }));

import { childTestSa } from "../services/api";
import LeaderAssessResults from "./LeaderAssessResults";
import { resultsPath } from "../lib/assess/results";

const api = childTestSa as any;
const SID = "cccccccc-0000-4000-8000-000000000003";
const EGRA = { correct: 3, of: 6, reached: 3, words: 34, all: { correct: 4, of: 6 } };
const spoken = { taskId: "ur.story_comp_w3", mode: "oral", attempted: null, correct: null, optionsN: null, chanceCorrected: null, itemsPerMin: null, stopReason: "complete", recording: "scored", score: { correct: 4, of: 6 } };
const tapped = { taskId: "ur.story_mcq_w3", mode: "tap", attempted: 6, correct: 3, optionsN: 4, chanceCorrected: 2, itemsPerMin: null, stopReason: "complete", recording: "none", score: null };
const RESULTS = (tasks: any[]) => ({
  status: "ok",
  session: { id: SID, grade: 3, form: "A", block: "rdf_auto", status: "completed", startedAt: "2026-12-09T05:00:00Z", endedAt: "2026-12-09T05:20:00Z", lang: "ur" },
  tasks,
});

function renderAt() {
  return render(
    <MemoryRouter initialEntries={[resultsPath(SID)]}>
      <Routes>
        <Route path="/portal/leader/assess/results/:sessionId" element={<LeaderAssessResults />} />
      </Routes>
    </MemoryRouter>,
  );
}
const pairs = (card: HTMLElement) => Array.from(card.querySelectorAll("dt")).map((dt) => `${dt.textContent}: ${dt.nextElementSibling?.textContent}`);

beforeEach(() => {
  vi.clearAllMocks();
  try { window.localStorage.clear(); window.localStorage.setItem("niete-assess-lang", "en"); } catch { /* none */ }
});

describe("LeaderAssessResults: round 29, comprehension two ways", () => {
  it("the spoken questions with egra: both scores, labelled, and what EGRA counts", async () => {
    api.getResults.mockResolvedValue(RESULTS([{ ...spoken, egra: EGRA }]));
    renderAt();
    const card = await screen.findByTestId("result-task-ur.story_comp_w3");
    expect(pairs(card)).toContain("Comprehension (EGRA, first minute): 3 of 6");
    expect(pairs(card)).toContain("Comprehension (all questions): 4 of 6");
    expect(screen.getByTestId("result-egra-note").textContent).toBe("EGRA counts only the questions about what was read in the first minute (3 of 6 questions).");
  });

  it("the tapped questions (sa_r28_mcq) with egra: both scores", async () => {
    api.getResults.mockResolvedValue(RESULTS([{ ...tapped, egra: { ...EGRA, correct: 1, all: { correct: 3, of: 6 } } }]));
    renderAt();
    const card = await screen.findByTestId("result-task-ur.story_mcq_w3");
    expect(pairs(card)).toContain("Comprehension (EGRA, first minute): 1 of 6");
    expect(pairs(card)).toContain("Comprehension (all questions): 3 of 6");
  });

  it("Urdu: the two labels in Urdu, the counts in Urdu digits", async () => {
    window.localStorage.setItem("niete-assess-lang", "ur");
    api.getResults.mockResolvedValue(RESULTS([{ ...spoken, egra: EGRA }]));
    renderAt();
    const card = await screen.findByTestId("result-task-ur.story_comp_w3");
    expect(pairs(card)).toContain("کہانی کی سمجھ (⁨EGRA⁩، پہلا منٹ): ⁦۶⁩ میں سے ⁦۳⁩");
    expect(pairs(card)).toContain("کہانی کی سمجھ (سب سوال): ⁦۶⁩ میں سے ⁦۴⁩");
    expect(screen.getByTestId("result-egra-note").textContent).toBe("⁨EGRA⁩ میں صرف پہلے منٹ میں پڑھے گئے حصے کے بارے میں سوال گنے جاتے ہیں (⁦۶⁩ میں سے ⁦۳⁩ سوال)۔");
  });

  it("no egra (the switch OFF, or the story not scored yet): no comprehension rows and no note, as before", async () => {
    api.getResults.mockResolvedValue(RESULTS([spoken, tapped]));
    renderAt();
    const card = await screen.findByTestId("result-task-ur.story_comp_w3");
    const all = [...pairs(card), ...pairs(await screen.findByTestId("result-task-ur.story_mcq_w3"))];
    expect(all.some((p) => p.startsWith("Comprehension"))).toBe(false);
    expect(screen.queryByTestId("result-egra-note")).toBeNull();
    expect(pairs(card)).toContain("Score · Correct: 4");
  });
});
