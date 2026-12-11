'use strict';
/**
 * The chat side of the peer invite (bd-d2bdah): "JOIN <code>" text, the two buttons it asks with, the offer made to a
 * teacher right after she adds her school, and /invite. Every entry returns false when it does not own the message, so
 * the router that calls it carries on exactly as before. All of it sits behind school-create.flags (the same switch as
 * the Flow's add-your-school path). The bot only ever replies to the person who wrote to it: the invite is forwarded
 * by the teacher herself.
 */
const supabase = require('../../config/supabase');
const WhatsAppService = require('../whatsapp.service');
const { logToFile } = require('../../utils/logger');
const { resolveUx, clampLanguage } = require('../../config/ux-strings');
const { isRegistered } = require('../../utils/registration-status');
const Flags = require('./school-create.flags');
const Invite = require('./school-invite.service');

const YES = 'sjoin_yes:';
const NO = 'sjoin_no';
const ux = (key, language, params) => resolveUx(key, { language: clampLanguage(language), params });
const registration = () => require('../registration-invite.service');   // lazy: it pulls the whole WhatsApp send stack
const firstName = (s) => String(s || '').trim().split(/\s+/)[0] || '';

async function say(phone, text) {
  try { await WhatsAppService.sendMessage(phone, text); } catch (e) { logToFile('⚠️ school invite: reply failed', { error: e.message }, 'warn'); }
}

/** A new person's next step after a join that did not happen: the ordinary registration form. */
async function sendForm(user, phone, language, reason) {
  if (isRegistered(user)) return;
  try { await registration().sendRegistrationInvite({ user, phone, language, reason }); } catch (e) {
    logToFile('⚠️ school invite: could not send the form', { error: e.message }, 'warn');
  }
}

const refusal = (reason) => (reason === 'too_many' ? 'schoolJoinTooMany' : 'schoolJoinInvalid');

/**
 * "JOIN K7QM2X": ask "is this your school?". true when this was a join text we answered.
 * Needs her account (a join writes to it); a number with no row yet goes down the normal path and can send it again.
 */
async function tryJoinText({ user, phone, text, language }) {
  const code = Invite.parseJoinText(text);
  if (!code || !user || !user.id) return false;
  if (!(await Flags.enabledFor(phone))) return false;
  const lang = clampLanguage(language || user.preferred_language);
  const c = await Invite.check({ code, userId: user.id });
  if (!c.ok) {
    await say(phone, ux(refusal(c.reason), lang));
    if (c.reason !== 'too_many') await sendForm(user, phone, lang, 'first_greeting');
    return true;
  }
  const body = ux('schoolJoinAsk', lang, {
    inviter: c.inviterName || ux('schoolInviteInviterFallback', lang), school: c.school.name, area: c.areaLabel,
  });
  await WhatsAppService.sendInteractiveButtons(phone, {
    body,
    buttons: [
      { id: `${YES}${code}`, title: ux('schoolJoinYes', lang) },
      { id: NO, title: ux('schoolJoinNo', lang) },
    ],
  });
  return true;
}

/** sjoin_yes:<code> / sjoin_no. true when the id was ours. */
async function handleJoinButton({ user, phone, buttonId, language }) {
  const id = String(buttonId || '');
  const lang = clampLanguage(language || (user && user.preferred_language));
  if (id === NO) {
    if (!user) return true;
    if (isRegistered(user)) await say(phone, ux('schoolJoinNoAck', lang));
    else await sendForm(user, phone, lang, 'first_greeting');
    return true;
  }
  const m = /^sjoin_yes:([A-Z0-9]{6})$/.exec(id);
  if (!m) return false;
  if (!user || !user.id) return true;
  const r = await Invite.join({ code: m[1], user });
  if (!r.ok) {
    await say(phone, ux(refusal(r.reason), lang));
    return true;
  }
  if (isRegistered(user)) {
    await say(phone, ux('schoolJoinedRegistered', lang, { school: r.school.name, area: r.areaLabel }));
  } else {
    await sendForm(user, phone, lang, 'school_join');
  }
  return true;
}

/** The link button a teacher forwards. body: the schoolInviteAdded line right after she added her school, else the share line. */
async function sendInviteLink({ userId, phone, language, schoolId, justAdded }) {
  const lang = clampLanguage(language);
  const made = await Invite.getOrCreateInvite({ user: { id: userId }, schoolId });
  if (!made.ok) return false;
  let name = '';
  try {
    const { data } = await supabase.from('users').select('name').eq('id', userId).maybeSingle();
    name = firstName(data && data.name);
  } catch (_) { /* the fallback name is used */ }
  const areaLabel = Invite.areaLabelOf(made.school);
  const url = Invite.shareUrl({ invite: made.invite, school: made.school, areaLabel, inviterName: name, language: lang });
  if (!url) {
    logToFile('⚠️ school invite: no share link (bot number not configured) — offer not sent', { userId }, 'warn');
    return false;
  }
  const body = ux(justAdded ? 'schoolInviteAdded' : 'schoolInviteShareBody', lang, { school: made.school.name, area: areaLabel });
  return (await WhatsAppService.sendCtaUrl(phone, { body, buttonText: ux('schoolInviteButton', lang), url })) !== false;
}

/** Right after she created her school: one message to HER with the link to forward. Never throws. */
async function offerAfterRegistration({ userId, phone, language, schoolId }) {
  try { return await sendInviteLink({ userId, phone, language, schoolId, justAdded: true }); } catch (e) {
    logToFile('⚠️ school invite: offer failed', { userId, error: e.message }, 'warn');
    return false;
  }
}

/**
 * The registration Flow's completion says she created a school. The payload is the phone's word: the database must agree
 * (the school's created_by_user_id is her) before anything is sent. Never throws.
 */
async function offerIfCreator({ userId, phone, language, claimedSchoolId }) {
  try {
    const id = String(claimedSchoolId || '').trim();
    if (!id || !userId || !(await Flags.enabledFor(phone))) return false;
    const { data } = await supabase.from('schools').select('id').eq('id', id).eq('created_by_user_id', userId).maybeSingle();
    if (!data) return false;
    return await offerAfterRegistration({ userId, phone, language, schoolId: data.id });
  } catch (e) {
    logToFile('⚠️ school invite: creator offer failed', { userId, error: e.message }, 'warn');
    return false;
  }
}

/** /invite: the same link, any time. false when the switch is off for her (the command is then unknown, as today). */
async function handleInviteCommand({ user, phone, language }) {
  if (!user || !user.id || !(await Flags.enabledFor(phone))) return false;
  const lang = clampLanguage(language || user.preferred_language);
  if (!user.school_id) { await say(phone, ux('schoolInviteNone', lang)); return true; }
  try {
    const ok = await sendInviteLink({ userId: user.id, phone, language: lang, schoolId: user.school_id, justAdded: false });
    if (!ok) await say(phone, ux('schoolInviteNone', lang));
  } catch (e) {
    logToFile('⚠️ school invite: /invite failed', { userId: user.id, error: e.message }, 'warn');
    await say(phone, ux('schoolInviteNone', lang));
  }
  return true;
}

module.exports = { tryJoinText, handleJoinButton, offerAfterRegistration, offerIfCreator, handleInviteCommand };
