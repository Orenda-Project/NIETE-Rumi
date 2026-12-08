import { describe, it, expect } from 'vitest';
import { exampleCohort, TASKS } from './exampleCohort';
import { specOf, summariseTask } from './cohortStats';
import { DASH_COPY } from './dashboardCopy';
import type { DashStudent } from './exampleCohort';
import type { SaTaskResult } from '../../types/childTestSa';

// The version-1 letter-name lists (switch sa_letter_lists_v1) are new task ids, so the dashboard gives them their own
// rows, never merged with today's five-letter tasks; the example dashboard stays exactly as it was.

function one(id: string, tasks: SaTaskResult[]): DashStudent {
  return {
    id, sector: 'Nilore', schoolId: 's', schoolName: 'S', grade: 3, gender: null,
    results: { session: { id, grade: 3, form: 'A', block: 'rdf_auto', status: 'completed', startedAt: '2026-12-02T04:00:00Z', endedAt: '2026-12-02T04:08:00Z', lang: 'ur' }, tasks },
  };
}
const spoken = (taskId: string, correct: number, attempted: number): SaTaskResult => ({
  taskId, mode: 'record', attempted, correct: null, optionsN: null, chanceCorrected: null, itemsPerMin: null,
  stopReason: 'time_up', recording: 'scored', score: { correct, attempted, per_minute: correct },
});

describe('the version-1 letter-name lists on the dashboard', () => {
  it('en.letter_names26 and ur.letter_names38 have their own specs: items of 26 / 38, spoken, live data only', () => {
    expect(specOf('en.letter_names26')).toMatchObject({ domain: 'en', kind: 'items', max: 26, mode: 'record', example: false });
    expect(specOf('ur.letter_names38')).toMatchObject({ domain: 'ur', kind: 'items', max: 38, mode: 'record', example: false });
    expect(specOf('en.letter_names5')).toMatchObject({ max: 5 });
    expect(specOf('ur.letter_names5')).toMatchObject({ max: 5 });
  });

  it('the example cohort never generates them', () => {
    for (const s of exampleCohort(20)) {
      const ids = s.results.tasks.map((x) => x.taskId);
      expect(ids).not.toContain('en.letter_names26');
      expect(ids).not.toContain('ur.letter_names38');
    }
    expect(TASKS.filter((x) => x.example !== false).map((x) => x.taskId)).not.toContain('ur.letter_names38');
  });

  it('labels: the letter-name title the dashboard already uses, in English and Urdu', () => {
    for (const id of ['en.letter_names26', 'ur.letter_names38']) {
      expect(DASH_COPY.en.tasks[id]).toBe(DASH_COPY.en.tasks['ur.letter_names5']);
      expect(DASH_COPY.ur.tasks[id]).toBe(DASH_COPY.ur.tasks['ur.letter_names5']);
    }
  });

  it('a session on the new list is summarised on its own row, its share of 38; the old row does not count it', () => {
    const kids = [one('a', [spoken('ur.letter_names38', 19, 38)]), one('b', [spoken('ur.letter_names5', 5, 5)])];
    const fresh = summariseTask(kids, specOf('ur.letter_names38')!);
    const old = summariseTask(kids, specOf('ur.letter_names5')!);
    expect(fresh.n).toBe(1);
    expect(old.n).toBe(1);
    expect(fresh.meanShare).toBeCloseTo(0.5, 5);
    expect(fresh.distribution).toHaveLength(39);
  });
});
