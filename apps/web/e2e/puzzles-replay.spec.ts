import { expect, test } from "@playwright/test";
import { attachStrictRuntimeGuards } from "./helpers";

test.describe("HexScript Puzzles, Replay & Error Recovery E2E", () => {
  test("solves puzzle mission with reload persistence, scrubs replay, and recovers from 404 room", async ({
    page,
  }) => {
    const guard = attachStrictRuntimeGuards(page);

    // 1. Solve Mission 1 on /puzzles and verify persistence across reload
    await page.goto("/puzzles", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: /puzzle missions/i })).toBeVisible();
    await page.getByTestId("puzzle-mission-card-mission-1-first-expansion").click();
    const monacoLines = page.locator(".monaco-editor .view-lines").first();
    await expect(monacoLines).toBeVisible({ timeout: 20_000 });
    await monacoLines.click();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.insertText("move down\ninvest 80\nmove downright\ninvest 40\ndone");
    await page.getByRole("button", { name: /run instant/i }).click();
    await expect(page.getByTestId("puzzle-outcome-banner")).toContainText(/solved|victory/i, {
      timeout: 15_000,
    });
    await page.getByRole("link", { name: /all missions/i }).click();
    await page.waitForURL("/puzzles", { timeout: 10_000 });
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByTitle("Missions solved")).toHaveText("1/10", { timeout: 10_000 });

    // 2. Load /replay, import a minimal valid replay via localStorage, and scrub timeline
    await page.goto("/replay", { waitUntil: "domcontentloaded" });
    await page.evaluate(() => {
      const sample = {
        version: "HexScriptReplayV1",
        roomId: "E2EREP1",
        mode: "ONE_PLAYER_BOT",
        config: {
          rows: 4,
          cols: 4,
          initPlanSeconds: 300,
          planRevSeconds: 1800,
          initBudget: 1000,
          initCenterDeposit: 100,
          revCost: 50,
          maxDeposit: 10000,
          interestPct: 5,
          unlimitedTimers: true,
          maxStatementsPerTurn: 10000,
        },
        recordedAtEpochMs: 1700000000000,
        winnerSeat: 0,
        winReason: "CITY_CENTER_DESTROYED",
        players: [
          {
            seatIndex: 0,
            displayName: "Hero",
            bot: false,
            botDifficulty: null,
            joined: true,
            submittedInitialPlan: true,
            autoPlay: false,
            defeated: false,
            budget: 900,
            ownedRegionCount: 1,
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
          { turn: 1, seatIndex: 0, type: "MOVE", message: "Moved down", row: 1, col: 0, redacted: false, seq: 1 },
        ],
        finalPlans: { "0": "move down\ndone" },
      };
      window.localStorage.setItem("hexscript.replays.v1", JSON.stringify([sample]));
    });
    await page.reload({ waitUntil: "domcontentloaded" });
    const replayCard = page.getByTestId("replay-card-E2EREP1");
    await expect(replayCard).toBeVisible({ timeout: 10_000 });
    await replayCard.getByRole("button", { name: /watch replay/i }).click();
    await expect(page.getByText("E2EREP1").first()).toBeVisible({ timeout: 10_000 });
    const scrubber = page.getByRole("slider", { name: /replay timeline/i });
    await scrubber.fill("1");
    await expect(scrubber).toHaveValue("1");

    // 3. Invalid room code shows graceful recovery back to Lobby
    await page.goto("/play/NOPE99", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/room not found|back to lobby/i).first()).toBeVisible({
      timeout: 15_000,
    });

    await guard.assertClean();
  });
});
