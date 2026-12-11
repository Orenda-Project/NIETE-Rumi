'use strict';
/**
 * The peer invite (bd-d2bdah). A teacher who added her school gets a message she forwards herself:
 *
 *     https://wa.me/?text=<"Ayesha invited you to NIETE… Join Al Huda School (Nilore): https://wa.me/<bot>?text=JOIN%20K7QM2X">
 *
 * A colleague who taps it sends "JOIN K7QM2X" to the bot; the bot asks "is this your school?" and a Yes lands her on that
 * school (users.school_id + region) and shortens her registration to name + classes. The bot never messages a third party:
 * the only messages it sends are replies to someone who wrote to it first.
 *
 *   getOrCreateInvite  one live code per inviter and school: 30 days, 40 uses, revocable
 *   check / join       the rules: expiry, revoked, full, at most 3 redemptions per phone per day, school still real
 *   shareUrl           the wa.me link she forwards (null when the bot's number is not configured: never a wrong link)
 *   parseJoinText      "JOIN K7QM2X" in any case; nothing else
 */
const supabase = require('../../config/supabase');
const { logToFile } = require('../../utils/logger');
const { resolveUx, clampLanguage } = require('../../config/ux-strings');

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';           // no 0 O 1 I: nothing to misread on a forwarded message
const CODE_LENGTH = 6;
const TTL_MS = 30 * 24 * 3600 * 1000;
const MAX_USES = 40;
const MAX_JOINS_PER_PHONE_PER_DAY = 3;
const DAY_MS = 24 * 3600 * 1000;
const GB_REGION = 'Gilgit-Baltistan';
const SCHOOL_COLUMNS = 'id, name, region, district, is_active, is_probable_test, merged_into_id, source_system';
const JOIN_RE = /^\s*join[\s:_-]*([a-z0-9]{6})\s*$/i;

function generateCode() {
  let s = '';
  for (let i = 0; i < CODE_LENGTH; i += 1) s += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  return s;
}

/** "JOIN K7QM2X" → "K7QM2X"; anything that is not exactly that → null. */
function parseJoinText(text) {
  const m = JOIN_RE.exec(String(text == null ? '' : text));
  if (!m) return null;
  const code = m[1].toUpperCase();
  return [...code].every((c) => ALPHABET.includes(c)) ? code : null;
}

const firstName = (s) => String(s || '').trim().split(/\s+/)[0] || '';
const areaLabelOf = (school) => (school.region === GB_REGION && school.district ? `GB · ${school.district}` : school.region || '');
// A school a test number added is marked is_probable_test but is still joinable by whoever holds its code: only its
// creator can mint one, and only a test number's creator would hand it to anyone. A roster row flagged as a test is not.
const pickable = (s) => Boolean(s && s.name && s.is_active !== false && !s.merged_into_id
  && (s.is_probable_test !== true || s.source_system === 'teacher_created'));

async function readSchool(id) {
  const { data, error } = await supabase.from('schools').select(SCHOOL_COLUMNS).eq('id', id).maybeSingle();
  if (error) throw new Error(error.message || 'schools read failed');
  return pickable(data) ? data : null;
}

/** The inviter's live code for this school, or a new one. { ok:true, invite } | { ok:false, reason }. Never throws. */
async function getOrCreateInvite({ user, schoolId, now = new Date() } = {}) {
  try {
    if (!user || !user.id || !schoolId) return { ok: false, reason: 'invalid' };
    const school = await readSchool(schoolId);
    if (!school) return { ok: false, reason: 'school_gone' };
    const { data: mine, error } = await supabase.from('school_invites').select('*')
      .eq('inviter_user_id', user.id).eq('school_id', schoolId).is('revoked_at', null).order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    const live = (mine || []).find((r) => new Date(r.expires_at).getTime() > now.getTime());
    if (live) return { ok: true, invite: live, school };
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const row = {
        code: generateCode(), school_id: schoolId, inviter_user_id: user.id,
        expires_at: new Date(now.getTime() + TTL_MS).toISOString(), max_uses: MAX_USES,
      };
      const { data, error: err } = await supabase.from('school_invites').insert(row).select('*').single();
      if (!err) return { ok: true, invite: data, school };
      if (err.code !== '23505') throw new Error(err.message);            // a code collision: draw again
    }
    return { ok: false, reason: 'error' };
  } catch (e) {
    logToFile('⚠️ school invite: could not make a code', { error: e.message }, 'warn');
    return { ok: false, reason: 'error' };
  }
}

/**
 * Whether this phone's user may use this code now.
 * { ok:true, invite, school, areaLabel, inviterName } | { ok:false, reason: invalid|expired|revoked|full|too_many|error }.
 */
