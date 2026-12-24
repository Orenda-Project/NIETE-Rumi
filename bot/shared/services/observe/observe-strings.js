const { clampLanguage } = require('../../config/ux-strings');
/**
 * FEAT-053 bd-12/bd-14 — /observe user-facing strings, en/sw.
 * Follows the coaching-strings.js pattern (bd-1755): one function returning
 * the full string set for a language; chat copy localized to the user's
 * preferred language (D6 in the feature decision log).
 *
 * NOTE bd-14 will extend the why_coaching onboarding with the Swahili video +
 * a reflective conversation; the copy here is the v1 text spine it builds on.
 */

const STRINGS = {
  sw: {
    no_account: 'Samahani, sikupata akaunti yako. Tafadhali nitumie ujumbe wowote kwanza, kisha jaribu /observe tena.',
    capture_failed: 'Samahani — kumetokea hitilafu upande wangu wakati wa kuhifadhi uchunguzi huu. Rekodi yako haijapotea. Tafadhali andika /observe na uitume tena.',
    role_denied:
      'Samahani — huduma ya /observe ni ya viongozi wa shule (maafisa uwandani) kwa sasa. 💛\n\n' +
      'Kama wewe ni mwalimu, niko hapa kukusaidia: andika "menu" kuona ninachoweza kukufanyia.',
    onboard_why:
      'Karibu kwenye kazi ya ukocha, rafiki yangu. 🌱\n\n' +
      'Kabla hatujaanza, jambo moja la moyoni: kazi yako si ukaguzi — ni malezi. ' +
      'Mwalimu unayemtembelea si mtu wa kusimamiwa, ni mtu wa kusaidiwa akue. ' +
      'Wewe ni msiri wake: mtu anayemwamini, anayemsikiliza, anayemwonyesha alichokifanya vizuri — kisha anamsaidia kuona hatua MOJA ndogo ya kuboresha.\n\n' +
      'Kwa nini hili ni muhimu? Mwalimu anapokuamini, anafunguka. Anapofunguka, anajifunza. ' +
      'Anapojifunza, ufundishaji unabadilika — na hapo ndipo matokeo ya wanafunzi yanapoanza kupanda. ' +
      'Imani ya mwalimu kwako ndiyo daraja pekee la mabadiliko ya darasani.\n\n' +
      'Ukiingia darasani kesho, ingia kama mkocha — si mkaguzi. Tuko pamoja. 💛',
    onboard_functional:
      'Karibu /observe! Hivi ndivyo inavyofanya kazi:\n\n' +
      '1️⃣ Nenda darasani na urekodi somo (sauti)\n' +
      '2️⃣ Nitakuletea fomu ya MEWAKA iliyojazwa tayari — wewe hakiki na uibadilishe\n' +
      '3️⃣ Baadaye: mazungumzo ya kujenga (debrief) na mwalimu, na muhtasari kwa mwalimu',
    capture_prompt:
      '🎙 Sawa! Ukiwa darasani, bonyeza rekodi kwenye WhatsApp na urekodi somo lote (au sehemu yake — dakika 10 hadi 40).\n\n' +
      'Ukimaliza, nitumie rekodi hiyo hapa. Nitaisikiliza na kukuletea fomu ya MEWAKA iliyojazwa tayari kwa kila kiashiria — wewe utaihakiki na kuibadilisha unavyoona inafaa.',
    audio_received:
      '🎧 Nimepokea rekodi — asante! Naisikiliza sasa na kujaza fomu ya MEWAKA. Nitakutumia fomu ndani ya dakika 2–5.',
    flow_header: 'MEWAKA — rasimu',
    flow_body: 'Nimejaza fomu ya MEWAKA kutoka rekodi yako — kila kiashiria lina alama, ushahidi na ushauri. Fungua, hakiki, na ubadilishe unavyoona inafaa, kisha wasilisha.',
    flow_button: 'Fungua fomu',
    flow_fallback: 'Uchambuzi umekamilika ✅ — lakini fomu ya kuhariri bado haijawashwa kwenye mfumo huu. Wasiliana na timu ya NIETE.',
    submitted_ack: '✅ Asante! Uchunguzi wako wa MEWAKA umehifadhiwa pamoja na marekebisho yako.',
    // ── bd-21: debrief entry points ──────────────────────────────────
    debrief_choice_body:
      'Hatua inayofuata: mazungumzo ya kujenga (debrief) na mwalimu. 🌱\n\n' +
      'Nitakuandalia mwongozo mfupi wa mazungumzo — sifa za kweli, swali moja la kutafakari, na jambo MOJA la kuboresha. Je, uko tayari kuzungumza na mwalimu sasa, au baadaye?',
    btn_debrief_now: 'Debrief sasa',
    btn_debrief_later: 'Baadaye',
    debrief_later_ack:
      'Sawa kabisa — hakuna haraka. 💛 Ukiwa tayari kuzungumza na mwalimu, andika /observe na uchague uchunguzi huo kwenye orodha.',
    list_body:
      'Una mazungumzo ya kujenga (debrief) yanayosubiri. Chagua uchunguzi kuanza debrief yake, au anza uchunguzi mpya.',
    list_button: 'Chagua',
    list_section_title: 'Debrief zinazosubiri',
    list_new_observation: '🎙 Uchunguzi mpya',
    list_new_observation_desc: 'Anza uchunguzi mpya wa darasa',
    list_row_default_desc: 'Bonyeza kuanza debrief',
    // bd-2668 — who was observed (asked only when the capture was unbound)
    // bd-2675 — the tap event, the single nudge, and the honest stop
    send_tapped_fo: '✅ {name} amefungua ripoti yake.',
    send_nudged_fo: '🔔 {name} bado hajafungua ripoti — nimemkumbusha mara moja.',
    send_gave_up_fo: '{name} hajafungua ripoti. Sitamsumbua tena — mwambie akufungulie, kisha tuma tena kutoka /observe.',
    // The report was never SENT at all — a different situation from the one
    // above, where it was sent and she has not opened it. The next step is the
    // coach's own tap, so the copy points at it.
    send_undelivered_reminder_fo:
      '📨 Ripoti ya {name} iko tayari lakini haijatumwa bado. Andika /observe, chagua uchunguzi huo, na ubonyeze Tuma — inachukua mguso mmoja.',
    send_undelivered_gave_up_fo:
      'Ripoti ya {name} bado haijatumwa, kwa hivyo sitaikumbusha tena. Bado unaweza kuituma wakati wowote kutoka /observe.',
    // bd-88krt — Flow terminal-screen text (data-driven so a cancel never reads
    // "Observation scheduled")
    search_no_match: 'Hakuna kilicholingana — jaribu tena',
    school_already_mine: 'Tayari kwenye orodha yako',
    school_added_heading: 'Shule imeongezwa',
    school_removed_heading: 'Shule imeondolewa',
    flow_scheduled_heading: 'Uchunguzi umepangwa',
    flow_scheduled_body: 'Bonyeza /observe wakati wowote kuona ratiba yako.',
    obs_cancelled_heading: 'Uchunguzi umeghairiwa',
    obs_cancelled_body: 'Umeondolewa kwenye orodha yako — rekodi imehifadhiwa.',
    flow_cancelled_heading: 'Ziara imeghairiwa',
    flow_cancelled_body: 'Hakuna kurekodi. Bonyeza /observe kuona ratiba yako.',
    flow_rescheduled_heading: 'Ziara imehamishwa',
    flow_rescheduled_body: 'Bonyeza /observe kuona ratiba yako mpya.',
    flow_action_failed_heading: 'Haikufanikiwa',
    flow_action_failed_body: 'Bonyeza /observe ujaribu tena.',
    who_body: 'Umemchunguza mwalimu yupi? Hii husaidia ripoti kufika kwa mtu sahihi.',
    who_button: 'Chagua mwalimu',
    who_section: 'Walimu wako',
    who_other: 'Mtu mwingine',
    who_other_desc: 'Hayupo kwenye orodha hii',
    who_ack: 'Asante — nimeandika {name}.',
    who_other_ack: 'Sawa. Utaweza kuandika jina wakati wa kutuma ripoti.',
    who_stale: 'Orodha hii imepitwa na wakati. Utaweza kuandika jina wakati wa kutuma ripoti.',
    who_type_name: 'Andika jina la mwalimu kwa herufi za Kiingereza, nitamtafuta katika shule zako.',
    who_name_matches_body: 'Zaidi ya mwalimu mmoja katika shule zako analingana na "{name}". Chagua uliyemchunguza, au bonyeza "Mtu mwingine" kuandika zaidi ya jina.',
    who_name_none_retry: 'Sikumpata "{name}" kati ya walimu wa shule zako. Angalia tahajia na uandike jina tena kwa herufi za Kiingereza.',
    who_name_none_final: 'Bado hakuna mwalimu anayeitwa "{name}" katika shule zako. Hakuna shida: utaweza kuandika jina wakati wa kutuma ripoti.',
    list_send_desc_prefix: 'Tuma ripoti kwa',
    list_send_default_desc: 'Tuma ripoti kwa mwalimu',
    // ── bd-22: guided debrief ────────────────────────────────────────
    debrief_record_instruction:
      'Ukiwa na mwalimu: fungua kinasa sauti cha WhatsApp 🎙 na urekodi mazungumzo yenu yote — mwongozo utabaki hapa juu unapoirekodi.\n\n' +
      'Rekodi hiyo ni kwa AJILI YAKO tu: nitaisikiliza na kukupa maoni ya kukusaidia kukua kama mkocha. Mwalimu hataiona.',
    debrief_not_yours: 'Samahani — uchunguzi huo si wako, siwezi kufungua debrief yake.',
    debrief_already_done: '✅ Debrief ya uchunguzi huo imeshafanyika. Andika /observe kuanza uchunguzi mpya.',
    debrief_load_error: 'Samahani, sikuweza kupata uchunguzi huo sasa. Tafadhali jaribu tena baada ya dakika chache.',
    // ── bd-28: debrief recording + coach-the-coach ───────────────────
    debrief_audio_received:
      '🎧 Nimeipokea rekodi ya debrief — asante kwa kuniamini! Naisikiliza sasa; nitakutumia maoni ya kukusaidia kukua kama mkocha ndani ya dakika chache. Ni kati yangu na wewe tu. 💛',
    debrief_too_short:
      'Samahani — sikuweza kusikia mazungumzo ya kutosha kwenye rekodi hiyo. Kama debrief bado inaendelea, rekodi tena sehemu ndefu zaidi na unitumie — mwongozo bado uko hapa juu.',
    debrief_feedback_failed:
      'Nimeipokea rekodi yako, lakini nimeshindwa kuichambua sasa hivi. Andika /observe, chagua uchunguzi huo kwenye orodha, na urekodi tena — nitaisikiliza upya.',
    // bd-2kxxa.3 — transcription failed (provider outage etc.). Honest, and told
    // ONCE: the worker sweep retries by itself, so she must NOT re-record.
    debrief_processing_failed:
      'Sikuweza kuchakata rekodi hii ya debrief bado. Nitaendelea kujaribu tena mwenyewe — hakuna haja ya kurekodi upya. Kama hakuna kitu kitakachofika ndani ya saa moja, andika /observe na uchague debrief hiyo tena.',
    // The OTHER failure state, which shared the message above until now: a
    // WhatsApp media id that has expired. No retry can reach that recording, so
    // promising one leaves the coach waiting instead of re-recording.
    debrief_media_gone:
      'Rekodi hii ya debrief haipatikani tena — WhatsApp huhifadhi rekodi kwa wiki kadhaa tu, na hii imepita muda huo. Tafadhali rekodi debrief tena na unitumie.',
    // bd-jrxo3 — nothing bound: start from the school, then re-send the recording.
    redirect_pick_teacher:
      'Tuanze na shule ili rekodi hii imfikie mwalimu sahihi. Chagua shule, kisha mwalimu — kisha nitumie rekodi tena.',
    // bd-tju8f — explicit binding + three-stage worklist + cancel
    bind_prompt_body: 'Nimepokea rekodi. Ni ya uchunguzi wa mwalimu gani? Chagua hapa chini — walimu waliopangwa wapo juu.',
    bind_button: '📋 Chagua mwalimu',
    bind_section_title: 'Rekodi hii ni ya nani?',
    bind_row_visit_fallback: 'Uchunguzi uliopangwa',
    bind_row_other: 'Mwalimu mwingine',
    bind_row_other_desc: 'Chagua shule na mwalimu mwenyewe',
    bind_row_debrief: '🎙 Hii ni debrief',
    bind_row_debrief_desc: 'Iunganishe na uchunguzi unaosubiri',
    bind_row_self_dc: 'Somo langu mwenyewe',
    bind_row_self_dc_desc: 'Nipate maoni ya ufundishaji wangu',
    flow_terminal_refused: 'Uchunguzi huu ulighairiwa, kwa hivyo fomu hii haiwezi kutumwa.',
    bind_row_not_obs: 'Si uchunguzi',
    bind_row_not_obs_desc: 'Endelea kama ujumbe wa kawaida',
    bind_ack: '✅ Imeunganishwa na uchunguzi wa {name} — uchambuzi umeanza.',
    bind_expired: 'Rekodi hiyo haipo tena. Tafadhali itume tena.',
    bind_not_obs_ack: 'Sawa — endelea na mazungumzo ya kawaida.',
    bind_dupe_ack: 'Rekodi hii nimeshaipokea ({name}) — kazi inaendelea, hakuna haja ya kuituma tena.',
    bind_dupe_fallback_name: 'uchunguzi ule ule',
    bind_park_full: 'Jibu swali lililo hapo juu kwanza — kisha tuma rekodi inayofuata, ili rekodi yoyote isipotee.',
    capture_next_hint: 'Rekodi darasa linalofuata wakati wowote — nikilipokea nitakuuliza ni la mwalimu gani.',
    section_stage_a: '1️⃣ Kamilisha fomu',
    section_stage_b: '2️⃣ Fanya debrief',
    section_stage_c: '3️⃣ Tuma ripoti',
    list_section_new: 'Mpya',
    resume_desc_gate: 'Picha au andalio la somo linasubiri — bonyeza kukamilisha',
    resume_desc_form: 'Fomu inasubiri — bonyeza kufungua',
    resume_desc_retry: '⚠ Ilisimama — bonyeza kuanzisha tena',
    resume_desc_wait: 'Uchambuzi unaendelea — fomu itafika hivi karibuni',
    resume_desc_observe2: 'Hatua inayofuata ya ziara inasubiri — bonyeza kuifungua',
    resume_desc_observe2_form: 'Somo limerekodiwa — bonyeza kujaza fomu',
    resume_desc_obs612_form: 'Fomu ya FDE inasubiri — bonyeza kuijaza',
    resume_retry_ack: '🔄 Nimeanzisha tena — nitakutumia fomu ikiwa tayari.',
    resume_retry_exhausted: 'Nimejaribu mara kadhaa na hauwezi kukamilika. Rekodi yako ipo salama. Kama bado una sauti, nitumie tena — nitaanzisha uchunguzi mpya.',
    watchdog_stalled_coach: '⚠️ Uchunguzi uliorekodiwa ulisimama katikati na sikuweza kuuanzisha tena. Hakuna kilichopotea — rekodi ipo salama. Nitumie sauti tena nitaanzisha uchunguzi mpya.',
    resume_wait_ack: 'Bado ninaufanyia kazi — fomu itafika hivi karibuni.',
    btn_cancel_obs: 'Futa uchunguzi',
    btn_cancel_yes: 'Ndiyo, futa',
    btn_back: 'Rudi',
    btn_open_form: 'Fungua fomu',
    btn_retry_now: 'Anzisha tena',
    btn_ok_wait: 'Sawa',
    cancel_confirm_body: 'Ufute uchunguzi huu? Utaondoka kwenye orodha yako — rekodi itabaki salama.',
    cancel_ack: '✅ Uchunguzi umefutwa.',
    cancel_too_late: 'Ripoti imeshamfikia mwalimu, kwa hiyo uchunguzi huu hauwezi kufutwa tena.',
    long_audio_no_state:
      '🎧 Nimepokea rekodi ndefu — lakini sina uchunguzi unaosubiri kwako sasa. Kama ni rekodi ya somo au ya debrief, andika /observe kwanza (na uchague uchunguzi husika), kisha nitumie rekodi tena.',
    coach_card_title: 'Mbili nzuri · moja ya kujaribu',
    coach_card_eyebrow: 'Maoni ya Ukocha · Coaching Feedback',
    coach_card_value_eyebrow: 'Thamani uliyoiishi leo · The value you lived today',
    coach_card_subtitle: 'Kutoka kwenye mazungumzo yako na mwalimu — ni kati yangu na wewe tu.',
    coach_card_wins_label: 'Ulichofanya vizuri',
    pick_teacher_body:
      'Mtumie nani ripoti? Chagua mwalimu kutoka kwenye orodha yako, au ongeza mpya.',
    pick_teacher_button: 'Chagua mwalimu',
    pick_teacher_section: 'Walimu wako',
    pick_teacher_new: '➕ Mwalimu mpya',
    pick_teacher_more: 'Walimu zaidi…',
    pick_teacher_new_desc: 'Andika jina na namba ya simu',
    leader_registered_welcome:
      'Umesajiliwa kama kiongozi wa shule. 🌱 Ukiwa tayari kumtembelea mwalimu darasani, andika /observe — nitakusaidia kuchunguza somo, kuandaa mazungumzo ya kujenga, na kumtumia mwalimu ripoti yake.\nYou are registered as a school leader. When you are ready to visit a teacher, type /observe — I will help you observe the lesson, prepare the debrief, and send the teacher their report.',
    pick_teacher_manage: '🛠 Simamia walimu',
    pick_teacher_manage_desc: 'Ondoa au sahihisha mwalimu kwenye orodha yako',
    teacher_action_intro: '{school}\n\nOngeza mwalimu, mwondoe mmoja, au hariri maelezo. Kumwongeza mwalimu aliye shule nyingine kunamhamishia hapa.',
    manage_body: 'Chagua mwalimu wa kusimamia. Kuondoa hakufuti ripoti zilizotumwa — kunaondoa jina kwenye orodha yako tu.',
    manage_button: 'Chagua',
    manage_section: 'Orodha yako',
    manage_confirm_body: '{name} ({phone}) — unataka kufanya nini? Kubadilisha jina: mwandikie tena kwa namba ile ile.',
    manage_remove_btn: 'Ondoa kwenye orodha',
    manage_back_btn: 'Rudi',
    manage_removed_ack: '✅ {name} ameondolewa kwenye orodha yako.',
    coach_card_try_label: 'Jaribu hili wakati ujao',
    coach_card_closing: 'Chaguo ni lako — wewe ndiye mkocha. 🌱',
    // bd-30 — the harm gate: the officer disparaged the teacher. Honest, not congratulatory.
    coach_concern_opener:
      'Nimesikiliza mazungumzo yenu. Kuna jambo moja lazima nikuambie kwa ukweli — kwa sababu ninakujali, na kwa sababu mwalimu huyu anakutegemea. 💛',
    coach_concern_title: 'Jambo la kuzungumza kwa uwazi',
    coach_concern_closing:
      'Sikuandiki hili kukuhukumu. Kila mkocha hukosea, na mkocha bora ndiye anayeweza kusikia hili na kubadilika. Tunaanza upya kesho. 🌱',
    // ── bd-24/25/32: combined report to the teacher ──────────────────
    send_choice_body:
      'Hatua ya mwisho: kumtumia mwalimu ripoti yake — ripoti rasmi ya MEWAKA pamoja na kumbukumbu za mazungumzo yenu. Utaiona kwanza kabla haijatumwa. Je, tumtumie?',
    btn_send_report: 'Tuma ripoti',
    btn_send_later: 'Baadaye',
    send_later_ack:
      'Sawa. 💛 Ukiwa tayari, andika /observe na uchague uchunguzi huo — utaona chaguo la kutuma ripoti (📨).',
    send_ask_details:
      'Niambie jina la mwalimu na namba yake ya simu — ujumbe mmoja tu.\n\nMfano: *Bi. Zainabu, 0712 345 678*',
    send_details_reask:
      'Samahani, sikuelewa. Tafadhali andika jina NA namba ya simu ya Tanzania pamoja.\n\nMfano: *Bi. Zainabu, 0712 345 678*',
    send_preview_coming:
      'Sawa — {name} ({phone}). Naandaa ripoti yake sasa; nitakuonyesha KWANZA kabla ya kutuma. Dakika 1–2. ⏳',
    send_confirm_body:
      '📨 Kwa: \u2068{name}\u2069 (\u2066{phone}\u2069){school_line}\n\nHii hapo juu ndiyo ripoti kamili atakayopokea — ripoti rasmi ya MEWAKA pamoja na kumbukumbu za debrief yenu. Je, huyu ndiye mwalimu sahihi? Bonyeza *Tuma sasa* kutuma, au *Mtu mwingine* kuchagua mwalimu mwingine.',
    send_confirm_school: '\n🏫 Shule: \u2068{school}\u2069',
    btn_send_now: 'Tuma sasa',
    btn_send_cancel: 'Ghairi',
    btn_send_other: 'Mtu mwingine',
    send_delivering: '📨 Natuma ripoti kwa mwalimu sasa. Nitakujulisha ikifika.',
    send_cancel_ack: 'Sawa — sijatuma chochote. Ukibadili mawazo, andika /observe na uchague uchunguzi huo.',
    send_already_sent: '✅ Ripoti ya uchunguzi huo imeshatumwa kwa mwalimu.',
    send_waiting_tap_info: '📨 Ripoti iko tayari — mwaliko ulitumwa kwa {name} ({date}). Bado hajaugusa; ninamkumbusha, na ripoti itafika mara tu atakapobonyeza.',
    send_done_fo: '✅ Ripoti imefika kwa mwalimu. Asante kwa kazi nzuri ya ukocha! 🌱',
    // bd-o15qnr.39.2: the caption on the observer's own copy of the report she sent from the app (DRAFT, native check).
    report_copy_observer: 'Nakala ya ripoti iliyotumwa kwa {name}',
    // bd-2411: delivery to the teacher failed on the worker; tell the coach so it isn't a silent drop.
    send_failed_fo: '⚠️ Samahani — ripoti haikuweza kutumwa kwa mwalimu sasa hivi. Andika /observe, chagua uchunguzi huo, na ujaribu tena kutuma (📨).',
    // bd-trksw9: the report's written feedback could not be generated — nothing was sent; one tap rebuilds it.
    send_preview_failed_fo: '⚠️ Samahani — ripoti ya {name} haikuweza kuandaliwa kwa sababu ya hitilafu ya kiufundi. Bonyeza hapa chini kujaribu tena.',
    // A plain-text step when WhatsApp refuses the buttons twice (observe-send: never a silent preview).
    send_preview_failed_text: '⚠️ Samahani — ripoti ya {name} haikuweza kuandaliwa kwa sababu ya hitilafu ya kiufundi. Andika /observe, chagua uchunguzi huu kwenye orodha (📨) ili kujaribu tena.',
    send_confirm_unavailable: '⚠️ Ripoti iliyo hapo juu iko tayari, lakini vitufe vya kutuma havikufika. Andika /observe, chagua uchunguzi huu kwenye orodha (📨) ili kuituma.',
    btn_regenerate_report: 'Tengeneza upya',
    send_template_queued_fo:
      '📨 Mwalimu hajanitumia ujumbe hivi karibuni, kwa hivyo nimemtumia mwaliko rasmi — akiubonyeza, ripoti yake itamfikia mara moja. Nitakujulisha.',
    send_operator_review_fo:
      '🔎 Ripoti imepelekwa kwa timu ya NIETE kwa ukaguzi wa mwisho (utaratibu wa majaribio). Ikithibitishwa, itamfikia mwalimu.',
    report_caption_teacher:
      'Ripoti yako ya somo 🌱 Imeandaliwa kutokana na uchunguzi wa {fo} — pamoja na kumbukumbu za mazungumzo yenu.',
    report_caption_teacher_obs612: 'Ripoti yako ya somo 🌱 Kutoka kwa ziara ya {fo}, kwenye zana ya uchunguzi ya FDE.',
    // bd-31ziu8: a FICO 6-12 visit's report (ICT grades 6-12; code name FICO-S v1.1). It keeps its debrief (HITL).
    report_caption_teacher_ficos: 'Ripoti yako ya somo 🌱 Kutoka kwa ziara ya {fo}, kwa FICO 6-12 — pamoja na kumbukumbu za mazungumzo yenu.',
    companion_from_label: 'Kutoka kwa',
    companion_commitment_label: 'Ahadi yako',
    companion_closing: 'Tunajivunia kazi yako. Tuko pamoja. 💛',
  },

  // FEAT-093 bd-53 — Urdu, authored natively (never machine-mirrored from sw/en).
  // Same trust rules: never a score to the teacher, warm and direct, second person.
  ur: {
    fid_truncation_recheck:
      'نوٹ: ریکارڈنگ سبق مکمل ہونے سے پہلے ختم ہوتی دکھائی دیتی ہے، اس لیے بعد کے مراحل کی '
      + 'درست جانچ نہیں ہو سکی۔ نیچے جس درجہ بندی سے اختلاف ہو، براہ کرم اُس پر دوبارہ نظر ڈالیں۔',
    // bd-r2uzg1.21.1 — see the en entries. طریقہ is the coach portal's word for a move ("طریقہ ۳ از ۹").
    fid_move_mandatory: 'لازمی طریقہ',
    fid_move_group: 'متعلقہ گروپ کے لیے لازمی طریقہ',
    fid_move_optional: 'اختیاری طریقہ، اسکور میں شمار نہیں',
    no_account: 'معاف کیجیے، آپ کا اکاؤنٹ نہیں ملا۔ براہ کرم پہلے رجسٹر کریں۔',
    capture_failed: 'معاف کیجیے — یہ مشاہدہ محفوظ کرتے وقت میری طرف سے مسئلہ ہوا۔ آپ کی ریکارڈنگ ضائع نہیں ہوئی۔ براہ کرم دوبارہ \u2066/observe\u2069 لکھ کر بھیجیں۔',
    // bd-erpvf (HITL row 185) — see the en entry. `کا تجزیہ` is masculine, so
    // `کیا جا چکا ہے` agrees with it, not with ریکارڈنگ.
    capture_duplicate_recording: 'اس کلاس روم ریکارڈنگ کا تجزیہ پہلے ہی کیا جا چکا ہے۔ براہ کرم نئی ریکارڈنگ بھیجیں۔',
    role_denied: 'یہ سہولت اسکول لیڈرز، سپروائزرز، کوچز اور پرنسپلز کے لیے ہے۔ اگر آپ کو یہ کردار ملنا چاہیے تو اپنی ٹیم سے رابطہ کریں۔',
    onboard_why:
      'کوچنگ کے کام میں خوش آمدید۔ 🌱\n\nشروع کرنے سے پہلے دل کی ایک بات: آپ کا کام معائنہ نہیں — پرورش ہے۔ کسی استاد کے پاس آپ کا جانا نگرانی کے لیے نہیں، مدد کے لیے ہے۔ آپ اُن کے رازدار ہیں: جن پر وہ بھروسہ کریں، جو سنیں، جو دکھائیں کہ کیا اچھا ہوا — اور پھر بہتری کا صرف ایک چھوٹا قدم دکھائیں۔\n\nیہ کیوں اہم ہے؟ بھروسے سے بات کھلتی ہے۔ کھلی بات سے سیکھنا شروع ہوتا ہے۔ اور سیکھنے سے کلاس بدلتی ہے۔\n\n🎙 تیار ہوں تو کلاس میں WhatsApp پر ریکارڈ دبائیں اور سبق ریکارڈ کریں (10 سے 40 منٹ)۔ مکمل ہونے پر ریکارڈنگ مجھے بھیج دیں۔',
    onboard_functional:
      'کوچنگ کے کام میں خوش آمدید۔ 🌱\n\n🎙 کلاس میں WhatsApp پر ریکارڈ دبائیں اور سبق ریکارڈ کریں (10 سے 40 منٹ)۔ مکمل ہونے پر ریکارڈنگ مجھے یہاں بھیج دیں۔',
    capture_prompt: '🎙 جب تیار ہوں: کلاس کا سبق ریکارڈ کر کے مجھے بھیجیں (وائس نوٹ یا فائل، دونوں چلتے ہیں)۔',
    audio_received: '🎧 ریکارڈنگ مل گئی — شکریہ! اب میں سن کر فارم بھر رہی ہوں۔ 2 سے 5 منٹ میں فارم بھیجوں گی۔',
    flow_header: 'مشاہدے کا فارم — مسودہ',
    flow_body: 'میں نے آپ کی ریکارڈنگ سے فارم بھر دیا ہے — ہر اشاریے پر اسکور، ثبوت اور مشورہ۔ کھولیں، جانچیں، جو مناسب لگے بدلیں، پھر جمع کریں۔',
    flow_button: 'فارم کھولیں',
    flow_fallback: 'فارم نہیں کھل رہا؟ دوبارہ \u2066/observe\u2069 لکھیں۔',
    submitted_ack: '✅ شکریہ! آپ کا مشاہدہ آپ کی ترامیم کے ساتھ محفوظ ہو گیا۔',
    debrief_choice_body: 'اگلا قدم: استاد کے ساتھ تعمیری گفتگو (ڈی بریف)۔ 🌱\n\nمیں آپ کے لیے مختصر گفتگو کا خاکہ تیار کروں گی — سچی تعریف، غور کا ایک سوال، اور بہتری کی صرف ایک بات۔ ابھی بات کریں یا بعد میں؟',
    btn_debrief_now: 'ابھی ڈی بریف',
    btn_debrief_later: 'بعد میں',
    debrief_later_ack: 'ٹھیک ہے — یہ مشاہدہ \u2066/observe\u2069 لکھنے پر فہرست میں ملے گا۔',
    list_body: 'آپ کی تعمیری گفتگوئیں (ڈی بریف) منتظر ہیں۔ کوئی مشاہدہ چنیں، یا نیا مشاہدہ شروع کریں۔',
    list_button: '📋 چنیں',
    list_section_title: 'منتظر ڈی بریف',
    list_new_observation: '🎙 نیا مشاہدہ',
    list_new_observation_desc: 'کلاس کا نیا مشاہدہ شروع کریں',
    list_row_default_desc: 'ڈی بریف باقی ہے',
    // bd-2668 — who was observed (asked only when the capture was unbound)
    // bd-2675 — the tap event, the single nudge, and the honest stop
    send_tapped_fo: '✅ {name} نے اپنی رپورٹ کھول لی ہے۔',
    send_nudged_fo: '🔔 {name} نے ابھی تک رپورٹ نہیں کھولی — ایک بار یاد دہانی بھیج دی ہے۔',
    send_gave_up_fo: '{name} نے رپورٹ نہیں کھولی۔ اب مزید یاد دہانی نہیں بھیجوں گی — انہیں بتا دیں، پھر \u2066/observe\u2069 سے دوبارہ بھیج دیں۔',
    // Gender-agnostic when addressing the coach (imperatives only).
    send_undelivered_reminder_fo:
      '📨 {name} کی رپورٹ تیار ہے مگر ابھی بھیجی نہیں گئی۔ \u2066/observe\u2069 لکھیں، وہ مشاہدہ چنیں، اور بھیجیں پر ٹیپ کر دیں — ایک ٹیپ کا کام ہے۔',
    send_undelivered_gave_up_fo:
      '{name} کی رپورٹ ابھی تک نہیں بھیجی گئی، اس لیے اب یاد دہانی نہیں بھیجوں گی۔ \u2066/observe\u2069 سے جب چاہیں بھیج سکتے ہیں۔',
    // bd-88krt — Flow terminal-screen text (per-language, never hardcoded)
    search_no_match: 'کچھ نہیں ملا — دوبارہ کوشش کریں',
    school_already_mine: 'پہلے سے آپ کی فہرست میں',
    school_added_heading: 'اسکول شامل ہو گیا',
    school_removed_heading: 'اسکول ہٹا دیا گیا',
    flow_scheduled_heading: 'مشاہدہ شیڈول ہو گیا',
    flow_scheduled_body: 'اپنا شیڈول دیکھنے کے لیے کبھی بھی \u2066/observe\u2069 لکھیں۔',
    obs_cancelled_heading: 'مشاہدہ منسوخ ہو گیا',
    obs_cancelled_body: 'یہ آپ کی فہرست سے ہٹ گیا — ریکارڈنگ محفوظ ہے۔',
    flow_cancelled_heading: 'ملاقات منسوخ ہو گئی',
    flow_cancelled_body: 'اب کچھ ریکارڈ نہیں کرنا۔ شیڈول دیکھنے کے لیے \u2066/observe\u2069 لکھیں۔',
    flow_rescheduled_heading: 'ملاقات منتقل ہو گئی',
    flow_rescheduled_body: 'نیا شیڈول دیکھنے کے لیے \u2066/observe\u2069 لکھیں۔',
    flow_action_failed_heading: 'یہ کام مکمل نہیں ہوا',
    flow_action_failed_body: 'دوبارہ کوشش کے لیے \u2066/observe\u2069 لکھیں۔',
    who_body: 'آپ نے کس ٹیچر کا مشاہدہ کیا؟ اس سے رپورٹ درست ٹیچر تک پہنچتی ہے۔',
    who_button: 'ٹیچر منتخب کریں',
    who_section: 'آپ کے ٹیچرز',
    who_other: 'کوئی اور',
    who_other_desc: 'اس فہرست میں موجود نہیں',
    who_ack: 'شکریہ — {name} محفوظ کر لیا۔',
    who_other_ack: 'ٹھیک ہے۔ رپورٹ بھیجتے وقت نام لکھ سکتے ہیں۔',
    who_stale: 'یہ فہرست پرانی ہو چکی ہے۔ رپورٹ بھیجتے وقت نام لکھ سکتے ہیں۔',
    who_type_name: 'ٹیچر کا نام انگریزی حروف میں لکھ کر بھیجیں، اسے آپ کے اسکولوں کی فہرست میں تلاش کیا جائے گا۔',
    who_name_matches_body: 'آپ کے اسکولوں میں ایک سے زیادہ ٹیچرز کا نام \u2068{name}\u2069 سے ملتا ہے۔ جن کا مشاہدہ کیا، انہیں چنیں، یا «کوئی اور» دبا کر نام کا مزید حصہ لکھیں۔',
    who_name_none_retry: 'آپ کے اسکولوں کے ٹیچرز میں \u2068{name}\u2069 نہیں ملا۔ ہجے دیکھ کر نام دوبارہ انگریزی حروف میں لکھیں۔',
    who_name_none_final: 'آپ کے اسکولوں میں اب بھی \u2068{name}\u2069 نام کا کوئی ٹیچر نہیں ملا۔ کوئی بات نہیں: نام رپورٹ بھیجتے وقت لکھا جا سکتا ہے۔',
    list_send_desc_prefix: 'رپورٹ بھیجنا باقی: ',
    list_send_default_desc: 'استاد کو رپورٹ بھیجیں',
    debrief_record_instruction:
      'استاد کے پاس ہوں تو: WhatsApp کا وائس ریکارڈر 🎙 کھول کر اپنی پوری گفتگو ریکارڈ کریں — خاکہ اوپر موجود رہے گا۔\n\nیہ ریکارڈنگ صرف آپ کے لیے ہے: میں سن کر آپ کو بطور کوچ بڑھنے میں مدد دوں گی۔ یہ استاد تک کبھی نہیں پہنچے گی۔',
    debrief_not_yours: 'یہ مشاہدہ آپ کے کھاتے کا نہیں لگتا۔',
    debrief_already_done: 'اس مشاہدے کی ڈی بریف مکمل ہو چکی ہے۔ ✅',
    debrief_load_error: 'معاف کیجیے، کچھ گڑبڑ ہو گئی۔ دوبارہ کوشش کریں یا \u2066/observe\u2069 لکھیں۔',
    debrief_audio_received: '🎧 ڈی بریف کی ریکارڈنگ مل گئی — بھروسے کا شکریہ! سن کر چند منٹ میں آپ کو رائے بھیجوں گی۔ یہ صرف میرے اور آپ کے درمیان ہے۔',
    debrief_too_short: 'ریکارڈنگ بہت مختصر لگی۔ پوری گفتگو ریکارڈ کر کے دوبارہ بھیجیں۔',
    // bd-zq0ea (HITL row 185) — see the en entry. `کا تجزیہ` is masculine, so
    // `کیا جا چکا ہے` agrees with it, not with ریکارڈنگ.
    debrief_duplicate_recording: 'اس ڈی بریف ریکارڈنگ کا تجزیہ پہلے ہی کیا جا چکا ہے۔',
    debrief_feedback_failed: 'معاف کیجیے، رائے تیار نہیں ہو سکی۔ ریکارڈنگ محفوظ ہے — تھوڑی دیر بعد دوبارہ کوشش ہو گی۔',
    // bd-2kxxa.3 — gender-agnostic when addressing the coach (imperatives only).
    debrief_processing_failed:
      'ڈی بریف کی ریکارڈنگ ابھی پروسیس نہیں ہو سکی۔ میں خود بخود دوبارہ کوشش کرتی رہوں گی — دوبارہ ریکارڈ کرنے کی ضرورت نہیں۔ اگر ایک گھنٹے میں رائے نہ آئے تو \u2066/observe\u2069 لکھ کر یہ ڈی بریف دوبارہ چنیں۔',
    // Gender-agnostic when addressing the coach (imperatives only).
    debrief_media_gone:
      'ڈی بریف کی یہ ریکارڈنگ اب دستیاب نہیں ہے — واٹس ایپ ریکارڈنگ صرف چند ہفتوں تک رکھتا ہے، اور یہ اس سے پرانی ہو چکی ہے۔ براہِ کرم ڈی بریف دوبارہ ریکارڈ کر کے مجھے بھیج دیں۔',
    // bd-jrxo3 — gender-agnostic when addressing the coach (imperatives only).
    redirect_pick_teacher:
      'آئیے اسکول سے شروع کرتے ہیں تاکہ یہ ریکارڈنگ صحیح استاد تک پہنچے۔ پہلے اسکول چنیں، پھر استاد — اور اس کے بعد ریکارڈنگ دوبارہ بھیج دیں۔',
    // bd-tju8f — explicit binding + three-stage worklist + cancel
    bind_prompt_body: 'ریکارڈنگ مل گئی۔ یہ کس استاد کے مشاہدے کی ہے؟ نیچے سے چنیں — شیڈول والے استاد سب سے اوپر ہیں۔',
    bind_button: '📋 استاد چنیں',
    bind_section_title: 'یہ ریکارڈنگ کس کی ہے؟',
    bind_row_visit_fallback: 'شیڈول شدہ مشاہدہ',
    bind_row_other: 'کوئی اور استاد',
    bind_row_other_desc: 'اسکول اور استاد خود چنیں',
    bind_row_debrief: '🎙 یہ ڈی بریف ہے',
    bind_row_debrief_desc: 'کسی منتظر مشاہدے سے جوڑیں',
    bind_row_self_dc: 'میرا اپنا سبق',
    bind_row_self_dc_desc: 'اپنی تدریس پر رائے لیں',
    flow_terminal_refused: 'یہ مشاہدہ منسوخ ہو چکا ہے، اس لیے اب یہ فارم جمع نہیں ہو سکتا۔',
    // bd-ra8xu.38 — FICO17 v6 /observe review: why a screen will not go on. DRAFT Urdu, for native review.
    v6_choose_level: 'ایک لیول چنیں۔',
    v6_write_why: 'لکھیں کہ آپ نے یہ لیول کیوں چنا (کم از کم 20 حروف)۔',
    v6_check_numbers: 'دونوں نمبر دوبارہ دیکھیں۔',
    v6_change_why: 'آپ نے ریکارڈنگ سے دیا گیا لیول بدلا ہے۔ وجہ لکھیں (کم از کم 20 حروف)۔',
    v6_fix_heading: 'آگے بڑھنے سے پہلے یہ ٹھیک کریں:',
    // FICO17 v6 coach form, one indicator per screen (13 Nov). DRAFT Urdu, for the rubric owner's review. {l} is a
    // section letter and {code} an indicator code (both isolated by the caller); numbers arrive in Urdu digits.
    v6f_section: 'حصہ {l}',
    v6f_progress: 'حصہ {l} · {n} میں سے {i}',
    v6f_intro_count: 'اس حصے میں {n} اشاریے ہیں، ہر اسکرین پر ایک۔',
    v6f_intro_rumi: 'ان میں سے {k} کا لیول \u2066NIETE\u2069 ٹیچنگ اسسٹنٹ نے ریکارڈنگ سے چنا ہے: ہر ایک کو دیکھیں۔',
    v6f_intro_room: 'باقی {m} کا لیول (کلاس) آپ کلاس میں جو دیکھا اس سے خود چنیں، وجہ کے ساتھ۔',
    v6f_room_tag: '(کلاس)',
    v6f_start: 'حصہ {l} شروع کریں',
    // bd-ra8xu.60 — Observation Notes (DRAFT for native review, like the other v6 coach strings).
    v6f_notes_heading: '📝 آپ کے مشاہدے کے نوٹس',
    notes_invite: '📝 انتظار کے دوران: کلاس میں آپ نے کیا دیکھا جو ریکارڈنگ میں سنائی نہیں دیتا؟ بورڈ، گروپ کا کام، کون خاموش رہا۔ فارم کھولنے سے پہلے اسے مشاہدے کے نوٹس میں لکھ دیں۔',
    notes_button: 'نوٹس لکھیں',
    notes_saved: '📝 آپ کے نوٹس اس مشاہدے کے ساتھ محفوظ ہو گئے ({n})۔ یہ فارم کے ہر حصے کے شروع میں نظر آئیں گے۔',
    notes_saved_late: '📝 آپ کے نوٹس اس مشاہدے کے ساتھ محفوظ ہو گئے ({n})۔',
    notes_count_one: '{n} نوٹ',
    notes_count_many: '{n} نوٹس',
    notes_digits: '۰۱۲۳۴۵۶۷۸۹',
    notes_clock: '⁦{t}⁩',
    notes_not_saved: 'معذرت، نوٹس محفوظ نہیں ہو سکے۔ دوبارہ کوشش کریں۔',
    nf_heading: 'آپ نے کلاس میں کیا دیکھا؟',
    nf_help: 'وہ لکھیں جو ریکارڈنگ میں سنائی نہیں دیتا۔ یہ نوٹس ریکارڈنگ کے ساتھ پڑھے جائیں گے۔',
    nf_label: 'آپ کے نوٹس',
    nf_helper: 'کسی بھی زبان میں، ہر نوٹ نئی لائن پر۔ فارم کھولنے سے پہلے لکھیں۔',
    nf_save: 'نوٹس محفوظ کریں',
    v6f_rumi_chose: '\u2066NIETE\u2069 ٹیچنگ اسسٹنٹ نے ریکارڈنگ سے {level} چنا۔ اگر آپ نے کچھ اور دیکھا تو بدلیں۔',
    v6f_rumi_none: '\u2066NIETE\u2069 ٹیچنگ اسسٹنٹ ریکارڈنگ سے لیول نہیں چن سکی۔ جو لیول آپ نے دیکھا وہ چنیں۔',
    v6f_level: 'لیول',
    v6f_level_room: 'لیول · آپ چنیں',
    v6f_evidence: 'ثبوت',
    v6f_evidence_help: 'ریکارڈنگ میں کیا سنا گیا؛ ضرورت ہو تو بدلیں',
    v6f_improve: 'بہتری کے لیے',
    v6f_improve_help: 'استاد اگلی بار کیا کرے',
    v6f_change: 'تبدیلی کی وجہ',
    v6f_change_help: 'صرف اگر آپ نے ریکارڈنگ سے دیا گیا لیول بدلا (کم از کم ۲۰ حروف)۔',
    v6f_why: 'اس لیول کی وجہ',
    v6f_why_help: 'کم از کم ۲۰ حروف: آپ نے کلاس میں کیا دیکھا۔',
    // Per-indicator N/A (19 Nov): the room indicators that offer N/A (C3 C5 D4). The published Flow marks the box required. DRAFT.
    v6f_why_help_na: 'لیول کے لیے کم از کم ۲۰ حروف۔ لاگو نہیں کے لیے ایک دو لفظ کافی ہیں۔',
    v6f_from_recording: 'ریکارڈنگ سے',
    v6f_coach_adds: 'کوچ شامل کرتا ہے:',
    v6f_next: 'آگے',
    v6f_submit: 'مشاہدہ جمع کریں',
    v6f_rec_nothing: 'ریکارڈنگ میں اس کے لیے کچھ نہیں ملا۔',
    v6f_rec_starred: '★ ستارے والا اشاریہ: یہ صرف آپ کا ہے۔ \u2066NIETE\u2069 ٹیچنگ اسسٹنٹ اسے نہیں سنتی؛ جو آپ نے دیکھا اسی سے لیول دیں۔',
    v6f_rec_ie: 'ریکارڈنگ سے یہ معلوم نہیں ہو سکا۔ جو آپ نے دیکھا اس سے لیول چنیں۔',
    v6f_rec_na: 'ریکارڈنگ کو سبق میں یہ نہیں ملا۔',
    v6f_d2_turns: 'پہلے آدھے حصے میں طلبہ {a} بار بولے اور دوسرے میں {b} بار۔ ریکارڈنگ یہ نہیں بتا سکتی کہ کتنے مختلف بچے بولے۔',
    bind_row_not_obs: 'یہ مشاہدہ نہیں',
    bind_row_not_obs_desc: 'عام پیغام کے طور پر جاری رکھیں',
    bind_ack: '✅ {name} کے مشاہدے سے جوڑ دیا — تجزیہ شروع ہے۔',
    bind_expired: 'یہ ریکارڈنگ اب محفوظ نہیں رہی۔ براہِ کرم دوبارہ بھیجیں۔',
    bind_not_obs_ack: 'ٹھیک ہے — عام گفتگو جاری رکھیں۔',
    bind_dupe_ack: 'یہ ریکارڈنگ پہلے ہی مل چکی ہے ({name}) — کام جاری ہے، دوبارہ بھیجنے کی ضرورت نہیں۔',
    bind_dupe_fallback_name: 'اسی مشاہدے',
    bind_park_full: 'پہلے اوپر والے سوال کا جواب دیں — پھر اگلی ریکارڈنگ بھیجیں، تاکہ کوئی ریکارڈنگ ضائع نہ ہو۔',
    capture_next_hint: 'اگلی کلاس جب چاہیں ریکارڈ کریں — بھیجنے پر میں پوچھ لوں گی کہ وہ کس استاد کی ہے۔',
    section_stage_a: '1️⃣ فارم مکمل کریں',
    section_stage_b: '2️⃣ ڈی بریف کریں',
    section_stage_c: '3️⃣ رپورٹ بھیجیں',
    list_section_new: 'نیا',
    resume_desc_gate: 'تصویر یا سبق کا منصوبہ باقی — دبا کر مکمل کریں',
    resume_desc_form: 'فارم بھرنا باقی — دبا کر کھولیں',
    resume_desc_retry: '⚠ رک گیا تھا — دبا کر دوبارہ چلائیں',
    resume_desc_wait: 'تجزیہ جاری ہے — فارم جلد ملے گا',
    resume_desc_observe2: 'وزٹ کا اگلا مرحلہ باقی ہے — دبا کر کھولیں',
    resume_desc_observe2_form: 'سبق ریکارڈ ہو چکا ہے — دبا کر فارم بھریں',
    resume_desc_obs612_form: 'ایف ڈی ای فارم باقی ہے — دبا کر بھریں',
    resume_retry_ack: '🔄 دوبارہ شروع کر دیا — فارم تیار ہوتے ہی بھیج دوں گی۔',
    resume_retry_exhausted: 'میں نے اسے کئی بار چلایا، لیکن یہ مکمل نہیں ہو سکا۔ ریکارڈنگ محفوظ ہے۔ اگر آڈیو اب بھی موجود ہو تو دوبارہ بھیج دیں — میں نیا مشاہدہ شروع کر دوں گی۔',
    watchdog_stalled_coach: '⚠️ جو مشاہدہ ریکارڈ ہوا تھا وہ درمیان میں رک گیا اور دوبارہ نہیں چل سکا۔ کچھ ضائع نہیں ہوا — ریکارڈنگ محفوظ ہے۔ آڈیو دوبارہ بھیج دیں، میں نیا مشاہدہ شروع کر دوں گی۔',
    resume_wait_ack: 'اس پر کام جاری ہے — فارم جلد پہنچے گا۔',
    btn_cancel_obs: 'مشاہدہ منسوخ کریں',
    btn_cancel_yes: 'ہاں، منسوخ کریں',
    btn_back: 'واپس',
    btn_open_form: 'فارم کھولیں',
    btn_retry_now: 'دوبارہ چلائیں',
    btn_ok_wait: 'ٹھیک ہے',
    cancel_confirm_body: 'یہ مشاہدہ منسوخ کر دیں؟ یہ آپ کی فہرست سے ہٹ جائے گا — ریکارڈنگ محفوظ رہے گی۔',
    cancel_ack: '✅ مشاہدہ منسوخ ہو گیا۔',
    cancel_too_late: 'رپورٹ استاد کو جا چکی ہے، اس لیے یہ مشاہدہ اب منسوخ نہیں ہو سکتا۔',
    long_audio_no_state: 'لمبی ریکارڈنگ ملی — لیکن ابھی کوئی مشاہدہ زیرِ عمل نہیں۔ پہلے \u2066/observe\u2069 لکھیں، پھر ریکارڈنگ بھیجیں۔',
    coach_card_title: 'آج کی ڈی بریف',
    coach_card_eyebrow: 'کوچنگ کی رائے',
    coach_card_value_eyebrow: 'آج آپ نے جو قدر جی',
    coach_card_subtitle: 'استاد سے آپ کی گفتگو سے — صرف میرے اور آپ کے درمیان۔',
    // bd-y7jr8 — the 3+1 headings, matching the debrief guide the coach reads
    coach_card_wins_label: 'کیا اچھا کیا',
    coach_card_action_label: 'عملی منصوبہ',
    coach_card_reflect_label: 'اگلی بار سے پہلے خود سے پوچھیں',
    guide_reflect_label: 'یہ سوال آخر میں پوچھیں',
    // The debrief notes, in the order of the coach-debrief rubric (went well · work on first · a moment · six lines)
    guide_went_well_label: 'اچھی بات سے شروع کریں',
    guide_work_on_label: 'پہلا کام',
    guide_seen_label: 'آپ نے دیکھا:',
    guide_next_label: 'اگلا قدم (آپ کے جاننے کے لیے، کہنے کے لیے نہیں):',
    guide_moment_label: 'ڈسکس کرنے والا لمحہ',
    guide_moment_wrong_label: 'غلط جواب',
    guide_moment_partly_label: 'جزوی درست جواب',
    guide_conversation_label: 'اپنی گفتگو کے لیے',
    guide_cue_wait: '(خاموشی سے انتظار کریں)',
    guide_cue_name_it: '(استاد کو خود بتانے دیں)',
    guide_cue_rehearse: '(تین سے پانچ سیکنڈ انتظار کریں)',
    // The lesson plan check: the notes' last section, the debrief report's last block and the week's (the ICT HITL owner's
    // spec, 23 Nov 2026). Shown to the coach, never scored. Step names (Opening, Explain, We Do, You Do, Check) stay English.
    lp_check_title: 'لیسن پلان چیک',
    lp_plan_done: 'پلان:',
    lp_plan_done_line: '{total} میں سے {done} موو ہوئے۔',
    lp_done_as_planned: 'پلان کے مطابق:',
    lp_most_missed: 'سب سے زیادہ رہ گیا:',
    lp_about_time: 'تقریباً {time}',
    lp_comma: '، ',
    lp_moves_label: 'سبق کے موو: پلان میں کیا تھا، اور کیا ہوا',
    lp_mark_partly: 'جزوی طور پر:',
    lp_move_not_assessed: 'جانچا نہیں گیا',
    lp_lines_label: 'آپ کے 5 جملے',
    lp_line_labels: ['قدم کا نام:', 'جو پلان کے مطابق ہوا:', 'خلا:', 'سوال:', 'اگلا قدم:'],
    lp_check_reminder: 'یہ پوچھیں کہ کیا رکاوٹ آئی۔ یہ کبھی نہ پوچھیں کہ "آپ نے پلان کیوں فالو نہیں کیا؟"',
    lp_no_plan_question: 'آج لیسن پلان استعمال نہیں ہوا۔ اس میں کیا مشکل پیش آئی؟',
    lp_not_assessed_mismatch: 'آج یہ چیک نہیں ہوا: جو پلان جوڑا گیا وہ شاید کسی اور سبق کا تھا۔',
    lp_not_assessed_plan_incomplete: 'آج یہ چیک نہیں ہوا: جو پلان دیا گیا اس میں سبق کا صرف ایک حصہ تھا۔',
    lp_not_assessed_recording: 'آج یہ چیک نہیں ہوا: ریکارڈنگ اتنی واضح نہیں تھی کہ پلان سے ملائی جا سکے۔',
    lp_not_assessed_unavailable: 'آج یہ چیک نہیں ہو سکا: اس سبق کا پلان جانچا نہیں جا سکا۔',
    lp_when_time: 'تقریباً {time} پر',
    lp_when_step: '{step} میں',
    lp_fallback_lines: [
      'آئیں آج کے پلان کے {step} والے حصے کو دیکھتے ہیں۔',
      '{ok_step} میں یہ بالکل پلان کے مطابق ہوا: {ok}۔',
      '{when} پلان میں یہ تھا: {miss}۔ {what}',
      'آج {miss} کروانا کیوں مشکل رہا؟',
      'اگلی بار اس حصے میں {miss} کیسے کرنا ہے؟ اپنے الفاظ میں بتائیں۔',
    ],
    lp_part_names: {
      name_step: 'قدم کا نام لیا',
      as_planned: 'جو پلان کے مطابق ہوا',
      gap: 'خلا، ثبوت کے ساتھ',
      ask: 'رکاوٹ کے بارے میں سوال',
      next_step: 'پلان سے جڑا اگلا قدم',
    },
    coach_card_try_label: 'اگلا فوکس',
    // The Feedback Report shows the coach-debrief rubric: marks computed from the judge's booleans
    // (observe-coach-rubric.js), the misses with why they matter, and the one next focus. No Coach Training module after a
    // debrief (queue #186): the coach's one training recommendation is in her Weekly Report.
    coach_card_marks_label: 'اس ڈی بریف میں آپ کے رویے',
    coach_card_respect_line: '✓ احترام برقرار رہا — ہمیشہ کی طرح',
    coach_card_missed_label: 'اس بار کیا رہ گیا',
    // Each miss: what happened in this debrief, then why it matters; the focus says why it was chosen.
    coach_card_what_happened_label: 'کیا ہوا:',
    coach_card_why_label: 'کیوں اہم ہے:',
    coach_card_focus_why_label: 'یہی کیوں:',
    coach_card_you_said_label: 'آپ نے کہا:',
    coach_rubric_names: {
      opened_with_specific_praise: 'مخصوص تعریف',
      anchored_in_real_moment: 'سبق کے لمحے کا حوالہ',
      asked_and_waited: 'سوال کے بعد انتظار',
      one_improvement_only: 'صرف ایک بہتری',
      moves_not_teacher: 'تدریس پر بات',
      elicited_if_then: 'استاد کا اپنا اگلا قدم',
      righting_reflex_held: 'استاد کو بولنے کا موقع',
      rehearsed_the_step: 'زبانی مشق',
    },
    coach_rubric_why: {
      opened_with_specific_praise: 'مخصوص تعریف سے پتا چلتا ہے کہ سبق واقعی دیکھا گیا، اور آگے کی بات سننا آسان ہو جاتا ہے۔',
      anchored_in_real_moment: 'بات کو سبق کے اصل لمحے سے جوڑنے سے واضح رہتا ہے کہ کس لمحے کا ذکر ہے۔',
      asked_and_waited: 'سوال کے بعد خاموشی سے استاد کو خود سوچنے کا وقت ملتا ہے۔',
      one_improvement_only: 'ایک بہتری پر کل ہی عمل ہو سکتا ہے، پوری فہرست پر نہیں۔',
      moves_not_teacher: 'طریقے پر بات ہو تو گفتگو کھلی رہتی ہے، ذات پر بات ہو تو رک جاتی ہے۔',
      elicited_if_then: 'جو قدم استاد اپنے الفاظ میں خود طے کریں، اس پر عمل کا امکان زیادہ ہوتا ہے۔',
      righting_reflex_held: 'استاد جتنا زیادہ بولیں، سبق کے بارے میں اتنی ہی زیادہ سوچ ان کی اپنی ہوتی ہے۔',
      rehearsed_the_step: 'ایک بار زبانی کہہ لینے سے کلاس میں اسے کرنا کہیں آسان ہو جاتا ہے۔',
    },
    // Queue #498: دس رویوں کا روبرک (observe-coach-rubric-v10.js)۔ نام رفعت کی دستاویز کے عارضی نام ہیں اور "کیوں اہم ہے" کی سطریں
    // مسودہ ہیں؛ آخری الفاظ آپریٹر کے ہیں۔ جس رویے کی "آزمائیں" سطر تیار نہیں، اس کی جگہ خالی نشان رہتا ہے۔
    coach_v10_names: {
      teacher_own_reflection: 'استاد کا اپنا جائزہ',
      reviewed_last_step: 'پچھلے قدم کا جائزہ',
      specific_praise: 'مخصوص تعریف',
      anchored_in_real_moment: 'سبق کے لمحے کا حوالہ',
      one_improvement_only: 'صرف ایک بہتری',
      reached_the_cause: 'وجہ تک پہنچنا',
      teacher_own_step: 'استاد کا اپنا اگلا قدم',
      prepared_next_step: 'اگلے قدم کی تیاری',
      question_before_advice: 'پہلے سوال، پھر مشورہ',
      moves_not_teacher: 'تدریس پر بات، ذات پر نہیں',
    },
    coach_v10_groups: { connect: 'بات کا آغاز', strength: 'خوبی', improvement: 'ایک بہتری', next_step: 'اگلا قدم', all_through: 'پوری گفتگو میں' },
    coach_v10_why: {
      teacher_own_reflection: 'جب استاد پہلے خود بتاتے ہیں کہ کلاس کیسی گئی، تو پتا چلتا ہے کہ وہ خود کیا دیکھ رہے ہیں۔',
      reviewed_last_step: 'پچھلی ملاقات کے قدم پر واپس آنے سے استاد کو نظر آتا ہے کہ ملاقاتیں ایک دوسرے سے جڑی ہیں۔',
      specific_praise: 'مخصوص تعریف سے پتا چلتا ہے کہ سبق واقعی دیکھا گیا، اور آگے کی بات سننا آسان ہو جاتا ہے۔',
      anchored_in_real_moment: 'بات کو سبق کے اصل لمحے سے جوڑنے سے واضح رہتا ہے کہ کس لمحے کا ذکر ہے۔',
      one_improvement_only: 'ایک بہتری پر کل ہی عمل ہو سکتا ہے، پوری فہرست پر نہیں۔',
      reached_the_cause: 'جو قدم وجہ کو حل کرے وہ کام کرتا ہے؛ جو صرف علامت کو چھوئے وہ نہیں کرتا۔',
      teacher_own_step: 'جو قدم استاد اپنے الفاظ میں خود طے کریں، اس پر عمل کا امکان زیادہ ہوتا ہے۔',
      prepared_next_step: 'جس قدم کے ساتھ سامان، وقت یا نام جڑا ہو، اسے اگلی ملاقات میں جانچا جا سکتا ہے۔',
      question_before_advice: 'پہلے سوال پوچھنے سے استاد کو سوچنے کا وقت ملتا ہے؛ پہلے مشورہ دینے سے بات بند ہو جاتی ہے۔',
      moves_not_teacher: 'طریقے پر بات ہو تو گفتگو کھلی رہتی ہے، ذات پر بات ہو تو رک جاتی ہے۔',
    },
    coach_v10_try: {
      teacher_own_step: '"اگلی بار آپ کیا مختلف کریں گی؟ اپنے الفاظ میں بتائیں۔"',
    },
    coach_v10_labels: {
      isNew: 'نیا', firstVisit: 'پہلا دورہ', notApplicable: 'لاگو نہیں', notShown: 'ریکارڈنگ میں نہیں',
      notScored: 'نمبر میں شامل نہیں', lessonPlan: 'سبق کے منصوبے کی جانچ', classroomManagement: 'کلاس کا انتظام',
      discussed: 'بات ہوئی', notDiscussed: 'بات نہیں ہوئی', oldVersion: 'آٹھ رویوں والا ورژن',
      yourBehaviours: 'آپ کے دس رویے', newNote: 'نئے رویے دکھائے جاتے ہیں مگر ابھی گنے نہیں جاتے۔',
    },
    coach_card_closing: 'فیصلہ آپ کا ہے — کوچ آپ ہیں۔ 🌱',
    // Coach reports in the app: the ONE WhatsApp message with the link to her debrief report page (button <= 20).
    coach_report_link_body: 'آپ کی ڈی بریف رپورٹ تیار ہے۔ یہ ایپ میں کھلتی ہے، انگریزی یا اردو میں۔',
    coach_report_link_button: 'میری رپورٹ کھولیں',
    // bd-9652yj (queue #166) — for a coach on the coach app nudge: the report-ready message's way back (reply 1 sends
    // today's WhatsApp report card), the line when that card cannot be sent, and the line that opens a visit resumed
    // from the app's "Continue on WhatsApp". The "1" is what she types (the bot also takes ۱).
    coach_report_reply1_line: 'رپورٹ نہیں کھل رہی؟ *1* لکھ کر بھیجیں، میں یہیں بھیج دوں\u00A0گی۔',
    coach_report_here_failed: 'یہ رپورٹ ابھی یہاں نہیں کھل سکی۔ اپنے مشاہدے دیکھنے کے لیے /observe لکھیں۔',
    handoff_resume_intro: 'آئیے آپ کا دورہ یہیں واٹس\u00A0ایپ پر جاری رکھتے\u00A0ہیں۔',
    // Phase 3: the ONE WhatsApp message on Friday with the link to her week (button <= 20).
    coach_week_link_body: 'آپ کی ہفتہ وار کوچنگ رپورٹ تیار ہے: آپ کا ہفتہ، اور اگلے ہفتے کا فوکس۔ یہ صرف آپ کے لیے ہے۔',
    coach_week_link_button: 'میرا ہفتہ کھولیں',
    // The four steps "How to do it next week" for the week's focus, per behaviour. DRAFT (5 Nov) for the ICT HITL
    // owner's review: her design asks for four steps and gives none. The portal marks them as drafts until reviewed
    // (dashboard/services/coach-week.service.js STEPS_REVIEWED). Urdu machine-drafted, gender-neutral; awaits a native check.
    coach_week_steps: {
      opened_with_specific_praise: [
        'ڈی بریف سے پہلے سبق کی ایک ایسی بات چنیں جو واقعی کامیاب رہی۔',
        'اسی سے آغاز کریں، اور بالکل وہی بتائیں جو استاد نے کیا۔',
        'بتائیں کہ اس سے طلبہ کو کیا فائدہ ہوا۔',
        'پہلے منٹ میں "لیکن" نہ کہیں۔',
      ],
      anchored_in_real_moment: [
        'سبق دیکھتے ہوئے ایک لمحہ لکھ لیں: وقت اور جو کہا گیا۔',
        'ڈی بریف میں بات اسی لمحے سے شروع کریں۔',
        'اس لمحے کے طلبہ یا استاد کے اپنے الفاظ استعمال کریں۔',
        'استاد سے پوچھیں کہ اس لمحے انہوں نے کیا محسوس کیا۔',
      ],
      asked_and_waited: [
        'تعریف کے بعد ایک کھلا سوال پوچھیں۔',
        'یوں کہیں: "اس وقت آپ کے ذہن میں کیا چل رہا تھا؟"',
        'دوبارہ بولنے سے پہلے دل میں پانچ تک گنیں۔',
        'اگر استاد خاموش رہیں تو انتظار کرتے رہیں، ان کی جگہ جواب نہ دیں۔',
      ],
      one_improvement_only: [
        'ڈی بریف سے پہلے وہ ایک تبدیلی چنیں جس سے طلبہ کو سب سے زیادہ فائدہ ہو۔',
        'باقی باتیں اگلے دورے کے لیے چھوڑ دیں۔',
        'صرف وہی ایک تبدیلی بتائیں۔',
        'اگر دوسری بات شروع کرنے لگیں تو رک جائیں اور پہلی پر واپس آئیں۔',
      ],
      moves_not_teacher: [
        'سبق میں جو ہوا اس پر بات کریں، استاد کی ذات پر نہیں۔',
        '"جب سوال پوچھا گیا…" کہیں، "آپ ہمیشہ…" نہیں۔',
        'طریقہ بتائیں اور یہ کہ اس کے بعد طلبہ نے کیا کیا۔',
        'استاد کی شخصیت کے بارے میں الفاظ استعمال نہ کریں۔',
      ],
      elicited_if_then: [
        'تبدیلی پر اتفاق ہو جائے تو اگلا قدم خود بتانے سے پہلے رک جائیں۔',
        'یوں کہیں: "اگلی بار آپ کیا مختلف کریں گی؟ اپنے الفاظ میں بتائیں۔"',
        'انتظار کریں اور استاد کو اپنے الفاظ میں کہنے دیں۔',
        'ان کا قدم ایک بار انہی کے الفاظ میں دہرائیں۔',
      ],
      righting_reflex_held: [
        'کوشش کریں کہ استاد آپ سے زیادہ بولیں۔',
        'جب سمجھانے کا دل چاہے تو اس کی جگہ سوال پوچھیں۔',
        'خاموشی کو رہنے دیں، اکثر استاد اسے خود بھر دیتے ہیں۔',
        'اپنی بات مختصر رکھیں: ایک یا دو جملے۔',
      ],
      rehearsed_the_step: [
        'بات ختم کرنے سے پہلے استاد سے کہیں کہ قدم زبانی کہیں۔',
        'یوں کہیں: "ابھی مجھے بالکل کلاس والے انداز میں کہہ کر سنائیں۔"',
        'ان کے جواب کے بعد تین سے پانچ سیکنڈ انتظار کریں۔',
        'شکریہ ادا کریں اور بات وہیں ختم کریں۔',
      ],
    },
    // The ready "Try:" line that ends the next-focus box, per behaviour (the ICT HITL owner's words, verbatim). A behaviour
    // with no line here has none yet: the page shows a marked placeholder, never a line we wrote.
    coach_report_try_lines: {
      elicited_if_then: '"اگلی بار آپ کیا مختلف کریں گی؟ اپنے الفاظ میں بتائیں۔"',
    },
    coach_concern_opener: 'آپ کی ڈی بریف سن لی۔ ایک بات کھل کر کہنی ہے — کیونکہ آپ کا بڑھنا اسی میں ہے۔',
    coach_concern_title: 'کھل کر کہنے کی بات',
    coach_concern_closing: 'یہ صرف میرے اور آپ کے درمیان ہے۔ اگلی ملاقات میں آزمائیں — میں ساتھ ہوں۔',
    pick_teacher_body: 'رپورٹ کس کو بھیجیں؟ اپنی فہرست سے استاد چنیں، یا نیا شامل کریں۔',
    pick_teacher_button: 'استاد چنیں',
    pick_teacher_section: 'آپ کے اساتذہ',
    pick_teacher_new: '➕ نیا استاد',
    pick_teacher_more: 'مزید اساتذہ…',
    pick_teacher_new_desc: 'نام اور فون نمبر لکھیں',
    pick_teacher_manage: '🛠 فہرست سنبھالیں',
    pick_teacher_manage_desc: 'فہرست سے استاد ہٹائیں یا درست کریں',
    teacher_action_intro: '{school}\n\nیہاں استاد شامل کریں، کسی کو ہٹائیں، یا تفصیل درست کریں۔ جو استاد پہلے سے کسی اور اسکول میں ہیں، انہیں شامل کرنے سے وہ یہاں منتقل ہو جاتے ہیں۔',
    manage_body: 'کس استاد کو سنبھالنا ہے؟ ہٹانے سے بھیجی گئی رپورٹیں نہیں مٹتیں — صرف نام فہرست سے ہٹتا ہے۔',
    manage_button: 'چنیں',
    manage_section: 'آپ کی فہرست',
    manage_confirm_body: '{name} ({phone}) — کیا کرنا ہے؟ نام بدلنے کے لیے: اسی نمبر سے دوبارہ شامل کریں۔',
    manage_remove_btn: 'فہرست سے ہٹائیں',
    manage_back_btn: 'واپس',
    manage_removed_ack: '✅ {name} آپ کی فہرست سے ہٹا دیے گئے۔',
    leader_registered_welcome:
      'بطور اسکول لیڈر آپ کی رجسٹریشن ہو گئی۔ 🌱 جب کسی استاد کی کلاس دیکھنے جائیں تو \u2066/observe\u2069 لکھیں — میں سبق کے مشاہدے، تعمیری گفتگو کی تیاری، اور استاد کو رپورٹ بھیجنے میں مدد کروں گی۔',
    send_choice_body: 'آخری قدم: استاد کو اُن کی رپورٹ بھیجنا — سرکاری رپورٹ مع آپ کی گفتگو کے نکات۔ بھیجنے سے پہلے رپورٹ آپ کو دکھائی جائے گی۔ بھیجیں؟',
    btn_send_report: 'رپورٹ بھیجیں',
    btn_send_later: 'بعد میں',
    send_later_ack: 'ٹھیک ہے — یہ رپورٹ \u2066/observe\u2069 کی فہرست میں 📨 کے ساتھ ملے گی۔',
    send_ask_details: 'استاد کا نام اور فون نمبر لکھیں — ایک ہی پیغام میں۔\n\nمثال: *مس ثانیہ، 0301 2345678*',
    send_details_reask: 'سمجھ نہیں آیا۔ نام اور نمبر ایک پیغام میں لکھیں۔ مثال: *مس ثانیہ، 0301 2345678*',
    send_preview_coming: 'ٹھیک ہے — {name} ({phone})۔ رپورٹ تیار کر رہی ہوں؛ بھیجنے سے پہلے آپ کو دکھاؤں گی۔ 1-2 منٹ۔ ⏳',
    send_confirm_body: '📨 وصول کنندہ: \u2068{name}\u2069 (\u2066{phone}\u2069){school_line}\n\nاوپر بالکل وہی رپورٹ ہے جو انہیں ملے گی — سرکاری رپورٹ مع آپ کی ڈی بریف کے نکات۔ کیا یہ درست استاد ہیں؟ بھیجنے کے لیے *ابھی بھیجیں* دبائیں، یا کوئی دوسرا استاد چننے کے لیے *کسی اور کو بھیجیں*۔',
    send_confirm_school: '\n🏫 اسکول: \u2068{school}\u2069',
    btn_send_now: 'ابھی بھیجیں',
    btn_send_cancel: 'منسوخ',
    btn_send_other: 'کسی اور کو بھیجیں',
    send_delivering: '📨 رپورٹ بھیجی جا رہی ہے — پہنچتے ہی بتاؤں گی۔',
    send_cancel_ack: 'ٹھیک ہے، نہیں بھیجی۔ تفصیلات محفوظ ہیں — جب چاہیں \u2066/observe\u2069 سے دوبارہ۔',
    send_already_sent: 'یہ رپورٹ پہلے ہی بھیجی جا چکی ہے۔ ✅',
    send_waiting_tap_info: '📨 رپورٹ تیار ہے — {name} کو دعوت ({date}) بھیجی جا چکی ہے۔ ابھی دعوت پر ٹیپ نہیں ہوا؛ میں یاد دہانی بھیجتی رہتی ہوں، اور ٹیپ ہوتے ہی رپورٹ خود بخود پہنچ جائے گی۔',
    send_done_fo: '✅ رپورٹ استاد کو پہنچ گئی۔',
    // bd-o15qnr.39.2 (MACHINE-DRAFTED, NATIVE-CHECK): the caption on the observer's own copy of the report she sent
    // from the app. Urdu words first, so a Latin-script name does not turn the line left-to-right.
    report_copy_observer: 'رپورٹ کی کاپی جو {name} کو بھیجی گئی',
    // bd-2411: delivery failed on the worker — surface it to the coach, never silent.
    send_failed_fo: '⚠️ معذرت — رپورٹ ابھی استاد کو نہیں بھیجی جا سکی۔ \u2066/observe\u2069 لکھیں، وہ مشاہدہ منتخب کریں، اور دوبارہ بھیجنے کی کوشش کریں (📨)۔',
    // bd-trksw9: the report's written feedback could not be generated — nothing was sent; one tap rebuilds it.
    send_preview_failed_fo: '⚠️ معذرت — {name} کی رپورٹ ایک تکنیکی خرابی کی وجہ سے تیار نہیں ہو سکی۔ دوبارہ کوشش کے لیے نیچے بٹن دبائیں۔',
    // A plain-text step when WhatsApp refuses the buttons twice (observe-send: never a silent preview).
    send_preview_failed_text: '⚠️ معذرت — {name} کی رپورٹ ایک تکنیکی خرابی کی وجہ سے تیار نہیں ہو سکی۔ دوبارہ کوشش کے لیے \u2066/observe\u2069 لکھیں اور فہرست سے یہ مشاہدہ (📨) منتخب کریں۔',
    send_confirm_unavailable: '⚠️ اوپر والی رپورٹ تیار ہے، مگر بھیجنے کے بٹن نہیں آ سکے۔ رپورٹ بھیجنے کے لیے \u2066/observe\u2069 لکھیں اور فہرست سے یہ مشاہدہ (📨) منتخب کریں۔',
    btn_regenerate_report: 'رپورٹ دوبارہ بنائیں',
    send_template_queued_fo: '📨 استاد نے حال میں مجھے پیغام نہیں بھیجا، اس لیے انہیں دعوت بھیجی ہے — ایک ٹیپ پر رپورٹ مل جائے گی۔ میں بتاؤں گی۔',
    send_operator_review_fo: '📨 رپورٹ جائزے کے لیے بھیج دی گئی ہے — منظوری پر استاد کو پہنچے گی۔',
    // bd-r2uzg1.23.12 (DRAFT for native review): it names whose visit the report is from ({fo}: آپ کے کوچ / پرنسپل …).
    report_caption_teacher: '🌱 آپ کے سبق پر مبارک ہو! یہ رہی {fo} کے دورے کی رپورٹ۔',
    // bd-pni007 (DRAFT for native review): an FDE visit's report, scored by the coach on FDE's own tool.
    report_caption_teacher_obs612: '🌱 آپ کے سبق کی رپورٹ: {fo} کے وزٹ سے، ایف ڈی ای کے مشاہداتی ٹول پر۔',
    // bd-31ziu8 (DRAFT for native review): a FICO 6-12 visit's report; it keeps its debrief (HITL).
    report_caption_teacher_ficos: '🌱 آپ کے سبق کی رپورٹ: {fo} کے وزٹ سے، \u2066FICO 6-12\u2069 پر، آپ کی گفتگو کے نوٹس کے ساتھ۔',
    companion_from_label: 'جانب سے',
    companion_commitment_label: 'آپ کا عزم',
    companion_closing: 'ہمیں آپ کے کام پر فخر ہے۔ ہم ساتھ ہیں۔ 💛',
  },
  en: {
    // ── Section B: the AI's own caveat contradicted its own verdicts ─────
    // The grader wrote that the recording ended before the lesson did and then
    // counted the later moves as misses anyway. The coach was in the room, so she
    // is the instrument here: her per-move ratings re-run the same scorer. Says
    // what happened and what to do, and asks nothing of the AI. Impersonal, so no
    // gendered verb stem in either language.
    fid_truncation_recheck:
      'Note: the recording appears to end before the lesson did, so the later moves '
      + 'could not be checked properly. Please re-check any rating below that you disagree with.',
    // ── Section B: whether the plan makes each move mandatory or optional (bd-r2uzg1.21.1, ICT sheet HITL 192) ──
    // One line under each move, from the scorer's bucket: must_happen and a group step (adaptive_set) count toward
    // the score; an optional_extension move (homework, "if time permits") never does, whatever its rating.
    fid_move_mandatory: 'Mandatory move',
    fid_move_group: 'Mandatory move for its group',
    fid_move_optional: 'Optional move, not counted',
    no_account: "Sorry, I couldn't find your account. Please send me any message first, then try /observe again.",
    capture_failed: "Sorry — something went wrong on my side while saving that observation. Your recording isn't lost. Please type /observe and send it again; if it keeps happening, tell the team.",
    // bd-erpvf (HITL row 185) — the coach re-sent bytes we already analysed.
    // Requirement wording, verbatim. No prior report is resent (unlike DC's
    // duplicateRecording): the coach is asked for a new recording instead.
    capture_duplicate_recording: 'This classroom recording has already been analyzed. Please submit a new recording.',
    // Was "school leaders (field officers) for now" — "field officer"
    // is the Tanzania role title. Same roles, same order, as the Urdu.
    role_denied:
      '/observe is for school leaders, supervisors, coaches and principals. 💛 If you should have this role, contact your team.\n\n' +
      "If you're a teacher, I'm here for you — type \"menu\" to see what I can do.",
    onboard_why:
      'Welcome to coaching, my friend. 🌱\n\n' +
      "Before we begin, one thing from the heart: your job is not inspection — it's nurture. " +
      'The teacher you visit is not someone to be supervised, but someone to help grow. ' +
      'You are their confidant: someone they trust, who listens, who shows them what they did well — and then helps them see ONE small next step.\n\n' +
      'Why does this matter? When a teacher trusts you, they open up. When they open up, they learn. ' +
      "When they learn, their teaching changes — and that is when their students' results begin to rise. " +
      'Their trust in you is the only bridge to change in their classroom.\n\n' +
      'So when you walk in tomorrow, walk in as a coach — never an inspector. We are in this together. 💛',
    onboard_functional:
      'Welcome to /observe! Here is how it works:\n\n' +
      '1️⃣ Go to the classroom and record the lesson (audio)\n' +
      '2️⃣ I will send you a pre-filled FICO form — review and edit it\n' +
      '3️⃣ Later: a guided debrief with the teacher, and a summary for them',
    capture_prompt:
      '🎙 Ready! In the classroom, press record on WhatsApp and record the lesson (or part of it — 10 to 40 minutes).\n\n' +
      "When you're done, send me the recording here. I'll listen and send you a FICO form pre-filled for every indicator — you review and change anything you disagree with.",
    audio_received:
      "🎧 Got the recording — thank you! I'm listening now and filling in the FICO form. It will arrive here in 2–5 minutes.",
    flow_header: 'FICO — draft',
    flow_body: "I've pre-filled the FICO form from your recording — every indicator has a rating, evidence, and an improvement note. Open it, review, change anything you disagree with, then submit.",
    flow_button: 'Open the form',
    flow_fallback: 'Analysis complete ✅ — but the editable form is not yet enabled on this deployment. Please contact the NIETE team.',
    submitted_ack: '✅ Thank you! Your FICO observation is saved, with your edits.',
    // ── bd-21: debrief entry points ──────────────────────────────────
    debrief_choice_body:
      'Next step: the debrief — a growth conversation with the teacher. 🌱\n\n' +
      "I'll prepare a short conversation guide for you — genuine praise, one reflective question, and ONE thing to improve. Are you ready to talk with the teacher now, or later?",
    btn_debrief_now: 'Debrief now',
    btn_debrief_later: 'Later',
    debrief_later_ack:
      "No rush at all. 💛 When you're ready to talk with the teacher, type /observe and pick that observation from the list.",
    list_body:
      'You have debriefs waiting. Pick an observation to start its debrief, or start a new observation.',
    list_button: 'Choose',
    list_section_title: 'Pending debriefs',
    list_new_observation: '🎙 New observation',
    list_new_observation_desc: 'Start a new classroom observation',
    list_row_default_desc: 'Tap to start the debrief',
    // bd-2668 — who was observed (asked only when the capture was unbound)
    // bd-2675 — the tap event, the single nudge, and the honest stop
    send_tapped_fo: '✅ {name} has opened the report.',
    send_nudged_fo: '🔔 {name} has not opened the report yet — I have sent one reminder.',
    send_gave_up_fo: '{name} has not opened the report. I will not send more reminders — have a word, then send it again from /observe.',
    // The report was never SENT — distinct from the line above, where it was
    // sent and she has not opened it. Different state, different next step.
    send_undelivered_reminder_fo:
      "📨 {name}'s report is ready but has not been sent yet. Open /observe, pick that observation, and tap Send — it is one tap.",
    send_undelivered_gave_up_fo:
      "{name}'s report still has not been sent, so I will stop reminding you about it. You can still send it any time from /observe.",
    // bd-88krt — Flow terminal-screen text (per-language, never hardcoded)
    search_no_match: 'No matches — try again',
    school_already_mine: 'Already in your list',
    school_added_heading: 'School added',
    school_removed_heading: 'School removed',
    flow_scheduled_heading: 'Observation scheduled',
    flow_scheduled_body: 'Tap /observe anytime to see your schedule.',
    obs_cancelled_heading: 'Observation cancelled',
    obs_cancelled_body: 'Removed from your list — the recording stays saved.',
    flow_cancelled_heading: 'Visit cancelled',
    flow_cancelled_body: 'Nothing to record. Tap /observe to see your schedule.',
    flow_rescheduled_heading: 'Visit moved',
    flow_rescheduled_body: 'Tap /observe to see your updated schedule.',
    flow_action_failed_heading: 'That did not go through',
    flow_action_failed_body: 'Tap /observe to try again.',
    who_body: 'Which teacher did you observe? This keeps the report with the right teacher.',
    who_button: 'Pick teacher',
    who_section: 'Your teachers',
    who_other: 'Someone else',
    who_other_desc: 'Not in this list',
    who_ack: 'Thanks — noted {name}.',
    who_other_ack: 'No problem. You can type the name when you send the report.',
    who_stale: 'That list has expired. You can type the name when you send the report.',
    who_type_name: "Type the teacher's name, as it's written in English, and I'll find them in your schools.",
    who_name_matches_body: 'More than one teacher in your schools matches "{name}". Pick the one you observed, or tap "Someone else" to type more of the name.',
    who_name_none_retry: 'I couldn\'t find "{name}" among the teachers in your schools. Check the spelling and type the name again, in English letters.',
    who_name_none_final: 'Still no teacher called "{name}" in your schools. No problem: you can type the name when you send the report.',
    list_send_desc_prefix: 'Send report to',
    list_send_default_desc: 'Send the report to the teacher',
    // ── bd-22: guided debrief ────────────────────────────────────────
    debrief_record_instruction:
      "When you're with the teacher: open WhatsApp's voice recorder 🎙 and record your whole conversation — the guide stays right above while you record.\n\n" +
      "The recording is for YOU alone: I'll listen and give you feedback to grow as a coach. The teacher never sees it.",
    debrief_not_yours: "Sorry — that observation isn't yours, so I can't open its debrief.",
    debrief_already_done: '✅ That debrief is already done. Type /observe to start a new observation.',
    debrief_load_error: "Sorry, I couldn't load that observation right now. Please try again in a few minutes.",
    // ── bd-28: debrief recording + coach-the-coach ───────────────────
    debrief_audio_received:
      "🎧 Got your debrief recording — thank you for trusting me with it! I'm listening now; feedback to help you grow as a coach arrives in a few minutes. This stays between us. 💛",
    debrief_too_short:
      "Sorry — I couldn't hear enough of the conversation in that recording. If the debrief is still going, record a longer stretch and send it over — the guide is still right above.",
    // bd-zq0ea (HITL row 185) — the coach sent debrief audio we already
    // coached them on. Requirement wording, verbatim.
    debrief_duplicate_recording: 'This debrief recording has already been analyzed.',
    debrief_feedback_failed:
      "I received your recording but couldn't analyze it just now. Type /observe, pick that observation from the list, and record again — I'll listen fresh.",
    // bd-2kxxa.3 — transcription failed (provider outage etc.). Honest, and told
    // ONCE: the worker sweep retries by itself, so she must NOT re-record.
    debrief_processing_failed:
      "I couldn't process this debrief recording yet. I'll keep retrying automatically — you don't need to re-record. If nothing arrives within an hour, open /observe and pick that debrief again.",
    // The OTHER failure state. Say what is true: the recording is gone, and the
    // only way forward is a new one.
    debrief_media_gone:
      "This debrief recording is no longer available — WhatsApp keeps a recording for only a few weeks, and this one is past that. Please record the debrief again and send it to me.",
    // bd-jrxo3 — the accepted cost is stated plainly: she sends it again.
    redirect_pick_teacher:
      "Let's start from the school so this reaches the right teacher. Pick the school, then the teacher — then send me the recording again.",
    // bd-tju8f — explicit binding + three-stage worklist + cancel
    bind_prompt_body: "Got your recording. Whose observation is this? Pick below — your scheduled teachers are at the top.",
    bind_button: '📋 Pick the teacher',
    bind_section_title: 'Whose recording is this?',
    bind_row_visit_fallback: 'Scheduled observation',
    bind_row_other: 'Another teacher',
    bind_row_other_desc: 'Pick the school and teacher yourself',
    bind_row_debrief: '🎙 This is a debrief',
    bind_row_debrief_desc: 'Attach it to a waiting observation',
    bind_row_self_dc: 'My own lesson',
    bind_row_self_dc_desc: 'Get feedback on my own teaching',
    flow_terminal_refused: 'This observation was cancelled, so the form can no longer be submitted.',
    // bd-ra8xu.38 — FICO17 v6 /observe review: why a screen will not go on (observe-fico17-v6.js).
    v6_choose_level: 'Choose a level.',
    v6_write_why: 'Write why you chose this level (at least 20 characters).',
    v6_check_numbers: 'Check the two numbers.',
    v6_change_why: 'You changed the level from the recording. Write why (at least 20 characters).',
    v6_fix_heading: 'Please fix these before you go on:',
    // FICO17 v6 coach form, one indicator per screen (13 Nov): observe-fico17-v6.js screenData.
    v6f_section: 'Section {l}',
    v6f_progress: 'Section {l} · {i} of {n}',
    v6f_intro_count: '{n} indicators, one per screen.',
    v6f_intro_rumi: 'The NIETE Teaching Assistant set the level for {k} of them from the recording: check each one.',
    v6f_intro_room: 'You set the {m} marked (room) from what you saw in the class, with a reason.',
    v6f_room_tag: '(room)',
    v6f_start: 'Start Section {l}',
    // bd-ra8xu.60 — Observation Notes: the offer while Rumi listens, the notes Flow, and the review intros.
    v6f_notes_heading: '📝 Your Observation Notes',
    notes_invite: "📝 While you wait: what did you see in the room that a recording can't hear? The board, group work, who stayed quiet. Add it as Observation Notes before you open the form.",
    notes_button: 'Add notes',
    notes_saved: "📝 Saved {n} with this observation. You'll see them at the top of each section of the form.",
    notes_saved_late: '📝 Saved {n} with this observation.',
    notes_count_one: '{n} note',
    notes_count_many: '{n} notes',
    notes_digits: '0123456789',
    notes_clock: '{t}',
    notes_not_saved: "Sorry, your notes didn't save. Please try again.",
    nf_heading: 'What did you see in the room?',
    nf_help: "Write what the recording can't hear. They are read beside the recording.",
    nf_label: 'Your notes',
    nf_helper: 'Any language, one note per line. Write before you open the form.',
    nf_save: 'Save notes',
    v6f_rumi_chose: 'The NIETE Teaching Assistant chose {level} from the recording. Change it if you saw something different.',
    v6f_rumi_none: 'The NIETE Teaching Assistant could not set a level from the recording. Choose the level you saw.',
    v6f_level: 'Level',
    v6f_level_room: 'Level · you choose',
    v6f_evidence: 'Evidence',
    v6f_evidence_help: 'What was heard in the recording; edit if needed',
    v6f_improve: 'To improve',
    v6f_improve_help: 'What the teacher could do next time',
    v6f_change: 'Why you changed',
    v6f_change_help: 'Only if you changed the level from the recording (20+ characters).',
    v6f_why: 'Why this level',
    v6f_why_help: 'At least 20 characters: what you saw in the room.',
    // Per-indicator N/A (19 Nov): the room indicators that offer N/A (C3 C5 D4). The published Flow marks the box required.
    v6f_why_help_na: 'For a level, 20+ characters on what you saw. For N/A, a word or two.',
    v6f_from_recording: 'From the recording',
    v6f_coach_adds: 'Coach adds:',
    v6f_next: 'Next',
    v6f_submit: 'Submit observation',
    v6f_rec_nothing: 'The recording showed nothing for this.',
    // Queue #184: a starred indicator in starred mode (fico_v6_starred): never sent to the Digital Coach.
    v6f_rec_starred: '★ Starred: yours alone. The NIETE Teaching Assistant does not listen for this one; set the level from what you saw.',
    v6f_rec_ie: "The recording couldn't show this. Set the level from what you saw.",
    v6f_rec_na: 'The recording did not find this in the lesson.',
    v6f_d2_turns: 'The recording has {a} student turns in the first half and {b} in the second. It cannot tell how many different children spoke.',
    bind_row_not_obs: 'Not an observation',
    bind_row_not_obs_desc: 'Continue as a normal message',
    bind_ack: '✅ Attached to {name}\'s observation — analysis has started.',
    bind_expired: "That recording is no longer held. Please send it again.",
    bind_not_obs_ack: 'Okay — carry on as normal.',
    bind_dupe_ack: "I already have this recording ({name}) — it's in progress, no need to send it again.",
    bind_dupe_fallback_name: 'the same observation',
    bind_park_full: 'Answer the question above first — then send the next recording, so nothing gets lost.',
    capture_next_hint: "Record your next class whenever you like — when it arrives I'll ask which teacher it's for.",
    section_stage_a: '1️⃣ Complete the form',
    section_stage_b: '2️⃣ Do the debrief',
    section_stage_c: '3️⃣ Send the report',
    list_section_new: 'New',
    resume_desc_gate: 'Photo or lesson plan pending — tap to finish',
    resume_desc_form: 'Form still to fill — tap to open',
    resume_desc_retry: '⚠ It stopped — tap to run it again',
    resume_desc_wait: "Analysis in progress — the form is coming soon",
    resume_desc_observe2: 'Next step of your visit is waiting — tap to open it',
    resume_desc_observe2_form: 'Recorded lesson — tap to fill the form',
    resume_desc_obs612_form: 'FDE form to fill — tap to open it',
    resume_retry_ack: "🔄 Restarted — I'll send the form as soon as it's ready.",
    resume_retry_exhausted: "I've run this one as many times as I can and it won't go through. Your recording is saved. If you still have the audio, send it again and I'll start a fresh observation.",
    watchdog_stalled_coach: "⚠️ The observation you recorded stopped partway and I couldn't restart it. Nothing is lost — your recording is saved. Send the audio again when you can and I'll start a fresh one.",
    resume_wait_ack: "Still working on this one — the form will arrive soon.",
    btn_cancel_obs: 'Cancel observation',
    btn_cancel_yes: 'Yes, cancel it',
    btn_back: 'Back',
    btn_open_form: 'Open the form',
    btn_retry_now: 'Run it again',
    btn_ok_wait: 'Okay',
    cancel_confirm_body: 'Cancel this observation? It will leave your list — the recording stays safe.',
    cancel_ack: '✅ Observation cancelled.',
    cancel_too_late: "The report has already reached the teacher, so this observation can no longer be cancelled.",
    long_audio_no_state:
      "🎧 I received a long recording — but there's no observation waiting for you right now. If this was a lesson or debrief recording, type /observe first (and pick the right observation), then send it again.",
    coach_card_title: 'Today’s debrief',
    coach_card_eyebrow: 'Coaching Feedback',
    coach_card_value_eyebrow: 'The value you lived today',
    coach_card_subtitle: 'From your conversation with the teacher — between you and me only.',
    // bd-y7jr8 — the 3+1 headings, matching the debrief guide the coach reads
    coach_card_wins_label: 'What you did well',
    coach_card_action_label: 'Action plan',
    coach_card_reflect_label: 'Ask yourself before next time',
    guide_reflect_label: 'Ask this last',
    // The debrief notes, in the order of the coach-debrief rubric (went well · work on first · a moment · six lines)
    guide_went_well_label: 'Start with what went well',
    guide_work_on_label: 'Work on first',
    guide_seen_label: 'What you saw:',
    guide_next_label: 'The next step (for you to know, not to say):',
    guide_moment_label: 'A moment to bring up',
    guide_moment_wrong_label: 'a wrong answer',
    guide_moment_partly_label: 'a partly right answer',
    guide_conversation_label: 'For your own conversation',
    guide_cue_wait: '(wait in silence)',
    guide_cue_name_it: '(let the teacher name it)',
    guide_cue_rehearse: '(wait 3–5 seconds)',
    // The lesson plan check: the notes' last section, the debrief report's last block and the week's (the ICT HITL owner's
    // spec, 23 Nov 2026). Shown to the coach, never scored. Step names (Opening, Explain, We Do, You Do, Check) stay English.
    lp_check_title: 'Lesson plan check',
    lp_plan_done: 'Plan done:',
    lp_plan_done_line: '{done} of {total} moves.',
    lp_done_as_planned: 'Done as planned:',
    lp_most_missed: 'Most missed:',
    lp_about_time: 'about {time}',
    lp_comma: ', ',
    lp_moves_label: 'Lesson moves: what the plan had, and what happened',
    lp_mark_partly: 'Partly:',
    lp_move_not_assessed: 'not assessed',
    lp_lines_label: 'Your 5 lines',
    lp_line_labels: ['Name the step:', 'What went as planned:', 'The gap:', 'Ask:', 'Next step:'],
    lp_check_reminder: 'Ask what got in the way. Never ask "why didn\'t you follow the plan?"',
    lp_no_plan_question: "Today the lesson plan wasn't used. What made that hard?",
    lp_not_assessed_mismatch: 'Not assessed today: the plan linked seems to be for a different lesson.',
    lp_not_assessed_plan_incomplete: 'Not assessed today: the plan shared covers only part of the lesson.',
    lp_not_assessed_recording: 'Not assessed today: the recording was too unclear to check against the plan.',
    lp_not_assessed_unavailable: 'Not assessed today: the plan could not be checked for this lesson.',
    lp_when_time: 'At about {time},',
    lp_when_step: 'In {step},',
    lp_fallback_lines: [
      "Let's look at the {step} step of today's plan.",
      'In {ok_step}, this went just as the plan says: {ok}.',
      '{when} the plan has this: {miss}. {what}',
      'What made {miss} hard to do today?',
      'Next time, how will you do {miss} in that step? Say it in your own words.',
    ],
    lp_part_names: {
      name_step: 'Name the step',
      as_planned: 'What went as planned',
      gap: 'The gap, with evidence',
      ask: 'Ask what got in the way',
      next_step: 'A next step tied to the plan',
    },
    pick_teacher_body:
      'Who should receive the report? Pick a teacher from your list, or add a new one.',
    pick_teacher_button: 'Pick a teacher',
    pick_teacher_section: 'Your teachers',
    pick_teacher_new: '➕ New teacher',
    pick_teacher_more: 'More teachers…',
    pick_teacher_new_desc: 'Type the name and phone number',
    leader_registered_welcome:
      "You are registered as a school leader. 🌱 When you are ready to visit a teacher's classroom, type /observe — I will help you observe the lesson, prepare the coaching conversation, and send the teacher their report.",
    pick_teacher_manage: '🛠 Manage teachers',
    pick_teacher_manage_desc: 'Remove or fix a teacher on your list',
    teacher_action_intro: "{school}\n\nAdd a teacher, remove one, or edit someone's details. Adding a teacher who is already at another school moves them here.",
    manage_body: 'Pick a teacher to manage. Removing never deletes sent reports — it only takes the name off your list.',
    manage_button: 'Pick',
    manage_section: 'Your list',
    manage_confirm_body: '{name} ({phone}) — what would you like to do? To rename: just add them again with the same number.',
    manage_remove_btn: 'Remove from list',
    manage_back_btn: 'Back',
    manage_removed_ack: '✅ {name} removed from your list.',
    coach_card_try_label: 'Next focus',
    // The Feedback Report shows the coach-debrief rubric: marks computed from the judge's booleans
    // (observe-coach-rubric.js), the misses with why they matter, and the one next focus. No Coach Training module after a
    // debrief (queue #186): the coach's one training recommendation is in her Weekly Report.
    coach_card_marks_label: 'Your behaviours in this debrief',
    coach_card_respect_line: '✓ Respect held — as always',
    coach_card_missed_label: 'What was missed this time',
    // Each miss: what happened in this debrief, then why it matters; the focus says why it was chosen.
    coach_card_what_happened_label: 'What happened:',
    coach_card_why_label: 'Why it matters:',
    coach_card_focus_why_label: 'Why this one:',
    coach_card_you_said_label: 'You said:',
    coach_rubric_names: {
      opened_with_specific_praise: 'Specific praise',
      anchored_in_real_moment: 'Real moment',
      asked_and_waited: 'Asked & waited',
      one_improvement_only: 'One improvement',
      moves_not_teacher: 'Moves, not person',
      elicited_if_then: 'Teacher’s own step',
      righting_reflex_held: 'Talked less',
      rehearsed_the_step: 'Rehearsed aloud',
    },
    coach_rubric_why: {
      opened_with_specific_praise: 'Specific praise shows the teacher you really saw the lesson, so what comes next is easier to hear.',
      anchored_in_real_moment: 'Tying it to a real moment lets the teacher see exactly what you mean.',
      asked_and_waited: 'Waiting after a question gives the teacher time to think it through.',
      one_improvement_only: 'One improvement can be tried tomorrow; a list cannot.',
      moves_not_teacher: 'Talking about the moves keeps the conversation open; talking about the person shuts it down.',
      elicited_if_then: 'A step the teacher names in their own words is the one they are more likely to try.',
      righting_reflex_held: 'When the teacher talks more, they do more of the thinking about their own lesson.',
      rehearsed_the_step: 'Saying it once out loud makes it far easier to do in class.',
    },
    // Queue #498: the ten-behaviour rubric (observe-coach-rubric-v10.js). Names are the mockup's placeholders from Rifat's doc and
    // the why-lines are drafts: the final wording is the operator's. A behaviour with no ready "Try:" line has none yet (the page
    // marks the gap, never a line we wrote); the one line here is the ICT HITL owner's own (5 Nov), reused for the same behaviour.
    coach_v10_names: {
      teacher_own_reflection: 'Teacher’s reflection',
      reviewed_last_step: 'Last step review',
      specific_praise: 'Specific praise',
      anchored_in_real_moment: 'Real moment',
      one_improvement_only: 'One improvement',
      reached_the_cause: 'Reaching the cause',
      teacher_own_step: 'Teacher’s own step',
      prepared_next_step: 'Preparing next step',
      question_before_advice: 'Question first',
      moves_not_teacher: 'Moves, not person',
    },
    coach_v10_groups: { connect: 'Connect', strength: 'Strength', improvement: 'One improvement', next_step: 'Next step', all_through: 'All through' },
    coach_v10_why: {
      teacher_own_reflection: 'Hearing the teacher’s own view of the class first shows you what they already see.',
      reviewed_last_step: 'Going back to last visit’s step shows the teacher that the visits are connected.',
      specific_praise: 'Specific praise shows the teacher you really saw the lesson, so what comes next is easier to hear.',
      anchored_in_real_moment: 'Tying it to a real moment lets the teacher see exactly what you mean.',
      one_improvement_only: 'One improvement can be tried tomorrow; a list cannot.',
      reached_the_cause: 'A step that fixes the cause works; a step that only touches the symptom does not.',
      teacher_own_step: 'A step the teacher names in their own words is the one they are more likely to try.',
      prepared_next_step: 'A step with a material, a time or a name attached is one you can check at the next visit.',
      question_before_advice: 'A question first gives the teacher time to think; advice first closes the conversation.',
      moves_not_teacher: 'Talking about the moves keeps the conversation open; talking about the person shuts it down.',
    },
    coach_v10_try: {
      teacher_own_step: '“Next time, what will you do differently? Tell me in your own words.”',
    },
    coach_v10_labels: {
      isNew: 'New', firstVisit: 'First visit', notApplicable: 'Not applicable', notShown: 'Not shown',
      notScored: 'Not scored', lessonPlan: 'Lesson plan check', classroomManagement: 'Classroom management',
      discussed: 'Discussed', notDiscussed: 'Not discussed', oldVersion: '8-behaviour version',
      yourBehaviours: 'Your 10 behaviours', newNote: 'New behaviours show but do not count yet.',
    },
    coach_card_closing: 'The choice is yours — you are the coach. 🌱',
    // Coach reports in the app: the ONE WhatsApp message with the link to her debrief report page (button <= 20).
    coach_report_link_body: 'Your debrief report is ready. It opens in the app, in English or Urdu.',
    coach_report_link_button: 'Open my report',
    // bd-9652yj (queue #166) — see the Urdu block.
    coach_report_reply1_line: "Report not opening? Reply *1* and I'll send it here.",
    coach_report_here_failed: 'I could not open that report here just now. Type /observe to see your observations.',
    handoff_resume_intro: "Let's carry on with your visit here on WhatsApp.",
    // Phase 3: the ONE WhatsApp message on Friday with the link to her week (button <= 20).
    coach_week_link_body: 'Your weekly coaching report is ready: your week, and your focus for next week. It is just for you.',
    coach_week_link_button: 'Open my week',
    // The four steps "How to do it next week" for the week's focus, per behaviour. DRAFT (5 Nov) for the ICT HITL
    // owner's review: her design asks for four steps and gives none. The portal marks them as drafts until reviewed
    // (dashboard/services/coach-week.service.js STEPS_REVIEWED). Urdu machine-drafted, gender-neutral; awaits a native check.
    coach_week_steps: {
      opened_with_specific_praise: [
        'Before the debrief, pick one thing that really worked in the lesson.',
        'Open with it, and name exactly what the teacher did.',
        'Say why it worked for the students.',
        'Keep "but" out of the first minute.',
      ],
      anchored_in_real_moment: [
        'Write down one moment from the lesson while you watch: the time and what was said.',
        'In the debrief, start the point with that moment.',
        'Use the students\' or the teacher\'s own words from it.',
        'Ask the teacher what they noticed in that moment.',
      ],
      asked_and_waited: [
        'After your praise, ask one open question.',
        'Try: "What was going through your mind at that point?"',
        'Count to five in your head before you speak again.',
        'If the teacher stays quiet, keep waiting. Don\'t answer for them.',
      ],
      one_improvement_only: [
        'Before the debrief, choose the one change that would help the students most.',
        'Leave the rest for another visit.',
        'Name that one change, and only that one.',
        'If you notice yourself adding a second, stop and come back to the first.',
      ],
      moves_not_teacher: [
        'Talk about what happened in the lesson, not about the teacher.',
        'Say "When the question was asked…", not "You always…".',
        'Describe the move and what the students did next.',
        'Leave out words about the teacher as a person.',
      ],
      elicited_if_then: [
        'Once you agree on the change, stop before you name the next step.',
        'Try: "Next time, what will you do differently? Tell me in your own words."',
        'Wait, and let the teacher put it in their own words.',
        'Say their step back once, in their words.',
      ],
      righting_reflex_held: [
        'Aim for the teacher to talk more than you.',
        'When you want to explain, ask a question instead.',
        'Let a pause sit; the teacher will often fill it.',
        'Keep your own turns short: one or two sentences.',
      ],
      rehearsed_the_step: [
        'Before you finish, ask the teacher to say the step out loud.',
        'Try: "Say it to me now, exactly as you\'ll say it in class."',
        'Wait three to five seconds after they answer.',
        'Thank them, and leave it there.',
      ],
    },
    // The ready "Try:" line that ends the next-focus box, per behaviour (the ICT HITL owner's words, verbatim, 5 Nov). A
    // behaviour with no line here has none yet: the page shows a marked placeholder, never a line we wrote.
    coach_report_try_lines: {
      elicited_if_then: '“Next time, what will you do differently? Tell me in your own words.”',
    },
    // bd-30 — the harm gate: the officer disparaged the teacher. Honest, not congratulatory.
    coach_concern_opener:
      "I listened to your conversation. There's one thing I have to be honest with you about — because I'm on your side, and because this teacher depends on you. 💛",
    coach_concern_title: 'Something worth naming',
    coach_concern_closing:
      "I'm not writing this to judge you. Every coach gets this wrong sometimes, and the best ones are the ones who can hear it and change. We start again tomorrow. 🌱",
    // ── bd-24/25/32: combined report to the teacher ──────────────────
    send_choice_body:
      "Last step: sending the teacher their report — the official FICO report plus notes from your conversation. You'll see it first before anything is sent. Shall we?",
    btn_send_report: 'Send report',
    btn_send_later: 'Later',
    send_later_ack:
      "No problem. 💛 When you're ready, type /observe and pick that observation — you'll see the send-report option (📨).",
    send_ask_details:
      'Tell me the teacher\'s name and phone number — one message.\n\nExample: *Ms. Sania, 0301 2345678*',
    // Was "a Tanzanian phone number" with a Tanzanian example — ported
    // from the TZ bot. "Mobile", no country, as the Urdu re-ask (a landline fails).
    send_details_reask:
      "Sorry, I didn't catch that. Please send the name AND a mobile number together.\n\nExample: *Ms. Sania, 0301 2345678*",
    send_preview_coming:
      "Got it — {name} ({phone}). I'm preparing the report now; you'll see it FIRST before anything is sent. 1–2 minutes. ⏳",
    send_confirm_body:
      '📨 To: \u2068{name}\u2069 (\u2066{phone}\u2069){school_line}\n\nAbove is the exact report they will receive — the official FICO report plus your debrief notes. Is this the right teacher? Tap *Send now* to send it, or *Someone else* to pick a different teacher.',
    send_confirm_school: '\n🏫 School: \u2068{school}\u2069',
    btn_send_now: 'Send now',
    btn_send_cancel: 'Cancel',
    btn_send_other: 'Someone else',
    send_delivering: '📨 Sending the report to the teacher now. I\'ll confirm once it lands.',
    send_cancel_ack: "Okay — nothing was sent. If you change your mind, type /observe and pick that observation.",
    send_already_sent: '✅ That observation\'s report has already been sent to the teacher.',
    send_waiting_tap_info: '📨 The report is ready — the invitation went to {name} ({date}). No tap yet; I keep reminding, and the report is delivered automatically the moment the invitation is tapped.',
    send_done_fo: '✅ The report reached the teacher. Beautiful coaching work! 🌱',
    // bd-o15qnr.39.2 (queue #204): the caption on the observer's own copy of the report she sent from the app.
    report_copy_observer: 'Copy of the report sent to {name}',
    // bd-2411: delivery failed on the worker — surface it to the coach, never silent.
    send_failed_fo: "⚠️ Sorry — the report couldn't be sent to the teacher just now. Type /observe, pick that observation, and try sending again (📨).",
    // bd-trksw9: the report's written feedback could not be generated — nothing was sent; one tap rebuilds it.
    send_preview_failed_fo: "⚠️ Sorry — {name}'s report couldn't be prepared because of a technical error. Tap below to try again.",
    // A plain-text step when WhatsApp refuses the buttons twice (observe-send: never a silent preview).
    send_preview_failed_text: "⚠️ Sorry — {name}'s report couldn't be prepared because of a technical error. Type /observe and pick this observation from the list (📨) to try again.",
    send_confirm_unavailable: "⚠️ The report above is ready, but the Send buttons didn't come through. Type /observe and pick this observation from the list (📨) to send it.",
    btn_regenerate_report: 'Regenerate report',
    send_template_queued_fo:
      "📨 The teacher hasn't messaged me recently, so I sent them an official invite — one tap and the report arrives. I'll let you know.",
    send_operator_review_fo:
      '🔎 The report went to the NIETE team for a final check (pilot procedure). Once approved, it reaches the teacher.',
    report_caption_teacher:
      'Your lesson report 🌱 Prepared from {fo}\'s visit — with notes from your conversation together.',
    // bd-pni007: an FDE visit's report. No debrief conversation is promised: the coach scored FDE's own tool.
    report_caption_teacher_obs612: 'Your lesson report 🌱 From {fo}\'s visit, on FDE\'s observation tool.',
    // bd-31ziu8: a FICO 6-12 visit's report (ICT grades 6-12; code name FICO-S v1.1). It keeps its debrief (HITL).
    report_caption_teacher_ficos: 'Your lesson report 🌱 From {fo}\'s visit, on FICO 6-12 — with notes from your conversation together.',
    companion_from_label: 'From',
    companion_commitment_label: 'Your commitment',
    // bd-2405: was 'We are proud of your work. Tuko pamoja. 💛' — the Swahili
    // "Tuko pamoja" leaked into the English set and reached NIETE teachers.
    companion_closing: 'We are proud of your work. We are with you. 💛',
  },
};

