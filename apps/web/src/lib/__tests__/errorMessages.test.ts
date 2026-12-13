import { describe, expect, it } from "vitest";
import { formatErrorBanner } from "@/lib/errorMessages";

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

  it("strips leading bracketed error codes from arbitrary fallback messages", () => {
    const result = formatErrorBanner({
      code: "CUSTOM_ERROR",
      message: "[ROOM_EXPIRED] Unexpected server timeout",
    });
    expect(result.severity).toBe("error");
    expect(result.message).toBe("Unexpected server timeout");
  });
});
