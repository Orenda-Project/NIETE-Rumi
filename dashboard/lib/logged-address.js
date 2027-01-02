'use strict';
/**
 * How the portal's log names an address. In some of them the address is the key: /go/<token> signs a teacher in for
 * 7 days, /portal/setup/<token> sets a password, /r/<token> shows children's names. The log names the page, /go/:token,
 * and the token stays out of it.
 *
 * A new page of this kind adds its start to PAGES. tests/observability/link-tokens-not-logged.test.js reads the
 * portal's routes and fails for one that is missing.
 */
const PAGES = [
  'go', 't', 'portal/setup', 'observability/api/admin/invitations', // somebody's account
  'r', 'cr', 'cq', 'cv', 'v', 'w', 'm', 'f', 'h', 'c', 'k', 'lib', 'iab', // a page that opens without signing in
  'quiz/go', 'quiz/join', 'quiz/teacher', 'sa-game', 'wq/card',
];
// The portal's API: the request log sees these without the /api/portal/… in front, the time limit may see all of it.
const API = ['sa/link', 'training/abr'];
const KEY = new RegExp(
  `^((?:[\\w+.-]+://[^/]*)?(?:/(?:${PAGES.join('|')})|(?:/api/portal[\\w/-]*)?/(?:${API.join('|')}))/)[^/]+`, 'i',
);

/** A path, or the whole address of the page somebody came from; without what follows the "?", where tokens travel too. */
function loggedAddress(address) {
  return address && String(address).replace(/[?#].*$/, '').replace(KEY, '$1:token');
}

module.exports = { loggedAddress };
