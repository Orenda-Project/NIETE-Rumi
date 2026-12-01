import { describe, expect, it } from "vitest";
import { NO_BOOK_SUBJECTS, noBookKeyOf, noBookName, withNoBookSubjects } from "./noBookSubjects";
import { subjectKeyOf } from "./observePlanClass";

describe("bd-0kkp3i — Education and Tarjuma-tul-Quran, Grades 11-12 (no book)", () => {
  it("names them as FBISE does, in both languages", () => {
    expect(NO_BOOK_SUBJECTS.map((s) => noBookName(s, "en"))).toEqual(["Education", "Tarjuma-tul-Quran"]);
    expect(NO_BOOK_SUBJECTS.map((s) => noBookName(s, "ur"))).toEqual(["تعلیم", "ترجمۃ القرآن"]);
  });

  it.each([
    ["Education", "education"], ["education", "education"], ["تعلیم", "education"],
    ["Tarjuma-tul-Quran", "tarjuma_tul_quran"], ["tarjuma tul quran", "tarjuma_tul_quran"], ["Translation of Holy Quran", "tarjuma_tul_quran"],
    ["ترجمۃ القرآن", "tarjuma_tul_quran"],
  ])("%s → %s", (name, key) => {
    expect(noBookKeyOf(name)).toBe(key);
    expect(subjectKeyOf(name)).toBe(key);
  });

  it.each(["Islamic Education", "Health & Physical Education", "Physical Education", "Agricultural Education (Zarai Taleem)", "Nazra Quran", "Islamiat"])(
    "%s is NOT one of them", (name) => {
      expect(noBookKeyOf(name)).toBeNull();
      expect(["education", "tarjuma_tul_quran"]).not.toContain(subjectKeyOf(name));
    },
  );

  it("adds them to grades 11 and 12 only, after the books, once, in the page's language", () => {
    const cat = { 10: ["Physics"], 11: ["Physics", "Urdu"], 12: ["Urdu", "Education"] };
    const en = withNoBookSubjects(cat, "en");
    expect(en[10]).toEqual(["Physics"]);
    expect(en[11]).toEqual(["Physics", "Urdu", "Education", "Tarjuma-tul-Quran"]);
    expect(en[12]).toEqual(["Urdu", "Education", "Tarjuma-tul-Quran"]);
    expect(withNoBookSubjects(cat, "ur")[11]).toEqual(["Physics", "Urdu", "تعلیم", "ترجمۃ القرآن"]);
    expect(en[6]).toBeUndefined();
  });

  it("with no catalogue read, still offers them for 11 and 12 and nothing else", () => {
    const out = withNoBookSubjects(null, "en");
    expect(Object.keys(out).sort()).toEqual(["11", "12"]);
  });
});
