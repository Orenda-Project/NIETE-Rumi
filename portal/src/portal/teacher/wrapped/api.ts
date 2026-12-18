import api from '../../services/api';

/**
 * GET /api/portal/me/wrapped — her own 2026 in counts, read live for her by the server. Never throws:
 * { status: 'ok', data } | { status: 'off' } (switch off: 404) | { status: 'error' }.
 * A card exists only where she has data; counts only, never a score; her first name only.
 */
export type WrappedKind = 'plans' | 'taught' | 'coached' | 'quizzes' | 'papers';
export const WRAPPED_KINDS: readonly WrappedKind[] = ['plans', 'taught', 'coached', 'quizzes', 'papers'];

export type WrappedCard = { kind: WrappedKind; n: number; topSubject?: string | null; played?: number };
/** A teacher like her. Who is introduced to whom is the owner's rule (queue #499), so the server sends none for now. */
export type WrappedPeer = { firstName: string; why: string; connectUrl: string };
export type WrappedShare = { firstName: string | null; counts: { kind: WrappedKind; n: number }[] };
export type WrappedData = {
  year: number;
  firstName: string | null;
  empty: boolean;
  busiestMonth: number | null;
  cards: WrappedCard[];
  peer: WrappedPeer | null;
  share: WrappedShare | null;
  shareUrl: string | null;
};
export type WrappedLoad = { status: 'ok'; data: WrappedData } | { status: 'off' } | { status: 'error' };

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isKind = (v: unknown): v is WrappedKind => typeof v === 'string' && (WRAPPED_KINDS as readonly string[]).includes(v);
const wholeCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0;

/** Each card checked; a malformed one is dropped, never drawn. */
export function parseCards(raw: unknown): WrappedCard[] {
  if (!Array.isArray(raw)) return [];
  const out: WrappedCard[] = [];
  for (const c of raw) {
    if (!isObj(c) || !isKind(c.kind) || !wholeCount(c.n)) continue;
    out.push({
      kind: c.kind, n: c.n,
      ...(typeof c.topSubject === 'string' && c.topSubject ? { topSubject: c.topSubject } : {}),
      ...(wholeCount(c.played) ? { played: c.played } : {}),
    });
  }
  return out;
}

function parseShare(raw: unknown): WrappedShare | null {
  if (!isObj(raw)) return null;
  const counts = (Array.isArray(raw.counts) ? raw.counts : [])
    .filter((c): c is { kind: WrappedKind; n: number } => isObj(c) && isKind(c.kind) && wholeCount(c.n)).slice(0, 3);
  return counts.length ? { firstName: typeof raw.firstName === 'string' && raw.firstName ? raw.firstName : null, counts } : null;
}

function parsePeer(raw: unknown): WrappedPeer | null {
  if (!isObj(raw) || typeof raw.firstName !== 'string' || typeof raw.why !== 'string' || typeof raw.connectUrl !== 'string') return null;
  return /^https:\/\//.test(raw.connectUrl) ? { firstName: raw.firstName, why: raw.why, connectUrl: raw.connectUrl } : null;
}

export function parseWrapped(body: unknown): WrappedData | null {
  if (!isObj(body) || body.success !== true || !Number.isInteger(body.year)) return null;
  const cards = parseCards(body.cards);
  const month = body.busiestMonth;
  return {
    year: body.year as number,
    firstName: typeof body.firstName === 'string' && body.firstName ? body.firstName : null,
    empty: cards.length === 0,
    busiestMonth: Number.isInteger(month) && (month as number) >= 1 && (month as number) <= 12 ? (month as number) : null,
    cards,
    peer: parsePeer(body.peer),
    share: cards.length ? parseShare(body.share) : null,
    shareUrl: typeof body.shareUrl === 'string' && /^https:\/\//.test(body.shareUrl) ? body.shareUrl : null,
  };
}

export async function loadWrapped(): Promise<WrappedLoad> {
  try {
    const { data } = await api.get('/me/wrapped');
    const parsed = parseWrapped(data);
    return parsed ? { status: 'ok', data: parsed } : { status: 'error' };
  } catch (err) {
    const status = (err as { response?: { status?: number } })?.response?.status;
    return status === 404 ? { status: 'off' } : { status: 'error' };
  }
}
