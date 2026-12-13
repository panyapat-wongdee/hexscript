import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MatchHeader } from "@/components/game/MatchHeader";

describe("MatchHeader", () => {
  it("renders eviction badge, inline resign confirmation, and emote buttons", () => {
    const onSyncRoom = vi.fn();
    const onResign = vi.fn();
    const onSendEmote = vi.fn();
    const now = Date.now();

    render(
      <MatchHeader
        roomId="HDR101"
        mode="TWO_PLAYER_ONLINE"
        phase="REVISION"
        viewerSeat={0}
        spectatorCount={1}
        realTurn={3}
        totalTurn={5}
        unlimitedTimers={false}
        phaseDeadlineEpochMs={now + 20_000}
        evictionDeadlineEpochMs={now + 45_000}
        evictionReason="IDLE"
        connectionStatus="connected"
        onSyncRoom={onSyncRoom}
        onResign={onResign}
        onSendEmote={onSendEmote}
      />
    );

    expect(screen.getByText("HDR101")).toBeInTheDocument();
    expect(screen.getByText("2P Online")).toBeInTheDocument();
    expect(screen.getByTestId("header-phase-badge")).toHaveTextContent("Revision");
    expect(screen.getByText(/closes in/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^resign$/i }));
    const confirmResignBtn = screen.getByRole("button", { name: /confirm resign/i });
    expect(confirmResignBtn).toHaveTextContent(/^Confirm$/);
    expect(screen.getByRole("button", { name: /^cancel$/i })).toBeInTheDocument();
    fireEvent.click(confirmResignBtn);
    expect(onResign).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: /quick emotes/i }));
    fireEvent.click(screen.getByRole("button", { name: /glhf/i }));
    expect(onSendEmote).toHaveBeenCalledWith("GLHF");
  });

  it("hides resign/emotes and renders Spectator badge with Leave Spectate for spectators", () => {
    const onLeaveSpectate = vi.fn();
    render(
      <MatchHeader
        roomId="SPEC01"
        mode="TWO_PLAYER_ONLINE"
        phase="EXECUTING"
        viewerSeat={-1}
        spectatorCount={2}
        realTurn={2}
        totalTurn={4}
        unlimitedTimers={true}
        phaseDeadlineEpochMs={null}
        connectionStatus="connected"
        onSyncRoom={vi.fn()}
        onLeaveSpectate={onLeaveSpectate}
      />
    );

    expect(screen.getByText(/spectator mode/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^resign$/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /leave spectate/i }));
    expect(onLeaveSpectate).toHaveBeenCalledTimes(1);
  });

  it("shows Reconnect button when disconnected and exposes accessible emote toast", () => {
    const onReconnect = vi.fn();
    render(
      <MatchHeader
        roomId="DISC01"
        mode="ONE_PLAYER_BOT"
        phase="REVISION"
        realTurn={1}
        totalTurn={1}
        unlimitedTimers={true}
        phaseDeadlineEpochMs={null}
        connectionStatus="disconnected"
        onSyncRoom={vi.fn()}
        onReconnect={onReconnect}
        activeEmote={{
          seatIndex: 0,
          senderName: "Alice",
          emote: "GLHF",
          sentEpochMs: 1000,
        }}
      />
    );

    const reconnectBtn = screen.getByRole("button", { name: /reconnect/i });
    fireEvent.click(reconnectBtn);
    expect(onReconnect).toHaveBeenCalledTimes(1);

    const toast = screen.getByTestId("emote-toast");
    expect(toast).toHaveAttribute("role", "status");
    expect(toast).toHaveAttribute("aria-live", "polite");
  });

  it("requires two-step inline confirmation before calling onCloseRoom", () => {
    const onCloseRoom = vi.fn();
    render(
      <MatchHeader
        roomId="CLS01"
        mode="ONE_PLAYER_BOT"
        phase="REVISION"
        realTurn={2}
        totalTurn={2}
        unlimitedTimers={true}
        phaseDeadlineEpochMs={null}
        connectionStatus="connected"
        onSyncRoom={vi.fn()}
        onCloseRoom={onCloseRoom}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /close room/i }));
    expect(onCloseRoom).not.toHaveBeenCalled();
    const confirmCloseBtn = screen.getByRole("button", { name: /confirm close/i });
    expect(confirmCloseBtn).toHaveTextContent(/^Confirm$/);
    expect(screen.getByRole("button", { name: /^cancel$/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^cancel$/i }));
    expect(onCloseRoom).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /close room/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /close room/i }));
    fireEvent.click(screen.getByRole("button", { name: /confirm close/i }));
    expect(onCloseRoom).toHaveBeenCalledTimes(1);
  });

  it("keeps resign confirmation open across turn updates and supports Hide/Show IDE toggle", () => {
    const onResign = vi.fn();
    const onToggleIdeHidden = vi.fn();
    const { rerender } = render(
      <MatchHeader
        roomId="IDE01"
        mode="ONE_PLAYER_BOT"
        phase="REVISION"
        realTurn={1}
        totalTurn={1}
        unlimitedTimers={true}
        phaseDeadlineEpochMs={null}
        connectionStatus="connected"
        onSyncRoom={vi.fn()}
        onResign={onResign}
        ideHidden={false}
        onToggleIdeHidden={onToggleIdeHidden}
      />
    );

    const hideBtn = screen.getByRole("button", { name: /hide ide/i });
    expect(hideBtn).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(hideBtn);
    expect(onToggleIdeHidden).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: /^resign$/i }));
    expect(screen.getByRole("button", { name: /confirm resign/i })).toBeInTheDocument();

    rerender(
      <MatchHeader
        roomId="IDE01"
        mode="ONE_PLAYER_BOT"
        phase="EXECUTING"
        realTurn={2}
        totalTurn={3}
        unlimitedTimers={true}
        phaseDeadlineEpochMs={null}
        connectionStatus="connected"
        onSyncRoom={vi.fn()}
        onResign={onResign}
        ideHidden={true}
        onToggleIdeHidden={onToggleIdeHidden}
      />
    );

    expect(screen.getByRole("button", { name: /confirm resign/i })).toBeInTheDocument();
    const showBtn = screen.getByRole("button", { name: /show ide/i });
    expect(showBtn).toHaveAttribute("aria-pressed", "true");
  });

  it("formats header turn counter using maxTurns when provided", () => {
    const { rerender } = render(
      <MatchHeader
        roomId="MAXT1"
        mode="ONE_PLAYER_BOT"
        phase="REVISION"
        realTurn={3}
        totalTurn={6}
        maxTurns={45}
        unlimitedTimers={true}
        phaseDeadlineEpochMs={null}
        connectionStatus="connected"
        onSyncRoom={vi.fn()}
      />
    );
    expect(screen.getByText("1P vs Bot")).toBeInTheDocument();
    expect(screen.getByTestId("header-phase-badge")).toHaveTextContent("Revision");
    expect(screen.getByTestId("header-turn-counters")).toHaveTextContent("Turn 3/45");

    rerender(
      <MatchHeader
        roomId="MAXT1"
        mode="ONE_PLAYER_BOT"
        phase="REVISION"
        realTurn={3}
        totalTurn={6}
        maxTurns={0}
        unlimitedTimers={true}
        phaseDeadlineEpochMs={null}
        connectionStatus="connected"
        onSyncRoom={vi.fn()}
      />
    );
    expect(screen.getByTestId("header-turn-counters")).toHaveTextContent("Turn 3");
    expect(screen.getByTestId("header-turn-counters")).not.toHaveTextContent("/");
  });
});
