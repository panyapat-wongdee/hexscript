package com.hexscript.lang;

public record SyntaxDiagnostic(int line, int column, String message) {
}
