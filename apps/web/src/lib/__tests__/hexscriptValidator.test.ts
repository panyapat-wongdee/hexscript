import { describe, expect, it } from "vitest";
import { validateHexScript } from "@/lib/hexscriptValidator";

describe("hexscriptValidator", () => {
  it("returns empty diagnostics for valid HexScript programs", () => {
    const valid = `
      # Comment line
      t = t + 1
      if (opponent) then {
        dmg = 10 ^ (nearby upright % 100 + 1)
        if (budget - dmg) then shoot upright dmg else move up
      } else {
        while (3 - t) {
          invest 20
          t = t + 1
        }
        collect 10
        relocate
        done
      }
    `;
    expect(validateHexScript(valid)).toEqual([]);
  });

  it("rejects empty or comment-only scripts", () => {
    expect(validateHexScript("   \n# only comments\n")).toEqual([
      { line: 1, column: 1, message: "Construction plan cannot be empty" },
    ]);
  });

  it("reports exact line and column for unexpected characters", () => {
    const diags = validateHexScript("x = 1\ny = x ~ 2\ndone");
    expect(diags).toEqual([
      { line: 2, column: 7, message: "Unexpected character: '~'" },
    ]);
  });

  it("rejects if without else, invalid directions, unary minus, integer overflow, and reserved assignment", () => {
    expect(validateHexScript("if (1) then move up")).toEqual([
      expect.objectContaining({
        line: 1,
        message: expect.stringContaining("else"),
      }),
    ]);

    expect(validateHexScript("move north")).toEqual([
      expect.objectContaining({
        line: 1,
        message: expect.stringContaining("direction"),
      }),
    ]);

    expect(validateHexScript("x = -1")).toEqual([
      expect.objectContaining({
        line: 1,
        message: expect.stringContaining("Unexpected"),
      }),
    ]);

    expect(validateHexScript("x = 99999999999999")).toEqual([
      expect.objectContaining({
        line: 1,
        message: expect.stringContaining("overflow"),
      }),
    ]);

    expect(validateHexScript("done = 2")).toEqual([
      expect.objectContaining({
        line: 1,
      }),
    ]);
  });

  it("matches server PlanParser nesting depth (allows 100 nested parens, rejects > 256)", () => {
    const ok = "x = " + "(".repeat(100) + "1" + ")".repeat(100);
    expect(validateHexScript(ok)).toEqual([]);

    const deep = "x = " + "(".repeat(260) + "1" + ")".repeat(260);
    const diags = validateHexScript(deep);
    expect(diags.length).toBeGreaterThan(0);
    expect(diags[0].message.toLowerCase()).toContain("nesting depth");
  });

  it("matches server PlanTokenizer identifier rules (rejects leading _, splits 10x)", () => {
    expect(validateHexScript("_tmp = 1")).toEqual([
      { line: 1, column: 1, message: "Unexpected character: '_'" },
    ]);
    expect(validateHexScript("invest 10x = 5")).toEqual([]);
  });
});