/**
 * @param {'sw'|'en'|string} lang
 * @returns {object} the string set (sw for 'sw', en otherwise)
 */
let _urMerged = null;
function observeStrings(lang) {
  if (lang === 'sw') return STRINGS.sw;
  if (lang === 'ur') {
    // key-by-key fallback to en — a missing Urdu string degrades, never crashes
    if (!_urMerged) _urMerged = { ...STRINGS.en, ...(STRINGS.ur || {}) };
    return _urMerged;
  }
  return STRINGS.en;
}

/**
 * FEAT-093 bd-53 — the officer's LOCKED language drives every observe surface
 * (UI strings, feedback, prompts, the report). sw and ur are first-class;
 * everything else falls back to en. The ur block falls back key-by-key to en
 * so a missing translation can never crash a flow.
 */
function observeLang(user) {
  const l = user && user.preferred_language;
  if (l === 'sw') return 'sw';
  if (l === 'ur') return 'ur';
  return 'en';
}

// ── Visit-picker capture prompt (bd-2432, port of main-bot bd-2328) ──────────
// Sent right after the coach taps "Start observation" in the visit Flow: names
// the BOUND teacher and the live framework (FICO on NIETE — never hardcode
// MEWAKA). en/ur only (NIETE market, Rule 20/bd-2405).
const VISIT_CAPTURE_TEMPLATES = {
  en: {
    withName: '🎙️ You\'re observing *{name}*. When the lesson starts, record it and send me the audio — I\'ll draft the {fw} form for you.',
    noName: '🎙️ When the lesson starts, record it and send me the audio — I\'ll draft the {fw} form for you.',
    // A recording from the phone's recorder app goes as a DOCUMENT: shared as audio, WhatsApp refuses
    // it over 16 MB on the phone, and a lesson from a recorder app is bigger than that.
    sendAsDocument: 'A recording from the phone\'s recorder app goes as a *Document* (📎 → *Document*), not as audio: WhatsApp refuses audio over 16 MB.',
  },
  ur: {
    // Opens with U+200F: WhatsApp lays a paragraph out from its first strong character, and a
    // teacher's name in Latin script would otherwise turn this Urdu line left to right.
    withName: '\u200F🎙️ *{name}* کے سبق کا مشاہدہ۔ سبق شروع ہو تو ریکارڈ کر کے آڈیو مجھے بھیجیں — میں آپ کے لیے {fw} فارم تیار کر دوں گی۔',
    noName: '🎙️ سبق شروع ہو تو ریکارڈ کر کے آڈیو مجھے بھیجیں — میں آپ کے لیے {fw} فارم تیار کر دوں گی۔',
    sendAsDocument: 'فون کی ریکارڈر ایپ کی ریکارڈنگ *Document* کے طور پر بھیجیں (📎، پھر *Document*)، آڈیو کے طور پر نہیں: واٹس ایپ \u206616 MB\u2069 سے بڑی آڈیو نہیں بھیجتا۔',
  },
};

