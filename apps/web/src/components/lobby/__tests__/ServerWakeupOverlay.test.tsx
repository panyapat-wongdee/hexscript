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
});
