# Registration Flow v7: add your own school (bd-d2bdah)

`registration-flow-v7.json` is v6 plus the screens a teacher needs when her school is not on the list. v6 stays in the
repo as the rollback asset. Behind the `school_create_in_flow` switch: **switch off, or a v6 Flow, is today's form exactly.**

## What a teacher sees (switch on)

1. **Name + language** (unchanged).
2. **Your role and school**: role, **area / sector** (required), school name (optional), tick-box **"My school isn't listed"**.
   No EMIS question anywhere in the path.
3. **Pick your school**: the schools of her area that match the name (teacher-added ones carry "added by a teacher"), then
   "All schools in {area}" and "None of these: add my school". Empty name and not ticked: straight to the list of the area
   (**BROWSE_SCHOOLS**, up to 198 schools).
4. **ADD_SCHOOL**: name, area, EMIS (optional, digits; anything else is dropped), NFE yes / no / not sure.
5. **DUP_CHECK** (only when the gate fires): "Already on the list?" for a similar name in the same area or the same EMIS
   anywhere. "Yes, this is my school" joins it; "No" creates hers and flags it `possible_duplicate_of` for review.
6. Then "is this you?" (as v6), grades and subjects, done. A teacher who created a school then gets one more chat message
   with a **forwardable invite link**; `/invite` sends it again.

A colleague who taps the link sends `JOIN <CODE>`; the bot asks "is this your school?"; Yes sets her school and the form
shrinks to name + classes. The bot never messages a third party.

Failures never block registration: the duplicate check or the insert failing finishes her sign-up without a school, as
"none of these" always has.

## The switch (`app_settings`)

| key | value | effect |
|---|---|---|
| `school_create_in_flow` | `true` | on for every new person |
| `school_create_in_flow_phones` | JSON array of phone numbers | on for those phones only (the test numbers) |

Absent / malformed / unreadable = off. Cached 30 s per instance. The choice is made once at the first screen and stored with
that sign-up, so flipping the switch never changes the screens under someone mid-form.

## Publishing (an operator step; nothing here publishes anything)

1. Apply `V1.10.19__school_create_in_flow.sql` to the environment (additive; `lock_timeout` 3 s; no foreign key onto a big
   table). Rollback: `ROLLBACK_V1.10.19__school_create_in_flow.sql`.
2. Publish `registration-flow-v7.json` as a **new version of the environment's registration Flow** (Meta validates it; the
   OptIn / dynamic `required` / `visible` fields are the parts to watch) and point `REGISTRATION_FLOW_ID` at it only when
   its draft validates. Sandbox, staging and production each have their OWN Flow id (whatsapp-flows: the WABA trap).
3. Set `school_create_in_flow_phones`, test, then `school_create_in_flow` = `true`.

Undo, fastest first: set `school_create_in_flow` to `false` and clear `_phones` (the v7 Flow then behaves as v6);
point `REGISTRATION_FLOW_ID` back at the v6 Flow; roll back the migration (only if nothing has been created).

## Test numbers (`users.is_test_user`)

A school a test number adds is written with `is_probable_test = true`, so no real teacher, dashboard or coach ever sees it.
So that the new flow can be tested with test numbers, a test number (and only a test number) is duplicate-checked against,
searched among, shown and joined to the schools other test numbers added; an invite code for such a school still lands for
whoever holds it. A real teacher never meets a test-made school, and a roster row flagged as a test stays hidden from everyone.
To test the duplicate gate or the invite, use two test numbers (or two numbers that are both not flagged).

## Review queue (internal API, `x-api-key`)

`GET /api/internal/schools/review-queue` · `POST /api/internal/schools/:id/reviewed` · `/:id/edit` ·
`POST /api/internal/schools/merge {fromId,intoId,by}` · `/unmerge {logId}`. A merge moves teachers, coach links and invite
codes to the kept school, makes the copy inactive and logs exactly what moved; unmerge puts back only that.

## Urdu: DRAFT, needs a native read before it reaches a teacher

Written to the language-protocol rules (no gendered verbs toward the reader, Latin atoms isolated, Meta's caps in code
points) and checked by `tests/registration/bd-d2bdah-flow-v7-json.test.js`. Not yet read by a native speaker.

