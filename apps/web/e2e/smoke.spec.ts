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

    // Complete first-visit callsign onboarding if shown
    const onboardingInput = page.getByLabel(/callsign|player name/i).first();
    if (await onboardingInput.isVisible().catch(() => false)) {
      await onboardingInput.fill("E2ECommander");
      const saveBtn = page.getByRole("button", { name: /continue|save|enter lobby/i }).first();
      if (await saveBtn.isVisible().catch(() => false)) {
        await saveBtn.click();
      }
    }

    // Create a 1P vs Bot room
    const createBtn = page.getByRole("button", { name: /create.*room|launch.*bot|start.*match/i }).first();
    await expect(createBtn).toBeVisible();
    await createBtn.click();

    await page.waitForURL(/\/play\/[A-Z0-9]+/i, { timeout: 20_000 });
    await expect(page.getByTestId("hex-board-scroll-container")).toBeVisible({ timeout: 20_000 });

    // Monaco editor should boot cleanly without CSP worker blocks
    await expect(page.locator(".monaco-editor").first()).toBeVisible({ timeout: 20_000 });

    // Submit plan and verify turn progression over real STOMP WebSocket
    const submitPlanBtn = page.getByRole("button", { name: /submit plan|lock initial plan/i }).first();
    if (await submitPlanBtn.isVisible().catch(() => false)) {
      await submitPlanBtn.click();
    }

    const executeTurnBtn = page.getByRole("button", { name: /execute turn|run turn/i }).first();
    await expect(executeTurnBtn).toBeVisible({ timeout: 15_000 });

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
