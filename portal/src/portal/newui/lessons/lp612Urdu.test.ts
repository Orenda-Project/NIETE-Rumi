import { describe, it, expect } from "vitest";
import { lp612UrduOn } from "./lp612Urdu";

/** bd-zrdvmi.108 — the "In Urdu" button on a Grade 6-12 lesson page: only a literal true in features.lp612UrduOpen. */
describe("lp612UrduOn", () => {
  it("true only for a real true", () => {
    expect(lp612UrduOn({ features: { lp612UrduOpen: true } })).toBe(true);
  });
  it("off for anything else", () => {
    for (const cfg of [null, undefined, {}, { features: null }, { features: {} }, { features: { lp612UrduOpen: "true" } }, { features: { lp612UrduOpen: 1 } }]) {
      expect(lp612UrduOn(cfg)).toBe(false);
    }
  });
});
