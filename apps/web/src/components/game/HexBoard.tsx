"use client";

import { useMemo, useState, type KeyboardEvent } from "react";
import { motion } from "motion/react";
import { Maximize2, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  computeBoardMetrics,
  hexCenter,
  hexPolygonPoints,
  type HexCoord,
} from "@/lib/hexGeometry";
import { cn } from "@/lib/utils";
import type { PlayerSummaryView, TileView } from "@/types/hexscript";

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

  return { isFog, isOwned, isEnemy, isScouted, isCityCenter };
}

function getTilePalette(tile: TileView, viewerSeat: number): TilePalette {
  const { isFog, isOwned, isEnemy, isScouted, isCityCenter } = classifyTile(
    tile,
    viewerSeat
  );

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
  const { isFog, isOwned, isEnemy, isScouted, isCityCenter } = classifyTile(
    tile,
    viewerSeat
  );

  if (isFog) {
    return `Hex row ${tile.row}, col ${tile.col}, Fog of war, Hidden`;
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

  return `Hex row ${tile.row}, col ${tile.col}, ${ownerLabel}, ${typeLabel}${depositLabel}`;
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
  className,
}: HexBoardProps) {
  const [zoom, setZoom] = useState(1);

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

        <div className="flex items-center gap-1.5" role="toolbar" aria-label="Board zoom controls">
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
      </div>

      <div
        className="relative max-h-[68vh] overflow-auto rounded-lg border border-border/80 bg-[#070b12] p-2"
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
                const { isFog, isOwned, isEnemy, isScouted, isCityCenter } =
                  classifyTile(tile, viewerSeat);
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
                    data-selected={isSelected ? "true" : undefined}
                    data-highlighted={isHighlighted ? "true" : undefined}
                    onClick={() => onSelectTile({ row, col })}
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

                    {isFog && (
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
                    fill={isViewer ? "#0f766e" : "#be123c"}
                    stroke={isViewer ? "#99f6e4" : "#fecdd3"}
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
        </svg>
      </div>
    </div>
  );
}
