import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PlayerHudCards } from "@/components/game/PlayerHudCards";
import type { PlayerSummaryView } from "@/types/hexscript";

describe("PlayerHudCards", () => {
  it("renders viewer telemetry, fog-redacted opponent stats, disconnect countdown, and focuses center on click", () => {
    const onFocusTile = vi.fn();
    const now = Date.now();
    const players: PlayerSummaryView[] = [
      {
        seatIndex: 0,
        displayName: "Alice",
        bot: false,
        botDifficulty: null,
        joined: true,
        submittedInitialPlan: true,
        autoPlay: false,
        defeated: false,
        budget: 5000,
        ownedRegionCount: 3,
        cityCenterRow: 2,
        cityCenterCol: 2,
        crewRow: 2,
        crewCol: 2,
        connected: true,
      },
      {
        seatIndex: 1,
        displayName: "Bob",
        bot: false,
        botDifficulty: null,
        joined: true,
        submittedInitialPlan: true,
        autoPlay: false,
        defeated: false,
        budget: null,
        ownedRegionCount: null,
        cityCenterRow: null,
        cityCenterCol: null,
        crewRow: null,
        crewCol: null,
        connected: false,
        disconnectDeadlineEpochMs: now + 30_000,
      },
    ];

    render(
      <PlayerHudCards
        players={players}
        viewerSeat={0}
        activeSeatIndex={0}
        phase="REVISION"
        initCenterDeposit={100}
        onFocusTile={onFocusTile}
      />
    );

    expect(screen.getByText("Alice")).toBeInTheDocument();
    expect(screen.getByText("5,000")).toBeInTheDocument();
    expect(screen.getByText("Bob")).toBeInTheDocument();
    expect(screen.getByText(/fog/i)).toBeInTheDocument();
    expect(screen.queryByText(/^Budget$/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Regions$/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Center HP$/i)).not.toBeInTheDocument();
    expect(screen.getByTitle(/disconnected/i)).toBeInTheDocument();

    const seat0 = screen.getByTestId("player-hud-seat-0");
    const seat1 = screen.getByTestId("player-hud-seat-1");
    expect(seat0.className).toContain("flex-col");
    expect(seat1.className).toContain("flex-col");

    fireEvent.click(screen.getByRole("button", { name: /\(2, 2\)/i }));
    expect(onFocusTile).toHaveBeenCalledWith({ row: 2, col: 2 });
  });

  it("hides redundant botDifficulty badge when displayName already contains it and formats Title Case otherwise", () => {
    const players: PlayerSummaryView[] = [
      {
        seatIndex: 0,
        displayName: "HexBot (Expert)",
        bot: true,
        botDifficulty: "EXPERT",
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
      {
        seatIndex: 1,
        displayName: "HexBot",
        bot: true,
        botDifficulty: "HARD",
        joined: true,
        submittedInitialPlan: true,
        autoPlay: false,
        defeated: false,
        budget: 1000,
        ownedRegionCount: 1,
        cityCenterRow: 5,
        cityCenterCol: 5,
        crewRow: 5,
        crewCol: 5,
      },
    ];

    render(
      <PlayerHudCards
        players={players}
        viewerSeat={0}
        activeSeatIndex={0}
        phase="REVISION"
      />
    );

    const seat0 = screen.getByTestId("player-hud-seat-0");
    const seat1 = screen.getByTestId("player-hud-seat-1");
    expect(seat0).not.toHaveTextContent("EXPERT");
    expect(seat1).toHaveTextContent("Hard");
  });
});
