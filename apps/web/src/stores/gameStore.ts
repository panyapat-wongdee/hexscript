import { create } from "zustand";
import {
  HexScriptApiError,
  getRoom as defaultGetRoom,
  normalizeRoomId,
  validatePlan as defaultValidatePlan,
} from "@/lib/api";
import { getRuntimeEnv, type RuntimeEnv } from "@/lib/env";
import {
  type StompConnectionOptions,
  type StompConnectionStatus,
  type StompTransport,
  createStompTransport,
} from "@/lib/stompClient";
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
  env?: () => RuntimeEnv;
}

export interface GameStoreState {
  roomId: string | null;
  seatToken: string | null;
  connectionStatus: StompConnectionStatus;
  room: RoomViewResponse | null;
  errorBanner: ErrorBanner | null;
  draftPlan: string;
  isDirty: boolean;
  validating: boolean;
  serverDiagnostics: SyntaxDiagnostic[];
  liveDiagnostics: SyntaxDiagnostic[];
  selectedTile: TileCoord | null;
  highlightedTile: TileCoord | null;
  activeEmote: EmoteEvent | null;
}

export interface GameStoreActions {
  connectRoom: (roomId: string, seatToken: string) => Promise<void>;
  disconnectRoom: () => void;
  applySnapshot: (snapshot: RoomViewResponse) => void;
  applyDelta: (delta: RoomDeltaMessage) => void;
  setDraftPlan: (script: string) => void;
  validateDraftPlan: () => Promise<void>;
  submitPlan: () => void;
  executeTurn: () => void;
  setAutoPlay: (enabled: boolean) => void;
  setPlayback: (paused: boolean | null, speed: PlaybackSpeed | null) => void;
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
  room: null,
  errorBanner: null,
  draftPlan: "",
  isDirty: false,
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
  const env = deps.env ?? getRuntimeEnv;

  let activeTransport: StompTransport | null = null;
  let connectionEpoch = 0;
  let validationEpoch = 0;
  let hasReceivedSnapshot = false;
  let hasReceivedStompSnapshot = false;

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
      const isInitial = !hasReceivedSnapshot;
      hasReceivedSnapshot = true;

      if (isInitial || !state.isDirty || incomingPlan === state.draftPlan) {
        set({
          room: snapshot,
          draftPlan: incomingPlan,
          isDirty: false,
          serverDiagnostics: [],
        });
      } else {
        set({
          room: snapshot,
        });
      }
    }

    function applyRoomDelta(delta: RoomDeltaMessage): boolean {
      const prev = get().room;
      if (
        !prev ||
        prev.roomId !== delta.roomId ||
        (prev.stateSeq ?? 0) !== delta.baseSeq
      ) {
        publishToRoom("sync", {});
        return false;
      }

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

      set({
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
        },
      });
      return true;
    }

    function applyErrorPayload(payload: unknown) {
      if (isSyntaxCheckResponse(payload)) {
        set({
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
        set((state) => ({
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

      async connectRoom(rawRoomId: string, rawSeatToken: string) {
        const normalizedRoomId = normalizeRoomId(rawRoomId);
        const trimmedToken = rawSeatToken.trim();
        const epoch = ++connectionEpoch;
        validationEpoch += 1;
        hasReceivedSnapshot = false;
        hasReceivedStompSnapshot = false;

        deactivateActiveTransport();

        if (!normalizedRoomId || !trimmedToken) {
          set({
            ...INITIAL_STATE,
            connectionStatus: "error",
            errorBanner: {
              code: "BAD_REQUEST",
              message: "Room ID and seat token are required",
            },
          });
          return;
        }

        set({
          ...INITIAL_STATE,
          roomId: normalizedRoomId,
          seatToken: trimmedToken,
          connectionStatus: "connecting",
        });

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
                state.errorBanner?.code === "CONNECTION_ERROR"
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
        });

        activeTransport = transport;
        transport.activate();

        try {
          const snapshot = await api.getRoom(normalizedRoomId, trimmedToken);
          if (epoch !== connectionEpoch || hasReceivedStompSnapshot) {
            return;
          }
          applyRoomSnapshot(snapshot);
        } catch (err) {
          if (epoch !== connectionEpoch) {
            return;
          }
          if (err instanceof HexScriptApiError) {
            set({
              errorBanner: {
                code: err.code,
                message: err.message,
              },
              serverDiagnostics: err.diagnostics,
            });
          } else {
            set({
              errorBanner: {
                code: "HYDRATION_FAILED",
                message:
                  err instanceof Error
                    ? err.message
                    : "Failed to load room state",
              },
            });
          }
        }
      },

      disconnectRoom() {
        connectionEpoch += 1;
        validationEpoch += 1;
        hasReceivedSnapshot = false;
        hasReceivedStompSnapshot = false;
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
        const serverPlan = get().room?.myPlan ?? "";
        set({
          draftPlan: script,
          isDirty: script !== serverPlan,
          serverDiagnostics: [],
          liveDiagnostics: [],
        });
      },

      async validateDraftPlan() {
        const targetEpoch = connectionEpoch;
        const targetValidation = ++validationEpoch;
        const targetScript = get().draftPlan;

        set({ validating: true });

        try {
          const response = await api.validatePlan(targetScript);
          if (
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
            liveDiagnostics: response.diagnostics,
          });
        } catch (err) {
          if (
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
        set({ serverDiagnostics: [], errorBanner: null });
        publishToRoom("plan", { script: get().draftPlan });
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
