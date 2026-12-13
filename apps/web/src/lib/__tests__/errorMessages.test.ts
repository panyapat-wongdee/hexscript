import { describe, expect, it } from "vitest";
import { formatErrorBanner, sanitizeUserErrorMessage } from "@/lib/errorMessages";

describe("formatErrorBanner", () => {
  it("formats ROOM_EXPIRED during GAME_OVER as calm info without raw code", () => {
    const result = formatErrorBanner(
      { code: "ROOM_EXPIRED", message: "Room ABCD12 expired" },
      { phase: "GAME_OVER" }
    );
    expect(result.severity).toBe("info");
    expect(result.message).not.toContain("ROOM_EXPIRED");
    expect(result.message).toMatch(/closed automatically/i);
  });

  it("formats ROOM_EXPIRED outside GAME_OVER as warning without raw code", () => {
    const result = formatErrorBanner(
      { code: "ROOM_EXPIRED", message: "Room ABCD12 expired" },
      { phase: "REVISION" }
    );
    expect(result.severity).toBe("warning");
    expect(result.message).not.toContain("ROOM_EXPIRED");
    expect(result.message).toMatch(/no longer active/i);
  });

  it("strips leading bracketed and unbracketed error codes and formats proxy HTTP codes", () => {
    const result = formatErrorBanner({
      code: "CUSTOM_ERROR",
      message: "[ROOM_EXPIRED] Unexpected server timeout",
    });
    expect(result.severity).toBe("error");
    expect(result.message).toBe("Unexpected server timeout");

    const forfeited = formatErrorBanner({
      code: "DISCONNECT_FORFEITED",
      message: "DISCONNECT_FORFEITED: You forfeited this match due to disconnect timeout.",
    });
    expect(forfeited.severity).toBe("error");
    expect(forfeited.message).toBe("You forfeited this match due to disconnect timeout.");

    const gateway = formatErrorBanner({
      code: "HTTP_502",
      message: "Bad Gateway",
    });
    expect(gateway.severity).toBe("warning");
    expect(gateway.message).toMatch(/temporarily unavailable/i);
  });
});

describe("sanitizeUserErrorMessage", () => {
  it("handles AbortError, HexScriptApiError-shaped objects, raw [CODE] prefixes, and fallbacks", () => {
    const abortErr = new Error("Aborted");
    abortErr.name = "AbortError";
    expect(sanitizeUserErrorMessage(abortErr, "Fallback")).toBe(
      "Cancelled while waking up server."
    );

    expect(
      sanitizeUserErrorMessage(
        { code: "ROOM_EXPIRED", message: "[ROOM_EXPIRED] Room gone" },
        "Fallback"
      )
    ).toBe("This room is no longer active.");

    expect(
      sanitizeUserErrorMessage(
        new Error("[JOIN_FAILED] Room is full"),
        "Fallback"
      )
    ).toBe("Room is full");

    expect(sanitizeUserErrorMessage(null, "Fallback message")).toBe(
      "Fallback message"
    );
  });
});
