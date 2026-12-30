/**
 * bd-fmf24g.2 — the teacher kit's OWN words: the defaults for its `copy` props. A feature's words live in that
 * feature's `copy.ts` (COORDINATION.md); a screen passes the kit any word it wants different.
 * bd-fmf24g.13 — bilingual: TEACHER_UI = { en, ur }; every kit component's defaults follow the page's language
 * (useKitCopy). The Urdu is MACHINE-DRAFTED from the bot's existing Urdu (bot/shared/config/ux-strings.js, the
 * hero report's labels in coaching/report-v2/hero-report.template.js) for one voice, and awaits a human
 * review (workbench/teacher-v2-impl/urdu-review/).
 *
 * DATA is not copy: a subject's name, a lesson's title, a day ("Today" is the screen's word, passed in a group).
 *
 * Every value is a label (newui DESIGN.md): 1–3 words, 4 at most, never a sentence — checks.test.tsx lints this
 * object, and what each function returns, with the new UI's own checker.
 */

import { MONTHS } from '../../newui/copy';
import type { RangePreset } from '../../newui/range';
import { bilingual, type Bilingual } from '../i18n';
import type { CopyEntry } from '../copyRegistry';

export interface TeacherUiCopy {
  grade: (g?: string | number) => string;
  gradeShort: (g?: string | number) => string;
  selected: string;
  newItem: string;
  download: string;
  locked: string;
  used: string;
  showMore: string;
  seeAll: string;
  seeAllNamed: (heading?: string) => string;
  nothingYet: string;
  close: string;
  gradeField: string;
  selectGrade: string;
  gradeSubjects: (g?: string | number) => string;
  yourClass: string;
  gradeAndSubject: string;
  change: string;
  dateRange: string;
  presets: Record<RangePreset, string>;
  pickDates: string;
  pickedDates: string;
  from: string;
  to: string;
  everything: string;
  rangeError: string;
  showDates: string;
  showSpan: (span?: string) => string;
  compareWith: (span?: string) => string;
  months: readonly string[];
  same: string;
  sameAsBefore: string;
  upBy: (n?: string | number) => string;
  downBy: (n?: string | number) => string;
  /** Home's dense change pill, the words drawn after the arrow ("▲ 5 more"). */
  moreBy: (n?: string | number) => string;
  lessBy: (n?: string | number) => string;
  noValue: string;
  progress: string;
  done: string;
  now: string;
  stepsCount: (done?: number, total?: number) => string;
  play: string;
  pause: string;
  /** bd-bmc9a0.4 (ICT IAB row 33) — VoiceNote's speed chip, for a screen reader (the chip shows 1×, 1.25×, 1.5×, 2×). */
  speed: string;
  /** bd-o15qnr.39 — AudioCard's full player: skip back / forward 10 s and the bar, for a screen reader. */
  back10: string;
  forward10: string;
  position: string;
  /** bd-ma9jiy (queue #262) — the full player's Save to phone (a download), and what came of a press. */
  saveToPhone: string;
  saving: string;
  savedToPhone: string;
  saveLinkCopied: string;
  saveFailed: string;
  /** bd-ma9jiy.3 — after Save to phone on a recording not sent: it is still to be sent, and the button that sends it. */
  savedNotSent: (send: string) => string;
  /** Queue #470 — the player's line when this browser cannot decode the recording (Firefox on Linux has no AAC). */
  cantPlay: string;
  /** bd-4404s7.1 — TimeStamp's AM/PM, and ChosenSoFar's group name. */
  am: string;
  pm: string;
  chosenSoFar: string;
  /** bd-4404s7.1 PR 2b — DayStrip, TimePicker, StepBar, RatingScale, SlotGroup. */
  weekdaysShort: readonly string[];
  monthsLong: readonly string[];
  earlierWeek: string;
  laterWeek: string;
  stepOf: (n?: number, total?: number) => string;
  hour: string;
  minutes: string;
  meridiem: string;
  earlierHour: string;
  laterHour: string;
  rating: string;
  notApplicable: string;
  digitalCoach: string;
  visitsN: (n?: number) => string;
  showAllN: (n?: number) => string;
  showFewer: string;
  you: string;
  doneWord: string;
  /** bd-4404s7.1 PR 2c — SelectField's empty value, RecordUploadPair's two squares. */
  select: string;
  startRecording: string;
  uploadRecording: string;
  /**
   * bd-ma9jiy.3 (queue #262; the operator 26 Nov ~11:10) — a recording kept on the phone: PAUSED (cut by a kill, last saved
   * within the hour) shows ONE Continue recording under its line; NOT SENT (stopped, or older) says so above the buttons.
   */
  continueRecording: string;
  pausedAbruptly: string;
  notSentLine: string;
  report: ReportCopy;
  /** bd-fmf24g.15 — ReadyTray / ReadyBanner. */
  notify: NotifyCopy;
  /** bd-fmf24g.30 — ShareActions: Send on WhatsApp, Open in another app. */
  share: ShareCopy;
}

