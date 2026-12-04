/**
 * bd-upejat.211: hand a paper's message back at shutdown as a FRESH copy.
 *
 * Handing a message back by visibility (VisibilityTimeout 0) keeps it the same message, and every
 * claim of it counts as a receive. The main queue moves a message to the DLQ after 3 receives, and a
 * rolling deploy can hand one paper back several times (the worker making it, then each replica that
 * claims it from a long poll while it is itself shutting down). On 2 Dec 06:07Z that pushed a G5
 * paper out of reach: its row stayed `queued` and nothing ever built it.
 *
 * A fresh copy (same body, same group, new deduplication id) starts again at receive 0. The old
 * message is deleted after the copy is out; a delete that fails is logged and left — the
 * orchestrator's duplicate guard (_onDuplicate) already bounds a second delivery.
 *
 * Throws when the copy cannot be sent, and the caller then falls back to the visibility hand-back.
 */

const { logToFile } = require('../../utils/logger');

/** Job types whose shutdown hand-back goes out fresh. */
const FRESH_JOB_TYPES = new Set(['assessment_generate']);

/** True for a job this module should hand back: a paper from the main queue whose body we hold. */
function wantsFresh(meta) {
  return Boolean(meta && meta.body && FRESH_JOB_TYPES.has(meta.jobType) && (meta.sourceQueue || 'main') === 'main');
}

/**
 * @param {{queueUrl: string, sqs: object}} queue  the SQS queue service (main queue)
 * @param {string} receiptHandle  the message being handed back
 * @param {object} body           the message body as received
 * @param {number} [now]
 * @returns {Promise<{messageId: string}>}
 */
async function handBackAsFresh(queue, receiptHandle, body, now = Date.now()) {
  const url = queue && queue.queueUrl;
  if (!url) throw new Error('SQS Queue not configured');
  if (!body || typeof body !== 'object') throw new Error('no message body to hand back');

  const groupId = String(body.sessionId || body.groupId || (body.payload && body.payload.requestId) || 'handback');
  const requestId = (body.payload && body.payload.requestId) || groupId;
  const params = {
    QueueUrl: url,
    MessageBody: JSON.stringify(body),
    MessageAttributes: {
      jobType: { DataType: 'String', StringValue: String(body.jobType) },
      groupId: { DataType: 'String', StringValue: groupId },
    },
  };
  if (url.endsWith('.fifo')) {
    params.MessageGroupId = groupId;
    params.MessageDeduplicationId = `${requestId}-handback-${now}`.slice(0, 128);
  }

  const sent = await queue.sqs.sendMessage(params).promise();
  try {
    await queue.sqs.deleteMessage({ QueueUrl: url, ReceiptHandle: receiptHandle }).promise();
  } catch (err) {
    logToFile('⚠️ Fresh copy sent but the old message could not be deleted; the duplicate guard covers it', {
      requestId, error: err.message,
    });
  }
  logToFile('🔁 Paper handed back as a fresh message', { requestId, jobType: body.jobType, messageId: sent.MessageId });
  return { messageId: sent.MessageId };
}

module.exports = { handBackAsFresh, wantsFresh, FRESH_JOB_TYPES };
