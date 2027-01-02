/**
 * bd-ehz254.70 — the portal page's icon must be a small file.
 *
 * Android phones in WhatsApp's browser ask for the page icon over and over (bd-aye7st.6), and many get the whole file
 * each time. It was the 512 px, 19,937-byte favicon.png: about 80 MB of one teacher's mobile data in a day (2 Jan 2027).
 */
const fs = require('fs');
const path = require('path');

const PORTAL = path.join(__dirname, '..', '..', 'portal');
const html = fs.readFileSync(path.join(PORTAL, 'index.html'), 'utf8');

test('the icon the portal page names is a square PNG under 2 KB', () => {
  const icons = [...html.matchAll(/<link rel="icon" href="([^"]+)"/g)].map((m) => m[1]);
  expect(icons).toHaveLength(1);
  const png = fs.readFileSync(path.join(PORTAL, 'public', icons[0]));
  expect(png.subarray(1, 4).toString()).toBe('PNG');
  expect(png.readUInt32BE(16)).toBe(png.readUInt32BE(20));
  expect(png.readUInt32BE(16)).toBeGreaterThanOrEqual(48);
  expect(png.length).toBeLessThan(2048);
});

test('the link preview keeps the large picture', () => {
  expect(html).toContain('<meta property="og:image" content="/favicon.png">');
  expect(html).toContain('<meta name="twitter:image" content="/favicon.png">');
});
