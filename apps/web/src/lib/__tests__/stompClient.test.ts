import { afterEach, describe, expect, it, vi } from "vitest";
import { createStompTransport } from "@/lib/stompClient";

interface MockClientShape {
  reconnectDelay: number;
  beforeConnect?: () => void | Promise<void>;
  onConnect: (frame: unknown) => void;
  onWebSocketClose: (event: unknown) => void;
  activate: ReturnType<typeof vi.fn>;
  deactivate: ReturnType<typeof vi.fn>;
}

const mockClients: MockClientShape[] = [];

vi.mock("@stomp/stompjs", () => {
  class MockClient {
    reconnectDelay: number;
    beforeConnect?: () => void | Promise<void>;
    onConnect: (frame: unknown) => void = () => {};
    onDisconnect: (frame: unknown) => void = () => {};
    onStompError: (frame: unknown) => void = () => {};
    onWebSocketClose: (event: unknown) => void = () => {};
    onWebSocketError: (event: unknown) => void = () => {};
    activate = vi.fn();
    deactivate = vi.fn().mockResolvedValue(undefined);
    subscribe = vi.fn();
    publish = vi.fn();

    constructor(config: {
      reconnectDelay?: number;
      beforeConnect?: () => void | Promise<void>;
    }) {
      this.reconnectDelay = config.reconnectDelay ?? 5000;
      this.beforeConnect = config.beforeConnect;
      mockClients.push(this);
    }
  }
  return { Client: MockClient };
});

describe("createStompTransport backoff and max retries", () => {
  afterEach(() => {
    mockClients.length = 0;
    vi.restoreAllMocks();
  });

  it("escalates reconnectDelay 2000 -> 4000 -> 8000 -> 15000 -> 15000 and stops after 5 failed attempts", async () => {
    const statusChanges: Array<{ status: string; detail?: string }> = [];
    const transport = createStompTransport({
      wsUrl: "ws://localhost:8080/ws",
      roomId: "RM01",
      seatToken: "tok-0",
      maxReconnectAttempts: 5,
      onStatusChange: (status, detail) => statusChanges.push({ status, detail }),
      onState: vi.fn(),
      onErrorPayload: vi.fn(),
    });

    transport.activate();
    const client = mockClients[0];
    expect(client).toBeDefined();

    // Simulate 5 failed close cycles after initial connect attempt
    const observedDelays: number[] = [];
    for (let i = 0; i < 5; i++) {
      client.onWebSocketClose({ code: 1006 });
      observedDelays.push(client.reconnectDelay);
    }

    expect(observedDelays).toEqual([2000, 4000, 8000, 15000, 15000]);

    // 6th close exceeds maxReconnectAttempts=5 -> deactivates & emits error
    client.onWebSocketClose({ code: 1006 });
    expect(client.deactivate).toHaveBeenCalledTimes(1);
    expect(statusChanges.at(-1)?.status).toBe("error");
  });
});
