"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Code2,
  Download,
  Pause,
  Play,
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
import { TileInspector } from "@/components/game/TileInspector";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { RangeSlider } from "@/components/ui/range-slider";
import { ViewportNotice } from "@/components/ui/viewport-notice";
import { fetchRoomReplay, HexScriptApiError } from "@/lib/api";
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

export function ReplayWorkspace({ initialRoomId }: { initialRoomId?: string | null }) {
  const [history, setHistory] = useState<HexScriptReplayV1[]>([]);
  const [activeReplay, setActiveReplay] = useState<HexScriptReplayV1 | null>(null);
  const [cursor, setCursor] = useState<number>(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<"X1" | "X2" | "X4">("X1");
  const [selectedTile, setSelectedTile] = useState<{ row: number; col: number } | null>(null);
  const [statusMessage, setStatusMessage] = useState<{
    text: string;
    tone: "info" | "success" | "error";
  } | null>(null);
  const [rightTab, setRightTab] = useState<"log" | "scripts">("log");
  const [historyMenuOpen, setHistoryMenuOpen] = useState(false);
  const historyMenuRef = useRef<HTMLDivElement | null>(null);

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
              setStatusMessage({ text: err.message, tone: "error" });
            } else {
              setStatusMessage({
                text: `Replay for room ${initialRoomId} is not in local history and has expired from server memory.`,
                tone: "error",
              });
            }
          }
        }
      } else if (loaded[0]) {
        setActiveReplay(loaded[0]);
        setCursor(0);
      }
    })();
    return () => {
      controller.abort();
    };
  }, [initialRoomId]);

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
    if (!historyMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setHistoryMenuOpen(false);
    };
    const onPointerDown = (e: PointerEvent) => {
      if (
        historyMenuRef.current &&
        e.target instanceof Node &&
        !historyMenuRef.current.contains(e.target)
      ) {
        setHistoryMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [historyMenuOpen]);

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

  const visibleEvents = useMemo(
    () => (activeReplay ? activeReplay.events.slice(0, cursor) : []),
    [activeReplay, cursor]
  );

  const highlightedCoord = useMemo(() => {
    if (!activeReplay || cursor <= 0) return null;
    const ev = activeReplay.events[cursor - 1];
    return ev && ev.row !== null && ev.col !== null
      ? { row: ev.row, col: ev.col }
      : null;
  }, [activeReplay, cursor]);

  function handleExportJson() {
    if (!activeReplay) return;
    const blob = new Blob([JSON.stringify(activeReplay, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `hexscript-replay-${activeReplay.roomId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleCopyShareLink() {
    if (!activeReplay) return;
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
      const hash = await encodeReplayToHashAsync(activeReplay);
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
                buttonVariants({ variant: "ghost", size: "icon" }),
                "h-7 w-7 px-0"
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

            <div ref={historyMenuRef} className="relative">
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="replay-history-selector"
                aria-expanded={historyMenuOpen}
                aria-haspopup="listbox"
                onClick={() => setHistoryMenuOpen((prev) => !prev)}
                className="h-7 gap-1.5 border-border/80 bg-[var(--surface-elevated)] px-2.5 text-xs font-medium"
              >
                <span className="font-mono text-foreground">
                  {activeReplay ? activeReplay.roomId : "Select Replay"}
                </span>
                {activeReplay && (
                  <span className="text-muted-foreground">
                    · {activeReplay.mode === "ONE_PLAYER_BOT" ? "1P" : "2P"}
                  </span>
                )}
                <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                  ({history.length}/20)
                </span>
                <ChevronDown
                  className="h-3.5 w-3.5 text-muted-foreground"
                  aria-hidden="true"
                />
              </Button>

              {historyMenuOpen && (
                <div
                  role="listbox"
                  aria-label="Local Match History"
                  className="absolute left-0 top-full z-40 mt-1.5 max-h-[65dvh] w-72 space-y-1 overflow-y-auto rounded-md border border-border bg-[var(--surface-panel)] p-1.5 shadow-2xl"
                >
                  {history.length === 0 ? (
                    <p className="px-2 py-3 text-center text-xs text-muted-foreground">
                      No cached replays yet. Finish a match or import a JSON file.
                    </p>
                  ) : (
                    history.map((item) => {
                      const itemKey = getReplayStorageKey(item);
                      const isSelected =
                        activeReplay !== null &&
                        getReplayStorageKey(activeReplay) === itemKey;
                      return (
                        <div
                          key={itemKey}
                          className={cn(
                            "flex items-center justify-between gap-1 rounded px-2 py-1.5 text-xs",
                            isSelected
                              ? "bg-primary/15 text-foreground"
                              : "hover:bg-[var(--surface-elevated)]"
                          )}
                        >
                          <button
                            type="button"
                            className="flex-1 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            onClick={() => {
                              setActiveReplay(item);
                              setCursor(0);
                              setPlaying(false);
                              setSelectedTile(null);
                              setRightTab("log");
                              setHistoryMenuOpen(false);
                            }}
                          >
                            <div className="font-mono font-semibold">
                              {item.roomId}
                            </div>
                            <div className="text-[11px] tabular-nums text-muted-foreground">
                              {item.mode === "ONE_PLAYER_BOT"
                                ? "1P vs Bot"
                                : "2P Online"}{" "}
                              · {item.events.length} events
                            </div>
                          </button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 shrink-0"
                            aria-label={`Delete replay ${item.roomId}`}
                            onClick={() => {
                              const next = deleteMatchReplay(itemKey);
                              setHistory(next);
                              if (isSelected) {
                                setActiveReplay(next[0] ?? null);
                                setCursor(0);
                                setPlaying(false);
                                setSelectedTile(null);
                                setRightTab("log");
                              }
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            {activeReplay?.winnerSeat != null && (
              <Badge variant="secondary" className="h-5 px-2 text-[10px]">
                Winner: Seat {activeReplay.winnerSeat + 1}
              </Badge>
            )}
            {activeReplay?.winReason && (
              <span className="hidden text-xs text-muted-foreground lg:inline">
                {formatWinReason(activeReplay.winReason)}
              </span>
            )}
            {activeReplay?.truncated === true && (
              <Badge
                variant="outline"
                data-testid="replay-truncated-badge"
                className="h-5 border-amber-500/40 bg-amber-500/10 px-1.5 text-[10px] text-amber-200"
                title="This match exceeded the server replay event cap; later events were omitted."
              >
                Truncated
              </Badge>
            )}
          </div>

          <div className="flex items-center gap-1">
            <label
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded border border-border/80 bg-[var(--surface-elevated)] hover:bg-accent focus-within:ring-2 focus-within:ring-ring"
              title="Import Replay JSON"
              aria-label="Import JSON"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="sr-only">Import JSON</span>
              <input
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
                  size="icon"
                  className="h-7 w-7"
                  onClick={handleExportJson}
                  aria-label="Export JSON"
                  title="Export JSON"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  onClick={handleCopyShareLink}
                  aria-label="Copy Share Link"
                  title="Copy Share Link"
                >
                  <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </>
            )}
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
              size="icon"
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

        <div className="flex min-h-0 flex-1 overflow-hidden">
          <div className="flex min-w-0 flex-1 flex-col border-r border-border">
            {activeReplay ? (
              <>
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
                      size="icon"
                      className="h-7 w-7"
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
                      size="icon"
                      className="h-7 w-7"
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
                      size="icon"
                      className="h-7 w-7"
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
                      size="icon"
                      className="h-7 w-7"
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
                      size="icon"
                      className="h-7 w-7"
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
                        size="sm"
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
              </>
            ) : (
              <div className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground">
                Select or import a replay to inspect.
              </div>
            )}
          </div>

          <div className="flex w-[320px] shrink-0 flex-col bg-[var(--surface-panel)] lg:w-[380px]">
            <div
              role="tablist"
              aria-label="Replay tools"
              className="flex h-9 shrink-0 items-center gap-1 border-b border-border px-2"
            >
              <button
                id="replay-tab-log"
                type="button"
                role="tab"
                aria-selected={effectiveRightTab === "log"}
                aria-controls="replay-panel-log"
                onClick={() => setRightTab("log")}
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  effectiveRightTab === "log"
                    ? "bg-[var(--surface-elevated)] text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <ScrollText className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                Log
                {visibleEvents.length > 0 && (
                  <span className="rounded bg-[var(--surface-canvas)] px-1 font-mono text-[10px] tabular-nums text-muted-foreground">
                    {visibleEvents.length}
                  </span>
                )}
              </button>
              <button
                id="replay-tab-scripts"
                type="button"
                role="tab"
                aria-selected={effectiveRightTab === "scripts"}
                aria-controls="replay-panel-scripts"
                disabled={!hasFinalPlans}
                onClick={() => setRightTab("scripts")}
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40",
                  effectiveRightTab === "scripts"
                    ? "bg-[var(--surface-elevated)] text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Code2 className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                Scripts
              </button>
            </div>

            {effectiveRightTab === "log" && (
              <div
                id="replay-panel-log"
                role="tabpanel"
                aria-labelledby="replay-tab-log"
                className="flex min-h-0 flex-1 flex-col overflow-hidden"
              >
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
                  ([seatKey, script]) => (
                    <div
                      key={seatKey}
                      className="rounded-md border border-border bg-[var(--surface-canvas)] p-2.5"
                    >
                      <div className="mb-1.5 text-xs font-semibold text-muted-foreground">
                        Seat {Number(seatKey) + 1} Final Script
                      </div>
                      <pre className="overflow-auto whitespace-pre-wrap font-mono text-[11px] text-foreground">
                        {script || "(empty)"}
                      </pre>
                    </div>
                  )
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
