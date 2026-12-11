import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

// The coach's Learning assessment page (/portal/leader/assess): flag gate, the
// school picker, the server's list (no roll number), absent → the promoted
// alternate, present → handover (block, whole battery) → the engine frame →
// sa:done → back to the list, the visit bar and its sync states, the summary,
// the saved list and the outcome queue when offline, the pre-flight card (beep,
// microphone check), and opening a child's test on another phone by a QR link.
// The network, the microphone and the audio graph are mocked.

vi.mock("../components/PortalLayout", () => ({ default: ({ children }: any) => <div>{children}</div> }));
vi.mock("../lib/keepAwake", () => ({ keepScreenOn: vi.fn().mockResolvedValue(async () => {}) }));
vi.mock("../services/api", () => ({
  portal: { getConfig: vi.fn() },
  childTestSa: { getSchools: vi.fn(), getList: vi.fn(), markOutcome: vi.fn(), getStatus: vi.fn(), mintLink: vi.fn(), getSwitches: vi.fn(), addChild: vi.fn() },
}));

import { portal, childTestSa } from "../services/api";
import LeaderAssess from "./LeaderAssess";
import { pickBlock } from "../lib/assess/blocks";

const api = childTestSa as any;
const FIRST = ["Ayan", "Bilal", "Dua", "Esha", "Fiza", "Faraz", "Hira", "Iqra"];
const child = (n: number, extra: any = {}) => ({
  drawId: `d${n}`, name: `${FIRST[n - 1]} Testwala`, nameUr: n === 1 ? "ایان ٹیسٹ والا" : null, firstName: FIRST[n - 1], firstNameUr: n === 1 ? "ایان" : null,
  grade: 3, section: n % 2 ? "A" : "B", classLabel: n % 2 ? "Grade 3 - A" : "Grade 3 - B", classLabelUr: n % 2 ? "جماعت سوم - A" : "جماعت سوم - B",
  teacherName: "Saima Testwala", status: "listed", childNo: n, role: "new", namesake: false, rollNumber: "917", ...extra,
});
const LIST = {
  visit: { visitId: "v2", visitKey: null }, cycleId: "C1", grade: 3, gradeFallback: false, reused: false,
  children: [1, 2, 3, 4, 5].map((n) => child(n)), alternates: [child(6), child(7)],
};
const SCHOOLS = [
  { schoolId: "s1", name: "School Alpha", visitId: null, observedGrade: null, visitToday: false },
  { schoolId: "s2", name: "School Beta", visitId: "v2", observedGrade: 3, visitToday: true },
];

function renderPage() {
  return render(<MemoryRouter><LeaderAssess /></MemoryRouter>);
}

/** Pick the school; the first time in a visit, get past the pre-flight card. */
async function chooseSchool(id = "s2") {
  fireEvent.click(await screen.findByTestId(`assess-school-${id}`));
  const ready = screen.queryByTestId("assess-preflight-ready");
  if (ready) fireEvent.click(ready);
}

async function openList() {
  const r = renderPage();
  await chooseSchool();
  await screen.findByText("Ayan Testwala");
  return r;
}

beforeEach(() => {
  vi.clearAllMocks();
  try { window.localStorage.clear(); window.localStorage.setItem("niete-assess-lang", "en"); } catch { /* none */ }
  (portal.getConfig as any).mockResolvedValue({ features: { childTestSa: true } });
  api.getSchools.mockResolvedValue({ schools: SCHOOLS });
  api.getList.mockResolvedValue({ list: LIST });
  api.markOutcome.mockResolvedValue({});
  api.getStatus.mockResolvedValue({ session: { id: "x", status: "started", grade: 3, form: "f" }, block: "B1", lastSeq: 0, tasksDone: [], audio: [] });
  api.mintLink.mockResolvedValue({ token: "tok-123", expiresAt: "2026-10-20T10:00:00Z" });
  api.getSwitches.mockResolvedValue(SWITCHES_OFF);
});

const SWITCHES_OFF = { handbackV2: false, micRequired: false, coachPicksBlock: false, rdfForm: false, resultsView: false };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const NET = () => Object.assign(new Error("Network Error"), { request: {} });
const BLOCK_EN: Record<string, string> = { B1: "Urdu reading", B2: "English reading", B3: "Listening", B4: "Maths: numbers", B5: "Maths: sums" };

function saDone(s: string) {
  act(() => { window.dispatchEvent(new MessageEvent("message", { data: { type: "sa:done", s, reason: "complete" }, origin: window.location.origin })); });
}

async function startChild(drawId = "d1") {
  fireEvent.click(within(screen.getByTestId(`assess-child-${drawId}`)).getByRole("button", { name: "Present" }));
  fireEvent.click(await screen.findByRole("button", { name: "Start" }));
  const frame = (await screen.findByTestId("assess-engine-frame")) as HTMLIFrameElement;
  return new URL(frame.getAttribute("src") as string, "http://x").searchParams.get("s") as string;
}

function stored() {
  const k = Object.keys(window.localStorage).find((x) => x.startsWith("assess:s2:")) as string;
  return JSON.parse(window.localStorage.getItem(k) as string);
}
afterEach(() => { vi.useRealTimers(); });

