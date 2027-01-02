// portal-smoke-page-icon — portal-smoke PS06 (bd-ehz254.70): the page's tab icon is a small picture. Some Android phones
// in WhatsApp's in-app browser ask for it thousands of times a day, so every byte of it is paid for again and again.
// It reads the icon the served page names, fetches it from the portal, and checks it is a PNG under 2 KB.
'use strict';
const { expect, visit } = require('../lib.cjs');

const MAX_BYTES = 2048;

module.exports = [{
  id: 'PS06',
  title: 'The page icon a phone downloads is a small picture',
  run: async (page, ctx) => {
    await visit(page, ctx, '/portal/login', { heading: /\S/ });
    const icons = await page.evaluate(() => [...document.querySelectorAll('link[rel~="icon"]')].map((l) => l.href));
    expect(icons.length === 1, `the page names ${icons.length} icons, not 1`);
    const r = await page.request.get(icons[0]);
    const type = r.headers()['content-type'] || '';
    const bytes = (await r.body()).length;
    expect(r.status() === 200 && /^image\/png/.test(type), `icon answered ${r.status()} ${type}`);
    expect(bytes < MAX_BYTES, `icon is ${bytes} bytes, not under ${MAX_BYTES}`);
    return { icon: new URL(icons[0]).pathname, bytes };
  },
}];
