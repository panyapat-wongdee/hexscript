import { describe, expect, it } from "vitest";
import { resolveSiteOrigin, resolveSiteUrl } from "@/lib/siteUrl";

describe("siteUrl", () => {
  it("normalizes valid URLs and falls back cleanly on blank or malformed values", () => {
    expect(resolveSiteOrigin("https://play.hexscript.dev///")).toBe(
      "https://play.hexscript.dev"
    );
    expect(resolveSiteUrl("  http://localhost:3000/  ").toString()).toBe(
      "http://localhost:3000/"
    );
    expect(resolveSiteOrigin("   ")).toBe("https://hexscript.vercel.app");
    expect(resolveSiteOrigin("not-a-valid-url")).toBe(
      "https://hexscript.vercel.app"
    );
  });
});
