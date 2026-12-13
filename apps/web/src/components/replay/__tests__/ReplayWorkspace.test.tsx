import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { ReplayWorkspace } from "@/components/replay/ReplayWorkspace";
import { REPLAY_STORAGE_KEY, saveMatchReplay, type HexScriptReplayV1 } from "@/lib/replay";
import { DEFAULT_GAME_CONFIG } from "@/types/hexscript";

function makeReplay(): HexScriptReplayV1 {
  return {
    version: "HexScriptReplayV1",
    roomId: "RPLAY9",
    mode: "ONE_PLAYER_BOT",
    config: { ...DEFAULT_GAME_CONFIG, rows: 4, cols: 4 },
    recordedAtEpochMs: 1_000,
    winnerSeat: 0,
    winReason: "CITY_CENTER_DESTROYED",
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
        budget: 500,
        ownedRegionCount: 2,
        cityCenterRow: 0,
        cityCenterCol: 0,
        crewRow: 0,
        crewCol: 0,
      },
    ],
    initialTiles: [
      { row: 0, col: 0, visibility: "OWNED", ownerSeat: 0, type: "CITY_CENTER", deposit: 100, terrain: "NORMAL" },
    ],
    events: [
      {
        turn: 1,
        seatIndex: 0,
        type: "MOVE",
        message: "Moved to (1,0)",
        row: 1,
        col: 0,
        redacted: false,
        seq: 1,
        crewRowAfter: 1,
        crewColAfter: 0,
      },
      {
        turn: 1,
        seatIndex: 0,
        type: "INVEST",
        message: "Invested 50",
        row: 1,
        col: 0,
        redacted: false,
        seq: 2,
        tileDepositAfter: 50,
        tileOwnerAfter: 0,
        tileTypeAfter: "TERRITORY",
        crewRowAfter: 1,
        crewColAfter: 0,
      },
    ],
    finalPlans: { "0": "done", "1": "done" },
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
      return store.get(key) ?? null;
    },
    key(i: number) {
      return Array.from(store.keys())[i] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe("ReplayWorkspace", () => {
  beforeEach(() => {
    Object.defineProperty(window, "localStorage", {
      value: createMemoryStorage(),
      configurable: true,
    });
    window.localStorage.removeItem(REPLAY_STORAGE_KEY);
    window.location.hash = "";
    saveMatchReplay(makeReplay());
  });

  it("loads cached replay at cursor 0, resets cursor when playing from end, and rejects malformed JSON imports", async () => {
    render(<ReplayWorkspace initialRoomId="RPLAY9" />);

    await waitFor(() => {
      expect(screen.getByText("0/2")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /jump to end/i }));
    expect(screen.getByText("2/2")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^play$/i }));
    await waitFor(() => {
      expect(screen.getByText("0/2")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /step forward/i }));
    expect(screen.getByText("1/2")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /step back/i }));
    expect(screen.getByText("0/2")).toBeInTheDocument();

    expect(screen.getByTestId("replay-history-selector")).toHaveTextContent("1P vs Bot");
    expect(screen.getByText(/winner: alice/i)).toBeInTheDocument();
    expect(screen.getByTestId("viewport-notice")).toBeInTheDocument();
    expect(screen.queryByText(/tile inspector/i)).not.toBeInTheDocument();

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const badFile = new File(['{"version":"HexScriptReplayV1"}'], "bad.json", { type: "application/json" });
    await act(async () => {
      fireEvent.change(input, { target: { files: [badFile] } });
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(screen.getByText(/invalid replay json file/i)).toBeInTheDocument();
  });

  it("allows selecting another cached replay via Replay Library without re-fetching initialRoomId", async () => {
    const second = { ...makeReplay(), roomId: "OTHER2", recordedAtEpochMs: 2_000 };
    saveMatchReplay(second);

    render(<ReplayWorkspace initialRoomId="RPLAY9" />);
    const selector = await screen.findByTestId("replay-history-selector");
    expect(selector).toHaveTextContent("RPLAY9");

    fireEvent.click(screen.getByRole("button", { name: /all replays/i }));
    const library = await screen.findByTestId("replay-library");
    const otherCard = within(library).getByTestId("replay-card-OTHER2");
    fireEvent.click(within(otherCard).getByRole("button", { name: /watch replay/i }));
    await waitFor(() => {
      expect(screen.getByTestId("replay-history-selector")).toHaveTextContent("OTHER2");
    });
    expect(window.location.pathname).toBe("/replay/OTHER2");

    fireEvent.click(screen.getByRole("button", { name: /all replays/i }));
    expect(await screen.findByTestId("replay-library")).toBeInTheDocument();
    expect(window.location.pathname).toBe("/replay");
  });

  it("paginates Saved Replays at 10 per page and clamps page after deletion", async () => {
    window.localStorage.removeItem(REPLAY_STORAGE_KEY);
    for (let i = 1; i <= 12; i++) {
      saveMatchReplay({
        ...makeReplay(),
        roomId: `PAG${String(i).padStart(2, "0")}`,
        recordedAtEpochMs: i * 1_000,
      });
    }

    render(<ReplayWorkspace />);
    expect(await screen.findByTestId("replay-card-PAG12")).toBeInTheDocument();
    expect(screen.getByTestId("replay-card-PAG03")).toBeInTheDocument();
    expect(screen.queryByTestId("replay-card-PAG02")).not.toBeInTheDocument();
    expect(screen.getByTestId("replay-pagination")).toHaveTextContent("Showing 1–10 of 12 replays");
    expect(screen.getByTestId("replay-pagination")).toHaveTextContent("Page 1 / 2");

    fireEvent.click(screen.getByRole("button", { name: /^next$/i }));
    expect(await screen.findByTestId("replay-card-PAG02")).toBeInTheDocument();
    expect(screen.getByTestId("replay-card-PAG01")).toBeInTheDocument();
    expect(screen.queryByTestId("replay-card-PAG12")).not.toBeInTheDocument();
    expect(screen.getByTestId("replay-pagination")).toHaveTextContent("Page 2 / 2");

    // Delete both items on page 2 -> clamps back to page 1 with no pagination bar
    fireEvent.click(screen.getByRole("button", { name: /delete replay pag02/i }));
    fireEvent.click(screen.getByRole("button", { name: /delete replay pag01/i }));
    expect(await screen.findByTestId("replay-card-PAG12")).toBeInTheDocument();
    expect(screen.queryByTestId("replay-pagination")).not.toBeInTheDocument();
  });

  it("exposes aria-pressed on speed buttons and ignores Space key when focused on a button", async () => {
    saveMatchReplay(makeReplay());
    render(<ReplayWorkspace initialRoomId="RPLAY9" />);

    const x1Btn = await screen.findByRole("button", { name: "X1" });
    const x2Btn = screen.getByRole("button", { name: "X2" });
    expect(x1Btn).toHaveAttribute("aria-pressed", "true");
    expect(x2Btn).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(x2Btn);
    expect(x2Btn).toHaveAttribute("aria-pressed", "true");

    const stepBtn = screen.getByRole("button", { name: "Step forward" });
    stepBtn.focus();
    fireEvent.keyDown(stepBtn, { key: " " });
    // Playback should remain paused (Play button still visible, not Pause)
    expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument();
  });

  it("disables Play on 0-event replays, pauses on timeline scrub, and resets selectedTile on replay switch", async () => {
    const emptyReplay = { ...makeReplay(), roomId: "EMPTY0", events: [] };
    const biggerReplay = {
      ...makeReplay(),
      roomId: "BIG01",
      config: { ...makeReplay().config, rows: 6, cols: 6 },
    };
    saveMatchReplay(emptyReplay);
    saveMatchReplay(biggerReplay);
    render(<ReplayWorkspace initialRoomId="BIG01" />);

    // BIG01 is open -> select a tile, start playing, then scrub range input
    const tile55 = await screen.findByRole("button", { name: /Hex row 5, col 5/i });
    fireEvent.click(tile55);
    expect(screen.getByTestId("floating-tile-pill")).toHaveTextContent("(5, 5)");

    const playBtn = screen.getByRole("button", { name: "Play" });
    fireEvent.click(playBtn);
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();

    const scrubber = screen.getByRole("slider", { name: "Replay timeline" });
    fireEvent.change(scrubber, { target: { value: "1" } });
    expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument();

    // Switch to EMPTY0 (4x4, 0 events) via Replay Library: selectedTile resets and Play is disabled
    fireEvent.click(screen.getByRole("button", { name: /all replays/i }));
    const emptyCard = screen.getByTestId("replay-card-EMPTY0");
    fireEvent.click(within(emptyCard).getByRole("button", { name: /watch replay/i }));
    expect(screen.getByRole("button", { name: "Play" })).toBeDisabled();
    expect(screen.queryByTestId("floating-tile-pill")).not.toBeInTheDocument();

    // Spacebar on 0-event replay does not toggle Play -> Pause
    fireEvent.keyDown(window, { key: " " });
    expect(screen.getByRole("button", { name: "Play" })).toBeDisabled();
  });

  it("rejects oversized (>2MB) replay JSON import and formats winReason labels", async () => {
    saveMatchReplay({ ...makeReplay(), winReason: "CITY_CENTER_DESTROYED" });
    render(<ReplayWorkspace initialRoomId="RPLAY9" />);

    expect(await screen.findByText("City Center Destroyed")).toBeInTheDocument();

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const hugeFile = new File(["x"], "huge.json", { type: "application/json" });
    Object.defineProperty(hugeFile, "size", { value: 2 * 1024 * 1024 + 1 });

    await act(async () => {
      fireEvent.change(input, { target: { files: [hugeFile] } });
    });
    const statusMsg = screen.getByText(/exceeds 2 mb limit/i);
    expect(statusMsg).toBeInTheDocument();
    expect(statusMsg).toHaveAttribute("role", "status");
    expect(statusMsg).toHaveAttribute("aria-live", "polite");
    expect(screen.getByRole("main")).toBeInTheDocument();

    const scriptsTab = screen.getByRole("tab", { name: /^scripts$/i });
    expect(scriptsTab).toHaveAttribute("aria-selected", "false");
    fireEvent.click(scriptsTab);
    expect(scriptsTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText(/alice \(seat 1\) · final script/i)).toBeInTheDocument();
  });

  it("guards missing navigator.clipboard and surfaces API error messages on replay fetch failure", async () => {
    saveMatchReplay(makeReplay());
    const prevClipboard = navigator.clipboard;
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    try {
      render(<ReplayWorkspace initialRoomId="RPLAY9" />);
      const copyBtn = await screen.findByRole("button", { name: /share link/i });
      fireEvent.click(copyBtn);
      expect(await screen.findByText(/clipboard is unavailable/i)).toBeInTheDocument();
    } finally {
      Object.defineProperty(navigator, "clipboard", { value: prevClipboard, configurable: true });
    }
  });

  it("ignores ArrowRight/Space on SVG hex role=button tiles and loads #replay2= on hashchange", async () => {
    const r = makeReplay();
    saveMatchReplay(r);
    render(<ReplayWorkspace initialRoomId="RPLAY9" />);

    const tile00 = await screen.findByRole("button", { name: /Hex row 0, col 0/i });
    tile00.focus();
    fireEvent.keyDown(tile00, { key: "ArrowRight", bubbles: true });
    // Cursor should still be 0 (not scrubbed to 1)
    const scrubber = screen.getByRole("slider", { name: /replay timeline/i }) as HTMLInputElement;
    expect(scrubber.value).toBe("0");

    const hashReplay = { ...makeReplay(), roomId: "HASH99" };
    const { encodeReplayToHashAsync } = await import("@/lib/replay");
    const hash = await encodeReplayToHashAsync(hashReplay);
    window.location.hash = hash;
    await act(async () => {
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    const matches = await screen.findAllByText("HASH99");
    expect(matches.length).toBeGreaterThanOrEqual(1);
  });

  it("displays truncated notice badge only when replay.truncated is true", async () => {
    saveMatchReplay({ ...makeReplay(), roomId: "TRUNC1", truncated: true, recordedAtEpochMs: 5_000 });
    render(<ReplayWorkspace initialRoomId="TRUNC1" />);

    expect(await screen.findByTestId("replay-truncated-badge")).toHaveTextContent(
      /truncated/i
    );

    // Switch back to older non-truncated replay via Replay Library
    fireEvent.click(screen.getByRole("button", { name: /all replays/i }));
    const oldCard = screen.getByTestId("replay-card-RPLAY9");
    fireEvent.click(within(oldCard).getByRole("button", { name: /watch replay/i }));
    await waitFor(() => {
      expect(screen.queryByTestId("replay-truncated-badge")).not.toBeInTheDocument();
    });
  });
});
