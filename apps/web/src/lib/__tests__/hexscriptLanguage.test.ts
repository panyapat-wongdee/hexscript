import { describe, expect, it } from "vitest";
import { extractAssignedVariables } from "@/lib/hexscriptLanguage";

describe("hexscriptLanguage variable extraction", () => {
  it("extracts assigned user variables while ignoring == comparisons and # comments", () => {
    const source = [
      "# note = 99",
      "if (typo == 1) then {",
      "  alpha = 10 # inline = 20",
      "}",
      "beta = alpha + 1",
    ].join("\n");

    expect(extractAssignedVariables(source)).toEqual(["alpha", "beta"]);
  });
});
