# Gilgit-Baltistan: which trainings do GB users see today (NIETE prod, read-only, 15 Dec 2026)

Ask: GB sees NIETE trainings only; Oxbridge and Beaconhouse hidden; I-SAPS to be asked.
Script: `gb-training-evidence.js` (GET reads only). Counts only, no personal data.

## Who is "GB"
154 users: `users.region = 'Gilgit-Baltistan'` (144) or `users.source = 'main_rumi_gb'` (10 more with no region value).
Roles: 125 teachers, 23 principals, 6 coaches. Registry: `region_features` row `gilgit-baltistan`, organization `moawin`.

## What they are offered today
GB users hold the ICT programmes (no GB-specific programme): 151 active assignments, `niete_primary` and `niete_middle_high`.
Through those programmes' scopes:

| Providers offered | GB users |
|---|---|
| NIETE only | 108 |
| NIETE + Oxbridge (GBTLA) + Beaconhouse (AI-Powered) + I-SAPS | 28 |

I-SAPS is then trimmed by the band rule (needs HIGH or earned work); Oxbridge and Beaconhouse are not.

## Work already on the books (kept: hide, never delete)
| Provider | GB users with progress | progress rows | certificates | exam attempts (users) |
|---|---|---|---|---|
| NIETE | 100 | 6,150 | 108 | 20,196 (100) |
| Beaconhouse | 13 | 1,436 | 18 | 2,968 (14) |
| Oxbridge | 9 | 63 | 9 | 218 (12) |
| I-SAPS | 10 | 502 | 8 | 997 (9) |

## Surfaces that list trainings, and how each is covered
All build their list from active assignments -> `training_program_scopes`:
- WhatsApp training Flow (menu, levels, units, exam gates): `loadVisibleLevelsWithProgress` in `teacher-training-endpoint.js`, and the
  internal level-states API: through `gateTeacherScopes`.
- Portal / teacher app Training page: `GET /training/vendors`, `GET /training/levels` and the level/unit/exam gates (`_filterLevelsByScopes`,
  `checkLevelUnlocked`): through `gateTeacherScopes`.
- Certificates list (portal): `POST /api/internal/training/certificates`, filtered by the region rule.
- Coach / principal school card (a GB teacher's trainings as a coach sees them): `coach-school-card.service.js`, region rule added.
- Not changed: the operator dashboard analytics (counts per programme across the programme's members, not what a user sees);
  Oxbridge's Grade 6-12 lesson-plan picker (`oxbridge-lp.service`, a lesson-plan feature, not a training).
- No reminder or nudge worker reads training assignments or scopes (none found in `bot/workers`, `bot/shared/services/nudges`).

## Not done in this step
No WhatsApp/portal session with the GB test account (a send, and no prod login from here). The rule is proven on real prod rows
with `gb-rule-dry-run.js` (read-only) and by unit tests.

## The rule on real prod rows (read-only dry run, `gb-rule-dry-run.js`)
GB, 136 users with an active assignment, providers offered before -> after:
- NIETE -> NIETE: 108
- NIETE + Oxbridge + Beaconhouse + I-SAPS -> NIETE + I-SAPS: 12 (I-SAPS kept by the band rule: HIGH or earned work)
- NIETE + Oxbridge + Beaconhouse + I-SAPS -> NIETE: 16

ICT control (278 users): Oxbridge and Beaconhouse stay wherever the band rule already allowed them; the region rule changes nothing for ICT.

## Addendum, 15 Dec: I-SAPS hidden for GB too
The operator answered the I-SAPS question: "Yeah isaps as well". GB now sees NIETE trainings only: `ISAPS` is added to the GB list in
`region-vendor-gate.rules.js`. The 12 GB users who kept I-SAPS after the first change (HIGH band or earned work) lose it from every list;
their progress (10 users, 502 rows), certificates (8) and attempts (9 users) stay in the database. ICT unchanged.
