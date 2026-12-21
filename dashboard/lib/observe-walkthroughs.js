'use strict';
/**
 * queue #500 — Dr Rifat Yasmeen's two observer portal-walkthrough films, shown in the "?" tray beside the observer manual:
 * FICO Primary (Grades 1-5) and FICO M/H (Grades 6-12). One fixed R2 key per band, NEW objects under help/observe-walkthrough/
 * (a new film is a new `.vN.mp4` key and a new line here: never an overwrite). The bucket is the rung's own (R2_BUCKET_NAME);
 * the browser is only ever given a short-lived signed link (GET /api/portal/help/walkthrough/:band), never the key.
 *
 * seconds / bytes are the files as uploaded (the lossless re-mux with the index first, so they start before they finish
 * loading); the player shows them as chips.
 */
const WALKTHROUGHS = Object.freeze({
  '1-5': Object.freeze({ key: 'help/observe-walkthrough/fico-primary-g1-5.v1.mp4', seconds: 517, bytes: 6009014 }),
  '6-12': Object.freeze({ key: 'help/observe-walkthrough/fico-mh-g6-12.v1.mp4', seconds: 549, bytes: 6277656 }),
});

/** The band's film, or null for anything that is not exactly one of the two bands. */
function walkthroughFor(band) {
  return Object.prototype.hasOwnProperty.call(WALKTHROUGHS, band) ? WALKTHROUGHS[band] : null;
}

module.exports = { WALKTHROUGHS, walkthroughFor };
