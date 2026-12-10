// portal-phone-store — the portal's on-phone recording store as the web drivers read and seed it (bd-kbo9h0.31.30).
// Must match portal/src/portal/lib/recordingStore.ts (DB_NAME, VERSION, RECORDINGS, CHUNKS); tests/setup/
// web-lane-phone-store.test.js pins that, so a renamed store fails a test instead of seeding a database the page never reads.
'use strict';
module.exports = { DB: 'niete-lesson-recordings', VERSION: 1, RECORDINGS: 'recordings', CHUNKS: 'chunks' };
