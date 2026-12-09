import { describe, it, expect } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ClassPicker } from "./ClassPicker";

/**
 * A subject button is about 110px wide at 360. "Reading Hour · English" and "Reading Hour · Urdu" need three lines
 * there; cut at two, both read "Reading Hour ·…" and cannot be told apart. The name gets up to three lines.
 */
describe("ClassPicker: a long subject name reads in full", () => {
  it("gives a subject's name up to three lines", () => {
    render(
      <MemoryRouter>
        <ClassPicker
          label="Grade and subject"
          combos={[]}
          subjectsByGrade={{ 2: ["Reading Hour · English", "Reading Hour · Urdu"] }}
        />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: /Grade and subject/ }));
    fireEvent.click(screen.getByRole("radio", { name: /^Grade 2/ }));
    for (const name of ["Reading Hour · English", "Reading Hour · Urdu"]) {
      const label = screen.getAllByText(name).find((el) => el.tagName === "SPAN")!;
      expect(label.className).toMatch(/\bline-clamp-3\b/);
      expect(label.className).not.toMatch(/\bline-clamp-2\b/);
    }
  });
});
