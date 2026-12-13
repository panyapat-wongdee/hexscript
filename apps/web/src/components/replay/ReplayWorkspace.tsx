"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Code2,
  Crown,
  Download,
  Film,
  History,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
  Puzzle,
  ScrollText,
  Share2,
  SkipBack,
  SkipForward,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { HexBoard } from "@/components/game/HexBoard";
import { ActionFeed } from "@/components/game/ActionFeed";
import { CockpitTabs } from "@/components/game/CockpitTabs";
import { TileInspector } from "@/components/game/TileInspector";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { RangeSlider } from "@/components/ui/range-slider";
import { ViewportNotice } from "@/components/ui/viewport-notice";
import { fetchRoomReplay, HexScriptApiError } from "@/lib/api";
import { sanitizeUserErrorMessage } from "@/lib/errorMessages";
import { loadSeatSession } from "@/lib/storage";
import {
  buildReplayFrameAtCursor,
  decodeReplayFromHashAsync,
  deleteMatchReplay,
  encodeReplayToHashAsync,
  getReplayStorageKey,
  isValidReplay,
  loadMatchReplayHistory,
  saveMatchReplay,
  type HexScriptReplayV1,
} from "@/lib/replay";
import { cn } from "@/lib/utils";

const REPLAYS_PER_PAGE = 10;

const SPEED_DELAY_MS: Record<"X1" | "X2" | "X4", number> = {
  X1: 350,
  X2: 175,
  X4: 80,
};

const WIN_REASON_LABELS: Record<string, string> = {
  CITY_CENTER_DESTROYED: "City Center Destroyed",
  TERRITORY_CONTROL: "Territory Control",
  TURN_LIMIT: "Turn Limit",
  SURRENDER: "Surrender",
  DISCONNECT_FORFEIT: "Disconnect Forfeit",
};

function formatWinReason(reason: string): string {
  return WIN_REASON_LABELS[reason] ?? reason;
}

function resolveReplayPlayerName(
  replay: HexScriptReplayV1,
  seatIndex: number
): string {
  return (
    replay.players
      .find((p) => p.seatIndex === seatIndex)
      ?.displayName?.trim() || `Seat ${seatIndex + 1}`
  );
}

function readStoredSplitPct(key: string, fallback: number): number {
  try {
    const saved = window.localStorage?.getItem(key);
    if (saved) {
      const parsed = Number.parseInt(saved, 10);
      if (Number.isFinite(parsed)) {
        return Math.min(75, Math.max(35, parsed));
      }
    }
  } catch {
    // ignore storage errors
  }
  return fallback;
}

function writeStoredSplitPct(key: string, pct: number): void {
  try {
    window.localStorage?.setItem(key, String(pct));
  } catch {
    // ignore storage errors
  }
}

const emptySubscribe = () => () => {};

function useIsClient(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
}

