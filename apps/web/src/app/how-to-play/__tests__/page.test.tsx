import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import HowToPlayPage from "@/app/how-to-play/page";

vi.mock("next/image", () => ({
  default: function MockImage(props: {
    src: string;
    alt: string;
    width?: number;
    height?: number;
    fill?: boolean;
    className?: string;
  }) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={props.src}
        alt={props.alt}
        width={props.width}
        height={props.height}
        className={props.className}
      />
    );
  },
}));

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

  it("renders all 8 visual guide screenshots from /howToPlay/", () => {
    render(<HowToPlayPage />);

    const expectedSrcs = [
      "/howToPlay/main.png",
      "/howToPlay/configuration.png",
      "/howToPlay/constructionPlanP1.png",
      "/howToPlay/constructionPlanP2.png",
      "/howToPlay/editPlan.png",
      "/howToPlay/territory.png",
      "/howToPlay/betweenTurn.png",
      "/howToPlay/finish.png",
    ];

    const images = screen.getAllByRole("img");
    const srcs = images.map((img) => img.getAttribute("src"));
    for (const expectedSrc of expectedSrcs) {
      expect(srcs).toContain(expectedSrc);
    }
  });
});