/** bd-fmf24g.30 — ShareActions' words (Blueprint: ShareActions). The ontology owns Send on WhatsApp / Sent on WhatsApp / Try again. */
export interface ShareCopy {
  send: string;
  sendTo: (name?: string) => string;
  sending: string;
  sent: string;
  sendAgain: string;
  tryAgain: string;
  couldntSend: string;
  notAvailable: string;
  open: string;
  opening: string;
  copyLink: string;
  linkCopied: string;
  pasteIt: string;
  couldntOpen: string;
  openInSafari: string;
}

/** bd-fmf24g.15 — ReadyTray's and ReadyBanner's words (COMPONENTS.md §12 "Words"; the ontology's states). */
export interface NotifyCopy {
  /** The strip's name, the list's title, and a row's state. */
  beingMade: string;
  lessonPlan: string;
  paper: string;
  /** "~1 min left". Past its time the row says almostDone: never a countdown below zero. */
  timeLeft: (n?: number) => string;
  almostDone: string;
  /** The strip's third row: "+2 more" (its words under it are seeAll). */
  more: (n?: number) => string;
  readyLesson: string;
  readyPaper: string;
  readyMany: (n?: number) => string;
  moreReady: (n?: number) => string;
  open: string;
  tryAgain: string;
  couldntMake: string;
  /** Home's card of finished items. */
  readyForYou: string;
  /** bd-4404s7.4 — the coach's observation being sent: its kind, its state in the strip, its banner. */
  observation: string;
  sending: (pct?: number) => string;
  readyObservation: string;
  couldntSend: string;
  /** "15 questions", on a paper's line. */
  questions: (n?: number) => string;
}

/** ReportBody's words: the hero report PNG's own (bot report-v2/hero-report.template.js). */
export interface ReportCopy {
  report: string;
  eyebrow: string;
  brand: string;
  brandMark: string;
  scores: string;
  moment: string;
  strength: string;
  horizon: string;
  photos: string;
  journey: string;
  lastAsked: string;
  tryNext: string;
  commitment: string;
  why: string;
  notAssessed: string;
  marks: (score?: number, max?: number) => string;
  lessons: (n?: number) => string;
  journeyAria: (n?: number) => string;
  madeFor: (firstName?: string) => string;
}

