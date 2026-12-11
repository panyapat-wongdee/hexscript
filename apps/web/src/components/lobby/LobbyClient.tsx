"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BookOpen,
  History,
  Pencil,
  Puzzle,
  Trash2,
  User,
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CreateRoomForm } from "@/components/lobby/CreateRoomForm";
import { JoinRoomForm } from "@/components/lobby/JoinRoomForm";
import { RoomBrowser } from "@/components/lobby/RoomBrowser";
import { ServerWakeupOverlay } from "@/components/lobby/ServerWakeupOverlay";
import {
  closeRoom,
  fetchRooms,
  HexScriptApiError,
  joinRoom,
  normalizeRoomId,
  quickPlay,
  spectateRoom,
} from "@/lib/api";
import {
  MAX_PLAYER_NAME_LENGTH,
  clearSeatSession,
  listSavedRooms,
  loadLastSeatSession,
  loadPlayerName,
  savePlayerName,
  saveSeatSession,
  type SeatSession,
} from "@/lib/storage";
import { cn } from "@/lib/utils";
import { executeWithServerWakeup } from "@/lib/wakeup";
import type { RoomBrowserResponse } from "@/types/hexscript";

const emptySubscribe = () => () => {};

function useIsClient(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
}

function readJoinCodeFromUrl(): string {
  if (typeof window === "undefined") {
    return "";
  }
  const param = new URLSearchParams(window.location.search).get("join");
  return param ? normalizeRoomId(param) : "";
}

