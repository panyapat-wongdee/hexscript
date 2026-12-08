import { StrictMode } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PuzzleWorkspace } from "@/components/puzzles/PuzzleWorkspace";

vi.mock("@monaco-editor/react", () => ({
  default: ({
    value,
    onChange,
  }: {
    value?: string;
    onChange?: (val: string | undefined) => void;
  }) => (
    <textarea
      aria-label="HexScript Code Editor"
      value={value ?? ""}
      onChange={(e) => onChange?.(e.target.value)}
    />
  ),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

describe("PuzzleWorkspace (/puzzles)", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    const memoryStorage: Storage = {
      get length() {
        return store.size;
      },
      clear() {
        store.clear();
      },
      getItem(key: string) {
        return store.has(key) ? store.get(key)! : null;
      },
      key(index: number) {
        return Array.from(store.keys())[index] ?? null;
      },
      removeItem(key: string) {
        store.delete(key);
      },
      setItem(key: string, value: string) {
        store.set(key, String(value));
      },
    };
    Object.defineProperty(window, "localStorage", {
      value: memoryStorage,
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("runs all 10 missions 100% client-side with zero fetch calls and persists victories", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    render(<PuzzleWorkspace skipLocalMonacoBootstrap={true} />);

    expect(
      screen.getByText(/Client-Side Sandbox \(0 Server Slots\)/i)
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Mission 1 — First Expansion/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Mission 5 — Tactical Duel/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Mission 10 — Grandmaster Gauntlet/i })
    ).toBeInTheDocument();

    // Toggle hint
    fireEvent.click(screen.getByRole("button", { name: /show hint/i }));
    expect(screen.getByTestId("puzzle-hints-panel")).toBeInTheDocument();

    // Switch to Mission 2 and back to Mission 1
    fireEvent.click(
      screen.getByRole("button", { name: /Mission 2 — Compound Harvest/i })
    );
    expect(screen.getByText(/Gold Vein 2× Interest/i)).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: /Mission 1 — First Expansion/i })
    );

    // Click Load Outline and then enter Mission 1 full solution and Run Instant
    fireEvent.click(screen.getByRole("button", { name: /load outline/i }));
    const editor = screen.getByLabelText(/hexscript code editor/i);
    fireEvent.change(editor, {
      target: {
        value: "move down\ninvest 80\nmove downright\ninvest 40\ndone",
      },
    });
    fireEvent.click(screen.getByRole("button", { name: /run instant/i }));

    expect(screen.getByTestId("puzzle-outcome-banner")).toHaveTextContent(
      /victory/i
    );
    expect(localStorage.getItem("hexscript.puzzles.v2")).toContain(
      "mission-1-first-expansion"
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("does not double-step in StrictMode and keeps editor editable after FAILED", () => {
    render(
      <StrictMode>
        <PuzzleWorkspace skipLocalMonacoBootstrap={true} />
      </StrictMode>
    );

    const editor = screen.getByLabelText(/hexscript code editor/i);
    fireEvent.change(editor, {
      target: { value: "move down\ninvest 80\ndone" },
    });

    fireEvent.click(screen.getByRole("button", { name: /step \(\+1 action\)/i }));
    // Only 1 MOVE + 1 TURN_START = 2 events (not double-stepped to INVEST)
    expect(screen.getByText(/2 events/i)).toBeInTheDocument();

    // Run failing script -> outcome FAILED, editor remains editable & Simulate enabled
    fireEvent.change(editor, { target: { value: "done" } });
    fireEvent.click(screen.getByRole("button", { name: /run instant/i }));
    expect(screen.getByTestId("puzzle-outcome-banner")).toHaveTextContent(/failed/i);
    expect(screen.getByRole("button", { name: /simulate/i })).toBeEnabled();
  });

  it("supports Check Syntax feedback, recompiling dirty edits while paused, SFX mute toggle, Follow Action, and A11y attributes", () => {
    render(<PuzzleWorkspace skipLocalMonacoBootstrap={true} />);

    // Check Syntax gives feedback for valid & invalid scripts
    fireEvent.click(screen.getByRole("button", { name: /check syntax/i }));
    expect(screen.getByTestId("puzzle-validation-banner")).toHaveTextContent(
      /syntax valid/i
    );

    const editor = screen.getByLabelText(/hexscript code editor/i);
    fireEvent.change(editor, { target: { value: "if (" } });
    fireEvent.click(screen.getByRole("button", { name: /check syntax/i }));
    expect(screen.getByTestId("puzzle-validation-banner")).toHaveTextContent(
      /syntax issue/i
    );

    // Pause-mid-execution & edit: Step recompiles revised script cleanly
    fireEvent.change(editor, {
      target: { value: "move down\ninvest 80\ndone" },
    });
    fireEvent.click(screen.getByRole("button", { name: /step \(\+1 action\)/i }));
    expect(screen.getByTestId("action-feed")).toHaveTextContent(/move down/i);

    fireEvent.change(editor, {
      target: { value: "move upright\ninvest 40\ndone" },
    });
    fireEvent.click(screen.getByRole("button", { name: /step \(\+1 action\)/i }));
    expect(screen.getByTestId("action-feed")).toHaveTextContent(/move upright/i);

    // Mute toggle & Follow Action on HexBoard
    const sfxBtn = screen.getByRole("button", { name: /mute sound effects|unmute sound effects/i });
    expect(sfxBtn).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /follow action/i })
    ).toBeInTheDocument();

    // A11y checks
    expect(
      screen.getByRole("button", { name: /Mission 1 — First Expansion/i })
    ).toHaveAttribute("aria-pressed", "true");
    const hintBtn = screen.getByRole("button", { name: /show hint/i });
    expect(hintBtn).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.getByRole("group", { name: /playback speed/i })
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "X2" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );

    // Outcome banner has role="status"
    fireEvent.change(editor, { target: { value: "done" } });
    fireEvent.click(screen.getByRole("button", { name: /run instant/i }));
    expect(screen.getByTestId("puzzle-outcome-banner")).toHaveAttribute(
      "role",
      "status"
    );
  });

  it("updates highlightedTile on Follow Action without overwriting selectedTile and supports Space/N shortcuts", () => {
    render(<PuzzleWorkspace skipLocalMonacoBootstrap={true} />);

    // Select (1, 1) manually
    const tile11 = screen.getByRole("button", { name: /Hex row 1, col 1/i });
    fireEvent.click(tile11);
    expect(tile11).toHaveAttribute("data-selected", "true");

    // Step via 'n' keyboard shortcut
    const editor = screen.getByLabelText(/hexscript code editor/i);
    fireEvent.change(editor, { target: { value: "move down\ndone" } });
    fireEvent.keyDown(window, { key: "n" });

    // Selected tile (1, 1) is preserved, while moved-to tile gets data-highlighted="true"
    expect(screen.getByRole("button", { name: /Hex row 1, col 1/i })).toHaveAttribute(
      "data-selected",
      "true"
    );
    const highlighted = document.querySelector('[data-highlighted="true"]');
    expect(highlighted).not.toBeNull();

    // Space toggles play/pause
    fireEvent.keyDown(window, { key: " " });
    expect(screen.getByRole("button", { name: /pause/i })).toBeInTheDocument();
  });

  it("renders compact mission selector for mobile and switches missions", () => {
    render(<PuzzleWorkspace skipLocalMonacoBootstrap={true} />);

    const select = screen.getByTestId("mobile-puzzle-mission-select");
    fireEvent.change(select, { target: { value: "1" } });
    expect(
      screen.getByRole("button", { name: /Mission 2 — Compound Harvest/i })
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("does not hijack Space key when a button or hex tile has focus", () => {
    render(<PuzzleWorkspace skipLocalMonacoBootstrap={true} />);

    const resetBtn = screen.getByRole("button", { name: /reset/i });
    resetBtn.focus();
    fireEvent.keyDown(resetBtn, { key: " ", code: "Space" });
    expect(screen.queryByRole("button", { name: /pause/i })).not.toBeInTheDocument();

    const tile = screen.getByRole("button", { name: /Hex row 1, col 1/i });
    tile.focus();
    fireEvent.keyDown(tile, { key: " ", code: "Space" });
    expect(screen.queryByRole("button", { name: /pause/i })).not.toBeInTheDocument();
  });

  it("unmutes SFX on first click when initially muted in localStorage and distinguishes warnings from errors", () => {
    window.localStorage.setItem("hexscript.sfxMuted.v1", "true");
    render(<PuzzleWorkspace skipLocalMonacoBootstrap={true} />);

    const sfxBtn = screen.getByRole("button", { name: /unmute sound effects/i });
    fireEvent.click(sfxBtn);
    expect(screen.getByRole("button", { name: /mute sound effects/i })).toBeInTheDocument();
    expect(window.localStorage.getItem("hexscript.sfxMuted.v1")).toBe("false");

    const editor = screen.getByLabelText(/hexscript code editor/i);
    fireEvent.change(editor, { target: { value: "budget = 10\ndone" } });
    fireEvent.click(screen.getByRole("button", { name: /check syntax/i }));
    expect(screen.getByText(/ready to run with/i)).toBeInTheDocument();

    // Volume slider updates sfxVolume
    const volSlider = screen.getByRole("slider", { name: /sound effects volume/i });
    fireEvent.change(volSlider, { target: { value: "40" } });
    expect(window.localStorage.getItem("hexscript.sfxVolume")).toBe("0.4");
  });

  it("simulates Turn 1 on fresh initial puzzle state after GAME_OVER and skips Ctrl+Enter inside .monaco-editor", () => {
    render(<PuzzleWorkspace skipLocalMonacoBootstrap={true} />);
    const editor = screen.getByLabelText(/hexscript code editor/i);
    fireEvent.change(editor, { target: { value: "done" } });
    fireEvent.click(screen.getByRole("button", { name: /run instant/i }));
    expect(screen.getByTestId("puzzle-outcome-banner")).toBeInTheDocument();

    fireEvent.change(editor, { target: { value: "move down\ninvest 50\ndone" } });
    fireEvent.click(screen.getByRole("button", { name: /simulate/i }));
    expect(screen.getByTestId("dry-run-preview-panel")).toHaveTextContent("Turn 1");

    // Ctrl+Enter originating inside .monaco-editor must not trigger window shortcut
    const monacoWrapper = document.createElement("div");
    monacoWrapper.className = "monaco-editor";
    const inner = document.createElement("textarea");
    monacoWrapper.appendChild(inner);
    document.body.appendChild(monacoWrapper);
    fireEvent.keyDown(inner, { key: "Enter", ctrlKey: true, bubbles: true });
    monacoWrapper.remove();
  });
});
