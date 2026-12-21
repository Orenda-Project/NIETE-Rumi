/**
 * Marking a quick-check answer on the phone, when the server sent the question's key
 * (training_quiz_phone_marking). The same rule as the bot's paper marking
 * (bot/shared/services/training/paper-marking.service.js), copied because the page cannot call it:
 *   - a key with a comma is a pick-all question, marked by SET equality (order, spaces and repeats ignored);
 *   - any other key is marked by trimmed string equality;
 *   - an empty answer is always wrong.
 * This verdict is only shown at once. The server marks every answer again with the bot's rule when it
 * arrives, and its verdict replaces this one. quickCheckMarking.test.ts holds the two rules equal.
 */

const isMultiKey = (key: string) => key.includes(',');

/** '3, 1,3' → '1,3': de-duplicated, numerically sorted, comma-joined. */
export function normalizeKey(value: string): string {
  const parts = [...new Set(value.split(',').map((p) => p.trim()).filter(Boolean))];
  return parts.map(Number).sort((a, b) => a - b).join(',');
}

export function markOnPhone(key: string, chosen: string): boolean {
  const k = String(key ?? '');
  const c = String(chosen ?? '');
  if (isMultiKey(k)) {
    const picked = normalizeKey(c);
    return picked !== '' && picked === normalizeKey(k);
  }
  return c.trim() !== '' && c.trim() === k.trim();
}