export function LobbyClient() {
  const router = useRouter();
  const isClient = useIsClient();
  const [selectedTab, setSelectedTab] = useState<string | null>(null);
  const [storageVersion, setStorageVersion] = useState(0);

  const [nameModalOpen, setNameModalOpen] = useState(false);
  const [modalNameInput, setModalNameInput] = useState("");
  const [modalNameError, setModalNameError] = useState<string | null>(null);

  const [browser, setBrowser] = useState<RoomBrowserResponse | null>(null);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [browserLoading, setBrowserLoading] = useState(true);
  const [browserWaking, setBrowserWaking] = useState(false);
  const [browserError, setBrowserError] = useState<string | null>(null);
  const [busyRoomId, setBusyRoomId] = useState<string | null>(null);
  const [hasServerResponded, setHasServerResponded] = useState(false);
  const [isPageVisible, setIsPageVisible] = useState<boolean>(() =>
    typeof document === "undefined"
      ? true
      : document.visibilityState === "visible"
  );

  const [wakeupOpen, setWakeupOpen] = useState(false);
  const [wakeupElapsedMs, setWakeupElapsedMs] = useState(0);
  const [joiningQuickPlay, setJoiningQuickPlay] = useState(false);
  const [quickPlayError, setQuickPlayError] = useState<string | null>(null);

  async function handleQuickPlay() {
    if (!playerName || joiningQuickPlay) return;
    setJoiningQuickPlay(true);
    setQuickPlayError(null);
    try {
      const res = await runWithWakeupModal((signal) => quickPlay(playerName, signal));
      saveSeatSession({
        roomId: res.roomId,
        seatToken: res.seatToken,
        seatIndex: res.seatIndex,
        mode: res.mode,
        playerName,
      });
      router.push(`/play/${res.roomId}`);
    } catch (err) {
      setQuickPlayError(
        err instanceof HexScriptApiError || err instanceof Error
          ? err.message
          : "Quick Play failed. Please try again."
      );
    } finally {
      setJoiningQuickPlay(false);
    }
  }
  const wakeupAbortRef = useRef<AbortController | null>(null);
  const changeNameTriggerRef = useRef<HTMLButtonElement | null>(null);
  const nameModalDialogRef = useRef<HTMLDivElement | null>(null);
  const wasNameModalOpenRef = useRef(false);

  const initialJoinCode = isClient ? readJoinCodeFromUrl() : "";
  const activeTab = selectedTab ?? (initialJoinCode ? "join" : "create");

  const savedPlayerName =
    isClient && storageVersion >= 0 ? loadPlayerName() : null;
  const playerName = savedPlayerName || "Commander";

  // Re-evaluate localStorage when client hydrates or user updates a stored session.
  const recentSession =
    isClient && storageVersion >= 0 ? loadLastSeatSession() : null;

  const savedSessions = useMemo<Record<string, SeatSession>>(() => {
    if (!isClient || storageVersion < 0) {
      return {};
    }
    const entries: Record<string, SeatSession> = {};
    for (const session of listSavedRooms()) {
      entries[session.roomId] = session;
    }
    return entries;
  }, [isClient, storageVersion]);

  const runWithWakeupModal = useCallback(
    async <T,>(
      action: (signal?: AbortSignal) => Promise<T>
    ): Promise<T> => {
      wakeupAbortRef.current?.abort();
      const controller = new AbortController();
      wakeupAbortRef.current = controller;
      setWakeupElapsedMs(0);

      try {
        return await executeWithServerWakeup(action, {
          signal: controller.signal,
          onWakeStart: () => setWakeupOpen(true),
          onWakeProgress: (elapsedMs) => setWakeupElapsedMs(elapsedMs),
          onWakeFinish: () => {
            setWakeupOpen(false);
            setWakeupElapsedMs(0);
          },
        });
      } finally {
        if (wakeupAbortRef.current === controller) {
          wakeupAbortRef.current = null;
        }
      }
    },
    []
  );

  useEffect(() => {
    return () => {
      wakeupAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!nameModalOpen) {
      if (wasNameModalOpenRef.current) {
        wasNameModalOpenRef.current = false;
        changeNameTriggerRef.current?.focus();
      }
      return;
    }
    wasNameModalOpenRef.current = true;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setNameModalOpen(false);
        return;
      }
      if (event.key === "Tab" && nameModalDialogRef.current) {
        const focusable = Array.from(
          nameModalDialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusable.length === 0) {
          return;
        }
        const first = focusable[0]!;
        const last = focusable[focusable.length - 1]!;
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [nameModalOpen]);

  const pruneStaleLocalSessions = useCallback((data: { rooms: { roomId: string }[] }) => {
    const activeIds = new Set(data.rooms.map((r) => r.roomId));
    const stored = listSavedRooms();
    let prunedAny = false;
    for (const s of stored) {
      if (!activeIds.has(s.roomId)) {
        clearSeatSession(s.roomId);
        prunedAny = true;
      }
    }
    if (prunedAny) {
      setStorageVersion((prev) => prev + 1);
    }
  }, []);

  const refreshRooms = useCallback(
    async (withModal: boolean) => {
      setBrowserLoading(true);
      setBrowserError(null);
      try {
        const data = withModal
          ? await runWithWakeupModal((signal) => fetchRooms(signal))
          : await fetchRooms();
        setHasServerResponded(true);
        setBrowser(data);
        if (typeof data.serverNowEpochMs === "number" && data.serverNowEpochMs > 0) {
          setClockOffsetMs(data.serverNowEpochMs - Date.now());
        }
        pruneStaleLocalSessions(data);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          setBrowserError("Cancelled while waking up server.");
        } else {
          setBrowserError(
            err instanceof Error
              ? err.message
              : "Unable to load active rooms."
          );
        }
      } finally {
        setBrowserLoading(false);
      }
    },
    [pruneStaleLocalSessions, runWithWakeupModal]
  );

  useEffect(() => {
    if (!playerName) {
      return;
    }

    const controller = new AbortController();

    void executeWithServerWakeup(() => fetchRooms(controller.signal), {
      signal: controller.signal,
      onWakeStart: () => setBrowserWaking(true),
      onWakeFinish: () => setBrowserWaking(false),
    })
      .then((data) => {
        if (!controller.signal.aborted) {
          setHasServerResponded(true);
          setBrowserError(null);
          setBrowser(data);
          if (typeof data.serverNowEpochMs === "number" && data.serverNowEpochMs > 0) {
            setClockOffsetMs(data.serverNowEpochMs - Date.now());
          }
          pruneStaleLocalSessions(data);
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) {
          return;
        }
        setBrowserError(
          err instanceof Error ? err.message : "Unable to load active rooms."
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setBrowserLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [playerName, pruneStaleLocalSessions]);

  useEffect(() => {
    function handleVisibilityChange() {
      setIsPageVisible(document.visibilityState === "visible");
    }
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  const hasActiveRooms = (browser?.activeCount ?? 0) > 0;

  useEffect(() => {
    if (!playerName || !hasServerResponded || !isPageVisible || !hasActiveRooms) {
      return;
    }

    const startedAtMs = Date.now();
    const controller = new AbortController();
    let disposed = false;

    const intervalId = setInterval(() => {
      if (
        disposed ||
        (typeof document !== "undefined" &&
          document.visibilityState === "hidden")
      ) {
        return;
      }
      if (Date.now() - startedAtMs >= 300_000) {
        clearInterval(intervalId);
        return;
      }
      void fetchRooms(controller.signal)
        .then((data) => {
          if (disposed || controller.signal.aborted) {
            return;
          }
          setBrowser(data);
          if (typeof data.serverNowEpochMs === "number" && data.serverNowEpochMs > 0) {
            setClockOffsetMs(data.serverNowEpochMs - Date.now());
          }
          setBrowserError(null);
        })
        .catch(() => {
          if (disposed || controller.signal.aborted) {
            return;
          }
          // Pause passive polling if backend sleeps/disconnects so idle tabs never auto-wake Render.
          clearInterval(intervalId);
          setHasServerResponded(false);
        });
    }, 12_000);

    return () => {
      disposed = true;
      clearInterval(intervalId);
      controller.abort();
    };
  }, [playerName, hasServerResponded, isPageVisible, hasActiveRooms]);

  function handleOpenNameModal() {
    setModalNameInput(playerName);
    setModalNameError(null);
    setNameModalOpen(true);
  }

  function handleSaveNameModal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const saved = savePlayerName(modalNameInput);
    if (!saved) {
      setModalNameError("Player name cannot be empty.");
      return;
    }
    setModalNameError(null);
    setNameModalOpen(false);
    setStorageVersion((prev) => prev + 1);
  }

  function handleClearRecent() {
    if (!recentSession) {
      return;
    }
    clearSeatSession(recentSession.roomId);
    setStorageVersion((prev) => prev + 1);
  }

  async function handleJoinFromBrowser(roomId: string, name: string) {
    setBusyRoomId(roomId);
    setBrowserError(null);
    const trimmedName = name.trim() || "Commander 2";
    try {
      const joined = await runWithWakeupModal((signal) =>
        joinRoom(roomId, { playerName: trimmedName }, signal)
      );
      saveSeatSession({
        roomId: joined.roomId,
        seatToken: joined.seatToken,
        seatIndex: joined.seatIndex,
        mode: joined.mode,
        playerName: trimmedName,
      });
      router.push(`/play/${joined.roomId}`);
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        setBrowserError("Cancelled while waking up server.");
      } else {
        setBrowserError(
          err instanceof Error ? err.message : "Unable to join room."
        );
      }
      setBusyRoomId(null);
    }
  }

  async function handleSpectateFromBrowser(roomId: string, name: string) {
    setBusyRoomId(roomId);
    setBrowserError(null);
    const trimmedName = name.trim() || "Spectator";
    try {
      const spectated = await runWithWakeupModal((signal) =>
        spectateRoom(roomId, { viewerName: trimmedName }, signal)
      );
      setHasServerResponded(true);
      saveSeatSession({
        roomId: spectated.roomId,
        seatToken: spectated.spectatorToken,
        seatIndex: spectated.seatIndex,
        mode: spectated.mode,
        playerName: trimmedName,
      });
      router.push(`/play/${spectated.roomId}`);
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        setBrowserError("Cancelled while waking up server.");
      } else {
        setBrowserError(
          err instanceof Error ? err.message : "Unable to spectate room."
        );
      }
      setBusyRoomId(null);
    }
  }

  async function handleCloseFromBrowser(session: SeatSession) {
    setBusyRoomId(session.roomId);
    setBrowserError(null);
    try {
      await runWithWakeupModal((signal) =>
        closeRoom(session.roomId, session.seatToken, signal)
      );
      clearSeatSession(session.roomId);
      setStorageVersion((prev) => prev + 1);
      await refreshRooms(false);
    } catch (err) {
      if (err instanceof HexScriptApiError && err.status === 404) {
        clearSeatSession(session.roomId);
        setStorageVersion((prev) => prev + 1);
        await refreshRooms(false);
      } else if (err instanceof Error && err.name === "AbortError") {
        setBrowserError("Cancelled while waking up server.");
      } else {
        setBrowserError(
          err instanceof Error ? err.message : "Unable to close room."
        );
      }
    } finally {
      setBusyRoomId(null);
    }
  }

  if (!isClient) {
    return (
      <div className="space-y-6">
        <header className="flex min-h-[52px] flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
          <div className="flex items-center gap-3">
            <Image
              src="/icon.svg"
              alt="HexScript logo"
              width={36}
              height={36}
              priority
              className="rounded-md border border-border bg-[var(--surface-panel)] p-0.5"
            />
            <div>
              <h1 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
                HexScript
              </h1>
              <p className="text-xs text-muted-foreground">
                Programmable Hex Strategy
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5 rounded-md border border-border bg-[var(--surface-panel)] py-0.5 pl-2.5 pr-1 text-xs">
              <User className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              <span className="font-medium text-foreground">Commander</span>
              <span className="inline-flex h-7 w-7 items-center justify-center text-muted-foreground">
                <Pencil className="h-3 w-3" aria-hidden="true" />
              </span>
            </div>
            <Button type="button" size="sm" disabled>
              Quick Play (2P)
            </Button>
            <nav aria-label="Main navigation" className="flex flex-wrap items-center gap-2">
              <Link
                href="/puzzles"
                className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
              >
                <Puzzle className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                Puzzles
              </Link>
              <Link
                href="/replay"
                className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
              >
                <History className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                Replays
              </Link>
              <Link
                href="/how-to-play"
                className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
              >
                <BookOpen className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                How to Play
              </Link>
            </nav>
          </div>
        </header>
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="h-72 animate-pulse motion-reduce:animate-none rounded-lg border border-border bg-[var(--surface-panel)] lg:col-span-6" />
          <div className="h-72 animate-pulse motion-reduce:animate-none rounded-lg border border-border bg-[var(--surface-panel)] lg:col-span-6" />
        </div>
      </div>
    );
  }

  const capacityFull =
    browser !== null && browser.activeCount >= browser.maxRooms;

  return (
    <div className="space-y-6">
      <ServerWakeupOverlay
        open={wakeupOpen}
        elapsedMs={wakeupElapsedMs}
        onCancel={() => wakeupAbortRef.current?.abort()}
      />

      {nameModalOpen && (
        <div
          ref={nameModalDialogRef}
          className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 px-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="change-name-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setNameModalOpen(false);
            }
          }}
        >
          <Card className="w-full max-w-md border-border bg-[var(--surface-panel)] shadow-2xl">
            <CardHeader className="flex flex-row items-start justify-between gap-4 pb-3">
              <div className="space-y-1">
                <CardTitle id="change-name-title" className="text-lg">
                  Change Player Name
                </CardTitle>
                <CardDescription>
                  Update the callsign used when hosting or joining matches.
                </CardDescription>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close modal"
                onClick={() => setNameModalOpen(false)}
              >
                <X className="h-4 w-4" />
              </Button>
            </CardHeader>
            <CardContent>
              <form
                onSubmit={handleSaveNameModal}
                noValidate
                className="space-y-4"
              >
                <div className="space-y-2">
                  <Label htmlFor="modal-player-name">Player Name</Label>
                  <Input
                    id="modal-player-name"
                    name="playerName"
                    value={modalNameInput}
                    onChange={(e) => setModalNameInput(e.target.value)}
                    placeholder="Enter new player name"
                    maxLength={MAX_PLAYER_NAME_LENGTH}
                    autoFocus
                  />
                </div>

                {modalNameError && (
                  <div
                    role="alert"
                    className="rounded-md border border-destructive/50 bg-destructive/15 px-3 py-2 text-xs text-destructive-foreground"
                  >
                    {modalNameError}
                  </div>
                )}

                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setNameModalOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button type="submit">Save Name</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}

      <header className="flex min-h-[52px] flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
        <div className="flex items-center gap-3">
          <Image
            src="/icon.svg"
            alt="HexScript logo"
            width={36}
            height={36}
            priority
            className="rounded-md border border-border bg-[var(--surface-panel)] p-0.5"
          />
          <div>
            <h1 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
              HexScript
            </h1>
            <p className="text-xs text-muted-foreground">
              Programmable Hex Strategy
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5 rounded-md border border-border bg-[var(--surface-panel)] py-0.5 pl-2.5 pr-1 text-xs">
            <User className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            <span
              className="font-medium text-foreground"
              data-testid="active-player-name"
            >
              {playerName}
            </span>
            <Button
              ref={changeNameTriggerRef}
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-muted-foreground hover:text-foreground"
              onClick={handleOpenNameModal}
              aria-label="Change Name"
              title="Change callsign"
            >
              <Pencil className="h-3 w-3" aria-hidden="true" />
            </Button>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={() => void handleQuickPlay()}
            disabled={joiningQuickPlay}
          >
            {joiningQuickPlay ? "Matching..." : "Quick Play (2P)"}
          </Button>
          <nav
            aria-label="Main navigation"
            className="flex flex-wrap items-center gap-2"
          >
            <Link
              href="/puzzles"
              className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
            >
              <Puzzle className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              Puzzles
            </Link>
            <Link
              href="/replay"
              className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
            >
              <History className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              Replays
            </Link>
            <Link
              href="/how-to-play"
              className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
            >
              <BookOpen className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              How to Play
            </Link>
          </nav>
        </div>
      </header>

      {quickPlayError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-md border border-destructive/50 bg-destructive/15 px-4 py-2 text-xs text-destructive-foreground"
        >
          <span>{quickPlayError}</span>
          <button
            type="button"
            onClick={() => setQuickPlayError(null)}
            className="rounded px-1.5 py-0.5 text-xs font-medium underline hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Dismiss
          </button>
        </div>
      )}

      {recentSession && (
        <div className="flex flex-col gap-3 rounded-lg border border-primary/40 bg-[var(--surface-panel)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="rounded-md border border-primary/30 bg-primary/10 p-1.5 text-primary">
              <History className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-foreground">
                  Resume Recent Match
                </span>
                <Badge variant="outline" className="h-5 font-mono text-[11px]">
                  {recentSession.roomId}
                </Badge>
                <Badge variant="secondary" className="h-5 text-[11px]">
                  {recentSession.mode === "ONE_PLAYER_BOT"
                    ? "1P vs Bot"
                    : "2P Online"}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Saved seat for{" "}
                <span className="font-medium text-foreground">
                  {recentSession.playerName}
                </span>{" "}
                (
                {recentSession.seatIndex < 0
                  ? "Spectator"
                  : `Seat ${recentSession.seatIndex + 1}`}
                )
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-end sm:self-center">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted-foreground hover:text-foreground"
              onClick={handleClearRecent}
              aria-label="Clear saved match"
              title="Clear saved match"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
            <Link
              href={`/play/${recentSession.roomId}`}
              className={cn(buttonVariants({ size: "sm" }))}
            >
              Resume
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
        <div className="rounded-lg border border-border bg-[var(--surface-panel)] p-5 lg:col-span-6">
          <Tabs value={activeTab} onValueChange={setSelectedTab}>
            <TabsList className="w-full">
              <TabsTrigger value="create">Create Room</TabsTrigger>
              <TabsTrigger value="join">Join Room</TabsTrigger>
            </TabsList>

            <TabsContent value="create" className="pt-3">
              <CreateRoomForm
                playerName={playerName}
                runWithWakeup={runWithWakeupModal}
                capacityFull={capacityFull}
                activeCount={browser?.activeCount}
                maxRooms={browser?.maxRooms}
                onCapacityReached={() => void refreshRooms(false)}
              />
            </TabsContent>

            <TabsContent value="join" className="pt-3">
              <JoinRoomForm
                key={initialJoinCode || "manual"}
                initialRoomId={initialJoinCode}
                playerName={playerName}
                runWithWakeup={runWithWakeupModal}
              />
            </TabsContent>
          </Tabs>
        </div>

        <div className="lg:col-span-6">
          <RoomBrowser
            browser={browser}
            loading={browserLoading}
            waking={browserWaking}
            error={browserError}
            savedSessions={savedSessions}
            busyRoomId={busyRoomId}
            defaultPlayerName={playerName}
            hideCallsignOverride={Boolean(playerName)}
            clockOffsetMs={clockOffsetMs}
            onRefresh={() => void refreshRooms(true)}
            onJoinRoom={(roomId, name) =>
              void handleJoinFromBrowser(roomId, name)
            }
            onCloseRoom={(session) => void handleCloseFromBrowser(session)}
            onSpectateRoom={(roomId, name) =>
              void handleSpectateFromBrowser(roomId, name)
            }
          />
        </div>
      </div>
    </div>
  );
}
