import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import HowToPlayPage from "@/app/how-to-play/page";
import { EXAMPLE_PLAN } from "@/components/how-to-play/guideData";
import { validateHexScript } from "@/lib/hexscriptValidator";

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
      expect(screen.getAllByText(phase).length).toBeGreaterThanOrEqual(1);
    }

    expect(
      screen.getByText(/fog-of-war & privacy rules/i)
    ).toBeInTheDocument();

    // New inline SVG diagrams & balance rules
    expect(screen.getByTestId("guide-diagram-lifecycle")).toBeInTheDocument();
    expect(screen.getByTestId("guide-diagram-compass")).toBeInTheDocument();
    expect(screen.getByTestId("guide-diagram-terrain")).toBeInTheDocument();
    expect(screen.getByTestId("guide-diagram-radar")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /try puzzle mission 1/i })
    ).toHaveAttribute("href", "/puzzles/mission-1-first-expansion");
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
    expect(text).toContain("FORTRESS");
    expect(text).toContain("WATCHTOWER");
    expect(text).toContain("RUIN");
    expect(text).toContain("Fog of War (Practice)");
    expect(text).toContain("maxActionsPerTurn");
    expect(text).toContain("secondPlayerBudgetBonusPct");
    expect(text).toContain("City Crew resets to your City Center");
    expect(text).toContain("Owned Regions → Total Assets → Center Deposit");
    expect(text).not.toContain("1-based");
    expect(text).not.toContain("6-digit");

    // Starter script in guideData must pass HexScript v2 validator with 0 issues
    expect(validateHexScript(EXAMPLE_PLAN)).toEqual([]);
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
    const execDiagram = screen.getByTestId("walkthrough-diagram-execution");
    expect(execDiagram).toBeInTheDocument();
    expect(execDiagram).toHaveTextContent("Executing · Turn 4");

    // Verify Step 2 presets/domination, Step 3 semicolon-free syntax, and Step 4 Radius 3 Watchtower
    fireEvent.click(screen.getByRole("button", { name: /Match Rules/i }));
    const rulesDiagram = screen.getByTestId("walkthrough-diagram-rules");
    expect(rulesDiagram).toHaveTextContent("Quick Duel");
    expect(rulesDiagram).toHaveTextContent("Gold Rush Frontier");
    expect(rulesDiagram).toHaveTextContent("2 rounds");

    fireEvent.click(screen.getByRole("button", { name: /Monaco IDE/i }));
    const editorDiagram = screen.getByTestId("walkthrough-diagram-editor");
    expect(editorDiagram.textContent).not.toContain(";");
    expect(editorDiagram).toHaveTextContent("End Budget 1,948");

    fireEvent.click(screen.getByRole("button", { name: /Tactical Hex Board/i }));
    const boardDiagram = screen.getByTestId("walkthrough-diagram-board");
    expect(boardDiagram).toHaveTextContent("R3 VIS");
    expect(boardDiagram).toHaveTextContent("½ DMG");
    expect(boardDiagram).toHaveTextContent("+500");
    expect(boardDiagram.textContent).not.toContain("+1 Vis");
    expect(boardDiagram.textContent).not.toContain("+1 VIS");
  });
});
