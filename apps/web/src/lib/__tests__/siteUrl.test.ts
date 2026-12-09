// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveSiteOrigin, resolveSiteUrl } from "@/lib/siteUrl";

describe("siteUrl", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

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

  it("resolves priority NEXT_PUBLIC_SITE_URL > VERCEL_PROJECT_PRODUCTION_URL > VERCEL_URL > default", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "");
    vi.stubEnv("VERCEL_URL", "");
    expect(resolveSiteOrigin()).toBe("https://hexscript.vercel.app");

    vi.stubEnv("VERCEL_URL", "hexscript-preview-123.vercel.app");
    expect(resolveSiteOrigin()).toBe("https://hexscript-preview-123.vercel.app");

    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "play.hexscript.app");
    expect(resolveSiteOrigin()).toBe("https://play.hexscript.app");

    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://custom.hexscript.gg/");
    expect(resolveSiteOrigin()).toBe("https://custom.hexscript.gg");
  });
});
