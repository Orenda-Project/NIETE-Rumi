'use strict';
/**
 * What reads the cleaned rows: an emptied chat is no message, and a recording whose lesson was cleaned is still known,
 * but nobody promises its old report.
 */
const mockDb = require('../../bot/tests/helpers/table-double').tableDouble({
  conversations: [
    { id: 1, user_id: 'u', role: 'user', content: '', created_at: '2027-02-01T08:00:00Z' },
    { id: 2, user_id: 'u', role: 'user', content: 'How do I teach fractions?', created_at: '2027-03-10T08:00:00Z' },
  ],
  coaching_sessions: [{ id: 's1', user_id: 'u', audio_hash: 'h', status: 'completed', observation_type: null, created_at: '2027-02-01T08:00:00Z',
    analysis_data: { overall: 78, summary: '' }, report_pdf_url: null, diarization_data: { removed_at: '2027-02-09T22:00:00Z' } }],
});
jest.mock('../../bot/shared/config/supabase', () => mockDb);

const { getConversationHistory } = require('../../bot/shared/database/bot-helpers');
const { searchChats } = require('../../bot/shared/calls/call-tools.repo');
const { findRecentDuplicateSession, resolveDuplicateSubmission } = require('../../bot/shared/services/coaching/audio-hash-cache');
const { getCoachingMessage } = require('../../bot/shared/config/coaching-messages');

test('an emptied chat is not handed to the assistant as a message', async () => {
  expect((await getConversationHistory('u', 10)).map((m) => m.content)).toEqual(['How do I teach fractions?']);
  expect((await searchChats({ userId: 'u' })).map((m) => m.content)).toEqual(['How do I teach fractions?']);
});

const resend = async (duplicate) => {
  const said = []; const sent = []; const saved = [];
  await resolveDuplicateSubmission({ coachingSessionId: 's2', from: 'x', userId: 'u', audioHash: 'h', duplicate }, {
    updateIfNotTerminal: async (id, row) => { saved.push(row); return { applied: true }; }, getLanguage: async () => 'en', getMessage: (key) => key,
    sendMessage: async (_, text) => said.push(text), sendImageFromUrl: async (_, url) => sent.push(url), sendDocumentFromUrl: async (_, url) => sent.push(url) });
  return { said, sent, saved };
};
test('the same recording again, after its lesson was cleaned: the scores are used again, the message does not promise the report', async () => {
  const duplicate = await findRecentDuplicateSession(mockDb, { userId: 'u', audioHash: 'h' });
  expect(duplicate).toMatchObject({ id: 's1', removed_at: '2027-02-09T22:00:00Z' });
  const { said, sent, saved } = await resend(duplicate);
  expect([said, sent]).toEqual([['duplicateRecordingNoReport'], []]);
  expect(saved[0]).toMatchObject({ status: 'completed', analysis_data: { overall: 78 }, duplicate_of_session_id: 's1' });
});
test('before it is cleaned nothing changes: the message, then the report', async () => {
  const { said, sent } = await resend({ id: 's1', analysis_data: {}, report_pdf_url: 'https://x/r.png', removed_at: null });
  expect([said, sent]).toEqual([['duplicateRecording'], ['https://x/r.png']]);
});
test('the new message is there in English and Urdu', () => {
  const en = getCoachingMessage('duplicateRecordingNoReport', 'en'); const ur = getCoachingMessage('duplicateRecordingNoReport', 'ur');
  expect(en).toMatch(/Digital Coaching/);
  expect(ur).toMatch(/ڈیجیٹل کوچنگ/);
  expect(en + ur).not.toMatch(/\bapp\b|ایپ/);
});
