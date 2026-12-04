import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ActionFeed } from "@/components/game/ActionFeed";
import type { PlayerSummaryView, TurnEventView } from "@/types/hexscript";

const PLAYERS: PlayerSummaryView[] = [
  {
    seatIndex: 0,
    displayName: "Alice",
    bot: false,
    botDifficulty: null,
    joined: true,
    submittedInitialPlan: true,
    autoPlay: false,
    defeated: false,
    budget: 1000,
    ownedRegionCount: 1,
    cityCenterRow: 0,
    cityCenterCol: 0,
    crewRow: 0,
    crewCol: 0,
  },
];

describe("ActionFeed", () => {
  it("filters events by tab, focuses tile coordinates, and copies log", () => {
    const onFocusTile = vi.fn();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    const events: TurnEventView[] = [
      {
        turn: 1,
        seatIndex: 0,
        type: "MOVE",
        message: "Moved up",
        row: 1,
        col: 2,
        redacted: false,
        seq: 1,
      },
      {
        turn: 1,
        seatIndex: 0,
        type: "SHOOT",
        message: "Shot target",
        row: 0,
        col: 2,
        redacted: false,
        seq: 2,
      },
      {
        turn: 1,
        seatIndex: 0,
        type: "SCRIPT_ERROR",
        message: "Division by zero",
        row: null,
        col: null,
        redacted: false,
        seq: 3,
      },
    ];

    render(
      <ActionFeed
        events={events}
        players={PLAYERS}
        viewerSeat={0}
        onFocusTile={onFocusTile}
      />
    );

    expect(screen.getByText("Moved up")).toBeInTheDocument();
    expect(screen.getByText("Shot target")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^combat$/i }));
    expect(screen.queryByText("Moved up")).not.toBeInTheDocument();
    expect(screen.getByText("Shot target")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^errors$/i }));
    expect(screen.getByText("Division by zero")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^all$/i }));
    fireEvent.click(screen.getByRole("button", { name: /\(1, 2\)/i }));
    expect(onFocusTile).toHaveBeenCalledWith({ row: 1, col: 2 });

    fireEvent.click(screen.getByRole("button", { name: /copy/i }));
    expect(writeText).toHaveBeenCalledTimes(1);
  });
});
