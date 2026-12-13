import type { ErrorBanner } from "@/stores/gameStore";
import type { TurnPhase } from "@/types/hexscript";

export type BannerSeverity = "info" | "warning" | "error";

export interface FormattedErrorBanner {
  message: string;
  severity: BannerSeverity;
}

const CODE_PREFIX_PATTERN = /^\s*\[[A-Z0-9_:-]+\]\s*/;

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

  return {
    severity: "error",
    message: cleanedMessage || "Something went wrong. Please try again.",
  };
}
