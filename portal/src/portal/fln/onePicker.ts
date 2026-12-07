/**
 * TASK-398 part 1 (bd-4b0l9b) — FLN in the ONE lesson-plan picker, not a second one.
 *
 *   useFlnOnePicker   true only when GET /config features.lpFlnPicker is a real true (app_settings
 *                     portal_lp_fln_picker, per user, fail-closed) AND GET /fln/me says FLN lessons are on for her.
 *                     null while either is read; false on anything else (today's screens: the band, no card).
 *   flnPickerExtras   the three FLN subjects for a Grade 1–5 tray of the Grade and subject picker, each opening
 *                     that subject's levels and lessons (the FLN list page) for the grade; a New tag while `isNew`.
 *
 *   useFlnPickerSwitch the switch alone, for a page that already holds /fln/me.
 *
 * /fln/me is read on every mount, never cached (shared phones change hands).
 */
import { useEffect, useState } from 'react';
import { readConfigShared } from '../lib/useNewUi';
import { flnApi } from './api';
import { FLN_SUBJECTS, listUrl } from './listShared';
import type { FlnStrings } from './strings';
import type { PickerExtra } from '../teacher/ui/ClassPicker';

const readSwitch = () => readConfigShared().then((c) => c?.features?.lpFlnPicker === true, () => false);

export function useFlnOnePicker(): boolean | null {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    Promise.all([readSwitch(), flnApi.me().then((m) => !!m?.lessons, () => false)])
      .then(([sw, lessons]) => { if (live) setOn(sw && lessons); });
    return () => { live = false; };
  }, []);
  return on;
}

/** The switch alone, for a page that already holds /fln/me (the plan page). Same null / true / false. */
export function useFlnPickerSwitch(): boolean | null {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    readSwitch().then((sw) => { if (live) setOn(sw); });
    return () => { live = false; };
  }, []);
  return on;
}

export function flnPickerExtras(grade: number, s: Pick<FlnStrings, 'subject' | 'band'>, isNew: boolean): PickerExtra[] {
  if (!(grade >= 1 && grade <= 5)) return [];
  return FLN_SUBJECTS.map((subject) => ({
    key: `fln:${subject}`,
    name: s.subject[subject],
    to: listUrl(subject, grade),
    tag: isNew ? s.band.newTag : undefined,
  }));
}
