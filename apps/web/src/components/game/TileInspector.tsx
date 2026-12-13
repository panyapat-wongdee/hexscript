"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Compass, Coins, Copy, Eye, Map as MapIcon, MapPin, Navigation, Shield, Users, X } from "lucide-react";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { HexCoord } from "@/lib/hexGeometry";
import type {
  PlayerSummaryView,
  TileType,
  TileView,
  TileVisibility,
} from "@/types/hexscript";

export interface TileInspectorProps {
  selectedTile: HexCoord | null;
  tiles: TileView[];
  players: PlayerSummaryView[];
  viewerSeat: number;
  viewerCrewCoord?: HexCoord | null;
  variant?: "card" | "floating";
  onClose?: () => void;
}

function hexOffsetDistance(r1: number, c1: number, r2: number, c2: number): number {
  const q1 = c1;
  const z1 = r1 - Math.floor((c1 + 1) / 2);
  const x1 = -q1 - z1;
  const q2 = c2;
  const z2 = r2 - Math.floor((c2 + 1) / 2);
  const x2 = -q2 - z2;
  return Math.max(Math.abs(q1 - q2), Math.abs(z1 - z2), Math.abs(x1 - x2));
}

const TILE_TYPE_LABELS: Record<TileType, string> = {
  CITY_CENTER: "City Center",
  TERRITORY: "Territory",
  NEUTRAL: "Neutral",
  HIDDEN: "Hidden",
};

const TERRAIN_LABELS = {
  NORMAL: "Normal",
  GOLD_VEIN: "Gold Vein (2× Interest)",
  OBSTACLE: "Obstacle (Impassable)",
  FORTRESS: "Fortress (50% Shoot Damage)",
  WATCHTOWER: "Watchtower (Radius 3 Vision)",
  RUIN: "Ancient Ruin (+500 Bounty)",
} as const;

const TERRAIN_SHORT_LABELS = {
  NORMAL: "Normal",
  GOLD_VEIN: "Gold 2×",
  OBSTACLE: "Obstacle",
  FORTRESS: "Fortress ½",
  WATCHTOWER: "Tower +3",
  RUIN: "Ruin +500",
} as const;

function visibilityBadgeVariant(
  visibility: TileVisibility
): BadgeProps["variant"] {
  switch (visibility) {
    case "OWNED":
      return "default";
    case "ENEMY":
      return "destructive";
    case "SCOUTED":
      return "secondary";
    case "NEUTRAL":
    case "FOG":
      return "outline";
  }
}