/**
 * @param {string} lang     coach language ('ur' | anything-else→en)
 * @param {{teacherName?:string, framework?:string}} [opts]
 */
/** The "send a recorder-app file as a Document" line of the capture prompt, alone (obs612's own prompt reuses it). */
function visitSendAsDocument(lang) {
  return VISIT_CAPTURE_TEMPLATES[clampLanguage(lang)].sendAsDocument;
}

function buildVisitCapturePrompt(lang, opts = {}) {
  const l = clampLanguage(lang);
  const fw = String(opts.framework || 'FICO').toUpperCase();
  const t = VISIT_CAPTURE_TEMPLATES[l];
  const template = opts.teacherName ? t.withName : t.noName;
  return `${template.replace('{name}', opts.teacherName || '').replace('{fw}', fw)}\n\n${t.sendAsDocument}`;
}

// ── Scheduling "done" exit ack (bd-2444, operator 2026-07-31) ────────────────
// Sent in chat after "I'm done for now" on CONFIRM_SCHEDULED: recap the saved
// schedule in the coach's preferred/locked language + the /observe re-entry.
const SCHEDULE_DONE_TEMPLATES = {
  en: '✅ Observation scheduled for *{name}* on {date} at {slot}. Tap {cmd} anytime to see your schedule.',
  ur: '✅ *{name}* کا مشاہدہ {date}، {slot} کے لیے شیڈول ہو گیا۔ اپنے تمام شیڈول دیکھنے کے لیے کبھی بھی {cmd} لکھیں۔',
};

