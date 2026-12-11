/**
 * R2 Storage Service for Observability Portal
 * Proxies authenticated file downloads from private R2 bucket
 * Generates presigned URLs for client-side access
 */

const { S3Client, GetObjectCommand, HeadObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
require('dotenv').config();

// Lazy R2 client — resolved on first use, not at module load, so requiring
// this service (e.g. transitively from dashboard/index.js) never depends on
// R2 env vars being set. Mirrors the bot's lazy-client pattern + the
// no-eager-sdk-construction guard contract.
let _r2Client = null;
function getR2Client() {
  if (_r2Client) return _r2Client;
  _r2Client = new S3Client({
    region: 'auto',
    endpoint: process.env.R2_ENDPOINT,
    credentials: {
      accessKeyId: process.env.R2_ACCESS_KEY_ID,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
    },
  });
  return _r2Client;
}

const BUCKET_NAME = process.env.R2_BUCKET_NAME;

/**
 * Download file from R2 storage (buffers entire file)
 * Use streamFromR2() for large files like audio to reduce latency
 * @param {string} key - R2 object key (e.g., "reports/userId/sessionId_report.pdf")
 * @returns {Promise<Buffer>} File buffer
 */
async function downloadFromR2(key) {
  try {
    const command = new GetObjectCommand({
      Bucket: BUCKET_NAME,
      Key: key,
    });

    const response = await getR2Client().send(command);

    // Convert stream to buffer
    const chunks = [];
    for await (const chunk of response.Body) {
      chunks.push(chunk);
    }

    const buffer = Buffer.concat(chunks);
    console.log(`✅ Downloaded from R2: ${key} (${buffer.length} bytes)`);
    return buffer;
  } catch (error) {
    console.error('❌ Error downloading from R2:', error);
    throw error;
  }
}

/**
 * Stream file from R2 storage (for large files like audio)
 * Reduces latency - client starts receiving data immediately
 * @param {string} key - R2 object key
 * @returns {Promise<{stream: ReadableStream, contentLength: number, contentType: string}>}
 */
async function streamFromR2(key) {
  try {
    const command = new GetObjectCommand({
      Bucket: BUCKET_NAME,
      Key: key,
    });

    const response = await getR2Client().send(command);
    console.log(`✅ Streaming from R2: ${key} (${response.ContentLength} bytes)`);

    return {
      stream: response.Body,
      contentLength: response.ContentLength,
      contentType: response.ContentType || getContentTypeFromKey(key)
    };
  } catch (error) {
    console.error('❌ Error streaming from R2:', error);
    throw error;
  }
}

/**
 * One whole object as bytes, in a named bucket (default R2_BUCKET_NAME), quietly (a page asks for many small files):
 * {bytes, contentType}, or null when storage has no such object. Any other failure throws.
 * @param {string} key
 * @param {{bucket?: string}} [opts]
 * @returns {Promise<{bytes: Buffer, contentType: string|undefined}|null>}
 */
async function getObjectBytes(key, { bucket } = {}) {
  let response;
  try {
    response = await getR2Client().send(new GetObjectCommand({ Bucket: bucket || BUCKET_NAME, Key: key }));
  } catch (error) {
    const status = error && error.$metadata && error.$metadata.httpStatusCode;
    if (status === 404 || (error && (error.name === 'NoSuchKey' || error.name === 'NotFound'))) return null;
    throw error;
  }
  const chunks = [];
  for await (const chunk of response.Body) chunks.push(chunk);
  return { bytes: Buffer.concat(chunks), contentType: response.ContentType };
}

/**
 * bd-lbqlym — presign by KEY (the adaptive-bitrate files live under training/abr/ and are never stored as URLs).
 * Inline Content-Type override as generatePresignedUrl does, so .mp4 plays and .m3u8 is not downloaded.
 * @param {string} key
 * @param {number} expiresIn seconds
 * @returns {Promise<string|null>}
 */
async function presignKey(key, expiresIn = 3600) {
  try {
    const command = new GetObjectCommand({ Bucket: BUCKET_NAME, Key: key, ...buildResponseOverrides(key, {}) });
    return await getSignedUrl(getR2Client(), command, { expiresIn });
  } catch (error) {
    console.error('❌ Error presigning key:', error.message);
    return null;
  }
}

/**
 * Does this key exist? true / false; a failure that is not "not found" (R2 unreachable, bad credentials) is thrown, so the
 * caller can tell "absent" from "could not tell".
 * @param {string} key
 * @returns {Promise<boolean>}
 */
async function objectExists(key) {
  try {
    await getR2Client().send(new HeadObjectCommand({ Bucket: BUCKET_NAME, Key: key }));
    return true;
  } catch (error) {
    const status = error && error.$metadata && error.$metadata.httpStatusCode;
    if (status === 404 || (error && (error.name === 'NotFound' || error.name === 'NoSuchKey'))) return false;
    throw error;
  }
}

/** A small text object (a playlist) as a string; null when it does not exist. */
async function getObjectText(key) {
  const got = await getObjectBytes(key);
  return got ? got.bytes.toString('utf8') : null;
}

/**
 * One byte range of an object as a stream, for the sandbox proxy where R2's CORS does not allow the portal origin.
 * @param {string} key
 * @param {string} [range] e.g. 'bytes=0-9'
 * @returns {Promise<{status:number, headers:object, body:object}|null>} null when the object does not exist
 */
async function openRange(key, range) {
  let r;
  try {
    r = await getR2Client().send(new GetObjectCommand({ Bucket: BUCKET_NAME, Key: key, ...(range ? { Range: range } : {}) }));
  } catch (error) {
    const status = error && error.$metadata && error.$metadata.httpStatusCode;
    if (status === 404 || (error && (error.name === 'NoSuchKey' || error.name === 'NotFound'))) return null;
    throw error;
  }
  const headers = { 'accept-ranges': 'bytes', 'content-type': r.ContentType || getContentTypeFromKey(key) };
  if (r.ContentLength !== undefined) headers['content-length'] = String(r.ContentLength);
  if (r.ContentRange) headers['content-range'] = r.ContentRange;
  return { status: r.ContentRange ? 206 : 200, headers, body: r.Body };
}

/**
 * Extract R2 key from public URL
 * @param {string} url - R2 URL (e.g., "https://...r2.../bucket/key")
 * @returns {string} R2 key
 */
function extractKeyFromUrl(url) {
  // URL format: https://endpoint/bucket/key
  // We need to extract everything after the bucket name
  const bucketIndex = url.indexOf(`/${BUCKET_NAME}/`);
  if (bucketIndex === -1) {
    throw new Error(`Could not extract R2 key from URL: ${url}`);
  }
  return url.substring(bucketIndex + `/${BUCKET_NAME}/`.length);
}

/**
 * Get content type from R2 key/filename
 * @param {string} key - R2 key
 * @returns {string} MIME type
 */
function getContentTypeFromKey(key) {
  const ext = key.split('.').pop().toLowerCase();
  const types = {
    'pdf': 'application/pdf',
    'mp3': 'audio/mpeg',
    'ogg': 'audio/ogg',
    'opus': 'audio/opus',
    'wav': 'audio/wav',
    'm4a': 'audio/mp4',
    'mp4': 'video/mp4',
    'png': 'image/png',
    'jpg': 'image/jpeg',
    'jpeg': 'image/jpeg',
    'doc': 'application/msword',
    'docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  };
  return types[ext] || 'application/octet-stream';
}

/**
 * Content types we are willing to ASSERT at presign time.
 *
 * Deliberately narrower than getContentTypeFromKey(): that helper falls back
 * to application/octet-stream, which is exactly the value that makes a browser
 * download instead of render. Here an unknown extension returns null, and the
 * caller then signs no overrides at all — the object's stored metadata wins,
 * which is no worse than today and never mislabels a file we can't identify.
 *
 * SVG is intentionally absent: serving it inline turns an uploaded file into
 * executable markup in the viewer's tab. Unknown → untouched is the safer rule.
 */
const INLINE_CONTENT_TYPES = {
  pdf: 'application/pdf',
  // video
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  // audio
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/opus',
  wav: 'audio/wav',
  // images
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  // text / documents (documents still download in most browsers — the value
  // here is a CORRECT type, so the download is named and opened by the right app)
  txt: 'text/plain; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

/** Strip query/fragment off a key so `a.pdf?v=2` still reads as a PDF. */
function _bareKey(key) {
  return String(key || '').split(/[?#]/)[0];
}

/**
 * Content type for a key, or null when the extension is unrecognised.
 * @param {string} key - R2 object key or filename
 * @returns {string|null} MIME type, or null if we should not assert one
 */
function getInlineContentTypeFromKey(key) {
  const bare = _bareKey(key);
  const base = bare.split('/').pop();
  if (!base.includes('.')) return null;
  const ext = base.split('.').pop().toLowerCase();
  return INLINE_CONTENT_TYPES[ext] || null;
}

/** Last path segment of a key, percent-decoded when possible. */
function _filenameFromKey(key) {
  const base = _bareKey(key).split('/').pop() || 'download';
  try {
    return decodeURIComponent(base);
  } catch (_) {
    return base;
  }
}

/**
 * Build a Content-Disposition value for `attachment`.
 * The ASCII filename is conservatively sanitised (CR/LF and quotes would let a
 * DB-sourced name inject header syntax); a non-ASCII name additionally gets an
 * RFC 5987 `filename*` so the real name survives.
 */
function _attachmentDisposition(filename) {
  const raw = String(filename || 'download');
  const ascii = raw.replace(/[^A-Za-z0-9 ._\-()[\]]/g, '_') || 'download';
  let value = `attachment; filename="${ascii}"`;
  // eslint-disable-next-line no-control-regex
  if (/[^\x00-\x7F]/.test(raw)) {
    // eslint-disable-next-line no-control-regex
    const clean = raw.replace(/[\x00-\x1F\x7F]/g, '');
    value += `; filename*=UTF-8''${encodeURIComponent(clean)}`;
  }
  return value;
}

/**
 * Response-header overrides for a presigned GET.
 *
 * ⚠️ These become SIGNED query params (`response-content-disposition`,
 * `response-content-type`). They are covered by the SigV4 signature, so they
 * MUST be handed to the GetObjectCommand before getSignedUrl runs. Appending
 * them to an already-signed URL yields 403 SignatureDoesNotMatch.
 *
 * @param {string} key - R2 object key
 * @param {object} [options]
 * @param {'inline'|'attachment'|null} [options.disposition='inline'] - null/'none' opts out entirely
 * @param {string} [options.filename] - attachment filename (defaults to the key's basename)
 * @returns {object} Partial GetObjectCommand input ({} when nothing should be overridden)
 */
function buildResponseOverrides(key, options) {
  const opts = options || {}; // callers forward an optional arg — null must not throw
  const disposition = opts.disposition === undefined ? 'inline' : opts.disposition;
  if (!disposition || disposition === 'none') return {};

  const contentType = getInlineContentTypeFromKey(key);

  if (disposition === 'attachment') {
    // Explicit user intent — force it even for an unrecognised extension.
    const overrides = {
      ResponseContentDisposition: _attachmentDisposition(options.filename || _filenameFromKey(key)),
    };
    if (contentType) overrides.ResponseContentType = contentType;
    return overrides;
  }

  // inline: only worth asserting when we actually know the type. Forcing
  // `inline` with application/octet-stream downloads anyway, so guessing gains
  // nothing and could override correct stored metadata.
  if (!contentType) return {};
  return { ResponseContentDisposition: 'inline', ResponseContentType: contentType };
}

/**
 * Check if URL is a valid R2 URL (not a local path)
 * @param {string} url - URL to check
 * @returns {boolean} True if valid R2 URL
 */
function isValidR2Url(url) {
  if (!url) return false;
  return url.includes('r2.cloudflarestorage.com') ||
         url.includes('.r2.dev') ||
         (process.env.R2_ENDPOINT && url.includes(process.env.R2_ENDPOINT));
}

/**
 * Generate a presigned URL for R2 object
 * Issue #25, #26: Fix videos not playing and downloads returning HTML
 *
 * Defaults to INLINE rendering with a Content-Type inferred from the key's
 * extension. The training library was migrated by an external tool, so stored
 * object metadata is inconsistent (some objects are application/octet-stream,
 * some carry `attachment`) — signing the response headers per request makes
 * behaviour uniform without mutating a single object.
 *
 * ⚠️ The overrides are part of the SIGNATURE. Never append
 * `response-content-disposition` to a URL this function already returned —
 * R2 answers 403 SignatureDoesNotMatch. Pass `options` here instead.
 *
 * @param {string} r2Url - Full R2 URL (https://...r2.cloudflarestorage.com/bucket/key)
 * @param {number} expiresIn - Expiry time in seconds (default: 1 hour)
 * @param {object} [options] - see buildResponseOverrides ({ disposition, filename })
 * @returns {Promise<string|null>} Presigned URL or null if invalid
 */
async function generatePresignedUrl(r2Url, expiresIn = 3600, options = {}) {
  try {
    // Skip if URL is invalid (local path, null, etc.)
    if (!isValidR2Url(r2Url)) {
      console.warn(`⚠️ Cannot generate presigned URL for invalid R2 URL: ${r2Url}`);
      return null;
    }

    const key = extractKeyFromUrl(r2Url);

    const command = new GetObjectCommand({
      Bucket: BUCKET_NAME,
      Key: key,
      ...buildResponseOverrides(key, options),
    });

    const presignedUrl = await getSignedUrl(getR2Client(), command, { expiresIn });
    console.log(`✅ Generated presigned URL for: ${key} (expires in ${expiresIn}s)`);
    return presignedUrl;
  } catch (error) {
    console.error('❌ Error generating presigned URL:', error.message);
    return null;
  }
}

/**
 * Generate presigned URLs for an array of R2 URLs
 * Issue #20: Fix thumbnails not appearing
 * @param {string[]} urls - Array of R2 URLs
 * @param {number} expiresIn - Expiry time in seconds
 * @param {object} [options] - disposition/filename overrides, applied to every URL
 * @returns {Promise<string[]>} Array of presigned URLs (invalid URLs remain as-is)
 */
async function generatePresignedUrls(urls, expiresIn = 3600, options = {}) {
  if (!urls || !Array.isArray(urls)) return [];

  const presignedUrls = await Promise.all(
    urls.map(async (url) => {
      if (typeof url !== 'string') return url;
      const presigned = await generatePresignedUrl(url, expiresIn, options);
      return presigned || url; // Return original if presigning fails
    })
  );

  return presignedUrls;
}

module.exports = {
  downloadFromR2,
  getObjectBytes,
  getObjectText,
  objectExists,
  presignKey,
  openRange,
  streamFromR2,
  extractKeyFromUrl,
  getContentTypeFromKey,
  getInlineContentTypeFromKey,
  buildResponseOverrides,
  isValidR2Url,
  generatePresignedUrl,
  generatePresignedUrls,
};
