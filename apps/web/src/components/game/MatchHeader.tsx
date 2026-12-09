"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  Clock,
  Copy,
  Eye,
  Loader2,
  LogOut,
  MoreHorizontal,
  RefreshCw,
  Trash2,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { RangeSlider } from "@/components/ui/range-slider";
import { formatRemainingMs, useTickNow } from "@/lib/countdown";
import type { StompConnectionStatus } from "@/lib/stompClient";
import { cn } from "@/lib/utils";
import type {
  EmoteEvent,
  EmoteType,
  GameMode,
  TurnPhase,
} from "@/types/hexscript";

const EMOTE_PRESETS: readonly {
  emote: EmoteType;
  label: string;
  toastText: string;
}[] = [
  { emote: "GLHF", label: "GLHF", toastText: "GLHF!" },
  { emote: "NICE_MOVE", label: "Nice!", toastText: "Nice move!" },
  { emote: "GOOD_SHOT", label: "Good Shot", toastText: "Good Shot!" },
  { emote: "THINKING", label: "Thinking...", toastText: "Thinking..." },
  { emote: "GG", label: "GG", toastText: "Good game!" },
  { emote: "CLOSE_CALL", label: "Close!", toastText: "Close call!" },
];

export interface MatchHeaderProps {
  roomId: string;
  mode: GameMode;
  phase: TurnPhase;
  viewerSeat?: number;
  spectatorCount?: number;
  realTurn: number;
  totalTurn: number;
  unlimitedTimers: boolean;
  phaseDeadlineEpochMs: number | null;
  evictionDeadlineEpochMs?: number | null;
  evictionReason?: string | null;
  clockOffsetMs?: number;
  connectionStatus: StompConnectionStatus;
  onSyncRoom: () => void;
  onReconnect?: () => void;
  onCloseRoom?: () => void;
  closingRoom?: boolean;
  onResign?: () => void;
  resigning?: boolean;
  onLeaveSpectate?: () => void;
  leavingSpectate?: boolean;
  sfxMuted?: boolean;
  onToggleSfx?: () => void;
  sfxVolume?: number;
  onChangeSfxVolume?: (volume: number) => void;
  activeEmote?: EmoteEvent | null;
  onSendEmote?: (emote: EmoteType) => void;
}

const PHASE_LABELS: Record<TurnPhase, string> = {
  LOBBY: "Waiting",
  INIT_PLANNING: "Initial Planning",
  REVISION: "Revision",
  EXECUTING: "Executing",
  GAME_OVER: "Game Over",
};

function phaseBadgeVariant(phase: TurnPhase): BadgeProps["variant"] {
  switch (phase) {
    case "LOBBY":
      return "outline";
    case "INIT_PLANNING":
      return "secondary";
    case "REVISION":
      return "default";
    case "EXECUTING":
      return "secondary";
    case "GAME_OVER":
      return "destructive";
  }
}

function connectionBadgeMeta(status: StompConnectionStatus): {
  label: string;
  variant: BadgeProps["variant"];
  className: string;
} {
  switch (status) {
    case "connected":
      return {
        label: "Connected",
        variant: "outline",
        className: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
      };
    case "connecting":
      return {
        label: "Connecting",
        variant: "outline",
        className: "border-sky-500/40 bg-sky-500/10 text-sky-300",
      };
    case "reconnecting":
      return {
        label: "Reconnecting",
        variant: "outline",
        className: "border-amber-500/40 bg-amber-500/10 text-amber-300",
      };
    case "error":
      return {
        label: "Error",
        variant: "destructive",
        className: "",
      };
    case "disconnected":
    case "idle":
      return {
        label: status === "disconnected" ? "Disconnected" : "Idle",
        variant: "outline",
        className: "border-border text-muted-foreground",
      };
  }
}

function formatCountdown(remainingMs: number): {
  text: string;
  remainingSeconds: number;
} {
  const remainingSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(remainingSeconds / 60);
  const seconds = remainingSeconds % 60;
  return {
    text: `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`,
    remainingSeconds,
  };
}

