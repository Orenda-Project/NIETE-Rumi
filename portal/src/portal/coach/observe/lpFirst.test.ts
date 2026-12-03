import { describe, it, expect } from "vitest";
import { observeLpFirstOn } from "./lpFirst";

/**
 * bd-5ctcm4 (queue #375) — portal_observe_lp_first, served as features.observeLpFirst: only a literal `true` turns the
 * LP-first Observe flow on (Schedule / Start Observing Now, class + subject + lesson plan before the recording, the plan
 * card under the recording). Fail-closed.
 */
describe("observeLpFirstOn", () => {
  it("is on only for a literal true", () => {
    expect(observeLpFirstOn({ features: { observeLpFirst: true } })).toBe(true);
  });
  it.each([
    ["no config", null], ["undefined", undefined], ["no features", {}], ["features not an object", { features: "x" }],
    ["missing key", { features: {} }], ["the string true", { features: { observeLpFirst: "true" } }],
    ["1", { features: { observeLpFirst: 1 } }], ["false", { features: { observeLpFirst: false } }],
  ])("is off for %s", (_n, cfg) => {
    expect(observeLpFirstOn(cfg)).toBe(false);
  });
});
