'use strict';
/**
 * Takes people out of log lines: phone numbers, what somebody said or wrote, and names. Used by the bot and its workers
 * (structured-logger.js, logger.js) and by the portal (telemetry.service.js, and its console).
 *
 *   LOG_PRIVACY=on   every line is cleaned before it reaches the console, the log store or the log file
 *   anything else    lines are written as they are
 *
 * An environment variable and not an app_settings row: a logger has to work before the database does, and without it.
 *
 * What a line keeps:
 *   a phone number    ph_ and 12 characters, always the same for one number, so one teacher's lines can still be followed.
 *                     Made with the secret WEB_QUIZ_KID_KEY; without that key it is just [phone], because a plain hash of a
 *                     phone number can be undone by trying every number. To look somebody up: bot/scripts/log-ref.js <number>
 *   words             their length, where the field holds what somebody said or wrote; anywhere else, runs of Urdu, Arabic
 *                     or Hindi words and longer quotations become [12 words]
 *   ids, times, counts, and the sentences our own code writes: as they are
 *
 * No I/O, and nothing but Node's own modules: the portal doesn't install the bot's packages.
 */

const crypto = require('crypto');

const isOn = () => /^(?:on|true)$/i.test(String(process.env.LOG_PRIVACY || '').trim());

/** One number, always the same reference. The domain keeps it apart from the other references made with this key. */
function phoneRef(number) {
  const key = process.env.WEB_QUIZ_KID_KEY || '';
  if (Buffer.byteLength(key) < 32) return '[phone]';
  const digits = String(number).replace(/\D/g, '').replace(/^00/, '').replace(/^0(?=3\d{9}$)/, '92');
  return 'ph_' + crypto.createHmac('sha256', key).update(`log|${digits}`).digest('hex').slice(0, 12);
}

