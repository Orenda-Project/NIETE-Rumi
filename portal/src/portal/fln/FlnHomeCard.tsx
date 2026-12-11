import { Star } from 'lucide-react';
import { useLang } from '../teacher/i18n';
import { FEATURE_HUE } from '../teacher/icons';
import { StartCard } from '../teacher/lessons/StartCard';
import { LESSONS_NEW } from '../teacher/lessons/paths';
import { useLpNewTags } from '../lib/lpNewTags';
import { flnStrings } from './strings';
import { useFlnOnePicker } from './onePicker';

/** Where the card goes: New lesson plan with the Grade and subject tray already open. */
export const FLN_PICKER_URL = `${LESSONS_NEW}?open=1`;

/**
 * TASK-398 part 1 (bd-4b0l9b) — the Reading Hour & Numeracy card on Lessons home, with portal_lp_fln_picker on and
 * FLN lessons on for her: it opens the one Grade and subject picker, where the FLN subjects sit beside the usual ones.
 * Green edge + New on every visit until she has opened an FLN plan (portal_lp_new_tags 'used'), plain after; it
 * never disappears. Off, still reading, or FLN off for her: nothing (today's page).
 */
export function FlnHomeCard() {
  const on = useFlnOnePicker();
  const tag = useLpNewTags().fln;
  const s = flnStrings(useLang());
  if (on !== true) return null;
  return (
    <StartCard
      to={FLN_PICKER_URL}
      glyph={<Star className="h-[28px] w-[28px]" aria-hidden="true" />}
      hue={FEATURE_HUE.lessons}
      title={s.band.title}
      hint={s.band.sub}
      isNew={tag !== 'used'}
      newLabel={s.band.newTag}
    />
  );
}
