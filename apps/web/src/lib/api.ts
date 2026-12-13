import { getRuntimeEnv } from "@/lib/env";
import {
  type BotFillRequest,
  type CreateRoomRequest,
  type CreateRoomResponse,
  type HealthResponse,
  type JoinRoomRequest,
  type JoinRoomResponse,
  type RoomBrowserResponse,
  type RoomViewResponse,
  type SpectateRoomRequest,
  type SpectateRoomResponse,
  type SyntaxCheckResponse,
  type SyntaxDiagnostic,
  isApiErrorResponse,
} from "@/types/hexscript";

export class HexScriptApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly diagnostics: SyntaxDiagnostic[];

  constructor(
    message: string,
    status: number,
    code = "API_ERROR",
    diagnostics: SyntaxDiagnostic[] = []
  ) {
    super(message);
    this.name = "HexScriptApiError";
    this.status = status;
    this.code = code;
    this.diagnostics = diagnostics;
  }
}

export function normalizeRoomId(roomId: string): string {
  return roomId.trim().toUpperCase();
}

function getApiBaseUrl(): string {
  return getRuntimeEnv().apiUrl.replace(/\/+$/, "");
}

function requireRoomId(roomId: string): string {
  const normalized = normalizeRoomId(roomId);
  if (!normalized) {
    throw new HexScriptApiError("Room ID is required", 400, "BAD_REQUEST");
  }
  return normalized;
}

async function parseErrorFromResponse(response: Response): Promise<HexScriptApiError> {
  const fallbackMessage =
    response.statusText?.trim() || `Request failed with status ${response.status}`;
  let rawText = "";
  try {
    rawText = await response.text();
  } catch {
    return new HexScriptApiError(
      fallbackMessage,
      response.status,
      `HTTP_${response.status}`
    );
  }

  const trimmed = rawText.trim();
  if (!trimmed) {
    return new HexScriptApiError(
      fallbackMessage,
      response.status,
      `HTTP_${response.status}`
    );
  }

  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (isApiErrorResponse(parsed)) {
      return new HexScriptApiError(
        parsed.message || fallbackMessage,
        parsed.status,
        parsed.error || `HTTP_${response.status}`,
        parsed.diagnostics
      );
    }
    if (typeof parsed === "object" && parsed !== null) {
      const obj = parsed as Record<string, unknown>;
      const message =
        typeof obj.message === "string" && obj.message.trim()
          ? obj.message
          : fallbackMessage;
      const code =
        typeof obj.error === "string" && obj.error.trim()
          ? obj.error
          : `HTTP_${response.status}`;
      const status = typeof obj.status === "number" ? obj.status : response.status;
      return new HexScriptApiError(message, status, code);
    }
  } catch {
    // Non-JSON body (e.g. reverse proxy HTML or plain text error)
  }

  const isHtmlOrOversized =
    /^\s*<!doctype\s+html|^\s*<html|<\/html>\s*$/i.test(trimmed) ||
    trimmed.length > 300;
  return new HexScriptApiError(
    isHtmlOrOversized ? fallbackMessage : trimmed,
    response.status,
    `HTTP_${response.status}`
  );
}

export const DEFAULT_FETCH_TIMEOUT_MS = 15_000;

