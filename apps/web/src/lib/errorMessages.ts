import type { ErrorBanner } from "@/stores/gameStore";
import type { TurnPhase } from "@/types/hexscript";

export type BannerSeverity = "info" | "warning" | "error";

export interface FormattedErrorBanner {
  message: string;
  severity: BannerSeverity;
}

const CODE_PREFIX_PATTERN = /^\s*(?:\[[A-Z0-9_:-]+\]|[A-Z][A-Z0-9_]{2,}:)\s*/;

/**
 * Strips raw internal error codes (such as `[ROOM_EXPIRED]`) and translates
 * technical room/transport errors into clear, player-friendly messages.
 */
export function formatErrorBanner(
  banner: ErrorBanner,
  context?: { phase?: TurnPhase }
): FormattedErrorBanner {
  const code = banner.code?.trim().toUpperCase() ?? "";
  const cleanedMessage = banner.message.replace(CODE_PREFIX_PATTERN, "").trim();

  if (code === "ROOM_EXPIRED" || code === "ROOM_CLOSED") {
    if (context?.phase === "GAME_OVER") {
      return {
        severity: "info",
        message:
          "This match room has closed automatically. You can still inspect the final board or return to the lobby.",
      };
    }
    return {
      severity: "warning",
      message: "This room is no longer active.",
    };
  }

  if (code === "ROOM_NOT_FOUND") {
    return {
      severity: "error",
      message:
        cleanedMessage || "Room not found. It may have expired or been closed.",
    };
  }

  if (code === "ACCESS_DENIED") {
    return {
      severity: "error",
      message:
        cleanedMessage || "Your seat session is no longer valid for this room.",
    };
  }

  if (code === "CONNECTION_ERROR") {
    return {
      severity: "warning",
      message:
        "Connection to the game server was interrupted. Attempting to reconnect...",
    };
  }

  if (code === "ROOM_CAPACITY_REACHED") {
    return {
      severity: "warning",
      message:
        cleanedMessage ||
        "Server room capacity reached. Join an open match or wait for a slot to open.",
    };
  }

  if (code === "DISCONNECT_FORFEITED") {
    return {
      severity: "error",
      message:
        cleanedMessage ||
        "You forfeited this match due to a disconnect timeout.",
    };
  }

  if (code === "HTTP_502" || code === "HTTP_503" || code === "HTTP_504") {
    return {
      severity: "warning",
      message:
        "Game server is temporarily unavailable or restarting. Please try again in a moment.",
    };
  }

  if (code === "TOO_MANY_REQUESTS" || code === "RATE_LIMITED" || code === "HTTP_429") {
    return {
      severity: "warning",
      message:
        cleanedMessage || "Too many requests — please wait a moment and try again.",
    };
  }

  if (code === "SERVER_RESTARTING") {
    return {
      severity: "warning",
      message:
        cleanedMessage ||
        "Game server is restarting. Please return to the lobby shortly.",
    };
  }

  if (code === "NOT_CONNECTED" || code === "STOMP_TRANSIENT_ERROR") {
    return {
      severity: "warning",
      message:
        cleanedMessage ||
        "Connection to the game server was interrupted. Attempting to reconnect...",
    };
  }

  return {
    severity: "error",
    message: cleanedMessage || "Something went wrong. Please try again.",
  };
}

/**
 * Sanitizes an unknown thrown value (HexScriptApiError, Error, AbortError, or string)
 * into a player-safe message without raw internal `[CODE]` prefixes.
 */
export function sanitizeUserErrorMessage(
  error: unknown,
  fallback: string
): string {
  if (error instanceof Error && error.name === "AbortError") {
    return "Cancelled while waking up server.";
  }
  if (
    error &&
    typeof error === "object" &&
    "message" in error &&
    typeof (error as { message: unknown }).message === "string"
  ) {
    const code =
      "code" in error && typeof (error as { code: unknown }).code === "string"
        ? (error as { code: string }).code
        : undefined;
    const rawMsg = (error as { message: string }).message;
    const formatted = formatErrorBanner({ code, message: rawMsg }).message;
    return formatted || fallback;
  }
  if (typeof error === "string") {
    const formatted = formatErrorBanner({ message: error }).message;
    return formatted || fallback;
  }
  return fallback;
}
