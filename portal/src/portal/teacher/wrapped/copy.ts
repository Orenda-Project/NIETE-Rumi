/**
 * Taleemabad Wrapped — the teacher's own 2026 in counts (queue #499; the story follows Haroon's "Teacher Wrapped and
 * Connect" mockup). Every word here; data (a first name, a subject) comes from the server. The Urdu is
 * MACHINE-DRAFTED and needs a human read before it goes live. Western digits (the guard). Gender-neutral: the teacher
 * is addressed with an imperative or an impersonal phrase. No score, no percentage, no rank anywhere in these words.
 */
import { bilingual, type Bilingual, type Words } from '../i18n';
import type { CopyEntry } from '../copyRegistry';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const;
const MONTHS_UR = ['جنوری', 'فروری', 'مارچ', 'اپریل', 'مئی', 'جون', 'جولائی', 'اگست', 'ستمبر', 'اکتوبر', 'نومبر', 'دسمبر'] as const;

const SUBJECTS_UR: Record<string, string> = {
  math: 'ریاضی', maths: 'ریاضی', mathematics: 'ریاضی', science: 'سائنس', english: 'انگریزی', urdu: 'اردو',
  general_science: 'جنرل سائنس', social_studies: 'معاشرتی علوم', islamiyat: 'اسلامیات', computer: 'کمپیوٹر',
};
const SUBJECTS_EN: Record<string, string> = { math: 'Math', maths: 'Math', mathematics: 'Math' };

const titleCase = (key: string) => key.replace(/[_-]+/g, ' ').trim().replace(/\b\w/g, (c) => c.toUpperCase());

export const WRAPPED_COPY = {
  title: 'Taleemabad Wrapped',
  homeRow: 'My 2026 Wrapped',
  crumb: 'Home',
  /** The month name, 1-12. */
  month: (m: number) => MONTHS[Math.min(11, Math.max(0, m - 1))],
  /** A subject key from the server ("general_science") as a name. */
  subject: (key: string) => SUBJECTS_EN[String(key).toLowerCase()] ?? titleCase(String(key)),
  hello: (name: string | null) => (name ? `Hi ${name}` : 'Hi'),
  introLine: (year: number) => `Your ${year} with Rumi`,
  introHint: 'Tap Next to see your year',
  next: 'Next',
  back: 'Back',
  slideOf: (i: number, n: number) => `${i} of ${n}`,
  kinds: {
    plans: (n: number) => (n === 1 ? 'lesson plan you used' : 'lesson plans you used'),
    taught: (n: number) => (n === 1 ? 'class taught from a plan' : 'classes taught from a plan'),
    coached: (n: number) => (n === 1 ? 'lesson coached by Rumi' : 'lessons coached by Rumi'),
    quizzes: (n: number) => (n === 1 ? 'quiz for your class' : 'quizzes for your class'),
    papers: (n: number) => (n === 1 ? 'question paper made' : 'question papers made'),
  },
  /** The short noun beside a count in the share line and on the share card. */
  shortKinds: {
    plans: (n: number) => (n === 1 ? 'lesson plan' : 'lesson plans'),
    taught: (n: number) => (n === 1 ? 'class taught' : 'classes taught'),
    coached: (n: number) => (n === 1 ? 'lesson coached' : 'lessons coached'),
    quizzes: (n: number) => (n === 1 ? 'quiz' : 'quizzes'),
    papers: (n: number) => (n === 1 ? 'paper made' : 'papers made'),
  },
  topSubject: (subject: string) => `Most taught: ${subject}`,
  played: (n: number) => (n === 1 ? '1 child played' : `${n} children played`),
  busiest: (month: string) => `${month} was your busiest month`,
  busiestHint: 'The month you used Rumi the most',
  peerTitle: 'A teacher like you',
  peerWhy: (name: string, why: string) => `${name}: ${why}`,
  peerCta: 'Say hi on WhatsApp',
  shareTitle: (name: string | null, year: number) => (name ? `${name}'s ${year}` : `My ${year}`),
  shareSub: 'Your year in three numbers',
  shareWhatsApp: 'Share on WhatsApp',
  shareCopy: 'Copy',
  copied: 'Copied',
  shareLine: (name: string | null, year: number, parts: string) => `${name ? `${name}'s` : 'My'} ${year} on Rumi: ${parts}.`,
  shareTry: 'Try Rumi on WhatsApp',
  empty: 'Your Wrapped starts when you use Rumi',
  emptyHint: 'Open a lesson plan or record a lesson, then come back',
} as const;

