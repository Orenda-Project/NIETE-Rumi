/**
 * Mock lane: the quiz writer runs on the model its recorded answers were made on (bd-lk7e3f.32.21).
 *
 * The lane finds a recorded answer by a hash of the whole request, the model's name included. The quiz writer's default
 * moved to google/gemini-3.8-flash (Google ends 3.7 on 28 Jan 2027), but its recorded answers are 3.7's. An answer is
 * only ever a real one (fixtures/cassettes/README.md), so they are not relabelled: the lane's settings name 3.7 for this
 * job, and every quiz scenario replays as before. Whoever records the quizzes again changes that line with them; this
 * test fails until the two agree.
 *
 * Red-first: fails without the line, because the lane would then ask for the default and find no recording.
 */
const fs = require('fs');
const path = require('path');

const REPO = path.resolve(__dirname, '..', '..');
const CASSETTES = path.join(REPO, '.claude', 'qa', 'fixtures', 'cassettes');

/** The models the quiz writer's own prompts were recorded on. The child-level quiz makers share its call. */
function recordedQuizModels() {
  const models = new Map();
  for (const f of fs.readdirSync(CASSETTES)) {
    if (!f.startsWith('llm-')) continue;
    const { request } = JSON.parse(fs.readFileSync(path.join(CASSETTES, f), 'utf8'));
    const content = request && request.messages && request.messages[0] && request.messages[0].content;
    if (typeof content !== 'string' || !/^You are (writing|FIXING) a short WhatsApp quiz /.test(content)) continue;
    models.set(request.model, (models.get(request.model) || 0) + 1);
  }
  return models;
}

test('the lane names the model its quiz answers were recorded on', () => {
  const recorded = recordedQuizModels();
  expect(recorded.size).toBeGreaterThan(0);
  const lane = fs.readFileSync(path.join(REPO, '.claude', 'qa', 'config', 'local-lane.env'), 'utf8');
  const named = (/^TRANSCRIPT_QUIZ_MODEL=(\S+)$/m.exec(lane) || [])[1]
    || require('../../bot/shared/config/model-registry').JOBS['quiz.transcript'].default;
  expect([...recorded.keys()]).toContain(named);
  // The newest recordings win: an old model may still have answers in the library, never most of them.
  expect(recorded.get(named)).toBe(Math.max(...recorded.values()));
});
