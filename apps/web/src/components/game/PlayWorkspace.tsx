"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, Eye, Loader2, RefreshCw, WifiOff, X } from "lucide-react";
import type { StoreApi, UseBoundStore } from "zustand";
import { ActionFeed } from "@/components/game/ActionFeed";
import { type BoardVfxEffect, HexBoard } from "@/components/game/HexBoard";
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
  const [mobileTab, setMobileTab] = useState<"board" | "code" | "intel">("board");
  const [spaceDirtyGuardOpen, setSpaceDirtyGuardOpen] = useState(false);
  const [urgentTimerAnnouncement, setUrgentTimerAnnouncement] = useState("");
  const lastAnnouncedThresholdRef = useRef<number | null>(null);
  const hasMounted = useIsClient();
  const isDesktopViewport = useSyncExternalStore(
    (onStoreChange) => {
      if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
        return () => {};
      }
      const mql = window.matchMedia("(min-width: 1024px)");
      mql.addEventListener?.("change", onStoreChange);
      return () => mql.removeEventListener?.("change", onStoreChange);
    },
    () =>
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(min-width: 1024px)").matches,
    () => false
  );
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

  const handleMobileSimulate = () => {
    const result = runSimulation(simRandomSeed);
    if (!result.valid || Boolean(result.runtimeError) || Boolean(result.revCostInsufficient)) {
      setMobileTab("code");
    }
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

  const effectiveMobileTab = isSpectator && mobileTab === "code" ? "board" : mobileTab;
  const mobileTabItems = isSpectator
    ? ([
        { id: "board", label: "Board" },
        { id: "intel", label: "Intel" },
      ] as const)
    : ([
        { id: "board", label: "Board" },
        { id: "code", label: "Code" },
        { id: "intel", label: "Intel" },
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

  const selectedTileView = selectedTile
    ? room.tiles.find(
        (t) => t.row === selectedTile.row && t.col === selectedTile.col
      )
    : undefined;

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

  const showSpaceDirtyGuard =
    spaceDirtyGuardOpen &&
    isDirty &&
    room.phase === "REVISION" &&
    room.activeSeatIndex === room.viewerSeat;

  return (
    <main
      id="main-content"
      className="hex-tactical-bg min-h-dvh px-4 py-4 lg:px-6 lg:py-5"
      data-testid="play-workspace"
    >
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {politeAnnouncement}
      </div>
      <div className="sr-only" aria-live="assertive" aria-atomic="true">
        {urgentTimerAnnouncement}
      </div>
      <div className="mx-auto max-w-[1600px] space-y-4">
        <MatchHeader
          roomId={room.roomId}
          mode={room.mode}
          phase={room.phase}
          viewerSeat={room.viewerSeat}
          spectatorCount={room.spectatorCount ?? 0}
          realTurn={room.realTurn}
          totalTurn={room.totalTurn}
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
        />

        {errorBanner && (
          <div
            role="alert"
            data-testid="workspace-error-banner"
            className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-destructive/60 bg-destructive/15 px-4 py-3 text-sm text-destructive-foreground"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <div>
                {errorBanner.code && (
                  <span className="mr-2 font-mono text-xs font-semibold uppercase text-rose-300">
                    [{errorBanner.code}]
                  </span>
                )}
                <span>{errorBanner.message}</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {fatalSessionError && onResetInvalidSession && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onResetInvalidSession}
                >
                  Clear Local Seat &amp; Rejoin
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onClearError}
                aria-label="Dismiss error"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}

        {room.phase === "LOBBY" && (
          <WaitingOpponentBanner
            roomId={room.roomId}
            canConvertToBot={
              room.viewerSeat === 0 && room.mode === "TWO_PLAYER_ONLINE"
            }
            convertingToBot={convertingToBot}
            onConvertToBot={onConvertToBot}
          />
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

        {showSpaceDirtyGuard && (
          <div
            role="alert"
            data-testid="space-dirty-guard-banner"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/50 bg-amber-500/15 px-4 py-2.5 text-xs text-amber-100"
          >
            <span className="inline-flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
              You have unsaved script edits — revise your plan or run the previous plan anyway?
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setSpaceDirtyGuardOpen(false);
                  onSubmitPlan();
                }}
              >
                Revise Plan{room.config.revCost > 0 ? ` (-${room.config.revCost})` : ""}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="border-amber-500/50 text-amber-100 hover:bg-amber-500/20"
                onClick={() => {
                  setSpaceDirtyGuardOpen(false);
                  onExecuteTurn();
                }}
              >
                Run Anyway
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setSpaceDirtyGuardOpen(false)}
              >
                Cancel
              </Button>
            </div>
          </div>
        )}

        {!isSpectator && viewerPlayer && (
          <div
            data-testid="mobile-compact-hud"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/80 bg-card/90 px-3 py-1.5 font-mono text-xs tabular-nums lg:hidden"
          >
            <span>
              <span className="text-muted-foreground">Budget: </span>
              <strong className="text-foreground">
                {viewerPlayer.budget !== null
                  ? viewerPlayer.budget.toLocaleString("en-US")
                  : "Fog"}
              </strong>
            </span>
            <span>
              <span className="text-muted-foreground">Regions: </span>
              <strong className="text-foreground">
                {viewerPlayer.ownedRegionCount ?? "?"}
              </strong>
            </span>
            <span>
              <span className="text-muted-foreground">Center HP: </span>
              <strong className="text-foreground">
                {centerTile && centerTile.visibility !== "FOG" && centerTile.deposit !== null
                  ? centerTile.deposit.toLocaleString("en-US")
                  : "—"}
              </strong>
            </span>
          </div>
        )}

        <div
          data-testid="mobile-workspace-tabs"
          className={cn(
            "grid gap-1.5 rounded-lg border border-border bg-card/85 p-1 lg:hidden",
            isSpectator ? "grid-cols-2" : "grid-cols-3"
          )}
          role="tablist"
          aria-label="Mobile workspace sections"
        >
          {mobileTabItems.map((tab, index, allTabs) => (
            <Button
              key={tab.id}
              id={`mobile-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={effectiveMobileTab === tab.id}
              aria-controls={`mobile-panel-${tab.id}`}
              tabIndex={effectiveMobileTab === tab.id ? 0 : -1}
              size="sm"
              variant={effectiveMobileTab === tab.id ? "default" : "ghost"}
              onClick={() => setMobileTab(tab.id)}
              onKeyDown={(event) => {
                let nextIndex: number | null = null;
                if (event.key === "ArrowRight") {
                  nextIndex = (index + 1) % allTabs.length;
                } else if (event.key === "ArrowLeft") {
                  nextIndex = (index - 1 + allTabs.length) % allTabs.length;
                } else if (event.key === "Home") {
                  nextIndex = 0;
                } else if (event.key === "End") {
                  nextIndex = allTabs.length - 1;
                }
                if (nextIndex !== null) {
                  event.preventDefault();
                  const nextTab = allTabs[nextIndex];
                  setMobileTab(nextTab.id);
                  document.getElementById(`mobile-tab-${nextTab.id}`)?.focus();
                }
              }}
            >
              {tab.label}
            </Button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
          <div className="space-y-4 lg:col-span-7">
            <div
              id="mobile-panel-board"
              role={hasMounted && !isDesktopViewport ? "tabpanel" : undefined}
              aria-labelledby={hasMounted && !isDesktopViewport ? "mobile-tab-board" : undefined}
              className={cn(effectiveMobileTab === "board" ? "block space-y-2.5" : "hidden lg:block")}
            >
              <HexBoard
                rows={room.rows}
                cols={room.cols}
                tiles={room.tiles}
                players={room.players}
                viewerSeat={room.viewerSeat}
                activeSeatIndex={room.activeSeatIndex}
                selectedTile={selectedTile}
                highlightedTile={highlightedTile}
                onSelectTile={onSelectTile}
                vfxEffects={vfxEffects}
                playbackSpeed={room.speed}
                simulationPreview={activeSimulationPreview}
                followAction={followAction}
                onToggleFollowAction={onToggleFollowAction}
              />

              {activeSimulationPreview && (
                <div
                  data-testid="mobile-board-sim-strip"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-cyan-500/40 bg-cyan-950/25 px-3 py-2 font-mono text-xs tabular-nums lg:hidden"
                >
                  <span className="text-cyan-200">
                    Sim: {activeSimulationPreview.steps.length} steps · Budget{" "}
                    {activeSimulationPreview.endBudget.toLocaleString("en-US")}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 px-2 text-xs"
                      onClick={() => setMobileTab("code")}
                    >
                      Details
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-8 px-2 text-xs"
                      onClick={() => setSimulationState(null)}
                    >
                      Clear
                    </Button>
                  </div>
                </div>
              )}

              {selectedTile && (
                <div
                  data-testid="mobile-selected-tile-pill"
                  className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card/95 px-3 py-2 text-xs lg:hidden"
                >
                  <span className="truncate font-mono tabular-nums text-foreground">
                    Tile ({selectedTile.row}, {selectedTile.col})
                    {selectedTileView && selectedTileView.visibility !== "FOG"
                      ? ` · ${selectedTileView.visibility} · Deposit ${selectedTileView.deposit ?? 0}`
                      : " · Hidden in Fog"}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 shrink-0 px-2.5 text-xs"
                    onClick={() => setMobileTab("intel")}
                  >
                    Inspect
                  </Button>
                </div>
              )}
            </div>

            {!isSpectator && (
              <div
                id="mobile-panel-intel"
                role={hasMounted && !isDesktopViewport ? "tabpanel" : undefined}
                aria-labelledby={hasMounted && !isDesktopViewport ? "mobile-tab-intel" : undefined}
                className={cn(
                  "grid-cols-1 gap-4 md:grid-cols-2",
                  effectiveMobileTab === "intel" ? "grid" : "hidden lg:grid"
                )}
              >
                <TileInspector
                  selectedTile={selectedTile}
                  tiles={room.tiles}
                  players={room.players}
                  viewerSeat={room.viewerSeat}
                />
                <ActionFeed
                  events={room.recentEvents}
                  players={room.players}
                  viewerSeat={room.viewerSeat}
                  onFocusTile={onFocusTile}
                />
              </div>
            )}
          </div>

          <div className="space-y-4 lg:col-span-5">
            <div className={cn(effectiveMobileTab === "intel" ? "block" : "hidden lg:block")}>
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
            </div>

            {isSpectator && (
              <div
                id="mobile-panel-intel"
                role={hasMounted && !isDesktopViewport ? "tabpanel" : undefined}
                aria-labelledby={hasMounted && !isDesktopViewport ? "mobile-tab-intel" : undefined}
                className={cn(
                  "space-y-4",
                  effectiveMobileTab === "intel" ? "block" : "hidden lg:block"
                )}
              >
                <Card
                  className="border-sky-500/30 bg-card/90"
                  data-testid="spectator-readonly-panel"
                >
                  <CardContent className="space-y-2 p-4 text-sm">
                    <div className="flex items-center gap-2 font-semibold text-sky-300">
                      <Eye className="h-4 w-4" aria-hidden="true" />
                      Read-Only Spectator View
                    </div>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {room.mode === "TWO_PLAYER_ONLINE" &&
                      room.config.fogOfWar &&
                      room.phase !== "GAME_OVER" &&
                      !room.allowSpectators
                        ? "Fog of War Active — Full board reveals at Game Over."
                        : room.allowSpectators && room.config.fogOfWar && room.phase !== "GAME_OVER"
                          ? "Open Observer — Viewing full un-fogged board. Construction plans and private script internals stay hidden until Game Over."
                          : "Watching live territory, crew positions, and combat telemetry. Construction plans and private script internals stay hidden until Game Over."}
                    </p>
                  </CardContent>
                </Card>
                <TileInspector
                  selectedTile={selectedTile}
                  tiles={room.tiles}
                  players={room.players}
                  viewerSeat={room.viewerSeat}
                />
                <ActionFeed
                  events={room.recentEvents}
                  players={room.players}
                  viewerSeat={room.viewerSeat}
                  onFocusTile={onFocusTile}
                />
              </div>
            )}

            <div
              className={cn(
                effectiveMobileTab === "code" ||
                  (effectiveMobileTab === "board" &&
                    (room.phase === "EXECUTING" || room.paused))
                  ? "block"
                  : "hidden lg:block"
              )}
            >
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
                  onRevisePlan={onSubmitPlan}
                  onExecuteTurn={onExecuteTurn}
                  onSetAutoPlay={onSetAutoPlay}
                  onSetPlayback={onSetPlayback}
                  onStepPlayback={onStepPlayback}
                />
              )}
            </div>

            {!isSpectator && (
              <div
                id="mobile-panel-code"
                role={hasMounted && !isDesktopViewport ? "tabpanel" : undefined}
                aria-labelledby={hasMounted && !isDesktopViewport ? "mobile-tab-code" : undefined}
                className={cn(
                  "space-y-4",
                  effectiveMobileTab === "code" ? "block" : "hidden lg:block"
                )}
              >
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
                  onViewSimOnBoard={() => setMobileTab("board")}
                  randomSeedValue={simRandomSeed}
                  onChangeRandomSeed={handleChangeSimRandomSeed}
                  recentScriptError={recentScriptError}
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
              </div>
            )}
          </div>
        </div>

        {!isSpectator && room.phase !== "GAME_OVER" && (
          <div
            data-testid="mobile-sticky-action-bar"
            className="sticky bottom-2 z-20 flex items-center justify-between gap-2 rounded-lg border border-border bg-card/95 p-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] shadow-lg backdrop-blur-sm lg:hidden"
          >
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label="Quick Simulate"
              onClick={handleMobileSimulate}
              disabled={room.phase === "LOBBY" || room.phase === "EXECUTING"}
            >
              Simulate
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={
                room.phase === "REVISION" && room.activeSeatIndex === room.viewerSeat && !isDirty
                  ? onExecuteTurn
                  : onSubmitPlan
              }
              disabled={!canSubmitPlan || submittingPlan}
            >
              {submittingPlan
                ? "Submitting..."
                : room.phase === "REVISION" && room.activeSeatIndex === room.viewerSeat && !isDirty
                  ? "Execute Turn"
                  : room.phase === "REVISION" && isDirty && room.config.revCost > 0
                    ? `Revise (-${room.config.revCost})`
                    : "Submit Plan"}
            </Button>
          </div>
        )}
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
          if (!skippedAction) {
            pickCue("shoot", 5);
          }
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
          if (!skippedAction) {
            pickCue("move", 1);
          }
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

          {errorBanner && (
            <div
              role="alert"
              data-testid="workspace-error-banner"
              className="flex items-start justify-between gap-3 rounded-lg border border-destructive/60 bg-destructive/15 px-4 py-3 text-sm text-destructive-foreground"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                <div>
                  {errorBanner.code && (
                    <span className="mr-2 font-mono text-xs font-semibold uppercase text-rose-300">
                      [{errorBanner.code}]
                    </span>
                  )}
                  <span>{errorBanner.message}</span>
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={clearError}
                aria-label="Dismiss error"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          )}

          <Card className="border-border bg-card/90">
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
        onSubmitPlan={submitPlan}
      />
      <ServerWakeupOverlay
        open={wakingUp}
        elapsedMs={wakeElapsedMs}
        onCancel={cancelWakeup}
      />
    </>
  );
}
