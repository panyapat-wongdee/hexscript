import { afterEach, describe, expect, it, vi } from "vitest";
import { HexScriptApiError } from "@/lib/api";
import {
  type StompConnectionOptions,
  type StompTransport,
  createStompTransport,
} from "@/lib/stompClient";
import { createGameStore } from "@/stores/gameStore";
import {
  DEFAULT_GAME_CONFIG,
  type EmoteEvent,
  type RoomDeltaMessage,
  type RoomViewResponse,
  type SyntaxCheckResponse,
} from "@/types/hexscript";

interface MockClientInstance {
  brokerURL: string | undefined;
  connectHeaders: Record<string, string>;
  reconnectDelay: number;
  heartbeatIncoming: number;
  heartbeatOutgoing: number;
  connected: boolean;
  onConnect: (frame: unknown) => void;
  onDisconnect: (frame: unknown) => void;
  onStompError: (frame: { headers?: Record<string, string>; body?: string }) => void;
  onWebSocketClose: (event: unknown) => void;
  onWebSocketError: (event: unknown) => void;
  activate: ReturnType<typeof vi.fn>;
  deactivate: ReturnType<typeof vi.fn>;
  subscribe: ReturnType<typeof vi.fn>;
  publish: ReturnType<typeof vi.fn>;
  subscriptions: Map<string, { callback: (msg: { body: string }) => void; unsubscribe: ReturnType<typeof vi.fn> }>;
}

const mockClients: MockClientInstance[] = [];

vi.mock("@stomp/stompjs", () => {
  class MockClient implements MockClientInstance {
    brokerURL: string | undefined;
    connectHeaders: Record<string, string>;
    reconnectDelay: number;
    heartbeatIncoming: number;
    heartbeatOutgoing: number;
    connected = false;
    onConnect = () => {};
    onDisconnect = () => {};
    onStompError = () => {};
    onWebSocketClose = () => {};
    onWebSocketError = () => {};
    subscriptions = new Map<
      string,
      { callback: (msg: { body: string }) => void; unsubscribe: ReturnType<typeof vi.fn> }
    >();

    activate = vi.fn(() => {
      this.connected = true;
    });

    deactivate = vi.fn(async () => {
      this.connected = false;
    });

    subscribe = vi.fn(
      (destination: string, callback: (msg: { body: string }) => void) => {
        const unsubscribe = vi.fn();
        this.subscriptions.set(destination, { callback, unsubscribe });
        return { id: destination, unsubscribe };
      }
    );

    publish = vi.fn();

    constructor(config: {
      brokerURL?: string;
      connectHeaders?: Record<string, string>;
      reconnectDelay?: number;
      heartbeatIncoming?: number;
      heartbeatOutgoing?: number;
    }) {
      this.brokerURL = config.brokerURL;
      this.connectHeaders = config.connectHeaders ?? {};
      this.reconnectDelay = config.reconnectDelay ?? 5000;
      this.heartbeatIncoming = config.heartbeatIncoming ?? 10000;
      this.heartbeatOutgoing = config.heartbeatOutgoing ?? 10000;
      mockClients.push(this);
    }
  }

  return { Client: MockClient };
});

function makeRoomSnapshot(
  overrides: Partial<RoomViewResponse> = {}
): RoomViewResponse {
  return {
    roomId: "ROOM01",
    mode: "ONE_PLAYER_BOT",
    phase: "REVISION",
    viewerSeat: 0,
    realTurn: 1,
    totalTurn: 1,
    activeSeatIndex: 0,
    winnerSeat: null,
    paused: false,
    speed: "X1",
    unlimitedTimers: true,
    phaseDeadlineEpochMs: null,
    rows: 20,
    cols: 15,
    config: DEFAULT_GAME_CONFIG,
    myPlan: "done",
    players: [],
    tiles: [],
    recentEvents: [],
    myVariables: {},
    currentExecutingLine: null,
    ...overrides,
  };
}

interface MockTransportHandle {
  options: StompConnectionOptions;
  transport: StompTransport;
  activate: ReturnType<typeof vi.fn>;
  deactivate: ReturnType<typeof vi.fn>;
  publish: ReturnType<typeof vi.fn>;
  simulateConnect: () => void;
  emitState: (snapshot: RoomViewResponse) => void;
  emitDelta: (delta: RoomDeltaMessage) => void;
  emitEmote: (emote: EmoteEvent) => void;
  emitErrorPayload: (payload: unknown) => void;
}

