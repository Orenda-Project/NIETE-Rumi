import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/**
 * bd-4b0l9b.1 — "Start DC observation" on an FLN plan page: shown only while FLN is in the one lesson-plan picker
 * for her (the switch on AND FLN lessons on in the /fln/me the page already holds), and opens Digital Coaching with this plan attached (plan=fln:<id>).
 */
const gate = vi.hoisted(() => ({ on: null as boolean | null }));
vi.mock('../onePicker', () => ({ useFlnPickerSwitch: () => gate.on }));

import { ObserveButton } from '../plan/ObserveButton';

const draw = (lang: 'en' | 'ur' = 'en', lessons = true) => render(
  <MemoryRouter>
    <ObserveButton planId={10208} title="Counting to 10" grade={2} subject="num" lang={lang} lessons={lessons} />
  </MemoryRouter>,
);
afterEach(() => { cleanup(); gate.on = null; });

describe('Start DC observation on an FLN plan', () => {
  it('links to Digital Coaching with the plan, grade, subject and title', () => {
    gate.on = true;
    draw();
    const a = screen.getByRole('link', { name: 'Start DC observation' });
    const url = new URL(a.getAttribute('href')!, 'https://x.test');
    expect(url.pathname).toBe('/portal/teacher/coaching');
    expect(url.searchParams.get('plan')).toBe('fln:10208');
    expect(url.searchParams.get('grade')).toBe('2');
    expect(url.searchParams.get('subjectName')).toBe('Numeracy');
    expect(url.searchParams.get('title')).toBe('Counting to 10');
  });
  it('Urdu: the same words the lesson plans use', () => {
    gate.on = true;
    draw('ur');
    expect(screen.getByRole('link', { name: 'ڈیجیٹل کوچنگ مشاہدہ شروع کریں' })).toBeTruthy();
  });
  it('hidden while the switch is read, and when it is off', () => {
    gate.on = null;
    const { unmount } = draw();
    expect(screen.queryByRole('link')).toBeNull();
    unmount();
    gate.on = false;
    draw();
    expect(screen.queryByRole('link')).toBeNull();
  });
  it('hidden when FLN lessons are off for her, even with the switch on', () => {
    gate.on = true;
    draw('en', false);
    expect(screen.queryByRole('link')).toBeNull();
  });
});
