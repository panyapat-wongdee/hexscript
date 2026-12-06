"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Loader2, LogIn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { HexScriptApiError, joinRoom, normalizeRoomId } from "@/lib/api";
import { MAX_PLAYER_NAME_LENGTH, saveSeatSession } from "@/lib/storage";

export interface JoinRoomFormProps {
  initialRoomId?: string;
  playerName?: string;
  runWithWakeup?: <T>(
    action: (signal?: AbortSignal) => Promise<T>
  ) => Promise<T>;
}

export function JoinRoomForm({
  initialRoomId = "",
  playerName: lockedPlayerName,
  runWithWakeup,
}: JoinRoomFormProps) {
  const router = useRouter();
  const [roomId, setRoomId] = useState(() => normalizeRoomId(initialRoomId));
  const [localPlayerName, setLocalPlayerName] = useState("Commander 2");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    const normalizedId = normalizeRoomId(roomId);
    if (!normalizedId) {
      setErrorMessage("Please enter a valid Room ID.");
      return;
    }

    const effectiveName = lockedPlayerName ?? localPlayerName;
    const trimmedName = effectiveName.trim() || "Player 2";
    setSubmitting(true);
    try {
      const joined = runWithWakeup
        ? await runWithWakeup((signal) =>
            joinRoom(
              normalizedId,
              {
                playerName: trimmedName,
              },
              signal
            )
          )
        : await joinRoom(normalizedId, {
            playerName: trimmedName,
          });

      saveSeatSession({
        roomId: joined.roomId,
        seatToken: joined.seatToken,
        seatIndex: joined.seatIndex,
        mode: joined.mode,
        playerName: trimmedName,
      });

      router.push(`/play/${joined.roomId}`);
    } catch (error) {
      if (error instanceof HexScriptApiError) {
        setErrorMessage(error.message);
      } else if (error instanceof Error && error.name === "AbortError") {
        setErrorMessage("Cancelled while waking up server.");
      } else if (error instanceof Error) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage("Unable to join room.");
      }
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5">
      <div className="space-y-2">
        <Label htmlFor="join-room-id">Room ID</Label>
        <Input
          id="join-room-id"
          name="roomId"
          value={roomId}
          onChange={(e) => setRoomId(e.target.value.toUpperCase())}
          placeholder="e.g. A7K9P2"
          maxLength={16}
          className="font-mono uppercase tracking-wider"
          autoComplete="off"
        />
        <p className="text-xs text-muted-foreground">
          Enter the room code shared by Seat 1. Spaces are trimmed automatically.
        </p>
      </div>

      {lockedPlayerName === undefined && (
        <div className="space-y-2">
          <Label htmlFor="join-player-name">Player Name</Label>
          <Input
            id="join-player-name"
            name="playerName"
            value={localPlayerName}
            onChange={(e) => setLocalPlayerName(e.target.value)}
            placeholder="Player 2"
            maxLength={MAX_PLAYER_NAME_LENGTH}
            autoComplete="nickname"
          />
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="rounded-md border border-destructive/50 bg-destructive/15 px-3 py-2 text-sm text-destructive-foreground"
        >
          {errorMessage}
        </div>
      )}

      <Button type="submit" className="w-full" size="lg" disabled={submitting}>
        {submitting ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            Joining Room...
          </>
        ) : (
          <>
            <LogIn className="h-4 w-4" />
            Join Match
          </>
        )}
      </Button>
    </form>
  );
}
