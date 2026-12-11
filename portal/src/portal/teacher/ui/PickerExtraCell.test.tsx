import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { PickerExtraCell } from "./PickerExtraCell";
import { CHIP_TONE } from "./styles";

/** bd-4b0l9b — an extra subject in ClassPicker: a link with its name, and its tag as a done-tone chip when given. */
describe("PickerExtraCell", () => {
  it("links to its page; the tag is a green chip and the edge is the new one", () => {
    const onPick = vi.fn();
    render(<MemoryRouter><PickerExtraCell extra={{ key: "a", name: "Numeracy", to: "/x", tag: "New" }} onPick={onPick} /></MemoryRouter>);
    const a = screen.getByRole("link", { name: "Numeracy · New" });
    expect(a.getAttribute("href")).toBe("/x");
    expect(a.getAttribute("data-new")).toBe("true");
    expect(screen.getByText("New").closest("[data-chip]")?.className).toContain(CHIP_TONE.done);
    fireEvent.click(a);
    expect(onPick).toHaveBeenCalled();
  });
  it("no tag: plain, no chip", () => {
    render(<MemoryRouter><PickerExtraCell extra={{ key: "a", name: "Numeracy", to: "/x" }} /></MemoryRouter>);
    expect(screen.getByRole("link", { name: "Numeracy" }).getAttribute("data-new")).toBeNull();
    expect(screen.queryByText("New")).toBeNull();
  });
});