// bd-88krt — acks for cancelling and rescheduling a visit. Same per-language
// template shape as SCHEDULE_DONE_TEMPLATES above: the language protocol treats
// every coach-facing string as DATA, never a literal at the call site. Neither
// of these may mention recording — the operator cancelled a visit and was still
// told to "record and send me the audio", which is the bug they close.
const VISIT_CANCELLED_TEMPLATES = {
  en: '🗑 Cancelled the visit for *{name}*. Nothing to record. Tap {cmd} to see what is left on your schedule.',
  ur: '🗑 *{name}* کا مشاہدہ منسوخ کر دیا۔ اب کچھ ریکارڈ نہیں کرنا۔ باقی شیڈول دیکھنے کے لیے {cmd} لکھیں۔',
  sw: '🗑 Umeghairi ziara ya *{name}*. Hakuna kurekodi. Bonyeza {cmd} kuona ratiba yako.',
};

const VISIT_RESCHEDULED_TEMPLATES = {
  en: '📅 Moved *{name}* to {date}{slot}. Tap {cmd} anytime to see your schedule.',
  ur: '📅 *{name}* کا مشاہدہ {date}{slot} پر منتقل کر دیا۔ شیڈول دیکھنے کے لیے {cmd} لکھیں۔',
  sw: '📅 Nimehamisha *{name}* hadi {date}{slot}. Bonyeza {cmd} kuona ratiba yako.',
};

