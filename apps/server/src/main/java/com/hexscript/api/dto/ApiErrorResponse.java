package com.hexscript.api.dto;

import com.hexscript.lang.SyntaxDiagnostic;

import java.util.List;

/**
 * Structured error response shared by REST and STOMP error channels.
 */
public record ApiErrorResponse(
        int status,
        String error,
        String message,
        List<SyntaxDiagnostic> diagnostics
) {
    public ApiErrorResponse {
        diagnostics = diagnostics == null ? List.of() : List.copyOf(diagnostics);
    }

    public static ApiErrorResponse of(int status, String error, String message) {
        return new ApiErrorResponse(status, error, message, List.of());
    }
}
