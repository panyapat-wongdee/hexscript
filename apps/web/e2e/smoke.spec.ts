import { expect, test } from "@playwright/test";
import {
  attachStrictRuntimeGuards,
  cleanupCreatedRoom,
  enterLobby,
  extractRoomIdFromUrl,
} from "./helpers";

test.describe("HexScript Browser E2E Smoke Suite", () => {
  test("lobby creates 1P Bot room, boots Monaco without CSP errors, and executes live STOMP turn", async ({
    page,
  }) => {
    const guard = attachStrictRuntimeGuards(page);
    let roomId: string | null = null;

    try {
      await enterLobby(page, "E2ECommander");
      await page.getByRole("button", { name: /launch match/i }).click();

      await page.waitForURL(/\/play\/[A-Z0-9]+/i, { timeout: 20_000 });
      roomId = extractRoomIdFromUrl(page.url());
      await expect(page.getByTestId("hex-board-scroll-container")).toBeVisible({ timeout: 20_000 });
      await expect(page.locator(".monaco-editor").first()).toBeVisible({ timeout: 20_000 });

      // Submit initial plan and run a live STOMP turn
      const submitPlanBtn = page.getByRole("button", { name: /submit initial plan/i });
      await expect(submitPlanBtn).toBeEnabled({ timeout: 15_000 });
      await submitPlanBtn.click();

      const executeTurnBtn = page.getByRole("button", { name: /run turn/i });
      await expect(executeTurnBtn).toBeEnabled({ timeout: 15_000 });
      await executeTurnBtn.click();

      // Verify live STOMP deltas/snapshot advance the match into Turn 2 or Game Over
      await expect(
        page
          .getByTestId("header-turn-counters")
          .filter({ hasText: /Turn [2-9]|Turn \d{2}/ })
          .or(page.getByTestId("game-over-overlay"))
          .first()
      ).toBeVisible({ timeout: 20_000 });

      await guard.assertClean();
    } finally {
      await cleanupCreatedRoom(page, roomId);
    }
  });

  test("puzzles, replay, and how-to-play routes render cleanly with zero console or CSP errors", async ({
    page,
  }) => {
    const guard = attachStrictRuntimeGuards(page);

    await page.goto("/puzzles", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: /puzzle missions/i })).toBeVisible();
    await page.getByTestId("puzzle-mission-card-mission-1-first-expansion").click();
    await expect(page.getByTestId("hex-board-scroll-container")).toBeVisible();
    await page.getByRole("button", { name: /simulate/i }).click();

    await page.goto("/replay", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: /match replay theater/i })).toBeVisible();

    await page.goto("/how-to-play", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    await guard.assertClean();
  });
});
