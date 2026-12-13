import { create } from "zustand";
import {
  HexScriptApiError,
  getRoom as defaultGetRoom,
  normalizeRoomId,
  validatePlan as defaultValidatePlan,
} from "@/lib/api";
import { getRuntimeEnv, type RuntimeEnv } from "@/lib/env";
import {
  enrichDiagnosticsWithTokenSpans,
  validateHexScript,
} from "@/lib/hexscriptValidator";
import { DEFAULT_STARTER_SCRIPT } from "@/lib/presets";
import {
  clearRoomDraft,
  loadRoomDraft,
  saveRoomDraft,
} from "@/lib/storage";
import {
  FATAL_ROOM_ERROR_CODES,
  type StompConnectionOptions,
  type StompConnectionStatus,
  type StompTransport,
  createStompTransport,
} from "@/lib/stompClient";
import { executeWithServerWakeup } from "@/lib/wakeup";
import {
  type EmoteEvent,
  type EmoteType,
  type PlaybackSpeed,
  type RoomDeltaMessage,
  type RoomViewResponse,
  type SyntaxDiagnostic,
  type TileView,
  isApiErrorResponse,
  isSyntaxCheckResponse,
} from "@/types/hexscript";

export { FATAL_ROOM_ERROR_CODES };

export function isFatalRoomErrorCode(code?: string): boolean {
  return Boolean(code && FATAL_ROOM_ERROR_CODES.has(code));
}

export interface ErrorBanner {
  code?: string;
  message: string;
}

export interface TileCoord {
  row: number;
  col: number;
}

export interface GameStoreDeps {
  transportFactory?: (options: StompConnectionOptions) => StompTransport;
  api?: {
    getRoom: typeof defaultGetRoom;
    validatePlan: typeof defaultValidatePlan;
  };
  wakeup?: typeof executeWithServerWakeup;
  env?: () => RuntimeEnv;
}

export interface GameStoreState {
  roomId: string | null;
  seatToken: string | null;
  connectionStatus: StompConnectionStatus;
  wakingUp: boolean;
  wakeElapsedMs: number;
  fatalSessionError: boolean;
  clockOffsetMs: number;
  room: RoomViewResponse | null;
  errorBanner: ErrorBanner | null;
  draftPlan: string;
  isDirty: boolean;
  submittingPlan: boolean;
  validating: boolean;
  serverDiagnostics: SyntaxDiagnostic[];
  liveDiagnostics: SyntaxDiagnostic[];
  selectedTile: TileCoord | null;
  highlightedTile: TileCoord | null;
  activeEmote: EmoteEvent | null;
}

export interface GameStoreActions {
  connectRoom: (
    roomId: string,
    seatToken: string,
    options?: { preserveState?: boolean }
  ) => Promise<void>;
  reconnectRoom: () => void;
  cancelWakeup: () => void;
  disconnectRoom: () => void;
  applySnapshot: (snapshot: RoomViewResponse) => void;
  applyDelta: (delta: RoomDeltaMessage) => void;
  setDraftPlan: (script: string) => void;
  validateDraftPlan: () => Promise<void>;
  submitPlan: () => void;
  executeTurn: () => void;
  setAutoPlay: (enabled: boolean) => void;
  setPlayback: (paused: boolean | null, speed: PlaybackSpeed | null) => void;
  stepPlayback: () => void;
  sendEmote: (emote: EmoteType) => void;
  clearActiveEmote: () => void;
  syncRoom: () => void;
  selectTile: (coord: TileCoord | null) => void;
  highlightTile: (coord: TileCoord | null) => void;
  clearError: () => void;
}

export type GameStore = GameStoreState & GameStoreActions;

const INITIAL_STATE: GameStoreState = {
  roomId: null,
  seatToken: null,
  connectionStatus: "idle",
  wakingUp: false,
  wakeElapsedMs: 0,
  fatalSessionError: false,
  clockOffsetMs: 0,
  room: null,
  errorBanner: null,
  draftPlan: "",
  isDirty: false,
  submittingPlan: false,
  validating: false,
  serverDiagnostics: [],
  liveDiagnostics: [],
  selectedTile: null,
  highlightedTile: null,
  activeEmote: null,
};

