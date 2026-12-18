import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Copy, Share2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import TeacherPage from '../TeacherPage';
import { useCopy } from '../i18n';
import { teacherPath } from '../routes';
import { useBidi } from '../ui/bidi';
import { FOCUS } from '../ui/styles';
import { LoadState } from '../lessons/LoadState';
import { WRAPPED } from './copy';
import { loadWrapped, type WrappedData, type WrappedLoad } from './api';
import { buildSlides, shareParts, shareText, whatsappShareHref, type Slide, type Tone } from './model';

/**
 * Taleemabad Wrapped — her own 2026 as a story, one slide at a time (queue #499; after Haroon's "Teacher Wrapped and
 * Connect" mockup). Data: GET /me/wrapped, counts only, a card only where she has data.
 *
 *   loading / failed   the lessons page's grey rows / Could not load + Try again
 *   off (404)          back to Home (no dead page)
 *   no data            one friendly card, no numbers, no share
 *   story              hello → a slide per count → busiest month → (a teacher like you) → share card
 *
 * Nothing advances by itself: every slide waits for her tap (Next / Back, or the slide itself). Sharing is her own:
 * the WhatsApp share sheet or Copy, a first name and three counts.
 */
const TONE: Record<Tone, { box: string; num: string; sub: string }> = {
  navy: { box: 'bg-[#333748] text-white', num: 'text-[#6fd6a0]', sub: 'text-[#d6d9e3]' },
  mint: { box: 'bg-[#d9f3e5] text-[#1d2a22]', num: 'text-[#1f6b45]', sub: 'text-[#37503f]' },
  sand: { box: 'bg-[#fdf0cc] text-[#3a2d0a]', num: 'text-[#8a5a00]', sub: 'text-[#5c4712]' },
};

export function WrappedPage() {
  const C = useCopy(WRAPPED);
  const [state, setState] = useState<WrappedLoad | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setState(null);
    void loadWrapped().then((r) => { if (live) setState(r); });
    return () => { live = false; };
  }, [attempt]);

  const home = teacherPath('home');
  if (state?.status === 'off') return <Navigate to={home} replace />;
  const data = state?.status === 'ok' ? state.data : null;

  return (
    <TeacherPage crumb={C.crumb} title={C.title} backTo={home} testId="wrapped">
      <LoadState
        status={state === null ? 'loading' : state.status === 'error' ? 'error' : 'ok'}
        empty={false}
        onRetry={() => setAttempt((n) => n + 1)}
      />
      {data ? (data.empty ? <EmptyCard /> : <Story data={data} />) : null}
    </TeacherPage>
  );
}

function EmptyCard() {
  const C = useCopy(WRAPPED);
  return (
    <section data-testid="wrapped-empty" className="rounded-3xl bg-[#333748] p-6 text-white">
      <p className="text-[22px] font-bold leading-snug rtl:leading-[1.8]">{C.empty}</p>
      <p className="mt-2 text-[16px] leading-snug text-[#d6d9e3] rtl:leading-[1.8]">{C.emptyHint}</p>
    </section>
  );
}

function Story({ data }: { data: WrappedData }) {
  const C = useCopy(WRAPPED);
  const slides = buildSlides(data, C);
  const [i, setI] = useState(0);
  const last = slides.length - 1;
  const slide = slides[Math.min(i, last)];
  const go = (d: number) => setI((n) => Math.min(last, Math.max(0, n + d)));

  return (
    <div data-testid="wrapped-story" className="flex flex-col gap-3">
      <div className="flex gap-1.5" role="progressbar" aria-valuemin={1} aria-valuemax={slides.length} aria-valuenow={i + 1} aria-label={C.slideOf(i + 1, slides.length)}>
        {slides.map((s, k) => (
          <span key={s.id} className={cn('h-1.5 flex-1 rounded-full', k <= i ? 'bg-[#33374a]' : 'bg-[#d1d5db]')} />
        ))}
      </div>
      <SlideView slide={slide} data={data} onTap={() => go(1)} canTap={i < last} />
      <div className="flex items-center gap-3">
        <button
          type="button" onClick={() => go(-1)} disabled={i === 0} data-testid="wrapped-back"
          className={cn('flex min-h-[56px] items-center gap-1 rounded-2xl border border-[#e5e7eb] bg-white px-4 text-[16px] font-semibold text-[#33374a] disabled:opacity-40', FOCUS)}
        >
          <ChevronLeft className="h-5 w-5 rtl:rotate-180" aria-hidden="true" />{C.back}
        </button>
        {i < last ? (
          <button
            type="button" onClick={() => go(1)} data-testid="wrapped-next"
            className={cn('flex min-h-[56px] flex-1 items-center justify-center gap-1 rounded-2xl bg-[#33374a] px-6 text-[17px] font-semibold text-white', FOCUS)}
          >
            {C.next}<ChevronRight className="h-5 w-5 rtl:rotate-180" aria-hidden="true" />
          </button>
        ) : null}
      </div>
    </div>
  );
}