// A Pakistani mobile number, or any number written with a plus.
const PHONE = /(?<![\dA-Za-z])(?:(?:\+92|0092|92|0)[\s-]?3\d{2}[\s-]?\d{7}|\+\d{10,15})(?!\d)/g;
const ID_CARD = /(?<!\d)\d{5}-\d{7}-\d(?!\d)/g;
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const WAMID = /wamid\.([A-Za-z0-9+/_-]{24,}={0,2})/g;
const FOREIGN = /[\u0600-\u06FF\u0750-\u077F\u0900-\u097F\uFB50-\uFDFF\uFE70-\uFEFF]/;
const FOREIGN_RUN = /[\u0600-\u06FF\u0750-\u077F\u0900-\u097F\uFB50-\uFDFF\uFE70-\uFEFF](?:[\s\u200b-\u200f\u2066-\u2069.,!?:؛؟"'“”-]*[\u0600-\u06FF\u0750-\u077F\u0900-\u097F\uFB50-\uFDFF\uFE70-\uFEFF])*/g;
const QUOTED = /(["“«])([^"“”«»]*)(["”»])/g;
const JSON_FIELD = /(\\?")([A-Za-z_][\w-]*)\1(\s*:\s*)\1((?:[^"\\]|\\[^"])*)\1/g; // "key":"value" in a text, also escaped once
// A provider's refusal kept as text: {"error":{…}}. The outage alarms read it, so it is not treated as somebody's words.
const ERROR_BODY = /^\s*[[{]\s*"(?:error|errors|code|status|message|detail)"\s*:/;

const words = (s) => (s.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}'’-]*/gu) || []).length;

/** A WhatsApp message id holds the phone number of the chat in its first bytes; the rest still names the message. */
function withoutNumber(whole, body) {
  const bytes = Buffer.from(body, 'base64').toString('latin1');
  const rest = bytes.replace(/\d{8,15}/, '');
  return rest === bytes ? whole : 'wamid.' + Buffer.from(rest, 'latin1').toString('base64');
}

function cleanText(text) {
  let s = text;
  if (s.includes('wamid.')) s = s.replace(WAMID, withoutNumber);
  if (/\d{7}/.test(s)) s = s.replace(ID_CARD, '[id card]').replace(PHONE, phoneRef);
  if (s.includes('@')) s = s.replace(EMAIL, '[email]');
  if (FOREIGN.test(s)) s = s.replace(FOREIGN_RUN, (run) => `[${words(run)} words]`);
  if (s.includes('"')) {
    s = s.replace(JSON_FIELD, (whole, quote, k, colon, value) => {
      const clean = cleanField(k, value, '');
      return clean === undefined ? whole : `${quote}${k}${quote}${colon}${quote}${clean}${quote}`;
    });
  }
  if (/["“«]/.test(s)) {
    s = s.replace(QUOTED, (whole, open, inside, close, at, all) => (words(inside) < 4 || /:\s*\\?$/.test(all.slice(Math.max(0, at - 4), at))
      ? whole : `${open}[${words(inside)} words]${close}`));
  }
  return s;
}

const lengthOf = (s) => `[${[...s].length} characters]`;
/** What somebody typed or said, for use inside one of our own sentences. */
const said = (text) => (typeof text === 'string' && text && isOn() ? lengthOf(text) : text);

const key = (k) => String(k).replace(/[_-]/g, '').toLowerCase();
const setOf = (list) => new Set(list.split(' '));
// Fields that hold a phone number, whatever country it is from.
const PHONE_FIELD = setOf('phone phonenumber from to recipient recipientid waid sender msisdn parentphone phonenorm');
// Fields that hold what somebody said, wrote or was asked.
const WORDS_FIELD = setOf('textsample transcriptsample transcription transcript transcripttext transcripthead transcriptpreview question answer '
  + 'priorfeedback feedback body caption description title topic response responsetext responsejson usermessage messagetext text quote evidence filename');
const PIECE_OF_TEXT = /(?:preview|excerpt|snippet|sample)$/;
// Fields that hold somebody's name. `name` alone is often a model, a Flow or an error, so only next to a person.
const NAME_FIELD = /^(?!name$)(?:teacher|coach|student|child|kid|father|mother|parent|observer|principal|officer|user|contact|sender|recipient|profile|fo)?(?:first|last|full|display|formatted)?name(?:urdu)?$/;
const PERSON = setOf('profile user users teacher coach student child parent contact contacts observer principal sender');
const DEEPEST = 24;

function cleanField(k, v, parent) {
  const name = key(k);
  if (typeof v === 'string' && v) {
    if (PHONE_FIELD.has(name) && /^\+?\d{10,15}$/.test(v.replace(/[\s-]/g, ''))) return phoneRef(v);
    if (NAME_FIELD.test(name) || (name === 'name' && PERSON.has(parent))) return '[name]';
    if (WORDS_FIELD.has(name) || PIECE_OF_TEXT.test(name)) return ERROR_BODY.test(v) ? cleanText(v) : lengthOf(v);
    if (name === 'ip' && /^[\da-f.:]{3,45}$/i.test(v)) return '[ip]';
  }
  return undefined;
}

function walk(v, parent, depth, above) {
  if (typeof v === 'string') return cleanText(v);
  if (typeof v === 'number') return Number.isInteger(v) && /^923\d{9}$/.test(String(v)) ? phoneRef(v) : v;
  if (!v || typeof v !== 'object' || v instanceof Date || ArrayBuffer.isView(v)) return v;
  if (depth > DEEPEST || above.includes(v)) return '[…]';
  const inside = above.concat([v]);
  if (Array.isArray(v)) return v.map((x) => walk(x, parent, depth + 1, inside));
  const out = v instanceof Error ? Object.create(Object.getPrototypeOf(v)) : {};
  if (v instanceof Error) {
    for (const k of ['name', 'message', 'stack']) if (typeof v[k] === 'string') Object.defineProperty(out, k, { value: cleanText(v[k]), enumerable: false, configurable: true, writable: true });
    if (v.cause !== undefined) Object.defineProperty(out, 'cause', { value: walk(v.cause, '', depth + 1, inside), enumerable: false, configurable: true });
  }
  for (const k of Object.keys(v)) {
    const clean = cleanField(k, v[k], parent);
    out[k] = clean === undefined ? walk(v[k], key(k), depth + 1, inside) : clean;
  }
  return out;
}

/** A log line, or a part of one, without the people in it. What it is given is not changed. */
const clean = (value) => walk(value, '', 0, []);

/** One written log line (JSON text). Off, or if it isn't JSON, the text rules still hold when on. */
function cleanLine(line) {
  if (!isOn()) return line;
  try { return JSON.stringify(clean(JSON.parse(line))) + '\n'; } catch (_) { return cleanText(String(line)); }
}

/** For a program that logs with the plain console (the portal): from here on its lines are cleaned. */
function coverConsole(target = console) {
  if (!isOn()) return;
  for (const method of ['log', 'info', 'warn', 'error', 'debug']) {
    const write = target[method].bind(target);
    target[method] = (...args) => write(...args.map(clean));
  }
}

module.exports = { isOn, clean, cleanText, cleanLine, said, phoneRef, coverConsole };
