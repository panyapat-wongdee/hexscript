import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import HowToPlayPage from "@/app/how-to-play/page";

describe("HowToPlayPage", () => {
  it("renders lifecycle phases, Fog-of-War rules, and Back to Lobby link", () => {
    render(<HowToPlayPage />);

    expect(
      screen.getByRole("heading", { name: /how to play hexscript/i })
    ).toBeInTheDocument();
    expect(screen.queryByText("Field Manual")).not.toBeInTheDocument();
    expect(
      screen.queryByText("HexScript Specification")
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("navigation", { name: /guide sections/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("progressbar", { name: /guide reading progress/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /back to lobby/i })
    ).toHaveAttribute("href", "/");

    for (const phase of [
      "LOBBY",
      "INIT_PLANNING",
      "REVISION",
      "EXECUTING",
      "GAME_OVER",
    ]) {
      expect(screen.getByText(phase)).toBeInTheDocument();
    }

    expect(
      screen.getByText(/fog-of-war & privacy rules/i)
    ).toBeInTheDocument();
  });

  it("documents HexScript actions, radar expressions, built-in variables, and exponent operator", () => {
    const { container } = render(<HowToPlayPage />);
    const text = container.textContent ?? "";

    for (const token of [
      "move <dir>",
      "invest <expr>",
      "collect <expr>",
      "shoot <dir> <expr>",
      "relocate",
      "done",
      "opponent",
      "nearby <dir>",
      "rows",
      "cols",
      "currow",
      "curcol",
      "budget",
      "deposit",
      "int",
      "maxdeposit",
      "random",
      "turn",
      "centerrow",
      "centercol",
      "canmove <dir>",
      "min(a, b)",
      "max(a, b)",
      "abs(a)",
      "==",
      "!=",
      "&&",
      "||",
      "Dry-Run Simulator",
      "^",
    ]) {
      expect(text).toContain(token);
    }

    expect(text).toContain("Operators & Precedence (High → Low)");
    expect(text).toContain("0-based row of your City Crew (0 to rows - 1)");
    expect(text).toContain("0-based column of your City Crew (0 to cols - 1)");
    expect(text).toContain("next power-of-10 upper bound");
    expect(text).toContain("GOLD_VEIN");
    expect(text).toContain("OBSTACLE");
    expect(text).toContain("Fog of War (Practice)");
    expect(text).not.toContain("1-based");
    expect(text).not.toContain("6-digit");
  });

  it("renders interactive HexScript walkthrough cards with zero legacy UPBEAT screenshots", () => {
    const { container } = render(<HowToPlayPage />);

    expect(screen.getByTestId("walkthrough-gallery")).toBeInTheDocument();
    expect(screen.getByTestId("walkthrough-diagram-lobby")).toBeInTheDocument();
    expect(container.innerHTML).not.toContain("/howToPlay/");

    // Click Step 4 (Tactical Hex Board & Terrain) and verify SVG diagram switches
    const boardBtn = screen.getByRole("button", { name: /Tactical Hex Board/i });
    fireEvent.click(boardBtn);
    expect(boardBtn).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("walkthrough-diagram-board")).toBeInTheDocument();

    // Next button advances to Step 5 (Live Execution & Action Feed)
    fireEvent.click(screen.getByRole("button", { name: /next walkthrough step/i }));
    expect(screen.getByTestId("walkthrough-diagram-execution")).toBeInTheDocument();

    // Verify Step 2 presets/domination, Step 3 semicolon-free syntax, and Step 4 Radius 3 Watchtower
    fireEvent.click(screen.getByRole("button", { name: /Match Rules/i }));
    const rulesDiagram = screen.getByTestId("walkthrough-diagram-rules");
    expect(rulesDiagram).toHaveTextContent("Quick Duel");
    expect(rulesDiagram).toHaveTextContent("Gold Rush Frontier");
    expect(rulesDiagram).toHaveTextContent("2 rounds");

    fireEvent.click(screen.getByRole("button", { name: /Monaco IDE/i }));
    const editorDiagram = screen.getByTestId("walkthrough-diagram-editor");
    expect(editorDiagram.textContent).not.toContain(";");

    fireEvent.click(screen.getByRole("button", { name: /Tactical Hex Board/i }));
    const boardDiagram = screen.getByTestId("walkthrough-diagram-board");
    expect(boardDiagram).toHaveTextContent("R3 VIS");
    expect(boardDiagram.textContent).not.toContain("+1 Vis");
    expect(boardDiagram.textContent).not.toContain("+1 VIS");
  });
});
