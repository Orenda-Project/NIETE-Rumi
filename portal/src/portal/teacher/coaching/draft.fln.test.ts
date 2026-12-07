import { describe, it, expect } from 'vitest';
import { planKeyOf, readPrefill } from './draft';

/**
 * bd-4b0l9b.1 — "Start DC observation" on an FLN plan opens Digital Coaching with `plan=fln:<id>` and the plan's
 * title. The pick goes to the upload as { flnId }; the server turns it into the plan's text.
 */
describe('readPrefill: an FLN plan', () => {
  it('reads plan=fln:<id> as { flnId } and keeps the title', () => {
    const p = readPrefill('?grade=2&plan=fln:10208&subjectName=Numeracy&title=Counting%20to%2010');
    expect(p.pick).toEqual({ flnId: '10208' });
    expect(p.plan).toBe('fln:10208');
    expect(p.title).toBe('Counting to 10');
    expect(p.subjectName).toBe('Numeracy');
    expect(p.grade).toBe(2);
  });
  it('refuses an FLN id that is not digits', () => {
    expect(readPrefill('?plan=fln:abc').pick).toBeNull();
    expect(readPrefill('?plan=fln:').pick).toBeNull();
  });
  it('no title is null', () => {
    expect(readPrefill('?plan=k5:L3').title).toBeNull();
  });
  it('an FLN pick has no recent-plans key (it is never in that list)', () => {
    expect(planKeyOf({ flnId: '10208' })).toBeNull();
  });
});
