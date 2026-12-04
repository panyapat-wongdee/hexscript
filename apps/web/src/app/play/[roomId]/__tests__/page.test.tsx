import { beforeEach, describe, expect, it, vi } from "vitest";

const notFoundMock = vi.fn(() => {
  throw new Error("NEXT_NOT_FOUND");
});

vi.mock("next/navigation", () => ({
  notFound: () => notFoundMock(),
}));

vi.mock("@/components/game/PlayWorkspace", () => ({
  PlayWorkspace: ({ roomId }: { roomId: string }) => <div data-testid="play-ws">{roomId}</div>,
}));

import PlayRoomPage, { generateMetadata } from "@/app/play/[roomId]/page";

describe("/play/[roomId] page", () => {
  beforeEach(() => {
    notFoundMock.mockClear();
  });

  it("calls notFound() on malformed URI roomId and handles metadata safely", async () => {
    const meta = await generateMetadata({ params: Promise.resolve({ roomId: "%E0%A4%A" }) });
    expect(meta.title).toBe("Match");
    expect(meta.robots).toEqual({ index: false, follow: false });

    const validMeta = await generateMetadata({ params: Promise.resolve({ roomId: "ab12cd" }) });
    expect(validMeta.title).toBe("Match AB12CD");

    await expect(
      PlayRoomPage({ params: Promise.resolve({ roomId: "%E0%A4%A" }) })
    ).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFoundMock).toHaveBeenCalledTimes(1);
  });
});
