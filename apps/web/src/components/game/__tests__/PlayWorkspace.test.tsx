import { useEffect } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createGameStore } from "@/stores/gameStore";
import { loadSeatSession, saveSeatSession } from "@/lib/storage";
import type { StompConnectionOptions, StompTransport } from "@/lib/stompClient";
import type { RoomViewResponse } from "@/types/hexscript";
import { DEFAULT_GAME_CONFIG } from "@/types/hexscript";

const mockJoinRoom = vi.fn();
const mockCloseRoom = vi.fn();
const mockFillLobbyWithBot = vi.fn();
const mockSpectateRoom = vi.fn();
const mockLeaveSpectate = vi.fn();
const mockRematchRoom = vi.fn();
const mockContinueVsBot = vi.fn();
const mockFetchRoomReplay = vi.fn<(...args: unknown[]) => Promise<unknown>>(() =>
  Promise.reject(new Error("replay not mocked"))
);
const mockPush = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
  }),
}));

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    joinRoom: (...args: unknown[]) => mockJoinRoom(...args),
    closeRoom: (...args: unknown[]) => mockCloseRoom(...args),
    fillLobbyWithBot: (...args: unknown[]) => mockFillLobbyWithBot(...args),
    spectateRoom: (...args: unknown[]) => mockSpectateRoom(...args),
    leaveSpectate: (...args: unknown[]) => mockLeaveSpectate(...args),
    rematchRoom: (...args: unknown[]) => mockRematchRoom(...args),
    continueVsBot: (...args: unknown[]) => mockContinueVsBot(...args),
    fetchRoomReplay: (...args: unknown[]) => mockFetchRoomReplay(...args),
  };
});

vi.mock("monaco-editor", () => ({
  languages: {
    register: vi.fn(),
    setLanguageConfiguration: vi.fn(),
    setMonarchTokensProvider: vi.fn(),
    registerCompletionItemProvider: vi.fn(),
    CompletionItemKind: {
      Keyword: 17,
      Function: 1,
      EnumMember: 16,
      Variable: 4,
    },
  },
  editor: {
    defineTheme: vi.fn(),
    setModelMarkers: vi.fn(),
  },
}));

