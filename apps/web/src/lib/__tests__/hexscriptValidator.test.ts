// @vitest-environment node
import { describe, expect, it } from "vitest";
import { parseHexScript, validateHexScript } from "@/lib/hexscriptValidator";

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
    expect(validateHexScript("   \n# only comments\n")).toMatchObject([
      { line: 1, column: 1, message: "Construction plan cannot be empty" },
    ]);
  });

  it("reports exact line and column for unexpected characters", () => {
    const diags = validateHexScript("x = 1\ny = x ~ 2\ndone");
    expect(diags).toMatchObject([
      { line: 2, column: 7, message: "Unexpected character: '~'" },
    ]);
  });

  it("rejects invalid directions, integer overflow, and reserved assignment, while allowing optional else and unary minus", () => {
    expect(validateHexScript("if (1) then move up")).toEqual([]);

    expect(validateHexScript("move north")).toEqual([
      expect.objectContaining({
        line: 1,
        message: expect.stringContaining("direction"),
      }),
    ]);

    expect(validateHexScript("x = -1")).toEqual([]);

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

  it("matches server PlanParser nesting depth (allows 25 nested parens, rejects > 32) and binary chain limit (128)", () => {
    const ok = "x = " + "(".repeat(25) + "1" + ")".repeat(25);
    expect(validateHexScript(ok)).toEqual([]);

    const deep = "x = " + "(".repeat(40) + "1" + ")".repeat(40);
    const diags = validateHexScript(deep);
    expect(diags.length).toBeGreaterThan(0);
    expect(diags[0].message.toLowerCase()).toContain("nesting depth");

    const longChain = "x = 1" + " + 1".repeat(130);
    const chainDiags = validateHexScript(longChain);
    expect(chainDiags.length).toBeGreaterThan(0);
    expect(chainDiags[0].message).toContain("128");
  });

  it("matches server PlanTokenizer identifier rules (rejects leading _, splits 10x)", () => {
    expect(validateHexScript("_tmp = 1")).toMatchObject([
      { line: 1, column: 1, message: "Unexpected character: '_'" },
    ]);
    expect(validateHexScript("invest 10x = 5")).toEqual([]);
  });

  it("validates Phase 2 operators, functions, and sensors and builds accurate AST precedence", () => {
    const validPhase2 = `
      if (turn >= 2 && canmove upright && !opponent) then {
        x = min(budget, max(100, abs(centerrow - currow)))
        invest x
      } else done
    `;
    expect(validateHexScript(validPhase2)).toEqual([]);

    // !2 ^ 2 parses as !(2 ^ 2)
    const prog1 = parseHexScript("x = !2 ^ 2");
    expect(prog1.statements[0]).toMatchObject({
      type: "assign",
      name: "x",
      value: {
        type: "unaryNot",
        operand: {
          type: "binary",
          op: "POW",
          left: { type: "number", value: 2 },
          right: { type: "number", value: 2 },
        },
      },
    });

    // 2 ^ !0 parses as 2 ^ (!0)
    const prog2 = parseHexScript("y = 2 ^ !0");
    expect(prog2.statements[0]).toMatchObject({
      type: "assign",
      name: "y",
      value: {
        type: "binary",
        op: "POW",
        left: { type: "number", value: 2 },
        right: {
          type: "unaryNot",
          operand: { type: "number", value: 0 },
        },
      },
    });

    expect(validateHexScript("x = a & b").length).toBeGreaterThan(0);
    expect(validateHexScript("x = a | b").length).toBeGreaterThan(0);
    expect(validateHexScript("x = min(1)").length).toBeGreaterThan(0);
    expect(validateHexScript("x = abs(1, 2)").length).toBeGreaterThan(0);
    expect(validateHexScript("min = 3").length).toBeGreaterThan(0);
  });

  it("emits warning on read-only built-in assignment and full-token endColumn on syntax error", () => {
    const warnings = validateHexScript("budget = 10");
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe("warning");
    expect(warnings[0].column).toBe(1);
    expect(warnings[0].endColumn).toBe(1 + "budget".length);

    const errors = validateHexScript("move invalidDir");
    expect(errors).toHaveLength(1);
    expect(errors[0].severity).toBe("error");
    expect(errors[0].column).toBe(6);
    expect(errors[0].endColumn).toBe(6 + "invalidDir".length);
  });

  it("validates HexScript v2 dynamic directions, log statements, and v2 built-in variables", () => {
    const validV2 = `
      d = 1
      if (canmove(d) && terrain >= 0 && owner >= 0 && centerdeposit > 0 && ownedcount >= 1) then move(d)
      shoot(d + 1, 50)
      x = -nearby(d)
      log x
      done
    `;
    expect(validateHexScript(validV2)).toEqual([]);

    const readOnlyWarnings = validateHexScript("terrain = 1\nowner = 2\ncenterdeposit = 3\nownedcount = 4\ndone");
    expect(readOnlyWarnings).toHaveLength(4);
    expect(readOnlyWarnings.every((d) => d.severity === "warning")).toBe(true);
  });

  it("rejects scripts exceeding 32 KB limit", () => {
    const huge = "x = 1\n".repeat(6_000);
    const diagnostics = validateHexScript(huge);
    expect(diagnostics.length).toBeGreaterThan(0);
    expect(diagnostics[0].severity).toBe("error");
    expect(diagnostics[0].message).toContain("32,768");
  });

  it("enforces MAX_TOKENS = 8192 and MAX_SCRIPT_CHARS in parseHexScript", () => {
    // 3,000 repeats of "a=1 " = 12,000 chars (< 32 KB) but 9,000 tokens (> 8,192)
    const manyTokens = "a=1\n".repeat(3_000);
    const diagnostics = validateHexScript(manyTokens);
    expect(diagnostics.length).toBeGreaterThan(0);
    expect(diagnostics[0].message).toContain("8192");

    expect(() => parseHexScript("x = 1\n".repeat(6_000))).toThrow(/32,768/);

    // Exactly 8,192 non-EOF tokens must pass; 8,193 must fail (parity with Java PlanTokenizer)
    // "done " repeated 8,192 times -> 40,960 chars (> 32KB), so use "x=1\n" (4 chars, 3 tokens) * 2730 + "done done" = 8,192 tokens, 10,929 chars
    const exact8192 = `${"a=1\n".repeat(2730)}done done`;
    expect(validateHexScript(exact8192)).toEqual([]);
    const exact8193 = `${"a=1\n".repeat(2730)}done done done`;
    const over8193 = validateHexScript(exact8193);
    expect(over8193.length).toBeGreaterThan(0);
    expect(over8193[0].message).toContain("8192");
  });
});
