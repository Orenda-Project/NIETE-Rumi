'use strict';
/**
 * queue #492 (TDE v2 part 4) — the three teacher messages of the Teacher Development Engine, as WhatsApp templates.
 * DRAFT WORDING: the operator owns it. Nothing here is submitted to Meta; the sender refuses any name that is not on the
 * tde_messages switch's approved list (messages/tde-messages.service.js). Edit the wording here, bump the name to _v2, then submit.
 *
 * ONE definition, read by the sender and by whoever submits the templates, so the approved body and the parameters we fill cannot drift
 * (the weekly-usage.template.js precedent). Keys are META language codes (`en_US`, not `en`). NEVER delete-and-recreate a name: bump to _v2.
 * Urdu is gender-neutral: no verb that agrees with the reader (imperatives and the passive only), and the skill is the subject.
 *
 * Parameters, in order (all single-line text: Meta rejects newlines and runs of 4+ spaces in a parameter):
 *   tde_focus_start_v1  {{1}} first name · {{2}} the skill's name · {{3}} the journey (per-skill text, config row messages.journey.<code>)
 *   tde_week_end_v1     {{1}} first name · {{2}} the week (14–18 Dec) · {{3}} what happened (observations, visits, training) · {{4}} focus progress in words
 *   tde_focus_close_v1  {{1}} first name · {{2}} the skill's name · {{3}} what the work came to · {{4}} what comes next
 * Never a band, a level or a score in a message (the operator's rule, 16 Dec).
 */

const TEMPLATES = {
  focus_start: {
    name: 'tde_focus_start_v1',
    bodies: {
      en_US:
        'Assalam o Alaikum {{1}}!\n\nRumi has chosen a new skill for you to build: {{2}}.\n\n'
        + 'How we will build it together: {{3}}\n\n'
        + 'There is nothing extra to do. Keep sending your class recordings and Rumi will show you how you are growing.',
      ur:
        'السلام علیکم {{1}}!\n\nRumi نے آپ کے لیے مہارت چنی ہے: {{2}}۔\n\n'
        + 'ہم اسے مل کر کیسے بڑھائیں گے: {{3}}\n\n'
        + 'کوئی اضافی کام نہیں ہے۔ اپنی کلاس کی ریکارڈنگز بھیجتے رہیں، Rumi آپ کو آپ کی پیش رفت دکھاتا رہے گا۔',
    },
    examples: {
      en_US: ['Ayesha', 'Children Questioning', 'First we listen for the questions children ask, then we try one new question a day.'],
      ur: ['عائشہ', 'Children Questioning', 'پہلے ہم بچوں کے سوالات سنتے ہیں، پھر روز ایک نیا سوال آزماتے ہیں۔'],
    },
  },
  week_end: {
    name: 'tde_week_end_v1',
    bodies: {
      en_US:
        'Assalam o Alaikum {{1}}!\n\nYour week with Rumi ({{2}}):\n\n{{3}}\n\n{{4}}\n\n'
        + 'Thank you for your teaching this week. Reply here any time for a lesson plan or to send a class recording.',
      ur:
        'السلام علیکم {{1}}!\n\nRumi کے ساتھ آپ کا ہفتہ ({{2}}):\n\n{{3}}\n\n{{4}}\n\n'
        + 'اس ہفتے کی تدریس کا شکریہ۔ سبق کا منصوبہ لینے یا کلاس ریکارڈنگ بھیجنے کے لیے کسی بھی وقت یہاں جواب دیں۔',
    },
    examples: {
      en_US: ['Ayesha', '14–18 Dec', 'Classroom coaching reports: 2. Coach visits: 1.', 'Children Questioning: you are moving up, keep going.'],
      ur: ['عائشہ', '14 تا 18 دسمبر', 'کلاس کوچنگ رپورٹس: ۲۔ کوچ کے دورے: ۱۔', 'Children Questioning: پیش رفت جاری ہے، لگے رہیں۔'],
    },
  },
  focus_close: {
    name: 'tde_focus_close_v1',
    bodies: {
      en_US:
        'Assalam o Alaikum {{1}}!\n\nYour work on {{2}} has come to a close. {{3}}\n\n{{4}}\n\n'
        + 'Thank you for the effort you put in.',
      ur:
        'السلام علیکم {{1}}!\n\n{{2}} پر آپ کا کام مکمل ہو گیا ہے۔ {{3}}\n\n{{4}}\n\n'
        + 'آپ کی محنت کا شکریہ۔',
    },
    examples: {
      en_US: ['Ayesha', 'Children Questioning', 'In 23 days, with 4 observations, you moved up.', 'Your next skill is Wait Time.'],
      ur: ['عائشہ', 'Children Questioning', '۲۳ دنوں اور ۴ مشاہدوں میں پیش رفت ہوئی۔', 'آپ کی اگلی مہارت Wait Time ہے۔'],
    },
  },
};

