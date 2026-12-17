import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, configure } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import i18n from "i18next";
import { DETAIL_M4, trainingGet } from "../../test/trainingFixtures";

/**
 * Queue #203 — the no-sound flashcard deck on a training part (GB pilot).
 *   - No `flashcards` from the API: the part is exactly as before (the video, no deck, no extra button).
 *   - With a deck: cards first (card 1 eager, the rest lazy, each with its alt), ‹ › move and announce "n / N",
 *     and the video waits behind "Watch the full video" (uses more data). The quick check still gates the part.
 * Both part views share the component; the teacher app v2 view (PartPage) is rendered here, the new UI view in
 * newui/training/TrainingPart.test.tsx.
 */
configure({ asyncUtilTimeout: 5000 });

vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("../components/PortalLayout", () => ({ default: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("../lib/recordingSession", () => ({ useRecordingSession: () => null }));
vi.mock("../services/api", () => ({
  default: { get: vi.fn(), post: vi.fn() },
  language: { get: vi.fn(() => new Promise(() => {})), set: vi.fn() },
}));

import api from "../services/api";
import { TrainingFlashcards } from "./TrainingFlashcards";
import { PartPage } from "../teacher/training/PartPage";

const http = api as unknown as { get: ReturnType<typeof vi.fn> };
const CARDS = [
  { src: "/training-cards/16/00.webp", alt: "Solve Basic Operations" },
  { src: "/training-cards/16/01.webp", alt: "" },
  { src: "/training-cards/16/02.webp", alt: "Line up place values" },
];

beforeEach(async () => {
  vi.clearAllMocks();
  if (!i18n.isInitialized) await i18n.init({ lng: "en", resources: {} });
  await act(async () => { await i18n.changeLanguage("en"); });
});

describe("TrainingFlashcards", () => {
  it("no cards: renders only its children", () => {
    render(<TrainingFlashcards cards={undefined}><video data-testid="v" /></TrainingFlashcards>);
    expect(screen.getByTestId("v")).toBeInTheDocument();
    expect(screen.queryByTestId("training-flashcards")).not.toBeInTheDocument();
    expect(screen.queryByTestId("training-flashcards-watch-video")).not.toBeInTheDocument();
  });

  it("cards first, alt text, lazy after card 1", () => {
    render(<TrainingFlashcards cards={CARDS} />);
    const imgs = screen.getAllByTestId("training-flashcard");
    expect(imgs.map((i) => i.getAttribute("loading"))).toEqual(["eager", "lazy", "lazy"]);
    expect(imgs[0]).toHaveAttribute("alt", "Solve Basic Operations");
    expect(imgs[1]).toHaveAttribute("alt", "Card 2 of 3");
    expect(screen.getByRole("region", { name: "Training cards" })).toBeInTheDocument();
  });

  it("‹ › move and announce the position; ends are disabled", () => {
    render(<TrainingFlashcards cards={CARDS} />);
    const pos = screen.getByTestId("training-flashcards-position");
    expect(pos).toHaveTextContent("1 / 3");
    expect(pos).toHaveAttribute("aria-live", "polite");
    expect(screen.getByRole("button", { name: "Previous card" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Next card" }));
    fireEvent.click(screen.getByRole("button", { name: "Next card" }));
    expect(pos).toHaveTextContent("3 / 3");
    expect(screen.getByRole("button", { name: "Next card" })).toBeDisabled();
    fireEvent.keyDown(screen.getByRole("region", { name: "Training cards" }).firstElementChild!, { key: "ArrowLeft" });
    expect(pos).toHaveTextContent("2 / 3");
  });

  it("the video waits behind one button", () => {
    render(<TrainingFlashcards cards={CARDS}><video data-testid="v" /></TrainingFlashcards>);
    expect(screen.queryByTestId("v")).not.toBeInTheDocument();
    const btn = screen.getByTestId("training-flashcards-watch-video");
    expect(btn).toHaveTextContent("Watch the full video");
    expect(btn).toHaveTextContent("Uses more data");
    fireEvent.click(btn);
    expect(screen.getByTestId("v")).toBeInTheDocument();
  });
});

describe("PartPage (teacher app v2)", () => {
  const renderPart = () => render(
    <MemoryRouter initialEntries={["/t/m-4"]}>
      <Routes><Route path="/t/:moduleId" element={<PartPage />} /></Routes>
    </MemoryRouter>,
  );

  it("without flashcards: the video, as before", async () => {
    http.get.mockImplementation(trainingGet({ "/training/module/m-4": { module: DETAIL_M4 } }) as never);
    renderPart();
    expect(await screen.findByTestId("training-video")).toBeInTheDocument();
    expect(screen.queryByTestId("training-flashcards")).not.toBeInTheDocument();
  });

  it("with flashcards: the deck, the video behind a button, the quick check still there", async () => {
    http.get.mockImplementation(trainingGet({ "/training/module/m-4": { module: { ...DETAIL_M4, flashcards: CARDS } } }) as never);
    renderPart();
    expect(await screen.findByTestId("training-flashcards")).toBeInTheDocument();
    expect(screen.queryByTestId("training-video")).not.toBeInTheDocument();
    expect(screen.getByTestId("training-start-quiz")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("training-flashcards-watch-video"));
    expect(screen.getByTestId("training-video")).toBeInTheDocument();
  });
});
