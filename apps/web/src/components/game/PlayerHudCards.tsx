"use client";

import {
  Bot,
  CheckCircle2,
  Clock3,
  Coins,
  Crown,
  MapPin,
  ShieldAlert,
  Sparkles,
  User,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { formatRemainingMs, useTickNow } from "@/lib/countdown";
import { cn } from "@/lib/utils";
import type { PlayerSummaryView, TurnPhase } from "@/types/hexscript";

export interface PlayerHudCardsProps {
  players: PlayerSummaryView[];
  viewerSeat: number;
  activeSeatIndex: number;
  phase: TurnPhase;
  clockOffsetMs?: number;
}

export function PlayerHudCards({
  players,
  viewerSeat,
  activeSeatIndex,
  phase,
  clockOffsetMs = 0,
}: PlayerHudCardsProps) {
  const orderedPlayers = [...players].sort((a, b) => a.seatIndex - b.seatIndex);
  const hasDisconnectCountdown =
    phase !== "GAME_OVER" &&
    orderedPlayers.some(
      (p) =>
        p.joined &&
        !p.bot &&
        p.connected === false &&
        p.disconnectDeadlineEpochMs != null
    );
  const nowMs = useTickNow(hasDisconnectCountdown, clockOffsetMs);

  return (
    <section
      aria-label="Player HUD"
      className="grid gap-3 sm:grid-cols-2"
      data-testid="player-hud-cards"
    >
      {orderedPlayers.map((player) => {
        const isViewer = player.seatIndex === viewerSeat;
        const isActiveTurn =
          (phase === "REVISION" || phase === "EXECUTING") &&
          activeSeatIndex === player.seatIndex;
        const displayName =
          player.displayName?.trim() || `Seat ${player.seatIndex + 1}`;
        const centerLabel =
          player.cityCenterRow !== null && player.cityCenterCol !== null
            ? `(${player.cityCenterRow}, ${player.cityCenterCol})`
            : "Hidden";
        const budgetLabel =
          player.budget !== null
            ? player.budget.toLocaleString("en-US")
            : "Fog";

        return (
          <Card
            key={player.seatIndex}
            data-testid={`player-hud-seat-${player.seatIndex}`}
            data-active-turn={isActiveTurn ? "true" : "false"}
            className={cn(
              "border-border bg-card/90 transition-all",
              isActiveTurn &&
                "border-primary/80 ring-2 ring-primary/40 shadow-md shadow-primary/10",
              player.defeated && "border-destructive/60 opacity-80"
            )}
          >
            <CardContent className="space-y-3 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {player.bot ? (
                      <Bot className="h-4 w-4 text-rose-400" />
                    ) : (
                      <User className="h-4 w-4 text-primary" />
                    )}
                    <span className="text-sm font-semibold text-foreground">
                      {displayName}
                    </span>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      #{player.seatIndex + 1}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-1.5">
                  {isViewer && <Badge variant="default">You</Badge>}
                  {player.bot && (
                    <Badge variant="secondary">
                      Bot
                      {player.botDifficulty ? ` · ${player.botDifficulty}` : ""}
                    </Badge>
                  )}
                  {isActiveTurn && (
                    <Badge
                      variant="outline"
                      className="border-amber-400/60 bg-amber-400/15 text-amber-200"
                    >
                      Active Turn
                    </Badge>
                  )}
                  {player.autoPlay && (
                    <Badge
                      variant="outline"
                      className="border-sky-400/50 bg-sky-400/10 text-sky-300"
                    >
                      <Sparkles className="mr-1 h-3 w-3" />
                      Auto-Play
                    </Badge>
                  )}
                  {player.defeated && (
                    <Badge variant="destructive">
                      <ShieldAlert className="mr-1 h-3 w-3" />
                      Defeated
                    </Badge>
                  )}
                  {player.joined && !player.bot && player.connected === false && (
                    <Badge
                      variant="outline"
                      className="border-amber-500/60 bg-amber-500/15 text-amber-200"
                    >
                      {phase !== "GAME_OVER" &&
                      player.disconnectDeadlineEpochMs != null
                        ? `Disconnected · Forfeit in ${formatRemainingMs(player.disconnectDeadlineEpochMs - nowMs)}`
                        : "Disconnected"}
                    </Badge>
                  )}
                </div>
              </div>

              {!player.joined ? (
                <div className="flex items-center gap-2 rounded-md border border-dashed border-border bg-background/60 px-3 py-2 text-xs text-muted-foreground">
                  <Clock3 className="h-3.5 w-3.5" />
                  <span>Waiting to join</span>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                  <div className="flex items-center justify-between gap-1 rounded bg-background/60 px-2.5 py-1.5">
                    <span className="inline-flex items-center gap-1 text-muted-foreground">
                      <Coins className="h-3.5 w-3.5" />
                      Budget
                    </span>
                    <span className="font-mono font-semibold text-foreground">
                      {budgetLabel}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-1 rounded bg-background/60 px-2.5 py-1.5">
                    <span className="inline-flex items-center gap-1 text-muted-foreground">
                      <Crown className="h-3.5 w-3.5" />
                      Regions
                    </span>
                    <span className="font-mono font-semibold text-foreground">
                      {player.ownedRegionCount}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-1 rounded bg-background/60 px-2.5 py-1.5">
                    <span className="inline-flex items-center gap-1 text-muted-foreground">
                      <MapPin className="h-3.5 w-3.5" />
                      Center
                    </span>
                    <span className="font-mono font-medium text-foreground">
                      {centerLabel}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-1 rounded bg-background/60 px-2.5 py-1.5">
                    <span className="text-muted-foreground">Plan</span>
                    {player.submittedInitialPlan ? (
                      <span className="inline-flex items-center gap-1 font-medium text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Ready
                      </span>
                    ) : (
                      <span className="text-muted-foreground">Pending</span>
                    )}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        );
      })}
    </section>
  );
}
