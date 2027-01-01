#!/usr/bin/env node
'use strict';
/**
 * The reference a phone number has in the logs while LOG_PRIVACY is on, to search the log store with.
 *
 *   node bot/scripts/log-ref.js 03001234567      prints ph_ and 12 characters
 *
 * Needs the WEB_QUIZ_KID_KEY of the service that wrote the lines, so run it there. Reads nothing else and sends nothing.
 */
const { phoneRef } = require('../shared/utils/log-privacy');

const number = process.argv.slice(2).join('');
const stop = (why) => { console.error(why); process.exit(1); };

if (!/^\+?\d{10,15}$/.test(number.replace(/[\s-]/g, ''))) stop('usage: node bot/scripts/log-ref.js <phone number>');
const ref = phoneRef(number);
if (!ref.startsWith('ph_')) stop('WEB_QUIZ_KID_KEY is not set here (at least 32 characters): without it the logs hold only [phone].');
console.log(ref);
