import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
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
});