export const TEACHER_UI_COPY: TeacherUiCopy = {
  /** "Grade 4" — a grade on a button, a field, a history row's spoken name. */
  grade: (g: string | number = '') => `Grade ${g}`.trim(),
  /** bd-fmf24g.16 — the history row lead's top half ("G4"); its accessible name says `grade` in full. */
  gradeShort: (g: string | number = '') => `G${g}`,
  /** The indigo check circle on a selected row (its name for a screen reader). */
  selected: 'Selected',
  /** The red dot on a row she has not opened yet. */
  newItem: 'New',
  download: 'Download',
  /** The lock at the end of a locked row. */
  locked: 'Locked',
  /** The green chip on a row she has used. */
  used: 'Used',
  showMore: 'Show more',
  seeAll: 'See all',
  /** A See all link's name: "See all" + the list it opens ("See all Recent Lesson Plans"). */
  seeAllNamed: (heading = '') => `See all ${heading}`.trim(),
  /** HistoryList with no rows. */
  nothingYet: 'Nothing yet',
  /** A tray's round close. */
  close: 'Close',
  /** ClassPicker (bd-fmf24g.14): the grade buttons' heading and group name. */
  gradeField: 'Grade',
  /** …what the tray says while no grade is picked. */
  selectGrade: 'Select grade',
  /** …the heading over a grade's subjects. */
  gradeSubjects: (g: string | number = '') => `Grade ${g} subjects`.replace(/\s+/g, ' ').trim(),
  /** …her own class: the star's meaning, and the trigger's line over one of hers. */
  yourClass: 'Your class',
  /** …the trigger's line over a pair that is not one of hers. */
  gradeAndSubject: 'Grade and subject',
  /** The picker's trigger, once picked. */
  change: 'Change',
  /** DateRangeBar (the presets are the portal's own range keys, newui/range.ts). */
  dateRange: 'Date range',
  presets: {
    this_week: 'This week',
    this_month: 'This month',
    last_3_months: 'Last 3 months',
    this_year: 'This year',
    all: 'All time',
  },
  pickDates: 'Select dates',
  pickedDates: 'Selected dates',
  from: 'From',
  to: 'To',
  /** All time's dates. */
  everything: 'Everything so far',
  /** Pick dates with From after To. */
  rangeError: 'From after To',
  showDates: 'Show dates',
  showSpan: (span = '') => `Show ${span}`.trim(),
  /** Under KpiTiles: what the changes compare with ("vs 1 – 8 Sep 2026"). */
  compareWith: (span = '') => `vs ${span}`.trim(),
  months: MONTHS,
  /** KpiTiles' change pill at 0, and the screen-reader words for a change. */
  same: 'Same',
  sameAsBefore: 'same as before',
  upBy: (n = '') => `up ${n}`.trim(),
  downBy: (n = '') => `down ${n}`.trim(),
  moreBy: (n = '') => `${n} more`.trim(),
  lessBy: (n = '') => `${n} less`.trim(),
  noValue: '—',
  /** ProgressSteps. */
  progress: 'Progress',
  done: 'Done',
  now: 'Now',
  stepsCount: (done = 0, total = 0) => `${done} of ${total}`,
  /** VoiceNote's button. */
  play: 'Play',
  pause: 'Pause',
  speed: 'Playback speed',
  back10: 'Back 10 s',
  forward10: 'Forward 10 s',
  position: 'Position',
  saveToPhone: 'Save to phone',
  saving: 'Saving…',
  savedToPhone: 'Opened in browser',
  saveLinkCopied: 'Link copied',
  saveFailed: 'Not saved',
  savedNotSent: (send = 'Send') => `Saved on your phone. It is not sent yet: tap ${send}.`,
  cantPlay: "This browser can't play this recording. The recording is safe; open this page in Chrome, or on your phone, to listen.",
  am: 'AM',
  pm: 'PM',
  chosenSoFar: 'Chosen so far',
  weekdaysShort: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  monthsLong: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  earlierWeek: 'Earlier week',
  laterWeek: 'Later week',
  stepOf: (n = 1, total = 1) => `Step ${n} of ${total}`,
  hour: 'Hour',
  minutes: 'Minutes',
  meridiem: 'AM / PM',
  earlierHour: 'Earlier hour',
  laterHour: 'Later hour',
  rating: 'Rating',
  notApplicable: 'N/A',
  digitalCoach: 'Digital Coach',
  visitsN: (n = 0) => (n === 1 ? '1 visit' : `${n} visits`),
  showAllN: (n = 0) => `Show all ${n}`,
  showFewer: 'Show fewer',
  you: 'You',
  doneWord: 'Done',
  select: 'Select',
  startRecording: 'Start recording',
  uploadRecording: 'Upload recording',
  continueRecording: 'Continue recording',
  pausedAbruptly: 'Your recording was paused abruptly.',
  notSentLine: 'Your recording was not sent.',
  report: {
    report: 'Report',
    eyebrow: 'Celebrating your teaching',
    brand: 'NIETE',
    brandMark: 'N',
    scores: 'Your scores',
    moment: 'Moments to remember',
    strength: 'Your strength',
    horizon: 'Your next horizon',
    photos: 'From your classroom',
    journey: 'Your journey',
    lastAsked: 'Last time we asked',
    tryNext: 'Try next class',
    commitment: 'Your commitment',
    why: 'Why:',
    notAssessed: 'Not assessed',
    marks: (score = 0, max = 0) => `${score}/${max} marks`,
    lessons: (n = 0) => `${n} lessons`,
    journeyAria: (n = 0) => `Scores over ${n} lessons`,
    /** The PNG's footer, word for word (5 words with a name: allowed in checks.test.tsx). */
    madeFor: (firstName = '') => `Made just for you, ${firstName}`.replace(/,\s*$/, '').trim(),
  },
  notify: {
    beingMade: 'Being made',
    lessonPlan: 'Lesson plan',
    paper: 'Paper',
    timeLeft: (n = 1) => `~${n} min left`,
    almostDone: 'Almost done',
    more: (n = 0) => `+${n} more`,
    readyLesson: 'Lesson plan ready',
    readyPaper: 'Paper ready',
    readyMany: (n = 0) => `${n} ready`,
    moreReady: (n = 0) => `+${n} more ready`,
    open: 'Open',
    tryAgain: 'Try again',
    couldntMake: "Couldn't make it",
    readyForYou: 'Ready for you',
    observation: 'Observation',
    sending: (pct = 0) => `Sending · ${pct}%`,
    readyObservation: 'Observation sent',
    couldntSend: "Couldn't send",
    questions: (n = 0) => (n === 1 ? '1 question' : `${n} questions`),
  },
  share: {
    send: 'Send on WhatsApp',
    sendTo: (name = '') => `Send to ${name}`.trim(),
    sending: 'Sending…',
    sent: 'Sent on WhatsApp',
    sendAgain: 'Send again',
    tryAgain: 'Try again',
    couldntSend: "Couldn't send",
    notAvailable: 'Not available yet',
    open: 'Open in another app',
    opening: 'Opening…',
    copyLink: 'Copy link',
    linkCopied: 'Link copied',
    pasteIt: 'Paste in browser',
    couldntOpen: "Couldn't open it",
    openInSafari: 'Open in Safari',
  },
};

