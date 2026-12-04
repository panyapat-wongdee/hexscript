import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { JoinRoomForm } from "@/components/lobby/JoinRoomForm";

const pushMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
}));

const joinRoomMock = vi.fn();
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    joinRoom: (...args: Parameters<typeof actual.joinRoom>) => joinRoomMock(...args),
  };
});

describe("JoinRoomForm", () => {
  it("validates empty room ID and navigates to /play/{roomId} on successful join", async () => {
    joinRoomMock.mockResolvedValue({
      roomId: "ABC123",
      seatToken: "tok-1",
      seatIndex: 1,
      mode: "TWO_PLAYER_ONLINE",
      phase: "INIT_PLANNING",
    });

    render(<JoinRoomForm playerName="GuestBob" />);
    const submitBtn = screen.getByRole("button", { name: /join match/i });
    fireEvent.click(submitBtn);
    expect(screen.getByText(/please enter a valid room id/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/room id/i), {
      target: { value: "abc123" },
    });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(joinRoomMock).toHaveBeenCalledWith("ABC123", { playerName: "GuestBob" });
      expect(pushMock).toHaveBeenCalledWith("/play/ABC123");
    });
  });

  it("displays API error inline when join fails (404 / 409)", async () => {
    const { HexScriptApiError } = await import("@/lib/api");
    joinRoomMock.mockRejectedValueOnce(new HexScriptApiError("Room not found: NOPE99", 404, "ROOM_NOT_FOUND"));

    render(<JoinRoomForm playerName="GuestBob" />);
    fireEvent.change(screen.getByLabelText(/room id/i), {
      target: { value: "NOPE99" },
    });
    fireEvent.click(screen.getByRole("button", { name: /join match/i }));

    expect(await screen.findByText(/room not found: nope99/i)).toBeInTheDocument();
  });
});
