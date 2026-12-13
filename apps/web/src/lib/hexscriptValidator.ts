import type { HexDirection } from "@/lib/hexGeometry";
import type { SyntaxDiagnostic } from "@/types/hexscript";

export type HexTokenType =
  | "IDENTIFIER"
  | "NUMBER"
  | "ASSIGN"
  | "PLUS"
  | "MINUS"
  | "STAR"
  | "SLASH"
  | "PERCENT"
  | "CARET"
  | "EQ"
  | "NEQ"
  | "LT"
  | "LTE"
  | "GT"
  | "GTE"
  | "AND"
  | "OR"
  | "BANG"
  | "COMMA"
  | "LPAREN"
  | "RPAREN"
  | "LBRACE"
  | "RBRACE"
  | "IF"
  | "THEN"
  | "ELSE"
  | "WHILE"
  | "DONE"
  | "RELOCATE"
  | "MOVE"
  | "INVEST"
  | "COLLECT"
  | "SHOOT"
  | "LOG"
  | "OPPONENT"
  | "NEARBY"
  | "CANMOVE"
  | "MIN"
  | "MAX"
  | "ABS"
  | "UP"
  | "UPRIGHT"
  | "DOWNRIGHT"
  | "DOWN"
  | "DOWNLEFT"
  | "UPLEFT"
  | "EOF";

export interface HexToken {
  type: HexTokenType;
  lexeme: string;
  line: number;
  column: number;
}

export type HexBinaryOp = "ADD" | "SUB" | "MUL" | "DIV" | "MOD" | "POW";
export type HexCompareOp = "EQ" | "NEQ" | "LT" | "LTE" | "GT" | "GTE";
export type HexLogicalOp = "AND" | "OR";
export type HexMathFunc = "MIN" | "MAX" | "ABS";

export type HexExpr =
  | { type: "number"; value: number }
  | { type: "identifier"; name: string }
  | { type: "info"; kind: "OPPONENT" | "NEARBY" | "CANMOVE"; direction?: HexDirection; directionExpr?: HexExpr }
  | { type: "unaryNot"; operand: HexExpr }
  | { type: "unaryMinus"; operand: HexExpr }
  | { type: "mathFunc"; func: HexMathFunc; first: HexExpr; second?: HexExpr }
  | { type: "binary"; op: HexBinaryOp; left: HexExpr; right: HexExpr }
  | { type: "compare"; op: HexCompareOp; left: HexExpr; right: HexExpr }
  | { type: "logical"; op: HexLogicalOp; left: HexExpr; right: HexExpr };

export type HexStatement =
  | { type: "block"; statements: HexStatement[] }
  | {
      type: "if";
      condition: HexExpr;
      thenBranch: HexStatement;
      elseBranch?: HexStatement;
      line: number;
    }
  | { type: "while"; condition: HexExpr; body: HexStatement; line: number }
  | { type: "assign"; name: string; value: HexExpr; line: number }
  | { type: "log"; expr: HexExpr; line: number }
  | {
      type: "action";
      action: "DONE" | "RELOCATE" | "MOVE" | "INVEST" | "COLLECT" | "SHOOT";
      direction?: HexDirection;
      directionExpr?: HexExpr;
      expr?: HexExpr;
      line: number;
    };

export interface HexProgram {
  statements: HexStatement[];
}

export class HexSyntaxError extends Error {
  readonly line: number;
  readonly column: number;
  readonly endColumn?: number;

  constructor(message: string, line: number, column: number, endColumn?: number) {
    super(message);
    this.name = "HexSyntaxError";
    this.line = line;
    this.column = column;
    this.endColumn = endColumn;
  }
}

const STATEMENT_KEYWORDS = [
  "move",
  "invest",
  "collect",
  "shoot",
  "relocate",
  "done",
  "log",
  "if",
  "while",
] as const;

const DIRECTION_KEYWORDS = [
  "up",
  "upright",
  "downright",
  "down",
  "downleft",
  "upleft",
] as const;

const VALUE_START_TYPES = new Set<HexTokenType>([
  "NUMBER",
  "IDENTIFIER",
  "LPAREN",
  "OPPONENT",
  "NEARBY",
  "CANMOVE",
  "MIN",
  "MAX",
  "ABS",
]);

const OPERATOR_TOKEN_TYPES = new Set<HexTokenType>([
  "PLUS",
  "MINUS",
  "STAR",
  "SLASH",
  "PERCENT",
  "CARET",
  "EQ",
  "NEQ",
  "LT",
  "LTE",
  "GT",
  "GTE",
  "AND",
  "OR",
  "BANG",
]);

function isValueStartToken(type: HexTokenType): boolean {
  return VALUE_START_TYPES.has(type);
}

function isOperatorToken(type: HexTokenType): boolean {
  return OPERATOR_TOKEN_TYPES.has(type);
}

function formatTokenForError(token: HexToken): string {
  return token.type === "EOF" ? "end of script" : `'${token.lexeme}'`;
}

function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      if (a[i - 1] === b[j - 1]) {
        dp[j] = prev;
      } else {
        dp[j] = 1 + Math.min(prev, dp[j], dp[j - 1]);
      }
      prev = temp;
    }
  }
  return dp[n];
}

function suggestClosestKeyword(
  input: string,
  candidates: readonly string[]
): string | null {
  const lower = input.toLowerCase();
  for (const candidate of candidates) {
    if (candidate === lower) {
      return candidate;
    }
  }
  const maxDist = lower.length <= 2 ? 1 : 2;
  let best: string | null = null;
  let bestDist = maxDist + 1;
  for (const candidate of candidates) {
    const dist = levenshteinDistance(lower, candidate);
    if (dist < bestDist) {
      bestDist = dist;
      best = candidate;
    }
  }
  return best;
}

