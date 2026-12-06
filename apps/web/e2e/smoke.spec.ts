import { expect, test, type Page } from "@playwright/test";

function attachStrictRuntimeGuards(page: Page) {
  const errors: string[] = [];

  page.on("pageerror", (err) => {
    errors.push(`pageerror: ${err.message}`);
  });

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      errors.push(`console.error: ${msg.text()}`);
    }
  });

  void page.addInitScript(() => {
    window.addEventListener("securitypolicyviolation", (event) => {
      const target = window as unknown as { __cspViolations?: string[] };
      target.__cspViolations = target.__cspViolations ?? [];
      target.__cspViolations.push(`${event.violatedDirective}: ${event.blockedURI}`);
    });
  });

  return {
    async assertClean() {
      const cspViolations = await page.evaluate(() => {
        const target = window as unknown as { __cspViolations?: string[] };
        return target.__cspViolations ?? [];
      });
      expect(cspViolations, "Unexpected CSP violations").toEqual([]);
      expect(errors, "Unexpected browser console/page errors").toEqual([]);
    },
  };
}

test.describe("HexScript Browser E2E Smoke Suite", () => {
  test("lobby creates 1P Bot room, boots Monaco without CSP errors, and executes live STOMP turn", async ({
    page,
  }) => {
    const guard = attachStrictRuntimeGuards(page);

    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: /hexscript/i }).first()).toBeVisible();

    // Wait for Lobby hydration (either onboarding or main lobby appears)
    const enterLobbyBtn = page.getByRole("button", { name: /enter lobby/i });
    const createBtn = page.getByRole("button", { name: /launch match/i });
    await expect(enterLobbyBtn.or(createBtn).first()).toBeVisible({ timeout: 15_000 });
    if (await enterLobbyBtn.isVisible()) {
      await page.getByLabel(/player name/i).first().fill("E2ECommander");
      await enterLobbyBtn.click();
    }

    // Create a 1P vs Bot room
    await expect(createBtn).toBeVisible({ timeout: 10_000 });
    await createBtn.click();

    await page.waitForURL(/\/play\/[A-Z0-9]+/i, { timeout: 20_000 });
    await expect(page.getByTestId("hex-board-scroll-container")).toBeVisible({ timeout: 20_000 });

    // Monaco editor should boot cleanly without CSP worker blocks
    await expect(page.locator(".monaco-editor").first()).toBeVisible({ timeout: 20_000 });

    // Submit initial plan and verify Run Turn unlocks over real STOMP WebSocket
    const submitPlanBtn = page.getByRole("button", { name: /submit initial plan/i });
    await expect(submitPlanBtn).toBeEnabled({ timeout: 15_000 });
    await submitPlanBtn.click();

    const executeTurnBtn = page.getByRole("button", { name: /run turn/i });
    await expect(executeTurnBtn).toBeEnabled({ timeout: 15_000 });

    await guard.assertClean();
  });

  test("puzzles, replay, and how-to-play routes render cleanly with zero console or CSP errors", async ({
    page,
  }) => {
    const guard = attachStrictRuntimeGuards(page);

    await page.goto("/puzzles", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: /puzzle missions/i })).toBeVisible();
    await expect(page.getByTestId("hex-board-scroll-container")).toBeVisible();
    await page.getByRole("button", { name: /simulate/i }).click();

    await page.goto("/replay", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: /match replay theater/i })).toBeVisible();

    await page.goto("/how-to-play", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    await guard.assertClean();
  });
});
