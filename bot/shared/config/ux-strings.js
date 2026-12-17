/**
 * Teacher-facing fixed copy, and the one language clamp.
 *
 * Two things live here because they are the same problem seen from two sides:
 * the clamp answers "which language may this surface render in", and the catalog
 * answers "what does it say in that language".
 *
 * ---------------------------------------------------------------------------
 * WHY THIS IS NOT config/system-messages.js
 *
 * That file looks like this one and is deliberately NOT reused. It is the open
 * platform's CUSTOMIZATION SEAM — docs/agent-customization.md points an adopter
 * at it as "the file you translate to add a language", it carries nine languages
 * on purpose, and tests/setup/orphan-modules.allowlist.json registers it as an
 * intentional orphan. Folding this deployment's en/ur copy into it would break
 * that contract for every downstream cloner and drag seven languages ICT does
 * not serve back into a live read path.
 *
 * This module is the opposite: narrow, deployment-specific, and wired in.
 * ---------------------------------------------------------------------------
 */

const { LANGUAGE_OFFER, getLanguage } = require('./languages');

/**
 * The emergency floor. English by resolved decision, and the same floor as
 * language-cache's DEFAULT_LANGUAGE — the "fallbacks disagree" defect was two
 * modules each picking their own, so this one does not get an opinion.
 */
const FLOOR = 'en';

/**
 * Collapse any language code to one this deployment can actually render.
 *
 * Replaces 23 inline copies of `lang === 'ur' ? 'ur' : 'en'`. Every one of those
 * was correct; the problem was structural — nothing stopped the 24th from being
 * written differently, and several were already drifting (some clamped a
 * `preferred_language`, some a detected language, some a Flow field).
 *
 * Total by construction: junk, null and non-strings return the floor rather than
 * throwing, because this sits on render paths that must not fail closed.
 *
 * @param {*} lang
 * @param {string[]} [offered] narrow the offer further; cannot widen it
 * @returns {string} an offered language code
 */
function clampLanguage(lang, offered = LANGUAGE_OFFER) {
  if (typeof lang !== 'string') return FLOOR;
  const code = lang.trim();
  if (!code) return FLOOR;
  // Intersected with the deployment offer so a caller passing a wider list
  // cannot re-introduce a language we do not serve.
  return offered.includes(code) && LANGUAGE_OFFER.includes(code) ? code : FLOOR;
}

/**
 * The copy. One entry per key, one string per offered language.
 *
 * Urdu here is not newly invented — it follows the phrasing already used
 * elsewhere in this codebase (`سیٹنگز` as in the /settings entry points,
 * `محفوظ ہو گئی` as in the attendance and observation confirmations) so the
 * teacher hears one consistent voice rather than a second translator's.
 */
/**
 * THE ONE PLACE THE LESSON-PLAN WAIT IS QUOTED — bd-oak77.10.
 *
 * Measured 2026-09-06 on the configuration production actually runs
 * (`LP612_AUTHOR_ROUNDS=3`, `LP612_TARGETED_REVISION=true`):
 *
 *     p50  160 s  English
 *     p50  207 s  Urdu
 *     p90  ~308 s
 *
 * The band QUOTES THE TAIL, not the median, and that is deliberate. A teacher told the median is
 * told a number she misses half the time, and the half she misses is the half that decides the
 * feature is broken. Five minutes covers p90 with room; three is the floor a real first hit lands
 * near. `tests/lp612/honest-eta.test.js` pins both ends against these numbers, so moving the copy
 * without moving the measurement fails the suite.
 *
 * WHEN THE LANE MOVES, CHANGE IT HERE AND IN THAT TEST'S `MEASURED` — nowhere else. The strings
 * interpolate this; none of them hand-types a number.
 *
 * The Urdu digits are U+06Fx (۳ ۵), the Urdu set — NOT the Arabic-Indic ٣ ٥, which render wrong in
 * a Nastaliq face. The phrase is impersonal, so it carries no gendered verb stem.
 */
const LP612_ETA = Object.freeze({
  minMinutes: 3,
  maxMinutes: 5,
  en: 'about 3–5 minutes',
  ur: 'تقریباً ۳ سے ۵ منٹ',
});

const UX_STRINGS = {
  // ─── a grade her region has no books for (bd-97daxo.4, operator 6 Nov 2026) ───────────────────────
  // Gilgit-Baltistan names Grade 1-10 books only (ICT's books for 6-10, bd-qchgya), so a GB teacher who
  // picks Grade 11-12 (or a grade with no book on her list) is told so, instead of being handed the wrong
  // books or an error. {grade} arrives in the reader's digits (Urdu digits for ur). Flow error text.
  lpGradeNotForRegionBooks: {
    en: "Lesson plans for Grade {grade} aren't available for your school yet. We'll add them as soon as they're ready.",
    ur: 'آپ کے اسکول کے لیے جماعت {grade} کے سبق کے منصوبے ابھی دستیاب نہیں ہیں۔ تیار ہوتے ہی ہم انہیں شامل کر دیں گے۔',
  },
  examGradeNotForRegionBooks: {
    en: "Question papers for Grade {grade} aren't available for your school yet. We'll add them as soon as they're ready.",
    ur: 'آپ کے اسکول کے لیے جماعت {grade} کے سوالیہ پرچے ابھی دستیاب نہیں ہیں۔ تیار ہوتے ہی ہم انہیں شامل کر دیں گے۔',
  },

  // ─── observation score bands ──────────────────────────────────────────────
  // An observation score is never shown as a number or a percentage — only as
  // one of these five (operator, 2026-09-29). Thresholds live in
  // score-bands.js; these are the words. The portal carries the English five
  // in a parity-tested copy, so change them in both or the test fails.
  scoreBandExcellent: {
    en: 'Excellent',
    ur: 'بہترین',
  },
  scoreBandGood: {
    en: 'Good',
    ur: 'اچھا',
  },
  scoreBandAverage: {
    en: 'Average',
    ur: 'اوسط',
  },
  scoreBandBelowAverage: {
    en: 'Below average',
    ur: 'اوسط سے کم',
  },
  scoreBandNeedsSupport: {
    en: 'Needs support',
    ur: 'مدد درکار',
  },

  // ─── post-coaching survey ─────────────────────────────────────────────────
  // Sent right after the voice debrief, to groups A and B of the v10 test only
  // (bd-v0toag.49); C and D see the same question on their report page. Since bd-v0toag.79 it asks
  // what she thinks (Accurate / Not accurate), not "Do you agree?", which led the answer; still stored
  // 1 / 0. The negative path is the point of the whole survey: an
  // unexplained thumbs-down tells us nothing, so it asks one plain question.
  // The two button titles are capped by WhatsApp at 20 CODE POINTS and an
  // emoji costs two, so they are deliberately short in both languages and carry none.
  coachingSurveyAsk: {
    en: 'What do you think of this report?',
    ur: 'اس رپورٹ کے بارے میں آپ کی کیا رائے ہے؟',
  },
  coachingSurveyYesButton: {
    en: 'Accurate',
    ur: 'درست',
  },
  coachingSurveyNoButton: {
    en: 'Not accurate',
    ur: 'درست نہیں',
  },
  coachingSurveyThanks: {
    en: 'Thank you.',
    ur: 'شکریہ۔',
  },
  coachingSurveyAskReason: {
    en: 'Thanks for telling us. What wasn’t accurate? (one line is enough)',
    ur: 'بتانے کا شکریہ۔ کیا درست نہیں تھا؟ (ایک سطر کافی ہے)',
  },
  coachingSurveyReasonThanks: {
    en: 'Got it, thank you — this makes the next report better.',
    ur: 'سمجھ گئی، شکریہ — اس سے اگلی رپورٹ بہتر ہوگی۔',
  },

  // q377: "Not accurate" behind app_settings.report_dispute: instead of the one-line question, one link button to the
  // dispute page. The button title is capped at 20 CODE POINTS. Urdu is a draft until a native check.
  coachingDisputeAsk: {
    en: 'Thanks for telling us. Show us exactly what is not right in your report. It takes a minute.',
    ur: 'بتانے کا شکریہ۔ ہمیں بتائیں کہ آپ کی رپورٹ میں ٹھیک کیا نہیں ہے۔ اس میں ایک منٹ لگتا ہے۔',
  },
  coachingDisputeButton: {
    en: 'Tell us what’s wrong',
    ur: 'ہمیں بتائیں',
  },

  // ─── v10 test: link to the report page (groups C and D, bd-v0toag.19) ─────
  // Sent right after the report image. The button title is capped at 20 CODE POINTS.
  coachingReportLinkBody: {
    en: 'Your full report: what went well, your one thing to try next class, and your marks.',
    ur: 'آپ کی پوری رپورٹ: کیا اچھا رہا، اگلی کلاس میں آزمانے کی ایک بات، اور آپ کے نمبر۔',
  },
  // bd-chz35n.25 (2): the same message naming her one thing to try, behind report_delivery_fixes.tip_wording (off).
  // {tip} is the stored move text, any script, so it sits in a first-strong isolate (FSI … PDI).
  coachingReportLinkBodyTip: {
    en: 'Your one thing to try next class: “⁨{tip}⁩”\nOpen your report to see how, what went well, and your marks.',
    ur: 'اگلی کلاس میں آزمانے کی ایک بات: ”⁨{tip}⁩“\nیہ کیسے کرنا ہے، کیا اچھا رہا، اور آپ کے نمبر دیکھنے کے لیے اپنی رپورٹ کھولیں۔',
  },
  coachingReportLinkButton: {
    en: 'Open my report',
    ur: 'میری رپورٹ کھولیں',
  },

  // ─── bd-gzfdu9 (VIDREC): the recommended training clip ───────────────────
  // One WhatsApp message after the report (video-reco/send.js), a card on /cr and the /v player.
  // {n} is whole minutes, passed in Urdu-Indic digits for ur (video-reco/copy.js). Buttons ≤ 20 CODE POINTS.
  videoRecoButton: {
    en: '▶ Watch {n} min',
    ur: '▶\u200F {n} منٹ دیکھیں', // the RLM keeps ▶ at the right end of the Urdu label (SPEC v1.2 §4.2)
  },
  videoRecoBodyLead: {
    en: '🎬 A {n}-minute clip for your one thing to try.',
    ur: '🎬 اگلی کلاس میں آزمانے کے لیے {n} منٹ کا کلپ۔', // R7j: ped/urdu_terms.json header_ur
  },
  videoRecoBodyMeta: {
    en: '⏱ {n} min · {lang}',
    ur: '⏱ {n} منٹ · {lang}',
  },
  videoRecoLangUr: { en: 'Urdu', ur: 'اردو' },
  videoRecoLangEn: { en: 'English', ur: 'انگریزی' },
  videoRecoLangMixed: { en: 'Urdu + English', ur: 'اردو + انگریزی' },
  videoRecoCardTitle: {
    en: '🎬 Watch this next',
    ur: '🎬 اگلا یہ دیکھیں',
  },
  videoRecoCardButton: {
    en: 'Watch ({n} min)',
    ur: 'دیکھیں ({n} منٹ)',
  },
  videoRecoPlayerClip: {
    en: 'This clip: {a} – {b}',
    ur: 'یہ کلپ: {a} – {b}',
  },
  videoRecoPlayerWhy: { en: 'Why this clip', ur: 'یہ کلپ کیوں' },
  videoRecoPlayerFromStart: { en: 'Watch from the start', ur: 'شروع سے دیکھیں' },
  videoRecoPlayerLookFor: {
    en: 'Try it in your next lesson and record it — your next report will show the change.',
    ur: 'اگلے سبق میں آزمائیں اور ریکارڈ کریں — اگلی رپورٹ میں فرق نظر آئے گا۔',
  },
  videoRecoPlayerBack: { en: '← Back to my report', ur: 'میری رپورٹ پر واپس →' },
  // The strip on the report image (SPEC v1.2 §4.9): the image cannot be tapped, so it points at the message below.
  videoRecoStripTitle: {
    en: '▶ Watch next: {title}',
    ur: '▶\u200F اگلا دیکھیں: {title}',
  },
  videoRecoStripHint: {
    en: '{n} min · tap ▶ Watch in the next message',
    ur: '{n} منٹ · اگلے پیغام میں ▶\u200F دیکھیں دبائیں',
  },
  // R7p (COS 20261026T043131 §1): a teacher on the teacher app — the image may go as the share template (no next
  // message) or be opened from the app, and the app's report page carries the clip card on every path.
  videoRecoStripHintApp: {
    en: '{n} min · watch it in your report in the app',
    ur: '{n} منٹ · ایپ میں اپنی رپورٹ پر دیکھیں',
  },
  // bd-9dbhh0.1 (COS 20261028T151950 §1): no clip message by default. The clip opens from a link in the report's own
  // caption (WhatsApp makes a URL in text tappable, never an image); the strip points at it. The URL goes on the line
  // after this one, alone (video-reco/caption-link.js).
  videoRecoStripHintLink: {
    en: '{n} min · tap the link under this picture',
    ur: '{n} منٹ · اس تصویر کے نیچے لنک دبائیں',
  },
  // bd-22gf7p (COS 20261031T144349 §2): window closed, the report goes as the clip template, whose "Watch the clip" URL
  // button sits under the image (video-reco/clip-button.js). Only on that path; every fallback gets the app hint.
  videoRecoStripHintTemplate: {
    en: '{n} min · tap the button under this picture',
    ur: '{n} منٹ · اس تصویر کے نیچے بٹن دبائیں',
  },
  videoRecoCaptionLink: {
    en: '▶ Watch next ({n} min): {title}',
    ur: '▶\u200F اگلا دیکھیں ({n} منٹ): {title}',
  },
  // The teacher's say on the clip page (/v): "not now" for this clip, "stop clips", and back on. Gender-neutral by
  // construction: impersonal or passive Urdu, never a second-person verb that would pick the teacher's gender.
  videoRecoPlayerSkip: { en: 'Not now', ur: 'ابھی نہیں' },
  videoRecoPlayerStop: { en: 'Stop clips', ur: 'کلپ بند کریں' },
  videoRecoPlayerResume: { en: 'Turn clips back on', ur: 'کلپ دوبارہ چالو کریں' },
  videoRecoPlayerChoiceNote: {
    en: 'Not now skips this clip only. Stop clips means no clip with your next reports.',
    ur: '"ابھی نہیں" صرف یہ کلپ چھوڑتا ہے۔ "کلپ بند کریں" سے اگلی رپورٹوں کے ساتھ کوئی کلپ نہیں آئے گا۔',
  },
  videoRecoPlayerStoppedNote: {
    en: 'Clips are off for your reports.',
    ur: 'آپ کی رپورٹوں کے لیے کلپ بند ہیں۔',
  },
  videoRecoDoneSkip: {
    en: 'Okay, not now. This clip stays on this page if you want it later.',
    ur: 'ٹھیک ہے، ابھی نہیں۔ یہ کلپ بعد میں بھی اسی صفحے پر دیکھا جا سکتا ہے۔',
  },
  videoRecoDoneStop: {
    en: 'Clips are off. Your next reports will come without a clip. You can turn them back on here.',
    ur: 'کلپ بند ہو گئے ہیں۔ اگلی رپورٹوں کے ساتھ کوئی کلپ نہیں آئے گا۔ انہیں یہاں دوبارہ چالو کیا جا سکتا ہے۔',
  },
  videoRecoDoneResume: {
    en: 'Clips are back on. Your next report can come with a clip again.',
    ur: 'کلپ دوبارہ چالو ہو گئے ہیں۔ اگلی رپورٹ کے ساتھ پھر سے کلپ آ سکتا ہے۔',
  },
  videoRecoDoneFailed: {
    en: 'Sorry, that did not save. Please try again.',
    ur: 'معذرت، یہ محفوظ نہیں ہوا۔ براہِ کرم دوبارہ کوشش کریں۔',
  },
  videoRecoPlayerBackToClip: { en: '← Back to the clip', ur: 'کلپ پر واپس →' },
  // The card-sentence fallback reason (SPEC v1.3c §3.5, lead-review 20:33Z), verbatim: when the model's quote fails
  // validation twice, the clip is still sent with the report's own "Try this tomorrow" sentence. R7d (panel Q043 Q078 Q080
  // Q083 Q130): no seconds in the line: the header and button say whole minutes, and the two disagreed.
  // The sentence sits in its own FSI…PDI isolate (bd-8hhqhf): an Urdu card sentence inside the English line, or a
  // leading digit, otherwise reorders on the React card and in WhatsApp.
  videoRecoCardFallbackReason: {
    en: 'Your report asks you to try: "\u2068{sentence}\u2069". This clip shows one way to do it.',
    ur: 'آپ کی رپورٹ کہتی ہے کہ یہ آزمائیں: "\u2068{sentence}\u2069"۔ یہ کلپ اس کا ایک طریقہ دکھاتا ہے۔',
  },
  // R7c (panel §4): the line in the OTHER language, when the report's sentence is in the reader's language — the sentence is
  // not quoted in a language it was not written in (an English sentence inside an Urdu line, 51.6% copy-ok on the panel).
  videoRecoCardFallbackReasonPlain: {
    en: 'Your report gives you one thing to try next class. This clip shows one way to do it.',
    ur: 'آپ کی رپورٹ میں اگلی کلاس کے لیے ایک بات آزمانے کو کہا گیا ہے۔ یہ کلپ اس کا ایک طریقہ دکھاتا ہے: {title}۔', // R7j: card_frame_other_ur
  },
  // R9 (bd-tp4w7n.1, COS 20261119T115204 §R9.3): an aligned clip's reason names what the report asked and what the clip
  // shows. {ask} and {shows} are aligned.js SUB_ASKS / SUB_ASK lines (gender-neutral); {n} is the usable span in seconds.
  videoRecoAlignedReason: {
    en: 'Your report asked you to {ask}. This {n}-second clip shows {shows}.',
    ur: 'آپ کی رپورٹ میں کہا گیا تھا کہ {ask}۔ اس {n} سیکنڈ کے کلپ میں دیکھیں: {shows}۔',
  },

  // R7d (panel §4, §6.6: 46 rows attributed the card's script to the clip): the clip half of a reason, written from the
  // chapter's own title, never from the model. {title} is the chapter title in the reader's language.
  videoRecoClipLine: {
    en: 'This clip is about: {title}.',
    ur: 'یہ کلپ اس بارے میں ہے: {title}۔',
  },

  // ─── commitment-card buttons ──────────────────────────────────────────────
  // The one-line acknowledgement after a tap on "Will you commit to trying this
  // in your next class?". Gender-neutral by construction: the Urdu is Rumi's
  // own first-person plural or an impersonal statement, never a second-person
  // verb stem that would have to pick the teacher's gender.
  coachingCardAckYes: {
    en: 'Noted — we will look for it in your next lesson. Good luck!',
    ur: 'نوٹ کر لیا — اگلے سبق میں ہم اسے دیکھیں گے۔ بہت خوب!',
  },
  coachingCardAckLater: {
    en: 'No problem — it will be here whenever you are ready.',
    ur: 'کوئی بات نہیں — یہ یہیں موجود رہے گا، جب بھی وقت ہو۔',
  },
  coachingCardAckNo: {
    en: 'Thanks for telling us — we will suggest something different next time.',
    ur: 'بتانے کا شکریہ — اگلی بار ہم کچھ مختلف تجویز کریں گے۔',
  },

  // ─── the registration Flow invite (services/registration-invite.service.js) ──
  // One message, three cases: a new person, a registered teacher fixing her details, and an
  // unregistered person who reached a feature that needs her school. Header ≤ 60 and button
  // ≤ 20 CODE POINTS (WhatsApp rejects the whole message otherwise). No footer. The Urdu is
  // impersonal or the polite imperative, never a second-person verb that picks her gender,
  // and opens with Urdu so the paragraph lays out right to left.
  registrationInviteNewHeader: {
    en: 'Welcome to NIETE',
    ur: 'خوش آمدید!',
  },
  registrationInviteNewBody: {
    en: 'Let\'s set up your account: your name, your school and the classes you teach. It takes about a minute.',
    ur: 'آئیے آپ کا اکاؤنٹ بنائیں: آپ کا نام، آپ کا اسکول اور آپ کی جماعتیں۔ اس میں تقریباً ایک منٹ لگے گا۔',
  },
  registrationInviteUpdateHeader: {
    en: 'Update your details',
    ur: 'اپنی تفصیلات درست کریں',
  },
  registrationInviteUpdateBody: {
    en: 'Correct your name, school or classes. What you send replaces what I have on file.',
    ur: 'اپنا نام، اسکول یا جماعتیں درست کریں۔ نئی معلومات پرانی کی جگہ لے لیں گی۔',
  },
  registrationInviteSchoolHeader: {
    en: 'First, your school',
    ur: 'پہلے آپ کا اسکول',
  },
  registrationInviteSchoolBody: {
    en: 'To do this I need to know your school. Pick it in this short form — it takes about a minute.',
    ur: 'اس کے لیے مجھے آپ کا اسکول معلوم ہونا ضروری ہے۔ اس مختصر فارم میں اپنا اسکول چنیں — اس میں تقریباً ایک منٹ لگے گا۔',
  },
  // A greeting-only FIRST message ("hi", "aoa", «السلام علیکم»): this invite is the whole reply,
  // so it greets once, names what the bot does today (the ice-breaker chips and /menu: lesson
  // plans from her own textbook, feedback on a recorded lesson, teacher training) and asks her to
  // set up. Rumi's own first person (feminine in Urdu); the teacher is addressed only with the
  // polite imperative, never a gendered second-person verb.
  registrationInviteWelcomeHeader: {
    en: 'Welcome to NIETE',
    ur: 'خوش آمدید!',
  },
  registrationInviteWelcomeBody: {
    en: 'Assalam-o-Alaikum! I\'m the NIETE Teaching Assistant. I make lesson plans from your own textbook, give feedback on a recording of your lesson, and run your teacher training.\n'
      + 'First, set up your account: your name, your school and the classes you teach. It takes about a minute.',
    ur: 'السلام علیکم! میں NIETE ٹیچنگ اسسٹنٹ ہوں۔ میں آپ کی اپنی درسی کتاب سے سبق کے منصوبے بناتی ہوں، آپ کے سبق کی ریکارڈنگ پر رائے دیتی ہوں، اور آپ کی ٹیچر ٹریننگ کرواتی ہوں۔\n'
      + 'پہلے اپنا اکاؤنٹ بنائیں: آپ کا نام، آپ کا اسکول اور آپ کی جماعتیں۔ اس میں تقریباً ایک منٹ لگے گا۔',
  },
  // AFTER a reply — her request was just answered (first reply, after a feature): no second
  // greeting. One line on why it is worth her minute.
  registrationInviteFollowupHeader: {
    en: 'One more thing',
    ur: 'ایک اور بات',
  },
  registrationInviteFollowupBody: {
    en: 'Set up your account in about a minute: your name, your school and the classes you teach. Then I can match lessons to your school and classes.',
    ur: 'تقریباً ایک منٹ میں اپنا اکاؤنٹ بنائیں: آپ کا نام، آپ کا اسکول اور آپ کی جماعتیں۔ پھر میں سبق آپ کے اسکول اور جماعتوں کے مطابق بنا سکوں گی۔',
  },
  registrationInviteButton: {
    en: 'Get started',
    ur: 'شروع کریں',
  },
  registrationInviteUpdateButton: {
    en: 'Update details',
    ur: 'تفصیلات درست کریں',
  },
  // A refused Flow send: never silence. /register is isolated in Urdu so it is not painted "register/".
  registrationInviteRetry: {
    en: 'I couldn\'t open the form just now. Please type /register to try again.',
    ur: 'فارم ابھی نہیں کھل سکا۔ دوبارہ کوشش کے لیے ⁦/register⁩ لکھیں۔',
  },
  registrationInviteUnavailable: {
    en: 'Registration isn\'t available right now. Please try again a little later.',
    ur: 'رجسٹریشن ابھی دستیاب نہیں۔ براہ کرم کچھ دیر بعد کوشش کریں۔',
  },

  // ─── /roster — the class-register command ─────────────────────────────────
  // Every string on this command was an English literal, including all four
  // Flow chrome fields, on a deployment where the leaders who use it read Urdu
  // like everyone else. Measured in CODE POINTS against the WhatsApp caps:
  // header 60, body 1024, footer 60, button 20. The Urdu is impersonal, so no
  // gendered verb stem for the addressee appears.
  rosterRoleRefusal: {
    en: 'Building a class roster is for coaches and school leaders.',
    ur: 'کلاس کی فہرست بنانے کی سہولت کوچز اور اسکول سربراہان کے لیے ہے۔',
  },
  rosterFlowHeader: {
    en: 'Class roster',
    ur: 'کلاس کی فہرست',
  },
  rosterFlowBody: {
    en: 'Photograph a class register and I will turn it into a student list. '
      + 'You get to check every name before anything is saved.',
    ur: 'کلاس کے حاضری رجسٹر کی تصویر بھیجیں، اسے طلبہ کی فہرست میں بدل دیا جائے گا۔ '
      + 'کچھ بھی محفوظ ہونے سے پہلے ہر نام آپ کو دکھایا جائے گا۔',
  },
  rosterFlowFooter: {
    en: 'About 2 minutes per class',
    ur: 'ہر کلاس پر تقریباً دو منٹ',
  },
  rosterFlowButton: {
    en: 'Start',
    ur: 'شروع کریں',
  },
  rosterFlowFailed: {
    en: 'Something went wrong opening that. Try again in a moment.',
    ur: 'اسے کھولنے میں مسئلہ آ گیا۔ تھوڑی دیر بعد دوبارہ کوشش کریں۔',
  },

  // ─── the report explains an absent Section F row ──────────────────────────
  // About three in ten recordings carry no signal at all about which subject was
  // being taught — no lesson plan, no corpus selection, no recent download. The
  // subject-tagged rubric row is then correctly left out, and until now the report
  // said nothing, so a teacher saw a five-row Section F with no account of the
  // sixth. "We could not confirm the subject" and "your lesson was not a literacy
  // lesson" are different statements and only the first is true (Rule 24d).
  // Both variants render as a report why-line (not a WhatsApp field): en 73 code
  // points, ur 84. Impersonal in both, so neither carries a gendered verb stem.
  reportSubjectUnconfirmed: {
    en: 'Subject not confirmed — the language/subject-specific row was not scored.',
    ur: 'مضمون کی تصدیق نہیں ہو سکی — زبان یا مضمون سے متعلق مخصوص شعبے کو نمبر نہیں دیے گئے۔',
  },

  // bd-r2uzg1.12 (ICT sheet DC row 142, plan #10): follows Section B's why-line when the grader read the recording
  // as a different lesson from the chosen plan (lesson-mismatch-note.js). Soft on purpose — the operator, 13 Nov:
  // "I dont know how reliably we can tell if the lesson was mismatched." English is the operator's wording. Urdu:
  // gender-neutral (نے past tense, subjunctive پڑھائیں, respectful کریں), no digits or Latin, so the RTL why-line has
  // nothing to reorder; DRAFT for a native speaker's check. Never the word "app". A report line, not a WhatsApp field.
  reportLpMismatchSoft: {
    en: 'Perhaps the lesson plan you chose was for a different lesson? Next time, pick the plan for the lesson you are teaching.',
    ur: 'شاید آپ نے جو لیسن پلان منتخب کیا تھا وہ کسی اور سبق کا تھا؟ اگلی بار اسی سبق کا لیسن پلان منتخب کریں جو آپ پڑھائیں۔',
  },
  // A FICO section the analysis came back without, even after one retry: not assessed, never 0.
  reportSectionNotAnalysed: {
    en: 'This part of the lesson could not be analysed this time, so it is not counted in the score.',
    ur: 'اس بار سبق کے اس حصے کا تجزیہ مکمل نہیں ہو سکا، اس لیے یہ اسکور میں شامل نہیں ہے۔',
  },

  // ─── FICO17 v6 hero report section names (bd-ra8xu.39) ────────────────────
  // The three v6 sections and the lesson-plan bar on a v6 /observe visit's hero card. Urdu: DRAFT, for a native
  // speaker's check.
  reportV6SectionTeacher: { en: 'What the teacher does', ur: 'استاد کا طریقۂ کار' },
  reportV6SectionChildren: { en: 'What the children do', ur: 'بچوں کی شرکت' },
  reportV6SectionSubject: { en: 'Subject knowledge', ur: 'مضمون کا علم' },
  reportV6SectionPlan: { en: 'Following the lesson plan', ur: 'سبق کے منصوبے پر عمل' },

  // ─── short-recording length guidance ──────────────────────────────────────
  // Sent BEFORE the chat answer, never instead of it: a recording that is too
  // short for an analysis still gets answered. The wording says so explicitly,
  // because the rule fires on a heuristic and the teacher may simply have been
  // talking to the bot.
  //
  // Four keys, not two, because on the unprobed path the duration is genuinely
  // unknown — WhatsApp sends none and ffprobe runs only on large files — and
  // copy that names a length it does not have is the failure being fixed here.
  //
  // {min} is interpolated from the routing constant, so the number in the copy
  // and the number in the branch cannot drift. Both placeholders are wrapped in
  // U+2066 … U+2069 in the Urdu: a bare digit run after an Urdu word is
  // re-ordered by the bidi algorithm, and a catalog string isolates the
  // placeholder because the value's direction is unknowable at authoring time.
  //
  // The Urdu is impersonal throughout — «درکار ہیں», «بات کرنی تھی» — so the
  // addressee's gender never appears. Bodies are 150-250 code points against a
  // 1,024 cap; there is no header, footer or button, so nothing goes near 60/20.
  coachingRecordingTooShort: {
    en: 'That recording is about {minutes} minutes long. For a full teaching analysis I need at least {min} minutes of the lesson — send a longer one and I will analyse it. If you only meant to chat, carry on; my answer is below.',
    ur: 'یہ ریکارڈنگ تقریباً \u2066{minutes}\u2069 منٹ کی ہے۔ مکمل تدریسی تجزیے کے لیے سبق کے کم از کم \u2066{min}\u2069 منٹ درکار ہیں — لمبی ریکارڈنگ بھیجیں تو تجزیہ ہو جائے گا۔ اگر صرف بات کرنی تھی تو نیچے جواب حاضر ہے۔',
  },
  coachingRecordingTooShortUnknownLength: {
    en: 'For a full teaching analysis I need at least {min} minutes of the lesson. If that recording was shorter, send a longer one and I will analyse it. If you only meant to chat, carry on; my answer is below.',
    ur: 'مکمل تدریسی تجزیے کے لیے سبق کے کم از کم \u2066{min}\u2069 منٹ درکار ہیں۔ اگر یہ ریکارڈنگ اس سے مختصر تھی تو لمبی بھیجیں، تجزیہ ہو جائے گا۔ اگر صرف بات کرنی تھی تو نیچے جواب حاضر ہے۔',
  },
  // bd-fgj73x.7 — a PORTAL DC upload under the minimum (portal-short-recording.js): no analysis, no report.
  // Generic, 1-2 lines, no "my answer is below" (there is no chat turn here). {min} isolated in Urdu (§9.8).
  coachingPortalRecordingTooShort: {
    en: 'This recording is too short for a coaching report. Please record at least {min} minutes of your lesson and send it again.',
    ur: 'یہ ریکارڈنگ کوچنگ رپورٹ کے لیے بہت مختصر ہے۔ براہ کرم اپنے سبق کے کم از کم \u2066{min}\u2069 منٹ ریکارڈ کر کے دوبارہ بھیجیں۔',
  },
  coachingRecordingLooksShort: {
    en: 'This sounds like a classroom recording, but it is about {minutes} minutes. A full teaching analysis needs at least {min} minutes of the lesson. Send a longer recording and I will analyse it — or if you only meant to chat, just carry on.',
    ur: 'یہ کلاس روم کی ریکارڈنگ لگتی ہے، مگر تقریباً \u2066{minutes}\u2069 منٹ کی ہے۔ مکمل تدریسی تجزیے کے لیے سبق کے کم از کم \u2066{min}\u2069 منٹ درکار ہیں۔ لمبی ریکارڈنگ بھیجیں تو تجزیہ ہو جائے گا — اور اگر صرف بات کرنی تھی تو بات جاری رکھیں۔',
  },
  coachingRecordingLooksShortUnknownLength: {
    en: 'This sounds like a classroom recording. A full teaching analysis needs at least {min} minutes of the lesson, so send a longer one and I will analyse it — or if you only meant to chat, just carry on.',
    ur: 'یہ کلاس روم کی ریکارڈنگ لگتی ہے۔ مکمل تدریسی تجزیے کے لیے سبق کے کم از کم \u2066{min}\u2069 منٹ درکار ہیں، اس لیے لمبی ریکارڈنگ بھیجیں تو تجزیہ ہو جائے گا — اور اگر صرف بات کرنی تھی تو بات جاری رکھیں۔',
  },

  // ─── the coaching ask on the first lesson plan of the day ─────
  //
  // A teacher took a lesson plan this morning; a few minutes later they are
  // asked whether they would like that lesson coached. The whole point is that it
  // asks for nothing new — the lesson is going to be taught anyway, and two teachers
  // in three already hold the WhatsApp mic button for their recordings (65.8%
  // of 5,245 measured on production, 15-22 Sep). So the copy names the mic, not
  // an attachment, and asks for 20-45 minutes, which is what a real lesson runs
  // (median 19.9 min, p90 31.8).
  //
  // "You planned", never "you taught": the bot knows a PDF was delivered and
  // nothing whatever about whether the class happened.
  //
  // Gender-neutral in both languages. The Urdu never inflects for the
  // addressee: every verb is an imperative or subjunctive (kareN, bhejeN,
  // karooN) or agrees with its own noun (report mil jaye gi, tajzia ho jaye ga).
  // Bodies are 170-300 code points against the 1,024 cap; the two buttons are
  // 15-17 code points against 20, measured in code points.
  lpAskBody: {
    en: "You planned a lesson with me today. If you record the class while you teach it, you will get a coaching report back — what worked, and one thing to try in the next lesson. Would you like to record today's lesson?",
    ur: 'آج آپ نے میرے ساتھ ایک سبق کی تیاری کی۔ پڑھاتے وقت اگر کلاس ریکارڈ کر لیں تو آپ کو کوچنگ رپورٹ مل جائے گی — کیا اچھا رہا، اور اگلے سبق میں کیا آزمانا ہے۔ کیا آج کا سبق ریکارڈ کرنا ہے؟',
  },
  lpAskBodyFirstTime: {
    en: "You planned a lesson with me today. Here is something you may not have tried: record the class on your phone while you teach it, and you will get a coaching report back — what worked, and one thing to try in the next lesson. Nobody else needs to be in the room. Would you like to start with today's lesson?",
    ur: 'آج آپ نے میرے ساتھ ایک سبق کی تیاری کی۔ ایک چیز جو شاید ابھی تک نہیں آزمائی: پڑھاتے وقت اپنے فون پر کلاس ریکارڈ کر لیں، اور آپ کو کوچنگ رپورٹ مل جائے گی — کیا اچھا رہا، اور اگلے سبق میں کیا آزمانا ہے۔ کمرے میں کسی اور کا ہونا ضروری نہیں۔ کیا آج کے سبق سے شروع کریں؟',
  },
  // The same ask when it goes out on a LATER day than the lesson was planned: a
  // lesson taken at or after 14:00 is asked about at 07:30 on the next school day,
  // where "today" would name the wrong day. {when} is lpAskWhenYesterday or
  // lpAskWhenOnDate (across a weekend). Same voice rules as above: the Urdu verb
  // agrees with تیاری, never with the teacher; the rest is subjunctive/imperative.
  lpAskBodyNextDay: {
    en: 'You planned this lesson with me {when}. If you record the class when you teach it, you will get a coaching report back — what worked, and one thing to try in the next lesson. Would you like to record it?',
    ur: 'آپ نے {when} میرے ساتھ اس سبق کی تیاری کی۔ جب یہ سبق پڑھائیں تو کلاس ریکارڈ کر لیں، آپ کو کوچنگ رپورٹ مل جائے گی — کیا اچھا رہا، اور اگلے سبق میں کیا آزمانا ہے۔ کیا یہ سبق ریکارڈ کرنا ہے؟',
  },
  lpAskBodyFirstTimeNextDay: {
    en: 'You planned this lesson with me {when}. Here is something you may not have tried: record the class on your phone when you teach it, and you will get a coaching report back — what worked, and one thing to try in the next lesson. Nobody else needs to be in the room. Would you like to start with this lesson?',
    ur: 'آپ نے {when} میرے ساتھ اس سبق کی تیاری کی۔ ایک چیز جو شاید ابھی تک نہیں آزمائی: جب یہ سبق پڑھائیں تو اپنے فون پر کلاس ریکارڈ کر لیں، اور آپ کو کوچنگ رپورٹ مل جائے گی — کیا اچھا رہا، اور اگلے سبق میں کیا آزمانا ہے۔ کمرے میں کسی اور کا ہونا ضروری نہیں۔ کیا اس سبق سے شروع کریں؟',
  },
  // {when} for the two bodies above. The date is the quiz date format
  // ("18 Sep" / "18 ستمبر"), isolated in Urdu because it opens with digits.
  lpAskWhenYesterday: { en: 'yesterday', ur: 'کل' },
  lpAskWhenOnDate: { en: 'on {date}', ur: '⁨{date}⁩ کو' },
  lpAskYes: { en: 'Record my lesson', ur: 'سبق ریکارڈ کروں' },
  lpAskNo: { en: 'Not today', ur: 'آج نہیں' },
  // v10 coaching test only: added under any of the four bodies above for a teacher whose
  // school is in the draw, the same in every group. Imperatives, and the last verb agrees
  // with تجزیہ, never with the teacher.
  lpAskRecordLine: {
    en: 'Record as usual. If you can, record the whole lesson, start to end: it gives a fuller analysis.',
    ur: 'ہمیشہ کی طرح ریکارڈ کریں۔ اگر ہو سکے تو پورا سبق، شروع سے آخر تک، ریکارڈ کریں: اس سے تجزیہ زیادہ مکمل ہوتا ہے۔',
  },
  // Sent on a tap of yes, and ALSO the copy the /menu Classroom Coaching entry
  // now uses — one door, one instruction. The old menu line asked
  // for "at least 15 minutes", which is the routing threshold, not an ask a
  // teacher can act on; 20-45 minutes is the lesson.
  lpAskYesReply: {
    en: 'Record your lesson with the WhatsApp mic — hold the mic button, slide up to lock it, and send the recording when the class ends. 20 to 45 minutes of the lesson is ideal.',
    ur: 'اپنا سبق واٹس ایپ کے مائیک سے ریکارڈ کریں — مائیک کا بٹن دبائے رکھیں، لاک کرنے کے لیے اوپر سلائیڈ کریں، اور کلاس ختم ہونے پر ریکارڈنگ بھیج دیں۔ سبق کے 20 سے 45 منٹ بہترین ہیں۔',
  },
  // The footer under the how-to clip, which is the coaching ask's video header
  // (≤ 60 code points). It claims no length: the clip is ~18 s, it said "30
  // seconds", and WhatsApp prints the real length on the video anyway.
  lpAskHowtoCaption: {
    en: 'How to record a lesson with the WhatsApp mic',
    ur: 'واٹس ایپ کے مائیک سے سبق ریکارڈ کرنے کا طریقہ',
  },
  lpAskDeclined: {
    en: 'No problem. Classroom Coaching is in the menu whenever you want it.',
    ur: 'کوئی بات نہیں۔ جب بھی چاہیں، مینو میں کلاس روم کوچنگ موجود ہے۔',
  },
  // An audio document over the 100 MB cap (audio-document-router), refused from Meta's
  // media info BEFORE it is downloaded. It names what actually happened (nothing was
  // received, nothing started) and the one thing that works: a voice-recorder file is
  // about 1 MB a minute, so only a video or an uncompressed recording gets this big.
  // {size} is "150.0"; the Urdu isolates it with its unit (LRI…PDI) so the digits and
  // "MB" keep their order inside the right-to-left line.
  audioDocumentTooLarge: {
    en: 'This file is {size} MB. A recording can be up to 100 MB, so I did not receive this one and nothing has started.\nA video or a very high-quality recording gets this big. Record the sound only, with the phone\'s voice recorder app (a 40-minute lesson is about 40 MB), and send that here as a *Document* (📎 → *Document*).',
    ur: 'یہ فائل ⁦{size} MB⁩ کی ہے۔ ریکارڈنگ زیادہ سے زیادہ ⁦100 MB⁩ کی ہو سکتی ہے، اس لیے یہ وصول نہیں ہوئی اور کچھ شروع نہیں ہوا۔\nویڈیو یا بہت اعلیٰ معیار کی ریکارڈنگ اتنی بڑی ہوتی ہے۔ فون کی وائس ریکارڈر ایپ سے صرف آواز ریکارڈ کریں (چالیس منٹ کا سبق تقریباً ⁦40 MB⁩ کا ہوتا ہے) اور اسے یہاں *Document* کے طور پر بھیجیں (📎، پھر *Document*)۔',
  },
  // The teacher said yes and then sent part of a lesson. This is NOT the generic
  // short-recording guidance: they are not answered as if they had asked a
  // question, because they did not ask one — they sent a recording they expect to
  // be coached, and the message has to say plainly that it was not.
  lpAskTooShort: {
    en: 'That recording is about {minutes} minutes, which is too short to coach — a report needs the whole lesson, 20 to 45 minutes. Record the full class and send it, and I will analyse that one. I have not analysed this recording.',
    ur: 'یہ ریکارڈنگ تقریباً \u2066{minutes}\u2069 منٹ کی ہے، جو کوچنگ کے لیے بہت مختصر ہے — رپورٹ کے لیے پورا سبق درکار ہے، 20 سے 45 منٹ۔ پوری کلاس ریکارڈ کر کے بھیجیں، اس کا تجزیہ ہو جائے گا۔ اس ریکارڈنگ کا تجزیہ نہیں کیا گیا۔',
  },

  // ─── classroom-photo offer + "send them now" (bd-8s2xb) ───────────────────
  // Say WHAT to photograph: of 84 real uploads read for bd-drg79, two-thirds were the
  // class seated at desks, which no FICO indicator can use. The board, a student's
  // work and the materials used are what the scorer can verify. Copy approved by the
  // operator 2026-09-14. Both bodies ≈285 code points (cap 1,024). The Urdu asks
  // with the subjunctive («کیا … شامل کریں؟»): «شامل کرنا چاہیں گے؟» was the
  // masculine future — it guessed the teacher is a man (operator, 24 Sep).
  //
  // Meta bill cut NC4 (N2-C06): the offer now ENDS with the instruction the Yes
  // tap used to send as its own text (coachingPhotoSendNow, same words), so the
  // Yes tap sends nothing — it keeps the 👍 every tap already gets. ≈420 (en) /
  // ≈385 (ur) code points of 1,024.
  coachingPhotoOffer: {
    en: "📸 Would you like to add up to 3 photos? The most useful ones: (1) the board with today's objective or the task, (2) a student's notebook or worksheet, (3) anything you used to explain — a drawing, object, chart or cards. A photo of the class at their desks does not help the analysis.\n\nTap Yes, then send them one at a time — board first if you have it. I'll read what's on them and use it alongside the recording.",
    ur: '📸 کیا 3 تک تصاویر بھی شامل کریں؟ سب سے مفید: (1) بورڈ جس پر آج کا مقصد یا کام لکھا ہو، (2) کسی طالبِ علم کی کاپی یا ورک شیٹ، (3) جو چیز آپ نے سمجھانے کے لیے استعمال کی — ڈرائنگ، کوئی چیز، چارٹ یا کارڈز۔ بچوں کے ڈیسک پر بیٹھے ہونے کی تصویر تجزیے میں مدد نہیں کرتی۔\n\n«ہاں» دبائیں، پھر تصاویر بھیجیں، ایک ایک کر کے — پہلے بورڈ، اگر ہو۔ میں ان میں لکھی چیزیں پڑھ کر ریکارڈنگ کے ساتھ استعمال کروں گا۔',
  },
  coachingPhotoOfferYes: { en: 'Yes', ur: 'ہاں' },
  coachingPhotoOfferNo: { en: 'No', ur: 'نہیں' },
  coachingPhotoSendNow: {
    en: "📸 Send the photos now, one at a time — board first if you have it. I'll read what's on them and use it alongside the recording.",
    ur: '📸 اب تصاویر بھیجیں، ایک ایک کر کے — پہلے بورڈ، اگر ہو۔ میں ان میں لکھی چیزیں پڑھ کر ریکارڈنگ کے ساتھ استعمال کروں گا۔',
  },

  // ─── classroom-photo receipts (Meta bill cut NC4) ──────────────────────────
  // Every photo used to get its own "📸 Photo n received. Add another?" prompt,
  // even when 2–3 arrived seconds apart (2,427 of 5,446 prompts in a week came
  // ≤30 s after the last). capture.service now debounces: one prompt per burst,
  // carrying the running count — which also carries the "n of max" that the
  // "Add another" tap used to send as text (it now gets a 📸 reaction).
  // {n}/{max} arrive as Urdu digits for 'ur' and are bidi-isolated here.
  coachingPhotoReceivedOne: {
    en: '📸 Photo {n} of {max} received. Would you like to add another photo?',
    ur: '📸 تصویر ⁦{n}⁩ از ⁦{max}⁩ موصول۔ کیا ایک اور تصویر شامل کرنی ہے؟',
  },
  coachingPhotoReceivedMany: {
    en: '📸 {n} of {max} photos received. Would you like to add another photo?',
    ur: '📸 ⁦{max}⁩ میں سے ⁦{n}⁩ تصاویر موصول۔ کیا ایک اور تصویر شامل کرنی ہے؟',
  },
  // Button titles — 11/4 (en) and 9/4 (ur) code points of 20. Ids are unchanged.
  coachingPhotoAddAnotherButton: { en: 'Add another', ur: 'مزید تصویر' },
  coachingPhotoDoneButton: { en: 'Done', ur: 'مکمل' },
  // The cap lines now OPEN the lesson-plan prompt (lp-step.service `lead`)
  // instead of going out as their own text — same words as before.
  coachingPhotoMaxReached: {
    en: '📸 Photo {n} received. Maximum reached.',
    ur: '📸 تصویر ⁦{n}⁩ موصول۔ زیادہ سے زیادہ حد پوری ہو گئی ہے۔',
  },
  coachingPhotoMaxAlready: {
    en: '📸 You can upload a maximum of {max} photos.',
    ur: '📸 زیادہ سے زیادہ ⁦{max}⁩ تصاویر بھیجی جا سکتی ہیں۔',
  },
  // A photo that raced the transcription: now a 📸 reaction on their photo. This
  // text is the fallback when the reaction cannot go out (same words as before).
  coachingPhotoHeld: {
    en: "📸 Got your classroom photo — I'll include it with your lesson analysis.",
    ur: '📸 تصویر موصول ہو گئی — میں اسے آپ کی کلاس کے تجزیے کے ساتھ شامل کر لوں گا۔',
  },

  // ─── classroom-photo "Add another" (bd-pzs9a) ───────────────────────
  // The tap re-opens the photo step, so the copy must say what state the session
  // is now in — one shared "something went wrong" line across three different
  // states is what misdirects every field report (Rule 24d). All three are
  // impersonal or imperative, so neither carries a gendered verb stem.
  // Urdu prose digits are the U+06Fx set; the caller converts, and the
  // placeholders are bidi-isolated (LRI…PDI) because a value's direction is not
  // knowable at authoring time.
  photoAddAnotherNext: {
    en: '📸 Send the next classroom photo — photo {n} of {max}.',
    ur: '📸 اگلی کلاس روم تصویر بھیجیں — تصویر ⁦{n}⁩ از ⁦{max}⁩۔',
  },
  photoAddAnotherAtMax: {
    en: '📸 That is the maximum of {max} classroom photos. Moving on to the lesson plan.',
    ur: '📸 زیادہ سے زیادہ ⁦{max}⁩ کلاس روم تصاویر بھیجی جا سکتی ہیں۔ اب سبق کے منصوبے کی طرف چلتے ہیں۔',
  },
  photoAddAnotherClosed: {
    en: '📸 This coaching session has already moved past the photo step, so another photo cannot be added to it.',
    ur: '📸 یہ کوچنگ سیشن تصویر والے مرحلے سے آگے بڑھ چکا ہے، اس لیے اس میں مزید تصویر شامل نہیں ہو سکتی۔',
  },

  // ─── feedback-uptake loop: the hero report's "last time we asked" line ────
  // {count} is the tally in words (unit names stay English by the code-switch
  // rule; the connecting words are the report's language); {target} is the
  // indicator's name. Never a score, never a percentage.
  uptakeLineAchieved: {
    en: '{count}. The bar was met.',
    ur: '{count}۔ ہدف پورا ہوا۔',
  },
  uptakeLinePartial: {
    en: '{count}. One more push reaches the bar.',
    ur: '{count}۔ ایک اور کوشش سے ہدف پورا ہو جائے گا۔',
  },
  uptakeLineNotSeen: {
    en: '{count}. Next class, a different way in.',
    ur: '{count}۔ اگلی کلاس میں ایک نیا انداز۔',
  },
  uptakeLineNotApplicable: {
    en: 'We will come back to {target} in a lesson where it applies.',
    ur: '{target} پر ہم ایسے سبق میں لوٹیں گے جہاں یہ لاگو ہو۔',
  },
  uptakeLineUnknown: {
    en: 'We could not count it this time — we will look again next lesson.',
    ur: 'اس بار ہم اسے گن نہیں سکے — اگلے سبق میں دوبارہ دیکھیں گے۔',
  },
  uptakeLineHandOver: {
    en: 'Your coach will pick this up with you in person.',
    ur: 'اب اس پر آپ کے کوچ کے ساتھ بالمشافہ بات ہوگی۔',
  },

  // Shown when a tap arrives for a session that has already been cancelled or
  // abandoned — a button sent before the cancel is still live in the chat, and
  // silence there reads as a broken bot. Names the actual state, and says the
  // recording is not lost, because that is the first thing a coach asks.
  // A tap on a coaching button whose session row no longer exists at all (not
  // cancelled — gone). Distinct from coachingSessionCancelled: that one names a
  // state the coach can act on; this one says the thing is simply not there.
  coachingSessionNotFound: {
    en: 'Sorry, I could not find that coaching session.',
    ur: 'معذرت، مجھے وہ کوچنگ سیشن نہیں ملا۔',
  },
  coachingSessionCancelled: {
    en: '\u{1F6AB} This session was cancelled, so it cannot continue. The recording is saved.',
    ur: '\u{1F6AB} یہ سیشن منسوخ ہو چکا ہے، اس لیے یہ آگے نہیں بڑھ سکتا۔ ریکارڈنگ محفوظ ہے۔',
  },

  // ─── photo-gate auto-advance: "your report is being made" (bd-gc1ge) ──────
  // Sent by the stale-session worker when a session parked at the photo /
  // lesson-plan gate is swept forward to a report. It was ONE English literal
  // with the name interpolated raw:
  //   `Hi ${notifyName}! I'm putting together your coaching report${dated} now.`
  // which greeted the 6,282 prod users with `name IS NULL` as "Hi null!" and
  // the 117 with `name = ''` as "Hi !", in English, to a notified population
  // that is 3,045-of-3,209 Urdu.
  //
  // FOUR keys, not one with an optional placeholder: resolveUx throws on a
  // missing param, and a person with no name needs a different SENTENCE rather
  // than a hole where a name goes — `firstNameOf` returns null by design, so
  // swapping in the helper alone would only turn "Hi null!" into "Hi !".
  //
  // The Urdu is impersonal ("تیار کی جا رہی ہے"), so it carries no gendered verb
  // stem for the addressee — this reaches both teachers and coaches. {name} and
  // {date} are bidi-isolated (LRI…PDI) because a Latin name or an ASCII day
  // number inside Urdu otherwise reorders the line. Report bodies, not WhatsApp
  // chrome, so the 1,024 cap applies: longest variant en 96 / ur 104 code points.
  // Meta bill cut NC5 (N2-C18) — the confirm-gate recovery. A recording left
  // unconfirmed is analysed anyway by the sweeper; it used to say so in a
  // hard-coded English line and, seconds later, the transcription job sent
  // Step 1/5 with the wait. ONE message now, in their language, carrying the same
  // wait sentence as `step1_transcribing` (word for word), and the job skips
  // Step 1/5. Passive / impersonal Urdu — nothing addresses them with a gendered verb.
  coachingConfirmGateProceeding: {
    en: "Hi {name}! I've gone ahead and started analysing your classroom recording — your report is on the way. \u{1F4CA}\n\nFor a full lesson this can take up to 15 minutes — no need to wait here, I'll message you as each step finishes.",
    ur: '⁦{name}⁩، آپ کی کلاس روم ریکارڈنگ کا تجزیہ شروع کر دیا گیا ہے — رپورٹ تیار ہو رہی ہے۔ \u{1F4CA}\n\nمکمل سبق کے لیے اس میں 15 منٹ تک لگ سکتے ہیں — یہیں انتظار کرنے کی ضرورت نہیں، ہر مرحلہ مکمل ہونے پر اطلاع دی جائے گی۔',
  },
  coachingConfirmGateProceedingNoName: {
    en: "I've gone ahead and started analysing your classroom recording — your report is on the way. \u{1F4CA}\n\nFor a full lesson this can take up to 15 minutes — no need to wait here, I'll message you as each step finishes.",
    ur: 'آپ کی کلاس روم ریکارڈنگ کا تجزیہ شروع کر دیا گیا ہے — رپورٹ تیار ہو رہی ہے۔ \u{1F4CA}\n\nمکمل سبق کے لیے اس میں 15 منٹ تک لگ سکتے ہیں — یہیں انتظار کرنے کی ضرورت نہیں، ہر مرحلہ مکمل ہونے پر اطلاع دی جائے گی۔',
  },
  coachingPhotoGateAdvancing: {
    en: "Hi {name}! I'm putting together your coaching report from your class recording now. \u{1F4CA}",
    ur: '⁦{name}⁩، آپ کی کلاس کی ریکارڈنگ سے آپ کی کوچنگ رپورٹ تیار کی جا رہی ہے۔ \u{1F4CA}',
  },
  coachingPhotoGateAdvancingNoName: {
    en: "I'm putting together your coaching report from your class recording now. \u{1F4CA}",
    ur: 'آپ کی کلاس کی ریکارڈنگ سے آپ کی کوچنگ رپورٹ تیار کی جا رہی ہے۔ \u{1F4CA}',
  },
  coachingPhotoGateAdvancingDated: {
    en: "Hi {name}! I'm putting together your coaching report from your class on {date} now. \u{1F4CA}",
    ur: '⁦{name}⁩، ⁦{date}⁩ کو ہوئی آپ کی کلاس کی ریکارڈنگ سے آپ کی کوچنگ رپورٹ تیار کی جا رہی ہے۔ \u{1F4CA}',
  },
  coachingPhotoGateAdvancingDatedNoName: {
    en: "I'm putting together your coaching report from your class on {date} now. \u{1F4CA}",
    ur: '⁦{date}⁩ کو ہوئی آپ کی کلاس کی ریکارڈنگ سے آپ کی کوچنگ رپورٹ تیار کی جا رہی ہے۔ \u{1F4CA}',
  },
  // Shown on the Settings SUCCESS screen. Previously English-only, so a teacher
  // who had just switched to Urdu was congratulated in English.
  settingsSaved: {
    en: 'Your settings have been saved.',
    ur: 'آپ کی سیٹنگز محفوظ ہو گئی ہیں۔',
  },

  settingsDetails: {
    en: 'Language: {language} | Observation: {framework}',
    ur: 'زبان: {language} | مشاہدہ: {framework}',
  },

  // ─── live calls (bd-1hae7) ────────────────────────────────────────────────
  // Sent right after we decline a call, so a teacher who rings and gets nothing
  // is not left wondering. Message bodies, not buttons or footers, so no
  // code-point cap applies — but they stay short because they arrive unbidden.
  // Feminine first person throughout (Rumi's own voice) and the آپ register.

  // Every line is in use. She rang; the phone did not ring back.
  callBusyOverflow: {
    en: "Sorry — I'm on another call right now. Send me a message here and I'll help you straight away.",
    ur: 'معذرت، میں اس وقت ایک اور کال پر ہوں۔ آپ یہاں پیغام لکھ دیں، میں فوراً مدد کروں گی۔',
  },

  // The weekly calling budget is spent. Messaging is unaffected, so say so.
  callBudgetOverflow: {
    en: "Sorry — calling isn't available just now. Message me here and I'll help you the same way.",
    ur: 'معذرت، کال اس وقت دستیاب نہیں۔ آپ یہاں پیغام لکھ دیں، میں اسی طرح مدد کروں گی۔',
  },

  // She has used her calls for today. Not a telling-off — an invitation.
  // NOTE the Urdu: addressed to the TEACHER, so the verb is a gender-neutral
  // imperative (لکھ دیں), never a gendered second person (لکھ سکتی/سکتے ہیں).
  // Cohorts are mixed-gender. Rumi's OWN voice stays feminine (موجود ہوں).
  callDailyLimitOverflow: {
    en: "That's all our calls for today. Message me here any time — I'm always available.",
    ur: 'آج کی کالیں مکمل ہو گئیں۔ آپ یہاں کسی بھی وقت پیغام لکھ دیں، میں ہمیشہ موجود ہوں۔',
  },

  /**
   * The language picker's footer. Bilingual — see languagePickerHeader below —
   * but on a HARD 60-CHARACTER BUDGET, which is why it is terse to the point of
   * being telegraphic rather than a full sentence in each language.
   *
   * The first bilingual version of this was 87 characters and Meta rejected the
   * whole message (#131009, "Footer text length invalid. Min length: 0, Max
   * length: 60"), so /language sent nothing at all. The command name appears once
   * instead of twice, and each language gets a phrase rather than a sentence.
   * tests/config/ux-strings-whatsapp-limits.test.js enforces the budget with
   * headroom, so the next edit here cannot repeat it.
   */
  languagePickerFooter: {
    en: '\u2066/language\u2069 — change anytime · کسی بھی وقت تبدیل کریں',
    ur: '\u2066/language\u2069 — کسی بھی وقت تبدیل کریں · change anytime',
  },

  /**
   * The picker's own chrome stays BILINGUAL in both slots, which looks like the
   * stapled-language bug this workstream removes but is the one place it is
   * correct: this is the screen a teacher uses when the current language is
   * wrong for her. Rendering it only in the language she is trying to leave is
   * how a picker becomes unusable. Kept here rather than inline so the choice is
   * visible and reviewable instead of buried in a request body.
   */
  languagePickerHeader: {
    en: 'Select Language / زبان منتخب کریں',
    ur: 'زبان منتخب کریں / Select Language',
  },

  languagePickerBody: {
    en: 'Choose your preferred language. I will respond in this language for all conversations.\n\nاپنی پسندیدہ زبان منتخب کریں۔ میں اسی زبان میں جواب دوں گی۔',
    ur: 'اپنی پسندیدہ زبان منتخب کریں۔ میں اسی زبان میں جواب دوں گی۔\n\nChoose your preferred language. I will respond in this language.',
  },

  /**
   * The /language picker's button and section title. Unlike its header, body
   * and footer above, these two are language-KEYED rather than bilingual: the
   * button cap is 20 code points, and a bilingual "Languages / زبانیں" lands
   * exactly on it, i.e. one word from the 131009 rejection that took this
   * command down before. The bilingual chrome above still makes the screen
   * readable whichever language she is trying to leave.
   */
  languagePickerButton: {
    en: 'Languages',
    ur: 'زبانیں',
  },

  languagePickerSectionTitle: {
    en: 'Available Languages',
    ur: 'دستیاب زبانیں',
  },

  /**
   * The /menu front door — 7,209 sends a week, every one of them in English
   * until now, to a cohort that is 99.0% Urdu.
   *
   * The body deliberately NAMES NO FEATURES. The old one listed the inventory
   * ("lesson plans, classroom coaching, reading assessments, and more"), which
   * made it a second place the inventory had to be maintained — and it is the
   * place that went stale: it kept advertising reading assessment for weeks
   * after the row was removed and while the feature could not start at all.
   * The rows are the inventory.
   *
   * Caps, measured in code points: header 60, body 1024, footer 60, button 20,
   * section title 24.
   */
  menuHeader: {
    en: "Here's what I can do",
    ur: 'میں یہ سب کر سکتی ہوں',
  },

  menuBody: {
    en: "I'm your NIETE Teaching Assistant. Pick what you'd like to do — I'll take you straight there.",
    ur: 'میں آپ کی NIETE ٹیچنگ اسسٹنٹ ہوں۔ جو کرنا چاہیں چنیں — میں سیدھا وہیں لے جاؤں گی۔',
  },

  menuFooter: {
    en: 'Tap to choose',
    ur: 'چننے کے لیے دبائیں',
  },

  menuButton: {
    en: 'See what I do',
    ur: 'فہرست دیکھیں',
  },

  menuSectionTitle: {
    en: 'My features',
    ur: 'میری خدمات',
  },

  /**
   * One row's copy, one pair of keys. The row IDS live in config/role-features
   * with the role rule; the COPY lives here, because a per-language map in a
   * config module is an unreviewed map outside the catalog — invisible to the
   * cap check and to the language audit that guards it.
   *
   * Row caps: title 24 code points, description 72.
   */
  menuRowTrainingTitle: {
    en: 'Teacher Training',
    ur: 'ٹیچر ٹریننگ',
  },

  menuRowTrainingDesc: {
    en: 'Continue your training modules and exams',
    ur: 'اپنے ٹریننگ ماڈیول اور امتحان جاری رکھیں',
  },

  menuRowLessonPlanTitle: {
    en: 'Lesson Plans',
    ur: 'لیسن پلان',
  },

  menuRowLessonPlanDesc: {
    en: 'Create detailed PDF lesson plans',
    ur: 'تفصیلی PDF لیسن پلان بنائیں',
  },

  menuRowCoachingTitle: {
    en: 'Classroom Coaching',
    ur: 'کلاس روم کوچنگ',
  },

  menuRowCoachingDesc: {
    en: 'Get teaching feedback from recordings',
    ur: 'ریکارڈنگ سے تدریس پر رائے حاصل کریں',
  },

  menuRowObserveTitle: {
    en: 'Observe a Teacher',
    ur: 'استاد کا مشاہدہ',
  },

  menuRowObserveDesc: {
    en: 'Record and score a classroom visit',
    ur: 'کلاس کے دورے کو ریکارڈ اور اسکور کریں',
  },

  menuRowOtherTitle: {
    en: 'Ask Anything',
    ur: 'کچھ بھی پوچھیں',
  },

  menuRowOtherDesc: {
    en: 'General teaching questions',
    ur: 'تدریس کے بارے میں کوئی بھی سوال',
  },

  /**
   * A tap on a row this build no longer emits. WhatsApp keeps list rows
   * tappable forever, so this is a live surface, not a theoretical one — and it
   * was the one English literal left in the dispatch.
   */
  /**
   * The ultimate text fallback, sent when the interactive list itself could not
   * be delivered. It used to be a nine-language inline map — seven of those
   * languages are not offered on this deployment and could never be selected,
   * and all nine advertised reading assessment and AI video creation, neither
   * of which can start here. Same three features as the rows, same honesty.
   */
  menuTextFallback: {
    en: "Hi! I'm your NIETE Teaching Assistant.\n\nI can help you with:\n📚 Lesson plans\n🎓 Classroom coaching\n📗 Teacher training\n\nType /menu for the full list, or just tell me what you need.",
    ur: 'السلام علیکم! میں آپ کی NIETE ٹیچنگ اسسٹنٹ ہوں۔\n\nمیں ان کاموں میں مدد کر سکتی ہوں:\n📚 لیسن پلان\n🎓 کلاس روم کوچنگ\n📗 ٹیچر ٹریننگ\n\nپوری فہرست کے لیے \u2066/menu\u2069 ٹائپ کریں، یا بتائیں کیا چاہیے۔',
  },

  /**
   * The four feature doors extracted out of text-message.handler. Their copy
   * used to sit inline beside the Flow send — an unreviewed per-language map
   * each, inside a 3,300-line handler no test can boot, so none of it was ever
   * measured against a cap or checked for a missing language.
   *
   * Caps: header 60 code points, body 1024, Flow button 20.
   */
  assessmentFlowHeader: {
    en: '📝 New assessment',
    ur: '📝 نیا پرچہ',
  },

  assessmentFlowBody: {
    en: 'Build a paper for your class — pick the grade, subject and chapter.',
    ur: 'اپنی جماعت کے لیے پرچہ بنائیں — جماعت، مضمون اور سبق منتخب کریں۔',
  },

  assessmentFlowButton: {
    en: 'Start',
    ur: 'شروع کریں',
  },

  // bd-6clakk Task 9 — the second option under the assessment door: a paper on the topics she has taught (opens the app).
  assessmentTopicsBody: {
    en: "Or make a paper on the topics you've taught.", // button is capped at 20 code points; the full phrase lives here
    ur: 'یا جو موضوعات آپ نے پڑھائے ہیں ان پر پرچہ بنائیں۔',
  },
  assessmentTopicsButton: {
    en: 'Topic paper',
    ur: 'موضوعاتی پرچہ',
  },
  // bd-pw1ccr.4 — the topic-end nudge, 14:30 PKT after she teaches a topic's last day (nudges/topic-end-nudge).
  topicNudgeBody: {
    en: 'You finished “{topic}” with Grade {grade} {subject}. Make a short paper on it?',
    ur: 'آپ نے جماعت {grade} {subject} میں “{topic}” مکمل کر لیا۔ کیا اس پر ایک مختصر پرچہ بنائیں؟',
  },
  topicNudgeButton: {
    en: 'Make my paper',
    ur: 'پرچہ بنائیں',
  },

  /**
   * bd-q3rfn (AG 1.2 item 6) — the offer sent after a paper is delivered.
   *
   * It used to say only "Want a shorter paper? … untick any questions", so a
   * review Flow that has let her change marks and wording since 6 Sep was
   * advertised as a way to delete questions: 34 of 3,839 papers had a mark
   * changed by 30 Sep. It now names all three things the Flow does.
   *
   * Caps (code points): header 60, body 1024, Flow button 20 — header and
   * button kept ≥5 under. The Urdu is impersonal ("کی جا سکتی ہے") so no
   * gendered stem for the addressee; "میں … دوں گی" is the bot's own voice, as
   * in assessmentNotReady below.
   */
  assessmentReviewOfferHeader: {
    en: '✏️ Change marks, wording or questions',
    ur: '✏️ نمبر، الفاظ یا سوال بدلیں',
  },

  assessmentReviewOfferBody: {
    en: 'You can still change this paper before you print it: change the marks '
      + 'for any question, edit its wording, or remove questions you do not want. '
      + 'Open this and I will make the paper again.',
    ur: 'پرنٹ کرنے سے پہلے اس پرچے میں تبدیلی کی جا سکتی ہے: کسی بھی سوال کے نمبر '
      + 'بدلیں، اس کے الفاظ درست کریں، یا جو سوال نہیں چاہیے انہیں ہٹا دیں۔ '
      + 'اسے کھولیں، میں پرچہ دوبارہ بنا دوں گی۔',
  },

  assessmentReviewOfferButton: {
    en: 'Edit the paper',
    ur: 'پرچہ بدلیں',
  },

  // bd-onxyu — sent instead of a feature whose app_redirect_* switch is on, at
  // most once an hour per teacher (app-redirect.service). {url} is the Play
  // Store listing and sits on its own line so the phone lays it out LTR and
  // makes it tappable. "Open" is named because a teacher who already has the
  // app lands on the listing too and has to press it herself. Gender-neutral:
  // every Urdu verb is an imperative.
  appRedirectNotice: {
    en: 'You can now do this in the NIETE app. Get it from the Play Store — or tap Open if you already have it — and sign in with your phone number:\n{url}',
    ur: 'یہ سہولت اب NIETE ایپ میں ہے۔ Play Store سے ایپ ڈاؤن لوڈ کریں — یا اگر ایپ پہلے سے موجود ہے تو Open (کھولیں) دبائیں — اور اپنے فون نمبر سے لاگ اِن کریں:\n{url}',
  },

  // bd-fmf24g.35 — the pilot's one-tap link: ONE cta_url message (body + button). Button <= 20 code points.
  // bd-fmf24g.42 — ONE short line per command, nothing she does not need (operator: "Just tell them to open the
  // app"). app-redirect.service APP_LINK_COPY picks the pair per feature; /menu, and any linkable feature without a
  // pair of its own, gets this generic one. The Urdu is the teacher app's own words (portal teacher copy.ts); every
  // verb is an imperative, so nothing assumes her gender. The generic Urdu opens with "NIETE", so it carries U+200F.
  appLinkBody: {
    en: 'Open the NIETE app.',
    ur: '\u200FNIETE ایپ کھولیں۔',
  },
  appLinkButton: { en: 'Open app', ur: 'ایپ کھولیں' },
  appLinkBodyLessonPlan: { en: 'Open your lesson plans.', ur: 'اپنے لیسن پلان کھولیں۔' },
  appLinkButtonLessonPlan: { en: 'Lesson plans', ur: 'لیسن پلان' },
  appLinkBodyAssessment: { en: 'Make a paper in the app.', ur: 'ایپ میں پرچہ بنائیں۔' },
  appLinkButtonAssessment: { en: 'Make a paper', ur: 'پرچہ بنائیں' },
  appLinkBodyCoaching: { en: 'Record your lesson in the app.', ur: 'ایپ میں اپنا سبق ریکارڈ کریں۔' },
  appLinkButtonCoaching: { en: 'Record lesson', ur: 'سبق ریکارڈ کریں' },
  // bd-c5reix — a classroom recording sent on WhatsApp is kept for the app (the link opens it attached), or it is one
  // she sent before (the link opens Digital Coaching, where its report is: coaching-messages.js duplicateRecording's voice).
  // bd-c5reix.1 (operator, 22 Oct): say it is saved and to tap the button below; the button names where it goes.
  appLinkBodyCoachingSaved: {
    en: 'Your recording is saved ✅ Tap the button below to complete your Digital Coaching.',
    ur: 'آپ کی ریکارڈنگ محفوظ ہو گئی ہے ✅ اپنی ڈیجیٹل کوچنگ مکمل کرنے کے لیے نیچے دیا گیا بٹن دبائیں۔',
  },
  appLinkButtonCoachingSaved: { en: 'Digital Coaching', ur: 'ڈیجیٹل کوچنگ' },
  appLinkBodyCoachingRepeat: {
    en: "📋 I've heard this recording before \u2014 it's the same one you sent me earlier. Its report is in the app.",
    ur: '📋 میں نے یہ ریکارڈنگ پہلے بھی سنی ہے — یہ وہی ریکارڈنگ ہے جو پہلے بھیجی گئی تھی۔ اس کی رپورٹ ایپ میں ہے۔',
  },
  appLinkButtonCoachingRepeat: { en: 'Digital Coaching', ur: 'ڈیجیٹل کوچنگ' },
  // bd-r2uzg1.18.7 (ICT sheet, DC row) — photos or a lesson plan sent on WhatsApp after she sent her lesson from the
  // recording screen (coaching/app-recording-media.service): ONE line per burst, with appLinkButtonCoachingSaved.
  // Plain: they cannot join that lesson; next time add them before Send. Never "app" (the operator: NIETE is WhatsApp
  // and the screen that opens inside it). "Send" / بھیجیں is the recording screen's own button (portal coaching copy).
  // Imperatives only, so nothing assumes her gender.
  dcMediaAfterAppRecording: {
    en: "These can't be added to the lesson you already sent. Next time, add your lesson plan and photos on the recording screen before you press Send.",
    ur: 'یہ تصاویر اور لیسن پلان پہلے سے بھیجے گئے سبق میں شامل نہیں ہو سکتے۔ اگلی بار ریکارڈنگ والی اسکرین پر ہی لیسن پلان اور تصاویر شامل کریں، پھر "بھیجیں" دبائیں۔',
  },
  appLinkBodyTraining: { en: 'Open your training.', ur: 'اپنی ٹریننگ کھولیں۔' },
  appLinkButtonTraining: { en: 'Training', ur: 'ٹریننگ' },
  appLinkBodyAttendance: { en: 'Take attendance in the app.', ur: 'ایپ میں حاضری لگائیں۔' },
  appLinkButtonAttendance: { en: 'Attendance', ur: 'حاضری' },
  appLinkBodyClasses: { en: 'Open your classes.', ur: 'اپنی کلاسیں کھولیں۔' },
  appLinkButtonClasses: { en: 'My classes', ur: 'میری کلاسیں' },
  // bd-ik5e8j.5 (queue #85) — the caption on Film 1, "How to use NIETE", sent once to a teacher on her first message
  // after howto_first_touch covers her (howto-first-touch.service). The operator's words: "This is how you use NIETE".
  // Never "app" (the operator, 11 Nov: NIETE is used through WhatsApp). Imperative, so nothing assumes her gender; the
  // Urdu opens with Urdu, so it needs no U+200F. A video caption: well under Meta's 1024 code points.
  howtoFirstTouchCaption: {
    en: 'Watch this video: how to use NIETE.',
    ur: 'یہ ویڈیو دیکھیں: NIETE استعمال کرنے کا طریقہ۔',
  },
  // bd-fmf24g.52 — the COACH app link (app-redirect.service COACH_LINKS): /menu → coach Home, /observe → the coach
  // app's Observe page. Same one-line rule. /menu keeps the /menu words; /observe uses the coach app's own tile
  // (portal coach copy: "Take observation" / مشاہدہ لیں). Imperatives only, so nothing assumes a gender; the Urdu
  // that opens with "NIETE" carries U+200F like the generic line.
  appLinkBodyCoachHome: { en: 'Open the NIETE app.', ur: '\u200FNIETE ایپ کھولیں۔' },
  appLinkButtonCoachHome: { en: 'Open app', ur: 'ایپ کھولیں' },
  appLinkBodyCoachObserve: { en: 'Take an observation in the app.', ur: 'ایپ میں مشاہدہ لیں۔' },
  appLinkButtonCoachObserve: { en: 'Take observation', ur: 'مشاہدہ لیں' },
  // bd-9652yj (queue #166, option B, the operator 18 Nov: "B works") — the coach app NUDGE (app-redirect 2f): one
  // message, a link button and a way back that she types. The words are the mockups' ("Coach app fallback"), signed off
  // with option B. The "1" is the reply she types, so it stays the digit on her keyboard (a code, not prose; the bot also
  // takes ۱). Urdu in the bot's own first person (feminine, as every NIETE observe line); WhatsApp's two Urdu words and the
  // final verb are joined with U+00A0 (the copy deck's no-break rules). Button 15 en / 14 ur code points.
  coachNudgeBodyObserve: {
    en: "Take your observation in the app.\nIf the app gives trouble, reply *1* and I'll carry on here on WhatsApp.",
    ur: 'اپنا مشاہدہ ایپ میں لیں۔\nاگر ایپ میں مسئلہ ہو تو *1* لکھ کر بھیجیں، میں یہیں واٹس\u00A0ایپ پر جاری رکھوں\u00A0گی۔',
  },
  coachNudgeBodyHome: {
    en: "Open the NIETE app.\nIf the app gives trouble, reply *1* and I'll carry on here on WhatsApp.",
    ur: '\u200FNIETE ایپ کھولیں۔\nاگر ایپ میں مسئلہ ہو تو *1* لکھ کر بھیجیں، میں یہیں واٹس\u00A0ایپ پر جاری رکھوں\u00A0گی۔',
  },
  coachNudgeButton: { en: 'Open in the app', ur: 'ایپ میں کھولیں' },
  // bd-eqkr0n (queue #203 follow-up) — a principal on the principal app asking to observe (app-redirect 2g): the coach
  // nudge's first line on its own, with its button's words. No "reply 1" sentence: the operator, 20 Nov, "we
  // can even ignore the WhatsApp one for Principals". Same words as the coach's, already reviewed, under keys of their own
  // (so the principal link needs none of the nudge's code). Imperative, so nothing assumes a gender. Body 33 en / 24 ur,
  // button 15 en / 14 ur code points.
  principalAppBodyObserve: { en: 'Take your observation in the app.', ur: 'اپنا مشاہدہ ایپ میں لیں۔' },
  principalAppButtonObserve: { en: 'Open in the app', ur: 'ایپ میں کھولیں' },
  // A coach on the portal's HITL switches asking to observe (app-redirect 2h): the app's button, then ONE reply button
  // that carries on here on WhatsApp. The operator, 24 Nov: "they should still [get] the portal link, but a button to
  // still continue thru the whatsapp just in case something breaks." A message carries a link button OR reply buttons,
  // never both, so these are two messages. The app line and its button are the reviewed nudge/principal words; the
  // WhatsApp line is the nudge's second sentence with the tap in place of "reply 1"; the WhatsApp button is the
  // portal's own "Continue on WhatsApp" (portal coach/observe/copy.ts continueOnWhatsApp). Urdu in the bot's own first
  // person (feminine), WhatsApp's two Urdu words and the final verb joined with U+00A0. Buttons 15/20 en, 14/16 ur code
  // points (Meta: 20).
  coachObserveAppBody: { en: 'Take your observation in the app.', ur: 'اپنا مشاہدہ ایپ میں لیں۔' },
  coachObserveAppButton: { en: 'Open in the app', ur: 'ایپ میں کھولیں' },
  coachObserveWhatsappBody: {
    en: "If the app gives trouble, tap below and I'll carry on here on WhatsApp.",
    ur: 'اگر ایپ میں مسئلہ ہو تو نیچے دبائیں، میں یہیں واٹس ایپ پر جاری رکھوں گی۔',
  },
  coachObserveWhatsappButton: { en: 'Continue on WhatsApp', ur: 'واٹس ایپ پر کریں' },
  // bd-s42dye.3 — a coach's /training: the coach app's Training Library. The body names it; the button is short enough for the 15-code-point headroom rule (12 en, 14 ur).
  appLinkBodyCoachTraining: { en: 'Open the Training Library.', ur: 'ٹریننگ لائبریری کھولیں۔' },
  appLinkButtonCoachTraining: { en: 'Open library', ur: 'لائبریری کھولیں' },
  // The School card (app-redirect.service openSchoolCard): a coach's /school card. One school → the line names it,
  // {school} being her own name for it (leader_schools.school_name, what My schools shows), bold, and isolated in the
  // Urdu (a Latin name with brackets would otherwise reorder inside the RTL line). No single school → My schools, the
  // coach app's menu words («میرے سکول», portal teacher copy.ts). Imperatives only, so nothing assumes a gender.
  // Buttons 4 en / 6 ur code points. The Urdu is machine-drafted: for review by a native reader.
  appLinkBodyCoachSchoolCard: {
    en: 'School card for *{school}* is ready.',
    ur: 'سکول کارڈ تیار ہے: *⁨{school}⁩*',
  },
  appLinkButtonCoachSchoolCard: { en: 'Open', ur: 'کھولیں' },
  appLinkBodyCoachSchools: {
    en: 'Pick a school in My schools to see its card.',
    ur: 'کارڈ دیکھنے کے لیے میرے سکول میں سے سکول چنیں۔',
  },
  appLinkButtonCoachSchools: { en: 'Open', ur: 'کھولیں' },
  // bd-zcgpkx, bd-a73p5m — a leader's "lesson plan": the Lesson Plans tab, where a leader reads the plans their
  // teachers get. It promises reading only: most plans there have no send button for a leader, and a Reading Hour /
  // Numeracy plan's "Send to teacher" needs FLN share, which this link does not ask for. The button carries the teacher
  // link's words (appLinkButtonLessonPlan, «لیسن پلان»); imperatives only, and the Urdu verb agrees with the plans, so
  // nothing assumes a gender. Body 40 en / 47 ur, button 12 en / 9 ur code points.
  appLinkBodyLeaderLessonPlan: {
    en: 'Read the lesson plans your teachers get.',
    ur: 'وہ لیسن پلان پڑھیں جو آپ کے اساتذہ کو ملتے ہیں۔',
  },
  appLinkButtonLeaderLessonPlan: { en: 'Lesson plans', ur: 'لیسن پلان' },
  // "jugnu" / "reading game" (handlers/jugnu-command.js). Jugnu is the children's reading game; on NIETE it is the coach
  // app's Learning Assessment («تعلیمی جائزہ», the page's own title, portal lib/assess/copy.ts), where the child plays on
  // the leader's phone. Leaders only: a teacher's Jugnu is NIETE's own children's games and never reaches these lines.
  // The link line names the page and what to do there; the refusal is a leader's (the page is theirs), in the page's
  // own notAvailable words («تعلیمی جائزہ ابھی آپ کے اکاؤنٹ پر دستیاب نہیں»); the no-link line names the actual state
  // and where to find it. Imperatives and the bot's own first person (feminine, as every NIETE line), so nothing
  // assumes the reader's gender; the child is «بچہ», as on the page. No word for a test or an exam. NIETE is isolated
  // with U+2066..2069 inside Urdu. Button 10 en / 11 ur code points (Meta: 20). The Urdu is machine-drafted, in the
  // page's reviewed words: for review by a native reader.
  appLinkBodyJugnu: {
    en: "Open Jugnu: the NIETE app's Learning Assessment. Pick a school and a grade, then hand the phone to each child in turn.",
    ur: 'جگنو کھولیں: \u2066NIETE\u2069 ایپ کا تعلیمی جائزہ۔ اسکول اور جماعت چنیں، پھر فون باری باری ہر بچے کو دیں۔',
  },
  appLinkButtonJugnu: { en: 'Open Jugnu', ur: 'جگنو کھولیں' },
  jugnuNotOnLeader: {
    en: "Jugnu, the NIETE app's Learning Assessment, isn't switched on for your account yet.",
    ur: 'جگنو، یعنی \u2066NIETE\u2069 ایپ کا تعلیمی جائزہ، ابھی آپ کے اکاؤنٹ پر دستیاب نہیں۔',
  },
  // No "just now": the link may be missing for a configuration reason (no portal address or signing key, logged at error)
  // as well as a refused send, so the line names only what is true in both.
  jugnuNoLink: {
    en: "I couldn't send the link. Open the NIETE app and tap Learning Assessment.",
    ur: 'لنک نہیں بھیج سکی۔ \u2066NIETE\u2069 ایپ کھولیں اور تعلیمی جائزہ پر ٹیپ کریں۔',
  },

  // ─── the registration Flow, v5 (bd-x7aprz.2) ──────────────────────────────
  // The screens after the first one are served by the endpoint in the language she picked on
  // the first (registration-endpoint.js screenCopy), so their words live here. Meta's caps, in
  // code points: an input label 20, a radio/checkbox label or option 30, a footer 35, a heading
  // 80 (tests/registration/bd-x7aprz2-flow-v5-json.test.js measures both languages). Imperatives
  // and noun phrases only, so nothing guesses her gender. A Latin atom inside Urdu (IMSG, EMIS,
  // NIETE, a typed search) is isolated; a placeholder is isolated with FSI…PDI.
  regFormRoleSchoolHeading: { en: 'Your role and school', ur: 'آپ کا عہدہ اور اسکول' },
  regFormRoleLabel: { en: 'Your role', ur: 'آپ کا عہدہ' },
  regFormRoleTeacher: { en: 'Teacher', ur: 'ٹیچر' },
  // The weak-skill Jugnu nudge (bd-ptl6x9.7): the greeting's name when a teacher has none on file.
  weakSkillJugnuNoName: { en: 'Teacher', ur: 'استاد' },
  regFormRolePrincipal: { en: 'Principal / Head Teacher', ur: 'پرنسپل / ہیڈ ٹیچر' },
  regFormSearchLabel: { en: 'School name or EMIS', ur: 'اسکول کا نام یا کوڈ' },
  regFormSearchHelp: {
    en: 'e.g. IMSG G-9/1, a village name or the EMIS code',
    ur: 'مثلاً ⁦IMSG G-9/1⁩، گاؤں کا نام یا ⁦EMIS⁩ کوڈ',
  },
  regFormSearchButton: { en: 'Search', ur: 'تلاش کریں' },
  regFormPickHeading: { en: 'Pick your school', ur: 'اپنا اسکول چنیں' },
  regFormPickNote: {
    en: 'Schools matching “{query}”. Not in the list? Go back and search again, or choose “My school isn’t here”.',
    ur: '«⁨{query}⁩» سے ملتے اسکول۔ فہرست میں نہیں؟ پیچھے جا کر دوبارہ تلاش کریں، یا «میرا اسکول یہاں نہیں» چنیں۔',
  },
  regFormPickNothing: {
    en: 'No school matched “{query}”. Go back and try another spelling, a village name or the EMIS code — or finish now without a school.',
    ur: '«⁨{query}⁩» سے کوئی اسکول نہیں ملا۔ پیچھے جا کر دوسرا نام، گاؤں یا ⁦EMIS⁩ کوڈ آزمائیں — یا ابھی اسکول کے بغیر مکمل کریں۔',
  },
  regFormPickLabel: { en: 'Your school', ur: 'آپ کا اسکول' },
  regFormPickNone: { en: 'My school isn’t here', ur: 'میرا اسکول یہاں نہیں' },
  regFormNext: { en: 'Next', ur: 'آگے' },

  // ─── add your school in the registration Flow, v7 (bd-d2bdah) ──────────────────────────────────────────────
  // Same rules as v5/v6 above: Meta's caps in code points (input label 20, radio/option/checkbox label 30, OptIn label 30,
  // helper 80, footer 35, heading 80), imperatives and noun phrases so nothing guesses her gender, a Latin atom inside
  // Urdu isolated with FSI..PDI. The Urdu below is a DRAFT for a native read before it reaches a teacher
  // (docs/flows/registration-flow-v7.README.md lists every string to read).
  regFormAreaLabel: { en: 'Area / sector', ur: 'علاقہ / سیکٹر' },
  regFormNameLabel: { en: 'School name', ur: 'اسکول کا نام' },
  regFormNameHelp: {
    en: 'Any spelling works. The EMIS code works too, if you know it.',
    ur: 'کوئی بھی ہجے چلیں گے۔ ⁦EMIS⁩ کوڈ معلوم ہو تو وہ بھی چلے گا۔',
  },
  regFormNotListed: { en: 'My school isn’t listed', ur: 'میرا اسکول فہرست میں نہیں' },
  regFormPickNoteV7: {
    en: 'Schools in {area} that match “{query}”. Not yours? Choose “None of these”.',
    ur: '⁨{area}⁩ کے وہ اسکول جو «⁨{query}⁩» سے ملتے ہیں۔ آپ کا نہیں؟ «ان میں نہیں» چنیں۔',
  },
  regFormPickNothingV7: {
    en: 'No school in {area} matched “{query}”. Look at all schools in {area}, or add yours.',
    ur: '⁨{area}⁩ میں «⁨{query}⁩» سے کوئی اسکول نہیں ملا۔ اس علاقے کے سب اسکول دیکھیں، یا اپنا اسکول شامل کریں۔',
  },
  regFormPickAllNote: {
    en: 'All schools in {area}. Not there? Choose “None of these”.',
    ur: '⁨{area}⁩ کے تمام اسکول۔ نہیں ملا؟ «ان میں نہیں» چنیں۔',
  },
  regFormPickBrowse: { en: 'All schools in {area}', ur: 'تمام اسکول: ⁨{area}⁩' },
  regFormPickAdd: { en: 'None of these: add my school', ur: 'ان میں نہیں: اسکول شامل کریں' },
  regFormTeacherAdded: { en: 'added by a teacher', ur: 'ٹیچر نے شامل کیا' },
  regFormBrowseHeading: { en: 'All schools in {area}', ur: 'تمام اسکول: ⁨{area}⁩' },
  regFormAddHeading: { en: 'Add your school', ur: 'اپنا اسکول شامل کریں' },
  regFormEmisLabel: { en: 'EMIS code (optional)', ur: 'کوڈ ⁦EMIS⁩ (اختیاری)' },
  regFormEmisHelp: { en: 'Skip it if you are not sure.', ur: 'یقین نہ ہو تو چھوڑ دیں۔' },
  regFormNfeAsk: { en: 'Is it a Non-formal Education (NFE) school?', ur: 'کیا یہ غیر رسمی تعلیم (⁦NFE⁩) کا اسکول ہے؟' },
  regFormNfeLabel: { en: 'NFE school?', ur: 'کیا ⁦NFE⁩ اسکول ہے؟' },
  regFormNfeYes: { en: 'Yes', ur: 'جی ہاں' },
  regFormNfeNo: { en: 'No', ur: 'نہیں' },
  regFormNfeNotSure: { en: 'Not sure', ur: 'یقین نہیں' },
  regFormAddButton: { en: 'Add school', ur: 'اسکول شامل کریں' },
  regFormDupHeading: { en: 'Already on the list?', ur: 'کیا پہلے سے فہرست میں ہے؟' },
  regFormDupBodySimilar: {
    en: 'You typed “{typed}” in {area}. A school like this is already here: {school}{by}.',
    ur: 'آپ نے ⁨{area}⁩ میں «⁨{typed}⁩» لکھا۔ ایسا اسکول پہلے سے موجود ہے: ⁨{school}⁩{by}۔',
  },
  regFormDupBodyEmis: {
    en: 'This EMIS code belongs to {school} in {area}. Is that your school?',
    ur: 'یہ ⁦EMIS⁩ کوڈ ⁨{area}⁩ کے اسکول ⁨{school}⁩ کا ہے۔ کیا یہ آپ کا اسکول ہے؟',
  },
  regFormDupBy: { en: ', added by a teacher', ur: '، جسے ایک ٹیچر نے شامل کیا' },
  regFormDupSame: { en: 'Yes, this is my school', ur: 'جی ہاں، یہی میرا اسکول ہے' },
  regFormDupDifferent: { en: 'No, mine is a different school', ur: 'نہیں، میرا اسکول مختلف ہے' },
  regFormDupWrongEmis: { en: 'No, I typed the wrong EMIS', ur: 'نہیں، ⁦EMIS⁩ غلط لکھا تھا' },
  regFormContinue: { en: 'Continue', ur: 'جاری رکھیں' },

  // The chat around it: the invite a teacher forwards, and what a colleague sees (bd-d2bdah).
  schoolInviteAdded: {
    en: 'Done. {school} ({area}) is added and your account is linked to it. Other teachers at your school? Send them this invite: they land straight on your school, no searching.',
    ur: 'ہو گیا۔ ⁨{school}⁩ (⁨{area}⁩) شامل ہو گیا اور آپ کا اکاؤنٹ اس سے جڑ گیا۔ اسکول کے دوسرے اساتذہ کو یہ دعوت بھیجیں: وہ سیدھے آپ کے اسکول پر پہنچیں گے، تلاش کی ضرورت نہیں۔',
  },
  schoolInviteShareBody: {
    en: 'Send this invite to the teachers at your school. They land straight on {school} ({area}), no searching.',
    ur: 'اپنے اسکول کے اساتذہ کو یہ دعوت بھیجیں۔ وہ سیدھے ⁨{school}⁩ (⁨{area}⁩) پر پہنچیں گے، تلاش کی ضرورت نہیں۔',
  },
  schoolInviteButton: { en: 'Invite colleagues', ur: 'ساتھیوں کو دعوت دیں' },
  schoolInviteText: {
    en: '{inviter} invited you to NIETE, the teaching assistant for ICT teachers. Join {school} ({area}): {link}',
    ur: '⁨{inviter}⁩ نے آپ کو ⁦NIETE⁩ پر بلایا ہے، آئی سی ٹی کے اساتذہ کا ٹیچنگ اسسٹنٹ۔ ⁨{school}⁩ (⁨{area}⁩) میں شامل ہوں: {link}',
  },
  schoolInviteInviterFallback: { en: 'A teacher', ur: 'ایک ٹیچر' },
  schoolJoinAsk: {
    en: '{inviter} invited you to join {school} ({area}). Is this your school?',
    ur: '⁨{inviter}⁩ نے آپ کو ⁨{school}⁩ (⁨{area}⁩) میں شامل ہونے کی دعوت دی ہے۔ کیا یہ آپ کا اسکول ہے؟',
  },
  schoolJoinYes: { en: 'Yes, join', ur: 'جی ہاں، شامل ہوں' },
  schoolJoinNo: { en: 'Different school', ur: 'دوسرا اسکول' },
  schoolJoinedRegistered: {
    en: 'Done. You are now at {school} ({area}).',
    ur: 'ہو گیا۔ اب آپ ⁨{school}⁩ (⁨{area}⁩) میں ہیں۔',
  },
  schoolJoinInvalid: {
    en: 'That invite is no longer valid. You can still pick your school in this form.',
    ur: 'یہ دعوت اب درست نہیں رہی۔ اس فارم میں اپنا اسکول چنا جا سکتا ہے۔',
  },
  schoolJoinTooMany: {
    en: 'Too many invites today. Please try again tomorrow, or send /register.',
    ur: 'آج بہت زیادہ دعوتیں استعمال ہو چکی ہیں۔ کل دوبارہ کوشش کریں، یا ⁦/register⁩ بھیجیں۔',
  },
  schoolJoinWelcomeHeader: { en: 'Welcome to NIETE', ur: '‏⁦NIETE⁩ میں خوش آمدید' },
  schoolJoinWelcomeBody: {
    en: 'Two quick steps: your name and your classes. Your school is already set.',
    ur: 'دو مختصر مرحلے: آپ کا نام اور جماعتیں۔ آپ کا اسکول پہلے سے طے ہے۔',
  },
  schoolJoinNoAck: {
    en: 'OK. You can pick or add your school any time: send /register.',
    ur: 'ٹھیک ہے۔ اسکول کسی بھی وقت چنا یا شامل کیا جا سکتا ہے: ⁦/register⁩ بھیجیں۔',
  },
  schoolInviteNone: {
    en: 'I can send an invite once your school is set. Send /register to pick or add it.',
    ur: 'اسکول طے ہونے کے بعد میں دعوت بھیج سکتی ہوں۔ اسکول چننے یا شامل کرنے کے لیے ⁦/register⁩ بھیجیں۔',
  },
  regFormTeachHeading: { en: 'Your grades and subjects', ur: 'آپ کی جماعتیں اور مضامین' },
  regFormTeachNote: {
    en: 'Pick all that apply. No class of your own? Leave these empty.',
    ur: 'جو لاگو ہوں سب چنیں۔ اپنی کوئی کلاس نہیں؟ انہیں خالی چھوڑ دیں۔',
  },
  regFormGradesLabel: { en: 'Grades', ur: 'جماعتیں' },
  regFormSubjectsLabel: { en: 'Subjects', ur: 'مضامین' },
  regFormFinish: { en: 'Finish', ur: 'مکمل کریں' },
  regFormDoneHeading: { en: 'You’re registered', ur: 'رجسٹریشن مکمل' },
  regFormDoneBody: {
    en: 'Welcome, {name}! Tap Done and I’ll send your NIETE portal link in the chat.',
    ur: 'خوش آمدید، {name}! «ٹھیک ہے» دبائیں، میں چیٹ میں آپ کا ⁦NIETE⁩ پورٹل لنک بھیج دوں گی۔',
  },
  regFormDoneButton: { en: 'Done', ur: 'ٹھیک ہے' },
  // "Is this you?" (registration v6). Only her own first name, the school she picked and at most the last two digits
  // of the other account's number. Urdu: name and school isolated with FSI..PDI, the digits (a piece of a phone number)
  // with LRI..PDI; neutral forms, agreement with اکاؤنٹ or نمبر, never with her.
  regFormItuHeading: { en: 'Is this you?', ur: 'کیا یہ آپ ہیں؟' },
  regFormItuBody: {
    en: 'There’s already an account for {name} at {school}, made with a number ending in {last2}. Is it yours? If it is, I’ll link it to this number.',
    ur: '⁨{school}⁩ میں ⁨{name}⁩ کے نام سے ایک اکاؤنٹ پہلے سے موجود ہے، جو ⁦{last2}⁩ پر ختم ہونے والے نمبر سے بنا تھا۔ کیا یہ آپ کا ہے؟ اگر ہاں، تو میں اسے اس نمبر سے جوڑ دوں گی۔',
  },
  regFormItuBodyNoDigits: {
    en: 'There’s already an account for {name} at {school}. Is it yours? If it is, I’ll link it to this number.',
    ur: '⁨{school}⁩ میں ⁨{name}⁩ کے نام سے ایک اکاؤنٹ پہلے سے موجود ہے۔ کیا یہ آپ کا ہے؟ اگر ہاں، تو میں اسے اس نمبر سے جوڑ دوں گی۔',
  },
  // bd-apnnh2.28.2: "Is this you?" about an account in use: a Yes goes to a person, so the closing sentence asks
  // for a check instead of promising a link. Same words, isolates and punctuation as regFormItuBody / NoDigits.
  regFormItuBodyCheck: {
    en: 'There’s already an account for {name} at {school}, made with a number ending in {last2}. Is it yours? If it is, I’ll ask for it to be linked to this number.',
    ur: '⁨{school}⁩ میں ⁨{name}⁩ کے نام سے ایک اکاؤنٹ پہلے سے موجود ہے، جو ⁦{last2}⁩ پر ختم ہونے والے نمبر سے بنا تھا۔ کیا یہ آپ کا ہے؟ اگر ہاں، تو میں اسے اس نمبر سے جوڑنے کی درخواست کروں گی۔',
  },
  regFormItuBodyCheckNoDigits: {
    en: 'There’s already an account for {name} at {school}. Is it yours? If it is, I’ll ask for it to be linked to this number.',
    ur: '⁨{school}⁩ میں ⁨{name}⁩ کے نام سے ایک اکاؤنٹ پہلے سے موجود ہے۔ کیا یہ آپ کا ہے؟ اگر ہاں، تو میں اسے اس نمبر سے جوڑنے کی درخواست کروں گی۔',
  },
  regFormItuLabel: { en: 'Your answer', ur: 'آپ کا جواب' },
  regFormItuYes: { en: 'Yes, it’s mine', ur: 'جی ہاں، یہ میرا ہے' },
  regFormItuNo: { en: 'No, it’s someone else’s', ur: 'نہیں، یہ کسی اور کا ہے' },
  regFormItuNotSure: { en: 'I’m not sure', ur: 'مجھے یقین نہیں' },
  // Appended to the welcome after Finish, from the SUCCESS param `identity`.
  regDoneClaimed: {
    en: 'This number is now linked to your existing account.',
    ur: 'یہ نمبر اب آپ کے پہلے والے اکاؤنٹ سے جڑ گیا ہے۔',
  },
  regDoneReview: {
    en: 'I’ve asked for that account to be checked. If it’s yours, it will be linked to this number.',
    ur: 'میں نے اس اکاؤنٹ کی جانچ کے لیے کہہ دیا ہے۔ اگر یہ آپ کا ہوا تو اسے اس نمبر سے جوڑ دیا جائے گا۔',
  },
  // Grade and subject options the class catalog (GRADE_LABELS / SUBJECT_LABELS, seeded codes)
  // does not carry; the rest come from gradeLabelFor / subjectLabelFor.
  regGradeHigherSecondary: { en: 'Higher Secondary (11-12)', ur: 'انٹر (⁦۱۱–۱۲⁩)' },
  regSubjectIslamiat: { en: 'Islamiat', ur: 'اسلامیات' },
  regSubjectPhysics: { en: 'Physics', ur: 'فزکس' },
  regSubjectChemistry: { en: 'Chemistry', ur: 'کیمسٹری' },
  regSubjectBiology: { en: 'Biology', ur: 'بیالوجی' },
  regSubjectSocialPakStudies: { en: 'Social Studies / Pak St.', ur: 'معاشرتی علوم / مطالعہ پاکستان' },
  regSubjectComputerScience: { en: 'Computer Science', ur: 'کمپیوٹر سائنس' },
  regSubjectOther: { en: 'Other', ur: 'دیگر' },
  // The chat message after she taps Done — a cta_url to the portal through the signed /go link.
  regDoneChat: {
    en: 'Thank you for registering, {name}! You’re all set. Open your NIETE portal below, or tell me what to start on.',
    ur: 'رجسٹریشن کا شکریہ، {name}! آپ تیار ہیں۔ نیچے اپنا ⁦NIETE⁩ پورٹل کھولیں، یا بتائیں کس کام سے شروع کریں۔',
  },
  regDoneChatNoLink: {
    en: 'Thank you for registering, {name}! You’re all set. Tell me what to start on.',
    ur: 'رجسٹریشن کا شکریہ، {name}! آپ تیار ہیں۔ بتائیں کس کام سے شروع کریں۔',
  },
  regDoneNoSchool: {
    en: 'Your school isn’t linked yet. Your coach can add it, and the school features open then.',
    ur: 'آپ کا اسکول ابھی منسلک نہیں ہوا۔ کوچ کے ذریعے اسے شامل کیا جا سکتا ہے، اور اسکول والی سہولتوں کے لیے یہ ضروری ہے۔',
  },
  regDonePortalButton: { en: 'Open portal', ur: 'پورٹل کھولیں' },
  regFailed: {
    en: 'Sorry, something went wrong with your registration. Please type /register to try again.',
    ur: 'معذرت، رجسٹریشن میں کچھ مسئلہ ہو گیا۔ دوبارہ کوشش کے لیے ⁦/register⁩ ٹائپ کریں۔',
  },

  assessmentNotReady: {
    en: "We're getting the assessment generator ready for you. I'll tell you the moment it's live.",
    ur: 'پرچہ بنانے والا حصہ آپ کے لیے تیار کیا جا رہا ہے۔ جیسے ہی چالو ہوا، میں بتا دوں گی۔',
  },

  studentVideosHeader: {
    en: '🎬 Student Videos',
    ur: '🎬 طلبہ کی ویڈیوز',
  },

  studentVideosBody: {
    en: 'Pick a class, subject and topic — I will send the video to your chat.',
    ur: 'اپنی کلاس، مضمون اور موضوع چنیں — میں ویڈیو آپ کی چیٹ میں بھیج دوں گی۔',
  },

  studentVideosButton: {
    en: 'Browse',
    ur: 'تلاش کریں',
  },

  classesNotAvailable: {
    en: 'Classes are not available on this number yet. Please try again later.',
    ur: 'اس نمبر پر کلاسیں ابھی دستیاب نہیں ہیں۔ براہ کرم بعد میں کوشش کریں۔',
  },

  attendanceNotAvailable: {
    en: 'Attendance is not available on this number yet. Please try again later.',
    ur: 'اس نمبر پر حاضری ابھی دستیاب نہیں ہے۔ براہ کرم بعد میں کوشش کریں۔',
  },

  attendanceHeader: {
    en: '📋 Attendance',
    ur: '📋 حاضری',
  },

  attendanceBodyTeachers: {
    en: "Mark your school's teachers — pick the day, then tap whoever is away.",
    ur: 'اپنے اسکول کے اساتذہ کی حاضری لگائیں — دن چنیں، پھر غیر حاضر افراد پر دبائیں۔',
  },

  attendanceBodyStudents: {
    en: 'Mark your class for today.',
    ur: 'آج اپنی کلاس کی حاضری لگائیں۔',
  },

  attendanceBodyPickClass: {
    en: 'Pick the class and the day, then tap whoever is away.',
    ur: 'کلاس اور دن چنیں، پھر غیر حاضر افراد پر دبائیں۔',
  },

  attendanceMarkButton: {
    en: 'Mark attendance',
    ur: 'حاضری لگائیں',
  },

  attendanceChooseClass: {
    en: 'Choose class',
    ur: 'کلاس چنیں',
  },

  attendanceYourClasses: {
    en: 'Your classes',
    ur: 'آپ کی کلاسیں',
  },

  attendanceShowingFirst: {
    en: 'Showing your first {count} classes.',
    ur: 'آپ کی پہلی {count} کلاسیں دکھائی جا رہی ہیں۔',
  },

  /**
   * bd-37lyd — the principal who is ALSO a class teacher.
   *
   * /roster can now name a principal the class teacher of a class, and its SAVED
   * screen tells the coach "the class teacher can see them in their attendance
   * now". The router sent every principal to the staff register, so that sentence
   * was false and one live principal's student marking simply stopped.
   *
   * A principal who owns no class never sees either of these — they keep
   * `attendanceBodyTeachers`' world, which is the 99% case.
   *
   * `attendanceAskMethodEither` is the tap-or-voice question with the register
   * taken OUT of it: which register it is has not been settled yet, so the
   * question cannot name one. Both options are in the body as well as on the
   * buttons — reply buttons render below the fold on some clients and a bare
   * "how?" is unanswerable there. Same rule for the register question.
   *
   * Button titles are capped at 20 CODE POINTS by WhatsApp. These sit at 11/20
   * and 8/20 in English, 11/20 and 9/20 in Urdu.
   */
  attendanceAskMethodEither: {
    en: "Taking today's attendance. How would you like to mark it "
      + '— by tapping the names, or by sending a voice note?',
    ur: 'آج کی حاضری لی جا رہی ہے۔ حاضری کیسے لگانی ہے '
      + '— ناموں پر دبا کر، یا آواز کا پیغام بھیج کر؟',
  },

  /**
   * The other two tap-or-voice bodies, lifted out of the router as English
   * literals so all THREE say the same thing in the same language. English is
   * unchanged, character for character — only the Urdu is new. Splitting them
   * would be the drift the router's own comment warns about ("giving each its
   * own copy is how the two would drift apart").
   */
  attendanceAskMethodTeacher: {
    en: "Taking today's teacher attendance. How would you like to mark it "
      + '— by tapping the names, or by sending a voice note?',
    ur: 'آج اساتذہ کی حاضری لی جا رہی ہے۔ حاضری کیسے لگانی ہے '
      + '— ناموں پر دبا کر، یا آواز کا پیغام بھیج کر؟',
  },

  attendanceAskMethodStudent: {
    en: "Taking today's class attendance. How would you like to mark it "
      + '— by tapping the names, or by sending a voice note?',
    ur: 'آج کلاس کی حاضری لی جا رہی ہے۔ حاضری کیسے لگانی ہے '
      + '— ناموں پر دبا کر، یا آواز کا پیغام بھیج کر؟',
  },

  attendanceMethodTapButton: {
    en: 'Mark by tapping',
    ur: 'دبا کر لگائیں',
  },

  attendanceMethodVoiceButton: {
    en: 'Mark by voice note',
    ur: 'آواز سے لگائیں',
  },

  attendanceAskRegister: {
    en: 'Whose register is this — your teachers, or your own class?',
    ur: 'یہ کس کا رجسٹر ہے — آپ کے اساتذہ کا، یا آپ کی اپنی کلاس کا؟',
  },

  attendanceRegisterStaffButton: {
    en: 'My teachers',
    ur: 'میرے اساتذہ',
  },

  attendanceRegisterClassButton: {
    en: 'My class',
    ur: 'میری کلاس',
  },

  attendanceClassesHeader: {
    en: '🏫 Your classes',
    ur: '🏫 آپ کی کلاسیں',
  },

  attendanceClassesButton: {
    en: 'Manage classes',
    ur: 'کلاسیں سنبھالیں',
  },

  attendanceAddStudentsHeader: {
    en: '📋 Add students',
    ur: '📋 طلبہ شامل کریں',
  },

  attendanceAddStudentsButton: {
    en: 'Add students',
    ur: 'طلبہ شامل کریں',
  },

  attendanceSetUpClass: {
    en: '{message} Send /class to set one up.',
    ur: '{message} ایک بنانے کے لیے \u2066/class\u2069 بھیجیں۔',
  },

  attendanceSomethingWrong: {
    en: 'Sorry, something went wrong with attendance. Please try again.',
    ur: 'معذرت، حاضری میں کچھ مسئلہ ہو گیا۔ براہ کرم دوبارہ کوشش کریں۔',
  },

  /**
   * The rows added when the menu became the front door for every live feature.
   * Ordered by measured seven-day demand, per the approved design: roster 814,
   * attendance 1,771, classes 843, assessment 294, quiz 121, videos 100.
   *
   * Row caps: title 24 code points, description 72.
   */
  menuRowAttendanceTitle: {
    en: 'Attendance',
    ur: 'حاضری',
  },

  menuRowAttendanceDesc: {
    en: "Mark today's roll call for your class",
    ur: 'آج اپنی کلاس کی حاضری لگائیں',
  },

  /** A principal's attendance is STAFF attendance — the router already knows. */
  menuRowStaffAttendanceTitle: {
    en: 'Staff Attendance',
    ur: 'عملے کی حاضری',
  },

  menuRowStaffAttendanceDesc: {
    en: "Mark today's teacher attendance",
    ur: 'آج اساتذہ کی حاضری لگائیں',
  },

  menuRowClassesTitle: {
    en: 'My Classes',
    ur: 'میری کلاسیں',
  },

  menuRowClassesDesc: {
    en: 'See the classes you teach, or add one',
    ur: 'آپ کی کلاسیں دیکھیں یا نئی شامل کریں',
  },

  menuRowQuizTitle: {
    en: 'Quiz My Class',
    ur: 'کلاس کا کوئز',
  },

  menuRowQuizDesc: {
    en: 'Make a quiz from a lesson you recorded',
    ur: 'ریکارڈ کیے سبق سے کوئز بنائیں',
  },

  menuRowAssessmentTitle: {
    en: 'Test Paper',
    ur: 'پرچہ بنائیں',
  },

  menuRowAssessmentDesc: {
    en: 'Build a paper for your grade and chapter',
    ur: 'اپنی جماعت اور سبق کا پرچہ تیار کریں',
  },

  menuRowVideosTitle: {
    en: 'Student Videos',
    ur: 'طلبہ کی ویڈیوز',
  },

  menuRowVideosDesc: {
    en: 'Send a ready-made lesson video to your class',
    ur: 'تیار سبق ویڈیو اپنی کلاس کو بھیجیں',
  },

  menuRowLanguageTitle: {
    en: 'Change Language',
    ur: 'زبان تبدیل کریں',
  },

  menuRowLanguageDesc: {
    en: 'Switch between Urdu and English',
    ur: 'اردو اور انگریزی میں تبدیل کریں',
  },

  menuRowRosterTitle: {
    en: 'Class Roster',
    ur: 'کلاس رجسٹر',
  },

  menuRowRosterDesc: {
    en: 'Photograph a register to build a student list',
    ur: 'رجسٹر کی تصویر سے طلبہ کی فہرست بنائیں',
  },

  /**
   * A scrollback tap on a row this deployment cannot serve. WhatsApp keeps list
   * rows tappable forever, so every row that can be hidden by a presence gate
   * needs an honest answer for the day after it is hidden — the alternative is
   * a Flow send with `flowId: undefined`, which is exactly what cost reading
   * assessment 57 failures in 20 days.
   */
  featureNotAvailableHere: {
    en: 'That one is not switched on here yet. Type /menu to see what is ready now.',
    ur: 'یہ سہولت یہاں ابھی چالو نہیں ہے۔ جو ابھی دستیاب ہے دیکھنے کے لیے \u2066/menu\u2069 ٹائپ کریں۔',
  },

  // The class-roster door's copy is defined ONCE, further up this file
  // (rosterRoleRefusal + rosterFlowHeader/Body/Footer/Button + rosterFlowFailed).
  // Two PRs extracted /roster in parallel and each brought its own catalogue
  // block; a second definition here would be a duplicate object key, where the
  // later one silently wins and the earlier one is dead. Merge resolution
  // 2026-09-15: one definition.

  rosterLeadersOnly: {
    en: 'Building a class roster is for coaches and school leaders.',
    ur: 'کلاس رجسٹر بنانا کوچز اور اسکول سربراہان کے لیے ہے۔',
  },

  /**
   * bd-37lyd — the /roster SAVED screen, which used to be four English literals
   * concatenated in the endpoint.
   *
   * `rosterSavedOnRoster` reports the STORED count, re-read from
   * `class_enrollments`, not `added + skipped`: that sum counted a skipped line as
   * saved, and a 13 Sep save told a coach 36 children when 35 were stored.
   *
   * The skipped sentence is FOUR keys because English needs the number and the
   * class's age. A line skipped on a class this save CREATED was not stored at
   * all; a line skipped on a re-scan is a child who was already enrolled. One
   * shared sentence for two different states is how the field report arrived
   * pointing at the wrong layer. Urdu is gender-neutral by construction (passive,
   * no verb stem agreeing with the addressee), and the digits are the Urdu set.
   */
  rosterSavedOnRoster: {
    en: '{count} students are on the roster.',
    ur: 'اس وقت فہرست میں ⁦{count}⁩ طلبہ ہیں۔',
  },

  rosterSavedNotSavedOne: {
    en: '{count} line was not saved.',
    ur: 'ایک سطر محفوظ نہیں ہوئی۔',
  },

  rosterSavedNotSavedMany: {
    en: '{count} lines were not saved.',
    ur: '⁦{count}⁩ سطریں محفوظ نہیں ہوئیں۔',
  },

  rosterSavedAlreadyThereOne: {
    en: '{count} was already there.',
    ur: 'ایک پہلے ہی فہرست میں تھا۔',
  },

  rosterSavedAlreadyThereMany: {
    en: '{count} were already there.',
    ur: '⁦{count}⁩ پہلے ہی فہرست میں تھے۔',
  },

  rosterSavedTeacherNamed: {
    en: 'The class teacher can see them in their attendance now.',
    ur: 'یہ بچے اب کلاس ٹیچر کی حاضری کی فہرست میں شامل ہیں۔',
  },

  rosterSavedNoTeacher: {
    en: 'No class teacher was named, so nobody can mark attendance for these children.'
      + ' Scan this class again and name one.',
    ur: 'کوئی کلاس ٹیچر مقرر نہیں ہوا، اس لیے ان بچوں کی حاضری کوئی نہیں لگا سکتا۔'
      + ' اس کلاس کو دوبارہ اسکین کریں اور کلاس ٹیچر مقرر کریں۔',
  },

  rosterCoverageComplete: {
    en: 'All 5 grades are scanned at this school — it is complete. Thank you.',
    ur: 'اس اسکول کی پانچوں جماعتیں اسکین ہو چکی ہیں — کام مکمل ہے۔ شکریہ۔',
  },

  rosterCoverageRemaining: {
    en: 'Now {count} of 5 grades scanned at this school — {missing} remaining.',
    ur: 'اس اسکول میں پانچ میں سے ⁦{count}⁩ جماعتیں اسکین ہو چکی ہیں — ⁦{missing}⁩ باقی ہیں۔',
  },

  menuUnknownOption: {
    en: "I didn't recognise that option. Type /menu to see the list again.",
    ur: 'یہ آپشن پہچانا نہیں گیا۔ فہرست دوبارہ دیکھنے کے لیے \u2066/menu\u2069 ٹائپ کریں۔',
  },

  // bd-xw56ed — she asked for a feature, but the classifier could not tell which one. The menu
  // (the app's Home, or the WhatsApp list) follows this line as its own message.
  menuMatchUnsure: {
    en: "I'm not sure which feature you meant, so here is the full menu. Pick the one you need.",
    ur: 'یہ واضح نہیں ہوا کہ آپ کو کون سی سہولت چاہیے، اس لیے پوری فہرست حاضر ہے۔ جو چاہیے وہ چن لیں۔',
  },

  menuError: {
    en: 'Something went wrong there. Type /menu to try again.',
    ur: 'کچھ مسئلہ ہو گیا۔ دوبارہ کوشش کے لیے \u2066/menu\u2069 ٹائپ کریں۔',
  },

  /**
   * LP v8 delivery (K-5 corpus, staging feedback round 1). The ack
   * exists because presign + Meta's document fetch take several seconds AFTER
   * the Flow has already closed — that silence read as a failed request on the
   * operator's device test. Urdu is gender-neutral by construction: passive
   * voice throughout, no verb stem agreeing with the addressee.
   */
  lpV8Preparing: {
    en: '📄 Preparing your lesson plan — it will be with you in a moment…',
    ur: '📄 آپ کا سبق کا منصوبہ تیار کیا جا رہا ہے — بس ایک لمحہ…',
  },

  lpV8StillPreparing: {
    en: 'That lesson plan is still being prepared — try again shortly.',
    ur: 'یہ سبق کا منصوبہ ابھی تیاری میں ہے — تھوڑی دیر بعد دوبارہ کوشش کریں۔',
  },

  // ── 6-12 lesson plans, written at the moment she asks ────────────────────
  //
  // A 6-12 lesson is authored on the first request, not looked up: the wait is
  // real, and every one of these strings exists so that no part of it is silent.
  //
  // HOW LONG — ONE CONSTANT, measured rather than guessed. See LP612_ETA above.
  //
  // The estimate was removed for a while because the number in the copy (five to six minutes) had
  // been measured against a slower lane and was wrong for Urdu by about three minutes; a number
  // that is wrong is worse than no number. Targeted revision then landed, the lane got fast enough
  // that an honest band exists, and the operator asked for the estimate back (2026-09-06). It is a
  // constant now, not four hand-typed phrases, so the next move of the lane is a one-line change.
  //
  // A SECOND request for the same lesson is served from R2 in about a second and sends no
  // interstitial at all (lp612-serving.service.js answers a cache hit by delivering the file
  // directly). Nobody reads these strings on a fast path, so they can quote the slow band plainly —
  // and saying "brand-new" is what stops it reading as the price of every lesson.
  //
  // The Urdu is deliberately gender-agnostic in the second person — imperatives
  // and impersonal constructions, never `رہی ہوں گی` / `رہے ہوں گے` — because
  // the cohort is mixed and the bot cannot know.

  lp612Preparing: {
    en: `📄 Writing your lesson plan now — a brand-new lesson takes ${LP612_ETA.en}. I will send it here as soon as it is ready.`,
    ur: `📄 آپ کا سبق کا منصوبہ ابھی تیار کیا جا رہا ہے — نئے سبق میں ${LP612_ETA.ur} لگتے ہیں۔ تیار ہوتے ہی یہیں بھیج دیا جائے گا۔`,
  },

  lp612StillWorking: {
    en: 'Still working on that lesson plan — a few more minutes. It will arrive here.',
    ur: 'سبق کا منصوبہ ابھی تیار ہو رہا ہے — کچھ اور منٹ لگیں گے۔ یہیں موصول ہو جائے گا۔',
  },

  lp612AlreadyPreparing: {
    en: 'That lesson plan is already being written — I will send it here as soon as it is ready.',
    ur: 'یہ سبق کا منصوبہ پہلے ہی تیار ہو رہا ہے — تیار ہوتے ہی یہیں بھیج دیا جائے گا۔',
  },

  // A run that was killed mid-flight — almost always a deploy restarting the worker — gets its
  // OWN sentence. It is deliberately not lp612AlreadyPreparing: saying "already being written"
  // about a run that is never coming back is precisely what made this failure invisible on
  // staging, and it is what rule 24(d) is about. She does not need to know what a worker is;
  // she needs to know it stopped, it has restarted, and she does not have to do anything.
  lp612Restarted: {
    en: `📄 That lesson stopped partway through, so I have started it again. It takes ${LP612_ETA.en} and will arrive here.`,
    ur: `📄 وہ سبق درمیان میں رک گیا تھا، اس لیے دوبارہ شروع کر دیا گیا ہے۔ اس میں ${LP612_ETA.ur} لگتے ہیں اور یہیں موصول ہو جائے گا۔`,
  },

  // A lesson whose page range is over the cap will fail identically on every retry, so it must
  // NOT get lp612Failed's "tap it again in a few minutes" — that invites her to wait and tap for
  // ever on something that can never succeed. Rule 24(d): the copy names the actual state, and
  // points at the thing that WILL work (the shorter rows in the same chapter).
  lp612TooLong: {
    en: 'That lesson covers too many pages for me to plan in one go. Open the chapter and pick one of the shorter lessons — those I can write for you now.',
    ur: 'یہ سبق اتنے زیادہ صفحات پر پھیلا ہوا ہے کہ ایک ساتھ منصوبہ نہیں بن سکتا۔ باب کھول کر کوئی چھوٹا سبق منتخب کریں — وہ ابھی تیار کر دیا جائے گا۔',
  },

  // ── bd-oak77.14: a lesson that ARRIVES imperfect, and one that cannot be drawn ──
  //
  // Rule 24(d), the same lesson `lp612TooLong` and `lp612OverlayDropped` were each written for:
  // one shared sentence across distinct states misdirects the teacher and every field report
  // after her. On 2026-09-06 the first Urdu tap on production died on `FIGURE TOO SMALL` — a
  // diagram label 0.25px under a legibility floor — and she was sent `lp612Failed`, the same
  // sentence an author timeout, a stranded worker and a missing page-truth all produce. The
  // lesson had in fact been finished: 17 complete pages were on disk. She re-typed "Lesson plan"
  // 43 seconds later.
  //
  // APPENDED to `lp612Caption` on a document send, exactly like `lp612OverlayDropped`, so it is
  // charged against body.text (1024) and not the 60-code-point footer. Measured in CODE POINTS.
  //
  // Three things it does and one it must not:
  //   * name the state at the level she can act on — something on the page looks tight;
  //   * say plainly that NOTHING IS MISSING, because nothing is: the never-fail policy delivers
  //     only documents that are WHOLE (a truncated PDF still fails), and copy that hinted at loss
  //     would send her hunting for content that is on the page;
  //   * give her the one action worth taking — a glance before she prints;
  //   * and it must NOT apologise or promise a retry. There is nothing for her to redo; the
  //     lesson is in her hand.
  //
  // ONE sentence for every degraded class rather than one per class, deliberately. The classes
  // (`figure`, `page`) differ in what an ENGINEER should look at — which is why they ride on
  // `lp612.deliver.degraded` — but they do not differ in anything she would do differently, and a
  // second column on the row would be needed to tell them apart on a cache hit.
  //
  // Urdu voice: every verb agrees with a NOUN (حصہ, خاکہ, صفحہ) or is an imperative, never with
  // the teacher, so a mixed-gender cohort is addressed correctly.
  lp612RenderDegraded: {
    en: 'One part of this lesson did not lay out perfectly — a diagram or a page may look tight. '
      + 'Nothing is missing; give it a quick look before you print.',
    ur: '\u0627\u0633 \u0633\u0628\u0642 \u06A9\u0627 \u0627\u06CC\u06A9 \u062D\u0635\u06C1 \u062A\u0631\u062A\u06CC\u0628 \u0645\u06CC\u06BA \u067E\u0648\u0631\u06CC \u0637\u0631\u062D \u0646\u06C1\u06CC\u06BA \u0628\u06CC\u0679\u06BE\u0627 \u2014 \u06A9\u0648\u0626\u06CC \u062E\u0627\u06A9\u06C1 \u06CC\u0627 \u0635\u0641\u062D\u06C1 \u0630\u0631\u0627 \u0628\u06BE\u0631\u0627 \u06C1\u0648\u0627 \u0644\u06AF \u0633\u06A9\u062A\u0627 \u06C1\u06D2\u06D4 \u06A9\u0686\u06BE \u06A9\u0645 \u0646\u06C1\u06CC\u06BA \u06C1\u0648\u0627\u061B \u0686\u06BE\u0627\u067E\u0646\u06D2 \u0633\u06D2 \u067E\u06C1\u0644\u06D2 \u0627\u06CC\u06A9 \u0646\u0638\u0631 \u062F\u06CC\u06A9\u06BE \u0644\u06CC\u06BA\u06D4',
  },

  // The failures the never-fail policy does NOT absorb: the pages could not be laid out at all —
  // a renderer that would not start, a document the schema refused, or a PDF that came out with
  // pages of the lesson MISSING from the file. That last one is the reason this string exists
  // rather than a wider policy: sending her a plan that just ends is worse than sending nothing.
  //
  // It is NOT `lp612Failed`. "I could not finish" is true of a timeout and false here — the
  // lesson was written, and saying so is what stops a field report reading as "the model failed"
  // when the renderer did. It promises a FRESH attempt rather than "I will try once more",
  // because that is what a re-tap does: this row is `failed`, so the next tap re-authors.
  lp612Unrenderable: {
    en: 'That lesson was written, but its pages did not come out right — I will not send you a '
      + 'broken copy. Tap it again and I will lay it out fresh.',
    ur: '\u06CC\u06C1 \u0633\u0628\u0642 \u0644\u06A9\u06BE\u0627 \u062A\u0648 \u06AF\u06CC\u0627\u060C \u0645\u06AF\u0631 \u0627\u0633 \u06A9\u06D2 \u0635\u0641\u062D\u0627\u062A \u062F\u0631\u0633\u062A \u0646\u06C1\u06CC\u06BA \u0628\u0646 \u0633\u06A9\u06D2 \u2014 \u0627\u062F\u06BE\u0648\u0631\u0627 \u0646\u0633\u062E\u06C1 \u0628\u06BE\u06CC\u062C\u0646\u0627 \u0645\u0646\u0627\u0633\u0628 \u0646\u06C1\u06CC\u06BA\u06D4 \u062F\u0648\u0628\u0627\u0631\u06C1 \u0627\u0633\u06CC \u0633\u0628\u0642 \u067E\u0631 \u0679\u06CC\u067E \u06A9\u0631\u06CC\u06BA\u060C \u0646\u06CC\u0627 \u0646\u0633\u062E\u06C1 \u062A\u06CC\u0627\u0631 \u06A9\u06CC\u0627 \u062C\u0627\u0626\u06D2 \u06AF\u0627\u06D4',
  },

  // Never a silent failure. She is told it failed, and told exactly what to do.
  lp612Failed: {
    en: 'I could not finish that lesson plan this time. Please tap it again in a few minutes and I will try once more.',
    ur: 'اس بار سبق کا منصوبہ مکمل نہیں ہو سکا۔ چند منٹ بعد دوبارہ اسی سبق پر ٹیپ کریں، دوبارہ کوشش کی جائے گی۔',
  },

  // The operator's hold on religious content. Phrased as "not yet", because
  // that is what it is — a review is pending, not a refusal.
  lp612Held: {
    en: 'Lesson plans for this subject are still being reviewed, so I cannot share them yet. Everything else is ready to use.',
    ur: 'اس مضمون کے سبق کے منصوبے ابھی نظرثانی کے مرحلے میں ہیں، اس لیے فی الحال دستیاب نہیں۔ باقی تمام مضامین حاضر ہیں۔',
  },

  lp612NotFound: {
    en: 'I could not find that lesson. Open the lesson plan menu and choose it again.',
    ur: 'یہ سبق نہیں مل سکا۔ سبق کے منصوبے کا مینو کھول کر دوبارہ منتخب کریں۔',
  },

  // ── the edit lane's honest refusals ──────────────────────────────────────
  //
  // The 12-cell spike (bd-6pxpk) measured why these have to exist. Asked to "write me an exam
  // paper for this whole chapter", the revision ladder could not produce one — lp_doc has
  // nowhere to put an exam paper — so it added a single question to the existing exam bank and
  // said nothing. Every gate passed. She would have received her lesson back, subtly different,
  // with no idea her request had not been understood.
  //
  // The schema stops the harm; only copy can stop the confusion. Both strings therefore do the
  // same three things: name what CAN be changed, state plainly that her lesson is unchanged, and
  // leave her a next move. Neither apologises for a limit it can do nothing about.
  //
  // Voice: Rumi speaks of herself in the feminine («سکتی ہوں»), but never conjugates the TEACHER
  // — «بتائیں» and «پوچھ لیں» are imperatives, so a mixed-gender cohort is addressed correctly.
  lp612EditOutOfScope: {
    en: 'I can change parts of a lesson I have already sent you — shorten a section, add an '
      + 'activity, swap an example. What you asked for is a different thing, so your lesson is '
      + 'unchanged. Tell me which part to change and I will do it.',
    ur: 'میں بھیجے گئے سبق کے حصے بدل سکتی ہوں — کوئی حصہ مختصر کرنا، سرگرمی شامل کرنا، مثال بدلنا۔ '
      + 'آپ نے جو مانگا وہ اس سے الگ کام ہے، اس لیے آپ کا سبق ویسا ہی ہے۔ بتائیں کون سا حصہ بدلنا ہے۔',
  },

  // The flag-off branch. It is NOT lp612EditOutOfScope: she asked for something this feature will
  // do, and telling her it is out of scope would be a lie she would reasonably repeat. It is also
  // not lp612Failed — nothing failed. Rule 24(d): distinct state, distinct sentence.
  lp612EditNotYet: {
    en: 'I cannot change a lesson yet — that is being built. Your lesson is unchanged. Ask me '
      + 'anything about it in the meantime and I will help.',
    ur: 'سبق میں تبدیلی کی سہولت ابھی دستیاب نہیں — اس پر کام ہو رہا ہے۔ آپ کا سبق ویسا ہی ہے۔ '
      + 'اس دوران سبق کے بارے میں کچھ بھی پوچھ لیں، میں مدد کروں گی۔',
  },

  // The last thing the Flow itself says, on the terminal SUCCESS screen, before
  // she closes it and goes back to the chat.
  //
  // It used to be a hardcoded English sentence in the endpoint ending "check
  // this chat in a moment" — the same two-minute optimism as the ack, in the one
  // place she reads FIRST, and English regardless of her preference. It points
  // at the chat now and deliberately quotes no duration: the screen's own static
  // body still reads "the PDF arrives in a few seconds" (true for the K-5 lane
  // it is shared with, and only changeable by republishing the Flow), so a
  // number here would argue with the line directly beneath it. The estimate
  // belongs in the chat ack, where nothing contradicts it.
  // bd-iceyyu — "Make my own" on the lesson-plan Flow (lp612-own-offer.js). Copy signed off by the product reviewer
  // (docs/reviews/bd-iceyyu-make-my-own-bot-handoff.md). Row: title ≤30, description ≤20, metadata ≤80 code points.
  // The row speaks the BOOK's language (like the lesson rows under it); the Flow line and the chat message, hers.
  lpOwnRowTitle: { en: 'Make my own', ur: 'اپنا پلان بنائیں' },
  lpOwnRowDesc: { en: '5 questions · 1 min', ur: '۵ سوال · ایک منٹ' },
  lpOwnRowMeta: { en: 'Your plan, made for your class', ur: 'آپ کی کلاس کے لیے آپ کا اپنا پلان' },
  lpOwnFlowAck: { en: 'Done. Tap the button in the chat to start.', ur: 'ہو گیا۔ شروع کرنے کے لیے چیٹ میں بٹن دبائیں۔' },
  lpOwnLinkBody: {
    en: 'Make your own plan for this chapter. 5 quick taps, about a minute. Link works for 7 days.',
    ur: 'اس باب کا اپنا پلان بنائیں۔ ۵ آسان سوال، تقریباً ایک منٹ۔ لنک ۷ دن چلے گا۔',
  },
  lpOwnLinkButton: { en: 'Make my own', ur: 'اپنا پلان بنائیں' },
  lpOwnUnavailable: { en: 'Make my own is not available right now.', ur: 'اپنا پلان بنانا ابھی دستیاب نہیں۔' },

  lp612FlowAck: {
    en: 'Your lesson plan is being written now — I will send it to this chat as soon as it is ready.',
    ur: 'آپ کا سبق کا منصوبہ ابھی تیار کیا جا رہا ہے — تیار ہوتے ہی اسی چیٹ میں بھیج دیا جائے گا۔',
  },

  // bd-rj6w0n.14.4 — a Gilgit-Baltistan teacher's lesson-plan menu covers Grades 1-5 only; a stale or
  // tampered grade outside that range is refused with this Flow error line.
  lp612GbGradeOnly: {
    en: 'Lesson plans here are for Grades 1-5. Please pick one of those classes.',
    ur: 'یہاں سبق کے منصوبے جماعت ⁦1-5⁩ کے لیے ہیں۔ براہِ کرم انہی میں سے کوئی جماعت چنیں۔',
  },
  // bd-rj6w0n.14.5 — a GB book whose plans are not ready yet: the row label (Flow description, cap 20)
  // and the refusal when it is tapped.
  lp612GbComingSoon: {
    en: 'Coming Soon',
    ur: 'جلد آ رہا ہے',
  },
  lp612GbComingSoonTap: {
    en: 'Lesson plans for this book are coming soon. Please pick another book for now.',
    ur: 'اس کتاب کے سبق کے منصوبے جلد آ رہے ہیں۔ فی الحال براہِ کرم کوئی اور کتاب چنیں۔',
  },

  // Sent with the PDF. {topic} is the book's own subtopic wording.
  //
  // The Urdu line wraps {subject} and {pages} in LRI…PDI (U+2066/U+2069)
  // ISOLATES, in the catalog string itself. Without them a page RANGE after an
  // Urdu word paints reversed — «صفحات 7-8» renders «8-7» — because UAX#9 W2
  // reclassifies digits after an Arabic-class letter, W4 only re-joins
  // EUROPEAN numbers across a hyphen, and N1 then orders the two halves RTL.
  // The placeholder is isolated rather than the value because the value's bidi
  // class is unknowable at authoring time (language-protocol §9 rule 8).
  // bd-rj6w0n.14.7: a GB card. No pages line: imported GB segments may carry page 0.
  lp612GbCaption: {
    en: '{topic}\nGrade {grade} · {subject}',
    ur: '{topic}\nجماعت {grade} · ⁦{subject}⁩',
  },
  lp612WrongCurriculum: {
    en: "This lesson plan is not part of your school's books. Please pick a lesson from the menu again.",
    ur: 'یہ سبق کا منصوبہ آپ کے اسکول کی کتابوں میں شامل نہیں۔ براہِ کرم مینو سے دوبارہ سبق چنیں۔',
  },

  lp612Caption: {
    en: '{topic}\nGrade {grade} · {subject} · pages {pages}',
    ur: '{topic}\nجماعت {grade} · ⁦{subject}⁩ · صفحات ⁦{pages}⁩',
  },

  // Appended to the Urdu caption when the document is an English-medium book
  // whose ur_overlay did not survive: what she receives is an
  // essentially-English document in RTL chrome, and saying so beats a silent
  // fallback (rule 24(c)/(d)). English variant exists so the catalog is never
  // a partial map (language-protocol §6.3); the line itself is only ever
  // APPENDED on Urdu deliveries.
  //
  // REWRITTEN 2026-09-05 (bd-vnyuw). It used to read "instructions partly in
  // Urdu" — which was never true of a single delivery. Every one of the six
  // overlay-dropped lessons on staging was English END TO END; the only Urdu on
  // the page was the template's own headings. "Partly" told a teacher the
  // translation was thin when it was absent, so the field reports that came back
  // read as a quality complaint rather than as a broken toggle, and rule 24(d)
  // is exactly that: failure copy that does not name the actual state misdirects
  // every report and every engineer who reads them.
  //
  // Three things it must do and one it must not:
  //   • name the state — the Urdu version is MISSING, not thin;
  //   • say the lesson is still whole, because it is: the overlay swaps strings
  //     on a complete document and nothing is lost when it is absent;
  //   • carry no blame and no jargon — "overlay" is our word, not hers.
  //   • promise NO retry SHE MUST PERFORM. The render is cached on (segment,
  //     lang, template_version) and every cache hit re-serves this same file, so
  //     "ask again" is a lie until that row is re-authored. Saying the Urdu is
  //     being prepared is not the same promise: it is a statement about the
  //     lesson, not an instruction she can follow and be let down by.
  //
  // REWRITTEN AGAIN 2026-09-05 (bd-zle0u), because the STATE changed. The first
  // rewrite described a translation that had been attempted and lost — "did not
  // come through". That was accurate for bd-vnyuw. It is not accurate now: the
  // overlay is DEFERRED to a pass that runs after the lesson is accepted, so
  // nothing was attempted and nothing was lost, and "did not come through" would
  // read as a fault where there is none. Rule 24(d) cuts both ways — copy that
  // over-states a failure misdirects a field report exactly as copy that
  // under-states one does. What she needs is the present tense: this copy is
  // English, the Urdu is being prepared.
  //
  // Urdu voice: every verb agrees with a NOUN (ترجمہ, نسخہ) or with US (ہم),
  // never with the teacher, so a mixed-gender cohort is addressed correctly.
  //
  // Caps (language-protocol §3): this line is APPENDED to `lp612Caption` on a
  // document send, so it is charged against body.text (1024), not the 60-code-point
  // footer. Measured in CODE POINTS — en 104, ur 91.
  lp612OverlayDropped: {
    en: 'This copy is in English. The Urdu version of this lesson is still being prepared '
      + '— we are working on it.',
    ur: 'یہ نسخہ انگریزی میں ہے۔ اس سبق کا اردو ترجمہ ابھی تیار ہو رہا ہے — ہم اس پر کام کر رہے ہیں۔',
  },

  // ── the 6-12 post-delivery survey (bd-86ivw) ─────────────────────────────
  //
  // The only signal the lane cannot generate for itself. Every gate in it — schema, canon lint,
  // the render page caps — measures the DOCUMENT; none of them can tell us a teacher would
  // actually teach from it. Sent once, a short while after the PDF lands, as two buttons.
  //
  // Caps, in CODE POINTS: button 20, body 1024. An emoji is one code point and roughly two
  // columns on her screen, so the button titles stay short in both languages. An over-cap title
  // is not truncated by Meta — the whole message is REJECTED (#131009) and the survey silently
  // never appears. tests/lp612/honest-eta.test.js pins all six.
  //
  // Urdu voice: Rumi speaks of herself in the feminine («سمجھ گئی»), and every verb aimed at the
  // teacher agrees with a NOUN rather than with her — «منصوبہ … رہا», «چیز … آئی» — so a
  // mixed-gender cohort is addressed correctly without stilted phrasing.
  lp612FeedbackAsk: {
    en: 'Was that lesson plan useful for your class?',
    ur: 'کیا یہ سبق کا منصوبہ آپ کی کلاس کے لیے مفید رہا؟',
  },
  lp612FeedbackYes: {
    en: '👍 Yes',
    ur: '👍 ہاں',
  },
  lp612FeedbackNo: {
    en: '👎 No',
    ur: '👎 نہیں',
  },
  // ── LP survey receipts (K-5) — Meta bill cut NL1 / FX1 (bd-w2daa.22) ─────
  // The receipt for a survey tap / usage answer / typed reason is a 🙏 reaction on
  // the teacher's own message. These are the original texts, word for word, sent
  // ONLY when that reaction cannot go out (no wamid, or Meta refused it).
  lpFeedbackThanksYes: {
    en: 'Thanks — glad it helped!',
    ur: 'شکریہ — خوشی ہے یہ مفید تھی!',
  },
  lpFeedbackUsageThanks: {
    en: 'Thank you!',
    ur: 'شکریہ!',
  },
  lpFeedbackReasonThanks: {
    en: 'Got it, thanks — this helps us improve the plans.',
    ur: 'سمجھ گئی، شکریہ — یہ ہمیں منصوبے بہتر بنانے میں مدد کرے گا۔',
  },
  lp612FeedbackThanks: {
    en: 'Thanks — glad it helped.',
    ur: 'شکریہ — خوشی ہے کہ یہ مفید رہا۔',
  },
  // Only ever sent on a 👎. A thumbs-down with no reason tells us a lesson is bad and nothing
  // about which part, which is the least actionable datum the survey could collect.
  lp612FeedbackAskReason: {
    en: 'Thanks for telling us. Which part did not work? (one line is enough)',
    ur: 'بتانے کا شکریہ۔ کون سا حصہ کام نہیں آیا؟ (ایک سطر کافی ہے)',
  },
  lp612FeedbackReasonThanks: {
    en: 'Got it, thank you — this makes the next lesson better.',
    ur: 'سمجھ گئی، شکریہ — اس سے اگلا سبق بہتر ہوگا۔',
  },

  // ── assessment paper survey (assessment-feedback.service.js) ─────────────
  // Same caps and Urdu voice as the LP survey above. The improve ask goes after EITHER tap: a
  // teacher who liked the paper still knows what would make it better.
  assessmentFeedbackAsk: {
    en: 'Was this paper useful for your class?',
    ur: 'کیا یہ پرچہ آپ کی کلاس کے لیے مفید رہا؟',
  },
  assessmentFeedbackYes: {
    en: '👍 Yes',
    ur: '👍 ہاں',
  },
  assessmentFeedbackNo: {
    en: '👎 No',
    ur: '👎 نہیں',
  },
  assessmentFeedbackAskImprove: {
    en: 'Thank you! How can we make the paper or the experience better? (one line is enough)',
    ur: 'شکریہ! ہم پرچے یا اسے بنانے کے تجربے کو کیسے بہتر بنا سکتے ہیں؟ (ایک سطر کافی ہے)',
  },
  assessmentFeedbackReasonThanks: {
    en: 'Got it, thank you — this makes the next paper better.',
    ur: 'سمجھ گئی، شکریہ — اس سے اگلا پرچہ بہتر ہوگا۔',
  },

  // ── did she actually teach it? (bd-b708h) ────────────────────────────────
  //
  // Sent only on a 👍, in place of the bare thank-you. `lp_feedback.used_in_class` was set on
  // 33% of grades 1-5 rows and on 0 of 524 lp612 rows, because the 6-12 lane never asked. It is
  // the only column that separates *a PDF was produced* from *a lesson was delivered*, and this
  // lane has no other delivery signal: a render row is a cache MISS, `picked_up_at` is a worker
  // claim, and `status='ready'` only means the file exists.
  //
  // Wording is deliberately identical to the grades 1-5 prompt (lp-feedback.service.js) — it asks
  // about the LESSON, not about the voice note, so it carries to a PDF-only lane unchanged and the
  // two lanes' answers stay comparable in one column.
  //
  // Same caps as above: button 20 code points, body 1024. 'Taught it today' is 15, «آج پڑھا دیا»
  // is 11 — no emoji here, because three emoji-prefixed titles crowd the row on a small screen.
  lp612UsedAsk: {
    en: 'Did you get to use it in class?',
    ur: 'کیا آپ نے اسے کلاس میں استعمال کیا؟',
  },
  lp612UsedTaught: {
    en: 'Taught it today',
    ur: 'آج پڑھا دیا',
  },
  lp612UsedPlanned: {
    en: 'Planning to',
    ur: 'ارادہ ہے',
  },
  lp612UsedNotYet: {
    en: 'Not yet',
    ur: 'ابھی نہیں',
  },
  lp612UsedThanks: {
    en: 'Thank you — that helps.',
    ur: 'شکریہ — اس سے مدد ملتی ہے۔',
  },

  lpV8SendFailed: {
    en: "I couldn't send that lesson plan just now — please try again in a minute.",
    ur: 'ابھی یہ سبق کا منصوبہ نہیں بھیجا جا سکا — براہِ کرم ایک منٹ بعد دوبارہ کوشش کریں۔',
  },

  /**
   * Reading assessment — the welcome, and the passage-language picker's chrome.
   *
   * The welcome used to be generated by gpt-4o-mini at temperature 0.3, per
   * teacher, per session, from a prompt asking it to "write a friendly message in
   * language code X". Interface text that is non-deterministic, unreviewable and
   * billed per teacher. Now it is copy.
   *
   * The picker chrome below lands in a WhatsApp interactive list, so it is on the
   * same hard caps as the /language picker (header 60, body 1024, footer 60) and
   * is covered by tests/config/ux-strings-whatsapp-limits.test.js.
   */
  readingWelcome: {
    en: "Let's check a student's reading. It takes about 3–5 minutes. First, choose the language for the passage.",
    ur: 'آئیے ایک طالب علم کی قرائت جانچیں۔ اس میں تقریباً 3 سے 5 منٹ لگیں گے۔ پہلے اقتباس کی زبان منتخب کریں۔',
  },

  // Concurrent sessions: the teacher is assessing more than one student, so the
  // message names which one. The old prompt merely ASKED the model to mention it.
  readingWelcomeNamed: {
    en: "Let's check {student}'s reading. It takes about 3–5 minutes. First, choose the language for the passage.",
    ur: '{student} کی قرائت جانچتے ہیں۔ اس میں تقریباً 3 سے 5 منٹ لگیں گے۔ پہلے اقتباس کی زبان منتخب کریں۔',
  },

  /**
   * bd-hgwfo — the one door into the lesson-plan catalogue Flow. Every entry
   * point (bare "lp", the lesson_plan intent in text and voice, /menu, the
   * Oxbridge fallback tap) renders these three, via lp-browse-entry.service.
   * Header 60 / button 20 in CODE POINTS — this is where the copy is capped,
   * once, rather than in each caller's inline map (the bd-72dth drift).
   */
  /**
   * The free-form lesson plan's first line: a typed topic that is in neither catalogue, with
   * app_settings.freeform_lp sending this teacher to the free-form engine. Sent once, the moment the
   * request is queued, so the wait has a reason. It names what is happening (rule 24(d)), not the
   * engine. No placeholders: the grade and subject are asked for by the engine itself, if missing.
   * Urdu is passive (`لکھا جا رہا ہے`), so no gendered verb. Body field; 1024 cap in CODE POINTS.
   */
  fflpWriting: {
    en: 'Writing your lesson plan now. It takes about a minute.',
    ur: 'آپ کا لیسن پلان لکھا جا رہا ہے۔ تقریباً ایک منٹ لگے گا۔',
  },

  /**
   * bd-oak77.4 — she typed a TOPIC, and under LP_612_ROUTE_ALL the answer is the menu.
   *
   * One short line, and only on the topic-bearing doors: the bare "lp" command and the /menu tap
   * open the Flow with no preamble, because nothing needs explaining there. This line exists for
   * the teacher who asked for "a lesson plan on photosynthesis" and would otherwise watch a grade
   * picker appear with no idea why — rule 24(d), the copy names the actual state.
   *
   * It says where lessons come from now, not what was turned off. She never knew the word Gamma
   * and an apology for a retired feature is not information she can use.
   *
   * Urdu is gender-agnostic in the second person — the imperative `منتخب کریں`, never
   * `رہی ہوں گی` / `رہے ہوں گے` — because the cohort is mixed and the bot cannot know.
   * Body field, so the 1024 cap applies, measured in CODE POINTS.
   */
  lp612RouteRedirect: {
    en: 'Lesson plans now come straight from your own textbook. Pick the class, subject and chapter below and I will write that lesson for you.',
    ur: 'اب سبق کے منصوبے آپ کی اپنی درسی کتاب سے بنتے ہیں۔ نیچے جماعت، مضمون اور باب منتخب کریں — وہ سبق تیار کر دیا جائے گا۔',
  },

  /**
   * bd-oak77.13 — the very first thing a teacher ever hears from this number.
   *
   * Sent on Meta's `request_welcome` event (a brand-new chat opened, nothing typed
   * yet). Bilingual in ONE body because at this instant she has no stored language
   * and no text to detect from — see welcome.handler.js. Urdu first, matching the
   * other bilingual first-contact strings (unsupported-message.js).
   *
   * Body field: the cap is 1024 CODE POINTS. It names the two doors the ice-breaker
   * chips below it lead to, and nothing else — a longer greeting on a cold open is
   * a wall of text, and the chips are the actual interface.
   *
   * Urdu is gender-agnostic in the second person: imperatives only
   * («منتخب کریں», «لکھ بھیجیں»), never `رہی ہوں گی` / `رہے ہوں گے`. The cohort is
   * mixed and the bot cannot know.
   */
  welcomeFirstOpen: {
    en:
      'السلام علیکم! میں NIETE ٹیچنگ اسسٹنٹ ہوں۔\n' +
      'آپ کی اپنی درسی کتاب سے سبق کے منصوبے، اور آپ کی کلاس کی ریکارڈنگ پر اے آئی کوچنگ — دونوں یہیں دستیاب ہیں۔\n' +
      'نیچے دیے گئے اختیارات میں سے کوئی ایک منتخب کریں، یا مجھے اپنی بات لکھ بھیجیں۔\n\n' +
      "Assalam-o-Alaikum! I'm the NIETE Teaching Assistant.\n" +
      'Lesson plans straight from your own textbook, and AI coaching on a recording of your class — both live right here.\n' +
      'Tap one of the options below, or just write to me.',
    // Deliberately IDENTICAL to `en`. This is the one string in the catalog
    // where the two variants must not differ: it is sent before any language is
    // known, so the same bilingual body has to satisfy whichever clamp the
    // resolver happens to land on. The catalog-completeness test requires every
    // offered language to be present, and a lazy `variants[FLOOR]` fallback here
    // would be a silent partial translation.
    ur:
      'السلام علیکم! میں NIETE ٹیچنگ اسسٹنٹ ہوں۔\n' +
      'آپ کی اپنی درسی کتاب سے سبق کے منصوبے، اور آپ کی کلاس کی ریکارڈنگ پر اے آئی کوچنگ — دونوں یہیں دستیاب ہیں۔\n' +
      'نیچے دیے گئے اختیارات میں سے کوئی ایک منتخب کریں، یا مجھے اپنی بات لکھ بھیجیں۔\n\n' +
      "Assalam-o-Alaikum! I'm the NIETE Teaching Assistant.\n" +
      'Lesson plans straight from your own textbook, and AI coaching on a recording of your class — both live right here.\n' +
      'Tap one of the options below, or just write to me.',
  },

  lpBrowseHeader: {
    en: '📘 Lesson Plans',
    ur: '📘 سبق کے منصوبے',
  },

  lpBrowseBody: {
    en: "Pick your class, subject and chapter, then the day's lesson — the plan lands in your chat.",
    ur: 'اپنی جماعت، مضمون اور باب چنیں، پھر اُس دن کا سبق — منصوبہ آپ کی چیٹ میں آ جائے گا۔',
  },

  lpBrowseButton: {
    en: 'Pick Class',
    ur: 'جماعت چنیں',
  },

  /**
   * bd-twhcj — the honest refusal when reading assessment cannot run here.
   *
   * NIETE has the reading CODE and the reading TABLES, but no reading Flow was
   * ever published to its WhatsApp account and READING_ASSESSMENT_FLOW_ID is
   * unset, so `/reading test` was calling sendFlow with `flowId: undefined`.
   * 43 teachers, 57 attempts, 57 failures, zero rows, twenty days — and every
   * one of them was told "something went wrong, please try again later", which
   * is an invitation to try again at a door that does not exist.
   *
   * Rule 24(d): the copy names the ACTUAL state. Not available here, not a
   * transient fault, and no "try again" — because trying again cannot work.
   * It ends by naming the two doors that ARE open, so the message closes a
   * dead end and hands something back in its place.
   *
   * Sent as a plain text body, so the cap is 1024 CODE POINTS (pinned in
   * tests/config/ux-strings-whatsapp-limits.test.js).
   *
   * Urdu is gender-agnostic in the second person — no `چاہتے ہیں` /
   * `چاہتی ہیں` verb agreement with the reader at all; the sentences are
   * impersonal statements about what is and is not available. The cohort is
   * mixed and the bot cannot know. Rumi's own first person stays as it is
   * everywhere else in this catalog.
   *
   * `/menu` inside the Urdu sentence is wrapped in U+2066 LRI … U+2069 PDI.
   * It is a machine-Latin atom in RTL prose, and its leading slash is a
   * bidi-neutral character between an Arabic-class letter and a Latin one —
   * exactly the case UAX#9 resolves to the paragraph direction, which puts
   * the slash on the far side of the word for a reader scanning the line.
   * The isolate makes it paint as one contiguous `/menu` token. The English
   * variant needs nothing: its paragraph is already LTR.
   */
  readingNotAvailable: {
    en:
      'Reading assessment is not switched on here yet, so I cannot open it for you — '
      + 'trying again will not help, and that is on us, not on you.\n'
      + 'What is ready right now: lesson plans straight from your own textbook, '
      + 'and coaching on a recording of your class. Type /menu to see both.',
    ur:
      'قرائت کا جائزہ ابھی یہاں دستیاب نہیں ہے، اس لیے میں اسے کھول نہیں سکتی۔ '
      + 'دوبارہ کوشش کرنے کا فائدہ نہیں — یہ کمی ہماری طرف سے ہے۔\n'
      + 'ابھی جو موجود ہے: آپ کی اپنی درسی کتاب سے سبق کے منصوبے، اور کلاس کی '
      + 'ریکارڈنگ پر کوچنگ۔ دونوں دیکھنے کے لیے \u2066/menu\u2069 لکھیں۔',
  },

  readingPickerHeader: {
    en: 'Select Language',
    ur: 'زبان منتخب کریں',
  },

  readingPickerBody: {
    en: 'What language should the reading passage be in?',
    ur: 'قرائت کا اقتباس کس زبان میں ہونا چاہیے؟',
  },

  // Was English-only, like the /language footer before it was fixed.
  readingPickerFooter: {
    en: 'Reading assessment · قرائت کا جائزہ',
    ur: 'قرائت کا جائزہ · Reading assessment',
  },

  // Returned when the writer rejects a language, i.e. a stale client replayed a
  // row for a language this deployment no longer offers.
  languageNotAvailable: {
    en: 'That language is not available. Please choose from the list.',
    ur: 'یہ زبان دستیاب نہیں ہے۔ براہ کرم فہرست میں سے منتخب کریں۔',
  },

  /**
   * Picking a task back up.
   *
   * Every feature's previous answer to "she stopped halfway" was to tell her to
   * start over — the same instruction repeated across the menu, reading, training,
   * quizzes and exam marking. This is the copy that replaces it: we say what she
   * left, and offer to carry on.
   *
   * `{task}` is a teacher-facing task name, never an internal flow id — a teacher
   * should read "lesson plan", not "lesson_plan".
   */
  resumeOfferBody: {
    en: 'Earlier you started a {task} but we did not finish. Shall we pick up where you left off?',
    ur: 'آپ نے پہلے {task} شروع کیا تھا مگر ہم مکمل نہیں کر سکے۔ کیا وہیں سے جاری رکھیں؟',
  },

  /**
   * Button labels. HARD 20-CHARACTER CAP, counted in code points — Urdu counts
   * differently than `.length` suggests, and the sender silently truncates rather
   * than failing, so an over-long label ships as a mangled word instead of an
   * error. Guarded in tests/conversation-state/resume-offer.test.js.
   */
  resumeYesLabel: {
    en: 'Pick up',
    ur: 'جاری رکھیں',
  },

  resumeNoLabel: {
    en: 'Start fresh',
    ur: 'نیا شروع کریں',
  },

  /**
   * Restoring the step is not enough on its own. Caught in review: this used to say
   * only "carrying on with your reading assessment", which leaves her holding a
   * restored state and no idea what to send — and for a step that wants a voice note
   * rather than text, guessing wrong means nothing matches and she is stuck again.
   *
   * So the confirmation carries the ask. `{next}` is the per-step instruction, which
   * makes the message useful rather than merely polite.
   */
  resumeRestored: {
    en: 'Good — carrying on with your {task}. {next}',
    ur: 'بہت خوب — آپ کا {task} جاری ہے۔ {next}',
  },

  resumeDiscarded: {
    en: 'No problem, that one is closed. Send /menu whenever you want something else.',
    ur: 'کوئی مسئلہ نہیں، وہ بند کر دیا۔ کچھ اور چاہیں تو \u2066/menu\u2069 بھیجیں۔',
  },

  // The offer arrived, she tapped, but the task had already been cleared in the
  // meantime. Says so plainly rather than pretending to resume nothing.
  resumeGone: {
    en: 'That one has already been closed. Send /menu to start something new.',
    ur: 'وہ پہلے ہی بند ہو چکا ہے۔ نیا کام شروع کرنے کے لیے \u2066/menu\u2069 بھیجیں۔',
  },

  /**
   * /status when the store is empty.
   *
   * This used to be nothing at all. The command sent the Flow CTA
   * unconditionally; the Flow's INIT returned a TERMINAL success screen when
   * there was nothing to list, so it flashed open and shut; and the chat-side
   * completion branch only spoke for `cancelled`. Type /status with a clear
   * store and the teacher got a tap and silence.
   *
   * Points at /menu rather than naming features. The earlier inline copy
   * suggested "/quiz, /reading test, or describe a lesson topic" — and NIETE
   * has no reading assessment on its menu, so a third of that sentence
   * advertised something this deployment does not have.
   */
  statusNothingRunning: {
    en: "Nothing's running right now. Send /menu to start something.",
    ur: 'اس وقت کچھ نہیں چل رہا۔ کچھ شروع کرنے کے لیے \u2066/menu\u2069 بھیجیں۔',
  },

  /**
   * The probe itself failed, which is NOT the same as "nothing is running" and
   * must never be reported as it — that would tell a teacher with a live
   * session that she has none. Only reachable when no Flow is published; with a
   * Flow we open it instead and let its own error screen speak.
   */
  statusCheckFailed: {
    en: "I couldn't check what's running just now. Please send /status again in a moment.",
    ur: 'میں اس وقت یہ نہیں دیکھ سکا کہ کیا چل رہا ہے۔ تھوڑی دیر بعد دوبارہ \u2066/status\u2069 بھیجیں۔',
  },

  /**
   * bd-2712 — the /remark Supervisor Remark FLOW (docs/flows/remark-flow.json).
   *
   * These live here rather than beside the rubric because they are Flow CHROME,
   * not rubric content: the indicator names and the four anchor descriptions stay
   * in remark-rubric.js, which is the published contract STEPS reads. Splitting it
   * that way means a rubric revision never touches button copy and vice versa.
   *
   * The old remark-screens.js strings could not be reused: they are chat-shaped
   * ("Reply with 1, 2, 3 or 4", "Reply *submit* to confirm") and instruct the
   * principal to type at a form she taps.
   *
   * Length budgets that apply here (measured in CODE POINTS, not .length):
   *   remarkLevelLabel / remarkPickerLabel — Dropdown labels, kept ≤ 20
   *   remarkContinue / remarkSubmit        — Footer labels, kept short
   * The indicator TextBody lines are body text (1024) and are safe.
   */
  remarkPickHeading: {
    en: 'Which teacher?',
    ur: 'کون سی استاد؟',
  },

  remarkPickHint: {
    en: '{count} still to evaluate this quarter.',
    ur: 'اس سہ ماہی میں {count} باقی ہیں۔',
  },

  remarkPickerLabel: {
    en: 'Teacher',
    ur: 'استاد',
  },

  // The roster hint replaces remarkPickHint: she is reading a full list now, so
  // "how far am I?" is the useful sentence, not "how many are left".
  remarkRosterHint: {
    en: '{done} of {total} evaluated this quarter.',
    ur: 'اس سہ ماہی میں {total} میں سے {done} مکمل۔',
  },

  remarkStateDone: {
    en: 'Evaluated',
    ur: 'مکمل',
  },

  remarkStateInProgress: {
    en: 'In progress',
    ur: 'جاری',
  },

  remarkStateNotStarted: {
    en: 'Not started',
    ur: 'باقی',
  },

  remarkNoTeachers: {
    en: 'No teachers are listed at your school yet.',
    ur: 'آپ کے سکول میں ابھی کوئی استاد درج نہیں۔',
  },

  remarkSummaryOverall: {
    en: 'Overall: {pct}',
    ur: 'مجموعی: {pct}',
  },

  remarkSummaryDone: {
    en: 'Done',
    ur: 'مکمل',
  },

  remarkContinue: {
    en: 'Continue',
    ur: 'آگے بڑھیں',
  },

  remarkRubricHeading: {
    en: 'Rate all five',
    ur: 'پانچوں شعبے',
  },

  remarkLevelLabel: {
    en: 'Level',
    ur: 'درجہ',
  },

  /**
   * TextArea LABEL — cap 20 code points, and labels clip silently rather than
   * erroring.
   *
   * Says NOTHING about being optional: Meta appends its own "(Optional)" to any
   * field with `required: false`, so "Comment (optional)" renders to the
   * principal as "Comment (optional) (Optional)". Exactly the defect recorded
   * against the old attendance flow ("Section (optional) (Optional)", bd-2532).
   * The Flow JSON is the single source of the optionality signal; the label is
   * just the noun.
   */
  remarkCommentLabel: {
    en: 'Comment',
    ur: 'رائے',
  },

  // ─── the account we could not reach ──────────────────────────────────────
  //
  // Sent when the USER LOOKUP ITSELF FAILED — the database was unreachable, so
  // nothing is known about her account and nothing may be asserted about it.
  //
  // This is not the "you have no account" line and must never read like one. A
  // coach reported the old behaviour: during a Cloudflare 522 a registered
  // teacher typing /video was told she was not registered. She was, she was
  // mid-session, and the message blamed her for an outage on our side. There
  // are two states here and they get two different sentences.
  //
  // Deliberately sent in BOTH languages at once. Her stored preference lives in
  // the row we just failed to read, so at this exact moment we cannot know
  // which language she reads — and guessing English at the one moment she is
  // already confused is the wrong trade.
  //
  // Urdu is gender-neutral by construction: the verbs agree with the account
  // and with "کچھ", never with the person being addressed, and the closing
  // instruction is a plain imperative.
  accountLookupUnavailable: {
    en: 'Something is wrong on our side — I cannot reach your account right now. Nothing is lost. Please try again in a few minutes.',
    ur: '\u06c1\u0645\u0627\u0631\u06d2 \u0633\u0633\u0679\u0645 \u0645\u06cc\u06ba \u06a9\u0686\u06be \u062e\u0631\u0627\u0628\u06cc \u06c1\u06d2 \u2014 \u0627\u0633 \u0648\u0642\u062a \u0622\u067e \u06a9\u0627 \u0627\u06a9\u0627\u0624\u0646\u0679 \u06a9\u06be\u0644 \u0646\u06c1\u06cc\u06ba \u067e\u0627 \u0631\u06c1\u0627\u06d4 \u06a9\u0686\u06be \u0636\u0627\u0626\u0639 \u0646\u06c1\u06cc\u06ba \u06c1\u0648\u0627\u06d4 \u0686\u0646\u062f \u0645\u0646\u0679 \u0628\u0639\u062f \u062f\u0648\u0628\u0627\u0631\u06c1 \u06a9\u0648\u0634\u0634 \u06a9\u0631\u06cc\u06ba\u06d4',
  },

  // A username user's first message arrives with no phone (only the business-scoped id), so no account can be
  // found. Replying opens Meta's 30-day window, and the user's next message then carries the phone.
  remarkSubmit: {
    en: 'Submit',
    ur: 'جمع کریں',
  },

  // Shown on the Flow's terminal screen. Deliberately does NOT quote a score:
  // the principal keeps the numbers, the teacher gets a narrative with none, and
  // this screen is the handover point between the two.
  remarkFlowSuccess: {
    en: 'Saved. {teacher} will get their coaching note shortly.',
    ur: '{teacher} کو ان کا کوچنگ نوٹ جلد مل جائے گا۔ محفوظ ہو گیا۔',
  },

  // The chat message after the Flow closes (whatsapp-flows rule 11 — never bounce
  // the coach to "Type /menu"). {left} is the remaining-teachers nudge.
  remarkAckSubmitted: {
    en: 'Saved — {teacher} is done. {left}',
    ur: 'محفوظ ہو گیا — {teacher} مکمل۔ {left}',
  },

  // The post-submit follow-up. ONE button, not two: the principal is done unless
  // she says otherwise, so "move on" must not require a tap. Anything that is not
  // this button — a reply, another command, silence — simply falls through to
  // normal chat. Button title cap is 20 CODE POINTS, the tightest field there is.
  remarkAnotherPrompt: {
    en: 'Grade another teacher?',
    ur: 'کسی اور استاد کا جائزہ لیں؟',
  },

  remarkAnotherButton: {
    en: 'Grade another',
    ur: 'اگلی استاد',
  },

  remarkAckAllDone: {
    en: 'That is every teacher in your school for this quarter.',
    ur: 'اس سہ ماہی کے لیے آپ کے اسکول کی تمام اساتذہ مکمل ہو گئیں۔',
  },

  // The chat message that CARRIES the Flow CTA. Header 60 / button 20 code
  // points — the button is the tightest field in WhatsApp and 20 is 3–4 Urdu
  // words, so it stays a verb phrase, not a sentence.
  remarkFlowHeader: {
    en: 'Teacher Evaluation',
    ur: 'اساتذہ کا جائزہ',
  },

  remarkFlowBody: {
    en: '{cycle} is open. Rate each teacher on the five STEPS indicators — it takes a couple of minutes each.',
    ur: '{cycle} جاری ہے۔ ہر استاد کو پانچ STEPS شعبوں پر پرکھیں — ہر ایک میں دو منٹ لگتے ہیں۔',
  },

  remarkFlowButton: {
    en: 'Start',
    ur: 'شروع کریں',
  },

  // A \u200F (RIGHT-TO-LEFT MARK) opens any Urdu string whose first strong
  // character could be Latin — an English topic placeholder, a name, an
  // emoji-then-English opener. WhatsApp lays a message out from its first
  // strong character, so without the mark such a message renders left-to-
  // right and reads scrambled. Enforced by tests/quiz/transcript-quiz-strings.
  // ─── transcript quiz (teacher side) ──────────────────────────────────────
  // The post-coaching quiz offer, the hand-off, /quiz. Every string here is
  // gender-neutral in Urdu by construction (imperatives, impersonal
  // constructions, passives) because the teacher's gender is unknown and the
  // cohort is mixed. English technical terms (quiz, link, PDF, WhatsApp,
  // forward, group) stay in English inside Urdu, as teachers write them.
  // {lesson} is built by transcript-quiz-language.lessonLabel(): the subject in
  // the TEACHER's language, the topic as the class actually heard it (the quiz
  // language), and a teacher-language gloss in brackets when the two differ.
  tqOffer: {
    en: 'Your {lesson}, {date}. I can make a short 8-question quiz your students take on WhatsApp — it checks what they learnt, and you get a report on what to reteach.\n\nWant it?\n\nYou can make one for any lesson anytime by sending /quiz.',
    ur: 'آپ کا {lesson}، {date}۔ طلبہ کے لیے 8 سوالوں کا مختصر quiz تیار ہو سکتا ہے — طلبہ اسے WhatsApp پر حل کریں، اور آپ کو رپورٹ ملے کہ کیا سمجھ آیا اور کیا دوبارہ پڑھانا ہے۔\n\nبنا دیں؟\n\nکسی بھی سبق کا quiz کبھی بھی ⁦/quiz⁩ بھیج کر بنایا جا سکتا ہے۔',
  },
  tqOfferYes: { en: 'Yes, make it', ur: 'جی، بنائیں' },
  tqOfferNo: { en: 'Not now', ur: 'ابھی نہیں' },
  tqDeclined: {
    en: 'No problem. You can make a quiz for any of your lessons anytime — just send /quiz.',
    ur: 'کوئی بات نہیں۔ کسی بھی سبق کا quiz کبھی بھی بنایا جا سکتا ہے — بس ⁦/quiz⁩ بھیجیں۔',
  },
  tqOfferExpired: {
    en: 'That offer is no longer available — send /quiz to make a quiz for any lesson.',
    ur: 'وہ پیشکش اب دستیاب نہیں — کسی بھی سبق کا quiz بنانے کے لیے ⁦/quiz⁩ بھیجیں۔',
  },
  tqMaking: {
    en: 'Making it now — about a minute. The quiz will arrive here with the message to forward.',
    ur: 'آپ کا quiz تیار ہو رہا ہے — تقریباً ایک منٹ۔ پھر یہیں quiz اور آگے بھیجنے والا پیغام آئے گا۔',
  },
  tqAlreadyMaking: {
    en: 'Already on it — the quiz is coming.',
    ur: 'پہلے ہی تیار ہو رہا ہے — بس آ رہا ہے۔',
  },
  // ── the 15:00 quiz offer on the lessons a teacher PLANNED (PLAN_R8 §5) ──
  // No recording exists on this path, so the copy says "planned", never
  // "taught". {topic} is the catalog topic of the lesson the quiz is written
  // from; in Urdu it is first-strong isolated because it may be either script.
  // {q} is the question count. Every number (q, grade, n) is filled by the caller:
  // Western digits, as the coaching offer and the pre-send PDF write them inside
  // Urdu; LP_QUIZ_OFFER_NATIVE_DIGITS=on makes them Urdu digits (U+06F0-06F9).
  lpQuizOfferOne: {
    en: 'You planned “{topic}” for today. I can make a short {q}-question quiz on it that your students take on WhatsApp, and you get a report on what to reteach.\n\nWant it?',
    ur: 'آپ نے آج «⁨{topic}⁩» کا سبق پلان کیا۔ اس پر {q} سوالوں کا مختصر quiz بن سکتا ہے — طلبہ اسے WhatsApp پر حل کریں، اور آپ کو رپورٹ ملے کہ کیا دوبارہ پڑھانا ہے۔\n\nبنا دیں؟',
  },
  // A lesson the catalog has no topic for — named by its class instead.
  lpQuizOfferOneUntitled: {
    en: 'You planned a Grade {grade} {subject} lesson for today. I can make a short {q}-question quiz on it that your students take on WhatsApp, and you get a report on what to reteach.\n\nWant it?',
    ur: 'آپ نے آج جماعت {grade} کے {subject} کا سبق پلان کیا۔ اس پر {q} سوالوں کا مختصر quiz بن سکتا ہے — طلبہ اسے WhatsApp پر حل کریں، اور آپ کو رپورٹ ملے کہ کیا دوبارہ پڑھانا ہے۔\n\nبنا دیں؟',
  },
  // Several lessons, one class. The quiz is written from ONE lesson (the first
  // planned), so the copy names it rather than promising all of them.
  lpQuizOfferClass: {
    en: 'You planned {n} Grade {grade} {subject} lessons for today. I can make a short {q}-question quiz on the first one, “{topic}”, that your students take on WhatsApp, and you get a report on what to reteach.\n\nWant it?',
    ur: 'آپ نے آج جماعت {grade} کے {subject} کے {n} اسباق پلان کیے۔ پہلے سبق «⁨{topic}⁩» پر {q} سوالوں کا مختصر quiz بن سکتا ہے — طلبہ اسے WhatsApp پر حل کریں، اور آپ کو رپورٹ ملے کہ کیا دوبارہ پڑھانا ہے۔\n\nبنا دیں؟',
  },
  lpQuizOfferListBody: {
    en: 'You planned lessons for {n} classes today. Pick a class and I will make a short {q}-question quiz on its first lesson, for your students to take on WhatsApp, with a report on what to reteach.',
    ur: 'آپ نے آج {n} کلاسوں کے اسباق پلان کیے۔ ایک کلاس چنیں — اس کے پہلے سبق پر {q} سوالوں کا مختصر quiz بن جائے گا، طلبہ اسے WhatsApp پر حل کریں اور آپ کو رپورٹ ملے کہ کیا دوبارہ پڑھانا ہے۔',
  },
  lpQuizOfferListButton: { en: 'Choose a class', ur: 'کلاس چنیں' },
  // Caption on the intro film that goes ahead of a list offer (a list message
  // cannot carry a video header, so the film is its own message).
  lpQuizOfferFilmCaption: { en: 'How a quiz from your lesson plan works', ur: 'سبق کے پلان سے quiz کیسے بنتا ہے' },
  // List row title, 24 code points. The caller shortens a long subject first.
  lpQuizOfferRowTitle: { en: 'Grade {grade} · {subject}', ur: 'جماعت {grade} · {subject}' },
  lpQuizOfferRowDesc: { en: '{topics}', ur: '⁨{topics}⁩' },
  lpQuizOfferNone: { en: 'Not today', ur: 'آج نہیں' },
  // Footer, 60 code points: classes beyond the list's nine rows.
  lpQuizOfferMore: { en: 'And {n} more classes not shown here', ur: 'مزید {n} کلاسیں یہاں نہیں دکھائی گئیں' },
  lpQuizYes: { en: 'Make the quiz', ur: '‏quiz بنائیں' },
  lpQuizNo: { en: 'No thanks', ur: 'نہیں، شکریہ' },
  // The 15:00 offer tapped for lessons that already have a quiz (made from
  // /quiz since the offer went out). One quiz per lesson: nothing new is made.
  lpQuizAlreadyHave: {
    en: 'You already have a quiz for this lesson — send /quiz to see it.',
    ur: 'اس سبق کا quiz پہلے سے موجود ہے — دیکھنے کے لیے ⁦/quiz⁩ بھیجیں۔',
  },
  lpQuizMaking: {
    en: 'Making it now — about a minute. The quiz will arrive here with the message to forward to your class.',
    ur: '‏quiz ابھی تیار ہو رہا ہے — تقریباً ایک منٹ۔ پھر یہیں quiz اور کلاس کو آگے بھیجنے والا پیغام آئے گا۔',
  },
  lpQuizDeclined: {
    en: 'No problem — no quiz for today. Send /quiz anytime to see your quizzes.',
    ur: 'کوئی بات نہیں — آج کوئی quiz نہیں۔ اپنے quiz دیکھنے کے لیے کبھی بھی ⁦/quiz⁩ بھیجیں۔',
  },
  // A lesson-plan quiz that could not be STARTED (the queue refused it, or the
  // 6-12 source was switched off where it is written). Which line goes is what
  // can happen NEXT (quiz-sources failureCopyKey), never the reason alone:
  //   - it can be made again from /quiz → …Retry, whichever door it came in by
  //     (every lesson-plan quiz is listed in /quiz);
  //   - the 6-12 source is still off → …Later;
  //   - neither, from the 15:00 offer → lpQuizCouldNotStart (the offer is spent,
  //     so no re-tap is invited — the next lessons bring a new offer);
  //   - neither, from a /quiz tap → …Menu (there is no offer to promise).
  // "Not your lesson plan": the start failed on our side. Urdu verbs agree with
  // quiz / مسئلہ; بھیجیں / چنیں / کریں are imperatives — never the teacher's gender.
  lpQuizCouldNotStart: {
    en: 'I couldn’t start that quiz just now — sorry. The next lessons you plan will get a new offer.',
    ur: 'معذرت، وہ quiz ابھی شروع نہیں ہو سکا۔ آپ کے اگلے پلان کیے گئے اسباق پر نئی پیشکش آئے گی۔',
  },
  lpQuizCouldNotStartRetry: {
    en: 'I couldn’t start that quiz just now — sorry. The problem was on my side, not your lesson plan. Send /quiz and pick this lesson to try again.',
    ur: 'معذرت، وہ quiz ابھی شروع نہیں ہو سکا۔ مسئلہ میری طرف سے تھا، lesson plan میں نہیں۔ دوبارہ کوشش کے لیے ⁦/quiz⁩ بھیجیں اور یہی سبق چنیں۔',
  },
  lpQuizCouldNotStartLater: {
    en: 'I couldn’t start that quiz just now — sorry. The problem was on my side, not your lesson plan. Try it again from /quiz a little later.',
    ur: 'معذرت، وہ quiz ابھی شروع نہیں ہو سکا۔ مسئلہ میری طرف سے تھا، lesson plan میں نہیں۔ کچھ دیر بعد ⁦/quiz⁩ سے دوبارہ کوشش کریں۔',
  },
  lpQuizCouldNotStartMenu: {
    en: 'I couldn’t start that quiz just now — sorry. The problem was on my side, not your lesson plan. Send /quiz to pick another lesson.',
    ur: 'معذرت، وہ quiz ابھی شروع نہیں ہو سکا۔ مسئلہ میری طرف سے تھا، lesson plan میں نہیں۔ دوسرا سبق چننے کے لیے ⁦/quiz⁩ بھیجیں۔',
  },
  lpQuizExpired: {
    en: 'That offer has expired. Send /quiz anytime to see your quizzes.',
    ur: 'وہ پیشکش اب ختم ہو چکی ہے۔ اپنے quiz دیکھنے کے لیے کبھی بھی ⁦/quiz⁩ بھیجیں۔',
  },
  tqAlreadySent: {
    en: 'That quiz has already been sent — send /quiz to resend its link or get the report.',
    ur: 'وہ quiz پہلے ہی بھیجا جا چکا ہے — link دوبارہ لینے یا رپورٹ کے لیے ⁦/quiz⁩ بھیجیں۔',
  },
  // A lesson-plan row tapped in /quiz whose lesson can no longer be made (the
  // list was drawn before its source changed, or the row was not theirs).
  // Names the state: the plan, not the teacher, is why.
  tqLpLessonUnavailable: {
    en: 'A quiz can’t be made from that lesson plan any more. Send /quiz to see your lessons.',
    ur: 'اس سبق کے منصوبے سے اب quiz نہیں بن سکتا۔ اپنے اسباق دیکھنے کے لیے ⁦/quiz⁩ بھیجیں۔',
  },
  tqStillMaking: {
    en: 'That quiz is still being made — it will arrive here shortly.',
    ur: 'وہ quiz ابھی تیار ہو رہا ہے — تھوڑی دیر میں یہیں آئے گا۔',
  },
  // A recording whose quiz is held for its subject (Islamiat, until the religious review
  // clears it) tapped in /quiz. "Not yet", as lp612Held says it.
  tqRecordingHeld: {
    en: 'Quizzes for this subject are still being reviewed, so I can’t make one from this recording yet. Send /quiz to see your other lessons.',
    ur: 'اس مضمون کے quiz ابھی نظرثانی کے مرحلے میں ہیں، اس لیے اس ریکارڈنگ سے فی الحال quiz نہیں بن سکتا۔ اپنے باقی اسباق دیکھنے کے لیے ⁦/quiz⁩ بھیجیں۔',
  },
  tqCouldNotMake: {
    en: 'I couldn’t make a good quiz from this lesson’s recording — the transcript didn’t carry enough of what was taught clearly. Try /quiz after your next lesson.',
    ur: 'اس سبق کی ریکارڈنگ سے اچھا quiz نہیں بن سکا — transcript میں پڑھایا ہوا مواد کافی واضح نہیں تھا۔ اگلے سبق کے بعد ⁦/quiz⁩ آزمائیں۔',
  },
  // model_failed on a quiz born of a RECORDING: the model gave nothing usable
  // (empty, cut off or not JSON after its retry, or the provider refused the
  // call), at the digest or the author. Ours, so it says so and says the
  // recording was not the problem — and, unlike the lp_v8 case, /quiz CAN make
  // this one again from the same session. The Urdu verbs agree with خرابی /
  // quiz / مسئلہ, and بھیجیں / چنیں are imperatives: never the teacher's gender.
  // daily_cap (quiz-daily-cap): the teacher reached QUIZ_DAILY_CAP quizzes made
  // today. Nothing is wrong with the lesson or the recording; the number is not
  // printed because it is configurable. Both streams; /quiz makes it again.
  tqDailyCap: {
    en: "You've reached today's limit for new quizzes, so I haven't made this one. I can make it tomorrow: send /quiz then and pick this lesson.",
    ur: 'آج کے نئے quiz کی حد پوری ہو گئی ہے، اس لیے یہ quiz نہیں بنایا گیا۔ یہ کل بن سکتا ہے: کل ⁦/quiz⁩ بھیجیں اور یہی سبق چنیں۔',
  },
  // builds_off on a quiz from a RECORDING (config/quiz-build-switch): never started, so
  // nothing about writing it; the lesson-plan line is lpQuizCouldNotStartLater.
  tqCouldNotStartLater: {
    en: 'I couldn’t start the quiz for this lesson just now — sorry. The problem was on my side, not your recording. Try it again from /quiz a little later.',
    ur: 'معذرت، اس سبق کا quiz ابھی شروع نہیں ہو سکا۔ مسئلہ میری طرف سے تھا، آپ کی ریکارڈنگ میں نہیں۔ کچھ دیر بعد \u2066/quiz\u2069 سے دوبارہ کوشش کریں۔',
  },
  tqCouldNotMakeModel: {
    en: 'Sorry — something went wrong on my side while writing the quiz for this lesson, so it could not be finished. The problem was not your recording. Send /quiz and pick this lesson to try again.',
    ur: 'معذرت — اس سبق کا quiz لکھتے ہوئے میری طرف سے خرابی ہو گئی، اس لیے یہ مکمل نہیں ہو سکا۔ مسئلہ آپ کی ریکارڈنگ میں نہیں تھا۔ دوبارہ کوشش کے لیے ⁦/quiz⁩ بھیجیں اور یہی سبق چنیں۔',
  },
  // validator_failed on a quiz born of a RECORDING: the author DID reply, and
  // the questions it wrote never passed our checks — after every attempt,
  // rewrite and salvage. That is our authoring, and it says nothing about the
  // recording (the first production day: 10 of 12 failures were the pipeline
  // refusing good lessons). So the sentence names the questions, says the
  // recording was not the problem, and offers the remake /quiz can do.
  // Gender-neutral: the Urdu verbs agree with سوالات / مسئلہ, and بھیجیں /
  // چنیں are imperatives.
  tqCouldNotMakeAuthor: {
    en: 'Sorry — I couldn’t write good enough questions from this lesson this time. The problem was on my side, not your recording. Send /quiz and pick this lesson to make it again.',
    ur: 'معذرت — اس بار اس سبق سے اچھے سوالات نہیں بن سکے۔ مسئلہ میری طرف سے تھا، آپ کی ریکارڈنگ میں نہیں۔ دوبارہ بنانے کے لیے ⁦/quiz⁩ بھیجیں اور یہی سبق چنیں۔',
  },
  // session_missing on a quiz born of a RECORDING: the coaching session it was
  // to be written from is no longer there. Said as that — neither a thin
  // transcript nor "pick this lesson" (a lesson that is gone is not listed).
  // Passive Urdu: no verb agrees with the teacher.
  tqCouldNotMakeSessionGone: {
    en: 'Sorry — this lesson’s recording is no longer available, so the quiz could not be made. Send /quiz to pick another lesson.',
    ur: 'معذرت — اس سبق کی ریکارڈنگ اب دستیاب نہیں، اس لیے quiz نہیں بن سکا۔ دوسرا سبق چننے کے لیے ⁦/quiz⁩ بھیجیں۔',
  },
  // ── the LP-born quiz's own failure reasons (PLAN_R8 §3.6) ────────────────
  // `tqCouldNotMake` above names "this lesson's recording" and "the transcript".
  // A quiz written from the lesson PLAN a teacher was served has neither, so
  // that copy would name a state that never existed — and one shared fallback
  // across several distinct failures is what sent a whole fix cycle at the
  // wrong layer before (root CLAUDE.md rule 24d). One reason, one sentence,
  // each saying which step actually stopped — and whose problem it was.
  tqFailedLpSource: {
    en: 'I couldn’t open that lesson plan, so there was nothing to write the quiz from. Send /quiz to pick another lesson.',
    ur: 'اس سبق کا lesson plan نہیں کھل سکا، اس لیے quiz بنانے کے لیے کچھ نہیں تھا۔ دوسرا سبق چننے کے لیے ⁦/quiz⁩ بھیجیں۔',
  },
  // source_unusable: the lesson plan was found and carries no lesson to write
  // from — the one digest failure that IS the plan's.
  tqFailedLpSourceUnusable: {
    en: 'That lesson plan doesn’t have enough of the lesson in it for me to write a quiz from. Send /quiz to pick another lesson.',
    ur: 'اس lesson plan میں اتنا سبق موجود نہیں کہ اس سے quiz بن سکے۔ دوسرا سبق چننے کے لیے ⁦/quiz⁩ بھیجیں۔',
  },
  // model_failed: the model gave nothing usable (empty, cut off or not JSON
  // after its retry, or the provider refused the call), at the digest or the
  // author. Ours — so the sentence says so, and says the plan was not the
  // problem. The Urdu verbs agree with خرابی / quiz / مسئلہ, never the teacher.
  tqFailedLpModel: {
    en: 'Sorry — something went wrong on my side while writing that quiz, so it could not be finished. The problem was not your lesson plan. Send /quiz to pick another lesson.',
    ur: 'معذرت — quiz لکھتے ہوئے میری طرف سے خرابی ہو گئی، اس لیے یہ مکمل نہیں ہو سکا۔ مسئلہ lesson plan میں نہیں تھا۔ دوسرا سبق چننے کے لیے ⁦/quiz⁩ بھیجیں۔',
  },
  tqFailedLpAuthor: {
    en: 'I couldn’t make a good quiz from that lesson plan — the questions didn’t come out clear enough. Send /quiz to pick another lesson.',
    ur: 'اس lesson plan سے اچھا quiz نہیں بن سکا — سوالات کافی واضح نہیں بنے۔ دوسرا سبق چننے کے لیے ⁦/quiz⁩ بھیجیں۔',
  },
  // The key check (lp_v8): some answers marked correct disagreed with the
  // lesson plan itself and too few were left once they were taken out. Named
  // for what happened — the questions were fine, their answers were not — and
  // the quiz was held back rather than sent.
  tqFailedLpKeyConflict: {
    en: 'I held this quiz back — some of its answers didn’t match what that lesson plan teaches, and I won’t send children a wrong answer. Send /quiz to pick another lesson.',
    ur: 'یہ quiz روک لیا گیا — اس کے کچھ جوابات اس lesson plan کی بات سے میل نہیں کھاتے تھے، اور بچوں کو غلط جواب نہیں بھیجا جا سکتا۔ دوسرا سبق چننے کے لیے ⁦/quiz⁩ بھیجیں۔',
  },
  // The blind solve (both quiz sources): a solver that was not shown the answers
  // disagreed with too many of them — a wrong answer, or two right ones — to fix
  // or drop and still send a quiz. Named for what happened: the quiz was made,
  // its answers did not hold up, so it was held back. Gender-neutral (passive
  // voice, no verb agrees with the teacher); 'quiz' stays a Latin term of record.
  // A recording's quiz held back here CAN be made again from /quiz (authoring
  // is not deterministic), so the tail offers this lesson, not the next one.
  tqFailedKeyDisagreement: {
    en: 'I held this quiz back — when I checked it, some questions had a wrong or unclear answer, and I won’t send children a wrong answer. Send /quiz and pick this lesson to make it again.',
    ur: 'یہ quiz روک لیا گیا — جانچ میں کچھ سوالات کے جواب غلط یا غیر واضح نکلے، اور بچوں کو غلط جواب نہیں بھیجا جا سکتا۔ دوبارہ بنانے کے لیے ⁦/quiz⁩ بھیجیں اور یہی سبق چنیں۔',
  },
  tqFailedLpKeyDisagreement: {
    en: 'I held this quiz back — when I checked it, some questions from that lesson plan had a wrong or unclear answer, and I won’t send children a wrong answer. Send /quiz to pick another lesson.',
    ur: 'یہ quiz روک لیا گیا — جانچ میں اس lesson plan سے بنے کچھ سوالات کے جواب غلط یا غیر واضح نکلے، اور بچوں کو غلط جواب نہیں بھیجا جا سکتا۔ دوسرا سبق چننے کے لیے ⁦/quiz⁩ بھیجیں۔',
  },
  // The teacher's sheet, when the summary truth check (transcript-quiz-summary-
  // truth) took out every sentence of a recording's summary and no checked
  // one-liner is left: a line that names only the topic, asserts nothing, and
  // carries no teacher-verb (so no gender). {topic} may be in either script, so
  // the Urdu isolates it.
  tqSummaryTopicOnly: {
    en: 'Today’s lesson was about {topic}.',
    ur: 'آج کا سبق «⁨{topic}⁩» کے بارے میں تھا۔',
  },
  tqCouldNotSend: {
    en: 'The quiz is ready but the class link could not be created just now. Send /quiz in a moment to get it.',
    ur: 'آپ کا quiz تیار ہے لیکن کلاس کا link ابھی نہیں بن سکا۔ تھوڑی دیر بعد ⁦/quiz⁩ بھیج کر حاصل کریں۔',
  },
  tqHandoffIntro: {
    en: '📝 Your quiz: {lesson} — {n} questions.\n\nThis PDF is for you: what you taught, what the quiz checks, and every question with its correct answer marked.\n\nThe NEXT message is for your students — forward it to the class group.',
    ur: '\u200F📝 آپ کا quiz: {lesson}، {n} سوالات۔\n\nیہ PDF آپ کے لیے ہے: آپ نے کیا پڑھایا، کوئز کیا جانچتا ہے، اور ہر سوال کے ساتھ درست جواب نشان زد۔\n\nاگلا پیغام طلبہ کے لیے ہے — اسے class group میں forward کریں۔',
  },
  // The lp_v8 twin of tqHandoffIntro. The quiz was written from the lesson PLAN
  // the teacher was served — nobody heard the lesson — so the PDF is described
  // by what was planned, in the words of the sheet's own heading ("What you
  // planned" / «آپ کے سبق کا منصوبہ»). Never "what you taught". Gender-neutral:
  // no verb agrees with the teacher; 'quiz' stays a Latin term of record.
  tqHandoffIntroLp: {
    en: '📝 Your quiz: {lesson} — {n} questions.\n\nThis PDF is for you: what you planned, what the quiz checks, and every question with its correct answer marked.\n\nThe NEXT message is for your students — forward it to the class group.',
    ur: '\u200F📝 آپ کا quiz: {lesson}، {n} سوالات۔\n\nیہ PDF آپ کے لیے ہے: آپ کے سبق کا منصوبہ، quiz کیا جانچتا ہے، اور ہر سوال کے ساتھ درست جواب نشان زد۔\n\nاگلا پیغام طلبہ کے لیے ہے — اسے class group میں forward کریں۔',
  },
  // bd-t9mxp.1 — the {{1}} of the document_ready_v1 template (window closed: "Ready for you: {{1}}.").
  // A noun phrase with no article and no verb, so it never has to agree with the teacher. Read RAW
  // (document-window-guard labelFor), never through resolveUx: a template parameter takes no direction mark.
  docReadyQuizSheet: {
    en: 'Quiz sheet — {topic}',
    ur: 'سبق کی quiz شیٹ — {topic}',
  },
  docReadyRegister: {
    en: 'Attendance register — {label}, {month} {year}',
    ur: 'حاضری رجسٹر — {label}، {month} {year}',
  },
  tqForwardThis: {
    en: 'Forward THIS message to your students:',
    ur: 'یہ پیغام طلبہ کو forward کریں:',
  },
  // Read by CHILDREN, in the quiz language. Names the teacher, the topic and
  // the date of the lesson, and carries the link. Never a phone number.
  // Urdu: a child surface says «کوئز» and «دبائیں», no Latin word; the link is
  // the one Latin atom.
  tqStudentMessage: {
    en: '📚 *Quiz time!*\n\n{teacher} has sent you a quiz on *{topic}* — what we studied on {date}.\n\nTap here to start:\n{link}\n\nIt takes about 5 minutes. You will be asked your name and class first.',
    ur: '\u200F📚 *کوئز کا وقت!*\n\n{teacher} نے آپ کو *{topic}* پر کوئز بھیجا ہے — جو ہم نے {date} کو پڑھا۔\n\nشروع کرنے کے لیے یہاں دبائیں:\n{link}\n\nتقریباً ۵ منٹ لگیں گے۔ پہلے آپ کا نام اور جماعت پوچھی جائے گی۔',
  },
  // The same message when the link opens the WEB quiz page, which asks only the
  // child's name (the WhatsApp quiz asks name and class). Chosen where the link
  // is chosen (transcript-quiz-handoff). Urdu: پوچھا جائے گا is passive, no gendered stem.
  tqStudentMessageWeb: {
    en: '📚 *Quiz time!*\n\n{teacher} has sent you a quiz on *{topic}* — what we studied on {date}.\n\nTap here to start:\n{link}\n\nIt takes about 5 minutes. You will be asked your name first.',
    ur: '\u200F📚 *کوئز کا وقت!*\n\n{teacher} نے آپ کو *{topic}* پر کوئز بھیجا ہے — جو ہم نے {date} کو پڑھا۔\n\nشروع کرنے کے لیے یہاں دبائیں:\n{link}\n\nتقریباً ۵ منٹ لگیں گے۔ پہلے آپ کا نام پوچھا جائے گا۔',
  },
  // WHEN the class report comes, as video-quiz-report schedules it: 12 hours
  // after the first child joins, moved to 07:00 PKT when that lands at night.
  // Nothing sends it early — the "sooner if everyone finishes" send was removed
  // on 15 Sep — so the one way to have it sooner is to ask from /quiz.
  // Urdu: the verb agrees with رپورٹ; چاہیے is impersonal; the rest imperatives.
  tqReportPromise: {
    en: 'You will get a report on how the class did about 12 hours after the first student starts (at 7 am if that falls at night). To get it sooner, send /quiz, pick this lesson and ask for its report.',
    ur: 'پہلے طالب علم کے quiz شروع کرنے کے تقریباً 12 گھنٹے بعد کلاس کی رپورٹ آئے گی (اگر یہ وقت رات کا ہو تو صبح 7 بجے)۔ رپورٹ اس سے پہلے چاہیے تو ⁦/quiz⁩ بھیجیں، یہی سبق چنیں اور رپورٹ منگوائیں۔',
  },
  // The teacher-only preview of the web quiz page (caption, never forwarded).
  // Urdu: دیکھیں is the polite imperative; no gendered stem.
  tqWebPreview: {
    en: '👀 Try the quiz page yourself before you forward it: {link}',
    ur: '\u200F👀 آگے بھیجنے سے پہلے quiz کا صفحہ خود دیکھیں: {link}',
  },
  // The teacher report's "Remind the class": the text the teacher forwards into
  // the class group (wa.me share). It names no child; in the QUIZ's language.
  // Urdu: کریں / کھیلیں are polite imperatives; آپ نے … کھیلا is the ergative, no gendered stem.
  trReminder: {
    en: '📣 Our quiz on *{topic}* is still open! If you have not played yet, tap the link and play today: {link}',
    ur: '\u200F📣 *{topic}* کا کوئز ابھی کھلا ہے! اگر آپ نے ابھی تک نہیں کھیلا تو لنک پر ٹیپ کریں اور آج ہی کھیلیں: {link}',
  },
  // Social proof (COS 6 Oct): the class count, never a name. Urdu: نے … کھیل لیا ہے agrees with
  // کوئز, not with the children (gender-neutral); numbers isolated LTR (U+2066/U+2069).
  trReminderCount: {
    en: '📣 {played} of {of} in {cls} have played *{topic}* — your turn! Tap the link and play today: {link}',
    ur: '\u200F📣 {cls}: \u2066{of}\u2069 میں سے \u2066{played}\u2069 نے *{topic}* کا کوئز کھیل لیا ہے — اب آپ کی باری! لنک پر ٹیپ کریں اور آج ہی کھیلیں: {link}',
  },
  trReminderNoTopic: {
    en: '📣 Our quiz is still open! If you have not played yet, tap the link and play today: {link}',
    ur: '\u200F📣 کوئز ابھی کھلا ہے! اگر آپ نے ابھی تک نہیں کھیلا تو لنک پر ٹیپ کریں اور آج ہی کھیلیں: {link}',
  },
  tqListBody: {
    en: 'Your lessons, newest first. Pick one to make a quiz, resend its link, or get its report.',
    ur: 'آپ کے اسباق، نئے سے پرانے۔ کوئی ایک چنیں — quiz بنانے، link دوبارہ بھیجنے یا رپورٹ لینے کے لیے۔',
  },
  tqListButton: { en: 'Choose lesson', ur: 'سبق چنیں' },
  tqListSection: { en: 'Recent lessons', ur: 'حالیہ اسباق' },
  tqListHeader: { en: 'Lessons {from}–{to}', ur: 'اسباق {from}–{to}' },
  tqListEmpty: {
    en: 'No lessons yet. Record a lesson for coaching first — then /quiz can turn it into a quiz for your students.',
    ur: 'ابھی کوئی سبق نہیں۔ پہلے coaching کے لیے سبق ریکارڈ کریں — پھر ⁦/quiz⁩ اسے طلبہ کے لیے quiz بنا دے گا۔',
  },
  // Nothing to list while /quiz lists lesson plans too (QUIZ_MENU_LESSON_ROWS on):
  // no recording long enough to quiz AND no lesson plan taken in 30 days. Names
  // both doors; tqListEmpty stays the line for the recordings-only menu.
  tqListEmptyPlans: {
    en: 'No lessons yet. Once you take a lesson plan or record a lesson for coaching, /quiz can turn it into a quiz for your students.',
    ur: 'ابھی کوئی سبق نہیں۔ سبق کا منصوبہ لینے یا coaching کے لیے سبق ریکارڈ کرنے کے بعد ⁦/quiz⁩ اسے طلبہ کے لیے quiz بنا دے گا۔',
  },
  // ONE phrase for "nothing made yet" — a lesson with no quiz row AND a quiz only
  // offered (not answered, or waiting for its language): tqRowNoQuiz here,
  // tqFlowStatusNone in the Flow, the same words.
  tqRowNoQuiz: { en: 'No quiz yet', ur: 'ابھی quiz نہیں' },
  // A recording held for its subject; tqFlowStatusHeld in the Flow, the same words.
  tqRowHeld: { en: 'Under review', ur: 'زیرِ نظرثانی' },
  // WHERE a row in /quiz came from — first in the list row's description and in
  // the Flow item's metadata line, on every row. Noun phrases, so no verb can
  // agree with anyone. «سبق کے منصوبے» is the catalog's own phrase for a lesson
  // plan (tqFlowActionMakeDescLp, tqHandoffIntroLp); "transcript" has no Urdu a
  // teacher uses — what they made was a recording of their class.
  tqRowFromLessonPlan: { en: 'From lesson plan', ur: 'سبق کے منصوبے سے' },
  tqRowFromTranscript: { en: 'From transcript', ur: 'کلاس کی ریکارڈنگ سے' },
  tqRowMaking: { en: 'Being made…', ur: 'تیار ہو رہا ہے…' },
  tqRowSent: { en: 'Sent · {started} started · {finished} done', ur: 'بھیجا، {started} نے شروع، {finished} مکمل' },
  tqRowReportSent: { en: 'Report sent · {finished} done', ur: 'رپورٹ بھیجی، {finished} مکمل' },
  tqRowFailed: { en: 'Failed — tap to retry', ur: 'نہیں بنا — دوبارہ tap' },
  // The lp_v8 row: tapping it cannot retry (no session), so it does not say so.
  tqRowFailedLp: { en: 'Didn’t work', ur: 'نہیں بن سکا' },
  tqRowOlder: { en: 'Older lessons…', ur: 'پرانے اسباق…' },
  tqRowOlderDesc: { en: 'The next 9, going back', ur: 'اگلے 9، اور پیچھے' },
  // The date is here because she is choosing between lessons, and two lessons
  // can carry the same topic in one term.
  tqQuizStatus: {
    en: '*{topic}*\n{date} · {started} started · {finished} finished.\n\nResend the link, or regenerate the report?',
    ur: '\u200F*{topic}*\n{date}، {started} نے شروع کیا، {finished} مکمل۔\n\n\u200Flink دوبارہ بھیجیں، یا رپورٹ دوبارہ بنائیں؟',
  },
  tqLinkButton: { en: 'Resend link', ur: 'دوبارہ link بھیجیں' },
  // Both ≤ 20 code points in both languages — a WhatsApp button title cap.
  tqReportButton: { en: 'Regenerate report', ur: 'رپورٹ دوبارہ بنائیں' },
  tqBackButton: { en: 'Back to lessons', ur: 'اسباق پر واپس' },
  tqNoReportYet: {
    en: 'No one has finished this quiz yet, so there is nothing to report. Resend the link?',
    ur: 'ابھی کسی نے یہ quiz مکمل نہیں کیا، اس لیے رپورٹ کے لیے کچھ نہیں۔ link دوبارہ بھیجیں؟',
  },
  // quiz_report_send_checked on: the teacher asked for their report from /quiz and WhatsApp did not take it. Never
  // tqNoReportYet here — children finished. {link} is the class report page the report carried; without one, the
  // second key. Two keys, not one with an optional placeholder (resolveUx throws on a missing one).
  tqReportNotThrough: {
    en: "Your report didn't come through on WhatsApp. You can see it here: {link}",
    ur: '\u200Fآپ کی رپورٹ واٹس ایپ پر نہیں پہنچ سکی۔ رپورٹ یہاں دیکھیں:\n{link}',
  },
  tqReportNotThroughNoLink: {
    en: "Your report didn't come through on WhatsApp. Please type /quiz again in a few minutes.",
    ur: 'آپ کی رپورٹ واٹس ایپ پر نہیں پہنچ سکی۔ براہِ کرم چند منٹ بعد دوبارہ ⁦/quiz⁩ بھیجیں۔',
  },
  // Names the refetch: the whole point of the button is that a child who
  // finished since the last report is counted this time.
  tqReportComing: {
    en: 'Recounting now — every student who has finished since the last report is included. One moment…',
    ur: 'ابھی دوبارہ گنا جا رہا ہے — پچھلی رپورٹ کے بعد جس نے بھی مکمل کیا وہ بھی شامل ہے۔ ایک لمحہ…',
  },
  tqNotYours: {
    en: 'I couldn’t find that lesson. Send /quiz to see your lessons.',
    ur: 'وہ سبق نہیں ملا۔ اپنے اسباق دیکھنے کے لیے ⁦/quiz⁩ بھیجیں۔',
  },
  tqYourTeacher: { en: 'Your teacher', ur: 'آپ کے استاد' },
  tqTeacherNamed: { en: 'Teacher {name}', ur: 'استاد {name}' },
  tqTodaysLesson: { en: 'today’s lesson', ur: 'آج کا سبق' },
  // The column heads of a place-value picture (the `base_ten` figure) on a
  // child's question. Drawn above each column, never with a number beside them.
  tqPlaceThousands: { en: 'Thousands', ur: 'ہزار' },
  tqPlaceHundreds: { en: 'Hundreds', ur: 'سینکڑے' },
  tqPlaceTens: { en: 'Tens', ur: 'دہائیاں' },
  tqPlaceOnes: { en: 'Ones', ur: 'اکائیاں' },
  tqLessonWord: { en: 'Lesson', ur: 'سبق' },
  // The nudge a teacher gets when almost nobody has started a quiz. {topic} and
  // each title in {topics} arrive ALREADY bold and isolated (*⁨title⁩*, built
  // by transcript-quiz-nudge titled()): a title's script is not the sentence's
  // (an Urdu title in an English nudge and vice versa), and a title can contain
  // the list comma itself, so neither the separator nor the bidi algorithm can
  // be trusted to show where one title ends. The count has three forms — none,
  // one, several — because "0 student(s)" is not a sentence. Urdu verbs agree
  // with the quiz (کیا ہے، کیے), never with the teacher or a child.
  tqNudgeNone: {
    en: 'No one has started your quiz on {topic} yet. Worth forwarding the link to the class group again?',
    ur: '\u200F{topic} پر آپ کے quiz کو ابھی تک کسی نے شروع نہیں کیا۔ link دوبارہ class group میں forward کر دیں؟',
  },
  tqNudgeOne: {
    en: 'One student has started your quiz on {topic} so far. Worth forwarding the link to the class group again?',
    ur: '\u200F{topic} پر آپ کے quiz کو اب تک ایک طالب علم نے شروع کیا ہے۔ link دوبارہ class group میں forward کر دیں؟',
  },
  tqNudge: {
    en: '{started} students have started your quiz on {topic} so far. Worth forwarding the link to the class group again?',
    ur: '\u200F{topic} پر آپ کے quiz کو اب تک {started} طلبہ نے شروع کیا ہے۔ link دوبارہ class group میں forward کر دیں؟',
  },
  tqNudgeMany: {
    en: '{count} of your quizzes have had almost nobody start yet: {topics}. Worth forwarding the links to the class group again?',
    ur: '\u200Fآپ کے {count} quiz ابھی تک تقریباً کسی نے شروع نہیں کیے: {topics}۔ link دوبارہ class group میں forward کر دیں؟',
  },

  // ─── /quiz as ONE WhatsApp Flow (docs/flows/transcript-quiz-flow.json) ───
  //
  // Every string here is rendered INSIDE a Flow screen, so the caps are Meta's
  // Flow JSON caps, not WhatsApp's message caps, and they are tighter than they
  // look. Measured in CODE POINTS, verified in tests/quiz/transcript-quiz-flow-strings.test.js:
  //
  //   NavigationList item  main-content.title 30 · description 20 · metadata 80
  //   TextHeading 80 · TextBody 4096 · Footer label 35
  //   RadioButtonsGroup option title 30 · description 300
  //   screen title 30
  //   the chat bubble that OPENS the Flow: header 60 · body 1024 · CTA 20
  //
  // The item description is 20 — a quarter of a WhatsApp list row's 72 — which
  // is why the status strings below are their own short keys instead of reusing
  // tqRow*, and why the full topic lives in the 80-code-point metadata.
  // The teacher is "you"; no gendered pronoun in either language.

  // The chat bubble that carries the Flow.
  tqFlowChatHeader: { en: '📝 Your quizzes', ur: '📝 آپ کے quizzes' },
  tqFlowChatBody: {
    en: 'Your lessons, newest first. Open one to see how the class did, get its report, or resend its link — all in here, without leaving this screen.',
    ur: 'آپ کے اسباق، نئے سے پرانے۔ کوئی ایک کھولیں — کلاس کا نتیجہ دیکھیں، رپورٹ لیں یا link دوبارہ بھیجیں، سب اسی سکرین میں۔',
  },
  tqFlowChatCta: { en: 'Open', ur: 'کھولیں' },

  // Screen titles (≤ 30).
  tqFlowLessonsTitle: { en: 'Your lessons', ur: 'آپ کے اسباق' },
  tqFlowLessonTitle: { en: 'This lesson', ur: 'یہ سبق' },
  tqFlowDoneTitle: { en: 'On its way', ur: 'بھیجا جا رہا ہے' },

  // The lesson row's status, in the 20-code-point description slot.
  tqFlowStatusNone: { en: 'No quiz yet', ur: 'ابھی quiz نہیں' },
  tqFlowStatusHeld: { en: 'Under review', ur: 'زیرِ نظرثانی' },
  tqFlowStatusMaking: { en: 'Being made…', ur: 'تیار ہو رہا ہے…' },
  tqFlowStatusSent: { en: '{started} started', ur: '\u200F{started} نے شروع' },
  tqFlowStatusReport: { en: 'Report sent · {finished}', ur: 'رپورٹ بھیجی · {finished}' },
  tqFlowStatusFailed: { en: 'Didn’t work', ur: 'نہیں بن سکا' },

  // The paging rows. Tapping one asks the endpoint for the next slice and the
  // endpoint answers with THIS SAME screen — the teacher never leaves the Flow.
  tqFlowOlder: { en: 'Older lessons…', ur: 'پرانے اسباق…' },
  tqFlowNewer: { en: 'Newer lessons…', ur: 'نئے اسباق…' },
  tqFlowPageNum: { en: 'Page {page}', ur: 'صفحہ {page}' },
  tqFlowOlderMeta: { en: 'The next {n}, going further back', ur: 'اگلے {n}، اس سے بھی پیچھے' },

  // The one row a NavigationList must still carry when there is nothing to
  // list: Meta needs at least one item, and an empty screen is a dead end.
  // `/quiz` normally never opens the Flow on an empty list — the dispatch sends
  // the plain "no lessons yet" message instead — so this is the race, not the
  // usual path.
  tqFlowEmptyTitle: { en: 'No lessons yet', ur: 'ابھی کوئی سبق نہیں' },
  tqFlowEmptyDesc: { en: 'Record one first', ur: 'پہلے ریکارڈ کریں' },
  tqFlowEmptyMeta: {
    en: 'Record a lesson for coaching, then /quiz turns it into a quiz.',
    ur: 'پہلے coaching کے لیے سبق ریکارڈ کریں، پھر ⁦/quiz⁩ اس کا quiz بنا دے گا۔',
  },
  // The same empty row while /quiz lists lesson plans too (QUIZ_MENU_LESSON_ROWS on).
  tqFlowEmptyDescPlans: { en: 'Nothing here yet', ur: 'ابھی کچھ نہیں' },
  tqFlowEmptyMetaPlans: {
    en: 'Take a lesson plan or record a lesson, then /quiz turns it into a quiz.',
    ur: 'سبق کا منصوبہ لیں یا سبق ریکارڈ کریں، پھر ⁦/quiz⁩ اس کا quiz بنا دے گا۔',
  },
  tqFlowNewerMeta: { en: 'Back to the {n} more recent lessons', ur: 'پچھلے {n} حالیہ اسباق پر واپس' },

  // The lesson screen: heading, sub-line, and the live results.
  tqFlowLessonSub: { en: '{date} · {subject} · {status}', ur: '\u200F{date} · {subject} · {status}' },
  tqFlowLessonSubNoSubject: { en: '{date} · {status}', ur: '\u200F{date} · {status}' },
  tqFlowResultsHead: {
    en: '{started} started · {finished} finished · average {avg}%',
    ur: '\u200F{started} نے شروع کیا، {finished} نے مکمل، اوسط \u2066{avg}%\u2069',
  },
  tqFlowResultsStartedOnly: {
    en: '{started} started · nobody has finished yet',
    ur: '\u200F{started} نے شروع کیا، ابھی کسی نے مکمل نہیں کیا',
  },
  tqFlowResultsNobody: {
    en: 'Nobody has opened this quiz yet. Resend the link and it will show up here as students take it.',
    ur: 'ابھی کسی نے یہ quiz نہیں کھولا۔ link دوبارہ بھیجیں — طلبہ کے حل کرتے ہی نتیجہ یہیں نظر آئے گا۔',
  },
  tqFlowResultsNoQuiz: {
    en: 'No quiz has been made from this lesson yet. Making one takes about a minute.',
    ur: 'اس سبق سے ابھی کوئی quiz نہیں بنا۔ بنانے میں تقریباً ایک منٹ لگتا ہے۔',
  },
  tqFlowResultsMaking: {
    en: 'The quiz is being made — about a minute. It will arrive in your chat with the message to forward.',
    ur: '\u200Fquiz تیار ہو رہا ہے — تقریباً ایک منٹ۔ آگے بھیجنے والے پیغام کے ساتھ آپ کی chat میں آ جائے گا۔',
  },
  // An lp_v8 quiz was written from the lesson PLAN — no recording to name.
  // No "try again": /quiz cannot re-make it without a session (PLAN_R8 §3.4).
  tqFlowResultsFailedLp: {
    en: 'This quiz could not be made from the lesson plan. The next lesson you plan can have a quiz of its own.',
    ur: 'اس lesson plan سے quiz نہیں بن سکا۔ اگلے سبق کا plan بنے گا تو اس کا اپنا quiz بن سکتا ہے۔',
  },
  // WHY a lesson-plan quiz failed, on its /quiz Flow lesson screen: the chat's
  // own reason split (tqFailedLp*), without the chat's "send /quiz" tail — the
  // teacher is already in /quiz. Followed by the remake hint or the next-lesson
  // line. Passive / first person in Urdu: gender-neutral.
  tqFlowResultsFailedLpModel: {
    en: 'Something went wrong on my side while writing this quiz, so it could not be finished. The problem was not your lesson plan.',
    ur: '\u200Fquiz لکھتے ہوئے میری طرف سے خرابی ہو گئی، اس لیے یہ مکمل نہیں ہو سکا۔ مسئلہ lesson plan میں نہیں تھا۔',
  },
  tqFlowResultsFailedLpUnusable: {
    en: 'This lesson plan doesn’t have enough of the lesson in it to write a quiz from.',
    ur: 'اس lesson plan میں اتنا سبق موجود نہیں کہ اس سے quiz بن سکے۔',
  },
  tqFlowResultsFailedLpSource: {
    en: 'I couldn’t open this lesson plan, so there was nothing to write the quiz from.',
    ur: 'اس سبق کا lesson plan نہیں کھل سکا، اس لیے quiz بنانے کے لیے کچھ نہیں تھا۔',
  },
  tqFlowResultsFailedLpChecks: {
    en: 'The quiz written from this lesson plan was held back: some of its questions or answers were not clear or right enough to send to children.',
    ur: 'اس lesson plan سے بنا quiz روک لیا گیا — اس کے کچھ سوالات یا جوابات اتنے واضح یا درست نہیں تھے کہ بچوں کو بھیجے جا سکیں۔',
  },
  // Generate report on a quiz no child has finished (the teacher's own test run
  // does not count): the report service would decline, so the screen says so
  // instead of promising a report that never comes.
  tqFlowResultsNothingToReport: {
    en: 'No student has finished this quiz yet, so there is nothing to report. Resend the link — once students finish, the report can be made here.',
    ur: 'ابھی کسی نے یہ quiz مکمل نہیں کیا، اس لیے رپورٹ کے لیے کچھ نہیں۔ link دوبارہ بھیجیں — طلبہ کے مکمل کرنے کے بعد رپورٹ یہیں سے بن سکتی ہے۔',
  },
  // A lesson-plan quiz that was never made (declined, skipped, cancelled).
  tqFlowResultsNoQuizLp: {
    en: 'No quiz was made for this lesson. The next lesson you plan can have a quiz of its own.',
    ur: 'اس سبق کا quiz نہیں بنا۔ اگلے سبق کا plan بنے گا تو اس کا اپنا quiz بن سکتا ہے۔',
  },
  // The generate job could not be queued — the quiz was never started.
  tqFlowResultsFailedLpStart: {
    en: 'This quiz could not be started on my side. The problem was not your lesson plan.',
    ur: 'یہ quiz میری طرف سے شروع نہیں ہو سکا۔ مسئلہ lesson plan میں نہیں تھا۔',
  },
  tqFlowResultsRemakeHint: {
    en: 'Choose “Make it again” to try once more — about a minute.',
    ur: 'دوبارہ کوشش کے لیے «دوبارہ بنائیں» چنیں — تقریباً ایک منٹ۔',
  },
  tqFlowResultsNextLesson: {
    en: 'The next lesson you plan can have a quiz of its own.',
    ur: 'اگلے سبق کا plan بنے گا تو اس کا اپنا quiz بن سکتا ہے۔',
  },
  // A 6-12 quiz that could not start because its source is switched off where
  // this screen is drawn: it becomes "Make it again" once the source is back,
  // so the screen says to come back — not "the next lesson".
  tqFlowResultsLater: {
    en: 'Open this lesson here again a little later to make it.',
    ur: 'کچھ دیر بعد یہ سبق یہاں دوبارہ کھولیں اور quiz بنائیں۔',
  },
  tqFlowResultsFailed: {
    en: 'The last attempt did not produce a good quiz from this lesson’s recording. You can try again.',
    ur: 'پچھلی کوشش میں اس سبق کی ریکارڈنگ سے اچھا quiz نہیں بن سکا۔ دوبارہ کوشش کی جا سکتی ہے۔',
  },
  // The same failure on the /quiz Flow lesson screen when it was the MODEL's
  // (tqCouldNotMakeModel, without the chat's "send /quiz" — the teacher is in
  // /quiz, and the Make choices sit right under this line).
  tqFlowResultsFailedModel: {
    en: 'Something went wrong on my side while writing this quiz, so it could not be finished. The problem was not your recording. You can try again.',
    ur: '‏quiz لکھتے ہوئے میری طرف سے خرابی ہو گئی، اس لیے یہ مکمل نہیں ہو سکا۔ مسئلہ آپ کی ریکارڈنگ میں نہیں تھا۔ دوبارہ کوشش کی جا سکتی ہے۔',
  },
  // builds_off on a recording's quiz, on the /quiz lesson screen (config/quiz-build-switch): never
  // started, so nothing about writing it.
  tqFlowResultsFailedStart: {
    en: 'This quiz could not be started on my side. The problem was not your recording. You can try again a little later.',
    ur: 'یہ quiz میری طرف سے شروع نہیں ہو سکا۔ مسئلہ آپ کی ریکارڈنگ میں نہیں تھا۔ کچھ دیر بعد دوبارہ کوشش کی جا سکتی ہے۔',
  },
  // The chat's tqCouldNotMakeAuthor on the lesson screen: the questions never
  // passed our checks (validator_failed, and every row written before reasons
  // were stored). Ours, not the recording's; the Make choices sit right below.
  tqFlowResultsFailedAuthor: {
    en: 'Last time I couldn’t write good enough questions from this lesson. The problem was on my side, not your recording. You can make it again.',
    ur: 'پچھلی بار اس سبق سے اچھے سوالات نہیں بن سکے۔ مسئلہ میری طرف سے تھا، آپ کی ریکارڈنگ میں نہیں۔ دوبارہ بنایا جا سکتا ہے۔',
  },
  // The chat's tqFailedKeyDisagreement on the lesson screen: the blind solve
  // held the quiz back. Passive in Urdu — no verb agrees with the teacher.
  tqFlowResultsFailedKeys: {
    en: 'The last quiz from this lesson was held back: when I checked it, some questions had a wrong or unclear answer, and I won’t send children a wrong answer. You can make it again.',
    ur: 'اس سبق کا پچھلا quiz روک لیا گیا — جانچ میں کچھ سوالات کے جواب غلط یا غیر واضح نکلے، اور بچوں کو غلط جواب نہیں بھیجا جا سکتا۔ دوبارہ بنایا جا سکتا ہے۔',
  },
  tqFlowEachStudent: { en: 'How each student did', ur: 'ہر طالب علم کا نتیجہ' },
  // The score is ONE left-to-right atom (digits, slash, brackets, per-cent), so
  // it arrives already wrapped in LRI…PDI from the endpoint — in an Urdu line
  // an un-isolated `8/8 (100%)` after an Urdu name renders as `(%100) 8/8`.
  tqFlowStudentLine: { en: '• {name}{klass} — {score}', ur: '• {name}{klass} — {score}' },
  // The paragraph mark for a LIST of lines built from data (the /quiz results
  // block, the class report's text fallback). A catalog string opens with its
  // own mark where it needs one (above); a list line such as "• \u2068name\u2069 —
  // \u2066score\u2069" cannot — its only strong characters sit inside isolates, so a
  // phone finds none and falls back to left-to-right (Android and iOS differ on
  // whether they look inside an isolate). text-format markLines() opens every
  // line with this: U+200E in English, U+200F in Urdu. One code point per line.
  lineDirMark: { en: '\u200E', ur: '\u200F' },
  tqFlowStillGoing: { en: 'Still going: {names}', ur: 'ابھی حل کر رہے ہیں: {names}' },
  // Not finished and not taking it now: the child typed STOP, or the quiz
  // stopped on our side (an `incomplete` session), or it ran out of time.
  tqFlowStopped: { en: 'Stopped before the end: {names}', ur: '\u200Fquiz بیچ میں روک دیا گیا: {names}' },
  tqFlowMoreStudents: { en: '…and {n} more', ur: '…اور {n} مزید' },
  tqFlowUnnamed: { en: 'Unnamed', ur: 'بےنام' },

  // The actions, as the options of a single radio group under the results.
  tqFlowActionsLabel: { en: 'What next?', ur: 'اب کیا کریں؟' },
  tqFlowActionReport: { en: 'Generate report', ur: 'رپورٹ بنائیں' },
  tqFlowActionReportDesc: {
    en: 'Counted again right now — everyone who has finished since the last report is in it.',
    ur: 'ابھی دوبارہ گنا جائے گا — پچھلی رپورٹ کے بعد جس نے بھی مکمل کیا وہ بھی شامل ہو گا۔',
  },
  tqFlowActionLink: { en: 'Resend link', ur: '\u200Flink دوبارہ بھیجیں' },
  tqFlowActionLinkDesc: {
    en: 'The PDF, then the message to forward — the same link as before, never a new one.',
    ur: '‏PDF، پھر آگے بھیجنے والا پیغام — وہی پرانا link، نیا نہیں۔',
  },
  tqFlowActionMake: { en: 'Make the quiz', ur: '\u200Fquiz بنائیں' },
  tqFlowActionMakeIn: { en: 'Make it in {language}', ur: '\u200F{language} میں بنائیں' },
  tqFlowActionMakeDesc: {
    en: '8 questions from what you taught in this lesson. About a minute.',
    ur: 'اس سبق میں آپ نے جو پڑھایا، اس پر 8 سوالات۔ تقریباً ایک منٹ۔',
  },
  // The same choice on a quiz born from a lesson PLAN, whose teacher has still
  // to pick the quiz language. Planned, never "taught" — nobody heard the lesson.
  // The two choices on a FAILED lesson-plan quiz. Radio option: title ≤ 30,
  // description ≤ 300 code points.
  tqFlowActionRemake: { en: 'Make it again', ur: 'دوبارہ بنائیں' },
  tqFlowActionRemakeDesc: {
    en: 'A fresh try from the same lesson plan. About a minute.',
    ur: 'اسی lesson plan سے نئی کوشش۔ تقریباً ایک منٹ۔',
  },
  tqFlowActionDone: { en: 'Done', ur: 'ٹھیک ہے' },
  tqFlowActionDoneDesc: { en: 'Close this for now.', ur: 'ابھی کے لیے بند کریں۔' },
  tqFlowActionMakeDescLp: {
    en: '8 questions on the lesson you planned. About a minute.',
    ur: 'آپ کے سبق کے منصوبے پر ۸ سوال۔ تقریباً ایک منٹ۔',
  },
  tqFlowContinue: { en: 'Continue', ur: 'آگے بڑھیں' },
  tqFlowClose: { en: 'Close', ur: 'بند کریں' },

  // The terminal screen, one per action.
  tqFlowDoneReportHead: { en: 'Your report is on its way', ur: 'آپ کی رپورٹ آ رہی ہے' },
  tqFlowDoneReportBody: {
    en: 'Recounting now. The report will arrive in your chat in a minute or two — the class summary, how each student did, and what is worth reteaching.',
    ur: 'ابھی دوبارہ گنا جا رہا ہے۔ ایک دو منٹ میں رپورٹ آپ کی chat میں آ جائے گی — کلاس کا خلاصہ، ہر طالب علم کا نتیجہ، اور کیا دوبارہ پڑھانا ہے۔',
  },
  tqFlowDoneLinkHead: { en: 'The link is on its way', ur: '\u200Flink بھیجا جا رہا ہے' },
  tqFlowDoneLinkBody: {
    en: 'The PDF first, then the message to forward to your class group. It carries the same link as before.',
    ur: 'پہلے PDF، پھر وہ پیغام جو class group میں forward کرنا ہے۔ اس میں وہی پرانا link ہے۔',
  },
  tqFlowDoneMakeHead: { en: 'Making the quiz', ur: '\u200Fquiz بن رہا ہے' },
  tqFlowDoneMakeBody: {
    en: 'About a minute. The quiz and the message to forward will arrive in your chat.',
    ur: 'تقریباً ایک منٹ۔ quiz اور آگے بھیجنے والا پیغام آپ کی chat میں آ جائے گا۔',
  },
  tqFlowDoneWaitHead: { en: 'Still being made', ur: 'ابھی تیار ہو رہا ہے' },
  tqFlowDoneHeldHead: { en: 'Under review', ur: 'زیرِ نظرثانی' },
  tqFlowDoneHeldBody: {
    en: 'Quizzes for this subject are still being reviewed. Your other lessons are ready to quiz.',
    ur: 'اس مضمون کے quiz ابھی نظرثانی کے مرحلے میں ہیں۔ باقی اسباق کے quiz حاضر ہیں۔',
  },
  tqFlowDoneWaitBody: {
    en: 'About a minute. The quiz will arrive in your chat with the message to forward.',
    ur: 'تقریباً ایک منٹ۔ quiz آگے بھیجنے والے پیغام کے ساتھ آپ کی chat میں آ جائے گا۔',
  },

  // Snackbar errors — the endpoint returns the CURRENT screen with these, so a
  // fault is never a dead end.
  tqFlowErrPickAction: { en: 'Pick one of the options first.', ur: 'پہلے کوئی ایک آپشن منتخب کریں۔' },
  tqFlowErrNotYours: { en: 'That lesson could not be found.', ur: 'وہ سبق نہیں مل سکا۔' },
  tqFlowErrGeneric: { en: 'Something went wrong — try again.', ur: 'کچھ غلط ہو گیا — دوبارہ کوشش کریں۔' },
  // The lookup itself failed (not an unknown teacher): retry copy, both ≤ 60 code points.
  tqFlowErrLookup: { en: 'Could not load your lessons just now. Please tap again.', ur: 'ابھی آپ کے اسباق نہیں کھل سکے۔ دوبارہ tap کریں۔' },

  // ─── the teacher's /quiz HOME, quiz reports and class ask (W37 M3a) ──────
  // tqh* = the home's three reply buttons (20 cp each) and its body; tqr* =
  // "My quiz reports" (list rows: title 24 cp, description 72 cp) and the
  // report link; tqc* = "Which class is this quiz for?". A teacher is "آپ"
  // with plural verbs and imperatives — never a gendered stem.
  tqhBody: {
    en: '📝 *Quizzes*\n\nWhat would you like to do?\n\n*Make a quiz*: from your recent lesson plans and coaching lessons.\n*My quiz reports*: who played, scores and what to reteach, quiz by quiz.\n*Class progress*: all your quizzes by class and subject.',
    ur: '‏📝 *کوئز*\n\nایک چنیں:\n\n*کوئز بنائیں*: اپنے حالیہ سبق کے منصوبوں اور کوچنگ کے اسباق سے۔\n*میری کوئز رپورٹس*: کس نے کھیلا، اسکور اور کیا دوبارہ پڑھانا ہے، ہر کوئز کا الگ۔\n*کلاس کی پیش رفت*: آپ کے تمام کوئز، کلاس اور مضمون کے لحاظ سے۔',
  },
  tqhMake: { en: 'Make a quiz', ur: 'کوئز بنائیں' },
  tqhReports: { en: 'My quiz reports', ur: 'میری کوئز رپورٹس' },
  tqhClass: { en: 'Class progress', ur: 'کلاس کی پیش رفت' },
  tqrListHeader: { en: 'Quiz reports {from}–{to}', ur: 'کوئز رپورٹس {from}–{to}' },
  tqrListBody: {
    en: 'Tap a quiz to open its report: who played, each child\'s score and what to reteach.',
    ur: 'کسی کوئز پر ٹیپ کریں اور اس کی رپورٹ کھولیں: کس نے کھیلا، ہر بچے کا اسکور اور کیا دوبارہ پڑھانا ہے۔',
  },
  tqrListButton: { en: 'Choose quiz', ur: 'کوئز منتخب کریں' },
  tqrListSection: { en: 'Sent quizzes', ur: 'بھیجے گئے کوئز' },
  tqrRowPlayedOf: { en: '{played}/{of} played · avg {avg}%', ur: '{played}/{of} نے کھیلا · اوسط \u2066{avg}%\u2069' },
  tqrRowPlayed: { en: '{played} played · avg {avg}%', ur: '{played} نے کھیلا · اوسط \u2066{avg}%\u2069' },
  tqrRowNoOne: { en: 'no one yet', ur: 'ابھی کسی نے نہیں کھیلا' },
  tqrRowOlder: { en: 'Older quizzes…', ur: 'پرانے کوئز…' },
  tqrRowOlderDesc: { en: 'See the quizzes sent before these', ur: 'ان سے پہلے بھیجے گئے کوئز دیکھیں' },
  tqrListEmpty: {
    en: 'No quiz has been sent to a class yet. Send /quiz and tap *Make a quiz* to make one.',
    ur: 'ابھی تک کسی کلاس کو کوئز نہیں بھیجا گیا۔ \u2066/quiz\u2069 بھیجیں اور *کوئز بنائیں* پر ٹیپ کریں۔',
  },
  tqrAllClasses: { en: 'all your classes', ur: 'آپ کی تمام کلاسز' },
  // The report link message carries the tapped row's counts (M3 review #1749); numbers isolated in Urdu.
  tqrCountsOf: {
    en: '{played} of {of} played · {left} still to play',
    ur: '⁦{of}⁩ میں سے ⁦{played}⁩ نے کھیلا · ⁦{left}⁩ ابھی باقی ہیں',
  },
  tqrCountsOfDone: { en: 'all {of} have played', ur: 'تمام ⁦{of}⁩ نے کھیل لیا' },
  tqrCountsPlayed: { en: '{played} played', ur: '⁦{played}⁩ نے کھیلا' },
  tqrCountsNone: { en: 'no one has played yet', ur: 'ابھی کسی نے نہیں کھیلا' },
  tqrCountsClasses: { en: 'every quiz, by class and subject', ur: 'ہر کوئز، کلاس اور مضمون کے لحاظ سے' },
  tqrLinkText: {
    en: 'Your report for *{topic}*: {counts}.\nOpen it here: {url}',
    ur: '*{topic}* کی رپورٹ: {counts}۔\nیہاں کھولیں: {url}',
  },
  tqrLinkTextRemind: {
    en: 'Your report for *{topic}*: {counts} — open it to remind them: {url}',
    ur: '*{topic}* کی رپورٹ: {counts} — اسے کھولیں اور کلاس کو یاد دہانی بھیجیں: {url}',
  },
  tqrLinkFailed: {
    en: 'I could not make the report link just now. Please try again in a minute.',
    ur: 'ابھی رپورٹ کا لنک نہیں بن سکا۔ ایک منٹ بعد دوبارہ کوشش کریں۔',
  },

  // ─── quiz chrome read by CHILDREN, in the quiz language ─────────────────
  // The share-link chain was English-only; a child taking an Urdu quiz now
  // reads Urdu around the questions too. A child is "آپ" with respectful
  // plural verbs — never a gendered guess.
  vqGreeting: {
    en: '👋 Assalam o Alaikum!\n\n*{teacher}* has sent you a quiz on *{topic}*.',
    ur: '\u200F👋 السلام علیکم!\n\n*{teacher}* نے آپ کو *{topic}* پر quiz بھیجا ہے۔',
  },
  // PLAN_R5 §1 D8 — a teacher opening her own class link (a self-test),
  // not a child. Chat body, no code-point cap. "test run" stays in Latin
  // letters in the Urdu line (an English technical term, no established
  // Urdu equivalent in this catalog).
  vqSelfTestStart: {
    en: 'This is your own test run — it won’t show up in your class report. Here goes!',
    ur: '\u200Fیہ آپ کا اپنا test run ہے — یہ آپ کی کلاس رپورٹ میں شامل نہیں ہوگا۔ چلیں شروع کریں!',
  },
  // An OLD wa.me quiz link (handed out before the web quiz) answered with one
  // link button to the web page (web-quiz-old-link.js). Read by CHILDREN in the
  // quiz language; the button is capped at 20 code points. Urdu: imperatives
  // only (دبائیں), the verb agrees with the quiz (کھلے گا) — never with the child.
  // {button} is vqOldLinkBtn itself, filled in by the sender, so the body names the
  // button exactly as it renders; "nothing to type" because children who did not
  // tap typed a name instead (the old chat quiz's next step).
  vqOldLinkBody: {
    en: '👋 Assalam o Alaikum!\n\n*{teacher}* has sent you a quiz on *{topic}*.\n\n👇 Tap *{button}* below. The quiz opens here in WhatsApp, so there is no need to type anything.',
    ur: '\u200F👋 السلام علیکم!\n\n*{teacher}* نے آپ کو *{topic}* پر quiz بھیجا ہے۔\n\n👇 نیچے *{button}* کا بٹن دبائیں۔ quiz یہیں WhatsApp میں کھلے گا، کچھ لکھنے کی ضرورت نہیں۔',
  },
  vqOldLinkSelfTestBody: {
    en: 'This is your own test run — it won’t show up in your class report. Tap the button to open it.',
    ur: '\u200Fیہ آپ کا اپنا test run ہے — یہ آپ کی کلاس رپورٹ میں شامل نہیں ہوگا۔ کھولنے کے لیے بٹن دبائیں۔',
  },
  vqOldLinkBtn: { en: 'Start quiz', ur: 'کوئز شروع کریں' },
  // Web quiz read-aloud: maths operators as the voice says them (never shown; web-quiz-publish voiceText).
  wqSayMinus: { en: 'minus', ur: 'منفی' },
  wqSayTimes: { en: 'times', ur: 'ضرب' },
  wqSayDividedBy: { en: 'divided by', ur: 'تقسیم' },
  wqSayEqualsBlank: { en: 'what?', ur: 'کتنے؟' },
  // Web quiz read-aloud, maths the voice misreads as symbols (never shown; web-quiz-say-maths.js, bd-764qsf):
  // brackets round a sum, a power, |a|, a number with its own sign in brackets. {x} and {n} are maths, kept as written.
  wqSayOpenBracket: { en: 'open bracket', ur: 'بریکٹ شروع' },
  wqSayCloseBracket: { en: 'close bracket', ur: 'بریکٹ ختم' },
  // Urdu reads x² as «x مربع» (never «x کا مربع», which makes 6x² the square of 6x).
  wqSaySquared: { en: 'squared', ur: 'مربع' },
  wqSayCubed: { en: 'cubed', ur: 'مکعب' },
  wqSayToThePower: { en: 'to the power of {n}', ur: 'کی قوت {n}' },
  wqSayAbsoluteValue: { en: 'the absolute value of {x}', ur: '{x} کی مطلق قیمت' },
  wqSayNegative: { en: 'negative', ur: 'منفی' },
  wqSayPositive: { en: 'positive', ur: 'مثبت' },
  // Web quiz read-aloud, said after the child answers in place of "option C" (never shown; web-quiz-publish spoken()).
  wqSayRightAnswer: { en: 'the right answer', ur: 'صحیح جواب' },
  wqSayYourAnswer: { en: 'your answer', ur: 'آپ کا جواب' },
  wqSayOtherAnswer: { en: 'another answer', ur: 'دوسرا جواب' },
  vqWelcomeBack: {
    en: 'Good to see you again, {name} — let’s begin!',
    ur: '\u200F{name}، آپ کو دوبارہ دیکھ کر خوشی ہوئی — چلیں شروع کریں!',
  },
  vqWhoIsTaking: {
    en: 'Who is taking it today?\n\n{names}\n{n}. Someone else\n\nReply with the number.',
    ur: 'آج کون quiz دے رہا ہے؟\n\n{names}\n{n}. کوئی اور\n\nنمبر لکھ کر جواب دیں۔',
  },
  vqReplyNumber: {
    en: 'Please reply with just the number — 1 to {n}.',
    ur: 'براہِ کرم صرف نمبر لکھیں — 1 سے {n} تک۔',
  },
  vqAskName: { en: 'First — what is your name?', ur: 'پہلے — آپ کا نام کیا ہے؟' },
  vqAskNameAgain: { en: 'No problem — what is your name?', ur: 'کوئی بات نہیں — آپ کا نام کیا ہے؟' },
  vqAskNameMissed: {
    en: 'I didn’t catch your name — what should I call you?',
    ur: 'نام سمجھ نہیں آیا — آپ کو کیا کہہ کر پکاریں؟',
  },
  vqAskClass: {
    en: 'Thanks {name}! And which class are you in? (for example: Grade 4)',
    ur: 'شکریہ {name}! آپ کس جماعت میں ہیں؟ (مثلاً: جماعت 4)',
  },
  vqLetsBegin: { en: 'Great — {who}. Let’s begin!', ur: 'بہت خوب — {who}۔ چلیں شروع کریں!' },
  vqLetsBeginName: { en: 'Let’s begin, {name}!', ur: '\u200F{name}، چلیں شروع کریں!' },
  // The {who} of vqLetsBegin when the child gave a class too. Each typed value
  // is a first-strong isolate (its script is whatever the child typed): a Latin
  // class such as "1-B" after an Urdu word is otherwise painted "B-1", and an
  // Urdu name in the English line drags the class to its left. The separator
  // is language data — Urdu's comma is `،`, never `,`.
  vqWhoNameClass: { en: '\u2068{name}\u2069, \u2068{cls}\u2069', ur: '\u2068{name}\u2069، \u2068{cls}\u2069' },
  vqExpired: {
    en: 'That quiz link has expired. Ask your teacher for a new one!',
    ur: 'یہ quiz link ختم ہو چکا ہے۔ اپنے ٹیچر سے نیا link لیں!',
  },

  // ─── the join Flow a child we have never met opens (screen WHO) ─────────
  // Every word on that screen arrives as navigate-mode screen data
  // (docs/flows/student-join-flow-v2.json binds each one to ${data.*}), so one
  // published asset speaks the quiz language. Caps, in code points: the Flow
  // CTA 20, the screen title 30, TextHeading 80, a TextInput label 20 and its
  // helper-text 80, the Footer label 35. The class example keeps the ASCII
  // digit of vqAskClass, the chat path asking the same question, so the two
  // paths suggest one way of writing a class.
  vqJoinFlowButton: { en: 'Start', ur: 'شروع کریں' },
  vqJoinTitle: { en: 'Before we start', ur: 'شروع کرنے سے پہلے' },
  vqJoinHeading: {
    en: '{teacher} has sent you a quiz',
    ur: '‏{teacher} نے آپ کو quiz بھیجا ہے',
  },
  vqJoinNameLabel: { en: 'Your name', ur: 'آپ کا نام' },
  vqJoinNameHelp: {
    en: 'So your teacher can see how you did',
    ur: 'تاکہ آپ کے ٹیچر دیکھ سکیں کہ آپ نے کیسا کیا',
  },
  vqJoinClassLabel: { en: 'Your class', ur: 'آپ کی جماعت' },
  vqJoinClassHelp: { en: 'For example: Grade 4, or 1-B', ur: 'مثلاً: جماعت 4' },
  vqJoinSubmit: { en: 'Start the quiz', ur: '‏quiz شروع کریں' },
  vqHereWeGo: { en: 'Here we go — {n} questions. Take your time!', ur: 'چلیں — {n} سوال ہیں۔ آرام سے کریں!' },
  vqQuestionOf: { en: '*Question {i} of {n}*', ur: '*سوال {i} از {n}*' },
  vqChooseAnswer: { en: 'Choose answer', ur: 'جواب چنیں' },
  vqOptions: { en: 'Options', ur: 'جوابات' },
  // Web quiz figures: the label on a drawing and the line the voice says before the stem.
  // Never a count or a value — the picture may BE the question.
  wqFigBarsAlt: { en: 'Fraction bars', ur: 'کسر کی پٹیاں' },
  wqFigBarsSay: { en: 'Look at the bars.', ur: 'پٹیوں کو دیکھیں۔' },
  wqFigNumberlineAlt: { en: 'A number line', ur: 'عددی لکیر' },
  wqFigNumberlineSay: { en: 'Look at the number line.', ur: 'عددی لکیر کو دیکھیں۔' },
  wqFigClockAlt: { en: 'A clock face', ur: 'گھڑی' },
  wqFigClockSay: { en: 'Look at the clock.', ur: 'گھڑی کو دیکھیں۔' },
  wqFigMoneyAlt: { en: 'Coins and notes', ur: 'سکے اور نوٹ' },
  wqFigMoneySay: { en: 'Look at the money.', ur: 'پیسوں کو دیکھیں۔' },
  wqFigShapeAlt: { en: 'A shape drawing', ur: 'شکل' },
  wqFigShapeSay: { en: 'Look at the shape.', ur: 'شکل کو دیکھیں۔' },
  wqFigGraphAlt: { en: 'A graph', ur: 'گراف' },
  wqFigGraphSay: { en: 'Look at the graph.', ur: 'گراف کو دیکھیں۔' },
  wqFigStepsAlt: { en: 'Steps in order', ur: 'مراحل' },
  wqFigStepsSay: { en: 'Look at the steps.', ur: 'مراحل کو دیکھیں۔' },
  wqFigTimelineAlt: { en: 'A timeline', ur: 'وقت کی لکیر' },
  wqFigTimelineSay: { en: 'Look at the timeline.', ur: 'وقت کی لکیر کو دیکھیں۔' },
  wqFigWordAlt: { en: 'A picture and a word with a missing letter', ur: 'تصویر اور لفظ' },
  wqFigWordSay: { en: 'Look at the picture and the word.', ur: 'تصویر اور لفظ کو دیکھیں۔' },
  wqFigPictureAlt: { en: 'A picture', ur: 'تصویر' },
  wqFigPictureSay: { en: 'Look at the picture.', ur: 'تصویر کو دیکھیں۔' },
  vqDoneFallback: {
    en: '🎉 All done!\n\nYou got *{correct} out of {total}* right ({pct}%).\n\n{tier}',
    ur: '🎉 مکمل!\n\nآپ نے *{total} میں سے {correct}* صحیح کیے ({pct}%)۔\n\n{tier}',
  },
  vqScoreCaption: {
    en: '🎉 All done!\n\nYou got *{correct} out of {total}* right ({pct}%). {starsLine}\n\n{tier}',
    ur: '🎉 مکمل!\n\nآپ نے *{total} میں سے {correct}* صحیح کیے ({pct}%)۔ {starsLine}\n\n{tier}',
  },
  // The caption's star sentence. Urdu inflects the noun AND the verb for one
  // star (ستارہ ملا) against several (ستارے ملے), so each count is its own
  // whole sentence here rather than a word swapped into one template.
  vqStarsEarned: { en: 'You’ve earned {stars} stars!', ur: 'آپ کو {stars} ستارے ملے!' },
  vqStarsEarnedOne: { en: 'You’ve earned {stars} star!', ur: 'آپ کو {stars} ستارہ ملا!' },
  // The share pictures' one forms (web_quiz_share_copy_one; web-quiz-art.template.js). Urdu inflects the noun and the
  // verb for one child («۱ بچے نے کھیلا», never «۱ بچوں نے کھیلا») and the noun for one kid («۱ بچہ»); English changes
  // only a bare count ("1 kid"). Picked where the line is drawn when the count is 1; 0 and 2 or more keep the picture's
  // own words. {n} and {of} are drawn numbers (the picture's own digits), never a name.
  wqArtPlayed_one: { en: 'played', ur: 'بچے نے کھیلا' },
  wqArtPlayedOf_one: { en: '{n} of {of} played', ur: '{of} میں سے {n} بچے نے کھیلا' },
  wqArtKids_one: { en: 'kid', ur: 'بچہ' },
  // The one child in words on the Urdu class table picture (web_quiz_end_polish): a lone «۱» reads as alif there.
  // English keeps its drawn number.
  wqArtPlayedWord_one: { en: '{n} played', ur: 'ایک بچے نے کھیلا' },
  wqArtPlayedOfWord_one: { en: '{n} of {of} played', ur: '{of} میں سے ایک بچے نے کھیلا' },
  // A school's sector on the school picture (web_quiz_share_bidi, SECT-1): its display name, never the stored key ("ict").
  wqArtSector_ict: { en: 'ICT', ur: 'آئی سی ٹی' },
  vqTierMastered: { en: 'Brilliant work!', ur: 'زبردست!' },
  vqTierDeveloping: {
    en: 'Nicely done — a little more practice and you’ll have it.',
    ur: 'بہت اچھا — تھوڑی اور مشق سے یہ پکا ہو جائے گا۔',
  },
  vqTierNeedsPractice: {
    en: 'Good effort — this one is worth another go.',
    ur: 'اچھی کوشش — یہ دوبارہ کرنے کے قابل ہے۔',
  },
  // Sent when NOTHING can be sent any more and the session ends unfinished. It
  // used to promise "here's how you did on the ones you got" and then score the
  // child on them — one answered question of eight read as 100%. No score
  // follows it now, so it must not promise one.
  vqTrouble: {
    en: 'I’m having trouble sending the questions right now, so this quiz has stopped here. Please try it again a little later.',
    ur: 'ابھی سوال بھیجنے میں مسئلہ ہو رہا ہے، اس لیے یہ quiz یہیں روک دیا گیا ہے۔ تھوڑی دیر بعد دوبارہ کوشش کریں۔',
  },
  // One question could not be sent and was skipped; the quiz carries on. {i} is
  // its position, the same number "Question {i} of {n}" would have shown, so the
  // gap in the numbering is explained. Passive in Urdu: gender-neutral.
  vqQuestionSkipped: {
    en: 'I couldn’t send question {i}, so I’ve skipped it.',
    ur: 'سوال {i} نہیں بھیجا جا سکا، اس لیے اسے چھوڑ دیا گیا ہے۔',
  },
  vqNoQuestions: {
    en: 'Sorry — I couldn’t load that quiz just now. Please try again later.',
    ur: 'معذرت — ابھی یہ quiz لوڈ نہیں ہو سکا۔ تھوڑی دیر بعد دوبارہ کوشش کریں۔',
  },
  // The /video quiz offer path — reached by teachers AND children from the video
  // library. In the run's language; the two lines that fire after the run's
  // state is gone (a lapsed offer, a tap after the quiz ended) read it from the
  // phone's last run. Urdu verbs agree with the quiz, the offer or the video
  // (ہو سکا، ہو چکی ہے، ملے گا), never with whoever is reading.
  vqOfferDeclined: {
    en: 'No problem — enjoy the video!',
    ur: 'کوئی بات نہیں — ویڈیو دیکھنے کا لطف اٹھائیں!',
  },
  vqOfferExpired: {
    en: 'That quiz offer has expired — pick the video again and I\'ll offer it fresh.',
    ur: 'اس quiz کی پیشکش ختم ہو چکی ہے — ویڈیو دوبارہ چنیں، quiz نئے سرے سے پیش کیا جائے گا۔',
  },
  vqStartFailed: {
    en: 'Sorry — I couldn\'t start that quiz. Please try again in a moment.',
    ur: 'معذرت — ابھی یہ quiz شروع نہیں ہو سکا۔ تھوڑی دیر بعد دوبارہ کوشش کریں۔',
  },
  // The child typed STOP mid-quiz. Nothing is scored; the teacher's report
  // lists the child as not finished.
  vqStopped: {
    en: 'Okay, I’ve stopped this quiz here. You can start it again later.',
    ur: 'ٹھیک ہے، یہ quiz یہیں روک دیا گیا ہے۔ اسے بعد میں دوبارہ شروع کیا جا سکتا ہے۔',
  },
  // "quiz" typed while a question is waiting on this handset (a child, or a
  // teacher's phone lent to one). The quiz is kept: nothing is scored or ended,
  // no menu is sent over the question. In the QUIZ's language. Urdu: the verb
  // agrees with "quiz" (چل رہا ہے), the rest are imperatives — never the reader.
  vqStillInQuiz: {
    en: 'You’re in the middle of a quiz — tap an answer to the question above, or type its letter. Type STOP to end the quiz.',
    ur: 'ابھی ایک quiz چل رہا ہے — اوپر والے سوال کا جواب tap کریں، یا اس کا حرف لکھیں۔ quiz ختم کرنے کے لیے STOP لکھیں۔',
  },
  vqQuizFinished: {
    en: 'That quiz has finished. Pick another video and I\'ll offer you a fresh one!',
    ur: 'یہ quiz ختم ہو چکا ہے۔ کوئی اور ویڈیو چنیں، اس کے ساتھ نیا quiz ملے گا!',
  },
  vqInviteAsk: {
    en: 'Want to send this quiz to a friend?\n\nI’ll tell you how they did once they finish.',
    ur: 'یہ quiz کسی دوست کو بھیجیں؟\n\nجب وہ مکمل کر لیں تو آپ کو بتایا جائے گا کہ انہوں نے کیسا کیا۔',
  },
  vqInviteYes: { en: 'Invite a friend', ur: 'دوست کو بھیجیں' },
  vqInviteNo: { en: 'No thanks', ur: 'نہیں، شکریہ' },
  // What the child forwards after tapping vqInviteYes. The second message is
  // read by the FRIEND, who is joining the same quiz, so it is in the quiz
  // language too. {name} is the inviter's first name only. In Urdu it always
  // sits before a postposition (کے خیال میں), so its fallback vqInviteFriend
  // is written in the oblique form (آپ کے دوست, never آپ کا دوست). The verb
  // agrees with "quiz" (آئے گا), never with either child.
  vqInviteForwardThis: {
    en: 'Here is the message — forward THIS one to your friend:',
    ur: 'یہ رہا پیغام — یہی پیغام اپنے دوست کو forward کریں:',
  },
  vqInviteMessage: {
    en: "📚 *Try this quiz!*\n\n{name} thinks you'd like this quiz on *{topic}*.\n\nTap here to start:\n{link}",
    ur: '‏📚 *یہ quiz کر کے دیکھیں!*\n\n{name} کے خیال میں *{topic}* پر یہ quiz آپ کو پسند آئے گا۔\n\nشروع کرنے کے لیے یہاں tap کریں:\n{link}',
  },
  vqInviteFriend: { en: 'Your friend', ur: 'آپ کے دوست' },
  vqInviteLinkFailed: {
    en: 'Sorry — I couldn\'t make that link just now. Try again in a moment.',
    ur: 'معذرت — ابھی link نہیں بن سکا۔ تھوڑی دیر بعد دوبارہ کوشش کریں۔',
  },
  // What the inviting child hears once their friend finishes. First name and
  // score only cross (operator decision), and it is never framed as a loss —
  // children show these to each other. Urdu: the verbs agree with the quiz or the
  // marks (کر لیا، آئے، ہیں), never with either child; {them} falls back to
  // vqInviteFriend's oblique form because a postposition (نے، کے) follows it.
  vqCompareMessage: {
    en: '🎯 *{them} finished your quiz!*\n\n{them}: *{theirs}/{outOf}*\nYou: *{mine}/{outOf}*\n\n{line}',
    ur: '‏🎯 *{them} نے آپ کا quiz مکمل کر لیا!*\n\n{them}: *{outOf} میں سے {theirs}*\nآپ: *{outOf} میں سے {mine}*\n\n{line}',
  },
  vqCompareBehind: {
    en: '{them} edged you this time — worth another go.',
    ur: 'اس بار {them} کے نمبر زیادہ آئے — ایک بار اور کوشش کر کے دیکھیں!',
  },
  vqCompareAhead: { en: 'You are still ahead. Nicely done.', ur: 'آپ اب بھی آگے ہیں۔ بہت خوب!' },
  vqCompareTie: {
    en: 'A dead heat — you both got the same.',
    ur: 'برابر کا مقابلہ — دونوں کے نمبر ایک جیسے ہیں۔',
  },

  // ─── a video quiz sent to the class (the video_solo share) ──────────────
  // vqClassMessage is forwarded to the class group and read by every child, so
  // it is in the quiz's language; the lines around it address whoever took the
  // quiz, in the same language the rest of that video-quiz run spoke to them.
  vqShareOffer: {
    en: 'Want to send this quiz to your class?\n\nI\'ll give you one message to forward. Each child gets the quiz in their own chat, and you\'ll get their results in the morning.',
    ur: 'یہ quiz اپنی کلاس کو بھیجیں؟\n\nآپ کو forward کرنے کے لیے ایک پیغام ملے گا۔ ہر بچے کو quiz اس کی اپنی chat میں ملے گا، اور صبح آپ کو ان کے نتائج مل جائیں گے۔',
  },
  vqShareYes: { en: 'Share with class', ur: 'کلاس کو بھیجیں' },
  vqShareNo: { en: 'Not now', ur: 'ابھی نہیں' },
  vqShareDeclined: {
    en: 'No problem — it will be here when you want it.',
    ur: 'کوئی بات نہیں — جب چاہیں، یہ یہیں ملے گا۔',
  },
  vqShareLinkFailed: {
    en: 'Sorry — I couldn\'t create the class link just now. Try again in a moment.',
    ur: 'معذرت — ابھی کلاس کا link نہیں بن سکا۔ تھوڑی دیر بعد دوبارہ کوشش کریں۔',
  },
  // The teacher's one question before a hand-out whose class is not certain
  // (handout-class.service.js). Buttons are the class labels ("4-A") plus Any;
  // three or more classes go in a list opened by vqWhichClassPick.
  vqWhichClass: { en: 'Which class is this quiz for?', ur: 'یہ کوئز کس کلاس کے لیے ہے؟' },
  vqWhichClassAny: { en: 'All / not sure', ur: 'سب / پتا نہیں' },
  vqWhichClassPick: { en: 'Choose class', ur: 'کلاس چنیں' },
  // bd-v0toag.10 — "who helped?" one tap after a lesson quiz (quiz-helped-by.js; behind
  // app_settings quiz_slo_retest_enabled). Button ≤20 and row titles ≤24 code points.
  vqHelpedAsk: { en: 'One last tap: who helped you with this quiz?', ur: 'آخری سوال: اس کوئز میں آپ کی مدد کس نے کی؟' },
  vqHelpedPick: { en: 'Who helped?', ur: 'کس نے مدد کی؟' },
  vqHelpedNoOne: { en: 'No one', ur: 'کسی نے نہیں' },
  vqHelpedClassmate: { en: 'A classmate', ur: 'ہم جماعت' },
  vqHelpedTeacher: { en: 'My teacher', ur: 'ٹیچر' },
  vqHelpedFamily: { en: 'My family', ur: 'گھر والے' },
  vqHelpedThanks: { en: 'Thank you!', ur: 'شکریہ!' },
  // A tap on the class question is always answered (Rule 24d: name the state, never silence).
  vqWhichClassAnyDone: {
    en: 'Okay — the report will show everyone who plays.',
    ur: 'ٹھیک ہے — جو بھی کھیلے، اس کا نتیجہ رپورٹ میں آئے گا۔',
  },
  vqWhichClassClosed: {
    en: 'This question has closed. Your quiz link still works.',
    ur: 'یہ سوال بند ہو چکا ہے۔ آپ کا کوئز لنک اب بھی چلتا ہے۔',
  },
  vqWhichClassNotSaved: {
    en: 'That could not be saved. Your quiz link still works.',
    ur: 'یہ محفوظ نہیں ہو سکا۔ آپ کا کوئز لنک اب بھی چلتا ہے۔',
  },
  vqWhichClassBound: {
    en: 'Got it — this quiz is for ⁨{cls}⁩.',
    ur: 'ٹھیک ہے — یہ کوئز ⁨{cls}⁩ کے لیے ہے۔',
  },
  vqShareForwardThis: {
    en: 'Here is your class message — forward THIS one to your class group:',
    ur: 'یہ رہا کلاس کا پیغام — یہی پیغام class group میں forward کریں:',
  },
  // Urdu: a child surface says «کوئز» and «دبائیں» with Urdu digits, no Latin word; the link is the one Latin atom.
  vqClassMessage: {
    en: '📚 *Quiz time!*\n\n{teacher} has sent you a quiz on *{topic}*.\n\nTap here to start:\n{link}\n\nIt takes about 10 minutes. You\'ll need to type your name and class first.',
    ur: '‏📚 *کوئز کا وقت!*\n\n{teacher} نے آپ کو *{topic}* پر کوئز بھیجا ہے۔\n\nشروع کرنے کے لیے یہاں دبائیں:\n{link}\n\nتقریباً ۱۰ منٹ لگیں گے۔ پہلے آپ کا نام اور جماعت پوچھی جائے گی۔',
  },
  // A storybook the teacher sends to the class (story-teacher.service.js, web_quiz_stories_teacher): the link
  // opens the book on its first page, so the message names the story and the one tap, nothing else.
  storyClassMessage: {
    en: '📖 *A story for you!*\n\n{teacher} has sent you a story: *{title}*.\n\nTap here to listen and read along with Jugnu:\n{link}',
    ur: '‏📖 *آپ کے لیے ایک کہانی!*\n\n{teacher} نے آپ کو ایک کہانی بھیجی ہے: *{title}*۔\n\nجگنو کے ساتھ سننے اور پڑھنے کے لیے یہاں ٹیپ کریں:\n{link}',
  },
  // The class report of a story send: who opened it, who listened, who read aloud, who answered the questions.
  storyReportHead: {
    en: '📖 *{title}* — your class\'s story\n\n{joined} opened it\n🎧 {listened} listened\n🗣️ {read} read aloud\n⭐ {questions} answered the questions',
    ur: '‏📖 *{title}* — آپ کی کلاس کی کہانی\n\n{joined} بچوں نے کہانی کھولی\n🎧 {listened} نے سنی\n🗣️ {read} نے اونچی آواز میں پڑھی\n⭐ {questions} نے سوالوں کے جواب دیے',
  },
  storyReportLine: {
    en: '• {name}: 🎧 {listened} · 🗣️ {read} · ⭐ {questions}',
    ur: '‏• {name}: 🎧 {listened}، 🗣️ {read}، ⭐ {questions}',
  },
  storyPage1: { en: '{n} page', ur: '{n} صفحہ' },
  storyPagesN: { en: '{n} pages', ur: '{n} صفحے' },
  storyReportNoName: {
    en: '(no name)',
    ur: '(نام نہیں)',
  },
  // Nobody joined by the report's time: said in story words, with the one thing to do (the link stays open).
  storyReportNoOne: {
    en: '📖 *{title}* — no one in your class has opened the story yet. The link is still open: forward the class message again.',
    ur: '‏📖 *{title}* — آپ کی کلاس میں ابھی تک کسی نے کہانی نہیں کھولی۔ لنک اب بھی کام کر رہا ہے: کلاس کو پیغام دوبارہ بھیج دیں۔',
  },
  // The class reads this name when the teacher has none on record: neutral, the word children use.
  storyYourTeacher: { en: 'Your teacher', ur: 'آپ کے ٹیچر' },
  // The same, with the teacher's name, on a story's landing (the quiz landing keeps its own word).
  storyTeacherNamed: { en: 'Teacher {name}', ur: '{name} ٹیچر' },
  // Under Send on the teacher's story page: the honest way back after WhatsApp opens.
  storyComeBack: { en: 'After sending, come back from the button in your chat.', ur: 'بھیجنے کے بعد اپنی چیٹ میں بٹن دبا کر یہاں واپس آئیں۔' },
  storyReportKind_literal: { en: 'Finds facts in the story: {right}/{total}', ur: '‏کہانی میں لکھی بات ڈھونڈنا: {right}/{total}' },
  storyReportKind_inference: { en: 'Works out why: {right}/{total}', ur: '‏وجہ سمجھنا: {right}/{total}' },
  storyReportKind_vocab: { en: 'Word meanings: {right}/{total}', ur: '‏لفظوں کے معنی: {right}/{total}' },
  storyReportWords: { en: 'Words the class skipped most: {words}', ur: '‏کلاس نے یہ لفظ سب سے زیادہ چھوڑے: {words}' },
  // Under the teacher's Send button on the story page.
  storyReportWhere: { en: 'The report comes to you on WhatsApp, as usual.', ur: 'رپورٹ ہمیشہ کی طرح آپ کو واٹس ایپ پر ملے گی۔' },
  // Under the books on the teacher's story page when this teacher's class cannot get a web link yet (no Send then).
  storySendNotOpen: { en: 'Sending stories to your class is not open for your school yet.', ur: 'آپ کے اسکول میں اپنی کلاس کو کہانیاں بھیجنے کی سہولت ابھی شروع نہیں ہوئی۔' },
  // The same schedule as tqReportPromise (one report service): 12 hours after
  // the first child joins, 07:00 PKT at night — never "tomorrow morning", never
  // "as soon as everyone has finished". A video-lesson quiz has no /quiz entry,
  // so there is no "sooner" to offer.
  vqShareReportPromise: {
    en: 'You\'ll get a report on how your class did about 12 hours after the first student starts (at 7 am if that falls at night).',
    ur: 'پہلے طالب علم کے شروع کرنے کے تقریباً 12 گھنٹے بعد کلاس کی رپورٹ آئے گی (اگر یہ وقت رات کا ہو تو صبح 7 بجے)۔',
  },
  vqTodaysVideo: { en: 'today’s video', ur: 'آج کی ویڈیو' },

  // ─── the watch-more offer after the invite (bd-2yyry.8 / .9) ───────────
  // Read by CHILDREN, in the quiz language. Gender-neutral by construction:
  // the verb agrees with the noun (ویڈیوز دیکھنی ہیں) or is an imperative
  // (بھیجیں، چنیں) — never with the addressee.
  vqMoreAsk: {
    en: 'Want to watch more videos and take more quizzes?',
    ur: 'مزید ویڈیوز دیکھنی ہیں اور مزید quiz کرنے ہیں؟',
  },
  vqMoreYes: { en: 'Watch more', ur: 'مزید دیکھیں' },
  vqMoreNo: { en: 'No thanks', ur: 'ابھی نہیں' },
  vqMoreDeclined: {
    en: 'No problem! You can watch more videos and take quizzes anytime — send /video and I’ll show you the menu.',
    ur: 'کوئی بات نہیں! کسی بھی وقت \u2066/video\u2069 بھیج کر مزید ویڈیوز اور quiz حاصل کریں۔',
  },
  vqMoreUnavailable: {
    en: 'Sorry — picking more videos isn’t available right now. Send /video in a bit and I’ll show you the menu.',
    ur: 'معذرت — ابھی مزید ویڈیوز دستیاب نہیں۔ تھوڑی دیر میں \u2066/video\u2069 بھیجیں۔',
  },
  vqMoreFlowHeader: { en: '🎬 More videos', ur: '🎬 مزید ویڈیوز' },
  vqMoreFlowBody: {
    en: 'Pick a class, subject and topic — I will send the video to your chat.',
    ur: 'جماعت، مضمون اور موضوع چنیں — ویڈیو آپ کی chat میں بھیج دی جائے گی۔',
  },
  vqMoreFlowButton: { en: 'Browse', ur: 'دیکھیں' },

  // ─── the child's scorecard image ────────────────────────────────────────
  // These are painted INTO a 540x400 card, not sent as a message, so they are
  // held to a badge's width rather than a message's. The vqTier* lines above
  // stay the caption's full sentence; these are the two or three words that
  // fit on the card itself. Both sets say the same thing, so a child hears one
  // voice whether she reads the picture or the text under it.
  vqScorecardEyebrow: { en: 'QUIZ COMPLETE', ur: 'کوئز مکمل' },

  // ─── the child's CLASS card (bd-2yyry.10) ───────────────────────────────
  // Painted into the 540px card, never sent as a message. The child is "you"
  // / آپ and is never described; the ordinal is built in code. An Urdu body
  // that opens with a number carries the right-to-left mark.
  vqClassEyebrow: { en: 'CLASS RESULTS', ur: 'کلاس کے نتائج' },
  // {place} is the ordinal the template builds. In Urdu the TIE line puts it
  // before a postposition (… نمبر پر), so there it is the OBLIQUE form
  // (پہلے، پانچویں); the plain line keeps the direct form (پہلا، پانچواں).
  vqClassPlace: { en: 'You came {place} of {n}', ur: '\u200F{n} میں سے آپ کا {place} نمبر' },
  vqClassPlaceTie: { en: 'You are joint {place} of {n}', ur: '\u200F{n} میں سے آپ مشترکہ {place} نمبر پر' },
  vqClassYou: { en: 'you', ur: 'آپ' },
  vqClassAvg: { en: 'class average', ur: 'کلاس کا اوسط' },
  vqClassYours: { en: 'your score', ur: 'آپ کا اسکور' },
  vqClassOthers: { en: '{n} more in the class', ur: 'کلاس کے {n} اور بچے' },
  // One hidden child: the noun and its postposition are singular (کا … بچہ).
  vqClassOthersOne: { en: '{n} more in the class', ur: 'کلاس کا {n} اور بچہ' },
  vqClassFinished: { en: '{n} finished', ur: '\u200F{n} نے مکمل کیا' },
  // The one-line caption under the card, sent to the child. Names nobody.
  vqClassCardCaption: {
    en: '📊 Class results for *{topic}* — find yourself on the card.',
    ur: '\u200F📊 *{topic}* کے کلاس نتائج — کارڈ پر خود کو تلاش کریں۔',
  },
  vqBadgeMastered: { en: 'Brilliant!', ur: 'زبردست!' },
  vqBadgeDeveloping: { en: 'Nicely done', ur: 'بہت اچھا' },
  vqBadgeNeedsPractice: { en: 'Good effort', ur: 'اچھی کوشش' },

  // The report's one "nothing to report" branch: the link was never opened.
  // Sent instead of the PDF, in the teacher's own language.
  // Under a QUESTION CARD (the whole question drawn as one picture because of
  // notation or long options), the buttons are letters; this is the body line.
  vqCardAsk: {
    en: 'The question is in the picture above. Tap {letters}.',
    ur: '\u200Fسوال اوپر تصویر میں ہے۔ {letters} دبائیں۔',
  },
  // The letters a QUESTION CARD offers are never fixed at three — a card can
  // carry 2 or 4 options, and the copy has to name exactly the buttons sent
  // (round 5). letterListLabel() builds "A, B or C" from these two pieces;
  // both are language data, not layout — Urdu's list comma is `،`, not `,`,
  // and its "or" is `یا`. vqLetterSep is also the list comma between the
  // example terms of the quiz language ask (tqAskLanguage).
  vqLetterSep: { en: ', ', ur: '، ' },
  vqLetterOr: { en: 'or', ur: 'یا' },
  // The question card's OWN footer, painted into the image itself.
  vqCardTapBelow: { en: 'Tap {letters} below', ur: 'نیچے {letters} دبائیں' },
  // ─── "select all that apply" questions (PLAN_R5 D4) ─────────────────────
  // A question with two or three correct options is delivered as a Flow with a
  // CheckboxGroup. Every string a child reads on that path lives here, in both
  // languages, because the Flow ASSET is one per WABA and cannot be re-rendered
  // per language — the only way an Urdu quiz reads as Urdu is if the sender
  // supplies the copy as screen data (whatsapp-flows skill, rule 12).
  //
  // Caps that bind these: the Flow CTA button is 20 code points, a Flow Footer
  // label 35, a CheckboxGroup label ~30, and the interactive message footer 60.
  // Measured in CODE POINTS, which is what Meta counts and what an Urdu string
  // makes differ from `.length`.
  vqMultiSelectAll: { en: 'Select all that apply.', ur: 'سب درست جواب چنیں۔' },
  vqMultiCardFoot: {
    en: 'Open the form below and tick every right answer.',
    ur: 'نیچے فارم کھولیں اور ہر درست جواب پر نشان لگائیں۔',
  },
  // The Flow's CTA button (20 code points) and its submit Footer (35).
  vqMultiCta: { en: 'Answer', ur: 'جواب دیں' },
  vqMultiSubmit: { en: 'Send answer', ur: 'جواب بھیجیں' },
  // Says that the set has more than one member WITHOUT saying how many — the
  // count is the answer key. Same reason the Flow's max-selected-items is the
  // option count and not the size of the key.
  vqMultiFooter: { en: 'More than one answer is right.', ur: 'ایک سے زیادہ جواب درست ہیں۔' },
  // The verdict's opening sentence — WITHOUT a marker. D2's ✅/❌ is applied by
  // video-quiz-render.withVerdictMark(), which is also the only thing that knows
  // when the marker needs a right-to-left mark after it. Two places prepending
  // an emoji is how a child ends up reading "✅ ✅".
  // These are the fallbacks for a question whose author wrote no correct-answer
  // feedback; when she did, her sentence is used and marked instead.
  vqMultiRight: { en: 'Correct! The full answer is {right}.', ur: 'درست! پورا جواب یہ ہے: {right}۔' },
  vqMultiWrong: { en: 'Not quite — the full answer is {right}.', ur: 'بالکل نہیں — پورا جواب یہ ہے: {right}۔' },
  // Fixed copy of the single-answer video-quiz render (it was English-only on Urdu quizzes).
  vqListenCue: { en: 'Listen, then choose your answer.', ur: 'سنیں، پھر اپنا جواب چنیں۔' },
  vqYourOptions: { en: 'Your options:', ur: 'آپ کے اختیارات:' },
  vqTapPicture: { en: 'Now tap the picture you think is right.', ur: 'اب اس تصویر پر ٹیپ کریں جو آپ کے خیال میں درست ہے۔' },
  vqWrongFallback: { en: 'Not quite — the answer is {right}.', ur: 'تقریباً! درست جواب یہ ہے: {right}۔' },
  vqKeepGoing: { en: 'Keep going, mistakes help you learn!', ur: 'ہمت نہ ہاریں، غلطیوں سے ہی سیکھتے ہیں!' },
  // Parent roster quiz (quiz-session.service) wrong-answer message.
  qsNotQuite: { en: 'Not quite!', ur: 'تقریباً، دوبارہ کوشش کریں!' },
  qsAnswerIs: { en: 'The answer is {option}: {answer}', ur: 'جواب {option} ہے: {answer}' },
  qsKeepGoing: { en: 'Keep going — mistakes help you learn! 💪', ur: 'ہمت نہ ہاریں، غلطیوں سے ہی سیکھتے ہیں! 💪' },
  // Urdu deliberately uses the listing form ("these are right too") rather than
  // a literal translation of "you missed": every natural Urdu verb for missing
  // agrees in gender/number with the thing missed, which is unknown here and is
  // sometimes one option and sometimes two.
  vqMultiMissed: { en: 'You missed {missed}.', ur: 'یہ بھی درست ہیں: {missed}۔' },
  vqMultiExtra: { en: '{extra} does not belong here.', ur: '\u200F{extra} اس میں شامل نہیں۔' },
  // Joins the members of an answer set for a child to read.
  vqMultiJoin: { en: ' and ', ur: ' اور ' },
  // The degraded path: no Flow is configured on this WABA, so the question is
  // asked as an ordinary single-select picker. It says plainly that more than
  // one answer is right rather than pretending the question changed.
  vqMultiFallbackAsk: {
    en: 'More than one answer is right — tap the one you are most sure of.',
    ur: 'ایک سے زیادہ جواب درست ہیں — جس پر آپ کو سب سے زیادہ یقین ہے وہ دبائیں۔',
  },

  // The class report PDF's caption (and its text fallback): the teacher web
  // report, which keeps counting after the PDF goes out. The URL sits alone on
  // its own line, so no Urdu word is reordered around it. «بدلتی رہتی ہے»
  // agrees with رپورٹ (a noun), never with a person.
  vqReportLiveLink: {
    en: '📈 Live report (it updates as more children play):\n{url}',
    ur: '\u200F📈 تازہ رپورٹ، جو مزید بچوں کے کھیلنے پر بدلتی رہتی ہے:\n{url}',
  },
  // With the quiz's one class list known, ONE class line replaces the session
  // count in the caption (M3 decision): how many on the list played, how many
  // are still to play, and the "Remind the class" share. The sessions count
  // ("68 of 87 finished") stays only when the class is unknown. Urdu numbers
  // are isolated (U+2066…U+2069) and the class name, typed by the teacher in
  // any script, first-strong isolated (U+2068…U+2069); «نے کھیل لیا» is the
  // ergative, no person's gender.
  vqReportClassPlayed: {
    en: '{played} of {of} in {cls} played · {left} still to play',
    ur: '\u200F\u2068{cls}\u2069 کے \u2066{of}\u2069 میں سے \u2066{played}\u2069 نے کھیل لیا · \u2066{left}\u2069 ابھی باقی',
  },
  // The report's links, sent as a SEPARATE text right after the PDF: a
  // forwarded document carries its caption, so a /r/<token> there would reach
  // the class group (COS 18:29Z). Each URL alone on its line. It names no child.
  vqReportLinks: {
    en: '📣 Remind the class (the message names no child):\n{remind}\n\n📈 Live report (it updates as more children play):\n{live}',
    ur: '\u200F📣 کلاس کو یاد دلائیں (پیغام میں کسی بچے کا نام نہیں):\n{remind}\n\n\u200F📈 تازہ رپورٹ، جو مزید بچوں کے کھیلنے پر بدلتی رہتی ہے:\n{live}',
  },
  vqReportClassAllPlayed: {
    en: '{of} of {of} in {cls} played',
    ur: '\u200F\u2068{cls}\u2069 کے سب \u2066{of}\u2069 بچوں نے کھیل لیا',
  },
  vqReportNoOne: {
    en: 'No one has opened your quiz on \u201c{topic}\u201d yet. The link stays live for 30 days \u2014 worth a nudge in the class group.',
    ur: '\u200Fآپ کے quiz «{topic}» کو ابھی تک کسی نے نہیں کھولا۔ link 30 دن تک چلتا رہے گا — class group میں ایک بار پھر یاد دہانی کرا دیں۔',
  },

  /*
   * Paper copy, not chat copy: the shared instruction printed over a question
   * type a teacher started herself on an edited paper. Resolved by the language
   * the PAPER is set in (the subject's direction), never by her chat language —
   * it is read by the children, beside the generator's own instructions.
   */
  assessmentInstructionMcq: {
    en: 'Choose the correct option.',
    ur: 'درست جواب کا انتخاب کریں۔',
  },
  assessmentInstructionShort: {
    en: 'Answer the following questions.',
    ur: 'درج ذیل سوالات کے جواب دیں۔',
  },
  assessmentInstructionLong: {
    en: 'Answer in detail.',
    ur: 'تفصیل سے جواب دیں۔',
  },
  assessmentInstructionFill: {
    en: 'Fill in the blanks.',
    ur: 'خالی جگہ پُر کریں۔',
  },

  /*
   * Versioned editing — the Edit button rides ON the paper (one interactive
   * Flow message whose header is the PDF), the ✓/✗ question list, and every
   * "Make my paper" is a new version.
   *
   * Caps, in code points: flow_cta 20 (no emoji), body 1024, a Flow
   * NavigationList row's title/description 20 (clipped on the device), a radio
   * option title 30, helper-text 80. Row strings with placeholders are
   * measured RENDERED with the widest values in
   * tests/config/ux-strings-whatsapp-limits.test.js. The Urdu keeps the bot's
   * own voice ("میں … دوں گی") and is otherwise impersonal. Arrows follow the
   * reading direction: in Urdu "next" points left.
   */
  assessmentEditButton: {
    // Operator-approved copy, exactly 20/20 — the one headroom exemption.
    en: 'Edit questions/marks',
    ur: 'سوال اور نمبر بدلیں',
  },
  assessmentPaperBody: {
    en: "{title}\n{count} questions · {marks} marks\n\nTap the button to change questions, marks or answers. I'll make a new version.",
    ur: '{title}\n{count} سوال · {marks} نمبر\n\nسوال، نمبر یا جواب بدلنے کے لیے بٹن دبائیں۔ میں نیا ورژن بنا دوں گی۔',
  },
  assessmentVersionBody: {
    en: "{title}\nVersion {version} (from version {parent}) · {count} questions · {marks} marks\n\nTap the button to change it again. Every version stays as it is.",
    ur: '{title}\nورژن {version} (ورژن {parent} سے) · {count} سوال · {marks} نمبر\n\nدوبارہ بدلنے کے لیے بٹن دبائیں۔ ہر ورژن ویسا ہی محفوظ رہتا ہے۔',
  },
  assessmentKeyCaption: {
    en: 'Answer key · {title}\nPlease check the answers before you use them. Some may be wrong.',
    ur: 'جوابی کلید · {title}\nاستعمال سے پہلے جوابات ایک بار ضرور چیک کر لیں، کوئی جواب غلط بھی ہو سکتا ہے۔',
  },
  assessmentVersionMaking: {
    en: '📝 Making your new version — a few seconds.',
    ur: '📝 نیا ورژن بن رہا ہے — چند سیکنڈ۔',
  },
  assessmentNoChanges: {
    en: "You didn't change anything, so here is the same paper again.",
    ur: 'کوئی تبدیلی نہیں ہوئی، اس لیے وہی پرچہ دوبارہ بھیج رہی ہوں۔',
  },
  assessmentDraftExpired: {
    en: 'Your changes timed out. Tap “Edit questions/marks” under the paper to start again.',
    ur: 'تبدیلیوں کا وقت ختم ہو گیا۔ دوبارہ شروع کرنے کے لیے پرچے کے نیچے “سوال اور نمبر بدلیں” دبائیں۔',
  },

  // The ✓/✗ list's rows (NavigationList, 20 code points).
  assessmentRowAdd: { en: '➕ Add a question', ur: '➕ نیا سوال' },
  assessmentRowAddDesc: { en: 'Short/long/MCQ', ur: 'مختصر/طویل/MCQ' },
  assessmentRowMake: { en: '📄 Make my paper', ur: '📄 پرچہ بنائیں' },
  assessmentRowMakeDesc: { en: '{count} Qs · {marks} marks', ur: '{count} سوال · {marks} نمبر' },
  assessmentRowPrev: { en: '⬅️ Previous', ur: '➡️ پچھلے سوال' },
  assessmentRowPrevDesc: { en: 'Qs {from}–{to}', ur: 'سوال {from}–{to}' },
  assessmentRowNext: { en: 'More questions ➡️', ur: 'مزید سوال ⬅️' },
  assessmentRowNextDesc: { en: 'Qs {from}–{to} of {total}', ur: 'سوال {from}–{to} / {total}' },
  assessmentRowRemoved: { en: 'removed · {marks}', ur: 'ہٹایا گیا · {marks}' },
  assessmentRowMarks: { en: '{marks} marks', ur: '{marks} نمبر' },
  assessmentRowMark1: { en: '1 mark', ur: '1 نمبر' },
  assessmentRowRemoveQ: { en: '🗑 Remove this', ur: '🗑 سوال ہٹائیں' },
  assessmentRowBackToList: { en: '↩ Back to list', ur: '↩ فہرست پر واپس' },

  // Edit screens.
  assessmentOptionNew: { en: 'Option {n} (new)', ur: 'نیا جواب {n}' },
  assessmentOptionNotSet: { en: '— not set —', ur: '— طے نہیں —' },
  assessmentAnswerHint: { en: 'Goes in the answer key.', ur: 'یہ جوابی کلید میں جائے گا۔' },
  assessmentAddPickType: { en: 'Choose what kind of question to add.', ur: 'پہلے سوال کی قسم چنیں۔' },
  assessmentRemovedHeading: { en: 'Removed from the paper', ur: 'پرچے سے ہٹایا گیا' },

  // The DONE screen before "Make my paper".
  assessmentDoneSummary: { en: '{count} questions · {marks} marks', ur: '{count} سوال · {marks} نمبر' },
  assessmentDoneNoChanges: {
    en: 'No changes yet. Make my paper sends the same paper again.',
    ur: 'ابھی کوئی تبدیلی نہیں۔ "پرچہ بنائیں" وہی پرچہ دوبارہ بھیجے گا۔',
  },
  assessmentDoneEdited: { en: '{n} edited', ur: '{n} بدلے گئے' },
  assessmentDoneRemoved: { en: '{n} removed', ur: '{n} ہٹائے گئے' },
  assessmentDoneAdded: { en: '{n} added', ur: '{n} نئے' },
  assessmentDoneRestored: { en: '{n} brought back', ur: '{n} واپس لائے گئے' },
  assessmentDoneNote: {
    en: 'A new version is made from version {version}. Version {version} stays as it is.',
    ur: 'ورژن {version} سے نیا ورژن بنے گا۔ ورژن {version} ویسا ہی رہے گا۔',
  },
  assessmentDoneEmpty: {
    en: 'Keep at least one question on the paper.',
    ur: 'پرچے پر کم از کم ایک سوال رکھیں۔',
  },
  // Printed on a Grade 1-2 FDE paper still off its blueprint after one rewrite. Urdu needs fluent review.
  assessmentOffBlueprintNote: {
    en: 'Note: this paper does not fully match the FDE blueprint — please check it before printing.',
    ur: 'نوٹ: یہ پرچہ FDE بلیو پرنٹ سے مکمل طور پر مطابقت نہیں رکھتا — چھاپنے سے پہلے اسے جانچ لیں۔',
  },
  // bd-qyi45h.1: a G11/G12 Urdu board paper whose chosen pages hold no poem / no ghazal leaves those questions out;
  // this line goes on the teacher's marking scheme (board legend) so the teacher knows why.
  assessmentNoPoemNote: {
    en: 'No poem in the chosen pages, so the poem questions are left out.',
    ur: 'منتخب صفحات میں کوئی نظم نہیں، اس لیے نظم کے سوالات شامل نہیں کیے گئے۔',
  },
  assessmentNoGhazalNote: {
    en: 'No ghazal in the chosen pages, so the ghazal questions are left out.',
    ur: 'منتخب صفحات میں کوئی غزل نہیں، اس لیے غزل کے سوالات شامل نہیں کیے گئے۔',
  },
  // ─── child test (EGRA/EGMA five-minute test, bd-s1oo0.4) ──────────────────
  // The coach's side of the child test: the offer after /observe2, today's list,
  // Present/Absent/Refused, one voice note per block, the maths strip photo.
  // Urdu addresses the coach with imperatives and impersonal forms only (coaches
  // are women and men); children are "بچہ" with no gendered verb. Numbers in Urdu
  // lines arrive already in Urdu digits (conversation/copy.js). /egra and other
  // Latin atoms inside Urdu lines are isolated (U+2066 … U+2069).
  // Field caps (code points): button 20, row title 24, row description 72,
  // section title 24, header 60 — tests/child-test/L4/strings-caps.test.js.
  childTestDenyNoUser: {
    en: 'I couldn\'t find your account. Send *register* first, then /egra again.',
    ur: 'اکاؤنٹ نہیں ملا۔ پہلے *register* بھیجیں، پھر دوبارہ ⁦/egra⁩۔',
  },
  childTestDenyRole: {
    en: 'The child test is for coaches and school leaders.',
    ur: 'بچوں کا ٹیسٹ کوچز اور اسکول سربراہان کے لیے ہے۔',
  },
  childTestOfferBody: {
    en: 'Test 5 children now? About 25 minutes. The school and class come from this visit.',
    ur: 'ابھی ۵ بچوں کا ٹیسٹ کریں؟ تقریباً ۲۵ منٹ۔ اسکول اور جماعت اسی وزٹ سے لی جائیں گی۔',
  },
  childTestOfferYes: { en: 'Yes, test now', ur: 'ہاں، ابھی' },
  childTestOfferLater: { en: 'Not now', ur: 'ابھی نہیں' },
  childTestOfferLaterAck: {
    en: 'OK. Send /egra any time today and the same list opens.',
    ur: 'ٹھیک ہے۔ آج کسی بھی وقت ⁦/egra⁩ بھیجیں، یہی فہرست کھلے گی۔',
  },
  childTestNoSchool: {
    en: 'No school is linked to your account yet, so there is no list to show. Please tell the team.',
    ur: 'آپ کے اکاؤنٹ سے ابھی کوئی اسکول منسلک نہیں، اس لیے فہرست نہیں بن سکتی۔ ٹیم کو بتائیں۔',
  },
  childTestPickSchoolBody: {
    en: 'Which school are you testing in today?',
    ur: 'آج کس اسکول میں ٹیسٹ کرنا ہے؟',
  },
  childTestPickSchoolMore: {
    en: 'Not in the list? Send /egra followed by the school\'s EMIS number.',
    ur: 'فہرست میں نہیں؟ ⁦/egra⁩ کے بعد اسکول کا EMIS نمبر بھیجیں۔',
  },
  childTestPickSchoolButton: { en: 'Schools', ur: 'اسکول' },
  childTestPickSchoolSection: { en: 'Your schools', ur: 'آپ کے اسکول' },
  childTestSchoolNotFound: {
    en: 'I couldn\'t find that school among yours. Send /egra to see your list.',
    ur: 'یہ اسکول آپ کے اسکولوں میں نہیں ملا۔ فہرست کے لیے ⁦/egra⁩ بھیجیں۔',
  },
  childTestNoClassList: {
    en: 'This school has no Grade 3 or Grade 5 class list yet. Send the register photos with /roster first, then /egra.',
    ur: 'اس اسکول کی جماعت ۳ یا ۵ کی فہرست ابھی موجود نہیں۔ پہلے ⁦/roster⁩ سے رجسٹر کی تصاویر بھیجیں، پھر ⁦/egra⁩۔',
  },
  childTestNeedsVisit: {
    en: 'For now the child test runs after an /observe2 visit. Start /observe2 at this school; the offer comes at the end, or send /egra after it.',
    ur: 'فی الحال بچوں کا ٹیسٹ ⁦/observe2⁩ وزٹ کے بعد ہوتا ہے۔ اس اسکول میں ⁦/observe2⁩ شروع کریں؛ آخر میں پیشکش آئے گی، یا اس کے بعد ⁦/egra⁩ بھیجیں۔',
  },
  childTestListFailed: {
    en: 'I couldn\'t open today\'s list just now. Please send /egra again in a minute.',
    ur: 'آج کی فہرست ابھی نہیں کھل سکی۔ ایک منٹ بعد دوبارہ ⁦/egra⁩ بھیجیں۔',
  },
  childTestListHeader: { en: 'Grade {grade} · Class {cls}', ur: 'جماعت {grade} · سیکشن {cls}' },
  childTestListBody: {
    en: 'Today\'s children were picked by the server and cannot be changed. Tap a child to start.\nDone: {done} of {total}',
    ur: 'آج کے بچے سرور نے چنے ہیں، بدلے نہیں جا سکتے۔ شروع کرنے کے لیے بچے پر ٹیپ کریں۔\nمکمل: {total} میں سے {done}',
  },
  childTestListChecks: { en: 'Checks waiting: {n}', ur: 'چیک باقی: {n}' },
  childTestListAllDone: {
    en: 'All children are done. Finish any checks waiting.',
    ur: 'سب بچوں کا ٹیسٹ ہو گیا۔ باقی چیک مکمل کریں۔',
  },
  childTestListButton: { en: 'Today\'s children', ur: 'آج کے بچے' },
  childTestSectionChildren: { en: 'Today\'s children', ur: 'آج کے بچے' },
  childTestSectionAlternates: { en: 'Alternates', ur: 'متبادل' },
  childTestRoleNew: { en: 'New', ur: 'نیا' },
  childTestRoleReturning: { en: 'Returning (Form B)', ur: 'دوبارہ (فارم B)' },
  childTestStatusTested: { en: 'Done ✓', ur: 'مکمل ✓' },
  childTestStatusInProgress: { en: 'In progress', ur: 'جاری' },
  childTestStatusAbsent: { en: 'Absent', ur: 'غیر حاضر' },
  childTestStatusRefused: { en: 'Refused', ur: 'انکار' },
  childTestStatusCheckWaiting: { en: 'Check waiting', ur: 'چیک باقی' },
  childTestAlternateRow: {
    en: 'Alternate: joins only if a child is absent or refuses',
    ur: 'متبادل: صرف غیر حاضری یا انکار کی صورت میں',
  },
  childTestAlternateTapped: {
    en: 'This is an alternate. They join today\'s list by themselves when a child on it is absent or refuses.',
    ur: 'یہ متبادل ہے۔ فہرست کا کوئی بچہ غیر حاضر ہو یا انکار کرے تو یہ متبادل خود فہرست میں شامل ہو جائے گا۔',
  },
  childTestAlreadyDone: {
    en: '{child} is already done today.',
    ur: '{child} کا ٹیسٹ آج ہو چکا ہے۔',
  },
  childTestNotOnList: {
    en: 'That child is not on today\'s list any more. Here is the list.',
    ur: 'یہ بچہ اب آج کی فہرست میں نہیں۔ فہرست یہ ہے۔',
  },
  childTestBusy: {
    en: '{child} is still in progress ({block}). Finish that child first, or send /cancel to stop.',
    ur: '{child} کا ٹیسٹ ابھی جاری ہے ({block})۔ پہلے یہ مکمل کریں، یا روکنے کے لیے ⁦/cancel⁩ بھیجیں۔',
  },
  childTestProgress: {
    en: 'Child {n} of {total} · {block} {b}/3',
    ur: 'بچہ {n} از {total} · {block} {b}/۳',
  },
  childTestProgressChild: { en: 'Child {n} of {total}', ur: 'بچہ {n} از {total}' },
  childTestBlockUrdu: { en: 'Urdu', ur: 'اردو' },
  childTestBlockEnglish: { en: 'English', ur: 'انگریزی' },
  childTestBlockMaths: { en: 'Maths', ur: 'حساب' },
  // The printed coach card (L33, render/v2.js). Paper, so no WhatsApp cap; both languages print side by side.
  childTestCoachCardTitle: { en: 'Coach card · Grade {grade}', ur: 'کوچ کارڈ – جماعت {grade}' },
  childTestCoachCardDontShow: { en: "Coach card · don't show the child", ur: 'کوچ کارڈ · بچے کو نہ دکھائیں' },
  childTestCoachCardUrduStory: { en: 'Urdu story', ur: 'اردو کہانی' },
  childTestCoachCardEnglishStory: { en: 'English story', ur: 'انگریزی کہانی' },
  childTestCoachCardMaths: { en: 'Maths', ur: 'حساب' },
  childTestCoachCardSayStart: { en: 'Start', ur: 'شروع' },
  childTestCoachCardSayGoOn: { en: 'Stuck 3 s? Point', ur: '۳ سیکنڈ رکے؟ اشارہ' },
  childTestCoachCardSayStop: { en: 'Mic at 1:10', ur: '۱:۱۰ پر' },
  childTestCoachCardFaceDown: { en: 'Card face down', ur: 'کارڈ الٹا کریں' },
  childTestCoachCardSayQuestions: { en: 'Questions', ur: 'سوال' },
  childTestCoachCardSayFallback: { en: "Can't read line 1?", ur: 'پہلی سطر نہ پڑھ سکے؟' },
  childTestCoachCardAccept: { en: 'accept', ur: 'قبول' },
  childTestCoachCardAcceptAlsoUrdu: { en: 'accept (or the same in Urdu)', ur: 'قبول (یا یہی اردو میں)' },
  childTestCoachCardAnswer: { en: 'answer', ur: 'جواب' },
  childTestCoachCardBigger: { en: 'Which is bigger', ur: 'بڑا نمبر' },
  childTestCoachCardSums: { en: 'Sums', ur: 'سوال' },
  childTestCoachCardNext: { en: 'No answer in 5 s', ur: '۵ سیکنڈ جواب نہیں' },
  childTestCoachCardWordProblems: { en: 'Word problems', ur: 'عبارتی سوال' },
  childTestCoachCardEnd: { en: 'End', ur: 'آخر میں' },
  childTestCoachCardRule: {
    en: "Turn the child's card face down before the questions and the word problems. Don't show this card to the child.",
    ur: 'سوالوں اور عبارتی سوالوں سے پہلے بچے کا کارڈ الٹا کر دیں۔ یہ کارڈ بچے کو نہ دکھائیں۔',
  },
  childTestCoachCardBlankBack: { en: 'Coach card · Grade {grade}. This side is blank on purpose.', ur: 'کوچ کارڈ – جماعت {grade}۔ یہ طرف جان بوجھ کر خالی ہے۔' },
  // The v3 print pack (L38, render/v3.js): child booklets + coach protocol cards. Paper, so no WhatsApp cap.
  childTestPrintV3GradesBoth: { en: 'Grades 3 and 5', ur: 'جماعت ۳ اور ۵' },
  childTestPrintV3Practice: { en: 'Practice', ur: 'مشق' },
  childTestPrintV3BookletUrdu: { en: 'Urdu reading', ur: 'اردو پڑھائی' },
  childTestPrintV3BookletEnglish: { en: 'English reading', ur: 'انگریزی پڑھائی' },
  childTestPrintV3BookletMaths: { en: 'Maths', ur: 'حساب' },
  childTestPrintV3Page: { en: 'page {n}', ur: 'صفحہ {n}' },
  childTestPrintV3BookletPage: { en: '{booklet} booklet, page {n}', ur: '{booklet} کتابچہ، صفحہ {n}' },
  childTestPrintV3NoSheet: { en: 'No child sheet', ur: 'بچے کا صفحہ نہیں' },
  childTestPrintV3Timed: { en: 'timed, 60 s', ur: 'وقت ۶۰ سیکنڈ' },
  childTestPrintV3Untimed: { en: 'untimed', ur: 'بغیر وقت' },
  childTestPrintV3CoachUrdu: { en: 'Coach card · Urdu reading', ur: 'کوچ کارڈ · اردو پڑھائی' },
  childTestPrintV3CoachEnglish: { en: 'Coach card · English reading', ur: 'کوچ کارڈ · انگریزی پڑھائی' },
  childTestPrintV3CoachMaths: { en: 'Coach card · Maths · Grade {grade}', ur: 'کوچ کارڈ · حساب · جماعت {grade}' },
  childTestPrintV3ReadTwice: { en: 'Read it aloud twice, slowly. The child does not see it.', ur: 'آہستہ آہستہ دو بار پڑھ کر سنائیں۔ بچہ اسے نہیں دیکھتا۔' },
  childTestPrintV3StopFirstRow: { en: 'Nothing right in the first row ({n})? Say “Thank you” and stop.', ur: 'پہلی قطار ({n}) میں کچھ بھی صحیح نہ ہو تو «شکریہ» کہہ کر روک دیں۔' },
  childTestPrintV3StopFirstLine: { en: 'Nothing right in line 1? Say “Thank you” and stop; ask no questions.', ur: 'پہلی سطر میں کچھ بھی صحیح نہ ہو تو «شکریہ» کہہ کر روک دیں؛ کوئی سوال نہ پوچھیں۔' },
  childTestPrintV3StopTimed: { en: '60 seconds: stop the recording at 1:05.', ur: '۶۰ سیکنڈ: ریکارڈنگ ۱:۰۵ پر روکیں۔' },
  childTestPrintV3StopConsecutive: { en: '{n} wrong in a row? Stop.', ur: 'لگاتار {n} غلط ہوں تو روک دیں۔' },
  childTestPrintV3StopNone: { en: 'Ask every item.', ur: 'ہر سوال پوچھیں۔' },
  childTestPrintV3StopListening: { en: 'No answer in 10 s? Go to the next question. Never repeat a question.', ur: '۱۰ سیکنڈ میں جواب نہ آئے تو اگلا سوال۔ سوال دوبارہ نہ پڑھیں۔' },
  childTestPrintV3SkipIfL1Zero: { en: 'Skip if every quick sum was wrong.', ur: 'جلدی والے سب سوال غلط تھے تو یہ چھوڑ دیں۔' },
  childTestPrintV3GapSkip: { en: 'Not in this set: skip this task (no official items yet).', ur: 'اس سیٹ میں نہیں: یہ حصہ چھوڑ دیں (ابھی سرکاری آئٹم نہیں)۔' },
  childTestPrintV3SayIntro: { en: 'Say', ur: 'کہیں' },
  childTestPrintV3SayPractice: { en: 'Practice', ur: 'مشق' },
  childTestPrintV3SayPracticeRight: { en: 'If right', ur: 'صحیح ہو تو' },
  childTestPrintV3SayPracticeWrong: { en: 'If wrong', ur: 'غلط ہو تو' },
  childTestPrintV3SayBegin: { en: 'Recording on, then', ur: 'ریکارڈنگ شروع، پھر' },
  childTestPrintV3SayStop: { en: 'At 1:00', ur: '۱:۰۰ پر' },
  childTestPrintV3SayExample: { en: 'Example', ur: 'مثال' },
  childTestPrintV3SayEarlyStop: { en: 'If stopped', ur: 'روکنے پر' },
  childTestPrintV3SayAfter: { en: 'After', ur: 'آخر میں' },
  childTestPrintV3SayPoint: { en: 'Point', ur: 'اشارہ' },
  childTestPrintV3SayItem: { en: 'Each item', ur: 'ہر سوال' },
  childTestPrintV3SayNamePrompt: { en: 'Sound, not name?', ur: 'آواز بتائے تو' },
  childTestPrintV3SayAnotherWay: { en: 'Tick marks?', ur: 'لکیریں لگائے تو' },
  childTestPrintV3SayOther: { en: 'Say', ur: 'کہیں' },
  childTestPrintV3Story: { en: 'Story', ur: 'کہانی' },
  childTestPrintV3CommonLines: { en: 'Lines for every task', ur: 'ہر حصے کے جملے' },
  childTestPrintV3PracticeItem: { en: 'practice', ur: 'مشق' },
  childTestPresenceBody: {
    en: '{child}\nIs the child here and willing to read?',
    ur: '{child}\nکیا بچہ موجود ہے اور پڑھنے پر آمادہ ہے؟',
  },
  childTestPresent: { en: 'Present', ur: 'موجود' },
  childTestAbsent: { en: 'Absent', ur: 'غیر حاضر' },
  childTestRefused: { en: 'Refused', ur: 'انکار' },
  childTestOutcomeAbsent: { en: '{child} marked absent.', ur: '{child} غیر حاضر درج۔' },
  childTestOutcomeRefused: { en: '{child} marked as refused.', ur: '{child} انکار درج۔' },
  childTestPromoted: {
    en: '{child} from the alternates joins today\'s list.',
    ur: 'متبادل میں سے {child} آج کی فہرست میں شامل۔',
  },
  childTestNoAlternate: {
    en: 'No alternate is left for today.',
    ur: 'آج کے لیے کوئی متبادل باقی نہیں۔',
  },
  childTestOutcomeFailed: {
    en: '⚠️ I couldn\'t save that. Nothing changed; please tap the button again.',
    ur: '⚠️ یہ محفوظ نہیں ہو سکا۔ کچھ نہیں بدلا؛ بٹن دوبارہ دبائیں۔',
  },
  childTestSessionFailed: {
    en: '⚠️ I couldn\'t start this child\'s test (the save failed). Tap Present again.',
    ur: '⚠️ اس بچے کا ٹیسٹ شروع نہیں ہو سکا (محفوظ نہیں ہوا)۔ دوبارہ «موجود» دبائیں۔',
  },
  // One short line per block (bd-s1oo0.12): the card page, the exact cue, the locked note. The full
  // per-section script (questions, first sounds, made-up words, fallback) is on the printed coach sheet.
  childTestCueUrdu: {
    en: 'Form {form} card, Urdu page · Say «{cue}» · one locked note, flip pages without stopping',
    ur: 'فارم ⁦{form}⁩ کارڈ، اردو صفحہ · «{cue}» کہیں · ایک لاک وائس نوٹ، صفحے پلٹیں، ریکارڈنگ نہ روکیں',
  },
  childTestCueEnglish: {
    en: 'Form {form} card, English page · Say «{cue}» · one locked note, flip pages without stopping',
    ur: 'فارم ⁦{form}⁩ کارڈ، انگریزی صفحہ · «{cue}» کہیں · ایک لاک وائس نوٹ، صفحے پلٹیں، ریکارڈنگ نہ روکیں',
  },
  childTestCueMaths: {
    en: 'Form {form} card, Maths page · Say «{numbersCue}», then «{cue}» for {seconds} s of quick sums · one locked note',
    ur: 'فارم ⁦{form}⁩ کارڈ، حساب صفحہ · «{numbersCue}» کہیں، پھر «{cue}» اور {seconds} سیکنڈ زبانی سوال · ایک لاک وائس نوٹ',
  },
  childTestCardTextHeader: {
    en: '(The picture did not send. Here is the same text.)',
    ur: '(تصویر نہیں جا سکی۔ یہی متن یہ ہے۔)',
  },
  childTestStopChild: { en: 'Stop this child', ur: 'یہ بچہ روکیں' },
  // The printed card is the stimulus (CONTRACT §11); this button sends a block's cards in the chat, 3 per tap.
  childTestCardsButton: { en: 'No printed card', ur: 'چھپا کارڈ نہیں' },
  childTestCardsPage: {
    en: 'Cards {from}–{to} of {total}. Tap «No printed card» again for the next ones.',
    ur: 'کارڈ ⁦{from}–{to}⁩ از {total}۔ اگلے کارڈ کے لیے «چھپا کارڈ نہیں» دوبارہ دبائیں۔',
  },
  childTestMenu: { en: 'Menu', ur: 'مینو' },
  childTestVoiceAck: { en: '🎧 Got it · {block}', ur: '🎧 ملا · {block}' },
  childTestVoiceSaveFailed: {
    en: '⚠️ The {block} voice note did not save. Please send the same voice note again.',
    ur: '⚠️ {block} کا وائس نوٹ محفوظ نہیں ہو سکا۔ وہی وائس نوٹ دوبارہ بھیجیں۔',
  },
  childTestVoiceAllIn: {
    en: 'All three voice notes for {child} are already in, so I did not use this one.',
    ur: '{child} کے تینوں وائس نوٹ پہلے ہی مل چکے ہیں، اس لیے یہ نوٹ استعمال نہیں ہوا۔',
  },
  childTestVoiceEarly: {
    en: 'That voice note was sent before the {block} card, so I kept the first {prev} note. Record {block} now.',
    ur: 'یہ وائس نوٹ {block} کارڈ سے پہلے بھیجا گیا، اس لیے {prev} کا پہلا نوٹ رکھا گیا۔ اب {block} ریکارڈ کریں۔',
  },
  childTestChildNoName: { en: '(no name on the class list)', ur: '(کلاس کی فہرست میں نام نہیں)' },
  childTestListTeacherLine: {
    en: 'Ask the class teacher for these children, one at a time, in this order: {children}',
    ur: 'کلاس ٹیچر سے یہ بچے ایک ایک کر کے اسی ترتیب سے بلوائیں: {children}',
  },
  childTestTeacherOfferBody: {
    en: 'The observed teacher is this class\'s teacher. Send them today\'s children, in order?',
    ur: 'مشاہدے والے ٹیچر اسی جماعت کے کلاس ٹیچر ہیں۔ آج کے بچے ترتیب سے انہیں بھیج دیں؟',
  },
  childTestSendToTeacher: { en: 'Send to teacher', ur: 'ٹیچر کو بھیجیں' },
  childTestTeacherMessage: {
    en: 'For today\'s child test, please send these children to the coach one at a time, in this order: {children}. When one comes back, send the next.',
    ur: 'آج کے بچوں کے ٹیسٹ کے لیے یہ بچے ایک ایک کر کے اسی ترتیب سے کوچ کے پاس بھیجیں: {children}۔ ایک بچہ واپس آئے تو اگلا بھیجیں۔',
  },
  childTestTeacherSent: {
    en: 'Sent the order to the class teacher.',
    ur: 'ترتیب کلاس ٹیچر کو بھیج دی گئی۔',
  },
  childTestTeacherSendFailed: {
    en: '⚠️ I couldn\'t reach the class teacher on WhatsApp. Please give them the children\'s names yourself, in list order.',
    ur: '⚠️ کلاس ٹیچر تک واٹس ایپ پیغام نہیں جا سکا۔ بچوں کے نام فہرست کی ترتیب سے خود دے دیں۔',
  },
  childTestNoPhoto: { en: 'No strip photo', ur: 'تصویر نہیں' },
  childTestCheckFailed: {
    en: '⚠️ The check for {child} is ready but did not open. Send /egra and tap the child to open it.',
    ur: '⚠️ ⁨{child}⁩ کا چیک تیار ہے مگر کھل نہیں سکا۔ ⁦/egra⁩ بھیجیں اور بچے پر ٹیپ کریں۔',
  },
  childTestCancelledChild: {
    en: 'Stopped the test for {child}. The child stays on today\'s list.',
    ur: '{child} کا ٹیسٹ روک دیا گیا۔ نام آج کی فہرست میں رہے گا۔',
  },
  childTestClosed: {
    en: 'Child test closed. Send /egra to reopen the same list.',
    ur: 'بچوں کا ٹیسٹ بند۔ ⁦/egra⁩ بھیجیں تو یہی فہرست دوبارہ کھلے گی۔',
  },
  childTestNothingOpen: {
    en: 'There is no child test open. Send /egra to start.',
    ur: 'کوئی ٹیسٹ کھلا نہیں۔ شروع کرنے کے لیے ⁦/egra⁩ بھیجیں۔',
  },
  childTestExpired: {
    en: 'That button is from an older list. Send /egra for today\'s list.',
    ur: 'یہ بٹن پرانی فہرست کا ہے۔ آج کی فہرست کے لیے ⁦/egra⁩ بھیجیں۔',
  },
  // L21 (bd-s1oo0.28): "Send to teacher" when /egra runs without an observation — the class teacher
  // comes from the drawn class. The teacher's own message (childTestTeacherMessage) is L19's.
  childTestTeacherOfferOne: {
    en: '{name} is the class teacher. Send them today\'s children, in order, so they come one at a time?',
    ur: '{name} اس جماعت کے کلاس ٹیچر ہیں۔ آج کے بچوں کی ترتیب انہیں بھیج دیں، تاکہ ایک وقت میں ایک بچہ آئے؟',
  },
  childTestTeacherOfferPick: {
    en: 'Today\'s children have more than one class teacher. Who should get the order, so the children come one at a time?',
    ur: 'آج کے بچوں کے ایک سے زیادہ کلاس ٹیچر ہیں۔ ترتیب کسے بھیجیں، تاکہ ایک وقت میں ایک بچہ آئے؟',
  },
  childTestSendToNamed: { en: 'Send to {name}', ur: '{name} کو بھیجیں' },
  childTestTeacherPickButton: { en: 'Choose teacher', ur: 'ٹیچر چنیں' },
  childTestTeacherPickSection: { en: 'Class teachers', ur: 'کلاس ٹیچر' },
  childTestTeacherSentTo: {
    en: 'Sent the order to {name}.',
    ur: 'ترتیب {name} کو بھیج دی گئی۔',
  },
  // L19 (CONTRACT §18): the child is named in full; L25 removed the roll (never shown).
  // {child} is conversation/identity.js childLabel(); never hand-roll a label.
  childTestProgressNamed: {
    en: 'Child {n} of {total} · {child} · {block} {b}/3',
    ur: 'بچہ {n} از {total} · {child} · {block} {b}/۳',
  },
  // Same-name classmates: the father's name, when it tells them apart (conversation/identity.js namesakeHint).
  childTestFatherHint: { en: 'father: {name}', ur: 'والد: {name}' },
  // L20 (bd-s1oo0.38, CONTRACT §18). Urdu lines isolate {child} (FSI…PDI): the roster names are Latin script.
  // Every strip line names the child (name first, childLabel) and the
  // child's number on today's list, which the coach writes in the strip's «بچہ نمبر / Child no.» box.
  childTestStripHandOverNo: {
    en: 'While waiting, give {child} the maths strip: write {no} in its Child no. box first.',
    ur: 'انتظار کے دوران ⁨{child}⁩ کو حساب کی پٹی دیں؛ پہلے «بچہ نمبر» کے خانے میں {no} لکھیں۔',
  },
  childTestPhotoAskNo: {
    en: '{child}\'s strip (Child no. {no}): send its photo once it is written, or send all the strips at the end. Tap the next child now.',
    ur: '⁨{child}⁩ کی پٹی (بچہ نمبر {no}): لکھ لی جائے تو تصویر بھیجیں، یا آخر میں سب پٹیاں ایک ساتھ۔ ابھی اگلے بچے پر ٹیپ کریں۔',
  },
  childTestStripsBatchNo: {
    en: 'Send the strip photos now, one per child, in any order. Each strip needs its Child no. written clearly: {children}',
    ur: 'اب پٹیوں کی تصاویر بھیجیں، ہر بچے کی ایک، کسی بھی ترتیب سے۔ ہر پٹی پر «بچہ نمبر» صاف لکھا ہو: {children}',
  },
  childTestStripItem: { en: '{child} (no. {no})', ur: '{child} (نمبر {no})' },
  childTestPhotoSavedNo: {
    en: '📷 Strip no. {no} saved for {child}.',
    ur: '📷 پٹی نمبر {no}، ⁨{child}⁩ کے لیے محفوظ۔',
  },
  childTestPhotoSavedOrder: {
    en: '📷 I couldn\'t read a child number on this strip, so it is saved for the next in order: {child} (no. {no}).',
    ur: '📷 اس پٹی پر بچہ نمبر پڑھا نہیں جا سکا، اس لیے یہ ترتیب میں اگلے بچے کے لیے محفوظ: ⁨{child}⁩ (نمبر {no})۔',
  },
  childTestPhotoSavedOrderOther: {
    en: '📷 Child no. {read} is not waiting for a strip, so this one is saved for the next in order: {child} (no. {no}).',
    ur: '📷 بچہ نمبر {read} کی پٹی باقی نہیں، اس لیے یہ ترتیب میں اگلے بچے کے لیے محفوظ: ⁨{child}⁩ (نمبر {no})۔',
  },
  childTestPhotoNotOverwritten: {
    en: '📷 {child}\'s strip (no. {no}) is already in, so this photo was not used. If it is another child\'s strip, correct the number on it and send it again.',
    ur: '📷 ⁨{child}⁩ کی پٹی (نمبر {no}) پہلے ہی مل چکی ہے، اس لیے یہ تصویر استعمال نہیں ہوئی۔ اگر یہ کسی اور بچے کی پٹی ہے تو اس پر نمبر درست کر کے دوبارہ بھیجیں۔',
  },
  childTestPhotoAlreadyInNo: {
    en: '📷 {child}\'s strip photo is already in.',
    ur: '📷 ⁨{child}⁩ کی پٹی کی تصویر پہلے ہی مل چکی ہے۔',
  },
  childTestPhotoSaveFailedNo: {
    en: '⚠️ The strip photo for {child} did not save. Please send it again.',
    ur: '⚠️ ⁨{child}⁩ کی پٹی کی تصویر محفوظ نہیں ہو سکی۔ دوبارہ بھیجیں۔',
  },
  childTestNoPhotoAckNo: {
    en: 'OK, no strip photo for {child}. The written sums stay blank.',
    ur: 'ٹھیک ہے، ⁨{child}⁩ کی پٹی کی تصویر نہیں۔ لکھے ہوئے سوال خالی رہیں گے۔',
  },
  childTestChildDoneNo: {
    en: '✅ All three parts for {child} are in. The marks are being worked out; a Check button follows.',
    ur: '✅ ⁨{child}⁩ کے تینوں حصے مل گئے۔ نمبر لگنے کے بعد چیک کا بٹن آئے گا۔',
  },

  // L26 (bd-s1oo0.46.2, CONTRACT §19, design/COACH_JOURNEY_V2.md §3.1) — the coach conversation, v2.
  // Coach-facing lines follow the coach's language; the words said TO the child arrive as values in
  // «quotes» (Urdu for the Urdu story and maths, English for the English story) from the item bank.
  // One Urdu word per thing: حساب (maths), کارڈ (card), وائس نوٹ (voice note), ٹیچر (teacher),
  // جوڑا (a compare pair), سوال (a sum on the card), عبارتی سوال (a word problem read aloud),
  // کہانی کے سوال (story questions). Latin atoms the phone or the card shows (1:10, A–D, 1–4) are isolated.
  childTestL26StartButton: { en: 'Start', ur: 'شروع کریں' },
  childTestL26SendTeachersButton: { en: 'Send to teachers', ur: 'ٹیچرز کو بھیجیں' },
  // The list, until L25's conversation/list.js lands (its own copy replaces these).
  childTestL26ListHeader: { en: 'Grade {grade} · {n} children', ur: 'جماعت {grade} · {n} بچے' },
  childTestL26ListIntro: {
    en: 'Today\'s children, by classroom. Ask each class teacher to send them *one at a time*.',
    ur: 'آج کے بچے، کلاس روم کے مطابق۔ ہر کلاس ٹیچر سے کہیں کہ بچوں کو *ایک ایک کر کے* بھیجیں۔',
  },
  childTestL26ListRoom: { en: '*{room}* · Teacher: {teacher}', ur: '*⁨{room}⁩* · ٹیچر: ⁨{teacher}⁩' },
  childTestL26ListRoomNoTeacher: { en: '*{room}* · ask the head teacher for this room', ur: '*⁨{room}⁩* · اس کمرے کے لیے ہیڈ ٹیچر سے پوچھیں' },
  childTestL26ListItem: { en: '{n}. {name}', ur: '{n}۔ ⁨{name}⁩' },
  childTestL26ListAlternates: { en: 'Only if someone is absent: {children}', ur: 'صرف اگر کوئی غیر حاضر ہو: {children}' },
  childTestL26ChildLine: { en: '{name} · {room} · Teacher: {teacher}', ur: '⁨{name}⁩ · ⁨{room}⁩ · ٹیچر: ⁨{teacher}⁩' },
  childTestL26NameMissing: { en: '(name missing on the class list)', ur: '(کلاس کی فہرست میں نام نہیں)' },
  childTestL26TeacherMessage: {
    en: 'For today\'s child test, please send these children to the coach *one at a time*, in this order:\n{children}',
    ur: 'آج کے بچوں کے ٹیسٹ کے لیے یہ بچے *ایک ایک کر کے*، اسی ترتیب سے کوچ کے پاس بھیجیں:\n{children}',
  },
  childTestL26TeachersSent: { en: 'Sent to {names}.', ur: '⁨{names}⁩ کو بھیج دیا۔' },
  childTestL26TeachersFailed: {
    en: '⚠️ I couldn\'t reach {names} on WhatsApp. Please tell them their children yourself.',
    ur: '⚠️ ⁨{names}⁩ تک واٹس ایپ پر پیغام نہیں پہنچا۔ بچوں کے نام انہیں خود بتا دیں۔',
  },
  childTestL26NoTeachers: {
    en: 'No class teacher on today\'s list can be reached on WhatsApp. Please ask the head teacher to send the children, one at a time.',
    ur: 'آج کی فہرست کا کوئی کلاس ٹیچر واٹس ایپ پر نہیں ملا۔ ہیڈ ٹیچر سے کہیں کہ بچوں کو ایک ایک کر کے بھیجیں۔',
  },
  // The card, named by colour + grade (the colour band on every printed card, L29).
  childTestL26CardG3: { en: '🟩 Green Grade 3', ur: '🟩 جماعت ۳ (سبز)' },
  childTestL26CardG5: { en: '🟦 Blue Grade 5', ur: '🟦 جماعت ۵ (نیلا)' },
  childTestL26CardOther: { en: 'Grade {grade}', ur: 'جماعت {grade}' },
  childTestL26SetupCaption: {
    en: 'You need the *{card}* cards: Urdu, English, Maths. Paper and a pencil.\nSit where other children can\'t hear. About 6 minutes per child.\nThe recording does the marking: you never count anything.',
    ur: 'یہ کارڈ ساتھ رکھیں: *{card}* — اردو، انگریزی، حساب۔ کاغذ اور پنسل بھی۔\nایسی جگہ بیٹھیں جہاں دوسرے بچے نہ سن سکیں۔ ہر بچے کو تقریباً ۶ منٹ لگیں گے۔\nنمبر ریکارڈنگ سے لگیں گے: آپ کو کچھ بھی گننا نہیں۔',
  },
  childTestL26StartWith: { en: 'Start with {name}', ur: '{name} سے شروع' },
  childTestL26Presence: {
    en: '*Child {n} of {total} · {line}*\nBefore recording, say:\n{greet}',
    ur: '*بچہ {n} از {total} · {line}*\nریکارڈنگ سے پہلے کہیں:\n{greet}',
  },
  childTestL26Here: { en: 'Here, start', ur: 'حاضر، شروع کریں' },
  childTestL26Absent: { en: 'Absent', ur: 'غیر حاضر' },
  childTestL26NotWilling: { en: 'Doesn\'t want to', ur: 'رضامند نہیں' },
  childTestL26AbsentLine: { en: '{name}: absent.', ur: '⁨{name}⁩: غیر حاضر۔' },
  childTestL26NotWillingLine: { en: '{name}: doesn\'t want to today.', ur: '⁨{name}⁩: آج رضامند نہیں۔' },
  childTestL26Promoted: { en: '{name} joins today\'s children.', ur: '⁨{name}⁩ آج کے بچوں میں شامل۔' },
  childTestL26NoAlternate: { en: 'No alternate is left for today.', ur: 'آج کے لیے کوئی متبادل بچہ باقی نہیں۔' },
  // The three parts. {b} is 1–3; the title also leads the nudge and the resume line.
  childTestL26PartUrdu: { en: 'Urdu story', ur: 'اردو کہانی' },
  childTestL26PartEnglish: { en: 'English story', ur: 'انگریزی کہانی' },
  childTestL26PartMaths: { en: 'Maths', ur: 'حساب' },
  childTestL26StepTitle: { en: '*{b}/3 {part} · {name}*', ur: '*{b}/۳ {part} · ⁨{name}⁩*' },
  // The Urdu and the English story: the same steps. {questions} is one line per question, ① ② ③.
  // L31 (bd-s1oo0.46.7): every line said TO the child is a placeholder alone on its own line; steps.said()
  // wraps it «…» inside a direction isolate when its script differs from the message's (language-protocol §9).
  childTestL26StepStory: {
    en: '{title}\n{card} card, *{side}* side up, in front of the child.\n1. Tap 🎤 and slide up to lock. Don\'t stop until step 5.\n2. Say:\n   {start}\n   Stay quiet. Stuck for 3 seconds? Point to the next word and say:\n   {go_on}\n3. When the mic shows *1:10*, say:\n   {stop}\n   Look where the child\'s finger is, then turn the card *face down*.\n4. Say:\n   {qintro}\n   Then ask each question and wait for the answer:\n{questions}\n5. Send ➤\n_Can\'t read any word of the first line?_ Turn the card over and say:\n   {fallback}\n   Skip the questions. Then send.',
    ur: '{title}\n{card} کا کارڈ، *{side}* والا رخ اوپر، بچے کے سامنے رکھیں۔\n۱۔ 🎤 دبا کر اوپر سلائیڈ کریں تاکہ مائیک لاک ہو جائے۔ مرحلہ ۵ تک نہ روکیں۔\n۲۔ کہیں:\n   {start}\n   خاموش رہیں۔ بچہ ۳ سیکنڈ اٹکے تو اگلے لفظ کی طرف اشارہ کریں اور کہیں:\n   {go_on}\n۳۔ جب مائیک پر *⁦1:10⁩* ہو تو کہیں:\n   {stop}\n   دیکھیں بچے کی انگلی کہاں ہے، پھر کارڈ *الٹا* کر دیں۔\n۴۔ کہیں:\n   {qintro}\n   پھر ہر سوال پوچھیں اور جواب کا انتظار کریں:\n{questions}\n۵۔ بھیجیں ➤\n_بچہ پہلی سطر کا کوئی لفظ نہ پڑھ پائے تو؟_ کارڈ پلٹیں اور کہیں:\n   {fallback}\n   کہانی کے سوال چھوڑ دیں۔ پھر بھیج دیں۔',
  },
  // L34 (bd-s1oo0.47, CONTRACT §20): a question is asked only if the child read the words its answer needs;
  // this line stands before the question, and the anchor words (the end of that line) follow on their own line.
  childTestL34OnlyIfPast: { en: 'Only if the child read past:', ur: 'صرف اگر بچہ یہ الفاظ پڑھ چکا ہو:' },
  // Maths, oral (the May set): the child reads the pairs and sums off the card; the coach reads the word problems.
  childTestL26StepMaths: {
    en: '{title}\n{card} *maths* card in front of the child. Paper and pencil beside it.\n1. Tap 🎤 and slide up to lock.\n2. Say:\n   {start}\n   Point to each pair *A–D* and say:\n   {compare}\n3. Point to each sum *1–4* and say:\n   {sum}\n   The child may use the paper. No answer after a slow count of 5? Say:\n   {next}\n4. Turn the card face down. Say:\n   {wp_intro}\n   Then read each word problem slowly and wait for the answer:\n{problems}\n5. Say:\n   {stop}\n   Send ➤',
    ur: '{title}\n{card} کا *حساب* والا کارڈ بچے کے سامنے رکھیں۔ کاغذ اور پنسل ساتھ رکھیں۔\n۱۔ 🎤 دبا کر اوپر سلائیڈ کریں تاکہ مائیک لاک ہو جائے۔\n۲۔ کہیں:\n   {start}\n   ہر جوڑے *⁦A–D⁩* کی طرف اشارہ کریں اور کہیں:\n   {compare}\n۳۔ ہر سوال *⁦1–4⁩* کی طرف اشارہ کریں اور کہیں:\n   {sum}\n   بچہ کاغذ پر حل کرے تو ٹھیک ہے۔ آہستہ ۵ تک گننے پر جواب نہ آئے تو کہیں:\n   {next}\n۴۔ کارڈ الٹا کر دیں۔ کہیں:\n   {wp_intro}\n   پھر ہر عبارتی سوال آہستہ پڑھیں اور جواب کا انتظار کریں:\n{problems}\n۵۔ کہیں:\n   {stop}\n   بھیجیں ➤',
  },
  childTestL26Done: { en: '✅ {name} done. Thank the child.', ur: '✅ ⁨{name}⁩ مکمل۔ بچے کا شکریہ ادا کریں۔' },
  childTestL26VisitEnd: {
    en: '🎉 All {n} children done ({min} min). Thank the teachers.',
    ur: '🎉 تمام {n} بچے مکمل ({min} منٹ)۔ ٹیچرز کا شکریہ ادا کریں۔',
  },
  childTestL26NoneTested: {
    en: 'No child was tested on this visit: everyone on today\'s list was absent or did not want to. Send /egra on your next visit.',
    ur: 'اس دورے میں کسی بچے کا ٹیسٹ نہیں ہوا: آج کی فہرست کے سب بچے غیر حاضر تھے یا رضامند نہیں تھے۔ اگلے دورے پر ⁦/egra⁩ بھیجیں۔',
  },
  childTestL26Nudge: {
    en: '{title}\nDid the recording stop? Look for an unsent voice note above the keyboard and press send. If it\'s gone, record this part again.',
    ur: '{title}\nکیا ریکارڈنگ رک گئی؟ کی بورڈ کے اوپر رکا ہوا وائس نوٹ دیکھیں اور بھیج دیں۔ اگر وہ نہیں ہے تو یہ حصہ دوبارہ ریکارڈ کریں۔',
  },
  childTestL26Resume: { en: '{name} is on part {b}/3 ({block}).', ur: '⁨{name}⁩ کا حصہ {b}/۳ ({block}) جاری ہے۔' },
  childTestL26Continue: { en: 'Continue', ur: 'جاری رکھیں' },
  childTestL26Busy: {
    en: '{name} is still on part {b}/3. Finish that child first, or send /cancel to stop.',
    ur: '⁨{name}⁩ کا حصہ {b}/۳ ابھی جاری ہے۔ پہلے یہ بچہ مکمل کریں، یا روکنے کے لیے ⁦/cancel⁩ بھیجیں۔',
  },
  // L36 (bd-s1oo0.50.2, CONTRACT §21.4, design/COACH_JOURNEY_V3.md §3) — battery v3: one plain step message per task.
  // steps-v3.js numbers the steps (1. / ۱۔) and joins these pieces; the words said TO the child arrive as {say}
  // values from the item bank's script, already in «» with their isolate (steps.said). Same words as L26:
  // کتابچہ (the child's booklet), صفحہ (page), مشق (practice), حساب (maths), وائس نوٹ (voice note).
  // Latin atoms the phone shows (1:00, 1:05) are isolated. Gender-neutral throughout.
  childTestL36BlockUrdu: { en: 'Urdu', ur: 'اردو' },
  childTestL36BlockEnglish: { en: 'English', ur: 'انگریزی' },
  childTestL36BlockMaths: { en: 'Maths', ur: 'حساب' },
  childTestL36Header: { en: '*{name}* · {block} {k} of {n} · {title}', ur: '*⁨{name}⁩* · {block} {k} از {n} · {title}' },
  // Task titles when the bank has none for the task (the bank's own `title` wins).
  childTestL36TitleListening: { en: 'Listening', ur: 'سن کر سمجھنا' },
  childTestL36TitleLetters: { en: 'Letters', ur: 'حروف' },
  childTestL36TitleNonwords: { en: 'Made-up words', ur: 'فرضی الفاظ' },
  childTestL36TitleWords: { en: 'Familiar words', ur: 'جانے پہچانے الفاظ' },
  childTestL36TitleStory: { en: 'Story', ur: 'کہانی' },
  childTestL36TitleNumberId: { en: 'Number identification', ur: 'نمبر پہچاننا' },
  childTestL36TitleDiscrimination: { en: 'Which is bigger', ur: 'کون سا بڑا ہے' },
  childTestL36TitleMissing: { en: 'Missing number', ur: 'گمشدہ نمبر' },
  childTestL36TitleAdd1: { en: 'Addition', ur: 'جمع' },
  childTestL36TitleSub1: { en: 'Subtraction', ur: 'تفریق' },
  childTestL36TitleAdd2: { en: 'Harder addition', ur: 'مشکل جمع' },
  childTestL36TitleSub2: { en: 'Harder subtraction', ur: 'مشکل تفریق' },
  childTestL36TitleWordProblems: { en: 'Word problems', ur: 'عبارتی سوال' },
  // The card line: which booklet, which page (one task per side, L38; a gap gets no page).
  childTestL36BookletUrdu: { en: '📖 Urdu booklet, page {page}: {what}', ur: '📖 اردو کتابچہ، صفحہ {page}: {what}' },
  childTestL36BookletEnglish: { en: '📖 English booklet, page {page}: {what}', ur: '📖 انگریزی کتابچہ، صفحہ {page}: {what}' },
  childTestL36BookletMaths: { en: '📖 Maths booklet Grade {grade}, page {page}: {what}', ur: '📖 حساب کا کتابچہ، جماعت {grade}، صفحہ {page}: {what}' },
  childTestL36NoBooklet: { en: '📖 No booklet page: you read aloud. Keep the booklet closed.', ur: '📖 اس حصے کا کوئی صفحہ نہیں: آپ پڑھ کر سنائیں۔ کتابچہ بند رکھیں۔' },
  childTestL36NoBookletWp: {
    en: '📖 No booklet page: you read each problem aloud. Paper, pencil and counters beside the child.',
    ur: '📖 اس حصے کا کوئی صفحہ نہیں: ہر سوال آپ پڑھ کر سنائیں۔ کاغذ، پنسل اور گنتی کی چیزیں بچے کے پاس رکھیں۔',
  },
  // The numbered steps.
  childTestL36Practice: { en: 'Practice row first (not recorded). Point to it and say:\n   {say}', ur: 'پہلے مشق والی لائن (یہ ریکارڈ نہیں ہوتی)۔ اس کی طرف اشارہ کریں اور کہیں:\n   {say}' },
  childTestL36PracticeOnly: { en: 'Practice row first (not recorded): let the child try it.', ur: 'پہلے مشق والی لائن (یہ ریکارڈ نہیں ہوتی): بچے سے کروائیں۔' },
  childTestL36PracticeItems: { en: '   Practice: {items}', ur: '   مشق: {items}' },
  childTestL36SayFirst: { en: 'Before recording, say:\n   {say}', ur: 'ریکارڈنگ سے پہلے کہیں:\n   {say}' },
  childTestL36PracticeHelp: { en: '   Wrong? Show the right answer, as your coach card says.', ur: '   جواب غلط ہو تو صحیح جواب بتائیں، جیسا کوچ کارڈ پر لکھا ہے۔' },
  childTestL36NoAnswer: {
    en: '   No answer after {s} seconds? Point to the next one and say:\n   {say}',
    ur: '   {s} سیکنڈ تک جواب نہ آئے تو اگلے کی طرف اشارہ کریں اور کہیں:\n   {say}',
  },
  childTestL36WpPractice: {
    en: 'Practice problem first (wrong? use the counters, as your coach card says):\n   {say}',
    ur: 'پہلے مشق والا سوال (جواب غلط ہو تو گنتی کی چیزوں سے سمجھائیں، جیسا کوچ کارڈ پر لکھا ہے):\n   {say}',
  },
  childTestL36Mic: { en: 'Tap 🎤 and slide up to lock.', ur: '🎤 دبا کر اوپر سلائیڈ کریں تاکہ مائیک لاک ہو جائے۔' },
  childTestL36MicWhole: { en: 'Tap 🎤 and slide up to lock. Record the whole task.', ur: '🎤 دبا کر اوپر سلائیڈ کریں تاکہ مائیک لاک ہو جائے۔ پورا حصہ ریکارڈ کریں۔' },
  childTestL36Say: { en: 'Say:\n   {say}', ur: 'کہیں:\n   {say}' },
  childTestL36GoOn: {
    en: '   Stuck for {s} seconds? Point to the next one and say:\n   {say}',
    ur: '   بچہ {s} سیکنڈ اٹکے تو اگلے کی طرف اشارہ کریں اور کہیں:\n   {say}',
  },
  childTestL36Ask: { en: '   Point to each one and ask:\n   {say}', ur: '   ہر ایک کی طرف اشارہ کریں اور پوچھیں:\n   {say}' },
  childTestL36StopAt: { en: 'At *1:00* on the mic, say:\n   {say}', ur: 'جب مائیک پر *⁦1:00⁩* ہو تو کہیں:\n   {say}' },
  childTestL36SendAt: { en: '   Send ➤ at about *1:05*.', ur: '   تقریباً *⁦1:05⁩* پر بھیجیں ➤' },
  childTestL36Finger: { en: '   Look where the child\'s finger is, then close the booklet.', ur: '   دیکھیں بچے کی انگلی کہاں ہے، پھر کتابچہ بند کر دیں۔' },
  childTestL36Questions: {
    en: 'Say:\n   {say}\n   Then ask each question and wait for the answer:\n{questions}',
    ur: 'کہیں:\n   {say}\n   پھر ہر سوال پوچھیں اور جواب کا انتظار کریں:\n{questions}',
  },
  childTestL36QuestionsNoIntro: { en: 'Ask each question and wait for the answer:\n{questions}', ur: 'ہر سوال پوچھیں اور جواب کا انتظار کریں:\n{questions}' },
  childTestL36ReadStory: { en: 'Read the story {times}, slowly:\n   {story}', ur: 'کہانی آہستہ آہستہ {times} پڑھ کر سنائیں:\n   {story}' },
  childTestL36Times1: { en: 'once', ur: 'ایک بار' },
  childTestL36Times2: { en: 'twice', ur: 'دو بار' },
  childTestL36TimesN: { en: '{n} times', ur: '{n} بار' },
  childTestL36ReadProblems: { en: 'Read each problem slowly and wait for the answer:\n{problems}', ur: 'ہر سوال آہستہ پڑھیں اور جواب کا انتظار کریں:\n{problems}' },
  childTestL36ReadProblemsThen: { en: '   Then read each problem slowly and wait for the answer:\n{problems}', ur: '   پھر ہر سوال آہستہ پڑھیں اور جواب کا انتظار کریں:\n{problems}' },
  childTestL36NoAttempt: { en: '   No attempt after {s} seconds? Say:\n   {say}', ur: '   {s} سیکنڈ تک کوشش نہ ہو تو کہیں:\n   {say}' },
  childTestL36Send: { en: 'Send ➤', ur: 'بھیجیں ➤' },
  childTestL36EndSend: { en: 'At the end, say:\n   {say}\n   Send ➤', ur: 'آخر میں کہیں:\n   {say}\n   بھیجیں ➤' },
  // The stop rule, one line under the steps.
  childTestL36RuleFirstRow: { en: '_Nothing right in the first row? Say {say} and send._', ur: '_پہلی لائن میں کچھ بھی درست نہ ہو تو کہیں {say} اور بھیج دیں۔_' },
  childTestL36RuleFirstLine: {
    en: '_Nothing right in the first line? Say {say}, skip the questions and send._',
    ur: '_پہلی سطر میں کچھ بھی درست نہ ہو تو کہیں {say}، سوال چھوڑ دیں اور بھیج دیں۔_',
  },
  childTestL36RuleConsecutive: { en: '_Stop after {n} wrong in a row: say {say} and send._', ur: '_لگاتار {n} جواب غلط ہوں تو رک جائیں: کہیں {say} اور بھیج دیں۔_' },
  childTestL36RuleFirstRowNoSay: { en: '_Nothing right in the first row? Stop there and send._', ur: '_پہلی لائن میں کچھ بھی درست نہ ہو تو وہیں روک کر بھیج دیں۔_' },
  childTestL36RuleFirstLineNoSay: { en: '_Nothing right in the first line? Stop there, skip the questions and send._', ur: '_پہلی سطر میں کچھ بھی درست نہ ہو تو وہیں روکیں، سوال چھوڑ دیں اور بھیج دیں۔_' },
  childTestL36RuleConsecutiveNoSay: { en: '_Stop after {n} wrong in a row, then send._', ur: '_لگاتار {n} جواب غلط ہوں تو وہیں روک کر بھیج دیں۔_' },
  childTestL36StopAtNoSay: { en: 'At *1:00* on the mic, stop the child.', ur: 'جب مائیک پر *⁦1:00⁩* ہو تو بچے کو روک دیں۔' },
  childTestL36SkipHint: { en: '_Can\'t do this one? Type *skip*._', ur: '_یہ حصہ نہ ہو سکے تو *چھوڑیں* لکھ کر بھیجیں۔_' },
  childTestL36SpecMissing: {
    en: 'The instructions for this part did not load. Use your coach card, record the part, and send.',
    ur: 'اس حصے کی ہدایات نہیں کھلیں۔ اپنا کوچ کارڈ دیکھیں، یہ حصہ ریکارڈ کریں اور بھیج دیں۔',
  },
  // Replies and the lines that ride on the next step.
  childTestL36Ack: { en: '🎧 Got it · {title}', ur: '🎧 ملا · {title}' },
  childTestL36Skipped: { en: '⏭️ Skipped: {title}.', ur: '⏭️ چھوڑ دیا: {title}۔' },
  childTestL36Gap: { en: '⏭️ {title}: not part of this test yet, so it is skipped.', ur: '⏭️ {title}: یہ حصہ ابھی اس ٹیسٹ میں شامل نہیں، اس لیے چھوڑ دیا۔' },
  childTestL36SkipTaken: { en: '{title}: this part is already recorded. Go on with the next part.', ur: '{title}: یہ حصہ پہلے ہی ریکارڈ ہو چکا ہے۔ اگلا حصہ کریں۔' },
  childTestL36SkipFailed: {
    en: '⚠️ I couldn\'t save the skip for {title}. Please type *skip* again, or record it.',
    ur: '⚠️ {title} کو چھوڑنا محفوظ نہیں ہوا۔ دوبارہ *چھوڑیں* لکھیں، یا یہ حصہ ریکارڈ کریں۔',
  },
  childTestL36Resume: { en: '{name} is on {block} {k} of {n} ({title}).', ur: '⁨{name}⁩ کا {block} {k} از {n} ({title}) جاری ہے۔' },
  // L28 (bd-s1oo0.46.4, CONTRACT §19): the end-of-visit results and the one review form. The coach is
  // never asked for a count; the form lists only answers the recording did not settle.
  // Results, one line per child: "{child} — {parts}", parts joined with " · ".
  childTestSumLine: { en: '{child} — {parts}', ur: '⁨{child}⁩ کے نمبر: {parts}' },
  childTestSumWords: { en: '{block} {wpm} words/min', ur: '{block} {wpm} الفاظ فی منٹ' },
  childTestSumAnswers: { en: '{right} of {of} answers', ur: '{of} میں سے {right} جواب' },
  // L34 (bd-s1oo0.47, CONTRACT §20): only the questions the child reached are asked; scored out of those asked.
  childTestSumAnswersAsked: { en: 'answers {right} of {asked} asked', ur: 'پوچھے گئے {asked} میں سے {right} جواب درست' },
  childTestSumNoneAsked: { en: 'no questions asked', ur: 'کوئی سوال نہیں پوچھا گیا' },
  childTestSumNotReached: { en: '({n} not reached)', ur: '({n} سوال تک نہیں پہنچے)' },
  childTestSumLetters: { en: '{block} letters {letters} of {lof}, words {words} of {wof}', ur: '{block} حروف {lof} میں سے {letters}، الفاظ {wof} میں سے {words}' },
  childTestSumStoryNotScored: { en: '{block} story not scored', ur: '{block} کہانی کے نمبر نہیں لگے' },
  childTestSumMaths: { en: '{block} {right} of {of}', ur: '{block} {of} میں سے {right}' },
  childTestSumNotScored: { en: '{block} not scored', ur: '{block} کے نمبر نہیں لگے' },
  childTestSumNone: { en: 'No child was tested on this visit.', ur: 'اس دورے میں کسی بچے کا ٹیسٹ نہیں ہوا۔' },
  // The review message (Flow CTA): header ≤ 60, button ≤ 20.
  childTestReviewHeader: { en: '{n} answers need your ear', ur: '{n} جواب آپ خود سن کر بتائیں' },
  childTestReviewHeaderOne: { en: '1 answer needs your ear', ur: '۱ جواب آپ خود سن کر بتائیں' },
  childTestReviewResults: { en: 'Results:', ur: 'نتائج:' },
  childTestReviewAsk: {
    en: '{n} answers need your ear ({time}). The recording did not settle them. Tap «Check answers» and mark what the child said.',
    ur: '{n} جواب آپ خود سن کر بتائیں ({time})۔ ریکارڈنگ سے ان کا فیصلہ نہیں ہو سکا۔ «جواب چیک کریں» دبائیں اور بتائیں کہ بچے نے کیا کہا۔',
  },
  // {time} above, from review-view.reviewTime: about 6 s per item (L31).
  childTestReviewTimeMinute: { en: 'about a minute', ur: 'تقریباً ایک منٹ' },
  childTestReviewTimeMinutes: { en: 'about {m} minutes', ur: 'تقریباً {m} منٹ' },
  childTestReviewCta: { en: 'Check answers', ur: 'جواب چیک کریں' },
  // The form (one screen). Item heading ≤ 80, radio label ≤ 30, description ≤ 300, footer ≤ 35.
  childTestReviewHeading: { en: 'Answers to check', ur: 'یہ جواب چیک کریں' },
  childTestReviewIntro: {
    en: 'The recording did not settle these answers. Mark what the child said. You can play the voice note in the chat first.',
    ur: 'ریکارڈنگ سے ان جوابوں کا فیصلہ نہیں ہو سکا۔ بتائیں کہ بچے نے کیا کہا۔ چاہیں تو پہلے چیٹ میں وائس نوٹ سن لیں۔',
  },
  childTestReviewMark: { en: "The child's answer", ur: 'بچے کا جواب' },
  childTestReviewRight: { en: 'Right', ur: 'صحیح' },
  childTestReviewWrong: { en: 'Wrong', ur: 'غلط' },
  childTestReviewNone: { en: "Didn't answer", ur: 'جواب نہیں دیا' },
  childTestReviewSave: { en: 'Save answers', ur: 'جواب محفوظ کریں' },
  childTestReviewWho: { en: '{child} · {part}', ur: '⁨{child}⁩ کا {part}' },
  childTestReviewPartQuestion: { en: '{block} question {n}', ur: '{block} سوال {n}' },
  childTestReviewPartCompare: { en: 'Maths which is bigger {n}', ur: 'حساب بڑا نمبر {n}' },
  childTestReviewPartSum: { en: 'Maths sum {n}', ur: 'حساب سوال {n}' },
  childTestReviewPartWordProblem: { en: 'Maths word problem {n}', ur: 'حساب عبارتی سوال {n}' },
  childTestReviewCompareText: { en: 'Which is bigger: {a} or {b}?', ur: 'کون سا نمبر بڑا ہے: {a} یا {b}؟' },
  childTestReviewHeard: { en: 'Heard: «{heard}»', ur: 'سنا گیا: «{heard}»' },
  childTestReviewHeardNothing: { en: 'Heard: nothing clear', ur: 'سنا گیا: کچھ واضح نہیں' },
  childTestReviewNoText: { en: '(question text not found)', ur: '(سوال کا متن نہیں ملا)' },
  // After the form is sent.
  childTestReviewSaved: {
    en: '✓ Saved. The marks for this visit are complete. Thank you.',
    ur: '✓ محفوظ ہو گیا۔ اس دورے کے نمبر مکمل ہیں۔ شکریہ۔',
  },
  childTestReviewAlready: {
    en: 'These answers were saved earlier. Nothing was changed.',
    ur: 'یہ جواب پہلے ہی محفوظ ہو چکے ہیں۔ کچھ تبدیل نہیں ہوا۔',
  },
  childTestReviewNotSaved: {
    en: "The answers didn't save. Tap «Check answers» above and send them again.",
    ur: 'جواب محفوظ نہیں ہوئے۔ اوپر «جواب چیک کریں» دبائیں اور دوبارہ بھیجیں۔',
  },
  // L39 (bd-s1oo0.50.5, CONTRACT §21.6): battery v3 results and review. Results: per child, one line per block,
  // one part per task (review-v3.js). Rates are words or items per minute; "≈" marks a provisional task (R8 §4).
  childTestL39SumChild: { en: '*{child}*', ur: '*{child}* کے نتائج' },
  childTestL39SumBlock: { en: '{block}: {parts}', ur: '{block} میں: {parts}' },
  childTestL39Rate: { en: '{task} {rate}/min', ur: '{task} {rate} فی منٹ' },
  childTestL39RateApprox: { en: '{task} ≈{rate}/min', ur: '{task} ≈{rate} فی منٹ' },
  childTestL39Score: { en: '{task} {right}/{of}', ur: '{task} {of} میں سے {right}' },
  childTestL39ScoreApprox: { en: '{task} ≈{right}/{of}', ur: '{task} ≈{of} میں سے {right}' },
  childTestL39Skipped: { en: '{task} skipped', ur: '{task} چھوڑ دیا' },
  childTestL39NotScored: { en: '{task} not scored', ur: '{task} کے نمبر نہیں لگے' },
  // Short task names in the results line.
  childTestL39TaskListening: { en: 'listening', ur: 'سننا' },
  childTestL39TaskLetters: { en: 'letters', ur: 'حروف' },
  childTestL39TaskNonwords: { en: 'made-up', ur: 'بے معنی الفاظ' },
  childTestL39TaskWords: { en: 'words', ur: 'الفاظ' },
  childTestL39TaskStory: { en: 'story', ur: 'کہانی' },
  childTestL39TaskNumberId: { en: 'number ID', ur: 'نمبر پہچان' },
  childTestL39TaskDiscrimination: { en: 'bigger', ur: 'بڑا نمبر' },
  childTestL39TaskMissing: { en: 'missing', ur: 'گمشدہ نمبر' },
  childTestL39TaskAdd1: { en: '+', ur: 'جمع' },
  childTestL39TaskSub1: { en: '−', ur: 'تفریق' },
  childTestL39TaskAdd2: { en: 'harder +', ur: 'مشکل جمع' },
  childTestL39TaskSub2: { en: 'harder −', ur: 'مشکل تفریق' },
  childTestL39TaskWordProblems: { en: 'problems', ur: 'عبارتی سوال' },
  // The review form: "{child} · {part}" (≤ 80), part = "{block} {task}" with the task's full name. Urdu reads
  // "<child> کا حصہ: اردو، کہانی": حصہ is masculine, so the v2 «کا» agrees whatever the task's noun.
  childTestL39Part: { en: '{block} {task}', ur: 'حصہ: {block}، {task}' },
  childTestL39NameListening: { en: 'listening', ur: 'سننا' },
  childTestL39NameLetters: { en: 'letters', ur: 'حروف' },
  childTestL39NameNonwords: { en: 'made-up words', ur: 'بے معنی الفاظ' },
  childTestL39NameWords: { en: 'words', ur: 'الفاظ' },
  childTestL39NameStory: { en: 'story', ur: 'کہانی' },
  childTestL39NameNumberId: { en: 'number ID', ur: 'نمبر پہچان' },
  childTestL39NameDiscrimination: { en: 'which is bigger', ur: 'بڑا نمبر' },
  childTestL39NameMissing: { en: 'missing number', ur: 'گمشدہ نمبر' },
  childTestL39NameAdd1: { en: '+ quick', ur: 'جمع' },
  childTestL39NameSub1: { en: '− quick', ur: 'تفریق' },
  childTestL39NameAdd2: { en: 'harder +', ur: 'مشکل جمع' },
  childTestL39NameSub2: { en: 'harder −', ur: 'مشکل تفریق' },
  childTestL39NameWordProblems: { en: 'word problems', ur: 'عبارتی سوال' },
  // The item as the child saw it (TextBody).
  childTestL39ItemQuestion: { en: 'Question {n}: {text}', ur: 'سوال {n}: {text}' },
  childTestL39ItemSum: { en: 'Sum {n}: {a} {op} {b}', ur: 'سوال {n}: ⁦{a} {op} {b}⁩' },
  childTestL39ItemMissing: { en: 'Missing number: {seq}', ur: 'گمشدہ نمبر: {seq}' },
  childTestL39ItemProblem: { en: 'Problem {n}: {text}', ur: 'سوال {n}: {text}' },
  childTestL39ItemNumber: { en: 'Number {n}: {value}', ur: 'نمبر {n}: {value}' },
  childTestL39ItemPrinted: { en: 'Item {n}: {value}', ur: 'حصہ {n}: {value}' },
  // A review longer than one form comes in parts, one Flow message each. Header ≤ 60.
  childTestL39ReviewHeader: { en: '{n} answers need your ear · {p}/{pages}', ur: '{n} جواب آپ خود سن کر بتائیں · {p}/{pages}' },
  childTestL39ReviewHeading: { en: 'Answers to check · {p}/{pages}', ur: 'یہ جواب چیک کریں · {p}/{pages}' },
  childTestL39ReviewPart: {
    en: 'Part {p} of {pages}. The next part comes when you save this one.',
    ur: 'حصہ {p} از {pages}۔ یہ محفوظ کریں تو اگلا حصہ آئے گا۔',
  },
  childTestL39ReviewResultsAbove: { en: 'The results are in the message above.', ur: 'نتائج اوپر والے پیغام میں ہیں۔' },
  // L25 (bd-s1oo0.46.1, CONTRACT §19, R1 §7): children are found by full name, the roster's class
  // label and the class teacher — never a roll. Names are isolated (FSI…PDI) by conversation/identity.js
  // and conversation/list.js, which build these lines. No "Ms"/"Sir": the roster has no gender.
  childTestNoSection: { en: 'no section', ur: 'سیکشن نہیں' },
  childTestThisChild: { en: 'this child', ur: 'اس بچے' },
  childTestTeacherIs: { en: 'Teacher: {name}', ur: 'ٹیچر: {name}' },
  childTestNamesakeCount: { en: '{n} in this class', ur: 'اس جماعت میں {n}' },
  childTestListV2Header: { en: '{grade} · {n} children', ur: '{grade} · {n} بچے' },
  childTestListV2Intro: {
    en: 'Today\'s children, by classroom. Ask each class teacher to send them *one at a time*.',
    ur: 'آج کے بچے، جماعت وار۔ ہر کلاس ٹیچر سے کہیں کہ بچے *ایک ایک کر کے* بھیجیں۔',
  },
  childTestListV2NoTeacher: { en: 'ask the head teacher for this room', ur: 'اس جماعت کے لیے ہیڈ ٹیچر سے پوچھیں' },
  childTestListV2Alternates: { en: 'Only if someone is absent: {children}', ur: 'صرف اگر کوئی غیر حاضر ہو: {children}' },
  childTestListV2Returning: { en: 'returning · Form B', ur: 'دوبارہ · فارم B' },
  childTestListV2Done: { en: 'done ✓', ur: 'مکمل ✓' },
  childTestListV2Absent: { en: 'absent', ur: 'غیر حاضر' },
  childTestListV2Refused: { en: 'doesn\'t want to', ur: 'آمادہ نہیں' },
  childTestListV2Start: { en: 'Start', ur: 'شروع کریں' },
  childTestListV2SendTeachers: { en: 'Send to the teachers', ur: 'ٹیچرز کو بھیجیں' },
  childTestTeacherMessageRoom: {
    en: 'For today\'s reading and maths check, please send these children from {cls} to the coach one at a time, in this order:\n{children}\nWhen one comes back, send the next.',
    ur: 'آج کے پڑھائی اور حساب کے جائزے کے لیے {cls} کے یہ بچے ایک ایک کر کے اسی ترتیب سے کوچ کے پاس بھیجیں:\n{children}\nایک بچہ واپس آئے تو اگلا بھیجیں۔',
  },
  // M4c challenge — the kid's Challenge on the web quiz (web-quiz-challenge.js): exercise names and the mascot's
  // spoken lines (each also recorded once as a clip). Gender-neutral: imperatives, no first-person verbs.
  wqChBiggerName: { en: 'Which is bigger?', ur: 'کون سا بڑا ہے؟' },
  wqChReadName: { en: 'Read aloud', ur: 'اونچی آواز میں پڑھیں' },
  wqChBiggerIntro: { en: 'Two numbers will pop up. Tap the bigger one!', ur: 'دو نمبر آئیں گے۔ بڑے نمبر کو چھوئیں!' },
  wqChBiggerStart: { en: 'Ready? Go!', ur: 'تیار؟ شروع کریں!' },
  wqChBiggerStop: { en: 'All done!', ur: 'بس، ہو گیا!' },
  wqChBiggerDone: { en: 'Well done! You did it!', ur: 'شاباش! بہت خوب!' },
  wqChReadIntro: {
    en: 'Here is a short story. Read it out loud, as well as you can. If a word is hard, go on to the next one.',
    ur: 'یہ ایک چھوٹی سی کہانی ہے۔ اسے اونچی آواز میں پڑھیں۔ کوئی لفظ مشکل لگے تو اگلا لفظ پڑھیں۔',
  },
  wqChReadStart: { en: 'Ready? Begin.', ur: 'تیار ہو جائیں۔ شروع کریں!' },
  wqChReadStop: { en: 'Stop. Thank you!', ur: 'رک جائیں۔ شکریہ!' },
  wqChReadDone: { en: 'Great reading! Well done.', ur: 'بہت اچھا پڑھا! شاباش!' },
  // "Listen and answer": the bank's listening story, played twice, then tap questions (gender-neutral; no test words)
  wqChListenName: { en: 'Listen and answer', ur: 'سنیں اور جواب دیں' },
  wqChListenIntro: { en: 'Listen to a short story two times. Then answer the questions!', ur: 'ایک چھوٹی سی کہانی دو بار سنیں۔ پھر سوالوں کے جواب دیں!' },
  wqChListenStart: { en: 'Listen carefully.', ur: 'غور سے سنیں۔' },
  wqChListenStop: { en: 'Now the questions!', ur: 'اب سوال!' },
  wqChListenDone: { en: 'Well done! Good listening.', ur: 'شاباش! آپ نے بہت غور سے سنا۔' },
  // Read aloud under the read guard (web_quiz_challenge_read_guard): the local microphone check, the one way out
  // of a timed reading, Home's question, and how a reading ended. Page copy, no WhatsApp field. Gender-neutral.
  wqChMicSay: { en: 'Say "Jugnu!" so I can hear you.', ur: '"جگنو!" کہیں تاکہ میں آپ کو سن سکوں۔' },
  wqChMicHeard: { en: 'I can hear you!', ur: 'آپ کی آواز آ رہی ہے!' },   // bd-i7b04v: no saving claim (the voice goes to Soniox)
  wqChMicSilent: { en: "Jugnu can't hear you yet.", ur: 'جگنو کو ابھی آپ کی آواز نہیں آ رہی۔' },
  wqChStuck: { en: 'The rest is too hard', ur: 'آگے بہت مشکل ہے' },
  wqChStopAsk: { en: 'Stop reading?', ur: 'پڑھنا روکیں؟' },
  wqChIncomplete: { en: 'You read {words} words. Read for the whole minute to get your number!', ur: 'آپ نے {words} لفظ پڑھے۔ اپنا نمبر پانے کے لیے پورا منٹ پڑھیں!' },
  wqChWholeMinute: { en: 'You read for the whole minute!', ur: 'آپ نے پورا منٹ پڑھا!' },
  // "Missing number" (EGMA's missing-number task on a keypad) and the trail (each exercise a stop on a map, a finish
  // badge on a stop's first play). Page copy, no WhatsApp field. Gender-neutral; no test words; the page fills
  // {name} (the mascot), {done} {total} {n} (Western digits, isolated LTR in Urdu: the keypad is Western).
  wqChMissingName: { en: 'Missing number', ur: 'غائب نمبر' },
  wqChMissingIntro: { en: 'One number is missing. Type the missing number!', ur: 'ایک نمبر غائب ہے۔ غائب نمبر لکھیں!' },
  wqChMissingStart: { en: 'Ready? Go!', ur: 'تیار؟ شروع کریں!' },
  wqChMissingStop: { en: 'All done!', ur: 'بس، ہو گیا!' },
  wqChMissingDone: { en: 'Well done! You finished this stop.', ur: 'شاباش! آپ نے یہ پڑاؤ مکمل کر لیا۔' },
  wqChMissingAsk: { en: 'Which number is missing?', ur: 'کون سا نمبر غائب ہے؟' },
  wqChMissingYes: { en: 'Yes! {n} goes here.', ur: 'جی ہاں! یہاں {n} آئے گا۔' },
  wqChMissingWas: { en: '{n} goes here. Let us try another.', ur: 'یہاں {n} آئے گا۔ ایک اور کریں۔' },
  wqChMissingSkip: { en: 'Skip', ur: 'چھوڑیں' },
  wqChTrailTitle: { en: "{name}'s Trail", ur: '{name} کا راستہ' },
  wqChTrailSub: { en: '{done} of {total} stops done. Pick any stop!', ur: '{total} میں سے {done} پڑاؤ مکمل۔ کوئی بھی پڑاؤ چنیں!' },
  wqChTrailAllDone: { en: "You finished {name}'s Trail!", ur: 'آپ نے {name} کا راستہ مکمل کر لیا!' },
  wqChTrailBadge: { en: 'Done', ur: 'مکمل' },
  wqChTrailNext: { en: 'Next', ur: 'اگلا' },
  wqChTrailMic: { en: 'uses the microphone', ur: 'مائیک استعمال ہوگا' },
  wqChTrailNeedsMic: { en: 'needs a microphone', ur: 'مائیک چاہیے' },
  wqChTrailMicWait: { en: 'This stop needs a microphone. It will wait for you!', ur: 'اس پڑاؤ کے لیے مائیک چاہیے۔ یہ انتظار کرے گا!' },
  wqChTrailMicAgain: { en: 'Try the microphone again', ur: 'مائیک دوبارہ آزمائیں' },
  // asked once per sitting, nothing preselected; recorded on the run, the badge comes either way
  wqChHelpAsk: { en: 'On your own, or with help?', ur: 'اکیلے، یا کسی کی مدد سے؟' },
  wqChHelpNo: { en: 'On my own', ur: 'اکیلے' },
  wqChHelpYes: { en: 'With help', ur: 'مدد کے ساتھ' },
  wqChTrailOther: { en: 'Go to another stop', ur: 'کسی اور پڑاؤ پر جائیں' },
  wqChTrailBack: { en: 'Back to the trail', ur: 'راستے پر واپس' },
  wqChTrailPractice: { en: 'Practice round. Play as much as you like!', ur: 'مشق کا دور۔ جتنا چاہیں کھیلیں!' },
  wqChTrailStopDone: { en: 'Stop done!', ur: 'پڑاؤ مکمل!' },

  // bd-fmf24g.43 — "Send on WhatsApp" (share-send.service.js): the words that fill a share template's variables when the
  // item does not name itself. Read RAW, never through resolveUx: they are template parameters, not chat text, so no
  // direction mark is added. The app's own words: باب (assessment chapterShort), پرچہ, لیسن پلان (planFallback),
  // ڈیجیٹل کوچنگ مشاہدہ (coaching dcObservation), مشاہدہ, جماعت {g} (kit grade). shareClassFallback fills "{x} class" /
  // "{x} کی کلاس" when a report names neither grade nor subject: "Your class" / "آپ کی کلاس".
  shareChapter: { en: 'Chapter {n}', ur: 'باب {n}' },
  shareSubjectPaper: { en: '{subject} paper', ur: '{subject} کا پرچہ' },
  sharePaper: { en: 'Paper', ur: 'پرچہ' },
  shareLessonPlan: { en: 'Lesson plan', ur: 'لیسن پلان' },
  shareDcObservation: { en: 'DC observation', ur: 'ڈیجیٹل کوچنگ مشاہدہ' },
  shareObservation: { en: 'Observation', ur: 'مشاہدہ' },
  shareGrade: { en: 'Grade {grade}', ur: 'جماعت {grade}' },
  shareClassFallback: { en: 'Your', ur: 'آپ' },
  // A quiz link's head guessed before the bot answers, with nothing kept (web_quiz_head_guess_honest): the quiz's
  // generic words, with no kind and no question count; {mascot} = the brand's mascot name in the page's language.
  quizHeadGuessTitle: { en: 'Quiz', ur: 'کوئز' },
  quizHeadGuessDesc: { en: '{mascot} reads it with you', ur: '{mascot} کے ساتھ پڑھیں' },

  // ─── /feedback and /bug on WhatsApp (services/feedback/whatsapp-feedback-intake.service.js) ───────────────────────
  // The Urdu is a first draft for review. "Feedback" is رائے, as in remarkCommentLabel and the coaching survey.
  // Commands and the reference are isolated (LRI…PDI) in Urdu so they are not painted "feedback/" or "Q9K3-NF".
  // The three topic labels are reply-button titles: 20 code points at most.
  waFeedbackPickTopic: {
    en: 'What is it about? Pick one, then send me your message.',
    ur: 'یہ کس بارے میں ہے؟ ایک چنیں، پھر اپنا پیغام بھیجیں۔',
  },
  waFeedbackTopicBroken: { en: 'Not working', ur: 'کچھ کام نہیں کر رہا' },
  waFeedbackTopicIdea: { en: 'An idea', ur: 'ایک تجویز' },
  waFeedbackTopicOther: { en: 'Something else', ur: 'کچھ اور' },
  waFeedbackAsk: {
    en: 'Tell me in one message: type it, or send a voice note.\n\n(Send /menu to cancel.)',
    ur: 'ایک پیغام میں بتائیں: لکھ دیں یا وائس نوٹ بھیجیں۔\n\n(منسوخ کرنے کے لیے ⁦/menu⁩ بھیجیں۔)',
  },
  waFeedbackBugAsk: {
    en: 'What isn\'t working? Tell me in one message: type it, or send a voice note.\n\n(Send /menu to cancel.)',
    ur: 'کیا چیز کام نہیں کر رہی؟ ایک پیغام میں بتائیں: لکھ دیں یا وائس نوٹ بھیجیں۔\n\n(منسوخ کرنے کے لیے ⁦/menu⁩ بھیجیں۔)',
  },
  waFeedbackThanks: {
    en: 'Thank you, I\'ve passed this to the team. Your reference is {ref}.',
    ur: 'شکریہ، یہ ٹیم تک پہنچا دیا گیا ہے۔ آپ کا حوالہ نمبر ⁦{ref}⁩ ہے۔',
  },
  waFeedbackFailed: {
    en: 'Sorry, I couldn\'t save that just now. Reply *retry* in a few minutes and I\'ll try again.',
    ur: 'معذرت، یہ ابھی محفوظ نہیں ہو سکا۔ چند منٹ بعد ⁦*retry*⁩ یا «دوبارہ» لکھیں، میں پھر کوشش کروں گی۔',
  },
  waFeedbackFailedVoice: {
    en: 'Sorry, I couldn\'t save that voice note just now. Please send it again in a few minutes.',
    ur: 'معذرت، یہ وائس نوٹ ابھی محفوظ نہیں ہو سکا۔ براہ کرم چند منٹ بعد دوبارہ بھیجیں۔',
  },
  waFeedbackUnclear: {
    en: 'I couldn\'t hear that clearly. Please send it again, or type it.',
    ur: 'یہ وائس نوٹ واضح سنائی نہیں دیا۔ براہ کرم دوبارہ بھیجیں یا لکھ دیں۔',
  },
  waFeedbackStartFailed: {
    en: 'Sorry, I couldn\'t start that just now. Please send /feedback again in a few minutes.',
    ur: 'معذرت، یہ ابھی شروع نہیں ہو سکا۔ چند منٹ بعد دوبارہ ⁦/feedback⁩ بھیجیں۔',
  },
  waFeedbackDailyCap: {
    en: 'That\'s a lot of feedback for one day, thank you! Please send more tomorrow.',
    ur: 'آج کے لیے رائے کی حد پوری ہو گئی ہے، شکریہ! مزید کل بھیجیں۔',
  },
  waFeedbackRegisterFirst: {
    en: 'Please register first, then send /feedback. Type /register to start.',
    ur: 'پہلے رجسٹر کریں، پھر ⁦/feedback⁩ بھیجیں۔ شروع کرنے کے لیے ⁦/register⁩ لکھیں۔',
  },

  // ── a file WhatsApp could not hand us (bd-r2uzg1.2, Meta error 131052) ───────
  // services/inbound-media-failed.service.js — at most one a day per sender. Impersonal toward the reader in Urdu
  // (no verb agrees with her). "Too big" is a separate line: a file over the limit fails as a Document too.
  inboundMediaResend: {
    en: 'Your file did not reach us: WhatsApp could not pass it on. Please send it again as a Document.',
    ur: 'آپ کی فائل ہم تک نہیں پہنچی، واٹس ایپ اسے آگے نہیں بھیج سکا۔ براہ کرم اسے دوبارہ ڈاکیومنٹ کے طور پر بھیجیں۔',
  },
  inboundMediaTooBig: {
    en: 'Your file did not reach us: it is bigger than WhatsApp allows (100 MB). Please send a shorter or smaller file.',
    ur: 'آپ کی فائل ہم تک نہیں پہنچی، یہ واٹس ایپ کی حد سے بڑی ہے۔ براہ کرم چھوٹی فائل بھیجیں۔',
  },

  // ── her own grades 1-5 plan: the children-visible line (bd-snkn32.53) ────────
  // services/lp-k5-own-children.js — printed at the top of the Opening, in the BOOK's language (classroom content,
  // frozen with the plan), never the teacher's UI language. Not a WhatsApp string.
  lpOwnChildrenLine: {
    en: 'Make it theirs: use a girl\'s and a boy\'s name from your class in the examples (for example Ayesha and Bilal), '
      + 'a place the children know (home, the bazaar, the school), and ask one child for their own example.',
    ur: 'سبق کو بچوں کا بنائیں: مثالوں میں اپنی جماعت کی ایک لڑکی اور ایک لڑکے کا نام لیں (جیسے عائشہ اور بلال)، '
      + 'کوئی جانی پہچانی جگہ لیں (گھر، بازار، اسکول)، اور ایک بچے سے اس کی اپنی مثال پوچھیں۔',
  },
  // bd-f3b562 (queue #233) — the same refusal while her observation waits on THAT recording: said every time (2-min
  // burst guard), naming the step, so a refused debrief never looks like a stuck one. The visit is safe; the way through
  // is a Document (the debrief and lesson routers take an audio Document of any length), or for the debrief, the mic.
  // Urdu: impersonal toward the reader; the Latin button names are isolated (LRI … PDI). NATIVE-CHECK.
  inboundMediaObserveDebrief: {
    en: 'Your debrief recording did not reach us: WhatsApp could not pass the file on. Your visit is safe and still waiting for it.\n\n'
      + 'Please send it again as a *Document*: tap 📎 → *Document*, pick the recording and tap *Send*. '
      + 'Or record the talk here with the 🎙 button.',
    ur: 'آپ کی ڈی بریف کی ریکارڈنگ ہم تک نہیں پہنچی، واٹس ایپ یہ فائل آگے نہیں بھیج سکا۔ آپ کا مشاہدہ محفوظ ہے اور اسی ریکارڈنگ کا منتظر ہے۔\n\n'
      + 'براہ کرم اسے دوبارہ ڈاکیومنٹ کے طور پر بھیجیں: 📎 دبائیں، پھر ⁦*Document*⁩، ریکارڈنگ چنیں اور ⁦*Send*⁩ دبائیں۔ '
      + 'یا یہیں 🎙 کا بٹن دبا کر گفتگو ریکارڈ کریں۔',
  },
  inboundMediaObserveLesson: {
    en: 'Your lesson recording did not reach us: WhatsApp could not pass the file on. Your visit is safe and still waiting for it.\n\n'
      + 'Please send it again as a *Document*: tap 📎 → *Document*, pick the recording and tap *Send*.',
    ur: 'آپ کی سبق کی ریکارڈنگ ہم تک نہیں پہنچی، واٹس ایپ یہ فائل آگے نہیں بھیج سکا۔ آپ کا مشاہدہ محفوظ ہے اور اسی ریکارڈنگ کا منتظر ہے۔\n\n'
      + 'براہ کرم اسے دوبارہ ڈاکیومنٹ کے طور پر بھیجیں: 📎 دبائیں، پھر ⁦*Document*⁩، ریکارڈنگ چنیں اور ⁦*Send*⁩ دبائیں۔',
  },

  // ── qfix forward: one tap to the class group (first-touch/quiz-forward.js, app_settings quiz_forward_button) ──
  // A line on messages the teacher already gets (the hand-out caption, the library share line, the six-hour message),
  // never on the class's own message. {link} opens WhatsApp's chat picker with the class message typed in. Urdu:
  // بھیجیں is the polite imperative (no gendered stem); Urdu script throughout, as the cta_url button says کلاس گروپ.
  qfix_forward_line: {
    en: '📲 Send it to your class group in one tap:\n{link}',
    ur: '\u200F📲 ایک ٹیپ میں کلاس گروپ کو بھیجیں:\n{link}',
  },
  // the six-hour message about several quiet quizzes: one line per quiz, under one head
  qfix_forward_many: {
    en: '📲 Send each to your class group in one tap:',
    ur: '\u200F📲 ہر ایک کو ایک ٹیپ میں کلاس گروپ کو بھیجیں:',
  },
  qfix_forward_item: {
    en: '{topic}: {link}',
    ur: '\u200F{topic}: {link}',
  },
  // The teacher home's send sheet: its second way out, the browser's own share sheet (quiz_forward_button).
  qfix_forward_more: {
    en: 'More ways to share',
    ur: 'شیئر کرنے کے اور طریقے',
  },

  // ── qfix report: a "most missed" question whose answer key is under review (video-quiz-report hardestQuestions,
  // app_settings video_quiz_report_key_review) ──
  // Printed instead of "most chose X, the right answer is Y" in the class report's PDF and its text fallback, in the
  // quiz's language. Urdu: ہم (we) is the subject, so no verb addresses the teacher; plain words, no "quiz".
  qfix_report_key_review: {
    en: 'Answer key under review: we are checking which answer is right.',
    ur: 'جواب کی جانچ جاری ہے: ہم دیکھ رہے ہیں کہ اس سوال کا کون سا جواب درست ہے۔',
  },

  // ─── qfix_class_link (append-only): the class evening round's tile on the child's hub ───────────────────
  // copy.v2.json qfix_class_link.round_title; a 5-minute round written from the class's lesson of the day.
  qfix_class_link_round_title: {
    en: "Tonight's quiz",
    ur: 'آج شام کا کوئز',
  },

  // ── "Share with your class" on the teacher's quiz home (bd-pdwwk4.6.20, app_settings web_quiz_class_link_share):
  // each class's standing link with one tap to the class group. The words match the teacher app's class link card
  // (portal classlink/copy.ts); teacher-facing Urdu keeps Western digits in the class label. ──
  qfix_class_link_share_head: {
    en: 'Share with your class',
    ur: 'اپنی کلاس کے ساتھ شیئر کریں',
  },
  qfix_class_link_share_sub: {
    en: 'Children play the class quiz at home from this link. Send it once to your class group.',
    ur: 'بچے اس لنک سے گھر پر کلاس کوئز کھیلتے ہیں۔ اسے ایک بار کلاس گروپ میں بھیجیں۔',
  },
  qfix_class_link_share_send: {
    en: 'Send to class group',
    ur: 'کلاس گروپ میں بھیجیں',
  },
  qfix_class_link_share_sent: {
    en: 'Class link sent',
    ur: 'کلاس لنک بھیجا گیا',
  },
  qfix_class_link_share_again: {
    en: 'Send again',
    ur: 'دوبارہ بھیجیں',
  },
  // {grade} the class's grade number, {section} " A" or empty
  qfix_class_link_share_class: {
    en: 'Class {grade}{section}',
    ur: 'کلاس {grade}{section}',
  },

  // ── qfix report: children who finish after the 12 h report, on the teacher's own pages (bd-5j1zaf, app_settings
  // quiz_teacher_home_reports). The teacher home's "Quiz reports" section (its digits are the home's own: Urdu digits
  // on the Urdu page) and the live report page's quiz tab (Western digits, as the class report's other numbers). No
  // verb addresses the teacher; «بچوں» and «نے کھیلا» are the generic plural, as the home's own th.played.n. ──
  qfix_report_home_head: {
    en: 'Quiz reports',
    ur: 'کوئز رپورٹس',
  },
  // {played} children on the class list who finished, {of} the class list's size
  qfix_report_home_of: {
    en: '{played} of {of} played',
    ur: '{of} میں سے {played} نے کھیلا',
  },
  // no class list known: everyone who finished
  qfix_report_home_n: {
    en: '{played} played',
    ur: '{played} نے کھیلا',
  },
  // the chip on a row: children who finished after the quiz's report was sent ({late} ≥ 1)
  qfix_report_home_late: {
    en: '+{late} after the report',
    ur: 'رپورٹ کے بعد +{late}',
  },
  // the quiz's 12 h report has not gone yet: no chip
  qfix_report_home_pending: {
    en: 'Report not sent yet',
    ur: 'رپورٹ ابھی نہیں بھیجی گئی',
  },
  // the section's foot: the class tab's evening rounds (only while a class has a live round)
  // the line opens the class tab's "Evening rounds" section, so it carries that section's own title
  // (web-quiz-evening-round.js REPORT_WORDS): one noun on both screens
  qfix_report_home_rounds: {
    en: 'Evening rounds',
    ur: 'شام کے راؤنڈ',
  },
  // the live report's quiz tab, under the title ({late} ≥ 1)
  qfix_report_page_line: {
    en: '{n} played · {late} after the report was sent',
    ur: '{n} نے کھیلا · {late} رپورٹ بھیجنے کے بعد',
  },
  // ─── quiz_report_misconceptions (queue #299, bd-vo9fkc): the live report's "what your class got wrong" block ───
  // report-misconceptions.js + templates/teacher-report-confusions.parts.js; only questions whose key a person confirmed
  quiz_report_confusions_title: {
    en: 'What your class got wrong',
    ur: 'آپ کی کلاس نے کہاں غلطی کی',
  },
  quiz_report_confusions_sub: {
    en: 'Questions where most children who got it wrong chose the same answer. We have checked these answers.',
    ur: 'وہ سوال جن میں غلط جواب دینے والے زیادہ تر بچوں نے ایک ہی جواب چنا۔ ان کے جواب ہم نے جانچ لیے ہیں۔',
  },
  quiz_report_confusions_picked: {
    en: '{picked} of {answered} children chose',
    ur: '{answered} میں سے {picked} بچوں نے چنا',
  },
  quiz_report_confusions_right: {
    en: 'Right answer',
    ur: 'درست جواب',
  },
  quiz_report_confusions_likely: {
    en: 'Likely confusion',
    ur: 'ممکنہ الجھن',
  },
  // the tag on each child's score row who finished after the report
  qfix_report_page_tag: {
    en: 'after the report',
    ur: 'رپورٹ کے بعد',
  },
  // The teacher report's "Evening rounds" rows name their day: the week's days Sunday first, '|' between them
  // (web-quiz-evening-round.js dayWords, with the month names of coaching/weekly-report/message.js).
  qfix_class_link_weekdays: {
    en: 'Sun|Mon|Tue|Wed|Thu|Fri|Sat',
    ur: 'اتوار|پیر|منگل|بدھ|جمعرات|جمعہ|ہفتہ',
  },
  // The same week as whole words, Sunday first, '|' between them: the child's hub names the previous school day's
  // round by its day ("Friday's quiz"); Urdu's day names have no short form, so its list is the one above.
  qfix_class_link_weekdays_long: {
    en: 'Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday',
    ur: 'اتوار|پیر|منگل|بدھ|جمعرات|جمعہ|ہفتہ',
  },
  // copy.v2.json qfix_class_link.past_title: the row under the hub's Next tile for the previous school day's round;
  // {day} is a word of qfix_class_link_weekdays_long in the same language.
  qfix_class_link_past_title: {
    en: "{day}'s quiz",
    ur: '{day} کا کوئز',
  },
  // copy.v2.json qfix_class_link.rounds_played_one / rounds_played: the teacher report's "Evening rounds" row, how many
  // children finished the round. Urdu inflects the noun for one child («۱ بچے نے کھیلا», never «۱ بچوں نے کھیلا»), so
  // one child is its own line; {n} is in the language's own digits (digitsFor).
  qfix_class_link_rounds_played_one: {
    en: '{n} child played',
    ur: '{n} بچے نے کھیلا',
  },
  qfix_class_link_rounds_played: {
    en: '{n} children played',
    ur: '{n} بچوں نے کھیلا',
  },
  // ─── qfix offers (append-only): "Make a quiz" on the page the closed-window report opens (/cr block, /cq page) ───
  // quiz/report-page-quiz.js, dashboard/services/report-quiz-page.js; app_settings quiz_offer_closed_window.report_page.
  // The quiz is made IN the page (no message to us), then copied or shared from it. «واٹس ایپ» carries U+00A0 everywhere.
  qfix_offers_cr_quiz_head: {
    en: 'A quiz for your class',
    ur: 'آپ کی کلاس کے لیے کوئز',
  },
  qfix_offers_cr_quiz_body: {
    en: 'We can make a short quiz from this lesson for your students. It takes a few minutes; you can stay on this page.',
    ur: 'اس سبق سے آپ کے طلبہ کے لیے ایک مختصر کوئز بنایا جا سکتا ہے۔ اس میں چند منٹ لگتے ہیں؛ اس دوران آپ اسی صفحے پر رہیں۔',
  },
  qfix_offers_cr_quiz_button: {
    en: 'Make a quiz',
    ur: 'کوئز بنائیں',
  },
  // the quiz-only page (/cq, dashboard/services/report-quiz-page.js) once the quiz is made
  qfix_offers_cq_send: {
    en: 'Send it to your class on WhatsApp',
    ur: 'واٹس ایپ پر اپنی کلاس کو بھیجیں',
  },
  // the quiz-only page when the offer is neither held nor made: the /quiz door, the page's own noun (کوئز)
  qfix_offers_cq_none: {
    en: 'This quiz offer has closed. You can still make a quiz for any lesson: send /quiz to us on WhatsApp.',
    ur: 'کوئز کی یہ پیشکش اب بند ہو گئی ہے۔ کسی بھی سبق کا کوئز اب بھی بنایا جا سکتا ہے: واٹس ایپ پر ہمیں \u2066/quiz\u2069 بھیجیں۔',
  },
  qfix_offers_cq_open_wa: {
    en: 'Open WhatsApp',
    ur: 'واٹس ایپ کھولیں',
  },
  // making → (language) → ready, all on the page; the page updates itself while the quiz is made
  qfix_offers_cq_making: {
    en: 'Making your quiz… This page will update by itself.',
    ur: 'آپ کا کوئز بن رہا ہے… یہ صفحہ خود بخود بدل جائے گا۔',
  },
  qfix_offers_cq_slow: {
    en: 'This is taking longer than usual. You can close this page and open it again later: your quiz will be here.',
    ur: 'اس میں معمول سے زیادہ وقت لگ رہا ہے۔ یہ صفحہ بند کر کے بعد میں دوبارہ کھولا جا سکتا ہے: آپ کا کوئز یہیں ہو گا۔',
  },
  qfix_offers_cq_lang_q: {
    en: 'Which language should the quiz be in?',
    ur: 'کوئز کس زبان میں ہو؟',
  },
  qfix_offers_cq_lang_ur_note: {
    en: 'Urdu: English terms stay in English letters.',
    ur: 'اردو: انگریزی اصطلاحات انگریزی حروف ہی میں رہیں گی۔',
  },
  qfix_offers_cq_lang_en_note: {
    en: 'English: the whole quiz in English.',
    ur: 'انگریزی: پورا کوئز انگریزی میں۔',
  },
  qfix_offers_cq_ready: {
    en: 'Your quiz is ready. Send this message to your class:',
    ur: 'آپ کا کوئز تیار ہے۔ یہ پیغام اپنی کلاس کو بھیجیں:',
  },
  qfix_offers_cq_copy: {
    en: 'Copy message',
    ur: 'پیغام کاپی کریں',
  },
  qfix_offers_cq_copied: {
    en: 'Copied',
    ur: 'کاپی ہو گیا',
  },
  qfix_offers_cq_copy_manual: {
    en: 'Press and hold the message to copy it.',
    ur: 'پیغام کاپی کرنے کے لیے اسے دبا کر رکھیں۔',
  },
  // {n} in the page language's own digits (digitsFor)
  qfix_offers_cq_questions: {
    en: 'See the questions ({n})',
    ur: 'سوالات دیکھیں ({n})',
  },
  qfix_offers_cq_correct: {
    en: 'Correct answer',
    ur: 'درست جواب',
  },
  qfix_offers_cq_pdf: {
    en: 'Download PDF',
    ur: 'پی ڈی ایف ڈاؤن لوڈ کریں',
  },
  qfix_offers_cq_try: {
    en: 'Try it as a student',
    ur: 'بچوں والا کوئز خود آزما کر دیکھیں',
  },
  qfix_offers_cq_failed: {
    en: 'We could not make a quiz from this lesson. You can make one for any lesson on WhatsApp: send /quiz.',
    ur: 'ہم اس سبق سے کوئز نہیں بنا سکے۔ کسی بھی سبق کا کوئز واٹس ایپ پر بنایا جا سکتا ہے: ہمیں \u2066/quiz\u2069 بھیجیں۔',
  },
  qfix_offers_cq_failed_subject: {
    en: 'We do not make quizzes for this subject yet. You can make one for another lesson on WhatsApp: send /quiz.',
    ur: 'اس مضمون کے کوئز ابھی نہیں بنتے۔ کسی اور سبق کا کوئز واٹس ایپ پر بنایا جا سکتا ہے: ہمیں \u2066/quiz\u2069 بھیجیں۔',
  },
  // a model or provider fault on a page-made quiz: the same make once more, at most twice (bd-pdwwk4.2.8)
  // the button below retries at once, so the line says what to tap now (bd-kjpdq1)
  qfix_offers_cq_failed_retry: {
    en: 'We could not make it this time. Tap Try again to make it once more.',
    ur: 'یہ کوئز اس بار نہیں بن سکا۔ اسے ایک بار پھر بنانے کے لیے «دوبارہ کوشش کریں» دبائیں۔',
  },
  // after the first retry also failed: the second and last one
  qfix_offers_cq_failed_retry_last: {
    en: 'That try did not work either. Tap Try again once more, for the last time.',
    ur: 'یہ کوشش بھی کامیاب نہیں ہوئی۔ آخری بار کوشش کے لیے «دوبارہ کوشش کریں» دبائیں۔',
  },
  qfix_offers_cq_retry: {
    en: 'Try again',
    ur: 'دوبارہ کوشش کریں',
  },
  // after the second retry also failed: what happened, and the /quiz door for another lesson (bd-kjpdq1)
  qfix_offers_cq_failed_capped: {
    en: 'We tried a few times and could not make a quiz from this lesson. You can make one for another lesson on WhatsApp: send /quiz.',
    ur: 'ہم نے کئی بار کوشش کی، مگر اس سبق سے کوئز نہیں بن سکا۔ کسی اور سبق کا کوئز واٹس ایپ پر بنایا جا سکتا ہے: ہمیں \u2066/quiz\u2069 بھیجیں۔',
  },
  // a made quiz whose children's code no longer opens: no Copy, Send or Try
  qfix_offers_cq_closed: {
    en: 'This quiz is now closed to children. Its questions are below.',
    ur: 'یہ کوئز اب بچوں کے لیے بند ہے۔ اس کے سوالات نیچے ہیں۔',
  },
  qfix_offers_cq_closed_new: {
    en: 'To make a new quiz, send /quiz to us.',
    ur: 'نیا کوئز بنانے کے لیے ہمیں \u2066/quiz\u2069 بھیجیں۔',
  },
  // The teacher edits the quiz in the page (the bot's quiz edit routes, /api/internal/wqedit). One line per outcome.
  qfix_offers_cq_edit: {
    en: 'Edit',
    ur: 'ترمیم کریں',
  },
  qfix_offers_cq_edit_text: {
    en: 'Question',
    ur: 'سوال',
  },
  qfix_offers_cq_edit_answers: {
    en: 'Answers (mark the right one)',
    ur: 'جوابات (درست جواب پر نشان لگائیں)',
  },
  qfix_offers_cq_save: {
    en: 'Save',
    ur: 'محفوظ کریں',
  },
  qfix_offers_cq_remove: {
    en: 'Remove this question',
    ur: 'یہ سوال ہٹا دیں',
  },
  qfix_offers_cq_saved: {
    en: 'Saved. Children who open the quiz now get this version.',
    ur: 'محفوظ ہو گیا۔ اب کوئز کھولنے والے بچوں کو یہی صورت ملے گی۔',
  },
  qfix_offers_cq_edit_none: {
    en: 'Nothing was changed.',
    ur: 'کوئی تبدیلی نہیں ہوئی۔',
  },
  qfix_offers_cq_locked: {
    en: 'Children have started this quiz, so its words stay as they are. You can still fix a right answer: it counts for answers from now on, and earlier answers keep their marks.',
    ur: 'بچوں نے کوئز شروع کر دیا ہے، اس لیے اس کے الفاظ ویسے ہی رہیں گے۔ درست جواب اب بھی ٹھیک کیا جا سکتا ہے: یہ آگے کے جوابات پر لاگو ہو گا، اور پہلے کے جوابات کے نمبر وہی رہیں گے۔',
  },
  // {n}: the fewest questions a quiz keeps, in the page language's digits
  qfix_offers_cq_floor: {
    en: 'A quiz keeps at least {n} questions, so this one cannot be removed.',
    ur: 'کوئز میں کم از کم {n} سوال رہتے ہیں، اس لیے یہ سوال نہیں ہٹایا جا سکتا۔',
  },
  qfix_offers_cq_stale: {
    en: 'This quiz changed a moment ago. Here is the latest version: please make your change again.',
    ur: 'یہ کوئز ابھی ابھی بدلا ہے۔ یہ تازہ صورت ہے: براہِ کرم اپنی تبدیلی دوبارہ کریں۔',
  },
  qfix_offers_cq_too_long: {
    en: 'That is too long for the quiz page. Please make it shorter.',
    ur: 'یہ کوئز کے صفحے کے لیے بہت لمبا ہے۔ براہِ کرم اسے مختصر کریں۔',
  },
  qfix_offers_cq_empty: {
    en: 'A question and its answers cannot be empty.',
    ur: 'سوال اور اس کے جوابات خالی نہیں ہو سکتے۔',
  },
  qfix_offers_cq_not_text: {
    en: 'An answer that is a picture cannot be changed here.',
    ur: 'تصویر والا جواب یہاں نہیں بدلا جا سکتا۔',
  },
  qfix_offers_cq_not_editable: {
    en: 'This kind of question cannot be changed here.',
    ur: 'اس قسم کا سوال یہاں نہیں بدلا جا سکتا۔',
  },
  qfix_offers_cq_edit_failed: {
    en: 'That change could not be saved. Please try again.',
    ur: 'یہ تبدیلی محفوظ نہیں ہو سکی۔ براہِ کرم دوبارہ کوشش کریں۔',
  },
  qfix_offers_cq_pdf_pending: {
    en: 'The PDF is being made again with your changes. Tap Download PDF again in a minute.',
    ur: 'پی ڈی ایف آپ کی تبدیلیوں کے ساتھ دوبارہ بن رہی ہے۔ ایک منٹ بعد پی ڈی ایف دوبارہ ڈاؤن لوڈ کریں۔',
  },
};

/**
 * Class-manager Flow copy.
 *
 * Every teacher-facing string in that Flow is supplied by the endpoint as screen
 * DATA (`${data.heading}` and friends) rather than hardcoded into the Flow JSON.
 * The existing Flows in this repo hardcode English, which is fine for a
 * single-language deployment and wrong for this one — a Flow asset is per-WABA and
 * cannot be re-rendered per teacher, so the only way an Urdu-preferring teacher
 * sees Urdu is if the endpoint sends it.
 *
 * Caps that apply here: a Flow Footer label is 35 code points, a screen heading is
 * generous, and a TextBody is 1024. The tightest of these is the footer, so all
 * button-ish keys below stay well inside it.
 */
const CLASS_FLOW_STRINGS = {
  classesHeading: {
    en: 'Your classes',
    ur: 'آپ کی جماعتیں',
  },
  classesEmpty: {
    en: 'You have not added a class yet.',
    ur: 'آپ نے ابھی کوئی جماعت شامل نہیں کی۔',
  },
  classesAdd: {
    en: 'Add a class',
    ur: 'نئی جماعت شامل کریں',
  },
  classAddHeading: {
    en: 'Which class is this?',
    ur: 'یہ کون سی جماعت ہے؟',
  },
  classGradeLabel: {
    en: 'Class',
    ur: 'جماعت',
  },
  classSectionLabel: {
    en: 'Section',
    ur: 'سیکشن',
  },
  classSectionHelper: {
    en: 'Only if your school splits this class',
    ur: 'صرف اگر آپ کے اسکول میں سیکشن ہیں',
  },
  classNext: {
    en: 'Next',
    ur: 'آگے',
  },
  classShiftLabel: {
    en: 'Shift',
    ur: 'شفٹ',
  },
  // Sections are a closed set (A–O, seeded in the sections table). The helper text is where a teacher learns
  // what to do when hers is not listed, so it names the route rather than leaving
  // her to guess.
  classSectionHelperClosed: {
    en: 'Not listed? Ask NIETE support to add it.',
    ur: 'آپ کا سیکشن موجود نہیں؟ نیٹ سپورٹ سے شامل کروائیں۔',
  },
  // Said on the SAVED screen when the class was saved but a claim was declined.
  // Both are additive: the class IS saved, so the copy must not read as a failure.
  classSavedRoleTaken: {
    en: 'Saved. Someone else is already the class teacher for this class.',
    ur: 'محفوظ ہو گیا۔ اس جماعت کے کلاس ٹیچر پہلے سے کوئی اور ہیں۔',
  },
  classSavedSubjectsTaken: {
    en: 'Saved. Another teacher already teaches {subjects} to this class.',
    ur: 'محفوظ ہو گیا۔ {subjects} اس جماعت کو پہلے سے کوئی اور پڑھاتے ہیں۔',
  },
  classSubjectsHeading: {
    en: 'What do you teach in {class}?',
    ur: '{class} میں آپ کے مضامین کون سے ہیں؟',
  },
  classSubjectsLabel: {
    en: 'Subjects',
    ur: 'مضامین',
  },
  classTeacherOptIn: {
    en: 'I am the class teacher',
    ur: 'میں اس جماعت کا انچارج ہوں',
  },
  classSave: {
    en: 'Save',
    ur: 'محفوظ کریں',
  },
  classSavedHeading: {
    en: 'Class saved',
    ur: 'جماعت محفوظ ہو گئی',
  },
  classSavedDetail: {
    en: '{class}, {session}.',
    ur: '{class}، {session}۔',
  },
  classDone: {
    en: 'Done',
    ur: 'مکمل',
  },
  // The chat message that carries the Flow. Caps here are the tight ones:
  // header 60, body 1024, and the button 20 — the button is 3–4 Urdu words.
  // The class chooser on the entry screen, and the roster screens behind it.
  classChooseLabel: {
    en: 'Which class?',
    ur: 'کون سی جماعت؟',
  },
  classAddNewOption: {
    en: 'Add a new class',
    ur: 'نئی جماعت شامل کریں',
  },
  classEditHint: {
    en: 'Tick anyone leaving, and paste any new names below. '
      + 'Every teacher on this class stops seeing a removed student; their attendance record is kept.',
    ur: 'جو طلبہ جماعت چھوڑ رہے ہیں انہیں منتخب کریں، اور نئے نام نیچے لکھیں۔ '
      + 'نکالے گئے طالب علم اس جماعت کے تمام اساتذہ کو نظر آنا بند ہو جائیں گے؛ حاضری کا ریکارڈ محفوظ رہے گا۔',
  },
  /**
   * The removal checkboxes ran out of room. Reachable only past {shown} children —
   * 100 since bd-a6mhn, when the one 20-option CheckboxGroup became five of them.
   * No class in ICT production is anywhere near it (the biggest is 88 on
   * 2026-09-29), but nothing bounds a class, so the sentence still has to exist —
   * and it has to say what to DO, because the old wording ("Showing the first 20")
   * described a dead end: the slice is always the first N BY ROLL, so the 21st child
   * only ever appeared after twenty real children had been deleted.
   */
  classEditHintCapped: {
    en: 'This class has more than {shown} children, so the first {shown} are listed to remove. '
      + 'Remove the ones you need, save, then open the class again for the rest. '
      + 'Every teacher on this class stops seeing a removed student; their attendance record is kept.',
    ur: 'اس جماعت میں {shown} سے زیادہ بچے ہیں، اس لیے نکالنے کے لیے پہلے {shown} دکھائے جا رہے ہیں۔ '
      + 'جنہیں نکالنا ہے انہیں منتخب کر کے محفوظ کریں، پھر باقی کے لیے جماعت دوبارہ کھولیں۔ '
      + 'نکالے گئے طالب علم اس جماعت کے تمام اساتذہ کو نظر آنا بند ہو جائیں گے؛ حاضری کا ریکارڈ محفوظ رہے گا۔',
  },
  /**
   * The roster TEXT ran out of room. A DIFFERENT truncation from
   * `classEditHintCapped`, which is about the removal checkboxes — the two have
   * to be tellable apart, or a coach cannot know which children are missing.
   * A bare "… +4" was the field report from a coach on 2026-09-08: a number
   * with no sentence around it reads as breakage.
   * Urdu is gender-neutral: the verb agrees with بچے, never with the reader.
   */
  classRosterOverflow: {
    en: '… {hidden} more children are on this roll but are not shown here: '
      + 'the list is too long for one screen.',
    ur: '… {hidden} مزید بچے اس فہرست میں شامل ہیں لیکن یہاں نہیں دکھائے جا سکتے: '
      + 'فہرست ایک اسکرین کے لیے بہت لمبی ہے۔',
  },
  classRemoveField: {
    en: 'Remove from this class',
    ur: 'اس جماعت سے نکالیں',
  },
  /**
   * The label on ONE of the removal checkbox groups, when a class needs more than
   * one. Meta caps a single CheckboxGroup at 20 options, so a 36-child class is
   * shown as consecutive groups and each has to say which slice it is — otherwise
   * the teacher reads the first group as the whole class, which is precisely the
   * bug this replaced (bd-a6mhn).
   *
   * {from} and {to} are ROLL NUMBERS, not positions, so the label agrees with the
   * numbering on the checkbox and in the roster text above it.
   *
   * A CheckboxGroup label is capped at 30 CODE POINTS. Worst case in this
   * deployment is "(81–100)": en 26, ur 27. Both are measured by a test.
   */
  classRemoveFieldRange: {
    en: 'Remove from class ({from}–{to})',
    ur: 'اس جماعت سے نکالیں ({from}–{to})',
  },
  classAddField: {
    en: 'Add students',
    ur: 'طلبہ شامل کریں',
  },
  classSaveChanges: {
    en: 'Save changes',
    ur: 'تبدیلیاں محفوظ کریں',
  },
  classNoChanges: {
    en: 'Nothing changed for {class}.',
    ur: '{class} میں کوئی تبدیلی نہیں ہوئی۔',
  },
  classRosterAction: {
    en: 'What would you like to do?',
    ur: 'آگے کیا کرنا ہے؟',
  },
  classRosterAddOption: {
    en: 'Add students',
    ur: 'طلبہ شامل کریں',
  },
  classRosterRemoveOption: {
    en: 'Remove students',
    ur: 'طلبہ کو نکالیں',
  },
  classRosterEmpty: {
    en: 'No students yet.',
    ur: 'ابھی کوئی طالب علم نہیں۔',
  },
  classAddStudentsHeading: {
    en: 'Add students to {class}',
    ur: '{class} میں طلبہ شامل کریں',
  },
  // bd-r2uzg1.18.11 — the grey line under the /class Flow's Add students box. A Flow
  // TextArea has no placeholder, so this helper-text is where the worked example goes
  // (served as `add_hint`; no Flow republish). Cap 80 code points, kept under 75.
  // The example comes LAST, after a colon, with no full stop after it, so what she
  // copies is exactly a line the parser reads as child + father; Urdu names in Urdu
  // script with ولد, as a register writes them. tests/classes/add-students-example
  // feeds each example through the real parser.
  classAddStudentsHint: {
    en: 'One name per line. With the father\'s name, write: Ali Raza s/o Imran Raza',
    ur: 'ہر سطر پر ایک نام۔ والد کے نام کے ساتھ یوں لکھیں: علی رضا ولد عمران رضا',
  },
  classStudentsField: {
    en: 'Student names',
    ur: 'طلبہ کے نام',
  },
  classAddToClass: {
    en: 'Add to class',
    ur: 'جماعت میں شامل کریں',
  },
  classRemoveHeading: {
    en: 'Who has left {class}?',
    ur: '{class} سے کون جا چکے ہیں؟',
  },
  // Said before the removal, not after: the roster is shared, so this affects
  // colleagues, and the attendance record is kept either way.
  classRemoveHint: {
    en: 'Every teacher on this class stops seeing them. Their attendance record is kept.',
    ur: 'اس جماعت کے تمام اساتذہ کو یہ نظر آنا بند ہو جائیں گے۔ ان کی حاضری کا ریکارڈ محفوظ رہے گا۔',
  },
  classRemoveButton: {
    en: 'Remove',
    ur: 'نکالیں',
  },
  classStudentsAdded: {
    en: '{added} added to {class}.',
    ur: '{class} میں {added} شامل ہو گئے۔',
  },
  classStudentsDuplicates: {
    en: '{duplicates} were already on the roster.',
    ur: '{duplicates} پہلے سے فہرست میں تھے۔',
  },
  classStudentsDropped: {
    en: '{dropped} over the limit were not added.',
    ur: 'حد سے زیادہ {dropped} شامل نہیں ہوئے۔',
  },
  // A paste that did not (fully) land. Never "nothing changed": the screen names what is missing.
  classStudentsNotAddedHeading: {
    en: 'Not everything was saved',
    ur: 'سب کچھ محفوظ نہیں ہوا',
  },
  classStudentsNotAdded: {
    en: '{notAdded} could not be added to {class}. Please paste them again.',
    ur: '{notAdded} کو {class} میں شامل نہیں کیا جا سکا۔ براہِ کرم انہیں دوبارہ پیسٹ کریں۔',
  },
  classStudentsAddFailed: {
    en: 'Your list could not be added to {class}. Please paste it again.',
    ur: 'آپ کی فہرست {class} میں شامل نہیں ہو سکی۔ براہِ کرم اسے دوبارہ پیسٹ کریں۔',
  },
  classStudentsRemoved: {
    en: '{removed} removed from {class}.',
    ur: '{class} سے {removed} کو نکال دیا گیا۔',
  },
  classFlowHeader: {
    en: 'Your classes',
    ur: 'آپ کی جماعتیں',
  },
  classFlowBody: {
    en: 'See the classes you teach, or add a new one.',
    ur: 'اپنی جماعتیں دیکھیں، یا نئی شامل کریں۔',
  },
  classFlowButton: {
    en: 'Open classes',
    ur: 'جماعتیں کھولیں',
  },
  // Sent in CHAT, never as a Flow screen. A teacher with no school on file cannot
  // have a class created (classes.school_id is NOT NULL), and opening a Flow that
  // cannot succeed is the dead-end pattern that has bitten this deployment before.
  classNoSchool: {
    en: 'I do not know which school you are at yet, so I cannot add a class. Ask your coach to link your school, then try again.',
    ur: 'مجھے ابھی معلوم نہیں کہ آپ کس اسکول میں ہیں، اس لیے میں جماعت شامل نہیں کر سکتا۔ اپنے کوچ سے اسکول منسلک کروائیں، پھر دوبارہ کوشش کریں۔',
  },
};

// Folded into the one catalog so resolveUx() is still the single lookup — the
// block above is kept separate only so this Flow's copy reads as a unit.
Object.assign(UX_STRINGS, CLASS_FLOW_STRINGS);

/**
 * Transcript quiz, round 2 — the lesson label the offer and the hand-off are
 * built from. Kept as one block at the end of the catalog so the three
 * round-2 workstreams can each append without colliding.
 *
 * These four are FRAGMENTS, not messages: lessonLabel() composes one of them
 * and the result is substituted into {lesson}. The topic arrives already
 * wrapped in a first-strong isolate, so an Urdu topic inside an English
 * sentence (or the reverse) cannot drag the punctuation around it.
 */
const TRANSCRIPT_QUIZ_R2_STRINGS = {
  // The quiz language is the teacher's to choose. The two button titles come from the
  // language registry (اردو / English), not from here — a language names itself
  // the same way in both catalogs, and the registry is what the /language and
  // /settings pickers already render.
  //
  // {examples} is one or two English terms FROM THE LESSON — the digest's own
  // key terms, else a pair that fits the subject — each a first-strong isolate,
  // joined by the language's list comma (transcript-quiz-language
  // languageAskBody). A science lesson was being told "(fraction, numerator)".
  // When nothing fits, the Plain form names no example at all.
  tqAskLanguage: {
    en: 'Which language should the quiz be in?\n\nUrdu — English terms stay in English letters ({examples}).\nEnglish — the whole quiz in English.\n\nTap one.',
    ur: '\u200Fquiz کس زبان میں ہو؟\n\nاردو — English اصطلاحات انگریزی حروف میں ({examples})۔\n\u200FEnglish — پورا quiz انگریزی میں۔\n\nایک کو tap کریں۔',
  },
  tqAskLanguagePlain: {
    en: 'Which language should the quiz be in?\n\nUrdu — English terms stay in English letters.\nEnglish — the whole quiz in English.\n\nTap one.',
    ur: '\u200Fquiz کس زبان میں ہو؟\n\nاردو — English اصطلاحات انگریزی حروف میں۔\n\u200FEnglish — پورا quiz انگریزی میں۔\n\nایک کو tap کریں۔',
  },
  tqLessonOnSubject: { en: '{subject} lesson on {topic}', ur: '\u200F{subject} کا سبق — {topic}' },
  tqLessonNoTopic:   { en: '{subject} lesson',            ur: '\u200F{subject} کا سبق' },
  tqLessonOnTopic:   { en: 'lesson on {topic}',           ur: 'سبق — {topic}' },
  tqLessonPlain:     { en: 'lesson',                      ur: 'سبق' },
};

Object.assign(UX_STRINGS, TRANSCRIPT_QUIZ_R2_STRINGS);

/**
 * the student tutor persona (a child who reaches the bot outside
 * a quiz session, e.g. via a forwarded share link). Two strings, both with a
 * real call site in `_getStudentTutorPrompt` (openai.service.js): the redirect
 * line is copy the child can actually read, so it lives in the catalog like
 * any other teacher/child-facing string rather than being typed inline.
 */
const STUDENT_TUTOR_STRINGS = {
  // The model-failure apology, child-shaped. Not a button/header, so no
  // code-point cap applies, but kept short on purpose.
  studentChatError: {
    en: 'Oops, something went wrong on my end. Please try asking again!',
    ur: 'معذرت، کچھ گڑبڑ ہو گئی۔ براہِ کرم دوبارہ پوچھیں!',
  },
  // The exact sentence the student prompt tells the model to use when a
  // message drifts off schoolwork — deliberately "a grown-up", not an
  // enumerated list, so it never has to name a teacher.
  // ─── the child's own routes (student-ingress.js, bd-2yyry.1/.3) ─────────
  // Read by CHILDREN in the quiz language. Imperatives only — never a verb
  // that agrees with the addressee.
  studentVoiceNotSupported: {
    en: 'I can only read typed messages here — please type your question.',
    ur: 'یہاں میں صرف لکھے ہوئے پیغام پڑھ سکتا ہوں — براہِ کرم اپنا سوال لکھ کر بھیجیں۔',
  },
  studentMediaNotSupported: {
    en: 'I can’t open pictures or files here — please type your question instead.',
    ur: 'یہاں تصویر یا فائل نہیں کھل سکتی — براہِ کرم اپنا سوال لکھ کر بھیجیں۔',
  },
  studentTeacherOnly: {
    en: 'That one isn’t for students. You can send /video for videos, /quiz for your quizzes, or just ask me a school question.',
    ur: 'یہ طلبہ کے لیے نہیں ہے۔ ویڈیوز کے لیے ⁦/video⁩، اپنے کوئز کے لیے ⁦/quiz⁩ بھیجیں، یا اسکول کا کوئی سوال پوچھیں۔',
  },
  studentQuizHint: {
    en: 'Your quizzes come from the link your class shares. Ask a school question here, or send /video for videos.',
    ur: 'آپ کے کوئز کلاس کے لنک سے آتے ہیں۔ یہاں اسکول کا کوئی سوال پوچھیں، یا ویڈیوز کے لیے ⁦/video⁩ بھیجیں۔',
  },
  studentMenuBody: {
    en: 'What would you like to do?',
    ur: 'کیا کرنا ہے؟',
  },
  studentMenuVideos: { en: '🎬 Videos', ur: '🎬 ویڈیوز' },
  studentMenuQuizzes: { en: '📝 Quizzes', ur: '📝 کوئز' },
  studentVideosUnavailable: {
    en: 'Videos aren’t available right now — try /video again in a bit.',
    ur: 'ابھی ویڈیوز دستیاب نہیں — تھوڑی دیر بعد ⁦/video⁩ دوبارہ بھیجیں۔',
  },
  // ─── the child's /quiz (student-quiz.service.js + its Flow, bd-2yyry.13) ──
  // Read by CHILDREN in the quiz language. Imperatives; no verb agrees with
  // the addressee. Buttons ≤ 20 code points, Flow header ≤ 60.
  sqFlowHeader: { en: '📝 Your quizzes', ur: '📝 آپ کے quiz' },
  sqFlowBody: {
    en: 'Pick a quiz to try it again or see your class card.',
    ur: 'کوئی کوئز چنیں — دوبارہ کریں یا اپنا کلاس کارڈ دیکھیں۔',
  },
  sqFlowButton: { en: 'Open', ur: 'کھولیں' },
  sqScreenQuizzes: { en: 'Your quizzes', ur: 'آپ کے quiz' },
  sqUntitled: { en: 'Quiz', ur: 'Quiz' },
  sqRowScores: { en: '{latest} · best {best}', ur: '\u200F{latest} · بہترین {best}' },
  sqYourLatest: { en: 'Your latest: {score}', ur: 'آپ کا تازہ ترین: {score}' },
  sqYourBest: { en: 'Your best: {score}', ur: 'آپ کا بہترین: {score}' },
  sqClassAverage: { en: 'Class average: {n}%', ur: 'کلاس کا اوسط: {n}%' },
  sqActionsLabel: { en: 'What would you like to do?', ur: 'کیا کرنا ہے؟' },
  sqActionRetry: { en: 'Try again', ur: 'دوبارہ کریں' },
  sqActionRetryDesc: { en: 'Take this quiz once more', ur: 'یہ quiz ایک بار پھر کریں' },
  sqActionCard: { en: 'See my class card', ur: 'میرا کلاس کارڈ' },
  sqActionCardDesc: { en: 'Where you stand in the class', ur: 'کلاس میں آپ کہاں ہیں' },
  sqCta: { en: 'Continue', ur: 'آگے بڑھیں' },
  sqClose: { en: 'Close', ur: 'بند کریں' },
  sqDoneEmptyHeading: { en: 'No quizzes yet', ur: 'ابھی کوئی quiz نہیں' },
  sqDoneEmptyBody: {
    en: 'Your quizzes come from the link your class shares. When you have taken one, it will be here.',
    ur: 'آپ کے quiz کلاس کے link سے آتے ہیں۔ ایک بار کرنے کے بعد وہ یہاں ملے گا۔',
  },
  sqDoneErrHeading: { en: 'Something went wrong', ur: 'کچھ گڑبڑ ہو گئی' },
  sqDoneErrBody: { en: 'Please send ⁦/quiz⁩ again in a moment.', ur: 'تھوڑی دیر بعد ⁦/quiz⁩ دوبارہ بھیجیں۔' },
  sqErrGeneric: { en: 'Something went wrong — try again.', ur: 'کچھ گڑبڑ ہو گئی — دوبارہ کوشش کریں۔' },
  sqErrGone: { en: 'That quiz is no longer available.', ur: 'یہ quiz اب دستیاب نہیں۔' },
  sqErrNothingToDo: { en: 'Nothing to do for that quiz yet.', ur: 'اس quiz کے لیے ابھی کچھ نہیں۔' },
  sqNoQuizzes: {
    en: 'No quizzes yet — they come from the link your class shares. Send ⁦/video⁩ for videos meanwhile.',
    ur: 'ابھی کوئی quiz نہیں — وہ کلاس کے link سے آتے ہیں۔ فی الحال ویڈیوز کے لیے ⁦/video⁩ بھیجیں۔',
  },
  sqFallbackBody: {
    en: 'Your last quiz: *{topic}* — {score}.\nTry it again, or see your class card?',
    ur: '\u200Fآپ کا آخری کوئز: *{topic}* — {score}۔\nدوبارہ کریں، یا اپنا کلاس کارڈ دیکھیں؟',
  },
  sqCodeExpired: {
    en: 'That quiz link has closed — ask your class for a new one.',
    ur: 'اس quiz کا link بند ہو چکا ہے — کلاس سے نیا link لیں۔',
  },
  sqInFlight: { en: 'Finish the quiz you are on first.', ur: 'پہلے جاری quiz مکمل کریں۔' },
  sqRetryStarting: { en: 'Here it comes again — good luck!', ur: 'لیجیے، دوبارہ شروع — best of luck!' },
  sqNoCardYet: {
    en: 'No class card for that quiz yet — finish it first, and the card comes with the class results.',
    ur: 'اس کوئز کا کلاس کارڈ ابھی نہیں — پہلے اسے مکمل کریں، کارڈ کلاس کے نتائج کے ساتھ آئے گا۔',
  },
  // ─── the kid hub (web-quiz-hub.js; app_settings web_quiz_hub): ONE cta_url message ──
  // Read by CHILDREN. Imperatives only; the button ≤ 20 code points.
  sqHubBody: {
    en: 'Your quizzes, videos and challenges are here.',
    ur: 'آپ کے کوئز، ویڈیوز اور چیلنج یہاں ہیں۔',
  },
  sqHubBtn: { en: 'Open', ur: 'کھولیں' },
  // The child's /quiz as their home page (app_settings web_quiz_child_quiz_home): what is on it, and one Home
  // button (≤ 20 code points). The plain label is the one retry if Meta refuses the emoji in a cta_url button.
  sqHomeBody: {
    en: 'Your home page: your last quiz is at the top, then videos and the challenge.',
    ur: 'آپ کا ہوم پیج: سب سے اوپر آپ کا پچھلا کوئز، پھر ویڈیوز اور چیلنج۔',
  },
  sqHomeBtn: { en: '🏠 Home', ur: '🏠 ہوم' },
  sqHomeBtnPlain: { en: 'Home', ur: 'ہوم' },
  // ── family phone binding (bot.bind.*; switch web_quiz_phone_bind) ──
  // The binder's ONE reply per JUGNU- code or STOP. jugnuBindOpenBtn is a cta_url button (≤ 20 code points).
  jugnuBindSaved: {
    en: "✓ {name}'s place is saved on this phone. Next time, send /quiz and tap {name}'s name.\nTo remove it, send STOP.",
    ur: "✓ \u2068{name}\u2069 کی جگہ اس فون پر محفوظ ہو گئی۔ اگلی بار \u2066/quiz\u2069 بھیجیں اور \u2068{name}\u2069 کا نام دبائیں۔\nہٹانے کے لیے \u2066STOP\u2069 بھیجیں۔",
  },
  jugnuBindOpenBtn: {
    en: "Open my page",
    ur: "میرا صفحہ کھولیں",
  },
  jugnuBindTeacherRefused: {
    en: "This number is a teacher's number on Jugnu, so a child's place cannot be saved on it. Please save it from the family's phone.",
    ur: "یہ نمبر جگنو پر ایک ٹیچر کا ہے، اس لیے اس پر کسی بچے کی جگہ محفوظ نہیں ہو سکتی۔ براہ کرم گھر کے فون سے محفوظ کریں۔",
  },
  jugnuBindFullRefused: {
    en: "This phone already keeps four children's places, the most Jugnu allows. Send /quiz and tap a name to play.",
    ur: "اس فون پر پہلے ہی چار بچوں کی جگہ محفوظ ہے، جو جگنو میں سب سے زیادہ ہے۔ کھیلنے کے لیے \u2066/quiz\u2069 بھیجیں اور نام دبائیں۔",
  },
  // web_quiz_bind_way_back: the outcomes that had no reply. Each is sent with the jugnuBindOpenBtn button back to the
  // child's page when the code was minted for a known child in the last day (jugnuBindCodeUnknown: never a button).
  jugnuBindPhonesRefused: {
    en: "This child's place is already saved on three phones, the most Jugnu allows.",
    ur: "اس بچے کی جگہ پہلے ہی تین فونوں پر محفوظ ہے، جو جگنو میں سب سے زیادہ ہے۔",
  },
  jugnuBindCodeOld: {
    en: "That code has already been used or is more than an hour old, so nothing was saved. Open the page and tap “Keep my place” again for a new one.",
    ur: "یہ کوڈ پہلے استعمال ہو چکا ہے یا ایک گھنٹے سے پرانا ہے، اس لیے کچھ محفوظ نہیں ہوا۔ نیا کوڈ لینے کے لیے صفحہ کھولیں اور دوبارہ «میری جگہ محفوظ کریں» دبائیں۔",
  },
  jugnuBindCodeUnknown: {
    en: "Jugnu could not find that code, so nothing was saved. Open Jugnu's link again and tap “Keep my place”.",
    ur: "جگنو کو یہ کوڈ نہیں ملا، اس لیے کچھ محفوظ نہیں ہوا۔ جگنو کا لنک دوبارہ کھولیں اور «میری جگہ محفوظ کریں» دبائیں۔",
  },
  jugnuBindStopped: {
    en: "Done. Jugnu has removed this phone number from the children's names it was saved with. Send /quiz any time to start again.",
    ur: "ہو گیا۔ جگنو نے یہ فون نمبر بچوں کے ناموں سے ہٹا دیا ہے۔ دوبارہ شروع کرنے کے لیے کسی بھی وقت \u2066/quiz\u2069 بھیجیں۔",
  },
  jugnuBindStopNothing: {
    en: "Nothing was saved for this phone.",
    ur: "اس فون کے لیے کچھ محفوظ نہیں تھا۔",
  },
  // bot.guest.home / bot.guest.home_btn (copy.v2.json v2.1): the ONE reply to an unknown phone's /quiz (web_quiz_guest_home)
  guestHome: {
    en: "Play Jugnu's Challenge: short reading and number games.",
    ur: "جگنو کا چیلنج کھیلیں: پڑھنے اور گنتی کے چھوٹے کھیل۔",
  },
  guestHomeBtn: {
    en: "Play",
    ur: "کھیلیں",
  },
  // ── end family phone binding ──
  // ── the class round's teacher invitation (bot.round.invite; switch web_quiz_class_round) ──
  // The body of the WhatsApp template jugnu_round_invite_{en,ur}: read RAW (a template body, not chat text). Not sent
  // until the template is approved; "drawn", never picked.
  roundInvite: {
    en: "Jugnu class round: nothing about your class is ever reported by name.\nYour class came up in the draw for this term's round. On your phone, each child present plays two short tap games in their turn, about a minute a turn, with no microphone. You can pause and continue another day.\nIf this term does not suit you, tap \"Not this term\" on the card. That is completely fine.\nTap Open to see how it works.",
    ur: "جگنو کلاس راؤنڈ: آپ کی کلاس کی کوئی بات کبھی نام کے ساتھ رپورٹ نہیں کی جاتی۔\nاس ٹرم کے راؤنڈ کی قرعہ اندازی میں آپ کی کلاس کا نام آیا ہے۔ کلاس میں موجود ہر بچے کی باری پر آپ کے فون پر ٹیپ والے دو چھوٹے کھیل ہوتے ہیں، ہر باری تقریباً ایک منٹ کی، مائیک کے بغیر۔ چاہیں تو روک کر کسی اور دن جاری رکھیں۔\nاگر یہ ٹرم آپ کے لیے مناسب نہ ہو تو کارڈ پر «اس ٹرم نہیں» دبا دیں۔ یہ بالکل ٹھیک ہے۔\nیہ کیسے ہوتا ہے، دیکھنے کے لیے «کھولیں» دبائیں۔",
  },
  // ── end class round invitation ──
  studentOffTopicHint: {
    en: "Let's stay with your schoolwork — for anything else, ask a grown-up.",
    ur: 'آئیں اسکول کے کام پر توجہ رکھیں — کسی اور بات کے لیے کسی بڑے سے پوچھیں۔',
  },
};

Object.assign(UX_STRINGS, STUDENT_TUTOR_STRINGS);

/**
 * Grade and subject display labels, keyed by the canonical codes in the
 * `grade_levels` and `subjects` reference tables.
 *
 * WHY THESE LIVE HERE AND NOT IN THE DATABASE. The tables hold identity and
 * structure — code, ordinal, band, aliases — and no copy. Two reasons, both
 * learned the hard way:
 *
 *   1. Field caps are an outage class, and the cap audit measures SOURCE. A label
 *      stored in a database column is invisible to it, so nothing would have
 *      caught an over-cap grade name before Meta rejected the message.
 *   2. Choosing `name_ur` over `name_en` at render time is a second clamp
 *      implementation, which is the exact structural defect the catalog exists to
 *      remove.
 *
 * Same pattern as languageLabelFor below: derived copy stays next to the one
 * clamp. A conformance test asserts these key sets equal the seeded codes, so a
 * subject added to the seed and not here fails the build rather than rendering a
 * blank picker row.
 *
 * Urdu grade names use the standard جماعت + ordinal form (اول، دوم، سوم …) rather
 * than transliterated digits, which is how the grades are named in Pakistani
 * classrooms. Every label is inside the 20-code-point button cap, the tightest
 * teacher-facing field, so these are safe in buttons, list rows and dropdowns
 * alike.
 */
const GRADE_LABELS = {
  early_years: { en: 'Early Years (KG)', ur: 'ابتدائی سال' },
  grade_1:     { en: 'Grade 1',  ur: 'جماعت اول' },
  grade_2:     { en: 'Grade 2',  ur: 'جماعت دوم' },
  grade_3:     { en: 'Grade 3',  ur: 'جماعت سوم' },
  grade_4:     { en: 'Grade 4',  ur: 'جماعت چہارم' },
  grade_5:     { en: 'Grade 5',  ur: 'جماعت پنجم' },
  grade_6:     { en: 'Grade 6',  ur: 'جماعت ششم' },
  grade_7:     { en: 'Grade 7',  ur: 'جماعت ہفتم' },
  grade_8:     { en: 'Grade 8',  ur: 'جماعت ہشتم' },
  grade_9:     { en: 'Grade 9',  ur: 'جماعت نہم' },
  grade_10:    { en: 'Grade 10', ur: 'جماعت دہم' },
  grade_11:    { en: 'Grade 11', ur: 'جماعت یازدہم' },
  grade_12:    { en: 'Grade 12', ur: 'جماعت دوازدہم' },
};

const SHIFT_LABELS = {
  morning: { en: 'Morning', ur: 'صبح' },
  evening: { en: 'Evening', ur: 'شام' },
};

/**
 * Sections render as their own code — "A" is "A" in both languages, so a label map
 * would be two identical strings and a drift risk for no gain. Deliberate absence,
 * not an omission.
 */

const SUBJECT_LABELS = {
  urdu:              { en: 'Urdu',              ur: 'اردو' },
  english:           { en: 'English',           ur: 'انگریزی' },
  maths:             { en: 'Mathematics',       ur: 'ریاضی' },
  science:           { en: 'General Science',   ur: 'سائنس' },
  social_studies:    { en: 'Social Studies',    ur: 'معاشرتی علوم' },
  general_knowledge: { en: 'General Knowledge', ur: 'عمومی معلومات' },
};

/**
 * Look up a label from one of the maps above.
 *
 * @param {object} map
 * @param {string} code canonical reference-table code
 * @param {object|string} [who] a users row, or a bare language code
 * @returns {string|null} null for an unknown code — a caller that can skip the
 *          row is better than a picker rendering an empty one.
 */
function labelFrom(map, code, who) {
  const variants = map[code];
  if (!variants) return null;
  const lang = clampLanguage(typeof who === 'string' ? who : who?.preferred_language);
  return variants[lang] ?? variants[FLOOR];
}

/** @see labelFrom */
function gradeLabelFor(code, who) {
  return labelFrom(GRADE_LABELS, code, who);
}

/** @see labelFrom */
function subjectLabelFor(code, who) {
  return labelFrom(SUBJECT_LABELS, code, who);
}

/** @see labelFrom */
function shiftLabelFor(code, who) {
  return labelFrom(SHIFT_LABELS, code, who);
}

const PLACEHOLDER = /\{(\w+)\}/g;

/**
 * Resolve one catalog key for one teacher.
 *
 * Throws on an unknown key or a missing parameter. That is deliberate: the
 * alternative — the empty string, or the literal `{language}` — reaches a
 * teacher silently and nothing downstream notices. A throw surfaces in test.
 *
 * @param {string} key
 * @param {object} opts
 * @param {object} [opts.user] a users row; preferred_language is read from it
 * @param {string} [opts.language] explicit language, wins over user
 * @param {object} [opts.params] values for {placeholders}
 */
function resolveUx(key, { user, language, params } = {}) {
  const variants = UX_STRINGS[key];
  if (!variants) {
    throw new Error(`resolveUx: unknown string key "${key}"`);
  }

  const lang = clampLanguage(language || user?.preferred_language);
  const template = variants[lang] ?? variants[FLOOR];
  const valueOf = (name) => {
    const value = params?.[name];
    if (value === undefined || value === null) {
      throw new Error(`resolveUx: missing param "${name}" for key "${key}"`);
    }
    return String(value);
  };

  const dir = getLanguage(lang)?.direction === 'rtl' ? 'rtl' : 'ltr';
  return template.split('\n').map((para) => keepDirection(para, dir, valueOf)).join('\n');
}

// ─── paragraph direction ────────────────────────────────────────────────────
//
// A phone lays out each PARAGRAPH (each line after a newline) from its first
// strong character; a U+200F at the start of a string governs only its first
// paragraph. So a paragraph the author wrote in Urdu but OPENED with a
// placeholder — "{teacher} نے آپ کو …" — was laid out left to right whenever the
// value was Latin, and the reader started from the wrong end. English has the
// mirror case with an Urdu-script name. keepDirection() repairs exactly that,
// and nothing else: when the value that opens a paragraph would turn it the
// wrong way, the value is isolated and the paragraph opens with the language's
// own mark — the isolate for clients that honour it, the mark for those that do
// not. It never touches the author's own words (a line they open with a Latin
// word is theirs to mark, and a catalog test holds them to it), a line that is
// only a value (a link, a list of names), or a value the template or the caller
// already isolates.
const DIR_MARK = { rtl: '‏', ltr: '‎' };
const FSI = '⁨';
const PDI = '⁩';
const ISOLATE_OPEN = /[⁦-⁨]/;
const RTL_LETTER = /[֐-ࣿיִ-﷿ﹰ-﻿]/;
const ONE_PLACEHOLDER = /\{(\w+)\}/;

function strongDirection(ch) {
  if (ch === '‏' || ch === '؜') return 'rtl';
  if (ch === '‎') return 'ltr';
  if (!/\p{L}/u.test(ch)) return null;   // digits, punctuation, emoji, bidi controls
  return RTL_LETTER.test(ch) ? 'rtl' : 'ltr';
}

/** The first strong direction in `text`, NOT skipping isolates — what the least capable client sees. */
function firstStrong(text) {
  for (const ch of text) {
    const d = strongDirection(ch);
    if (d) return d;
  }
  return null;
}

/**
 * Is `value` a run of the OTHER script that is safe to isolate? A word of it
 * (two letters or more), none of this paragraph's script, not a URL (a mark
 * glued to a link can be swallowed into it), not already isolated. The word
 * rule keeps letter lists ("B، C") out: isolated, they would read left to right
 * inside an Urdu line.
 */
function isolatable(value, dir) {
  if (!value || ISOLATE_OPEN.test(value[0]) || /^\s*[a-z][\w+.-]*:\/\//i.test(value)) return false;
  const letters = [...value].map(strongDirection).filter(Boolean);
  if (letters.includes(dir)) return false;
  const word = dir === 'rtl'
    ? /(?:(?![֐-ࣿיִ-﷿ﹰ-﻿])\p{L}){2,}/u
    : /(?:(?=[֐-ࣿיִ-﷿ﹰ-﻿])\p{L}){2,}/u;
  return word.test(value);
}

function keepDirection(para, dir, valueOf) {
  const filled = para.replace(PLACEHOLDER, (_, name) => valueOf(name));
  const first = para.search(ONE_PLACEHOLDER);
  if (first < 0) return filled;                                   // the author's words alone
  const lead = para.slice(0, first);
  if (firstStrong(lead) !== null) return filled;                  // the author's words lead
  const own = para.replace(PLACEHOLDER, '');
  if (![...own].some((ch) => strongDirection(ch) === dir)) return filled;   // a line of values only
  if (firstStrong(filled) === dir) return filled;                 // the value already reads this way

  const templateIsolates = ISOLATE_OPEN.test(lead.slice(-1));
  let opened = false;
  const out = para.replace(PLACEHOLDER, (_, name) => {
    const value = valueOf(name);
    if (opened) return value;
    opened = true;
    return !templateIsolates && isolatable(value, dir) ? `${FSI}${value}${PDI}` : value;
  });
  return `${DIR_MARK[dir]}${out}`;
}

/**
 * The label for a language, in the reader's own language — for use inside
 * settingsDetails. Derived from the registry so it cannot drift from the picker.
 */
function languageLabelFor(code) {
  const row = getLanguage(clampLanguage(code));
  return row ? row.languageDescription : 'English';
}

// A language's own digits (language is data): one row per script that does not write 0-9.
const DIGITS = Object.freeze({ ur: '۰۱۲۳۴۵۶۷۸۹' });

/**
 * A number for Urdu prose (language-protocol §9.4): ۰–۹ in an Urdu string, the value as it is otherwise. For a param,
 * never a template: `digitsFor(n, lang)`. null/undefined → ''.
 */
function digitsFor(value, language) {
  if (value === null || value === undefined) return '';
  const set = DIGITS[clampLanguage(language)];
  return set ? String(value).replace(/[0-9]/g, (d) => set[Number(d)]) : String(value);
}

module.exports = {
  digitsFor,
  UX_STRINGS,
  LP612_ETA,
  resolveUx,
  clampLanguage,
  languageLabelFor,
  GRADE_LABELS,
  SUBJECT_LABELS,
  SHIFT_LABELS,
  gradeLabelFor,
  subjectLabelFor,
  shiftLabelFor,
  FLOOR,
};
