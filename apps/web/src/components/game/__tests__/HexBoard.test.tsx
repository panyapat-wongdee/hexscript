import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { HexBoard } from "@/components/game/HexBoard";
import { TileInspector } from "@/components/game/TileInspector";
import type { PlayerSummaryView, TileView } from "@/types/hexscript";

function buildPlayers(overrides?: Partial<PlayerSummaryView>[]): PlayerSummaryView[] {
  const defaults: PlayerSummaryView[] = [
    {
      seatIndex: 0,
      displayName: "Commander Alpha",
      bot: false,
      botDifficulty: null,
      joined: true,
      submittedInitialPlan: true,
      autoPlay: false,
      defeated: false,
      budget: 9500,
      ownedRegionCount: 2,
      cityCenterRow: 0,
      cityCenterCol: 0,
      crewRow: 1,
      crewCol: 0,
    },
    {
      seatIndex: 1,
      displayName: "Shadow Rival",
      bot: false,
      botDifficulty: null,
      joined: true,
      submittedInitialPlan: true,
      autoPlay: false,
      defeated: false,
      budget: null,
      ownedRegionCount: 2,
      cityCenterRow: null,
      cityCenterCol: null,
      crewRow: null,
      crewCol: null,
    },
  ];
  if (!overrides) {
    return defaults;
  }
  return defaults.map((player, index) => ({
    ...player,
    ...(overrides[index] ?? {}),
  }));
}

function buildSample4x4Tiles(): TileView[] {
  const tiles: TileView[] = [];
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      tiles.push({
        row,
        col,
        visibility: "FOG",
        ownerSeat: null,
        type: "HIDDEN",
        deposit: null,
      });
    }
  }

  const setTile = (tile: TileView) => {
    const idx = tile.row * 4 + tile.col;
    tiles[idx] = tile;
  };

  setTile({
    row: 0,
    col: 0,
    visibility: "OWNED",
    ownerSeat: 0,
    type: "CITY_CENTER",
    deposit: 500,
  });
  setTile({
    row: 1,
    col: 0,
    visibility: "OWNED",
    ownerSeat: 0,
    type: "TERRITORY",
    deposit: 220,
  });
  setTile({
    row: 1,
    col: 1,
    visibility: "SCOUTED",
    ownerSeat: null,
    type: "NEUTRAL",
    deposit: 75,
  });
  setTile({
    row: 2,
    col: 1,
    visibility: "SCOUTED",
    ownerSeat: 1,
    type: "CITY_CENTER",
    deposit: 310,
  });
  setTile({
    row: 0,
    col: 2,
    visibility: "ENEMY",
    ownerSeat: 1,
    type: "TERRITORY",
    deposit: 140,
  });
  setTile({
    row: 3,
    col: 0,
    visibility: "NEUTRAL",
    ownerSeat: null,
    type: "NEUTRAL",
    deposit: 0,
  });

  return tiles;
}

