import { expect, type Page } from "@playwright/test";

interface CspWindow extends Window {
  __cspViolations?: string[];
}

export function attachStrictRuntimeGuards(page: Page) {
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
      const target = window as CspWindow;
      target.__cspViolations = target.__cspViolations ?? [];
      target.__cspViolations.push(`${event.violatedDirective}: ${event.blockedURI}`);
    });
  });

  return {
    async assertClean() {
      const cspViolations = await page.evaluate(() => {
        const target = window as CspWindow;
        return target.__cspViolations ?? [];
      });
      expect(cspViolations, "Unexpected CSP violations").toEqual([]);
      expect(errors, "Unexpected browser console/page errors").toEqual([]);
    },
  };
}

export async function enterLobby(page: Page, playerName: string): Promise<void> {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: /hexscript/i }).first()).toBeVisible();

  const enterLobbyBtn = page.getByRole("button", { name: /enter lobby/i });
  const createBtn = page.getByRole("button", { name: /launch match/i });
  await expect(enterLobbyBtn.or(createBtn).first()).toBeVisible({ timeout: 15_000 });
  if (await enterLobbyBtn.isVisible()) {
    await page.getByLabel(/player name/i).first().fill(playerName);
    await enterLobbyBtn.click();
  }
  await expect(createBtn).toBeVisible({ timeout: 10_000 });
}

export async function cleanupCreatedRoom(page: Page, roomId: string | null): Promise<void> {
  if (!roomId) {
    return;
  }
  const apiUrl = process.env.PLAYWRIGHT_API_URL ?? "http://localhost:8080";
  await page
    .evaluate(
      async ({ targetRoomId, backendUrl }) => {
        try {
          const raw = window.localStorage.getItem(`hexscript.seat.${targetRoomId}`);
          if (!raw) return;
          const parsed = JSON.parse(raw) as { seatToken?: string };
          if (!parsed.seatToken) return;
          await fetch(`${backendUrl}/api/rooms/${encodeURIComponent(targetRoomId)}`, {
            method: "DELETE",
            headers: { "X-Seat-Token": parsed.seatToken },
          });
        } catch {
          // Best-effort cleanup
        }
      },
      { targetRoomId: roomId, backendUrl: apiUrl }
    )
    .catch(() => {});
}

export function extractRoomIdFromUrl(url: string): string | null {
  const match = /\/play\/([A-Z0-9]+)/i.exec(url);
  return match ? match[1].toUpperCase() : null;
}
