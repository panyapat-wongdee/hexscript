import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getRuntimeEnv } from "@/lib/env";

describe("getRuntimeEnv", () => {
  const originalApiUrl = process.env.NEXT_PUBLIC_API_URL;
  const originalWsUrl = process.env.NEXT_PUBLIC_WS_URL;

  beforeEach(() => {
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    if (originalApiUrl === undefined) {
      delete process.env.NEXT_PUBLIC_API_URL;
    } else {
      process.env.NEXT_PUBLIC_API_URL = originalApiUrl;
    }
    if (originalWsUrl === undefined) {
      delete process.env.NEXT_PUBLIC_WS_URL;
    } else {
      process.env.NEXT_PUBLIC_WS_URL = originalWsUrl;
    }
  });

  it("falls back to default local backend URLs when env vars are unset", () => {
    delete process.env.NEXT_PUBLIC_API_URL;
    delete process.env.NEXT_PUBLIC_WS_URL;

    expect(getRuntimeEnv()).toEqual({
      apiUrl: "http://localhost:8080",
      wsUrl: "ws://localhost:8080/ws",
    });
  });

  it("uses configured NEXT_PUBLIC_API_URL and NEXT_PUBLIC_WS_URL when provided", () => {
    vi.stubEnv("NEXT_PUBLIC_API_URL", "https://api.hexscript.example");
    vi.stubEnv("NEXT_PUBLIC_WS_URL", "wss://api.hexscript.example/ws");

    expect(getRuntimeEnv()).toEqual({
      apiUrl: "https://api.hexscript.example",
      wsUrl: "wss://api.hexscript.example/ws",
    });
  });

  it("trims whitespace and falls back when env vars are blank", () => {
    vi.stubEnv("NEXT_PUBLIC_API_URL", "   ");
    vi.stubEnv("NEXT_PUBLIC_WS_URL", "  ws://127.0.0.1:9090/ws  ");

    expect(getRuntimeEnv()).toEqual({
      apiUrl: "http://localhost:8080",
      wsUrl: "ws://127.0.0.1:9090/ws",
    });
  });
});
