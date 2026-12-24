import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor, configure } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import i18n from "i18next";
import { DETAIL_M4, MODULES_C3, trainingGet } from "../../test/trainingFixtures";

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
    render(<TrainingFlashcards partId="m-4" cards={undefined}><video data-testid="v" /></TrainingFlashcards>);
    expect(screen.getByTestId("v")).toBeInTheDocument();
    expect(screen.queryByTestId("training-flashcards")).not.toBeInTheDocument();
    expect(screen.queryByTestId("training-flashcards-watch-video")).not.toBeInTheDocument();
  });

  it("cards first, alt text, lazy after card 1", () => {
    render(<TrainingFlashcards partId="m-4" cards={CARDS} />);
    const imgs = screen.getAllByTestId("training-flashcard");
    expect(imgs.map((i) => i.getAttribute("loading"))).toEqual(["eager", "lazy", "lazy"]);
    expect(imgs[0]).toHaveAttribute("alt", "Solve Basic Operations");
    expect(imgs[1]).toHaveAttribute("alt", "Card 2 of 3");
    expect(screen.getByRole("region", { name: "Training cards" })).toBeInTheDocument();
  });

  it("‹ › move and announce the position; ends are disabled", () => {
    render(<TrainingFlashcards partId="m-4" cards={CARDS} />);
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
    render(<TrainingFlashcards partId="m-4" cards={CARDS}><video data-testid="v" /></TrainingFlashcards>);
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

  // The page stays mounted from one part to the next: neither her place nor the opened video may follow her there.
  describe("going straight on with Up next", () => {
    const deck = (m: string, n: number) => Array.from({ length: n }, (_, i) => ({ src: `/training-cards/${m}/0${i}.webp`, alt: `${m}-${i}` }));
    const donePart = (id: string, title: string, over: Record<string, unknown>) => ({
      module: { ...DETAIL_M4, id, title, completed_at: "2026-10-02T10:00:00Z", ...over },
    });
    // The parts after this one are open here, so Up next has somewhere to go (which part is open is the server's rule).
    const open = (parts: Record<string, unknown>) => {
      http.get.mockImplementation(trainingGet({
        "/training/modules": { modules: MODULES_C3.map((m) => ({ ...m, lock: null })), exam: null, readings: null },
        ...parts,
      }) as never);
      render(
        <MemoryRouter initialEntries={["/portal/training/unit/m-4"]}>
          <Routes><Route path="/portal/training/unit/:moduleId" element={<PartPage />} /></Routes>
        </MemoryRouter>,
      );
    };
    const toLastCardAndVideo = async (count: number) => {
      const next = await screen.findByTestId("training-flashcards-next");
      for (let i = 1; i < count; i += 1) fireEvent.click(next);
      expect(screen.getByTestId("training-flashcards-position")).toHaveTextContent(`${count} / ${count}`);
      fireEvent.click(screen.getByTestId("training-flashcards-watch-video"));
      expect(screen.getByTestId("training-video")).toBeInTheDocument();
    };
    const upNext = async (title: string) => fireEvent.click(await screen.findByRole("link", { name: new RegExp(title) }));
    const startsFresh = async (src: string, count: number) => {
      await waitFor(() => expect(screen.getAllByTestId("training-flashcard")[0]).toHaveAttribute("src", src));
      expect(screen.getByTestId("training-flashcards-position")).toHaveTextContent(`1 / ${count}`);
      expect(screen.queryByTestId("training-video")).not.toBeInTheDocument();
      expect(screen.getByTestId("training-flashcards-watch-video")).toBeInTheDocument();
    };

    it("the next part starts its own cards at 1, with the video closed", async () => {
      open({
        "/training/module/m-4": donePart("m-4", "Noise and rules", { flashcards: deck("16", 8) }),
        "/training/module/m-5": donePart("m-5", "Checking work", { flashcards: deck("2", 6) }),
      });
      await toLastCardAndVideo(8);
      await upNext("Checking work");
      await startsFresh("/training-cards/2/00.webp", 6);
    });

    it("the same after a part that has only a video", async () => {
      open({
        "/training/module/m-4": donePart("m-4", "Noise and rules", { flashcards: deck("16", 8) }),
        "/training/module/m-5": donePart("m-5", "Checking work", { video_url: "https://r2.example/checking.mp4" }),
        "/training/module/m-6": donePart("m-6", "Group projects", { flashcards: deck("12", 6) }),
      });
      await toLastCardAndVideo(8);
      await upNext("Checking work");
      await waitFor(() => expect(screen.getByTestId("training-video")).toHaveAttribute("src", "https://r2.example/checking.mp4"));
      expect(screen.queryByTestId("training-flashcards")).not.toBeInTheDocument();
      await upNext("Group projects");
      await startsFresh("/training-cards/12/00.webp", 6);
    });

    it("with no cards on either part the same player carries on, as before", async () => {
      open({
        "/training/module/m-4": donePart("m-4", "Noise and rules", {}),
        "/training/module/m-5": donePart("m-5", "Checking work", { video_url: "https://r2.example/checking.mp4" }),
      });
      const player = await screen.findByTestId("training-video");
      await upNext("Checking work");
      await waitFor(() => expect(screen.getByTestId("training-video")).toHaveAttribute("src", "https://r2.example/checking.mp4"));
      expect(screen.getByTestId("training-video")).toBe(player);
    });
  });
});
