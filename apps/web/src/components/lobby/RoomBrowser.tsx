"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import {
  Bot,
  Clock,
  Eye,
  KeyRound,
  Loader2,
  LogIn,
  RefreshCw,
  Server,
  Trash2,
  Users,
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
import { normalizeRoomId } from "@/lib/api";
import { formatRemainingMs, useTickNow } from "@/lib/countdown";
import { MAX_PLAYER_NAME_LENGTH, type SeatSession } from "@/lib/storage";
import { cn } from "@/lib/utils";
import type {
  RoomBrowserResponse,
  RoomSummaryItem,
  TurnPhase,
} from "@/types/hexscript";

export interface RoomBrowserProps {
  browser: RoomBrowserResponse | null;
  loading: boolean;
  waking: boolean;
  error: string | null;
  savedSessions: Record<string, SeatSession>;
  busyRoomId: string | null;
  defaultPlayerName: string;
  hideCallsignOverride?: boolean;
  clockOffsetMs?: number;
  initialJoinCode?: string;
  joinError?: string | null;
  onClearJoinError?: () => void;
  onRefresh: () => void;
  onJoinRoom: (roomId: string, playerName: string) => void;
  onJoinByCode?: (roomId: string, playerName: string) => void;
  onCloseRoom: (session: SeatSession) => void;
  onSpectateRoom?: (roomId: string, viewerName: string) => void;
}

function getPhaseDisplay(phase: TurnPhase): {
  label: string;
  dotClass: string;
  badgeClass: string;
} {
  switch (phase) {
    case "LOBBY":
      return {
        label: "Waiting",
        dotClass: "bg-emerald-400",
        badgeClass: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
      };
    case "INIT_PLANNING":
    case "REVISION":
      return {
        label: "Planning",
        dotClass: "bg-sky-400",
        badgeClass: "border-sky-500/40 bg-sky-500/10 text-sky-300",
      };
    case "EXECUTING":
      return {
        label: "In Match",
        dotClass: "bg-amber-400",
        badgeClass: "border-amber-500/40 bg-amber-500/10 text-amber-200",
      };
    case "GAME_OVER":
      return {
        label: "Finished",
        dotClass: "bg-slate-400",
        badgeClass: "border-border bg-[var(--surface-elevated)] text-muted-foreground",
      };
  }
}

function renderRoomAction(
  room: RoomSummaryItem,
  savedSession: SeatSession | undefined,
  busyRoomId: string | null,
  defaultPlayerName: string,
  onJoinRoom: (roomId: string, playerName: string) => void,
  onCloseRoom: (session: SeatSession) => void,
  onSpectateRoom?: (roomId: string, viewerName: string) => void
) {
  const isBusy = busyRoomId === room.roomId;

  if (savedSession) {
    const canClose =
      savedSession.seatIndex === 0 ||
      (room.mode === "ONE_PLAYER_BOT" && savedSession.seatIndex >= 0);
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        <Link
          href={`/play/${room.roomId}`}
          aria-label={`Resume ${room.roomId}`}
          className={cn(buttonVariants({ size: "sm" }))}
        >
          Resume
        </Link>
        {canClose && (
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            className="text-muted-foreground hover:border-rose-500/40 hover:bg-rose-500/15 hover:text-rose-300"
            disabled={isBusy}
            aria-label={`Close ${room.roomId}`}
            title="Close Room"
            onClick={() => onCloseRoom(savedSession)}
          >
            {isBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Trash2 className="h-3.5 w-3.5" />
            )}
          </Button>
        )}
      </div>
    );
  }

  if (
    room.mode === "TWO_PLAYER_ONLINE" &&
    room.phase === "LOBBY" &&
    room.joinedPlayers < room.maxPlayers
  ) {
    return (
      <Button
        type="button"
        size="sm"
        disabled={isBusy}
        aria-label={`Join ${room.roomId}`}
        onClick={() => onJoinRoom(room.roomId, defaultPlayerName)}
      >
        {isBusy ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <LogIn className="h-3.5 w-3.5" />
        )}
        Join Match
      </Button>
    );
  }

  const spectatorsAllowed =
    room.allowSpectators ?? room.mode === "ONE_PLAYER_BOT";
  const canSpectate =
    Boolean(onSpectateRoom) &&
    spectatorsAllowed &&
    (room.mode === "ONE_PLAYER_BOT" || room.phase !== "LOBBY");

  if (canSpectate && onSpectateRoom) {
    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={isBusy || (room.spectatorCount ?? 0) >= 3}
        aria-label={`Spectate ${room.roomId}`}
        onClick={() => onSpectateRoom(room.roomId, defaultPlayerName)}
      >
        {isBusy ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <Eye className="h-3.5 w-3.5" />
        )}
        {(room.spectatorCount ?? 0) >= 3 ? "Full (3/3)" : "Spectate"}
      </Button>
    );
  }

  if (room.phase === "GAME_OVER") {
    return (
      <span className="text-xs text-muted-foreground">Closing soon</span>
    );
  }

  if (room.mode === "ONE_PLAYER_BOT") {
    return (
      <span className="text-xs text-muted-foreground">Solo Match</span>
    );
  }

  return (
    <span className="text-xs text-muted-foreground">In Progress</span>
  );
}