const NAMES = [TEMPLATES.focus_start.name, TEMPLATES.week_end.name, TEMPLATES.focus_close.name];

/** The words around the parameters. Teacher-facing text lives here (a designated catalog), not in the composer. */
const URDU_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const PHRASES = {
  en: {
    teacher: 'Teacher',
    digits: (n) => String(n),
    skillName: (skill) => (skill && skill.name_en) || '',
    dc: (n) => `Classroom coaching reports: ${n}`,
    hitl: (n) => `Coach visits: ${n}`,
    training: (n) => `Training modules finished: ${n}`,
    join: '. ',
    end: '.',
    progress: {
      up: (s) => `${s}: you are moving up, keep going.`,
      steady: (s) => `${s}: steady so far, keep going.`,
      flat: (s) => `${s}: still building, your next report will help.`,
      none: (s) => `${s}: Rumi is getting to know your practice, keep sending recordings.`,
      maintenance: () => 'Your skills are steady for now. Rumi keeps watching and will tell you if something new is worth working on.',
    },
    closeResult: {
      cleared: (d, r) => `Over ${d} days, with ${r} observations, you moved up.`,
      rested: (d) => `After ${d} days we are pausing it for now. Your coach has your progress.`,
    },
    next: (s) => `Your next skill is ${s}.`,
    nextNone: 'Your skills are steady for now. Rumi keeps watching.',
  },
  ur: {
    teacher: 'استاد',
    digits: (n) => String(n).replace(/[0-9]/g, (c) => URDU_DIGITS[Number(c)]), // Urdu prose carries Urdu digits (language-protocol §9)
    skillName: (skill) => (skill && (skill.name_ur || skill.name_en)) || '', // a skill with no Urdu name keeps its English one
    dc: (n) => `کلاس کوچنگ رپورٹس: ${n}`,
    hitl: (n) => `کوچ کے دورے: ${n}`,
    training: (n) => `مکمل کیے گئے تربیتی ماڈیول: ${n}`,
    join: '۔ ',
    end: '۔',
    progress: {
      up: (s) => `${s}: پیش رفت جاری ہے، لگے رہیں۔`,
      steady: (s) => `${s}: اب تک مستحکم ہے، لگے رہیں۔`,
      flat: (s) => `${s}: ابھی بنایا جا رہا ہے، اگلی رپورٹ مدد کرے گی۔`,
      none: (s) => `${s}: Rumi آپ کی تدریس کو سمجھ رہا ہے، ریکارڈنگز بھیجتے رہیں۔`,
      maintenance: () => 'آپ کی مہارتیں فی الحال مستحکم ہیں۔ Rumi نظر رکھتا ہے اور کوئی نئی بات ہو تو بتائے گا۔',
    },
    closeResult: {
      cleared: (d, r) => `${d} دنوں اور ${r} مشاہدوں میں پیش رفت ہوئی۔`,
      rested: (d) => `${d} دنوں کے بعد اسے فی الحال روکا جا رہا ہے۔ آپ کے کوچ کے پاس آپ کی پیش رفت ہے۔`,
    },
    next: (s) => `آپ کی اگلی مہارت ${s} ہے۔`,
    nextNone: 'آپ کی مہارتیں فی الحال مستحکم ہیں۔ Rumi نظر رکھتا ہے۔',
  },
};

module.exports = { TEMPLATES, NAMES, PHRASES };
