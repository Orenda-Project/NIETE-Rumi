import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

vi.mock("../hooks/useAuth", () => ({ useAuth: vi.fn() }));
vi.mock("./useCoachV2", async (orig) => ({ ...(await orig<any>()), useCoachV2: vi.fn() }));
import { useAuth } from "../hooks/useAuth";
import { useCoachV2 } from "./useCoachV2";
import OldObserveGate from "./OldObserveGate";

/**
 * bd-o15qnr.55 (queue #363) — a v2 coach on the old Observations URL lands on Observe (/portal/coach): the old "Send a
 * lesson" page made recordings that belong to no visit. Anyone else sees the old page as before.
 */
function renderAt(user: Record<string, unknown> | null, flag: boolean | null, path = "/portal/leader/observe/new") {
  vi.mocked(useAuth).mockReturnValue({ user, loading: false } as unknown as ReturnType<typeof useAuth>);
  vi.mocked(useCoachV2).mockReturnValue(flag);
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/portal/leader/observe/new" element={<OldObserveGate><div>old send a lesson</div></OldObserveGate>} />
        <Route path="/portal/leader/observations" element={<OldObserveGate><div>old observations</div></OldObserveGate>} />
        <Route path="/portal/coach" element={<div>observe v2</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("OldObserveGate", () => {
  beforeEach(() => vi.clearAllMocks());
  it("a coach with v2 on /observe/new lands on /portal/coach", () => {
    renderAt({ role: "coach", phoneNumber: "92300" }, true);
    expect(screen.getByText("observe v2")).toBeInTheDocument();
  });
  it("a coach with v2 on /observations lands on /portal/coach", () => {
    renderAt({ role: "coach", phoneNumber: "92300" }, true, "/portal/leader/observations");
    expect(screen.getByText("observe v2")).toBeInTheDocument();
  });
  it("a leader without v2 still sees the old page", () => {
    renderAt({ role: "coach", phoneNumber: "92300" }, false);
    expect(screen.getByText("old send a lesson")).toBeInTheDocument();
  });
  it("while the flag is read: nothing of the old page, no flash", () => {
    renderAt({ role: "coach", phoneNumber: "92300" }, null);
    expect(screen.queryByText("old send a lesson")).toBeNull();
    expect(screen.queryByText("observe v2")).toBeNull();
  });
});
