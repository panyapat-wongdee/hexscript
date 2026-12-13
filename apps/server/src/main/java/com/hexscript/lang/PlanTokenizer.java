package com.hexscript.lang;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.NoSuchElementException;
import java.util.Objects;

/**
 * Lexical scanner for HexScript construction plans with 1-based line and column tracking.
 */
public final class PlanTokenizer {

    public static final int MAX_SCRIPT_CHARS = 32_768;
    public static final int MAX_TOKENS = 8_192;

    private static final Map<String, TokenType> KEYWORDS = Map.ofEntries(
            Map.entry("if", TokenType.IF),
            Map.entry("then", TokenType.THEN),
            Map.entry("else", TokenType.ELSE),
            Map.entry("while", TokenType.WHILE),
            Map.entry("done", TokenType.DONE),
            Map.entry("relocate", TokenType.RELOCATE),
            Map.entry("move", TokenType.MOVE),
            Map.entry("invest", TokenType.INVEST),
            Map.entry("collect", TokenType.COLLECT),
            Map.entry("shoot", TokenType.SHOOT),
            Map.entry("log", TokenType.LOG),
            Map.entry("opponent", TokenType.OPPONENT),
            Map.entry("nearby", TokenType.NEARBY),
            Map.entry("canmove", TokenType.CANMOVE),
            Map.entry("min", TokenType.MIN),
            Map.entry("max", TokenType.MAX),
            Map.entry("abs", TokenType.ABS),
            Map.entry("up", TokenType.UP),
            Map.entry("upright", TokenType.UP_RIGHT),
            Map.entry("downright", TokenType.DOWN_RIGHT),
            Map.entry("down", TokenType.DOWN),
            Map.entry("downleft", TokenType.DOWN_LEFT),
            Map.entry("upleft", TokenType.UP_LEFT)
    );

    private static final Map<Character, TokenType> SINGLE_CHAR_TOKENS = Map.ofEntries(
            Map.entry('+', TokenType.PLUS),
            Map.entry('-', TokenType.MINUS),
            Map.entry('*', TokenType.STAR),
            Map.entry('/', TokenType.SLASH),
            Map.entry('%', TokenType.PERCENT),
            Map.entry('^', TokenType.CARET),
            Map.entry('(', TokenType.LPAREN),
            Map.entry(')', TokenType.RPAREN),
            Map.entry('{', TokenType.LBRACE),
            Map.entry('}', TokenType.RBRACE),
            Map.entry(',', TokenType.COMMA)
    );

    private final List<Token> tokens;
    private final Token eofToken;
    private int index;

