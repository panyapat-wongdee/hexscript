import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TileInspector } from "@/components/game/TileInspector";
import type { PlayerSummaryView, TileView } from "@/types/hexscript";

describe("TileInspector terrain telemetry", () => {
  afterEach(() => {
    cleanup();
  });

  const players: PlayerSummaryView[] = [
    {
      seatIndex: 0,
      displayName: "You",
      bot: false,
      botDifficulty: null,
      joined: true,
      submittedInitialPlan: true,
      autoPlay: false,
      defeated: false,
      budget: 500,
      ownedRegionCount: 1,
      cityCenterRow: 0,
      cityCenterCol: 0,
      crewRow: 0,
      crewCol: 0,
    },
  ];

  it("displays Obstacle (Impassable) even in FOG while keeping owner/deposit hidden", () => {
    const tiles: TileView[] = [
      {
        row: 2,
        col: 2,
        visibility: "FOG",
        ownerSeat: null,
        type: "HIDDEN",
        deposit: null,
        terrain: "OBSTACLE",
      },
    ];
    render(
      <TileInspector
        selectedTile={{ row: 2, col: 2 }}
        tiles={tiles}
        players={players}
        viewerSeat={0}
      />
    );
    expect(screen.getByText("Obstacle (Impassable)")).toBeInTheDocument();
    expect(screen.getAllByText("Hidden in Fog").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("Hidden").length).toBeGreaterThanOrEqual(2);
  });

  it("displays Gold Vein (2× Interest) for GOLD_VEIN tiles", () => {
    const tiles: TileView[] = [
      {
        row: 1,
        col: 1,
        visibility: "OWNED",
        ownerSeat: 0,
        type: "TERRITORY",
        deposit: 120,
        terrain: "GOLD_VEIN",
      },
    ];
    render(
      <TileInspector
        selectedTile={{ row: 1, col: 1 }}
        tiles={tiles}
        players={players}
        viewerSeat={0}
      />
    );
    expect(screen.getByText("Gold Vein (2× Interest)")).toBeInTheDocument();
  });

  it("displays hex distance, relocate cost from viewer crew, and copy coord button", () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    const tiles: TileView[] = [
      {
        row: 4,
        col: 5,
        visibility: "NEUTRAL",
        ownerSeat: null,
        type: "NEUTRAL",
        deposit: 0,
        terrain: "NORMAL",
      },
    ];
    render(
      <TileInspector
        selectedTile={{ row: 4, col: 5 }}
        tiles={tiles}
        players={players}
        viewerSeat={0}
        viewerCrewCoord={{ row: 2, col: 5 }}
      />
    );

    expect(screen.getByTestId("tile-relocate-estimate")).toHaveTextContent("6 hexes · 40 budget");
    fireEvent.click(screen.getByRole("button", { name: /copy/i }));
    expect(writeText).toHaveBeenCalledWith("4, 5");
  });

  it("omits defeated players from stationed City Crew and colors Seat 0 default in spectator mode", () => {
    const modifiedPlayers = players.map((p) =>
      p.seatIndex === 1 ? { ...p, defeated: true, crewRow: 1, crewCol: 1 } : { ...p, crewRow: 1, crewCol: 1 }
    );
    const tiles: TileView[] = [
      {
        row: 1,
        col: 1,
        visibility: "OWNED",
        ownerSeat: 0,
        type: "CITY_CENTER",
        deposit: 100,
        terrain: "NORMAL",
      },
    ];
    render(
      <TileInspector
        selectedTile={{ row: 1, col: 1 }}
        tiles={tiles}
        players={modifiedPlayers}
        viewerSeat={-1}
      />
    );

    expect(screen.queryByText(/Bot/)).not.toBeInTheDocument();
    const seat0Badge = screen.getByText(/\(P1\)/);
    expect(seat0Badge.className).toContain("bg-primary");
    expect(seat0Badge.className).not.toContain("destructive");
  });

  it("supports floating pill variant that returns null when unselected and closes on button click", () => {
    const onClose = vi.fn();
    const tiles: TileView[] = [
      {
        row: 1,
        col: 2,
        visibility: "OWNED",
        ownerSeat: 0,
        type: "TERRITORY",
        deposit: 145,
        terrain: "GOLD_VEIN",
      },
    ];
    const { container, rerender } = render(
      <TileInspector
        variant="floating"
        selectedTile={null}
        tiles={tiles}
        players={players}
        viewerSeat={0}
        onClose={onClose}
      />
    );
    expect(container.firstChild).toBeNull();

    rerender(
      <TileInspector
        variant="floating"
        selectedTile={{ row: 1, col: 2 }}
        tiles={tiles}
        players={players}
        viewerSeat={0}
        onClose={onClose}
      />
    );
    const pill = screen.getByTestId("floating-tile-pill");
    expect(pill).toHaveTextContent("(1, 2)");
    expect(pill).toHaveTextContent("145");
    expect(pill).toHaveTextContent(/Gold Vein/i);
    fireEvent.click(screen.getByRole("button", { name: /close tile inspector/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
