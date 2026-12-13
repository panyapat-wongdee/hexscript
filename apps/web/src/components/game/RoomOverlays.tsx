"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Bot,
  Check,
  Code2,
  Copy,
  Crown,
  Eye,
  Film,
  Loader2,
  LogIn,
  RotateCcw,
  ShieldAlert,
  Trash2,
  Trophy,
  Users,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  fetchRooms,
  joinRoom,
  normalizeRoomId,
  spectateRoom,
} from "@/lib/api";
import { sanitizeUserErrorMessage } from "@/lib/errorMessages";
import {
  MAX_PLAYER_NAME_LENGTH,
  loadPlayerName,
  saveSeatSession,
  type SeatSession,
} from "@/lib/storage";
import { formatRemainingMs, useTickNow } from "@/lib/countdown";
import { cn } from "@/lib/utils";
import { executeWithServerWakeup } from "@/lib/wakeup";
import { ServerWakeupOverlay } from "@/components/lobby/ServerWakeupOverlay";
import type {
  BotDifficulty,
  MatchStatsSummary,
  PlayerSummaryView,
} from "@/types/hexscript";

export interface JoinRoomGateProps {
  roomId: string;
  onJoined: (session: SeatSession) => void;
}

export function JoinRoomGate({ roomId, onJoined }: JoinRoomGateProps) {
  const normalizedRoomId = normalizeRoomId(roomId);
  const [playerName, setPlayerName] = useState(
    () => loadPlayerName() || "Commander 2"
  );
  const [submitting, setSubmitting] = useState(false);
  const [spectating, setSpectating] = useState(false);
  const [spectatePreferred] = useState(() =>
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("spectate") === "1"
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [wakeupOpen, setWakeupOpen] = useState(false);
  const [wakeupElapsedMs, setWakeupElapsedMs] = useState(0);
  const [roomMeta, setRoomMeta] = useState<{
    found: boolean;
    joinDisabledReason: string | null;
    spectateDisabledReason: string | null;
  } | null>(null);
  const wakeupAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchRooms(controller.signal)
      .then((browser) => {
        if (controller.signal.aborted) {
          return;
        }
        const match = browser.rooms.find(
          (r) => r.roomId.toUpperCase() === normalizedRoomId
        );
        if (!match) {
          setRoomMeta({
            found: false,
            joinDisabledReason: null,
            spectateDisabledReason: null,
          });
          return;
        }
        const joinDisabledReason =
          match.phase === "GAME_OVER"
            ? "Match already ended"
            : match.joinedPlayers >= match.maxPlayers
              ? "Room is full"
              : null;
        const spectateDisabledReason = !match.allowSpectators
          ? "Spectators disabled for this room"
          : (match.spectatorCount ?? 0) >= 3
            ? "Spectator slots full (3/3)"
            : null;
        setRoomMeta({
          found: true,
          joinDisabledReason,
          spectateDisabledReason,
        });
      })
      .catch(() => {
        // Non-blocking pre-check: fall back to server validation on submit.
      });
    return () => {
      controller.abort();
      wakeupAbortRef.current?.abort();
    };
  }, [normalizedRoomId]);

  async function handleSpectate() {
    setErrorMessage(null);
    const trimmedName = playerName.trim() || "Spectator";
    setSpectating(true);
    wakeupAbortRef.current?.abort();
    const controller = new AbortController();
    wakeupAbortRef.current = controller;

    try {
      const spectated = await executeWithServerWakeup(
        (signal) =>
          spectateRoom(
            normalizedRoomId,
            {
              viewerName: trimmedName,
            },
            signal
          ),
        {
          signal: controller.signal,
          onWakeStart: () => setWakeupOpen(true),
          onWakeProgress: (elapsedMs) => setWakeupElapsedMs(elapsedMs),
          onWakeFinish: () => {
            setWakeupOpen(false);
            setWakeupElapsedMs(0);
          },
        }
      );

      const saved = saveSeatSession({
        roomId: spectated.roomId,
        seatToken: spectated.spectatorToken,
        seatIndex: spectated.seatIndex,
        mode: spectated.mode,
        playerName: trimmedName,
      });

      const session: SeatSession = saved ?? {
        roomId: spectated.roomId,
        seatToken: spectated.spectatorToken,
        seatIndex: spectated.seatIndex,
        mode: spectated.mode,
        playerName: trimmedName,
        savedAt: Date.now(),
      };

      onJoined(session);
    } catch (err) {
      setErrorMessage(
        sanitizeUserErrorMessage(err, "Unable to spectate this room.")
      );
      setSpectating(false);
    } finally {
      if (wakeupAbortRef.current === controller) {
        wakeupAbortRef.current = null;
      }
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    const trimmedName = playerName.trim() || "Player 2";
    setSubmitting(true);
    wakeupAbortRef.current?.abort();
    const controller = new AbortController();
    wakeupAbortRef.current = controller;

    try {
      const joined = await executeWithServerWakeup(
        (signal) =>
          joinRoom(
            normalizedRoomId,
            {
              playerName: trimmedName,
            },
            signal
          ),
        {
          signal: controller.signal,
          onWakeStart: () => setWakeupOpen(true),
          onWakeProgress: (elapsedMs) => setWakeupElapsedMs(elapsedMs),
          onWakeFinish: () => {
            setWakeupOpen(false);
            setWakeupElapsedMs(0);
          },
        }
      );

      const saved = saveSeatSession({
        roomId: joined.roomId,
        seatToken: joined.seatToken,
        seatIndex: joined.seatIndex,
        mode: joined.mode,
        playerName: trimmedName,
      });

      const session: SeatSession = saved ?? {
        roomId: joined.roomId,
        seatToken: joined.seatToken,
        seatIndex: joined.seatIndex,
        mode: joined.mode,
        playerName: trimmedName,
        savedAt: Date.now(),
      };

      onJoined(session);
    } catch (err) {
      setErrorMessage(
        sanitizeUserErrorMessage(err, "Unable to join this room.")
      );
      setSubmitting(false);
    } finally {
      if (wakeupAbortRef.current === controller) {
        wakeupAbortRef.current = null;
      }
    }
  }

  return (
    <div
      className="mx-auto flex min-h-[70vh] max-w-lg items-center justify-center px-4 py-10"
      data-testid="join-room-gate"
    >
      <ServerWakeupOverlay
        open={wakeupOpen}
        elapsedMs={wakeupElapsedMs}
        onCancel={() => wakeupAbortRef.current?.abort()}
      />
      <Card className="w-full border-border bg-[var(--surface-panel)] shadow-none">
        <CardHeader className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Badge variant="outline" className="font-mono text-sm tracking-widest">
              {normalizedRoomId}
            </Badge>
            <Link
              href="/"
              className={cn(
                buttonVariants({ variant: "ghost", size: "sm" }),
                "gap-1.5"
              )}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Lobby
            </Link>
          </div>
          <h1 className="text-lg font-semibold leading-none tracking-tight">
            Join Match {normalizedRoomId}
          </h1>
          <CardDescription>
            Enter your callsign to claim Seat 2 and enter the match.
          </CardDescription>
        </CardHeader>

        <CardContent>
          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="inline-join-player-name">Player Name</Label>
              <Input
                id="inline-join-player-name"
                name="playerName"
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value)}
                placeholder="Player 2"
                maxLength={MAX_PLAYER_NAME_LENGTH}
                autoComplete="nickname"
              />
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md border border-destructive/50 bg-destructive/15 px-3 py-2 text-sm text-destructive-foreground"
              >
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                <span>{errorMessage}</span>
              </div>
            )}

            <Button
              type="submit"
              variant={spectatePreferred ? "outline" : "default"}
              className="w-full"
              size="lg"
              disabled={submitting || spectating || Boolean(roomMeta?.joinDisabledReason)}
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Joining Match...
                </>
              ) : roomMeta?.joinDisabledReason ? (
                roomMeta.joinDisabledReason
              ) : (
                <>
                  <LogIn className="h-4 w-4" />
                  Join Match
                </>
              )}
            </Button>

            <Button
              type="button"
              variant={spectatePreferred ? "default" : "outline"}
              className="w-full"
              size="lg"
              disabled={submitting || spectating || Boolean(roomMeta?.spectateDisabledReason)}
              onClick={() => void handleSpectate()}
            >
              {spectating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Connecting Spectator...
                </>
              ) : roomMeta?.spectateDisabledReason ? (
                roomMeta.spectateDisabledReason
              ) : (
                <>
                  <Eye className="h-4 w-4" />
                  Watch as Spectator
                </>
              )}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

