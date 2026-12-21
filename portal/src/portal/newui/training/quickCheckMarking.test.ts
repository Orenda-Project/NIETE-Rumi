import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import { markOnPhone } from "./quickCheckMarking";

/**
 * The phone's marking must give the bot's verdict on every answer, or a teacher would see "Correct" and then have
 * it turned to "Not correct" when the server's verdict arrives. This test runs the bot's own marking module (pure,
 * no requires) over the same cases and compares the two.
 */
const require = createRequire(import.meta.url);
const { markPaper } = require("../../../../../bot/shared/services/training/paper-marking.service.js") as {
  markPaper: (input: { questions: Array<{ id: number; correct_option: string }>; answers: Array<{ question_id: number; chosen_option: string }> }) => { graded: Array<{ is_correct: boolean }> };
};

const bot = (key: string, chosen: string) => markPaper({ questions: [{ id: 1, correct_option: key }], answers: [{ question_id: 1, chosen_option: chosen }] }).graded[0].is_correct;

const CASES: Array<[string, string]> = [
  ["2", "2"], ["2", "1"], ["2", " 2 "], ["2", ""], [" 3", "3"], ["10", "1"],
  ["1,3", "1,3"], ["1,3", "3,1"], ["1,3", "1"], ["1,3", "1,2,3"], ["1,3", "1,3,3"], ["1,3", ""], ["1,3", " 3 , 1 "],
  [" 3, 1,3", "1,3"], ["2,4,5", "2,4,5"], ["2,4,5", "2,4"],
];

describe("the phone marks exactly as the bot does", () => {
  it.each(CASES)("key %j, answer %j", (key, chosen) => {
    expect(markOnPhone(key, chosen)).toBe(bot(key, chosen));
  });

  it("spot checks: a pick-all answer is a set, partial is wrong, empty is wrong", () => {
    expect(markOnPhone("1,3", "3,1")).toBe(true);
    expect(markOnPhone("1,3", "1")).toBe(false);
    expect(markOnPhone("2", "")).toBe(false);
  });
});
