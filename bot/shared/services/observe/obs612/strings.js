'use strict';

/**
 * bd-pni007 — the chat lines around an FDE (obs612) coach visit, per language (en, ur). Data, not literals at the
 * call sites. FDE's own form wording stays English as FDE printed it; these are the messages around it.
 *
 * Urdu is a DRAFT for native review (Rifat). It addresses the coach with imperatives and impersonal forms only
 * (coaches are women and men), and puts Urdu digits in Urdu prose. Caps (WhatsApp): list row title 24, row
 * description 72, list button 20, body 1024 code points (tests/observe/obs612-lesson.test.js measures them).
 */

const { clampLanguage } = require('../../../config/ux-strings');
const NoBook = require('../../../config/no-book-subjects');

const urDigits = (n) => String(n).replace(/[0-9]/g, (d) => String.fromCharCode(0x06F0 + Number(d)));

const TOOL_NAMES = {
  en: {
    msci: "FDE's Observation Tool for Maths and Science (Grade VI-VII)",
    enur: "FDE's Classroom Observation Tool for English & Urdu (Grade VI-VIII)",
    gen: "FDE's Teacher Observation Form General",
    ficos: 'FICO 6-12',
  },
  ur: {
    msci: 'ایف ڈی ای کا ریاضی اور سائنس کا مشاہداتی ٹول (Grade VI-VII)',
    enur: 'ایف ڈی ای کا انگریزی اور اردو کا مشاہداتی ٹول (Grade VI-VIII)',
    gen: 'ایف ڈی ای کا عمومی مشاہداتی فارم (General)',
    ficos: '⁦FICO 6-12⁩',
  },
};

const TOOL_HOW = {
  en: {
    msci: '11 indicators at Level 0-3, then a quick check with 5 students and a development plan. About 10 minutes.',
    enur: 'Every item scored 1-4, then your written feedback (Section 8). About 10 minutes.',
    gen: "35 Yes/No items in 6 sections, then one line of feedback. About 5 minutes.",
    ficos: '23 indicators in 5 sections, one a screen: choose a level 1-4 and write what you saw and heard. Then the checklist and your feedback. About 15 minutes.',
  },
  ur: {
    msci: '۱۱ نکات، ہر ایک کا لیول ۰ سے ۳، پھر ۵ طلبہ سے مختصر جانچ اور ترقیاتی منصوبہ۔ تقریباً ۱۰ منٹ۔',
    enur: 'ہر نکتے کو ۱ سے ۴ نمبر دیں، پھر اپنی تحریری رائے (سیکشن ۸)۔ تقریباً ۱۰ منٹ۔',
    gen: '۶ حصوں میں ۳۵ ہاں/نہیں سوال، پھر ایک سطر رائے۔ تقریباً ۵ منٹ۔',
    ficos: '۵ حصوں میں ۲۳ اشاریے، ہر اسکرین پر ایک: ۱ سے ۴ تک لیول چنیں اور جو دیکھا اور سنا وہ لکھیں۔ پھر چیک لسٹ اور آپ کی رائے۔ تقریباً ۱۵ منٹ۔',
  },
};

const SUBJECT_LABELS = {
  en: {
    english: 'English', urdu: 'Urdu', maths: 'Maths', science: 'Science', social_studies: 'Social Studies',
    islamiat: 'Islamiat', computer: 'Computer', other: 'Other',
    ...Object.fromEntries(NoBook.NO_BOOK_SUBJECTS.map((x) => [x.key, x.en])),
  },
  ur: {
    english: 'انگریزی', urdu: 'اردو', maths: 'ریاضی', science: 'سائنس', social_studies: 'معاشرتی علوم',
    islamiat: 'اسلامیات', computer: 'کمپیوٹر', other: 'کوئی اور',
    ...Object.fromEntries(NoBook.NO_BOOK_SUBJECTS.map((x) => [x.key, x.ur])),
  },
};

