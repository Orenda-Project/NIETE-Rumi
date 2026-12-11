import type { QueuedOutcome, VisitMemory } from './visitStore';

/**
 * sa_resend_unknown (bd-ehz254.37): the drain says the server never made a session this phone holds (unknown_session:
 * its Present was refused or never arrived), so the child's answers and recordings can never go up. Prod 8-11 Dec:
 * 16 such sessions, retried for days. Re-send that child's Present once, with the phone's own session id, through the
 * outbox: if the server takes it, the session exists and the test goes up on the next drain; if it refuses, the refusal
 * is logged with its reason on the server and kept in `refused` here. Never twice for one session (`resent`), never for
 * a child since marked absent or refused, never while a Present for it is still queued. Nothing is deleted.
 */

/** A visit key's school and named grade: assess:<schoolId>:<YYYY-MM-DD>[:g<n>] (visitStore.visitKey). */
export function visitKeyParts(key: string): { schoolId: string; grade?: number } | null {
  const m = /^assess:([^:]+):\d{4}-\d{2}-\d{2}(?::g([1-9]))?$/.exec(key);
  if (!m) return null;
  return m[2] ? { schoolId: m[1], grade: Number(m[2]) } : { schoolId: m[1] };
}

/** The visit with a Present queued again for each of its sessions in `unknown`; the same object when none applies. */
export function resendUnknown(key: string, m: VisitMemory, unknown: Set<string>, mint: () => string, now: number): VisitMemory {
  const parts = visitKeyParts(key);
  if (!parts) return m;
  const queuedIds = new Set(m.queue.map((q) => q.clientSessionId).filter(Boolean));
  const due = Object.entries(m.sessions).filter(([drawId, s]) =>
    unknown.has(s.id) && s.sent && !s.resent && !m.outcomes[drawId] && !queuedIds.has(s.id));
  if (!due.length) return m;
  const visitId = m.list?.visit?.visitId ?? null;
  const added: QueuedOutcome[] = due.map(([drawId, s]) => ({
    qid: mint(), at: now, schoolId: parts.schoolId, visitId, drawId, outcome: 'present', clientSessionId: s.id, block: s.block,
    ...(parts.grade ? { grade: parts.grade } : {}),
  }));
  const sessions = { ...m.sessions };
  for (const [drawId, s] of due) sessions[drawId] = { ...s, resent: true };
  return { ...m, sessions, queue: [...m.queue, ...added] };
}
