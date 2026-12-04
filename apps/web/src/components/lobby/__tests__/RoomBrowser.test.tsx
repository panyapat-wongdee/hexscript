import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { RoomBrowser } from "@/components/lobby/RoomBrowser";
import type { RoomBrowserResponse } from "@/types/hexscript";

const SAMPLE_BROWSER: RoomBrowserResponse = {
  activeCount: 3,
  maxRooms: 3,
  rooms: [
    {
      roomId: "OPEN01",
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
    {
      roomId: "BOT002",
      mode: "ONE_PLAYER_BOT",
      phase: "REVISION",
      hostName: "SoloHost",
      guestName: "HexBot (Normal)",
      botDifficulty: "NORMAL",
      joinedPlayers: 2,
      maxPlayers: 2,
      rows: 16,
      cols: 16,
      realTurn: 4,
      lastActivityEpochMs: 1_700_000_010_000,
      finishedEpochMs: null,
    },
    {
      roomId: "DONE03",
      mode: "TWO_PLAYER_ONLINE",
      phase: "GAME_OVER",
      hostName: "P1",
      guestName: "P2",
      botDifficulty: null,
      joinedPlayers: 2,
      maxPlayers: 2,
      rows: 12,
      cols: 12,
      realTurn: 9,
      lastActivityEpochMs: 1_700_000_020_000,
      finishedEpochMs: 1_700_000_020_000,
    },
  ],
};

describe("RoomBrowser", () => {
  it("renders room capacity indicator, modes, and context-aware actions", async () => {
    const user = userEvent.setup();
    const onRefresh = vi.fn();
    const onJoinRoom = vi.fn();
    const onCloseRoom = vi.fn();

    render(
      <RoomBrowser
        browser={SAMPLE_BROWSER}
        loading={false}
        waking={false}
        error={null}
        savedSessions={{
          BOT002: {
            roomId: "BOT002",
            seatToken: "secret-bot-tok",
            seatIndex: 0,
            mode: "ONE_PLAYER_BOT",
            playerName: "SoloHost",
            savedAt: 1_700_000_000_000,
          },
        }}
        busyRoomId={null}
        defaultPlayerName="Challenger"
        onRefresh={onRefresh}
        onJoinRoom={onJoinRoom}
        onCloseRoom={onCloseRoom}
      />
    );

    expect(screen.getByText(/active rooms:\s*3\s*\/\s*3/i)).toBeInTheDocument();

    // Open 2P lobby room exposes Join Match with editable Player / Spectator Name
    const callsignInput = screen.getByLabelText(/player \/ spectator name/i);
    expect(callsignInput).toHaveValue("Challenger");
    await user.clear(callsignInput);
    await user.type(callsignInput, "Alice");

    await user.click(screen.getByRole("button", { name: /join open01/i }));
    expect(onJoinRoom).toHaveBeenCalledWith("OPEN01", "Alice");

    // Locally owned saved room exposes Resume + Close Room
    expect(screen.getByRole("link", { name: /resume bot002/i })).toHaveAttribute(
      "href",
      "/play/BOT002"
    );
    await user.click(screen.getByRole("button", { name: /close bot002/i }));
    expect(onCloseRoom).toHaveBeenCalledWith(
      expect.objectContaining({ roomId: "BOT002", seatToken: "secret-bot-tok" })
    );

    // Finished room without local seat shows closing soon label
    expect(screen.getByText(/finished — closing soon/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /refresh rooms/i }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("hides Close Room button for non-owner (seatIndex 1) saved sessions", () => {
    render(
      <RoomBrowser
        browser={SAMPLE_BROWSER}
        loading={false}
        waking={false}
        error={null}
        savedSessions={{
          DONE03: {
            roomId: "DONE03",
            seatToken: "guest-tok",
            seatIndex: 1,
            mode: "TWO_PLAYER_ONLINE",
            playerName: "GuestP2",
            savedAt: 1_700_000_000_000,
          },
        }}
        busyRoomId={null}
        defaultPlayerName="GuestP2"
        onRefresh={vi.fn()}
        onJoinRoom={vi.fn()}
        onCloseRoom={vi.fn()}
      />
    );

    expect(
      screen.getByRole("link", { name: /resume done03/i })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /close done03/i })
    ).not.toBeInTheDocument();
  });

  it("shows Spectate action only on open-spectator rooms without a saved player session", async () => {
    const user = userEvent.setup();
    const onSpectateRoom = vi.fn();

    const browserWithSpectators: RoomBrowserResponse = {
      activeCount: 3,
      maxRooms: 3,
      rooms: [
        {
          roomId: "BOT77",
          mode: "ONE_PLAYER_BOT",
          phase: "EXECUTING",
          hostName: "Solo",
          guestName: "HexBot (Normal)",
          botDifficulty: "NORMAL",
          joinedPlayers: 2,
          maxPlayers: 2,
          rows: 10,
          cols: 10,
          realTurn: 2,
          lastActivityEpochMs: 1_700_000_000_000,
          finishedEpochMs: null,
          allowSpectators: true,
          spectatorCount: 2,
        },
        {
          roomId: "PUB2P",
          mode: "TWO_PLAYER_ONLINE",
          phase: "REVISION",
          hostName: "P1",
          guestName: "P2",
          botDifficulty: null,
          joinedPlayers: 2,
          maxPlayers: 2,
          rows: 10,
          cols: 10,
          realTurn: 3,
          lastActivityEpochMs: 1_700_000_000_000,
          finishedEpochMs: null,
          allowSpectators: true,
          spectatorCount: 1,
        },
        {
          roomId: "PRIV2P",
          mode: "TWO_PLAYER_ONLINE",
          phase: "REVISION",
          hostName: "P3",
          guestName: "P4",
          botDifficulty: null,
          joinedPlayers: 2,
          maxPlayers: 2,
          rows: 10,
          cols: 10,
          realTurn: 3,
          lastActivityEpochMs: 1_700_000_000_000,
          finishedEpochMs: null,
          allowSpectators: false,
          spectatorCount: 0,
        },
      ],
    };

    render(
      <RoomBrowser
        browser={browserWithSpectators}
        loading={false}
        waking={false}
        error={null}
        savedSessions={{}}
        busyRoomId={null}
        defaultPlayerName="Observer"
        onRefresh={vi.fn()}
        onJoinRoom={vi.fn()}
        onCloseRoom={vi.fn()}
        onSpectateRoom={onSpectateRoom}
      />
    );

    const botSpectateBtn = screen.getByRole("button", { name: /spectate bot77/i });
    const pubSpectateBtn = screen.getByRole("button", { name: /spectate pub2p/i });
    expect(botSpectateBtn).toBeInTheDocument();
    expect(pubSpectateBtn).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /spectate priv2p/i })).not.toBeInTheDocument();
    expect(screen.getByText(/2 watching/i)).toBeInTheDocument();

    await user.click(pubSpectateBtn);
    expect(onSpectateRoom).toHaveBeenCalledWith("PUB2P", "Observer");
  });

  it("renders eviction countdown badges for ABANDONED and GAME_OVER rooms", () => {
    const now = Date.now();
    const browserWithCountdowns: RoomBrowserResponse = {
      activeCount: 2,
      maxRooms: 3,
      rooms: [
        {
          roomId: "ABND01",
          mode: "ONE_PLAYER_BOT",
          phase: "REVISION",
          hostName: "Alice",
          guestName: "HexBot (Normal)",
          botDifficulty: "NORMAL",
          joinedPlayers: 2,
          maxPlayers: 2,
          rows: 10,
          cols: 10,
          realTurn: 2,
          lastActivityEpochMs: now - 10_000,
          finishedEpochMs: null,
          allowSpectators: true,
          spectatorCount: 0,
          evictionDeadlineEpochMs: now + 45_000,
          evictionReason: "ABANDONED",
        },
        {
          roomId: "OVER02",
          mode: "TWO_PLAYER_ONLINE",
          phase: "GAME_OVER",
          hostName: "P1",
          guestName: "P2",
          botDifficulty: null,
          joinedPlayers: 2,
          maxPlayers: 2,
          rows: 10,
          cols: 10,
          realTurn: 9,
          lastActivityEpochMs: now - 20_000,
          finishedEpochMs: now - 20_000,
          allowSpectators: false,
          spectatorCount: 0,
          evictionDeadlineEpochMs: now + 40_000,
          evictionReason: "GAME_OVER",
        },
      ],
    };

    render(
      <RoomBrowser
        browser={browserWithCountdowns}
        loading={false}
        waking={false}
        error={null}
        savedSessions={{}}
        busyRoomId={null}
        defaultPlayerName="Challenger"
        onRefresh={vi.fn()}
        onJoinRoom={vi.fn()}
        onCloseRoom={vi.fn()}
      />
    );

    expect(screen.getAllByText(/closes in/i).length).toBeGreaterThanOrEqual(2);
  });

  it("labels Player / Spectator Name and renders Closing... when eviction deadline already passed", () => {
    const now = Date.now();
    render(
      <RoomBrowser
        browser={{
          activeCount: 1,
          maxRooms: 3,
          rooms: [
            {
              roomId: "EXP01",
              mode: "TWO_PLAYER_ONLINE",
              phase: "GAME_OVER",
              hostName: "P1",
              guestName: "P2",
              botDifficulty: null,
              joinedPlayers: 2,
              maxPlayers: 2,
              rows: 10,
              cols: 10,
              realTurn: 5,
              lastActivityEpochMs: now - 70_000,
              finishedEpochMs: now - 65_000,
              allowSpectators: false,
              spectatorCount: 0,
              evictionDeadlineEpochMs: now - 5_000,
              evictionReason: "GAME_OVER",
            },
          ],
        }}
        loading={false}
        waking={false}
        error={null}
        savedSessions={{}}
        busyRoomId={null}
        defaultPlayerName="Challenger"
        onRefresh={vi.fn()}
        onJoinRoom={vi.fn()}
        onCloseRoom={vi.fn()}
      />
    );

    expect(screen.getByLabelText(/player \/ spectator name/i)).toBeInTheDocument();
    expect(screen.getByText(/closing\.\.\./i)).toBeInTheDocument();
  });

  it("allows Seat 1 to close a ONE_PLAYER_BOT continued room from lobby", () => {
    render(
      <RoomBrowser
        browser={{
          activeCount: 1,
          maxRooms: 3,
          rooms: [
            {
              roomId: "BOT99",
              mode: "ONE_PLAYER_BOT",
              phase: "REVISION",
              hostName: "HexBot",
              guestName: "Bob",
              botDifficulty: "NORMAL",
              joinedPlayers: 2,
              maxPlayers: 2,
              rows: 10,
              cols: 10,
              realTurn: 3,
              lastActivityEpochMs: Date.now(),
              finishedEpochMs: null,
              allowSpectators: true,
              spectatorCount: 0,
            },
          ],
        }}
        loading={false}
        waking={false}
        error={null}
        savedSessions={{
          BOT99: {
            roomId: "BOT99",
            seatToken: "tok-seat1",
            seatIndex: 1,
            mode: "ONE_PLAYER_BOT",
            playerName: "Bob",
            savedAt: Date.now(),
          },
        }}
        busyRoomId={null}
        defaultPlayerName="Bob"
        onRefresh={vi.fn()}
        onJoinRoom={vi.fn()}
        onCloseRoom={vi.fn()}
      />
    );

    expect(screen.getByRole("button", { name: /close bot99/i })).toBeInTheDocument();
  });

  it("hides Close Room button for spectator sessions on ONE_PLAYER_BOT rooms", () => {
    render(
      <RoomBrowser
        browser={{
          activeCount: 1,
          maxRooms: 3,
          rooms: [
            {
              roomId: "BOTSP1",
              mode: "ONE_PLAYER_BOT",
              phase: "EXECUTING",
              hostName: "Alice",
              guestName: "HexBot (Normal)",
              botDifficulty: "NORMAL",
              joinedPlayers: 2,
              maxPlayers: 2,
              rows: 10,
              cols: 10,
              realTurn: 2,
              lastActivityEpochMs: Date.now(),
              finishedEpochMs: null,
              allowSpectators: true,
              spectatorCount: 1,
            },
          ],
        }}
        loading={false}
        waking={false}
        error={null}
        savedSessions={{
          BOTSP1: {
            roomId: "BOTSP1",
            seatToken: "spec-tok",
            seatIndex: -1,
            mode: "ONE_PLAYER_BOT",
            playerName: "Watcher",
            savedAt: Date.now(),
          },
        }}
        busyRoomId={null}
        defaultPlayerName="Watcher"
        onRefresh={vi.fn()}
        onJoinRoom={vi.fn()}
        onCloseRoom={vi.fn()}
      />
    );

    expect(screen.getByRole("link", { name: /resume botsp1/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /close botsp1/i })).not.toBeInTheDocument();
  });

  it("hides Spectate button for ONE_PLAYER_BOT rooms when allowSpectators is false", () => {
    render(
      <RoomBrowser
        browser={{
          activeCount: 1,
          maxRooms: 3,
          rooms: [
            {
              roomId: "FOGBOT",
              mode: "ONE_PLAYER_BOT",
              phase: "INIT_PLANNING",
              hostName: "Alice",
              guestName: "HexBot (Normal)",
              botDifficulty: "NORMAL",
              joinedPlayers: 2,
              maxPlayers: 2,
              rows: 10,
              cols: 10,
              realTurn: 0,
              lastActivityEpochMs: Date.now(),
              finishedEpochMs: null,
              allowSpectators: false,
              spectatorCount: 0,
            },
          ],
        }}
        loading={false}
        waking={false}
        error={null}
        savedSessions={{}}
        busyRoomId={null}
        defaultPlayerName="Watcher"
        onRefresh={vi.fn()}
        onJoinRoom={vi.fn()}
        onCloseRoom={vi.fn()}
        onSpectateRoom={vi.fn()}
      />
    );

    expect(
      screen.queryByRole("button", { name: /spectate fogbot/i })
    ).not.toBeInTheDocument();
  });
});
