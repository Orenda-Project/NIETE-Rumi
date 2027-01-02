// portal-smoke-page-icon — portal-smoke PS06 (bd-ehz254.70, bd-aye7st.6): the page's icon is inside the page. WhatsApp's
// browser on Android downloads the icon again each time the page's size changes (its bar slides as she scrolls), so an
// icon with an address is paid for thousands of times a day. It reads the icon the served page names, draws it, and
// changes the page's height in small steps: the portal must not be asked for an icon.
'use strict';
const { expect, visit } = require('../lib.cjs');

const MAX_BYTES = 2048;

module.exports = [{
  id: 'PS06',
  title: 'The page icon is inside the page, so a phone never downloads it',
  run: async (page, ctx) => {
    const asked = [];
    page.on('request', (r) => { if (/favicon/i.test(r.url())) asked.push(new URL(r.url()).pathname); });
    await visit(page, ctx, '/portal/login', { heading: /\S/ });
    const icons = await page.evaluate(() => [...document.querySelectorAll('link[rel~="icon"]')].map((l) => l.href));
    expect(icons.length === 1, `the page names ${icons.length} icons, not 1`);
    expect(icons[0].startsWith('data:image/png;base64,'), `the icon has an address to download: ${icons[0].slice(0, 80)}`);
    const bytes = Buffer.from(icons[0].split(',')[1], 'base64').length;
    expect(bytes < MAX_BYTES, `icon is ${bytes} bytes, not under ${MAX_BYTES}`);
    const width = await page.evaluate(async (src) => { const i = new Image(); i.src = src; await i.decode(); return i.naturalWidth; }, icons[0]);
    expect(width >= 48, `icon draws ${width} px wide, not at least 48`);
    const size = page.viewportSize();
    for (const i of size ? [1, 2, 3, 4, 5, 4, 3, 2, 1, 0] : []) await page.setViewportSize({ width: size.width, height: size.height + i * 8 });
    await page.waitForTimeout(300);
    expect(!asked.length, `the portal was asked for an icon: ${asked.join(' ')}`);
    return { icon: 'in the page', bytes, width };
  },
}];
