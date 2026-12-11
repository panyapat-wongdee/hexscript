"use client";

import { useState } from "react";
import {
  AlertTriangle,
  Info,
  Pause,
  Play,
  Sparkles,
  StepForward,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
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
  dirtyConfirmOpen?: boolean;
  onDirtyConfirmOpenChange?: (open: boolean) => void;
  onRevisePlan?: () => void;
  onExecuteTurn: () => void;
  onSetAutoPlay: (enabled: boolean) => void;
  onSetPlayback: (paused: boolean | null, speed: PlaybackSpeed | null) => void;
  onStepPlayback?: () => void;
}

const SPEED_OPTIONS: {
  value: PlaybackSpeed;
  shortLabel: string;
  isInstant?: boolean;
}[] = [
  { value: "X1", shortLabel: "1×" },
  { value: "X2", shortLabel: "2×" },
  { value: "X4", shortLabel: "4×" },
  { value: "INSTANT", shortLabel: "Instant", isInstant: true },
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
  dirtyConfirmOpen,
  onDirtyConfirmOpenChange,
  onRevisePlan,
  onExecuteTurn,
  onSetAutoPlay,
  onSetPlayback,
  onStepPlayback,
}: PlaybackControlsProps) {
  const [internalConfirmingDirtyRun, setInternalConfirmingDirtyRun] =
    useState(false);
  const confirmingDirtyRun = dirtyConfirmOpen ?? internalConfirmingDirtyRun;
  const setConfirmingDirtyRun = (next: boolean) => {
    if (onDirtyConfirmOpenChange) {
      onDirtyConfirmOpenChange(next);
    } else {
      setInternalConfirmingDirtyRun(next);
    }
  };
  const canExecute = phase === "REVISION" && activeSeatIndex === viewerSeat;
  const [prevDirtyCanExec, setPrevDirtyCanExec] = useState(isDirty && canExecute);
  if (prevDirtyCanExec !== (isDirty && canExecute)) {
    setPrevDirtyCanExec(isDirty && canExecute);
    if (!isDirty || !canExecute) {
      if (onDirtyConfirmOpenChange) {
        onDirtyConfirmOpenChange(false);
      } else {
        setInternalConfirmingDirtyRun(false);
      }
    }
  }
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
    <div
      className="relative flex h-11 shrink-0 items-center justify-between gap-2 border-t border-border bg-[var(--surface-panel)] px-3"
      data-testid="playback-controls"
    >
      {showDirtyConfirm && (
        <div
          role="alert"
          data-testid="dirty-run-confirm-banner"
          className="absolute bottom-full left-3 right-3 z-20 mb-1.5 flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/50 bg-[var(--surface-panel)]/95 px-3 py-2 text-xs text-amber-100 shadow-xl backdrop-blur-md"
        >
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle
              className="h-3.5 w-3.5 shrink-0 text-amber-300"
              aria-hidden="true"
            />
            Unsaved edits — revise first or run old plan?
          </span>
          <div className="flex items-center gap-1.5">
            {onRevisePlan && (
              <Button
                type="button"
                size="sm"
                className="h-7 px-2.5 text-xs tabular-nums"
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
              className="h-7 border-amber-500/50 px-2 text-xs text-amber-100 hover:bg-amber-500/20"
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
              className="h-7 px-2 text-xs text-amber-200"
              onClick={() => setConfirmingDirtyRun(false)}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}

      <div className="flex items-center gap-1.5">
        <Button
          type="button"
          size="toolbar"
          onClick={handleRunTurnClick}
          disabled={!canExecute}
          aria-label="Run Turn"
          title="Execute current turn"
          className="gap-1.5 px-3 font-semibold"
        >
          <Play className="h-3.5 w-3.5" aria-hidden="true" />
          Run
        </Button>

        <span className="mx-0.5 h-4 w-px bg-border" aria-hidden="true" />

        <Button
          type="button"
          variant={paused ? "default" : "ghost"}
          size="icon-sm"
          disabled={!pauseAllowed}
          onClick={() => onSetPlayback(!paused, null)}
          aria-label={paused ? "Resume playback" : "Pause playback"}
          title={
            !pauseAllowed && playbackAllowed
              ? "Pause is disabled in timed 2P Online matches"
              : paused
                ? "Resume playback"
                : "Pause playback"
          }
        >
          {paused ? (
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Pause className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={
            !(pauseAllowed && phase === "EXECUTING" && paused && onStepPlayback)
          }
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
          <StepForward className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      </div>

      <div className="flex items-center gap-2">
        {playbackHint && (
          <span
            data-testid="playback-permission-hint"
            title={playbackHint}
            aria-label={playbackHint}
            className="inline-flex h-6 w-6 items-center justify-center text-muted-foreground"
          >
            <Info className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        )}

        <div
          className="inline-flex items-center gap-0.5 rounded border border-border bg-[var(--surface-canvas)] p-0.5"
          role="group"
          aria-label="Playback Speed"
        >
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
                aria-label={option.value}
                title={`Speed ${option.value}`}
                onClick={() => onSetPlayback(null, option.value)}
                className={cn(
                  "h-6 px-2 font-mono text-[11px] tabular-nums",
                  !isSelected && "text-muted-foreground"
                )}
              >
                {option.isInstant ? (
                  <Zap className="h-3 w-3" aria-hidden="true" />
                ) : (
                  option.shortLabel
                )}
              </Button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5" title="Toggle Auto-Play">
          <Label
            htmlFor="auto-play-switch"
            className="cursor-pointer text-primary"
            title="Auto-Play turns"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="sr-only">Auto-Play</span>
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
    </div>
  );
}
