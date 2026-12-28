import { bilingual } from "../teacher/i18n";
import type { CopyEntry } from "../teacher/copyRegistry";

/**
 * Queue #203 — the words around a training part's no-sound flashcard deck (GB pilot), in both languages
 * (language-protocol: NIETE is flat en/ur).
 *
 * The Urdu is MACHINE-DRAFTED and awaits a human review:
 *   کارڈ     card, as English loanword is used in the portal (کارڈز for the plural)
 *   پچھلا / اگلا  previous / next
 *   مکمل ویڈیو دیکھیں  watch the full video; "زیادہ ڈیٹا" more data
 * Counts are machine-Latin atoms wrapped in LRI…PDI (U+2066…U+2069) so a right-to-left line cannot reorder them.
 */
export const TRAINING_FLASHCARDS = bilingual(
  {
    deck: "Training cards",
    previous: "Previous card",
    next: "Next card",
    position: (n: number, total: number) => `${n} / ${total}`,
    card: (n: number, total: number) => `Card ${n} of ${total}`,
    watchVideo: "Watch the full video",
    moreData: "Uses more data",
  },
  {
    deck: "تربیتی کارڈز",
    previous: "پچھلا کارڈ",
    next: "اگلا کارڈ",
    position: (n: number, total: number) => `⁦${n} / ${total}⁩`,
    card: (n: number, total: number) => `کارڈ ⁦${n}/${total}⁩`,
    watchVideo: "مکمل ویڈیو دیکھیں",
    moreData: "زیادہ ڈیٹا لگے گا",
  },
);

export const COPY_ENTRY: CopyEntry = { screen: "Training flashcards", module: TRAINING_FLASHCARDS };
