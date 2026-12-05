// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { validateHexScript } from "@/lib/hexscriptValidator";

interface CorpusCase {
  name: string;
  expectedValid: boolean;
  script?: string;
  repeatOpen?: string;
  body?: string;
  repeatClose?: string;
  prefix?: string;
  repeatTerm?: string;
  suffix?: string;
  repeatCount?: number;
}

function buildScript(entry: CorpusCase): string {
  if (entry.script !== undefined) {
    return entry.script;
  }
  const count = entry.repeatCount ?? 0;
  if (entry.repeatOpen !== undefined) {
    return (
      entry.repeatOpen.repeat(count) +
      (entry.body ?? "") +
      (entry.repeatClose ?? "").repeat(count)
    );
  }
  return (
    (entry.prefix ?? "") +
    (entry.repeatTerm ?? "").repeat(count) +
    (entry.suffix ?? "")
  );
}

describe("Java ↔ TypeScript HexScript parity corpus", () => {
  it("matches expected validity across all shared corpus cases", () => {
    const corpusPath = path.resolve(
      process.cwd(),
      "../../docs/parity/hexscript-corpus.json"
    );
    const parsed = JSON.parse(readFileSync(corpusPath, "utf8")) as {
      cases: CorpusCase[];
    };
    expect(parsed.cases.length).toBeGreaterThanOrEqual(15);

    for (const entry of parsed.cases) {
      const script = buildScript(entry);
      const diagnostics = validateHexScript(script);
      const actualValid = !diagnostics.some((d) => d.severity === "error");
      expect(actualValid, `Parity mismatch for corpus case: ${entry.name}`).toBe(
        entry.expectedValid
      );
    }
  });
});
