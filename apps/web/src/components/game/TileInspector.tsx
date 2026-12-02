"use client";

import { Compass, Coins, Eye, Map as MapIcon, MapPin, Shield, Users } from "lucide-react";
import { Badge, type BadgeProps } from "@/components/ui/badge";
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
}: TileInspectorProps) {
  if (!selectedTile) {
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
          player.crewRow === selectedTile.row &&
          player.crewCol === selectedTile.col
      );

  return (
    <Card className="border-border bg-card/90" data-testid="tile-inspector">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
        <CardTitle className="flex items-center gap-2 text-sm">
          <Compass className="h-4 w-4 text-primary" />
          Tile Inspector
        </CardTitle>
        <Badge variant="outline" className="font-mono text-xs">
          ({selectedTile.row}, {selectedTile.col})
        </Badge>
      </CardHeader>
      <CardContent className="space-y-2.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <MapPin className="h-3.5 w-3.5" />
            Coordinates
          </span>
          <span className="font-mono font-medium text-foreground">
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
          <span className="font-mono font-medium text-foreground">
            {tile.deposit === null
              ? "Hidden"
              : tile.deposit.toLocaleString("en-US")}
          </span>
        </div>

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
                    crew.seatIndex === viewerSeat ? "default" : "destructive"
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
