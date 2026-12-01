'use strict';
/**
 * RESERVES — the questions the source check set aside, given a second chance at the floor.
 *
 * The source check drops a question whose answer the lesson does not carry, as far as the
 * floor allows, and ships the rest of the refused ones as `kept_unfixed`. A question it
 * dropped is no weaker than those it shipped. When the blind solve then finds a wrong key at
 * the floor and nothing can rewrite or replace it, one of these takes its place, but only
 * if the solver agrees with ITS key (bd-ilfwxy.2; efe7eeee and 8873e0b3, 30 Nov 2026).
 *
 * Pure: the caller solves each candidate and says whether it passed.
 */

/**
 * Fill each still-wrong slot with the first reserve that passes `accepts`.
 * @param {object[]} questions  the set at the floor
 * @param {number[]} slots      indices whose key the solver still rejects
 * @param {object[]} reserves   questions the source check set aside, in its order
 * @param {(qs: object[], index: number) => Promise<boolean>} accepts  solves qs[index]
 * @returns {Promise<{questions: object[], used: number[]}|null>} null when a slot stays unfilled
 */
async function fillFromReserves(questions, slots, reserves, accepts) {
  const pool = [...(reserves || [])];
  let current = questions;
  const used = [];
  for (const index of slots) {
    let filled = false;
    while (pool.length && !filled) {
      const candidate = current.map((q, i) => (i === index ? pool.shift() : q));
      // eslint-disable-next-line no-await-in-loop
      if (await accepts(candidate, index)) {
        current = candidate;
        used.push(index);
        filled = true;
      }
    }
    if (!filled) return null;
  }
  return { questions: current, used };
}

module.exports = { fillFromReserves };
