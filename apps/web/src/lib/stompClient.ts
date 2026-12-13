import { Client, type IFrame, type IMessage, type StompSubscription } from "@stomp/stompjs";
import { normalizeRoomId } from "@/lib/api";
import type {
  ApiErrorResponse,
  EmoteEvent,
  RoomDeltaMessage,
  RoomViewResponse,
} from "@/types/hexscript";

export type StompConnectionStatus =
  | "idle"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "disconnected"
  | "error";

export interface StompConnectionOptions {
  wsUrl: string;
  roomId: string;
  seatToken: string;
  maxReconnectAttempts?: number;
  syncDelayMs?: number;
  onConnect?: () => void;
  onState: (room: RoomViewResponse) => void;
  onDelta?: (delta: RoomDeltaMessage) => void;
  onEmote?: (emote: EmoteEvent) => void;
  onErrorPayload: (payload: unknown) => void;
  onStatusChange: (status: StompConnectionStatus, message?: string) => void;
  onDisconnect?: () => void;
  onReconnectExhausted?: () => void;
}

export interface StompTransport {
  activate(): void;
  deactivate(): Promise<void> | void;
  publish(destination: string, body?: unknown): void;
  reconnect?: () => void;
}

export function classifyStompFallbackError(message: string): ApiErrorResponse {
  const normalized = message.toLowerCase();
  if (/rate limit|too many|slow down/.test(normalized)) {
    return {
      status: 429,
      error: "RATE_LIMITED",
      message,
      diagnostics: [],
    };
  }
  if (/disconnect_forfeited|forfeited/.test(normalized)) {
    return {
      status: 403,
      error: "DISCONNECT_FORFEITED",
      message,
      diagnostics: [],
    };
  }
  if (
    /missing or invalid x-seat-token|revoked|expired|not found|room closed|not authorized|unauthorized/.test(
      normalized
    )
  ) {
    return {
      status: 403,
      error: "ACCESS_DENIED",
      message,
      diagnostics: [],
    };
  }
  return {
    status: 503,
    error: "STOMP_TRANSIENT_ERROR",
    message,
    diagnostics: [],
  };
}

function safeParseJson(raw: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(raw) as unknown };
  } catch {
    return { ok: false };
  }
}

function isRoomViewPayload(value: unknown): value is RoomViewResponse {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    candidate.kind !== "DELTA" &&
    typeof candidate.roomId === "string" &&
    typeof candidate.phase === "string" &&
    Array.isArray(candidate.players) &&
    Array.isArray(candidate.tiles)
  );
}

function isRoomDeltaPayload(value: unknown): value is RoomDeltaMessage {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    candidate.kind === "DELTA" &&
    typeof candidate.roomId === "string" &&
    typeof candidate.stateSeq === "number" &&
    typeof candidate.baseSeq === "number" &&
    typeof candidate.phase === "string" &&
    Array.isArray(candidate.players) &&
    Array.isArray(candidate.changedTiles) &&
    Array.isArray(candidate.appendedEvents)
  );
}

function isEmotePayload(value: unknown): value is EmoteEvent {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.seatIndex === "number" &&
    typeof candidate.senderName === "string" &&
    typeof candidate.emote === "string" &&
    typeof candidate.sentEpochMs === "number"
  );
}

const RECONNECT_DELAYS_MS = [2000, 4000, 8000, 15000, 15000];
const DEFAULT_SYNC_DELAY_MS = 50;

export const FATAL_ROOM_ERROR_CODES = new Set([
  "ACCESS_DENIED",
  "ROOM_ACCESS_DENIED",
  "INVALID_SEAT_TOKEN",
  "UNAUTHORIZED",
  "ROOM_NOT_FOUND",
  "ROOM_CLOSED",
  "ROOM_EXPIRED",
  "SERVER_RESTARTING",
  "IDLE_TIMEOUT",
  "DISCONNECT_FORFEITED",
]);

/**
 * Creates a single-room STOMP-over-WebSocket transport backed by `@stomp/stompjs`.
 */
