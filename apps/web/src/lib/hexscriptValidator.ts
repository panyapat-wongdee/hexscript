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

  constructor(message: string, line: number, column: number) {
    super(message);
    this.name = "HexSyntaxError";
    this.line = line;
    this.column = column;
  }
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
          throw new HexSyntaxError("Unexpected character: '&'", tokenLine, tokenCol);
        }
        break;
      case "|":
        if (next === "|") {
          tokens.push({ type: "OR", lexeme: "||", line: tokenLine, column: tokenCol });
          index += 2;
          column += 2;
        } else {
          throw new HexSyntaxError("Unexpected character: '|'", tokenLine, tokenCol);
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
          throw new HexSyntaxError(`Unexpected character: '${ch}'`, tokenLine, tokenCol);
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
        return { type: "log", expr: this.parseExpression(depth + 1), line: logTok.line };
      }
      case "IDENTIFIER":
        return this.parseAssignmentStatement(depth);
      default:
        throw new HexSyntaxError(
          `Unexpected token '${token.lexeme}' at start of statement`,
          token.line,
          token.column
        );
    }
  }

  private parseBlockStatement(depth: number): HexStatement {
    this.consume("LBRACE", "Expected '{'");
    const statements: HexStatement[] = [];
    while (this.peek().type !== "RBRACE" && this.peek().type !== "EOF") {
      statements.push(this.parseStatement(depth + 1));
    }
    this.consume("RBRACE", "Expected '}' to close block");
    return { type: "block", statements };
  }

  private parseIfStatement(depth: number): HexStatement {
    const ifToken = this.consume("IF", "Expected 'if'");
    this.consume("LPAREN", "Expected '(' after 'if'");
    const condition = this.parseExpression(depth + 1);
    this.consume("RPAREN", "Expected ')' after condition");
    this.consume("THEN", "Expected 'then' after if condition");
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
    this.consume("LPAREN", "Expected '(' after 'while'");
    const condition = this.parseExpression(depth + 1);
    this.consume("RPAREN", "Expected ')' after while condition");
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
          const directionExpr = this.parseExpression(depth + 1);
          this.consume("RPAREN", "Expected ')' after move direction expression");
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
        return {
          type: "action",
          action: "INVEST",
          expr: this.parseExpression(depth + 1),
          line: token.line,
        };
      case "COLLECT":
        return {
          type: "action",
          action: "COLLECT",
          expr: this.parseExpression(depth + 1),
          line: token.line,
        };
      case "SHOOT": {
        if (this.peek().type === "LPAREN") {
          this.advance();
          const directionExpr = this.parseExpression(depth + 1);
          this.consume("COMMA", "Expected ',' after shoot direction expression");
          const expr = this.parseExpression(depth + 1);
          this.consume("RPAREN", "Expected ')' after shoot arguments");
          return {
            type: "action",
            action: "SHOOT",
            directionExpr,
            expr,
            line: token.line,
          };
        }
        const direction = this.parseDirection();
        const expr = this.parseExpression(depth + 1);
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
    const ident = this.consume("IDENTIFIER", "Expected identifier");
    this.consume("ASSIGN", "Expected '=' after variable name");
    const value = this.parseExpression(depth + 1);
    return {
      type: "assign",
      name: ident.lexeme,
      value,
      line: ident.line,
    };
  }

  private parseExpression(depth: number): HexExpr {
    this.checkDepth(depth);
    return this.parseOrExpr(depth);
  }

  private parseOrExpr(depth: number): HexExpr {
    let left = this.parseAndExpr(depth);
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
      this.advance();
      left = { type: "logical", op: "OR", left, right: this.parseAndExpr(depth) };
    }
    return left;
  }

  private parseAndExpr(depth: number): HexExpr {
    let left = this.parseEqualityExpr(depth);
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
      this.advance();
      left = { type: "logical", op: "AND", left, right: this.parseEqualityExpr(depth) };
    }
    return left;
  }

  private parseEqualityExpr(depth: number): HexExpr {
    let left = this.parseRelationalExpr(depth);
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
      const op: HexCompareOp = this.advance().type === "EQ" ? "EQ" : "NEQ";
      left = { type: "compare", op, left, right: this.parseRelationalExpr(depth) };
    }
    return left;
  }

  private parseRelationalExpr(depth: number): HexExpr {
    let left = this.parseAdditiveExpr(depth);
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
      const tok = this.advance().type;
      const op: HexCompareOp =
        tok === "LT" ? "LT" : tok === "LTE" ? "LTE" : tok === "GT" ? "GT" : "GTE";
      left = { type: "compare", op, left, right: this.parseAdditiveExpr(depth) };
    }
    return left;
  }

  private parseAdditiveExpr(depth: number): HexExpr {
    let left = this.parseTerm(depth);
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
      const op: HexBinaryOp = this.advance().type === "PLUS" ? "ADD" : "SUB";
      left = { type: "binary", op, left, right: this.parseTerm(depth) };
    }
    return left;
  }

  private parseTerm(depth: number): HexExpr {
    let left = this.parseUnaryExpr(depth);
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
      const tok = this.advance().type;
      const op: HexBinaryOp = tok === "STAR" ? "MUL" : tok === "SLASH" ? "DIV" : "MOD";
      left = { type: "binary", op, left, right: this.parseUnaryExpr(depth) };
    }
    return left;
  }

  private parseUnaryExpr(depth: number): HexExpr {
    this.checkDepth(depth);
    if (this.peek().type === "BANG") {
      this.advance();
      return { type: "unaryNot", operand: this.parseUnaryExpr(depth + 1) };
    }
    if (this.peek().type === "MINUS") {
      this.advance();
      return { type: "unaryMinus", operand: this.parseUnaryExpr(depth + 1) };
    }
    return this.parseFactor(depth);
  }

  private parseFactor(depth: number): HexExpr {
    this.checkDepth(depth);
    const base = this.parsePower(depth);
    if (this.peek().type === "CARET") {
      this.advance();
      return { type: "binary", op: "POW", left: base, right: this.parseUnaryExpr(depth + 1) };
    }
    return base;
  }

  private parsePower(depth: number): HexExpr {
    const token = this.peek();
    switch (token.type) {
      case "NUMBER": {
        this.advance();
        const parsed = Number(token.lexeme);
        if (!Number.isSafeInteger(parsed) || parsed > MAX_INT_32) {
          throw new HexSyntaxError(
            `Integer literal overflow: ${token.lexeme}`,
            token.line,
            token.column
          );
        }
        return { type: "number", value: parsed };
      }
      case "IDENTIFIER":
        this.advance();
        return { type: "identifier", name: token.lexeme };
      case "OPPONENT":
        this.advance();
        return { type: "info", kind: "OPPONENT" };
      case "NEARBY":
        this.advance();
        if (this.peek().type === "LPAREN") {
          this.advance();
          const directionExpr = this.parseExpression(depth + 1);
          this.consume("RPAREN", "Expected ')' after nearby direction expression");
          return { type: "info", kind: "NEARBY", directionExpr };
        }
        return { type: "info", kind: "NEARBY", direction: this.parseDirection() };
      case "CANMOVE":
        this.advance();
        if (this.peek().type === "LPAREN") {
          this.advance();
          const directionExpr = this.parseExpression(depth + 1);
          this.consume("RPAREN", "Expected ')' after canmove direction expression");
          return { type: "info", kind: "CANMOVE", directionExpr };
        }
        return { type: "info", kind: "CANMOVE", direction: this.parseDirection() };
      case "MIN":
      case "MAX": {
        const fn = this.advance();
        this.consume("LPAREN", `Expected '(' after '${fn.lexeme}'`);
        const first = this.parseExpression(depth + 1);
        this.consume("COMMA", `Expected ',' between arguments of '${fn.lexeme}'`);
        const second = this.parseExpression(depth + 1);
        this.consume("RPAREN", `Expected ')' after arguments of '${fn.lexeme}'`);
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
        const first = this.parseExpression(depth + 1);
        this.consume("RPAREN", "Expected ')' after 'abs' argument");
        return { type: "mathFunc", func: "ABS", first };
      }
      case "LPAREN": {
        this.advance();
        const inner = this.parseExpression(depth + 1);
        this.consume("RPAREN", "Expected ')' after expression");
        return inner;
      }
      default:
        throw new HexSyntaxError(
          `Unexpected token in expression: '${token.lexeme}'`,
          token.line,
          token.column
        );
    }
  }

  private parseDirection(): HexDirection {
    const token = this.peek();
    const dir = DIRECTION_TOKENS[token.type];
    if (!dir) {
      throw new HexSyntaxError(
        `Expected direction (up, upright, downright, down, downleft, upleft), found '${token.lexeme}'`,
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
      throw new HexSyntaxError(errorMessage, token.line, token.column);
    }
    return this.advance();
  }

  private peek(): HexToken {
    return this.tokens[this.pos];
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
  "opponent",
  "turn",
  "centerrow",
  "centercol",
  "terrain",
  "owner",
  "centerdeposit",
  "ownedcount",
]);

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
  try {
    const tokens = tokenizeHexScript(normalized);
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
      let endColumn = err.column + 1;
      try {
        const tokens = tokenizeHexScript(source ?? "");
        const match = tokens.find(
          (t) => t.line === err.line && t.column === err.column
        );
        if (match && match.lexeme.length > 0) {
          endColumn = err.column + match.lexeme.length;
        }
      } catch {
        // Ignore tokenizer error when estimating endColumn.
      }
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
