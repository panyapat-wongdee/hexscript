import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LobbyClient } from "@/components/lobby/LobbyClient";
import * as api from "@/lib/api";
import { HexScriptApiError } from "@/lib/api";
import {
  loadPlayerName,
  loadSeatSession,
  savePlayerName,
  saveSeatSession,
} from "@/lib/storage";
import { DEFAULT_GAME_CONFIG } from "@/types/hexscript";

const mockPush = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
  }),
}));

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

describe("LobbyClient", () => {
  let memoryStorage: Storage;

  beforeEach(() => {
    memoryStorage = createMemoryStorage();
    Object.defineProperty(window, "localStorage", {
      value: memoryStorage,
      configurable: true,
      writable: true,
    });
    savePlayerName("Commander 1");
    window.history.replaceState({}, "", "/");
    mockPush.mockReset();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(document, "visibilityState", {
      value: "visible",
      configurable: true,
    });
    memoryStorage.clear();
    window.history.replaceState({}, "", "/");
    vi.restoreAllMocks();
  });

  it("renders Direct Command Deck on first visit with default Commander callsign and supports changing name via modal", async () => {
    const user = userEvent.setup();
    memoryStorage.clear();

    render(<LobbyClient />);

    expect(
      screen.getByRole("heading", { name: /^hexscript$/i })
    ).toBeInTheDocument();
    expect(
      screen.queryByLabelText(/key capabilities/i)
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("active-player-name")).toHaveTextContent(
      "Commander"
    );
    expect(
      screen.getByRole("tab", { name: /create room/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("tab", { name: /join room/i })
    ).toBeInTheDocument();

    // Open Change Name modal, verify blank validation, and update callsign
    await user.click(screen.getByRole("button", { name: /change name/i }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeInTheDocument();
    const modalInput = within(dialog).getByLabelText(/player name/i);
    await user.clear(modalInput);
    await user.click(within(dialog).getByRole("button", { name: /save name/i }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent(
      /player name cannot be empty/i
    );

    await user.type(modalInput, "Commander Alice");
    await user.click(within(dialog).getByRole("button", { name: /save name/i }));

    expect(loadPlayerName()).toBe("Commander Alice");
    expect(screen.getByTestId("active-player-name")).toHaveTextContent(
      "Commander Alice"
    );
  });

  it("creates a 1P vs Bot room with custom difficulty and timers, saves session, and navigates", async () => {
    const user = userEvent.setup();
    savePlayerName("Alice");
    const createRoomSpy = vi.spyOn(api, "createRoom").mockResolvedValue({
      roomId: "BOT777",
      seatToken: "token-bot-1",
      seatIndex: 0,
      mode: "ONE_PLAYER_BOT",
      phase: "INIT_PLANNING",
    });

    render(<LobbyClient />);

    await user.click(screen.getByRole("button", { name: /hard/i }));
    await user.click(screen.getByRole("switch", { name: /unlimited timers/i }));

    const initPlanInput = screen.getByLabelText(/initial plan \(sec\)/i);
    await user.clear(initPlanInput);
    await user.type(initPlanInput, "120");

    await user.click(screen.getByRole("button", { name: /launch match/i }));

    await waitFor(() => {
      expect(createRoomSpy).toHaveBeenCalledWith(
        {
          mode: "ONE_PLAYER_BOT",
          playerName: "Alice",
          botDifficulty: "HARD",
          botPersonality: "BALANCED",
          unlimitedTimers: false,
          config: {
            ...DEFAULT_GAME_CONFIG,
            unlimitedTimers: false,
            initPlanSeconds: 120,
          },
        },
        expect.any(AbortSignal)
      );
    });

    expect(loadSeatSession("BOT777")).toMatchObject({
      roomId: "BOT777",
      seatToken: "token-bot-1",
      seatIndex: 0,
      mode: "ONE_PLAYER_BOT",
      playerName: "Alice",
    });
    expect(mockPush).toHaveBeenCalledWith("/play/BOT777");
  });

  it("supports Match Archetype Presets (Quick Duel, Grand Arena, Custom) and Expert bot selection", async () => {
    const user = userEvent.setup();
    savePlayerName("Alice");
    const createRoomSpy = vi.spyOn(api, "createRoom").mockResolvedValue({
      roomId: "QCK101",
      seatToken: "tok-qck-1",
      seatIndex: 0,
      mode: "ONE_PLAYER_BOT",
      phase: "INIT_PLANNING",
    });

    render(<LobbyClient />);

    await user.click(screen.getByRole("button", { name: /quick duel/i }));
    await user.click(screen.getByRole("button", { name: /expert/i }));
    await user.click(screen.getByRole("button", { name: /launch match/i }));

    await waitFor(() => {
      expect(createRoomSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          botDifficulty: "EXPERT",
          unlimitedTimers: true,
          config: expect.objectContaining({
            rows: 10,
            cols: 10,
            initBudget: 1500,
            initCenterDeposit: 300,
            revCost: 50,
            interestPct: 4,
            unlimitedTimers: true,
            enableTerrain: true,
            territoryWinPercent: 0,
            maxActionsPerTurn: 8,
            secondPlayerBudgetBonusPct: 10,
          }),
        }),
        expect.any(AbortSignal)
      );
    });
  });

  it("creates a 2P Online room and hides bot difficulty selector", async () => {
    const user = userEvent.setup();
    const createRoomSpy = vi.spyOn(api, "createRoom").mockResolvedValue({
      roomId: "PVP101",
      seatToken: "token-pvp-0",
      seatIndex: 0,
      mode: "TWO_PLAYER_ONLINE",
      phase: "LOBBY",
    });

    render(<LobbyClient />);

    await user.click(screen.getByRole("button", { name: /2p online/i }));
    expect(
      screen.queryByRole("group", { name: /bot difficulty/i })
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /launch match/i }));

    await waitFor(() => {
      expect(createRoomSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          mode: "TWO_PLAYER_ONLINE",
          botDifficulty: null,
        }),
        expect.any(AbortSignal)
      );
    });
    expect(mockPush).toHaveBeenCalledWith("/play/PVP101");
  });

  it("submits minSpawnDistance & maxTurns and rejects minSpawnDistance exceeding max corner distance", async () => {
    const user = userEvent.setup();
    const createRoomSpy = vi.spyOn(api, "createRoom").mockResolvedValue({
      roomId: "SPAWN1",
      seatToken: "token-sp",
      seatIndex: 0,
      mode: "ONE_PLAYER_BOT",
      phase: "INIT_PLANNING",
    });

    render(<LobbyClient />);

    await user.click(screen.getByRole("button", { name: /match rules/i }));

    const rowsInput = screen.getByLabelText(/rows \(4-30\)/i);
    const colsInput = screen.getByLabelText(/columns \(4-30\)/i);
    await user.clear(rowsInput);
    await user.type(rowsInput, "4");
    await user.clear(colsInput);
    await user.type(colsInput, "4");

    const minSpawnInput = screen.getByLabelText(/min spawn distance/i);
    await user.clear(minSpawnInput);
    await user.type(minSpawnInput, "6");
    await user.click(screen.getByRole("button", { name: /launch match/i }));

    expect(screen.getByRole("alert")).toHaveTextContent(/min spawn distance/i);
    expect(createRoomSpy).not.toHaveBeenCalled();

    await user.clear(minSpawnInput);
    await user.type(minSpawnInput, "3");
    const maxTurnsInput = screen.getByLabelText(/max turns/i);
    await user.clear(maxTurnsInput);
    await user.type(maxTurnsInput, "50");

    await user.click(screen.getByRole("button", { name: /launch match/i }));

    await waitFor(() => {
      expect(createRoomSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          config: expect.objectContaining({
            rows: 4,
            cols: 4,
            minSpawnDistance: 3,
            maxTurns: 50,
          }),
        }),
        expect.any(AbortSignal)
      );
    });
  });

  it("validates advanced Match Rules client-side and submits valid custom config", async () => {
    const user = userEvent.setup();
    const createRoomSpy = vi.spyOn(api, "createRoom").mockResolvedValue({
      roomId: "CFG404",
      seatToken: "token-cfg",
      seatIndex: 0,
      mode: "ONE_PLAYER_BOT",
      phase: "INIT_PLANNING",
    });

    render(<LobbyClient />);

    await user.click(screen.getByRole("button", { name: /match rules/i }));

    const rowsInput = screen.getByLabelText(/rows \(4-30\)/i);
    await user.clear(rowsInput);
    await user.type(rowsInput, "2");
    await user.click(screen.getByRole("button", { name: /launch match/i }));

    expect(screen.getByRole("alert")).toHaveTextContent(/rows must be/i);
    expect(createRoomSpy).not.toHaveBeenCalled();

    await user.clear(rowsInput);
    await user.type(rowsInput, "12");

    const colsInput = screen.getByLabelText(/columns \(4-30\)/i);
    await user.clear(colsInput);
    await user.type(colsInput, "10");

    const budgetInput = screen.getByLabelText(/initial budget/i);
    await user.clear(budgetInput);
    await user.type(budgetInput, "5000");

    await user.click(screen.getByRole("button", { name: /launch match/i }));

    await waitFor(() => {
      expect(createRoomSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          config: expect.objectContaining({
            rows: 12,
            cols: 10,
            initBudget: 5000,
          }),
        }),
        expect.any(AbortSignal)
      );
    });
  });

  it("joins a room with auto-trimmed & uppercased code and saves session", async () => {
    const user = userEvent.setup();
    savePlayerName("Bob");
    const joinRoomSpy = vi.spyOn(api, "joinRoom").mockResolvedValue({
      roomId: "AB12CD",
      seatToken: "token-seat-1",
      seatIndex: 1,
      mode: "TWO_PLAYER_ONLINE",
      phase: "INIT_PLANNING",
    });

    render(<LobbyClient />);

    await user.click(screen.getByRole("tab", { name: /join room/i }));
    await user.type(screen.getByLabelText(/room id/i), " ab12cd ");

    await user.click(screen.getByRole("button", { name: /join match/i }));

    await waitFor(() => {
      expect(joinRoomSpy).toHaveBeenCalledWith(
        "AB12CD",
        {
          playerName: "Bob",
        },
        expect.any(AbortSignal)
      );
    });

    expect(loadSeatSession("AB12CD")).toMatchObject({
      roomId: "AB12CD",
      seatToken: "token-seat-1",
      seatIndex: 1,
      playerName: "Bob",
    });
    expect(mockPush).toHaveBeenCalledWith("/play/AB12CD");
  });

  it("auto-selects Join Room tab and prefills code when ?join=CODE is in the URL", () => {
    window.history.replaceState({}, "", "/?join=xyz987");

    render(<LobbyClient />);

    expect(screen.getByRole("tab", { name: /join room/i })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    expect(screen.getByLabelText(/room id/i)).toHaveValue("XYZ987");
  });

  it("shows Resume Recent Match banner for stored session and clears it on Clear", async () => {
    const user = userEvent.setup();
    saveSeatSession({
      roomId: "SAVED1",
      seatToken: "secret-1",
      seatIndex: 0,
      mode: "TWO_PLAYER_ONLINE",
      playerName: "Commander Saved",
      savedAt: 1_700_000_000_000,
    });

    render(<LobbyClient />);

    expect(screen.getByText(/resume recent match/i)).toBeInTheDocument();
    expect(screen.getByText("SAVED1")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /resume/i })).toHaveAttribute(
      "href",
      "/play/SAVED1"
    );

    await user.click(
      screen.getByRole("button", { name: /clear saved match/i })
    );

    expect(screen.queryByText(/resume recent match/i)).not.toBeInTheDocument();
    expect(loadSeatSession("SAVED1")).toBeNull();
  });

  it("displays API error messages inline on create or join failure", async () => {
    const user = userEvent.setup();
    vi.spyOn(api, "createRoom").mockRejectedValue(
      new HexScriptApiError("Server rejected room config", 400, "BAD_REQUEST")
    );
    vi.spyOn(api, "joinRoom").mockRejectedValue(
      new HexScriptApiError("Room NOTFOUND not found", 404, "ROOM_NOT_FOUND")
    );

    render(<LobbyClient />);

    await user.click(screen.getByRole("button", { name: /launch match/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Server rejected room config"
      );
    });

    await user.click(screen.getByRole("tab", { name: /join room/i }));
    await user.type(screen.getByLabelText(/room id/i), "NOTFOUND");
    await user.click(screen.getByRole("button", { name: /join match/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Room NOTFOUND not found"
      );
    });
  });

  it("shows Room Browser 3/3 cap, disables new room creation when full, and wakes sleeping server on demand", async () => {
    const user = userEvent.setup();
    vi.spyOn(api, "fetchRooms").mockResolvedValue({
      activeCount: 3,
      maxRooms: 3,
      rooms: [
        {
          roomId: "JOIN01",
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
    });
    const joinSpy = vi
      .spyOn(api, "joinRoom")
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce({
        roomId: "JOIN01",
        seatToken: "tok-wake",
        seatIndex: 1,
        mode: "TWO_PLAYER_ONLINE",
        phase: "INIT_PLANNING",
      });
    vi.spyOn(api, "checkServerHealth").mockResolvedValue({
      status: "UP",
      service: "hexscript-server",
    });

    render(<LobbyClient />);

    expect(
      await screen.findByText(/active rooms:\s*3\s*\/\s*3/i)
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /launch match/i })
    ).toBeDisabled();

    await user.click(screen.getByRole("button", { name: /join join01/i }));

    await waitFor(() => {
      expect(joinSpy).toHaveBeenCalledTimes(2);
      expect(mockPush).toHaveBeenCalledWith("/play/JOIN01");
    });
  });

  it("clears stale saved session when closing an already-evicted 404 room from Room Browser", async () => {
    const user = userEvent.setup();
    saveSeatSession({
      roomId: "EVCT01",
      seatToken: "stale-token",
      seatIndex: 0,
      mode: "ONE_PLAYER_BOT",
      playerName: "Alice",
      savedAt: 1_700_000_000_000,
    });

    vi.spyOn(api, "fetchRooms")
      .mockResolvedValueOnce({
        activeCount: 1,
        maxRooms: 3,
        rooms: [
          {
            roomId: "EVCT01",
            mode: "ONE_PLAYER_BOT",
            phase: "GAME_OVER",
            hostName: "Alice",
            guestName: "HexBot (Normal)",
            botDifficulty: "NORMAL",
            joinedPlayers: 2,
            maxPlayers: 2,
            rows: 20,
            cols: 15,
            realTurn: 5,
            lastActivityEpochMs: 1_700_000_000_000,
            finishedEpochMs: 1_700_000_000_000,
          },
        ],
      })
      .mockResolvedValueOnce({
        activeCount: 0,
        maxRooms: 3,
        rooms: [],
      });
    vi.spyOn(api, "closeRoom").mockRejectedValueOnce(
      new HexScriptApiError("Room not found", 404, "ROOM_NOT_FOUND")
    );

    render(<LobbyClient />);

    expect(await screen.findByTestId("room-browser-row-EVCT01")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /close evct01/i }));

    await waitFor(() => {
      expect(loadSeatSession("EVCT01")).toBeNull();
      expect(screen.queryByText(/resume recent match/i)).not.toBeInTheDocument();
    });
  });

  it("exposes allowSpectators switch in 2P Online create form", async () => {
    vi.spyOn(api, "fetchRooms").mockResolvedValue({
      activeCount: 1,
      maxRooms: 3,
      rooms: [
        {
          roomId: "ACT01",
          mode: "ONE_PLAYER_BOT",
          phase: "EXECUTING",
          hostName: "Alice",
          guestName: "HexBot (Normal)",
          botDifficulty: "NORMAL",
          joinedPlayers: 2,
          maxPlayers: 2,
          rows: 10,
          cols: 10,
          realTurn: 1,
          lastActivityEpochMs: 1_700_000_000_000,
          finishedEpochMs: null,
          allowSpectators: true,
          spectatorCount: 0,
        },
      ],
    });
    const createSpy = vi.spyOn(api, "createRoom").mockResolvedValue({
      roomId: "SPEC2P",
      seatToken: "tok-0",
      seatIndex: 0,
      mode: "TWO_PLAYER_ONLINE",
      phase: "LOBBY",
    });

    const user = userEvent.setup();
    render(<LobbyClient />);

    expect(await screen.findByTestId("room-browser-row-ACT01")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /2p online/i }));
    const specSwitch = screen.getByRole("switch", { name: /allow spectators/i });
    expect(specSwitch).toHaveAttribute("data-state", "unchecked");
    await user.click(specSwitch);
    await user.click(screen.getByRole("button", { name: /launch match/i }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          mode: "TWO_PLAYER_ONLINE",
          allowSpectators: true,
        }),
        expect.anything()
      );
    });
  });

  it("auto-refreshes rooms every 12s only after initial server response while page is visible", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let resolveInitial!: (value: import("@/types/hexscript").RoomBrowserResponse) => void;
    const initialPromise = new Promise<import("@/types/hexscript").RoomBrowserResponse>(
      (resolve) => {
        resolveInitial = resolve;
      }
    );
    const fetchSpy = vi
      .spyOn(api, "fetchRooms")
      .mockReturnValueOnce(initialPromise)
      .mockResolvedValue({
        activeCount: 1,
        maxRooms: 3,
        rooms: [
          {
            roomId: "ACT01",
            mode: "ONE_PLAYER_BOT",
            phase: "EXECUTING",
            hostName: "Alice",
            guestName: "HexBot (Normal)",
            botDifficulty: "NORMAL",
            joinedPlayers: 2,
            maxPlayers: 2,
            rows: 10,
            cols: 10,
            realTurn: 1,
            lastActivityEpochMs: 1_700_000_000_000,
            finishedEpochMs: null,
            allowSpectators: true,
            spectatorCount: 0,
          },
        ],
      });

    render(<LobbyClient />);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Before first server response succeeds, interval must NOT fire
    await act(async () => {
      await vi.advanceTimersByTimeAsync(24_000);
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Resolve initial response -> now hasServerResponded=true with activeCount=1
    await act(async () => {
      resolveInitial({
        activeCount: 1,
        maxRooms: 3,
        rooms: [
          {
            roomId: "ACT01",
            mode: "ONE_PLAYER_BOT",
            phase: "EXECUTING",
            hostName: "Alice",
            guestName: "HexBot (Normal)",
            botDifficulty: "NORMAL",
            joinedPlayers: 2,
            maxPlayers: 2,
            rows: 10,
            cols: 10,
            realTurn: 1,
            lastActivityEpochMs: 1_700_000_000_000,
            finishedEpochMs: null,
            allowSpectators: true,
            spectatorCount: 0,
          },
        ],
      });
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(12_000);
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    // Hiding tab pauses interval immediately
    Object.defineProperty(document, "visibilityState", {
      value: "hidden",
      configurable: true,
    });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(24_000);
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("stops passive 12s auto-refresh polling after a background fetch failure until explicit refresh succeeds", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fetchSpy = vi
      .spyOn(api, "fetchRooms")
      .mockResolvedValueOnce({
        activeCount: 1,
        maxRooms: 3,
        rooms: [
          {
            roomId: "ERR01",
            mode: "ONE_PLAYER_BOT",
            phase: "EXECUTING",
            hostName: "Alice",
            guestName: "HexBot (Normal)",
            botDifficulty: "NORMAL",
            joinedPlayers: 2,
            maxPlayers: 2,
            rows: 10,
            cols: 10,
            realTurn: 1,
            lastActivityEpochMs: 1_700_000_000_000,
            finishedEpochMs: null,
            allowSpectators: true,
            spectatorCount: 0,
          },
        ],
      })
      .mockRejectedValueOnce(new Error("Network offline"))
      .mockResolvedValue({
        activeCount: 1,
        maxRooms: 3,
        rooms: [],
      });

    render(<LobbyClient />);
    expect(await screen.findByTestId("room-browser-row-ERR01")).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // 12s tick fails -> polling must pause automatically
    await act(async () => {
      await vi.advanceTimersByTimeAsync(12_000);
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(36_000);
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("traps focus in Change Name modal, supports ArrowRight tab switching, and prunes stale Resume Recent Match", async () => {
    const user = userEvent.setup();
    savePlayerName("Alpha");
    saveSeatSession({
      roomId: "OLD999",
      seatToken: "tok-old",
      seatIndex: 0,
      mode: "ONE_PLAYER_BOT",
      playerName: "Alpha",
    });

    vi.spyOn(api, "fetchRooms").mockResolvedValue({
      activeCount: 0,
      maxRooms: 3,
      rooms: [],
    });

    render(<LobbyClient />);

    // Once server confirms 0 active rooms, stale Resume Recent Match disappears
    await waitFor(() => {
      expect(screen.queryByText(/resume recent match/i)).not.toBeInTheDocument();
    });

    // Keyboard ArrowRight switches tablist between Create Room and Join Room
    const createTab = screen.getByRole("tab", { name: /create room/i });
    const joinTab = screen.getByRole("tab", { name: /join room/i });
    expect(createTab).toHaveAttribute("tabIndex", "0");
    expect(joinTab).toHaveAttribute("tabIndex", "-1");
    createTab.focus();
    fireEvent.keyDown(createTab, { key: "ArrowRight" });
    expect(joinTab).toHaveAttribute("aria-selected", "true");
    expect(document.activeElement).toBe(joinTab);

    // Open Change Name modal, verify focus trap & restoration on Escape
    const changeBtn = screen.getByRole("button", { name: /change name/i });
    await user.click(changeBtn);
    const dialog = screen.getByRole("dialog", { name: /change player name/i });
    expect(dialog).toBeInTheDocument();

    const saveBtn = screen.getByRole("button", { name: /save name/i });
    saveBtn.focus();
    fireEvent.keyDown(dialog, { key: "Tab" });
    expect(dialog.contains(document.activeElement)).toBe(true);

    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(changeBtn).toHaveFocus();
    });
  });

  it("displays an error alert when Quick Play fails", async () => {
    const user = userEvent.setup();
    savePlayerName("Alice");
    vi.spyOn(api, "fetchRooms").mockResolvedValue({
      activeCount: 0,
      maxRooms: 3,
      rooms: [],
    });
    vi.spyOn(api, "quickPlay").mockRejectedValueOnce(new Error("Room capacity reached"));

    render(<LobbyClient />);
    await user.click(screen.getByRole("button", { name: /quick play \(2p\)/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/room capacity reached/i);
  });
});
