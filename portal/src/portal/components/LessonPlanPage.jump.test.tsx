import { describe, it, expect, vi, beforeAll } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PdfPage, pageJumps, type PdfDocLike } from "./LessonPlanPage";

/**
 * bd-tuv2vc — a GB plan's v10 card links to its own sections INSIDE the PDF ("Full details ›" → the plan's We Do
 * page). The canvas is a picture, so such a link did nothing: each in-file link becomes a box that scrolls the viewer
 * to the page it names. Web links keep their own box (LessonPlanPage.test, bd-v0toag.129).
 */

const REF = { num: 41, gen: 0 };
const makePage = (annotations: unknown[]) => ({
  getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }),
  render: vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() })),
  getTextContent: vi.fn(async () => ({ items: [] })),
  getAnnotations: vi.fn(async () => annotations),
  cleanup: vi.fn(),
});
const docOf = (page: ReturnType<typeof makePage>, numPages = 8): PdfDocLike => ({
  numPages,
  getPage: vi.fn(async () => page),
  destroy: vi.fn(async () => {}),
  getPageIndex: vi.fn(async (ref: unknown) => (ref === REF ? 4 : Promise.reject(new Error("bad ref")))),
  getDestination: vi.fn(async (name: string) => (name === "v9-we" ? [REF, { name: "Fit" }] : null)),
});
const base = { width: 600, height: 800 };

beforeAll(() => {
  (HTMLCanvasElement.prototype as unknown as { getContext: () => object }).getContext = () => ({});
});

describe("pageJumps", () => {
  it("turns an explicit, a named and a numbered in-file link into the 1-based page it names", async () => {
    const doc = docOf(makePage([]));
    const jumps = await pageJumps([
      { subtype: "Link", dest: [REF, { name: "XYZ" }, 0, 800, null], rect: [60, 700, 180, 720] },
      { subtype: "Link", dest: "v9-we", rect: [60, 600, 180, 620] },
      { subtype: "Link", dest: [6, { name: "Fit" }], rect: [60, 500, 180, 520] },
    ], base, doc);
    expect(jumps.map((j) => j.page)).toEqual([5, 5, 7]);
    // PDF space is bottom-up: x 60-180 of 600, y 700-720 of 800 → left 10%, top 10%, 20% wide, 2.5% high.
    expect(jumps[0]).toMatchObject({ left: 10, top: 10, width: 20, height: 2.5 });
  });

  it("leaves out web links, unknown names, broken refs and pages the plan does not have", async () => {
    const doc = docOf(makePage([]), 5);
    const jumps = await pageJumps([
      { subtype: "Link", url: "https://example.org/x", rect: [0, 0, 10, 10] },
      { subtype: "Link", dest: "nowhere", rect: [0, 0, 10, 10] },
      { subtype: "Link", dest: [{ num: 9, gen: 0 }], rect: [0, 0, 10, 10] },
      { subtype: "Link", dest: [7], rect: [0, 0, 10, 10] },
      { subtype: "Link", dest: [REF], rect: [0, 0] },
      { subtype: "Text", dest: [REF], rect: [0, 0, 10, 10] },
    ], base, doc);
    expect(jumps).toEqual([]);
  });

  it("finds nothing when this pdf.js cannot resolve destinations", async () => {
    const doc: PdfDocLike = { numPages: 3, getPage: vi.fn(), destroy: vi.fn() };
    expect(await pageJumps([{ subtype: "Link", dest: [REF], rect: [0, 0, 10, 10] }], base, doc)).toEqual([]);
  });
});

describe("PdfPage in-file links", () => {
  it("puts a box over each in-file link that scrolls the viewer to its page", async () => {
    const page = makePage([{ subtype: "Link", dest: "v9-we", rect: [60, 700, 180, 720] }]);
    const doc = docOf(page);
    const props = { doc, width: 300, ratio: 800 / 600, onRatio: vi.fn(), onFailed: vi.fn() };
    render(
      <div>
        <PdfPage {...props} pageNumber={1} />
        <PdfPage {...props} pageNumber={5} />
      </div>,
    );
    const jumps = await screen.findAllByTestId("lp-jump");
    const box = jumps.find((j) => j.closest('[data-page="1"]'))!;
    expect(box.getAttribute("data-to")).toBe("5");
    expect(box.getAttribute("target")).toBeNull();
    const target = document.querySelector<HTMLElement>('[data-page="5"]')!;
    target.scrollIntoView = vi.fn();
    fireEvent.click(box);
    await waitFor(() => expect(target.scrollIntoView).toHaveBeenCalled());
    expect(screen.queryAllByTestId("lp-link")).toHaveLength(0);
  });
});
