/**
 * Request Timeout Middleware
 *
 * Prevents hung requests from blocking workers indefinitely.
 * Different timeouts for different route types.
 *
 * Issue: No explicit request timeouts causing hung requests
 * Solution: Configurable timeouts based on route patterns
 */
const { loggedAddress } = require('../lib/logged-address');

// Default timeouts (in milliseconds)
const DEFAULT_TIMEOUT = 30000; // 30 seconds for normal routes
const GPT_TIMEOUT = 120000; // 120 seconds for GPT-heavy routes
const STATIC_TIMEOUT = 10000; // 10 seconds for static files

// Routes that need longer timeouts (GPT processing or heavy queries)
const GPT_HEAVY_ROUTES = [
  '/observability/api/coaching/session/',
  '/observability/api/transcript/',
  '/observability/api/ama',
  '/api/portal/coaching-session/',
  '/api/portal/coaching-analytics',
  '/observability/retention' // MV fallback can be slow during optimization
];

/**
 * Exact paths that get the GPT budget. Matched against req.path as this middleware sees it:
 * it is mounted at the app (dashboard/index.js), so that is the full /api/portal/... path.
 *
 * bd-te5lae — a written capstone submit marks every answer with the bot's grader, one LLM
 * call per answer in sequence. On the 30 s default the middleware answered 503 mid-marking,
 * the handler went on and could still record the attempt, and then wrote its own response
 * onto a finished one. The route caps marking at CAPSTONE_MARKING_DEADLINE_MS, which leaves
 * the rest of this budget for the two inserts and the certificate call.
 */
const GPT_HEAVY_PATTERNS = [
  /^\/api\/portal\/training\/level\/\d+\/capstone\/attempts\/?$/
];

/**
 * bd-ehz254.25 — joining a recording sent in pieces: the bot reads every piece back and writes the whole file, and the
 * portal waits up to PIECES_JOIN_TIMEOUT_MS (120 s, services/portal-coaching.client.js) for it. On the 30 s default the
 * teacher got an error while the join went on and landed (production 30 Nov: three failed asks at 30 s, joined at 239 s).
 * Longer than the relay's wait, so the bot's answer (or the relay's own 502) is what the phone gets. Teacher and leader.
 */
const PIECES_JOIN_TIMEOUT = 135000;
const PIECES_JOIN_PATTERNS = [
  /^\/api\/portal\/(coaching-upload|leader\/observe-upload)\/pieces\/join\/?$/
];

/** The capstone submit's total marking time; must stay well inside GPT_TIMEOUT. */
const CAPSTONE_MARKING_DEADLINE_MS = 90000;

// Static file patterns
const STATIC_PATTERNS = [
  '/assets/',
  '/css/',
  '/js/',
  '/images/',
  '.css',
  '.js',
  '.png',
  '.jpg',
  '.svg',
  '.ico'
];

/**
 * Determine the appropriate timeout for a request
 * @param {string} path - Request path
 * @returns {number} Timeout in milliseconds
 */
function getTimeoutForRoute(path) {
  // Check if it's a static file
  if (STATIC_PATTERNS.some(pattern => path.includes(pattern))) {
    return STATIC_TIMEOUT;
  }

  if (PIECES_JOIN_PATTERNS.some(pattern => pattern.test(path))) {
    return PIECES_JOIN_TIMEOUT;
  }

  // Check if it's a GPT-heavy route
  if (GPT_HEAVY_ROUTES.some(route => path.startsWith(route))
    || GPT_HEAVY_PATTERNS.some(pattern => pattern.test(path))) {
    return GPT_TIMEOUT;
  }

  // Default timeout
  return DEFAULT_TIMEOUT;
}

/**
 * Create timeout middleware
 * @param {Object} options - Configuration options
 * @param {number} options.defaultTimeout - Default timeout in ms
 * @param {number} options.gptTimeout - GPT route timeout in ms
 * @param {number} options.staticTimeout - Static file timeout in ms
 * @returns {Function} Express middleware
 */
function createTimeoutMiddleware(options = {}) {
  const config = {
    defaultTimeout: options.defaultTimeout || DEFAULT_TIMEOUT,
    gptTimeout: options.gptTimeout || GPT_TIMEOUT,
    staticTimeout: options.staticTimeout || STATIC_TIMEOUT
  };

  return function timeoutMiddleware(req, res, next) {
    const timeout = getTimeoutForRoute(req.path);

    // Set timeout on the request
    req.setTimeout(timeout);

    // bd-q8wt5e.35 — a response must never be able to end the process. express.static (send)
    // sets its headers with setHeader and pipes the file in, so until the first chunk is written
    // res.headersSent is still false and the 503 below can end a response the file is still
    // streaming into. The file's next chunk then hits res.write after end: ERR_STREAM_WRITE_AFTER_END,
    // emitted as 'error' on the ServerResponse. With no listener that is an unhandled 'error' event
    // and Node exits, taking the portal down for every user. Handling it here is enough: the pipe
    // unpipes on the error and send() destroys the file stream when the response finishes.
    res.on('error', (err) => {
      console.warn(`[TIMEOUT] Response error after it ended: ${req.method} ${loggedAddress(req.path)} (${err && (err.code || err.message)})`);
    });

    // Create a timeout handler
    const timeoutId = setTimeout(() => {
      if (!res.headersSent && !res.writableEnded) {
        console.error(`[TIMEOUT] Request timed out: ${req.method} ${loggedAddress(req.path)} (${timeout}ms)`);

        // Log to Axiom if available
        if (global.logEvent) {
          global.logEvent('request.timeout', {
            method: req.method,
            path: loggedAddress(req.path),
            timeout: timeout,
            userAgent: req.get('User-Agent')
          });
        }

        res.status(503).json({
          error: 'Request Timeout',
          message: 'The request took too long to process. Please try again.',
          timeout: timeout
        });
      }
    }, timeout);

    // Clear timeout when response finishes
    res.on('finish', () => {
      clearTimeout(timeoutId);
    });

    // Clear timeout on error
    res.on('close', () => {
      clearTimeout(timeoutId);
    });

    next();
  };
}

/**
 * Simple timeout middleware with default settings
 */
const timeoutMiddleware = createTimeoutMiddleware();

module.exports = {
  timeoutMiddleware,
  createTimeoutMiddleware,
  getTimeoutForRoute,
  CAPSTONE_MARKING_DEADLINE_MS,
  DEFAULT_TIMEOUT,
  GPT_TIMEOUT,
  STATIC_TIMEOUT
};
