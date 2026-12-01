'use strict';
/**
 * bd-ehz254.23 — a quiz pass refused by ONE upstream provider for its location is asked again without that provider.
 *
 * Prod niete-logs, 23 and 30 Nov: 4 transcript/LP quizzes failed at once on `400 Provider returned error`,
 * provider "Google AI Studio", raw "User location is not supported for the API use." (FAILED_PRECONDITION).
 * quiz.transcript's fallback is the same model, so the client never falls back, and completeJson retried only
 * EMPTY/TRUNCATED/BAD_JSON. The same quiz asked again 15 minutes later was made: OpenRouter had other providers.
 *
 * The real completeJson runs; only the model client (the network boundary) is mocked.
 */

const mockCreate = jest.fn();
jest.mock('../../bot/shared/services/llm-client', () => ({
  getClientForModel: jest.fn((model) => ({
    client: { chat: { completions: { create: (...a) => mockCreate(...a) } } },
    model,
  })),
}));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn() }));

const { completeJson } = require('../../bot/shared/services/quiz/transcript-quiz-llm');

const reply = (content) => ({ choices: [{ message: { content }, finish_reason: 'stop' }], usage: { cost: 0.001 } });
const providerError = (raw, provider = 'Google AI Studio') => {
  const err = new Error('400 Provider returned error');
  err.status = 400;
  err.error = { message: 'Provider returned error', code: 400, metadata: { provider_name: provider, raw } };
  return err;
};
const LOCATION = '{\n  "error": {\n    "code": 400,\n    "message": "User location is not supported for the API use.",\n    "status": "FAILED_PRECONDITION"\n  }\n}\n';

beforeEach(() => mockCreate.mockReset());

describe('completeJson: a provider that refuses for location', () => {
  test('is retried once without that provider, and the second reply is used', async () => {
    mockCreate
      .mockRejectedValueOnce(providerError(LOCATION))
      .mockResolvedValueOnce(reply('{"topic":"Road signs"}'));
    const out = await completeJson({ prompt: 'p', label: 'transcript_quiz.digest' });
    expect(out.json.topic).toBe('Road signs');
    expect(mockCreate).toHaveBeenCalledTimes(2);
    expect(mockCreate.mock.calls[0][0].provider).toBeUndefined();
    expect(mockCreate.mock.calls[1][0].provider).toEqual({ ignore: ['Google AI Studio'] });
  });

  test('a second refusal throws the provider error, not a retry error', async () => {
    const first = providerError(LOCATION);
    mockCreate.mockRejectedValueOnce(first).mockRejectedValueOnce(providerError(LOCATION));
    await expect(completeJson({ prompt: 'p' })).rejects.toMatchObject({ status: 400 });
    expect(mockCreate).toHaveBeenCalledTimes(2);
  });

  test('any other 400 still throws at once', async () => {
    mockCreate.mockRejectedValueOnce(providerError('{"error":{"message":"Invalid JSON payload"}}'));
    await expect(completeJson({ prompt: 'p' })).rejects.toMatchObject({ status: 400 });
    expect(mockCreate).toHaveBeenCalledTimes(1);
  });

  test('a location refusal with no provider name throws at once (nothing to route around)', async () => {
    const err = providerError(LOCATION, undefined);
    delete err.error.metadata.provider_name;
    mockCreate.mockRejectedValueOnce(err);
    await expect(completeJson({ prompt: 'p' })).rejects.toMatchObject({ status: 400 });
    expect(mockCreate).toHaveBeenCalledTimes(1);
  });
});
