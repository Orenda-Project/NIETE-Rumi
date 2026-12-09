import { bilingual } from "../teacher/i18n";
import type { CopyEntry } from "../teacher/copyRegistry";

/**
 * bd-lbqlym.3 (queue #425) — the words on the training video's quality picker, in both languages (language-protocol:
 * NIETE is flat en/ur). One concept, one word: "Video quality" names the control, "Auto" is the choice that lets the
 * player move between renditions by itself, and a rendition is named by its height, as every video player names it.
 *
 * The Urdu is MACHINE-DRAFTED and awaits a human review (the ontology has no row for "quality" or "auto" yet):
 *   ویڈیو   video, as the rest of the portal says it (teacher/help, coach/coachTraining)
 *   معیار   quality / standard, as in "معیار پورا" (lib/assess/dashboardCopy)
 *   خودکار  automatic, as in lib/assess/dashboardCopy
 * A rendition's height is a machine-Latin atom ("360p"). In Urdu text it is wrapped in LRI…PDI (U+2066…U+2069) so a
 * right-to-left sentence cannot reorder it (language-protocol §8/§9.2). Digits stay Western 0-9 in teacher-facing Urdu.
 */
export const TRAINING_VIDEO = bilingual(
  {
    quality: "Video quality",
    auto: "Auto",
    level: (height: number) => `${height}p`,
  },
  {
    quality: "ویڈیو کا معیار",
    auto: "خودکار",
    level: (height: number) => `⁦${height}p⁩`,
  },
);

export const COPY_ENTRY: CopyEntry = { screen: "Training video player", module: TRAINING_VIDEO };
