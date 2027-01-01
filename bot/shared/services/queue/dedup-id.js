/**
 * The id that makes two requests for the same piece of work one job. Both queue drivers use it, and it has a file of
 * its own so the Redis driver can read it without loading the AWS SDK.
 */

/**
 * The FIFO dedup key. Extracted so it can be tested directly: a template nested three deep inside the send could only
 * be checked by parsing the source, which is how a broken key went unnoticed twice.
 *
 * - It must include the phase: the observe teacher-report flow queues preview -> deliver -> teacher_tap under one
 *   jobType, and a coach taps "send" seconds after the preview, inside the 5-MINUTE window.
 * - It must include the payload nonce (`dedupNonce`): queueObserveDebrief sets one, and the language toggle re-queues
 *   the SAME phase, so the nonce is the only thing that tells the re-render from the first one.
 * Jobs with neither keep their historical id exactly. SQS caps the id at 128.
 */
function buildDedupId(sessionId, jobType, payload) {
  const phase = payload && payload.phase ? `-${payload.phase}` : '';
  const nonce = payload && payload.dedupNonce ? `-${payload.dedupNonce}` : '';
  return `${sessionId}-${jobType}${phase}${nonce}`.slice(0, 128);
}

module.exports = { buildDedupId };