const _ACK_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function _ackDate(ymd) {
  const ms = Date.parse(`${ymd}T00:00:00Z`);
  if (!Number.isFinite(ms)) return String(ymd || '');
  const d = new Date(ms);
  return `${d.getUTCDate()} ${_ACK_MONTHS[d.getUTCMonth()]}`;
}

/**
 * @param {string} lang  coach language ('ur' | anything-else→en)
 * @param {{teacherName?:string, date?:string, slot?:string}} [opts] date = YYYY-MM-DD
 */
function buildScheduleDoneAck(lang, opts = {}) {
  const l = clampLanguage(lang);
  return SCHEDULE_DONE_TEMPLATES[l]
    .replace('{cmd}', opts.command || '/observe')
    .replace('{name}', opts.teacherName || '')
    .replace('{date}', _ackDate(opts.date))
    .replace('{slot}', opts.slot || '');
}


/** bd-88krt — "cancelled", in the coach's own language. Never mentions recording. */
function buildVisitCancelledAck(lang, opts = {}) {
  const l = clampLanguage(lang);
  const t = VISIT_CANCELLED_TEMPLATES[l] || VISIT_CANCELLED_TEMPLATES.en;
  return t.replace('{cmd}', (opts && opts.command) || '/observe')
    .replace('{name}', String((opts && opts.teacherName) || '').trim() || 'this teacher');
}

