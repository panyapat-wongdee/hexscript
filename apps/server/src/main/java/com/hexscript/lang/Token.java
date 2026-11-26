package com.hexscript.lang;

public record Token(TokenType type, String lexeme, int line, int column) {
}
