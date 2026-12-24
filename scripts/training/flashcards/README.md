# Training flashcards (no sound), queue #203

A light way through a training part on a weak connection: a module's key ideas as 5–8 phone-sized cards
(~0.4 MB for a whole deck, against ~100 MB for a typical training video). The quick check still gates the part.

## The pieces

| Piece | Where |
|---|---|
| Deck builder (render → WebP → local folder or R2) | `scripts/training/flashcards/build-deck.js` + `template.html` |
| Card words, one file per module | `scripts/training/flashcards/cards/<module id>.json` |
| Switch (which region, teachers, modules) | `dashboard/lib/training-flashcards.js`, read by `GET /api/portal/training/module/:id` |
| The deck on the part page (both part views) | `portal/src/portal/components/TrainingFlashcards.tsx` |
| Sandbox decks (no R2 needed) | `portal/public/training-cards/<module id>/NN.webp`, served at `/training-cards/...` |

## Who writes the cards

**A person.** The builder never invents words: it renders what `cards/<id>.json` says. Each deck is written one idea per
card, each check taken word for word from the module's own quick-check questions, with an example adapted for the
region, then checked by the pedagogy owner before any production row names it. A deck marked `"draft": true` renders
for local and sandbox use but `--upload` refuses it until the mark is removed.
`--stills <video> --at 0:12,1:05 --out <dir>` saves video frames as **candidate** pictures; a person picks one (small
text and classroom footage blur at card size) and adds it to a card as `"image": "<file>"`.

## Card file

```json
{ "module": "16", "title": "Solve Basic Operations", "lang": "en", "label": "Rumi · Numeracy", "level": "NIETE Level 1",
  "exampleLabel": "In a GB classroom (adapted)",
  "cover": { "sub": "...", "lines": ["..."], "foot": "..." },
  "cards": [ { "title": "...", "body": "...", "example": "...", "do": "...", "dont": "...",
               "check": { "question": "...", "options": ["...", "..."] }, "image": "optional.jpg" } ] }
```

`lang: "ur"` sets right-to-left and Nastaliq. The labels (`bodyLabel`, `exampleLabel`, `doLabel`, `dontLabel`,
`checkLabel`) can be given in Urdu. Every card must render under 100 KB or the build fails.

## Build

Needs bot dependencies (`cd bot && SKIP_PLAYWRIGHT_INSTALL=1 npm ci`) and a Chrome (`--chrome <path>` or `CHROME_PATH`).

```
# into the portal build (sandbox test, or a deck small enough to commit)
node scripts/training/flashcards/build-deck.js scripts/training/flashcards/cards/16.json --out portal/public/training-cards/16 --chrome /usr/bin/google-chrome-stable

# to R2 (rollout): R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME from the environment only
node scripts/training/flashcards/build-deck.js scripts/training/flashcards/cards/16.json --upload --chrome /usr/bin/google-chrome-stable
```

It prints the sizes on stderr and, on stdout, the module's entry for the switch: `{"16":[{"src":"...","alt":"..."}, ...]}`.
R2 keys are `training/flashcards/<module>/NN.webp`; the printed `src` is the stored `endpoint/bucket/key` form, which the
server presigns per request like module media. Do not commit every deck to git: R2 is the store for the rollout.

## The switch

`app_settings` key `training_flashcards`:

```json
{ "regions": ["gb"], "teachers": "all", "modules": { "16": [ {"src": "/training-cards/16/00.webp", "alt": "..."} ] } }
```

`teachers` is `"all"` or a list of user ids (a test cohort). Region is the teacher's region from the region registry
(`bot/shared/services/region.service.js`). FAILS CLOSED: no row, a bad value, a failed read, a module or teacher not
listed, a region that does not resolve, or one card entry that is not a `/training-cards/<deck>/<file>.webp|png|jpg`
path or an https URL → no cards, and the module response is exactly what it was. An ICT teacher is never shown a
`["gb"]` deck, even when listed by id. A change takes effect within the flag cache (30 s).

With a deck, the part page shows the cards first and puts the video behind "Watch the full video · Uses more data".