/** Urdu months, January first (as the bot's dates). */
const MONTHS_UR = ['جنوری', 'فروری', 'مارچ', 'اپریل', 'مئی', 'جون', 'جولائی', 'اگست', 'ستمبر', 'اکتوبر', 'نومبر', 'دسمبر'] as const;

/** bd-fmf24g.13 — the kit's words in Urdu (MACHINE-DRAFTED; review pending). Digits stay Western, as the bot's. */
export const TEACHER_UI_UR: TeacherUiCopy = {
  grade: (g: string | number = '') => `جماعت ${g}`.trim(),
  /** The numeral alone: "G" is an English abbreviation, and جماعت does not fit the 64px lead beside the subject. */
  gradeShort: (g: string | number = '') => `${g}`,
  selected: 'منتخب',
  newItem: 'نیا',
  download: 'ڈاؤن لوڈ',
  locked: 'مقفل',
  used: 'استعمال شدہ',
  showMore: 'مزید دکھائیں',
  seeAll: 'سب دیکھیں',
  seeAllNamed: (heading = '') => `${heading} سب دیکھیں`.trim(),
  nothingYet: 'ابھی کچھ نہیں',
  close: 'بند کریں',
  gradeField: 'جماعت',
  selectGrade: 'جماعت چنیں',
  gradeSubjects: (g: string | number = '') => `جماعت ${g} کے مضامین`.replace(/\s+/g, ' ').trim(),
  yourClass: 'آپ کی کلاس',
  gradeAndSubject: 'جماعت اور مضمون',
  change: 'تبدیل کریں',
  dateRange: 'تاریخیں',
  presets: {
    this_week: 'یہ ہفتہ',
    this_month: 'یہ مہینہ',
    last_3_months: 'پچھلے 3 مہینے',
    this_year: 'یہ سال',
    all: 'اب تک',
  },
  pickDates: 'تاریخیں چنیں',
  pickedDates: 'چنی گئی تاریخیں',
  from: 'سے',
  to: 'تک',
  everything: 'اب تک سب کچھ',
  rangeError: 'تاریخیں الٹی ہیں',
  showDates: 'تاریخیں دکھائیں',
  showSpan: (span = '') => `${span} دکھائیں`.trim(),
  compareWith: (span = '') => `بمقابلہ ${span}`.trim(),
  months: MONTHS_UR,
  same: 'برابر',
  sameAsBefore: 'پہلے جیسا',
  upBy: (n = '') => `${n} زیادہ`.trim(),
  downBy: (n = '') => `${n} کم`.trim(),
  moreBy: (n = '') => `${n} زیادہ`.trim(),
  lessBy: (n = '') => `${n} کم`.trim(),
  noValue: '—',
  progress: 'پیش رفت',
  done: 'مکمل',
  now: 'ابھی',
  stepsCount: (done = 0, total = 0) => `${total} میں سے ${done}`,
  play: 'چلائیں',
  pause: 'روکیں',
  speed: 'آواز کی رفتار',
  /** bd-o15qnr.39 — machine-drafted, NATIVE-CHECK. */
  back10: '10 سیکنڈ پیچھے',
  forward10: '10 سیکنڈ آگے',
  position: 'مقام',
  saveToPhone: 'فون میں محفوظ کریں',
  saving: 'محفوظ ہو رہی ہے…',
  savedToPhone: 'براؤزر میں کھل گئی',
  saveLinkCopied: 'لنک کاپی ہو گیا',
  saveFailed: 'محفوظ نہیں ہوئی',
  // bd-ma9jiy.3 — MACHINE-DRAFTED, awaiting a native check (NATIVE-CHECK).
  savedNotSent: (send = 'بھیجیں') => `آپ کے فون میں محفوظ ہو گئی، مگر ابھی بھیجی نہیں گئی: «${send}» دبائیں۔`,
  // queue #470 — MACHINE-DRAFTED, awaiting a native check (NATIVE-CHECK).
  cantPlay: 'یہ براؤزر یہ ریکارڈنگ نہیں چلا سکتا۔ ریکارڈنگ محفوظ ہے؛ سننے کے لیے یہ صفحہ کروم میں یا اپنے فون پر کھولیں۔',
  /** صبح (AM) as in the coach board's 8:30 صبح. PM is بعد دوپہر: شام is wrong for a 2:00 PM class (Urdu review, bd-fmf24g.13). */
  am: 'صبح',
  pm: 'بعد دوپہر',
  chosenSoFar: 'اب تک کا انتخاب',
  /** MACHINE-DRAFTED (coach words, COACH.md §5): the weekday short forms, "Step n of m", rating, N/A لاگو نہیں. */
  weekdaysShort: ['اتوار', 'پیر', 'منگل', 'بدھ', 'جمعرات', 'جمعہ', 'ہفتہ'],
  monthsLong: MONTHS_UR,
  earlierWeek: 'پچھلا ہفتہ',
  laterWeek: 'اگلا ہفتہ',
  stepOf: (n = 1, total = 1) => `مرحلہ ${n} از ${total}`,
  hour: 'گھنٹہ',
  minutes: 'منٹ',
  meridiem: 'صبح / شام',
  earlierHour: 'پچھلا گھنٹہ',
  laterHour: 'اگلا گھنٹہ',
  rating: 'کارکردگی',
  notApplicable: 'لاگو نہیں',
  digitalCoach: 'ڈیجیٹل کوچ',
  visitsN: (n = 0) => `${n} دورے`,
  showAllN: (n = 0) => `تمام ${n}`,
  showFewer: 'کم دکھائیں',
  you: 'آپ',
  doneWord: 'مکمل',
  select: 'چنیں',
  startRecording: 'ریکارڈنگ شروع کریں',
  uploadRecording: 'ریکارڈنگ اپ لوڈ کریں',
  continueRecording: 'ریکارڈنگ جاری رکھیں',
  pausedAbruptly: 'آپ کی ریکارڈنگ اچانک رک گئی تھی۔',
  notSentLine: 'آپ کی ریکارڈنگ نہیں بھیجی گئی۔',
  report: {
    report: 'رپورٹ',
    /** The hero PNG's own words (hero-report.template.js ur.celebrate), word for word. */
    eyebrow: 'آپ کی تدریس کا جشن',
    brand: 'NIETE',
    brandMark: 'N',
    scores: 'اس سبق کے اسکور',
    moment: 'یادگار لمحے',
    strength: 'آپ کی خوبی',
    horizon: 'آپ کا اگلا اُفق',
    photos: 'آپ کی کلاس سے',
    journey: 'آپ کا سفر',
    /** The hero PNG's own words (uptake_asked), word for word. */
    lastAsked: 'پچھلی بار ہم نے کہا تھا',
    tryNext: 'اگلی کلاس میں آزمائیں',
    commitment: 'آپ کا عہد',
    why: 'کیوں:',
    notAssessed: 'جائزہ نہیں لیا گیا',
    marks: (score = 0, max = 0) => `${score}/${max} نمبر`,
    lessons: (n = 0) => `${n} اسباق`,
    journeyAria: (n = 0) => `${n} اسباق کے اسکور`,
    madeFor: (firstName = '') => `خاص آپ کے لیے، ${firstName}`.replace(/،\s*$/, '').trim(),
  },
  /** The ontology's words: Being made تیار ہو رہا ہے, Ready تیار, Open کھولیں, Couldn't make it نہیں بن سکا. */
  notify: {
    beingMade: 'تیار ہو رہا ہے',
    lessonPlan: 'لیسن پلان',
    paper: 'پرچہ',
    timeLeft: (n = 1) => `تقریباً ${n} منٹ باقی`,
    almostDone: 'تقریباً تیار',
    more: (n = 0) => `مزید ${n}`,
    readyLesson: 'لیسن پلان تیار ہے',
    readyPaper: 'پرچہ تیار ہے',
    readyMany: (n = 0) => `${n} تیار ہیں`,
    moreReady: (n = 0) => `مزید ${n} تیار`,
    open: 'کھولیں',
    tryAgain: 'دوبارہ کوشش کریں',
    couldntMake: 'نہیں بن سکا',
    readyForYou: 'آپ کے لیے تیار',
    observation: 'مشاہدہ',
    sending: (pct = 0) => `بھیجا جا رہا ہے · ${pct}%`,
    readyObservation: 'مشاہدہ بھیجا گیا',
    couldntSend: 'نہیں بھیجا جا سکا',
    questions: (n = 0) => `${n} سوال`,
  },
  /** MACHINE-DRAFTED, review pending: Send on WhatsApp / Sent on WhatsApp / Try again are the ontology's; Open in another app is the LP viewer's. */
  share: {
    send: 'واٹس ایپ پر بھیجیں',
    sendTo: (name = '') => `${name} کو بھیجیں`.trim(),
    sending: 'بھیجا جا رہا ہے…',
    sent: 'واٹس ایپ پر بھیجا گیا',
    sendAgain: 'دوبارہ بھیجیں',
    tryAgain: 'دوبارہ کوشش کریں',
    couldntSend: 'بھیجا نہیں جا سکا',
    notAvailable: 'ابھی دستیاب نہیں',
    open: 'دوسری ایپ میں کھولیں',
    opening: 'کھولا جا رہا ہے…',
    copyLink: 'لنک کاپی کریں',
    linkCopied: 'لنک کاپی ہو گیا',
    pasteIt: 'براؤزر میں پیسٹ کریں',
    couldntOpen: 'کھل نہیں سکا',
    openInSafari: 'سفاری میں کھولیں',
  },
};

