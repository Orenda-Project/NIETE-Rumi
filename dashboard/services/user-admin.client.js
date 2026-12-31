/**
 * User management's writes run in the bot (bot/shared/services/user-admin), asked over HTTP: the portal cannot load bot
 * services. Never throws: { status, data }, data null when the bot could not be reached.
 */
const axios = require('axios');

const TIMEOUT_MS = 20_000;

async function userAdmin(action, body) {
  const baseUrl = (process.env.MAIN_BOT_URL || '').replace(/\/$/, '');
  const apiKey = process.env.INTERNAL_API_KEY || '';
  if (!baseUrl || !apiKey) return { status: 503, data: null };
  try {
    const res = await axios.post(`${baseUrl}/api/internal/user-admin/${action}`, body, {
      headers: { 'x-api-key': apiKey, 'Content-Type': 'application/json' }, timeout: TIMEOUT_MS,
    });
    return { status: res.status, data: res.data };
  } catch (error) {
    console.error(`user-admin: ${action} failed:`, error && error.message);
    return { status: (error && error.response && error.response.status) || 502, data: null };
  }
}

module.exports = { userAdmin };