function createTimeoutError(timeoutMs: number): Error {
  const err = new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s`);
  err.name = "TimeoutError";
  return err;
}

async function fetchWithTimeout(
  url: string,
  init?: RequestInit,
  timeoutMs = DEFAULT_FETCH_TIMEOUT_MS
): Promise<Response> {
  const callerSignal = init?.signal ?? undefined;
  const controller = new AbortController();
  let timedOut = false;

  const onCallerAbort = () => {
    controller.abort(callerSignal?.reason);
  };

  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort(callerSignal.reason);
    } else {
      callerSignal.addEventListener("abort", onCallerAbort, { once: true });
    }
  }

  const timerId =
    !controller.signal.aborted && timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort(createTimeoutError(timeoutMs));
        }, timeoutMs)
      : null;

  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } catch (err) {
    if (timedOut) {
      throw createTimeoutError(timeoutMs);
    }
    throw err;
  } finally {
    if (timerId !== null) {
      clearTimeout(timerId);
    }
    callerSignal?.removeEventListener("abort", onCallerAbort);
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetchWithTimeout(`${getApiBaseUrl()}${path}`, init);
  if (!response.ok) {
    throw await parseErrorFromResponse(response);
  }

  const rawText = await response.text();
  try {
    return JSON.parse(rawText) as T;
  } catch {
    throw new HexScriptApiError(
      "Invalid JSON response from server",
      response.status,
      "INVALID_JSON"
    );
  }
}

export async function createRoom(
  request: CreateRoomRequest = {},
  signal?: AbortSignal
): Promise<CreateRoomResponse> {
  return requestJson<CreateRoomResponse>("/api/rooms", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(request),
    signal,
  });
}

export async function joinRoom(
  roomId: string,
  request: JoinRoomRequest = {},
  signal?: AbortSignal
): Promise<JoinRoomResponse> {
  const normalizedId = requireRoomId(roomId);
  return requestJson<JoinRoomResponse>(
    `/api/rooms/${encodeURIComponent(normalizedId)}/join`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(request),
      signal,
    }
  );
}

export async function getRoom(
  roomId: string,
  seatToken: string,
  signal?: AbortSignal
): Promise<RoomViewResponse> {
  const normalizedId = requireRoomId(roomId);
  const trimmedToken = seatToken.trim();
  if (!trimmedToken) {
    throw new HexScriptApiError("Seat token is required", 403, "ACCESS_DENIED");
  }
  return requestJson<RoomViewResponse>(
    `/api/rooms/${encodeURIComponent(normalizedId)}`,
    {
      method: "GET",
      headers: {
        "X-Seat-Token": trimmedToken,
      },
      signal,
    }
  );
}

export async function fillLobbyWithBot(
  roomId: string,
  seatToken: string,
  request: BotFillRequest = {},
  signal?: AbortSignal
): Promise<RoomViewResponse> {
  const normalizedId = requireRoomId(roomId);
  const trimmedToken = seatToken.trim();
  if (!trimmedToken) {
    throw new HexScriptApiError("Seat token is required", 403, "ACCESS_DENIED");
  }
  return requestJson<RoomViewResponse>(
    `/api/rooms/${encodeURIComponent(normalizedId)}/bot-fill`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Seat-Token": trimmedToken,
      },
      body: JSON.stringify(request),
      signal,
    }
  );
}

export async function continueVsBot(
  roomId: string,
  seatToken: string,
  request: BotFillRequest = {},
  signal?: AbortSignal
): Promise<RoomViewResponse> {
  const normalizedId = requireRoomId(roomId);
  const trimmedToken = seatToken.trim();
  if (!trimmedToken) {
    throw new HexScriptApiError("Seat token is required", 403, "ACCESS_DENIED");
  }
  return requestJson<RoomViewResponse>(
    `/api/rooms/${encodeURIComponent(normalizedId)}/continue-bot`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Seat-Token": trimmedToken,
      },
      body: JSON.stringify(request),
      signal,
    }
  );
}

export async function validatePlan(
  script: string,
  signal?: AbortSignal
): Promise<SyntaxCheckResponse> {
  return requestJson<SyntaxCheckResponse>("/api/plans/validate", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ script }),
    signal,
  });
}

export async function checkServerHealth(
  signal?: AbortSignal
): Promise<HealthResponse> {
  return requestJson<HealthResponse>("/api/health", {
    method: "GET",
    cache: "no-store",
    signal,
  });
}

export async function fetchRooms(
  signal?: AbortSignal
): Promise<RoomBrowserResponse> {
  return requestJson<RoomBrowserResponse>("/api/rooms", {
    method: "GET",
    cache: "no-store",
    signal,
  });
}

export async function closeRoom(
  roomId: string,
  seatToken: string,
  signal?: AbortSignal
): Promise<void> {
  const normalizedId = requireRoomId(roomId);
  const trimmedToken = seatToken.trim();
  if (!trimmedToken) {
    throw new HexScriptApiError("Seat token is required", 403, "ACCESS_DENIED");
  }
  const response = await fetchWithTimeout(
    `${getApiBaseUrl()}/api/rooms/${encodeURIComponent(normalizedId)}`,
    {
      method: "DELETE",
      headers: {
        "X-Seat-Token": trimmedToken,
      },
      signal,
    }
  );
  if (!response.ok) {
    throw await parseErrorFromResponse(response);
  }
}

export async function rematchRoom(
  roomId: string,
  seatToken: string,
  signal?: AbortSignal
): Promise<RoomViewResponse> {
  const normalizedId = requireRoomId(roomId);
  const trimmedToken = seatToken.trim();
  if (!trimmedToken) {
    throw new HexScriptApiError("Seat token is required", 403, "ACCESS_DENIED");
  }
  return requestJson<RoomViewResponse>(
    `/api/rooms/${encodeURIComponent(normalizedId)}/rematch`,
    {
      method: "POST",
      headers: {
        "X-Seat-Token": trimmedToken,
      },
      signal,
    }
  );
}

export async function resignRoom(
  roomId: string,
  seatToken: string,
  signal?: AbortSignal
): Promise<RoomViewResponse> {
  const normalizedId = requireRoomId(roomId);
  const trimmedToken = seatToken.trim();
  if (!trimmedToken) {
    throw new HexScriptApiError("Seat token is required", 403, "ACCESS_DENIED");
  }
  return requestJson<RoomViewResponse>(
    `/api/rooms/${encodeURIComponent(normalizedId)}/resign`,
    {
      method: "POST",
      headers: {
        "X-Seat-Token": trimmedToken,
      },
      signal,
    }
  );
}

export async function spectateRoom(
  roomId: string,
  request: SpectateRoomRequest = {},
  signal?: AbortSignal
): Promise<SpectateRoomResponse> {
  const normalizedId = requireRoomId(roomId);
  return requestJson<SpectateRoomResponse>(
    `/api/rooms/${encodeURIComponent(normalizedId)}/spectate`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(request),
      signal,
    }
  );
}

export async function leaveSpectate(
  roomId: string,
  seatToken: string,
  signal?: AbortSignal
): Promise<void> {
  const normalizedId = requireRoomId(roomId);
  const trimmedToken = seatToken.trim();
  if (!trimmedToken) {
    throw new HexScriptApiError("Seat token is required", 403, "ACCESS_DENIED");
  }
  const response = await fetchWithTimeout(
    `${getApiBaseUrl()}/api/rooms/${encodeURIComponent(normalizedId)}/spectate`,
    {
      method: "DELETE",
      headers: {
        "X-Seat-Token": trimmedToken,
      },
      signal,
    }
  );
  if (!response.ok) {
    throw await parseErrorFromResponse(response);
  }
}

export async function quickPlay(
  playerName?: string,
  signal?: AbortSignal
): Promise<JoinRoomResponse> {
  return requestJson<JoinRoomResponse>("/api/rooms/quick-play", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(playerName ? { playerName } : {}),
    signal,
  });
}

export async function fetchRoomReplay(
  roomId: string,
  signal?: AbortSignal,
  seatToken?: string | null
): Promise<import("@/lib/replay").HexScriptReplayV1> {
  const normalizedId = requireRoomId(roomId);
  const trimmedToken = seatToken?.trim();
  const headers: Record<string, string> = {};
  if (trimmedToken) {
    headers["X-Seat-Token"] = trimmedToken;
  }
  return requestJson<import("@/lib/replay").HexScriptReplayV1>(
    `/api/rooms/${encodeURIComponent(normalizedId)}/replay`,
    {
      method: "GET",
      headers: trimmedToken ? headers : undefined,
      signal,
    }
  );
}

export function isWakeableColdStartError(error: unknown): boolean {
  if (error instanceof HexScriptApiError) {
    return error.status === 502 || error.status === 503 || error.status === 504;
  }
  if (error instanceof TypeError) {
    return true;
  }
  if (error instanceof Error && error.name === "TimeoutError") {
    return true;
  }
  return false;
}
