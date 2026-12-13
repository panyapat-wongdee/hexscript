"use client";

import { Fragment } from "react";
import {
  Bot,
  CheckCircle2,
  Clock3,
  Coins,
  Crown,
  Heart,
  MapPin,
  ShieldAlert,
  Sparkles,
  User,
} from "lucide-react";
import { formatRemainingMs, useTickNow } from "@/lib/countdown";
import { cn } from "@/lib/utils";
import type { PlayerSummaryView, TileView, TurnPhase } from "@/types/hexscript";

export interface PlayerHudCardsProps {
  players: PlayerSummaryView[];
  viewerSeat: number;
  activeSeatIndex: number;
  phase: TurnPhase;
  clockOffsetMs?: number;
  tiles?: TileView[];
  initCenterDeposit?: number;
  territoryControlStreak?: number[];
  territoryControlPercent?: number;
  onFocusTile?: (coord: { row: number; col: number }) => void;
}

export function PlayerHudCards({
  players,
  viewerSeat,
  activeSeatIndex,
  phase,
  clockOffsetMs = 0,
  tiles = [],
  initCenterDeposit = 100,
  territoryControlStreak = [],
  territoryControlPercent = 0,
  onFocusTile,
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
      className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-stretch gap-2 border-b border-border bg-[var(--surface-panel)] px-3 py-1.5"
      data-testid="player-hud-cards"
    >
      {orderedPlayers.map((player, index) => {
        const isViewer = player.seatIndex === viewerSeat;
        const isActiveTurn =
          (phase === "REVISION" || phase === "EXECUTING") &&
          activeSeatIndex === player.seatIndex;
        const displayName =
          player.displayName?.trim() || `Seat ${player.seatIndex + 1}`;
        const centerLabel =
          player.cityCenterRow !== null && player.cityCenterCol !== null
            ? `(${player.cityCenterRow}, ${player.cityCenterCol})`
            : null;
        const budgetLabel =
          player.budget !== null
            ? player.budget.toLocaleString("en-US")
            : "Fog";

        const centerTile =
          player.cityCenterRow !== null && player.cityCenterCol !== null
            ? tiles.find(
                (t) =>
                  t.row === player.cityCenterRow &&
                  t.col === player.cityCenterCol
              )
            : undefined;
        const centerHp =
          centerTile && centerTile.visibility !== "FOG"
            ? centerTile.deposit
            : null;
        const pct =
          centerHp !== null && initCenterDeposit > 0
            ? Math.min(
                100,
                Math.max(0, Math.round((centerHp / initCenterDeposit) * 100))
              )
            : 0;

        const isDisconnected =
          player.joined && !player.bot && player.connected === false;
        const streakCount = territoryControlStreak[player.seatIndex] ?? 0;

        return (
          <Fragment key={player.seatIndex}>
            {index > 0 && (
              <span
                className="self-center shrink-0 font-mono text-[10px] font-semibold uppercase tracking-widest text-muted-foreground/70"
                aria-hidden="true"
              >
                vs
              </span>
            )}
            <div
              data-testid={`player-hud-seat-${player.seatIndex}`}
              data-active-turn={isActiveTurn ? "true" : "false"}
              className={cn(
                "@container flex min-w-0 flex-col justify-between gap-1 rounded-md border px-2.5 py-1.5 text-xs transition-colors",
                isActiveTurn
                  ? "border-primary/50 bg-primary/10 ring-1 ring-primary/30"
                  : "border-border/60 bg-[var(--surface-elevated)]/40",
                player.defeated && "opacity-60"
              )}
            >
              <div className="flex min-w-0 items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  {isActiveTurn && (
                    <span
                      className="h-2 w-2 shrink-0 rounded-full bg-amber-400 animate-pulse motion-reduce:animate-none"
                      title="Active Turn"
                      aria-label="Active Turn"
                    />
                  )}
                  {player.bot ? (
                    <Bot
                      className="h-3.5 w-3.5 shrink-0 text-rose-400"
                      aria-hidden="true"
                    />
                  ) : (
                    <User
                      className={cn(
                        "h-3.5 w-3.5 shrink-0",
                        isViewer || player.seatIndex === 0
                          ? "text-primary"
                          : "text-rose-400"
                      )}
                      aria-hidden="true"
                    />
                  )}
                  <span className="truncate font-semibold text-foreground">
                    {displayName}
                  </span>
                  {isViewer && (
                    <span className="shrink-0 rounded bg-primary/15 px-1 font-mono text-[10px] font-medium text-primary">
                      You
                    </span>
                  )}
                  {player.bot &&
                    player.botDifficulty &&
                    !displayName
                      .toLowerCase()
                      .includes(player.botDifficulty.toLowerCase()) && (
                      <span className="hidden shrink-0 rounded bg-[var(--surface-elevated)] px-1 font-mono text-[10px] text-muted-foreground xl:inline">
                        {player.botDifficulty.charAt(0).toUpperCase() +
                          player.botDifficulty.slice(1).toLowerCase()}
                      </span>
                    )}
                </div>

                {player.joined && (
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span
                      className={cn(
                        "inline-flex items-center",
                        player.submittedInitialPlan
                          ? "text-emerald-400"
                          : "text-muted-foreground/50"
                      )}
                      title={
                        player.submittedInitialPlan
                          ? "Plan ready"
                          : "Plan pending"
                      }
                      aria-label={
                        player.submittedInitialPlan
                          ? "Plan ready"
                          : "Plan pending"
                      }
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>

                    {player.autoPlay && (
                      <span
                        className="inline-flex items-center text-sky-300"
                        title="Auto-Play active"
                        aria-label="Auto-Play active"
                      >
                        <Sparkles className="h-3 w-3" aria-hidden="true" />
                      </span>
                    )}

                    {territoryControlPercent > 0 && streakCount > 0 && (
                      <span
                        className="rounded border border-amber-400/50 bg-amber-500/15 px-1 font-mono text-[10px] text-amber-200"
                        title="Territory Control streak"
                      >
                        Ctrl {streakCount}/2
                      </span>
                    )}

                    {player.defeated && (
                      <span
                        className="inline-flex items-center text-destructive"
                        title="Defeated"
                        aria-label="Defeated"
                      >
                        <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                    )}

                    {isDisconnected && (
                      <span
                        className="rounded border border-amber-500/50 bg-amber-500/15 px-1 font-mono text-[10px] text-amber-200"
                        title={
                          phase !== "GAME_OVER" &&
                          player.disconnectDeadlineEpochMs != null
                            ? `Disconnected · Forfeit in ${formatRemainingMs(player.disconnectDeadlineEpochMs - nowMs)}`
                            : "Disconnected"
                        }
                      >
                        {phase !== "GAME_OVER" &&
                        player.disconnectDeadlineEpochMs != null
                          ? `DC ${formatRemainingMs(player.disconnectDeadlineEpochMs - nowMs)}`
                          : "DC"}
                      </span>
                    )}
                  </div>
                )}
              </div>

              {!player.joined ? (
                <div className="flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
                  <Clock3 className="h-3 w-3" aria-hidden="true" />
                  <span>Waiting</span>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[11px] tabular-nums">
                  <span
                    className="inline-flex items-center gap-1 text-foreground"
                    title="Budget"
                  >
                    <Coins
                      className="h-3 w-3 text-amber-400"
                      aria-hidden="true"
                    />
                    {budgetLabel}
                  </span>

                  <span
                    className="inline-flex items-center gap-1 text-foreground"
                    title="Owned regions"
                  >
                    <Crown
                      className="h-3 w-3 text-teal-400"
                      aria-hidden="true"
                    />
                    {player.ownedRegionCount !== null
                      ? player.ownedRegionCount
                      : "?"}
                  </span>

                  <span
                    className="inline-flex items-center gap-1.5 text-foreground"
                    title={
                      centerHp !== null
                        ? `City Center HP: ${centerHp.toLocaleString("en-US")}`
                        : "City Center HP hidden"
                    }
                  >
                    <Heart
                      className={cn(
                        "h-3 w-3",
                        centerHp === null
                          ? "text-muted-foreground"
                          : pct > 50
                            ? "text-emerald-400"
                            : pct > 25
                              ? "text-amber-400"
                              : "text-rose-400"
                      )}
                      aria-hidden="true"
                    />
                    <span>
                      {centerHp !== null ? centerHp.toLocaleString("en-US") : "—"}
                    </span>
                    {centerHp !== null && (
                      <span className="hidden h-1.5 w-8 overflow-hidden rounded-full bg-border/80 xl:inline-block">
                        <span
                          className={cn(
                            "block h-full rounded-full transition-all",
                            pct > 50
                              ? "bg-emerald-400"
                              : pct > 25
                                ? "bg-amber-400"
                                : "bg-rose-400"
                          )}
                          style={{ width: `${pct}%` }}
                        />
                      </span>
                    )}
                  </span>

                  {onFocusTile && centerLabel ? (
                    <button
                      type="button"
                      onClick={() =>
                        onFocusTile({
                          row: player.cityCenterRow!,
                          col: player.cityCenterCol!,
                        })
                      }
                      className="hidden items-center gap-0.5 rounded px-1 text-primary hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring @[220px]:inline-flex"
                      title="Focus City Center on board"
                    >
                      <MapPin className="h-3 w-3" aria-hidden="true" />
                      {centerLabel}
                    </button>
                  ) : centerLabel ? (
                    <span
                      className="hidden items-center gap-0.5 text-muted-foreground @[220px]:inline-flex"
                      title="City Center coordinates"
                    >
                      <MapPin className="h-3 w-3" aria-hidden="true" />
                      {centerLabel}
                    </span>
                  ) : null}
                </div>
              )}
            </div>
          </Fragment>
        );
      })}
    </section>
  );
}