/** bd-88krt — "moved to …", in the coach's own language. Slot is optional. */
function buildVisitRescheduledAck(lang, opts = {}) {
  const l = clampLanguage(lang);
  const t = VISIT_RESCHEDULED_TEMPLATES[l] || VISIT_RESCHEDULED_TEMPLATES.en;
  const slot = (opts && opts.slot) ? ` · ${opts.slot}` : '';
  return t
    .replace('{cmd}', (opts && opts.command) || '/observe')
    .replace('{name}', String((opts && opts.teacherName) || '').trim() || 'this teacher')
    .replace('{date}', _ackDate((opts && opts.date) || ''))
    .replace('{slot}', slot);
}

// ── R165 — "which teacher is this for?" ────────────────────────────────
// Sent when a photo / lesson plan arrives while MORE THAN ONE of the coach's
// observations is waiting at that gate and no tap named the target. One row per
// candidate (`mediatarget_<sessionId>`), titled with the observed teacher's
// name, falling back to the recording time. en/ur only (NIETE market, Rule 20);
// the Urdu addresses the coach with neutral imperatives (gender-neutral Urdu guard).
const MEDIA_TARGET_TEMPLATES = {
  en: {
    photo_body: "📎 Got your photo. Which teacher's observation is it for?",
    lp_body: "📎 Got the lesson plan. Which teacher's observation is it for?",
    button: 'Choose teacher',
    section: 'Waiting observations',
    row_fallback: 'Observation',
    row_desc: 'Recorded {time}',
    resend: "👍 Noted. Please send that photo or lesson plan again — it will go to this teacher's observation.",
    stale: 'That observation has already moved past this step, so I could not add the file. If it belongs to another teacher, send it again and pick them.',
  },
  ur: {
    photo_body: '📎 تصویر مل گئی۔ یہ کس استاد کے مشاہدے کے لیے ہے؟',
    lp_body: '📎 لیسن پلان مل گیا۔ یہ کس استاد کے مشاہدے کے لیے ہے؟',
    button: 'استاد چنیں',
    section: 'زیرِ التوا مشاہدے',
    row_fallback: 'مشاہدہ',
    row_desc: 'ریکارڈ: {time}',
    resend: '👍 ٹھیک ہے۔ براہ کرم وہ تصویر یا لیسن پلان دوبارہ بھیجیں — یہ اسی استاد کے مشاہدے میں شامل ہوگا۔',
    stale: 'وہ مشاہدہ اس مرحلے سے آگے بڑھ چکا ہے، اس لیے فائل شامل نہیں ہو سکی۔ اگر یہ کسی اور استاد کی ہے تو دوبارہ بھیج کر انہیں منتخب کریں۔',
  },
};

