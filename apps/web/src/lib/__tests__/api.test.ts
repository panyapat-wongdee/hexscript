import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_FETCH_TIMEOUT_MS,
  HexScriptApiError,
  checkServerHealth,
  closeRoom,
  continueVsBot,
  createRoom,
  fetchRoomReplay,
  fetchRooms,
  fillLobbyWithBot,
  getRoom,
  isWakeableColdStartError,
  joinRoom,
  leaveSpectate,
  normalizeRoomId,
  quickPlay,
  rematchRoom,
  spectateRoom,
  validatePlan,
} from "@/lib/api";
import {
  DEFAULT_GAME_CONFIG,
  isApiErrorResponse,
  isSyntaxCheckResponse,
} from "@/types/hexscript";

describe("api client", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("normalizes room IDs by trimming and uppercasing", () => {
    expect(normalizeRoomId("  ab12cd  ")).toBe("AB12CD");
    expect(normalizeRoomId("Hex-9")).toBe("HEX-9");
  });

  it("calls POST /api/rooms using configured apiUrl without double slashes", async () => {
    vi.stubEnv("NEXT_PUBLIC_API_URL", "https://api.hexscript.test///");
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          roomId: "ROOM01",
          seatToken: "tok-0",
          seatIndex: 0,
          mode: "ONE_PLAYER_BOT",
          phase: "INIT_PLANNING",
        }),
        { status: 201, headers: { "Content-Type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const created = await createRoom({
      mode: "ONE_PLAYER_BOT",
      playerName: "Alice",
      botDifficulty: "NORMAL",
      config: DEFAULT_GAME_CONFIG,
      unlimitedTimers: true,
    });

    expect(created.roomId).toBe("ROOM01");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.hexscript.test/api/rooms");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ "Content-Type": "application/json" });
    expect(JSON.parse(String(init.body))).toMatchObject({
      mode: "ONE_PLAYER_BOT",
      playerName: "Alice",
      botDifficulty: "NORMAL",
    });
  });

  it("calls POST /api/rooms/{roomId}/join with normalized roomId", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          roomId: "AB12CD",
          seatToken: "tok-1",
          seatIndex: 1,
          mode: "TWO_PLAYER_ONLINE",
          phase: "INIT_PLANNING",
        }),
        { status: 200 }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const joined = await joinRoom("  ab12cd ", { playerName: "Bob" });

    expect(joined.seatIndex).toBe(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("http://localhost:8080/api/rooms/AB12CD/join");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ playerName: "Bob" });
  });

  it("calls GET /api/rooms/{roomId} with normalized roomId and X-Seat-Token header", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          roomId: "RM99",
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
        }),
        { status: 200 }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const room = await getRoom(" rm99 ", "  seat-secret-token  ");

    expect(room.roomId).toBe("RM99");
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("http://localhost:8080/api/rooms/RM99");
    expect(init.method).toBe("GET");
    expect(init.headers).toEqual({ "X-Seat-Token": "seat-secret-token" });
  });

  it("rejects blank roomId or blank seatToken before calling fetch", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(joinRoom("   ")).rejects.toMatchObject({
      name: "HexScriptApiError",
      status: 400,
      code: "BAD_REQUEST",
    });
    await expect(getRoom("ROOM1", "   ")).rejects.toMatchObject({
      name: "HexScriptApiError",
      status: 403,
      code: "ACCESS_DENIED",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("calls POST /api/plans/validate and returns diagnostics", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          valid: false,
          diagnostics: [
            { line: 2, column: 6, message: "Expected direction, found 'north'" },
          ],
        }),
        { status: 200 }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await validatePlan("x = 1\nmove north");

    expect(result.valid).toBe(false);
    expect(result.diagnostics).toHaveLength(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("http://localhost:8080/api/plans/validate");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({
      script: "x = 1\nmove north",
    });
  });

  it("throws HexScriptApiError with status, code, and diagnostics from ApiErrorResponse", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          status: 400,
          error: "INVALID_PLAN",
          message: "Construction plan contains syntax errors",
          diagnostics: [
            { line: 1, column: 1, message: "Construction plan cannot be empty" },
          ],
        }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    let caught: unknown;
    try {
      await createRoom({});
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(HexScriptApiError);
    const apiError = caught as HexScriptApiError;
    expect(apiError.status).toBe(400);
    expect(apiError.code).toBe("INVALID_PLAN");
    expect(apiError.message).toBe("Construction plan contains syntax errors");
    expect(apiError.diagnostics).toEqual([
      { line: 1, column: 1, message: "Construction plan cannot be empty" },
    ]);
  });

  it("handles non-JSON and empty error responses safely", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("502 Bad Gateway from proxy", {
          status: 502,
          statusText: "Bad Gateway",
        })
      )
      .mockResolvedValueOnce(
        new Response("", {
          status: 500,
          statusText: "Internal Server Error",
        })
      );
    vi.stubGlobal("fetch", fetchMock);

    await expect(createRoom({})).rejects.toMatchObject({
      name: "HexScriptApiError",
      status: 502,
      code: "HTTP_502",
      message: "502 Bad Gateway from proxy",
      diagnostics: [],
    });

    await expect(createRoom({})).rejects.toMatchObject({
      name: "HexScriptApiError",
      status: 500,
      code: "HTTP_500",
      message: "Internal Server Error",
      diagnostics: [],
    });
  });

  it("handles invalid JSON on 200 OK safely", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("not-json", { status: 200 }))
    );

    await expect(validatePlan("done")).rejects.toMatchObject({
      name: "HexScriptApiError",
      status: 200,
      code: "INVALID_JSON",
    });
  });

  it("calls GET /api/health, GET /api/rooms, and DELETE /api/rooms/{roomId}", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ status: "UP", service: "hexscript-server" }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            activeCount: 1,
            maxRooms: 3,
            rooms: [
              {
                roomId: "RM101",
                mode: "TWO_PLAYER_ONLINE",
                phase: "LOBBY",
                hostName: "Alice",
                guestName: null,
                botDifficulty: null,
                joinedPlayers: 1,
                maxPlayers: 2,
                rows: 20,
                cols: 15,
                realTurn: 0,
                lastActivityEpochMs: 1_700_000_000_000,
                finishedEpochMs: null,
              },
            ],
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    const health = await checkServerHealth();
    expect(health.status).toBe("UP");

    const browser = await fetchRooms();
    expect(browser.activeCount).toBe(1);
    expect(browser.maxRooms).toBe(3);
    expect(browser.rooms[0]?.roomId).toBe("RM101");

    await expect(closeRoom(" rm101 ", "  tok-0 ")).resolves.toBeUndefined();
    const [deleteUrl, deleteInit] = fetchMock.mock.calls[2] as [
      string,
      RequestInit,
    ];
    expect(deleteUrl).toBe("http://localhost:8080/api/rooms/RM101");
    expect(deleteInit.method).toBe("DELETE");
    expect(deleteInit.headers).toEqual({ "X-Seat-Token": "tok-0" });
  });

  it("classifies transient cold-start failures cleanly without retrying domain 4xx errors", () => {
    expect(isWakeableColdStartError(new TypeError("Failed to fetch"))).toBe(
      true
    );
    expect(
      isWakeableColdStartError(new HexScriptApiError("Bad Gateway", 502))
    ).toBe(true);
    expect(
      isWakeableColdStartError(new HexScriptApiError("Service Unavailable", 503))
    ).toBe(true);
    expect(
      isWakeableColdStartError(new HexScriptApiError("Gateway Timeout", 504))
    ).toBe(true);

    expect(
      isWakeableColdStartError(
        new HexScriptApiError("Room capacity reached", 409, "ROOM_CAPACITY_REACHED")
      )
    ).toBe(false);
    expect(
      isWakeableColdStartError(new HexScriptApiError("Bad config", 400, "BAD_REQUEST"))
    ).toBe(false);
  });

  it("calls POST /api/rooms/{roomId}/bot-fill with X-Seat-Token and botDifficulty", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          roomId: "RM2P",
          mode: "ONE_PLAYER_BOT",
          phase: "INIT_PLANNING",
          viewerSeat: 0,
          realTurn: 0,
          totalTurn: 0,
          activeSeatIndex: 0,
          winnerSeat: null,
          paused: false,
          speed: "X1",
          unlimitedTimers: true,
          phaseDeadlineEpochMs: null,
          rows: 20,
          cols: 15,
          config: DEFAULT_GAME_CONFIG,
          myPlan: "",
          players: [],
          tiles: [],
          recentEvents: [],
          myVariables: {},
          currentExecutingLine: null,
        }),
        { status: 200 }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const view = await fillLobbyWithBot(" rm2p ", " tok-0 ", {
      botDifficulty: "EXPERT",
    });
    expect(view.mode).toBe("ONE_PLAYER_BOT");
    expect(view.phase).toBe("INIT_PLANNING");

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("http://localhost:8080/api/rooms/RM2P/bot-fill");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({
      "Content-Type": "application/json",
      "X-Seat-Token": "tok-0",
    });
    expect(JSON.parse(String(init.body))).toEqual({ botDifficulty: "EXPERT" });
  });

  it("calls rematch, spectate, and leaveSpectate endpoints with expected headers and URLs", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            roomId: "RM55",
            mode: "TWO_PLAYER_ONLINE",
            phase: "INIT_PLANNING",
            viewerSeat: 0,
            realTurn: 0,
            totalTurn: 0,
            activeSeatIndex: 0,
            winnerSeat: null,
            paused: false,
            speed: "X1",
            unlimitedTimers: true,
            phaseDeadlineEpochMs: null,
            rows: 10,
            cols: 10,
            config: DEFAULT_GAME_CONFIG,
            myPlan: "done",
            players: [],
            tiles: [],
            recentEvents: [],
            myVariables: {},
            currentExecutingLine: null,
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            roomId: "RM55",
            spectatorToken: "spec-1",
            seatIndex: -1,
            mode: "TWO_PLAYER_ONLINE",
            phase: "EXECUTING",
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    const rematchView = await rematchRoom(" rm55 ", " tok-0 ");
    expect(rematchView.phase).toBe("INIT_PLANNING");
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "http://localhost:8080/api/rooms/RM55/rematch",
      expect.objectContaining({
        method: "POST",
        headers: { "X-Seat-Token": "tok-0" },
      })
    );

    const specRes = await spectateRoom(" rm55 ", { viewerName: "Alice" });
    expect(specRes.seatIndex).toBe(-1);
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "http://localhost:8080/api/rooms/RM55/spectate",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ viewerName: "Alice" }),
      })
    );

    await leaveSpectate(" rm55 ", " spec-1 ");
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      "http://localhost:8080/api/rooms/RM55/spectate",
      expect.objectContaining({
        method: "DELETE",
        headers: { "X-Seat-Token": "spec-1" },
      })
    );
  });

  it("calls POST /api/rooms/{roomId}/continue-bot with X-Seat-Token and botDifficulty", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          roomId: "RM55",
          mode: "ONE_PLAYER_BOT",
          phase: "REVISION",
          forfeitedByDisconnect: false,
          canContinueVsBot: false,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const resumed = await continueVsBot(" rm55 ", " tok-0 ", {
      botDifficulty: "HARD",
    });

    expect(resumed.mode).toBe("ONE_PLAYER_BOT");
    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:8080/api/rooms/RM55/continue-bot",
      expect.objectContaining({
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Seat-Token": "tok-0",
        },
        body: JSON.stringify({ botDifficulty: "HARD" }),
      })
    );
  });

  it("calls quickPlay and fetchRoomReplay and surfaces 409 conflict cleanly", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            roomId: "QP1234",
            seatToken: "qp-tok",
            seatIndex: 1,
            mode: "TWO_PLAYER_ONLINE",
            phase: "INIT_PLANNING",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: 409,
            error: "REPLAY_NOT_READY",
            message: "Replay is only available after GAME_OVER",
            diagnostics: [],
          }),
          { status: 409, headers: { "Content-Type": "application/json" } }
        )
      );
    vi.stubGlobal("fetch", fetchMock);

    const qp = await quickPlay("Alice");
    expect(qp.roomId).toBe("QP1234");
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      expect.stringMatching(/\/api\/rooms\/quick-play$/),
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ playerName: "Alice" }),
      })
    );

    await expect(fetchRoomReplay("qp1234")).rejects.toMatchObject({
      name: "HexScriptApiError",
      status: 409,
      code: "REPLAY_NOT_READY",
    });
  });

  it("aborts hung REST requests with TimeoutError after DEFAULT_FETCH_TIMEOUT_MS and respects caller AbortSignal", async () => {
    vi.useFakeTimers();
    try {
      const hangingFetch = vi.fn((_url: string, init?: RequestInit) => {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(init.signal?.reason ?? new DOMException("Aborted", "AbortError"));
          });
        });
      });
      vi.stubGlobal("fetch", hangingFetch);

      const timedPromise = fetchRooms();
      const timedAssertion = expect(timedPromise).rejects.toMatchObject({
        name: "TimeoutError",
      });
      await vi.advanceTimersByTimeAsync(DEFAULT_FETCH_TIMEOUT_MS + 10);
      await timedAssertion;

      const callerController = new AbortController();
      const closePromise = closeRoom("RM01", "tok-0", callerController.signal);
      const closeAssertion = expect(closePromise).rejects.toBeDefined();
      callerController.abort(new Error("caller cancelled"));
      await closeAssertion;
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("error payload type guards", () => {
  it("distinguishes SyntaxCheckResponse and ApiErrorResponse payloads", () => {
    const syntaxPayload = {
      valid: false,
      diagnostics: [{ line: 1, column: 5, message: "Syntax error" }],
    };
    const apiErrorPayload = {
      status: 409,
      error: "ILLEGAL_ROOM_STATE",
      message: "Action not allowed in current phase",
      diagnostics: [],
    };

    expect(isSyntaxCheckResponse(syntaxPayload)).toBe(true);
    expect(isApiErrorResponse(syntaxPayload)).toBe(false);

    expect(isApiErrorResponse(apiErrorPayload)).toBe(true);
    expect(isSyntaxCheckResponse(apiErrorPayload)).toBe(false);

    expect(isSyntaxCheckResponse(null)).toBe(false);
    expect(isApiErrorResponse("error")).toBe(false);
    expect(isApiErrorResponse({ status: 400, error: "X", message: "Y" })).toBe(
      false
    );
  });

  it("sanitizes reverse-proxy HTML error pages into fallback message instead of leaking raw HTML", async () => {
    const htmlBody = "<!DOCTYPE html><html><head><title>502 Bad Gateway</title></head><body><h1>502</h1></body></html>";
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(htmlBody, { status: 502, headers: { "Content-Type": "text/html" } })
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchRooms()).rejects.toMatchObject({
      status: 502,
      code: "HTTP_502",
      message: "Request failed with status 502",
    });
  });
});
