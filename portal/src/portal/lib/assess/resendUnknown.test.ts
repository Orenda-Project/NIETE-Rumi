import { describe, expect, it } from 'vitest';
import { resendUnknown, visitKeyParts } from './resendUnknown';
import type { VisitMemory } from './visitStore';

const SCHOOL = '7b730851-4673-4724-b609-4004a1fd4017';
const KEY = `assess:${SCHOOL}:2026-12-09:g4`;
const ID = '205dc14a-47bb-47bf-9771-3060068e4889';
const OTHER_ID = '86aeebc8-1fbd-42e3-9b66-3b3824314e36';

function memory(over: Partial<VisitMemory> = {}): VisitMemory {
  return {
    startedAt: 1, list: null, finished: {}, stopped: {}, outcomes: {}, queue: [], refused: [], preflight: null, elsewhere: {},
    sessions: { d1: { id: ID, block: 'B2', sent: true }, d2: { id: OTHER_ID, block: 'B3', sent: true } },
    ...over,
  };
}
const mint = () => 'q-new';

describe('visitKeyParts', () => {
  it('reads the school and the named grade from a visit key', () => {
    expect(visitKeyParts(KEY)).toEqual({ schoolId: SCHOOL, grade: 4 });
    expect(visitKeyParts(`assess:${SCHOOL}:2026-12-09`)).toEqual({ schoolId: SCHOOL });
    expect(visitKeyParts('sa:mic_ok')).toBeNull();
  });
});

describe('resendUnknown (sa_resend_unknown)', () => {
  it("queues the child's Present again, once, for a session the server does not know", () => {
    const m = memory({ list: { visit: { visitId: null, visitKey: 'day:x' } } as VisitMemory['list'] });
    const next = resendUnknown(KEY, m, new Set([ID]), mint, 1000);
    expect(next.queue).toEqual([{
      qid: 'q-new', at: 1000, schoolId: SCHOOL, visitId: null, drawId: 'd1', outcome: 'present', clientSessionId: ID, block: 'B2', grade: 4,
    }]);
    expect(next.sessions.d1.resent).toBe(true);
    expect(next.sessions.d2.resent).toBeUndefined();
    // the next drain says the same: nothing is queued twice
    expect(resendUnknown(KEY, next, new Set([ID]), mint, 2000)).toBe(next);
  });

  it("keeps the observe visit's id when the list was on one", () => {
    const m = memory({ list: { visit: { visitId: 'v-1', visitKey: null } } as VisitMemory['list'] });
    expect(resendUnknown(KEY, m, new Set([ID]), mint, 1).queue[0].visitId).toBe('v-1');
  });

  it('leaves a visit alone when none of its sessions is unknown, or its Present is still queued', () => {
    const m = memory();
    expect(resendUnknown(KEY, m, new Set(['nope']), mint, 1)).toBe(m);
    const queued = memory({ queue: [{ qid: 'a', at: 1, schoolId: SCHOOL, visitId: null, drawId: 'd1', outcome: 'present', clientSessionId: ID }] });
    expect(resendUnknown(KEY, queued, new Set([ID]), mint, 1)).toBe(queued);
  });

  it('never re-sends for a child since marked absent or refused, or a Present never sent', () => {
    const marked = memory({ outcomes: { d1: { outcome: 'absent', name: 'x' } } });
    expect(resendUnknown(KEY, marked, new Set([ID]), mint, 1)).toBe(marked);
    const unsent = memory({ sessions: { d1: { id: ID, block: 'B2', sent: false } } });
    expect(resendUnknown(KEY, unsent, new Set([ID]), mint, 1)).toBe(unsent);
  });

  it('a key that is not a visit is left alone', () => {
    const m = memory();
    expect(resendUnknown('assess:', m, new Set([ID]), mint, 1)).toBe(m);
  });
});
