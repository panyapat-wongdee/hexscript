"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, BookOpen, Code2, Eye, Info, Loader2, RefreshCw, ScrollText, WifiOff, X } from "lucide-react";
import type { StoreApi, UseBoundStore } from "zustand";
import { ActionFeed } from "@/components/game/ActionFeed";
import { CockpitTabs } from "@/components/game/CockpitTabs";
import { type BoardVfxEffect, HexBoard } from "@/components/game/HexBoard";
import { HexScriptCheatSheet } from "@/components/game/HexScriptCheatSheet";
import { HexScriptEditor } from "@/components/game/HexScriptEditor";
import { MatchHeader } from "@/components/game/MatchHeader";
import { PlaybackControls } from "@/components/game/PlaybackControls";
import { PlayerHudCards } from "@/components/game/PlayerHudCards";
import {
  GameOverOverlay,
  JoinRoomGate,
  WaitingOpponentBanner,
} from "@/components/game/RoomOverlays";
import { TileInspector } from "@/components/game/TileInspector";
import { ServerWakeupOverlay } from "@/components/lobby/ServerWakeupOverlay";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ViewportNotice } from "@/components/ui/viewport-notice";
import {
  closeRoom,
  continueVsBot,
  fetchRoomReplay,
  fillLobbyWithBot,
  HexScriptApiError,
  leaveSpectate,
  normalizeRoomId,
  rematchRoom,
  resignRoom,
} from "@/lib/api";
import { formatErrorBanner } from "@/lib/errorMessages";
import {
  getSfxVolume,
  playSfxCue,
  playTurnReady,
  playUrgentTick,
  resumeSfxContext,
  setSfxVolume,
} from "@/lib/sound";
import {
  simulateTurnPreview,
  type TurnSimulationResult,
} from "@/lib/turnSimulator";
import {
  clearSeatSession,
  loadSeatSession,
  loadSfxMuted,
  saveSeatSession,
  saveSfxMuted,
  type SeatSession,
} from "@/lib/storage";
import { saveMatchReplay } from "@/lib/replay";
import { cn } from "@/lib/utils";
import type { StompConnectionStatus } from "@/lib/stompClient";
import {
  type ErrorBanner,
  type GameStore,
  type TileCoord,
  useGameStore,
} from "@/stores/gameStore";
import type {
  BotDifficulty,
  EmoteEvent,
  EmoteType,
  RoomViewResponse,
  SyntaxDiagnostic,
  TurnEventView,
} from "@/types/hexscript";

function sameEvent(a: TurnEventView, b: TurnEventView): boolean {
  if (a.seq !== undefined && b.seq !== undefined) {
    return a.seq === b.seq;
  }
  return (
    a.turn === b.turn &&
    a.seatIndex === b.seatIndex &&
    a.type === b.type &&
    a.message === b.message &&
    a.row === b.row &&
    a.col === b.col &&
    a.redacted === b.redacted
  );
}

function computeAppendedEvents(
  prev: TurnEventView[],
  next: TurnEventView[]
): TurnEventView[] {
  if (next.length === 0) {
    return [];
  }
  if (prev.length === 0) {
    return next;
  }
  const maxOverlap = Math.min(prev.length, next.length);
  for (let k = maxOverlap; k >= 1; k -= 1) {
    let matched = true;
    for (let i = 0; i < k; i += 1) {
      if (!sameEvent(prev[prev.length - k + i]!, next[i]!)) {
        matched = false;
        break;
      }
    }
    if (matched) {
      return next.slice(k);
    }
  }
  return next;
}

function isSkippedOrNonDamagingAction(event: TurnEventView): boolean {
  return (
    /\bskipped\b/i.test(event.message) ||
    /\bblocked\b/i.test(event.message) ||
    /missed off-grid/i.test(event.message) ||
    /^Shot neutral tile\b/i.test(event.message)
  );
}

function extractAmountLabel(event: TurnEventView): string | undefined {
  if (event.type === "SHOOT") {
    const match = event.message.match(/^Shot\s+\(\d+,\s*\d+\)\s+for\s+(\d+)/i);
    return match ? `-${match[1]}` : undefined;
  }
  if (event.type === "INVEST") {
    const match = event.message.match(/^Invested\s+(\d+)/i);
    return match ? `+$${match[1]}` : undefined;
  }
  if (event.type === "COLLECT") {
    const match = event.message.match(/^Collected\s+(\d+)/i);
    return match ? `+${match[1]}` : undefined;
  }
  return undefined;
}

export interface PlayWorkspaceProps {
  roomId: string;
  store?: UseBoundStore<StoreApi<GameStore>>;
  skipLocalMonacoBootstrap?: boolean;
  onRoomClosed?: () => void;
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

interface RoomContentProps {
  room: RoomViewResponse;
  seatToken?: string | null;
  connectionStatus: StompConnectionStatus;
  fatalSessionError: boolean;
  errorBanner: ErrorBanner | null;
  draftPlan: string;
  isDirty: boolean;
  submittingPlan: boolean;
  validating: boolean;
  editorDiagnostics: SyntaxDiagnostic[];
  selectedTile: TileCoord | null;
  highlightedTile: TileCoord | null;
  focusRequest?: { row: number; col: number; seq: number } | null;
  skipLocalMonacoBootstrap: boolean;
  closingRoom: boolean;
  resigning: boolean;
  leavingSpectate: boolean;
  convertingToBot: boolean;
  continuingVsBot: boolean;
  rematching: boolean;
  sfxMuted: boolean;
  sfxVolume: number;
  followAction: boolean;
  vfxEffects: BoardVfxEffect[];
  activeEmote: EmoteEvent | null;
  clockOffsetMs?: number;
  onToggleSfx: () => void;
  onChangeSfxVolume: (volume: number) => void;
  onToggleFollowAction: (next: boolean) => void;
  onSyncRoom: () => void;
  onReconnect?: () => void;
  onCloseRoom?: () => void;
  onResign?: () => void;
  onLeaveSpectate?: () => void;
  onRematch?: () => void;
  onContinueVsBot?: (difficulty: BotDifficulty) => void;
  onSendEmote?: (emote: EmoteType) => void;
  onConvertToBot?: (difficulty: BotDifficulty) => void;
  onClearError: () => void;
  onResetInvalidSession?: () => void;
  onSelectTile: (coord: TileCoord | null) => void;
  onFocusTile: (coord: TileCoord) => void;
  onExecuteTurn: () => void;
  onSetAutoPlay: (enabled: boolean) => void;
  onSetPlayback: (
    paused: boolean | null,
    speed: RoomViewResponse["speed"] | null
  ) => void;
  onStepPlayback: () => void;
  onChangeDraft: (script: string) => void;
  onValidateDraft: () => void;
  onSubmitPlan: () => void;
}

function subscribeDesktopOrTablet(onStoreChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const mq = window.matchMedia("(min-width: 768px)");
  mq.addEventListener("change", onStoreChange);
  return () => mq.removeEventListener("change", onStoreChange);
}

function getDesktopOrTabletSnapshot(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return true;
  }
  return window.matchMedia("(min-width: 768px)").matches;
}

function getDesktopOrTabletServerSnapshot(): boolean {
  return false;
}