export function createStompTransport(
  options: StompConnectionOptions
): StompTransport {
  const normalizedRoomId = normalizeRoomId(options.roomId);
  const maxReconnectAttempts = options.maxReconnectAttempts ?? 5;
  const syncDelayMs = options.syncDelayMs ?? DEFAULT_SYNC_DELAY_MS;
  let disposed = false;
  let manualReconnectPending = false;
  let retryDeactivatePending = false;
  let stompErrorActive = false;
  let pendingMinReconnectDelayMs = 0;
  let reconnectAttempts = 0;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let syncTimer: ReturnType<typeof setTimeout> | null = null;
  let subscriptions: StompSubscription[] = [];

  const clearReconnectTimer = () => {
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };

  const clearSyncTimer = () => {
    if (syncTimer !== null) {
      clearTimeout(syncTimer);
      syncTimer = null;
    }
  };

  const clearSubscriptions = () => {
    for (const sub of subscriptions) {
      try {
        sub.unsubscribe();
      } catch {
        // Ignore unsubscribe failures on an already-closed socket.
      }
    }
    subscriptions = [];
  };

  const normalizedWsUrl = options.wsUrl.trim().replace(/\/+$/, "");
  const client = new Client({
    brokerURL: normalizedWsUrl,
    connectHeaders: {
      "X-Seat-Token": options.seatToken,
    },
    reconnectDelay: 0,
    heartbeatIncoming: 10000,
    heartbeatOutgoing: 10000,
  });

  client.onConnect = () => {
    if (disposed) {
      return;
    }

    stompErrorActive = false;
    pendingMinReconnectDelayMs = 0;
    reconnectAttempts = 0;
    clearReconnectTimer();
    clearSubscriptions();

    subscriptions = [
      client.subscribe("/user/queue/state", (message: IMessage) => {
        if (disposed) {
          return;
        }
        const parsed = safeParseJson(message.body);
        if (!parsed.ok) {
          options.onErrorPayload({
            status: 500,
            error: "INVALID_STATE_PAYLOAD",
            message: "Received malformed room state from server",
            diagnostics: [],
          });
          return;
        }
        if (isRoomDeltaPayload(parsed.value)) {
          options.onDelta?.(parsed.value);
          return;
        }
        if (isRoomViewPayload(parsed.value)) {
          options.onState(parsed.value);
          return;
        }
        options.onErrorPayload({
          status: 500,
          error: "INVALID_STATE_PAYLOAD",
          message: "Received malformed room state from server",
          diagnostics: [],
        });
      }),
      client.subscribe("/user/queue/emotes", (message: IMessage) => {
        if (disposed) {
          return;
        }
        const parsed = safeParseJson(message.body);
        if (parsed.ok && isEmotePayload(parsed.value)) {
          options.onEmote?.(parsed.value);
        }
      }),
      client.subscribe("/user/queue/errors", (message: IMessage) => {
        if (disposed) {
          return;
        }
        const parsed = safeParseJson(message.body);
        if (parsed.ok) {
          options.onErrorPayload(parsed.value);
        } else {
          options.onErrorPayload({
            status: 500,
            error: "SERVER_ERROR",
            message: message.body.trim() || "Server returned an unreadable error",
            diagnostics: [],
          });
        }
      }),
    ];

    options.onStatusChange("connected");
    options.onConnect?.();

    clearSyncTimer();
    const publishSync = () => {
      if (disposed || !client.connected) {
        return;
      }
      client.publish({
        destination: `/app/rooms/${normalizedRoomId}/sync`,
        body: "{}",
      });
    };
    if (syncDelayMs > 0) {
      syncTimer = setTimeout(() => {
        syncTimer = null;
        publishSync();
      }, syncDelayMs);
    } else {
      publishSync();
    }
  };

  client.onStompError = (frame: IFrame) => {
    if (disposed) {
      return;
    }

    const headerMsg = frame.headers?.message?.trim();
    const bodyText = frame.body?.trim();
    const fallbackMessage = headerMsg || bodyText || "STOMP broker error";

    let errorPayload: unknown;
    if (bodyText) {
      const parsed = safeParseJson(bodyText);
      errorPayload = parsed.ok ? parsed.value : classifyStompFallbackError(fallbackMessage);
    } else {
      errorPayload = classifyStompFallbackError(fallbackMessage);
    }

    const errorCode =
      typeof errorPayload === "object" &&
      errorPayload !== null &&
      "error" in errorPayload &&
      typeof (errorPayload as { error?: unknown }).error === "string"
        ? (errorPayload as { error: string }).error
        : undefined;

    const isFatal = errorCode !== undefined && FATAL_ROOM_ERROR_CODES.has(errorCode);
    if (isFatal) {
      stompErrorActive = true;
      pendingMinReconnectDelayMs = 0;
      options.onStatusChange("error", fallbackMessage);
    } else {
      stompErrorActive = false;
      pendingMinReconnectDelayMs = errorCode === "RATE_LIMITED" ? 4_000 : 0;
      options.onStatusChange("reconnecting", fallbackMessage);
    }

    options.onErrorPayload(errorPayload);
  };

  client.onWebSocketError = () => {
    if (disposed || manualReconnectPending || retryDeactivatePending || stompErrorActive) {
      return;
    }
    options.onStatusChange("reconnecting");
  };

  client.onWebSocketClose = () => {
    if (disposed || manualReconnectPending || retryDeactivatePending || stompErrorActive) {
      return;
    }
    reconnectAttempts += 1;
    if (reconnectAttempts > maxReconnectAttempts) {
      disposed = true;
      pendingMinReconnectDelayMs = 0;
      clearReconnectTimer();
      clearSyncTimer();
      clearSubscriptions();
      void client.deactivate();
      if (options.onReconnectExhausted) {
        options.onReconnectExhausted();
      } else {
        options.onStatusChange("error", "Connection lost. Click Reconnect to try again.");
      }
      return;
    }
    const delayIdx = Math.min(reconnectAttempts - 1, RECONNECT_DELAYS_MS.length - 1);
    const delayMs = Math.max(RECONNECT_DELAYS_MS[delayIdx], pendingMinReconnectDelayMs);
    pendingMinReconnectDelayMs = 0;
    clearReconnectTimer();
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (!disposed && !stompErrorActive) {
        retryDeactivatePending = true;
        void client.deactivate().finally(() => {
          retryDeactivatePending = false;
          if (!disposed && !stompErrorActive) {
            client.activate();
          }
        });
      }
    }, delayMs);
    options.onStatusChange("reconnecting");
  };

  client.onDisconnect = () => {
    if (disposed || manualReconnectPending || retryDeactivatePending) {
      return;
    }
    clearReconnectTimer();
    options.onStatusChange("disconnected");
    options.onDisconnect?.();
  };

  return {
    activate() {
      if (disposed) {
        return;
      }
      retryDeactivatePending = false;
      stompErrorActive = false;
      pendingMinReconnectDelayMs = 0;
      reconnectAttempts = 0;
      clearReconnectTimer();
      options.onStatusChange("connecting");
      client.activate();
    },

    reconnect() {
      disposed = false;
      manualReconnectPending = true;
      retryDeactivatePending = false;
      stompErrorActive = false;
      pendingMinReconnectDelayMs = 0;
      reconnectAttempts = 0;
      clearReconnectTimer();
      clearSyncTimer();
      clearSubscriptions();
      options.onStatusChange("connecting");
      void client.deactivate().finally(() => {
        manualReconnectPending = false;
        if (!disposed) {
          client.activate();
        }
      });
    },

    deactivate() {
      manualReconnectPending = false;
      retryDeactivatePending = false;
      if (disposed) {
        return;
      }
      disposed = true;
      pendingMinReconnectDelayMs = 0;
      clearReconnectTimer();
      clearSyncTimer();
      clearSubscriptions();
      return client.deactivate();
    },

    publish(destination: string, body?: unknown) {
      if (disposed || !client.connected) {
        throw new Error("STOMP transport is not connected");
      }
      const serialized =
        body === undefined
          ? "{}"
          : typeof body === "string"
            ? body
            : JSON.stringify(body);
      client.publish({
        destination,
        body: serialized,
      });
    },
  };
}
