import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, act, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import i18n from "i18next";

/**
 * bd-5ctcm4 (queue #375; the operator 3 Dec, V2b) — step 3, "When?", with portal_observe_lp_first on: two plain buttons,
 * Schedule (the dark main button) and Start Observing Now (outlined), no sentences, a small centred caption under each
 * ("Informs the teacher" / "Teacher not informed" as a yellow warning). Start Observing Now no longer opens the mic: it
 * books the visit quietly (coach) and opens the visit's page, where class, subject and lesson plan come first.
 * Switch off: Schedule for Now / Schedule for Later exactly as before.
 */
vi.mock("../../hooks/useAuth", () => ({ useAuth: () => ({ user: { firstName: "Hina", role: "coach", phoneNumber: "923001234567" }, loading: false }) }));
vi.mock("../../services/api", () => ({
  coach: { getSchedule: vi.fn(), getPeople: vi.fn() },
  leader: { createSchedule: vi.fn() },
}));
vi.mock("./track", () => ({ trackFlow: vi.fn() }));
vi.mock("../CoachGate", () => ({ default: ({ children }: any) => <>{children}</> }));
vi.mock("../../components/PortalLayout", () => ({ default: ({ children }: any) => <div>{children}</div> }));
const sw = vi.hoisted(() => ({ on: true }));
vi.mock("../observe/lpFirst", () => ({ useObserveLpFirst: () => sw.on, observeLpFirstOn: () => sw.on }));

import { coach, leader } from "../../services/api";
import { WhenStep } from "../pages/CoachNewVisit";

const TEACHER: any = { teacherExtId: "t1", name: "Ayesha Noor", schoolName: "Model School G-7", schoolExtId: "S1", levels: [] };

function Where() {
  const { pathname, search } = useLocation();
  return <p data-testid="where">{`${pathname}${search}`}</p>;
}
function renderWhen(onNow?: (kind: any) => Promise<string>) {
  return render(
    <MemoryRouter initialEntries={["/when"]}>
      <Where />
      <Routes><Route path="/when" element={<WhenStep teacher={TEACHER} schoolName="Model School G-7" changeTo="/change" laterTo="/later" onNow={onNow} />} /><Route path="*" element={null} /></Routes>
    </MemoryRouter>,
  );
}

/** WCAG contrast ratio of two #rrggbb colours. */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

beforeEach(async () => {
  vi.clearAllMocks();
  sw.on = true;
  if (!i18n.isInitialized) await i18n.init({ lng: "en", resources: {} });
  await act(async () => { await i18n.changeLanguage("en"); });
  (coach as any).getSchedule.mockResolvedValue({ visits: [] });
  (leader as any).createSchedule.mockResolvedValue({ id: "sched-9" });
});

describe("When? with the LP-first switch on", () => {
  it("two buttons, Schedule and Start Observing Now; no mic buttons, no sentences", () => {
    renderWhen();
    expect(screen.getByRole("link", { name: /Schedule/ })).toHaveAttribute("href", "/later");
    expect(screen.getByRole("button", { name: /Start Observing Now/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Start recording/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Upload recording/ })).toBeNull();
    expect(document.body.textContent).not.toMatch(/in the class now/i);
    expect(document.body.textContent).not.toMatch(/gets a WhatsApp message|gets no message/);
  });

  it("Schedule is the dark main button; Start Observing Now is the outlined one", () => {
    renderWhen();
    expect(screen.getByRole("link", { name: /Schedule/ }).className).toContain("bg-[#33374a]");
    expect(screen.getByRole("button", { name: /Start Observing Now/ }).className).not.toContain("bg-[#33374a]");
  });

  it("captions: 'Informs the teacher' under Schedule, 'Teacher not informed' as a yellow warning under Start Observing Now", () => {
    renderWhen();
    expect(screen.getByText("Informs the teacher")).toBeInTheDocument();
    const warn = screen.getByText("Teacher not informed");
    expect(warn.closest("[data-testid='when-now-caption']")?.className).toContain("text-[#b45309]");
    // the warning colour reads on the page background and on white (WCAG AA, 4.5:1)
    expect(contrast("#b45309", "#f7f8fa")).toBeGreaterThanOrEqual(4.5);
    expect(contrast("#b45309", "#ffffff")).toBeGreaterThanOrEqual(4.5);
  });

  it("Start Observing Now books the visit quietly and opens that visit's page (not the mic)", async () => {
    renderWhen();
    fireEvent.click(screen.getByRole("button", { name: /Start Observing Now/ }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/portal/coach/visit/sched-9"));
    expect((leader as any).createSchedule).toHaveBeenCalledWith(expect.objectContaining({ teacherExtId: "t1", now: true }));
    expect(screen.getByTestId("where").textContent).not.toMatch(/record|attach/);
  });

  it("already booked today: that visit's page, no second booking", async () => {
    const today = new Date().toISOString().slice(0, 10);
    (coach as any).getSchedule.mockResolvedValue({ visits: [{ id: "v-7", teacherExtId: "t1", scheduledFor: today, status: "upcoming" }] });
    renderWhen();
    fireEvent.click(screen.getByRole("button", { name: /Start Observing Now/ }));
    await waitFor(() => expect(screen.getByTestId("where").textContent).toMatch(/\/portal\/coach\/visit\//));
    expect((leader as any).createSchedule).not.toHaveBeenCalled();
  });

  it("a principal: onNow decides where (her teacher's page), nothing booked", async () => {
    const onNow = vi.fn(async () => "/portal/teacher/principal/visit/t1");
    renderWhen(onNow);
    fireEvent.click(screen.getByRole("button", { name: /Start Observing Now/ }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/portal/teacher/principal/visit/t1"));
    expect(onNow).toHaveBeenCalledWith("visit");
    expect((leader as any).createSchedule).not.toHaveBeenCalled();
  });

  it("in Urdu", async () => {
    await act(async () => { await i18n.changeLanguage("ur"); });
    renderWhen();
    expect(screen.getByRole("button", { name: /ابھی مشاہدہ شروع کریں/ })).toBeInTheDocument();
    expect(screen.getByText("ٹیچر کو اطلاع دی جائے گی")).toBeInTheDocument();
    expect(screen.getByText("ٹیچر کو اطلاع نہیں")).toBeInTheDocument();
    await act(async () => { await i18n.changeLanguage("en"); });
  });
});

describe("When? with the switch off", () => {
  it("is exactly today's: Schedule for Now with Start recording and Upload recording, then Schedule for Later", () => {
    sw.on = false;
    renderWhen();
    const now = screen.getByTestId("when-now");
    expect(within(now).getByText("Schedule for Now")).toBeInTheDocument();
    expect(within(now).getByRole("button", { name: /Start recording/ })).toBeInTheDocument();
    expect(within(now).getByRole("button", { name: /Upload recording/ })).toBeInTheDocument();
    expect(screen.queryByText("Start Observing Now")).toBeNull();
  });
});