export interface WaitingOpponentBannerProps {
  roomId: string;
  canConvertToBot?: boolean;
  convertingToBot?: boolean;
  onConvertToBot?: (difficulty: BotDifficulty) => void;
}

export function WaitingOpponentBanner({
  roomId,
  canConvertToBot = false,
  convertingToBot = false,
  onConvertToBot,
}: WaitingOpponentBannerProps) {
  const [copied, setCopied] = useState(false);
  const [selectedBotDifficulty, setSelectedBotDifficulty] =
    useState<BotDifficulty>("NORMAL");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  const invitePath = `/play/${roomId}`;
  const inviteLink =
    typeof window !== "undefined"
      ? `${window.location.origin}${invitePath}`
      : invitePath;

  async function handleCopy() {
    try {
      if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
        setCopied(false);
        return;
      }
      await navigator.clipboard.writeText(inviteLink);
      setCopied(true);
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
      timerRef.current = setTimeout(() => {
        setCopied(false);
      }, 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div
      className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between"
      data-testid="waiting-opponent-banner"
    >
      <div className="flex min-w-0 items-start gap-3">
        <div className="mt-0.5 rounded-md border border-primary/40 bg-primary/15 p-1.5 text-primary">
          <Users className="h-4 w-4" />
        </div>
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-foreground">
              Waiting for Opponent to Join
            </span>
            <Badge
              variant="outline"
              className="border-primary/50 bg-[var(--surface-canvas)] font-mono text-xs tracking-widest"
            >
              {roomId}
            </Badge>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="break-all font-mono text-xs text-muted-foreground">
              {inviteLink}
            </span>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              className="h-6 w-6 shrink-0 text-muted-foreground hover:text-foreground"
              onClick={() => void handleCopy()}
              aria-label="Copy Invite Link"
              title={copied ? "Invite link copied!" : "Copy invite link"}
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </Button>
          </div>
        </div>
      </div>

      {canConvertToBot && onConvertToBot && (
        <div className="flex flex-wrap items-center gap-2 self-start md:self-center">
          <div className="flex items-center gap-1.5">
            <Select
              size="sm"
              aria-label="Bot difficulty for instant match"
              value={selectedBotDifficulty}
              disabled={convertingToBot}
              onChange={(e) =>
                setSelectedBotDifficulty(e.target.value as BotDifficulty)
              }
            >
              <option value="EASY">Easy</option>
              <option value="NORMAL">Normal</option>
              <option value="HARD">Hard</option>
              <option value="EXPERT">Expert</option>
            </Select>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="border border-primary/45 bg-primary/15 text-foreground shadow-sm hover:border-primary hover:bg-primary hover:text-primary-foreground"
              disabled={convertingToBot}
              onClick={() => onConvertToBot(selectedBotDifficulty)}
            >
              {convertingToBot ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Bot className="h-3.5 w-3.5" />
              )}
              Play vs Bot Instead
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export interface GameOverOverlayProps {
  roomId?: string;
  players: PlayerSummaryView[];
  winnerSeat: number | null;
  viewerSeat: number;
  dismissed: boolean;
  onDismiss: () => void;
  onRestore: () => void;
  onCloseRoom?: () => void;
  closingRoom?: boolean;
  postMatchStats?: MatchStatsSummary | null;
  revealedPlans?: Record<string, string> | null;
  onRematch?: () => void;
  rematching?: boolean;
  rematchReady?: boolean[];
  mode?: string;
  fogOfWar?: boolean;
  forfeitedByDisconnect?: boolean;
  winReason?: string | null;
  canContinueVsBot?: boolean;
  continuingVsBot?: boolean;
  onContinueVsBot?: (difficulty: BotDifficulty) => void;
  evictionDeadlineEpochMs?: number | null;
  clockOffsetMs?: number;
}

export function GameOverOverlay({
  roomId,
  players,
  winnerSeat,
  viewerSeat,
  dismissed,
  onDismiss,
  onRestore,
  onCloseRoom,
  closingRoom = false,
  postMatchStats = null,
  revealedPlans = null,
  onRematch,
  rematching = false,
  rematchReady,
  mode,
  forfeitedByDisconnect = false,
  winReason = null,
  canContinueVsBot = false,
  continuingVsBot = false,
  onContinueVsBot,
  evictionDeadlineEpochMs = null,
  clockOffsetMs = 0,
}: GameOverOverlayProps) {
  const [showScripts, setShowScripts] = useState(false);
  const [botDifficulty, setBotDifficulty] = useState<BotDifficulty>("NORMAL");
  const [copiedSeat, setCopiedSeat] = useState<number | null>(null);
  const copyResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nowMs = useTickNow(evictionDeadlineEpochMs != null, clockOffsetMs);
  const selfRematchReady =
    mode === "TWO_PLAYER_ONLINE" &&
    viewerSeat >= 0 &&
    Boolean(rematchReady?.[viewerSeat]);
  const opponentRematchReady =
    mode === "TWO_PLAYER_ONLINE" &&
    viewerSeat >= 0 &&
    Boolean(rematchReady?.[1 - viewerSeat]);
  const rematchLabel = selfRematchReady
    ? "Waiting for opponent..."
    : opponentRematchReady
      ? "Accept Rematch"
      : "Rematch (Keep Room)";

  useEffect(() => {
    return () => {
      if (copyResetTimerRef.current !== null) {
        clearTimeout(copyResetTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (dismissed) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onDismiss();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [dismissed, onDismiss]);
  const isSpectator = viewerSeat < 0;
  const orderedPlayers = [...players].sort((a, b) => a.seatIndex - b.seatIndex);
  const winnerPlayer =
    winnerSeat !== null
      ? orderedPlayers.find((p) => p.seatIndex === winnerSeat)
      : null;
  const winnerName =
    winnerPlayer?.displayName?.trim() ||
    (winnerSeat !== null ? `Seat ${winnerSeat + 1}` : null);

  let headline = "Match Ended";
  if (winnerSeat !== null) {
    if (isSpectator) {
      headline = forfeitedByDisconnect
        ? `${winnerName ?? "Winner"} Wins by Forfeit`
        : winnerName
          ? `${winnerName} Wins!`
          : "Match Ended";
    } else if (forfeitedByDisconnect && winnerSeat === viewerSeat) {
      headline = "Victory by Forfeit — Opponent Disconnected";
    } else if (winReason === "TERRITORY_CONTROL") {
      headline =
        winnerSeat === viewerSeat
          ? "Victory by Territory Control!"
          : "Defeat — Opponent Controlled Territory";
    } else {
      headline = winnerSeat === viewerSeat ? "Victory!" : "Defeat";
    }
  } else {
    headline = "Draw — Turn Limit Reached";
  }

  async function handleCopyScript(seatIndex: number, script: string) {
    try {
      if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
        setCopiedSeat(null);
        return;
      }
      await navigator.clipboard.writeText(script);
      setCopiedSeat(seatIndex);
      if (copyResetTimerRef.current !== null) {
        clearTimeout(copyResetTimerRef.current);
      }
      copyResetTimerRef.current = setTimeout(() => {
        setCopiedSeat((prev) => (prev === seatIndex ? null : prev));
      }, 1500);
    } catch {
      setCopiedSeat(null);
    }
  }

  const evictionRemainingMs =
    evictionDeadlineEpochMs != null ? evictionDeadlineEpochMs - nowMs : null;
  const isEvictionUrgent =
    evictionRemainingMs !== null && evictionRemainingMs < 20_000;

  const isDraw = winnerSeat === null;
  const isVictory = !isSpectator && winnerSeat === viewerSeat;
  const ResultIcon = isVictory || isSpectator || isDraw ? Trophy : ShieldAlert;
  const resultIconColor = isVictory
    ? "text-emerald-400"
    : isDraw || isSpectator
      ? "text-amber-400"
      : "text-rose-400";

  if (dismissed) {
    return (
      <div
        className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-b border-border bg-[var(--surface-panel)] px-3.5 py-2 text-xs"
        data-testid="game-over-collapsed"
      >
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <ResultIcon className={cn("h-4.5 w-4.5 shrink-0", resultIconColor)} aria-hidden="true" />
          <span className="truncate text-sm font-bold tracking-tight text-foreground">
            {headline}
          </span>
          {winnerName && (
            <Badge
              variant="secondary"
              className="h-6 gap-1.5 px-2.5 text-xs font-medium"
            >
              <Crown className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
              {winnerName}
            </Badge>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button type="button" size="toolbar" variant="outline" onClick={onRestore}>
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            Show Summary
          </Button>
          {roomId && !forfeitedByDisconnect && (
            <Link
              href={`/replay/${encodeURIComponent(roomId)}`}
              className={cn(buttonVariants({ variant: "outline", size: "toolbar" }))}
            >
              <Film className="h-3.5 w-3.5" aria-hidden="true" />
              Watch Replay
            </Link>
          )}
          {!isSpectator && !forfeitedByDisconnect && onRematch && (
            <Button
              type="button"
              size="toolbar"
              disabled={rematching || closingRoom || selfRematchReady}
              onClick={onRematch}
            >
              {rematching ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {rematchLabel}
            </Button>
          )}
          {!isSpectator && onCloseRoom && (
            <Button
              type="button"
              size="toolbar"
              variant="outline"
              className="border-rose-500/40 text-rose-300 hover:bg-rose-500/15 hover:text-rose-200"
              disabled={closingRoom || rematching}
              onClick={onCloseRoom}
            >
              {closingRoom ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              Close Room
            </Button>
          )}
          {isSpectator && (
            <Link
              href="/"
              className={cn(buttonVariants({ variant: "outline", size: "toolbar" }))}
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Lobby
            </Link>
          )}
        </div>
      </div>
    );
  }

  const statRows = postMatchStats?.players ?? [];
  const hasRevealedPlans =
    revealedPlans !== null && Object.keys(revealedPlans).length > 0;
  const winReasonText =
    winReason === "CITY_CENTER_DESTROYED"
      ? "City Center Destroyed"
      : winReason === "TERRITORY_CONTROL"
        ? "Territory Control"
        : winReason === "TURN_LIMIT"
          ? "Turn Limit"
          : winReason === "SURRENDER"
            ? "Opponent Resigned"
            : winReason === "DISCONNECT_FORFEIT"
              ? "Disconnect Forfeit"
              : null;

  return (
    <div
      data-testid="game-over-modal-backdrop"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onDismiss();
        }
      }}
    >
      <Card
        role="dialog"
        aria-modal="true"
        aria-labelledby="game-over-modal-title"
        className={cn(
          "flex w-full max-w-3xl max-h-[90dvh] flex-col overflow-hidden border bg-[var(--surface-panel)] shadow-2xl",
          isSpectator
            ? "border-sky-500/50"
            : winnerSeat === viewerSeat
              ? "border-emerald-500/60"
              : winnerSeat !== null
                ? "border-rose-500/60"
                : "border-border"
        )}
        data-testid="game-over-overlay"
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border px-5 py-4">
          <div className="flex min-w-0 items-start gap-3">
            <div
              className={cn(
                "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md border",
                isVictory
                  ? "border-emerald-500/40 bg-emerald-500/15"
                  : isDraw || isSpectator
                    ? "border-amber-500/40 bg-amber-500/15"
                    : "border-rose-500/40 bg-rose-500/15"
              )}
            >
              <ResultIcon className={cn("h-4.5 w-4.5", resultIconColor)} aria-hidden="true" />
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="game-over-modal-title" className="text-base font-bold text-foreground sm:text-lg">
                  {headline}
                </h2>
                {winnerName && (
                  <Badge variant="secondary" className="gap-1 font-medium">
                    <Crown className="h-3 w-3 text-amber-400" aria-hidden="true" />
                    Winner: {winnerName}
                  </Badge>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                {winReasonText && <span>{winReasonText}</span>}
                {winReasonText && <span aria-hidden="true">·</span>}
                <span
                  className={cn(
                    "font-mono tabular-nums",
                    isEvictionUrgent ? "text-amber-300" : "text-muted-foreground"
                  )}
                >
                  {evictionRemainingMs !== null
                    ? `Closes in ${formatRemainingMs(evictionRemainingMs)}`
                    : "Auto-closes in 1m"}
                </span>
              </div>
            </div>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="shrink-0 text-muted-foreground hover:text-foreground"
            onClick={onDismiss}
            aria-label="Close summary"
            title="Close summary"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <div
            className="grid gap-3 md:grid-cols-2"
            data-testid={statRows.length > 0 ? "post-match-stats" : undefined}
          >
            {orderedPlayers.map((player) => {
              const name =
                player.displayName?.trim() || `Seat ${player.seatIndex + 1}`;
              const isWinner = winnerSeat === player.seatIndex;
              const stat = statRows.find((s) => s.seatIndex === player.seatIndex);
              return (
                <div
                  key={player.seatIndex}
                  className={cn(
                    "rounded-lg border p-3.5 text-xs",
                    isWinner
                      ? "border-emerald-500/45 bg-emerald-500/5"
                      : "border-border bg-[var(--surface-canvas)]"
                  )}
                >
                  <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <Crown
                        className={cn(
                          "h-3.5 w-3.5 shrink-0",
                          isWinner ? "text-amber-400" : "text-muted-foreground"
                        )}
                        aria-hidden="true"
                      />
                      <span className="truncate font-semibold text-foreground">
                        {name}
                      </span>
                      {isWinner && (
                        <Badge
                          variant="outline"
                          className="h-4 border-emerald-500/50 bg-emerald-500/15 px-1.5 text-[10px] text-emerald-300"
                        >
                          Winner
                        </Badge>
                      )}
                    </div>
                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                      {player.ownedRegionCount !== null ? player.ownedRegionCount : "?"} regions
                    </span>
                  </div>

                  {stat && (
                    <div className="mt-2.5 grid grid-cols-3 gap-x-2 gap-y-2 text-[11px] tabular-nums">
                      <div>
                        <span className="block text-muted-foreground">Shots</span>
                        <span className="font-mono font-medium text-foreground">
                          {stat.shotsFired}
                        </span>
                      </div>
                      <div>
                        <span className="block text-muted-foreground">Damage</span>
                        <span className="font-mono font-medium text-foreground">
                          {stat.totalDamageDealt.toLocaleString("en-US")}
                        </span>
                      </div>
                      <div>
                        <span className="block text-muted-foreground">Peak Terr</span>
                        <span className="font-mono font-medium text-foreground">
                          {stat.peakOwnedRegions}
                        </span>
                      </div>
                      <div>
                        <span className="block text-muted-foreground">Invested</span>
                        <span className="font-mono font-medium text-foreground">
                          {stat.totalInvested.toLocaleString("en-US")}
                        </span>
                      </div>
                      <div>
                        <span className="block text-muted-foreground">Collected</span>
                        <span className="font-mono font-medium text-foreground">
                          {stat.totalCollected.toLocaleString("en-US")}
                        </span>
                      </div>
                      <div>
                        <span className="block text-muted-foreground">Peak Budget</span>
                        <span className="font-mono font-medium text-foreground">
                          {stat.peakBudget.toLocaleString("en-US")}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {showScripts && revealedPlans && (
            <div
              className="grid gap-3 border-t border-border/70 pt-3 md:grid-cols-2"
              data-testid="revealed-plans-panel"
            >
              {orderedPlayers.map((player) => {
                const source =
                  revealedPlans[String(player.seatIndex)] ?? "";
                const name =
                  player.displayName?.trim() || `Seat ${player.seatIndex + 1}`;
                return (
                  <div
                    key={player.seatIndex}
                    className="flex flex-col gap-1.5 rounded-lg border border-border bg-[var(--surface-canvas)] p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground">
                        {name} Script
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="toolbar"
                        className="gap-1 px-2"
                        onClick={() =>
                          void handleCopyScript(player.seatIndex, source)
                        }
                      >
                        {copiedSeat === player.seatIndex ? (
                          <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3 w-3" aria-hidden="true" />
                        )}
                        {copiedSeat === player.seatIndex ? "Copied" : "Copy"}
                      </Button>
                    </div>
                    <pre className="max-h-48 overflow-auto rounded-md border border-border/60 bg-[var(--surface-panel)] p-2.5 font-mono text-xs leading-relaxed text-slate-200">
                      <code>{source || "(empty script)"}</code>
                    </pre>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex shrink-0 flex-col gap-3 border-t border-border bg-[var(--surface-canvas)]/70 px-5 py-3.5 md:flex-row md:items-center md:justify-between">
          <div
            role="group"
            aria-label="Match review actions"
            className="flex flex-wrap items-center gap-2"
          >
            <Button
              type="button"
              variant="outline"
              size="toolbar"
              className="h-8 px-2.5"
              onClick={onDismiss}
            >
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              Inspect Board
            </Button>
            {hasRevealedPlans && (
              <Button
                type="button"
                variant="outline"
                size="toolbar"
                className="h-8 px-2.5"
                onClick={() => setShowScripts((prev) => !prev)}
                aria-expanded={showScripts}
              >
                <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
                {showScripts ? "Hide Scripts" : "Reveal Scripts"}
              </Button>
            )}
            {roomId && !forfeitedByDisconnect && (
              <Link
                href={`/replay/${encodeURIComponent(roomId)}`}
                className={cn(buttonVariants({ variant: "outline", size: "toolbar" }), "h-8 px-2.5")}
              >
                <Film className="h-3.5 w-3.5" aria-hidden="true" />
                Watch Replay
              </Link>
            )}
          </div>

          <div
            aria-hidden="true"
            data-testid="game-over-actions-divider"
            className="h-px w-full bg-border md:h-6 md:w-px md:shrink-0"
          />

          <div
            role="group"
            aria-label="Match decision actions"
            className="flex flex-wrap items-center gap-2"
          >
            {!isSpectator && onCloseRoom && (
              <Button
                type="button"
                variant="outline"
                size="toolbar"
                className="h-8 border-rose-500/40 px-2.5 text-rose-300 hover:bg-rose-500/15 hover:text-rose-200"
                disabled={closingRoom || rematching}
                onClick={onCloseRoom}
              >
                {closingRoom ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                Close Room
              </Button>
            )}
            {!isSpectator && canContinueVsBot && onContinueVsBot && (
              <div className="flex items-center gap-1.5">
                <Select
                  size="sm"
                  aria-label="Bot difficulty for continuation"
                  value={botDifficulty}
                  onChange={(e) =>
                    setBotDifficulty(e.target.value as BotDifficulty)
                  }
                  disabled={continuingVsBot || closingRoom}
                  className="h-8 text-xs"
                >
                  <option value="EASY">Easy</option>
                  <option value="NORMAL">Normal</option>
                  <option value="HARD">Hard</option>
                  <option value="EXPERT">Expert</option>
                </Select>
                <Button
                  type="button"
                  size="toolbar"
                  className="h-8 px-3"
                  disabled={continuingVsBot || closingRoom}
                  onClick={() => onContinueVsBot(botDifficulty)}
                >
                  {continuingVsBot ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Bot className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  Continue vs Bot
                </Button>
              </div>
            )}
            {!isSpectator && !forfeitedByDisconnect && onRematch && (
              <Button
                type="button"
                size="toolbar"
                className="h-8 px-3"
                disabled={rematching || closingRoom || selfRematchReady}
                onClick={onRematch}
              >
                {rematching ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {rematchLabel}
              </Button>
            )}
            {(isSpectator || (!onCloseRoom && !onRematch)) && (
              <Link
                href="/"
                className={cn(buttonVariants({ variant: "default", size: "toolbar" }), "h-8 px-3")}
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Back to Lobby
              </Link>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}
