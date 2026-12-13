import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CreateRoomForm } from "@/components/lobby/CreateRoomForm";

const pushMock = vi.fn();
const createRoomMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
}));

vi.mock("@/lib/api", () => ({
  createRoom: (...args: unknown[]) => createRoomMock(...args),
  HexScriptApiError: class HexScriptApiError extends Error {
    code?: string;
    constructor(message: string, code?: string) {
      super(message);
      this.code = code;
    }
  },
}));

vi.mock("@/lib/storage", () => ({
  saveSeatSession: vi.fn(),
}));

describe("CreateRoomForm terrain and fog toggles", () => {
  beforeEach(() => {
    pushMock.mockReset();
    createRoomMock.mockReset();
    createRoomMock.mockResolvedValue({
      roomId: "ABC123",
      seatToken: "tok-0",
      seatIndex: 0,
      mode: "ONE_PLAYER_BOT",
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("exposes 1P Fog of War and Map Terrain switches and submits them in config", async () => {
    render(<CreateRoomForm playerName="Commander" />);

    fireEvent.click(screen.getByRole("button", { name: /customize match/i }));

    const fogSwitch = screen.getByRole("switch", {
      name: /fog of war \(practice\)/i,
    });
    const terrainSwitch = screen.getByRole("switch", {
      name: /map terrain \(gold veins, obstacles/i,
    });

    expect(fogSwitch).toHaveAttribute("aria-checked", "false");
    expect(terrainSwitch).toHaveAttribute("aria-checked", "true");

    fireEvent.click(fogSwitch);
    fireEvent.click(terrainSwitch);

    expect(fogSwitch).toHaveAttribute("aria-checked", "true");
    expect(terrainSwitch).toHaveAttribute("aria-checked", "false");

    fireEvent.click(terrainSwitch);
    expect(terrainSwitch).toHaveAttribute("aria-checked", "true");

    // Switching to 2P Online hides 1P Fog practice toggle, then back to 1P restores it
    fireEvent.click(screen.getByRole("button", { name: /2p online/i }));
    expect(
      screen.queryByRole("switch", { name: /fog of war \(practice\)/i })
    ).toBeNull();
    expect(
      screen.getByRole("switch", {
        name: /map terrain \(gold veins, obstacles/i,
      })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /1p vs bot/i }));
    fireEvent.click(screen.getByRole("button", { name: /launch match/i }));

    await waitFor(() => {
      expect(createRoomMock).toHaveBeenCalledTimes(1);
    });
    expect(createRoomMock).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: "ONE_PLAYER_BOT",
        config: expect.objectContaining({
          enableTerrain: true,
          fogOfWar: true,
        }),
      })
    );
  });

  it("caps maxStatementsPerTurn at 50000 and marks Custom archetype when terrain or fog toggles change", () => {
    render(<CreateRoomForm playerName="Commander" />);
    expect(screen.queryByText("Custom")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /customize match/i }));
    fireEvent.click(
      screen.getByRole("switch", {
        name: /map terrain \(gold veins, obstacles/i,
      })
    );
    expect(screen.getByText("Custom")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /match rules/i }));
    const maxStmtInput = screen.getByLabelText(/max statements \/ turn/i);
    expect(maxStmtInput).toHaveAttribute("max", "50000");
  });

  it("applies Gold Rush Frontier preset with terrain enabled and territoryWinPercent 50", async () => {
    createRoomMock.mockResolvedValue({
      roomId: "FRONT1",
      seatIndex: 0,
      seatToken: "tok",
      mode: "ONE_PLAYER_BOT",
    });
    render(<CreateRoomForm playerName="Commander" />);
    fireEvent.click(screen.getByRole("button", { name: /gold rush frontier/i }));
    fireEvent.click(screen.getByRole("button", { name: /launch match/i }));

    await waitFor(() => {
      expect(createRoomMock).toHaveBeenCalledTimes(1);
    });
    expect(createRoomMock).toHaveBeenCalledWith(
      expect.objectContaining({
        config: expect.objectContaining({
          rows: 14,
          cols: 12,
          enableTerrain: true,
          territoryWinPercent: 50,
          maxActionsPerTurn: 10,
          secondPlayerBudgetBonusPct: 10,
        }),
      })
    );
  });

  it("enables fogOfWar for TWO_PLAYER_ONLINE and resets territoryWinPercent when switching to Quick Duel", async () => {
    createRoomMock.mockResolvedValue({
      roomId: "2PFOG1",
      seatIndex: 0,
      seatToken: "tok",
      mode: "TWO_PLAYER_ONLINE",
    });
    render(<CreateRoomForm playerName="Commander" />);
    fireEvent.click(screen.getByRole("button", { name: /gold rush frontier/i }));
    fireEvent.click(screen.getByRole("button", { name: /quick duel/i }));
    fireEvent.click(screen.getByRole("button", { name: /2p online/i }));
    fireEvent.click(screen.getByRole("button", { name: /launch match/i }));

    await waitFor(() => {
      expect(createRoomMock).toHaveBeenCalledTimes(1);
    });
    expect(createRoomMock).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: "TWO_PLAYER_ONLINE",
        config: expect.objectContaining({
          enableTerrain: true,
          fogOfWar: true,
          territoryWinPercent: 0,
          maxActionsPerTurn: 8,
        }),
      })
    );
  });

  it("exposes territoryWinPercent, maxActionsPerTurn, and secondPlayerBudgetBonusPct in Advanced Settings and validates bounds", async () => {
    render(<CreateRoomForm playerName="Commander" />);
    fireEvent.click(screen.getByRole("button", { name: /match rules/i }));
    const territoryInput = screen.getByLabelText(/territory win %/i) as HTMLInputElement;
    const maxActionsInput = screen.getByLabelText(/max actions \/ turn/i) as HTMLInputElement;
    const p2BonusInput = screen.getByLabelText(/2nd-player budget bonus/i) as HTMLInputElement;

    expect(territoryInput.value).toBe("55");
    expect(maxActionsInput.value).toBe("10");
    expect(p2BonusInput.value).toBe("10");

    fireEvent.change(territoryInput, { target: { value: "39" } });
    fireEvent.click(screen.getByRole("button", { name: /launch match/i }));
    expect(await screen.findByText(/territory win threshold must be 0/i)).toBeInTheDocument();

    // Clearing field must stay "" instead of snapping to "0"
    fireEvent.change(territoryInput, { target: { value: "" } });
    expect(territoryInput.value).toBe("");
    fireEvent.change(territoryInput, { target: { value: "40" } });
    expect(territoryInput.value).toBe("40");

    fireEvent.change(maxActionsInput, { target: { value: "101" } });
    fireEvent.click(screen.getByRole("button", { name: /launch match/i }));
    expect(await screen.findByText(/max actions per turn must be between/i)).toBeInTheDocument();
    fireEvent.change(maxActionsInput, { target: { value: "12" } });

    fireEvent.change(p2BonusInput, { target: { value: "51" } });
    fireEvent.click(screen.getByRole("button", { name: /launch match/i }));
    expect(await screen.findByText(/second-player budget bonus must be between/i)).toBeInTheDocument();
  });

  it("associates role=group containers via aria-labelledby and gives Bot Personality focus-visible ring", () => {
    render(<CreateRoomForm playerName="Commander" />);
    fireEvent.click(screen.getByRole("button", { name: /customize match/i }));
    const difficultyGroup = screen.getByRole("group", { name: /bot difficulty/i });
    const personalityGroup = screen.getByRole("group", { name: /bot personality/i });
    expect(difficultyGroup).toHaveAttribute("aria-labelledby", "bot-difficulty-label");
    expect(personalityGroup).toHaveAttribute("aria-labelledby", "bot-personality-label");

    const rusherBtn = screen.getByRole("button", { name: /rusher/i });
    expect(rusherBtn.className).toContain("focus-visible:ring-2");
  });
});