function PhaseCountdown({
  deadlineEpochMs,
  clockOffsetMs = 0,
}: {
  deadlineEpochMs: number;
  clockOffsetMs?: number;
}) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const intervalId = setInterval(() => {
      setNowMs(Date.now());
    }, 250);

    return () => {
      clearInterval(intervalId);
    };
  }, [deadlineEpochMs]);

  const countdown = formatCountdown(deadlineEpochMs - (nowMs + clockOffsetMs));
  const isUrgent = countdown.remainingSeconds <= 15;

  return (
    <Badge
      variant="outline"
      data-testid="header-countdown-timer"
      data-urgent={isUrgent ? "true" : "false"}
      className={cn(
        "gap-1.5 px-3 py-1 font-mono text-xs tabular-nums",
        isUrgent
          ? "border-rose-500/60 bg-rose-500/15 text-rose-300 animate-pulse motion-reduce:animate-none"
          : "border-amber-500/40 bg-amber-500/10 text-amber-200"
      )}
    >
      <Clock className="h-3.5 w-3.5" />
      {countdown.text}
    </Badge>
  );
}

export function MatchHeader({
  roomId,
  mode,
  phase,
  viewerSeat = 0,
  spectatorCount = 0,
  realTurn,
  totalTurn,
  unlimitedTimers,
  phaseDeadlineEpochMs,
  evictionDeadlineEpochMs = null,
  evictionReason = null,
  clockOffsetMs = 0,
  connectionStatus,
  onSyncRoom,
  onReconnect,
  onCloseRoom,
  closingRoom = false,
  onResign,
  resigning = false,
  onLeaveSpectate,
  leavingSpectate = false,
  sfxMuted = false,
  onToggleSfx,
  sfxVolume = 0.7,
  onChangeSfxVolume,
  activeEmote = null,
  onSendEmote,
}: MatchHeaderProps) {
  const isSpectator = viewerSeat < 0;
  const [copied, setCopied] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [confirmingResignKey, setConfirmingResignKey] = useState<string | null>(null);
  const [confirmingCloseKey, setConfirmingCloseKey] = useState<string | null>(null);
  const resignContextKey = `${roomId}:${realTurn}:${phase}`;
  const confirmingResign = confirmingResignKey === resignContextKey;
  const confirmingClose = confirmingCloseKey === resignContextKey;
  const [emoteCooldownActive, setEmoteCooldownActive] = useState(false);
  const copyResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const emoteCooldownTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );

  const hasTimedCountdown =
    !unlimitedTimers &&
    phaseDeadlineEpochMs !== null &&
    phase !== "GAME_OVER";
  const nowMs = useTickNow(evictionDeadlineEpochMs != null, clockOffsetMs);
  const evictionRemainingMs =
    evictionDeadlineEpochMs != null ? evictionDeadlineEpochMs - nowMs : null;
  const showClosingBadge =
    evictionRemainingMs !== null &&
    (evictionReason === "ABANDONED" ||
      evictionReason === "GAME_OVER" ||
      evictionRemainingMs < 120_000);

  useEffect(() => {
    return () => {
      if (copyResetTimerRef.current !== null) {
        clearTimeout(copyResetTimerRef.current);
      }
      if (emoteCooldownTimerRef.current !== null) {
        clearTimeout(emoteCooldownTimerRef.current);
      }
    };
  }, []);

  function handleEmoteClick(emote: EmoteType) {
    if (!onSendEmote || emoteCooldownActive) {
      return;
    }
    onSendEmote(emote);
    setEmoteCooldownActive(true);
    if (emoteCooldownTimerRef.current !== null) {
      clearTimeout(emoteCooldownTimerRef.current);
    }
    emoteCooldownTimerRef.current = setTimeout(() => {
      setEmoteCooldownActive(false);
    }, 1500);
  }

  async function handleCopyInvite() {
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const inviteUrl = `${origin}/play/${roomId}`;

    try {
      if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
        setCopied(false);
        return;
      }
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      if (copyResetTimerRef.current !== null) {
        clearTimeout(copyResetTimerRef.current);
      }
      copyResetTimerRef.current = setTimeout(() => {
        setCopied(false);
      }, 2000);
    } catch {
      setCopied(false);
    }
  }

  const connMeta = connectionBadgeMeta(connectionStatus);
  const activeEmoteMeta = activeEmote
    ? EMOTE_PRESETS.find((p) => p.emote === activeEmote.emote)
    : undefined;
  const showEmoteStrip =
    mode === "TWO_PLAYER_ONLINE" && !isSpectator && Boolean(onSendEmote);

  return (
    <header
      className="sticky top-0 z-30 flex flex-col gap-3 rounded-xl border border-border bg-card/95 p-3 shadow-sm sm:p-4"
      data-testid="match-header"
    >
      <h1 className="sr-only">Match {roomId}</h1>
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex flex-wrap items-center gap-2">
        <Link
          href="/"
          aria-label="Back to Lobby"
          className={cn(
            buttonVariants({ variant: "ghost", size: "sm" }),
            "gap-1.5 px-2.5"
          )}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/icon.svg"
            alt=""
            aria-hidden="true"
            width={24}
            height={24}
            className="h-6 w-6 shrink-0 rounded-md"
          />
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Lobby
        </Link>

        <div className="h-5 w-px bg-border" aria-hidden="true" />

        <Badge
          variant="outline"
          className="font-mono text-sm tracking-widest"
          data-testid="header-room-code"
        >
          {roomId}
        </Badge>

        <Button
          type="button"
          variant="outline"
          size="icon"
          className="h-8 w-8"
          onClick={() => void handleCopyInvite()}
          aria-label="Copy Invite Link"
          title={copied ? "Invite link copied!" : "Copy invite link"}
        >
          {copied ? (
            <Check className="h-3.5 w-3.5 text-emerald-400" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
        </Button>

        <Badge variant="secondary">
          {mode === "ONE_PLAYER_BOT" ? "1P vs Bot" : "2P Online"}
        </Badge>

        <Badge variant={phaseBadgeVariant(phase)} data-testid="header-phase-badge">
          {PHASE_LABELS[phase]}
        </Badge>

        {isSpectator && (
          <Badge
            variant="outline"
            data-testid="spectator-mode-badge"
            className="gap-1 border-sky-500/50 bg-sky-500/15 text-sky-300"
          >
            <Eye className="h-3 w-3" />
            Spectator Mode
          </Badge>
        )}

        {spectatorCount > 0 && (
          <Badge
            variant="outline"
            className="gap-1 border-border/80 bg-background/70 text-[11px] text-muted-foreground"
          >
            <Eye className="h-3 w-3" />
            {spectatorCount} watching
          </Badge>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <div
          className="flex items-center gap-3 rounded-lg border border-border/80 bg-background/70 px-3 py-1.5 text-xs tabular-nums"
          data-testid="header-turn-counters"
        >
          <span>
            <span className="text-muted-foreground">Real Turn </span>
            <span className="font-mono font-semibold text-foreground">
              {realTurn}
            </span>
          </span>
          <span className="text-border" aria-hidden="true">•</span>
          <span>
            <span className="text-muted-foreground">Total Turn </span>
            <span className="font-mono font-semibold text-foreground">
              {totalTurn}
            </span>
          </span>
        </div>

        {hasTimedCountdown && phaseDeadlineEpochMs !== null ? (
          <PhaseCountdown
            key={phaseDeadlineEpochMs}
            deadlineEpochMs={phaseDeadlineEpochMs}
            clockOffsetMs={clockOffsetMs}
          />
        ) : unlimitedTimers ? (
          <Badge
            variant="outline"
            data-testid="header-timer-unlimited"
            className="gap-1.5 border-border/80 bg-background/70 px-3 py-1 text-xs text-muted-foreground"
          >
            <Clock className="h-3.5 w-3.5" />
            Unlimited
          </Badge>
        ) : (
          <Badge
            variant="outline"
            data-testid="header-timer-status"
            className="gap-1.5 border-border/80 bg-background/70 px-3 py-1 text-xs text-muted-foreground"
          >
            <Clock className="h-3.5 w-3.5" />
            {phase === "GAME_OVER" ? "Match Ended" : "Timed · Standby"}
          </Badge>
        )}

        <Badge
          variant={connMeta.variant}
          className={cn("gap-1.5", connMeta.className)}
          data-testid="header-connection-status"
        >
          {connectionStatus === "connected" ? (
            <Wifi className="h-3 w-3" />
          ) : (
            <WifiOff className="h-3 w-3" />
          )}
          {connMeta.label}
        </Badge>

        {showClosingBadge && evictionRemainingMs !== null && (
          <Badge
            variant="outline"
            className="gap-1 border-amber-500/50 bg-amber-500/15 font-mono text-xs tabular-nums text-amber-200"
          >
            <Clock className="h-3 w-3" aria-hidden="true" />
            Closes in {formatRemainingMs(evictionRemainingMs)}
          </Badge>
        )}

        {(connectionStatus === "error" || connectionStatus === "disconnected") && onReconnect && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 gap-1.5 text-xs"
            onClick={onReconnect}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Reconnect
          </Button>
        )}

        <Button
          type="button"
          variant="outline"
          size="icon"
          className="h-8 w-8 lg:hidden"
          aria-expanded={mobileMenuOpen}
          aria-label="Match actions menu"
          title="More match actions"
          data-testid="mobile-header-menu-toggle"
          onClick={() => setMobileMenuOpen((prev) => !prev)}
        >
          {mobileMenuOpen ? (
            <X className="h-4 w-4" aria-hidden="true" />
          ) : (
            <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
          )}
        </Button>

        <div className="hidden flex-wrap items-center gap-2 lg:flex">
        {onToggleSfx && (
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-8 w-8"
              onClick={onToggleSfx}
              aria-label="Toggle sound effects"
              aria-pressed={sfxMuted}
              title={sfxMuted ? "Sound effects muted" : "Sound effects enabled"}
            >
              {sfxMuted ? (
                <VolumeX className="h-3.5 w-3.5 text-muted-foreground" />
              ) : (
                <Volume2 className="h-3.5 w-3.5 text-primary" />
              )}
            </Button>
            {onChangeSfxVolume && (
              <RangeSlider
                min={0}
                max={100}
                step={5}
                value={Math.round(sfxVolume * 100)}
                aria-label="Sound effects volume"
                title={`Sound effects volume: ${Math.round(sfxVolume * 100)}%`}
                onChange={(e) => onChangeSfxVolume(Number(e.target.value) / 100)}
                className="hidden w-14 sm:block"
              />
            )}
          </div>
        )}

        <Button
          type="button"
          variant="outline"
          size="icon"
          className="h-8 w-8"
          onClick={onSyncRoom}
          aria-label="Re-sync room state"
          title="Re-sync room state"
        >
          <RefreshCw className="h-3.5 w-3.5" />
        </Button>

        {isSpectator && onLeaveSpectate && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onLeaveSpectate}
            disabled={leavingSpectate}
            aria-label="Leave Spectate"
            className="gap-1.5"
          >
            {leavingSpectate ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <LogOut className="h-3.5 w-3.5" />
            )}
            Leave Spectate
          </Button>
        )}

        {!isSpectator &&
          onResign &&
          (phase === "INIT_PLANNING" ||
            phase === "EXECUTING" ||
            phase === "REVISION") &&
          (confirmingResign ? (
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="destructive"
                size="sm"
                className="h-8 gap-1 px-2.5 text-xs"
                onClick={() => {
                  setConfirmingResignKey(null);
                  onResign();
                }}
                disabled={resigning}
              >
                {resigning && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Confirm Resign
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 px-2 text-xs"
                onClick={() => setConfirmingResignKey(null)}
                disabled={resigning}
              >
                Cancel
              </Button>
            </div>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 border-rose-500/40 px-2.5 text-xs text-rose-300 hover:bg-rose-500/15"
              onClick={() => {
                setConfirmingCloseKey(null);
                setConfirmingResignKey(resignContextKey);
              }}
              disabled={resigning}
            >
              Resign
            </Button>
          ))}

        {!isSpectator &&
          onCloseRoom &&
          (confirmingClose ? (
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="destructive"
                size="sm"
                className="h-8 gap-1 px-2.5 text-xs"
                onClick={() => {
                  setConfirmingCloseKey(null);
                  onCloseRoom();
                }}
                disabled={closingRoom}
              >
                {closingRoom && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Confirm Close
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 px-2 text-xs"
                onClick={() => setConfirmingCloseKey(null)}
                disabled={closingRoom}
              >
                Cancel
              </Button>
            </div>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-8 w-8"
              onClick={() => {
                setConfirmingResignKey(null);
                setConfirmingCloseKey(resignContextKey);
              }}
              disabled={closingRoom}
              aria-label="Close room"
              title="Close room immediately"
            >
              {closingRoom ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" />
              )}
            </Button>
          ))}
        </div>
      </div>
      </div>

      {mobileMenuOpen && (
        <div
          data-testid="mobile-header-menu-popover"
          className="flex flex-col gap-2.5 rounded-lg border border-border bg-background/95 p-3 lg:hidden"
        >
          <div className="flex flex-wrap items-center gap-2">
            {onToggleSfx && (
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5 text-xs"
                  onClick={onToggleSfx}
                  aria-pressed={sfxMuted}
                >
                  {sfxMuted ? (
                    <VolumeX className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  )}
                  {sfxMuted ? "Unmute SFX" : "Mute SFX"}
                </Button>
                {onChangeSfxVolume && (
                  <RangeSlider
                    min={0}
                    max={100}
                    step={5}
                    value={Math.round(sfxVolume * 100)}
                    aria-label="Mobile sound effects volume"
                    onChange={(e) => onChangeSfxVolume(Number(e.target.value) / 100)}
                    className="w-20"
                  />
                )}
              </div>
            )}

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 text-xs"
              onClick={() => {
                onSyncRoom();
                setMobileMenuOpen(false);
              }}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Re-sync
            </Button>

            {isSpectator && onLeaveSpectate && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 text-xs"
                onClick={onLeaveSpectate}
                disabled={leavingSpectate}
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                Leave Spectate
              </Button>
            )}

            {!isSpectator &&
              onResign &&
              (phase === "INIT_PLANNING" ||
                phase === "EXECUTING" ||
                phase === "REVISION") &&
              (confirmingResign ? (
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    className="h-8 gap-1 px-2.5 text-xs"
                    onClick={() => {
                      setConfirmingResignKey(null);
                      setMobileMenuOpen(false);
                      onResign();
                    }}
                    disabled={resigning}
                  >
                    Confirm Resign
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 px-2 text-xs"
                    onClick={() => setConfirmingResignKey(null)}
                    disabled={resigning}
                  >
                    Cancel
                  </Button>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 border-rose-500/40 px-2.5 text-xs text-rose-300 hover:bg-rose-500/15"
                  onClick={() => {
                    setConfirmingCloseKey(null);
                    setConfirmingResignKey(resignContextKey);
                  }}
                  disabled={resigning}
                >
                  Resign
                </Button>
              ))}

            {!isSpectator &&
              onCloseRoom &&
              (confirmingClose ? (
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    className="h-8 gap-1 px-2.5 text-xs"
                    onClick={() => {
                      setConfirmingCloseKey(null);
                      setMobileMenuOpen(false);
                      onCloseRoom();
                    }}
                    disabled={closingRoom}
                  >
                    Confirm Close
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 px-2 text-xs"
                    onClick={() => setConfirmingCloseKey(null)}
                    disabled={closingRoom}
                  >
                    Cancel
                  </Button>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5 text-xs"
                  onClick={() => {
                    setConfirmingResignKey(null);
                    setConfirmingCloseKey(resignContextKey);
                  }}
                  disabled={closingRoom}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Close Room
                </Button>
              ))}
          </div>

          {showEmoteStrip && (
            <div className="flex flex-wrap items-center gap-1.5 border-t border-border/70 pt-2">
              <span className="mr-1 text-xs font-medium text-muted-foreground">
                Emotes:
              </span>
              {EMOTE_PRESETS.map((preset) => (
                <Button
                  key={preset.emote}
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 px-2.5 text-xs"
                  disabled={emoteCooldownActive}
                  onClick={() => {
                    handleEmoteClick(preset.emote);
                    setMobileMenuOpen(false);
                  }}
                >
                  {preset.label}
                </Button>
              ))}
            </div>
          )}
        </div>
      )}

      {(showEmoteStrip || activeEmote) && (
        <div
          className={cn(
            "flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2.5",
            activeEmote ? "flex" : "hidden lg:flex"
          )}
        >
          {showEmoteStrip ? (
            <div
              className="hidden flex-wrap items-center gap-1.5 lg:flex"
              role="group"
              aria-label="Quick emotes"
            >
              <span className="mr-1 text-xs font-medium text-muted-foreground">
                Quick Emotes:
              </span>
              {EMOTE_PRESETS.map((preset) => (
                <Button
                  key={preset.emote}
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 px-2.5 text-xs"
                  disabled={emoteCooldownActive}
                  aria-label={`Emote ${preset.emote}`}
                  onClick={() => handleEmoteClick(preset.emote)}
                >
                  {preset.label}
                </Button>
              ))}
            </div>
          ) : (
            <div />
          )}

          {activeEmote && (
            <Badge
              variant="secondary"
              role="status"
              aria-live="polite"
              data-testid="emote-toast"
              className="border border-primary/40 bg-primary/15 px-3 py-1 text-xs font-medium text-primary"
            >
              {activeEmote.senderName}:{" "}
              {activeEmoteMeta?.toastText ?? activeEmote.emote}
            </Badge>
          )}
        </div>
      )}
    </header>
  );
}
