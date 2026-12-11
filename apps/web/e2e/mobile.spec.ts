import { expect, test } from "@playwright/test";
import {
  attachStrictRuntimeGuards,
  cleanupCreatedRoom,
  enterLobby,
  extractRoomIdFromUrl,
} from "./helpers";

test.describe("HexScript Mobile Viewport E2E", () => {
  test("renders ViewportNotice on mobile (<768px) with Back to Lobby link and zero runtime errors", async ({ page }) => {
    const guard = attachStrictRuntimeGuards(page);
    let roomId: string | null = null;

    try {
      await enterLobby(page, "MobileCmd");
      await page.getByRole("button", { name: /launch match/i }).click();

      await page.waitForURL(/\/play\/[A-Z0-9]+/i, { timeout: 20_000 });
      roomId = extractRoomIdFromUrl(page.url());

      const notice = page.getByTestId("viewport-notice");
      await expect(notice).toBeVisible({ timeout: 20_000 });
      await expect(notice).toContainText(/Arena requires a larger display/i);
      await expect(notice.getByRole("link", { name: /back to lobby/i })).toBeVisible();

      await guard.assertClean();
    } finally {
      await cleanupCreatedRoom(page, roomId);
    }
  });
});
