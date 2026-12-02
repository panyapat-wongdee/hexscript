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
  | "OPPONENT"
  | "NEARBY"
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
  opponent: "OPPONENT",
  nearby: "NEARBY",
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
const MAX_AST_DEPTH = 256;

function isAsciiDigit(ch: string): boolean {
  return ch >= "0" && ch <= "9";
}

function isIdentStart(ch: string): boolean {
  return (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || ch === "_";
}

function isIdentPart(ch: string): boolean {
  return isIdentStart(ch) || isAsciiDigit(ch);
}

export function tokenizeHexScript(source: string): HexToken[] {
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

    switch (ch) {
      case "=":
        tokens.push({ type: "ASSIGN", lexeme: "=", line: tokenLine, column: tokenCol });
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
          if (index < source.length && isIdentStart(source[index])) {
            throw new HexSyntaxError(
              `Invalid numeric literal followed by '${source[index]}'`,
              tokenLine,
              tokenCol
            );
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
  }

  tokens.push({ type: "EOF", lexeme: "", line, column });
  return tokens;
}

class HexParser {
  private readonly tokens: HexToken[];
  private pos = 0;
  private depth = 0;

  constructor(tokens: HexToken[]) {
    this.tokens = tokens;
  }

  parsePlan(): void {
    if (this.peek().type === "EOF") {
      throw new HexSyntaxError("Construction plan cannot be empty", 1, 1);
    }
    while (this.peek().type !== "EOF") {
      this.parseStatement();
    }
  }

  private enterDepth(): void {
    this.depth++;
    if (this.depth > MAX_AST_DEPTH) {
      const t = this.peek();
      throw new HexSyntaxError(
        `Maximum nesting depth exceeded (${MAX_AST_DEPTH})`,
        t.line,
        t.column
      );
    }
  }

  private exitDepth(): void {
    this.depth--;
  }

  private parseStatement(): void {
    this.enterDepth();
    try {
      const token = this.peek();
      switch (token.type) {
        case "LBRACE":
          this.parseBlockStatement();
          break;
        case "IF":
          this.parseIfStatement();
          break;
        case "WHILE":
          this.parseWhileStatement();
          break;
        case "DONE":
        case "RELOCATE":
        case "MOVE":
        case "INVEST":
        case "COLLECT":
        case "SHOOT":
          this.parseCommandStatement();
          break;
        case "IDENTIFIER":
          this.parseAssignmentStatement();
          break;
        default:
          throw new HexSyntaxError(
            `Unexpected token '${token.lexeme}' at start of statement`,
            token.line,
            token.column
          );
      }
    } finally {
      this.exitDepth();
    }
  }

  private parseBlockStatement(): void {
    this.consume("LBRACE", "Expected '{'");
    while (this.peek().type !== "RBRACE" && this.peek().type !== "EOF") {
      this.parseStatement();
    }
    this.consume("RBRACE", "Expected '}' to close block");
  }

  private parseIfStatement(): void {
    this.consume("IF", "Expected 'if'");
    this.consume("LPAREN", "Expected '(' after 'if'");
    this.parseExpression();
    this.consume("RPAREN", "Expected ')' after condition");
    this.consume("THEN", "Expected 'then' after if condition");
    this.parseStatement();
    this.consume("ELSE", "Expected 'else' branch for if statement");
    this.parseStatement();
  }

  private parseWhileStatement(): void {
    this.consume("WHILE", "Expected 'while'");
    this.consume("LPAREN", "Expected '(' after 'while'");
    this.parseExpression();
    this.consume("RPAREN", "Expected ')' after while condition");
    this.parseStatement();
  }

  private parseCommandStatement(): void {
    const token = this.advance();
    switch (token.type) {
      case "DONE":
      case "RELOCATE":
        return;
      case "MOVE":
        this.parseDirection();
        return;
      case "INVEST":
      case "COLLECT":
        this.parseExpression();
        return;
      case "SHOOT":
        this.parseDirection();
        this.parseExpression();
        return;
      default:
        throw new HexSyntaxError(
          `Unknown command '${token.lexeme}'`,
          token.line,
          token.column
        );
    }
  }

  private parseAssignmentStatement(): void {
    this.consume("IDENTIFIER", "Expected identifier");
    this.consume("ASSIGN", "Expected '=' after variable name");
    this.parseExpression();
  }

  private parseExpression(): void {
    this.enterDepth();
    try {
      this.parseTerm();
      while (this.peek().type === "PLUS" || this.peek().type === "MINUS") {
        this.advance();
        this.parseTerm();
      }
    } finally {
      this.exitDepth();
    }
  }

  private parseTerm(): void {
    this.enterDepth();
    try {
      this.parseFactor();
      while (
        this.peek().type === "STAR" ||
        this.peek().type === "SLASH" ||
        this.peek().type === "PERCENT"
      ) {
        this.advance();
        this.parseFactor();
      }
    } finally {
      this.exitDepth();
    }
  }

  private parseFactor(): void {
    this.enterDepth();
    try {
      this.parsePower();
      if (this.peek().type === "CARET") {
        this.advance();
        this.parseFactor();
      }
    } finally {
      this.exitDepth();
    }
  }

  private parsePower(): void {
    this.enterDepth();
    try {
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
          return;
        }
        case "IDENTIFIER":
        case "OPPONENT":
          this.advance();
          return;
        case "NEARBY":
          this.advance();
          this.parseDirection();
          return;
        case "LPAREN":
          this.advance();
          this.parseExpression();
          this.consume("RPAREN", "Expected ')' after expression");
          return;
        default:
          throw new HexSyntaxError(
            `Unexpected token in expression: '${token.lexeme}'`,
            token.line,
            token.column
          );
      }
    } finally {
      this.exitDepth();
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

export function validateHexScript(source: string): SyntaxDiagnostic[] {
  try {
    const tokens = tokenizeHexScript(source ?? "");
    const parser = new HexParser(tokens);
    parser.parsePlan();
    return [];
  } catch (err) {
    if (err instanceof HexSyntaxError) {
      return [{ line: err.line, column: err.column, message: err.message }];
    }
    return [
      {
        line: 1,
        column: 1,
        message: err instanceof Error ? err.message : "Syntax error",
      },
    ];
  }
}
