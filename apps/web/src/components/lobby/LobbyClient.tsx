"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Code2,
  Cpu,
  EyeOff,
  History,
  Trash2,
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CreateRoomForm } from "@/components/lobby/CreateRoomForm";
import { JoinRoomForm } from "@/components/lobby/JoinRoomForm";
import { RoomBrowser } from "@/components/lobby/RoomBrowser";
import { ServerWakeupOverlay } from "@/components/lobby/ServerWakeupOverlay";
import { closeRoom, fetchRooms, HexScriptApiError, joinRoom, normalizeRoomId } from "@/lib/api";
import {
  clearSeatSession,
  listSavedRooms,
  loadLastSeatSession,
  saveSeatSession,
  type SeatSession,
} from "@/lib/storage";
import { cn } from "@/lib/utils";
import { executeWithServerWakeup } from "@/lib/wakeup";
import type { RoomBrowserResponse } from "@/types/hexscript";

const FEATURE_HIGHLIGHTS = [
  {
    icon: Cpu,
    title: "Custom AST Engine",
    description:
      "Write procedural HexScript plans parsed and executed deterministically by the server.",
  },
  {
    icon: EyeOff,
    title: "True Fog-of-War",
    description:
      "2P Online matches project only owned and adjacent tiles, redacting hidden moves.",
  },
  {
    icon: Code2,
    title: "Live Monaco Diagnostics",
    description:
      "Validate syntax inline and revise strategies between turns with instant error markers.",
  },
] as const;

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

  const [browser, setBrowser] = useState<RoomBrowserResponse | null>(null);
  const [browserLoading, setBrowserLoading] = useState(true);
  const [browserWaking, setBrowserWaking] = useState(false);
  const [browserError, setBrowserError] = useState<string | null>(null);
  const [busyRoomId, setBusyRoomId] = useState<string | null>(null);

  const [wakeupOpen, setWakeupOpen] = useState(false);
  const [wakeupElapsedMs, setWakeupElapsedMs] = useState(0);
  const wakeupAbortRef = useRef<AbortController | null>(null);

  const initialJoinCode = isClient ? readJoinCodeFromUrl() : "";
  const activeTab = selectedTab ?? (initialJoinCode ? "join" : "create");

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

  const refreshRooms = useCallback(
    async (withModal: boolean) => {
      setBrowserLoading(true);
      setBrowserError(null);
      try {
        const data = withModal
          ? await runWithWakeupModal((signal) => fetchRooms(signal))
          : await fetchRooms();
        setBrowser(data);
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
    [runWithWakeupModal]
  );

  useEffect(() => {
    const controller = new AbortController();

    void executeWithServerWakeup(() => fetchRooms(controller.signal), {
      signal: controller.signal,
      onWakeStart: () => setBrowserWaking(true),
      onWakeFinish: () => setBrowserWaking(false),
    })
      .then((data) => {
        if (!controller.signal.aborted) {
          setBrowserError(null);
          setBrowser(data);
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
  }, []);

  function handleClearRecent() {
    if (!recentSession) {
      return;
    }
    clearSeatSession(recentSession.roomId);
    setStorageVersion((prev) => prev + 1);
  }

  async function handleJoinFromBrowser(roomId: string, playerName: string) {
    setBusyRoomId(roomId);
    setBrowserError(null);
    const trimmedName = playerName.trim() || "Commander 2";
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

  const capacityFull =
    browser !== null && browser.activeCount >= browser.maxRooms;

  return (
    <div className="space-y-8">
      <ServerWakeupOverlay
        open={wakeupOpen}
        elapsedMs={wakeupElapsedMs}
        onCancel={() => wakeupAbortRef.current?.abort()}
      />

      {recentSession && (
        <Card className="border-primary/40 bg-card/90 backdrop-blur-sm">
          <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 rounded-lg border border-primary/30 bg-primary/10 p-2 text-primary">
                <History className="h-4 w-4" />
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-foreground">
                    Resume Recent Match
                  </span>
                  <Badge variant="outline" className="font-mono">
                    {recentSession.roomId}
                  </Badge>
                  <Badge variant="secondary">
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
                  (Seat {recentSession.seatIndex + 1})
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 self-end sm:self-center">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleClearRecent}
                aria-label="Clear saved match"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear
              </Button>
              <Link
                href={`/play/${recentSession.roomId}`}
                className={cn(buttonVariants({ size: "sm" }))}
              >
                Resume
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
        <div className="lg:col-span-6">
          <Card className="border-border/90 bg-card/90 shadow-lg backdrop-blur-sm">
            <CardHeader className="pb-4">
              <CardTitle>Command Lobby</CardTitle>
              <CardDescription>
                Launch a solo bot skirmish or create/join an online Fog-of-War
                duel.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Tabs value={activeTab} onValueChange={setSelectedTab}>
                <TabsList className="w-full">
                  <TabsTrigger value="create">Create Room</TabsTrigger>
                  <TabsTrigger value="join">Join Room</TabsTrigger>
                </TabsList>

                <TabsContent value="create" className="pt-2">
                  <CreateRoomForm
                    runWithWakeup={runWithWakeupModal}
                    capacityFull={capacityFull}
                    activeCount={browser?.activeCount}
                    maxRooms={browser?.maxRooms}
                    onCapacityReached={() => void refreshRooms(false)}
                  />
                </TabsContent>

                <TabsContent value="join" className="pt-2">
                  <JoinRoomForm
                    key={initialJoinCode || "manual"}
                    initialRoomId={initialJoinCode}
                    runWithWakeup={runWithWakeupModal}
                  />
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>
        </div>

        <div className="lg:col-span-6">
          <RoomBrowser
            browser={browser}
            loading={browserLoading}
            waking={browserWaking}
            error={browserError}
            savedSessions={savedSessions}
            busyRoomId={busyRoomId}
            defaultPlayerName="Commander 2"
            onRefresh={() => void refreshRooms(true)}
            onJoinRoom={(roomId, playerName) =>
              void handleJoinFromBrowser(roomId, playerName)
            }
            onCloseRoom={(session) => void handleCloseFromBrowser(session)}
          />
        </div>
      </div>

      <section
        aria-label="Key Capabilities"
        className="grid gap-4 md:grid-cols-3"
      >
        {FEATURE_HIGHLIGHTS.map((feature) => {
          const Icon = feature.icon;
          return (
            <Card key={feature.title} className="bg-card/75 backdrop-blur-xs">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <Icon className="h-4 w-4 text-primary" />
                  {feature.title}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {feature.description}
                </p>
              </CardContent>
            </Card>
          );
        })}
      </section>
    </div>
  );
}
