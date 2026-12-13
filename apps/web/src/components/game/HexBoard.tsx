"use client";

import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { motion, useReducedMotion } from "motion/react";
import {
  Compass,
  Crosshair,
  Grid3x3,
  HelpCircle,
  Maximize2,
  MoveVertical,
  Navigation,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { RangeSlider } from "@/components/ui/range-slider";
import { TERRAIN_PALETTE } from "@/lib/boardPalette";
import {
  HEX_DIRECTIONS,
  computeBoardMetrics,
  hexCenter,
  hexPolygonPoints,
  stepHexCoord,
  type HexCoord,
} from "@/lib/hexGeometry";
import { cn } from "@/lib/utils";
import type { TurnSimulationResult } from "@/lib/turnSimulator";
import type {
  PlaybackSpeed,
  PlayerSummaryView,
  TileView,
} from "@/types/hexscript";

export interface BoardVfxEffect {
  id: string;
  kind: "SHOOT" | "INVEST" | "COLLECT" | "RELOCATE" | "DEFEAT" | "VICTORY";
  targetRow: number;
  targetCol: number;
  fromRow?: number;
  fromCol?: number;
  label?: string;
}

export interface HexBoardProps {
  rows: number;
  cols: number;
  tiles: TileView[];
  players: PlayerSummaryView[];
  viewerSeat: number;
  activeSeatIndex: number;
  selectedTile: HexCoord | null;
  highlightedTile: HexCoord | null;
  focusRequest?: { row: number; col: number; seq: number } | null;
  onSelectTile: (coord: HexCoord) => void;
  vfxEffects?: BoardVfxEffect[];
  playbackSpeed?: PlaybackSpeed;
  simulationPreview?: TurnSimulationResult | null;
  followAction?: boolean;
  onToggleFollowAction?: (next: boolean) => void;
  floatingBottomLeft?: ReactNode;
  className?: string;
}

const SHOW_COORDS_KEY = "hexscript.board.showCoords";
const SHOW_COMPASS_KEY = "hexscript.board.showCompass";

function loadBoardFlag(key: string): boolean {
  try {
    if (typeof window !== "undefined" && typeof window.localStorage?.getItem === "function") {
      return window.localStorage.getItem(key) === "true";
    }
  } catch {
    // ignore storage errors
  }
  return false;
}

function saveBoardFlag(key: string, value: boolean): void {
  try {
    if (typeof window !== "undefined" && typeof window.localStorage?.setItem === "function") {
      window.localStorage.setItem(key, String(value));
    }
  } catch {
    // ignore storage errors
  }
}

interface HexGeometryItem {
  row: number;
  col: number;
  cx: number;
  cy: number;
  points: string;
  centerOutlinePoints: string;
  goldVeinOutlinePoints: string;
  goldVeinDiamondPoints: string;
}

interface HexTileGridProps {
  rows: number;
  cols: number;
  geometries: HexGeometryItem[];
  tileMap: Map<string, TileView>;
  viewerSeat: number;
  selectedTile: HexCoord | null;
  focusedTile: HexCoord | null;
  highlightedTile: HexCoord | null;
  isDenseGrid: boolean;
  onHoverCoord: (coord: HexCoord | null) => void;
  onFocusTile: (coord: HexCoord | null) => void;
  onTileClick: (row: number, col: number) => void;
  onTileKeyDown: (event: KeyboardEvent<SVGGElement>, row: number, col: number) => void;
}

interface HexTileProps {
  geom: HexGeometryItem;
  tile: TileView;
  viewerSeat: number;
  isSelected: boolean;
  isHighlighted: boolean;
  isTabStop: boolean;
  isDenseGrid: boolean;
  onHoverCoord: (coord: HexCoord | null) => void;
  onFocusTile: (coord: HexCoord | null) => void;
  onTileClick: (row: number, col: number) => void;
  onTileKeyDown: (event: KeyboardEvent<SVGGElement>, row: number, col: number) => void;
}

const HexTile = memo(function HexTile({
  geom,
  tile,
  viewerSeat,
  isSelected,
  isHighlighted,
  isTabStop,
  isDenseGrid,
  onHoverCoord,
  onFocusTile,
  onTileClick,
  onTileKeyDown,
}: HexTileProps) {
  const { row, col, cx, cy } = geom;
  const palette = getTilePalette(tile, viewerSeat);
  const {
    isFog,
    isOwned,
    isEnemy,
    isScouted,
    isCityCenter,
    terrain,
    isObstacle,
    isGoldVein,
  } = classifyTile(tile, viewerSeat);
  const showDeposit =
    !isFog &&
    tile.deposit !== null &&
    (isOwned || isEnemy || tile.deposit > 0);

  return (
    <g
      role="button"
      tabIndex={isTabStop ? 0 : -1}
      aria-label={buildTileAriaLabel(tile, viewerSeat)}
      aria-pressed={isSelected}
      data-row={row}
      data-col={col}
      data-visibility={tile.visibility}
      data-tile-type={tile.type}
      data-terrain={terrain}
      data-selected={isSelected ? "true" : undefined}
      data-highlighted={isHighlighted ? "true" : undefined}
      onMouseEnter={() => onHoverCoord({ row, col })}
      onFocus={() => onFocusTile({ row, col })}
      onBlur={() => onFocusTile(null)}
      onClick={() => onTileClick(row, col)}
      onKeyDown={(event) => onTileKeyDown(event, row, col)}
      className="cursor-pointer outline-none"
    >
      <polygon
        points={geom.points}
        fill={palette.fill}
        stroke={palette.stroke}
        strokeWidth={palette.strokeWidth}
        strokeDasharray={palette.strokeDasharray}
      />

      {isCityCenter && (
        <>
          <polygon
            points={geom.centerOutlinePoints}
            fill="none"
            stroke={isOwned ? "#5eead4" : "#fda4af"}
            strokeWidth={1.1}
            strokeOpacity={0.7}
            pointerEvents="none"
          />
          <path
            d={`M ${cx - 6} ${cy - 3} L ${cx - 7} ${cy - 10} L ${cx - 3} ${cy - 6} L ${cx} ${cy - 12} L ${cx + 3} ${cy - 6} L ${cx + 7} ${cy - 10} L ${cx + 6} ${cy - 3} Z`}
            fill={isOwned ? "#2dd4bf" : "#fb7185"}
            pointerEvents="none"
            data-testid={`city-center-${row}-${col}`}
          />
        </>
      )}

      {isScouted && (
        <circle
          cx={cx + BASE_HEX_SIZE * 0.42}
          cy={cy - BASE_HEX_SIZE * 0.42}
          r={2.4}
          fill={isEnemy ? "#fb7185" : "#94a3b8"}
          pointerEvents="none"
          data-testid={`scouted-dot-${row}-${col}`}
        />
      )}

      {isGoldVein && (
        <g pointerEvents="none" data-testid={`gold-vein-glyph-${row}-${col}`}>
          <polygon
            points={geom.goldVeinOutlinePoints}
            fill="none"
            stroke="#f59e0b"
            strokeOpacity={0.75}
            strokeWidth={1.15}
          />
          <polygon
            points={geom.goldVeinDiamondPoints}
            fill="#fbbf24"
          />
        </g>
      )}
      {terrain === "FORTRESS" && (
        <g pointerEvents="none" data-testid={`fortress-glyph-${row}-${col}`}>
          <polygon
            points={geom.goldVeinOutlinePoints}
            fill="none"
            stroke={TERRAIN_PALETTE.FORTRESS.stroke}
            strokeOpacity={0.6}
            strokeWidth={1.1}
          />
          <path
            d={`M ${cx} ${cy - 15} L ${cx + 4.5} ${cy - 13} L ${cx + 4} ${cy - 8.5} Q ${cx} ${cy - 5.5} ${cx} ${cy - 5.5} Q ${cx} ${cy - 5.5} ${cx - 4} ${cy - 8.5} L ${cx - 4.5} ${cy - 13} Z`}
            fill={TERRAIN_PALETTE.FORTRESS.fill}
            stroke={TERRAIN_PALETTE.FORTRESS.stroke}
            strokeWidth={1}
          />
        </g>
      )}
      {terrain === "WATCHTOWER" && (
        <g pointerEvents="none" data-testid={`watchtower-glyph-${row}-${col}`}>
          <polygon
            points={geom.goldVeinOutlinePoints}
            fill="none"
            stroke={TERRAIN_PALETTE.WATCHTOWER.stroke}
            strokeOpacity={0.6}
            strokeWidth={1.1}
          />
          <circle
            cx={cx}
            cy={cy - 10.5}
            r={4.2}
            fill={TERRAIN_PALETTE.WATCHTOWER.fill}
            stroke={TERRAIN_PALETTE.WATCHTOWER.stroke}
            strokeWidth={1}
          />
          <circle
            cx={cx}
            cy={cy - 10.5}
            r={1.6}
            fill={TERRAIN_PALETTE.WATCHTOWER.accent}
          />
        </g>
      )}
      {terrain === "RUIN" && (
        <g pointerEvents="none" data-testid={`ruin-glyph-${row}-${col}`}>
          <polygon
            points={geom.goldVeinOutlinePoints}
            fill="none"
            stroke={TERRAIN_PALETTE.RUIN.stroke}
            strokeOpacity={0.6}
            strokeWidth={1.1}
          />
          <path
            d={`M ${cx} ${cy - 15} L ${cx + 1.6} ${cy - 12.1} L ${cx + 4.5} ${cy - 10.5} L ${cx + 1.6} ${cy - 8.9} L ${cx} ${cy - 6} L ${cx - 1.6} ${cy - 8.9} L ${cx - 4.5} ${cy - 10.5} L ${cx - 1.6} ${cy - 12.1} Z`}
            fill={TERRAIN_PALETTE.RUIN.accent}
          />
        </g>
      )}

      {isObstacle && (
        <path
          d={`M ${cx - 8} ${cy + 6} L ${cx - 3} ${cy - 4} L ${cx + 1} ${cy + 2} L ${cx + 4} ${cy - 6} L ${cx + 8} ${cy + 6} Z`}
          fill="#475569"
          stroke="#64748b"
          strokeWidth={0.9}
          pointerEvents="none"
          data-testid={`obstacle-glyph-${row}-${col}`}
        />
      )}

      {isFog && !isObstacle && (
        <text
          x={cx}
          y={cy + 4}
          textAnchor="middle"
          fontSize={isDenseGrid ? 12 : 11}
          fontWeight={600}
          fill={palette.textColor}
          pointerEvents="none"
        >
          ?
        </text>
      )}

      {showDeposit && tile.deposit !== null && (
        <text
          x={cx}
          y={isCityCenter ? cy + 11 : cy + 4}
          textAnchor="middle"
          fontSize={isDenseGrid ? 10 : 9.5}
          fontWeight={600}
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          fill={palette.textColor}
          pointerEvents="none"
        >
          {formatDepositLabel(tile.deposit)}
        </text>
      )}
    </g>
  );
});

const HexTileGrid = memo(function HexTileGrid({
  rows,
  cols,
  geometries,
  tileMap,
  viewerSeat,
  selectedTile,
  focusedTile,
  highlightedTile,
  isDenseGrid,
  onHoverCoord,
  onFocusTile,
  onTileClick,
  onTileKeyDown,
}: HexTileGridProps) {
  const rawTabTile = focusedTile ?? selectedTile;
  const activeTabTile =
    rawTabTile &&
    rawTabTile.row >= 0 &&
    rawTabTile.row < rows &&
    rawTabTile.col >= 0 &&
    rawTabTile.col < cols
      ? rawTabTile
      : null;

  return (
    <g data-testid="hex-tiles-layer">
      {geometries.map((geom) => {
        const { row, col } = geom;
        const tile: TileView = tileMap.get(`${row},${col}`) ?? {
          row,
          col,
          visibility: "FOG",
          ownerSeat: null,
          type: "HIDDEN",
          deposit: null,
        };
        const isSelected =
          selectedTile !== null &&
          selectedTile.row === row &&
          selectedTile.col === col;
        const isHighlighted =
          highlightedTile !== null &&
          highlightedTile.row === row &&
          highlightedTile.col === col;
        const isTabStop =
          (activeTabTile !== null &&
            activeTabTile.row === row &&
            activeTabTile.col === col) ||
          (activeTabTile === null && row === 0 && col === 0);

        return (
          <HexTile
            key={`${row}-${col}`}
            geom={geom}
            tile={tile}
            viewerSeat={viewerSeat}
            isSelected={isSelected}
            isHighlighted={isHighlighted}
            isTabStop={isTabStop}
            isDenseGrid={isDenseGrid}
            onHoverCoord={onHoverCoord}
            onFocusTile={onFocusTile}
            onTileClick={onTileClick}
            onTileKeyDown={onTileKeyDown}
          />
        );
      })}
    </g>
  );
});

const BASE_HEX_SIZE = 28;
const BOARD_PADDING = 16;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.05;

interface TilePalette {
  fill: string;
  stroke: string;
  strokeWidth: number;
  strokeDasharray?: string;
  textColor: string;
}

function classifyTile(tile: TileView, viewerSeat: number) {
  const isSpectator = viewerSeat < 0;
  const isFog = tile.visibility === "FOG" || tile.type === "HIDDEN";
  const isOwned =
    !isFog &&
    (isSpectator
      ? tile.ownerSeat === 0 || tile.visibility === "OWNED"
      : tile.visibility === "OWNED");
  const isEnemy =
    !isFog &&
    (isSpectator
      ? (tile.ownerSeat !== null && tile.ownerSeat !== 0) ||
        tile.visibility === "ENEMY"
      : tile.visibility === "ENEMY" ||
        (tile.visibility === "SCOUTED" &&
          tile.ownerSeat !== null &&
          tile.ownerSeat !== viewerSeat));
  const isScouted = !isFog && tile.visibility === "SCOUTED";
  const isCityCenter = !isFog && tile.type === "CITY_CENTER";
  const terrain = tile.terrain ?? "NORMAL";
  const isObstacle = terrain === "OBSTACLE";
  const isGoldVein = terrain === "GOLD_VEIN";

  return {
    isFog,
    isOwned,
    isEnemy,
    isScouted,
    isCityCenter,
    terrain,
    isObstacle,
    isGoldVein,
  };
}

function getTilePalette(tile: TileView, viewerSeat: number): TilePalette {
  const { isFog, isOwned, isEnemy, isScouted, isCityCenter, isObstacle } =
    classifyTile(tile, viewerSeat);

  if (isObstacle) {
    return {
      fill: "#111318",
      stroke: "#64748b",
      strokeWidth: 1.5,
      textColor: "#94a3b8",
    };
  }

  if (isFog) {
    return {
      fill: "#0a101b",
      stroke: "#263248",
      strokeWidth: 1.25,
      strokeDasharray: "4 3",
      textColor: "#7e90a8",
    };
  }

  if (isOwned) {
    return isCityCenter
      ? {
          fill: "#0d4a42",
          stroke: "#2dd4bf",
          strokeWidth: 2.2,
          textColor: "#ccfbf1",
        }
      : {
          fill: "#0b3632",
          stroke: "#14b8a6",
          strokeWidth: 1.6,
          textColor: "#99f6e4",
        };
  }

  if (isEnemy) {
    return isCityCenter
      ? {
          fill: "#4c1926",
          stroke: "#fb7185",
          strokeWidth: 2.2,
          textColor: "#ffe4e6",
        }
      : {
          fill: "#381722",
          stroke: "#f43f5e",
          strokeWidth: 1.6,
          textColor: "#fecdd3",
        };
  }

  if (isScouted) {
    return {
      fill: "#172336",
      stroke: "#64748b",
      strokeWidth: 1.5,
      textColor: "#cbd5e1",
    };
  }

  return {
    fill: "#111927",
    stroke: "#3b4b63",
    strokeWidth: 1.4,
    textColor: "#94a3b8",
  };
}

function formatDepositLabel(deposit: number): string {
  if (deposit >= 100_000) {
    return `${Math.round(deposit / 1000)}k`;
  }
  return String(deposit);
}

function buildTileAriaLabel(
  tile: TileView,
  viewerSeat: number
): string {
  const {
    isFog,
    isOwned,
    isEnemy,
    isScouted,
    isCityCenter,
  } = classifyTile(tile, viewerSeat);
  const terrain = tile.terrain ?? "NORMAL";
  const terrainSuffix =
    terrain === "OBSTACLE"
      ? ", Obstacle (Impassable)"
      : terrain === "GOLD_VEIN"
        ? ", Gold Vein (2x Interest)"
        : terrain === "FORTRESS"
          ? ", Fortress (Halves Shoot Damage)"
          : terrain === "WATCHTOWER"
            ? ", Watchtower (Radius 3 Vision)"
            : terrain === "RUIN"
              ? ", Ancient Ruin (+500 Bounty)"
              : "";

  if (isFog) {
    return `Hex row ${tile.row}, col ${tile.col}, Fog of war, Hidden${terrainSuffix}`;
  }

  const ownerLabel =
    viewerSeat < 0
      ? tile.ownerSeat !== null
        ? `Seat ${tile.ownerSeat + 1}`
        : isScouted
          ? "Scouted neutral"
          : "Neutral"
      : isOwned
        ? "Owned"
        : isEnemy
          ? isScouted
            ? "Scouted enemy"
            : "Enemy"
          : isScouted
            ? "Scouted neutral"
            : "Neutral";
  const typeLabel = isCityCenter ? "City Center" : tile.type.toLowerCase();
  const depositLabel =
    tile.deposit !== null ? `, deposit ${tile.deposit}` : "";

  return `Hex row ${tile.row}, col ${tile.col}, ${ownerLabel}, ${typeLabel}${depositLabel}${terrainSuffix}`;
}

function measureInnerDimensions(
  container: HTMLElement,
  viewportWrapper?: HTMLElement | null
): {
  width: number;
  height: number;
} {
  const rawWidth =
    viewportWrapper && viewportWrapper.clientWidth > 0
      ? viewportWrapper.clientWidth
      : container.clientWidth;
  const rawHeight =
    viewportWrapper && viewportWrapper.clientHeight > 0
      ? viewportWrapper.clientHeight
      : container.clientHeight;
  const hasWidth = rawWidth > 0;
  const hasHeight = rawHeight > 0;
  if (!hasWidth && !hasHeight) {
    return { width: 0, height: 0 };
  }
  let horizontalPadding = 0;
  let verticalPadding = 0;
  if (typeof getComputedStyle === "function") {
    const styles = getComputedStyle(container);
    horizontalPadding =
      (Number.parseFloat(styles.paddingLeft) || 0) +
      (Number.parseFloat(styles.paddingRight) || 0);
    verticalPadding =
      (Number.parseFloat(styles.paddingTop) || 0) +
      (Number.parseFloat(styles.paddingBottom) || 0);
  }
  return {
    width: hasWidth ? Math.max(1, rawWidth - horizontalPadding) : 0,
    height: hasHeight ? Math.max(1, rawHeight - verticalPadding) : 0,
  };
}

const HexCoordsOverlay = memo(function HexCoordsOverlay({
  tileGeometries,
}: {
  tileGeometries: HexGeometryItem[];
}) {
  return (
    <g data-testid="hex-coords-overlay" pointerEvents="none">
      {tileGeometries.map((geom) => (
        <text
          key={`coord-${geom.row}-${geom.col}`}
          x={geom.cx}
          y={geom.cy - BASE_HEX_SIZE * 0.45}
          textAnchor="middle"
          fontSize={7}
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          fill="#cbd5e1"
          fillOpacity={0.95}
        >
          {geom.row},{geom.col}
        </text>
      ))}
    </g>
  );
});

const HexCompassOverlay = memo(function HexCompassOverlay({
  rows,
  cols,
  crewRow,
  crewCol,
}: {
  rows: number;
  cols: number;
  crewRow: number;
  crewCol: number;
}) {
  return (
    <g data-testid="hex-compass-overlay" pointerEvents="none">
      {HEX_DIRECTIONS.map((dir, idx) => {
        const adj = stepHexCoord(rows, cols, crewRow, crewCol, dir);
        if (!adj) return null;
        const pt = hexCenter(adj.row, adj.col, BASE_HEX_SIZE, BOARD_PADDING);
        return (
          <g key={`compass-${dir}`}>
            <circle
              cx={pt.cx}
              cy={pt.cy - BASE_HEX_SIZE * 0.46}
              r={7}
              fill="#0f172a"
              stroke="#38bdf8"
              strokeWidth={1}
            />
            <text
              x={pt.cx}
              y={pt.cy - BASE_HEX_SIZE * 0.46 + 2.5}
              textAnchor="middle"
              fontSize={8}
              fontWeight={700}
              fill="#38bdf8"
            >
              {idx + 1}
            </text>
          </g>
        );
      })}
    </g>
  );
});

interface HexHoverTooltipProps {
  subscribeHover: (listener: (coord: HexCoord | null) => void) => () => void;
  tileMap: Map<string, TileView>;
  players: PlayerSummaryView[];
  viewerSeat: number;
}

const HexHoverTooltip = memo(function HexHoverTooltip({
  subscribeHover,
  tileMap,
  players,
  viewerSeat,
}: HexHoverTooltipProps) {
  const [hoveredCoord, setHoveredCoord] = useState<HexCoord | null>(null);

  useEffect(() => {
    return subscribeHover(setHoveredCoord);
  }, [subscribeHover]);

  if (!hoveredCoord) {
    return null;
  }

  const hoveredTile: TileView = tileMap.get(
    `${hoveredCoord.row},${hoveredCoord.col}`
  ) ?? {
    row: hoveredCoord.row,
    col: hoveredCoord.col,
    visibility: "FOG",
    ownerSeat: null,
    type: "HIDDEN",
    deposit: null,
  };

  const info = classifyTile(hoveredTile, viewerSeat);
  const terrainTag = info.isObstacle
    ? " · Obstacle"
    : info.isGoldVein
      ? " · Gold Vein (2×)"
      : info.terrain === "FORTRESS"
        ? " · Fortress (½ Dmg)"
        : info.terrain === "WATCHTOWER"
          ? " · Watchtower (Radius 3 Vision)"
          : info.terrain === "RUIN"
            ? " · Ruin (+500)"
            : "";

  return (
    <div
      data-testid="hex-hover-tooltip"
      className="pointer-events-none absolute top-2.5 left-[4.75rem] z-10 inline-flex items-center gap-2 rounded-md border border-border/80 bg-[var(--surface-panel)]/95 px-2.5 py-1 text-xs text-foreground shadow-md backdrop-blur-md transition-opacity duration-150"
    >
      {info.isFog ? (
        <span className="font-mono tabular-nums text-muted-foreground">
          ({hoveredTile.row}, {hoveredTile.col}) · Hidden in Fog
          {terrainTag}
        </span>
      ) : (
        <span className="font-mono tabular-nums">
          ({hoveredTile.row}, {hoveredTile.col}) ·{" "}
          {viewerSeat < 0
            ? hoveredTile.ownerSeat !== null
              ? players.find((p) => p.seatIndex === hoveredTile.ownerSeat)
                  ?.displayName || `Seat ${hoveredTile.ownerSeat + 1}`
              : "Unclaimed"
            : info.isOwned
              ? "You"
              : info.isEnemy
                ? "Enemy"
                : "Unclaimed"}{" "}
          ·{" "}
          {info.isCityCenter
            ? "City Center"
            : hoveredTile.type === "NEUTRAL"
              ? "Neutral"
              : "Territory"}{" "}
          · Deposit {hoveredTile.deposit ?? 0}
          {terrainTag}
        </span>
      )}
    </div>
  );
});

export function HexBoard({
  rows,
  cols,
  tiles,
  players,
  viewerSeat,
  activeSeatIndex,
  selectedTile,
  highlightedTile,
  focusRequest = null,
  onSelectTile,
  vfxEffects = [],
  playbackSpeed = "X1",
  simulationPreview = null,
  followAction = true,
  onToggleFollowAction,
  floatingBottomLeft,
  className,
}: HexBoardProps) {
  const [zoom, setZoom] = useState(1);
  const [legendOpen, setLegendOpen] = useState(false);
  const [zoomSliderOpen, setZoomSliderOpen] = useState(false);
  const legendDockRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const [containerHeight, setContainerHeight] = useState(0);
  const [rovingFocusTile, setRovingFocusTile] = useState<HexCoord | null>(null);
  const [keyboardFocusedTile, setKeyboardFocusedTile] = useState<HexCoord | null>(null);
  const hoverListenerRef = useRef<((coord: HexCoord | null) => void) | null>(null);
  const hasAutoZoomedRef = useRef(false);
  const subscribeHover = useCallback(
    (listener: (coord: HexCoord | null) => void) => {
      hoverListenerRef.current = listener;
      return () => {
        if (hoverListenerRef.current === listener) {
          hoverListenerRef.current = null;
        }
      };
    },
    []
  );
  const handleHoverCoord = useCallback((coord: HexCoord | null) => {
    hoverListenerRef.current?.(coord);
  }, []);
  const isClient = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );
  const [showCoordsOverride, setShowCoords] = useState<boolean | null>(null);
  const [showCompassOverride, setShowCompass] = useState<boolean | null>(null);
  const showCoords = showCoordsOverride ?? (isClient ? loadBoardFlag(SHOW_COORDS_KEY) : false);
  const showCompass = showCompassOverride ?? (isClient ? loadBoardFlag(SHOW_COMPASS_KEY) : false);
  const viewportWrapperRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef(1);
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    scrollLeft: 0,
    scrollTop: 0,
  });
  const dragSuppressClickRef = useRef(false);

  useEffect(() => {
    const container = scrollContainerRef.current;
    const viewportWrapper = viewportWrapperRef.current;
    if (!container) {
      return;
    }
    const updateDimensions = () => {
      const dims = measureInnerDimensions(container, viewportWrapper);
      if (dims.width > 0) {
        setContainerWidth(dims.width);
      }
      if (dims.height > 0) {
        setContainerHeight(dims.height);
      }
    };
    updateDimensions();
    const observeTarget = viewportWrapper ?? container;
    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => updateDimensions())
        : null;
    ro?.observe(observeTarget);

    const handleWheel = (event: WheelEvent) => {
      if ((!event.ctrlKey && !event.metaKey) || Math.abs(event.deltaY) === 0) {
        return;
      }
      event.preventDefault();
      updateDimensions();
      const delta = event.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP;
      const rect = container.getBoundingClientRect();
      const pointerX = event.clientX - rect.left + container.scrollLeft;
      const pointerY = event.clientY - rect.top + container.scrollTop;
      setZoom((prev) => {
        const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number((prev + delta).toFixed(2))));
        if (next !== prev && prev > 0) {
          const ratio = next / prev;
          requestAnimationFrame(() => {
            container.scrollLeft = Math.max(0, pointerX * ratio - (event.clientX - rect.left));
            container.scrollTop = Math.max(0, pointerY * ratio - (event.clientY - rect.top));
          });
        }
        return next;
      });
    };
    container.addEventListener("wheel", handleWheel, { passive: false });
    return () => {
      container.removeEventListener("wheel", handleWheel);
      ro?.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!legendOpen && !zoomSliderOpen) {
      return;
    }
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        setLegendOpen(false);
        setZoomSliderOpen(false);
      }
    };
    const onPointerDown = (event: globalThis.PointerEvent) => {
      if (
        legendDockRef.current &&
        event.target instanceof Node &&
        !legendDockRef.current.contains(event.target)
      ) {
        setLegendOpen(false);
        setZoomSliderOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [legendOpen, zoomSliderOpen]);

  const metrics = useMemo(
    () => computeBoardMetrics(rows, cols, BASE_HEX_SIZE, BOARD_PADDING),
    [rows, cols]
  );

  const tileGeometries = useMemo<HexGeometryItem[]>(() => {
    const items: HexGeometryItem[] = [];
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const { cx, cy } = hexCenter(row, col, BASE_HEX_SIZE, BOARD_PADDING);
        items.push({
          row,
          col,
          cx,
          cy,
          points: hexPolygonPoints(cx, cy, BASE_HEX_SIZE - 0.8),
          centerOutlinePoints: hexPolygonPoints(cx, cy, BASE_HEX_SIZE * 0.72),
          goldVeinOutlinePoints: hexPolygonPoints(cx, cy, BASE_HEX_SIZE * 0.82),
          goldVeinDiamondPoints: `${cx - BASE_HEX_SIZE * 0.42},${cy - BASE_HEX_SIZE * 0.32} ${cx - BASE_HEX_SIZE * 0.34},${cy - BASE_HEX_SIZE * 0.44} ${cx - BASE_HEX_SIZE * 0.26},${cy - BASE_HEX_SIZE * 0.32} ${cx - BASE_HEX_SIZE * 0.34},${cy - BASE_HEX_SIZE * 0.2}`,
        });
      }
    }
    return items;
  }, [rows, cols]);

  const tileMap = useMemo(() => {
    const map = new Map<string, TileView>();
    for (const tile of tiles) {
      map.set(`${tile.row},${tile.col}`, tile);
    }
    return map;
  }, [tiles]);

  const visibleCrews = useMemo(() => {
    const active = players.filter(
      (player) =>
        !player.defeated &&
        player.crewRow !== null &&
        player.crewCol !== null
    );
    const counts = new Map<string, number>();
    for (const crew of active) {
      const key = `${crew.crewRow},${crew.crewCol}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const seen = new Map<string, number>();
    return active.map((crew) => {
      const key = `${crew.crewRow},${crew.crewCol}`;
      const totalOnTile = counts.get(key) ?? 1;
      const indexOnTile = seen.get(key) ?? 0;
      seen.set(key, indexOnTile + 1);
      const offsetX =
        totalOnTile > 1 ? (indexOnTile - (totalOnTile - 1) / 2) * 14 : 0;
      return { player: crew, offsetX };
    });
  }, [players]);

  const hasSpecialTerrain = useMemo(
    () => tiles.some((t) => t.terrain && t.terrain !== "NORMAL"),
    [tiles]
  );

  const isDenseGrid = Math.max(rows, cols) >= 22;
  const prefersReducedMotion = useReducedMotion();

  function syncContainerDimensions() {
    const container = scrollContainerRef.current;
    if (!container) {
      return { width: containerWidth, height: containerHeight };
    }
    const dims = measureInnerDimensions(container, viewportWrapperRef.current);
    if (dims.width > 0) {
      setContainerWidth(dims.width);
    }
    if (dims.height > 0) {
      setContainerHeight(dims.height);
    }
    return {
      width: dims.width > 0 ? dims.width : containerWidth,
      height: dims.height > 0 ? dims.height : containerHeight,
    };
  }

  function handleZoomIn() {
    syncContainerDimensions();
    setZoom((prev) => Math.min(MAX_ZOOM, Number((prev + ZOOM_STEP).toFixed(2))));
  }

  function handleZoomOut() {
    syncContainerDimensions();
    setZoom((prev) => Math.max(MIN_ZOOM, Number((prev - ZOOM_STEP).toFixed(2))));
  }

  function handleFit() {
    syncContainerDimensions();
    setZoom(1);
    const container = scrollContainerRef.current;
    if (container) {
      container.scrollLeft = 0;
      container.scrollTop = 0;
    }
  }

  function handleFitHeight() {
    const dims = syncContainerDimensions();
    const baseWidth = dims.width > 0 ? dims.width : metrics.width;
    const baseHeight = (baseWidth / Math.max(1, metrics.width)) * metrics.height;
    const safeHeight = Math.max(1, dims.height - 2);
    const targetZoom =
      dims.height > 0 && baseHeight > 0
        ? Math.min(
            MAX_ZOOM,
            Math.max(MIN_ZOOM, Math.floor((safeHeight / baseHeight) * 100) / 100)
          )
        : 1;
    setZoom(targetZoom);
    const container = scrollContainerRef.current;
    if (container) {
      container.scrollLeft = 0;
      container.scrollTop = 0;
    }
  }

  const centerOnCoord = useCallback(
    (row: number, col: number) => {
      const container = scrollContainerRef.current;
      if (!container) {
        return;
      }
      const { cx, cy } = hexCenter(row, col, BASE_HEX_SIZE, BOARD_PADDING);
      const scaleX = (container.scrollWidth || metrics.width) / metrics.width;
      const scaleY =
        (container.scrollHeight || metrics.height) / metrics.height;
      const targetLeft = Math.max(0, cx * scaleX - container.clientWidth / 2);
      const targetTop = Math.max(0, cy * scaleY - container.clientHeight / 2);
      if (typeof container.scrollTo === "function") {
        container.scrollTo({
          left: targetLeft,
          top: targetTop,
          behavior: prefersReducedMotion ? "auto" : "smooth",
        });
      } else {
        container.scrollLeft = targetLeft;
        container.scrollTop = targetTop;
      }
    },
    [metrics.height, metrics.width, prefersReducedMotion]
  );

  useEffect(() => {
    if (
      hasAutoZoomedRef.current ||
      containerWidth <= 0 ||
      containerWidth >= metrics.width * 0.65
    ) {
      return;
    }
    hasAutoZoomedRef.current = true;
    const readableZoom = Math.min(
      MAX_ZOOM,
      Math.max(1.25, Number(((metrics.width * 0.65) / containerWidth).toFixed(2)))
    );
    const frameId = requestAnimationFrame(() => {
      setZoom(readableZoom);
      const viewer = players.find((p) => p.seatIndex === viewerSeat);
      if (viewer && viewer.crewRow !== null && viewer.crewCol !== null) {
        requestAnimationFrame(() => {
          centerOnCoord(viewer.crewRow!, viewer.crewCol!);
        });
      }
    });
    return () => cancelAnimationFrame(frameId);
  }, [centerOnCoord, containerWidth, metrics.width, players, viewerSeat]);

  useEffect(() => {
    if (!followAction || !highlightedTile || dragStateRef.current.active) {
      return;
    }
    const container = scrollContainerRef.current;
    if (!container) {
      return;
    }
    if (
      container.scrollWidth <= container.clientWidth &&
      container.scrollHeight <= container.clientHeight
    ) {
      return;
    }
    centerOnCoord(highlightedTile.row, highlightedTile.col);
  }, [centerOnCoord, followAction, highlightedTile]);

  useEffect(() => {
    if (!focusRequest) {
      return;
    }
    centerOnCoord(focusRequest.row, focusRequest.col);
  }, [centerOnCoord, focusRequest]);

  function handleCenterCrew() {
    const viewer = players.find((p) => p.seatIndex === viewerSeat);
    if (!viewer || viewer.crewRow === null || viewer.crewCol === null) {
      return;
    }
    centerOnCoord(viewer.crewRow, viewer.crewCol);
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "mouse" && event.button !== 0) {
      return;
    }
    const container = scrollContainerRef.current;
    if (!container) {
      return;
    }
    if (event.pointerId !== undefined) {
      activePointersRef.current.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
      });
      if (activePointersRef.current.size === 2) {
        syncContainerDimensions();
        const pts = Array.from(activePointersRef.current.values());
        pinchStartDistRef.current = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        pinchStartZoomRef.current = zoom;
        dragStateRef.current.active = false;
        return;
      }
      if (event.pointerType === "mouse") {
        try {
          container.setPointerCapture?.(event.pointerId);
        } catch {
          // Ignore synthetic pointer events without active pointer capture support
        }
      }
    }
    if (dragStateRef.current.active) {
      return;
    }
    dragSuppressClickRef.current = false;
    dragStateRef.current = {
      active: true,
      pointerId: event.pointerId ?? null,
      startX: event.clientX,
      startY: event.clientY,
      scrollLeft: container.scrollLeft,
      scrollTop: container.scrollTop,
    };
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    const container = scrollContainerRef.current;
    if (!container) {
      return;
    }
    if (event.pointerId !== undefined && activePointersRef.current.has(event.pointerId)) {
      activePointersRef.current.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
      });
      if (activePointersRef.current.size === 2 && pinchStartDistRef.current) {
        const pts = Array.from(activePointersRef.current.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const scale = dist / Math.max(1, pinchStartDistRef.current);
        const nextZoom = Math.min(
          MAX_ZOOM,
          Math.max(MIN_ZOOM, Number((pinchStartZoomRef.current * scale).toFixed(2)))
        );
        if (nextZoom !== zoom && zoom > 0) {
          const rect = container.getBoundingClientRect();
          const midX = (pts[0].x + pts[1].x) / 2 - rect.left;
          const midY = (pts[0].y + pts[1].y) / 2 - rect.top;
          const ratio = nextZoom / zoom;
          container.scrollLeft = (container.scrollLeft + midX) * ratio - midX;
          container.scrollTop = (container.scrollTop + midY) * ratio - midY;
        }
        setZoom(nextZoom);
        return;
      }
    }
    const drag = dragStateRef.current;
    if (!drag.active) {
      return;
    }
    if (drag.pointerId !== null && event.pointerId !== drag.pointerId) {
      return;
    }
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (Math.hypot(dx, dy) > 5) {
      dragSuppressClickRef.current = true;
      container.scrollLeft = drag.scrollLeft - dx;
      container.scrollTop = drag.scrollTop - dy;
    }
  }

  function handlePointerUpOrCancel(event?: PointerEvent<HTMLDivElement>) {
    const container = scrollContainerRef.current;
    if (event?.pointerId !== undefined) {
      if (container && container.hasPointerCapture?.(event.pointerId)) {
        try {
          container.releasePointerCapture?.(event.pointerId);
        } catch {
          // Ignore release failures
        }
      }
      activePointersRef.current.delete(event.pointerId);
      if (activePointersRef.current.size < 2) {
        pinchStartDistRef.current = null;
      }
    } else {
      activePointersRef.current.clear();
      pinchStartDistRef.current = null;
    }
    const drag = dragStateRef.current;
    if (event && drag.pointerId !== null && event.pointerId !== drag.pointerId) {
      return;
    }
    dragStateRef.current.active = false;
    dragStateRef.current.pointerId = null;
  }

  function handleClickCapture(event: MouseEvent<HTMLDivElement>) {
    if (dragSuppressClickRef.current) {
      dragSuppressClickRef.current = false;
      event.stopPropagation();
      event.preventDefault();
    }
  }

  const handleTileClick = useCallback(
    (row: number, col: number) => {
      if (dragSuppressClickRef.current) {
        dragSuppressClickRef.current = false;
        return;
      }
      onSelectTile({ row, col });
    },
    [onSelectTile]
  );

  const viewerPlayer = players.find((p) => p.seatIndex === viewerSeat);
  const canCenterCrew = Boolean(
    viewerPlayer &&
      viewerPlayer.crewRow !== null &&
      viewerPlayer.crewCol !== null
  );

  const handleTileKeyDown = useCallback(
    (event: KeyboardEvent<SVGGElement>, row: number, col: number) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        setRovingFocusTile({ row, col });
        onSelectTile({ row, col });
        return;
      }
      let nextRow = row;
      let nextCol = col;
      switch (event.key) {
        case "ArrowUp":
          nextRow = Math.max(0, row - 1);
          break;
        case "ArrowDown":
          nextRow = Math.min(rows - 1, row + 1);
          break;
        case "ArrowLeft":
          nextCol = Math.max(0, col - 1);
          break;
        case "ArrowRight":
          nextCol = Math.min(cols - 1, col + 1);
          break;
        case "Home":
          nextRow = 0;
          nextCol = 0;
          break;
        case "End":
          nextRow = rows - 1;
          nextCol = cols - 1;
          break;
        default:
          return;
      }
      event.preventDefault();
      setRovingFocusTile({ row: nextRow, col: nextCol });
      const targetEl = scrollContainerRef.current?.querySelector<SVGGElement>(
        `g[data-row="${nextRow}"][data-col="${nextCol}"]`
      );
      targetEl?.focus();
    },
    [cols, onSelectTile, rows]
  );

  const fitBaseWidth = containerWidth > 0 ? containerWidth : metrics.width;
  const scaledWidth = Math.floor(fitBaseWidth * zoom);
  const scaledHeight = Math.floor((scaledWidth / Math.max(1, metrics.width)) * metrics.height);
  const svgStyle =
    zoom === 1
      ? { width: "100%", height: "auto" }
      : {
          width: `${scaledWidth}px`,
          height: `${scaledHeight}px`,
          minWidth: `${scaledWidth}px`,
        };

  const vfxDurationMs =
    playbackSpeed === "INSTANT"
      ? 0
      : playbackSpeed === "X4"
        ? 180
        : playbackSpeed === "X2"
          ? 350
          : 650;

  return (
    <div
      className={cn(
        "relative flex h-full w-full flex-col overflow-hidden bg-[var(--surface-canvas)]",
        className
      )}
    >
      <div className="pointer-events-none absolute top-2.5 left-2.5 z-10 inline-flex items-center">
        <span className="rounded border border-border/80 bg-[var(--surface-panel)]/90 px-2 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground backdrop-blur-md">
          {rows} × {cols}
        </span>
      </div>

      <div
        ref={viewportWrapperRef}
        data-testid="hex-board-viewport"
        className="relative min-h-0 flex-1 overflow-hidden"
      >
      <div
        ref={scrollContainerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUpOrCancel}
        onPointerCancel={handlePointerUpOrCancel}
        onClickCapture={handleClickCapture}
        onPointerLeave={() => {
          handleHoverCoord(null);
        }}
        style={{ touchAction: zoom > 1 ? "none" : "pan-y" }}
        className="relative h-full w-full overflow-auto bg-[var(--surface-canvas)] p-2 cursor-grab active:cursor-grabbing"
        data-testid="hex-board-scroll-container"
      >
        <svg
          role="group"
          aria-label={`HexScript ${rows} by ${cols} tactical board`}
          viewBox={`0 0 ${metrics.width} ${metrics.height}`}
          style={svgStyle}
          data-zoom={zoom}
          className="mx-auto block select-none"
        >
          <HexTileGrid
            rows={rows}
            cols={cols}
            geometries={tileGeometries}
            tileMap={tileMap}
            viewerSeat={viewerSeat}
            selectedTile={selectedTile}
            focusedTile={rovingFocusTile}
            highlightedTile={highlightedTile}
            isDenseGrid={isDenseGrid}
            onHoverCoord={handleHoverCoord}
            onFocusTile={setKeyboardFocusedTile}
            onTileClick={handleTileClick}
            onTileKeyDown={handleTileKeyDown}
          />

          <g data-testid="hex-overlays-layer" pointerEvents="none">
            {keyboardFocusedTile && (
              <polygon
                points={hexPolygonPoints(
                  hexCenter(
                    keyboardFocusedTile.row,
                    keyboardFocusedTile.col,
                    BASE_HEX_SIZE,
                    BOARD_PADDING
                  ).cx,
                  hexCenter(
                    keyboardFocusedTile.row,
                    keyboardFocusedTile.col,
                    BASE_HEX_SIZE,
                    BOARD_PADDING
                  ).cy,
                  BASE_HEX_SIZE + 0.5
                )}
                fill="none"
                stroke="#2dd4bf"
                strokeWidth={2.5}
                data-testid="focused-tile-ring"
              />
            )}
            {highlightedTile && (
              <polygon
                points={hexPolygonPoints(
                  hexCenter(
                    highlightedTile.row,
                    highlightedTile.col,
                    BASE_HEX_SIZE,
                    BOARD_PADDING
                  ).cx,
                  hexCenter(
                    highlightedTile.row,
                    highlightedTile.col,
                    BASE_HEX_SIZE,
                    BOARD_PADDING
                  ).cy,
                  BASE_HEX_SIZE - 1.5
                )}
                fill="none"
                stroke="#fbbf24"
                strokeWidth={2.8}
                strokeDasharray="5 3"
                data-testid="highlighted-tile-ring"
              />
            )}

            {selectedTile && (
              <polygon
                points={hexPolygonPoints(
                  hexCenter(
                    selectedTile.row,
                    selectedTile.col,
                    BASE_HEX_SIZE,
                    BOARD_PADDING
                  ).cx,
                  hexCenter(
                    selectedTile.row,
                    selectedTile.col,
                    BASE_HEX_SIZE,
                    BOARD_PADDING
                  ).cy,
                  BASE_HEX_SIZE - 0.5
                )}
                fill="none"
                stroke="#f8fafc"
                strokeWidth={2.6}
                data-testid="selected-tile-ring"
              />
            )}
          </g>

          <g data-testid="hex-crew-layer" pointerEvents="none">
            {visibleCrews.map(({ player, offsetX }) => {
              const row = player.crewRow as number;
              const col = player.crewCol as number;
              const { cx, cy } = hexCenter(
                row,
                col,
                BASE_HEX_SIZE,
                BOARD_PADDING
              );
              const isViewer = player.seatIndex === viewerSeat;
              const isPrimaryCrew =
                isViewer || (viewerSeat < 0 && player.seatIndex === 0);
              const isActive = player.seatIndex === activeSeatIndex;
              const crewLabel = isViewer
                ? "You"
                : player.bot
                  ? "Bot"
                  : `P${player.seatIndex + 1}`;

              return (
                <motion.g
                  key={`crew-${player.seatIndex}`}
                  initial={false}
                  animate={{ x: cx + offsetX, y: cy }}
                  transition={
                    prefersReducedMotion
                      ? { duration: 0 }
                      : { type: "spring", stiffness: 260, damping: 24 }
                  }
                  style={{ pointerEvents: "none" }}
                  data-testid={`crew-marker-${player.seatIndex}`}
                  data-crew-seat={player.seatIndex}
                  data-crew-row={row}
                  data-crew-col={col}
                >
                  {isActive && (
                    <circle
                      cx={0}
                      cy={0}
                      r={14}
                      fill="none"
                      stroke="#fbbf24"
                      strokeWidth={1.8}
                      strokeDasharray="3 2"
                    />
                  )}
                  <circle
                    cx={0}
                    cy={0}
                    r={10.5}
                    fill={isPrimaryCrew ? "#0f766e" : "#be123c"}
                    stroke={isPrimaryCrew ? "#99f6e4" : "#fecdd3"}
                    strokeWidth={2}
                  />
                  <text
                    x={0}
                    y={3}
                    textAnchor="middle"
                    fontSize={7.5}
                    fontWeight={700}
                    fill="#f8fafc"
                  >
                    {crewLabel}
                  </text>
                </motion.g>
              );
            })}
          </g>

          <g data-testid="hex-vfx-layer" pointerEvents="none">
            {vfxDurationMs > 0 && vfxEffects.map((effect) => {
              const target = hexCenter(
                effect.targetRow,
                effect.targetCol,
                BASE_HEX_SIZE,
                BOARD_PADDING
              );
              const origin =
                effect.fromRow !== undefined && effect.fromCol !== undefined
                  ? hexCenter(
                      effect.fromRow,
                      effect.fromCol,
                      BASE_HEX_SIZE,
                      BOARD_PADDING
                    )
                  : { cx: target.cx - 22, cy: target.cy - 22 };
              const ringColor =
                effect.kind === "SHOOT" || effect.kind === "DEFEAT"
                  ? "#fb7185"
                  : effect.kind === "INVEST"
                    ? "#34d399"
                    : effect.kind === "COLLECT"
                      ? "#fbbf24"
                      : effect.kind === "RELOCATE"
                        ? "#818cf8"
                        : "#2dd4bf";

              return (
                <g key={effect.id}>
                  {effect.kind === "SHOOT" && (
                    <line
                      x1={origin.cx}
                      y1={origin.cy}
                      x2={target.cx}
                      y2={target.cy}
                      stroke="#fb7185"
                      strokeWidth={3}
                      strokeLinecap="round"
                      className="hex-vfx-beam"
                      style={{ animationDuration: `${vfxDurationMs}ms` }}
                      data-testid={`vfx-shoot-${effect.id}`}
                    />
                  )}
                  <polygon
                    points={hexPolygonPoints(
                      target.cx,
                      target.cy,
                      BASE_HEX_SIZE - 1
                    )}
                    fill="none"
                    stroke={ringColor}
                    strokeWidth={2.6}
                    className="hex-vfx-ring"
                    style={{ animationDuration: `${vfxDurationMs}ms` }}
                  />
                  {effect.kind === "RELOCATE" && (
                    <polygon
                      points={hexPolygonPoints(
                        target.cx,
                        target.cy,
                        BASE_HEX_SIZE * 0.65
                      )}
                      fill="none"
                      stroke="#a5b4fc"
                      strokeWidth={1.8}
                      className="hex-vfx-ring"
                      style={{ animationDuration: `${vfxDurationMs}ms` }}
                    />
                  )}
                  {effect.label && (
                    <text
                      x={target.cx}
                      y={target.cy - 14}
                      textAnchor="middle"
                      fontSize={10}
                      fontWeight={700}
                      fill={ringColor}
                      className="hex-vfx-float"
                      style={{ animationDuration: `${vfxDurationMs}ms` }}
                    >
                      {effect.label}
                    </text>
                  )}
                </g>
              );
            })}
          </g>

          {simulationPreview && simulationPreview.steps.length > 0 && (
            <g
              data-testid="hex-sim-preview-layer"
              className="pointer-events-none"
            >
              {simulationPreview.steps.map((step) => {
                const fromPt = hexCenter(
                  step.from.row,
                  step.from.col,
                  BASE_HEX_SIZE,
                  BOARD_PADDING
                );
                const toPt = hexCenter(
                  step.to.row,
                  step.to.col,
                  BASE_HEX_SIZE,
                  BOARD_PADDING
                );
                const isFog = step.outcome === "UNCONFIRMED_FOG";
                const badgeText = isFog
                  ? `${step.index}?`
                  : `${step.index}`;

                if (step.action === "MOVE") {
                  const strokeColor = isFog
                    ? "#f59e0b"
                    : step.outcome === "BLOCKED"
                      ? "#fb7185"
                      : "#22d3ee";
                  return (
                    <g key={`sim-step-${step.index}`}>
                      <line
                        x1={fromPt.cx}
                        y1={fromPt.cy}
                        x2={toPt.cx}
                        y2={toPt.cy}
                        stroke={strokeColor}
                        strokeWidth={2.5}
                        strokeDasharray="5 3"
                        strokeLinecap="round"
                      />
                      <circle
                        cx={toPt.cx}
                        cy={toPt.cy - 10}
                        r={8}
                        fill="#070a0f"
                        stroke={strokeColor}
                        strokeWidth={1.5}
                      />
                      <text
                        x={toPt.cx}
                        y={toPt.cy - 7}
                        textAnchor="middle"
                        fontSize={9}
                        fontWeight={700}
                        fill={strokeColor}
                        data-testid={`sim-step-badge-${step.index}`}
                      >
                        {badgeText}
                      </text>
                    </g>
                  );
                }

                if (step.action === "SHOOT") {
                  const isMuted =
                    step.outcome === "SKIPPED" ||
                    step.outcome === "INSUFFICIENT_BUDGET";
                  const shootColor = isMuted ? "#64748b" : "#fb7185";
                  return (
                    <g key={`sim-step-${step.index}`}>
                      {!isMuted && (
                        <line
                          x1={fromPt.cx}
                          y1={fromPt.cy}
                          x2={toPt.cx}
                          y2={toPt.cy}
                          stroke={shootColor}
                          strokeWidth={2.5}
                          strokeDasharray="4 3"
                          strokeLinecap="round"
                          data-testid={`sim-shoot-beam-${step.index}`}
                        />
                      )}
                      <polygon
                        points={hexPolygonPoints(
                          toPt.cx,
                          toPt.cy,
                          BASE_HEX_SIZE - 2
                        )}
                        fill="none"
                        stroke={shootColor}
                        strokeOpacity={isMuted ? 0.6 : 1}
                        strokeWidth={2}
                        strokeDasharray="4 3"
                      />
                      <text
                        x={toPt.cx}
                        y={toPt.cy - 12}
                        textAnchor="middle"
                        fontSize={9}
                        fontWeight={700}
                        fill={shootColor}
                        data-testid={`sim-step-badge-${step.index}`}
                      >
                        {badgeText}
                      </text>
                    </g>
                  );
                }

                const isMuted =
                  step.outcome === "SKIPPED" ||
                  step.outcome === "INSUFFICIENT_BUDGET";
                const ringColor = isMuted
                  ? "#64748b"
                  : step.action === "INVEST"
                    ? "#34d399"
                    : step.action === "COLLECT"
                      ? "#fbbf24"
                      : step.action === "RELOCATE"
                        ? "#818cf8"
                        : "#94a3b8";

                return (
                  <g key={`sim-step-${step.index}`}>
                    <polygon
                      points={hexPolygonPoints(
                        toPt.cx,
                        toPt.cy,
                        BASE_HEX_SIZE - 2
                      )}
                      fill="none"
                      stroke={ringColor}
                      strokeOpacity={isMuted ? 0.6 : 1}
                      strokeWidth={2}
                      strokeDasharray="4 3"
                    />
                    <text
                      x={toPt.cx + 12}
                      y={toPt.cy - 10}
                      textAnchor="middle"
                      fontSize={9}
                      fontWeight={700}
                      fill={ringColor}
                      data-testid={`sim-step-badge-${step.index}`}
                    >
                      {badgeText}
                    </text>
                  </g>
                );
              })}
            </g>
          )}
          {showCoords && (
            <HexCoordsOverlay tileGeometries={tileGeometries} />
          )}

          {showCompass &&
            viewerPlayer &&
            viewerPlayer.crewRow !== null &&
            viewerPlayer.crewCol !== null && (
              <HexCompassOverlay
                rows={rows}
                cols={cols}
                crewRow={viewerPlayer.crewRow}
                crewCol={viewerPlayer.crewCol}
              />
            )}
        </svg>
      </div>

      <HexHoverTooltip
        subscribeHover={subscribeHover}
        tileMap={tileMap}
        players={players}
        viewerSeat={viewerSeat}
      />

      {floatingBottomLeft && (
        <div className="pointer-events-none absolute left-2.5 right-2.5 top-10 z-20 flex items-start">
          <div className="pointer-events-auto max-w-full">
            {floatingBottomLeft}
          </div>
        </div>
      )}

      <div
        ref={legendDockRef}
        className="pointer-events-auto absolute bottom-3 right-3 z-20 flex flex-col items-end gap-1.5"
      >
        {legendOpen && (
          <div
            role="region"
            aria-label="Board Legend"
            className="grid max-w-xs grid-cols-2 gap-x-4 gap-y-1.5 rounded-md border border-border bg-[var(--surface-panel)]/95 p-3 text-xs text-muted-foreground shadow-xl backdrop-blur-md"
          >
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-xs border border-[#14b8a6] bg-[#0b3632]" />
              {viewerSeat < 0 ? "Seat 1" : "Owned"}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-xs border-2 border-[#2dd4bf] bg-[#0d4a42]" />
              City Center
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-xs border border-[#f43f5e] bg-[#381722]" />
              {viewerSeat < 0 ? "Seat 2" : "Enemy"}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-xs border border-[#64748b] bg-[#172336]" />
              Scouted
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-xs border border-[#3b4b63] bg-[#111927]" />
              Neutral
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-xs border border-dashed border-[#263248] bg-[#0a101b]" />
              Fog
            </span>
            {hasSpecialTerrain && (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded-xs border border-[#f59e0b] bg-[#2a1f0a]" />
                  Gold Vein (2× Interest)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded-xs border border-[#64748b] bg-[#111318]" />
                  Obstacle
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded-xs border border-[#38bdf8] bg-[#172554]" />
                  Fortress (½ Dmg)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded-xs border border-[#67e8f9] bg-[#083344]" />
                  Watchtower (+Vision)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded-xs border border-[#d8b4fe] bg-[#2e1065]" />
                  Ruin (+500)
                </span>
              </>
            )}
          </div>
        )}

        {zoomSliderOpen && (
          <div
            role="region"
            aria-label="Fine zoom controls"
            className="flex items-center gap-2 rounded-md border border-border bg-[var(--surface-panel)]/95 px-3 py-2 shadow-xl backdrop-blur-md"
          >
            <RangeSlider
              min={25}
              max={300}
              step={1}
              value={Math.round(zoom * 100)}
              aria-label="Fine zoom level"
              title={`Zoom: ${Math.round(zoom * 100)}%`}
              onChange={(event) => {
                syncContainerDimensions();
                const next = Number((Number(event.target.value) / 100).toFixed(2));
                setZoom(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next)));
              }}
              className="w-28"
            />
            <span className="w-10 text-right font-mono text-[11px] tabular-nums text-foreground">
              {Math.round(zoom * 100)}%
            </span>
          </div>
        )}

        <div
          className="inline-flex items-center gap-0.5 rounded-md border border-border/90 bg-[var(--surface-panel)]/90 p-1 shadow-lg backdrop-blur-md"
          role="toolbar"
          aria-label="Board zoom controls"
        >
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={handleCenterCrew}
            disabled={!canCenterCrew}
            aria-label="Center Crew"
            title="Center on Crew"
          >
            <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          {onToggleFollowAction && (
            <Button
              type="button"
              variant={followAction ? "default" : "ghost"}
              size="icon-sm"
              aria-pressed={followAction}
              onClick={() => onToggleFollowAction(!followAction)}
              aria-label="Follow Action"
              title="Follow active turn actions"
            >
              <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          )}
          <span className="mx-0.5 h-4 w-px bg-border" aria-hidden="true" />
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={handleZoomOut}
            disabled={zoom <= MIN_ZOOM}
            aria-label="Zoom Out"
            title="Zoom out (-5%)"
          >
            <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <button
            type="button"
            className="min-w-[2.75rem] rounded px-1 py-0.5 text-center font-mono text-[11px] tabular-nums text-muted-foreground transition-colors hover:bg-[var(--surface-elevated)] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            data-testid="board-zoom-level"
            aria-label="Zoom level"
            aria-expanded={zoomSliderOpen}
            title="Adjust zoom level"
            onClick={() => {
              setLegendOpen(false);
              setZoomSliderOpen((prev) => !prev);
            }}
          >
            {Math.round(zoom * 100)}%
          </button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={handleZoomIn}
            disabled={zoom >= MAX_ZOOM}
            aria-label="Zoom In"
            title="Zoom in (+5%)"
          >
            <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={handleFit}
            aria-label="Fit"
            title="Fit grid width to viewport"
          >
            <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={handleFitHeight}
            aria-label="Fit Height"
            title="Fit grid height to viewport"
          >
            <MoveVertical className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <span className="mx-0.5 h-4 w-px bg-border" aria-hidden="true" />
          <Button
            type="button"
            variant={showCoords ? "default" : "ghost"}
            size="icon-sm"
            aria-pressed={showCoords}
            onClick={() => {
              const next = !showCoords;
              setShowCoords(next);
              saveBoardFlag(SHOW_COORDS_KEY, next);
            }}
            aria-label="Coords"
            title="Toggle tile coordinates"
          >
            <Grid3x3 className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant={showCompass ? "default" : "ghost"}
            size="icon-sm"
            aria-pressed={showCompass}
            onClick={() => {
              const next = !showCompass;
              setShowCompass(next);
              saveBoardFlag(SHOW_COMPASS_KEY, next);
            }}
            aria-label="Compass"
            title="Toggle direction compass"
          >
            <Compass className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant={legendOpen ? "default" : "ghost"}
            size="icon-sm"
            aria-expanded={legendOpen}
            onClick={() => {
              setZoomSliderOpen(false);
              setLegendOpen((prev) => !prev);
            }}
            aria-label="Board legend"
            title="Board legend"
          >
            <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </div>
      </div>
      </div>
    </div>
  );
}