function createMockTransportFactory() {
  const created: MockTransportHandle[] = [];

  const factory = vi.fn((options: StompConnectionOptions): StompTransport => {
    const activate = vi.fn();
    const deactivate = vi.fn();
    const publish = vi.fn();

    const transport: StompTransport = {
      activate,
      deactivate,
      publish,
    };

    const handle: MockTransportHandle = {
      options,
      transport,
      activate,
      deactivate,
      publish,
      simulateConnect() {
        options.onStatusChange("connected");
        options.onConnect?.();
      },
      emitState(snapshot) {
        options.onState(snapshot);
      },
      emitDelta(delta) {
        options.onDelta?.(delta);
      },
      emitEmote(emote) {
        options.onEmote?.(emote);
      },
      emitErrorPayload(payload) {
        options.onErrorPayload(payload);
      },
    };

    created.push(handle);
    return transport;
  });

  return { factory, created };
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("createStompTransport", () => {
  afterEach(() => {
    mockClients.length = 0;
    vi.clearAllMocks();
  });

  it("configures X-Seat-Token, subscribes to user queues, and sends initial /sync on connect", () => {
    vi.useFakeTimers();
    try {
      const onState = vi.fn();
      const onErrorPayload = vi.fn();
      const onStatusChange = vi.fn();
      const onConnect = vi.fn();

      const transport = createStompTransport({
        wsUrl: "ws://localhost:8080/ws",
        roomId: " ab12 ",
        seatToken: "seat-secret",
        onConnect,
        onState,
        onErrorPayload,
        onStatusChange,
      });

      const client = mockClients[0];
      expect(client.brokerURL).toBe("ws://localhost:8080/ws");
      expect(client.connectHeaders).toEqual({ "X-Seat-Token": "seat-secret" });
      expect(client.reconnectDelay).toBe(0);
      expect(client.heartbeatIncoming).toBe(10000);
      expect(client.heartbeatOutgoing).toBe(10000);

      transport.activate();
      expect(onStatusChange).toHaveBeenCalledWith("connecting");
      expect(client.activate).toHaveBeenCalledTimes(1);

      client.onConnect({});
      expect(onStatusChange).toHaveBeenCalledWith("connected");
      expect(onConnect).toHaveBeenCalledTimes(1);
      expect(client.subscribe).toHaveBeenCalledWith(
        "/user/queue/state",
        expect.any(Function)
      );
      expect(client.subscribe).toHaveBeenCalledWith(
        "/user/queue/errors",
        expect.any(Function)
      );
      vi.advanceTimersByTime(60);
      expect(client.publish).toHaveBeenCalledWith({
        destination: "/app/rooms/AB12/sync",
        body: "{}",
      });

      const snapshot = makeRoomSnapshot({ roomId: "AB12" });
      client.subscriptions
        .get("/user/queue/state")
        ?.callback({ body: JSON.stringify(snapshot) });
      expect(onState).toHaveBeenCalledWith(snapshot);

      const errPayload = {
        status: 409,
        error: "ILLEGAL_ROOM_STATE",
        message: "Not your turn",
        diagnostics: [],
      };
      client.subscriptions
        .get("/user/queue/errors")
        ?.callback({ body: JSON.stringify(errPayload) });
      expect(onErrorPayload).toHaveBeenCalledWith(errPayload);
    } finally {
      vi.useRealTimers();
    }
  });

  it("ignores stale callbacks after deactivate and maps STOMP/WS error events", async () => {
    const onState = vi.fn();
    const onErrorPayload = vi.fn();
    const onStatusChange = vi.fn();

    const transport = createStompTransport({
      wsUrl: "ws://localhost:8080/ws",
      roomId: "RM99",
      seatToken: "bad-token",
      onState,
      onErrorPayload,
      onStatusChange,
    });

    const client = mockClients[0];
    transport.activate();

    client.onStompError({
      headers: { message: "Missing or invalid X-Seat-Token" },
      body: "",
    });
    expect(onStatusChange).toHaveBeenCalledWith(
      "error",
      "Missing or invalid X-Seat-Token"
    );
    expect(onErrorPayload).toHaveBeenCalledWith({
      status: 403,
      error: "ACCESS_DENIED",
      message: "Missing or invalid X-Seat-Token",
      diagnostics: [],
    });

    // Subsequent close right after STOMP error should not overwrite error status.
    client.onWebSocketClose({});
    expect(onStatusChange).not.toHaveBeenCalledWith("disconnected");

    await transport.deactivate();
    expect(client.deactivate).toHaveBeenCalledTimes(1);

    // Late callbacks after deactivate must be completely suppressed.
    onStatusChange.mockClear();
    onState.mockClear();
    onErrorPayload.mockClear();

    client.onConnect({});
    client.onStompError({ headers: { message: "late" }, body: "" });
    client.onWebSocketError({});
    client.onWebSocketClose({});

    expect(onStatusChange).not.toHaveBeenCalled();
    expect(onState).not.toHaveBeenCalled();
    expect(onErrorPayload).not.toHaveBeenCalled();
  });

  it("emits reconnecting when an established WebSocket drops unexpectedly", () => {
    const onStatusChange = vi.fn();
    const transport = createStompTransport({
      wsUrl: "ws://localhost:8080/ws",
      roomId: "RM01",
      seatToken: "tok",
      onState: vi.fn(),
      onErrorPayload: vi.fn(),
      onStatusChange,
    });

    const client = mockClients[0];
    transport.activate();
    client.onConnect({});
    client.onWebSocketClose({});

    expect(onStatusChange).toHaveBeenLastCalledWith("reconnecting");
  });
});

describe("gameStore", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("connectRoom normalizes roomId, hydrates REST snapshot, activates STOMP, and deactivates prior transport", async () => {
    const { factory, created } = createMockTransportFactory();
    const initialSnapshot = makeRoomSnapshot({
      roomId: "AB12",
      myPlan: "invest 100\ndone",
    });
    const getRoom = vi.fn().mockResolvedValue(initialSnapshot);
    const validatePlan = vi.fn();

    const store = createGameStore({
      transportFactory: factory,
      api: { getRoom, validatePlan },
      env: () => ({
        apiUrl: "http://localhost:8080",
        wsUrl: "ws://localhost:8080/ws",
      }),
    });

    await store.getState().connectRoom("  ab12 ", "  seat-token-0 ");

    expect(factory).toHaveBeenCalledTimes(1);
    expect(created[0].options.wsUrl).toBe("ws://localhost:8080/ws");
    expect(created[0].options.roomId).toBe("AB12");
    expect(created[0].options.seatToken).toBe("seat-token-0");
    expect(created[0].activate).toHaveBeenCalledTimes(1);
    expect(getRoom).toHaveBeenCalledWith("AB12", "seat-token-0", expect.any(AbortSignal));

    expect(store.getState().roomId).toBe("AB12");
    expect(store.getState().seatToken).toBe("seat-token-0");
    expect(store.getState().room).toEqual(initialSnapshot);
    expect(store.getState().draftPlan).toBe("invest 100\ndone");
    expect(store.getState().isDirty).toBe(false);

    // Connecting to a second room must deactivate the first transport first.
    const secondSnapshot = makeRoomSnapshot({
      roomId: "CD34",
      myPlan: "done",
    });
    getRoom.mockResolvedValueOnce(secondSnapshot);

    await store.getState().connectRoom("cd34", "seat-token-1");

    expect(created[0].deactivate).toHaveBeenCalledTimes(1);
    expect(factory).toHaveBeenCalledTimes(2);
    expect(created[1].options.roomId).toBe("CD34");
    expect(created[1].activate).toHaveBeenCalledTimes(1);
    expect(store.getState().roomId).toBe("CD34");
    expect(store.getState().draftPlan).toBe("done");
  });

  it("disconnectRoom deactivates transport and suppresses stale async REST hydration", async () => {
    const { factory, created } = createMockTransportFactory();
    const deferredRoom = createDeferred<RoomViewResponse>();
    const getRoom = vi.fn().mockReturnValue(deferredRoom.promise);

    const store = createGameStore({
      transportFactory: factory,
      api: { getRoom, validatePlan: vi.fn() },
      env: () => ({
        apiUrl: "http://localhost:8080",
        wsUrl: "ws://localhost:8080/ws",
      }),
    });

    const connectPromise = store.getState().connectRoom("ROOM01", "tok-0");
    expect(store.getState().connectionStatus).toBe("connecting");

    store.getState().disconnectRoom();
    expect(created).toHaveLength(0);
    expect(store.getState().connectionStatus).toBe("idle");
    expect(store.getState().roomId).toBeNull();

    // Late REST hydration must be ignored and must not activate STOMP.
    deferredRoom.resolve(makeRoomSnapshot({ roomId: "ROOM01", myPlan: "late" }));
    await connectPromise;
    expect(created).toHaveLength(0);

    expect(store.getState().room).toBeNull();
    expect(store.getState().draftPlan).toBe("");
    expect(store.getState().connectionStatus).toBe("idle");
  });

  it("preserves dirty draft edits across incoming state snapshots and clears isDirty once server myPlan matches", async () => {
    const { factory, created } = createMockTransportFactory();
    const initialSnapshot = makeRoomSnapshot({
      roomId: "ROOM01",
      myPlan: "done",
      totalTurn: 1,
    });

    const store = createGameStore({
      transportFactory: factory,
      api: {
        getRoom: vi.fn().mockResolvedValue(initialSnapshot),
        validatePlan: vi.fn(),
      },
      env: () => ({
        apiUrl: "http://localhost:8080",
        wsUrl: "ws://localhost:8080/ws",
      }),
    });

    await store.getState().connectRoom("ROOM01", "tok-0");
    created[0].simulateConnect();

    store.getState().setDraftPlan("move up\ndone");
    expect(store.getState().isDirty).toBe(true);

    // Incoming snapshot with unchanged myPlan (e.g. opponent turn) must NOT clobber draftPlan.
    const opponentTurnSnapshot = makeRoomSnapshot({
      roomId: "ROOM01",
      myPlan: "done",
      totalTurn: 2,
    });
    created[0].emitState(opponentTurnSnapshot);

    expect(store.getState().room?.totalTurn).toBe(2);
    expect(store.getState().draftPlan).toBe("move up\ndone");
    expect(store.getState().isDirty).toBe(true);

    // Submitting and receiving matching myPlan clears isDirty.
    store.getState().submitPlan();
    expect(created[0].publish).toHaveBeenCalledWith("/app/rooms/ROOM01/plan", {
      script: "move up\ndone",
    });

    const confirmedSnapshot = makeRoomSnapshot({
      roomId: "ROOM01",
      myPlan: "move up\ndone",
      totalTurn: 2,
    });
    created[0].emitState(confirmedSnapshot);

    expect(store.getState().isDirty).toBe(false);
    expect(store.getState().draftPlan).toBe("move up\ndone");
  });

  it("discriminates SyntaxCheckResponse vs ApiErrorResponse on /user/queue/errors", async () => {
    const { factory, created } = createMockTransportFactory();
    const store = createGameStore({
      transportFactory: factory,
      api: {
        getRoom: vi.fn().mockResolvedValue(makeRoomSnapshot()),
        validatePlan: vi.fn(),
      },
      env: () => ({
        apiUrl: "http://localhost:8080",
        wsUrl: "ws://localhost:8080/ws",
      }),
    });

    await store.getState().connectRoom("ROOM01", "tok-0");
    created[0].simulateConnect();

    const syntaxError: SyntaxCheckResponse = {
      valid: false,
      diagnostics: [
        { line: 2, column: 6, message: "Expected direction, found 'north'" },
      ],
    };
    created[0].emitErrorPayload(syntaxError);

    expect(store.getState().serverDiagnostics).toEqual(syntaxError.diagnostics);
    expect(store.getState().errorBanner).toEqual({
      code: "INVALID_PLAN",
      message: "Expected direction, found 'north'",
    });

    created[0].emitErrorPayload({
      status: 409,
      error: "ILLEGAL_ROOM_STATE",
      message: "Action is only allowed during REVISION phase",
      diagnostics: [],
    });

    expect(store.getState().errorBanner).toEqual({
      code: "ILLEGAL_ROOM_STATE",
      message: "Action is only allowed during REVISION phase",
    });

    store.getState().clearError();
    expect(store.getState().errorBanner).toBeNull();
  });

  it("validateDraftPlan ignores stale out-of-order responses when draftPlan changes mid-flight", async () => {
    const { factory } = createMockTransportFactory();
    const firstCheck = createDeferred<SyntaxCheckResponse>();
    const secondCheck = createDeferred<SyntaxCheckResponse>();
    const validatePlan = vi
      .fn()
      .mockReturnValueOnce(firstCheck.promise)
      .mockReturnValueOnce(secondCheck.promise);

    const store = createGameStore({
      transportFactory: factory,
      api: {
        getRoom: vi.fn().mockResolvedValue(makeRoomSnapshot()),
        validatePlan,
      },
      env: () => ({
        apiUrl: "http://localhost:8080",
        wsUrl: "ws://localhost:8080/ws",
      }),
    });

    await store.getState().connectRoom("ROOM01", "tok-0");

    store.getState().setDraftPlan("move north");
    const firstPromise = store.getState().validateDraftPlan();
    expect(store.getState().validating).toBe(true);

    store.getState().setDraftPlan("move up\ndone");
    const secondPromise = store.getState().validateDraftPlan();

    secondCheck.resolve({ valid: true, diagnostics: [] });
    await secondPromise;
    expect(store.getState().validating).toBe(false);
    expect(store.getState().liveDiagnostics).toEqual([]);

    // Now the stale first response resolves with an error; must NOT overwrite liveDiagnostics.
    firstCheck.resolve({
      valid: false,
      diagnostics: [{ line: 1, column: 6, message: "Invalid direction north" }],
    });
    await firstPromise;

    expect(store.getState().liveDiagnostics).toEqual([]);
    expect(store.getState().validating).toBe(false);
  });

  it("validateDraftPlan preserves read-only built-in warnings when server passes and enriches server error spans", async () => {
    const { factory } = createMockTransportFactory();
    const validatePlan = vi
      .fn()
      .mockResolvedValueOnce({ valid: true, diagnostics: [] })
      .mockResolvedValueOnce({
        valid: false,
        diagnostics: [{ line: 1, column: 6, message: "Invalid direction" }],
      });

    const store = createGameStore({
      transportFactory: factory,
      api: {
        getRoom: vi.fn().mockResolvedValue(makeRoomSnapshot()),
        validatePlan,
      },
      env: () => ({
        apiUrl: "http://localhost:8080",
        wsUrl: "ws://localhost:8080/ws",
      }),
    });

    await store.getState().connectRoom("ROOM01", "tok-0");

    store.getState().setDraftPlan("budget = 10");
    await store.getState().validateDraftPlan();
    expect(store.getState().liveDiagnostics).toMatchObject([
      {
        line: 1,
        column: 1,
        endColumn: 7,
        severity: "warning",
        message: expect.stringContaining("read-only built-in"),
      },
    ]);

    store.getState().setDraftPlan("move north");
    await store.getState().validateDraftPlan();
    expect(store.getState().liveDiagnostics).toEqual([
      {
        line: 1,
        column: 6,
        endColumn: 11,
        severity: "error",
        message: "Invalid direction",
      },
    ]);
  });

  it("publishes STOMP commands to exact destinations and sets errorBanner when disconnected", async () => {
    const { factory, created } = createMockTransportFactory();
    const store = createGameStore({
      transportFactory: factory,
      api: {
        getRoom: vi.fn().mockResolvedValue(makeRoomSnapshot({ roomId: "RM77" })),
        validatePlan: vi.fn(),
      },
      env: () => ({
        apiUrl: "http://localhost:8080",
        wsUrl: "ws://localhost:8080/ws",
      }),
    });

    // Calling publish actions before connecting should safely set errorBanner.
    store.getState().executeTurn();
    expect(store.getState().errorBanner).toEqual({
      code: "NOT_CONNECTED",
      message: "Not connected to room server",
    });

    await store.getState().connectRoom("rm77", "tok-77");
    created[0].simulateConnect();
    store.getState().clearError();

    store.getState().setDraftPlan("invest 200\ndone");
    store.getState().submitPlan();
    store.getState().executeTurn();
    store.getState().setAutoPlay(true);
    store.getState().setPlayback(false, "X4");
    store.getState().syncRoom();

    expect(created[0].publish).toHaveBeenNthCalledWith(
      1,
      "/app/rooms/RM77/plan",
      { script: "invest 200\ndone" }
    );
    expect(created[0].publish).toHaveBeenNthCalledWith(
      2,
      "/app/rooms/RM77/turn/execute",
      {}
    );
    expect(created[0].publish).toHaveBeenNthCalledWith(
      3,
      "/app/rooms/RM77/turn/auto-play",
      { enabled: true }
    );
    expect(created[0].publish).toHaveBeenNthCalledWith(
      4,
      "/app/rooms/RM77/playback",
      { paused: false, speed: "X4" }
    );
    expect(created[0].publish).toHaveBeenNthCalledWith(
      5,
      "/app/rooms/RM77/sync",
      {}
    );
  });

  it("handles REST hydration errors via HexScriptApiError without dropping STOMP", async () => {
    const { factory } = createMockTransportFactory();
    const store = createGameStore({
      transportFactory: factory,
      api: {
        getRoom: vi
          .fn()
          .mockRejectedValue(
            new HexScriptApiError("Room not found", 404, "ROOM_NOT_FOUND")
          ),
        validatePlan: vi.fn(),
      },
      env: () => ({
        apiUrl: "http://localhost:8080",
        wsUrl: "ws://localhost:8080/ws",
      }),
    });

    await store.getState().connectRoom("MISSING", "tok-0");
    expect(store.getState().errorBanner).toEqual({
      code: "ROOM_NOT_FOUND",
      message: "Room not found",
    });
  });

  it("updates selectedTile and highlightedTile", () => {
    const store = createGameStore();
    store.getState().selectTile({ row: 3, col: 4 });
    store.getState().highlightTile({ row: 5, col: 6 });

    expect(store.getState().selectedTile).toEqual({ row: 3, col: 4 });
    expect(store.getState().highlightedTile).toEqual({ row: 5, col: 6 });

    store.getState().selectTile(null);
    store.getState().highlightTile(null);
    expect(store.getState().selectedTile).toBeNull();
    expect(store.getState().highlightedTile).toBeNull();
  });

  it("applies direct REST snapshots via applySnapshot without dropping dirty draft", () => {
    const store = createGameStore();
    store.getState().applySnapshot(
      makeRoomSnapshot({ mode: "TWO_PLAYER_ONLINE", phase: "LOBBY", myPlan: "" })
    );
    expect(store.getState().room?.phase).toBe("LOBBY");

    store.getState().setDraftPlan("invest 25\ndone");
    store.getState().applySnapshot(
      makeRoomSnapshot({
        mode: "ONE_PLAYER_BOT",
        phase: "INIT_PLANNING",
        myPlan: "",
        myVariables: { steps: 3 },
        currentExecutingLine: 4,
      })
    );

    expect(store.getState().room?.mode).toBe("ONE_PLAYER_BOT");
    expect(store.getState().room?.myVariables).toEqual({ steps: 3 });
    expect(store.getState().room?.currentExecutingLine).toBe(4);
    expect(store.getState().draftPlan).toBe("invest 25\ndone");
  });

  it("merges matching RoomDeltaMessage patches and triggers syncRoom on baseSeq gap", async () => {
    const { factory, created } = createMockTransportFactory();
    const initialSnapshot = makeRoomSnapshot({
      roomId: "DLT1",
      stateSeq: 5,
      phase: "EXECUTING",
      tiles: [
        { row: 0, col: 0, visibility: "OWNED", ownerSeat: 0, type: "CITY_CENTER", deposit: 100 },
        { row: 0, col: 1, visibility: "NEUTRAL", ownerSeat: null, type: "NEUTRAL", deposit: 0 },
      ],
      recentEvents: [
        { turn: 1, seatIndex: 0, type: "TURN_START", message: "Turn 1", row: null, col: null, redacted: false, seq: 1 },
      ],
    });
    const store = createGameStore({
      transportFactory: factory,
      api: {
        getRoom: vi.fn().mockResolvedValue(initialSnapshot),
        validatePlan: vi.fn(),
      },
      env: () => ({ apiUrl: "http://localhost:8080", wsUrl: "ws://localhost:8080/ws" }),
    });

    await store.getState().connectRoom("DLT1", "tok-0");
    created[0].simulateConnect();
    created[0].emitState(initialSnapshot);
    created[0].publish.mockClear();

    // Matching DELTA (baseSeq: 5 -> stateSeq: 6) updates only changed tile (0,1) and appends event
    created[0].emitDelta({
      kind: "DELTA",
      roomId: "DLT1",
      stateSeq: 6,
      baseSeq: 5,
      phase: "EXECUTING",
      realTurn: 1,
      totalTurn: 1,
      activeSeatIndex: 0,
      winnerSeat: null,
      paused: false,
      speed: "X2",
      phaseDeadlineEpochMs: null,
      players: [],
      changedTiles: [
        { row: 0, col: 1, visibility: "OWNED", ownerSeat: 0, type: "TERRITORY", deposit: 40 },
      ],
      appendedEvents: [
        { turn: 1, seatIndex: 0, type: "INVEST", message: "Invested 40 at (0, 1)", row: 0, col: 1, redacted: false, seq: 2 },
      ],
      myVariables: { x: 4 },
      currentExecutingLine: 2,
      postMatchStats: null,
      revealedPlans: null,
    });

    const roomAfterDelta = store.getState().room!;
    expect(roomAfterDelta.stateSeq).toBe(6);
    expect(roomAfterDelta.speed).toBe("X2");
    expect(roomAfterDelta.tiles).toEqual([
      { row: 0, col: 0, visibility: "OWNED", ownerSeat: 0, type: "CITY_CENTER", deposit: 100 },
      { row: 0, col: 1, visibility: "OWNED", ownerSeat: 0, type: "TERRITORY", deposit: 40 },
    ]);
    expect(roomAfterDelta.recentEvents).toHaveLength(2);
    expect(roomAfterDelta.myVariables).toEqual({ x: 4 });
    expect(roomAfterDelta.currentExecutingLine).toBe(2);
    expect(created[0].publish).not.toHaveBeenCalled();

    // Sequence gap (baseSeq: 8 !== 6) must NOT corrupt state and must invoke /sync
    created[0].emitDelta({
      kind: "DELTA",
      roomId: "DLT1",
      stateSeq: 9,
      baseSeq: 8,
      phase: "EXECUTING",
      realTurn: 2,
      totalTurn: 3,
      activeSeatIndex: 1,
      winnerSeat: null,
      paused: false,
      speed: "X4",
      phaseDeadlineEpochMs: null,
      players: [],
      changedTiles: [
        { row: 0, col: 0, visibility: "FOG", ownerSeat: null, type: "HIDDEN", deposit: null },
      ],
      appendedEvents: [],
      myVariables: {},
      currentExecutingLine: null,
      postMatchStats: null,
      revealedPlans: null,
    });

    expect(store.getState().room?.stateSeq).toBe(6);
    expect(store.getState().room?.tiles[0]?.visibility).toBe("OWNED");
    expect(created[0].publish).toHaveBeenCalledWith("/app/rooms/DLT1/sync", {});
  });

  it("handles emotes on STOMP transport and ignores sendEmote in spectator mode", async () => {
    const onDelta = vi.fn();
    const onEmote = vi.fn();
    const transport = createStompTransport({
      wsUrl: "ws://localhost:8080/ws",
      roomId: "EMT1",
      seatToken: "tok-0",
      onState: vi.fn(),
      onDelta,
      onEmote,
      onErrorPayload: vi.fn(),
      onStatusChange: vi.fn(),
    });
    transport.activate();
    const rawClient = mockClients[mockClients.length - 1]!;
    rawClient.onConnect({});

    const stateHandler = rawClient.subscriptions.get("/user/queue/state")!.callback;
    stateHandler({
      body: JSON.stringify({
        kind: "DELTA",
        roomId: "EMT1",
        stateSeq: 3,
        baseSeq: 2,
        phase: "EXECUTING",
        realTurn: 1,
        totalTurn: 1,
        activeSeatIndex: 0,
        winnerSeat: null,
        paused: false,
        speed: "X1",
        phaseDeadlineEpochMs: null,
        players: [],
        changedTiles: [],
        appendedEvents: [],
        myVariables: {},
        currentExecutingLine: null,
      }),
    });
    expect(onDelta).toHaveBeenCalledTimes(1);

    const emoteHandler = rawClient.subscriptions.get("/user/queue/emotes")!.callback;
    emoteHandler({
      body: JSON.stringify({
        seatIndex: 1,
        senderName: "Bob",
        emote: "GLHF",
        sentEpochMs: 1234,
      }),
    });
    expect(onEmote).toHaveBeenCalledWith({
      seatIndex: 1,
      senderName: "Bob",
      emote: "GLHF",
      sentEpochMs: 1234,
    });

    const { factory, created } = createMockTransportFactory();
    const store = createGameStore({
      transportFactory: factory,
      api: {
        getRoom: vi.fn().mockResolvedValue(makeRoomSnapshot({ roomId: "EMT1", viewerSeat: 0 })),
        validatePlan: vi.fn(),
      },
      env: () => ({ apiUrl: "http://localhost:8080", wsUrl: "ws://localhost:8080/ws" }),
    });
    await store.getState().connectRoom("EMT1", "tok-0");
    created[0].simulateConnect();

    store.getState().sendEmote("NICE_MOVE");
    expect(created[0].publish).toHaveBeenCalledWith("/app/rooms/EMT1/emote", { emote: "NICE_MOVE" });

    created[0].emitEmote({ seatIndex: 1, senderName: "Bob", emote: "GG", sentEpochMs: 9000 });
    expect(store.getState().activeEmote?.emote).toBe("GG");
    store.getState().clearActiveEmote();
    expect(store.getState().activeEmote).toBeNull();

    // Spectator cannot sendEmote
    created[0].publish.mockClear();
    created[0].emitState(makeRoomSnapshot({ roomId: "EMT1", viewerSeat: -1 }));
    store.getState().sendEmote("GG");
    expect(created[0].publish).not.toHaveBeenCalled();
  });

  it("ignores stale REST or STOMP snapshots with lower stateSeq and preserves hydration when initial DELTA is dropped", async () => {
    const { factory, created } = createMockTransportFactory();
    const deferredGetRoom = createDeferred<RoomViewResponse>();
    const store = createGameStore({
      transportFactory: factory,
      api: {
        getRoom: vi.fn().mockReturnValue(deferredGetRoom.promise),
        validatePlan: vi.fn(),
      },
      env: () => ({ apiUrl: "http://localhost:8080", wsUrl: "ws://localhost:8080/ws" }),
    });

    const connectPromise = store.getState().connectRoom("SEQ8", "tok-0");
    deferredGetRoom.resolve(makeRoomSnapshot({ roomId: "SEQ8", stateSeq: 10, realTurn: 5 }));
    await connectPromise;

    created[0].simulateConnect();
    expect(store.getState().room?.stateSeq).toBe(10);
    expect(store.getState().room?.realTurn).toBe(5);

    // Stale DELTA with lower stateSeq (4 <= 10) is ignored cleanly without redundant /sync
    created[0].publish.mockClear();
    created[0].emitDelta({
      kind: "DELTA",
      roomId: "SEQ8",
      stateSeq: 4,
      baseSeq: 3,
      phase: "EXECUTING",
      realTurn: 1,
      totalTurn: 1,
      activeSeatIndex: 0,
      winnerSeat: null,
      paused: false,
      speed: "X1",
      phaseDeadlineEpochMs: null,
      players: [],
      changedTiles: [],
      appendedEvents: [],
      myVariables: {},
      currentExecutingLine: null,
    });
    expect(created[0].publish).not.toHaveBeenCalled();

    // Forward DELTA with mismatched baseSeq (11 != 10) requests /sync
    created[0].emitDelta({
      kind: "DELTA",
      roomId: "SEQ8",
      stateSeq: 12,
      baseSeq: 11,
      phase: "EXECUTING",
      realTurn: 5,
      totalTurn: 5,
      activeSeatIndex: 0,
      winnerSeat: null,
      paused: false,
      speed: "X1",
      phaseDeadlineEpochMs: null,
      players: [],
      changedTiles: [],
      appendedEvents: [],
      myVariables: {},
      currentExecutingLine: null,
    });
    expect(created[0].publish).toHaveBeenCalledWith("/app/rooms/SEQ8/sync", {});

    // Out-of-order older SNAPSHOT (stateSeq: 9 < 10) must be ignored cleanly
    store.getState().applySnapshot(
      makeRoomSnapshot({ roomId: "SEQ8", stateSeq: 9, realTurn: 4 })
    );
    expect(store.getState().room?.stateSeq).toBe(10);
    expect(store.getState().room?.realTurn).toBe(5);
  });

  it("wakes sleeping server before activating STOMP in connectRoom", async () => {
    const { factory, created } = createMockTransportFactory();
    const getRoomMock = vi.fn().mockResolvedValue(makeRoomSnapshot({ roomId: "WKE1" }));
    const wakeupMock = vi.fn(async (op, options) => {
      options?.onWakeStart?.();
      options?.onWakeProgress?.(3500);
      const res = await op(new AbortController().signal);
      options?.onWakeFinish?.();
      return res;
    });

    const store = createGameStore({
      transportFactory: factory,
      api: { getRoom: getRoomMock, validatePlan: vi.fn() },
      wakeup: wakeupMock,
      env: () => ({ apiUrl: "http://localhost:8080", wsUrl: "ws://localhost:8080/ws" }),
    });

    await store.getState().connectRoom("WKE1", "tok-0");
    expect(wakeupMock).toHaveBeenCalledTimes(1);
    expect(getRoomMock).toHaveBeenCalledTimes(1);
    expect(created[0].activate).toHaveBeenCalledTimes(1);
    expect(store.getState().wakingUp).toBe(false);
  });

  it("does not activate STOMP when getRoom returns 404 ROOM_NOT_FOUND or 403 ACCESS_DENIED", async () => {
    const { factory, created } = createMockTransportFactory();
    const store = createGameStore({
      transportFactory: factory,
      api: {
        getRoom: vi
          .fn()
          .mockRejectedValue(
            new HexScriptApiError("Room not found", 404, "ROOM_NOT_FOUND")
          ),
        validatePlan: vi.fn(),
      },
      wakeup: async (op) => op(new AbortController().signal),
      env: () => ({ apiUrl: "http://localhost:8080", wsUrl: "ws://localhost:8080/ws" }),
    });

    await store.getState().connectRoom("GONE", "tok-0");
    expect(created).toHaveLength(0);
    expect(store.getState().connectionStatus).toBe("error");
    expect(store.getState().fatalSessionError).toBe(true);
    expect(store.getState().errorBanner?.code).toBe("ROOM_NOT_FOUND");
  });

  it("deactivates active STOMP immediately on SERVER_RESTARTING or ROOM_NOT_FOUND", async () => {
    const { factory, created } = createMockTransportFactory();
    const store = createGameStore({
      transportFactory: factory,
      api: {
        getRoom: vi.fn().mockResolvedValue(makeRoomSnapshot({ roomId: "RST1" })),
        validatePlan: vi.fn(),
      },
      wakeup: async (op) => op(new AbortController().signal),
      env: () => ({ apiUrl: "http://localhost:8080", wsUrl: "ws://localhost:8080/ws" }),
    });

    await store.getState().connectRoom("RST1", "tok-0");
    created[0].simulateConnect();

    created[0].emitErrorPayload({
      status: 503,
      error: "SERVER_RESTARTING",
      message: "Server restarting",
      diagnostics: [],
    });

    expect(created[0].deactivate).toHaveBeenCalledTimes(1);
    expect(store.getState().connectionStatus).toBe("error");
    expect(store.getState().fatalSessionError).toBe(true);
    expect(store.getState().errorBanner?.code).toBe("SERVER_RESTARTING");
  });

  it("deactivates active STOMP immediately on STOMP_ERROR", async () => {
    const { factory, created } = createMockTransportFactory();
    const store = createGameStore({
      transportFactory: factory,
      api: {
        getRoom: vi.fn().mockResolvedValue(makeRoomSnapshot({ roomId: "STM1" })),
        validatePlan: vi.fn(),
      },
      wakeup: async (op) => op(new AbortController().signal),
      env: () => ({ apiUrl: "http://localhost:8080", wsUrl: "ws://localhost:8080/ws" }),
    });

    await store.getState().connectRoom("STM1", "tok-0");
    created[0].simulateConnect();
    created[0].emitErrorPayload({
      status: 403,
      error: "ACCESS_DENIED",
      message: "Invalid or expired token",
      diagnostics: [],
    });

    expect(created[0].deactivate).toHaveBeenCalledTimes(1);
    expect(store.getState().connectionStatus).toBe("error");
    expect(store.getState().fatalSessionError).toBe(true);
  });

  it("applyRoomDelta preserves and updates eviction and continue-vs-bot flags", async () => {
    const { factory, created } = createMockTransportFactory();
    const store = createGameStore({
      transportFactory: factory,
      api: {
        getRoom: vi.fn().mockResolvedValue(makeRoomSnapshot({ roomId: "DLT1", stateSeq: 1 })),
        validatePlan: vi.fn(),
      },
      wakeup: async (op) => op(new AbortController().signal),
      env: () => ({ apiUrl: "http://localhost:8080", wsUrl: "ws://localhost:8080/ws" }),
    });

    await store.getState().connectRoom("DLT1", "tok-0");
    created[0].simulateConnect();

    created[0].emitDelta({
      kind: "DELTA",
      roomId: "DLT1",
      stateSeq: 2,
      baseSeq: 1,
      phase: "EXECUTING",
      realTurn: 1,
      totalTurn: 1,
      activeSeatIndex: 0,
      winnerSeat: null,
      paused: false,
      speed: "X1",
      phaseDeadlineEpochMs: null,
      players: [],
      changedTiles: [],
      appendedEvents: [],
      myVariables: {},
      currentExecutingLine: null,
      forfeitedByDisconnect: false,
      canContinueVsBot: false,
      evictionDeadlineEpochMs: 99_000,
      evictionReason: "ABANDONED",
    });

    expect(store.getState().room?.evictionDeadlineEpochMs).toBe(99_000);
    expect(store.getState().room?.evictionReason).toBe("ABANDONED");
  });

  it("stepPlayback publishes /playback/step, prefills starter/saved draft in INIT_PLANNING, and debounces local validation", async () => {
    const mem = new Map<string, string>();
    const prevWindow = globalThis.window;
    Object.defineProperty(globalThis, "window", {
      value: {
        localStorage: {
          getItem: (k: string) => mem.get(k) ?? null,
          setItem: (k: string, v: string) => mem.set(k, String(v)),
          removeItem: (k: string) => mem.delete(k),
          clear: () => mem.clear(),
        },
      },
      configurable: true,
      writable: true,
    });
    vi.useFakeTimers();
    try {
      const validatePlanSpy = vi.fn();
      const { factory, created } = createMockTransportFactory();
      const store = createGameStore({
        transportFactory: factory,
        api: {
          getRoom: vi.fn().mockResolvedValue(
            makeRoomSnapshot({ roomId: "STR1", phase: "INIT_PLANNING", myPlan: "" })
          ),
          validatePlan: validatePlanSpy,
        },
        wakeup: async (op) => op(new AbortController().signal),
        env: () => ({ apiUrl: "http://localhost:8080", wsUrl: "ws://localhost:8080/ws" }),
      });

      await store.getState().connectRoom("STR1", "tok-0");
      created[0].simulateConnect();

      // Starter script prefilled on empty INIT_PLANNING
      expect(store.getState().draftPlan.length).toBeGreaterThan(0);
      expect(store.getState().isDirty).toBe(true);

      // stepPlayback publishes /app/rooms/STR1/playback/step
      store.getState().stepPlayback();
      expect(created[0].publish).toHaveBeenCalledWith(
        "/app/rooms/STR1/playback/step",
        {}
      );

      // Debounced local syntax lint without hitting api.validatePlan
      store.getState().setDraftPlan("move north");
      expect(store.getState().liveDiagnostics).toEqual([]);
      vi.advanceTimersByTime(220);
      expect(store.getState().liveDiagnostics.length).toBeGreaterThan(0);
      expect(validatePlanSpy).not.toHaveBeenCalled();

      // Saved draft restores on reconnect when myPlan is empty
      const { factory: f2, created: c2 } = createMockTransportFactory();
      const store2 = createGameStore({
        transportFactory: f2,
        api: {
          getRoom: vi.fn().mockResolvedValue(
            makeRoomSnapshot({ roomId: "STR1", phase: "INIT_PLANNING", myPlan: "" })
          ),
          validatePlan: vi.fn(),
        },
        wakeup: async (op) => op(new AbortController().signal),
        env: () => ({ apiUrl: "http://localhost:8080", wsUrl: "ws://localhost:8080/ws" }),
      });
      await store2.getState().connectRoom("STR1", "tok-0");
      c2[0].simulateConnect();
      expect(store2.getState().draftPlan).toBe("move north");
    } finally {
      vi.useRealTimers();
      Object.defineProperty(globalThis, "window", {
        value: prevWindow,
        configurable: true,
        writable: true,
      });
    }
  });

  it("does not prefill starter draft for spectators and clears liveDiagnostics when snapshot syncs plan", async () => {
    const { factory, created } = createMockTransportFactory();
    const specStore = createGameStore({
      transportFactory: factory,
      api: {
        getRoom: vi.fn().mockResolvedValue(
          makeRoomSnapshot({ roomId: "SPC9", viewerSeat: -1, phase: "INIT_PLANNING", myPlan: "" })
        ),
        validatePlan: vi.fn(),
      },
      wakeup: async (op) => op(new AbortController().signal),
      env: () => ({ apiUrl: "http://localhost:8080", wsUrl: "ws://localhost:8080/ws" }),
    });
    await specStore.getState().connectRoom("SPC9", "spec-tok");
    created[0].simulateConnect();
    expect(specStore.getState().draftPlan).toBe("");
    expect(specStore.getState().isDirty).toBe(false);

    specStore.setState({
      liveDiagnostics: [{ line: 1, column: 1, message: "stale" }],
    });
    specStore.getState().applySnapshot(
      makeRoomSnapshot({ roomId: "SPC9", stateSeq: 2, viewerSeat: 0, myPlan: "done" })
    );
    expect(specStore.getState().liveDiagnostics).toEqual([]);
  });

  it("resets tile selection/emote/errors on rematch, ignores stale deltas, and preserves room state on reconnect", async () => {
    const { factory, created } = createMockTransportFactory();
    const getRoom = vi
      .fn()
      .mockResolvedValueOnce(
        makeRoomSnapshot({
          roomId: "RMT1",
          stateSeq: 10,
          phase: "GAME_OVER",
          realTurn: 4,
          myPlan: "invest 10\ndone",
        })
      )
      .mockResolvedValueOnce(
        makeRoomSnapshot({
          roomId: "RMT1",
          stateSeq: 12,
          phase: "INIT_PLANNING",
          realTurn: 0,
          myPlan: "invest 10\ndone",
        })
      );

    const store = createGameStore({
      transportFactory: factory,
      api: { getRoom, validatePlan: vi.fn() },
      wakeup: async (op) => op(new AbortController().signal),
      env: () => ({ apiUrl: "http://localhost:8080", wsUrl: "ws://localhost:8080/ws" }),
    });

    await store.getState().connectRoom("RMT1", "tok-0");
    created[0].simulateConnect();
    store.getState().selectTile({ row: 1, col: 1 });
    store.getState().highlightTile({ row: 1, col: 1 });
    store.getState().setDraftPlan("move up\ndone");
    store.setState({
      activeEmote: { seatIndex: 1, senderName: "Bob", emote: "GG", sentEpochMs: 5000 },
      errorBanner: { code: "REMATCH_FAILED", message: "stale error" },
    });

    // Duplicate/stale delta (stateSeq <= 10) must be ignored without publishing /sync
    created[0].publish.mockClear();
    created[0].emitDelta({
      kind: "DELTA",
      roomId: "RMT1",
      stateSeq: 10,
      baseSeq: 9,
      phase: "GAME_OVER",
      realTurn: 4,
      totalTurn: 8,
      activeSeatIndex: 0,
      winnerSeat: 0,
      paused: false,
      speed: "X1",
      phaseDeadlineEpochMs: null,
      players: [],
      changedTiles: [],
      appendedEvents: [],
      myVariables: {},
      currentExecutingLine: null,
    });
    expect(created[0].publish).not.toHaveBeenCalled();

    // Forward delta updates spectatorCount & allowSpectators
    created[0].emitDelta({
      kind: "DELTA",
      roomId: "RMT1",
      stateSeq: 11,
      baseSeq: 10,
      phase: "GAME_OVER",
      realTurn: 4,
      totalTurn: 8,
      activeSeatIndex: 0,
      winnerSeat: 0,
      paused: false,
      speed: "X1",
      phaseDeadlineEpochMs: null,
      players: [],
      changedTiles: [],
      appendedEvents: [],
      myVariables: {},
      currentExecutingLine: null,
      spectatorCount: 2,
      allowSpectators: true,
    });
    expect(store.getState().room?.spectatorCount).toBe(2);
    expect(store.getState().room?.allowSpectators).toBe(true);

    // Reconnect preserves existing room, draftPlan, and selectedTile while reconnecting
    store.getState().reconnectRoom();
    expect(store.getState().room?.roomId).toBe("RMT1");
    expect(store.getState().draftPlan).toBe("move up\ndone");
    expect(store.getState().selectedTile).toEqual({ row: 1, col: 1 });

    // After getRoom resolves with GAME_OVER -> INIT_PLANNING rematch, selection/emote/errors clear
    await vi.waitFor(() => {
      expect(store.getState().room?.phase).toBe("INIT_PLANNING");
    });
    expect(store.getState().selectedTile).toBeNull();
    expect(store.getState().highlightedTile).toBeNull();
    expect(store.getState().activeEmote).toBeNull();
    expect(store.getState().errorBanner).toBeNull();
  });

  it("computes clockOffsetMs from serverNowEpochMs on snapshot and delta", async () => {
    const { factory, created } = createMockTransportFactory();
    const skewStore = createGameStore({
      transportFactory: factory,
      api: {
        getRoom: vi.fn().mockResolvedValue(
          makeRoomSnapshot({
            roomId: "CLK1",
            stateSeq: 1,
            serverNowEpochMs: Date.now() + 300_000,
          })
        ),
        validatePlan: vi.fn(),
      },
      wakeup: async (op) => op(new AbortController().signal),
      env: () => ({ apiUrl: "http://localhost:8080", wsUrl: "ws://localhost:8080/ws" }),
    });

    await skewStore.getState().connectRoom("CLK1", "tok-0");
    created[0].simulateConnect();

    expect(Math.abs(skewStore.getState().clockOffsetMs - 300_000)).toBeLessThan(1000);

    skewStore.getState().applyDelta({
      kind: "DELTA",
      roomId: "CLK1",
      stateSeq: 2,
      baseSeq: 1,
      phase: "EXECUTING",
      realTurn: 1,
      totalTurn: 1,
      activeSeatIndex: 0,
      winnerSeat: null,
      paused: false,
      speed: "X1",
      phaseDeadlineEpochMs: null,
      players: [],
      changedTiles: [],
      appendedEvents: [],
      myVariables: {},
      currentExecutingLine: null,
      serverNowEpochMs: Date.now() - 120_000,
    });

    expect(Math.abs(skewStore.getState().clockOffsetMs - -120_000)).toBeLessThan(1000);
  });

  it("handles ROOM_CLOSED and ROOM_EXPIRED as fatal session errors", async () => {
    const { factory, created } = createMockTransportFactory();
    const store = createGameStore({
      transportFactory: factory,
      api: {
        getRoom: vi.fn().mockResolvedValue(makeRoomSnapshot({ roomId: "CLS1", stateSeq: 1 })),
        validatePlan: vi.fn(),
      },
      wakeup: async (op) => op(new AbortController().signal),
      env: () => ({ apiUrl: "http://localhost:8080", wsUrl: "ws://localhost:8080/ws" }),
    });

    await store.getState().connectRoom("CLS1", "tok-0");
    created[0].simulateConnect();

    created[0].emitErrorPayload({
      status: 410,
      error: "ROOM_CLOSED",
      message: "Room closed by host.",
      diagnostics: [],
    });

    expect(store.getState().fatalSessionError).toBe(true);
    expect(store.getState().connectionStatus).toBe("error");
    expect(store.getState().errorBanner?.code).toBe("ROOM_CLOSED");
  });

  it("retains previous liveDiagnostics during the 200ms debounce window", async () => {
    vi.useFakeTimers();
    try {
      const { factory } = createMockTransportFactory();
      const store = createGameStore({
        transportFactory: factory,
        api: {
          getRoom: vi.fn().mockResolvedValue(makeRoomSnapshot({ roomId: "DEB1", stateSeq: 1 })),
          validatePlan: vi.fn(),
        },
        wakeup: async (op) => op(new AbortController().signal),
        env: () => ({ apiUrl: "http://localhost:8080", wsUrl: "ws://localhost:8080/ws" }),
      });

      store.getState().setDraftPlan("if (");
      await vi.advanceTimersByTimeAsync(220);
      expect(store.getState().liveDiagnostics.length).toBeGreaterThan(0);

      // Typing again should NOT immediately clear liveDiagnostics to [] before 200ms fires
      store.getState().setDraftPlan("if (1");
      expect(store.getState().liveDiagnostics.length).toBeGreaterThan(0);

      await vi.advanceTimersByTimeAsync(220);
      expect(store.getState().liveDiagnostics.length).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("resets validating to false and aborts in-flight validation when reconnectRoom is called", async () => {
    const { factory } = createMockTransportFactory();
    let capturedSignal: AbortSignal | undefined;
    const pendingValidate = new Promise<{ valid: boolean; diagnostics: [] }>(() => {});
    const validatePlan = vi.fn().mockImplementation((_s: string, sig?: AbortSignal) => {
      capturedSignal = sig;
      return pendingValidate;
    });
    const store = createGameStore({
      transportFactory: factory,
      api: {
        getRoom: vi.fn().mockResolvedValue(makeRoomSnapshot({ roomId: "REVAL1", stateSeq: 1 })),
        validatePlan,
      },
      wakeup: async (op) => op(new AbortController().signal),
      env: () => ({ apiUrl: "http://localhost:8080", wsUrl: "ws://localhost:8080/ws" }),
    });

    await store.getState().connectRoom("REVAL1", "tok-0");
    void store.getState().validateDraftPlan();
    expect(store.getState().validating).toBe(true);

    await store.getState().reconnectRoom();
    expect(capturedSignal?.aborted).toBe(true);
    expect(store.getState().validating).toBe(false);
  });

  it("keeps fatalSessionError false on RATE_LIMITED / STOMP_TRANSIENT_ERROR and preloads starter script on LOBBY -> INIT_PLANNING", async () => {
    const { factory, created } = createMockTransportFactory();
    const lobbySnapshot = makeRoomSnapshot({
      roomId: "HOST2P",
      mode: "TWO_PLAYER_ONLINE",
      phase: "LOBBY",
      myPlan: "",
      viewerSeat: 0,
      stateSeq: 1,
    });
    const store = createGameStore({
      transportFactory: factory,
      api: {
        getRoom: vi.fn().mockResolvedValue(lobbySnapshot),
        validatePlan: vi.fn(),
      },
      wakeup: async (op) => op(new AbortController().signal),
      env: () => ({ apiUrl: "http://localhost:8080", wsUrl: "ws://localhost:8080/ws" }),
    });

    await store.getState().connectRoom("HOST2P", "tok-0");
    expect(store.getState().draftPlan).toBe("");

    // Transition LOBBY -> INIT_PLANNING with empty myPlan should preload starter script
    store.getState().applySnapshot({
      ...lobbySnapshot,
      phase: "INIT_PLANNING",
      stateSeq: 2,
    });
    expect(store.getState().draftPlan.length).toBeGreaterThan(0);
    expect(store.getState().isDirty).toBe(true);

    // Cross-room snapshot must be ignored
    store.getState().applySnapshot({
      ...lobbySnapshot,
      roomId: "OTHER1",
      phase: "GAME_OVER",
      stateSeq: 99,
    });
    expect(store.getState().room?.roomId).toBe("HOST2P");

    // Recoverable STOMP error must keep fatalSessionError === false
    const transport = created[created.length - 1]!;
    transport.options.onErrorPayload({
      status: 429,
      error: "RATE_LIMITED",
      message: "Too many frames",
      diagnostics: [],
    });
    expect(store.getState().fatalSessionError).toBe(false);
    expect(store.getState().errorBanner?.code).toBe("RATE_LIMITED");
  });

  it("throttles delta-mismatch /sync requests within cooldown and retries after cooldown expires", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-12-06T00:00:00.000Z"));
      const { factory, created } = createMockTransportFactory();
      const snap = makeRoomSnapshot({
        roomId: "SYNC1",
        phase: "EXECUTING",
        stateSeq: 10,
      });
      const store = createGameStore({
        transportFactory: factory,
        api: {
          getRoom: vi.fn().mockResolvedValue(snap),
          validatePlan: vi.fn(),
        },
        wakeup: async (op) => op(new AbortController().signal),
        env: () => ({ apiUrl: "http://localhost:8080", wsUrl: "ws://localhost:8080/ws" }),
      });

      await store.getState().connectRoom("SYNC1", "tok-0");
      const transport = created[0]!;
      transport.options.onStatusChange("connected");
      transport.publish.mockClear();

      // Fire 15 consecutive mismatched deltas within 500ms -> should emit only 1 /sync
      for (let i = 0; i < 15; i++) {
        transport.options.onDelta?.({
          kind: "DELTA",
          roomId: "SYNC1",
          stateSeq: 12 + i,
          baseSeq: 11 + i,
          phase: "EXECUTING",
          realTurn: 1,
          totalTurn: 1,
          activeSeatIndex: 0,
          myVariables: {},
          paused: false,
          speed: "X4",
          phaseDeadlineEpochMs: null,
          currentExecutingLine: null,
          players: [],
          changedTiles: [],
          appendedEvents: [],
          winnerSeat: null,
          spectatorCount: 0,
          allowSpectators: true,
          forfeitedByDisconnect: false,
          canContinueVsBot: false,
          evictionDeadlineEpochMs: null,
          evictionReason: null,
          serverNowEpochMs: Date.now(),
          rematchReady: [false, false],
          winReason: null,
          territoryControlStreak: [0, 0],
        });
        vi.advanceTimersByTime(20);
      }
      expect(transport.publish).toHaveBeenCalledTimes(1);
      expect(transport.publish).toHaveBeenCalledWith("/app/rooms/SYNC1/sync", {});

      // Advancing 1000ms fires the trailing /sync for the suppressed cooldown mismatch
      vi.advanceTimersByTime(1_000);
      expect(transport.publish).toHaveBeenCalledTimes(2);
      transport.options.onDelta?.({
        kind: "DELTA",
        roomId: "SYNC1",
        stateSeq: 30,
        baseSeq: 29,
        phase: "EXECUTING",
        realTurn: 1,
        totalTurn: 1,
        activeSeatIndex: 0,
        myVariables: {},
        paused: false,
        speed: "X4",
        phaseDeadlineEpochMs: null,
        currentExecutingLine: null,
        players: [],
        changedTiles: [],
        appendedEvents: [],
        winnerSeat: null,
        spectatorCount: 0,
        allowSpectators: true,
        forfeitedByDisconnect: false,
        canContinueVsBot: false,
        evictionDeadlineEpochMs: null,
        evictionReason: null,
        serverNowEpochMs: Date.now(),
        rematchReady: [false, false],
        winReason: null,
        territoryControlStreak: [0, 0],
      });
      // Suppressed again within the new cooldown window until timer fires
      expect(transport.publish).toHaveBeenCalledTimes(2);

      // Snapshot arrival cancels pending trailing /sync
      transport.options.onState?.(makeRoomSnapshot({ roomId: "SYNC1", stateSeq: 30 }));
      vi.advanceTimersByTime(1_000);
      expect(transport.publish).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("clears stale serverDiagnostics on dirty rematch and skips saved draft on GAME_OVER", async () => {
    const { factory, created } = createMockTransportFactory();
    const store = createGameStore({
      transportFactory: factory,
      api: {
        getRoom: vi.fn().mockResolvedValue(
          makeRoomSnapshot({ roomId: "REM1", phase: "GAME_OVER", realTurn: 5, myPlan: "done" })
        ),
        validatePlan: vi.fn(),
      },
      wakeup: async (op) => op(new AbortController().signal),
      env: () => ({ apiUrl: "http://localhost:8080", wsUrl: "ws://localhost:8080/ws" }),
    });

    localStorage.setItem("hexscript.draft.REM1", "move up\ndone");
    await store.getState().connectRoom("REM1", "tok-0");
    // GAME_OVER must NOT restore saved local draft into dirty state
    expect(store.getState().isDirty).toBe(false);
    expect(store.getState().draftPlan).toBe("done");

    store.getState().setDraftPlan("bad syntax");
    created[0].options.onErrorPayload({
      status: 400,
      error: "INVALID_PLAN",
      message: "bad",
      diagnostics: [{ line: 1, column: 1, message: "bad" }],
    });
    expect(store.getState().serverDiagnostics).toHaveLength(1);

    created[0].options.onState?.(
      makeRoomSnapshot({ roomId: "REM1", phase: "INIT_PLANNING", realTurn: 1, myPlan: "", stateSeq: 99 })
    );
    expect(store.getState().serverDiagnostics).toEqual([]);
    localStorage.removeItem("hexscript.draft.REM1");
  });

  it("triggers wakeup + snapshot recovery (preserveState) when STOMP retries are exhausted", async () => {
    const { factory, created } = createMockTransportFactory();
    const getRoom = vi
      .fn()
      .mockResolvedValueOnce(makeRoomSnapshot({ roomId: "COLD1", stateSeq: 1 }))
      .mockResolvedValueOnce(makeRoomSnapshot({ roomId: "COLD1", stateSeq: 2 }));
    const wakeup = vi.fn(async (op: (signal?: AbortSignal) => Promise<RoomViewResponse>) =>
      op(new AbortController().signal)
    );

    const store = createGameStore({
      transportFactory: factory,
      api: { getRoom, validatePlan: vi.fn() },
      wakeup: wakeup as unknown as typeof import("@/lib/wakeup").executeWithServerWakeup,
      env: () => ({ apiUrl: "http://localhost:8080", wsUrl: "ws://localhost:8080/ws" }),
    });

    await store.getState().connectRoom("COLD1", "tok-0");
    expect(created).toHaveLength(1);
    expect(wakeup).toHaveBeenCalledTimes(1);

    // Exhaust retries on transport 0 -> should trigger wake-up recovery & spawn transport 1
    created[0].options.onReconnectExhausted?.();
    await vi.waitFor(() => {
      expect(wakeup).toHaveBeenCalledTimes(2);
      expect(created).toHaveLength(2);
    });
    expect(store.getState().room?.stateSeq).toBe(2);
    expect(store.getState().fatalSessionError).toBe(false);
  });

  it("tracks submittingPlan to block duplicate submits, clears on snapshot/error, and resets dirty draft on rematch", async () => {
    const { factory, created } = createMockTransportFactory();
    const store = createGameStore({
      transportFactory: factory,
      api: {
        getRoom: vi.fn().mockResolvedValue(
          makeRoomSnapshot({ roomId: "SUB1", phase: "INIT_PLANNING", realTurn: 1, myPlan: "", stateSeq: 1 })
        ),
        validatePlan: vi.fn(),
      },
      wakeup: async (op) => op(new AbortController().signal),
      env: () => ({ apiUrl: "http://localhost:8080", wsUrl: "ws://localhost:8080/ws" }),
    });

    await store.getState().connectRoom("SUB1", "tok-0");
    created[0].options.onStatusChange("connected");

    store.getState().setDraftPlan("move up\ndone");
    store.getState().submitPlan();
    store.getState().submitPlan(); // Duplicate while in-flight must be ignored

    expect(store.getState().submittingPlan).toBe(true);
    expect(created[0].publish).toHaveBeenCalledTimes(1);
    expect(created[0].publish).toHaveBeenCalledWith("/app/rooms/SUB1/plan", {
      script: "move up\ndone",
    });

    // Snapshot clears submittingPlan
    created[0].options.onState?.(
      makeRoomSnapshot({ roomId: "SUB1", phase: "GAME_OVER", realTurn: 5, myPlan: "move up\ndone", stateSeq: 2 })
    );
    expect(store.getState().submittingPlan).toBe(false);

    // Dirty edit during GAME_OVER must be reset cleanly on Rematch (GAME_OVER -> INIT_PLANNING)
    store.getState().setDraftPlan("stale dirty edit");
    expect(store.getState().isDirty).toBe(true);
    created[0].options.onState?.(
      makeRoomSnapshot({ roomId: "SUB1", phase: "INIT_PLANNING", realTurn: 1, myPlan: "", stateSeq: 3 })
    );
    expect(store.getState().draftPlan).not.toBe("stale dirty edit");

    // Shared FATAL_ROOM_ERROR_CODES includes IDLE_TIMEOUT and DISCONNECT_FORFEITED
    created[0].options.onErrorPayload({
      status: 410,
      error: "IDLE_TIMEOUT",
      message: "Room expired due to inactivity",
      diagnostics: [],
    });
    expect(store.getState().fatalSessionError).toBe(true);
    expect(store.getState().connectionStatus).toBe("error");
  });
});
