'use strict';
/**
 * bd-jphyet (queue #474) — the coach app's pre-visit brief, from the bot.
 *
 * The brief is built where the WhatsApp Flow's BRIEF screen builds it (LeaderSource.buildBrief + buildBriefViewModel),
 * not re-derived here: the portal cannot load the bot's supabase config (see training-bands.service.js), and a second
 * builder is how the two surfaces would drift. This is only the HTTP hop: POST /api/internal/observe/brief.
 * A transport failure THROWS; the route turns it into a 502 and the page shows no card (never a guessed one).
 */
const axios = require('axios');

const TIMEOUT_MS = 12_000;

async function getBrief({ leaderUserId, teacherExtId, schoolExtId }) {
  const baseUrl = (process.env.MAIN_BOT_URL || '').replace(/\/$/, '');
  const apiKey = process.env.INTERNAL_API_KEY || '';
  if (!baseUrl || !apiKey) throw new Error('Brief API is not configured (MAIN_BOT_URL / INTERNAL_API_KEY)');
  const res = await axios.post(`${baseUrl}/api/internal/observe/brief`, { leaderUserId, teacherExtId, schoolExtId }, {
    headers: { 'x-api-key': apiKey, 'Content-Type': 'application/json' },
    timeout: TIMEOUT_MS,
  });
  const data = res && res.data;
  if (!data || data.success !== true || !data.brief) throw new Error('Brief API returned failure');
  return data.brief;
}

module.exports = { getBrief };
