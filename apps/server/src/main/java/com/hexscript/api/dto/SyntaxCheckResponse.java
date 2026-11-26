package com.hexscript.api.dto;

import com.hexscript.lang.SyntaxDiagnostic;

import java.util.List;

/**
 * Validation result containing structured line/column syntax diagnostics.
 */
public record SyntaxCheckResponse(
        boolean valid,
        List<SyntaxDiagnostic> diagnostics
) {
    public SyntaxCheckResponse {
        diagnostics = diagnostics == null ? List.of() : List.copyOf(diagnostics);
    }

    public static SyntaxCheckResponse ok() {
        return new SyntaxCheckResponse(true, List.of());
    }

    public static SyntaxCheckResponse fromDiagnostics(List<SyntaxDiagnostic> diagnostics) {
        List<SyntaxDiagnostic> copy = diagnostics == null ? List.of() : List.copyOf(diagnostics);
        return new SyntaxCheckResponse(copy.isEmpty(), copy);
    }
}
