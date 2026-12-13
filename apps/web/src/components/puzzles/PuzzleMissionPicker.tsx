"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  EyeOff,
  History,
  Mountain,
  Puzzle,
  Star,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { renderInlineCode } from "@/lib/inlineCode";
import { loadPuzzleProgress, PUZZLE_MISSIONS, type PuzzleProgressMap } from "@/lib/puzzles";
import { cn } from "@/lib/utils";

const emptySubscribe = () => () => {};

function useIsClient(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
}

export function PuzzleMissionPicker() {
  const isClient = useIsClient();
  const progress: PuzzleProgressMap = isClient ? loadPuzzleProgress() : {};

  const solvedCount = PUZZLE_MISSIONS.filter((m) => progress[m.id]?.solved).length;
  const totalStars = PUZZLE_MISSIONS.reduce(
    (sum, m) => sum + (progress[m.id]?.stars ?? 0),
    0
  );
  const maxStars = PUZZLE_MISSIONS.length * 3;

  return (
    <div className="min-h-dvh bg-[var(--surface-canvas)]">
      <main
        id="main-content"
        className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6"
        data-testid="puzzle-mission-picker"
      >
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              aria-label="HexScript Lobby"
              title="HexScript Lobby"
              className="shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/icon.svg"
                alt=""
                aria-hidden="true"
                width={36}
                height={36}
                className="h-9 w-9 rounded-md border border-border bg-[var(--surface-panel)] p-0.5"
              />
            </Link>
            <div>
              <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight text-foreground sm:text-2xl">
                <Puzzle className="h-5 w-5 text-primary" aria-hidden="true" />
                Puzzle Missions
              </h1>
              <p className="text-xs text-muted-foreground">
                10 tactical HexScript challenges — 100% client-side with par star ratings.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2 rounded-md border border-border bg-[var(--surface-panel)] px-3 py-1.5 text-xs">
              <span className="font-mono font-semibold tabular-nums text-foreground" title="Missions solved">
                {solvedCount}/{PUZZLE_MISSIONS.length}
              </span>
              <span className="text-muted-foreground">solved</span>
              <span className="h-3.5 w-px bg-border" aria-hidden="true" />
              <Star className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
              <span className="font-mono font-semibold tabular-nums text-amber-300">
                {totalStars}/{maxStars}
              </span>
            </div>
            <nav aria-label="Puzzle navigation" className="flex flex-wrap items-center gap-2">
              <Link
                href="/replay"
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                <History className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                Replays
              </Link>
              <Link
                href="/how-to-play"
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                <BookOpen className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                How to Play
              </Link>
              <Link
                href="/"
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Back to Lobby
              </Link>
            </nav>
          </div>
        </header>

        <div className="grid gap-4 md:grid-cols-2">
          {PUZZLE_MISSIONS.map((mission, idx) => {
            const entry = progress[mission.id];
            const solved = Boolean(entry?.solved);
            const stars = entry?.stars ?? 0;

            return (
              <Link
                key={mission.id}
                href={`/puzzles/${mission.id}`}
                data-testid={`puzzle-mission-card-${mission.id}`}
                className={cn(
                  "group flex flex-col justify-between gap-3 rounded-lg border p-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  solved
                    ? "border-emerald-500/40 bg-[var(--surface-panel)] hover:border-emerald-400/70"
                    : "border-border bg-[var(--surface-panel)] hover:border-primary/60"
                )}
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Badge
                        variant="outline"
                        className="shrink-0 border-primary/40 bg-primary/10 px-2.5 py-0.5 font-mono text-xs font-semibold text-primary"
                      >
                        M{idx + 1}
                      </Badge>
                      <h2 className="truncate text-base font-semibold text-foreground group-hover:text-primary">
                        {mission.title.replace(/^Mission \d+\s+—\s+/, "")}
                      </h2>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {solved && (
                        <CheckCircle2
                          className="h-4.5 w-4.5 text-emerald-400"
                          aria-label="Solved"
                        />
                      )}
                      <span
                        className="inline-flex items-center gap-0.5"
                        aria-label={`${stars} of 3 stars`}
                      >
                        {[0, 1, 2].map((starIdx) => (
                          <Star
                            key={starIdx}
                            className={cn(
                              "h-4.5 w-4.5",
                              starIdx < stars
                                ? "fill-amber-400 text-amber-400"
                                : "text-muted-foreground/35"
                            )}
                            aria-hidden="true"
                          />
                        ))}
                      </span>
                    </div>
                  </div>

                  <p className="text-xs font-medium text-muted-foreground">
                    {mission.subtitle}
                  </p>
                  <p className="line-clamp-2 text-xs leading-relaxed text-foreground/85">
                    {renderInlineCode(mission.objectiveSummary)}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-3 text-xs">
                  <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
                    {mission.fogOfWar && (
                      <Badge variant="outline" className="h-6 gap-1.5 px-2.5 text-xs font-medium">
                        <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                        Fog
                      </Badge>
                    )}
                    {mission.specialTiles.length > 0 && (
                      <Badge variant="outline" className="h-6 gap-1.5 px-2.5 text-xs font-medium">
                        <Mountain className="h-3.5 w-3.5" aria-hidden="true" />
                        Terrain
                      </Badge>
                    )}
                    {solved && entry?.bestTurns !== undefined && (
                      <span className="font-mono text-xs text-emerald-400">
                        Best: {entry.bestTurns} {entry.bestTurns === 1 ? "turn" : "turns"}
                      </span>
                    )}
                  </div>

                  <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
                    {solved ? "Replay" : "Start"}
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      </main>
    </div>
  );
}