describe("HexBoard", () => {
  it("renders tile visibilities, city centers, deposits, and fog glyphs accurately", async () => {
    render(
      <HexBoard
        rows={4}
        cols={4}
        tiles={buildSample4x4Tiles()}
        players={buildPlayers()}
        viewerSeat={0}
        activeSeatIndex={0}
        selectedTile={{ row: 0, col: 0 }}
        highlightedTile={{ row: 2, col: 1 }}
        onSelectTile={vi.fn()}
      />
    );

    // 16 interactive hex cells
    const hexButtons = screen.getAllByRole("button", { name: /^Hex row /i });
    expect(hexButtons).toHaveLength(16);

    // Owned City Center
    const ownedCenter = screen.getByRole("button", {
      name: /Hex row 0, col 0, Owned, City Center, deposit 500/i,
    });
    expect(ownedCenter).toHaveAttribute("data-visibility", "OWNED");
    expect(ownedCenter).toHaveAttribute("data-tile-type", "CITY_CENTER");
    expect(ownedCenter).toHaveAttribute("data-selected", "true");
    expect(screen.getByTestId("city-center-0-0")).toBeInTheDocument();
    expect(screen.getByText("500")).toBeInTheDocument();

    // Owned Territory
    expect(screen.getByText("220")).toBeInTheDocument();

    // Scouted Neutral with deposit > 0
    const scoutedNeutral = screen.getByRole("button", {
      name: /Hex row 1, col 1, Scouted neutral, neutral, deposit 75/i,
    });
    expect(scoutedNeutral).toHaveAttribute("data-visibility", "SCOUTED");
    expect(screen.getByTestId("scouted-dot-1-1")).toBeInTheDocument();
    expect(screen.getByText("75")).toBeInTheDocument();

    // Scouted Enemy City Center
    const scoutedEnemy = screen.getByRole("button", {
      name: /Hex row 2, col 1, Scouted enemy, City Center, deposit 310/i,
    });
    expect(scoutedEnemy).toHaveAttribute("data-highlighted", "true");
    expect(screen.getByTestId("city-center-2-1")).toBeInTheDocument();
    expect(screen.getByText("310")).toBeInTheDocument();

    // Explicit ENEMY tile
    const enemyTile = screen.getByRole("button", {
      name: /Hex row 0, col 2, Enemy, territory, deposit 140/i,
    });
    expect(enemyTile).toHaveAttribute("data-visibility", "ENEMY");
    expect(screen.getByText("140")).toBeInTheDocument();

    // Neutral tile with 0 deposit does not show "0" clutter
    expect(screen.queryByText("0")).not.toBeInTheDocument();

    // Fog tiles show "?" glyph
    const fogTile = screen.getByRole("button", {
      name: /Hex row 3, col 3, Fog of war, Hidden/i,
    });
    expect(fogTile).toHaveAttribute("data-visibility", "FOG");
    expect(screen.getAllByText("?").length).toBeGreaterThanOrEqual(10);

    // Selection and highlight rings rendered
    expect(screen.getByTestId("selected-tile-ring")).toBeInTheDocument();
    expect(screen.getByTestId("highlighted-tile-ring")).toBeInTheDocument();

    // Legend is hidden by default until Board legend button is toggled
    expect(screen.queryByRole("region", { name: "Board Legend" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /board legend/i }));
    expect(screen.getByRole("region", { name: "Board Legend" })).toBeInTheDocument();
    for (const label of [
      "Owned",
      "City Center",
      "Enemy",
      "Scouted",
      "Neutral",
      "Fog",
    ]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("region", { name: "Board Legend" })).not.toBeInTheDocument();
  });

  it("renders visible City Crew markers and omits hidden fog opponent crew", () => {
    const { rerender } = render(
      <HexBoard
        rows={4}
        cols={4}
        tiles={buildSample4x4Tiles()}
        players={buildPlayers()}
        viewerSeat={0}
        activeSeatIndex={0}
        selectedTile={null}
        highlightedTile={null}
        onSelectTile={vi.fn()}
      />
    );

    const viewerCrew = screen.getByTestId("crew-marker-0");
    expect(viewerCrew).toHaveAttribute("data-crew-row", "1");
    expect(viewerCrew).toHaveAttribute("data-crew-col", "0");
    expect(screen.getByText("You")).toBeInTheDocument();

    // Opponent crew is hidden in fog (crewRow/crewCol === null)
    expect(screen.queryByTestId("crew-marker-1")).not.toBeInTheDocument();

    // Reveal opponent bot crew on (2, 1)
    rerender(
      <HexBoard
        rows={4}
        cols={4}
        tiles={buildSample4x4Tiles()}
        players={buildPlayers([
          {},
          { bot: true, crewRow: 2, crewCol: 1 },
        ])}
        viewerSeat={0}
        activeSeatIndex={1}
        selectedTile={null}
        highlightedTile={null}
        onSelectTile={vi.fn()}
      />
    );

    const enemyCrew = screen.getByTestId("crew-marker-1");
    expect(enemyCrew).toHaveAttribute("data-crew-row", "2");
    expect(enemyCrew).toHaveAttribute("data-crew-col", "1");
    expect(screen.getByText("Bot")).toBeInTheDocument();
  });

  it("calls onSelectTile on click and keyboard Enter/Space", async () => {
    const user = userEvent.setup();
    const onSelectTile = vi.fn();

    render(
      <HexBoard
        rows={4}
        cols={4}
        tiles={buildSample4x4Tiles()}
        players={buildPlayers()}
        viewerSeat={0}
        activeSeatIndex={0}
        selectedTile={null}
        highlightedTile={null}
        onSelectTile={onSelectTile}
      />
    );

    const targetHex = screen.getByRole("button", {
      name: /Hex row 1, col 1/i,
    });
    await user.click(targetHex);
    expect(onSelectTile).toHaveBeenCalledWith({ row: 1, col: 1 });

    const secondHex = screen.getByRole("button", {
      name: /Hex row 2, col 1/i,
    });
    secondHex.focus();
    await user.keyboard("{Enter}");
    expect(onSelectTile).toHaveBeenCalledWith({ row: 2, col: 1 });

    await user.keyboard(" ");
    expect(onSelectTile).toHaveBeenCalledTimes(3);
  });

  it("handles zoom toolbar controls and supports 30x30 boards", () => {
    const { container } = render(
      <HexBoard
        rows={30}
        cols={30}
        tiles={[]}
        players={buildPlayers()}
        viewerSeat={0}
        activeSeatIndex={0}
        selectedTile={null}
        highlightedTile={null}
        onSelectTile={vi.fn()}
      />
    );

    expect(screen.getByText("30 × 30")).toBeInTheDocument();
    expect(container.querySelectorAll('g[data-row][data-col]')).toHaveLength(
      900
    );

    const svg = screen.getByRole("group", {
      name: /30 by 30 tactical board/i,
    });
    expect(svg).toHaveAttribute("data-zoom", "1");
    expect(screen.getByTestId("board-zoom-level")).toHaveTextContent("100%");

    fireEvent.click(screen.getByRole("button", { name: /zoom in/i }));
    expect(svg).toHaveAttribute("data-zoom", "1.05");
    expect(screen.getByTestId("board-zoom-level")).toHaveTextContent("105%");

    fireEvent.click(screen.getByRole("button", { name: /^fit$/i }));
    expect(svg).toHaveAttribute("data-zoom", "1");
    expect(screen.getByTestId("board-zoom-level")).toHaveTextContent("100%");

    fireEvent.click(screen.getByRole("button", { name: /zoom out/i }));
    expect(svg).toHaveAttribute("data-zoom", "0.95");
    expect(screen.getByTestId("board-zoom-level")).toHaveTextContent("95%");
  }, 15_000);

  it("displays Fog-safe hover tooltip, drag-pans without false tile select, and renders active VFX overlay", async () => {
    const user = userEvent.setup();
    const onSelectTile = vi.fn();
    const onToggleFollow = vi.fn();

    render(
      <HexBoard
        rows={4}
        cols={4}
        tiles={buildSample4x4Tiles()}
        players={buildPlayers()}
        viewerSeat={0}
        activeSeatIndex={0}
        selectedTile={null}
        highlightedTile={null}
        onSelectTile={onSelectTile}
        followAction={true}
        onToggleFollowAction={onToggleFollow}
        vfxEffects={[
          {
            id: "shoot-1",
            kind: "SHOOT",
            fromRow: 1,
            fromCol: 0,
            targetRow: 0,
            targetCol: 2,
            label: "-50",
          },
        ]}
      />
    );

    // VFX overlay renders beam + floating damage label
    const vfxLayer = screen.getByTestId("hex-vfx-layer");
    expect(vfxLayer).toHaveTextContent("-50");
    expect(screen.getByTestId("vfx-shoot-shoot-1")).toBeInTheDocument();

    // Hover owned tile -> shows coordinates, owner, and deposit
    const ownedTile = screen.getByRole("button", {
      name: /Hex row 1, col 0/i,
    });
    fireEvent.mouseEnter(ownedTile);
    const tooltip = screen.getByTestId("hex-hover-tooltip");
    expect(tooltip).toHaveTextContent("(1, 0)");
    expect(tooltip).toHaveTextContent("220");

    // Hover fog tile -> shows Hidden in Fog only
    const fogTile = screen.getByRole("button", {
      name: /Hex row 3, col 3, Fog of war, Hidden/i,
    });
    fireEvent.mouseEnter(fogTile);
    expect(screen.getByTestId("hex-hover-tooltip")).toHaveTextContent(
      /hidden in fog/i
    );

    // Drag pan >= 10px via pointer events suppresses the subsequent click on a hex tile
    const prevPointerEvent = globalThis.PointerEvent;
    if (!globalThis.PointerEvent) {
      globalThis.PointerEvent = MouseEvent as unknown as typeof PointerEvent;
    }
    try {
      const container = screen.getByTestId("hex-board-scroll-container");
      fireEvent.pointerDown(container, { button: 0, clientX: 120, clientY: 120 });
      fireEvent.pointerMove(container, { clientX: 95, clientY: 100 });
      fireEvent.pointerUp(container, { clientX: 95, clientY: 100 });
      fireEvent.click(ownedTile);
      expect(onSelectTile).not.toHaveBeenCalled();
    } finally {
      if (!prevPointerEvent) {
        Reflect.deleteProperty(globalThis, "PointerEvent");
      }
    }

    // Normal click (< 5px) still selects tile
    await user.click(ownedTile);
    expect(onSelectTile).toHaveBeenCalledWith({ row: 1, col: 0 });

    // Toolbar Center Crew & Follow Action toggle present
    expect(
      screen.getByRole("button", { name: /center crew/i })
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /follow action/i }));
    expect(onToggleFollow).toHaveBeenCalledWith(false);
  });

  it("scrolls overflowing viewport when followAction is enabled and highlightedTile changes", () => {
    const tiles = buildSample4x4Tiles();
    const players = buildPlayers();
    const { rerender } = render(
      <HexBoard
        rows={4}
        cols={4}
        tiles={tiles}
        players={players}
        viewerSeat={0}
        activeSeatIndex={0}
        selectedTile={null}
        highlightedTile={null}
        followAction={true}
        onSelectTile={vi.fn()}
      />
    );

    const container = screen.getByTestId("hex-board-scroll-container");
    const scrollToSpy = vi.fn();
    Object.defineProperty(container, "scrollWidth", { value: 900, configurable: true });
    Object.defineProperty(container, "clientWidth", { value: 300, configurable: true });
    Object.defineProperty(container, "scrollHeight", { value: 900, configurable: true });
    Object.defineProperty(container, "clientHeight", { value: 300, configurable: true });
    container.scrollTo = scrollToSpy;

    rerender(
      <HexBoard
        rows={4}
        cols={4}
        tiles={tiles}
        players={players}
        viewerSeat={0}
        activeSeatIndex={0}
        selectedTile={null}
        highlightedTile={{ row: 3, col: 3 }}
        followAction={true}
        onSelectTile={vi.fn()}
      />
    );
    expect(scrollToSpy).toHaveBeenCalledTimes(1);

    scrollToSpy.mockClear();
    rerender(
      <HexBoard
        rows={4}
        cols={4}
        tiles={tiles}
        players={players}
        viewerSeat={0}
        activeSeatIndex={0}
        selectedTile={null}
        highlightedTile={{ row: 2, col: 2 }}
        followAction={false}
        onSelectTile={vi.fn()}
      />
    );
    expect(scrollToSpy).not.toHaveBeenCalled();
  });
});

