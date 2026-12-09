import { describe, it, expect } from "vitest";
import { COPY } from "./copy";

// The Learning assessment page: Urdu and English carry the same keys, the Urdu
// is in Urdu script, no person is gendered, and no roll number is ever named.

function shape(o: Record<string, unknown>, p = ""): string[] {
  return Object.entries(o).flatMap(([k, v]) => (v && typeof v === "object" ? shape(v as Record<string, unknown>, `${p}${k}.`) : [`${p}${k}:${typeof v}`]));
}

function strings(o: Record<string, unknown>): string[] {
  return Object.values(o).flatMap((v) => {
    if (typeof v === "string") return [v];
    if (typeof v === "function") return [String((v as (...a: unknown[]) => string)("X", 1))];
    if (v && typeof v === "object") return strings(v as Record<string, unknown>);
    return [];
  });
}

// The Urdu copy bar the visit clock, which keeps English digits and no words (its own test below).
const UR_NO_CLOCK = Object.fromEntries(Object.entries(COPY.ur).filter(([k]) => k !== "visitClock"));

describe("assess copy", () => {
  it("Urdu and English carry the same keys, of the same kind", () => {
    expect(shape(COPY.ur).sort()).toEqual(shape(COPY.en).sort());
  });

  it("titles", () => {
    expect(COPY.en.title).toBe("Learning Assessment"); // bd-39qx8x — operator, 18 Nov: capital A
    expect(COPY.en.notAvailable).toBe("Learning Assessment is not on for your account yet.");
    expect(COPY.ur.title).toBe("تعلیمی جائزہ");
  });

  it("Urdu strings are in Urdu script (bar the language switch and the visit clock, which is digits only)", () => {
    const ur = strings(UR_NO_CLOCK).filter((s) => s !== COPY.ur.lang);
    for (const s of ur) expect(s).toMatch(/[؀-ۿ]/);
  });

  it("Latin names and number pairs are isolated inside Urdu text", () => {
    expect(COPY.ur.teacher("Saima Testwala")).toBe("ٹیچر: ⁨Saima Testwala⁩");
    expect(COPY.ur.handover("Ayan")).toContain("⁨Ayan⁩");
    expect(COPY.ur.childrenDone(2, 5)).toContain("⁦۲/۵⁩");
    expect(COPY.ur.aboutMinutes(29)).toContain("⁦۲۹⁩");
    expect(COPY.ur.childNo(4)).toContain("⁦۴⁩");
    expect(COPY.ur.micDenied).toContain("⁨Permissions → Microphone → Allow⁩");
  });

  it("numbers in Urdu copy are Urdu digits (the bar, the list, the summary); English keeps ASCII", () => {
    expect(COPY.ur.grade(5)).toBe("جماعت ۵");
    expect(COPY.ur.childrenDone(0, 5)).toBe("مکمل بچے ⁦۰/۵⁩");
    expect(COPY.ur.visitTime(3)).toBe("پورے دورے کا وقت (⁦۳⁩ بچوں کے لیے)");
    expect(COPY.ur.visitTime(1)).toBe("پورے دورے کا وقت (ایک بچے کے لیے)");
    expect(COPY.en.visitClock("02:13", "45:00")).toBe("02:13 / 45:00");
    expect(COPY.en.visitTime(3)).toBe("Time for the whole visit (3 children)");
    expect(COPY.en.visitTime(1)).toBe("Time for the whole visit (1 child)");
    expect(COPY.ur.totalTime("02:13")).toBe("کل وقت ⁦۰۲:۱۳⁩");
    expect(COPY.ur.notSentYet(3)).toBe("بھیجنا باقی: ۳");
    expect(COPY.ur.holdHint).toContain("۳");
    expect(COPY.ur.screenTimeout).toContain("۱۰");
    // the visit clock is the one exception (its own test below): its digits stay English in Urdu too
    const ur = strings(UR_NO_CLOCK).join("\n").replace(/⁨[^⁩]*⁩/g, "").replace(/X/g, "");
    expect(ur).not.toMatch(/[0-9٠-٩]/);
    expect(COPY.en.grade(5)).toBe("Grade 5");
    expect(COPY.en.totalTime("02:13")).toBe("Total time 02:13");
  });

  // The ICT content owner, 9 Dec: the Urdu zero «۰» reads as a dot, so «۰۰:۰۰ / ۶۰:۰۰» on the visit clock is hard to
  // read at a glance. The clock keeps English digits in both languages, isolated left to right inside the Urdu.
  it("the visit clock keeps English digits in Urdu, isolated left to right (00:00 / 60:00)", () => {
    const LRI = "⁦", PDI = "⁩";
    expect(COPY.ur.visitClock("00:00", "60:00")).toBe(`${LRI}00:00 / 60:00${PDI}`);
    expect(COPY.ur.visitClock("02:13", "45:00")).toBe(`${LRI}02:13 / 45:00${PDI}`);
    expect(COPY.ur.visitClock("00:00", "60:00")).not.toMatch(/[۰-۹٠-٩]/);
    expect(COPY.en.visitClock("00:00", "60:00")).toBe("00:00 / 60:00");
    // only the clock: the count beside it and the summary's total time stay in Urdu digits
    expect(COPY.ur.childrenDone(0, 3)).toBe(`مکمل بچے ${LRI}۰/۳${PDI}`);
    expect(COPY.ur.totalTime("02:13")).toBe(`کل وقت ${LRI}۰۲:۱۳${PDI}`);
  });

  it("block names", () => {
    expect(COPY.en.blocks).toEqual({ B1: "Urdu reading", B2: "English reading", B3: "Listening", B4: "Maths: numbers", B5: "Maths: sums", full: "Whole battery", rdf: "RDF", rdf_auto: "RDF auto", rdf_manual: "RDF manual" });
    expect(COPY.ur.blocks.B1).toBe("اردو پڑھنا");
    expect(COPY.ur.blocks.rdf_auto).toBe("آر ڈی ایف خودکار");
    expect(COPY.ur.blocks.rdf_manual).toBe("آر ڈی ایف دستی");
    expect(COPY.ur.blocks.rdf).toBe("آر ڈی ایف");
    expect(COPY.ur.blocks.full).toBe("مکمل جائزہ");
  });

  it("no roll number anywhere", () => {
    for (const lang of ["ur", "en"] as const) {
      const all = strings(COPY[lang] as unknown as Record<string, unknown>).join("\n");
      expect(all).not.toMatch(/\broll\b/i);
      expect(all).not.toMatch(/رول/);
    }
  });

  it("no gendered words for the coach or the child", () => {
    const en = strings(COPY.en).join("\n");
    expect(en).not.toMatch(/\b(he|she|him|her|his|hers)\b/i);
    const ur = strings(COPY.ur).join("\n");
    for (const w of ["چاہتا", "چاہتی", " سکا", " سکی", "کرتا ", "کرتی ", "وہ ", "اس نے"]) expect(ur).not.toContain(w);
  });

  it("results page: the scoring panel states the code's formulas, isolates and Urdu digits in Urdu", () => {
    expect(COPY.en.results.how3).toContain("correct − wrong ÷ (options − 1), never below 0");
    expect(COPY.en.results.how4).toContain("correct × 60 ÷ seconds used");
    expect(COPY.ur.results.how3).toContain("⁦۱⁩");
    expect(COPY.ur.results.how4).toContain("⁦۶۰⁩");
    expect(COPY.ur.results.how5).toContain("⁨clpm, cwpm⁩");
    expect(COPY.en.results.scoredLater).toBe("Recording kept, scored later");
  });

  // Round 20: the level words and labels exactly as approved by the content owner on 13 Nov, with their three Urdu changes (Urdu in Urdu script).
  it("results level: the words and labels as reviewed, English and Urdu", () => {
    const en = COPY.en.results.level;
    const ur = COPY.ur.results.level;
    expect(en.words).toEqual({ beginner: "Beginner", letters: "Letters", words: "Words", story: "Story", comprehension: "Understands the story", numbers: "Numbers", comparing: "Compare numbers", add: "Add", sub_mul: "Subtract and multiply" });
    expect(ur.words).toEqual({ beginner: "ابتدائی", letters: "حروف", words: "الفاظ", story: "کہانی", comprehension: "کہانی کی سمجھ", numbers: "اعداد کی پہچان", comparing: "نمبروں کا موازنہ", add: "جمع", sub_mul: "تفریق اور ضرب" });
    expect([en.title, en.reached, en.level, en.more, en.stops.no_answer, en.stops.coach]).toEqual(
      ["Level in each subject", "Reached", "Level", "more to come", "Stopped: no answer", "Stopped by the coach"]);
    expect([ur.title, ur.reached, ur.level, ur.more, ur.stops.no_answer, ur.stops.coach]).toEqual(
      ["ہر مضمون میں سطح", "ٹیسٹ کہاں تک پہنچا", "سطح", "مزید نمبر آنے ہیں", "ٹیسٹ رک گیا: کوئی جواب نہیں", "کوچ نے ختم کیا"]);
  });

  it("buttons stay short (≤ 24 code points)", () => {
    for (const lang of ["ur", "en"] as const) {
      const c = COPY[lang];
      for (const b of [c.present, c.absent, c.refused, c.start, c.holdEnd, c.wholeBattery, c.endVisit, c.finish, c.tryAgain, c.continue, c.ready, c.playSound, c.micCheck, c.micHeard, c.openOther, c.copyLink, c.share, c.linkDone]) {
        expect([...b].length).toBeLessThanOrEqual(24);
      }
    }
  });
});