// WhatsApp list caps, measured in CODE POINTS (Rule 20): row title 24,
// row description 72, section title 24, button 20.
function _truncateCp(str, max) {
  const cp = [...String(str || '')];
  return cp.length <= max ? cp.join('') : `${cp.slice(0, max - 1).join('')}…`;
}

// NIETE serves ICT Islamabad only — one display timezone.
const MEDIA_TARGET_TZ = 'Asia/Karachi';
function _timeLabel(iso) {
  const ms = Date.parse(iso || '');
  if (!Number.isFinite(ms)) return '';
  return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: MEDIA_TARGET_TZ })
    .format(new Date(ms));
}

/**
 * @param {string} lang  coach language ('ur' | anything-else→en)
 * @param {{ kind: 'photo'|'lp', candidates: Array<{id:string, teacherName?:string|null, created_at?:string}> }} opts
 * @returns {object} listData for WhatsAppService.sendInteractiveMessage
 */
function buildMediaTargetPrompt(lang, { kind, candidates } = {}) {
  const l = clampLanguage(lang);
  const T = MEDIA_TARGET_TEMPLATES[l] || MEDIA_TARGET_TEMPLATES.en;
  const rows = (candidates || []).slice(0, 10).map((c) => {
    const time = _timeLabel(c.created_at);
    const name = String(c.teacherName || '').trim();
    const title = name || `${T.row_fallback}${time ? ` · ${time}` : ''}`;
    const row = { id: `mediatarget_${c.id}`, title: _truncateCp(title, 24) };
    if (name && time) row.description = _truncateCp(T.row_desc.replace('{time}', time), 72);
    return row;
  });
  return {
    body: { text: kind === 'lp' ? T.lp_body : T.photo_body },
    action: { button: _truncateCp(T.button, 20), sections: [{ title: _truncateCp(T.section, 24), rows }] },
  };
}

/** R165 — a single media-target string ('resend' | 'stale' | …) in the coach's language. */
function mediaTargetString(lang, key) {
  const l = clampLanguage(lang);
  const T = MEDIA_TARGET_TEMPLATES[l] || MEDIA_TARGET_TEMPLATES.en;
  return T[key] || MEDIA_TARGET_TEMPLATES.en[key] || '';
}

module.exports = {
  observeStrings, observeLang, buildVisitCapturePrompt, visitSendAsDocument, buildScheduleDoneAck,
  buildVisitCancelledAck, buildVisitRescheduledAck,
  buildMediaTargetPrompt, mediaTargetString,
};
