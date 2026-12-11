'use strict';
/**
 * bd-d2bdah — the two routers hand the invite messages to school-invite.chat, in the right place. Source-level pins (the
 * routers are too large to boot in a unit test): the join/invite hook comes AFTER `turn.user = user;` (the join needs an
 * account) and BEFORE the reminder-stop and every later door; the button branch sits ahead of the other button chains.
 */
const fs = require('fs');
const path = require('path');
const read = (rel) => fs.readFileSync(path.join(__dirname, '../..', rel), 'utf8');

test('W1: text router — JOIN / /invite are tried right after turn.user is set', () => {
  const src = read('bot/shared/handlers/text-message.handler.js');
  const user = src.indexOf('turn.user = user;');
  const hook = src.indexOf("require('../services/schools/school-invite.chat')");
  // The next door after ours: the quiz-reminder STOP where that feature exists, else the /feedback intake.
  const next = src.indexOf("require('../services/nudges/reminder-stop')");
  const stop = next > 0 ? next : src.indexOf("require('../services/feedback/whatsapp-feedback-intake.service')");
  expect(user).toBeGreaterThan(0);
  expect(hook).toBeGreaterThan(user);
  expect(stop).toBeGreaterThan(hook);
  expect(src.slice(hook - 400, hook + 700)).toMatch(/tryJoinText[\s\S]*typingController\.stop\(\);\s*return;/);
});

test('W2: button router — sjoin_ ids go to handleJoinButton before the other chains', () => {
  const src = read('bot/whatsapp-bot.js');
  const branch = src.indexOf("buttonId.startsWith('sjoin_')");
  expect(branch).toBeGreaterThan(0);
  expect(src.indexOf("buttonId.startsWith('da_')")).toBeGreaterThan(branch);
  expect(src.slice(branch, branch + 600)).toContain('handleJoinButton');
});

test('W3: completion — the creator offer is called from handleRegistrationFlow, after the welcome', () => {
  const src = read('bot/shared/handlers/flow-response.handler.js');
  const welcome = src.indexOf('await sendRegistrationWelcome({ userId, phoneNumber');
  const offer = src.indexOf('offerIfCreator');
  expect(welcome).toBeGreaterThan(0);
  expect(offer).toBeGreaterThan(welcome);
});

test('W4: the ids the buttons use are the ids the handler reads', () => {
  const chat = read('bot/shared/services/schools/school-invite.chat.js');
  expect(chat).toContain("'sjoin_yes:'");
  expect(chat).toContain("'sjoin_no'");
});
