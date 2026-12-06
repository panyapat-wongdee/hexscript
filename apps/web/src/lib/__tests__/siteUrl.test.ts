// @vitest-environment node
import { describe, expect, it } from "vitest";
import { resolveSiteOrigin, resolveSiteUrl } from "@/lib/siteUrl";

describe("siteUrl", () => {
  it("rejects non-http/https protocols and falls back to default production URL", () => {
    expect(resolveSiteUrl("javascript:alert(1)").toString()).toBe("https://hexscript.vercel.app/");
    expect(resolveSiteUrl("data:text/html,hi").toString()).toBe("https://hexscript.vercel.app/");
    expect(resolveSiteUrl("ftp://example.com").toString()).toBe("https://hexscript.vercel.app/");
    expect(resolveSiteOrigin("not-a-url")).toBe("https://hexscript.vercel.app");
  });

  it("accepts valid http and https URLs", () => {
    expect(resolveSiteOrigin("https://play.hexscript.dev/")).toBe("https://play.hexscript.dev");
    expect(resolveSiteOrigin("http://localhost:3000")).toBe("http://localhost:3000");
  });
});
