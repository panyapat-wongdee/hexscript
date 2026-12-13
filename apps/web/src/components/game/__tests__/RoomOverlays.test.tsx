import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { GameOverOverlay, WaitingOpponentBanner } from "@/components/game/RoomOverlays";
import type { PlayerSummaryView } from "@/types/hexscript";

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
    budget: 2000,
    ownedRegionCount: 4,
    cityCenterRow: 1,
    cityCenterCol: 1,
    crewRow: 1,
    crewCol: 1,
  },
  {
    seatIndex: 1,
    displayName: "Bob",
    bot: false,
    botDifficulty: null,
    joined: true,
    submittedInitialPlan: true,
    autoPlay: false,
    defeated: true,
    budget: 0,
    ownedRegionCount: 0,
    cityCenterRow: 4,
    cityCenterCol: 4,
    crewRow: 4,
    crewCol: 4,
  },
];

describe("RoomOverlays (GameOverOverlay)", () => {
  it("renders victory banner, continue-vs-bot on forfeit, and rematch handshake on normal game over", () => {
    const onRematch = vi.fn();
    const onContinueVsBot = vi.fn();

    const { rerender } = render(
      <GameOverOverlay
        roomId="OVL101"
        players={PLAYERS}
        winnerSeat={0}
        viewerSeat={0}
        dismissed={false}
        onDismiss={() => {}}
        onRestore={() => {}}
        onRematch={onRematch}
        rematchReady={[false, true]}
        mode="TWO_PLAYER_ONLINE"
        forfeitedByDisconnect={true}
        winReason="DISCONNECT_FORFEIT"
        canContinueVsBot={true}
        onContinueVsBot={onContinueVsBot}
        revealedPlans={{ "0": "done", "1": "move up" }}
      />
    );

    expect(screen.getByText(/victory/i)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /watch replay/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /continue vs bot/i }));
    expect(onContinueVsBot).toHaveBeenCalledTimes(1);

    rerender(
      <GameOverOverlay
        roomId="OVL101"
        players={PLAYERS}
        winnerSeat={0}
        viewerSeat={0}
        dismissed={false}
        onDismiss={() => {}}
        onRestore={() => {}}
        onRematch={onRematch}
        rematchReady={[false, true]}
        mode="TWO_PLAYER_ONLINE"
        forfeitedByDisconnect={false}
        winReason="CITY_CENTER_DESTROYED"
        revealedPlans={{ "0": "done", "1": "move up" }}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /rematch/i }));
    expect(onRematch).toHaveBeenCalledTimes(1);
  });

  it("renders draw / turn-limit variant cleanly when winnerSeat is null", () => {
    render(
      <GameOverOverlay
        roomId="DRAW01"
        players={PLAYERS}
        winnerSeat={null}
        viewerSeat={0}
        dismissed={false}
        onDismiss={() => {}}
        onRestore={() => {}}
        mode="ONE_PLAYER_BOT"
        forfeitedByDisconnect={false}
        winReason="TURN_LIMIT"
        revealedPlans={{ "0": "done", "1": "done" }}
      />
    );

    expect(screen.getByText(/draw/i)).toBeInTheDocument();
  });

  it("renders as an accessible dialog modal that dismisses on Escape and backdrop click", () => {
    const onDismiss = vi.fn();
    const onRestore = vi.fn();

    const { rerender } = render(
      <GameOverOverlay
        roomId="MDL01"
        players={PLAYERS}
        winnerSeat={0}
        viewerSeat={0}
        dismissed={false}
        onDismiss={onDismiss}
        onRestore={onRestore}
        mode="ONE_PLAYER_BOT"
        forfeitedByDisconnect={false}
        winReason="CITY_CENTER_DESTROYED"
      />
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveAttribute("data-testid", "game-over-overlay");
    expect(screen.getByRole("group", { name: "Match review actions" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Match decision actions" })).toBeInTheDocument();
    expect(screen.getByTestId("game-over-actions-divider")).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onDismiss).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("game-over-modal-backdrop"));
    expect(onDismiss).toHaveBeenCalledTimes(2);

    rerender(
      <GameOverOverlay
        roomId="MDL01"
        players={PLAYERS}
        winnerSeat={0}
        viewerSeat={0}
        dismissed={true}
        onDismiss={onDismiss}
        onRestore={onRestore}
        mode="ONE_PLAYER_BOT"
        forfeitedByDisconnect={false}
        winReason="CITY_CENTER_DESTROYED"
      />
    );

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByTestId("game-over-collapsed")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /show summary/i }));
    expect(onRestore).toHaveBeenCalledTimes(1);
  });

  it("renders WaitingOpponentBanner with icon-only copy button next to invite URL", () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const onConvertToBot = vi.fn();

    render(
      <WaitingOpponentBanner
        roomId="DUEL22"
        canConvertToBot
        convertingToBot={false}
        onConvertToBot={onConvertToBot}
      />
    );

    expect(screen.getByText(/\/play\/DUEL22/)).toBeInTheDocument();
    const copyButton = screen.getByRole("button", { name: /copy invite link/i });
    expect(copyButton).toBeInTheDocument();
    expect(copyButton.textContent?.trim()).toBe("");
    fireEvent.click(copyButton);
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("/play/DUEL22"));

    const botBtn = screen.getByRole("button", { name: /play vs bot instead/i });
    expect(botBtn).toBeInTheDocument();
    fireEvent.click(botBtn);
    expect(onConvertToBot).toHaveBeenCalledTimes(1);
  });
});
