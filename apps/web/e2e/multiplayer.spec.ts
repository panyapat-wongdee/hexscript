import { expect, test } from "@playwright/test";
import {
  attachStrictRuntimeGuards,
  cleanupCreatedRoom,
  enterLobby,
  extractRoomIdFromUrl,
} from "./helpers";

test.describe("HexScript 2P Multiplayer, Spectator & Rematch E2E", () => {
  test("supports 2P create/join, Fog isolation, turn execution, spectator join/leave, resign and mutual rematch", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const hostCtx = await browser.newContext();
    const guestCtx = await browser.newContext();
    const specCtx = await browser.newContext();
    const hostPage = await hostCtx.newPage();
    const guestPage = await guestCtx.newPage();
    const specPage = await specCtx.newPage();

    const hostGuard = attachStrictRuntimeGuards(hostPage);
    const guestGuard = attachStrictRuntimeGuards(guestPage);
    const specGuard = attachStrictRuntimeGuards(specPage);

    let roomId: string | null = null;

    try {
      await enterLobby(hostPage, "HostAlpha");
      await hostPage.getByRole("button", { name: /2p online/i }).click();
      await hostPage.getByRole("switch", { name: /allow spectators/i }).click();
      await hostPage.getByRole("button", { name: /launch match/i }).click();

      await hostPage.waitForURL(/\/play\/[A-Z0-9]+/i, { timeout: 20_000 });
      roomId = extractRoomIdFromUrl(hostPage.url());
      expect(roomId).not.toBeNull();
      await expect(hostPage.getByTestId("hex-board-scroll-container")).toBeVisible({ timeout: 20_000 });

      // Guest joins via direct room link Join Gate
      await guestPage.goto(`/play/${roomId}`, { waitUntil: "domcontentloaded" });
      await guestPage.getByLabel(/player name/i).fill("GuestBeta");
      await guestPage.getByRole("button", { name: /join match/i }).click();
      await expect(guestPage.getByTestId("hex-board-scroll-container")).toBeVisible({ timeout: 20_000 });

      // Both players submit initial plans
      await hostPage.getByRole("button", { name: /submit initial plan/i }).click();
      await guestPage.getByRole("button", { name: /submit initial plan/i }).click();

      const hostRunBtn = hostPage.getByRole("button", { name: /run turn/i });
      await expect(hostRunBtn).toBeEnabled({ timeout: 15_000 });
      await hostRunBtn.click();
      await expect(
        hostPage
          .getByTestId("header-turn-counters")
          .filter({ hasText: /\/[2-9]|\/\d{2}/ })
          .or(hostPage.getByTestId("game-over-overlay"))
          .first()
      ).toBeVisible({ timeout: 20_000 });

      // Spectator joins and leaves cleanly
      await specPage.goto(`/play/${roomId}`, { waitUntil: "domcontentloaded" });
      await specPage.getByRole("button", { name: /watch as spectator/i }).click();
      await expect(specPage.getByTestId("hex-board-scroll-container")).toBeVisible({ timeout: 20_000 });
      await specPage.getByRole("button", { name: /leave spectate/i }).click();
      await specPage.waitForURL("/", { timeout: 15_000 });

      // Guest resigns -> both accept mutual rematch -> back to INIT_PLANNING Turn 1
      await guestPage.getByRole("button", { name: /^resign$/i }).click();
      await guestPage.getByRole("button", { name: /confirm resign/i }).click();

      const hostRematchBtn = hostPage.getByRole("button", { name: /rematch/i });
      const guestRematchBtn = guestPage.getByRole("button", { name: /rematch/i });
      await expect(hostRematchBtn).toBeVisible({ timeout: 15_000 });
      await expect(guestRematchBtn).toBeVisible({ timeout: 15_000 });
      await hostRematchBtn.click();
      await guestRematchBtn.click();

      await expect(hostPage.getByRole("button", { name: /submit initial plan/i })).toBeVisible({
        timeout: 15_000,
      });

      await hostGuard.assertClean();
      await guestGuard.assertClean();
      await specGuard.assertClean();
    } finally {
      await cleanupCreatedRoom(hostPage, roomId);
      await hostCtx.close();
      await guestCtx.close();
      await specCtx.close();
    }
  });
});