    public PlanTokenizer(String source) {
        Objects.requireNonNull(source, "source must not be null");
        if (source.length() > MAX_SCRIPT_CHARS) {
            throw new LexicalError(1, 1, "Script exceeds maximum length of " + MAX_SCRIPT_CHARS + " characters");
        }
        List<Token> scanned = new ArrayList<>();
        int pos = 0;
        int line = 1;
        int col = 1;
        int len = source.length();

        while (pos < len) {
            char c = source.charAt(pos);

            if (c == '\n') {
                pos++;
                line++;
                col = 1;
                continue;
            }
            if (c == ' ' || c == '\t' || c == '\r') {
                pos++;
                col++;
                continue;
            }
            if (c == '#') {
                while (pos < len && source.charAt(pos) != '\n') {
                    pos++;
                    col++;
                }
                continue;
            }

            if (c == '=') {
                if (pos + 1 < len && source.charAt(pos + 1) == '=') {
                    addToken(scanned, new Token(TokenType.EQ, "==", line, col));
                    pos += 2;
                    col += 2;
                } else {
                    addToken(scanned, new Token(TokenType.ASSIGN, "=", line, col));
                    pos++;
                    col++;
                }
                continue;
            }
            if (c == '!') {
                if (pos + 1 < len && source.charAt(pos + 1) == '=') {
                    addToken(scanned, new Token(TokenType.NEQ, "!=", line, col));
                    pos += 2;
                    col += 2;
                } else {
                    addToken(scanned, new Token(TokenType.BANG, "!", line, col));
                    pos++;
                    col++;
                }
                continue;
            }
            if (c == '<') {
                if (pos + 1 < len && source.charAt(pos + 1) == '=') {
                    addToken(scanned, new Token(TokenType.LTE, "<=", line, col));
                    pos += 2;
                    col += 2;
                } else {
                    addToken(scanned, new Token(TokenType.LT, "<", line, col));
                    pos++;
                    col++;
                }
                continue;
            }
            if (c == '>') {
                if (pos + 1 < len && source.charAt(pos + 1) == '=') {
                    addToken(scanned, new Token(TokenType.GTE, ">=", line, col));
                    pos += 2;
                    col += 2;
                } else {
                    addToken(scanned, new Token(TokenType.GT, ">", line, col));
                    pos++;
                    col++;
                }
                continue;
            }
            if (c == '&') {
                if (pos + 1 < len && source.charAt(pos + 1) == '&') {
                    addToken(scanned, new Token(TokenType.AND, "&&", line, col));
                    pos += 2;
                    col += 2;
                    continue;
                }
                throw new LexicalError(line, col, "Unexpected '&' — use '&&' for logical AND.");
            }
            if (c == '|') {
                if (pos + 1 < len && source.charAt(pos + 1) == '|') {
                    addToken(scanned, new Token(TokenType.OR, "||", line, col));
                    pos += 2;
                    col += 2;
                    continue;
                }
                throw new LexicalError(line, col, "Unexpected '|' — use '||' for logical OR.");
            }
            if (c == '/' && pos + 1 < len && source.charAt(pos + 1) == '/') {
                throw new LexicalError(line, col, "Unexpected '//' — comments in HexScript start with '#', not '//'.");
            }

            TokenType symbolType = SINGLE_CHAR_TOKENS.get(c);
            if (symbolType != null) {
                addToken(scanned, new Token(symbolType, String.valueOf(c), line, col));
                pos++;
                col++;
                continue;
            }

            if (isAsciiDigit(c)) {
                int start = pos;
                int startCol = col;
                while (pos < len && isAsciiDigit(source.charAt(pos))) {
                    pos++;
                    col++;
                }
                addToken(scanned, new Token(TokenType.NUMBER, source.substring(start, pos), line, startCol));
                continue;
            }

            if (isAsciiLetter(c)) {
                int start = pos;
                int startCol = col;
                while (pos < len && isIdentifierPart(source.charAt(pos))) {
                    pos++;
                    col++;
                }
                String lexeme = source.substring(start, pos);
                TokenType type = KEYWORDS.getOrDefault(lexeme, TokenType.IDENTIFIER);
                addToken(scanned, new Token(type, lexeme, line, startCol));
                continue;
            }

            if (c == ';') {
                throw new LexicalError(line, col,
                        "Unexpected ';' — HexScript does not use semicolons; put each statement on a new line or separate with spaces.");
            }
            if (c == '"' || c == '\'') {
                throw new LexicalError(line, col,
                        "Unexpected '" + c + "' — HexScript only supports integers and keywords (no strings).");
            }
            if (c == '.') {
                throw new LexicalError(line, col,
                        "Unexpected '.' — HexScript uses whole integers only (decimals are not supported).");
            }
            if (c == '_') {
                throw new LexicalError(line, col,
                        "Unexpected '_' — variable names must start with a letter (a–z, A–Z), e.g. 'tmp_1'.");
            }

            throw new LexicalError(line, col, "Unexpected character '" + c + "'.");
        }

        this.tokens = List.copyOf(scanned);
        this.eofToken = new Token(TokenType.EOF, "", line, col);
    }

    private static void addToken(List<Token> scanned, Token token) {
        if (scanned.size() >= MAX_TOKENS) {
            throw new LexicalError(token.line(), token.column(),
                    "Script exceeds maximum token limit (" + MAX_TOKENS + ")");
        }
        scanned.add(token);
    }

    public static List<Token> tokenize(String source) {
        return new PlanTokenizer(source).tokens();
    }

    public List<Token> tokens() {
        return tokens;
    }

    public boolean hasNext() {
        return index < tokens.size();
    }

    public Token peek() {
        return hasNext() ? tokens.get(index) : eofToken;
    }

    public boolean peek(TokenType type) {
        return peek().type() == type;
    }

    public Token peek(int offset) {
        int target = index + offset;
        return target >= 0 && target < tokens.size() ? tokens.get(target) : eofToken;
    }

    public Token consume() {
        if (!hasNext()) {
            throw new NoSuchElementException("No more tokens");
        }
        return tokens.get(index++);
    }

    private static boolean isAsciiDigit(char c) {
        return c >= '0' && c <= '9';
    }

    private static boolean isAsciiLetter(char c) {
        return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');
    }

    private static boolean isIdentifierPart(char c) {
        return isAsciiLetter(c) || isAsciiDigit(c) || c == '_';
    }
}
