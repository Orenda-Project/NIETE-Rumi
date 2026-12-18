import { describe, it, expect } from 'vitest';
import { WHATSAPP_URL_PICKER } from '@/lib/whatsapp';
import { WRAPPED_COPY, WRAPPED_COPY_UR } from './copy';
import { buildSlides, shareParts, shareText, whatsappShareHref } from './model';
import { parseWrapped } from './api';

const base = {
  success: true, year: 2026, firstName: 'Ayesha', busiestMonth: 3, peer: null,
  cards: [
    { kind: 'plans', n: 40 }, { kind: 'taught', n: 12, topSubject: 'science' }, { kind: 'quizzes', n: 3, played: 42 },
  ],
  share: { firstName: 'Ayesha', counts: [{ kind: 'plans', n: 40 }, { kind: 'taught', n: 12 }, { kind: 'quizzes', n: 3 }] },
  shareUrl: null,
};
const data = () => parseWrapped(base)!;

describe('the story', () => {
  it('hello, one slide per card she has data for, busiest month, share — no peer slide while none is sent', () => {
    expect(buildSlides(data(), WRAPPED_COPY).map((s) => s.id)).toEqual(['intro', 'plans', 'taught', 'quizzes', 'busiest', 'share']);
  });
  it('a card only where she has data: no coached, no papers slide', () => {
    const ids = buildSlides(data(), WRAPPED_COPY).map((s) => s.id);
    expect(ids).not.toContain('coached');
    expect(ids).not.toContain('papers');
  });
  it('a peer slide appears only when the server sends one', () => {
    const d = parseWrapped({ ...base, peer: { firstName: 'Sana', why: 'also teaches Grade 3 Math', connectUrl: `${WHATSAPP_URL_PICKER}x` } })!;
    expect(buildSlides(d, WRAPPED_COPY).map((s) => s.id)).toContain('peer');
    const bad = parseWrapped({ ...base, peer: { firstName: 'Sana', why: 'x', connectUrl: 'javascript:alert(1)' } })!;
    expect(bad.peer).toBeNull();
  });
  it('sub lines: most-taught subject, children who played', () => {
    const s = buildSlides(data(), WRAPPED_COPY);
    expect(s.find((x) => x.id === 'taught')).toMatchObject({ sub: 'Most taught: Science' });
    expect(s.find((x) => x.id === 'quizzes')).toMatchObject({ sub: '42 children played' });
    expect(buildSlides(data(), WRAPPED_COPY_UR).find((x) => x.id === 'taught')).toMatchObject({ sub: 'سب سے زیادہ پڑھایا: سائنس' });
  });
  it('neighbouring slides never share a tone', () => {
    const tones = buildSlides(data(), WRAPPED_COPY).map((s) => s.tone);
    tones.slice(1).forEach((t, i) => { if (i > 0) expect(t).not.toBe(tones[i]); });
  });
});

describe('the share line', () => {
  it('first name and three counts, plain invitation when there is no public link', () => {
    expect(shareParts(data(), WRAPPED_COPY)).toBe('40 lesson plans · 12 classes taught · 3 quizzes');
    expect(shareText(data(), WRAPPED_COPY)).toBe("Ayesha's 2026 on Rumi: 40 lesson plans · 12 classes taught · 3 quizzes.\nTry Rumi on WhatsApp");
  });
  it('carries the public link only when the server sent one', () => {
    const d = parseWrapped({ ...base, shareUrl: 'https://p.example.org/w/abc.def' })!;
    expect(shareText(d, WRAPPED_COPY)).toMatch(/\nhttps:\/\/p\.example\.org\/w\/abc\.def$/);
    expect(parseWrapped({ ...base, shareUrl: 'http://insecure' })!.shareUrl).toBeNull();
  });
  it('Urdu line', () => {
    expect(shareText(data(), WRAPPED_COPY_UR)).toContain('Ayesha کا 2026 رومی کے ساتھ');
  });
  it('the WhatsApp href encodes the text', () => {
    expect(whatsappShareHref('a b\nc')).toBe(`${WHATSAPP_URL_PICKER}?text=a%20b%0Ac`);
  });
});

describe('what the server sends is checked', () => {
  it('drops a card of an unknown kind or a bad count; never a zero', () => {
    const d = parseWrapped({ ...base, cards: [{ kind: 'secrets', n: 5 }, { kind: 'plans', n: 0 }, { kind: 'plans', n: 2.5 }, { kind: 'papers', n: 1 }] })!;
    expect(d.cards).toEqual([{ kind: 'papers', n: 1 }]);
  });
  it('an unsuccessful or malformed answer is not drawn', () => {
    expect(parseWrapped({ success: false })).toBeNull();
    expect(parseWrapped(null)).toBeNull();
    expect(parseWrapped({ ...base, year: 'x' })).toBeNull();
  });
  it('no cards → empty, and no share', () => {
    const d = parseWrapped({ ...base, cards: [] })!;
    expect(d.empty).toBe(true);
    expect(d.share).toBeNull();
  });
});
