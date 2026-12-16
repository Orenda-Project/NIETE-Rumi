import { useEffect, useRef, useState } from 'react';
import { StepBand, StepOutline } from './stepMark';
import type { StepMark } from '../lib/planSteps';

/**
 * One page of a lesson plan, drawn by pdf.js onto a <canvas> only while it is near the screen
 * (split out of LessonPlanViewer, bd-v0toag.60 — no behaviour change). Its step outline, when the
 * mark falls on this page, is drawn over it, and the step's wash on every page the step runs over (bd-v0toag.78).
 */

/** The look of a page's frame (the viewer's VIEWER_STYLE.page points here). */
export const PAGE_STYLE = 'mx-auto shrink-0 bg-white shadow-sm';

/** ~16 MB of pixels per page canvas at most, however far she zooms. */
const MAX_CANVAS_PIXELS = 4_000_000;
/**
 * bd-zrdvmi.29 — a page that fails to draw gets one more try on a lighter canvas: one canvas pixel per screen pixel
 * (no sharpening for the phone's screen), and at most this many. GB plans are one very tall page drawn on one big
 * canvas, and in WhatsApp's browser they were handed to another app ~3x as often as ICT plans.
 */
export const RETRY_CANVAS_PIXELS = 2_000_000;

type ViewportLike = { width: number; height: number; convertToViewportRectangle?: (r: number[]) => number[] };
type AnnotationLike = { subtype?: string; url?: string; dest?: unknown; rect?: number[] };

export type PdfPageLike = {
  getViewport: (o: { scale: number }) => ViewportLike;
  render: (o: { canvas: HTMLCanvasElement; viewport: { width: number; height: number } }) => { promise: Promise<unknown>; cancel: () => void };
  getTextContent: () => Promise<{ items: unknown[] }>;
  getAnnotations?: () => Promise<AnnotationLike[]>;
  cleanup?: () => void;
};

/** A web link on the page, as a box in % of the page (top-left origin). */
type Box = { left: number; top: number; width: number; height: number };
type PageLink = Box & { url: string };
/** An in-file link: a box that takes her to `page` (1-based) of the same plan. */
type PageJump = Box & { page: number };

const pct = (n: number) => Math.round(n * 100000) / 1000;

function boxOf(rect: number[], base: ViewportLike): Box {
  const [x1, y1, x2, y2] = base.convertToViewportRectangle
    ? base.convertToViewportRectangle(rect)
    : [rect[0], base.height - rect[1], rect[2], base.height - rect[3]];
  return {
    left: pct(Math.min(x1, x2) / base.width),
    top: pct(Math.min(y1, y2) / base.height),
    width: pct(Math.abs(x2 - x1) / base.width),
    height: pct(Math.abs(y2 - y1) / base.height),
  };
}

/**
 * bd-v0toag.129: the canvas is a picture, so the PDF's own links (the v10 card's "Full details ›")
 * did nothing when tapped. Each http(s) link becomes a box over the page; other link kinds are left out.
 */
