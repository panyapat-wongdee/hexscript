"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Bot,
  Check,
  Copy,
  Crown,
  Eye,
  Loader2,
  LogIn,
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
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  HexScriptApiError,
  joinRoom,
  normalizeRoomId,
  spectateRoom,
} from "@/lib/api";
import { saveSeatSession, type SeatSession } from "@/lib/storage";
import { cn } from "@/lib/utils";
import { executeWithServerWakeup } from "@/lib/wakeup";
import { ServerWakeupOverlay } from "@/components/lobby/ServerWakeupOverlay";
import type { BotDifficulty, PlayerSummaryView } from "@/types/hexscript";

export interface JoinRoomGateProps {
  roomId: string;
  onJoined: (session: SeatSession) => void;
}

export function JoinRoomGate({ roomId, onJoined }: JoinRoomGateProps) {
  const normalizedRoomId = normalizeRoomId(roomId);
  const [playerName, setPlayerName] = useState("Commander 2");
  const [submitting, setSubmitting] = useState(false);
  const [spectating, setSpectating] = useState(false);
  const [spectatePreferred] = useState(() =>
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("spectate") === "1"
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [wakeupOpen, setWakeupOpen] = useState(false);
  const [wakeupElapsedMs, setWakeupElapsedMs] = useState(0);
  const wakeupAbortRef = useRef<AbortController | null>(null);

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
      if (err instanceof HexScriptApiError) {
        setErrorMessage(err.message);
      } else if (err instanceof Error && err.name === "AbortError") {
        setErrorMessage("Cancelled while waking up server.");
      } else if (err instanceof Error) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage("Unable to spectate this room.");
      }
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
      if (err instanceof HexScriptApiError) {
        setErrorMessage(err.message);
      } else if (err instanceof Error && err.name === "AbortError") {
        setErrorMessage("Cancelled while waking up server.");
      } else if (err instanceof Error) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage("Unable to join this room.");
      }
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
      <Card className="w-full border-primary/30 bg-card/95 shadow-xl backdrop-blur-sm">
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
          <CardTitle>Join Match {normalizedRoomId}</CardTitle>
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
                maxLength={32}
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
              disabled={submitting || spectating}
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Joining Match...
                </>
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
              disabled={submitting || spectating}
              onClick={() => void handleSpectate()}
            >
              {spectating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Connecting Spectator...
                </>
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
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(inviteLink);
      }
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
    <Card
      className="border-primary/40 bg-primary/5"
      data-testid="waiting-opponent-banner"
    >
      <CardContent className="flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 rounded-lg border border-primary/40 bg-primary/15 p-2 text-primary">
            <Users className="h-4 w-4" />
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-foreground">
                Waiting for Opponent to Join
              </span>
              <Badge
                variant="outline"
                className="border-primary/50 bg-background font-mono text-sm tracking-widest"
              >
                {roomId}
              </Badge>
            </div>
            <p className="break-all font-mono text-xs text-muted-foreground">
              {inviteLink}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start md:self-center">
          {canConvertToBot && onConvertToBot && (
            <div className="flex items-center gap-1.5">
              <select
                aria-label="Bot difficulty for instant match"
                value={selectedBotDifficulty}
                disabled={convertingToBot}
                onChange={(e) =>
                  setSelectedBotDifficulty(e.target.value as BotDifficulty)
                }
                className="h-8 rounded-md border border-border bg-background px-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="EASY">Easy</option>
                <option value="NORMAL">Normal</option>
                <option value="HARD">Hard</option>
                <option value="EXPERT">Expert</option>
              </select>
              <Button
                type="button"
                size="sm"
                variant="secondary"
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
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void handleCopy()}
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-400" />
                Invite Link Copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                Copy Invite Link
              </>
            )}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export interface GameOverOverlayProps {
  players: PlayerSummaryView[];
  winnerSeat: number | null;
  viewerSeat: number;
  dismissed: boolean;
  onDismiss: () => void;
  onRestore: () => void;
  onCloseRoom?: () => void;
  closingRoom?: boolean;
}

export function GameOverOverlay({
  players,
  winnerSeat,
  viewerSeat,
  dismissed,
  onDismiss,
  onRestore,
  onCloseRoom,
  closingRoom = false,
}: GameOverOverlayProps) {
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
    headline = winnerSeat === viewerSeat ? "Victory!" : "Defeat";
  }

  if (dismissed) {
    return (
      <div
        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card/90 px-4 py-2 text-xs"
        data-testid="game-over-collapsed"
      >
        <span className="font-medium text-foreground">
          {headline}
          {winnerName ? ` — Winner: ${winnerName}` : ""}
        </span>
        <div className="flex items-center gap-2">
          <Button type="button" size="sm" variant="outline" onClick={onRestore}>
            Show Summary
          </Button>
          {onCloseRoom && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={closingRoom}
              onClick={onCloseRoom}
            >
              {closingRoom ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" />
              )}
              Close Room
            </Button>
          )}
          <Link href="/" className={cn(buttonVariants({ size: "sm" }))}>
            Play Again / New Match
          </Link>
        </div>
      </div>
    );
  }

  return (
    <Card
      className={cn(
        "border-2 shadow-lg",
        winnerSeat === viewerSeat
          ? "border-emerald-500/60 bg-emerald-950/25"
          : winnerSeat !== null
            ? "border-rose-500/60 bg-rose-950/20"
            : "border-border bg-card/95"
      )}
      data-testid="game-over-overlay"
    >
      <CardContent className="flex flex-col gap-4 p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Trophy
              className={cn(
                "h-5 w-5",
                winnerSeat === viewerSeat ? "text-emerald-400" : "text-amber-400"
              )}
            />
            <h2 className="text-lg font-bold text-foreground">{headline}</h2>
            {winnerName && (
              <Badge variant="secondary" className="font-medium">
                Winner: {winnerName}
              </Badge>
            )}
            <Badge variant="outline" className="text-[11px] text-muted-foreground">
              Auto-closes in 1m
            </Badge>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            {orderedPlayers.map((player) => (
              <span
                key={player.seatIndex}
                className="inline-flex items-center gap-1.5 rounded-md border border-border/80 bg-background/70 px-2.5 py-1"
              >
                <Crown className="h-3.5 w-3.5 text-primary" />
                <span className="font-medium text-foreground">
                  {player.displayName?.trim() || `Seat ${player.seatIndex + 1}`}
                </span>
                <span className="font-mono text-muted-foreground">
                  {player.ownedRegionCount} regions
                </span>
              </span>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onDismiss}
          >
            <X className="h-3.5 w-3.5" />
            Inspect Board
          </Button>
          {onCloseRoom && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={closingRoom}
              onClick={onCloseRoom}
            >
              {closingRoom ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" />
              )}
              Close Room
            </Button>
          )}
          <Link href="/" className={cn(buttonVariants({ size: "sm" }))}>
            Play Again / New Match
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}
