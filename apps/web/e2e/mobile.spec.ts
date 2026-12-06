import { expect, test } from "@playwright/test";
import {
  attachStrictRuntimeGuards,
  cleanupCreatedRoom,
  enterLobby,
  extractRoomIdFromUrl,
} from "./helpers";

test.describe("HexScript Mobile Viewport E2E", () => {
  test("renders mobile Board/Code/Intel tabs and sticky action bar cleanly", async ({ page }) => {
    const guard = attachStrictRuntimeGuards(page);
    let roomId: string | null = null;

    try {
      await enterLobby(page, "MobileCmd");
      await page.getByRole("button", { name: /launch match/i }).click();

      await page.waitForURL(/\/play\/[A-Z0-9]+/i, { timeout: 20_000 });
      roomId = extractRoomIdFromUrl(page.url());

      const boardTab = page.getByRole("tab", { name: "Board" });
      const codeTab = page.getByRole("tab", { name: "Code" });
      const intelTab = page.getByRole("tab", { name: "Intel" });
      await expect(boardTab).toBeVisible({ timeout: 20_000 });
      await expect(codeTab).toBeVisible();
      await expect(intelTab).toBeVisible();

      await expect(page.getByTestId("mobile-sticky-action-bar")).toBeVisible();
      await codeTab.click();
      await expect(codeTab).toHaveAttribute("aria-selected", "true");
      await intelTab.click();
      await expect(intelTab).toHaveAttribute("aria-selected", "true");
      await boardTab.click();
      await expect(boardTab).toHaveAttribute("aria-selected", "true");

      await guard.assertClean();
    } finally {
      await cleanupCreatedRoom(page, roomId);
    }
  });
});
