'use strict';
/**
 * Does a picture show its word? (bd-5jmnfj.4.41)
 *
 * The G1 English papers printed a "bus" that reads as a van, a "van" drawn like a car and a
 * "swimming" child sitting in a float ring. A look-model is shown each image-model picture and
 * asked what it shows and whether a young child would name it by the word. fde-pictures draws a
 * picture again when the answer is no.
 *
 * The check never blocks a paper: a look-model fault, or an answer it cannot read, passes the picture.
 *
 * It runs on the direct Anthropic lane (the lane the FDE writer uses), not vision.analyse: on 30 Nov the
 * sandbox vision.analyse route answered 403 "key limit exceeded" and every check would have been skipped.
 * PICTURE_CHECK_MODEL moves it.
 */

const MODEL = () => process.env.PICTURE_CHECK_MODEL || 'anthropic-direct/claude-haiku-4-5';

/** What the picture must show, or null when there is nothing to check. */
function targetOf(picture) {
  const p = picture || {};
  if ((p.kind === 'object' || p.kind === 'count') && String(p.name || '').trim()) return `a ${String(p.name).trim()}`;
  if (p.kind === 'scene' && p.show && p.show.action) return `a child ${p.show.action}`;
  return null;
}

const SYSTEM = 'You check pictures for a Grade 1 exam paper in Pakistan. Each picture is a black-and-white line drawing. '
  + 'Answer only with JSON: {"sees": "<what the picture shows, in a few plain words>", "shows_word": true|false}.';

function promptFor(target) {
  return `This picture must show ${target}. Say what it shows. Then say whether a six-year-old would look at it and say `
    + `"${target}" at once, without mistaking it for something close (a van for a bus, a car for a van, a child sitting or `
    + `floating for a child swimming). If it could easily be read as something else, shows_word is false.`;
}

/** Reads the look-model's answer; one it cannot read passes the picture. */
function parseVerdict(text) {
  const raw = String(text || '');
  const m = raw.match(/\{[\s\S]*\}/);
  try {
    const j = JSON.parse(m ? m[0] : raw);
    if (typeof j.shows_word !== 'boolean') return { ok: true, unread: true };
    return { ok: j.shows_word, sees: String(j.sees || '').trim() };
  } catch (_) {
    return { ok: true, unread: true };
  }
}

/**
 * The verdict on one picture: { ok, sees } or { ok: true, skipped: true }.
 * `analyze` is vision.service's analyzeImage (injected in tests).
 */
async function checkPicture(picture, buf, { analyze } = {}) {
  const target = targetOf(picture);
  if (!target) return { ok: true, skipped: true };
  try {
    const run = analyze || directLook;
    const res = await run(Buffer.from(buf), 'image/jpeg', {
      systemPrompt: SYSTEM, prompt: promptFor(target), detail: 'low', temperature: 0, maxTokens: 80, timeoutMs: 20000,
    });
    if (!res || !res.success) return { ok: true, skipped: true };
    return parseVerdict(res.analysis);
  } catch (_) {
    return { ok: true, skipped: true };
  }
}

/** vision.service's analyzeImage shape, answered on the direct lane. */
async function directLook(buf, mime, o) {
  const { getClientForModel } = require('../llm-client');
  const { client, model } = getClientForModel(MODEL(), { job: 'assessment.pictureCheck' });
  const r = await client.chat.completions.create({
    model, job: 'assessment.pictureCheck', max_tokens: o.maxTokens, temperature: o.temperature,
    messages: [{ role: 'system', content: o.systemPrompt }, { role: 'user', content: [
      { type: 'text', text: o.prompt },
      { type: 'image_url', image_url: { url: `data:${mime};base64,${buf.toString('base64')}` } },
    ] }],
  }, { timeout: o.timeoutMs });
  return { success: true, analysis: r && r.choices && r.choices[0] && r.choices[0].message && r.choices[0].message.content };
}

module.exports = { targetOf, parseVerdict, checkPicture, promptFor };