const STRINGS = {
  en: {
    class_body: (name) => (name
      ? `Which class is *${name}*'s lesson? The class and subject choose the observation form: grades 6-8 get FDE's own tool; grades 1-5 and 9-12 get the FICO form.`
      : "Which class is this lesson? The class and subject choose the observation form: grades 6-8 get FDE's own tool; grades 1-5 and 9-12 get the FICO form."),
    class_button: 'Pick the class',
    class_section: 'Class',
    grade_primary: 'Grade 1-5',
    grade_primary_desc: 'FICO observation, as today',
    grade_row: (g) => `Grade ${g}`,
    subject_body: (g) => `Grade ${g}. Which subject is the lesson?`,
    subject_button: 'Pick the subject',
    subject_section: 'Subject',
    science_desc: 'General science, physics, chemistry, biology',
    // "Plan my visit" class → grade → subject Flow (lesson-flow.js, 13 Nov): the message that opens it, its screens.
    lf_body: (name) => (name
      ? `Which class is *${name}*'s lesson? Tap *Choose the class*: the class and subject choose the observation form.`
      : 'Which class is this lesson? Tap *Choose the class*: the class and subject choose the observation form.'),
    lf_cta: 'Choose the class',
    lf_class_heading: (name) => (name ? `Which class is ${name}'s lesson?` : 'Which class is this lesson?'),
    lf_class_note: 'The class and subject choose the observation form.',
    lf_class_label: 'Class',
    lf_bands: {
      primary: { title: 'Primary', description: 'Grades 1 to 5 · FICO form' },
      middle: { title: 'Middle', description: "Grades 6 to 8 · FDE's own tool" },
      high: { title: 'High', description: 'Grades 9 to 12 · FICO form' },
    },
    lf_grade_heading: 'Which grade?',
    lf_grade_label: 'Grade',
    lf_subject_heading: 'Which subject?',
    lf_subject_label: 'Subject',
    lf_continue: 'Continue',
    lf_start: 'Start the visit',
    lesson_line: (g, subjectLabel) => `Grade ${g} · ${subjectLabel}`,
    // /observe: after the class is known, before the recording.
    fde_record_hint: (tool) => `This lesson uses ${TOOL_NAMES.en[tool]}. Record the lesson as usual and send me the recording: the FDE form comes as soon as it lands, and you set every level.`,
    // The message that opens the FDE form.
    form_body: (g, subjectLabel, tool) => `Grade ${g} · ${subjectLabel}. This lesson uses ${TOOL_NAMES.en[tool]}: ${TOOL_HOW.en[tool]}\n\nFill it in while the lesson is fresh. You set every level; the recording stays with the visit.`,
    form_body_live: (g, subjectLabel, tool) => `Grade ${g} · ${subjectLabel}. This lesson uses ${TOOL_NAMES.en[tool]}: ${TOOL_HOW.en[tool]}\n\nFill it in as you watch, and finish before you leave the room. Recording the lesson is optional: if you record it, send the recording here and it stays with the visit.`,
    form_cta: 'Open FDE form',
    // An /observe2 FDE visit's recording, linked to its form.
    recording_saved: (submitted) => (submitted
      ? '🎧 Recording received and kept with this visit. Your FDE form is already submitted.'
      : '🎧 Recording received and kept with this visit. Fill in the FDE form when you are ready: tap *Open FDE form*.'),
    form_not_ready: "The FDE form isn't switched on here yet, so I can't open it. Your recording is saved. Please tell your programme team.",
    form_failed: "I couldn't open the FDE form just now. Please send /observe again in a minute; your visit is saved.",
    gone: "That choice is from an older visit. Send /observe or /observe2 to start a new one.",
    try_again: 'Something went wrong on my side. Please tap your choice again in a minute.',
  },
  ur: {
    class_body: (name) => (name
      ? `*${name}* کا یہ سبق کس جماعت کا ہے؟ جماعت اور مضمون سے مشاہداتی فارم طے ہوتا ہے: جماعت ۶ تا ۸ کے لیے ایف ڈی ای کا اپنا ٹول؛ جماعت ۱ تا ۵ اور ۹ تا ۱۲ کے لیے FICO فارم۔`
      : 'یہ سبق کس جماعت کا ہے؟ جماعت اور مضمون سے مشاہداتی فارم طے ہوتا ہے: جماعت ۶ تا ۸ کے لیے ایف ڈی ای کا اپنا ٹول؛ جماعت ۱ تا ۵ اور ۹ تا ۱۲ کے لیے FICO فارم۔'),
    class_button: 'جماعت چنیں',
    class_section: 'جماعت',
    grade_primary: 'جماعت ۱ تا ۵',
    grade_primary_desc: 'FICO مشاہدہ، جیسے آج ہے',
    grade_row: (g) => `جماعت ${urDigits(g)}`,
    subject_body: (g) => `جماعت ${urDigits(g)}۔ یہ سبق کس مضمون کا ہے؟`,
    subject_button: 'مضمون چنیں',
    subject_section: 'مضمون',
    science_desc: 'جنرل سائنس، فزکس، کیمسٹری، بیالوجی',
    lf_body: (name) => (name
      ? `*${name}* کا یہ سبق کس جماعت کا ہے؟ *جماعت چنیں* دبائیں: جماعت اور مضمون سے مشاہداتی فارم طے ہوتا ہے۔`
      : 'یہ سبق کس جماعت کا ہے؟ *جماعت چنیں* دبائیں: جماعت اور مضمون سے مشاہداتی فارم طے ہوتا ہے۔'),
    lf_cta: 'جماعت چنیں',
    lf_class_heading: (name) => (name ? `${name} کا یہ سبق کس جماعت کا ہے؟` : 'یہ سبق کس جماعت کا ہے؟'),
    lf_class_note: 'جماعت اور مضمون سے مشاہداتی فارم طے ہوتا ہے۔',
    lf_class_label: 'جماعت',
    lf_bands: {
      primary: { title: 'پرائمری', description: 'جماعت ۱ تا ۵ · FICO فارم' },
      middle: { title: 'مڈل', description: 'جماعت ۶ تا ۸ · ایف ڈی ای کا اپنا ٹول' },
      high: { title: 'ہائی', description: 'جماعت ۹ تا ۱۲ · FICO فارم' },
    },
    lf_grade_heading: 'کون سی جماعت؟',
    lf_grade_label: 'جماعت',
    lf_subject_heading: 'کون سا مضمون؟',
    lf_subject_label: 'مضمون',
    lf_continue: 'آگے',
    lf_start: 'وزٹ شروع کریں',
    lesson_line: (g, subjectLabel) => `جماعت ${urDigits(g)} · ${subjectLabel}`,
    fde_record_hint: (tool) => `اس سبق کے لیے ${TOOL_NAMES.ur[tool]} استعمال ہو گا۔ سبق معمول کے مطابق ریکارڈ کر کے یہاں بھیجیں: ریکارڈنگ آتے ہی ایف ڈی ای فارم آ جائے گا۔ ہر لیول خود طے کریں۔`,
    form_body: (g, subjectLabel, tool) => `جماعت ${urDigits(g)} · ${subjectLabel}۔ اس سبق کے لیے ${TOOL_NAMES.ur[tool]}: ${TOOL_HOW.ur[tool]}\n\nسبق ذہن میں تازہ ہو تو ابھی بھریں۔ ہر لیول خود طے کریں؛ ریکارڈنگ وزٹ کے ساتھ محفوظ رہتی ہے۔`,
    form_body_live: (g, subjectLabel, tool) => `جماعت ${urDigits(g)} · ${subjectLabel}۔ اس سبق کے لیے ${TOOL_NAMES.ur[tool]}: ${TOOL_HOW.ur[tool]}\n\nسبق دیکھتے ہوئے بھریں اور کمرے سے نکلنے سے پہلے مکمل کریں۔ ریکارڈنگ ضروری نہیں: ریکارڈ کریں تو یہاں بھیج دیں، وہ وزٹ کے ساتھ محفوظ رہے گی۔`,
    form_cta: 'FDE فارم کھولیں',
    recording_saved: (submitted) => (submitted
      ? '🎧 ریکارڈنگ مل گئی اور اس وزٹ کے ساتھ محفوظ ہے۔ ایف ڈی ای فارم پہلے ہی جمع ہو چکا ہے۔'
      : '🎧 ریکارڈنگ مل گئی اور اس وزٹ کے ساتھ محفوظ ہے۔ جب تیار ہوں ایف ڈی ای فارم بھریں: *FDE فارم کھولیں* دبائیں۔'),
    form_not_ready: 'ایف ڈی ای فارم ابھی یہاں چالو نہیں، اس لیے نہیں کھل سکا۔ آپ کی ریکارڈنگ محفوظ ہے۔ براہِ کرم اپنی پروگرام ٹیم کو بتائیں۔',
    form_failed: 'ابھی ایف ڈی ای فارم نہیں کھل سکا۔ ایک منٹ بعد دوبارہ ⁦/observe⁩ بھیجیں؛ آپ کا وزٹ محفوظ ہے۔',
    gone: 'یہ انتخاب پرانے وزٹ کا ہے۔ نیا وزٹ شروع کرنے کے لیے ⁦/observe⁩ یا ⁦/observe2⁩ بھیجیں۔',
    try_again: 'میری طرف کوئی مسئلہ ہوا۔ ایک منٹ بعد دوبارہ انتخاب کریں۔',
  },
};

