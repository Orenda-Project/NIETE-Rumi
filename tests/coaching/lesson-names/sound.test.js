'use strict';
/**
 * The sound key: a name typed in English letters on a class list must meet the same name in Urdu script in the lesson.
 * All names here are common made-up examples.
 */
const { meets, index, sameLatin } = require('../../../bot/shared/services/coaching/lesson-names/sound');

const met = (ur, la) => meets(ur, index([la])).length > 0;

describe('a name on the class list meets the same name in the lesson', () => {
  test.each([
    ['عائشہ', 'Ayesha'], ['عائشہ', 'Aisha'], ['فاطمہ', 'Fatima'], ['فاطمہ', 'Fatimah'], ['زینب', 'Zainab'], ['حفصہ', 'Hafsa'],
    ['احمد', 'Ahmed'], ['علی', 'Ali'], ['عمر', 'Umer'], ['عثمان', 'Usman'], ['مریم', 'Mariam'], ['خدیجہ', 'Khadija'],
    ['حسن', 'Hassan'], ['حسین', 'Hussain'], ['نور', 'Noor'], ['ایمان', 'Eman'], ['عبداللہ', 'Abdullah'], ['ابراہیم', 'Ibrahim'],
    ['یوسف', 'Yousaf'], ['زوہیب', 'Zohaib'], ['ماہنور', 'Mahnoor'], ['ارسلان', 'Arslan'], ['طلحہ', 'Talha'], ['حمزہ', 'Hamza'],
    ['وقاص', 'Waqas'], ['ولید', 'Waleed'], ['شایان', 'Shayan'], ['عنایہ', 'Anaya'], ['حورین', 'Hoorain'], ['لائبہ', 'Laiba'],
    ['جویریہ', 'Javeria'], ['آسیہ', 'Asia'], ['رابعہ', 'Rabia'], ['سبحان', 'Subhan'], ['اسحاق', 'Ishaq'], ['ہانیہ', 'Hania'],
  ])('%s is %s', (ur, la) => expect(met(ur, la)).toBe(true));

  test.each([
    ['کتاب', 'Hafsa'], ['پانی', 'Paniz'], ['سبق', 'Saba'], ['ہاتھ', 'Hatim'], ['بات', 'Bilal'], ['کام', 'Kamil'], ['نام', 'Noman'],
    ['گھر', 'Gohar'], ['سال', 'Saleem'], ['رات', 'Rida'], ['دن', 'Danish'], ['علم', 'Aleem'], ['مثال', 'Misbah'], ['سوال', 'Sohail'],
    ['جواب', 'Jawad'], ['استاد', 'Asad'], ['وقت', 'Waqas'], ['زمین', 'Zaman'],
  ])('%s is not %s', (ur, la) => expect(met(ur, la)).toBe(false));
});

describe('two English spellings of one name', () => {
  test.each([['Ayesha', 'Aisha'], ['Ayesha', 'Aysha'], ['Zainab', 'Zaynab'], ['Hussain', 'Hussein'], ['Maryam', 'Mariam'], ['Umar', 'Umer'], ['Ali', 'ali']])(
    '%s and %s', (a, b) => expect(sameLatin(a, b)).toBe(true));
  test.each([['Please', 'Plaza'], ['Sara', 'Sir'], ['Hamid', 'Ahmed'], ['Ali', 'Ayla']])('%s and %s are two names', (a, b) => expect(sameLatin(a, b)).toBe(false));
});

test('empty and odd input meets nothing', () => {
  expect(meets('', index(['Ali']))).toEqual([]);
  expect(meets('علی', index([]))).toEqual([]);
  expect(meets('123', index(['Ali', '', '--']))).toEqual([]);
});
