import api from '../../services/api';

/**
 * The quick check's three sends (start, check, finish) on a weak signal.
 *
 * Why: the shared API client has no timeout, so on a dropping connection a Check tap could spin for
 * minutes before the phone gave up. Gilgit-Baltistan teachers reported "about 3 minutes" before the
 * next question (Dec 2026), while the server itself answers in a second or two. Each try now has a
 * time limit, and a try that never reached the server, or that the server could not finish (502,
 * 503, 504), is tried again after a short pause. Anything else (a 409, a 404) is the server's
 * answer and goes straight back to the caller, which already handles it. After the last try the
 * caller shows its existing "Not sent", so she can tap again within a minute, not after three.
 *
 * Every retry is safe because all three routes are repeatable on the server: start resumes the open
 * attempt, a second check of a saved answer returns 409 already_answered with that answer's verdict,
 * and finish on a finished attempt returns the saved result.
 */
export const QUIZ_SEND_TIMEOUT_MS = 20_000;
export const QUIZ_SEND_TRIES = 3;
export const QUIZ_SEND_PAUSE_MS = 2_000;

/** The pause before a retry; tests of a page that retries set it to 0 so a no-signal case runs at once. */
export const quizSendTiming = { pauseMs: QUIZ_SEND_PAUSE_MS };

type HttpError = { response?: { status?: number } };

/** No answer from the server at all (timeout, connection lost), or a gateway/availability failure. */
export function isWorthRetrying(err: unknown): boolean {
  const status = (err as HttpError)?.response?.status;
  if (status == null) return true;
  return status === 502 || status === 503 || status === 504;
}

const pause = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

export async function postQuiz<T = unknown>(
  url: string,
  body?: unknown,
  { tries = QUIZ_SEND_TRIES, timeoutMs = QUIZ_SEND_TIMEOUT_MS, pauseMs = quizSendTiming.pauseMs } = {},
): Promise<{ data: T }> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= tries; attempt += 1) {
    try {
      return await api.post(url, body, { timeout: timeoutMs });
    } catch (err) {
      lastErr = err;
      if (attempt === tries || !isWorthRetrying(err)) throw err;
      await pause(pauseMs * attempt);
    }
  }
  throw lastErr;
}