function RoomContent({
  room,
  seatToken,
  connectionStatus,
  fatalSessionError,
  errorBanner,
  draftPlan,
  isDirty,
  submittingPlan,
  validating,
  editorDiagnostics,
  selectedTile,
  highlightedTile,
  focusRequest,
  skipLocalMonacoBootstrap,
  closingRoom,
  resigning,
  leavingSpectate,
  convertingToBot,
  continuingVsBot,
  rematching,
  sfxMuted,
  sfxVolume,
  followAction,
  vfxEffects,
  activeEmote,
  clockOffsetMs = 0,
  onToggleSfx,
  onChangeSfxVolume,
  onToggleFollowAction,
  onSyncRoom,
  onReconnect,
  onCloseRoom,
  onResign,
  onLeaveSpectate,
  onRematch,
  onContinueVsBot,
  onSendEmote,
  onConvertToBot,
  onClearError,
  onResetInvalidSession,
  onSelectTile,
  onFocusTile,
  onExecuteTurn,
  onSetAutoPlay,
  onSetPlayback,
  onStepPlayback,
  onChangeDraft,
  onValidateDraft,
  onSubmitPlan,
}: RoomContentProps) {
  const [gameOverDismissedKey, setGameOverDismissedKey] = useState<string | null>(
    null
  );
  const [prevPhaseForDismiss, setPrevPhaseForDismiss] = useState(room.phase);
  if (prevPhaseForDismiss !== room.phase) {
    setPrevPhaseForDismiss(room.phase);
    if (room.phase !== "GAME_OVER" && gameOverDismissedKey !== null) {
      setGameOverDismissedKey(null);
    }
  }
  const [rightTab, setRightTab] = useState<"code" | "log" | "ref">(
    room.viewerSeat < 0 ? "log" : "code"
  );
  const [editorExpanded, setEditorExpanded] = useState(false);
  const isClient = useIsClient();
  const [ideHidden, setIdeHidden] = useState(false);
  const [leftPanePctOverride, setLeftPanePctOverride] = useState<number | null>(null);
  const leftPanePct =
    leftPanePctOverride ??
    (isClient ? readStoredSplitPct("hexscript.cockpit.splitPct", 58) : 58);
  const setLeftPanePct = (nextOrUpdater: number | ((prev: number) => number)) => {
    setLeftPanePctOverride((prev) => {
      const current =
        prev ?? (isClient ? readStoredSplitPct("hexscript.cockpit.splitPct", 58) : 58);
      const next =
        typeof nextOrUpdater === "function" ? nextOrUpdater(current) : nextOrUpdater;
      const clamped = Math.min(75, Math.max(35, next));
      writeStoredSplitPct("hexscript.cockpit.splitPct", clamped);
      return clamped;
    });
  };
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const [spaceDirtyGuardOpen, setSpaceDirtyGuardOpen] = useState(false);
  const isSpaceDirtyEligible =
    isDirty &&
    room.phase === "REVISION" &&
    room.activeSeatIndex === room.viewerSeat;
  const [prevSpaceDirtyEligible, setPrevSpaceDirtyEligible] = useState(isSpaceDirtyEligible);
  if (prevSpaceDirtyEligible !== isSpaceDirtyEligible) {
    setPrevSpaceDirtyEligible(isSpaceDirtyEligible);
    if (!isSpaceDirtyEligible) {
      setSpaceDirtyGuardOpen(false);
    }
  }
  const [urgentTimerAnnouncement, setUrgentTimerAnnouncement] = useState("");
  const lastAnnouncedThresholdRef = useRef<number | null>(null);
  const [simulationState, setSimulationState] = useState<{
    draft: string;
    phase: string;
    realTurn: number;
    totalTurn: number;
    activeSeatIndex: number;
    myPlan: string;
    viewerBudget: number | null;
    centerRow: number | null;
    centerCol: number | null;
    seed: number;
    result: TurnSimulationResult;
  } | null>(null);
  const [simRandomSeed, setSimRandomSeed] = useState(0);
  const currentGameOverKey = `${room.roomId}:${room.realTurn}:${room.winnerSeat ?? "draw"}`;
  const savedReplayKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (room.phase !== "GAME_OVER") {
      savedReplayKeyRef.current = null;
      return;
    }
    if (room.forfeitedByDisconnect) {
      return;
    }
    if (savedReplayKeyRef.current === currentGameOverKey) {
      return;
    }
    savedReplayKeyRef.current = currentGameOverKey;
    const controller = new AbortController();
    void fetchRoomReplay(room.roomId, controller.signal, seatToken ?? undefined)
      .then((replay) => {
        if (!controller.signal.aborted) {
          saveMatchReplay(replay);
        }
      })
      .catch(() => {
        // Ignore if replay endpoint unavailable in unit mocks or expired
      });
    return () => {
      controller.abort();
    };
  }, [room.phase, room.roomId, room.forfeitedByDisconnect, currentGameOverKey, seatToken]);
  const gameOverDismissed = gameOverDismissedKey === currentGameOverKey;

  const isSpectator = room.viewerSeat < 0;
  const viewerPlayer = isSpectator
    ? undefined
    : room.players.find((player) => player.seatIndex === room.viewerSeat);

  const activeSimulationPreview =
    simulationState &&
    room.phase !== "EXECUTING" &&
    room.phase !== "GAME_OVER" &&
    simulationState.draft === draftPlan &&
    simulationState.phase === room.phase &&
    simulationState.realTurn === room.realTurn &&
    simulationState.totalTurn === room.totalTurn &&
    simulationState.activeSeatIndex === room.activeSeatIndex &&
    simulationState.myPlan === room.myPlan &&
    simulationState.viewerBudget === (viewerPlayer?.budget ?? null) &&
    simulationState.centerRow === (viewerPlayer?.cityCenterRow ?? null) &&
    simulationState.centerCol === (viewerPlayer?.cityCenterCol ?? null) &&
    simulationState.seed === simRandomSeed
      ? simulationState.result
      : null;

  const runSimulation = (seed: number) => {
    const result = simulateTurnPreview({
      room,
      script: draftPlan,
      isDirtyDraft: isDirty,
      randomSeedValue: seed,
    });
    setSimulationState({
      draft: draftPlan,
      phase: room.phase,
      realTurn: room.realTurn,
      totalTurn: room.totalTurn,
      activeSeatIndex: room.activeSeatIndex,
      myPlan: room.myPlan,
      viewerBudget: viewerPlayer?.budget ?? null,
      centerRow: viewerPlayer?.cityCenterRow ?? null,
      centerCol: viewerPlayer?.cityCenterCol ?? null,
      seed,
      result,
    });
    return result;
  };

  const handleSimulate = () => {
    return runSimulation(simRandomSeed);
  };

  const handleChangeSimRandomSeed = (nextSeed: number) => {
    setSimRandomSeed(nextSeed);
    if (activeSimulationPreview !== null) {
      runSimulation(nextSeed);
    }
  };

  const crewTile =
    viewerPlayer &&
    viewerPlayer.crewRow !== null &&
    viewerPlayer.crewCol !== null
      ? room.tiles.find(
          (t) =>
            t.row === viewerPlayer.crewRow && t.col === viewerPlayer.crewCol
        )
      : undefined;

  const centerTile =
    viewerPlayer &&
    viewerPlayer.cityCenterRow !== null &&
    viewerPlayer.cityCenterCol !== null
      ? room.tiles.find(
          (t) =>
            t.row === viewerPlayer.cityCenterRow &&
            t.col === viewerPlayer.cityCenterCol
        )
      : undefined;

  const canSubmitPlan =
    room.phase === "INIT_PLANNING"
      ? Boolean(viewerPlayer?.joined && !viewerPlayer?.defeated)
      : room.phase === "REVISION"
        ? room.activeSeatIndex === room.viewerSeat
        : false;

  const canControlPlayback =
    !isSpectator &&
    room.phase === "EXECUTING" &&
    (room.mode === "ONE_PLAYER_BOT" ||
      room.activeSeatIndex === room.viewerSeat);

  const canPause =
    canControlPlayback &&
    !(room.mode === "TWO_PLAYER_ONLINE" && !room.config.unlimitedTimers);

  const effectiveRightTab = isSpectator && rightTab === "code" ? "log" : rightTab;
  const rightTabItems = isSpectator
    ? ([
        { id: "log", label: "Log" },
        { id: "ref", label: "Ref" },
      ] as const)
    : ([
        { id: "code", label: "Code" },
        { id: "log", label: "Log" },
        { id: "ref", label: "Ref" },
      ] as const);

  const recentScriptError = (() => {
    for (let i = room.recentEvents.length - 1; i >= 0; i -= 1) {
      const ev = room.recentEvents[i]!;
      if (
        ev.type === "SCRIPT_ERROR" &&
        ev.seatIndex === room.viewerSeat &&
        ev.turn === room.realTurn
      ) {
        return `Turn ${ev.turn}: ${ev.message}`;
      }
    }
    return null;
  })();

  const handleInsertSnippet = (snippet: string) => {
    if (isSpectator || room.phase === "GAME_OVER") {
      return;
    }
    const prefix = draftPlan.trim().length === 0 ? "" : draftPlan.endsWith("\n") ? "" : "\n";
    onChangeDraft(`${draftPlan}${prefix}${snippet}`);
    setRightTab("code");
  };

  const politeAnnouncement = `Room ${room.roomId}. Phase ${room.phase.replaceAll("_", " ")}. Real turn ${room.realTurn}. Connection ${connectionStatus}.`;

  useEffect(() => {
    if (
      room.unlimitedTimers ||
      room.phaseDeadlineEpochMs === null ||
      room.phase === "GAME_OVER"
    ) {
      lastAnnouncedThresholdRef.current = null;
      return;
    }
    const deadlineMs = room.phaseDeadlineEpochMs;
    const interval = setInterval(() => {
      const remainingSec = Math.ceil((deadlineMs - (Date.now() + clockOffsetMs)) / 1000);
      if (remainingSec <= 5 && remainingSec > 0 && lastAnnouncedThresholdRef.current !== 5) {
        lastAnnouncedThresholdRef.current = 5;
        setUrgentTimerAnnouncement("5 seconds remaining in turn.");
      } else if (
        remainingSec <= 15 &&
        remainingSec > 5 &&
        lastAnnouncedThresholdRef.current !== 15
      ) {
        lastAnnouncedThresholdRef.current = 15;
        setUrgentTimerAnnouncement("15 seconds remaining in turn.");
      } else if (remainingSec > 15) {
        lastAnnouncedThresholdRef.current = null;
      }
    }, 500);
    return () => clearInterval(interval);
  }, [clockOffsetMs, room.phase, room.phaseDeadlineEpochMs, room.unlimitedTimers]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (isSpectator) {
        return;
      }
      const isSpace = event.code === "Space" || event.key === " ";
      const isStepKey = event.key === "n" || event.key === "N";
      if (
        event.repeat ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        (!isSpace && !isStepKey)
      ) {
        return;
      }
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest(
          "input, textarea, select, button, [role='button'], [contenteditable='true'], .monaco-editor"
        )
      ) {
        return;
      }
      if (isStepKey) {
        if (canPause && room.paused) {
          event.preventDefault();
          onStepPlayback();
        }
        return;
      }
      if (room.phase === "REVISION" && room.activeSeatIndex === room.viewerSeat) {
        event.preventDefault();
        if (isDirty) {
          setSpaceDirtyGuardOpen(true);
        } else {
          onExecuteTurn();
        }
      } else if (canPause) {
        event.preventDefault();
        onSetPlayback(!room.paused, null);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    canPause,
    isDirty,
    isSpectator,
    onExecuteTurn,
    onSetPlayback,
    onStepPlayback,
    room.activeSeatIndex,
    room.paused,
    room.phase,
    room.viewerSeat,
  ]);

  const dragCleanupRef = useRef<(() => void) | null>(null);
  const isDesktopOrTablet = useSyncExternalStore(
    subscribeDesktopOrTablet,
    getDesktopOrTabletSnapshot,
    getDesktopOrTabletServerSnapshot
  );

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
    if (!container) {
      return;
    }
    event.preventDefault();
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0) {
      return;
    }
    dragCleanupRef.current?.();
    setIsDraggingSplit(true);
    const updateFromClientX = (clientX: number) => {
      const pct = ((clientX - rect.left) / rect.width) * 100;
      const clamped = Math.min(75, Math.max(35, Math.round(pct)));
      setLeftPanePct(clamped);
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

  return (
    <main
      id="main-content"
      className="bg-[var(--surface-canvas)]"
      data-testid="play-workspace"
    >
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {politeAnnouncement}
      </div>
      <div className="sr-only" aria-live="assertive" aria-atomic="true">
        {urgentTimerAnnouncement}
      </div>

      <ViewportNotice title="Arena" />

      <div className="hidden h-dvh flex-col overflow-hidden bg-[var(--surface-canvas)] md:flex">
        <MatchHeader
          roomId={room.roomId}
          mode={room.mode}
          phase={room.phase}
          viewerSeat={room.viewerSeat}
          spectatorCount={room.spectatorCount ?? 0}
          realTurn={room.realTurn}
          totalTurn={room.totalTurn}
          maxTurns={room.config.maxTurns}
          unlimitedTimers={room.unlimitedTimers}
          phaseDeadlineEpochMs={room.phaseDeadlineEpochMs}
          evictionDeadlineEpochMs={room.evictionDeadlineEpochMs ?? null}
          evictionReason={room.evictionReason ?? null}
          clockOffsetMs={clockOffsetMs}
          connectionStatus={connectionStatus}
          onSyncRoom={onSyncRoom}
          onReconnect={onReconnect}
          onCloseRoom={onCloseRoom}
          closingRoom={closingRoom}
          onResign={onResign}
          resigning={resigning}
          onLeaveSpectate={onLeaveSpectate}
          leavingSpectate={leavingSpectate}
          sfxMuted={sfxMuted}
          onToggleSfx={onToggleSfx}
          sfxVolume={sfxVolume}
          onChangeSfxVolume={onChangeSfxVolume}
          activeEmote={activeEmote}
          onSendEmote={onSendEmote}
          ideHidden={ideHidden}
          onToggleIdeHidden={() => {
            setIdeHidden((prev) => {
              const next = !prev;
              if (next) {
                setEditorExpanded(false);
              }
              return next;
            });
          }}
        />

        {errorBanner && (() => {
          const formatted = formatErrorBanner(errorBanner, { phase: room.phase });
          return (
            <div
              role={formatted.severity === "info" ? "status" : "alert"}
              data-testid="workspace-error-banner"
              className={cn(
                "flex shrink-0 items-center justify-between gap-3 border-b px-3 py-1.5 text-xs",
                formatted.severity === "info"
                  ? "border-border bg-[var(--surface-panel)] text-muted-foreground"
                  : formatted.severity === "warning"
                    ? "border-amber-500/40 bg-amber-500/10 text-amber-100"
                    : "border-destructive/60 bg-destructive/15 text-destructive-foreground"
              )}
            >
              <div className="flex items-center gap-2">
                {formatted.severity === "info" ? (
                  <Info className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                ) : (
                  <AlertTriangle
                    className={cn(
                      "h-3.5 w-3.5 shrink-0",
                      formatted.severity === "warning"
                        ? "text-amber-400"
                        : "text-rose-400"
                    )}
                  />
                )}
                <span>{formatted.message}</span>
              </div>
              <div className="flex items-center gap-2">
                {fatalSessionError && onResetInvalidSession && (
                  <Button
                    type="button"
                    variant="outline"
                    size="toolbar"
                    className="px-2"
                    onClick={onResetInvalidSession}
                  >
                    Clear Local Seat &amp; Rejoin
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={onClearError}
                  aria-label="Dismiss error"
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          );
        })()}

        {room.phase === "LOBBY" && (
          <div className="shrink-0 border-b border-border bg-[var(--surface-panel)] px-3 py-2">
            <WaitingOpponentBanner
              roomId={room.roomId}
              canConvertToBot={
                room.viewerSeat === 0 && room.mode === "TWO_PLAYER_ONLINE"
              }
              convertingToBot={convertingToBot}
              onConvertToBot={onConvertToBot}
            />
          </div>
        )}

        {room.phase === "GAME_OVER" && (
          <GameOverOverlay
            roomId={room.roomId}
            players={room.players}
            winnerSeat={room.winnerSeat}
            viewerSeat={room.viewerSeat}
            dismissed={gameOverDismissed}
            onDismiss={() => setGameOverDismissedKey(currentGameOverKey)}
            onRestore={() => setGameOverDismissedKey(null)}
            onCloseRoom={onCloseRoom}
            closingRoom={closingRoom}
            postMatchStats={room.postMatchStats ?? null}
            revealedPlans={room.revealedPlans ?? null}
            onRematch={onRematch}
            rematching={rematching}
            rematchReady={room.rematchReady}
            mode={room.mode}
            fogOfWar={room.config.fogOfWar}
            forfeitedByDisconnect={room.forfeitedByDisconnect ?? false}
            winReason={room.winReason ?? null}
            canContinueVsBot={room.canContinueVsBot ?? false}
            continuingVsBot={continuingVsBot}
            onContinueVsBot={onContinueVsBot}
            evictionDeadlineEpochMs={room.evictionDeadlineEpochMs ?? null}
            clockOffsetMs={clockOffsetMs}
          />
        )}

        <div
          ref={splitContainerRef}
          className="flex min-h-0 flex-1 overflow-hidden"
        >
          <div
            style={
              !ideHidden && !editorExpanded
                ? { width: `${leftPanePct}%` }
                : undefined
            }
            className={cn(
              "flex min-w-0 flex-col",
              !isDraggingSplit && "transition-[width] duration-150",
              ideHidden
                ? "w-full"
                : editorExpanded
                  ? "w-[35%]"
                  : "shrink-0"
            )}
          >
            <PlayerHudCards
              players={room.players}
              viewerSeat={room.viewerSeat}
              activeSeatIndex={room.activeSeatIndex}
              phase={room.phase}
              clockOffsetMs={clockOffsetMs}
              tiles={room.tiles}
              initCenterDeposit={room.config.initCenterDeposit}
              territoryControlStreak={room.territoryControlStreak}
              territoryControlPercent={room.config.territoryWinPercent}
              onFocusTile={onFocusTile}
            />

            <div className="relative min-h-0 flex-1 overflow-hidden">
              <HexBoard
                rows={room.rows}
                cols={room.cols}
                tiles={room.tiles}
                players={room.players}
                viewerSeat={room.viewerSeat}
                activeSeatIndex={room.activeSeatIndex}
                selectedTile={selectedTile}
                highlightedTile={highlightedTile}
                focusRequest={focusRequest}
                onSelectTile={onSelectTile}
                vfxEffects={vfxEffects}
                playbackSpeed={room.speed}
                simulationPreview={activeSimulationPreview}
                followAction={followAction}
                onToggleFollowAction={onToggleFollowAction}
                floatingBottomLeft={
                  <TileInspector
                    variant="floating"
                    selectedTile={selectedTile}
                    tiles={room.tiles}
                    players={room.players}
                    viewerSeat={room.viewerSeat}
                    onClose={() => onSelectTile(null)}
                  />
                }
              />
            </div>

            {!isSpectator && (
              <PlaybackControls
                mode={room.mode}
                phase={room.phase}
                viewerSeat={room.viewerSeat}
                activeSeatIndex={room.activeSeatIndex}
                paused={room.paused}
                speed={room.speed}
                autoPlay={viewerPlayer?.autoPlay ?? false}
                unlimitedTimers={room.config.unlimitedTimers}
                isDirty={isDirty}
                revCost={room.config.revCost}
                dirtyConfirmOpen={spaceDirtyGuardOpen}
                onDirtyConfirmOpenChange={setSpaceDirtyGuardOpen}
                onRevisePlan={onSubmitPlan}
                onExecuteTurn={onExecuteTurn}
                onSetAutoPlay={onSetAutoPlay}
                onSetPlayback={onSetPlayback}
                onStepPlayback={onStepPlayback}
              />
            )}
          </div>

          {!ideHidden && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize workspace panes"
              aria-valuemin={35}
              aria-valuemax={75}
              aria-valuenow={editorExpanded ? 35 : leftPanePct}
              tabIndex={0}
              title="Drag to resize · Double-click to reset"
              onPointerDown={handleSplitPointerDown}
              onDoubleClick={() => {
                setEditorExpanded(false);
                setLeftPanePct(58);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft") {
                  e.preventDefault();
                  setEditorExpanded(false);
                  setLeftPanePct((p) => Math.max(35, p - 3));
                } else if (e.key === "ArrowRight") {
                  e.preventDefault();
                  setEditorExpanded(false);
                  setLeftPanePct((p) => Math.min(75, p + 3));
                }
              }}
              className="w-1 shrink-0 cursor-col-resize bg-border/80 transition-colors hover:bg-primary/60 focus-visible:bg-primary focus-visible:outline-none"
            />
          )}

          <div
            data-testid="cockpit-right-panel"
            className={cn(
              "flex min-w-0 flex-1 flex-col bg-[var(--surface-panel)]",
              ideHidden && "hidden"
            )}
          >
            <CockpitTabs
              ariaLabel="Workspace tools"
              testId="cockpit-right-tabs"
              idPrefix="cockpit"
              tabs={rightTabItems.map((tab) => ({
                id: tab.id,
                label: tab.label,
                badge: tab.id === "log" ? room.recentEvents.length : undefined,
                icon:
                  tab.id === "code" ? (
                    <Code2 className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  ) : tab.id === "log" ? (
                    <ScrollText className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  ) : (
                    <BookOpen className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  ),
              }))}
              activeTab={effectiveRightTab}
              onSelectTab={(id) => setRightTab(id)}
            />

            {effectiveRightTab === "code" && !isSpectator && (
              <div
                id="cockpit-panel-code"
                role="tabpanel"
                aria-labelledby="cockpit-tab-code"
                className="flex min-h-0 flex-1 flex-col overflow-hidden"
              >
                {isDesktopOrTablet && (
                  <HexScriptEditor
                    value={draftPlan}
                    onChange={onChangeDraft}
                    diagnostics={editorDiagnostics}
                    phase={room.phase}
                    revCost={room.config.revCost}
                    isDirty={isDirty}
                    canSubmit={canSubmitPlan}
                    submitting={submittingPlan}
                    validating={validating}
                    onValidate={onValidateDraft}
                    onSubmitPlan={onSubmitPlan}
                    skipLocalMonacoBootstrap={skipLocalMonacoBootstrap}
                    myVariables={room.myVariables}
                    currentExecutingLine={room.currentExecutingLine}
                    autoPlay={viewerPlayer?.autoPlay ?? false}
                    onPauseAutoPlay={() => onSetAutoPlay(false)}
                    onSimulate={handleSimulate}
                    simulationPreview={activeSimulationPreview}
                    onClearSimulation={() => setSimulationState(null)}
                    onSelectSimStep={(step) => onFocusTile(step.to)}
                    randomSeedValue={simRandomSeed}
                    onChangeRandomSeed={handleChangeSimRandomSeed}
                    recentScriptError={recentScriptError}
                    fillHeight={true}
                    hideCheatSheetButton={true}
                    expanded={editorExpanded}
                    onToggleExpand={() => setEditorExpanded((prev) => !prev)}
                    viewerTelemetry={
                      viewerPlayer
                        ? {
                            budget: viewerPlayer.budget,
                            crewRow: viewerPlayer.crewRow,
                            crewCol: viewerPlayer.crewCol,
                            crewDeposit: crewTile?.deposit ?? null,
                            centerDeposit: centerTile?.deposit ?? null,
                          }
                        : undefined
                    }
                  />
                )}
              </div>
            )}

            {effectiveRightTab === "log" && (
              <div
                id="cockpit-panel-log"
                role="tabpanel"
                aria-labelledby="cockpit-tab-log"
                className="flex min-h-0 flex-1 flex-col overflow-hidden"
              >
                {isSpectator && (
                  <div
                    data-testid="spectator-readonly-panel"
                    className="shrink-0 border-b border-sky-500/30 bg-sky-950/20 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-1.5 font-semibold text-sky-300">
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      Read-Only Spectator View
                    </div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                      {room.mode === "TWO_PLAYER_ONLINE" &&
                      room.config.fogOfWar &&
                      room.phase !== "GAME_OVER" &&
                      !room.allowSpectators
                        ? "Fog of War Active — Full board reveals at Game Over."
                        : room.allowSpectators &&
                            room.config.fogOfWar &&
                            room.phase !== "GAME_OVER"
                          ? "Open Observer — Viewing full un-fogged board. Construction plans and private script internals stay hidden until Game Over."
                          : "Watching live territory, crew positions, and combat telemetry. Construction plans and private script internals stay hidden until Game Over."}
                    </p>
                  </div>
                )}
                <ActionFeed
                  borderless={true}
                  events={room.recentEvents}
                  players={room.players}
                  viewerSeat={room.viewerSeat}
                  onFocusTile={onFocusTile}
                />
              </div>
            )}

            {effectiveRightTab === "ref" && (
              <div
                id="cockpit-panel-ref"
                role="tabpanel"
                aria-labelledby="cockpit-tab-ref"
                className="min-h-0 flex-1 overflow-y-auto p-3"
              >
                <HexScriptCheatSheet
                  readOnly={isSpectator || room.phase === "GAME_OVER"}
                  onInsertSnippet={handleInsertSnippet}
                />
              </div>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}

export function PlayWorkspace({
  roomId,
  store = useGameStore,
  skipLocalMonacoBootstrap = false,
  onRoomClosed,
}: PlayWorkspaceProps) {
  const router = useRouter();
  const normalizedRoomId = normalizeRoomId(roomId);
  const isClient = useIsClient();

  const [joinedSession, setJoinedSession] = useState<SeatSession | null>(null);
  const [clearedSessionEpoch, setClearedSessionEpoch] = useState(0);
  const [closingRoom, setClosingRoom] = useState(false);
  const [resigning, setResigning] = useState(false);
  const [leavingSpectate, setLeavingSpectate] = useState(false);
  const [rematching, setRematching] = useState(false);
  const [closeError, setCloseError] = useState<ErrorBanner | null>(null);
  const [convertingToBot, setConvertingToBot] = useState(false);
  const [continuingVsBot, setContinuingVsBot] = useState(false);
  const [botFillError, setBotFillError] = useState<ErrorBanner | null>(null);
  const [rematchError, setRematchError] = useState<ErrorBanner | null>(null);
  const [sfxMuted, setSfxMuted] = useState<boolean>(() => loadSfxMuted());
  const [sfxVolume, setSfxVolumeState] = useState<number>(() => getSfxVolume());
  const [followAction, setFollowAction] = useState(true);
  const [vfxEffects, setVfxEffects] = useState<BoardVfxEffect[]>([]);
  const [focusRequest, setFocusRequest] = useState<{
    row: number;
    col: number;
    seq: number;
  } | null>(null);
  const focusSeqRef = useRef(0);

  const sfxMutedRef = useRef(sfxMuted);
  const followActionRef = useRef(followAction);
  const prevEventsRef = useRef<TurnEventView[] | null>(null);
  const prevCrewBySeatRef = useRef<Map<number, TileCoord>>(new Map());
  const prevPhaseStateRef = useRef<{ phase: string; activeSeatIndex: number; realTurn: number } | null>(null);
  const lastUrgentSecondRef = useRef<number | null>(null);
  const vfxIdRef = useRef(0);
  const vfxTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const activeRoomIdRef = useRef(normalizedRoomId);
  useEffect(() => {
    activeRoomIdRef.current = normalizedRoomId;
    return () => {
      activeRoomIdRef.current = "";
    };
  }, [normalizedRoomId]);

  useEffect(() => {
    sfxMutedRef.current = sfxMuted;
  }, [sfxMuted]);

  useEffect(() => {
    const unlock = () => resumeSfxContext();
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  useEffect(() => {
    followActionRef.current = followAction;
  }, [followAction]);

  const storedSession =
    isClient && clearedSessionEpoch >= 0
      ? loadSeatSession(normalizedRoomId)
      : null;

  const activeSession =
    joinedSession && joinedSession.roomId === normalizedRoomId
      ? joinedSession
      : storedSession;

  const activeToken = activeSession?.seatToken ?? null;

  const connectionStatus = store((state) => state.connectionStatus);
  const wakingUp = store((state) => state.wakingUp);
  const wakeElapsedMs = store((state) => state.wakeElapsedMs);
  const fatalSessionError = store((state) => state.fatalSessionError);
  const room = store((state) => state.room);
  const clockOffsetMs = store((state) => state.clockOffsetMs);
  const clockOffsetMsRef = useRef(clockOffsetMs);
  useEffect(() => {
    clockOffsetMsRef.current = clockOffsetMs;
  }, [clockOffsetMs]);
  const errorBanner = store((state) => state.errorBanner);
  const draftPlan = store((state) => state.draftPlan);
  const isDirty = store((state) => state.isDirty);
  const submittingPlan = store((state) => state.submittingPlan);
  const validating = store((state) => state.validating);
  const serverDiagnostics = store((state) => state.serverDiagnostics);
  const liveDiagnostics = store((state) => state.liveDiagnostics);
  const selectedTile = store((state) => state.selectedTile);
  const highlightedTile = store((state) => state.highlightedTile);
  const activeEmote = store((state) => state.activeEmote);
  useEffect(() => {
    if (activeEmote) {
      playSfxCue("emote", sfxMutedRef.current);
    }
  }, [activeEmote]);

  const connectRoom = store((state) => state.connectRoom);
  const reconnectRoom = store((state) => state.reconnectRoom);
  const cancelWakeup = store((state) => state.cancelWakeup);
  const disconnectRoom = store((state) => state.disconnectRoom);
  const applySnapshot = store((state) => state.applySnapshot);
  const setDraftPlan = store((state) => state.setDraftPlan);
  const validateDraftPlan = store((state) => state.validateDraftPlan);
  const submitPlan = store((state) => state.submitPlan);
  const executeTurn = store((state) => state.executeTurn);
  const setAutoPlay = store((state) => state.setAutoPlay);
  const setPlayback = store((state) => state.setPlayback);
  const stepPlayback = store((state) => state.stepPlayback);
  const sendEmote = store((state) => state.sendEmote);
  const clearActiveEmote = store((state) => state.clearActiveEmote);
  const syncRoom = store((state) => state.syncRoom);
  const selectTile = store((state) => state.selectTile);
  const highlightTile = store((state) => state.highlightTile);
  const clearError = store((state) => state.clearError);

  useEffect(() => {
    if (!activeToken) {
      return;
    }
    void connectRoom(normalizedRoomId, activeToken);
    return () => {
      disconnectRoom();
    };
  }, [activeToken, connectRoom, disconnectRoom, normalizedRoomId]);

  useEffect(() => {
    if (!activeToken) {
      return;
    }
    function handleAutoRecovery() {
      const state = store.getState();
      if (
        state.fatalSessionError ||
        state.wakingUp ||
        !state.roomId ||
        !state.seatToken
      ) {
        return;
      }
      if (
        state.connectionStatus === "disconnected" ||
        state.connectionStatus === "error"
      ) {
        state.reconnectRoom();
      } else if (state.connectionStatus === "connected") {
        state.syncRoom();
      }
    }
    function handleVisibilityChange() {
      if (document.visibilityState === "visible") {
        handleAutoRecovery();
      }
    }
    window.addEventListener("online", handleAutoRecovery);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.removeEventListener("online", handleAutoRecovery);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [activeToken, store]);

  useEffect(() => {
    const isDeadSpectatorError =
      errorBanner?.code === "ACCESS_DENIED" ||
      errorBanner?.code === "ROOM_NOT_FOUND" ||
      errorBanner?.code === "ROOM_EXPIRED" ||
      errorBanner?.code === "ROOM_CLOSED" ||
      errorBanner?.code === "SERVER_RESTARTING" ||
      (!room && errorBanner?.code === "CONNECTION_ERROR");
    if (
      activeSession &&
      activeSession.seatIndex < 0 &&
      fatalSessionError &&
      isDeadSpectatorError
    ) {
      const timer = setTimeout(() => {
        clearSeatSession(normalizedRoomId);
        setJoinedSession(null);
        setClearedSessionEpoch((n) => n + 1);
        disconnectRoom();
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [
    activeSession,
    disconnectRoom,
    errorBanner?.code,
    fatalSessionError,
    normalizedRoomId,
    room,
  ]);

  useEffect(() => {
    const timers = vfxTimersRef.current;
    const initialRoom = store.getState().room;
    if (initialRoom && prevEventsRef.current === null) {
      prevEventsRef.current = initialRoom.recentEvents;
      const seededCrew = new Map<number, TileCoord>();
      for (const player of initialRoom.players) {
        if (player.crewRow !== null && player.crewCol !== null) {
          seededCrew.set(player.seatIndex, {
            row: player.crewRow,
            col: player.crewCol,
          });
        }
      }
      prevCrewBySeatRef.current = seededCrew;
    }

    const unsubscribe = store.subscribe((nextState) => {
      const nextRoom = nextState.room;
      if (!nextRoom) {
        prevEventsRef.current = null;
        prevCrewBySeatRef.current.clear();
        prevPhaseStateRef.current = null;
        return;
      }

      const prevPhaseState = prevPhaseStateRef.current;
      if (
        prevPhaseState !== null &&
        nextRoom.viewerSeat >= 0 &&
        nextRoom.phase === "REVISION" &&
        nextRoom.activeSeatIndex === nextRoom.viewerSeat &&
        (prevPhaseState.phase !== "REVISION" ||
          prevPhaseState.activeSeatIndex !== nextRoom.viewerSeat ||
          prevPhaseState.realTurn !== nextRoom.realTurn)
      ) {
        playTurnReady(sfxMutedRef.current);
      }
      prevPhaseStateRef.current = {
        phase: nextRoom.phase,
        activeSeatIndex: nextRoom.activeSeatIndex,
        realTurn: nextRoom.realTurn,
      };

      const prevEvents = prevEventsRef.current;
      if (prevEvents === null) {
        prevEventsRef.current = nextRoom.recentEvents;
        const seededCrew = new Map<number, TileCoord>();
        for (const player of nextRoom.players) {
          if (player.crewRow !== null && player.crewCol !== null) {
            seededCrew.set(player.seatIndex, {
              row: player.crewRow,
              col: player.crewCol,
            });
          }
        }
        prevCrewBySeatRef.current = seededCrew;
        return;
      }

      const appended = computeAppendedEvents(prevEvents, nextRoom.recentEvents);
      prevEventsRef.current = nextRoom.recentEvents;

      const addedEffects: BoardVfxEffect[] = [];
      let batchCue: Parameters<typeof playSfxCue>[0] | null = null;
      let batchCuePriority = -1;
      const pickCue = (
        cue: Parameters<typeof playSfxCue>[0],
        priority: number
      ) => {
        if (priority > batchCuePriority) {
          batchCue = cue;
          batchCuePriority = priority;
        }
      };

      for (const ev of appended) {
        if (ev.redacted) {
          continue;
        }
        const skippedAction = isSkippedOrNonDamagingAction(ev);
        if (ev.type === "SHOOT") {
          pickCue(skippedAction ? "blocked" : "shoot", skippedAction ? 1 : 5);
        } else if (ev.type === "INVEST") {
          if (!skippedAction) {
            pickCue("invest", 2);
          }
        } else if (ev.type === "COLLECT") {
          if (!skippedAction) {
            pickCue("collect", 3);
          }
        } else if (ev.type === "RELOCATE") {
          pickCue("relocate", 4);
        } else if (ev.type === "MOVE") {
          pickCue(skippedAction ? "blocked" : "move", 1);
        } else if (ev.type === "DEFEAT") {
          pickCue("defeat", 7);
        } else if (ev.type === "SCRIPT_ERROR") {
          pickCue("error", 6);
        } else if (ev.type === "VICTORY") {
          pickCue(
            nextRoom.viewerSeat < 0 || ev.seatIndex === nextRoom.viewerSeat
              ? "victory"
              : "defeat",
            7
          );
        }

        if (ev.row !== null && ev.col !== null) {
          if (followActionRef.current) {
            highlightTile({ row: ev.row, col: ev.col });
          }
          if (
            !skippedAction &&
            (ev.type === "SHOOT" ||
              ev.type === "INVEST" ||
              ev.type === "COLLECT" ||
              ev.type === "RELOCATE" ||
              ev.type === "DEFEAT" ||
              ev.type === "VICTORY")
          ) {
            const origin =
              prevCrewBySeatRef.current.get(ev.seatIndex) ??
              (() => {
                const actor = nextRoom.players.find(
                  (p) => p.seatIndex === ev.seatIndex
                );
                return actor && actor.crewRow !== null && actor.crewCol !== null
                  ? { row: actor.crewRow, col: actor.crewCol }
                  : undefined;
              })();

            vfxIdRef.current += 1;
            addedEffects.push({
              id: `vfx-${vfxIdRef.current}`,
              kind: ev.type,
              targetRow: ev.row,
              targetCol: ev.col,
              fromRow: origin?.row,
              fromCol: origin?.col,
              label: extractAmountLabel(ev),
            });
          }
        }
      }

      if (batchCue !== null) {
        playSfxCue(batchCue, sfxMutedRef.current);
      }

      const vfxDelayMs =
        nextRoom.speed === "INSTANT"
          ? 0
          : nextRoom.speed === "X4"
            ? 180
            : nextRoom.speed === "X2"
              ? 350
              : 650;
      if (addedEffects.length > 0 && vfxDelayMs > 0) {
        const addedIds = new Set(addedEffects.map((fx) => fx.id));
        setVfxEffects((prev) => [...prev, ...addedEffects]);
        const timerId = setTimeout(() => {
          timers.delete(timerId);
          setVfxEffects((prev) => prev.filter((fx) => !addedIds.has(fx.id)));
        }, vfxDelayMs);
        timers.add(timerId);
      }

      const nextCrew = new Map<number, TileCoord>();
      for (const player of nextRoom.players) {
        if (player.crewRow !== null && player.crewCol !== null) {
          nextCrew.set(player.seatIndex, {
            row: player.crewRow,
            col: player.crewCol,
          });
        }
      }
      prevCrewBySeatRef.current = nextCrew;
    });

    return () => {
      unsubscribe();
      for (const timerId of timers) {
        clearTimeout(timerId);
      }
      timers.clear();
    };
  }, [highlightTile, store]);

  const timerPhase = room?.phase ?? null;
  const timerActiveSeat = room?.activeSeatIndex ?? -1;
  const timerViewerSeat = room?.viewerSeat ?? -1;
  const timerDeadlineMs = room?.phaseDeadlineEpochMs ?? null;
  const timerUnlimited = room?.config.unlimitedTimers ?? true;

  useEffect(() => {
    lastUrgentSecondRef.current = null;
    if (
      timerPhase === null ||
      timerUnlimited ||
      timerDeadlineMs === null ||
      timerViewerSeat < 0 ||
      sfxMuted
    ) {
      return;
    }
    const isMyTurnTimer =
      timerPhase === "INIT_PLANNING" ||
      (timerPhase === "REVISION" && timerActiveSeat === timerViewerSeat);
    if (!isMyTurnTimer) {
      return;
    }
    const interval = setInterval(() => {
      const remainingSec = Math.ceil((timerDeadlineMs - (Date.now() + clockOffsetMsRef.current)) / 1000);
      if (remainingSec >= 1 && remainingSec <= 5 && lastUrgentSecondRef.current !== remainingSec) {
        lastUrgentSecondRef.current = remainingSec;
        playUrgentTick(sfxMutedRef.current);
      }
    }, 500);
    return () => clearInterval(interval);
  }, [timerActiveSeat, timerDeadlineMs, timerPhase, timerUnlimited, timerViewerSeat, sfxMuted]);

  function handleToggleSfx() {
    setSfxMuted((prev) => {
      const next = !prev;
      saveSfxMuted(next);
      if (!next) {
        resumeSfxContext();
      }
      return next;
    });
  }

  function handleResetInvalidSession() {
    clearSeatSession(normalizedRoomId);
    setJoinedSession(null);
    setClearedSessionEpoch((prev) => prev + 1);
    disconnectRoom();
  }

  function handleFocusTile(coord: TileCoord) {
    selectTile(coord);
    highlightTile(coord);
    focusSeqRef.current += 1;
    setFocusRequest({ row: coord.row, col: coord.col, seq: focusSeqRef.current });
  }

  async function handleCloseRoom() {
    if (!activeToken || closingRoom) {
      return;
    }
    setClosingRoom(true);
    setCloseError(null);
    try {
      await closeRoom(normalizedRoomId, activeToken);
    } catch (error) {
      if (activeRoomIdRef.current !== normalizedRoomId) {
        return;
      }
      // If room already auto-evicted (404), treat as closed locally cleanly.
      if (!(error instanceof HexScriptApiError && error.status === 404)) {
        setCloseError({
          code:
            error instanceof HexScriptApiError ? error.code : "CLOSE_FAILED",
          message:
            error instanceof Error ? error.message : "Failed to close room.",
        });
        setClosingRoom(false);
        return;
      }
    }
    if (activeRoomIdRef.current !== normalizedRoomId) {
      return;
    }
    clearSeatSession(normalizedRoomId);
    setJoinedSession(null);
    disconnectRoom();
    if (onRoomClosed) {
      onRoomClosed();
    } else {
      router.push("/");
    }
  }

  async function handleLeaveSpectate() {
    if (!activeToken || leavingSpectate) {
      return;
    }
    setLeavingSpectate(true);
    try {
      await leaveSpectate(normalizedRoomId, activeToken);
    } catch {
      // Clear local spectator session even if the room already expired or closed.
    }
    if (activeRoomIdRef.current !== normalizedRoomId) {
      return;
    }
    clearSeatSession(normalizedRoomId);
    setJoinedSession(null);
    disconnectRoom();
    if (onRoomClosed) {
      onRoomClosed();
    } else {
      router.push("/");
    }
  }

  useEffect(() => {
    if (!activeEmote) {
      return;
    }
    const timer = setTimeout(() => {
      clearActiveEmote();
    }, 3000);
    return () => clearTimeout(timer);
  }, [activeEmote, clearActiveEmote]);

  async function handleResign() {
    if (!activeToken || resigning) {
      return;
    }
    setResigning(true);
    setCloseError(null);
    try {
      const updated = await resignRoom(normalizedRoomId, activeToken);
      if (activeRoomIdRef.current === updated.roomId) {
        applySnapshot(updated);
      }
    } catch (error) {
      if (activeRoomIdRef.current !== normalizedRoomId) {
        return;
      }
      setCloseError({
        code: error instanceof HexScriptApiError ? error.code : "RESIGN_FAILED",
        message:
          error instanceof Error ? error.message : "Failed to resign match.",
      });
    } finally {
      if (activeRoomIdRef.current === normalizedRoomId) {
        setResigning(false);
      }
    }
  }

  async function handleRematch() {
    if (!activeToken || rematching) {
      return;
    }
    setRematching(true);
    setRematchError(null);
    try {
      const updated = await rematchRoom(normalizedRoomId, activeToken);
      if (activeRoomIdRef.current === updated.roomId) {
        applySnapshot(updated);
      }
    } catch (error) {
      if (activeRoomIdRef.current !== normalizedRoomId) {
        return;
      }
      setRematchError({
        code: error instanceof HexScriptApiError ? error.code : "REMATCH_FAILED",
        message:
          error instanceof Error ? error.message : "Failed to start rematch.",
      });
    } finally {
      if (activeRoomIdRef.current === normalizedRoomId) {
        setRematching(false);
      }
    }
  }

  async function handleConvertToBot(difficulty: BotDifficulty) {
    if (!activeToken || convertingToBot) {
      return;
    }
    setConvertingToBot(true);
    setBotFillError(null);
    try {
      const updated = await fillLobbyWithBot(normalizedRoomId, activeToken, {
        botDifficulty: difficulty,
      });
      if (activeSession) {
        saveSeatSession({
          ...activeSession,
          mode: updated.mode,
        });
      }
      if (activeRoomIdRef.current === updated.roomId) {
        applySnapshot(updated);
      }
    } catch (error) {
      if (activeRoomIdRef.current !== normalizedRoomId) {
        return;
      }
      setBotFillError({
        code: error instanceof HexScriptApiError ? error.code : "BOT_FILL_FAILED",
        message:
          error instanceof Error
            ? error.message
            : "Failed to switch room to Bot mode.",
      });
    } finally {
      if (activeRoomIdRef.current === normalizedRoomId) {
        setConvertingToBot(false);
      }
    }
  }

  async function handleContinueVsBot(difficulty: BotDifficulty) {
    if (!activeToken || continuingVsBot) {
      return;
    }
    setContinuingVsBot(true);
    setBotFillError(null);
    try {
      const updated = await continueVsBot(normalizedRoomId, activeToken, {
        botDifficulty: difficulty,
      });
      if (activeSession) {
        saveSeatSession({
          ...activeSession,
          mode: updated.mode,
        });
      }
      if (activeRoomIdRef.current === updated.roomId) {
        applySnapshot(updated);
      }
    } catch (error) {
      if (activeRoomIdRef.current !== normalizedRoomId) {
        return;
      }
      setBotFillError({
        code:
          error instanceof HexScriptApiError ? error.code : "CONTINUE_BOT_FAILED",
        message:
          error instanceof Error
            ? error.message
            : "Failed to continue match vs Bot.",
      });
    } finally {
      if (activeRoomIdRef.current === normalizedRoomId) {
        setContinuingVsBot(false);
      }
    }
  }

  if (!isClient) {
    return (
      <main
        id="main-content"
        className="hex-tactical-bg mx-auto flex min-h-dvh max-w-[1440px] items-center justify-center px-4 py-12"
      >
        <h1 className="sr-only">Match {normalizedRoomId}</h1>
        <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden="true" />
          Preparing tactical command center...
        </div>
      </main>
    );
  }

  if (!activeSession) {
    return (
      <main id="main-content" className="hex-tactical-bg min-h-dvh px-4 py-6">
        <div
          role="note"
          className="mx-auto mb-4 max-w-lg rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200 md:hidden"
        >
          Live Arena requires a Tablet or Laptop display (&ge; 768px) to play.
        </div>
        <JoinRoomGate
          roomId={normalizedRoomId}
          onJoined={(session) => setJoinedSession(session)}
        />
      </main>
    );
  }

  if (!room) {
    const canRecoverSession =
      Boolean(errorBanner) ||
      connectionStatus === "error" ||
      connectionStatus === "disconnected";

    return (
      <main id="main-content" className="hex-tactical-bg min-h-dvh px-4 py-8">
        <div className="mx-auto max-w-xl space-y-4">
          <div className="flex items-center justify-between">
            <Link
              href="/"
              className={cn(
                buttonVariants({ variant: "ghost", size: "sm" }),
                "gap-1.5"
              )}
            >
              <ArrowLeft className="h-4 w-4" />
              Back to Lobby
            </Link>
            <Badge variant="outline" className="font-mono">
              {normalizedRoomId}
            </Badge>
          </div>

          {errorBanner && (() => {
            const formatted = formatErrorBanner(errorBanner);
            return (
              <div
                role={formatted.severity === "info" ? "status" : "alert"}
                data-testid="workspace-error-banner"
                className={cn(
                  "flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm",
                  formatted.severity === "info"
                    ? "border-border bg-[var(--surface-panel)] text-muted-foreground"
                    : formatted.severity === "warning"
                      ? "border-amber-500/40 bg-amber-500/10 text-amber-100"
                      : "border-destructive/60 bg-destructive/15 text-destructive-foreground"
                )}
              >
                <div className="flex items-start gap-2.5">
                  {formatted.severity === "info" ? (
                    <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
                  ) : (
                    <AlertTriangle
                      className={cn(
                        "mt-0.5 h-4 w-4 shrink-0",
                        formatted.severity === "warning"
                          ? "text-amber-400"
                          : "text-rose-400"
                      )}
                    />
                  )}
                  <span>{formatted.message}</span>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={clearError}
                  aria-label="Dismiss error"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            );
          })()}

          <Card className="border-border bg-[var(--surface-panel)] shadow-none">
            <CardContent
              role="status"
              className="flex flex-col items-center gap-4 p-8 text-center"
            >
              {connectionStatus === "disconnected" || connectionStatus === "error" ? (
                <WifiOff className="h-6 w-6 text-amber-400" aria-hidden="true" />
              ) : (
                <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden="true" />
              )}
              <div className="space-y-1">
                <h1 className="text-sm font-semibold text-foreground">
                  {connectionStatus === "disconnected"
                    ? `Disconnected from Room ${normalizedRoomId}`
                    : connectionStatus === "error"
                      ? `Connection Error for Room ${normalizedRoomId}`
                      : `Connecting to Room ${normalizedRoomId}`}
                </h1>
                <p className="text-xs text-muted-foreground">
                  Status: {connectionStatus}
                </p>
              </div>
              {canRecoverSession && (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {(connectionStatus === "error" || connectionStatus === "disconnected") &&
                    !fatalSessionError && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={reconnectRoom}
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Reconnect
                      </Button>
                    )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleResetInvalidSession}
                  >
                    Clear Local Seat & Rejoin
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <ServerWakeupOverlay
          open={wakingUp}
          elapsedMs={wakeElapsedMs}
          onCancel={cancelWakeup}
        />
      </main>
    );
  }

  const editorDiagnostics =
    serverDiagnostics.length > 0 ? serverDiagnostics : liveDiagnostics;
  const visibleErrorBanner =
    closeError ?? botFillError ?? rematchError ?? errorBanner;

  function handleClearErrorBanner() {
    setCloseError(null);
    setBotFillError(null);
    setRematchError(null);
    clearError();
  }

  return (
    <>
      <RoomContent
        key={normalizedRoomId}
        room={room}
        seatToken={activeToken}
        connectionStatus={connectionStatus}
        fatalSessionError={fatalSessionError}
        errorBanner={visibleErrorBanner}
        draftPlan={draftPlan}
        isDirty={isDirty}
        submittingPlan={submittingPlan}
        validating={validating}
        editorDiagnostics={editorDiagnostics}
        selectedTile={selectedTile}
        highlightedTile={highlightedTile}
        focusRequest={focusRequest}
        skipLocalMonacoBootstrap={skipLocalMonacoBootstrap}
        closingRoom={closingRoom}
        resigning={resigning}
        leavingSpectate={leavingSpectate}
        convertingToBot={convertingToBot}
        continuingVsBot={continuingVsBot}
        rematching={rematching}
        sfxMuted={sfxMuted}
        sfxVolume={sfxVolume}
        followAction={followAction}
        vfxEffects={vfxEffects}
        activeEmote={activeEmote}
        clockOffsetMs={clockOffsetMs}
        onToggleSfx={handleToggleSfx}
        onChangeSfxVolume={(next) => {
          setSfxVolume(next);
          setSfxVolumeState(getSfxVolume());
        }}
        onToggleFollowAction={setFollowAction}
        onSyncRoom={syncRoom}
        onReconnect={!fatalSessionError ? reconnectRoom : undefined}
        onCloseRoom={
          room.viewerSeat === 0 ||
          (room.mode === "ONE_PLAYER_BOT" && room.viewerSeat >= 0)
            ? () => void handleCloseRoom()
            : undefined
        }
        onResign={room.viewerSeat >= 0 ? () => void handleResign() : undefined}
        onLeaveSpectate={
          room.viewerSeat < 0 ? () => void handleLeaveSpectate() : undefined
        }
        onRematch={room.viewerSeat >= 0 ? () => void handleRematch() : undefined}
        onContinueVsBot={
          room.viewerSeat >= 0
            ? (difficulty) => void handleContinueVsBot(difficulty)
            : undefined
        }
        onSendEmote={
          room.mode === "TWO_PLAYER_ONLINE" && room.viewerSeat >= 0
            ? sendEmote
            : undefined
        }
        onConvertToBot={
          room.viewerSeat === 0 && room.mode === "TWO_PLAYER_ONLINE"
            ? (difficulty) => void handleConvertToBot(difficulty)
            : undefined
        }
        onClearError={handleClearErrorBanner}
        onResetInvalidSession={handleResetInvalidSession}
        onSelectTile={selectTile}
        onFocusTile={handleFocusTile}
        onExecuteTurn={executeTurn}
        onSetAutoPlay={setAutoPlay}
        onSetPlayback={setPlayback}
        onStepPlayback={stepPlayback}
        onChangeDraft={setDraftPlan}
        onValidateDraft={() => void validateDraftPlan()}
        onSubmitPlan={() => {
          playSfxCue("planSubmit", sfxMutedRef.current);
          submitPlan();
        }}
      />
      <ServerWakeupOverlay
        open={wakingUp}
        elapsedMs={wakeElapsedMs}
        onCancel={cancelWakeup}
      />
    </>
  );
}