/**
 * Creates an isolated Zustand game store instance (injectable for testing).
 */
export function createGameStore(deps: GameStoreDeps = {}) {
  const transportFactory = deps.transportFactory ?? createStompTransport;
  const api = deps.api ?? {
    getRoom: defaultGetRoom,
    validatePlan: defaultValidatePlan,
  };
  const wakeup = deps.wakeup ?? executeWithServerWakeup;
  const env = deps.env ?? getRuntimeEnv;

  let activeTransport: StompTransport | null = null;
  let activeWakeAbort: AbortController | null = null;
  let validateAbort: AbortController | null = null;
  let connectionEpoch = 0;
  let validationEpoch = 0;
  const DELTA_SYNC_COOLDOWN_MS = 1_000;
  const SUBMIT_PLAN_TIMEOUT_MS = 10_000;
  let hasReceivedSnapshot = false;
  let hasReceivedStompSnapshot = false;
  let lastDeltaSyncEpochMs = 0;
  let pendingDeltaSyncTimer: ReturnType<typeof setTimeout> | null = null;
  let lintTimer: ReturnType<typeof setTimeout> | null = null;
  let submitPlanTimer: ReturnType<typeof setTimeout> | null = null;

  function clearPendingDeltaSyncTimer() {
    if (pendingDeltaSyncTimer !== null) {
      clearTimeout(pendingDeltaSyncTimer);
      pendingDeltaSyncTimer = null;
    }
  }

  function clearLintTimer() {
    if (lintTimer !== null) {
      clearTimeout(lintTimer);
      lintTimer = null;
    }
  }

  function clearSubmitPlanTimer() {
    if (submitPlanTimer !== null) {
      clearTimeout(submitPlanTimer);
      submitPlanTimer = null;
    }
  }

  function deactivateActiveTransport() {
    const prior = activeTransport;
    activeTransport = null;
    if (!prior) {
      return;
    }
    try {
      void Promise.resolve(prior.deactivate()).catch(() => {
        // Ignore teardown failures from closing sockets.
      });
    } catch {
      // Ignore synchronous teardown errors.
    }
  }

  return create<GameStore>((set, get) => {
    function applyRoomSnapshot(snapshot: RoomViewResponse) {
      const state = get();
      if (state.roomId && state.roomId !== snapshot.roomId) {
        return;
      }
      if (
        state.room &&
        state.room.roomId === snapshot.roomId &&
        snapshot.stateSeq !== undefined &&
        state.room.stateSeq !== undefined &&
        snapshot.stateSeq < state.room.stateSeq
      ) {
        return;
      }

      const incomingPlan = snapshot.myPlan ?? "";
      const clockOffsetPatch =
        typeof snapshot.serverNowEpochMs === "number" && snapshot.serverNowEpochMs > 0
          ? { clockOffsetMs: snapshot.serverNowEpochMs - Date.now() }
          : {};
      const isInitial = !hasReceivedSnapshot;
      const isNewMatchReset =
        Boolean(state.room) &&
        state.room?.roomId === snapshot.roomId &&
        ((state.room?.phase === "GAME_OVER" && snapshot.phase !== "GAME_OVER") ||
          snapshot.realTurn < (state.room?.realTurn ?? 0));
      hasReceivedSnapshot = true;
      lastDeltaSyncEpochMs = 0;
      clearPendingDeltaSyncTimer();
      clearSubmitPlanTimer();

      const newMatchResetPatch = isNewMatchReset
        ? {
            selectedTile: null,
            highlightedTile: null,
            activeEmote: null,
            errorBanner: null,
            serverDiagnostics: [],
          }
        : {};

      if (isNewMatchReset) {
        clearLintTimer();
        clearRoomDraft(snapshot.roomId);
        if (
          snapshot.viewerSeat >= 0 &&
          snapshot.phase === "INIT_PLANNING" &&
          incomingPlan === ""
        ) {
          set({
            ...newMatchResetPatch,
            ...clockOffsetPatch,
            roomId: state.roomId ?? snapshot.roomId,
            room: snapshot,
            draftPlan: DEFAULT_STARTER_SCRIPT,
            isDirty: true,
            submittingPlan: false,
            liveDiagnostics: [],
          });
          return;
        }
        set({
          ...newMatchResetPatch,
          ...clockOffsetPatch,
          roomId: state.roomId ?? snapshot.roomId,
          room: snapshot,
          draftPlan: incomingPlan,
          isDirty: false,
          submittingPlan: false,
          liveDiagnostics: [],
        });
        return;
      }

      const shouldPrefillStarter =
        snapshot.viewerSeat >= 0 &&
        snapshot.phase !== "GAME_OVER" &&
        (isInitial ||
          (snapshot.phase === "INIT_PLANNING" &&
            incomingPlan === "" &&
            !state.isDirty &&
            state.draftPlan === ""));

      if (shouldPrefillStarter) {
        const savedDraft = loadRoomDraft(snapshot.roomId);
        if (savedDraft !== null && savedDraft.length > 0 && savedDraft !== incomingPlan) {
          set({
            ...newMatchResetPatch,
            ...clockOffsetPatch,
            roomId: state.roomId ?? snapshot.roomId,
            room: snapshot,
            draftPlan: savedDraft,
            isDirty: true,
            submittingPlan: false,
            serverDiagnostics: [],
            liveDiagnostics: validateHexScript(savedDraft),
          });
          return;
        }
        if (snapshot.phase === "INIT_PLANNING" && incomingPlan === "") {
          set({
            ...newMatchResetPatch,
            ...clockOffsetPatch,
            roomId: state.roomId ?? snapshot.roomId,
            room: snapshot,
            draftPlan: DEFAULT_STARTER_SCRIPT,
            isDirty: true,
            submittingPlan: false,
            serverDiagnostics: [],
            liveDiagnostics: [],
          });
          return;
        }
      }

      if (isInitial || !state.isDirty || incomingPlan === state.draftPlan) {
        clearLintTimer();
        if (incomingPlan !== "" && loadRoomDraft(snapshot.roomId) === incomingPlan) {
          clearRoomDraft(snapshot.roomId);
        }
        set({
          ...newMatchResetPatch,
          ...clockOffsetPatch,
          room: snapshot,
          draftPlan: incomingPlan,
          isDirty: false,
          submittingPlan: false,
          serverDiagnostics: [],
          liveDiagnostics: [],
        });
      } else {
        set({
          ...newMatchResetPatch,
          ...clockOffsetPatch,
          submittingPlan: false,
          room: snapshot,
        });
      }
    }

    function applyRoomDelta(delta: RoomDeltaMessage): boolean {
      const prev = get().room;
      if (prev && prev.roomId === delta.roomId && delta.stateSeq <= (prev.stateSeq ?? 0)) {
        return false;
      }
      if (
        !prev ||
        prev.roomId !== delta.roomId ||
        (prev.stateSeq ?? 0) !== delta.baseSeq
      ) {
        const nowMs = Date.now();
        const elapsed = nowMs - lastDeltaSyncEpochMs;
        if (elapsed >= DELTA_SYNC_COOLDOWN_MS) {
          clearPendingDeltaSyncTimer();
          lastDeltaSyncEpochMs = nowMs;
          publishToRoom("sync", {});
        } else if (pendingDeltaSyncTimer === null) {
          const waitMs = Math.max(50, DELTA_SYNC_COOLDOWN_MS - elapsed);
          const syncEpoch = connectionEpoch;
          pendingDeltaSyncTimer = setTimeout(() => {
            pendingDeltaSyncTimer = null;
            if (syncEpoch !== connectionEpoch || get().connectionStatus !== "connected") {
              return;
            }
            lastDeltaSyncEpochMs = Date.now();
            publishToRoom("sync", {});
          }, waitMs);
        }
        return false;
      }

      clearPendingDeltaSyncTimer();
      clearSubmitPlanTimer();

      let mergedTiles = prev.tiles;
      if (delta.changedTiles.length > 0) {
        const patchMap = new Map<string, TileView>();
        for (const tile of delta.changedTiles) {
          patchMap.set(`${tile.row},${tile.col}`, tile);
        }
        mergedTiles = prev.tiles.map(
          (tile) => patchMap.get(`${tile.row},${tile.col}`) ?? tile
        );
      }

      const mergedEvents =
        delta.appendedEvents.length > 0
          ? [...prev.recentEvents, ...delta.appendedEvents].slice(-100)
          : prev.recentEvents;

      const clockOffsetPatch =
        typeof delta.serverNowEpochMs === "number" && delta.serverNowEpochMs > 0
          ? { clockOffsetMs: delta.serverNowEpochMs - Date.now() }
          : {};

      set({
        ...clockOffsetPatch,
        submittingPlan: false,
        room: {
          ...prev,
          kind: "SNAPSHOT",
          stateSeq: delta.stateSeq,
          phase: delta.phase,
          realTurn: delta.realTurn,
          totalTurn: delta.totalTurn,
          activeSeatIndex: delta.activeSeatIndex,
          winnerSeat: delta.winnerSeat,
          paused: delta.paused,
          speed: delta.speed,
          phaseDeadlineEpochMs: delta.phaseDeadlineEpochMs,
          players: delta.players,
          tiles: mergedTiles,
          recentEvents: mergedEvents,
          myVariables: delta.myVariables,
          currentExecutingLine: delta.currentExecutingLine,
          postMatchStats:
            delta.phase === "GAME_OVER"
              ? (delta.postMatchStats ?? prev.postMatchStats ?? null)
              : null,
          revealedPlans:
            delta.phase === "GAME_OVER"
              ? (delta.revealedPlans ?? prev.revealedPlans ?? null)
              : null,
          forfeitedByDisconnect:
            delta.forfeitedByDisconnect ?? prev.forfeitedByDisconnect,
          canContinueVsBot:
            delta.canContinueVsBot ?? prev.canContinueVsBot,
          evictionDeadlineEpochMs:
            delta.evictionDeadlineEpochMs !== undefined
              ? delta.evictionDeadlineEpochMs
              : prev.evictionDeadlineEpochMs,
          evictionReason:
            delta.evictionReason !== undefined
              ? delta.evictionReason
              : prev.evictionReason,
          spectatorCount:
            delta.spectatorCount !== undefined
              ? delta.spectatorCount
              : prev.spectatorCount,
          allowSpectators:
            delta.allowSpectators !== undefined
              ? delta.allowSpectators
              : prev.allowSpectators,
          rematchReady:
            delta.rematchReady !== undefined
              ? delta.rematchReady
              : prev.rematchReady,
          winReason:
            delta.winReason !== undefined ? delta.winReason : prev.winReason,
          territoryControlStreak:
            delta.territoryControlStreak !== undefined
              ? delta.territoryControlStreak
              : prev.territoryControlStreak,
        },
      });
      return true;
    }

    function applyErrorPayload(payload: unknown) {
      clearSubmitPlanTimer();
      if (isSyntaxCheckResponse(payload)) {
        set({
          submittingPlan: false,
          serverDiagnostics: payload.diagnostics,
          errorBanner: {
            code: "INVALID_PLAN",
            message:
              payload.diagnostics[0]?.message ??
              "Construction plan contains syntax errors",
          },
        });
        return;
      }

      if (isApiErrorResponse(payload)) {
        const fatal = isFatalRoomErrorCode(payload.error);
        if (fatal) {
          deactivateActiveTransport();
        }
        set((state) => ({
          submittingPlan: false,
          connectionStatus: fatal ? "error" : state.connectionStatus,
          fatalSessionError: fatal ? true : state.fatalSessionError,
          errorBanner: {
            code: payload.error,
            message: payload.message,
          },
          serverDiagnostics:
            payload.diagnostics.length > 0
              ? payload.diagnostics
              : state.serverDiagnostics,
        }));
        return;
      }

      set({
        submittingPlan: false,
        errorBanner: {
          code: "SERVER_ERROR",
          message:
            typeof payload === "string" && payload.trim()
              ? payload
              : "Unexpected server error",
        },
      });
    }

    function publishToRoom(suffix: string, body?: unknown): boolean {
      const { roomId, connectionStatus } = get();
      if (!activeTransport || !roomId || connectionStatus !== "connected") {
        set({
          errorBanner: {
            code: "NOT_CONNECTED",
            message: "Not connected to room server",
          },
        });
        return false;
      }

      try {
        activeTransport.publish(`/app/rooms/${roomId}/${suffix}`, body);
        return true;
      } catch (err) {
        set({
          errorBanner: {
            code: "PUBLISH_FAILED",
            message:
              err instanceof Error
                ? err.message
                : "Failed to send command to server",
          },
        });
        return false;
      }
    }

    return {
      ...INITIAL_STATE,

      async connectRoom(
        rawRoomId: string,
        rawSeatToken: string,
        options?: { preserveState?: boolean }
      ) {
        const normalizedRoomId = normalizeRoomId(rawRoomId);
        const trimmedToken = rawSeatToken.trim();
        const epoch = ++connectionEpoch;
        validationEpoch += 1;
        const curState = get();
        const preserveView =
          Boolean(options?.preserveState) &&
          curState.roomId === normalizedRoomId &&
          curState.seatToken === trimmedToken &&
          curState.room !== null;
        if (!preserveView) {
          hasReceivedSnapshot = false;
        }
        hasReceivedStompSnapshot = false;
        lastDeltaSyncEpochMs = 0;
        clearPendingDeltaSyncTimer();
        clearSubmitPlanTimer();

        activeWakeAbort?.abort();
        activeWakeAbort = null;
        validateAbort?.abort();
        validateAbort = null;
        deactivateActiveTransport();

        if (!normalizedRoomId || !trimmedToken) {
          set({
            ...INITIAL_STATE,
            connectionStatus: "error",
            fatalSessionError: true,
            errorBanner: {
              code: "BAD_REQUEST",
              message: "Room ID and seat token are required",
            },
          });
          return;
        }

        const wakeAbort = new AbortController();
        activeWakeAbort = wakeAbort;

        if (preserveView) {
          set({
            connectionStatus: "connecting",
            wakingUp: false,
            wakeElapsedMs: 0,
            submittingPlan: false,
            validating: false,
            errorBanner: null,
          });
        } else {
          set({
            ...INITIAL_STATE,
            roomId: normalizedRoomId,
            seatToken: trimmedToken,
            connectionStatus: "connecting",
          });
        }

        try {
          const snapshot = await wakeup(
            (signal) => api.getRoom(normalizedRoomId, trimmedToken, signal),
            {
              signal: wakeAbort.signal,
              onWakeStart: () => {
                if (epoch !== connectionEpoch) {
                  return;
                }
                set({ wakingUp: true, wakeElapsedMs: 0 });
              },
              onWakeProgress: (wakeElapsedMs) => {
                if (epoch !== connectionEpoch) {
                  return;
                }
                set({ wakingUp: true, wakeElapsedMs });
              },
              onWakeFinish: () => {
                if (epoch !== connectionEpoch) {
                  return;
                }
                set({ wakingUp: false, wakeElapsedMs: 0 });
              },
            }
          );
          if (epoch !== connectionEpoch) {
            return;
          }
          set({ wakingUp: false, wakeElapsedMs: 0 });
          if (!hasReceivedStompSnapshot) {
            applyRoomSnapshot(snapshot);
          }
        } catch (err) {
          if (epoch !== connectionEpoch) {
            return;
          }
          const fatal =
            err instanceof HexScriptApiError && isFatalRoomErrorCode(err.code);
          set({
            wakingUp: false,
            wakeElapsedMs: 0,
            connectionStatus: "error",
            fatalSessionError: fatal,
            errorBanner:
              err instanceof HexScriptApiError
                ? {
                    code: err.code,
                    message: err.message,
                  }
                : {
                    code: "HYDRATION_FAILED",
                    message:
                      err instanceof Error
                        ? err.message
                        : "Failed to load room state",
                  },
            serverDiagnostics:
              err instanceof HexScriptApiError ? err.diagnostics : [],
          });
          return;
        } finally {
          if (activeWakeAbort === wakeAbort) {
            activeWakeAbort = null;
          }
        }

        if (epoch !== connectionEpoch) {
          return;
        }

        const transport = transportFactory({
          wsUrl: env().wsUrl,
          roomId: normalizedRoomId,
          seatToken: trimmedToken,
          onStatusChange: (status, message) => {
            if (epoch !== connectionEpoch) {
              return;
            }
            set((state) => {
              if (status === "error" && message) {
                return {
                  connectionStatus: status,
                  errorBanner: {
                    code: "CONNECTION_ERROR",
                    message,
                  },
                };
              }
              if (
                status === "connected" &&
                (state.errorBanner?.code === "CONNECTION_ERROR" ||
                  state.errorBanner?.code === "NOT_CONNECTED" ||
                  state.errorBanner?.code === "STOMP_TRANSIENT_ERROR")
              ) {
                return {
                  connectionStatus: status,
                  errorBanner: null,
                };
              }
              return { connectionStatus: status };
            });
          },
          onState: (snapshot) => {
            if (epoch !== connectionEpoch) {
              return;
            }
            hasReceivedStompSnapshot = true;
            applyRoomSnapshot(snapshot);
          },
          onDelta: (delta) => {
            if (epoch !== connectionEpoch) {
              return;
            }
            if (applyRoomDelta(delta)) {
              hasReceivedStompSnapshot = true;
            }
          },
          onEmote: (emote) => {
            if (epoch !== connectionEpoch) {
              return;
            }
            set({ activeEmote: emote });
          },
          onErrorPayload: (payload) => {
            if (epoch !== connectionEpoch) {
              return;
            }
            applyErrorPayload(payload);
          },
          onDisconnect: () => {
            if (epoch !== connectionEpoch) {
              return;
            }
            set({ connectionStatus: "disconnected" });
          },
          onReconnectExhausted: () => {
            if (epoch !== connectionEpoch) {
              return;
            }
            const cur = get();
            if (cur.fatalSessionError || !cur.roomId || !cur.seatToken) {
              set({
                connectionStatus: "error",
                errorBanner: {
                  code: "CONNECTION_ERROR",
                  message: "Connection lost. Click Reconnect to try again.",
                },
              });
              return;
            }
            void get().connectRoom(cur.roomId, cur.seatToken, {
              preserveState: true,
            });
          },
        });

        activeTransport = transport;
        transport.activate();
      },

      reconnectRoom() {
        const { roomId, seatToken, fatalSessionError } = get();
        if (!roomId || !seatToken || fatalSessionError) {
          return;
        }
        void get().connectRoom(roomId, seatToken, { preserveState: true });
      },

      cancelWakeup() {
        connectionEpoch += 1;
        activeWakeAbort?.abort();
        activeWakeAbort = null;
        set({
          wakingUp: false,
          wakeElapsedMs: 0,
          connectionStatus: "disconnected",
        });
      },

      disconnectRoom() {
        connectionEpoch += 1;
        validationEpoch += 1;
        hasReceivedSnapshot = false;
        hasReceivedStompSnapshot = false;
        lastDeltaSyncEpochMs = 0;
        clearPendingDeltaSyncTimer();
        clearLintTimer();
        clearSubmitPlanTimer();
        activeWakeAbort?.abort();
        activeWakeAbort = null;
        validateAbort?.abort();
        validateAbort = null;
        deactivateActiveTransport();
        set({ ...INITIAL_STATE });
      },

      applySnapshot(snapshot: RoomViewResponse) {
        applyRoomSnapshot(snapshot);
      },

      applyDelta(delta: RoomDeltaMessage) {
        applyRoomDelta(delta);
      },

      setDraftPlan(script: string) {
        const state = get();
        const serverPlan = state.room?.myPlan ?? "";
        const dirty = script !== serverPlan;
        const activeRoomId = state.roomId ?? state.room?.roomId ?? null;
        if (activeRoomId) {
          if (dirty) {
            saveRoomDraft(activeRoomId, script);
          } else {
            clearRoomDraft(activeRoomId);
          }
        }
        clearLintTimer();
        set({
          draftPlan: script,
          isDirty: dirty,
          serverDiagnostics: [],
        });
        lintTimer = setTimeout(() => {
          lintTimer = null;
          if (get().draftPlan === script) {
            set({ liveDiagnostics: validateHexScript(script) });
          }
        }, 200);
      },

      async validateDraftPlan() {
        clearLintTimer();
        if (validateAbort) {
          validateAbort.abort();
        }
        const controller = new AbortController();
        validateAbort = controller;
        const targetEpoch = connectionEpoch;
        const targetValidation = ++validationEpoch;
        const targetScript = get().draftPlan;

        set({ validating: true });

        try {
          const response = await api.validatePlan(targetScript, controller.signal);
          if (
            controller.signal.aborted ||
            targetEpoch !== connectionEpoch ||
            targetValidation !== validationEpoch
          ) {
            return;
          }
          if (get().draftPlan !== targetScript) {
            set({ validating: false });
            return;
          }
          const localWarnings = validateHexScript(targetScript).filter(
            (d) => d.severity === "warning"
          );
          set({
            validating: false,
            liveDiagnostics:
              response.diagnostics.length > 0
                ? enrichDiagnosticsWithTokenSpans(
                    targetScript,
                    response.diagnostics
                  )
                : localWarnings,
          });
        } catch (err) {
          if (
            controller.signal.aborted ||
            (err instanceof Error && err.name === "AbortError") ||
            targetEpoch !== connectionEpoch ||
            targetValidation !== validationEpoch
          ) {
            return;
          }
          if (get().draftPlan !== targetScript) {
            set({ validating: false });
            return;
          }
          set({
            validating: false,
            errorBanner: {
              code:
                err instanceof HexScriptApiError
                  ? err.code
                  : "VALIDATE_FAILED",
              message:
                err instanceof Error ? err.message : "Failed to validate plan",
            },
          });
        }
      },

      submitPlan() {
        if (get().submittingPlan) {
          return;
        }
        clearSubmitPlanTimer();
        set({ submittingPlan: true, serverDiagnostics: [], errorBanner: null });
        const published = publishToRoom("plan", { script: get().draftPlan });
        if (!published) {
          set({ submittingPlan: false });
          return;
        }
        const submitEpoch = connectionEpoch;
        submitPlanTimer = setTimeout(() => {
          submitPlanTimer = null;
          if (submitEpoch === connectionEpoch && get().submittingPlan) {
            set({ submittingPlan: false });
          }
        }, SUBMIT_PLAN_TIMEOUT_MS);
      },

      executeTurn() {
        publishToRoom("turn/execute", {});
      },

      setAutoPlay(enabled: boolean) {
        publishToRoom("turn/auto-play", { enabled });
      },

      setPlayback(paused: boolean | null, speed: PlaybackSpeed | null) {
        publishToRoom("playback", { paused, speed });
      },

      stepPlayback() {
        publishToRoom("playback/step", {});
      },

      sendEmote(emote: EmoteType) {
        const room = get().room;
        if (room && room.viewerSeat < 0) {
          return;
        }
        publishToRoom("emote", { emote });
      },

      clearActiveEmote() {
        set({ activeEmote: null });
      },

      syncRoom() {
        publishToRoom("sync", {});
      },

      selectTile(coord: TileCoord | null) {
        set({ selectedTile: coord });
      },

      highlightTile(coord: TileCoord | null) {
        set({ highlightedTile: coord });
      },

      clearError() {
        set({ errorBanner: null });
      },
    };
  });
}

export const useGameStore = createGameStore();
