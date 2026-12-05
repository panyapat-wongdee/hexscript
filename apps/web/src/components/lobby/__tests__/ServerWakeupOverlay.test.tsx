import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ServerWakeupOverlay } from "@/components/lobby/ServerWakeupOverlay";

describe("ServerWakeupOverlay", () => {
  it("renders elapsed seconds and triggers onCancel when open, and renders nothing when closed", () => {
    const onCancel = vi.fn();
    const { rerender } = render(
      <ServerWakeupOverlay open={false} elapsedMs={5000} onCancel={onCancel} />
    );
    expect(screen.queryByTestId("server-wakeup-overlay")).not.toBeInTheDocument();

    rerender(
      <ServerWakeupOverlay open={true} elapsedMs={12_400} onCancel={onCancel} />
    );
    expect(screen.getByTestId("server-wakeup-overlay")).toBeInTheDocument();
    expect(screen.getByText(/12s elapsed/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /cancel/i }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("exposes dialog semantics, focuses Cancel, handles Escape/Tab, and restores focus on close", () => {
    const onCancel = vi.fn();
    const trigger = document.createElement("button");
    trigger.textContent = "Launch";
    document.body.appendChild(trigger);
    trigger.focus();

    const { rerender } = render(
      <ServerWakeupOverlay open={true} elapsedMs={1000} onCancel={onCancel} />
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveAttribute("aria-labelledby");
    const cancelBtn = screen.getByRole("button", { name: /cancel/i });
    expect(cancelBtn).toHaveFocus();

    fireEvent.keyDown(window, { key: "Tab" });
    expect(cancelBtn).toHaveFocus();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);

    rerender(
      <ServerWakeupOverlay open={false} elapsedMs={1000} onCancel={onCancel} />
    );
    expect(trigger).toHaveFocus();
    trigger.remove();
  });
});
