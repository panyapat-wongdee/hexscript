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
    expect(screen.getByText(/closes in/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^resign$/i }));
    expect(screen.getByRole("button", { name: /confirm/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /confirm/i }));
    expect(onResign).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: /glhf/i }));
    expect(onSendEmote).toHaveBeenCalledWith("GLHF");
  });
});