async function check({ code, userId, now = new Date() } = {}) {
  try {
    const clean = String(code || '').toUpperCase();
    if (!/^[A-HJ-NP-Z2-9]{6}$/.test(clean)) return { ok: false, reason: 'invalid' };
    const { data: invite, error } = await supabase.from('school_invites').select('*').eq('code', clean).maybeSingle();
    if (error) throw new Error(error.message);
    if (!invite) return { ok: false, reason: 'invalid' };
    if (invite.revoked_at) return { ok: false, reason: 'revoked' };
    if (new Date(invite.expires_at).getTime() <= now.getTime()) return { ok: false, reason: 'expired' };
    const school = await readSchool(invite.school_id);
    if (!school) return { ok: false, reason: 'invalid' };

    const { data: used, error: e2 } = await supabase.from('school_invite_joins').select('id, user_id').eq('invite_id', invite.id);
    if (e2) throw new Error(e2.message);
    const already = (used || []).some((j) => String(j.user_id) === String(userId));
    if (!already && (used || []).length >= invite.max_uses) return { ok: false, reason: 'full' };

    if (!already && userId) {
      const since = new Date(now.getTime() - DAY_MS).toISOString();
      const { data: recent, error: e3 } = await supabase.from('school_invite_joins').select('id').eq('user_id', userId).gte('joined_at', since);
      if (e3) throw new Error(e3.message);
      if ((recent || []).length >= MAX_JOINS_PER_PHONE_PER_DAY) return { ok: false, reason: 'too_many' };
    }
    let inviterName = '';
    const { data: inviter } = await supabase.from('users').select('name').eq('id', invite.inviter_user_id).maybeSingle();
    inviterName = firstName(inviter && inviter.name);
    return { ok: true, invite, school, areaLabel: areaLabelOf(school), inviterName };
  } catch (e) {
    logToFile('⚠️ school invite: check failed', { error: e.message }, 'warn');
    return { ok: false, reason: 'error' };
  }
}

/** She said yes: write her school and sector, record the join once. Safe to repeat. */
async function join({ code, user, now = new Date() } = {}) {
  if (!user || !user.id) return { ok: false, reason: 'error' };
  const c = await check({ code, userId: user.id, now });
  if (!c.ok) return c;
  if (String(c.invite.inviter_user_id) === String(user.id)) return { ok: false, reason: 'own' };
  try {
    const cols = { school_id: c.school.id, region: c.school.region || undefined };
    if (!user.organization) {
      try {
        const owner = await require('../region-registry').organizationForRegion(supabase, c.school.region);
        if (owner) cols.organization = owner;
      } catch (_) { /* the form's own default applies */ }
    }
    const { error } = await supabase.from('users').update(cols).eq('id', user.id);
    if (error) throw new Error(error.message);
    const { error: jerr } = await supabase.from('school_invite_joins').insert({ invite_id: c.invite.id, user_id: user.id });
    if (jerr && jerr.code !== '23505') throw new Error(jerr.message);
    logToFile('🏫 school invite redeemed', { userId: user.id, schoolId: c.school.id, inviteId: c.invite.id });
    return { ok: true, school: c.school, areaLabel: c.areaLabel, inviterName: c.inviterName, invite: c.invite };
  } catch (e) {
    logToFile('⚠️ school invite: join failed', { userId: user.id, error: e.message }, 'warn');
    return { ok: false, reason: 'error' };
  }
}

/** Has she joined a school through an invite? (the registration Flow then skips straight to her classes) */
async function hasJoin(userId) {
  if (!userId) return false;
  try {
    const { data } = await supabase.from('school_invite_joins').select('id').eq('user_id', userId).limit(1);
    return Array.isArray(data) && data.length > 0;
  } catch (_) { return false; }
}

/** This deployment's dialable number. No fallback to another country's bot: unset → null → no link. */
function botNumber() {
  const n = String(process.env.WHATSAPP_BOT_NUMBER || process.env.REFERRAL_BOT_NUMBER || '').replace(/\D/g, '');
  return n || null;
}

/** The link she forwards. null when the bot's number is unknown. */
function shareUrl({ invite, school, areaLabel, inviterName, language }) {
  const bot = botNumber();
  if (!bot || !invite || !school) return null;
  const lang = clampLanguage(language);
  const link = `https://wa.me/${bot}?text=${encodeURIComponent(`JOIN ${invite.code}`)}`;
  const text = resolveUx('schoolInviteText', {
    language: lang,
    params: {
      inviter: inviterName || resolveUx('schoolInviteInviterFallback', { language: lang }),
      school: school.name, area: areaLabel || areaLabelOf(school), link,
    },
  });
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

module.exports = {
  generateCode, parseJoinText, getOrCreateInvite, check, join, hasJoin, shareUrl, botNumber, areaLabelOf,
  TTL_MS, MAX_USES, MAX_JOINS_PER_PHONE_PER_DAY, ALPHABET,
};
