import { describe, it, expect, vi } from "vitest";
import { render, screen, configure } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

/**
 * bd-cer47q (call 37A; ICT sheet Middle and High TT 56 and 59): the teacher app's quick-check result says what a fail
 * takes, from the bar the server sent: "Get every answer right" at 100%, "70% to pass" at another bar, nothing when
 * passed or when the server sent no bar. The hook (paper, saving, finishing) is stubbed: this file is about the words.
 */

configure({ asyncUtilTimeout: 5000 });

vi.mock("../../components/PortalLayout", () => ({ default: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));

const hook = vi.hoisted(() => ({ attempt: { id: "a", score: 7, max_score: 8, is_passed: false, completed_at: "2026-12-01T05:00:00Z", pass_pct: 100 as number | null } }));
vi.mock("../../newui/training/TrainingQuiz", async (orig) => {
  const real = await orig<typeof import("../../newui/training/TrainingQuiz")>();
  return {
    ...real,
    useQuickCheck: () => ({
      paths: { unit: () => "/u", course: () => "/c", home: "/h" }, moduleId: "m-4", detail: { data: null }, courseId: null,
      result: { attempt: hook.attempt, results: [{ question_id: 1, question_index: 0, is_correct: false }] },
      modules: { data: [] }, levels: { data: [] }, partTitle: "Group Work", partUrl: "/u", again: () => {},
    }),
  };
});

import { QuickCheckPage } from "./QuickCheckPage";

const show = () => render(<MemoryRouter><QuickCheckPage /></MemoryRouter>);

describe("the teacher app quick-check result says what a fail takes", () => {
  it("not passed at a 100% bar", async () => {
    hook.attempt = { ...hook.attempt, is_passed: false, pass_pct: 100 };
    show();
    expect(await screen.findByText("Get every answer right")).toBeInTheDocument();
  });

  it("not passed at a 70% bar", async () => {
    hook.attempt = { ...hook.attempt, is_passed: false, pass_pct: 70 };
    show();
    expect(await screen.findByText("70% to pass")).toBeInTheDocument();
    expect(screen.queryByText("Get every answer right")).not.toBeInTheDocument();
  });

  it("passed, or no bar from an older server: no hint", async () => {
    hook.attempt = { ...hook.attempt, is_passed: true, pass_pct: 100 };
    const a = show();
    await screen.findByTestId("training-quiz-result");
    expect(screen.queryByText("Get every answer right")).not.toBeInTheDocument();
    a.unmount();
    hook.attempt = { ...hook.attempt, is_passed: false, pass_pct: null };
    show();
    await screen.findByTestId("training-quiz-result");
    expect(screen.queryByText("Get every answer right")).not.toBeInTheDocument();
    expect(screen.queryByText(/to pass/)).not.toBeInTheDocument();
  });
});