export function RoomBrowser({
  browser,
  loading,
  waking,
  error,
  savedSessions,
  busyRoomId,
  defaultPlayerName,
  hideCallsignOverride = false,
  clockOffsetMs = 0,
  initialJoinCode = "",
  joinError = null,
  onClearJoinError,
  onRefresh,
  onJoinRoom,
  onJoinByCode,
  onCloseRoom,
  onSpectateRoom,
}: RoomBrowserProps) {
  const [customCallsign, setCustomCallsign] = useState<string | null>(null);
  const [roomCodeInput, setRoomCodeInput] = useState(() =>
    normalizeRoomId(initialJoinCode)
  );
  const [joinCodeError, setJoinCodeError] = useState<string | null>(null);
  const joinCallsign = customCallsign ?? (defaultPlayerName || "Commander 2");
  const activeCount = browser?.activeCount ?? 0;
  const maxRooms = browser?.maxRooms ?? 5;
  const rooms = browser?.rooms ?? [];
  const isFull = browser !== null && activeCount >= maxRooms;
  const hasEvictionCountdown = rooms.some(
    (r) => r.evictionDeadlineEpochMs != null
  );
  const nowMs = useTickNow(hasEvictionCountdown, clockOffsetMs);

  function handleJoinCodeSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setJoinCodeError(null);
    onClearJoinError?.();
    const normalizedId = normalizeRoomId(roomCodeInput);
    if (!normalizedId) {
      setJoinCodeError("Please enter a valid Room ID.");
      return;
    }
    const callsign = joinCallsign.trim() || defaultPlayerName || "Commander 2";
    if (onJoinByCode) {
      onJoinByCode(normalizedId, callsign);
    } else {
      onJoinRoom(normalizedId, callsign);
    }
  }

  return (
    <Card className="flex h-full min-h-[500px] flex-col border-border bg-[var(--surface-panel)] shadow-none">
      <CardHeader className="pb-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            <CardTitle className="flex items-center gap-2">
              <Server className="h-4 w-4 text-primary" />
              Active Rooms
            </CardTitle>
            <CardDescription>
              Join by room code, jump into an open seat, or resume your match.
            </CardDescription>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Badge
              variant={isFull ? "destructive" : "outline"}
              data-testid="room-capacity-badge"
              className="font-mono text-xs tabular-nums"
            >
              <span className="sr-only">
                Active Rooms: {activeCount} / {maxRooms}
              </span>
              <span aria-hidden="true">
                {activeCount} / {maxRooms}
              </span>
            </Badge>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              disabled={loading}
              aria-label="Refresh rooms"
              title="Refresh rooms"
              onClick={onRefresh}
            >
              <RefreshCw
                className={cn("h-3.5 w-3.5", loading && "animate-spin")}
              />
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="flex flex-1 flex-col gap-4">
        <form
          onSubmit={handleJoinCodeSubmit}
          noValidate
          className="space-y-2 rounded-lg border border-border bg-[var(--surface-canvas)] p-3"
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Label htmlFor="join-room-id" className="sr-only">
                Room ID
              </Label>
              <KeyRound
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                id="join-room-id"
                name="roomId"
                value={roomCodeInput}
                onChange={(e) => {
                  setRoomCodeInput(e.target.value.toUpperCase());
                  if (joinCodeError) setJoinCodeError(null);
                  if (joinError) onClearJoinError?.();
                }}
                placeholder="Enter room code (e.g. A7K9P2)"
                maxLength={16}
                autoComplete="off"
                className="h-8 pl-8 font-mono text-xs uppercase tracking-wider placeholder:normal-case placeholder:tracking-normal"
              />
            </div>
            <Button
              type="submit"
              variant={roomCodeInput.trim() ? "default" : "secondary"}
              size="sm"
              disabled={Boolean(busyRoomId)}
              className="h-8 shrink-0 gap-1.5 px-3"
            >
              {busyRoomId && busyRoomId === normalizeRoomId(roomCodeInput) ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <LogIn className="h-3.5 w-3.5" />
              )}
              Join Match
            </Button>
          </div>
          {(joinCodeError || joinError) && (
            <p role="alert" className="text-xs text-rose-300">
              {joinCodeError ?? joinError}
            </p>
          )}
        </form>

        {!hideCallsignOverride && (
          <div className="flex flex-col gap-2 rounded-lg border border-border/70 bg-[var(--surface-canvas)] px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
            <Label
              htmlFor="room-browser-callsign"
              className="text-xs font-medium text-muted-foreground"
            >
              Player / Spectator Name
            </Label>
            <Input
              id="room-browser-callsign"
              value={joinCallsign}
              onChange={(e) => setCustomCallsign(e.target.value)}
              placeholder="Commander 2"
              maxLength={MAX_PLAYER_NAME_LENGTH}
              className="h-8 text-xs sm:max-w-[220px]"
            />
          </div>
        )}

        {waking && !browser && (
          <div
            role="status"
            className="flex items-center gap-2.5 rounded-lg border border-primary/40 bg-primary/10 px-3 py-2.5 text-xs text-foreground"
          >
            <Loader2 className="h-4 w-4 animate-spin text-primary" />
            <span>
              Waking up HexScript Server... Render free tier usually takes 30–60s
              on cold start.
            </span>
          </div>
        )}

        {error && !waking && (
          <div
            role="alert"
            className="rounded-md border border-destructive/50 bg-destructive/15 px-3 py-2 text-xs text-destructive-foreground"
          >
            {error}
          </div>
        )}

        <div className="flex items-center gap-3" aria-hidden="true">
          <span className="h-px flex-1 bg-border/80" />
          <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Open &amp; Live Rooms
          </span>
          <span className="h-px flex-1 bg-border/80" />
        </div>

        <div
          data-testid="room-browser-list"
          className="flex flex-1 flex-col overflow-hidden rounded-lg border border-border bg-[var(--surface-canvas)]"
        >
          {!loading && !error && !waking && rooms.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 px-4 py-10 text-center">
              <Server className="h-6 w-6 text-muted-foreground/60" aria-hidden="true" />
              <p className="text-sm font-medium text-foreground">
                No Active Rooms
              </p>
              <p className="max-w-xs text-xs text-muted-foreground">
                Launch a new match on the right or enter a friend&apos;s room code above to join.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-border/70">
              {rooms.map((room) => {
                const savedSession = savedSessions[room.roomId];
                const phaseMeta = getPhaseDisplay(room.phase);
                return (
                  <div
                    key={room.roomId}
                    data-testid={`room-browser-row-${room.roomId}`}
                    className="flex flex-col gap-2.5 px-3.5 py-3 transition-colors hover:bg-[var(--surface-elevated)]/60 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant="outline"
                          className="font-mono font-semibold tracking-wider"
                        >
                          {room.roomId}
                        </Badge>
                        <Badge
                          variant="outline"
                          className={cn("gap-1.5 text-[11px]", phaseMeta.badgeClass)}
                        >
                          <span
                            className={cn("h-1.5 w-1.5 rounded-full", phaseMeta.dotClass)}
                            aria-hidden="true"
                          />
                          {phaseMeta.label}
                        </Badge>
                        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                          {room.mode === "ONE_PLAYER_BOT" ? (
                            <>
                              <Bot className="h-3 w-3 text-primary" aria-hidden="true" />
                              1P vs Bot
                              {room.botDifficulty
                                ? ` (${room.botDifficulty.charAt(0).toUpperCase()}${room.botDifficulty.slice(1).toLowerCase()})`
                                : ""}
                            </>
                          ) : (
                            <>
                              <Users className="h-3 w-3 text-primary" aria-hidden="true" />
                              2P Online
                            </>
                          )}
                        </span>
                        {(room.spectatorCount ?? 0) > 0 && (
                          <Badge
                            variant="outline"
                            className="gap-1 border-sky-500/40 bg-sky-500/10 text-[11px] text-sky-300"
                          >
                            <Eye className="h-3 w-3" />
                            {room.spectatorCount} watching
                          </Badge>
                        )}
                        {room.evictionDeadlineEpochMs != null && (
                          <Badge
                            variant="outline"
                            className="gap-1 border-amber-500/50 bg-amber-500/15 font-mono text-[11px] tabular-nums text-amber-200"
                          >
                            <Clock className="h-3 w-3" />
                            {room.evictionDeadlineEpochMs - nowMs <= 0
                              ? "Closing..."
                              : `Closes in ${formatRemainingMs(
                                  room.evictionDeadlineEpochMs - nowMs
                                )}`}
                          </Badge>
                        )}
                      </div>

                      <p className="truncate text-xs tabular-nums text-muted-foreground">
                        <span className="font-medium text-foreground">
                          {room.hostName ?? "Player 1"}
                        </span>
                        {" vs "}
                        <span className="font-medium text-foreground">
                          {room.guestName ?? "Open Seat"}
                        </span>
                        {" · "}
                        {room.joinedPlayers}/{room.maxPlayers} seats
                        {" · "}
                        {room.rows}×{room.cols}
                        {" · "}
                        Turn {room.realTurn}
                      </p>
                    </div>

                    <div className="shrink-0">
                      {renderRoomAction(
                        room,
                        savedSession,
                        busyRoomId,
                        joinCallsign.trim() || defaultPlayerName || "Commander 2",
                        onJoinRoom,
                        onCloseRoom,
                        onSpectateRoom
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <p className="mt-auto flex items-center gap-1.5 border-t border-border/60 pt-3 text-[11px] text-muted-foreground">
          <Clock className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span>
            Finished rooms close in 1 min · Idle rooms close 10 min after host inactivity (max {maxRooms}).
          </span>
        </p>
      </CardContent>
    </Card>
  );
}