export function ReplayWorkspace({ initialRoomId }: { initialRoomId?: string | null }) {
  const isClient = useIsClient();
  const [history, setHistory] = useState<HexScriptReplayV1[]>([]);
  const [page, setPage] = useState(1);
  const [activeReplay, setActiveReplay] = useState<HexScriptReplayV1 | null>(null);
  const historyRef = useRef<HexScriptReplayV1[]>([]);
  const [cursor, setCursor] = useState<number>(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<"X1" | "X2" | "X4">("X1");
  const [selectedTile, setSelectedTile] = useState<{ row: number; col: number } | null>(null);
  const [statusMessage, setStatusMessage] = useState<{
    text: string;
    tone: "info" | "success" | "error";
  } | null>(null);
  const [rightTab, setRightTab] = useState<"log" | "scripts">("log");
  const [panelHidden, setPanelHidden] = useState(false);
  const [leftPanePctOverride, setLeftPanePctOverride] = useState<number | null>(null);
  const leftPanePct =
    leftPanePctOverride ??
    (isClient ? readStoredSplitPct("hexscript.replay.splitPct", 62) : 62);
  const setLeftPanePct = (nextOrUpdater: number | ((prev: number) => number)) => {
    setLeftPanePctOverride((prev) => {
      const current =
        prev ?? (isClient ? readStoredSplitPct("hexscript.replay.splitPct", 62) : 62);
      const next =
        typeof nextOrUpdater === "function" ? nextOrUpdater(current) : nextOrUpdater;
      const clamped = Math.min(75, Math.max(35, next));
      writeStoredSplitPct("hexscript.replay.splitPct", clamped);
      return clamped;
    });
  };
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
    };
  }, []);

  const handleSplitPointerDown = (
    event: React.PointerEvent<HTMLDivElement>
  ) => {
    const container = splitContainerRef.current;
    if (!container) return;
    event.preventDefault();
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0) return;
    dragCleanupRef.current?.();
    setIsDraggingSplit(true);
    const updateFromClientX = (clientX: number) => {
      const pct = ((clientX - rect.left) / rect.width) * 100;
      setLeftPanePct(Math.min(75, Math.max(35, Math.round(pct))));
    };
    const onPointerMove = (moveEvent: PointerEvent) => {
      updateFromClientX(moveEvent.clientX);
    };
    const cleanup = () => {
      setIsDraggingSplit(false);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", cleanup);
      window.removeEventListener("pointercancel", cleanup);
      dragCleanupRef.current = null;
    };
    dragCleanupRef.current = cleanup;
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", cleanup);
    window.addEventListener("pointercancel", cleanup);
  };

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      const hashReplay =
        typeof window !== "undefined" && window.location.hash
          ? await decodeReplayFromHashAsync(window.location.hash)
          : null;
      if (controller.signal.aborted) return;
      if (hashReplay) {
        const next = saveMatchReplay(hashReplay);
        setHistory(next);
        setActiveReplay(hashReplay);
        setCursor(0);
        setPlaying(false);
        setSelectedTile(null);
        setRightTab("log");
        return;
      }
      const loaded = loadMatchReplayHistory();
      setHistory(loaded);
      if (initialRoomId) {
        const matched =
          loaded.find((r) => r.roomId.toUpperCase() === initialRoomId.toUpperCase()) ??
          null;
        if (matched) {
          setActiveReplay(matched);
          setCursor(0);
          return;
        }
        try {
          const seatSession = loadSeatSession(initialRoomId);
          const fetched = await fetchRoomReplay(
            initialRoomId,
            controller.signal,
            seatSession?.seatToken
          );
          if (controller.signal.aborted) return;
          const next = saveMatchReplay(fetched);
          setHistory(next);
          setActiveReplay(fetched);
          setCursor(0);
        } catch (err) {
          if (!controller.signal.aborted) {
            if (err instanceof HexScriptApiError && err.status !== 404) {
              setStatusMessage({
                text: sanitizeUserErrorMessage(err, "Failed to load replay."),
                tone: "error",
              });
            } else {
              setStatusMessage({
                text: `Replay for room ${initialRoomId} is not in local history and has expired from server memory.`,
                tone: "error",
              });
            }
          }
        }
      }
    })();
    return () => {
      controller.abort();
    };
  }, [initialRoomId]);

  useEffect(() => {
    historyRef.current = history;
  }, [history]);

  useEffect(() => {
    function handlePopState() {
      if (typeof window === "undefined") return;
      const path = window.location.pathname;
      if (path === "/replay" || path === "/replay/") {
        if (!window.location.hash) {
          setPlaying(false);
          setActiveReplay(null);
        }
        return;
      }
      const match = /^\/replay\/([^/]+)$/.exec(path);
      if (match) {
        let code = match[1];
        try {
          code = decodeURIComponent(code);
        } catch {
          // keep raw
        }
        const normalized = code.trim().toUpperCase();
        const found =
          historyRef.current.find((r) => r.roomId.toUpperCase() === normalized) ?? null;
        if (found) {
          setPlaying(false);
          setActiveReplay(found);
          setCursor(0);
          setSelectedTile(null);
          setRightTab("log");
        }
      }
    }
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  useEffect(() => {
    function handleHashChange() {
      if (!window.location.hash) return;
      void decodeReplayFromHashAsync(window.location.hash).then((hashReplay) => {
        if (!hashReplay) return;
        const next = saveMatchReplay(hashReplay);
        setHistory(next);
        setActiveReplay(hashReplay);
        setCursor(0);
        setPlaying(false);
        setSelectedTile(null);
        setRightTab("log");
      });
    }
    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, []);

  useEffect(() => {
    if (!activeReplay) return;
    function handleKeyDown(e: KeyboardEvent) {
      const target = e.target;
      if (
        target instanceof Element &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.tagName === "BUTTON" ||
          target.tagName === "A" ||
          (target instanceof HTMLElement && target.isContentEditable) ||
          Boolean(target.closest('[role="button"]')))
      ) {
        return;
      }
      if (e.key === " ") {
        e.preventDefault();
        if (!activeReplay || activeReplay.events.length === 0) {
          return;
        }
        if (!playing && cursor >= activeReplay.events.length) {
          setCursor(0);
          setPlaying(true);
        } else {
          setPlaying((p) => !p);
        }
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setPlaying(false);
        setCursor((c) => Math.max(0, c - 1));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setPlaying(false);
        setCursor((c) => Math.min(activeReplay?.events.length ?? 0, c + 1));
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeReplay, cursor, playing]);

  useEffect(() => {
    if (!playing || !activeReplay) return;
    if (cursor >= activeReplay.events.length) {
      const stopTimer = setTimeout(() => setPlaying(false), 0);
      return () => clearTimeout(stopTimer);
    }
    const timer = setTimeout(() => {
      const next = Math.min(activeReplay.events.length, cursor + 1);
      setCursor(next);
      if (next >= activeReplay.events.length) {
        setPlaying(false);
      }
    }, SPEED_DELAY_MS[speed]);
    return () => clearTimeout(timer);
  }, [playing, cursor, activeReplay, speed]);

  const frame = useMemo(
    () =>
      activeReplay
        ? buildReplayFrameAtCursor(activeReplay, cursor)
        : { tiles: [], players: [] },
    [activeReplay, cursor]
  );

  const MAX_REPLAY_FEED_EVENTS = 300;
  const visibleEvents = useMemo(() => {
    if (!activeReplay) return [];
    const start = Math.max(0, cursor - MAX_REPLAY_FEED_EVENTS);
    return activeReplay.events.slice(start, cursor);
  }, [activeReplay, cursor]);

  const highlightedCoord = useMemo(() => {
    if (!activeReplay || cursor <= 0) return null;
    const ev = activeReplay.events[cursor - 1];
    return ev && ev.row !== null && ev.col !== null
      ? { row: ev.row, col: ev.col }
      : null;
  }, [activeReplay, cursor]);

  function handleExportJson(target: HexScriptReplayV1 | null = activeReplay) {
    if (!target) return;
    const blob = new Blob([JSON.stringify(target, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `hexscript-replay-${target.roomId}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function handleCopyShareLink(target: HexScriptReplayV1 | null = activeReplay) {
    if (!target) return;
    if (
      typeof navigator === "undefined" ||
      typeof navigator.clipboard?.writeText !== "function"
    ) {
      setStatusMessage({
        text: "Clipboard is unavailable in this browser context.",
        tone: "error",
      });
      return;
    }
    try {
      const hash = await encodeReplayToHashAsync(target);
      const url = `${window.location.origin}/replay${hash}`;
      await navigator.clipboard.writeText(url);
      setStatusMessage({
        text: "Copied shareable replay link to clipboard!",
        tone: "success",
      });
    } catch (err) {
      setStatusMessage({
        text: err instanceof Error ? err.message : "Failed to encode share link.",
        tone: "error",
      });
    }
  }

  function handleImportFile(event: React.ChangeEvent<HTMLInputElement>) {
    const input = event.target;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setStatusMessage({
        text: "Replay file exceeds 2 MB limit.",
        tone: "error",
      });
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => {
      setStatusMessage({ text: "Failed to read replay file.", tone: "error" });
    };
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as unknown;
        if (!isValidReplay(parsed)) {
          setStatusMessage({
            text: "Invalid replay JSON file.",
            tone: "error",
          });
          return;
        }
        const next = saveMatchReplay(parsed);
        setHistory(next);
        setActiveReplay(parsed);
        setCursor(0);
        setPlaying(false);
        setSelectedTile(null);
        setRightTab("log");
        if (typeof window !== "undefined") {
          const targetPath = `/replay/${encodeURIComponent(parsed.roomId)}`;
          if (window.location.pathname !== targetPath) {
            try {
              window.history.pushState(null, "", targetPath);
            } catch {
              // ignore history errors
            }
          }
        }
        setStatusMessage({
          text: `Imported replay ${parsed.roomId}`,
          tone: "success",
        });
      } catch {
        setStatusMessage({
          text: "Failed to parse replay JSON.",
          tone: "error",
        });
      }
    };
    reader.readAsText(file);
  }

  const hasFinalPlans = Boolean(
    activeReplay?.finalPlans && Object.keys(activeReplay.finalPlans).length > 0
  );
  const effectiveRightTab =
    rightTab === "scripts" && !hasFinalPlans ? "log" : rightTab;

  function openReplay(item: HexScriptReplayV1) {
    setActiveReplay(item);
    setCursor(0);
    setPlaying(false);
    setSelectedTile(null);
    setRightTab("log");
    if (typeof window !== "undefined") {
      const targetPath = `/replay/${encodeURIComponent(item.roomId)}`;
      if (window.location.pathname !== targetPath) {
        try {
          window.history.pushState(null, "", targetPath);
        } catch {
          // ignore history errors
        }
      }
    }
  }

  function returnToLibrary() {
    setPlaying(false);
    setActiveReplay(null);
    if (typeof window !== "undefined") {
      if (window.location.pathname !== "/replay" || window.location.hash) {
        try {
          window.history.pushState(null, "", "/replay");
        } catch {
          // ignore history errors
        }
      }
    }
  }

  const totalPages = Math.max(1, Math.ceil(history.length / REPLAYS_PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const paginatedHistory = useMemo(() => {
    const start = (safePage - 1) * REPLAYS_PER_PAGE;
    return history.slice(start, start + REPLAYS_PER_PAGE);
  }, [history, safePage]);

  if (!activeReplay) {
    const startItem = history.length === 0 ? 0 : (safePage - 1) * REPLAYS_PER_PAGE + 1;
    const endItem = Math.min(history.length, safePage * REPLAYS_PER_PAGE);
    return (
      <div className="min-h-dvh bg-[var(--surface-canvas)]">
        <input
          ref={fileInputRef}
          type="file"
          accept="application/json"
          className="sr-only"
          onChange={handleImportFile}
        />
        <main
          id="main-content"
          className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6"
          data-testid="replay-library"
        >
          <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <Link
                href="/"
                aria-label="HexScript Lobby"
                title="HexScript Lobby"
                className="shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/icon.svg"
                  alt=""
                  aria-hidden="true"
                  width={36}
                  height={36}
                  className="h-9 w-9 rounded-md border border-border bg-[var(--surface-panel)] p-0.5"
                />
              </Link>
              <div className="min-w-0">
                <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight text-foreground sm:text-2xl">
                  <Film className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                  <span className="truncate">Match Replay Theater</span>
                </h1>
                <p className="truncate text-xs text-muted-foreground">
                  Review saved matches turn by turn, inspect final scripts, or import exported JSON replays.
                </p>
              </div>
            </div>

            <nav aria-label="Replay navigation" className="flex shrink-0 flex-wrap items-center gap-2">
              <Link
                href="/puzzles"
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                <Puzzle className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                Puzzles
              </Link>
              <Link
                href="/how-to-play"
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                <BookOpen className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                How to Play
              </Link>
              <Link
                href="/"
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Back to Lobby
              </Link>
            </nav>
          </header>

          {statusMessage && (
            <div
              className={cn(
                "flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs",
                statusMessage.tone === "error"
                  ? "border-destructive/50 bg-destructive/15 text-destructive-foreground"
                  : statusMessage.tone === "success"
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                    : "border-border bg-[var(--surface-panel)] text-muted-foreground"
              )}
            >
              <span role="status" aria-live="polite">
                {statusMessage.text}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="h-6 w-6 shrink-0"
                aria-label="Dismiss status message"
                onClick={() => setStatusMessage(null)}
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </div>
          )}

          <section
            aria-label="Saved replays"
            className="flex flex-col gap-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-[var(--surface-panel)] px-4 py-3">
              <div className="flex items-center gap-2.5">
                <History className="h-4 w-4 text-primary" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-foreground">
                  Saved Replays
                </h2>
                <Badge
                  variant="outline"
                  className="font-mono text-xs tabular-nums text-muted-foreground"
                >
                  {history.length}/20 saved
                </Badge>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                Import Replay JSON
              </Button>
            </div>

            {history.length === 0 ? (
              <div className="flex min-h-[320px] flex-col items-center justify-center gap-4 rounded-lg border border-dashed border-border bg-[var(--surface-panel)] p-8 text-center">
                <div className="flex h-11 w-11 items-center justify-center rounded-md border border-border bg-[var(--surface-elevated)] text-primary">
                  <History className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="max-w-sm space-y-1">
                  <p className="text-sm font-semibold text-foreground">
                    No Match Replays Saved Yet
                  </p>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Complete a match against the Bot or another player to cache its replay locally, or use Import Replay JSON above.
                  </p>
                </div>
              </div>
            ) : (
              <>
                <div className="grid gap-3 md:grid-cols-2">
                  {paginatedHistory.map((item) => {
                    const itemKey = getReplayStorageKey(item);
                    const winnerName =
                      item.winnerSeat != null
                        ? item.players.find((p) => p.seatIndex === item.winnerSeat)
                            ?.displayName?.trim() || `Seat ${item.winnerSeat + 1}`
                        : null;
                    return (
                      <div
                        key={itemKey}
                        data-testid={`replay-card-${item.roomId}`}
                        className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-[var(--surface-panel)] p-4"
                      >
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge
                                variant="outline"
                                className="font-mono text-xs tracking-wider"
                              >
                                {item.roomId}
                              </Badge>
                              <Badge variant="secondary" className="text-[11px]">
                                {item.mode === "ONE_PLAYER_BOT" ? "1P vs Bot" : "2P Online"}
                              </Badge>
                              {item.truncated && (
                                <Badge
                                  variant="outline"
                                  className="border-amber-500/40 bg-amber-500/10 text-[10px] text-amber-200"
                                >
                                  Truncated
                                </Badge>
                              )}
                            </div>
                            <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                              {item.config.rows}×{item.config.cols} · {item.events.length} events
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                            {winnerName && (
                              <span className="inline-flex items-center gap-1 font-medium text-foreground">
                                <Crown className="h-3 w-3 text-amber-400" aria-hidden="true" />
                                {winnerName}
                              </span>
                            )}
                            {item.winReason && (
                              <span>· {formatWinReason(item.winReason)}</span>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5">
                          <div className="flex items-center gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => handleExportJson(item)}
                              aria-label={`Export ${item.roomId} JSON`}
                              title="Export JSON"
                            >
                              <Download className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => void handleCopyShareLink(item)}
                              aria-label={`Copy share link for ${item.roomId}`}
                              title="Copy Share Link"
                            >
                              <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              className="text-muted-foreground hover:text-rose-300"
                              onClick={() => {
                                const next = deleteMatchReplay(itemKey);
                                setHistory(next);
                              }}
                              aria-label={`Delete replay ${item.roomId}`}
                              title="Delete replay"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                          </div>

                          <Button
                            type="button"
                            size="sm"
                            onClick={() => openReplay(item)}
                          >
                            <Play className="h-3.5 w-3.5" aria-hidden="true" />
                            Watch Replay
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {totalPages > 1 && (
                  <div
                    data-testid="replay-pagination"
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-[var(--surface-panel)] px-4 py-2.5 text-xs"
                  >
                    <span className="font-mono tabular-nums text-muted-foreground">
                      Showing {startItem}–{endItem} of {history.length} replays
                    </span>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={safePage <= 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                      >
                        <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                        Previous
                      </Button>
                      <span className="font-mono tabular-nums text-foreground">
                        Page {safePage} / {totalPages}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={safePage >= totalPages}
                        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      >
                        Next
                        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
        </main>
      </div>
    );
  }

  return (
    <main id="main-content" className="bg-[var(--surface-canvas)]">
      <h1 className="sr-only">Match Replay Theater</h1>

      <ViewportNotice title="Match Replay" />

      <div className="hidden h-dvh flex-col overflow-hidden bg-[var(--surface-canvas)] md:flex">
        <header className="sticky top-0 z-30 flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border bg-[var(--surface-panel)] px-3">
          <div className="flex min-w-0 items-center gap-2">
            <Link
              href="/"
              aria-label="Back to Lobby"
              title="Back to Lobby"
              className={cn(
                buttonVariants({ variant: "ghost", size: "icon-sm" }),
                "px-0"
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
            </Link>

            <span className="h-4 w-px bg-border" aria-hidden="true" />

            <Button
              type="button"
              variant="ghost"
              size="toolbar"
              className="gap-1 px-2 text-muted-foreground hover:text-foreground"
              onClick={returnToLibrary}
              aria-label="All Replays"
              title="Back to Replay Library"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Replays
            </Button>

            <span className="h-4 w-px bg-border" aria-hidden="true" />

            <div
              data-testid="replay-history-selector"
              className="inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded border border-border/80 bg-[var(--surface-elevated)] px-2.5 text-xs font-medium"
            >
              <span className="font-mono text-foreground">{activeReplay.roomId}</span>
              <span className="text-muted-foreground">
                · {activeReplay.mode === "ONE_PLAYER_BOT" ? "1P vs Bot" : "2P Online"}
              </span>
            </div>

            {activeReplay.winnerSeat != null && (
              <Badge
                variant="secondary"
                className="h-6 shrink-0 gap-1.5 whitespace-nowrap px-2.5 text-xs font-medium"
              >
                <Crown className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
                Winner: {resolveReplayPlayerName(activeReplay, activeReplay.winnerSeat)}
              </Badge>
            )}
            {activeReplay?.winReason && (
              <span className="hidden truncate text-xs text-muted-foreground lg:inline">
                {formatWinReason(activeReplay.winReason)}
              </span>
            )}
            {activeReplay?.truncated === true && (
              <Badge
                variant="outline"
                data-testid="replay-truncated-badge"
                className="h-6 shrink-0 border-amber-500/40 bg-amber-500/10 px-2 text-xs text-amber-200"
                title="This match exceeded the server replay event cap; later events were omitted."
              >
                Truncated
              </Badge>
            )}
          </div>

          <div className="flex items-center gap-1">
            <label
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded border border-border/80 bg-[var(--surface-elevated)] hover:bg-accent focus-within:ring-2 focus-within:ring-ring [@media(pointer:coarse)]:min-h-8 [@media(pointer:coarse)]:min-w-8"
              title="Import Replay JSON"
              aria-label="Import JSON"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="sr-only">Import JSON</span>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json"
                className="sr-only"
                onChange={handleImportFile}
              />
            </label>
            {activeReplay && (
              <>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => handleExportJson(activeReplay)}
                  aria-label="Export JSON"
                  title="Export JSON"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => void handleCopyShareLink(activeReplay)}
                  aria-label="Copy Share Link"
                  title="Copy Share Link"
                >
                  <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </>
            )}
            <Button
              type="button"
              variant={panelHidden ? "secondary" : "ghost"}
              size={panelHidden ? "toolbar" : "icon-sm"}
              className={panelHidden ? "gap-1 px-2" : undefined}
              aria-label={panelHidden ? "Show Inspector" : "Hide Inspector"}
              aria-pressed={panelHidden}
              title={panelHidden ? "Show log & scripts panel" : "Hide log & scripts panel (Full Grid)"}
              onClick={() => setPanelHidden((prev) => !prev)}
            >
              {panelHidden ? (
                <>
                  <PanelRightOpen className="h-3.5 w-3.5" aria-hidden="true" />
                  Show Panel
                </>
              ) : (
                <PanelRightClose className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </Button>
          </div>
        </header>

        {statusMessage && (
          <div
            className={cn(
              "flex shrink-0 items-center justify-between gap-2 border-b px-3 py-1.5 text-xs",
              statusMessage.tone === "error"
                ? "border-destructive/50 bg-destructive/15 text-destructive-foreground"
                : statusMessage.tone === "success"
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                  : "border-border bg-[var(--surface-panel)] text-muted-foreground"
            )}
          >
            <span role="status" aria-live="polite">
              {statusMessage.text}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="h-6 w-6 shrink-0"
              aria-label="Dismiss status message"
              onClick={() => setStatusMessage(null)}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </div>
        )}

        {activeReplay?.truncated === true &&
          cursor === activeReplay.events.length && (
            <div
              role="status"
              data-testid="replay-truncated-end-banner"
              className="flex shrink-0 items-center gap-2 border-b border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-200"
            >
              <AlertTriangle
                className="h-3.5 w-3.5 shrink-0 text-amber-400"
                aria-hidden="true"
              />
              <span>
                Reached server replay event cap ({activeReplay.events.length} events). Later turns were omitted.
              </span>
            </div>
          )}

        <div
          ref={splitContainerRef}
          className="flex min-h-0 flex-1 overflow-hidden"
        >
          <div
            style={!panelHidden ? { width: `${leftPanePct}%` } : undefined}
            className={cn(
              "flex min-w-0 flex-col",
              !isDraggingSplit && "transition-[width] duration-150",
              panelHidden ? "w-full" : "shrink-0"
            )}
          >
            <div className="relative min-h-0 flex-1 overflow-hidden">
              <HexBoard
                key={activeReplay.roomId}
                rows={activeReplay.config.rows}
                cols={activeReplay.config.cols}
                tiles={frame.tiles}
                players={frame.players}
                viewerSeat={-1}
                activeSeatIndex={
                  cursor > 0
                    ? (activeReplay.events[cursor - 1]?.seatIndex ?? 0)
                    : 0
                }
                selectedTile={selectedTile}
                onSelectTile={setSelectedTile}
                highlightedTile={highlightedCoord}
                floatingBottomLeft={
                  <TileInspector
                    variant="floating"
                    selectedTile={selectedTile}
                    tiles={frame.tiles}
                    players={frame.players}
                    viewerSeat={-1}
                    onClose={() => setSelectedTile(null)}
                  />
                }
              />
            </div>

            <div className="flex h-12 shrink-0 items-center gap-3 border-t border-border bg-[var(--surface-panel)] px-3">
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => {
                    setPlaying(false);
                    setCursor(0);
                  }}
                  aria-label="Jump to start"
                  title="Jump to start"
                >
                  <SkipBack className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => {
                    setPlaying(false);
                    setCursor((c) => Math.max(0, c - 1));
                  }}
                  aria-label="Step back"
                  title="Step back (←)"
                >
                  <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
                <Button
                  variant="default"
                  size="icon-sm"
                  disabled={activeReplay.events.length === 0}
                  aria-label={playing ? "Pause" : "Play"}
                  title={playing ? "Pause (Space)" : "Play (Space)"}
                  onClick={() => {
                    if (activeReplay.events.length === 0) return;
                    if (!playing && cursor >= activeReplay.events.length) {
                      setCursor(0);
                    }
                    setPlaying((p) => !p);
                  }}
                >
                  {playing ? (
                    <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => {
                    setPlaying(false);
                    setCursor((c) =>
                      Math.min(activeReplay.events.length, c + 1)
                    );
                  }}
                  aria-label="Step forward"
                  title="Step forward (→)"
                >
                  <ChevronRight
                    className="h-3.5 w-3.5"
                    aria-hidden="true"
                  />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => {
                    setPlaying(false);
                    setCursor(activeReplay.events.length);
                  }}
                  aria-label="Jump to end"
                  title="Jump to end"
                >
                  <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </div>

              <RangeSlider
                min={0}
                max={activeReplay.events.length}
                value={cursor}
                aria-label="Replay timeline"
                aria-valuetext={`Event ${cursor} of ${activeReplay.events.length}`}
                onChange={(e) => {
                  setPlaying(false);
                  setCursor(Number(e.target.value));
                }}
                className="h-2 flex-1"
              />

              <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
                {cursor}/{activeReplay.events.length}
              </span>

              <div
                className="inline-flex items-center gap-0.5 rounded border border-border bg-[var(--surface-canvas)] p-0.5"
                role="group"
                aria-label="Playback speed"
              >
                {(["X1", "X2", "X4"] as const).map((sp) => (
                  <Button
                    key={sp}
                    type="button"
                    variant={speed === sp ? "default" : "ghost"}
                    size="toolbar"
                    aria-pressed={speed === sp}
                    aria-label={sp}
                    className={cn(
                      "h-6 px-2 font-mono text-[11px] tabular-nums",
                      speed !== sp && "text-muted-foreground"
                    )}
                    onClick={() => setSpeed(sp)}
                  >
                    {sp === "X1" ? "1×" : sp === "X2" ? "2×" : "4×"}
                  </Button>
                ))}
              </div>
            </div>
          </div>

          {!panelHidden && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize workspace panes"
              aria-valuemin={35}
              aria-valuemax={75}
              aria-valuenow={leftPanePct}
              tabIndex={0}
              title="Drag to resize · Double-click to reset"
              onPointerDown={handleSplitPointerDown}
              onDoubleClick={() => setLeftPanePct(62)}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft") {
                  e.preventDefault();
                  setLeftPanePct((p) => Math.max(35, p - 3));
                } else if (e.key === "ArrowRight") {
                  e.preventDefault();
                  setLeftPanePct((p) => Math.min(75, p + 3));
                }
              }}
              className="w-1 shrink-0 cursor-col-resize bg-border/80 transition-colors hover:bg-primary/60 focus-visible:bg-primary focus-visible:outline-none"
            />
          )}

          <div
            className={cn(
              "flex min-w-0 flex-1 flex-col bg-[var(--surface-panel)]",
              panelHidden && "hidden"
            )}
          >
            <CockpitTabs
              ariaLabel="Replay tools"
              idPrefix="replay"
              tabs={[
                {
                  id: "log",
                  label: "Log",
                  badge: cursor,
                  icon: <ScrollText className="h-3.5 w-3.5 text-primary" aria-hidden="true" />,
                },
                {
                  id: "scripts",
                  label: "Scripts",
                  disabled: !hasFinalPlans,
                  icon: <Code2 className="h-3.5 w-3.5 text-primary" aria-hidden="true" />,
                },
              ]}
              activeTab={effectiveRightTab}
              onSelectTab={(id) => setRightTab(id)}
            />

            {effectiveRightTab === "log" && (
              <div
                id="replay-panel-log"
                role="tabpanel"
                aria-labelledby="replay-tab-log"
                className="flex min-h-0 flex-1 flex-col overflow-hidden"
              >
                {cursor > MAX_REPLAY_FEED_EVENTS && (
                  <div className="shrink-0 border-b border-border/70 bg-secondary/40 px-3 py-1 font-mono text-[11px] text-muted-foreground">
                    Showing latest {MAX_REPLAY_FEED_EVENTS} of {cursor} events
                  </div>
                )}
                <ActionFeed
                  borderless={true}
                  events={visibleEvents}
                  players={frame.players}
                  viewerSeat={-1}
                  onFocusTile={setSelectedTile}
                />
              </div>
            )}

            {effectiveRightTab === "scripts" && activeReplay?.finalPlans && (
              <div
                id="replay-panel-scripts"
                role="tabpanel"
                aria-labelledby="replay-tab-scripts"
                className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3"
              >
                {Object.entries(activeReplay.finalPlans).map(
                  ([seatKey, script]) => {
                    const seatIndex = Number(seatKey);
                    const seatNum = seatIndex + 1;
                    const playerName = resolveReplayPlayerName(
                      activeReplay,
                      seatIndex
                    );
                    const heading =
                      playerName === `Seat ${seatNum}`
                        ? `Seat ${seatNum} Final Script`
                        : `${playerName} (Seat ${seatNum}) · Final Script`;
                    return (
                      <div
                        key={seatKey}
                        className="rounded-md border border-border bg-[var(--surface-canvas)] p-2.5"
                      >
                        <div className="mb-1.5 text-xs font-semibold text-muted-foreground">
                          {heading}
                        </div>
                        <pre className="overflow-auto whitespace-pre-wrap font-mono text-[11px] text-foreground">
                          {script || "(empty)"}
                        </pre>
                      </div>
                    );
                  }
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
