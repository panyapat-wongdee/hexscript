import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const clientInstances: MockClient[] = [];

class MockClient {
  public active = false;
  public connected = false;
  public onConnect?: () => void;
  public onStompError?: (frame: unknown) => void;
  public onWebSocketError?: () => void;
  public onWebSocketClose?: () => void;
  public onDisconnect?: () => void;
  public calls: string[] = [];

  constructor() {
    clientInstances.push(this);
  }

  activate = vi.fn(() => {
    this.calls.push("activate");
    if (this.active) {
      return;
    }
    this.active = true;
  });

  deactivate = vi.fn(async () => {
    this.calls.push("deactivate");
    this.active = false;
    this.connected = false;
  });

  subscribe = vi.fn(() => ({ unsubscribe: vi.fn() }));
  publish = vi.fn();
}

vi.mock("@stomp/stompjs", () => ({
  Client: MockClient,
}));

describe("createStompTransport", () => {
  beforeEach(() => {
    clientInstances.length = 0;
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("deactivates before reactivating when socket closes while client.active stays true", async () => {
    const { createStompTransport } = await import("../stompClient");
    const statuses: Array<{ status: string; detail?: string }> = [];

    const transport = createStompTransport({
      wsUrl: "ws://localhost:8080/ws",
      roomId: "room-1",
      seatToken: "token-1",
      maxReconnectAttempts: 3,
      onState: vi.fn(),
      onErrorPayload: vi.fn(),
      onStatusChange: (status, detail) => statuses.push({ status, detail }),
    });

    transport.activate();
    const client = clientInstances[0];
    expect(client.active).toBe(true);

    // Simulate successful initial connection, then an unexpected WS drop
    // where @stomp/stompjs v7 keeps client.active === true when reconnectDelay === 0.
    client.connected = true;
    client.onConnect?.();
    client.connected = false;
    client.onWebSocketClose?.();

    expect(statuses.some((s) => s.status === "reconnecting")).toBe(true);

    await vi.advanceTimersByTimeAsync(2100);

    expect(client.deactivate).toHaveBeenCalledTimes(1);
    expect(client.activate).toHaveBeenCalledTimes(2);
    expect(client.calls).toEqual(["activate", "deactivate", "activate"]);
    expect(client.active).toBe(true);
  });

  it("transitions to error after exceeding maxReconnectAttempts", async () => {
    const { createStompTransport } = await import("../stompClient");
    const statuses: Array<{ status: string; detail?: string }> = [];

    const transport = createStompTransport({
      wsUrl: "ws://localhost:8080/ws",
      roomId: "room-1",
      seatToken: "token-1",
      maxReconnectAttempts: 2,
      onState: vi.fn(),
      onErrorPayload: vi.fn(),
      onStatusChange: (status, detail) => statuses.push({ status, detail }),
    });

    transport.activate();
    const client = clientInstances[0];
    client.connected = true;
    client.onConnect?.();

    // 1st close -> schedule attempt 1
    client.onWebSocketClose?.();
    await vi.advanceTimersByTimeAsync(2100);
    // 2nd close -> schedule attempt 2
    client.onWebSocketClose?.();
    await vi.advanceTimersByTimeAsync(4100);
    // 3rd close -> exceeds maxReconnectAttempts (2)
    client.onWebSocketClose?.();

    const lastStatus = statuses[statuses.length - 1];
    expect(lastStatus.status).toBe("error");
    expect(lastStatus.detail).toContain("Connection lost");
  });

  it("cancels pending reconnect timer when deactivate is called", async () => {
    const { createStompTransport } = await import("../stompClient");

    const transport = createStompTransport({
      wsUrl: "ws://localhost:8080/ws",
      roomId: "room-1",
      seatToken: "token-1",
      maxReconnectAttempts: 3,
      onState: vi.fn(),
      onErrorPayload: vi.fn(),
      onStatusChange: vi.fn(),
    });

    transport.activate();
    const client = clientInstances[0];
    client.connected = true;
    client.onConnect?.();
    client.onWebSocketClose?.();

    await transport.deactivate();
    await vi.advanceTimersByTimeAsync(5000);

    expect(client.activate).toHaveBeenCalledTimes(1);
  });

  it("classifies recoverable rate-limit and transient STOMP errors separately from fatal auth errors", async () => {
    const { createStompTransport } = await import("../stompClient");
    const payloads: unknown[] = [];

    const transport = createStompTransport({
      wsUrl: "ws://localhost:8080/ws",
      roomId: "room-1",
      seatToken: "token-1",
      onState: vi.fn(),
      onErrorPayload: (p) => payloads.push(p),
      onStatusChange: vi.fn(),
    });

    transport.activate();
    const client = clientInstances[0];
    client.onStompError?.({ headers: { message: "STOMP send rate limit exceeded; please slow down." }, body: "" });
    client.onStompError?.({ headers: { message: "Missing or invalid X-Seat-Token" }, body: "" });
    client.onStompError?.({ headers: { message: "Temporary broker hiccup" }, body: "" });

    expect(payloads).toEqual([
      { status: 429, error: "RATE_LIMITED", message: "STOMP send rate limit exceeded; please slow down.", diagnostics: [] },
      { status: 403, error: "ACCESS_DENIED", message: "Missing or invalid X-Seat-Token", diagnostics: [] },
      { status: 503, error: "STOMP_TRANSIENT_ERROR", message: "Temporary broker hiccup", diagnostics: [] },
    ]);
  });

  it("reports reconnecting during initial-connect retry backoff and suppresses retry deactivate callbacks", async () => {
    const { createStompTransport } = await import("../stompClient");
    const statuses: string[] = [];

    const transport = createStompTransport({
      wsUrl: "ws://localhost:8080/ws",
      roomId: "room-1",
      seatToken: "token-1",
      maxReconnectAttempts: 2,
      onState: vi.fn(),
      onErrorPayload: vi.fn(),
      onStatusChange: (s) => statuses.push(s),
    });

    transport.activate();
    const client = clientInstances[0];
    // Initial handshake closes before onConnect ever fired
    client.onWebSocketClose?.();
    expect(statuses).toEqual(["connecting", "reconnecting"]);

    // When retry timer fires deactivate(), spurious close/disconnect must not bump attempts
    client.deactivate.mockImplementationOnce(() => {
      client.onWebSocketClose?.();
      client.onDisconnect?.();
      return Promise.resolve();
    });
    await vi.advanceTimersByTimeAsync(2000);
    expect(client.activate).toHaveBeenCalledTimes(2);
    expect(statuses).not.toContain("disconnected");
    expect(statuses).not.toContain("error");
  });

  it("auto-reconnects with >=4s delay after recoverable RATE_LIMITED STOMP error", async () => {
    const { createStompTransport } = await import("../stompClient");
    const statuses: string[] = [];
    const transport = createStompTransport({
      wsUrl: "ws://localhost:8080/ws",
      roomId: "RATE1",
      seatToken: "tok-0",
      onState: vi.fn(),
      onErrorPayload: vi.fn(),
      onStatusChange: (status) => statuses.push(status),
    });

    transport.activate();
    const client = clientInstances.at(-1)!;
    client.onConnect?.();

    client.onStompError?.({
      headers: { message: "Rate limit exceeded" },
      body: JSON.stringify({
        status: 429,
        error: "RATE_LIMITED",
        message: "Rate limit exceeded",
        diagnostics: [],
      }),
    });
    client.onWebSocketClose?.();

    expect(statuses).toContain("reconnecting");
    expect(statuses).not.toContain("error");

    await vi.advanceTimersByTimeAsync(3_999);
    expect(client.deactivate).toHaveBeenCalledTimes(0);

    await vi.advanceTimersByTimeAsync(1);
    expect(client.deactivate).toHaveBeenCalledTimes(1);
  });

  it("halts auto-reconnect after fatal ROOM_CLOSED STOMP error", async () => {
    const { createStompTransport } = await import("../stompClient");
    const statuses: string[] = [];
    const transport = createStompTransport({
      wsUrl: "ws://localhost:8080/ws",
      roomId: "DEAD1",
      seatToken: "tok-0",
      onState: vi.fn(),
      onErrorPayload: vi.fn(),
      onStatusChange: (status) => statuses.push(status),
    });

    transport.activate();
    const client = clientInstances.at(-1)!;
    client.onConnect?.();

    client.onStompError?.({
      headers: { message: "Room closed" },
      body: JSON.stringify({
        status: 410,
        error: "ROOM_CLOSED",
        message: "Room closed by host.",
        diagnostics: [],
      }),
    });
    client.onWebSocketClose?.();

    await vi.advanceTimersByTimeAsync(20_000);
    expect(statuses).toContain("error");
    expect(client.deactivate).toHaveBeenCalledTimes(0);
  });

  it("invokes onReconnectExhausted instead of error when retries are exhausted", async () => {
    const { createStompTransport } = await import("../stompClient");
    const statuses: string[] = [];
    const onReconnectExhausted = vi.fn();

    const transport = createStompTransport({
      wsUrl: "ws://localhost:8080/ws",
      roomId: "WAKE01",
      seatToken: "tok-0",
      maxReconnectAttempts: 1,
      onState: vi.fn(),
      onErrorPayload: vi.fn(),
      onStatusChange: (status) => statuses.push(status),
      onReconnectExhausted,
    });

    transport.activate();
    const client = clientInstances.at(-1)!;
    client.connected = true;
    client.onConnect?.();

    client.onWebSocketClose?.();
    await vi.advanceTimersByTimeAsync(2_100);
    client.onWebSocketClose?.();

    expect(onReconnectExhausted).toHaveBeenCalledTimes(1);
    expect(statuses).not.toContain("error");
  });

  it("treats INVALID_SEAT_TOKEN STOMP error as fatal without reconnecting", async () => {
    const { createStompTransport } = await import("../stompClient");
    const statuses: string[] = [];
    const transport = createStompTransport({
      wsUrl: "ws://localhost:8080/ws",
      roomId: "AUTH01",
      seatToken: "bad-tok",
      onState: vi.fn(),
      onErrorPayload: vi.fn(),
      onStatusChange: (status) => statuses.push(status),
    });

    transport.activate();
    const client = clientInstances.at(-1)!;
    client.onStompError?.({
      headers: { message: "Invalid seat token" },
      body: JSON.stringify({
        status: 403,
        error: "INVALID_SEAT_TOKEN",
        message: "Invalid seat token",
        diagnostics: [],
      }),
    });
    client.onWebSocketClose?.();

    await vi.advanceTimersByTimeAsync(20_000);
    expect(statuses).toContain("error");
    expect(client.deactivate).toHaveBeenCalledTimes(0);
  });

  it("defers initial /sync after subscribing and cancels pending /sync on deactivate", async () => {
    const { createStompTransport } = await import("../stompClient");
    const transport = createStompTransport({
      wsUrl: "ws://localhost:8080/ws",
      roomId: "SYNC99",
      seatToken: "tok-0",
      syncDelayMs: 50,
      onState: vi.fn(),
      onErrorPayload: vi.fn(),
      onStatusChange: vi.fn(),
    });

    transport.activate();
    const client = clientInstances.at(-1)!;
    client.connected = true;
    client.onConnect?.();

    // Subscribed immediately, but /sync deferred by 50ms
    expect(client.subscribe).toHaveBeenCalled();
    expect(client.publish).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(50);
    expect(client.publish).toHaveBeenCalledWith({
      destination: "/app/rooms/SYNC99/sync",
      body: "{}",
    });

    // Reconnect and deactivate before 50ms -> pending /sync must be cancelled
    client.publish.mockClear();
    client.onConnect?.();
    await transport.deactivate();
    await vi.advanceTimersByTimeAsync(100);
    expect(client.publish).not.toHaveBeenCalled();
  });

  it("classifies DISCONNECT_FORFEITED STOMP errors as fatal 403 without reconnect loop", async () => {
    const { classifyStompFallbackError, FATAL_ROOM_ERROR_CODES } = await import(
      "../stompClient"
    );
    const classified = classifyStompFallbackError(
      "DISCONNECT_FORFEITED: You forfeited this match due to disconnect timeout."
    );
    expect(classified.status).toBe(403);
    expect(classified.error).toBe("DISCONNECT_FORFEITED");
    expect(FATAL_ROOM_ERROR_CODES.has(classified.error)).toBe(true);
  });
});
