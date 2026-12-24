import { useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Play } from "lucide-react";
import { useCopy } from "../teacher/i18n";
import { TRAINING_FLASHCARDS } from "./trainingFlashcardsCopy";

export type Flashcard = { src: string; alt: string };

/**
 * Queue #203 — a training part's no-sound flashcard deck (GB pilot), shared by both part views.
 *
 * The backend adds `flashcards` only for a teacher whose region app_settings.training_flashcards names, for a module it
 * lists; with none this renders `children` (the video) exactly as before. With a deck, the cards come first and the
 * video waits behind one button, so a weak connection loads ~0.5 MB of cards instead of the whole video. The quick
 * check still gates the part: the cards add nothing to completion.
 *
 * Swipe (scroll-snap) or the ‹ › buttons (44 px); "n / N" is announced politely; card 1 loads at once, the rest lazily.
 *
 * Up next swaps the part without leaving the page, so the deck is keyed by `partId`: each part starts on its own card 1
 * with its video closed. Only the deck is keyed: with no deck the player carries on from part to part, as before.
 */
export function TrainingFlashcards({ partId, cards, children }: { partId: string; cards?: Flashcard[] | null; children?: ReactNode }) {
  if (!cards || !cards.length) return <>{children}</>;
  return <Deck key={partId} cards={cards}>{children}</Deck>;
}

function Deck({ cards, children }: { cards: Flashcard[]; children?: ReactNode }) {
  const T = useCopy(TRAINING_FLASHCARDS);
  const [at, setAt] = useState(0);
  const [showVideo, setShowVideo] = useState(false);
  const track = useRef<HTMLDivElement>(null);
  const total = cards.length;

  const go = (i: number) => {
    const n = Math.max(0, Math.min(total - 1, i));
    setAt(n);
    const el = track.current;
    if (el) el.scrollTo?.({ left: n * el.clientWidth, behavior: "smooth" });
  };
  const onScroll = () => {
    const el = track.current;
    if (el && el.clientWidth) setAt(Math.max(0, Math.min(total - 1, Math.round(el.scrollLeft / el.clientWidth))));
  };

  const btn = "flex h-11 w-11 items-center justify-center rounded-full border border-black/10 bg-white text-[#001F3F] disabled:opacity-40";

  return (
    <>
      <section aria-label={T.deck} className="flex flex-col gap-2" data-testid="training-flashcards">
        <div
          ref={track}
          onScroll={onScroll}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight") { go(at + 1); e.preventDefault(); }
            if (e.key === "ArrowLeft") { go(at - 1); e.preventDefault(); }
          }}
          className="flex snap-x snap-mandatory overflow-x-auto rounded-2xl bg-[#001F3F] [scrollbar-width:none] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B301]"
          dir="ltr"
        >
          {cards.map((c, i) => (
            <img
              key={c.src}
              src={c.src}
              alt={c.alt || T.card(i + 1, total)}
              loading={i === 0 ? "eager" : "lazy"}
              decoding="async"
              width={720}
              height={1200}
              className="aspect-[9/15] w-full flex-none snap-center object-contain"
              data-testid="training-flashcard"
            />
          ))}
        </div>
        <div className="flex items-center justify-between" dir="ltr">
          <button type="button" className={btn} onClick={() => go(at - 1)} disabled={at === 0} aria-label={T.previous} data-testid="training-flashcards-prev">
            <ChevronLeft aria-hidden size={22} />
          </button>
          <span aria-live="polite" className="text-sm font-semibold text-[#374151]" data-testid="training-flashcards-position">
            {T.position(at + 1, total)}
          </span>
          <button type="button" className={btn} onClick={() => go(at + 1)} disabled={at === total - 1} aria-label={T.next} data-testid="training-flashcards-next">
            <ChevronRight aria-hidden size={22} />
          </button>
        </div>
      </section>
      {children ? (
        showVideo ? children : (
          <button
            type="button"
            onClick={() => setShowVideo(true)}
            className="flex min-h-11 w-full items-center gap-3 rounded-2xl border border-black/10 bg-white px-4 py-3 text-left"
            data-testid="training-flashcards-watch-video"
          >
            <Play aria-hidden size={20} className="text-[#001F3F]" />
            <span className="flex flex-col">
              <span className="font-semibold text-[#001F3F]">{T.watchVideo}</span>
              <span className="text-sm text-[#6b7280]">{T.moreData}</span>
            </span>
          </button>
        )
      ) : null}
    </>
  );
}
