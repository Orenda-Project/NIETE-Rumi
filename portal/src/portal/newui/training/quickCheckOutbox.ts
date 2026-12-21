/**
 * Quick-check answers marked on the phone and not yet saved on the server (training_quiz_phone_marking).
 *
 * One list per attempt, in question order, kept in the phone's storage so a closed page or a reload loses
 * nothing: the next open of the same quick check reads it back and sends what is left. The server takes
 * answers only in question order, so the list is sent front first, one at a time.
 *
 * Storage can be missing or full inside WhatsApp's browser; every read and write here swallows that, and the
 * page still holds the list in memory for as long as it is open.
 */
export type PendingAnswer = { question_id: number; chosen_option: string };

const keyFor = (attemptId: string) => `quick-check-outbox:${attemptId}`;

export function readOutbox(attemptId: string): PendingAnswer[] {
  try {
    const raw = window.localStorage.getItem(keyFor(attemptId));
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list)
      ? list.filter((a) => a && Number.isFinite(Number(a.question_id)) && typeof a.chosen_option === 'string')
        .map((a) => ({ question_id: Number(a.question_id), chosen_option: a.chosen_option }))
      : [];
  } catch {
    return [];
  }
}

export function writeOutbox(attemptId: string, list: PendingAnswer[]): void {
  try {
    if (list.length) window.localStorage.setItem(keyFor(attemptId), JSON.stringify(list));
    else window.localStorage.removeItem(keyFor(attemptId));
  } catch {
    /* storage unavailable: the in-memory list still sends while the page is open */
  }
}
