import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ClipboardCheck } from 'lucide-react';
import { cn } from '@/lib/utils';
import { portal } from '../../services/api';
import { useCopy } from '../i18n';
import { CARD, FOCUS } from '../ui/styles';
import { COACHING } from './copy';

/**
 * bd-kcv8s5 — the quiz block at the foot of the teacher's ready Digital Coach report. Asked once, on mount
 * (portal.getReportQuizBlock). bd-8l7i23 (A217): today's button (`fallback`) is drawn on first paint; the answer
 * replaces it only when it lands within ASK_WAIT_MS and the button has had no pointerdown, keydown or focus. A late
 * answer, or one after a touch, is ignored for this view (the next open asks again).
 *
 *   null     (the switch off, not the teacher's, any error, too late, touched) `fallback`: today's "Quiz this lesson" button
 *   inline   the quiz maker in a frame on this screen. The framed page (same origin) posts its height
 *            ({ type: 'rq-height', h }); only a message from THIS frame, this origin, with a whole h in 1..10000 is taken
 *   page     one button to the quiz maker as its own page, in the same tab (that page has its own Back)
 */
type Block = { mode: 'inline' | 'page'; url: string } | null;

// bd-8l7i23 — how long an answer may still replace today's button (the ask itself times out at the same 3 s, api.ts).
const ASK_WAIT_MS = 3_000;
const START_HEIGHT = 320;
const MAX_HEIGHT = 10000;

export function ReportQuiz({ sessionId, fallback }: { sessionId: string; fallback: ReactNode }) {
  const C = useCopy(COACHING);
  const [block, setBlock] = useState<Block | undefined>(undefined);
  const [height, setHeight] = useState(START_HEIGHT);
  const frame = useRef<HTMLIFrameElement>(null);
  // the teacher has started on today's button (pointer, key or focus): nothing replaces it on this view
  const touched = useRef(false);
  const touch = () => { touched.current = true; };

  useEffect(() => {
    let live = true;
    touched.current = false;
    const settle = (b: Block) => {
      if (!live) return;
      live = false;
      setBlock(touched.current ? null : b);
    };
    const late = setTimeout(() => settle(null), ASK_WAIT_MS);
    // Inside a promise, so even a throw before the request is made falls back to today's button.
    Promise.resolve().then(() => portal.getReportQuizBlock(sessionId)).then(
      (b) => settle(b ?? null),
      () => settle(null),
    );
    return () => { live = false; clearTimeout(late); };
  }, [sessionId]);

  const inline = block?.mode === 'inline';
  useEffect(() => {
    if (!inline) return undefined;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const own = frame.current?.contentWindow;
      if (!own || event.source !== own) return;
      const data = event.data as { type?: unknown; h?: unknown } | null;
      if (!data || data.type !== 'rq-height') return;
      const h = data.h;
      if (typeof h !== 'number' || !Number.isInteger(h) || h <= 0 || h > MAX_HEIGHT) return;
      setHeight(h);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [inline]);

  // pending and null draw the same element, so settling to null never remounts (or unfocuses) the button
  if (!block) {
    return (
      <div className="contents" data-report-quiz-fallback="" onPointerDownCapture={touch} onKeyDownCapture={touch} onFocusCapture={touch}>
        {fallback}
      </div>
    );
  }

  if (block.mode === 'inline') {
    return (
      <iframe
        ref={frame}
        src={block.url}
        title={C.quizFrameTitle}
        allow="clipboard-write"
        data-report-quiz-frame=""
        className="block w-full border-0"
        style={{ height: `${height}px` }}
      />
    );
  }

  return (
    <a
      href={block.url}
      className={cn(CARD, 'flex min-h-[56px] w-full items-center gap-2 px-4 text-[15px] font-semibold text-[#33374a] no-underline', FOCUS)}
    >
      <ClipboardCheck className="h-5 w-5" aria-hidden="true" />
      {C.quizCard}
    </a>
  );
}
