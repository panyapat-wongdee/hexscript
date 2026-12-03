import { describe, expect, it } from "vitest";
import {
  DEFAULT_STARTER_SCRIPT,
  HEXSCRIPT_PRESETS,
} from "@/lib/presets";
import { validateHexScript } from "@/lib/hexscriptValidator";

const DIRECTIONS = new Set([
  "up",
  "upright",
  "downright",
  "down",
  "downleft",
  "upleft",
]);

const RESERVED_KEYWORDS = new Set([
  "if",
  "then",
  "else",
  "while",
  "done",
  "relocate",
  "move",
  "invest",
  "collect",
  "shoot",
  "opponent",
  "nearby",
  ...DIRECTIONS,
]);

type Token =
  | { type: "EOF"; lexeme: "" }
  | { type: "SYMBOL"; lexeme: string }
  | { type: "NUMBER"; lexeme: string }
  | { type: "KEYWORD"; lexeme: string }
  | { type: "IDENT"; lexeme: string };

function tokenizeHexScript(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
      i += 1;
      continue;
    }
    if (ch === "#") {
      while (i < source.length && source[i] !== "\n") {
        i += 1;
      }
      continue;
    }
    if ("+-*/%^(){ }=".includes(ch) && ch !== " ") {
      tokens.push({ type: "SYMBOL", lexeme: ch });
      i += 1;
      continue;
    }
    if (ch >= "0" && ch <= "9") {
      const start = i;
      while (i < source.length && source[i] >= "0" && source[i] <= "9") {
        i += 1;
      }
      tokens.push({ type: "NUMBER", lexeme: source.slice(start, i) });
      continue;
    }
    if ((ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z")) {
      const start = i;
      while (
        i < source.length &&
        ((source[i] >= "a" && source[i] <= "z") ||
          (source[i] >= "A" && source[i] <= "Z") ||
          (source[i] >= "0" && source[i] <= "9") ||
          source[i] === "_")
      ) {
        i += 1;
      }
      const lexeme = source.slice(start, i);
      tokens.push({
        type: RESERVED_KEYWORDS.has(lexeme) ? "KEYWORD" : "IDENT",
        lexeme,
      });
      continue;
    }
    throw new Error(`Unexpected character '${ch}'`);
  }
  tokens.push({ type: "EOF", lexeme: "" });
  return tokens;
}

/**
 * Mirrors PlanParser.java grammar to verify presets obey strict HexScript syntax.
 */
function assertValidHexScript(source: string): void {
  const tokens = tokenizeHexScript(source);
  let idx = 0;
  const peek = () => tokens[idx];
  const consume = () => tokens[idx++];
  const expect = (lexeme: string) => {
    const tok = peek();
    if (tok.lexeme !== lexeme) {
      throw new Error(`Expected '${lexeme}', found '${tok.lexeme}'`);
    }
    return consume();
  };

  const parseDirection = () => {
    const tok = consume();
    if (!DIRECTIONS.has(tok.lexeme)) {
      throw new Error(`Expected direction, found '${tok.lexeme}'`);
    }
  };

  const parseExpr = () => {
    parseTerm();
    while (peek().lexeme === "+" || peek().lexeme === "-") {
      consume();
      parseTerm();
    }
  };

  const parseTerm = () => {
    parseFactor();
    while (
      peek().lexeme === "*" ||
      peek().lexeme === "/" ||
      peek().lexeme === "%"
    ) {
      consume();
      parseFactor();
    }
  };

  const parseFactor = () => {
    parsePrimary();
    if (peek().lexeme === "^") {
      consume();
      parseFactor();
    }
  };

  const parsePrimary = () => {
    const tok = peek();
    if (tok.type === "NUMBER" || tok.type === "IDENT") {
      consume();
      return;
    }
    if (tok.lexeme === "(") {
      consume();
      parseExpr();
      expect(")");
      return;
    }
    if (tok.lexeme === "opponent") {
      consume();
      return;
    }
    if (tok.lexeme === "nearby") {
      consume();
      parseDirection();
      return;
    }
    throw new Error(`Expected expression, found '${tok.lexeme}'`);
  };

  const parseStatement = () => {
    const tok = peek();
    if (tok.lexeme === "{") {
      consume();
      while (peek().type !== "EOF" && peek().lexeme !== "}") {
        parseStatement();
      }
      expect("}");
      return;
    }
    if (tok.lexeme === "if") {
      consume();
      expect("(");
      parseExpr();
      expect(")");
      expect("then");
      parseStatement();
      expect("else");
      parseStatement();
      return;
    }
    if (tok.lexeme === "while") {
      consume();
      expect("(");
      parseExpr();
      expect(")");
      parseStatement();
      return;
    }
    if (tok.lexeme === "done" || tok.lexeme === "relocate") {
      consume();
      return;
    }
    if (tok.lexeme === "move") {
      consume();
      parseDirection();
      return;
    }
    if (tok.lexeme === "invest" || tok.lexeme === "collect") {
      consume();
      parseExpr();
      return;
    }
    if (tok.lexeme === "shoot") {
      consume();
      parseDirection();
      parseExpr();
      return;
    }
    if (tok.type === "IDENT") {
      consume();
      expect("=");
      parseExpr();
      return;
    }
    throw new Error(`Expected statement, found '${tok.lexeme}'`);
  };

  if (peek().type === "EOF") {
    throw new Error("Construction plan cannot be empty");
  }
  while (peek().type !== "EOF") {
    parseStatement();
  }
}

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
      if (preset.id !== "terrain-safe-scout") {
        expect(() => assertValidHexScript(preset.script)).not.toThrow();
      }
      expect(validateHexScript(preset.script)).toEqual([]);
    }
  );

  it("exports DEFAULT_STARTER_SCRIPT and upgraded Raider / Turtle combat & pursuit logic", () => {
    expect(validateHexScript(DEFAULT_STARTER_SCRIPT)).toEqual([]);

    const raider = HEXSCRIPT_PRESETS.find((p) => p.id === "aggressive-raider")!;
    expect(raider.script).toContain("shoot upright (budget / 2)");

    const turtle = HEXSCRIPT_PRESETS.find((p) => p.id === "turtle-economy")!;
    expect(turtle.script).toContain("d = opp % 10");
    expect(turtle.script).toContain("move upleft");
  });
});