describe("LeaderAssess", () => {
  it("is off without the flag and calls nothing", async () => {
    (portal.getConfig as any).mockResolvedValue({ features: { childTestSa: false } });
    renderPage();
    expect(await screen.findByText(/not on for your account/)).toBeInTheDocument();
    expect(api.getSchools).not.toHaveBeenCalled();
  });

  it("the picker lists today's visit first, marked, and one tap opens the list", async () => {
    renderPage();
    const first = await screen.findByTestId("assess-school-s2");
    const buttons = screen.getAllByTestId(/^assess-school-/);
    expect(buttons[0]).toBe(first);
    expect(first).toHaveTextContent("Today's visit");
    expect(buttons[1]).not.toHaveTextContent("Today's visit");
    await chooseSchool();
    await screen.findByText("Ayan Testwala");
    expect(api.getList).toHaveBeenCalledWith("s2", "v2");
  });

  it("a single school is still shown for the coach to confirm", async () => {
    api.getSchools.mockResolvedValue({ schools: [SCHOOLS[0]] });
    renderPage();
    expect(await screen.findByTestId("assess-school-s1")).toBeInTheDocument();
    expect(api.getList).not.toHaveBeenCalled();
  });

  it("rows show the name, the class label and the teacher, never a roll number; alternates have no buttons", async () => {
    const { container } = await openList();
    expect(screen.getByText("School Beta")).toBeInTheDocument();
    expect(screen.getAllByText("Grade 3").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Grade 3 - A · Teacher: Saima Testwala").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Grade 3 - B · Teacher: Saima Testwala").length).toBeGreaterThan(0);
    expect(container.textContent).not.toMatch(/roll|917/i);
    expect(screen.getAllByRole("button", { name: "Present" })).toHaveLength(5);
    const alt = screen.getByTestId("assess-alternates");
    expect(alt).toHaveTextContent("If a child is absent");
    expect(alt).toHaveTextContent("Faraz Testwala");
    expect(within(alt).queryAllByRole("button")).toHaveLength(0);
  });

  it("an alternate reads like a row: the name on one line, class and teacher on their own line", async () => {
    await openList();
    const alt = screen.getByTestId("assess-alternates");
    const name = within(alt).getByText("Faraz Testwala");
    expect(name.tagName).toBe("SPAN");
    const place = name.parentElement!.querySelector('[data-testid="assess-alternate-place"]');
    expect(place).not.toBeNull();
    expect(place!.textContent).toMatch(/^Grade 3 - [AB] · Teacher: /);
  });

  it("no alternate left: one line under the list says the class has no more children to draw this cycle (EN and UR)", async () => {
    api.getList.mockResolvedValue({ list: { ...LIST, alternates: [] } });
    await openList();
    expect(screen.queryByTestId("assess-alternates")).toBeNull();
    expect(screen.getByTestId("assess-no-alternates")).toHaveTextContent("No more children to draw in this class this cycle.");
  });

  it("no alternate left, in Urdu", async () => {
    window.localStorage.setItem("niete-assess-lang", "ur");
    api.getList.mockResolvedValue({ list: { ...LIST, alternates: [] } });
    renderPage();
    await chooseSchool();
    expect(await screen.findByTestId("assess-no-alternates")).toHaveTextContent("اس جماعت میں اس مدت کے لیے مزید بچے نہیں۔");
  });

  it("in Urdu, the grade line, the class on each row and the bar use Urdu digits (bar the visit clock); the section letter stays", async () => {
    window.localStorage.setItem("niete-assess-lang", "ur");
    api.getList.mockResolvedValue({ list: { ...LIST, grade: 5, children: LIST.children.map((c) => ({ ...c, grade: 5, classLabelUr: "جماعت 5 - B" })) } });
    renderPage();
    await chooseSchool();
    expect(await screen.findByText("جماعت ۵")).toBeInTheDocument();
    expect(screen.getByTestId("assess-child-d1")).toHaveTextContent("جماعت ۵ - B");
    expect(screen.getByTestId("assess-child-d1")).not.toHaveTextContent("5");
    expect(screen.getByTestId("assess-visit-bar")).toHaveTextContent("۰/۵");
    // the visit clock alone is in English digits («۰» reads as a dot on a clock); the rest of the bar stays Urdu
    const clock = screen.getByTestId("assess-visit-clock").textContent ?? "";
    expect(clock).toMatch(/00:00 \/ \d\d:00/);
    const barNoClock = (screen.getByTestId("assess-visit-bar").textContent ?? "").replace(clock, "");
    expect(barNoClock).not.toMatch(/[0-9]/);
  });

  it("alternates left: no such line", async () => {
    await openList();
    expect(screen.queryByTestId("assess-no-alternates")).toBeNull();
  });

  it("absent sends the outcome and renders the server's list with the alternate moved up", async () => {
    const updated = { ...LIST, children: [child(2), child(3), child(4), child(5), child(6)], alternates: [child(7)] };
    api.markOutcome.mockResolvedValueOnce({ list: updated });
    await openList();
    fireEvent.click(within(screen.getByTestId("assess-child-d1")).getByRole("button", { name: "Absent" }));
    const promoted = await screen.findByTestId("assess-child-d6");
    expect(within(promoted).getByRole("button", { name: "Present" })).toBeInTheDocument();
    expect(screen.queryByText("Ayan Testwala")).toBeNull();
    expect(api.markOutcome).toHaveBeenCalledWith({ schoolId: "s2", visitId: "v2", drawId: "d1", outcome: "absent" });
  });

  it("present → handover (block shown) → Start sends the phone's id and block → the engine frame (Urdu form, name only after #n=)", async () => {
    window.localStorage.setItem("niete-assess-lang", "ur");
    let savedFirst = false;
    api.markOutcome.mockImplementation(async (args: any) => {
      savedFirst = JSON.stringify(window.localStorage).includes(args.clientSessionId);
      return { sessionId: "server-1" };
    });
    renderPage();
    await chooseSchool();
    await screen.findByText("ایان ٹیسٹ والا");
    fireEvent.click(within(screen.getByTestId("assess-child-d1")).getByRole("button", { name: "حاضر" }));
    const block = pickBlock([]);
    expect(await screen.findByTestId("assess-handover")).toBeInTheDocument();
    expect(screen.getByTestId("assess-handover-block")).toHaveTextContent(/./);
    expect(screen.getByTestId("assess-visit-bar")).toHaveTextContent("۰/۵");
    fireEvent.click(screen.getByRole("button", { name: "شروع" }));
    const frame = (await screen.findByTestId("assess-engine-frame")) as HTMLIFrameElement;
    const call = api.markOutcome.mock.calls[0][0];
    expect(call).toMatchObject({ schoolId: "s2", visitId: "v2", drawId: "d1", outcome: "present", block });
    expect(call.clientSessionId).toMatch(UUID);
    expect(savedFirst).toBe(true);
    const src = frame.getAttribute("src") as string;
    const [path, frag] = src.split("#");
    const q = new URL(path, "http://x").searchParams;
    expect(q.get("s")).toBe(call.clientSessionId);
    expect(q.get("form")).toBe("sa.coach.G3.A.ur");
    expect(q.get("block")).toBe(block);
    expect(q.get("embed")).toBe("1");
    expect(path).not.toMatch(/ایان|Ayan/);
    expect(frag).toBe(`n=${encodeURIComponent("ایان")}`);
  });

  it("the server's block for the child, when the answer names one, is the block the engine runs and the row shows", async () => {
    const mine = pickBlock([]);
    const theirs = mine === "B1" ? "B2" : "B1";
    api.markOutcome.mockResolvedValue({ sessionId: "server-1", block: theirs });
    await openList();
    const s1 = await startChild("d1");
    const frame = screen.getByTestId("assess-engine-frame") as HTMLIFrameElement;
    expect(new URL(frame.getAttribute("src") as string, "http://x").searchParams.get("block")).toBe(theirs);
    expect(api.markOutcome.mock.calls[0][0].block).toBe(mine);
    saDone(s1);
    await screen.findByTestId("assess-child-d2");
    expect(screen.getByTestId("assess-child-d1")).toHaveTextContent(BLOCK_EN[theirs]);
  });

  it("an answer with no block, or not a block, leaves the phone's block", async () => {
    const mine = pickBlock([]);
    api.markOutcome.mockResolvedValue({ sessionId: "server-1", block: "B9" });
    await openList();
    await startChild("d1");
    const frame = screen.getByTestId("assess-engine-frame") as HTMLIFrameElement;
    expect(new URL(frame.getAttribute("src") as string, "http://x").searchParams.get("block")).toBe(mine);
  });

  it("each child's block is shown on the row; the next child gets a different block; whole battery gives 'full'", async () => {
    await openList();
    const s1 = await startChild("d1");
    saDone(s1);
    await screen.findByTestId("assess-child-d2");
    const first = pickBlock([]);
    expect(screen.getByTestId("assess-child-d1")).toHaveTextContent(BLOCK_EN[first]);
    fireEvent.click(within(screen.getByTestId("assess-child-d2")).getByRole("button", { name: "Present" }));
    expect(await screen.findByTestId("assess-handover-block")).toHaveTextContent(BLOCK_EN[pickBlock([first])]);
    const toggle = screen.getByRole("checkbox", { name: /Whole battery/ });
    expect(toggle).not.toBeChecked();
    expect(screen.getByTestId("assess-handover")).toHaveTextContent("about 29 minutes");
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    const frame = await screen.findByTestId("assess-engine-frame");
    expect(new URL(frame.getAttribute("src") as string, "http://x").searchParams.get("block")).toBe("full");
    expect(api.markOutcome.mock.calls[1][0]).toMatchObject({ drawId: "d2", block: "full" });
  });

  it("a phone that reloads mid-visit takes the next block from the server's record of the visit, not from zero", async () => {
    const b1 = pickBlock([]);
    const b2 = pickBlock([b1]);
    const kids = [
      child(1, { status: "tested", sessionId: "srv-1", sessionStatus: "completed", sessionBlock: b1 }),
      child(2, { status: "tested", sessionId: "srv-2", sessionStatus: "completed", sessionBlock: b2 }),
      child(3), child(4), child(5),
    ];
    api.getList.mockResolvedValue({ list: { ...LIST, children: kids } });
    await openList();
    fireEvent.click(within(screen.getByTestId("assess-child-d3")).getByRole("button", { name: "Present" }));
    expect(await screen.findByTestId("assess-handover-block")).toHaveTextContent(BLOCK_EN[pickBlock([b1, b2])]);
  });

  it("sa:done goes straight back to the list: the child is done, with a toast", async () => {
    await openList();
    const s = await startChild();
    saDone("someone-else");
    expect(screen.getByTestId("assess-engine-frame")).toBeInTheDocument();
    saDone(s);
    const row = await screen.findByTestId("assess-child-d1");
    expect(row).toHaveTextContent("Done");
    expect(within(row).queryByRole("button", { name: "Present" })).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("Saved. Next child.");
    expect(screen.getByTestId("assess-visit-bar")).toHaveTextContent("1/5");
    expect(stored().finished.d1).toBe(s);
  });

  it("an engine frame that can no longer be read is not Done: back to the list, the row stays open, a note says it stopped", async () => {
    await openList();
    await startChild();
    const frame = screen.getByTestId("assess-engine-frame");
    Object.defineProperty(frame, "contentWindow", { configurable: true, get: () => ({ get location() { throw new Error("cross-origin"); } }) });
    fireEvent.load(frame);
    fireEvent.load(frame);
    const row = await screen.findByTestId("assess-child-d1");
    expect(row).not.toHaveTextContent("Done");
    expect(screen.getByTestId("assess-stopped")).toHaveTextContent("stopped before the end");
    // the note names the button the row really shows
    expect(within(row).getByRole("button", { name: "Continue" })).toBeInTheDocument();
    expect(screen.getByTestId("assess-stopped")).toHaveTextContent("Tap Continue");
    expect(stored().finished.d1).toBeUndefined();
    expect(screen.getByTestId("assess-visit-bar")).toHaveTextContent("0/5");
    fireEvent.click(screen.getByTestId("assess-end-visit"));
    const line = within(await screen.findByTestId("assess-summary")).getByTestId("summary-unfinished");
    expect(line).toHaveTextContent("Started, not finished");
    expect(line).toHaveTextContent("Ayan Testwala");
    expect(within(screen.getByTestId("assess-summary")).getByTestId("summary-done")).not.toHaveTextContent("Ayan");
  });

  it("a child the coach ended reads Stopped, not Done: no Continue, not counted done, listed as started and not finished", async () => {
    await openList();
    const s = await startChild();
    act(() => { window.dispatchEvent(new MessageEvent("message", { data: { type: "sa:done", s, reason: "coach_end" }, origin: window.location.origin })); });
    const row = await screen.findByTestId("assess-child-d1");
    expect(row).toHaveTextContent("Stopped");
    expect(row).not.toHaveTextContent("Done");
    expect(within(row).queryByRole("button", { name: "Continue" })).toBeNull();
    expect(screen.getByTestId("assess-visit-bar")).toHaveTextContent("0/5");
    fireEvent.click(screen.getByRole("button", { name: "End visit" }));
    const summary = await screen.findByTestId("assess-summary");
    expect(within(summary).getByTestId("summary-unfinished")).toHaveTextContent("Ayan Testwala");
    expect(within(summary).getByTestId("summary-done")).not.toHaveTextContent("Ayan");
  });

  it("the coach can end early with the corner hold", async () => {
    await openList();
    await startChild();
    const hold = screen.getByRole("button", { name: /End test/ });
    vi.useFakeTimers();
    fireEvent.pointerDown(hold);
    act(() => { vi.advanceTimersByTime(1000); });
    fireEvent.pointerUp(hold);
    act(() => { vi.advanceTimersByTime(3000); });
    expect(screen.getByTestId("assess-engine-frame")).toBeInTheDocument();
    fireEvent.pointerDown(hold);
    act(() => { vi.advanceTimersByTime(3100); });
    // the engine is asked to end the run; with no answer the page leaves it after 3 s
    act(() => { vi.advanceTimersByTime(3000); });
    vi.useRealTimers();
    expect(await screen.findByTestId("assess-child-d1")).toHaveTextContent("Stopped");
  });

  it("offline Present still opens the frame; the queued outcome is sent on 'online', in order, once", async () => {
    api.markOutcome.mockRejectedValueOnce(NET());
    await openList();
    const s = await startChild();
    expect(stored().queue).toHaveLength(1);
    expect(stored().queue[0]).toMatchObject({ drawId: "d1", outcome: "present", clientSessionId: s });
    saDone(s);
    await screen.findByTestId("assess-child-d1");
    expect(screen.getByTestId("assess-visit-bar")).toHaveTextContent("on phone");
    api.markOutcome.mockResolvedValue({});
    await act(async () => { window.dispatchEvent(new Event("online")); });
    await waitFor(() => expect(stored().queue).toHaveLength(0));
    expect(api.markOutcome).toHaveBeenCalledTimes(2);
    expect(api.markOutcome.mock.calls[1][0]).toMatchObject({ drawId: "d1", outcome: "present", clientSessionId: s });
  });

  it("a queued outcome the server turns down (4xx) is dropped and logged; 409 stays queued", async () => {
    api.markOutcome.mockRejectedValueOnce(NET()).mockRejectedValueOnce(NET());
    await openList();
    fireEvent.click(within(screen.getByTestId("assess-child-d1")).getByRole("button", { name: "Absent" }));
    await waitFor(() => expect(screen.queryByTestId("assess-child-d1")).toBeNull());
    fireEvent.click(within(screen.getByTestId("assess-child-d2")).getByRole("button", { name: "Refused" }));
    await waitFor(() => expect(stored().queue).toHaveLength(2));
    api.markOutcome.mockRejectedValueOnce({ response: { status: 409, data: {} } });
    await act(async () => { window.dispatchEvent(new Event("online")); });
    await waitFor(() => expect(api.markOutcome).toHaveBeenCalledTimes(3));
    expect(stored().queue).toHaveLength(2);
    api.markOutcome.mockRejectedValueOnce({ response: { status: 400, data: { reason: "invalid" } } }).mockResolvedValueOnce({});
    await act(async () => { window.dispatchEvent(new Event("online")); });
    await waitFor(() => expect(stored().queue).toHaveLength(0));
    expect(stored().refused).toEqual([expect.objectContaining({ drawId: "d1", outcome: "absent", status: 400 })]);
    expect(api.markOutcome.mock.calls[4][0]).toMatchObject({ drawId: "d2", outcome: "refused" });
  });

  it("queued outcomes are sent when the page loads", async () => {
    window.localStorage.setItem("assess:s9:2026-01-01", JSON.stringify({ queue: [{ qid: "q1", schoolId: "s9", visitId: null, drawId: "d9", outcome: "absent", at: 1 }] }));
    renderPage();
    await waitFor(() => expect(api.markOutcome).toHaveBeenCalledWith({ schoolId: "s9", visitId: null, drawId: "d9", outcome: "absent" }));
    await waitFor(() => expect(JSON.parse(window.localStorage.getItem("assess:s9:2026-01-01") as string).queue).toHaveLength(0));
  });

  it("absent offline moves the first alternate up on the phone", async () => {
    api.markOutcome.mockRejectedValueOnce(NET());
    await openList();
    fireEvent.click(within(screen.getByTestId("assess-child-d1")).getByRole("button", { name: "Absent" }));
    const promoted = await screen.findByTestId("assess-child-d6");
    expect(within(promoted).getByRole("button", { name: "Present" })).toBeInTheDocument();
    expect(screen.queryByTestId("assess-child-d1")).toBeNull();
    expect(screen.getByTestId("assess-alternates")).not.toHaveTextContent("Faraz");
    expect(stored().queue[0]).toMatchObject({ drawId: "d1", outcome: "absent" });
  });

  it("status polling: on phone → sending → sent", async () => {
    await openList();
    const s = await startChild();
    api.getStatus.mockResolvedValue({ session: { id: "server-1", status: "started", grade: 3, form: "sa.coach.G3.A.en" }, block: "B1", lastSeq: 3, tasksDone: [], audio: [] });
    saDone(s);
    await screen.findByTestId("assess-child-d1");
    await waitFor(() => expect(screen.getByTestId("assess-visit-bar")).toHaveTextContent("sending"));
    expect(api.getStatus).toHaveBeenCalledWith(s);
    api.getStatus.mockResolvedValue({ session: { id: "server-1", status: "completed", grade: 3, form: "sa.coach.G3.A.en" }, block: "B1", lastSeq: 9, tasksDone: ["t1"], audio: [] });
    // the 30 s poll also runs when the phone comes back online
    await act(async () => { window.dispatchEvent(new Event("online")); });
    await waitFor(() => expect(screen.getByTestId("assess-visit-bar")).toHaveTextContent("sent"));
    expect(screen.getByTestId("assess-visit-bar")).not.toHaveTextContent("sending");
  });

  it("answers in but recordings still on the phone: 'audio waiting', and the poll goes on until they arrive", async () => {
    await openList();
    const s = await startChild();
    const st = (audioWaiting: string[]) => ({ session: { id: "server-1", status: "completed", grade: 3, form: "sa.coach.G3.A.en" }, block: "B1", lastSeq: 9, tasksDone: ["ur.story"], audio: [], audioWaiting });
    api.getStatus.mockResolvedValue(st(["ur.story"]));
    saDone(s);
    await screen.findByTestId("assess-child-d1");
    await act(async () => { window.dispatchEvent(new Event("online")); });
    await waitFor(() => expect(screen.getByTestId("assess-visit-bar")).toHaveTextContent("audio waiting"));
    expect(screen.getByTestId("assess-visit-bar")).not.toHaveTextContent("sent");
    api.getStatus.mockResolvedValue(st([]));
    await act(async () => { window.dispatchEvent(new Event("online")); });
    await waitFor(() => expect(screen.getByTestId("assess-visit-bar")).toHaveTextContent("sent"));
    expect(screen.getByTestId("assess-visit-bar")).not.toHaveTextContent("audio waiting");
  });

  describe("draining a finished child's rows after the hand-back", () => {
    function drained() {
      act(() => { window.dispatchEvent(new MessageEvent("message", { data: { type: "sa:drained", sessions: [] }, origin: window.location.origin })); });
    }

    it("a finished child not yet sent: back online, a hidden drain frame runs the engine's sync; on sa:drained it goes and status is asked again", async () => {
      await openList();
      const s = await startChild();
      saDone(s);
      await screen.findByTestId("assess-child-d1");
      const before = api.getStatus.mock.calls.length;
      await act(async () => { window.dispatchEvent(new Event("online")); });
      const frame = await screen.findByTestId("assess-drain-frame");
      expect(frame.getAttribute("src")).toBe("/sa/play.html?drain=1&embed=1");
      expect(frame).toHaveAttribute("aria-hidden", "true");
      drained();
      await waitFor(() => expect(screen.queryByTestId("assess-drain-frame")).toBeNull());
      await waitFor(() => expect(api.getStatus.mock.calls.length).toBeGreaterThan(before));
    });

    it("no drain frame when nothing is waiting, or while a child's test is open", async () => {
      await openList();
      // the page's first drain (anything the phone holds) answers nothing held
      await screen.findByTestId("assess-drain-frame");
      drained();
      await waitFor(() => expect(screen.queryByTestId("assess-drain-frame")).toBeNull());
      await act(async () => { window.dispatchEvent(new Event("online")); });
      expect(screen.queryByTestId("assess-drain-frame")).toBeNull();
      const s = await startChild();
      await act(async () => { window.dispatchEvent(new Event("online")); });
      expect(screen.queryByTestId("assess-drain-frame")).toBeNull();
      expect(s).toBeTruthy();
    });

    it("sa:drained with rows left for a child keeps that child's chip on 'on phone'", async () => {
      await openList();
      const s = await startChild();
      saDone(s);
      await screen.findByTestId("assess-child-d1");
      await act(async () => { window.dispatchEvent(new Event("online")); });
      await screen.findByTestId("assess-drain-frame");
      act(() => { window.dispatchEvent(new MessageEvent("message", { data: { type: "sa:drained", sessions: [{ s, pending_events: 0, pending_audio: 2, state: "audio" }] }, origin: window.location.origin })); });
      await waitFor(() => expect(screen.queryByTestId("assess-drain-frame")).toBeNull());
      expect(screen.getByTestId("assess-visit-bar")).toHaveTextContent("on phone");
    });

    describe("sa_resend_unknown (bd-ehz254.37): a session the server never made", () => {
      const unknownDrain = (s: string) => act(() => {
        window.dispatchEvent(new MessageEvent("message", { data: { type: "sa:drained", sessions: [{ s, pending_events: 3, pending_audio: 2, state: "error", unknown: true }] }, origin: window.location.origin }));
      });
      const presentsFor = (s: string) => api.markOutcome.mock.calls.filter(([a]: any[]) => a.outcome === "present" && a.clientSessionId === s);

      it("ON: the child's Present goes again, once, with the phone's own session id", async () => {
        api.getSwitches.mockResolvedValue({ ...SWITCHES_OFF, resendUnknown: true });
        await openList();
        const s = await startChild();
        saDone(s);
        await screen.findByTestId("assess-child-d1");
        const sentBefore = presentsFor(s).length;
        await act(async () => { window.dispatchEvent(new Event("online")); });
        await screen.findByTestId("assess-drain-frame");
        unknownDrain(s);
        await waitFor(() => expect(screen.queryByTestId("assess-drain-frame")).toBeNull());
        await act(async () => { window.dispatchEvent(new Event("online")); });
        await waitFor(() => expect(presentsFor(s).length).toBe(sentBefore + 1));
        expect(presentsFor(s).pop()![0]).toMatchObject({ drawId: "d1", outcome: "present", clientSessionId: s });
        // a later drain saying the same queues nothing more
        if (screen.queryByTestId("assess-drain-frame")) unknownDrain(s);
        await act(async () => { window.dispatchEvent(new Event("online")); });
        expect(presentsFor(s).length).toBe(sentBefore + 1);
      });

      it("OFF (default): nothing is re-sent", async () => {
        await openList();
        const s = await startChild();
        saDone(s);
        await screen.findByTestId("assess-child-d1");
        const sentBefore = presentsFor(s).length;
        await act(async () => { window.dispatchEvent(new Event("online")); });
        await screen.findByTestId("assess-drain-frame");
        unknownDrain(s);
        await waitFor(() => expect(screen.queryByTestId("assess-drain-frame")).toBeNull());
        await act(async () => { window.dispatchEvent(new Event("online")); });
        expect(presentsFor(s).length).toBe(sentBefore);
      });
    });

    it("End visit while anything waits: the drain frame runs again, the summary says how many and offers 'Send later'", async () => {
      await openList();
      const s = await startChild();
      saDone(s);
      await screen.findByTestId("assess-child-d1");
      await act(async () => { window.dispatchEvent(new Event("online")); });
      await screen.findByTestId("assess-drain-frame");
      drained();
      await waitFor(() => expect(screen.queryByTestId("assess-drain-frame")).toBeNull());
      fireEvent.click(screen.getByRole("button", { name: "End visit" }));
      const summary = await screen.findByTestId("assess-summary");
      expect(screen.getByTestId("assess-drain-frame")).toBeInTheDocument();
      expect(summary).toHaveTextContent("1 not sent yet");
      fireEvent.click(within(summary).getByRole("button", { name: "Send later" }));
      expect(await screen.findByTestId("assess-school-s2")).toBeInTheDocument();
    });

    it("once in 30 s at most", async () => {
      await openList();
      const s = await startChild();
      saDone(s);
      await screen.findByTestId("assess-child-d1");
      await act(async () => { window.dispatchEvent(new Event("online")); });
      await screen.findByTestId("assess-drain-frame");
      drained();
      await waitFor(() => expect(screen.queryByTestId("assess-drain-frame")).toBeNull());
      await act(async () => { window.dispatchEvent(new Event("online")); });
      expect(screen.queryByTestId("assess-drain-frame")).toBeNull();
    });
  });

  it("a session the server has completed shows Done and counts as sent", async () => {
    api.getList.mockResolvedValue({ list: { ...LIST, children: [child(1, { status: "tested", sessionId: "x", sessionStatus: "completed" }), ...LIST.children.slice(1)] } });
    await openList();
    expect(screen.getByTestId("assess-child-d1")).toHaveTextContent("Done");
    expect(screen.getByTestId("assess-visit-bar")).toHaveTextContent("1/5");
    expect(screen.getByTestId("assess-visit-bar")).toHaveTextContent("sent");
  });

  it("after a reload the summary still names the server's absent and refused children, and the clock starts at the visit's first session", async () => {
    const kids = [
      child(1, { status: "tested", sessionId: "srv-1", sessionStatus: "completed", sessionStartedAt: new Date(Date.now() - 10 * 60 * 1000 - 5000).toISOString() }),
      child(2), child(3), child(4, { status: "refused" }), child(5, { status: "absent" }),
    ];
    api.getList.mockResolvedValue({ list: { ...LIST, children: kids } });
    await openList();
    fireEvent.click(screen.getByRole("button", { name: "End visit" }));
    const summary = await screen.findByTestId("assess-summary");
    expect(within(summary).getByTestId("summary-absent")).toHaveTextContent("Fiza Testwala");
    expect(within(summary).getByTestId("summary-refused")).toHaveTextContent("Esha Testwala");
    expect(within(summary).getByTestId("summary-done")).toHaveTextContent("Ayan Testwala");
    expect(summary).toHaveTextContent(/Total time 10:0\d/);
  });

  it("End visit shows the summary: done, absent, refused, time", async () => {
    const updated = { ...LIST, children: [child(2), child(3), child(4), child(5), child(6)], alternates: [child(7)] };
    api.markOutcome.mockResolvedValueOnce({ list: updated });
    await openList();
    fireEvent.click(within(screen.getByTestId("assess-child-d1")).getByRole("button", { name: "Absent" }));
    await screen.findByTestId("assess-child-d6");
    fireEvent.click(screen.getByRole("button", { name: "End visit" }));
    const summary = await screen.findByTestId("assess-summary");
    expect(within(summary).getByTestId("summary-absent")).toHaveTextContent("Ayan Testwala");
    expect(within(summary).getByTestId("summary-done")).toHaveTextContent("None");
    expect(summary).toHaveTextContent("Total time 00:00");
    expect(summary).toHaveTextContent("0 not sent yet");
  });

  it("the visit bar counts the five children to test, not an absent row the server keeps on the list", async () => {
    const updated = { ...LIST, children: [{ ...child(1), status: "absent" }, child(2), child(3), child(4), child(5), child(6)], alternates: [child(7)] };
    api.markOutcome.mockResolvedValueOnce({ list: updated });
    await openList();
    fireEvent.click(within(screen.getByTestId("assess-child-d1")).getByRole("button", { name: "Absent" }));
    await screen.findByTestId("assess-child-d6");
    expect(screen.getByTestId("assess-visit-bar")).toHaveTextContent("0/5");
  });

  it("the summary's 'Started, not finished' also names a child the server has open from an earlier run", async () => {
    api.getList.mockResolvedValue({ list: { ...LIST, children: [{ ...child(1), sessionId: "srv-1", sessionStatus: "in_progress" }, child(2), child(3), child(4), child(5)] } });
    await openList();
    fireEvent.click(screen.getByRole("button", { name: "End visit" }));
    const summary = await screen.findByTestId("assess-summary");
    expect(within(summary).getByTestId("summary-unfinished")).toHaveTextContent("Ayan Testwala");
  });

  it("the server's list problems are plain messages", async () => {
    api.getList.mockRejectedValue({ response: { status: 409, data: { reason: "no_class_list" } } });
    renderPage();
    await chooseSchool();
    expect(await screen.findByText(/no class list/i)).toBeInTheDocument();
  });

  it("offline: the last list for this visit is shown with a note", async () => {
    const first = await openList();
    first.unmount();
    api.getList.mockRejectedValue(new Error("Network Error"));
    renderPage();
    fireEvent.click(await screen.findByTestId("assess-school-s2"));
    expect(screen.queryByTestId("assess-preflight")).toBeNull();
    expect(await screen.findByText("Ayan Testwala")).toBeInTheDocument();
    expect(screen.getByText(/offline — showing saved list/i)).toBeInTheDocument();
  });

  it("Urdu: right-to-left, the Urdu name when there is one", async () => {
    window.localStorage.setItem("niete-assess-lang", "ur");
    const { container } = renderPage();
    await chooseSchool();
    expect(await screen.findByText("ایان ٹیسٹ والا")).toBeInTheDocument();
    expect(screen.getByText("Bilal Testwala")).toBeInTheDocument();
    expect(container.querySelector('[dir="rtl"]')).not.toBeNull();
  });

  describe("pre-flight card", () => {
    let track: { stop: ReturnType<typeof vi.fn> };
    let gum: ReturnType<typeof vi.fn>;
    let started: string[];
    let playSpy: { mockRestore: () => void };
    const realMedia = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");

    class FakeAudioContext {
      currentTime = 0;
      destination = {};
      createAnalyser() { return { fftSize: 1024, getByteTimeDomainData: (b: Uint8Array) => b.fill(128 + 64) }; }
      createMediaStreamSource() { return { connect: vi.fn() }; }
      createOscillator() {
        const o: any = { frequency: { value: 0 }, connect: vi.fn(), start: () => started.push("osc"), stop: vi.fn(), onended: null };
        return o;
      }
      createGain() { return { gain: { value: 1 }, connect: vi.fn() }; }
      close() { return Promise.resolve(); }
    }
    class FakeRecorder {
      static isTypeSupported = () => true;
      state = "inactive";
      ondataavailable: ((e: any) => void) | null = null;
      onstop: (() => void) | null = null;
      constructor(public stream: unknown, public opts?: { mimeType?: string }) {}
      start() { this.state = "recording"; started.push(`rec:${this.opts?.mimeType}`); }
      stop() { this.state = "inactive"; this.ondataavailable?.({ data: new Blob(["x"], { type: "audio/webm" }) }); this.onstop?.(); }
    }

    beforeEach(() => {
      started = [];
      track = { stop: vi.fn() };
      gum = vi.fn().mockResolvedValue({ getTracks: () => [track] });
      Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: gum } });
      vi.stubGlobal("AudioContext", FakeAudioContext);
      vi.stubGlobal("MediaRecorder", FakeRecorder);
      (URL as any).createObjectURL = vi.fn(() => "blob:mic");
      (URL as any).revokeObjectURL = vi.fn();
      playSpy = vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function play() { started.push("play"); return Promise.resolve(); });
    });
    afterEach(() => {
      vi.unstubAllGlobals();
      playSpy.mockRestore();
      if (realMedia) Object.defineProperty(navigator, "mediaDevices", realMedia);
      else delete (navigator as any).mediaDevices;
    });

    it("shows once per visit, before the list; Ready continues; Check again reopens it", async () => {
      const first = renderPage();
      fireEvent.click(await screen.findByTestId("assess-school-s2"));
      const card = await screen.findByTestId("assess-preflight");
      expect(card).toHaveTextContent("airplane mode");
      expect(card).toHaveTextContent("screen timeout to 10 minutes");
      expect(card).toHaveTextContent("Headphones in");
      expect(screen.queryByText("Ayan Testwala")).toBeNull();
      fireEvent.click(within(card).getByRole("button", { name: /Play a sound/ }));
      expect(started).toContain("osc");
      fireEvent.click(screen.getByRole("button", { name: "Ready" }));
      await screen.findByText("Ayan Testwala");
      expect(stored().preflight.at).toEqual(expect.any(Number));
      first.unmount();
      renderPage();
      fireEvent.click(await screen.findByTestId("assess-school-s2"));
      await screen.findByText("Ayan Testwala");
      expect(screen.queryByTestId("assess-preflight")).toBeNull();
      fireEvent.click(screen.getByTestId("assess-check-again"));
      expect(await screen.findByTestId("assess-preflight")).toBeInTheDocument();
    });

    it("the microphone check: level, 2 s recorded and played back, 'I heard it' keeps mic_ok and the peak RMS", async () => {
      renderPage();
      fireEvent.click(await screen.findByTestId("assess-school-s2"));
      const check = await screen.findByRole("button", { name: /Check the microphone/ });
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
      fireEvent.click(check);
      await act(async () => { await Promise.resolve(); });
      expect(gum).toHaveBeenCalledWith({ audio: true });
      await act(async () => { await vi.advanceTimersByTimeAsync(200); });
      expect(Number(screen.getByTestId("assess-mic-level").getAttribute("aria-valuenow"))).toBeGreaterThan(0);
      expect(started).toContain("rec:audio/webm;codecs=opus");
      await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
      vi.useRealTimers();
      expect(started).toContain("play");
      expect(track.stop).toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "I heard it" }));
      expect(screen.getByTestId("assess-mic-ok")).toBeInTheDocument();
      const saved = JSON.parse(window.localStorage.getItem("sa:mic_ok") as string);
      expect(saved).toEqual({ mic_ok: true, mic_rms: 0.5, at: expect.any(Number) });
      fireEvent.click(screen.getByRole("button", { name: "Ready" }));
      await screen.findByText("Ayan Testwala");
      expect(stored().preflight.mic).toEqual(saved);
    });

    it("a blocked microphone shows how to allow it, keeps mic_ok false, and the coach can go on", async () => {
      gum.mockRejectedValue(Object.assign(new Error("denied"), { name: "NotAllowedError" }));
      renderPage();
      fireEvent.click(await screen.findByTestId("assess-school-s2"));
      fireEvent.click(await screen.findByRole("button", { name: /Check the microphone/ }));
      expect(await screen.findByTestId("assess-mic-denied")).toHaveTextContent(/Chrome.*Microphone.*Allow/);
      expect(JSON.parse(window.localStorage.getItem("sa:mic_ok") as string)).toMatchObject({ mic_ok: false, mic_rms: 0 });
      fireEvent.click(screen.getByRole("button", { name: "Ready" }));
      await screen.findByText("Ayan Testwala");
      expect(stored().preflight.mic).toMatchObject({ mic_ok: false });
    });
    it("a mic result left from an earlier visit is cleared when the card opens; Ready with no check stamps mic_ok false", async () => {
      window.localStorage.setItem("sa:mic_ok", JSON.stringify({ mic_ok: true, mic_rms: 0.9, at: 1 }));
      renderPage();
      fireEvent.click(await screen.findByTestId("assess-school-s2"));
      await screen.findByTestId("assess-preflight");
      expect(window.localStorage.getItem("sa:mic_ok")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Ready" }));
      await screen.findByText("Ayan Testwala");
      expect(JSON.parse(window.localStorage.getItem("sa:mic_ok") as string)).toMatchObject({ mic_ok: false, mic_rms: 0 });
      expect(stored().preflight.mic).toMatchObject({ mic_ok: false });
    });
  });

  describe("open on another phone", () => {
    it("mints a link for the server's session: QR, Child number, t= token, no name and no #n=", async () => {
      api.markOutcome.mockResolvedValue({ sessionId: "server-1" });
      await openList();
      fireEvent.click(within(screen.getByTestId("assess-child-d1")).getByRole("button", { name: "Present" }));
      await screen.findByTestId("assess-handover");
      fireEvent.click(screen.getByRole("button", { name: /Open on another phone/ }));
      const url = (await screen.findByTestId("assess-link-url")) as HTMLInputElement;
      expect(api.mintLink).toHaveBeenCalledWith("server-1");
      expect(api.markOutcome.mock.calls[0][0]).toMatchObject({ drawId: "d1", outcome: "present" });
      const link = new URL(url.value);
      expect(link.origin).toBe(window.location.origin);
      expect(link.pathname).toBe("/sa/play.html");
      expect(link.searchParams.get("s")).toBe("server-1");
      expect(link.searchParams.get("t")).toBe("tok-123");
      expect(link.searchParams.get("form")).toBe("sa.coach.G3.A.en");
      expect(link.searchParams.get("mode")).toBe("proctored");
      expect(link.searchParams.get("block")).toBe(pickBlock([]));
      expect(url.value).not.toContain("#");
      expect(url.value).not.toMatch(/Ayan|Testwala|n=/);
      const screenText = screen.getByTestId("assess-other-phone").textContent as string;
      expect(screenText).toContain("Child 1");
      expect(screenText).not.toMatch(/Ayan|Testwala/);
      const qr = screen.getByTestId("assess-qr");
      expect(Number(qr.getAttribute("width"))).toBeGreaterThanOrEqual(240);
      expect(qr.querySelector("path")?.getAttribute("fill")).toBe("#000");
      expect(screen.getByText("Link works for 1 hour")).toBeInTheDocument();
    });

    it("is disabled until the queued Present reaches the server", async () => {
      api.markOutcome.mockRejectedValueOnce(NET());
      api.getStatus.mockRejectedValue(NET());
      await openList();
      fireEvent.click(within(screen.getByTestId("assess-child-d1")).getByRole("button", { name: "Present" }));
      await screen.findByTestId("assess-handover");
      fireEvent.click(screen.getByTestId("assess-other-d1"));
      await waitFor(() => expect(screen.getByTestId("assess-other-d1")).toBeDisabled());
      expect(screen.getByText("Needs the internet once")).toBeInTheDocument();
      expect(api.mintLink).not.toHaveBeenCalled();
      expect(stored().queue[0]).toMatchObject({ drawId: "d1", outcome: "present" });
      api.markOutcome.mockResolvedValue({ sessionId: "server-9" });
      await act(async () => { window.dispatchEvent(new Event("online")); });
      await waitFor(() => expect(screen.getByTestId("assess-other-d1")).not.toBeDisabled());
      expect(stored().sessions.d1.serverId).toBe("server-9");
      fireEvent.click(screen.getByTestId("assess-other-d1"));
      await screen.findByTestId("assess-link-url");
      expect(api.mintLink).toHaveBeenCalledWith("server-9");
    });

    it("Done marks the child 'On another phone'; the row can show the link again; completed on the server → Done, sent", async () => {
      api.markOutcome.mockResolvedValue({ sessionId: "server-1" });
      await openList();
      fireEvent.click(within(screen.getByTestId("assess-child-d1")).getByRole("button", { name: "Present" }));
      fireEvent.click(await screen.findByTestId("assess-other-d1"));
      await screen.findByTestId("assess-link-url");
      fireEvent.click(screen.getByRole("button", { name: "Done" }));
      const row = await screen.findByTestId("assess-child-d1");
      expect(row).toHaveTextContent("On another phone");
      expect(stored().elsewhere.d1).toBe("server-1");
      expect(screen.getByTestId("assess-visit-bar")).toHaveTextContent("Ayan · on another phone");
      expect(within(row).getByTestId("assess-other-d1")).not.toBeDisabled();
      api.getStatus.mockResolvedValue({ session: { id: "server-1", status: "completed", grade: 3, form: "sa.coach.G3.A.en" }, block: "B1", lastSeq: 9, tasksDone: ["t1"], audio: [] });
      await act(async () => { window.dispatchEvent(new Event("online")); });
      await waitFor(() => expect(screen.getByTestId("assess-child-d1")).toHaveTextContent("Done"));
      expect(screen.getByTestId("assess-visit-bar")).toHaveTextContent("1/5");
      expect(screen.getByTestId("assess-visit-bar")).toHaveTextContent("Ayan · sent");
    });
  });

  describe("from the screenshot walk", () => {
    it("the toast sits above the tab bar, lets taps through, and goes after 2.5 s", async () => {
      await openList();
      const s = await startChild();
      vi.useFakeTimers({ shouldAdvanceTime: true });
      saDone(s);
      const toast = await screen.findByRole("status");
      expect(toast.className).toContain("pointer-events-none");
      expect(toast.className).not.toMatch(/(^|\s)bottom-4(\s|$)/);
      expect(toast.className).toMatch(/bottom-(16|20|\[calc)/);
      act(() => { vi.advanceTimersByTime(2600); });
      expect(screen.queryByRole("status")).toBeNull();
    });

    it("Ready, Start / Open on another phone and Done stand in a sticky action bar", async () => {
      api.markOutcome.mockResolvedValue({ sessionId: "server-1" });
      renderPage();
      fireEvent.click(await screen.findByTestId("assess-school-s2"));
      const pre = await screen.findByTestId("assess-actions");
      expect(pre.className).toContain("sticky");
      expect(within(pre).getByTestId("assess-preflight-ready")).toBeInTheDocument();
      fireEvent.click(within(pre).getByTestId("assess-preflight-ready"));
      await screen.findByText("Ayan Testwala");
      fireEvent.click(within(screen.getByTestId("assess-child-d1")).getByRole("button", { name: "Present" }));
      const hand = await screen.findByTestId("assess-actions");
      expect(within(hand).getByRole("button", { name: "Start" })).toBeInTheDocument();
      expect(within(hand).getByTestId("assess-other-d1")).toBeInTheDocument();
      fireEvent.click(within(hand).getByTestId("assess-other-d1"));
      await screen.findByTestId("assess-link-url");
      expect(within(screen.getByTestId("assess-actions")).getByRole("button", { name: "Done" })).toBeInTheDocument();
    });

    it("Urdu: the page root is right-to-left, and button pairs are flex rows (they mirror; .grid is forced LTR)", async () => {
      window.localStorage.setItem("niete-assess-lang", "ur");
      renderPage();
      await chooseSchool();
      await screen.findByText("ایان ٹیسٹ والا");
      expect(screen.getByTestId("assess-root")).toHaveAttribute("dir", "rtl");
      const pair = within(screen.getByTestId("assess-child-d2")).getByRole("button", { name: "غیر حاضر" }).parentElement as HTMLElement;
      expect(pair.className).not.toMatch(/(^|\s)grid(\s|$)/);
      expect(pair.className).toContain("flex");
    });

    it("English: the page root is left-to-right", async () => {
      renderPage();
      await screen.findByTestId("assess-school-s2");
      expect(screen.getByTestId("assess-root")).toHaveAttribute("dir", "ltr");
    });

    it.each([["en", "On another phone", "Ayan Testwala"], ["ur", "دوسرے فون پر", "ایان ٹیسٹ والا"]])(
      "%s: the summary names the children sent to another phone", async (lang, label, name) => {
        window.localStorage.setItem("niete-assess-lang", lang);
        api.markOutcome.mockResolvedValue({ sessionId: "server-1" });
        renderPage();
        await chooseSchool();
        await screen.findByText(name);
        const present = within(screen.getByTestId("assess-child-d1")).getAllByRole("button")[0];
        fireEvent.click(present);
        fireEvent.click(await screen.findByTestId("assess-other-d1"));
        await screen.findByTestId("assess-link-url");
        fireEvent.click(within(screen.getByTestId("assess-actions")).getAllByRole("button").at(-1) as HTMLElement);
        await screen.findByTestId("assess-child-d1");
        fireEvent.click(screen.getByTestId("assess-end-visit"));
        const line = within(await screen.findByTestId("assess-summary")).getByTestId("summary-other");
        expect(line).toHaveTextContent(label);
        expect(line).toHaveTextContent(name);
      },
    );
  });

  describe("the tester's round (switches)", () => {
    it("sa_handback_v2: after the battery's end the hold reads Next child, and the child is Done, not Stopped", async () => {
      api.getSwitches.mockResolvedValue({ ...SWITCHES_OFF, handbackV2: true });
      await openList();
      const s = await startChild("d1");
      act(() => { window.dispatchEvent(new MessageEvent("message", { data: { type: "sa:battery_end", s }, origin: window.location.origin })); });
      // Next child waits for the last recording's upload
      act(() => { window.dispatchEvent(new MessageEvent("message", { data: { type: "sa:audio_saved", s, pending_audio: 0, state: "synced" }, origin: window.location.origin })); });
      const hold = await screen.findByRole("button", { name: /Next child \(coach\)/ });
      vi.useFakeTimers();
      fireEvent.pointerDown(hold);
      act(() => { vi.advanceTimersByTime(3100); });
      vi.useRealTimers();
      const row = await screen.findByTestId("assess-child-d1");
      expect(row).toHaveTextContent("Done");
      expect(row).not.toHaveTextContent("Stopped");
    });

    it("sa_voice_gate_v2: a child the engine refused (voice not ready) is not Stopped: the hold leaves the row open with Continue and a note", async () => {
      api.getSwitches.mockResolvedValue({ ...SWITCHES_OFF, voiceGateV2: true });
      await openList();
      const s = await startChild("d1");
      await waitFor(() => expect(api.getSwitches).toHaveBeenCalled());
      act(() => { window.dispatchEvent(new MessageEvent("message", { data: { type: "sa:refused", s, reason: "voice" }, origin: window.location.origin })); });
      const hold = screen.getByRole("button", { name: /End test/ });
      vi.useFakeTimers();
      fireEvent.pointerDown(hold);
      act(() => { vi.advanceTimersByTime(3100); });
      vi.useRealTimers();
      const row = await screen.findByTestId("assess-child-d1");
      expect(row).not.toHaveTextContent("Stopped");
      expect(row).not.toHaveTextContent("Done");
      expect(within(row).getByRole("button", { name: "Continue" })).toBeInTheDocument();
      expect(screen.getByTestId("assess-voice-not-ready")).toHaveTextContent("voice was not ready for Ayan");
      expect(screen.getByTestId("assess-voice-not-ready")).toHaveTextContent("Tap Continue");
      expect(stored().stopped?.d1).toBeUndefined();
      // Continue re-opens the same child's card
      fireEvent.click(within(row).getByRole("button", { name: "Continue" }));
      expect(await screen.findByTestId("assess-handover")).toBeInTheDocument();
    });

    it("sa_voice_gate_v2 in Urdu: the note", async () => {
      window.localStorage.setItem("niete-assess-lang", "ur");
      api.getSwitches.mockResolvedValue({ ...SWITCHES_OFF, voiceGateV2: true });
      renderPage();
      await chooseSchool();
      fireEvent.click(within(await screen.findByTestId("assess-child-d1")).getByRole("button", { name: "حاضر" }));
      fireEvent.click(await screen.findByRole("button", { name: "شروع" }));
      const frame = (await screen.findByTestId("assess-engine-frame")) as HTMLIFrameElement;
      const s = new URL(frame.getAttribute("src") as string, "http://x").searchParams.get("s") as string;
      await waitFor(() => expect(api.getSwitches).toHaveBeenCalled());
      act(() => { window.dispatchEvent(new MessageEvent("message", { data: { type: "sa:refused", s, reason: "voice" }, origin: window.location.origin })); });
      vi.useFakeTimers();
      fireEvent.pointerDown(screen.getByRole("button", { name: /جائزہ ختم/ }));
      act(() => { vi.advanceTimersByTime(3100); });
      vi.useRealTimers();
      expect(await screen.findByTestId("assess-voice-not-ready")).toHaveTextContent("آواز تیار نہیں تھی");
    });

    it("sa_mic_required: Ready waits for the microphone; going on without it badges the child No mic", async () => {
      api.getSwitches.mockResolvedValue({ ...SWITCHES_OFF, micRequired: true });
      Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: () => Promise.reject(new Error("NotAllowedError")) } });
      try {
        renderPage();
        fireEvent.click(await screen.findByTestId("assess-school-s2"));
        const ready = await screen.findByTestId("assess-preflight-ready");
        await waitFor(() => expect(ready).toBeDisabled());
        fireEvent.click(screen.getByRole("button", { name: /Check the microphone/ }));
        fireEvent.click(await screen.findByTestId("assess-mic-skip"));
        fireEvent.click(ready);
        await screen.findByText("Ayan Testwala");
        const s = await startChild("d1");
        saDone(s);
        expect(await screen.findByTestId("assess-child-d1")).toHaveTextContent("No mic");
        expect(screen.getByTestId("assess-child-d2")).not.toHaveTextContent("No mic");
      } finally {
        delete (navigator as any).mediaDevices;
      }
    });

    it("sa_r8_ios_mic: the pre-flight makes its AudioContext inside the tap (the switch reaches the card)", async () => {
      api.getSwitches.mockResolvedValue({ ...SWITCHES_OFF, iosMic: true });
      const order: string[] = [];
      (window as any).AudioContext = class { state = "suspended"; constructor() { order.push("ctx"); } resume() { return Promise.resolve(); } close() { return Promise.resolve(); } };
      Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: () => { order.push("gum"); return new Promise(() => {}); } } });
      try {
        renderPage();
        fireEvent.click(await screen.findByTestId("assess-school-s2"));
        await screen.findByTestId("assess-preflight-ready");
        await waitFor(() => expect(api.getSwitches).toHaveBeenCalled());
        await act(async () => { await Promise.resolve(); });
        fireEvent.click(screen.getByRole("button", { name: /Check the microphone/ }));
        expect(order).toEqual(["ctx", "gum"]);
      } finally {
        delete (navigator as any).mediaDevices;
        delete (window as any).AudioContext;
      }
    });

    it("switches unreadable: today's page", async () => {
      api.getSwitches.mockRejectedValue(NET());
      await openList();
      const s = await startChild("d1");
      act(() => { window.dispatchEvent(new MessageEvent("message", { data: { type: "sa:battery_end", s }, origin: window.location.origin })); });
      expect(screen.getByRole("button", { name: /End test/ })).toBeInTheDocument();
    });
  });

  describe("Add a child on the spot (sa_add_child)", () => {
    const withAdd = (extra: any = {}) => api.getSwitches.mockResolvedValue({ ...SWITCHES_OFF, addChild: true, ...extra });

    it("OFF: no Add a child button", async () => {
      await openList();
      expect(screen.queryByTestId("assess-add-child")).toBeNull();
    });

    // A Gilgit-Baltistan school with nobody on its roster for the grade: the server cannot draw a list (no_class_list),
    // says the first child added opens it (addOpens), and the page shows Add a child under the message.
    it("RED on the base: ON at a GB school with no class list: the message stays and Add a child seats the first child", async () => {
      withAdd();
      api.getList.mockRejectedValue({ response: { status: 409, data: { reason: "no_class_list", addOpens: true } } });
      const added = child(1, { firstName: "Zara", name: "Zara Testwala", nameUr: null, firstNameUr: null, childNo: 1 });
      api.addChild.mockResolvedValue({ list: { ...LIST, children: [added], alternates: [] } });
      renderPage();
      await chooseSchool();
      expect(await screen.findByText(/no class list/i)).toBeInTheDocument();
      fireEvent.click(screen.getByTestId("assess-add-child"));
      const form = screen.getByTestId("assess-add-child-form");
      expect((within(form).getByLabelText("Grade") as HTMLSelectElement).value).toBe("3");
      fireEvent.change(within(form).getByLabelText("First name"), { target: { value: "Zara" } });
      fireEvent.click(within(form).getByRole("button", { name: "Add to the list" }));
      expect(await screen.findByText("Zara Testwala")).toBeInTheDocument();
      expect(screen.queryByText(/no class list/i)).toBeNull();
      expect(api.addChild.mock.calls[0][0]).toMatchObject({ schoolId: "s2", visitId: "v2", grade: 3, firstName: "Zara" });
      // the child is on the list like any other: Present is there
      expect(within(screen.getByTestId("assess-child-d1")).getByRole("button", { name: "Present" })).toBeInTheDocument();
    });

    it("RED on the base: ON with every grade, at a GB school with no class list: the picked grade is the child's and the list's", async () => {
      withAdd({ allGrades: true });
      api.getList.mockRejectedValue({ response: { status: 409, data: { reason: "no_class_list", addOpens: true } } });
      api.addChild.mockResolvedValue({ list: { ...LIST, grade: 4, children: [child(1, { grade: 4 })], alternates: [] } });
      renderPage();
      fireEvent.click(await screen.findByTestId("assess-school-s2"));
      fireEvent.click(within(await screen.findByTestId("assess-grade-choice")).getByRole("button", { name: "Grade 4" }));
      fireEvent.click(await screen.findByTestId("assess-preflight-ready"));
      await screen.findByText(/no class list/i);
      fireEvent.click(screen.getByTestId("assess-add-child"));
      const form = screen.getByTestId("assess-add-child-form");
      expect((within(form).getByLabelText("Grade") as HTMLSelectElement).value).toBe("4");
      fireEvent.change(within(form).getByLabelText("First name"), { target: { value: "Zara" } });
      fireEvent.click(within(form).getByRole("button", { name: "Add to the list" }));
      await waitFor(() => expect(api.addChild).toHaveBeenCalled());
      expect(api.addChild.mock.calls[0][0]).toMatchObject({ grade: 4, listGrade: 4 });
    });

    // An ICT school: the server's answer carries no addOpens, so the page is sandbox's, the message and nothing else.
    it("RED on the second review's head: ON at an ICT school with no class list (no addOpens): the message only, as on sandbox", async () => {
      withAdd();
      api.getList.mockRejectedValue({ response: { status: 400, data: { reason: "no_class_list" } } });
      renderPage();
      await chooseSchool();
      expect(await screen.findByText(/no class list/i)).toBeInTheDocument();
      expect(screen.queryByTestId("assess-add-child")).toBeNull();
    });

    it("OFF at a school with no class list: the message only, no Add a child", async () => {
      api.getList.mockRejectedValue({ response: { status: 409, data: { reason: "no_class_list" } } });
      renderPage();
      await chooseSchool();
      expect(await screen.findByText(/no class list/i)).toBeInTheDocument();
      expect(screen.queryByTestId("assess-add-child")).toBeNull();
    });

    // A Gilgit-Baltistan school on the coach's second visit: every child on the roster was tested on the first, so the
    // draw has nobody left (frame_exhausted), and the server says that "Add a child" opens the list there (addOpens).
    it("RED on the head before this fix: ON, frame_exhausted where the server says Add opens the list: Add a child seats the first child", async () => {
      withAdd();
      api.getList.mockRejectedValue({ response: { status: 400, data: { reason: "frame_exhausted", addOpens: true } } });
      const added = child(1, { firstName: "Sana", name: "Sana Testwala", nameUr: null, firstNameUr: null, childNo: 1 });
      api.addChild.mockResolvedValue({ list: { ...LIST, children: [added], alternates: [] } });
      renderPage();
      await chooseSchool();
      expect(await screen.findByText(/has been tested/)).toBeInTheDocument();
      fireEvent.click(screen.getByTestId("assess-add-child"));
      const form = screen.getByTestId("assess-add-child-form");
      fireEvent.change(within(form).getByLabelText("First name"), { target: { value: "Sana" } });
      fireEvent.click(within(form).getByRole("button", { name: "Add to the list" }));
      expect(await screen.findByText("Sana Testwala")).toBeInTheDocument();
      expect(screen.queryByText(/has been tested/)).toBeNull();
    });

    it.each(["frame_exhausted", "not_found"])("ON, %s: the message only (the server lists first there), no Add a child", async (reason) => {
      withAdd();
      api.getList.mockRejectedValue({ response: { status: 409, data: { reason } } });
      renderPage();
      await chooseSchool();
      await screen.findByText(reason === "frame_exhausted" ? /has been tested/ : /not on your list/);
      expect(screen.queryByTestId("assess-add-child")).toBeNull();
    });

    it("ON: first name, grade (the list's, 3 or 5), section; Add puts the child on the list the server sends back", async () => {
      withAdd();
      const added = child(8, { firstName: "Zara", name: "Zara Testwala" });
      api.addChild.mockResolvedValue({ list: { ...LIST, children: [...LIST.children, added] } });
      await openList();
      fireEvent.click(screen.getByTestId("assess-add-child"));
      const form = screen.getByTestId("assess-add-child-form");
      const grade = within(form).getByLabelText("Grade") as HTMLSelectElement;
      expect(grade.value).toBe("3");
      expect([...grade.options].map((o) => o.value)).toEqual(["3", "5"]);
      fireEvent.change(within(form).getByLabelText("First name"), { target: { value: "Zara" } });
      fireEvent.change(within(form).getByLabelText("Section (optional)"), { target: { value: "b" } });
      fireEvent.click(within(form).getByRole("button", { name: "Add to the list" }));
      await screen.findByText("Zara Testwala");
      const args = api.addChild.mock.calls[0][0];
      expect(args).toMatchObject({ schoolId: "s2", visitId: "v2", grade: 3, firstName: "Zara", section: "b" });
      expect(args.clientChildId).toMatch(UUID);
      expect(screen.queryByTestId("assess-add-child-form")).toBeNull();
    });

    it("ON: an added child shows the number the server gives (next after the alternates), and nobody else's changes", async () => {
      withAdd();
      const added = child(8, { firstName: "Iqra", name: "Iqra Testwala", section: "A" });
      api.getList.mockResolvedValue({ list: { ...LIST, children: [...LIST.children, added] } });
      await openList();
      await screen.findByText("Iqra Testwala");
      expect(within(screen.getByTestId("assess-child-d8")).getByText("8")).toBeInTheDocument();
      [1, 2, 3, 4, 5].forEach((n) => expect(within(screen.getByTestId(`assess-child-d${n}`)).getByText(String(n))).toBeInTheDocument());
    });

    it("OFF: the list keeps numbering by place", async () => {
      api.getList.mockResolvedValue({ list: { ...LIST, children: [...LIST.children, child(8)] } });
      await openList();
      expect(within(screen.getByTestId("assess-child-d8")).getByText("6")).toBeInTheDocument();
    });

    it("ON: a refusal keeps the form and says so; an empty name is not sent", async () => {
      withAdd();
      api.addChild.mockRejectedValue(Object.assign(new Error("bad"), { response: { status: 400, data: { reason: "bad_name" } } }));
      await openList();
      fireEvent.click(screen.getByTestId("assess-add-child"));
      const form = screen.getByTestId("assess-add-child-form");
      fireEvent.click(within(form).getByRole("button", { name: "Add to the list" }));
      expect(api.addChild).not.toHaveBeenCalled();
      fireEvent.change(within(form).getByLabelText("First name"), { target: { value: "Zara" } });
      fireEvent.click(within(form).getByRole("button", { name: "Add to the list" }));
      expect(await within(form).findByRole("alert")).toHaveTextContent("Could not add the child");
    });

    it("ON with every grade: Grade 1–5, the list's grade chosen and sent as listGrade", async () => {
      withAdd({ allGrades: true });
      api.addChild.mockResolvedValue({ list: LIST });
      renderPage();
      fireEvent.click(await screen.findByTestId("assess-school-s2"));
      fireEvent.click(within(await screen.findByTestId("assess-grade-choice")).getByRole("button", { name: "Grade 4" }));
      fireEvent.click(await screen.findByTestId("assess-preflight-ready"));
      await screen.findByText("Ayan Testwala");
      fireEvent.click(screen.getByTestId("assess-add-child"));
      const form = screen.getByTestId("assess-add-child-form");
      const grade = within(form).getByLabelText("Grade") as HTMLSelectElement;
      expect([...grade.options].map((o) => o.value)).toEqual(["1", "2", "3", "4", "5"]);
      expect(grade.value).toBe("4");
      fireEvent.change(within(form).getByLabelText("First name"), { target: { value: "Zara" } });
      fireEvent.click(within(form).getByRole("button", { name: "Add to the list" }));
      await waitFor(() => expect(api.addChild).toHaveBeenCalled());
      expect(api.addChild.mock.calls[0][0]).toMatchObject({ grade: 4, listGrade: 4 });
    });

    it("Urdu labels", async () => {
      withAdd();
      window.localStorage.setItem("niete-assess-lang", "ur");
      renderPage();
      fireEvent.click(await screen.findByTestId("assess-school-s2"));
      fireEvent.click(await screen.findByTestId("assess-preflight-ready"));
      fireEvent.click(await screen.findByTestId("assess-add-child"));
      const form = screen.getByTestId("assess-add-child-form");
      expect(within(form).getByLabelText("پہلا نام")).toBeInTheDocument();
      expect(within(form).getByRole("button", { name: "فہرست میں شامل کریں" })).toBeInTheDocument();
    });
  });

  describe("every grade (sa_all_grades): the coach names Grade 1–5 after the school", () => {
    const allGrades = () => api.getSwitches.mockResolvedValue({ ...SWITCHES_OFF, allGrades: true });

    it("OFF: no grade step; the list is asked for without a grade", async () => {
      await openList();
      expect(screen.queryByTestId("assess-grade-choice")).toBeNull();
      expect(api.getList).toHaveBeenCalledWith("s2", "v2");
    });

    it("ON: five grade buttons; Grade 1 asks for Grade 1's list and its outcomes name Grade 1", async () => {
      allGrades();
      renderPage();
      fireEvent.click(await screen.findByTestId("assess-school-s2"));
      const pick = await screen.findByTestId("assess-grade-choice");
      const buttons = within(pick).getAllByRole("button");
      expect(buttons.map((b) => b.textContent)).toEqual(["Grade 1", "Grade 2", "Grade 3", "Grade 4", "Grade 5"]);
      expect(api.getList).not.toHaveBeenCalled();
      fireEvent.click(within(pick).getByRole("button", { name: "Grade 1" }));
      const ready = await screen.findByTestId("assess-preflight-ready");
      fireEvent.click(ready);
      await screen.findByText("Ayan Testwala");
      expect(api.getList).toHaveBeenCalledWith("s2", "v2", 1);
      fireEvent.click(within(screen.getByTestId("assess-child-d2")).getByRole("button", { name: "Absent" }));
      await waitFor(() => expect(api.markOutcome).toHaveBeenCalled());
      expect(api.markOutcome.mock.calls[0][0]).toMatchObject({ drawId: "d2", outcome: "absent", grade: 1 });
      await startChild("d1");
      expect(api.markOutcome.mock.calls[1][0]).toMatchObject({ drawId: "d1", outcome: "present", grade: 1 });
    });

    it("ON: each grade keeps its own visit on the phone; Back from the list returns to the grades", async () => {
      allGrades();
      renderPage();
      fireEvent.click(await screen.findByTestId("assess-school-s2"));
      fireEvent.click(within(await screen.findByTestId("assess-grade-choice")).getByRole("button", { name: "Grade 4" }));
      fireEvent.click(await screen.findByTestId("assess-preflight-ready"));
      await screen.findByText("Ayan Testwala");
      expect(Object.keys(window.localStorage).some((k) => /^assess:s2:\d{4}-\d{2}-\d{2}:g4$/.test(k))).toBe(true);
      fireEvent.click(screen.getByRole("button", { name: /Back/ }));
      expect(await screen.findByTestId("assess-grade-choice")).toBeInTheDocument();
    });

    it("ON, Urdu: جماعت ۱ … جماعت ۵", async () => {
      allGrades();
      window.localStorage.setItem("niete-assess-lang", "ur");
      renderPage();
      fireEvent.click(await screen.findByTestId("assess-school-s2"));
      const pick = await screen.findByTestId("assess-grade-choice");
      expect(within(pick).getAllByRole("button").map((b) => b.textContent)).toEqual(["جماعت ۱", "جماعت ۲", "جماعت ۳", "جماعت ۴", "جماعت ۵"]);
      expect(pick).toHaveTextContent("کون سی جماعت؟");
    });

    it("ON, Urdu: the grade row runs right to left (Grade 1 first in DOM order, the row itself RTL)", async () => {
      allGrades();
      window.localStorage.setItem("niete-assess-lang", "ur");
      renderPage();
      fireEvent.click(await screen.findByTestId("assess-school-s2"));
      const row = await screen.findByTestId("assess-grade-row");
      expect(row).toHaveAttribute("dir", "rtl");
      expect(within(row).getAllByRole("button")[0]).toHaveTextContent("جماعت ۱");
      // the portal sheet's `[dir="rtl"] .grid { direction: ltr }` beats the attribute; an inline style beats the sheet
      expect(row.style.direction).toBe("rtl");
    });

    it("ON, English: the grade row runs left to right, inline", async () => {
      allGrades();
      renderPage();
      fireEvent.click(await screen.findByTestId("assess-school-s2"));
      const row = await screen.findByTestId("assess-grade-row");
      expect(row.style.direction).toBe("ltr");
      expect(within(row).getAllByRole("button")[0]).toHaveTextContent("Grade 1");
    });

    describe("Find a school (C8)", () => {
      const MANY = [
        { schoolId: "s2", name: "School Beta", visitId: "v2", observedGrade: 3, visitToday: true },
        { schoolId: "s3", name: "IMCG F-7/4", visitId: null, observedGrade: null, visitToday: false },
        { schoolId: "s4", name: "IMCB G-6/2", visitId: null, observedGrade: null, visitToday: false },
        { schoolId: "s5", name: "Café Primary", visitId: null, observedGrade: null, visitToday: false },
        { schoolId: "s6", name: "گورنمنٹ اسکول", visitId: null, observedGrade: null, visitToday: false },
      ];

      it("OFF: no filter box", async () => {
        api.getSchools.mockResolvedValue({ schools: MANY });
        renderPage();
        await screen.findByTestId("assess-school-s3");
        expect(screen.queryByTestId("assess-school-filter")).toBeNull();
      });

      it("ON: typing filters by name (case- and accent-insensitive), shows N of total; today's visit stays pinned at the top", async () => {
        allGrades();
        api.getSchools.mockResolvedValue({ schools: MANY });
        renderPage();
        const box = await screen.findByTestId("assess-school-filter");
        expect(box).not.toHaveFocus();
        expect(box).toHaveAccessibleName("Find a school");
        expect(screen.getByTestId("assess-school-count")).toHaveTextContent("5 of 5");
        fireEvent.change(box, { target: { value: "imcg" } });
        let shown = screen.getAllByTestId(/^assess-school-s/).map((b) => b.getAttribute("data-testid"));
        expect(shown).toEqual(["assess-school-s2", "assess-school-s3"]);
        expect(screen.getByTestId("assess-school-count")).toHaveTextContent("1 of 5");
        fireEvent.change(box, { target: { value: "cafe" } });
        shown = screen.getAllByTestId(/^assess-school-s/).map((b) => b.getAttribute("data-testid"));
        expect(shown).toEqual(["assess-school-s2", "assess-school-s5"]);
        fireEvent.change(box, { target: { value: "" } });
        expect(screen.getAllByTestId(/^assess-school-s/)).toHaveLength(5);
      });

      it("ON, Urdu: the box reads «اسکول تلاش کریں» and matches an Urdu name", async () => {
        allGrades();
        window.localStorage.setItem("niete-assess-lang", "ur");
        api.getSchools.mockResolvedValue({ schools: MANY });
        renderPage();
        const box = await screen.findByTestId("assess-school-filter");
        expect(box).toHaveAccessibleName("اسکول تلاش کریں");
        fireEvent.change(box, { target: { value: "گورنمنٹ" } });
        expect(screen.getAllByTestId(/^assess-school-s/).map((b) => b.getAttribute("data-testid"))).toEqual(["assess-school-s2", "assess-school-s6"]);
        expect(screen.getByTestId("assess-school-count")).toHaveTextContent("۵ میں سے ۱");
      });

      it("ON: the box also matches a school's EMIS and its sector, and each school shows sector · EMIS (sa_any_school lists)", async () => {
        allGrades();
        api.getSchools.mockResolvedValue({ schools: [
          { schoolId: "e1", name: "IMSG Alpha", emis: "411", region: "Tarnol", visitId: null, observedGrade: null, visitToday: false },
          { schoolId: "e2", name: "IMSB Beta", emis: "752", region: "B.K", visitId: null, observedGrade: null, visitToday: false },
          { schoolId: "e3", name: "IMCG Gamma", emis: null, region: null, visitId: null, observedGrade: null, visitToday: false },
        ] });
        renderPage();
        const box = await screen.findByTestId("assess-school-filter");
        expect(screen.getByTestId("assess-school-e1")).toHaveTextContent("Tarnol · 411");
        expect(screen.getByTestId("assess-school-e3")).not.toHaveTextContent("·");
        fireEvent.change(box, { target: { value: "752" } });
        expect(screen.getAllByTestId(/^assess-school-e/).map((b) => b.getAttribute("data-testid"))).toEqual(["assess-school-e2"]);
        fireEvent.change(box, { target: { value: "tarnol" } });
        expect(screen.getAllByTestId(/^assess-school-e/).map((b) => b.getAttribute("data-testid"))).toEqual(["assess-school-e1"]);
        expect(screen.getByTestId("assess-school-count")).toHaveTextContent("1 of 3");
      });
    });
  });

  describe("the coach picks the part (sa_coach_picks_block) and RDF (sa_rdf_form)", () => {
    const picks = (extra: any = {}) => api.getSwitches.mockResolvedValue({ ...SWITCHES_OFF, coachPicksBlock: true, ...extra });
    const present = async (drawId: string) => {
      fireEvent.click(within(await screen.findByTestId(`assess-child-${drawId}`)).getByRole("button", { name: "Present" }));
      return screen.findByTestId("assess-handover");
    };
    /** Pick the school with a microphone that works (RDF needs one). */
    async function openListWithMic() {
      Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: () => Promise.resolve({ getTracks: () => [{ stop: vi.fn() }] }) } });
      renderPage();
      fireEvent.click(await screen.findByTestId("assess-school-s2"));
      fireEvent.click(await screen.findByRole("button", { name: /Check the microphone/ }));
      fireEvent.click(await screen.findByRole("button", { name: "I heard it" }, { timeout: 4000 }));
      fireEvent.click(screen.getByTestId("assess-preflight-ready"));
      await screen.findByText("Ayan Testwala");
    }
    afterEach(() => { delete (navigator as any).mediaDevices; });

    it("the card lists the five parts by name and Whole battery; the rotation's part is chosen and marked suggested; no RDF without its switch", async () => {
      picks();
      await openList();
      const card = await present("d1");
      const suggested = pickBlock([]);
      for (const b of ["B1", "B2", "B3", "B4", "B5"]) expect(within(card).getByRole("radio", { name: new RegExp(BLOCK_EN[b]) })).toBeInTheDocument();
      expect(within(card).getByRole("radio", { name: /Whole battery/ })).toBeInTheDocument();
      expect(within(card).queryByRole("radio", { name: /RDF/ })).toBeNull();
      expect(within(card).queryByRole("checkbox")).toBeNull();
      const chosen = within(card).getByRole("radio", { name: new RegExp(BLOCK_EN[suggested]) });
      expect(chosen).toBeChecked();
      expect(chosen.closest("label")).toHaveTextContent("suggested");
    });

    it("the coach's choice is the block sent and run", async () => {
      picks();
      await openList();
      const card = await present("d1");
      const other = ["B1", "B2", "B3", "B4", "B5"].find((b) => b !== pickBlock([])) as string;
      fireEvent.click(within(card).getByRole("radio", { name: new RegExp(BLOCK_EN[other]) }));
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
      const frame = await screen.findByTestId("assess-engine-frame");
      expect(new URL(frame.getAttribute("src") as string, "http://x").searchParams.get("block")).toBe(other);
      expect(api.markOutcome.mock.calls[0][0]).toMatchObject({ drawId: "d1", outcome: "present", block: other });
    });

    it("a part another child of the visit holds cannot be chosen", async () => {
      picks();
      await openList();
      const s = await startChild("d1");
      saDone(s);
      const held = pickBlock([]);
      const card = await present("d2");
      const radio = within(card).getByRole("radio", { name: new RegExp(BLOCK_EN[held]) });
      expect(radio).toBeDisabled();
      expect(radio.closest("label")).toHaveTextContent("Another child has this part");
    });

    it("the server gives a different part (a visit-mate on another phone holds it): the card shows it before Start, and the second Start runs it", async () => {
      picks();
      const mine = pickBlock([]);
      const theirs = pickBlock([mine]);
      api.markOutcome.mockResolvedValue({ sessionId: "srv-1", block: theirs });
      await openList();
      await present("d1");
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
      const note = await screen.findByTestId("assess-block-moved");
      expect(note).toHaveTextContent(BLOCK_EN[theirs]);
      expect(screen.queryByTestId("assess-engine-frame")).toBeNull();
      expect(screen.getByRole("radio", { name: new RegExp(BLOCK_EN[theirs]) })).toBeChecked();
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
      const frame = await screen.findByTestId("assess-engine-frame");
      expect(new URL(frame.getAttribute("src") as string, "http://x").searchParams.get("block")).toBe(theirs);
      expect(api.markOutcome).toHaveBeenCalledTimes(1);
    });

    describe("a resumed child: a session from an earlier sitting (sa_resume_repick)", () => {
      const SIX_HOURS = 6 * 60 * 60 * 1000;
      const resumed = () => api.getList.mockResolvedValue({ list: { ...LIST, children: [
        child(1, { status: "tested", sessionId: "srv-old", sessionStatus: "in_progress", sessionBlock: "B4", sessionStartedAt: new Date(Date.now() - SIX_HOURS).toISOString() }),
        ...LIST.children.slice(1),
      ] } });
      const resume = async () => {
        fireEvent.click(within(await screen.findByTestId("assess-child-d1")).getByRole("button", { name: "Continue" }));
        return screen.findByTestId("assess-handover");
      };

      it("ON: the card shows the session's part, every part can be chosen, and Start re-sends Present with the choice", async () => {
        picks({ resumeRepick: true });
        resumed();
        api.markOutcome.mockResolvedValue({ sessionId: "srv-old", block: "B1" });
        await openList();
        const card = await resume();
        expect(within(card).getByRole("radio", { name: new RegExp(BLOCK_EN.B4) })).toBeChecked();
        for (const b of ["B1", "B2", "B3", "B5"]) expect(within(card).getByRole("radio", { name: new RegExp(BLOCK_EN[b]) })).toBeEnabled();
        expect(within(card).getByRole("radio", { name: /Whole battery/ })).toBeEnabled();
        fireEvent.click(within(card).getByRole("radio", { name: new RegExp(BLOCK_EN.B1) }));
        expect(within(card).getByRole("radio", { name: new RegExp(BLOCK_EN.B1) })).toBeChecked();
        fireEvent.click(screen.getByRole("button", { name: "Start" }));
        const frame = await screen.findByTestId("assess-engine-frame");
        expect(new URL(frame.getAttribute("src") as string, "http://x").searchParams.get("block")).toBe("B1");
        expect(api.markOutcome).toHaveBeenCalledTimes(1);
        expect(api.markOutcome.mock.calls[0][0]).toMatchObject({ drawId: "d1", outcome: "present", block: "B1", repick: true });
      });

      it("ON: the visit clock does not count the hours since the earlier sitting", async () => {
        picks({ resumeRepick: true });
        resumed();
        await openList();
        await resume();
        expect(screen.getByText(/Time /)).not.toHaveTextContent(/\b3\d\d:\d\d/);
        expect(screen.getByText(/Time /)).not.toHaveClass("text-red-700");
      });

      it("OFF: today's card, every part locked and no repick sent", async () => {
        picks();
        resumed();
        await openList();
        const card = await resume();
        for (const r of within(card).getAllByRole("radio")) expect(r).toBeDisabled();
        fireEvent.click(screen.getByRole("button", { name: "Start" }));
        await screen.findByTestId("assess-engine-frame");
        expect(api.markOutcome).not.toHaveBeenCalled();
      });
    });

    it("RDF: about 20 minutes per child, needs a working microphone", async () => {
      picks({ rdfForm: true });
      await openList();
      const card = await present("d1");
      const rdf = within(card).getByRole("radio", { name: /RDF/ });
      expect(rdf.closest("label")).toHaveTextContent("about 20 minutes per child");
      expect(rdf).toBeDisabled();
      expect(card).toHaveTextContent("RDF needs a working microphone");
    });

    it("RDF with a working microphone is sent and run as 'rdf'; a second RDF in the visit warns about the time on one phone", async () => {
      picks({ rdfForm: true });
      await openListWithMic();
      let card = await present("d1");
      expect(card).not.toHaveTextContent("1 hour 40 minutes");
      fireEvent.click(within(card).getByRole("radio", { name: /RDF/ }));
      expect(card).not.toHaveTextContent("1 hour 40 minutes");
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
      const frame = await screen.findByTestId("assess-engine-frame");
      const s = new URL(frame.getAttribute("src") as string, "http://x").searchParams;
      expect(s.get("block")).toBe("rdf");
      expect(api.markOutcome.mock.calls[0][0]).toMatchObject({ block: "rdf" });
      saDone(s.get("s") as string);
      expect(await screen.findByTestId("assess-child-d1")).toHaveTextContent("RDF");
      card = await present("d2");
      fireEvent.click(within(card).getByRole("radio", { name: /RDF/ }));
      expect(card).toHaveTextContent("RDF for five children is about 1 hour 40 minutes on one phone");
    });

    it("a list drawn at 3 (sa_per_visit): a second RDF warns with the time for three children", async () => {
      picks({ rdfForm: true });
      api.getList.mockResolvedValue({ list: { ...LIST, perVisit: 3, children: [1, 2, 3].map((n) => child(n)), alternates: [child(4), child(5)] } });
      await openListWithMic();
      let card = await present("d1");
      fireEvent.click(within(card).getByRole("radio", { name: /RDF/ }));
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
      const frame = await screen.findByTestId("assess-engine-frame");
      saDone(new URL(frame.getAttribute("src") as string, "http://x").searchParams.get("s") as string);
      await screen.findByTestId("assess-child-d1");
      card = await present("d2");
      fireEvent.click(within(card).getByRole("radio", { name: /RDF/ }));
      expect(card).toHaveTextContent("RDF for three children is about 1 hour on one phone");
      expect(card).not.toHaveTextContent("five children");
    });

    it("RDF without the coach's picker: a second box next to Whole battery", async () => {
      api.getSwitches.mockResolvedValue({ ...SWITCHES_OFF, rdfForm: true });
      await openListWithMic();
      const card = await present("d1");
      expect(within(card).queryByRole("radio")).toBeNull();
      fireEvent.click(within(card).getByRole("checkbox", { name: /RDF/ }));
      expect(within(card).getByRole("checkbox", { name: /Whole battery/ })).not.toBeChecked();
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
      const frame = await screen.findByTestId("assess-engine-frame");
      expect(new URL(frame.getAttribute("src") as string, "http://x").searchParams.get("block")).toBe("rdf");
    });

    it("Urdu: the suggested mark and RDF's time", async () => {
      picks({ rdfForm: true });
      window.localStorage.setItem("niete-assess-lang", "ur");
      renderPage();
      fireEvent.click(await screen.findByTestId("assess-school-s2"));
      fireEvent.click(await screen.findByTestId("assess-preflight-ready"));
      fireEvent.click(within(await screen.findByTestId("assess-child-d1")).getByRole("button", { name: "حاضر" }));
      const card = await screen.findByTestId("assess-handover");
      expect(card).toHaveTextContent("تجویز");
      expect(card).toHaveTextContent("فی بچہ تقریباً ⁦۲۰⁩ منٹ");
      expect(within(card).getByRole("radio", { name: /آر ڈی ایف/ })).toBeInTheDocument();
    });

    describe("Wave 3: RDF auto and RDF manual (sa_rdf_w3_forms)", () => {

    it("the RDF entry becomes RDF auto and RDF manual, each about 20 minutes per child and needing a working microphone", async () => {
      picks({ rdfForm: true, rdfW3Forms: true });
      await openList();
      const card = await present("d1");
      expect(within(card).queryByRole("radio", { name: /^RDF$/ })).toBeNull();
      for (const name of ["RDF auto", "RDF manual"]) {
        const r = within(card).getByRole("radio", { name: new RegExp(`^${name}`) });
        expect(r.closest("label")).toHaveTextContent("about 20 minutes per child");
        expect(r).toBeDisabled();
      }
      expect(card).toHaveTextContent("RDF needs a working microphone");
    });

    it("RDF manual with a working microphone is sent and run as 'rdf_manual'", async () => {
      picks({ rdfW3Forms: true });
      await openListWithMic();
      const card = await present("d1");
      fireEvent.click(within(card).getByRole("radio", { name: /^RDF manual/ }));
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
      const frame = await screen.findByTestId("assess-engine-frame");
      const s = new URL(frame.getAttribute("src") as string, "http://x").searchParams;
      expect(s.get("block")).toBe("rdf_manual");
      expect(api.markOutcome.mock.calls[0][0]).toMatchObject({ block: "rdf_manual" });
      saDone(s.get("s") as string);
      expect(await screen.findByTestId("assess-child-d1")).toHaveTextContent("RDF manual");
    });

    it("without the coach's picker: RDF auto and RDF manual boxes next to Whole battery", async () => {
      api.getSwitches.mockResolvedValue({ ...SWITCHES_OFF, rdfForm: true, rdfW3Forms: true });
      await openListWithMic();
      const card = await present("d1");
      expect(within(card).queryByRole("checkbox", { name: /^RDF$/ })).toBeNull();
      fireEvent.click(within(card).getByRole("checkbox", { name: /^RDF auto/ }));
      expect(within(card).getByRole("checkbox", { name: /^RDF manual/ })).not.toBeChecked();
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
      const frame = await screen.findByTestId("assess-engine-frame");
      expect(new URL(frame.getAttribute("src") as string, "http://x").searchParams.get("block")).toBe("rdf_auto");
    });

    it("Urdu names", async () => {
      picks({ rdfW3Forms: true });
      window.localStorage.setItem("niete-assess-lang", "ur");
      renderPage();
      fireEvent.click(await screen.findByTestId("assess-school-s2"));
      fireEvent.click(await screen.findByTestId("assess-preflight-ready"));
      fireEvent.click(within(await screen.findByTestId("assess-child-d1")).getByRole("button", { name: "حاضر" }));
      const card = await screen.findByTestId("assess-handover");
      expect(within(card).getByRole("radio", { name: /آر ڈی ایف خودکار/ })).toBeInTheDocument();
      expect(within(card).getByRole("radio", { name: /آر ڈی ایف دستی/ })).toBeInTheDocument();
    });

    it("OFF: the single RDF entry, as before", async () => {
      picks({ rdfForm: true });
      await openList();
      const card = await present("d1");
      expect(within(card).getByRole("radio", { name: /^RDF/ }).closest("label")).not.toHaveTextContent(/auto|manual/);
      expect(within(card).queryByRole("radio", { name: /RDF manual/ })).toBeNull();
    });
    });

    // sa_rdf_auto_only: the server marks each school rdfAutoOnly (its programme on the switch's list, e.g. ICT)
    describe("RDF auto only at a marked school (sa_rdf_auto_only)", () => {
      const marked = (mark: boolean | undefined) => api.getSchools.mockResolvedValue({
        schools: SCHOOLS.map((s) => (s.schoolId === "s2" && mark !== undefined ? { ...s, rdfAutoOnly: mark } : s)),
      });

      it("ON: no part to pick; the card names RDF auto and its time, and RDF auto is sent and run", async () => {
        picks({ rdfForm: true, rdfW3Forms: true, rdfMicCheck: true });
        marked(true);
        await openListWithMic();
        const card = await present("d1");
        expect(within(card).queryAllByRole("radio")).toHaveLength(0);
        expect(within(card).queryAllByRole("checkbox")).toHaveLength(0);
        expect(within(card).queryByText("Which part?")).toBeNull();
        expect(within(card).queryByText(/Whole battery|RDF manual|Urdu reading/)).toBeNull();
        expect(within(card).getByTestId("assess-handover-block")).toHaveTextContent("RDF auto");
        expect(card).toHaveTextContent("about 20 minutes per child");
        expect(within(card).queryByTestId("assess-rdf-mic")).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "Start" }));
        const frame = await screen.findByTestId("assess-engine-frame");
        expect(new URL(frame.getAttribute("src") as string, "http://x").searchParams.get("block")).toBe("rdf_auto");
        expect(api.markOutcome.mock.calls[0][0]).toMatchObject({ block: "rdf_auto", outcome: "present" });
      });

      it("ON for a coach without the picker: no Whole battery or RDF boxes either; RDF auto is run", async () => {
        api.getSwitches.mockResolvedValue({ ...SWITCHES_OFF, rdfForm: true, rdfW3Forms: true });
        marked(true);
        await openListWithMic();
        const card = await present("d1");
        expect(within(card).queryAllByRole("checkbox")).toHaveLength(0);
        expect(within(card).getByTestId("assess-handover-block")).toHaveTextContent("RDF auto");
        fireEvent.click(screen.getByRole("button", { name: "Start" }));
        const frame = await screen.findByTestId("assess-engine-frame");
        expect(new URL(frame.getAttribute("src") as string, "http://x").searchParams.get("block")).toBe("rdf_auto");
      });

      it("ON without a working microphone: Start and Another phone wait; the note opens the microphone check", async () => {
        picks({ rdfW3Forms: true, rdfMicCheck: true });
        marked(true);
        await openList();
        const card = await present("d1");
        expect(within(card).getByTestId("assess-handover-block")).toHaveTextContent("RDF auto");
        expect(screen.getByRole("button", { name: "Start" })).toBeDisabled();
        expect(screen.getByTestId("assess-other-d1")).toBeDisabled();
        expect(within(card).getByTestId("assess-rdf-mic")).toHaveTextContent("RDF needs a working microphone");
        fireEvent.click(within(card).getByTestId("assess-rdf-mic-check"));
        expect(await screen.findByRole("button", { name: /Check the microphone/ })).toBeInTheDocument();
        expect(api.markOutcome).not.toHaveBeenCalled();
      });

      it("Urdu: the card names RDF auto and its time, with no part to pick", async () => {
        picks({ rdfW3Forms: true });
        marked(true);
        window.localStorage.setItem("niete-assess-lang", "ur");
        renderPage();
        fireEvent.click(await screen.findByTestId("assess-school-s2"));
        fireEvent.click(await screen.findByTestId("assess-preflight-ready"));
        fireEvent.click(within(await screen.findByTestId("assess-child-d1")).getByRole("button", { name: "حاضر" }));
        const card = await screen.findByTestId("assess-handover");
        expect(within(card).queryAllByRole("radio")).toHaveLength(0);
        expect(within(card).getByTestId("assess-handover-block")).toHaveTextContent("آر ڈی ایف خودکار");
        expect(card).toHaveTextContent("فی بچہ تقریباً ⁦۲۰⁩ منٹ");
      });

      it("OFF (a school the server did not mark, or marked false, e.g. Gilgit-Baltistan): today's picker and the rotation's part", async () => {
        for (const mark of [undefined, false]) {
          picks({ rdfForm: true, rdfW3Forms: true });
          marked(mark);
          const { unmount } = await openList();
          const card = await present("d1");
          for (const b of ["B1", "B2", "B3", "B4", "B5"]) expect(within(card).getByRole("radio", { name: new RegExp(BLOCK_EN[b]) })).toBeInTheDocument();
          for (const name of [/Whole battery/, /^RDF auto/, /^RDF manual/]) expect(within(card).getByRole("radio", { name })).toBeInTheDocument();
          expect(within(card).getByRole("radio", { name: new RegExp(BLOCK_EN[pickBlock([])]) })).toBeChecked();
          expect(screen.getByRole("button", { name: "Start" })).not.toBeDisabled();
          unmount();
          window.localStorage.clear();
          window.localStorage.setItem("niete-assess-lang", "en");
        }
      });

      it("a marked school without RDF auto (sa_rdf_w3_forms off) keeps today's picker", async () => {
        picks({ rdfForm: true });
        marked(true);
        await openList();
        const card = await present("d1");
        expect(within(card).getByRole("radio", { name: /Whole battery/ })).toBeInTheDocument();
        expect(within(card).getByRole("radio", { name: new RegExp(BLOCK_EN[pickBlock([])]) })).toBeChecked();
        expect(within(card).getByTestId("assess-handover-block")).not.toHaveTextContent("RDF auto");
      });
    });
  });

  describe("results links (sa_results_view)", () => {
    const doneKids = () => [
      child(1, { status: "tested", sessionId: "srv-1", sessionStatus: "completed", sessionBlock: "B1" }),
      child(2), child(3), child(4), child(5),
    ];

    it("a Done row and the visit summary link to the child's results by session id, never by name", async () => {
      api.getSwitches.mockResolvedValue({ ...SWITCHES_OFF, resultsView: true });
      api.getList.mockResolvedValue({ list: { ...LIST, children: doneKids() } });
      await openList();
      const link = within(await screen.findByTestId("assess-child-d1")).getByRole("link", { name: /Results/ });
      expect(link.getAttribute("href")).toBe("/portal/leader/assess/results/srv-1");
      expect(link.getAttribute("href")).not.toMatch(/Ayan/);
      expect(within(screen.getByTestId("assess-child-d2")).queryByRole("link", { name: /Results/ })).toBeNull();
      fireEvent.click(screen.getByTestId("assess-end-visit"));
      const summary = await screen.findByTestId("assess-summary");
      expect(within(summary).getByRole("link", { name: /Ayan Testwala/ }).getAttribute("href")).toBe("/portal/leader/assess/results/srv-1");
    });

    it("off: no results links", async () => {
      api.getList.mockResolvedValue({ list: { ...LIST, children: doneKids() } });
      await openList();
      expect(within(await screen.findByTestId("assess-child-d1")).queryByRole("link", { name: /Results/ })).toBeNull();
      fireEvent.click(screen.getByTestId("assess-end-visit"));
      expect(within(await screen.findByTestId("assess-summary")).queryByRole("link")).toBeNull();
    });
  });
});