function SlideView({ slide, data, onTap, canTap }: { slide: Slide; data: WrappedData; onTap: () => void; canTap: boolean }) {
  const C = useCopy(WRAPPED);
  const bidi = useBidi();
  const t = TONE[slide.tone];
  const box = cn('flex min-h-[420px] w-full flex-col justify-center gap-3 rounded-3xl p-7 text-start', t.box);
  const body = (() => {
    switch (slide.id) {
      case 'intro':
        return (
          <>
            <p className="text-[30px] font-extrabold leading-tight rtl:leading-[1.7]" dir="auto">{bidi(C.hello(data.firstName))}</p>
            <p className={cn('text-[22px] font-semibold leading-snug rtl:leading-[1.8]', t.num)}>{C.introLine(data.year)}</p>
            <p className={cn('text-[16px] rtl:leading-[1.8]', t.sub)}>{C.introHint}</p>
          </>
        );
      case 'busiest':
        return (
          <>
            <p className={cn('text-[16px] rtl:leading-[1.8]', t.sub)}>{C.busiestHint}</p>
            <p className="text-[30px] font-extrabold leading-tight rtl:leading-[1.7]">{C.busiest(C.month(slide.month))}</p>
          </>
        );
      case 'peer':
        return (
          <>
            <p className={cn('text-[16px] font-semibold', t.sub)}>{C.peerTitle}</p>
            <p className="text-[24px] font-bold leading-snug rtl:leading-[1.8]" dir="auto">{bidi(C.peerWhy(slide.peer.firstName, slide.peer.why))}</p>
            <a
              href={slide.peer.connectUrl} target="_blank" rel="noopener noreferrer" data-testid="wrapped-peer-cta"
              className={cn('mt-2 flex min-h-[56px] items-center justify-center rounded-2xl bg-[#33374a] px-6 text-[17px] font-semibold text-white', FOCUS)}
            >{C.peerCta}</a>
          </>
        );
      case 'share':
        return <ShareCard data={data} />;
      default:
        return (
          <>
            <p data-testid={`wrapped-n-${slide.id}`} className={cn('text-[96px] font-black leading-none tabular-nums', t.num)}>{slide.n}</p>
            <p className="text-[24px] font-bold leading-snug rtl:leading-[1.8]">{C.kinds[slide.id](slide.n)}</p>
            {slide.sub ? <p className={cn('text-[17px] rtl:leading-[1.8]', t.sub)}>{bidi(slide.sub)}</p> : null}
          </>
        );
    }
  })();
  // A slide with its own buttons (peer, share) is not itself a button: nesting one in another breaks both.
  if (slide.id === 'peer' || slide.id === 'share' || !canTap) return <section data-testid={`wrapped-slide-${slide.id}`} className={box}>{body}</section>;
  return (
    <button type="button" onClick={onTap} data-testid={`wrapped-slide-${slide.id}`} className={cn(box, FOCUS)}>{body}</button>
  );
}

function ShareCard({ data }: { data: WrappedData }) {
  const C = useCopy(WRAPPED);
  const bidi = useBidi();
  const [copied, setCopied] = useState(false);
  const text = shareText(data, C);
  const counts = data.share?.counts ?? [];
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied(true); } catch { setCopied(false); }
  };
  return (
    <>
      <p className="text-[16px] font-semibold text-[#37503f] rtl:leading-[1.8]">{C.shareSub}</p>
      <p className="text-[28px] font-extrabold leading-tight rtl:leading-[1.7]" dir="auto">{bidi(C.shareTitle(data.share?.firstName ?? data.firstName, data.year))}</p>
      <ul data-testid="wrapped-share-counts" aria-label={shareParts(data, C)} className="flex flex-col gap-1">
        {counts.map((c) => (
          <li key={c.kind} className="flex items-baseline gap-3">
            <span className="min-w-[2.5ch] text-[34px] font-black tabular-nums text-[#1f6b45]">{c.n}</span>
            <span className="text-[18px] font-semibold rtl:leading-[1.8]">{C.shortKinds[c.kind](c.n)}</span>
          </li>
        ))}
      </ul>
      <a
        href={whatsappShareHref(text)} target="_blank" rel="noopener noreferrer" data-testid="wrapped-share-wa"
        className={cn('mt-2 flex min-h-[56px] items-center justify-center gap-2 rounded-2xl bg-[#33374a] px-6 text-[17px] font-semibold text-white', FOCUS)}
      ><Share2 className="h-5 w-5" aria-hidden="true" />{C.shareWhatsApp}</a>
      <button
        type="button" onClick={copy} data-testid="wrapped-share-copy"
        className={cn('flex min-h-[56px] items-center justify-center gap-2 rounded-2xl border border-[#33374a] bg-white px-6 text-[17px] font-semibold text-[#33374a]', FOCUS)}
      ><Copy className="h-5 w-5" aria-hidden="true" />{copied ? C.copied : C.shareCopy}</button>
    </>
  );
}
