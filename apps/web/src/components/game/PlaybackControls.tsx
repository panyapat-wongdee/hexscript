"use client";

import { useState } from "react";
import { AlertTriangle, FastForward, Pause, Play, Sparkles, StepForward } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import type { GameMode, PlaybackSpeed, TurnPhase } from "@/types/hexscript";

export interface PlaybackControlsProps {
  mode: GameMode;
  phase: TurnPhase;
  viewerSeat: number;
  activeSeatIndex: number;
  paused: boolean;
  speed: PlaybackSpeed;
  autoPlay: boolean;
  unlimitedTimers?: boolean;
  isDirty?: boolean;
  revCost?: number;
  onRevisePlan?: () => void;
  onExecuteTurn: () => void;
  onSetAutoPlay: (enabled: boolean) => void;
  onSetPlayback: (paused: boolean | null, speed: PlaybackSpeed | null) => void;
  onStepPlayback?: () => void;
}

const SPEED_OPTIONS: { value: PlaybackSpeed; label: string }[] = [
  { value: "X1", label: "X1" },
  { value: "X2", label: "X2" },
  { value: "X4", label: "X4" },
  { value: "INSTANT", label: "INSTANT" },
];

/**
 * Mirrors server `GameSession.setPlayback` permission rules.
 */
export function canControlPlayback(
  mode: GameMode,
  phase: TurnPhase,
  viewerSeat: number,
  activeSeatIndex: number
): boolean {
  if (phase === "GAME_OVER") {
    return false;
  }
  if (mode === "ONE_PLAYER_BOT") {
    return viewerSeat >= 0;
  }
  if (phase === "LOBBY" || phase === "INIT_PLANNING") {
    return viewerSeat === 0;
  }
  return activeSeatIndex === viewerSeat;
}

/**
 * Mirrors server `GameSession.isPauseDisabledLocked` — timed 2P Online matches disallow pause/step.
 */
export function canPausePlayback(
  mode: GameMode,
  phase: TurnPhase,
  viewerSeat: number,
  activeSeatIndex: number,
  unlimitedTimers = true
): boolean {
  if (!canControlPlayback(mode, phase, viewerSeat, activeSeatIndex)) {
    return false;
  }
  return !(mode === "TWO_PLAYER_ONLINE" && !unlimitedTimers);
}

