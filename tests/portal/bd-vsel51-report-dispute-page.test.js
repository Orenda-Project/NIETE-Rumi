'use strict';
/**
 * q377 / bd-vsel51: the dispute page (pure HTML), English and Urdu. One card per indicator with the DC's level, the
 * level she thinks is right, a reason, her words, the moment; the whole report; a voice note; an error line that keeps
 * what she typed; a thank-you page. Every value escaped.
 */
const { renderDisputePage, renderDisputeDone, COPY } = require('../../dashboard/services/report-dispute-page');
const { indicatorsFor } = require('../../dashboard/services/report-dispute-indicators');

const ANALYSIS = { rubric: 'fico17_v6', levels: { C1: { result: 3, evidence: '0:42 "why <b>?"' }, C4: { result: 1 } } };
const view = (language = 'en') => ({ language, header: { name: 'Sadia', pct: 71 } });
const rows = (l = 'en') => indicatorsFor(ANALYSIS, l).items;
const opts = { action: '/cr/TOKEN/dispute', back: '/cr/TOKEN' };

describe('renderDisputePage', () => {
  test('English: a card per indicator with the DC level, four level choices, a reason list, words and a moment', () => {
    const html = renderDisputePage(view(), rows(), opts);
    expect(html).toContain('<html lang="en" dir="ltr">');
    expect(html).toContain(COPY.en.title);
    expect(html).toContain('action="/cr/TOKEN/dispute"');
    expect(html).toContain('name="pick" value="C1"');
    expect(html).toContain('name="pick" value="C4"');
    expect(html).toContain('Quality of Questions Asked by the Teacher');
    expect(html).toContain('Proficient');
    expect((html.match(/name="thinks_C1"/g) || []).length).toBe(4);
    expect(html).toContain('name="reason_C1"');
    expect(html).toContain('value="missed"');
    expect(html).toContain('name="note_C1"');
    expect(html).toContain('name="at_C1"');
    expect(html).toContain('name="whole"');
    expect(html).toContain('name="reason_text"');
    expect(html).toContain('name="note"'); // the voice note field
    expect(html).toContain('href="/cr/TOKEN"');
  });
  test('the DC quote is shown escaped, never as markup', () => {
    const html = renderDisputePage(view(), rows(), opts);
    expect(html).toContain('0:42 &quot;why &lt;b&gt;?&quot;');
    expect(html).not.toContain('<b>?');
  });
  test('Urdu: right to left, Urdu words, same fields', () => {
    const html = renderDisputePage(view('ur'), rows('ur'), opts);
    expect(html).toContain('<html lang="ur" dir="rtl">');
    expect(html).toContain(COPY.ur.title);
    expect(COPY.ur.title).toMatch(/[؀-ۿ]/);
    expect(html).toContain('name="thinks_C1"');
    expect(html).toContain('name="pick" value="C4"');
  });
  test('every copy key exists in both languages', () => {
    expect(Object.keys(COPY.ur).sort()).toEqual(Object.keys(COPY.en).sort());
  });
  test('a report with no indicator rows offers only the whole report', () => {
    const html = renderDisputePage(view(), [], opts);
    expect(html).not.toContain('name="pick"');
    expect(html).toContain('name="whole"');
  });
  test('an error line shows and the draft is kept: ticks, level, reason, words, moment, whole-report words', () => {
    const draft = { pick: ['C1'], thinks_C1: '4', reason_C1: 'other', note_C1: 'a <script> note', at_C1: '0:42', reason_text: 'my words', whole: '1' };
    const html = renderDisputePage(view(), rows(), { ...opts, error: 'detail', draft });
    expect(html).toContain(COPY.en.errDetail);
    expect(html).toMatch(/name="pick" value="C1"[^>]*checked/);
    expect(html).toMatch(/name="thinks_C1" value="4"[^>]*checked/);
    expect(html).toMatch(/<option value="other" selected>/);
    expect(html).toContain('a &lt;script&gt; note');
    expect(html).not.toContain('<script> note');
    expect(html).toContain('value="0:42"');
    expect(html).toContain('my words');
    expect(html).toMatch(/name="whole" value="1"[^>]*checked/);
  });
  test('the empty error reads differently from the detail error', () => {
    expect(renderDisputePage(view(), rows(), { ...opts, error: 'empty' })).toContain(COPY.en.errEmpty);
  });
  test('no external script or stylesheet; the one inline script is the recorder and the toggle', () => {
    const html = renderDisputePage(view(), rows(), opts);
    expect(html).not.toMatch(/<script[^>]+src=/i);
    expect(html).not.toMatch(/<link[^>]+href=/i);
  });
});

describe('renderDisputeDone', () => {
  test('a thank-you in her language with the way back to her card; it promises no score change nor a reply', () => {
    const en = renderDisputeDone(view(), { back: '/cr/TOKEN' });
    expect(en).toContain(COPY.en.thanks);
    expect(en).toContain('href="/cr/TOKEN"');
    expect(renderDisputeDone(view('ur'), { back: '/cr/TOKEN', already: true })).toContain(COPY.ur.already);
    expect(COPY.en.thanks).not.toMatch(/reply|respond|change your score/i);
  });
});
