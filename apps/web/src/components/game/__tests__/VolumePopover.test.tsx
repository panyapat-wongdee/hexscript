import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VolumePopover } from "@/components/game/VolumePopover";

describe("VolumePopover", () => {
  afterEach(() => {
    cleanup();
  });

  it("toggles mute, opens volume slider popover, updates volume, and closes on Escape", () => {
    const onToggleMute = vi.fn();
    const onChangeVolume = vi.fn();

    render(
      <VolumePopover
        muted={false}
        volume={0.7}
        onToggleMute={onToggleMute}
        onChangeVolume={onChangeVolume}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Toggle sound effects" }));
    expect(onToggleMute).toHaveBeenCalledTimes(1);

    const settingsBtn = screen.getByRole("button", { name: "Sound volume settings" });
    fireEvent.click(settingsBtn);

    const slider = screen.getByRole("slider", { name: "Sound effects volume" });
    expect(slider).toBeInTheDocument();
    expect(slider).toHaveAttribute("step", "1");
    fireEvent.change(slider, { target: { value: "47" } });
    expect(onChangeVolume).toHaveBeenCalledWith(0.47);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("slider", { name: "Sound effects volume" })).not.toBeInTheDocument();
  });
});
