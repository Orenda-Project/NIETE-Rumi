#!/usr/bin/env node
'use strict';
/* Red-first (bd-kbo9h0.31.22): the pure judges niete_coaching_signals.cjs reads the mock Graph API with.
 * A reaction, a typing indicator and a reply are told apart by the signal log (mock-graph-api.js signalLog) and the
 * outbox; these checks pin how a tap's acknowledgement is judged, so a driver cannot pass on the wrong message's 🙏.
 *   node .claude/qa/shared/test_niete_coaching_signals.js
 */
const assert = require('assert');
const M = require('./niete_coaching_signals.cjs');

const item = (seq, type, txt, buttons) => ({ seq, to: '923001', type, txt,
  raw: buttons ? { interactive: { type: 'button', action: { buttons: buttons.map(([id, title]) => ({ type: 'reply', reply: { id, title } })) } } } : {} });

// buttonsOf / findButton: ids are read off the raw send, newest card first
const survey = item(7, 'interactive.button', 'What do you think of this report?', [['coaching_fb_yes_S1', 'Accurate'], ['coaching_fb_no_S1', 'Not accurate']]);
const card = item(9, 'interactive.button', 'Will you commit?', [['card_yes_S1', "Yes, I'll try!"], ['card_later_S1', 'Maybe later'], ['card_no_S1', 'Not for me']]);
assert.deepStrictEqual(M.buttonsOf(survey).map((b) => b.id), ['coaching_fb_yes_S1', 'coaching_fb_no_S1']);
assert.deepStrictEqual(M.buttonsOf(item(1, 'text', 'hi')), []);
const f = M.findButton([survey, card], /^card_later_/);
assert.strictEqual(f.item.seq, 9); assert.strictEqual(f.title, 'Maybe later');
assert.strictEqual(M.findButton([survey], /^card_/), null);

// judgeAck: the reaction must be ON the tap, typing on the tap must not come before it, and no reply may follow
const sigs = [
  { n: 4, kind: 'read', message_id: 'wamid.tap' },
  { n: 5, kind: 'reaction', message_id: 'wamid.other', emoji: '🙏' },
  { n: 6, kind: 'reaction', message_id: 'wamid.tap', emoji: '🙏' },
];
let j = M.judgeAck({ sigs, messageId: 'wamid.tap', emoji: '🙏', replies: [] });
assert.strictEqual(j.ok, true, JSON.stringify(j));
j = M.judgeAck({ sigs: sigs.filter((s) => s.n !== 6), messageId: 'wamid.tap', emoji: '🙏', replies: [] });
assert.strictEqual(j.ok, false, 'a 🙏 on another message is not the tap\'s');
j = M.judgeAck({ sigs: [{ n: 3, kind: 'typing', message_id: 'wamid.tap' }, ...sigs], messageId: 'wamid.tap', emoji: '🙏', replies: [] });
assert.strictEqual(j.ok, false, 'typing before the reaction fails'); assert.strictEqual(j.typingFirst, true);
j = M.judgeAck({ sigs, messageId: 'wamid.tap', emoji: '🙏', replies: [item(10, 'text', 'Thank you.')] });
assert.strictEqual(j.ok, false, 'a reply message fails');
j = M.judgeAck({ sigs, messageId: 'wamid.tap', emoji: '✅', replies: [] });
assert.strictEqual(j.ok, false, 'the wrong emoji fails');

// every inbound message first gets the webhook's receipt 👍; the acknowledgement REPLACES it — WhatsApp shows the last
j = M.judgeAck({ sigs: [{ n: 2, kind: 'reaction', message_id: 'wamid.tap', emoji: '👍' }, ...sigs], messageId: 'wamid.tap', emoji: '🙏', replies: [] });
assert.strictEqual(j.ok, true, 'the receipt 👍 before the 🙏 is not the acknowledgement: ' + JSON.stringify(j));
assert.deepStrictEqual(j.reactions, ['👍', '🙏']);
j = M.judgeAck({ sigs: [{ n: 2, kind: 'reaction', message_id: 'wamid.tap', emoji: '👍' }], messageId: 'wamid.tap', emoji: '🙏', replies: [] });
assert.strictEqual(j.ok, false, 'only the receipt 👍 is no acknowledgement');

// unrelated: the transcript quiz offer an answered survey brings forward is not a reply to the tap
assert.strictEqual(M.isUnprompted(item(11, 'interactive.button', 'Would you like me to make a quiz for your class from this lesson?')), true);
assert.strictEqual(M.isUnprompted(item(12, 'text', 'Thank you.')), false);

// reflective question: the first voice note or question after Step 3/5
const rows = [item(1, 'text', '🔄 Step 2/5: Analyzing'), item(2, 'text', '🔄 Step 3/5: Let\'s reflect'), { seq: 3, type: 'audio', txt: '' }];
assert.strictEqual(M.reflectiveOf(rows).seq, 3);
assert.strictEqual(M.reflectiveOf(rows.slice(0, 2)), null);
assert.strictEqual(M.reflectiveOf([item(2, 'text', '🔄 Step 3/5'), item(4, 'text', 'What did you notice when the quiet students answered?')]).seq, 4);

// captionLines: the report caption's auto-complete line, counted
assert.strictEqual(M.autoCompleteLines("📋 Your coaching report\nℹ️ The reflective conversation wasn't finished, so this report is based on your classroom audio.").length, 1);
assert.strictEqual(M.autoCompleteLines('📋 Your coaching report').length, 0);
console.log('PASS test_niete_coaching_signals (buttons, acks, reflective question, caption line)');
