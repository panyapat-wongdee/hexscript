"use client";

import { useEffect, useRef, useState } from "react";
import { Activity, Check, Copy, EyeOff, MapPin } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { TileCoord } from "@/stores/gameStore";
import { cn } from "@/lib/utils";
import type { PlayerSummaryView, TurnEventView } from "@/types/hexscript";

export interface ActionFeedProps {
  events: TurnEventView[];
  players: PlayerSummaryView[];
  viewerSeat: number;
  onFocusTile: (coord: TileCoord) => void;
  borderless?: boolean;
}

const EVENT_TEXT_STYLES: Record<string, string> = {
  TURN_START: "text-sky-300",
  MOVE: "text-teal-300",
  INVEST: "text-emerald-300",
  COLLECT: "text-lime-300",
  SHOOT: "text-rose-300",
  RELOCATE: "text-indigo-300",
  DONE: "text-slate-400",
  PLAN_REVISED: "text-amber-300",
  LOG: "text-cyan-300",
  SCRIPT_ERROR: "text-red-300",
  DEFEAT: "text-rose-300",
  VICTORY: "text-emerald-300",
};

const EVENT_TYPE_STYLES: Record<string, string> = {
  TURN_START: "border-sky-500/40 bg-sky-500/10 text-sky-300",
  MOVE: "border-teal-500/40 bg-teal-500/10 text-teal-300",
  INVEST: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  COLLECT: "border-lime-500/40 bg-lime-500/10 text-lime-300",
  SHOOT: "border-rose-500/40 bg-rose-500/10 text-rose-300",
  RELOCATE: "border-indigo-500/40 bg-indigo-500/10 text-indigo-300",
  DONE: "border-slate-500/40 bg-slate-500/10 text-slate-300",
  PLAN_REVISED: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  LOG: "border-cyan-500/40 bg-cyan-500/10 text-cyan-300",
  SCRIPT_ERROR: "border-red-500/50 bg-red-500/15 text-red-300",
  DEFEAT: "border-destructive/60 bg-destructive/15 text-rose-200",
  VICTORY: "border-emerald-400/60 bg-emerald-400/15 text-emerald-200",
};

const EVENT_BORDER_ACCENTS: Record<string, string> = {
  SHOOT: "border-l-2 border-l-rose-400",
  SCRIPT_ERROR: "border-l-2 border-l-red-500",
  DEFEAT: "border-l-2 border-l-rose-500",
  VICTORY: "border-l-2 border-l-emerald-400",
  LOG: "border-l-2 border-l-cyan-400",
};

function getSeatLabel(
  seatIndex: number,
  players: PlayerSummaryView[],
  viewerSeat: number
): string {
  if (seatIndex === viewerSeat) {
    return "You";
  }
  const player = players.find((item) => item.seatIndex === seatIndex);
  if (player?.displayName?.trim()) {
    return player.displayName;
  }
  if (player?.bot) {
    return "Bot";
  }
  return `Seat ${seatIndex + 1}`;
}

