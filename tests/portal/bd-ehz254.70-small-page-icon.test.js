/**
 * bd-ehz254.70, bd-aye7st.6 — the portal page carries its own small icon; the phone never has to ask for it.
 *
 * On Android, WhatsApp's browser downloads the page icon again each time the page's size changes, and WhatsApp's bar
 * sliding as she scrolls changes it on every frame: 32,871 requests on 2 Jan 2027, about 80 MB for the worst phone.
 * Chromium: MediaQueryMatcher::MediaFeaturesChanged -> UpdateFaviconURL -> android_webview IconHelper::DownloadImage,
 * which has no "same icon as before" check. A data: icon is decoded in the page (ImageDownloaderImpl::DownloadImage), so
 * it costs no request however often it is asked for. A longer cache time would not do: the worst phones kept no copy.
 */
const fs = require('fs');
const path = require('path');

const PORTAL = path.join(__dirname, '..', '..', 'portal');
const html = fs.readFileSync(path.join(PORTAL, 'index.html'), 'utf8');
const icons = [...html.matchAll(/<link\b[^>]*\brel="[^"]*\bicon\b[^"]*"[^>]*>/g)].map((m) => /\bhref="([^"]*)"/.exec(m[0])[1]);

test('the page names one icon, and it is in the page: no address for a phone to download', () => {
  expect(icons).toHaveLength(1);
  expect(icons[0].slice(0, 22)).toBe('data:image/png;base64,');
});

test('the icon is a square PNG, at least 48 px and under 2 KB', () => {
  const png = Buffer.from(icons[0].split(',')[1] || '', 'base64');
  expect(png.subarray(1, 4).toString()).toBe('PNG');
  expect(png.readUInt32BE(16)).toBe(png.readUInt32BE(20));
  expect(png.readUInt32BE(16)).toBeGreaterThanOrEqual(48);
  expect(png.length).toBeLessThan(2048);
});

test('the link preview keeps the large picture', () => {
  expect(html).toContain('<meta property="og:image" content="/favicon.png">');
  expect(html).toContain('<meta name="twitter:image" content="/favicon.png">');
});
