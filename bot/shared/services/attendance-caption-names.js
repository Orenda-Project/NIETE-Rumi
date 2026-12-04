'use strict';
/**
 * Who was away on the day just saved, for the message above the register (bd-zrdvmi.105; ICT Feedback sheet,
 * Attendance row 2: teachers forward that message to the parents' group, and it only carried counts).
 * Pure: roster + records in, names out. Tests: tests/attendance/register-caption-names.test.js.
 */
const { personName } = require('./attendance-write.service');

// A WhatsApp document caption is capped at 1024 characters; the rest of the caption uses about 250.
const MAX_LIST_CHARS = 300;

/** Absent and on-leave names for `date`, in roster order. Records carry student_id or teacher_id. */
function todayNames(people, records, date) {
  const status = new Map();
  for (const r of records || []) {
    if (r.date === date) status.set(r.student_id || r.teacher_id, r.status);
  }
  const pick = (s) => (people || []).filter((p) => status.get(p.id) === s).map(personName);
  return { absent: pick('absent'), leave: pick('leave') };
}

/** "Ali, Sara and 12 more" — never longer than MAX_LIST_CHARS. */
function joinCapped(names) {
  const out = [];
  let len = 0;
  for (let i = 0; i < names.length; i += 1) {
    const add = (out.length ? 2 : 0) + names[i].length;
    if (len + add > MAX_LIST_CHARS) return `${out.join(', ')} and ${names.length - i} more`;
    out.push(names[i]);
    len += add;
  }
  return out.join(', ');
}

/** The caption lines; none when nobody was away or the caller passed no names. */
function nameLines(tally = {}) {
  const lines = [];
  if (tally.absentNames && tally.absentNames.length) lines.push(`Absent today: ${joinCapped(tally.absentNames)}`);
  if (tally.leaveNames && tally.leaveNames.length) lines.push(`On leave today: ${joinCapped(tally.leaveNames)}`);
  return lines;
}

module.exports = { todayNames, nameLines, MAX_LIST_CHARS };
