"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Bot,
  Clock,
  Eye,
  Loader2,
  LogIn,
  RefreshCw,
  Server,
  Trash2,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { formatRemainingMs, useTickNow } from "@/lib/countdown";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MAX_PLAYER_NAME_LENGTH, type SeatSession } from "@/lib/storage";
import { cn } from "@/lib/utils";
import type { RoomBrowserResponse, RoomSummaryItem } from "@/types/hexscript";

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
  onRefresh: () => void;
  onJoinRoom: (roomId: string, playerName: string) => void;
  onCloseRoom: (session: SeatSession) => void;
  onSpectateRoom?: (roomId: string, viewerName: string) => void;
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
      <div className="flex flex-wrap items-center gap-2">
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
            size="icon"
            className="h-8 w-8"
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
      <div className="flex flex-wrap items-center gap-2">
        {room.phase === "GAME_OVER" && (
          <Badge variant="outline" className="text-muted-foreground">
            Finished — closing soon
          </Badge>
        )}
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
      </div>
    );
  }

  if (room.phase === "GAME_OVER") {
    return (
      <Badge variant="outline" className="text-muted-foreground">
        Finished — closing soon
      </Badge>
    );
  }

  if (room.mode === "ONE_PLAYER_BOT") {
    return (
      <Badge variant="outline" className="text-muted-foreground">
        Bot Match (Full)
      </Badge>
    );
  }

  return (
    <Badge variant="outline" className="text-muted-foreground">
      In Progress
    </Badge>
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
  onRefresh,
  onJoinRoom,
  onCloseRoom,
  onSpectateRoom,
}: RoomBrowserProps) {
  const [customCallsign, setCustomCallsign] = useState<string | null>(null);
  const joinCallsign = customCallsign ?? (defaultPlayerName || "Commander 2");
  const activeCount = browser?.activeCount ?? 0;
  const maxRooms = browser?.maxRooms ?? 3;
  const rooms = browser?.rooms ?? [];
  const isFull = browser !== null && activeCount >= maxRooms;
  const hasEvictionCountdown = rooms.some(
    (r) => r.evictionDeadlineEpochMs != null
  );
  const nowMs = useTickNow(hasEvictionCountdown, clockOffsetMs);

  return (
    <Card className="border-border bg-[var(--surface-panel)] shadow-none">
      <CardHeader className="pb-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2">
              <Server className="h-4 w-4 text-primary" />
              Active Rooms
            </CardTitle>
            <CardDescription>
              Join an open 2P match or jump back into your game.
            </CardDescription>
          </div>

          <div className="flex items-center gap-2">
            <Badge
              variant={isFull ? "destructive" : "outline"}
              data-testid="room-capacity-badge"
              className="font-mono tabular-nums text-xs"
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
              size="icon"
              className="h-8 w-8"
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

      <CardContent className="space-y-4">
        {!hideCallsignOverride && (
          <div className="flex flex-col gap-2 rounded-lg border border-border/70 bg-background/50 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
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

        {!loading && !error && !waking && rooms.length === 0 && (
          <div className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
            No active rooms right now. Create a match to claim Slot 1.
          </div>
        )}

        {rooms.length > 0 && (
          <div className="space-y-2.5">
            {rooms.map((room) => {
              const savedSession = savedSessions[room.roomId];
              return (
                <div
                  key={room.roomId}
                  data-testid={`room-browser-row-${room.roomId}`}
                  className="flex flex-col gap-3 rounded-lg border border-border/80 bg-background/60 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        variant="outline"
                        className="font-mono tracking-wider"
                      >
                        {room.roomId}
                      </Badge>
                      <Badge variant="secondary" className="gap-1">
                        {room.mode === "ONE_PLAYER_BOT" ? (
                          <>
                            <Bot className="h-3 w-3" />
                            1P vs Bot
                            {room.botDifficulty
                              ? ` (${room.botDifficulty})`
                              : ""}
                          </>
                        ) : (
                          <>
                            <Users className="h-3 w-3" />
                            2P Online
                          </>
                        )}
                      </Badge>
                      <Badge variant="outline" className="font-mono text-[11px]">
                        {room.phase}
                      </Badge>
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
                          className="gap-1 border-amber-500/50 bg-amber-500/15 font-mono tabular-nums text-[11px] text-amber-200"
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

                    <p className="truncate tabular-nums text-xs text-muted-foreground">
                      <span className="font-medium text-foreground">
                        {room.hostName ?? "Player 1"}
                      </span>
                      {" vs "}
                      <span className="font-medium text-foreground">
                        {room.guestName ?? "Open Seat"}
                      </span>
                      {" • "}
                      {room.joinedPlayers}/{room.maxPlayers} seats
                      {" • "}
                      {room.rows}x{room.cols}
                      {" • "}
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

        <p className="flex items-center gap-1.5 border-t border-border/60 pt-3 text-[11px] text-muted-foreground">
          <Clock className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span>
            Finished rooms close in 1 min · Idle rooms close 10 min after host inactivity (max {maxRooms}).
          </span>
        </p>
      </CardContent>
    </Card>
  );
}
