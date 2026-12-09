// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  DEFAULT_STARTER_SCRIPT,
  HEXSCRIPT_PRESETS,
} from "@/lib/presets";
import { validateHexScript } from "@/lib/hexscriptValidator";

describe("HEXSCRIPT_PRESETS", () => {
  it("exports the 5 curated starter presets with unique ids and names", () => {
    expect(HEXSCRIPT_PRESETS.map((p) => p.name)).toEqual([
      "Starter Balanced",
      "Aggressive Raider",
      "Turtle Economy",
      "Minimal Skip",
      "Terrain & Guard",
    ]);
    const ids = new Set(HEXSCRIPT_PRESETS.map((p) => p.id));
    expect(ids.size).toBe(5);
    for (const preset of HEXSCRIPT_PRESETS) {
      expect(preset.description.trim().length).toBeGreaterThan(10);
      expect(preset.script.trim().length).toBeGreaterThan(0);
    }
  });

  it.each(HEXSCRIPT_PRESETS)(
    "obeys strict HexScript PlanParser grammar for preset '$name'",
    (preset) => {
      expect(validateHexScript(preset.script)).toEqual([]);
    }
  );

  it("exports DEFAULT_STARTER_SCRIPT and upgraded Raider / Turtle combat & pursuit logic", () => {
    expect(validateHexScript(DEFAULT_STARTER_SCRIPT)).toEqual([]);
    expect(DEFAULT_STARTER_SCRIPT).toContain("shoot(d, shot)");
    expect(DEFAULT_STARTER_SCRIPT).toContain("canmove(d)");

    const raider = HEXSCRIPT_PRESETS.find((p) => p.id === "aggressive-raider")!;
    expect(raider.script).toContain("shoot(d, shot)");
    expect(raider.script).toContain("min(est, 450)");
    expect(raider.script).toContain("canmove(d)");

    const turtle = HEXSCRIPT_PRESETS.find((p) => p.id === "turtle-economy")!;
    expect(turtle.script).toContain("d = opp % 10");
    expect(turtle.script).toContain("move(d)");
    expect(turtle.script).toContain("shoot(d, shot)");
  });
});
