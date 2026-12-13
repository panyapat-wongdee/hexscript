"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  Clock,
  Copy,
  Eye,
  Flag,
  Infinity as InfinityIcon,
  Loader2,
  LogOut,
  PanelRightClose,
  PanelRightOpen,
  RefreshCw,
  Smile,
  Trash2,
  Wifi,
  WifiOff,
} from "lucide-react";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { VolumePopover } from "@/components/game/VolumePopover";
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
  maxTurns?: number;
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
  ideHidden?: boolean;
  onToggleIdeHidden?: () => void;
}

const PHASE_LABELS: Record<TurnPhase, string> = {
  LOBBY: "Waiting",
  INIT_PLANNING: "Initial Plan",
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
  maxTurns,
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
  ideHidden = false,
  onToggleIdeHidden,
}: MatchHeaderProps) {
  const isSpectator = viewerSeat < 0;
  const [copied, setCopied] = useState(false);
  const [emoteOpen, setEmoteOpen] = useState(false);
  const [confirmingResignKey, setConfirmingResignKey] = useState<string | null>(null);
  const [confirmingCloseKey, setConfirmingCloseKey] = useState<string | null>(null);
  const resignContextKey = roomId;
  const confirmingResign = confirmingResignKey === resignContextKey;
  const confirmingClose = confirmingCloseKey === resignContextKey;
  const [emoteCooldownActive, setEmoteCooldownActive] = useState(false);
  const copyResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const emoteCooldownTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const emoteMenuRef = useRef<HTMLDivElement | null>(null);
  const resignMenuRef = useRef<HTMLDivElement | null>(null);
  const closeMenuRef = useRef<HTMLDivElement | null>(null);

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

  useEffect(() => {
    if (!emoteOpen && !confirmingResign && !confirmingClose) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setEmoteOpen(false);
        setConfirmingResignKey(null);
        setConfirmingCloseKey(null);
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) {
        return;
      }
      if (emoteOpen && emoteMenuRef.current && !emoteMenuRef.current.contains(event.target)) {
        setEmoteOpen(false);
      }
      if (
        confirmingResign &&
        resignMenuRef.current &&
        !resignMenuRef.current.contains(event.target)
      ) {
        setConfirmingResignKey(null);
      }
      if (
        confirmingClose &&
        closeMenuRef.current &&
        !closeMenuRef.current.contains(event.target)
      ) {
        setConfirmingCloseKey(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [emoteOpen, confirmingResign, confirmingClose]);

  return (
    <header
      className="sticky top-0 z-30 flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border bg-[var(--surface-panel)] px-3"
      data-testid="match-header"
    >
      <h1 className="sr-only">Match {roomId}</h1>

      <div className="flex min-w-0 items-center gap-2">
        <Link
          href="/"
          aria-label="Back to Lobby"
          title="Back to Lobby"
          className={cn(
            buttonVariants({ variant: "ghost", size: "icon-sm" }),
            "gap-1 px-0"
          )}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/icon.svg"
            alt=""
            aria-hidden="true"
            width={18}
            height={18}
            className="h-4.5 w-4.5 shrink-0 rounded-xs"
          />
          <ArrowLeft className="sr-only" aria-hidden="true" />
        </Link>

        <span className="h-4 w-px bg-border" aria-hidden="true" />

        <div className="inline-flex items-center gap-1">
          <Badge
            variant="outline"
            className="h-6 rounded px-2 font-mono text-xs tracking-wider"
            data-testid="header-room-code"
          >
            {roomId}
          </Badge>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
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
        </div>

        <Badge
          variant="secondary"
          className="h-5 shrink-0 whitespace-nowrap px-2 text-[11px] font-medium"
        >
          {mode === "ONE_PLAYER_BOT" ? "1P vs Bot" : "2P Online"}
        </Badge>

        <Badge
          variant={phaseBadgeVariant(phase)}
          data-testid="header-phase-badge"
          title={`Phase: ${phase}`}
          className="h-5 shrink-0 whitespace-nowrap px-2 text-[11px]"
        >
          {PHASE_LABELS[phase]}
        </Badge>

        {isSpectator && (
          <Badge
            variant="outline"
            data-testid="spectator-mode-badge"
            className="h-5 gap-1 border-sky-500/50 bg-sky-500/15 px-1.5 text-[10px] text-sky-300"
          >
            <Eye className="h-3 w-3" aria-hidden="true" />
            Spectator Mode
          </Badge>
        )}

        {spectatorCount > 0 && (
          <span
            className="inline-flex items-center gap-1 font-mono text-[11px] tabular-nums text-muted-foreground"
            title={`${spectatorCount} watching`}
          >
            <Eye className="h-3 w-3" aria-hidden="true" />
            {spectatorCount}
          </span>
        )}
      </div>

      <div className="flex items-center gap-1.5">
        <div
          className="inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded border border-border/80 bg-[var(--surface-elevated)] px-2 font-mono text-xs tabular-nums"
          data-testid="header-turn-counters"
          title={
            maxTurns !== undefined
              ? maxTurns > 0
                ? `Round ${realTurn} of ${maxTurns} · Action turn ${totalTurn}`
                : `Round ${realTurn} (Unlimited) · Action turn ${totalTurn}`
              : `Round ${realTurn} · Action turn ${totalTurn}`
          }
        >
          <span className="font-semibold text-foreground">Turn {realTurn}</span>
          {maxTurns === undefined ? (
            <span className="text-muted-foreground">/{totalTurn}</span>
          ) : maxTurns > 0 ? (
            <span className="text-muted-foreground">/{maxTurns}</span>
          ) : null}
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
            aria-label="Unlimited timers"
            title="Unlimited timers"
            className="h-6 gap-1 border-border/80 bg-[var(--surface-elevated)] px-2 font-mono text-[11px] text-muted-foreground"
          >
            <InfinityIcon className="h-3.5 w-3.5" aria-hidden="true" />
          </Badge>
        ) : (
          <Badge
            variant="outline"
            data-testid="header-timer-status"
            aria-label={phase === "GAME_OVER" ? "Match Ended" : "Timed Standby"}
            title={phase === "GAME_OVER" ? "Match Ended" : "Timed · Standby"}
            className="h-6 gap-1 border-border/80 bg-[var(--surface-elevated)] px-2 text-[11px] text-muted-foreground"
          >
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          </Badge>
        )}

        <Badge
          variant={connMeta.variant}
          className={cn("h-6 gap-1 px-2 text-[11px]", connMeta.className)}
          data-testid="header-connection-status"
          aria-label={connMeta.label}
          title={connMeta.label}
        >
          {connectionStatus === "connected" ? (
            <Wifi className="h-3 w-3" aria-hidden="true" />
          ) : (
            <WifiOff className="h-3 w-3" aria-hidden="true" />
          )}
          <span className="hidden lg:inline">{connMeta.label}</span>
        </Badge>

        {showClosingBadge && evictionRemainingMs !== null && (
          <Badge
            variant="outline"
            className="h-6 gap-1 border-amber-500/50 bg-amber-500/15 px-2 font-mono text-[11px] tabular-nums text-amber-200"
          >
            <Clock className="h-3 w-3" aria-hidden="true" />
            Closes in {formatRemainingMs(evictionRemainingMs)}
          </Badge>
        )}

        {(connectionStatus === "error" || connectionStatus === "disconnected") &&
          onReconnect && (
            <Button
              type="button"
              variant="outline"
              size="toolbar"
              className="gap-1 px-2"
              onClick={onReconnect}
              aria-label="Reconnect"
              title="Reconnect"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              Reconnect
            </Button>
          )}

        {activeEmote && (
          <Badge
            variant="secondary"
            role="status"
            aria-live="polite"
            data-testid="emote-toast"
            className="h-6 border border-primary/40 bg-primary/15 px-2 text-[11px] font-medium text-primary"
          >
            {activeEmote.senderName}:{" "}
            {activeEmoteMeta?.toastText ?? activeEmote.emote}
          </Badge>
        )}

        <span className="mx-0.5 h-4 w-px bg-border" aria-hidden="true" />

        {showEmoteStrip && (
          <div ref={emoteMenuRef} className="relative">
            <Button
              type="button"
              variant={emoteOpen ? "default" : "ghost"}
              size="icon-sm"
              aria-label="Quick emotes"
              aria-expanded={emoteOpen}
              title="Quick emotes"
              onClick={() => setEmoteOpen((prev) => !prev)}
            >
              <Smile className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
            {emoteOpen && (
              <div
                role="group"
                aria-label="Quick emotes"
                className="absolute right-0 top-full z-40 mt-1.5 flex w-44 flex-wrap gap-1 rounded-md border border-border bg-[var(--surface-panel)] p-2 shadow-xl"
              >
                {EMOTE_PRESETS.map((preset) => (
                  <Button
                    key={preset.emote}
                    type="button"
                    variant="outline"
                    size="toolbar"
                    className="flex-1 px-2 text-[11px]"
                    disabled={emoteCooldownActive}
                    aria-label={`Emote ${preset.emote}`}
                    onClick={() => {
                      handleEmoteClick(preset.emote);
                      setEmoteOpen(false);
                    }}
                  >
                    {preset.label}
                  </Button>
                ))}
              </div>
            )}
          </div>
        )}

        {onToggleSfx && (
          <VolumePopover
            muted={sfxMuted}
            volume={sfxVolume}
            onToggleMute={onToggleSfx}
            onChangeVolume={onChangeSfxVolume}
          />
        )}

        {onToggleIdeHidden && (
          <Button
            type="button"
            variant={ideHidden ? "secondary" : "ghost"}
            size={ideHidden ? "toolbar" : "icon-sm"}
            className={ideHidden ? "gap-1 px-2" : undefined}
            aria-label={ideHidden ? "Show IDE" : "Hide IDE"}
            aria-pressed={ideHidden}
            title={ideHidden ? "Show IDE panel" : "Hide IDE panel (Full Grid)"}
            onClick={onToggleIdeHidden}
          >
            {ideHidden ? (
              <>
                <PanelRightOpen className="h-3.5 w-3.5" aria-hidden="true" />
                Show IDE
              </>
            ) : (
              <PanelRightClose className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </Button>
        )}

        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={onSyncRoom}
          aria-label="Re-sync room state"
          title="Re-sync room state"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>

        {isSpectator && onLeaveSpectate && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onLeaveSpectate}
            disabled={leavingSpectate}
            aria-label="Leave Spectate"
            title="Leave Spectate"
          >
            {leavingSpectate ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </Button>
        )}

        {!isSpectator &&
          ((onResign &&
            (phase === "INIT_PLANNING" ||
              phase === "EXECUTING" ||
              phase === "REVISION")) ||
            onCloseRoom) && (
            <span className="mx-0.5 h-4 w-px bg-border" aria-hidden="true" />
          )}

        {!isSpectator &&
          onResign &&
          (phase === "INIT_PLANNING" ||
            phase === "EXECUTING" ||
            phase === "REVISION") && (
            <div ref={resignMenuRef} className="relative">
              <Button
                type="button"
                variant={confirmingResign ? "secondary" : "ghost"}
                size="icon-sm"
                className={cn(
                  confirmingResign
                    ? "bg-amber-500/20 text-amber-200 ring-1 ring-amber-500/50"
                    : "text-amber-400/90 hover:bg-amber-500/15 hover:text-amber-300"
                )}
                aria-label="Resign"
                aria-expanded={confirmingResign}
                title="Resign match"
                onClick={() => {
                  setConfirmingCloseKey(null);
                  setConfirmingResignKey(
                    confirmingResign ? null : resignContextKey
                  );
                }}
                disabled={resigning}
              >
                <Flag className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
              {confirmingResign && (
                <div
                  role="group"
                  aria-label="Confirm resign"
                  className="absolute right-0 top-full z-40 mt-1.5 flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-[var(--surface-panel)] p-2 shadow-xl"
                >
                  <span className="whitespace-nowrap px-1 text-[11px] font-medium text-amber-200">
                    Resign this match?
                  </span>
                  <Button
                    type="button"
                    variant="secondary"
                    size="toolbar"
                    aria-label="Confirm resign"
                    className="gap-1 bg-amber-500/20 px-2.5 text-amber-100 hover:bg-amber-500/30"
                    onClick={() => {
                      setConfirmingResignKey(null);
                      onResign();
                    }}
                    disabled={resigning}
                  >
                    {resigning && <Loader2 className="h-3 w-3 animate-spin" />}
                    Confirm
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="toolbar"
                    className="border-border bg-[var(--surface-elevated)] px-2.5 text-foreground hover:bg-secondary"
                    onClick={() => setConfirmingResignKey(null)}
                    disabled={resigning}
                  >
                    Cancel
                  </Button>
                </div>
              )}
            </div>
          )}

        {!isSpectator && onCloseRoom && (
          <div ref={closeMenuRef} className="relative">
            <Button
              type="button"
              variant={confirmingClose ? "destructive" : "ghost"}
              size="icon-sm"
              className={cn(
                !confirmingClose &&
                  "text-rose-400/85 hover:bg-rose-500/15 hover:text-rose-300"
              )}
              onClick={() => {
                setConfirmingResignKey(null);
                setConfirmingCloseKey(
                  confirmingClose ? null : resignContextKey
                );
              }}
              disabled={closingRoom}
              aria-label="Close room"
              aria-expanded={confirmingClose}
              title="Close room immediately"
            >
              {closingRoom ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </Button>
            {confirmingClose && (
              <div
                role="group"
                aria-label="Confirm close room"
                className="absolute right-0 top-full z-40 mt-1.5 flex items-center gap-1.5 rounded-md border border-rose-500/40 bg-[var(--surface-panel)] p-2 shadow-xl"
              >
                <span className="whitespace-nowrap px-1 text-[11px] font-medium text-rose-200">
                  Close room for everyone?
                </span>
                <Button
                  type="button"
                  variant="destructive"
                  size="toolbar"
                  aria-label="Confirm close room"
                  className="gap-1 px-2.5"
                  onClick={() => {
                    setConfirmingCloseKey(null);
                    onCloseRoom();
                  }}
                  disabled={closingRoom}
                >
                  {closingRoom && <Loader2 className="h-3 w-3 animate-spin" />}
                  Confirm
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="toolbar"
                  className="border-border bg-[var(--surface-elevated)] px-2.5 text-foreground hover:bg-secondary"
                  onClick={() => setConfirmingCloseKey(null)}
                  disabled={closingRoom}
                >
                  Cancel
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