export function ActionFeed({
  events,
  players,
  viewerSeat,
  onFocusTile,
  borderless = false,
}: ActionFeedProps) {
  const [filter, setFilter] = useState<"ALL" | "COMBAT" | "ERRORS" | "LOGS">("ALL");
  const [copiedLog, setCopiedLog] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);
  const filteredEvents = events.filter((ev) => {
    if (filter === "COMBAT") return ev.type === "SHOOT" || ev.type === "DEFEAT";
    if (filter === "ERRORS") return ev.type === "SCRIPT_ERROR";
    if (filter === "LOGS") return ev.type === "LOG";
    return true;
  });
  const newestFirst = [...filteredEvents].reverse();

  const headerBar = (
    <>
      <div className="flex items-center justify-between gap-2">
        {!borderless ? (
          <CardTitle className="flex items-center gap-2 text-sm">
            <Activity className="h-4 w-4 text-primary" />
            Action Feed
          </CardTitle>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <Activity className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            {events.length} {events.length === 1 ? "event" : "events"}
          </span>
        )}
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            aria-label={copiedLog ? "Log copied" : "Copy log"}
            title={copiedLog ? "Copied" : "Copy action log"}
            onClick={() => {
              const text = filteredEvents
                .map((e) => `[T${e.turn}] ${e.type}: ${e.message}`)
                .join("\n");
              void navigator.clipboard
                ?.writeText(text)
                .then(() => {
                  setCopiedLog(true);
                  if (copyTimerRef.current) {
                    clearTimeout(copyTimerRef.current);
                  }
                  copyTimerRef.current = setTimeout(() => setCopiedLog(false), 2000);
                })
                .catch(() => {});
            }}
          >
            {copiedLog ? (
              <Check className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
          </Button>
          {!borderless && (
            <Badge variant="outline" className="font-mono text-xs tabular-nums">
              {events.length} {events.length === 1 ? "event" : "events"}
            </Badge>
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-1" role="group" aria-label="Action feed filter">
        {(["ALL", "COMBAT", "ERRORS", "LOGS"] as const).map((tab) => (
          <Button
            key={tab}
            type="button"
            size="sm"
            variant={filter === tab ? "default" : "ghost"}
            className={cn(
              "h-7 px-2 text-xs",
              filter !== tab && "border border-border/60"
            )}
            aria-pressed={filter === tab}
            onClick={() => setFilter(tab)}
          >
            {tab === "ALL"
              ? "All"
              : tab === "COMBAT"
                ? "Combat"
                : tab === "ERRORS"
                  ? "Errors"
                  : "Logs"}
          </Button>
        ))}
      </div>
    </>
  );

  const eventList =
    newestFirst.length === 0 ? (
      <p className="rounded-md border border-dashed border-border bg-[var(--surface-canvas)] px-3 py-5 text-center text-xs text-muted-foreground">
        No combat or construction actions recorded yet.
      </p>
    ) : (
      <ul
        role="log"
        aria-live="polite"
        aria-relevant="additions text"
        className={cn(
          borderless
            ? "flex-1 divide-y divide-border/50"
            : "max-h-72 space-y-1.5 overflow-y-auto pr-1"
        )}
      >
        {newestFirst.map((event, idx) => {
          const chronologicalIndex = filteredEvents.length - 1 - idx;
          const typeStyle =
            EVENT_TYPE_STYLES[event.type] ??
            "border-border bg-background text-muted-foreground";
          const typeTextStyle =
            EVENT_TEXT_STYLES[event.type] ?? "text-muted-foreground";
          const accentClass = EVENT_BORDER_ACCENTS[event.type] ?? "";
          const seatLabel = getSeatLabel(
            event.seatIndex,
            players,
            viewerSeat
          );
          const hasCoord = event.row !== null && event.col !== null;

          if (borderless) {
            return (
              <li
                key={
                  event.seq ??
                  `${event.turn}-${event.seatIndex}-${event.type}-${chronologicalIndex}`
                }
                className={cn(
                  "px-2.5 py-1.5 text-xs transition-colors hover:bg-[var(--surface-elevated)]/50",
                  accentClass
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5 font-mono text-[11px]">
                    <span className="tabular-nums text-muted-foreground">
                      T{event.turn}
                    </span>
                    <span className={cn("font-semibold", typeTextStyle)}>
                      {event.type}
                    </span>
                    <span className="font-sans font-medium text-foreground">
                      {seatLabel}
                    </span>
                    {event.redacted && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] text-slate-400">
                        <EyeOff className="h-2.5 w-2.5" aria-hidden="true" />
                        Fog
                      </span>
                    )}
                  </div>

                  {hasCoord && (
                    <button
                      type="button"
                      onClick={() =>
                        onFocusTile({
                          row: event.row as number,
                          col: event.col as number,
                        })
                      }
                      aria-label={`Focus tile (${event.row}, ${event.col})`}
                      className="inline-flex shrink-0 items-center gap-0.5 rounded px-1 py-0.5 font-mono text-[11px] tabular-nums text-primary transition-colors hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <MapPin className="h-2.5 w-2.5" aria-hidden="true" />(
                      {event.row}, {event.col})
                    </button>
                  )}
                </div>

                <p className="mt-0.5 leading-snug text-muted-foreground">
                  {event.message}
                </p>
              </li>
            );
          }

          return (
            <li
              key={
                event.seq ??
                `${event.turn}-${event.seatIndex}-${event.type}-${chronologicalIndex}`
              }
              className={cn(
                "rounded-md border border-border/80 bg-[var(--surface-canvas)] p-2 text-xs",
                accentClass
              )}
            >
              <div className="mb-1 flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge
                    variant="outline"
                    className="h-5 px-1.5 font-mono text-[10px] text-muted-foreground"
                  >
                    Turn {event.turn}
                  </Badge>
                  <Badge
                    variant="outline"
                    className={cn("h-5 px-1.5 font-mono text-[10px]", typeStyle)}
                  >
                    {event.type}
                  </Badge>
                  <span className="font-medium text-foreground">
                    {seatLabel}
                  </span>
                  {event.redacted && (
                    <Badge
                      variant="outline"
                      className="h-5 border-slate-500/40 bg-slate-500/10 px-1.5 text-[10px] text-slate-300"
                    >
                      <EyeOff className="mr-1 h-2.5 w-2.5" />
                      Fog
                    </Badge>
                  )}
                </div>

                {hasCoord && (
                  <button
                    type="button"
                    onClick={() =>
                      onFocusTile({
                        row: event.row as number,
                        col: event.col as number,
                      })
                    }
                    aria-label={`Focus tile (${event.row}, ${event.col})`}
                    className="inline-flex items-center gap-1 rounded border border-primary/40 bg-primary/10 px-1.5 py-0.5 font-mono text-[11px] text-primary transition-colors hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <MapPin className="h-3 w-3" />({event.row}, {event.col})
                  </button>
                )}
              </div>

              <p className="leading-relaxed text-muted-foreground">
                {event.message}
              </p>
            </li>
          );
        })}
      </ul>
    );

  if (borderless) {
    return (
      <div
        className="flex h-full min-h-0 flex-col bg-[var(--surface-panel)]"
        data-testid="action-feed"
      >
        <div className="shrink-0 space-y-2 border-b border-border px-3 py-2">
          {headerBar}
        </div>
        <div className={cn("min-h-0 flex-1 overflow-y-auto", !borderless && "p-2.5")}>
          {eventList}
        </div>
      </div>
    );
  }

  return (
    <Card className="border-border bg-card/90" data-testid="action-feed">
      <CardHeader className="space-y-2 pb-3">{headerBar}</CardHeader>
      <CardContent className="pt-0">{eventList}</CardContent>
    </Card>
  );
}
