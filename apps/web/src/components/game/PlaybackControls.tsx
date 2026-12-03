"use client";

import { FastForward, Pause, Play, Sparkles, StepForward } from "lucide-react";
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

export function PlaybackControls({
  mode,
  phase,
  viewerSeat,
  activeSeatIndex,
  paused,
  speed,
  autoPlay,
  onExecuteTurn,
  onSetAutoPlay,
  onSetPlayback,
  onStepPlayback,
}: PlaybackControlsProps) {
  const canExecute = phase === "REVISION" && activeSeatIndex === viewerSeat;
  const autoPlayDisabled = phase === "GAME_OVER";
  const playbackAllowed = canControlPlayback(
    mode,
    phase,
    viewerSeat,
    activeSeatIndex
  );

  let playbackHint: string | null = null;
  if (phase === "GAME_OVER") {
    playbackHint = "Match over — playback locked.";
  } else if (!playbackAllowed) {
    playbackHint =
      phase === "LOBBY" || phase === "INIT_PLANNING"
        ? "Only the Host can adjust playback before Turn 1."
        : "Only the active player can adjust playback.";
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
            onClick={onExecuteTurn}
            disabled={!canExecute}
            className="min-w-[120px]"
          >
            <Play className="h-3.5 w-3.5" />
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

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
          <Button
            type="button"
            variant={paused ? "default" : "outline"}
            size="sm"
            disabled={!playbackAllowed}
            onClick={() => onSetPlayback(!paused, null)}
            aria-label={paused ? "Resume playback" : "Pause playback"}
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
            disabled={!(playbackAllowed && phase === "EXECUTING" && paused && onStepPlayback)}
            onClick={onStepPlayback}
            aria-label="Step one action"
            title={
              playbackAllowed && phase === "EXECUTING" && paused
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
                    "h-7 px-2 font-mono text-[11px]",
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