export function TileInspector({
  selectedTile,
  tiles,
  players,
  viewerSeat,
  viewerCrewCoord,
  variant = "card",
  onClose,
}: TileInspectorProps) {
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  if (!selectedTile) {
    if (variant === "floating") {
      return null;
    }
    return (
      <Card className="border-border bg-card/90">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Compass className="h-4 w-4 text-primary" />
            Tile Inspector
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Click any hex on the map to inspect coordinates (
            <code>currow</code>, <code>curcol</code>), owner, deposit, and
            stationed City Crew.
          </p>
        </CardContent>
      </Card>
    );
  }

  const tile: TileView = tiles.find(
    (item) => item.row === selectedTile.row && item.col === selectedTile.col
  ) ?? {
    row: selectedTile.row,
    col: selectedTile.col,
    visibility: "FOG",
    ownerSeat: null,
    type: "HIDDEN",
    deposit: null,
  };

  const isFog = tile.visibility === "FOG" || tile.type === "HIDDEN";

  let ownerLabel: string;
  if (isFog) {
    ownerLabel = "Hidden in Fog";
  } else if (tile.ownerSeat === null) {
    ownerLabel = "Unclaimed";
  } else {
    const ownerPlayer = players.find(
      (player) => player.seatIndex === tile.ownerSeat
    );
    const baseName =
      ownerPlayer?.displayName ?? `Seat ${tile.ownerSeat + 1}`;
    ownerLabel =
      tile.ownerSeat === viewerSeat ? `${baseName} (You)` : baseName;
  }

  const stationedCrews = isFog
    ? []
    : players.filter(
        (player) =>
          !player.defeated &&
          player.crewRow === selectedTile.row &&
          player.crewCol === selectedTile.col
      );

  const viewerPlayer = players.find((p) => p.seatIndex === viewerSeat);
  const resolvedCenterCoord: HexCoord | null =
    viewerPlayer &&
    viewerPlayer.cityCenterRow !== null &&
    viewerPlayer.cityCenterCol !== null
      ? { row: viewerPlayer.cityCenterRow, col: viewerPlayer.cityCenterCol }
      : viewerCrewCoord !== undefined
        ? viewerCrewCoord
        : viewerPlayer &&
            viewerPlayer.crewRow !== null &&
            viewerPlayer.crewCol !== null
          ? { row: viewerPlayer.crewRow, col: viewerPlayer.crewCol }
          : null;
  const centerDist = resolvedCenterCoord
    ? hexOffsetDistance(
        resolvedCenterCoord.row,
        resolvedCenterCoord.col,
        selectedTile.row,
        selectedTile.col
      )
    : null;
  const relocateCost = centerDist !== null ? 5 * centerDist + 10 : null;

  async function handleCopyCoord() {
    if (!selectedTile) return;
    if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
      return;
    }
    try {
      await navigator.clipboard.writeText(`${selectedTile.row}, ${selectedTile.col}`);
      setCopied(true);
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => setCopied(false), 1200);
    } catch {
      setCopied(false);
    }
  }

  if (variant === "floating") {
    const terrain = tile.terrain ?? "NORMAL";
    return (
      <div
        data-testid="floating-tile-pill"
        className="inline-flex flex-wrap items-center gap-2 rounded-md border border-border/90 bg-[var(--surface-panel)]/95 px-2.5 py-1.5 text-xs shadow-lg backdrop-blur-md"
      >
        <div className="inline-flex items-center gap-1">
          <span className="font-mono font-semibold tabular-nums text-foreground">
            ({selectedTile.row}, {selectedTile.col})
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="h-6 w-6"
            onClick={handleCopyCoord}
            aria-label="Copy coordinates"
            title="Copy (row, col)"
          >
            {copied ? (
              <Check className="h-3 w-3 text-emerald-400" />
            ) : (
              <Copy className="h-3 w-3" />
            )}
          </Button>
        </div>

        <Badge variant={visibilityBadgeVariant(tile.visibility)} className="px-1.5 py-0 text-[10px]">
          {tile.visibility}
        </Badge>

        {isFog ? (
          <span className="text-muted-foreground">Hidden in Fog</span>
        ) : (
          <>
            <span className="font-medium text-foreground">{ownerLabel}</span>
            <span className="inline-flex items-center gap-1 font-mono tabular-nums text-foreground">
              <Coins className="h-3 w-3 text-amber-400" aria-hidden="true" />
              {tile.deposit === null ? "—" : tile.deposit.toLocaleString("en-US")}
            </span>
          </>
        )}

        {terrain !== "NORMAL" && (
          <span
            className="rounded border border-border/80 bg-[var(--surface-elevated)] px-1.5 py-0.5 text-[10px] font-medium text-foreground"
            title={TERRAIN_LABELS[terrain]}
          >
            {TERRAIN_SHORT_LABELS[terrain]}
          </span>
        )}

        {centerDist !== null && relocateCost !== null && (
          <span
            className="font-mono text-[11px] tabular-nums text-muted-foreground"
            data-testid="tile-relocate-estimate"
            title="Hex distance and relocate budget estimate"
          >
            {centerDist}h · ${relocateCost}
          </span>
        )}

        {!isFog && stationedCrews.length > 0 && (
          <span className="inline-flex items-center gap-1 text-[11px] text-primary">
            <Users className="h-3 w-3" aria-hidden="true" />
            {stationedCrews
              .map((c) => (c.seatIndex === viewerSeat ? "You" : c.bot ? "Bot" : `P${c.seatIndex + 1}`))
              .join(", ")}
          </span>
        )}

        {onClose && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="h-6 w-6 text-muted-foreground hover:text-foreground"
            onClick={onClose}
            aria-label="Close tile inspector"
            title="Close"
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>
    );
  }

  return (
    <Card className="border-border bg-card/90" data-testid="tile-inspector">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
        <CardTitle className="flex items-center gap-2 text-sm">
          <Compass className="h-4 w-4 text-primary" />
          Tile Inspector
        </CardTitle>
        <div className="flex items-center gap-1.5">
          <Badge variant="outline" className="font-mono text-xs tabular-nums">
            ({selectedTile.row}, {selectedTile.col})
          </Badge>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={handleCopyCoord}
            aria-label="Copy coordinates"
            title="Copy (row, col)"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-2.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <MapPin className="h-3.5 w-3.5" />
            Coordinates
          </span>
          <span className="font-mono font-medium tabular-nums text-foreground">
            currow {selectedTile.row}, curcol {selectedTile.col}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <Eye className="h-3.5 w-3.5" />
            Visibility
          </span>
          <Badge variant={visibilityBadgeVariant(tile.visibility)}>
            {tile.visibility}
          </Badge>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <Shield className="h-3.5 w-3.5" />
            Tile Type
          </span>
          <span className="font-medium text-foreground">
            {TILE_TYPE_LABELS[tile.type]}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <MapIcon className="h-3.5 w-3.5" />
            Terrain
          </span>
          <span className="font-medium text-foreground">
            {TERRAIN_LABELS[tile.terrain ?? "NORMAL"]}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <Users className="h-3.5 w-3.5" />
            Owner
          </span>
          <span className="font-medium text-foreground">{ownerLabel}</span>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <Coins className="h-3.5 w-3.5" />
            Deposit
          </span>
          <span className="font-mono font-medium tabular-nums text-foreground">
            {tile.deposit === null
              ? "Hidden"
              : tile.deposit.toLocaleString("en-US")}
          </span>
        </div>

        {centerDist !== null && relocateCost !== null && (
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
              <Navigation className="h-3.5 w-3.5" />
              Relocate Est.
            </span>
            <span
              className="font-mono font-medium tabular-nums text-foreground"
              data-testid="tile-relocate-estimate"
            >
              {centerDist} {centerDist === 1 ? "hex" : "hexes"} · {relocateCost} budget
            </span>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 border-t border-border/70 pt-2">
          <span className="text-muted-foreground">City Crew</span>
          {isFog ? (
            <span className="text-muted-foreground">Hidden in Fog</span>
          ) : stationedCrews.length === 0 ? (
            <span className="text-muted-foreground">None</span>
          ) : (
            <div className="flex flex-wrap justify-end gap-1">
              {stationedCrews.map((crew) => (
                <Badge
                  key={crew.seatIndex}
                  variant={
                    crew.seatIndex === viewerSeat ||
                    (viewerSeat < 0 && crew.seatIndex === 0)
                      ? "default"
                      : "destructive"
                  }
                >
                  {crew.displayName ?? `Seat ${crew.seatIndex + 1}`}{" "}
                  {crew.seatIndex === viewerSeat
                    ? "(You)"
                    : crew.bot
                      ? "(Bot)"
                      : `(P${crew.seatIndex + 1})`}
                </Badge>
              ))}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
