import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, configure } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { MODULE_EXAM_GATE, trainingGet } from "../../../test/trainingFixtures";

/**
 * bd-cer47q (queue #274, ICT sheet Middle and High TT 65, Shafaq Tahir, P1): "The teacher has answered all the questions
 * correctly, but it's still saying that you have to answer 3 questions correctly to pass the exam."
 *
 * The 12 Nov fix (bd-r2uzg1.1) named the failed part on the older exam page (newui/training/TrainingModuleExam). Every
 * teacher is on the teacher app v2 (portal_teacher_v2 = teachers), whose exam page (ModuleExamPage) still showed only
 * the multiple-choice tally and its pass mark. On prod, 137 teachers saw "MCQ 4/4 · Need 3" after failing on the
 * written answer in 14 days (30 Nov). A failed sitting must name the part that failed: scores and pass marks only,
 * no answer revealed (operator, 12 Nov).
 */

configure({ asyncUtilTimeout: 5000 });

vi.mock("../../components/PortalLayout", () => ({ default: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("../../services/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn() },
  portal: { getConfig: vi.fn() },
}));

import api from "../../services/api";
import { ModuleExamPage } from "./ModuleExamPage";
import { TRAINING_V2_BASE } from "./model";

const attempt = (over: Record<string, unknown> = {}) => ({
  id: "s-failed", status: "failed", started_at: "2026-11-20T09:00:00Z", completed_at: "2026-11-20T09:20:00Z",
  mcq_correct: 4, mcq_served: 4, mcq_needed: 3, crq: { held: false, score: 3, max: 10, needed: 6, feedback: null },
  answers: [], ...over,
});

function renderExam(latest: Record<string, unknown>) {
  vi.mocked(api.get).mockImplementation(trainingGet({
    "/training/modules": { modules: [], exam: MODULE_EXAM_GATE, readings: null },
    "/training/module/c-9/exam/attempts": { attempts: [latest] },
  }) as never);
  return render(
    <MemoryRouter initialEntries={[`${TRAINING_V2_BASE}/exam/c-9`]}>
      <Routes><Route path={`${TRAINING_V2_BASE}/exam/:courseId`} element={<ModuleExamPage />} /></Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => { vi.clearAllMocks(); });

describe("a failed module exam on the teacher app names the part that failed", () => {
  it("every MCQ right, written answer short: 'Written 3/10' and 'Need 6', not 'MCQ 4/4' with 'Need 3'", async () => {
    renderExam(attempt());
    expect(await screen.findByText("Written 3/10")).toBeInTheDocument();
    expect(screen.getByText("Need 6")).toBeInTheDocument();
    expect(screen.queryByText("Need 3")).not.toBeInTheDocument();
    expect(screen.queryByText("MCQ 4/4")).not.toBeInTheDocument();
  });

  it("MCQs short, written answer fine: the MCQ tally and its pass mark, as before", async () => {
    renderExam(attempt({ mcq_correct: 1, crq: { held: false, score: 8, max: 10, needed: 6, feedback: null } }));
    expect(await screen.findByText("MCQ 1/4")).toBeInTheDocument();
    expect(screen.getByText("Need 3")).toBeInTheDocument();
    expect(screen.queryByText("Written 8/10")).not.toBeInTheDocument();
  });

  it("both short: both parts, each with its own pass mark", async () => {
    renderExam(attempt({ mcq_correct: 2, crq: { held: false, score: 2, max: 10, needed: 6, feedback: null } }));
    expect(await screen.findByText("MCQ 2/4")).toBeInTheDocument();
    expect(screen.getByText("Need 3")).toBeInTheDocument();
    expect(screen.getByText("Written 2/10")).toBeInTheDocument();
    expect(screen.getByText("Need 6")).toBeInTheDocument();
  });

  it("an older server with no written pass mark: the MCQ tally and its pass mark, as before", async () => {
    renderExam(attempt({ crq: { held: false, score: 3, max: 10, feedback: null } }));
    expect(await screen.findByText("MCQ 4/4")).toBeInTheDocument();
    expect(screen.getByText("Need 3")).toBeInTheDocument();
  });
});