export const WRAPPED_COPY_UR: Words<typeof WRAPPED_COPY> = {
  title: 'تعلیم آباد ریپڈ',
  homeRow: 'میرا 2026',
  crumb: 'ہوم',
  month: (m: number) => MONTHS_UR[Math.min(11, Math.max(0, m - 1))],
  subject: (key: string) => SUBJECTS_UR[String(key).toLowerCase()] ?? titleCase(String(key)),
  hello: (name: string | null) => (name ? `${name}، السلام علیکم` : 'السلام علیکم'),
  introLine: (year: number) => `رومی کے ساتھ آپ کا ${year}`,
  introHint: 'اپنا سال دیکھنے کے لیے آگے بڑھیں',
  next: 'آگے',
  back: 'پیچھے',
  slideOf: (i: number, n: number) => `${i} از ${n}`,
  kinds: {
    plans: (n: number) => (n === 1 ? 'لیسن پلان استعمال کیا' : 'لیسن پلان استعمال کیے'),
    taught: (n: number) => (n === 1 ? 'کلاس لیسن پلان سے پڑھائی' : 'کلاسیں لیسن پلان سے پڑھائیں'),
    coached: (n: number) => (n === 1 ? 'لیسن کی رومی نے کوچنگ کی' : 'لیسنز کی رومی نے کوچنگ کی'),
    quizzes: (n: number) => (n === 1 ? 'کوئز آپ کی کلاس کے لیے' : 'کوئز آپ کی کلاس کے لیے'),
    papers: (n: number) => (n === 1 ? 'پرچہ بنایا' : 'پرچے بنائے'),
  },
  shortKinds: {
    plans: () => 'لیسن پلان',
    taught: () => 'کلاسیں پڑھائیں',
    coached: () => 'لیسن کوچنگ',
    quizzes: () => 'کوئز',
    papers: () => 'پرچے بنائے',
  },
  topSubject: (subject: string) => `سب سے زیادہ پڑھایا: ${subject}`,
  played: (n: number) => (n === 1 ? '1 بچے نے کھیلا' : `${n} بچوں نے کھیلا`),
  busiest: (month: string) => `${month} آپ کا سب سے مصروف مہینہ رہا`,
  busiestHint: 'جس مہینے رومی سب سے زیادہ استعمال ہوا',
  peerTitle: 'آپ جیسی ایک ٹیچر',
  peerWhy: (name: string, why: string) => `${name}: ${why}`,
  peerCta: 'واٹس ایپ پر سلام کریں',
  shareTitle: (name: string | null, year: number) => (name ? `${name} کا ${year}` : `میرا ${year}`),
  shareSub: 'آپ کا سال تین اعداد میں',
  shareWhatsApp: 'واٹس ایپ پر شیئر کریں',
  shareCopy: 'کاپی کریں',
  copied: 'کاپی ہو گیا',
  shareLine: (name: string | null, year: number, parts: string) => `${name ? `${name} کا` : 'میرا'} ${year} رومی کے ساتھ: ${parts}۔`,
  shareTry: 'واٹس ایپ پر رومی آزمائیں',
  empty: 'رومی استعمال کرتے ہی آپ کا ریپڈ شروع ہو جائے گا',
  emptyHint: 'کوئی لیسن پلان کھولیں یا لیسن ریکارڈ کریں، پھر واپس آئیں',
};

export const WRAPPED = bilingual(WRAPPED_COPY, WRAPPED_COPY_UR);

export const COPY_ENTRY: CopyEntry = {
  screen: 'Taleemabad Wrapped',
  module: WRAPPED as Bilingual<unknown>,
  // Story lines and share sentences read as sentences (the same words the card and the WhatsApp text use).
  longOk: ['introHint', 'introLine', 'busiest', 'busiestHint', 'peerWhy', 'shareLine', 'empty', 'emptyHint', 'kinds', 'hello', 'topSubject', 'shareSub', 'shortKinds', 'peerCta', 'shareWhatsApp', 'shareTry'],
  same: ['peerWhy', 'subject'],
};