export function PlaybackControls({
  mode,
  phase,
  viewerSeat,
  activeSeatIndex,
  paused,
  speed,
  autoPlay,
  unlimitedTimers = true,
  isDirty = false,
  revCost = 0,
  onRevisePlan,
  onExecuteTurn,
  onSetAutoPlay,
  onSetPlayback,
  onStepPlayback,
}: PlaybackControlsProps) {
  const [confirmingDirtyRun, setConfirmingDirtyRun] = useState(false);
  const canExecute = phase === "REVISION" && activeSeatIndex === viewerSeat;
  const showDirtyConfirm = confirmingDirtyRun && isDirty && canExecute;

  function handleRunTurnClick() {
    if (isDirty) {
      setConfirmingDirtyRun(true);
      return;
    }
    setConfirmingDirtyRun(false);
    onExecuteTurn();
  }
  const autoPlayDisabled = phase === "GAME_OVER";
  const playbackAllowed = canControlPlayback(
    mode,
    phase,
    viewerSeat,
    activeSeatIndex
  );
  const pauseAllowed = canPausePlayback(
    mode,
    phase,
    viewerSeat,
    activeSeatIndex,
    unlimitedTimers
  );

  let playbackHint: string | null = null;
  if (phase === "GAME_OVER") {
    playbackHint = "Match over — playback locked.";
  } else if (!playbackAllowed) {
    playbackHint =
      phase === "LOBBY" || phase === "INIT_PLANNING"
        ? "Only the Host can adjust playback before Turn 1."
        : "Only the active player can adjust playback.";
  } else if (!pauseAllowed) {
    playbackHint = "Pause is disabled in timed 2P Online matches.";
  }

  return (
    <Card
      className="border-border bg-card/90"
      data-testid="playback-controls"
    >
      <CardContent className="space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button
            type="button"
            size="sm"
            onClick={handleRunTurnClick}
            disabled={!canExecute}
            className="min-w-[120px]"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            Run Turn
          </Button>

          <div className="flex items-center gap-2.5">
            <Label
              htmlFor="auto-play-switch"
              className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground"
            >
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              Auto-Play
            </Label>
            <Switch
              id="auto-play-switch"
              aria-label="Auto-Play"
              checked={autoPlay}
              disabled={autoPlayDisabled}
              onCheckedChange={onSetAutoPlay}
            />
          </div>
        </div>

        {showDirtyConfirm && (
          <div
            role="alert"
            data-testid="dirty-run-confirm-banner"
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/50 bg-amber-500/15 px-3 py-2 text-xs text-amber-100"
          >
            <span className="inline-flex items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-300" aria-hidden="true" />
              Unsaved edits in your script — revise first or run old plan?
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {onRevisePlan && (
                <Button
                  type="button"
                  size="sm"
                  className="h-8 px-2.5 text-xs tabular-nums"
                  onClick={() => {
                    setConfirmingDirtyRun(false);
                    onRevisePlan();
                  }}
                >
                  Revise Plan{revCost > 0 ? ` (-${revCost})` : ""}
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 border-amber-500/50 px-2.5 text-xs text-amber-100 hover:bg-amber-500/20"
                onClick={() => {
                  setConfirmingDirtyRun(false);
                  onExecuteTurn();
                }}
              >
                Run Anyway
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-8 px-2 text-xs text-amber-200"
                onClick={() => setConfirmingDirtyRun(false)}
              >
                Cancel
              </Button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
          <Button
            type="button"
            variant={paused ? "default" : "outline"}
            size="sm"
            disabled={!pauseAllowed}
            onClick={() => onSetPlayback(!paused, null)}
            aria-label={paused ? "Resume playback" : "Pause playback"}
            title={
              !pauseAllowed && playbackAllowed
                ? "Pause is disabled in timed 2P Online matches"
                : undefined
            }
          >
            {paused ? (
              <>
                <Play className="h-3.5 w-3.5" />
                Resume
              </>
            ) : (
              <>
                <Pause className="h-3.5 w-3.5" />
                Pause
              </>
            )}
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!(pauseAllowed && phase === "EXECUTING" && paused && onStepPlayback)}
            onClick={onStepPlayback}
            aria-label="Step one action"
            title={
              !pauseAllowed && playbackAllowed
                ? "Single-step is disabled in timed 2P Online matches"
                : pauseAllowed && phase === "EXECUTING" && paused
                  ? "Step (+1 Action) [N]"
                  : "Pause playback to step one action at a time"
            }
          >
            <StepForward className="h-3.5 w-3.5" />
            Step
          </Button>

          <div
            className="inline-flex items-center gap-1 rounded-lg border border-border bg-background/70 p-1"
            role="group"
            aria-label="Playback Speed"
          >
            <FastForward
              className="mx-1 h-3.5 w-3.5 text-muted-foreground"
              aria-hidden="true"
            />
            {SPEED_OPTIONS.map((option) => {
              const isSelected = speed === option.value;
              return (
                <Button
                  key={option.value}
                  type="button"
                  size="sm"
                  variant={isSelected ? "default" : "ghost"}
                  disabled={!playbackAllowed}
                  aria-pressed={isSelected}
                  onClick={() => onSetPlayback(null, option.value)}
                  className={cn(
                    "h-8 px-2.5 font-mono text-xs tabular-nums",
                    !isSelected && "text-muted-foreground"
                  )}
                >
                  {option.label}
                </Button>
              );
            })}
          </div>
        </div>

        {playbackHint && (
          <p
            className="text-[11px] text-muted-foreground"
            data-testid="playback-permission-hint"
          >
            {playbackHint}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