const KEYWORDS: Record<string, HexTokenType> = {
  if: "IF",
  then: "THEN",
  else: "ELSE",
  while: "WHILE",
  done: "DONE",
  relocate: "RELOCATE",
  move: "MOVE",
  invest: "INVEST",
  collect: "COLLECT",
  shoot: "SHOOT",
  log: "LOG",
  opponent: "OPPONENT",
  nearby: "NEARBY",
  canmove: "CANMOVE",
  min: "MIN",
  max: "MAX",
  abs: "ABS",
  up: "UP",
  upright: "UPRIGHT",
  downright: "DOWNRIGHT",
  down: "DOWN",
  downleft: "DOWNLEFT",
  upleft: "UPLEFT",
};

const DIRECTION_TOKENS: Readonly<Partial<Record<HexTokenType, HexDirection>>> = {
  UP: "up",
  UPRIGHT: "upright",
  DOWNRIGHT: "downright",
  DOWN: "down",
  DOWNLEFT: "downleft",
  UPLEFT: "upleft",
};

const MAX_INT_32 = 2_147_483_647;
const MAX_AST_DEPTH = 32;
const MAX_BINARY_CHAIN = 128;
export const MAX_TOKENS = 8_192;
export const MAX_SCRIPT_CHARS = 32_768;

function isAsciiDigit(ch: string): boolean {
  return ch >= "0" && ch <= "9";
}

