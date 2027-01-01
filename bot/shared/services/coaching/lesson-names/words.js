'use strict';
/**
 * The word lists of hide.js: what stands beside a name, and who is not a person in the class.
 * Names of children never belong in this file: a class list is read from the database, per lesson.
 */

// Said in front of a name and hidden only with it. محمد alone is never hidden: in a lesson it is the Prophet's name.
const PREFIX = 'محمد سید سیدہ حافظ حافظہ muhammad mohammad mohammed muhammed mohd md syed syeda sayed sayyed hafiz hafiza';
// Part of عبد اللہ and the like; on its own it is not a person's name.
const GOD = 'اللہ الرحمن الرحمان رحمان الرحیم الدین allah rehman rahman';
// Family names and other last words: many are everyday words (ملک country, شاہ king), so they count only beside a name.
const SURNAME = 'خان ملک شاہ بٹ راجہ چوہدری چودھری بیگم بی عباسی اعوان قریشی ہاشمی صدیقی فاروقی بھٹی مرزا بیگ گیلانی بخاری ستی کیانی '
  + 'khan malik shah butt raja chaudhry chaudhary begum bibi abbasi awan qureshi hashmi siddiqui farooqi bhatti mirza baig gillani bukhari satti kiani';
// Names that stay words even in a class with such a child (prayer, age, flower, call to prayer, peace): hidden only when called.
const MORE_A_WORD = 'دعا عمر گل اذان امن dua umar gul azan';
// Also words in Urdu, but in English letters, with a capital, only ever a name.
const NAMES_IN_ENGLISH = 'amaan aman anmol asad danish ehsan gul habib hasan hassan haya hira kashf khushi mehak omar qamar saba saleem sana sehar umar';
// First halves of names that are written as one word or as two: Abdul Rehman, Mah Noor.
const JOINS = 'abdul abdur abdus abd mah umme ume noor zain zia saif ghulam gul khair';

// The next words name a religious or historical person, or a chapter of the Quran.
const TITLE = 'حضرت حضرات سیدنا نبی رسول پیغمبر امام علامہ قائد مولانا خلیفہ سلطان شہنشاہ بادشاہ سورۃ سورہ سورت غزوہ ابن ابو ابی بنت امیر خواجہ بابا '
  + 'hazrat prophet imam allama quaid maulana caliph sultan surah ibn abu king';
// The words before name one.
const BLESSING = 'صلی رضی علیہ علیہا علیہم رحمتہ رحمۃ جناح اقبال صدیق فاروق غنی بن شہید pbuh jinnah iqbal siddique farooq ghani bin';
const SON_OF = 'بن bin';
// The word before is the name of a place: فیصل مسجد, حسن ابدال.
const PLACE = 'آباد پور کوٹ گڑھ مسجد ایونیو روڈ چوک ٹاؤن کالونی یونیورسٹی ہسپتال ابدال mosque masjid avenue road town colony university hospital abad pur';

// People of the textbooks whose names are also given to children.
const PUBLIC_FIGURES = [
  'محمد علی جناح', 'فاطمہ جناح', 'علامہ محمد اقبال', 'محمد اقبال', 'سر سید احمد خان', 'سید احمد خان', 'سید احمد شہید', 'لیاقت علی خان',
  'لیاقت علی', 'چوہدری رحمت علی', 'رحمت علی', 'محمد علی جوہر', 'شوکت علی', 'ظفر علی خان', 'الطاف حسین حالی', 'الطاف حسین', 'حسرت موہانی',
  'آغا خان', 'سلیم اللہ خان', 'نواب سلیم اللہ', 'عبدالستار ایدھی', 'عبد الستار ایدھی', 'بلقیس ایدھی', 'ملالہ یوسفزئی', 'ملالہ یوسف زئی',
  'ارفع کریم', 'عبدالقدیر خان', 'عبد القدیر خان', 'عبدالسلام', 'بے نظیر بھٹو', 'بینظیر بھٹو', 'ذوالفقار علی بھٹو', 'عمران خان', 'ایوب خان',
  'ضیاء الحق', 'محمد بن قاسم', 'صلاح الدین ایوبی', 'صلاح الدین', 'محمود غزنوی', 'ٹیپو سلطان', 'حیدر علی', 'ظہیر الدین بابر',
  'ظہیر الدین محمد بابر', 'جلال الدین اکبر', 'نور الدین جہانگیر', 'شاہ جہاں', 'شاہ جہان', 'اورنگزیب عالمگیر', 'بہادر شاہ ظفر', 'شیر شاہ سوری',
  'احمد شاہ ابدالی', 'شاہ ولی اللہ', 'معین الدین چشتی', 'گنج بخش', 'علی ہجویری', 'بلھے شاہ', 'وارث شاہ', 'عبداللطیف بھٹائی', 'شاہ حسین',
  'خوشحال خان خٹک', 'محمد بخش', 'مرزا غالب', 'اسد اللہ خان غالب', 'فیض احمد فیض', 'احمد فراز', 'احمد ندیم قاسمی', 'حفیظ جالندھری',
  'صوفی تبسم', 'غلام مصطفی تبسم', 'امتیاز علی تاج', 'پروین شاکر', 'سعادت حسن منٹو', 'اشفاق احمد', 'عزیز بھٹی', 'راشد منہاس', 'طفیل محمد',
  'شبیر شریف', 'محمد سرور', 'شیر خان', 'محمد محفوظ', 'جابر بن حیان', 'عمر خیام', 'خالد بن ولید', 'طارق بن زیاد', 'عمر بن عبدالعزیز',
  'عمر بن خطاب', 'علی بن ابی طالب', 'عبدالمطلب', 'عبد المطلب', 'ابوبکر صدیق', 'ابو بکر صدیق', 'ابوبکر', 'ابو بکر', 'عمر فاروق', 'عثمان غنی',
  'علی مرتضی', 'علی المرتضی', 'بلال حبشی', 'سلمان فارسی', 'خدیجہ الکبری', 'عائشہ صدیقہ', 'فاطمہ الزہرا',
  'muhammad ali jinnah', 'mohammad ali jinnah', 'fatima jinnah', 'allama iqbal', 'muhammad iqbal', 'sir syed ahmed khan', 'sir syed ahmad khan',
  'sir syed', 'liaquat ali khan', 'liaquat ali', 'rehmat ali', 'abdul sattar edhi', 'malala yousafzai', 'arfa karim', 'abdul qadeer khan',
  'abdus salam', 'benazir bhutto', 'zulfiqar ali bhutto', 'imran khan', 'ayub khan', 'muhammad bin qasim', 'mohammad bin qasim', 'tipu sultan',
  'ibn sina', 'umar khayyam', 'rashid minhas', 'aziz bhatti', 'faiz ahmed faiz',
];

// Said beside a child's name when a child is called, praised or asked.
const KIN = 'بیٹا بیٹے بیٹی بیٹھو بیٹھیں beta beti bete';
const PRAISE = 'شاباش گڈ ایکسیلنٹ زبردست ویری بیٹا بیٹے بیٹی good shabash excellent done beta very';

module.exports = { PREFIX, GOD, SURNAME, MORE_A_WORD, NAMES_IN_ENGLISH, JOINS, TITLE, BLESSING, SON_OF, PLACE, PUBLIC_FIGURES, KIN, PRAISE };
