"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from "react";
import { motion } from "motion/react";
import {
  Crosshair,
  Maximize2,
  Navigation,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  computeBoardMetrics,
  hexCenter,
  hexPolygonPoints,
  type HexCoord,
} from "@/lib/hexGeometry";
import { cn } from "@/lib/utils";
import type { TurnSimulationResult } from "@/lib/turnSimulator";
import type { PlayerSummaryView, TileView } from "@/types/hexscript";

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
  onSelectTile: (coord: HexCoord) => void;
  vfxEffects?: BoardVfxEffect[];
  simulationPreview?: TurnSimulationResult | null;
  followAction?: boolean;
  onToggleFollowAction?: (next: boolean) => void;
  className?: string;
}

const BASE_HEX_SIZE = 28;
const BOARD_PADDING = 16;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 2.5;
const ZOOM_STEP = 0.25;

interface TilePalette {
  fill: string;
  stroke: string;
  strokeWidth: number;
  strokeDasharray?: string;
  textColor: string;
}

function classifyTile(tile: TileView, viewerSeat: number) {
  const isFog = tile.visibility === "FOG" || tile.type === "HIDDEN";
  const isOwned = !isFog && tile.visibility === "OWNED";
  const isEnemy =
    !isFog &&
    (tile.visibility === "ENEMY" ||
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
      stroke: "#334155",
      strokeWidth: 1.5,
      textColor: "#64748b",
    };
  }

  if (isFog) {
    return {
      fill: "#0a101b",
      stroke: "#263248",
      strokeWidth: 1.25,
      strokeDasharray: "4 3",
      textColor: "#64748b",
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
    isObstacle,
    isGoldVein,
  } = classifyTile(tile, viewerSeat);
  const terrainSuffix = isObstacle
    ? ", Obstacle (Impassable)"
    : isGoldVein
      ? ", Gold Vein (2x Interest)"
      : "";

  if (isFog) {
    return `Hex row ${tile.row}, col ${tile.col}, Fog of war, Hidden${terrainSuffix}`;
  }

  const ownerLabel = isOwned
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

export function HexBoard({
  rows,
  cols,
  tiles,
  players,
  viewerSeat,
  activeSeatIndex,
  selectedTile,
  highlightedTile,
  onSelectTile,
  vfxEffects = [],
  simulationPreview = null,
  followAction = true,
  onToggleFollowAction,
  className,
}: HexBoardProps) {
  const [zoom, setZoom] = useState(1);
  const [hoveredCoord, setHoveredCoord] = useState<HexCoord | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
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
    if (!container) {
      return;
    }
    const handleWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) === 0) {
        return;
      }
      event.preventDefault();
      const delta = event.deltaY < 0 ? 0.15 : -0.15;
      setZoom((prev) =>
        Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number((prev + delta).toFixed(2))))
      );
    };
    container.addEventListener("wheel", handleWheel, { passive: false });
    return () => container.removeEventListener("wheel", handleWheel);
  }, []);

  const metrics = useMemo(
    () => computeBoardMetrics(rows, cols, BASE_HEX_SIZE, BOARD_PADDING),
    [rows, cols]
  );

  const tileMap = useMemo(() => {
    const map = new Map<string, TileView>();
    for (const tile of tiles) {
      map.set(`${tile.row},${tile.col}`, tile);
    }
    return map;
  }, [tiles]);

  const visibleCrews = useMemo(() => {
    const active = players.filter(
      (player) => player.crewRow !== null && player.crewCol !== null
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

  const isDenseGrid = Math.max(rows, cols) >= 22;

  function handleZoomIn() {
    setZoom((prev) => Math.min(MAX_ZOOM, Number((prev + ZOOM_STEP).toFixed(2))));
  }

  function handleZoomOut() {
    setZoom((prev) => Math.max(MIN_ZOOM, Number((prev - ZOOM_STEP).toFixed(2))));
  }

  function handleFit() {
    setZoom(1);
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
          behavior: "smooth",
        });
      } else {
        container.scrollLeft = targetLeft;
        container.scrollTop = targetTop;
      }
    },
    [metrics.height, metrics.width]
  );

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
    if (dragStateRef.current.active) {
      return;
    }
    const container = scrollContainerRef.current;
    if (!container) {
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
    const drag = dragStateRef.current;
    if (!container || !drag.active) {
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

  function handleTileClick(row: number, col: number) {
    if (dragSuppressClickRef.current) {
      dragSuppressClickRef.current = false;
      return;
    }
    onSelectTile({ row, col });
  }

  const hoveredTile = useMemo(() => {
    if (!hoveredCoord) {
      return null;
    }
    return (
      tileMap.get(`${hoveredCoord.row},${hoveredCoord.col}`) ?? {
        row: hoveredCoord.row,
        col: hoveredCoord.col,
        visibility: "FOG" as const,
        ownerSeat: null,
        type: "HIDDEN" as const,
        deposit: null,
      }
    );
  }, [hoveredCoord, tileMap]);

  const viewerPlayer = players.find((p) => p.seatIndex === viewerSeat);
  const canCenterCrew = Boolean(
    viewerPlayer &&
      viewerPlayer.crewRow !== null &&
      viewerPlayer.crewCol !== null
  );

  function handleTileKeyDown(
    event: KeyboardEvent<SVGGElement>,
    row: number,
    col: number
  ) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelectTile({ row, col });
    }
  }

  const svgStyle =
    zoom === 1
      ? { width: "100%", height: "auto" }
      : {
          width: `${Math.round(metrics.width * zoom)}px`,
          height: `${Math.round(metrics.height * zoom)}px`,
          minWidth: `${Math.round(metrics.width * zoom)}px`,
        };

  return (
    <div
      className={cn(
        "flex flex-col gap-3 rounded-xl border border-border bg-card/90 p-3 shadow-sm",
        className
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-2.5">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Tactical Grid
          </span>
          <span className="rounded border border-border bg-background/70 px-2 py-0.5 font-mono text-xs text-foreground">
            {rows} × {cols}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="toolbar" aria-label="Board zoom controls">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleCenterCrew}
            disabled={!canCenterCrew}
            aria-label="Center Crew"
          >
            <Crosshair className="h-3.5 w-3.5" />
            <span>Center Crew</span>
          </Button>
          {onToggleFollowAction && (
            <Button
              type="button"
              variant={followAction ? "default" : "outline"}
              size="sm"
              aria-pressed={followAction}
              onClick={() => onToggleFollowAction(!followAction)}
              aria-label="Follow Action"
            >
              <Navigation className="h-3.5 w-3.5" />
              <span>Follow Action</span>
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleZoomOut}
            disabled={zoom <= MIN_ZOOM}
            aria-label="Zoom Out"
          >
            <ZoomOut className="h-3.5 w-3.5" />
            <span>Zoom Out</span>
          </Button>
          <span
            className="min-w-[3.25rem] text-center font-mono text-xs text-muted-foreground"
            data-testid="board-zoom-level"
          >
            {Math.round(zoom * 100)}%
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleZoomIn}
            disabled={zoom >= MAX_ZOOM}
            aria-label="Zoom In"
          >
            <ZoomIn className="h-3.5 w-3.5" />
            <span>Zoom In</span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={handleFit}
            aria-label="Fit"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span>Fit</span>
          </Button>
        </div>
      </div>

      <div
        className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground"
        aria-label="Board Legend"
      >
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-xs border border-[#14b8a6] bg-[#0b3632]" />
          Owned
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-xs border-2 border-[#2dd4bf] bg-[#0d4a42]" />
          City Center
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-xs border border-[#f43f5e] bg-[#381722]" />
          Enemy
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
        {tiles.some((t) => t.terrain && t.terrain !== "NORMAL") && (
          <>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-xs border border-[#f59e0b] bg-[#2a1f0a]" />
              Gold Vein (2× Interest)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-xs border border-[#334155] bg-[#111318]" />
              Obstacle
            </span>
          </>
        )}
      </div>

      <div
        ref={scrollContainerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUpOrCancel}
        onPointerCancel={handlePointerUpOrCancel}
        onClickCapture={handleClickCapture}
        onPointerLeave={() => {
          handlePointerUpOrCancel();
          setHoveredCoord(null);
        }}
        className={cn(
          "relative max-h-[68vh] overflow-auto rounded-lg border border-border/80 bg-[#070b12] p-2 cursor-grab active:cursor-grabbing",
          zoom > 1 ? "touch-none" : "touch-pan-x touch-pan-y"
        )}
        data-testid="hex-board-scroll-container"
      >
        <svg
          role="img"
          aria-label={`HexScript ${rows} by ${cols} tactical board`}
          viewBox={`0 0 ${metrics.width} ${metrics.height}`}
          style={svgStyle}
          data-zoom={zoom}
          className="mx-auto block select-none"
        >
          <g data-testid="hex-tiles-layer">
            {Array.from({ length: rows }, (_, row) =>
              Array.from({ length: cols }, (_, col) => {
                const tile: TileView = tileMap.get(`${row},${col}`) ?? {
                  row,
                  col,
                  visibility: "FOG",
                  ownerSeat: null,
                  type: "HIDDEN",
                  deposit: null,
                };
                const { cx, cy } = hexCenter(
                  row,
                  col,
                  BASE_HEX_SIZE,
                  BOARD_PADDING
                );
                const points = hexPolygonPoints(cx, cy, BASE_HEX_SIZE - 0.8);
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
                const isSelected =
                  selectedTile !== null &&
                  selectedTile.row === row &&
                  selectedTile.col === col;
                const isHighlighted =
                  highlightedTile !== null &&
                  highlightedTile.row === row &&
                  highlightedTile.col === col;
                const showDeposit =
                  !isFog &&
                  tile.deposit !== null &&
                  (isOwned || isEnemy || tile.deposit > 0);

                return (
                  <g
                    key={`${row}-${col}`}
                    role="button"
                    tabIndex={0}
                    aria-label={buildTileAriaLabel(tile, viewerSeat)}
                    data-row={row}
                    data-col={col}
                    data-visibility={tile.visibility}
                    data-tile-type={tile.type}
                    data-terrain={terrain}
                    data-selected={isSelected ? "true" : undefined}
                    data-highlighted={isHighlighted ? "true" : undefined}
                    onMouseEnter={() => setHoveredCoord({ row, col })}
                    onClick={() => handleTileClick(row, col)}
                    onKeyDown={(event) => handleTileKeyDown(event, row, col)}
                    className="cursor-pointer outline-none focus-visible:opacity-90"
                  >
                    <polygon
                      points={points}
                      fill={palette.fill}
                      stroke={palette.stroke}
                      strokeWidth={palette.strokeWidth}
                      strokeDasharray={palette.strokeDasharray}
                    />

                    {isCityCenter && (
                      <>
                        <polygon
                          points={hexPolygonPoints(
                            cx,
                            cy,
                            BASE_HEX_SIZE * 0.72
                          )}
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
                          points={hexPolygonPoints(
                            cx,
                            cy,
                            BASE_HEX_SIZE * 0.82
                          )}
                          fill="none"
                          stroke="#f59e0b"
                          strokeOpacity={0.75}
                          strokeWidth={1.15}
                        />
                        <polygon
                          points={`${cx - BASE_HEX_SIZE * 0.42},${cy - BASE_HEX_SIZE * 0.32} ${cx - BASE_HEX_SIZE * 0.34},${cy - BASE_HEX_SIZE * 0.44} ${cx - BASE_HEX_SIZE * 0.26},${cy - BASE_HEX_SIZE * 0.32} ${cx - BASE_HEX_SIZE * 0.34},${cy - BASE_HEX_SIZE * 0.2}`}
                          fill="#fbbf24"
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
              })
            )}
          </g>

          <g data-testid="hex-overlays-layer" pointerEvents="none">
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
                  transition={{ type: "spring", stiffness: 260, damping: 24 }}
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
            {vfxEffects.map((effect) => {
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
                        fill="#090d14"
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
        </svg>

        {hoveredTile && (
          <div
            data-testid="hex-hover-tooltip"
            className="pointer-events-none sticky bottom-2 left-2 z-10 inline-flex items-center gap-2 rounded-md border border-border/80 bg-card/95 px-2.5 py-1 text-[11px] text-foreground shadow-md backdrop-blur-xs"
          >
            {(() => {
              const info = classifyTile(hoveredTile, viewerSeat);
              const terrainTag = info.isObstacle
                ? " · Obstacle"
                : info.isGoldVein
                  ? " · Gold Vein (2×)"
                  : "";
              if (info.isFog) {
                return (
                  <span className="font-mono text-muted-foreground">
                    ({hoveredTile.row}, {hoveredTile.col}) · Hidden in Fog
                    {terrainTag}
                  </span>
                );
              }
              const ownerText = info.isOwned
                ? "You"
                : info.isEnemy
                  ? "Enemy"
                  : "Unclaimed";
              const typeText = info.isCityCenter
                ? "City Center"
                : hoveredTile.type === "NEUTRAL"
                  ? "Neutral"
                  : "Territory";
              return (
                <span className="font-mono">
                  ({hoveredTile.row}, {hoveredTile.col}) · {ownerText} ·{" "}
                  {typeText} · Deposit {hoveredTile.deposit ?? 0}
                  {terrainTag}
                </span>
              );
            })()}
          </div>
        )}
      </div>
    </div>
  );
}