function isIdentStart(ch: string): boolean {
  return (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z");
}

function isIdentPart(ch: string): boolean {
  return isIdentStart(ch) || isAsciiDigit(ch) || ch === "_";
}

export function tokenizeHexScript(source: string): HexToken[] {
  if (source.length > MAX_SCRIPT_CHARS) {
    throw new HexSyntaxError(
      `Script exceeds maximum length of ${MAX_SCRIPT_CHARS.toLocaleString("en-US")} characters.`,
      1,
      1
    );
  }
  const tokens: HexToken[] = [];
  let index = 0;
  let line = 1;
  let column = 1;

  while (index < source.length) {
    const ch = source[index];

    if (ch === " " || ch === "\t" || ch === "\r") {
      index++;
      column++;
      continue;
    }
    if (ch === "\n") {
      index++;
      line++;
      column = 1;
      continue;
    }
    if (ch === "#") {
      while (index < source.length && source[index] !== "\n") {
        index++;
        column++;
      }
      continue;
    }

    const tokenLine = line;
    const tokenCol = column;
    const next = source[index + 1];

    switch (ch) {
      case "=":
        if (next === "=") {
          tokens.push({ type: "EQ", lexeme: "==", line: tokenLine, column: tokenCol });
          index += 2;
          column += 2;
        } else {
          tokens.push({ type: "ASSIGN", lexeme: "=", line: tokenLine, column: tokenCol });
          index++;
          column++;
        }
        break;
      case "!":
        if (next === "=") {
          tokens.push({ type: "NEQ", lexeme: "!=", line: tokenLine, column: tokenCol });
          index += 2;
          column += 2;
        } else {
          tokens.push({ type: "BANG", lexeme: "!", line: tokenLine, column: tokenCol });
          index++;
          column++;
        }
        break;
      case "<":
        if (next === "=") {
          tokens.push({ type: "LTE", lexeme: "<=", line: tokenLine, column: tokenCol });
          index += 2;
          column += 2;
        } else {
          tokens.push({ type: "LT", lexeme: "<", line: tokenLine, column: tokenCol });
          index++;
          column++;
        }
        break;
      case ">":
        if (next === "=") {
          tokens.push({ type: "GTE", lexeme: ">=", line: tokenLine, column: tokenCol });
          index += 2;
          column += 2;
        } else {
          tokens.push({ type: "GT", lexeme: ">", line: tokenLine, column: tokenCol });
          index++;
          column++;
        }
        break;
      case "&":
        if (next === "&") {
          tokens.push({ type: "AND", lexeme: "&&", line: tokenLine, column: tokenCol });
          index += 2;
          column += 2;
        } else {
          throw new HexSyntaxError(
            "Unexpected '&' — use '&&' for logical AND.",
            tokenLine,
            tokenCol
          );
        }
        break;
      case "|":
        if (next === "|") {
          tokens.push({ type: "OR", lexeme: "||", line: tokenLine, column: tokenCol });
          index += 2;
          column += 2;
        } else {
          throw new HexSyntaxError(
            "Unexpected '|' — use '||' for logical OR.",
            tokenLine,
            tokenCol
          );
        }
        break;
      case ",":
        tokens.push({ type: "COMMA", lexeme: ",", line: tokenLine, column: tokenCol });
        index++;
        column++;
        break;
      case "+":
        tokens.push({ type: "PLUS", lexeme: "+", line: tokenLine, column: tokenCol });
        index++;
        column++;
        break;
      case "-":
        tokens.push({ type: "MINUS", lexeme: "-", line: tokenLine, column: tokenCol });
        index++;
        column++;
        break;
      case "*":
        tokens.push({ type: "STAR", lexeme: "*", line: tokenLine, column: tokenCol });
        index++;
        column++;
        break;
      case "/":
        if (next === "/") {
          throw new HexSyntaxError(
            "Unexpected '//' — comments in HexScript start with '#', not '//'.",
            tokenLine,
            tokenCol,
            tokenCol + 2
          );
        }
        tokens.push({ type: "SLASH", lexeme: "/", line: tokenLine, column: tokenCol });
        index++;
        column++;
        break;
      case "%":
        tokens.push({ type: "PERCENT", lexeme: "%", line: tokenLine, column: tokenCol });
        index++;
        column++;
        break;
      case "^":
        tokens.push({ type: "CARET", lexeme: "^", line: tokenLine, column: tokenCol });
        index++;
        column++;
        break;
      case "(":
        tokens.push({ type: "LPAREN", lexeme: "(", line: tokenLine, column: tokenCol });
        index++;
        column++;
        break;
      case ")":
        tokens.push({ type: "RPAREN", lexeme: ")", line: tokenLine, column: tokenCol });
        index++;
        column++;
        break;
      case "{":
        tokens.push({ type: "LBRACE", lexeme: "{", line: tokenLine, column: tokenCol });
        index++;
        column++;
        break;
      case "}":
        tokens.push({ type: "RBRACE", lexeme: "}", line: tokenLine, column: tokenCol });
        index++;
        column++;
        break;
      default:
        if (isAsciiDigit(ch)) {
          const start = index;
          while (index < source.length && isAsciiDigit(source[index])) {
            index++;
            column++;
          }
          tokens.push({
            type: "NUMBER",
            lexeme: source.slice(start, index),
            line: tokenLine,
            column: tokenCol,
          });
        } else if (isIdentStart(ch)) {
          const start = index;
          while (index < source.length && isIdentPart(source[index])) {
            index++;
            column++;
          }
          const lexeme = source.slice(start, index);
          const kwType = KEYWORDS[lexeme];
          tokens.push({
            type: kwType ?? "IDENTIFIER",
            lexeme,
            line: tokenLine,
            column: tokenCol,
          });
        } else {
          if (ch === ";") {
            throw new HexSyntaxError(
              "Unexpected ';' — HexScript does not use semicolons; put each statement on a new line or separate with spaces.",
              tokenLine,
              tokenCol
            );
          }
          if (ch === "\"" || ch === "'") {
            throw new HexSyntaxError(
              `Unexpected '${ch}' — HexScript only supports integers and keywords (no strings).`,
              tokenLine,
              tokenCol
            );
          }
          if (ch === ".") {
            throw new HexSyntaxError(
              "Unexpected '.' — HexScript uses whole integers only (decimals are not supported).",
              tokenLine,
              tokenCol
            );
          }
          if (ch === "_") {
            throw new HexSyntaxError(
              "Unexpected '_' — variable names must start with a letter (a–z, A–Z), e.g. 'tmp_1'.",
              tokenLine,
              tokenCol
            );
          }
          throw new HexSyntaxError(`Unexpected character '${ch}'.`, tokenLine, tokenCol);
        }
    }
    if (tokens.length > MAX_TOKENS) {
      throw new HexSyntaxError(
        `Plan exceeds maximum token count (${MAX_TOKENS})`,
        tokenLine,
        tokenCol
      );
    }
  }

  if (tokens.length > MAX_TOKENS) {
    throw new HexSyntaxError(`Plan exceeds maximum token count (${MAX_TOKENS})`, line, column);
  }
  tokens.push({ type: "EOF", lexeme: "", line, column });
  return tokens;
}

class HexParser {
  private readonly tokens: HexToken[];
  private pos = 0;

  constructor(tokens: HexToken[]) {
    this.tokens = tokens;
  }

  parsePlan(): HexProgram {
    if (this.peek().type === "EOF") {
      throw new HexSyntaxError("Construction plan cannot be empty", 1, 1);
    }
    const statements: HexStatement[] = [];
    while (this.peek().type !== "EOF") {
      statements.push(this.parseStatement(0));
    }
    return { statements };
  }

  private checkDepth(depth: number): void {
    if (depth > MAX_AST_DEPTH) {
      const t = this.peek();
      throw new HexSyntaxError(
        `Maximum nesting depth exceeded (${MAX_AST_DEPTH})`,
        t.line,
        t.column
      );
    }
  }

  private parseStatement(depth: number): HexStatement {
    this.checkDepth(depth);
    const token = this.peek();
    switch (token.type) {
      case "LBRACE":
        return this.parseBlockStatement(depth);
      case "IF":
        return this.parseIfStatement(depth);
      case "WHILE":
        return this.parseWhileStatement(depth);
      case "DONE":
      case "RELOCATE":
      case "MOVE":
      case "INVEST":
      case "COLLECT":
      case "SHOOT":
        return this.parseCommandStatement(depth);
      case "LOG": {
        const logTok = this.advance();
        if (this.peek().type === "EOF") {
          const eofTok = this.peek();
          throw new HexSyntaxError(
            "Expected expression after 'log' (example: log budget), found end of script.",
            eofTok.line,
            eofTok.column
          );
        }
        return { type: "log", expr: this.parseExpression(depth + 1, "after 'log'"), line: logTok.line };
      }
      case "IDENTIFIER":
        return this.parseAssignmentStatement(depth);
      case "EOF":
        throw new HexSyntaxError(
          "Unexpected end of script — expected a statement (e.g., move, invest, shoot, if, while, or variable assignment).",
          token.line,
          token.column
        );
      case "ASSIGN":
        throw new HexSyntaxError(
          "Unexpected '=' — reserved keywords and commands cannot be assigned a value.",
          token.line,
          token.column
        );
      case "ELSE":
        throw new HexSyntaxError(
          "Unexpected 'else' — must follow an 'if (...) then ...' statement.",
          token.line,
          token.column
        );
      case "THEN":
        throw new HexSyntaxError(
          "Unexpected 'then' — must follow an 'if (...)' condition.",
          token.line,
          token.column
        );
      case "RBRACE":
        throw new HexSyntaxError(
          "Unexpected '}' — no matching opening '{' block.",
          token.line,
          token.column
        );
      case "RPAREN":
        throw new HexSyntaxError(
          "Unexpected ')' — no matching opening '(' parenthesis.",
          token.line,
          token.column
        );
      case "LPAREN":
        throw new HexSyntaxError(
          "Unexpected '(' at start of statement — if you meant multiplication, write '*' explicitly (e.g., '2 * (a + b)').",
          token.line,
          token.column
        );
      case "UP":
      case "UPRIGHT":
      case "DOWNRIGHT":
      case "DOWN":
      case "DOWNLEFT":
      case "UPLEFT":
        throw new HexSyntaxError(
          `Unexpected direction '${token.lexeme}' at start of statement — use it after a command (e.g., 'move ${token.lexeme}' or 'shoot ${token.lexeme} 50').`,
          token.line,
          token.column
        );
      case "OPPONENT":
      case "NEARBY":
      case "CANMOVE":
      case "MIN":
      case "MAX":
      case "ABS":
        throw new HexSyntaxError(
          `'${token.lexeme}' is an expression, not a standalone statement — assign it to a variable (e.g., 'x = ${token.lexeme}') or use it inside 'if (...)'.`,
          token.line,
          token.column
        );
      case "NUMBER":
        throw new HexSyntaxError(
          `Unexpected number '${token.lexeme}' — did you forget an operator (+, -, *, /, %) before '${token.lexeme}'? Statements cannot start with a number.`,
          token.line,
          token.column
        );
      default:
        if (isOperatorToken(token.type)) {
          throw new HexSyntaxError(
            `Unexpected operator '${token.lexeme}' at start of statement — operators must appear inside an expression (e.g., 'x = a ${token.lexeme} b').`,
            token.line,
            token.column
          );
        }
        throw new HexSyntaxError(
          `Unexpected token ${formatTokenForError(token)} at start of statement — expected a command (move, invest, collect, shoot, relocate, done, log), control flow (if, while), or variable assignment.`,
          token.line,
          token.column
        );
    }
  }

  private parseBlockStatement(depth: number): HexStatement {
    const openBrace = this.consume("LBRACE", "Expected '{'");
    const statements: HexStatement[] = [];
    while (this.peek().type !== "RBRACE" && this.peek().type !== "EOF") {
      statements.push(this.parseStatement(depth + 1));
    }
    this.consume(
      "RBRACE",
      `Unclosed '{' opened on line ${openBrace.line} — expected '}' to close block`
    );
    return { type: "block", statements };
  }

  private parseIfStatement(depth: number): HexStatement {
    const ifToken = this.consume("IF", "Expected 'if'");
    this.consume(
      "LPAREN",
      "Expected '(' after 'if' to wrap the condition (example: if (budget > 50) then ...)"
    );
    const condition = this.parseExpression(depth + 1, "inside 'if (...)' condition");
    this.consume("RPAREN", "Expected ')' to close 'if' condition");
    this.consume(
      "THEN",
      "Expected 'then' after 'if (...)' condition (example: if (budget > 50) then invest 20)"
    );
    const thenBranch = this.parseStatement(depth + 1);
    let elseBranch: HexStatement | undefined;
    if (this.peek().type === "ELSE") {
      this.advance();
      elseBranch = this.parseStatement(depth + 1);
    }
    return {
      type: "if",
      condition,
      thenBranch,
      elseBranch,
      line: ifToken.line,
    };
  }

  private parseWhileStatement(depth: number): HexStatement {
    const whileToken = this.consume("WHILE", "Expected 'while'");
    this.consume(
      "LPAREN",
      "Expected '(' after 'while' to wrap the condition (example: while (deposit > 0) { ... })"
    );
    const condition = this.parseExpression(depth + 1, "inside 'while (...)' condition");
    this.consume("RPAREN", "Expected ')' to close 'while' condition");
    const body = this.parseStatement(depth + 1);
    return {
      type: "while",
      condition,
      body,
      line: whileToken.line,
    };
  }

  private parseCommandStatement(depth: number): HexStatement {
    const token = this.advance();
    switch (token.type) {
      case "DONE":
        return { type: "action", action: "DONE", line: token.line };
      case "RELOCATE":
        return { type: "action", action: "RELOCATE", line: token.line };
      case "MOVE":
        if (this.peek().type === "LPAREN") {
          this.advance();
          const directionExpr = this.parseExpression(depth + 1, "inside 'move(...)'");
          this.consume("RPAREN", "Expected ')' after move direction expression (1–6)");
          return {
            type: "action",
            action: "MOVE",
            directionExpr,
            line: token.line,
          };
        }
        return {
          type: "action",
          action: "MOVE",
          direction: this.parseDirection(),
          line: token.line,
        };
      case "INVEST":
        if (this.peek().type === "EOF") {
          const eofTok = this.peek();
          throw new HexSyntaxError(
            "Expected amount expression after 'invest' (example: invest 50), found end of script.",
            eofTok.line,
            eofTok.column
          );
        }
        return {
          type: "action",
          action: "INVEST",
          expr: this.parseExpression(depth + 1, "after 'invest'"),
          line: token.line,
        };
      case "COLLECT":
        if (this.peek().type === "EOF") {
          const eofTok = this.peek();
          throw new HexSyntaxError(
            "Expected amount expression after 'collect' (example: collect 50), found end of script.",
            eofTok.line,
            eofTok.column
          );
        }
        return {
          type: "action",
          action: "COLLECT",
          expr: this.parseExpression(depth + 1, "after 'collect'"),
          line: token.line,
        };
      case "SHOOT": {
        if (this.peek().type === "LPAREN") {
          this.advance();
          const directionExpr = this.parseExpression(depth + 1, "inside 'shoot(dir, amount)'");
          this.consume("COMMA", "Expected ',' and power expression in 'shoot(dir, amount)'");
          const expr = this.parseExpression(depth + 1, "after ',' in 'shoot(dir, amount)'");
          this.consume("RPAREN", "Expected ')' after 'shoot(dir, amount)' arguments");
          return {
            type: "action",
            action: "SHOOT",
            directionExpr,
            expr,
            line: token.line,
          };
        }
        const direction = this.parseDirection();
        if (this.peek().type === "EOF") {
          const eofTok = this.peek();
          throw new HexSyntaxError(
            `Expected shoot power expression after direction '${direction}' (example: shoot ${direction} 50), found end of script.`,
            eofTok.line,
            eofTok.column
          );
        }
        const expr = this.parseExpression(depth + 1, `after 'shoot ${direction}'`);
        return {
          type: "action",
          action: "SHOOT",
          direction,
          expr,
          line: token.line,
        };
      }
      default:
        throw new HexSyntaxError(
          `Unknown command '${token.lexeme}'`,
          token.line,
          token.column
        );
    }
  }

  private parseAssignmentStatement(depth: number): HexStatement {
    const ident = this.consume("IDENTIFIER", "Expected variable name");
    if (this.peek().type !== "ASSIGN") {
      const nextTok = this.peek();
      const afterNext = this.peekAt(1);
      if (
        (nextTok.type === "PLUS" && afterNext.type === "PLUS") ||
        (nextTok.type === "MINUS" && afterNext.type === "MINUS")
      ) {
        const op = nextTok.lexeme;
        throw new HexSyntaxError(
          `HexScript does not support '${op}${op}' — write '${ident.lexeme} = ${ident.lexeme} ${op} 1'.`,
          nextTok.line,
          nextTok.column,
          nextTok.column + 2
        );
      }
      if (
        (nextTok.type === "PLUS" ||
          nextTok.type === "MINUS" ||
          nextTok.type === "STAR" ||
          nextTok.type === "SLASH" ||
          nextTok.type === "PERCENT") &&
        afterNext.type === "ASSIGN"
      ) {
        throw new HexSyntaxError(
          `HexScript does not support '${nextTok.lexeme}=' — write '${ident.lexeme} = ${ident.lexeme} ${nextTok.lexeme} <expr>'.`,
          nextTok.line,
          nextTok.column,
          nextTok.column + 2
        );
      }
      const lowerIdent = ident.lexeme.toLowerCase();
      if (lowerIdent === "elif" || lowerIdent === "elseif") {
        throw new HexSyntaxError(
          `HexScript uses 'else if (...) then ...' instead of '${ident.lexeme}'.`,
          ident.line,
          ident.column,
          ident.column + ident.lexeme.length
        );
      }
      if (
        (lowerIdent === "let" || lowerIdent === "var" || lowerIdent === "const") &&
        nextTok.type === "IDENTIFIER"
      ) {
        throw new HexSyntaxError(
          `HexScript does not use '${ident.lexeme}' to declare variables — assign directly (e.g., '${nextTok.lexeme} = 10').`,
          ident.line,
          ident.column,
          ident.column + ident.lexeme.length
        );
      }
      if (READONLY_BUILTINS.has(ident.lexeme)) {
        throw new HexSyntaxError(
          `'${ident.lexeme}' is a read-only built-in variable, not a standalone statement — use it inside an expression (e.g., 'if (${ident.lexeme} > 0) then ...').`,
          ident.line,
          ident.column,
          ident.column + ident.lexeme.length
        );
      }
      const suggestion = suggestClosestKeyword(ident.lexeme, STATEMENT_KEYWORDS);
      if (suggestion) {
        throw new HexSyntaxError(
          `Unknown command '${ident.lexeme}' — did you mean '${suggestion}'? (HexScript keywords are lowercase; or use '${ident.lexeme} = <expr>' to assign a variable.)`,
          ident.line,
          ident.column,
          ident.column + ident.lexeme.length
        );
      }
      throw new HexSyntaxError(
        `Expected '=' after variable '${ident.lexeme}' to assign a value, found ${formatTokenForError(nextTok)} (example: ${ident.lexeme} = 10).`,
        nextTok.line,
        nextTok.column
      );
    }
    this.advance();
    const value = this.parseExpression(depth + 1, `after '=' in '${ident.lexeme} ='`);
    return {
      type: "assign",
      name: ident.lexeme,
      value,
      line: ident.line,
    };
  }

  private parseExpression(depth: number, afterContext?: string): HexExpr {
    this.checkDepth(depth);
    return this.parseOrExpr(depth, afterContext);
  }

  private parseOrExpr(depth: number, afterContext?: string): HexExpr {
    let left = this.parseAndExpr(depth, afterContext);
    let chain = 0;
    while (this.peek().type === "OR") {
      if (++chain > MAX_BINARY_CHAIN) {
        const tok = this.peek();
        throw new HexSyntaxError(
          `Expression chain exceeds maximum of ${MAX_BINARY_CHAIN} operators`,
          tok.line,
          tok.column
        );
      }
      const opTok = this.advance();
      left = {
        type: "logical",
        op: "OR",
        left,
        right: this.parseAndExpr(depth, `after '${opTok.lexeme}' operator`),
      };
    }
    return left;
  }

  private parseAndExpr(depth: number, afterContext?: string): HexExpr {
    let left = this.parseEqualityExpr(depth, afterContext);
    let chain = 0;
    while (this.peek().type === "AND") {
      if (++chain > MAX_BINARY_CHAIN) {
        const tok = this.peek();
        throw new HexSyntaxError(
          `Expression chain exceeds maximum of ${MAX_BINARY_CHAIN} operators`,
          tok.line,
          tok.column
        );
      }
      const opTok = this.advance();
      left = {
        type: "logical",
        op: "AND",
        left,
        right: this.parseEqualityExpr(depth, `after '${opTok.lexeme}' operator`),
      };
    }
    return left;
  }

  private parseEqualityExpr(depth: number, afterContext?: string): HexExpr {
    let left = this.parseRelationalExpr(depth, afterContext);
    let chain = 0;
    while (this.peek().type === "EQ" || this.peek().type === "NEQ") {
      if (++chain > MAX_BINARY_CHAIN) {
        const tok = this.peek();
        throw new HexSyntaxError(
          `Expression chain exceeds maximum of ${MAX_BINARY_CHAIN} operators`,
          tok.line,
          tok.column
        );
      }
      const opTok = this.advance();
      if (this.peek().type === "ASSIGN") {
        const eqTok = this.peek();
        throw new HexSyntaxError(
          `Unexpected '=' after '${opTok.lexeme}' — HexScript uses '==' and '!=' for equality (not '===' or '!==').`,
          eqTok.line,
          eqTok.column
        );
      }
      const op: HexCompareOp = opTok.type === "EQ" ? "EQ" : "NEQ";
      left = {
        type: "compare",
        op,
        left,
        right: this.parseRelationalExpr(depth, `after '${opTok.lexeme}' operator`),
      };
    }
    return left;
  }

  private parseRelationalExpr(depth: number, afterContext?: string): HexExpr {
    let left = this.parseAdditiveExpr(depth, afterContext);
    let chain = 0;
    while (
      this.peek().type === "LT" ||
      this.peek().type === "LTE" ||
      this.peek().type === "GT" ||
      this.peek().type === "GTE"
    ) {
      if (++chain > MAX_BINARY_CHAIN) {
        const tok = this.peek();
        throw new HexSyntaxError(
          `Expression chain exceeds maximum of ${MAX_BINARY_CHAIN} operators`,
          tok.line,
          tok.column
        );
      }
      const opTok = this.advance();
      if (opTok.type === "LT" && this.peek().type === "GT") {
        const gtTok = this.peek();
        throw new HexSyntaxError(
          "Unexpected '<>' — use '!=' for not-equal in HexScript.",
          opTok.line,
          opTok.column,
          gtTok.column + 1
        );
      }
      const op: HexCompareOp =
        opTok.type === "LT"
          ? "LT"
          : opTok.type === "LTE"
            ? "LTE"
            : opTok.type === "GT"
              ? "GT"
              : "GTE";
      left = {
        type: "compare",
        op,
        left,
        right: this.parseAdditiveExpr(depth, `after '${opTok.lexeme}' operator`),
      };
    }
    return left;
  }

  private parseAdditiveExpr(depth: number, afterContext?: string): HexExpr {
    let left = this.parseTerm(depth, afterContext);
    let chain = 0;
    while (this.peek().type === "PLUS" || this.peek().type === "MINUS") {
      if (++chain > MAX_BINARY_CHAIN) {
        const tok = this.peek();
        throw new HexSyntaxError(
          `Expression chain exceeds maximum of ${MAX_BINARY_CHAIN} operators`,
          tok.line,
          tok.column
        );
      }
      const opTok = this.advance();
      const op: HexBinaryOp = opTok.type === "PLUS" ? "ADD" : "SUB";
      left = {
        type: "binary",
        op,
        left,
        right: this.parseTerm(depth, `after '${opTok.lexeme}' operator`),
      };
    }
    return left;
  }

  private parseTerm(depth: number, afterContext?: string): HexExpr {
    let left = this.parseUnaryExpr(depth, afterContext);
    let chain = 0;
    while (
      this.peek().type === "STAR" ||
      this.peek().type === "SLASH" ||
      this.peek().type === "PERCENT"
    ) {
      if (++chain > MAX_BINARY_CHAIN) {
        const tok = this.peek();
        throw new HexSyntaxError(
          `Expression chain exceeds maximum of ${MAX_BINARY_CHAIN} operators`,
          tok.line,
          tok.column
        );
      }
      const opTok = this.advance();
      if (opTok.type === "STAR" && this.peek().type === "STAR") {
        const secondStar = this.peek();
        throw new HexSyntaxError(
          "Unexpected '**' — use '^' for exponentiation in HexScript (example: 2 ^ 3).",
          opTok.line,
          opTok.column,
          secondStar.column + 1
        );
      }
      const op: HexBinaryOp =
        opTok.type === "STAR" ? "MUL" : opTok.type === "SLASH" ? "DIV" : "MOD";
      left = {
        type: "binary",
        op,
        left,
        right: this.parseUnaryExpr(depth, `after '${opTok.lexeme}' operator`),
      };
    }
    return left;
  }

  private parseUnaryExpr(depth: number, afterContext?: string): HexExpr {
    this.checkDepth(depth);
    if (this.peek().type === "BANG") {
      this.advance();
      return { type: "unaryNot", operand: this.parseUnaryExpr(depth + 1, "after '!'") };
    }
    if (this.peek().type === "MINUS") {
      this.advance();
      return { type: "unaryMinus", operand: this.parseUnaryExpr(depth + 1, "after unary '-'") };
    }
    return this.parseFactor(depth, afterContext);
  }

  private parseFactor(depth: number, afterContext?: string): HexExpr {
    this.checkDepth(depth);
    const base = this.parsePower(depth, afterContext);
    if (this.peek().type === "CARET") {
      this.advance();
      return {
        type: "binary",
        op: "POW",
        left: base,
        right: this.parseUnaryExpr(depth + 1, "after '^' operator"),
      };
    }
    return base;
  }

  private parsePower(depth: number, afterContext?: string): HexExpr {
    const token = this.peek();
    switch (token.type) {
      case "NUMBER": {
        this.advance();
        const parsed = Number(token.lexeme);
        if (!Number.isSafeInteger(parsed) || parsed > MAX_INT_32) {
          throw new HexSyntaxError(
            `Integer literal '${token.lexeme}' overflow — maximum allowed integer is 2,147,483,647.`,
            token.line,
            token.column
          );
        }
        return { type: "number", value: parsed };
      }
      case "IDENTIFIER": {
        const next1 = this.peekAt(1);
        if (
          token.lexeme.toLowerCase() === "not" &&
          next1.line === token.line &&
          isValueStartToken(next1.type) &&
          !(next1.type === "IDENTIFIER" && this.peekAt(2).type === "ASSIGN")
        ) {
          throw new HexSyntaxError(
            "Unexpected 'not' — use '!' for logical NOT in HexScript (example: !a or !(a > 0)).",
            token.line,
            token.column,
            token.column + token.lexeme.length
          );
        }
        this.advance();
        return { type: "identifier", name: token.lexeme };
      }
      case "OPPONENT":
        this.advance();
        return { type: "info", kind: "OPPONENT" };
      case "NEARBY":
        this.advance();
        if (this.peek().type === "LPAREN") {
          this.advance();
          const directionExpr = this.parseExpression(depth + 1, "inside 'nearby(...)'");
          this.consume("RPAREN", "Expected ')' after nearby direction expression (1–6)");
          return { type: "info", kind: "NEARBY", directionExpr };
        }
        return { type: "info", kind: "NEARBY", direction: this.parseDirection() };
      case "CANMOVE":
        this.advance();
        if (this.peek().type === "LPAREN") {
          this.advance();
          const directionExpr = this.parseExpression(depth + 1, "inside 'canmove(...)'");
          this.consume("RPAREN", "Expected ')' after canmove direction expression (1–6)");
          return { type: "info", kind: "CANMOVE", directionExpr };
        }
        return { type: "info", kind: "CANMOVE", direction: this.parseDirection() };
      case "MIN":
      case "MAX": {
        const fn = this.advance();
        this.consume("LPAREN", `Expected '(' after '${fn.lexeme}'`);
        const first = this.parseExpression(depth + 1, `inside '${fn.lexeme}(a, b)'`);
        this.consume("COMMA", `Expected ',' and a second argument in '${fn.lexeme}(a, b)'`);
        const second = this.parseExpression(depth + 1, `after ',' in '${fn.lexeme}(a, b)'`);
        this.consume("RPAREN", `Expected ')' after arguments of '${fn.lexeme}(a, b)'`);
        return {
          type: "mathFunc",
          func: fn.type === "MIN" ? "MIN" : "MAX",
          first,
          second,
        };
      }
      case "ABS": {
        this.advance();
        this.consume("LPAREN", "Expected '(' after 'abs'");
        const first = this.parseExpression(depth + 1, "inside 'abs(x)'");
        if (this.peek().type === "COMMA") {
          const commaTok = this.peek();
          throw new HexSyntaxError(
            "'abs(x)' takes only 1 argument — expected ')', found ','.",
            commaTok.line,
            commaTok.column
          );
        }
        this.consume("RPAREN", "Expected ')' after 'abs(x)' argument");
        return { type: "mathFunc", func: "ABS", first };
      }
      case "LPAREN": {
        this.advance();
        const inner = this.parseExpression(depth + 1, "inside '(...)'");
        this.consume("RPAREN", "Expected ')' to close expression");
        return inner;
      }
      case "EOF":
        throw new HexSyntaxError(
          afterContext
            ? `Expected a number, variable, or expression ${afterContext}, found end of script.`
            : "Expected an expression (number, variable, or radar sensor), found end of script.",
          token.line,
          token.column
        );
      case "PLUS":
        throw new HexSyntaxError(
          afterContext
            ? `Expected a number or variable ${afterContext}, found '+' (two operators in a row, or unsupported unary '+').`
            : "Unexpected '+' in expression — unary '+' is not supported; write the value directly (e.g. '1').",
          token.line,
          token.column
        );
      case "RPAREN":
        if (afterContext === "inside 'if (...)' condition") {
          throw new HexSyntaxError(
            "Condition inside 'if (...)' cannot be empty — expected an expression (example: if (budget > 50) then ...).",
            token.line,
            token.column
          );
        }
        if (afterContext === "inside 'while (...)' condition") {
          throw new HexSyntaxError(
            "Condition inside 'while (...)' cannot be empty — expected an expression (example: while (deposit > 0) { ... }).",
            token.line,
            token.column
          );
        }
        if (afterContext === "inside '(...)'") {
          throw new HexSyntaxError(
            "Empty parentheses '()' — expected a number, variable, or expression inside '(...)'.",
            token.line,
            token.column
          );
        }
        throw new HexSyntaxError(
          afterContext
            ? `Expected a number, variable, or expression ${afterContext} before ')'.`
            : "Expected an expression before ')' (empty parentheses or missing operand).",
          token.line,
          token.column
        );
      case "RBRACE":
        throw new HexSyntaxError(
          afterContext
            ? `Expected a number, variable, or expression ${afterContext} before '}'.`
            : "Expected an expression before '}'.",
          token.line,
          token.column
        );
      case "UP":
      case "UPRIGHT":
      case "DOWNRIGHT":
      case "DOWN":
      case "DOWNLEFT":
      case "UPLEFT":
        throw new HexSyntaxError(
          `Direction '${token.lexeme}' cannot be used as a standalone value — use direction codes 1–6 or pass it to move/shoot/nearby/canmove.`,
          token.line,
          token.column
        );
      case "IF":
      case "THEN":
      case "ELSE":
      case "WHILE":
      case "DONE":
      case "RELOCATE":
      case "MOVE":
      case "INVEST":
      case "COLLECT":
      case "SHOOT":
      case "LOG":
        throw new HexSyntaxError(
          afterContext
            ? `Expected a number, variable, or expression ${afterContext}, found statement keyword '${token.lexeme}'.`
            : `'${token.lexeme}' is a statement keyword and cannot be used inside an expression.`,
          token.line,
          token.column
        );
      default:
        if (isOperatorToken(token.type)) {
          throw new HexSyntaxError(
            afterContext
              ? `Expected a number or variable ${afterContext}, found operator '${token.lexeme}' (two operators in a row).`
              : `Unexpected operator '${token.lexeme}' in expression — missing value before '${token.lexeme}'.`,
            token.line,
            token.column
          );
        }
        throw new HexSyntaxError(
          afterContext
            ? `Expected a number, variable, or expression ${afterContext}, found ${formatTokenForError(token)}.`
            : `Expected an expression, found ${formatTokenForError(token)}.`,
          token.line,
          token.column
        );
    }
  }

  private parseDirection(): HexDirection {
    const token = this.peek();
    const dir = DIRECTION_TOKENS[token.type];
    if (!dir) {
      if (token.type === "IDENTIFIER") {
        const suggestion = suggestClosestKeyword(token.lexeme, DIRECTION_KEYWORDS);
        if (suggestion) {
          throw new HexSyntaxError(
            `Expected direction (up, upright, downright, down, downleft, upleft) or '(1..6)', found '${token.lexeme}' — did you mean '${suggestion}'?`,
            token.line,
            token.column,
            token.column + token.lexeme.length
          );
        }
      }
      throw new HexSyntaxError(
        `Expected direction (up, upright, downright, down, downleft, upleft) or '(1..6)', found ${formatTokenForError(token)}.`,
        token.line,
        token.column
      );
    }
    this.advance();
    return dir;
  }

  private consume(expected: HexTokenType, errorMessage: string): HexToken {
    const token = this.peek();
    if (token.type !== expected) {
      if (expected === "RPAREN") {
        if (token.type === "ASSIGN") {
          const next = this.peekAt(1);
          if (next.type === "GT") {
            throw new HexSyntaxError(
              "Unexpected '=>' — use '>=' for greater-than-or-equal.",
              token.line,
              token.column,
              next.column + 1
            );
          }
          if (next.type === "LT") {
            throw new HexSyntaxError(
              "Unexpected '=<' — use '<=' for less-than-or-equal.",
              token.line,
              token.column,
              next.column + 1
            );
          }
          throw new HexSyntaxError(
            "Unexpected '=' inside condition or expression — use '==' to compare values.",
            token.line,
            token.column
          );
        }
        if (token.type === "IDENTIFIER") {
          const lower = token.lexeme.toLowerCase();
          if (lower === "and") {
            throw new HexSyntaxError(
              "Unexpected 'and' — use '&&' for logical AND in HexScript.",
              token.line,
              token.column
            );
          }
          if (lower === "or") {
            throw new HexSyntaxError(
              "Unexpected 'or' — use '||' for logical OR in HexScript.",
              token.line,
              token.column
            );
          }
          if (lower === "not") {
            throw new HexSyntaxError(
              "Unexpected 'not' — use '!' for logical NOT in HexScript.",
              token.line,
              token.column
            );
          }
        }
        if (isValueStartToken(token.type)) {
          throw new HexSyntaxError(
            `Expected ')' or an operator (+, -, *, /, %, ^, ==, !=, <, >, &&, ||) before '${token.lexeme}' — did you forget an operator or closing ')'?`,
            token.line,
            token.column
          );
        }
      }
      if (expected === "COMMA" && isValueStartToken(token.type)) {
        throw new HexSyntaxError(
          `Expected ',' between arguments or an operator (+, -, *, /, %) before '${token.lexeme}'.`,
          token.line,
          token.column
        );
      }
      const fullMessage =
        errorMessage.endsWith(".") || errorMessage.includes("found ")
          ? errorMessage
          : `${errorMessage}, found ${formatTokenForError(token)}.`;
      throw new HexSyntaxError(fullMessage, token.line, token.column);
    }
    return this.advance();
  }

  private peek(): HexToken {
    return this.tokens[this.pos];
  }

  private peekAt(offset: number): HexToken {
    const idx = Math.min(this.pos + offset, this.tokens.length - 1);
    return this.tokens[idx];
  }

  private advance(): HexToken {
    const current = this.tokens[this.pos];
    if (current.type !== "EOF") {
      this.pos++;
    }
    return current;
  }
}

const READONLY_BUILTINS = new Set([
  "rows",
  "cols",
  "currow",
  "curcol",
  "budget",
  "deposit",
  "int",
  "maxdeposit",
  "random",
  "turn",
  "centerrow",
  "centercol",
  "terrain",
  "owner",
  "centerdeposit",
  "ownedcount",
]);

function resolveTokenEndColumn(
  tokens: HexToken[],
  line: number,
  column: number
): number {
  const match = tokens.find((t) => t.line === line && t.column === column);
  if (match && match.lexeme.length > 0) {
    return column + match.lexeme.length;
  }
  return column + 1;
}

export function enrichDiagnosticsWithTokenSpans(
  source: string,
  diagnostics: readonly SyntaxDiagnostic[]
): SyntaxDiagnostic[] {
  if (diagnostics.length === 0) {
    return [];
  }
  let tokens: HexToken[] = [];
  try {
    tokens = tokenizeHexScript(source ?? "");
  } catch {
    tokens = [];
  }
  return diagnostics.map((diag) => {
    const endColumn =
      typeof diag.endColumn === "number" && Number.isFinite(diag.endColumn)
        ? diag.endColumn
        : tokens.length > 0
          ? resolveTokenEndColumn(tokens, diag.line, diag.column)
          : diag.column + 1;
    return {
      ...diag,
      endColumn,
      severity: diag.severity ?? "error",
    };
  });
}

export function parseHexScript(source: string): HexProgram {
  const tokens = tokenizeHexScript(source ?? "");
  const parser = new HexParser(tokens);
  return parser.parsePlan();
}

export function validateHexScript(source: string): SyntaxDiagnostic[] {
  const normalized = source ?? "";
  if (normalized.length > MAX_SCRIPT_CHARS) {
    return [
      {
        line: 1,
        column: 1,
        endColumn: 2,
        severity: "error",
        message: `Script exceeds maximum length of ${MAX_SCRIPT_CHARS.toLocaleString("en-US")} characters.`,
      },
    ];
  }
  let tokens: HexToken[] | null = null;
  try {
    tokens = tokenizeHexScript(normalized);
    const parser = new HexParser(tokens);
    parser.parsePlan();
    const warnings: SyntaxDiagnostic[] = [];
    for (let i = 0; i < tokens.length - 1; i++) {
      const tok = tokens[i];
      const next = tokens[i + 1];
      if (next.type === "ASSIGN" && READONLY_BUILTINS.has(tok.lexeme)) {
        warnings.push({
          line: tok.line,
          column: tok.column,
          endColumn: tok.column + tok.lexeme.length,
          severity: "warning",
          message: `'${tok.lexeme}' is a read-only built-in; assigning to it has no effect.`,
        });
      }
    }
    return warnings;
  } catch (err) {
    if (err instanceof HexSyntaxError) {
      const endColumn =
        err.endColumn ??
        (tokens ? resolveTokenEndColumn(tokens, err.line, err.column) : err.column + 1);
      return [
        {
          line: err.line,
          column: err.column,
          endColumn,
          severity: "error",
          message: err.message,
        },
      ];
    }
    return [
      {
        line: 1,
        column: 1,
        endColumn: 2,
        severity: "error",
        message: err instanceof Error ? err.message : "Syntax error",
      },
    ];
  }
}
