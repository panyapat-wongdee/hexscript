import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  PlaybackControls,
  canControlPlayback,
} from "@/components/game/PlaybackControls";

describe("PlaybackControls", () => {
  it("evaluates canControlPlayback permissions for 1P, 2P, and spectators", () => {
    expect(canControlPlayback("ONE_PLAYER_BOT", "EXECUTING", 0, 1)).toBe(true);
    expect(canControlPlayback("TWO_PLAYER_ONLINE", "EXECUTING", 0, 0)).toBe(true);
    expect(canControlPlayback("TWO_PLAYER_ONLINE", "EXECUTING", 0, 1)).toBe(false);
    expect(canControlPlayback("ONE_PLAYER_BOT", "EXECUTING", -1, 0)).toBe(false);
    expect(canControlPlayback("ONE_PLAYER_BOT", "LOBBY", 0, 0)).toBe(true);
  });

  it("dispatches pause, step, speed, and auto-play callbacks", () => {
    const onExecuteTurn = vi.fn();
    const onSetAutoPlay = vi.fn();
    const onSetPlayback = vi.fn();
    const onStepPlayback = vi.fn();

    render(
      <PlaybackControls
        mode="ONE_PLAYER_BOT"
        phase="EXECUTING"
        viewerSeat={0}
        activeSeatIndex={0}
        paused={true}
        speed="X1"
        autoPlay={false}
        onExecuteTurn={onExecuteTurn}
        onSetAutoPlay={onSetAutoPlay}
        onSetPlayback={onSetPlayback}
        onStepPlayback={onStepPlayback}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /resume/i }));
    expect(onSetPlayback).toHaveBeenCalledWith(false, null);

    fireEvent.click(screen.getByRole("button", { name: /step/i }));
    expect(onStepPlayback).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "X4" }));
    expect(onSetPlayback).toHaveBeenCalledWith(null, "X4");

    fireEvent.click(screen.getByRole("switch"));
    expect(onSetAutoPlay).toHaveBeenCalledWith(true);
  });
});