| key | English | Urdu (draft) |
|---|---|---|
| `regFormAreaLabel` | Area / sector | علاقہ / سیکٹر |
| `regFormNameLabel` | School name | اسکول کا نام |
| `regFormNameHelp` | Any spelling works. The EMIS code works too, if you know it. | کوئی بھی ہجے چلیں گے۔ EMIS کوڈ معلوم ہو تو وہ بھی چلے گا۔ |
| `regFormNotListed` | My school isn’t listed | میرا اسکول فہرست میں نہیں |
| `regFormPickNoteV7` | Schools in {area} that match “{query}”. Not yours? Choose “None of these”. | {area} کے وہ اسکول جو «{query}» سے ملتے ہیں۔ آپ کا نہیں؟ «ان میں نہیں» چنیں۔ |
| `regFormPickNothingV7` | No school in {area} matched “{query}”. Look at all schools in {area}, or add yours. | {area} میں «{query}» سے کوئی اسکول نہیں ملا۔ اس علاقے کے سب اسکول دیکھیں، یا اپنا اسکول شامل کریں۔ |
| `regFormPickAllNote` | All schools in {area}. Not there? Choose “None of these”. | {area} کے تمام اسکول۔ نہیں ملا؟ «ان میں نہیں» چنیں۔ |
| `regFormPickBrowse` | All schools in {area} | تمام اسکول: {area} |
| `regFormPickAdd` | None of these: add my school | ان میں نہیں: اسکول شامل کریں |
| `regFormTeacherAdded` | added by a teacher | ٹیچر نے شامل کیا |
| `regFormBrowseHeading` | All schools in {area} | تمام اسکول: {area} |
| `regFormAddHeading` | Add your school | اپنا اسکول شامل کریں |
| `regFormEmisLabel` | EMIS code (optional) | کوڈ EMIS (اختیاری) |
| `regFormEmisHelp` | Skip it if you are not sure. | یقین نہ ہو تو چھوڑ دیں۔ |
| `regFormNfeAsk` | Is it a Non-formal Education (NFE) school? | کیا یہ غیر رسمی تعلیم (NFE) کا اسکول ہے؟ |
| `regFormNfeLabel` | NFE school? | کیا NFE اسکول ہے؟ |
| `regFormNfeYes` | Yes | جی ہاں |
| `regFormNfeNo` | No | نہیں |
| `regFormNfeNotSure` | Not sure | یقین نہیں |
| `regFormAddButton` | Add school | اسکول شامل کریں |
| `regFormDupHeading` | Already on the list? | کیا پہلے سے فہرست میں ہے؟ |
| `regFormDupBodySimilar` | You typed “{typed}” in {area}. A school like this is already here: {school}{by}. | آپ نے {area} میں «{typed}» لکھا۔ ایسا اسکول پہلے سے موجود ہے: {school}{by}۔ |
| `regFormDupBodyEmis` | This EMIS code belongs to {school} in {area}. Is that your school? | یہ EMIS کوڈ {area} کے اسکول {school} کا ہے۔ کیا یہ آپ کا اسکول ہے؟ |
| `regFormDupBy` | , added by a teacher | ، جسے ایک ٹیچر نے شامل کیا |
| `regFormDupSame` | Yes, this is my school | جی ہاں، یہی میرا اسکول ہے |
| `regFormDupDifferent` | No, mine is a different school | نہیں، میرا اسکول مختلف ہے |
| `regFormDupWrongEmis` | No, I typed the wrong EMIS | نہیں، EMIS غلط لکھا تھا |
| `regFormContinue` | Continue | جاری رکھیں |
| `schoolInviteAdded` | Done. {school} ({area}) is added and your account is linked to it. Other teachers at your school? Send them this invite: they land straight on your school, no searching. | ہو گیا۔ {school} ({area}) شامل ہو گیا اور آپ کا اکاؤنٹ اس سے جڑ گیا۔ اسکول کے دوسرے اساتذہ کو یہ دعوت بھیجیں: وہ سیدھے آپ کے اسکول پر پہنچیں گے، تلاش کی ضرورت نہیں۔ |
| `schoolInviteShareBody` | Send this invite to the teachers at your school. They land straight on {school} ({area}), no searching. | اپنے اسکول کے اساتذہ کو یہ دعوت بھیجیں۔ وہ سیدھے {school} ({area}) پر پہنچیں گے، تلاش کی ضرورت نہیں۔ |
| `schoolInviteButton` | Invite colleagues | ساتھیوں کو دعوت دیں |
| `schoolInviteText` | {inviter} invited you to NIETE, the teaching assistant for ICT teachers. Join {school} ({area}): {link} | {inviter} نے آپ کو NIETE پر بلایا ہے، آئی سی ٹی کے اساتذہ کا ٹیچنگ اسسٹنٹ۔ {school} ({area}) میں شامل ہوں: {link} |
| `schoolInviteInviterFallback` | A teacher | ایک ٹیچر |
| `schoolJoinAsk` | {inviter} invited you to join {school} ({area}). Is this your school? | {inviter} نے آپ کو {school} ({area}) میں شامل ہونے کی دعوت دی ہے۔ کیا یہ آپ کا اسکول ہے؟ |
| `schoolJoinYes` | Yes, join | جی ہاں، شامل ہوں |
| `schoolJoinNo` | Different school | دوسرا اسکول |
| `schoolJoinedRegistered` | Done. You are now at {school} ({area}). | ہو گیا۔ اب آپ {school} ({area}) میں ہیں۔ |
| `schoolJoinInvalid` | That invite is no longer valid. You can still pick your school in this form. | یہ دعوت اب درست نہیں رہی۔ اس فارم میں اپنا اسکول چنا جا سکتا ہے۔ |
| `schoolJoinTooMany` | Too many invites today. Please try again tomorrow, or send /register. | آج بہت زیادہ دعوتیں استعمال ہو چکی ہیں۔ کل دوبارہ کوشش کریں، یا /register بھیجیں۔ |
| `schoolJoinWelcomeHeader` | Welcome to NIETE | NIETE میں خوش آمدید |
| `schoolJoinWelcomeBody` | Two quick steps: your name and your classes. Your school is already set. | دو مختصر مرحلے: آپ کا نام اور جماعتیں۔ آپ کا اسکول پہلے سے طے ہے۔ |
| `schoolJoinNoAck` | OK. You can pick or add your school any time: send /register. | ٹھیک ہے۔ اسکول کسی بھی وقت چنا یا شامل کیا جا سکتا ہے: /register بھیجیں۔ |
| `schoolInviteNone` | I can send an invite once your school is set. Send /register to pick or add it. | اسکول طے ہونے کے بعد میں دعوت بھیج سکتی ہوں۔ اسکول چننے یا شامل کرنے کے لیے /register بھیجیں۔ |
