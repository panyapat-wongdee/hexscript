package com.hexscript.room;

import com.hexscript.lang.SyntaxDiagnostic;

import java.util.List;

/**
 * Raised when a submitted construction plan contains lexical or syntax errors (HTTP 400).
 */
public class InvalidPlanException extends RuntimeException {

    private final List<SyntaxDiagnostic> diagnostics;

    public InvalidPlanException(List<SyntaxDiagnostic> diagnostics) {
        this(formatMessage(diagnostics), diagnostics);
    }

    public InvalidPlanException(String message, List<SyntaxDiagnostic> diagnostics) {
        super(message);
        this.diagnostics = diagnostics == null ? List.of() : List.copyOf(diagnostics);
    }

    public List<SyntaxDiagnostic> diagnostics() {
        return diagnostics;
    }

    private static String formatMessage(List<SyntaxDiagnostic> diagnostics) {
        if (diagnostics == null || diagnostics.isEmpty()) {
            return "Invalid construction plan";
        }
        SyntaxDiagnostic first = diagnostics.get(0);
        return "Line " + first.line() + ":" + first.column() + " - " + first.message();
    }
}
