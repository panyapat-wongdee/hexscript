"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  Pause,
  Play,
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
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { RangeSlider } from "@/components/ui/range-slider";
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
  const [showFinalPlans, setShowFinalPlans] = useState(false);
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);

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
        setShowFinalPlans(false);
        return;
      }
      const loaded = loadMatchReplayHistory();
      setHistory(loaded);
      if (initialRoomId) {
        const matched = loaded.find((r) => r.roomId.toUpperCase() === initialRoomId.toUpperCase()) ?? null;
        if (matched) {
          setActiveReplay(matched);
          setCursor(0);
          return;
        }
        try {
          const seatSession = loadSeatSession(initialRoomId);
          const fetched = await fetchRoomReplay(initialRoomId, controller.signal, seatSession?.seatToken);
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
        setShowFinalPlans(false);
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
    () => (activeReplay ? buildReplayFrameAtCursor(activeReplay, cursor) : { tiles: [], players: [] }),
    [activeReplay, cursor]
  );

  const visibleEvents = useMemo(
    () => (activeReplay ? activeReplay.events.slice(0, cursor) : []),
    [activeReplay, cursor]
  );

  const highlightedCoord = useMemo(() => {
    if (!activeReplay || cursor <= 0) return null;
    const ev = activeReplay.events[cursor - 1];
    return ev && ev.row !== null && ev.col !== null ? { row: ev.row, col: ev.col } : null;
  }, [activeReplay, cursor]);

  function handleExportJson() {
    if (!activeReplay) return;
    const blob = new Blob([JSON.stringify(activeReplay, null, 2)], { type: "application/json" });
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
      setStatusMessage({ text: "Replay file exceeds 2 MB limit.", tone: "error" });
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
          setStatusMessage({ text: "Invalid replay JSON file.", tone: "error" });
          return;
        }
        const next = saveMatchReplay(parsed);
        setHistory(next);
        setActiveReplay(parsed);
        setCursor(0);
        setPlaying(false);
        setSelectedTile(null);
        setShowFinalPlans(false);
        setStatusMessage({ text: `Imported replay ${parsed.roomId}`, tone: "success" });
      } catch {
        setStatusMessage({ text: "Failed to parse replay JSON.", tone: "error" });
      }
    };
    reader.readAsText(file);
  }

  return (
    <div className="hex-tactical-bg min-h-dvh">
      <main id="main-content" className="mx-auto flex min-h-dvh max-w-7xl flex-col gap-4 p-4 sm:px-6">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border/80 pb-3">
          <div className="flex items-center gap-3">
            <Link href="/" className={buttonVariants({ variant: "outline", size: "sm" })}>
              <ArrowLeft className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              Lobby
            </Link>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/icon.svg"
              alt=""
              aria-hidden="true"
              width={24}
              height={24}
              className="h-6 w-6 shrink-0 rounded-md"
            />
            <h1 className="text-xl font-bold tracking-tight sm:text-2xl">
              Match Replay Theater
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border bg-card px-3 text-xs font-medium hover:bg-muted focus-within:ring-2 focus-within:ring-ring">
              <Upload className="h-3.5 w-3.5" />
              Import JSON
              <input type="file" accept="application/json" className="sr-only" onChange={handleImportFile} />
            </label>
            {activeReplay && (
              <>
                <Button variant="outline" size="sm" onClick={handleExportJson}>
                  <Download className="mr-1.5 h-3.5 w-3.5" />
                  Export JSON
                </Button>
                <Button variant="outline" size="sm" onClick={handleCopyShareLink}>
                  <Share2 className="mr-1.5 h-3.5 w-3.5" />
                  Copy Share Link
                </Button>
              </>
            )}
          </div>
        </header>

        {statusMessage && (
          <div
            className={`flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs ${
              statusMessage.tone === "error"
                ? "border-destructive/50 bg-destructive/15 text-destructive-foreground"
                : statusMessage.tone === "success"
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                  : "border-border bg-card/90 text-muted-foreground"
            }`}
          >
            <span role="status" aria-live="polite">
              {statusMessage.text}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7 shrink-0"
              aria-label="Dismiss status message"
              onClick={() => setStatusMessage(null)}
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[260px_1fr_320px] lg:items-start">
          <Card className="border-border/70 bg-card/95">
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-sm tabular-nums">
                  Local Match History ({history.length}/20)
                </CardTitle>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 px-2 text-xs lg:hidden"
                  aria-expanded={mobileHistoryOpen}
                  onClick={() => setMobileHistoryOpen((open) => !open)}
                >
                  {mobileHistoryOpen ? (
                    <>
                      Hide
                      <ChevronUp className="ml-1 h-3.5 w-3.5" />
                    </>
                  ) : (
                    <>
                      Show
                      <ChevronDown className="ml-1 h-3.5 w-3.5" />
                    </>
                  )}
                </Button>
              </div>
            </CardHeader>
            <CardContent
              className={`space-y-1.5 ${mobileHistoryOpen ? "block" : "hidden lg:block"}`}
            >
              {history.length === 0 && (
                <p className="text-xs text-muted-foreground">No cached replays yet. Finish a match or import a JSON file.</p>
              )}
              {history.map((item) => {
                const itemKey = getReplayStorageKey(item);
                const isSelected =
                  activeReplay !== null && getReplayStorageKey(activeReplay) === itemKey;
                return (
                <div
                  key={itemKey}
                  className={`flex items-center justify-between rounded-md border px-2.5 py-1.5 text-xs ${
                    isSelected ? "border-primary bg-primary/10" : "border-border/60"
                  }`}
                >
                  <button
                    type="button"
                    className="flex-1 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => {
                      setActiveReplay(item);
                      setCursor(0);
                      setPlaying(false);
                      setSelectedTile(null);
                      setShowFinalPlans(false);
                      setMobileHistoryOpen(false);
                    }}
                  >
                    <div className="font-mono font-semibold">{item.roomId}</div>
                    <div className="text-[11px] tabular-nums text-muted-foreground">
                      {item.mode === "ONE_PLAYER_BOT" ? "1P vs Bot" : "2P Online"} · {item.events.length} events
                    </div>
                  </button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    aria-label={`Delete replay ${item.roomId}`}
                    onClick={() => {
                      const next = deleteMatchReplay(itemKey);
                      setHistory(next);
                      if (isSelected) {
                        setActiveReplay(next[0] ?? null);
                        setCursor(0);
                        setPlaying(false);
                        setSelectedTile(null);
                        setShowFinalPlans(false);
                      }
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
                );
              })}
            </CardContent>
          </Card>

          <div className="flex min-w-0 flex-col gap-3">
            {activeReplay ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-card/90 px-3 py-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold">{activeReplay.roomId}</span>
                    <Badge variant="outline">
                      {activeReplay.mode === "ONE_PLAYER_BOT" ? "1P vs Bot" : "2P Online"}
                    </Badge>
                    {activeReplay.winnerSeat != null && (
                      <Badge variant="secondary">
                        Winner: Seat {activeReplay.winnerSeat + 1}
                      </Badge>
                    )}
                    {activeReplay.winReason && (
                      <span className="text-muted-foreground">
                        {formatWinReason(activeReplay.winReason)}
                      </span>
                    )}
                    {activeReplay.truncated === true && (
                      <Badge
                        variant="outline"
                        data-testid="replay-truncated-badge"
                        className="border-amber-500/40 bg-amber-500/10 text-[11px] text-amber-200"
                        title="This match exceeded the server replay event cap; later events were omitted."
                      >
                        Truncated (event cap reached)
                      </Badge>
                    )}
                  </div>
                  {activeReplay.finalPlans && Object.keys(activeReplay.finalPlans).length > 0 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 px-2.5 text-xs"
                      aria-expanded={showFinalPlans}
                      onClick={() => setShowFinalPlans((s) => !s)}
                    >
                      {showFinalPlans ? "Hide Final Scripts" : "Show Final Scripts"}
                    </Button>
                  )}
                </div>
                {activeReplay.truncated === true && cursor === activeReplay.events.length && (
                  <div
                    role="status"
                    data-testid="replay-truncated-end-banner"
                    className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
                  >
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                    <span>
                      Reached the server replay event cap ({activeReplay.events.length} recorded events). Later turns in this match were omitted from the replay log.
                    </span>
                  </div>
                )}
                {showFinalPlans && activeReplay.finalPlans && (
                  <div className="grid grid-cols-1 gap-2 rounded-lg border border-border/70 bg-card/90 p-3 md:grid-cols-2">
                    {Object.entries(activeReplay.finalPlans).map(([seatKey, script]) => (
                      <div key={seatKey} className="rounded border border-border/60 bg-background/60 p-2">
                        <div className="mb-1 text-xs font-semibold text-muted-foreground">
                          Seat {Number(seatKey) + 1} Final Script
                        </div>
                        <pre className="max-h-40 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-foreground">
                          {script || "(empty)"}
                        </pre>
                      </div>
                    ))}
                  </div>
                )}
                <div className="h-[clamp(360px,58dvh,640px)] overflow-hidden rounded-lg border border-border/70 bg-card/40 p-2">
                  <HexBoard
                    key={activeReplay.roomId}
                    rows={activeReplay.config.rows}
                    cols={activeReplay.config.cols}
                    tiles={frame.tiles}
                    players={frame.players}
                    viewerSeat={-1}
                    activeSeatIndex={cursor > 0 ? (activeReplay.events[cursor - 1]?.seatIndex ?? 0) : 0}
                    selectedTile={selectedTile}
                    onSelectTile={setSelectedTile}
                    highlightedTile={highlightedCoord}
                    className="h-full"
                  />
                </div>
                <div className="space-y-2 rounded-lg border border-border/70 bg-card/90 px-3 py-2.5">
                  <div className="flex items-center gap-3">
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
                      className="h-2 w-full"
                    />
                    <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
                      {cursor}/{activeReplay.events.length}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => { setPlaying(false); setCursor(0); }} aria-label="Jump to start">
                        <SkipBack className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-8 w-8"
                        onClick={() => { setPlaying(false); setCursor((c) => Math.max(0, c - 1)); }}
                        aria-label="Step back"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="default"
                        size="sm"
                        disabled={activeReplay.events.length === 0}
                        onClick={() => {
                          if (activeReplay.events.length === 0) return;
                          if (!playing && cursor >= activeReplay.events.length) {
                            setCursor(0);
                          }
                          setPlaying((p) => !p);
                        }}
                      >
                        {playing ? <Pause className="mr-1.5 h-3.5 w-3.5" /> : <Play className="mr-1.5 h-3.5 w-3.5" />}
                        {playing ? "Pause" : "Play"}
                      </Button>
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-8 w-8"
                        onClick={() => { setPlaying(false); setCursor((c) => Math.min(activeReplay.events.length, c + 1)); }}
                        aria-label="Step forward"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-8 w-8"
                        onClick={() => { setPlaying(false); setCursor(activeReplay.events.length); }}
                        aria-label="Jump to end"
                      >
                        <SkipForward className="h-4 w-4" />
                      </Button>
                      <div className="flex items-center gap-1" role="group" aria-label="Playback speed">
                        {(["X1", "X2", "X4"] as const).map((sp) => (
                          <Button
                            key={sp}
                            type="button"
                            variant={speed === sp ? "secondary" : "ghost"}
                            size="sm"
                            aria-pressed={speed === sp}
                            className="h-8 px-2.5 font-mono text-xs"
                            onClick={() => setSpeed(sp)}
                          >
                            {sp}
                          </Button>
                        ))}
                      </div>
                    </div>
                    <span className="hidden text-[11px] text-muted-foreground sm:inline">
                      Space Play/Pause · ←/→ Step
                    </span>
                  </div>
                </div>
              </>
            ) : (
              <Card className="flex h-64 items-center justify-center border-border/70 bg-card/95">
                <p className="text-sm text-muted-foreground">Select or import a replay to inspect.</p>
              </Card>
            )}
          </div>

          <div className="flex min-w-0 flex-col gap-3">
            <TileInspector
              selectedTile={selectedTile}
              tiles={frame.tiles}
              players={frame.players}
              viewerSeat={-1}
            />
            <ActionFeed
              events={visibleEvents}
              players={frame.players}
              viewerSeat={-1}
              onFocusTile={setSelectedTile}
            />
          </div>
        </div>
      </main>
    </div>
  );
}
