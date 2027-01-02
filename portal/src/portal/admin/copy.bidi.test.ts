import { describe, expect, it } from 'vitest';
import { isolateRuns } from '../teacher/ui/bidi';
import { USER_ADMIN } from './copy';

// An English school or person name inside an Urdu sentence is one left-to-right island: isolated word group by word
// group, "School (I-X) Number 4, Sector G-9/3" came out with its pieces swapped.
describe('names inside the Urdu sentences keep their own order', () => {
  const ur = USER_ADMIN.ur;
  const NAME = 'Model School (I-X) Number 4, Sector G-9/3';
  it.each([
    ['one school and more', ur.users.moreSchools(NAME, 2)],
    ['take off', ur.confirm.removeLine(NAME)],
    ['already on record', ur.confirm.foundAt(NAME, 'کوچ', NAME)],
    ['will become', ur.confirm.willBe('کوچ', NAME)],
    ['remove title', ur.confirm.removeTitle(NAME)],
    ['similar school', ur.school.similarLine(NAME)],
    ['EMIS belongs to', ur.duplicateEmis(NAME)],
  ])('%s', (_, line) => {
    expect(line).toContain(`\u2066${NAME}\u2069`);
    expect(isolateRuns(line)).toContain(`\u2066${NAME}\u2069`);
  });
});
