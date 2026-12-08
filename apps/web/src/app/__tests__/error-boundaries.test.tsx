import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import RouteError from "@/app/error";
import GlobalError from "@/app/global-error";
import NotFound from "@/app/not-found";

describe("App error boundaries and not-found page", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("RouteError logs error, shows message in non-production, hides it in production, and triggers reset", () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const reset = vi.fn();
    const err = Object.assign(new Error("Internal stack detail"), { digest: "DIGEST-123" });

    const { rerender } = render(<RouteError error={err} reset={reset} />);
    expect(consoleSpy).toHaveBeenCalled();
    expect(screen.getByText("Internal stack detail")).toBeInTheDocument();
    expect(screen.getByText(/Error ID: DIGEST-123/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(reset).toHaveBeenCalledTimes(1);

    vi.stubEnv("NODE_ENV", "production");
    rerender(<RouteError error={err} reset={reset} />);
    expect(screen.queryByText("Internal stack detail")).not.toBeInTheDocument();
    expect(
      screen.getByText(/unexpected client error occurred/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/Error ID: DIGEST-123/)).toBeInTheDocument();
  });

  it("GlobalError hides raw error.message in production and renders digest and reset button", () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("NODE_ENV", "production");
    const reset = vi.fn();
    const err = Object.assign(new Error("Secret root crash"), { digest: "GLOBAL-999" });

    render(<GlobalError error={err} reset={reset} />);
    expect(consoleSpy).toHaveBeenCalled();
    expect(screen.queryByText("Secret root crash")).not.toBeInTheDocument();
    expect(
      screen.getByText(/unexpected application error occurred/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/Error ID: GLOBAL-999/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it("NotFound renders 404 heading and Return to Lobby link", () => {
    render(<NotFound />);
    expect(
      screen.getByRole("heading", { name: /404 — Sector Not Found/i })
    ).toBeInTheDocument();
    const lobbyLink = screen.getByRole("link", { name: /return to lobby/i });
    expect(lobbyLink).toHaveAttribute("href", "/");
  });
});
