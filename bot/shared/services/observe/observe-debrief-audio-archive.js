'use strict';
/**
 * bd-75lkrv (q437): keep a coach's WhatsApp voice debrief.
 *
 * processDebriefRecording used to download the WhatsApp media, transcribe it and delete the temp
 * file, keeping only the media id. Meta drops a media id in about three weeks, so the audio of
 * every WhatsApp debrief was lost. The bytes are now put in R2 right after the download, under a
 * key made from the session and the media id, and the key is saved as observer_debrief.audio_r2_key
 * (the field a portal debrief already uses, so the portal player finds it).
 *
 * The key tree is the one bd-2822 used for its one-off backfill (observe_debrief_audio/).
 *
 * Best-effort: nothing here ever throws. A failed archive must not cost the coach her feedback.
 * Never overwrites: a key that already exists is reused as it is.
 */

const { logToFile } = require('../../utils/logger');

const PREFIX = 'observe_debrief_audio';

const EXTENSIONS = [
  [/aac/i, '.aac'],
  [/mp4|m4a/i, '.m4a'],
  [/mpeg|mp3/i, '.mp3'],
  [/webm/i, '.webm'],
  [/wav/i, '.wav'],
  [/amr/i, '.amr'],
  [/opus|ogg/i, '.ogg'],
];

function extensionFor(mime) {
  if (!mime || typeof mime !== 'string') return '.ogg';
  const hit = EXTENSIONS.find(([re]) => re.test(mime));
  return hit ? hit[1] : '.ogg';
}

/** observe_debrief_audio/<sessionId>/<mediaId>.<ext>: deterministic, so a re-run finds what is there. */
function debriefAudioKey(sessionId, audioId, mime) {
  return `${PREFIX}/${sessionId}/${audioId}${extensionFor(mime)}`;
}

function contentTypeFor(mime) {
  const base = typeof mime === 'string' ? mime.split(';')[0].trim() : '';
  return /^audio\//.test(base) ? base : 'audio/ogg';
}

/**
 * Put the debrief's bytes in R2 unless that key already holds an object.
 * @returns {Promise<string|null>} the key now holding the audio, or null if it could not be kept
 */
async function archiveDebriefAudio({ sessionId, audioId, buffer, mime, r2 }) {
  try {
    if (!sessionId || !audioId || !buffer || !buffer.length) return null;
    const store = r2 || require('../../storage/r2');
    const key = debriefAudioKey(sessionId, audioId, mime);
    const head = await store.headObject(key);
    if (head && head.exists) return key; // never overwrite
    await store.uploadBuffer(buffer, key, contentTypeFor(mime), {
      metadata: { sessionId: String(sessionId), audioId: String(audioId), kind: 'observe-debrief' },
    });
    logToFile('🗄️ observe debrief: audio archived to R2', { sessionId, key, bytes: buffer.length });
    return key;
  } catch (err) {
    logToFile('⚠️ observe debrief: audio archive failed (non-fatal, feedback continues)', {
      sessionId, error: err && err.message,
    }, 'warn');
    return null;
  }
}

module.exports = { archiveDebriefAudio, debriefAudioKey, extensionFor, PREFIX };
