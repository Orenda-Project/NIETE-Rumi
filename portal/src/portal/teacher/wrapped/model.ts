import { WHATSAPP_URL_PICKER } from '@/lib/whatsapp';
import type { Words } from '../i18n';
import type { WRAPPED_COPY } from './copy';
import type { WrappedData, WrappedKind, WrappedPeer } from './api';

type Copy = Words<typeof WRAPPED_COPY>;

/** The look of a slide: navy (green number), mint (navy ink) or sand (navy ink). All pairs clear 4.5:1. */
export type Tone = 'navy' | 'mint' | 'sand';

export type Slide =
  | { id: 'intro'; tone: Tone }
  | { id: WrappedKind; tone: Tone; n: number; sub: string | null }
  | { id: 'busiest'; tone: Tone; month: number }
  | { id: 'peer'; tone: Tone; peer: WrappedPeer }
  | { id: 'share'; tone: Tone };

const TONES: Tone[] = ['navy', 'mint', 'sand'];

/**
 * The story, in order: hello, one slide per card she has data for, her busiest month, a teacher like her (only when the
 * server sent one), then the share card. No card, no slide: a teacher with no plans never sees "0 lesson plans".
 */
export function buildSlides(data: WrappedData, C: Copy): Slide[] {
  const slides: Slide[] = [{ id: 'intro', tone: 'navy' }];
  for (const card of data.cards) {
    let sub: string | null = null;
    if (card.kind === 'taught' && card.topSubject) sub = C.topSubject(C.subject(card.topSubject));
    if (card.kind === 'quizzes' && card.played) sub = C.played(card.played);
    slides.push({ id: card.kind, tone: 'navy', n: card.n, sub });
  }
  if (data.busiestMonth) slides.push({ id: 'busiest', tone: 'navy', month: data.busiestMonth });
  if (data.peer) slides.push({ id: 'peer', tone: 'navy', peer: data.peer });
  if (data.share) slides.push({ id: 'share', tone: 'navy' });
  // Tones alternate after the intro so neighbouring slides never look the same.
  return slides.map((s, i) => (i === 0 ? s : { ...s, tone: TONES[i % TONES.length] }));
}

/** "40 lesson plans · 12 classes taught · 3 quizzes" in her language. */
export function shareParts(data: WrappedData, C: Copy): string {
  return (data.share?.counts ?? []).map((c) => `${c.n} ${C.shortKinds[c.kind](c.n)}`).join(' · ');
}

/** The WhatsApp text: her first name, her three counts and, when the public page is on, its link; else the plain invitation. */
export function shareText(data: WrappedData, C: Copy): string {
  const line = C.shareLine(data.share?.firstName ?? null, data.year, shareParts(data, C));
  return data.shareUrl ? `${line}\n${data.shareUrl}` : `${line}\n${C.shareTry}`;
}

export const whatsappShareHref = (text: string) => `${WHATSAPP_URL_PICKER}?text=${encodeURIComponent(text)}`;