/** The kit's words in both languages; kit components read them through useKitCopy(). */
export const TEACHER_UI = bilingual<TeacherUiCopy>(TEACHER_UI_COPY, TEACHER_UI_UR);

/** Registered for the completeness checks and the review file (copyRegistry). */
export const COPY_ENTRY: CopyEntry = {
  screen: 'kit (shared components)',
  module: TEACHER_UI as Bilingual<unknown>,
  same: ['noValue', 'report.brand', 'report.brandMark'],
  // The report's words mirror the hero PNG word for word.
  // `notify.sending`: the passive "بھیجا جا رہا ہے" (4 words) with the percent after it.
  // `share.sent`: the ontology's "Sent on WhatsApp" is five words in Urdu (واٹس ایپ is one name).
  // bd-ma9jiy.3 (queue #262): the operator's own sentences for a kept recording, word for word (26 Nov ~11:10 "With a text
  // on top: Your recording was paused abruptly."; #290: "Saved on your phone. It is not sent yet: tap Send.").
  longOk: ['report.madeFor', 'report.eyebrow', 'report.lastAsked', 'notify.sending', 'share.sent', 'pausedAbruptly', 'notSentLine', 'savedNotSent', 'cantPlay'],
};

/** bd-fmf24g.16 — the history row lead's subject short forms (ui/subjects.ts), registered beside the kit's words. */
export { SUBJECT_SHORT_ENTRIES as COPY_ENTRIES } from './subjects';