describe("TileInspector", () => {
  it("shows empty prompt when no tile is selected", () => {
    render(
      <TileInspector
        selectedTile={null}
        tiles={buildSample4x4Tiles()}
        players={buildPlayers()}
        viewerSeat={0}
      />
    );

    expect(screen.getByText(/click any hex on the map/i)).toBeInTheDocument();
    expect(screen.getByText("currow")).toBeInTheDocument();
    expect(screen.getByText("curcol")).toBeInTheDocument();
  });

  it("displays 0-based coordinates, owner, deposit, and stationed crew for visible tiles", () => {
    render(
      <TileInspector
        selectedTile={{ row: 1, col: 0 }}
        tiles={buildSample4x4Tiles()}
        players={buildPlayers()}
        viewerSeat={0}
      />
    );

    expect(screen.getByText("(1, 0)")).toBeInTheDocument();
    expect(screen.getByText("currow 1, curcol 0")).toBeInTheDocument();
    expect(screen.getByText("OWNED")).toBeInTheDocument();
    expect(screen.getByText("Territory")).toBeInTheDocument();
    expect(screen.getAllByText("Commander Alpha (You)")).toHaveLength(2);
    expect(screen.getByText("220")).toBeInTheDocument();
  });

  it("hides fogged tile telemetry and shows Unclaimed for neutral tiles", () => {
    const { rerender } = render(
      <TileInspector
        selectedTile={{ row: 3, col: 3 }}
        tiles={buildSample4x4Tiles()}
        players={buildPlayers()}
        viewerSeat={0}
      />
    );

    expect(screen.getByText("FOG")).toBeInTheDocument();
    expect(screen.getAllByText("Hidden in Fog")).toHaveLength(2);
    expect(screen.getAllByText("Hidden")).toHaveLength(2);

    rerender(
      <TileInspector
        selectedTile={{ row: 1, col: 1 }}
        tiles={buildSample4x4Tiles()}
        players={buildPlayers()}
        viewerSeat={0}
      />
    );

    expect(screen.getByText("SCOUTED")).toBeInTheDocument();
    expect(screen.getByText("Neutral")).toBeInTheDocument();
    expect(screen.getByText("Unclaimed")).toBeInTheDocument();
    expect(screen.getByText("75")).toBeInTheDocument();
    expect(screen.getByText("None")).toBeInTheDocument();
  });

  it("renders hex-sim-preview-layer with trajectory, action rings, and UNCONFIRMED_FOG badge when simulationPreview is provided", () => {
    const mockPreview = {
      valid: true,
      diagnostics: [],
      runtimeError: null,
      estimateMode: "INITIAL_TURN_1" as const,
      simulatedTurn: 1,
      revCostDeducted: 0,
      revCostInsufficient: false,
      startCoord: { row: 1, col: 0 },
      finalCoord: { row: 1, col: 1 },
      startBudget: 1000,
      endBudget: 890,
      stepLimitReached: false,
      steps: [
        {
          index: 1,
          line: 1,
          action: "MOVE" as const,
          direction: "downright" as const,
          from: { row: 1, col: 0 },
          to: { row: 1, col: 1 },
          budgetAfter: 999,
          outcome: "UNCONFIRMED_FOG" as const,
          note: "Move downright (unconfirmed: FOG)",
        },
        {
          index: 2,
          line: 2,
          action: "INVEST" as const,
          amount: 50,
          from: { row: 1, col: 1 },
          to: { row: 1, col: 1 },
          budgetAfter: 948,
          outcome: "EXECUTED" as const,
          note: "Invest 50",
        },
        {
          index: 3,
          line: 3,
          action: "SHOOT" as const,
          direction: "down" as const,
          amount: 57,
          from: { row: 1, col: 1 },
          to: { row: 2, col: 1 },
          budgetAfter: 890,
          outcome: "EXECUTED" as const,
          note: "Shoot down 57",
        },
      ],
    };

    const { rerender } = render(
      <HexBoard
        rows={4}
        cols={4}
        tiles={buildSample4x4Tiles()}
        players={buildPlayers()}
        viewerSeat={0}
        activeSeatIndex={0}
        selectedTile={null}
        highlightedTile={null}
        onSelectTile={vi.fn()}
        simulationPreview={mockPreview}
      />
    );

    const layer = screen.getByTestId("hex-sim-preview-layer");
    expect(layer).toHaveClass("pointer-events-none");
    expect(screen.getByTestId("sim-step-badge-1")).toHaveTextContent("1?");
    expect(screen.getByTestId("sim-step-badge-2")).toHaveTextContent("2");
    expect(screen.getByTestId("sim-shoot-beam-3")).toBeInTheDocument();

    rerender(
      <HexBoard
        rows={4}
        cols={4}
        tiles={buildSample4x4Tiles()}
        players={buildPlayers()}
        viewerSeat={0}
        activeSeatIndex={0}
        selectedTile={null}
        highlightedTile={null}
        onSelectTile={vi.fn()}
        simulationPreview={null}
      />
    );
    expect(screen.queryByTestId("hex-sim-preview-layer")).not.toBeInTheDocument();
  });

  it("omits shoot beam for SKIPPED or INSUFFICIENT_BUDGET SHOOT steps", () => {
    render(
      <HexBoard
        rows={4}
        cols={4}
        tiles={buildSample4x4Tiles()}
        players={buildPlayers()}
        viewerSeat={0}
        activeSeatIndex={0}
        selectedTile={null}
        highlightedTile={null}
        onSelectTile={vi.fn()}
        simulationPreview={{
          valid: true,
          diagnostics: [],
          runtimeError: null,
          estimateMode: "INITIAL_TURN_1",
          simulatedTurn: 1,
          revCostDeducted: 0,
          revCostInsufficient: false,
          startCoord: { row: 1, col: 0 },
          finalCoord: { row: 1, col: 0 },
          startBudget: 10,
          endBudget: 9,
          stepLimitReached: false,
          steps: [
            {
              index: 1,
              line: 1,
              action: "SHOOT",
              direction: "up",
              amount: 500,
              from: { row: 1, col: 0 },
              to: { row: 1, col: 0 },
              budgetAfter: 9,
              outcome: "INSUFFICIENT_BUDGET",
              note: "Shoot up 500 skipped",
            },
          ],
        }}
      />
    );

    expect(screen.getByTestId("hex-sim-preview-layer")).toBeInTheDocument();
    expect(screen.queryByTestId("sim-shoot-beam-1")).not.toBeInTheDocument();
  });

  it("renders OBSTACLE (no ?) and GOLD_VEIN (even in Fog) with conditional legend items", () => {
    const baseTiles = buildSample4x4Tiles();
    const withTerrain = baseTiles.map((t) => {
      if (t.row === 0 && t.col === 3) {
        return { ...t, visibility: "FOG" as const, type: "HIDDEN" as const, terrain: "OBSTACLE" as const };
      }
      if (t.row === 3 && t.col === 0) {
        return { ...t, visibility: "FOG" as const, type: "HIDDEN" as const, terrain: "GOLD_VEIN" as const };
      }
      if (t.row === 1 && t.col === 1) {
        return { ...t, terrain: "GOLD_VEIN" as const };
      }
      return t;
    });

    const { rerender } = render(
      <HexBoard
        rows={4}
        cols={4}
        tiles={baseTiles}
        players={buildPlayers()}
        viewerSeat={0}
        activeSeatIndex={0}
        selectedTile={null}
        highlightedTile={null}
        onSelectTile={vi.fn()}
      />
    );
    expect(screen.queryByText(/Gold Vein/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Obstacle/i)).not.toBeInTheDocument();

    rerender(
      <HexBoard
        rows={4}
        cols={4}
        tiles={withTerrain}
        players={buildPlayers()}
        viewerSeat={0}
        activeSeatIndex={0}
        selectedTile={null}
        highlightedTile={null}
        onSelectTile={vi.fn()}
      />
    );

    expect(screen.getByTestId("obstacle-glyph-0-3")).toBeInTheDocument();
    const obstacleButton = screen.getByRole("button", {
      name: /Hex row 0, col 3.*Obstacle \(Impassable\)/i,
    });
    expect(obstacleButton).toHaveAttribute("data-terrain", "OBSTACLE");
    expect(obstacleButton.textContent).not.toContain("?");

    expect(screen.getByTestId("gold-vein-glyph-3-0")).toBeInTheDocument();
    expect(screen.getByTestId("gold-vein-glyph-1-1")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /board legend/i }));
    expect(screen.getByText(/Gold Vein \(2× Interest\)/i)).toBeInTheDocument();
    expect(screen.getByText(/^Obstacle$/i)).toBeInTheDocument();
  });

  it("strictly increases SVG pixel width when zooming in from 100% to 105% on small 8x8 board", () => {
    const tiles: TileView[] = [];
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        tiles.push({
          row: r,
          col: c,
          visibility: "NEUTRAL",
          ownerSeat: null,
          type: "NEUTRAL",
          deposit: 0,
        });
      }
    }

    render(
      <HexBoard
        rows={8}
        cols={8}
        tiles={tiles}
        players={buildPlayers()}
        viewerSeat={0}
        activeSeatIndex={0}
        selectedTile={null}
        highlightedTile={null}
        onSelectTile={vi.fn()}
      />
    );

    const container = screen.getByTestId("hex-board-scroll-container");
    Object.defineProperty(container, "clientWidth", { value: 800, configurable: true });

    const svg = screen.getByRole("group", { name: /HexScript 8 by 8 tactical board/i });
    const zoomInBtn = screen.getByRole("button", { name: /zoom in/i });
    fireEvent.click(zoomInBtn);

    const widthPx = parseInt(svg.style.width, 10);
    expect(widthPx).toBeGreaterThan(800);
  });

  it("allows plain wheel scrolling and only intercepts Ctrl/Meta+wheel for zoom", () => {
    render(
      <HexBoard
        rows={4}
        cols={4}
        tiles={buildSample4x4Tiles()}
        players={buildPlayers()}
        viewerSeat={0}
        activeSeatIndex={0}
        selectedTile={null}
        highlightedTile={null}
        onSelectTile={vi.fn()}
      />
    );

    const container = screen.getByTestId("hex-board-scroll-container");
    const plainWheel = new WheelEvent("wheel", { deltaY: -100, cancelable: true });
    container.dispatchEvent(plainWheel);
    expect(plainWheel.defaultPrevented).toBe(false);
    expect(screen.getByTestId("board-zoom-level")).toHaveTextContent("100%");

    const ctrlWheel = new WheelEvent("wheel", { deltaY: -100, ctrlKey: true, cancelable: true });
    act(() => {
      container.dispatchEvent(ctrlWheel);
    });
    expect(ctrlWheel.defaultPrevented).toBe(true);
    expect(screen.getByTestId("board-zoom-level")).toHaveTextContent("105%");
  });

  it("toggles Coords and 6-direction Compass overlays", () => {
    const interiorPlayers = buildPlayers().map((p) =>
      p.seatIndex === 0 ? { ...p, crewRow: 1, crewCol: 1 } : p
    );
    render(
      <HexBoard
        rows={4}
        cols={4}
        tiles={buildSample4x4Tiles()}
        players={interiorPlayers}
        viewerSeat={0}
        activeSeatIndex={0}
        selectedTile={null}
        highlightedTile={null}
        onSelectTile={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /coords/i }));
    expect(screen.getByTestId("hex-coords-overlay")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /compass/i }));
    const compass = screen.getByTestId("hex-compass-overlay");
    expect(compass).toBeInTheDocument();
    expect(compass).toHaveTextContent("1");
    expect(compass).toHaveTextContent("6");
  });

  it("renders matching Watchtower cyan and Ruin purple legend swatches", () => {
    const tilesWithTerrain = buildSample4x4Tiles().map((t, idx) =>
      idx === 0 ? { ...t, terrain: "WATCHTOWER" as const } : t
    );
    const { container } = render(
      <HexBoard
        rows={4}
        cols={4}
        tiles={tilesWithTerrain}
        players={buildPlayers()}
        viewerSeat={0}
        activeSeatIndex={0}
        selectedTile={null}
        highlightedTile={null}
        onSelectTile={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /board legend/i }));
    expect(container.innerHTML).toContain("border-[#67e8f9]");
    expect(container.innerHTML).toContain("border-[#d8b4fe]");
  });

  it("hides defeated player crew markers and clears active pointers on pointerLeave", () => {
    const players = buildPlayers().map((p) =>
      p.seatIndex === 1 ? { ...p, defeated: true } : p
    );
    const { container } = render(
      <HexBoard
        rows={4}
        cols={4}
        tiles={buildSample4x4Tiles()}
        players={players}
        viewerSeat={0}
        activeSeatIndex={0}
        selectedTile={null}
        highlightedTile={null}
        onSelectTile={vi.fn()}
      />
    );
    expect(container.querySelector('[data-testid="crew-marker-0"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="crew-marker-1"]')).toBeNull();

    const scrollEl = screen.getByTestId("hex-board-scroll-container");
    fireEvent.pointerDown(scrollEl, { pointerId: 1, button: 0, clientX: 50, clientY: 50 });
    fireEvent.pointerLeave(scrollEl, { pointerId: 1, clientX: 200, clientY: 200 });
    // Next single-finger pointerDown with a new pointerId must NOT activate pinch-zoom
    fireEvent.pointerDown(scrollEl, { pointerId: 2, button: 0, clientX: 60, clientY: 60 });
    fireEvent.pointerMove(scrollEl, { pointerId: 2, clientX: 80, clientY: 80 });
    fireEvent.pointerUp(scrollEl, { pointerId: 2, clientX: 80, clientY: 80 });
    expect(screen.getByText("100%")).toBeInTheDocument();
  });

  it("renders distinct Seat 1 (teal) and Seat 2 (rose) colors in spectator/replay mode (viewerSeat=-1)", () => {
    const spectatorTiles: TileView[] = [
      { row: 0, col: 0, visibility: "OWNED", ownerSeat: 0, type: "CITY_CENTER", deposit: 100 },
      { row: 0, col: 1, visibility: "OWNED", ownerSeat: 0, type: "TERRITORY", deposit: 25 },
      { row: 1, col: 0, visibility: "ENEMY", ownerSeat: 1, type: "CITY_CENTER", deposit: 100 },
      { row: 1, col: 1, visibility: "ENEMY", ownerSeat: 1, type: "TERRITORY", deposit: 25 },
    ];
    const { container } = render(
      <HexBoard
        rows={2}
        cols={2}
        tiles={spectatorTiles}
        players={buildPlayers()}
        viewerSeat={-1}
        activeSeatIndex={0}
        selectedTile={null}
        highlightedTile={null}
        onSelectTile={vi.fn()}
      />
    );

    const seat0Tile = container.querySelector('[data-row="0"][data-col="1"] polygon');
    const seat1Tile = container.querySelector('[data-row="1"][data-col="1"] polygon');
    const seat0Crown = container.querySelector('[data-testid="city-center-0-0"]');
    const seat1Crown = container.querySelector('[data-testid="city-center-1-0"]');

    expect(seat0Tile?.getAttribute("fill")).toBe("#0b3632");
    expect(seat1Tile?.getAttribute("fill")).toBe("#381722");
    expect(seat0Crown?.getAttribute("fill")).toBe("#2dd4bf");
    expect(seat1Crown?.getAttribute("fill")).toBe("#fb7185");
    fireEvent.click(screen.getByRole("button", { name: /board legend/i }));
    expect(screen.getByText("Seat 1")).toBeInTheDocument();
    expect(screen.getByText("Seat 2")).toBeInTheDocument();
  });

  it("recovers roving tabIndex to (0,0) when grid shrinks and uses pan-y touchAction at zoom 1", () => {
    const tiles4x4 = buildSample4x4Tiles();
    const { container, rerender } = render(
      <HexBoard
        rows={4}
        cols={4}
        tiles={tiles4x4}
        players={buildPlayers()}
        viewerSeat={0}
        activeSeatIndex={0}
        selectedTile={{ row: 3, col: 3 }}
        highlightedTile={null}
        onSelectTile={vi.fn()}
      />
    );

    const scrollEl = screen.getByTestId("hex-board-scroll-container");
    expect(scrollEl.style.touchAction).toBe("pan-y");

    // Two-finger pinch from 100% zoom updates zoom level cleanly
    const prevPE = globalThis.PointerEvent;
    class TestPointerEvent extends MouseEvent {
      readonly pointerId: number;
      readonly pointerType: string;
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init);
        this.pointerId = init.pointerId ?? 0;
        this.pointerType = init.pointerType ?? "mouse";
      }
    }
    globalThis.PointerEvent = TestPointerEvent as unknown as typeof PointerEvent;
    try {
      const pinchRender = render(
        <HexBoard
          rows={4}
          cols={4}
          tiles={tiles4x4}
          players={buildPlayers()}
          viewerSeat={0}
          activeSeatIndex={0}
          selectedTile={{ row: 0, col: 0 }}
          highlightedTile={null}
          onSelectTile={vi.fn()}
        />
      );
      const pinchScroll = pinchRender.getAllByTestId("hex-board-scroll-container").at(-1)!;
      fireEvent(pinchScroll, new TestPointerEvent("pointerdown", { bubbles: true, pointerId: 1, pointerType: "touch", clientX: 100, clientY: 100 }));
      fireEvent(pinchScroll, new TestPointerEvent("pointerdown", { bubbles: true, pointerId: 2, pointerType: "touch", clientX: 200, clientY: 100 }));
      fireEvent(pinchScroll, new TestPointerEvent("pointermove", { bubbles: true, pointerId: 2, pointerType: "touch", clientX: 300, clientY: 100 }));
      fireEvent(pinchScroll, new TestPointerEvent("pointerup", { bubbles: true, pointerId: 2, pointerType: "touch" }));
      fireEvent(pinchScroll, new TestPointerEvent("pointerup", { bubbles: true, pointerId: 1, pointerType: "touch" }));
      expect(pinchRender.getAllByTestId("board-zoom-level").at(-1)!).toHaveTextContent("200%");

      // Mouse drag acquires pointer capture
      const captureSpy = vi.fn();
      pinchScroll.setPointerCapture = captureSpy;
      fireEvent(pinchScroll, new TestPointerEvent("pointerdown", { bubbles: true, pointerId: 3, pointerType: "mouse", button: 0, clientX: 50, clientY: 50 }));
      expect(captureSpy).toHaveBeenCalledWith(3);
      fireEvent(pinchScroll, new TestPointerEvent("pointerup", { bubbles: true, pointerId: 3, pointerType: "mouse" }));
      pinchRender.unmount();
    } finally {
      globalThis.PointerEvent = prevPE;
    }

    const tiles2x2 = tiles4x4.filter((t) => t.row < 2 && t.col < 2);
    rerender(
      <HexBoard
        rows={2}
        cols={2}
        tiles={tiles2x2}
        players={buildPlayers()}
        viewerSeat={0}
        activeSeatIndex={0}
        selectedTile={{ row: 3, col: 3 }}
        highlightedTile={null}
        onSelectTile={vi.fn()}
      />
    );

    const tile00 = container.querySelector('[data-row="0"][data-col="0"]');
    expect(tile00?.getAttribute("tabindex")).toBe("0");
  });

  it("supports fine 1% zoom slider popover, Fit Height button, and unconditional focusRequest centering", () => {
    const { rerender } = render(
      <HexBoard
        rows={8}
        cols={8}
        tiles={[]}
        players={buildPlayers()}
        viewerSeat={0}
        activeSeatIndex={0}
        selectedTile={null}
        highlightedTile={null}
        followAction={false}
        focusRequest={null}
        onSelectTile={vi.fn()}
      />
    );

    const scrollEl = screen.getByTestId("hex-board-scroll-container");
    Object.defineProperty(scrollEl, "clientWidth", { value: 600, configurable: true });
    Object.defineProperty(scrollEl, "clientHeight", { value: 300, configurable: true });
    const scrollToSpy = vi.fn();
    scrollEl.scrollTo = scrollToSpy;

    // Open fine zoom slider and set 137%
    fireEvent.click(screen.getByTestId("board-zoom-level"));
    const fineSlider = screen.getByRole("slider", { name: /fine zoom level/i });
    fireEvent.change(fineSlider, { target: { value: "137" } });
    expect(screen.getByTestId("board-zoom-level")).toHaveTextContent("137%");

    const svg = screen.getByRole("group", { name: /HexScript 8 by 8 tactical board/i });
    expect(svg).toHaveAttribute("data-zoom", "1.37");

    // Fit Height computes vertical-fit zoom from clientHeight/clientWidth
    fireEvent.click(screen.getByRole("button", { name: /^fit height$/i }));
    const fittedZoom = Number(svg.getAttribute("data-zoom"));
    expect(fittedZoom).toBeLessThan(1);
    expect(fittedZoom).toBeGreaterThanOrEqual(0.25);

    // focusRequest pans board even when followAction is false
    rerender(
      <HexBoard
        rows={8}
        cols={8}
        tiles={[]}
        players={buildPlayers()}
        viewerSeat={0}
        activeSeatIndex={0}
        selectedTile={{ row: 4, col: 4 }}
        highlightedTile={{ row: 4, col: 4 }}
        followAction={false}
        focusRequest={{ row: 4, col: 4, seq: 1 }}
        onSelectTile={vi.fn()}
      />
    );
    expect(scrollToSpy).toHaveBeenCalledTimes(1);
  });

  it("uses stable viewport wrapper dimensions for Fit Height so scrollbar toggling cannot oscillate zoom", () => {
    render(
      <HexBoard
        rows={14}
        cols={14}
        tiles={[]}
        players={buildPlayers()}
        viewerSeat={0}
        activeSeatIndex={0}
        selectedTile={null}
        highlightedTile={null}
        onSelectTile={vi.fn()}
      />
    );

    const viewportEl = screen.getByTestId("hex-board-viewport");
    const scrollEl = screen.getByTestId("hex-board-scroll-container");
    Object.defineProperty(viewportEl, "clientWidth", { value: 700, configurable: true });
    Object.defineProperty(viewportEl, "clientHeight", { value: 500, configurable: true });
    // Simulate scrollbar narrowing scrollEl.clientWidth while viewportEl stays 700
    Object.defineProperty(scrollEl, "clientWidth", { value: 685, configurable: true });
    Object.defineProperty(scrollEl, "clientHeight", { value: 500, configurable: true });

    fireEvent.click(screen.getByRole("button", { name: /^fit height$/i }));
    const svg = screen.getByRole("group", { name: /HexScript 14 by 14 tactical board/i });
    const fittedHeight = Number.parseInt(svg.style.height || "0", 10);
    expect(fittedHeight).toBeGreaterThan(0);
    expect(fittedHeight).toBeLessThanOrEqual(500);

    // Second click with scrollEl.clientWidth widened to 700 must produce the exact same zoom
    Object.defineProperty(scrollEl, "clientWidth", { value: 700, configurable: true });
    const zoomFirst = svg.getAttribute("data-zoom");
    fireEvent.click(screen.getByRole("button", { name: /^fit height$/i }));
    expect(svg.getAttribute("data-zoom")).toBe(zoomFirst);
  });
});