// bd-31ziu8 — the same lines when the observer's grade 6-12 rubric is FICO-S v1.1 (fico_s_coach on, an ICT visit):
// operator 18 Nov, "For 1 to 5, remains the same FICO v6. For 6 onwards all the way to 12, it is going to be FICO-S
// v1.1". Only what differs from the FDE wording; everything else is shared.
const FICO_S = {
  en: {
    class_body: (name) => (name
      ? `Which class is *${name}*'s lesson? The class chooses the observation form: grades 1-5 get the FICO form; grades 6-12 get the FICO 6-12 form.`
      : 'Which class is this lesson? The class chooses the observation form: grades 1-5 get the FICO form; grades 6-12 get the FICO 6-12 form.'),
    grade_primary_desc: 'FICO form, as today',
    lf_class_note: 'The class chooses the observation form.',
    lf_bands: {
      primary: { title: 'Primary', description: 'Grades 1 to 5 · FICO form' },
      middle: { title: 'Middle', description: 'Grades 6 to 8 · FICO 6-12' },
      high: { title: 'High', description: 'Grades 9 to 12 · FICO 6-12' },
    },
    fde_record_hint: () => 'This lesson uses FICO 6-12. Record the lesson as usual and send me the recording: the FICO 6-12 form comes as soon as it lands, and you set every level.',
    form_cta: 'Open FICO 6-12 form',
    recording_saved: (submitted) => (submitted
      ? '🎧 Recording received and kept with this visit. Your FICO 6-12 form is already submitted.'
      : '🎧 Recording received and kept with this visit. Fill in the FICO 6-12 form when you are ready: tap *Open FICO 6-12 form*.'),
    form_not_ready: "The FICO 6-12 form isn't switched on here yet, so I can't open it. Your recording is saved. Please tell your programme team.",
    form_failed: "I couldn't open the FICO 6-12 form just now. Please send /observe again in a minute; your visit is saved.",

    // Queue #184: the form arrives pre-filled by the Digital Coach (fico_s_dc). `starred`: ['E3 Notebooks & …'].
    form_body_dc: (g, subjectLabel, starred = []) => `Grade ${g} · ${subjectLabel}. The NIETE Teaching Assistant has listened to the lesson and filled in the FICO 6-12 form from the recording. Check each level and its evidence: keep it, or change it and say why.${starred.length ? `\n\n★ ${starred.join(', ')}: yours alone. The NIETE Teaching Assistant never scores these; set them from what you saw.` : ''}`,
  },
  ur: {
    class_body: (name) => (name
      ? `*${name}* کا یہ سبق کس جماعت کا ہے؟ جماعت سے مشاہداتی فارم طے ہوتا ہے: جماعت ۱ تا ۵ کے لیے ⁦FICO⁩ فارم؛ جماعت ۶ تا ۱۲ کے لیے ⁦FICO 6-12⁩۔`
      : 'یہ سبق کس جماعت کا ہے؟ جماعت سے مشاہداتی فارم طے ہوتا ہے: جماعت ۱ تا ۵ کے لیے ⁦FICO⁩ فارم؛ جماعت ۶ تا ۱۲ کے لیے ⁦FICO 6-12⁩۔'),
    grade_primary_desc: '⁦FICO⁩ فارم، جیسے آج ہے',
    lf_class_note: 'جماعت سے مشاہداتی فارم طے ہوتا ہے۔',
    lf_bands: {
      primary: { title: 'پرائمری', description: 'جماعت ۱ تا ۵ · ⁦FICO⁩ فارم' },
      middle: { title: 'مڈل', description: 'جماعت ۶ تا ۸ · ⁦FICO 6-12⁩' },
      high: { title: 'ہائی', description: 'جماعت ۹ تا ۱۲ · ⁦FICO 6-12⁩' },
    },
    fde_record_hint: () => 'اس سبق کے لیے ⁦FICO 6-12⁩ استعمال ہو گا۔ سبق معمول کے مطابق ریکارڈ کر کے یہاں بھیجیں: ریکارڈنگ آتے ہی ⁦FICO 6-12⁩ فارم آ جائے گا۔ ہر لیول خود طے کریں۔',
    form_cta: '⁦FICO 6-12⁩ کھولیں',
    recording_saved: (submitted) => (submitted
      ? '🎧 ریکارڈنگ مل گئی اور اس وزٹ کے ساتھ محفوظ ہے۔ ⁦FICO 6-12⁩ فارم پہلے ہی جمع ہو چکا ہے۔'
      : '🎧 ریکارڈنگ مل گئی اور اس وزٹ کے ساتھ محفوظ ہے۔ جب تیار ہوں ⁦FICO 6-12⁩ فارم بھریں: *⁦FICO 6-12⁩ کھولیں* دبائیں۔'),
    form_not_ready: '⁦FICO 6-12⁩ فارم ابھی یہاں چالو نہیں، اس لیے نہیں کھل سکا۔ آپ کی ریکارڈنگ محفوظ ہے۔ براہِ کرم اپنی پروگرام ٹیم کو بتائیں۔',
    form_failed: 'ابھی ⁦FICO 6-12⁩ فارم نہیں کھل سکا۔ ایک منٹ بعد دوبارہ ⁦/observe⁩ بھیجیں؛ آپ کا وزٹ محفوظ ہے۔',

    form_body_dc: (g, subjectLabel, starred = []) => `جماعت ${urDigits(g)} · ${subjectLabel}۔ \u2066NIETE\u2069 ٹیچنگ اسسٹنٹ نے سبق سنا اور ریکارڈنگ سے ⁦FICO 6-12⁩ فارم بھر دیا ہے۔ ہر لیول اور اس کا ثبوت دیکھیں: ٹھیک ہو تو رہنے دیں، ورنہ بدلیں اور وجہ لکھیں۔${starred.length ? `\n\n★ ${starred.map((c) => `\u2066${c}\u2069`).join('، ')}: یہ صرف آپ بھریں گے۔ \u2066NIETE\u2069 ٹیچنگ اسسٹنٹ انہیں کبھی نہیں جانچتی؛ جو آپ نے دیکھا اسی سے لیول دیں۔` : ''}`,
  },
};

/**
 * The lines in a language. `ficoS` (bd-31ziu8): the observer's grade 6-12 rubric is FICO-S v1.1, so the class
 * question and the form's messages name FICO-S, not FDE.
 */
function obs612Strings(lang, { ficoS = false } = {}) {
  const c = clampLanguage(lang);
  const l = STRINGS[c] ? c : 'en';
  return { ...STRINGS[l], ...(ficoS ? FICO_S[l] : {}), subjects: SUBJECT_LABELS[l], tools: TOOL_NAMES[l], lang: l };
}

module.exports = { obs612Strings, STRINGS, FICO_S, SUBJECT_LABELS, TOOL_NAMES, urDigits };