export function pageLinks(annotations: AnnotationLike[], base: ViewportLike): PageLink[] {
  const out: PageLink[] = [];
  for (const a of annotations) {
    if (a.subtype !== 'Link' || !a.url || !/^https?:\/\//i.test(a.url) || !a.rect || a.rect.length < 4) continue;
    out.push({ url: a.url, ...boxOf(a.rect, base) });
  }
  return out;
}

export type PdfDocLike = {
  numPages: number;
  getPage: (n: number) => Promise<PdfPageLike>;
  destroy: () => Promise<void> | void;
  /** pdf.js: the 0-based index of a page reference, and the explicit destination behind a named one. */
  getPageIndex?: (ref: unknown) => Promise<number>;
  getDestination?: (name: string) => Promise<unknown[] | null>;
};

/** The 1-based page an in-file link's destination names, or null (unknown name, broken ref, not in this plan). */
async function destPage(dest: unknown, doc: PdfDocLike): Promise<number | null> {
  try {
    const explicit = typeof dest === 'string' ? await doc.getDestination?.(dest) : dest;
    if (!Array.isArray(explicit) || explicit.length === 0) return null;
    const target = explicit[0];
    const index = typeof target === 'number' ? target : doc.getPageIndex ? await doc.getPageIndex(target) : null;
    return typeof index === 'number' && index >= 0 && index < doc.numPages ? index + 1 : null;
  } catch {
    return null;
  }
}

/**
 * bd-tuv2vc: a GB plan's v10 card links to its own sections inside the PDF ("Full details ›" → the plan's We Do page).
 * Each in-file link (a destination, no URL) becomes a box that scrolls the viewer to the page it names.
 */
export async function pageJumps(annotations: AnnotationLike[], base: ViewportLike, doc: PdfDocLike): Promise<PageJump[]> {
  const out: PageJump[] = [];
  for (const a of annotations) {
    if (a.subtype !== 'Link' || a.url || a.dest == null || !a.rect || a.rect.length < 4) continue;
    const page = await destPage(a.dest, doc);
    if (page) out.push({ page, ...boxOf(a.rect, base) });
  }
  return out;
}

/** Take her to page `n` of the plan this page sits in. */
function jumpToPage(from: HTMLElement | null, n: number) {
  const target = from?.parentElement?.querySelector<HTMLElement>(`[data-page="${n}"]`);
  if (!target) return;
  const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
}

function isCancel(err: unknown): boolean {
  return (err as { name?: string } | null)?.name === 'RenderingCancelledException';
}

const pageLabel = (n: number) => `Page ${n}`;

export const PdfPage = ({ doc, pageNumber, width, ratio, onRatio, onFailed, mark }: {
  doc: PdfDocLike;
  pageNumber: number;
  width: number;
  ratio: number;
  onRatio: (page: number, ratio: number) => void;
  onFailed: (page: number, err?: unknown) => void;
  mark?: StepMark | null;
}) => {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [links, setLinks] = useState<PageLink[]>([]);
  const [jumps, setJumps] = useState<PageJump[]>([]);
  const [near, setNear] = useState(() => pageNumber <= 2 || typeof IntersectionObserver === 'undefined');

  // Near the screen (within one and a half screens): draw. Far: let it go.
  useEffect(() => {
    const el = box.current;
    if (!el || typeof IntersectionObserver === 'undefined') return undefined;
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) setNear(e.isIntersecting);
    }, { rootMargin: '150% 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const c = canvas.current;
    if (!c) return undefined;
    if (!near || width <= 0) { c.width = 0; c.height = 0; return undefined; }
    let cancelled = false;
    let task: { promise: Promise<unknown>; cancel: () => void } | null = null;
    let page: PdfPageLike | null = null;
    (async () => {
      page = await doc.getPage(pageNumber);
      if (cancelled) return;
      const base = page.getViewport({ scale: 1 });
      onRatio(pageNumber, base.height / base.width);
      page.getAnnotations?.().then(async (list) => {
        if (!cancelled) setLinks(pageLinks(list, base));
        const inFile = await pageJumps(list, base, doc);
        if (!cancelled) setJumps(inFile);
      }).catch(() => { /* no links, page still shows */ });
      const draw = async (dpr: number, cap: number) => {
        let scale = (width / base.width) * dpr;
        const pixels = base.width * scale * base.height * scale;
        if (pixels > cap) scale *= Math.sqrt(cap / pixels);
        const viewport = page!.getViewport({ scale });
        c.width = Math.floor(viewport.width);
        c.height = Math.floor(viewport.height);
        task = page!.render({ canvas: c, viewport });
        await task.promise;
      };
      try {
        await draw(Math.min(window.devicePixelRatio || 1, 2), MAX_CANVAS_PIXELS);
      } catch (err) {
        if (cancelled || isCancel(err)) throw err;
        c.width = 0; c.height = 0; // let the big canvas go before the lighter one
        await draw(1, RETRY_CANVAS_PIXELS);
      }
    })().catch((err) => {
      if (!cancelled && !isCancel(err)) onFailed(pageNumber, err);
    });
    return () => {
      cancelled = true;
      try { task?.cancel(); } catch { /* finished */ }
      try { page?.cleanup?.(); } catch { /* nothing cached */ }
    };
  }, [near, width, doc, pageNumber, onRatio, onFailed]);

  return (
    <div ref={box} data-testid="lp-page" data-page={pageNumber} className={`relative ${PAGE_STYLE}`} style={{ width, height: Math.round(width * ratio) }}>
      {/* bd-fmf24g.56: dir="ltr". A canvas inherits the page's direction, and in Urdu (rtl) pdf.js then draws each
          glyph offset by its own width: thin letters vanish and words break apart. A PDF page is always laid out ltr. */}
      <canvas ref={canvas} dir="ltr" role="img" aria-label={pageLabel(pageNumber)} className="block h-full w-full" />
      {mark?.bands.filter((b) => b.page === pageNumber).map((b) => (
        <StepBand key={`${b.page}-${b.top}`} band={b} star={b.page !== mark.page} />
      ))}
      {mark && mark.page === pageNumber ? <StepOutline mark={mark} /> : null}
      {links.map((l) => (
        <a key={`${l.url}-${l.left}-${l.top}`} data-testid="lp-link" href={l.url} target="_blank" rel="noopener noreferrer"
          aria-label={l.url} className="absolute z-10" style={{ left: `${l.left}%`, top: `${l.top}%`, width: `${l.width}%`, height: `${l.height}%` }} />
      ))}
      {jumps.map((j) => (
        <a key={`${j.page}-${j.left}-${j.top}`} data-testid="lp-jump" data-to={j.page} href={`#lp-page-${j.page}`}
          onClick={(e) => { e.preventDefault(); jumpToPage(box.current, j.page); }}
          aria-label={pageLabel(j.page)} className="absolute z-10" style={{ left: `${j.left}%`, top: `${j.top}%`, width: `${j.width}%`, height: `${j.height}%` }} />
      ))}
    </div>
  );
};