vi.mock("@monaco-editor/react", () => {
  const MockEditor = ({
    value,
    onChange,
    onMount,
    options,
  }: {
    value?: string;
    onChange?: (val: string | undefined) => void;
    onMount?: (editor: unknown, monaco: unknown) => void;
    options?: { readOnly?: boolean };
  }) => {
    useEffect(() => {
      onMount?.(
        {
          getModel: () => ({
            getLineCount: () => 5,
            getLineMaxColumn: () => 40,
            isDisposed: () => false,
          }),
          setPosition: vi.fn(),
          revealLineInCenter: vi.fn(),
          focus: vi.fn(),
        },
        {
          languages: {
            register: vi.fn(),
            setLanguageConfiguration: vi.fn(),
            setMonarchTokensProvider: vi.fn(),
            registerCompletionItemProvider: vi.fn(),
            CompletionItemKind: {
              Keyword: 17,
              Function: 1,
              EnumMember: 16,
              Variable: 4,
            },
          },
          editor: {
            defineTheme: vi.fn(),
            setModelMarkers: vi.fn(),
          },
        }
      );
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    return (
      <textarea
        aria-label="HexScript code editor"
        data-testid="mock-monaco-textarea"
        value={value}
        readOnly={Boolean(options?.readOnly)}
        onChange={(e) => onChange?.(e.target.value)}
      />
    );
  };

  return {
    default: MockEditor,
    Editor: MockEditor,
    loader: { config: vi.fn() },
  };
});

import { MatchHeader } from "@/components/game/MatchHeader";
import { PlaybackControls } from "@/components/game/PlaybackControls";
import { PlayWorkspace } from "@/components/game/PlayWorkspace";
import { GameOverOverlay } from "@/components/game/RoomOverlays";
import { resetSfxThrottleForTest } from "@/lib/sound";

function makeRoom(overrides: Partial<RoomViewResponse> = {}): RoomViewResponse {
  return {
    roomId: "AB12CD",
    mode: "ONE_PLAYER_BOT",
    phase: "REVISION",
    viewerSeat: 0,
    realTurn: 3,
    totalTurn: 6,
    activeSeatIndex: 0,
    winnerSeat: null,
    paused: false,
    speed: "X1",
    unlimitedTimers: true,
    phaseDeadlineEpochMs: null,
    rows: 4,
    cols: 4,
    config: DEFAULT_GAME_CONFIG,
    myPlan: "move up\ndone",
    players: [
      {
        seatIndex: 0,
        displayName: "Commander 1",
        bot: false,
        botDifficulty: null,
        joined: true,
        submittedInitialPlan: true,
        autoPlay: false,
        defeated: false,
        budget: 10000,
        ownedRegionCount: 3,
        cityCenterRow: 2,
        cityCenterCol: 3,
        crewRow: 2,
        crewCol: 3,
      },
      {
        seatIndex: 1,
        displayName: "HexBot",
        bot: true,
        botDifficulty: "NORMAL",
        joined: true,
        submittedInitialPlan: true,
        autoPlay: false,
        defeated: false,
        budget: 9500,
        ownedRegionCount: 2,
        cityCenterRow: 0,
        cityCenterCol: 0,
        crewRow: 0,
        crewCol: 0,
      },
    ],
    tiles: [
      {
        row: 2,
        col: 3,
        visibility: "OWNED",
        ownerSeat: 0,
        type: "CITY_CENTER",
        deposit: 100,
      },
      {
        row: 1,
        col: 2,
        visibility: "SCOUTED",
        ownerSeat: null,
        type: "NEUTRAL",
        deposit: 50,
      },
      {
        row: 0,
        col: 0,
        visibility: "ENEMY",
        ownerSeat: 1,
        type: "CITY_CENTER",
        deposit: 120,
      },
    ],
    recentEvents: [
      {
        turn: 1,
        seatIndex: 0,
        type: "TURN_START",
        message: "Turn 1 began for Seat 1",
        row: null,
        col: null,
        redacted: false,
      },
      {
        turn: 2,
        seatIndex: 1,
        type: "MOVE",
        message: "Enemy action outside vision",
        row: null,
        col: null,
        redacted: true,
      },
      {
        turn: 3,
        seatIndex: 0,
        type: "INVEST",
        message: "Invested 250 at (1, 2)",
        row: 1,
        col: 2,
        redacted: false,
      },
    ],
    myVariables: {},
    currentExecutingLine: null,
    ...overrides,
  };
}

function createHarness(initialSnapshot: RoomViewResponse) {
  let capturedOptions: StompConnectionOptions | null = null;
  const publishSpy = vi.fn();
  const deactivateSpy = vi.fn();
  const getRoomSpy = vi.fn().mockResolvedValue(initialSnapshot);
  const validatePlanSpy = vi.fn().mockResolvedValue({
    valid: true,
    diagnostics: [],
  });

  const store = createGameStore({
    transportFactory: (options) => {
      capturedOptions = options;
      const transport: StompTransport = {
        activate: () => {
          options.onStatusChange("connected");
          options.onState(initialSnapshot);
        },
        deactivate: deactivateSpy,
        publish: publishSpy,
      };
      return transport;
    },
    api: {
      getRoom: getRoomSpy,
      validatePlan: validatePlanSpy,
    },
  });

  return {
    store,
    publishSpy,
    deactivateSpy,
    getRoomSpy,
    validatePlanSpy,
    emitState: (snapshot: RoomViewResponse) => {
      capturedOptions?.onState(snapshot);
    },
    emitError: (payload: unknown) => {
      capturedOptions?.onErrorPayload(payload);
    },
  };
}

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe("PlayWorkspace", () => {
  let memoryStorage: Storage;

  beforeEach(() => {
    memoryStorage = createMemoryStorage();
    Object.defineProperty(window, "localStorage", {
      value: memoryStorage,
      configurable: true,
      writable: true,
    });
    mockJoinRoom.mockReset();
  });

  afterEach(() => {
    memoryStorage.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("renders inline Join Gate when no saved SeatSession exists, then joins, saves session, and connects", async () => {
    const user = userEvent.setup();
    const room = makeRoom({
      roomId: "JOIN99",
      mode: "TWO_PLAYER_ONLINE",
      phase: "INIT_PLANNING",
      viewerSeat: 1,
    });
    const harness = createHarness(room);

    mockJoinRoom.mockRejectedValueOnce(
      new Error("Room is full or unavailable")
    );
    mockJoinRoom.mockResolvedValueOnce({
      roomId: "JOIN99",
      seatToken: "seat-token-p2",
      seatIndex: 1,
      mode: "TWO_PLAYER_ONLINE",
      phase: "INIT_PLANNING",
    });

    render(
      <PlayWorkspace
        roomId="join99"
        store={harness.store}
        skipLocalMonacoBootstrap={true}
      />
    );

    expect(screen.getByTestId("join-room-gate")).toBeInTheDocument();
    const nameInput = screen.getByLabelText("Player Name");
    await user.clear(nameInput);
    await user.type(nameInput, "Challenger Two");

    await user.click(screen.getByRole("button", { name: /join match/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /room is full or unavailable/i
    );

    await user.click(screen.getByRole("button", { name: /join match/i }));

    await waitFor(() => {
      expect(screen.getByTestId("play-workspace")).toBeInTheDocument();
    });

    expect(mockJoinRoom).toHaveBeenLastCalledWith(
      "JOIN99",
      {
        playerName: "Challenger Two",
      },
      expect.any(AbortSignal)
    );
    expect(
      window.localStorage.getItem("hexscript.seat.JOIN99")
    ).toContain("seat-token-p2");
    expect(screen.getByTestId("header-room-code")).toHaveTextContent("JOIN99");
  });

  it("renders 1P vs Bot workspace, dispatches playback/turn actions, focuses tiles from ActionFeed, and dismisses errors", async () => {
    const user = userEvent.setup();
    const writeTextSpy = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: writeTextSpy },
    });

    saveSeatSession({
      roomId: "AB12CD",
      seatToken: "token-seat-0",
      seatIndex: 0,
      mode: "ONE_PLAYER_BOT",
      playerName: "Commander 1",
    });

    const room = makeRoom();
    const harness = createHarness(room);

    render(
      <PlayWorkspace
        roomId="AB12CD"
        store={harness.store}
        skipLocalMonacoBootstrap={true}
      />
    );

    expect(await screen.findByTestId("play-workspace")).toBeInTheDocument();
    expect(screen.getByTestId("header-room-code")).toHaveTextContent("AB12CD");
    expect(screen.getByText("1P vs Bot")).toBeInTheDocument();
    expect(screen.getByTestId("header-phase-badge")).toHaveTextContent(
      "Revision"
    );
    expect(screen.getByTestId("header-turn-counters")).toHaveTextContent(
      "Turn 3/45"
    );
    expect(screen.getByTestId("header-timer-unlimited")).toHaveAttribute(
      "aria-label",
      "Unlimited timers"
    );
    expect(screen.getByTestId("header-connection-status")).toHaveTextContent(
      "Connected"
    );

    // Copy invite link
    await user.click(screen.getByRole("button", { name: /copy invite link/i }));
    expect(writeTextSpy).toHaveBeenCalledWith(
      expect.stringMatching(/\/play\/AB12CD$/)
    );
    expect(
      screen.getByRole("button", { name: /copy invite link/i })
    ).toHaveAttribute("title", "Invite link copied!");

    // Player HUD cards
    const seat0Card = screen.getByTestId("player-hud-seat-0");
    expect(seat0Card).toHaveAttribute("data-active-turn", "true");
    expect(seat0Card).toHaveTextContent("You");
    expect(seat0Card).toHaveTextContent("10,000");
    expect(seat0Card).toHaveTextContent("(2, 3)");

    const seat1Card = screen.getByTestId("player-hud-seat-1");
    expect(seat1Card).toHaveTextContent("Normal");

    // Re-sync button
    await user.click(
      screen.getByRole("button", { name: /re-sync room state/i })
    );
    expect(harness.publishSpy).toHaveBeenCalledWith("/app/rooms/AB12CD/sync", {});

    // Run Turn, Auto-Play, Pause, Speed buttons
    await user.click(screen.getByRole("button", { name: /run turn/i }));
    expect(harness.publishSpy).toHaveBeenCalledWith(
      "/app/rooms/AB12CD/turn/execute",
      {}
    );

    await user.click(screen.getByRole("switch", { name: /auto-play/i }));
    expect(harness.publishSpy).toHaveBeenCalledWith(
      "/app/rooms/AB12CD/turn/auto-play",
      { enabled: true }
    );

    await user.click(screen.getByRole("button", { name: /pause playback/i }));
    expect(harness.publishSpy).toHaveBeenCalledWith(
      "/app/rooms/AB12CD/playback",
      { paused: true, speed: null }
    );

    await user.click(screen.getByRole("button", { name: "X4" }));
    expect(harness.publishSpy).toHaveBeenCalledWith(
      "/app/rooms/AB12CD/playback",
      { paused: null, speed: "X4" }
    );

    // Switch to Log tab -> ActionFeed newest-first + Fog badge + coordinate chip click focuses HexBoard & floating TileInspector
    await user.click(screen.getByRole("tab", { name: /^log/i }));
    const feed = screen.getByTestId("action-feed");
    expect(feed).toHaveTextContent("Fog");
    const listItems = feed.querySelectorAll("li");
    expect(listItems[0]).toHaveTextContent("T3");
    expect(listItems[2]).toHaveTextContent("T1");

    await user.click(screen.getByRole("button", { name: "Focus tile (1, 2)" }));
    expect(screen.getByTestId("highlighted-tile-ring")).toBeInTheDocument();
    expect(screen.getByTestId("selected-tile-ring")).toBeInTheDocument();
    expect(screen.getByTestId("floating-tile-pill")).toHaveTextContent(
      "(1, 2)"
    );
    expect(screen.getByTestId("floating-tile-pill")).toHaveTextContent("50");

    // Return to Code tab and verify server error payload populates diagnostics + dismissible banner
    await user.click(screen.getByRole("tab", { name: /^code$/i }));
    act(() => {
      harness.emitError({
        valid: false,
        diagnostics: [{ line: 1, column: 6, message: "Invalid direction" }],
      });
    });

    expect(screen.getByTestId("workspace-error-banner")).toHaveTextContent(
      /invalid direction/i
    );
    expect(screen.getByTestId("diagnostics-panel")).toHaveTextContent(
      /Line 1:6\s*—\s*Invalid direction/i
    );

    await user.click(screen.getByRole("button", { name: /dismiss error/i }));
    expect(
      screen.queryByTestId("workspace-error-banner")
    ).not.toBeInTheDocument();
  });

  it("displays 2P Online Fog-of-War hidden budget/center and LOBBY waiting invite banner", async () => {
    saveSeatSession({
      roomId: "DUEL22",
      seatToken: "token-p1",
      seatIndex: 0,
      mode: "TWO_PLAYER_ONLINE",
      playerName: "Host One",
    });

    const lobbyRoom = makeRoom({
      roomId: "DUEL22",
      mode: "TWO_PLAYER_ONLINE",
      phase: "LOBBY",
      viewerSeat: 0,
      activeSeatIndex: 0,
      players: [
        {
          seatIndex: 0,
          displayName: "Host One",
          bot: false,
          botDifficulty: null,
          joined: true,
          submittedInitialPlan: false,
          autoPlay: false,
          defeated: false,
          budget: 10000,
          ownedRegionCount: 1,
          cityCenterRow: 1,
          cityCenterCol: 1,
          crewRow: 1,
          crewCol: 1,
        },
        {
          seatIndex: 1,
          displayName: null,
          bot: false,
          botDifficulty: null,
          joined: false,
          submittedInitialPlan: false,
          autoPlay: false,
          defeated: false,
          budget: null,
          ownedRegionCount: 0,
          cityCenterRow: null,
          cityCenterCol: null,
          crewRow: null,
          crewCol: null,
        },
      ],
    });

    const harness = createHarness(lobbyRoom);
    render(
      <PlayWorkspace
        roomId="DUEL22"
        store={harness.store}
        skipLocalMonacoBootstrap={true}
      />
    );

    expect(
      await screen.findByTestId("waiting-opponent-banner")
    ).toHaveTextContent("DUEL22");
    expect(screen.getByTestId("player-hud-seat-1")).toHaveTextContent(
      "Waiting"
    );

    // Opponent joined in INIT_PLANNING with Fog-of-War redacted fields
    act(() => {
      harness.emitState(
        makeRoom({
          roomId: "DUEL22",
          mode: "TWO_PLAYER_ONLINE",
          phase: "INIT_PLANNING",
          viewerSeat: 0,
          players: [
            lobbyRoom.players[0]!,
            {
              seatIndex: 1,
              displayName: "Rival Two",
              bot: false,
              botDifficulty: null,
              joined: true,
              submittedInitialPlan: true,
              autoPlay: false,
              defeated: false,
              budget: null,
              ownedRegionCount: 1,
              cityCenterRow: null,
              cityCenterCol: null,
              crewRow: null,
              crewCol: null,
            },
          ],
        })
      );
    });

    expect(
      screen.queryByTestId("waiting-opponent-banner")
    ).not.toBeInTheDocument();
    const rivalHud = screen.getByTestId("player-hud-seat-1");
    expect(rivalHud).toHaveTextContent("Fog");
    expect(rivalHud).toHaveTextContent("—");
    expect(within(rivalHud).getByLabelText("Plan ready")).toBeInTheDocument();
  });

  it("enforces server playback permission rules for Seat 0 vs Seat 1 in 2P Online", () => {
    const onExecuteTurn = vi.fn();
    const onSetAutoPlay = vi.fn();
    const onSetPlayback = vi.fn();

    // INIT_PLANNING: Seat 1 cannot control playback, but Auto-Play is allowed
    const { rerender } = render(
      <PlaybackControls
        mode="TWO_PLAYER_ONLINE"
        phase="INIT_PLANNING"
        viewerSeat={1}
        activeSeatIndex={0}
        paused={false}
        speed="X1"
        autoPlay={false}
        onExecuteTurn={onExecuteTurn}
        onSetAutoPlay={onSetAutoPlay}
        onSetPlayback={onSetPlayback}
      />
    );

    expect(screen.getByRole("button", { name: /run turn/i })).toBeDisabled();
    expect(
      screen.getByRole("button", { name: /pause playback/i })
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "X2" })).toBeDisabled();
    expect(screen.getByRole("switch", { name: /auto-play/i })).toBeEnabled();

    // REVISION when Seat 1 is active: Seat 1 can Run Turn and control playback
    rerender(
      <PlaybackControls
        mode="TWO_PLAYER_ONLINE"
        phase="REVISION"
        viewerSeat={1}
        activeSeatIndex={1}
        paused={false}
        speed="X1"
        autoPlay={false}
        onExecuteTurn={onExecuteTurn}
        onSetAutoPlay={onSetAutoPlay}
        onSetPlayback={onSetPlayback}
      />
    );

    expect(screen.getByRole("button", { name: /run turn/i })).toBeEnabled();
    expect(
      screen.getByRole("button", { name: /pause playback/i })
    ).toBeEnabled();
    expect(screen.getByRole("button", { name: "INSTANT" })).toBeEnabled();

    // REVISION when Seat 1 is NOT active: Seat 0 active -> Seat 1 disabled
    rerender(
      <PlaybackControls
        mode="TWO_PLAYER_ONLINE"
        phase="REVISION"
        viewerSeat={1}
        activeSeatIndex={0}
        paused={false}
        speed="X1"
        autoPlay={false}
        onExecuteTurn={onExecuteTurn}
        onSetAutoPlay={onSetAutoPlay}
        onSetPlayback={onSetPlayback}
      />
    );

    expect(screen.getByRole("button", { name: /run turn/i })).toBeDisabled();
    expect(
      screen.getByRole("button", { name: /pause playback/i })
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "X4" })).toBeDisabled();

    // GAME_OVER: everything disabled including Auto-Play
    rerender(
      <PlaybackControls
        mode="TWO_PLAYER_ONLINE"
        phase="GAME_OVER"
        viewerSeat={0}
        activeSeatIndex={0}
        paused={false}
        speed="X1"
        autoPlay={false}
        onExecuteTurn={onExecuteTurn}
        onSetAutoPlay={onSetAutoPlay}
        onSetPlayback={onSetPlayback}
      />
    );

    expect(screen.getByRole("button", { name: /run turn/i })).toBeDisabled();
    expect(
      screen.getByRole("button", { name: /pause playback/i })
    ).toBeDisabled();
    expect(screen.getByRole("switch", { name: /auto-play/i })).toBeDisabled();
  });

  it("ticks live MM:SS countdown timer with urgent styling at <= 15s", () => {
    vi.useFakeTimers();
    const baseNow = 1_700_000_000_000;
    vi.setSystemTime(baseNow);

    render(
      <MatchHeader
        roomId="TIMED1"
        mode="ONE_PLAYER_BOT"
        phase="REVISION"
        realTurn={2}
        totalTurn={4}
        unlimitedTimers={false}
        phaseDeadlineEpochMs={baseNow + 17_000}
        connectionStatus="connected"
        onSyncRoom={vi.fn()}
      />
    );

    const timerBadge = screen.getByTestId("header-countdown-timer");
    expect(timerBadge).toHaveTextContent("00:17");
    expect(timerBadge).toHaveAttribute("data-urgent", "false");

    act(() => {
      vi.advanceTimersByTime(3000);
    });

    expect(timerBadge).toHaveTextContent("00:14");
    expect(timerBadge).toHaveAttribute("data-urgent", "true");
  });

  it("renders GameOverOverlay with winner, region counts, dismiss to inspect, and restore", () => {
    const onDismiss = vi.fn();
    const onRestore = vi.fn();
    const players = makeRoom().players;

    const { rerender } = render(
      <GameOverOverlay
        players={players}
        winnerSeat={0}
        viewerSeat={0}
        dismissed={false}
        onDismiss={onDismiss}
        onRestore={onRestore}
      />
    );

    const overlay = screen.getByTestId("game-over-overlay");
    expect(overlay).toHaveTextContent("Victory!");
    expect(overlay).toHaveTextContent("Winner: Commander 1");
    expect(overlay).toHaveTextContent("3 regions");
    expect(overlay).toHaveTextContent("2 regions");
    expect(
      screen.getByRole("link", { name: /back to lobby/i })
    ).toHaveAttribute("href", "/");

    fireEvent.click(screen.getByRole("button", { name: /inspect board/i }));
    expect(onDismiss).toHaveBeenCalledTimes(1);

    rerender(
      <GameOverOverlay
        players={players}
        winnerSeat={0}
        viewerSeat={0}
        dismissed={true}
        onDismiss={onDismiss}
        onRestore={onRestore}
      />
    );

    const collapsed = screen.getByTestId("game-over-collapsed");
    expect(collapsed).toHaveTextContent("Victory!");
    expect(collapsed).toHaveTextContent("Commander 1");
    fireEvent.click(screen.getByRole("button", { name: /show summary/i }));
    expect(onRestore).toHaveBeenCalledTimes(1);
  });

  it("resets countdown immediately when transitioning from null or previous deadline after time advances", () => {
    vi.useFakeTimers();
    const baseNow = 1_700_000_000_000;
    vi.setSystemTime(baseNow);

    const { rerender } = render(
      <MatchHeader
        roomId="TIMED2"
        mode="TWO_PLAYER_ONLINE"
        phase="LOBBY"
        realTurn={0}
        totalTurn={0}
        unlimitedTimers={false}
        phaseDeadlineEpochMs={null}
        connectionStatus="connected"
        onSyncRoom={vi.fn()}
      />
    );

    expect(screen.getByTestId("header-timer-status")).toHaveAttribute(
      "title",
      expect.stringMatching(/timed/i)
    );
    expect(screen.queryByTestId("header-timer-unlimited")).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(60_000);
    });

    const firstDeadline = baseNow + 60_000 + 45_000;
    rerender(
      <MatchHeader
        roomId="TIMED2"
        mode="TWO_PLAYER_ONLINE"
        phase="INIT_PLANNING"
        realTurn={0}
        totalTurn={0}
        unlimitedTimers={false}
        phaseDeadlineEpochMs={firstDeadline}
        connectionStatus="connected"
        onSyncRoom={vi.fn()}
      />
    );

    expect(screen.getByTestId("header-countdown-timer")).toHaveTextContent(
      "00:45"
    );
    expect(screen.getByTestId("header-countdown-timer")).toHaveAttribute(
      "data-urgent",
      "false"
    );

    act(() => {
      vi.advanceTimersByTime(10_000);
    });

    const nextDeadline = baseNow + 70_000 + 12_000;
    rerender(
      <MatchHeader
        roomId="TIMED2"
        mode="TWO_PLAYER_ONLINE"
        phase="REVISION"
        realTurn={1}
        totalTurn={1}
        unlimitedTimers={false}
        phaseDeadlineEpochMs={nextDeadline}
        connectionStatus="connected"
        onSyncRoom={vi.fn()}
      />
    );

    expect(screen.getByTestId("header-countdown-timer")).toHaveTextContent(
      "00:12"
    );
    expect(screen.getByTestId("header-countdown-timer")).toHaveAttribute(
      "data-urgent",
      "true"
    );
  });

  it("keeps Clear Local Seat & Rejoin visible when errorBanner is dismissed or socket is disconnected/error, and resets to JoinRoomGate", async () => {
    const user = userEvent.setup();
    saveSeatSession({
      roomId: "RECOV1",
      seatToken: "stale-seat-token",
      seatIndex: 0,
      mode: "TWO_PLAYER_ONLINE",
      playerName: "Commander 1",
    });

    let capturedOptions: StompConnectionOptions | null = null;
    const store = createGameStore({
      transportFactory: (options) => {
        capturedOptions = options;
        return {
          activate: () => {
            options.onStatusChange("error", "WebSocket handshake failed");
          },
          deactivate: vi.fn(),
          publish: vi.fn(),
        };
      },
      api: {
        getRoom: vi.fn().mockRejectedValue(new Error("Unauthorized seat")),
        validatePlan: vi.fn(),
      },
    });

    render(
      <PlayWorkspace
        roomId="RECOV1"
        store={store}
        skipLocalMonacoBootstrap={true}
      />
    );

    expect(
      await screen.findByTestId("workspace-error-banner")
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /clear local seat & rejoin/i })
    ).toBeInTheDocument();

    // Dismissing errorBanner while socket is in error state keeps recovery available
    await user.click(screen.getByRole("button", { name: /dismiss error/i }));
    expect(
      screen.queryByTestId("workspace-error-banner")
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /clear local seat & rejoin/i })
    ).toBeInTheDocument();

    // Transitioning to disconnected without errorBanner also keeps recovery available
    act(() => {
      capturedOptions?.onDisconnect?.();
    });
    expect(
      screen.getByRole("button", { name: /clear local seat & rejoin/i })
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: /clear local seat & rejoin/i })
    );

    expect(screen.getByTestId("join-room-gate")).toBeInTheDocument();
    expect(window.localStorage.getItem("hexscript.seat.RECOV1")).toBeNull();
  });

  it("passes canSubmit accurately to HexScriptEditor across INIT_PLANNING vs active and inactive REVISION", async () => {
    saveSeatSession({
      roomId: "SUBM01",
      seatToken: "token-seat-0",
      seatIndex: 0,
      mode: "TWO_PLAYER_ONLINE",
      playerName: "Commander 1",
    });

    const initRoom = makeRoom({
      roomId: "SUBM01",
      mode: "TWO_PLAYER_ONLINE",
      phase: "INIT_PLANNING",
      viewerSeat: 0,
      activeSeatIndex: 1,
    });
    const harness = createHarness(initRoom);

    render(
      <PlayWorkspace
        roomId="SUBM01"
        store={harness.store}
        skipLocalMonacoBootstrap={true}
      />
    );

    expect(await screen.findByTestId("play-workspace")).toBeInTheDocument();

    // Simultaneous INIT_PLANNING: viewer can submit and no seat shows Active Turn
    expect(
      screen.getByRole("button", { name: /submit initial plan/i })
    ).toBeEnabled();
    expect(screen.getByTestId("player-hud-seat-0")).toHaveAttribute(
      "data-active-turn",
      "false"
    );
    expect(screen.getByTestId("player-hud-seat-1")).toHaveAttribute(
      "data-active-turn",
      "false"
    );

    // Inactive REVISION (seat 1 active, viewer is seat 0): submit locked
    act(() => {
      harness.emitState(
        makeRoom({
          roomId: "SUBM01",
          mode: "TWO_PLAYER_ONLINE",
          phase: "REVISION",
          viewerSeat: 0,
          activeSeatIndex: 1,
        })
      );
    });

    expect(
      screen.getByRole("button", { name: /re-apply plan/i })
    ).toBeDisabled();
    expect(
      screen.getByTestId("editor-lock-indicator")
    ).toHaveAttribute("title", expect.stringMatching(/submission is locked until your turn/i));
    expect(screen.getByTestId("player-hud-seat-1")).toHaveAttribute(
      "data-active-turn",
      "true"
    );

    // Active REVISION (seat 0 active): submit enabled
    act(() => {
      harness.emitState(
        makeRoom({
          roomId: "SUBM01",
          mode: "TWO_PLAYER_ONLINE",
          phase: "REVISION",
          viewerSeat: 0,
          activeSeatIndex: 0,
        })
      );
    });

    expect(
      screen.getByRole("button", { name: /re-apply plan/i })
    ).toBeEnabled();
    expect(screen.getByTestId("player-hud-seat-0")).toHaveAttribute(
      "data-active-turn",
      "true"
    );
  });

  it("closes room cleanly via DELETE /api/rooms/{roomId}, clears seat storage, disconnects STOMP, and notifies exit", async () => {
    const user = userEvent.setup();
    mockCloseRoom.mockResolvedValue(undefined);
    const onRoomClosed = vi.fn();

    saveSeatSession({
      roomId: "CLOS01",
      seatToken: "secret-close-token",
      seatIndex: 0,
      mode: "ONE_PLAYER_BOT",
      playerName: "Commander 1",
    });

    const harness = createHarness(
      makeRoom({
        roomId: "CLOS01",
        phase: "GAME_OVER",
        winnerSeat: 0,
      })
    );

    render(
      <PlayWorkspace
        roomId="CLOS01"
        store={harness.store}
        skipLocalMonacoBootstrap={true}
        onRoomClosed={onRoomClosed}
      />
    );

    expect(await screen.findByTestId("play-workspace")).toBeInTheDocument();

    const closeButtons = screen.getAllByRole("button", { name: /close room/i });
    await user.click(closeButtons[0]);
    await user.click(screen.getByRole("button", { name: /confirm close/i }));

    await waitFor(() => {
      expect(mockCloseRoom).toHaveBeenCalledWith("CLOS01", "secret-close-token");
      expect(onRoomClosed).toHaveBeenCalledTimes(1);
    });
    expect(window.localStorage.getItem("hexscript.seat.CLOS01")).toBeNull();
    expect(harness.deactivateSpy).toHaveBeenCalled();
  });

  it("displays an error banner if closing the room fails with a non-404 API error", async () => {
    const user = userEvent.setup();
    const { HexScriptApiError } = await import("@/lib/api");
    mockCloseRoom.mockRejectedValueOnce(
      new HexScriptApiError("Unauthorized seat token", 403, "ACCESS_DENIED")
    );

    saveSeatSession({
      roomId: "ERRC01",
      seatToken: "bad-token",
      seatIndex: 0,
      mode: "ONE_PLAYER_BOT",
      playerName: "Commander 1",
    });

    const harness = createHarness(makeRoom({ roomId: "ERRC01" }));
    render(
      <PlayWorkspace
        roomId="ERRC01"
        store={harness.store}
        skipLocalMonacoBootstrap={true}
      />
    );

    expect(await screen.findByTestId("play-workspace")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /close room/i }));
    await user.click(screen.getByRole("button", { name: /confirm close/i }));

    expect(
      await screen.findByTestId("workspace-error-banner")
    ).toHaveTextContent(/unauthorized seat token/i);
    expect(window.localStorage.getItem("hexscript.seat.ERRC01")).not.toBeNull();
  });

  it("allows Seat 0 in 2P LOBBY to switch to Play vs Bot Instead via bot-fill endpoint", async () => {
    const user = userEvent.setup();
    saveSeatSession({
      roomId: "FILL01",
      seatToken: "host-tok-0",
      seatIndex: 0,
      mode: "TWO_PLAYER_ONLINE",
      playerName: "Alice",
    });

    const convertedRoom = makeRoom({
      roomId: "FILL01",
      mode: "ONE_PLAYER_BOT",
      phase: "INIT_PLANNING",
      players: [
        {
          seatIndex: 0,
          displayName: "Alice",
          bot: false,
          botDifficulty: null,
          joined: true,
          submittedInitialPlan: false,
          autoPlay: false,
          defeated: false,
          budget: 10000,
          ownedRegionCount: 1,
          cityCenterRow: 2,
          cityCenterCol: 3,
          crewRow: 2,
          crewCol: 3,
        },
        {
          seatIndex: 1,
          displayName: "HexBot (Expert)",
          bot: true,
          botDifficulty: "EXPERT",
          joined: true,
          submittedInitialPlan: true,
          autoPlay: true,
          defeated: false,
          budget: 10000,
          ownedRegionCount: 1,
          cityCenterRow: 0,
          cityCenterCol: 0,
          crewRow: 0,
          crewCol: 0,
        },
      ],
    });
    mockFillLobbyWithBot.mockResolvedValueOnce(convertedRoom);

    const lobbyRoom = makeRoom({
      roomId: "FILL01",
      mode: "TWO_PLAYER_ONLINE",
      phase: "LOBBY",
      myPlan: "",
    });
    const harness = createHarness(lobbyRoom);

    render(
      <PlayWorkspace
        roomId="FILL01"
        store={harness.store}
        skipLocalMonacoBootstrap={true}
      />
    );

    const banner = await screen.findByTestId("waiting-opponent-banner");
    expect(banner).toBeInTheDocument();

    const diffSelect = screen.getByLabelText(/bot difficulty for instant match/i);
    await user.selectOptions(diffSelect, "EXPERT");
    await user.click(
      screen.getByRole("button", { name: /play vs bot instead/i })
    );

    await waitFor(() => {
      expect(mockFillLobbyWithBot).toHaveBeenCalledWith("FILL01", "host-tok-0", {
        botDifficulty: "EXPERT",
      });
    });
    expect(
      screen.queryByTestId("waiting-opponent-banner")
    ).not.toBeInTheDocument();
  });

  it("triggers executeTurn on Space keydown outside inputs/Monaco and ignores Space inside them", async () => {
    saveSeatSession({
      roomId: "KEY001",
      seatToken: "tok-key-0",
      seatIndex: 0,
      mode: "ONE_PLAYER_BOT",
      playerName: "Alice",
    });

    const harness = createHarness(
      makeRoom({
        roomId: "KEY001",
        phase: "REVISION",
        viewerSeat: 0,
        activeSeatIndex: 0,
      })
    );

    render(
      <PlayWorkspace
        roomId="KEY001"
        store={harness.store}
        skipLocalMonacoBootstrap={true}
      />
    );

    expect(await screen.findByTestId("play-workspace")).toBeInTheDocument();
    harness.publishSpy.mockClear();

    // Pressing Space on document body triggers turn execution in viewer's REVISION
    fireEvent.keyDown(document.body, { key: " ", code: "Space" });
    expect(harness.publishSpy).toHaveBeenCalledWith(
      "/app/rooms/KEY001/turn/execute",
      {}
    );

    harness.publishSpy.mockClear();

    // Pressing Space while focused inside an <input> or .monaco-editor must be ignored
    const textarea = screen.getByTestId("mock-monaco-textarea");
    const wrapper = document.createElement("div");
    wrapper.className = "monaco-editor";
    document.body.appendChild(wrapper);
    try {
      fireEvent.keyDown(textarea, { key: " ", code: "Space" });
      fireEvent.keyDown(wrapper, { key: " ", code: "Space" });
      expect(harness.publishSpy).not.toHaveBeenCalled();
    } finally {
      wrapper.remove();
    }
  });

  it("toggles MatchHeader sound mute in localStorage and emits live VFX for new EXECUTING events", async () => {
    const user = userEvent.setup();
    saveSeatSession({
      roomId: "VFX001",
      seatToken: "tok-vfx-0",
      seatIndex: 0,
      mode: "ONE_PLAYER_BOT",
      playerName: "Alice",
    });

    const initial = makeRoom({
      roomId: "VFX001",
      phase: "EXECUTING",
      activeSeatIndex: 0,
    });
    const harness = createHarness(initial);

    render(
      <PlayWorkspace
        roomId="VFX001"
        store={harness.store}
        skipLocalMonacoBootstrap={true}
      />
    );

    expect(await screen.findByTestId("play-workspace")).toBeInTheDocument();

    // Toggle SFX mute persists to hexscript.sfxMuted.v1
    const sfxBtn = screen.getByRole("button", { name: /toggle sound effects/i });
    expect(window.localStorage.getItem("hexscript.sfxMuted.v1")).toBeNull();
    await user.click(sfxBtn);
    expect(window.localStorage.getItem("hexscript.sfxMuted.v1")).toBe("true");

    // Emit live event update with a visible SHOOT event
    act(() => {
      harness.emitState({
        ...initial,
        recentEvents: [
          ...initial.recentEvents,
          {
            turn: 3,
            seatIndex: 0,
            type: "SHOOT",
            message: "Shot (0, 0) for 50 damage",
            row: 0,
            col: 0,
            redacted: false,
          },
        ],
      });
    });

    const vfxLayer = screen.getByTestId("hex-vfx-layer");
    expect(vfxLayer).toHaveTextContent("-50");
  });

  it("does not render damage/economy VFX for neutral shots, skipped actions, or off-grid misses", async () => {
    saveSeatSession({
      roomId: "SKIP01",
      seatToken: "tok-skip-0",
      seatIndex: 0,
      mode: "ONE_PLAYER_BOT",
      playerName: "Alice",
    });

    const initial = makeRoom({
      roomId: "SKIP01",
      phase: "EXECUTING",
      activeSeatIndex: 0,
    });
    const harness = createHarness(initial);

    render(
      <PlayWorkspace
        roomId="SKIP01"
        store={harness.store}
        skipLocalMonacoBootstrap={true}
      />
    );

    expect(await screen.findByTestId("play-workspace")).toBeInTheDocument();

    act(() => {
      harness.emitState({
        ...initial,
        recentEvents: [
          ...initial.recentEvents,
          {
            turn: 3,
            seatIndex: 0,
            type: "SHOOT",
            message: "Shot neutral tile (3, 4)",
            row: 3,
            col: 4,
            redacted: false,
          },
          {
            turn: 3,
            seatIndex: 0,
            type: "SHOOT",
            message: "Shoot up 50 skipped",
            row: 2,
            col: 3,
            redacted: false,
          },
          {
            turn: 3,
            seatIndex: 0,
            type: "INVEST",
            message: "Invest 40 skipped at (2, 3)",
            row: 2,
            col: 3,
            redacted: false,
          },
          {
            turn: 3,
            seatIndex: 0,
            type: "COLLECT",
            message: "Collect 50 skipped at (2, 3)",
            row: 2,
            col: 3,
            redacted: false,
          },
          {
            turn: 3,
            seatIndex: 0,
            type: "SHOOT",
            message: "Shot up missed off-grid",
            row: 2,
            col: 3,
            redacted: false,
          },
        ],
      });
    });

    const vfxLayer = screen.getByTestId("hex-vfx-layer");
    expect(vfxLayer).toBeEmptyDOMElement();
  });

  it("supports Watch as Spectator in JoinRoomGate and read-only Spectator Workspace with Leave Spectate", async () => {
    const user = userEvent.setup();
    mockSpectateRoom.mockResolvedValue({
      roomId: "SPC88",
      spectatorToken: "spec-tok-88",
      seatIndex: -1,
      mode: "TWO_PLAYER_ONLINE",
      phase: "EXECUTING",
    });
    mockLeaveSpectate.mockResolvedValue(undefined);
    mockCloseRoom.mockReset();

    const specRoom = makeRoom({
      roomId: "SPC88",
      mode: "TWO_PLAYER_ONLINE",
      phase: "EXECUTING",
      viewerSeat: -1,
      myPlan: "",
      players: [
        {
          seatIndex: 0,
          displayName: "Alice",
          bot: false,
          botDifficulty: null,
          joined: true,
          submittedInitialPlan: true,
          autoPlay: false,
          defeated: false,
          budget: 8500,
          ownedRegionCount: 4,
          cityCenterRow: 1,
          cityCenterCol: 1,
          crewRow: 1,
          crewCol: 1,
        },
        {
          seatIndex: 1,
          displayName: "Bob",
          bot: false,
          botDifficulty: null,
          joined: true,
          submittedInitialPlan: true,
          autoPlay: false,
          defeated: false,
          budget: 9100,
          ownedRegionCount: 3,
          cityCenterRow: 5,
          cityCenterCol: 5,
          crewRow: 5,
          crewCol: 5,
        },
      ],
    });
    const harness = createHarness(specRoom);

    render(
      <PlayWorkspace
        roomId="SPC88"
        store={harness.store}
        skipLocalMonacoBootstrap={true}
      />
    );

    expect(await screen.findByTestId("join-room-gate")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /watch as spectator/i }));

    await waitFor(() => {
      expect(mockSpectateRoom).toHaveBeenCalledWith(
        "SPC88",
        { viewerName: "Commander 2" },
        expect.anything()
      );
      expect(loadSeatSession("SPC88")?.seatIndex).toBe(-1);
    });

    expect(await screen.findByTestId("spectator-mode-badge")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /submit plan/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /run turn/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /close room/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /leave spectate/i }));
    await waitFor(() => {
      expect(mockLeaveSpectate).toHaveBeenCalledWith("SPC88", "spec-tok-88");
      expect(mockCloseRoom).not.toHaveBeenCalled();
      expect(loadSeatSession("SPC88")).toBeNull();
    });
  });

  it("renders GAME_OVER post-match stats, script reveal, and Rematch (Keep Room) for joined player while hiding rematch for spectators", async () => {
    const user = userEvent.setup();
    saveSeatSession({
      roomId: "OVER99",
      seatToken: "tok-over-0",
      seatIndex: 0,
      mode: "TWO_PLAYER_ONLINE",
      playerName: "Alice",
    });

    const gameOverRoom = makeRoom({
      roomId: "OVER99",
      mode: "TWO_PLAYER_ONLINE",
      phase: "GAME_OVER",
      viewerSeat: 0,
      winnerSeat: 0,
      postMatchStats: {
        players: [
          {
            seatIndex: 0,
            shotsFired: 4,
            totalDamageDealt: 280,
            totalInvested: 120,
            totalCollected: 30,
            peakOwnedRegions: 7,
            peakBudget: 12400,
          },
          {
            seatIndex: 1,
            shotsFired: 2,
            totalDamageDealt: 90,
            totalInvested: 80,
            totalCollected: 15,
            peakOwnedRegions: 5,
            peakBudget: 10200,
          },
        ],
      },
      revealedPlans: {
        "0": "shoot up 100\ndone",
        "1": "invest 50\ncollect 10\ndone",
      },
    });
    mockRematchRoom.mockResolvedValue({
      ...gameOverRoom,
      phase: "INIT_PLANNING",
      winnerSeat: null,
      realTurn: 0,
      totalTurn: 0,
      postMatchStats: null,
      revealedPlans: null,
    });
    const harness = createHarness(gameOverRoom);

    const { unmount } = render(
      <PlayWorkspace
        roomId="OVER99"
        store={harness.store}
        skipLocalMonacoBootstrap={true}
      />
    );

    const overlay = await screen.findByTestId("game-over-overlay");
    expect(overlay).toHaveTextContent(/victory/i);
    expect(overlay).toHaveTextContent(/280/);
    expect(overlay).toHaveTextContent(/12,400/);

    // Toggle Opponent / Match Scripts Reveal
    await user.click(screen.getByRole("button", { name: /reveal scripts/i }));
    expect(screen.getByTestId("revealed-plans-panel")).toHaveTextContent("invest 50");

    // Trigger Rematch (Keep Room)
    await user.click(screen.getByRole("button", { name: /rematch \(keep room\)/i }));
    await waitFor(() => {
      expect(mockRematchRoom).toHaveBeenCalledWith("OVER99", "tok-over-0");
      expect(screen.getByTestId("header-phase-badge")).toHaveTextContent("Initial Plan");
    });

    unmount();

    // Spectator view on GAME_OVER hides Rematch & Close Room while still allowing stats/script inspection
    saveSeatSession({
      roomId: "OVER99S",
      seatToken: "spec-tok-99",
      seatIndex: -1,
      mode: "TWO_PLAYER_ONLINE",
      playerName: "Observer",
    });
    const spectatorOver = {
      ...gameOverRoom,
      roomId: "OVER99S",
      viewerSeat: -1,
      myPlan: "",
    };
    const specHarness = createHarness(spectatorOver);
    render(
      <PlayWorkspace
        roomId="OVER99S"
        store={specHarness.store}
        skipLocalMonacoBootstrap={true}
      />
    );

    const specOverlay = await screen.findByTestId("game-over-overlay");
    expect(specOverlay).not.toHaveTextContent(/defeat/i);
    expect(
      screen.queryByRole("button", { name: /rematch \(keep room\)/i })
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /close room/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /reveal scripts/i })).toBeInTheDocument();
  });

  it("supports 2P quick emotes and displays ephemeral emote toast", async () => {
    const user = userEvent.setup();
    saveSeatSession({
      roomId: "EMT2P",
      seatToken: "tok-emt-0",
      seatIndex: 0,
      mode: "TWO_PLAYER_ONLINE",
      playerName: "Alice",
    });
    const room = makeRoom({
      roomId: "EMT2P",
      mode: "TWO_PLAYER_ONLINE",
      phase: "REVISION",
      viewerSeat: 0,
    });
    const harness = createHarness(room);

    render(
      <PlayWorkspace
        roomId="EMT2P"
        store={harness.store}
        skipLocalMonacoBootstrap={true}
      />
    );

    expect(await screen.findByTestId("play-workspace")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /quick emotes/i }));
    await user.click(screen.getByRole("button", { name: /emote glhf/i }));
    expect(harness.publishSpy).toHaveBeenCalledWith("/app/rooms/EMT2P/emote", {
      emote: "GLHF",
    });

    act(() => {
      harness.store.setState({
        activeEmote: {
          seatIndex: 1,
          senderName: "Bob",
          emote: "GOOD_SHOT",
          sentEpochMs: Date.now(),
        },
      });
    });

    expect(await screen.findByTestId("emote-toast")).toHaveTextContent(
      /Bob:\s*Good Shot!/i
    );
  });

  it("uses TurnEventView.seq to trigger VFX on repeated identical events when 100-event window slides", async () => {
    saveSeatSession({
      roomId: "WIN100",
      seatToken: "tok-win-100",
      seatIndex: 0,
      mode: "ONE_PLAYER_BOT",
      playerName: "Alice",
    });

    const initialEvents = Array.from({ length: 100 }, (_, i) => ({
      turn: 3,
      seatIndex: 0,
      type: "INVEST",
      message: "Invested 40 at (2, 3)",
      row: 2,
      col: 3,
      redacted: false,
      seq: i + 1,
    }));

    const initial = makeRoom({
      roomId: "WIN100",
      phase: "EXECUTING",
      activeSeatIndex: 0,
      recentEvents: initialEvents,
    });
    const harness = createHarness(initial);

    render(
      <PlayWorkspace
        roomId="WIN100"
        store={harness.store}
        skipLocalMonacoBootstrap={true}
      />
    );

    expect(await screen.findByTestId("play-workspace")).toBeInTheDocument();
    expect(screen.getByTestId("hex-vfx-layer")).toBeEmptyDOMElement();

    act(() => {
      harness.emitState({
        ...initial,
        recentEvents: [
          ...initialEvents.slice(1),
          {
            turn: 3,
            seatIndex: 0,
            type: "INVEST",
            message: "Invested 40 at (2, 3)",
            row: 2,
            col: 3,
            redacted: false,
            seq: 101,
          },
        ],
      });
    });

    expect(screen.getByTestId("hex-vfx-layer")).not.toBeEmptyDOMElement();
  });

  it("renders opponent disconnect forfeit countdown in HUD and closing countdown in header", async () => {
    const now = Date.now();
    saveSeatSession({
      roomId: "DSC01",
      seatToken: "tok-dsc-0",
      seatIndex: 0,
      mode: "TWO_PLAYER_ONLINE",
      playerName: "Alice",
    });

    const initial = makeRoom({
      roomId: "DSC01",
      mode: "TWO_PLAYER_ONLINE",
      phase: "REVISION",
      evictionDeadlineEpochMs: now + 50_000,
      evictionReason: "ABANDONED",
      players: [
        {
          seatIndex: 0,
          displayName: "Alice",
          bot: false,
          botDifficulty: null,
          joined: true,
          submittedInitialPlan: true,
          autoPlay: false,
          defeated: false,
          budget: 10_000,
          ownedRegionCount: 1,
          cityCenterRow: 2,
          cityCenterCol: 2,
          crewRow: 2,
          crewCol: 2,
          connected: true,
          disconnectDeadlineEpochMs: null,
        },
        {
          seatIndex: 1,
          displayName: "Bob",
          bot: false,
          botDifficulty: null,
          joined: true,
          submittedInitialPlan: true,
          autoPlay: false,
          defeated: false,
          budget: null,
          ownedRegionCount: 1,
          cityCenterRow: null,
          cityCenterCol: null,
          crewRow: null,
          crewCol: null,
          connected: false,
          disconnectDeadlineEpochMs: now + 45_000,
        },
      ],
    });
    const harness = createHarness(initial);

    render(
      <PlayWorkspace
        roomId="DSC01"
        store={harness.store}
        skipLocalMonacoBootstrap={true}
      />
    );

    expect(await screen.findByTestId("play-workspace")).toBeInTheDocument();
    expect(screen.getByTitle(/disconnected\s*·\s*forfeit in/i)).toBeInTheDocument();
    expect(screen.getByText(/closes in/i)).toBeInTheDocument();
  });

  it("renders forfeit victory with Continue vs Bot and hides Rematch", async () => {
    const user = userEvent.setup();
    const now = Date.now();
    saveSeatSession({
      roomId: "FRF01",
      seatToken: "tok-frf-0",
      seatIndex: 0,
      mode: "TWO_PLAYER_ONLINE",
      playerName: "Alice",
    });

    const initial = makeRoom({
      roomId: "FRF01",
      mode: "TWO_PLAYER_ONLINE",
      phase: "GAME_OVER",
      winnerSeat: 0,
      forfeitedByDisconnect: true,
      canContinueVsBot: true,
      evictionDeadlineEpochMs: now + 55_000,
      evictionReason: "GAME_OVER",
    });
    const resumed = makeRoom({
      roomId: "FRF01",
      mode: "ONE_PLAYER_BOT",
      phase: "REVISION",
      winnerSeat: null,
      forfeitedByDisconnect: false,
      canContinueVsBot: false,
      stateSeq: 12,
    });
    mockContinueVsBot.mockResolvedValueOnce(resumed);
    const harness = createHarness(initial);

    render(
      <PlayWorkspace
        roomId="FRF01"
        store={harness.store}
        skipLocalMonacoBootstrap={true}
      />
    );

    expect(await screen.findByText(/victory by forfeit/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /rematch/i })).not.toBeInTheDocument();

    const continueBtn = screen.getByRole("button", { name: /continue vs bot/i });
    await user.click(continueBtn);

    await waitFor(() => {
      expect(mockContinueVsBot).toHaveBeenCalledWith(
        "FRF01",
        "tok-frf-0",
        expect.objectContaining({ botDifficulty: expect.any(String) })
      );
    });
  });

  it("clears stale spectator session on ACCESS_DENIED and shows JoinRoomGate", async () => {
    saveSeatSession({
      roomId: "SPC01",
      seatToken: "tok-spec-stale",
      seatIndex: -1,
      mode: "TWO_PLAYER_ONLINE",
      playerName: "Observer",
    });

    const store = createGameStore({
      api: {
        getRoom: vi
          .fn()
          .mockRejectedValue(
            new (await import("@/lib/api")).HexScriptApiError(
              "Spectator expired",
              403,
              "ACCESS_DENIED"
            )
          ),
        validatePlan: vi.fn(),
      },
      wakeup: async (op) => op(new AbortController().signal),
    });

    render(
      <PlayWorkspace
        roomId="SPC01"
        store={store}
        skipLocalMonacoBootstrap={true}
      />
    );

    expect(
      await screen.findByTestId("join-room-gate")
    ).toBeInTheDocument();
    expect(loadSeatSession("SPC01")).toBeNull();
  });

  it("renders ServerWakeupOverlay while wakingUp is true on cold start", async () => {
    saveSeatSession({
      roomId: "WKE01",
      seatToken: "tok-wke-0",
      seatIndex: 0,
      mode: "ONE_PLAYER_BOT",
      playerName: "Alice",
    });

    const store = createGameStore({
      api: {
        getRoom: () => new Promise(() => {}),
        validatePlan: vi.fn(),
      },
      wakeup: async (_op, opts) => {
        opts?.onWakeStart?.();
        opts?.onWakeProgress?.(5000);
        return new Promise(() => {});
      },
    });

    render(
      <PlayWorkspace
        roomId="WKE01"
        store={store}
        skipLocalMonacoBootstrap={true}
      />
    );

    expect(await screen.findByText(/waking up hexscript server/i)).toBeInTheDocument();
  });

  it("enables Step button only when paused during EXECUTING and publishes /playback/step", async () => {
    const user = userEvent.setup();
    saveSeatSession({
      roomId: "STP101",
      seatToken: "tok-stp",
      seatIndex: 0,
      mode: "ONE_PLAYER_BOT",
      playerName: "Alice",
    });

    const { store, publishSpy } = createHarness(
      makeRoom({
        roomId: "STP101",
        phase: "EXECUTING",
        paused: true,
        speed: "INSTANT",
      })
    );

    render(
      <PlayWorkspace
        roomId="STP101"
        store={store}
        skipLocalMonacoBootstrap={true}
      />
    );

    const stepBtn = await screen.findByRole("button", { name: /step/i });
    expect(stepBtn).toBeEnabled();
    await user.click(stepBtn);
    expect(publishSpy).toHaveBeenCalledWith(
      "/app/rooms/STP101/playback/step",
      {}
    );
  });

  it("plays only the single highest-priority SFX cue when multiple events arrive in one batch", async () => {
    resetSfxThrottleForTest();
    const start = vi.fn();
    const createOscillator = vi.fn(() => ({
      type: "sine",
      frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
      start,
      stop: vi.fn(),
    }));
    const createGain = vi.fn(() => ({
      gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
    }));
    vi.stubGlobal("AudioContext", vi.fn(function () {
      return {
        state: "running",
        currentTime: 0,
        destination: {},
        resume: vi.fn(),
        createOscillator,
        createGain,
      };
    }));

    try {
      saveSeatSession({
        roomId: "SFX01",
        seatToken: "tok-sfx",
        seatIndex: 0,
        mode: "ONE_PLAYER_BOT",
        playerName: "Alice",
      });

      const { store, emitState } = createHarness(
        makeRoom({
          roomId: "SFX01",
          phase: "EXECUTING",
          speed: "INSTANT",
          recentEvents: [],
        })
      );

      render(
        <PlayWorkspace
          roomId="SFX01"
          store={store}
          skipLocalMonacoBootstrap={true}
        />
      );

      await screen.findByTestId("play-workspace");

      emitState(
        makeRoom({
          roomId: "SFX01",
          stateSeq: 5,
          phase: "EXECUTING",
          speed: "INSTANT",
          recentEvents: [
            { seq: 1, turn: 1, seatIndex: 0, type: "MOVE", message: "Moved up to (1, 1)", row: 1, col: 1, redacted: false },
            { seq: 2, turn: 1, seatIndex: 0, type: "INVEST", message: "Invested 50 at (1, 1)", row: 1, col: 1, redacted: false },
            { seq: 3, turn: 1, seatIndex: 0, type: "SHOOT", message: "Shot (0, 1) for 80", row: 0, col: 1, redacted: false },
          ],
        })
      );

      await waitFor(() => {
        // Only the highest-priority "shoot" cue (2 layered oscillators) plays, not move + invest + shoot (5)
        expect(createOscillator).toHaveBeenCalledTimes(2);
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("runs Dry-Run Simulate onto HexBoard and auto-clears when room enters EXECUTING", async () => {
    const user = userEvent.setup();
    saveSeatSession({
      roomId: "SIM01",
      seatToken: "tok-sim",
      seatIndex: 0,
      mode: "ONE_PLAYER_BOT",
      playerName: "Alice",
    });

    const { store, emitState } = createHarness(
      makeRoom({
        roomId: "SIM01",
        phase: "INIT_PLANNING",
        realTurn: 0,
        myPlan: "",
      })
    );

    render(
      <PlayWorkspace
        roomId="SIM01"
        store={store}
        skipLocalMonacoBootstrap={true}
      />
    );

    await screen.findByTestId("play-workspace");
    act(() => {
      store.getState().setDraftPlan("move upright\ninvest 50\ndone");
    });

    await user.click(screen.getByRole("button", { name: /^simulate$/i }));
    expect(screen.getByTestId("hex-sim-preview-layer")).toBeInTheDocument();
    expect(screen.getByTestId("dry-run-preview-panel")).toHaveTextContent(
      /10,000\s*→\s*9,948/
    );

    act(() => {
      emitState(
        makeRoom({
          roomId: "SIM01",
          stateSeq: 10,
          phase: "EXECUTING",
          realTurn: 1,
        })
      );
    });

    await waitFor(() => {
      expect(
        screen.queryByTestId("hex-sim-preview-layer")
      ).not.toBeInTheDocument();
    });

    // Important #1: transitioning from EXECUTING -> REVISION must NOT resurrect the stale pre-execution preview
    act(() => {
      emitState(
        makeRoom({
          roomId: "SIM01",
          stateSeq: 11,
          phase: "REVISION",
          realTurn: 2,
          myPlan: "move upright\ninvest 50\ndone",
        })
      );
    });
    expect(
      screen.queryByTestId("hex-sim-preview-layer")
    ).not.toBeInTheDocument();

    // Simulate again in REVISION, then change Rand seed -> preview updates live without unmounting input
    await user.click(screen.getByRole("button", { name: /^simulate$/i }));
    expect(screen.getByTestId("hex-sim-preview-layer")).toBeInTheDocument();

    const randInput = screen.getByLabelText(/simulation random seed/i);
    await user.clear(randInput);
    await user.type(randInput, "7");
    expect(screen.getByTestId("hex-sim-preview-layer")).toBeInTheDocument();
    expect(screen.getByLabelText(/simulation random seed/i)).toHaveValue(7);
  });

  it("passes distinct crewDeposit and centerDeposit telemetry and offers Clear Local Seat on fatal error with loaded room", async () => {
    saveSeatSession({
      roomId: "TEL01",
      seatToken: "tok-tel",
      seatIndex: 0,
      mode: "ONE_PLAYER_BOT",
      playerName: "Alice",
    });

    const { store } = createHarness(
      makeRoom({
        roomId: "TEL01",
        stateSeq: 3,
        phase: "REVISION",
        players: [
          {
            seatIndex: 0,
            displayName: "Alice",
            bot: false,
            botDifficulty: null,
            joined: true,
            submittedInitialPlan: true,
            autoPlay: false,
            defeated: false,
            budget: 9900,
            ownedRegionCount: 2,
            cityCenterRow: 0,
            cityCenterCol: 0,
            crewRow: 0,
            crewCol: 1,
          },
          {
            seatIndex: 1,
            displayName: "HexBot (Normal)",
            bot: true,
            botDifficulty: "NORMAL",
            joined: true,
            submittedInitialPlan: true,
            autoPlay: true,
            defeated: false,
            budget: 10000,
            ownedRegionCount: 1,
            cityCenterRow: 2,
            cityCenterCol: 2,
            crewRow: 2,
            crewCol: 2,
          },
        ],
        tiles: [
          { row: 0, col: 0, visibility: "OWNED", ownerSeat: 0, type: "CITY_CENTER", deposit: 350 },
          { row: 0, col: 1, visibility: "OWNED", ownerSeat: 0, type: "TERRITORY", deposit: 75 },
          { row: 2, col: 2, visibility: "ENEMY", ownerSeat: 1, type: "CITY_CENTER", deposit: 100 },
        ],
      })
    );

    render(
      <PlayWorkspace
        roomId="TEL01"
        store={store}
        skipLocalMonacoBootstrap={true}
      />
    );

    const watch = await screen.findByTestId("variable-watch-panel");
    expect(watch).toHaveTextContent("deposit 75");
    expect(watch).toHaveTextContent("center 350");

    // Fatal error while room is loaded exposes Clear Local Seat & Rejoin inside error banner
    act(() => {
      store.setState({
        fatalSessionError: true,
        errorBanner: { code: "SERVER_RESTARTING", message: "Server restarted" },
      });
    });

    const banner = await screen.findByTestId("workspace-error-banner");
    expect(banner).toHaveTextContent("Server restarted");
    expect(
      within(banner).getByRole("button", { name: /clear local seat/i })
    ).toBeInTheDocument();
  });

  it("supports inline-confirmed Resign button and 2P rematchReady labels", async () => {
    const user = userEvent.setup();
    saveSeatSession({
      roomId: "RSG01",
      seatToken: "tok-rsg",
      seatIndex: 0,
      mode: "TWO_PLAYER_ONLINE",
      playerName: "Alice",
    });
    const { store } = createHarness(
      makeRoom({
        roomId: "RSG01",
        mode: "TWO_PLAYER_ONLINE",
        phase: "REVISION",
        viewerSeat: 0,
        activeSeatIndex: 0,
        rematchReady: [false, false],
      })
    );
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(makeRoom({ roomId: "RSG01", phase: "GAME_OVER", winnerSeat: 1 })), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    render(
      <PlayWorkspace
        roomId="RSG01"
        store={store}
        skipLocalMonacoBootstrap={true}
      />
    );

    const resignBtn = await screen.findByRole("button", { name: /^resign$/i });
    await user.click(resignBtn);
    const confirmBtn = await screen.findByRole("button", { name: /confirm resign/i });
    await user.click(confirmBtn);

    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining("/api/rooms/RSG01/resign"),
      expect.objectContaining({ method: "POST" })
    );
    fetchSpy.mockRestore();

    act(() => {
      store.getState().applySnapshot(
        makeRoom({
          roomId: "RSG01",
          mode: "TWO_PLAYER_ONLINE",
          phase: "GAME_OVER",
          winnerSeat: 1,
          stateSeq: 9,
          rematchReady: [false, true],
        })
      );
    });

    expect(
      await screen.findByRole("button", { name: /accept rematch/i })
    ).toBeInTheDocument();
  });

  it("keeps GameOverOverlay dismissed when stateSeq increments at GAME_OVER", async () => {
    const user = userEvent.setup();
    saveSeatSession({
      roomId: "GMD01",
      seatToken: "tok-gmd",
      seatIndex: 0,
      mode: "TWO_PLAYER_ONLINE",
      playerName: "Alice",
    });
    const { store } = createHarness(
      makeRoom({
        roomId: "GMD01",
        mode: "TWO_PLAYER_ONLINE",
        phase: "GAME_OVER",
        winnerSeat: 0,
        realTurn: 4,
        stateSeq: 10,
      })
    );

    render(
      <PlayWorkspace
        roomId="GMD01"
        store={store}
        skipLocalMonacoBootstrap={true}
      />
    );

    const dismissBtn = await screen.findByRole("button", { name: /inspect board/i });
    await user.click(dismissBtn);

    expect(screen.queryByRole("button", { name: /inspect board/i })).not.toBeInTheDocument();

    // Spectator joins and increments stateSeq while still in GAME_OVER
    act(() => {
      store.getState().applySnapshot(
        makeRoom({
          roomId: "GMD01",
          mode: "TWO_PLAYER_ONLINE",
          phase: "GAME_OVER",
          winnerSeat: 0,
          realTurn: 4,
          stateSeq: 11,
          spectatorCount: 1,
        })
      );
    });

    expect(screen.queryByRole("button", { name: /inspect board/i })).not.toBeInTheDocument();
  });

  it("displays Center HP bar in PlayerHudCards, filters ActionFeed, and formats phase labels", async () => {
    const user = userEvent.setup();
    saveSeatSession({
      roomId: "HUD01",
      seatToken: "tok-hud",
      seatIndex: 0,
      mode: "ONE_PLAYER_BOT",
      playerName: "Alice",
    });
    const { store } = createHarness(
      makeRoom({
        roomId: "HUD01",
        phase: "INIT_PLANNING",
        tiles: [
          { row: 0, col: 0, visibility: "OWNED", ownerSeat: 0, type: "CITY_CENTER", deposit: 250 },
          { row: 2, col: 2, visibility: "ENEMY", ownerSeat: 1, type: "CITY_CENTER", deposit: 100 },
        ],
        recentEvents: [
          { turn: 1, seatIndex: 0, type: "MOVE", message: "Moved up", row: 0, col: 0, redacted: false, seq: 1 },
          { turn: 1, seatIndex: 0, type: "SHOOT", message: "Shot enemy", row: 2, col: 2, redacted: false, seq: 2 },
          { turn: 1, seatIndex: 0, type: "SCRIPT_ERROR", message: "Invalid step", row: null, col: null, redacted: false, seq: 3 },
        ],
      })
    );

    render(
      <PlayWorkspace
        roomId="HUD01"
        store={store}
        skipLocalMonacoBootstrap={true}
      />
    );

    expect(await screen.findByTestId("header-phase-badge")).toHaveTextContent("Initial Plan");
    expect(screen.getByTestId("player-hud-cards")).toHaveTextContent("250");

    // Switch to Log tab & filter ActionFeed by Combat
    await user.click(screen.getByRole("tab", { name: /^log/i }));
    const feed = screen.getByTestId("action-feed");
    await user.click(within(feed).getByRole("button", { name: /^combat$/i }));
    expect(feed).toHaveTextContent("Shot enemy");
    expect(feed).not.toHaveTextContent("Moved up");

    // Filter ActionFeed by Errors
    await user.click(within(feed).getByRole("button", { name: /^errors$/i }));
    expect(feed).toHaveTextContent("Invalid step");
    expect(feed).not.toHaveTextContent("Shot enemy");
  });

  it("renders ViewportNotice and switches Right Pane Code/Log/Ref tabs while preserving draftPlan", async () => {
    const user = userEvent.setup();
    saveSeatSession({
      roomId: "MOB01",
      seatToken: "tok-mob",
      seatIndex: 0,
      mode: "ONE_PLAYER_BOT",
      playerName: "Alice",
    });
    const { store } = createHarness(makeRoom({ roomId: "MOB01", phase: "INIT_PLANNING" }));

    render(
      <PlayWorkspace
        roomId="MOB01"
        store={store}
        skipLocalMonacoBootstrap={true}
      />
    );

    expect(await screen.findByTestId("viewport-notice")).toBeInTheDocument();
    expect(screen.queryByTestId("mobile-workspace-tabs")).not.toBeInTheDocument();
    const tabBar = screen.getByTestId("cockpit-right-tabs");

    const editor = screen.getByLabelText(/hexscript code editor/i);
    fireEvent.change(editor, { target: { value: "move up\ndone" } });

    await user.click(within(tabBar).getByRole("tab", { name: /^ref$/i }));
    expect(screen.getByTestId("hexscript-cheat-sheet")).toBeInTheDocument();
    await user.click(within(tabBar).getByRole("tab", { name: /^log/i }));
    expect(screen.getByTestId("action-feed")).toBeInTheDocument();
    await user.click(within(tabBar).getByRole("tab", { name: /^code$/i }));

    expect(screen.getByLabelText(/hexscript code editor/i)).toHaveValue("move up\ndone");
  });

  it("shows Open Observer copy for opted-in spectators in 2P Fog matches", async () => {
    saveSeatSession({
      roomId: "SPEC2P",
      seatToken: "spec-tok",
      seatIndex: -1,
      mode: "TWO_PLAYER_ONLINE",
      playerName: "Watcher",
    });
    const base = makeRoom({
      roomId: "SPEC2P",
      mode: "TWO_PLAYER_ONLINE",
      phase: "INIT_PLANNING",
      viewerSeat: -1,
      allowSpectators: true,
    });
    const { store } = createHarness({
      ...base,
      config: { ...base.config, fogOfWar: true },
    });

    render(
      <PlayWorkspace
        roomId="SPEC2P"
        store={store}
        skipLocalMonacoBootstrap={true}
      />
    );

    const panel = await screen.findByTestId("spectator-readonly-panel");
    expect(panel).toHaveTextContent(/Open Observer/i);
    expect(panel).not.toHaveTextContent(/Full board reveals at Game Over/i);
  });

  it("passes seatToken when auto-saving replay on GAME_OVER and re-saves after rematch ending on the same turn", async () => {
    mockFetchRoomReplay.mockReset();
    mockFetchRoomReplay.mockResolvedValue({
      version: "HexScriptReplayV1",
      roomId: "QPLAY1",
      mode: "TWO_PLAYER_ONLINE",
      config: DEFAULT_GAME_CONFIG,
      recordedAtEpochMs: 1000,
      winnerSeat: 0,
      winReason: "SURRENDER",
      players: [],
      initialTiles: [],
      events: [],
      finalPlans: {},
    });
    saveSeatSession({
      roomId: "QPLAY1",
      seatToken: "secret-qp-token",
      seatIndex: 0,
      mode: "TWO_PLAYER_ONLINE",
      playerName: "Alice",
    });
    const base = makeRoom({
      roomId: "QPLAY1",
      mode: "TWO_PLAYER_ONLINE",
      phase: "GAME_OVER",
      realTurn: 3,
      winnerSeat: 0,
      viewerSeat: 0,
      allowSpectators: false,
    });
    const { store, emitState } = createHarness(base);

    render(
      <PlayWorkspace
        roomId="QPLAY1"
        store={store}
        skipLocalMonacoBootstrap={true}
      />
    );

    await waitFor(() => {
      expect(mockFetchRoomReplay).toHaveBeenCalledTimes(1);
    });
    expect(mockFetchRoomReplay).toHaveBeenLastCalledWith(
      "QPLAY1",
      expect.any(AbortSignal),
      "secret-qp-token"
    );

    // Dismiss Game Over overlay, start rematch (INIT_PLANNING), then finish again at realTurn=3, winnerSeat=0
    const inspectBtn = await screen.findByRole("button", { name: /inspect board/i });
    fireEvent.click(inspectBtn);
    expect(screen.getByTestId("game-over-collapsed")).toBeInTheDocument();

    const baseSeq = base.stateSeq ?? 1;
    act(() => {
      emitState({
        ...base,
        phase: "INIT_PLANNING",
        realTurn: 0,
        winnerSeat: null,
        stateSeq: baseSeq + 1,
      });
    });
    act(() => {
      emitState({
        ...base,
        phase: "GAME_OVER",
        realTurn: 3,
        winnerSeat: 0,
        stateSeq: baseSeq + 2,
      });
    });

    await waitFor(() => {
      expect(mockFetchRoomReplay).toHaveBeenCalledTimes(2);
    });
    expect(screen.queryByTestId("game-over-collapsed")).not.toBeInTheDocument();
  });

  it("updates Dry-Run Simulator preview live when changing Rand seed without unmounting input", async () => {
    const base = makeRoom({
      roomId: "LIVE01",
      mode: "ONE_PLAYER_BOT",
      phase: "INIT_PLANNING",
      realTurn: 0,
      viewerSeat: 0,
    });
    const { store } = createHarness(base);
    saveSeatSession({
      roomId: "LIVE01",
      seatToken: "tok-live",
      seatIndex: 0,
      mode: "ONE_PLAYER_BOT",
      playerName: "Commander 1",
    });

    render(<PlayWorkspace roomId="LIVE01" store={store} skipLocalMonacoBootstrap />);

    const simBtn = await screen.findByRole("button", { name: /^simulate$/i });
    fireEvent.click(simBtn);

    const seedInput = await screen.findByLabelText("Simulation random seed");
    expect(seedInput).toHaveValue(0);

    fireEvent.change(seedInput, { target: { value: "42" } });
    expect(screen.getByLabelText("Simulation random seed")).toHaveValue(42);
    expect(screen.getByTestId("hex-sim-preview-layer")).toBeInTheDocument();
  });

  it("skips replay auto-save, hides Watch Replay, and renders ? regions on Fog disconnect forfeit", async () => {
    mockFetchRoomReplay.mockReset();
    const base = makeRoom({
      roomId: "FOGFF1",
      mode: "TWO_PLAYER_ONLINE",
      phase: "GAME_OVER",
      realTurn: 4,
      winnerSeat: 0,
      forfeitedByDisconnect: true,
      canContinueVsBot: true,
      config: { ...DEFAULT_GAME_CONFIG, fogOfWar: true },
      players: [
        makeRoom().players[0],
        { ...makeRoom().players[1], ownedRegionCount: null },
      ],
    });
    const { store } = createHarness(base);
    saveSeatSession({
      roomId: "FOGFF1",
      seatToken: "tok-fog",
      seatIndex: 0,
      mode: "TWO_PLAYER_ONLINE",
      playerName: "Commander 1",
    });

    render(<PlayWorkspace roomId="FOGFF1" store={store} skipLocalMonacoBootstrap />);

    const overlay = await screen.findByTestId("game-over-overlay");
    expect(overlay).toHaveTextContent("? regions");
    expect(screen.queryByRole("link", { name: /watch replay/i })).not.toBeInTheDocument();
    expect(mockFetchRoomReplay).not.toHaveBeenCalled();
  });

  it("displays Territory Control streak alert badge in PlayerHudCards when a seat holds 1/2 rounds", async () => {
    const base = makeRoom({
      roomId: "CTRL01",
      mode: "ONE_PLAYER_BOT",
      phase: "REVISION",
      realTurn: 6,
      viewerSeat: 0,
      config: { ...DEFAULT_GAME_CONFIG, territoryWinPercent: 65 },
      territoryControlStreak: [1, 0],
    });
    const { store } = createHarness(base);
    saveSeatSession({
      roomId: "CTRL01",
      seatToken: "tok-ctrl",
      seatIndex: 0,
      mode: "ONE_PLAYER_BOT",
      playerName: "Commander 1",
    });

    render(<PlayWorkspace roomId="CTRL01" store={store} skipLocalMonacoBootstrap />);

    expect(await screen.findByText("Ctrl 1/2")).toBeInTheDocument();
  });

  it("shows Reconnect button and non-spinning disconnected state when connectionStatus is disconnected without room", async () => {
    saveSeatSession({
      roomId: "DISC02",
      seatToken: "tok-disc",
      seatIndex: 0,
      mode: "TWO_PLAYER_ONLINE",
      playerName: "Commander 1",
    });

    const store = createGameStore({
      transportFactory: () => ({
        activate: vi.fn(),
        deactivate: vi.fn(),
        publish: vi.fn(),
      }),
      api: {
        getRoom: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
        validatePlan: vi.fn(),
      },
    });

    render(<PlayWorkspace roomId="DISC02" store={store} skipLocalMonacoBootstrap />);

    fireEvent.click(await screen.findByRole("button", { name: /cancel/i }));

    expect(
      await screen.findByText(/disconnected from room disc02/i)
    ).toBeInTheDocument();
    expect(screen.queryByText(/connecting to room disc02/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /reconnect/i })).toBeInTheDocument();
  });

  it("wires aria-controls and ArrowLeft/ArrowRight keyboard navigation on Right Pane cockpit tabs", async () => {
    const base = makeRoom({
      roomId: "MOB01",
      mode: "ONE_PLAYER_BOT",
      phase: "REVISION",
      viewerSeat: 0,
    });
    const { store } = createHarness(base);
    saveSeatSession({
      roomId: "MOB01",
      seatToken: "tok-mob",
      seatIndex: 0,
      mode: "ONE_PLAYER_BOT",
      playerName: "Commander 1",
    });

    render(<PlayWorkspace roomId="MOB01" store={store} skipLocalMonacoBootstrap />);

    const codeTab = await screen.findByRole("tab", { name: /^code$/i });
    const logTab = screen.getByRole("tab", { name: /^log/i });
    expect(codeTab).toHaveAttribute("aria-controls", "cockpit-panel-code");
    expect(codeTab).toHaveAttribute("aria-selected", "true");

    codeTab.focus();
    fireEvent.keyDown(codeTab, { key: "ArrowRight" });
    expect(logTab).toHaveAttribute("aria-selected", "true");
    expect(logTab).toHaveFocus();

    fireEvent.keyDown(logTab, { key: "ArrowLeft" });
    expect(codeTab).toHaveAttribute("aria-selected", "true");
    expect(codeTab).toHaveFocus();
  });

  it("renders ServerWakeupOverlay when reconnecting an already-loaded room without mobile chrome", async () => {
    const base = makeRoom({
      roomId: "WAKE02",
      mode: "ONE_PLAYER_BOT",
      phase: "REVISION",
      viewerSeat: 0,
    });
    const { store } = createHarness(base);
    saveSeatSession({
      roomId: "WAKE02",
      seatToken: "tok-wake",
      seatIndex: 0,
      mode: "ONE_PLAYER_BOT",
      playerName: "Commander 1",
    });

    render(<PlayWorkspace roomId="WAKE02" store={store} skipLocalMonacoBootstrap />);
    await screen.findByTestId("hex-board-scroll-container");

    expect(screen.queryByTestId("mobile-workspace-tabs")).not.toBeInTheDocument();
    expect(screen.getByRole("tablist", { name: /workspace tools/i })).toBeInTheDocument();

    // Simulate wakingUp while room is already hydrated (preserveState: true)
    act(() => {
      store.setState({ wakingUp: true, wakeElapsedMs: 5_000 });
    });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("shows Revise (-revCost) on dirty REVISION and toggles Zen editor expansion", async () => {
    const base = makeRoom({
      roomId: "MOB01",
      mode: "ONE_PLAYER_BOT",
      phase: "REVISION",
      activeSeatIndex: 0,
      viewerSeat: 0,
      myPlan: "done",
    });
    const { store } = createHarness(base);
    saveSeatSession({
      roomId: "MOB01",
      seatToken: "tok-mob",
      seatIndex: 0,
      mode: "ONE_PLAYER_BOT",
      playerName: "Commander 1",
    });

    render(<PlayWorkspace roomId="MOB01" store={store} skipLocalMonacoBootstrap />);
    await screen.findByTestId("editor-action-footer");

    act(() => {
      store.getState().setDraftPlan("move up\ndone");
    });

    expect(screen.getByTestId("editor-action-footer")).toHaveTextContent(
      `Revise Plan (-${base.config.revCost} budget)`
    );

    const expandBtn = screen.getByRole("button", { name: /expand editor/i });
    expect(expandBtn).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(expandBtn);
    expect(screen.getByRole("button", { name: /collapse editor/i })).toHaveAttribute(
      "aria-pressed",
      "true"
    );

    const hideIdeBtn = screen.getByRole("button", { name: /^hide ide$/i });
    fireEvent.click(hideIdeBtn);
    expect(screen.getByTestId("cockpit-right-panel")).toHaveClass("hidden");

    const showIdeBtn = screen.getByRole("button", { name: /^show ide$/i });
    fireEvent.click(showIdeBtn);
    expect(screen.getByTestId("cockpit-right-panel")).not.toHaveClass("hidden");
  });

  it("auto-recovers on window online and visibilitychange for non-fatal sessions and skips fatal ones", async () => {
    const base = makeRoom({ roomId: "RECV01", phase: "REVISION" });
    const harness = createHarness(base);
    saveSeatSession({
      roomId: "RECV01",
      seatToken: "tok-recv",
      seatIndex: 0,
      mode: "ONE_PLAYER_BOT",
      playerName: "Commander 1",
    });

    const reconnectSpy = vi.spyOn(harness.store.getState(), "reconnectRoom");
    const syncSpy = vi.spyOn(harness.store.getState(), "syncRoom");

    const { unmount } = render(
      <PlayWorkspace roomId="RECV01" store={harness.store} skipLocalMonacoBootstrap />
    );
    await screen.findByTestId("play-workspace");

    // Connected + visible -> syncRoom
    act(() => {
      harness.store.setState({ connectionStatus: "connected", fatalSessionError: false });
      window.dispatchEvent(new Event("online"));
    });
    expect(syncSpy).toHaveBeenCalledTimes(1);

    // Disconnected (non-fatal) + visibilitychange visible -> reconnectRoom
    act(() => {
      harness.store.setState({ connectionStatus: "disconnected", fatalSessionError: false });
      Object.defineProperty(document, "visibilityState", {
        value: "visible",
        configurable: true,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(reconnectSpy).toHaveBeenCalledTimes(1);

    // Fatal error -> must NOT reconnect
    act(() => {
      harness.store.setState({ connectionStatus: "error", fatalSessionError: true });
      window.dispatchEvent(new Event("online"));
    });
    expect(reconnectSpy).toHaveBeenCalledTimes(1);

    // Cleaned up on unmount
    unmount();
    act(() => {
      harness.store.setState({ connectionStatus: "disconnected", fatalSessionError: false });
      window.dispatchEvent(new Event("online"));
    });
    expect(reconnectSpy).toHaveBeenCalledTimes(1);
  });
});
